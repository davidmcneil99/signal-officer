// The database rules, read as text: no emulator needed. (web/test_board.mjs tries them out on one.)
// One rules file serves two games. This is that the other game's part is as that game has it, and that the limits
// on our scores are the ones the game itself keeps to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plausible, scoreCap } from '../src/board.js';

// (line endings are compared as LF and a final newline is ignored: git may convert both on the way in or out)
const read = (file) => readFileSync(new URL('../web/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
const BEGIN = '// ---- Signal Officer: begin', END = '// ---- Signal Officer: end';
const ours = read('firestore.rules'), theirs = read('giraffe.firestore.rules');
const begin = ours.findIndex((l) => l.includes(BEGIN)), end = ours.findIndex((l) => l.includes(END));

test('the rules file marks the Signal Officer region once', () => {
  assert.equal(ours.filter((l) => l.includes(BEGIN)).length, 1, 'begin');
  assert.equal(ours.filter((l) => l.includes(END)).length, 1, 'end');
  assert.ok(begin < end, 'begin comes first'); assert.equal(ours[end + 1], '', 'a blank line after it');
});
test("without that region it is the giraffe game's file, line for line", () => {
  const rest = [...ours.slice(0, begin), ...ours.slice(end + 2)];
  let at = 0; while (at < rest.length && at < theirs.length && rest[at] === theirs[at]) at++;
  const same = at === rest.length && at === theirs.length;
  assert.ok(same, `first difference at line ${at + 1} of giraffe.firestore.rules: ${JSON.stringify(rest[at])} against ${JSON.stringify(theirs[at])}`);
});

// the one number that `pattern` finds in our region
const region = ours.slice(begin, end).filter((l) => !l.trim().startsWith('//')).join('\n');
const limit = (pattern) => { const found = [...region.matchAll(pattern)]; assert.equal(found.length, 1, String(pattern)); return +found[0][1]; };

test('the most a game can score is the same sum in the rules and in the game', () => {
  const perKill = limit(/d\.kills \* (\d+)/g);
  assert.equal(perKill, 700); assert.equal(scoreCap(1, 1) - scoreCap(0, 1), perKill);
  assert.ok(region.includes(`d.score <= d.kills * ${perKill} + 50 * d.wave * (d.wave + 1) + 1000`), 'the whole sum');
  for (const [kills, wave] of [[0, 1], [31, 6], [500, 40]]) assert.equal(scoreCap(kills, wave), kills * perKill + 50 * wave * (wave + 1) + 1000);
});
test('the highest score, wave and kills are the same in the rules and in the game', () => {
  const score = limit(/d\.score <= (\d+)/g), wave = limit(/d\.wave <= (\d+)/g), kills = limit(/d\.kills <= (\d+)/g);
  assert.deepEqual([score, wave, kills], [5000000, 999, 99999]);
  const top = { score, wave, kills, streak: kills };
  assert.equal(plausible(top), true, 'all three at their highest');
  for (const over of [{ score: score + 1 }, { wave: wave + 1 }, { kills: kills + 1 }]) assert.equal(plausible({ ...top, ...over }), false, JSON.stringify(over));
});
