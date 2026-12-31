import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MORSE } from '../src/morse.js';
import { NODES, createCampaign, step, addUnit, unitsAt, spawnColumn, spawnRaid, spawnBoats, orderMove, canMove, request, barrageTargets, TYPES, GATES, strikeOptions, enemyUV, DEFAULTS, unitCap, routeLine } from '../src/campaign.js';
import { fireLetter, clash, assignLetters, keepCodes, followTarget, orderTargets, goingOn, stacksOn, arrange, matchups, wearOf, spreadTags, PIECE, BASE, PLATE, plateOn, shadowOn, BATTERY, onPiece, kickBack, seenBox, tagSeen, nameBox, flagAt } from '../src/campaignBoard.js';
import * as R from '../src/campaignReports.js';
const { reportFor, Dispatches } = R;

const quiet = () => createCampaign({ seed: 7, cfg: { columns: false, raids: false, ships: false, vary: false } });
const hold = (c, ...ids) => { for (const id of ids) { c.nodes[id].owner = 'own'; c.units = c.units.filter((u) => u.node !== id || u.side === 'own'); } };
const codes = (list) => list.map((o) => o.code);
const prefixFree = (letters) => letters.every((a, i) => letters.every((b, j) => i === j || !MORSE[b].startsWith(MORSE[a])));
const townCodes = NODES.filter((n) => !n.hq).map((n) => n.code);

test('fire letters: with every garrison standing, four stacks on the move still get codes that clash with nothing', () => {
  for (let k = 0; k < 40; k++) {
    const live = townCodes.slice();
    for (let i = 0; i < 4; i++) live.push(fireLetter(live, [], () => (k * 0.137 + i * 0.29) % 1));
    assert.equal(prefixFree(live), true, live.join(' '));
  }
});
test('fire letters: short codes are used before long ones', () => {
  assert.equal(MORSE[fireLetter(['B', 'C'], [], () => 0)].length, 3);
});
test('fire letters: when none is free a moving stack shares the exact letter of another, never the start of one', () => {
  const movers = ['S', 'U', 'O', 'J'], got = fireLetter([...townCodes, ...movers], movers, () => 0.6);
  assert.ok(movers.includes(got));
});
test('clash: true when one code starts the other or they are the same', () => {
  assert.equal(clash('S', 'V'), true); assert.equal(clash('V', 'S'), true); assert.equal(clash('S', 'S'), true); assert.equal(clash('S', 'O'), false);
});

test('order targets: ground arms get roads, never enemy columns', () => {
  const c = quiet(); addUnit(c, 'INF', 'HQ'); spawnColumn(c, 'LY', ['TNK']);
  const got = orderTargets(c, 'HQ', null);
  assert.deepEqual(got.map((o) => o.to).sort(), ['DM', 'LY', 'XR']);
  assert.ok(got.every((o) => !o.strike));
});
test('order targets: bombers add the enemy towns and columns in range, each marked as a strike', () => {
  const c = quiet(); addUnit(c, 'BMB', 'HQ'); const e = spawnColumn(c, 'LY', ['TNK']); e.s = e.line.len - 0.5;
  const got = orderTargets(c, 'HQ', null), so = strikeOptions(c, 'HQ');
  assert.deepEqual(got.filter((o) => typeof o.to === 'string').map((o) => o.to).sort(), so.towns.slice().sort());
  assert.deepEqual(got.filter((o) => typeof o.to === 'number').map((o) => [o.to, o.code]), so.columns.map((x) => [x.id, x.code]));
  assert.ok(so.columns.length === 1 && got.every((o) => o.strike));
  assert.equal(prefixFree(codes(got)), true);
});
test('order targets: in a mixed stack a town the ground units can reach is a march, one only the bombers reach is a strike', () => {
  const c = quiet(); addUnit(c, 'BMB', 'HQ'); addUnit(c, 'TNK', 'HQ');
  const by = Object.fromEntries(orderTargets(c, 'HQ', null).map((o) => [o.to, o.strike]));
  assert.equal(by.LY, false); assert.equal(by.QH, true);
  assert.equal(orderTargets(c, 'HQ', 'BMB').find((o) => o.to === 'LY').strike, true);
  assert.equal(orderTargets(c, 'HQ', 'TNK').some((o) => o.to === 'QH'), false);
});
test('order targets: boats alone go by sea; with infantry chosen the boats still carry them', () => {
  const c = quiet(); addUnit(c, 'BOAT', 'HQ'); addUnit(c, 'INF', 'HQ');
  assert.deepEqual(orderTargets(c, 'HQ', 'BOAT').map((o) => o.to).sort(), ['QH', 'XI']);
  assert.ok(orderTargets(c, 'HQ', 'INF').some((o) => o.to === 'QH'));
});
test('order targets: strikes are closed while every bomber is rearming, marches are not', () => {
  const c = quiet(); addUnit(c, 'BMB', 'HQ').rearm = 9; addUnit(c, 'TNK', 'HQ');
  const by = Object.fromEntries(orderTargets(c, 'HQ', null).map((o) => [o.to, o.closed]));
  assert.equal(by.QH, true); assert.equal(by.LY, false);
});
test('order targets: a full town of ours is closed', () => {
  const c = quiet(); hold(c, 'DM'); addUnit(c, 'INF', 'HQ'); for (let i = 0; i < 6; i++) addUnit(c, 'INF', 'DM');
  assert.equal(orderTargets(c, 'HQ', null).find((o) => o.to === 'DM').closed, true);
  addUnit(c, 'BMB', 'HQ');
  assert.equal(orderTargets(c, 'HQ', 'BMB').find((o) => o.to === 'DM').closed, false, 'but not to bombers');
  assert.equal(orderTargets(c, 'HQ', 'INF').find((o) => o.to === 'DM').closed, true);
});
test('order targets: whatever is offered open, the engine accepts', () => {
  for (const type of [null, 'HALF', 'INF', 'TNK', 'BMB', 'BOAT']) {
    const make = () => { const c = quiet(); hold(c, 'DM', 'QH'); for (const t of ['INF', 'TNK', 'TNK', 'BMB', 'BOAT']) addUnit(c, t, 'HQ'); const e = spawnColumn(c, 'LY', ['TNK']); e.s = e.line.len - 0.5; return c; };
    for (const o of orderTargets(make(), 'HQ', type)) if (!o.closed) assert.equal(orderMove(make(), 'HQ', o.to, type).ok, true, `${type} > ${o.to}`);
  }
});

test('stacks: every living unit is in exactly one stack, a raid included', () => {
  const c = createCampaign({ seed: 5 });
  for (let i = 0; i < 3; i++) addUnit(c, 'INF', 'HQ');
  addUnit(c, 'BMB', 'HQ'); addUnit(c, 'TNK', 'HQ'); addUnit(c, 'BOAT', 'HQ');
  spawnColumn(c, 'LY', ['TNK', 'INF']); spawnRaid(c, 'HQ', 2); spawnBoats(c, 'HQ', ['BOAT', 'INF']);
  orderMove(c, 'HQ', 'DM', 'INF'); orderMove(c, 'HQ', 'LY', 'BMB');
  for (let t = 0; t < 240; t += 0.5) {
    step(c, 0.5);
    const seen = stacksOn(c).flatMap((s) => s.types.flatMap((t) => t.units.map((u) => u.id))).sort((a, b) => a - b);
    assert.deepEqual(seen, c.units.map((u) => u.id).sort((a, b) => a - b), 'at ' + t);
  }
});
test('stacks: enemies fighting in a town are drawn with its garrison, both sides marked as facing', () => {
  const c = quiet(); hold(c, 'LY'); addUnit(c, 'INF', 'LY'); addUnit(c, 'INF', 'LY'); const e = spawnColumn(c, 'LY', ['INF', 'INF']); e.s = e.line.len - 0.01;
  step(c, 0.1);
  const at = stacksOn(c).filter((s) => s.node === 'LY');
  assert.deepEqual(at.map((s) => [s.side, s.types.reduce((a, t) => a + t.units.length, 0), s.facing]).sort(), [['foe', 2, true], ['own', 2, true]]);
});
test('stacks: a column held outside a full battle is drawn short of the town', () => {
  const c = quiet(), e = spawnColumn(c, 'LY', ['INF']); e.s = e.line.len; e.waiting = true;
  assert.notDeepEqual(stacksOn(c).find((s) => s.key === 'e' + e.id).uv, enemyUV(e));
});

