// Campaign rules engine. Pure and seeded: no drawing, no clock, no DOM. Tested in tests/campaign.test.mjs and
// balanced by tests/balance.mjs. The 3D side (campaignView.js) only draws this state and passes orders in.
// Both sides field the same five units, in one list (c.units, told apart by `side`), under one matchup table.
import { smoothPath, MAP_W, MAP_H } from './geo.js';

export const TYPES = ['INF', 'TNK', 'AA', 'BMB', 'BOAT'];
// upkeep: supply per second one of our units eats. front: who stands nearest the enemy (0 = first).
export const UNIT = {
  INF: { name: 'Infantry', cost: 2, upkeep: 0.004, hp: 4, atk: 1.0, speed: 0.55, front: 1 },
  TNK: { name: 'Tanks', cost: 4, upkeep: 0.012, hp: 7, atk: 1.6, speed: 0.9, front: 0 },
  AA: { name: 'A.A. guns', cost: 3, upkeep: 0.006, hp: 3, atk: 1.5, speed: 0.5, front: 2 },
  BMB: { name: 'Bombers', cost: 5, upkeep: 0.014, hp: 4, atk: 3.0, speed: 1.6, front: 4 },
  // a boat carries up to three ground units between ports
  BOAT: { name: 'Boats', cost: 3, upkeep: 0.006, hp: 5, atk: 1.0, speed: 1.3, front: 3, carries: 3 },
};
// Matchups: VS[attacker][target] multiplies the attacker's damage. Tanks beat infantry, infantry beat A.A. guns,
// A.A. guns beat bombers, bombers beat tanks (and boats); boats are for fighting boats.
export const VS = {
  INF: { INF: 1, TNK: 0.5, AA: 2, BMB: 0.25, BOAT: 0.5 },
  TNK: { INF: 2, TNK: 1, AA: 1, BMB: 0.25, BOAT: 0.5 },
  AA: { INF: 0.5, TNK: 0.75, AA: 0.75, BMB: 5, BOAT: 0.5 },
  BMB: { INF: 1, TNK: 2, AA: 0.5, BMB: 0.5, BOAT: 2 },
  BOAT: { INF: 0.75, TNK: 0.75, AA: 0.75, BMB: 0.5, BOAT: 1.5 },
};

// id: used inside the engine. code: the single letter the player keys for the town on the road map.
// Town and column codes are all four-mark letters, so none is the start of another and each registers at once.
export const NODES = [
  { id: 'HQ', code: 'H', name: 'PORT HALDEN', uv: [0.535, 0.845], hq: true, port: true },
  { id: 'DM', code: 'B', name: 'BELMOOR', uv: [0.60, 0.48] },
  { id: 'XR', code: 'C', name: 'CROSS HOLLOW', uv: [0.72, 0.52] },
  { id: 'LY', code: 'L', name: 'LYSE', uv: [0.80, 0.71] },
  { id: 'KE', code: 'Z', name: 'ZELLEN', uv: [0.62, 0.12] },
  { id: 'OR', code: 'Y', name: 'YARMSBY', uv: [0.84, 0.14] },
  { id: 'MA', code: 'P', name: 'PERLENBURG', uv: [0.90, 0.26] },
  // on the water: a port on the coast, and the island the enemy's boats sail from
  { id: 'QH', code: 'Q', name: 'QUARRY HEAD', uv: [0.385, 0.575], port: true },
  { id: 'XI', code: 'X', name: 'XANDER ISLE', uv: [0.135, 0.42], port: true, island: true },
];
// The enemy units standing in each town at the start (cfg.vary may swap a tank for an A.A. gun or the
// reverse, but never on the island: a tank there shuts it to any landing that fits in one stack).
export const GARRISON = {
  HQ: [], DM: ['INF', 'INF'], XR: ['INF', 'INF'], QH: ['INF', 'INF'],
  LY: ['TNK', 'INF'], KE: ['INF', 'INF', 'AA'], OR: ['TNK', 'INF', 'INF'],
  MA: ['TNK', 'INF', 'INF', 'AA'], XI: ['INF', 'INF', 'AA', 'BOAT'],
};
export const REQ_CODE = { INF: 'I', AA: 'A', TNK: 'M', BOAT: 'D', BMB: 'K' }; // order form
export const COLUMN_CODES = ['F', 'J', 'V']; // road-map chips on the enemy stacks bombers can be sent at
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

// What an enemy column can be made of. The enemy picks one it can afford: its budget (in supply cost) grows with
// time and with the inland towns we take.
const COLUMNS = [
  'INF INF', 'TNK', 'INF AA', 'INF INF INF', 'TNK INF', 'INF INF AA', 'TNK INF INF', 'TNK TNK', 'TNK INF AA', 'TNK TNK INF', 'TNK INF INF INF',
  'TNK TNK AA', 'INF INF INF INF AA', 'TNK TNK INF INF', 'TNK TNK INF AA', 'TNK TNK TNK INF', 'TNK TNK INF INF AA', 'TNK TNK TNK INF AA',
  'TNK TNK TNK INF INF AA', 'TNK TNK TNK TNK INF AA',
].map((s) => s.split(' '));
// Boatloads: at most three passengers a boat.
const BOATLOADS = ['BOAT INF', 'BOAT INF INF', 'BOAT TNK INF', 'BOAT BOAT INF INF', 'BOAT BOAT TNK INF', 'BOAT BOAT TNK INF INF AA'].map((s) => s.split(' '));

export const DEFAULTS = {
  limit: 1200, nightTowns: 5, nightGates: 4, // seconds until nightfall, and the towns (Port Halden included) and gateways we must hold then for it to count as a win
  pace: 1, // stretches the enemy's whole timetable: above 1 is gentler, below 1 is harsher (see LEVELS)
  speedMul: 0.5, vary: true,
  startSupply: 6, supplyBase: 0.28, supplyTown: 0.12, supplyMax: 20, supplyFloor: 0.03, arriveDelay: 4, hqHp: 10,
  stackMax: 6, // places in a town. Bombers take none
  dps: 0.11, // damage per second of one point of attack at an even matchup
  dugIn: 0.55, // share of the damage infantry take while holding a town
  garrisonRegen: 45, // seconds for a garrison we leave alone to heal and be reinforced to its starting units
  aaRange: 4, bomberRange: 9, strikeSecs: 6, rearm: 20,
  keyed: 1.5, // a strike the player orders hits this many times as hard as one bombers fly unasked (or as an enemy raid)
  cover: 4, // bombers standing in a town of ours strike, unasked, an enemy column or boats that come this near
  barrage: { damage: 6, reload: 20, pin: 6 },
  unitBase: 13, unitPerTown: 3, blockadeUnits: 5, // command limit: the size of army HQ can run, and what each town held adds
  blockade: 0.45, heal: 0.05,
  grace: 75, // the enemy holds off this long, or until our first town is taken
  columns: true, colStr: 4, colGrow: 200, colStrMax: 21, colBase: 520, colMin: 260, colRamp: 0.05, firstCol: 20, colTown: 0.6,
  reliefDelay: 50, reliefEvery: 350, reliefStr: 4, lastStand: 1, winHold: 60,
  raids: true, raidHQ: 0.5, firstRaid: 60, raidBase: 130, raidMin: 90, raidGrow: 220, raidMax: 3,
  ships: true, firstShip: 100, shipBase: 260, shipMin: 180, shipGrow: 240,
};
// Difficulty levels offered on the start menu.
export const LEVELS = {
  recruit: { name: 'RECRUIT', pace: 3.0 },
  reserve: { name: 'RESERVE', pace: 1.15 },
  regular: { name: 'REGULAR', pace: 0.75 },
  veteran: { name: 'VETERAN', pace: 0.62 },
};
// the level to offer: the one the player chose last, or the gentlest if they have never chosen
export const levelFrom = (saved) => (Object.prototype.hasOwnProperty.call(LEVELS, saved ?? '') ? saved : 'recruit');
const PACED = ['grace', 'colGrow', 'colBase', 'colMin', 'firstCol', 'reliefDelay', 'reliefEvery', 'firstRaid', 'raidBase', 'raidMin', 'raidGrow', 'firstShip', 'shipBase', 'shipMin', 'shipGrow'];

