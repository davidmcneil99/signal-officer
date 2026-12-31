import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PROBE, cleanName, nameOk, plausible, scoreCap, Board, boardConfig, localBests, keepLocal, storedName, storeName } from '../src/board.js';

const CFG = { project: 'demo-so', collection: 'signal_officer_scores' };
const QUEUE_KEY = 'signal-officer.board.v1';
const BESTS_KEY = 'signal-officer.bests.v1';
const NAME_KEY = 'signal-officer.callsign.v1';
const GAME = { name: 'ACE', score: 4120, wave: 6, kills: 31, streak: 12 };

// ---- stand-ins for fetch and localStorage, put back after each test
const saved = {};
const setGlobal = (name, value) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
let store, calls;
const storage = (map) => ({ getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } });
beforeEach(() => {
  for (const n of ['fetch', 'localStorage', 'window', 'location']) saved[n] = Object.getOwnPropertyDescriptor(globalThis, n);
  store = new Map(); calls = [];
  setGlobal('localStorage', storage(store));
  serve(() => { throw new Error('no connection'); });
});
afterEach(() => {
  for (const [n, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n]; }
});

// answer(url, body, method) returns [status, json] (a string is sent as it is, as a web page would be)
function serve(answer) {
  setGlobal('fetch', async (url, opt = {}) => {
    const body = opt.body ? JSON.parse(opt.body) : undefined;
    calls.push({ url, body, method: opt.method });
    const [status, json] = answer(url, body, opt.method);
    return { ok: status >= 200 && status < 300, status, json: async () => (typeof json === 'string' ? JSON.parse(json) : json) };
  });
}
const int = (v) => ({ integerValue: String(v) });
const fields = (r) => ({ name: { stringValue: r.name }, score: int(r.score), wave: int(r.wave ?? 3), kills: int(r.kills ?? 10), streak: int(r.streak ?? 4) });
const doc = (r) => ({ document: { fields: fields(r) } });
const count = (n) => [200, [{ result: { aggregateFields: { n: int(n) } } }]];
const COMMITTED = [200, { commitTime: '2026-12-31T00:00:00Z' }];
// a service that takes every score: `above` hold a better one, `all` names in all
const accepting = (above = 0, all = 1) => (url, body) => {
  if (url.endsWith(':commit')) return COMMITTED;
  if (url.endsWith(':runAggregationQuery')) return count(body.structuredAggregationQuery.structuredQuery.where ? above : all);
  return [404, null];
};

test('cleanName upper-cases, strips, squeezes spaces and cuts at ten', () => {
  assert.equal(cleanName('  ab  c-d!efghijkl'), 'AB CDEFGHI');
});

test('nameOk refuses empty, eleven characters, a trailing space, lower case and the probe name', () => {
  for (const bad of ['', 'ABCDEFGHIJK', 'ACE ', 'ace', PROBE, ' ACE', 'A  B', '<B>', null, 7]) assert.equal(nameOk(bad), false, JSON.stringify(bad));
  for (const good of ['A', 'ACE', 'AB CDEFGHI', 'R2 D2']) assert.equal(nameOk(good), true, good);
  assert.equal(PROBE, 'ZZ PROBE');
});

test('with no config nothing is sent', async () => {
  for (const cfg of [null, {}]) {
    const b = new Board(cfg);
    assert.equal(b.on, false);
    await b.post(GAME);
    await b.flush();
    await b.refresh('ACE', true);
  }
  assert.equal(calls.length, 0);
});

test('an accepted score is reported as sent with its place', async () => {
  serve(accepting(6, 43));
  const b = new Board(CFG);
  await b.post(GAME);
  assert.equal(b.sent, 'sent');
  assert.equal(b.who, 'ACE');
  assert.equal(b.best, GAME.score);
  assert.equal(b.rank, 7);
  assert.equal(b.count, 43);
  assert.deepEqual(b.queue, []);
});