test('wear: fresh, worn, badly worn', () => {
  assert.deepEqual([1, 0.9, 0.6, 0.2].map(wearOf), [0, 0, 1, 2]);
});
test('every barrage target on a real map has a town letter or can be given a clear one', () => {
  const c = quiet(); spawnColumn(c, 'LY', ['TNK']); spawnBoats(c, 'HQ');
  const live = [];
  for (const b of barrageTargets(c)) if (b.node) live.push(NODES.find((n) => n.id === b.node).code);
  for (const b of barrageTargets(c)) if (!b.node) live.push(fireLetter(live, [], () => 0.5));
  assert.equal(live.length, 10); assert.equal(prefixFree(live), true);
  assert.equal(unitsAt(c, 'HQ', 'foe').length, 0);
});
const inside = (t, W) => t.x - t.w / 2 >= -W && t.x + t.w / 2 <= W;
const apart = (list) => list.every((a, i) => list.every((b, j) => i === j || Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 1e-9 || a.z <= b.z - a.h + 1e-9 || b.z <= a.z - b.h + 1e-9));
test('tags: tags crowded at the top edge of the map are set side by side, none on top of another', () => {
  const tags = [{ x: 2, z: -6 }, { x: 2.1, z: -6.1 }, { x: 2.2, z: -5.8 }, { x: 9.8, z: -6 }, { x: 9.7, z: -6.05 }].map((t) => ({ ...t, w: 2.4, h: 0.9 }));
  const got = spreadTags(tags, { top: -6.3, half: 10.4 });
  assert.equal(got.length, 5); assert.ok(apart(got), JSON.stringify(got)); assert.ok(got.every((t) => t.z >= -6.3 && inside(t, 10.4 + 1e-9)));
});
test('tags: with room they stay where they are, and the southern one of a pair keeps its place', () => {
  const got = spreadTags([{ x: 0, z: 0, w: 2, h: 1 }, { x: 5, z: 0, w: 2, h: 1 }, { x: 0.5, z: -0.3, w: 2, h: 1 }], { top: -6.3, half: 10.4 });
  assert.deepEqual([got[0].x, got[0].z, got[1].x, got[1].z], [0, 0, 5, 0]); assert.ok(got[2].z < -0.99 && got[2].x === 0.5);
});

test('order targets: a chip is closed exactly when the engine would refuse the order', () => {
  const c = quiet(); hold(c, 'DM'); for (let i = 0; i < 6; i++) addUnit(c, 'INF', 'DM');
  for (const t of ['INF', 'TNK', 'BMB']) addUnit(c, t, 'HQ').rearm = 9;
  for (const type of [null, 'HALF', 'INF', 'BMB']) for (const o of orderTargets(c, 'HQ', type)) assert.equal(o.closed, !canMove(c, 'HQ', o.to, type).ok);
});
test('letters: a stack on the move keeps its letter from frame to frame, and gives it up when a garrison needs the space', () => {
  const t = [{ target: 7, kind: 'column' }], a = assignLetters(new Map([[7, 'R']]), t, []);
  assert.equal(a.get(7), 'R');
  assert.equal(clash(assignLetters(a, t, ['L']).get(7), 'L'), false);
});
// The order line says how many a keyed town will take. That is for the engine to say: boats stay in port when there is a road,
// a town with little room takes fewer, and a red tag takes the bombers alone (the line says that apart).
test('the number on the order line is what the engine then sends, to every town on offer', () => {
  const board = (more = () => {}) => { const c = quiet(); for (const t of ['INF', 'INF', 'BMB', 'BOAT']) addUnit(c, t, 'HQ'); more(c); return c; };
  const sent = (c, type) => orderTargets(c, 'HQ', type).filter((o) => !o.closed && !o.strike).map((o) => { const d = structuredClone({ ...c, rand: null }); return orderMove(d, 'HQ', o.to, type).n; });
  const says = (c, type = null) => { const n = sent(c, type), r = goingOn(orderTargets(c, 'HQ', type)); assert.deepEqual(r, [Math.min(...n), Math.max(...n)]); return r; };
  assert.deepEqual(says(board()), [3, 4], 'three by road; four to Quarry Head, by sea');
  assert.deepEqual(says(board(), 'INF'), [2, 3], 'the boat goes with the infantry it carries');
  assert.deepEqual(says(board((c) => { hold(c, 'DM'); for (let i = 0; i < 5; i++) addUnit(c, 'INF', 'DM'); })), [2, 3], 'one place left at Belmoor');
  const far = quiet(); addUnit(far, 'BMB', 'HQ'); addUnit(far, 'BMB', 'HQ');
  assert.deepEqual(goingOn(orderTargets(far, 'HQ')), [2, 2], 'with red tags alone on offer, the bombers that would fly');
  for (const u of unitsAt(far, 'HQ')) u.rearm = 9;
  assert.equal(goingOn(orderTargets(far, 'HQ')), null, 'no order can be given: no number');
});
test('the order line writes one number, or the least and the most, or none', () => {
  const n = { what: 'ALL', bombs: false, chase: false, open: true, rearm: 0, cycle: false };
  assert.match(R.selLine({ ...n, n: [3, 3] }), /^TAKING ALL \(3\) · KEY/); assert.match(R.selLine({ ...n, n: [3, 4] }), /^TAKING ALL \(3-4\) · KEY/);
  assert.match(R.selLine({ ...n, n: [3, 4], chase: true }), /^TAKING ALL \(3-4\) · RED/); assert.match(R.selLine({ ...n, n: null, open: false, rearm: 9 }), /^TAKING ALL · BOMBERS REARMING 9/);
});
test('letters: nothing changes while a letter is being keyed', () => {
  assert.equal(assignLetters(new Map([[7, 'R']]), [{ target: 7, kind: 'column' }], ['L'], true).get(7), 'R');
});
test('codes: a column keeps its road-map chip when another gets nearer; a newcomer takes a free one', () => {
  const one = keepCodes(new Map(), [{ id: 5, code: 'F' }, { id: 6, code: 'J' }]);
  assert.deepEqual([...keepCodes(one, [{ id: 6, code: 'F' }, { id: 5, code: 'J' }, { id: 9, code: 'V' }])].sort(), [[5, 'F'], [6, 'J'], [9, 'V']]);
  assert.deepEqual([...keepCodes(one, [{ id: 9, code: 'F' }, { id: 6, code: 'J' }])].sort(), [[6, 'J'], [9, 'F']]);
});
test('barrage: a column that takes a town while the shell is in the air is followed into it; one that is gone is not', () => {
  const c = quiet(); hold(c, 'LY'); const e = spawnColumn(c, 'LY', ['INF', 'INF']); e.s = e.line.len - 0.01;
  assert.equal(followTarget(c, e.id), e.id);
  step(c, 0.1);
  assert.equal(c.nodes.LY.owner, 'enemy'); assert.equal(followTarget(c, e.id), 'T:LY');
  assert.equal(followTarget(c, 9999), null);
});
test('matchups on the form come out of the rules table', () => {
  assert.deepEqual(TYPES.map((t) => [t, matchups(t).beats.join(), matchups(t).fears.join()]), [['INF', 'AA', 'TNK'], ['TNK', 'INF', 'BMB'], ['AA', 'BMB', 'INF'], ['BMB', 'TNK,BOAT', 'AA'], ['BOAT', 'BOAT', 'BMB']]);
});

