/* The page: every screen and every control. The 3D drawing itself is app/room.js.
   Classic script, because the page is opened straight from disk. How the parts fit together: docs/WARDROBE.md and docs/ENGINE.md. */
(() => {
'use strict';

/* ================= small helpers ================= */
const $ = (sel, from = document) => from.querySelector(sel);
const $$ = (sel, from = document) => [...from.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mod = (i, n) => ((i % n) + n) % n;
const upper = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const lower = s => s ? s[0].toLowerCase() + s.slice(1) : '';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const CHEVRON = { left: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6"/></svg>', right: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 4 6 6-6 6"/></svg>' };
const pressed = on => `aria-pressed="${!!on}"`;

/* A click on anything with data-do="x" runs doing.x(element). */
const doing = {};
document.addEventListener('click', e => { const el = e.target.closest('[data-do]'); if (el && !el.disabled) doing[el.dataset.do]?.(el, e); });

const forms = {};   // the same for <form data-form="x">
document.addEventListener('submit', e => { e.preventDefault(); forms[e.target.dataset.form]?.(e.target); });

/* One short line at the bottom of the window, with an optional thing to press. */
let hush;
function say(text, label, run) {
  const box = $('#message'); clearTimeout(hush);
  box.innerHTML = `<span>${esc(text)}</span>${label ? `<button>${esc(label)}</button>` : ''}`;
  if (label) $('button', box).onclick = () => { quiet(); run(); };
  box.hidden = false; box.offsetWidth; box.classList.add('open');
  hush = setTimeout(quiet, label ? 8000 : 3200);
}
function quiet() { const box = $('#message'); clearTimeout(hush); box.classList.remove('open'); hush = setTimeout(() => { box.hidden = true; }, 220); }

/* ================= the clothes ================= */
const DATA = window.WARDROBE || { items: [], outfits: [] };
const MADE = window.MADE ??= {};
const PARTS = ['top', 'jacket', 'trousers', 'shoes'], LABEL = { top: 'Top', jacket: 'Jacket', trousers: 'Trousers', shoes: 'Shoes' };
const KINDS = {
  top: ['T-shirts', 'Shirts', 'Knitwear', 'Sweatshirts', 'Hoodies'],
  jacket: ['Jackets', 'Coats'],
  trousers: ['Trousers', 'Dress trousers', 'Casual trousers', 'Jeans', 'Shorts'],
  shoes: ['Shoes', 'Boots', 'Runners', 'Dress shoes'],
  other: ['Hats', 'Bags', 'Accessories'],
};
const KIND_NAMES = { top: 'Tops', jacket: 'Jackets', trousers: 'Trousers', shoes: 'Shoes', other: 'Other' };
const TALL = { top: 72, jacket: 70, trousers: 105, shoes: 20, other: 40, Shirts: 78, Coats: 105, Shorts: 50, Boots: 22 };   // cm, for pieces the owner adds
const WHERE = ['Rail', 'Low rail', 'Shelf', 'Top shelf', 'Floor'];
const COLOURS = { black: '#1d1d1f', white: '#f4f3ef', cream: '#e9e0cc', beige: '#d8c7a8', sand: '#cdbb9b', brown: '#6a4a33', olive: '#6b6b3a', forest: '#2f4a3a', navy: '#26324d', denim: '#3c5a85', 'light blue': '#a9c1dc', grey: '#9a9c9f', charcoal: '#3b3d42', burgundy: '#6b1f2a' };
const typeOf = cat => Object.keys(KINDS).find(t => KINDS[t].includes(cat)) || 'other';

/* rl.wardrobe is what the owner changed on the page itself: pieces they added are whole records, and a
   piece that came with the page only has one for what they changed about it (fav, edits, hidden). */
let kept = read('rl.wardrobe', []); if (!Array.isArray(kept)) kept = [];
const record = id => kept.find(r => r?.id === id);
const came = new Set(DATA.items.map(p => p.id)), isOwn = r => !!r?.id && !came.has(r.id) && r.cat;
function keep() { const ok = write('rl.wardrobe', kept); if (!ok) say('There is no room left to save this. Try a smaller photo.'); gather(); return ok; }
function change(id, what) {
  let r = record(id);
  if (!r) { const p = byId.get(id); kept.push(r = { id, name: p.name, cat: p.cat, color: p.colour, hex: p.hex, where: p.where, season: p.season, tags: p.tags, notes: p.notes, photo: p.photo, fav: false, added: Date.now() }); }
  Object.assign(r, what); return keep();
}

let all = [], byId = new Map();
function gather() {
  const own = kept.filter(isOwn).sort((a, b) => (b.added || 0) - (a.added || 0)).map(r => {
    const type = typeOf(r.cat);
    return { fit: '', tags: [], notes: '', ...r, type, colour: r.colour ?? r.color ?? '', cm: r.cm || TALL[r.cat] || TALL[type], own: true, mine: true, hidden: false };
  });
  const given = DATA.items.map(p => { const r = record(p.id); return { ...p, ...r?.edits, fav: !!r?.fav, hidden: !!r?.hidden }; });
  all = [...own, ...given]; byId = new Map(all.map(p => [p.id, p]));
}
gather();
const pieces = type => all.filter(p => !p.hidden && (!type || p.type === type));

/* ---------- outfits: the ones that came with the page, and the owner's own ---------- */
let mine = read('rl.outfits', []); if (!Array.isArray(mine)) mine = [];
const keyOf = o => [o.top, o.jacket || '-', o.trousers, o.shoes].join('+');
const looks = () => { const own = new Set(mine.map(keyOf)); return [...[...mine].reverse(), ...DATA.outfits.filter(o => !own.has(keyOf(o)))]; };   // each outfit once
const look = id => [...mine, ...DATA.outfits].find(o => o.id === id);
const toBuy = o => PARTS.filter(k => byId.get(o[k])?.own === false).map(k => LABEL[k] + ' to buy').join(', ');
const lost = new Set();   // pictures that turned out not to exist
function photoFor(o) {
  const key = keyOf(o), same = DATA.outfits.find(x => x.photo && !lost.has(x.photo) && keyOf(x) === key);
  return same?.photo || (MADE[key] && !lost.has(MADE[key]) ? MADE[key] : null);
}

/* ================= pictures ================= */
const OUTLINES = {   // plain shapes in the colour of the piece, only until there is a picture
  long: [60, 72, 'M22 1c3 4 13 4 16 0l8 3c5 2 7 5 8.500 11L59 60l-6.500 2L46 28v43H14V28L7.500 62 1 60l4.500-45C7 9 9 6 14 4z'],
  short: [76, 72, 'M28 1c3 5 17 5 20 0l9 3c4 2 6 4 8 7l10 16-11 7-6-7v44H18V27l-6 7L1 27l10-16c2-3 4-5 8-7z'],
  trousers: [48, 105, 'M7 1h34l6 103H28L24 36l-4 68H1z'],
  shorts: [56, 50, 'M9 1h38l8 46H31l-3-25-3 25H1z'],
  shoes: [30, 20, 'M2 18C0 11 2 2 7.500 1.500S15 8 14 18zM16 18c-1-10 .500-16 6.500-16.500S30 11 28 18z'],
  other: [40, 40, 'M6 6h28v28H6z'],
};
function outline(p) {
  const kind = p.type === 'top' ? (p.cat === 'T-shirts' || /short.sleeve/i.test(p.name) ? 'short' : 'long') : p.type === 'jacket' ? 'long' : p.cat === 'Shorts' ? 'shorts' : p.type;
  return OUTLINES[kind];
}
const drawn = p => { const [w, h, d] = outline(p); return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 10}" height="${h * 10}"><path d="${d}" fill="${p.hex || '#bbb'}" stroke="#000" stroke-opacity=".12" stroke-width=".300"/></svg>`); };
const photosOf = (p, large) => p.w ? [large ? null : p.small, p.photo, p.small].filter(src => src && !lost.has(src)) : [];
const hasPhoto = p => photosOf(p).length > 0;
const srcOf = (p, large) => photosOf(p, large)[0] || drawn(p);
const ratio = p => { if (hasPhoto(p)) return p.w / p.h; const [w, h] = outline(p); return w / h; };
const isFlat = p => srcOf(p).startsWith('data:image/jpeg');   // a photo with its background still there
const pieceImg = (p, cls = '', style = '', { lazy = true, large = false } = {}) => `<img class="${cls}${isFlat(p) ? ' flat' : ''}" data-piece="${esc(p.id)}" src="${esc(srcOf(p, large))}" alt="" ${style ? `style="${style}"` : ''} ${lazy ? 'loading="lazy"' : ''} decoding="async" draggable="false">`;

// a picture that is missing: show the plain shape, or for a photo of the owner, the clothes underneath it
document.addEventListener('error', e => {
  const img = e.target; if (!(img instanceof HTMLImageElement)) return;
  if (img.classList.contains('me')) { lost.add(img.getAttribute('src')); img.closest('.look')?.classList.add('bare'); if (img.closest('#outfitPic')) screens.outfit.open(outfit.id); }
  else if (img.dataset.piece && byId.has(img.dataset.piece)) { const p = byId.get(img.dataset.piece); lost.add(img.getAttribute('src')); img.src = srcOf(p); if (!hasPhoto(p)) img.style.aspectRatio = ratio(p); }
}, true);

/* An outfit laid out: everything at its real size on one centre line, the way it is worn.
   All in cm, on a 3:4 picture or on the taller card of the builder. */
const FRAME = { w: 150, h: 200, drop: 0 }, CARD = { w: 110, h: 214, drop: 4 };
const START = { top: 9, jacket: 7, trousers: 69 }, FLOOR = 193, APART = { top: 20, jacket: -23 };
const widthOf = p => p.cm * ratio(p);
const aside = (p, part, f) => { const room = Math.max(0, f.w / 2 - 2 - widthOf(p) / 2); return clamp(APART[part] || 0, -room, room); };   // a top and its layer stand side by side
const spot = (p, part, layered, f) => ({ x: (f.w - widthOf(p)) / 2 + (layered ? aside(p, part, f) : 0), y: f.drop + (part === 'shoes' ? FLOOR - p.cm : START[part]) });
function laidOut(o, { on = FRAME, lazy = true } = {}) {
  return ['trousers', 'jacket', 'top', 'shoes'].map(part => {
    const p = byId.get(o[part]); if (!p) return ''; const { x, y } = spot(p, part, !!byId.get(o.jacket), on), share = (cm, of) => (cm / of * 100).toFixed(2) + '%';
    return pieceImg(p, part === 'jacket' ? 'cut tucked' : 'cut', `left:${share(x, on.w)};top:${share(y, on.h)};width:${share(widthOf(p), on.w)};aspect-ratio:${ratio(p).toFixed(4)}`, { lazy });
  }).join('');
}
const meImg = (o, lazy = true) => { const src = photoFor(o); return src ? `<img class="me" src="${esc(src)}" alt="" ${lazy ? 'loading="lazy" decoding="async"' : 'decoding="sync"'} draggable="false">` : ''; };
const lookLink = o => `<a class="look${photoFor(o) ? '' : ' bare'}" href="#outfit/${esc(o.id)}" aria-label="${esc(o.name)}"><span class="pic">${laidOut(o)}${meImg(o)}</span>`;

/* ================= which screen ================= */
const screens = {};
const outfitReady = () => ['top', 'trousers', 'shoes'].every(k => pieces(k).length);
const ENOUGH = { outfits: () => looks().length, clothes: () => all.length, builder: outfitReady, inspo: outfitReady };   // what a screen needs before there is anything to see
const EMPTY = { outfits: 'No outfits yet. Ask Claude: "Make me some outfits."', builder: 'The builder needs at least one top, one pair of trousers and one pair of shoes.', inspo: 'This needs at least one top, one pair of trousers and one pair of shoes.' };
let here = null, scrolls = {}, stale = new Set();
history.scrollRestoration = 'manual';
function route() {
  let [name, id] = location.hash.slice(1).split('/').map(s => { try { return decodeURIComponent(s); } catch { return ''; } });
  name = { wardrobe: 'clothes', mix: 'builder' }[name] || name;   // the old addresses
  if (!screens[name]) name = all.length ? 'outfits' : 'room';
  if (ENOUGH[name] && !ENOUGH[name]()) { screens.empty.under = name; $('#emptyText').textContent = all.length ? EMPTY[name] : 'Your clothes are not in here yet. Ask Claude: "Let\'s add my clothes."'; name = 'empty'; }
  const next = screens[name];
  if (next.has && !next.has(id)) return location.replace('#' + next.under);
  if (here) { scrolls[here] = scrollY; if (here !== name) screens[here].close?.(); }
  const moved = here !== name; here = document.documentElement.dataset.at = name;
  for (const [key, s] of Object.entries(screens)) s.el.hidden = key !== name;
  for (const a of $$('.head a')) a.getAttribute('href') === '#' + (next.under || name) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.title = next.open(id, moved) || next.title;
  scrollTo(0, next.under ? 0 : scrolls[name] || 0);
}
$('.head nav').addEventListener('click', e => { const a = e.target.closest('a'); if (a && a.hash === location.hash) { e.preventDefault(); scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); } });
addEventListener('hashchange', route);

/* The one switch for every outfit picture. */
let shown = read('rl.show', 'me') === 'clothes' ? 'clothes' : 'me';
function drawSwitch() {
  document.body.dataset.show = shown;
  for (const el of $$('.switch')) el.innerHTML = [['me', 'On me'], ['clothes', 'Clothes']].map(([v, label]) => `<button data-do="show" data-to="${v}" ${pressed(shown === v)}>${label}</button>`).join('');
}
doing.show = el => { shown = el.dataset.to; write('rl.show', shown); for (const b of $$('.switch button')) b.setAttribute('aria-pressed', b.dataset.to === shown); document.body.dataset.show = shown; };

/* ================= 1. outfits ================= */
let when = 'All';
const OCCASIONS = [...new Set(DATA.outfits.flatMap(o => o.when || []))].sort((a, b) => { const order = ['Everyday', 'Work', 'Going out', 'Warm days', 'Cold days'], at = x => (order.indexOf(x) + 99) % 99; return at(a) - at(b); });
const inFilter = o => when === 'All' || (when === 'Saved' ? mine.includes(o) : (o.when || []).includes(when));
function drawOutfits() {
  stale.delete('outfits');
  const list = looks(), tabs = ['All', ...OCCASIONS, ...(mine.length ? ['Saved'] : [])];
  if (!tabs.includes(when)) when = 'All';
  $('#whens').innerHTML = tabs.map(t => `<button data-do="when" data-to="${esc(t)}" ${pressed(t === when)}>${esc(t)}</button>`).join('');
  $('#looks').innerHTML = list.map(o => `<li data-id="${esc(o.id)}" ${inFilter(o) ? '' : 'hidden'}>${lookLink(o)}<span class="name">${esc(o.name)}</span></a>${toBuy(o) ? `<span class="quiet">${toBuy(o)}</span>` : ''}${mine.includes(o) ? `<button class="undo" data-do="removeOutfit" data-id="${esc(o.id)}" aria-label="Remove ${esc(o.name)}">Remove</button>` : ''}</li>`).join('');
}
doing.when = el => { when = el.dataset.to; for (const b of $$('#whens button')) b.setAttribute('aria-pressed', b.dataset.to === when); for (const li of $$('#looks li')) li.hidden = !inFilter(look(li.dataset.id)); };
doing.removeOutfit = el => {
  const at = mine.findIndex(o => o.id === el.dataset.id); if (at < 0) return;
  const [gone] = mine.splice(at, 1); write('rl.outfits', mine); stale.add('outfits');
  if (here === 'outfit') location.hash = '#outfits'; else redrawSaved();
  say('Removed', 'Undo', () => { mine.splice(at, 0, gone); write('rl.outfits', mine); stale.add('outfits'); redrawSaved(); });
};
function saveOutfit(c) {   // into the saved list, from the builder or from the inspo screen
  const now = keyOf(c), twin = DATA.outfits.find(o => keyOf(o) === now), name = k => byId.get(c[k])?.name || '';
  const o = { id: 'mine-' + Date.now().toString(36), name: twin?.name || `${name(c.jacket ? 'jacket' : 'top')}, ${lower(name('trousers'))}`, note: twin?.note || '', when: twin?.when || [], top: c.top, trousers: c.trousers, shoes: c.shoes, added: Date.now() };
  if (c.jacket) o.jacket = c.jacket; mine.push(o); if (!write('rl.outfits', mine)) { mine.pop(); say('There is no room left to save this.'); return null; }
  stale.add('outfits'); return o;
}
const redrawSaved = () => { if (here === 'outfits') drawOutfits(); if (here === 'builder') builder.redraw(); };
stale.add('outfits');
screens.outfits = { el: $('#s-outfits'), title: 'Outfits', open() { if (stale.has('outfits')) drawOutfits(); } };

/* ================= 2. one outfit ================= */
let outfit = null;
const partLink = p => `<a href="#piece/${esc(p.id)}"><span class="pic piece ${p.type}">${pieceImg(p)}</span><span>${esc(p.name)}${p.own === false ? '<em>To buy</em>' : ''}</span></a>`;
screens.outfit = {
  el: $('#s-outfit'), under: 'outfits', has: id => !!look(id),
  open(id) {
    outfit = look(id); const o = outfit, photo = photoFor(o);
    $('#outfitPic').classList.toggle('bare', !photo);
    $('#outfitPic').innerHTML = laidOut(o, { lazy: false }) + meImg(o, false);
    $('#outfitInfo').innerHTML = `<h1>${esc(o.name)}</h1>
      ${o.note ? `<p class="prose">${esc(o.note)}</p>` : ''}
      <div class="parts">${PARTS.map(k => byId.get(o[k])).filter(Boolean).map(partLink).join('')}</div>
      <div class="acts"><button class="btn" data-do="buildOutfit">Change a piece</button>${photo ? '' : '<button class="text" data-do="buildOutfit">What does it look like on me?</button>'}${mine.includes(o) ? `<button class="text" data-do="removeOutfit" data-id="${esc(o.id)}">Remove</button>` : ''}</div>`;
    for (const by of [-1, 1]) { const src = photoFor(beside(by)); if (src) new Image().src = src; }   // so the arrows are instant
    return o.name;
  },
};
function beside(by) { let list = looks().filter(inFilter); if (!list.includes(outfit)) list = looks(); return list[mod(list.indexOf(outfit) + by, list.length)]; }
doing.stepOutfit = el => location.replace('#outfit/' + encodeURIComponent(beside(+el.dataset.by).id));
doing.buildOutfit = () => { builder.load(outfit); location.hash = '#builder'; };
for (const b of $$('.step')) b.innerHTML = b.dataset.by < 0 ? CHEVRON.left : CHEVRON.right;

/* ================= making a new picture (the helper, see docs/WARDROBE.md) ================= */
async function helper() {   // its address, if it is running
  const h = window.HELPER;
  try { if (!(await (await fetch(h.url + '/ping', { signal: AbortSignal.timeout(4000) })).json()).ok) throw 0; return h; }
  catch { throw new Error('To make new pictures, open this page by double-clicking "start" in its folder.'); }
}
async function askHelper({ top, jacket, trousers, shoes }) {
  const h = await helper(); let answer;
  try {
    answer = await (await fetch(h.url + '/see', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Room-Token': h.token }, body: JSON.stringify({ top, jacket: jacket || null, trousers, shoes }), signal: AbortSignal.timeout(420000) })).json();
  } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'This one took too long, so it was stopped. Try again in a little while.' : 'The picture did not come through. Try again.'); }
  if (!answer.ok || !answer.photo) throw new Error(answer.message || 'The picture did not work out this time. Try again.');
  return answer.photo;
}

/* ================= 3. builder ================= */
/* The outfit stands on one tall card, cut into rows. Behind each row is a rack with the other clothes, like albums:
   flick it and the next cover swings round to the front. A place in a rack is counted in covers, so 2.5 is halfway
   between the third and the fourth. The top row has two racks, tops and layers, and one of them is in use at a time. */
const ROWS = { top: [0, 72], jacket: [0, 72], trousers: [72, 109], shoes: [181, 33] };   // where a row starts on the card and how high it is, in cm

const SIDE = { first: .62, step: .24, back: .42, angle: 50 };   // the clothes at the side, in card widths: the first one, each next one, how far back, and how far they turn

class Spring {   // anything that moves to its goal like a weight on a soft spring
  constructor(firm, brake) { this.firm = firm; this.brake = brake; this.at = this.goal = this.speed = 0; }
  set(at) { this.at = this.goal = at; this.speed = 0; }
  step(dt) {
    if (calm.matches || Math.abs(this.goal - this.at) < .0012 && Math.abs(this.speed) < .015) { this.set(this.goal); return false; }
    for (let i = 0; i < 4; i++) { this.speed += ((this.goal - this.at) * this.firm - this.speed * this.brake) * dt / 4; this.at += this.speed * dt / 4; }
    return true;
  }
}

const style = (el, name, value) => { const was = el.was ??= {}; if (was[name] !== value) el.style[name] = was[name] = value; };   // only touch what changed

class Rack extends Spring {
  constructor(row, moved) {
    super(130, 17); Object.assign(this, { row, moved, el: $(`.rack[data-row=${row}]`), list: [], covers: [], held: false, glide: null, mate: null, due: null });
    this.fan = new Spring(58, 12.5);   // 0: all the covers behind the front one, 1: spread out
  }
  fill(list, id) {
    const same = list.length === this.list.length && list.every((p, i) => p.id === this.list[i].id && srcOf(p) === this.covers[i].src); this.list = list;
    if (!same) {
      this.mate = null;
      this.el.innerHTML = list.map(p => { return `<div class="cover">${pieceImg(p, '', '', { lazy: false })}</div>`; }).join('');
      this.covers = list.map((p, i) => { const el = this.el.children[i], imgs = $$('img', el); el.i = i; imgs[0].decode().catch(() => {}); return { el, imgs, src: srcOf(p), size: this.sizes(imgs, p, this.row), b: 0 }; });
    }
    this.set(Math.max(0, list.findIndex(p => p.id === id))); this.held = false; this.glide = null;
  }
  // where a piece is on its cover, in cm: at its real place and size in front, and fitted inside the cover at the side
  sizes(imgs, p, part) {
    const [y0, high] = ROWS[this.row], w = widthOf(p), fit = Math.min(1, (high - 6) / p.cm, (CARD.w - 8) / w), { x, y } = spot(p, part, false, CARD);
    for (const img of imgs) { img.style.width = `calc(${w.toFixed(2)} * var(--cm))`; img.style.height = `calc(${p.cm} * var(--cm))`; }
    const side = { x: (CARD.w - w * fit) / 2, y: (high - p.cm * fit) / 2 }, flat = isFlat(p);   // a photo with its background still there never hangs over the edge
    return { side, fit, out: 0, front: flat ? side : { x, y: y - y0 }, scale: flat ? fit : 1, aside: flat ? 0 : aside(p, part, CARD) };
  }
  pairWith(p, now) { this.due = p; if (now) this.swapMate(); }   // the piece that stands beside this one on the front cover
  get loops() { return this.list.length > 2; }
  piece(at) { const n = this.list.length; return this.list[this.loops ? mod(Math.round(at), n) : clamp(Math.round(at), 0, n - 1)]; }

  /* ---------- moving ---------- */
  to(goal, seconds = 0, start = 1.35) {   // in a number of seconds, or as one soft step
    this.held = false; this.goal = this.loops ? goal : clamp(goal, 0, this.list.length - 1);
    this.glide = seconds && !calm.matches ? { from: this.at, t: 0, seconds, start } : null; this.moved(this, true);
  }
  by(n, repeat) { const goal = Math.round(this.goal) + n; if (repeat && Math.abs(goal - this.at) > 2.4) return this.moved(this); this.to(goal); }
  riffle(goal) { const far = Math.abs(goal - this.at); this.to(goal, far > 1.2 ? .32 + .09 * far : 0); }
  find(id) { const n = this.list.length, i = this.list.findIndex(p => p.id === id); if (i < 0) return; let by = i - this.goal; if (this.loops) by -= n * Math.round(by / n); this.riffle(Math.round(this.goal + by)); }
  grab() { this.held = true; this.glide = null; this.from = Math.round(this.at); this.goal = this.at; }
  drag(at) { const last = this.list.length - 1; if (!this.loops) at = at < 0 ? at / 3 : at > last ? last + (at - last) / 3 : at; this.at = this.goal = at; this.moved(this); }
  release(speed) {   // let go at so many covers a second: it runs on, and even a small push is worth one cover
    let goal = Math.round(this.at + speed * .3); const went = this.at + speed * .06 - this.from; if (goal === this.from && Math.abs(went) > .12) goal += Math.sign(went);
    const left = goal - this.at; if (left * speed > 0 && Math.abs(left) > .8) return this.to(goal, clamp(3 * left / speed, .35, 1.4), 1);
    this.speed = clamp(speed, -9, 9); this.to(goal);
  }
  step(dt) {
    const fanning = this.fan.step(dt); if (this.held) return fanning;
    if (!this.glide) { const busy = super.step(dt); if (!busy && this.loops) this.at = this.goal = mod(this.goal, this.list.length); return busy || fanning; }
    const g = this.glide, was = this.at, part = Math.min(1, (g.t += dt) / g.seconds);
    this.at = g.from + (this.goal - g.from) * (1 - (1 - part ** g.start) ** 3); this.speed = (this.at - was) / dt;
    if (part === 1 || part > .3 && Math.abs(this.goal - this.at) < .35) this.glide = null;   // the spring lands it
    return true;
  }

  /* ---------- drawing: d is how many covers away from the front, turn goes from -1 to 1 ---------- */
  draw({ cm, wide, pair, away, turned }, resting) {
    const n = this.list.length, W = cm * CARD.w, half = n / 2, odd = n % 2 ? 0 : .5, fan = Math.max(0, this.fan.at); let front = null;
    this.covers.forEach((c, i) => {
      let d = i - this.at, end = 1; if (this.loops) { d = mod(d + half - odd, n) - half + odd; end = 2 * Math.min(half + odd - d, d + half - odd); }
      const far = Math.abs(d), turn = clamp(d, -1, 1), b = c.b = Math.abs(turn); if (far < .5) front = c;
      const see = far < .5 && (resting || turned) ? 0 : clamp(Math.min((wide - far) / 1.4, end), 0, 1) * (1 - b * (1 - clamp(fan * 12, 0, 1)));   // folded in, they hide behind the front one
      style(c.el, 'visibility', see > .004 ? 'visible' : 'hidden'); if (see <= .004) return;
      style(c.el, 'opacity', see.toFixed(3)); style(c.el, 'zIndex', 100 - Math.round(far));
      style(c.el, 'transform', `translate3d(${(((turn * SIDE.first + (d - turn) * SIDE.step) * fan + turn * away * .35) * W).toFixed(1)}px,0,${(-b * SIDE.back * fan * W).toFixed(1)}px) rotateY(${(-turn * SIDE.angle * fan).toFixed(2)}deg)`);
      for (const img of c.imgs) this.lay(img, c.size, turn, pair, cm);
      if (this.row === 'jacket') style(c.imgs[0], 'opacity', (b + (1 - b) * pair).toFixed(3));
    });
    // the other half of the pair: a top stays put in front while the layers swing past behind it, a layer comes and goes with the front cover, under the top
    const below = this.row === 'top', see = below ? front ? clamp(1 - front.b * 2.4, 0, 1) * pair : 0 : resting || turned ? 0 : 1;
    if (this.due && (!see || resting || this.at === this.goal || !this.mate)) this.swapMate();
    if (!this.mate) return; const m = this.mate, home = below ? front : this; if (home && m.home !== home) { m.home = home; home.el.insertBefore(m.img, below ? front.imgs[0] : null); }
    style(m.img, 'visibility', see > .004 ? 'inherit' : 'hidden'); if (see > .004) { style(m.img, 'opacity', see.toFixed(3)); this.lay(m.img, m.size, 0, pair, cm); }
  }
  lay(img, s, turn, pair, cm) {
    const b = Math.abs(turn), x = s.front.x + s.aside * pair, side = s.side.x + Math.sign(turn) * s.out;   // at the side it moves to the outer edge, the part you can see
    style(img, 'transform', `translate3d(${((x + (side - x) * b) * cm).toFixed(1)}px,${((s.front.y + (s.side.y - s.front.y) * b) * cm).toFixed(1)}px,0) scale(${(s.scale + (s.fit - s.scale) * b).toFixed(4)})`);
  }
  swapMate() {
    const p = this.due; this.due = null; if (this.mate?.p.id === p.id) return; this.mate?.img.remove();
    const box = document.createElement('div'); box.innerHTML = pieceImg(p, this.row === 'top' ? 'tucked' : 'ahead', '', { lazy: false }); const img = box.firstChild;
    this.mate = { p, img, home: null, size: this.sizes([img], p, this.row === 'top' ? 'jacket' : 'top') };
  }
}

const builder = (() => {
  const box = $('#racks'), card = $('#card'), sheet = $('#turn'), face = $('.face.clothes', sheet), back = $('.face.photo', sheet), photo = $('img', back), ask = $('#ask'), see = $('#see'), save = $('#save'), shelf = $('#shelf');
  const racks = Object.fromEntries(PARTS.map(k => [k, new Rack(k, moved)])), rows = Object.fromEntries($$('#combo > div').map(el => [el.dataset.row, { id: null, el, link: $('a', el), buy: $('.quiet', el) }]));
  const pair = new Spring(90, 17), turn = new Spring(44, 11), small = matchMedia('(max-width: 760px)');   // pair: a layer beside the top. turn: 0 the clothes, 1 the photo on the back
  const view = { cm: 3, wide: 5, pair: 0, away: 0, turned: false }, trouble = {};
  let combo = null, active = 'top', upper = 'top', raf = 0, last = 0, waiting = [], soon = 0, job = null, later = false;

  /* ---------- the clock ---------- */
  function frame(now) {
    const dt = clamp((now - last) / 1000, .004, .034); last = now; raf = 0;
    const busy = [...Object.values(racks), pair, turn].map(s => s.step(dt)).includes(true); draw();
    if (busy) raf = requestAnimationFrame(frame); else { const go = waiting; waiting = []; for (const f of go) f(); }
  }
  function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  const still = () => new Promise(done => { waiting.push(done); run(); });   // when everything has landed

  function draw() {
    Object.assign(view, { pair: clamp(pair.at, 0, 1.05), away: clamp(turn.at, 0, 1), turned: turn.goal > 0 || turn.at > .002 });
    racks.jacket.el.hidden = !combo.jacket && !view.pair;
    for (const [k, r] of Object.entries(racks)) if (!r.el.hidden) r.draw(view, (k === 'top' || k === 'jacket') && k !== upper);
    sheet.hidden = !view.turned; for (const r of Object.values(racks)) style(r.el, 'opacity', clamp(1 - view.away * 1.4, 0, 1).toFixed(3));
    if (view.turned) {
      const deg = turn.at * 180, lift = Math.sin(view.away * Math.PI), on = deg < 90;
      style(face, 'visibility', on ? 'visible' : 'hidden'); style(back, 'visibility', on ? 'hidden' : 'visible');
      const el = on ? face : back; style(el, 'transform', `translateZ(${(-lift * 60 * view.cm).toFixed(1)}px) rotateY(${(on ? -deg : 180 - deg).toFixed(2)}deg)`); style(el.lastElementChild, 'opacity', (lift * .2).toFixed(3));
    }
    for (const k of PARTS) {   // the names change as the covers pass
      const p = k === 'jacket' && !combo.jacket ? null : racks[k].piece(racks[k].at), row = rows[k]; if (row.id === p?.id) continue;
      row.id = p?.id; row.link.textContent = p?.name || ''; row.link.href = p ? '#piece/' + encodeURIComponent(p.id) : '#builder'; row.buy.hidden = p?.own !== false; row.el.classList.toggle('none', !p);
    }
  }
  function measure() {
    const w = box.clientWidth, h = box.clientHeight; if (!w) return;
    const cm = small.matches ? w * .62 / CARD.w : Math.min((h - 56) / CARD.h, w * .42 / CARD.w), W = 2 * Math.round(cm * CARD.w / 2);
    view.cm = W / CARD.w; view.wide = clamp(((w / 2 - 28) / W - SIDE.first - .2) / SIDE.step + 1.5, 2.2, 6.6); card.style.setProperty('--cm', view.cm + 'px');
    for (const r of Object.values(racks)) { const [y, high] = ROWS[r.row], top = Math.round(y * view.cm); r.el.style.top = top + 'px'; r.el.style.height = Math.round((y + high) * view.cm) - top + 'px'; }   // whole pixels, so the three covers meet without a seam
    if (combo) draw();
  }
  new ResizeObserver(measure).observe(box);

  /* ---------- what is on the card ---------- */
  const isShirt = id => byId.get(id)?.cat === 'Shirts';
  const layers = () => [...pieces('jacket'), ...(isShirt(combo.top) ? pieces('top').filter(p => p.over) : [])];   // a jumper only goes over a shirt
  const layerFits = c => { const p = byId.get(c.jacket); return p?.type === 'jacket' || !!p?.over && isShirt(c.top); };
  function tidy(o) {   // only pieces that are still there, in a row where they belong
    const c = {}; for (const k of PARTS) c[k] = byId.get(o?.[k])?.type === k ? o[k] : k === 'jacket' ? o?.jacket : pieces(k)[0]?.id;
    if (!layerFits(c)) c.jacket = null; return c;
  }
  const listFor = k => { const list = k === 'jacket' ? layers() : pieces(k), now = byId.get(combo[k]); return now && !list.includes(now) ? [now, ...list] : list; };
  function fillLayers() { racks.jacket.fill(listFor('jacket'), combo.jacket || racks.jacket.piece(racks.jacket.at)?.id); racks.jacket.pairWith(byId.get(combo.top), true); }

  function moved(rack, landing) {
    const id = rack.piece(rack.goal)?.id, k = rack.row; run();
    if (id && combo[k] !== id) { combo[k] = id; changed(); }
    if (landing && k === 'top' && upper === 'top') { if (combo.jacket && !layerFits(combo)) { combo.jacket = null; pair.goal = 0; changed(); } fillLayers(); }
  }
  function changed() { clearTimeout(soon); soon = setTimeout(settled, 140); }
  function settled() {   // the covers have stopped passing: bring the words, the price and the photo up to date
    clearTimeout(soon); soon = 0; write('rl.mix', combo); drawAsk();
    for (const r of Object.values(racks)) { const n = r.list.length; for (const [name, v] of [['valuemin', 1], ['valuemax', n], ['valuenow', mod(Math.round(r.goal), n) + 1], ['valuetext', r.piece(r.goal)?.name || '']]) r.el.setAttribute('aria-' + name, v); }
    if (turn.goal || turn.at) return;
    face.firstElementChild.innerHTML = laidOut(combo, { on: CARD, lazy: false });
    const src = photoFor(combo); if (src && photo.getAttribute('src') !== src) { photo.src = src; photo.decode().catch(() => {}); }
  }
  function use(row) {
    if (row === 'jacket' && !combo.jacket) row = 'top'; if (active === row) return; active = row;
    if ((row === 'top' || row === 'jacket') && row !== upper) { if (row === 'top') racks.top.pairWith(byId.get(combo.jacket), true); else racks.jacket.pairWith(byId.get(combo.top), true); upper = row; spread(); run(); }
    drawRow();
  }
  function spread() { racks.top.fan.goal = upper === 'top' ? 1 : 0; racks.jacket.fan.goal = upper === 'jacket' ? 1 : 0; racks.top.el.style.zIndex = upper === 'top' ? 3 : 2; racks.jacket.el.style.zIndex = upper === 'jacket' ? 3 : 2; racks.trousers.fan.goal = racks.shoes.fan.goal = 1; }
  function drawRow() { for (const [k, row] of Object.entries(rows)) row.el.classList.toggle('on', k === active); }
  doing.row = el => use(el.closest('[data-row]').dataset.row);
  doing.layerOn = async () => { await clothesUp(); fillLayers(); combo.jacket = racks.jacket.piece(racks.jacket.at)?.id || null; if (!combo.jacket) return; pair.goal = 1; use('jacket'); changed(); run(); $('[data-do=layerOff]').focus({ preventScroll: true }); };
  doing.layerOff = async () => { await clothesUp(); use('top'); combo.jacket = null; pair.goal = 0; changed(); run(); $('[data-do=layerOn]').focus({ preventScroll: true }); };

  /* ---------- hands on the racks ---------- */
  const rowAt = e => { const y = (e.clientY - card.getBoundingClientRect().top) / view.cm; return y < ROWS.trousers[0] ? upper : y < ROWS.shoes[0] ? 'trousers' : 'shoes'; };
  const halfAt = x => { const r = card.getBoundingClientRect(); return combo.jacket && x > r.left && x < r.right ? x < r.left + r.width / 2 ? 'jacket' : 'top' : null; };   // of a pair: the layer on the left, the top on the right
  let hold = null, swallow = false;
  box.addEventListener('mousedown', e => e.preventDefault());   // a click leaves no focus ring behind
  box.addEventListener('pointerdown', e => {
    swallow = false; if (e.button || !e.isPrimary) return; use(rowAt(e)); const rack = racks[active];
    hold = { rack, x: e.clientX, far: 0, cover: e.target.closest('.cover'), photo: !!e.target.closest('.photo'), caught: !!rack.glide || Math.abs(rack.speed) > .6, trail: [[e.timeStamp, e.clientX]] };
    if (hold.caught) { rack.grab(); hold.at = rack.at; }
  });
  box.addEventListener('pointermove', e => {
    if (!hold) { if (e.pointerType !== 'mouse') return; const row = rowAt(e), half = halfAt(e.clientX); use(row); box.classList.toggle('swap', row === upper && !!half && half !== upper); return; }
    const h = hold, dx = e.clientX - h.x; h.far = Math.max(h.far, Math.abs(dx)); if (h.far < 5) return;
    if (!swallow) { swallow = true; box.setPointerCapture(e.pointerId); if (turn.goal) { hold = null; return flip(false); } box.classList.add('held'); if (h.rack.row === upper && !h.caught) { use(halfAt(h.x) || upper); h.rack = racks[upper]; } h.rack.grab(); h.at = h.rack.at; }
    h.trail.push([e.timeStamp, e.clientX]); while (h.trail.length > 2 && e.timeStamp - h.trail[0][0] > 90) h.trail.shift();
    h.rack.drag(h.at - dx / (view.cm * CARD.w * .5));
  });
  const letGo = e => {
    const h = hold; hold = null; box.classList.remove('held'); if (!h) return;
    if (h.far >= 5) { const [t, x] = h.trail[0], [t2, x2] = h.trail.at(-1), idle = e.timeStamp - t2 > 60; return h.rack.release(idle || t2 === t ? 0 : -(x2 - x) / (t2 - t) * 1000 / (view.cm * CARD.w * .5)); }
    if (h.caught) return h.rack.release(0);
    if (turn.goal) return h.photo || flip(false);   // a click on the photo itself is a click on its button
    if (e.type !== 'pointerup') return;
    const n = h.rack.list.length; let by = h.cover?.parentNode === h.rack.el ? h.cover.i - h.rack.goal : 0; if (h.rack.loops) by -= n * Math.round(by / n); by = Math.round(by);
    if (by) h.rack.riffle(Math.round(h.rack.goal) + by); else if (h.rack.row === upper) use(halfAt(e.clientX) || upper);
  };
  box.addEventListener('pointerup', letGo); box.addEventListener('pointercancel', letGo);
  box.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); } }, true);   // the end of a drag is not a click

  // trackpad: the rack follows the fingers, sideways or up and down, and the long weak tail of a swipe is cut so it lands cleanly
  let swipe = null, rest = 0;
  box.addEventListener('wheel', e => {
    if (e.ctrlKey) return; const x = Math.abs(e.deltaX), y = Math.abs(e.deltaY), now = e.timeStamp, gap = swipe ? now - swipe.t : 999;
    if (swipe?.done && (gap > 140 || Math.max(x, y) > swipe.a * 1.6 + 6)) swipe = null;   // a new swipe, not the tail of the last one
    if (small.matches && !swipe && y > x) return; e.preventDefault();   // in a narrow window up and down scrolls the page
    if (!swipe) { if (!x && !y) return; swipe = { side: x >= y, top: 0, v: 0, a: 0, t: now }; if (turn.goal) { swipe.done = true; flip(false); } else { use(rowAt(e)); swipe.rack = racks[active]; swipe.rack.grab(); } }
    const s = swipe, by = (s.side ? e.deltaX : e.deltaY) * (e.deltaMode ? 30 : 1) / (view.cm * CARD.w * .5); s.t = now; s.a = Math.max(x, y); if (s.done) return;
    s.top = Math.max(s.top, s.a); s.v = s.v * .5 + by / clamp(gap, 8, 60) * 500; s.rack.drag(s.rack.at + by);
    const end = v => { clearTimeout(rest); s.done = true; if (s.rack.held && !hold) s.rack.release(v); };
    clearTimeout(rest); if (s.top > 24 && s.a < s.top * .12) end(clamp(s.v, -8, 8)); else rest = setTimeout(end, 90, 0);
  }, { passive: false });

  let ignore = false;   // the key that turned the photo back does nothing more until it is pressed again
  function key(e) {
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key], up = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (e.key === 'Escape' && turn.goal) flip(false); if (!side && !up) return;
    e.preventDefault(); if (e.repeat && ignore) return; ignore = !!turn.goal; if (ignore) return flip(false);
    if (side) return racks[active].by(side, e.repeat);
    const list = PARTS.filter(k => k !== 'jacket' || combo.jacket); use(list[clamp(list.indexOf(active) + up, 0, list.length - 1)]); if (card.contains(document.activeElement)) racks[active].el.focus({ preventScroll: true });
  }
  for (const r of Object.values(racks)) r.el.addEventListener('focus', () => use(r.row));

  /* ---------- what does it look like on me ---------- */
  async function flip(on) {
    if (on) {
      const now = keyOf(combo), same = () => here === 'builder' && keyOf(combo) === now; await still(); if (!same()) return; settled();
      try { await photo.decode(); } catch { lost.add(photo.getAttribute('src')); return drawAsk(); } if (!same()) return;
    }
    turn.goal = on ? 1 : 0; run(); drawAsk(); if (on) inSight();
  }
  const inSight = () => { if (small.matches) scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); };   // in a narrow window the card is above the buttons
  const clothesUp = async () => { if (turn.goal || turn.at) { flip(false); await still(); settled(); } };
  function drawAsk() {
    const now = keyOf(combo), known = photoFor(combo), making = job?.key === now, added = PARTS.some(k => byId.get(combo[k])?.mine);
    ask.textContent = making ? 'It takes about a minute. Keep flicking while you wait.' : trouble[now] ? trouble[now] : known ? ''
      : added ? 'A picture on you only works with the clothes Claude added for you, not with ones you added here yourself.'
      : job ? 'Another picture is being made. This one can go next.' : 'No picture of this one yet. Making it takes about a minute and costs about 18 US cents.';
    see.firstElementChild.textContent = turn.goal ? 'Back to the clothes' : making ? 'Making it' : 'What does it look like on me?'; see.disabled = making || !known && (!!job || added); see.lastElementChild.hidden = !making;
    const saved = mine.some(o => keyOf(o) === now); save.textContent = saved ? 'Saved' : 'Save outfit'; save.disabled = saved;
  }
  doing.see = async () => {
    if (turn.goal) return flip(false); if (photoFor(combo)) return flip(true);
    if (soon) return settled(); if (job) return;   // nothing is made before the price has been on the screen
    const now = keyOf(combo), made = { ...combo }, bar = see.lastElementChild; delete trouble[now]; job = { key: now, since: Date.now() }; bar.style.transform = ''; drawAsk();
    const creep = setInterval(() => { bar.style.transform = `scaleX(${(.94 * (1 - Math.exp(-(Date.now() - job.since) / 50000))).toFixed(3)})`; }, 900);
    let src = null; try { src = await askHelper(made); } catch (e) { trouble[now] = e.message; } clearInterval(creep); job = null;
    if (src) { MADE[now] = src; lost.delete(src); stale.add('outfits'); }
    const looking = here === 'builder' && keyOf(combo) === now; if (here === 'builder') drawAsk(); if (looking) return src && flip(true);
    say(src ? 'Your picture is ready' : 'Your picture could not be made', src ? 'See it' : 'See why', async () => {
      if (here === 'builder') { await go(made); if (src) flip(true); } else { load(made); later = !!src; location.hash = '#builder'; }
    });
  };

  /* ---------- saved outfits ---------- */
  function drawShelf() {
    const list = [...mine].reverse(), was = Object.fromEntries($$('li', shelf).map(li => [li.dataset.id, li.offsetLeft]));
    shelf.innerHTML = list.map(o => `<li data-id="${esc(o.id)}"><button class="mini" data-do="take" data-id="${esc(o.id)}" aria-label="${esc(o.name)}" title="${esc(o.name)}">${laidOut(o, { on: CARD, lazy: false })}</button><button class="quiet" data-do="removeOutfit" data-id="${esc(o.id)}" aria-label="Remove ${esc(o.name)}">Remove</button></li>`).join('');
    $('#saved').hidden = !list.length; if (calm.matches) return;
    for (const li of $$('li', shelf)) { const from = (was[li.dataset.id] ?? li.offsetLeft) - li.offsetLeft; if (from) li.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3, 0, .1, 1)' }); }
  }
  doing.save = () => {
    const o = saveOutfit(combo); if (!o) return; shelf.scrollLeft = 0; drawShelf(); drawAsk(); if (!calm.matches) fly(shelf.firstElementChild, o);
  };
  function fly(li, o) {   // the card shrinks and flies to its place on the shelf, on a curve
    const from = card.getBoundingClientRect(), to = $('.mini', li).getBoundingClientRect(), x = to.left - from.left, y = to.top - from.top, el = document.createElement('div');
    el.className = 'mini flying'; el.innerHTML = laidOut(o, { on: CARD, lazy: false }); Object.assign(el.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
    const path = Array.from({ length: 17 }, (_, i) => { const p = i / 16, q = 1 - p; return { transform: `translate(${(2 * q * p * x * .62 + p * p * x).toFixed(1)}px,${(2 * q * p * Math.min(-40, y - 160) + p * p * y).toFixed(1)}px) scale(${((to.width / from.width) ** p).toFixed(4)})` }; });
    document.body.append(el); $('.mini', li).style.visibility = 'hidden';
    el.animate(path, { duration: 760, easing: 'cubic-bezier(.45, 0, .2, 1)' }).finished.catch(() => {}).then(() => { el.remove(); $('.mini', li).style.visibility = ''; });
  }
  async function go(o) {   // all the rows riffle to these pieces together
    inSight(); await clothesUp(); const next = tidy(o);
    if (next.top === combo.top && next.jacket && combo.jacket) { if (next.jacket !== combo.jacket) { use('jacket'); racks.jacket.find(next.jacket); } }   // only the layer is different
    else { use('top'); if (next.jacket) racks.top.pairWith(byId.get(next.jacket)); combo.jacket = next.jacket; pair.goal = next.jacket ? 1 : 0; }
    for (const k of ['top', 'trousers', 'shoes']) if (next[k] !== combo[k]) { if (racks[k].list.some(p => p.id === next[k])) racks[k].find(next[k]); else { combo[k] = next[k]; racks[k].fill(listFor(k), next[k]); } }
    if (upper === 'top') fillLayers(); changed(); run();
  }
  doing.take = el => go(look(el.dataset.id));

  /* ---------- shuffle: the rows spin and land one after another ---------- */
  doing.shuffle = async () => {
    inSight(); await clothesUp(); use('top'); const over = byId.get(combo.jacket)?.over, way = Math.random() < .5 ? -1 : 1;
    ['top', 'trousers', 'shoes'].forEach((k, i) => {
      const r = racks[k], ok = goal => { const p = r.piece(goal); return p.id !== combo[k] && !(k === 'top' && over && !isShirt(p.id)); };
      const goals = Array.from({ length: r.list.length }, (_, j) => Math.round(r.goal) + way * (r.loops ? 8 + 3 * i + j : j + 1)).filter(ok).slice(0, 5); if (goals.length) r.to(goals[Math.floor(Math.random() * goals.length)], 1.1 + .4 * i, 1.2);
    });
  };

  /* ---------- coming and going ---------- */
  function load(o) { combo = tidy(o); active = upper = 'top'; }
  const start = () => { if (!combo) load(read('rl.mix', null) || DATA.outfits[0]); };
  function put(p) { start(); load({ ...combo, [p.type]: p.id }); active = p.type; if (p.type === 'jacket') upper = 'jacket'; }
  function open(fresh) {
    start(); combo = tidy(combo); if (upper === 'jacket' && !combo.jacket) active = upper = 'top';
    for (const k of PARTS) if (k !== 'jacket') racks[k].fill(listFor(k), combo[k]); fillLayers(); if (combo.jacket) racks.top.pairWith(byId.get(combo.jacket), true); spread(); drawRow();
    pair.set(combo.jacket ? 1 : 0); turn.set(0); settled(); drawShelf();
    for (const r of Object.values(racks)) r.fan.set(r.fan.goal); measure();
    if (later) { later = false; flip(true); }
    else if (fresh && !calm.matches) ['top', 'trousers', 'shoes'].map(k => racks[k === 'top' ? upper : k]).forEach((r, i) => { r.fan.set(0); setTimeout(() => { r.fan.goal = 1; run(); }, 60 + i * 80); });   // the covers fan out from the middle
    draw();
  }
  function show(o) { load(o); later = !!photoFor(combo); }   // opens with the photo if there is one, and otherwise with the button and its price
  return { open, load, show, put, key, redraw() { drawShelf(); drawAsk(); } };
})();
screens.builder = { el: $('#s-builder'), title: 'Outfit builder', open: (id, fresh) => builder.open(fresh) };

