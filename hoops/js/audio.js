// Synthesized sound effects (WebAudio): bounce, swish, rim, board, squeak, whistle, crowd.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(this.ctx.destination);
    // simple room reverb
    this.verb = this.ctx.createConvolver(); this.verb.buffer = this.impulse(1.6, 3); const vg = this.ctx.createGain(); vg.gain.value = 0.25;
    this.verb.connect(vg); vg.connect(this.master);
    this.noiseBuf = this.makeNoise(2);
    this.crowdGain = this.ctx.createGain(); this.crowdGain.gain.value = 0; this.crowdGain.connect(this.master);
    const src = this.ctx.createBufferSource(); src.buffer = this.makeNoise(4, true); src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.5;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    src.connect(bp); bp.connect(lp); lp.connect(this.crowdGain); src.start();
  }
  setAmbience(level, indoor) { this.indoor = indoor; if (this.crowdGain) this.crowdGain.gain.setTargetAtTime(this.muted ? 0 : level, this.ctx.currentTime, 0.4); }
  makeNoise(sec, pink) {
    const n = this.ctx.sampleRate * sec, b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = pink ? (l * 0.97 + w * 0.03) : w; d[i] = pink ? l * 6 * (0.75 + 0.25 * Math.sin(i / this.ctx.sampleRate * (2 + c))) : w; } }
    return b;
  }
  impulse(sec, decay) {
    const n = this.ctx.sampleRate * sec, b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay; }
    return b;
  }
  out(g, wet = 0.3) { g.connect(this.master); if (wet > 0) { const w = this.ctx.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verb); } }
  env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  vol(v) { return this.muted ? 0.00001 : v; }

  bounce(strength = 1, dist = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = this.vol(Math.min(1, 0.35 + strength * 0.12) / Math.max(1, dist * 0.35));
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    const g = this.ctx.createGain(); this.env(g, t, 0.002, v, 0.16); o.connect(g); this.out(g, this.indoor ? 0.5 : 0.15); o.start(t); o.stop(t + 0.2);
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
    const g2 = this.ctx.createGain(); this.env(g2, t, 0.001, v * 0.5, 0.05); n.connect(f); f.connect(g2); this.out(g2, 0.3); n.start(t, Math.random()); n.stop(t + 0.08);
  }
  swish(clean = true) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    // net "chhh" (filtered noise sweep) + soft snap
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(6500, t); f.frequency.exponentialRampToValueAtTime(2200, t + 0.35);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(this.vol(clean ? 0.9 : 0.6), t + 0.03); g.gain.exponentialRampToValueAtTime(this.vol(0.25), t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    n.connect(f); f.connect(g); this.out(g, 0.35); n.start(t, Math.random()); n.stop(t + 0.5);
    const n2 = this.ctx.createBufferSource(); n2.buffer = this.noiseBuf; const f2 = this.ctx.createBiquadFilter(); f2.type = 'highpass'; f2.frequency.value = 9000;
    const g2 = this.ctx.createGain(); this.env(g2, t + 0.01, 0.005, this.vol(0.35), 0.18); n2.connect(f2); f2.connect(g2); this.out(g2, 0.2); n2.start(t, Math.random()); n2.stop(t + 0.3);
    if (clean) { // satisfying low "whump" of the net catching
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95, t + 0.04); o.frequency.exponentialRampToValueAtTime(60, t + 0.2);
      const g3 = this.ctx.createGain(); this.env(g3, t + 0.04, 0.01, this.vol(0.35), 0.2); o.connect(g3); this.out(g3, 0.2); o.start(t); o.stop(t + 0.35);
    }
  }
  rim(strength = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = this.vol(Math.min(0.8, 0.25 + strength * 0.12));
    for (const [fr, dec] of [[520, 0.5], [1310, 0.35], [2270, 0.25], [3150, 0.18]]) {
      const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fr * (0.98 + Math.random() * 0.04);
      const g = this.ctx.createGain(); this.env(g, t, 0.001, v / (fr / 520), dec); o.connect(g); this.out(g, 0.4); o.start(t); o.stop(t + dec + 0.05);
    }
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; const g = this.ctx.createGain(); this.env(g, t, 0.001, v * 0.6, 0.03); n.connect(g); this.out(g, 0.2); n.start(t, Math.random()); n.stop(t + 0.05);
  }
  board(strength = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = this.vol(Math.min(0.9, 0.3 + strength * 0.1));
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.15);
    const g = this.ctx.createGain(); this.env(g, t, 0.001, v, 0.22); o.connect(g); this.out(g, 0.45); o.start(t); o.stop(t + 0.3);
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500;
    const g2 = this.ctx.createGain(); this.env(g2, t, 0.001, v * 0.7, 0.06); n.connect(f); f.connect(g2); this.out(g2, 0.3); n.start(t, Math.random()); n.stop(t + 0.1);
  }
  squeak() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sawtooth'; const f0 = 1800 + Math.random() * 900;
    o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (1.15 + Math.random() * 0.2), t + 0.09);
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 3;
    const g = this.ctx.createGain(); this.env(g, t, 0.01, this.vol(0.07), 0.09); o.connect(bp); bp.connect(g); this.out(g, 0.5); o.start(t); o.stop(t + 0.14);
  }
  whistle() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2900; const lfo = this.ctx.createOscillator(); lfo.frequency.value = 38; const lg = this.ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(o.frequency);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(this.vol(0.22), t + 0.02); g.gain.setValueAtTime(this.vol(0.22), t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g); this.out(g, 0.4); o.start(t); lfo.start(t); o.stop(t + 0.5); lfo.stop(t + 0.5);
  }
  cheer(level = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.35;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(this.vol(0.32 * level), t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    n.connect(f); f.connect(g); this.out(g, 0.5); n.start(t); n.stop(t + 2.5);
  }
  ooh() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(380, t + 1);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(this.vol(0.25), t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    n.connect(f); f.connect(g); this.out(g, 0.5); n.start(t); n.stop(t + 1.3);
  }
  click() { if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.ctx.createOscillator(); o.frequency.value = 880; const g = this.ctx.createGain(); this.env(g, t, 0.002, this.vol(0.08), 0.05); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.08); }
  perfectChime() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    [1046, 1568].forEach((f, i) => { const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = this.ctx.createGain(); this.env(g, t + i * 0.06, 0.005, this.vol(0.12), 0.35); o.connect(g); this.out(g, 0.3); o.start(t); o.stop(t + 0.6); });
  }
}
