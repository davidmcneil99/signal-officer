// Checks the shared database's rules (both games) and the game's board client against a local Firestore emulator.
//
//   npm run test:board
//   (or, with an emulator already running on port 8787:  node web/test_board.mjs)
//
// It checks that the combined rules file leaves the giraffe game's rules as they are, tries the writes the games
// make (which must be accepted) and a list of writes they must never be able to make (which must be refused), then
// posts and reads the board back the way the game does. It empties the database first: emulator only.
import { readFileSync } from 'node:fs';
import { Board, PROBE, plausible, scoreCap } from '../src/board.js';

const HOST = process.env.BOARD_HOST || 'http://127.0.0.1:8787', PROJECT = 'demo-so', COLL = 'signal_officer_scores';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(HOST)) { console.error('test_board.mjs runs against a local emulator only, not ' + HOST); process.exit(2); }
const root = `projects/${PROJECT}/databases/(default)/documents`, docs = `${HOST}/v1/${root}`;
const num = (v) => ({ integerValue: String(v) }), str = (v) => ({ stringValue: v });
let failed = 0;
const check = (what, ok, detail = '') => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + what + (detail ? '  ' + detail : '')); };

async function post(path, body) { const r = await fetch(docs + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => null) }; }
const get = async (path) => { const r = await fetch(docs + path); return { status: r.status, json: await r.json().catch(() => null) }; };
// one write, shaped as the games shape it unless told otherwise
const write = (coll, fields, o = {}) => post(':commit', { writes: [{ update: { name: `${root}/${coll}/${o.id !== undefined ? o.id : fields.name.stringValue}`, fields }, ...(o.noTime ? {} : { updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }) }] });
const remove = (coll, id) => post(':commit', { writes: [{ delete: `${root}/${coll}/${id}` }] });
const count = async (coll) => { const n = await post(':runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: coll }] }, aggregations: [{ alias: 'n', count: {} }] } }); return n.status === 200 ? +n.json[0].result.aggregateFields.n.integerValue : -1; };

// ---- the combined rules file is the giraffe game's file with one marked region added, and nothing else changed
{
  // Line endings are compared as LF and a final newline is ignored: git may convert both on the way in or out.
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const ours = read('./firestore.rules'), theirs = read('./giraffe.firestore.rules');
  const begin = ours.findIndex((l) => l.startsWith('    // ---- Signal Officer: begin')), end = ours.findIndex((l) => l.startsWith('    // ---- Signal Officer: end'));
  const marked = begin >= 0 && end > begin && ours[end + 1] === '';
  check('the rules file has the Signal Officer region, just before the closing rule', marked && ours[end + 2] === '    // nothing else in the database is open');
  const rest = marked ? [...ours.slice(0, begin), ...ours.slice(end + 2)] : ours;
  let at = 0; while (at < rest.length && at < theirs.length && rest[at] === theirs[at]) at++;
  const same = at === rest.length && at === theirs.length;
  check('with that region removed it is the giraffe game\'s file', same, same ? '' : `(first difference at line ${at + 1}: ${JSON.stringify(rest[at])} against ${JSON.stringify(theirs[at])})`);
}

// start from an empty database (the emulator lets its owner do anything)
await fetch(`${HOST}/emulator/v1/${root}`, { method: 'DELETE' });

// ---- Signal Officer: what the rules accept
const game = (o = {}) => ({ name: str('TESTER'), score: num(6000), wave: num(4), kills: num(30), streak: num(12), v: num(1), ...o });
const first = await write(COLL, game());
// (a collection that is closed altogether refuses everything, so a refusal below only counts once it is open)
const open = first.status === 200;
check('a well-formed first score is accepted', open, open ? '' : `(got ${first.status})`);
const accept = async (what, fields, opts) => { const r = await write(COLL, fields, opts); check(what, r.status === 200, r.status === 200 ? '' : `(got ${r.status})`); };
const refuse = async (what, fields, opts) => { const r = await write(COLL, fields, opts); check('refused: ' + what, open && r.status === 403, r.status !== 403 ? `(got ${r.status})` : open ? '' : '(but the collection is closed to everything)'); };
await accept('a better score for the same name replaces it', game({ score: num(6500) }));
await refuse('the same score again', game({ score: num(6500) }));
await refuse('a lower score for a name that has a better one', game({ score: num(6000) }));
await accept('a one-letter name is accepted', game({ name: str('A') }));
await accept('a name of ten characters with spaces inside is accepted', game({ name: str('AB CD EF 7') }));

// ---- and what they refuse
await refuse('a name that differs from the document id', game({ name: str('SOMEONE') }), { id: 'OTHER' });
await refuse('a name in small letters', game({ name: str('tester2') }));
await refuse('a name of eleven characters', game({ name: str('ABCDEFGHIJK') }));
await refuse('a name that ends with a space', game({ name: str('AB ') }));
await refuse('a name that starts with a space', game({ name: str(' AB') }));
await refuse('a name with two spaces together', game({ name: str('A  B') }));
await refuse('a name that is not text', game({ name: num(5) }), { id: '5' });
await refuse('an extra field', game({ name: str('EXTRA'), admin: { booleanValue: true } }));
for (const key of ['name', 'score', 'wave', 'kills', 'streak', 'v']) { const f = game({ name: str('NO ' + key.toUpperCase()) }); delete f[key]; await refuse(`a missing field: ${key}`, f, { id: 'NO ' + key.toUpperCase() }); }
await refuse('a missing field: at', game({ name: str('NO AT') }), { noTime: true });
await refuse('a time chosen by the sender', game({ name: str('OWN TIME'), at: { timestampValue: '2030-01-01T00:00:00Z' } }), { noTime: true });
await refuse('a score with decimals', game({ name: str('DECIMAL'), score: { doubleValue: 6000.5 } }));
await refuse('a score that is text', game({ name: str('TEXT'), score: str('6000') }));
await refuse('a wave with decimals', game({ name: str('DEC WAVE'), wave: { doubleValue: 4.5 } }));
await refuse('a version of nought', game({ name: str('V NOUGHT'), v: num(0) }));
await refuse('a version of a hundred', game({ name: str('V HUNDRED'), v: num(100) }));
await accept('a version of ninety-nine is accepted', game({ name: str('V NINETY9'), v: num(99) }));
await refuse('kills with decimals', game({ name: str('DEC KILLS'), kills: { doubleValue: 30.5 } }));
await refuse('a streak with decimals', game({ name: str('DEC STREAK'), streak: { doubleValue: 12.5 } }));
await refuse('a version with decimals', game({ name: str('DEC V'), v: { doubleValue: 1.5 } }));
await refuse('a whole score sent as a double', game({ name: str('WHOLE DEC'), score: { doubleValue: 6000 } }));

// The number checks, each beside what the game's own plausible() says of the same game: the two must agree.
const numbers = async (what, e, ok) => {
  const name = str(what.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10));
  const fields = { name, score: num(e.score), wave: num(e.wave), kills: num(e.kills), streak: num(e.streak), v: num(1) };
  if (ok) await accept('accepted: ' + what, fields); else await refuse(what, fields);
  if (plausible(e) !== ok) check(`plausible() agrees about ${what}`, false, JSON.stringify(e));
};
const e = (o) => ({ score: 500, wave: 4, kills: 30, streak: 12, ...o });
await numbers('a score of nought', e({ score: 0 }), false);
await numbers('a score of one', e({ score: 1 }), true);
await numbers('a score of five million', e({ score: 5000000, kills: 99999 }), true);
await numbers('a score over five million', e({ score: 5000001, kills: 99999 }), false);
await numbers('wave nought', e({ wave: 0 }), false);
await numbers('wave 999', e({ wave: 999 }), true);
await numbers('wave 1000', e({ wave: 1000 }), false);
await numbers('99999 kills', e({ kills: 99999 }), true);
await numbers('100000 kills', e({ kills: 100000 }), false);
await numbers('negative kills', e({ kills: -1, streak: 0 }), false);
await numbers('a streak as long as the kills', e({ streak: 30 }), true);
await numbers('a streak longer than the kills', e({ streak: 31 }), false);
await numbers('a negative streak', e({ streak: -1 }), false);
for (const [kills, wave] of [[0, 1], [30, 4], [500, 40]]) {
  const cap = scoreCap(kills, wave);
  await numbers(`${cap} at the cap for ${kills} kills, wave ${wave}`, e({ score: cap, kills, wave, streak: 0 }), true);
  await numbers(`${cap + 1} over the cap for ${kills} kills, wave ${wave}`, e({ score: cap + 1, kills, wave, streak: 0 }), false);
}

{ // the one row anyone may remove: the one kept for checking a board end to end
  const up = await write(COLL, game({ name: str(PROBE) }));
  const gone = await remove(COLL, PROBE);
  const after = await get(`/${COLL}/${encodeURIComponent(PROBE)}`);
  check('the checking row can be written and removed again', up.status === 200 && gone.status === 200 && after.status === 404, `(${up.status}, ${gone.status}, ${after.status})`);
}
{ const del = await remove(COLL, 'TESTER'); check('refused: deleting a player\'s row', open && del.status === 403, `(got ${del.status})`);
  const kept = await get(`/${COLL}/TESTER`), best = kept.json && kept.json.fields ? kept.json.fields.score.integerValue : 'missing';
  check('after all that, the stored score is the best one sent', best === '6500', best);
  // TESTER, A, AB CD EF 7, V NINETY9, and the eight number checks that were to be accepted
  const n = await count(COLL); check('none of the refused writes left a record', n === 12, `(${n} records)`);
}

// ---- the update path: the same guards hold for a row that is already there
// Each attempt is on a row of its own (a good game of 6000) and offers a higher score, so that "not a better score"
// is never what refuses it, and an attempt that wrongly gets through cannot hide the next one.
{
  let n = 0;
  const row = async () => { const name = 'UPDATE ' + ++n; const r = await write(COLL, game({ name: str(name) })); return { name, ready: r.status === 200 }; };
  const better = (name, o = {}) => game({ name: str(name), score: num(7000), ...o });
  const doc = (name) => `${root}/${COLL}/${name}`;
  const commit = (w) => post(':commit', { writes: [w] });
  const stamp = { fieldPath: 'at', setToServerValue: 'REQUEST_TIME' };
  const attempt = async (what, send, want = 403) => { const { name, ready } = await row(); const r = await send(name); check(what, ready && r.status === want, ready && r.status === want ? '' : ready ? `(got ${r.status})` : '(the row to update could not be made)'); return name; };
  await attempt('update: a good better score is accepted', (name) => write(COLL, better(name)), 200);
  await attempt('refused update: an extra field', (name) => write(COLL, better(name, { admin: { booleanValue: true } })));
  await attempt('refused update: a time chosen by the sender', (name) => write(COLL, better(name, { at: { timestampValue: '2030-01-01T00:00:00Z' } }), { noTime: true }));
  await attempt('refused update: another name written into the row', (name) => write(COLL, better('SOMEONE'), { id: name }));
  await attempt('refused update: a score over the cap for its kills and wave', (name) => write(COLL, better(name, { score: num(scoreCap(30, 4) + 1) })));
  await attempt('refused update: the score alone, by update mask', (name) => commit({ update: { name: doc(name), fields: { score: num(7000) } }, updateMask: { fieldPaths: ['score'] } }));
  const raise = (name, by, more = []) => commit({ transform: { document: doc(name), fieldTransforms: [{ fieldPath: 'score', increment: num(by) }, ...more] } });
  await attempt('refused update: an increment on the score alone', (name) => raise(name, 1000));
  // With a fresh server time beside it, an increment leaves a whole, well-formed, better record, and the rules judge
  // the record that would result: it is a better score like any other, held to the same cap.
  const up = await attempt('update: an increment with a server time is accepted, up to the cap', (name) => raise(name, scoreCap(30, 4) - 6000, [stamp]), 200);
  const got = await get(`/${COLL}/${encodeURIComponent(up)}`), now = got.json && got.json.fields ? got.json.fields.score.integerValue : 'missing';
  check('... and leaves the raised score in the row', now === String(scoreCap(30, 4)), now);
  await attempt('refused update: an increment past the cap', (name) => raise(name, scoreCap(30, 4) - 6000 + 1, [stamp]));
}

// ---- the game's own code
const cfg = { project: PROJECT, collection: COLL, host: HOST };
await fetch(`${HOST}/emulator/v1/${root}`, { method: 'DELETE' });
const b = new Board(cfg);
await b.post({ name: 'DAVE', score: 9000, wave: 5, kills: 40, streak: 15 });
check('the client posts a first score', b.sent === 'sent' && b.queue.length === 0 && b.best === 9000, `(sent: ${b.sent})`);
check('... and is told its place', b.rank === 1 && b.count === 1, `(rank ${b.rank} of ${b.count})`);
await b.post({ name: 'DAVE', score: 2500, wave: 2, kills: 10, streak: 5 });
check('a lower score is kept out, the name\'s best in place', b.sent === 'kept' && b.best === 9000 && b.rank === 1 && b.queue.length === 0, `(sent: ${b.sent}, best ${b.best}, rank ${b.rank})`);
await b.post({ name: 'SAM', score: 15250, wave: 7, kills: 80, streak: 20 });
check('a second name takes first place', b.sent === 'sent' && b.rank === 1 && b.count === 2, `(rank ${b.rank} of ${b.count})`);
await write(COLL, game({ name: str(PROBE), score: num(20000), kills: num(100) })); // (above everyone, so it would be read first)
await b.refresh('DAVE', true);
const top = (b.rows || []).map((r) => `${r.name} ${r.score}`);
check('the board reads back best first and never shows the checking row', b.status === 'ready' && top.join('|') === 'SAM 15250|DAVE 9000', JSON.stringify(top));
const sam = (b.rows || []).find((r) => r.name === 'SAM');
check('a row carries its wave, kills and streak', !!sam && sam.wave === 7 && sam.kills === 80 && sam.streak === 20);

// ---- the giraffe game's collection, under the combined file
const giraffe = (a, b2, c, o = {}) => ({ name: str('GIRAFFE'), total: num(a + b2 + c), s: { arrayValue: { values: [num(a), num(b2), num(c)] } }, reached: num(2), cycle: num(1), v: num(1), ...o });
const g1 = await write('scores', giraffe(3000, 2000, 1000));
check('giraffe: a well-formed first score is accepted', g1.status === 200, g1.status === 200 ? '' : `(got ${g1.status})`);
const g2 = await write('scores', giraffe(3000, 2000, 0));
check('giraffe: a lower score is refused', g2.status === 403, `(got ${g2.status})`);
const g3 = await write('scores', giraffe(3000, 2000, 1000, { name: str('WRONG SUM'), total: num(9999) }));
check('giraffe: a score that does not add up is refused', g3.status === 403, `(got ${g3.status})`);
const g4 = await remove('scores', 'GIRAFFE');
check('giraffe: a player\'s row cannot be deleted', g4.status === 403, `(got ${g4.status})`);
{ const up = await write('scores', giraffe(3000, 2000, 1000, { name: str(PROBE) })), gone = await remove('scores', PROBE);
  check('giraffe: the checking row can be written and removed', up.status === 200 && gone.status === 200, `(${up.status}, ${gone.status})`); }

// ---- everything else is closed
const w = await write('other', game()), r = await get('/other/x');
check('refused: writing and reading any other collection', w.status === 403 && r.status === 403, `(${w.status}, ${r.status})`);

console.log(failed ? `\nBOARD TEST FAIL (${failed})` : '\nBOARD TEST PASS'); process.exit(failed ? 1 : 0);