/* ---------- inspo: app/inspo.js ---------- */
const inspo = window.Inspo?.({ el: $('#s-inspo'), doing, esc, calm, say, pieces, byId, srcOf, drawn, widthOf, laidOut, CARD, helper, gone: () => all.filter(p => p.hidden).map(p => p.id),
  save: saveOutfit, saved: m => mine.some(o => keyOf(o) === keyOf(m)), onMe(m) { builder.show(m); location.hash = '#builder'; } });
if (inspo) screens.inspo = { el: $('#s-inspo'), title: 'Inspo', ...inspo };

/* ================= 4. clothes ================= */
let tab = 'all', query = '';
const TABS = { all: 'All', ...KIND_NAMES, fav: 'Favourites', buy: 'To buy' };
const inTab = (p, t) => t === 'all' || (t === 'fav' ? p.fav : t === 'buy' ? p.own === false : p.type === t);
const wordsOf = p => [p.name, p.cat, KIND_NAMES[p.type], p.colour, p.fit, p.where, p.season, p.notes, ...(p.tags || [])].join(' ').toLowerCase();
const matches = p => query.split(/\s+/).every(w => wordsOf(p).includes(w));
function drawClothes() {
  stale.delete('clothes');
  $('#pieces').innerHTML = pieces().map(p => `<li data-id="${esc(p.id)}"><a href="#piece/${esc(p.id)}"><span class="pic piece ${p.type}">${pieceImg(p)}</span><span class="name">${esc(p.name)}</span></a>${p.own === false ? '<span class="quiet">To buy</span>' : ''}</li>`).join('');
  filterClothes();
}
function filterClothes() {
  const list = pieces(), found = list.filter(matches);
  if (!list.some(p => inTab(p, tab))) tab = 'all';
  $('#types').innerHTML = Object.entries(TABS).filter(([t]) => list.some(p => inTab(p, t))).map(([t, label]) => `<button data-do="tab" data-to="${t}" ${pressed(t === tab)}>${label}<i>${found.filter(p => inTab(p, t)).length}</i></button>`).join('');
  const see = new Set(found.filter(p => inTab(p, tab)).map(p => p.id));
  for (const li of $$('#pieces > li')) li.hidden = !see.has(li.dataset.id);
  $('#nothing').hidden = see.size > 0;
  $('#nothing').innerHTML = query ? `Nothing here matches “${esc(query)}”. <button class="text" data-do="clearSearch">Clear the search</button>` : 'Nothing here yet.';
}
doing.tab = el => { tab = el.dataset.to; filterClothes(); $(`#types [data-to=${tab}]`).focus({ preventScroll: true }); };
doing.clearSearch = () => { query = $('#search').value = ''; filterClothes(); $('#search').focus(); };
$('#search').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); filterClothes(); });
stale.add('clothes');
screens.clothes = { el: $('#s-clothes'), title: 'Clothes', open() { if (stale.has('clothes')) drawClothes(); } };

