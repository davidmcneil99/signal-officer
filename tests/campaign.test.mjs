import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MORSE } from '../src/morse.js';
import * as C from '../src/campaign.js';

const {
  NODES, GATES, REQ_CODE, TYPES, UNIT, VS, GARRISON, LEVELS, seaNeighbours, neighbours, edgeLine, unitCap, canHalve, moveOptions, halfOf, captureProgress,
  createCampaign, step, request, orderMove, unitsAt, addUnit, spawnColumn, spawnRaid, spawnBoats, reachable, enemyUV, enemyUnits, supplyRate, fightsNow,
  barrageReady, barrageFire, barrageHit, barrageTargets, strikeOptions, flightUV, canRequest, canMove, orderParts,
} = C;

// ---- helpers
const quiet = (extra = {}) => createCampaign({ seed: 7, cfg: { columns: false, raids: false, ships: false, vary: false, ...extra } });
const run = (c, secs, dt = 0.1) => { const evs = []; for (let t = 0; t < secs - 1e-9; t += dt) evs.push(...step(c, dt)); return evs; };
const types = (evs) => evs.map((e) => e.type);
const put = (c, node, list, side = 'own') => list.map((t) => addUnit(c, t, node, side));
const hold = (c, ...ids) => { for (const id of ids) { c.nodes[id].owner = 'own'; c.units = c.units.filter((u) => u.node !== id || u.side === 'own'); } }; // ours, garrison gone
const guard = (c, id, list) => { c.units = c.units.filter((u) => u.node !== id || u.side !== 'foe'); return put(c, id, list, 'foe'); }; // this garrison instead
const hpOf = (us) => us.reduce((a, u) => a + Math.max(0, u.hp), 0);
const costOf = (us) => us.reduce((a, u) => a + UNIT[u.type].cost, 0);
const rep = (t, n) => Array(n).fill(t);
const kinds = (us) => us.map((u) => u.type).sort().join(',');
const alive = (c, us) => us.filter((u) => c.units.includes(u));
// put an enemy column on the road from one town towards another
const marchFrom = (c, list, from, to, s = 0) => { const e = spawnColumn(c, 'LY', list); e.from = from; e.to = to; e.line = edgeLine(from, to); e.s = s; return e; };
// two stacks meet on the open road (nobody dug in) and fight until one is gone
function openFight(own, foe) {
  const c = quiet();
  const mine = put(c, 'HQ', own), e = marchFrom(c, foe, 'LY', 'HQ', 2), theirs = e.units.slice();
  assert.equal(orderMove(c, 'HQ', 'LY').ok, true);
  const events = [];
  for (let i = 0; i < 6000 && alive(c, mine).length && alive(c, theirs).length; i++) events.push(...step(c, 0.05));
  return { won: alive(c, mine).length > 0, own: alive(c, mine), foe: alive(c, theirs), events };
}

// ---- the map
test('the map has nine places (HQ, six inland towns, one port and an island) and four gateways', () => {
  assert.deepEqual(NODES.map((n) => n.id).sort(), ['DM', 'HQ', 'KE', 'LY', 'MA', 'OR', 'QH', 'XI', 'XR']);
  assert.equal(NODES.filter((n) => n.port).length, 3, 'HQ, Quarry Head and the island can take boats');
  assert.equal(NODES.filter((n) => n.hq).length, 1);
  assert.deepEqual(Object.keys(GATES).sort(), ['KE', 'LY', 'MA', 'OR']);
});

test('roads join both ways and every town can be reached from HQ', () => {
  assert.deepEqual(neighbours('HQ').sort(), ['DM', 'LY', 'XR']);
  for (const n of NODES) for (const m of neighbours(n.id)) assert.ok(neighbours(m).includes(n.id));
  const seen = new Set(['HQ']), todo = ['HQ'];
  while (todo.length) for (const m of neighbours(todo.pop())) if (!seen.has(m)) { seen.add(m); todo.push(m); }
  assert.equal(seen.size, NODES.length - 1, 'every place but the island is on the road net');
  assert.ok(!seen.has('XI'));
});

test('the sea joins the ports and the island, and the island cannot be reached by road', () => {
  assert.deepEqual(neighbours('XI'), []);
  assert.deepEqual(seaNeighbours('XI').sort(), ['HQ', 'QH']);
  assert.ok(neighbours('QH').length >= 1, 'the port is also on the road net');
});

test('every code the player keys in one workspace can be told apart at once (none starts another)', () => {
  const clash = (codes) => codes.some((a, i) => codes.some((b, j) => i !== j && MORSE[b].startsWith(MORSE[a])));
  const towns = NODES.map((n) => n.code);
  assert.deepEqual(REQ_CODE, { INF: 'I', AA: 'A', TNK: 'M', BOAT: 'D', BMB: 'K' });
  assert.equal(clash(Object.values(REQ_CODE)), false, 'order form codes');
  assert.equal(new Set(towns).size, 9);
  assert.equal(clash([...towns, 'F', 'J', 'V']), false, 'road map codes, with the chips columns carry');
});

// ---- units and matchups
test('there are five unit types, each with a full row in the unit table', () => {
  assert.deepEqual(TYPES, ['INF', 'TNK', 'AA', 'BMB', 'BOAT']);
  assert.deepEqual(Object.keys(UNIT).sort(), TYPES.slice().sort());
  for (const t of TYPES) for (const k of ['name', 'cost', 'upkeep', 'hp', 'atk', 'speed', 'front']) assert.notEqual(UNIT[t][k], undefined, t + '.' + k);
});

test('the matchup table is the agreed one, and no pairing is zero', () => {
  assert.deepEqual(VS, {
    INF: { INF: 1, TNK: 0.5, AA: 2, BMB: 0.25, BOAT: 0.5 },
    TNK: { INF: 2, TNK: 1, AA: 1, BMB: 0.25, BOAT: 0.5 },
    AA: { INF: 0.5, TNK: 0.75, AA: 0.75, BMB: 5, BOAT: 0.5 },
    BMB: { INF: 1, TNK: 2, AA: 0.5, BMB: 0.5, BOAT: 2 },
    BOAT: { INF: 0.75, TNK: 0.75, AA: 0.75, BMB: 0.5, BOAT: 1.5 },
  });
  for (const a of TYPES) for (const b of TYPES) assert.ok(UNIT[a].atk * VS[a][b] > 0);
});

// (one pair is left out: an A.A. gun may well shoot a lone bomber down first, which is the hard counter it is meant to be)
test('one unit hurts one unit of any other type, played out, save a lone bomber against a lone A.A. gun', () => {
  for (const a of TYPES) for (const b of TYPES) if (a !== 'BMB' || b !== 'AA') {
    const c = quiet();
    let victim;
    if (a === 'BMB') { // bombers do their damage in a strike
      put(c, 'HQ', ['BMB']); [victim] = guard(c, 'QH', [b]);
      assert.equal(orderMove(c, 'HQ', 'QH').strike, true);
    } else if (b === 'BMB') { // and take it during one
      guard(c, 'QH', [a]); [victim] = put(c, 'HQ', ['BMB']);
      orderMove(c, 'HQ', 'QH');
    } else { put(c, 'QH', [a]); [victim] = guard(c, 'QH', [b]); }
    let low = victim.hp;
    for (let t = 0; t < 15; t += 0.1) { step(c, 0.1); low = Math.min(low, victim.hp); }
    assert.ok(low < UNIT[b].hp, `${a} does nothing to ${b}`);
  }
});

test('two or more bombers do damage an A.A. gun', () => {
  for (const n of [2, 3]) {
    const c = quiet(), [gun] = guard(c, 'QH', ['AA']);
    put(c, 'HQ', rep('BMB', n)); orderMove(c, 'HQ', 'QH');
    let low = gun.hp;
    for (let t = 0; t < 15; t += 0.1) { step(c, 0.1); low = Math.min(low, gun.hp); }
    assert.ok(low < UNIT.AA.hp, n + ' bombers');
  }
});

const STRONG = [['TNK', 3, 'INF', 6], ['INF', 3, 'AA', 2], ['INF', 6, 'AA', 4], ['TNK', 1, 'INF', 2]];
for (const [a, n, b, m] of STRONG) test(`${n} ${a} beat ${m} ${b} at even cost in the open, whichever side they are on`, () => {
  assert.equal(n * UNIT[a].cost, m * UNIT[b].cost, 'even cost');
  const f = openFight(rep(a, n), rep(b, m));
  assert.equal(f.won, true);
  assert.equal(openFight(rep(b, m), rep(a, n)).won, false, 'the weak matchup loses');
  const hit = f.events.find((e) => e.type === 'enemy-destroyed');
  assert.equal(hit.by, a); assert.equal(hit.on, b);
});

test('both sides fight by the same rules: a mirrored fight costs each side the same', () => {
  const c = quiet();
  const mine = put(c, 'HQ', ['TNK', 'INF', 'AA']), e = marchFrom(c, ['TNK', 'INF', 'AA'], 'LY', 'HQ', 2);
  orderMove(c, 'HQ', 'LY');
  run(c, 18);
  assert.ok(hpOf(mine) < 14, 'they are fighting');
  assert.ok(Math.abs(hpOf(mine) - hpOf(e.units)) < 1e-9);
});

test('bombers beat tanks: striking until rearmed, an equal cost destroys more than it loses', () => {
  const c = quiet();
  const b = put(c, 'HQ', rep('BMB', 4)), t = guard(c, 'DM', rep('TNK', 5));
  orderMove(c, 'HQ', 'DM');
  run(c, 40);
  const killed = costOf(t) - costOf(alive(c, t)), lost = costOf(b) - costOf(alive(c, b));
  assert.ok(killed > lost && killed >= UNIT.TNK.cost, `killed ${killed}, lost ${lost}`);
});

test('A.A. guns beat bombers: an equal cost shoots down more than it loses', () => {
  const c = quiet();
  const b = put(c, 'HQ', rep('BMB', 3)), g = guard(c, 'DM', rep('AA', 5));
  orderMove(c, 'HQ', 'DM');
  const evs = run(c, 40);
  const killed = costOf(b) - costOf(alive(c, b)), lost = costOf(g) - costOf(alive(c, g));
  assert.ok(killed > lost && killed >= UNIT.BMB.cost, `shot down ${killed}, lost ${lost}`);
  assert.ok(evs.some((e) => e.type === 'unit-lost' && e.side === 'own' && e.by === 'AA' && e.on === 'BMB'));
});

test('boats do more damage to boats than to anything else, and an equal cost of bombers beats them', () => {
  for (const t of TYPES) if (t !== 'BOAT') assert.ok(VS.BOAT[t] < VS.BOAT.BOAT);
  const c = quiet();
  const b = put(c, 'HQ', rep('BMB', 3)), s = guard(c, 'QH', rep('BOAT', 5));
  orderMove(c, 'HQ', 'QH');
  run(c, 40);
  assert.ok(costOf(s) - costOf(alive(c, s)) > costOf(b) - costOf(alive(c, b)));
});

test('each unit aims at what it is best against, wherever that stands', () => {
  const c = quiet();
  const [tnk, inf, aa] = guard(c, 'DM', ['TNK', 'INF', 'AA']);
  put(c, 'DM', ['TNK']);
  run(c, 1);
  assert.ok(inf.hp < UNIT.INF.hp && tnk.hp === UNIT.TNK.hp && aa.hp === UNIT.AA.hp, 'tanks go for the infantry');
  const d = quiet();
  const [t2, i2, a2] = guard(d, 'DM', ['TNK', 'INF', 'AA']);
  put(d, 'DM', ['INF']);
  run(d, 1);
  assert.ok(a2.hp < UNIT.AA.hp && t2.hp === UNIT.TNK.hp && i2.hp === UNIT.INF.hp, 'infantry go for the A.A. guns');
});

test('dug-in infantry take 0.55 of the damage, on either side; tanks do not dig in', () => {
  const loss = (type, owner) => {
    const c = quiet();
    if (owner === 'own') { hold(c, 'DM'); const mine = put(c, 'DM', rep(type, 3)); marchFrom(c, rep('TNK', 2), 'XR', 'DM', 99); run(c, 3); return 3 * UNIT[type].hp - hpOf(mine); }
    const g = guard(c, 'DM', rep(type, 3)); put(c, 'DM', rep('TNK', 2)); run(c, 3); return 3 * UNIT[type].hp - hpOf(g);
  };
  const open = 2 * UNIT.TNK.atk * DPS() * 3;
  for (const side of ['own', 'foe']) {
    assert.ok(Math.abs(loss('INF', side) / (open * VS.TNK.INF) - 0.55) < 0.05, side + ' infantry ' + loss('INF', side));
    assert.ok(Math.abs(loss('TNK', side) / (open * VS.TNK.TNK) - 1) < 0.05, side + ' tanks ' + loss('TNK', side));
  }
});
const DPS = () => quiet().cfg.dps;

