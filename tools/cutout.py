#!/usr/bin/env python3
"""Finishes a catalogue picture made by picture.py: trims it to the piece, saves it for the page and as a reference for "on me" pictures, and measures its outline.

  python3 tools/cutout.py my/work/tee-sage.png tee-sage --hex "#8f9a86"      --hex: the piece's true main colour. Small drifts are corrected, big ones are reported
  python3 tools/cutout.py --measure my/work/*.png                             only measure

Compare the measurements with the straightened photo. More than about 6% off: change the numbers in the request and make it again."""
import argparse, os
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); MY = os.path.join(ROOT, 'my')
def runs(row, least=5):
    d = np.diff(np.concatenate([[0], row.astype(int), [0]])); return [(a, b) for a, b in zip(np.where(d == 1)[0], np.where(d == -1)[0]) if b - a >= least]
def outline(im):
    A = np.asarray(im.convert('RGBA').getchannel('A').resize((600, round(600 * im.height / im.width)), Image.BOX)) > 110; ys = np.where(A.any(1))[0]; top, L = ys[0], ys[-1] - ys[0] + 1; at = lambda f: runs(A[min(ys[-1], top + int(L * f))]); mid = at(.58)
    xs = np.where(A.any(0))[0]; W = xs[-1] - xs[0]
    if len(mid) == 2 and len(at(.85)) == 2 and W > .9 * L: return f'a pair of shoes, width / height {W / L:.2f}'
    if len(mid) == 2 and len(at(.85)) == 2:      # two legs
        r = at(.045); waist = r[-1][1] - r[0][0]; leg = lambda f: ' '.join(f'{(b - a) / waist:.2f}' for a, b in at(f)); return f'trousers, in waistband widths: length {L / waist:.2f}, thigh {leg(.40)}, knee {leg(.58)}, hem {leg(.975)}'
    b = max(at(.62), key=lambda s: s[1] - s[0]); return f'body width / length {(b[1] - b[0]) / L:.2f}, whole width / length {W / L:.2f}'
def finish(path, name, hexa=None):
    im = Image.open(path).convert('RGBA'); a = np.asarray(im.getchannel('A')); hit = a > 60; ys, xs = np.where(hit.sum(1) >= 3)[0], np.where(hit.sum(0) >= 3)[0]; m = 4
    if hit.mean() > .97: print('The background is not see-through. Make it again with --clear.'); return
    if hexa:
        px = np.asarray(im, float); solid = px[a > 250][:, :3]; now = np.median(solid, 0); want = np.array([int(hexa.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)], float); g = want / np.maximum(now, 1)
        print('main colour #%02x%02x%02x' % tuple(int(v) for v in now), f'wanted {hexa}'); px[..., :3] = np.clip(px[..., :3] * np.clip(g, .8, 1.25), 0, 255); im = Image.fromarray(px.astype(np.uint8), 'RGBA')
        if max(abs(g - 1)) > .25: print('That is far off: say the colour more clearly in the request and make it again.')
    im = im.crop((max(0, xs[0] - m), max(0, ys[0] - m), xs[-1] + m, ys[-1] + m)); [os.makedirs(os.path.join(MY, d), exist_ok=True) for d in ('clothes', 'refs')]
    im.save(os.path.join(MY, 'clothes', name + '.webp'), quality=86, method=6); r = im.copy(); r.thumbnail((960, 960), Image.LANCZOS); w = Image.new('RGB', (1024, 1024), 'white'); w.paste(r, ((1024 - r.width) // 2, (1024 - r.height) // 2), r); w.save(os.path.join(MY, 'refs', name + '.jpg'), quality=92); print(f'{name}: {im.width} x {im.height}, {outline(im)}')
if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('--measure', nargs='+'); ap.add_argument('picture', nargs='?'); ap.add_argument('name', nargs='?'); ap.add_argument('--hex'); q = ap.parse_args()
    if q.measure: [print(os.path.basename(p), outline(Image.open(p))) for p in q.measure]
    elif q.name: finish(q.picture, q.name, q.hex)
    else: ap.print_help()
