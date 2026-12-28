/* Furniture: the pieces that can stand in the room, plus the kit of shapes and materials they are made with.
   Classic script (the page is opened straight from disk, where local modules do not load).
   Your own pieces go in my/furniture.js:  window.MY_FURNITURE = kit => ({ myDesk: { name: 'My desk', build: props => group, props: {}, controls: [] } })
   A piece stands on y = 0 with its back towards -z; wall pieces hang with their back at z = 0. Everything in metres. */
window.RoomFurniture = ({ THREE, RoundedBoxGeometry }) => {
const PI = Math.PI, V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

/* ================= numbers ================= */
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const cell = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 2147483648 - 1; };
function noise(x, y, z = 0) {   // smooth random bumps, -1..1
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = t => t * t * t * (t * (t * 6 - 15) + 10), a = f(x - X), b = f(y - Y), c = f(z - Z);
  const p = (k, j) => lerp(cell(X, Y + j, Z + k), cell(X + 1, Y + j, Z + k), a);
  return lerp(lerp(p(0, 0), p(0, 1), b), lerp(p(1, 0), p(1, 1), b), c);
}
const fbm = (x, y, z = 0, n = 3) => { let s = 0, a = .5; for (let i = 0; i < n; i++) { s += a * noise(x, y, z); x = x * 2.03 + 7.1; y = y * 2.03 - 3.7; z = z * 2.03 + 1.9; a *= .5; } return s; };

/* ================= simple shapes (also used by the room) ================= */
function mesh(geo, mat, p) { const m = new THREE.Mesh(geo, mat); if (p) p.add(m); return m; }
function box(p, w, h, d, mat, x = 0, y = 0, z = 0) { const m = mesh(new THREE.BoxGeometry(w, h, d), mat, p); m.position.set(x, y + h / 2, z); return m; }
function rbox(p, w, h, d, r, mat, x = 0, y = 0, z = 0) { r = Math.max(.001, Math.min(r, Math.min(w, h, d) / 2 - .001)); const m = mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat, p); m.position.set(x, y + h / 2, z); return m; }
function cyl(p, rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 24, open = false) { const m = mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat, p); m.position.set(x, y + h / 2, z); return m; }
function bar(p, a, b, w, h, mat) { const A = new V3(...a), B = new V3(...b), dir = B.clone().sub(A), len = dir.length(); const m = mesh(new THREE.BoxGeometry(w, h, len), mat, p); m.position.copy(A).addScaledVector(dir, .5); m.quaternion.setFromUnitVectors(new V3(0, 0, 1), dir.normalize()); return m; }
function rod(p, a, b, r, mat) { const A = new V3(...a), B = new V3(...b), dir = B.clone().sub(A), len = dir.length(); const m = mesh(new THREE.CylinderGeometry(r, r, len, 12), mat, p); m.position.copy(A).addScaledVector(dir, .5); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir.normalize()); return m; }
function sphere(p, r, mat, x, y, z, sx = 1, sy = 1, sz = 1, seg = 16) { const m = mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg / 2)), mat, p); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; }
function plane(p, w, h, mat, x, y, z) { const m = mesh(new THREE.PlaneGeometry(w, h), mat, p); m.position.set(x, y, z); return m; }
function roundedRect(w, h, rt, rb) { const s = new THREE.Shape(), x0 = -w / 2, x1 = w / 2; s.moveTo(x0 + rb, 0); s.lineTo(x1 - rb, 0); s.quadraticCurveTo(x1, 0, x1, rb); s.lineTo(x1, h - rt); s.quadraticCurveTo(x1, h, x1 - rt, h); s.lineTo(x0 + rt, h); s.quadraticCurveTo(x0, h, x0, h - rt); s.lineTo(x0, rb); s.quadraticCurveTo(x0, 0, x0 + rb, 0); return s; }
function disposeTree(o) { o.traverse(c => { if (c.geometry) c.geometry.dispose(); }); }

/* ================= better shapes: soft edges, cloth, sweeps. Texture coordinates are in metres ================= */
function geom(pos, uv, idx, nor) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else normals(g); return g; }
function normals(g) {   // smooth shading, also across the join where a shape closes on itself
  const p = g.attributes.position.array, ix = g.index.array, n = p.length / 3, id = new Int32Array(n), seen = new Map(), acc = new Float32Array(p.length), out = new Float32Array(p.length);
  for (let i = 0; i < n; i++) { const k = Math.round(p[i * 3] * 2e4) + ',' + Math.round(p[i * 3 + 1] * 2e4) + ',' + Math.round(p[i * 3 + 2] * 2e4); let q = seen.get(k); if (q === undefined) seen.set(k, q = i); id[i] = q; }
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (let k = 0; k < 3; k++) { const q = id[ix[t + k]] * 3; acc[q] += x; acc[q + 1] += y; acc[q + 2] += z; }
  }
  for (let i = 0; i < n; i++) { const q = id[i] * 3, l = Math.hypot(acc[q], acc[q + 1], acc[q + 2]) || 1; out[i * 3] = acc[q] / l; out[i * 3 + 1] = acc[q + 1] / l; out[i * 3 + 2] = acc[q + 2] / l; }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}
