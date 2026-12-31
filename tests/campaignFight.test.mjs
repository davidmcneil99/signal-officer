// What a fight looks like on the map: who fires, who is hit, where a lost piece lands, how worn an arm looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_W, MAP_H, MAP_CZ } from '../src/geo.js';
import { NODES, TYPES, UNIT, createCampaign, step, addUnit, spawnColumn, spawnBoats, spawnRaid, orderMove, barrageFire, barrageHit } from '../src/campaign.js';
import { stacksOn, arrange, BATTERY, PIECE } from '../src/campaignBoard.js';
import { wearOfArm, felt, jolt, JOLT, shots, muzzleOf, landing, DOWN, smokeAt, aimGun, muzzleAt } from '../src/campaignFight.js';

const quiet = () => createCampaign({ seed: 7, cfg: { columns: false, raids: false, ships: false, vary: false } });
const own = (c, ...ids) => { for (const id of ids) { c.nodes[id].owner = 'own'; c.units = c.units.filter((u) => u.node !== id || u.side === 'own'); } };

test('wear: an arm looks as worn as it is all told, not as its worst unit is', () => {
  const arm = (type, ...shares) => shares.map((s) => ({ type, hp: UNIT[type].hp * s }));
  assert.equal(wearOfArm(arm('TNK', 0.1, 1, 1, 1)), 0, 'three fresh tanks and a wreck');
  assert.equal(wearOfArm(arm('INF', 0.2, 1)), 1); assert.equal(wearOfArm(arm('INF', 0.2)), 2); assert.equal(wearOfArm(arm('AA', 0.3, 0.3, 0.4)), 2); assert.equal(wearOfArm(arm('BMB', 1)), 0);
});
test('hits: a shell, our bombs and theirs each shake the stack they fell on, and mark the arm they hurt', () => {
  assert.deepEqual(felt({ type: 'barrage-hit', target: 'T:LY', node: 'LY', on: 'TNK' }), { key: 'fLY', arm: 'TNK' });
  assert.deepEqual(felt({ type: 'barrage-hit', target: 31, node: null, on: 'INF' }), { key: 'e31', arm: 'INF' });
  assert.deepEqual(felt({ type: 'strike', target: 31, node: null, on: 'BOAT', gone: false }), { key: 'e31', arm: 'BOAT' });
  assert.deepEqual(felt({ type: 'strike', target: 31, node: 'DM', on: 'INF', gone: false }), { key: 'fDM', arm: 'INF' });
  assert.deepEqual(felt({ type: 'raid-bomb', target: 'HQ', node: 'HQ', on: 'AA', gone: false }), { key: 'oHQ', arm: 'AA' });
  for (const ev of [{ type: 'strike', target: 3, node: null, on: null, gone: true }, { type: 'raid-bomb', node: 'HQ', on: null, gone: true }, { type: 'barrage-miss', target: 3 }, { type: 'capture', node: 'LY' }]) assert.equal(felt(ev), null, ev.type);
});
test('hits: what the engine really sends names a stack that is on the board', () => {
  const c = quiet(); for (let i = 0; i < 3; i++) addUnit(c, 'BMB', 'HQ'); const e = spawnColumn(c, 'LY', ['TNK', 'TNK', 'INF']); let seen = 0; e.s = 1;
  barrageFire(c); barrageHit(c, e.id); c.reload = 0; barrageFire(c); barrageHit(c, 'T:DM'); orderMove(c, 'HQ', 'XR', 'BMB'); spawnRaid(c, 'HQ', 1);
  for (let t = 0; t < 60; t += 0.1) { const keys = new Set(stacksOn(c).map((s) => s.key)); for (const ev of step(c, 0.1)) { const f = felt(ev); if (f) { seen++; assert.ok(keys.has(f.key), ev.type + ' ' + f.key); } } }
  assert.ok(seen >= 4, String(seen));
});
test('a jolt throws a piece back at once, lets it settle, and is then over', () => {
  for (const still of [undefined, -1, JOLT, 9]) assert.deepEqual(jolt(still).map((v) => Math.abs(v)), [0, 0], String(still));
  const all = Array.from({ length: 30 }, (_, i) => jolt((JOLT * (i + 1)) / 31)); const peak = all.reduce((a, q, i) => (q[0] > all[a][0] ? i : a), 0);
  assert.ok(peak < 10, 'soonest at the start'); assert.ok(all[peak][0] > 0.08 && all[peak][0] < 0.13 && all[peak][1] > 0.06 && all[peak][1] < 0.13, 'far enough to see, not so far as to leave its place');
});
test('fights: both sides fire, never a bomber on the ground, and at sea only the boats', () => {
  const c = quiet(); own(c, 'LY'); for (const t of ['INF', 'BMB', 'TNK']) addUnit(c, t, 'LY'); const e = spawnColumn(c, 'LY', ['INF', 'AA']); e.s = e.line.len - 0.01; step(c, 0.1);
  const s = shots(stacksOn(c)); assert.deepEqual(s.map((q) => [q.key, q.at, q.arms]).sort(), [['fLY', 'oLY', ['INF', 'AA']], ['oLY', 'fLY', ['INF', 'TNK']]]);
  const d = quiet(); d.nodes.QH.owner = 'own'; d.units = d.units.filter((u) => u.node !== 'QH'); for (const t of ['BOAT', 'INF']) addUnit(d, t, 'QH');
  const b = spawnBoats(d, 'QH', ['BOAT', 'INF']); assert.ok(orderMove(d, 'QH', 'XI').ok); let met = null; for (let t = 0; t < 30 && !met; t += 0.1) { step(d, 0.1); const q = shots(stacksOn(d)); if (q.length) met = q; }
  assert.deepEqual(met.map((q) => [q.key[0], q.at[0], q.arms]).sort(), [['e', 'g', ['BOAT']], ['g', 'e', ['BOAT']]]); assert.ok(met.some((q) => q.key === 'e' + b.id));
  assert.deepEqual(shots(stacksOn(quiet())), []);
});
test('muzzles: ours fire to the right, theirs to the left', () => { for (const t of ['INF', 'TNK', 'AA', 'BOAT']) { assert.ok(muzzleOf(t, 'own')[0] > 0.3, t); assert.equal(muzzleOf(t, 'foe')[0], -muzzleOf(t, 'own')[0]); assert.ok(muzzleOf(t, 'own')[1] > 0.6); } });