// ---- opening position
test('a new campaign: only HQ is held, and every other place has its garrison of real enemy units', () => {
  const c = quiet();
  assert.equal(c.nodes.HQ.owner, 'own');
  for (const n of NODES) if (!n.hq) {
    assert.equal(c.nodes[n.id].owner, 'enemy');
    assert.equal(kinds(unitsAt(c, n.id, 'foe')), GARRISON[n.id].slice().sort().join(','));
    assert.ok(GARRISON[n.id].includes('INF') && GARRISON[n.id].length <= c.cfg.stackMax);
  }
  for (const u of c.units) assert.ok(u.side === 'foe' && u.hp === UNIT[u.type].hp && u.group === null && u.id > 0);
  const w = (id) => costOf(GARRISON[id].map((type) => ({ type })));
  assert.ok(Math.min(w('MA'), w('XI')) >= Math.max(...['DM', 'XR', 'QH', 'LY', 'KE', 'OR'].map(w)), 'Perlenburg and the island are the heaviest');
  assert.equal(c.result, null);
});

test('the island is held by two infantry, an A.A. gun and a boat, in every campaign; other towns do vary', () => {
  assert.deepEqual(GARRISON.XI, ['INF', 'INF', 'AA', 'BOAT']);
  const ma = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const c = createCampaign({ seed });
    assert.equal(kinds(unitsAt(c, 'XI', 'foe')), 'AA,BOAT,INF,INF', 'seed ' + seed);
    assert.deepEqual(c.nodes.XI.base, GARRISON.XI, 'and that is what it is reinforced to');
    ma.add(kinds(unitsAt(c, 'MA', 'foe')));
  }
  assert.ok(ma.size > 1);
});

test('one good landing can take the island', () => {
  const c = quiet();
  put(c, 'HQ', ['BOAT', 'BOAT', 'TNK', 'TNK', 'INF', 'INF']);
  assert.equal(orderMove(c, 'HQ', 'XI').n, 6);
  run(c, 200);
  assert.equal(c.nodes.XI.owner, 'own');
});

test('the four levels differ only in how fast the enemy works: recruit gentle, veteran hard', () => {
  assert.deepEqual(Object.entries(LEVELS).map(([key, l]) => [key, l.name, l.pace]), [['recruit', 'RECRUIT', 3.0], ['reserve', 'RESERVE', 1.15], ['regular', 'REGULAR', 0.75], ['veteran', 'VETERAN', 0.62]]);
});

test('the saved level is read without Object.hasOwn, which Android web views before Chrome 93 lack', () => {
  const had = Object.hasOwn; delete Object.hasOwn;
  try { assert.equal(C.levelFrom('veteran'), 'veteran'); assert.equal(C.levelFrom('toString'), 'recruit'); } finally { Object.defineProperty(Object, 'hasOwn', { value: had, writable: true, configurable: true }); }
});
test('a first-time player starts on recruit; a saved choice is kept, unless it is no level we know', () => {
  for (const none of [null, undefined, '', 'general', 'toString']) assert.equal(C.levelFrom(none), 'recruit');
  for (const key of Object.keys(LEVELS)) assert.equal(C.levelFrom(key), key);
});

test('no garrison starts with more than one tank, in any campaign; it is reinforced to what it started with', () => {
  const tanks = {};
  for (let seed = 1; seed <= 300; seed++) {
    const c = createCampaign({ seed });
    for (const n of NODES) {
      const us = unitsAt(c, n.id, 'foe'), t = us.filter((u) => u.type === 'TNK').length;
      assert.ok(t <= 1, `${n.id} seed ${seed}: ${kinds(us)}`);
      assert.equal(us.length, GARRISON[n.id].length, 'none is taken away');
      assert.equal(kinds(us), c.nodes[n.id].base.slice().sort().join(','));
      tanks[n.id] = (tanks[n.id] || 0) + t;
    }
  }
  assert.ok(tanks.MA > 150, 'Perlenburg still has its one tank more often than not');
});

test('raids grow by one bomber every 220 seconds of the enemy\'s clock, up to three', () => {
  const size = (et) => { const c = quiet({ raids: true, raidHQ: 1 }); c.started = true; c.et = et; c.next.raid = 0; const ev = step(c, 0.1).find((e) => e.type === 'spawn' && e.kind === 'raid'); return ev.units.length; };
  assert.deepEqual([210, 225, 430, 445, 900].map(size), [1, 2, 2, 3, 3]);
});

// ---- supply and requests
test('a request costs supply and the unit arrives at HQ after a delay', () => {
  for (const t of TYPES) {
    const c = quiet();
    const before = c.supply;
    assert.equal(request(c, t).ok, true);
    assert.equal(c.supply, before - UNIT[t].cost);
    assert.equal(unitsAt(c, 'HQ').length, 0);
    const evs = run(c, c.cfg.arriveDelay + 0.5);
    assert.ok(evs.some((e) => e.type === 'arrive' && e.unit === t && e.side === 'own'));
    assert.deepEqual(unitsAt(c, 'HQ').map((u) => u.type), [t]);
  }
});

test('a request is refused when supply is short', () => {
  const c = quiet();
  c.supply = 1;
  assert.deepEqual(request(c, 'TNK'), { ok: false, why: 'supply' });
  assert.equal(c.supply, 1);
});

test('supply builds over time, and faster for each extra town held', () => {
  const a = quiet(), b = quiet();
  a.supply = b.supply = 0;
  hold(b, 'DM', 'XR');
  run(a, 60); run(b, 60);
  assert.ok(a.supply > 5, 'base income too low: ' + a.supply);
  assert.ok(b.supply > a.supply + 2, 'towns should add income');
});

test('units cost upkeep: a large tank force slows the supply coming in, and enemy units cost us nothing', () => {
  const lean = quiet(), heavy = quiet(), foes = quiet();
  lean.supply = heavy.supply = 0;
  put(heavy, 'HQ', rep('TNK', 6)); put(foes, 'MA', rep('TNK', 6), 'foe');
  assert.equal(supplyRate(foes), supplyRate(lean));
  assert.equal(unitCap(foes), unitCap(lean));
  run(lean, 40); run(heavy, 40);
  assert.ok(heavy.supply < lean.supply * 0.6);
  assert.ok(heavy.supply > 0, 'supply never stops altogether');
  const per = (t) => UNIT[t].upkeep / UNIT[t].cost;
  assert.ok(per('BMB') >= Math.min(per('INF'), per('AA')) && per('BMB') <= per('TNK') * 1.1, 'bombers eat in line with their cost');
});

test('there is a command limit on the size of the army, it grows with towns held, and enemy units do not count', () => {
  const c = quiet();
  c.supply = 999; c.cfg.supplyMax = 999;
  put(c, 'QH', rep('INF', unitCap(c)));
  assert.equal(request(c, 'INF').why, 'limit');
  hold(c, 'DM', 'XR', 'LY');
  assert.equal(request(c, 'INF').ok, true, 'more towns, more command');
});

test('while the enemy holds the island, its ships blockade our supply and reinforcements', () => {
  const blocked = quiet(), free = quiet();
  hold(free, 'XI'); hold(blocked, 'DM'); // both hold two places
  assert.ok(supplyRate(blocked) < supplyRate(free) * 0.85);
  assert.ok(unitCap(free) >= unitCap(blocked) + 4);
});

test('reinforcements cannot be requested into an HQ that marching stacks will fill', () => {
  const c = quiet();
  hold(c, 'DM'); c.supply = 20;
  put(c, 'DM', rep('TNK', 5));
  orderMove(c, 'DM', 'HQ');
  assert.equal(request(c, 'INF').ok, true, 'one more fits');
  assert.equal(request(c, 'INF').why, 'full');
});

test('bombers take no place at Port Halden: they can be requested into a full one, and never keep another arm out', () => {
  const c = quiet({ unitBase: 99 }); c.supply = 20; // (the size of the army is not what is tested here)
  put(c, 'HQ', rep('INF', 6));
  assert.equal(request(c, 'TNK').why, 'full');
  assert.equal(request(c, 'BMB').ok, true);
  const d = quiet({ unitBase: 99 }); d.supply = 20;
  put(d, 'HQ', [...rep('BMB', 3), ...rep('INF', 4)]);
  assert.equal(request(d, 'BMB').ok, true);
  assert.equal(request(d, 'INF').ok, true, 'the fifth');
  assert.equal(request(d, 'INF').ok, true, 'the sixth, with one bomber still on its way');
  assert.equal(request(d, 'INF').why, 'full', 'the seventh');
});

test('bombers do count toward the size of the army', () => {
  const c = quiet(); c.supply = 20;
  put(c, 'QH', rep('INF', unitCap(c) - 1)); put(c, 'HQ', ['BMB']);
  assert.equal(request(c, 'BMB').why, 'limit');
});

test('units rest and recover in a town we hold when nothing is attacking it', () => {
  const c = quiet();
  const [u] = put(c, 'HQ', ['TNK']); u.hp = 2;
  run(c, 40);
  assert.ok(u.hp > 3.5 && u.hp <= UNIT.TNK.hp);
});

// ---- marching
test('units can only be sent to a connected town', () => {
  const c = quiet();
  put(c, 'HQ', ['INF']);
  assert.deepEqual(orderMove(c, 'HQ', 'KE'), { ok: false, why: 'not-connected' });
  assert.equal(orderMove(c, 'HQ', 'DM').ok, true);
  assert.equal(unitsAt(c, 'HQ').length, 0, 'the stack has left');
  assert.equal(orderMove(c, 'HQ', 'DM').why, 'no-units');
  assert.equal(orderMove(c, 'HQ', 'nowhere').ok, false);
});

test('an order with a unit type moves only that type', () => {
  const c = quiet();
  put(c, 'HQ', ['INF', 'TNK', 'AA']);
  assert.equal(orderMove(c, 'HQ', 'DM', 'TNK').n, 1);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'AA,INF');
});

test('a town cannot take more than the stack limit; a stack too big sends as many as fit', () => {
  const c = quiet();
  hold(c, 'DM');
  put(c, 'DM', ['INF']); put(c, 'HQ', rep('TNK', 6));
  assert.equal(orderMove(c, 'HQ', 'DM').n, 5);
  assert.equal(unitsAt(c, 'HQ').length, 1);
  assert.equal(orderMove(c, 'HQ', 'DM').why, 'full');
});

test('a stack can be sent through towns we hold to a town beyond them, without stopping', () => {
  const c = quiet();
  hold(c, 'DM'); guard(c, 'KE', ['INF']);
  put(c, 'DM', ['INF']); put(c, 'HQ', ['TNK', 'TNK', 'TNK', 'INF']);
  assert.deepEqual(reachable(c, 'HQ').sort(), ['DM', 'KE', 'LY', 'QH', 'XR']);
  assert.equal(orderMove(c, 'HQ', 'OR').why, 'not-connected', 'Yarmsby is beyond enemy-held towns');
  assert.equal(orderMove(c, 'HQ', 'KE').ok, true);
  const evs = run(c, 100);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'KE'));
  assert.equal(kinds(unitsAt(c, 'DM')), 'INF', 'the garrison on the way is left where it is');
});

test('a stack marching through a town that has fallen stops there and fights', () => {
  const c = quiet();
  hold(c, 'DM', 'KE');
  put(c, 'HQ', ['TNK', 'TNK', 'INF']);
  orderMove(c, 'HQ', 'KE');
  c.nodes.DM.owner = 'enemy'; guard(c, 'DM', ['INF']); // falls while they are on the road
  const evs = run(c, 60);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'DM'));
  assert.equal(unitsAt(c, 'DM').length, 3, 'the order ends where the road was cut');
});

test('HALF sends half of each arm and leaves the rest: the odd tank goes, the odd infantry stays to hold', () => {
  const c = quiet();
  hold(c, 'DM');
  put(c, 'HQ', ['TNK', 'TNK', 'TNK', 'TNK', 'INF', 'INF', 'INF', 'AA']);
  assert.equal(orderMove(c, 'HQ', 'DM', 'HALF').n, 4);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'INF,INF,TNK,TNK');
  assert.equal(halfOf([{ id: 1, type: 'INF' }]).length, 0, 'the last infantry never leaves');
});

test('canHalve: only a stack with two or more of some arm can be halved', () => {
  const c = quiet();
  put(c, 'HQ', ['TNK', 'INF']);
  assert.equal(canHalve(c, 'HQ'), false);
  put(c, 'HQ', ['INF']);
  assert.equal(canHalve(c, 'HQ'), true);
});

// ---- boats
test('troops cannot cross the sea without a boat; an order by road never takes the boats along', () => {
  const c = quiet();
  put(c, 'HQ', rep('INF', 3));
  assert.ok(!reachable(c, 'HQ').includes('XI'));
  assert.equal(orderMove(c, 'HQ', 'XI').why, 'not-connected');
  put(c, 'HQ', ['BOAT']);
  assert.equal(orderMove(c, 'HQ', 'DM').n, 3);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'BOAT');
});

