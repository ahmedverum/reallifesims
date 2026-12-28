/* The Inspo screen: a picture goes in, the closest outfit from the closet comes out, and a snowstorm carries the clothes in between (app/storm.js draws it).
   It knows no clothes and no owner: everything it needs comes in through `ui`, handed over by app/ui.js. */
window.Inspo = ui => {
'use strict';
const { el, doing, esc, calm, pieces, byId, srcOf, drawn, widthOf, laidOut, CARD, say } = ui;
const PARTS = ['top', 'jacket', 'trousers', 'shoes'], NTH = ['The closest you have', 'Second closest', 'Third closest'], LABEL = { top: 'Top', jacket: 'Layer', trousers: 'Trousers', shoes: 'Shoes' };
const SOFT = { 'T-shirts': 1, Shirts: 1, Knitwear: .75, Jackets: .6, Coats: .6, trousers: .72 };   // how easily the wind bends it
const root = document.documentElement, small = matchMedia('(max-width: 760px)'), test = () => window.INSPO_TEST;   // a test can put a ready answer there
const COST = 'The picture goes to OpenAI to be compared with your clothes. That costs about 1 US cent.';

el.innerHTML = `<div class="inspo-ask">
    <div class="drop"><div><h1>Drop a picture here</h1><p class="quiet">or paste a screenshot</p><span class="btn plain">Choose a picture</span></div><input type="file" accept="image/*" aria-label="Choose a picture"></div>
    <p class="quiet" aria-live="polite"></p>
  </div>
  <div class="detail" hidden><div class="stage pair"><div class="inspo-picture"></div><div class="inspo-card"></div></div><div class="info"></div></div>`;
const $ = sel => el.querySelector(sel), ask = $('.inspo-ask'), line = $('.inspo-ask > p'), result = $('.detail'), pair = $('.pair'), info = $('.info');

let here = false, picture = null, job = null, matches = [], at = 0, S = null, turn = 0, resting = 0;   // turn goes up whenever what is running no longer counts

/* ================= the picture ================= */
async function take(file) {
  if (!file || job) return; if (!enough()) return showAsk(); let img; try { img = await createImageBitmap(file); } catch { return say('That picture does not open here. Take a screenshot of it and paste that.'); }
  const k = Math.min(1, 1024 / Math.max(img.width, img.height)); picture = document.createElement('canvas'); picture.width = Math.max(1, Math.round(img.width * k)); picture.height = Math.max(1, Math.round(img.height * k));
  const g = picture.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, picture.width, picture.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, picture.width, picture.height); img.close(); begin();
}
const fileIn = data => [...data?.files || []].find(f => f.type.startsWith('image/')) || [...data?.items || []].find(i => i.type.startsWith('image/'))?.getAsFile();
$('input').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
addEventListener('paste', e => { if (!here || e.target.closest?.('input, textarea')) return; const f = fileIn(e.clipboardData); if (f) take(f); else say('There is no picture on the clipboard yet. Copy one, or take a screenshot.'); });
for (const name of ['dragover', 'dragleave', 'drop']) addEventListener(name, e => {
  if (!here) return; e.preventDefault(); $('.drop').classList.toggle('over', name === 'dragover'); if (name !== 'drop') return;
  const f = fileIn(e.dataTransfer); if (f) take(f); else say('That came without the picture itself. Copy the picture there and paste it here, or take a screenshot.');
});

