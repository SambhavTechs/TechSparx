// Every sound is made in code: steps that suit the ground, wind, rain, engine and
// the click of a relay. Nothing plays until the person has clicked or pressed a key.
const GROUND = {
  mud: { low: 130, high: 900, body: 0.5, grit: 0.35, length: 0.17, squelch: 1 },
  dirt: { low: 110, high: 1700, body: 0.45, grit: 0.5, length: 0.12 },
  grass: { low: 90, high: 3600, body: 0.22, grit: 0.45, length: 0.15 },
  concrete: { low: 170, high: 3000, body: 0.5, grit: 0.3, length: 0.07 },
  metal: { low: 240, high: 4200, body: 0.4, grit: 0.2, length: 0.09, ring: [421, 873, 1390] },
  water: { low: 200, high: 2400, body: 0.25, grit: 0.7, length: 0.24, squelch: 0.6 },
};
export class Foley {
  constructor() {
    this.on = true; this.ctx = null; this.off = new AbortController();
    for (const t of ['pointerdown', 'keydown']) globalThis.addEventListener?.(t, () => this.start(), { signal: this.off.signal });
  }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!Ctx) return;
    const c = (this.ctx = new Ctx()); this.out = c.createGain(); this.out.gain.value = this.on ? 0.7 : 0;
    const limit = c.createDynamicsCompressor(); this.out.connect(limit).connect(c.destination);
    const n = c.sampleRate * 2, buf = (this.noise = c.createBuffer(1, n, c.sampleRate)), d = buf.getChannelData(0); let brown = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; brown = (brown + 0.02 * w) / 1.02; d[i] = w * 0.5 + brown * 1.5; }
    const bed = (type, f, q) => { const src = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain(); src.buffer = buf; src.loop = true; flt.type = type; flt.frequency.value = f; flt.Q.value = q; g.gain.value = 0; src.connect(flt).connect(g).connect(this.out); src.start(0, Math.random()); return { src, flt, g }; };
    this.windBed = bed('bandpass', 320, 0.8); this.rainBed = bed('highpass', 1900, 0.4);
    document.addEventListener('visibilitychange', () => (document.hidden ? c.suspend() : c.resume()), { signal: this.off.signal });
  }
  mute(quiet) { this.on = !quiet; if (this.out) this.out.gain.setTargetAtTime(quiet ? 0 : 0.7, this.ctx.currentTime, 0.05); }
  hiss(at, length, freq, gain, type = 'bandpass', q = 0.9) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, at + length); src.connect(f).connect(g).connect(this.out); src.start(at, Math.random() * 1.5, length + 0.05); return f;
  }
  tone(at, length, from, to, gain, type = 'sine') { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, at + length); o.connect(g).connect(this.out); o.start(at); o.stop(at + length + 0.02); }
  /** Heel, then ball of the foot, a little different each time. */
  step(ground = 'dirt', force = 1) {
    if (!this.ctx || !this.on) return; const k = GROUND[ground] ?? GROUND.dirt, t = this.ctx.currentTime + 0.002, r = 0.9 + Math.random() * 0.2, v = Math.min(1.2, 0.45 + force * 0.2);
    this.tone(t, 0.07, k.low * r, k.low * 0.45, k.body * v * 0.6); this.hiss(t, k.length, k.high * r, k.grit * v * 0.45); this.hiss(t + 0.07 / (0.6 + force * 0.4), k.length * 0.8, k.high * 1.25 * r, k.grit * v * 0.25);
    if (k.squelch) this.hiss(t + 0.03, 0.16, 420, 0.24 * k.squelch * v, 'lowpass', 7).frequency.exponentialRampToValueAtTime(1500, t + 0.17);
    for (const f of k.ring ?? []) this.tone(t, 0.32, f * r, f * r * 0.995, 0.035 * v);
  }
  ambient(wind, rain) { if (!this.ctx) return; const t = this.ctx.currentTime, gust = wind * (0.7 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.31)); this.windBed.g.gain.setTargetAtTime(gust * 0.16, t, 0.4); this.windBed.flt.frequency.setTargetAtTime(220 + gust * 420, t, 0.5); this.rainBed.g.gain.setTargetAtTime(rain * 0.13, t, 0.6); }
  /** Relay or switch: the contact, then the bounce. */
  relay(closing = true) { if (!this.ctx || !this.on) return; const t = this.ctx.currentTime; for (const [d, g] of closing ? [[0, 0.3], [0.011, 0.12], [0.019, 0.05]] : [[0, 0.2], [0.008, 0.06]]) { this.hiss(t + d, 0.018, 3400, g, 'bandpass', 2.5); this.tone(t + d, 0.03, 950, 500, g * 0.35, 'triangle'); } }
  thud(force = 1) { if (!this.ctx || !this.on) return; const t = this.ctx.currentTime; this.tone(t, 0.2, 100, 38, Math.min(0.8, 0.3 * force)); this.hiss(t, 0.14, 500, Math.min(0.4, 0.15 * force), 'lowpass'); }
  spark() { if (!this.ctx || !this.on) return; const t = this.ctx.currentTime; for (let i = 0; i < 4; i++) this.hiss(t + Math.random() * 0.12, 0.02, 5200, 0.3, 'highpass'); }
  silence() { this.ambient(0, 0); }
  dispose() { this.off.abort(); this.ctx?.close(); this.ctx = null; }
}
export const groundSounds = Object.keys(GROUND);
