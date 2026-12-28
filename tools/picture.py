#!/usr/bin/env python3
"""Makes one picture with OpenAI's best image model, from a written request and reference photos, and writes down what it cost.

  python3 tools/picture.py OUT.png REQUEST.txt --size 1152x1536 --quality high  --clear   photo1.jpg photo2.jpg      a piece of clothing, cut out     (about US$0.07)
  python3 tools/picture.py OUT.png REQUEST.txt --size 1536x2048 --quality xhigh           face.jpg body-1.jpg ...     an outfit on the person          (about US$0.18)
  python3 tools/picture.py --spent                                                                                    everything spent so far

The key is read from OPENAI_API_KEY, or from the file ~/.reallifesims/openai.key (one line, outside this folder). It is never printed or saved anywhere else."""
import argparse, base64, io, json, mimetypes, os, sys, time, urllib.error, urllib.request, uuid
from PIL import Image, ImageOps
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); LOG = os.path.join(ROOT, 'my', 'cost.log'); KEY_FILE = os.path.expanduser('~/.reallifesims/openai.key')
MODEL = 'gpt-image-2.6-sunburst'                      # the best one in December 2026. Look for a newer gpt-image model in OpenAI's docs before you start
PRICE = {'picture': 8.0, 'text': 5.0, 'made': 30.0}   # US$ per million tokens: reference pictures, words, the new picture. Check OpenAI's price page

class Problem(Exception): pass

def key():
    k = os.environ.get('OPENAI_API_KEY', '').strip()
    if not k and os.path.exists(KEY_FILE): k = open(KEY_FILE, encoding='utf8').read().strip().split('=')[-1].strip('"\' ')
    if not k: raise Problem(f'No OpenAI key yet. Put it on one line in {KEY_FILE}')
    return k

def ready(path, side=2048):
    """A reference picture, turned upright, made smaller and without anything the phone wrote into it (place, time)."""
    try: import pillow_heif; pillow_heif.register_heif_opener()
    except ImportError: pass
    im = ImageOps.exif_transpose(Image.open(path)); im.thumbnail((side, side), Image.LANCZOS); b = io.BytesIO()
    if im.mode in ('RGBA', 'LA', 'P'): im.convert('RGBA').save(b, 'PNG'); return b.getvalue(), 'image/png'
    im.convert('RGB').save(b, 'JPEG', quality=92); return b.getvalue(), 'image/jpeg'

def make(out, request, refs, size='1152x1536', quality='high', clear=False, timeout=420):
    """Saves the picture to `out` and returns the cost in US$."""
    fields = {'model': MODEL, 'prompt': request, 'size': size, 'quality': quality, 'background': 'transparent' if clear else 'opaque', 'output_format': 'png', 'n': '1'}
    line = '----' + uuid.uuid4().hex; body = b''.join(f'--{line}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    for i, r in enumerate(refs): data, kind = ready(r); body += f'--{line}\r\nContent-Disposition: form-data; name="image[]"; filename="{i + 1}{mimetypes.guess_extension(kind)}"\r\nContent-Type: {kind}\r\n\r\n'.encode() + data + b'\r\n'
    body += f'--{line}--\r\n'.encode(); head = {'Authorization': 'Bearer ' + key(), 'Content-Type': f'multipart/form-data; boundary={line}'}; d = None
    for go in (1, 2, 3):
        try:
            with urllib.request.urlopen(urllib.request.Request('https://api.openai.com/v1/images/edits', body, head), timeout=timeout) as r: d = json.load(r)
            break
        except urllib.error.HTTPError as e:
            t = e.read().decode('utf8', 'replace')
            if 'insufficient_quota' in t or 'billing' in t: raise Problem('The OpenAI account is out of credit.')
            if e.code not in (429, 500, 502, 503, 520) or go == 3: raise Problem(f'OpenAI said no ({e.code}): {t[:300]}')
        except OSError as e:
            if go == 3: raise Problem(f'OpenAI could not be reached: {e}')
        time.sleep(go * 15)
    with open(out, 'wb') as f: f.write(base64.b64decode(d['data'][0]['b64_json']))
    u = d.get('usage') or {}; i = u.get('input_tokens_details') or {}; cost = (i.get('image_tokens', 0) * PRICE['picture'] + i.get('text_tokens', 0) * PRICE['text'] + u.get('output_tokens', 0) * PRICE['made']) / 1e6; spend(os.path.basename(out), f'{size} {quality}', cost); return cost

def spend(what, how, cost):
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, 'a', encoding='utf8') as f: f.write(f'{time.strftime("%Y-%m-%d %H:%M")}\t{what}\t{how}\t{cost:.5f}\n')
def spent():
    rows = [l.rstrip('\n').split('\t') for l in open(LOG, encoding='utf8')] if os.path.exists(LOG) else []; return len(rows), sum(float(r[-1]) for r in rows)

if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('out', nargs='?'); ap.add_argument('request', nargs='?'); ap.add_argument('refs', nargs='*')
    ap.add_argument('--size', default='1152x1536'); ap.add_argument('--quality', default='high', choices=['low', 'medium', 'high', 'xhigh', 'max']); ap.add_argument('--clear', action='store_true', help='see-through background'); ap.add_argument('--spent', action='store_true'); a = ap.parse_intermixed_args()
    if a.spent: n, c = spent(); sys.exit(print(f'{n} requests, US${c:.2f}'))
    if not a.request: ap.error('give the file to save, the request and at least one photo')
    try: print(f'{os.path.basename(a.out)}: ok, US${make(a.out, open(a.request, encoding="utf8").read(), a.refs, a.size, a.quality, a.clear):.3f}')
    except Problem as e: sys.exit(f'FAILED {os.path.basename(a.out)}: {e}')
