// All sound is synthesised: sidetone, key clicks, guns, explosions, bell.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp); comp.connect(ctx.destination);
    // noise
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w; }
    this.noise = buf;
    const brown = ctx.createBuffer(1, len, ctx.sampleRate), bd = brown.getChannelData(0);
    b = 0;
    for (let i = 0; i < len; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = b * 3.5; }
    // sidetone
    this.tone = ctx.createOscillator(); this.tone.type = 'sine'; this.tone.frequency.value = 640;
    const t2 = ctx.createOscillator(); t2.type = 'triangle'; t2.frequency.value = 1280;
    const t2g = ctx.createGain(); t2g.gain.value = 0.12;
    this.toneGain = ctx.createGain(); this.toneGain.gain.value = 0;
    this.tone.connect(this.toneGain); t2.connect(t2g); t2g.connect(this.toneGain); this.toneGain.connect(this.master);
    this.tone.start(); t2.start();
    // room: low rumble of distant guns
    const room = ctx.createBufferSource(); room.buffer = brown; room.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
    const rg = ctx.createGain(); rg.gain.value = 0.16;
    room.connect(lp); lp.connect(rg); rg.connect(this.master); room.start();
    this.tick = 0;
  }

  sleep() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  wake() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02); }

  #burst({ dur = 0.3, freq = 800, q = 0.7, type = 'lowpass', gain = 0.5, attack = 0.002, sweep = 0, delay = 0 }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweep), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  #thump({ f0 = 130, f1 = 38, dur = 0.4, gain = 0.8, delay = 0, type = 'sine' }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  keyDown() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.toneGain.gain.cancelScheduledValues(t); this.toneGain.gain.setTargetAtTime(0.2, t, 0.004);
    this.#burst({ dur: 0.03, freq: 2600, type: 'bandpass', q: 1.5, gain: 0.5 });
    this.#thump({ f0: 190, f1: 90, dur: 0.05, gain: 0.3 });
  }
  keyUp() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.toneGain.gain.cancelScheduledValues(t); this.toneGain.gain.setTargetAtTime(0, t, 0.005);
    this.#burst({ dur: 0.025, freq: 3400, type: 'bandpass', q: 1.5, gain: 0.3 });
  }
  letter() { this.#burst({ dur: 0.05, freq: 1800, type: 'bandpass', q: 2, gain: 0.5 }); this.#thump({ f0: 320, f1: 160, dur: 0.06, gain: 0.25 }); }
  error() { this.#thump({ f0: 112, f1: 96, dur: 0.22, gain: 0.34, type: 'sawtooth' }); }
  bell() {
    const ctx = this.ctx; if (!ctx) return;
    [1760, 2637, 3520].forEach((f, i) => {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16 / (i + 1), t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9 - i * 0.2);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 1);
    });
  }
  gun(delay = 0) { this.#burst({ dur: 0.35, freq: 1400, sweep: 200, gain: 0.7, delay }); this.#thump({ f0: 150, f1: 42, dur: 0.3, gain: 0.8, delay }); }
  aa() { for (let i = 0; i < 5; i++) { this.#burst({ dur: 0.09, freq: 2200, sweep: 500, gain: 0.4, delay: i * 0.09 }); this.#thump({ f0: 220, f1: 90, dur: 0.07, gain: 0.35, delay: i * 0.09 }); } }
  torpedo() { this.#burst({ dur: 0.9, freq: 500, sweep: 2400, type: 'bandpass', q: 0.8, gain: 0.3, attack: 0.1 }); this.#thump({ f0: 90, f1: 60, dur: 0.2, gain: 0.4 }); }
  boom(scale = 1) { this.#burst({ dur: 0.9 * scale, freq: 900, sweep: 70, gain: 0.9 }); this.#thump({ f0: 110, f1: 28, dur: 0.7 * scale, gain: 1 }); this.#burst({ dur: 1.6, freq: 180, gain: 0.3, attack: 0.15 }); }
  splash() { this.#burst({ dur: 0.8, freq: 1200, sweep: 300, type: 'bandpass', q: 0.5, gain: 0.6, attack: 0.03 }); this.#thump({ f0: 80, f1: 34, dur: 0.5, gain: 0.8 }); }
  flakPop(delay = 0) { this.#burst({ dur: 0.18, freq: 700, sweep: 150, gain: 0.5, delay }); }
  alarm() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(380, t); o.frequency.linearRampToValueAtTime(620, t + 0.35); o.frequency.linearRampToValueAtTime(380, t + 0.7);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.linearRampToValueAtTime(0.0001, t + 0.75);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
    o.connect(f); f.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.8);
  }
  clockTick() { this.#burst({ dur: 0.012, freq: 5200, type: 'bandpass', q: 3, gain: 0.07 }); }
}
