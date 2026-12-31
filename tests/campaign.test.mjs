import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MORSE } from '../src/morse.js';
import {
  NODES, GATES, REQ_CODE, inRange, seaNeighbours, unitCap, canHalve, moveOptions, halfOf, captureProgress, UNIT, neighbours, createCampaign, step, request, orderMove, directFire, gunReady,
  unitsAt, addUnit, spawnColumn, spawnRaid, spawnShip, reachable,
} from '../src/campaign.js';

const quiet = (extra = {}) => createCampaign({ seed: 7, cfg: { columns: false, raids: false, ships: false, ...extra } });
const run = (c, secs, dt = 0.1) => { const evs = []; for (let t = 0; t < secs - 1e-9; t += dt) evs.push(...step(c, dt)); return evs; };
const types = (evs) => evs.map((e) => e.type);

test('the map has nine places (HQ, six inland towns, one port and an island) and four gateways', () => {
  assert.equal(NODES.length, 9);
  assert.deepEqual(NODES.map((n) => n.id).sort(), ['DM', 'HQ', 'KE', 'LY', 'MA', 'OR', 'QH', 'XI', 'XR']);
  assert.equal(NODES.filter((n) => n.port).length, 3, 'HQ, Quarry Head and the island can take boats');
  assert.equal(NODES.filter((n) => n.hq).length, 1);
  assert.deepEqual(Object.keys(GATES).sort(), ['KE', 'LY', 'MA', 'OR']);
});

test('town codes all start with a different letter', () => {
  assert.equal(new Set(NODES.map((n) => n.code)).size, NODES.length);
});

test('roads join both ways and every town can be reached from HQ', () => {
  assert.deepEqual(neighbours('HQ').sort(), ['DM', 'LY', 'XR']);
  for (const n of NODES) for (const m of neighbours(n.id)) assert.ok(neighbours(m).includes(n.id));
  const seen = new Set(['HQ']); const todo = ['HQ'];
  while (todo.length) for (const m of neighbours(todo.pop())) if (!seen.has(m)) { seen.add(m); todo.push(m); }
  assert.equal(seen.size, NODES.length - 1, 'every place but the island is on the road net');
  assert.ok(!seen.has('XI'));
});

test('a new campaign: only HQ is held, the rest is garrisoned by the enemy', () => {
  const c = quiet();
  assert.equal(c.nodes.HQ.owner, 'own');
  for (const n of NODES) if (!n.hq) { assert.equal(c.nodes[n.id].owner, 'enemy'); assert.ok(c.nodes[n.id].garrison > 0); }
  assert.equal(c.result, null);
});

test('a request costs supply and the unit arrives at HQ after a delay', () => {
  const c = quiet();
  const before = c.supply;
  assert.equal(request(c, 'INF').ok, true);
  assert.equal(c.supply, before - UNIT.INF.cost);
  assert.equal(unitsAt(c, 'HQ').length, 0);
  const evs = run(c, c.cfg.arriveDelay + 0.5);
  assert.ok(types(evs).includes('arrive'));
  assert.deepEqual(unitsAt(c, 'HQ').map((u) => u.type), ['INF']);
});

test('a request is refused when supply is short', () => {
  const c = quiet();
  c.supply = 1;
  const r = request(c, 'TNK');
  assert.equal(r.ok, false);
  assert.equal(r.why, 'supply');
  assert.equal(c.supply, 1);
});

test('supply builds over time, and faster for each extra town held', () => {
  const a = quiet(), b = quiet();
  a.supply = b.supply = 0;
  b.nodes.DM.owner = 'own'; b.nodes.DM.garrison = 0; b.nodes.XR.owner = 'own'; b.nodes.XR.garrison = 0;
  run(a, 60); run(b, 60);
  assert.ok(a.supply > 5, 'base income too low: ' + a.supply);
  assert.ok(b.supply > a.supply + 2, 'towns should add income');
});

test('units can only be sent to a connected town', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ');
  const far = orderMove(c, 'HQ', 'KE');
  assert.equal(far.ok, false);
  assert.equal(far.why, 'not-connected');
  assert.equal(orderMove(c, 'HQ', 'DM').ok, true);
  assert.equal(unitsAt(c, 'HQ').length, 0, 'the stack has left');
});

test('an order with a unit type moves only that type', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ'); addUnit(c, 'TNK', 'HQ'); addUnit(c, 'AA', 'HQ');
  assert.equal(orderMove(c, 'HQ', 'DM', 'TNK').n, 1);
  assert.deepEqual(unitsAt(c, 'HQ').map((u) => u.type).sort(), ['AA', 'INF']);
});

test('an order with nothing to move is refused', () => {
  const c = quiet();
  assert.equal(orderMove(c, 'HQ', 'DM').why, 'no-units');
});

test('a strong stack takes a garrisoned town', () => {
  const c = quiet();
  for (const t of ['TNK', 'TNK', 'INF', 'INF']) addUnit(c, t, 'HQ');
  orderMove(c, 'HQ', 'DM');
  const evs = run(c, 90);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'DM'));
  assert.equal(c.nodes.DM.owner, 'own');
  assert.ok(unitsAt(c, 'DM').length >= 1, 'someone survives to hold it');
});

test('a lone infantry unit is lost against a large garrison and the town stays enemy', () => {
  const c = quiet();
  c.nodes.DM.garrison = 8;
  addUnit(c, 'INF', 'HQ');
  orderMove(c, 'HQ', 'DM');
  const evs = run(c, 90);
  assert.ok(types(evs).includes('unit-lost'));
  assert.equal(c.nodes.DM.owner, 'enemy');
});

