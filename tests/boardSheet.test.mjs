// The board sheet: what it says for each state of the board, and that it is written into the page as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardView, bestsView, paintBoard } from '../src/boardSheet.js';

const row = (i, more = {}) => ({ name: `P${i}`, score: 9000 - i * 100, wave: 5, kills: 40, streak: 12, ...more });
const rows = (n) => Array.from({ length: n }, (_, i) => row(i + 1));
const board = (more = {}) => ({ status: 'ready', rows: rows(20), count: 120, own: null, ...more });
const view = (b, more = {}) => boardView(board(b), { name: '', touch: false, ...more });

// the least a page has to be for the sheet to be painted: an element holds text or children, never markup
function fakePage() {
  const make = (tag) => {
    const el = {
      tag, className: '', text: '', children: [], classes: new Set(),
      append(...k) { el.children.push(...k); }, replaceChildren(...k) { el.text = ''; el.children = k; },
      classList: { toggle: (c, on) => { if (on) el.classes.add(c); else el.classes.delete(c); } },
      get textContent() { return el.text + el.children.map((c) => c.textContent).join('|'); },
      set textContent(t) { el.children = []; el.text = String(t); },
      set innerHTML(t) { throw new Error('markup: ' + t); },
    };
    return el;
  };
  const doc = { made: [], createElement(tag) { doc.made.push(tag); return make(tag); } };
  return { doc, els: Object.fromEntries(['card', 'title', 'rows', 'own', 'state'].map((k) => [k, make('div')])) };
}
const painted = (v) => { const p = fakePage(); paintBoard(p.doc, p.els, v); return p; };

