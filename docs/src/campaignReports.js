// Everything the campaign says in words: the field reports (given an event from the engine, a headline and a line under
// it), the briefing, the order line, why an order was refused, the foot of the form, and the nightfall rule. Words only,
// so that tests/campaignBoard.test.mjs can hold them against the rules.
import { NODES, GATES, TYPES, UNIT, unitsAt, foesAt, unitCap, blockaded } from './campaign.js';

// The most letters in a headline (t) and in the line under it (s). On a phone they share a small slip in the margin below
// the map, with the end of the paper tape to its left.
export const FITS = { t: 46, s: 50 };

const TOWN = Object.fromEntries(NODES.map((n) => [n.id, n.name]));
export const ARM = { INF: 'INFANTRY', TNK: 'TANKS', AA: 'A.A. GUNS', BMB: 'BOMBERS', BOAT: 'BOATS', GUN: 'BARRAGE' };
// the remedy for each arm, for the line under a loss
const REMEDY = { INF: 'TANKS BEAT INFANTRY', TNK: 'BOMBERS BEAT TANKS', AA: 'INFANTRY BEAT A.A. GUNS', BMB: 'A.A. GUNS BEAT BOMBERS', BOAT: 'BOMBERS BEAT BOATS' };

// taught: lessons already given this campaign. A report that carries one says so (`lesson`); it counts as given only
// once the report has been shown (see Dispatches).
// batch: everything that happened in the same tick, so that a town changing hands is reported once, not twice.
// brief: the briefing is up, in the place of the order line, so an attack on any town has to be reported here.
export function reportFor(ev, c, given = {}) {
  const r = write(ev, c, given);
  return r && { ...r, t: short(r.t, FITS.t), ...(r.s === undefined ? {} : { s: short(r.s, FITS.s) }) };
}
// a line too long for the slip loses an article first, then the GUNS of A.A. GUNS
const short = (s, most) => [(q) => q.replaceAll('BROKE THE ', 'BROKE '), (q) => q.replaceAll('A.A. GUNS', 'A.A.')].reduce((q, cut) => (q.length > most ? cut(q) : q), s);
function write(ev, c, { taught = new Set(), batch = [], brief = false }) {
  const at = ev.node ? ` AT ${TOWN[ev.node]}` : '', has = (type) => !!ev.node && unitsAt(c, ev.node).some((u) => u.type === type);
  const lesson = (key, words) => (taught.has(key) ? {} : { s: words, lesson: key });
  // were there A.A. guns at a town just bombed? Those standing now, and those the bombs have just destroyed
  const hadGuns = (node, kills = []) => kills.includes('AA') || unitsAt(c, node).some((u) => u.type === 'AA');
  const guns = 'THE BARRAGE CANNOT HIT AIRCRAFT';
  // a report made only to teach a rule: once told, it is not made again
  const once = (key, t, words) => (taught.has(key) ? null : { t, ...lesson(key, words) });
  if (ev.type === 'hold-start') return { t: 'ALL FOUR GATEWAYS HELD', s: `THE ENEMY IS COMING FOR THEM · HOLD ${Math.round(c.cfg.winHold)} SECONDS`, secs: 5, big: true, top: true };
  if (ev.type === 'hold-broken') {
    const gone = Object.keys(GATES).filter((g) => c.nodes[g].owner !== 'own' || !unitsAt(c, g).some((u) => u.type === 'INF')).map((g) => TOWN[g]), t = `THE LINE IS BROKEN AT ${gone.join(', ')}`;
    return { t: gone.length && t.length <= FITS.t ? t : 'THE LINE IS BROKEN', s: `THE ${Math.round(c.cfg.winHold)} SECONDS START AGAIN · INFANTRY IN ALL FOUR`, big: true, top: true };
  }
  if (ev.type === 'fight-start') {
    if (!ev.node) return null;
    const ours = c.nodes[ev.node].owner === 'own', us = foesAt(c, ev.node);
    if (ours && ev.id !== undefined && us.length && (ev.node === 'HQ' || brief)) return { t: `${TOWN[ev.node]} UNDER ATTACK`, s: `BY ${arms(us)}`, secs: 4, ...(ev.node === 'HQ' ? { big: true, top: true } : {}) };
    if (!unitsAt(c, ev.node, ours ? 'own' : 'foe').some((u) => u.type === 'INF')) return null;
    return once('dig', `${ours ? 'OUR' : 'THE'} INFANTRY${at} ARE DUG IN`, 'HOLDING A TOWN THEY TAKE ABOUT HALF THE DAMAGE');
  }
  if (ev.type === 'reinforced') return once('refill', `THE GARRISON${at} IS FILLING UP`, `LEFT ALONE IT IS FULL AGAIN IN ${c.cfg.garrisonRegen} SECONDS`);
  if (ev.type === 'move' && ev.auto) return once('guard', `OUR BOMBERS AT ${TOWN[ev.from]} FLY UNASKED`, 'THEY BOMB WHAT COMES NEAR, BUT NOT PAST A.A. GUNS');
  if (ev.type === 'spawn') {
    // the last stand: its four columns come in the tick it is announced, and the announcement speaks for them
    if (ev.relief && batch.some((q) => q.type === 'hold-start')) return null;
    if (ev.relief) return { t: `COUNTER-ATTACK ON ${TOWN[ev.gate]}`, s: 'ENEMY COLUMN COMING IN', secs: 5, big: true };
    if (ev.kind === 'column') return { t: `ENEMY COLUMN ENTERING AT ${TOWN[ev.gate]}` };
    if (ev.kind === 'boats') return { t: `ENEMY BOATS MAKING FOR ${TOWN[ev.node]}` };
    // a gun has time to shoot down one bomber on its way in
    const n = (ev.units || [0]).length, ours = unitsAt(c, ev.node).filter((u) => u.type === 'AA').length;
    return { t: `${n} BOMBER${n === 1 ? '' : 'S'} MAKING FOR ${TOWN[ev.node]}`, s: ours >= n ? 'OUR A.A. GUNS WILL MEET THEM' : ours ? `ONLY ${ours} A.A. GUN${ours === 1 ? '' : 'S'} THERE · EACH STOPS ABOUT ONE` : 'NO A.A. GUNS THERE', ...(ours ? {} : lesson('air', guns)) };
  }
  if (ev.type === 'landed') return { t: `ENEMY TROOPS ASHORE${at}` };
  if (ev.type === 'garrison-broken') {
    if (batch.some((q) => q.type === 'capture' && q.node === ev.node)) return null;
    return { t: ev.by && ev.on ? (ev.by === 'GUN' ? `THE BARRAGE BROKE THE ${ARM[ev.on]}${at}` : `OUR ${ARM[ev.by]} BROKE THE ${ARM[ev.on]}${at}`) : `GARRISON BROKEN${at}`, s: has('INF') ? '' : 'NOW SEND INFANTRY TO TAKE IT' };
  }
  if (ev.type === 'stack-lost') {
    if (batch.some((q) => q.type === 'town-lost' && q.node === ev.node)) return null;
    if (!ev.by) return { t: `WE LOST A STACK${at}` };
    if (ev.kind === 'flight') return { t: `${ARM[ev.by]} SHOT DOWN OUR BOMBERS`, s: ev.by === 'AA' ? REMEDY.AA : '' };
    return { t: `${ARM[ev.by]} BROKE OUR ${ARM[ev.on] || 'STACK'}${at || ' ON THE WAY'}`, s: REMEDY[ev.by] };
  }
  if (ev.type === 'unit-lost') { // one of a flight of ours, the rest flying on. down: how many it has lost to this arm by now
    if (ev.side !== 'own' || ev.flight === undefined || !ev.by) return null;
    if (batch.some((q) => (q.type === 'stack-lost' && q.kind === 'flight' && q.id === ev.flight) || (q.type === 'unit-lost' && q.flight === ev.flight && q.by === ev.by && q.down > ev.down))) return null;
    return { t: `${ARM[ev.by]} SHOT DOWN ${ev.down} OF OUR BOMBERS`, s: ev.by === 'AA' ? REMEDY.AA : '' };
  }
  if (ev.type === 'enemy-destroyed') {
    if (!ev.by) return null;
    if (ev.kind === 'raid') return { t: `OUR ${ARM[ev.by]} SHOT DOWN THE BOMBERS` };
    const hurt = ev.node && c.nodes[ev.node].owner === 'own' && unitsAt(c, ev.node).some((u) => u.hp < UNIT[u.type].hp - 1e-6);
    return { t: ev.by === 'GUN' ? `THE BARRAGE BROKE A COLUMN${at}` : `OUR ${ARM[ev.by]} BROKE THE ${ARM[ev.on] || 'COLUMN'}${at || ' ON THE WAY'}`, ...(hurt ? lesson('heal', 'HURT UNITS HEAL IN OUR TOWNS BETWEEN FIGHTS') : {}) };
  }
  if (ev.type === 'raid-bomb') {
    if (ev.gone || batch.some((q) => q.type === 'hq-hit' && q.kind === 'raid' && q.id === ev.id)) return null;
    return { t: hadGuns(ev.node, ev.kills) ? `BOMBERS GOT PAST THE GUNS${at}` : `NO A.A.${at}: BOMBERS GOT THROUGH`, s: ev.on ? `THEY HIT OUR ${ARM[ev.on]}` : '' };
  }
  if (ev.type === 'strike') {
    if (ev.gone) return { t: 'OUR BOMBERS FOUND NOTHING LEFT TO HIT' };
    return { t: `OUR BOMBERS HIT THE ${ARM[ev.on] || 'ENEMY'}${at}`, ...(ev.auto && !taught.has('keyed') ? lesson('keyed', `STRIKES YOU KEY YOURSELF HIT ${c.cfg.keyed} TIMES AS HARD`) : ev.on === 'AA' ? lesson('flak', 'THESE GUNS FIRE AS LONG AS WE ARE IN RANGE') : lesson('answer', 'THOSE WE BOMB FIRE BACK ONCE · A.A. ALL THE WHILE')) };
  }
  if (ev.type === 'aa-fire') { // only the first time each lesson applies
    if (ev.side !== 'own') return null;
    return taught.has('aa') ? null : { t: 'OUR A.A. GUNS OPEN FIRE', ...lesson('aa', 'WHILE AT IT THEY ARE OUT OF THE GROUND FIGHT') };
  }
  if (ev.type === 'capture') {
    const b = ev.beat || {}, how = b.by && b.by !== 'GUN' && b.on ? `${ARM[b.by]} BROKE THE ${ARM[b.on]}` : '';
    return { t: `${TOWN[ev.node]} TAKEN`, s: [how, ev.gate ? 'KEEP INFANTRY IN IT' : ''].filter(Boolean).join(' · ') || 'LEAVE SOMEONE IN IT', secs: 4, big: true };
  }
  if (ev.type === 'town-lost') return { t: `${TOWN[ev.node]} LOST`, s: ev.empty ? 'IT STOOD EMPTY · ENEMY INFANTRY WALKED IN' : ev.by && ev.on ? `${ARM[ev.by]} BROKE ${ARM[ev.on]}${REMEDY[ev.by] ? ' · ' + REMEDY[ev.by] : ''}` : 'THE ENEMY HOLDS IT', secs: 5, big: true };
  if (ev.type === 'hq-hit') {
    const secs = 5, big = true, bomb = batch.find((q) => q.type === 'raid-bomb' && q.id === ev.id);
    if (ev.kind === 'raid') { // each bomber that gets through costs one strength
      const who = `${ev.n} BOMBER${ev.n === 1 ? '' : 'S'}`;
      return { t: 'PORT HALDEN BOMBED', s: (hadGuns('HQ', bomb && bomb.kills) ? `${who} GOT PAST THE GUNS` : `NO A.A.: ${who} GOT THROUGH`) + ` · ${ev.n} STRENGTH LOST`, secs, big };
    }
    return ev.kind === 'boats' ? { t: 'PORT HALDEN SHELLED', s: `${ev.lost} STRENGTH LOST · BOATS SAIL FROM XANDER ISLE`, secs, big } : { t: 'PORT HALDEN IS HIT', s: `NO ONE STOPPED THE COLUMN · ${ev.lost} STRENGTH LOST`, secs, big };
  }
  if (ev.type === 'barrage-miss') return { t: 'THE BARRAGE FELL ON EMPTY GROUND' };
  return null;
}

