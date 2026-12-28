"""Finds the outfit in the closet that comes closest to an inspo picture. Used by server.py.
Sends the inspo picture and a small picture and description of every piece to OpenAI (about US$0.01). The inspo picture is never saved."""
import base64, io, json, os, re, threading, time, urllib.error, urllib.request
import look, picture
from picture import Problem
MODEL, EFFORT = 'gpt-6.1-terra', 'low'                                  # OpenAI's model for matching product photos to a catalogue. Check their docs for a newer one
PRICE = {'in': 1.00, 'again': 0.05, 'keep': 1.25, 'out': 5.00}          # US$ per million tokens: new, read back from their cache, put in their cache, answered
DAILY_LIMIT = 60                                                        # matches a day, so a mistake can never run up a bill
SLOTS = ('top', 'jacket', 'trousers', 'shoes'); PLACES = ('closest', 'second', 'third'); LOG = os.path.join(look.MY, 'matches.log')
lock = threading.Lock(); small = {}

RULES = """You find the outfit in someone's own closet that comes closest to an inspo picture.

You get every piece they own as an id, a description and a picture, and then the inspo picture. Look only at the clothes in it. Never describe or identify the person, their face, body or age. If several people are in it, use the outfit that stands out most.

How to choose, in this order:
1. Shape and proportions: how long, wide, cropped, boxy or slim each piece is, how the leg falls, and whether there is an open or closed layer on top.
2. Colour, and how light or dark each part is next to the others.
3. Fabric and mood: denim, knit, wool or smooth cotton, smart or casual.
Trust the pictures more than the descriptions.

The slots:
- top: what is worn on the upper body, or under the layer.
- jacket: the layer worn over the top. Use a piece from the jacket list. A piece marked "goes over a shirt" may only be used here when the top is marked "shirt". If the inspo has no layer, this is null. If the inspo shows a jumper on its own, or over something you can hardly see, the jumper is the top and this is null.
- trousers, shoes: always choose the closest ones. If the inspo does not show them, choose what suits the rest.

The outfits are all different. "closest" is your honest best answer. "second" and "third" are the next closest: they change the pieces that were hardest to match and keep the ones that were right.

why: speak to the owner as "you", in one or two short sentences of plain everyday words. Say what matches, then what is different because they do not own it. If a part of the inspo was not visible, say you chose it to suit. No fashion jargon, no exclamation marks, no dashes, and no ids.

clothes is false when the picture shows no clothes that could be worn."""

def pictures(items):
    """A small picture on white of every piece, made once and kept in memory."""
    from PIL import Image
    for p in items:
        f = look.ref(p)
        if not os.path.exists(f) or small.get(p['id'], (0,))[0] == os.path.getmtime(f): continue
        im = Image.open(f).convert('RGB'); im.thumbnail((256, 256), Image.LANCZOS); b = io.BytesIO(); im.save(b, 'JPEG', quality=86); small[p['id']] = (os.path.getmtime(f), 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode())
    return {p['id']: small[p['id']][1] for p in items if p['id'] in small}

def closet(added, gone):
    """Everything the owner has: the pieces in my/wardrobe.json, without the ones they removed on the page, and with the ones they added there."""
    items = [p for p in look.data()['items'] if p.get('own') is not False and p.get('type') in SLOTS and p['id'] not in gone]
    shots = pictures(items); known = {p['id'] for p in items}
    for a in added[:150]:
        p = {k: str(a.get(k) or '')[:120] for k in ('id', 'name', 'type', 'cat', 'colour', 'fit')}
        if p['type'] not in SLOTS or not re.fullmatch(r'[\w-]{1,40}', p['id']) or p['id'] in known: continue
        items.append(p); known.add(p['id'])
        if is_picture(a.get('photo')): shots[p['id']] = a['photo']
    return items, shots

def is_picture(s):
    """A data: URL that really holds a JPEG, PNG or WebP."""
    m = re.match(r'data:image/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]{24})', s) if isinstance(s, str) else None
    head = base64.b64decode(m[1]) if m else b''
    return head[:3] == b'\xff\xd8\xff' or head[:8] == b'\x89PNG\r\n\x1a\n' or (head[:4] == b'RIFF' and head[8:12] == b'WEBP')