// ---- where the pieces stand
const meet = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.02 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.02;
const clashes = (places) => { const l = [...places.entries()].filter(([, p]) => p.box); const out = []; l.forEach(([k, a], i) => l.slice(i + 1).forEach(([q, b]) => { if (meet(a.box, b.box)) out.push(k + '/' + q); })); return out; };
test('tags: one that would lie across another stack goes to a clear place beside its own, and one with room does not stir', () => {
  const mine = { x0: -1, x1: 1, z0: 0, z1: 1.5 }, other = { x0: -1.4, x1: 1.2, z0: -1.7, z1: -0.15 }, tag = { x: 0, z: -0.1, w: 1.6, h: 0.8, own: mine };
  const [t] = spreadTags([tag], { top: -6.3, half: 10.4, boxes: [mine, other] });
  assert.equal(covers(t, mine) + covers(t, other), 0, JSON.stringify(t));
  assert.ok(gap(t, mine) < 0.3 && gap(t, other) >= gap(t, mine) - 1e-6, 'and is nearest its own: ' + JSON.stringify(t));
  const [u] = spreadTags([tag], { top: -6.3, half: 10.4, boxes: [mine] }); assert.deepEqual([u.x, u.z], [0, -0.1]);
});
test('tags: with no clear place to be had a tag covers as little as it can', () => {
  const mine = { x0: -1, x1: 1, z0: 0, z1: 1 }, wall = { x0: -10, x1: 10, z0: -7, z1: -0.3 }, wall2 = { x0: -10, x1: 10, z0: 1.3, z1: 6 }, l = { x0: -10, x1: -1.1, z0: -0.3, z1: 1.3 }, r = { x0: 1.1, x1: 10, z0: -0.3, z1: 1.3 };
  const [t] = spreadTags([{ x: 0, z: -0.1, w: 1.6, h: 0.8, own: mine }], { top: -6.3, half: 10.4, boxes: [mine, wall, wall2, l, r] });
  assert.ok([mine, wall, wall2, l, r].reduce((a, b) => a + covers(t, b), 0) < 1.6 * 0.8 + 1e-6 && gap(t, mine) < 1, JSON.stringify(t));
});
test('tags: the name of a town is left to be read where there is room, but a tag never covers a piece to save a name', () => {
  const mine = { x0: -1, x1: 1, z0: 0, z1: 1.5 }, name = { x0: -1.2, x1: 0.4, z0: -0.6, z1: -0.2 }, tag = { x: 0, z: -0.1, w: 1.6, h: 0.8, own: mine };
  const [t] = spreadTags([tag], { top: -6.3, half: 10.4, boxes: [mine], soft: [name] });
  assert.ok(covers(t, name) < 1e-6 && covers(t, mine) < 1e-6 && gap(t, mine) < 1, JSON.stringify(t));
  const l = { x0: -9, x1: -1, z0: -9, z1: 9 }, r = { x0: 1, x1: 9, z0: -9, z1: 9 }, up = { x0: -1, x1: 1, z0: -9, z1: -1 }, dn = { x0: -1, x1: 1, z0: 1.5, z1: 9 };
  const [u] = spreadTags([tag], { top: -6.3, half: 10.4, boxes: [mine, l, r, up, dn], soft: [name] }); assert.deepEqual([u.x, u.z], [0, -0.1]);
});
test('tags: one pushed away from its stack does not take the place over another', () => {
  // two garrisons one behind the other: the tag of the nearer must not stand over the further one, where it would be read as its
  const back = { x0: -1, x1: 1, z0: -1.7, z1: -0.2 }, mine = { x0: -1, x1: 1, z0: 0, z1: 1.5 };
  const [t] = spreadTags([{ x: 0, z: -0.1, w: 1.6, h: 0.8, own: mine }], { top: -6.3, half: 10.4, boxes: [back, mine] });
  assert.ok(t.z > back.z0, JSON.stringify(t));
});
test('tags: one that has stepped aside does not hop to and fro as the stacks creep along', () => {
  let was, hops = 0;
  for (let k = 0; k < 120; k++) { // a stack coming up from the south under another, past the point where left and right are equally near
    const other = { x0: -1.6 + k * 0.004, x1: 1.4 + k * 0.004, z0: -1.7, z1: -0.15 }, mine = { x0: -1, x1: 1, z0: 0, z1: 1.5 };
    const [t] = spreadTags([{ x: 0, z: -0.1, w: 1.6, h: 0.8, own: mine, was }], { top: -6.3, half: 10.4, boxes: [mine, other] });
    if (was && Math.hypot(t.x - was[0], t.z + 0.1 - was[1]) > 0.5) hops++;
    was = [t.x, t.z + 0.1];
  }
  assert.equal(hops, 0);
});
// The tags as the page lays them out: their real widths, and where the two cameras see them and the pieces on the table.
const CAMS = { phone: { y: 21.48, z: 9.99, tall: 1.45 }, pc: { y: 27.73, z: 15.46, tall: 1 } };
globalThis.CanvasRenderingContext2D = globalThis.CanvasRenderingContext2D || class { roundRect() {} };
const { chipSize } = await import('../src/textures.js');
function layTags(c, cam, sheet, was = new Map()) {
  const at = arrange(stacksOn(c)), seen = new Map([...at].filter(([, p]) => p.box).map(([k, p]) => [k, seenBox(p, cam)])), tags = [];
  const add = (id, word, key) => { const p = at.get(key), { w, h } = chipSize(word), H = cam.tall * 1.05 * 0.92 * (h / 124); if (p) tags.push({ id, x: p.x, z: p.top, w: H * (w / h) + 0.12, h: H, own: seen.get(key), key, was: was.get(id) }); };
  if (sheet === 'map') { let i = 0; for (const b of barrageTargets(c)) { const e = c.enemies.find((q) => q.id === b.target); add('t' + b.target, b.node ? NODES.find((n) => n.id === b.node).code : 'OWGK'[i++ % 4], b.node ? 'f' + b.node : e.state === 'fight' ? 'f' + e.at : 'e' + e.id); } } else for (const n of NODES) if (unitsAt(c, n.id).length) add('t' + n.id, n.code, 'o' + n.id);
  const out = spreadTags(tags, { top: -6.3, half: 10.4, boxes: [...seen.values()], cam });
  out.forEach((t) => was.set(t.id, [t.x - tags.find((q) => q.id === t.id).x, t.z - tags.find((q) => q.id === t.id).z]));
  return { out, seen };
}
const checkTags = (c, note, was) => {
  for (const [size, cam] of Object.entries(CAMS)) for (const sheet of ['map', 'roads']) {
    const { out, seen } = layTags(c, cam, sheet, was && (was[size + sheet] = was[size + sheet] || new Map())), as = out.map((t) => ({ ...t, ...tagSeen(t, cam) }));
    for (const t of as) for (const [key, b] of seen) assert.ok(covers(t, b) / ((b.x1 - b.x0) * (b.z1 - b.z0)) <= 0.15, `${note} ${size} ${sheet}: the tag of ${t.key} covers ${(100 * covers(t, b) / ((b.x1 - b.x0) * (b.z1 - b.z0))).toFixed(0)}% of ${key}`);
    as.forEach((a, i) => as.slice(i + 1).forEach((b) => assert.ok(covers(a, { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.h, z1: b.z }) < 0.02, `${note} ${size} ${sheet}: ${a.key} on ${b.key}`)));
  }
};
const covers = (t, b) => Math.max(0, Math.min(t.x + t.w / 2, b.x1) - Math.max(t.x - t.w / 2, b.x0)) * Math.max(0, Math.min(t.z, b.z1) - Math.max(t.z - t.h, b.z0));
const gap = (t, b) => Math.hypot(Math.max(0, b.x0 - t.x - t.w / 2, t.x - t.w / 2 - b.x1), Math.max(0, b.z0 - t.z, t.z - t.h - b.z1));
test('names: each town has its name on the map, clear of the pieces of a full garrison in it and in every other town, and of other names', () => {
  const c = quiet(); for (const n of NODES) for (const t of ['INF', 'TNK', 'AA']) addUnit(c, t, n.id, n.hq ? 'own' : 'foe');
  for (const [size, cam] of Object.entries(CAMS)) {
    const seen = [...arrange(stacksOn(c))].map(([key, p]) => [key, seenBox(p, cam)]), names = NODES.map((n) => [n.name, nameBox(n)]);
    for (const [name, b] of names) {
      assert.ok(b.x0 > -9.7 && b.x1 < 9.7 && b.z0 > -6.3 && b.z1 < 4.5, name + ' is on the sheet');
      for (const [key, s] of seen) assert.ok(!meet(b, s), `${size}: ${name} under ${key}`);
      for (const [other, o] of names) if (other !== name) assert.ok(!meet(b, o), `${name} and ${other}`);
    }
  }
});
test('names: the island is spelt one way wherever the campaign names it', () => {
  for (const f of ['campaign.js', 'campaignView.js', 'campaignReports.js', 'campaignBoard.js']) assert.doesNotMatch(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'), /Xander|XANDER (?!ISLE)/, f);
  assert.equal(NODES.find((n) => n.island).name, 'XANDER ISLE');
});
test('flags: one to each town, and none at Port Halden, which has its own on the headquarters', () => { assert.deepEqual(NODES.filter((n) => !flagAt(n)).map((n) => n.id), ['HQ']); });
test('tags: in a busy middle of the game no tag covers a piece, on either sheet, on a phone or a PC', () => {
  const c = quiet(); hold(c, 'DM', 'XR', 'QH', 'LY');
  for (const [n, us] of Object.entries({ HQ: 'INF TNK AA BMB', DM: 'INF INF TNK', XR: 'INF TNK TNK AA', QH: 'INF BOAT', LY: 'INF INF AA' })) for (const t of us.split(' ')) addUnit(c, t, n);
  for (const [gate, to, us, s] of [['KE', 'DM', 'TNK INF INF', 1.6], ['MA', 'XR', 'TNK TNK INF AA', 1.7], ['LY', null, 'TNK INF', 2.2]]) { const e = spawnColumn(c, gate, us.split(' ')); if (to) { e.line = routeLine(gate, to); e.from = gate; e.to = to; } e.s = s; }
  spawnBoats(c, 'QH', ['BOAT', 'INF']).s = 1.8;
  checkTags(c, 'mid-game');
  for (const [size, cam] of Object.entries(CAMS)) {
    const { out, seen } = layTags(c, cam, 'map'); // nor does it stand over the heads of a stack that is not its own
    for (const t of out) for (const [key, b] of seen) if (key !== t.key) { const q = tagSeen(t, cam).z, above = b.z0 - q; assert.ok(!(above > -0.01 && above < 0.4 && t.x > b.x0 && t.x < b.x1), `${size}: the tag of ${t.key} stands over ${key}`); }
  }
});
test('tags: nor at any moment of real campaigns', () => {
  let looked = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const c = createCampaign({ seed, cfg: { supplyBase: 0.8 } }), was = {}; let a = seed * 91; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 700 && !c.result; t += 0.5) {
      step(c, 0.5);
      if (r() < 0.3) request(c, TYPES[Math.floor(r() * 5)]);
      if (r() < 0.3) orderMove(c, NODES[Math.floor(r() * 9)].id, NODES[Math.floor(r() * 9)].id, null);
      if (t % 5 === 0) { looked++; checkTags(c, `seed ${seed} at ${t}`, was); }
    }
  }
  assert.ok(looked > 200, String(looked));
});
test('pieces: one for each arm present, always in the same order, however many units there are', () => {
  const c = quiet(); for (const t of ['BOAT', 'TNK', 'INF', 'TNK', 'AA', 'INF']) addUnit(c, t, 'HQ');
  assert.deepEqual(stacksOn(c).find((s) => s.key === 'oHQ').types.map((t) => [t.type, t.units.length]), [['INF', 2], ['TNK', 2], ['AA', 1], ['BOAT', 1]]);
});
test('pieces: with three arms in every town no two stacks touch', () => {
  const c = quiet(); for (const n of NODES) for (const t of ['INF', 'TNK', 'AA']) addUnit(c, t, n.id, n.hq ? 'own' : 'foe');
  assert.deepEqual(clashes(arrange(stacksOn(c))), []);
});
test('pieces: with all five arms in neighbouring towns no two stacks touch, and at Port Halden all five stand in one row', () => {
  const c = quiet(); hold(c, 'DM'); for (const n of ['HQ', 'DM', 'XR', 'OR', 'MA']) for (const t of TYPES) addUnit(c, t, n, ['HQ', 'DM'].includes(n) ? 'own' : 'foe');
  const at = arrange(stacksOn(c));
  assert.deepEqual(clashes(at), []);
  assert.equal(new Set(at.get('oHQ').slots.map((s) => s[1])).size, 1);
});
test('pieces: a column on its way through a town, or waiting outside it, does not cover the garrison', () => {
  for (const back of [2.5, 1.2, 0.6, 0.2, 0]) for (const waiting of [false, true]) {
    const c = quiet(), e = spawnColumn(c, 'LY', ['TNK', 'INF', 'AA']); e.s = e.line.len - back; e.waiting = waiting;
    assert.deepEqual(clashes(arrange(stacksOn(c))), [], `${back} ${waiting}`);
  }
});
test('pieces: every piece has a base of its own, with table showing between it and the next', () => {
  const c = quiet(); hold(c, 'DM'); for (const n of ['HQ', 'DM', 'XR', 'OR', 'MA']) for (const t of TYPES) addUnit(c, t, n, ['HQ', 'DM'].includes(n) ? 'own' : 'foe');
  for (const [key, p] of arrange(stacksOn(c))) p.slots.forEach(([x, z], i) => p.slots.slice(i + 1).forEach(([u, w]) => assert.ok(Math.abs(x - u) - BASE.w > 0.09 || Math.abs(z - w) - BASE.d > 0.09, `${key} ${x},${z} ${u},${w}`)));
});
const crowded = () => { const c = quiet(); hold(c, 'DM', 'QH'); for (const [n, k] of [['HQ', 5], ['DM', 5], ['XR', 4], ['QH', 4], ['OR', 3], ['MA', 5]]) for (const t of TYPES.slice(0, k)) addUnit(c, t, n, ['HQ', 'DM', 'QH'].includes(n) ? 'own' : 'foe'); return arrange(stacksOn(c)); };
test('counts: the plate sits in the middle of its own base, on the front edge, and is no wider than the base', () => {
  const [x, z] = plateOn(); assert.equal(x, 0); assert.ok(PLATE.w < BASE.w); assert.ok(z > BASE.d / 2 - 0.05 && z < BASE.d / 2 + 0.05 + 0.12);
});
test('counts: in the air the plate hangs on the near side of the bomber, whichever way it is flying', () => {
  for (const turn of [0, 0.7, 2, -2.4, Math.PI]) {
    const [x, z] = plateOn(turn), wx = x * Math.cos(turn) + z * Math.sin(turn), wz = -x * Math.sin(turn) + z * Math.cos(turn); // as three.js turns it about y
    assert.ok(Math.abs(wx) < 1e-9 && wz > 0.25, `${turn}: ${wx} ${wz}`);
  }
});
test('counts: no plate touches the base of another piece, nor another plate', () => {
  const box = ([x, z], w, d) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  for (const [key, p] of crowded()) p.slots.forEach(([x, z], i) => { const [px, pz] = plateOn(), a = box([x + px, z + pz], PLATE.w, PLATE.h); p.slots.forEach(([u, w], j) => { if (i !== j) assert.ok(!meet(a, box([u, w], BASE.w, BASE.d)) && !meet(a, box([u + px, w + pz], PLATE.w, PLATE.h)), `${key} ${i} ${j}`); }); });
});
test('pieces: whoever stands in the back row looks out between two of the front row, count and all', () => {
  let looked = 0;
  for (const [key, p] of crowded()) for (const [x, z] of p.slots) if (z < 0) { looked++; for (const [u, w] of p.slots) if (w === 0) assert.ok(Math.abs(x - u) > 0.4, `${key} ${x} behind ${u}`); }
  assert.ok(looked >= 5, String(looked));
});
const gunBox = { x0: BATTERY.x - BATTERY.w / 2, x1: BATTERY.x + BATTERY.w / 2, z0: BATTERY.z - PIECE * 0.81, z1: BATTERY.z + 0.2 };
test('battery: no stack stands on it, however full Port Halden is or whoever attacks it', () => {
  for (const [key, p] of crowded()) assert.ok(!meet(p.box, gunBox), key);
  const c = quiet(); for (const t of TYPES) addUnit(c, t, 'HQ'); for (const [gate, back] of [['LY', 0.4], ['KE', 0.8]]) { const e = spawnColumn(c, gate, TYPES.slice(0, 3)); e.s = e.line.len - back; }
  for (const [key, p] of arrange(stacksOn(c))) assert.ok(!meet(p.box, gunBox), key);
});
test('battery: it is wider than any piece, and shorter than two', () => { assert.ok(BATTERY.w > PIECE * 1.25 && BATTERY.w < PIECE * 2); });
test('battery: a shell leaves from the painted muzzle, off the table and up the leaning figure from its feet', () => {
  const [x, y, z] = onPiece(0.7, 1); assert.equal(x, 0.7); assert.ok(y > 0.5 && y < 1); assert.ok(z < -0.5 && z > -1);
  assert.ok(onPiece(0, 0)[1] < 0.1);
});
test('battery: it stands still until it has fired, jumps back as it fires, and comes to rest where it was', () => {
  for (const still of [undefined, 0, 1]) { const [x, tilt] = kickBack(still); assert.ok(Math.abs(x) < 1e-9 && Math.abs(tilt) < 1e-9, String(still)); }
  assert.ok(kickBack(0.5)[0] < -0.04 && kickBack(0.5)[1] > 0);
});
test('pieces: a shadow starts at the feet and is thrown away from the desk lamp, to the right and toward the player', () => {
  const [bl, br, tr, tl] = shadowOn(0), top = -PIECE * Math.sin(0.95); // where the top of the leaning piece is, seen from above
  assert.ok(Math.abs(br[0] - bl[0] - PIECE) < 1e-9 && bl[1] === br[1], 'as wide as the piece, along its feet');
  assert.ok(tl[0] - bl[0] > PIECE * 0.4 && tr[0] - br[0] > PIECE * 0.4, 'to the right'); assert.ok(tl[1] > top + 0.2, 'nearer than the piece itself');
  const long = Math.hypot(tl[0] - bl[0], tl[1] - bl[1]) / PIECE; assert.ok(long > 0.6 && long < 0.85, String(long));
});
test('pieces: the shadow of a piece held off the table has left its feet', () => {
  const [low] = shadowOn(0), [high] = shadowOn(0.25); assert.ok(high[0] > low[0] && high[1] < low[1]);
});
test('pieces: in a fight ours stand to the left of theirs', () => {
  const c = quiet(); addUnit(c, 'TNK', 'DM'); const at = arrange(stacksOn(c));
  assert.ok(at.get('oDM').box.x1 <= at.get('fDM').box.x0 + 0.02);
});
test('pieces: nothing touches at any moment of real campaigns', () => {
  let looked = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const c = createCampaign({ seed, cfg: { supplyBase: 0.8 } }); let a = seed * 77; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 700 && !c.result; t += 0.5) {
      step(c, 0.5);
      if (r() < 0.3) request(c, TYPES[Math.floor(r() * 5)]);
      if (r() < 0.3) orderMove(c, NODES[Math.floor(r() * 9)].id, NODES[Math.floor(r() * 9)].id, null);
      if (t % 5 === 0) { looked++; assert.deepEqual(clashes(arrange(stacksOn(c))), [], `seed ${seed} at ${t}`); }
    }
  }
  assert.ok(looked > 200);
});