test('a column enters at an open gateway and marches on HQ', () => {
  const c = quiet();
  const e = spawnColumn(c, 'LY', 4);
  const evs = run(c, 200);
  assert.ok(evs.some((x) => x.type === 'hq-hit'), 'an unopposed column reaches HQ');
  assert.ok(c.hqHp < c.cfg.hqHp);
  assert.ok(!c.enemies.includes(e));
});

test('no column spawns from a gateway the player holds', () => {
  const c = createCampaign({ seed: 3, cfg: { raids: false, ships: false } });
  for (const g of Object.keys(GATES)) { c.nodes[g].owner = 'own'; c.nodes[g].garrison = 0; }
  c.nodes.KE.owner = 'enemy'; c.nodes.KE.garrison = 3; // one left open so the game is not already won
  // held gateways are garrisoned: an empty one would be retaken by the column from Kessel and reopen
  for (const g of ['OR', 'MA', 'LY', 'HQ']) for (let i = 0; i < 4; i++) addUnit(c, 'TNK', g);
  const evs = run(c, 300);
  const from = new Set(evs.filter((x) => x.type === 'spawn' && x.kind === 'column' && !x.relief).map((x) => x.gate));
  assert.deepEqual([...from], ['KE']);
});

test('a column takes an undefended town of ours on its way', () => {
  const c = quiet();
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0;
  spawnColumn(c, 'LY', 5);
  const evs = run(c, 60);
  assert.ok(evs.some((x) => x.type === 'lost-node' && x.node === 'LY'));
  assert.equal(c.nodes.LY.owner, 'enemy');
});

test('units in a town fight a column that arrives, and can stop it', () => {
  const c = quiet();
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0;
  for (const t of ['TNK', 'TNK', 'INF']) addUnit(c, t, 'LY');
  spawnColumn(c, 'LY', 3);
  const evs = run(c, 120);
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed'));
  assert.equal(c.nodes.LY.owner, 'own');
});

test('HQ falling ends the campaign as a loss', () => {
  const c = quiet();
  c.hqHp = 1;
  spawnColumn(c, 'LY', 6);
  const evs = run(c, 250);
  assert.equal(c.result, 'lose');
  assert.ok(types(evs).includes('lose'));
  assert.deepEqual(step(c, 1), [], 'nothing happens after the end');
});

test('holding all four gateways for the set time wins', () => {
  const c = quiet();
  for (const g of Object.keys(GATES)) { c.nodes[g].owner = 'own'; c.nodes[g].garrison = 0; addUnit(c, 'INF', g); }
  const early = run(c, 1);
  assert.equal(c.result, null, 'touching all four is not enough');
  assert.ok(types(early).includes('hold-start'));
  const evs = run(c, c.cfg.winHold + 1);
  assert.equal(c.result, 'win');
  assert.ok(types(evs).includes('win'));
});

test('losing a gateway during the hold breaks it and the count starts again', () => {
  const c = quiet();
  for (const g of Object.keys(GATES)) { c.nodes[g].owner = 'own'; c.nodes[g].garrison = 0; addUnit(c, 'INF', g); }
  run(c, c.cfg.winHold * 0.6);
  const guard = unitsAt(c, 'KE')[0]; guard.node = null; // the infantry leave Zellen: it no longer counts
  const evs = run(c, 1);
  assert.ok(types(evs).includes('hold-broken'));
  assert.equal(c.holdFor, 0);
  guard.node = 'KE';
  run(c, c.cfg.winHold * 0.6);
  assert.equal(c.result, null, 'the earlier time does not count');
});

test('taking a gateway brings a counter-attack on it', () => {
  const c = createCampaign({ seed: 9, cfg: { raids: false, ships: false, firstCol: 9999 } });
  c.nodes.LY.garrison = 0.5;
  for (const t of ['TNK', 'TNK', 'TNK', 'INF']) addUnit(c, t, 'HQ');
  orderMove(c, 'HQ', 'LY');
  const evs = run(c, 40 + c.cfg.reliefDelay);
  assert.ok(evs.some((x) => x.type === 'capture' && x.node === 'LY'));
  const relief = evs.filter((x) => x.type === 'spawn' && x.relief);
  assert.ok(relief.length >= 1, 'a relief column should be sent');
  assert.equal(relief[0].gate, 'LY');
});

test('units holding one of our towns are dug in and outlast the same units attacking', () => {
  const dmg = (attacking) => {
    const c = quiet();
    if (attacking) { c.nodes.DM.garrison = 4; }
    else { c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0; const e = spawnColumn(c, 'LY', 4); e.from = 'XR'; e.to = 'DM'; e.line = { pts: [[0.6, 0.48], [0.6, 0.48]], cum: [0, 0], len: 0 }; }
    for (const t of ['INF', 'INF', 'INF']) addUnit(c, t, 'DM');
    const before = unitsAt(c, 'DM').reduce((a, u) => a + u.hp, 0);
    run(c, 6);
    return before - c.units.reduce((a, u) => a + u.hp, 0);
  };
  assert.ok(dmg(false) < dmg(true) * 0.75, `defending ${dmg(false)} vs attacking ${dmg(true)}`);
});