test('the commit names our collection and sends exactly the row', async () => {
  serve(accepting());
  await new Board(CFG).post({ ...GAME, at: 12345 });
  const c = calls.find((x) => x.url.endsWith(':commit'));
  assert.equal(c.url, 'https://firestore.googleapis.com/v1/projects/demo-so/databases/(default)/documents:commit');
  const w = c.body.writes[0];
  assert.ok(w.update.name.endsWith('/signal_officer_scores/ACE'), w.update.name);
  assert.deepEqual(Object.keys(w.update.fields), ['name', 'score', 'wave', 'kills', 'streak', 'v']);
  assert.deepEqual(w.update.fields, { name: { stringValue: 'ACE' }, score: int(4120), wave: int(6), kills: int(31), streak: int(12), v: int(1) });
  assert.deepEqual(w.updateTransforms, [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }]);
  const q = calls.find((x) => x.url.endsWith(':runAggregationQuery'));
  assert.equal(q.body.structuredAggregationQuery.structuredQuery.from[0].collectionId, 'signal_officer_scores');
});

test('an implausible score or a name not allowed is not offered at all', async () => {
  serve(accepting());
  const b = new Board(CFG);
  await b.post({ ...GAME, score: 0 });
  await b.post({ ...GAME, name: PROBE });
  await b.post({ ...GAME, name: 'ace' });
  assert.equal(calls.length, 0);
  assert.deepEqual(b.queue, []);
  assert.equal(b.sent, 'none');
});

test('a refusal when the board holds a better one is reported as kept', async () => {
  serve((url, body) => {
    if (url.endsWith(':commit')) return [403, { error: { status: 'PERMISSION_DENIED' } }];
    if (url.endsWith('/signal_officer_scores/ACE')) return [200, { fields: fields({ name: 'ACE', score: 9000 }) }];
    return accepting(2, 5)(url, body);
  });
  const b = new Board(CFG);
  await b.post(GAME);
  assert.equal(b.sent, 'kept');
  assert.equal(b.best, 9000);
  assert.equal(b.rank, 3);
  assert.deepEqual(b.queue, []);
});

test('a refusal with nothing better held is refused and dropped', async () => {
  serve((url) => (url.endsWith(':commit') ? [403, { error: {} }] : [404, { error: {} }]));
  const b = new Board(CFG);
  await b.post(GAME);
  assert.equal(b.sent, 'refused');
  assert.deepEqual(b.queue, []);
});

test('a request the service cannot read is refused and dropped', async () => {
  serve(() => [400, { error: { status: 'INVALID_ARGUMENT' } }]);
  const b = new Board(CFG);
  await b.post(GAME);
  assert.equal(b.sent, 'refused');
  assert.deepEqual(b.queue, []);
});

test('no connection leaves the score waiting and stored', async () => {
  const b = new Board(CFG);
  await b.post(GAME);
  assert.equal(b.sent, 'waiting');
  assert.equal(JSON.parse(store.get(QUEUE_KEY)).queue.length, 1);
  const later = new Board(CFG);
  assert.deepEqual(later.queue, [GAME]);
  await later.flush();
  serve(accepting());
  await new Board(CFG).flush();
  assert.deepEqual(new Board(CFG).queue, []);
});

test('429, 500 and a non-JSON reply all wait', async () => {
  const page = '<html>sign in to the hotel wifi</html>';
  const answers = [
    () => [429, { error: { status: 'RESOURCE_EXHAUSTED' } }],
    () => [500, { error: {} }],
    () => [200, page],
    (url) => (url.endsWith(':commit') ? [403, page] : [200, page]), // neither the refusal nor what is held can be trusted
  ];
  for (const answer of answers) {
    store.clear(); serve(answer);
    const b = new Board(CFG);
    await b.post(GAME);
    assert.equal(b.sent, 'waiting', String(answer));
    assert.equal(b.queue.length, 1, String(answer));
  }
});

test('the queue keeps the best per name and eight at most', async () => {
  const b = new Board(CFG);
  await b.post(GAME);
  await b.post({ ...GAME, score: 100 });
  assert.equal(b.queue.length, 1);
  assert.equal(b.queue[0].score, 4120);
  await b.post({ ...GAME, score: 5000 });
  assert.equal(b.queue.length, 1);
  assert.equal(b.queue[0].score, 5000);
  for (let i = 1; i <= 9; i++) await b.post({ ...GAME, name: 'P' + i });
  assert.equal(b.queue.length, 8);
  assert.deepEqual(b.queue.map((q) => q.name), ['P9', 'P8', 'P7', 'P6', 'P5', 'P4', 'P3', 'P2']);
});

