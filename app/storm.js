/* The storm behind the Inspo screen: clothes as real cloth in a whirlwind of snow, drawn straight on the graphics card (WebGL2, no library).
   It knows nothing about the closet or the page: app/inspo.js hands it pictures, real sizes and the places to land.
   Lengths are CSS pixels, x to the right, y down, z towards you. 0,0,0 is the middle of the window on the plane of the picture,
   so whatever lies still at z = 0 covers exactly the pixels it covers on the page. */
window.Storm = (() => {
'use strict';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), mix = (a, b, k) => a + (b - a) * k;
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const TAU = Math.PI * 2, rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo), pick = list => list[Math.floor(Math.random() * list.length)];

/* ================= the cloth: a net of points held together by threads ================= */
const COLS = 11, ROWS = 13, DOTS = COLS * ROWS, WIDE = COLS + 2, HIGH = ROWS + 2;   // the net, and the same with one extra point all round for smooth edges
const THREADS = [];   // [from, to, how firm]: neighbours, diagonals, and every second point so it folds softly instead of creasing
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const i = r * COLS + c, to = (dc, dr, firm) => { if (c + dc >= 0 && c + dc < COLS && r + dr < ROWS) THREADS.push([i, i + dr * COLS + dc, firm]); };
  to(1, 0, 1); to(0, 1, 1); to(1, 1, .55); to(-1, 1, .55); to(2, 0, .16); to(0, 2, .16);
}
const FROM = Uint16Array.from(THREADS, t => t[0]), TO = Uint16Array.from(THREADS, t => t[1]);
const AT_X = Float32Array.from({ length: DOTS }, (_, i) => (i % COLS) / (COLS - 1) - .5), AT_Y = Float32Array.from({ length: DOTS }, (_, i) => Math.floor(i / COLS) / (ROWS - 1) - .5);

class Garment {
  constructor(piece, scale) {
    this.piece = piece; this.scale = scale; this.seed = rand(0, 100);
    this.p = new Float32Array(DOTS * 3); this.q = new Float32Array(DOTS * 3); this.flat = new Float32Array(DOTS);
    this.x = this.y = this.z = this.vx = this.vy = this.vz = 0; this.yaw = this.pitch = this.roll = this.vyaw = this.vpitch = this.vroll = 0;
    this.fade = 1; this.firm = 0; this.mode = 'drift'; this.sort = 0; this.tuck = 0;
    this.lane = rand(.62, 1.12); this.level = rand(-1, 1); this.pace = rand(.82, 1.2); this.lead = rand(-.9, .9); this.spin = 0; this.turnAt = rand(2, 9);
  }
  /* where point i belongs when nothing blows: flat, at the place and angle of the invisible hands */
  frame() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), cr = Math.cos(this.roll), sr = Math.sin(this.roll), w = this.piece.w * this.scale, h = this.piece.h * this.scale;
    this.ax = (cr * cy - sr * sp * sy) * w; this.ay = (sr * cy + cr * sp * sy) * w; this.az = -cp * sy * w; this.bx = -sr * cp * h; this.by = cr * cp * h; this.bz = sp * h;
  }
  lay() { this.frame(); const { p, q } = this; for (let i = 0, k = 0; i < DOTS; i++, k += 3) { p[k] = this.x + this.ax * AT_X[i] + this.bx * AT_Y[i]; p[k + 1] = this.y + this.ay * AT_X[i] + this.by * AT_Y[i]; p[k + 2] = this.z + this.az * AT_X[i] + this.bz * AT_Y[i]; q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2]; } }

  blow(dt, was, t, wind, floor) {
    this.frame(); const { p, q, piece, flat, ax, ay, az, bx, by, bz, x, y, z, seed: s } = this, { hold, cover, soft } = piece, firm = this.firm;
    const keep = Math.exp(-dt * mix(1.1, 7, firm)) * dt / was, d2 = dt * dt, push = 8.5 * soft * (1 - firm), slip = .7 * soft + 4 * firm, gust = (90 + 330 * wind) * (1 - firm);
    const ux = this.vx * .5, uy = this.vy * .5, uz = this.vz * .5, fall = 330 * (1 - firm);   // the air lags behind, so hems and sleeves trail
    // 1. wind on every point, pressing on whichever side of the cloth faces it
    if (!piece.stiff) for (let i = 0, k = 0; i < DOTS; i++, k += 3) {
      const c = i % COLS, l = c ? k - 3 : k, r = c < COLS - 1 ? k + 3 : k, u = i >= COLS ? k - COLS * 3 : k, d = i < DOTS - COLS ? k + COLS * 3 : k;
      const e1 = p[r] - p[l], e2 = p[r + 1] - p[l + 1], e3 = p[r + 2] - p[l + 2], f1 = p[d] - p[u], f2 = p[d + 1] - p[u + 1], f3 = p[d + 2] - p[u + 2];
      let nx = e2 * f3 - e3 * f2, ny = e3 * f1 - e1 * f3, nz = e1 * f2 - e2 * f1; const n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= n; ny /= n; nz /= n;
      const X = p[k], Y = p[k + 1], Z = p[k + 2], a = Y * .0125 + t * 3.3 + s, b = X * .0105 - t * 2.6 + s * 2.1, g = Z * .011 + t * 2.9 + s * 3.7;
      const rx = ux + gust * (Math.sin(a) + .55 * Math.sin(2.3 * b + a)) - (X - q[k]) / was, ry = uy + gust * (Math.sin(b) + .55 * Math.sin(2.1 * g + b)) - (Y - q[k + 1]) / was, rz = uz + gust * (Math.sin(g + a) + .6 * Math.sin(1.9 * a - b)) - (Z - q[k + 2]) / was;
      const on = (nx * rx + ny * ry + nz * rz) * push * cover[i];
      const mx = X + (X - q[k]) * keep + (nx * on + rx * slip) * d2, my = Y + (Y - q[k + 1]) * keep + (ny * on + ry * slip + fall) * d2, mz = Z + (Z - q[k + 2]) * keep + (nz * on + rz * slip) * d2;
      q[k] = X; q[k + 1] = Y; q[k + 2] = Z; p[k] = mx; p[k + 1] = my; p[k + 2] = mz;
    } else q.set(p);
    // 2. the invisible hands: firm at the shoulders or the waistband, hardly there at the hems
    const pull = piece.stiff ? 1e3 : mix(17, 34, firm), rest = piece.stiff ? 1e3 : mix(.55, 26, firm);
    for (let i = 0, k = 0; i < DOTS; i++, k += 3) {
      const h = 1 - Math.exp(-dt * mix(rest, pull, hold[i])), dome = piece.stiff ? piece.dome[i] * this.scale : 0, gx = x + ax * AT_X[i] + bx * AT_Y[i], gy = y + ay * AT_X[i] + by * AT_Y[i], gz = z + az * AT_X[i] + bz * AT_Y[i] + dome * (1 - flat[i]);
      p[k] += (gx - p[k]) * h; p[k + 1] += (gy - p[k + 1]) * h; p[k + 2] += (gz - p[k + 2]) * h;
    }
    // 3. the threads: cloth hardly stretches but bunches up easily, and there is none across the gap between two trouser legs
    if (!piece.stiff) for (let go = 0; go < 4; go++) for (let j = 0; j < FROM.length; j++) {
      const f = piece.thread[j]; if (f < .02) continue; const a = FROM[j] * 3, b = TO[j] * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, want = piece.length[j] * this.scale;
      const m = (len - want) / len * .5 * f * (len < want ? .45 : 1); p[a] += dx * m; p[a + 1] += dy * m; p[a + 2] += dz * m; p[b] -= dx * m; p[b + 1] -= dy * m; p[b + 2] -= dz * m;
    }
    // 4. landing: it cannot go through the page, and in the end every point lies exactly where it belongs, shoulders first
    if (floor) for (let i = 0, k = 0; i < DOTS; i++, k += 3) {
      if (p[k + 2] < 0) p[k + 2] *= .4; const f = flat[i]; if (!f) continue;
      p[k] = mix(p[k], x + ax * AT_X[i] + bx * AT_Y[i], f); p[k + 1] = mix(p[k + 1], y + ay * AT_X[i] + by * AT_Y[i], f); p[k + 2] = mix(p[k + 2], z + az * AT_X[i] + bz * AT_Y[i], f);
    }
  }
  write(out, moves, row, dt) {   // the net for the graphics card, with the extra points round the edge
    const { p, q, flat } = this, W = WIDE * 4;
    for (let r = 0, i = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++, i++) {
      const o = ((row + r + 1) * WIDE + c + 1) * 4, k = i * 3; out[o] = p[k]; out[o + 1] = p[k + 1]; out[o + 2] = p[k + 2]; out[o + 3] = flat[i];
      moves[o] = (p[k] - q[k]) / dt; moves[o + 1] = (p[k + 1] - q[k + 1]) / dt; moves[o + 2] = (p[k + 2] - q[k + 2]) / dt;
    }
    for (const a of [out, moves]) {
      for (let r = 1; r <= ROWS; r++) for (let n = 0; n < 4; n++) { const l = ((row + r) * WIDE) * 4 + n, e = l + (WIDE - 1) * 4; a[l] = 2 * a[l + 4] - a[l + 8]; a[e] = 2 * a[e - 4] - a[e - 8]; }
      for (let c = 0; c < W; c++) { const t = row * W + c, b = t + (HIGH - 1) * W; a[t] = 2 * a[t + W] - a[t + 2 * W]; a[b] = 2 * a[b - W] - a[b - 2 * W]; }
    }
  }
}

