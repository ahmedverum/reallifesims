"""Cloth, worked out once here and saved as finished shapes (out/*.json), so the page itself never has to simulate anything.
   A sheet is a grid of points held together by springs; it falls, hits the bed or the floor and comes to rest.
   python3 shapes.py duvet cushion     (each takes a few seconds). Copy duvet() to make your own bedding or a throw. Then run pack.py."""
import sys, json, base64, time
import numpy as np
from pathlib import Path
OUT = Path(__file__).parent / 'out'; OUT.mkdir(exist_ok=True)
rs = np.random.default_rng(5)

def smooth(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)
def bumps(shape, scale, seed=0, octaves=3):            # soft random hills, about -1..1. scale = grid cells per hill
    r = np.random.default_rng(seed); o = np.zeros(shape); a = 1.
    for k in range(octaves):
        s = max(1.5, scale / 2 ** k); h, w = int(shape[0] / s) + 3, int(shape[1] / s) + 3; g = r.uniform(-1, 1, (h, w))
        y, x = np.arange(shape[0]) / s, np.arange(shape[1]) / s; j, i = y.astype(int), x.astype(int); fy, fx = y - j, x - i; fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
        A, B, C, D = g[np.ix_(j, i)], g[np.ix_(j, i + 1)], g[np.ix_(j + 1, i)], g[np.ix_(j + 1, i + 1)]
        o += a * ((A * (1 - fx) + B * fx) * (1 - fy[:, None]) + (C * (1 - fx) + D * fx) * fy[:, None]); a *= .5
    return o

def pull(P, Q, L, wp, wq, a):                          # move two rows of points until they are L apart (a = how stretchy)
    d = P - Q; l = np.sqrt((d * d).sum(-1)) + 1e-9; c = (l - L) / l / (wp + wq + a); P -= d * (c * wp)[..., None]; Q += d * (c * wq)[..., None]

class Sheet:
    """X[rows, cols] = points. Lx, Ly = resting lengths along a row / down a column. W = 0 where a point is held still."""
    def __init__(s, X, Lx, Ly, stretch=2e-7, shear=2e-6, bend=2e-4, far=4, farbend=1e-3):
        s.X = X.astype(np.float64); s.V = np.zeros_like(s.X); s.W = np.ones(X.shape[:2]); m, n = X.shape[:2]
        s.Lx = np.broadcast_to(np.asarray(Lx, float), (m, n - 1)).copy(); s.Ly = np.broadcast_to(np.asarray(Ly, float), (m - 1, n)).copy()
        s.k = (stretch, shear, bend, farbend); s.far = far
    def groups(s):
        X, W, Lx, Ly = s.X, s.W, s.Lx, s.Ly; m, n = W.shape; g = []
        def add(A, B, L, c): g.append((X[A], X[B], L, W[A], W[B], c))
        sl = slice
        for o in (0, 1):
            e = (n - o) // 2; add((sl(None), sl(o, o + 2 * e - 1, 2)), (sl(None), sl(o + 1, o + 2 * e, 2)), Lx[:, o:o + 2 * e - 1:2], 0)
            e = (m - o) // 2; add((sl(o, o + 2 * e - 1, 2), sl(None)), (sl(o + 1, o + 2 * e, 2), sl(None)), Ly[o:o + 2 * e - 1:2], 0)
        D = np.sqrt(((Lx[:-1] + Lx[1:]) / 2) ** 2 + ((Ly[:, :-1] + Ly[:, 1:]) / 2) ** 2)
        for o in (0, 1):
            e = (m - o) // 2; a, b = sl(o, o + 2 * e - 1, 2), sl(o + 1, o + 2 * e, 2); L = D[o:o + 2 * e - 1:2]
            add((a, sl(None, -1)), (b, sl(1, None)), L, 1); add((a, sl(1, None)), (b, sl(None, -1)), L, 1)
        for step, c in ((2, 2), (s.far, 3)):
            if not step: continue
            cx, cy = np.cumsum(np.pad(Lx, ((0, 0), (1, 0))), 1), np.cumsum(np.pad(Ly, ((1, 0), (0, 0))), 0)
            for o in range(2 * step):
                i = np.arange(o, n - step, 2 * step)
                if len(i): e = sl(o, i[-1] + 1, 2 * step); f = sl(o + step, i[-1] + step + 1, 2 * step); add((sl(None), e), (sl(None), f), cx[:, f] - cx[:, e], c)
                i = np.arange(o, m - step, 2 * step)
                if len(i): e = sl(o, i[-1] + 1, 2 * step); f = sl(o + step, i[-1] + step + 1, 2 * step); add((e, sl(None)), (f, sl(None)), cy[f] - cy[e], c)
        return g
    def normals(s):
        X = s.X; dx = np.empty_like(X); dy = np.empty_like(X); dx[:, 1:-1] = X[:, 2:] - X[:, :-2]; dx[:, 0] = 2 * (X[:, 1] - X[:, 0]); dx[:, -1] = 2 * (X[:, -1] - X[:, -2]); dy[1:-1] = X[2:] - X[:-2]; dy[0] = 2 * (X[1] - X[0]); dy[-1] = 2 * (X[-1] - X[-2]); return np.cross(dx, dy) / 4