test('a boat carries up to three ground units across the sea and they can take the island; bombers never ride', () => {
  const c = quiet();
  c.cfg.bomberRange = 1; // so the bombers cannot fly there either
  guard(c, 'XI', ['INF']);
  put(c, 'HQ', ['BOAT', 'BMB', 'TNK', 'TNK', 'INF', 'INF']);
  assert.ok(reachable(c, 'HQ', true).includes('XI'));
  const r = orderMove(c, 'HQ', 'XI');
  assert.equal(r.ok, true); assert.equal(r.sea, true);
  assert.equal(r.n, 4, 'the boat and three passengers');
  assert.equal(kinds(unitsAt(c, 'HQ')), 'BMB,INF', 'the bomber and the fourth are left on the quay');
  assert.ok(run(c, 120).some((e) => e.type === 'capture' && e.node === 'XI'));
});

test('HALF by sea: the boat goes, with half of each other arm', () => {
  const c = quiet();
  put(c, 'HQ', ['BOAT', 'TNK', 'TNK', 'INF', 'INF']);
  assert.equal(orderMove(c, 'HQ', 'XI', 'HALF').sea, true);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'INF,TNK');
});

test('boats meeting on the same sea lane fight, and when a boat sinks its passengers go down with it', () => {
  const c = quiet();
  const cargo = put(c, 'HQ', ['BOAT', 'INF', 'INF', 'INF']);
  spawnBoats(c, 'HQ', ['BOAT', 'BOAT', 'BOAT', 'INF']);
  orderMove(c, 'HQ', 'XI');
  const evs = run(c, 90);
  assert.equal(alive(c, cargo).length, 0);
  const lost = evs.filter((e) => e.type === 'unit-lost' && e.side === 'own');
  assert.equal(lost.length, 4);
  assert.ok(lost.every((e) => e.by === 'BOAT'));
});

test('boats standing in a port fight whatever enemy is in that town', () => {
  const c = quiet();
  const [inf] = guard(c, 'QH', ['INF']);
  put(c, 'QH', ['BOAT']);
  run(c, 3);
  assert.ok(inf.hp < UNIT.INF.hp);
});

test('enemy boats sail from the island: taking it stops them', () => {
  const mk = () => createCampaign({ seed: 5, cfg: { columns: false, raids: false, grace: 0, firstShip: 5, shipBase: 30, shipMin: 30 } });
  const boats = (c) => run(c, 120, 0.25).filter((e) => e.type === 'spawn' && e.kind === 'boats');
  const open = mk(), taken = mk(); hold(taken, 'XI');
  assert.ok(boats(open).length > 0);
  assert.equal(boats(taken).length, 0);
});

test('enemy boats carry no more than three units each and land them: an undefended port falls', () => {
  const c = createCampaign({ seed: 5, cfg: { columns: false, raids: false, grace: 0, firstShip: 5, shipBase: 20, shipMin: 20 } });
  for (let t = 0; t < 300; t += 0.25) { step(c, 0.25); for (const e of c.enemies) { const b = e.units.filter((u) => u.type === 'BOAT').length; assert.ok(b >= 1 && e.units.length - b <= 3 * b && e.units.length <= 6); } }
  const d = quiet();
  hold(d, 'QH');
  const e = spawnBoats(d, 'QH', ['BOAT', 'INF', 'INF']);
  const evs = run(d, 60);
  assert.ok(evs.some((x) => x.type === 'town-lost' && x.node === 'QH' && x.kind === 'boats'));
  assert.equal(d.nodes.QH.owner, 'enemy');
  assert.equal(kinds(unitsAt(d, 'QH', 'foe')), 'BOAT,INF,INF');
  assert.ok(!d.enemies.includes(e));
});

test('our boats in port beat an even cost of landing boats and infantry, and HQ is not touched', () => {
  const c = quiet(), mine = put(c, 'HQ', rep('BOAT', 3)), e = spawnBoats(c, 'HQ', ['BOAT', 'INF', 'INF', 'INF']);
  assert.equal(costOf(mine), costOf(e.units), 'even cost');
  const evs = run(c, 120);
  assert.ok(evs.some((e) => e.type === 'enemy-destroyed' && e.kind === 'boats' && e.by === 'BOAT'));
  assert.equal(c.hqHp, c.cfg.hqHp);
});

test('a landing that has lost its boats goes on by road as a column, and can still be shelled', () => {
  const c = quiet();
  hold(c, 'QH', 'DM');
  const e = spawnBoats(c, 'QH', ['BOAT', 'TNK']); e.s = 99;
  const [inf] = put(c, 'QH', ['INF']);
  run(c, 0.2);
  assert.equal(e.state, 'fight');
  e.units[0].hp = inf.hp = 1e-7; // the boat and the defender both fall
  const evs = run(c, 1);
  assert.equal(e.kind, 'column'); assert.equal(e.branch, 'ground'); assert.equal(e.to, 'DM');
  assert.ok(evs.some((x) => x.type === 'landed' && x.id === e.id && x.node === 'QH'));
  assert.equal(c.nodes.QH.owner, 'own', 'no infantry: it does not own the port');
  assert.ok(barrageTargets(c).some((t) => t.target === e.id && t.kind === 'column'));
  assert.equal(barrageHit(c, e.id).ok, true);
  assert.ok(types(run(c, 200)).includes('hq-hit'));
});

test('a landing that has lost its boats but takes the port stays as its garrison', () => {
  const c = quiet();
  hold(c, 'QH');
  const e = spawnBoats(c, 'QH', ['BOAT', 'INF', 'INF']); e.s = 99;
  const [inf] = put(c, 'QH', ['INF']);
  run(c, 0.2);
  e.units[0].hp = inf.hp = 1e-7;
  run(c, 1);
  assert.equal(c.nodes.QH.owner, 'enemy');
  assert.equal(kinds(unitsAt(c, 'QH', 'foe')), 'INF,INF');
});

test('boats setting sail carry three units each: the excess stays behind and marches', () => {
  const c = quiet();
  hold(c, 'QH', 'DM');
  const e = spawnBoats(c, 'QH', ['BOAT', 'BOAT', 'TNK', 'TNK', 'TNK', 'TNK']); e.s = 99;
  const [inf] = put(c, 'QH', ['INF']);
  run(c, 0.2);
  e.units[0].hp = inf.hp = 1e-7;
  const evs = run(c, 1);
  assert.equal(e.kind, 'boats'); assert.equal(kinds(e.units), 'BOAT,TNK,TNK,TNK');
  const col = c.enemies.find((x) => x !== e);
  assert.equal(col.kind, 'column'); assert.equal(kinds(col.units), 'TNK'); assert.equal(col.to, 'DM');
  assert.ok(col.units.every((u) => u.group === col.id));
  assert.ok(evs.some((x) => x.type === 'landed' && x.id === col.id && x.from === e.id));
  const d = quiet(); // and ours
  put(d, 'HQ', ['BOAT', ...rep('INF', 5)]);
  assert.equal(orderMove(d, 'HQ', 'XI').n, 4);
});

test('no two stacks lock for good: a landing without boats and our boats leaving port are both resolved', () => {
  const c = quiet({ limit: 1e9 });
  hold(c, 'QH', 'XI'); c.hqHp = 1e9;
  const e = spawnBoats(c, 'QH', ['BOAT', 'TNK']); e.s = 99;
  const [inf] = put(c, 'QH', ['INF']);
  run(c, 0.2);
  e.units[0].hp = inf.hp = 1e-7;
  put(c, 'HQ', ['BOAT', 'INF']);
  orderMove(c, 'HQ', 'QH');
  assert.equal(orderMove(c, 'HQ', 'QH').ok, false);
  run(c, 900);
  assert.ok(!c.enemies.includes(e)); assert.equal(c.groups.length, 0);
});

// ---- towns and garrisons
test('a strong stack takes a garrisoned town, and the report names the matchup', () => {
  const c = quiet();
  put(c, 'HQ', ['TNK', 'TNK', 'INF', 'INF']);
  orderMove(c, 'HQ', 'DM');
  const evs = run(c, 90);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'DM' && e.side === 'own' && e.by === 'INF'));
  const b = evs.find((e) => e.type === 'garrison-broken');
  assert.equal(b.node, 'DM'); assert.equal(b.by, 'TNK'); assert.equal(b.on, 'INF');
  assert.equal(c.nodes.DM.owner, 'own');
});

test('a lone infantry unit is lost against a larger garrison and the town stays enemy', () => {
  const c = quiet();
  put(c, 'HQ', ['INF']);
  orderMove(c, 'HQ', 'DM');
  const evs = run(c, 90);
  assert.ok(evs.some((e) => e.type === 'unit-lost' && e.side === 'own' && e.by === 'INF' && e.on === 'INF' && e.node === 'DM'));
  assert.ok(evs.some((e) => e.type === 'stack-lost' && e.node === 'DM' && e.side === 'own' && e.on === 'INF'));
  assert.equal(c.nodes.DM.owner, 'enemy');
});

test('only infantry take a town: every other arm can break the garrison and still not own it', () => {
  for (const t of ['TNK', 'AA', 'BOAT']) {
    const c = quiet();
    guard(c, 'QH', ['INF']);
    put(c, 'QH', rep(t, 5));
    run(c, 60);
    assert.equal(unitsAt(c, 'QH', 'foe').length, 0, t + ' broke the garrison');
    assert.equal(c.nodes.QH.owner, 'enemy', t + ' alone do not take it');
    assert.equal(captureProgress(c, 'QH'), 1, 'waiting for infantry');
    put(c, 'QH', ['INF']);
    assert.ok(types(run(c, 1)).includes('capture'));
  }
});

test('the last infantry dies in a town whose defenders are all dead: it does not change hands until infantry later arrive', () => {
  const c = quiet();
  const [mine] = put(c, 'DM', ['INF']), [foe] = guard(c, 'DM', ['INF']);
  foe.hp = mine.hp * c.cfg.dugIn; // both fall in the same moment
  const evs = run(c, 40, 0.05);
  assert.equal(evs.filter((e) => e.type === 'unit-lost').length, 2, 'both are dead');
  assert.ok(!types(evs).includes('capture'));
  assert.equal(c.nodes.DM.owner, 'enemy');
  guard(c, 'DM', []);
  put(c, 'DM', ['INF']);
  assert.ok(types(run(c, 1)).includes('capture'));
});

test('a garrison left alone heals and is reinforced to its starting units; one under attack is not', () => {
  const c = quiet();
  unitsAt(c, 'MA', 'foe').forEach((u) => (u.hp *= 0.5));
  guard(c, 'KE', []);
  const [, inf] = [put(c, 'XR', ['TNK']), unitsAt(c, 'XR', 'foe')[0]];
  run(c, 5);
  const low = inf.hp;
  assert.ok(low < UNIT.INF.hp);
  run(c, 1);
  assert.ok(inf.hp < low);
  run(c, c.cfg.garrisonRegen + 5);
  assert.equal(kinds(unitsAt(c, 'KE', 'foe')), GARRISON.KE.slice().sort().join(','));
  assert.equal(unitsAt(c, 'MA', 'foe').length, GARRISON.MA.length, 'never more than it started with');
  assert.ok(unitsAt(c, 'MA', 'foe').every((u) => Math.abs(u.hp - UNIT[u.type].hp) < 1e-6));
});

test('infantry are let into a full town whose garrison is broken, so they can take it', () => {
  const c = quiet();
  guard(c, 'DM', []);
  put(c, 'DM', rep('TNK', 6)); put(c, 'HQ', ['INF']);
  assert.equal(orderMove(c, 'HQ', 'DM', 'INF').ok, true);
  run(c, 50);
  assert.equal(c.nodes.DM.owner, 'own');
});

test('captureProgress runs from 0 to 1 as a garrison is worn down, and is null when nothing is happening there', () => {
  const c = quiet();
  assert.equal(captureProgress(c, 'DM'), null, 'untouched enemy town');
  assert.equal(captureProgress(c, 'HQ'), null, 'our own town');
  put(c, 'HQ', ['TNK', 'TNK', 'TNK', 'INF']);
  orderMove(c, 'HQ', 'DM');
  let last = -1, seen = 0;
  for (let t = 0; t < 80 && c.nodes.DM.owner === 'enemy'; t += 0.1) {
    step(c, 0.1);
    const p = captureProgress(c, 'DM');
    if (p === null) continue;
    const want = 1 - hpOf(unitsAt(c, 'DM', 'foe')) / (2 * UNIT.INF.hp);
    assert.ok(Math.abs(p - want) < 1e-9 && p >= last - 1e-9, 'share of the starting health destroyed: ' + p);
    last = p; seen++;
  }
  assert.ok(seen > 5 && last > 0.5);
  assert.equal(c.nodes.DM.owner, 'own');
  assert.equal(captureProgress(c, 'DM'), null);
});

test('a town just taken by a damaged column shows no capture progress while nobody is attacking it', () => {
  const c = quiet();
  hold(c, 'LY');
  const e = spawnColumn(c, 'LY', ['INF', 'INF']); e.s = 99; e.units[0].hp = 1;
  run(c, 0.2);
  assert.equal(c.nodes.LY.owner, 'enemy');
  assert.equal(captureProgress(c, 'LY'), null);
  put(c, 'LY', ['INF']);
  assert.ok(captureProgress(c, 'LY') > 0);
});