test('refresh keeps only rows with allowed names and never the probe row', async () => {
  serve((url) => {
    if (url.endsWith(':runQuery')) return [200, [doc({ name: 'ACE', score: 900, wave: 2, kills: 7, streak: 3 }), doc({ name: '<b>x</b>', score: 800 }), doc({ name: PROBE, score: 700 }), { readTime: 'x' }]];
    return count(3);
  });
  const b = new Board(CFG);
  await b.refresh('', false);
  assert.equal(b.status, 'ready');
  assert.deepEqual(b.rows.map((r) => r.name), ['ACE']);
  assert.deepEqual(b.rows[0], { name: 'ACE', score: 900, wave: 2, kills: 7, streak: 3 });
  const q = calls.find((c) => c.url.endsWith(':runQuery')).body.structuredQuery;
  assert.equal(q.from[0].collectionId, 'signal_officer_scores');
  assert.equal(q.orderBy[0].field.fieldPath, 'score');
  assert.equal(q.limit, 20);
});

test("refresh finds the player's own row and place when it is below the rows read", async () => {
  serve((url, body) => {
    if (url.endsWith(':runQuery')) return [200, [doc({ name: 'ACE', score: 900 })]];
    if (url.endsWith('/signal_officer_scores/LOW%20ONE')) return [200, { fields: fields({ name: 'LOW ONE', score: 50, wave: 1, kills: 1, streak: 1 }) }];
    return count(body.structuredAggregationQuery.structuredQuery.where ? 29 : 43);
  });
  const b = new Board(CFG);
  await b.refresh('LOW ONE');
  assert.equal(b.count, 43);
  assert.deepEqual(b.own, { name: 'LOW ONE', score: 50, wave: 1, kills: 1, streak: 1, rank: 30 });
});

test('a second refresh within 30 seconds reads nothing', async () => {
  serve((url) => (url.endsWith(':runQuery') ? [200, [doc({ name: 'ACE', score: 900 })]] : count(1)));
  const b = new Board(CFG);
  await b.refresh('ACE');
  const n = calls.length;
  await b.refresh('ACE');
  assert.equal(calls.length, n);
  await b.refresh('ACE', true);
  assert.ok(calls.length > n);
});

test('a board that cannot be read keeps the last rows', async () => {
  serve((url) => (url.endsWith(':runQuery') ? [200, [doc({ name: 'ACE', score: 900 })]] : count(1)));
  await new Board(CFG).refresh('');
  serve(() => [200, '<html></html>']);
  const b = new Board(CFG);
  await b.refresh('');
  assert.equal(b.status, 'error');
  assert.deepEqual(b.rows.map((r) => r.name), ['ACE']);
});

test('rubbish kept from before is dropped, not shown or sent', async () => {
  store.set(QUEUE_KEY, JSON.stringify({ queue: [null, 5, { name: '<i>', score: 10 }, GAME], rows: [null, { name: '<b>x</b>', score: 1 }, { name: 'ACE', score: '<img>', wave: 2 }], count: 'many' }));
  const b = new Board(CFG);
  assert.deepEqual(b.queue, [GAME]);
  assert.deepEqual(b.rows, [{ name: 'ACE', score: 0, wave: 2, kills: 0, streak: 0 }]);
  assert.equal(b.count, 0);
  await b.post({ ...GAME, name: 'TWO' });
});

test('local bests keep the ten best, best first', () => {
  assert.deepEqual(localBests(), []);
  const scores = [50, 120, 10, 90, 70, 20, 110, 40, 100, 30, 80, 60];
  let list;
  const before = Date.now();
  for (const score of scores) list = keepLocal({ score, wave: 2, kills: 5, streak: 3 });
  assert.equal(list.length, 10);
  assert.deepEqual(list.map((e) => e.score), [120, 110, 100, 90, 80, 70, 60, 50, 40, 30]);
  assert.deepEqual(localBests(), list);
  assert.deepEqual(Object.keys(list[0]), ['score', 'wave', 'kills', 'streak', 'at']);
  assert.ok(list[0].at >= before && list[0].at <= Date.now());
  assert.equal(JSON.parse(store.get(BESTS_KEY)).length, 10);
});