function grid(nu, nv, f, o = {}) {   // a sheet of cloth, a tube, a cushion: f(u, v) gives the point. o.flip turns it inside out, o.uv(u, v, point) places the pattern
  const pos = [], uv = [], idx = [], P = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = f(i / nu, j / nv, i, j); P.push(p); pos.push(p[0], p[1], p[2]); }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), W = nu + 1; let lu = 0, lv = 0;
  const U = [0], V = [0]; if (!o.uv) { for (let i = 0; i < nu; i++) { lu = 0; for (let j = 0; j <= nv; j++) lu += dist(P[j * W + i], P[j * W + i + 1]); U.push(U[i] + lu / (nv + 1)); } for (let j = 0; j < nv; j++) { lv = 0; for (let i = 0; i <= nu; i++) lv += dist(P[j * W + i], P[j * W + W + i]); V.push(V[j] + lv / (nu + 1)); } }
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { if (o.uv) uv.push(...o.uv(i / nu, j / nv, P[j * W + i])); else uv.push(U[i], V[j]); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W; if (o.flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); }
  const g = geom(pos, uv, idx); return o.solid ? outward(g) : g;
}
function ease(g, nu, nv, tol = .0006, turn = .06) {   // cloth from grid(nu, nv): where it lies flat (within tol metres) and the light rolls over it evenly (within turn), 4 or 16 squares become one. Points along such an edge are set right on it, so no gaps open up
  const P = g.attributes.position.array, M = g.attributes.normal.array, X = g.index.array, W = nu + 1, flip = X[1] === W + 1, id = (i, j) => j * W + i, size = new Uint8Array(nu * nv).fill(1), mix = (a, b, t) => a + (b - a) * t, blocks = [];
  for (const s of [2, 4]) for (let j = 0; j + s <= nv; j += s) for (let i = 0; i + s <= nu; i += s) {
    const a = id(i, j) * 3, b = id(i + s, j) * 3, c = id(i + s, j + s) * 3, d = id(i, j + s) * 3; let ok = true;
    for (let y = 0; y < s && ok; y++) for (let x = 0; x < s && ok; x++) if (size[(j + y) * nu + i + x] !== s / 2) ok = false;
    for (let y = 0; y <= s && ok; y++) for (let x = 0; x <= s && ok; x++) { const q = id(i + x, j + y) * 3; let e = 0, h = 0; for (let k = 0; k < 3; k++) { e += (mix(mix(P[a + k], P[b + k], x / s), mix(P[d + k], P[c + k], x / s), y / s) - P[q + k]) ** 2; h += (mix(mix(M[a + k], M[b + k], x / s), mix(M[d + k], M[c + k], x / s), y / s) - M[q + k]) ** 2; } if (e > tol * tol || h > turn * turn) ok = false; }
    if (ok) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) size[(j + y) * nu + i + x] = s;
  }
  for (const s of [4, 2, 1]) for (let j = 0; j + s <= nv; j += s) for (let i = 0; i + s <= nu; i += s) if (size[j * nu + i] === s) {
    const q = [id(i, j), id(i + s, j), id(i + s, j + s), id(i, j + s)]; blocks.push(q);
    for (let e = 0; e < 4 && s > 1; e++) { const a = q[e], b = q[(e + 1) % 4], n = (b - a) / s; for (let t = 1; t < s; t++) for (let k = 0; k < 3; k++) P[(a + n * t) * 3 + k] = mix(P[a * 3 + k], P[b * 3 + k], t / s); }
  }
  const to = new Int32Array(P.length / 3).fill(-1), I = [], from = [], v = q => { if (to[q] < 0) { to[q] = from.length; from.push(q); } return to[q]; };
  for (const [a, b, c, d] of blocks) flip ? I.push(v(a), v(c), v(b), v(a), v(d), v(c)) : I.push(v(a), v(b), v(c), v(a), v(c), v(d));
  for (const n of ['position', 'normal', 'uv']) { const A = g.attributes[n], k = A.itemSize, o = new Float32Array(from.length * k); from.forEach((q, i) => { for (let x = 0; x < k; x++) o[i * k + x] = A.array[q * k + x]; }); g.setAttribute(n, new THREE.BufferAttribute(o, k)); }
  g.setIndex(I); return g;
}
function outward(g) {   // closed shapes: make sure the outside faces out
  const p = g.attributes.position.array, x = g.index.array, c = [0, 0, 0]; for (let i = 0; i < p.length; i++) c[i % 3] += p[i] * 3 / p.length; let v = 0;
  for (let t = 0; t < x.length; t += 3) { const [a, b, d] = [x[t] * 3, x[t + 1] * 3, x[t + 2] * 3], A = [0, 1, 2].map(k => p[a + k] - c[k]), B = [0, 1, 2].map(k => p[b + k] - c[k]), D = [0, 1, 2].map(k => p[d + k] - c[k]); v += A[0] * (B[1] * D[2] - B[2] * D[1]) + A[1] * (B[2] * D[0] - B[0] * D[2]) + A[2] * (B[0] * D[1] - B[1] * D[0]); }
  if (v < 0) { for (let t = 0; t < x.length; t += 3) { const k = x[t + 1]; x[t + 1] = x[t + 2]; x[t + 2] = k; } const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; } return g;
}
function sweep(path, prof, o = {}) {   // pushes an outline along a line: arms, legs, piping. o.scale(t) → [sx, sy], o.up = which way the outline's y points
  const pts = path.map(p => p.isVector3 ? p : new V3(...p)), n = pts.length, m = prof.length, rings = [], up = new V3(...(o.up || [0, 1, 0])), X = new V3(), Y = new V3(), T = new V3(); let prev = null;
  for (let i = 0; i < n; i++) {
    const a = o.closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)], b = o.closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)]; T.copy(b).sub(a).normalize();
    if (o.free && prev) Y.copy(prev).addScaledVector(T, -prev.dot(T)).normalize(); else { Y.copy(up).addScaledVector(T, -up.dot(T)); if (Y.lengthSq() < 1e-6) Y.set(0, 0, 1).addScaledVector(T, -T.z); Y.normalize(); }
    prev = Y.clone(); X.crossVectors(Y, T); const [sx, sy] = o.scale ? o.scale(i / (n - 1)) : [1, 1];
    rings.push(prof.map(q => [pts[i].x + X.x * q[0] * sx + Y.x * q[1] * sy, pts[i].y + X.y * q[0] * sx + Y.y * q[1] * sy, pts[i].z + X.z * q[0] * sx + Y.z * q[1] * sy]));
  }
  if (o.closed) rings.push(rings[0]);
  return loft(rings, o);
}
function loft(rings, o = {}) {   // skin over a row of closed outlines; ends closed unless o.open
  const m = rings[0].length, R = rings.length, g = grid(m, R - 1, (u, v, i, j) => rings[j][i % m], { flip: o.flip });
  if (o.open || o.closed) return o.open && !o.solid ? g : outward(g);
  const caps = [g]; for (const [r, f] of [[rings[0], !o.flip], [rings[R - 1], !!o.flip]]) {
    const c = [0, 1, 2].map(k => r.reduce((s, q) => s + q[k], 0) / m), pos = [...c], uv = [0, 0], idx = []; r.forEach((q, i) => { pos.push(...q); uv.push(Math.hypot(q[0] - c[0], q[2] - c[2]), q[1] - c[1]); const a = i + 1, b = (i + 1) % m + 1; f ? idx.push(0, b, a) : idx.push(0, a, b); });
    caps.push(geom(pos, uv, idx));
  }
  return outward(join(caps));
}
function join(list) {   // several shapes into one
  let nv = 0, ni = 0; for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni); let v = 0, i = 0;
  for (const g of list) { P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3); U.set(g.attributes.uv.array, v * 2); const x = g.index.array; for (let k = 0; k < x.length; k++) I[i + k] = x[k] + v; v += g.attributes.position.count; i += x.length; }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U, 2)); o.setIndex(new THREE.BufferAttribute(I, 1)); return o;
}
function block(p, w, h, d, r, mat, x = 0, y = 0, z = 0) {   // box with softly rounded edges for very few triangles. Stands on y
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4); const H = [w / 2, h / 2, d / 2], pos = [], nor = [], uv = [], idx = [], at = {};
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const t of [-1, 1]) for (const q of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3, P = [0, 0, 0], N = [0, 0, 0]; P[a] = s * H[a]; P[b] = t * (H[b] - r); P[c] = q * (H[c] - r); N[a] = s; const k = [0, 0, 0]; k[a] = s; k[b] = t; k[c] = q; at[a + ':' + k] = pos.length / 3; pos.push(...P); nor.push(...N);
    uv.push(...(a === 0 ? [P[2], P[1]] : a === 1 ? [P[0], -P[2]] : [P[0], P[1]]));
  }
  const V = (a, k) => at[a + ':' + k], quad = (A, B, C, D, n) => { const e = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [p0, p1, p2] = [e(A), e(B), e(C)], u = p1.map((q, i) => q - p0[i]), v = p2.map((q, i) => q - p0[i]), f = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2]; f > 0 ? idx.push(A, B, C, A, C, D) : idx.push(A, C, B, A, D, C); };
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, k = (t, q) => { const o = [0, 0, 0]; o[a] = s; o[b] = t; o[c] = q; return V(a, o); }, n = [0, 0, 0]; n[a] = s; quad(k(-1, -1), k(1, -1), k(1, 1), k(-1, 1), n); }
  for (let e = 0; e < 3; e++) { const a = (e + 1) % 3, b = (e + 2) % 3; for (const s of [-1, 1]) for (const t of [-1, 1]) { const k = q => { const o = [0, 0, 0]; o[e] = q; o[a] = s; o[b] = t; return o; }, n = [0, 0, 0]; n[a] = s; n[b] = t; quad(V(a, k(-1)), V(a, k(1)), V(b, k(1)), V(b, k(-1)), n); } }
  for (const s of [-1, 1]) for (const t of [-1, 1]) for (const q of [-1, 1]) { const k = [s, t, q], [A, B, C] = [0, 1, 2].map(a => V(a, k)); s * t * q > 0 ? idx.push(A, B, C) : idx.push(A, C, B); }
  const m = mesh(geom(pos, uv, idx, nor), mat, p); m.position.set(x, y + h / 2, z); return m;
}
function beam(p, a, b, w, h, r, mat) { const A = new V3(...a), B = new V3(...b), dir = B.clone().sub(A), len = dir.length(), m = block(p, w, h, len, r, mat); m.position.copy(A).addScaledVector(dir, .5); m.up.set(0, 1, 0); m.lookAt(p ? m.position.clone().add(dir) : B); return m; }
function slab(p, w, d, h, corner, r, mat, x = 0, y = 0, z = 0, nx = 1, nz = 1, soft = false) {   // board with rounded corners and eased edges; nx, nz = how finely the top is divided (finer picks up soft shade). soft = the edge is divided just as finely, so it can be bent afterwards without gaps
  const rim = soft && (() => {
    const c = Math.max(corner - r, .0005), Z = d / 2 - r, hi = w / 2 - r - c, zs = []; for (let k = 0; k <= 5; k++) zs.push(-Z + c * (1 - Math.cos(k / 5 * PI / 2))); for (let k = 1; k < nz; k++) zs.push(lerp(-Z + c, Z - c, k / nz)); for (let k = 0; k <= 5; k++) zs.push(Z - c * (1 - Math.sin(k / 5 * PI / 2)));
    const o = [], side = s => zs.map(q => { const t = Math.min(1, Math.max(0, Math.abs(q) - (Z - c)) / c), k = Math.sqrt(1 - t * t); return [s * (hi + c * k), q, s * k, Math.sign(q) * t]; }); o.push(...side(1)); for (let i = nx - 1; i > 0; i--) o.push([lerp(-hi, hi, i / nx), Z, 0, 1]); o.push(...side(-1).reverse()); for (let i = 1; i < nx; i++) o.push([lerp(-hi, hi, i / nx), -Z, 0, -1]); return o;
  })();
  const ring = (e, yy) => { if (rim) return rim.map(q => [q[0] + q[2] * (r - e), yy, q[1] + q[3] * (r - e)]); const o = [], c = Math.max(corner - e, .0005), X = w / 2 - e - c, Z = d / 2 - e - c; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let k = 0; k <= 5; k++) { const a = (a0 + k / 5) * PI / 2; o.push([sx * X + Math.cos(a) * c, yy, sz * Z + Math.sin(a) * c]); } return o; };
  const seg = 3, rings = []; for (let k = 0; k <= seg; k++) { const a = k / seg * PI / 2; rings.push(ring(r * (1 - Math.sin(a)), r * (1 - Math.cos(a)))); } for (let k = 0; k <= seg; k++) { const a = k / seg * PI / 2; rings.push(ring(r * (1 - Math.cos(a)), h - r * (1 - Math.sin(a)))); }
  const side = loft(rings, { open: true, solid: true }), top = (yy, f, nx, nz) => {
    const zs = [], Z = d / 2 - r, c = Math.max(corner - r, .0005); for (let k = 0; k <= 5; k++) zs.push(-Z + c * (1 - Math.cos(k / 5 * PI / 2))); for (let k = 1; k < nz; k++) zs.push(lerp(-Z + c, Z - c, k / nz)); for (let k = 0; k <= 5; k++) zs.push(Z - c * (1 - Math.sin(k / 5 * PI / 2)));
    const half = q => { const t = Math.max(0, Math.abs(q) - (Z - c)); return w / 2 - r - c + Math.sqrt(Math.max(0, c * c - t * t)); };
    return grid(nx + 2, zs.length - 1, (u, v, i, j) => { const q = zs[j], hw = half(q), hi = w / 2 - r - c; return [i === 0 ? -hw : i === nx + 2 ? hw : lerp(-hi, hi, (i - 1) / nx), yy, q]; }, { flip: f });
  };
  for (const g of [side]) { const u = g.attributes.uv.array, q = g.attributes.position.array; for (let i = 0; i < u.length / 2; i++) { u[i * 2] = q[i * 3] + q[i * 3 + 2]; u[i * 2 + 1] = q[i * 3 + 1]; } }
  const T = top(h, true, nx, nz), B = soft ? top(0, false, nx, nz) : top(0, false, 1, 1); for (const g of [T, B]) { const u = g.attributes.uv.array, q = g.attributes.position.array; for (let i = 0; i < u.length / 2; i++) { u[i * 2] = q[i * 3]; u[i * 2 + 1] = -q[i * 3 + 2]; } }
  const m = mesh(join([side, T, B]), mat, p); m.position.set(x, y, z); return m;
}
function lathe(p, prof, mat, x = 0, y = 0, z = 0, seg = 32) {   // turned shapes: bottles, lamps, pots. prof = [[radius, height], ...] from the bottom up
  const g = grid(seg, prof.length - 1, (u, v, i, j) => { const a = u * PI * 2, r = Math.max(prof[j][0], 1e-5); return [Math.sin(a) * r, prof[j][1], Math.cos(a) * r]; }, { solid: true }), m = mesh(g, mat, p); m.position.set(x, y, z); return m;
}
const poly = (pts, r, n = 3, e = 0) => {   // outline with rounded corners, optionally drawn in by e. pts anticlockwise
  const o = [], N = pts.length; for (let i = 0; i < N; i++) {
    const p = pts[i], a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N], R = Array.isArray(r) ? r[i] : r, u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), c = (u[0] * v[0] + u[1] * v[1]) / lu / lv, half = Math.acos(clamp(c, -1, 1)) / 2, bis = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], lb = Math.hypot(...bis) || 1, cx = p[0] + bis[0] / lb * R / Math.sin(half), cy = p[1] + bis[1] / lb * R / Math.sin(half);
    const a0 = Math.atan2(-u[0], u[1]) + 0, s = PI - 2 * half, q = Math.atan2(u[0] / lu * 0 - (cy - (p[1] + u[1] / lu * R / Math.tan(half))), (p[0] + u[0] / lu * R / Math.tan(half)) - cx); for (let k = 0; k <= n; k++) { const t = q + s * k / n; o.push([cx + Math.cos(t) * (R - e), cy + Math.sin(t) * (R - e)]); } }
  return o;
};
function plate(p, pts, d, corner, r, mat, x = 0, y = 0, z = 0, n = 3) {   // any flat outline (x, y), d deep, with eased edges: legs, brackets, covers. Back at z, front at z + d
  const R = [], S = 2; for (let k = 0; k <= S; k++) { const a = k / S * PI / 2; R.push(poly(pts, corner, n, r * (1 - Math.sin(a))).map(q => [q[0], q[1], r * (1 - Math.cos(a))])); } for (let k = 0; k <= S; k++) { const a = k / S * PI / 2; R.push(poly(pts, corner, n, r * (1 - Math.cos(a))).map(q => [q[0], q[1], d - r * (1 - Math.sin(a))])); }
  const g = loft(R), u = g.attributes.uv.array, P = g.attributes.position.array, N = g.attributes.normal.array; for (let i = 0; i < u.length / 2; i++) { const f = Math.abs(N[i * 3 + 2]) > .7; u[i * 2] = P[i * 3] + (f ? 0 : P[i * 3 + 2]); u[i * 2 + 1] = P[i * 3 + 1]; } const m = mesh(g, mat, p); m.position.set(x, y, z); return m;
}
const circle = (r, n = 10, sy = 1) => Array.from({ length: n }, (_, i) => { const a = i / n * PI * 2; return [Math.cos(a) * r, Math.sin(a) * r * sy]; });
const roundRect2 = (w, h, r, n = 3) => { const o = []; for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let k = 0; k <= n; k++) { const a = (a0 + k / n) * PI / 2; o.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]); } return o; };
const curve = (pts, n, closed = false) => { const c = new THREE.CatmullRomCurve3(pts.map(q => new V3(...q)), closed, 'catmullrom', .5); const o = c.getSpacedPoints(n); if (closed) o.pop(); return o; };
function tube(p, pts, r, mat, n = 24, seg = 8) { return mesh(sweep(curve(pts, n), circle(r, seg), { free: true }), mat, p); }
function bend(g, f) { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const q = f(a.getX(i), a.getY(i), a.getZ(i), i); a.setXYZ(i, q[0], q[1], q[2]); } return normals(g); }   // reshape point by point
function label(p, w, h, mat, x, y, z, r, n = 1) { const g = new THREE.PlaneGeometry(w, h, n, n); if (r) { const [x0, y0, x1, y1] = r, u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, lerp(x0, x1, u.getX(i)), lerp(1 - y1, 1 - y0, u.getY(i))); } const m = mesh(g, mat, p); m.position.set(x, y, z); m.userData.noShadow = true; m.userData.thin = true; return m; }   // a cut-out from a picture sheet

/* ================= pictures: from app/textures.js and my/textures.js (window.ROOM_TEX), or drawn here ================= */
const TEX = {}, PICS = window.ROOM_TEX || {}, SRC = {}, waiting = [];
function ctex(key, w, h, draw, repeat = false) {
  if (TEX[key]) return TEX[key];
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return TEX[key] = t;
}
const plain = c => { const k = document.createElement('canvas'); k.width = k.height = 1; const g = k.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return new THREE.Source(k); };
const EMPTY = { n: plain('#8080ff'), c: plain('#d9d5cc') };
function pic(name, size = 0, data = /_[nr]$/.test(name)) {   // size = how many metres one repeat covers; names ending _n are relief maps, _r shine maps
  const key = name + '|' + size; if (TEX[key]) return TEX[key];
  const t = new THREE.Texture(); t.source = data ? EMPTY.n : EMPTY.c; t.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
  if (size) { const [w, h] = Array.isArray(size) ? size : [size, size]; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / w, 1 / h); }
  if (PICS[name]) {
    const s = SRC[name] ??= (() => { const im = new Image(), o = { src: null, users: [] }; o.done = new Promise(r => { im.onload = () => { o.src = new THREE.Source(im); for (const u of o.users) o.give(u); r(); }; im.onerror = r; }); o.give = u => { u.dispose(); u.source = o.src; u.needsUpdate = true; }; im.src = PICS[name]; waiting.push(o.done); return o; })();
    s.src ? s.give(t) : s.users.push(t);
  }
  return TEX[key] = t;
}

/* ================= materials ================= */
/* shade(): two small additions to every material.
   1. "occ": how boxed-in each spot is (worked out by bake below), so corners, seams and undersides go softly dark. Meshes without it are unaffected.
   2. "fine": a second, much finer relief on top of the first (weave on a quilt, grain on creased leather). */
