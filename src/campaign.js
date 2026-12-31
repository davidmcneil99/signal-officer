// Campaign rules engine. Pure and seeded: no drawing, no clock, no DOM. Tested in tests/campaign.test.mjs and
// balanced by tests/balance.mjs. The 3D side (campaignView.js) only draws this state and passes orders in.
import { smoothPath, MAP_W, MAP_H } from './geo.js';

// upkeep: supply per second the unit eats (tanks are thirsty: a big tank force starves the supply line).
// assault: how well the unit attacks an enemy-held town (1 = full). dig: whether it digs in when holding one of ours.
export const UNIT = {
  INF: { name: 'Infantry', cost: 2, upkeep: 0.004, hp: 4, atk: 1.0, assault: 0.12, dig: true, aa: 0, speed: 0.55, front: 1 },
  TNK: { name: 'Tanks', cost: 4, upkeep: 0.013, hp: 7, atk: 2.4, assault: 1, dig: false, aa: 0, speed: 0.9, front: 0 },
  AA: { name: 'A.A. guns', cost: 3, upkeep: 0.006, hp: 3, atk: 0.3, assault: 1, dig: false, aa: 2.5, speed: 0.5, front: 2 },
  // a boat carries up to three units between ports and fights enemy ships (naval); it is no use in a land fight
  BOAT: { name: 'Boats', cost: 3, upkeep: 0.006, hp: 5, atk: 0.1, assault: 0.2, dig: false, aa: 0, naval: 1.4, carries: 3, speed: 1.3, front: 3 },
};

// id: used inside the engine. code: the single letter the player keys for the town on the road map.
// Town and unit codes are all four-mark letters, so none is the start of another and each registers at once.
export const NODES = [
  { id: 'HQ', code: 'H', name: 'PORT HALDEN', uv: [0.535, 0.845], hq: true, garrison: 0 },
  { id: 'DM', code: 'B', name: 'BELMOOR', uv: [0.60, 0.48], garrison: 3 },
  { id: 'XR', code: 'C', name: 'CROSS HOLLOW', uv: [0.72, 0.52], garrison: 3 },
  { id: 'LY', code: 'L', name: 'LYSE', uv: [0.80, 0.71], garrison: 8 },
  { id: 'KE', code: 'Z', name: 'ZELLEN', uv: [0.62, 0.12], garrison: 10 },
  { id: 'OR', code: 'Y', name: 'YARMSBY', uv: [0.84, 0.14], garrison: 10 },
  { id: 'MA', code: 'P', name: 'PERLENBURG', uv: [0.90, 0.26], garrison: 12 },
  // on the water: a port on the coast, and the island the enemy's ships sail from
  { id: 'QH', code: 'Q', name: 'QUARRY HEAD', uv: [0.385, 0.575], garrison: 4, port: true },
  { id: 'XI', code: 'X', name: 'XANDER ISLE', uv: [0.135, 0.42], garrison: 4, port: true, island: true },
];
NODES[0].port = true;
export const REQ_CODE = { INF: 'I', TNK: 'M', AA: 'A', BOAT: 'N' }; // order form: the four two-mark letters
// Gateways: the towns the enemy enters through, and where on the sheet edge each column starts.
export const GATES = { KE: [0.60, -0.05], OR: [0.86, -0.05], MA: [1.05, 0.21], LY: [1.05, 0.70] };
// Roads. The optional third item bends the line to follow the road drawn on the map.
export const EDGES = [
  ['HQ', 'DM', [[0.565, 0.66]]], ['HQ', 'XR', [[0.63, 0.68]]], ['HQ', 'LY', [[0.68, 0.79]]],
  ['DM', 'XR'], ['XR', 'LY', [[0.82, 0.60]]], ['QH', 'DM', [[0.49, 0.52]]],
  // the west road to Zellen runs through the village of Faubrey, the east road to Perlenburg through Valmont
  ['DM', 'KE', [[0.57, 0.30]]], ['XR', 'MA', [[0.78, 0.36]]], ['KE', 'OR', [[0.73, 0.10]]], ['OR', 'MA'],
];
// Villages printed on the maps for bearings. They are not places to take.
export const VILLAGES = [{ name: 'Faubrey', uv: [0.57, 0.30] }, { name: 'Valmont', uv: [0.78, 0.36] }, { name: 'Juniper Bay', uv: [0.37, 0.215] }];
// Sea routes between ports. Only a stack with a boat can use them.
export const SEA_EDGES = [
  ['HQ', 'QH', [[0.40, 0.80], [0.345, 0.68]]], ['QH', 'XI', [[0.27, 0.52]]], ['HQ', 'XI', [[0.39, 0.90], [0.24, 0.72]]],
];