/* ================= the question, asked through the helper ================= */
async function find() {
  if (test()?.matches) { await new Promise(r => setTimeout(r, test().after || 0)); if (test().fail) throw new Error(test().fail); return test().matches; }
  const h = await ui.helper(), added = pieces().filter(p => p.mine && p.own !== false && p.type !== 'other'); let answer;
  const body = { image: picture.toDataURL('image/jpeg', .86), added: added.map(({ id, name, type, cat, colour, fit, photo }) => ({ id, name, type, cat, colour, fit, photo })), gone: ui.gone() };
  try { answer = await (await fetch(h.url + '/match', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Room-Token': h.token }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) })).json(); }
  catch (e) { throw new Error(e.name === 'TimeoutError' ? 'This one took too long, so it was stopped. Try again.' : 'The answer did not come through. Try again.'); }
  const good = (answer.matches || []).filter(m => m && ['top', 'trousers', 'shoes'].every(k => byId.has(m[k])));
  if (!answer.ok || !good.length) throw new Error(answer.message || 'Nothing came out of this one. Try another picture.'); return good;
}

/* ================= what is on the screen ================= */
const owned = type => pieces(type).filter(p => p.own !== false), enough = () => ['top', 'trousers', 'shoes'].every(t => owned(t).length);
function showAsk(trouble) {
  result.hidden = true; ask.hidden = false; ask.classList.remove('gone'); root.classList.remove('dusk', 'snowing'); const ok = enough(); $('.drop').hidden = !ok; line.classList.toggle('quiet', ok && !trouble);
  line.innerHTML = !ok ? 'Add some clothes first: at least a top, trousers and shoes. <a class="text" href="#clothes">Add a piece</a>' : trouble ? `${esc(trouble)} <button class="text" data-do="inspoAgain">Try the same picture again</button>` : COST;
}
function showResult(quiet) {
  const m = matches[at], own = PARTS.map(k => [k, byId.get(m[k])]).filter(([, p]) => p); ask.hidden = true; result.hidden = false; $('.inspo-picture').replaceChildren(picture);
  $('.inspo-card').innerHTML = laidOut(m, { on: CARD, lazy: false }); info.innerHTML = `<h1>${NTH[at] || 'Close'}</h1><p class="prose">${esc(m.why)}</p>
    <dl class="facts">${own.map(([k, p]) => `<div><dt>${LABEL[k]}</dt><dd><a href="#piece/${esc(p.id)}">${esc(p.name)}</a></dd></div>`).join('')}</dl>
    <button class="btn wide" data-do="inspoMe">What does it look like on me?</button>
    <div class="acts"><button class="btn plain" data-do="inspoSave">Save outfit</button>${matches.length > 1 ? '<button class="text" data-do="inspoNext">Next closest</button>' : ''}<button class="text" data-do="inspoNew">Another picture</button></div>`;
  for (const c of ['wait', 'mute']) result.classList.toggle(c, !!quiet); drawSave(); fit();
}
const drawSave = () => { const b = $('[data-do=inspoSave]'); if (b) { b.disabled = ui.saved(matches[at]); b.textContent = b.disabled ? 'Saved' : 'Save outfit'; } };
function fit() {   // the picture and the outfit side by side, both as high as they can be
  if (result.hidden || !picture) return; const gap = small.matches ? 14 : 56; pair.style.gap = gap + 'px';
  const h = Math.floor(Math.min(small.matches ? 1e4 : pair.clientHeight, (pair.clientWidth - gap) / (picture.width / picture.height + CARD.w / CARD.h))); pair.style.setProperty('--h', h + 'px'); picture.style.width = Math.round(h * picture.width / picture.height) + 'px';
}
addEventListener('resize', () => { if (here) fit(); });

doing.inspoAgain = () => { if (!job) begin(); };
doing.inspoSave = () => { if (ui.save(matches[at])) drawSave(); };
doing.inspoMe = () => ui.onMe(matches[at]);
doing.inspoNew = () => { turn++; matches = []; picture = null; showAsk(); quiet(); };
doing.inspoNext = () => { if (!busy) next(); };

/* ================= the storm ================= */
const spriteFile = () => window.SPRITES ? null : new Promise(done => { const s = document.createElement('script'); s.src = 'my/sprites.js'; s.onload = s.onerror = done; document.head.append(s); });
async function clean(src) {   // a photo the owner added with its plain background still there: only the garment may fly
  const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, w, h), px = data.data, go = [0, w - 1, (h - 1) * w, h * w - 1], seen = new Uint8Array(w * h), like = i => Math.abs(px[i * 4] - px[0]) + Math.abs(px[i * 4 + 1] - px[1]) + Math.abs(px[i * 4 + 2] - px[2]) < 42, back = [px[0], px[1], px[2]];
  for (let x = 0; x < w; x++) go.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) go.push(y * w, y * w + w - 1); const out = [];
  while (go.length) { const i = go.pop(); if (seen[i] || Math.abs(px[i * 4] - back[0]) + Math.abs(px[i * 4 + 1] - back[1]) + Math.abs(px[i * 4 + 2] - back[2]) >= 42) continue; seen[i] = 1; out.push(i); const x = i % w; if (x) go.push(i - 1); if (x < w - 1) go.push(i + 1); if (i >= w) go.push(i - w); if (i < w * (h - 1)) go.push(i + w); }
  for (const i of out) px[i * 4 + 3] = 0; g.putImageData(data, 0, 0); return c.toDataURL('image/webp', .9);
}
function clothOf(p) { return S.known.get(p.id) || S.known.set(p.id, { id: p.id, w: widthOf(p), h: p.cm, kind: p.type, soft: SOFT[p.cat] || SOFT[p.type] || .85 }).get(p.id); }
async function ready(list, sharp) {   // their pictures on the graphics card
  const all = await Promise.all(list.map(async p => { const c = clothOf(p); if (!c.src) { const own = srcOf(p); c.src = window.SPRITES?.[p.id] || (own.startsWith('data:image/jpeg') ? await clean(own) : own.startsWith('data:') ? own : drawn(p)); } return c; }));
  if (sharp) await S.sharpen(all); else for (const c of all) { if (!c.skin) await S.dress(c); } return all;
}
async function stage() {   // a fresh sky, or the one that is still there
  clearTimeout(resting); if (S) { S.canvas.hidden = false; S.start(); return S; } await spriteFile(); if (S || !here) return S;
  const canvas = document.createElement('canvas'); canvas.className = 'storm'; canvas.setAttribute('aria-hidden', 'true'); el.append(canvas);
  try { S = new window.Storm(canvas); } catch (e) { console.warn(e); canvas.remove(); return null; } S.known = new Map(); if (test()) test().storm = S; S.start(); return S;
}
const fold = () => { clearTimeout(resting); if (!S) return; const c = S.canvas; S.free(); c.remove(); S = null; };
const shuffled = list => list.map(p => [Math.random(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const scale = () => Math.min(4.1, Math.max(2.3, Math.min(innerWidth / 330, innerHeight / 236)));

/* before the storm: a few garments and flakes sinking, far away and pale */
async function quiet() {
  if (calm.matches || !enough() || !here) return; const me = ++turn, s = await stage(); if (!s || me !== turn) return; busy = false; Object.assign(s, { solid: false, out: 0, veil: 0, page: 0, picture: null, push: 0 }); s.flying = []; s.canvas.classList.remove('front'); s.to('snow', .05, 1); s.to('wind', 0, .1); s.to('dusk', 0, .1);
  for (const p of shuffled(owned()).slice(0, 6)) { const [c] = await ready([p]); if (me !== turn || s !== S) return; const g = s.send(c, scale(), 'drift'); g.fade = 0; s.to('fade', .8, 2.5, 0, undefined, g); }
  doze();
}
const doze = () => { clearTimeout(resting); resting = setTimeout(() => S?.stop(), 45000); };   // nobody there: hold still, so the computer can rest
addEventListener('pointermove', () => { if (here && S && !busy && !ask.hidden) { S.start(); doze(); } });

let busy = false;
function begin() { matches = []; at = 0; job = find(); job.then(m => { matches = m; }, () => {}).then(() => { job = null; }); play(job); }

async function play(answer) {
  const me = ++turn, live = () => me === turn && here; busy = true; ask.hidden = false; ask.classList.add('gone'); result.hidden = true; scrollTo(0, 0);
  const got = answer.then(() => null, e => e.message), s = calm.matches ? null : await stage(); if (!live()) return;
  if (!s) { const trouble = await got; if (!live()) return; busy = false; if (trouble) showAsk(trouble); else { showResult(true); result.offsetWidth; result.classList.remove('wait', 'mute'); } return; }   // no storm wanted, or not possible: a soft fade

  // 1. the picture settles, dusk falls, the wind gets up
  const k = picture.width / picture.height, h = Math.min(innerHeight * .54, innerWidth * (small.matches ? .62 : .5) / k), w = h * k; s.setPicture(picture, w * 1.07, h * 1.07); const q = s.picture; q.fade = 0; q.y = 14; s.canvas.classList.add('front'); s.solid = true; s.page = 0; root.classList.add('dusk', 'snowing');
  s.to('fade', 1, .5, 0, undefined, q); s.to('w', w, .9, 0, undefined, q); s.to('h', h, .9, 0, undefined, q); s.to('lift', 1, 1, .1, undefined, q);
  s.to('dusk', 1, 1.6, .2); s.to('wind', 1, 2.1, .3); s.to('snow', 1, 2.4, .2); s.to('push', s.far * .06, 9, .6);
  s.wait(.5).then(() => s.sweep());
  // 2. the clothes come in, a few at a time
  const own = shuffled(owned()), many = Math.min(small.matches ? 20 : 32, Math.max(own.length, Math.min(26, own.length * 4))), flock = Array.from({ length: many }, (_, i) => own[i % own.length]); let calling = true;
  (async () => { await s.wait(.55); for (const p of flock) { const [c] = await ready([p]); if (!live() || !calling) return; s.send(c, scale(), 'whirl'); await s.wait(.055); } })();
  const [trouble] = await Promise.all([got, s.wait(5.2)]); if (!live()) return; calling = false;
  if (trouble) {   // 3a. the storm dies down
    for (const g of s.flying) g.mode = 'leave'; s.to('wind', 0, 1.6); s.to('snow', .05, 1.6); s.to('dusk', 0, 1.7); s.to('push', 0, 1.7); s.to('fade', 0, .6, 1, undefined, q); await s.wait(1.8); if (!live()) return; busy = false; showAsk(trouble); return quiet();
  }
  // 3b. a last gust hides everything, and takes away all that was not chosen
  showResult(true); const m = matches[at], chosen = PARTS.filter(p => byId.has(m[p])), [cloths] = await Promise.all([ready(chosen.map(p => byId.get(m[p])), true)]); if (!live()) return;
  s.to('wind', 1.9, .9); s.to('veil', 1, 1.05); await s.wait(.45); for (const g of s.flying) g.mode = 'leave'; s.to('out', 1, .6); await s.wait(.6); if (!live()) return;
  s.flying = s.flying.filter(g => Math.random() < .3); land(s, live, chosen.map((part, i) => ({ part, cloth: cloths[i] })), true);
}

/* the chosen pieces come out of the white, turn to face us and settle one by one, exactly where the page will show them */
async function land(s, live, coming, first) {
  const m = matches[at], card = $('.inspo-card'), place = r => ({ x: r.left + r.width / 2 - innerWidth / 2, y: r.top + r.height / 2 - innerHeight / 2, w: r.width, h: r.height }), order = ['trousers', 'jacket', 'top', 'shoes'], q = s.picture, to = place(picture.getBoundingClientRect()); fit();
  s.page = 1; s.to('out', 0, 1); s.to('veil', 0, 1.05, .04); s.to('wind', 0, 1.9, .2); s.to('dusk', 0, 2.2, first ? .75 : .35); s.to('push', 0, 1.6); s.to('snow', .16, 2.2); s.wait(first ? 1.3 : .8).then(() => { if (live()) root.classList.remove('dusk'); });
  if (first) for (const key of ['x', 'y', 'w', 'h']) s.to(key, place(picture.getBoundingClientRect())[key], 1.7, .25, undefined, q); s.to('lift', 0, 1.2, .9, undefined, q); let end = 0;
  for (const { part, cloth, g: had } of coming.sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part))) {
    const spot = place(card.querySelector(`[data-piece="${CSS.escape(m[part])}"]`).getBoundingClientRect()), size = spot.h / cloth.h, i = order.indexOf(part), wait = had ? .1 : (first ? .5 : .25) + i * .22, seconds = had ? 1 : first ? 1.95 : 1.6, g = had || s.send(cloth, Math.max(size, scale()), 'hover');
    if (!had) { g.x = spot.x * .55 + (Math.random() - .5) * innerWidth * .34; g.y = spot.y * .4 - 40 + (Math.random() - .5) * 160; g.z = 150 + Math.random() * 260; g.vx = 500; g.vroll = (Math.random() - .5) * 2; g.vyaw = (Math.random() - .5) * 3; g.lay(); }
    g.order = i; s.wait(wait).then(() => s.settle(g, spot, seconds, size)); s.to('tuck', part === 'jacket' ? 1 : 0, .5, wait + seconds * .6, undefined, g); end = Math.max(end, wait + seconds * 1.17);
  }
  s.wait(end * .72).then(() => { if (live()) result.classList.remove('mute'); });
  await s.wait(end + .06); if (!live()) return;
  // the still page takes over from the cloth, and the last flakes come down
  result.classList.remove('wait', 'mute'); root.classList.remove('snowing'); s.solid = false; s.page = 0; s.flying = []; s.picture = null; busy = false; s.to('snow', 0, 2.2, .3);
  await s.wait(2.7); if (!live() || busy) return; s.stop(); s.canvas.hidden = true;
}

/* the next closest: one short gust, and only the pieces that differ change places */
async function next() {
  const was = matches[at], me = ++turn, live = () => me === turn && here; at = (at + 1) % matches.length; if (calm.matches) return showResult();
  busy = true; const place = r => ({ x: r.left + r.width / 2 - innerWidth / 2, y: r.top + r.height / 2 - innerHeight / 2, w: r.width, h: r.height }), parts = PARTS.filter(p => byId.has(was[p])); scrollTo(0, 0);
  const from = Object.fromEntries(parts.map(p => [p, place($(`.inspo-card [data-piece="${CSS.escape(was[p])}"]`).getBoundingClientRect())])), pic = place(picture.getBoundingClientRect()), s = await stage(), now = matches[at]; if (!live()) return; if (!s) { busy = false; return showResult(); } const coming = PARTS.filter(p => byId.has(now[p]));
  await ready([...new Set([...parts.map(p => was[p]), ...coming.map(p => now[p])])].map(id => byId.get(id)), true); if (!live()) return;
  s.setPicture(picture, pic.w, pic.h); Object.assign(s.picture, { x: pic.x, y: pic.y }); s.flying = []; const lying = {};
  for (const [i, p] of ['trousers', 'jacket', 'top', 'shoes'].entries()) if (from[p]) { const c = clothOf(byId.get(was[p])), g = lying[p] = s.send(c, from[p].h / c.h, 'rest', from[p]); g.order = i; g.tuck = p === 'jacket' ? 1 : 0; }
  Object.assign(s, { veil: 0, out: 0, page: 1, solid: true }); s.canvas.classList.add('front'); s.frame(1 / 60); showResult(true); root.classList.add('dusk', 'snowing');
  s.to('wind', 1.5, .6); s.to('snow', .9, .5); s.to('dusk', .75, .7); s.to('veil', .97, .85, .15); s.to('out', 1, .6, .4); await s.wait(.35);
  for (const p of parts) if (now[p] !== was[p]) { lying[p].order = null; lying[p].mode = 'leave'; } await s.wait(.65); if (!live()) return;
  land(s, live, coming.map(part => ({ part, cloth: clothOf(byId.get(now[part])), g: now[part] === was[part] ? lying[part] : null })));
}

/* ================= coming and going ================= */
return {
  open() {
    here = true; if (job) return void play(job); busy = false; if (matches.length) return showResult(); showAsk(); quiet();
  },
  close() { here = false; turn++; busy = !!job; root.classList.remove('dusk', 'snowing'); fold(); },   // everything stops here and is given back. An answer that is still on its way is shown on return
};
};