// ---- enemy columns
test('a stack that catches up with an enemy on the same road fights it, whichever is behind', () => {
  const c = quiet();
  hold(c, 'DM');
  const e = marchFrom(c, ['INF', 'INF'], 'DM', 'HQ', 1);
  put(c, 'DM', ['TNK', 'TNK']);
  orderMove(c, 'DM', 'HQ');
  const evs = run(c, 60);
  assert.ok(evs.some((x) => x.type === 'fight-start' && x.id === e.id && x.uv), 'on the road, not in the town');
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.id === e.id && x.by === 'TNK'));
  assert.equal(c.hqHp, c.cfg.hqHp);
  const d = quiet();
  hold(d, 'DM');
  put(d, 'DM', ['INF']); orderMove(d, 'DM', 'HQ');
  run(d, 4);
  marchFrom(d, ['TNK', 'TNK'], 'DM', 'HQ');
  assert.ok(run(d, 60).some((x) => x.type === 'stack-lost' && x.kind === 'group' && x.by === 'TNK'));
});

test('stacks on the same road but apart do not fight', () => {
  const c = quiet();
  hold(c, 'DM');
  marchFrom(c, ['TNK'], 'DM', 'HQ', 2);
  put(c, 'DM', ['TNK']); orderMove(c, 'DM', 'HQ');
  assert.ok(!types(run(c, 3)).includes('fight-start'));
});

test('a column of real units enters at a gateway, is visible at once, and marches on HQ', () => {
  const c = quiet();
  const e = spawnColumn(c, 'LY', ['TNK', 'INF']);
  assert.equal(e.kind, 'column'); assert.equal(e.branch, 'ground');
  assert.deepEqual(enemyUnits(c, e).map((u) => u.type), ['TNK', 'INF']);
  assert.ok(e.units.every((u) => u.side === 'foe' && u.node === null && u.group === e.id && c.units.includes(u)));
  assert.equal(enemyUV(e).length, 2);
  const evs = run(c, 200);
  assert.ok(evs.some((x) => x.type === 'hq-hit' && x.kind === 'column'), 'an unopposed column reaches HQ');
  assert.ok(c.hqHp < c.cfg.hqHp);
  assert.ok(!c.enemies.includes(e) && !e.units.some((u) => c.units.includes(u)));
});

test('columns march at the pace of their slowest unit, the same pace as ours', () => {
  const c = quiet();
  const a = marchFrom(c, ['TNK'], 'LY', 'HQ'), b = marchFrom(c, ['TNK', 'INF'], 'LY', 'HQ');
  put(c, 'HQ', ['TNK']); orderMove(c, 'HQ', 'DM');
  run(c, 5);
  assert.ok(Math.abs(a.s - c.groups[0].s) < 1e-9);
  assert.ok(Math.abs(b.s / a.s - UNIT.INF.speed / UNIT.TNK.speed) < 1e-9);
});

test('a column with infantry takes an empty town of ours at once and becomes its garrison (no hidden guard)', () => {
  const c = quiet();
  hold(c, 'LY');
  run(c, 300); // however long we have held it
  const e = spawnColumn(c, 'LY', ['TNK', 'INF']), us = e.units.slice();
  const evs = [];
  while (c.enemies.includes(e) && c.t < 500) evs.push(...step(c, 0.1));
  const ev = evs.find((x) => x.type === 'town-lost');
  assert.equal(ev.node, 'LY'); assert.equal(ev.side, 'own'); assert.equal(ev.by, 'INF'); assert.equal(ev.id, e.id); assert.equal(ev.empty, true);
  assert.equal(c.nodes.LY.owner, 'enemy');
  assert.deepEqual(unitsAt(c, 'LY', 'foe'), us, 'the same units stand in it');
  assert.ok(us.every((u) => u.hp === UNIT[u.type].hp), 'and nothing hurt them on the way in');
});

test('later columns pass through a town the enemy has taken', () => {
  const c = quiet();
  hold(c, 'LY');
  spawnColumn(c, 'LY', ['INF']);
  run(c, 30);
  assert.equal(c.nodes.LY.owner, 'enemy');
  spawnColumn(c, 'LY', ['TNK']);
  assert.ok(types(run(c, 120)).includes('hq-hit'));
  assert.equal(kinds(unitsAt(c, 'LY', 'foe')), 'INF');
});

test('a column without infantry can destroy what is in a town but not own it; it presses on for HQ', () => {
  const c = quiet();
  hold(c, 'LY');
  put(c, 'LY', ['INF']);
  spawnColumn(c, 'LY', rep('TNK', 3));
  const evs = run(c, 150);
  assert.ok(evs.some((x) => x.type === 'stack-lost' && x.node === 'LY' && x.by === 'TNK' && x.on === 'INF'));
  assert.ok(!types(evs).includes('town-lost'));
  assert.equal(c.nodes.LY.owner, 'own');
  assert.ok(evs.some((x) => x.type === 'hq-hit'));
});

test('units in a town fight a column that arrives, and can stop it', () => {
  const c = quiet();
  hold(c, 'LY');
  put(c, 'LY', ['TNK', 'TNK', 'INF']);
  spawnColumn(c, 'LY', ['INF', 'INF']);
  const evs = [];
  for (let t = 0; t < 60; t += 0.1) { evs.push(...step(c, 0.1)); if (types(evs).includes('fight-start') && !types(evs).includes('enemy-destroyed')) assert.equal(fightsNow(c).length, 1); }
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.kind === 'column' && x.by === 'TNK' && x.on === 'INF'));
  assert.equal(c.nodes.LY.owner, 'own');
  assert.equal(fightsNow(c).length, 0);
});

test('the six-unit cap holds for the enemy too: a column arriving at a full enemy town in battle waits outside', () => {
  const c = quiet();
  guard(c, 'LY', rep('INF', 5));
  put(c, 'LY', rep('INF', 6));
  const e = spawnColumn(c, 'LY', ['INF', 'INF']);
  e.s = e.line.len - 0.1;
  run(c, 3);
  assert.equal(e.waiting, true);
  assert.equal(e.state, 'move');
  c.units = c.units.filter((u) => u.side !== 'own');
  run(c, 1);
  assert.equal(e.waiting, false, 'with the battle over it goes on through');
});

test('enemy stacks never exceed six units, over whole campaigns', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const c = createCampaign({ seed, cfg: { pace: 0.4 } });
    for (const g of Object.keys(GATES)) { hold(c, g); put(c, g, ['INF', 'INF', 'AA', 'TNK']); }
    c.hqHp = 999;
    while (!c.result) {
      step(c, 0.25);
      for (const e of c.enemies) assert.ok(e.units.length > 0 && e.units.length <= 6);
      for (const n of NODES) assert.ok(unitsAt(c, n.id, 'foe').length + c.enemies.filter((e) => e.at === n.id).reduce((a, e) => a + e.units.length, 0) <= 6, n.id);
    }
  }
});

test('no ordinary column spawns from a gateway the player holds', () => {
  const c = createCampaign({ seed: 3, cfg: { raids: false, ships: false } });
  hold(c, 'OR', 'MA', 'LY');
  for (const g of ['OR', 'MA', 'LY', 'HQ']) put(c, g, rep('TNK', 6)); // no infantry: the game is not won
  const from = new Set(run(c, 250).filter((x) => x.type === 'spawn' && x.kind === 'column' && !x.relief).map((x) => x.gate));
  assert.deepEqual([...from], ['KE']);
});

test('taking a gateway brings a counter-attack on it, with infantry to take it back', () => {
  const c = createCampaign({ seed: 9, cfg: { raids: false, ships: false, firstCol: 9999 } });
  guard(c, 'LY', []);
  put(c, 'HQ', ['TNK', 'INF']);
  orderMove(c, 'HQ', 'LY');
  const evs = run(c, 60 + c.cfg.reliefDelay);
  assert.ok(evs.some((x) => x.type === 'capture' && x.node === 'LY' && x.gate));
  const relief = evs.find((x) => x.type === 'spawn' && x.relief);
  assert.equal(relief.gate, 'LY');
  assert.ok(relief.units.includes('INF'));
});

test('two dug-in infantry and a tank hold a gateway against the first counter-attack', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const c = createCampaign({ seed, cfg: { raids: false, ships: false, firstCol: 9999 } });
    guard(c, 'LY', []);
    put(c, 'LY', ['INF', 'INF', 'TNK']);
    run(c, c.cfg.reliefDelay + 70);
    assert.equal(c.nodes.LY.owner, 'own', 'seed ' + seed);
  }
});

test('the enemy holds off until the first town is taken or the grace time runs out', () => {
  const c = createCampaign({ seed: 4, cfg: { raids: false, ships: false } });
  assert.ok(!types(run(c, c.cfg.grace - 5)).includes('spawn'));
  assert.ok(types(run(c, 120)).includes('spawn'));
});

test('columns grow with time and with the inland towns we take (ports and the island do not provoke it)', () => {
  const mean = (ids, from = 0) => {
    let sum = 0, n = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const c = createCampaign({ seed, cfg: { raids: false, ships: false, grace: 0 } });
      hold(c, ...ids); c.et = from; c.hqHp = 1e9;
      for (const e of run(c, 150, 0.25)) if (e.type === 'spawn' && !e.relief) { sum += costOf(e.units.map((type) => ({ type }))); n++; }
    }
    return sum / n;
  };
  const base = mean([]);
  assert.equal(mean(['QH', 'XI']), base);
  const pushed = mean(['DM', 'XR', 'LY', 'KE']), late = mean([], 900);
  assert.ok(pushed > base + 0.5, `${pushed} vs ${base}`);
  assert.ok(late > base + 1.5, `${late} vs ${base}`);
});

// ---- bombers: ours
test('bombers alone ordered at an enemy town strike and return: never left standing there, never take it', () => {
  const c = quiet();
  const b = put(c, 'HQ', ['BMB', 'BMB']);
  guard(c, 'DM', []);
  const r = orderMove(c, 'HQ', 'DM');
  assert.equal(r.ok, true); assert.equal(r.strike, true); assert.equal(r.n, 2);
  const f = c.flights[0];
  assert.equal(f.side, 'own'); assert.equal(f.phase, 'out'); assert.equal(f.from, 'HQ'); assert.equal(f.to, 'DM');
  assert.deepEqual(flightUV(f), f.uv);
  const evs = [];
  for (let t = 0; t < 40; t += 0.1) { evs.push(...step(c, 0.1)); assert.equal(unitsAt(c, 'DM').length, 0); }
  assert.ok(evs.some((e) => e.type === 'strike' && e.side === 'own' && e.node === 'DM' && e.by === 'BMB'));
  assert.ok(evs.some((e) => e.type === 'flight-home' && e.side === 'own' && e.node === 'HQ'));
  assert.ok(!types(evs).includes('capture'));
  assert.equal(c.nodes.DM.owner, 'enemy');
  assert.equal(c.flights.length, 0);
  assert.deepEqual(unitsAt(c, 'HQ'), b);
});

test('a strike the player keys is one burst of strikeSecs of damage, half as hard again, aimed at what bombers are best against', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB']);
  const [inf, tnk] = guard(c, 'DM', ['INF', 'TNK']);
  orderMove(c, 'HQ', 'DM');
  const evs = [];
  while (!types(evs).includes('strike')) evs.push(...step(c, 0.1));
  assert.ok(Math.abs(UNIT.TNK.hp - tnk.hp - 1.5 * UNIT.BMB.atk * 2 * c.cfg.dps * c.cfg.strikeSecs) < 1e-6, `${UNIT.TNK.hp - tnk.hp} taken`);
  assert.equal(inf.hp, UNIT.INF.hp);
  assert.equal(evs.find((e) => e.type === 'strike').on, 'TNK');
});

test('bombers need time to rearm before they fly again', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB']);
  orderMove(c, 'HQ', 'DM');
  const evs = [];
  while (!types(evs).includes('flight-home')) evs.push(...step(c, 0.1));
  assert.deepEqual(orderMove(c, 'HQ', 'DM'), { ok: false, why: 'rearming' });
  run(c, c.cfg.rearm + 0.2);
  assert.equal(orderMove(c, 'HQ', 'DM').ok, true);
});

test('a mixed stack sent at an enemy town: the ground units march and the bombers fly one strike', () => {
  const c = quiet();
  put(c, 'HQ', ['TNK', 'TNK', 'INF', 'INF', 'BMB']);
  const r = orderMove(c, 'HQ', 'DM');
  assert.equal(r.ok, true); assert.equal(r.strike, true); assert.equal(r.n, 5);
  const evs = run(c, 90);
  assert.equal(evs.filter((e) => e.type === 'strike').length, 1);
  assert.equal(c.nodes.DM.owner, 'own');
  assert.equal(kinds(unitsAt(c, 'HQ')), 'BMB');
});