// ---- field reports
const line = (r) => [r.t, r.s].filter(Boolean).join(' · ');
test('reports name what beat what', () => {
  const c = quiet();
  assert.equal(line(reportFor({ type: 'garrison-broken', side: 'foe', node: 'KE', by: 'TNK', on: 'INF' }, c)), 'OUR TANKS BROKE THE INFANTRY AT ZELLEN · NOW SEND INFANTRY TO TAKE IT');
  assert.equal(line(reportFor({ type: 'stack-lost', side: 'own', kind: 'garrison', node: 'HQ', by: 'TNK', on: 'INF' }, c)), 'TANKS BROKE OUR INFANTRY AT PORT HALDEN · BOMBERS BEAT TANKS');
  assert.equal(line(reportFor({ type: 'raid-bomb', side: 'foe', node: 'LY', gone: false, on: 'TNK', kills: ['TNK'] }, c)), 'NO A.A. AT LYSE: BOMBERS GOT THROUGH · THEY HIT OUR TANKS');
  addUnit(c, 'AA', 'LY');
  assert.match(line(reportFor({ type: 'raid-bomb', side: 'foe', node: 'LY', gone: false, on: 'TNK', kills: [] }, c)), /^BOMBERS GOT PAST THE GUNS AT LYSE/);
});
test('reports say why an empty town fell', () => {
  assert.equal(line(reportFor({ type: 'town-lost', side: 'own', node: 'DM', empty: true, by: 'INF', on: null }, quiet())), 'BELMOOR LOST · IT STOOD EMPTY · ENEMY INFANTRY WALKED IN');
});
test('reports: a town changing hands makes one report, not two; an attack of ours that fails is still reported', () => {
  const c = quiet(), broken = { type: 'garrison-broken', side: 'foe', node: 'DM', by: 'TNK', on: 'INF' }, lost = { type: 'stack-lost', side: 'own', kind: 'garrison', node: 'XR', by: 'TNK', on: 'INF' };
  assert.equal(reportFor(broken, c, { batch: [broken, { type: 'capture', node: 'DM' }] }), null);
  assert.equal(reportFor(lost, c, { batch: [lost, { type: 'town-lost', node: 'XR' }] }), null);
  assert.equal(reportFor(lost, c, { batch: [lost] }).t, 'TANKS BROKE OUR INFANTRY AT CROSS HOLLOW');
});
test('reports: whether A.A. guns were there is judged from before the bombing, and Port Halden bombed is one report', () => {
  const c = quiet(), bomb = { type: 'raid-bomb', side: 'foe', id: 4, node: 'LY', gone: false, on: 'AA', kills: ['AA'] };
  assert.match(reportFor(bomb, c).t, /^BOMBERS GOT PAST THE GUNS/);
  const batch = [{ ...bomb, node: 'HQ' }, { type: 'hq-hit', kind: 'raid', id: 4, n: 1 }];
  assert.equal(reportFor(batch[0], c, { batch }), null);
  assert.equal(reportFor(batch[1], c, { batch }).s, '1 BOMBER GOT PAST THE GUNS · 1 STRENGTH LOST');
  assert.equal(reportFor(batch[1], c, { batch: [{ ...batch[0], kills: [] }, batch[1]] }).s, 'NO A.A.: 1 BOMBER GOT THROUGH · 1 STRENGTH LOST');
});
test('reports: a gateway counts with infantry in it, however few', () => {
  const s = reportFor({ type: 'capture', node: 'KE', gate: true, beat: { by: 'TNK', on: 'INF' } }, quiet()).s;
  assert.match(s, /KEEP INFANTRY IN IT/); assert.doesNotMatch(s, /THREE/);
});
test('dispatches: reports that come together are shown one after another, none lost', () => {
  const d = new Dispatches({ gap: 2 });
  for (const t of ['A', 'B', 'C']) d.push({ t }, 0);
  assert.deepEqual([d.next(0)?.t, d.next(1), d.next(2)?.t, d.next(4)?.t, d.next(6)], ['A', null, 'B', 'C', null]);
});
test('dispatches: a lesson is taught when it is shown, not when it is written; one that is crowded out will be told again', () => {
  const d = new Dispatches({ gap: 2, keep: 2 });
  d.push({ t: 'first', big: true }, 0); d.push({ t: 'lesson', lesson: 'x' }, 0);
  assert.equal(d.known.has('x'), true, 'not written twice while it waits');
  d.push({ t: 'second', big: true }, 0);
  assert.equal(d.known.has('x'), false, 'crowded out, so still to be told');
  d.next(0); d.push({ t: 'lesson', lesson: 'x' }, 5); d.next(5); assert.equal(d.next(7).t, 'lesson');
  assert.equal(d.known.has('x'), true);
});
test('dispatches: small news goes stale, great news does not, and the same words do not queue twice', () => {
  const d = new Dispatches({ gap: 1, stale: 10 });
  d.push({ t: 'small' }, 0); d.push({ t: 'great', big: true }, 0); d.push({ t: 'great', big: true }, 1);
  assert.equal(d.next(20).t, 'great'); assert.equal(d.next(30), null);
});
test('reports: a first strike carries the lesson to be told, and knows when it has been', () => {
  const ev = { type: 'strike', side: 'own', node: 'LY', gone: false, on: 'TNK' };
  assert.equal(reportFor(ev, quiet()).lesson, 'answer');
  assert.equal(reportFor(ev, quiet(), { taught: new Set(['answer']) }).lesson, undefined);
  assert.match(reportFor(ev, quiet()).s, /FIRE BACK ONCE/);
});
test('reports fit the slip below the map on a phone, whatever happened wherever', () => {
  const c = quiet(), arms = [null, ...TYPES], long = [];
  for (const own of [false, true]) {
    for (const n of NODES) c.nodes[n.id].owner = own ? 'own' : 'enemy';
    for (const n of [...NODES.map((q) => q.id), null]) for (const by of [...arms, 'GUN']) for (const on of arms) for (const kind of ['garrison', 'group', 'flight', 'column', 'boats', 'raid']) for (const type of ['garrison-broken', 'stack-lost', 'enemy-destroyed', 'raid-bomb', 'strike', 'capture', 'town-lost', 'hq-hit', 'landed', 'spawn', 'barrage-miss', 'fight-start', 'reinforced', 'hold-start', 'hold-broken', 'move', 'unit-lost']) for (const flag of [false, true]) {
      if (!n && ['garrison-broken', 'raid-bomb', 'capture', 'town-lost', 'landed', 'spawn', 'reinforced', 'move'].includes(type)) continue;
      const r = reportFor({ type, kind, node: n, gate: type === 'capture' ? flag : GATES[n] ? n : 'KE', by, on, beat: { by, on }, empty: flag, n: 3, lost: 5, from: n, auto: flag, flight: 4, down: 2, units: ['BMB', 'BMB', 'BMB'], side: 'own', id: flag ? 1 : undefined, gone: flag, relief: flag, kills: [] }, c, { taught: new Set(), brief: true });
      if (r) { assert.ok(!/undefined|null/.test(line(r)), line(r)); if (r.t.length > R.FITS.t || (r.s || '').length > R.FITS.s) long.push(line(r)); }
    }
  }
  assert.deepEqual([...new Set(long)], []);
});

