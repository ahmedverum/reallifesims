/* Room: the 3D engine behind window.Room (the API is in docs/ENGINE.md).
   Classic script, because the page is opened straight from disk; three.js comes in through the page's import map.

   How it gets its look: the light in the room is worked out for real, once, and kept in a "light atlas" (every patch of wall
   and every corner of furniture owns a cell in it). Daylight from the windows, the ceiling lights, lamps and the light that
   bounces around are all in there. It is refreshed when something moves; when nothing moves nothing is drawn.

   Good to know when using it:
   - every x, y (add, the 'tip' event) is in page pixels, like event.clientX / clientY
   - 'change' fires after any change (selection, items, undo, settings, closet, saved options). It stays quiet while
     setControl(..., done=false) is called from a slider that is being dragged: read selected() for the fresh text
   - everything except start() can be called before the room is ready; it is remembered or returns something empty

   Parts: events · room data · materials · building pieces · room shell · closet · solids (melting meshes, light cells) ·
   light (the atlas) · look (shaders) · items · history · selection · camera · walking · pointer · drawing · pictures · start · API */
(() => {
'use strict';
const PI = Math.PI, T = .1;   // T = wall thickness
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, ease = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

/* ================= events ================= */
const listeners = {};
const on = (ev, fn) => { (listeners[ev] ??= new Set()).add(fn); return () => listeners[ev].delete(fn); };
const emit = (ev, data) => { for (const fn of listeners[ev] || []) { try { fn(data); } catch (e) { console.error(e); } } };
const say = text => emit('message', text);
const changed = () => { emit('change'); wake(); };

/* ================= filled in by start() ================= */
let THREE, V3, V2, OrbitControls, RoundedBox, creased, TYPES = {}, kit, rng, M;
let host, renderer, canvas, scene, camera, orbit, ray, ndc, floorPlane;
let started = null, ready = false, active = true, background = '#1f2228';

/* ================= room data =================
   The room is described in my/room.js (example/room.js while there is none): the corners of the floor, what is in the walls, the closet,
   colours and furniture. Everything in metres. Looking down on the floor plan, x runs to the right and z towards you.
   Wall 0 runs from corner 0 to corner 1, and so on. Along a wall, distances count from its left end as you stand in the room and face it. */
const PLAN = window.MY_ROOM || {};
const OUTLINE = (PLAN.outline || [[0, 0], [3.6, 0], [3.6, 4], [0, 4]]).map(p => [+p[0], +p[1]]);
if (OUTLINE.reduce((s, [x, z], i) => { const [X, Z] = OUTLINE[(i + 1) % OUTLINE.length]; return s + x * Z - X * z; }, 0) < 0) console.error('my/room.js: list the corners clockwise, as seen from above');
const span = (pts, k) => { const a = pts.map(p => p[k]); return [Math.min(...a), Math.max(...a)]; };
const DEFAULT_ROOM = { W: span(OUTLINE, 0)[1], D: span(OUTLINE, 1)[1], H: PLAN.height || 2.5 };
const DEFAULT_ITEMS = PLAN.furniture || [];
const SIZES = [['W', 'Width'], ['D', 'Depth'], ['H', 'Ceiling height']];
let ROOM = { ...DEFAULT_ROOM };
let roomGroup = null, walls = [], doors = [], insideOnly = [], gridLines = null;
const doorState = { closet: false, entry: !!PLAN.door?.open };
let clothes = [];   // what setClothes gave us
// a few plain things so the closet is not bare before the wardrobe is filled
const SAMPLE = [['#e9e6df', 'Rail', 'Shirts'], ['#c9d3df', 'Rail', 'Shirts'], ['#2b2f3a', 'Rail', 'Jackets'], ['#8d9a86', 'Rail', 'Knitwear'], ['#33363c', 'Low rail', ''], ['#b49a78', 'Low rail', ''], ['#4a5a72', 'Low rail', ''], ['#ddd3c0', 'Shelf', ''], ['#6d7079', 'Shelf', ''], ['#49503d', 'Shelf', ''], ['#e7e7e6', 'Floor', 'Runners'], ['#5a3b2a', 'Floor', 'Boots']].map(([hex, where, cat]) => ({ hex, where, cat, name: '' }));
const inPlace = where => (clothes.length ? clothes : SAMPLE).filter(c => c.where === where);

const corners = () => OUTLINE.map(([x, z]) => [x * ROOM.W / DEFAULT_ROOM.W, z * ROOM.D / DEFAULT_ROOM.D]);
function frameOf(a, b) { const len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len; return { ax: a[0], az: a[1], dx, dz, nx: -dz, nz: dx, len }; }   // a wall's own frame: d = along it, n = into the room
const wallFrame = i => { const c = corners(), n = c.length; return frameOf(c[i % n], c[(i + 1) % n]); };
const spotOf = (w, u, into = 0) => [w.ax + w.dx * u + w.nx * into, w.az + w.dz * u + w.nz * into];
const inFrame = (w, x, z) => [(x - w.ax) * w.dx + (z - w.az) * w.dz, (x - w.ax) * w.nx + (z - w.az) * w.nz];
const placeAt = (g, w) => { g.position.set(w.ax, 0, w.az); g.rotation.y = Math.atan2(-w.dz, w.dx); return g; };
// an opening keeps its size when the room is made bigger or smaller, and stays at the same share of its wall
function opening(o) { const len = wallFrame(o.wall).len, was = frameOf(OUTLINE[o.wall], OUTLINE[(o.wall + 1) % OUTLINE.length]).len, w = Math.min(o.to - o.from, len - .12), m = clamp((o.from + o.to) / 2 * len / was, w / 2 + .06, len - w / 2 - .06); return [m - w / 2, m + w / 2]; }
// height of the ceiling. slope: { wall, start, low } = it starts to come down `start` metres before that wall and is `low` high there
function ceilAt(x, z) { const s = PLAN.slope, H = ROOM.H; if (!s) return H; const d = inFrame(wallFrame(s.wall), x, z)[1], low = Math.min(s.low, H); return d >= s.start ? H : mix(low, H, Math.max(0, d) / s.start); }
function bends(w) { const s = PLAN.slope; if (!s) return []; const q = wallFrame(s.wall), k = w.dx * q.nx + w.dz * q.nz, u = (s.start - inFrame(q, w.ax, w.az)[1]) / k; return Math.abs(k) > 1e-6 && u > .001 && u < w.len - .001 ? [u] : []; }   // where that starts, along another wall
// the built-in closet: a box behind one wall. o0..o1 is its opening, u0..u1 its inside, v0..v1 its depth (negative: behind the wall)
let shut = null;
function closetBox() { const c = PLAN.closet; if (!c) return null; const w = wallFrame(c.wall), [o0, o1] = opening(c), u0 = o0 - (c.left ?? .1), u1 = o1 + (c.right ?? .1); return { w, o0, o1, u0, u1, v0: -T, v1: -T - (c.depth || .6), H: Math.min(c.height || 9, ...[u0, u1].map(u => ceilAt(...spotOf(w, clamp(u, 0, w.len))))) }; }
const inCloset = (x, z) => { if (!shut) return false; const [u, v] = inFrame(shut.w, x, z); return u > shut.u0 && u < shut.u1 && v <= 0 && v > shut.v1 && (v < shut.v0 || (u > shut.o0 && u < shut.o1)); };
function inShape(o, x, z) { let ins = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [xi, zi] = o[i], [xj, zj] = o[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; }
const onLine = (x, z, a, b) => { const w = frameOf(a, b), u = clamp(inFrame(w, x, z)[0], 0, w.len); return spotOf(w, u); };   // nearest spot on a piece of wall
const nearest = (c, x, z) => c.map((a, i) => onLine(x, z, a, c[(i + 1) % c.length])).sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z))[0];
function heart() {   // the most open spot: reflections are taken there, and new furniture lands there
  const c = corners(), [x0, x1] = span(c, 0), [z0, z1] = span(c, 1), X = (x0 + x1) / 2, Z = (z0 + z1) / 2; let best = [X, Z], top = -9;
  for (let i = 1; i < 14; i++) for (let j = 1; j < 14; j++) { const x = mix(x0, x1, i / 14), z = mix(z0, z1, j / 14); if (!inShape(c, x, z)) continue; const [a, b] = nearest(c, x, z), s = Math.hypot(a - x, b - z) - .05 * Math.hypot(x - X, z - Z); if (s > top) { top = s; best = [x, z]; } }
  return best;
}
const cutShape = (pts, f) => { const o = []; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], a = f(p), b = f(q); if (a >= 0) o.push(p); if (a * b < 0) { const t = a / (a - b); o.push([mix(p[0], q[0], t), mix(p[1], q[1], t)]); } }); return o; };   // the part of a shape where f is not negative
function outwards(c, k) { return c.map((p, i) => { const a = frameOf(c[(i - 1 + c.length) % c.length], p), b = frameOf(p, c[(i + 1) % c.length]), den = 1 + a.nx * b.nx + a.nz * b.nz; return [p[0] - k * (a.nx + b.nx) / den, p[1] - k * (a.nz + b.nz) / den]; }); }   // the outline moved out by k, corners mitred

/* ================= materials =================
   Shape textures use metres as their coordinates, so a tile keeps its real size on any wall. */
const picsLoading = new Set();
function pic(name, size, colour = true, fit = null) {
  const t = new THREE.Texture(); t.wrapS = t.wrapT = fit ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; if (size) t.repeat.set(1 / size, 1 / size);
  const src = window.ROOM_TEX?.[name]; if (!src) return null;
  const im = new Image(); picsLoading.add(name); im.onload = im.onerror = () => { if (im.width) { t.image = im; t.needsUpdate = true; } picsLoading.delete(name); recolour(); wake(); }; im.src = src; return t;
}
// relief worked out from a picture: dark = deep. Used for the carpet pile and the cloth.
function reliefOf(tex, strength) {
  const n = new THREE.Texture(); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.anisotropy = 8; n.repeat.copy(tex.repeat);
  const go = () => {
    const im = tex.image; if (!im?.width) return setTimeout(go, 60);
    const w = im.width, h = im.height, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, w, h), s = d.data, H = new Float32Array(w * h); for (let i = 0; i < w * h; i++) H[i] = Math.log(8 + s[i * 4] + s[i * 4 + 1] * 2 + s[i * 4 + 2]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, gx = (H[y * w + (x + 1) % w] - H[y * w + (x + w - 1) % w]) * strength, gy = (H[((y + 1) % h) * w + x] - H[((y + h - 1) % h) * w + x]) * strength, l = 127.5 / Math.hypot(gx, gy, 1);
      s[i * 4] = 127.5 - gx * l; s[i * 4 + 1] = 127.5 + gy * l; s[i * 4 + 2] = 127.5 + l; s[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0); n.image = c; n.needsUpdate = true; wake();
  };
  go(); return n;
}
// a small drawing made in code
function drawn(w, h, draw, repeat) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
/* Floors and the view outside, drawn here while there are no pictures of the real ones */
function boards(along) {   // floorboards: every board is another cut of the oak veneer, a little lighter or darker, with a thin joint
  const WIDE = .14, N = 16, S = 2048, k = S / (WIDE * N), t = new THREE.Texture(), im = new Image(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(1 / (WIDE * N), 1 / (WIDE * N)); if (along === 'z') t.rotation = PI / 2;
  im.onload = () => {
    const c = document.createElement('canvas'), r = rng(11); c.width = c.height = S; const g = c.getContext('2d'), p = g.createPattern(im, 'repeat'), f = k * .9 / im.width;
    for (let i = 0; i < N; i++) {
      const y = i * S / N, h = S / N, cut = [r() * S]; cut.push((cut[0] + S * (.38 + r() * .24)) % S); cut.sort((a, b) => a - b);
      for (const [a, b] of [[cut[0], cut[1]], [cut[1], cut[0] + S]]) for (const s of b > S ? [0, -S] : [0]) {
        g.save(); g.beginPath(); g.rect(a + s, y, b - a, h); g.clip(); p.setTransform(new DOMMatrix().translate(a + s + cut[0] * 3.7 % S, y - Math.floor((a * 7.3 + i * 131) % 300)).scale(f)); g.fillStyle = p; g.fillRect(a + s, y, b - a, h);
        const q = fr(a * .0137 + i * .618); g.fillStyle = q > .5 ? `rgba(255,240,215,${(q - .5) * .22})` : `rgba(40,22,8,${(.5 - q) * .36})`; g.fillRect(a + s, y, b - a, h); g.fillStyle = 'rgba(28,16,8,.62)'; g.fillRect(a + s, y, 1.6, h); g.restore();
      }
      g.fillStyle = 'rgba(28,16,8,.66)'; g.fillRect(0, y, S, 1.7); g.fillStyle = 'rgba(255,240,215,.10)'; g.fillRect(0, y + 1.7, S, 1.5);
    }
    t.image = c; t.needsUpdate = true; recolour(); wake();
  };
  im.src = window.ROOM_TEX?.oak_c || ''; return t;
}
const pile = () => { const t = drawn(768, 768, (g, w, h) => { const r = rng(5); g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, w, h); for (let i = 0; i < 26000; i++) { const x = r() * w, y = r() * h, l = 4 + r() * 9, a = r() * 6.3, v = 150 + r() * 105; g.strokeStyle = `rgba(${v},${v},${v},.5)`; g.lineWidth = 1.6 + r() * 1.6; for (const X of x < 14 ? [0, w] : x > w - 14 ? [0, -w] : [0]) for (const Y of y < 14 ? [0, h] : y > h - 14 ? [0, -h] : [0]) { g.beginPath(); g.moveTo(x + X, y + Y); g.lineTo(x + X + Math.cos(a) * l, y + Y + Math.sin(a) * l); g.stroke(); } } }, true); t.repeat.set(1 / .42, 1 / .42); return t; };   // carpet
const scenery = () => drawn(1536, 768, (g, w, h) => {   // trees, hedge and lawn, far away and out of focus
  const r = rng(12), sky = g.createLinearGradient(0, 0, 0, h * .6); [[0, '#9fbbd8'], [.6, '#cfdde8'], [1, '#e9ece9']].forEach(([p, c]) => sky.addColorStop(p, c)); g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const blob = (x, y, a, b, c, o) => { g.globalAlpha = o; g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, r() - .5, 0, 7); g.fill(); };
  g.filter = 'blur(16px)'; for (let i = 0; i < 34; i++) blob(r() * w, h * (.06 + r() * .34), 50 + r() * 130, 12 + r() * 26, '#ffffff', .16 + r() * .2);
  g.filter = 'blur(9px)'; for (let i = 0; i < 60; i++) blob(i / 59 * w, h * (.555 + r() * .02), 40 + r() * 40, 16 + r() * 26, ['#8ea79f', '#9ab0a4', '#839c93'][i % 3], .9);
  g.filter = 'blur(6px)'; for (const [n, y, s, set] of [[90, .57, 46, ['#5f7158', '#6d7d62', '#4f614c', '#7b8a6c']], [120, .61, 34, ['#42543f', '#516449', '#5f7253', '#384936']]]) for (let i = 0; i < n; i++) { const x = r() * w, k = .5 + .5 * Math.sin(x * .011 + n) * Math.sin(x * .0043 + 2); blob(x, h * y - k * s * 1.7 * r(), s * (.35 + r() * .8), s * (.35 + r() * .7), set[Math.floor(r() * 4)], .85); }
  g.filter = 'none'; g.globalAlpha = 1; const lawn = g.createLinearGradient(0, h * .63, 0, h); [[0, '#7d8a66'], [.35, '#86926b'], [1, '#6c7a56']].forEach(([p, c]) => lawn.addColorStop(p, c)); g.fillStyle = lawn; g.fillRect(0, h * .645, w, h);
  g.filter = 'blur(5px)'; for (let i = 0; i < 260; i++) blob(r() * w, h * (.65 + r() * .35), 30 + r() * 90, 3 + r() * 9, r() > .5 ? '#98a37c' : '#5f6e4b', .16); for (let i = 0; i < 70; i++) blob(r() * w, h * (.638 + r() * .02), 20 + r() * 40, 8 + r() * 12, ['#3c5638', '#49663f'][i % 2], .8); g.filter = 'none'; g.globalAlpha = 1;
});
const fabrics = {};
const cloth = hex => fabrics[hex] ??= new THREE.MeshStandardMaterial({ color: hex, roughness: .95, normalMap: M.weave, normalScale: new V2(.5, .5), side: THREE.DoubleSide });
/* Colours come from my/room.js. A surface can also use a picture from my/textures.js (window.ROOM_TEX): { picture: 'floor', size: .8 } = that picture, repeating every 0.8 m */
function makeMaterials() {
  const std = (color, roughness, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...o }), F = PLAN.floor || {}, W = PLAN.walls || {}, K = PLAN.curtains || {}, relief = (name, size, k) => ({ normalMap: pic(name, size, false), normalScale: new V2(k, k) });
  const floor = F.picture ? pic(F.picture, F.size || 1) : F.kind === 'carpet' ? pile() : boards(F.along), drape = K.picture && pic(K.picture, K.size || .25), paint = W.picture && pic(W.picture, W.size || .5);
  M = { weave: pic('weave_n', .06, false) };
  Object.assign(M, {
    wall: std(paint ? W.colour || '#ffffff' : W.colour || '#e4dfd6', .86, { map: paint || null, ...(W.relief ? relief(W.relief, W.reliefSize || W.size || .5, W.strength || .5) : relief('paint_n', .3, .5)) }),
    cut: std('#d8d2c9', .9),                                                         // backs and cut edges of walls, only seen from above
    trim: std(PLAN.trim || '#f1efe9', .34), door: std(PLAN.doorColour || PLAN.trim || '#f1efe9', .38), ceiling: std(PLAN.ceiling || '#f0ede7', .95), frame: std(PLAN.frames || PLAN.trim || '#f1efe9', .38),
    floor: std(F.colour || '#ffffff', F.kind === 'carpet' || F.soft ? 1 : F.shine ?? .48, { map: floor, normalMap: floor && reliefOf(floor, F.kind === 'carpet' || F.soft ? .55 : .3), normalScale: new V2(.5, .5) }),
    curtain: std(drape ? K.colour || '#ffffff' : K.colour || '#dcd6ca', .95, { map: drape || null, normalMap: drape ? reliefOf(drape, 1) : M.weave, normalScale: new V2(.6, .6), side: THREE.DoubleSide }),
    lamp: std('#fff', .4, { emissive: '#ffdcae', emissiveIntensity: 9 }), globe: std('#fff', .3, { emissive: '#ffe6c8', emissiveIntensity: 2.6 }), paving: std('#a19c92', .9), chrome: std('#d8dade', .2, { metalness: 1 }), steel: std('#bdbbb6', .34, { metalness: .9 }), brass: std('#8f8878', .45, { metalness: .6 }),
    black: std('#17171a', .42), dark: std('#0f0f11', .9), gap: std('#8a8883', .9), white: std('#eeece6', .45), wood: std('#b98a55', .5),
    glass: std('#000000', .02, { envMapIntensity: .16, transparent: true, opacity: .06, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    view: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.25), map: (PLAN.outside?.picture && pic(PLAN.outside.picture, 0, true, true)) || scenery() }),
  });
  M.view.map.wrapS = THREE.MirroredRepeatWrapping;
  M.curtain.userData.through = .3; M.floor.userData.pile = F.kind === 'carpet' || !!F.soft; M.glass.userData.glass = true; M.door.userData.crease = M.curtain.userData.crease = true;
  M.blocker = std('#8a8a8a', 1, { visible: false });   // never seen: stands in for something detailed when shadows are worked out
}

