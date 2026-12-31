// The shared leaderboard: the best arcade score of everyone who plays the same copy of the game.
//
// GitHub Pages can only hand out files, so the scores live in a small database beside it: Cloud Firestore, spoken
// to here over its plain web interface (no library). There are no accounts. A player signs with a call sign, and
// the board keeps one record for each name: that name's best game. A finished game is offered to the board, which
// takes it if the name is new or the score beats the one it holds. The database's own rules are the gatekeeper:
// a well-formed first score or a better one is accepted, everything else is refused.
//
// Where no board is set up (the private page, the phone app, a copy opened from disk) `on` is false and the game
// keeps only the ten best games on this device. A score that could not be sent, for want of a connection, waits in
// local storage and goes out the next time the game is opened or the board is looked at.
const KEEP = 'signal-officer.board.v1';
const BESTS = 'signal-officer.bests.v1';
const CALLSIGN = 'signal-officer.callsign.v1';
const COLLECTION = 'signal_officer_scores';
const VERSION = 1; // of the scoring rules: raised if they change, so old and new scores can be told apart
const TOP = 20;    // how many rows the board reads
// A name no player can take. The rules let anyone remove the row under it, so that a board can be checked end to
// end without leaving anything behind; the game never shows that row.
export const PROBE = 'ZZ PROBE';

// The most a game of so many kills that reached a given wave can score. From the arcade scoring in main.js: a
// destroyed word earns 10 a letter and at most 25 a letter times 3 (a streak of 20), so 85 a letter; the longest
// arcade word has 6 letters (TRENCH, CONVOY, BANDIT), so 510 a kill. K = 700 leaves well over the 100 to spare.
// Each wave's end earns 100 * wave (50 * wave * (wave + 1) in all), and 1000 covers letters of words never finished.
// The database's rules carry the same sum: change the two together.
const K = 700;
export function scoreCap(kills, wave) { return K * kills + 50 * wave * (wave + 1) + 1000; }

// the number checks the rules make, so that the game never offers what they would refuse
export function plausible(e) {
  if (!e) return false;
  const { score, wave, kills, streak } = e;
  return [score, wave, kills, streak].every(Number.isInteger)
    && wave >= 1 && wave <= 999 && kills >= 0 && kills <= 99999 && streak >= 0 && streak <= kills
    && score > 0 && score <= Math.min(5000000, scoreCap(kills, wave));
}

// names are capitals and digits, in words set apart by single spaces, ten characters at most (the rules check the same)
export function cleanName(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/ +/g, ' ').trimStart().slice(0, 10); }
export function nameOk(s) { return typeof s === 'string' && s.length <= 10 && /^[A-Z0-9]+( [A-Z0-9]+)*$/.test(s) && s !== PROBE; }

const num = (v) => ({ integerValue: String(Math.max(0, Math.round(v) || 0)) });
const readNum = (f) => (f ? +(f.integerValue !== undefined ? f.integerValue : f.doubleValue !== undefined ? f.doubleValue : 0) || 0 : 0);
const rowOf = (f) => ({ name: (f.name && f.name.stringValue) || '', score: readNum(f.score), wave: readNum(f.wave), kills: readNum(f.kills), streak: readNum(f.streak) });
const whole = (v) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

// local storage may be missing, full or hand-edited: reading gives null and writing does nothing
const load = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* ignore */ } };

