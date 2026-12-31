import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSign, LETTER_GAP, MAX } from '../src/callsign.js';
import { MORSE } from '../src/morse.js';
import { PROBE } from '../src/board.js';

// keys one letter's marks from time t, waits out the pause, and returns what the pause produced
function key(cs, code, t = 0) {
  [...code].forEach((sym, i) => cs.mark(sym, t + i * 300));
  return cs.tick(t + (code.length - 1) * 300 + LETTER_GAP);
}
const keyWord = (cs, word) => [...word].forEach((ch, i) => key(cs, MORSE[ch], i * 10000));

test('the pause is 1.2 seconds and the call sign ten characters', () => {
  assert.equal(LETTER_GAP, 1200);
  assert.equal(MAX, 10);
});

test('a new call sign is empty and in key mode, or starts from the one given, cleaned', () => {
  const cs = new CallSign();
  assert.deepEqual([cs.mode, cs.text, cs.code, cs.last], ['key', '', '', '']);
  assert.equal(new CallSign({ text: 'ab!' }).text, 'AB');
});

test('dot dash then a pause adds A', () => {
  const cs = new CallSign();
  assert.deepEqual(cs.mark('.', 0), []);
  assert.deepEqual(cs.mark('-', 300), []);
  assert.equal(cs.code, '.-');
  assert.deepEqual(cs.tick(1499), []);
  assert.deepEqual(cs.tick(1500), [{ type: 'letter', ch: 'A' }]);
  assert.equal(cs.text, 'A');
  assert.equal(cs.code, '');
  assert.equal(cs.last, 'A');
  assert.deepEqual(cs.tick(9000), []);
});

test('the pause does not run while the key is held', () => {
  const cs = new CallSign();
  cs.mark('.', 0);
  cs.down(1000);
  assert.deepEqual(cs.tick(5000), []);
  cs.mark('-', 5200);
  assert.deepEqual(cs.tick(6399), []);
  assert.deepEqual(cs.tick(6400), [{ type: 'letter', ch: 'A' }]);
});

test('a code that is no letter flashes and adds nothing', () => {
  const cs = new CallSign({ text: 'AB' });
  assert.deepEqual(key(cs, '..--'), [{ type: 'bad', code: '..--' }]);
  assert.equal(cs.text, 'AB');
  assert.equal(cs.code, '');
  assert.equal(cs.last, '');
});

test('a fifth mark is refused at once', () => {
  const cs = new CallSign();
  for (let i = 0; i < 4; i++) assert.deepEqual(cs.mark('.', i * 300), []);
  assert.deepEqual(cs.mark('.', 1200), [{ type: 'bad', code: '.....' }]);
  assert.equal(cs.code, '');
  assert.equal(cs.text, '');
  assert.deepEqual(cs.tick(9000), []);
});

test('ten letters at most', () => {
  const cs = new CallSign();
  keyWord(cs, 'EEEEEEEEEE');
  assert.equal(cs.text.length, 10);
  assert.deepEqual(key(cs, MORSE.T, 200000), [{ type: 'full' }]);
  assert.equal(cs.text, 'EEEEEEEEEE');
  assert.equal(cs.code, '');
  assert.equal(cs.last, 'E');
});

test('rub clears a half-keyed letter first, then the last letter, then nothing', () => {
  const cs = new CallSign();
  keyWord(cs, 'A');
  cs.mark('.', 20000);
  assert.equal(cs.rub(), 'code');
  assert.deepEqual([cs.code, cs.text, cs.last], ['', 'A', 'A']);
  assert.deepEqual(cs.tick(30000), []);
  assert.equal(cs.rub(), 'letter');
  assert.deepEqual([cs.text, cs.last], ['', '']);
  assert.equal(cs.rub(), null);
});

test('left runs from 1 to 0 across the pause', () => {
  const cs = new CallSign();
  assert.equal(cs.left(0), 0);
  cs.mark('.', 0);
  assert.equal(cs.left(0), 1);
  assert.equal(cs.left(600), 0.5);
  assert.equal(cs.left(1200), 0);
  assert.equal(cs.left(5000), 0);
  cs.down(5000);
  assert.equal(cs.left(9000), 1);
  const idle = new CallSign();
  idle.down(0);
  assert.equal(idle.left(100), 1); // the key is down, though no mark is made yet
});

test('send is refused when empty', () => {
  assert.equal(new CallSign().ok(), false);
});

test('typed input is cleaned', () => {
  const cs = new CallSign();
  cs.setMode('type');
  assert.equal(cs.typed('ab  c!1'), 'AB C1');
  assert.equal(cs.text, 'AB C1');
  assert.equal(cs.typed('  x'), 'X');
});

test('a trailing space is not part of the name', () => {
  const cs = new CallSign();
  cs.typed('AB ');
  assert.equal(cs.text, 'AB ');
  assert.equal(cs.value(), 'AB');
  assert.equal(cs.ok(), true);
});

test('the probe name is refused', () => {
  const cs = new CallSign();
  cs.typed(PROBE);
  assert.equal(cs.ok(), false);
});

test('switching to typing and back keeps the call sign and drops a half-keyed letter', () => {
  const cs = new CallSign();
  keyWord(cs, 'AB');
  cs.mark('.', 50000);
  cs.down(50100);
  cs.setMode('type');
  assert.deepEqual([cs.mode, cs.text, cs.code], ['type', 'AB', '']);
  cs.setMode('key');
  assert.deepEqual([cs.mode, cs.text, cs.code], ['key', 'AB', '']);
  assert.equal(cs.left(50200), 0);
  assert.deepEqual(cs.tick(90000), []);
});

test('keying after typing adds to what was typed', () => {
  const cs = new CallSign();
  keyWord(cs, 'E');
  cs.setMode('type');
  cs.typed('AB1 ');
  assert.equal(cs.last, ''); // what was typed was not keyed
  cs.setMode('key');
  assert.deepEqual(key(cs, MORSE.C, 90000), [{ type: 'letter', ch: 'C' }]);
  assert.equal(cs.text, 'AB1 C');
  assert.equal(cs.last, 'C');
});
