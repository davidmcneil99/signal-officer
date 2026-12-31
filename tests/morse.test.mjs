import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MORSE, encode, Keyer, Signaller } from '../src/morse.js';

const types = (evs) => evs.map((e) => e.type);
const tap = (s, str, t = 0) => {
  const out = [];
  for (const ch of str) out.push(...s.symbol(ch, (t += 100)));
  return out;
};

test('morse table has all 26 letters with unique codes', () => {
  const codes = Object.values(MORSE);
  assert.equal(Object.keys(MORSE).length, 26);
  assert.equal(new Set(codes).size, 26);
  assert.equal(MORSE.S, '...');
  assert.equal(MORSE.O, '---');
  assert.equal(MORSE.F, '..-.');
});

test('encode turns a word into one code per letter', () => {
  assert.deepEqual(encode('SOS'), ['...', '---', '...']);
  assert.deepEqual(encode('fire'), ['..-.', '..', '.-.', '.']);
});

test('keyer: short press is a dit, long press is a dah', () => {
  const k = new Keyer({ ditMax: 190 });
  k.down(1000);
  assert.equal(k.up(1100), '.');
  k.down(2000);
  assert.equal(k.up(2400), '-');
});

test('keyer: repeated down events (key repeat) do not restart the press', () => {
  const k = new Keyer({ ditMax: 190 });
  k.down(1000);
  k.down(1150);
  k.down(1300);
  assert.equal(k.up(1350), '-');
});

test('keyer: up without a down gives nothing', () => {
  const k = new Keyer();
  assert.equal(k.up(500), null);
});

test('keyer: reports how long the key has been held', () => {
  const k = new Keyer();
  assert.equal(k.held(500), 0);
  k.down(1000);
  assert.equal(k.held(1250), 250);
  assert.equal(k.isDown, true);
});

test('unambiguous first letter locks and commits at once', () => {
  const s = new Signaller();
  s.setTargets([{ id: 1, word: 'TANK', dist: 5 }, { id: 2, word: 'SUB', dist: 3 }]);
  // T = "-" ; no other first letter starts with "-"
  const evs = s.symbol('-', 100);
  assert.deepEqual(types(evs), ['symbol', 'lock', 'letter']);
  assert.equal(s.lockedId, 1);
  assert.equal(s.progress, 1);
  assert.equal(s.buffer, '');
});

test('ambiguous first letter waits for the letter gap, then commits', () => {
  const s = new Signaller({ letterGap: 600 });
  s.setTargets([{ id: 1, word: 'ACE', dist: 5 }, { id: 2, word: 'RAM', dist: 3 }]);
  // A = ".-" is a prefix of R = ".-."
  const evs = tap(s, '.-');
  assert.deepEqual(types(evs), ['symbol', 'symbol']);
  assert.equal(s.lockedId, null);
  assert.deepEqual(s.tick(500), []);
  const later = s.tick(900);
  assert.deepEqual(types(later), ['lock', 'letter']);
  assert.equal(s.lockedId, 1);
});

test('shared first letter locks the nearest enemy', () => {
  const s = new Signaller();
  s.setTargets([{ id: 1, word: 'TANK', dist: 9 }, { id: 2, word: 'TORP', dist: 2 }]);
  s.symbol('-', 100);
  assert.equal(s.lockedId, 2);
});

test('a first letter nobody has is an error and clears the buffer', () => {
  const s = new Signaller();
  s.setTargets([{ id: 1, word: 'TANK', dist: 9 }]);
  const evs = s.symbol('.', 100);
  assert.deepEqual(types(evs), ['symbol', 'error']);
  assert.equal(s.buffer, '');
  assert.equal(s.lockedId, null);
});

test('gap with a partial first letter that matches nobody exactly is an error', () => {
  const s = new Signaller({ letterGap: 600 });
  s.setTargets([{ id: 1, word: 'SUB', dist: 9 }]);
  tap(s, '..');
  const evs = s.tick(5000);
  assert.deepEqual(types(evs), ['error']);
  assert.equal(s.buffer, '');
});