// ---- geometry: lengths are in map units (the same units the 3D scene uses)
const NODE = Object.fromEntries(NODES.map((n) => [n.id, n]));
const dist = (a, b) => Math.hypot((a[0] - b[0]) * MAP_W, (a[1] - b[1]) * MAP_H);
function makeLine(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
export const straight = (a, b) => makeLine([a, b]);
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
// next town on the shortest road from a to b
export function nextHop(a, b) {
  const d = ROAD[b];
  return ADJ[a].reduce((best, m) => (d[m] + LINES[a + '|' + m].len < d[best] + LINES[a + '|' + best].len ? m : best));
}
// A column makes for the nearest town we hold: ground left empty behind the front gets retaken.
// One with no infantry left cannot take anything, so it goes straight for Port Halden.
function columnTarget(c, from, hasInf) {
  let best = 'HQ';
  if (!hasInf) return best;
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
    cfg: { ...DEFAULTS, ...cfg, barrage: { ...DEFAULTS.barrage, ...(cfg.barrage || {}) } },
    seed,
    rand: mulberry(seed), t: 0, et: 0, started: false, reason: null, supply: 0, hqHp: 0, result: null, nextId: 1,
    nodes: Object.fromEntries(NODES.map((n) => [n.id, { id: n.id, owner: n.hq ? 'own' : 'enemy', base: GARRISON[n.id].slice(), regen: 0, tally: { own: {}, foe: {} } }])),
    units: [], groups: [], enemies: [], flights: [], pending: [], reload: 0, queue: [],
    next: { col: {}, raid: 0, ship: 0 }, relief: {}, holdFor: 0, settled: {}, hitBy: {},
    stats: { requested: 0, lost: 0, destroyed: 0, captures: 0, shots: 0, strikes: 0, portLost: {} },
  };
  for (const k of PACED) c.cfg[k] *= c.cfg.pace;
  c.cfg.colRamp /= c.cfg.pace;
  c.supply = c.cfg.startSupply; c.hqHp = c.cfg.hqHp;
  for (const n of NODES) {
    const N = c.nodes[n.id];
    // no two campaigns open alike: a tank may be an A.A. gun, or the reverse
    if (c.cfg.vary && !n.island) N.base = N.base.map((t) => ((t === 'TNK' || t === 'AA') && c.rand() < 0.25 ? (t === 'TNK' ? 'AA' : 'TNK') : t));
    // but never two tanks in one garrison: no single stack of ours could take that town
    if (cnt(N.base.map((type) => ({ type })), 'TNK') > 1) N.base[N.base.lastIndexOf('TNK')] = 'AA';
    for (const t of N.base) addUnit(c, t, n.id, 'foe');
  }
  const gates = Object.keys(GATES).map((g) => [c.rand(), g]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  gates.forEach((g, i) => { c.next.col[g] = c.cfg.firstCol + i * 20 + c.rand() * 8; });
  c.next.raid = c.cfg.firstRaid + c.rand() * 10; c.next.ship = c.cfg.firstShip + c.rand() * 10;
  return c;
}

export const ownUnits = (c) => c.units.filter((u) => u.side === 'own');
export const unitsAt = (c, node, side = 'own') => c.units.filter((u) => u.node === node && u.side === side);
// units that fight on the ground: bombers standing in a town do not
export const fightersAt = (c, node, side = 'own') => unitsAt(c, node, side).filter((u) => u.type !== 'BMB');
export const enemyUnits = (c, e) => e.units.filter((u) => u.hp > 0 && c.units.includes(u));
const has = (us, type) => us.some((u) => u.type === type);
// every enemy unit taking part at a town: its garrison and any columns or boats fighting there
export const foesAt = (c, node) => unitsAt(c, node, 'foe').concat(...c.enemies.filter((e) => e.state === 'fight' && e.at === node).map((e) => e.units));
// Half of a stack, arm by arm. The odd unit of an arm goes, except infantry: the odd infantry stays,
// so a town is never stripped of the only unit that can hold it.
export const halfOf = (us) => TYPES.flatMap((t) => { const of = us.filter((u) => u.type === t).sort((a, b) => a.id - b.id); return of.slice(0, t === 'INF' ? Math.floor(of.length / 2) : Math.ceil(of.length / 2)); });
// can the stack here be split in half? Only if it has two or more of some arm (boats aside).
export const canHalve = (c, node) => TYPES.some((t) => t !== 'BOAT' && unitsAt(c, node).filter((u) => u.type === t).length >= 2);
export const heldTowns = (c) => NODES.filter((n) => c.nodes[n.id].owner === 'own').length;
// supply coming in per second: the base rate, more for each town held, less the upkeep of every unit in the field
// while the enemy holds the island its boats blockade the port, and a share of the supply never arrives
export const blockaded = (c) => c.nodes.XI.owner === 'enemy';
export const supplyRate = (c) => Math.max(c.cfg.supplyFloor, (c.cfg.supplyBase + c.cfg.supplyTown * (heldTowns(c) - 1)) * (blockaded(c) ? 1 - c.cfg.blockade : 1) - ownUnits(c).reduce((a, u) => a + UNIT[u.type].upkeep, 0));
// the command limit: how many units HQ can run. Every town held raises it.
export const unitCap = (c) => c.cfg.unitBase + c.cfg.unitPerTown * (heldTowns(c) - 1) - (blockaded(c) ? c.cfg.blockadeUnits : 0);
// gateways that count toward victory: ours, with infantry in them (tanks and guns alone do not hold a town)
export const gatesSecured = (c) => Object.keys(GATES).filter((g) => c.nodes[g].owner === 'own' && has(unitsAt(c, g), 'INF')).length;
export const gatesHeld = (c) => Object.keys(GATES).filter((g) => c.nodes[g].owner === 'own').length;
export const enemyUV = (e) => lineAt(e.line, e.s);
export const groupUV = (g) => lineAt(g.line, g.s);
export const flightUV = (f) => lineAt(f.line, f.s);

export function addUnit(c, type, node, side = 'own') {
  const u = { id: c.nextId++, side, type, hp: UNIT[type].hp, node, group: null, rearm: 0 };
  c.units.push(u);
  return u;
}
function addEnemy(c, e, list) {
  const id = c.nextId++;
  e = { id, side: 'foe', ...e, tally: {}, units: list.map((t) => addUnit(c, t, null, 'foe')) };
  e.units.forEach((u) => (u.group = id));
  c.enemies.push(e);
  return e;
}
// units: a list of types, for example ['TNK', 'INF']
export function spawnColumn(c, gate, units, relief = false) {
  const e = addEnemy(c, { kind: 'column', branch: 'ground', gate, relief, line: LINES['>' + gate], s: 0, from: null, to: gate, state: 'move', at: null, group: null, pin: 0, waiting: false }, units);
  c.queue.push({ type: 'spawn', side: 'foe', kind: 'column', gate, id: e.id, relief, units: units.slice() });
  return e;
}
// A raid is a flight of n enemy bombers. It is in c.enemies and in c.flights (one and the same object).
export function spawnRaid(c, target, n = 1) {
  const r = c.rand();
  const start = r < 0.6 ? [0.15 + c.rand() * 0.75, -0.07] : r < 0.85 ? [1.07, 0.05 + c.rand() * 0.5] : [-0.07, 0.1 + c.rand() * 0.4];
  const e = addEnemy(c, { kind: 'raid', branch: 'air', target, from: null, to: target, mission: 'strike', phase: 'out', start, line: straight(start, NODE[target].uv), s: 0, uv: start, seen: {} }, Array(n).fill('BMB'));
  c.flights.push(e);
  c.queue.push({ type: 'spawn', side: 'foe', kind: 'raid', node: target, id: e.id, units: e.units.map((u) => u.type) });
  return e;
}
// enemy boats sail from the island to one of our ports, and land whatever they carry
export function spawnBoats(c, target = 'HQ', units = ['BOAT', 'INF']) {
  const e = addEnemy(c, { kind: 'boats', branch: 'sea', target, line: LINES['~XI|' + target], s: 0, from: 'XI', to: target, state: 'move', at: null, group: null, pin: 0, waiting: false }, units);
  c.queue.push({ type: 'spawn', side: 'foe', kind: 'boats', node: target, id: e.id, units: units.slice() });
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
// the towns it can reach by road, the places only its boat can reach, the held towns its bombers can fly to, and
// each stretch of road or sea it would use. (What the bombers can strike is strikeOptions.)
export function moveOptions(c, from) {
  const us = unitsAt(c, from);
  const land = us.some(isGround) ? reachable(c, from) : []; // boats and bombers do not march
  const sea = has(us, 'BOAT') ? reachable(c, from, true).filter((id) => !land.includes(id)) : [];
  const air = has(us, 'BMB') ? NODES.filter((n) => n.id !== from && c.nodes[n.id].owner === 'own' && inFlyingRange(c, from, n.uv)).map((n) => n.id) : [];
  const edges = [];
  const add = (to, bySea) => {
    let a = from;
    for (const b of routeTo(c, from, to, bySea) || []) {
      if (!edges.some((e) => e.sea === bySea && ((e.a === a && e.b === b) || (e.a === b && e.b === a)))) edges.push({ a, b, sea: bySea });
      a = b;
    }
  };
  land.forEach((t) => add(t, false)); sea.forEach((t) => add(t, true));
  return { land, sea, air, edges };
}
const isGround = (u) => u.type !== 'BOAT' && u.type !== 'BMB';
const inFlyingRange = (c, from, uv) => dist(NODE[from].uv, uv) <= c.cfg.bomberRange;
const hqDist = (uv) => dist(uv, NODE.HQ.uv);
// What the bombers standing at `from` can be sent to strike: enemy towns in range, and the three enemy stacks on the
// move (columns or boats) in range that are nearest Port Halden, each with the letter to key for it.
export function strikeOptions(c, from) {
  if (!NODE[from] || !has(unitsAt(c, from), 'BMB')) return { towns: [], columns: [] };
  return {
    towns: NODES.filter((n) => c.nodes[n.id].owner === 'enemy' && inFlyingRange(c, from, n.uv)).map((n) => n.id),
    columns: c.enemies.filter((e) => e.kind !== 'raid' && inFlyingRange(c, from, enemyUV(e)))
      .sort((a, b) => hqDist(enemyUV(a)) - hqDist(enemyUV(b)) || a.id - b.id).slice(0, COLUMN_CODES.length)
      .map((e, i) => ({ id: e.id, code: COLUMN_CODES[i], kind: e.kind })),
  };
}
// the line a road (or sea route) between two neighbouring places follows on the sheet
export const routeLine = (a, b, sea = false) => LINES[(sea ? '~' : '') + a + '|' + b];

// ---- orders
// where a flight of ours will come down
const landsAt = (f) => (f.phase === 'back' ? f.home : f.mission === 'move' ? f.to : f.from);
// Places taken in a town: units standing there, on the march to it, or due to arrive. Bombers take none, on the ground or
// in the air, so nothing that flies is ever refused for want of room.
const places = (us) => us.filter((u) => u.type !== 'BMB').length;
const booked = (c, node) => places(unitsAt(c, node)) + c.groups.filter((g) => g.dest === node).reduce((a, g) => a + g.ids.length, 0) + (node === 'HQ' ? places(c.pending) : 0);

// Would this request be granted? The order form greys out exactly what this refuses, and request() asks it too.
export function canRequest(c, type) {
  if (c.result) return { ok: false, why: 'over' };
  if (!UNIT[type]) return { ok: false, why: 'unknown' };
  if (c.supply < UNIT[type].cost) return { ok: false, why: 'supply' };
  if (type !== 'BMB' && booked(c, 'HQ') >= c.cfg.stackMax) return { ok: false, why: 'full' };
  if (ownUnits(c).length + c.pending.length >= unitCap(c)) return { ok: false, why: 'limit' };
  return { ok: true };
}
export function request(c, type) {
  const can = canRequest(c, type);
  if (!can.ok) return can;
  c.supply -= UNIT[type].cost; c.stats.requested++;
  c.pending.push({ type, at: c.t + c.cfg.arriveDelay });
  return { ok: true };
}
// The units an order for the stack at `from` is about: all of it, one arm, or half of each arm. The boats are those
// that would carry the rest, whichever arm is chosen.
export function orderParts(c, from, type = null) {
  const half = type === 'HALF', all = unitsAt(c, from), here = all.filter((u) => half || !type || u.type === type), pick = (us) => (half ? halfOf(us) : us);
  return {
    ground: pick(here.filter(isGround)).sort((a, b) => UNIT[a.type].front - UNIT[b.type].front || a.id - b.id),
    bombers: pick(here.filter((u) => u.type === 'BMB')),
    boats: here.length && type !== 'BMB' ? all.filter((u) => u.type === 'BOAT') : [],
  };
}
// Work an order out without giving it: { ok, land, air }, each half either ready to go or { ok: false, why }.
function planMove(c, from, to, type) {
  if (c.result) return { ok: false, why: 'over' };
  const column = typeof to === 'number';
  if (!NODE[from] || (!column && !NODE[to]) || from === to) return { ok: false, why: 'not-connected' };
  if (c.nodes[from].owner !== 'own' && (column || c.nodes[to].owner !== 'own')) return { ok: false, why: 'not-connected' };
  const parts = orderParts(c, from, type);
  const land = column ? { ok: false, why: 'no-units' } : planGround(c, from, to, parts);
  const air = parts.bombers.length ? planBombers(c, from, to, parts.bombers) : null;
  if (land.ok || (air && air.ok)) return { ok: true, land, air };
  // refused both ways: if the ground units had no way there at all, what stops the bombers is the answer
  const ground = parts.ground.length || parts.boats.length;
  return { ok: false, why: air && (!ground || (land.why !== 'full' && air.why !== 'range')) ? air.why : land.why };
}
// Could it be given? { ok, why } just as orderMove would answer, n = how many would go, and strike: true when only
// bombers would go, to bomb the place.
export function canMove(c, from, to, type = null) {
  const p = planMove(c, from, to, type);
  if (!p.ok) return p;
  const n = (p.land.ok ? p.land.moving.length : 0) + (p.air && p.air.ok ? p.air.us.length : 0);
  return { ok: true, n, strike: !p.land.ok && p.air.strike };
}
// Send the stack at `from` (or one arm of it, or 'HALF') to a town, or its bombers at an enemy column (`to` = its id).
// Ground units march, or sail if there is a boat and no road; bombers fly to a town we hold and strike anything else.
export function orderMove(c, from, to, type = null) {
  const p = planMove(c, from, to, type);
  if (!p.ok) return p;
  const land = p.land.ok ? sendGround(c, from, to, p.land) : null, air = p.air && p.air.ok ? sendBombers(c, from, to, p.air) : null;
  if (!land) return air;
  return air ? { ...land, n: land.n + air.n, strike: air.strike, flight: air.id } : land;
}
function planGround(c, from, to, { ground, boats }) {
  let moving = ground;
  // by road if there is one (boats stay in port); otherwise by sea, if the stack has a boat to carry it
  let sea = false, route = moving.length ? routeTo(c, from, to) : null;
  if (!route && boats.length) { route = routeTo(c, from, to, true); sea = true; }
  if (!route) return { ok: false, why: moving.length || boats.length ? 'not-connected' : 'no-units' };
  if (sea) moving = boats.concat(moving.slice(0, boats.length * UNIT.BOAT.carries));
  // a stack too big for the town sends as many as fit (fighting arms first); the rest stay where they are
  let room = c.cfg.stackMax - booked(c, to);
  // a full town whose garrison is broken still lets one infantry unit in, to take it
  const inf = (u) => u.type === 'INF';
  if (room <= 0 && c.nodes[to].owner === 'enemy' && !unitsAt(c, to, 'foe').length && !unitsAt(c, to).some(inf) && !c.groups.some((g) => g.dest === to && c.units.some((u) => u.group === g.id && inf(u))) && moving.some(inf) && !sea) { moving = moving.filter(inf); room = 1; }
  if (room <= 0) return { ok: false, why: 'full' };
  return { ok: true, moving: moving.slice(0, room), route, sea };
}
function sendGround(c, from, to, { moving, route, sea }) {
  const first = route.shift();
  const g = { id: c.nextId++, ids: moving.map((u) => u.id), from, to: first, dest: to, route, sea, line: routeLine(from, first, sea), s: 0, speed: speedOf(c, moving, sea), fight: null, tally: {} };
  moving.forEach((u) => { u.node = null; u.group = g.id; });
  c.groups.push(g);
  c.queue.push({ type: 'move', side: 'own', from, to, n: moving.length, id: g.id, sea });
  return { ok: true, n: moving.length, id: g.id, sea };
}
function planBombers(c, from, to, us) {
  const column = typeof to === 'number', strike = column || c.nodes[to].owner !== 'own';
  if (column) { if (!strikeOptions(c, from).columns.some((x) => x.id === to)) return { ok: false, why: 'range' }; }
  else if (!inFlyingRange(c, from, NODE[to].uv)) return { ok: false, why: 'range' };
  if (strike) { us = us.filter((u) => !(u.rearm > 0)); if (!us.length) return { ok: false, why: 'rearming' }; }
  return { ok: true, us, strike };
}
function sendBombers(c, from, to, { us, strike }) {
  const f = takeOff(c, us, from, to, strike ? 'strike' : 'move');
  c.queue.push({ type: 'move', side: 'own', from, to, n: us.length, id: f.id, sea: false, air: true, strike });
  return { ok: true, n: us.length, id: f.id, sea: false, strike };
}
function takeOff(c, us, from, to, mission) {
  const uv = NODE[from].uv, goal = typeof to === 'number' ? enemyUV(c.enemies.find((e) => e.id === to)) : NODE[to].uv;
  const f = { id: c.nextId++, kind: 'flight', side: 'own', branch: 'air', units: us, from, to, home: from, mission, phase: 'out', line: straight(uv, goal), s: 0, uv, tally: {}, seen: {}, down: {} };
  us.forEach((u) => { u.node = null; u.group = f.id; });
  c.flights.push(f);
  return f;
}

// ---- the barrage: one battery, one reload. It reaches any enemy stack on the ground or at sea, but nothing in the air.
// The view calls barrageFire when the order is keyed (the reload starts) and barrageHit when the shell lands.
export const barrageReady = (c) => c.reload <= 0;
export function barrageFire(c) {
  if (c.result) return { ok: false, why: 'over' };
  if (c.reload > 0) return { ok: false, why: 'reloading' };
  c.reload = c.cfg.barrage.reload; c.stats.shots++;
  return { ok: true };
}
export function barrageTargets(c) {
  return c.enemies.filter((e) => e.kind !== 'raid').map((e) => ({ target: e.id, uv: enemyUV(e), kind: e.kind }))
    .concat(NODES.filter((n) => c.nodes[n.id].owner === 'enemy' && unitsAt(c, n.id, 'foe').length).map((n) => ({ target: 'T:' + n.id, uv: n.uv, kind: 'garrison', node: n.id })));
}
export function barrageHit(c, target) {
  const e = c.enemies.find((x) => x.id === target), node = !e && typeof target === 'string' && target.startsWith('T:') && NODE[target.slice(2)] ? target.slice(2) : null;
  if (e && e.kind === 'raid') { c.queue.push({ type: 'barrage-miss', side: 'own', target, gone: false, why: 'air' }); return { ok: false, destroyed: false, gone: false, why: 'air' }; }
  const us = e ? exposed(e) : node ? unitsAt(c, node, 'foe') : [];
  if (!us.length) { c.queue.push({ type: 'barrage-miss', side: 'own', target, node, gone: true }); return { ok: false, destroyed: false, gone: true }; }
  const holding = !!node || (e.state === 'fight' && c.nodes[e.at].owner === 'enemy');
  let dmg = c.cfg.barrage.damage, on = null;
  for (const u of us.slice().sort((a, b) => rank(a, holding) - rank(b, holding) || a.id - b.id)) {
    if (dmg <= 1e-9) break;
    on = on || u.type;
    const k = soak(c, u, holding), d = Math.min(u.hp, dmg * k);
    hurt(c, u, d, 'GUN'); dmg -= d / k;
  }
  if (e) e.pin = c.cfg.barrage.pin; // a shelled stack goes to ground
  c.queue.push({ type: 'barrage-hit', side: 'own', target, node, kind: e ? e.kind : 'garrison', uv: e ? enemyUV(e) : NODE[node].uv, by: 'GUN', on });
  bury(c);
  return { ok: true, destroyed: e ? !c.enemies.includes(e) : !unitsAt(c, node, 'foe').length, gone: false };
}

// ---- damage
const speedOf = (c, us, sea) => (sea ? UNIT.BOAT.speed : Math.min(...us.map((u) => UNIT[u.type].speed))) * c.cfg.speedMul;
// holding a town, the dug-in infantry stand in front and screen everything else; otherwise tanks lead
const rank = (u, holding) => (holding && u.type === 'INF' ? -1 : UNIT[u.type].front);
const soak = (c, u, holding) => (holding && u.type === 'INF' ? c.cfg.dugIn : 1);
// at sea only the boats fight and can be hit; their passengers go down with them
const atSea = (s) => s.sea || (s.kind === 'boats' && s.state === 'move');
const exposed = (s) => { const boats = atSea(s) ? s.units.filter((u) => u.type === 'BOAT') : []; return boats.length ? boats : s.units; };
// Whom does this type aim at? Whatever it is best against; ties go to the unit nearest the front, then the lowest id.
// Bombers caught on the ground are aimed at last.
function aim(type, targets) {
  let best = null;
  const v = VS[type], better = (a, b) => (a.type === 'BMB') - (b.type === 'BMB') || v[b.type] - v[a.type] || UNIT[a.type].front - UNIT[b.type].front || a.id - b.id;
  for (const u of targets) if (u.hp > 1e-6 && (!best || better(u, best) < 0)) best = u;
  return best;
}
// the stack a unit is part of, for the tally of what did the damage
const stackOf = (c, u) => (u.group ? c.enemies.find((e) => e.id === u.group) || c.groups.find((g) => g.id === u.group) || c.flights.find((f) => f.id === u.group) : null);
function hurt(c, u, d, by) {
  u.hp -= d; c.hitBy[u.id] = by;
  const s = stackOf(c, u), t = s ? s.tally : u.node && c.nodes[u.node] ? c.nodes[u.node].tally[u.side] : {}, key = by + '>' + u.type;
  t[key] = (t[key] || 0) + d;
}
// the pairing that did most of the damage to a stack: "tanks broke the infantry"
function decider(tally) {
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  const [by, on] = top ? top[0].split('>') : [null, null];
  return { by, on };
}
// one side's units shoot at the other's for dt seconds. Returns the hits, so both sides can be worked out before either is applied.
function volley(c, from, at, dt, holding) {
  const hits = [];
  for (const u of from) {
    if (u.type === 'BMB' || c.busy.has(u.id)) continue; // bombers on the ground do not fight; A.A. guns firing at aircraft are busy
    const v = aim(u.type, at);
    if (v) hits.push([v, UNIT[u.type].atk * VS[u.type][v.type] * c.cfg.dps * dt * soak(c, v, holding), u.type]);
  }
  return hits;
}
// one tick of a fight between two stacks. held: who holds the ground ('own', 'foe' or null in the open)
function exchange(c, own, foe, dt, held) {
  const hits = volley(c, own, foe, dt, held === 'foe').concat(volley(c, foe, own, dt, held === 'own'));
  for (const [u, d, by] of hits) if (u.hp > 0) hurt(c, u, Math.min(u.hp, d), by);
  bury(c);
}
// Take the dead off the board, and report every stack that is gone with what did it.
function bury(c) {
  const dead = c.units.filter((u) => u.hp <= 1e-6);
  if (!dead.length) return;
  const nodes = new Set();
  for (let i = 0; i < dead.length; i++) {
    const u = dead[i], by = c.hitBy[u.id] || null, s = stackOf(c, u);
    lose(c, u, { by }, s);
    if (s && u.type === 'BOAT' && atSea(s)) {
      const left = c.units.filter((x) => x.group === s.id && !dead.includes(x)), room = left.filter((x) => x.type === 'BOAT').length * UNIT.BOAT.carries;
      for (const x of left.filter((y) => y.type !== 'BOAT').slice(room)) { c.hitBy[x.id] = by; dead.push(x); }
    }
    if (u.node && u.type !== 'BMB') nodes.add(u.node + '|' + u.side);
  }
  for (const k of nodes) {
    const [node, side] = k.split('|');
    if (fightersAt(c, node, side).length) continue;
    c.queue.push({ type: side === 'own' ? 'stack-lost' : 'garrison-broken', side, kind: 'garrison', node, uv: NODE[node].uv, ...decider(c.nodes[node].tally[side]) });
  }
  for (const e of c.enemies.filter((x) => !x.units.length)) {
    dropEnemy(c, e); c.stats.destroyed++;
    c.queue.push({ type: 'enemy-destroyed', side: 'foe', id: e.id, kind: e.kind, uv: enemyUV(e), node: e.at || null, ...decider(e.tally) });
  }
  for (const [list, kind] of [['groups', 'group'], ['flights', 'flight']]) for (const g of c[list].filter((x) => !(x.units || x.ids).length)) {
    c[list] = c[list].filter((x) => x !== g);
    c.queue.push({ type: 'stack-lost', side: 'own', kind, id: g.id, node: null, uv: lineAt(g.line, g.s), ...decider(g.tally) });
  }
}
function lose(c, u, info, s = stackOf(c, u)) {
  const uv = s ? lineAt(s.line, s.s) : u.node && NODE[u.node] ? NODE[u.node].uv : null;
  c.units = c.units.filter((x) => x !== u); delete c.hitBy[u.id];
  if (s && s.units) s.units = s.units.filter((x) => x !== u);
  if (s && s.ids) s.ids = s.ids.filter((id) => id !== u.id);
  if (u.side === 'own') c.stats.lost++;
  // a flight of ours keeps count of what it has lost, and to what
  if (s && s.kind === 'flight') { const by = info.by || 'none'; s.down[by] = (s.down[by] || 0) + 1; info = { ...info, flight: s.id, down: s.down[by] }; }
  c.queue.push({ type: 'unit-lost', side: u.side, id: u.id, unit: u.type, on: u.type, node: u.node || (s && s.at) || null, uv, ...info });
}
function dropEnemy(c, e) { c.enemies = c.enemies.filter((x) => x !== e); c.flights = c.flights.filter((x) => x !== e); }

// ---- the enemy
const costOf = (list) => list.reduce((a, t) => a + UNIT[t].cost, 0);
// a column the enemy can afford: at the top of its budget, chosen by lot
function pickColumn(c, budget, needInf = false) {
  const all = needInf ? COLUMNS.filter((l) => l.includes('INF')) : COLUMNS;
  const ok = all.filter((l) => costOf(l) <= budget && costOf(l) > budget - 3);
  return ok.length ? ok[Math.floor(c.rand() * ok.length)] : all[0];
}
// Port Halden loses strength. Returns how much it really lost, and keeps count of what took it (kind: 'column', 'boats' or 'raid').
function hitPort(c, kind, n) {
  const lost = Math.min(Math.max(0, c.hqHp), n);
  c.hqHp -= lost; c.stats.portLost[kind] = (c.stats.portLost[kind] || 0) + lost;
  return lost;
}
// A column or a boatload has come to a town, or has finished a fight there.
function enemyArrives(c, e) {
  const node = e.at || e.to, N = c.nodes[node];
  if (fightersAt(c, node).length) {
    // no more than a full stack fights in one place: the rest wait outside
    const there = foesAt(c, node).length;
    if (there && there + e.units.length > c.cfg.stackMax) { e.waiting = true; e.s = e.line.len; return; }
    e.waiting = false; e.state = 'fight'; e.at = node; e.s = e.line.len;
    c.queue.push({ type: 'fight-start', node, id: e.id });
    return;
  }
  e.waiting = false; e.state = 'move'; e.at = null;
  if (N.owner === 'own') {
    if (node === 'HQ') {
      const lost = hitPort(c, e.kind, Math.ceil(e.units.length / 2));
      dropEnemy(c, e); c.units = c.units.filter((u) => u.group !== e.id);
      c.queue.push({ type: 'hq-hit', side: 'own', kind: e.kind, by: e.units.slice().sort((a, b) => UNIT[a.type].front - UNIT[b.type].front)[0].type, on: 'HQ', id: e.id, lost });
      return;
    }
    if (has(e.units, 'INF')) { // it takes the town, and stays as its garrison
      N.owner = 'enemy'; flee(c, node); N.base = e.units.map((u) => u.type); N.regen = 0; N.tally.foe = {};
      const empty = !Object.keys(N.tally.own).length, d = decider(N.tally.own);
      e.units.forEach((u) => { u.node = node; u.group = null; });
      dropEnemy(c, e); c.settled[e.id] = node;
      c.queue.push({ type: 'town-lost', side: 'own', node, id: e.id, kind: e.kind, empty, by: empty ? 'INF' : d.by, on: empty ? null : d.on });
      return;
    }
  }
  // nothing to do here: press on
  if (e.kind === 'boats') {
    const boats = cnt(e.units, 'BOAT'), cargo = e.units.filter((u) => u.type !== 'BOAT').sort((a, b) => UNIT[a.type].front - UNIT[b.type].front || a.id - b.id);
    if (!boats) landed(c, e, node, e.id); // no boat to sail on in: from here it is a column like any other
    else {
      const ashore = cargo.slice(boats * UNIT.BOAT.carries); // more than the boats left can carry: the rest march
      if (ashore.length) {
        const m = { id: c.nextId++, side: 'foe', s: 0, tally: {}, group: null, pin: e.pin, waiting: false, state: 'move', at: null, units: ashore };
        ashore.forEach((u) => (u.group = m.id));
        e.units = e.units.filter((u) => !ashore.includes(u));
        c.enemies.push(m);
        landed(c, m, node, e.id);
      }
      e.from = node; e.to = e.target = 'HQ'; e.line = LINES['~' + node + '|HQ']; e.s = 0;
      return;
    }
  }
  march(c, e, node);
}
const cnt = (us, type) => us.filter((u) => u.type === type).length;
function march(c, e, node) {
  e.from = node; e.s = 0;
  e.to = nextHop(node, columnTarget(c, node, has(e.units, 'INF'))); e.line = LINES[node + '|' + e.to];
}
function landed(c, e, node, from) {
  Object.assign(e, { kind: 'column', branch: 'ground', gate: null, relief: false });
  march(c, e, node);
  c.queue.push({ type: 'landed', side: 'foe', kind: 'column', id: e.id, from, node, units: e.units.map((u) => u.type) });
}

// ---- in the air
// Where bombers in need come down: the nearest town we hold, however full, or null if we hold none.
function refuge(c, uv) {
  const own = NODES.filter((x) => c.nodes[x.id].owner === 'own').sort((a, b) => dist(uv, a.uv) - dist(uv, b.uv));
  return own.length ? own[0].id : null;
}
// The town has been taken: bombers standing there fly to the nearest town we hold, or are lost.
function flee(c, node) {
  const us = unitsAt(c, node).filter((u) => u.type === 'BMB'), to = refuge(c, NODE[node].uv);
  if (!us.length) return;
  if (!to) { us.forEach((u) => lose(c, u, { by: null, why: 'no-home' })); return; }
  const f = takeOff(c, us, node, to, 'move');
  f.diverted = true;
  c.queue.push({ type: 'move', side: 'own', from: node, to, n: us.length, id: f.id, sea: false, air: true, strike: false, fleeing: true });
}
function turnBack(f) { f.phase = 'back'; f.line = straight(f.uv, f.side === 'foe' ? f.start : NODE[f.home].uv); f.s = 0; }
function strike(c, f) {
  const foe = f.side === 'foe', e = !foe && typeof f.to === 'number' ? c.enemies.find((x) => x.id === f.to) : null, node = e ? e.at : typeof f.to === 'number' ? null : f.to;
  const at = foe ? unitsAt(c, node) : e ? exposed(e) : node ? foesAt(c, node) : [];
  const holding = !!node && c.nodes[node].owner === (foe ? 'own' : 'enemy'), burst = c.cfg.dps * c.cfg.strikeSecs;
  const answer = at.filter((u) => u.type !== 'BMB' && u.type !== 'AA').map((u) => [u.type, UNIT[u.type].atk * VS[u.type].BMB * burst]); // A.A. guns fire all the while bombers are in range instead
  const before = at.slice(), did = {}, n = f.units.length;
  for (let i = 0; i < n; i++) {
    let dmg = UNIT.BMB.atk * burst * (foe || f.auto ? 1 : c.cfg.keyed), u;
    while (dmg > 1e-9 && (u = aim('BMB', at))) {
      const k = VS.BMB[u.type] * soak(c, u, holding), d = Math.min(u.hp, dmg * k);
      hurt(c, u, d, 'BMB'); dmg -= d / k; did[u.type] = (did[u.type] || 0) + d;
    }
  }
  for (const [type, amount] of answer) { let dmg = amount; for (const b of f.units) { const d = Math.min(b.hp, dmg); if (d > 0) { hurt(c, b, d, type); dmg -= d; } } }
  const top = Object.entries(did).sort((a, b) => b[1] - a[1])[0];
  if (!foe) c.stats.strikes++;
  c.queue.push({ type: foe ? 'raid-bomb' : 'strike', side: f.side, id: f.id, auto: !!f.auto, target: f.to, node, uv: f.uv, n, gone: !at.length, by: 'BMB', on: top ? top[0] : null, kills: before.filter((u) => u.hp <= 1e-6).map((u) => u.type) });
  // every bomber still flying costs Port Halden one strength, whoever is standing there
  const through = f.units.filter((u) => u.hp > 1e-6).length;
  if (foe && node === 'HQ' && through) { const lost = hitPort(c, 'raid', through); c.queue.push({ type: 'hq-hit', side: 'own', kind: 'raid', by: 'BMB', on: 'HQ', id: f.id, n: through, lost }); }
  bury(c);
}
// Would an A.A. gun of the enemy's, standing anywhere or on the move, have a flight in range on the way from a to b?
// (Guns in the stack flown at, or beside it in the same fight, are at the end of the way, so they count.)
function gunsOnTheWay(c, a, b) {
  const way = straight(a, b), at = Array.from({ length: 9 }, (_, i) => lineAt(way, (way.len * i) / 8));
  return c.units.some((u) => {
    if (u.side !== 'foe' || u.type !== 'AA') return false;
    const s = stackOf(c, u), gun = s ? lineAt(s.line, s.s) : NODE[u.node].uv;
    return at.some((p) => dist(gun, p) <= c.cfg.aaRange);
  });
}
// Bombers guard the town of ours they stand in: once rearmed they fly together, unasked, at the nearest enemy column or
// boats in reach that they can get to without coming under A.A. guns.
function cover(c) {
  for (const n of NODES) {
    const here = unitsAt(c, n.id).filter((u) => u.type === 'BMB');
    if (c.nodes[n.id].owner !== 'own' || !here.length || here.some((u) => u.rearm > 0)) continue;
    const near = (e) => dist(enemyUV(e), n.uv);
    const e = c.enemies.filter((x) => x.kind !== 'raid' && near(x) <= c.cfg.cover && !gunsOnTheWay(c, n.uv, enemyUV(x))).sort((a, b) => near(a) - near(b))[0];
    if (!e) continue;
    const f = takeOff(c, here, n.id, e.id, 'strike');
    f.auto = true;
    c.queue.push({ type: 'move', side: 'own', from: n.id, to: e.id, n: here.length, id: f.id, sea: false, air: true, strike: true, auto: true });
  }
}
function moveFlights(c, dt) {
  for (const f of c.flights.slice()) {
    const own = f.side === 'own';
    if (f.phase === 'out' && typeof f.to === 'number') { // follow the column
      if (c.settled[f.to]) f.to = c.settled[f.to]; // it has taken a town and stands there now
      const e = c.enemies.find((x) => x.id === f.to);
      if (e || typeof f.to === 'string') { f.line = straight(f.uv, e ? enemyUV(e) : NODE[f.to].uv); f.s = 0; }
      else { c.queue.push({ type: 'strike', side: 'own', id: f.id, target: f.to, node: null, uv: f.uv, n: f.units.length, gone: true, by: 'BMB', on: null, kills: [] }); f.struck = true; turnBack(f); }
    }
    // the town they were to land in has fallen: make for the nearest one we still hold
    if (own && f.phase === 'out' && f.mission === 'move' && c.nodes[f.to].owner !== 'own') { f.diverted = true; turnBack(f); }
    if (own && f.phase === 'back' && c.nodes[f.home].owner !== 'own') {
      const to = refuge(c, f.uv);
      f.diverted = true;
      if (!to) { f.units.slice().forEach((u) => lose(c, u, { by: null, why: 'no-home' }, f)); c.flights = c.flights.filter((x) => x !== f); continue; }
      f.home = to;
      turnBack(f);
    }
    f.s += UNIT.BMB.speed * c.cfg.speedMul * dt;
    f.uv = flightUV(f);
    if (f.s < f.line.len) continue;
    if (f.phase === 'out' && f.mission === 'strike') { strike(c, f); if (f.units.length) { f.struck = true; turnBack(f); } continue; }
    if (!own) { dropEnemy(c, f); c.units = c.units.filter((u) => u.group !== f.id); c.queue.push({ type: 'flight-home', side: 'foe', id: f.id, node: null, n: f.units.length }); continue; }
    const node = landsAt(f);
    c.flights = c.flights.filter((x) => x !== f);
    f.units.forEach((u) => { u.node = node; u.group = null; if (f.struck) u.rearm = c.cfg.rearm; });
    c.queue.push({ type: 'flight-home', side: 'own', id: f.id, node, n: f.units.length, diverted: !!f.diverted });
  }
}
// Every A.A. gun, of either side, standing in a town or on the move, fires at the nearest enemy flight in range.
// A gun firing at aircraft is not firing at anything on the ground that tick.
function aaFire(c, dt) {
  c.busy = new Set();
  if (!c.flights.length) return;
  for (const u of c.units.filter((x) => x.type === 'AA')) {
    const s = stackOf(c, u), uv = s ? lineAt(s.line, s.s) : u.node && NODE[u.node] ? NODE[u.node].uv : null;
    if (!uv) continue;
    let f = null, near = c.cfg.aaRange;
    for (const x of c.flights) { const d = dist(uv, x.uv); if (x.side !== u.side && d <= near && x.units.some((b) => b.hp > 1e-6)) { f = x; near = d; } }
    if (!f) continue;
    const b = f.units.find((x) => x.hp > 1e-6);
    c.busy.add(u.id);
    hurt(c, b, Math.min(b.hp, UNIT.AA.atk * VS.AA.BMB * c.cfg.dps * dt), 'AA');
    // one report a second from each battery for each flight, for the view to draw
    const key = u.node || u.group;
    if (!(c.t < f.seen[key] + 1)) { f.seen[key] = c.t; c.queue.push({ type: 'aa-fire', side: u.side, id: f.id, node: u.node || null, uv, at: f.uv, by: 'AA', on: 'BMB' }); }
  }
  bury(c);
}

// ---- the clock
function heal(c, dt) {
  const cfg = c.cfg;
  for (const u of c.units) if (u.node && u.rearm > 0) u.rearm = Math.max(0, u.rearm - dt);
  for (const n of NODES) {
    const N = c.nodes[n.id], mine = unitsAt(c, n.id), foes = unitsAt(c, n.id, 'foe');
    if (N.owner === 'own') {
      // units rest and refit in a town we hold, unless it is under attack
      if (mine.length && !foesAt(c, n.id).length) for (const u of mine) u.hp = Math.min(UNIT[u.type].hp, u.hp + cfg.heal * dt);
    } else if (!mine.length && N.base.length) { // a garrison left alone heals, and lost units are replaced one at a time
      for (const u of foes) u.hp = Math.min(UNIT[u.type].hp, u.hp + (UNIT[u.type].hp / cfg.garrisonRegen) * dt);
      const missing = N.base.slice();
      for (const u of foes) { const i = missing.indexOf(u.type); if (i >= 0) missing.splice(i, 1); }
      if (!missing.length) { N.regen = 0; continue; }
      N.regen += dt;
      if (N.regen >= cfg.garrisonRegen / N.base.length) {
        N.regen = 0;
        const type = missing.includes('INF') ? 'INF' : missing[0], u = addUnit(c, type, n.id, 'foe');
        c.queue.push({ type: 'reinforced', side: 'foe', node: n.id, unit: type, id: u.id });
      }
    }
  }
}
function timetable(c) {
  const cfg = c.cfg;
  // the enemy's timetable runs on its own clock, which starts when we take our first town or the grace time is up
  const et = c.et, go = c.started, spread = () => 0.8 + c.rand() * 0.4;
  if (cfg.columns) for (const g of Object.keys(GATES)) {
    if (c.nodes[g].owner !== 'enemy') {
      c.next.col[g] = Math.max(c.next.col[g], et + 8);
      // a gateway we hold is counter-attacked from outside the map, again and again
      if (c.relief[g] !== undefined && c.t >= c.relief[g]) {
        spawnColumn(c, g, pickColumn(c, reliefBudget(c), true), true);
        c.relief[g] = c.t + cfg.reliefEvery * spread();
      }
      continue;
    }
    delete c.relief[g];
    if (go && et >= c.next.col[g]) {
      // the more ground we take, the harder the enemy pushes back
      const inland = NODES.filter((n) => !n.port && c.nodes[n.id].owner === 'own').length;
      spawnColumn(c, g, pickColumn(c, Math.min(cfg.colStrMax, cfg.colStr + et / cfg.colGrow + cfg.colTown * inland)));
      c.next.col[g] = et + Math.max(cfg.colMin, cfg.colBase - et * cfg.colRamp) * spread();
    }
  }
  if (cfg.raids && go && et >= c.next.raid) {
    // bombers look for armour in the open: a stack with tanks and no A.A. guns is three times as tempting
    const held = NODES.map((n) => ({ id: n.id, us: unitsAt(c, n.id) })).filter((h) => h.us.length).map(({ id, us }) => ({ id, w: (has(us, 'AA') ? 1 : 3) * (1 + us.filter((u) => u.type === 'TNK').length) }));
    let pick = c.rand() * held.reduce((a, h) => a + h.w, 0), target = 'HQ';
    // a set share of raids goes for Port Halden itself; the rest pick a stack
    if (c.rand() >= cfg.raidHQ) for (const h of held) { pick -= h.w; if (pick <= 0) { target = h.id; break; } }
    spawnRaid(c, target, Math.min(cfg.raidMax, 1 + Math.floor(et / cfg.raidGrow)));
    c.next.raid = et + Math.max(cfg.raidMin, cfg.raidBase - et / 40) * spread();
  }
  // boats sail from the island for as long as the enemy holds it
  if (cfg.ships && go && c.nodes.XI.owner === 'enemy' && et >= c.next.ship) {
    const ports = NODES.filter((n) => n.port && !n.island && c.nodes[n.id].owner === 'own').map((n) => n.id);
    const target = ports[Math.floor(c.rand() * (ports.length + 1))] || 'HQ'; // HQ is the likeliest
    spawnBoats(c, target, BOATLOADS[Math.min(BOATLOADS.length - 1, Math.floor(et / cfg.shipGrow + c.rand() * 2))]);
    c.next.ship = et + Math.max(cfg.shipMin, cfg.shipBase - et / 30) * spread();
  }
}
const reliefBudget = (c) => Math.min(c.cfg.colStrMax, c.cfg.reliefStr + gatesHeld(c) * 0.75 + c.t / c.cfg.colGrow / 2);

export function step(c, dt) {
  if (c.result) return [];
  const cfg = c.cfg;
  c.t += dt;
  c.supply = Math.min(cfg.supplyMax, c.supply + supplyRate(c) * dt);
  c.reload = Math.max(0, c.reload - dt);
  heal(c, dt);

  // reinforcements arriving
  for (const p of c.pending.filter((x) => x.at <= c.t)) { const u = addUnit(c, p.type, 'HQ'); c.queue.push({ type: 'arrive', side: 'own', unit: p.type, id: u.id }); }
  c.pending = c.pending.filter((x) => x.at > c.t);

  if (!c.started && (c.stats.captures > 0 || c.t >= cfg.grace)) c.started = true;
  if (c.started) c.et += dt;
  timetable(c);

  // our stacks on the road
  for (const g of c.groups.slice()) {
    if (g.fight) continue;
    g.speed = speedOf(c, c.units.filter((u) => u.group === g.id), g.sea);
    g.s += g.speed * dt;
    if (g.s >= g.line.len) {
      // marching on through a town we still hold; if it has fallen meanwhile, the order ends there
      if (g.route.length && c.nodes[g.to].owner === 'own') { const nxt = g.route.shift(); g.line = routeLine(g.to, nxt, g.sea); g.from = g.to; g.to = nxt; g.s = 0; continue; }
      c.groups = c.groups.filter((x) => x !== g);
      c.units.forEach((u) => { if (u.group === g.id) { u.group = null; u.node = g.to; } });
      c.queue.push({ type: 'moved', side: 'own', node: g.to, id: g.id });
      if (foesAt(c, g.to).length) c.queue.push({ type: 'fight-start', node: g.to });
    }
  }

  // enemy columns and boats on the move
  for (const e of c.enemies.slice()) {
    const pinned = e.pin > 0;
    if (pinned) e.pin = Math.max(0, e.pin - dt); // it wears off whether the stack is marching or fighting
    if (pinned || e.kind === 'raid' || e.state !== 'move' || e.group) continue;
    e.s += speedOf(c, e.units, e.kind === 'boats') * dt;
    if (e.s >= e.line.len) enemyArrives(c, e);
  }
  cover(c);
  moveFlights(c, dt);
  aaFire(c, dt);

  // a stack of ours and one of theirs meeting on the same road or sea lane, head on or from behind, stop and fight
  const meets = (g, x) => (x.from === g.to && x.to === g.from && g.line.len - g.s - x.s <= 0.3) || (x.from === g.from && x.to === g.to && Math.abs(g.s - x.s) <= 0.3);
  for (const g of c.groups) {
    if (g.fight) continue;
    const e = c.enemies.find((x) => x.kind === (g.sea ? 'boats' : 'column') && x.state === 'move' && !x.group && meets(g, x));
    if (e) { g.fight = e.id; e.group = g.id; g.tally = {}; c.queue.push({ type: 'fight-start', uv: groupUV(g), id: e.id }); }
  }
  for (const g of c.groups.slice()) {
    if (!g.fight) continue;
    const e = c.enemies.find((x) => x.id === g.fight);
    if (e) exchange(c, exposed({ sea: g.sea, units: c.units.filter((u) => u.group === g.id) }), exposed(e), dt, null);
    if (!e || !c.enemies.includes(e)) g.fight = null;
    else if (!c.groups.includes(g)) e.group = null;
  }

  // fighting in the towns
  for (const n of NODES) {
    const N = c.nodes[n.id], mine = fightersAt(c, n.id), foes = foesAt(c, n.id);
    if (mine.length && foes.length) exchange(c, unitsAt(c, n.id), foes, dt, N.owner === 'own' ? 'own' : 'foe');
    const still = fightersAt(c, n.id);
    if (!still.length) for (const e of c.enemies.filter((x) => x.state === 'fight' && x.at === n.id)) enemyArrives(c, e);
    // any arm can break a garrison, but only infantry can take the town
    else if (N.owner === 'enemy' && has(still, 'INF') && !foesAt(c, n.id).length) {
      const d = decider(N.tally.foe);
      N.owner = 'own'; N.base = []; N.regen = 0; c.stats.captures++;
      c.queue.push({ type: 'capture', side: 'own', node: n.id, gate: !!GATES[n.id], by: 'INF', on: d.on, beat: d });
      if (GATES[n.id]) c.relief[n.id] = c.t + cfg.reliefDelay; // the enemy will try to take a gateway back
    }
    if (!foesAt(c, n.id).length) N.tally.own = {};
    if (!unitsAt(c, n.id).length && N.owner === 'enemy') N.tally.foe = {};
  }

  if (c.hqHp <= 0) { c.hqHp = 0; c.result = 'lose'; c.reason = 'hq'; c.queue.push({ type: 'lose' }); }
  else if (gatesSecured(c) === Object.keys(GATES).length) {
    // all four gateways are ours: hold them together for winHold seconds to win
    if (c.holdFor === 0) {
      c.queue.push({ type: 'hold-start' });
      // the enemy throws everything at the gateways at once: the last stand
      if (cfg.columns) for (const g of Object.keys(GATES)) { spawnColumn(c, g, pickColumn(c, Math.min(cfg.colStrMax, reliefBudget(c) + cfg.lastStand), true), true); c.relief[g] = c.t + cfg.reliefEvery; }
    }
    c.holdFor += dt;
    if (c.holdFor >= cfg.winHold) { c.result = 'win'; c.reason = 'gateways'; c.queue.push({ type: 'win' }); }
  } else if (c.holdFor > 0) { c.holdFor = 0; c.queue.push({ type: 'hold-broken' }); }
  // nightfall: an unfinished campaign is settled by the ground held
  if (!c.result && c.t >= cfg.limit) { c.result = heldTowns(c) >= cfg.nightTowns && gatesSecured(c) >= cfg.nightGates ? 'win' : 'lose'; c.reason = 'nightfall'; c.queue.push({ type: c.result }); }
  const out = c.queue; c.queue = [];
  return out;
}

// How far along the taking of an enemy town is: the share of its garrison's full health destroyed, 0 to 1, or null
// when nothing is happening there. A town at 1 that is still the enemy's is waiting for infantry to walk in.
export function captureProgress(c, id) {
  const N = c.nodes[id];
  if (!N || N.owner !== 'enemy' || !unitsAt(c, id).length) return null;
  const full = N.base.reduce((a, t) => a + UNIT[t].hp, 0), now = unitsAt(c, id, 'foe').reduce((a, u) => a + u.hp, 0);
  return full ? Math.min(1, Math.max(0, 1 - now / full)) : 1;
}
// Where fighting is going on right now, for the view to put smoke on.
export function fightsNow(c) {
  return NODES.filter((n) => fightersAt(c, n.id).length && foesAt(c, n.id).length).map((n) => n.uv).concat(c.groups.filter((g) => g.fight).map(groupUV));
}
