import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(new URL('./balance.mjs', import.meta.url), 'utf8')
  .replace("step(c, 0.25);", "for (const ev of step(c, 0.25)) if (['capture','lost-node','hq-hit','hold-start','hold-broken','win','lose'].includes(ev.type)) log.push(Math.round(c.t)+' '+ev.type.replace('capture','+').replace('lost-node','-')+(ev.node?ev.node:'')+(ev.by?':'+ev.by:''));")
  .replace("function play(bot, seed, cfg, limit = 1500) {", "const log=[]; export function play(bot, seed, cfg, limit = 1500) {")
  .replace(/const games = [\s\S]*$/, "const cfg=JSON.parse(process.argv[2]); const r = play(BOTS['fast campaigner (0.35 s/mark)'], 7919*2, cfg); console.log(log.join(' | ')); console.log(JSON.stringify(r));");
writeFileSync(new URL('./_trace_run.mjs', import.meta.url), src);
await import('./_trace_run.mjs');
