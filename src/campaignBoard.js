// What the campaign view puts on the table, worked out without drawing anything: which letters the barrage tags carry,
// which chips a selected stack gets on the road map, and which pieces stand where. Tested in tests/campaignBoard.test.mjs.
import { MORSE } from './morse.js';
import { MAP_W, MAP_H, MAP_CZ, FRIENDLY } from './geo.js';
import { NODES, GATES, TYPES, VS, unitsAt, foesAt, enemyUnits, enemyUV, groupUV, flightUV, lineAt, strikeOptions, canMove, barrageTargets } from './campaign.js';

// ---- barrage letters
// A garrison is shelled with its town's own road-map letter. Stacks on the move get a letter of three marks where one is
// free (quick to key, and it registers at once), then one of four.
const FIRE = ['S', 'U', 'O', 'R', 'W', 'D', 'K', 'G'], FIRE_MORE = ['J', 'F', 'V', 'B', 'C', 'L', 'P', 'X', 'Y', 'Z', 'Q', 'H'];
export const clash = (a, b) => MORSE[a].startsWith(MORSE[b]) || MORSE[b].startsWith(MORSE[a]);
// live: every letter on the sheet. movers: those of them on moving stacks. With no clear letter left, two moving stacks
// share one: the order then goes to the one nearest Port Halden.
export function fireLetter(live, movers = [], rand = Math.random) {
  for (const list of [FIRE, FIRE_MORE]) {
    const free = list.filter((a) => live.every((b) => !clash(a, b)));
    if (free.length) return free[Math.floor(rand() * free.length)];
  }
  const share = movers.length ? movers : live;
  return share[Math.floor(rand() * share.length)];
}

// The letters of the stacks on the move, given those of a moment ago (prev). targets: barrageTargets. towns: the letters
// the garrisons are using. A stack keeps its letter unless a garrison now needs the room; keying: a letter is half keyed,
// so nothing may change under the operator's hand.
export function assignLetters(prev, targets, towns, keying = false, rand = Math.random) {
  const movers = targets.filter((b) => !b.node), out = new Map();
  for (const b of movers) { const w = prev.get(b.target); if (w && (keying || !towns.some((t) => clash(t, w)))) out.set(b.target, w); }
  for (const b of movers) if (!out.has(b.target)) { const used = [...out.values()]; out.set(b.target, fireLetter([...towns, ...used], used, rand)); }
  return out;
}
// Enemy stacks bombers can be sent at keep the chip they first got, though the engine hands the letters out afresh by
// distance: a chip must not jump to another column while it is being keyed.
export function keepCodes(prev, columns) {
  const out = new Map(), free = columns.map((x) => x.code);
  for (const x of columns) { const w = prev.get(x.id); if (w && free.includes(w)) { out.set(x.id, w); free.splice(free.indexOf(w), 1); } }
  for (const x of columns) if (!out.has(x.id)) out.set(x.id, free.shift());
  return out;
}
// What a shell already in the air will come down on: its target, or the garrison that target has since become, or null.
export function followTarget(c, target) {
  const live = (t) => barrageTargets(c).some((b) => b.target === t), town = 'T:' + c.settled[target];
  return live(target) ? target : live(town) ? town : null;
}

// ---- road-map chips
// Every place the stack at `from` can be ordered to: { to, code, strike, closed, n }. The engine is asked about each one.
// strike: only bombers would go, to bomb it. closed: the engine would refuse it just now (town full, bombers rearming).
// n: how many units the engine would send there.
export function orderTargets(c, from, type = null) {
  const all = NODES.map((n) => ({ to: n.id, code: n.code })).concat(strikeOptions(c, from).columns.map((x) => ({ to: x.id, code: x.code })));
  return all.map((o) => ({ ...o, can: canMove(c, from, o.to, type) })).filter(({ can }) => can.ok || can.why === 'full' || can.why === 'rearming')
    .map(({ to, code, can }) => ({ to, code, strike: can.ok ? can.strike : can.why === 'rearming', closed: !can.ok, n: can.ok ? can.n : 0 }));
}
// How many units such an order takes, for the order line: [least, most] over the places open to it, or null if none is. Those
// that only bombers would go to, to bomb, count only when there is no other.
export function goingOn(targets) {
  const open = targets.filter((o) => !o.closed), towns = open.filter((o) => !o.strike), n = (towns.length ? towns : open).map((o) => o.n);
  return n.length ? [Math.min(...n), Math.max(...n)] : null;
}

// ---- the matchups, for the order form: whom an arm is best against, and who hits it at double strength
export const matchups = (type) => ({
  beats: TYPES.filter((t) => VS[type][t] === Math.max(...TYPES.map((q) => VS[type][q]))),
  fears: TYPES.filter((t) => t !== type && VS[t][type] >= 2),
});