// ---- the order line while a town of ours is being fought over: which, and by what. Port Halden and the gateways matter most:
// other towns are named only when none of those is attacked. Several at once are all named, and there is no room for by what.
// During the last stand the seconds left to hold stay in front of it. Empty when none is.
const arms = (us) => TYPES.filter((t) => us.some((u) => u.type === t)).map((t) => ARM[t]).join(', ');
export const holdLeft = (c) => Math.max(0, Math.ceil(c.cfg.winHold - c.holdFor));
export function attackLine(c) {
  const all = NODES.filter((q) => c.nodes[q.id].owner === 'own' && foesAt(c, q.id).length), main = all.filter((q) => q.hq || GATES[q.id]), us = main.length ? main : all;
  if (!us.length) return '';
  return `${c.holdFor > 0 ? `HOLD ${holdLeft(c)} SECONDS · ` : ''}${us.map((q) => q.name).join(', ')} UNDER ATTACK${us.length > 1 ? '' : ` BY ${arms(foesAt(c, us[0].id))}`}`;
}

// ---- the briefing: a guided first capture. Kept to six short steps: the finer rules are told where the player meets them,
// on the form, the order line and in the reports.
// done: the player has done it, whether told to yet or not. secs: a step to be read moves on by itself.
const sent = (b, c) => b.sent || c.stats.captures > 0;
export const BRIEF = [
  { t: 'REQUEST TROOPS', x: 'Press FORM. Key the tanks line twice, then the infantry line once.', done: (b, c) => c.stats.requested >= 3 || sent(b, c) },
  { t: 'KNOW YOUR ARMS', x: 'Tanks beat infantry, infantry beat A.A., A.A. beats bombers, bombers beat tanks. The form shows it in pictures.', secs: 12 },
  { t: 'SEND THEM', x: 'Press ROADS. Key the tag on Port Halden, then the tag on a town joined to it.', done: sent },
  { t: 'TAKE THE TOWN', x: 'Only infantry can take a town. Then leave someone in it: an empty town falls to any column with infantry.', done: (b, c) => c.stats.captures > 0 },
  { t: 'CALL THE BARRAGE', x: 'Take a town and the enemy wakes: columns will come. Press MAP and key an enemy letter to shell that stack.', secs: 20, done: (b, c) => c.stats.shots > 0 },
  { t: 'WIN THE MAP', x: 'Hold all four gateways together, infantry in each, for 60 seconds. At nightfall you must hold all four, five towns with Port Halden, or the day is lost.', secs: 16 },
];
// Is the step the briefing is at over? b: { step, left: seconds left to read it, sent: troops have been sent somewhere }
export const briefDone = (b, c) => { const st = BRIEF[b.step]; return !!((st.done && st.done(b, c)) || (st.secs && b.left <= 0)); };
// the rule that settled a campaign ended by nightfall, for the end card
export const nightLine = (result) => `${result === 'win' ? 'You held' : 'At nightfall you needed'} all four gateways, infantry in each, and five towns with Port Halden${result === 'win' ? ', at nightfall' : ''}`;
// what took Port Halden's strength, for the end card of a campaign lost that way
export function fallLine(c) {
  if (c.result !== 'lose' || c.reason !== 'hq') return '';
  const by = Object.entries(c.stats.portLost).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return 'Port Halden fell: ' + by.map(([kind, n], i) => `${n}${i ? '' : ' strength lost'} to ${{ raid: 'bombers', column: 'columns', boats: 'boats' }[kind]}`).join(', ');
}

