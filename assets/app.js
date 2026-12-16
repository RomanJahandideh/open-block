// Open Block: a public co-design table where people and transparent AI agents shape one street block.
// Everything runs in this browser. The agents are deterministic, rule-based stand-ins: they make no
// network calls, cite the rule card or formula they used, and say "not covered" instead of guessing.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ world */
// Isometric projection. World units are cells; z is in pixels.
const S = 34, C = 0.866, OX = 286, OY = 92;
const COLS = 12, ROWS = 8;
const P = (x, y, z = 0) => [OX + (x - y) * S * C, OY + (x + y) * S * 0.5 - z];
const pts = (a) => a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const poly = (a, fill, extra = '') => `<polygon points="${pts(a)}" fill="${fill}" ${extra}/>`;
const quad = (x0, y0, x1, y1, z = 0) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];

// Rows, back to front: 0 lane, 1 rear yard, 2 back garden, 3-4 houses, 5 front yard, 6 boulevard, 7 street.
// Columns 10-11 are the corner lot (a gravel parking lot today).
const UTIL = new Set([3, 7]);          // boulevard cells over a marked utility line
const CARS = [1, 2, 4, 5, 7, 8];       // curb spaces with a parked car
const PLAZA_X = [10, 11];              // street end beside the corner
const OPEN_CELLS = 52;                 // yards (30) + boulevard (12) + corner lot (10)
function cellType(x, y) {
  if (y === 0) return 'lane';
  if (y === 7) return 'street';
  if (y === 6) return 'boulevard';
  if (x >= 10) return 'corner';
  if (y === 1) return 'rear';
  if (y === 2) return 'back';
  if (y === 3 || y === 4) return 'house';
  return 'front';
}
const CELL_NAME = { lane: 'Back lane', street: 'Street', boulevard: 'Boulevard', corner: 'Corner lot', rear: 'Rear yard', back: 'Back garden', house: 'House', front: 'Front yard' };
const HOUSES = [
  { wall: '#efe3d2', side: '#d9c8b1', roof: '#8a5443', roofSide: '#6d3f31', h: 36 },
  { wall: '#dfe6e3', side: '#c3cfca', roof: '#3f5a64', roofSide: '#2f4650', h: 40 },
  { wall: '#f1dfc9', side: '#dcc5a8', roof: '#9a6b3e', roofSide: '#7a522c', h: 34 },
  { wall: '#e6e0ef', side: '#cbc3d9', roof: '#5b4a6e', roofSide: '#463856', h: 42 },
  { wall: '#e4ead9', side: '#c9d3ba', roof: '#6c7a46', roofSide: '#545f35', h: 36 },
];

/* ------------------------------------------------------------------ rules */
// A fictional sample bylaw. It is illustrative only and is not any city's real bylaw.
const RULES = {
  R1: { title: 'Trees', text: 'Trees may go on the boulevard, in yards or on open ground. Boulevard trees need an empty boulevard cell between them and may not sit over a marked utility line.' },
  R2: { title: 'Laneway homes', text: 'One laneway home per lot, in the rear yard beside the lane, up to two storeys.' },
  R3: { title: 'Corner building', text: 'A building over three storeys on the corner lot needs a rezoning and a public hearing.' },
  R4: { title: 'Bike corrals', text: 'A bike corral may replace one curb parking space.' },
  R5: { title: 'Rain gardens', text: 'Rain gardens may go on the boulevard or in yards, but not over a marked utility line.' },
  R6: { title: 'Seating', text: 'Benches may go on the boulevard where the sidewalk stays clear.' },
  R7: { title: 'Shared gardens', text: 'Shared gardens may go in rear yards, back gardens or on the corner lot.' },
};
const LEVEL = {
  ok: { word: 'Allowed', cls: 'ok' },
  ask: { word: 'Needs approval', cls: 'ask' },
  no: { word: 'Against the rule', cls: 'no' },
  nc: { word: 'Not covered', cls: 'nc' },
};
const TOOLS = {
  tree: { label: 'Tree', hint: 'Shade and canopy' },
  raingarden: { label: 'Rain garden', hint: 'Soaks up runoff' },
  bench: { label: 'Bench', hint: 'A place to stop' },
  corral: { label: 'Bike corral', hint: 'Replaces one car space' },
  laneway: { label: 'Laneway home', hint: 'One more home' },
  garden: { label: 'Shared garden', hint: 'Grow food together' },
  plaza: { label: 'Street plaza', hint: 'Close the street end' },
  infill: { label: '4-storey homes', hint: '14 homes, a café' },
};

const live = (items) => items.filter((i) => i.status === 'placed');
function cellsOf(i) {
  if (i.type === 'infill') return [[10, 2], [11, 2], [10, 3], [11, 3], [10, 4], [11, 4]];
  return [[i.x, i.y]];
}
const itemAt = (x, y, items) => items.find((i) => i.status === 'placed' && cellsOf(i).some(([a, b]) => a === x && b === y));

// Returns { level, rule, note } or { level: 'invalid', note } when the spot cannot physically take the item.
function check(type, x, y, items) {
  const t = cellType(x, y);
  const bad = (note) => ({ level: 'invalid', note });
  const its = live(items);
  if (type === 'infill') {
    if (t !== 'corner') return bad('The 4-storey building can only be proposed on the corner lot.');
    if (its.some((i) => i.type === 'infill')) return bad('There is already a building proposed on the corner.');
    const blocker = [[10, 2], [11, 2], [10, 3], [11, 3], [10, 4], [11, 4]].map(([a, b]) => itemAt(a, b, its)).find(Boolean);
    if (blocker) return bad(`Its footprint overlaps the ${TOOLS[blocker.type].label.toLowerCase()} on the corner. Withdraw that first.`);
    return { level: 'ask', rule: 'R3', note: 'Four storeys is over the three-storey limit, so this would need a rezoning and a public hearing. People can still propose it here.' };
  }
  if (itemAt(x, y, its)) return bad('That spot is already used.');
  switch (type) {
    case 'tree':
      if (!['boulevard', 'front', 'back', 'rear', 'corner'].includes(t)) return bad('Trees need open ground, not a road, lane or roof.');
      if (t === 'boulevard' && UTIL.has(x)) return { level: 'no', rule: 'R1', note: 'This boulevard cell is over a marked utility line.' };
      if (t === 'boulevard' && its.some((i) => i.type === 'tree' && i.y === 6 && Math.abs(i.x - x) === 1)) return { level: 'no', rule: 'R1', note: 'A boulevard tree is right next to this one; the rule asks for one empty cell between them.' };
      return { level: 'ok', rule: 'R1', note: 'Trees are allowed here.' };
    case 'raingarden':
      if (!['boulevard', 'front', 'back', 'rear', 'corner'].includes(t)) return bad('Rain gardens need open ground.');
      if (t === 'boulevard' && UTIL.has(x)) return { level: 'no', rule: 'R5', note: 'This boulevard cell is over a marked utility line.' };
      return { level: 'ok', rule: 'R5', note: 'Rain gardens are allowed here.' };
    case 'bench':
      if (t !== 'boulevard') return bad('Benches go on the boulevard in this prototype.');
      return { level: 'ok', rule: 'R6', note: 'Seating is allowed on the boulevard.' };
    case 'corral':
      if (t !== 'street') return bad('A bike corral goes in a curb parking space.');
      if (!CARS.includes(x)) return bad('There is no marked parking space at this part of the curb.');
      return { level: 'ok', rule: 'R4', note: 'A corral may replace this parking space.' };
    case 'laneway':
      if (t !== 'rear') return bad('Laneway homes go in a rear yard, beside the lane.');
      if (its.some((i) => i.type === 'laneway' && Math.floor(i.x / 2) === Math.floor(x / 2))) return { level: 'no', rule: 'R2', note: 'This lot already has a laneway home proposed; the rule allows one per lot.' };
      return { level: 'ok', rule: 'R2', note: 'One laneway home is allowed on this lot.' };
    case 'garden':
      if (!['rear', 'back', 'corner'].includes(t)) return bad('Shared gardens go in rear yards, back gardens or on the corner lot.');
      return { level: 'ok', rule: 'R7', note: 'A shared garden is allowed here.' };
    case 'plaza':
      if (t !== 'street' || !PLAZA_X.includes(x)) return bad('Only the street end beside the corner can be proposed as a plaza here.');
      return { level: 'nc', rule: null, note: 'The sample bylaw has no rule for turning part of a street into a plaza. A real process would need a traffic review and city approval, so the agent will not guess.' };
  }
  return bad('Unknown item.');
}

