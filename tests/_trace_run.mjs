// Balance harness: scripted players of different skill play many seeded campaigns, fast, with no graphics.
//   node tests/balance.mjs [games] [json-cfg-overrides]
import { MORSE } from '../src/morse.js';
import { NODES, GATES, UNIT, reachable, createCampaign, step, request, orderMove, gunFire, applyHit, unitsAt, enemyUV, heldTowns } from '../src/campaign.js';

const syms = (w) => [...w].reduce((a, ch) => a + MORSE[ch].length, 0);
const FIRE_SYMS = 7; // a typical short enemy order in the campaign (2-3 letters)
const NODE = Object.fromEntries(NODES.map((n) => [n.id, n]));
const d2 = (a, b) => Math.hypot((a[0] - b[0]) * 20, (a[1] - b[1]) * 11.4);

// A bot decides what to key next. Returns { cost: symbols, run: () => void } or null (wait).
function fireChoice(c, floor = 1) {
  const threats = [];
  for (const e of c.enemies) {
    if (c.reload[e.branch] > 0) continue;
    const p = enemyUV(e);
    let urgency;
    if (e.kind === 'ship') urgency = 10 - (e.line.len - e.s) * 0.5;
    else if (e.kind === 'raid') { const aa = unitsAt(c, e.target).some((u) => u.type === 'AA'); urgency = aa ? -5 : 8 - (e.line.len - e.s) * 0.5; }
    else { const own = NODES.filter((n) => c.nodes[n.id].owner === 'own'); urgency = 7 + e.str * 0.4 - Math.min(...own.map((n) => d2(p, n.uv))) * 0.8; }
    threats.push({ e, urgency });
  }
  threats.sort((a, b) => b.urgency - a.urgency);
  const t = threats[0];
  if (!t || t.urgency < floor) return null;
  return { cost: FIRE_SYMS, name: 'fire', run: () => { if (c.enemies.includes(t.e) && gunFire(c, t.e.branch).ok) applyHit(c, t.e.id); } };
}
function requestChoice(c, plan) {
  if (unitsAt(c, 'HQ').length + c.pending.length >= c.cfg.stackMax) return null;
  const all = c.units.concat(c.pending.map((p) => ({ type: p.type })));
  const n = (t) => all.filter((u) => u.type === t).length;
  let want = n('AA') < plan.aa(c) ? 'AA' : n('TNK') <= n('INF') * plan.tankRatio ? 'TNK' : 'INF';
  if (c.supply < UNIT[want].cost) return null;
  return { cost: syms(want), name: 'req', run: () => request(c, want) };
}
function moveChoice(c, plan) {
  const atkOf = (us) => us.reduce((a, u) => a + UNIT[u.type].atk, 0);
  const idle = (id) => c.nodes[id].owner === 'own' && !c.enemies.some((e) => e.at === id);
  const onWay = (id, type) => c.groups.filter((g) => g.dest === id).reduce((a, g) => a + c.units.filter((u) => u.group === g.id && u.type === type).length, 0);
  const order = (from, to, type) => ({ cost: syms(from) + (type ? syms(type) : 0) + syms(to), name: 'move', run: () => orderMove(c, from, to, type) });
  // 1. garrison: every gateway we hold wants infantry; send it from HQ straight there
  if (plan.hold && idle('HQ')) {
    const inf = unitsAt(c, 'HQ').filter((u) => u.type === 'INF');
    if (inf.length) {
      const want = Object.keys(GATES).filter((g) => c.nodes[g].owner === 'own' && unitsAt(c, g).filter((u) => u.type === 'INF').length + onWay(g, 'INF') < plan.hold && reachable(c, 'HQ').includes(g));
      if (want.length) return order('HQ', want[0], 'INF');
    }
  }
  // 2. strike: any body of tanks (or, for the rusher, everything) goes for the best town it can take
  let best = null;
  for (const n of NODES) {
    if (c.nodes[n.id].owner !== 'own' || c.enemies.some((e) => e.at === n.id)) continue;
    const here = unitsAt(c, n.id);
    const go = plan.hold ? here.filter((u) => u.type === 'TNK') : here.filter((u) => u.type !== 'AA');
    if (go.length < plan.minStrike) continue;
    const atk = atkOf(go);
    const targets = reachable(c, n.id).filter((id) => c.nodes[id].owner === 'enemy' && atk >= c.nodes[id].garrison * plan.odds + 1.5)
      .sort((a, b) => (GATES[b] ? 1 : 0) - (GATES[a] ? 1 : 0) || c.nodes[a].garrison - c.nodes[b].garrison);
    if (!targets.length) continue;
    const type = go.length === here.length ? null : 'TNK';
    if (!best || atk > best.atk) best = { atk, ...order(n.id, targets[0], type) };
  }
  if (best) return best;
  // 3. gather: lone tanks out in the field join the biggest body of tanks
  if (plan.hold) {
    const bodies = NODES.map((n) => ({ id: n.id, n: unitsAt(c, n.id).filter((u) => u.type === 'TNK').length })).filter((x) => x.n > 0 && idle(x.id)).sort((a, b) => b.n - a.n);
    if (bodies.length > 1) { const small = bodies[bodies.length - 1]; if (reachable(c, small.id).includes(bodies[0].id) && unitsAt(c, bodies[0].id).length + small.n <= c.cfg.stackMax) return order(small.id, bodies[0].id, 'TNK'); }
  }
  return null;
}
const PLANS = {
  // holds each gateway with infantry, strikes with tanks, keeps AA at HQ
  campaigner: { aa: (c) => (c.t > 80 ? 1 : 0), tankRatio: 1.2, odds: 1.1, hold: 2, minStrike: 2 },
  // everything forward, nothing left behind, no AA
  rusher: { aa: () => 0, tankRatio: 9, odds: 0.9, hold: 0, minStrike: 2 },
};
const BOTS = {
  'fast campaigner (0.35 s/mark)': { sps: 0.35, think: 0.6, plan: 'campaigner', acts: ['fire!', 'move', 'req', 'fire'] },
  'steady campaigner (0.6 s/mark)': { sps: 0.6, think: 1.0, plan: 'campaigner', acts: ['fire!', 'move', 'req', 'fire'] },
  'novice campaigner (1.0 s/mark)': { sps: 1.0, think: 1.6, plan: 'campaigner', acts: ['fire!', 'move', 'req', 'fire'] },
  'tank rusher, no AA (0.6)': { sps: 0.6, think: 1.0, plan: 'rusher', acts: ['move', 'req', 'fire'] },
  'turtle: never leaves HQ (0.6)': { sps: 0.6, think: 1.0, plan: 'campaigner', acts: ['fire!', 'req', 'fire'] },
  'guns only: no troops (0.6)': { sps: 0.6, think: 1.0, plan: 'campaigner', acts: ['fire'] },
  'does nothing': { sps: 1, think: 1, plan: 'campaigner', acts: [] },
};