/* ================= the pictures the graphics card draws with ================= */
const EYE = `
uniform vec4 uView;   // half the width, half the height, how far away the eye is, how far it has moved in
uniform vec3 uEye;    // the shake of the camera: x, y and roll
uniform vec2 uFocus;  // how much things blur behind and in front of the picture
vec4 place(vec3 p) {
  p.xy -= uEye.xy; float c = cos(uEye.z), s = sin(uEye.z); p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float w = max((uView.z - uView.w - p.z) / uView.z, .04);
  return vec4(p.x / uView.x, -p.y / uView.y, (1. - 2. * (p.z + 3000.) / (3000. + uView.z)) * w, w);
}
float unsharp(float z) { float d = max(uView.z - uView.w - z, 60.); return z < 0. ? -z / d * uFocus.x : z / d * uFocus.y; }`;

const NET = `
in vec2 aAt;                       // where on the garment: 0..1, and a margin around it for the blur
uniform highp sampler2D uDots, uMoves; uniform int uRow;
const ivec2 CELLS = ivec2(${COLS - 1}, ${ROWS - 1});
vec4 dot4(sampler2D t, int x, int y) { return texelFetch(t, ivec2(x + 1, uRow + y + 1), 0); }
void curve(float f, out vec4 w, out vec4 d, out vec4 e) {
  float g = 1. - f; w = vec4(g * g * g, 4. - 6. * f * f + 3. * f * f * f, 1. + 3. * f + 3. * f * f - 3. * f * f * f, f * f * f) / 6.;
  d = vec4(-g * g, 3. * f * f - 4. * f, -3. * f * f + 2. * f + 1., f * f) * .5; e = vec4(g, 3. * f - 2., 1. - 3. * f, f);
}
vec4 P; vec3 U, V, UU, VV, M;      // the point, the two directions of the cloth there, how it curves, how it moves
void sew() {                       // a smooth surface through the net
  vec2 cells = vec2(CELLS), g = aAt * cells, c = clamp(g, vec2(0), cells); ivec2 k = min(ivec2(c), CELLS - 1); vec2 f = c - vec2(k);
  vec4 wx, dx, ex, wy, dy, ey; curve(f.x, wx, dx, ex); curve(f.y, wy, dy, ey); P = vec4(0); U = V = UU = VV = vec3(0);
  for (int j = 0; j < 4; j++) { vec4 r = vec4(0); vec3 ru = vec3(0), re = vec3(0);
    for (int i = 0; i < 4; i++) { vec4 q = dot4(uDots, k.x + i - 1, k.y + j - 1); r += q * wx[i]; ru += q.xyz * dx[i]; re += q.xyz * ex[i]; }
    P += r * wy[j]; U += ru * wy[j]; UU += re * wy[j]; V += r.xyz * dy[j]; VV += r.xyz * ey[j]; }
  M = mix(mix(dot4(uMoves, k.x, k.y).xyz, dot4(uMoves, k.x + 1, k.y).xyz, f.x), mix(dot4(uMoves, k.x, k.y + 1).xyz, dot4(uMoves, k.x + 1, k.y + 1).xyz, f.x), f.y);
  P.xyz += U * (g - c).x + V * (g - c).y; P.w = clamp(P.w, 0., 1.);
}`;

const COAT = `
uniform highp sampler2DArray uCoat; uniform float uLayer, uTexels; uniform vec4 uBox;   // the garment's picture, and where it is on its sheet
const vec2 DISC[12] = vec2[](vec2(.17, .23), vec2(-.43, .19), vec2(.31, -.42), vec2(-.12, -.55), vec2(.63, .11), vec2(-.36, .61), vec2(-.72, -.21), vec2(.38, .71), vec2(.74, -.46), vec2(-.51, -.72), vec2(.02, .93), vec2(-.95, .22));`;