test('direct fire weakens a column and the gun must reload', () => {
  const c = quiet({ gunRange: 99 });
  const e = spawnColumn(c, 'LY', 6);
  assert.equal(gunReady(c, 'ground'), true);
  const r = directFire(c, e.id);
  assert.equal(r.ok, true);
  assert.equal(r.destroyed, false);
  assert.equal(e.str, 6 - c.cfg.gunDamage);
  assert.equal(gunReady(c, 'ground'), false);
  assert.equal(directFire(c, e.id).why, 'reloading');
  run(c, c.cfg.reload.ground + 0.2);
  assert.equal(gunReady(c, 'ground'), true);
});

test('direct fire destroys a weak column or a raid outright, and damages a ship', () => {
  const c = quiet({ gunRange: 99, airRange: 99 });
  const col = spawnColumn(c, 'LY', 2), raid = spawnRaid(c, 'HQ'), ship = spawnShip(c);
  assert.equal(directFire(c, col.id).destroyed, true);
  assert.equal(directFire(c, raid.id).destroyed, true);
  assert.equal(directFire(c, ship.id).destroyed, false);
  assert.equal(c.enemies.length, 1, 'only the damaged ship is left');
});

test('a raid bombs the units in its target town', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ'); addUnit(c, 'INF', 'HQ');
  const hp = () => unitsAt(c, 'HQ').reduce((a, u) => a + u.hp, 0);
  const before = hp();
  spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.ok(types(evs).includes('raid-bomb'));
  assert.ok(hp() < before);
});

test('AA guns in the town shoot a raid down before it bombs', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  addUnit(c, 'INF', 'DM'); addUnit(c, 'AA', 'DM'); addUnit(c, 'AA', 'DM');
  spawnRaid(c, 'DM');
  const evs = run(c, 60);
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.by === 'aa'));
  assert.ok(!types(evs).includes('raid-bomb'));
});

test('a ship that is not stopped damages HQ', () => {
  const c = quiet();
  spawnShip(c);
  const before = c.hqHp;
  run(c, 120);
  assert.equal(c.hqHp, before - 1);
});

test('a town cannot take more than the stack limit', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  for (let i = 0; i < c.cfg.stackMax; i++) addUnit(c, 'INF', 'DM');
  addUnit(c, 'INF', 'HQ');
  assert.equal(orderMove(c, 'HQ', 'DM').why, 'full');
});

test('the same seed gives the same campaign; a different seed does not', () => {
  const log = (seed) => { const c = createCampaign({ seed }); return JSON.stringify(run(c, 240, 0.25).map((e) => [e.type, e.kind, e.gate, e.node])); };
  assert.equal(log(11), log(11));
  assert.notEqual(log(11), log(12));
});

test('an empty town of ours has a town guard that stops one weak column, then needs time to recover', () => {
  const c = quiet();
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0; c.nodes.LY.guard = c.cfg.guardMax;
  spawnColumn(c, 'LY', c.cfg.guardMax - 0.5);
  const evs = run(c, 40);
  assert.ok(evs.some((x) => x.type === 'enemy-destroyed' && x.by === 'guard'));
  assert.equal(c.nodes.LY.owner, 'own');
  assert.ok(c.nodes.LY.guard < 1, 'the guard is spent');
  run(c, 200);
  assert.ok(c.nodes.LY.guard > c.cfg.guardMax * 0.9, 'and recovers with time');
});

test('a strong column still takes an empty town, but arrives weakened by the guard', () => {
  const c = quiet();
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0; c.nodes.LY.guard = c.cfg.guardMax;
  const e = spawnColumn(c, 'LY', 7);
  const evs = run(c, 40);
  assert.ok(evs.some((x) => x.type === 'lost-node' && x.node === 'LY'));
  assert.ok(e.str < 7 - c.cfg.guardMax + 0.01);
});

test('a town we capture starts with no guard: it has to be held while one forms', () => {
  const c = quiet();
  for (const t of ['TNK', 'TNK', 'TNK', 'INF']) addUnit(c, t, 'HQ');
  orderMove(c, 'HQ', 'DM');
  run(c, 60);
  assert.equal(c.nodes.DM.owner, 'own');
  assert.ok(c.nodes.DM.guard < c.cfg.guardMax * 0.6);
});

test('a stack can be sent through towns we hold to a town beyond them, without stopping', () => {
  const c = quiet();
  for (const id of ['DM']) { c.nodes[id].owner = 'own'; c.nodes[id].garrison = 0; }
  addUnit(c, 'INF', 'DM'); // a garrison on the way
  addUnit(c, 'TNK', 'HQ'); addUnit(c, 'TNK', 'HQ'); addUnit(c, 'TNK', 'HQ'); addUnit(c, 'INF', 'HQ');
  assert.deepEqual(reachable(c, 'HQ').sort(), ['DM', 'KE', 'LY', 'QH', 'XR']);
  assert.equal(orderMove(c, 'HQ', 'OR').why, 'not-connected', 'Yarmsby is beyond enemy-held Zellen and Perlenburg');
  assert.equal(orderMove(c, 'HQ', 'KE').ok, true);
  const evs = run(c, 160);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'KE'), 'the column reaches Zellen and takes it');
  assert.deepEqual(unitsAt(c, 'DM').map((u) => u.type), ['INF'], 'the garrison on the way is left where it is');
  assert.equal(unitsAt(c, 'DM').filter((u) => u.type === 'TNK').length, 0, 'and the tanks did not stop off');
});

