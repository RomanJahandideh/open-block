// Renders assets/og-image.jpg (1200x630) from the live scene. Usage: CHROMIUM_PATH=... node tests/og.cjs
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.click('#example');
  await p.$eval('#hour', (e) => { e.value = 16; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(400);
  const svg = await p.evaluate(() => { const s = document.querySelector('#scene').cloneNode(true); s.querySelectorAll('animateMotion').forEach((a) => a.closest('g').remove()); s.querySelectorAll('.hover,.cursor').forEach((e) => e.remove()); return s.outerHTML; });
  const tmp = path.join(ROOT, 'assets', '_og.html');
  fs.writeFileSync(tmp, `<!doctype html><html><head><link rel="stylesheet" href="style.css"><style>
body{margin:0;width:1200px;height:630px;background:radial-gradient(120% 90% at 70% 40%,#fbf8f1,#ebe4d5);display:grid;grid-template-columns:450px 1fr;overflow:hidden}
.l{padding:60px 0 52px 64px;display:flex;flex-direction:column}.k{font-size:15px;font-weight:650;letter-spacing:.09em;text-transform:uppercase;color:#A93E20;margin:0}
h1{font-family:var(--serif);font-weight:520;font-size:100px;line-height:.92;letter-spacing:-.04em;margin-top:20px}p.s{font-family:var(--serif);font-size:28px;line-height:1.22;margin:22px 0 0}p.s em{color:#D9532F}
.by{margin-top:auto;font-family:var(--serif);font-size:32px;font-weight:560;line-height:1.1}.by small{display:block;font-family:var(--sans);font-size:17px;font-weight:500;color:#44514b;margin-top:8px}
.r{display:grid;place-items:center}.r svg{width:740px;height:auto;margin-left:-6px}#scene .canopy{animation:none}</style></head><body>
<div class="l"><p class="k">Human-AI co-design</p><h1>Open<br>Block</h1><p class="s">Residents and AI agents shape one street block.<br><em>The agents advise.<br>People decide.</em></p><p class="by">Roman Jahandideh<small>Live research prototype</small></p></div><div class="r">${svg}</div></body></html>`);
  const o = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await o.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' });
  await o.evaluate(() => document.fonts.ready);
  await o.screenshot({ path: path.join(ROOT, 'assets', 'og-image.jpg'), type: 'jpeg', quality: 88 });
  fs.unlinkSync(tmp);
  await b.close();
})();