// ---- pieces
// Everything on the board as stacks: { key, side, place, node?, uv, types, facing, flight? }. types: the arms present, in
// a fixed order, each with its units: one piece is drawn for each. facing: an enemy stack is at the same spot; at: its key.
export function stacksOn(c) {
  const out = [], sort = (us) => TYPES.map((type) => ({ type, units: us.filter((u) => u.type === type) })).filter((t) => t.units.length);
  const add = (s, us) => { if (us.length) out.push({ ...s, types: sort(us) }); };
  for (const n of NODES) {
    const own = unitsAt(c, n.id), foe = foesAt(c, n.id), facing = !!own.length && !!foe.length;
    add({ key: 'o' + n.id, side: 'own', place: 'town', node: n.id, uv: n.uv, facing, at: facing && 'f' + n.id }, own);
    add({ key: 'f' + n.id, side: 'foe', place: 'town', node: n.id, uv: n.uv, facing, at: facing && 'o' + n.id }, foe);
  }
  for (const g of c.groups) add({ key: 'g' + g.id, side: 'own', place: g.sea ? 'sea' : 'road', uv: groupUV(g), facing: !!g.fight, at: g.fight && 'e' + g.fight }, c.units.filter((u) => u.group === g.id));
  for (const e of c.enemies) if (e.kind !== 'raid' && e.state !== 'fight') add({ key: 'e' + e.id, side: 'foe', place: e.kind === 'boats' ? 'sea' : 'road', uv: e.waiting ? lineAt(e.line, e.line.len - 1.6) : enemyUV(e), facing: !!e.group, at: e.group && 'g' + e.group }, enemyUnits(c, e));
  for (const f of c.flights) add({ key: 'a' + f.id, side: f.side, place: 'air', uv: flightUV(f), facing: false, flight: f }, f.units);
  return out;
}
// Where each stack stands on the table: Map key -> { x, z, slots: [[dx, dz]], top, box }. x, z is the middle of its front
// row; slots are the pieces' places from there, in the order of `types`; top is where a tag sits over its head.
// Up to three pieces stand in a row, more in two, the back row looking out between the front; at Port Halden there is room for one long row. Stacks are then moved
// apart until no two cover each other: the ones on the road give way to the ones in the towns.
export const PIECE = 1.3;
// Each piece is soldered to a thin oblong base of its own.
export const BASE = { w: 0.76, d: 0.36 };
// How many units a piece stands for is on a small plate, on the front edge of its own base: [x, z] from the piece's place.
// turn: how far the piece has been turned about (a bomber in flight), so that the plate stays on the player's side of it.
export const FEET = 0.12; // the figure's feet, and the middle of its base, stand this far in front of that place
export const PLATE = { w: 0.56, h: 0.36 };
export const plateOn = (turn = 0) => { const near = FEET + BASE.d / 2 - 0.02; return [0 - Math.sin(turn) * near, Math.cos(turn) * near]; };
// A piece leans back, so from above its head lies north of its feet. The desk lamp, low and to the left, throws its shadow
// from there to the right and a little toward the player. The corners of that shadow on the table, from the middle of the
// feet: [near left, near right, far right, far left], each [x, z]. lift: how far off its base the piece is held; wide: how many times a piece's width it is.
export const LEAN_BACK = 0.95;
// a point on a leaning piece, right of the middle of its feet and up from them, as [x, y, z] from its place on the table
export const onPiece = (right, up) => [right, 0.08 + up * Math.cos(LEAN_BACK), FEET - up * Math.sin(LEAN_BACK)];
// how far the battery is thrown back, and tilted, by its own shot. left: what is left of the recoil, 1 to 0; none before the first shot
export const kickBack = (left = 0) => { const q = Math.sin(left * Math.PI); return [-0.07 * q, 0.03 * q]; };
const THROWN = [0.74, -0.36];
export const shadowOn = (lift = 0, wide = 1) => { const [x, z] = THROWN, half = (PIECE * wide) / 2; return [[-half, 0], [half, 0], [half, 1], [-half, 1]].map(([a, up]) => [a + x * (up * PIECE + lift), z * (up * PIECE + lift)]); };
const CLOSE = 0.87, OPEN = 0.92, ROW = 0.9, HALF = PIECE * 0.42, HEAD = 1.2, FOOT = 0.2;
const LEAN = { HQ: [-0.6, 1.1], OR: [-0.85, 0.38], MA: [0.75, 0.38], DM: [-0.2, 0.38], XR: [0.2, 0.38] }; // crowded neighbours stand a little apart
// the gun that fires the barrage: a wider piece, in a place of its own beside Port Halden
export const BATTERY = { x: (FRIENDLY.ground[0] - 0.5) * MAP_W, z: (FRIENDLY.ground[1] - 0.5) * MAP_H + MAP_CZ + 0.45, w: PIECE * 1.5, deep: HEAD };
export function arrange(stacks) {
  const all = [], out = new Map();
  for (const s of stacks) {
    const n = s.types.length, gap = s.node === 'HQ' && !s.facing ? OPEN : CLOSE, cols = s.node === 'HQ' && !s.facing ? n : Math.min(3, n);
    const slots = s.types.map((_, i) => { const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols), aside = row && (inRow - cols) % 2 === 0 ? 0.5 : 0; return [((i % cols) - (inRow - 1) / 2 + aside) * gap, -row * ROW]; });
    const [dx, dz] = s.place === 'town' ? LEAN[s.node] || [0, 0.38] : [0, 0.3], half = ((cols - 1) / 2) * gap + HALF, deep = (Math.ceil(n / cols) - 1) * ROW + HEAD;
    const p = { x: (s.uv[0] - 0.5) * MAP_W + dx + (s.facing ? (s.side === 'own' ? -1 : 1) * (half + 0.03) : 0), z: (s.uv[1] - 0.5) * MAP_H + MAP_CZ + dz, slots, half, deep, firm: s.place === 'town' ? 0.12 : 1 };
    out.set(s.key, p);
    if (s.place !== 'air') all.push(p);
  }
  all.push({ x: BATTERY.x, z: BATTERY.z, half: BATTERY.w / 2, deep: HEAD, firm: 0 });
  for (let k = 0; k < 400; k++) {
    let moved = false;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], ox = a.half + b.half + 0.01 - Math.abs(a.x - b.x), za = a.z + (FOOT - a.deep) / 2, zb = b.z + (FOOT - b.deep) / 2, oz = (a.deep + b.deep) / 2 + FOOT + 0.01 - Math.abs(za - zb), give = a.firm + b.firm;
      if (ox <= 0.005 || oz <= 0.005 || !give) continue;
      moved = true;
      const along = ox <= oz ? 'x' : 'z', push = (ox <= oz ? ox : oz) * ((along === 'x' ? a.x < b.x : za < zb) ? -1 : 1);
      a[along] += (push * a.firm) / give; b[along] -= (push * b.firm) / give;
    }
    if (!moved) break;
  }
  for (const [key, p] of out) { p.top = p.z - p.deep - 0.1; if (all.includes(p)) p.box = { x0: p.x - p.half, x1: p.x + p.half, z0: p.z - p.deep, z1: p.z + FOOT }; out.set(key, p); }
  return out;
}
export const wearOf = (share) => (share <= 0.35 ? 2 : share <= 0.75 ? 1 : 0);