test('a stack marching through a town that has fallen stops there and fights', () => {
  const c = quiet();
  for (const id of ['DM', 'KE']) { c.nodes[id].owner = 'own'; c.nodes[id].garrison = 0; }
  for (let i = 0; i < 2; i++) addUnit(c, 'TNK', 'HQ');
  addUnit(c, 'INF', 'HQ');
  orderMove(c, 'HQ', 'KE');
  c.nodes.DM.owner = 'enemy'; c.nodes.DM.garrison = 1.5; // falls while they are on the road
  const evs = run(c, 60);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'DM'), 'they retake Dunmoor');
  assert.equal(unitsAt(c, 'DM').length, 3, 'and stay there: the order ends where the road was cut');
});

test('nightfall settles an unfinished campaign by the towns and gateways held', () => {
  const few = quiet({ limit: 30 });
  run(few, 31);
  assert.equal(few.result, 'lose');
  assert.equal(few.reason, 'nightfall');
  const many = quiet({ limit: 30 });
  for (const id of ['DM', 'XR', 'LY', 'KE', 'OR']) { many.nodes[id].owner = 'own'; many.nodes[id].garrison = 0; } // six places with HQ
  addUnit(many, 'INF', 'LY'); addUnit(many, 'INF', 'KE'); addUnit(many, 'INF', 'OR'); // three gateways properly held
  run(many, 31);
  assert.equal(many.result, 'win');
  assert.equal(many.reason, 'nightfall');
});

test('every code the player keys in one workspace can be told apart at once (none starts another)', () => {
  const clash = (codes) => codes.some((a, i) => codes.some((b, j) => i !== j && MORSE[b].startsWith(MORSE[a])));
  const towns = NODES.map((n) => n.code), reqs = Object.values(REQ_CODE);
  assert.equal(new Set(towns).size, 9);
  assert.equal(clash(towns), false, 'road map codes');
  assert.equal(reqs.length, 4);
  assert.equal(clash(reqs), false, 'order form codes');
  for (const ch of [...towns, ...reqs]) assert.ok(MORSE[ch].length <= 4);
});

test('reinforcements cannot be requested into an HQ that marching stacks will fill', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0; c.supply = 20;
  for (let i = 0; i < 5; i++) addUnit(c, 'TNK', 'DM');
  orderMove(c, 'DM', 'HQ');
  assert.equal(request(c, 'INF').ok, true, 'one more fits');
  assert.equal(request(c, 'INF').why, 'full');
});

test('a stack too big for the town sends as many as fit, and the rest stay', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  addUnit(c, 'INF', 'DM');
  for (let i = 0; i < 6; i++) addUnit(c, 'TNK', 'HQ');
  const r = orderMove(c, 'HQ', 'DM');
  assert.equal(r.ok, true);
  assert.equal(r.n, 5);
  assert.equal(unitsAt(c, 'HQ').length, 1);
});

test('the battery cannot reach a column far from HQ', () => {
  const c = quiet();
  const far = spawnColumn(c, 'KE', 5), near = spawnColumn(c, 'LY', 5);
  near.s = near.line.len; // at Lyse, next door to HQ
  assert.equal(inRange(c, far), false);
  assert.equal(inRange(c, near), true);
  assert.equal(directFire(c, far.id).why, 'range');
  assert.equal(gunReady(c, 'ground'), true, 'a refused shot does not start the reload');
});

test('infantry dig in when holding a town; tanks do not', () => {
  const loss = (type) => {
    const c = quiet();
    c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
    const e = spawnColumn(c, 'LY', 12); e.from = 'XR'; e.to = 'DM'; e.line = { pts: [[0.6, 0.48], [0.6, 0.48]], cum: [0, 0], len: 0 };
    for (let i = 0; i < 3; i++) addUnit(c, type, 'DM');
    const before = c.units.reduce((a, u) => a + u.hp, 0);
    run(c, 2);
    return before - c.units.reduce((a, u) => a + u.hp, 0);
  };
  assert.ok(loss('INF') < loss('TNK') * 0.75, `infantry lost ${loss('INF')}, tanks lost ${loss('TNK')}`);
});

test('infantry are poor at assaulting a town compared with holding one', () => {
  const c = quiet();
  c.nodes.DM.garrison = 3;
  for (let i = 0; i < 3; i++) addUnit(c, 'INF', 'DM');
  run(c, 4);
  const byInf = 3 - c.nodes.DM.garrison;
  const d = quiet();
  d.nodes.DM.garrison = 3;
  addUnit(d, 'TNK', 'DM');
  run(d, 4);
  assert.ok(byInf < (3 - d.nodes.DM.garrison), 'three infantry should do less to a garrison than one tank');
});

test('the enemy holds off until the first town is taken or the grace time runs out', () => {
  const idle = createCampaign({ seed: 4, cfg: { raids: false, ships: false } });
  const early = run(idle, idle.cfg.grace - 5);
  assert.ok(!early.some((e) => e.type === 'spawn'), 'nothing before the grace time');
  const late = run(idle, 80);
  assert.ok(late.some((e) => e.type === 'spawn' && e.kind === 'column'));
});

test('holding all four gateways brings a final assault on every one of them', () => {
  const c = createCampaign({ seed: 6, cfg: { raids: false, ships: false } });
  for (const g of Object.keys(GATES)) { c.nodes[g].owner = 'own'; c.nodes[g].garrison = 0; addUnit(c, 'INF', g); }
  const evs = run(c, 3);
  assert.ok(types(evs).includes('hold-start'));
  assert.equal(new Set(evs.filter((e) => e.type === 'spawn' && e.relief).map((e) => e.gate)).size, 4);
});