export const DEFAULTS = {
  limit: 1200, nightTowns: 6, nightGates: 3, // seconds until nightfall, and the towns we must hold then for it to count as a win
  pace: 1, // stretches the enemy's whole timetable: above 1 is gentler, below 1 is harsher (see LEVELS)
  garrisonMul: 0.6, speedMul: 0.65, vary: true,
  startSupply: 6, supplyBase: 1 / 6, supplyTown: 0.1, supplyMax: 20, supplyFloor: 0.03, arriveDelay: 4, stackMax: 6, hqHp: 6,
  enemyDps: 0.1, ownDps: 0.11, dugIn: 0.55, gunDamage: 3, gunRange: 8.5, airRange: 8, reload: { ground: 7, air: 6, sea: 14 }, hqAssault: 3,
  garrisonRegen: 60, // seconds for a garrison we leave alone to recover its full strength
  unitBase: 13, unitPerTown: 3, blockadeUnits: 5, // command limit: the size of army HQ can run, and what each town held adds
  pin: 6, colCap: 0.2, blockade: 0.45, heal: 0.05,
  grace: 75, // the enemy holds off this long, or until our first town is taken
  columns: true, colStr: 3, colGrow: 150, colStrMax: 10, colBase: 150, colMin: 60, colRamp: 0.05, firstCol: 20, colSpeed: 0.2,
  reliefDelay: 25, reliefEvery: 120, reliefStr: 3.5, winHold: 60, guardMax: 2.5, guardRegen: 0.025,
  raids: true, raidHp: 3.5, raidBomb: 6, raidHQ: 0.55, raidSpeed: 0.45, aaRange: 3.2, firstRaid: 45, raidBase: 38, raidMin: 22,
  ships: true, shipSpeed: 0.24, shipHp: 4, shipShell: 4, navalRange: 4, firstShip: 90, shipBase: 50, shipMin: 28,
};
// Difficulty levels offered on the start menu.
export const LEVELS = {
  recruit: { name: 'RECRUIT', pace: 2.0 },
  regular: { name: 'REGULAR', pace: 1.1 },
  veteran: { name: 'VETERAN', pace: 0.62 },
};
const PACED = ['grace', 'colGrow', 'colBase', 'colMin', 'firstCol', 'reliefDelay', 'reliefEvery', 'firstRaid', 'raidBase', 'raidMin', 'firstShip', 'shipBase', 'shipMin'];