const cover = (p, b) => Math.max(0, Math.min(p.x + DOWN / 2, b.x1) - Math.max(p.x - DOWN / 2, b.x0)) * Math.max(0, Math.min(p.z + DOWN / 2, b.z1) - Math.max(p.z - DOWN / 2, b.z0));
test('losses: a lost piece is thrown clear of its own stack and of every other, and stays on the map', () => {
  const c = quiet(); own(c, 'DM', 'XR'); for (const n of ['HQ', 'DM', 'XR', 'LY', 'KE', 'OR', 'MA', 'QH', 'XI']) for (const t of TYPES.slice(0, 3)) addUnit(c, t, n, c.nodes[n].owner === 'own' ? 'own' : 'foe');
  const e = spawnColumn(c, 'LY', ['INF', 'TNK']); e.s = 1.4;
  const at = arrange(stacksOn(c)), boxes = [...at.values()].filter((p) => p.box).map((p) => p.box);
  for (const [key, p] of at) p.slots.forEach(([dx, dz]) => {
    const from = { x: p.x + dx, z: p.z + dz }, spot = landing(from, p.box, key[0] === 'o' ? 'own' : 'foe', boxes);
    for (const b of boxes) assert.ok(cover(spot, b) < 0.12 * DOWN * DOWN, `${key}: ${JSON.stringify(spot)}`);
    assert.ok(Math.abs(spot.x) < MAP_W / 2 && Math.abs(spot.z - MAP_CZ) < MAP_H / 2 + 0.3, key); assert.ok(Math.hypot(spot.x - from.x, spot.z - from.z) < 3.6, key + ' not across the map');
  });
});
test('losses: two at once do not land on each other', () => {
  const box = { x0: -1, x1: 1, z0: -1, z1: 0.4 }, a = landing({ x: 0, z: 0 }, box, 'own', [box]), b = landing({ x: 0, z: 0 }, box, 'own', [box], [a]);
  assert.ok(Math.abs(a.x - b.x) >= DOWN * 0.8 || Math.abs(a.z - b.z) >= DOWN * 0.8);
});
test('smoke: a fight smokes behind the pieces, not over them', () => {
  const box = { x0: -1, x1: 1, z0: -1.4, z1: 0.4 }; for (let i = 0; i < 50; i++) { const [x, z] = smokeAt(box, () => (i * 0.618) % 1); assert.ok(x > -1.2 && x < 1.2 && z <= -1.3 && z > -2, `${x} ${z}`); }
});

// the battery's barrel as it is painted: the sheet's width and height, the pin it turns on and the end of it at rest
const GUN = { w: 384, h: 256, pin: [200, 140], muzzle: [342, 66] };
const DEG = Math.PI / 180, toward = (n, gun = aimGun((n.uv[0] - 0.5) * MAP_W - BATTERY.x, (n.uv[1] - 0.5) * MAP_H + MAP_CZ - BATTERY.z, GUN)) => gun;
test('battery: it turns about to face a target on either side of it', () => {
  const at = (id) => toward(NODES.find((n) => n.id === id));
  assert.equal(at('LY').face, 1); assert.equal(at('MA').face, 1); assert.equal(at('XI').face, -1); assert.equal(at('KE').face, -1); assert.equal(at('QH').face, -1);
  assert.equal(aimGun(0.05, -5, GUN, 1).face, 1); assert.equal(aimGun(0.05, -5, GUN, -1).face, -1, 'one dead ahead does not turn it about');
});
test('battery: the barrel lies along the line to the target, as far as it can be raised or lowered', () => {
  for (const [dx, dz] of [[4, -2], [4, -4], [-6, -3], [3, -1.5], [-3, -4]]) {
    const a = aimGun(dx, dz, GUN), end = muzzleAt(GUN, a, PIECE), pin = [((GUN.pin[0] - GUN.w / 2) / GUN.h) * PIECE * a.face, (0.96 - GUN.pin[1] / GUN.h) * PIECE];
    assert.equal(Math.sign(end[0] - pin[0]), Math.sign(dx)); const want = Math.atan2(-dz, Math.abs(dx)), got = Math.atan2(end[1] - pin[1], Math.abs(end[0] - pin[0]));
    assert.ok(Math.abs(want - got) < 6 * DEG, `${dx},${dz}: ${want / DEG} ${got / DEG}`);
  }
  const high = aimGun(-0.5, -9, GUN), low = aimGun(9, 0.5, GUN); assert.ok(high.pitch > 0 && low.pitch < 0 && high.pitch < 40 * DEG && low.pitch > -25 * DEG);
});
test('battery: at rest the shell leaves from where the muzzle is painted', () => {
  const [x, y] = muzzleAt(GUN, { face: 1, pitch: 0 }, PIECE); assert.ok(Math.abs(x - ((342 - 192) / 256) * PIECE) < 1e-9 && Math.abs(y - (0.96 - 66 / 256) * PIECE) < 1e-9);
});
