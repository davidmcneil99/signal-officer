// What a fight looks like on the map, worked out without drawing anything: who fires and who is hit, how a piece jolts,
// where a lost one lands, how worn an arm looks. Tested in tests/campaignFight.test.mjs.
import { MAP_W, MAP_H, MAP_CZ } from './geo.js';
import { UNIT } from './campaign.js';
import { PIECE, wearOf } from './campaignBoard.js';

// One piece stands for every unit of its arm, so it shows the strength of them all together.
export const wearOfArm = (units) => wearOf(units.reduce((a, u) => a + u.hp, 0) / units.reduce((a, u) => a + UNIT[u.type].hp, 0));

// An event from the engine that is a blow on one stack: which (its key in stacksOn), and the arm that took the worst of it.
export function felt(ev) {
  if (ev.gone || !['barrage-hit', 'strike', 'raid-bomb'].includes(ev.type)) return null;
  return { key: ev.type === 'raid-bomb' ? 'o' + ev.node : ev.node ? 'f' + ev.node : 'e' + ev.target, arm: ev.on };
}
// A piece that fires, or is hit: thrown back at once, then settling. age: seconds since. Returns [how far, how far it tilts].
export const JOLT = 0.32;
export const jolt = (age) => { const f = age > 0 && age < JOLT ? Math.sin(Math.PI * Math.sqrt(age / JOLT)) : 0; return [0.1 * f, 0.1 * f]; };

// Every stack that is firing at another just now: { key, at: the other's, side, arms: those of its arms that fire }.
export const shots = (stacks) => stacks.filter((s) => s.at).map((s) => ({ key: s.key, at: s.at, side: s.side, arms: s.types.map((t) => t.type).filter((t) => (s.place === 'sea' ? t === 'BOAT' : t !== 'BMB')) })).filter((s) => s.arms.length);
// where the end of the barrel is on each picture (256 across), as [right, up] on the leaning piece; theirs are mirrored
const BARREL = { INF: [222, 18], TNK: [246, 99], AA: [230, 16], BOAT: [246, 112] };
export const muzzleOf = (type, side) => { const [x, y] = BARREL[type]; return [((side === 'own' ? 1 : -1) * (x - 128) * PIECE) / 256, (0.96 - y / 256) * PIECE]; };

// Where a lost piece comes to lie: the nearest place clear of every stack, on its own side of the fight and toward the
// player if it can be. from: where it stood, box: the ground its stack covers, down: those lying about already.
export const DOWN = 1.05; // the ground a fallen piece takes up, each way
export function landing(from, box, side, boxes, down = []) {
  const over = (x, z, b) => Math.max(0, Math.min(x + DOWN / 2, b.x1) - Math.max(x - DOWN / 2, b.x0)) * Math.max(0, Math.min(z + DOWN / 2, b.z1) - Math.max(z - DOWN / 2, b.z0));
  const lying = down.map((d) => ({ x0: d.x - DOWN / 2, x1: d.x + DOWN / 2, z0: d.z - DOWN / 2, z1: d.z + DOWN / 2 })), all = boxes.includes(box) || !box ? boxes : boxes.concat(box);
  let best = null, least = Infinity;
  for (let i = -16; i <= 16; i++) for (let j = -12; j <= 12; j++) {
    const x = from.x + i * 0.2, z = from.z + j * 0.2;
    if (Math.abs(x) > MAP_W / 2 - DOWN / 2 || z < MAP_CZ - MAP_H / 2 + DOWN / 2 || z > MAP_CZ + MAP_H / 2 - DOWN / 2 + 0.2) continue;
    let c = Math.hypot(i, j) * 0.2 + (j < 0 ? 0.5 : 0) + (i * (side === 'own' ? 1 : -1) > 0 ? 0.3 : 0);
    for (const b of all) c += 30 * over(x, z, b);
    for (const b of lying) c += 6 * over(x, z, b);
    if (c < least) { least = c; best = { x, z }; }
  }
  return best || { x: from.x, z: from.z };
}
// Smoke rises behind a stack, along the heads of its pieces, so that it never lies over them.
export const smokeAt = (box, rand = Math.random) => [box.x0 + rand() * (box.x1 - box.x0), box.z0 - rand() * 0.45];

// ---- the battery: a flat, so it turns about to face left or right, and its barrel is raised on a pin to point at the target.
// gun: { w, h, pin, muzzle }, the size of its picture, the pin, and the end of the barrel as painted, in dots.
const LOW = -0.35, HIGH = 0.6; // how far the barrel can be moved from the way it is painted
// The way to lay it on a target dx to the right and dz toward the player: { face: 1 right, -1 left; pitch: up from the painted way }.
export function aimGun(dx, dz, gun, face = 1) {
  const rest = Math.atan2(gun.pin[1] - gun.muzzle[1], gun.muzzle[0] - gun.pin[0]);
  return { face: Math.abs(dx) < 0.3 ? face : Math.sign(dx), pitch: Math.min(HIGH, Math.max(LOW, Math.atan2(-dz, Math.abs(dx)) - rest)) };
}
// where the end of the barrel is when it is laid so, as [right, up] on the leaning flat, size tall
export function muzzleAt(gun, { face, pitch }, size) {
  const x = gun.muzzle[0] - gun.pin[0], y = gun.pin[1] - gun.muzzle[1], c = Math.cos(pitch), s = Math.sin(pitch), at = (px, py) => [((px - gun.w / 2) / gun.h) * size * face, (0.96 - py / gun.h) * size];
  return at(gun.pin[0] + x * c - y * s, gun.pin[1] - (x * s + y * c));
}