test('bombers that fly as part of an order to a mixed stack were keyed by the player, and hit as hard as if sent alone', () => {
  const c = quiet(); put(c, 'HQ', ['INF', 'BMB']); c.units = c.units.filter((u) => u.node !== 'DM'); const [t] = put(c, 'DM', ['TNK'], 'foe');
  assert.equal(orderMove(c, 'HQ', 'DM').n, 2);
  let ev; for (let i = 0; i < 200 && !ev; i++) ev = step(c, 0.1).find((q) => q.type === 'strike');
  assert.ok(c.groups.length === 1, 'the infantry is still on the road, so the bombs did all of it');
  assert.ok(Math.abs(UNIT.TNK.hp - t.hp - UNIT.BMB.atk * 2 * C.DEFAULTS.dps * C.DEFAULTS.strikeSecs * 1.5) < 1e-6, String(UNIT.TNK.hp - t.hp)); assert.equal(ev.auto, false);
});
test('an order for one arm leaves the bombers where they are, and BMB sends only the bombers', () => {
  const c = quiet();
  put(c, 'HQ', ['TNK', 'INF', 'BMB']);
  const r = orderMove(c, 'HQ', 'DM', 'TNK');
  assert.equal(r.n, 1); assert.ok(!r.strike);
  assert.equal(orderMove(c, 'HQ', 'DM', 'BMB').strike, true);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'INF');
});

test('bombers sent to a town we hold fly there, without needing a road, and stay', () => {
  const c = quiet();
  hold(c, 'KE');
  put(c, 'HQ', ['BMB']);
  const r = orderMove(c, 'HQ', 'KE');
  assert.equal(r.ok, true); assert.ok(!r.strike);
  assert.equal(c.groups.length, 0);
  run(c, 40);
  assert.equal(kinds(unitsAt(c, 'KE')), 'BMB');
  assert.ok(moveOptions(c, 'KE').air.includes('HQ'));
});

test('bombers have a range', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB']);
  assert.ok(!strikeOptions(c, 'HQ').towns.includes('OR'));
  assert.deepEqual(orderMove(c, 'HQ', 'OR'), { ok: false, why: 'range' });
});

test('bombers fly to a town of ours that is full, all of them, and take no place there or at home', () => {
  const c = quiet({ unitBase: 99 }); hold(c, 'DM');
  put(c, 'DM', rep('INF', 5)); put(c, 'HQ', [...rep('BMB', 3), ...rep('INF', 5)]);
  assert.equal(orderMove(c, 'HQ', 'DM', 'BMB').n, 3);
  assert.equal(canMove(c, 'HQ', 'DM', 'INF').n, 1, 'bombers due there leave the sixth place free');
  run(c, 20);
  assert.equal(kinds(unitsAt(c, 'DM')), 'BMB,BMB,BMB,INF,INF,INF,INF,INF');
  assert.equal(orderMove(c, 'HQ', 'DM', 'INF').n, 1, 'and so do bombers standing there');
  assert.equal(orderMove(c, 'HQ', 'DM', 'INF').why, 'full');
  put(c, 'HQ', ['INF', 'BMB']); orderMove(c, 'HQ', 'XR', 'BMB');
  c.supply = 20;
  assert.equal(request(c, 'INF').ok, true, 'five at home, and a bomber in the air');
  assert.equal(request(c, 'INF').why, 'full');
});

test('a mixed stack sent to a full town of ours: the bombers go, the rest stay', () => {
  const c = quiet(); hold(c, 'DM');
  put(c, 'DM', rep('INF', 6)); put(c, 'HQ', ['TNK', 'BMB']);
  assert.deepEqual(canMove(c, 'HQ', 'DM'), { ok: true, n: 1, strike: false });
  assert.equal(orderMove(c, 'HQ', 'DM').n, 1);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'TNK');
});

test('strikeOptions: empty without bombers; towns in range; the three nearest columns as F, J and V', () => {
  const c = quiet();
  put(c, 'HQ', ['TNK']);
  assert.deepEqual(strikeOptions(c, 'HQ'), { towns: [], columns: [] });
  put(c, 'HQ', ['BMB']);
  const es = [0.5, 1.5, 2.5, 3.5].map((s) => marchFrom(c, ['INF'], 'LY', 'HQ', s)).reverse(); // nearest HQ first
  const o = strikeOptions(c, 'HQ');
  assert.ok(o.towns.includes('DM') && o.towns.includes('KE') && !o.towns.includes('HQ'));
  assert.deepEqual(o.columns.map(({ id, code }) => ({ id, code })), [{ id: es[0].id, code: 'F' }, { id: es[1].id, code: 'J' }, { id: es[2].id, code: 'V' }]);
  assert.equal(orderMove(c, 'HQ', es[3].id).ok, false, 'the fourth cannot be bombed yet');
  spawnRaid(c, 'HQ');
  assert.equal(strikeOptions(c, 'HQ').columns.length, 3);
});

test('bombers can strike a column on the march: they follow it, and only bombers go', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB', 'TNK']);
  const e = marchFrom(c, ['TNK', 'TNK'], 'LY', 'HQ');
  const r = orderMove(c, 'HQ', e.id);
  assert.equal(r.ok, true); assert.equal(r.strike, true); assert.equal(r.n, 1);
  assert.equal(kinds(unitsAt(c, 'HQ')), 'TNK');
  const evs = [];
  while (!types(evs).includes('strike')) evs.push(...step(c, 0.1));
  assert.equal(evs.find((x) => x.type === 'strike').target, e.id);
  assert.ok(hpOf(e.units) < 14);
  assert.equal(orderMove(c, 'HQ', e.id, 'TNK').ok, false, 'tanks are not sent at a column');
});

test('a strike on a column destroyed meanwhile finds nothing and comes home', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB']);
  const e = marchFrom(c, ['INF'], 'LY', 'HQ');
  orderMove(c, 'HQ', e.id);
  barrageHit(c, e.id); barrageHit(c, e.id);
  assert.ok(!c.enemies.includes(e));
  const evs = run(c, 30);
  assert.ok(evs.some((x) => x.type === 'strike' && x.gone));
  assert.equal(kinds(unitsAt(c, 'HQ')), 'BMB');
});

test('the home town falls while the bombers are in the air: they land at the nearest town we hold', () => {
  const c = quiet();
  hold(c, 'DM', 'XR'); guard(c, 'KE', ['INF']);
  const b = put(c, 'DM', ['BMB']);
  orderMove(c, 'DM', 'KE');
  c.nodes.DM.owner = 'enemy'; guard(c, 'DM', ['INF']);
  const evs = run(c, 60);
  assert.deepEqual(unitsAt(c, 'XR'), b);
  assert.ok(evs.some((e) => e.type === 'flight-home' && e.node === 'XR' && e.diverted));
});

test('with no town left to land in, bombers in the air are lost', () => {
  const c = quiet();
  put(c, 'HQ', ['BMB']);
  orderMove(c, 'HQ', 'DM');
  c.nodes.HQ.owner = 'enemy';
  const evs = run(c, 60);
  assert.ok(evs.some((e) => e.type === 'unit-lost' && e.on === 'BMB' && e.why === 'no-home'));
  assert.equal(C.ownUnits(c).length, 0);
  assert.equal(c.flights.length, 0);
});

test('bombers in a town under attack are aimed at last and do not fight on the ground; when the rest are lost they fly out', () => {
  const c = quiet({ cover: 0 }); // (what they do from the air is tested below)
  hold(c, 'LY');
  const [b] = put(c, 'LY', ['BMB', 'INF']); b.rearm = 1e9;
  const e = spawnColumn(c, 'LY', ['TNK', 'TNK', 'INF']);
  const evs = [];
  while (!types(evs).includes('town-lost') && c.t < 90) { evs.push(...step(c, 0.1)); assert.equal(b.hp, UNIT.BMB.hp, 'never aimed at while the infantry stand'); }
  const d = quiet(); hold(d, 'LY'); put(d, 'LY', ['INF']);
  const f = spawnColumn(d, 'LY', ['TNK', 'TNK', 'INF']); while (d.nodes.LY.owner === 'own') step(d, 0.1);
  assert.equal(hpOf(e.units), hpOf(f.units), 'on the ground the bombers added nothing to the defence');
  run(c, 40);
  assert.ok(unitsAt(c, 'HQ').includes(b), 'flown to the nearest town we hold');
});

// ---- bombers guard the town they stand in
const flown = (evs) => evs.filter((e) => e.type === 'move' && e.air && e.auto);
test('bombers in a town of ours strike a column that comes within four units, unasked, and fly home to rearm', () => {
  const c = quiet(); hold(c, 'LY'); const [b] = put(c, 'LY', ['BMB']);
  const e = marchFrom(c, ['TNK', 'TNK'], 'MA', 'XR'); const [x, y] = NODES.find((n) => n.id === 'LY').uv; // straight past, to the north
  const stand = (d) => { e.line = C.straight([x - d / 20, y], [x - d / 20 - 0.001, y]); e.s = 0; e.pin = 1e9; };
  stand(4.1); assert.deepEqual(flown(run(c, 5)), [], 'out of reach'); assert.equal(b.node, 'LY');
  stand(3.9); const evs = run(c, 0.1), [go] = flown(evs);
  assert.deepEqual([go.from, go.to, go.n, go.strike, go.side], ['LY', e.id, 1, true, 'own']);
  const more = run(c, 14), hit = more.find((q) => q.type === 'strike');
  assert.equal(hit.on, 'TNK'); assert.ok(hpOf(e.units) < 14);
  assert.equal(b.node, 'LY'); assert.ok(b.rearm > 0);
  assert.deepEqual(flown(run(c, Math.floor(b.rearm) - 1)), [], 'not again until they are rearmed');
  assert.equal(flown(run(c, 3)).length, 1, 'and then again');
});
test('bombers strike the column fighting in their own town, and boats at their port', () => {
  const c = quiet(); hold(c, 'LY'); put(c, 'LY', ['BMB', 'INF']);
  const e = spawnColumn(c, 'LY', ['TNK', 'INF']); e.s = e.line.len;
  assert.ok(run(c, 3).some((q) => q.type === 'strike' && q.node === 'LY'));
  const d = quiet(); put(d, 'HQ', ['BMB']); const s = spawnBoats(d, 'HQ', ['BOAT', 'INF']); s.s = s.line.len - 3;
  const [go] = flown(run(d, 0.2)); assert.equal(go.to, s.id);
});
test('bombers do not go unasked at A.A. guns, in the column or beside it in the same fight, but may be ordered to', () => {
  const c = quiet(); hold(c, 'LY'); put(c, 'LY', ['BMB']);
  const e = marchFrom(c, ['TNK', 'AA'], 'MA', 'XR'); e.line = C.straight([0.72, 0.71], [0.72, 0.712]); e.pin = 1e9;
  assert.deepEqual(flown(run(c, 5)), []);
  assert.equal(orderMove(c, 'LY', e.id).strike, true);
  const d = quiet(); hold(d, 'LY'); put(d, 'LY', ['BMB', 'INF', 'INF', 'INF']);
  for (const list of [['TNK'], ['AA']]) { const q = spawnColumn(d, 'LY', list); q.s = q.line.len; }
  const evs = run(d, 0.2); assert.equal(evs.filter((q) => q.type === 'fight-start').length, 2);
  assert.deepEqual(flown(evs.concat(run(d, 0.5))), []);
});
test('bombers go unasked at the nearest column, all together, and never at a raid or a garrison, nor from a town that is not ours', () => {
  const c = quiet(); hold(c, 'LY'); const us = put(c, 'LY', ['BMB', 'BMB']);
  const far = marchFrom(c, ['TNK'], 'MA', 'XR'), near = marchFrom(c, ['TNK'], 'MA', 'XR');
  far.line = C.straight([0.65, 0.71], [0.65, 0.712]); near.line = C.straight([0.72, 0.71], [0.72, 0.712]); far.pin = near.pin = 1e9;
  const go = flown(run(c, 0.1)); assert.deepEqual(go.map((q) => [q.to, q.n]), [[near.id, 2]]);
  assert.ok(us.every((u) => u.node === null));
  const d = quiet(); hold(d, 'DM'); put(d, 'DM', ['BMB']); spawnRaid(d, 'DM', 1);
  assert.deepEqual(flown(run(d, 15)), [], 'a raid overhead, and an enemy town 2.4 units off');
  const f = quiet(); put(f, 'LY', ['BMB']); marchFrom(f, ['TNK'], 'MA', 'XR').line = C.straight([0.72, 0.71], [0.72, 0.712]);
  assert.deepEqual(flown(run(f, 1)), []);
});