test('once locked, each finished letter is reported with its English letter', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  const evs = tap(s, '--.' + '..-');
  const letters = evs.filter((e) => e.type === 'letter');
  assert.deepEqual(letters.map((e) => e.letter), ['G', 'U']);
  assert.deepEqual(letters.map((e) => e.index), [0, 1]);
  assert.equal(s.progress, 2);
});

test('finishing the last letter completes the command and unlocks', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  const evs = tap(s, '--.' + '..-' + '-.');
  const done = evs.filter((e) => e.type === 'complete');
  assert.equal(done.length, 1);
  assert.equal(done[0].id, 7);
  assert.equal(done[0].word, 'GUN');
  assert.equal(s.lockedId, null);
  assert.equal(s.progress, 0);
});

test('a one-letter command locks, reveals and completes in one go', () => {
  const s = new Signaller();
  s.setTargets([{ id: 3, word: 'K', dist: 1 }]);
  const evs = tap(s, '-.-');
  assert.deepEqual(types(evs).slice(-3), ['lock', 'letter', 'complete']);
});

test('a wrong symbol while locked is an error, keeps the lock and the progress', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  tap(s, '--.'); // G
  const evs = tap(s, '.-'); // U is "..-", so ".-" is wrong at the 2nd symbol
  assert.equal(evs.at(-1).type, 'error');
  assert.equal(s.lockedId, 7);
  assert.equal(s.progress, 1);
  assert.equal(s.buffer, '');
});

test('while locked, a pause in the middle of a letter does not time out', () => {
  const s = new Signaller({ letterGap: 600 });
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  tap(s, '--.'); // G, locked
  s.symbol('.', 1000);
  assert.deepEqual(s.tick(9000), []);
  assert.equal(s.buffer, '.');
});

test('completed targets are not offered again until targets are refreshed', () => {
  const s = new Signaller();
  s.setTargets([{ id: 3, word: 'T', dist: 1 }]);
  tap(s, '-');
  const evs = s.symbol('-', 2000);
  assert.equal(evs.at(-1).type, 'error');
});

test('if the locked enemy disappears the lock is dropped', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  tap(s, '--.');
  const evs = s.setTargets([]);
  assert.deepEqual(types(evs), ['lost']);
  assert.equal(s.lockedId, null);
  assert.equal(s.buffer, '');
});

test('cancel drops the lock and the buffer', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 1 }]);
  tap(s, '--.' + '.');
  s.cancel();
  assert.equal(s.lockedId, null);
  assert.equal(s.buffer, '');
  assert.equal(s.progress, 0);
});

test('the lock survives a refresh of the target list', () => {
  const s = new Signaller();
  s.setTargets([{ id: 7, word: 'GUN', dist: 4 }]);
  tap(s, '--.');
  s.setTargets([{ id: 7, word: 'GUN', dist: 3 }, { id: 8, word: 'GAS', dist: 1 }]);
  assert.equal(s.lockedId, 7);
  assert.equal(s.progress, 1);
});

test('preview: while a first letter is being keyed, says which tags still match and which one would be taken', () => {
  const s = new Signaller();
  s.setTargets([{ id: 1, word: 'TANK', dist: 9 }, { id: 2, word: 'TORP', dist: 2 }, { id: 3, word: 'MINE', dist: 1 }, { id: 4, word: 'ACE', dist: 0.5 }]);
  assert.deepEqual(s.preview(), { match: [], pick: null }, 'nothing keyed yet');
  s.symbol('-', 0);
  // T is "-", M is "--": all three still match; if the operator stops now, the nearest T is taken
  assert.deepEqual(s.preview().match.sort(), [1, 2, 3]);
  assert.equal(s.preview().pick, 2);
  s.symbol('-', 100);
  assert.deepEqual(s.preview(), { match: [], pick: null }, 'M locked at once: nothing left to preview');
  assert.equal(s.lockedId, 3);
});