/* --------------------------------------------------------------- metrics */
// Orientation: north points toward the street (+y), so east is -x. The houses sit on the south side of an
// east-west street, and shadows fall forward onto front yards and the boulevard, where people can see them.
function sun(hour) {
  const az = (90 + (hour - 6) * 15) * Math.PI / 180;
  const alt = Math.max(9, 58 * Math.sin(Math.PI * (hour - 6) / 12)) * Math.PI / 180;
  return { dx: Math.sin(az), dy: -Math.cos(az), k: Math.min(5, 1 / Math.tan(alt)) };
}
function hull(p) {
  p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Sutherland-Hodgman clip of a world-space polygon to the block's rectangle.
function clipRect(p, x0, y0, x1, y1) {
  const edges = [[(q) => q[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(q) => q[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(q) => q[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(q) => q[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  for (const [inn, cut] of edges) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if (inn(b)) { if (!inn(a)) out.push(cut(a, b)); out.push(b); } else if (inn(a)) out.push(cut(a, b));
    }
    p = out;
    if (!p.length) break;
  }
  return p;
}
function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// Footprints of things that cast shadows: [x, y, w, d, heightPx]
function casters(items) {
  const out = HOUSES.map((h, l) => [l * 2 + 0.15, 3.1, 1.7, 1.8, h.h + 14]);
  for (const i of live(items)) {
    if (i.type === 'laneway') out.push([i.x + 0.12, i.y + 0.12, 0.76, 0.76, 30]);
    if (i.type === 'infill') out.push([10.05, 2.05, 1.9, 2.9, 124]);
  }
  return out;
}
function shadowPolys(items, hour) {
  const s = sun(hour);
  return casters(items).map(([x, y, w, d, h]) => {
    const L = (h / S) * s.k, ox = s.dx * L, oy = s.dy * L;
    const base = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
    return hull(base.concat(base.map(([a, b]) => [a + ox, b + oy])));
  });
}
function shadedYards(items, hour) {
  const polys = shadowPolys(items, hour);
  let n = 0;
  for (let y = 1; y < 7; y++) for (let x = 0; x < 10; x++) {
    const t = cellType(x, y);
    if (t === 'house') continue;
    if (itemAt(x, y, live(items))?.type === 'laneway') continue;
    if (polys.some((p) => inside([x + 0.5, y + 0.5], p))) n++;
  }
  return n;
}
function metrics(items, hour) {
  const its = live(items);
  const n = (t) => its.filter((i) => i.type === t).length;
  const trees = n('tree') + BASE_TREES.length;
  let hard = 0;
  for (let y = 1; y < 6; y++) for (const x of [10, 11]) { const i = itemAt(x, y, its); if (!i || i.type === 'bench' || i.type === 'infill') hard++; }
  hard += n('laneway');
  return {
    homes: 5 + n('laneway') + (n('infill') ? 14 : 0),
    canopy: Math.round(100 * Math.min(1, trees * 1.5 / OPEN_CELLS)),
    permeable: Math.round(100 * (OPEN_CELLS - hard) / OPEN_CELLS),
    parking: CARS.length - n('corral'),
    shade: shadedYards(items, hour),
    places: n('bench') + n('plaza') + n('garden'),
  };
}
const BASE_TREES = [[5, 6], [0, 2], [6, 2], [8, 5]];

/* ---------------------------------------------------------------- state */
const KEY = 'open-block-v1';
const SEAT_COLORS = ['#D9653B', '#2E7D6B', '#5B6BC9', '#B4478A', '#8A7A1F', '#2F8FB8', '#7C4DBA', '#C24848'];
const ROLES = ['Renter', 'Homeowner', 'Business owner', 'Young resident', 'Older resident', 'Planner', 'Facilitator', 'Visitor'];
const blank = () => ({ v: 1, seats: [], items: [], events: [], history: [], drafts: [], dismissed: [], initiative: 'suggest', seq: 1 });
let state = load() || blank();
let me = sessionStorage.getItem(KEY + ':seat') || null;   // seat in THIS window (not shared)
let tool = null, selected = null, cursor = [5, 5], hour = 15, replay = null, lastNew = null, hoverCell = null;

function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
const chan = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;
function commit(event) {
  if (event) {
    state.events.push({ t: Date.now(), seat: me, ...event });
    state.history.push(JSON.stringify(state.items));
    if (state.history.length > 300) { state.history.shift(); state.events.shift(); }
  }
  localStorage.setItem(KEY, JSON.stringify(state));
  chan?.postMessage(state);
  render();
}
chan?.addEventListener('message', (e) => { state = e.data; if (me && !seat(me)) me = null; render(); });
const seat = (id) => state.seats.find((s) => s.id === id);
const seatName = (id) => id === 'agent' ? 'Facilitator agent' : seat(id)?.name || 'Someone';
const seatColor = (id) => seat(id)?.color || '#6b746f';
const uid = () => (state.seq++).toString(36) + Math.random().toString(36).slice(2, 5);

/* ---------------------------------------------------------------- agents */
// Facilitator suggestions are derived from the current block, never stored as decisions.
function suggestions() {
  if (!['suggest', 'draft'].includes(state.initiative)) return [];
  const its = state.items, m = metrics(its, hour), out = [];
  const firstOk = (type, cells) => cells.find(([x, y]) => check(type, x, y, its).level === 'ok');
  if (m.canopy < 25) {
    const c = firstOk('tree', [[1, 6], [9, 6], [11, 6], [2, 5], [10, 5], [4, 1], [8, 1]]);
    if (c) out.push({ key: `tree@${c}`, type: 'tree', x: c[0], y: c[1], why: `Tree canopy is about ${m.canopy}%. A tree here is allowed (R1) and adds shade on the sidewalk.`, proxy: 'canopy' });
  }
  if (m.permeable < 85) {
    const c = firstOk('raingarden', [[11, 5], [10, 5], [11, 1], [9, 6], [1, 6]]);
    if (c) out.push({ key: `raingarden@${c}`, type: 'raingarden', x: c[0], y: c[1], why: `Permeable ground is ${m.permeable}%. A rain garden on this spot would soak up runoff from the corner lot (R5).`, proxy: 'permeable' });
  }
  if (m.homes < 9) {
    const c = firstOk('laneway', [[1, 1], [3, 1], [5, 1], [7, 1], [9, 1]]);
    if (c) out.push({ key: `laneway@${c}`, type: 'laneway', x: c[0], y: c[1], why: `The block has ${m.homes} homes. This lot has room for one laneway home under R2, with little new shade on neighbours.`, proxy: 'homes' });
  }
  if (!live(its).some((i) => i.type === 'bench')) {
    const c = firstOk('bench', [[4, 6], [8, 6], [2, 6]]);
    if (c) out.push({ key: `bench@${c}`, type: 'bench', x: c[0], y: c[1], why: 'There is nowhere to sit on this block yet. Benches are allowed on the boulevard (R6).', proxy: 'places' });
  }
  return out.filter((s) => !state.dismissed.includes(s.key)).slice(0, 3);
}
// At "draft" initiative the facilitator drops its suggestions onto the block as ghosts that people must accept.
function syncDrafts() {
  const want = state.initiative === 'draft' ? suggestions() : [];
  const same = want.length === state.drafts.length && want.every((w, i) => state.drafts[i]?.key === w.key);
  if (!same) state.drafts = want;
}
function climateLine(m, b) {
  const parts = [];
  const d = (k, unit, word) => { const v = m[k] - b[k]; if (v) parts.push(`${word} ${v > 0 ? 'up' : 'down'} ${Math.abs(v)}${unit}`); };
  d('homes', '', 'homes'); d('canopy', ' points', 'canopy'); d('permeable', ' points', 'permeable ground'); d('parking', '', 'curb spaces');
  const sh = m.shade - b.shade;
  if (sh) parts.push(`${Math.abs(sh)} ${Math.abs(sh) === 1 ? 'yard cell' : 'yard cells'} ${sh > 0 ? 'more' : 'fewer'} in shade at ${hour}:00`);
  return parts.length ? `Compared with today's block: ${parts.join(', ')}.` : 'Nothing has changed from today\'s block yet.';
}

/* ---------------------------------------------------------------- drawing */
function box(x0, y0, w, d, h, z0, top, left, right, extra = '') {
  const x1 = x0 + w, y1 = y0 + d;
  return poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z0 + h), P(x0, y1, z0 + h)], left, extra) +
    poly([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z0 + h), P(x1, y0, z0 + h)], right, extra) +
    poly(quad(x0, y0, x1, y1, z0 + h), top, extra);
}
const TILE = { lane: '#b9b4a8', street: '#5d6266', boulevard: '#9cc27f', corner: '#c9bfae', rear: '#a9cf8c', back: '#b3d595', house: '#a9cf8c', front: '#b8d99a' };
function ground() {
  let s = '';
  // slab edges
  s += poly([P(0, ROWS, 0), P(COLS, ROWS, 0), P(COLS, ROWS, -16), P(0, ROWS, -16)], '#7b7468');
  s += poly([P(COLS, 0, 0), P(COLS, ROWS, 0), P(COLS, ROWS, -16), P(COLS, 0, -16)], '#958d80');
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const t = cellType(x, y);
    let fill = TILE[t];
    if (t !== 'street' && t !== 'lane' && t !== 'corner' && (x + y) % 2) fill = shade(fill, -6);
    s += `<polygon class="cell" data-x="${x}" data-y="${y}" points="${pts(quad(x, y, x + 1, y + 1))}" fill="${fill}"/>`;
  }
  // sidewalk strip along the boulevard's street edge, curb and lane markings
  s += poly([P(0, 6.62), P(COLS, 6.62), P(COLS, 7), P(0, 7)], '#ddd8cc', 'pointer-events="none"');
  s += poly([P(0, 7), P(COLS, 7), P(COLS, 7.06, 0), P(0, 7.06)], '#efece4', 'pointer-events="none"');
  for (let x = 0.4; x < COLS; x += 1.1) s += poly([P(x, 7.62), P(x + 0.5, 7.62), P(x + 0.5, 7.68), P(x, 7.68)], '#e9d27a', 'pointer-events="none"');
  for (const x of CARS) s += poly([P(x + 0.02, 7.02), P(x + 0.06, 7.02), P(x + 0.06, 7.4), P(x + 0.02, 7.4)], '#e8e6df', 'pointer-events="none" opacity=".7"');
  // utility line markers
  for (const x of UTIL) s += `<g pointer-events="none">${poly([P(x + 0.2, 6.25), P(x + 0.8, 6.25), P(x + 0.8, 6.45), P(x + 0.2, 6.45)], '#f3c63c')}<text x="${P(x + 0.5, 6.35)[0].toFixed(1)}" y="${(P(x + 0.5, 6.35)[1] + 2.4).toFixed(1)}" font-size="5.6" text-anchor="middle" font-weight="700" fill="#5a4600">UTILITY</text></g>`;
  // corner lot parking lines
  for (let y = 1.5; y < 6; y += 1) s += poly([P(10.1, y), P(11.9, y), P(11.9, y + 0.04), P(10.1, y + 0.04)], '#f3efe6', 'pointer-events="none" opacity=".55"');
  // property lines between lots
  for (let l = 1; l < 5; l++) s += `<line x1="${P(l * 2, 1)[0]}" y1="${P(l * 2, 1)[1]}" x2="${P(l * 2, 6)[0]}" y2="${P(l * 2, 6)[1]}" stroke="#7fa665" stroke-width=".8" stroke-dasharray="3 3" pointer-events="none"/>`;
  return s;
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return '#' + [c(n >> 16), c((n >> 8) & 255), c(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function drawTree(x, y, k = 1) {
  const [cx, cy] = P(x + 0.5, y + 0.5);
  const h = 26 * k, r = 13 * k;
  return `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - h}" stroke="#6e4d34" stroke-width="${2.6 * k}" stroke-linecap="round"/>` +
    `<g class="canopy" style="transform-origin:${cx}px ${cy - h * .6}px"><circle cx="${cx - r * .45}" cy="${cy - h - 2}" r="${r * .8}" fill="#3f7a46"/><circle cx="${cx + r * .45}" cy="${cy - h}" r="${r * .78}" fill="#357040"/>` +
    `<circle cx="${cx}" cy="${cy - h - r * .55}" r="${r * .86}" fill="#4d8c50"/><circle cx="${cx - r * .25}" cy="${cy - h - r * .8}" r="${r * .38}" fill="#6aa864" opacity=".8"/></g>`;
}
function drawHouse(l, hs) {
  const x0 = l * 2 + 0.15, y0 = 3.1, w = 1.7, d = 1.8, H = hs.h, x1 = x0 + w, y1 = y0 + d, ym = y0 + d / 2, R = 16;
  let s = box(x0, y0, w, d, H, 0, hs.wall, hs.wall, hs.side);
  for (const a of [0.25, 1.05]) s += poly([P(x0 + a, y1, 14), P(x0 + a + 0.38, y1, 14), P(x0 + a + 0.38, y1, 27), P(x0 + a, y1, 27)], '#6f8ea0');
  s += poly([P(x0 + 0.72, y1, 0), P(x0 + 0.98, y1, 0), P(x0 + 0.98, y1, 20), P(x0 + 0.72, y1, 20)], shade(hs.roof, 10));
  s += poly([P(x1, y0 + 0.4, 16), P(x1, y0 + 0.75, 16), P(x1, y0 + 0.75, 28), P(x1, y0 + 0.4, 28)], '#6f8ea0');
  s += poly([P(x0 - 0.06, y0 - 0.06, H), P(x1 + 0.06, y0 - 0.06, H), P(x1 + 0.06, ym, H + R), P(x0 - 0.06, ym, H + R)], hs.roofSide);
  s += poly([P(x1, y0, H), P(x1, y1, H), P(x1, ym, H + R)], hs.side);
  s += poly([P(x0 - 0.06, y1 + 0.06, H), P(x1 + 0.06, y1 + 0.06, H), P(x1 + 0.06, ym, H + R), P(x0 - 0.06, ym, H + R)], hs.roof);
  // front path
  s += poly([P(x0 + 0.72, y1), P(x0 + 0.98, y1), P(x0 + 0.98, 6), P(x0 + 0.72, 6)], '#e2dccd', 'opacity=".9"');
  return `<g class="obj house" data-x="${l * 2}" data-y="3">${s}</g>`;
}
function drawCar(x, i) {
  const cols = [['#c7533a', '#a8432e', '#8f3826'], ['#3d6f8f', '#325d78', '#284c63'], ['#e8e4da', '#cfc9bc', '#b9b2a3'], ['#3c4a3f', '#2f3b32', '#252f28']][i % 4];
  return box(x + 0.12, 7.16, 0.76, 0.46, 9, 0, ...cols) + box(x + 0.3, 7.2, 0.4, 0.38, 6, 9, '#a9c0cc', '#7d97a5', '#6c8693');
}
function drawItem(it, cls = '') {
  const { x, y } = it;
  let s = '';
  switch (it.type) {
    case 'tree': s = drawTree(x, y); break;
    case 'raingarden': {
      s = poly(quad(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 0.5), '#6b5640') + poly(quad(x + 0.2, y + 0.2, x + 0.8, y + 0.8, 1), '#7d9bb0');
      for (const [a, b] of [[0.25, 0.3], [0.7, 0.28], [0.3, 0.72], [0.72, 0.7], [0.5, 0.5]]) { const [px, py] = P(x + a, y + b); s += `<circle cx="${px}" cy="${py - 4}" r="3.6" fill="#5a9a4e"/><circle cx="${px + 1}" cy="${py - 6}" r="1.6" fill="#d9b44a"/>`; }
      break;
    }
    case 'bench': s = box(x + 0.2, y + 0.38, 0.6, 0.22, 6, 3, '#b07a46', '#8d5f34', '#7a5029') + box(x + 0.22, y + 0.42, 0.06, 0.14, 3, 0, '#444', '#333', '#222') + box(x + 0.72, y + 0.42, 0.06, 0.14, 3, 0, '#444', '#333', '#222') + box(x + 0.2, y + 0.36, 0.6, 0.05, 8, 9, '#b07a46', '#8d5f34', '#7a5029'); break;
    case 'corral': {
      s = poly(quad(x + 0.06, y + 0.1, x + 0.94, y + 0.9, 0.3), '#3f8a6a');
      for (const a of [0.22, 0.44, 0.66]) { const [px, py] = P(x + a + 0.08, y + 0.5); s += `<circle cx="${px}" cy="${py - 6}" r="4.2" fill="none" stroke="#1b2a24" stroke-width="1.2"/><circle cx="${px + 8}" cy="${py - 1.5}" r="4.2" fill="none" stroke="#1b2a24" stroke-width="1.2"/><line x1="${px}" y1="${py - 6}" x2="${px + 8}" y2="${py - 1.5}" stroke="#e05a3a" stroke-width="1.6"/>`; }
      break;
    }
    case 'laneway': {
      s = box(x + 0.12, y + 0.12, 0.76, 0.76, 30, 0, '#5f8a52', '#efe8dc', '#d8cfbf');
      s += poly([P(x + 0.3, y + 0.88, 10), P(x + 0.58, y + 0.88, 10), P(x + 0.58, y + 0.88, 22), P(x + 0.3, y + 0.88, 22)], '#6f8ea0');
      s += poly([P(x + 0.88, y + 0.3, 0), P(x + 0.88, y + 0.55, 0), P(x + 0.88, y + 0.55, 17), P(x + 0.88, y + 0.3, 17)], '#9a6b3e');
      break;
    }
    case 'garden': {
      s = box(x + 0.1, y + 0.12, 0.8, 0.3, 5, 0, '#6b5640', '#9b6f45', '#86603b') + box(x + 0.1, y + 0.56, 0.8, 0.3, 5, 0, '#6b5640', '#9b6f45', '#86603b');
      for (const b of [0.27, 0.71]) for (const a of [0.22, 0.42, 0.62, 0.8]) { const [px, py] = P(x + a, y + b, 5); s += `<circle cx="${px}" cy="${py - 2}" r="2.8" fill="${a > 0.5 ? '#6cab55' : '#4f9445'}"/>`; }
      break;
    }
    case 'plaza': {
      s = poly(quad(x, y, x + 1, y + 1, 0.4), '#d9b98f');
      for (let a = 0.2; a < 1; a += 0.2) s += `<polyline points="${pts([P(x + a, y, 0.5), P(x + a, y + 1, 0.5)])}" stroke="#c7a477" stroke-width=".7" fill="none"/>`;
      s += box(x + 0.12, y + 0.14, 0.24, 0.24, 7, 0, '#5a9a4e', '#a3866a', '#8d7259') + box(x + 0.64, y + 0.62, 0.24, 0.24, 7, 0, '#5a9a4e', '#a3866a', '#8d7259');
      const [ux, uy] = P(x + 0.5, y + 0.5);
      s += `<line x1="${ux}" y1="${uy}" x2="${ux}" y2="${uy - 24}" stroke="#555" stroke-width="1.2"/><path d="M${ux - 15} ${uy - 21} Q${ux} ${uy - 34} ${ux + 15} ${uy - 21} Z" fill="#e05a3a"/>`;
      break;
    }
    case 'infill': {
      const x0 = 10.05, y0 = 2.05, w = 1.9, d = 2.9, H = 124;
      s = box(x0, y0, w, d, H, 0, '#d9d4c9', '#ece4d6', '#d3c8b5');
      for (let f = 0; f < 4; f++) {
        const z = 8 + f * 30;
        if (f === 0) { s += poly([P(x0 + 0.15, y0 + d, 4), P(x0 + w - 0.15, y0 + d, 4), P(x0 + w - 0.15, y0 + d, 24), P(x0 + 0.15, y0 + d, 24)], '#a9c7d4'); s += poly([P(x0 + 0.1, y0 + d + 0.02, 26), P(x0 + w - 0.1, y0 + d + 0.02, 26), P(x0 + w - 0.1, y0 + d + 0.25, 24), P(x0 + 0.1, y0 + d + 0.25, 24)], '#e05a3a'); continue; }
        for (let a = 0.18; a < w - 0.2; a += 0.44) s += poly([P(x0 + a, y0 + d, z), P(x0 + a + 0.26, y0 + d, z), P(x0 + a + 0.26, y0 + d, z + 16), P(x0 + a, y0 + d, z + 16)], '#7c98a8');
        for (let b = 0.2; b < d - 0.2; b += 0.46) s += poly([P(x0 + w, y0 + b, z), P(x0 + w, y0 + b + 0.26, z), P(x0 + w, y0 + b + 0.26, z + 16), P(x0 + w, y0 + b, z + 16)], '#6d8897');
      }
      s += poly(quad(x0 + 0.2, y0 + 0.3, x0 + 1.1, y0 + 1.4, H + 0.5), '#8fb37a');
      break;
    }
  }
  return `<g class="obj item ${cls}" data-id="${it.id || ''}" data-x="${x}" data-y="${y}">${s}</g>`;
}
function depth(it) {
  if (it.type === 'infill') return 10 + 4.9 + 1.95;
  return it.x + it.y + 0.5;
}

function renderScene() {
  const items = replay != null ? JSON.parse(state.history[replay] || '[]') : state.items;
  const placed = live(items);
  let s = ground();
  // shadows
  s += `<g class="shadows" pointer-events="none">${shadowPolys(items, hour).map((p) => clipRect(p, 0, 0, COLS, ROWS)).filter((p) => p.length > 2).map((p) => poly(p.map(([a, b]) => P(a, b, 0.2)), 'rgba(28,38,48,.2)')).join('')}`;
  const sv = sun(hour);
  for (const [x, y] of BASE_TREES.concat(placed.filter((i) => i.type === 'tree').map((i) => [i.x, i.y]))) {
    const L = 1.2 * sv.k, [ex, ey] = P(x + 0.5 + sv.dx * L * 0.7, y + 0.5 + sv.dy * L * 0.7);
    s += `<ellipse cx="${ex}" cy="${ey}" rx="13" ry="7" fill="rgba(28,38,48,.16)"/>`;
  }
  s += '</g>';
  // withdrawn items remain as faint outlines: a visible record that something was proposed and taken back
  for (const it of items.filter((i) => i.status === 'removed')) {
    const c = cellsOf(it);
    const xs = c.map((q) => q[0]), ys = c.map((q) => q[1]);
    s += poly(quad(Math.min(...xs) + 0.12, Math.min(...ys) + 0.12, Math.max(...xs) + 0.88, Math.max(...ys) + 0.88, 0.6), 'none', 'class="withdrawn" pointer-events="none"');
  }
  const objs = [];
  HOUSES.forEach((h, l) => objs.push([l * 2 + 1 + 4, drawHouse(l, h)]));
  CARS.forEach((x, i) => { if (!placed.some((it) => it.type === 'corral' && it.x === x)) objs.push([x + 7.5, `<g class="obj" data-x="${x}" data-y="7">${drawCar(x, i)}</g>`]); });
  BASE_TREES.forEach(([x, y]) => objs.push([x + y + 0.5, `<g class="obj" data-x="${x}" data-y="${y}" data-base="tree">${drawTree(x, y, 0.95)}</g>`]));
  placed.forEach((it) => objs.push([depth(it), drawItem(it, `${it.id === lastNew ? 'new' : ''} ${it.id === selected ? 'sel' : ''} lvl-${it.verdict?.level || 'ok'}`)]));
  if (replay == null) state.drafts.forEach((d) => objs.push([depth(d), drawItem({ ...d, id: 'draft:' + d.key }, 'ghost')]));
  objs.sort((a, b) => a[0] - b[0]);
  s += objs.map((o) => o[1]).join('');
  // compass: north points toward the street
  { const [ax, ay] = P(13.2, 1.2), [bx, by] = P(13.2, 2.6); s += `<g class="compass" pointer-events="none"><line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="#1F2B27" stroke-width="1.6" marker-end="url(#arrow)"/><text x="${bx - 12}" y="${by + 12}" font-size="11" font-weight="700" fill="#1F2B27">N</text></g>`; }
  // a cyclist riding the lane, for life
  if (!reduceMotion) s += `<g pointer-events="none"><circle r="3.4" fill="#e05a3a"><animateMotion dur="14s" repeatCount="indefinite" path="M${pts([P(-0.3, 0.5, 4)])} L${pts([P(12.3, 0.5, 4)])}"/></circle></g>`;
  // hover and cursor outlines
  const outline = (x, y, cls) => poly(quad(x + 0.04, y + 0.04, x + 0.96, y + 0.96, 0.4), 'none', `class="${cls}" pointer-events="none"`);
  if (hoverCell) s += outline(hoverCell[0], hoverCell[1], 'hover ' + (tool ? 'tool-' + hoverLevel() : ''));
  if (kbd && document.activeElement === $('#scene')) s += outline(cursor[0], cursor[1], 'cursor');
  $('#world').innerHTML = s;
  lastNew = null;
}
function hoverLevel() {
  if (!hoverCell || !tool) return '';
  const v = check(tool, hoverCell[0], hoverCell[1], state.items);
  return state.initiative === 'off' && v.level !== 'invalid' ? 'ok' : v.level;
}

/* ---------------------------------------------------------------- panels */
function verdictChip(v) {
  if (!v || v.level === 'invalid') return '';
  const L = LEVEL[v.level];
  return `<span class="chip ${L.cls}">${L.word}${v.rule ? ' · ' + v.rule : ''}</span>`;
}
function ruleCard(id) {
  if (!id) return '<blockquote class="rule nc"><b>No rule</b>The sample bylaw does not cover this.</blockquote>';
  return `<blockquote class="rule"><b>${id} · ${RULES[id].title}</b>${RULES[id].text}</blockquote>`;
}
function agentsPanel() {
  const el = $('#panel-agents');
  if (state.initiative === 'off') {
    el.innerHTML = '<p class="quiet">The agents are off. People work without AI advice, and placements are not checked against the sample bylaw.</p>';
    return;
  }
  const m = metrics(state.items, hour), b = metrics([], hour);
  const lastPlace = [...state.events].reverse().find((e) => e.kind === 'place');
  let h = '';
  h += `<article class="msg"><header><span class="av av-rule" aria-hidden="true">B</span><b>Bylaw agent</b><span class="tag">reads rule cards</span></header>`;
  if (lastPlace) {
    const it = state.items.find((i) => i.id === lastPlace.ref);
    if (it) h += `<p>${esc(TOOLS[it.type].label)} by ${esc(seatName(it.by))}: ${verdictChip(it.verdict)} ${esc(it.verdict.note)}</p>${ruleCard(it.verdict.rule)}`;
  } else h += '<p>Choose an item and point at the block. I will say whether the sample bylaw allows it, which rule I used, or that it is not covered.</p>';
  h += '</article>';
  h += `<article class="msg"><header><span class="av av-climate" aria-hidden="true">C</span><b>Climate agent</b><span class="tag">computes proxies</span></header><p>${esc(climateLine(m, b))}</p>
    <details><summary>How I calculate this</summary><ul class="formulas"><li>Canopy = trees × 1.5 ÷ 52 open cells</li><li>Permeable ground = open cells not paved, built on or gravel ÷ 52</li><li>Shade = yard and boulevard cells inside a building's shadow at the chosen hour, using a simple sun path; north faces the street</li><li>Homes = 5 houses + laneway homes + 14 if the corner building is proposed</li></ul><p class="quiet">These are illustrative proxies, not a simulation.</p></details></article>`;
  if (state.initiative === 'explain') h += '<p class="quiet">The facilitator agent is set to Explain, so it will not make suggestions.</p>';
  else {
    const sg = state.initiative === 'draft' ? state.drafts : suggestions();
    h += `<article class="msg"><header><span class="av av-fac" aria-hidden="true">F</span><b>Facilitator agent</b><span class="tag">${state.initiative === 'draft' ? 'drafts on the block' : 'suggests'}</span></header>`;
    if (!sg.length) h += '<p>No suggestions right now.</p>';
    sg.forEach((g) => {
      h += `<div class="sugg"><p><b>${esc(TOOLS[g.type].label)}</b> at ${CELL_NAME[cellType(g.x, g.y)].toLowerCase()}. <span class="why">${esc(g.why)}</span></p><div class="row">` +
        `<button type="button" class="btn sm" data-show="${g.x},${g.y}">Show me</button>` +
        `<button type="button" class="btn sm solid" data-accept="${esc(g.key)}">${state.initiative === 'draft' ? 'Accept draft' : 'Place it'}</button>` +
        `<button type="button" class="btn sm" data-dismiss="${esc(g.key)}">Dismiss</button></div></div>`;
    });
    h += '</article>';
  }
  const disputed = live(state.items).filter((i) => i.concern.length && i.support.length);
  if (disputed.length) h += `<p class="note">Open disagreement on ${disputed.map((i) => esc(TOOLS[i.type].label.toLowerCase())).join(', ')}. The agents do not resolve disagreements; the group does.</p>`;
  el.innerHTML = h;
}
function itemPanel() {
  const el = $('#panel-item');
  const it = state.items.find((i) => i.id === selected);
  if (!it) {
    el.innerHTML = '<p class="quiet">Tap anything on the block to see who proposed it, what the rules say and what people think.</p>';
    return;
  }
  const ppl = (ids) => ids.length ? ids.map((id) => `<span class="who" style="--c:${seatColor(id)}">${esc(seatName(id))}</span>`).join(' ') : '<span class="quiet">nobody yet</span>';
  const mine = it.by === me;
  el.innerHTML = `<h3>${esc(TOOLS[it.type].label)} ${it.status === 'removed' ? '<span class="chip nc">Withdrawn</span>' : ''}</h3>
    <p class="meta">Proposed by <span class="who" style="--c:${seatColor(it.by)}">${esc(seatName(it.by))}</span>${it.acceptedBy ? ` · accepted by ${esc(seatName(it.acceptedBy))}` : ''} · ${CELL_NAME[cellType(it.x, it.y)]}</p>
    ${state.initiative === 'off' ? '' : `<p>${verdictChip(it.verdict)} ${esc(it.verdict.note)}</p>${ruleCard(it.verdict.rule)}`}
    <dl class="views"><dt>Support</dt><dd>${ppl(it.support)}</dd><dt>Concern</dt><dd>${ppl(it.concern)}</dd></dl>
    ${it.status === 'placed' ? `<div class="row">
      <button type="button" class="btn sm ${it.support.includes(me) ? 'solid' : ''}" data-act="support" aria-pressed="${it.support.includes(me)}">Support</button>
      <button type="button" class="btn sm ${it.concern.includes(me) ? 'solid warn' : ''}" data-act="concern" aria-pressed="${it.concern.includes(me)}">Concern</button>
      ${mine ? '<button type="button" class="btn sm" data-act="withdraw">Withdraw</button>' : ''}
    </div>` : ''}
    <ul class="comments">${it.comments.map((c) => `<li><span class="who" style="--c:${seatColor(c.by)}">${esc(seatName(c.by))}</span> ${esc(c.text)}</li>`).join('')}</ul>
    ${it.status === 'placed' ? `<form class="comment-form" autocomplete="off"><label for="c-text" class="sr-only">Add a comment</label><input id="c-text" maxlength="240" placeholder="Add a comment" required><button class="btn sm solid">Post</button></form>` : ''}`;
}
function peoplePanel() {
  const el = $('#panel-people');
  el.innerHTML = `<ul class="seats">${state.seats.map((s) => `<li><label><input type="radio" name="seat" value="${s.id}" ${s.id === me ? 'checked' : ''}><span class="dot" style="--c:${s.color}"></span><b>${esc(s.name)}</b><span class="quiet">${esc(s.role)}</span></label><span class="count">${live(state.items).filter((i) => i.by === s.id).length} proposals</span></li>`).join('') || '<li class="quiet">No one has taken a seat yet.</li>'}</ul>
    <form id="seat-form" class="seat-form" autocomplete="off"><div><label for="seat-name">Name or pseudonym</label><input id="seat-name" maxlength="24" required placeholder="e.g. Amira"></div>
    <div><label for="seat-role">Role at the table</label><select id="seat-role">${ROLES.map((r) => `<option>${r}</option>`).join('')}</select></div><button class="btn solid">Take a seat</button></form>
    <p><button type="button" class="btn sm" id="open-seat">Open another seat in a new window</button></p>
    <p class="quiet">Windows in this browser stay in sync live. Each window holds one seat.</p>`;
}
function ledgerPanel() {
  const el = $('#panel-ledger');
  const n = state.history.length;
  const rows = state.events.map((e, i) => ({ e, i })).reverse();
  el.innerHTML = `<div class="replay"><label for="replay">Replay</label><input type="range" id="replay" min="0" max="${n}" value="${replay == null ? n : replay + 1}" ${n ? '' : 'disabled'}><span id="replay-out">${replay == null ? 'Live' : `Step ${replay + 1} of ${n}`}</span></div>
    <ol class="ledger">${rows.map(({ e, i }) => `<li class="${replay != null && i === replay ? 'cur' : ''}"><time>${new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><span class="who" style="--c:${seatColor(e.seat)}">${esc(seatName(e.seat))}</span> ${esc(e.text)}${e.src ? ` <span class="src">${esc(e.src)}</span>` : ''}</li>`).join('') || '<li class="quiet">Every proposal, view, comment, agent suggestion and withdrawal will be listed here.</li>'}</ol>
    <div class="row"><button type="button" class="btn sm" id="export">Export session (JSON)</button><label class="btn sm file">Import<input type="file" id="import" accept="application/json" class="sr-only"></label></div>`;
}
function metricsBar() {
  const m = metrics(replay != null ? JSON.parse(state.history[replay] || '[]') : state.items, hour), b = metrics([], hour);
  const row = [['homes', 'Homes', ''], ['canopy', 'Tree canopy', '%'], ['permeable', 'Permeable ground', '%'], ['parking', 'Curb parking', ''], ['shade', `Yard cells in shade at ${hour}:00`, ''], ['places', 'Places to gather', '']];
  $('#metrics').innerHTML = row.map(([k, label, u]) => {
    const d = m[k] - b[k];
    return `<div class="metric" data-k="${k}"><span class="mv">${m[k]}${u}</span><span class="ml">${label}</span><span class="md ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d ? (d > 0 ? '+' : '') + d + u : 'no change'}</span></div>`;
  }).join('');
}
function toolbar() {
  $$('.tool').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  });
  $('#tool-hint').textContent = tool ? `${TOOLS[tool].label}: tap a spot on the block. ${state.initiative === 'off' ? '' : 'The outline turns green, amber or red to show what the rules say.'}` : 'Choose an item, then tap the block. Or tap anything on the block to look at it.';
  $$('#initiative button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === state.initiative)));
  const s = seat(me);
  $('#me').innerHTML = s ? `<span class="dot" style="--c:${s.color}"></span>${esc(s.name)} <span class="quiet">· ${esc(s.role)}</span>` : '<span class="quiet">No seat yet</span>';
  $('#replay-banner').hidden = replay == null;
  const rearSel = state.items.find((i) => i.id === selected && i.y <= 2 && i.x < 10);
  $('.stage').classList.toggle('see-through', ['laneway', 'garden'].includes(tool) || !!rearSel || (state.initiative === 'draft' && state.drafts.some((d) => d.y <= 2 && d.x < 10)));
}
function render() {
  syncDrafts();
  renderScene(); toolbar(); metricsBar(); agentsPanel(); itemPanel(); peoplePanel(); ledgerPanel();
}

/* ---------------------------------------------------------------- actions */
const live$ = $('#live');
const say = (t) => { live$.textContent = ''; requestAnimationFrame(() => { live$.textContent = t; }); };
function toast(t, kind = '') {
  const el = $('#toast');
  el.textContent = t; el.className = 'toast show ' + kind;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.className = 'toast'; }, 3400);
  say(t);
}
function needSeat() {
  if (seat(me)) return false;
  showTab('people'); $('#seat-name')?.focus();
  toast('Take a seat first, so your proposals are credited to you.');
  return true;
}
function place(type, x, y, fromAgent) {
  if (needSeat()) return;
  const v = check(type, x, y, state.items);
  if (v.level === 'invalid') { toast(v.note, 'warn'); return; }
  const it = { id: uid(), type, x: type === 'infill' ? 10 : x, y: type === 'infill' ? 2 : y, by: fromAgent ? 'agent' : me, acceptedBy: fromAgent ? me : null, status: 'placed', verdict: v, support: fromAgent ? [me] : [], concern: [], comments: [], t: Date.now() };
  state.items.push(it);
  selected = it.id; lastNew = it.id;
  const verdictTxt = state.initiative === 'off' ? '' : ` (${LEVEL[v.level].word.toLowerCase()})`;
  commit({ kind: 'place', ref: it.id, text: fromAgent ? `accepted the facilitator agent's ${TOOLS[type].label.toLowerCase()}${verdictTxt}` : `proposed a ${TOOLS[type].label.toLowerCase()}${verdictTxt}`, src: state.initiative === 'off' ? '' : v.rule || 'not covered' });
  toast(`${TOOLS[type].label} proposed.${state.initiative === 'off' ? '' : ' ' + LEVEL[v.level].word + (v.rule ? ' under ' + v.rule : '') + '.'}`, v.level);
}
function handleCell(x, y) {
  if (replay != null) { toast('You are watching a replay. Return to live to make changes.'); return; }
  if (tool) { place(tool, x, y); return; }
  const it = itemAt(x, y, state.items) || state.items.find((i) => i.status === 'removed' && i.x === x && i.y === y);
  if (it) { selected = it.id; showTab('item'); render(); return; }
  const t = cellType(x, y);
  selected = null;
  const fits = Object.keys(TOOLS).map((k) => [k, check(k, x, y, state.items)]).filter(([, v]) => v.level !== 'invalid');
  $('#panel-item').innerHTML = `<h3>${CELL_NAME[t]}</h3><p class="meta">${t === 'house' ? 'An existing house. Houses are not changed in this prototype.' : t === 'corner' ? 'A gravel parking lot today.' : 'Open ground.'}${t === 'boulevard' && UTIL.has(x) ? ' A utility line runs under this cell.' : ''}</p>` +
    (fits.length ? `<p>What could go here:</p><ul class="fits">${fits.map(([k, v]) => `<li><button type="button" class="btn sm" data-pick="${k}">${TOOLS[k].label}</button> ${state.initiative === 'off' ? '' : verdictChip(v)}</li>`).join('')}</ul>` : '<p class="quiet">Nothing from the toolbox fits here.</p>');
  showTab('item');
  renderScene();
}
function showTab(id) {
  $$('.ptab').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  $$('.ppanel').forEach((p) => { p.hidden = p.id !== 'panel-' + id; });
}

/* ---------------------------------------------------------------- events */
const scene = $('#scene');
scene.addEventListener('click', (e) => {
  const g = e.target.closest('[data-x]');
  if (!g) return;
  if (g.classList.contains('ghost')) { showTab('agents'); return; }
  handleCell(+g.dataset.x, +g.dataset.y);
});
scene.addEventListener('pointermove', (e) => {
  const g = e.target.closest('[data-x]');
  const tip = $('#tip');
  if (!g || e.pointerType === 'touch') { tip.classList.remove('show'); if (hoverCell) { hoverCell = null; renderScene(); } return; }
  const x = +g.dataset.x, y = +g.dataset.y;
  if (!hoverCell || hoverCell[0] !== x || hoverCell[1] !== y) { hoverCell = [x, y]; renderScene(); }
  let text;
  if (tool) { const v = check(tool, x, y, state.items); text = v.level === 'invalid' ? "Can't go here" : state.initiative === 'off' ? TOOLS[tool].label : `${TOOLS[tool].label}: ${LEVEL[v.level].word}${v.rule ? ' · ' + v.rule : ''}`; }
  else { const it = itemAt(x, y, state.items); text = it ? `${TOOLS[it.type].label} · ${seatName(it.by)}` : g.dataset.base ? 'Existing tree' : CELL_NAME[cellType(x, y)]; }
  const r = $('.stage').getBoundingClientRect();
  tip.textContent = text; tip.style.left = `${e.clientX - r.left}px`; tip.style.top = `${e.clientY - r.top}px`; tip.classList.add('show');
});
scene.addEventListener('pointerleave', () => { $('#tip').classList.remove('show'); hoverCell = null; renderScene(); });
// Redraw for the keyboard cursor only on keyboard focus: redrawing during a mouse click would replace the
// element between pointerdown and pointerup, and the browser would then drop the click.
let pointerDown = false, kbd = false;
scene.addEventListener('pointerdown', () => { pointerDown = true; });
document.addEventListener('pointerup', () => { setTimeout(() => { pointerDown = false; }, 0); });
scene.addEventListener('focus', () => { if (pointerDown) return; kbd = true; renderScene(); say(`Block map. Arrow keys move, Enter acts. ${CELL_NAME[cellType(...cursor)]}.`); });
scene.addEventListener('blur', () => { if (kbd) { kbd = false; renderScene(); } });
scene.addEventListener('keydown', (e) => {
  const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (mv) {
    e.preventDefault(); kbd = true;
    cursor = [Math.max(0, Math.min(COLS - 1, cursor[0] + mv[0])), Math.max(0, Math.min(ROWS - 1, cursor[1] + mv[1]))];
    const it = itemAt(cursor[0], cursor[1], state.items);
    say(`${CELL_NAME[cellType(...cursor)]}, column ${cursor[0] + 1}, row ${cursor[1] + 1}${it ? '. ' + TOOLS[it.type].label + ' by ' + seatName(it.by) : ''}${tool ? '. ' + (check(tool, ...cursor, state.items).level === 'invalid' ? "can't place here" : 'Enter to place ' + TOOLS[tool].label) : ''}`);
    renderScene();
  } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleCell(...cursor); }
  else if (e.key === 'Escape') { tool = null; render(); say('Tool cleared'); }
});
$('#tools').addEventListener('click', (e) => {
  const b = e.target.closest('.tool');
  if (!b) return;
  tool = tool === b.dataset.tool ? null : b.dataset.tool;
  render();
  if (tool && matchMedia('(max-width: 900px)').matches) $('.stage').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
});
$('#initiative').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-level]');
  if (!b || b.dataset.level === state.initiative) return;
  state.initiative = b.dataset.level;
  commit({ kind: 'setting', text: `set agent initiative to ${b.textContent.trim()}` });
});
$('#hour').addEventListener('input', (e) => { hour = +e.target.value; $('#hour-out').textContent = `${hour}:00`; renderScene(); metricsBar(); agentsPanel(); });
$('.ptabs').addEventListener('click', (e) => { const b = e.target.closest('.ptab'); if (b) showTab(b.dataset.tab); });
$('.ptabs').addEventListener('keydown', (e) => {
  const tabs = $$('.ptab'), i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
  if (j < 0) return;
  e.preventDefault(); showTab(tabs[j].dataset.tab); tabs[j].focus();
});
$('.panel').addEventListener('click', (e) => {
  const t = e.target.closest('button, input[type=radio]');
  if (!t) return;
  if (t.dataset.show) { const [x, y] = t.dataset.show.split(',').map(Number); hoverCell = [x, y]; cursor = [x, y]; renderScene(); $('.stage').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' }); setTimeout(() => { hoverCell = null; renderScene(); }, 2200); }
  if (t.dataset.accept) {
    const g = (state.initiative === 'draft' ? state.drafts : suggestions()).find((s) => s.key === t.dataset.accept);
    if (g) place(g.type, g.x, g.y, state.initiative === 'draft');
  }
  if (t.dataset.dismiss) { if (needSeat()) return; state.dismissed.push(t.dataset.dismiss); commit({ kind: 'dismiss', text: `dismissed the facilitator agent's suggestion (${t.dataset.dismiss.split('@')[0]})` }); }
  if (t.dataset.pick) { tool = t.dataset.pick; render(); toast(`${TOOLS[tool].label} selected. Tap the spot again to place it.`); }
  if (t.dataset.act) {
    if (needSeat()) return;
    const it = state.items.find((i) => i.id === selected);
    if (!it) return;
    const L = TOOLS[it.type].label.toLowerCase();
    if (t.dataset.act === 'withdraw') { it.status = 'removed'; commit({ kind: 'withdraw', ref: it.id, text: `withdrew their ${L}` }); }
    else {
      const list = it[t.dataset.act], other = it[t.dataset.act === 'support' ? 'concern' : 'support'];
      const had = list.includes(me);
      if (had) list.splice(list.indexOf(me), 1); else { list.push(me); if (other.includes(me)) other.splice(other.indexOf(me), 1); }
      commit({ kind: t.dataset.act, ref: it.id, text: `${had ? 'took back their ' + t.dataset.act + ' for' : t.dataset.act === 'support' ? 'supports' : 'raised a concern about'} the ${L}` });
    }
  }
  if (t.name === 'seat') { me = t.value; sessionStorage.setItem(KEY + ':seat', me); render(); toast(`You are now ${seatName(me)}.`); }
  if (t.id === 'open-seat') window.open(location.pathname + '?seat=new#table', '_blank', 'noopener');
  if (t.id === 'export') {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), note: 'Open Block session. Fictional block, sample bylaw, illustrative proxies.', ...state }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'open-block-session.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
});
$('.panel').addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'seat-form') {
    const name = $('#seat-name').value.trim();
    if (!name) return;
    const s = { id: uid(), name, role: $('#seat-role').value, color: SEAT_COLORS[state.seats.length % SEAT_COLORS.length] };
    state.seats.push(s); me = s.id; sessionStorage.setItem(KEY + ':seat', me);
    commit({ kind: 'seat', text: `took a seat as ${s.role.toLowerCase()}` });
    toast(`Welcome, ${name}. Choose an item and tap the block.`);
  } else if (e.target.classList.contains('comment-form')) {
    if (needSeat()) return;
    const it = state.items.find((i) => i.id === selected), text = $('#c-text').value.trim();
    if (!it || !text) return;
    it.comments.push({ by: me, text, t: Date.now() });
    commit({ kind: 'comment', ref: it.id, text: `commented on the ${TOOLS[it.type].label.toLowerCase()}: "${text.slice(0, 60)}${text.length > 60 ? '…' : ''}"` });
  }
});
$('.panel').addEventListener('input', (e) => {
  if (e.target.id !== 'replay') return;
  const v = +e.target.value, n = state.history.length;
  replay = v >= n ? null : Math.max(0, v - 1);
  renderScene(); metricsBar(); toolbar();
  $('#replay-out').textContent = replay == null ? 'Live' : `Step ${replay + 1} of ${n}`;
  $$('.ledger li').forEach((li, k) => li.classList.toggle('cur', replay != null && n - 1 - k === replay));
});
$('.panel').addEventListener('change', (e) => {
  if (e.target.id !== 'import' || !e.target.files[0]) return;
  e.target.files[0].text().then((t) => {
    const d = JSON.parse(t);
    if (!Array.isArray(d.items) || !Array.isArray(d.seats)) throw new Error('not a session');
    state = { ...blank(), ...d }; replay = null; selected = null; commit();
    toast('Session imported.');
  }).catch(() => toast('That file is not an Open Block session.', 'warn'));
});
$('#replay-banner button').addEventListener('click', () => { replay = null; render(); });
$('#reset').addEventListener('click', () => {
  if (!confirm('Clear the block, the seats and the ledger in every open window?')) return;
  state = blank(); me = null; sessionStorage.removeItem(KEY + ':seat'); selected = null; replay = null; tool = null; commit();
});
$('#example').addEventListener('click', () => { loadExample(); toast('Example session loaded: three seats and a disagreement about the corner.'); });