test('units cost upkeep: a large tank force slows the supply coming in', () => {
  const lean = quiet(), heavy = quiet();
  lean.supply = heavy.supply = 0;
  for (let i = 0; i < 6; i++) addUnit(heavy, 'TNK', 'HQ');
  run(lean, 40); run(heavy, 40);
  assert.ok(heavy.supply < lean.supply * 0.6, `heavy ${heavy.supply.toFixed(1)} vs lean ${lean.supply.toFixed(1)}`);
  assert.ok(heavy.supply > 0, 'supply never stops altogether');
});

test('raids go for a stack with no A.A. cover far more often than one with it', () => {
  const hits = { DM: 0, XR: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    const c = createCampaign({ seed, cfg: { columns: false, ships: false, grace: 0, firstRaid: 1, raidBase: 12, raidMin: 12 } });
    for (const id of ['DM', 'XR']) { c.nodes[id].owner = 'own'; c.nodes[id].garrison = 0; }
    for (let i = 0; i < 3; i++) { addUnit(c, 'TNK', 'DM'); addUnit(c, 'TNK', 'XR'); }
    addUnit(c, 'AA', 'XR');
    for (const e of run(c, 60, 0.25)) if (e.type === 'spawn' && e.kind === 'raid' && hits[e.node] !== undefined) hits[e.node]++;
  }
  assert.ok(hits.DM > hits.XR * 2, `uncovered ${hits.DM}, covered ${hits.XR}`);
});

test('bombs fall on tanks before anything else in the stack', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ'); addUnit(c, 'INF', 'HQ'); const t = addUnit(c, 'TNK', 'HQ');
  spawnRaid(c, 'HQ');
  run(c, 60);
  const inf = c.units.filter((u) => u.type === 'INF');
  assert.ok(!c.units.includes(t) || t.hp < UNIT.TNK.hp - 2, 'the tank took the bombs');
  assert.ok(inf.every((u) => u.hp === UNIT.INF.hp), 'the infantry were not touched while a tank stood');
});

test('infantry holding a town stand in front of the tanks', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  const e = spawnColumn(c, 'LY', 8); e.from = 'XR'; e.to = 'DM'; e.line = { pts: [[0.6, 0.48], [0.6, 0.48]], cum: [0, 0], len: 0 };
  const inf = addUnit(c, 'INF', 'DM'), tank = addUnit(c, 'TNK', 'DM');
  run(c, 2);
  assert.ok(inf.hp < UNIT.INF.hp, 'the infantry took the fire');
  assert.equal(tank.hp, UNIT.TNK.hp, 'the tank behind them did not');
});

test('tanks break a garrison but cannot take the town; infantry arriving take it', () => {
  const c = quiet();
  c.nodes.DM.garrison = 1;
  for (let i = 0; i < 3; i++) addUnit(c, 'TNK', 'HQ');
  orderMove(c, 'HQ', 'DM');
  const first = run(c, 60);
  assert.ok(c.nodes.DM.garrison < 0.5, 'the garrison is broken');
  assert.equal(c.nodes.DM.owner, 'enemy', 'but with no infantry the town is not ours');
  assert.ok(!first.some((e) => e.type === 'capture'));
  addUnit(c, 'INF', 'HQ');
  orderMove(c, 'HQ', 'DM', 'INF');
  const then = run(c, 60);
  assert.ok(then.some((e) => e.type === 'capture' && e.node === 'DM'));
  assert.equal(c.nodes.DM.owner, 'own');
});

test('a gateway only counts toward victory while infantry are in it', () => {
  const c = quiet();
  for (const g of Object.keys(GATES)) { c.nodes[g].owner = 'own'; c.nodes[g].garrison = 0; addUnit(c, 'TNK', g); }
  run(c, c.cfg.winHold + 5);
  assert.equal(c.result, null, 'tanks alone do not hold a gateway');
  for (const g of Object.keys(GATES)) addUnit(c, 'INF', g);
  run(c, c.cfg.winHold + 5);
  assert.equal(c.result, 'win');
});

test('the sea joins the ports and the island, and the island cannot be reached by road', () => {
  assert.deepEqual(neighbours('XI'), []);
  assert.deepEqual(seaNeighbours('XI').sort(), ['HQ', 'QH']);
  assert.ok(neighbours('QH').length >= 1, 'the port is also on the road net');
});

test('troops cannot cross the sea without a boat', () => {
  const c = quiet();
  for (let i = 0; i < 3; i++) addUnit(c, 'INF', 'HQ');
  assert.ok(!reachable(c, 'HQ').includes('XI'));
  assert.equal(orderMove(c, 'HQ', 'XI').why, 'not-connected');
});

test('a boat carries up to three units across the sea and they can take the island', () => {
  const c = quiet();
  c.nodes.XI.garrison = 0.5;
  addUnit(c, 'BOAT', 'HQ');
  for (let i = 0; i < 4; i++) addUnit(c, 'INF', 'HQ');
  assert.ok(reachable(c, 'HQ', true).includes('XI'));
  const r = orderMove(c, 'HQ', 'XI');
  assert.equal(r.ok, true);
  assert.equal(r.n, 4, 'the boat and three passengers');
  assert.equal(unitsAt(c, 'HQ').length, 1, 'the fourth is left on the quay');
  const evs = run(c, 120);
  assert.ok(evs.some((e) => e.type === 'capture' && e.node === 'XI'));
});