// ---- the order line, with a stack selected on the road map. n: { what, n, bombs, chase, open, rearm, cycle }
// n.n: how many will go, [least, most] (it can depend on the town), or null when nothing is open to them.
export function selLine(n) {
  const taking = `TAKING ${n.what}` + (n.n ? ` (${n.n[0] === n.n[1] ? n.n[0] : n.n.join('-')})` : '');
  // with bombers in the selection, which moving stacks carry a tag matters more than how to change the choice
  if (n.chase && !(n.rearm > 0)) return `${taking} · RED TAGS BOMB · ON THE MOVE: THE 3 NEAREST PORT HALDEN`;
  return taking + (n.open ? ' · KEY A TOWN' : '') + (n.rearm > 0 ? ` · BOMBERS REARMING ${n.rearm}` : n.bombs ? ' · RED TAGS BOMB' : '') + (n.cycle ? ' · SAME TOWN AGAIN TO CHANGE' : '');
}

// ---- why an order was refused
export const refusedMove = (why) => ({ full: 'SIX THERE OR ON THEIR WAY · BOMBERS DO NOT COUNT', 'no-units': 'NO UNITS THERE NOW', range: 'OUT OF BOMBER RANGE', rearming: 'THE BOMBERS ARE REARMING' })[why] || 'NO ROAD OPEN';
export const refusedRequest = (why) => ({ supply: 'NOT ENOUGH SUPPLY', limit: 'ARMY AT ITS LIMIT · TAKE TOWNS OR THE ISLAND' })[why] || 'HQ HAS SIX, BOMBERS NOT COUNTED · SEND SOME OUT';