// The name of a town is printed below the pieces that stand in it, on both maps, a gateway or a port with a line under
// that. Port Halden's has no room there: it is on the water beside the town. nameAt: the middle of the letters, on the table.
const table = ([u, v]) => [(u - 0.5) * MAP_W, (v - 0.5) * MAP_H + MAP_CZ], nameHalf = (n) => n.name.length * 0.14;
export function nameAt(n) {
  const [x, z] = table(n.uv), most = MAP_W / 2 - 0.4 - nameHalf(n);
  return n.hq ? [x - 3.2, z - 0.6] : [Math.min(most, Math.max(-most, x + (LEAN[n.id] || [0])[0] * 0.8)), z + 1.04];
}
export const nameBox = (n) => { const [x, z] = nameAt(n), half = nameHalf(n); return { x0: x - half, x1: x + half, z0: z - 0.18, z1: z + (GATES[n.id] || (n.port && !n.hq) ? 0.46 : 0.18) }; };
// The flag that shows who holds a town: [x, z] of the pole from the middle of the town, behind and to the left of the
// pieces, and how tall. None at Port Halden: the headquarters flies its own. flagBox: the ground the cloth hides.
export const flagAt = (n) => (n.hq ? null : [-0.78, -0.5, GATES[n.id] ? 1.25 : 0.95]);
export const flagBox = (n, cam) => { const [x, z] = table(n.uv), [dx, dz, tall] = flagAt(n); return { x0: x + dx, x1: x + dx + 0.5, z0: seenAt(z + dz, tall, cam), z1: seenAt(z + dz, tall - 0.36, cam) }; };

