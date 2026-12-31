import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, tipFor, Drill, firstPick } from '../src/drill.js';
import { MORSE } from '../src/morse.js';

test('the drill starts with a single dot, then a single dash', () => {
  assert.equal(MORSE[STEPS[0].word], '.');
  assert.equal(MORSE[STEPS[1].word], '-');
});

test('the drill covers ground, sea and air and ends on a full word', () => {
  assert.deepEqual([...new Set(STEPS.map((s) => s.branch))].sort(), ['air', 'ground', 'sea']);
  assert.ok(STEPS.at(-1).word.length >= 3);
  for (const s of STEPS) { assert.ok(s.title && s.text); for (const ch of s.word) assert.ok(MORSE[ch]); }
});

test('words get longer or stay level as the drill goes on', () => {
  for (let i = 1; i < STEPS.length; i++) assert.ok(STEPS[i].word.length >= STEPS[i - 1].word.length);
});

test('holding too long where a dot was wanted gives the "long" tip', () => {
  assert.equal(tipFor('.-', '-'), 'long');
  assert.equal(tipFor('...', '..-'), 'long');
});

test('tapping too quickly where a dash was wanted gives the "short" tip', () => {
  assert.equal(tipFor('-', '.'), 'short');
  assert.equal(tipFor('--.', '-.'), 'short');
});

test('a mark keyed past the end of the letter gives the "extra" tip', () => {
  assert.equal(tipFor('.', '..'), 'extra');
});

test('a drill walks its steps in order and reports when it is done', () => {
  const d = new Drill([{ word: 'E' }, { word: 'T' }]);
  assert.equal(d.index, 0);
  assert.equal(d.step.word, 'E');
  assert.equal(d.done, false);
  assert.equal(d.next().word, 'T');
  assert.equal(d.index, 1);
  assert.equal(d.next(), null);
  assert.equal(d.done, true);
  assert.equal(d.step, null);
});

test('a drill reports its place as "n of total"', () => {
  const d = new Drill([{ word: 'E' }, { word: 'T' }, { word: 'A' }]);
  d.next();
  assert.equal(d.place, '2 of 3');
});

test('the drill has a lesson that teaches the DROP button', () => {
  const drop = STEPS.filter((s) => s.kind === 'drop');
  assert.equal(drop.length, 1);
  assert.ok(drop[0].word.length >= 2, 'needs a word long enough to lock on to and then let go');
  assert.match(drop[0].text, /DROP/);
  assert.ok(STEPS.indexOf(drop[0]) < STEPS.length - 1, 'the drill should still end on keying a whole order');
});

test('every drill target sits in the lower part of the map, clear of the coach card', () => {
  for (const s of STEPS) {
    assert.ok(Array.isArray(s.at) && s.at.length === 2, s.word + ' has no position');
    assert.ok(s.at[1] >= 0.58 && s.at[1] <= 0.8, s.word + ' is too high or too low: ' + s.at[1]);
    assert.ok(s.at[0] >= 0.2 && s.at[0] <= 0.85, s.word + ' is too near a side: ' + s.at[0]);
  }
});

test('the menu marks the drill for someone new to the key, but not for someone who has just played a campaign out', () => {
  assert.equal(firstPick({ drilled: false }), 'drill'); assert.equal(firstPick({ drilled: true }), 'campaign');
  assert.equal(firstPick({ drilled: false, campaigned: true }), 'campaign');
});