/* ================= building pieces ================= */
function mesh(geo, mat, p) { const m = new THREE.Mesh(geo, mat); if (p) p.add(m); return m; }
// a box with softened edges: the edges are flat strips, shaded as if they were round
function softBox(w, h, d, k) {
  const S = [w / 2, h / 2, d / 2], pos = [], nor = [], idx = [], at = (s, face) => ((s[0] > 0 ? 1 : 0) + (s[1] > 0 ? 2 : 0) + (s[2] > 0 ? 4 : 0)) * 3 + face;
  for (let c = 0; c < 8; c++) { const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1]; for (let f = 0; f < 3; f++) for (let a = 0; a < 3; a++) { pos.push(s[a] * (S[a] - (a === f ? 0 : k))); nor.push(a === f ? s[a] : 0); } }
  const add = (q, out) => { const [A, B, C] = q.map(i => pos.slice(i * 3, i * 3 + 3)), u = [0, 1, 2].map(i => B[i] - A[i]), v = [0, 1, 2].map(i => C[i] - A[i]), t = (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1] + (u[0] * v[1] - u[1] * v[0]) * out[2]; if (t < 0) q.reverse(); for (let i = 1; i < q.length - 1; i++) idx.push(q[0], q[i], q[i + 1]); };
  const P = (a, sa, b, sb, c, sc) => { const s = [0, 0, 0]; s[a] = sa; s[b] = sb; s[c] = sc; return s; };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (const s of [-1, 1]) add([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => at(P(a, s, b, x, c, y), a)), P(a, s, b, 0, c, 0));
    for (const x of [-1, 1]) for (const y of [-1, 1]) add([at(P(a, -1, b, x, c, y), b), at(P(a, 1, b, x, c, y), b), at(P(a, 1, b, x, c, y), c), at(P(a, -1, b, x, c, y), c)], P(a, 0, b, x, c, y));
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) add([0, 1, 2].map(f => at([x, y, z], f)), [x, y, z]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.userData.box = true; return g;
}
// a box given by its edges, with slightly rounded corners so it catches the light like painted wood
function slab(g, x0, x1, y0, y1, z0, z1, mat, r = .003) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0), k = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const m = mesh(k > 4e-4 ? softBox(w, h, d, k) : new THREE.BoxGeometry(w, h, d), mat, g); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return m;
}
const shapeOf = pts => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); s.closePath(); return s; };
const holeOf = (x0, x1, y0, y1) => { const h = new THREE.Path(); h.moveTo(x0, y0); h.lineTo(x0, y1); h.lineTo(x1, y1); h.lineTo(x1, y0); h.closePath(); return h; };
function panel(g, x0, x1, y0, y1, z0, z1, mat, holes, b = .004) {   // a board with openings, edges softened
  const s = shapeOf([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); holes.forEach(h => s.holes.push(holeOf(...h)));
  const m = mesh(new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }), mat, g); m.position.z = z0 + b; return m;
}
// run a profile ([out from the wall, up] points) from A to B. The points are in the wall's own frame: x along, y up, z into the room
function mould(g, prof, A, B, mat, crease = .6) {
  const a = new V3(...A), b = new V3(...B), dir = b.clone().sub(a), l = dir.length(); dir.normalize();
  const n = prof.length - 1, N = prof.slice(0, n).map(([x, y], i) => { const dx = prof[i + 1][0] - x, dy = prof[i + 1][1] - y, k = Math.hypot(dx, dy); return [dy / k, -dx / k]; }), pos = [], nor = [], idx = [];   // the sides one after another; the last point does not join the first, that side is against the wall
  const soft = (i, j) => { const p = N[i], q = N[j]; if (!q || p[0] * q[0] + p[1] * q[1] < Math.cos(crease)) return p; const x = p[0] + q[0], y = p[1] + q[1], k = Math.hypot(x, y); return [x / k, y / k]; };
  for (let i = 0; i < n; i++) { const p = prof[i], q = prof[i + 1], a = soft(i, i - 1), b = soft(i, i + 1), v = i * 4; pos.push(...p, 0, ...q, 0, ...q, l, ...p, l); nor.push(...a, 0, ...b, 0, ...b, 0, ...a, 0); idx.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  const back = dir.clone().negate(), out = new V3(0, 0, 1), up = new V3().crossVectors(back, out);
  const m = mesh(geo, mat, g); m.applyMatrix4(new THREE.Matrix4().makeBasis(out, up, back).setPosition(b)); m.userData.noShadow = true; return m;   // too small to cast a shadow worth working out
}
const SKIRT = [[.014, 0], [.014, .080], [.0115, .087], [.006, .092], [0, .092]];   // skirting board, and the small hollow cornice under the ceiling
const COVE = (() => { const p = [[0, -.040], [.004, -.040]]; for (let i = 5; i >= 0; i--) { const a = i / 5 * PI / 2; p.push([.038 - Math.sin(a) * .032, -.004 - (1 - Math.cos(a)) * .032]); } p.push([.040, .002]); return p; })();
function tube(g, pts, r, mat, seg = 8, steps = 24) { const m = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new V3(...p))), steps, r, seg), mat, g); if (r < .01) m.userData.noShadow = true; return m; }
function lathe(g, pts, mat, seg = 28) { return mesh(new THREE.LatheGeometry(pts.map(p => new V2(...p)), seg), mat, g); }
function flat(g, w, h, mat, x, y, z) { const m = mesh(new THREE.PlaneGeometry(w, h), mat, g); m.position.set(x, y, z); return m; }
// a sheet bent by a function: f(u, v) -> [x, y, z], u and v from 0 to 1; uv in metres when w and h are given
function sheet(g, nu, nv, f, mat, w = 1, h = 1, closed = false) {
  const rows = Array.isArray(nv) ? nv : null, pos = [], uv = [], idx = [], occ = []; if (rows) nv = rows.length - 1;   // nv: how many rows, or where they are
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const t = rows ? rows[j] : j / nv, p = f(i / nu, t); pos.push(p[0], p[1], p[2]); if (p.length > 3) occ.push(p[3]); uv.push(i / nu * w, t * h); }   // a fourth number is how shaded that spot is by its own folds
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); if (occ.length) geo.setAttribute('occ', new THREE.Float32BufferAttribute(occ, 1)); geo.setIndex(idx); geo.computeVertexNormals();
  const su = Math.max(1, Math.round(nu / (closed ? 8 : 45))), sv = Math.max(1, Math.round(nv / (closed ? 9 : 24))); if (su * sv > 1) { const low = [], at = (n, s) => { const r = []; for (let i = 0; i < n; i += s) r.push(i); r.push(n); return r; }, U = at(nu, su), V = at(nv, sv); for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < U.length - 1; i++) { const a = V[j] * (nu + 1) + U[i], b = V[j] * (nu + 1) + U[i + 1], c = V[j + 1] * (nu + 1) + U[i], d = V[j + 1] * (nu + 1) + U[i + 1]; low.push(a, b, d, a, d, c); } geo.userData.low = low; }   // a rough copy, good enough to cast shadows
  if (closed === true) { const n = geo.attributes.normal; for (let j = 0; j <= nv; j++) { const a = j * (nu + 1), b = a + nu, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); } }
  if (closed) {   // clothes, shoes, rolls: make sure the outside faces out
    const n = geo.attributes.normal, p = geo.attributes.position; let s = 0; for (let j = 0; j <= nv; j++) { let cx = 0, cy = 0, cz = 0; for (let i = 0; i <= nu; i++) { const k = j * (nu + 1) + i; cx += p.getX(k); cy += p.getY(k); cz += p.getZ(k); } cx /= nu + 1; cy /= nu + 1; cz /= nu + 1; for (let i = 0; i <= nu; i++) { const k = j * (nu + 1) + i; s += n.getX(k) * (p.getX(k) - cx) + n.getY(k) * (p.getY(k) - cy) + n.getZ(k) * (p.getZ(k) - cz); } }
    if (s < 0) { const I = geo.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } for (let i = 0; i < n.array.length; i++) n.array[i] *= -1; }
  }
  return mesh(geo, mat, g);
}
const sway = (seed => { const r = []; let s = seed; for (let i = 0; i < 64; i++) { s = (s * 16807) % 2147483647; r.push(s / 2147483647); } return (x, k = 0) => { const i = Math.floor(x), f = x - i, a = r[(i + k * 17 & 63)], b = r[(i + 1 + k * 17 & 63)]; return mix(a, b, f * f * (3 - 2 * f)) * 2 - 1; }; })(4321);   // smooth random wobble

/* ================= room shell: walls =================
   Every wall is built in its own frame: x along the wall, y up, z into the room. */
// slant the ends of a wall's body, so neighbouring walls meet cleanly at the corner instead of overlapping
function mitre(geo, len, sg) {
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i), k = -p.getZ(i) / T; if (Math.abs(u) < 1e-6) p.setX(i, -(sg.dS || 0) * k); else if (Math.abs(u - len) < 1e-6) p.setX(i, len + (sg.dE || 0) * k); }
  geo.computeVertexNormals(); return geo;
}
// The painted face on the room side, a 10 cm thick body behind it, skirting board and cornice
function buildWall(g, w, ops, sg) {
  const len = w.len, top = u => w.H || ceilAt(...spotOf(w, u)), turn = w.closet ? [] : bends(w), s = new THREE.Shape(); s.moveTo(0, 0);
  const low = ops.filter(o => o.y0 <= 0).sort((a, b) => a.u0 - b.u0);
  for (const o of low) { s.lineTo(o.u0, 0); s.lineTo(o.u0, o.y1); s.lineTo(o.u1, o.y1); s.lineTo(o.u1, 0); }
  s.lineTo(len, 0); [len, ...turn, 0].forEach(u => s.lineTo(u, top(u)));
  for (const o of ops) if (o.y0 > 0) s.holes.push(holeOf(o.u0, o.u1, o.y0, o.y1));
  mesh(new THREE.ShapeGeometry(s), M.wall, g);
  const back = new THREE.ExtrudeGeometry(s, { depth: T - .001, bevelEnabled: false }); back.translate(0, 0, -T); mesh(mitre(back, len, sg), [w.front ? M.wall : M.cut, M.cut], g);
  if (w.closet) return;
  const from = sg.outS ? -SKIRT[0][0] : 0, to = len + (sg.outE ? SKIRT[0][0] : 0); let a = from;   // at a corner that sticks out into the room the boards meet round it
  for (const o of low) { if (o.u0 - CASE > a + .01) mould(g, SKIRT, [a, 0, 0], [o.u0 - CASE, 0, 0], M.trim); a = Math.max(a, o.u1 + CASE); }
  if (to > a + .01) mould(g, SKIRT, [a, 0, 0], [to, 0, 0], M.trim);
  if (PLAN.cornice !== false) { const k = COVE[COVE.length - 1][0], us = [sg.outS ? -k : 0, ...turn, len + (sg.outE ? k : 0)]; for (let i = 0; i < us.length - 1; i++) mould(g, COVE, [us[i], top(clamp(us[i], 0, len)), 0], [us[i + 1], top(clamp(us[i + 1], 0, len)), 0], M.trim); }
}
const CASE = .065;   // the flat boards round the openings
function casing(g, u0, u1, y1, deep = T) {
  const w = CASE, s = shapeOf([[u0 - w, 0], [u0 - w, y1 + w], [u1 + w, y1 + w], [u1 + w, 0], [u1, 0], [u1, y1], [u0, y1], [u0, 0]]), b = .004;
  const m = mesh(new THREE.ExtrudeGeometry(s, { depth: .018 - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }), M.trim, g); m.position.z = -.001;
  slab(g, u0 - .001, u0 + .022, 0, y1, -deep, .002, M.trim); slab(g, u1 - .022, u1 + .001, 0, y1, -deep, .002, M.trim); slab(g, u0, u1, y1 - .022, y1 + .001, -deep, .002, M.trim);
}

/* ---- doors: two sunk panels, one above the other, on both faces ---- */
const DIP = [[0, 0, 0], [.003, -.008, .5], [.014, -.008, .22], [.03, -.008, 0]];   // the edge of a panel: [in from its edge, depth, shade]
function leafFace(g, x0, x1, y0, y1, z, f, panels, mat) {
  const s = shapeOf([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); panels.forEach(p => s.holes.push(holeOf(...p)));
  const face = new THREE.ShapeGeometry(s); face.translate(0, 0, z);
  if (f < 0) { const I = face.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } const n = face.attributes.normal; for (let i = 0; i < n.count; i++) n.setZ(i, -1); }
  mesh(face, mat, g);
  const pos = [], occ = [], q = (a, b, c, d) => (f > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).forEach(p => { pos.push(p[0], p[1], p[2]); occ.push(p[3]); });
  for (const [a0, a1, b0, b1] of panels) {
    const ring = ([k, d, o]) => [[a0 + k, b0 + k, z + f * d, o], [a1 - k, b0 + k, z + f * d, o], [a1 - k, b1 - k, z + f * d, o], [a0 + k, b1 - k, z + f * d, o]];
    for (let i = 0; i < DIP.length - 1; i++) { const A = ring(DIP[i]), B = ring(DIP[i + 1]); for (let k = 0; k < 4; k++) q(A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]); }
    q(...ring(DIP[DIP.length - 1]));
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('occ', new THREE.Float32BufferAttribute(occ, 1)); geo.computeVertexNormals(); mesh(geo, mat, g);
}
function panelDoor(g, x0, x1, h, t) {
  const y0 = .012, w = x1 - x0, st = Math.min(.11, w * .17), P = [[x0 + st, x1 - st, y0 + .19, .93], [x0 + st, x1 - st, 1.05, h - .12]];
  leafFace(g, x0, x1, y0, h, 0, 1, P, M.door); leafFace(g, x0, x1, y0, h, -t, -1, P, M.door);
  for (const [a, b] of [[x0, x0 + .001], [x1 - .001, x1]]) mesh(new THREE.BoxGeometry(b - a, h - y0, t), M.door, g).position.set((a + b) / 2, (h + y0) / 2, -t / 2);
  for (const y of [h - .0005, y0 + .0005]) mesh(new THREE.BoxGeometry(w, .001, t), M.door, g).position.set((x0 + x1) / 2, y, -t / 2);
}
function lever(g, x, y, z, f, s, mat = M.steel) {   // a door handle. f: on the front (1) or the back (-1); s: the way it points
  const o = new THREE.Group(); o.position.set(x, y, z); if (f < 0) o.rotation.y = PI; g.add(o); const d = f * s;
  lathe(o, [[0, 0], [.026, 0], [.026, .006], [.024, .008], [0, .008]], mat, 36).rotation.x = PI / 2;
  tube(o, [[0, 0, .004], [0, 0, .034], [d * .006, 0, .046], [d * .022, 0, .0505], [d * .06, 0, .051], [d * .115, 0, .051]], .0085, mat, 14, 48); mesh(new THREE.SphereGeometry(.0085, 14, 10), mat, o).position.set(d * .115, 0, .051);
}
function knob(g, x, y, z, f) { const m = lathe(g, [[0, 0], [.011, 0], [.009, .004], [.0065, .012], [.009, .018], [.0145, .022], [.016, .027], [.0135, .031], [0, .0325]], M.steel); m.rotation.x = f > 0 ? PI / 2 : -PI / 2; m.position.set(x, y, z); }
function hinge(g, x, y, z) { const c = mesh(new THREE.CylinderGeometry(.0048, .0048, .08, 12), M.steel, g); c.position.set(x, y, z + .003); slab(g, x - .009, x + .009, y - .039, y + .039, z - .004, z + .0008, M.steel, .0006); }
function hingedDoor(key, g, x, open, build) {   // a leaf that turns about x; its parts are built with x = 0 at the hinge
  const pv = new THREE.Group(); pv.position.set(x, 0, 0); pv.userData.click = key; g.add(pv); build(pv); doors.push({ pivot: pv, key, open }); return pv;
}
function closetDoors(g, u0, u1, h) {
  casing(g, u0, u1, h); if (PLAN.closet.doors === false) return;
  const lw = (u1 - u0 - .044 - .009) / 2, t = .035; slab(g, u0 + .02, u1 - .02, h - .045, h - .022, -.055, -.04, M.gap, 0);
  for (const s of [1, -1]) hingedDoor('closet', g, s > 0 ? u0 + .025 : u1 - .025, -1.75 * s, pv => { panelDoor(pv, s > 0 ? 0 : -lw, s > 0 ? lw : 0, h - .028, t); for (const f of [1, -1]) knob(pv, s * (lw - .045), 1.0, f > 0 ? 0 : -t, f); for (const y of [.23, 1.0, h - .24]) hinge(pv, 0, y, 0); });
}
function entryDoor(g, u0, u1, h, right) {   // right: the hinges are on the right, seen from inside the room
  const dw = u1 - u0 - .052, t = .035, s = right ? -1 : 1; casing(g, u0, u1, h);
  hingedDoor('entry', g, right ? u1 - .025 : u0 + .025, -1.45 * s, pv => { panelDoor(pv, right ? -dw : 0, right ? 0 : dw, h - .028, t); for (const f of [1, -1]) lever(pv, s * (dw - .06), 1.0, f > 0 ? 0 : -t, f, -s); for (const y of [.23, 1.0, h - .24]) hinge(pv, 0, y, 0); });
}

/* ---- windows: from the floor up they are glass doors ---- */
const SET = .062;   // how far the frames sit back in the wall
let panes = [];     // every piece of glass: daylight comes in through these
function windowUnit(g, w, o) {   // o: the opening (u0, u1, y0, y1) with what my/room.js says about it
  const F = M.frame, door = o.y0 <= 0, z = -SET, n = o.panes || Math.max(1, Math.round((o.u1 - o.u0) / .85)), a0 = o.u0 + .014, a1 = o.u1 - .014, y0 = door ? .028 : o.y0 + .002, y1 = o.y1 - .014, R = .036, each = (a1 - a0 - R) / n, holes = [];
  if (door) { casing(g, o.u0, o.u1, o.y1); slab(g, o.u0 + .02, o.u1 - .02, 0, .030, -T, -.010, M.trim, .004); }
  else {
    panel(g, o.u0 - CASE, o.u1 + CASE, o.y0 - .02, o.y1 + CASE, -.001, .017, M.trim, [[o.u0, o.u1, o.y0, o.y1]]);
    slab(g, o.u0 - .001, o.u0 + .014, o.y0, o.y1, -T, .002, M.trim, .001); slab(g, o.u1 - .014, o.u1 + .001, o.y0, o.y1, -T, .002, M.trim, .001); slab(g, o.u0, o.u1, o.y1 - .014, o.y1 + .001, -T, .002, M.trim, .001);
    slab(g, o.u0 - CASE - .02, o.u1 + CASE + .02, o.y0 - .026, o.y0, 0, .046, M.trim, .005); slab(g, o.u0 + .001, o.u1 - .001, o.y0 - .024, o.y0, -T, .004, M.trim, .001);   // the sill
  }
  for (let i = 0; i < n; i++) holes.push([a0 + R + each * i, a0 + each * (i + 1), y0 + R, y1 - R]); panel(g, a0, a1, y0, y1, z - .05, z, F, holes, .003);
  holes.forEach(([a, b, c, d], i) => {
    const k = .008, s = door ? .062 : .046, [A, B, C, D] = [a + s, b - s, c + s * (door ? 1.5 : 1), d - s], left = n > 1 && i % 2 === 1, x = left ? a + s / 2 - k / 2 : b - s / 2 + k / 2;   // left: the handle is on its left-hand side
    panel(g, a - k, b + k, c - k, d + k, z - .04, z + .012, F, [[A, B, C, D]], .003); flat(g, B - A, D - C, M.glass, (A + B) / 2, (C + D) / 2, z - .012); panes.push({ w, a: A, b: B, c: C, d: D });
    if (door) lever(g, x, 1.0, z + .012, 1, left ? 1 : -1); else { const y = mix(c, d, .45); slab(g, x - .011, x + .011, y - .03, y + .03, z + .012, z + .02, M.steel, .003); tube(g, [[x, y + .008, z + .018], [x, y + .008, z + .036], [x, y - .004, z + .043], [x, y - .03, z + .044], [x, y - .085, z + .042]], .0065, M.steel, 10, 24); }
  });
  if (o.curtains === 'blind') { const y = mix(o.y1, o.y0, o.drop ?? .3); slab(g, o.u0 + .02, o.u1 - .02, y, o.y1 - .03, -.030, -.0285, M.curtain, 0); slab(g, o.u0 + .02, o.u1 - .02, y - .012, y + .012, -.034, -.0245, M.curtain, .003); const r = mesh(new THREE.CylinderGeometry(.02, .02, o.u1 - o.u0 - .034, 20), M.curtain, g); r.rotation.z = PI / 2; r.position.set((o.u0 + o.u1) / 2, o.y1 - .038, -.028); }
  else if (o.curtains) curtains(g, w, o);
}
// A pair of curtains on a track. 'open': gathered at both sides of the window; 'closed': drawn across it
function curtains(g, w, o) {
  const closed = o.curtains === 'closed', a = Math.max(.012, o.u0 - .2), b = Math.min(w.len - .012, o.u1 + .2), roofAt = Math.min(ceilAt(...spotOf(w, a)), ceilAt(...spotOf(w, b))), top = Math.min(o.y1 + .2, roofAt - .05), foot = o.length === 'sill' ? Math.max(.012, o.y0 - .12) : .012, wide = closed ? (b - a) / 2 : clamp((b - a) * .17, .17, .42);
  slab(g, a - .01, b + .01, top, top + .022, .052, .084, M.trim, .004); for (const u of [a + .04, (a + b) / 2, b - .04]) slab(g, u - .008, u + .008, top + .004, top + .02, 0, .06, M.trim, .002);
  const rows = []; for (let y = foot; y < top - .004; y += y > top - .16 ? .016 : .07) rows.push((y - foot) / (top - foot)); rows.push(1);   // rows close together where the cloth is pinched
  for (const s of [0, 1]) {
    const x0 = s ? b - wide : a, x1 = s ? b : a + wide, n = Math.max(3, Math.round(wide / (closed ? .125 : .062)));
    sheet(g, n * 9, rows, (u, v) => {
      const y = mix(foot, top - .002, v), head = ease(top - .13, top - .05, y), t = clamp(u + sway(u * 4 + y * .9, 1 + s) * .02 * (1 - head), 0, 1) * n, i = Math.min(n - 1, Math.floor(t)), q = Math.sin((t - i) * PI), big = .75 + .35 * sway(i * 1.7, 3 + s), deep = mix(.052 * big * (.86 + .14 * (1 - v)), .024, head);   // round fronts, narrow creases
      return [mix(x0, x1, u) + sway(y * 1.3 + u * 2, 5 + s) * .006 * (1 - v), y, .046 + deep * q ** .62 + sway(u * 5 + y, 7) * .003, mix((1 - q) ** 1.7 * .8, (1 - q) ** 1.5 * .6, head)];
    }, M.curtain, wide * 2, top).userData.noShadow = true;
    slab(g, x0, x1, foot, top, .058, .060, M.blocker, 0);   // a plain board inside it does the light blocking
  }
}
function outdoors(w, list) {   // what you see through the windows of one wall: a picture far away, and paving in front of a glass door
  const g = placeAt(new THREE.Group(), w), S = PLAN.outside?.picture ? PLAN.outside : { horizon: .36 }, W = S.wide || 22, H = W / (S.ratio || 2), y0 = 1.55 - H * (S.horizon ?? .5);   // horizon: how high up the picture it is (0 to 1)
  const p = flat(g, 46, 30, M.view, w.len / 2, 7, -12), uv = p.geometry.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, (uv.getX(i) - .5) * 46 / W + .5, (uv.getY(i) * 30 - 8 - y0) / H);
  const low = list.filter(o => o.y0 <= 0); if (low.length) slab(g, Math.min(...low.map(o => o.u0)) - 1.4, Math.max(...low.map(o => o.u1)) + 1.4, -.09, -.03, -2.7, -T, M.paving, .004); return g;
}