const SHADERS = {
  cloth: [`${EYE}${NET}
uniform vec2 uSize; uniform float uShutter;
out vec2 vAt; out vec3 vPos, vNor; out vec4 vFeel; out vec2 vMove;
void main() {
  sew(); vec3 n = normalize(cross(U, V)); vAt = aAt; vPos = P.xyz; vNor = n; vec2 stretch = vec2(length(U) * float(CELLS.x), length(V) * float(CELLS.y));
  float bend = dot(UU, n) / max(dot(U, U), 1.) + dot(VV, n) / max(dot(V, V), 1.);
  vFeel = vec4(bend * uSize.x, clamp(1. - min(stretch.x / uSize.x, stretch.y / uSize.y), 0., .6), P.w, 0.);
  gl_Position = place(P.xyz); vec4 b = place(P.xyz - M * uShutter); vMove = (gl_Position.xy / gl_Position.w - b.xy / b.w) * uView.xy;
}`, `${EYE}${COAT}
uniform sampler2D uNoise; uniform vec3 uTint, uHaze; uniform vec2 uSize; uniform float uDpr, uPart, uFade, uDepth, uTuck, uSeed, uDusk;
in vec2 vAt; in vec3 vPos, vNor; in vec4 vFeel; in vec2 vMove; out vec4 oColour;
void main() {
  vec2 uv = uBox.xy + vAt * uBox.zw, dx = dFdx(uv), dy = dFdy(uv); float soft = unsharp(vPos.z) * uDpr, still = 1. - vFeel.z; vec2 move = vMove * uDpr * still; float far = length(move);
  vec3 toEye = normalize(vec3(uEye.xy, uView.z) - vPos), N = normalize(vNor); float face = dot(N, toEye); bool back = face < 0.; if (back) N = -N;
  // 1. the picture of the garment, out of focus and smeared along its movement
  float texel = sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), dot(dx, dx) * .06 + dot(dy, dy) * .06)) * uTexels; vec4 c;
  if (soft + far < 1.) c = texture(uCoat, vec3(uv, uLayer)); else {
    float lod = log2(max(texel * max(1., soft * .5 + far * .16), .5)); c = vec4(0);
    for (int i = 0; i < 12; i++) { vec2 o = DISC[i] * soft + move * ((float(i) + .5) / 12. - .5) * (i % 2 == 0 ? 1. : -1.); c += textureLod(uCoat, vec3(uv + dx * o.x + dy * o.y, uLayer), lod); }
    c /= 12.;
  }
  c *= mix(1., smoothstep(0., .06 + min(soft * .008, .12), abs(face)), still);                                    // cloth seen edge-on ends softly
  if (uTuck > 0.) c *= 1. - uTuck * smoothstep(-.004, .004, vAt.x - mix(1., .805, clamp((vAt.y - .55) / .2, 0., 1.)));   // the far cuff of a jacket goes behind the top beside it
  if (uPart < .5 ? c.a < .5 : (c.a >= .5 || c.a < .004)) discard;
  if (back) { vec4 b = textureLod(uCoat, vec3(clamp(uv, uBox.xy + uBox.zw * .1, uBox.xy + uBox.zw * .9), uLayer), log2(uTexels * .045)); c.rgb = mix(c.rgb, b.rgb / max(b.a, .05) * c.a, .82) * .74; }   // the inside: the colour of the cloth, not the print
  // 2. light: a cold sky from the upper left, a paler ground, and a thin bright edge
  vec2 crease = (texture(uNoise, vAt * uSize / 420. + uSeed).ba - .5) * 2.; N = normalize(N + vec3(crease * still * (.10 + vFeel.y * 2.2) * clamp(1. - soft * .06, 0., 1.), 0.));
  float key = dot(N, vec3(-.47, -.62, .63)) * .5 + .5, sky = .5 - .5 * N.y, edge = pow(1. - abs(face), 3.), fold = clamp((back ? vFeel.x : -vFeel.x) * .05, -.34, .16);
  float light = (.50 + .60 * key * key + .20 * sky) / .998 * (1. + fold);
  vec3 lit = c.rgb * light + uTint * edge * c.a * (.05 + .22 * dot(c.rgb, vec3(.3, .5, .2)));
  c.rgb = mix(lit, c.rgb, vFeel.z);
  // 3. air: pale in the distance, dark and close in front
  c.rgb *= uTint * mix(1., .84, smoothstep(160., 620., vPos.z) * uDusk); c.rgb = mix(c.rgb, uHaze * c.a, (1. - exp(-max(-vPos.z - 60., 0.) / 1250.)) * uDepth);
  oColour = c * uFade;
}`],

  shade: [`${EYE}${NET}
uniform vec2 uSun; out vec2 vAt; out float vHigh;
void main() { sew(); vAt = aAt; vHigh = P.z; vec2 p = P.xy + uSun * max(P.z, 0.); gl_Position = vec4(p.x / uView.x, -p.y / uView.y, 0., 1.); }`, `${COAT}
uniform float uFade; in vec2 vAt; in float vHigh; out vec4 oColour;
void main() {
  if (vHigh < .4) discard; vec2 uv = uBox.xy + vAt * uBox.zw, dx = dFdx(uv), dy = dFdy(uv); float soft = 1. + vHigh * .055, a = 0., lod = log2(max((length(dx) + length(dy)) * .5 * uTexels * soft * .55, 1.));
  for (int i = 0; i < 12; i++) a += textureLod(uCoat, vec3(uv + (dx * DISC[i].x + dy * DISC[i].y) * soft, uLayer), lod).a;
  oColour = vec4(1. - a / 12. * uFade * .62 * smoothstep(.4, 14., vHigh) * exp(-vHigh / 430.));
}`],

  picture: [`${EYE}
in vec2 aAt; uniform vec3 uSpot, uX, uY; uniform vec2 uSize; uniform float uGrow; out vec2 vAt;
void main() { vec2 a = (aAt - .5) * (uSize + uGrow * 2.) / uSize; vAt = a * uSize; gl_Position = place(uSpot + uX * a.x + uY * a.y); }`, `
uniform sampler2D uPicture, uShade; uniform vec2 uSize, uCanvas; uniform vec3 uTint; uniform float uGrow, uFade, uDpr; in vec2 vAt; out vec4 oColour;
void main() {
  vec2 d = abs(vAt) - uSize * .5;
  if (uGrow > 0.) { vec2 s = smoothstep(uGrow, -uGrow, d); oColour = vec4(0., 0., 0., s.x * s.y * uFade); return; }        // the soft shadow behind it
  vec2 at = gl_FragCoord.xy / uCanvas, e = 1.5 / vec2(textureSize(uShade, 0)); float shade = 0.;
  for (int i = 0; i < 9; i++) shade += texture(uShade, at + e * (vec2(i % 3, i / 3) - 1.)).r;
  float a = clamp(.5 - max(d.x, d.y) * uDpr, 0., 1.);
  oColour = vec4(texture(uPicture, vAt / uSize + .5).rgb * uTint * mix(vec3(.30, .37, .47), vec3(1), shade / 9.), 1.) * a;
}`],

  snow: [`${EYE}
in vec2 aAt; in vec4 aFlake, aDrift; uniform float uShutter, uSnow, uMany; out vec2 vAt; out vec3 vShape;
void main() {
  vec4 a = place(aFlake.xyz), b = place(aFlake.xyz - aDrift.xyz * uShutter); vec2 p = a.xy / a.w * uView.xy, d = p - b.xy / b.w * uView.xy; float len = min(length(d), 260.); vec2 along = len > .05 ? normalize(d) : vec2(1, 0);
  float r = max(aFlake.w / a.w * .5, .55), blur = unsharp(aFlake.z) * .42, R = r + blur, half_ = len * .5 + R; vec2 q = aAt * 2. - 1.;
  vAt = vec2(q.x * half_, q.y * R); vShape = vec3(len * .5, R, clamp(r / R, .12, 1.));
  float seen = smoothstep(0., .04, uSnow - float(gl_InstanceID) / uMany) * smoothstep(${'uView.z * .9'}, ${'uView.z * .62'}, aFlake.z) * smoothstep(-2300., -900., aFlake.z);
  vShape.z = pow(vShape.z, 1.25) * pow(2. * R / (2. * R + len), .55) * seen * aDrift.w;
  gl_Position = seen > 0. ? vec4((p - along * len * .5 + along * vAt.x + vec2(-along.y, along.x) * vAt.y) / uView.xy * a.w, a.z, a.w) : vec4(2, 2, 2, 1);
}`, `
uniform vec3 uTint; uniform float uFade; in vec2 vAt; in vec3 vShape; out vec4 oColour;
void main() { float d = length(vec2(max(abs(vAt.x) - vShape.x, 0.), vAt.y)) / vShape.y; oColour = vec4(uTint, 1.) * smoothstep(1., .25, d) * vShape.z * uFade; }`],

  air: [`
in vec2 aAt; out vec2 vAt; void main() { vAt = aAt * 2. - 1.; gl_Position = vec4(vAt, 0., 1.); }`, `
uniform sampler2D uNoise, uShade; uniform vec4 uView; uniform float uPart, uDusk, uVeil, uSpin, uSpin2, uTime, uPage; in vec2 vAt; out vec4 oColour;
float drifts(vec2 q, float spin, float wall) {                                         // snow blown along the wall of a huge turning cylinder
  float D = uView.z, R = D * wall, a = q.x * q.x + D * D, s = sqrt(max(D * D * D * D - a * (D * D - R * R), 0.)), t = (wall < 1. ? D * D - s : D * D + s) / a, x = q.x * t, z = D - D * t;
  float turn = atan(x, wall < 1. ? z : -z) * (wall < 1. ? 1. : -1.), y = q.y * t / D; vec2 p = vec2(turn * .42 - spin, y * .9 + turn * .10);
  float n = texture(uNoise, p * vec2(.8, 1.5)).r * .55 + texture(uNoise, p * vec2(1.7, 4.2) + vec2(-spin * .5, .37)).g * .30 + texture(uNoise, p * vec2(3.6, 11.) - vec2(spin * .9, .11)).r * .15; return n;
}
void main() {
  vec2 q = vAt * uView.xy * vec2(1, -1); float r = length(vAt * vec2(.86, 1.));
  if (uPart < .5) {
    float n = drifts(q, -uSpin * .55, 1.35); vec3 dusk = mix(vec3(.62, .69, .765), vec3(.255, .315, .385), smoothstep(.0, 1.45, r + .18 * vAt.y)) ; dusk += vec3(.20, .21, .22) * smoothstep(.42, .80, n) * (1. - .35 * r);
    dusk += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
    float shade = texture(uShade, vAt * .5 + .5).r; oColour = vec4(mix(vec3(1) * mix(vec3(1), mix(vec3(.62, .66, .71), vec3(1), shade), uPage), dusk, uDusk), 1.); return;
  }
  float n = drifts(q, uSpin2, .62), thick = clamp((n - 1.02 + uVeil * 1.18) * 2.6, 0., 1.) * smoothstep(0., .1, uVeil), dark = uDusk * .42 * smoothstep(.62, 1.5, r);
  vec3 snow = mix(vec3(.80, .845, .89), vec3(.965, .98, .995), clamp(n * 1.5 - .15, 0., 1.)); snow = mix(vec3(1), snow, uDusk); float a = max(thick, dark * (1. - thick));
  oColour = vec4(snow * thick, a);
}`],
};

