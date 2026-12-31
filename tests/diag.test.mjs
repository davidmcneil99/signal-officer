import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Diag, flashDelta } from '../src/diag.js';

test('a logged line carries seconds since start, a tag and its data', () => {
  let t = 1000;
  const d = new Diag({ now: () => t });
  t = 3500;
  d.log('press', { held: 120 });
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0], '+2.500 press {"held":120}');
});

test('a line with no data has just the time and tag', () => {
  let t = 0;
  const d = new Diag({ now: () => t });
  d.log('start');
  assert.equal(d.lines[0], '+0.000 start');
});

test('the log keeps only the newest lines once it is full', () => {
  const d = new Diag({ max: 3, now: () => 0 });
  for (let i = 0; i < 5; i++) d.log('n', i);
  assert.equal(d.lines.length, 3);
  assert.ok(d.lines[0].endsWith(' n 2'));
  assert.ok(d.lines[2].endsWith(' n 4'));
});

test('every line is also handed to the sink as it is written', () => {
  const got = [];
  const d = new Diag({ now: () => 0, sink: (line) => got.push(line) });
  d.log('a'); d.log('b', 1);
  assert.deepEqual(got, ['+0.000 a', '+0.000 b 1']);
});

test('a sink that throws does not break logging', () => {
  const d = new Diag({ now: () => 0, sink: () => { throw new Error('no shell'); } });
  d.log('a');
  assert.equal(d.lines.length, 1);
});

test('text() joins the lines, oldest first', () => {
  const d = new Diag({ now: () => 0 });
  d.log('a'); d.log('b');
  assert.equal(d.text(), '+0.000 a\n+0.000 b\n');
});

test('data that cannot be turned into JSON is logged as a note, not thrown', () => {
  const d = new Diag({ now: () => 0 });
  const loop = {}; loop.self = loop;
  d.log('bad', loop);
  assert.ok(d.lines[0].startsWith('+0.000 bad '));
});

test('flashDelta gives the largest brightness change per sample point', () => {
  const base = [100, 100, 50];
  const frames = [[101, 100, 50], [180, 96, 50], [120, 100, 49]];
  assert.deepEqual(flashDelta(base, frames), [80, -4, -1]);
});