/* ---- ceiling, ceiling lights, the hall behind the door ---- */
let ceilingLights = [], hallLight = null;
function buildCeiling() {
  const g = new THREE.Group(), c = corners(), s = PLAN.slope, q = s && wallFrame(s.wall), deep = p => inFrame(q, ...p)[1], k = s ? (ROOM.H - Math.min(s.low, ROOM.H)) / s.start : 0; ceilingLights = [];
  const face = pts => { if (pts.length < 3) return; const f = new THREE.ShapeGeometry(shapeOf(pts)), p = f.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getY(i); p.setXYZ(i, x, ceilAt(x, z), z); } f.computeVertexNormals(); mesh(f, M.ceiling, g); };
  if (s) { face(cutShape(c, p => deep(p) - s.start)); face(cutShape(c, p => s.start - deep(p))); } else face(c);
  for (const [x, z, round] of PLAN.lights ? PLAN.lights.map(([x, z, r]) => [x * ROOM.W / DEFAULT_ROOM.W, z * ROOM.D / DEFAULT_ROOM.D, r]) : [[...heart(), 'round']]) {   // [x, z] is a small spot in the ceiling, [x, z, 'round'] a round lamp under it
    const y = ceilAt(x, z), n = s && deep([x, z]) < s.start ? new V3(k * q.nx, -1, k * q.nz).normalize() : new V3(0, -1, 0), h = new THREE.Group(); h.position.set(x, y, z); h.quaternion.setFromUnitVectors(new V3(0, -1, 0), n); g.add(h);
    if (round) { lathe(h, [[0, -.088], [.07, -.084], [.125, -.066], [.158, -.036], [.165, -.012]], M.globe, 48); lathe(h, [[.165, -.013], [.172, -.012], [.174, 0]], M.steel, 48); }
    else { lathe(h, [[.0425, -.002], [.047, -.0065], [.058, -.0065], [.063, 0]], M.trim, 40); const d = mesh(new THREE.CircleGeometry(.0435, 32), M.lamp, h); d.rotation.x = PI / 2; d.position.y = -.0022; }
    ceilingLights.push({ p: new V3(x, y, z).addScaledVector(n, round ? .10 : .012), n, round: !!round });
  }
  return g;
}
function buildHall(w, u0, u1) {   // only there so the open door leads somewhere: floor, walls and ceiling, half in the dark
  const free = d => [u0 - .2, (u0 + u1) / 2, u1 + .2].every(u => { const [x, z] = spotOf(w, u, -T - d); return !inShape(outwards(corners(), T), x, z) && !inCloset(x, z); }); let L = 0; while (L < 2.2 && free(L + .1)) L += .1;
  const g = placeAt(new THREE.Group(), w), a = u0 - .16, b = u1 + .22, h = 2.4, z1 = -T - Math.max(.3, L); hallLight = null;
  const wall = (x0, z0, x1, zz1) => { const m = mesh(new THREE.PlaneGeometry(Math.hypot(x1 - x0, zz1 - z0), h), M.wall, g); m.position.set((x0 + x1) / 2, h / 2, (z0 + zz1) / 2); m.rotation.y = Math.atan2(-(zz1 - z0), x1 - x0); };
  for (const [y, m] of [[-.002, M.floor], [h, M.ceiling]]) { const f = mesh(new THREE.PlaneGeometry(b - a, -z1 - T), m, g); f.rotation.x = y > 1 ? PI / 2 : -PI / 2; f.position.set((a + b) / 2, y, (z1 - T) / 2); }
  wall(a, -T, a, z1); wall(a, z1, b, z1); wall(b, z1, b, -T); if (L > .8) { const [x, z] = spotOf(w, (a + b) / 2, z1 / 2 - T); hallLight = { p: new V3(x, h - .05, z), n: new V3(0, -1, 0) }; }
  return g;
}

/* ================= closet ================= */
function hanger(g, wood, bar) {
  const m = wood ? M.wood : M.black; tube(g, [[0, -.045, 0], [0, -.012, 0], [0, .004, -.012], [0, .0145, 0], [0, .004, .013]], .0016, M.chrome, 5, 12);
  const w = bar ? 1 : .86, low = bar ? 0 : .012; tube(g, [[-.115, -.205], [-.092, -.14], [-.058, -.05], [-.047, 0], [-.058, .05], [-.092, .14], [-.115, .205]].map(([y, z]) => [0, y - low * Math.min(1, Math.abs(z) * 20), z * w]), wood ? .0075 : .004, m, 6, 18);   // under a shirt it is a little smaller, or it would poke through
  if (bar) { const r = mesh(new THREE.CylinderGeometry(.0045, .0045, .39, 7), m, g); r.rotation.x = PI / 2; r.position.y = -.128; tube(g, [[0, -.115, -.2], [0, -.128, -.194]], .0045, m, 6, 4); tube(g, [[0, -.115, .2], [0, -.128, .194]], .0045, m, 6, 4); }
}
// clothes hang like clothes: sloping shoulders, sleeves that drop, cloth that waves more towards the hem
function hangTop(g, hex, seed, { L = .72, SL = .56, th = .022, SW = .215 }) {
  const mat = cloth(hex), k = seed * 3.1, up = (v, a) => Math.sign(v) * Math.abs(v) ** a;
  sheet(g, 20, 14, (u, v) => {
    const a = u * PI * 2, t = v, s = clamp(t / .13, 0, 1), d = clamp((t - .13) / .87, 0, 1), hz = t < .13 ? mix(.052, SW, s ** .85) : SW * (1 + .07 * d + .02 * sway(d * 4 + k, 1)), y = t < .13 ? mix(-.048, -.118, s) : mix(-.118, -L + sway(u * 6 + k, 8) * .006, d);
    const z = hz * up(Math.cos(a), .9), w = (.0015 + .011 * d) * Math.sin(z * 34 + k + sway(d * 2 + k, 2) * 1.6) + sway(d * 3 + k, 3) * .004, dx = mix(.010, th, Math.min(1, s * .5 + d * 2.2));
    return [dx * up(Math.sin(a), .62) + w, y, z];
  }, mat, .95, L, true);
  for (const s of [-1, 1]) sheet(g, 10, 13, (u, q) => {   // a round shoulder first, then the sleeve
    const short = SL < .3, a = u * PI * 2, c = clamp(q / .24, 0, 1) * PI / 2, v = clamp((q - .24) / .76, 0, 1), r = mix(.052, short ? .05 : .034, v) * Math.sin(c) * (1 + (short ? .02 : .045) * Math.sin(v * (short ? 7 : 19) + k + s)), dz = Math.sin(a) * r * mix(.5, .8, v);
    return [Math.cos(a) * r * .5 + (sway(v * 3 + k, 5) * .006 + (short ? 0 : .012 * v * v)) * (c / PI * 2), -.142 + .034 * Math.cos(c) - v * (SL - .034) - s * dz * .45 * (1 - v), s * (SW - .016 + .045 * v - .012 * v * v) + dz];
  }, mat, .24, SL, true);
}
function hangTrousers(g, hex, seed) {   // folded over the bar of a wooden hanger
  const mat = cloth(hex), k = seed * 2.3, up = (v, a) => Math.sign(v) * Math.abs(v) ** a;
  for (const [s, L] of [[-1, .50], [1, .545]]) sheet(g, 16, 9, (u, v) => {
    const a = u * PI * 2, t = v, hz = mix(.112, .125, t) + .006 * sway(t * 3 + k + s, 4), z = hz * up(Math.cos(a), .8), w = (.001 + .006 * t) * Math.sin(z * 40 + k + s) + sway(t * 2.4 + k, 6) * .005 * t;
    return [s * mix(.0015, .011, ease(0, .1, t)) + .0085 * up(Math.sin(a), .6) * ease(-.05, .06, t) + w, -.121 - t * L, z];
  }, mat, .5, L, true);
}
function folded(g, x, y, z, w, h, d, hex, seed) { const m = sheet(g, 20, 7, (u, v) => { const a = u * PI * 2, up = (q, e) => Math.sign(q) * Math.abs(q) ** e, p = Math.sin(v * PI) ** .28, wob = 1 + .02 * sway(u * 9 + seed, 3); return [w / 2 * up(Math.cos(a), .36) * mix(.80, 1, p) * wob, h * v + .004 * sway(u * 7 + seed + v, 5), d / 2 * up(Math.sin(a), .36) * mix(.80, 1, p) * wob]; }, cloth(hex), w * 2, h, true); m.position.set(x, y, z); const top = sheet(g, 6, 5, (u, v) => [(u - .5) * w * .86, h - .003 + .004 * sway(u * 4 + seed + v * 3, 6), (.5 - v) * d * .86], cloth(hex), w, d); top.position.set(x, y, z); return [m, top]; }
function shoePair(g, x, z, hex, boot, rot) {
  for (const s of [-1, 1]) {
    const o = new THREE.Group(); o.position.set(x + s * .058, 0, z); o.rotation.y = rot + s * .06; g.add(o); const W = v => .047 * (Math.sin(clamp(v * 1.04 + .02, 0, 1) * PI) ** .42) * (v < .5 ? .82 : 1), H = v => boot ? mix(.17, .058, ease(.26, .62, v)) : mix(.082, .056, ease(.2, .75, v)) - .012 * ease(.85, 1, v);
    sheet(o, 14, 10, (u, v) => { const a = u * PI; return [-Math.cos(a) * W(v), .022 + Math.sin(a) ** .7 * H(v), (v - .5) * .285]; }, cloth(hex), .2, .3, 'out'); const so = sheet(o, 20, 1, (u, v) => { const t = u < .5 ? u * 2 : 2 - u * 2, sd = u < .5 ? 1 : -1; return [sd * (W(t) + .003), v * .026, (t - .5) * .292]; }, boot || parseInt(hex.slice(1), 16) < 0x303030 ? M.black : M.white, 1, 1, 'out');
  }
}
function buildCloset() {   // a rail with a shorter one under it, folded things on shelves at the right-hand end, shoes on the floor
  const { w, u0, u1, v0, v1, H } = shut, g = placeAt(new THREE.Group(), w), W = u1 - u0, th = .016, SD = Math.min(.42, v0 - v1 - .04), zr = v1 + Math.min(.29, (v0 - v1) / 2), topY = Math.min(2.02, H - .24), x1 = W > 1.15 ? u1 - clamp(W * .32, .38, .56) : u1, xm = u0 + (x1 - u0) * .58;
  const shelf = (a, b, y) => slab(g, a, b, y, y + th, v1, v1 + SD, M.white, .0015);
  const rail = (a, b, y) => { const m = mesh(new THREE.CylinderGeometry(.0125, .0125, b - a, 20), M.chrome, g); m.rotation.z = PI / 2; m.position.set((a + b) / 2, y, zr); for (const x of [a + .006, b - .006]) { const c = mesh(new THREE.CylinderGeometry(.026, .026, .012, 24), M.chrome, g); c.rotation.z = PI / 2; c.position.set(x, y, zr); } };
  shelf(u0, u1, topY); rail(u0, x1, topY - .085);
  if (x1 < u1) { slab(g, x1, x1 + th, 0, topY, v1, v1 + SD, M.white, .0015); for (const y of [.34, .69, 1.04, 1.39, 1.71]) if (y < topY - .15) shelf(x1 + th, u1, y); }
  if (inPlace('Low rail').length) { rail(u0, xm, .98); slab(g, xm - .012, xm, .97, .99, v1, zr + .01, M.chrome, .001); }
  const own = (o, it) => { o.userData.click = 'clothes'; if (it.id) o.userData.wid = it.id; }, spread = (n, a, b, most) => { const p = Math.min(most, (b - a) / Math.max(1, n)); return i => a + p * (i + .5); };
  const piece = (x, y, it, build) => { const o = new THREE.Group(); o.position.set(x, y, zr); o.rotation.y = sway(x * 13, 9) * .10; own(o, it); g.add(o); build(o); };
  const style = it => /tee|t-shirt|polo|short/i.test(it.name || '') ? { SL: .21, L: .66 } : /coat/i.test(it.cat || '') ? { L: .98, SL: .62, th: .036, SW: .225 } : /jacket|sweat|hood/i.test(it.cat || '') ? { L: .70, SL: .60, th: .034, SW: .225 } : /knit/i.test(it.cat || '') ? { L: .66, SL: .56, th: .026 } : { L: .76, SL: .60, th: .019 };
  const up = [...inPlace('Rail')].sort((a, b) => /coat/i.test(a.cat) - /coat/i.test(b.cat)), low = inPlace('Low rail'), pu = spread(up.length, u0 + .05, x1 - .05, .095), pl = spread(low.length, u0 + .05, xm - .03, .085);   // long coats go to the end, where nothing hangs below them
  up.forEach((it, i) => piece(pu(i), topY - .085, it, o => { hanger(o, i % 3 === 0); hangTop(o, it.hex, i + 1, style(it)); }));
  low.forEach((it, i) => piece(pl(i), .98, it, o => { hanger(o, true, true); hangTrousers(o, it.hex, i + 1); }));
  // folded things: a stack on every shelf; boxes, bags and caps lie on the top one
  const pile = (list, x, y, most, w) => { let h = 0; list.forEach((it, i) => { const t = Math.min(.075, most / list.length); folded(g, x, y + h, v1 + SD / 2, w, t, SD * .78, it.hex, i * 1.7 + x * 9).forEach(m => own(m, it)); h += t * .96; }); };
  const fold = inPlace('Shelf'), wide = u1 - x1 - th; if (x1 < u1) { const spots = [1.04, .69, 1.39, .34], k = Math.ceil(fold.length / Math.min(spots.length, Math.max(1, Math.ceil(fold.length / 3)))); spots.forEach((y, i) => { const l = fold.slice(i * k, (i + 1) * k); if (l.length) pile(l, x1 + th + wide / 2, y + th, .27, Math.min(.36, wide - .05)); }); }
  inPlace('Top shelf').forEach((it, i) => { const x = u0 + .22 + i * .38; if (x < u1 - .15 && H - topY > .14) pile([it], x, topY + th, H - topY - .06, .3); });
  const across = Math.max(1, Math.floor((x1 - u0 - .06) / .25)); inPlace('Floor').forEach((it, i) => { const o = new THREE.Group(); own(o, it); g.add(o); shoePair(o, x1 - .16 - (i % across) * .25, v0 - .20 - Math.floor(i / across) * .3, it.hex, /boot/i.test((it.cat || '') + (it.name || '')), sway(i * 3, 4) * .2); });
  g.userData.click = 'clothes'; return g;
}

// seen from outside, the room stands on the page: a soft shadow round its foot, or it would seem to float
let ground = null;
function groundShade(shapes) {
  const N = 512, m = 1.3, all = shapes.flat(), xs = all.map(p => p[0]), zs = all.map(p => p[1]), x0 = Math.min(...xs) - m, z0 = Math.min(...zs) - m, s = Math.max(Math.max(...xs) + m - x0, Math.max(...zs) + m - z0), c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  for (const [blur, a] of [[.95, .34], [.22, .30]]) { g.shadowColor = `rgba(0,0,0,${a})`; g.shadowBlur = blur * N / s; g.shadowOffsetX = N * 2; g.beginPath(); for (const fp of shapes) { fp.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - x0) / s * N - N * 2, (z - z0) / s * N)); g.closePath(); } g.fill(); }
  ground?.material.map.dispose(); ground?.material.dispose(); ground = mesh(new THREE.PlaneGeometry(s, s), dress(new THREE.MeshBasicMaterial({ color: '#000000', map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })), roomGroup);
  ground.rotation.x = -PI / 2; ground.position.set(x0 + s / 2, -.012, z0 + s / 2);
}

/* ================= putting the room together ================= */
function openings(i, w) {   // what my/room.js puts in wall i: windows, the door, the closet
  const top = o => Math.min(...o.map(u => ceilAt(...spotOf(w, u)))) - .08, out = [], at = o => { const [u0, u1] = opening(o); return { ...o, u0, u1 }; };
  for (const q of PLAN.windows || []) if (q.wall === i) { const o = at(q), y0 = q.bottom > .08 ? q.bottom : 0; out.push({ ...o, y0, y1: Math.min(q.top || 2.1, top([o.u0, o.u1])), window: true }); }
  if (PLAN.door?.wall === i) { const o = at(PLAN.door); out.push({ ...o, y0: 0, y1: Math.min(PLAN.door.top || 2.03, top([o.u0, o.u1])), door: true }); }
  if (PLAN.closet?.wall === i) { const o = at(PLAN.closet); out.push({ ...o, y0: 0, y1: Math.min(PLAN.closet.top || 2.05, shut.H - .04, top([o.u0, o.u1])), closet: true }); }
  out.sort((a, b) => a.u0 - b.u0).forEach((o, k) => { if (k && o.u0 < out[k - 1].u1 + 2 * CASE - .01) console.error(`my/room.js: two openings in wall ${i} are too close together`); }); return out;
}
function buildRoom() {
  if (roomGroup) { dropSolids(roomGroup); scene.remove(roomGroup); disposeTree(roomGroup); }
  roomGroup = new THREE.Group(); scene.add(roomGroup); doors = []; insideOnly = []; walls = []; panes = []; hallLight = null; shut = closetBox();
  const c = corners(), n = c.length, part = (src, opt) => { const g = new THREE.Group(); g.position.copy(src.position); g.quaternion.copy(src.quaternion); src.position.set(0, 0, 0); src.quaternion.identity(); roomGroup.add(g); g.add(src); return addSolid(g, src, opt).root; };
  // one floor for room and closet, reaching under the walls so doorways have floor
  const box = shut && [[shut.u0 - T, shut.v0], [shut.u1 + T, shut.v0], [shut.u1 + T, shut.v1 - T], [shut.u0 - T, shut.v1 - T]].map(([u, v]) => spotOf(shut.w, u, v)), shapes = [outwards(c, T), ...(box ? [box] : [])], floor = new THREE.Group();
  for (const s of shapes) { const f = new THREE.ShapeGeometry(shapeOf(s.map(([x, z]) => [x, -z]))); f.rotateX(-PI / 2); mesh(f, M.floor, floor); } part(floor); groundShade(shapes);
  const gp = [], [gx, gz] = [span(c, 0), span(c, 1)], cuts = (k, at) => { const hit = []; c.forEach((p, i) => { const q = c[(i + 1) % n]; if ((p[k] > at) !== (q[k] > at)) hit.push(p[1 - k] + (at - p[k]) / (q[k] - p[k]) * (q[1 - k] - p[1 - k])); }); return hit.sort((a, b) => a - b); };
  for (let x = gx[0] + .5; x < gx[1] - .01; x += .5) { const h = cuts(0, x); for (let i = 0; i + 1 < h.length; i += 2) gp.push(x, .004, h[i], x, .004, h[i + 1]); } for (let z = gz[0] + .5; z < gz[1] - .01; z += .5) { const h = cuts(1, z); for (let i = 0; i + 1 < h.length; i += 2) gp.push(h[i], .004, z, h[i + 1], .004, z); }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gridLines = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: .22 })); gridLines.visible = gridOn; roomGroup.add(gridLines);
  // walls around the outline, mitred at every corner, then the closet's own three
  const segs = c.map((a, i) => ({ a, b: c[(i + 1) % n], i }));
  segs.forEach((sb, i) => {
    const sa = segs[(i - 1 + n) % n], a = frameOf(sa.a, sa.b), b = frameOf(sb.a, sb.b), den = 1 + a.nx * b.nx + a.nz * b.nz, mx = -(a.nx + b.nx) / den, mz = -(a.nz + b.nz) / den;
    sa.dE = T * (mx * a.dx + mz * a.dz); sb.dS = -T * (mx * b.dx + mz * b.dz); if (a.dx * b.dz - a.dz * b.dx < -.05) sa.outE = sb.outS = true;   // out: this corner sticks out into the room
  });
  if (shut) { const q = [[shut.u0, shut.v0], [shut.u0, shut.v1], [shut.u1, shut.v1], [shut.u1, shut.v0]].map(([u, v]) => spotOf(shut.w, u, v)); for (let k = 0; k < 3; k++) segs.push({ a: q[k], b: q[k + 1], closet: true, dS: k ? T : 0, dE: k < 2 ? T : 0 }); if (q.some(p => inShape(c, ...p))) console.error('my/room.js: the closet does not fit behind its wall'); }
  for (const sg of segs) {
    const w = { ...frameOf(sg.a, sg.b), closet: !!sg.closet, H: sg.closet ? shut.H : 0, front: !!shut && sg.i === PLAN.closet.wall, shown: true }, g = placeAt(new THREE.Group(), w), stub = placeAt(new THREE.Group(), w), ops = w.closet ? [] : openings(sg.i, w), before = doors.length;
    buildWall(g, w, ops, sg);
    for (const o of ops) { if (o.window) windowUnit(g, w, o); else if (o.closet) closetDoors(g, o.u0, o.u1, o.y1); else { entryDoor(g, o.u0, o.u1, o.y1, o.hinge === 'right'); insideOnly.push(part(buildHall(w, o.u0, o.u1), { coarse: 2 })); } }
    const seen = ops.filter(o => o.window); if (seen.length) insideOnly.push(part(outdoors(w, seen), { ghost: true, bright: true }));
    const low = new THREE.ExtrudeGeometry(shapeOf([[0, 0], [w.len, 0], [w.len, .09], [0, .09]]), { depth: T, bevelEnabled: false }); low.translate(0, 0, -T); mesh(mitre(low, w.len, sg), M.cut, stub);
    w.full = part(g, { moving: doors.slice(before).map(d => d.pivot), coarse: w.closet ? 2.5 : 1.35, wall: true }); w.stub = part(stub, { ghost: true }); walls.push(w);
  }
  closetPart = closetLight = null; insideOnly.push(part(buildCeiling(), { coarse: 1.3 }));
  if (shut) {
    closetPart = part(buildCloset(), { coarse: 1.8 }); closetLight = { u0: shut.u0 + .15, u1: shut.u1 - .15, y: shut.H - .06, v: shut.v0 - .05 };
    const lid = placeAt(new THREE.Group(), shut.w), f = mesh(new THREE.PlaneGeometry(shut.u1 - shut.u0, shut.v0 - shut.v1), M.ceiling, lid); f.rotation.x = PI / 2; f.position.set((shut.u0 + shut.u1) / 2, shut.H, (shut.v0 + shut.v1) / 2); insideOnly.push(part(lid, { coarse: 2.5 }));
  }
  for (const d of doors) { d.pivot.rotation.y = doorState[d.key] ? d.open : 0; moved(d.pivot.userData.solid); }
  const [mx, mz] = heart(), all = shapes.flat(), [ax, az] = [span(all, 0), span(all, 1)]; middle = { x: (ax[0] + ax[1]) / 2, z: (az[0] + az[1]) / 2, r: Math.max(5.4, Math.hypot(ax[1] - ax[0], az[1] - az[0]) / 2 + 2.4) };
  U.uBoxMin.value.set(gx[0], 0, gz[0]); U.uBoxMax.value.set(gx[1], ROOM.H, gz[1]); U.uBoxPos.value.set(mx, 1.3, mz);
}
let closetPart = null, closetLight = null, middle = null;   // middle: centre of everything, and how far out the sky stands

/* ================= solids: many small meshes melted into a few big ones, with light cells =================
   A solid is one thing that stands still by itself: a wall, a chair, a door leaf. Its original small meshes stay in the scene on a
   layer the camera does not draw (they are what the mouse picks); what you see is one melted mesh per material.
   Every visible spot gets its light from the atlas: large flat faces own a small grid of cells ("chart"), all other corners own one cell each. */
