// Keying a call sign for the leaderboard: free morse on the one key, where a pause ends each letter.
// Pure logic: no DOM and no clock. The caller passes the time in milliseconds. Unit tested in tests/callsign.test.mjs.
import { MORSE } from './morse.js';
import { cleanName, nameOk } from './board.js';

export const LETTER_GAP = 1200, MAX = 10;

const LETTERS = new Map(Object.entries(MORSE).map(([ch, code]) => [code, ch]));
const LONGEST = Math.max(...Object.values(MORSE).map((code) => code.length));

export class CallSign {
  constructor({ text = '' } = {}) {
    this.mode = 'key';      // 'key' | 'type'
    this.text = cleanName(text);
    this.code = '';         // marks of the letter being keyed
    this.last = '';         // the letter added most recently by keying (the chart lights it)
    this.isDown = false;
    this.markAt = 0;        // when the last mark was made: the pause runs from here
  }

  // the key went down: the pause stops running
  down() { this.isDown = true; }

  // '.' or '-', on key up
  mark(sym, t) {
    this.isDown = false;
    this.markAt = t;
    this.code += sym;
    return this.code.length > LONGEST ? [this.#bad()] : [];
  }

  tick(t) {
    if (this.isDown || !this.code || t - this.markAt < LETTER_GAP) return [];
    const ch = LETTERS.get(this.code);
    if (!ch) return [this.#bad()];
    this.code = '';
    if (this.text.length >= MAX) return [{ type: 'full' }];
    this.text += ch;
    this.last = ch;
    return [{ type: 'letter', ch }];
  }

  // 1 to 0: how much of the pause is left
  left(t) {
    if (this.isDown) return 1;
    if (!this.code) return 0;
    return Math.min(1, Math.max(0, 1 - (t - this.markAt) / LETTER_GAP));
  }

  // clears a half-keyed letter if there is one, otherwise removes the last character
  rub() {
    if (this.code) { this.code = ''; return 'code'; }
    if (!this.text) return null;
    this.text = this.text.slice(0, -1);
    this.last = '';
    return 'letter';
  }

  setMode(m) {
    this.mode = m;
    this.code = '';
    this.isDown = false;
  }

  typed(str) {
    this.text = cleanName(str);
    this.last = '';
    return this.text;
  }

  // the text without a trailing space
  value() { return this.text.trimEnd(); }

  ok() { return nameOk(this.value()); }

  #bad() {
    const code = this.code;
    this.code = '';
    return { type: 'bad', code };
  }
}
