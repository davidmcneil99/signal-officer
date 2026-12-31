// Opens the built website (docs/) on a phone-sized screen, online and then offline, and checks the game runs.
//     node web/test_site.cjs        needs Playwright ("npm install --no-save playwright", then "npx playwright install chromium")
//     npm run test:site:board       the same, then signs for scores by touch on a board in a local Firestore emulator
// PLAYWRIGHT can name another copy of the library, and CHROMIUM a browser to use. BOARD_HOST names an emulator that is
// already running (it is emptied first). SHOTS names a folder for pictures of the board passes.
//
// The built page names the real board, and this test must never reach it. Every request that leaves this machine is
// stopped here: board requests are sent on to the emulator, under its own project id, or refused if there is none.
// As a second lock the browser cannot look up any address but this machine's.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const DOCS = path.join(__dirname, '..', 'docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain' };
// (firebase emulators:exec sets FIRESTORE_EMULATOR_HOST for the command it runs)
const EMULATOR = process.env.BOARD_HOST || (process.env.FIRESTORE_EMULATOR_HOST ? 'http://' + process.env.FIRESTORE_EMULATOR_HOST : '');
if (EMULATOR && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(EMULATOR)) { console.error('test_site.cjs uses a local emulator only, not ' + EMULATOR); process.exit(2); }
// The project the site is built for: the one address board requests may be meant for, and never reach.
const REAL = (JSON.parse(fs.readFileSync(path.join(__dirname, 'site.json'), 'utf8')).board || {}).project;
if (!REAL) { console.error('test_site.cjs needs a board to look for: web/site.json names none'); process.exit(2); }
const LOCAL = 'demo-so', COLL = 'signal_officer_scores', BOARD = 'https://firestore.googleapis.com/';

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(DOCS, p.replace(/^\/signal-officer/, ''));
    if (!f.startsWith(DOCS) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/signal-officer/';   // a sub-path, as on GitHub Pages
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'], ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
  const check = (what, ok, detail = '') => { if (ok) console.log('  ok  ' + what + (detail ? '  ' + detail : '')); else fail(what + (detail ? '  ' + detail : '')); };

  // ---- a phone with a page open on the site, and a guard on everything it asks of the outside
  const outside = { seen: 0, emulator: 0, refused: 0 };
  const phone = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, ...options });
    const p = { context, page: null, errors: [], line: true };
    const away = (u) => /^(https?|wss?):$/.test(u.protocol) && u.hostname !== '127.0.0.1';
    context.on('request', (r) => { if (away(new URL(r.url()))) outside.seen++; });
    await context.route(away, async (route) => {
      const r = route.request(), to = r.url().replace(BOARD, EMULATOR + '/').replace(`projects/${REAL}/`, `projects/${LOCAL}/`);
      const body = (r.postData() || '').replaceAll(`projects/${REAL}/`, `projects/${LOCAL}/`);
      if (!r.url().startsWith(BOARD)) fail('the page asked for another site: ' + r.url());
      else if (EMULATOR && p.line) {
        if (!to.startsWith(EMULATOR + '/') || (to + body).includes(REAL)) fail('a board request was not fully rewritten: ' + to);
        else {
          outside.emulator++;
          const reply = await route.fetch({ url: to, postData: body || undefined, maxRedirects: 0 });
          return route.fulfill({ response: reply, headers: { ...reply.headers(), 'access-control-allow-origin': '*' } });
        }
      }
      outside.refused++; return route.abort('internetdisconnected');
    });
    p.page = await context.newPage();
    p.page.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); }); p.page.on('pageerror', (e) => p.errors.push(String(e)));
    // (a phone with no line is stopped twice: by the browser, and by the guard above)
    p.setLine = async (on) => { p.line = on; await context.setOffline(!on); };
    p.ready = () => p.page.waitForFunction(() => window.__game && window.__game.begin, null, { timeout: 20000 });
    return p;
  };

  // ---- the site, online and then offline from the copy stored on the device
  const site = await phone(), { page } = site;
  const plays = async (label) => {
    await site.ready();
    const s = await page.evaluate(() => { const g = window.__game; g.begin('arcade'); g.game.paused = true; g.spawn('ground', 'ADVANCE'); for (let i = 0; i < 6; i++) g.step(0.5); return { enemies: g.game.enemies.length, touch: document.documentElement.classList.contains('touch'), title: document.title }; });
    console.log(label, JSON.stringify(s));
    if (s.enemies < 1) fail(label + ': no enemy on the map'); if (!s.touch) fail(label + ': phone layout not used'); if (s.title !== 'Signal Officer') fail(label + ': title');
  };
  await page.goto(url); await site.ready();
  const set = await page.evaluate(() => ({ board: window.SO_BOARD || null, button: document.getElementById('m-board').textContent }));
  const shown = await page.locator('#sheet #m-board').isVisible();
  console.log('board  ', JSON.stringify(set));
  const boardSet = !!set.board && set.board.project === REAL && set.board.collection === COLL;
  check('the built page names the shared board (window.SO_BOARD)', boardSet, JSON.stringify(set.board));
  check('the title card has the LEADERBOARD button', shown && set.button === 'LEADERBOARD', JSON.stringify(set.button));
  await plays('online ');
  const stored = await page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 100; i++) { const k = await caches.keys(); if (k.length) { const n = (await (await caches.open(k[0])).keys()).length; if (n > 20) return { cache: k[0], files: n }; } await new Promise((r) => setTimeout(r, 200)); } return null; });
  console.log('stored ', JSON.stringify(stored)); if (!stored) fail('the game was not stored on the device');
  await site.setLine(false); await page.reload(); await plays('offline');
  if (site.errors.length) fail('errors: ' + site.errors.join(' | '));
  await site.context.close();

  // ---- the board, by touch. (The service worker is left out of these passes: requests that go through one can miss
  // the guard. It has no part in the board: it answers only for the site's own files.)
  const docs = `${EMULATOR}/v1/projects/${LOCAL}/databases/(default)/documents`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const boardPass = async (label, play) => {
    console.log(label);
    const p = await phone({ serviceWorkers: 'block' }), { page } = p, cdp = await p.context.newCDPSession(page);
    p.tap = (id) => page.tap('#' + id, { timeout: 10000 });
    p.text = (id) => page.textContent('#' + id);
    p.until = async (what, fn, arg) => { const ok = await page.waitForFunction(fn, arg, { timeout: 15000 }).then(() => true, () => false); check(what, ok); return ok; };
    p.shot = async (name) => { if (!process.env.SHOTS) return; await wait(1000); /* the cards fade in */ await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };
    // an arcade game that ends with this score, and the time to the card that follows it
    p.endGame = async (g) => {
      await page.evaluate((g) => { const { game, begin, gameOver, step } = window.__game; begin('arcade'); Object.assign(game, g); game.paused = true; gameOver(); step(2.5); game.paused = false; }, g);
      check('SIGN YOUR REPORT is up', await page.locator('#sign').evaluate((el) => !el.classList.contains('off') && /SIGN YOUR REPORT/.test(el.textContent)));
      await wait(600); // (its buttons take no taps for the first half second)
    };
    // the finger on the key: the middle of the strip, where there is no button, held for a real time
    p.key = async (code) => {
      const b = await page.locator('#sign-strip').boundingBox(), at = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
      for (const mark of code) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at }); await wait(mark === '.' ? 60 : 320);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(120);
      }
    };
    p.keyA = async () => { await p.key('.-'); await p.until('the pause ends the letter: .- is A', () => document.getElementById('sign-name').textContent === 'A'); };
    p.openBoard = async () => {
      await page.waitForFunction(() => window.__game.game.mode === 'title' || window.__game.game.canRestart, null, { timeout: 10000 });
      await p.tap('m-board');
      check('LEADERBOARD opens the board', await page.locator('#board').evaluate((el) => !el.classList.contains('off')));
    };
    // the player's row as the page shows it, and as the database holds it
    p.finds = async (cells, g) => {
      await p.until('the board has been read', () => window.__game.board.status === 'ready' && /on the board/.test(document.getElementById('board-state').textContent));
      const mine = await page.$$eval('#board-rows .line.me', (els) => els.map((el) => [...el.children].map((c) => c.textContent)));
      check('the row is on the board', JSON.stringify(mine) === JSON.stringify([cells]), JSON.stringify(mine));
      const r = await fetch(`${docs}/${COLL}/${encodeURIComponent(cells[1])}`), f = (await r.json()).fields || {};
      const held = Object.fromEntries(['score', 'wave', 'kills', 'streak'].map((k) => [k, f[k] ? +f[k].integerValue : null]));
      check('the emulator holds it', r.status === 200 && held.score === g.score && held.wave === g.wave && held.kills === g.kills && held.streak === g.best, JSON.stringify(held));
    };
    await page.goto(url); await p.ready(); await play(p);
    const odd = p.errors.filter((e) => !(p.cutOff && /^Failed to load resource: net::ERR_INTERNET_DISCONNECTED/.test(e)));
    if (odd.length) fail(label + ': errors: ' + odd.join(' | '));
    await p.context.close();
  };
  const signed = (p) => p.until('the end card says NEW BEST, and the place', () => /^NEW BEST · PLACE \d+ OF \d+$/.test(document.getElementById('sheet-result').textContent));

  if (!boardSet) console.log('(the board passes were not played: the page has no board)');
  else if (!EMULATOR) {
    await boardPass('no emulator: the board is out of reach', async (p) => {
      p.cutOff = true; const before = outside.refused;
      await p.openBoard();
      await p.until('the sheet says it could not reach the board', () => document.getElementById('board-state').textContent === 'Could not reach the board');
      check('the request was refused here', outside.refused > before);
    });
  } else {
    const wiped = await fetch(`${EMULATOR}/emulator/v1/projects/${LOCAL}/databases/(default)/documents`, { method: 'DELETE' });
    check('the emulator is emptied', wiped.status === 200);
    const first = { score: 1234, kills: 9, wave: 3, best: 5 }, second = { score: 2345, kills: 12, wave: 4, best: 7 }, third = { score: 987, kills: 6, wave: 2, best: 4 };
    await boardPass('keyed call sign', async (p) => {
      await p.endGame(first); await p.keyA(); await p.shot('keyed-sign');
      await p.tap('sign-send'); await signed(p); console.log('      ' + await p.text('sheet-result')); await p.shot('keyed-end');
      await p.openBoard(); await p.finds(['1', 'A', '1,234', '3', '5'], first); await p.shot('keyed-board');
    });
    await boardPass('typed call sign', async (p) => {
      await p.endGame(second); await p.tap('sign-swap');
      check('TYPE INSTEAD gives a text box, ready to type in', await p.page.evaluate(() => document.activeElement.id === 'sign-input') && await p.page.locator('#sign-input').isVisible());
      await p.page.keyboard.type('post 7'); check('what is typed is tidied', await p.page.inputValue('#sign-input') === 'POST 7'); await p.shot('typed-sign');
      await p.tap('sign-send'); await signed(p); console.log('      ' + await p.text('sheet-result'));
      await p.openBoard(); await p.finds(['1', 'POST 7', '2,345', '4', '7'], second); await p.shot('typed-board');
    });
    await boardPass('offline, then online', async (p) => {
      p.cutOff = true; await p.setLine(false); const sent = outside.emulator;
      await p.endGame(third); await p.key('-...'); await p.until('the pause ends the letter: -... is B', () => document.getElementById('sign-name').textContent === 'B');
      await p.tap('sign-send'); await p.until('the end card says WAITING FOR A LINE', () => document.getElementById('sheet-result').textContent === 'WAITING FOR A LINE'); await p.shot('offline-end');
      const queue = () => p.page.evaluate(() => window.__game.board.queue.length);
      check('one score waits', await queue() === 1, `(${await queue()})`); check('nothing was sent', outside.emulator === sent);
      await p.setLine(true); await p.openBoard(); await p.finds(['3', 'B', '987', '2', '4'], third); await p.shot('offline-board');
      check('nothing waits any more', await queue() === 0);
    });
  }
  const leaked = outside.seen - outside.emulator - outside.refused;
  console.log(`requests to the outside: ${outside.seen} seen, ${outside.emulator} sent to the emulator, ${outside.refused} refused, ${leaked} let through`);
  if (leaked) fail('a request to the outside was not stopped');
  await browser.close(); server.close();
  console.log(process.exitCode ? 'SITE TEST FAILED' : 'SITE TEST PASSED');
})().catch((e) => { console.error('FAIL: ' + (e && e.stack || e)); console.log('SITE TEST FAILED'); process.exit(1); });