/* ---------- one piece ---------- */
let piece = null;
function drawPiece() {
  const p = piece, buy = p.own === false, worn = looks().filter(o => PARTS.some(k => o[k] === p.id));
  const row = (name, value) => value ? `<div><dt>${name}</dt><dd>${value}</dd></div>` : '';
  $('#piecePic').className = 'frame piece ' + p.type; $('#piecePic').innerHTML = pieceImg(p, '', '', { lazy: false, large: true });
  $('#pieceInfo').innerHTML = `<h1>${esc(p.name)}</h1>
    <dl class="facts">${row('To buy', buy && (p.shop?.url ? `<a class="text" href="${esc(p.shop.url)}" target="_blank" rel="noopener">${esc(p.shop.label || 'See it in the shop')}</a>` : 'Not yours yet'))}
      ${row('Fit', esc(p.fit))}${row('Colour', esc(upper(p.colour)))}${row('In the closet', buy ? '' : esc(p.where))}${row('Notes', esc(p.notes).replace(/\n/g, '<br>'))}</dl>
    <div class="acts">${KIND_NAMES[p.type] !== 'Other' ? '<button class="btn" data-do="buildPiece">Build an outfit</button>' : ''}<button class="text" data-do="fav" ${pressed(p.fav)}>${p.fav ? 'Take out of favourites' : 'Add to favourites'}</button></div>
    ${worn.length ? `<div class="worn"><h2>Worn in</h2><ul>${worn.map(o => `<li>${lookLink(o)}</a></li>`).join('')}</ul></div>` : ''}
    <div class="acts last"><button class="text quiet" data-do="editPiece">Edit</button><button class="text quiet" data-do="deletePiece">Delete</button></div>`;
}
screens.piece = { el: $('#s-piece'), under: 'clothes', has: id => byId.has(id), open(id) { piece = byId.get(id); drawPiece(); return piece.name; } };
function clothesChanged() { stale.add('clothes'); stale.add('outfits'); if (here === 'clothes') drawClothes(); if (here === 'piece' && byId.has(piece.id)) { piece = byId.get(piece.id); drawPiece(); document.title = piece.name; } }
doing.buildPiece = () => { builder.put(piece); location.hash = '#builder'; };
doing.fav = () => { change(piece.id, { fav: !piece.fav }); clothesChanged(); $('[data-do=fav]').focus({ preventScroll: true }); };
doing.deletePiece = () => {
  const p = piece, at = kept.findIndex(r => r?.id === p.id), before = p.mine ? kept[at] : null;
  if (p.mine) { kept.splice(at, 1); keep(); } else change(p.id, { hidden: true });
  clothesChanged(); location.hash = '#clothes';
  say(`${p.name} deleted`, 'Undo', () => { if (before) { kept.splice(at, 0, before); keep(); } else change(p.id, { hidden: false }); clothesChanged(); });
};