export class Board {
  constructor(cfg) {
    this.cfg = cfg && cfg.project ? { ...cfg, host: cfg.host || 'https://firestore.googleapis.com', collection: cfg.collection || COLLECTION } : null;
    this.rows = null;      // [{ name, score, wave, kills, streak }], best first
    this.count = 0;        // how many names the board holds
    this.own = null;       // the player's own row and place when it lies below the rows read: { ...row, rank }
    this.status = 'idle';  // idle | loading | ready | error
    // What became of the last score offered, and under which name (`who`): none | sending | sent (it is the name's
    // best now) | kept (the board already holds a better one for the name) | waiting (it could not be sent, and is
    // kept for later) | refused
    this.who = ''; this.sent = 'none';
    this.rank = 0;         // the place of that name's best on the board (1 = first), once known
    this.best = 0;         // that name's best as the board holds it, once known
    this.dirty = false;    // something has been offered since the board was last read
    this.again = false;    // a score was offered while a run was going
    this.onchange = null;  // called, if set, each time `sent` or `rank` changes
    this.queue = [];
    const k = load(KEEP);
    if (k && Array.isArray(k.queue)) this.queue = k.queue.filter((q) => plausible(q) && nameOk(q.name)).slice(0, 8);
    if (k && Array.isArray(k.rows)) {
      this.rows = k.rows.filter((r) => r && nameOk(r.name)).map((r) => ({ name: r.name, score: whole(r.score), wave: whole(r.wave), kills: whole(r.kills), streak: whole(r.streak) }));
      this.count = whole(k.count);
    }
    if (this.on && this.queue.length) this.flush();
  }
  get on() { return !!this.cfg; }
  // (a page that fails to show the news must not stop the sending)
  tell() { try { if (this.onchange) this.onchange(); } catch (e) { /* ignore */ } }
  save() { keep(KEEP, JSON.stringify({ queue: this.queue, rows: (this.rows || []).slice(0, TOP), count: this.count })); }
  root() { return `projects/${this.cfg.project}/databases/${this.cfg.database || '(default)'}/documents`; }
  async call(path, body) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ctl ? setTimeout(() => ctl.abort(), 9000) : 0;
    try {
      const r = await fetch(`${this.cfg.host}/v1/${this.root()}${path}`, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: ctl ? ctl.signal : undefined, cache: 'no-store' });
      return { ok: r.ok, status: r.status, json: await r.json().catch(() => null) };
    } catch (e) { return { ok: false, status: 0, json: null }; } finally { if (timer) clearTimeout(timer); }
  }
  async tally(where) {
    const q = { from: [{ collectionId: this.cfg.collection }] }; if (where) q.where = where;
    const c = await this.call(':runAggregationQuery', { structuredAggregationQuery: { structuredQuery: q, aggregations: [{ alias: 'n', count: {} }] } });
    return c.ok && Array.isArray(c.json) && c.json[0] && c.json[0].result ? readNum(c.json[0].result.aggregateFields.n) : -1;
  }
  // the record the board holds under a name: { ok: the board answered, row: the record, or null if there is none }
  async held(name) {
    const r = await this.call(`/${this.cfg.collection}/${encodeURIComponent(name)}`);
    // (a reply that is not JSON, such as a hotel's sign-in page, is not an answer from the board)
    return { ok: (r.ok && !!r.json) || r.status === 404, row: r.ok && r.json && r.json.fields ? rowOf(r.json.fields) : null };
  }
  // where a score stands among the names: how many hold a better one, plus one (and how many names there are)
  async place(score) {
    const [above, all] = await Promise.all([this.tally({ fieldFilter: { field: { fieldPath: 'score' }, op: 'GREATER_THAN', value: num(score) } }), this.tally()]);
    if (all >= 0) this.count = all;
    return above >= 0 ? above + 1 : 0;
  }

  // ---- offering a finished game: { name, score, wave, kills, streak }
  post({ name, score, wave, kills, streak }) {
    const entry = { name, score, wave, kills, streak };
    if (!this.on || !plausible(entry) || !nameOk(name)) return Promise.resolve();
    // of several waiting under one name only the best needs to go; the name offered last goes first
    const i = this.queue.findIndex((q) => q.name === name), was = i >= 0 ? this.queue.splice(i, 1)[0] : null;
    this.queue.unshift(was && was.score > score ? was : entry);
    if (this.queue.length > 8) this.queue.pop();
    this.who = name; this.sent = 'sending'; this.rank = 0; this.best = 0; this.dirty = true; this.save(); this.tell();
    if (this.flushing) this.again = true; // the run that is going may be past sending by now
    return this.flush();
  }
  // Sends what is waiting. One run at a time: a call made while one is going joins it. The run makes another pass only
  // if a score was offered during the last one, so that with no connection it stops and does not go round by itself.
  flush() {
    if (!this.on) return Promise.resolve();
    if (!this.flushing) this.flushing = this.run();
    return this.flushing;
  }
  async run() {
    do { this.again = false; await this.send().catch(() => {}); } while (this.again && this.queue.length);
    this.flushing = null;
  }
  async send() {
    let shown = 0;
    while (this.queue.length) {
      const q = this.queue[0];
      const say = (sent, best) => { if (q.name !== this.who) return; /* only the name offered last is reported on */ this.sent = sent; if (best) this.best = shown = best; this.tell(); };
      const res = await this.call(':commit', { writes: [{
        update: { name: `${this.root()}/${this.cfg.collection}/${q.name}`, fields: { name: { stringValue: q.name }, score: num(q.score), wave: num(q.wave), kills: num(q.kills), streak: num(q.streak), v: num(VERSION) } },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
      }] });
      // (a better score for the same name may have taken this one's place in the queue while it was on its way:
      // then only the reply is noted, and the loop goes round again for the better one)
      // (and a score under another name may have gone ahead of it: it is taken out wherever it stands)
      const drop = () => { const i = this.queue.indexOf(q); if (i >= 0) this.queue.splice(i, 1); this.save(); };
      if (res.ok && res.json) { drop(); say('sent', q.score); continue; }
      if (res.status === 403) {
        // The rules said no. Most often the board already holds as good a score under this name; otherwise the
        // score is one it will never take. But a board that is closed altogether (not set up yet, its rules not
        // published) says no in the same way: what it holds under the name tells the two apart.
        const cur = await this.held(q.name);
        if (!cur.ok) { say('waiting'); break; }
        drop();
        if (cur.row && cur.row.score >= q.score) say('kept', cur.row.score); else say('refused');
        continue;
      }
      // a request the service cannot read will never be read: let it go. Anything else (no connection, no database
      // yet, a database of the wrong kind, the service busy or its daily allowance spent) is not a verdict: it waits.
      if (res.status === 400 && res.json && res.json.error && res.json.error.status === 'INVALID_ARGUMENT') { drop(); say('refused'); continue; }
      say('waiting'); break;
    }
    if (this.sent === 'sending' && this.queue.some((q) => q.name === this.who)) { this.sent = 'waiting'; this.tell(); } // (held up behind another)
    if (shown) { const r = await this.place(shown); if (this.best === shown) { this.rank = r; this.tell(); } }
  }

  // ---- reading the board (name: the player's own, to find their row if it lies below the ones read)
  async refresh(name, force) {
    if (!this.on || this.status === 'loading') return;
    if (!force && !this.dirty && this.status === 'ready' && Date.now() - (this.readAt || 0) < 30000) return;
    this.status = 'loading';
    try {
      await this.flush(); // what is on its way goes first, so that the board read after it holds it
      this.dirty = false;
      const res = await this.call(':runQuery', { structuredQuery: { from: [{ collectionId: this.cfg.collection }], orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }], limit: TOP } });
      if (!res.ok || !Array.isArray(res.json)) { this.status = 'error'; return; }
      const rows = [];
      for (const it of res.json) { const f = it.document && it.document.fields; if (!f) continue; const row = rowOf(f); if (nameOk(row.name)) rows.push(row); }
      this.rows = rows; this.own = null;
      const all = await this.tally(); this.count = all >= 0 ? all : rows.length;
      if (name && this.count > rows.length && !rows.some((r) => r.name === name)) { const cur = (await this.held(name)).row; if (cur) { const rank = await this.place(cur.score); if (rank) this.own = { ...cur, rank }; } }
      this.status = 'ready'; this.readAt = Date.now(); this.save();
    } catch (e) { this.status = 'error'; }
  }
}