test('enemy ships sail from the island: taking it stops them', () => {
  const open = createCampaign({ seed: 5, cfg: { columns: false, raids: false, grace: 0, firstShip: 5, shipBase: 30, shipMin: 30 } });
  assert.ok(run(open, 120, 0.25).some((e) => e.type === 'spawn' && e.kind === 'ship'));
  const taken = createCampaign({ seed: 5, cfg: { columns: false, raids: false, grace: 0, firstShip: 5, shipBase: 30, shipMin: 30 } });
  taken.nodes.XI.owner = 'own'; taken.nodes.XI.garrison = 0;
  assert.ok(!run(taken, 120, 0.25).some((e) => e.type === 'spawn' && e.kind === 'ship'));
});

test('boats in port sink a raiding ship before it arrives', () => {
  const c = quiet();
  addUnit(c, 'BOAT', 'HQ'); addUnit(c, 'BOAT', 'HQ');
  spawnShip(c);
  const evs = run(c, 120);
  assert.ok(evs.some((e) => e.type === 'enemy-destroyed' && e.by === 'boats'));
  assert.equal(c.hqHp, c.cfg.hqHp);
});

test('a ship reaching an undefended port of ours lands a party and takes it', () => {
  const c = quiet();
  c.nodes.QH.owner = 'own'; c.nodes.QH.garrison = 0;
  spawnShip(c, 'QH');
  const evs = run(c, 120);
  assert.ok(evs.some((e) => e.type === 'lost-node' && e.node === 'QH'));
  assert.equal(c.nodes.QH.owner, 'enemy');
});

test('an order by road never takes the boats along', () => {
  const c = quiet();
  addUnit(c, 'BOAT', 'HQ'); addUnit(c, 'INF', 'HQ'); addUnit(c, 'TNK', 'HQ');
  const r = orderMove(c, 'HQ', 'DM');
  assert.equal(r.n, 2);
  assert.deepEqual(unitsAt(c, 'HQ').map((u) => u.type), ['BOAT']);
});

// ---- round 2 of the critique loop
test('infantry cannot shoot down a raid: that takes A.A. guns', () => {
  const c = quiet();
  for (let i = 0; i < 6; i++) addUnit(c, 'INF', 'HQ');
  spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.ok(types(evs).includes('raid-bomb'));
  assert.ok(!evs.some((e) => e.type === 'enemy-destroyed'));
});

test('six infantry cannot storm a gateway, but tanks with one infantry unit can', () => {
  const storm = (stack) => {
    const c = quiet({ vary: false });
    c.nodes.LY.garrison = 6;
    for (const t of stack) addUnit(c, t, 'HQ');
    orderMove(c, 'HQ', 'LY');
    run(c, 150);
    return c.nodes.LY.owner;
  };
  assert.equal(storm(['INF', 'INF', 'INF', 'INF', 'INF', 'INF']), 'enemy');
  assert.equal(storm(['TNK', 'TNK', 'TNK', 'TNK', 'INF']), 'own');
});

test('a garrison left alone recovers its strength; one under attack does not', () => {
  const c = quiet({ vary: false });
  const base = c.nodes.DM.garrison;
  c.nodes.DM.garrison = base * 0.3;
  run(c, 120);
  assert.ok(c.nodes.DM.garrison > base * 0.9, 'recovered: ' + c.nodes.DM.garrison);
  assert.ok(c.nodes.DM.garrison <= base + 1e-6);
});

test('there is a command limit on the size of the army, and it grows with towns held', () => {
  const c = quiet();
  c.supply = 999; c.cfg.supplyMax = 999;
  let n = 0;
  for (let i = 0; i < 40; i++) { const r = request(c, 'INF'); if (!r.ok) { assert.ok(['limit', 'full'].includes(r.why)); break; } n++; run(c, c.cfg.arriveDelay + 0.2); if (unitsAt(c, 'HQ').length >= 5) unitsAt(c, 'HQ').forEach((u) => (u.node = '_')); }
  const small = c.units.length;
  assert.ok(small <= c.cfg.unitBase + 1, 'capped near the base limit: ' + small);
  for (const id of ['DM', 'XR', 'LY']) { c.nodes[id].owner = 'own'; c.nodes[id].garrison = 0; }
  unitsAt(c, 'HQ').forEach((u) => (u.node = 'XR'));
  assert.equal(request(c, 'INF').ok, true, 'more towns, more command');
});

test('a hit pins a column: it stops where it is for a while', () => {
  const c = quiet({ gunRange: 99 });
  const e = spawnColumn(c, 'LY', 9);
  run(c, 2);
  directFire(c, e.id);
  const at = e.s;
  run(c, c.cfg.pin - 1);
  assert.equal(e.s, at, 'pinned');
  run(c, 3);
  assert.ok(e.s > at, 'then it moves again');
});

test('the enemy sends stronger columns as we take more inland towns (ports and the island do not provoke it)', () => {
  const strength = (captures) => {
    const c = createCampaign({ seed: 2, cfg: { raids: false, ships: false, grace: 0, vary: false } });
    (captures < 0 ? ['QH', 'XI'] : ['DM', 'XR', 'LY', 'KE'].slice(0, captures)).forEach((id) => { c.nodes[id].owner = 'own'; c.nodes[id].garrison = 0; });
    let top = 0;
    for (let t = 0; t < 60; t += 0.1) { step(c, 0.1); top = Math.max(top, ...c.enemies.filter((e) => e.kind === 'column' && !e.relief).map((e) => e.str)); }
    return top;
  };
  assert.equal(strength(-2), strength(0), 'the port and the island held: no stronger');
  assert.ok(strength(4) > strength(0) + 0.7, `${strength(6)} vs ${strength(0)}`);
});

