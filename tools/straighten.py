#!/usr/bin/env python3
"""Turns a phone photo of something lying flat into a true view from straight above, so its real proportions can be measured and copied.

  iPhone (the phone writes down which way it was tilted):
      python3 tools/straighten.py photo.HEIC out.jpg
  Any phone, with a sheet of A4 paper lying flat next to the piece. Give the paper's corners in the photo, in pixels: top left, top right, bottom right, bottom left:
      python3 tools/straighten.py photo.jpg out.jpg --paper 2310,900 2720,910 2760,1490 2330,1480      (paper upright; add --lying when its long side runs left to right)

  --white 1200,340   a spot that is really white or neutral grey (paper, a white wall, a white sheet): takes the yellow of the lamps out
  --height 1.1       how high the phone was held, in metres (iPhone way only; it sets the scale)
The result says how many pixels make one centimetre."""
import argparse, math, os, struct, sys
import numpy as np
from PIL import Image, ImageOps
try: import pillow_heif; pillow_heif.register_heif_opener()
except ImportError: pass

def tilt(im):
    """Which way is down, seen from the camera: (right, up, forward) of the upright picture. iPhones store it in their own notes, tag 8. None when it is not there."""
    ex = im.getexif(); sub = ex.get_ifd(0x8769); note = sub.get(0x927C); turn = im.info.get('original_orientation') or ex.get(0x0112, 1)      # HEIC photos arrive already turned upright; this is how they were
    if not isinstance(note, bytes) or not note.startswith(b'Apple iOS'): return None, sub
    n, = struct.unpack('>H', note[14:16])
    for i in range(n):
        tag, kind, count, at = struct.unpack('>HHII', note[16 + 12 * i:28 + 12 * i])
        if tag == 8 and kind == 10 and count == 3:
            v = struct.unpack('>6i', note[at:at + 24]); x, y, z = (v[k] / (v[k + 1] or 1) for k in (0, 2, 4)); x, y = {1: (-y, x), 3: (y, -x), 8: (-x, -y)}.get(turn, (x, y)); return (x, y, -z), sub
    return None, sub

def solve(to, frm):
    """The eight numbers Pillow needs to pull the corners `frm` of the photo to the corners `to` of the new picture."""
    A, B = [], []
    for (X, Y), (x, y) in zip(to, frm): A += [[X, Y, 1, 0, 0, 0, -x * X, -x * Y], [0, 0, 0, X, Y, 1, -y * X, -y * Y]]; B += [x, y]
    return np.linalg.solve(np.array(A, float), np.array(B, float))

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('photo'); ap.add_argument('out'); ap.add_argument('--paper', nargs=4); ap.add_argument('--lying', action='store_true'); ap.add_argument('--white'); ap.add_argument('--height', type=float, default=1.1); ap.add_argument('--side', type=int, default=2000)
a = ap.parse_args(); raw = Image.open(a.photo); down, ex = tilt(raw); im = ImageOps.exif_transpose(raw).convert('RGB'); W, H = im.size; edge = [(0, 0), (W, 0), (W, H), (0, H)]
if a.paper:
    q = [tuple(float(v) for v in p.split(',')) for p in a.paper]; w, h = (29.7, 21.0) if a.lying else (21.0, 29.7); M = solve(q, [(0, 0), (w, 0), (w, h), (0, h)])      # photo -> centimetres on the bed
    flat = lambda x, y: ((M[0] * x + M[1] * y + M[2]) / (M[6] * x + M[7] * y + 1), (M[3] * x + M[4] * y + M[5]) / (M[6] * x + M[7] * y + 1), M[6] * x + M[7] * y + 1)
elif down:
    d = np.array(down) / np.linalg.norm(down); F = np.array([0, 1, 0]) - d[1] * d; F /= np.linalg.norm(F); R = np.cross(F, d) * -1 if np.cross(F, d)[0] < 0 else np.cross(F, d)
    f = float(ex.get(0xA405) or 26) / 43.27 * math.hypot(W, H)      # how long the lens is, in pixels
    def flat(x, y): p = np.array([(x - W / 2) / f, (H / 2 - y) / f, 1.]); s = p @ d; q = p / s * a.height * 100; return q @ R, -(q @ F), s      # centimetres to the right, centimetres towards you
    if math.degrees(math.acos(d[2])) > 45: print('This photo was taken at a steep angle. A new one from straight above will come out better.')
else: sys.exit('This photo does not say how the phone was tilted. Take it again with a sheet of A4 paper next to the piece and use --paper.')
mid = flat(W / 2, H / 2); pts = [flat(x, y) for x, y in edge]; far = 95      # keep what is within a metre or so of the middle: beyond that a slanted photo only smears
x0, x1 = max(min(p[0] for p in pts if p[2] * mid[2] > 0), mid[0] - far), min(max(p[0] for p in pts if p[2] * mid[2] > 0), mid[0] + far); y0, y1 = max(min(p[1] for p in pts if p[2] * mid[2] > 0), mid[1] - far), min(max(p[1] for p in pts if p[2] * mid[2] > 0), mid[1] + far)
k = a.side / max(x1 - x0, y1 - y0); w, h = round((x1 - x0) * k), round((y1 - y0) * k)
c = [(W * u, H * v) for u, v in ((.3, .3), (.7, .3), (.7, .7), (.3, .7))]; to = [((flat(*p)[0] - x0) * k, (flat(*p)[1] - y0) * k) for p in c]      # four points in the photo and where they belong
out = im.transform((w, h), Image.PERSPECTIVE, tuple(solve(to, c)), Image.BICUBIC, fillcolor=(128, 128, 128))
if a.white:
    x, y = (int(float(v)) for v in a.white.split(',')); s = max(4, W // 150); p = np.asarray(im.crop((x - s, y - s, x + s, y + s)), float).reshape(-1, 3).mean(0); g = p.mean() / p; out = Image.fromarray(np.clip(np.asarray(out, float) * g, 0, 255).astype(np.uint8)); print('white balance', g.round(2))
out.save(a.out, quality=93); print(f'{os.path.basename(a.out)}: {w} x {h}, {k:.1f} pixels to a centimetre' + ('' if a.paper else f' if the phone was held {a.height} m above it'))