const PICK = 5, GLASSY = 2, SPIN = 3, NEVER = 6, CHOSEN = 7, ATLAS = 1024;
const solids = new Set(); let cellsMoved = new Set(), spotsStale = true;
const fr = x => x - Math.floor(x), G1 = .7548776662466927, G2 = .5698402909980532, GR = .6180339887498949;   // evenly spread numbers
class Grow {   // a number list that grows
  constructor(A, n = 2048) { this.a = new A(n); this.n = 0; }
  need(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  one(x) { if (this.n === this.a.length) this.need(1); this.a[this.n++] = x; }
  two(x, y) { this.need(2); const a = this.a; a[this.n++] = x; a[this.n++] = y; }
  three(x, y, z) { this.need(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  get list() { return this.a.subarray(0, this.n); }
}
// The atlas is handed out in blocks of 16 x 16 cells: every solid gets one rectangle of blocks, the first that fits
const BLOCK = 16, NB = ATLAS / BLOCK, used = new Uint8Array(NB * NB);
function takeSpace(w, h) {
  const bw = Math.ceil(w / BLOCK), bh = Math.ceil(h / BLOCK);
  for (let y = 0; y + bh <= NB; y++) next: for (let x = 0; x + bw <= NB; x++) { for (let j = 0; j < bh; j++) for (let i = bw - 1; i >= 0; i--) if (used[(y + j) * NB + x + i]) { x += i; continue next; } for (let j = 0; j < bh; j++) used.fill(1, (y + j) * NB + x, (y + j) * NB + x + bw); return [x * BLOCK, y * BLOCK, bw, bh]; }
  return null;
}
function giveSpace([x, y, bw, bh]) { for (let j = 0; j < bh; j++) used.fill(0, (y / BLOCK + j) * NB + x / BLOCK, (y / BLOCK + j) * NB + x / BLOCK + bw); }
// lay the charts of one solid out in rows, with its single cells filling the rows underneath
function pack(charts, nc) {
  let area = nc, wide = 48; for (const c of charts) { area += (c.nu + 1) * c.nv; wide = Math.max(wide, c.nu); }
  const order = [...charts].sort((a, b) => b.nv - a.nv); let best = null;
  for (const f of [1, 1.25, 1.6, 2.1]) {
    const W = Math.min(ATLAS, Math.ceil(Math.max(wide, Math.sqrt(area) * f) / BLOCK) * BLOCK), rows = [], at = []; let y = 0;
    for (const c of order) { let r = rows.find(r => r.x + c.nu <= W && r.h >= c.nv && r.h <= c.nv * 1.5 + 4); if (!r) { r = { x: 0, y, h: c.nv }; y += c.nv; rows.push(r); } at.push([r.x, r.y]); r.x += c.nu; }
    const H = y + Math.ceil(nc / W), cost = W * Math.ceil(H / BLOCK) * BLOCK; if (H <= ATLAS && (!best || cost < best.cost)) best = { W, H, y, at, cost };
  }
  if (!best) return null; const space = takeSpace(best.W, best.H); if (!space) return null; order.forEach((c, i) => { c.x = space[0] + best.at[i][0]; c.y = space[1] + best.at[i][1]; }); return { space, W: best.W, x: space[0], y: space[1] + best.y };
}

// the average colour of a picture, for the light that bounces off it
const averages = new WeakMap(); let avgCtx = null;
function average(t) {
  const im = t?.image; if (!im || !(im.width > 0)) return null; let a = averages.get(im); if (a) return a;
  avgCtx ??= Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true });
  try { avgCtx.clearRect(0, 0, 8, 8); avgCtx.drawImage(im, 0, 0, 8, 8); const d = avgCtx.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < 256; i += 4) { const k = d[i + 3] / 255; r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; n += k; } n = Math.max(n, .01) * 255; const c = new THREE.Color().setRGB(r / n, g / n, b / n, t.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace); a = [c.r, c.g, c.b]; } catch { a = [.5, .5, .5]; }
  averages.set(im, a); return a;
}
function bounceColour(m) { const c = m.color || { r: .6, g: .6, b: .6 }, t = m.map ? average(m.map) || [.6, .6, .6] : [1, 1, 1], k = m.isMeshBasicMaterial ? 0 : .97 * (1 - .75 * (m.metalness || 0)); return [Math.min(.9, c.r * t[0]) * k, Math.min(.9, c.g * t[1]) * k, Math.min(.9, c.b * t[2]) * k]; }

const shines = m => m?.emissive && m.emissiveIntensity * Math.max(m.emissive.r, m.emissive.g, m.emissive.b) > .8;   // lamps do not block their own light
const isGlass = m => m.transparent && (m.opacity < .75 || m.userData.glass || m.alphaMap || m.transmission > 0);
// The cells of a flat face lie square to its outline (a slanted grid gives wavy shadow edges): of its longest outer edges, the one most others run along or across
function along(P, l) {
  const edges = new Map(), all = [], spot = j => ((Math.round(P[j] * 2000) + 65536) * 131072 + Math.round(P[j + 1] * 2000) + 65536) * 131072 + Math.round(P[j + 2] * 2000) + 65536;
  for (const q of l) for (let s = 0; s < 3; s++) { const i = q[s] * 3, j = q[(s + 1) % 3] * 3, a = spot(i), b = spot(j), k = a < b ? a + '_' + b : b + '_' + a, x = P[j] - P[i], y = P[j + 1] - P[i + 1], z = P[j + 2] - P[i + 2], d = Math.sqrt(x * x + y * y + z * z), e = d > 1e-6 ? [x / d, y / d, z / d, d] : null; if (!e) continue; all.push(e); edges.set(k, edges.has(k) ? null : e); }
  let outer = [...edges.values()].filter(Boolean); if (!outer.length) outer = all; outer.sort((a, b) => b[3] - a[3]); let best = outer[0], top = -1;
  for (const c of outer.slice(0, 6)) { let s = 0; for (const e of outer) { const k = Math.abs(c[0] * e[0] + c[1] * e[1] + c[2] * e[2]); if (k > .999 || k < .04) s += e[3]; } if (s > top + 1e-6) { top = s; best = c; } }
  return best.slice(0, 3);
}
function melt(list, inv, opt, CELL, LONG) {
  const bins = new Map(), cp = new Grow(Float32Array), cn = new Grow(Float32Array), cm = new Grow(Uint16Array), weld = new Map(), mats = [], charts = [], op = new Grow(Float32Array), oi = new Grow(Uint32Array), ea = new Grow(Float32Array), er = new Grow(Float32Array);
  const mat4 = new THREE.Matrix4(), nm = new THREE.Matrix3(), lengths = (P, a, b) => { const x = P[a] - P[b], y = P[a + 1] - P[b + 1], z = P[a + 2] - P[b + 2]; return Math.sqrt(x * x + y * y + z * z); };
  const cellFor = (x, y, z, nx, ny, nz, mi) => {   // corners closer than 8 mm that face the same way share a cell
    const key = (((Math.round(x * 125) & 2047) * 2048 + (Math.round(y * 125) & 2047)) * 2048 + (Math.round(z * 125) & 2047)) * 4096 + (Math.round(nx * 7) + 7) * 256 + (Math.round(ny * 7) + 7) * 16 + Math.round(nz * 7) + 7;
    let c = weld.get(key); if (c === undefined) { c = cp.n / 3; weld.set(key, c); cp.three(x, y, z); cn.three(nx, ny, nz); cm.one(mi); } return c;
  };
  for (const o of list) {
    const geo = o.geometry, pa = geo.attributes.position; if (!pa || !pa.count) continue; if (!geo.attributes.normal) geo.computeVertexNormals();
    const na = geo.attributes.normal, ua = geo.attributes.uv, ca = geo.attributes.color, oa = geo.attributes.occ, ya = geo.attributes.lay, I = geo.index, count = I ? I.count : pa.count, all = Array.isArray(o.material) ? o.material : [o.material];
    const copies = o.isInstancedMesh ? o.count : 1, groups = Array.isArray(o.material) && geo.groups.length ? geo.groups : [{ start: 0, count, materialIndex: 0 }], N = pa.count, P = new Float32Array(N * 3), Q = new Float32Array(N * 3);
    for (let ci = 0; ci < copies; ci++) {
      mat4.multiplyMatrices(inv, o.matrixWorld); if (o.isInstancedMesh) { const im = new THREE.Matrix4(); o.getMatrixAt(ci, im); mat4.multiply(im); }
      nm.getNormalMatrix(mat4); const e = mat4.elements, k = nm.elements, flip = mat4.determinant() < 0;
      for (let i = 0; i < N; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), a = na.getX(i), b = na.getY(i), c = na.getZ(i), j = i * 3; P[j] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        const p = k[0] * a + k[3] * b + k[6] * c, q = k[1] * a + k[4] * b + k[7] * c, r = k[2] * a + k[5] * b + k[8] * c, l = 1 / (Math.sqrt(p * p + q * q + r * r) || 1); Q[j] = p * l; Q[j + 1] = q * l; Q[j + 2] = r * l;
      }
      /* --- what blocks light: boxes stay boxes, everything else as it is --- */
      const solidMat = all.some(m => m && !isGlass(m)), blocks = !opt.ghost && !o.userData.noShadow && solidMat && !opt.spins && !all[0]?.isMeshBasicMaterial && !shines(all[0]);
      if (blocks) {
        geo.computeBoundingSphere(); const big = geo.boundingSphere.radius * mat4.getMaxScaleOnAxis();
        if (big > .011) {
          if ((geo.type === 'BoxGeometry' && N > 24) || geo.userData.box) {   // a rounded box: its plain box is enough for shadows
            geo.computeBoundingBox(); const { min: a, max: b } = geo.boundingBox, base = op.n / 3; for (let i = 0; i < 8; i++) { const v = new V3(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z).applyMatrix4(mat4); op.three(v.x, v.y, v.z); }
            for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) { oi.three(base + q[0], base + q[1], base + q[2]); oi.three(base + q[0], base + q[2], base + q[3]); }
          } else rough(P, geo.userData.low || (I ? I.array : null), geo.userData.low ? geo.userData.low.length : count, op, oi);
        }
      }
      /* --- what you see --- */
      for (const gr of groups) {
        const m = all[gr.materialIndex] || all[0]; if (!m || m.visible === false) continue; const constant = opt.ghost || m.isMeshBasicMaterial || m.userData.glass || m === M.cut, key = m.uuid + '|' + o.renderOrder; let bin = bins.get(key);
        if (!bin) bins.set(key, bin = { mat: m, p: new Grow(Float32Array), n: new Grow(Float32Array), t: new Grow(Float32Array), l: new Grow(Float32Array), i: new Grow(Uint32Array), c: ca && m.vertexColors ? new Grow(Float32Array) : null, o: new Grow(Float32Array), y: ya ? new Grow(Float32Array) : null, order: o.renderOrder });
        let mi = mats.indexOf(m); if (mi < 0) mi = mats.push(m) - 1; const seen = new Int32Array(N).fill(-1), big = [], bounce = !isGlass(m) && !m.isMeshBasicMaterial;
        const put = (x, y, z, nx, ny, nz, u, v, oc, la, a, b, c, vi) => { const id = bin.p.n / 3; bin.o.one(oc); bin.y?.one(la); bin.p.three(x, y, z); bin.n.three(nx, ny, nz); bin.t.two(u, v); bin.l.three(a, b, c); if (bin.c) bin.c.three(ca.getX(vi), ca.getY(vi), ca.getZ(vi)); return id; };
        const own = i => { let id = seen[i]; if (id >= 0) return id; const j = i * 3, c = constant ? 0 : cellFor(P[j], P[j + 1], P[j + 2], Q[j], Q[j + 1], Q[j + 2], mi); return seen[i] = put(P[j], P[j + 1], P[j + 2], Q[j], Q[j + 1], Q[j + 2], ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0, oa ? oa.getX(i) : 0, ya ? ya.getX(i) : 0, c, 0, constant ? -1 : 0, i); };
        const end = Math.min(gr.start + gr.count, count);
        for (let t = gr.start; t + 2 < end; t += 3) {
          let a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2; if (flip) { const q = b; b = c; c = q; }
          const A = a * 3, B = b * 3, Cc = c * 3, l1 = lengths(P, A, B), l2 = lengths(P, B, Cc), l3 = lengths(P, Cc, A), lm = Math.max(l1, l2, l3);
          const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[Cc] - P[A], vy = P[Cc + 1] - P[A + 1], vz = P[Cc + 2] - P[A + 2]; let gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx; const g2 = Math.sqrt(gx * gx + gy * gy + gz * gz); if (g2 < 1e-10) continue; gx /= g2; gy /= g2; gz /= g2;
          if (opt.wall && !constant && ((gz < -.7 && P[A + 2] < -.02) || (gy > .7 && P[A + 1] > 1.95 && P[B + 1] > 1.95))) { bin.i.three(...[a, b, c].map(i => put(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2], ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0, 0, 0, 0, 0, -1, i))); continue; }   // outside faces and top edges: plain light
          if (!constant && lm > .04) { const level = v => gx * Q[v] + gy * Q[v + 1] + gz * Q[v + 2] > .9995; if (level(A) && level(B) && level(Cc)) { big.push([a, b, c, gx, gy, gz, g2 / 2, lm, true]); continue; } if (lm > LONG * (g2 < .008 * lm ? 2.4 : g2 < .03 * lm ? 1.6 : 1)) { big.push([a, b, c, gx, gy, gz, g2 / 2, lm, false]); continue; } }
          const ia = own(a), ib = own(b), ic = own(c); bin.i.three(ia, ib, ic); if (bounce && !constant) { ea.one(g2 / 2); er.need(6); er.a[er.n] = bin.l.a[ia * 3]; er.a[er.n + 1] = -1; er.n += 6; }
        }
        if (!big.length) continue;
        /* flat faces: those in the same plane share a chart; the rest is cut into shorter pieces */
        const planes = new Map(), loose = [];
        for (const q of big) { if (!q[8]) { loose.push(q); continue; } const d = q[3] * P[q[0] * 3] + q[4] * P[q[0] * 3 + 1] + q[5] * P[q[0] * 3 + 2], kk = Math.round(q[3] * 60) + '|' + Math.round(q[4] * 60) + '|' + Math.round(q[5] * 60) + '|' + Math.round(d * 400); let l = planes.get(kk); if (!l) planes.set(kk, l = []); l.push(q); }
        for (const l of planes.values()) {
          let area = 0; for (const q of l) area += q[6];
          const n0 = new V3(l[0][3], l[0][4], l[0][5]), u = new V3(...along(P, l)), v = new V3().crossVectors(n0, u); let s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
          for (const q of l) for (let s = 0; s < 3; s++) { const i = q[s] * 3, a = P[i] * u.x + P[i + 1] * u.y + P[i + 2] * u.z, b = P[i] * v.x + P[i + 1] * v.y + P[i + 2] * v.z; s0 = Math.min(s0, a); s1 = Math.max(s1, a); t0 = Math.min(t0, b); t1 = Math.max(t1, b); }
          const Ls = s1 - s0, Lt = t1 - t0; if (area < .007 || Math.min(Ls, Lt) < .034 || area < Ls * Lt * (m === M.wall ? .1 : .42)) { loose.push(...l); continue; }
          const nu = clamp(Math.ceil(Ls / CELL) + 1, 3, 400), nv = clamp(Math.ceil(Lt / CELL) + 1, 3, 400), d = n0.x * P[l[0][0] * 3] + n0.y * P[l[0][0] * 3 + 1] + n0.z * P[l[0][0] * 3 + 2], ch = { nu, nv, s0, t0, Ls, Lt, u, v, n: n0, d, mi, area, st: new Float32Array(l.length * 6) }, id = charts.push(ch), map = new Map();
          l.forEach((q, i) => { for (let s = 0; s < 3; s++) { const j = q[s] * 3; ch.st[i * 6 + s * 2] = P[j] * u.x + P[j + 1] * u.y + P[j + 2] * u.z - s0; ch.st[i * 6 + s * 2 + 1] = P[j] * v.x + P[j + 1] * v.y + P[j + 2] * v.z - t0; } });
          const corner = i => { let q = map.get(i); if (q === undefined) { const j = i * 3, a = (P[j] * u.x + P[j + 1] * u.y + P[j + 2] * u.z - s0) / Ls * (nu - 1), b = (P[j] * v.x + P[j + 1] * v.y + P[j + 2] * v.z - t0) / Lt * (nv - 1); q = put(P[j], P[j + 1], P[j + 2], Q[j], Q[j + 1], Q[j + 2], ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0, oa ? oa.getX(i) : 0, ya ? ya.getX(i) : 0, a, b, id, i); map.set(i, q); } return q; };
          for (const q of l) { const a = corner(q[0]), b = corner(q[1]), c = corner(q[2]); bin.i.three(a, b, c); if (bounce) { ea.one(q[6]); er.need(6); const L = bin.l.a; er.a[er.n++] = id - 1; er.a[er.n++] = a; er.a[er.n++] = b; er.a[er.n++] = c; er.a[er.n++] = mats.indexOf(m); er.a[er.n++] = 0; (ch.lm ??= bin.l); } }
        }
        for (const q of loose) {   // cut long pieces in half until the light can follow them
          const V = i => { const j = i * 3; return [P[j], P[j + 1], P[j + 2], Q[j], Q[j + 1], Q[j + 2], ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0, oa ? oa.getX(i) : 0, ya ? ya.getX(i) : 0]; }, todo = [[V(q[0]), V(q[1]), V(q[2])]], ids = new Map(), wide = 2 * q[6] / q[7], most = LONG * (wide < .008 ? 2.4 : wide < .03 ? 1.6 : 1);
          const idOf = v => { let id = ids.get(v); if (id === undefined) { const l = Math.hypot(v[3], v[4], v[5]) || 1; id = put(v[0], v[1], v[2], v[3] / l, v[4] / l, v[5] / l, v[6], v[7], v[8], v[9], cellFor(v[0], v[1], v[2], v[3] / l, v[4] / l, v[5] / l, mi), 0, 0, q[0]); ids.set(v, id); } return id; };
          const mids = new Map(), half = (a, b) => { let r = mids.get(a)?.get(b) || mids.get(b)?.get(a); if (!r) { r = a.map((x, i) => (x + b[i]) / 2); if (!mids.has(a)) mids.set(a, new Map()); mids.get(a).set(b, r); } return r; };
          while (todo.length) {
            const [a, b, c] = todo.pop(), D = (p, r) => Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]), x = D(a, b), y = D(b, c), z = D(c, a), w = Math.max(x, y, z);
            if (w <= most) { const ia = idOf(a), ib = idOf(b), ic = idOf(c); bin.i.three(ia, ib, ic); if (bounce) { const s = (x + y + z) / 2; ea.one(Math.sqrt(Math.max(0, s * (s - x) * (s - y) * (s - z)))); er.need(6); er.a[er.n] = bin.l.a[ia * 3]; er.a[er.n + 1] = -1; er.n += 6; } }
            else if (w === x) { const h = half(a, b); todo.push([a, h, c], [h, b, c]); } else if (w === y) { const h = half(b, c); todo.push([a, b, h], [a, h, c]); } else { const h = half(c, a); todo.push([a, b, h], [h, b, c]); }
          }
        }
      }
    }
  }
  return { bins, cp, cn, cm, mats, charts, op, oi, ea, er };
}
// Where the cells of a flat face lie. A cell that would fall outside its shape (a sloping top, a window opening) moves to the nearest
// spot on it; cells far outside are left out. Without this the dark behind a wall would creep in along its edges.
function layCells(c, put) {
  const { nu, nv, Ls, Lt, st } = c, du = Ls / (nu - 1), dv = Lt / (nv - 1), gap = Math.min(.008, Ls / 5, Lt / 5), n = nu * nv;
  if (c.area > Ls * Lt * .998) { for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) put(clamp(i * du, gap, Ls - gap), clamp(j * dv, gap, Lt - gap), false); return; }
  const within = new Uint8Array(n), once = new Map(), K = (x, y) => Math.round(x * 2000) * 65536 + Math.round(y * 2000);
  for (let i = 0; i < st.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = st.subarray(i, i + 6), i1 = Math.min(nu - 1, Math.floor(Math.max(ax, bx, cx) / du + 1e-3)), j1 = Math.min(nv - 1, Math.floor(Math.max(ay, by, cy) / dv + 1e-3));
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy) / dv - 1e-3)); j <= j1; j++) for (let k = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / du - 1e-3)); k <= i1; k++) {
      const x = k * du, y = j * dv; if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) >= -1e-6 && (cx - bx) * (y - by) - (cy - by) * (x - bx) >= -1e-6 && (ax - cx) * (y - cy) - (ay - cy) * (x - cx) >= -1e-6) within[j * nu + k] = 1;
    }
    for (const [x0, y0, x1, y1] of [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]]) { const p = K(x0, y0), q = K(x1, y1), key = p < q ? p + '_' + q : q + '_' + p; if (once.has(key)) once.delete(key); else once.set(key, [x0, y0, x1, y1]); }
  }
  const E = [...once.values()].filter(e => Math.hypot(e[2] - e[0], e[3] - e[1]) > 1e-5), far = 1.5 * Math.hypot(du, dv);
  const nearest = (x, y) => { let best = 1e9, r = null; for (const e of E) { const ex = e[2] - e[0], ey = e[3] - e[1], l2 = ex * ex + ey * ey, k = clamp(((x - e[0]) * ex + (y - e[1]) * ey) / l2, 0, 1), qx = e[0] + ex * k, qy = e[1] + ey * k, d = (x - qx) ** 2 + (y - qy) ** 2; if (d < best - 1e-12) { best = d; r = [qx, qy, -ey / Math.sqrt(l2), ex / Math.sqrt(l2)]; } } return [Math.sqrt(best), r]; };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    let x = i * du, y = j * dv; const w = within[j * nu + i], [d, q] = nearest(x, y); if (!w && d > far) { put(0, 0, true); continue; }
    if (!w || d < gap) { x = q[0] + q[2] * gap; y = q[1] + q[3] * gap; for (let k = 0; k < 2; k++) for (const e of E) { const ex = e[2] - e[0], ey = e[3] - e[1], l = Math.hypot(ex, ey), a = ((x - e[0]) * ex + (y - e[1]) * ey) / l, s = ((y - e[1]) * ex - (x - e[0]) * ey) / l; if (a > -gap && a < l + gap && s > -gap && s < gap * .99) { x -= ey / l * (gap - s); y += ex / l * (gap - s); } } }
    put(x, y, false);
  }
}
// shapes that block light: fine detail is merged (15 or 30 mm), tiny triangles fall away
function rough(P, I, count, op, oi) {
  const g = count > 12000 ? 1 / .03 : count > 3000 ? 1 / .015 : 1e4, seen = new Map(), at = i => { const j = i * 3, k = ((Math.round(P[j] * g) + 65536) * 131072 + Math.round(P[j + 1] * g) + 65536) * 131072 + Math.round(P[j + 2] * g) + 65536; let q = seen.get(k); if (q === undefined) { q = op.n / 3; seen.set(k, q); op.three(P[j], P[j + 1], P[j + 2]); } return q; };
  for (let t = 0; t + 2 < count; t += 3) { const a = at(I ? I[t] : t), b = at(I ? I[t + 1] : t + 1), c = at(I ? I[t + 2] : t + 2); if (a !== b && b !== c && a !== c) oi.three(a, b, c); }
}
function cutLong(p, idx, max) {   // blockers with long edges would bend wrongly in the round shadow pictures: cut them up
  const P = new Grow(Float32Array, p.n + 512), I = new Grow(Uint32Array, idx.n + 512); P.a.set(p.list); P.n = p.n; const mids = new Map();
  const half = (a, b) => { const k = a < b ? a * 4194304 + b : b * 4194304 + a; let m = mids.get(k); if (m === undefined) { const q = P.a; m = P.n / 3; const x = (q[a * 3] + q[b * 3]) / 2, y = (q[a * 3 + 1] + q[b * 3 + 1]) / 2, z = (q[a * 3 + 2] + q[b * 3 + 2]) / 2; P.three(x, y, z); mids.set(k, m); } return m; };
  const D = (a, b) => { const q = P.a; a *= 3; b *= 3; const x = q[a] - q[b], y = q[a + 1] - q[b + 1], z = q[a + 2] - q[b + 2]; return x * x + y * y + z * z; }, mm = max * max, st = [];
  for (let i = 0; i < idx.n; i += 3) { st.push(idx.a[i], idx.a[i + 1], idx.a[i + 2]); while (st.length) { const c = st.pop(), b = st.pop(), a = st.pop(), x = D(a, b), y = D(b, c), z = D(c, a), w = Math.max(x, y, z); if (w <= mm) I.three(a, b, c); else if (w === x) { const h = half(a, b); st.push(a, h, c, h, b, c); } else if (w === y) { const h = half(b, c); st.push(a, b, h, a, h, c); } else { const h = half(c, a); st.push(a, b, h, h, b, c); } } }
  return [P.list.slice(), I.list.slice()];
}
/* root: the group that carries the thing; src: its meshes (somewhere under root). opt.moving: parts that turn by themselves (each becomes its own solid);
   opt.ghost: plain light, blocks nothing; opt.bright: outside in the daylight */