function loadExample() {
  state = blank();
  const add = (name, role) => { const s = { id: uid(), name, role, color: SEAT_COLORS[state.seats.length] }; state.seats.push(s); return s.id; };
  const a = add('Amira', 'Renter'), d = add('Dev', 'Homeowner'), l = add('Lucía', 'Business owner');
  const t0 = Date.now() - 1000 * 60 * 18;
  let k = 0;
  const ev = (seatId, e) => { state.events.push({ t: t0 + (k++) * 70000, seat: seatId, ...e }); state.history.push(JSON.stringify(state.items)); };
  [a, d, l].forEach((s) => ev(s, { kind: 'seat', text: `took a seat as ${seat(s).role.toLowerCase()}` }));
  const put = (by, type, x, y) => { const v = check(type, x, y, state.items); const it = { id: uid(), type, x, y, by, acceptedBy: null, status: 'placed', verdict: v, support: [], concern: [], comments: [], t: t0 }; state.items.push(it); ev(by, { kind: 'place', ref: it.id, text: `proposed a ${TOOLS[type].label.toLowerCase()} (${LEVEL[v.level].word.toLowerCase()})`, src: v.rule || 'not covered' }); return it; };
  put(a, 'tree', 1, 6);
  const inf = put(a, 'infill', 10, 3);
  inf.concern.push(d); ev(d, { kind: 'concern', ref: inf.id, text: 'raised a concern about the 4-storey homes' });
  inf.comments.push({ by: d, text: 'Move the sun to the afternoon: it shades the front yards next door.', t: t0 }); ev(d, { kind: 'comment', ref: inf.id, text: 'commented on the 4-storey homes: "Move the sun to the afternoon: it shades the front yards next door."' });
  inf.support.push(l); ev(l, { kind: 'support', ref: inf.id, text: 'supports the 4-storey homes' });
  inf.comments.push({ by: l, text: 'A café on the ground floor would bring people past my shop.', t: t0 }); ev(l, { kind: 'comment', ref: inf.id, text: 'commented on the 4-storey homes: "A café on the ground floor would bring people past my shop."' });
  put(l, 'corral', 4, 7);
  put(d, 'laneway', 7, 1);
  const pz = put(l, 'plaza', 11, 7);
  pz.concern.push(d); ev(d, { kind: 'concern', ref: pz.id, text: 'raised a concern about the street plaza' });
  me = a; sessionStorage.setItem(KEY + ':seat', me); selected = inf.id; replay = null;
  commit();
  showTab('item');
}

// Boot
if (new URLSearchParams(location.search).has('seat')) { me = null; sessionStorage.removeItem(KEY + ':seat'); history.replaceState(null, '', location.pathname + location.hash); }
if (me && !seat(me)) me = null;
$('#hour-out').textContent = `${hour}:00`;
showTab(seat(me) ? 'agents' : 'people');
render();
