// What the campaign view carries over from frame to frame. The view itself runs, on a table that draws nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { table } from './table.mjs';
import { addUnit, spawnColumn } from '../src/campaign.js';

// ---- order tags: their places are found eight times a second, but a tag just made has none yet
test('a campaign started a moment after another was left lays out its tags in its first frame', () => {
  const t = table();
  t.begin(); t.frames(4);
  t.begin(); t.frames(1);
  assert.ok(t.view.orderTags().length > 0 && t.view.orderTags().every((q) => q.placed));
});
test('a tag made afresh between two layouts, because its town has changed hands, is given a place at once', () => {
  const t = table(); t.kept.set('so.camp', '1'); t.begin(); t.frames(20);
  const c = t.view.c; Object.assign(c.cfg, { columns: false, raids: false, ships: false });
  addUnit(c, 'BMB', 'HQ'); addUnit(c, 'INF', 'QH');
  t.view.setMode('roads'); t.frames(1); t.view.complete(t.view.find('sel:HQ'));
  c.units = c.units.filter((u) => u.side === 'own' || u.node !== 'QH'); const foe = addUnit(c, 'INF', 'QH', 'foe');
  t.frames(9); // (a whole layout and more, so that the next is some frames off)
  while (t.view.find('dst:QH').foe) { foe.hp = Math.min(foe.hp, 1e-4); t.frames(1); }
  assert.equal(c.nodes.QH.owner, 'own'); assert.ok(t.view.find('dst:QH').placed);
});

// ---- the order line
test('with a boat in the stack the order line does not count it for the towns reached by road', () => {
  const t = table(); t.kept.set('so.camp', '1'); t.begin();
  for (const type of ['INF', 'INF', 'BMB', 'BOAT']) addUnit(t.view.c, type, 'HQ');
  t.view.setMode('roads'); t.frames(1); t.view.complete(t.view.find('sel:HQ')); t.frames(30);
  assert.match(t.byId('hint').textContent, /^TAKING ALL \(3-4\)/);
});

// ---- between games
const things = (scene) => { let n = 0; scene.traverse(() => n++); return n; };
const alight = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
test('arcade\'s three guns are put away while a campaign is on, and are back when it is left', () => {
  const t = table(), out = () => Object.values(t.own).map((o) => o.visible);
  t.begin(); assert.deepEqual(out(), [false, false, false]);
  t.view.stop(); assert.deepEqual(out(), [true, true, true]);
});
test('a campaign that is left takes everything it put on the table with it: pieces, tags, the lost, the order line', () => {
  const t = table(), before = things(t.scene), shown = () => { const l = []; t.scene.traverse((o) => { if ((o.isMesh || o.isSprite) && alight(o)) l.push(o); }); return l.length; }, bare = shown();
  for (let game = 0; game < 2; game++) {
    t.begin(); const c = t.view.c; for (const type of ['INF', 'TNK', 'BMB']) addUnit(c, type, 'HQ');
    spawnColumn(c, 'LY', ['TNK', 'INF']); const lost = addUnit(c, 'INF', 'DM'); t.frames(20);
    lost.hp = 1e-5; t.frames(5); assert.ok(!c.units.includes(lost)); // (it lies on the map for the next three seconds)
    t.view.setMode('roads'); t.frames(1); t.view.complete(t.view.find('sel:HQ')); t.frames(30);
    assert.ok(things(t.scene) > before + 50 && t.view.sel && +t.byId('hint').style.opacity === 1);
    t.view.stop();
    assert.deepEqual([things(t.scene), shown(), t.view.active(), t.view.sel, t.view.orderTags().length, t.byId('hint').style.opacity], [before, bare, false, null, 0, 0], `game ${game + 1}`);
  }
});
test('a new campaign opens on the map with nothing selected, whatever sheet the last was left on', () => {
  const t = table(); t.begin(); addUnit(t.view.c, 'INF', 'HQ'); t.view.setMode('roads'); t.frames(1); t.view.complete(t.view.find('sel:HQ'));
  t.begin(); t.frames(1);
  assert.deepEqual([t.view.mode, t.view.sel], ['map', null]); assert.ok(t.view.orderTags().every((q) => q.id.startsWith('bar:')));
});
test('the enemy waits while the briefing is up, and starts six seconds after it is over', () => {
  const t = table(); t.begin('recruit'); t.frames(150, 1);
  assert.equal(t.view.c.started, false); assert.ok(t.byId('coach').classList.contains('show'));
  assert.equal(t.view.skipBrief(), true); assert.ok(!t.byId('coach').classList.contains('show'));
  t.frames(50, 0.1); assert.equal(t.view.c.started, false); t.frames(12, 0.1); assert.equal(t.view.c.started, true);
});
test('a briefing cut short by leaving is gone from the next game, if that has none', () => {
  const t = table(); t.kept.set('so.camp', '1'); t.begin('recruit'); t.frames(5); t.view.stop();
  assert.ok(!t.byId('coach').classList.contains('show')); t.begin('regular'); assert.equal(t.view.skipBrief(), false);
});

// ---- a shell in the air
const shoot = (t, id) => { t.view.complete(t.view.find(id)); return t.fired.at(-1)[1]; }; // returns what happens when it lands
test('a shell fired at a column that takes a town before it lands comes down on that town', () => {
  const t = table(); t.kept.set('so.camp', '1'); t.begin(); const c = t.view.c; Object.assign(c.cfg, { raids: false, ships: false });
  c.nodes.LY.owner = 'own'; c.units = c.units.filter((u) => u.node !== 'LY');
  const e = spawnColumn(c, 'LY', ['INF', 'INF']); e.s = e.line.len - 0.02; e.pin = 0.05; t.frames(1);
  const land = shoot(t, 'bar:' + e.id); t.frames(20);
  assert.deepEqual([c.nodes.LY.owner, c.settled[e.id]], ['enemy', 'LY']);
  const hp = () => c.units.filter((u) => u.node === 'LY').reduce((a, u) => a + u.hp, 0), was = hp();
  assert.equal(land(), 'HIT'); assert.ok(hp() < was);
});
test('a shell still in the air when its campaign is left does nothing to the next', () => {
  const t = table(); t.begin(); t.frames(1); const land = shoot(t, 'bar:T:LY');
  t.begin(); t.frames(1); const hp = () => t.view.c.units.reduce((a, u) => a + u.hp, 0), was = hp();
  assert.equal(land(), 'LOST'); assert.equal(hp(), was);
});
