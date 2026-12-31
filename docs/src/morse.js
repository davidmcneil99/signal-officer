// Pure morse logic: no DOM, no three.js. Unit tested in tests/morse.test.mjs.

export const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..',
};

export function encode(word) {
  return [...word.toUpperCase()].map((ch) => MORSE[ch]);
}

// Turns key down / key up times into dits and dahs.
export class Keyer {
  constructor({ ditMax = 190 } = {}) {
    this.ditMax = ditMax;
    this.isDown = false;
    this.downAt = 0;
  }
  down(t) {
    if (this.isDown) return false; // keyboard auto-repeat
    this.isDown = true;
    this.downAt = t;
    return true;
  }
  up(t) {
    if (!this.isDown) return null;
    this.isDown = false;
    return t - this.downAt < this.ditMax ? '.' : '-';
  }
  held(t) {
    return this.isDown ? t - this.downAt : 0;
  }
}

// Matches a stream of dits and dahs against the commands carried by live enemies.
export class Signaller {
  constructor({ letterGap = 600 } = {}) {
    this.letterGap = letterGap;
    this.targets = [];
    this.buffer = '';
    this.lockedId = null;
    this.progress = 0;
    this.lastSymbolAt = 0;
  }

  get locked() {
    return this.targets.find((t) => t.id === this.lockedId) || null;
  }

  setTargets(list) {
    this.targets = list.map((t) => ({ ...t, word: t.word.toUpperCase() }));
    if (this.lockedId !== null && !this.locked) {
      const id = this.lockedId;
      this.cancel();
      return [{ type: 'lost', id }];
    }
    return [];
  }

  cancel() {
    this.buffer = '';
    this.lockedId = null;
    this.progress = 0;
  }

  symbol(sym, t) {
    this.lastSymbolAt = t;
    this.buffer += sym;
    const evs = [{ type: 'symbol', symbol: sym, buffer: this.buffer }];
    const target = this.locked;
    if (target) {
      const want = MORSE[target.word[this.progress]];
      if (!want.startsWith(this.buffer)) return evs.concat(this.#error('wrong'));
      if (want === this.buffer) evs.push(...this.#letter(target));
      return evs;
    }
    const firsts = this.targets.map((x) => MORSE[x.word[0]]);
    if (!firsts.some((c) => c.startsWith(this.buffer))) return evs.concat(this.#error('nomatch'));
    const exact = firsts.includes(this.buffer);
    const longer = firsts.some((c) => c !== this.buffer && c.startsWith(this.buffer));
    if (exact && !longer) evs.push(...this.#lockNearest());
    return evs;
  }

  // While a first letter is being keyed: the targets that still match, and the one that would be taken
  // if the operator stopped now (the nearest of those whose first letter is exactly what has been keyed).
  preview() {
    if (this.lockedId !== null || !this.buffer) return { match: [], pick: null };
    const match = this.targets.filter((x) => MORSE[x.word[0]].startsWith(this.buffer));
    const exact = match.filter((x) => MORSE[x.word[0]] === this.buffer);
    return { match: match.map((x) => x.id), pick: exact.length ? exact.reduce((a, b) => (b.dist < a.dist ? b : a)).id : null };
  }

  // Call every frame. Commits an ambiguous first letter once the operator pauses.
  tick(t) {
    if (this.lockedId !== null || !this.buffer) return [];
    if (t - this.lastSymbolAt < this.letterGap) return [];
    const exact = this.targets.some((x) => MORSE[x.word[0]] === this.buffer);
    return exact ? this.#lockNearest() : this.#error('timeout');
  }

  #error(reason) {
    const buffer = this.buffer;
    this.buffer = '';
    return [{ type: 'error', reason, buffer }];
  }

  #lockNearest() {
    const hits = this.targets.filter((x) => MORSE[x.word[0]] === this.buffer);
    const target = hits.reduce((a, b) => (b.dist < a.dist ? b : a));
    this.lockedId = target.id;
    this.progress = 0;
    return [{ type: 'lock', id: target.id }, ...this.#letter(target)];
  }

  #letter(target) {
    const index = this.progress;
    const evs = [{ type: 'letter', id: target.id, letter: target.word[index], index }];
    this.buffer = '';
    this.progress += 1;
    if (this.progress >= target.word.length) {
      evs.push({ type: 'complete', id: target.id, word: target.word });
      this.targets = this.targets.filter((x) => x.id !== target.id);
      this.lockedId = null;
      this.progress = 0;
    }
    return evs;
  }
}