test('bombers do not fly unasked where A.A. guns anywhere have the way there in range, but may be ordered to', () => {
  // the guns stand in Lyse's garrison, 2.7 units from Cross Hollow; the column on the road between has none
  const set = (garrison) => {
    const c = quiet(); hold(c, 'XR'); put(c, 'XR', ['INF']); const us = put(c, 'XR', ['BMB', 'BMB']); guard(c, 'LY', garrison);
    const e = marchFrom(c, ['TNK', 'INF'], 'LY', 'XR', 0.6); return { c, us, e };
  };
  const near = set(['INF', 'AA']);
  assert.deepEqual(flown(run(near.c, 4)), []); assert.equal(alive(near.c, near.us).length, 2);
  assert.equal(orderMove(near.c, 'XR', near.e.id).strike, true, 'an order is an order');
  const clear = set(['INF', 'INF']); assert.equal(flown(run(clear.c, 4)).length, 1, 'no guns, so they go');
});
test('guns on the move count too, and those that can reach only the middle of the way; guns out of range of all of it do not', () => {
  const [x, y] = NODES.find((n) => n.id === 'LY').uv;
  const go = (dx, dy) => { // one column 3.6 units west of Lyse, an A.A. gun in another, dx east and dy north of the middle of the way
    const c = quiet({ aaRange: 1.5 }); hold(c, 'LY'); put(c, 'LY', ['BMB']);
    const stand = (list, px, py) => { const e = marchFrom(c, list, 'MA', 'XR'); e.line = C.straight([px, py], [px - 0.001, py]); e.pin = 1e9; return e; };
    const e = stand(['TNK'], x - 3.6 / 20, y); stand(['AA'], x - 1.8 / 20 + dx / 20, y - dy / 11.4);
    return flown(run(c, 0.2)).filter((q) => q.to === e.id).length;
  };
  assert.equal(go(0, 1.4), 0); assert.equal(go(0, 1.7), 1);
});
test('bombers held back from the nearest column by guns go at the next one that is clear of them', () => {
  const [x, y] = NODES.find((n) => n.id === 'LY').uv, c = quiet({ aaRange: 1 }); hold(c, 'LY'); put(c, 'LY', ['BMB']);
  const stand = (list, dx) => { const e = marchFrom(c, list, 'MA', 'XR'); e.line = C.straight([x + dx / 20, y], [x + dx / 20 + 0.001, y]); e.pin = 1e9; return e; };
  stand(['TNK', 'AA'], -2); const clear = stand(['TNK'], 3);
  assert.deepEqual(flown(run(c, 0.1)).map((q) => q.to), [clear.id]);
});
test('bombers wait until every one of them there is rearmed, and then fly together', () => {
  const c = quiet(); hold(c, 'LY'); const [a] = put(c, 'LY', ['BMB', 'BMB']); a.rearm = 5;
  const e = marchFrom(c, ['TNK'], 'MA', 'XR'); e.line = C.straight([0.72, 0.71], [0.72, 0.712]); e.pin = 1e9;
  assert.deepEqual(flown(run(c, 4.5)), [], 'one is ready, the other is not');
  assert.deepEqual(flown(run(c, 1)).map((q) => q.n), [2]);
});
test('a strike flown unasked hits with two thirds of the force of one the player keys; those bombed fire back the same', () => {
  const hit = (keyed) => {
    const c = quiet(keyed ? { cover: 0 } : {}); hold(c, 'LY'); const [b] = put(c, 'LY', ['BMB']);
    const e = marchFrom(c, ['TNK'], 'MA', 'XR'); e.line = C.straight([0.72, 0.71], [0.72, 0.712]); e.pin = 1e9; const [t] = e.units;
    if (keyed) orderMove(c, 'LY', e.id);
    let ev; for (let i = 0; i < 200 && !ev; i++) ev = step(c, 0.1).find((q) => q.type === 'strike');
    return { took: UNIT.TNK.hp - t.hp, back: UNIT.BMB.hp - b.hp, auto: ev.auto };
  };
  const own = hit(true), auto = hit(false);
  assert.ok(Math.abs(auto.took - UNIT.BMB.atk * 2 * C.DEFAULTS.dps * C.DEFAULTS.strikeSecs) < 1e-6);
  assert.ok(Math.abs(own.took / auto.took - 1.5) < 1e-6, `${own.took} keyed, ${auto.took} unasked`);
  assert.ok(own.back > 0 && Math.abs(own.back - auto.back) < 1e-9);
  assert.deepEqual([own.auto, auto.auto], [false, true], 'and the strike says which it was');
});
test('an enemy raid hits no harder than it did', () => {
  const c = quiet(); hold(c, 'LY'); const [t] = put(c, 'LY', ['TNK']); spawnRaid(c, 'LY', 1);
  for (let i = 0; i < 600; i++) if (step(c, 0.1).some((q) => q.type === 'raid-bomb')) break;
  assert.ok(Math.abs(UNIT.TNK.hp - t.hp - UNIT.BMB.atk * 2 * c.cfg.dps * c.cfg.strikeSecs) < 1e-6);
});
test('the loss of a bomber says which flight it was in and how many that flight has now lost to the same arm', () => {
  const c = quiet(), us = put(c, 'HQ', ['BMB', 'BMB', 'BMB']); orderMove(c, 'HQ', 'DM'); const [f] = c.flights;
  us[0].hp = us[1].hp = 0.1; guard(c, 'DM', ['AA', 'INF']);
  const lost = run(c, 30).filter((q) => q.type === 'unit-lost' && q.unit === 'BMB' && q.by === 'AA');
  assert.deepEqual(lost.slice(0, 2).map((q) => [q.flight, q.down]), [[f.id, 1], [f.id, 2]]);
  put(c, 'DM', ['INF'])[0].hp = 0.01; assert.equal(run(c, 1).find((q) => q.type === 'unit-lost' && q.side === 'own' && q.unit === 'INF').flight, undefined, 'infantry are in no flight');
});

test('bombers standing in a town that is not lost stay there: HQ is hit, but they are neither driven out nor lost', () => {
  const c = quiet(); hold(c, 'DM');
  const b = put(c, 'HQ', ['BMB']);
  marchFrom(c, ['INF'], 'LY', 'HQ', 99);
  const evs = run(c, 2);
  assert.ok(evs.some((e) => e.type === 'hq-hit' && e.kind === 'column'));
  assert.deepEqual(unitsAt(c, 'HQ'), b);
  const d = quiet(); hold(d, 'LY');
  const p = put(d, 'LY', ['BMB']);
  marchFrom(d, ['TNK'], 'MA', 'LY').line = C.straight([0.8, 0.70], [0.8, 0.71]); // no infantry: it cannot take the town
  run(d, 3);
  assert.deepEqual(unitsAt(d, 'LY'), p);
});

test('bombers driven out land together at the nearest town, however full it is', () => {
  const c = quiet();
  hold(c, 'LY', 'XR');
  put(c, 'XR', rep('INF', 6)); put(c, 'LY', rep('BMB', 3));
  const e = spawnColumn(c, 'LY', ['INF']); e.s = 99;
  run(c, 40);
  assert.equal(c.nodes.LY.owner, 'enemy');
  assert.equal(kinds(unitsAt(c, 'XR')), 'BMB,BMB,BMB,INF,INF,INF,INF,INF,INF'); assert.equal(unitsAt(c, 'HQ').length, 0);
});

test('bombers whose home falls while they fly land together at the nearest town, however full it is', () => {
  const c = quiet();
  hold(c, 'DM', 'XR'); guard(c, 'KE', ['INF']);
  put(c, 'XR', rep('INF', 6)); put(c, 'DM', rep('BMB', 3));
  orderMove(c, 'DM', 'KE');
  c.nodes.DM.owner = 'enemy';
  run(c, 60);
  assert.equal(unitsAt(c, 'XR').length, 9); assert.equal(unitsAt(c, 'HQ').length, 0);
  assert.equal(c.flights.length, 0);
});

test('bombers landing in need never keep ground units out of a town', () => {
  const c = quiet();
  hold(c, 'LY', 'XR');
  put(c, 'XR', rep('INF', 5)); put(c, 'HQ', ['TNK']); put(c, 'LY', rep('BMB', 2));
  const e = spawnColumn(c, 'LY', ['INF']); e.s = 99;
  run(c, 40);
  assert.equal(unitsAt(c, 'XR').length, 7);
  assert.equal(orderMove(c, 'HQ', 'XR').ok, true);
});

test('bombers never decide who owns a town: they do not hold a gateway', () => {
  const c = quiet();
  hold(c, ...Object.keys(GATES));
  for (const g of Object.keys(GATES)) put(c, g, ['BMB']);
  run(c, c.cfg.winHold + 2);
  assert.equal(c.result, null);
});

test('bombers never decide who owns a town: they do not block a column', () => {
  const c = quiet();
  hold(c, 'LY');
  put(c, 'LY', ['BMB', 'BMB']);
  const e = spawnColumn(c, 'LY', ['INF']); e.s = 99;
  const evs = run(c, 0.2);
  assert.ok(evs.some((x) => x.type === 'town-lost' && x.node === 'LY'));
  assert.ok(!types(evs).includes('fight-start'));
});

// ---- bombers: theirs, and A.A. fire
test('an enemy raid is a flight of real bombers: it strikes once and flies home', () => {
  const c = quiet();
  hold(c, 'DM');
  const [inf, tnk] = put(c, 'DM', ['INF', 'TNK']);
  const e = spawnRaid(c, 'DM', 2);
  assert.equal(e.kind, 'raid'); assert.equal(e.branch, 'air'); assert.equal(kinds(enemyUnits(c, e)), 'BMB,BMB');
  assert.ok(c.flights.includes(e) && c.enemies.includes(e) && e.side === 'foe' && e.phase === 'out');
  assert.deepEqual(flightUV(e), enemyUV(e));
  const evs = [];
  while (!types(evs).includes('raid-bomb')) evs.push(...step(c, 0.1));
  assert.ok(tnk.hp < UNIT.TNK.hp || !c.units.includes(tnk), 'bombs fall on the tanks first');
  assert.equal(e.phase, 'back');
  evs.push(...run(c, 60));
  assert.equal(evs.filter((x) => x.type === 'raid-bomb').length, 1);
  assert.ok(evs.some((x) => x.type === 'flight-home' && x.side === 'foe'));
  assert.equal(c.enemies.length + c.flights.length, 0);
  assert.ok(!c.units.some((u) => u.type === 'BMB'));
  assert.ok(c.units.includes(inf));
});

test('every bomber that gets through to Port Halden costs it one strength, and the event says how many did', () => {
  for (const n of [3, 2, 1]) for (const own of [[], ['INF']]) {
    const c = quiet();
    put(c, 'HQ', own); spawnRaid(c, 'HQ', n);
    const evs = run(c, 60), hit = evs.filter((e) => e.type === 'hq-hit');
    assert.equal(c.hqHp, c.cfg.hqHp - n);
    assert.equal(hit.length, 1); assert.equal(hit[0].kind, 'raid'); assert.equal(hit[0].by, 'BMB'); assert.equal(hit[0].n, n);
  }
});

test('one A.A. gun at Port Halden stops one bomber, wherever the raid comes from', () => {
  for (let seed = 1; seed <= 20; seed++) for (const n of [1, 2, 3]) {
    const c = createCampaign({ seed, cfg: { columns: false, raids: false, ships: false, vary: false } });
    put(c, 'HQ', ['AA']); spawnRaid(c, 'HQ', n);
    const evs = run(c, 60);
    assert.equal(c.hqHp, c.cfg.hqHp - (n - 1), `seed ${seed}, ${n} bombers`);
    assert.equal(evs.some((e) => e.type === 'hq-hit'), n > 1);
  }
});

test('a bomber brought down over Port Halden as it bombs costs nothing', () => {
  const c = quiet();
  put(c, 'HQ', rep('INF', 6));
  const e = spawnRaid(c, 'HQ'); e.units[0].hp = 0.1;
  const evs = run(c, 60);
  assert.equal(c.hqHp, c.cfg.hqHp);
  assert.ok(types(evs).includes('raid-bomb') && !types(evs).includes('hq-hit'));
});

test('A.A. guns at Port Halden shoot at bombers bound for it, and two of them stop a single raider', () => {
  const c = quiet();
  put(c, 'HQ', ['AA', 'AA']);
  const e = spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.ok(evs.some((x) => x.type === 'aa-fire' && x.side === 'own' && x.id === e.id && x.by === 'AA' && x.on === 'BMB'));
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.kind === 'raid' && x.by === 'AA' && x.on === 'BMB'));
  assert.equal(c.hqHp, c.cfg.hqHp);
});

test('A.A. fires at bombers flying past, not only at those bound for its own town, and only within range', () => {
  const c = quiet();
  put(c, 'DM', ['AA', 'AA']); hold(c, 'DM');
  const near = spawnRaid(c, 'DM'); near.line = C.straight([0.60, 0.1], [0.60, 0.9]); near.target = 'HQ'; near.to = 'HQ';
  assert.ok(types(run(c, 14)).includes('aa-fire'));
  const d = quiet();
  put(d, 'DM', ['AA', 'AA']); hold(d, 'DM');
  const far = spawnRaid(d, 'LY'); far.line = C.straight([1.05, 0.71], [0.95, 0.71]);
  assert.ok(!types(run(d, 5)).includes('aa-fire'));
});