// ---- what each arm is for, in two or three words, for its line on the order form
export const ARM_NOTE = { INF: 'takes towns', TNK: 'fast', AA: 'fires on aircraft', BMB: 'guard, strike', BOAT: 'carry three' };
// ---- the foot of the order form. army: units in the field and on their way
export const formFoot = (c, army) => ({
  foot: ['Six units to a town, not counting bombers.  An empty town falls to infantry.', 'Those you bomb fire back once; A.A. guns fire all the while.'],
  warn: `Army ${army} of ${unitCap(c)}, ${c.cfg.unitPerTown} more a town.` + (blockaded(c) ? `  BLOCKADED: less supply, army limit cut by ${c.cfg.blockadeUnits}.` : ''), alarm: blockaded(c),
});

// The slip a phone shows reports on. It comes down by the clock of the game, the one the reports and the last stand's count
// run by, not by that of the room. A clock put back to nought (a new game) takes it down too.
export class Slip {
  constructor() { this.at = null; }
  up(now, secs) { this.at = now; this.until = now + Math.max(2.6, secs); }
  down() { this.at = null; }
  due(now) { return this.at !== null && (now >= this.until || now < this.at); }
}

// Reports waiting to be shown, one at a time. gap: seconds each has to itself. keep: how many may wait; past that the
// oldest small one goes. Small news goes stale after a while; news marked big (a town won or lost, the port hit) waits.
// News marked top (the last stand, an attack on the port) goes to the head of the queue, and other news never pushes it out.
export class Dispatches {
  constructor({ gap = 2.6, keep = 4, stale = 10 } = {}) {
    Object.assign(this, { gap, keep, stale, waiting: [], free: -Infinity, told: new Set(), up: null });
    // for reportFor: a lesson is known once shown, and is not written again while it waits its turn
    this.known = { has: (key) => this.told.has(key) || this.waiting.some((r) => r.lesson === key) };
  }
  push(r, now) {
    if (this.waiting.some((q) => q.t === r.t)) return;
    const tops = this.waiting.filter((q) => q.top).length;
    this.waiting.splice(r.top ? tops : this.waiting.length, 0, { ...r, at: now });
    if (this.waiting.length > this.keep) { const i = this.waiting.findIndex((q) => !q.big), j = this.waiting.findIndex((q) => !q.top); this.waiting.splice(Math.max(0, i >= 0 ? i : j), 1); }
  }
  next(now) {
    if (now < this.free) return null;
    this.up = null;
    this.waiting = this.waiting.filter((r) => r.big || now - r.at <= this.stale);
    const r = this.waiting.shift();
    if (!r) return null;
    this.free = now + this.gap; this.up = r;
    if (r.lesson) this.told.add(r.lesson);
    return r;
  }
  // Something else is going up in the same place at once (an order refused, the sound turned off). A report that has not
  // had its time comes back after it, and what it teaches is not told until then.
  interrupt(now) {
    if (this.up && now < this.free) { this.waiting.unshift(this.up); if (this.up.lesson) this.told.delete(this.up.lesson); }
    this.up = null; this.free = now + this.gap;
  }
}
