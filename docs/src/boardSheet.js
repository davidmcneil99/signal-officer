// The board sheet: the shared scores or, on a copy of the game with no board, the best games kept on this device.
// boardView and bestsView turn the data into the words to show; paintBoard writes them into the page, always as text.
// Opening, closing and the buttons are in main.js. Unit tested in tests/boardSheet.test.mjs.
import { nameOk } from './board.js';

const count = (v) => (Number.isFinite(v) ? v.toLocaleString('en-GB') : '–');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function date(at) {
  const d = new Date(Number.isFinite(at) ? at : NaN);
  return isNaN(d) ? '–' : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// board: the Board; name: the player's stored call sign ('' if none); touch: the phone layout
export function boardView(board, { name, touch }) {
  const rows = (board.rows || []).filter((r) => r && nameOk(r.name));
  const line = (r, place) => ({ cells: [count(place), r.name, count(r.score), count(r.wave), count(r.streak)], me: !!name && r.name === name });
  // (equal scores share a place, as Board.place counts them)
  const all = rows.map((r) => line(r, rows.findIndex((o) => o.score === r.score) + 1));
  const shown = all.slice(0, touch ? 10 : 20), below = board.own;
  const own = all.slice(shown.length).find((r) => r.me) || (below && nameOk(below.name) && below.name === name && !all.some((r) => r.me) ? line(below, below.rank) : null);
  const error = board.status === 'error', ready = board.status === 'ready';
  const state = error ? (rows.length ? 'Could not reach the board. These are the last scores read.' : 'Could not reach the board')
    : !ready ? 'Reading the board'
    : !rows.length ? 'No scores yet'
    : `${count(board.count)} call sign${board.count === 1 ? '' : 's'} on the board`;
  return { title: 'LEADERBOARD', head: ['PLACE', 'CALL SIGN', 'SCORE', 'WAVE', 'BEST STREAK'], rows: shown, own, state, empty: '', stale: error, local: false };
}

export function bestsView(list) {
  return {
    title: 'YOUR BEST GAMES', head: ['PLACE', 'SCORE', 'WAVE', 'BEST STREAK', 'DATE'],
    rows: list.map((r, i) => ({ cells: [count(i + 1), count(r.score), count(r.wave), count(r.streak), date(r.at)], me: false })),
    own: null, state: 'The shared board is on the website', empty: list.length ? '' : 'No arcade games kept yet', stale: false, local: true,
  };
}

// els: { card, title, rows, own, state }
export function paintBoard(doc, els, view) {
  const make = (tag, cls, text) => { const el = doc.createElement(tag); el.className = cls; if (text !== undefined) el.textContent = text; return el; };
  const row = (cells, cls) => { const el = make('div', cls); el.append(...cells.map((c) => make('span', '', c))); return el; };
  const line = (r) => row(r.cells, r.me ? 'line me' : 'line');
  els.title.textContent = view.title;
  els.rows.replaceChildren(row(view.head, 'line head'), ...view.rows.map(line));
  if (view.empty) els.rows.replaceChildren(make('div', 'none', view.empty));
  els.own.replaceChildren(...(view.own ? [line(view.own)] : []));
  els.state.textContent = view.state;
  els.card.classList.toggle('stale', view.stale); els.card.classList.toggle('local', view.local);
}