const log=[]; export function play(bot, seed, cfg, limit = 1500) {
  const c = createCampaign({ seed, cfg });
  const plan = PLANS[bot.plan];
  let busy = 0, pending = null;
  const choose = { 'fire!': () => fireChoice(c, 5.5), fire: () => fireChoice(c), move: () => moveChoice(c, plan), req: () => requestChoice(c, plan) };
  const used = { fire: 0, move: 0, req: 0 }; let idle = 0;
  while (!c.result && c.t < limit) {
    for (const ev of step(c, 0.25)) if (['capture','lost-node','hq-hit','hold-start','hold-broken','win','lose'].includes(ev.type)) log.push(Math.round(c.t)+' '+ev.type.replace('capture','+').replace('lost-node','-')+(ev.node?ev.node:'')+(ev.by?':'+ev.by:''));
    if (c.t < busy) continue;
    if (pending) { pending.run(); used[pending.name]++; pending = null; busy = c.t + bot.think; continue; }
    for (const a of bot.acts) { const ch = choose[a](); if (ch) { pending = ch; busy = c.t + ch.cost * bot.sps; break; } }
    if (!pending) idle += 0.25;
  }
  return { result: c.result || 'timeout', t: c.t, hq: c.hqHp, held: heldTowns(c), stats: c.stats, used, idle };
}

const cfg=JSON.parse(process.argv[2]); const r = play(BOTS['fast campaigner (0.35 s/mark)'], 7919*2, cfg); console.log(log.join(' | ')); console.log(JSON.stringify(r));