function addSolid(root, src, opt = {}) {
  const moving = new Set(opt.moving || []), list = [], lamps = [], extra = [];
  (function look(o) { if (moving.has(o)) return; if (o.isMesh) { if ([].concat(o.material).every(m => m && (m.isMeshStandardMaterial || m.isMeshBasicMaterial))) { list.push(o); o.layers.set(PICK); } } else if (o.isPointLight || o.isSpotLight) lamps.push(o); o.children.forEach(look); })(src);
  root.updateWorldMatrix(true, true); const inv = root.matrixWorld.clone().invert(), view = new THREE.Group(); view.userData.view = true; let d, at = null, nc;
  for (const k of [1, 1.7, 2.8]) { d = melt(list, inv, opt, .022 * (opt.coarse || 1) * k, .12 * k); nc = d.cp.n / 3; at = nc || d.charts.length ? pack(d.charts, nc) : { W: 1, x: 0, y: 0 }; if (at) break; }   // atlas full: try again with bigger cells
  const S = { root, view, opt, space: at?.space, lamps: lamps.map(l => { const p = new V3().setFromMatrixPosition(l.matrixWorld).applyMatrix4(inv); l.visible = false; return { p, c: l.color.clone().multiplyScalar(l.intensity) }; }), kids: [], see: [] };
  for (const b of d.bins.values()) {
    const L = b.l.a; for (let i = 0; i < b.l.n; i += 3) { const k = L[i + 2]; if (!at || k < 0) { L[i] = L[i + 1] = 0; L[i + 2] = opt.bright ? 3 : 2; } else if (k === 0) { const c = L[i]; L[i] = at.x + c % at.W; L[i + 1] = at.y + Math.floor(c / at.W); } else { const c = d.charts[k - 1]; L[i] += c.x + .5; L[i + 1] += c.y + .5; L[i + 2] = 1; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(b.p.list.slice(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(b.n.list.slice(), 3)); g.setAttribute('uv', new THREE.BufferAttribute(b.t.list.slice(), 2)); g.setAttribute('aLM', new THREE.BufferAttribute(b.l.list.slice(), 3)); if (b.c) g.setAttribute('color', new THREE.BufferAttribute(b.c.list.slice(), 3)); const oc = b.o.list.slice(); for (let i = 0; i < oc.length; i++) oc[i] *= .45;/* most of that shade is already in the light */ g.setAttribute('occ', new THREE.BufferAttribute(oc, 1)); if (b.y) g.setAttribute('lay', new THREE.BufferAttribute(b.y.list.slice(), 1)); g.setIndex(new THREE.BufferAttribute(b.i.list.slice(), 1));
    const m = mesh(g, dress(b.mat), view); m.userData.glassy = isGlass(b.mat); m.renderOrder = m.userData.glassy ? (b.mat.userData.glass ? 3 : 2) : b.order; m.layers.set(m.userData.glassy ? GLASSY : opt.spins ? SPIN : 0); S.see.push(m);
  }
  root.add(view);
  if (!opt.ghost && at?.space) {
    /* one point per cell: where it is, which way it faces, what colour it bounces */
    let n = nc; for (const c of d.charts) n += c.nu * c.nv; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 4), X = new Float32Array(n * 2), mi = new Uint16Array(n); P.set(d.cp.list); N.set(d.cn.list); mi.set(d.cm.list); let k = 0; for (; k < nc; k++) { X[k * 2] = at.x + k % at.W; X[k * 2 + 1] = at.y + Math.floor(k / at.W); }
    S.dead = new Uint8Array(n); for (const c of d.charts) { c.first = k; layCells(c, (a, b, dead) => { const s = c.s0 + a, t = c.t0 + b, i = (k - c.first) % c.nu, j = Math.floor((k - c.first) / c.nu); if (dead) S.dead[k] = 1; P[k * 3] = c.u.x * s + c.v.x * t + c.n.x * c.d; P[k * 3 + 1] = c.u.y * s + c.v.y * t + c.n.y * c.d; P[k * 3 + 2] = c.u.z * s + c.v.z * t + c.n.z * c.d; N[k * 3] = c.n.x; N[k * 3 + 1] = c.n.y; N[k * 3 + 2] = c.n.z; X[k * 2] = c.x + i; X[k * 2 + 1] = c.y + j; mi[k++] = c.mi; }); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setAttribute('aT', new THREE.BufferAttribute(X, 2)); S.cells = new THREE.Points(g, light.cellMat); S.cells.frustumCulled = false; S.cells.matrixAutoUpdate = false; S.cells.matrixWorldAutoUpdate = false; S.mi = mi; S.mats = d.mats; S.X = X; paint(S); light.cellScene.add(S.cells);
    if (!opt.spins) S.spots = spotsOn(d, P, N, X, mi);
  }
  if (d.oi.n) { const [p, i] = cutLong(d.op, d.oi, .28), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(i, 1)); g.instanceCount = LIGHTS; S.block = new THREE.Mesh(g, light.blockMat); S.block.frustumCulled = false; S.block.matrixAutoUpdate = false; S.block.matrixWorldAutoUpdate = false; S.block.userData.S = S; light.blockScene.add(S.block); }
  solids.add(S); spotsStale = true; S.fresh = S.unlit = true; cellsMoved.add(S); root.userData.solid = S;
  for (const m of moving) S.kids.push(addSolid(m, m, { ...opt, moving: null, wall: false, spins: !doors.some(q => q.pivot === m) }));
  src.traverse(o => { if (o !== root && !moving.has(o)) { o.updateMatrix(); o.matrixAutoUpdate = false; } }); for (const m of moving) m.matrixAutoUpdate = true; src.matrixWorldAutoUpdate = src === root;   // moving parts are told to update by hand
  lightChanged(); return S;
}
// Spots light can bounce off: one for every 2 dm² of surface, spread fairly. Seven numbers each: place, direction, and which cell it is
const SPOT = .02;
function spotsOn(d, P, N, X, mi) {
  const A = d.ea.list, er = d.er.a, out = []; let sum = 0, t = SPOT * .5, h = 0;
  for (let i = 0; i < A.length; i++) for (sum += A[i]; t < sum; t += SPOT) {
    const q = i * 6; if (er[q + 1] < 0) { const k = er[q]; out.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], N[k * 3], N[k * 3 + 1], N[k * 3 + 2], k); continue; }
    const c = d.charts[er[q]], L = c.lm.a; let v = fr(++h * G1), w = fr(h * G2); if (v + w > 1) { v = 1 - v; w = 1 - w; } const at = k => L[er[q + 1] * 3 + k] * (1 - v - w) + L[er[q + 2] * 3 + k] * v + L[er[q + 3] * 3 + k] * w, a = clamp(Math.floor(at(0)) - c.x, 0, c.nu - 1), b = clamp(Math.floor(at(1)) - c.y, 0, c.nv - 1), k = c.first + b * c.nu + a;
    out.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], c.n.x, c.n.y, c.n.z, k);
  }
  return new Float32Array(out);
}
function paint(S) { const cols = S.mats.map(bounceColour), key = cols.join(); if (S.key === key) return false; S.key = key; const C = S.cells.geometry.attributes.aC, thru = S.mats.map(m => m.userData.through || 0); for (let i = 0; i < S.mi.length; i++) { const c = cols[S.mi[i]]; C.setXYZW(i, c[0], c[1], c[2], S.dead[i] ? -1 : thru[S.mi[i]]); } C.needsUpdate = true; return true; }
function recolour() { let any = false; for (const S of solids) if (S.cells && S.mats.some(m => m.map) && paint(S)) { cellsMoved.add(S); any = true; } if (any) lightChanged(); }   // a picture has arrived: its colour bounces too
function dropSolid(S) { for (const k of S.kids) dropSolid(k); solids.delete(S); spotsStale = true; cellsMoved.delete(S); if (S.space) giveSpace(S.space); for (const m of S.see) m.geometry.dispose(); if (S.cells) { light.cellScene.remove(S.cells); S.cells.geometry.dispose(); } if (S.block) { light.blockScene.remove(S.block); S.block.geometry.dispose(); } S.root.remove(S.view); lightChanged(); }
const under = (o, top) => { while (o) { if (o === top) return true; o = o.parent; } return false; };
function dropSolids(top) { for (const S of [...solids]) if (solids.has(S) && under(S.root, top)) dropSolid(S); }
const moved = S => { S.root.updateMatrixWorld(true); (function all(q) { cellsMoved.add(q); q.kids.forEach(all); })(S); lightChanged(); };
function disposeTree(o) { o.traverse(c => { if (c.geometry) c.geometry.dispose(); }); }

/* ================= light =================
   Works out how much light reaches every cell of the atlas. One round = 20 small lights (spots on the window glass, the ceiling lights,
   lamps, and spots on lit surfaces that pass their light on). Each gets a round shadow picture; then all
   cells add up what they can see. Many rounds with different spots, averaged, give soft shadows and bounced light. */
