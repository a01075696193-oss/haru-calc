// The mixer: own engine, rivals with Doppler, crowd, garage and cockpit ambience, effects, radio and music.
// Everything hangs off one AudioContext; loops run on their own clock and only their levels and pitches are steered.
const B = 'assets/snd/', clamp = (x, a, b) => x < a ? a : x > b ? b : x, SM = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, rnd = (a, b) => a + Math.random() * (b - a), PI = Math.PI;
// per scene: ext = low-pass over everything outside the helmet, rv = room (0 none, 1 garage, 2 outdoors), mus = music level and low-pass, air = breathing
const SCN = {
  title: { ext: 20000, rv: 2, wet: .10, beds: { crowd: .16 }, mus: [.80, 20000], air: 0 },
  car: { ext: 560, rv: 0, wet: 0, beds: { car: .62 }, mus: [.34, 2400], air: 0 },
  paddock: { ext: 20000, rv: 2, wet: .16, beds: { walla: .34 }, mus: [.20, 260], air: 0 },
  garage: { ext: 7000, rv: 1, wet: .30, beds: { room: .34, walla: .16 }, mus: [.05, 220], air: 0 },
  helmet: { ext: 1500, rv: 1, wet: .14, beds: { room: .24, walla: .10 }, mus: [0, 220], air: .55 },
  cockpit: { ext: 2000, rv: 1, wet: .10, beds: { room: .15, walla: .06 }, mus: [0, 220], air: .42 },
  race: { ext: 7200, rv: 0, wet: 0, beds: {}, mus: [0, 220], air: .15 },
  done: { ext: 20000, rv: 2, wet: .12, beds: { crowd: .30 }, mus: [.55, 20000], air: 0 },
};
// name -> [variants, level, bus, pitch spread]
const FX = { dooropen: [0, .9, 'fx', .02], step: [6, .30, 'fx', .07], roar: [3, .85, 'ext', .04], flash: [3, .26, 'ext', .12], slap: [0, .62, 'fx', .08], cloth: [4, .50, 'fx', .06], helmet: [0, .95, 'fx', 0], visor: [0, .85, 'fx', .02], stepon: [0, .75, 'fx', .04], seat: [0, .85, 'fx', .03], belt: [0, .75, 'fx', .03], belt2: [0, .70, 'fx', .03], lock: [0, .95, 'fx', 0], boot: [0, .34, 'fx', 0], starter: [0, .55, 'ext', 0], fire: [0, .95, 'eng', .02], blanket: [0, .70, 'ext', .04], lift: [0, .95, 'fx', .03], launch: [0, .42, 'eng', .03], beep: [0, .50, 'ui', 0], go: [0, .55, 'ui', 0], up: [0, .42, 'eng', .05], down: [2, .46, 'eng', .06], ersOn: [0, .42, 'eng', .02], ersOff: [0, .26, 'eng', .02], click: [0, .55, 'ui', .03], stop: [0, .70, 'fx', .03], gunOff: [0, .62, 'ext', .03], gunOn: [0, .62, 'ext', .03], jack: [0, .80, 'ext', .04], drop: [0, .95, 'fx', .02], heart: [0, .9, 'ui', .02], rad0: [0, .30, 'voice', 0], rad1: [0, .24, 'voice', 0], whoosh: [0, .5, 'ext', .08], breath: [2, .5, 'ui', .05] };
const LP = ['a', 'b', 'c', 'd', 'e'];
import { grab } from './pack.js';
export class Snd {
  constructor() { this.ok = false; this.v = { vol: .9, voice: 1, music: 1, crowd: 0 }; this.sc = 'title'; this.bf = {}; this.beds = {}; this.cheer = 0; this.boost = 0; this.ld = 0; this.rv = []; this.t0 = 0; this.air = 0; this.hb = 0; this.until = 0; this.vc = {}; }
  // ---- loading ---------------------------------------------------------------------------------
  async load() {
    try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; this.init(new C({ latencyHint: 'interactive' })); } catch { return; }
    const ix = this.ix = await grab(B + 'index.json'), get = f => grab(B + f, 'arrayBuffer'); const [e, f, b, v] = await Promise.all([get('engine.wav'), get('fx.mp3'), get('beds.mp3'), get('voice.mp3')]); this.raw = { voice: v }; this.pcm(e); this.ok = true;
    const one = (buf, q) => this.decode(buf.slice(q[0], q[0] + q[1])); const jobs = [...Object.entries(ix.fx).map(([k, q]) => async () => { this.bf[k] = await one(f, q); }), ...Object.entries(ix.bed).map(([k, q]) => async () => { this.bf['bed_' + k] = await one(b, q); })];
    await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) try { await j(); } catch (x) { console.warn('sound', x); } })); get('music.mp3').then(m => this.decode(m)).then(m => { this.bf.bed_theme = m; this.scene(this.sc); }).catch(() => { }); this.scene(this.sc);
  }
  decode(a) { return new Promise((ok, no) => { const p = this.cx.decodeAudioData(a, ok, no); p && p.catch && p.catch(no); }); }
  pcm(a) { const d = new DataView(a); let p = 12, o = 0; while (p < d.byteLength - 8) { const id = d.getUint32(p, false), n = d.getUint32(p + 4, true); if (id === 0x64617461) { o = p + 8; break; } p += 8 + n + (n & 1); } const s = new Int16Array(a.slice(o)); for (const k in this.ix.eng) { const [i, n] = this.ix.eng[k], b = this.cx.createBuffer(1, n, 32000), c = b.getChannelData(0); for (let j = 0; j < n; j++) c[j] = s[i + j] / 32768; this.bf['eng_' + k] = b; } }
  init(cx) {
    this.cx = cx; const G = (v, to) => { const g = cx.createGain(); g.gain.value = v; to && g.connect(to); return g; }, Q = (type, f, q, to) => { const b = cx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; to && b.connect(to); return b; }; this.G = G; this.Q = Q;
    this.master = G(this.v.vol, null); const lim = cx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 12; lim.attack.value = .003; lim.release.value = .20; this.master.connect(lim); lim.connect(cx.destination);
    this.duck = G(1, this.master); this.extF = Q('lowpass', 20000, .4, this.duck); this.bus = { eng: G(1, this.duck), ext: G(1, this.extF), fx: G(1, this.master), ui: G(1, this.master), mus: G(1, this.duck), voice: G(1, this.master), riv: G(1, this.extF) };
    this.musF = Q('lowpass', 20000, .5, this.bus.mus); this.send = G(0, null); this.conv = cx.createConvolver(); this.wet = G(1, this.master); this.send.connect(this.conv); this.conv.connect(this.wet); this.bus.fx.connect(this.send); this.ir = [null, this.room(.55, 900, 6500), this.room(.9, 300, 3800, .05)];
    // radio: narrow band and a little overdrive
    const sh = cx.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) { const x = i / 128 - 1; cv[i] = Math.tanh(x * 3.2) / Math.tanh(3.2); } sh.curve = cv; this.rad = Q('highpass', 430, .8); const l1 = Q('lowpass', 3100, .9), pk = Q('peaking', 1700, .8); pk.gain.value = 5; this.rad.connect(pk); pk.connect(sh); sh.connect(l1); l1.connect(G(.62, this.bus.voice));
    const n = cx.createBuffer(1, cx.sampleRate * 2.7 | 0, cx.sampleRate), c = n.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; this.noise = n;
  }
  room(t, lo, hi, pre = .004) { const cx = this.cx, r = cx.sampleRate, b = cx.createBuffer(2, r * (t + pre) | 0, r), p = pre * r | 0; for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); let a = 0, h = 0; const ka = 1 - Math.exp(-2 * PI * hi / r), kh = 1 - Math.exp(-2 * PI * lo / r); for (let i = p; i < d.length; i++) { a += ((Math.random() * 2 - 1) * Math.exp(-(i - p) / r / t * 5.5) - a) * ka; h += (a - h) * kh; d[i] = a - h; } } return b; }
  wake() { if (!this.live) this.unlock(); else if (this.cx && this.cx.state !== 'running') this.cx.resume().catch(() => { }); } // phones may silence us after a call or a locked screen
  unlock() { const c = this.cx; if (!c) return; try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { } if (c.state !== 'running' && c.resume) c.resume().catch(() => { }); this.live = true; if (!this.kick) { this.kick = 1; const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 64, 22050); s.connect(c.destination); s.start(); } this.scene(this.sc); }
  get now() { return this.cx.currentTime; }
  suspend(on) { const c = this.cx; if (!c) return; (on ? c.suspend() : this.live ? c.resume() : Promise.resolve()).catch(() => { }); }
  set(k, v) { if (k === 'crowd') { this.v.crowd = v; this.crowdBeds(); return; } this.v[k] = v === true ? 1 : v === false ? 0 : v; if (!this.cx) return; if (k === 'vol') this.to(this.master.gain, this.v.vol, .05); if (k === 'voice') this.to(this.bus.voice.gain, this.v.voice, .05); if (k === 'music') this.scene(this.sc); }
  to(p, v, tc = .03) { if (Math.abs((p._v ?? 1e9) - v) < 1e-4) return; p._v = v; p.setTargetAtTime(v, this.now, tc); }
  // ---- loops -----------------------------------------------------------------------------------
  loop(buf, out, { rate = 1, len = 0, at = 0, pan = null } = {}) { const s = this.cx.createBufferSource(), g = this.G(0, out); s.buffer = buf; s.loop = true; if (len) { s.loopStart = .12; s.loopEnd = .12 + len; } s.playbackRate.value = rate; s.connect(g); s.start(0, len ? .12 + at * len : 0); return { s, g, v: 0 }; }
  bed(k, v, tc = .4, rate) { // start on demand, stop after it has been silent for a while
    let b = this.beds[k]; if (!b) { const buf = this.bf['bed_' + k]; if (!buf || v < .002 || !this.live) return; const len = k === 'theme' ? this.ix.music.theme[2] : buf.duration - .35; b = this.beds[k] = this.loop(buf, k === 'theme' ? this.musF : ['skid', 'scrape', 'kerb', 'room', 'car'].includes(k) ? this.bus.eng : this.bus.ext, { len, at: k === 'theme' ? 0 : Math.random() }); }
    this.to(b.g.gain, v, tc); if (rate) this.to(b.s.playbackRate, rate, .04); if (v >= .002) b.q = 0; else if (!b.q) b.q = this.now + tc * 6 + .5; else if (this.now > b.q) { b.s.stop(); b.g.disconnect(); delete this.beds[k]; }
  }
  crowdBeds() { const S = SCN[this.sc], c = this.sc === 'car' ? this.v.crowd * .9 : this.sc === 'race' ? this.v.crowd : this.sc === 'title' || this.sc === 'done' ? 1 : this.v.crowd * .55; this.bed('crowd', (S.beds.crowd || 0) + (this.sc === 'title' || this.sc === 'done' ? 0 : c * .55), .35); this.bed('cheer', Math.min(1, this.cheer * .75 + (this.sc === 'paddock' ? this.v.crowd * .30 : 0)), .30); }
  scene(n) {
    this.sc = n; const S = SCN[n]; if (!S || !this.cx || !this.live) return; this.to(this.extF.frequency, S.ext, .18); for (const k of ['car', 'walla', 'room']) this.bed(k, S.beds[k] || 0, .35); this.bed('theme', S.mus[0] * this.v.music, n === 'race' || n === 'car' ? .5 : .8); this.to(this.musF.frequency, S.mus[1], .35);
    if (S.rv && this.conv.buffer !== this.ir[S.rv]) this.conv.buffer = this.ir[S.rv]; this.to(this.send.gain, S.wet, .1); if (n !== 'race') { this.bed('skid', 0, .1); this.bed('scrape', 0, .1); this.bed('kerb', 0, .05); } this.crowdBeds();
  }
  stopAll() { this.engine(0, 0, 0); this.riv0(); for (const k in this.beds) this.bed(k, 0, .1); this.cheer = 0; }
  // ---- one-shots ---------------------------------------------------------------------------------
  play(n, f = 1, o) {
    if (!this.live || !this.ok) return; const cx = this.cx; let k = n, g = 1, pan = 0, rate = 1, at = this.now, d = FX[n];
    if (n === 'launch0') { k = 'launch'; d = FX.launch; g = .45; rate = .8; } else if (n === 'hit') { k = f < .16 ? 'hit0' : f < .46 ? 'hit1' : 'hit2'; d = [0, .55 + .45 * f, 'fx', .06]; f = 1; this.surge(f * .25); } else if (n === 'wall') { k = f < .32 ? 'wall0' : 'wall1'; d = [0, .5 + .5 * f, 'fx', .05]; f = 1; }
    else if (n === 'fw') { k = 'fw' + (Math.random() * 3 | 0); d = [0, rnd(.30, .55), 'ext', .12]; at += rnd(.15, .45); pan = rnd(-.7, .7); f = 1; } else if (n === 'finish') { this.surge(1.25, 9); this.play('roar', 1); return; } else if (n === 'flash') { pan = rnd(-.8, .8); } else if (n === 'roar') this.surge(.9, 5);
    if (!d) return; if (d[0]) k = n + (Math.random() * d[0] | 0); if (k === 'gunOff') k = 'gun0'; if (k === 'gunOn') k = 'gun1'; if (o && o.dur) rate = clamp(.46 / o.dur, .7, 1.7); if (o && o.pan != null) pan = o.pan; const b = this.bf[k]; if (!b) return;
    const s = cx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate * (1 + rnd(-1, 1) * d[3]); const a = this.G(d[1] * f * g, this.bus[d[2]]); if (pan && cx.createStereoPanner) { const p = cx.createStereoPanner(); p.pan.value = pan; s.connect(p); p.connect(a); } else s.connect(a); s.start(at); return s;
  }
  surge(a, hold = 2.5) { this.cheer = Math.max(this.cheer, Math.min(1.2, a)); this.chT = Math.max(this.chT || 0, this.now + hold); }
  say(id, radio) {
    const q = this.ix && this.ix.voice[id]; if (!q || !this.live || !this.v.voice || !this.cx) return 0; const t = this.now + (radio ? .10 : .02), d = q[2]; this.until = t + d; if (this.cur) { try { this.cur.g.gain.setTargetAtTime(0, this.now, .02); this.cur.s.stop(this.now + .12); } catch { } this.cur = null; }
    const go = b => { this.vc[id] = b; const late = this.now - t, s = this.cx.createBufferSource(), g = this.G(radio ? 1 : .95, radio ? this.rad : this.bus.voice); if (!radio) g.connect(this.send); s.buffer = b; s.connect(g); s.start(Math.max(t, this.now)); this.cur = { s, g }; if (radio) { this.play('rad0'); setTimeout(() => this.sc === 'race' && this.play('rad1'), Math.max(0, (d + .12 - Math.max(0, late)) * 1000)); } this.duck.gain.cancelScheduledValues(this.now); this.duck.gain.setTargetAtTime(radio ? .50 : .62, this.now, .06); this.duck.gain.setTargetAtTime(1, t + d, .22); };
    if (this.vc[id]) go(this.vc[id]); else this.decode(this.raw.voice.slice(q[0], q[0] + q[1])).then(go).catch(() => { }); return d + (radio ? .1 : 0);
  }
  // ---- own engine ---------------------------------------------------------------------------------
  engine(rpm, thr, on, ex = {}) {
    if (!this.cx || !this.live || !this.ok) return; const X = this.eg; if (!on) { if (X) { this.to(X.out.gain, 0, .12); if (!X.q) X.q = this.now + .9; else if (this.now > X.q) { for (const k in X.L) X.L[k].s.stop(); X.lfo.stop(); X.out.disconnect(); this.eg = null; } } return; }
    const E = X || this.build(); E.q = 0; const r = clamp(rpm, 1800, 12600), v = ex.v || 0, R = E.R; this.ld += ((ex.cut ? .1 : thr) - this.ld) * .45; const ld = this.ld; let i = 0; while (i < 3 && r > R[i + 1]) i++; const u = clamp((r - R[i]) / (R[i + 1] - R[i]), 0, 1), lv = (.34 + .66 * Math.pow(r / 12000, 1.1)), gl = Math.sqrt(ld) * lv, go = Math.sqrt(1 - ld) * lv * .55;
    for (let j = 0; j < 5; j++) { const w = j === i ? Math.cos(u * PI / 2) : j === i + 1 ? Math.sin(u * PI / 2) : 0; for (const [t, g] of [['L', gl], ['O', go]]) { const n = E.L[t + LP[j]]; this.to(n.g.gain, w * g, .018); if (w > .001) this.to(n.s.playbackRate, r / R[j], .014); } }
    this.boost += ((thr > .4 ? SM(4500, 9500, r) : 0) - this.boost) * (thr > .4 ? .05 : .16); this.to(E.L.tur.g.gain, this.boost * .085, .05); this.to(E.L.tur.s.playbackRate, .55 + .75 * this.boost, .06);
    this.to(E.L.gea.g.gain, (.018 + .075 * clamp(v / 90, 0, 1)) * (1.35 - ld * .6), .05); this.to(E.L.gea.s.playbackRate, .25 + v / 95 * 1.55, .05); const ers = ex.ers ? 1 : 0, hv = ex.brk > .2 && v > 12 ? 1 : 0; this.to(E.L.mgu.g.gain, ers * .13 + hv * .06, .05); this.to(E.L.mgu.s.playbackRate, ers ? .8 + v / 95 * .9 : .3 + v / 95 * .9, .07); this.to(E.dep.gain, ex.lim ? .42 : 0, .03);
    this.to(E.out.gain, (ex.vol ?? 1) * .92, .06);
  }
  build() { const cx = this.cx, out = this.G(0, this.bus.eng), L = {}, R = LP.map(k => this.ix.eng['L' + k][2]); const am = this.G(1, out), lfo = cx.createOscillator(), dep = this.G(0, am.gain); lfo.type = 'square'; lfo.frequency.value = 15; lfo.connect(dep); lfo.start(); for (const t of ['L', 'O']) for (const k of LP) L[t + k] = this.loop(this.bf['eng_' + t + k], am); for (const k of ['tur', 'gea', 'mgu']) L[k] = this.loop(this.bf['eng_' + k], out); this.boost = 0; return this.eg = { out, L, R, lfo, dep }; }
  // wind and tyres: one noise loop through two filters
  wind(v, tow) { const k = clamp(v / 95, 0, 1); let w = this.wd; if (!w) { if (k < .05) return; const s = this.cx.createBufferSource(); s.buffer = this.noise; s.loop = true; const a = this.Q('lowpass', 300, .3, null), b = this.Q('bandpass', 1100, .5, null), ga = this.G(0, this.bus.eng), gb = this.G(0, this.bus.eng); s.connect(a); a.connect(ga); s.connect(b); b.connect(gb); s.start(); w = this.wd = { s, a, b, ga, gb }; } const buf = tow > .2 ? 1 + .35 * Math.sin(this.now * 23) * tow : 1; this.to(w.a.frequency, 150 + 620 * k, .1); this.to(w.ga.gain, .34 * k * k * (1 - .35 * tow) * buf, .05); this.to(w.b.frequency, 700 + 900 * k, .1); this.to(w.gb.gain, .11 * k * k * k * (1 - .5 * tow), .06); if (k < .02) { if (!w.q) w.q = this.now + 1.5; else if (this.now > w.q) { w.s.stop(); w.ga.disconnect(); w.gb.disconnect(); this.wd = null; } } else w.q = 0; }
  // ---- the nearest rivals, panned and Doppler-shifted ------------------------------------------------
  riv0() { for (const r of this.rv) { r.s.stop(this.now + .2); this.to(r.g.gain, 0, .05); } this.rv = []; }
  rivals(R, dt) {
    const m = R.me, cs = Math.cos(m.yaw), sn = Math.sin(m.yaw), N = []; for (const c of R.cars) { if (c.me) continue; const dx = c.x - m.x, dz = c.z - m.z, d = Math.hypot(dx, dz); const o = c._d ?? d; c._vr = (c._vr ?? 0) + ((dt > 0 ? (d - o) / dt : 0) - (c._vr ?? 0)) * .25; c._d = d; if (d < 110) N.push([d, c, (dx * cs - dz * sn) / Math.max(d, 1), (-dx * sn - dz * cs) / Math.max(d, 1)]); } N.sort((a, b) => a[0] - b[0]); N.length = Math.min(N.length, 4);
    for (const r of this.rv) { r.c = null; } for (const e of N) { const r = this.rv.find(r => r.o === e[1]); if (r) { r.c = e; } } for (const e of N) { if (this.rv.some(r => r.c === e)) continue; let r = this.rv.find(r => !r.c); if (!r) { const s = this.cx.createBufferSource(), f = this.Q('lowpass', 3000, .5, null), p = this.cx.createStereoPanner ? this.cx.createStereoPanner() : this.G(1), g = this.G(0, this.bus.riv); s.buffer = this.bf.eng_Ld; s.loop = true; s.connect(f); f.connect(p); p.connect(g); s.start(0, Math.random() * .8); r = { s, f, p, g }; this.rv.push(r); } r.o = e[1]; r.c = e; }
    for (const r of this.rv) { if (!r.c) { this.to(r.g.gain, 0, .12); continue; } const [d, c, side, ahead] = r.c, rp = c.rpm || (c.v < 2 ? (R.state === 'lights' ? 9300 : 4400) : 7600 + 4400 * ((c.v / 95 * 7.3) % 1)), on = c.brk > .1 ? .35 : 1; this.to(r.s.playbackRate, clamp(rp / 10600 * 340 / (340 + clamp(c._vr, -90, 90)), .35, 1.7), .05); this.to(r.g.gain, .85 * on * Math.min(1, 5.5 / (d + 2.2)) * (.72 + .28 * ahead), .05); this.to(r.f.frequency, 900 + 6200 * Math.exp(-d / 40) * (ahead > 0 ? 1 : .6), .08); if (r.p.pan) this.to(r.p.pan, clamp(side * .85, -.85, .85), .05); }
  }
  // ---- called every frame while driving -----------------------------------------------------------
  race(R, dt) {
    if (!this.cx || !this.live || !this.ok) return; if (this.now - (this.rt || -1) < .012) return; const el = Math.min(.1, this.now - (this.rt || this.now - .016)); this.rt = this.now; const c = R.me, v = c.v, still = R.state === 'grid' || R.state === 'lights', thr = still ? (R.state === 'lights' ? .55 + .25 * Math.sin(this.now * 9) : .05) : c.pit === 2 ? .12 : c.fin ? .25 : c.thr ?? 1;
    this.engine(c.rpm, clamp(thr * (1 - (c.brk || 0)), 0, 1), 1, { v, ers: c.ers, brk: c.brk, cut: c.shiftT > 0, lim: c.lim && c.pit !== 2 }); this.wind(v, c.tow || 0); this.rivals(R, el);
    this.bed('skid', clamp((c.slip || 0) * 1.1 - .18, 0, 1) * SM(6, 24, v) * .34, .06, .86 + .2 * clamp(c.slip || 0, 0, 1)); this.bed('scrape', clamp(c.scr || 0, 0, 1) * SM(2, 20, v) * .62, .05, .8 + v / 160); this.bed('kerb', c.kerb ? .55 * SM(3, 16, v) : 0, .02, clamp(v / 15, .6, 3.6));
    // crowd: louder next to a grandstand, more so at low speed; the surge follows events
    const L = this.L, st = this.stands || []; let k = .05; for (const [s, h, , rows] of st) { let d = Math.abs(c.s - s); if (L) d = Math.min(d, L - d); d = Math.max(0, d - h); k += Math.exp(-d * d / 3600) * rows / 14; } this.v.crowd = clamp(k, 0, 1.15) * (1 - .30 * SM(20, 80, v)) * (still ? .9 : .62); if (this.now > (this.chT || 0)) this.cheer *= Math.exp(-el / 1.6); this.crowdBeds();
    if (still && this.now > this.hb) { this.hb = this.now + (R.state === 'lights' ? .50 : .62); this.play('heart', R.state === 'lights' ? 1 : .7); }
  }
  tick(dt) { // breathing inside the helmet, and the crowd settling down outside the race
    if (!this.cx || !this.live || !this.ok) return; const S = SCN[this.sc] || SCN.title; if (S.air && this.now > this.air) { this.ex = !this.ex; this.play2(this.ex ? 'breath1' : 'breath0', S.air * rnd(.75, 1.05)); this.air = this.now + (this.ex ? rnd(1.5, 2.0) : rnd(1.05, 1.3)) * (this.sc === 'race' ? .78 : 1); } if (this.sc !== 'race' && this.cheer > .002) { if (this.now > (this.chT || 0)) this.cheer *= Math.exp(-dt / 1.6); this.crowdBeds(); } if (this.sc !== 'race' && this.rv.length) this.riv0(); if (this.sc !== 'race' && this.wd) this.wind(0, 0); for (const k in this.beds) { const b = this.beds[k]; if (b.q && this.now > b.q) this.bed(k, 0); }
  }
  play2(k, g) { const b = this.bf[k]; if (!b) return; const s = this.cx.createBufferSource(); s.buffer = b; s.playbackRate.value = rnd(.95, 1.06); s.connect(this.G(g, this.bus.ui)); s.start(); }
}
