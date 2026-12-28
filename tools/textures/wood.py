# Oak veneer, worked out from how a log is cut: growth rings sliced at a shallow angle, pores in the soft part of each ring. Repeats without a seam.
# python3 wood.py   -> out/oak_c.webp (0.9 x 0.45 m), out/oak_n.webp. Already in app/textures.js
import sys; sys.dont_write_bytecode = True
from lib import *
W, H, LU, LV = 1536, 768, .9, .45
def soft(sx, sy, seed):                                  # smooth random field, grain runs along x, repeats
    a = np.random.default_rng(seed).normal(size=(H, W)); fy = np.fft.fftfreq(H)[:, None]; fx = np.fft.rfftfreq(W)[None]; a = np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * math.pi ** 2 * ((fx * sx) ** 2 + (fy * sy) ** 2)), s=(H, W)); return (a - a.mean()) / a.std()
v, u = np.mgrid[0:H, 0:W].astype(float); u = u / W; v = v / H * LV
def leaf(c, w, z0, amp, ph, gap):                        # one sheet of veneer: centre line c, half width w
    x = v - c - .012 * soft(420, 60, int(ph * 9) + 1); z = z0 + amp * (np.sin(2 * math.pi * (u + ph)) + .35 * np.sin(4 * math.pi * (u + ph * 1.7))) + .0035 * soft(200, 26, int(ph * 9) + 2); r = np.sqrt(x ** 2 + z ** 2) + .0007 * soft(90, 5, int(ph * 9) + 3); return r / gap
a = leaf(.11, .1125, .016, .012, .13, .0046); b = leaf(.335, .1125, .021, .014, .61, .0053); left = v < .2225; R = np.where(left, a, b)
f = R - np.floor(R); year = np.floor(R); tone = np.sin(year * 12.9898) * .5 + .5
late = np.clip((f - .35) / .5, 0, 1) ** 1.4 * (1 - np.clip((f - .93) / .07, 0, 1)); late = gaussw(late, .9); early = np.exp(-(f / .2) ** 2)
pore = np.clip(soft(13, .55, 40) - 1.15 + .95 * early, 0, 2); pore = np.minimum(pore, 1.2) * (.45 + .75 * early); fine = soft(34, .7, 41); ray = np.clip(soft(5, 1.6, 42) - 2.1, 0, 1)
h = .52 * late + .1 * tone - .42 * pore + .055 * fine; streak = soft(500, 9, 43); wide = soft(700, 70, 44)
light, dark = np.array([203, 160, 112.]) / 255, np.array([150, 104, 62.]) / 255; k = np.clip(.1 + .5 * late + .14 * (tone - .5) + .055 * fine + .07 * streak + .07 * wide, 0, 1)[..., None]; col = light * (1 - k) + dark * k
col *= (1 - .34 * np.clip(pore, 0, 1))[..., None]; col += (np.array([.05, .042, .028]) * ray[..., None]); col = np.where(left[..., None], col, col * np.array([1.015, 1.0, .985]))
c = np.clip(col, 0, 1); img = Image.fromarray((c * 255 + .5).astype(np.uint8)); img.save(OUT + 'oak_c.webp', quality=82, method=6); save(normal(gaussw(h, .8)[::2, ::2], 1.6), OUT + 'oak_n.webp', 80); print('average', (c.reshape(-1, 3).mean(0) * 255).round())