const LIGHTS = 20, COLS = 5, ROWS = 4, SHADOW = 512, REACH = 24, FIT = .985, ROUNDS = 150, OPEN = 18;
const POWER = {   // how strong each light is. Daylight is cool, lamps are warm; the picture is balanced in between
  sky: [8.6, 9.2, 10], trees: [3.9, 4.05, 3.8], ground: [1.5, 1.5, 1.35], ceiling: [2.16, 1.78, 1.33], round: [3.4, 2.8, 2.1], hall: [.035, .03, .024], closet: [.52, .48, .42], closet2: [.62, .57, .50], lamp: .07,
};
let light = null, U = null, roof = false;   // roof: the camera is inside, so the ceiling is there
const HEAD = 'precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;\n';
const FULL = 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0., 1.); }';
const program = (vertexShader, fragmentShader, uniforms, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HEAD + vertexShader, fragmentShader: HEAD + fragmentShader, uniforms, depthTest: false, depthWrite: false, ...o });
let quad = null;
function fill(mat, target, keep = true) {   // run a shader over every pixel of a target
  if (!quad) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); quad = { m: new THREE.Mesh(g), s: new THREE.Scene(), c: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) }; quad.m.frustumCulled = false; quad.s.add(quad.m); quad.s.matrixAutoUpdate = false; }
  quad.m.material = mat; renderer.setRenderTarget(target); if (!keep) renderer.clear(); renderer.render(quad.s, quad.c);
}
function makeLight() {
  const F = THREE.FloatType, H = THREE.HalfFloatType, plain = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false }, arr = () => ({ value: new Float32Array(LIGHTS * 4) });
  const cells = new THREE.WebGLMultipleRenderTargets(ATLAS, ATLAS, 3, { ...plain, type: F }); cells.texture[1].type = H; cells.texture[2].type = THREE.UnsignedByteType;
  const lit = new THREE.WebGLMultipleRenderTargets(ATLAS, ATLAS, 2, { ...plain, type: H, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const open = new THREE.WebGLRenderTarget(ATLAS, ATLAS, { ...plain, type: H, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const power = new THREE.WebGLRenderTarget(LIGHTS, 1, { ...plain, type: H });
  const depth = new THREE.DepthTexture(COLS * SHADOW, ROWS * SHADOW, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const shadow = new THREE.WebGLRenderTarget(COLS * SHADOW, ROWS * SHADOW, { ...plain, format: THREE.RedFormat, depthBuffer: true, depthTexture: depth });
  const uP = arr(), uX = arr(), uY = arr(), uZ = arr(), uC = arr(), uF = arr(), uK = { value: 0 }, uW = { value: 1 };
  const blend = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
  const SEES = `uniform sampler2D tP, tN; uniform sampler2DShadow tS; uniform vec4 uP[${LIGHTS}], uX[${LIGHTS}], uY[${LIGHTS}], uZ[${LIGHTS}];
      float sees(int i, vec3 P, vec3 N, float r) {   // is there a clear line from light i to this cell? (0 to 1, soft at the edges)
        vec3 o = P + N * (.007 + .004 * r) - uP[i].xyz; float q = length(o); vec3 e = vec3(dot(o, uX[i].xyz), dot(o, uY[i].xyz), dot(o, uZ[i].xyz)) / q;
        vec2 t = (e.xy / (1. + max(e.z, 0.)) * ${FIT} * .5 + .5 + vec2(float(i % ${COLS}), float(i / ${COLS}))) / vec2(${COLS}., ${ROWS}.); return textureLod(tS, vec3(t, (q * .996 - .010) / ${REACH}.), 0.); }
      `;
  light = {
    cells, lit, open, power, shadow, uP, uX, uY, uZ, uC, uF, uK, uW, n: 0, k: 0, on: 0, ok: 0, mirrored: false, cellScene: new THREE.Scene(), blockScene: new THREE.Scene(),
    // writes where each cell is, which way it faces and what colour it is
    cellMat: program(`in vec3 position, normal; in vec4 aC; in vec2 aT; uniform mat4 modelMatrix; uniform float born; out vec4 P, N, C;
      void main() { P = vec4((modelMatrix * vec4(position, 1.)).xyz, aC.w < -.5 ? 0. : born); N = vec4(normalize(mat3(modelMatrix) * normal), max(aC.w, 0.)); C = vec4(aC.rgb, 1.); gl_PointSize = 1.; gl_Position = vec4((aT + .5) / ${ATLAS}. * 2. - 1., 0., 1.); }`,
      'in vec4 P, N, C; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; void main() { a = P; b = N; c = C; }', { born: { value: 1 } }),
    // draws everything that blocks light, seen from all 20 lights at once
    blockMat: program(`in vec3 position; uniform mat4 modelMatrix; uniform vec4 uP[${LIGHTS}], uX[${LIGHTS}], uY[${LIGHTS}], uZ[${LIGHTS}]; out vec3 q;
      void main() { int i = gl_InstanceID; vec3 d = (modelMatrix * vec4(position, 1.)).xyz - uP[i].xyz; float l = max(length(d), 1e-4); d = vec3(dot(d, uX[i].xyz), dot(d, uY[i].xyz), dot(d, uZ[i].xyz)) / l;
        if (d.z < -.35 && l > .6) { gl_Position = vec4(0., 0., 9., 1.); return; }   // well behind the light
        q = vec3(d.xy / (1. + max(d.z, -.96)), d.z); vec2 t = vec2(float(i % ${COLS}), float(i / ${COLS})); gl_Position = vec4((t * 2. + 1. + q.xy * ${FIT}) / vec2(${COLS}., ${ROWS}.) - 1., l / ${REACH}. * 2. - 1., 1.); }`,
      'in vec3 q; out vec4 o; void main() { if (dot(q.xy, q.xy) > 1.02 || q.z < 0.) discard; o = vec4(1.); }', { uP, uX, uY, uZ }, { depthTest: true, depthWrite: true, colorWrite: false, side: THREE.DoubleSide }),
    // the strength of each light; light that bounces takes what has landed on its spot so far
    powerMat: program(FULL, `uniform sampler2D tL; uniform vec4 uC[${LIGHTS}], uF[${LIGHTS}]; out vec4 o; void main() { int i = int(gl_FragCoord.x); o = uC[i]; if (uF[i].z > .5) o.rgb *= min(texelFetch(tL, ivec2(uF[i].xy), 0).rgb, vec3(6.)); }`, { tL: { value: lit.texture[0] }, uC, uF }),
    addMat: program(FULL, SEES + `uniform sampler2D tK; uniform float uK, uW; uniform vec3 uSky[3]; layout(location=0) out vec4 oL; layout(location=1) out vec4 oV;
      vec3 sky(vec3 d) { return mix(mix(uSky[2], uSky[1], smoothstep(-.22, .02, d.y)), uSky[0], smoothstep(.02, .42, d.y)); }
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy); vec4 P = texelFetch(tP, at, 0); if (P.w <= 0.) discard; vec4 N = texelFetch(tN, at, 0); vec3 L = vec3(0.), V = vec3(0.);
        for (int i = 0; i < ${LIGHTS}; i++) {
          vec3 d = uP[i].xyz - P.xyz; float r2 = dot(d, d), r = sqrt(r2); vec3 l = d / r; float cs = -dot(l, uZ[i].xyz), c = dot(N.xyz, l), side = 1.; if (c < 0.) { c *= -N.w; side = -1.; } if (cs < .004 || c <= 0.) continue;
          float v = sees(i, P.xyz, N.xyz * side, r); if (v <= 0.) continue;
          vec3 s = texelFetch(tK, ivec2(i, 0), 0).rgb * v; float kind = uP[i].w;
          if (kind < .5) s *= cs / max(r2, uX[i].w); else if (kind < 1.5) s *= sky(l) * cs / max(r2, uX[i].w); else s *= pow(cs, uY[i].w) / max(r2, uX[i].w);
          L += s * c; if (side > 0.) V += l * dot(s, vec3(.3, .6, .1));
        }
        float w = max(uW, 1. / (uK - P.w + 2.)); oL = vec4(L * w, w); oV = vec4(V * w, w);
      }`, { tP: { value: cells.texture[0] }, tN: { value: cells.texture[1] }, tK: { value: power.texture }, tS: { value: depth }, uSky: { value: [POWER.sky, POWER.trees, POWER.ground].map(c => new V3(...c)) }, uP, uX, uY, uZ, uK, uW }, blend),
    // the view from above has no ceiling: how much of the open sky does each cell see?
    openMat: program(FULL, SEES + `uniform float uA, uW; out vec4 o; void main() { ivec2 at = ivec2(gl_FragCoord.xy); vec4 P = texelFetch(tP, at, 0); if (P.w <= 0.) discard; vec4 N = texelFetch(tN, at, 0); float s = 0.;
      for (int i = 0; i < ${LIGHTS}; i++) { vec3 d = uP[i].xyz - P.xyz; float r2 = dot(d, d), r = sqrt(r2), c = dot(N.xyz, d) / r, side = 1.; if (c < 0.) { c *= -N.w; side = -1.; } if (c > 0.) { float a = max(dot(-uZ[i].xyz, vec3(.55, .74, -.39)), 0.), b = max(dot(-uZ[i].xyz, vec3(.10, .55, .83)), 0.); s += sees(i, P.xyz, N.xyz * side, r) * c * (.62 + 1.4 * a * a * a + 1.0 * b * b * b); } }
      o = vec4(s * uA * uW, 0., 0., uW); }`, { tP: { value: cells.texture[0] }, tN: { value: cells.texture[1] }, tS: { value: depth }, uP, uX, uY, uZ, uA: { value: 1 }, uW: { value: 1 } }, blend),
  };
  light.look = new THREE.WebGLRenderTarget(SPOTS_W, SPOTS_H, { ...plain, type: F });
  light.lookMat = program(FULL, 'uniform sampler2D tS, tL, tC; out vec4 o; void main() { vec4 s = texelFetch(tS, ivec2(gl_FragCoord.xy), 0); o = vec4(0.); if (s.x >= 0.) { ivec2 c = ivec2(s.xy); o.r = dot(min(texelFetch(tL, c, 0).rgb, vec3(6.)) * texelFetch(tC, c, 0).rgb, vec3(.3, .6, .1)); } }', { tS: { value: null }, tL: { value: lit.texture[0] }, tC: { value: cells.texture[2] } });
  for (const s of [light.cellScene, light.blockScene]) s.matrixAutoUpdate = false;
  light.view = new THREE.Camera(); renderer.setClearColor(0, 0); for (const t of [cells, lit, open]) { renderer.setRenderTarget(t); renderer.clear(); } renderer.setRenderTarget(null);
}
const lightChanged = () => { if (light) { light.n = Math.min(light.n, 14); light.on = Math.min(light.on, 3); light.mirrored = false; } };
const lightDone = () => light.n >= ROUNDS && (roof || light.on >= OPEN);
function updateCells() {
  if (!cellsMoved.size) return;
  for (const S of solids) if (S.cells) S.cells.visible = cellsMoved.has(S);
  for (const S of cellsMoved) {
    const m = S.root.matrixWorld; if (S.block) S.block.matrixWorld.copy(m); if (S.cells) S.cells.matrixWorld.copy(m);
    if (S.fresh) { S.fresh = false; S.born = light.k + 1; if (S.cells) S.cells.onBeforeRender = () => { light.cellMat.uniforms.born.value = S.born; light.cellMat.uniformsNeedUpdate = true; }; }
  }
  cellsMoved.clear(); renderer.setRenderTarget(light.cells); renderer.render(light.cellScene, light.view);
}
function aim(i, p, n, spin, kind, near, pow, c, cell) {   // place light i at p, shining along n
  const { uP, uX, uY, uZ, uC, uF } = light, j = i * 4, h = Math.abs(n.y) < .9 ? [0, 1, 0] : [1, 0, 0]; let x = h[1] * n.z - h[2] * n.y, y = h[2] * n.x - h[0] * n.z, z = h[0] * n.y - h[1] * n.x; const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
  const a = n.y * z - n.z * y, b = n.z * x - n.x * z, d = n.x * y - n.y * x, C = Math.cos(spin), S = Math.sin(spin), X = [x * C + a * S, y * C + b * S, z * C + d * S], Y = [a * C - x * S, b * C - y * S, d * C - z * S];
  uP.value.set([p.x, p.y, p.z, kind], j); uX.value.set([...X, near], j); uY.value.set([...Y, pow], j); uZ.value.set([n.x, n.y, n.z, 0], j); uC.value.set([c[0], c[1], c[2], 1], j); uF.value.set(cell ? [cell[0], cell[1], 1, 0] : [0, 0, 0, 0], j);
}
/* Bounced light: all spots of all solids in one list. Now and then the graphics chip tells us how bright each one is, so bright ones are picked more often */
const SPOTS_W = 128, SPOTS_H = 96, spots = { n: 0, own: [], at: [], cell: null, sum: null, chance: null, mean: 1 };
function gatherSpots() {
  spotsStale = false; const L = spots; L.own = []; L.at = []; for (const S of solids) if (S.spots) for (let i = 0; i < S.spots.length; i += 7) { L.own.push(S); L.at.push(i); }
  const n = L.n = L.own.length, max = SPOTS_W * SPOTS_H, every = Math.max(1, n / max); L.every = every; if (every > 1) { const o = [], a = []; for (let t = 0; t < n; t += every) { o.push(L.own[Math.floor(t)]); a.push(L.at[Math.floor(t)]); } L.own = o.slice(0, max); L.at = a.slice(0, max); L.n = L.own.length; }
  L.cell ??= new THREE.DataTexture(new Float32Array(max * 4), SPOTS_W, SPOTS_H, THREE.RGBAFormat, THREE.FloatType); const c = L.cell.image.data; c.fill(-1);
  for (let i = 0; i < L.n; i++) { const S = L.own[i], k = S.spots[L.at[i] + 6]; c[i * 4] = S.X[k * 2]; c[i * 4 + 1] = S.X[k * 2 + 1]; } L.cell.needsUpdate = true;
  L.chance = new Float32Array(L.n).fill(1); light.lookMat.uniforms.tS.value = L.cell; weighSpots(null);
}
function weighSpots(bright) {   // running totals of how likely each spot is to be picked
  const L = spots, n = L.n; L.sum = new Float32Array(n); let mean = 0, t = 0; if (bright) { for (let i = 0; i < n; i++) mean += bright[i]; mean /= n || 1; }
  for (let i = 0; i < n; i++) { L.chance[i] = bright && mean > 0 ? bright[i] + mean * .25 : 1; t += L.chance[i]; L.sum[i] = t; }
}
function lookAtSpots() {   // ask how bright every spot is now
  if (spotsStale) gatherSpots(); const L = light; fill(L.lookMat, L.look); const px = spots.px ??= new Float32Array(SPOTS_W * SPOTS_H * 4), b = new Float32Array(spots.n); renderer.readRenderTargetPixels(L.look, 0, 0, SPOTS_W, SPOTS_H, px); for (let i = 0; i < spots.n; i++) b[i] = px[i * 4]; weighSpots(b); meter(b.reduce((s, x) => s + x, 0) / (b.length || 1));
}
function spotOn(u) {   // [place, direction, colour, cell], and how many square metres it stands for
  const L = spots, t = u * L.sum[L.n - 1]; let lo = 0, hi = L.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (L.sum[m] < t) lo = m + 1; else hi = m; }
  const S = L.own[lo], a = L.at[lo], d = S.spots, k = d[a + 6], p = new V3(d[a], d[a + 1], d[a + 2]).applyMatrix4(S.root.matrixWorld), n = new V3(d[a + 3], d[a + 4], d[a + 5]).transformDirection(S.root.matrixWorld); p.addScaledVector(n, .02);
  return { p, n, col: bounceColour(S.mats[S.mi[k]]), cell: [S.X[k * 2], S.X[k * 2 + 1]], area: SPOT * L.every * L.sum[L.n - 1] / L.chance[lo] };
}
function lightRound() {
  const L = light, k = L.k, p = new V3(), n = new V3(); let i = 0, m;
  /* windows: what you see through each spot depends on the direction (sky, trees or ground) */
  const sizes = panes.map(q => (q.b - q.a) * (q.d - q.c)), A = sizes.reduce((a, b) => a + b, 0), W = 5;
  if (A > 0) for (let s = 0; s < W; s++) { m = k * W + s; let t = fr(m * G1 + .31) * A, j = 0; while (j < panes.length - 1 && t > sizes[j]) t -= sizes[j++]; const q = panes[j], [x, z] = spotOf(q.w, mix(q.a, q.b, clamp(t / sizes[j], 0, 1)), .014 - SET); aim(i++, p.set(x, mix(q.c, q.d, fr(m * G2 + .17)), z), n.set(q.w.nx, 0, q.w.nz), m * 2.4, 1, .03, 1, [A / W / PI, A / W / PI, A / W / PI]); }
  /* ceiling lights: four a round, taking turns when there are more. A round one shines on the ceiling too, one time in four */
  const some = Math.min(ceilingLights.length, 4); for (let s = 0; s < some; s++) { const d = ceilingLights[(k * some + s) % ceilingLights.length], a = k * 2.399963, r = (d.round ? .15 : .038) * Math.sqrt(fr(k * GR)), up = d.round && k % 4 === 3; p.copy(d.p).add(n.set(Math.cos(a) * r, 0, Math.sin(a) * r)); if (up) n.copy(d.n).negate(); else n.copy(d.n); aim(i++, p, n, a * 1.7, 2, .01, d.round ? 1 : 3.6, (d.round ? POWER.round : POWER.ceiling).map(c => c * ceilingLights.length / some)); }
  /* lamps on the furniture shine all round: one half up, one half down */
  const lamps = []; for (const S of solids) for (const l of S.lamps) lamps.push([S, l]); const room = Math.min(lamps.length, 3), turn = lamps.length / Math.max(1, room);
  for (let s = 0; s < room; s++) { const [S, l] = lamps[(k * room + s) % lamps.length]; for (const f of [1, -1]) { const a = k * 2.4 + s; p.copy(l.p).applyMatrix4(S.root.matrixWorld); p.x += Math.cos(a) * .045; p.z += Math.sin(a) * .045; p.y += (fr(k * G2) - .5) * .1; aim(i++, p, n.set(0, f, 0), a, 2, .02, 0, [l.c.r, l.c.g, l.c.b].map(c => c * POWER.lamp * turn * (f > 0 ? .5 : 1))); } }
  if (hallLight) aim(i++, p.copy(hallLight.p).add(n.set(fr(k * G1) * .5 - .25, 0, fr(k * G2) * .5 - .25)), hallLight.n, k, 2, .04, 1, POWER.hall);
  if (closetLight) { const c = closetLight, [x, z] = spotOf(shut.w, mix(c.u0, c.u1, fr(k * G1)), c.v - fr(k * G2) * .1); if (k & 1) aim(i++, p.set(x, c.y, z), n.set(0, -1, 0), k * 1.3, 2, .04, 1, POWER.closet); else aim(i++, p.set(x, mix(.2, 1.9, fr(k * G2)), z), n.set(-shut.w.nx, 0, -shut.w.nz), k * 1.3, 0, .06, 1, POWER.closet2); }   // a soft light inside the closet, or it would be a black hole
  /* everything that is lit lights the rest */
  const left = LIGHTS - i; for (let s = 0; s < left; s++) { m = k * left + s; if (!spots.n) { aim(i++, p.set(0, -50, 0), n.set(0, -1, 0), 0, 0, 1, 1, [0, 0, 0]); continue; } const b = spotOn(fr(m * GR + .11)), f = b.area / left / PI; aim(i++, b.p, b.n, m * 1.9, 0, .12, 1, b.col.map(c => c * f), b.cell); }
  L.uK.value = k + 1; L.uW.value = Math.max(2 / (L.n + 8), 0);
  fill(L.powerMat, L.power); renderer.setRenderTarget(L.shadow); renderer.clear(); renderer.render(L.blockScene, L.view); fill(L.addMat, L.lit); L.k++; L.n++;
}
function openRound() {   // twenty spots on a big dome of sky, with the ceiling and the walls you look through taken away
  const L = light, p = new V3(), n = new V3(), u = L.openMat.uniforms, off = [...insideOnly, ...walls.filter(w => !w.shown).map(w => w.full)].flatMap(o => [o.userData.solid, ...o.userData.solid.kids]).map(S => S.block).filter(Boolean);
  for (let i = 0; i < LIGHTS; i++) { const k = L.ok * LIGHTS + i, y = mix(.07, 1, fr(k * G1 + .5)), a = fr(k * G2 + .5) * 2 * PI, r = Math.sqrt(1 - y * y); n.set(Math.cos(a) * r, y, Math.sin(a) * r); p.set(middle.x, .9, middle.z).addScaledVector(n, middle.r); aim(i, p, n.negate(), k * 2.4, 0, .3, 1, [0, 0, 0]); }
  off.forEach(b => { b.visible = false; }); renderer.setRenderTarget(L.shadow); renderer.clear(); renderer.render(L.blockScene, L.view); off.forEach(b => { b.visible = true; });
  u.uA.value = 2 / LIGHTS; u.uW.value = 2 / (L.on + 2); fill(L.openMat, L.open); u.uW.value = 1;
  for (const S of solids) if (S.unlit) { S.unlit = false; if (!S.space || !L.on) continue; const [x, y, bw, bh] = S.space; L.open.scissor.set(x, y, bw * BLOCK, bh * BLOCK); L.open.scissorTest = true; fill(L.openMat, L.open); L.open.scissorTest = false; }   // new things start with a value of their own
  L.on++; L.ok++;
}
function relight(rounds) {   // returns true while there is still something to improve
  if (!light || lightDone()) return false; updateCells(); if (spotsStale) gatherSpots(); const sky = () => !roof && light.on < OPEN;
  if (sky()) { openRound(); rounds--; }
  while (rounds-- > 0) if (light.n < ROUNDS) { if (rounds > 1 && [8, 20, 48, 100].includes(light.n)) lookAtSpots(); lightRound(); } else if (sky()) openRound(); else break;
  renderer.setRenderTarget(null); return !lightDone();
}

/* ================= look: how surfaces are drawn =================
   Every material keeps its own colour, relief and shine from three.js. Only the light is ours: it comes from the atlas, reflections come
   from a picture of the room itself (taken from its middle), corners get a fine contact shade, and the result goes through a film curve. */
const EXPOSURE = 2.15, WHITE = [.89, 1, 1.13], GLOW = .16;   // how bright the picture is, its white balance (white paint should look white), and how much light an average surface gives in a room that is lit just right
let exposure = EXPOSURE;
function meter(glow) {   // like a camera: a dark room gets a longer exposure. The light we add ourselves in the view from above stays the same
  const f = (PLAN.look?.exposure || 1) * clamp((GLOW / Math.max(glow, 1e-4)) ** .75, .45, 3); exposure = EXPOSURE * f; U.uExp.value = exposure; U.uFlat.value.setRGB(1.08 / f, .93 / f, .79 / f); U.uSkyLight.value.setRGB(.62 / f, .54 / f, .47 / f);
}
const OUTSIDE = [1.5, 1.55, 1.62];   // daylight on what is outside
function makeUniforms() {
  const v3 = () => ({ value: new V3() });
  U = { uBake: { value: 1 }, uLit: { value: null }, uWay: { value: null }, uShade: { value: null }, uShadeOn: { value: 0 }, uBoxMin: v3(), uBoxMax: v3(), uBoxPos: v3(), uExp: { value: EXPOSURE }, uWhite: { value: new V3(...WHITE.map((c, i) => c * (1 + (PLAN.look?.warmth || 0) * [.08, 0, -.12][i]))) }, uSeed: { value: 0 }, uFlat: { value: new THREE.Color(1.08, .93, .79) }, uOutside: { value: new THREE.Color() }, uOpen: { value: null }, uSky: { value: 0 }, uSkyLight: { value: new THREE.Color(.62, .54, .47) }, uInside: { value: .62 }, uCorner: { value: 0 }, uSize: { value: new V2(1, 1) } };
}
const FILM = `
vec3 film(vec3 c) {   // like camera film: soft highlights, a little extra contrast and colour (AgX curve, fit by B. Wrensch)
  c = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * max(c, 0.);
  c = clamp((log2(max(c, 1e-6)) + 12.47393) / 16.5, 0., 1.); vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232;
  c = pow(max(c, 0.), vec3(FILM_CONTRAST)); float l = dot(c, vec3(.2126, .7152, .0722)); c = l + (c - l) * FILM_COLOUR;
  return clamp(mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * c, 0., 1.);
}
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec4 finish(vec4 c) {   // uExp below zero: leave the light as it is (used when the room takes a picture of itself for reflections)
  if (uExp < 0.) return vec4(min(c.rgb, vec3(30.)), 1.); vec2 q = gl_FragCoord.xy / uSize * 2. - 1.; vec3 e = film(c.rgb * uExp * uWhite * (1. - uCorner * dot(q, q) * .5)); return vec4(e + (grain(gl_FragCoord.xy + uSeed * 7.3) - .5) / 255., c.a); }
`.replace('FILM_CONTRAST', '1.52').replace('FILM_COLOUR', '1.2');
const dressed = new WeakSet(); let usual = null;
// a mirror draws the room once more: as plain light, and without the contact shade, which only fits the other point of view
const plainLight = on => { if (on) { usual = [U.uExp.value, U.uShadeOn.value]; U.uExp.value = -1; U.uShadeOn.value = 0; } else [U.uExp.value, U.uShadeOn.value] = usual; };
function dress(m) {
  if (dressed.has(m)) return m; dressed.add(m);
  const before = m.onBeforeCompile, own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey.bind(m) : null, pile = !!m.userData.pile, crease = !!m.userData.crease, basic = !!(m.isMeshBasicMaterial || m.isShaderMaterial); if (m.isShaderMaterial) m.userData.plain = plainLight;
  m.onBeforeCompile = (s, r) => { if (own) before.call(m, s, r); basic ? patchPlain(s) : patchLit(s, pile, crease); }; m.customProgramCacheKey = () => 'room' + (own ? own() : '') + (pile ? 'pile' : '') + (crease ? 'crease' : ''); m.needsUpdate = true; return m;
}
const swap = (s, a, b) => { if (!s.includes(a)) console.warn('Room: shader piece not found', a); return s.replace(a, b); };
function patchPlain(s) {
  for (const k of ['uExp', 'uWhite', 'uSeed', 'uCorner', 'uSize']) s.uniforms[k] = U[k];
  s.fragmentShader = swap(swap(swap(s.fragmentShader, '#include <common>', '#include <common>\nuniform float uExp, uSeed, uCorner; uniform vec2 uSize; uniform vec3 uWhite;' + FILM), '#include <tonemapping_fragment>', 'gl_FragColor = finish(gl_FragColor);'), '#include <colorspace_fragment>', '');
}
function patchLit(s, pile, crease) {
  Object.assign(s.uniforms, U);
  // "centroid": while moving, edges are smoothed by the graphics chip, which otherwise reads values from just past the edge of a surface (dark specks)
  const steady = k => THREE.ShaderChunk[k].replace('varying vec3 vNormal', 'centroid varying vec3 vNormal');
  s.vertexShader = swap(swap(swap(s.vertexShader, '#include <normal_pars_vertex>', steady('normal_pars_vertex')), '#include <common>', `#include <common>
    attribute vec3 aLM; centroid varying vec3 vLM, vLit, vWay, vAt; centroid varying float vOpen; uniform highp sampler2D uLit, uWay, uOpen; uniform float uBake;`), '#include <fog_vertex>', `#include <fog_vertex>
    vLM = aLM; vAt = (modelMatrix * vec4(transformed, 1.)).xyz; vLit = vec3(0.); vWay = vec3(0.); vOpen = 0.;
    if (uBake > .5 && aLM.z < .5) { ivec2 c = ivec2(aLM.xy + .5); vLit = texelFetch(uLit, c, 0).rgb; vWay = texelFetch(uWay, c, 0).xyz; vOpen = texelFetch(uOpen, c, 0).r; }`);
  let f = swap(swap(s.fragmentShader, '#include <normal_pars_fragment>', steady('normal_pars_fragment')), '#include <common>', `#include <common>
    centroid varying vec3 vLM, vLit, vWay, vAt; centroid varying float vOpen; uniform highp sampler2D uLit, uWay, uOpen, uShade; uniform float uBake, uShadeOn, uExp, uSeed, uSky, uInside, uCorner; uniform vec2 uSize; uniform vec3 uBoxMin, uBoxMax, uBoxPos, uFlat, uOutside, uSkyLight, uWhite;${FILM}
    vec3 boxed(vec3 d) {   // the picture was taken from the middle of the room: bend the ray so walls reflect where they really are
      if (uBake < .5) return d; vec3 a = (uBoxMax - vAt) / d, b = (uBoxMin - vAt) / d, m = max(a, b); return vAt + d * max(min(m.x, min(m.y, m.z)), .05) - uBoxPos; }
    float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + 1.), f.x), f.y); }
    float contact() {   // the shade picture is half size: use the nearest spots that lie at the same depth
      if (uShadeOn < .5) return 1.; float z = -(viewMatrix * vec4(vAt, 1.)).z; vec2 p = gl_FragCoord.xy * .5 - .5; ivec2 b = ivec2(floor(p)), hi = textureSize(uShade, 0) - 1; vec2 f = fract(p); float s = 0., w = 0.;
      for (int i = 0; i < 4; i++) { ivec2 o = ivec2(i & 1, i >> 1); vec2 t = texelFetch(uShade, clamp(b + o, ivec2(0), hi), 0).rg; float k = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y) * max(1e-4, 1. - abs(t.g - z) / (.03 * z)) + 1e-5; s += t.r * k; w += k; } return s / w; }`);
  if (pile) f = swap(f, '#include <map_fragment>', `#include <map_fragment>
    diffuseColor.rgb *= .93 + .10 * cloud(vAt.xz * 1.7) + .07 * cloud(vAt.xz * 5.3 + 7.);   // trodden and vacuumed: never quite even`);
  f = swap(f, '#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', 'reflectVec = boxed(inverseTransformDirection( reflectVec, viewMatrix ));'));
  f = swap(f, '#include <lights_fragment_maps>', `
    if (uBake < .5) {
      #ifdef USE_ENVMAP
        iblIrradiance += getIBLIrradiance(geometryNormal); radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
        #ifdef USE_CLEARCOAT
          clearcoatRadiance += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness);
        #endif
      #endif
    } else {
      vec3 nW = inverseTransformDirection(normal, viewMatrix), gW = inverseTransformDirection(nonPerturbedNormal, viewMatrix), lit = vLit, way = vWay;
      #ifdef DOUBLE_SIDED
        nW *= faceDirection; gW *= faceDirection;
      #endif
      float shade = contact();
      if (vLM.z > 2.5) { lit = uOutside * (.66 + .34 * nW.y); shade = 1.; } else if (vLM.z > 1.5) { lit = uFlat * (.80 + .20 * nW.y); }
      else {
        float open = vOpen; if (vLM.z > .5) { vec2 at = vLM.xy / ${ATLAS}.; lit = texture2D(uLit, at).rgb; way = texture2D(uWay, at).xyz; open = texture2D(uOpen, at).r; }
        float g = dot(gW, way); if (g > 1e-4) lit *= clamp(dot(nW, way) / g, .3, 1.9);   // relief: bumps catch the light from where it really comes
        if (uSky > .5) { vec3 up = normalize(gW + vec3(0., 1.2, 0.)); lit = lit * uInside + uSkyLight * (open * clamp(dot(nW, up) / max(dot(gW, up), .1), .4, 1.7) + .08); }   // no ceiling: light from above comes on top
      }
      vec3 alb = diffuseColor.rgb, soft = max(vec3(shade), ((shade * (2.0404 * alb - .3324) + (-4.7951 * alb + .6417)) * shade + (2.7552 * alb + .6903)) * shade);
      iblIrradiance += lit * PI * soft;
      #ifdef USE_ENVMAP
        float level = dot(lit, vec3(.3, .6, .1)), nv = saturate(dot(geometryNormal, geometryViewDir)), hide = clamp(pow(nv + shade, exp2(-16. * material.roughness - 1.)) - 1. + shade, 0., 1.) * clamp(level * 2.6, .1, 1.);
        radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * hide;
        #ifdef USE_CLEARCOAT
          clearcoatRadiance += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness) * hide;
        #endif
      #endif
    }`);
  if (crease) {   // grooves and folds of our own shapes: shade set by hand, too fine for the light cells
    s.vertexShader = swap(swap(s.vertexShader, 'attribute vec3 aLM;', 'attribute vec3 aLM; attribute float occ; centroid varying float vCrease;'), 'vLM = aLM;', 'vLM = aLM; vCrease = occ;'); f = swap(swap(f, 'varying float vOpen;', 'varying float vOpen, vCrease;'), 'float shade = contact();', 'float shade = contact() * (1. - min(vCrease * 2.2, .9));');
  }
  s.fragmentShader = swap(swap(f, '#include <tonemapping_fragment>', 'gl_FragColor = finish(gl_FragColor);'), '#include <colorspace_fragment>', '');
}

/* ---- contact shade: how closed-in each visible spot is, within a hand's width. Worked out from a half-size picture of depth and direction ---- */
let shade = null;
function makeShade() {
  const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }, H = THREE.HalfFloatType;
  shade = {
    geo: new THREE.WebGLRenderTarget(4, 4, { ...near, type: THREE.FloatType }), a: new THREE.WebGLRenderTarget(4, 4, { ...near, type: H, format: THREE.RGFormat, depthBuffer: false }), b: new THREE.WebGLRenderTarget(4, 4, { ...near, type: H, format: THREE.RGFormat, depthBuffer: false }), w: 0, h: 0,
    mat: new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: HEAD + 'in vec3 position, normal; uniform mat4 modelViewMatrix, projectionMatrix; uniform mat3 normalMatrix; out vec3 n; out float z; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; z = -p.z; gl_Position = projectionMatrix * p; }', fragmentShader: HEAD + 'in vec3 n; in float z; out vec4 o; void main() { o = vec4(normalize(n) * (gl_FrontFacing ? 1. : -1.), z); }' }),
    find: program(FULL, `uniform sampler2D tG; uniform vec4 uCam; uniform vec2 uSize, uOff; uniform float uTurn; out vec4 o;   // uCam: half width and height of the view at 1 m, radius, strength
      vec3 at(vec2 p, float z) { return vec3(((p + .5) / uSize * 2. - 1. + uOff) * uCam.xy, -1.) * z; }
      void main() {
        ivec2 c = ivec2(gl_FragCoord.xy); vec4 g = texelFetch(tG, c, 0); if (g.w <= 0. || g.w > 30.) { o = vec4(1., g.w, 0., 1.); return; }
        vec3 P = at(vec2(c), g.w), n = g.xyz; float R = uCam.z, pr = min(R / g.w / uCam.y * uSize.y * .5, 90.), turn = fract(52.9829189 * fract(dot(vec2(c), vec2(.06711056, .00583715)))) * 6.2832 + uTurn, sum = 0.; P += n * .0015 * g.w;
        if (pr < 1.5) { o = vec4(1., g.w, 0., 1.); return; }
        for (int i = 0; i < 12; i++) { float k = (float(i) + .5) / 12., a = turn + float(i) * 2.399963; ivec2 q = c + ivec2(round(vec2(cos(a), sin(a)) * k * pr)); if (q == c) continue; q = clamp(q, ivec2(0), ivec2(uSize) - 1); float z = texelFetch(tG, q, 0).w; if (z <= 0.) continue; vec3 v = at(vec2(q), z) - P; float d2 = dot(v, v), f = max(0., 1. - d2 / (R * R)); sum += f * max(0., dot(v, n) / sqrt(d2 + 1e-6) - .06); }
        o = vec4(clamp(1. - uCam.w * sum / 12., 0., 1.), g.w, 0., 1.);
      }`, { tG: { value: null }, uCam: { value: new THREE.Vector4() }, uSize: { value: new V2() }, uOff: { value: new V2() }, uTurn: { value: 0 } }),
    blur: program(FULL, `uniform sampler2D tA; out vec4 o; void main() { ivec2 c = ivec2(gl_FragCoord.xy), hi = textureSize(tA, 0) - 1; vec2 m = texelFetch(tA, c, 0).rg; float s = 0., w = 0.;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 t = texelFetch(tA, clamp(c + ivec2(x, y), ivec2(0), hi), 0).rg; float k = max(1e-3, 1. - abs(t.g - m.g) / (.02 * m.g + 1e-3)); s += t.r * k; w += k; } o = vec4(s / w, m.g, 0., 1.); }`, { tA: { value: null } }),
  };
}
function shadeFor(w, h, turn, layers) {   // w, h: size of the picture being made
  const s = shade, hw = Math.ceil(w / 2), hh = Math.ceil(h / 2); if (s.w !== hw || s.h !== hh) { for (const t of [s.geo, s.a, s.b]) t.setSize(hw, hh); s.w = hw; s.h = hh; }
  const old = camera.layers.mask, bg = scene.background; camera.layers.mask = 1 | layers; scene.background = null; scene.overrideMaterial = s.mat; gridLines.visible = false; renderer.setRenderTarget(s.geo); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera); scene.overrideMaterial = null; scene.background = bg; camera.layers.mask = old; gridLines.visible = gridShown();
  const u = s.find.uniforms, e = camera.projectionMatrix.elements; u.tG.value = s.geo.texture; u.uCam.value.set(1 / e[0], 1 / e[5], .16, 1.9); u.uOff.value.set(e[8], e[9]); u.uSize.value.set(hw, hh); u.uTurn.value = turn; fill(s.find, s.a); s.blur.uniforms.tA.value = s.a.texture; fill(s.blur, s.b); U.uShade.value = s.b.texture; U.uShadeOn.value = 1;
}

