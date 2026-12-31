// The built website (docs/, made by web/build_site.py) is complete and needs nothing from other sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const D = new URL('../docs/', import.meta.url);
const read = (p) => readFileSync(new URL(p, D), 'utf8');
const has = (p) => existsSync(new URL(p, D));

test('the site has its page, and the page is the game', () => {
  const html = read('index.html');
  assert.match(html, /<title>Signal Officer<\/title>/);
  assert.match(html, /<canvas id="view">/);
  assert.match(html, /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /serviceWorker\.register\('sw\.js'\)/);
  assert.match(html, /property="og:image" content="https:\/\/davidmcneil99\.github\.io\/signal-officer\/og\.jpg"/);
});
test('the page loads nothing from another site', () => {
  const html = read('index.html').replace(/<meta property="og:[^>]*>/g, '');
  assert.equal(/https?:\/\//.test(html), false);
});
test('every file the page and the import map name is there', () => {
  const html = read('index.html');
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  assert.ok(has(map.three));
  for (const m of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) assert.ok(has(m[1]), m[1]);
  assert.ok(has('.nojekyll')); assert.ok(has('og.jpg')); assert.ok(has('licences/three.js-MIT.txt'));
});
test('the manifest is installable: name, landscape, icons that exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Signal Officer'); assert.equal(m.orientation, 'landscape'); assert.equal(m.start_url, './');
  assert.ok(m.icons.some((i) => i.sizes === '512x512') && m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(has(i.src), i.src);
});
test('the offline list names only files that exist, and includes the game code and engine', () => {
  const sw = read('sw.js');
  assert.equal(sw.includes('__'), false);
  const files = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
  for (const f of files) if (f !== './') assert.ok(has(f), f);
  for (const f of ['index.html', 'src/main.js', 'src/campaign.js', 'lib/three.module.js', 'lib/three.core.js', 'manifest.webmanifest']) assert.ok(files.includes(f), f);
});