test('local bests survive rubbish in storage', () => {
  for (const rubbish of ['{not json', '{"a":1}', 'null', '[null,7,"x",{"score":"9"}]']) {
    store.set(BESTS_KEY, rubbish);
    assert.deepEqual(localBests(), [], rubbish);
    assert.equal(keepLocal({ score: 5, wave: 1, kills: 0, streak: 0 }).length, 1, rubbish);
    assert.equal(localBests().length, 1, rubbish);
  }
});

test('with no storage at all nothing throws', async () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  for (const broken of [undefined, full]) {
    setGlobal('localStorage', broken);
    assert.equal(keepLocal(GAME).length, 1);
    assert.ok(Array.isArray(localBests()));
    storeName('ACE');
    assert.equal(storedName(), '');
    const b = new Board(CFG);
    await b.post(GAME);
    assert.equal(b.sent, 'waiting');
  }
});

test("storedName returns '' for a stored name that is not allowed", () => {
  assert.equal(storedName(), '');
  storeName('ACE');
  assert.equal(store.get(NAME_KEY), 'ACE');
  assert.equal(storedName(), 'ACE');
  for (const bad of ['ace', '<b>', PROBE, 'ABCDEFGHIJK']) { store.set(NAME_KEY, bad); assert.equal(storedName(), '', bad); }
});

test('boardConfig takes the page setting, or a local stand-in on a developer machine only', () => {
  const params = new URLSearchParams('boardproject=demo-so&boardhost=http://127.0.0.1:9999');
  delete globalThis.window; delete globalThis.location;
  assert.equal(boardConfig(params), null);
  assert.equal(boardConfig(null), null);
  setGlobal('window', { SO_BOARD: CFG });
  setGlobal('location', { hostname: 'example.github.io' });
  assert.deepEqual(boardConfig(params), CFG);
  setGlobal('location', { hostname: 'localhost' });
  assert.deepEqual(boardConfig(params), { project: 'demo-so', collection: 'signal_officer_scores', host: 'http://127.0.0.1:9999' });
  setGlobal('location', { hostname: '127.0.0.1' });
  assert.equal(boardConfig(new URLSearchParams('boardproject=demo-so')).host, 'http://127.0.0.1:8787');
  setGlobal('window', {});
  assert.equal(boardConfig(new URLSearchParams('')), null);
});

test('scoreCap and plausible', () => {
  assert.equal(scoreCap(0, 1), 1100);
  assert.equal(scoreCap(31, 6), 700 * 31 + 50 * 6 * 7 + 1000);
  const ok = { score: 1, wave: 1, kills: 0, streak: 0 };
  assert.equal(plausible(ok), true);
  assert.equal(plausible({ ...ok, score: scoreCap(0, 1) }), true);
  assert.equal(plausible({ ...ok, score: scoreCap(0, 1) + 1 }), false);
  assert.equal(plausible({ score: 5000001, wave: 100, kills: 99999, streak: 0 }), false);
  assert.equal(plausible({ score: 5000000, wave: 100, kills: 99999, streak: 0 }), true);
  for (const bad of [{ streak: 1 }, { wave: 0 }, { wave: 1000 }, { kills: 100000 }, { kills: -1 }, { streak: -1 }, { score: 1.5 }, { score: 0 }, { score: '1' }, { wave: undefined }]) {
    assert.equal(plausible({ ...ok, ...bad }), false, JSON.stringify(bad));
  }
  assert.equal(plausible(null), false);
  assert.equal(plausible(GAME), true);
});

test('the board tells of each change: accepted at once, its place when that is known', async () => {
  serve(accepting(6, 43));
  const b = new Board(CFG), seen = [];
  b.onchange = () => seen.push([b.sent, b.rank, b.count]);
  await b.post(GAME);
  assert.deepEqual(seen, [['sending', 0, 0], ['sent', 0, 0], ['sent', 7, 43]]);
});
test('the board tells of a score that has to wait', async () => {
  const b = new Board(CFG), seen = [];
  b.onchange = () => seen.push(b.sent);
  await b.post(GAME);
  assert.deepEqual(seen, ['sending', 'waiting']);
});