/* ---------- add or edit a piece, in a panel from the right ---------- */
let draft = null, backTo = null;
const panel = $('#panel'), veil = $('#veil');
function openPanel(html) {
  backTo = document.activeElement; panel.innerHTML = html; panel.hidden = veil.hidden = false; panel.scrollTop = 0; document.documentElement.classList.add('still'); $('main').inert = $('.head').inert = true;
  panel.offsetWidth; panel.classList.add('open'); veil.classList.add('open');
}
function closePanel() {
  if (panel.hidden) return; panel.classList.remove('open'); veil.classList.remove('open'); document.documentElement.classList.remove('still'); $('main').inert = $('.head').inert = false; draft = null;
  setTimeout(() => { if (!panel.classList.contains('open')) { panel.hidden = veil.hidden = true; panel.innerHTML = ''; } }, 340);
  backTo?.focus?.({ preventScroll: true });
}
veil.onclick = closePanel; doing.closePanel = closePanel;
function pieceForm(p) {
  const own = !p || p.mine; draft = { id: p?.id || null, photo: p?.photo || null, w: p?.w, h: p?.h, colour: p?.colour || 'black', hex: p?.hex || COLOURS.black };
  const field = (name, label, value, more = '') => `<label><span class="q">${label}</span><input type="text" name="${name}" value="${esc(value)}" autocomplete="off" ${more}></label>`;
  const pick = (name, label, inner) => `<label><span class="q">${label}</span><select name="${name}">${inner}</select></label>`, opt = (v, now) => `<option ${v === now ? 'selected' : ''}>${esc(v)}</option>`;
  openPanel(`<h1>${p ? 'Edit' : 'Add a piece'}</h1><form class="form" data-form="piece">
    ${own ? `<div class="drop" id="drop"><span class="quiet">Choose a photo or drop one here</span><input type="file" name="photo" accept="image/*" aria-label="Photo"></div>` : ''}
    ${field('name', 'Name', p?.name || '', 'required')}
    ${own ? pick('cat', 'What it is', Object.entries(KINDS).map(([t, list]) => `<optgroup label="${KIND_NAMES[t]}">${list.map(c => opt(c, p?.cat || 'T-shirts')).join('')}</optgroup>`).join('')) : ''}
    ${own ? `<fieldset><span class="q">Colour</span><div class="swatches">${Object.entries(COLOURS).map(([name, hex]) => `<button type="button" data-do="colour" data-to="${name}" style="background:${hex}" aria-label="${upper(name)}" title="${upper(name)}" ${pressed(name === draft.colour)}></button>`).join('')}</div></fieldset>` : ''}
    ${field('fit', 'Fit', p?.fit || '')}
    ${pick('where', 'In the closet', WHERE.map(w => opt(w, p?.where || 'Rail')).join(''))}
    <label><span class="q">Notes</span><textarea name="notes" rows="2">${esc(p?.notes || '')}</textarea></label>
    <div class="acts"><button class="btn">${p ? 'Save' : 'Add it'}</button><button type="button" class="text" data-do="closePanel">Cancel</button></div></form>`);
  showDraft(); $('[name=name]', panel).focus({ preventScroll: true });
}
function showDraft() { const box = $('#drop'); if (!box) return; $('img', box)?.remove(); $('span', box).hidden = !!draft.photo; if (draft.photo) box.insertAdjacentHTML('afterbegin', `<img src="${esc(draft.photo)}" alt="" style="mix-blend-mode:multiply">`); }
doing.addPiece = () => pieceForm(null);
doing.editPiece = () => pieceForm(piece);
doing.colour = el => { draft.colour = el.dataset.to; draft.hex = COLOURS[draft.colour]; for (const b of $$('.swatches button', panel)) b.setAttribute('aria-pressed', b === el); };
panel.addEventListener('change', e => { if (e.target.name === 'photo' && e.target.files[0]) takePhoto(e.target.files[0]); });
for (const [ev, on] of [['dragenter', 1], ['dragover', 1], ['dragleave', 0], ['drop', 0]]) panel.addEventListener(ev, e => {
  const box = e.target.closest?.('#drop'); if (ev !== 'dragleave') e.preventDefault(); box?.classList.toggle('over', !!on);
  if (ev === 'drop' && box && e.dataTransfer.files[0]) takePhoto(e.dataTransfer.files[0]);
});
async function takePhoto(file) {
  let img; try { img = await createImageBitmap(file); } catch { return say('That photo does not open here. Save it as a JPEG and try again.'); }
  const k = Math.min(1, 800 / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = w; c.height = h; g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data; let cut = false, x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 3; i < px.length && !cut; i += 4) cut = px[i] < 250;   // is the background already gone?
  const garment = i => cut ? px[i + 3] > 24 : Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) > 36;   // or else: anything unlike the corner
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (garment(i)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 > x0) {   // trim it to the garment, so it shows at its real size
    const part = g.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1); c.width = part.width; c.height = part.height; g.putImageData(part, 0, 0);
  }
  if (draft) { Object.assign(draft, { photo: cut ? c.toDataURL('image/webp', .86) : c.toDataURL('image/jpeg', .84), w: c.width, h: c.height }); showDraft(); }
}
forms.piece = form => {
  const f = Object.fromEntries(new FormData(form)), name = f.name.trim(); if (!name) return;
  const what = { name, fit: f.fit.trim(), where: f.where, notes: f.notes.trim() }, before = JSON.stringify(kept);
  let id = draft.id;
  if (id && !byId.get(id).mine) { const given = DATA.items.find(p => p.id === id); if (!change(id, { edits: Object.fromEntries(Object.entries(what).filter(([k, v]) => v !== (given[k] || ''))) })) return undoKept(before); }
  else {
    Object.assign(what, { cat: f.cat, color: draft.colour, hex: draft.hex, photo: draft.photo, w: draft.w, h: draft.h });
    if (id) Object.assign(record(id), what); else { id = 'w' + Date.now().toString(36); kept.push({ id, season: 'All year', tags: [], fav: false, added: Date.now(), ...what }); }
    if (!keep()) return undoKept(before);
  }
  const fresh = !draft.id; closePanel(); clothesChanged(); if (fresh) location.hash = '#piece/' + id;
};
const undoKept = before => { kept = JSON.parse(before); gather(); };

