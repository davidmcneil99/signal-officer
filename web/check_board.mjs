// Checks a real Signal Officer leaderboard end to end, and leaves nothing behind.
//
//   node web/check_board.mjs <firebase-project-id>
//
// It reads the board, makes sure the rules in force are the ones in firestore.rules (and not an open "test mode"
// database, or one still locked), then writes, reads back, tries to lower and finally removes one row, under the
// name the rules keep for this purpose. It uses the game's own board code for the write and the read.
// (web/test_board.mjs is for the local emulator only: it empties a database and fills it with rows.)
import { Board, PROBE, scoreCap } from '../src/board.js';

const project = process.argv[2];
if (!project) { console.error('usage: node web/check_board.mjs <firebase-project-id>'); process.exit(2); }
const host = process.env.BOARD_HOST || 'https://firestore.googleapis.com', root = `projects/${project}/databases/(default)/documents`, docs = `${host}/v1/${root}`;
const COLL = 'signal_officer_scores';
const num = (v) => ({ integerValue: String(v) });
let failed = 0;
const check = (what, ok, detail = '') => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + what + (detail ? '  ' + detail : '')); };
const call = async (path, body, method) => { try { const r = await fetch(docs + path, { method: method || (body ? 'POST' : 'GET'), headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; } catch (e) { return { status: 0, json: null }; } };
const row = (score) => ({ writes: [{ update: { name: `${root}/${COLL}/${PROBE}`, fields: { name: { stringValue: PROBE }, score: num(score), wave: num(1), kills: num(0), streak: num(0), v: num(1) } }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }] });
const here = `/${COLL}/${encodeURIComponent(PROBE)}`, remove = () => call(':commit', { writes: [{ delete: `${root}/${COLL}/${PROBE}` }] });

// (No process.exit() here: on Windows, Node 24 can crash if it is told to quit while a request's connection is
// still closing. The script leaves this block early instead, sets the exit code and ends by itself.)
checks: {
const first = await call(':runQuery', { structuredQuery: { from: [{ collectionId: COLL }], orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }], limit: 3 } });
check('the board can be read without an account', first.status === 200, `(status ${first.status}${first.status === 403 ? ': the rules are not published, or the project or its database does not exist' : first.status === 0 ? ': the service could not be reached' : ''})`);
if (first.status !== 200) { console.log('\nBOARD CHECK FAIL: nothing further was tried'); failed = -1; break checks; }
// Nothing is written to the board unless the rest of the database is shut: under open rules these checks would be
// changing a database anyone can change. The write is tried on a new document only (it can overwrite nothing), and
// taken away again if it gets in.
const stray = `${root}/elsewhere/zz-board-check`;
const shut = async () => {
  const read = (await call('/elsewhere/x')).status;
  if (read !== 403) return { ok: false, detail: `(reading another collection: status ${read})` };
  const wrote = (await call(':commit', { writes: [{ update: { name: stray, fields: {} }, currentDocument: { exists: false } }] })).status;
  if (wrote === 200) await call(':commit', { writes: [{ delete: stray }] });
  return { ok: wrote === 403, detail: wrote === 403 ? '' : `(writing to another collection: status ${wrote})` };
};
const closed = await shut();
check('nothing but the boards is open', closed.ok, closed.detail);
if (!closed.ok) { console.log('\nBOARD CHECK FAIL: nothing was written to the board'); failed = -1; break checks; }
await remove(); // (in case an earlier check was cut short)
check('a score higher than its game could make is refused', (await call(':commit', row(scoreCap(0, 1) + 1))).status === 403);
const b = new Board({ project, host, collection: COLL });
const game = (score) => ({ name: PROBE, score, wave: 1, kills: 0, streak: 0 });
// The game itself never offers the reserved name (post() turns it away), so the row goes in by the board's queue.
const offer = async (score) => { b.queue.push(game(score)); b.who = PROBE; b.sent = 'sending'; await b.flush(); };
await offer(1);
check('the game\'s own code posts a score', b.sent === 'sent' && b.queue.length === 0, `(sent: ${b.sent})`);
check('... and is told its place', b.rank >= 1 && b.count >= 1, `(place ${b.rank} of ${b.count})`);
const got = await call(here), f = (got.json && got.json.fields) || {};
check('the score is stored, with the server\'s own time', got.status === 200 && !!f.score && f.score.integerValue === '1' && !!f.at, f.at ? f.at.timestampValue : `(status ${got.status})`);
check('the same score again is refused', (await call(':commit', row(1))).status === 403);
await offer(2);
check('a better score replaces it', b.sent === 'sent' && b.best === 2, `(sent: ${b.sent})`);
await offer(1);
check('a lower one leaves it in place', b.sent === 'kept' && b.best === 2, `(sent: ${b.sent}, best ${b.best})`);
await b.refresh('', true);
check('the game\'s own code reads the board', b.status === 'ready' && Array.isArray(b.rows) && !b.rows.some((r) => r.name === PROBE), `(${(b.rows || []).length} rows shown, ${b.count} stored; the checking row is never shown)`);
// (no player can be called this: names are capitals. So nothing real is lost if the rules let it through.)
check('a player\'s row cannot be removed', (await call(':commit', { writes: [{ delete: `${root}/${COLL}/nobody` }] })).status === 403);
const gone = await remove();
check('the checking row is removed again', gone.status === 200 && (await call(here)).status === 404, `(status ${gone.status})`);

if (failed >= 0) console.log(failed ? `\nBOARD CHECK FAIL (${failed})` : '\nBOARD CHECK PASS: the board at project ' + project + ' works, and holds nothing from this check');
}
process.exitCode = failed ? 1 : 0;
