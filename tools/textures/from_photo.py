"""Turns a photo of a real surface into a picture for the 3D room. Saves into my/textures/ and repacks my/textures.js.

  A surface that repeats (carpet, wall, curtain, bedding, upholstery):
      python3 from_photo.py tile carpet photo.HEIC --corners 610,820 2410,800 2530,2300 480,2330 --metres 0.6 --colour "#8d867c"
  A flat thing with its own picture (poster, rug, book cover, notice board):
      python3 from_photo.py cut poster photo.HEIC --corners 610,820 2410,800 2530,2300 480,2330 --ratio 0.7

  --corners  the four corners of the piece in the photo, in pixels: top left, top right, bottom right, bottom left. Choose a rectangle that is
             really square on the surface (use a carpet seam, a book laid on the carpet, the frame of the poster); the slant of the photo is taken out.
             Leave it out to use the middle of a photo taken straight on.
  --metres   how wide that patch really is. The result says how big one repeat is: put that number in my/room.js as the size.
  --colour   the true daylight colour, when the photo was taken under yellow lamps. Judge it against something white in the same photo.
  --ratio    width divided by height of the flat thing. --flat keeps the light in the photo as it is.
"""
import argparse, os, subprocess, sys
import numpy as np
from lib import *
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('what', choices=['tile', 'cut']); ap.add_argument('name'); ap.add_argument('photo')
ap.add_argument('--corners', nargs=4); ap.add_argument('--metres', type=float, default=.5); ap.add_argument('--colour'); ap.add_argument('--ratio', type=float); ap.add_argument('--flat', action='store_true'); ap.add_argument('--size', type=int, default=768); a = ap.parse_args()
im = load(a.photo); W, H = im.size
if a.corners: q = [tuple(float(v) for v in c.split(',')) for c in a.corners]
else: s = min(W, H) * .8; q = [(W / 2 - s / 2, H / 2 - s / 2), (W / 2 + s / 2, H / 2 - s / 2), (W / 2 + s / 2, H / 2 + s / 2), (W / 2 - s / 2, H / 2 + s / 2)]
wide = (math.dist(q[0], q[1]) + math.dist(q[3], q[2])) / 2; high = (math.dist(q[0], q[3]) + math.dist(q[1], q[2])) / 2
out = os.path.join(HERE, '..', '..', 'my', 'textures'); os.makedirs(out, exist_ok=True)
if a.what == 'cut':
    r = a.ratio or wide / high; w = min(1400, int(wide if r >= 1 else high * r)); warp(im, q, w, round(w / r)).save(f'{out}/{a.name}.webp', quality=86, method=6); print(f'{a.name}: {w} x {round(w / r)}')
else:
    n = a.size; o = n // 4; big = n + o; p = warp(im, q, big, big); light = srgb2lin(p) if a.flat else level(p, big / 7)      # evens out light and shadow
    pic = paint(light, a.colour) if a.colour else lin2srgb(light); t = tile(srgb2lin(pic), n, o); c = lin2srgb(t); save(c, f'{out}/{a.name}_c.webp', 84)
    g = srgb2lin(c).mean(-1); g = (g - g.mean()) / (g.std() + 1e-6); save(normal(gaussw(g, .8), .8), f'{out}/{a.name}_n.webp', 80)
    print(f'{a.name}_c (colour) and {a.name}_n (relief): one repeat covers {a.metres * n / big:.2f} m')
subprocess.run([sys.executable, os.path.join(HERE, 'pack.py')], check=True)