def ask(image, items, shots):
    ids = {k: [p['id'] for p in items if p['type'] == k] for k in SLOTS}
    many = len(ids['top']) * len(ids['trousers']) * len(ids['shoes'])   # a very small closet may only have one or two outfits in it
    ids['jacket'] += [p['id'] for p in items if p.get('over')] + [None]
    outfit = {k: {'type': ['string', 'null'] if k == 'jacket' else 'string', 'enum': ids[k]} for k in SLOTS}
    outfit['why'] = {'type': 'string', 'maxLength': 260}
    shape = lambda fields: {'type': 'object', 'properties': fields, 'required': list(fields), 'additionalProperties': False}
    answer = {**shape({'clothes': {'type': 'boolean'}, **{k: {'$ref': '#/$defs/outfit'} for k in PLACES[:many]}}), '$defs': {'outfit': shape(outfit)}}
    text = lambda t: {'type': 'input_text', 'text': t}
    photo = lambda url: {'type': 'input_image', 'image_url': url, 'detail': 'high'}
    parts = [text('The closet:')]
    for p in sorted(items, key=lambda p: SLOTS.index(p['type'])):
        marks = [p['type']] + ['shirt'] * (p.get('cat') == 'Shirts') + ['goes over a shirt'] * bool(p.get('over'))
        parts.append(text(f"{p['id']} ({', '.join(marks)}): {look.describe(p)}"))
        if p['id'] in shots: parts.append(photo(shots[p['id']]))
    parts[-1]['prompt_cache_breakpoint'] = {'mode': 'explicit'}         # the closet is the same every time, so a second picture within half an hour costs less
    return send({'model': MODEL, 'store': False, 'reasoning': {'effort': EFFORT}, 'max_output_tokens': 900, 'prompt_cache_options': {'mode': 'explicit'},
                 'input': [{'role': 'developer', 'content': [text(RULES)]}, {'role': 'user', 'content': parts}, {'role': 'user', 'content': [text('The inspo picture:'), photo(image)]}],
                 'text': {'format': {'type': 'json_schema', 'name': 'closest', 'strict': True, 'schema': answer}}})

def send(body):
    """Sends it, at most twice, and never waits much longer than the storm looks good for."""
    data, head = json.dumps(body).encode(), {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + picture.key()}
    for go in (1, 2):
        try:
            with urllib.request.urlopen(urllib.request.Request('https://api.openai.com/v1/responses', data, head), timeout=40) as r: return json.load(r)
        except urllib.error.HTTPError as e:
            t = e.read().decode('utf8', 'replace'); print('match', e.code, t[:400], flush=True)
            if 'insufficient_quota' in t or 'billing' in t: raise Problem('The OpenAI account is out of credit.')
            if e.code == 400 and 'image' in t: raise Problem('That picture could not be opened. Try a screenshot of it instead.')
            if e.code not in (429, 500, 502, 503, 520): break
        except (urllib.error.URLError, OSError) as e:
            print('match', repr(e)[:200], flush=True)
            if go == 2: raise Problem('OpenAI could not be reached. Check the internet and try again.')
        if go == 1: time.sleep(2)
    raise Problem('The match did not work this time. Try again in a minute.')

def cost(u):
    i = u.get('input_tokens_details') or {}; again, kept = i.get('cached_tokens', 0), i.get('cache_write_tokens', 0)
    c = ((u.get('input_tokens', 0) - again - kept) * PRICE['in'] + again * PRICE['again'] + kept * PRICE['keep'] + u.get('output_tokens', 0) * PRICE['out']) / 1e6; picture.spend('inspo match', f'{MODEL} {EFFORT}', c); return c

def plain(s): return re.sub(r'\s*[\u2013\u2014]\s*', ', ', s).replace('!', '.').strip()

def finished(t):
    """The answer. Now and then the model writes all of it and then goes on typing blank space until it is cut off: then the outfits that are complete still count."""
    for whole in (t, t[:t.rfind('}') + 1] + '}'):
        try: return json.loads(whole)
        except ValueError: pass

def match(image, added=(), gone=()):
    """image: the inspo picture as a data: URL. added: pieces that only live on the page. gone: ids the owner removed there."""
    if not is_picture(image): raise Problem('That is not a picture I can open. Try a JPEG, a PNG or a screenshot.')
    items, shots = closet(list(added), set(gone)); by = {p['id']: p for p in items}
    if not all(any(p['type'] == k for p in items) for k in ('top', 'trousers', 'shoes')): raise Problem('Add some clothes first: at least one top, one pair of trousers and one pair of shoes.')
    with lock:
        d = time.strftime('%Y-%m-%d')
        if os.path.exists(LOG) and sum(l.startswith(d) for l in open(LOG)) >= DAILY_LIMIT: raise Problem(f'That is {DAILY_LIMIT} pictures compared today, which is the daily limit. Try again tomorrow.')
        with open(LOG, 'a') as f: f.write(time.strftime('%Y-%m-%d %H:%M') + '\n')
    r = ask(image, items, shots); c = cost(r.get('usage') or {})
    said = [p for o in r.get('output', []) if o.get('type') == 'message' for p in o.get('content', [])]
    if any(p.get('type') == 'refusal' for p in said): raise Problem('That picture could not be compared. Try another one.')
    a = finished(''.join(p.get('text', '') for p in said))
    if not a: print('match without an answer', r.get('status'), r.get('incomplete_details'), flush=True); raise Problem('The match did not work this time. Try again in a minute.')
    found = []
    for o in [a[k] for k in PLACES if k in a]:
        layer = by.get(o['jacket'])
        if layer and layer['type'] != 'jacket' and by[o['top']].get('cat') != 'Shirts': o['top'], o['jacket'] = o['jacket'], None      # a jumper only goes over a shirt, or else it is the top itself
        o['why'] = plain(o['why'])
        if [o[k] for k in SLOTS] not in [[f[k] for k in SLOTS] for f in found]: found.append(o)
    if not a['clothes'] or not found: raise Problem('I can\'t see any clothes in that picture. Try one that shows a whole outfit.')
    return {'matches': found[:3], 'cost': round(c, 5)}
