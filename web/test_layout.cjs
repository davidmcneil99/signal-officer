// Opens the game on touch screens of many sizes and checks the strip at the top (the drill's card and the campaign's
// briefing) against the PAUSE, SOUND and LOG buttons in the corner: neither may cover the other.
//     node web/test_layout.cjs        needs Playwright, as web/test_site.cjs does (PLAYWRIGHT and CHROMIUM work here too)
// It reads the game from the top folder, so docs/ need not be built first. SHOTS names a folder for pictures.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };
const SIZES = [[568, 320], [640, 360], [667, 331], [667, 375], [740, 360], [760, 351], [812, 375], [844, 390], [892, 412], [932, 430], [1024, 768], [1180, 820]];

(async () => {
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'], ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  let bad = 0;
  await Promise.all(['drill', 'campaign'].map(async (kind) => {
    const page = await browser.newPage({ viewport: { width: 892, height: 412 }, hasTouch: true, isMobile: true });
    page.on('pageerror', (e) => { bad++; console.error('FAIL: ' + kind + ': ' + e); });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__game && window.__game.begin, null, { timeout: 20000 });
    await page.evaluate(([k, still]) => { const g = window.__game; g.game.level = 'recruit'; g.begin(k); g.step(0.1); g.game.paused = true; if (still) window.requestAnimationFrame = () => 0; /* no more drawing: it is slow here, and only the pictures need it */ }, [kind, !process.env.SHOTS]);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction((w) => innerWidth === w, width, { polling: 50 });
      const r = await page.evaluate(async (kind) => {
        window.dispatchEvent(new Event('resize')); // the game's own sizes are set before anything is measured
        const $ = (id) => document.getElementById(id), box = (id) => $(id).getBoundingClientRect();
        const { STEPS, TIPS } = await import('./src/drill.js'), { BRIEF } = await import('./src/campaignReports.js');
        const cards = kind === 'drill' ? STEPS.flatMap((s) => ['', ...Object.entries(TIPS).filter(([k]) => s.kind === 'drop' || !/^drop/.test(k)).map(([, t]) => t)].map((tip) => [s.title, s.text, tip])) : BRIEF.map((s) => [s.t, s.x, '']);
        const cover = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
        const faults = new Set(); let tall = 0;
        if (!$('coach').classList.contains('show') || !/SKIP/.test($('coach-skip').textContent) || $('coach').classList.contains('drill') !== (kind === 'drill')) faults.add('the strip is not up');
        for (const [t, x, tip] of cards) {
          $('coach-t').textContent = t; $('coach-x').textContent = x; $('coach-tip').textContent = tip;
          const strip = box('coach'), skip = box('coach-skip'), pad = box('pad');
          tall = Math.max(tall, strip.bottom);
          if (cover(strip, pad)) faults.add('the strip and the corner buttons overlap');
          if (strip.left < 0 || strip.right > innerWidth) faults.add('the strip runs off the screen');
          // the words must end short of the strip's own meter and button
          const range = document.createRange(); range.selectNodeContents($('coach-x')); const words = range.getBoundingClientRect();
          if (cover(words, skip) || (kind === 'drill' && cover(words, box('meter')))) faults.add('the words run under the meter or the button');
          if (kind === 'drill' && cover(box('meter'), skip)) faults.add('the meter and SKIP overlap');
          const over = window.__game.overMap(); if (over.length) faults.add('over the map: ' + t + (tip ? ' / ' + tip : ''));
        }
        const p = box('b-pause'), at = document.elementFromPoint(p.left + 2, p.top + p.height / 2), s = box('coach-skip'), at2 = document.elementFromPoint(s.right - 3, s.top + s.height / 2);
        if (at !== $('b-pause')) faults.add('a tap on the edge of PAUSE misses it');
        if (at2 !== $('coach-skip')) faults.add('a tap on the edge of SKIP misses it');
        return { faults: [...faults], tall: Math.round(tall), strip: [box('coach').left, box('coach').right].map(Math.round), pad: Math.round(box('pad').left) };
      }, kind);
      const line = `${kind} ${width}x${height}  strip ${r.strip.join(' to ')}, buttons from ${r.pad}, deepest ${r.tall}`;
      if (r.faults.length) { bad++; console.error('FAIL: ' + line + '\n        ' + r.faults.join('\n        ')); } else console.log('  ok  ' + line);
      if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, `${kind}-${width}x${height}.png`) }); }
    }
  }));
  await browser.close(); server.close();
  console.log(bad ? 'LAYOUT TEST FAIL' : 'LAYOUT TEST PASS'); process.exitCode = bad ? 1 : 0;
})().catch((e) => { console.error(e); process.exit(1); });