// The player is told it: WHILE AT IT THEY ARE OUT OF THE GROUND FIGHT.
test('an A.A. gun firing at aircraft is out of the ground fight, on either side, and back in it once they are out of range', () => {
  const [x, y] = NODES.find((n) => n.id === 'DM').uv;
  // one gun against one tank at Belmoor, and a bomber of the tank's side that far off: what the gun does to the tank in a second
  const harm = (side, off) => {
    const c = quiet(), other = side === 'own' ? 'foe' : 'own'; guard(c, 'DM', []); c.units = c.units.filter((u) => u.type !== 'AA'); put(c, 'DM', ['AA'], side); const [tank] = put(c, 'DM', ['TNK'], other);
    if (other === 'foe') spawnRaid(c, 'DM'); else { put(c, 'HQ', ['BMB']); orderMove(c, 'HQ', 'DM', 'BMB'); }
    c.flights[0].line = C.straight([x + off / 20, y], [x + off / 20, y + 0.5]);
    const fired = types(run(c, 1)).includes('aa-fire');
    return [fired, +(UNIT.TNK.hp - tank.hp).toFixed(6)];
  };
  const full = +(UNIT.AA.atk * VS.AA.TNK * DPS()).toFixed(6);
  for (const side of ['own', 'foe']) { assert.deepEqual(harm(side, 1), [true, 0], side); assert.deepEqual(harm(side, 6), [false, full], side); }
});

test('A.A. on the march fires too, on both sides', () => {
  const c = quiet();
  put(c, 'HQ', ['AA']); orderMove(c, 'HQ', 'DM');
  spawnRaid(c, 'HQ');
  assert.ok(run(c, 40).some((e) => e.type === 'aa-fire' && e.side === 'own'));
  const d = quiet();
  const [b] = put(d, 'HQ', ['BMB']);
  const e = marchFrom(d, ['AA', 'TNK'], 'LY', 'HQ');
  orderMove(d, 'HQ', e.id);
  assert.ok(run(d, 20).some((x) => x.type === 'aa-fire' && x.side === 'foe'));
  assert.ok(b.hp < UNIT.BMB.hp);
});

test('no other arm shoots bombers down as they pass', () => {
  const c = quiet();
  put(c, 'HQ', rep('INF', 6));
  spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.ok(types(evs).includes('raid-bomb'));
  assert.ok(!types(evs).includes('enemy-destroyed'));
});

test('raids go for a stack with no A.A. cover far more often than one with it', () => {
  const hits = { DM: 0, XR: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    const c = createCampaign({ seed, cfg: { columns: false, ships: false, grace: 0, raidHQ: 0, firstRaid: 1, raidBase: 12, raidMin: 12 } });
    hold(c, 'DM', 'XR');
    put(c, 'DM', rep('TNK', 3)); put(c, 'XR', ['TNK', 'TNK', 'TNK', 'AA']);
    for (const e of run(c, 60, 0.25)) if (e.type === 'spawn' && e.kind === 'raid' && hits[e.node] !== undefined) hits[e.node]++;
  }
  assert.ok(hits.DM > hits.XR * 2, `uncovered ${hits.DM}, covered ${hits.XR}`);
});

test('a set share of raids goes for Port Halden whatever else is on the map', () => {
  const c = createCampaign({ seed: 3, cfg: { columns: false, ships: false, grace: 0, raidHQ: 1 } });
  put(c, 'MA', rep('TNK', 4));
  const raids = run(c, 400).filter((e) => e.type === 'spawn' && e.kind === 'raid');
  assert.ok(raids.length >= 2 && raids.every((e) => e.node === 'HQ'));
});

// ---- the barrage
test('the barrage damages the front units of a column, pins it, and needs a reload', () => {
  const c = quiet();
  const e = spawnColumn(c, 'LY', ['TNK', 'INF', 'AA']);
  run(c, 2);
  assert.equal(barrageReady(c), true);
  assert.deepEqual(barrageFire(c), { ok: true });
  assert.equal(barrageReady(c), false);
  assert.deepEqual(barrageFire(c), { ok: false, why: 'reloading' });
  const r = barrageHit(c, e.id);
  assert.equal(r.ok, true); assert.equal(r.destroyed, false); assert.equal(r.gone, false);
  assert.ok(Math.abs(hpOf(e.units) - (14 - c.cfg.barrage.damage)) < 1e-9);
  assert.ok(e.units[0].hp < UNIT.TNK.hp && e.units[2].hp === UNIT.AA.hp, 'the front takes it');
  const at = e.s;
  const evs = run(c, c.cfg.barrage.pin - 0.5);
  assert.ok(evs.some((x) => x.type === 'barrage-hit' && x.target === e.id));
  assert.equal(e.s, at, 'pinned');
  run(c, 2);
  assert.ok(e.s > at, 'then it moves again');
  run(c, c.cfg.barrage.reload);
  assert.equal(barrageReady(c), true);
  assert.equal(c.cfg.barrage.reload, 20);
});

test('the barrage can reach every enemy stack on the ground or at sea, anywhere, and never a raid', () => {
  const c = quiet();
  const col = spawnColumn(c, 'KE', ['INF', 'INF']), sea = spawnBoats(c, 'HQ', ['BOAT', 'INF']), raid = spawnRaid(c, 'HQ');
  const ts = barrageTargets(c);
  assert.deepEqual(new Set(ts.map((t) => t.target)), new Set([col.id, sea.id, ...NODES.filter((n) => !n.hq).map((n) => 'T:' + n.id)]));
  assert.ok(ts.every((t) => t.uv.length === 2 && ['column', 'boats', 'garrison'].includes(t.kind)));
  assert.equal(barrageHit(c, raid.id).ok, false);
  assert.ok(raid.units.every((u) => u.hp === UNIT.BMB.hp));
  assert.equal(barrageHit(c, sea.id).ok, true);
  assert.equal(barrageHit(c, 'T:DM').ok, true);
  assert.ok(hpOf(unitsAt(c, 'DM', 'foe')) < 8);
  guard(c, 'XR', []);
  assert.ok(!barrageTargets(c).some((t) => t.target === 'T:XR'), 'nothing to shell in an empty town');
});

test('a barrage on a stack destroyed before the shell lands: no crash, the reload is spent, the report says it was gone', () => {
  const c = quiet();
  const e = spawnColumn(c, 'LY', ['INF']);
  barrageFire(c);
  e.units[0].hp = 0.5;
  assert.equal(barrageHit(c, e.id).destroyed, true);
  for (const t of [e.id, 'T:HQ', 'T:nowhere', 99999, null]) {
    const r = barrageHit(c, t);
    assert.deepEqual({ destroyed: r.destroyed, gone: r.gone }, { destroyed: false, gone: true });
  }
  assert.equal(barrageReady(c), false);
  const evs = step(c, 0.1);
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.by === 'GUN' && x.on === 'INF'));
  assert.ok(evs.some((x) => x.type === 'barrage-miss' && x.gone));
});

test('a barrage does six points of damage', () => {
  const c = quiet(), e = spawnColumn(c, 'LY', ['TNK', 'TNK']);
  barrageHit(c, e.id);
  assert.ok(Math.abs(hpOf(e.units) - (2 * UNIT.TNK.hp - 6)) < 1e-9);
});

test('the barrage alone never empties a garrison, however long it is shelled', () => {
  for (const n of NODES) if (!n.hq) {
    const c = quiet();
    for (let i = 0; i < 40; i++) { barrageHit(c, 'T:' + n.id); assert.ok(unitsAt(c, n.id, 'foe').length > 0, n.name); run(c, c.cfg.barrage.reload, 0.25); }
  }
});

test('the pin runs down during a fight too', () => {
  const c = quiet();
  hold(c, 'LY');
  put(c, 'LY', rep('INF', 3));
  const e = spawnColumn(c, 'LY', ['TNK', 'TNK']); e.s = 99;
  run(c, 0.2);
  barrageHit(c, e.id);
  assert.equal(e.state, 'fight');
  run(c, c.cfg.barrage.pin + 0.2);
  assert.ok(c.enemies.includes(e) && e.pin === 0);
});

test('the barrage cannot be fired once the campaign is over', () => {
  const c = quiet({ limit: 1 });
  run(c, 2);
  assert.deepEqual(barrageFire(c), { ok: false, why: 'over' });
  assert.equal(c.stats.shots, 0);
});

// ---- winning and losing
test('HQ falling ends the campaign as a loss', () => {
  const c = quiet();
  c.hqHp = 1;
  spawnColumn(c, 'LY', ['INF', 'INF']);
  const evs = run(c, 250);
  assert.equal(c.result, 'lose'); assert.equal(c.reason, 'hq');
  assert.ok(types(evs).includes('lose'));
  assert.deepEqual(step(c, 1), [], 'nothing happens after the end');
});

test('holding all four gateways with infantry for the set time wins; tanks alone do not', () => {
  const c = quiet();
  hold(c, ...Object.keys(GATES));
  for (const g of Object.keys(GATES)) put(c, g, ['TNK']);
  run(c, c.cfg.winHold + 5);
  assert.equal(c.result, null);
  for (const g of Object.keys(GATES)) put(c, g, ['INF']);
  assert.ok(types(run(c, 1)).includes('hold-start'));
  assert.equal(c.result, null);
  assert.ok(types(run(c, c.cfg.winHold + 1)).includes('win'));
});

test('losing a gateway during the hold breaks it and the count starts again', () => {
  const c = quiet();
  hold(c, ...Object.keys(GATES));
  for (const g of Object.keys(GATES)) put(c, g, ['INF']);
  run(c, c.cfg.winHold * 0.6);
  const [g] = unitsAt(c, 'KE'); g.node = null;
  assert.ok(types(run(c, 1)).includes('hold-broken'));
  g.node = 'KE';
  run(c, c.cfg.winHold * 0.6);
  assert.equal(c.result, null, 'the earlier time does not count');
});

test('the last stand is a little stronger than a counter-attack would be: its columns cost from six to eight', () => {
  const costs = [];
  for (let seed = 1; seed <= 40; seed++) {
    const c = createCampaign({ seed, cfg: { raids: false, ships: false } });
    hold(c, ...Object.keys(GATES)); for (const g of Object.keys(GATES)) put(c, g, ['INF']);
    for (const e of step(c, 0.1).filter((q) => q.type === 'spawn')) costs.push(e.units.reduce((a, t) => a + UNIT[t].cost, 0));
  }
  assert.equal(costs.length, 160);
  assert.deepEqual([Math.min(...costs), Math.max(...costs)], [6, 8]);
});
test('holding all four gateways brings a final assault on every one of them', () => {
  const c = createCampaign({ seed: 6, cfg: { raids: false, ships: false } });
  hold(c, ...Object.keys(GATES));
  for (const g of Object.keys(GATES)) put(c, g, ['INF']);
  const evs = run(c, 3);
  assert.equal(new Set(evs.filter((e) => e.type === 'spawn' && e.relief).map((e) => e.gate)).size, 4);
});

test('at nightfall only all four gateways, with infantry in each, win the day', () => {
  const dusk = (towns, inf) => { const c = quiet({ limit: 30 }); hold(c, ...towns); for (const g of inf) put(c, g, ['INF']); run(c, 31); assert.equal(c.reason, 'nightfall'); return c.result; };
  const G = Object.keys(GATES);
  assert.equal(dusk([], []), 'lose');
  assert.equal(dusk(NODES.map((n) => n.id).filter((id) => id !== 'MA'), ['LY', 'KE', 'OR']), 'lose', 'every town but one gateway');
  assert.equal(dusk(G, ['LY', 'KE', 'OR']), 'lose', 'one gateway without infantry');
  assert.equal(dusk(G, G), 'win', 'the four gateways and Port Halden: five towns');
});

test('a 1200 s game with no orders ends in a loss on every level without throwing', () => {
  for (const L of Object.values(LEVELS)) for (let seed = 1; seed <= 5; seed++) {
    const c = createCampaign({ seed, cfg: { pace: L.pace } });
    run(c, 1201, 0.25);
    assert.equal(c.result, 'lose', L.name + ' seed ' + seed);
  }
});

test('the same seed gives the same campaign, event for event; a different seed does not', () => {
  const log = (seed) => {
    const c = createCampaign({ seed }), out = [];
    c.hqHp = 1e9;
    put(c, 'HQ', ['TNK', 'INF', 'AA', 'BMB']); orderMove(c, 'HQ', 'DM');
    for (let t = 0; t < 600; t += 0.25) out.push(...step(c, 0.25));
    return JSON.stringify(out);
  };
  assert.equal(log(11), log(11));
  assert.notEqual(log(11), log(12));
});

test('the port\'s strength lost is counted by what took it, never more than there was', () => {
  const c = quiet(); marchFrom(c, ['TNK', 'INF', 'INF'], 'LY', 'HQ', 99);
  const [col] = run(c, 1).filter((e) => e.type === 'hq-hit');
  assert.equal(col.lost, 2, 'a column costs one for every two units');
  const s = spawnBoats(c, 'HQ', ['BOAT', 'INF']); s.s = s.line.len;
  assert.equal(run(c, 1).find((e) => e.type === 'hq-hit').lost, 1);
  c.hqHp = 2; spawnRaid(c, 'HQ', 3); const evs = run(c, 60), hit = evs.find((e) => e.type === 'hq-hit');
  assert.deepEqual([hit.n, hit.lost], [3, 2], 'three got through, but only two were left to lose');
  assert.deepEqual(c.stats.portLost, { column: 2, boats: 1, raid: 2 });
  assert.equal(c.reason, 'hq');
});