// Which board, if any, this copy of the game uses. The website's builder writes window.SO_BOARD into the page; on a
// developer's own machine ?boardproject= and ?boardhost= point the game at a local stand-in instead.
export function boardConfig(params) {
  try {
    if (params && params.get('boardproject') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return { project: params.get('boardproject'), collection: COLLECTION, host: params.get('boardhost') || 'http://127.0.0.1:8787' };
    const c = typeof window !== 'undefined' && window.SO_BOARD; return c && c.project ? c : null;
  } catch (e) { return null; }
}

// ---- kept on this device, by every copy of the game: the ten best games, and the call sign last signed with
export function localBests() {
  const list = load(BESTS);
  return Array.isArray(list) ? list.filter((e) => e && Number.isInteger(e.score) && e.score > 0)
    .map((e) => ({ score: e.score, wave: whole(e.wave), kills: whole(e.kills), streak: whole(e.streak), at: whole(e.at) })).sort((a, b) => b.score - a.score).slice(0, 10) : [];
}
export function keepLocal({ score, wave, kills, streak }) {
  const list = [...localBests(), { score, wave, kills, streak, at: Date.now() }].sort((a, b) => b.score - a.score).slice(0, 10);
  keep(BESTS, JSON.stringify(list));
  return list;
}
export function storedName() {
  try { const n = localStorage.getItem(CALLSIGN); return nameOk(n) ? n : ''; } catch (e) { return ''; }
}
export function storeName(name) { keep(CALLSIGN, name); }