// ---- a score offered while an earlier one is still being dealt with
const committed = () => calls.filter((c) => c.url.endsWith(':commit')).map((c) => c.body.writes[0].update.fields.name.stringValue);
const soon = () => new Promise((r) => setTimeout(r, 5));
// holds back the first request that `which` picks, until let go
function holdFirst(which) {
  const real = globalThis.fetch; let go, held = false;
  const gate = new Promise((r) => { go = r; });
  setGlobal('fetch', async (url, opt) => { if (!held && which(url)) { held = true; await gate; } return real(url, opt); });
  return go;
}
test("a score offered while the last one's place is being looked up is sent in the same run", async () => {
  serve(accepting(0, 2));
  const go = holdFirst((url) => url.endsWith(':runAggregationQuery'));
  const b = new Board(CFG);
  const first = b.post({ ...GAME, name: 'AB' }); await soon();
  assert.equal(b.sent, 'sent');
  const second = b.post({ ...GAME, name: 'CD' }); go(); await Promise.all([first, second]);
  assert.deepEqual(committed(), ['AB', 'CD']);
  assert.equal(b.who, 'CD'); assert.equal(b.sent, 'sent'); assert.equal(b.rank, 1);
  assert.deepEqual(b.queue, []); assert.equal(b.flushing, null);
});
test('two scores offered in quick succession with no connection: one more try, then both wait', async () => {
  const b = new Board(CFG);
  await Promise.all([b.post({ ...GAME, name: 'AB' }), b.post({ ...GAME, name: 'CD' })]);
  await soon();
  assert.deepEqual(committed(), ['AB', 'CD']); assert.equal(calls.length, 2, 'and no more on its own');
  assert.equal(b.sent, 'waiting');
  assert.deepEqual(b.queue.map((q) => q.name), ['CD', 'AB']);
});
test("the reply to an earlier name's score is not reported as the later one's", async () => {
  serve((url, body) => (url.endsWith(':commit') && body.writes[0].update.fields.name.stringValue === 'CD' ? [503, {}] : accepting()(url, body)));
  const go = holdFirst((url) => url.endsWith(':commit'));
  const b = new Board(CFG), seen = [];
  const first = b.post({ ...GAME, name: 'AB' }); const second = b.post({ ...GAME, name: 'CD' });
  b.onchange = () => seen.push(b.sent); go(); await Promise.all([first, second]);
  assert.ok(!seen.includes('sent'), seen.join()); assert.equal(b.sent, 'waiting'); assert.equal(b.best, 0);
});
test('a listener that throws does not stop the score from being sent', async () => {
  serve(accepting(6, 43));
  const b = new Board(CFG); let told = 0;
  b.onchange = () => { told++; throw new Error('the page fell over'); };
  await assert.doesNotReject(async () => b.post(GAME));
  assert.deepEqual(committed(), ['ACE']); assert.equal(b.sent, 'sent'); assert.equal(b.rank, 7);
  assert.deepEqual(b.queue, []); assert.equal(told, 3);
});
test("a score accepted after another name's has gone ahead of it in the queue is not sent twice", async () => {
  serve(accepting(0, 2));
  const go = holdFirst((url) => url.endsWith(':commit'));
  const b = new Board(CFG);
  const first = b.post({ ...GAME, name: 'AB' }); await soon();
  const second = b.post({ ...GAME, name: 'CD' }); go(); await Promise.all([first, second]);
  assert.deepEqual(committed(), ['AB', 'CD']);
  assert.deepEqual(b.queue, []); assert.deepEqual(JSON.parse(store.get(QUEUE_KEY)).queue, []);
  assert.equal(b.who, 'CD'); assert.equal(b.sent, 'sent');
});
// (wave 0, not 1: no game reached it, so plausible() turns the row away and it is shown here but never offered to the board)
test('hand-edited local bests are shown as whole numbers, never below 0, and never offered', () => {
  store.set(BESTS_KEY, '[{"score":5,"wave":"x","kills":null,"streak":-3,"at":"q"}]');
  assert.deepEqual(localBests(), [{ score: 5, wave: 0, kills: 0, streak: 0, at: 0 }]);
  assert.equal(localBests().some(plausible), false);
});
test('a local best whose score is not a whole number above 0 is dropped', () => {
  store.set(BESTS_KEY, '[{"score":0},{"score":-4},{"score":1.5},{"score":"9"},{"score":7,"wave":2,"kills":1,"streak":1,"at":9}]');
  assert.deepEqual(localBests(), [{ score: 7, wave: 2, kills: 1, streak: 1, at: 9 }]);
});