def run(sheets, steps, dt=1 / 600, grav=(0, -9.8, 0), damp=.995, push=None, hit=None, weld=None, hold=None):
    G = [s.groups() for s in sheets]; g = np.array(grav); i2 = 1 / dt ** 2
    for t in range(steps):
        for s, gr in zip(sheets, G):
            P0 = s.X.copy(); s.V += g * dt * (s.W > 0)[..., None]
            if push: s.V += push(s, t) * dt * (s.W > 0)[..., None]
            s.V *= damp; s.X += s.V * dt
            for A, B, L, wa, wb, c in gr: pull(A, B, L, wa, wb, s.k[c] * i2)
            if hit: hit(s, P0, t)
            if hold: hold(s, t)
            s.P0 = P0
        if weld: weld(sheets)
        for s in sheets: s.V = (s.X - s.P0) / dt; sp = np.sqrt((s.V ** 2).sum(-1, keepdims=True)); s.V *= np.minimum(1, 3 / (sp + 1e-9))

def slab(c, half, r):                                  # solid block with rounded edges: how far outside is a point, and which way is out
    c, half = np.array(c, float), np.array(half, float)
    def f(P):
        d = P - c; q = np.abs(d) - (half - r); o = np.maximum(q, 0); l = np.sqrt((o * o).sum(-1)); k = q.argmax(-1); ins = np.take_along_axis(q, k[..., None], -1)[..., 0]
        dist = np.where(l > 0, l, ins) - r; n = np.where((l > 0)[..., None], o / (l[..., None] + 1e-12), np.eye(3)[k]); return dist, n * np.where(d < 0, -1, 1)
    return f
def bounce(solids, thick, mu=.5):
    def f(s, P0, t):
        X = s.X; free = s.W > 0
        for b in solids:
            d, n = b(X); hit = (d < thick) & free
            if hit.any():
                p = thick - d[hit]; X[hit] += n[hit] * p[:, None]; mv = X[hit] - P0[hit]; tn = mv - n[hit] * (mv * n[hit]).sum(-1, keepdims=True); l = np.sqrt((tn ** 2).sum(-1)) + 1e-12; X[hit] -= tn * np.minimum(1, mu * p / l)[:, None]
        low = X[..., 1] < thick; X[..., 1] = np.where(low & free, thick, X[..., 1])
    return f

def save(name, *grids, extra=None):
    A = [np.asarray(g, float) for g in grids]; lo = np.min([a.reshape(-1, 3).min(0) for a in A], 0); hi = np.max([a.reshape(-1, 3).max(0) for a in A], 0)
    q = np.concatenate([np.round((a.reshape(-1, 3) - lo) / (hi - lo) * 65535 - 32768).astype('<i2').ravel() for a in A])
    o = {'n': [[a.shape[1] - 1, a.shape[0] - 1] for a in A], 'lo': [round(float(v), 5) for v in lo], 'hi': [round(float(v), 5) for v in hi], 'd': base64.b64encode(q.tobytes()).decode()}
    if extra: o.update(extra)
    p = OUT / f'{name}.json'; p.write_text(json.dumps(o, separators=(',', ':'))); print(name, [a.shape for a in A], 'lo', lo.round(3), 'hi', hi.round(3), f'{p.stat().st_size / 1024:.0f} KB')