test('random orders never break the engine: no bad health, no lost or doubled units, six to a town on both sides, bombers aside', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const c = createCampaign({ seed, cfg: { pace: 0.7, supplyBase: 1 } });
    c.hqHp = 60;
    const dest = {}, extra = {}; // units let in over the cap by a rule that allows it, town by town
    const placed = (id) => unitsAt(c, id).filter((u) => u.type !== 'BMB').length;
    let r = seed * 7919; const rnd = (n) => (r = (r * 1103515245 + 12345) & 0x7fffffff) % n;
    while (!c.result) {
      if (rnd(4) === 0) request(c, TYPES[rnd(5)]);
      const from = NODES[rnd(9)].id, cols = strikeOptions(c, from).columns;
      if (rnd(3) === 0) { const to = cols.length && rnd(3) === 0 ? cols[0].id : NODES[rnd(9)].id, o = orderMove(c, from, to, [null, 'HALF', 'BMB', 'INF', 'BOAT', null][rnd(6)]); if (o.ok) dest[o.id] = { to, seventh: typeof to === 'string' && placed(to) >= 6 }; }
      if (rnd(9) === 0 && barrageFire(c).ok) { const ts = barrageTargets(c); if (ts.length) barrageHit(c, ts[rnd(ts.length)].target); }
      for (const e of step(c, 0.5)) {
        if (e.type === 'unit-lost') assert.ok(e.side && e.on && (e.by || e.why), JSON.stringify(e));
        // allowed over the cap: a march cut short, the one infantry let in to take a broken town
        if (e.type === 'moved' && (dest[e.id].to !== e.node || dest[e.id].seventh)) extra[e.node] = (extra[e.node] || 0) + 6;
      }
      assert.equal(new Set(c.units.map((u) => u.id)).size, c.units.length);
      for (const u of c.units) {
        assert.ok(u.hp > 0 && u.hp <= UNIT[u.type].hp + 1e-9);
        const homes = (u.node ? 1 : 0) + c.groups.filter((g) => g.ids.includes(u.id)).length + new Set([...c.enemies, ...c.flights].filter((e) => e.units.includes(u))).size;
        assert.equal(homes, 1, `unit ${u.id} ${u.side} ${u.type} is in ${homes} places at ${c.t}`);
      }
      for (const n of NODES) { const mine = placed(n.id); if (mine <= 6 && !(extra[n.id] && (c.groups.some((g) => g.dest === n.id) || (n.hq && c.pending.length)))) extra[n.id] = 0; assert.ok(mine <= 6 + extra[n.id], `${mine} of ours in ${n.id}`); assert.ok(unitsAt(c, n.id, 'foe').length <= 6); if (c.nodes[n.id].owner === 'enemy') assert.ok(!unitsAt(c, n.id).some((u) => u.type === 'BMB'), 'no bombers left in an enemy town'); }
    }
  }
});

// ---- what a selected stack can do, for the road map to show
test('moveOptions lists where a stack can go and the roads it would use, and nothing else', () => {
  const c = quiet();
  put(c, 'HQ', ['INF']);
  let o = moveOptions(c, 'HQ');
  assert.deepEqual(o.land.slice().sort(), ['DM', 'LY', 'XR']);
  assert.deepEqual(o.sea, []); assert.deepEqual(o.air, []);
  assert.equal(o.edges.length, 3);
  hold(c, 'DM');
  o = moveOptions(c, 'HQ');
  assert.ok(o.land.includes('KE') && o.land.includes('QH'));
  assert.ok(o.edges.some((e) => (e.a === 'DM' && e.b === 'KE') || (e.a === 'KE' && e.b === 'DM')));
  assert.ok(!o.edges.some((e) => e.a === 'OR' || e.b === 'OR'));
});

test('moveOptions adds sea crossings only for a stack with a boat; boats and bombers alone do not march', () => {
  const c = quiet();
  hold(c, 'DM');
  put(c, 'HQ', ['BOAT', 'BMB']);
  const o = moveOptions(c, 'HQ');
  assert.deepEqual(o.land, []);
  assert.deepEqual(o.sea.slice().sort(), ['QH', 'XI']);
  assert.ok(o.edges.every((e) => e.sea));
  assert.deepEqual(o.air, ['DM'], 'a held town in range, for the bombers');
  for (const to of [...o.sea, ...o.air]) { const d = quiet(); hold(d, 'DM'); put(d, 'HQ', ['BOAT', 'BMB']); assert.equal(orderMove(d, 'HQ', to).ok, true, to); }
});

// ---- asking without ordering: the view greys out exactly what these refuse
const frozen = (c) => JSON.stringify({ ...c, rand: 0 });
test('canRequest: says what request would say, reason included, and changes nothing', () => {
  const cases = [
    (c) => { c.supply = 20; }, (c) => { c.supply = 1; }, (c) => { c.supply = 20; put(c, 'HQ', rep('INF', 6)); },
    // six places at Port Halden, five taken: bombers on their way home keep none
    (c) => { c.supply = 20; put(c, 'HQ', ['INF', 'INF', 'INF', 'INF', 'INF', 'BMB']); assert.equal(orderMove(c, 'HQ', 'DM', 'BMB').strike, true); },
    (c) => { c.supply = 20; hold(c, 'DM', 'XR'); put(c, 'DM', rep('INF', 6)); put(c, 'XR', rep('INF', 6)); put(c, 'HQ', rep('INF', 5)); },
    (c) => { c.supply = 20; c.result = 'win'; },
  ];
  const whys = cases.map((set) => {
    const c = quiet(); set(c);
    const before = frozen(c), asked = canRequest(c, 'INF');
    assert.equal(frozen(c), before);
    const got = request(c, 'INF');
    assert.deepEqual([asked.ok, asked.why], [got.ok, got.why]);
    return got.why;
  });
  assert.deepEqual(whys, [undefined, 'supply', 'full', undefined, whys[4], 'over']);
  assert.ok(['limit', undefined].includes(whys[4]));
});
test('canMove: agrees with orderMove for every arm and every place, over many boards, and changes nothing', () => {
  const arms = [null, 'HALF', ...TYPES], seen = {};
  for (let seed = 1; seed <= 12; seed++) {
    const build = () => {
      const c = createCampaign({ seed }), r = c.rand, some = () => TYPES[Math.floor(r() * TYPES.length)];
      hold(c, ...['DM', 'QH', 'LY'].filter(() => r() < 0.7));
      for (const n of ['HQ', 'DM', 'QH', 'LY', 'XR']) for (let i = Math.floor(r() * 7); i > 0; i--) addUnit(c, some(), n).rearm = r() < 0.5 ? 9 : 0;
      if (seed % 3 === 0) guard(c, 'XR', []);
      const e = spawnColumn(c, 'LY', ['TNK', 'INF']); e.s = e.line.len - 0.3;
      for (let i = 0; i < 3; i++) orderMove(c, ['HQ', 'DM', 'QH'][i], NODES[Math.floor(r() * NODES.length)].id, some());
      return { c, e };
    };
    for (const from of ['HQ', 'DM', 'QH', 'LY', 'XR']) for (const type of arms) for (const to of [...NODES.map((n) => n.id), 'column']) {
      const { c, e } = build(), goal = to === 'column' ? e.id : to, before = frozen(c), asked = canMove(c, from, goal, type);
      assert.equal(frozen(c), before);
      const got = orderMove(c, from, goal, type);
      assert.deepEqual([asked.ok, asked.why], [got.ok, got.why], `${seed} ${from}>${to} ${type}`);
      if (got.ok) assert.equal(asked.n, got.n);
      if (got.ok) assert.equal(!!asked.strike, !!got.strike && got.flight === undefined, `strike ${seed} ${from}>${to} ${type}`);
      seen[got.ok ? 'ok' : got.why] = 1;
    }
  }
  for (const k of ['ok', 'full', 'rearming', 'range', 'not-connected', 'no-units']) assert.ok(seen[k], 'covered: ' + k);
});
test('a mixed stack whose bombers are rearming, sent where only they could go, is told so', () => {
  const c = quiet(); put(c, 'HQ', ['INF']); put(c, 'HQ', ['BMB'])[0].rearm = 9;
  assert.equal(orderMove(c, 'HQ', 'QH').why, 'rearming');
});
test('orderParts: half of each arm goes, but every boat', () => {
  const c = quiet(); put(c, 'HQ', ['INF', 'INF', 'BMB', 'BMB', 'BOAT', 'BOAT']);
  const p = orderParts(c, 'HQ', 'HALF');
  assert.deepEqual([kinds(p.ground), kinds(p.bombers), kinds(p.boats)], ['INF', 'BMB', 'BOAT,BOAT']);
});

// ---- the numbers the balance rests on. They were tuned by hundreds of scripted games: to change one, run tests/balance.mjs
// before and after, then change it here too.
test('the tuning numbers are the ones the balance was judged on', () => {
  assert.deepEqual(C.DEFAULTS, {
    limit: 1200, nightTowns: 5, nightGates: 4, pace: 1, speedMul: 0.5, vary: true,
    startSupply: 6, supplyBase: 0.28, supplyTown: 0.12, supplyMax: 20, supplyFloor: 0.03, arriveDelay: 4, hqHp: 10,
    stackMax: 6, dps: 0.11, dugIn: 0.55, garrisonRegen: 45, heal: 0.05,
    aaRange: 4, bomberRange: 9, strikeSecs: 6, rearm: 20, keyed: 1.5, cover: 4,
    barrage: { damage: 6, reload: 20, pin: 6 },
    unitBase: 13, unitPerTown: 3, blockadeUnits: 5, blockade: 0.45,
    grace: 75, columns: true, colStr: 4, colGrow: 200, colStrMax: 21, colBase: 520, colMin: 260, colRamp: 0.05, firstCol: 20, colTown: 0.6,
    reliefDelay: 50, reliefEvery: 350, reliefStr: 4, lastStand: 1, winHold: 60,
    raids: true, raidHQ: 0.5, firstRaid: 60, raidBase: 130, raidMin: 90, raidGrow: 220, raidMax: 3,
    ships: true, firstShip: 100, shipBase: 260, shipMin: 180, shipGrow: 240,
  });
  const col = (k) => TYPES.map((t) => UNIT[t][k]);
  assert.deepEqual(TYPES, ['INF', 'TNK', 'AA', 'BMB', 'BOAT']);
  assert.deepEqual({ cost: col('cost'), upkeep: col('upkeep'), hp: col('hp'), atk: col('atk'), speed: col('speed') },
    { cost: [2, 4, 3, 5, 3], upkeep: [0.004, 0.012, 0.006, 0.014, 0.006], hp: [4, 7, 3, 4, 5], atk: [1, 1.6, 1.5, 3, 1], speed: [0.55, 0.9, 0.5, 1.6, 1.3] });
  assert.equal(VS.AA.BMB, 5);
});
test('a level stretches every time in the enemy\'s timetable, and touches nothing else', () => {
  const times = ['grace', 'colGrow', 'colBase', 'colMin', 'firstCol', 'reliefDelay', 'reliefEvery', 'firstRaid', 'raidBase', 'raidMin', 'raidGrow', 'firstShip', 'shipBase', 'shipMin', 'shipGrow'];
  for (const { pace } of Object.values(LEVELS)) {
    const { cfg } = createCampaign({ cfg: { pace } }), want = { ...C.DEFAULTS, pace, colRamp: C.DEFAULTS.colRamp / pace }; // (the time between columns falls by so much a second)
    for (const k of times) want[k] = C.DEFAULTS[k] * pace;
    assert.deepEqual(cfg, want);
  }
});
test('a garrison gets its lost units back one at a time, the last by the time it says', () => {
  const c = quiet(), n = GARRISON.MA.length, at = []; guard(c, 'MA', ['INF']);
  for (let t = 0; t < 60; t += 0.1) for (const e of step(c, 0.1)) if (e.type === 'reinforced' && e.node === 'MA') at.push(c.t);
  assert.deepEqual(at.map((t) => Math.round(t / (c.cfg.garrisonRegen / n))), [1, 2, 3]);
});
test('raids go for tanks in the open far more often than for infantry in the open', () => {
  let tanks = 0; const games = 200;
  for (let seed = 1; seed <= games; seed++) {
    const c = createCampaign({ seed, cfg: { columns: false, ships: false, vary: false, raidHQ: 0, grace: 0, firstRaid: 0 } });
    hold(c, 'DM', 'XR'); put(c, 'DM', ['TNK', 'TNK', 'TNK']); put(c, 'XR', ['INF', 'INF', 'INF']);
    const raid = run(c, 20, 0.5).find((e) => e.type === 'spawn' && e.kind === 'raid'); tanks += raid.node === 'DM';
  }
  assert.ok(tanks / games > 0.7 && tanks / games < 0.9, `${tanks} of ${games}: four to one is wanted`);
});
