// Opens the built website (docs/) on a phone-sized screen, online and then offline, and checks the game runs.
//     node web/test_site.cjs        needs Playwright ("npm install --no-save playwright", then "npx playwright install chromium")
// PLAYWRIGHT can name another copy of the library, and CHROMIUM a browser to use.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const DOCS = path.join(__dirname, '..', 'docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain' };

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(DOCS, p.replace(/^\/signal-officer/, ''));
    if (!f.startsWith(DOCS) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/signal-officer/';   // a sub-path, as on GitHub Pages
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const context = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const page = await context.newPage(); const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
  const plays = async (label) => {
    await page.waitForFunction(() => window.__game && window.__game.begin, null, { timeout: 20000 });
    const s = await page.evaluate(() => { const g = window.__game; g.begin('arcade'); g.game.paused = true; g.spawn('ground', 'ADVANCE'); for (let i = 0; i < 6; i++) g.step(0.5); return { enemies: g.game.enemies.length, touch: document.documentElement.classList.contains('touch'), title: document.title }; });
    console.log(label, JSON.stringify(s));
    if (s.enemies < 1) fail(label + ': no enemy on the map'); if (!s.touch) fail(label + ': phone layout not used'); if (s.title !== 'Signal Officer') fail(label + ': title');
  };
  await page.goto(url); await plays('online ');
  const stored = await page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 100; i++) { const k = await caches.keys(); if (k.length) { const n = (await (await caches.open(k[0])).keys()).length; if (n > 20) return { cache: k[0], files: n }; } await new Promise((r) => setTimeout(r, 200)); } return null; });
  console.log('stored ', JSON.stringify(stored)); if (!stored) fail('the game was not stored on the device');
  await context.setOffline(true); await page.reload(); await plays('offline');
  if (errors.length) fail('errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  console.log(process.exitCode ? 'SITE TEST FAILED' : 'SITE TEST PASSED');
})();