/* ---- reflections ---- */
let mirrorBox = null, pmrem = null, studio = null;
function studioLight() {   // for the little catalogue pictures: a white room with big soft lamps
  const s = new THREE.Scene(), b = (w, h, d, x, y, z, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c, c), side: THREE.BackSide })); m.position.set(x, y, z); s.add(m); return m; };
  b(20, 14, 20, 0, 3, 0, .62); for (const [w, h, d, x, y, z, c] of [[9, .2, 7, -1, 8.6, 1, 3.6], [.2, 6, 7, -8.5, 3, 3, 2.6], [7, 5, .2, 4, 4, 9, 1.5]]) b(w, h, d, x, y, z, c).material.side = THREE.FrontSide;
  const t = pmrem.fromScene(s, .02).texture; s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); return t;
}
function takeReflections() {   // the room, seen from its middle, in all directions
  if (!mirrorBox) { const t = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false }); t.texture.colorSpace = THREE.SRGBColorSpace; t.isXRRenderTarget = true; mirrorBox = { t, cam: new THREE.CubeCamera(.05, 60, t), map: null }; mirrorBox.cam.layers.mask = 1; }
  const vis = [], show = (o, v) => { vis.push([o, o.visible]); o.visible = v; }; for (const w of walls) { show(w.full, true); show(w.stub, false); } for (const o of insideOnly) show(o, true); show(gridLines, false); const sky = U.uSky.value, corner = U.uCorner.value; U.uSky.value = U.uCorner.value = 0; U.uOutside.value.setRGB(...OUTSIDE); for (const it of items) show(it.root, true);
  const bg = scene.background, on = U.uShadeOn.value; scene.background = new THREE.Color(1.6, 1.7, 1.8); U.uShadeOn.value = 0; U.uExp.value = -1; mirrorBox.cam.position.copy(U.uBoxPos.value); mirrorBox.cam.children.forEach(c => { c.layers.mask = 1; }); mirrorBox.cam.update(renderer, scene);
  mirrorBox.t.texture.colorSpace = THREE.NoColorSpace; const old = mirrorBox.map; mirrorBox.map = pmrem.fromCubemap(mirrorBox.t.texture, old); mirrorBox.t.texture.colorSpace = THREE.SRGBColorSpace; scene.environment = mirrorBox.map.texture;
  U.uExp.value = exposure; U.uSky.value = sky; U.uCorner.value = corner; U.uShadeOn.value = on; scene.background = bg; light.mirrored = true; vis.reverse().forEach(([o, v]) => { o.visible = v; }); renderer.setRenderTarget(null);
}

/* ================= items ================= */
let items = [], uid = 1, selected = null, snapOn = true, gridOn = false, wallMode = 'auto', quiet = false;   // quiet: a picture is being taken (no grid, no outline)
const gridShown = () => gridOn && !quiet;
function spawn(type, x, z, rot = 0, props = {}) {
  const def = TYPES[type]; if (!def) return null;
  const it = { id: uid++, type, x, z, rot, props: { ...structuredClone(def.props || {}), ...props }, root: new THREE.Group(), model: null, solid: null, spin: [] };
  it.root.userData.item = it; scene.add(it.root); rebuild(it); place(it, x, z); items.push(it); return it;
}
function movingParts(model, tick) {   // let it move once and see which parts did
  const was = new Map(), out = []; model.traverse(o => was.set(o, [o.position.clone(), o.quaternion.clone()])); tick(.02, { props: { on: true } });
  for (const [o, [p, q]] of was) if (!o.position.equals(p) || !o.quaternion.equals(q)) { out.push(o); o.position.copy(p); o.quaternion.copy(q); }
  return out.filter(o => !out.some(p => p !== o && under(o, p)));
}
const BLUR = 10;   // a spinning part is drawn in ten steps at once, so it smears like in a photo
function rebuild(it) {
  if (it.model) { dropSolid(it.solid); it.root.remove(it.model); disposeTree(it.model); }
  const model = TYPES[it.type].build(it.props), tick = model.userData.tick, on = tick && it.props.on !== false; it.local = new THREE.Box3().setFromObject(model); it.model = model; it.root.add(model);
  it.solid = addSolid(it.root, model, { moving: on ? movingParts(model, tick) : [] });
  it.spin = it.solid.kids.map(k => {
    const parts = k.see.map(m => { const mat = m.material.clone(); mat.transparent = true; mat.opacity = 1.35 / BLUR; mat.depthWrite = false; const im = new THREE.InstancedMesh(m.geometry, dress(mat), BLUR); im.frustumCulled = false; im.matrixAutoUpdate = false; im.renderOrder = 1; im.layers.set(SPIN); k.root.parent.add(im); m.layers.set(NEVER); return im; });
    return { node: k.root, parts };
  });
  if (it.spin.length) spinItem(it, 1 / 30);
  kit.ready?.then?.(recolour).then(() => wake()); return it;
}
function spinItem(it, dt) {
  const q0 = it.spin.map(s => s.node.quaternion.clone()); it.model.userData.tick(dt, it); const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  it.spin.forEach((s, i) => { for (let k = 0; k < BLUR; k++) { m.compose(s.node.position, q.slerpQuaternions(q0[i], s.node.quaternion, (k + .5) / BLUR), s.node.scale); for (const p of s.parts) p.setMatrixAt(k, m); } for (const p of s.parts) p.instanceMatrix.needsUpdate = true; });
}
const feet = it => { const b = it.local, c = Math.cos(it.rot), s = Math.sin(it.rot); return [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]].map(([x, z]) => [x * c + z * s, -x * s + z * c]); };   // the four corners a piece covers, seen from its own middle
function clampFloor(it, x, z) {   // keep it between the walls: push it out of every wall it sticks through, the shallowest first
  let o = corners(); if (inCloset(x, z)) o = [[shut.u0, shut.v0], [shut.u0, shut.v1], [shut.u1, shut.v1], [shut.u1, shut.v0]].map(([u, v]) => spotOf(shut.w, u, v)); else if (!inShape(o, x, z)) [x, z] = nearest(o, x, z);
  const f = feet(it), sides = o.map((a, i) => frameOf(a, o[(i + 1) % o.length]));
  for (let t = 0; t < 14; t++) {
    let best = null; for (const w of sides) { const q = cutShape(cutShape(f.map(([a, b]) => inFrame(w, x + a, z + b)), p => p[0]), p => w.len - p[0]).map(p => p[1]); if (!q.length || Math.max(...q) < -.001) continue; const deep = -Math.min(...q); if (deep > 5e-4 && (!best || deep < best.deep)) best = { deep, w }; }
    if (!best) break; x += best.w.nx * best.deep; z += best.w.nz * best.deep;
  }
  return { x, z };
}
function snapWall(x, z, it) {
  let best = null; const half = (it.local.max.x - it.local.min.x) / 2;
  walls.forEach((w, i) => {
    if (w.closet || w.len < 2 * half) return;
    let u = (x - w.ax) * w.dx + (z - w.az) * w.dz; if (snapOn) u = Math.round(u / .05) * .05; u = clamp(u, half, w.len - half);
    const px = w.ax + w.dx * u, pz = w.az + w.dz * u, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { d, x: px + w.nx * .003, z: pz + w.nz * .003, rot: Math.atan2(w.nx, w.nz), i };
  });
  return best;
}
function place(it, x, z) {
  if (TYPES[it.type].wall) { const s = snapWall(x, z, it); if (s) { it.x = s.x; it.z = s.z; it.rot = s.rot; it.wall = s.i; } }
  else { if (snapOn) { x = Math.round(x / .05) * .05; z = Math.round(z / .05) * .05; } const c = clampFloor(it, x, z); it.x = c.x; it.z = c.z; }
  it.root.position.set(it.x, 0, it.z); it.root.rotation.y = it.rot; moved(it.solid); wake();
}
function removeItem(it) { dropSolid(it.solid); scene.remove(it.root); disposeTree(it.root); items = items.filter(i => i !== it); if (selected === it) selected = null; wake(); }

/* ================= state / history ================= */
const SIGN = [...JSON.stringify([PLAN.outline, PLAN.height, PLAN.furniture])].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);   // changes when the floor plan or the furniture list in my/room.js does
const serialize = () => ({ plan: SIGN, room: { ...ROOM }, items: items.map(i => ({ type: i.type, x: +i.x.toFixed(3), z: +i.z.toFixed(3), rot: +i.rot.toFixed(4), props: { ...i.props } })) });
function restore(st) {
  [...items].forEach(removeItem); selected = null;
  ROOM = { ...DEFAULT_ROOM, ...(st.room || {}) }; buildRoom();
  const snap = snapOn; snapOn = false; for (const s of st.items || []) spawn(s.type, s.x, s.z, s.rot || 0, s.props || {}); snapOn = snap;   // exactly where they stood
}
const undoStack = [], redoStack = [];
const save = () => ls.set('rl.auto', JSON.stringify(serialize()));
function commit(before) { undoStack.push(JSON.stringify(before)); if (undoStack.length > 80) undoStack.shift(); redoStack.length = 0; save(); changed(); }
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(serialize())); restore(JSON.parse(undoStack.pop())); save(); changed(); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(serialize())); restore(JSON.parse(redoStack.pop())); save(); changed(); }
const fromPlan = st => st.plan === SIGN ? st : { ...st, room: null };   // saved for another floor plan: keep the furniture, take the new sizes
const defaultState = () => ({ room: { ...DEFAULT_ROOM }, items: DEFAULT_ITEMS.map(i => ({ ...i })) });
const load = st => { const b = serialize(); restore(st); commit(b); };

/* ================= selection ================= */
const cm = v => Math.round(v * 100), title = s => s[0].toUpperCase() + s.slice(1);
const byId = id => items.find(i => i.id == id) || null;
function pickItem(it) { if (selected === it) return; selected = it || null; emit('change'); redrawTop(); }
function itemName(it) { const same = items.filter(i => i.type === it.type), n = same.indexOf(it) + 1; return TYPES[it.type].name + (same.length > 1 ? ' ' + n : ''); }
function describe() {
  const it = selected; if (!it) return null;
  const def = TYPES[it.type], b = it.local;
  return {
    id: it.id, type: it.type, name: def.name, size: `${cm(b.max.x - b.min.x)} × ${cm(b.max.z - b.min.z)} × ${cm(b.max.y - b.min.y)} cm`, canRotate: !def.wall,
    controls: (def.controls || []).map(c => {
      const v = it.props[c.k], o = { key: c.k, label: c.label, type: c.type, value: v };
      if (c.type === 'range') Object.assign(o, { text: c.fmt ? c.fmt(v) : String(v), min: c.min, max: c.max, step: c.step });
      if (c.type === 'select') { o.options = c.options.map(x => Array.isArray(x) ? [x[0], x[1]] : [x, title(x)]); o.text = o.options.find(x => x[0] === v)?.[1] ?? String(v); }
      return o;
    }),
  };
}
let sliderBefore = null;
function setControl(key, value, done = true) {
  const it = selected; if (!it) return;
  const c = (TYPES[it.type].controls || []).find(x => x.k === key); if (!c) return;
  sliderBefore ??= serialize();
  if (c.type === 'range') value = clamp(+value, c.min, c.max);
  if (it.props[key] !== value) { it.props[key] = value; rebuild(it); place(it, it.x, it.z); }
  if (done) { const b = sliderBefore; sliderBefore = null; if (JSON.stringify(b) !== JSON.stringify(serialize())) commit(b); }
}
function rotate(deg) { const it = selected; if (!it || TYPES[it.type].wall) return; const b = serialize(), r = it.rot + deg * PI / 180; it.rot = Math.atan2(Math.sin(r), Math.cos(r)); place(it, it.x, it.z); commit(b); }
function duplicate() { const it = selected; if (!it) return; const b = serialize(); selected = spawn(it.type, it.x + .3, it.z + .3, it.rot, structuredClone(it.props)); commit(b); }
function remove(it) { if (!it) return; const b = serialize(); removeItem(it); commit(b); }
function add(type, x, y) {
  if (!TYPES[type]) return null;
  let [px, pz] = heart(), pos = { x: px, z: pz };
  if (x != null && y != null) { setPointer({ clientX: x, clientY: y }); const p = floorPoint(); if (p) pos = p; }
  const b = serialize(), it = spawn(type, pos.x, pos.z, 0); selected = it; commit(b); return it.id;
}
function setSize(key, v) {
  if (!(key in DEFAULT_ROOM) || !(v > 0)) return;
  const b = serialize(); ROOM[key] = clamp(v / 100, key === 'H' ? 2 : 1.5, key === 'H' ? 5 : 12);
  buildRoom(); items.forEach(it => place(it, it.x, it.z)); commit(b);
}
function setCloset(open) { open = !!open; if (doorState.closet === open) return; doorState.closet = open; if (open) say('Closet open. Click any clothes to see your wardrobe'); changed(); }

/* ================= camera ================= */
const VIEWS = [['3d', '3D'], ['3d2', '3D other side'], ['top', 'Top-down'], ['eye', 'At the door'], ['desk', 'At the desk'], ...(PLAN.closet ? [['closet', 'Closet']] : []), ['walk', 'Walk around']].map(([id, label]) => ({ id, label }));
let tween = null, viewId = '3d', lens = 48;
// 'phone' sees as much of the room as a phone does on its 0.5× lens: 105° from side to side (89° up and down on a 4:3 picture)
const fovOf = l => l === 'phone' ? (camera.aspect > 4 / 3 ? 2 * Math.atan(1.307 / camera.aspect) * 180 / PI : 89) : l;
// from outside: as close as possible with the whole room in the picture, whatever the shape of the window
function fitted(dx, dy, dz, l = 34) {
  const back = new V3(dx, dy, dz).normalize(), right = new V3().crossVectors(new V3(0, 1, 0), back).normalize(), up = new V3().crossVectors(back, right), tv = Math.tan(l * PI / 360), th = tv * camera.aspect, pts = [];
  for (const w of walls) { const seen = back.x * w.nx + back.z * w.nz > -.02 || dy > 20; for (const u of [0, w.len]) { const x = w.ax + w.dx * u, z = w.az + w.dz * u; pts.push(new V3(x, 0, z), new V3(x, seen ? w.H || ceilAt(x, z) : .1, z)); } }
  const t = new V3(middle.x, .8, middle.z), px = 2 / (host.clientHeight || 844), low = -1 + 96 * px, high = 1 - 34 * px, mid = (low + high) / 2; let d = 8, v = new V3();   // the page's buttons lie over the bottom of the picture
  for (let k = 0; k < 14; k++) { let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of pts) { v.copy(p).sub(t); const z = d - v.dot(back), x = v.dot(right) / z / th, y = v.dot(up) / z / tv; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } t.addScaledVector(right, (x0 + x1) / 2 * th * d).addScaledVector(up, ((y0 + y1) / 2 - mid) * tv * d); d *= Math.max((x1 - x0) / 1.8, (y1 - y0) / (high - low)); }
  return { pos: t.clone().addScaledVector(back, d), tgt: t, lens: l };
}
function entrance(into) {   // a spot just inside the door; without a door, the corner with the longest view
  const o = PLAN.door, [hx, hz] = heart(); if (o) { const [u0, u1] = opening(o); return spotOf(wallFrame(o.wall), (u0 + u1) / 2, into); }
  const far = p => Math.hypot(p[0] - hx, p[1] - hz), c = corners().sort((a, b) => far(b) - far(a))[0], k = Math.min(.9, (into + .2) / far(c)); return [mix(c[0], hx, k), mix(c[1], hz, k)];
}
function viewPose(name) {
  const [a, b, c] = PLAN.view || [3.2, 4.4, 3.6];   // view: the side you look from in the 3D view (to the right, up, towards you)
  if (name === 'top') return fitted(0, 1000, 1);
  if (name === '3d2') return fitted(-a, b, -c);
  if (name === 'eye') { const [x, z] = entrance(.32), [X, Z] = heart(), l = Math.hypot(X - x, Z - z) || 1; return { pos: new V3(x, 1.62, z), tgt: new V3(x + (X - x) / l * 2, 1.24, z + (Z - z) / l * 2), lens: 'phone' }; }
  if (name === 'closet') { const u = (shut.o0 + shut.o1) / 2, [x, z] = spotOf(shut.w, u, .62), [X, Z] = spotOf(shut.w, u, shut.v1); return { pos: new V3(x, 1.5, z), tgt: new V3(X, 1.08, Z), lens: 'phone' }; }   // right in front of the open doors
  if (name === 'desk') { const d = items.find(i => /desk/i.test(i.type)); if (d) { const fx = Math.sin(d.rot), fz = Math.cos(d.rot), h = Math.min(1.2, d.local.max.y); return { pos: new V3(d.x + fx * 1.6, h + .55, d.z + fz * 1.6), tgt: new V3(d.x - fx * .2, h - .1, d.z - fz * .2) }; } }
  return fitted(a, b, c);
}
function goView(name) {
  if (!VIEWS.some(v => v.id === name)) return;
  viewId = name;
  if (name === 'walk') enterWalk();
  else {
    if (walk) exitWalk(); if (name === 'closet') setCloset(true);
    const p = viewPose(name); lens = p.lens || 48; tween = { from: camera.position.clone(), to: p.pos, tf: orbit.target.clone(), tt: p.tgt, f0: camera.fov, t: 0 };
  }
  emit('view', viewId); wake();
}

/* ================= walk-around (first person) mode ================= */
let walk = null; const walkKeys = new Set();
const locked = () => document.pointerLockElement === canvas;
const tellWalk = () => emit('walk', { active: !!walk, hint: !walk ? '' : locked() ? 'W A S D / arrows to walk · Shift to go faster · mouse to look · click doors to open · Esc to let go of the mouse' : 'Click the room to look around with your mouse · W A S D / arrows to walk · Esc to leave walk mode' });
const inRoom = (x, z) => inShape(corners(), x, z) || inCloset(x, z);
function canStand(x, z) { const r = .18; return [[r, 0], [-r, 0], [0, r], [0, -r], [0, 0]].every(([a, b]) => inRoom(x + a, z + b)); }
function enterWalk() {
  if (walk) return; tween = null; pickItem(null); hideTip();
  const [hx, hz] = heart(); let [x, z] = entrance(.55); if (!canStand(x, z)) [x, z] = [hx, hz]; const dx = hx - x || .001, dz = hz - z;
  walk = { yaw: Math.atan2(-dx, -dz), pitch: -.08 }; orbit.enabled = false; lens = 'phone';
  camera.position.set(x, 1.6, z); camera.fov = fovOf(lens); camera.updateProjectionMatrix(); applyLook();
  canvas.style.cursor = 'crosshair'; tellWalk();
}
function exitWalk() {
  if (!walk) return; walk = null; walkKeys.clear(); if (locked()) document.exitPointerLock();
  const f = new V3(); camera.getWorldDirection(f); orbit.target.copy(camera.position).addScaledVector(f, 1.5); orbit.enabled = true;
  canvas.style.cursor = 'default'; tellWalk();
}
function applyLook() { camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ'); wake(); }
function walkTurn(mx, my) { walk.yaw -= mx * .0025; walk.pitch = clamp(walk.pitch - my * .0025, -1.45, 1.45); applyLook(); }
function walkStep(dt) {
  const k = walkKeys, fw = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0), st = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
  if (!fw && !st) return false;
  const sp = (k.has('shift') ? 2.6 : 1.3) * dt / Math.hypot(fw, st), sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw);
  const mx = (-sy * fw + cy * st) * sp, mz = (-cy * fw - sy * st) * sp, p = camera.position;
  if (canStand(p.x + mx, p.z)) p.x += mx;   // slide along walls instead of stopping dead
  if (canStand(p.x, p.z + mz)) p.z += mz;
  return true;
}