// ---- the words must be true of the rules
test('a real raid on Port Halden: the report names the bombers that got through and the strength it cost', () => {
  for (const [guns, n, want] of [[0, 2, 'NO A.A.: 2 BOMBERS GOT THROUGH · 2 STRENGTH LOST'], [1, 3, '2 BOMBERS GOT PAST THE GUNS · 2 STRENGTH LOST']]) {
    const c = quiet(), before = c.hqHp; for (let i = 0; i < guns; i++) addUnit(c, 'AA', 'HQ');
    spawnRaid(c, 'HQ', n);
    let hit = null;
    for (let t = 0; t < 60 && !hit; t += 0.1) { const batch = step(c, 0.1), ev = batch.find((e) => e.type === 'hq-hit'); if (ev) hit = reportFor(ev, c, { batch }); }
    assert.equal(hit.t, 'PORT HALDEN BOMBED'); assert.equal(hit.s, want);
    assert.equal(before - c.hqHp, Number(want.match(/(\d) STRENGTH/)[1]));
  }
});
test('reports: "fire back once" is never said of A.A. guns, which fire all the while', () => {
  const hit = (on, taught = new Set()) => reportFor({ type: 'strike', side: 'own', node: 'LY', gone: false, on }, quiet(), { taught });
  assert.match(hit('INF').s, /FIRE BACK ONCE · A\.A\. ALL THE WHILE/);
  assert.doesNotMatch(hit('AA').s, /ONCE/); assert.match(hit('AA').s, /AS LONG AS WE ARE IN RANGE/);
  assert.notEqual(hit('AA').lesson, 'answer', 'the other lesson is still to be told');
  assert.equal(hit('AA', new Set([hit('AA').lesson])).s, undefined);
});
test('refusals: a full town is full of anything but bombers', () => {
  for (const s of [R.refusedMove('full'), R.refusedRequest('full')]) { assert.match(s, /SIX/); assert.match(s, /BOMBERS/); }
  assert.equal(DEFAULTS.stackMax, 6);
  for (const why of ['full', 'no-units', 'range', 'rearming', 'not-connected', 'over', 'anything']) assert.ok(R.refusedMove(why).length <= R.FITS.s);
  for (const why of ['supply', 'limit', 'full']) assert.ok(R.refusedRequest(why).length <= R.FITS.s);
});
test('the foot of the form: six to a town without bombers, the army limit, and all that the blockade costs', () => {
  const c = quiet(), blocked = R.formFoot(c, 7);
  assert.match(blocked.foot.join(' '), /[Ss]ix units to a town, not counting bombers/);
  assert.match(blocked.foot.join(' '), /fire back once; A\.A\. guns fire all the while/);
  assert.ok(blocked.warn.includes(`Army 7 of ${unitCap(c)}`)); assert.match(blocked.warn, /BLOCKADED: less supply, army limit cut by 5/); assert.equal(blocked.alarm, true);
  const cut = unitCap(c); hold(c, 'XI');
  assert.equal(unitCap(c) - DEFAULTS.unitPerTown - cut, 5, 'the engine agrees');
  assert.doesNotMatch(R.formFoot(c, 7).warn, /BLOCKADE/); assert.equal(R.formFoot(c, 7).alarm, false);
});
test('the order line says which moving stacks can be bombed whenever bombers are in the selection, whatever else is', () => {
  const n = { what: 'ALL', n: [2, 2], bombs: true, open: true, rearm: 0, cycle: true };
  for (const what of ['ALL', 'HALF', 'BOMBERS']) assert.match(R.selLine({ ...n, what, chase: true }), /THE 3 NEAREST PORT HALDEN/);
  assert.doesNotMatch(R.selLine({ ...n, chase: false }), /NEAREST/);
  assert.match(R.selLine({ ...n, chase: true, rearm: 9 }), /REARMING 9/);
});
test('nightfall: the briefing and the end card state the rule the engine plays by', () => {
  assert.deepEqual([DEFAULTS.nightGates, DEFAULTS.nightTowns], [4, 5]);
  const win = R.BRIEF[R.BRIEF.length - 1].x;
  assert.match(win, /infantry in each/); assert.match(win, /60 seconds/); assert.match(win, /nightfall/); assert.match(win, /all four/); assert.match(win, /five towns/); assert.match(win, /day is lost/);
  for (const result of ['win', 'lose']) { const s = R.nightLine(result); assert.match(s, /all four gateways/); assert.match(s, /infantry in each/); assert.match(s, /five towns/); }
  assert.match(R.nightLine('lose'), /needed/); assert.doesNotMatch(R.nightLine('win'), /needed/);
});
// play the briefing: do: what the player has done by now
const briefing = () => { const b = { step: 0, left: 0, sent: false }; return { b, at: () => (b.step < R.BRIEF.length ? R.BRIEF[b.step].t : 'over'), tick(c, dt = 0) { b.left -= dt; while (b.step < R.BRIEF.length && R.briefDone(b, c)) { b.step++; b.left = R.BRIEF[b.step]?.secs || 0; } } }; };
test('briefing: a player who sends the troops early is not told to send them again, wherever they are by then', () => {
  const c = quiet(), g = briefing(); c.stats.requested = 3; g.tick(c);
  assert.equal(g.at(), 'KNOW YOUR ARMS');
  g.b.sent = true; // sent, and since arrived: no stack is on the road
  g.tick(c, 60);
  assert.equal(g.at(), 'TAKE THE TOWN');
});
test('briefing: a player who sends fewer than three is moved on, and every step passes over what is already done', () => {
  const c = quiet(), g = briefing(); c.stats.requested = 1; g.tick(c); assert.equal(g.at(), 'REQUEST TROOPS');
  g.b.sent = true; g.tick(c); assert.equal(g.at(), 'KNOW YOUR ARMS');
  c.stats.captures = 1; c.stats.shots = 1; g.tick(c, 60); assert.equal(g.at(), 'WIN THE MAP');
  const d = quiet(), h = briefing(); d.stats.captures = 1; h.tick(d); h.tick(d, 60); assert.equal(h.at(), 'CALL THE BARRAGE');
});
test('briefing: it does not claim the enemy is moving before the enemy moves', () => {
  for (const s of R.BRIEF) assert.doesNotMatch(s.x, /enemy is moving/i);
});
test('dispatches: a report cut short by a word from the desk is shown again, and its lesson is not counted as told until then', () => {
  const d = new Dispatches({ gap: 2.6 });
  d.push({ t: 'lesson', lesson: 'x' }, 0); d.push({ t: 'after' }, 0);
  assert.equal(d.next(0).t, 'lesson');
  d.interrupt(1); // ORDER REFUSED goes up in its place
  assert.equal(d.told.has('x'), false); assert.equal(d.known.has('x'), true, 'waiting, so not written twice');
  assert.equal(d.next(2), null, 'the word from the desk has its own time');
  assert.equal(d.next(3.7).t, 'lesson'); assert.equal(d.told.has('x'), true);
  assert.equal(d.next(6.4).t, 'after');
});
test('dispatches: a report that has had its time is not shown again', () => {
  const d = new Dispatches({ gap: 2 });
  d.push({ t: 'a', lesson: 'x' }, 0); d.next(0); d.interrupt(2.5);
  assert.equal(d.told.has('x'), true); assert.equal(d.next(10), null);
  d.interrupt(11); d.interrupt(11.5); assert.equal(d.next(20), null);
});