// ---- geometry: lengths are in map units (the same units the 3D scene uses)
const NODE = Object.fromEntries(NODES.map((n) => [n.id, n]));
const dist = (a, b) => Math.hypot((a[0] - b[0]) * MAP_W, (a[1] - b[1]) * MAP_H);
function makeLine(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
export function lineAt(line, s) {
  s = Math.min(Math.max(s, 0), line.len);
  let i = 1;
  while (i < line.cum.length - 1 && line.cum[i] < s) i++;
  const t = (s - line.cum[i - 1]) / Math.max(1e-9, line.cum[i] - line.cum[i - 1]);
  const a = line.pts[i - 1], b = line.pts[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
const LINES = {}, ADJ = Object.fromEntries(NODES.map((n) => [n.id, []])), SADJ = Object.fromEntries(NODES.map((n) => [n.id, []]));
for (const [a, b, via = []] of SEA_EDGES) {
  const pts = smoothPath([NODE[a].uv, ...via, NODE[b].uv], 6);
  LINES['~' + a + '|' + b] = makeLine(pts);
  LINES['~' + b + '|' + a] = makeLine(pts.slice().reverse());
  SADJ[a].push(b); SADJ[b].push(a);
}
for (const [a, b, via = []] of EDGES) {
  const pts = [NODE[a].uv, ...via, NODE[b].uv];
  LINES[a + '|' + b] = makeLine(pts);
  LINES[b + '|' + a] = makeLine(pts.slice().reverse());
  ADJ[a].push(b); ADJ[b].push(a);
}
for (const [g, uv] of Object.entries(GATES)) LINES['>' + g] = makeLine([uv, NODE[g].uv]);
export const neighbours = (id) => (ADJ[id] || []).slice();
export const seaNeighbours = (id) => (SADJ[id] || []).slice();
export const edgeLine = (a, b) => LINES[a + '|' + b];

// next town on the shortest road from a to b
// road distance from every town to b
function roadTo(b) {
  const d = { [b]: 0 }, todo = [b];
  while (todo.length) {
    todo.sort((x, y) => d[x] - d[y]);
    const n = todo.shift();
    for (const m of ADJ[n]) { const nd = d[n] + LINES[n + '|' + m].len; if (d[m] === undefined || nd < d[m]) { d[m] = nd; todo.push(m); } }
  }
  return d;
}
const ROAD = Object.fromEntries(NODES.map((n) => [n.id, roadTo(n.id)]));
export function nextHop(a, b) {
  const d = ROAD[b];
  return ADJ[a].reduce((best, m) => (d[m] + LINES[a + '|' + m].len < d[best] + LINES[a + '|' + best].len ? m : best));
}
// A column makes for the nearest town we hold: ground left empty behind the front gets retaken.
function columnTarget(c, from) {
  let best = 'HQ';
  for (const n of NODES) if (n.id !== from && c.nodes[n.id].owner === 'own' && ROAD[n.id][from] !== undefined && ROAD[n.id][from] < ROAD[best][from]) best = n.id;
  return best;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- state
export function createCampaign({ seed = 1, cfg = {} } = {}) {
  const c = {
    cfg: { ...DEFAULTS, ...cfg, reload: { ...DEFAULTS.reload, ...(cfg.reload || {}) } },
    seed,
    rand: mulberry(seed), t: 0, et: 0, started: false, reason: null, supply: 0, hqHp: 0, result: null, nextId: 1,
    nodes: Object.fromEntries(NODES.map((n) => [n.id, { id: n.id, owner: n.hq ? 'own' : 'enemy', garrison: n.garrison * (cfg.garrisonMul ?? DEFAULTS.garrisonMul), guard: 0 }])),
    units: [], groups: [], enemies: [], pending: [], reload: { ground: 0, air: 0, sea: 0 }, queue: [],
    next: { col: {}, raid: 0, ship: 0 }, relief: {}, holdFor: 0,
    stats: { requested: 0, lost: 0, destroyed: 0, captures: 0, shots: 0 },
  };
  for (const k of PACED) c.cfg[k] *= c.cfg.pace;
  c.cfg.colRamp /= c.cfg.pace;
  c.supply = c.cfg.startSupply; c.hqHp = c.cfg.hqHp;
  if (c.cfg.vary) for (const n of NODES) if (!n.hq) c.nodes[n.id].garrison *= 0.8 + c.rand() * 0.45; // no two campaigns open alike
  for (const n of NODES) c.nodes[n.id].base = c.nodes[n.id].garrison;
  const gates = Object.keys(GATES).sort(() => c.rand() - 0.5);
  gates.forEach((g, i) => { c.next.col[g] = c.cfg.firstCol + i * 20 + c.rand() * 8; });
  c.next.raid = c.cfg.firstRaid + c.rand() * 10; c.next.ship = c.cfg.firstShip + c.rand() * 10;
  return c;
}

export const unitsAt = (c, node) => c.units.filter((u) => u.node === node);
// Half of a stack, arm by arm. The odd unit of an arm goes, except infantry: the odd infantry stays,
// so a town is never stripped of the only unit that can hold it.
export const halfOf = (us) => Object.keys(UNIT).flatMap((t) => { const of = us.filter((u) => u.type === t).sort((a, b) => a.id - b.id); return of.slice(0, t === 'INF' ? Math.floor(of.length / 2) : Math.ceil(of.length / 2)); });
// can the stack here be split in half? Only if it has two or more of some arm (boats aside).
export const canHalve = (c, node) => Object.keys(UNIT).some((t) => t !== 'BOAT' && unitsAt(c, node).filter((u) => u.type === t).length >= 2);
export const heldTowns = (c) => NODES.filter((n) => c.nodes[n.id].owner === 'own').length;
// supply coming in per second: the base rate, more for each town held, less the upkeep of every unit in the field
// while the enemy holds the island its ships blockade the port, and a share of the supply never arrives
export const blockaded = (c) => c.nodes.XI.owner === 'enemy';
export const supplyRate = (c) => Math.max(c.cfg.supplyFloor, (c.cfg.supplyBase + c.cfg.supplyTown * (heldTowns(c) - 1)) * (blockaded(c) ? 1 - c.cfg.blockade : 1) - c.units.reduce((a, u) => a + UNIT[u.type].upkeep, 0));
// the command limit: how many units HQ can run. Every town held raises it.
export const unitCap = (c) => c.cfg.unitBase + c.cfg.unitPerTown * (heldTowns(c) - 1) - (blockaded(c) ? c.cfg.blockadeUnits : 0);
// gateways that count toward victory: ours, with infantry in them (tanks and guns alone do not hold a town)
export const gatesSecured = (c) => Object.keys(GATES).filter((g) => c.nodes[g].owner === 'own' && unitsAt(c, g).some((u) => u.type === 'INF')).length;
export const gatesHeld = (c) => Object.keys(GATES).filter((g) => c.nodes[g].owner === 'own').length;
export const gunReady = (c, branch) => c.reload[branch] <= 0;
export const enemyUV = (e) => lineAt(e.line, e.s);
// can the gun for this enemy reach it? The battery at HQ has a limited range; the AA gun and destroyer do not.
// The battery and the A.A. gun at HQ only reach so far: beyond that, units in the field must do the work. The destroyer has the run of the sea.
export const inRange = (c, e) => e.branch === 'sea' || dist(enemyUV(e), NODE.HQ.uv) <= (e.branch === 'air' ? c.cfg.airRange : c.cfg.gunRange);
export const groupUV = (g) => lineAt(g.line, g.s);

export function addUnit(c, type, node) {
  const u = { id: c.nextId++, type, hp: UNIT[type].hp, node, group: null };
  c.units.push(u);
  return u;
}
export function spawnColumn(c, gate, str, relief = false) {
  const e = { id: c.nextId++, kind: 'column', branch: 'ground', gate, str, relief, line: LINES['>' + gate], s: 0, from: null, to: gate, state: 'move', at: null, group: null };
  c.enemies.push(e); c.queue.push({ type: 'spawn', kind: 'column', gate, id: e.id, relief });
  return e;
}
export function spawnRaid(c, target) {
  const r = c.rand();
  const start = r < 0.6 ? [0.15 + c.rand() * 0.75, -0.07] : r < 0.85 ? [1.07, 0.05 + c.rand() * 0.5] : [-0.07, 0.1 + c.rand() * 0.4];
  const e = { id: c.nextId++, kind: 'raid', branch: 'air', target, hp: c.cfg.raidHp + c.t / 150, bomb: c.cfg.raidBomb + c.t / 200, line: makeLine([start, NODE[target].uv]), s: 0 };
  c.enemies.push(e); c.queue.push({ type: 'spawn', kind: 'raid', node: target, id: e.id });
  return e;
}
// enemy ships sail from the island to one of our ports
export function spawnShip(c, target = 'HQ') {
  const e = { id: c.nextId++, kind: 'ship', branch: 'sea', target, hp: c.cfg.shipHp, line: LINES['~XI|' + target], s: 0 };
  c.enemies.push(e); c.queue.push({ type: 'spawn', kind: 'ship', node: target, id: e.id });
  return e;
}

// Towns a stack standing at `from` may be sent to: any town joined to it by roads through towns we hold.
// (So the next enemy town along a road can be attacked, but nothing beyond it.) With sea = true the same
// is worked out over the sea routes, for a stack that has a boat.
export function reachable(c, from, sea = false) {
  const adj = sea ? SADJ : ADJ, seen = new Set([from]), todo = [from], out = [];
  while (todo.length) {
    const n = todo.pop();
    for (const m of adj[n]) { if (seen.has(m)) continue; seen.add(m); out.push(m); if (c.nodes[m].owner === 'own') todo.push(m); }
  }
  // a stack standing in a town the enemy still owns can only fall back: no hopping from one enemy town to the next
  return c.nodes[from].owner === 'own' ? out : out.filter((m) => c.nodes[m].owner === 'own');
}
// The shortest such way, as the list of towns to pass (ending with `to`), or null.
function routeTo(c, from, to, sea = false) {
  const adj = sea ? SADJ : ADJ, key = sea ? '~' : '';
  const d = { [from]: 0 }, prev = {}, todo = [from];
  while (todo.length) {
    todo.sort((x, y) => d[x] - d[y]);
    const n = todo.shift();
    if (n === to) break;
    if (n !== from && c.nodes[n].owner !== 'own') continue; // cannot pass through a town the enemy holds
    for (const m of adj[n]) { const nd = d[n] + LINES[key + n + '|' + m].len; if (d[m] === undefined || nd < d[m]) { d[m] = nd; prev[m] = n; if (!todo.includes(m)) todo.push(m); } }
  }
  if (d[to] === undefined) return null;
  const path = [];
  for (let n = to; n !== from; n = prev[n]) path.unshift(n);
  return path;
}

// Everything a stack standing at `from` could be ordered to do, for the road map to show and nothing more:
// the towns it can reach by road, the places only its boat can reach, and each stretch of road or sea it would use.
export function moveOptions(c, from) {
  const us = unitsAt(c, from), boats = us.some((u) => u.type === 'BOAT');
  const land = us.length && us.every((u) => u.type === 'BOAT') ? [] : reachable(c, from); // boats do not march
  const sea = boats ? reachable(c, from, true).filter((id) => !land.includes(id)) : [];
  const edges = [];
  const add = (to, bySea) => {
    let a = from;
    for (const b of routeTo(c, from, to, bySea) || []) {
      if (!edges.some((e) => e.sea === bySea && ((e.a === a && e.b === b) || (e.a === b && e.b === a)))) edges.push({ a, b, sea: bySea });
      a = b;
    }
  };
  land.forEach((t) => add(t, false)); sea.forEach((t) => add(t, true));
  return { land, sea, edges };
}
// the line a road (or sea route) between two neighbouring places follows on the sheet
export const routeLine = (a, b, sea = false) => LINES[(sea ? '~' : '') + a + '|' + b];

// ---- orders
export function request(c, type) {
  if (c.result) return { ok: false, why: 'over' };
  if (!UNIT[type]) return { ok: false, why: 'unknown' };
  if (c.supply < UNIT[type].cost) return { ok: false, why: 'supply' };
  const inbound = c.groups.filter((g) => g.dest === 'HQ').reduce((a, g) => a + g.ids.length, 0);
  if (unitsAt(c, 'HQ').length + c.pending.length + inbound >= c.cfg.stackMax) return { ok: false, why: 'full' };
  if (c.units.length + c.pending.length >= unitCap(c)) return { ok: false, why: 'limit' };
  c.supply -= UNIT[type].cost; c.stats.requested++;
  c.pending.push({ type, at: c.t + c.cfg.arriveDelay });
  return { ok: true };
}
export function orderMove(c, from, to, type = null) {
  if (c.result) return { ok: false, why: 'over' };
  if (!NODE[from] || !NODE[to] || from === to) return { ok: false, why: 'not-connected' };
  if (c.nodes[from].owner !== 'own' && c.nodes[to].owner !== 'own') return { ok: false, why: 'not-connected' };
  const here = unitsAt(c, from);
  // HALF: half of each arm goes (rounded up) and the rest stay to hold the town
  const half = type === 'HALF'; if (half) type = null;
  const halve = (us) => (half ? halfOf(us) : us);
  // by road if there is one (boats stay in port); otherwise by sea, if the stack has a boat to carry it
  let sea = false, route = type === 'BOAT' ? null : routeTo(c, from, to);
  if (!route && here.some((u) => u.type === 'BOAT')) { route = routeTo(c, from, to, true); sea = true; }
  if (!route) return { ok: false, why: 'not-connected' };
  let moving;
  if (sea) {
    const boats = here.filter((u) => u.type === 'BOAT');
    const cargo = type === 'BOAT' ? [] : halve(here.filter((u) => u.type !== 'BOAT' && (!type || u.type === type))).sort((a, b) => UNIT[a.type].front - UNIT[b.type].front || a.id - b.id);
    moving = boats.concat(cargo.slice(0, boats.length * UNIT.BOAT.carries));
  } else moving = halve(here.filter((u) => u.type !== 'BOAT' && (!type || u.type === type)));
  if (!moving.length) return { ok: false, why: 'no-units' };
  const there = unitsAt(c, to).length + c.groups.filter((g) => g.dest === to).reduce((a, g) => a + g.ids.length, 0);
  // a stack too big for the town sends as many as fit (fighting arms first); the rest stay where they are
  let room = c.cfg.stackMax - there;
  // a full town whose garrison is broken still lets one infantry unit in, to take it
  const T = c.nodes[to], inf = (u) => u.type === 'INF';
  if (room <= 0 && T.owner === 'enemy' && T.garrison <= 0 && !unitsAt(c, to).some(inf) && !c.groups.some((g) => g.dest === to && g.ids.some((id) => c.units.find((u) => u.id === id)?.type === 'INF')) && moving.some(inf)) { moving = moving.filter(inf); room = 1; }
  if (room <= 0) return { ok: false, why: 'full' };
  if (!sea) moving = moving.sort((a, b) => UNIT[a.type].front - UNIT[b.type].front || a.id - b.id);
  moving = moving.slice(0, room);
  const first = route.shift(), key = sea ? '~' : '';
  const speed = (sea ? UNIT.BOAT.speed : Math.min(...moving.map((u) => UNIT[u.type].speed))) * c.cfg.speedMul;
  const g = { id: c.nextId++, ids: moving.map((u) => u.id), from, to: first, dest: to, route, sea, line: LINES[key + from + '|' + first], s: 0, speed, fight: null };
  moving.forEach((u) => { u.node = null; u.group = g.id; });
  c.groups.push(g);
  c.queue.push({ type: 'move', from, to, n: moving.length, id: g.id, sea });
  return { ok: true, n: moving.length, id: g.id, sea };
}
// The view calls gunFire when the order is keyed (reload starts) and applyHit when the shell lands.
export function gunFire(c, branch) {
  if (c.reload[branch] > 0) return { ok: false, why: 'reloading' };
  c.reload[branch] = c.cfg.reload[branch]; c.stats.shots++;
  return { ok: true };
}
export function applyHit(c, id) {
  const e = c.enemies.find((x) => x.id === id);
  if (!e) return { ok: false, why: 'gone' };
  if (e.kind === 'column') { e.str -= c.cfg.gunDamage; e.pin = c.cfg.pin; /* a shelled column goes to ground */ if (e.str > 0.2) { c.queue.push({ type: 'enemy-hit', id }); return { ok: true, destroyed: false }; } }
  // a ship is a tougher target than a bomber: the destroyer needs two hits, unless our boats have already mauled it
  if (e.kind === 'ship') { e.hp -= c.cfg.gunDamage; if (e.hp > 0.2) { c.queue.push({ type: 'enemy-hit', id }); return { ok: true, destroyed: false }; } }
  destroy(c, e, 'gun');
  return { ok: true, destroyed: true };
}
export function directFire(c, id) {
  const e = c.enemies.find((x) => x.id === id);
  if (!e) return { ok: false, why: 'gone' };
  if (!inRange(c, e)) return { ok: false, why: 'range' };
  const f = gunFire(c, e.branch);
  return f.ok ? applyHit(c, id) : f;
}

// ---- internals
function destroy(c, e, by) {
  c.enemies = c.enemies.filter((x) => x !== e);
  c.stats.destroyed++;
  if (e.group) { const g = c.groups.find((x) => x.id === e.group); if (g) g.fight = null; }
  c.queue.push({ type: 'enemy-destroyed', id: e.id, kind: e.kind, by, uv: enemyUV(e) });
}
function loseUnit(c, u, where) {
  c.units = c.units.filter((x) => x !== u); c.stats.lost++;
  c.queue.push({ type: 'unit-lost', id: u.id, unit: u.type, node: where });
}
// One tick of fighting between some of our units and an enemy strength. Returns the strength left.
// holding: our units are defending a town we hold (infantry dig in). assault: they are attacking an enemy-held town.
function fightTick(c, units, str, dt, where, { holding = false, assault = false } = {}) {
  // attacking, tanks lead; holding a town, the dug-in infantry stand in front and screen everything else
  const rank = (u) => (holding ? (UNIT[u.type].dig ? 0 : 1 + UNIT[u.type].front) : UNIT[u.type].front);
  const order = units.slice().sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  const atk = order.reduce((a, u) => a + UNIT[u.type].atk * (assault ? UNIT[u.type].assault : 1), 0);
  let dmg = c.cfg.enemyDps * str * dt;
  for (const u of order) {
    if (dmg <= 0) break;
    const k = holding && UNIT[u.type].dig ? c.cfg.dugIn : 1; // a dug-in unit soaks up more before it is hurt
    const d = Math.min(u.hp, dmg * k); u.hp -= d; dmg -= d / k;
    if (u.hp <= 1e-6) loseUnit(c, u, where);
  }
  return str - c.cfg.ownDps * atk * dt;
}
function columnArrives(c, e, node) {
  e.from = node; e.s = 0;
  const N = c.nodes[node];
  if (unitsAt(c, node).length) { e.state = 'fight'; e.at = node; c.queue.push({ type: 'fight-start', node }); return; }
  e.state = 'move'; e.at = null;
  if (N.owner === 'own') {
    if (node === 'HQ') {
      c.hqHp -= Math.max(1, Math.round(e.str / c.cfg.hqAssault));
      c.enemies = c.enemies.filter((x) => x !== e);
      c.queue.push({ type: 'hq-hit', by: 'column', id: e.id });
      return;
    }
    // the town guard meets the column first: it can stop a weak one, and blunts a strong one
    const g = Math.min(N.guard || 0, e.str); e.str -= g; N.guard = (N.guard || 0) - g;
    if (e.str <= 0.2) { destroy(c, e, 'guard'); return; }
    N.owner = 'enemy'; N.guard = 0; N.garrison = N.base = Math.max(1, Math.ceil(e.str * 0.4)); e.str = Math.max(1, e.str - N.garrison * 0.5);
    c.queue.push({ type: 'lost-node', node });
  }
  e.to = nextHop(node, columnTarget(c, node)); e.line = LINES[node + '|' + e.to];
}

export function step(c, dt) {
  if (c.result) return [];
  const cfg = c.cfg;
  c.t += dt;
  c.supply = Math.min(cfg.supplyMax, c.supply + supplyRate(c) * dt);
  for (const k of Object.keys(c.reload)) c.reload[k] = Math.max(0, c.reload[k] - dt);

  for (const n of NODES) {
    const N = c.nodes[n.id], mine = unitsAt(c, n.id);
    if (N.owner === 'own') {
      if (!n.hq) N.guard = Math.min(cfg.guardMax, (N.guard || 0) + cfg.guardRegen * dt);
      // units rest and refit in a town we hold, unless it is under attack
      if (mine.length && !c.enemies.some((e) => e.kind === 'column' && e.state === 'fight' && e.at === n.id)) for (const u of mine) u.hp = Math.min(UNIT[u.type].hp, u.hp + cfg.heal * dt);
    } else if (!mine.length && N.garrison < N.base) N.garrison = Math.min(N.base, N.garrison + (N.base / cfg.garrisonRegen) * dt); // a garrison left alone recovers
  }

  // reinforcements arriving
  for (const p of c.pending.filter((x) => x.at <= c.t)) { const u = addUnit(c, p.type, 'HQ'); c.queue.push({ type: 'arrive', unit: p.type, id: u.id }); }
  c.pending = c.pending.filter((x) => x.at > c.t);

  // the enemy's timetable runs on its own clock, which starts when we take our first town or the grace time is up
  if (!c.started && (c.stats.captures > 0 || c.t >= cfg.grace)) c.started = true;
  if (c.started) c.et += dt;
  const et = c.et, go = c.started;
  if (cfg.columns) for (const g of Object.keys(GATES)) {
    if (c.nodes[g].owner !== 'enemy') {
      c.next.col[g] = Math.max(c.next.col[g], et + 8);
      // a gateway we hold is counter-attacked from outside the map, again and again
      if (c.relief[g] !== undefined && c.t >= c.relief[g]) {
        spawnColumn(c, g, cfg.reliefStr + gatesHeld(c) * 0.75 + Math.floor(c.t / cfg.colGrow) * 0.5, true);
        c.relief[g] = c.t + cfg.reliefEvery * (0.8 + c.rand() * 0.4);
      }
      continue;
    }
    delete c.relief[g];
    if (go && et >= c.next.col[g]) {
      // the more ground we take, the harder the enemy pushes back
      spawnColumn(c, g, Math.min(cfg.colStrMax, cfg.colStr + Math.floor(et / cfg.colGrow) + cfg.colCap * NODES.filter((n) => !n.port && c.nodes[n.id].owner === 'own').length));
      c.next.col[g] = et + Math.max(cfg.colMin, cfg.colBase - et * cfg.colRamp) * (0.8 + c.rand() * 0.4);
    }
  }
  if (cfg.raids && go && et >= c.next.raid) {
    // bombers look for armour in the open: a stack with tanks and no A.A. guns is three times as tempting
    const held = NODES.filter((n) => unitsAt(c, n.id).length).map((n) => { const us = unitsAt(c, n.id); return { id: n.id, w: (us.some((u) => u.type === 'AA') ? 1 : 3) * (1 + us.filter((u) => u.type === 'TNK').length) }; });
    let pick = c.rand() * held.reduce((a, h) => a + h.w, 0), target = 'HQ';
    // a set share of raids goes for Port Halden itself; the rest pick a stack
    if (c.rand() >= cfg.raidHQ) for (const h of held) { pick -= h.w; if (pick <= 0) { target = h.id; break; } }
    spawnRaid(c, target);
    c.next.raid = et + Math.max(cfg.raidMin, cfg.raidBase - et / 40) * (0.8 + c.rand() * 0.4);
  }
  // ships sail from the island for as long as the enemy holds it
  if (cfg.ships && go && c.nodes.XI.owner === 'enemy' && et >= c.next.ship) {
    const ports = NODES.filter((n) => n.port && !n.island && c.nodes[n.id].owner === 'own').map((n) => n.id);
    spawnShip(c, ports[Math.floor(c.rand() * (ports.length + 1))] || 'HQ'); // HQ is the likeliest
    c.next.ship = et + Math.max(cfg.shipMin, cfg.shipBase - et / 30) * (0.8 + c.rand() * 0.4);
  }

  // our stacks on the road
  for (const g of c.groups.slice()) {
    if (g.fight) continue;
    g.s += g.speed * dt;
    if (g.s >= g.line.len) {
      // marching on through a town we still hold; if it has fallen meanwhile, the order ends there
      if (g.route.length && c.nodes[g.to].owner === 'own') { const nxt = g.route.shift(); g.line = LINES[(g.sea ? '~' : '') + g.to + '|' + nxt]; g.from = g.to; g.to = nxt; g.s = 0; continue; }
      c.groups = c.groups.filter((x) => x !== g);
      c.units.forEach((u) => { if (u.group === g.id) { u.group = null; u.node = g.to; } });
      c.queue.push({ type: 'moved', node: g.to, id: g.id });
      if (c.nodes[g.to].owner === 'enemy' && c.nodes[g.to].garrison > 0) c.queue.push({ type: 'fight-start', node: g.to });
    }
  }

  // the enemy on the move
  for (const e of c.enemies.slice()) {
    if (e.kind === 'column') {
      if (e.state !== 'move' || e.group) continue;
      if (e.pin > 0) { e.pin -= dt; continue; }
      e.s += cfg.colSpeed * dt;
      if (e.s >= e.line.len) columnArrives(c, e, e.to);
    } else if (e.kind === 'raid') {
      e.s += cfg.raidSpeed * dt;
      const p = enemyUV(e);
      // bombers bound for Port Halden come in high: field A.A. guns cannot reach them, only the HQ gun the player keys
      if (e.target !== 'HQ') for (const n of NODES) {
        const aa = unitsAt(c, n.id).reduce((a, u) => a + UNIT[u.type].aa, 0);
        if (aa > 0 && dist(p, n.uv) < cfg.aaRange) e.hp -= aa * dt;
      }
      if (e.hp <= 0) { destroy(c, e, 'aa'); continue; }
      if (e.s >= e.line.len) {
        const here = unitsAt(c, e.target);
        let dmg = e.bomb;
        // tanks are the target; only when none are left do the bombs fall on the rest
        for (const u of here.slice().sort((a, b) => (a.type === 'TNK' ? 0 : 1) - (b.type === 'TNK' ? 0 : 1) || a.id - b.id)) { if (dmg <= 1e-6) break; const d = Math.min(u.hp, dmg); u.hp -= d; dmg -= d; }
        here.filter((u) => u.hp <= 1e-6).forEach((u) => loseUnit(c, u, e.target));
        // bombs on Port Halden always hurt the headquarters, whoever is standing there
        if (e.target === 'HQ') { c.hqHp -= 1; c.queue.push({ type: 'hq-hit', by: 'raid', id: e.id }); }
        c.queue.push({ type: 'raid-bomb', node: e.target, id: e.id });
        c.enemies = c.enemies.filter((x) => x !== e);
      }
    } else {
      e.s += cfg.shipSpeed * dt;
      // our boats in the port it is making for come out and fight it
      const naval = unitsAt(c, e.target).reduce((a, u) => a + (UNIT[u.type].naval || 0), 0);
      if (naval > 0 && e.line.len - e.s < cfg.navalRange) e.hp -= naval * dt;
      if (e.hp <= 0) { destroy(c, e, 'boats'); continue; }
      if (e.s >= e.line.len) {
        c.enemies = c.enemies.filter((x) => x !== e);
        if (e.target === 'HQ') { c.hqHp -= 1; c.queue.push({ type: 'hq-hit', by: 'ship', id: e.id }); continue; }
        // another port: it shells whoever is there; an empty port falls to its landing party
        const here = unitsAt(c, e.target), N = c.nodes[e.target];
        let dmg = cfg.shipShell;
        for (const u of here.slice().sort((a, b) => a.id - b.id)) { if (dmg <= 1e-6) break; const d = Math.min(u.hp, dmg); u.hp -= d; dmg -= d; }
        here.filter((u) => u.hp <= 1e-6).forEach((u) => loseUnit(c, u, e.target));
        if (!here.length && N.owner === 'own') { N.owner = 'enemy'; N.guard = 0; N.garrison = N.base = 2; c.queue.push({ type: 'lost-node', node: e.target, by: 'ship' }); }
        c.queue.push({ type: 'ship-raid', node: e.target, id: e.id });
      }
    }
  }

  // a stack and a column meeting on the same road stop and fight
  for (const g of c.groups) {
    if (g.fight) continue;
    if (g.sea) continue;
    const e = c.enemies.find((x) => x.kind === 'column' && x.state === 'move' && !x.group && x.from === g.to && x.to === g.from && g.line.len - g.s - x.s <= 0.3);
    if (e) { g.fight = e.id; e.group = g.id; c.queue.push({ type: 'fight-start', uv: groupUV(g) }); }
  }
  for (const g of c.groups.slice()) {
    if (!g.fight) continue;
    const e = c.enemies.find((x) => x.id === g.fight);
    const mine = c.units.filter((u) => u.group === g.id);
    if (!e) { g.fight = null; continue; }
    e.str = fightTick(c, mine, e.str, dt, null);
    if (e.str <= 0) destroy(c, e, 'units');
    if (!c.units.some((u) => u.group === g.id)) { c.groups = c.groups.filter((x) => x !== g); e.group = null; }
  }

  // fighting in the towns
  for (const n of NODES) {
    const N = c.nodes[n.id], mine = unitsAt(c, n.id);
    const cols = c.enemies.filter((e) => e.kind === 'column' && e.state === 'fight' && e.at === n.id);
    if (mine.length) {
      const gar = N.owner === 'enemy' ? N.garrison : 0;
      const total = cols.reduce((a, e) => a + e.str, 0) + gar;
      if (total > 0) {
        const left = fightTick(c, mine, total, dt, n.id, { holding: N.owner === 'own', assault: N.owner === 'enemy' }), dealt = total - left;
        if (cols.length) { cols[0].str -= dealt; if (cols[0].str <= 0) destroy(c, cols[0], 'units'); }
        else N.garrison = Math.max(0, N.garrison - dealt);
      }
    }
    const still = unitsAt(c, n.id);
    if (!still.length) for (const e of c.enemies.filter((x) => x.kind === 'column' && x.state === 'fight' && x.at === n.id)) columnArrives(c, e, n.id);
    // tanks can break a garrison, but only infantry can take the town
    else if (N.owner === 'enemy' && N.garrison <= 0 && still.some((u) => u.type === 'INF') && !c.enemies.some((e) => e.kind === 'column' && e.state === 'fight' && e.at === n.id)) {
      N.owner = 'own'; N.garrison = 0; N.guard = 0; c.stats.captures++;
      c.queue.push({ type: 'capture', node: n.id, gate: !!GATES[n.id] });
      if (GATES[n.id]) c.relief[n.id] = c.t + cfg.reliefDelay; // the enemy will try to take a gateway back
    }
  }

  if (c.hqHp <= 0) { c.hqHp = 0; c.result = 'lose'; c.reason = 'hq'; c.queue.push({ type: 'lose' }); }
  else if (gatesSecured(c) === Object.keys(GATES).length) {
    // all four gateways are ours: hold them together for winHold seconds to win
    if (c.holdFor === 0) {
      c.queue.push({ type: 'hold-start' });
      // the enemy throws everything at the gateways at once: the last stand
      if (cfg.columns) for (const g of Object.keys(GATES)) { spawnColumn(c, g, cfg.reliefStr + 2 + Math.floor(c.et / cfg.colGrow) * 0.5, true); c.relief[g] = c.t + cfg.reliefEvery; }
    }
    c.holdFor += dt;
    if (c.holdFor >= cfg.winHold) { c.result = 'win'; c.reason = 'gateways'; c.queue.push({ type: 'win' }); }
  } else if (c.holdFor > 0) { c.holdFor = 0; c.queue.push({ type: 'hold-broken' }); }
  // nightfall: an unfinished campaign is settled by the ground held
  if (!c.result && c.t >= cfg.limit) { c.result = heldTowns(c) >= cfg.nightTowns && gatesSecured(c) >= cfg.nightGates ? 'win' : 'lose'; c.reason = 'nightfall'; c.queue.push({ type: c.result }); }
  const out = c.queue; c.queue = [];
  return out;
}

// How far along the taking of an enemy town is: 0 (garrison whole) to 1 (garrison broken), or null when nothing
// is happening there. A town at 1 that is still the enemy's is waiting for infantry to walk in.
export function captureProgress(c, id) {
  const N = c.nodes[id];
  if (!N || N.owner !== 'enemy') return null;
  if (!unitsAt(c, id).length && N.garrison >= N.base - 1e-6) return null;
  return Math.min(1, Math.max(0, 1 - N.garrison / Math.max(N.base, 1e-6)));
}
// Where fighting is going on right now, for the view to put smoke on.
export function fightsNow(c) {
  const out = [];
  for (const n of NODES) {
    const mine = unitsAt(c, n.id).length;
    if (mine && ((c.nodes[n.id].owner === 'enemy' && c.nodes[n.id].garrison > 0) || c.enemies.some((e) => e.kind === 'column' && e.state === 'fight' && e.at === n.id))) out.push(n.uv);
  }
  for (const g of c.groups) if (g.fight) out.push(groupUV(g));
  return out;
}