/* ================= 5. room ================= */
const room = (() => {
  const el = $('#s-room'), R = window.Room; let state = 'new', open = null, seen = '', drawnFor = null;
  const wait = html => { $('#roomWait').innerHTML = html; $('#roomWait').hidden = !html; };
  const on = v => pressed(v);

  async function show() {
    if (!R) return wait('The room is not in this folder yet.');
    const wear = pieces().filter(p => p.own !== false).map(p => ({ id: p.id, name: p.name, cat: p.type === 'shoes' ? 'Shoes' : p.cat, hex: p.hex, where: p.where })), sign = JSON.stringify(wear);
    if (sign !== seen) { seen = sign; R.setClothes(wear); }
    R.resume(); if (state === 'ready' || state === 'loading') return;
    state = 'loading'; wait('Getting the room ready'); listen();
    try { await R.start($('#roomView'), { background: '#f3f3f3' }); }
    catch (e) { console.warn(e); state = 'failed'; return wait('The room could not load. It needs the internet to open.<button class="btn plain" data-do="reload">Try again</button>'); }
    state = 'ready'; wait(''); if (here !== 'room') R.pause();
    for (const id of ['roomSide', 'roomTools', 'roomFoot']) $('#' + id).hidden = false;
    $('#roomViews').innerHTML = R.views.map(v => `<button data-do="roomView" data-to="${v.id}">${esc(v.label)}</button>`).join('');
    drawViews(); changed();
  }
  doing.reload = () => location.reload();

  const apart = text => (text || '').split(' · ').map(t => `<span>${esc(t)}</span>`).join('');   // the room joins its hints with dots
  let listening = false;
  function listen() {
    if (listening) return; listening = true;
    R.on('change', changed); R.on('view', drawViews); R.on('message', text => { if (here === 'room') say(text); });
    R.on('clothes', id => { location.hash = id && byId.has(id) ? '#piece/' + id : '#clothes'; });
    R.on('tip', t => { const tip = $('#roomTip'); tip.hidden = !t; if (!t) return; tip.innerHTML = apart(t.text); const w = tip.offsetWidth; tip.style.transform = `translate(${Math.min(t.x + 14, innerWidth - w - 8)}px,${Math.min(t.y + 16, innerHeight - 48)}px)`; });
    R.on('walk', w => { $('#roomHint').hidden = $('#roomDot').hidden = !w.active; $('#roomHint').innerHTML = apart(w.hint); });
  }
  const drawViews = () => { for (const b of $$('#roomViews button')) b.setAttribute('aria-pressed', b.dataset.to === R.view); };
  doing.roomView = b => { R.goView(b.dataset.to); b.blur(); };
  doing.roomUndo = () => R.undo(); doing.roomRedo = () => R.redo();
  doing.roomPicture = async () => {
    try { const a = document.createElement('a'), url = URL.createObjectURL(await R.picture()); a.href = url; a.download = 'My room.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000); say('Picture saved to your downloads'); }
    catch { say('The picture could not be made. Try again.'); }
  };

  function changed() {
    if (state !== 'ready') return;
    $('[data-do=roomUndo]').disabled = !R.canUndo; $('[data-do=roomRedo]').disabled = !R.canRedo;
    drawPiece(); if (open) drawPanel();
  }

  /* ---------- the piece that is selected ---------- */
  let sliding = false;
  function drawPiece() {
    if (sliding) return; const s = R.selected(), box = $('#roomPiece'); box.hidden = !s; if (!s) { box.innerHTML = ''; return; }
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const turn = (deg, label, side) => `<button data-do="roomTurn" data-by="${deg}" data-key="turn${deg}" aria-label="Turn ${Math.abs(deg)} degrees ${side}">${side === 'left' ? CHEVRON.left + label : label + CHEVRON.right}</button>`;
    box.innerHTML = `<header><h2>${esc(s.name)}</h2><button class="text quiet" data-do="roomDone" data-key="done">Done</button></header><p class="quiet" id="roomSize">${esc(s.size)}</p>
      ${s.canRotate ? `<div class="turns" role="group" aria-label="Turn">${turn(90, '90°', 'left')}${turn(15, '15°', 'left')}${turn(-15, '15°', 'right')}${turn(-90, '90°', 'right')}</div>` : ''}
      <div class="lines">${s.controls.map(c => {
        const key = `data-control="${esc(c.key)}" data-key="${esc(c.key)}"`;
        if (c.type === 'range') return `<label class="slide"><div><span>${esc(c.label)}</span><span class="quiet">${esc(c.text)}</span></div><input type="range" ${key} min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}"></label>`;
        if (c.type === 'toggle') return `<div><span>${esc(c.label)}</span>${yesNo('roomToggle', c.key, c.value)}</div>`;
        return `<label><span>${esc(c.label)}</span><select ${key}>${c.options.map(([v, label]) => `<option value="${esc(v)}" ${v === c.value ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;
      }).join('')}</div>
      <div class="acts"><button class="text" data-do="roomCopy" data-key="copy">Duplicate</button><button class="text" data-do="roomRemove" data-key="remove">Remove</button></div>`;
    if (focus) $(`[data-key="${focus}"]`, box)?.focus();
  }
  const yesNo = (act, key, value) => `<div class="picks" role="group">${[[true, 'On'], [false, 'Off']].map(([v, label]) => `<button data-do="${act}" data-of="${esc(key)}" data-to="${v}" data-key="${esc(key)}${v}" ${on(value === v)}>${label}</button>`).join('')}</div>`;
  doing.roomDone = () => R.select(null); doing.roomTurn = b => R.rotate(+b.dataset.by); doing.roomCopy = () => R.duplicate(); doing.roomRemove = () => R.remove(R.selected()?.id);
  doing.roomToggle = b => R.setControl(b.dataset.of, b.dataset.to === 'true', true);
  $('#roomPiece').addEventListener('input', e => {
    if (e.target.type !== 'range') return; sliding = true; R.setControl(e.target.dataset.control, +e.target.value, false);
    const s = R.selected(); $('.quiet', e.target.closest('label')).textContent = s.controls.find(c => c.key === e.target.dataset.control).text; $('#roomSize').textContent = s.size;
  });
  $('#roomPiece').addEventListener('change', e => { const key = e.target.dataset.control; if (!key) return; sliding = false; R.setControl(key, e.target.type === 'range' ? +e.target.value : e.target.value, true); drawPiece(); });

  /* ---------- furniture, layouts, settings ---------- */
  doing.roomPanel = b => {
    open = open === b.dataset.panel ? null : b.dataset.panel;
    for (const x of $$('#roomSide .tabs button')) x.setAttribute('aria-pressed', x.dataset.panel === open);
    $('#roomSide').classList.toggle('open', !!open); if (open) { $('#roomPanel').scrollTop = 0; drawPanel(); }
  };
  const when = d => d.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])\.?m\.?/i, (_, x) => ' ' + x.toLowerCase() + 'm');
  function drawPanel() {
    const box = $('#roomPanel');
    if (open === 'furniture') {
      if (drawnFor !== open) {
        const cards = group => `<ul class="things">${R.catalog.filter(c => c.group === group).map(c => `<li><button draggable="true" data-do="roomAdd" data-type="${esc(c.type)}"><span class="pic"><img alt="" draggable="false" data-thumb="${esc(c.type)}"></span>${esc(c.name)}</button></li>`).join('')}</ul>`;
        box.innerHTML = `${R.catalog.some(c => c.group === 'mine') ? `<h2>Yours</h2>${cards('mine')}<h2>Ideas</h2>` : ''}${cards('ideas')}<h2>In the room</h2><ul class="rows" id="roomItems"></ul>`; thumbs();
      }
      const now = R.selected()?.id;
      $('#roomItems').innerHTML = R.items().map(i => `<li><button data-do="roomSelect" data-id="${esc(i.id)}" ${on(i.id === now)}>${esc(i.name)}</button><button data-do="roomDrop" data-id="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">Remove</button></li>`).join('') || '<li class="quiet">Nothing yet</li>';
    }
    if (open === 'layouts') box.innerHTML = `<ul class="options">${R.slots().map(s => `<li>Option ${s.name}<span>${s.savedAt ? when(s.savedAt) : 'Empty'}</span><div>${s.savedAt ? `<button class="text" data-do="roomLoad" data-to="${s.name}">Open</button>` : ''}<button class="text" data-do="roomSave" data-to="${s.name}">${s.savedAt ? 'Replace' : 'Save here'}</button></div></li>`).join('')}</ul>
      <div class="stack"><button class="text" data-do="roomReal">Back to my real room</button><button class="text" data-do="roomEmpty">Empty room</button></div>`;
    if (open === 'settings') {
      const s = R.settings();
      box.innerHTML = `<div class="lines"><div><span>Walls</span><div class="picks" role="group">${[['auto', 'Auto'], ['low', 'Low'], ['all', 'All']].map(([v, label]) => `<button data-do="roomWalls" data-to="${v}" ${on(s.walls === v)}>${label}</button>`).join('')}</div></div>
        <div><span>Snap to 5 cm</span>${yesNo('roomSet', 'snap', s.snap)}</div><div><span>Grid on the floor</span>${yesNo('roomSet', 'grid', s.grid)}</div></div>
        <h2>Room size in cm</h2><div class="lines">${s.size.map(z => `<label><span>${esc(z.label)}</span><input type="number" step="5" data-size="${esc(z.key)}" value="${z.cm}"></label>`).join('')}</div>`;
    }
    drawnFor = open;
  }
  async function thumbs() {   // one at a time, so the page never stutters
    for (const img of $$('[data-thumb]')) { const url = await R.thumb(img.dataset.thumb).catch(() => null); if (url) img.src = url; await new Promise(requestAnimationFrame); }
  }
  doing.roomAdd = b => R.add(b.dataset.type); doing.roomSelect = b => R.select(b.dataset.id); doing.roomDrop = b => R.remove(b.dataset.id);
  doing.roomSave = b => R.saveSlot(b.dataset.to); doing.roomLoad = b => R.loadSlot(b.dataset.to); doing.roomReal = () => R.resetRoom(); doing.roomEmpty = () => R.emptyRoom();
  doing.roomWalls = b => R.set('walls', b.dataset.to); doing.roomSet = b => R.set(b.dataset.of, b.dataset.to === 'true');
  $('#roomPanel').addEventListener('change', e => { if (e.target.dataset.size) R.set('size.' + e.target.dataset.size, +e.target.value); });

  /* ---------- drag a piece of furniture from the panel into the room ---------- */
  let dragged = null;
  el.addEventListener('dragstart', e => { const b = e.target.closest('[data-type]'); if (!b) return; dragged = b.dataset.type; e.dataTransfer.setData('text/plain', dragged); e.dataTransfer.effectAllowed = 'copy'; const img = $('img', b); if (img.src) e.dataTransfer.setDragImage(img, 40, 60); });
  el.addEventListener('dragover', e => { if (!dragged) return; const over = !e.target.closest('.sheet'); el.classList.toggle('dropping', over); if (over) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  el.addEventListener('drop', e => { if (!dragged) return; e.preventDefault(); R.add(dragged, e.clientX, e.clientY); });
  el.addEventListener('dragend', () => { dragged = null; el.classList.remove('dropping'); });

  return { show, hide: () => R?.pause() };
})();
screens.empty = { el: $('#s-empty'), title: 'Real Life Sims', under: 'outfits', open() {} };
screens.room = { el: $('#s-room'), title: 'Room', open() { room.show(); }, close() { room.hide(); } };

/* ================= keys ================= */
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); return closePanel(); }
  if (!panel.hidden || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  if (here === 'outfit' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); doing.stepOutfit({ dataset: { by: e.key === 'ArrowLeft' ? -1 : 1 } }); }
  if (here === 'builder') builder.key(e);
  if (e.key === 'Escape' && screens[here].under) location.hash = '#' + screens[here].under;
});

/* ================= start ================= */
gather(); drawSwitch(); route();
})();