function program(gl, [vs, fs]) {
  const p = gl.createProgram(), head = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';
  for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(kind); gl.shaderSource(s, head + text); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
  ['aAt', 'aFlake', 'aDrift'].forEach((name, i) => gl.bindAttribLocation(p, i, name)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('storm: ' + gl.getAttachedShaders(p).map(x => gl.getShaderInfoLog(x)).join(' ') + gl.getProgramInfoLog(p)); return p;
}

/* soft clouds in red and green, the slopes of small creases in blue and alpha. It repeats without a seam. */
function noise() {
  const N = 256, out = new Uint8Array(N * N * 4), high = new Float32Array(N * N);
  const layer = (cells, seed) => { const grid = Float32Array.from({ length: cells * cells }, (_, i) => { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); });
    return (x, y) => { const fx = x / N * cells, fy = y / N * cells, ix = Math.floor(fx), iy = Math.floor(fy), u = smooth(fx - ix), v = smooth(fy - iy), at = (a, b) => grid[(b % cells) * cells + a % cells]; return mix(mix(at(ix, iy), at(ix + 1, iy), u), mix(at(ix, iy + 1), at(ix + 1, iy + 1), u), v); }; };
  const cloud = (first, seed) => { const l = [0, 1, 2, 3, 4].map(k => layer(first << k, seed + k)); return (x, y) => l.reduce((sum, f, k) => sum + f(x, y) * .5 ** (k + 1), 0) / .969; };
  const a = cloud(4, 1), b = cloud(6, 9), c = [layer(7, 21), layer(15, 22), layer(31, 23)];
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) { out[i * 4] = clamp((a(x, y) - .5) * 1.7 + .5, 0, 1) * 255; out[i * 4 + 1] = clamp((b(x, y) - .5) * 1.7 + .5, 0, 1) * 255; high[i] = c.reduce((s, f, k) => s + (1 - Math.abs(2 * f(x, y) - 1)) * [.6, .3, .1][k], 0); }
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) { out[i * 4 + 2] = clamp(127.5 + (high[y * N + (x + 1) % N] - high[y * N + (x + N - 1) % N]) * 900, 0, 255); out[i * 4 + 3] = clamp(127.5 + (high[(y + 1) % N * N + x] - high[(y + N - 1) % N * N + x]) * 900, 0, 255); }
  return out;
}

async function bitmap(src, longest) {   // decoded and shrunk away from the page's own thread, so nothing stutters
  let from = src; if (typeof src === 'string') { if (/^data:image\/svg/.test(src)) { from = new Image(); from.src = src; await from.decode(); } else from = await (await fetch(src)).blob(); }
  let w = from.naturalWidth || from.width, h = from.naturalHeight || from.height; if (!w) { const probe = await createImageBitmap(from); w = probe.width; h = probe.height; if (Math.max(w, h) <= longest) return probe; probe.close(); }
  const k = Math.min(1, longest / Math.max(w, h)); return createImageBitmap(from, { resizeWidth: Math.max(1, Math.round(w * k)), resizeHeight: Math.max(1, Math.round(h * k)), resizeQuality: 'high' });
}

const SHEET = 512, SHARP = 832, SPARE = 8, FLAKES = 2600, MOST = 44;   // sizes of the clothes sheets, and how much can fly at once