/* ================= pointer ================= */
let drag = null, down = null, tipShown = false;
function hideTip() { if (tipShown) { tipShown = false; emit('tip', null); } }
function setPointer(e) { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); }
const visibleChain = o => { while (o) { if (!o.visible) return false; o = o.parent; } return true; };
function pick() {
  const hits = ray.intersectObjects([...items.map(i => i.root), roomGroup], true);
  for (const h of hits) {
    const o = h.object;
    if (!o.isMesh || !visibleChain(o)) continue;
    if (o.material?.transparent && o.material.opacity < .5) continue;
    let p = o; while (p && !p.userData.item && !p.userData.click) p = p.parent;
    if (p?.userData.item) return { item: p.userData.item };
    if (p?.userData.click) { let w = o; while (w && !w.userData.wid && w !== p) w = w.parent; return { click: p.userData.click, wid: w?.userData.wid || p.userData.wid || null }; }
    return null;
  }
  return null;
}
function floorPoint() { const p = new V3(); return ray.ray.intersectPlane(floorPlane, p) ? p : null; }
function doClick(h) {
  if (h.click === 'closet') setCloset(!doorState.closet);
  else if (h.click === 'entry') { doorState.entry = !doorState.entry; wake(); }
  else if (h.click === 'clothes') emit('clothes', h.wid);
}
function onDown(e) {
  if (e.button !== 0) return;
  if (walk) {
    if (locked()) { ray.setFromCamera(new V2(0, 0), camera); const h = pick(); if (h?.click) doClick(h); }
    else { walk.drag = { x: e.clientX, y: e.clientY }; try { canvas.requestPointerLock()?.catch?.(() => {}); } catch {} }
    return;
  }
  setPointer(e); const h = pick(); down = { x: e.clientX, y: e.clientY, h };
  if (h?.item) {
    const it = h.item; orbit.enabled = false; pickItem(it);
    const p = floorPoint(), wall = TYPES[it.type].wall;
    drag = { it, off: p && !wall ? { x: it.x - p.x, z: it.z - p.z } : { x: 0, z: 0 }, moved: false, before: serialize() };
    try { canvas.setPointerCapture(e.pointerId); } catch {} canvas.style.cursor = 'grabbing'; hideTip();
  }
}
let hoverPending = false;
function onMove(e) {
  if (walk) { if (walk.drag && e.buttons && !locked()) { walkTurn(e.clientX - walk.drag.x, e.clientY - walk.drag.y); walk.drag = { x: e.clientX, y: e.clientY }; } return; }
  if (drag) { setPointer(e); const p = floorPoint(); if (p) { const { it } = drag, x = it.x, z = it.z, r = it.rot; place(it, p.x + drag.off.x, p.z + drag.off.z); if (x !== it.x || z !== it.z || r !== it.rot) drag.moved = true; } return; }
  if (hoverPending || e.buttons) return; hoverPending = true;
  requestAnimationFrame(() => {
    hoverPending = false; if (walk || drag || !active) return; setPointer(e); const h = pick();
    canvas.style.cursor = h?.item ? 'grab' : h?.click ? 'pointer' : 'default';
    let text = '';
    if (h?.click === 'clothes') { const c = h.wid && clothes.find(x => x.id === h.wid); text = c ? `${c.name} · click to view` : 'Click to browse your wardrobe'; }
    else if (h?.click === 'closet') text = doorState.closet ? 'Click to close the closet' : 'Click to open the closet';
    else if (h?.click === 'entry') text = doorState.entry ? 'Click to close the door' : 'Click to open the door';
    if (text) { tipShown = true; emit('tip', { text, x: e.clientX, y: e.clientY }); } else hideTip();
  });
}
function onUp(e) {
  if (walk) { walk.drag = null; return; }
  if (drag) { const d = drag; drag = null; orbit.enabled = true; canvas.style.cursor = 'grab'; try { canvas.releasePointerCapture(e.pointerId); } catch {} if (d.moved && JSON.stringify(d.before) !== JSON.stringify(serialize())) commit(d.before); }
  else if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) { if (down.h?.click) doClick(down.h); else if (!down.h) pickItem(null); }
  down = null;
}
function onKey(e) {
  if (!active || !ready || e.target.closest?.('input,select,textarea,[contenteditable]')) return;
  const k = e.key.toLowerCase();
  if (walk) {
    if (k === 'escape') { if (!locked()) goView('3d'); return; }
    if (['w', 'a', 's', 'd', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); walkKeys.add(k); wake(); }
    return;
  }
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (!selected || e.metaKey || e.ctrlKey) return;
  if (k === 'r') rotate(e.shiftKey ? -90 : 90);
  else if (e.key === '[') rotate(15);
  else if (e.key === ']') rotate(-15);
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); }
  else if (k === 'd') duplicate();
  else if (e.key === 'Escape') pickItem(null);
  else if (e.key.startsWith('Arrow')) {
    e.preventDefault(); const s = e.shiftKey ? .1 : .01, b = serialize(), it = selected, sv = snapOn; snapOn = false;
    const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    place(it, it.x + d[0], it.z + d[1]); snapOn = sv; commit(b);
  }
}

/* ================= drawing =================
   Something moved: draw straight to the screen, light following along. Everything still: finish the light, then add up a few pictures that
   are each shifted by part of a pixel (smooth edges, clean shade) and stop. Only a running fan keeps going, gently, on top of that picture. */
const SHOTS = 16, SEEN = 1 | 1 << GLASSY | 1 << SPIN;
let raf = 0, last = 0, stale = true, still = null, lastSpin = 0;
function wake() { stale = true; next(); }
function next() { if (ready && active && !raf) raf = requestAnimationFrame(frame); }
function redrawTop() { if (!still || still.n < SHOTS) return wake(); if (ready && active) { present(); drawChosen(); } }   // only the outline changed
let wallsKey = '';
function updateWalls() {
  const c = camera.position, inside = inRoom(c.x, c.z); roof = inside && c.y < ceilAt(c.x, c.z) - .02;
  for (const w of walls) { const show = wallMode === 'all' || inside ? true : wallMode === 'low' ? false : ((c.x - w.ax) * w.nx + (c.z - w.az) * w.nz) > 0; w.full.visible = show; w.stub.visible = !show; w.shown = show; }
  const key = roof + walls.map(w => +w.shown).join(''); if (key !== wallsKey) { wallsKey = key; light.on = Math.min(light.on, 3); }   // other walls are in the way now: the light from above changes
  for (const it of items) if (TYPES[it.type].wall) it.root.visible = walls[it.wall]?.shown ?? true;
  for (const o of insideOnly) o.visible = roof; if (closetPart) closetPart.visible = !roof || PLAN.closet.doors === false || doors.some(d => d.key === 'closet' && d.pivot.rotation.y) || inCloset(c.x, c.z); if (ground) ground.visible = !roof; U.uSky.value = roof ? 0 : 1; U.uCorner.value = roof ? .2 : 0; U.uOutside.value.setRGB(...OUTSIDE).multiplyScalar(roof ? 1 : .3); gridLines.visible = gridShown();
}
const paper = () => scene.background = new THREE.Color(background);   // the page colour behind the room
function makeStill() {
  const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, type: THREE.HalfFloatType }, depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType), shot = new THREE.WebGLRenderTarget(4, 4, { ...near, depthTexture: depth });
  shot.isXRRenderTarget = true; shot.texture.colorSpace = THREE.SRGBColorSpace;   // makes three.js use the same shaders as for the screen
  still = {
    n: 0, w: 0, h: 0, shot, sum: new THREE.WebGLRenderTarget(4, 4, { ...near, depthBuffer: false }), mask: new THREE.WebGLRenderTarget(4, 4, { ...near, type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }),
    add: program(FULL, 'uniform sampler2D t; uniform float w; out vec4 o; void main() { o = vec4(texelFetch(t, ivec2(gl_FragCoord.xy), 0).rgb, w); }', { t: { value: shot.texture }, w: { value: 1 } }, { transparent: true }),
    show: program(FULL, 'uniform sampler2D t, d; out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy); o = vec4(texelFetch(t, p, 0).rgb, 1.); gl_FragDepth = texelFetch(d, p, 0).r; }', { t: { value: null }, d: { value: depth } }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }),
    edge: program(FULL, `uniform sampler2D t; uniform float r; out vec4 o; float ring(vec2 p, vec2 s, float d) { float m = 0.; for (int k = 0; k < 16; k++) { float a = float(k) * .3927; m = max(m, texture(t, p + vec2(cos(a), sin(a)) * d / s).r); } return m; }
      void main() {   // a white line with a soft dark edge: it reads on pale walls and on black leather
        vec2 s = vec2(textureSize(t, 0)), p = gl_FragCoord.xy / s; float i = texture(t, p).r, line = ring(p, s, r) * (1. - i), dark = 0.; for (int k = 1; k < 5; k++) dark += ring(p, s, r * (1. + float(k) * .55)) * .25;
        dark *= (1. - i) * (1. - line) * .55; float a = line + dark; if (a < .01) discard; o = vec4(vec3(line / a), a); }`, { t: { value: null }, r: { value: 3 } }, { transparent: true }),
    white: new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, depthTest: false, depthWrite: false, vertexShader: HEAD + 'in vec3 position; uniform mat4 modelViewMatrix, projectionMatrix; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: HEAD + 'out vec4 o; void main() { o = vec4(1.); }' }),
  };
  still.edge.uniforms.t.value = still.mask.texture; still.show.uniforms.t.value = still.sum.texture;
}
const size2 = () => renderer.getDrawingBufferSize(new V2());
function drawNow() {   // straight to the screen
  const { x: w, y: h } = size2(); updateWalls(); U.uSize.value.set(w, h); shadeFor(w, h, 0, 0); renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.clear(); camera.layers.mask = SEEN; paper(); renderer.render(scene, camera); drawChosen(); still.n = 0;
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
function addShot() {
  const s = still, { x: w, y: h } = size2(), i = s.n; if (s.w !== w || s.h !== h) { s.shot.setSize(w, h); s.sum.setSize(w, h); s.w = w; s.h = h; }
  updateWalls(); camera.setViewOffset(w, h, halton(i + 1, 2) - .5, halton(i + 1, 3) - .5, w, h); U.uSeed.value = i; U.uSize.value.set(w, h); shadeFor(w, h, i * 2.4, 0);
  renderer.setRenderTarget(s.shot); renderer.setClearColor(0, 1); renderer.clear(); camera.layers.mask = 1 | 1 << GLASSY; paper().convertLinearToSRGB(); renderer.render(scene, camera); camera.clearViewOffset();
  s.add.uniforms.w.value = 1 / (i + 1); fill(s.add, s.sum); renderer.setRenderTarget(null); s.n++;
}
function present() {   // the finished picture, with the running fan on top
  fill(still.show, null); if (!items.some(i => i.spin.length)) return;
  camera.layers.mask = 1 << SPIN; const bg = scene.background; scene.background = null; renderer.render(scene, camera); scene.background = bg;
}
function drawChosen() {   // a thin line round the selected piece
  if (!selected || quiet || !selected.root.visible) return; const { x: w, y: h } = size2(), m = still.mask; if (m.width !== w || m.height !== h) m.setSize(w, h);
  const all = []; (function go(S) { all.push(...S.see, ...S.kids.flatMap(k => (go(k), []))); })(selected.solid); for (const o of all) o.layers.enable(CHOSEN); for (const p of selected.spin) for (const q of p.parts) q.layers.enable(CHOSEN);
  const bg = scene.background; scene.background = null; camera.layers.mask = 1 << CHOSEN; scene.overrideMaterial = still.white; renderer.setRenderTarget(m); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera); scene.overrideMaterial = null; scene.background = bg;
  for (const o of all) o.layers.disable(CHOSEN); for (const p of selected.spin) for (const q of p.parts) q.layers.disable(CHOSEN); still.edge.uniforms.r.value = 1.9 * renderer.getPixelRatio(); fill(still.edge, null);
}
function frame(now) {
  raf = 0; if (!active) return;
  const dt = clamp((now - last) / 1000, 0, .05) || .016; last = now; let busy = false;
  if (tween) {
    tween.t = Math.min(1, tween.t + dt / .7); const k = tween.t < .5 ? 2 * tween.t * tween.t : 1 - (-2 * tween.t + 2) ** 2 / 2;
    camera.position.lerpVectors(tween.from, tween.to, k); orbit.target.lerpVectors(tween.tf, tween.tt, k); camera.fov = mix(tween.f0, fovOf(lens), k); camera.updateProjectionMatrix();
    if (tween.t >= 1) tween = null; busy = true;
  }
  if (walk) busy = walkStep(dt) || busy; else orbit.update();   // orbit wakes us again by itself while it glides to a stop
  for (const d of doors) { const tgt = doorState[d.key] ? d.open : 0, left = tgt - d.pivot.rotation.y; if (!left) continue; d.pivot.rotation.y = Math.abs(left) < .002 ? tgt : d.pivot.rotation.y + left * Math.min(1, dt * 7); moved(d.pivot.userData.solid); busy = true; }
  const fans = items.filter(i => i.spin.length);
  if (busy || stale) { stale = false; for (const f of fans) spinItem(f, dt); relight(drag ? 2 : 1); drawNow(); next(); }
  else if (!lightDone()) { for (const f of fans) spinItem(f, dt); relight(6); if (light.n >= ROUNDS && !light.mirrored) takeReflections(); drawNow(); next(); }
  else if (still.n < SHOTS) { addShot(); if (still.n === SHOTS) { present(); drawChosen(); lastSpin = now; } next(); }
  else if (fans.length) { if (now - lastSpin > 30) { for (const f of fans) spinItem(f, Math.min(.05, (now - lastSpin) / 1000)); lastSpin = now; present(); drawChosen(); } next(); }
}
function resize() {
  const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; if (!tween) camera.fov = fovOf(lens); camera.updateProjectionMatrix();
  if (ready && active) { drawNow(); wake(); }
}

/* ================= pictures ================= */
let thumbKit = null; const thumbs = {};
function thumb(type) {
  return thumbs[type] ??= start().then(() => new Promise(r => setTimeout(r))).then(async () => {
    const def = TYPES[type]; if (!def) return null;
    const S = 320, model = def.build(structuredClone(def.props || {})); await kit.ready;
    if (!thumbKit) { const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4, type: THREE.HalfFloatType }); rt.isXRRenderTarget = true; rt.texture.colorSpace = THREE.SRGBColorSpace; const sc = new THREE.Scene(); sc.environment = studio; thumbKit = { sc, cam: new THREE.PerspectiveCamera(24, 1, .05, 60), rt }; }
    const { sc, cam, rt } = thumbKit, b = new THREE.Box3().setFromObject(model), s = b.getBoundingSphere(new THREE.Sphere()); model.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(dress); if (o.isLight) o.visible = false; }); sc.add(model);
    cam.position.copy(s.center).add(new V3(.75, .55, 1).normalize().multiplyScalar(s.radius / Math.sin(cam.fov * PI / 360) * .92)); cam.lookAt(s.center); cam.updateMatrixWorld();
    const px = new Uint16Array(S * S * 4), white = U.uWhite.value.clone(), exp = U.uExp.value; U.uWhite.value.set(1, 1, 1); U.uExp.value = EXPOSURE * 1.3; U.uBake.value = 0; U.uShadeOn.value = 0; U.uCorner.value = 0; renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(sc, cam); renderer.readRenderTargetPixels(rt, 0, 0, S, S, px); renderer.setRenderTarget(null); U.uBake.value = 1; U.uWhite.value.copy(white); U.uExp.value = exp;
    sc.remove(model); disposeTree(model); wake();
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), img = g.createImageData(S, S), H = THREE.DataUtils.fromHalfFloat;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = ((S - 1 - y) * S + x) * 4, o = (y * S + x) * 4, a = H(px[i + 3]); for (let k = 0; k < 3; k++) img.data[o + k] = a > 0 ? H(px[i + k]) / a * 255 : 0; img.data[o + 3] = a * 255; }
    g.putImageData(img, 0, 0); return c.toDataURL('image/png');
  });
}
function finishPicture() { if (!lightDone()) { while (relight(12)); if (!light.mirrored) takeReflections(); still.n = 0; } if (stale) still.n = 0; while (still.n < SHOTS) addShot(); present(); }
function picture() {
  return start().then(() => new Promise((ok, no) => {
    quiet = true; still.n = 0; finishPicture(); canvas.toBlob(b => b ? ok(b) : no(new Error('The picture could not be made')), 'image/png'); quiet = false; wake();
  }));
}

/* ================= start ================= */
function start(el, opts = {}) {
  if (opts.background) background = opts.background;
  if (!el) return started || Promise.reject(new Error('The room has not been started yet'));
  return started ??= boot(el);
}
async function boot(el) {
  host = el;
  const [three, controls, rounded, extra] = await Promise.all([import('three'), import('three/addons/controls/OrbitControls.js'), import('three/addons/geometries/RoundedBoxGeometry.js'), import('three/addons/utils/BufferGeometryUtils.js')]);
  THREE = three; ({ Vector3: V3, Vector2: V2 } = THREE); OrbitControls = controls.OrbitControls; RoundedBox = rounded.RoundedBoxGeometry; creased = extra.toCreasedNormals;
  ({ TYPES, kit } = window.RoomFurniture({ THREE, RoundedBoxGeometry: RoundedBox })); rng = kit.rng;

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
  canvas = renderer.domElement; canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none'; host.prepend(canvas);
  scene = new THREE.Scene(); scene.matrixAutoUpdate = false; camera = new THREE.PerspectiveCamera(48, 1, .05, 60);
  ray = new THREE.Raycaster(); ray.layers.set(PICK); ndc = new V2(); floorPlane = new THREE.Plane(new V3(0, 1, 0), 0);
  makeUniforms(); makeMaterials(); makeLight(); makeShade(); makeStill(); U.uLit.value = light.lit.texture[0]; U.uWay.value = light.lit.texture[1]; U.uOpen.value = light.open.texture;
  pmrem = new THREE.PMREMGenerator(renderer); studio = studioLight(); scene.environment = studio;

  let st = defaultState();
  try { const s = JSON.parse(ls.get('rl.auto')); if (Array.isArray(s?.items)) { if (s.plan === SIGN) st = s; else undoStack.push(JSON.stringify(fromPlan(s))); } } catch {}   // my/room.js has changed since: start from that. Undo brings the old layout back
  restore(st);

  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', hideTip); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);
  document.addEventListener('pointerlockchange', () => { if (walk) tellWalk(); });
  document.addEventListener('mousemove', e => { if (walk && active && locked()) walkTurn(e.movementX, e.movementY); });
  addEventListener('keydown', onKey); addEventListener('keyup', e => walkKeys.delete(e.key.toLowerCase())); addEventListener('blur', () => walkKeys.clear());
  // OrbitControls created AFTER our pointerdown listener so we can disable it before it reacts
  orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true; orbit.dampingFactor = .1; orbit.maxPolarAngle = PI / 2 - .02; orbit.minDistance = .3; orbit.maxDistance = 18;
  orbit.addEventListener('start', () => { tween = null; }); orbit.addEventListener('change', wake);
  camera.aspect = (host.clientWidth || 3) / (host.clientHeight || 2); const p = viewPose('3d'); lens = p.lens; camera.position.copy(p.pos); orbit.target.copy(p.tgt); orbit.update();

  resize(); camera.layers.mask = SEEN; await renderer.compileAsync(scene, camera); relight(30); takeReflections();
  ready = true; new ResizeObserver(resize).observe(host); drawNow(); changed();
}

/* ================= the API ================= */
window.Room = {
  start, on,
  resume() { active = true; last = performance.now(); if (ready) { resize(); wake(); } },
  pause() { active = false; walkKeys.clear(); hideTip(); if (raf) { cancelAnimationFrame(raf); raf = 0; } if (ready && locked()) document.exitPointerLock(); },
  setBackground(hex) { background = hex; if (ready) wake(); },
  views: VIEWS, get view() { return viewId; }, goView(id) { if (ready) goView(id); },
  get catalog() { return Object.entries(TYPES).map(([type, d]) => ({ type, name: d.name, group: d.group })); },
  thumb,
  add(type, x, y) { return ready ? add(type, x, y) : null; },
  items: () => items.map(i => ({ id: i.id, type: i.type, name: itemName(i) })),
  select(id) { pickItem(id == null ? null : byId(id)); },
  selected: describe, setControl, rotate, duplicate,
  remove(id) { remove(id == null ? selected : byId(id)); },
  undo, redo, get canUndo() { return undoStack.length > 0; }, get canRedo() { return redoStack.length > 0; },
  slots: () => ['A', 'B', 'C'].map(name => { let savedAt = null; try { const t = JSON.parse(ls.get('rl.slot' + name))?.t; if (t) savedAt = new Date(t); } catch {} return { name, savedAt }; }),
  saveSlot(name) { if (!ready) return; const ok = ls.set('rl.slot' + name, JSON.stringify({ t: Date.now(), state: serialize() })); say(ok ? `Saved as Option ${name}` : 'Could not save: the browser storage is full'); changed(); },
  loadSlot(name) { if (!ready) return; let s = null; try { s = JSON.parse(ls.get('rl.slot' + name)); } catch {} if (!s?.state) return; load(fromPlan(s.state)); say(`Loaded Option ${name}`); },
  resetRoom() { if (ready) load(defaultState()); }, emptyRoom() { if (ready) load({ room: ROOM, items: [] }); },
  settings: () => ({ walls: wallMode, snap: snapOn, grid: gridOn, size: SIZES.map(([key, label]) => ({ key, label, cm: cm(ROOM[key] ?? DEFAULT_ROOM[key]) })) }),
  set(key, value) {
    if (key === 'walls') wallMode = value; else if (key === 'snap') snapOn = !!value;
    else if (key === 'grid') gridOn = !!value;
    else if (key.startsWith('size.')) { if (ready) setSize(key.slice(5), +value); return; }
    changed();
  },
  get hasCloset() { return !!PLAN.closet; }, get closetOpen() { return doorState.closet; }, setCloset,
  setClothes(list) { clothes = Array.isArray(list) ? list : []; if (ready) { buildRoom(); wake(); } },
  picture,
};
})();