test('while the enemy holds the island, its ships blockade our supply', () => {
  const blocked = quiet(), free = quiet();
  free.nodes.XI.owner = 'own'; free.nodes.XI.garrison = 0; free.nodes.XI.guard = 0;
  blocked.supply = free.supply = 0;
  // compare like with like: give the blocked side one extra inland town so both hold two places
  blocked.nodes.DM.owner = 'own'; blocked.nodes.DM.garrison = 0;
  run(blocked, 30); run(free, 30);
  assert.ok(blocked.supply < free.supply * 0.85, `${blocked.supply.toFixed(2)} vs ${free.supply.toFixed(2)}`);
});

test('units rest and recover in a town we hold when nothing is attacking it', () => {
  const c = quiet();
  const u = addUnit(c, 'TNK', 'HQ'); u.hp = 2;
  run(c, 40);
  assert.ok(u.hp > 3.5 && u.hp <= UNIT.TNK.hp);
});

test('infantry are let into a full town whose garrison is broken, so they can take it', () => {
  const c = quiet();
  c.nodes.DM.garrison = 0.3;
  for (let i = 0; i < 6; i++) addUnit(c, 'TNK', 'HQ');
  orderMove(c, 'HQ', 'DM');
  run(c, 50);
  assert.equal(unitsAt(c, 'DM').length, 6);
  assert.equal(c.nodes.DM.owner, 'enemy');
  addUnit(c, 'INF', 'HQ');
  assert.equal(orderMove(c, 'HQ', 'DM', 'INF').ok, true);
  run(c, 50);
  assert.equal(c.nodes.DM.owner, 'own');
});

test('the A.A. gun at HQ only reaches raids near HQ: forward stacks need their own A.A. guns', () => {
  const c = quiet();
  addUnit(c, 'TNK', 'MA');
  const far = spawnRaid(c, 'MA');
  run(c, 3);
  assert.equal(inRange(c, far), false);
  assert.equal(directFire(c, far.id).why, 'range');
  const near = spawnRaid(c, 'HQ');
  run(c, 400 / 10, 0.1);
  assert.ok(!c.enemies.includes(near) || inRange(c, near));
});

test('the blockade also holds back reinforcements: taking the island raises the command limit by more than a town', () => {
  const c = quiet();
  const before = unitCap(c);
  c.nodes.DM.owner = 'own';
  const town = unitCap(c) - before;
  c.nodes.DM.owner = 'enemy'; c.nodes.XI.owner = 'own';
  assert.ok(unitCap(c) - before >= town + 4, `${unitCap(c) - before} vs ${town}`);
});

// ---- round 3 of the critique loop
test('a ship takes two hits from the destroyer, or one if our boats have already mauled it', () => {
  const c = quiet();
  const ship = spawnShip(c);
  assert.equal(directFire(c, ship.id).destroyed, false, 'first hit only damages it');
  run(c, c.cfg.reload.sea + 0.2);
  assert.equal(directFire(c, ship.id).destroyed, true);
});

test('two dug-in infantry hold a gateway against the first counter-attack', () => {
  const c = quiet({ vary: false });
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0;
  addUnit(c, 'INF', 'LY'); addUnit(c, 'INF', 'LY');
  spawnColumn(c, 'LY', c.cfg.reliefStr + 0.75, true);
  run(c, 120);
  assert.equal(c.nodes.LY.owner, 'own');
  assert.ok(unitsAt(c, 'LY').length >= 1);
});

// ---- round 4 of the critique loop
test('a bomber that reaches Port Halden costs HQ strength, even with troops there', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ');
  const before = c.hqHp;
  spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.equal(c.hqHp, before - 1);
  assert.ok(evs.some((e) => e.type === 'hq-hit' && e.by === 'raid'));
});

test('a set share of raids goes for Port Halden whatever else is on the map', () => {
  const c = createCampaign({ seed: 3, cfg: { columns: false, ships: false, grace: 0, raidHQ: 1 } });
  for (let i = 0; i < 4; i++) addUnit(c, 'TNK', 'MA'); // a tempting stack far from HQ
  const evs = run(c, 200);
  const raids = evs.filter((e) => e.type === 'spawn' && e.kind === 'raid');
  assert.ok(raids.length >= 2);
  assert.ok(raids.every((e) => e.node === 'HQ'));
});

// ---- round 5 of the critique loop
test('field A.A. guns cannot reach bombers bound for Port Halden (only the HQ gun can), but still guard their own town', () => {
  const c = quiet();
  addUnit(c, 'AA', 'HQ'); addUnit(c, 'AA', 'HQ');
  const before = c.hqHp;
  spawnRaid(c, 'HQ');
  const evs = run(c, 60);
  assert.ok(!evs.some((e) => e.type === 'enemy-destroyed'), 'the raid got through');
  assert.equal(c.hqHp, before - 1);
  const d = quiet();
  d.nodes.DM.owner = 'own'; d.nodes.DM.garrison = 0;
  addUnit(d, 'AA', 'DM'); addUnit(d, 'TNK', 'DM');
  spawnRaid(d, 'DM');
  assert.ok(run(d, 60).some((e) => e.type === 'enemy-destroyed' && e.by === 'aa'));
});

// ---- Half the stack
test('HALF sends half of each arm and leaves the rest: the odd tank goes, the odd infantry stays to hold', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  for (const t of ['TNK', 'TNK', 'TNK', 'TNK', 'INF', 'INF', 'INF', 'AA']) addUnit(c, t, 'HQ');
  const r = orderMove(c, 'HQ', 'DM', 'HALF');
  assert.equal(r.ok, true);
  const left = unitsAt(c, 'HQ').map((u) => u.type).sort().join(',');
  assert.equal(left, 'INF,INF,TNK,TNK', 'two tanks and two of the three infantry stay; the single A.A. gun goes');
  assert.equal(r.n, 4);
});

