// WebAudio 합성 사운드: V6 터보 하이브리드 엔진, 타이어, 바람, 연석, 충돌, 주변 차량(도플러/패닝), 신호등 비프
import { clamp, lerp } from './util.js';

export class Sound {
  constructor() { this.ctx = null; this.ok = false; this.muted = false; this.vol = 0.8; this.cam = 0; this.others = []; this.t = 0; }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    const master = this.master = ctx.createGain(); master.gain.value = this.muted ? 0 : this.vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000;
    master.connect(this.lp); this.lp.connect(comp); comp.connect(ctx.destination);
    // 노이즈 버퍼
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); let b0 = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.97 * b0 + 0.03 * w; d[i] = w * 0.6 + b0 * 3; }
    this.noiseBuf = nb;
    this._engine(); this._env(); this.ok = true;
  }

  _noise(type, freq, q = 1) {
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master); src.start(0, Math.random()); return { src, f, g };
  }

  _engine() {
    const ctx = this.ctx, e = this.eng = {};
    const bus = e.bus = ctx.createGain(); bus.gain.value = 0;
    const sh = e.shaper = ctx.createWaveShaper(); const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.3) * 0.9; } sh.curve = curve; sh.oversample = '2x';
    const lp = e.lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 0.9;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
    e.osc = []; e.gains = [];
    const harm = [[1, 'sawtooth', 0.55], [2, 'sawtooth', 0.38], [3, 'square', 0.22], [4, 'sawtooth', 0.2], [6, 'square', 0.1], [0.5, 'triangle', 0.28]];
    for (const [h, type, gv] of harm) { const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); g.gain.value = gv; o.connect(g); g.connect(sh); o.start(); e.osc.push({ o, h }); e.gains.push(g); }
    sh.connect(lp); lp.connect(hp); hp.connect(bus); bus.connect(this.master);
    // 터빈/MGU-H 휘파람
    const wh = e.whine = ctx.createOscillator(); wh.type = 'sine'; const wg = e.whineG = ctx.createGain(); wg.gain.value = 0; wh.connect(wg); wg.connect(this.master); wh.start();
    // 흡기/배기 노이즈 + 팝(백파이어)
    e.air = this._noise('bandpass', 1400, 0.6); e.pop = this._noise('bandpass', 500, 1.2);
    // 기어 변속 쾅
    e.shiftT = 0;
  }
  _env() {
    this.wind = this._noise('bandpass', 700, 0.5); this.tire = this._noise('bandpass', 2400, 4.5); this.tire2 = this._noise('bandpass', 3300, 6);
    this.rumble = this._noise('lowpass', 160, 0.8); this.gravel = this._noise('lowpass', 1500, 0.7); this.rain = this._noise('highpass', 3500, 0.4); this.crowd = this._noise('lowpass', 520, 0.5);
  }

  setCam(mode) { this.cam = mode; }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05); }
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol, this.ctx.currentTime, 0.05); return this.muted; }
  suspend(on) { if (!this.ctx) return; on ? this.ctx.suspend() : this.ctx.resume(); }

  // 매 프레임: s = {rpm, thr, speed, skid, kerb, off, wet, gear, brake, cam, bov, crowd}
  update(dt, s) {
    if (!this.ok) return; const ctx = this.ctx, now = ctx.currentTime, e = this.eng; this.t += dt;
    const tc = (p, v, tau = 0.04) => p.setTargetAtTime(v, now, tau);
    const rpm = clamp(s.rpm, 3500, 15200), thr = s.thr, f0 = rpm / 60 * 3;           // V6: 회전당 3번 폭발
    const inCar = this.cam === 2 || this.cam === 3;
    e.osc.forEach(({ o, h }) => tc(o.frequency, f0 * h, 0.02));
    const load = 0.28 + thr * 0.72;
    const rn = (rpm - 3500) / 11700;
    tc(e.bus.gain, (0.22 + 0.36 * load) * (0.4 + rn * 0.6) * (inCar ? 0.8 : 1), 0.05);
    tc(e.lp.frequency, (1100 + rn * 4200 + thr * 2400) * (inCar ? 0.8 : 1), 0.06);
    // 하모닉 밸런스: 고회전 + 스로틀에서 고음 성분 강화
    e.gains[1].gain.setTargetAtTime(0.25 + thr * 0.2 + rn * 0.15, now, 0.05); e.gains[3].gain.setTargetAtTime(0.08 + thr * 0.2, now, 0.05);
    tc(e.whine.frequency, 2400 + rn * 4800, 0.03); tc(e.whineG.gain, (0.012 + 0.03 * thr) * (0.3 + rn), 0.05);
    tc(e.air.g.gain, 0.04 + 0.08 * thr * rn, 0.06); tc(e.air.f.frequency, 900 + rn * 2500, 0.06);
    // 변속 시 잠깐 끊김, 감속 시 팝
    if (s.shift) { e.bus.gain.setTargetAtTime(0.05, now, 0.008); e.pop.g.gain.setValueAtTime(0.4 * rn, now); e.pop.g.gain.setTargetAtTime(0, now + 0.02, 0.05); }
    if (s.lift && rpm > 8500) { e.pop.g.gain.setValueAtTime(0.18 + Math.random() * 0.2, now); e.pop.f.frequency.setValueAtTime(300 + Math.random() * 500, now); e.pop.g.gain.setTargetAtTime(0, now + 0.03, 0.04); }
    // 바람/타이어/연석/잔디/비/관중
    const v = s.speed;
    tc(this.wind.g.gain, Math.pow(clamp(v / 95, 0, 1), 2) * (inCar ? 0.34 : 0.14), 0.12); tc(this.wind.f.frequency, 350 + v * 9, 0.1);
    const sk = clamp(s.skid, 0, 1) * (v > 6 ? 1 : 0);
    tc(this.tire.g.gain, sk * 0.22, 0.04); tc(this.tire.f.frequency, 1700 + v * 8 + sk * 400, 0.05);
    tc(this.tire2.g.gain, sk * sk * 0.14, 0.04); tc(this.tire2.f.frequency, 2800 + v * 6, 0.05);
    tc(this.rumble.g.gain, (s.kerb > 0 ? 0.28 : 0) * clamp(v / 60, 0.2, 1), 0.03); tc(this.rumble.f.frequency, 90 + v * 1.2, 0.05);
    tc(this.gravel.g.gain, s.off ? 0.28 * clamp(v / 40, 0.1, 1) : 0, 0.06);
    tc(this.rain.g.gain, s.wet * (inCar ? 0.06 : 0.1) + (s.wet > 0.3 ? 0.01 : 0), 0.3);
    tc(this.crowd.g.gain, (s.crowd || 0) * 0.1 + 0.015, 0.4);
    // 칵핏 카메라: 저역이 두껍고 약간 먹먹
    this.lp.frequency.setTargetAtTime(inCar ? 9000 : 16000, now, 0.2);
    // 주변 차량
    this._others(dt, s.others || [], s);
  }

  _others(dt, list, s) {
    const ctx = this.ctx, now = ctx.currentTime;
    while (this.others.length < 4) {
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; const g = ctx.createGain(); g.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500; const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const mix = ctx.createGain(); mix.gain.value = 0.5; o1.connect(lp); const g2 = ctx.createGain(); g2.gain.value = 0.3; o2.connect(g2); g2.connect(lp); lp.connect(g); if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master); o1.start(); o2.start();
      this.others.push({ o1, o2, g, lp, pan });
    }
    for (let i = 0; i < this.others.length; i++) {
      const slot = this.others[i], c = list[i];
      if (!c) { slot.g.gain.setTargetAtTime(0, now, 0.08); continue; }
      const dop = 1 - clamp(c.radial / 343, -0.12, 0.12);               // 접근 시 음정 상승
      const f0 = clamp(c.rpm, 5000, 15000) / 60 * 3 * dop;
      slot.o1.frequency.setTargetAtTime(f0, now, 0.03); slot.o2.frequency.setTargetAtTime(f0 * 2, now, 0.03);
      const att = 1 / (1 + Math.pow(c.dist / 22, 1.6));
      slot.g.gain.setTargetAtTime(att * 0.16 * (0.4 + c.thr * 0.6), now, 0.05); slot.lp.frequency.setTargetAtTime(700 + 2400 * att, now, 0.08);
      if (slot.pan) slot.pan.pan.setTargetAtTime(clamp(c.pan, -1, 1), now, 0.05);
    }
  }

  // ---- 효과음 ----
  beep(freq = 880, dur = 0.16, gain = 0.16, type = 'sine') {
    if (!this.ok) return; const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  lightBeep(n) { this.beep(520 + n * 40, 0.22, 0.14, 'triangle'); }
  go() { this.beep(1040, 0.5, 0.18, 'triangle'); }
  radio() { this.beep(1900, 0.05, 0.05, 'square'); setTimeout(() => this.beep(1500, 0.05, 0.04, 'square'), 70); }
  lap(good) { this.beep(good ? 1320 : 990, 0.12, 0.1, 'sine'); setTimeout(() => this.beep(good ? 1760 : 990, 0.18, 0.1, 'sine'), 110); }
  drsOpen() { this.beep(1300, 0.06, 0.07, 'square'); }
  impact(f) {
    if (!this.ok || f < 0.8) return; const ctx = this.ctx, t = ctx.currentTime, k = clamp(f / 30, 0.05, 1);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 800 + k * 2500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5 * k + 0.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35 + k * 0.4);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + 0.9);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.3); og.gain.setValueAtTime(0.5 * k + 0.1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.4);
  }
  clunk() { this.impact(6); }
  boost() {
    if (!this.ok) return; const ctx = this.ctx, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1; bp.frequency.setValueAtTime(450, t); bp.frequency.exponentialRampToValueAtTime(5200, t + 0.7);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.38, t + 0.14); g.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + 1.05);
    this.beep(660, 0.12, 0.08, 'triangle'); setTimeout(() => this.beep(990, 0.18, 0.08, 'triangle'), 90);
  }
  pickup() { this.beep(1320, 0.06, 0.06, 'sine'); setTimeout(() => this.beep(1760, 0.1, 0.06, 'sine'), 60); }
}