function shade(m, fine, hair) {
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float occ; varying float vOcc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOcc = occ;');
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOcc;' + (fine ? '\nuniform sampler2D fineMap; uniform vec2 fineAt;' : '')).replace('#include <aomap_fragment>', `
      float open = 1.0 - clamp( gl_FrontFacing ? vOcc : vOcc * 0.6, 0.0, 1.0 ); vec3 alb = diffuseColor.rgb;
      vec3 soft = max( vec3( open ), ( ( open * ( 2.0404 * alb - 0.3324 ) + ( -4.7951 * alb + 0.6417 ) ) * open + ( 2.7552 * alb + 0.6903 ) ) * open );
      reflectedLight.indirectDiffuse *= soft; reflectedLight.directDiffuse *= mix( vec3( 1.0 ), soft, 0.4 );
      #if defined( USE_CLEARCOAT )
        clearcoatSpecularIndirect *= open;
      #endif
      #if defined( USE_SHEEN )
        sheenSpecularIndirect *= open;
      #endif
      #if defined( USE_ENVMAP ) && defined( STANDARD )
        reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), open, material.roughness );
      #endif`);
    if (fine) { s.uniforms.fineMap = { value: fine[0] }; s.uniforms.fineAt = { value: new THREE.Vector2(fine[1], fine[2]) }; f = f.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale; mapN.xy += ( texture2D( fineMap, vNormalMapUv * fineAt.x ).xy * 2.0 - 1.0 ) * fineAt.y;')); }
    if (hair) {   // plush: the same surface repeated a few millimetres further out, each layer with more gaps between the hairs
      s.uniforms.hairMap = { value: hair }; s.vertexShader = s.vertexShader.replace('attribute float occ;', 'attribute float occ; attribute float lay; varying float vLay;').replace('vOcc = occ;', 'vOcc = occ; vLay = lay;');
      f = f.replace('varying float vOcc;', 'varying float vOcc; varying float vLay; uniform sampler2D hairMap;').replace('#include <map_fragment>', '#include <map_fragment>\nif ( vLay > 0.0 && texture2D( hairMap, vMapUv * 5.0 ).r < vLay ) discard; diffuseColor.rgb *= mix( 0.84, 1.05, vLay );');
    }
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'occ' + (fine ? '-fine' : '') + (hair ? '-hair' : ''); return m;
}
const C = (hex, r = .7, m = 0, extra = {}) => shade(new THREE.MeshStandardMaterial({ color: hex, roughness: r, metalness: m, ...extra }));
const PH = (hex, r, extra = {}, fine, hair) => shade(new THREE.MeshPhysicalMaterial({ color: hex, roughness: r, ...extra }), fine, hair);   // for cloth sheen and lacquer
const relief = (name, size, k = 1) => ({ normalMap: pic(name, size), normalScale: new THREE.Vector2(k, k) });
const cloth = (hex, o = {}) => PH(o.pic ? o.tint || '#ffffff' : hex, o.rough ?? .94, { ...(o.pic ? { map: pic(...o.pic) } : {}), sheen: o.sheen ?? .5, sheenRoughness: .55, sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), .5), ...relief(o.map || 'weave_n', o.size ?? .05, o.k ?? .6), ...(o.extra || {}) }, o.fine, o.hair);
const see = (hex, r, op, extra = {}) => shade(new THREE.MeshPhysicalMaterial({ color: hex, roughness: r, transparent: true, opacity: op, depthWrite: false, ...extra }));
const glow = (hex, em, k, r = .4) => shade(new THREE.MeshStandardMaterial({ color: hex, roughness: r, emissive: em, emissiveIntensity: k }));

const MAT = {
  white: C('#eeede8', .36, 0, relief('paint_n', .2, .12)), black: C('#1a1a1c', .46, 0, relief('grain_n', .05, .35)), matte: C('#1f1f22', .62, 0, relief('grain_n', .06, .5)), keys: C('#1d1d20', .52, 0, relief('grain_n', .03, .25)),
  leather: C('#141416', .42, 0, relief('leather_n', .16, .55)), chrome: C('#e8e9ec', .07, 1), steel: C('#c3c4c6', .3, 1, relief('brush_n', .12, .5)), alu: C('#c4c6c9', .3, .95), brass: C('#b8954a', .32, .9), lampGlow: glow('#ffb38a', '#ff5a1f', 1.6),
  glass: see('#eef6f5', .03, .22, { side: THREE.DoubleSide, specularIntensity: 1, envMapIntensity: 1.3 }), screen: PH('#05070d', .16, { emissive: '#0c1440', emissiveIntensity: .55 }), sheet: cloth('#f3f2ee'), ceramic: C('#eeeae2', .3), mirror: C('#dfe5e8', .02, 1),
};
const BM = {}; const bookMat = c => BM[c] ??= C(c, .62);
const FM = {}; const fabric = c => FM[c] ??= cloth(c, { size: .1, k: .55, sheen: .28 });
const BOOKS = ['#1f3557', '#e8e4da', '#1b1b1b', '#6b1f2a', '#2f5d73', '#c9c1ad', '#3a4f8a', '#7a7a7a', '#9a2f2f', '#24496b'];
function books(g, x0, x1, y, zb, dmax, r) { let x = x0; while (x < x1 - .02) { const t = .018 + r() * .028, h = .16 + r() * .1, d = Math.min(dmax, .13 + r() * .06); if (x + t > x1) break; box(g, t, h, d, bookMat(BOOKS[Math.floor(r() * BOOKS.length)]), x + t / 2, y, zb + .012 + d / 2); x += t + .003; } }

/* ================= finishing: one mesh per material, plus soft shade in every corner ================= */
/* reflections: metal and glass need something to mirror. When the page has no surroundings of its own they get a small painted view of a room, and hand it back when it does */
let around360 = null;
const roomAround = () => around360 ??= (() => {   // pale walls, a bright window, a darker floor and a few ceiling lights
  const c = document.createElement('canvas'), w = c.width = 512, h = c.height = 256, g = c.getContext('2d'); let q = g.createLinearGradient(0, 0, 0, h);
  [[0, '#a9a49b'], [.28, '#a39c91'], [.3, '#958c80'], [.58, '#7d7468'], [.62, '#544a3f'], [1, '#33302b']].forEach(([t, k]) => q.addColorStop(t, k)); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = '#e9ecee'; g.fillRect(.16 * w, .34 * h, .15 * w, .2 * h); g.fillStyle = '#8b8479'; g.fillRect(.232 * w, .34 * h, .006 * w, .2 * h);
  for (const x of [.15, .4, .65, .9]) { q = g.createRadialGradient(x * w, .13 * h, 1, x * w, .13 * h, 22); q.addColorStop(0, '#ffffff'); q.addColorStop(.35, '#fff6e6'); q.addColorStop(1, 'rgba(255,240,215,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const shiny = m => !!m.isMeshStandardMaterial && (m.metalness > .5 || (m.transparent && m.roughness < .25) || (m.roughness < .4 && !m.map && m.color.r + m.color.g + m.color.b < .06));
function lend(r, scene) { const m = this.material; if (!m.envMap === !scene.environment) m.envMap = scene.environment ? null : roomAround(); }
function bake(g, { reach = .26, floor = .75, cells = 84, amount = 1 } = {}) {
  g.updateMatrixWorld(true); const jobs = new Map(), out = new THREE.Group(), keep = [], solids = [];
  const walk = q => {
    if (q.userData.keep || q.isLight) { keep.push(q); return; }
    if (q.isMesh) {
      let s = q.geometry; if (!s.index) { s = s.clone(); s.setIndex([...Array(s.attributes.position.count).keys()]); }
      const n = s.attributes.position.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), M = q.matrixWorld, R = new THREE.Matrix3().getNormalMatrix(M), v = new V3(), flip = M.determinant() < 0;
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(s.attributes.position, i).applyMatrix4(M); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; v.fromBufferAttribute(s.attributes.normal, i).applyMatrix3(R).normalize(); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z; }
      const I = Uint32Array.from(s.index.array); if (flip) for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
      const job = { P, N, I, L: s.attributes.lay && s.attributes.lay.array, U: s.attributes.uv ? s.attributes.uv.array : new Float32Array(n * 2) }, k = q.material.uuid + (q.userData.noShadow ? '-' : '+') + (q.renderOrder || '');
      if (!jobs.has(k)) jobs.set(k, { mat: q.material, noShadow: q.userData.noShadow, order: q.renderOrder, depth: q.customDepthMaterial, list: [] }); jobs.get(k).list.push(job); if (!q.userData.thin && !q.material.transparent) solids.push(job);
    }
    for (const c of [...q.children]) walk(c);
  };
  walk(g); const look = around(solids, reach, floor, cells);
  for (const J of jobs.values()) {
    let nv = 0, ni = 0; for (const j of J.list) { nv += j.P.length / 3; ni += j.I.length; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), O = new Uint8Array(nv), Y = J.list[0].L ? new Float32Array(nv) : null; let v = 0, i = 0;
    for (const j of J.list) { if (Y && j.L) Y.set(j.L, v); P.set(j.P, v * 3); N.set(j.N, v * 3); U.set(j.U, v * 2); O.set(look(j, amount * (J.mat.userData.occ ?? 1)), v); for (let k = 0; k < j.I.length; k++) I[i + k] = j.I[k] + v; v += j.P.length / 3; i += j.I.length; }
    const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.BufferAttribute(N, 3)); b.setAttribute('uv', new THREE.BufferAttribute(U, 2)); b.setAttribute('occ', new THREE.BufferAttribute(O, 1, true)); if (Y) b.setAttribute('lay', new THREE.BufferAttribute(Y, 1)); b.setIndex(new THREE.BufferAttribute(I, 1));
    const m = mesh(b, J.mat, out); if (shiny(J.mat)) m.onBeforeRender = lend; if (J.noShadow) m.userData.noShadow = true; if (J.order) m.renderOrder = J.order; if (J.depth) m.customDepthMaterial = J.depth;
  }
  for (const k of keep) out.attach(k); return out;
}
const RAYS = (() => { const o = [[0, 0, 1]]; for (const [n, s, t] of [[6, .45, .3], [10, .8, 0]]) for (let i = 0; i < n; i++) { const a = (i + t) / n * PI * 2; o.push([Math.cos(a) * s, Math.sin(a) * s, Math.sqrt(1 - s * s)]); } return o; })();
function around(solids, reach, floor, cells) {   // fills a coarse block model of the piece, then looks around from every point: how much is in the way?
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const j of solids) for (let i = 0; i < j.P.length; i++) { const k = i % 3; if (j.P[i] < lo[k]) lo[k] = j.P[i]; if (j.P[i] > hi[k]) hi[k] = j.P[i]; }
  if (!solids.length) return j => new Uint8Array(j.P.length / 3);
  const s = clamp(Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / cells, .004, .026), D = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / s) + 2), O = lo.map(v => v - s), full = new Uint8Array(D[0] * D[1] * D[2]);
  const at = (x, y, z) => { const a = Math.floor((x - O[0]) / s), b = Math.floor((y - O[1]) / s), c = Math.floor((z - O[2]) / s); return a < 0 || b < 0 || c < 0 || a >= D[0] || b >= D[1] || c >= D[2] ? -1 : a + D[0] * (b + D[1] * c); };
  for (const { P, I } of solids) for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, e = Math.max(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), Math.hypot(P[a] - P[c], P[a + 1] - P[c + 1], P[a + 2] - P[c + 2]), Math.hypot(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2])), n = Math.max(1, Math.ceil(e / (s * .9)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v, k = at(P[a] * w + P[b] * u + P[c] * v, P[a + 1] * w + P[b + 1] * u + P[c + 1] * v, P[a + 2] * w + P[b + 2] * u + P[c + 2] * v); if (k >= 0) full[k] = 1; }
  }
  const steps = Math.max(4, Math.min(16, Math.round(reach / s))), dt = reach / steps;
  return ({ P, N, I }, amount) => {
    const n = P.length / 3, v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], q = Math.abs(nz) < .9, tx0 = q ? -ny : 0, ty0 = q ? nx : -nz, tz0 = q ? 0 : ny, l = Math.hypot(tx0, ty0, tz0) || 1, tx = tx0 / l, ty = ty0 / l, tz = tz0 / l, bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const px = P[i * 3] + nx * s * 1.6, py = P[i * 3 + 1] + ny * s * 1.6, pz = P[i * 3 + 2] + nz * s * 1.6; let sum = 0;
      for (const r of RAYS) { const dx = tx * r[0] + bx * r[1] + nx * r[2], dy = ty * r[0] + by * r[1] + ny * r[2], dz = tz * r[0] + bz * r[1] + nz * r[2]; for (let k = 0; k < steps; k++) { const d = (k + .2) * dt, y = py + dy * d; if (y < -.004) { sum += floor * (1 - d / reach); break; } const c = at(px + dx * d, y, pz + dz * d); if (c >= 0 && full[c]) { sum += 1 - d / reach; break; } } }
      v[i] = sum / RAYS.length;
    }
    if (n > 60) {   // even it out over neighbouring points, joins included
      const id = new Int32Array(n), seen = new Map(); for (let i = 0; i < n; i++) { const k = Math.round(P[i * 3] * 4e3) * 73856093 ^ Math.round(P[i * 3 + 1] * 4e3) * 19349663 ^ Math.round(P[i * 3 + 2] * 4e3) * 83492791, q = seen.get(k); if (q === undefined) seen.set(k, id[i] = i); else id[i] = q; }
      const c = new Float32Array(n); for (let i = 0; i < n; i++) { v[id[i]] = Math.min(v[id[i]], v[i]); } for (let i = 0; i < n; i++) v[i] = v[id[i]];
      for (let pass = 0; pass < 3; pass++) { const a = new Float32Array(n); c.fill(0); for (let t = 0; t < I.length; t += 3) { const p = id[I[t]], q = id[I[t + 1]], r = id[I[t + 2]], m = (v[p] + v[q] + v[r]) / 3; a[p] += m; a[q] += m; a[r] += m; c[p]++; c[q]++; c[r]++; } for (let i = 0; i < n; i++) if (id[i] === i && c[i]) v[i] = v[i] * .3 + a[i] / c[i] * .7; for (let i = 0; i < n; i++) v[i] = v[id[i]]; }
    }
    const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = clamp(v[i] * 1.15 * amount, 0, .96) * 255; return o;
  };
}
const MADE = {};   // the same piece is only worked out once
function once(key, make) { const a = MADE[key] ??= make(), b = a.clone(), from = []; a.traverse(q => from.push(q)); let i = 0; b.traverse(q => { const s = from[i++]; if (s.customDepthMaterial) q.customDepthMaterial = s.customDepthMaterial; if (s.onBeforeRender === lend) q.onBeforeRender = lend; }); return b; }