test('HALF by sea: the boat goes, with half of each other arm', () => {
  const c = quiet();
  for (const t of ['BOAT', 'TNK', 'TNK', 'INF', 'INF']) addUnit(c, t, 'HQ');
  const r = orderMove(c, 'HQ', 'XI', 'HALF');
  assert.equal(r.ok, true);
  assert.equal(r.sea, true);
  assert.equal(unitsAt(c, 'HQ').map((u) => u.type).sort().join(','), 'INF,TNK');
});

test('canHalve: only a stack with two or more of some arm can be halved', () => {
  const c = quiet();
  addUnit(c, 'TNK', 'HQ'); addUnit(c, 'INF', 'HQ');
  assert.equal(canHalve(c, 'HQ'), false);
  addUnit(c, 'INF', 'HQ');
  assert.equal(canHalve(c, 'HQ'), true);
});

// ---- what a selected stack can do, for the road map to show
test('moveOptions lists where a stack can go and the roads it would use, and nothing else', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ');
  let o = moveOptions(c, 'HQ');
  assert.deepEqual(o.land.slice().sort(), ['DM', 'LY', 'XR']);
  assert.deepEqual(o.sea, []);
  assert.equal(o.edges.length, 3);
  assert.ok(o.edges.every((e) => e.a === 'HQ' && !e.sea));
  // taking Belmoor opens the towns beyond it, by the road through it
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  o = moveOptions(c, 'HQ');
  assert.ok(o.land.includes('KE') && o.land.includes('QH'));
  assert.ok(o.edges.some((e) => (e.a === 'DM' && e.b === 'KE') || (e.a === 'KE' && e.b === 'DM')));
  assert.ok(!o.edges.some((e) => e.a === 'OR' || e.b === 'OR'), 'no road shown to a town that cannot be reached');
});

test('moveOptions adds sea crossings only for a stack with a boat, and only to places the road does not reach', () => {
  const c = quiet();
  addUnit(c, 'INF', 'HQ');
  assert.deepEqual(moveOptions(c, 'HQ').sea, []);
  addUnit(c, 'BOAT', 'HQ');
  const o = moveOptions(c, 'HQ');
  assert.deepEqual(o.sea.slice().sort(), ['QH', 'XI']);
  assert.equal(o.edges.filter((e) => e.sea).length, 2);
});

test('HALF never takes the last infantry out of a town: a gateway stays secured', () => {
  const c = quiet();
  c.nodes.LY.owner = 'own'; c.nodes.LY.garrison = 0; c.nodes.XR.owner = 'own'; c.nodes.XR.garrison = 0;
  addUnit(c, 'TNK', 'LY'); addUnit(c, 'TNK', 'LY'); addUnit(c, 'INF', 'LY');
  assert.equal(orderMove(c, 'LY', 'XR', 'HALF').ok, true);
  assert.equal(unitsAt(c, 'LY').map((u) => u.type).sort().join(','), 'INF,TNK');
  assert.deepEqual(halfOf([{ id: 1, type: 'INF' }]).length, 0);
});

// ---- how far along the taking of a town is, for the ring drawn round it
test('captureProgress runs from 0 to 1 as a garrison is worn down, and is null when nothing is happening there', () => {
  const c = quiet({ vary: false });
  assert.equal(captureProgress(c, 'DM'), null, 'untouched enemy town');
  assert.equal(captureProgress(c, 'HQ'), null, 'our own town');
  for (let i = 0; i < 3; i++) addUnit(c, 'TNK', 'HQ');
  addUnit(c, 'INF', 'HQ');
  orderMove(c, 'HQ', 'DM');
  let last = -1, seen = 0;
  for (let t = 0; t < 80 && c.nodes.DM.owner === 'enemy'; t += 0.1) {
    step(c, 0.1);
    const p = captureProgress(c, 'DM');
    if (p === null) continue;
    assert.ok(p >= last - 1e-9 && p >= 0 && p <= 1, 'never goes backwards while the fight is on: ' + p);
    last = p; seen++;
  }
  assert.ok(seen > 5 && last > 0.5, `progress was reported during the fight (${seen} samples, last ${last})`);
  assert.equal(c.nodes.DM.owner, 'own');
  assert.equal(captureProgress(c, 'DM'), null, 'taken: nothing more to show');
});

test('captureProgress is 1 at a broken town that is waiting for infantry', () => {
  const c = quiet();
  c.nodes.DM.garrison = 0;
  addUnit(c, 'TNK', 'DM');
  assert.equal(captureProgress(c, 'DM'), 1);
});

test('a stack of boats alone is only offered the sea: boats do not march', () => {
  const c = quiet();
  c.nodes.DM.owner = 'own'; c.nodes.DM.garrison = 0;
  addUnit(c, 'BOAT', 'HQ');
  const o = moveOptions(c, 'HQ');
  assert.deepEqual(o.land, []);
  assert.deepEqual(o.sea.slice().sort(), ['QH', 'XI']);
  assert.ok(o.edges.every((e) => e.sea));
  for (const to of o.sea) { const d = createCampaign({ seed: 7, cfg: { columns: false, raids: false, ships: false } }); addUnit(d, 'BOAT', 'HQ'); assert.equal(orderMove(d, 'HQ', to).ok, true, 'every place offered can really be ordered: ' + to); }
});
