// End-to-end checks for Open Block. Serves the folder, drives Chromium through playwright-core.
// Usage: CHROMIUM_PATH=/path/to/chrome node tests/e2e.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const problems = [];
let passed = 0;
const ok = (cond, label) => { if (cond) { passed++; console.log('  ✓', label); } else { problems.push(label); console.log('  ✗', label); } };

server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const external = [];
  const ctxFor = async (opts) => {
    const ctx = await browser.newContext(opts);
    ctx.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
    return ctx;
  };
  const watch = (p) => { p.on('pageerror', (e) => ok(false, 'page error: ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') ok(false, 'console error: ' + m.text()); }); return p; };
  const ev = (p, fn, arg) => p.evaluate(fn, arg);
  // Find a visible point on the tile (one not covered by an object in front), as a person would.
  const visiblePoint = (p, x, y) => p.evaluate(([x, y]) => {
    const cell = document.querySelector(`#scene .cell[data-x="${x}"][data-y="${y}"]`);
    const r = cell.getBoundingClientRect();
    for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      const px = r.left + r.width * fx, py = r.top + r.height * fy;
      const g = document.elementFromPoint(px, py)?.closest('[data-x]');
      if (g && +g.dataset.x === x && +g.dataset.y === y) return [px, py];
    }
    return [r.left + r.width / 2, r.top + r.height / 2];
  }, [x, y]);
  const cellClick = async (p, x, y) => { await p.locator("#scene").scrollIntoViewIfNeeded(); const [px, py] = await visiblePoint(p, x, y); await p.mouse.click(px, py); await p.waitForTimeout(80); };
  const items = (p) => ev(p, () => JSON.parse(localStorage.getItem('open-block-v1')).items);

  // ---------------------------------------------------------- desktop flow
  console.log('Desktop flow');
  const ctx = await ctxFor({ viewport: { width: 1440, height: 900 } });
  const p = watch(await ctx.newPage());
  await p.goto(base, { waitUntil: 'networkidle' });
  ok(await p.locator('h1').innerText() === 'Open Block', 'title renders');
  ok(await p.locator('.by').innerText().then((t) => t.includes('Roman Jahandideh')), 'author name visible in hero');
  ok(await ev(p, () => document.querySelectorAll('#scene .cell').length) === 96, 'block has 96 cells');

  // seat required before proposing
  await p.click('.tool[data-tool="tree"]');
  await cellClick(p, 1, 6);
  ok((await items(p).catch(() => [])).length === 0 && await ev(p, () => !document.querySelector('#panel-people').hidden), 'placing without a seat asks for a seat');
  await p.fill('#seat-name', 'Tester');
  await p.selectOption('#seat-role', 'Renter');
  await p.click('#seat-form button');
  ok(await p.locator('#me').innerText().then((t) => t.includes('Tester')), 'seat taken and shown');

  // placements and verdicts
  await p.click('.tool[data-tool="tree"]'); // tool was cleared? ensure selected
  if (await ev(p, () => document.querySelector('.tool[data-tool="tree"]').getAttribute('aria-pressed')) !== 'true') await p.click('.tool[data-tool="tree"]');
  await cellClick(p, 1, 6);
  let its = await items(p);
  ok(its.length === 1 && its[0].type === 'tree' && its[0].verdict.level === 'ok' && its[0].verdict.rule === 'R1', 'tree on boulevard is allowed under R1');
  await cellClick(p, 3, 6);
  its = await items(p);
  ok(its.length === 2 && its[1].verdict.level === 'no', 'tree over a utility line is flagged against R1 but still placed');
  await cellClick(p, 5, 3);
  ok((await items(p)).length === 2, 'tree on a house is refused as invalid');
  await p.click('.tool[data-tool="plaza"]');
  await cellClick(p, 11, 7);
  its = await items(p);
  ok(its.at(-1).type === 'plaza' && its.at(-1).verdict.level === 'nc', 'street plaza is "not covered"');
  await p.click('.ptab[data-tab="agents"]');
  ok(await p.locator('#panel-agents').innerText().then((t) => /not covered/i.test(t) && /will not guess/.test(t)), 'bylaw agent explains the gap instead of guessing');
  await p.click('.tool[data-tool="infill"]');
  await cellClick(p, 10, 3);
  its = await items(p);
  ok(its.at(-1).type === 'infill' && its.at(-1).verdict.level === 'ask' && its.at(-1).verdict.rule === 'R3', '4-storey homes need approval under R3');
  const homes = await p.locator('.metric[data-k="homes"] .mv').innerText();
  ok(homes === '19', 'homes indicator updates (5 + 14)');

  // sun moves shade
  const shadeAt = async (h) => { await p.$eval('#hour', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, h); return +(await p.locator('.metric[data-k="shade"] .mv').innerText()); };
  const s9 = await shadeAt(9), s16 = await shadeAt(16);
  ok(s9 !== s16, `shade changes with the sun (${s9} at 9:00, ${s16} at 16:00)`);
  await p.locator('#table').screenshot({ path: path.join(SHOTS, 'desktop-table.png') });

  // support / concern / comment / withdraw
  await p.click('.tool[data-tool="infill"]'); // deselect tool
  await cellClick(p, 1, 6);
  ok(await ev(p, () => !document.querySelector('#panel-item').hidden && document.querySelector('#panel-item h3').textContent.includes('Tree')), 'tapping an item opens its details');
  await p.click('#panel-item [data-act="support"]');
  ok((await items(p))[0].support.length === 1, 'support recorded');
  await p.click('#panel-item [data-act="concern"]');
  its = await items(p);
  ok(its[0].concern.length === 1 && its[0].support.length === 0, 'concern replaces support for the same person');
  await p.fill('#c-text', 'Needs watering in summer.');
  await p.click('.comment-form button');
  ok((await items(p))[0].comments.length === 1, 'comment posted');
  await p.click('#panel-item [data-act="withdraw"]');
  ok((await items(p))[0].status === 'removed' && await ev(p, () => document.querySelectorAll('#scene .withdrawn').length === 1), 'withdrawn item leaves a visible outline');

  // initiative levels
  for (const lvl of ['off', 'explain', 'suggest', 'draft']) {
    await p.click(`#initiative [data-level="${lvl}"]`);
    await p.click('.ptab[data-tab="agents"]');
    const t = await p.locator('#panel-agents').innerText();
    const drafts = await ev(p, () => document.querySelectorAll('#scene .ghost').length);
    if (lvl === 'off') ok(/agents are off/i.test(t) && drafts === 0, 'Off: no agent output');
    if (lvl === 'explain') ok(/Bylaw agent/.test(t) && /set to Explain/.test(t) && drafts === 0, 'Explain: verdicts and proxies, no suggestions');
    if (lvl === 'suggest') ok(/Facilitator agent/.test(t) && await p.locator('[data-accept]').count() > 0 && drafts === 0, 'Suggest: suggestions in the panel only');
    if (lvl === 'draft') ok(drafts > 0 && await p.locator('[data-accept]').first().innerText() === 'Accept draft', 'Draft: ghost proposals on the block');
  }
  const before = (await items(p)).length;
  await p.locator('[data-accept]').first().click();
  its = await items(p);
  ok(its.length === before + 1 && its.at(-1).by === 'agent' && its.at(-1).acceptedBy, 'accepting a draft credits the agent and records who accepted');
  const nDraft = await ev(p, () => document.querySelectorAll('[data-dismiss]').length);
  if (nDraft) { await p.locator('[data-dismiss]').first().click(); ok(await ev(p, () => JSON.parse(localStorage.getItem('open-block-v1')).dismissed.length) === 1, 'dismissing a suggestion is logged'); }

  // ledger and replay
  await p.click('.ptab[data-tab="ledger"]');
  const nEvents = await p.locator('.ledger li').count();
  ok(nEvents >= 10, `ledger lists every action (${nEvents})`);
  await p.$eval('#replay', (e) => { e.value = 2; e.dispatchEvent(new Event('input', { bubbles: true })); });
  ok(await ev(p, () => !document.querySelector('#replay-banner').hidden), 'replay shows an earlier state');
  await p.click('#replay-banner button');
  ok(await ev(p, () => document.querySelector('#replay-banner').hidden), 'back to live');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
  const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok(Array.isArray(json.items) && Array.isArray(json.events) && /Fictional block/.test(json.note), 'export writes a labelled JSON session');

  // keyboard
  await p.click('.tool[data-tool="bench"]');
  await p.focus('#scene');
  await p.evaluate(() => { /* cursor starts at 5,5 */ });
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Enter');
  its = await items(p);
  ok(its.at(-1).type === 'bench' && its.at(-1).x === 4 && its.at(-1).y === 6, 'keyboard: arrows and Enter place a bench');
  await p.keyboard.press('Escape');
  ok(await ev(p, () => !document.querySelector('.tool[aria-pressed="true"]')), 'keyboard: Escape clears the tool');

  // live sync across two windows
  const p2 = watch(await ctx.newPage());
  await p2.goto(base + '?seat=new#table', { waitUntil: 'networkidle' });
  await p2.fill('#seat-name', 'Second');
  await p2.click('#seat-form button');
  await p.waitForTimeout(300);
  ok(await ev(p, () => document.querySelectorAll('.seats li').length) === 2, 'live sync: a new seat in window 2 appears in window 1');
  await p2.click('.tool[data-tool="garden"]');
  await cellClick(p2, 2, 2);
  await p.waitForTimeout(300);
  ok(await ev(p, () => document.querySelectorAll('#scene .item').length) === await ev(p2, () => document.querySelectorAll('#scene .item').length), 'live sync: a proposal in window 2 renders in window 1');
  ok(await p.locator('#me').innerText().then((t) => t.includes('Tester')), 'each window keeps its own seat');
  await ctx.close();

  // ---------------------------------------------------------- example + mobile
  console.log('Mobile');
  for (const w of [320, 375, 390, 430, 768]) {
    const c = await ctxFor({ viewport: { width: w, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const m = watch(await c.newPage());
    await m.goto(base, { waitUntil: 'networkidle' });
    await m.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
    await m.click('#example');
    const lay = await ev(m, () => ({ sw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth }));
    ok(lay.sw <= lay.vw, `${w}px: no horizontal scroll`);
    await m.locator('.tool[data-tool="tree"]').tap();
    await m.locator('#scene').scrollIntoViewIfNeeded();
    await m.waitForTimeout(400);
    const [tx, ty] = await visiblePoint(m, 9, 6);
    await m.touchscreen.tap(tx, ty);
    await m.waitForTimeout(150);
    ok((await items(m)).some((i) => i.type === 'tree' && i.x === 9 && i.y === 6), `${w}px: tap places a tree`);
    const small = await ev(m, () => [...document.querySelectorAll('.tool, .seg button, .ptab, .btn')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 32 || r.width < 32); }).length);
    ok(small === 0, `${w}px: touch targets at least 32px`);
    await m.screenshot({ path: path.join(SHOTS, `mobile-${w}.png`), fullPage: true });
    await c.close();
  }

  // reduced motion
  const rc = await ctxFor({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const r = watch(await rc.newPage());
  await r.goto(base, { waitUntil: 'networkidle' });
  ok(await ev(r, () => !document.querySelector('#scene animateMotion')), 'reduced motion: no moving cyclist');
  await rc.close();

  ok(external.length === 0, `no requests leave the page (${external.length ? external.join(', ') : 'none'})`);
  console.log(`\n${problems.length ? problems.length + ' FAILED' : 'ALL ' + passed + ' CHECKS PASSED'}`);
  await browser.close(); server.close();
  process.exit(problems.length ? 1 : 0);
});