/* ================= cloth shapes worked out beforehand (tools/textures/shapes.py): how a duvet hangs, how a cushion fills out ================= */
const SHAPES = {};
function drape(name) {   // → { list: [{nu, nv, at(i, j), on(u, v)}], ...what was saved with it }, or null when the pictures file is missing
  if (name in SHAPES) return SHAPES[name]; const o = PICS[name]; if (!o || !o.d) return SHAPES[name] = null;
  const s = atob(o.d), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); const q = new Int16Array(b.buffer), P = new Float32Array(q.length); for (let i = 0; i < q.length; i++) P[i] = lerp(o.lo[i % 3], o.hi[i % 3], (q[i] + 32768) / 65535); let from = 0;
  const list = o.n.map(([nu, nv]) => { const base = from; from += (nu + 1) * (nv + 1); return sheet(nu, nv, (i, j, k) => P[(base + j * (nu + 1) + i) * 3 + k]); });
  return SHAPES[name] = { ...o, d: 0, list };
}
function sheet(nu, nv, get) {   // a grid of points that can also be read smoothly in between
  const cub = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  return { nu, nv, at: (i, j) => [get(i, j, 0), get(i, j, 1), get(i, j, 2)], on: (u, v) => {
    u = clamp(u, 0, 1) * nu; v = clamp(v, 0, 1) * nv; const i = Math.min(nu - 1, Math.floor(u)), j = Math.min(nv - 1, Math.floor(v)), a = u - i, b = v - j, I = q => clamp(q, 0, nu), J = q => clamp(q, 0, nv);
    return [0, 1, 2].map(k => { const r = d => cub(get(I(i - 1), J(j + d), k), get(i, J(j + d), k), get(I(i + 1), J(j + d), k), get(I(i + 2), J(j + d), k), a); return cub(r(-1), r(0), r(1), r(2), b); });
  } };
}
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(q => q / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => a.map((q, i) => q - b[i]), add = (a, b, k = 1) => a.map((q, i) => q + b[i] * k);

/* ================= wooden pieces ================= */
const FINISH = { oak: '#b9895a', white: '#f1efea', black: '#222225', walnut: '#6e4a30' };
const COLORS = { sage: '#8a9a7b', rust: '#b5603d', cream: '#e7dfcf', charcoal: '#3b3d42', navy: '#2c3a5c', mustard: '#c9a13b' };
const WOODS = {};
const wood = f => WOODS[f] ??= f === 'white' ? PH('#efede8', .4, { ...relief('paint_n', .16, .16), clearcoat: .2, clearcoatRoughness: .35 }) : f === 'black' ? PH('#1c1c1e', .46, { ...relief('paint_n', .12, .22), clearcoat: .15, clearcoatRoughness: .4 }) : PH(f === 'walnut' ? '#928d89' : '#ffffff', .52, { map: pic('oak_c', [.9, .45]), ...relief('oak_n', [.9, .45], .55), clearcoat: .16, clearcoatRoughness: .42 });
let cutAt = 0;
function grainy(m, dir = 'x') {   // lays the grain along one direction; every board is cut from a different spot of the veneer
  const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, U = m.geometry.attributes.uv, D = 'xyz'.indexOf(dir), a = (cutAt = (cutAt + .381) % 1) * .9, b = (cutAt * 7.31 % 1) * .45, g = [0, 0, 0], n = [0, 0, 0];
  for (let i = 0; i < P.count; i++) { g[0] = P.getX(i); g[1] = P.getY(i); g[2] = P.getZ(i); n[0] = Math.abs(N.getX(i)); n[1] = Math.abs(N.getY(i)); n[2] = Math.abs(N.getZ(i)); const f = n[0] > n[1] && n[0] > n[2] ? 0 : n[1] > n[2] ? 1 : 2; if (f === D) U.setXY(i, a + g[(D + 1) % 3] * .2, b + g[(D + 2) % 3]); else U.setXY(i, a + g[D], b + g[3 - f - D]); } return m;
}
const board = (p, w, h, d, mat, x, y, z, dir = 'x', r = .0018) => grainy(block(p, w, h, d, r, mat, x, y, z), dir);
function turned(p, a, b, r0, r1, mat, n = 14) { const A = new V3(...a), B = new V3(...b); return grainy(mesh(sweep([a, A.clone().lerp(B, .02).toArray(), A.clone().lerp(B, .5).toArray(), A.clone().lerp(B, .98).toArray(), b], circle(1, n), { scale: t => { const k = (t < .01 || t > .99 ? .86 : 1) * lerp(r0, r1, t); return [k, k]; }, free: true }), mat, p), 'y'); }   // round leg or peg from a to b
const knob = (p, x, y, z, mat, k = 1) => { const q = new THREE.Group(); q.position.set(x, y, z); q.rotation.x = PI / 2; q.scale.setScalar(k); p.add(q); lathe(q, [[.0055, 0], [.005, .004], [.0045, .009], [.0075, .013], [.0118, .0165], [.0125, .0195], [.011, .0225], [.005, .0238], [0, .024]], mat, 0, 0, 0, 20); };
const pull = (p, x, y, z, w, mat) => { for (const s of [-1, 1]) block(p, .008, .008, .02, .002, mat, x + s * (w / 2 - .008), y - .004, z + .009); block(p, w, .009, .008, .003, mat, x, y - .0045, z + .022); };
/* books with a printed spine, page block and slightly rounded back */
const NAMES = ['Atlas', 'Tides', 'Design', 'Letters', 'Gardens', 'North', 'Notes', 'Bread', 'Oceans', 'Maps', 'Form', 'Rivers', 'Light', 'Stories', 'Sleep', 'Walks'], INKS = ['#7c2f2b', '#e6dcc6', '#233b57', '#d9a441', '#2f4a3c', '#eceae4', '#1d1d20', '#a7492c', '#5f7f93', '#dcd3bf', '#3a3a3f', '#c9b48e', '#efe9dc', '#54342a', '#8a9a7b', '#26304a'];
const spineTex = () => ctex('plainspines', 1024, 512, (g, w, h) => NAMES.forEach((t, i) => { const x = i * 64, c = INKS[i], lum = parseInt(c.slice(1, 3), 16) * .3 + parseInt(c.slice(3, 5), 16) * .59 + parseInt(c.slice(5, 7), 16) * .11, ink = lum > 140 ? '#2a2826' : '#efe6d2'; g.fillStyle = c; g.fillRect(x, 0, 64, h); let q = g.createLinearGradient(x, 0, x + 64, 0); q.addColorStop(0, 'rgba(0,0,0,.22)'); q.addColorStop(.18, 'rgba(255,255,255,.05)'); q.addColorStop(.82, 'rgba(255,255,255,.03)'); q.addColorStop(1, 'rgba(0,0,0,.22)'); g.fillStyle = q; g.fillRect(x, 0, 64, h); g.save(); g.translate(x + 32, h * .42); g.rotate(PI / 2); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = (i % 3 ? 'bold 34px Georgia, serif' : '600 32px Helvetica, Arial'); g.fillText(i % 2 ? t.toUpperCase() : t, 0, 0, 260); g.restore(); g.fillStyle = ink; g.globalAlpha = .7; if (i % 3 === 0) { g.fillRect(x + 8, 40, 48, 3); g.fillRect(x + 8, 48, 48, 2); g.fillRect(x + 8, h - 62, 48, 3); } g.fillRect(x + 22, h - 44, 20, 14); g.globalAlpha = 1; }));
function bookRow(p, x0, x1, y, zb, dmax, r, hmax = .26) {
  const S = MAT.spines ??= PH('#ffffff', .55, { map: spineTex(), clearcoat: .15, clearcoatRoughness: .4 }), page = MAT.pagePlain ??= C('#e9e0ca', .9); let x = x0, k = Math.floor(r() * 16);
  while (x < x1 - .02) {
    const t = .016 + r() * .026, h = Math.min(hmax, .165 + r() * .085), d = Math.min(dmax, .125 + r() * .055); if (x + t > x1) break; k = (k + 5 + Math.floor(r() * 3)) % 16; const q = new THREE.Group(), last = x + t + .024 > x1; q.position.set(x + t / 2, y, zb + d / 2); if (last) { q.rotation.z = .09; q.position.x += .012; } p.add(q);
    const uv = m => { const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, U = m.geometry.attributes.uv; for (let i = 0; i < P.count; i++) { const f = N.getZ(i) > .5; U.setXY(i, (k + (f ? clamp(P.getX(i) / t + .5, .02, .98) : .5)) / 16, f ? clamp(P.getY(i) / h + .5, .01, .99) : .05); } return m; };
    const c = .0016; for (const s of [-1, 1]) uv(block(q, c, h, d, .0005, S, s * (t / 2 - c / 2), 0, 0)); uv(mesh(grid(5, 1, (u, v) => { const a = (u - .5) * 2; return [a * t / 2, (v - .5) * h, d / 2 + .0028 * (1 - a * a)]; }), S, q)).position.y = h / 2; block(q, t - c * 2, h - .006, d - .004, .0004, page, 0, .003, -.001); x += t + .0012;
  }
}
/* ---- pieces ---- */
function buildNightstand(p) { return once('night' + p.finish, () => {
  const g = new THREE.Group(), W = wood(p.finish), K = p.finish === 'black' ? MAT.brass : MAT.steel, dark = MAT.gap ??= C('#1b1714', .95); for (const sx of [-1, 1]) for (const sz of [-1, 1]) turned(g, [sx * .186, .155, sz * .148], [sx * .205, 0, sz * .168], .0165, .0105, W);
  board(g, .45, .02, .38, W, 0, .53, 0); board(g, .446, .018, .374, W, 0, .15, 0); for (const s of [-1, 1]) board(g, .018, .362, .374, W, s * .214, .168, 0, 'y'); block(g, .41, .362, .01, .001, W, 0, .168, -.18); block(g, .41, .36, .33, .001, dark, 0, .169, -.005);
  board(g, .405, .158, .016, W, 0, .3685, .178); board(g, .405, .19, .016, W, 0, .1735, .178); knob(g, 0, .4475, .186, K); knob(g, 0, .2685, .186, K); return bake(g, { reach: .1, cells: 80 });
}); }
function buildDresser(p) { return once('dresser' + p.finish, () => {
  const g = new THREE.Group(), W = wood(p.finish), K = p.finish === 'black' ? MAT.brass : MAT.pullBlack ??= C('#1a1a1b', .42, .3), dark = MAT.gap ??= C('#1b1714', .95); for (const sx of [-1, 1]) for (const sz of [-1, 1]) turned(g, [sx * .35, .085, sz * .175], [sx * .365, 0, sz * .19], .02, .0145, W);
  board(g, .8, .022, .45, W, 0, .838, 0); board(g, .796, .02, .444, W, 0, .08, 0); for (const s of [-1, 1]) board(g, .02, .738, .444, W, s * .388, .1, 0, 'y'); block(g, .756, .738, .008, .001, W, 0, .1, -.216); block(g, .756, .736, .39, .001, dark, 0, .101, -.005);
  for (let i = 0; i < 4; i++) { const y = .1035 + i * .1845; board(g, .75, .1805, .018, W, 0, y, .213); for (const s of [-1, 1]) pull(g, s * .2, y + .105, .222, .112, K); } return bake(g, { reach: .12, cells: 90 });
}); }
function clothBox(p, x, y, z, w, h, d, c) {   // soft storage box: stitched top edge, ring to pull it by
  const F = fabric(c), T = MAT.tape ??= C('#5b4a3a', .7, 0, relief('leather_n', .1, .5)); const m = block(p, w, h, d, .012, F, x, y, z); void m; const o = roundRect2(w + .0016, d + .0016, .013, 3); mesh(sweep(o.map(q => [x + q[0], y + h - .016, z + q[1]]), circle(.0014, 5), { closed: true }), F, p); mesh(sweep(o.map(q => [x + q[0], y + h - .002, z + q[1]]), circle(.0028, 6), { closed: true }), F, p);
  const q = new THREE.Group(); q.position.set(x, y + h * .6, z + d / 2); p.add(q); block(q, .026, .034, .0018, .0006, T, 0, .001, .0006); const r = []; for (let i = 0; i < 20; i++) { const a = i / 20 * PI * 2; r.push([Math.sin(a) * .017, Math.cos(a) * .017 - .012, .0042]); } mesh(sweep(r, circle(.0021, 6), { closed: true, up: [0, 0, 1] }), MAT.steel, q);
}
function buildCubeShelf(p) { return once('cubes' + p.layout + p.finish, () => {
  const g = new THREE.Group(), wide = p.layout === 'wide', cols = wide ? 4 : 2, rows = wide ? 2 : 4, c = .335, t = .038, W = wood(p.finish), d = .39, w = cols * c + (cols + 1) * t, h = rows * c + (rows + 1) * t, thin = .016, C0 = (w - 2 * t - (cols - 1) * thin) / cols, R0 = (h - 2 * t - (rows - 1) * thin) / rows;
  for (const s of [-1, 1]) board(g, t, h - 2 * t, d, W, s * (w / 2 - t / 2), t, 0, 'y'); for (const y of [0, h - t]) board(g, w, t, d, W, 0, y, 0); for (let j = 1; j < rows; j++) board(g, w - 2 * t, thin, d - .006, W, 0, t + j * R0 + (j - 1) * thin, -.002, 'x', .0008); for (let i = 1; i < cols; i++) for (let j = 0; j < rows; j++) board(g, thin, R0, d - .008, W, -w / 2 + t + i * C0 + (i - .5) * thin, t + j * (R0 + thin), -.003, 'y', .0006);
  const r = rng(2); for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = -w / 2 + t + C0 / 2 + i * (C0 + thin), y = t + j * (R0 + thin), k = r(); if (k < .35) clothBox(g, x, y + .001, .004, C0 - .012, R0 - .03, d - .03, r() > .5 ? '#8f8e8c' : '#ddd5c4'); else if (k < .7) bookRow(g, x - C0 / 2 + .004, x + C0 / 2 - (r() > .5 ? .09 : .02), y, -d / 2 + .13, .2, r, R0 - .03); }
  return bake(g, { reach: .2, cells: 90 });
}); }
function buildWallShelf(p) {
  const g = new THREE.Group(); const s = once('wallshelf', () => { const q = new THREE.Group(); board(q, .8, .03, .22, wood('white'), 0, 0, .11, 'x', .0025); bookRow(q, -.36, -.03, .03, .012, .19, rng(8), .24); const v = plantPot(9, .7); v.position.set(.25, .03, .11); q.add(v); return bake(q, { reach: .1, cells: 90 }); }); s.position.y = p.elev; g.add(s); return g;
}
let mirroring = false;
function looking(w, h) {   // glass that really mirrors: the room is drawn once more as seen from behind the glass, only while the glass is in view
  const V = () => new V3(), P = V(), N = V(), E = V(), d = V(), look = V(), R = new THREE.Matrix4(), T = new THREE.Matrix4(), plane = new THREE.Plane(), cut = new THREE.Vector4(), q = new THREE.Vector4(), size = new THREE.Vector2(), cam = new THREE.PerspectiveCamera(), rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 2 });
  const m = new THREE.ShaderMaterial({ uniforms: { seen: { value: rt.texture }, T: { value: T } }, vertexShader: 'uniform mat4 T; varying vec4 q; void main() { q = T * vec4(position, 1.); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: '#include <common>\nuniform sampler2D seen; varying vec4 q; void main() { vec4 c = texture2DProj(seen, q); gl_FragColor = vec4(mix(vec3(.42, .46, .48), c.rgb * vec3(.91, .935, .925), c.a), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.userData.noShadow = true; o.geometry.addEventListener('dispose', () => rt.dispose());
  o.onBeforeRender = (r, scene, view) => {
    if (mirroring || scene.overrideMaterial || !view.isPerspectiveCamera) return;
    P.setFromMatrixPosition(o.matrixWorld); E.setFromMatrixPosition(view.matrixWorld); N.set(0, 0, 1).applyMatrix4(R.extractRotation(o.matrixWorld)); d.subVectors(P, E); if (d.dot(N) > 0) return;   // looking at its back
    R.extractRotation(view.matrixWorld); look.set(0, 0, -1).applyMatrix4(R).add(E); cam.position.copy(d).reflect(N).negate().add(P); cam.up.set(0, 1, 0).applyMatrix4(R).reflect(N); cam.lookAt(look.subVectors(P, look).reflect(N).negate().add(P)); cam.far = view.far; cam.updateMatrixWorld(); cam.projectionMatrix.copy(view.projectionMatrix);
    T.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse).multiply(o.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(N, P).applyMatrix4(cam.matrixWorldInverse); cut.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const e = cam.projectionMatrix.elements;   // leave out whatever stands behind the glass
    q.set((Math.sign(cut.x) + e[8]) / e[0], (Math.sign(cut.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cut.multiplyScalar(2 / cut.dot(q)); e[2] = cut.x; e[6] = cut.y; e[10] = cut.z + 1; e[14] = cut.w;
    const old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate; if (old) size.set(old.width, old.height); else r.getDrawingBufferSize(size); size.multiplyScalar(Math.min(1, 1280 / Math.max(size.x, size.y))).round(); if (rt.width !== size.x || rt.height !== size.y) rt.setSize(size.x, size.y);
    mirroring = true; o.visible = false; r.shadowMap.autoUpdate = false; m.userData.plain?.(true); try { r.setRenderTarget(rt); if (!r.autoClear) r.clear(); r.render(scene, cam); } finally { r.setRenderTarget(old); r.shadowMap.autoUpdate = auto; o.visible = true; mirroring = false; m.userData.plain?.(false); }
  };
  return o;
}
function buildMirror(p) {
  const g = new THREE.Group(); const s = once('mirror', () => { const q = new THREE.Group(), K = MAT.frameBlack ??= PH('#161617', .38, { ...relief('grain_n', .05, .15), clearcoat: .3, clearcoatRoughness: .3 }), w = .44, h = 1.5, f = .014; for (const s of [-1, 1]) { block(q, f, h, .026, .0022, K, s * (w / 2 - f / 2), -h / 2, .013); block(q, w - 2 * f + .001, f, .026, .0022, K, 0, s * (h / 2 - f / 2) - f / 2, .013); } block(q, w - .02, h - .02, .004, .0005, MAT.gap ??= C('#1b1714', .95), 0, -h / 2 + .01, .004); return bake(q, { reach: .03, cells: 90, floor: null }); }); const G = looking(.44 - .027, 1.5 - .027); G.position.z = .0185; s.add(G); s.position.y = p.elev; g.add(s); return g;
}
const boardTex = () => ctex('board2', 1024, 676, (g, w, h) => {   // a week plan in marker pen
  g.fillStyle = '#fbfbfa'; g.fillRect(0, 0, w, h); const r = rng(33); g.globalAlpha = .05; for (let i = 0; i < 14; i++) { g.fillStyle = ['#7a86a8', '#8a8f94', '#a88'][i % 3]; g.save(); g.translate(r() * w, r() * h); g.rotate((r() - .5) * .8); g.fillRect(-120, -16, 240, 32); g.restore(); } g.globalAlpha = 1; g.lineCap = g.lineJoin = 'round';
  const pen = (c, t = 5) => { g.strokeStyle = g.fillStyle = c; g.lineWidth = t; }, line = (...q) => { g.beginPath(); q.forEach(([x, y], i) => { const X = x + (r() - .5) * 3, Y = y + (r() - .5) * 3; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.stroke(); }, say = (t, x, y, s, a = 0) => { g.save(); g.translate(x, y); g.rotate(a + (r() - .5) * .014); g.font = `${s}px "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive`; g.fillText(t, 0, 0); g.restore(); };
  pen('#1f3f8f'); say('This week', 60, 92, 62); line([58, 110], [180, 114], [330, 108]); pen('#26272b', 4); ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].forEach((d, i) => { const y = 178 + i * 84; say(d, 64, y, 40); line([176, y - 34], [204, y - 34], [204, y - 6], [176, y - 6], [176, y - 35]); if (i < 2) { pen('#2c8a4b', 6); line([180, y - 22], [190, y - 9], [212, y - 42]); pen('#26272b', 4); } let x = 232; for (let k = 0; k < 3 + i % 2; k++) { const l = 46 + r() * 70, q = []; for (let s = 0; s <= l; s += 9) q.push([x + s, y - 16 + Math.sin(s * .5 + k) * 7 + (r() - .5) * 5]); line(...q); x += l + 22; } });
  pen('#c23a32'); say('Ideas', 660, 92, 54); line([656, 108], [800, 106]); pen('#1f3f8f', 5); line([700, 190], [880, 184], [886, 300], [704, 306], [699, 190]); line([886, 240], [930, 236]); line([916, 224], [932, 236], [918, 250]); pen('#26272b', 4); for (let i = 0; i < 4; i++) { const q = [], y = 380 + i * 58; g.beginPath(); g.arc(676, y - 8, 5, 0, 7); g.fill(); for (let s = 0; s < 190 + r() * 70; s += 10) q.push([700 + s, y - 8 + Math.sin(s * .42 + i) * 7]); line(...q); }
});
function buildWhiteboard(p) {
  const g = new THREE.Group(); const s = once('whiteboard', () => { const q = new THREE.Group(), A = MAT.alu, w = .92, h = .62, f = .02; for (const s of [-1, 1]) { block(q, f, h - 2 * f, .02, .003, A, s * (w / 2 - f / 2), -h / 2 + f, .01); block(q, w - 2 * f, f, .02, .003, A, 0, s * (h / 2 - f / 2) - f / 2, .01); for (const u of [-1, 1]) block(q, f + .004, f + .004, .0225, .005, MAT.capGrey ??= C('#8d9094', .5), s * (w / 2 - f / 2), u * (h / 2 - f / 2) - f / 2 - .002, .0112); }
    label(q, w - 2 * f, h - 2 * f, MAT.whiteFace ??= PH('#ffffff', .24, { map: boardTex(), clearcoat: .7, clearcoatRoughness: .1 }), 0, 0, .0145, null, 6); block(q, w - .03, h - .03, .012, .001, A, 0, -h / 2 + .015, .007); block(q, .5, .003, .048, .001, A, 0, -h / 2 - .02, .026); block(q, .5, .012, .003, .001, A, 0, -h / 2 - .02, .0485); block(q, .5, .022, .003, .001, A, 0, -h / 2 - .02, .0035);
    ['#1f3f8f', '#c23a32', '#222326'].forEach((c, i) => { const m = new THREE.Group(); m.position.set(-.19 + i * .1 + i * i * .012, -h / 2 - .0085, .018 + (i % 2) * .015); m.rotation.set(0, (i - 1) * .09, PI / 2); q.add(m); lathe(m, [[.003, -.056], [.0072, -.054], [.0078, -.05], [.0078, .022]], MAT.white, 0, 0, 0, 14); lathe(m, [[.0083, .02], [.0083, .056], [.007, .059], [0, .0595]], C(c, .45), 0, 0, 0, 14); }); block(q, .1, .017, .036, .004, C('#2b3a58', .8), .17, -h / 2 - .008, .024); block(q, .098, .009, .034, .002, C('#d9d6cf', .95), .17, -h / 2 - .017, .024); return bake(q, { reach: .03, cells: 100, floor: null }); });
  s.position.y = p.elev; g.add(s); return g;
}
function buildSideTable() { return once('sidetable', () => {
  const g = new THREE.Group(), K = MAT.ironBlack ??= C('#19191a', .5, .35, relief('grain_n', .05, .4)), disc = (R, y, h, e, m, seg = 56) => { const o = k => Array.from({ length: seg }, (_, i) => { const a = i / seg * PI * 2; return [Math.cos(a) * k, Math.sin(a) * k]; }), ring = (k, yy) => o(k).map(q => [q[0], yy, q[1]]); return mesh(loft([ring(R - e * 1.6, y), ring(R - e * .4, y + e * .6), ring(R, y + e * 1.6), ring(R, y + h - e), ring(R - e * .3, y + h - e * .3), ring(R - e, y + h)]), m, g); };
  disc(.17, 0, .014, .003, K); lathe(g, [[.034, .014], [.03, .018], [.018, .022], [.0145, .03], [.0145, .5], [.02, .506], [.055, .511], [.058, .52]], K, 0, 0, 0, 28); grainy(disc(.24, .52, .03, .0055, wood('oak')), 'x'); return bake(g, { reach: .12, cells: 80 });
}); }
function buildCoatStand() { return once('coats', () => {
  const g = new THREE.Group(), W = wood('oak'); turned(g, [0, .1, 0], [0, 1.66, 0], .0205, .0165, W, 20); { const f = lathe(g, [[.0165, 1.655], [.021, 1.66], [.0225, 1.668], [.0225, 1.68], [.019, 1.692], [.01, 1.699], [0, 1.7]], W, 0, 0, 0, 24); grainy(f, 'y'); }
  for (let i = 0; i < 4; i++) { const a = i / 4 * PI * 2 + .4, s = Math.sin(a), c = Math.cos(a), P = (r, y) => [s * r, y, c * r]; const m = mesh(sweep(curve([P(.008, .3), P(.05, .29), P(.12, .2), P(.18, .09), P(.225, .026), P(.246, .011)], 18), roundRect2(.021, .03, .006, 3), { scale: t => { const k = t < .02 || t > .98 ? .8 : 1; return [k * lerp(1.05, .85, t), k * lerp(1.1, .72, t)]; } }), W, g); grainy(m, 'y'); }
  for (let i = 0; i < 8; i++) { const up = i % 2, a = i / 8 * PI * 2 + .4, s = Math.sin(a), c = Math.cos(a), y = up ? 1.56 : 1.4, L = up ? .125 : .15; turned(g, [s * .01, y, c * .01], [s * L, y + .075, c * L], .0082, .0066, W, 10); const k = sphere(g, .0125, W, s * (L + .003), y + .077, c * (L + .003), 1, 1, 1, 14); grainy(k, 'y'); } return bake(g, { reach: .1, cells: 80 });
}); }
/* ================= soft pieces, lamp and plants ================= */
function buildArmchair(p) { return once('arm' + p.color, () => {
  const g = new THREE.Group(), F = fabric(COLORS[p.color]), W = wood('oak'), pipe = (o, r = .0042) => mesh(sweep(o, circle(r, 6), { closed: true }), F, g); for (const sx of [-1, 1]) for (const sz of [-1, 1]) turned(g, [sx * .3, .15, sz * .29], [sx * .335, 0, sz * .325], .021, .0125, W);
  const pad = (w, h, d, r, x, y, z, puff = 0, nx = 14, nz = 14) => { const m = slab(g, w, d, h, r * 1.25, r, F, x, y, z, nx, nz, true); if (puff) bend(m.geometry, (X, Y, Z) => { const e = (1 - (2 * X / w) ** 2) * (1 - (2 * Z / d) ** 2), t = Y / h; return [X * (1 + .012 * noise(Z * 9, w, 1)), Y + puff * e * (t - .2) + .0035 * noise(X * 11, Z * 11, 7) * t * Math.sqrt(Math.max(0, e)), Z * (1 + .01 * noise(X * 9, d, 2))]; }); return m; };
  pad(.7, .17, .7, .03, 0, .135, .02); for (const s of [-1, 1]) { const m = slab(g, .4, .74, .125, .06, .05, F, 0, 0, 0, 8, 12, true); m.rotation.z = PI / 2; m.position.set(s * .327 + .0625, .345, .022); bend(m.geometry, (X, Y, Z) => [X - .012 * Math.sin(PI * clamp(Z / .74 + .5, 0, 1)) * (X > 0 ? -1 : 0), Y + .004 * noise(X * 9, Z * 7, 3 + s), Z]); }
  // back, leaning
  { const b = new THREE.Group(); b.position.set(0, .2, -.246); b.rotation.x = -.18; g.add(b); const m = slab(b, .755, .66, .15, .075, .058, F, 0, 0, 0, 12, 12, true); m.rotation.x = PI / 2; m.position.set(0, .345, -.07); bend(m.geometry, (X, Y, Z) => [X, Y + .02 * (1 - (2 * X / .755) ** 2) * (Y / .15) * smooth(.34, .1, Math.abs(Z)), Z]); }
  // seat cushion with piping, loose back cushion
  pad(.53, .15, .6, .045, 0, .302, .075, .026, 18, 18); for (const y of [.33, .428]) pipe(roundRect2(.533, .603, .058, 5).map(q => [q[0], y, .075 + q[1]]), .004);
  { const D = drape('cushion_s'); if (D) { const q = new THREE.Group(); q.position.set(.0, .655, -.158); q.rotation.x = -.24; q.scale.set(1.12, .92, 1.05); g.add(q); D.list.forEach((s, k) => mesh(grid(s.nu, s.nv, (u, v, i, j) => s.at(i, j), { flip: !!k, uv: (u, v) => [u * .47, v * .47] }), F, q)); } }
  return bake(g, { reach: .18, cells: 90 });
}); }
function buildBeanbag(p) { return once('bean' + p.color, () => {   // six panels sewn to a cap at the top, slumped, with a hollow where someone sat
  const g = new THREE.Group(), F = fabric(COLORS[p.color]), prof = curve([[.0, .002, 0], [.25, .0, 0], [.36, .03, 0], [.412, .12, 0], [.405, .22, 0], [.345, .34, 0], [.25, .45, 0], [.15, .545, 0], [.07, .6, 0], [.0, .612, 0]], 44).map(q => q.toArray()), N = 6;
  const at = (th, v) => { const i = v * 44, a = Math.min(43, Math.floor(i)), t = i - a, R = lerp(prof[a][0], prof[a + 1][0], t), Y = lerp(prof[a][1], prof[a + 1][1], t), seam = Math.abs(((th / (PI * 2) * N) % 1) - .5) * 2, puff = 1 - Math.pow(seam, 5), h = Y / .61, fold = Math.max(0, 1 - Math.abs(noise(Math.sin(th) * 3.2 + 5, Math.cos(th) * 3.2, Y * 9 + noise(th * 2, Y * 6, 4) * 1.5)) * 3.4), c = Math.sin(th), d = Math.cos(th), dent = Math.exp(-(((d * R - .13) / .2) ** 2 + ((c * R) / .24) ** 2)) * smooth(.25, .5, h);
    const r = R * (1 + (.03 * puff - .012) * smooth(.02, .2, h) * (1 - .5 * h)) * (1 - .035 * fold ** 2 * smooth(.05, .2, h)) + .006 * noise(c * 4, d * 4, Y * 7); return [c * r * .985, Math.max(.0005, Y - .085 * dent + .012 * noise(c * 2, d * 2, 9) * h - .012 * Math.pow(seam, 8) * smooth(.75, .95, h)), d * r * .985 - .045 * h * h]; };
  mesh(grid(90, 44, (u, v) => at(u * PI * 2, v), { solid: true, uv: (u, v) => [u * 2.1, v * .95] }), F, g); for (let k = 0; k < N; k++) { const o = []; for (let i = 2; i <= 40; i++) { const q = at((k + .0001) / N * PI * 2, i / 44); o.push([q[0] * 1.004, q[1] + .001, q[2] * 1.004]); } mesh(sweep(o, circle(.0028, 5)), F, g); }
  const T = at(0, 1), o = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * PI; o.push([Math.cos(a) * .038, T[1] - .006 + Math.sin(a) * .036, T[2] + .004]); } mesh(sweep(o, roundRect2(.0035, .021, .0014, 2), { up: [0, 0, 1], free: true }), F, g); const cap = lathe(g, [[.0, .0], [.034, -.001], [.037, .001], [.034, .005], [0, .008]], F, 0, T[1] - .006, T[2], 20); void cap; return bake(g, { reach: .2, cells: 80 });
}); }
const rugFace = (c, round) => ctex('rugface' + c + round, 512, 736, (g, w, h) => { const b = new THREE.Color(c), r = rng(17), L = k => '#' + b.clone().offsetHSL(0, -.01, k).getHexString(); g.fillStyle = c; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 4) { g.fillStyle = L((r() - .5) * .07); g.globalAlpha = .6; g.fillRect(0, y, w, 4); } for (let i = 0; i < 5200; i++) { g.fillStyle = L((r() - .5) * .16); g.globalAlpha = .45; g.fillRect(r() * w, r() * h, 3 + r() * 9, 2.4); } if (!round) { g.globalAlpha = .5; g.fillStyle = L(b.getHSL({}).l > .5 ? -.13 : .16); for (const [a, t] of [[20, 8], [34, 3]]) { g.fillRect(a, a, w - 2 * a, t); g.fillRect(a, h - a - t, w - 2 * a, t); g.fillRect(a, a, t, h - 2 * a); g.fillRect(w - a - t, a, t, h - 2 * a); } } g.globalAlpha = 1; });
const rugMat = (c, round) => (MAT.rugs ??= {})[c + round] ??= PH('#ffffff', .96, { map: rugFace(c, round), sheen: .5, sheenRoughness: .6, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), .4), ...relief('weave_n', 1, 1.5) });
function buildRugRect(p) { return once('rug' + p.color, () => {   // woven wool rug, 160 x 230 with short fringes on the narrow ends
  const g = new THREE.Group(), c = COLORS[p.color], M = rugMat(c, false), w = 1.6, d = 2.232, m = slab(g, w, d, .009, .006, .0036, M, 0, 0, 0, 40, 56), P = m.geometry.attributes.position, U = m.geometry.attributes.uv; bend(m.geometry, (X, Y, Z) => [X + .0025 * noise(Z * 5, X > 0 ? 3 : 8, 1), Y > .001 ? Y + .0008 * noise(X * 5, Z * 5, 2) : Y, Z + .002 * noise(X * 6, Z > 0 ? 4 : 9, 1)]);
  for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) / w + .5, .5 - P.getZ(i) / d); M.normalMap && (M.normalMap = MAT.rugWeave ??= (() => { const t = pic('weave_n', [1 / 6, 1 / 8.4]); return t; })());
  const r = rng(5), F = fabric(new THREE.Color(c).lerp(new THREE.Color('#e9e1cf'), .55).getStyle()), o = []; for (const s of [-1, 1]) for (let i = 0; i < 150; i++) { const x = (i + .5 + (r() - .5) * .5) / 150 * (w - .012) - w / 2 + .006, a = (r() - .5) * .011, L = .029 + r() * .005; o.push(grid(1, 2, (u, v) => [x + (u - .5) * .0062 * (1 - .4 * v) + a * v * v, .0046 - .0036 * v + (u - .5) * .0006, s * (d / 2 - .002 + v * L)], { flip: s > 0, uv: (u, v) => [u * .01, v * .03] })); } const f = mesh(join(o), F, g); f.userData.noShadow = f.userData.thin = true; m.userData.noShadow = true; return bake(g, { reach: .02, cells: 60, amount: .5 });
}); }
function buildRugRound(p) { return once('rugr' + p.color, () => {   // braided round rug, 150 across: one long plait wound outwards
  const g = new THREE.Group(), c = COLORS[p.color], R = .75, n = 22, base = new THREE.Color(c), tex = ctex('braid' + c, 1024, 32, (q, w, h) => { const r = rng(6); for (let i = 0; i < 64; i++) { const k = (r() - .5) * .04; q.fillStyle = '#' + base.clone().offsetHSL(0, 0, k).getHexString(); q.fillRect(i * 16, 0, 16, h); } }, true), M = (MAT.rugs ??= {})[c + 'braid'] ??= PH('#ffffff', .96, { map: tex, sheen: .45, sheenRoughness: .6, sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), .4), ...relief('weave_n', [1, 1], 1.3) }), o = [];
  for (let k = 0; k < n; k++) { const r0 = k / n * R, r1 = (k + 1) / n * R, rm = (r0 + r1) / 2, seg = Math.max(12, Math.round(rm * 130)), laps = Math.max(1, Math.round(rm * PI * 2 / .28)); o.push(grid(seg, 4, (u, v) => { const a = u * PI * 2, b = v * PI, rr = lerp(r0, r1, .5 - Math.cos(b) * .5); return [Math.sin(a) * rr, .0014 + .0082 * Math.pow(Math.sin(b), .7) * (1 + .1 * Math.sin(a * laps * 12)), Math.cos(a) * rr]; }, { flip: true, uv: (u, v) => [u * laps + k * .37, v * .12 + k * .13] })); }
  const m = mesh(join(o), M, g); m.userData.noShadow = true; { const e = lathe(g, [[R - .004, 0], [R - .0005, .001], [R - .001, .003]], M, 0, 0, 0, 96); e.userData.noShadow = true; } return bake(g, { reach: .02, cells: 60, amount: .5 });
}); }
function buildOttoman(p) { return once('otto' + p.color, () => {   // round pouf: piped top and bottom, twelve soft panels
  const g = new THREE.Group(), F = fabric(COLORS[p.color]), side = curve([[.236, .012, 0], [.252, .05, 0], [.264, .14, 0], [.266, .22, 0], [.26, .31, 0], [.247, .368, 0]], 16).map(q => q.toArray()); mesh(grid(120, 16, (u, v, i, j) => { const a = u * PI * 2, k = Math.pow(Math.abs(Math.cos(a * 6)), 7), r = side[j][0] - .0065 * k * Math.sin(PI * v) + .002 * noise(Math.sin(a) * 6, Math.cos(a) * 6, v * 5); return [Math.sin(a) * r, side[j][1], Math.cos(a) * r]; }, { uv: (u, v) => [u * 1.66, v * .37] }), F, g);
  mesh(grid(60, 10, (u, v) => { const a = u * PI * 2, r = .2465 * (1 - v), k = Math.pow(Math.abs(Math.cos(a * 6)), 9) * Math.sin(PI * Math.min(1, v * 1.02)); return [Math.sin(a) * r, .369 + .032 * (1 - (r / .2465) ** 2.4) - .004 * k - .012 * Math.exp(-((r / .022) ** 2)) + .002 * noise(Math.sin(a) * r * 14, Math.cos(a) * r * 14, 3), Math.cos(a) * r]; }, { uv: (u, v, P) => [P[0], P[2]] }), F, g); lathe(g, [[.0115, .386], [.0125, .3885], [.01, .3925], [.005, .3945], [0, .395]], F, 0, 0, 0, 18);
  for (const [r, y] of [[.2485, .369], [.238, .0125]]) { const o = []; for (let i = 0; i < 72; i++) { const a = i / 72 * PI * 2; o.push([Math.sin(a) * r, y, Math.cos(a) * r]); } mesh(sweep(o, circle(.0055, 7), { closed: true }), F, g); } cyl(g, .23, .23, .012, MAT.black, 0, 0, 0, 40); return bake(g, { reach: .12, cells: 80 });
}); }
const shadeLight = () => ctex('lampshade', 8, 128, (g, w, h) => { const q = g.createLinearGradient(0, h, 0, 0); q.addColorStop(0, '#d8a878'); q.addColorStop(.3, '#ffe2bd'); q.addColorStop(.55, '#fff1da'); q.addColorStop(.8, '#ffdcb0'); q.addColorStop(1, '#cf9c6c'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
function buildFloorLamp() { return once('floorlamp', () => {
  const g = new THREE.Group(), K = MAT.ironBlack ??= C('#19191a', .5, .35, relief('grain_n', .05, .4)), S = MAT.shadeLinen ??= cloth('#efe4d0', { size: .045, k: .7, extra: { side: THREE.DoubleSide, emissive: '#ffb676', emissiveIntensity: .62, emissiveMap: shadeLight() } });
  lathe(g, [[.15, 0], [.156, .0012], [.1585, .005], [.158, .0125], [.153, .017], [.06, .0205], [.022, .023], [.0155, .028], [.0125, .036], [.0118, .05]], K, 0, 0, 0, 56); lathe(g, [[.0118, .05], [.0118, 1.33], [.017, 1.333], [.0185, 1.34], [.0185, 1.385], [.016, 1.39], [0, 1.3902]], K, 0, 0, 0, 18);
  const m = mesh(grid(56, 6, (u, v) => { const a = u * PI * 2, r = lerp(.21, .17, v); return [Math.sin(a) * r, 1.3 + .3 * v, Math.cos(a) * r]; }, { uv: (u, v) => [u * 1.2, v] }), S, g); m.userData.thin = true; { const n = m.material; if (n.normalMap && !n.userData.fit) { n.userData.fit = 1; } }
  for (const [r, y] of [[.2105, 1.302], [.1705, 1.598]]) { const o = []; for (let i = 0; i < 64; i++) { const a = i / 64 * PI * 2; o.push([Math.sin(a) * r, y, Math.cos(a) * r]); } mesh(sweep(o, roundRect2(.0022, .009, .001, 1), { closed: true }), MAT.linenTrim ??= cloth('#d8c8ac', { size: .02, k: .5 }), g); } for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2; tube(g, [[Math.sin(a) * .016, 1.385, Math.cos(a) * .016], [Math.sin(a) * .1, 1.5, Math.cos(a) * .1], [Math.sin(a) * .169, 1.592, Math.cos(a) * .169]], .0016, K, 8, 5); }
  lathe(g, [[.012, 1.39], [.0135, 1.4], [.022, 1.42], [.03, 1.445], [.0305, 1.462], [.024, 1.482], [.01, 1.493], [0, 1.494]], MAT.lampGlow, 0, 0, 0, 22).userData.noShadow = true; tube(g, [[-.0, .03, -.02], [-.02, .02, -.09], [-.04, .006, -.158], [-.05, .003, -.2]], .0028, K, 14, 6); tube(g, [[.03, 1.372, .02], [.034, 1.34, .023], [.034, 1.24, .023]], .0009, MAT.brass, 8, 4); sphere(g, .0045, MAT.brass, .034, 1.237, .023, 1, 1.4, 1, 10);
  const l = new THREE.PointLight('#ffc58a', 4, 4, 1.6); l.position.set(0, 1.4, 0); g.add(l); return bake(g, { reach: .1, cells: 80 });
}); }
/* ---- plants ---- */
const leafTex = (key, a, b, vein, n) => ctex(key, 256, 384, (g, w, h) => { const q = g.createLinearGradient(0, h, 0, 0); q.addColorStop(0, b); q.addColorStop(.5, a); q.addColorStop(1, b); g.fillStyle = q; g.fillRect(0, 0, w, h); const r = rng(3); for (let i = 0; i < 160; i++) { g.globalAlpha = .06; g.fillStyle = i % 2 ? '#fff' : '#000'; g.beginPath(); g.ellipse(r() * w, r() * h, 6 + r() * 20, 4 + r() * 12, r() * 3, 0, 7); g.fill(); } g.strokeStyle = vein; g.lineCap = 'round'; for (let i = 0; i < n; i++) { const y = h * (.96 - .9 * i / n); for (const s of [-1, 1]) { for (const [t, al] of [[7, .12], [2.6, .6]]) { g.lineWidth = t; g.globalAlpha = al; g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + s * w * .24, y - h * .05, w / 2 + s * w * .47, y - h * .15); g.stroke(); } } } g.globalAlpha = .9; g.lineWidth = 6; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, h * .03); g.stroke(); g.globalAlpha = 1; });
/* one leaf: from at, growing along dir, face turned towards up; droop bends it down, cup folds it along the middle */
function leaf(at, dir, L, W, o = {}) {
  const T0 = unit(dir), up = o.up || [0, 1, 0], S = unit(cross(T0, up)), { droop = .5, cup = .22, fat = .62, wave = .02, seed = 1, nu = 6, nv = 9 } = o; let P = at.slice(), T = T0.slice(); const rows = []; for (let j = 0; j <= nv; j++) { const t = j / nv; rows.push([P.slice(), T.slice()]); const k = L / nv; P = add(P, T, k); T = unit(add(T, [0, -1, 0], droop / nv * (.4 + 1.2 * t))); }
  return grid(nu, nv, (u, v, i, j) => { const [p, t] = rows[j], n = unit(cross(S, t)), s = (u - .5) * 2, w = W / 2 * Math.pow(Math.sin(PI * Math.pow(clamp(v, .002, .998), fat)), .78) * (v > .92 ? lerp(1, .55, (v - .92) / .08) : 1); const q = add(p, S, s * w); return add(q, n, Math.abs(s) * w * cup + wave * W * Math.sin(v * 13 + seed + s * 2) * Math.abs(s)); }, { uv: (u, v) => [u, v] });
}
const soilTop = (p, r, y) => { const m = mesh(grid(36, 7, (u, v) => { const a = u * PI * 2, k = r * (1 - v); return [Math.sin(a) * k, y + .006 * noise(Math.sin(a) * k * 60, Math.cos(a) * k * 60, 2) + .004 * noise(Math.sin(a) * k * 22, Math.cos(a) * k * 22, 5), Math.cos(a) * k]; }, { uv: (u, v, P) => [P[0], P[2]] }), MAT.soilDeep ??= C('#33251a', 1, 0, relief('grain_n', .02, 1.6)), p); return m; };
function buildPlantTall() { return once('fig', () => {   // fiddle-leaf fig in a white pot
  const g = new THREE.Group(), r = rng(21), G = MAT.figLeaf ??= PH('#ffffff', .42, { map: leafTex('figleaf', '#44702f', '#2f5a27', '#a9c081', 7), side: THREE.DoubleSide, clearcoat: .28, clearcoatRoughness: .3, ...relief('paint_n', 1.4, .5) }), bark = MAT.bark ??= C('#7a6248', .9, 0, relief('oak_n', [.09, .045], 1.3)), pot = MAT.potWhite ??= PH('#eae6de', .5, { ...relief('grain_n', .06, .35), clearcoat: .2, clearcoatRoughness: .3 });
  lathe(g, [[.118, 0], [.126, .002], [.131, .008], [.15, .16], [.168, .322], [.1705, .334], [.169, .34], [.163, .341], [.1585, .336], [.156, .31], [.15, .29]], pot, 0, 0, 0, 56); soilTop(g, .156, .312);
  const stems = [[[.0, .3, .0], [.012, .6, .008], [-.01, .9, -.004], [.008, 1.2, .012], [.0, 1.43, .0]], [[-.006, .72, .0], [-.06, .86, .03], [-.1, 1.02, .05], [-.115, 1.2, .055]], [[.004, .84, .002], [.06, .96, -.045], [.095, 1.1, -.075], [.105, 1.26, -.08]]], out = []; stems.forEach((s, k) => { const c = curve(s, 26); mesh(sweep(c, circle(1, 9), { scale: t => { const q = lerp(k ? .0075 : .0125, .004, t); return [q, q]; }, free: true }), bark, g); const n = k ? 13 : 20; for (let i = 0; i < n; i++) { const t = lerp(k ? .22 : .4, 1, (i + .3) / n), P = c[Math.min(26, Math.round(t * 26))].toArray(), a = i * 2.399 + k * 2 + r() * .5, rise = lerp(.12, 1.5, smooth(.55, 1, t)) + r() * .3, L = lerp(.215, .135, smooth(.6, 1, t)) * (.85 + r() * .3), D = unit([Math.sin(a), rise, Math.cos(a)]), q = add(P, D, .022); mesh(sweep([P, add(P, D, .013), q], circle(.0022, 5), { free: true }), G, g).geometry.attributes.uv.array.fill(.31); out.push(leaf(q, D, L, L * (.6 + r() * .1), { droop: 1.1 + r() * .7, cup: .16 + r() * .12, fat: 1.18, wave: .03, seed: i, nu: 6, nv: 9 })); } });
  const box3 = [.3, 1.5, .3]; const L = join(out), P = L.attributes.position.array; for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i], P[i + 2]); if (d > .25) { const k = (.25 + (box3[0] - .25) * (1 - Math.exp(-(d - .25) / (box3[0] - .25)))) / d; P[i] *= k; P[i + 2] *= k; } if (P[i + 1] > 1.44) P[i + 1] = 1.44 + .06 * (1 - Math.exp(-(P[i + 1] - 1.44) / .06)); } { const lim = [[-.281, .277], null, [-.297, .265]]; for (const a of [0, 2]) { let lo = 0, hi = 0; for (let i = a; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } for (let i = a; i < P.length; i += 3) P[i] *= P[i] < 0 ? lim[a][0] / lo : lim[a][1] / hi; } } mesh(normals(L), G, g).userData.thin = true; return bake(g, { reach: .16, cells: 80 });
}); }
function plantPot(seed = 4, scale = 1) {   // trailing heart-leaf plant in a clay pot
  const g = new THREE.Group(), r = rng(seed), G = MAT.potLeaf ??= PH('#ffffff', .4, { map: leafTex('potleaf', '#5c8f45', '#3f7436', '#b7d191', 5), side: THREE.DoubleSide, clearcoat: .25, clearcoatRoughness: .3, ...relief('paint_n', 1.4, .5) }), clay = MAT.clay ??= C('#b0623f', .88, 0, relief('grain_n', .05, .8)); lathe(g, [[.064, 0], [.07, .002], [.073, .008], [.0935, .118], [.0945, .124], [.1035, .1255], [.1055, .13], [.1085, .164], [.107, .1685], [.1015, .1695], [.097, .165], [.094, .15]], clay, 0, 0, 0, 44); soilTop(g, .095, .151);
  const out = [], st = []; for (let i = 0; i < 46; i++) { const a = i * 2.399 + r() * .4, k = Math.sqrt((i + .5) / 46), rise = lerp(1.9, .35, k) + r() * .3, H = lerp(.2, .075, k) + r() * .05, D = unit([Math.sin(a), rise, Math.cos(a)]), P0 = [Math.sin(a) * k * .05, .152, Math.cos(a) * k * .05], P1 = add(P0, unit([Math.sin(a) * .5, rise + .8, Math.cos(a) * .5]), H * .6), P2 = add(P1, D, H * .5); st.push(sweep(curve([P0, P1, P2], 7), circle(.0014, 4), { free: true })); const L = .066 + r() * .026; out.push(leaf(P2, unit([Math.sin(a + (r() - .5)), .2 + r() * .4, Math.cos(a + (r() - .5))]), L, L * .92, { droop: 1.25, cup: .1 + r() * .08, fat: .58, wave: .012, seed: i, nu: 6, nv: 9 })); }
  const L = join(out), S = join(st), fit = q => { const P = q.attributes.position.array; for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i], P[i + 2]); if (d > .11) { const k = (.11 + .028 * (1 - Math.exp(-(d - .11) / .028))) / d; P[i] *= k; P[i + 2] *= k; } if (P[i + 1] > .4) P[i + 1] = .4 + .045 * (1 - Math.exp(-(P[i + 1] - .4) / .045)); } return normals(q); }; mesh(fit(L), G, g).userData.thin = true; S.attributes.uv.array.fill(.31); mesh(fit(S), G, g).userData.thin = true; g.scale.setScalar(scale); return g;
}
function buildPlantSmall() { return once('pothos', () => bake(plantPot(4), { reach: .09, cells: 80 })); }
/* ================= the basics: bed, desk, chair, picture ================= */
const BEDS = { single: [.92, 1.9], 'king single': [1.07, 2.03], double: [1.37, 1.9], queen: [1.53, 2.03], king: [1.67, 2.03] }, LINEN = { white: '#f3f1ec', cream: '#ebe1cf', grey: '#a9aaab', sage: '#8f9c85', blue: '#7f90a6', charcoal: '#45474c' };
function pillow(p, x, y, z, w, h, k, tilt, mat, seed = 1) {   // the filled cushion shape, stretched. k = how thick
  const D = drape('cushion_s'), q = new THREE.Group(); q.position.set(x, y, z); q.rotation.set(tilt, (seed % 3 - 1) * .03, (seed % 2 - .5) * .03); p.add(q);
  if (!D) { rbox(q, w, h, k * .16, .06, mat, 0, -h / 2, 0); return; }
  D.list.forEach((s, i) => { const m = mesh(grid(s.nu, s.nv, (u, v, a, b) => s.at(seed % 2 ? a : s.nu - a, b), { flip: !!i === !!(seed % 2), uv: (u, v) => [u * w, v * h] }), mat, q); bend(m.geometry, (X, Y, Z) => { const e = (1 - (2 * X / .47) ** 2) * (1 - (2 * Y / .47) ** 2); return [X * w / .47, Y * h / .47, Z * k + .006 * noise(X * 14, Y * 14, seed * 3 + i) * Math.max(0, e)]; }); });
}
function buildBed(p) { return once('bed' + p.size + p.finish + p.linen, () => {
  const g = new THREE.Group(), [w, L] = BEDS[p.size], W = wood(p.finish), hex = LINEN[p.linen], F = fabric(hex), S = MAT.sheet, top = .54, z0 = -L / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) turned(g, [sx * (w / 2 - .06), .2, sz * (L / 2 - .1)], [sx * (w / 2 - .05), 0, sz * (L / 2 - .09)], .026, .018, W);
  for (const s of [-1, 1]) board(g, .026, .13, L + .02, W, s * (w / 2 + .012), .17, 0, 'z', .004); board(g, w + .05, .13, .026, W, 0, .17, L / 2 + .012, 'x', .004); board(g, w + .05, .84, .03, W, 0, .17, z0 - .012, 'x', .006); block(g, w - .02, .03, L - .02, .002, W, 0, .25, 0);
  const m = slab(g, w - .02, L - .02, .25, .06, .045, S, 0, .285, 0, 10, 14, true); bend(m.geometry, (X, Y, Z) => [X, Y + .003 * noise(X * 6, Z * 6, 2) * (Y > .1), Z]);
  const D = drape('duvet_s'); if (D) {   // made for a queen bed: the flat middle is stretched to the size of this one, the sides hang as they are
    const s = D.list[0], [W0, L0] = D.bed, kx = w / 2 - W0 / 2, kz = L - L0, fit = ([X, Y, Z]) => { const a = clamp(X / (W0 / 2 - .1), -1, 1), b = clamp((Z + L0 / 2) / (L0 - .1), 0, 1); return [X + kx * a, Y - D.top + top, Z + kz * (b - .5)]; };
    const q = mesh(ease(grid(s.nu, s.nv, (u, v, i, j) => fit(s.at(i, j)), { flip: true, uv: (u, v) => [u * (w + .8), v * (L + .3)] }), s.nu, s.nv), F, g); q.userData.thin = true; q.material = MAT['duvet' + p.linen] ??= cloth(hex, { size: .1, k: .5, sheen: .3, extra: { side: THREE.DoubleSide } });
    const hem = []; for (let j = 0; j <= s.nv; j++) hem.push(fit(s.at(0, j))); for (let i = 1; i <= s.nu; i++) hem.push(fit(s.at(i, s.nv))); for (let j = s.nv - 1; j >= 0; j--) hem.push(fit(s.at(s.nu, j))); mesh(sweep(hem, circle(.007, 6), { free: true }), F, g);
    const e = Array.from({ length: s.nu + 1 }, (_, i) => fit(s.at(i, 0))), deep = 7;   // the top edge, folded back
    mesh(grid(s.nu, deep, (u, v, i, j) => { const a = e[i], t = j / deep, d = .2 * t, on = fit(s.on(u, d / L0)); return [on[0] * 1.004, on[1] + .012 + .022 * Math.sin(PI * Math.min(1, t * 1.1)) + (t === 0 ? -.006 : 0) + .003 * noise(u * 16, t * 3, 5), a[2] - .006 + d]; }, { flip: true, uv: (u, v) => [u * w, v * .2] }), S, g).userData.thin = true;
  }
  const n = w > 1.2 ? 2 : 1, pw = Math.min(.7, w / n - .06); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (w / n); pillow(g, x, top + .2, z0 + .13, pw, .47, 1.15, -.42, S, 1 + i); pillow(g, x * .97, top + .16, z0 + .27, pw * .96, .45, 1.05, -.72, F, 2 + i); }
  return bake(g, { reach: .22, cells: 110 });
}); }
function buildDesk(p) { return once('desk' + p.width + p.finish + p.laptop, () => {
  const g = new THREE.Group(), w = p.width, W = wood(p.finish), K = p.finish === 'white' ? MAT.white : MAT.black; const top = slab(g, w, .7, .025, .012, .004, W, 0, .715, 0, 2, 2); grainy(top, 'x');
  for (const s of [-1, 1]) { const x = s * (w / 2 - .09); for (const z of [-.28, .28]) block(g, .04, .69, .04, .004, K, x, .025, z); block(g, .04, .025, .66, .006, K, x, 0, 0); block(g, .04, .04, .6, .004, K, x, .675, 0); } block(g, w - .22, .04, .02, .003, K, 0, .64, -.28);
  if (p.laptop) {
    const A = MAT.alu, L = new THREE.Group(); L.position.set(0, .74, .02); g.add(L); slab(L, .31, .215, .009, .012, .003, A, 0, .001, 0); block(L, .268, .0012, .098, .0004, MAT.keys, 0, .0098, -.032); block(L, .115, .0008, .066, .0003, C('#b3b5b8', .35, .9), 0, .0098, .062);
    const lid = new THREE.Group(); lid.position.set(0, .01, -.108); lid.rotation.x = -.34; L.add(lid); const s = slab(lid, .31, .205, .005, .012, .002, A, 0, 0, 0); s.rotation.x = PI / 2; s.position.set(0, .104, .0025); label(lid, .298, .19, MAT.screen, 0, .105, .0052);
    lathe(g, [[.0, .001], [.034, .001], [.038, .006], [.0405, .09], [.0392, .092], [.0372, .088], [.035, .012], [0, .01]], MAT.ceramic, .32, .74, -.05, 28); tube(g, [[.36, .815, -.05], [.385, .81, -.05], [.386, .78, -.05], [.358, .765, -.05]], .0048, MAT.ceramic, 14, 7);
    const b = new THREE.Group(); b.position.set(-.36, .74, -.04); b.rotation.y = .16; g.add(b); block(b, .15, .018, .21, .002, bookMat('#2f4a3c'), 0, 0, 0); block(b, .142, .014, .2, .002, bookMat('#d9cfba'), .002, .018, 0);
  }
  return bake(g, { reach: .16, cells: 100 });
}); }
function buildChair(p) { return once('chair' + p.color, () => {   // swivel chair: soft seat and back, five wheels
  const g = new THREE.Group(), F = fabric(COLORS[p.color]), K = MAT.matte, pad = (w, d, h, P, r, f) => { const m = slab(g, w, d, h, .11, h / 2 - .002, F, 0, 0, 0, 16, 16, true); bend(m.geometry, f); m.position.set(...P); m.rotation.x = r; return m; };
  pad(.5, .49, .075, [0, .435, .02], 0, (X, Y, Z) => [X, Y + .05 * (X / .25) ** 2 * smooth(-.1, .2, .25 - Math.abs(Z)) * .5 - .03 * smooth(.12, .25, Z), Z]);
  pad(.46, .5, .06, [0, .78, -.215], PI / 2 - .16, (X, Y, Z) => [X, Y + .042 * (X / .23) ** 2 + .018 * Math.sin(Z * 7 + 1), Z]);
  const arm = sweep(curve([[0, .425, -.05], [0, .42, -.2], [0, .47, -.275], [0, .6, -.285], [0, .78, -.262]], 18), roundRect2(.06, .014, .005, 2), { up: [1, 0, 0] }); mesh(arm, K, g); block(g, .2, .022, .2, .006, K, 0, .413, 0); cyl(g, .025, .025, .2, MAT.steel, 0, .22, 0, 20); cyl(g, .034, .038, .14, K, 0, .1, 0, 22);
  for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2 + .3, s = Math.sin(a), c = Math.cos(a); mesh(sweep(curve([[s * .02, .13, c * .02], [s * .14, .118, c * .14], [s * .29, .082, c * .29]], 8), roundRect2(.045, .026, .008, 2), { scale: t => [lerp(1.1, .7, t), lerp(1.2, .75, t)] }), K, g); for (const e of [-1, 1]) { const m = lathe(g, [[.0, -.009], [.022, -.009], [.0275, -.006], [.0275, .006], [.022, .009], [0, .009]], MAT.black, 0, 0, 0, 18); m.position.set(s * .29 + c * e * .013, .0275, c * .29 - s * e * .013); m.rotation.set(PI / 2, 0, -a - PI / 2 + PI / 2, 'YXZ'); m.rotation.set(0, a, PI / 2, 'YXZ'); } block(g, .02, .04, .02, .004, K, s * .29, .035, c * .29); }
  return bake(g, { reach: .16, cells: 90 });
}); }
/* a frame for the wall. picture = the name of a picture in my/textures.js; without one it shows a simple drawing */
const drawing = () => ctex('drawing', 512, 720, (g, w, h) => { g.fillStyle = '#efe8da'; g.fillRect(0, 0, w, h); const hill = (y, a, c, f) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 6) g.lineTo(x, y + a * Math.sin(x * .008 * f + f) + a * .4 * Math.sin(x * .021 * f)); g.lineTo(w, h); g.fill(); }; g.fillStyle = '#d08a5a'; g.beginPath(); g.arc(w * .64, h * .32, 62, 0, 7); g.fill(); hill(h * .5, 34, '#b9c0b4', 1); hill(h * .6, 40, '#8b9a8c', 1.6); hill(h * .73, 30, '#53665c', 2.1); hill(h * .87, 22, '#2f3f39', 1.3); });
function buildPicture(p) {
  const g = new THREE.Group(), w = p.width, h = p.height, s = once(['picture', p.picture, w, h, p.finish].join(), () => { const q = new THREE.Group(), W = wood(p.finish), f = .018; for (const e of [-1, 1]) { board(q, f, h, .022, W, e * (w / 2 - f / 2), -h / 2, .012, 'y', .0015); board(q, w - 2 * f, f, .022, W, 0, e * (h / 2 - f / 2) - f / 2, .012, 'x', .0015); } label(q, w - 2 * f, h - 2 * f, p.picture ? MAT['art' + p.picture] ??= PH('#ffffff', .5, { map: pic(p.picture), clearcoat: .35, clearcoatRoughness: .12 }) : MAT.art ??= PH('#ffffff', .5, { map: drawing(), clearcoat: .35, clearcoatRoughness: .12 }), 0, 0, .013); block(q, w - .01, h - .01, .008, .001, MAT.black, 0, -h / 2 + .005, .005); return bake(q, { reach: .03, cells: 90, floor: null }); });
  s.position.y = p.elev; g.add(s); return g;
}
/* ================= catalogue ================= */
const elevCtl = { k: 'elev', label: 'Height on wall', type: 'range', min: .3, max: 2.1, step: .01, fmt: v => Math.round(v * 100) + ' cm' };
const colorSel = { k: 'color', label: 'Colour', type: 'select', options: Object.keys(COLORS) };
const finishSel = { k: 'finish', label: 'Finish', type: 'select', options: Object.keys(FINISH) };
const cap = s => s[0].toUpperCase() + s.slice(1);
const kit = {
  // kit.ready: await it after building pieces, so every picture is on screen (they load in the background; until then a piece shows plain colours)
  get ready() { return Promise.all(waiting).then(() => {}); }, THREE,
  // shapes
  mesh, box, rbox, cyl, bar, rod, sphere, plane, roundedRect, geom, normals, grid, ease, sweep, loft, join, block, beam, slab, lathe, plate, circle, roundRect2, curve, tube, bend, label, drape, leaf, plantPot, pillow, books, bookRow, clothBox, turned, board, grainy, knob, pull,
  // materials and pictures
  C, PH, cloth, see, glow, relief, pic, ctex, wood, fabric, bookMat, MAT, COLORS, FINISH,
  // finishing: bake(group) joins a piece into a few meshes with soft shade in its corners; once(key, make) builds a piece only the first time
  bake, once, rng, noise, fbm, clamp, lerp, smooth, disposeTree,
  // ready-made controls for a piece
  elevCtl, colorSel, finishSel,
};
const mine = window.MY_FURNITURE ? window.MY_FURNITURE(kit) : {}; for (const t of Object.values(mine)) t.group ??= 'mine';   // pieces from my/furniture.js; a piece with the same name replaces the one here
const TYPES = {
  ...mine,
  bed:       { name: 'Bed', group: 'ideas', build: buildBed, props: { size: 'queen', finish: 'oak', linen: 'white' }, controls: [{ k: 'size', label: 'Size', type: 'select', options: Object.keys(BEDS).map(k => [k, `${cap(k)} (${Math.round(BEDS[k][0] * 100)} cm)`]) }, finishSel, { k: 'linen', label: 'Bedding', type: 'select', options: Object.keys(LINEN) }] },
  desk:      { name: 'Desk', group: 'ideas', build: buildDesk, props: { width: 1.4, finish: 'oak', laptop: true }, controls: [{ k: 'width', label: 'Width', type: 'range', min: .9, max: 2, step: .05, fmt: v => Math.round(v * 100) + ' cm' }, finishSel, { k: 'laptop', label: 'Laptop on it', type: 'toggle' }] },
  chair:     { name: 'Desk chair', group: 'ideas', build: buildChair, props: { color: 'charcoal' }, controls: [colorSel] },
  nightstand:{ name: 'Bedside table', group: 'ideas', build: buildNightstand, props: { finish: 'oak' }, controls: [finishSel] },
  dresser:   { name: 'Chest of drawers', group: 'ideas', build: buildDresser, props: { finish: 'white' }, controls: [finishSel] },
  cubeShelf: { name: 'Cube shelf', group: 'ideas', build: buildCubeShelf, props: { layout: 'tall', finish: 'white' }, controls: [{ k: 'layout', label: 'Layout', type: 'select', options: [['tall', 'Tall (2×4)'], ['wide', 'Wide (4×2)']] }, finishSel] },
  wallShelf: { name: 'Floating shelf', group: 'ideas', build: buildWallShelf, wall: true, props: { elev: 1.45 }, controls: [elevCtl] },
  armchair:  { name: 'Armchair', group: 'ideas', build: buildArmchair, props: { color: 'sage' }, controls: [colorSel] },
  beanbag:   { name: 'Bean bag', group: 'ideas', build: buildBeanbag, props: { color: 'charcoal' }, controls: [colorSel] },
  ottoman:   { name: 'Pouf', group: 'ideas', build: buildOttoman, props: { color: 'mustard' }, controls: [colorSel] },
  sideTable: { name: 'Side table', group: 'ideas', build: buildSideTable },
  floorLamp: { name: 'Floor lamp', group: 'ideas', build: buildFloorLamp },
  rugRect:   { name: 'Big rug 160×230', group: 'ideas', build: buildRugRect, flat: true, props: { color: 'cream' }, controls: [colorSel] },
  rugRound:  { name: 'Round rug 150', group: 'ideas', build: buildRugRound, flat: true, props: { color: 'charcoal' }, controls: [colorSel] },
  plantTall: { name: 'Tall plant', group: 'ideas', build: buildPlantTall },
  plantSmall:{ name: 'Small plant', group: 'ideas', build: buildPlantSmall },
  picture:   { name: 'Framed picture', group: 'ideas', build: buildPicture, wall: true, props: { picture: '', width: .5, height: .7, finish: 'oak', elev: 1.5 }, controls: [{ k: 'width', label: 'Width', type: 'range', min: .2, max: 1.6, step: .01, fmt: v => Math.round(v * 100) + ' cm' }, { k: 'height', label: 'Height', type: 'range', min: .2, max: 1.6, step: .01, fmt: v => Math.round(v * 100) + ' cm' }, finishSel, elevCtl] },
  mirror:    { name: 'Tall mirror', group: 'ideas', build: buildMirror, wall: true, props: { elev: 1.15 }, controls: [elevCtl] },
  whiteboard:{ name: 'Whiteboard', group: 'ideas', build: buildWhiteboard, wall: true, props: { elev: 1.35 }, controls: [elevCtl] },
  coatStand: { name: 'Coat stand', group: 'ideas', build: buildCoatStand },
};
for (const [k, t] of Object.entries(mine)) TYPES[k] = t;
return { TYPES, kit };
};