W0, L0, TOP = 1.53, 2.03, .54                          # the bed it is made for: width, length, how high the mattress is
def bed_solids(): return [slab((0, TOP / 2 + .06, 0), (W0 / 2, TOP / 2 - .06, L0 / 2), .045), slab((0, .24, 0), (W0 / 2 + .03, .075, L0 / 2 + .03), .012)]   # the mattress, and the wooden frame around it

def calm(X, n=2, k=.5, edge=True):                     # iron out the grid-sized jitter without shrinking the shape
    for _ in range(n):
        for f in (k, -k * 1.04):
            Y = X.copy(); Y[1:-1, 1:-1] += f * ((X[2:, 1:-1] + X[:-2, 1:-1] + X[1:-1, 2:] + X[1:-1, :-2]) / 4 - X[1:-1, 1:-1])
            if edge:
                for i in (0, -1): Y[i, 1:-1] += f * ((X[i, 2:] + X[i, :-2]) / 2 - X[i, 1:-1]); Y[1:-1, i] += f * ((X[2:, i] + X[:-2, i]) / 2 - X[1:-1, i])
            X = Y
    return X
def hills(x, y, sd):                                   # soft random hills at any points, one per unit, -1..1
    g = np.random.default_rng(sd).uniform(-1, 1, (64, 64)); i, j = np.floor(x).astype(int), np.floor(y).astype(int); a, b = x - i, y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); G = lambda q, w: g[w % 64, q % 64]
    return (G(i, j) * (1 - a) + G(i + 1, j) * a) * (1 - b) + (G(i, j + 1) * (1 - a) + G(i + 1, j + 1) * a) * b