return class Storm {
  static most = MOST;
  constructor(canvas) {
    this.canvas = canvas; const gl = this.gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: true, powerPreference: 'high-performance' }); if (!gl) throw new Error('no webgl2');
    this.t = 0; this.last = 0; this.raf = 0; this.dt = 1 / 60; this.waits = []; this.tweens = []; this.pieces = []; this.flying = []; this.slow = 0; this.count = 0;
    Object.assign(this, { dusk: 0, wind: 0, veil: 0, snow: .03, out: 0, page: 0, squeeze: 1, spin: 0, spin2: 0, push: 0, hush: 1, depth: 1, solid: false, picture: null });
    this.programs = Object.fromEntries(Object.entries(SHADERS).map(([k, s]) => [k, program(gl, s)])); this.setup(); this.resize();
    this.onSize = () => this.resize(); addEventListener('resize', this.onSize);
  }

  setup() {
    const gl = this.gl, buffer = (data, use = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); return b; };
    // the mesh every garment is drawn with: finer than the net, with a margin
    const nx = 34, ny = 40, m = .15, at = [], tri = []; for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) at.push(x / nx * (1 + 2 * m) - m, y / ny * (1 + 2 * m) - m);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = y * (nx + 1) + x, b = a + nx + 1; tri.push(a, b, a + 1, a + 1, b, b + 1); } this.triangles = tri.length;
    const array = fill => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fill(); gl.bindVertexArray(null); return v; }, corners = buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])), mesh = buffer(new Float32Array(at));
    this.mesh = array(() => { gl.bindBuffer(gl.ARRAY_BUFFER, mesh); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tri), gl.STATIC_DRAW); });
    this.square = array(() => { gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); });
    this.flakes = new Float32Array(FLAKES * 8); this.flakeBuffer = buffer(this.flakes, gl.DYNAMIC_DRAW);
    this.flurry = array(() => { gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, this.flakeBuffer); for (const i of [1, 2]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 1) * 16); gl.vertexAttribDivisor(i, 1); } });
    const texture = (kind, set) => { const t = gl.createTexture(); gl.bindTexture(kind, t); set(); return t; }, how = (kind, small, wrap) => { gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, small); gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, small === gl.NEAREST ? gl.NEAREST : gl.LINEAR); gl.texParameteri(kind, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(kind, gl.TEXTURE_WRAP_T, wrap); };
    this.noise = texture(gl.TEXTURE_2D, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise()); gl.generateMipmap(gl.TEXTURE_2D); how(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT); });
    this.rows = (MOST + SPARE + 4) * HIGH; this.dots = new Float32Array(WIDE * this.rows * 4); this.moves = new Float32Array(WIDE * this.rows * 4);
    [this.dotsMap, this.movesMap] = [0, 1].map(() => texture(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, WIDE, this.rows); how(gl.TEXTURE_2D, gl.NEAREST, gl.CLAMP_TO_EDGE); }));
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.sheets = [[SHEET, MOST], [SHARP, SPARE]].map(([size, many]) => { const map = texture(gl.TEXTURE_2D_ARRAY, () => { gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 6, gl.RGBA8, size, size, many); how(gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE); if (aniso) gl.texParameteri(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4); }); return { size, map, next: 0, used: 0, many, stale: false }; });
    this.shadeMap = texture(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 720, 450); how(gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE); }); this.shadeBuffer = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shadeMap, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.measure = document.createElement('canvas'); this.measure.width = COLS * 6; this.measure.height = ROWS * 6; this.look = this.measure.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < FLAKES; i++) this.fresh(i, true);
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; this.W = w; this.H = h; this.far = Math.max(h * 1.33, 760); this.dpr = Math.min(devicePixelRatio || 1, 2) * this.hush; this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.rx = w * .5; this.rz = Math.min(this.far * .40, Math.max(w * .34, 230));
  }

  /* ---------- pictures of the clothes ---------- */
  /* piece: { id, src, w, h (cm), kind: 'top' | 'trousers' | 'shoes' | …, soft: 0..1 } */
  async dress(piece, sharp = false) {
    const sheet = this.sheets[+sharp]; const bmp = await bitmap(piece.src, sharp ? 720 : Math.round(SHEET * .88)); if (!this.gl) return null; const gl = this.gl, layer = sheet.next++ % sheet.many, again = layer < sheet.used, S = sheet.size, x = Math.round((S - bmp.width) / 2), y = Math.round((S - bmp.height) / 2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, sheet.map); sheet.used = Math.max(sheet.used, layer + 1); if (again) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, S, S, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(S * S * 4));
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, layer, bmp.width, bmp.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp); sheet.stale = true;
    const skin = { sheet, layer, box: [x / S, y / S, bmp.width / S, bmp.height / S] }; if (!piece.thread) this.cut(piece, bmp); bmp.close(); if (sharp) piece.sharp = skin; else { piece.skin = skin; this.pieces.push(piece); } return piece;
  }
  sharpen(list) { this.sheets[1].next = 0; return Promise.all([...new Set(list)].map(p => this.dress(p, true))); }   // full size, for the few that end up on the page

  cut(piece, bmp) {   // where there is cloth, and where there are only gaps between sleeves or legs
    const g = this.look, w = COLS * 6, h = ROWS * 6; g.clearRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h); const px = g.getImageData(0, 0, w, h).data, at = (u, v) => px[(clamp(Math.floor(v * h), 0, h - 1) * w + clamp(Math.floor(u * w), 0, w - 1)) * 4 + 3] / 255;
    const spot = i => [AT_X[i] + .5, AT_Y[i] + .5], near = [[0, 0], [.04, 0], [-.04, 0], [0, .035], [0, -.035]];
    piece.cover = Float32Array.from({ length: DOTS }, (_, i) => { const [u, v] = spot(i); return Math.max(.12, near.reduce((s, [a, b]) => s + at(u + a, v + b), 0) / 5); });
    piece.thread = Float32Array.from(THREADS, ([a, b, firm]) => { const [u, v] = spot(a), [m, n] = spot(b); let there = 0; for (let k = 0; k <= 6; k++) there += at(mix(u, m, k / 6), mix(v, n, k / 6)) > .4; return firm * (there >= 5 ? 1 : .1); });
    piece.length = Float32Array.from(THREADS, ([a, b]) => Math.hypot((AT_X[a] - AT_X[b]) * piece.w, (AT_Y[a] - AT_Y[b]) * piece.h));
    piece.stiff = piece.kind === 'shoes' || piece.kind === 'other'; piece.dome = Float32Array.from({ length: DOTS }, (_, i) => piece.cover[i] * .16 * Math.min(piece.w, piece.h) * Math.cos(AT_X[i] * 2.4) * Math.cos(AT_Y[i] * 2.4));
    piece.hold = Float32Array.from({ length: DOTS }, (_, i) => piece.kind === 'trousers' ? smooth(1 - (AT_Y[i] + .5) / .2) : smooth(1 - Math.hypot(AT_X[i] / .36, (AT_Y[i] + .42) / .3)));
  }

  setPicture(source, w, h) {
    const gl = this.gl; if (this.pictureMap) gl.deleteTexture(this.pictureMap); this.pictureMap = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.pictureMap); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.picture = { x: 0, y: 0, w, h, lift: 0, fade: 1, sway: 0 };
  }

  /* ---------- time ---------- */
  until(t) { return new Promise(done => this.waits.push([t, done])); }
  wait(seconds) { return this.until(this.t + seconds); }
  to(key, value, seconds, delay = 0, ease = smooth, on = this) { this.tweens.push({ on, key, value, t0: this.t + delay, seconds, ease, from: null }); }
  start() { if (this.raf || !this.gl) return; this.last = performance.now(); this.loop(); }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  loop() { this.raf = requestAnimationFrame(now => { this.raf = 0; const gap = now - this.last; this.last = now; if (!window.INSPO_TEST?.still) { this.pace(gap); this.frame(clamp(gap / 1000, 1 / 240, 1 / 30)); } if (this.gl) this.loop(); }); }
  pace(gap) {   // if this computer cannot keep up, draw a little coarser
    if (gap > 200) return; this.slow = mix(this.slow || gap, gap, .06); if (++this.count > 40 && this.slow > 21 && this.dpr > 1) { this.hush *= .8; this.count = 0; this.slow = 0; this.resize(); }
  }

  /* ---------- the weather ---------- */
  gusts() {
    const t = this.t, g = .5 + .5 * Math.sin(t * .83 + 1.7 * Math.sin(t * .31)), h = .5 + .5 * Math.sin(t * 2.13 + 2.1 * Math.sin(t * .47 + 1)); this.gust = this.wind * (.74 + .42 * g * g + .22 * h * g);
    this.spin += this.dt * .115 * (this.gust + this.out * 2.4); this.spin2 += this.dt * .30 * (this.gust + this.out * 3.2); this.sideX = this.gust * 60 * Math.sin(t * .57 + .8); this.sideY = this.gust * 46 * Math.sin(t * .71 + 2.6);
    if (this.picture) this.picture.sway = this.picture.lift * this.gust * (.055 * Math.sin(t * .83) + .025 * Math.sin(t * 1.9 + 1)); this.leanX = this.wind * (26 * Math.sin(t * .43) + 14 * Math.sin(t * 1.07 + 1)); this.leanZ = this.wind * (30 * Math.sin(t * .37 + 2) - 70);
  }
  fresh(i, first) {   // a new flake
    const f = this.flakes, k = i * 8, big = Math.random() ** 3, W = this.W || 1440, H = this.H || 900; f[k] = rand(-1, 1) * W * 1.1; f[k + 1] = first ? rand(-1, 1) * H * .95 : -H * rand(.75, .95); f[k + 2] = mix(-1500, 760, Math.random() ** .8); f[k + 3] = 1.6 + 4.2 * big; f[k + 4] = f[k + 5] = f[k + 6] = 0; f[k + 7] = rand(.45, 1);
  }
  snowfall(dt) {
    const f = this.flakes, many = Math.ceil(clamp(this.snow + .05, 0, 1) * FLAKES), t = this.t, g = this.gust, out = this.out, { rx, rz, leanX, leanZ } = this, calm = 1 - Math.min(1, this.wind), ease = 1 - Math.exp(-dt * mix(6, 1.6, calm)), X = this.W * 1.25, Y = this.H * 1.02;
    for (let i = 0, k = 0; i < many; i++, k += 8) {
      const x = f[k], y = f[k + 1], z = f[k + 2], s = f[k + 7] * 60, nx = (x - leanX) / rx, nz = (z - leanZ) / rz, r = Math.sqrt(nx * nx + nz * nz) + .05, w = 1.85 * g / (.42 + .62 * r), a = y * .006 + t * 1.3 + s, b = x * .005 - t * 1.1 + s;
      let u = nz * w * rx + this.sideX + g * 150 * Math.sin(a) + calm * 12 * Math.sin(t * .6 + s), v = 34 + 7 * f[k + 3] + g * (70 + 170 * Math.sin(b + z * .003) - 190 * Math.exp(-r * r * 1.6)) + this.sideY, q = -nx * w * rz + g * 120 * Math.sin(a - b);
      if (out) { u = mix(u, 2700, out); v = mix(v, -260 + 200 * Math.sin(a), out); q = mix(q, 420, out); }
      f[k + 4] += (u - f[k + 4]) * ease; f[k + 5] += (v - f[k + 5]) * ease; f[k + 6] += (q - f[k + 6]) * ease; f[k] = x + f[k + 4] * dt; f[k + 1] = y + f[k + 5] * dt; f[k + 2] = z + f[k + 6] * dt;
      if (f[k] > X) f[k] -= 2 * X; else if (f[k] < -X) f[k] += 2 * X; if (f[k + 2] > this.far * .92) f[k + 2] -= this.far * .92 + 1500; else if (f[k + 2] < -1700) f[k + 2] += 2400; if (f[k + 1] > Y) { f[k + 1] = -Y; f[k] = rand(-1, 1) * X; } else if (f[k + 1] < -Y * 1.15) f[k + 1] = Y;
    }
  }

  /* ---------- where every garment is going ---------- */
  steer(g, dt) {
    const t = this.t, s = g.seed, wind = this.gust;
    if (g.mode === 'drift') {   // before the storm: hardly there, sinking slowly
      const ease = 1 - Math.exp(-dt * 1.2); g.vx += (9 * Math.sin(t * .4 + s) - g.vx) * ease; g.vy += (g.sink - g.vy) * ease; g.vz += (0 - g.vz) * ease; g.vyaw = .22 * Math.cos(t * .33 + s); g.vpitch = .14 * Math.cos(t * .41 + s * 2) - g.pitch * .3; g.vroll = .10 * Math.cos(t * .27 + s * 3);
      if (g.y > this.H * .5 * (1 - g.z / this.far) + 230) { g.y = -this.H * .5 * (1 - g.z / this.far) - 230; g.lay(); }
    } else if (g.mode === 'whirl') {
      const lane = g.lane * this.squeeze * (1 + .13 * Math.sin(t * .37 + s * 5)) + g.enter, nx = (g.x - this.leanX) / this.rx, nz = (g.z - this.leanZ) / this.rz, r = Math.hypot(nx, nz) || .01, w = 1.55 * g.pace * wind / (.34 + .66 * r), hold = (lane - r) * 1.9;
      const y = (g.level + .22 * Math.sin(t * .53 + s * 3)) * this.H * .36 + g.z * .30, u = nz * w * this.rx + nx / r * hold * this.rx + this.sideX, q = -nx * w * this.rz + nz / r * hold * this.rz, v = (y - g.y) * 1.5 + this.sideY + wind * 90 * Math.sin(t * 1.21 + s * 2), ease = 1 - Math.exp(-dt * 3.4);
      g.vx += (u - g.vx) * ease; g.vy += (v - g.vy) * ease; g.vz += (q - g.vz) * ease; g.enter *= Math.exp(-dt * .95 * Math.min(1, wind));
      if (t > g.turnAt) { g.spin += pick([-1, 1]) * TAU; g.turnAt = t + rand(4, 11); }                      // now and then one goes right round
      const yaw = g.spin + .85 * Math.sin(t * .71 * g.pace + s) + .42 * Math.sin(t * 1.83 + s * 2), pitch = .46 * Math.sin(t * .93 + s * 3) + .22 * Math.sin(t * 2.2 + s), roll = -clamp(g.vx / 900, -1, 1) * .8 + g.lead + .5 * Math.sin(t * .62 + s * 4);   // the hem trails behind
      g.vyaw += ((yaw - g.yaw) * 9 - g.vyaw * 4.6) * dt; g.vpitch += ((pitch - g.pitch) * 9 - g.vpitch * 4.6) * dt; g.vroll += ((roll - g.roll) * 7 - g.vroll * 4.2) * dt;
      if (g.piece.stiff) { g.yaw = clamp(g.yaw - g.spin, -.5, .5) + g.spin; g.pitch = clamp(g.pitch, -.45, .45); }
    } else if (g.mode === 'hover') {   // chosen: the wind lets go of it, just before it comes down
      const ease = 1 - Math.exp(-dt * 2.2); g.vx += (24 * Math.sin(t * .8 + s) - g.vx) * ease; g.vy += (18 * Math.sin(t * 1.1 + s * 2) - g.vy) * ease; g.vz += (-g.vz) * ease;
      g.vyaw += ((.42 * Math.sin(t * .9 + s) - g.yaw) * 5 - g.vyaw * 3) * dt; g.vpitch += ((.24 * Math.sin(t * 1.2 + s * 2) - g.pitch) * 5 - g.vpitch * 3) * dt; g.vroll += ((.20 * Math.sin(t * .7 + s * 3) - g.roll) * 5 - g.vroll * 3) * dt;
    } else if (g.mode === 'leave') {
      if (g.firm > .001) { g.firm *= Math.exp(-dt * 7); for (let i = 0; i < DOTS; i++) g.flat[i] *= Math.exp(-dt * 11); }
      const ease = 1 - Math.exp(-dt * 3.6), k = g.away ??= { x: rand(2100, 3000), y: rand(-900, 340), z: rand(-400, 330) }; g.vx += (k.x - g.vx) * ease; g.vy += (k.y - g.vy) * ease; g.vz += (k.z - g.vz) * ease; g.vroll += (rand(-1, 1) * 30 - g.vroll * 1.2) * dt; g.vyaw += (3 * Math.sin(s) - g.vyaw) * dt * 2; g.vpitch += (2 * Math.cos(s) - g.vpitch) * dt * 2;
      if (g.x > (this.W * .5 + 420) * (1 - g.z / this.far) + 60 || g.z > this.far * .94) g.gone = true;
    } else if (g.mode === 'land') return this.land(g, dt);
    g.x += g.vx * dt; g.y += g.vy * dt; g.z = Math.min(g.z + g.vz * dt, this.far * .8); g.yaw += g.vyaw * dt; g.pitch += g.vpitch * dt; g.roll += g.vroll * dt;
  }

  /* a garment appears: 'drift' sinks slowly far away, 'whirl' is swept in from behind, 'rest' already lies on the page */
  send(piece, scale, mode, spot) {
    const g = new Garment(piece, scale); g.mode = mode; g.yaw = rand(-.8, .8); g.pitch = rand(-.4, .4); g.roll = rand(-.7, .7);
    if (mode === 'drift') { g.z = rand(-1250, -420); const k = 1 - g.z / this.far; g.x = pick([-1, 1]) * rand(.25, .5) * this.W * k; g.y = rand(-.6, .5) * this.H * k; g.sink = rand(18, 32); g.vy = g.sink; }
    if (mode === 'whirl') { const a = rand(Math.PI * 1.02, Math.PI * 1.98); g.enter = rand(.7, 1.3); const r = g.lane + g.enter; g.x = Math.cos(a) * r * this.rx; g.z = Math.sin(a) * r * this.rz; g.y = g.level * this.H * .36; g.vx = 300; g.fade = 0; this.to('fade', 1, .8, 0, smooth, g); }
    if (mode === 'rest') { g.x = spot.x; g.y = spot.y; g.yaw = g.pitch = g.roll = 0; g.flat.fill(1); g.firm = 1; }
    g.lay(); this.flying.push(g); return g;
  }
  sweep() { for (const g of this.flying) if (g.mode === 'drift') { g.enter = Math.hypot(g.x / this.rx, g.z / this.rz) - g.lane; g.mode = 'whirl'; } }   // the wind takes the ones that were only drifting

  /* one unbroken glide from wherever it is, at the speed it has, to lying still on the page */
  land(g, dt) {
    const L = g.path, k = clamp((this.t - L.t0) / L.seconds, 0, 1), k2 = k * k, k3 = k2 * k, h1 = 2 * k3 - 3 * k2 + 1, h2 = (k3 - 2 * k2 + k) * L.seconds, h3 = 1 - h1, was = [g.x, g.y, g.z];
    for (const [key, a, v, b] of L.keys) g[key] = h1 * a + h2 * v + h3 * b; if (g.z < 0) g.z = 0;
    g.vx = (g.x - was[0]) / dt; g.vy = (g.y - was[1]) / dt; g.vz = (g.z - was[2]) / dt; g.scale = mix(L.scale0, L.scale1, smooth(k)); g.firm = smooth((k - .30) / .62); const late = (this.t - L.t0) / L.seconds;
    for (let i = 0; i < DOTS; i++) g.flat[i] = smooth((late - .80 - .17 * (AT_Y[i] + .5) - .05 * Math.abs(AT_X[i])) / .16); if (late > 1.16) { g.mode = 'rest'; g.flat.fill(1); }
  }
  settle(g, spot, seconds, scale) {   // spot: the middle of its place on the page
    const near = a => Math.round(a / TAU) * TAU; g.mode = 'land'; g.fade = 1;
    g.path = { t0: this.t, seconds, scale0: g.scale, scale1: scale, keys: [['x', g.x, g.vx, spot.x], ['y', g.y, g.vy, spot.y], ['z', g.z, g.vz, 0], ['yaw', g.yaw, g.vyaw, near(g.yaw)], ['pitch', g.pitch, g.vpitch, near(g.pitch)], ['roll', g.roll, g.vroll, near(g.roll)]] };
  }

  /* ---------- one frame ---------- */
  frame(dt) {
    if (!this.gl) return; const was = this.dt; this.dt = dt; this.t += dt; const t = this.t;
    for (const w of [...this.tweens]) { if (t < w.t0 || w.over) continue; if (w.from == null) { w.from = w.on[w.key]; for (const o of this.tweens) if (o !== w && o.on === w.on && o.key === w.key && o.from != null) o.over = true; } const k = w.seconds ? Math.min(1, (t - w.t0) / w.seconds) : 1; w.on[w.key] = mix(w.from, w.value, w.ease(k)); if (k === 1) w.over = true; } this.tweens = this.tweens.filter(w => !w.over);
    this.gusts(); this.snowfall(dt);
    for (const g of this.flying) { this.steer(g, dt); if (g.mode !== 'rest') g.blow(dt, was, t, g.mode === 'land' ? this.gust * (1 - g.firm) + .25 : Math.max(this.gust, .05) + this.out, g.mode === 'land'); let z = 0; for (let k = 2; k < DOTS * 3; k += 21) z += g.p[k]; g.sort = z; }
    this.flying = this.flying.filter(g => !g.gone); this.draw();
    const due = this.waits.filter(w => t >= w[0]); if (due.length) { this.waits = this.waits.filter(w => t < w[0]); for (const w of due) w[1](); }
  }

  set(p, values) {
    const gl = this.gl, names = p.names ??= new Map();
    for (const [name, v] of Object.entries(values)) {
      let u = names.get(name); if (!u) { u = { at: gl.getUniformLocation(p, name), kind: /^(uDots|uMoves|uCoat|uNoise|uShade|uPicture|uRow)$/.test(name) ? 'i' : 'f' }; names.set(name, u); } if (!u.at) continue;
      if (u.kind === 'i') gl.uniform1i(u.at, v); else if (typeof v === 'number') gl.uniform1f(u.at, v); else gl[`uniform${v.length}fv`](u.at, v);
    }
  }

  draw() {
    const gl = this.gl, { programs: P, dusk, W, H, t } = this, list = this.flying.slice().sort((a, b) => a.sort - b.sort), shutter = clamp(this.dt, 1 / 90, 1 / 50) * .62;
    for (const s of this.sheets) if (s.stale) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, s.map); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); s.stale = false; }
    list.forEach((g, i) => { g.row = i * HIGH; g.write(this.dots, this.moves, g.row, this.dt); });
    const bind = (unit, kind, map) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, map); };
    if (list.length) for (const [map, data] of [[this.dotsMap, this.dots], [this.movesMap, this.moves]]) { bind(0, gl.TEXTURE_2D, map); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIDE, list.length * HIGH, gl.RGBA, gl.FLOAT, data); }
    bind(0, gl.TEXTURE_2D, this.dotsMap); bind(1, gl.TEXTURE_2D, this.movesMap); bind(3, gl.TEXTURE_2D, this.noise); bind(5, gl.TEXTURE_2D, this.pictureMap || this.noise);
    const shake = this.wind * .9, eye = { uView: [W / 2, H / 2, this.far, this.push], uEye: [shake * (5 * Math.sin(t * .9) + 3 * Math.sin(t * 2.3 + 1)), shake * (4 * Math.sin(t * 1.1 + 2) + 2 * Math.sin(t * 2.9)), shake * .0035 * Math.sin(t * .77 + 1)], uFocus: [7, 11] };
    const coat = (p, g) => { const skin = g.piece.sharp || g.piece.skin; bind(2, gl.TEXTURE_2D_ARRAY, skin.sheet.map); this.set(p, { uRow: g.row, uLayer: skin.layer, uTexels: skin.sheet.size, uBox: skin.box }); };

    // 1. the shadows that fall on the picture, and on the page while the clothes land
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer); gl.viewport(0, 0, 720, 450); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    if (this.picture || this.page) { gl.useProgram(P.shade); gl.bindVertexArray(this.mesh); this.set(P.shade, { ...eye, uDots: 0, uMoves: 1, uCoat: 2, uSun: [.26, .40] }); for (const g of list) if (g.z > -60 && g.mode !== 'rest' && g.mode !== 'drift') { coat(P.shade, g); this.set(P.shade, { uFade: g.fade }); gl.drawElements(gl.TRIANGLES, this.triangles, gl.UNSIGNED_SHORT, 0); } }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); bind(4, gl.TEXTURE_2D, this.shadeMap); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // 2. the sky
    const air = part => { gl.useProgram(P.air); gl.bindVertexArray(this.square); this.set(P.air, { uNoise: 3, uShade: 4, uView: eye.uView, uPart: part, uDusk: dusk, uVeil: this.veil, uSpin: this.spin, uSpin2: this.spin2, uTime: t, uPage: this.page }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    if (this.solid) air(0);

    // 3. the clothes from the back to the front, with the picture where it belongs. Each one twice: first the cloth itself, then its soft edges
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); const tint = [mix(1, .80, dusk), mix(1, .865, dusk), mix(1, .955, dusk)].map(c => c * (1 + .05 * dusk * Math.sin(t * 1.9) * this.gust)), haze = [mix(1, .565, dusk), mix(1, .635, dusk), mix(1, .71, dusk)]; let hung = !this.picture;
    const hang = () => {
      hung = true; const q = this.picture, a = q.sway, sx = Math.sin(a * .8), x = [q.w * Math.cos(a), q.w * Math.sin(a * .35), -q.w * Math.sin(a)], y = [0, q.h * Math.cos(sx * .1), q.h * Math.sin(sx * .1)]; gl.useProgram(P.picture); gl.bindVertexArray(this.square); const at = { ...eye, uPicture: 5, uShade: 4, uSpot: [q.x, q.y, 0], uX: x, uY: y, uSize: [q.w, q.h], uCanvas: [this.canvas.width, this.canvas.height], uDpr: this.dpr, uTint: tint.map(c => mix(1, c, .55)) };
      if (q.lift > .003) { gl.depthMask(false); for (const [grow, down, dark] of [[46, 26, .34], [12, 6, .22]]) { this.set(P.picture, { ...at, uSpot: [q.x, q.y + down, -1], uGrow: grow, uFade: dark * q.lift }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } gl.depthMask(true); }
      this.set(P.picture, { ...at, uGrow: 0, uFade: q.fade }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const wear = g => {
      gl.useProgram(P.cloth); gl.bindVertexArray(this.mesh); coat(P.cloth, g); this.set(P.cloth, { ...eye, uDots: 0, uMoves: 1, uCoat: 2, uNoise: 3, uSize: [g.piece.w * g.scale, g.piece.h * g.scale], uShutter: shutter, uDpr: this.dpr, uTint: tint, uHaze: haze, uDepth: this.depth, uDusk: dusk, uTuck: g.tuck, uSeed: g.seed, uFade: g.fade });
      for (const part of [0, 1]) { gl.depthMask(!part); this.set(P.cloth, { uPart: part }); gl.drawElements(gl.TRIANGLES, this.triangles, gl.UNSIGNED_SHORT, 0); } gl.depthMask(true);
    };
    const laid = list.filter(g => g.order != null); for (const g of list) { if (g.order != null) continue; if (!hung && g.sort > 0) hang(); wear(g); } if (!hung) hang();
    for (const g of laid.sort((a, b) => a.order - b.order)) { gl.clear(gl.DEPTH_BUFFER_BIT); wear(g); }

    // 4. the snow, and the blowing drifts in front of everything
    if (this.snow > .001) { gl.bindBuffer(gl.ARRAY_BUFFER, this.flakeBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.flakes); gl.useProgram(P.snow); gl.bindVertexArray(this.flurry); gl.depthMask(false); this.set(P.snow, { ...eye, uShutter: shutter * 1.5, uSnow: this.snow, uMany: FLAKES, uTint: [mix(.70, .97, dusk), mix(.77, .985, dusk), mix(.85, 1, dusk)], uFade: mix(.62, .95, dusk) }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLAKES); gl.depthMask(true); }
    gl.disable(gl.DEPTH_TEST); if (this.solid && (dusk > .002 || this.veil > .002)) air(1); gl.bindVertexArray(null);
  }

  free() {   // give everything back to the computer
    this.stop(); removeEventListener('resize', this.onSize); this.waits = []; this.flying = []; this.pieces = []; const gl = this.gl; this.gl = null; gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.width = this.canvas.height = 1;
  }
};
})();