// ---- keeping tags off one another
// Tags float a little over the table and pieces lean up from it, so from the operator's chair both are seen further north
// than they are: the more so the further away. cam: { y, z } of the eye. These give the ground each hides from it.
const TAG_UP = 0.5, seenAt = (z, up, cam) => z - (up * (cam.z - z)) / (cam.y - up);
export const tagSeen = (t, cam) => ({ z: seenAt(t.z, TAG_UP, cam), h: t.h * (0.894 + (0.447 * (cam.z - t.z)) / cam.y) }); // (a tag faces the eye, so it is tilted)
export const seenBox = (p, cam) => ({ x0: p.x - p.half, x1: p.x + p.half, z0: seenAt(p.z - (p.deep - HEAD) - 0.88, 0.78, cam), z1: p.z + 0.46 });
// tags: [{ x, z, w, h, own, was }], x the middle and z the southern edge, where it would like to be: over its own stack.
// boxes: the ground the pieces cover, own among them. was: how far it stood from that place a moment ago, [dx, dz].
// A tag with room stays. One that has none goes to the nearest place clear of every piece and every other tag, above or
// beside or below its own stack and no nearer another's than it can help; if there is none, to where it covers least.
// soft: what is better left to be read, such as the names of towns, but never at the cost of covering a piece.
// The southern ones are placed first. Returns the new places in the same order.
const NEAR = 4.2; // no further than this from where it would like to be
export function spreadTags(tags, { top, half, boxes = [], soft = [], cam = null, foot = Infinity }) {
  const placed = [], q = cam ? TAG_UP / (cam.y - TAG_UP) : 0, seen = (z) => z * (1 + q) - (cam ? q * cam.z : 0), real = (z) => (z + (cam ? q * cam.z : 0)) / (1 + q);
  const north = seen(top), south = foot === Infinity ? foot : seen(foot), fit = (t, x) => Math.min(half - t.w / 2, Math.max(-half + t.w / 2, x));
  const over = (l, r, t, b, o) => Math.max(0, Math.min(r, o.x1) - Math.max(l, o.x0)) * Math.max(0, Math.min(b, o.z1) - Math.max(t, o.z0));
  const away = (l, r, t, b, o) => Math.hypot(Math.max(0, o.x0 - r, l - o.x1), Math.max(0, o.z0 - b, t - o.z1));
  const out = tags.map((t) => ({ ...t }));
  for (const t of out.slice().sort((a, b) => b.z - a.z)) {
    const tall = (z) => (cam ? tagSeen({ z: real(z), h: t.h }, cam).h : t.h), x0 = fit(t, t.x), z0 = Math.min(south, Math.max(north, seen(t.z))), h = tall(z0), reach = (o) => o.x1 > x0 - t.w - NEAR && o.x0 < x0 + t.w + NEAR && o.z1 > z0 - h - NEAR && o.z0 < z0 + h + NEAR;
    const near = boxes.filter(reach), others = near.filter((o) => o !== t.own), words = soft.filter(reach), slips = placed.filter(reach);
    // how bad a place is: how far off, and far worse, what it would cover. Past `most` it does not matter by how much.
    const cost = (x, z, most) => {
      const l = x - t.w / 2, r = l + t.w, n = z - tall(z); let c = Math.hypot(x - x0, z - z0);
      if (c >= most) return c;
      for (const o of slips) { const a = over(l, r, n, z, o); if (a > 1e-6) c += 40 + 40 * a; }
      for (const o of near) { const a = over(l, r, n, z, o); if (a > 1e-6) c += 3 + 25 * a; }
      for (const o of words) { const a = over(l, r, n, z, o); if (a > 1e-6) c += 0.8 + 2 * a; }
      if (c >= most || !t.own) return c;
      const mine = away(l, r, n, z, t.own);
      for (const o of others) if (away(l, r, n, z, o) < mine - 1e-6) { c += 2; break; }
      return c;
    };
    let best = [x0, z0], least = cost(x0, z0, Infinity);
    const stirs = near.concat(slips, words).some((o) => over(x0 - t.w / 2, x0 + t.w / 2, z0 - h, z0, o) > 1e-6);
    if (stirs) {
      const e = 1e-7, xs = [x0], zs = [z0];
      for (const o of near.concat(slips, words)) { xs.push(o.x0 - t.w / 2 - e, o.x1 + t.w / 2 + e); zs.push(o.z0 - e, o.z1 + tall(o.z1) + e); }
      const X = xs.filter((x) => Math.abs(x) <= half - t.w / 2 + 1e-9), Z = zs.filter((z) => z >= north - 1e-9 && z <= south + 1e-9);
      for (const x of X) for (const z of Z) { if (Math.hypot(x - x0, z - z0) > NEAR) continue; const c = cost(x, z, least); if (c < least) { least = c; best = [x, z]; } }
      // where it stood a moment ago will do, unless there is a much better place: a tag being keyed must not hop about
      if (t.was) { const x = fit(t, t.x + t.was[0]), z = Math.min(south, Math.max(north, seen(t.z + t.was[1]))); if (cost(x, z, least + 1.2) < least + 1.2) best = [x, z]; }
    }
    t.x = best[0]; t.z = real(best[1]);
    placed.push({ x0: t.x - t.w / 2, x1: t.x + t.w / 2, z0: best[1] - tall(best[1]), z1: best[1] });
  }
  return out;
}