// ---- what the player is told of an attack, the last stand, a defeat, and the rules met on the way
const hear = (d, c, batch, now) => { for (const ev of batch) { const r = reportFor(ev, c, { taught: d.known, batch }); if (r) d.push(r, now); } };
const allGates = () => { const c = quiet(); c.cfg.columns = true; for (const g of Object.keys(GATES)) { hold(c, g); addUnit(c, 'INF', g); } c.started = true; return c; };
test('the last stand is announced first and is not pushed out by the counter-attacks it brings, nor followed by one report for each', () => {
  const c = allGates(), d = new Dispatches({ gap: 2.6 }), shown = [];
  for (const t of ['LYSE TAKEN', 'ZELLEN TAKEN', 'YARMSBY TAKEN', 'PERLENBURG TAKEN']) d.push({ t, big: true }, 0); // the queue is full already
  for (let t = 0; t < 12; t += 0.1) { hear(d, c, step(c, 0.1), t); const r = d.next(t); if (r) shown.push(r); }
  assert.equal(c.enemies.length, 4, 'four columns did come');
  assert.equal(shown[0]?.t, 'ALL FOUR GATEWAYS HELD'); assert.match(shown[0].s, /HOLD 60 SECONDS/);
  assert.equal(shown.filter((r) => /COUNTER-ATTACK/.test(r.t)).length, 0);
});
test('a counter-attack on a single gateway is still reported', () => {
  const ev = { type: 'spawn', side: 'foe', kind: 'column', gate: 'LY', relief: true };
  assert.equal(reportFor(ev, quiet(), { batch: [ev] }).t, 'COUNTER-ATTACK ON LYSE');
});
test('dispatches: news marked top goes to the head of the queue, and no other news pushes it out', () => {
  const d = new Dispatches({ gap: 1, keep: 3 });
  d.push({ t: 'a', big: true }, 0); d.push({ t: 'b' }, 0); d.push({ t: 'T1', big: true, top: true }, 0); d.push({ t: 'T2', big: true, top: true }, 0);
  for (const t of ['c', 'e', 'f', 'g']) d.push({ t, big: true }, 0);
  assert.deepEqual([0, 1, 2, 3].map((n) => d.next(n)?.t), ['T1', 'T2', 'g', undefined]);
});
test('a town of ours under attack is named on the order line, with what attacks it; the port comes first, then a gateway', () => {
  const c = quiet(); assert.equal(R.attackLine(c), '');
  hold(c, 'XR', 'LY'); for (const n of ['XR', 'LY', 'HQ']) addUnit(c, 'INF', n);
  const at = (node, list) => { const e = spawnColumn(c, 'LY', list); e.state = 'fight'; e.at = node; e.pin = 1e9; };
  at('XR', ['TNK']); assert.equal(R.attackLine(c), 'CROSS HOLLOW UNDER ATTACK BY TANKS');
  at('LY', ['INF', 'TNK']); assert.equal(R.attackLine(c), 'LYSE UNDER ATTACK BY INFANTRY, TANKS');
  c.enemies = c.enemies.filter((e) => e.at !== 'LY');
  at('HQ', ['AA', 'INF', 'TNK', 'TNK']); assert.equal(R.attackLine(c), 'PORT HALDEN UNDER ATTACK BY INFANTRY, TANKS, A.A. GUNS');
  c.holdFor = 18.2; assert.equal(R.attackLine(c), 'HOLD 42 SECONDS · PORT HALDEN UNDER ATTACK BY INFANTRY, TANKS, A.A. GUNS', 'the countdown stays in sight');
});
test('when the port and gateways, or several gateways, are attacked at once the order line names every one of them', () => {
  const c = quiet(), gates = Object.keys(GATES); hold(c, 'XR', 'DM', ...gates); for (const n of ['HQ', 'XR', 'DM', ...gates]) addUnit(c, 'INF', n);
  const at = (node) => { const e = spawnColumn(c, 'LY', ['TNK']); e.state = 'fight'; e.at = node; e.pin = 1e9; };
  at('XR'); at('DM'); assert.equal(R.attackLine(c), 'BELMOOR, CROSS HOLLOW UNDER ATTACK');
  at('LY'); assert.equal(R.attackLine(c), 'LYSE UNDER ATTACK BY TANKS', 'a gateway matters more than they do');
  at('KE'); assert.equal(R.attackLine(c), 'LYSE, ZELLEN UNDER ATTACK');
  at('HQ'); at('OR'); at('MA'); c.holdFor = 18.2;
  assert.equal(R.attackLine(c), 'HOLD 42 SECONDS · PORT HALDEN, LYSE, ZELLEN, YARMSBY, PERLENBURG UNDER ATTACK');
});
test('when the line is broken the player is told first, and told that the count starts again', () => {
  const c = allGates(), d = new Dispatches({ gap: 2.6 }), gone = c.units.find((u) => u.side === 'own' && u.node === 'KE'); c.cfg.columns = false;
  run2(c, 20); assert.ok(c.holdFor > 19); gone.type = 'TNK';
  for (const t of ['LYSE LOST', 'BELMOOR LOST', 'CROSS HOLLOW LOST', 'PORT HALDEN BOMBED']) d.push({ t, big: true }, 0); // the queue is full already
  hear(d, c, step(c, 0.1), 0);
  assert.equal(line(d.next(0)), 'THE LINE IS BROKEN AT ZELLEN · THE 60 SECONDS START AGAIN · INFANTRY IN ALL FOUR');
  gone.type = 'INF'; step(c, 0.1); assert.ok(c.holdFor < 0.2, 'and so they do');
});
test('part of a flight shot down is reported, with how many are gone; a flight wholly lost makes only the one report', () => {
  const fly = (n, hp) => { // bombers sent from the port over the guns of Belmoor
    const c = quiet(), us = Array.from({ length: n }, () => addUnit(c, 'BMB', 'HQ')); us.forEach((u, i) => { if (hp[i]) u.hp = hp[i]; });
    c.units = c.units.filter((u) => u.node !== 'DM'); for (const t of ['AA', 'INF']) addUnit(c, t, 'DM', 'foe');
    orderMove(c, 'HQ', 'DM'); const said = [];
    for (let t = 0; t < 40; t += 0.1) { const batch = step(c, 0.1); for (const ev of batch) if (ev.type === 'unit-lost' || ev.type === 'stack-lost') { const r = reportFor(ev, c, { batch }); if (r) said.push(line(r)); } }
    return said;
  };
  assert.deepEqual(fly(2, [0.1, 1e3]), ['A.A. GUNS SHOT DOWN 1 OF OUR BOMBERS · INFANTRY BEAT A.A. GUNS']);
  assert.deepEqual(fly(3, [0.1, 0.1, 1e3]).map((s) => s.split(' · ')[0]), ['A.A. GUNS SHOT DOWN 1 OF OUR BOMBERS', 'A.A. GUNS SHOT DOWN 2 OF OUR BOMBERS']);
  assert.deepEqual(fly(1, [0.1]).map((s) => s.split(' · ')[0]), ['A.A. GUNS SHOT DOWN OUR BOMBERS']);
  const c = quiet(), one = { type: 'unit-lost', side: 'own', unit: 'BMB', by: 'INF', flight: 9, down: 1 }, two = { ...one, down: 2 };
  assert.equal(reportFor(one, c, { batch: [one, two] }), null, 'two in one volley: the second speaks for both');
  assert.equal(line(reportFor(two, c, { batch: [one, two] })), 'INFANTRY SHOT DOWN 2 OF OUR BOMBERS');
  assert.equal(reportFor(two, c, { batch: [two, { type: 'stack-lost', kind: 'flight', id: 9 }] }), null);
  assert.equal(reportFor({ ...one, flight: undefined }, c), null, 'lost on the ground, with their town');
});
test('the first strike flown unasked teaches that a keyed one hits harder, by as much as it does', () => {
  const ev = { type: 'strike', side: 'own', node: 'LY', gone: false, on: 'TNK', auto: true }, r = reportFor(ev, quiet());
  assert.equal(line(r), 'OUR BOMBERS HIT THE TANKS AT LYSE · STRIKES YOU KEY YOURSELF HIT 1.5 TIMES AS HARD'); assert.equal(DEFAULTS.keyed, 1.5);
  assert.equal(reportFor(ev, quiet(), { taught: new Set([r.lesson]) }).lesson, 'answer', 'then the next lesson');
  assert.equal(reportFor({ ...ev, auto: false }, quiet()).lesson, 'answer');
});
test('a raid: the guns are said to meet it only when there are enough of them, and that is when none gets through', () => {
  for (const [guns, n, want] of [[1, 1, '1 BOMBER MAKING FOR PORT HALDEN · OUR A.A. GUNS WILL MEET THEM'], [3, 3, '3 BOMBERS MAKING FOR PORT HALDEN · OUR A.A. GUNS WILL MEET THEM'], [1, 3, '3 BOMBERS MAKING FOR PORT HALDEN · ONLY 1 A.A. GUN THERE · EACH STOPS ABOUT ONE'], [2, 3, '3 BOMBERS MAKING FOR PORT HALDEN · ONLY 2 A.A. GUNS THERE · EACH STOPS ABOUT ONE'], [0, 2, '2 BOMBERS MAKING FOR PORT HALDEN · NO A.A. GUNS THERE']]) {
    const c = quiet(); for (let i = 0; i < guns; i++) addUnit(c, 'AA', 'HQ'); spawnRaid(c, 'HQ', n);
    const said = reportFor(step(c, 0.1).find((q) => q.type === 'spawn'), c, { taught: new Set(['air']) });
    assert.equal(line(said), want);
    let through = 0; for (let t = 0; t < 60; t += 0.1) for (const q of step(c, 0.1)) if (q.type === 'hq-hit') through = q.n;
    assert.equal(through, Math.max(0, n - guns), `${guns} guns, ${n} bombers`);
  }
});
test('a raid: only A.A. guns are counted against it, whoever else stands there', () => {
  const said = (...us) => { const c = quiet(); for (const t of us) addUnit(c, t, 'HQ'); spawnRaid(c, 'HQ', 2); return reportFor(step(c, 0.1).find((q) => q.type === 'spawn'), c, { taught: new Set(['air']) }).s; };
  assert.equal(said('INF', 'TNK', 'BMB', 'BOAT'), 'NO A.A. GUNS THERE'); assert.equal(said('INF', 'INF', 'TNK', 'AA'), 'ONLY 1 A.A. GUN THERE · EACH STOPS ABOUT ONE'); assert.equal(said('AA', 'INF', 'AA'), 'OUR A.A. GUNS WILL MEET THEM');
});
test('when the line is broken the report names the gateway that gave way, or each of them', () => {
  const broken = (...ids) => { const c = allGates(); for (const id of ids) c.units.find((u) => u.side === 'own' && u.node === id).type = 'TNK'; return reportFor({ type: 'hold-broken' }, c).t; };
  assert.equal(broken('MA'), 'THE LINE IS BROKEN AT PERLENBURG'); assert.equal(broken('KE', 'LY').split(' AT ')[1].split(', ').sort().join(), 'LYSE,ZELLEN');
  const c = allGates(); c.nodes.OR.owner = 'enemy'; assert.equal(reportFor({ type: 'hold-broken' }, c).t, 'THE LINE IS BROKEN AT YARMSBY');
  assert.ok(broken('KE', 'OR', 'MA', 'LY').length <= R.FITS.t);
});
test('a report comes down by the clock of the game, however fast or slow that runs, and with a new game', () => {
  const s = new R.Slip(); assert.equal(s.due(5), false, 'nothing is up');
  s.up(10, 5); assert.equal(s.due(14.9), false); assert.equal(s.due(15), true);
  s.down(); assert.equal(s.due(99), false);
  s.up(1, 0.9); assert.equal(s.due(3.5), false, 'no report is shorter than it takes to read'); assert.equal(s.due(3.6), true);
  s.up(500, 5); assert.equal(s.due(0.1), true, 'the clock has been put back to nought');
});
test('our own attack on an enemy town is not called an attack on us', () => {
  const c = quiet(); addUnit(c, 'INF', 'DM'); run2(c, 1); assert.equal(R.attackLine(c), '');
});
const run2 = (c, secs) => { const out = []; for (let t = 0; t < secs; t += 0.1) out.push(...step(c, 0.1)); return out; };
test('an attack on Port Halden is reported at once; on another town only while the briefing has the order line', () => {
  const start = (node, brief) => { const c = quiet(); hold(c, node); addUnit(c, 'TNK', node); const e = spawnColumn(c, 'LY', ['TNK', 'INF']); e.to = node; e.s = e.line.len; const batch = run2(c, 0.3), ev = batch.find((q) => q.type === 'fight-start'); return reportFor(ev, c, { batch, brief }); };
  const port = start('HQ', false); assert.equal(line(port), 'PORT HALDEN UNDER ATTACK · BY INFANTRY, TANKS'); assert.equal(port.top, true);
  assert.equal(start('LY', false), null);
  assert.equal(line(start('LY', true)), 'LYSE UNDER ATTACK · BY INFANTRY, TANKS');
});
test('our troops joining a fight at the port do not set off the warning again', () => {
  const c = quiet(); addUnit(c, 'TNK', 'HQ');
  assert.equal(reportFor({ type: 'fight-start', node: 'HQ' }, c, { taught: new Set(['dig']) }), null);
});
test('rules told once, where they are met: infantry dig in', () => {
  const c = quiet(); addUnit(c, 'TNK', 'HQ'); orderMove(c, 'HQ', 'DM');
  let ev; for (let t = 0; t < 60 && !ev; t += 0.1) ev = step(c, 0.1).find((q) => q.type === 'fight-start');
  const r = reportFor(ev, c); assert.equal(line(r), 'THE INFANTRY AT BELMOOR ARE DUG IN · HOLDING A TOWN THEY TAKE ABOUT HALF THE DAMAGE');
  assert.ok(Math.abs(DEFAULTS.dugIn - 0.5) < 0.06, 'and so they do');
  assert.equal(reportFor(ev, c, { taught: new Set([r.lesson]) }), null);
  hold(c, 'LY'); addUnit(c, 'INF', 'LY'); assert.match(reportFor({ type: 'fight-start', node: 'LY', id: 5 }, c).t, /^OUR INFANTRY AT LYSE ARE DUG IN/);
  const d = quiet(); hold(d, 'LY'); addUnit(d, 'TNK', 'LY'); assert.equal(reportFor({ type: 'fight-start', node: 'LY', id: 5 }, d), null, 'tanks do not');
});
test('rules told once, where they are met: a garrison left alone fills up again', () => {
  const c = quiet(); c.units.splice(c.units.findIndex((u) => u.node === 'DM'), 1);
  const ev = run2(c, 50).find((q) => q.type === 'reinforced'), r = reportFor(ev, c);
  assert.equal(line(r), 'THE GARRISON AT BELMOOR IS FILLING UP · LEFT ALONE IT IS FULL AGAIN IN 45 SECONDS'); assert.equal(DEFAULTS.garrisonRegen, 45);
  assert.equal(reportFor(ev, c, { taught: new Set([r.lesson]) }), null);
});
test('rules told once, where they are met: units heal in our towns', () => {
  const c = quiet(); hold(c, 'LY'); const u = addUnit(c, 'TNK', 'LY'), ev = { type: 'enemy-destroyed', kind: 'column', node: 'LY', by: 'TNK', on: 'INF' };
  assert.equal(reportFor(ev, c).s, undefined, 'no one is hurt');
  u.hp = 3; const r = reportFor(ev, c); assert.equal(r.s, 'HURT UNITS HEAL IN OUR TOWNS BETWEEN FIGHTS');
  assert.equal(reportFor(ev, c, { taught: new Set([r.lesson]) }).s, undefined);
  run2(c, 10); assert.ok(u.hp > 3.4, 'and so they do');
  const d = quiet(); addUnit(d, 'TNK', 'DM').hp = 3; assert.equal(reportFor({ ...ev, node: 'DM' }, d).s, undefined, 'not in a town that is not ours');
});
test('rules told once, where they are met: bombers guard their town; the form says so too', () => {
  const c = quiet(); hold(c, 'LY'); addUnit(c, 'BMB', 'LY'); addUnit(c, 'INF', 'LY'); const e = spawnColumn(c, 'LY', ['TNK']); e.s = e.line.len;
  const ev = run2(c, 0.3).find((q) => q.type === 'move'), r = reportFor(ev, c);
  assert.equal(line(r), 'OUR BOMBERS AT LYSE FLY UNASKED · THEY BOMB WHAT COMES NEAR, BUT NOT PAST A.A. GUNS');
  assert.equal(reportFor(ev, c, { taught: new Set([r.lesson]) }), null);
  assert.equal(reportFor({ ...ev, auto: undefined }, c), null, 'an order of the player\'s needs no report');
  assert.match(R.ARM_NOTE.BMB, /guard/); assert.deepEqual(Object.keys(R.ARM_NOTE).sort(), TYPES.slice().sort());
});
test('a column or boats reaching the port: the report says what it cost', () => {
  for (const [kind, want] of [['column', 'NO ONE STOPPED THE COLUMN · 3 STRENGTH LOST'], ['boats', '3 STRENGTH LOST · BOATS SAIL FROM XANDER ISLE']]) assert.equal(reportFor({ type: 'hq-hit', kind, by: 'INF', on: 'HQ', lost: 3 }, quiet()).s, want);
});
test('the end card says what took the port, the worst first', () => {
  const c = quiet(); c.result = 'lose'; c.reason = 'hq'; c.stats.portLost = { column: 3, raid: 5, boats: 2 };
  assert.equal(R.fallLine(c), 'Port Halden fell: 5 strength lost to bombers, 3 to columns, 2 to boats');
  c.stats.portLost = { boats: 10 }; assert.equal(R.fallLine(c), 'Port Halden fell: 10 strength lost to boats');
  c.reason = 'nightfall'; assert.equal(R.fallLine(c), '', 'the nightfall rule is the cause then');
});
test('briefing: it is taking a town that wakes the enemy, said so that it cannot be read as losing one', () => {
  const s = R.BRIEF.find((b) => b.t === 'CALL THE BARRAGE').x; assert.match(s, /^Take a town and the enemy wakes/); assert.doesNotMatch(s, /[Ll]osing/);
});
