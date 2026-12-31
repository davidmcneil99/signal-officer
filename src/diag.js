// Diagnostics: a small rolling log the player can save and send back. Pure logic, tested in tests/diag.test.mjs.

export class Diag {
  constructor({ max = 4000, now = () => Date.now(), sink = null } = {}) {
    this.max = max; this.now = now; this.sink = sink;
    this.t0 = now();
    this.lines = [];
  }
  log(tag, data) {
    let line = `+${((this.now() - this.t0) / 1000).toFixed(3)} ${tag}`;
    if (data !== undefined) {
      let s;
      try { s = JSON.stringify(data); } catch (e) { s = '[unserialisable: ' + e.message + ']'; }
      line += ' ' + s;
    }
    this.lines.push(line);
    if (this.lines.length > this.max) this.lines.splice(0, this.lines.length - this.max);
    if (this.sink) { try { this.sink(line); } catch (e) { /* the shell may be absent */ } }
    return line;
  }
  text() { return this.lines.join('\n') + '\n'; }
}

// base: brightness at each sample point before a press. frames: the same points on the frames that followed.
// Returns, per point, the change of largest size (signed), so a flash shows up as a big positive number.
export function flashDelta(base, frames) {
  return base.map((b, i) => {
    let best = 0;
    for (const f of frames) { const d = f[i] - b; if (Math.abs(d) > Math.abs(best)) best = d; }
    return best;
  });
}