test('ten rows on a phone, twenty otherwise', () => {
  assert.equal(view({}, { touch: true }).rows.length, 10);
  assert.equal(view({}).rows.length, 20);
  assert.equal(view({ rows: rows(25) }).rows.length, 20);
});
test('a row gives place, call sign, score, wave and best streak', () => {
  assert.deepEqual(view({ rows: [row(1, { name: 'ABCDEFGHIJ', score: 1234567, wave: 31, streak: 88 })] }).rows[0].cells, ['1', 'ABCDEFGHIJ', '1,234,567', '31', '88']);
});
test('equal scores share a place, as the result line counts them', () => {
  const list = [900, 800, 800, 700].map((score, i) => row(i, { score }));
  assert.deepEqual(view({ rows: list }).rows.map((r) => r.cells[0]), ['1', '2', '2', '4']);
});
test("only the player's own row is marked, and then there is no line for it underneath", () => {
  const v = view({}, { name: 'P3' });
  assert.deepEqual(v.rows.map((r, i) => (r.me ? i + 1 : 0)).filter(Boolean), [3]);
  assert.equal(v.own, null);
  assert.ok(view({}).rows.every((r) => !r.me), 'no call sign, no mark');
});
test('a place among the rows read but below those shown goes underneath', () => {
  const v = view({}, { name: 'P14', touch: true });
  assert.deepEqual(v.own.cells, ['14', 'P14', '7,600', '5', '12']); assert.equal(v.own.me, true);
  assert.equal(view({}, { name: 'P14' }).own, null, 'shown among the twenty');
});
test('a place below everything read goes underneath, but only for the name now in use', () => {
  const own = { ...row(1), name: 'ACE', score: 50, rank: 87 };
  assert.deepEqual(view({ own }, { name: 'ACE' }).own.cells, ['87', 'ACE', '50', '5', '12']);
  assert.equal(view({ own }, { name: 'BEE' }).own, null);
});
test('the board says how many call signs it holds', () => {
  assert.equal(view({}).state, '120 call signs on the board'); assert.equal(view({}).stale, false);
  assert.equal(view({ rows: rows(1), count: 1 }).state, '1 call sign on the board');
  assert.equal(view({ count: 1234 }).state, '1,234 call signs on the board');
});
test('reading, out of reach and empty each have their line; rows from before are greyed only when out of reach', () => {
  for (const status of ['idle', 'loading']) { const v = view({ status }); assert.equal(v.state, 'Reading the board'); assert.equal(v.rows.length, 20); assert.equal(v.stale, false); }
  const err = view({ status: 'error' });
  assert.equal(err.state, 'Could not reach the board. These are the last scores read.'); assert.equal(err.stale, true); assert.equal(err.rows.length, 20);
  for (const none of [null, []]) assert.equal(view({ status: 'error', rows: none }).state, 'Could not reach the board');
  assert.equal(view({ rows: [], count: 0 }).state, 'No scores yet');
  assert.equal(view({ rows: null, status: 'loading' }).rows.length, 0);
});
test('a name the rules do not allow is left off the board', () => {
  const v = view({ rows: [row(1), row(2, { name: '<img src=x>' }), row(3, { name: 'ZZ PROBE' }), null, row(4)], own: { ...row(5), name: '<b>', rank: 30 } }, { name: '<b>' });
  assert.deepEqual(v.rows.map((r) => r.cells[1]), ['P1', 'P4']); assert.equal(v.own, null);
});
test('a number that is no number is a dash', () => {
  assert.deepEqual(view({ rows: [row(1, { wave: '<b>9</b>', streak: undefined })] }).rows[0].cells.slice(3), ['–', '–']);
});
test('without a board it is the best games on this device, with their dates', () => {
  const v = bestsView([{ score: 4120, wave: 6, kills: 30, streak: 14, at: new Date(2026, 11, 31, 12).getTime() }, { score: 90, wave: 1, kills: 2, streak: 2 }]);
  assert.equal(v.title, 'YOUR BEST GAMES'); assert.equal(v.state, 'The shared board is on the website');
  assert.deepEqual(v.rows.map((r) => r.cells), [['1', '4,120', '6', '14', '31 Dec 2026'], ['2', '90', '1', '2', '–']]);
  assert.equal(v.empty, ''); assert.equal(v.local, true);
});
test('an empty list of best games says so, and still points to the website', () => {
  const v = bestsView([]); assert.equal(v.empty, 'No arcade games kept yet'); assert.equal(v.state, 'The shared board is on the website');
  const p = painted(v); assert.equal(p.els.rows.textContent, 'No arcade games kept yet'); assert.equal(p.els.state.textContent, 'The shared board is on the website');
});
test('the sheet is painted: headings, rows, the mark, the grey, the line underneath', () => {
  const p = painted(view({ status: 'error' }, { name: 'P14', touch: true })), { card, title, rows: list, own, state } = p.els;
  assert.equal(title.textContent, 'LEADERBOARD'); assert.equal(list.children.length, 11);
  assert.equal(list.children[0].textContent, 'PLACE|CALL SIGN|SCORE|WAVE|BEST STREAK'); assert.equal(list.children[1].textContent, '1|P1|8,900|5|12');
  assert.equal(own.textContent, '14|P14|7,600|5|12'); assert.match(own.children[0].className, /\bme\b/); assert.doesNotMatch(list.children[1].className, /\bme\b/);
  assert.ok(card.classes.has('stale')); assert.ok(!card.classes.has('local')); assert.match(state.textContent, /^Could not reach/);
  paintBoard(p.doc, p.els, view({}));
  assert.equal(list.children.length, 21, 'painted afresh'); assert.equal(own.children.length, 0); assert.ok(!card.classes.has('stale'));
});
test('text that looks like markup stays text', () => {
  const p = painted({ title: 'T', head: ['A'], rows: [{ cells: ['<img src=x>'], me: false }], own: null, state: '<b>', empty: '', stale: false, local: false });
  assert.equal(p.els.rows.children[1].textContent, '<img src=x>'); assert.equal(p.els.state.textContent, '<b>');
  assert.ok(p.doc.made.every((t) => t === 'div' || t === 'span'));
});