def crumple(X, U, V):                                  # washed cloth is never smooth: small slanting puckers all over, stronger where it hangs
    n = np.cross(np.gradient(X, axis=1), np.gradient(X, axis=0)); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12; n *= np.sign(n[n.shape[0] // 2, n.shape[1] // 2, 1]); a = 0
    for k, (t, lx, ly, h) in enumerate([(.7, .042, .15, .0019), (-.8, .045, .17, .0019), (.1, .075, .24, .0026), (1.5, .08, .26, .0018)]):
        x, y = (U * np.cos(t) - V * np.sin(t)) / lx, (U * np.sin(t) + V * np.cos(t)) / ly; a = a + h * hills(x + .9 * hills(x * .3 + 7 * k, y * .8, 60 + k), y + 13 * k, 70 + k)
    return X + n * (a * (.8 + .7 * smooth(W0 / 2 - .04, W0 / 2 + .06, np.abs(U))))[..., None]

def square(F, B, k=.62):                               # loosely filled: the sides stay nearly straight, only the corners point
    c = np.abs(F[np.ix_([0, -1], [0, -1])][..., :2]).mean(); u = np.linspace(-c, c, F.shape[0]); G = np.stack(np.meshgrid(u, u), -1); o = []
    for X in (F, B): X = X.copy(); X[..., :2] += (G - X[..., :2]) * k; X[..., 2] *= 1.22; o.append(X)
    return o

def ridges(U, V, seed, size, warp=.5):                 # long soft creases, 0..1
    r = np.random.default_rng(seed); o = 0; n = hills
    for k in range(3):
        t = r.uniform(-.7, .7); x, y = (U * np.cos(t) - V * np.sin(t)) / size[0], (U * np.sin(t) + V * np.cos(t)) / size[1]; w = n(x * .7 + 9 * k, y * 1.6 + 3, seed + k); q = n(x + warp * w, y + 11 * k, seed + 40 + k)
        o = np.maximum(o, np.exp(-(q * 5.5) ** 2) * smooth(-.25, .45, n(x * .5 + 5, y * .8 + 17 * k, seed + 80 + k)))
    return o

def duvet():
    s = .024; side = .37; foot = .3; head = .42          # how far it hangs down the sides and the end, and where it starts below the pillows
    nx = round((W0 + 2 * side) / s); nz = round((L0 - head + foot) / s); u = np.linspace(-W0 / 2 - side, W0 / 2 + side, nx + 1); v = -L0 / 2 + head + np.linspace(0, L0 - head + foot, nz + 1); dx, dz = u[1] - u[0], v[1] - v[0]
    U, V = np.meshgrid(u, v); X = np.stack([U, np.full_like(U, TOP + .02) + .004 * bumps(U.shape, 9, 3), V], -1)
    over = np.clip((np.abs(U) - W0 / 2) / side, 0, 1); low = np.clip((V - L0 / 2) / foot, 0, 1); ez = 1 + .05 * over ** 1.3 * (.8 + .5 * bumps(U.shape, 24, 31, 1)); ex = 1 + .05 * low ** 1.3 * (.8 + .5 * bumps(U.shape, 24, 37, 1))   # spare cloth towards the hem makes the waves
    q = Sheet(X, dx * (ex[:, :-1] + ex[:, 1:]) / 2, dz * (ez[:-1] + ez[1:]) / 2, stretch=6e-8, shear=3e-6, bend=6e-5, far=4, farbend=6e-4); wind = bumps(U.shape, 20, 41, 2); hang = np.maximum(over, low)
    def push(s, t):
        n = s.normals(); n /= np.sqrt((n * n).sum(-1, keepdims=True)) + 1e-9; return -n * (wind * 8 * np.exp(-t / 500))[..., None] * (hang > 0)[..., None]
    run([q], 1700, push=push, hit=bounce(bed_solids(), .014, .7), damp=.988); X = calm(q.X, 3)
    inside = smooth(0, .12, W0 / 2 - np.abs(U)) * smooth(0, .1, L0 / 2 - V) * smooth(0, .12, V - v[0]); X[..., 1] += inside * (.02 + .012 * ridges(U, V, 3, (.2, .7)) + .006 * bumps(U.shape, 12, 19, 2))   # filled: it stands up a little, with long soft creases
    save('duvet_s', crumple(X, U, V), extra={'bed': [W0, L0], 'top': TOP})

def cushion(N=44, S=.47, fill=.0175, name='cushion_s'):
    # two squares sewn together round the edge and filled: the corners pull in and the edges pucker by themselves
    u = np.linspace(-S / 2, S / 2, N + 1); U, V = np.meshgrid(u, u); d = S / N; r = np.minimum(S / 2 - np.abs(U), S / 2 - np.abs(V))
    mk = lambda g, seed: Sheet(np.stack([U, V, g * (.003 + .035 * np.sqrt(np.clip(r / S * 2, 0, 1))) + .0025 * bumps(U.shape, 5, seed)], -1), d, d, stretch=6e-8, shear=8e-7, bend=1.6e-5, far=0)
    F, B = mk(1, 2), mk(-1, 8); vol = [0.]
    def push(s, t):
        if s is F: vol[0] = ((F.X * F.normals()).sum() - (B.X * B.normals()).sum()) / 3
        return (1 if s is F else -1) * s.normals() / d ** 2 * min(1, t / 400) * np.clip(1 - vol[0] / fill, -.3, 1) * 900
    def weld(sh):
        for ix in ((0, slice(None)), (-1, slice(None)), (slice(None), 0), (slice(None), -1)): m = (F.X[ix] + B.X[ix]) / 2; F.X[ix] = m; B.X[ix] = m
        c = (F.X.mean((0, 1)) + B.X.mean((0, 1))) / 2; F.X -= c; B.X -= c
    run([F, B], 1700, grav=(0, 0, 0), push=push, weld=weld, damp=.97); print('fill', round(vol[0], 4), 'thick', round(F.X[..., 2].max() - B.X[..., 2].min(), 3)); save(name, *square(calm(F.X, 1, .4, False), calm(B.X, 1, .4, False)), extra={'s': S}); return F.X

if __name__ == '__main__':
    for n in sys.argv[1:] or ['duvet', 'cushion']: t = time.time(); globals()[n](); print(n, f'{time.time() - t:.1f} s')
