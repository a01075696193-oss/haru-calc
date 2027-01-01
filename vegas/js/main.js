// Boot, state machine, first-person camera, frame loop
import * as THREE from '../vendor/three.module.min.js';
import { Gfx } from './gfx.js';
import { G } from './mats.js';
import { setup } from './setup.js';
import { loadCars, PlayerCar, Rivals } from './car.js';
import { TEAMS } from './teams.js';
import { RU } from './wmats.js';
import { Race, PITL } from './race.js';
import { FX } from './fx.js';
import { Input, buzz } from './input.js';
import { HUD, fmt } from './hud.js';
import { Snd } from './audio.js';
import { LINES, WHO } from './lines.js';
import { progress } from './pack.js';
import { loadGarage, Garage, GAR } from './garage.js';
import { People } from './people.js';
import introMod from './intro.js';
import pitMod from './pit.js';
const $ = s => document.querySelector(s), clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t, SM = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const qs = new URLSearchParams(location.search), DBG = qs.has('dbg');
// ---- options ------------------------------------------------------------------------------
export const opt = { sens: 1, assist: 1, autoBrake: true, steer: 'drag', laps: 3, level: 1, grid: 10, comp: 1, quality: 'auto', shake: 1, vol: .9, voice: 1, music: 1, vib: true };
try { Object.assign(opt, JSON.parse(localStorage.getItem('harugp') || '{}')); } catch { }
for (const k of ['laps', 'assist', 'grid', 'level', 'comp']) if (qs.has(k)) opt[k] = +qs.get(k); if (qs.has('q')) opt.quality = qs.get('q');
const save = () => { try { localStorage.setItem('harugp', JSON.stringify(opt)); } catch { } };
try { const h = window.claude && window.claude.hot; if (h) { h.snapshot && h.snapshot(() => ({ opt })); h.ready && h.ready(d => { if (d && d.opt) Object.assign(opt, d.opt); }); } } catch { } // settings survive an update of the hosted page
const TIER = { high: { dpr: 2, scale: 1, msaa: 4, bloom: 5, far: 1, crowd: 1, probes: 30, probeSize: 64, mir: 2, near: 60 }, mid: { dpr: 1.5, scale: 1, msaa: 4, bloom: 5, far: .85, crowd: .72, probes: 24, probeSize: 64, mir: 3, near: 45 }, low: { dpr: 1.15, scale: 1, msaa: 2, bloom: 4, far: .62, crowd: .42, probes: 16, probeSize: 32, mir: 4, near: 32 } };
function autoTier() { let g = ''; try { const c = document.createElement('canvas').getContext('webgl2'), e = c && c.getExtension('WEBGL_debug_renderer_info'); g = c ? String(c.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : c.RENDERER)) : ''; c && c.getExtension('WEBGL_lose_context')?.loseContext(); } catch { } const m = navigator.deviceMemory || 4, a = +(/Adreno[^\d]*(\d{3})/.exec(g) || [])[1] || 0; if (/SwiftShader|llvmpipe/i.test(g)) return 'low'; if (a) return a >= 730 ? 'high' : a >= 630 ? 'mid' : 'low'; if (/Mali-G(7[1-9]|7[0-9]{2}|6[1-9][0-9])|Immortalis|Xclipse/i.test(g)) return /Immortalis|Xclipse|G7[1-9][0-9]/i.test(g) ? 'high' : 'mid'; if (/Mali|PowerVR/i.test(g)) return m >= 6 ? 'mid' : 'low'; if (/Apple/i.test(g)) return 'high'; return m >= 8 || !/Mobi|Android/i.test(navigator.userAgent) ? 'high' : 'mid'; }
// ---- globals --------------------------------------------------------------------------------
const root = $('#root'), hud = new HUD($('#ui')), inp = new Input(root), snd = new Snd(); let gfx, scene, cam, T, W, cars, car, riv, fx, R = null, tier, Q, mode = 'load', paused = false, now = 0, last = 0, crowd, gar, mods = {};
export const game = { get R() { return R; }, get mode() { return mode; }, opt, hud, inp, snd }; if (DBG) window.game = game;
const eyeL = new THREE.Vector3(0, .765, .02), head = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, p: 0, r: 0, vp: 0, vr: 0, look: 0, lx: 0, ly: 0, n: 0 }, tmp = new THREE.Vector3(), tq = new THREE.Quaternion(), te = new THREE.Euler(0, 0, 0, 'YXZ');
function layout() { const w = innerWidth, h = innerHeight, r = h > w; root.classList.toggle('rot', r); inp.rot = r; const W2 = r ? h : w, H2 = r ? w : h; hud.z = Math.max(.74, Math.min(1.3, H2 < 390 ? Math.min(1, H2 / 350) : H2 / 390, W2 / 740)); hud.el.style.zoom = hud.z; if (gfx) { gfx.size(W2, H2, devicePixelRatio || 1); gar && gar.resize(gfx.w, gfx.h); cam.aspect = W2 / H2; cam.updateProjectionMatrix(); if (W) W.gm.uniforms.uH.value = gfx.h; } }
// keep the screen on while something is playing (nobody touches the screen during the arrival)
let awake = null; async function stayAwake() { try { if (!awake && !document.hidden && navigator.wakeLock) { awake = await navigator.wakeLock.request('screen'); awake.addEventListener('release', () => { awake = null; }); } } catch { } }
for (const t of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(t, () => { if (!paused && !document.hidden) { snd.wake(); stayAwake(); } }, { capture: true, passive: true });
addEventListener('resize', () => { layout(); setTimeout(layout, 250); }); addEventListener('orientationchange', () => setTimeout(layout, 300)); document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mode === 'race') pause(); snd.suspend && snd.suspend(true); save(); } else if (!paused) snd.suspend && snd.suspend(false); last = 0; });
const say = (id, o = {}) => { const l = LINES[id]; if (!l) return; if (o.quiet && now < (say.until || 0)) return; const d = snd.say(id, l[0] === 'e' && mode === 'race'); say.until = now + (d || l[1].length * .13 + .6); if (l[0] === 'e' && mode === 'race') hud.radio(l[1], WHO.e, d ? d + .5 : 0); else hud.cap(l[1], WHO[l[0]], d ? d + .5 : 0); return d || l[1].length * .13 + .6; };
game.say = say;
// when something really breaks, say so and offer one big button
function trouble(msg) { if ($('.oops')) return; const e = document.createElement('div'); e.className = 'oops'; e.innerHTML = '<p></p><button class="B p">다시 열기</button>'; e.firstChild.textContent = msg; e.lastChild.addEventListener('pointerup', () => location.reload()); e.lastChild.addEventListener('click', () => location.reload()); root.append(e); }
// ---- boot -----------------------------------------------------------------------------------
async function boot() {
  const bar = $('#load .bar b'), lt = $('#load .lt'); let base = 0; const setB = v => { base = Math.max(base, v); bar.style.width = (base * 100).toFixed(1) + '%'; }; progress.cb = () => setB(.02 + .60 * progress.got / Math.max(progress.want, 14e6)); const tick = () => new Promise(r => setTimeout(r, 0));
  if (!document.createElement('canvas').getContext('webgl2')) { lt.textContent = '이 브라우저에서는 3D 화면을 켤 수 없어요. 크롬이나 사파리 최신 버전으로 열어 주세요.'; return; }
  tier = opt.quality === 'auto' ? autoTier() : opt.quality; try { if (opt.quality === 'auto' && sessionStorage.getItem('low')) tier = 'low'; } catch { } Q = { ...TIER[tier] }; if (qs.has('crowd')) Q.crowd = +qs.get('crowd'); if (qs.has('pr')) Q.probes = +qs.get('pr'); if (qs.has('dpr')) Q.dpr = +qs.get('dpr'); if (qs.has('mir')) Q.mir = +qs.get('mir'); if (qs.has('msaa')) Q.msaa = +qs.get('msaa'); Q.keep = DBG; Q.ldr = qs.has('ldr');
  gfx = new Gfx($('#c'), Q).check(); Q.type = gfx.type; game.gfx = gfx; $('#c').addEventListener('webglcontextlost', e => { e.preventDefault(); let n = 0; try { n = +sessionStorage.getItem('lost') || 0; sessionStorage.setItem('lost', n + 1); } catch { n = 9; } if (n < 2) { try { opt.quality === 'auto' && sessionStorage.setItem('low', 1); } catch { } location.reload(); } else trouble('화면이 멈췄어요. 다시 열어 주세요.'); }); scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(56, 2, .05, 3200); cam.rotation.order = 'YXZ'; layout();
  await Promise.all([...[['800 40px SX', 'P1'], ['600 40px SX', 'P1'], ['600 20px PR', '가'], ['800 20px PR', '가']].map(f => document.fonts.load(...f).catch(() => { }))]);
  const carsP = loadCars(), garP = loadGarage(), sndP = snd.load(); const S = await setup(gfx, scene, Q, async k => { lt.textContent = k < .3 ? '노면 까는 중' : k < .5 ? '관중석 세우는 중' : k < .9 ? '네온사인 켜는 중' : '관중 입장 중'; setB(.60 + .28 * k); await tick(); }); T = S.T; W = S.W; crowd = S.crowd; cars = await carsP; lt.textContent = '머신 조립 중'; setB(.92); await tick(); gar = new Garage(await garP, scene, Q); gar.resize(gfx.w, gfx.h);
  car = new PlayerCar(cars); scene.add(car.root); riv = new Rivals(cars, 20, scene); fx = new FX(scene); Object.assign(game, { scene, cam, T, W, car, riv, fx, crowd, Q, cars, layout, gar, G, people: new People(scene), mods }); RU.uLen.value = T.length; snd.L = T.length; snd.stands = W.stList; car.lcd.mode = 'run'; car.lcdU.value = 1.5; W.gm.uniforms.uH.value = gfx.h; mirrors(); car.root.visible = false; gar.probe(gfx.r, Q.probeSize > 40 ? 256 : 128); car.root.visible = true; for (const [n, f] of extra) { try { mods[n] = await f(game); } catch (e) { console.error(n, e); } }
  setB(.97); lt.textContent = '헤드라이트 점검 중'; await tick(); await gfx.warm(scene, cam).catch(e => console.error(e)); await sndP.catch(() => { }); applyOpt(); newRace(); idleCam(); await tick(); draw(); if (gfx.flat()) { gfx.plain(); layout(); draw(); gfx.blank = gfx.flat() ? 2 : 1; } setB(1); await tick(); $('#load').classList.add('out'); setTimeout(() => $('#load').remove(), 1000); title(); requestAnimationFrame(frame); if (!qs.has('nopre')) setTimeout(() => mods.intro && mods.intro.preload().catch(e => console.error(e)), 300); window.__ready = true;
}
const extra = []; export const addModule = (n, f) => extra.push([n, f]);
function applyOpt() { inp.sens = opt.sens; inp.mode = opt.steer; hud.tapMode(opt.steer === 'tap'); Input.haptics = opt.vib; snd.set('vol', opt.vol); snd.set('voice', opt.voice); snd.set('music', opt.music); if (R) { R.o.assist = opt.assist; R.o.autoBrake = opt.autoBrake; } }
// ---- flow -----------------------------------------------------------------------------------
function newRace() { R = new Race(T, { laps: opt.laps, assist: opt.assist, autoBrake: opt.autoBrake, level: opt.level, grid: opt.grid, comp: opt.comp, seed: qs.has('seed') ? +qs.get('seed') : (Date.now() % 1e6) }); for (const c of R.cars) { c.col = Rivals.colors(TEAMS[c.team]); c.y = 0; } resetCam(); st = { t: 0, pos: R.me.pos, posT: 0, posS: R.me.pos, radT: 0, seen: {} }; }
let st = {};
function title() { mode = 'title'; snd.stopAll(); snd.scene('title'); hud.show(false); hud.act(null); hud.skip(false); inp.drive = false; if (mods.title) mods.title.enter(); hud.title(m => { snd.unlock(); goFull(); if (m === 'set') { hud.close(); hud.settings(opt, () => { save(); applyOpt(); title(); }, k => { applyOpt(); if (k === 'quality') retier(); }); return; } hud.close(); if (mods.title) mods.title.leave(); if (m === 'full' && mods.intro) intro(); else quick(); }); }
function goFull() { try { const e = document.documentElement; if (!document.fullscreenElement && e.requestFullscreen && /Android/i.test(navigator.userAgent)) e.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => { })).catch(() => { }); } catch { } }
function retier() { const t = opt.quality === 'auto' ? autoTier() : opt.quality; Object.assign(Q, { dpr: TIER[t].dpr, bloom: TIER[t].bloom, far: TIER[t].far, mir: TIER[t].mir, near: TIER[t].near }); gfx.w = 0; Object.assign(dyn, { k: 1, cap: 1, st: 0, from: null, hold: 0, a: 16.7, cool: 90 }); gfx.scale = 1; layout(); }
function intro() { mode = 'intro'; hud.fade(1, .35); newRace(); setTimeout(async () => { try { await mods.intro.start(() => grid(true)); } catch (e) { console.error(e); grid(true); } hud.fade(0, .9); }, 420); }
function quick() { hud.close(); hud.fade(1, .3); setTimeout(() => { mods.intro && mods.intro.rest(); newRace(); grid(); hud.fade(0, .7); }, 340); }
function grid(keep) { if (!R || R.state !== 'grid') newRace(); mode = 'race'; paused = false; inp.reset(); inp.drive = true; hud.show(true); hud.act(null); hud.act2(null); hud.skip(false); hud.goBtn(false); for (const k of ['ers', 'brk', 'pit']) hud.$[k].classList.remove('hide'); hud.loc('LAS VEGAS NIGHT', `${R.laps}랩 · ${R.me.pos}번 그리드 출발`, 3.4); st.phase = 'grid'; st.pt = 0; car.lcd.mode = 'run'; car.root.visible = true; snd.scene('race'); mods.pit && mods.pit.load().catch(e => console.error(e)); }
function pause() { if (mode !== 'race' || paused) return; paused = true; inp.reset(); snd.suspend && snd.suspend(true); hud.pause(m => { if (m === 'set') { hud.settings(opt, () => { save(); applyOpt(); }, k => { applyOpt(); if (k === 'quality') retier(); }); return; } paused = false; last = 0; snd.suspend && snd.suspend(false); if (m === 'again') quick(); if (m === 'home') { newRace(); idleCam(); title(); } }); }
game.flow = { quick, title, grid, pause, intro };
// ---- controls -------------------------------------------------------------------------------
let ersLatch = 0, ersT = 0; inp.ind = (...a) => hud.ind(...a);
inp.press = (k) => {
  if (k === 'act' || k === 'act2' || k === 'skip') { buzz(12); mods.intro && mode === 'intro' && mods.intro.press(k); return; } if (mode !== 'race') return; if (k === 'pause') { pause(); return; } if (paused) return; const m = R.me;
  if (k === 'go') { R.in.go = 1; buzz(18); return; } if (k === 'ers') { buzz(14); if (ersLatch) { ersLatch = 0; ersT = -9; } else ersT = now; car.hands[0].p = 1; snd.play('click'); } if (k === 'brk') buzz(10);
  if (k === 'pit') { buzz(22); snd.play('click'); if (m.pit) return; if (m.pitReq) { R.cancelPit(); hud.comp(false); say('stay'); } else { const left = R.laps - m.lap; if (m.lap > R.laps - 0 || (m.lap === R.laps && T.delta(m.s, 0) > 0 && m.lap >= R.laps)) { hud.radio('마지막 랩이야. 이대로 끝까지 가자!'); return; } R.requestPit(left >= 4 ? 2 : left >= 2 ? 1 : 0); hud.comp(true, m.pitComp); st.compT = now + 6; say('box'); } }
  if (/^c\d$/.test(k)) { m.pitComp = +k[1]; hud.comp(true, m.pitComp); st.compT = now + 1.6; buzz(14); snd.play('click'); }
};
inp.release = k => { if (k === 'ers' && mode === 'race') { if (now - ersT < .28 && ersT > 0) ersLatch = 1; } };
inp.key = c => { if (c === 'Escape' || c === 'KeyP') pause(); if (c === 'KeyB') inp.press('pit'); if (c === 'Enter') { if (mode === 'intro') inp.press('act'); else R.in.go = 1; } };
// ---- race step --------------------------------------------------------------------------------
function raceStep(dt) {
  const m = R.me, I = R.in; st.t += dt; st.pt += dt; if (opt.steer === 'tap') { const l = inp.held('tl'), r = inp.held('tr'); inp.keys.ArrowLeft = l ? 1 : inp.kL || 0; inp.keys.ArrowRight = r ? 1 : inp.kR || 0; } inp.update(dt); I.steer = clamp(inp.steer, -1, 1); I.brake = inp.held('brk') || inp.keys.ArrowDown || inp.keys.KeyS ? 1 : 0; const eh = inp.held('ers') || inp.keys.Space || inp.keys.ShiftLeft; if (I.brake || m.soc < .02) ersLatch = 0; I.ers = eh || ersLatch ? 1 : 0;
  if (st.phase === 'grid' && st.pt > 2.6) { st.phase = 'lights'; R.begin(); hud.goBtn(true, false); say('grid'); } const n = Math.max(1, Math.ceil(dt / .0112)), h = dt / n; for (let i = 0; i < n; i++) { R.step(h); for (const [e, d] of R.ev) event(e, d); } W.startU.on.value = R.state === 'lights' ? R.lights : 0; hud.lights(R.state === 'lights' ? R.lights : 0, R.state === 'lights' || (R.state === 'race' && R.go < .9 && !R.launch)); if (R.state === 'race' && R.launch) I.go = 0;
  hud.update(R, now); if (st.compT && now > st.compT) { st.compT = 0; hud.comp(false); }
  // position story
  if (R.state === 'race' && R.go > 6) { if (m.pos !== st.posS) { if (m.pos !== st.pos) { st.pos = m.pos; st.posT = now; } else if (now - st.posT > 1.1) { const up = m.pos < st.posS; st.posS = m.pos; if (!m.pit && now > st.radT) { st.radT = now + 13; if (up) { if (m.pos === 1) say('lead', { quiet: 1 }); else say(Math.random() < .5 ? 'over1' : 'over2', { quiet: 1 }); } else say('lost', { quiet: 1 }); } } } else st.pos = m.pos; if (!st.seen.ers && R.go > 24 && m.soc > .8) { st.seen.ers = 1; say('ers', { quiet: 1 }); } }
  if (R.go > 3 && st.hint) { st.hint = 0; } hud.$.hint.classList.toggle('on', opt.steer !== 'tap' && !inp.sp && ((R.state === 'race' && R.go < 14 && !st.steered) || st.phase === 'grid')); if (inp.sp && Math.abs(inp.steer) > .2) st.steered = 1;
}
function event(e, d) {
  const m = R.me; switch (e) {
    case 'light': snd.play('beep'); buzz(12); break;
    case 'go': st.phase = 'race'; hud.goBtn(true, true); snd.play('go'); break;
    case 'launch': { hud.goBtn(false); buzz(40); if (d.jump) { say('jump'); hud.msg('너무 빨랐어요!', '', 1.3); } else { say(d.q >= 1 ? 'go1' : d.q >= .85 ? 'go2' : 'go3'); hud.msg(d.q >= 1 ? 'PERFECT START' : d.q >= .85 ? 'GOOD START' : 'GO!', d.t < .99 ? `반응 ${d.t.toFixed(3)}초` : '', 1.4); } snd.play('launch'); break; }
    case 'up': snd.play('up'); break; case 'down': snd.play('down'); break;
    case 'ers': snd.play(d ? 'ersOn' : 'ersOff'); if (d) buzz(25); break;
    case 'lap': if (d === R.laps && R.laps > 1) { say('last'); hud.msg('FINAL LAP', m.last ? fmt(m.last) : '', 2); } else if (d > 1) hud.msg('LAP ' + d, m.last ? fmt(m.last) : '', 1.6); break;
    case 'fl': if (d.me && m.lap > 2) { say('fl', { quiet: 1 }); } break;
    case 'worn': say(d === 1 ? 'worn1' : 'worn2'); buzz([40, 60, 40]); break;
    case 'pitIn': mods.pit && mods.pit.call(m.pitComp); hud.msg('PIT IN', '자동으로 들어갑니다', 1.8); inp.reset(); ersLatch = 0; break; case 'limiter': snd.play('click'); if (d) say('pitin'); break;
    case 'boxNear': mods.pit && mods.pit.ready(); break; case 'stop': mods.pit && mods.pit.go(d); snd.play('stop'); buzz(60); break;
    case 'release': { mods.pit && mods.pit.done(); hud.msg(d.toFixed(2) + '초', d < 2.3 ? '완벽한 스톱!' : '', 1.7); say(d < 2.4 ? 'out1' : 'out2'); buzz(50); break; } case 'pitOut': hud.msg('GO!', '조향이 다시 내 손에', 1.2); break;
    case 'hit': hitFx(d); break; case 'aihit': { const o = d; fx.spark(o.x, .3, o.z, 0, 1, 0, 10 + 30 * o.f, 1.4); if (o.f > .4) fx.debris(o.x, .4, o.z, 0, 2, 0, 5, [[.05, .05, .06]]); break; }
    case 'wall': { const c = R.me; shake(.35 + d.f * 1.3, d.sd * (.4 + d.f)); buzz(d.f > .3 ? [90, 30, 60] : 45); snd.play('wall', d.f); const o = T.at(c.s, c.d + d.sd * .95), v = c.v, fxs = -Math.sin(c.yaw) * v, fzs = -Math.cos(c.yaw) * v; fx.spark(o.x, .45, o.z, fxs * .5, 1.5, fzs * .5, 30 + 60 * d.f, 2.2); if (d.f > .25) { fx.debris(o.x, .5, o.z, fxs * .4, 3, fzs * .4, 10, [[.06, .06, .07], [.9, .9, .92], [1, .05, .25]]); fx.smoke(o.x, .5, o.z, fxs * .3, 1, fzs * .3, 4, 1.4); } if (d.f > .3 && now > (st.hitR || 0)) { st.hitR = now + 9; say(m.dmg > .3 ? 'hit2' : 'hit1'); } break; }
    case 'finish': finish(); break;
  }
}
function hitFx(d) { const m = R.me, o = d.o, f = d.f, vx = -Math.sin(m.yaw) * m.v, vz = -Math.cos(m.yaw) * m.v, side = d.nx * Math.cos(m.yaw) - d.nz * Math.sin(m.yaw); shake(.3 + f * 1.8, -side * (.5 + f * 1.4), -(d.nx * vx + d.nz * vz) / Math.max(1, m.v) * f); buzz(f > .3 ? [110, 30, 80] : f > .1 ? 55 : 25); snd.play('hit', f); fx.spark(d.x, .32, d.z, vx * .75, 1.6, vz * .75, 14 + 80 * f, 1.8 + f * 2); if (f > .12) { fx.debris(d.x, .4, d.z, vx * .7, 2.5, vz * .7, 4 + 14 * f, [[.05, .05, .055], [o.col.a.r, o.col.a.g, o.col.a.b], [.88, .88, .9]]); fx.smoke(d.x, .3, d.z, vx * .55, .8, vz * .55, 2 + 5 * f, 1.1); } if (f > .3 && now > (st.hitR || 0)) { st.hitR = now + 12; say(m.dmg > .3 ? 'hit2' : 'hit1'); } }
function finish() { const m = R.me; hud.msg('P' + m.pos, m.pos === 1 ? '우승!' : '체커기!', 4); say(m.pos === 1 ? 'win' : m.pos <= 3 ? 'podium' : m.pos <= 10 ? 'points' : 'fin'); buzz([80, 60, 80, 60, 160]); snd.play('finish'); inp.drive = false; inp.reset(); hud.done(); const o = T.at(m.s + 260, 40); fx.fireworks(o.x, o.z, m.pos <= 3 ? 34 : 16, 9, s => snd.play('fw', 0, s)); setTimeout(() => { if (mode !== 'race') return; mode = 'done'; hud.show(false); snd.stopAll(); snd.scene('done'); hud.results(R, k => { if (k === 'again') quick(); else { newRace(); idleCam(); title(); } }); }, 10500); }
// ---- first-person camera ------------------------------------------------------------------------
function resetCam() { Object.assign(head, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, p: 0, r: 0, vp: 0, vr: 0, look: 0, lx: 0, ly: 0 }); }
function shake(a, sx = 0, sz = 0) { const k = opt.shake; head.vx += sx * .55 * k; head.vz += sz * .5 * k; head.vy += (Math.random() - .5) * a * .5 * k; head.vr += -sx * 1.5 * k + (Math.random() - .5) * a * .7 * k; head.vp += (Math.random() - .2) * a * .8 * k; head.n = Math.max(head.n, a * k); }
game.shake = shake;
function carPose(c, dt) { // player's car follows the simulation
  const v = c.v, b = car.body; car.root.position.set(c.x, c.lift || 0, c.z); car.root.rotation.y = c.yaw; const rough = (c.kerb ? .006 : 0) + (c.rough ? .004 : 0) + Math.min(1, v / 90) * .0011; const jx = (Math.random() - .5) * 2; b.position.y = damp(b.position.y, jx * rough * 2.2 - Math.min(1, v / 95) * .012, 24, dt); b.rotation.set(c.pitch, 0, c.roll + (c.kerb ? (Math.random() - .5) * .006 : 0)); const s = c.steer, sg = Math.sign(s), a = Math.abs(s); const wob = Math.sin(now * 23) * .006 * Math.min(1, v / 50) + (c.kerb ? (Math.random() - .5) * .10 : 0) + Math.sin(now * 3.1) * .004; car._sw = damp(car._sw || 0, clamp(sg * (a * 8.4 + .10 * (1 - Math.exp(-a * 55))), -1.15, 1.15) + wob, c.pit ? 9 : 26, dt); car.setSteer(car._sw); car.roll(v * dt, s * 1.3); car.ty.set(c.tyV ?? c.comp, clamp((v - 6) / 14, 0, 1), c.tyV != null ? 0 : c.wear, 0); car.mRain.uniforms.uRain.value = c.pit || c.soc > .97 && c.brk > .3 ? (now * 5 % 1 < .5 ? 9 : 0) : 0;
  for (const h of car.hands) { h.p = Math.max(0, (h.p || 0) - dt * 2.2); const on = h === car.hands[0] ? Math.max(h.p, R.in.ers ? .8 : 0) : h.p; h.mo.x = damp(h.mo.x, on > .3 ? 1 : 0, 16, dt); }
}
function race1P(dt) {
  const c = R.me, v = c.v, k = opt.shake; carPose(c, dt); // head: spring-damper driven by the g-forces
  const ax = clamp(c.ay, -45, 45) * .0010 * k, az = clamp(-c.ax * -1, -45, 30) * -.00055 * k, K = 210, D = 17; for (const [q, w, t] of [['x', 'vx', ax], ['y', 'vy', 0], ['z', 'vz', -az * -1], ['p', 'vp', clamp(c.ax, -45, 20) * .00050 * k], ['r', 'vr', clamp(c.ay, -45, 45) * -.00075 * k]]) { const h2 = Math.min(dt, .033); for (let i = 0; i < 2; i++) { head[w] += ((t - head[q]) * K - head[w] * D) * h2 / 2; head[q] += head[w] * h2 / 2; } } head.n *= Math.exp(-dt * 4.2);
  const look = clamp(T.lerp(T.k, c.s + 9 + v * .52) * 7.2, -.34, .34) * (c.pit ? .6 : 1) + clamp(T.lerp(T.k, c.s + 4 + v * .2) * 2.4, -.12, .12); head.look = damp(head.look, look + (c.pit === 2 ? c.glance || 0 : 0), c.pit === 2 ? 9 : 3.4, dt); const gl = inp.p.size && !inp.drive ? 1 : 1; head.lx = damp(head.lx, 0, 2.2, dt); head.ly = damp(head.ly, 0, 2.2, dt); if (gl) { head.lx -= inp.lookX * .0034; head.ly -= inp.lookY * .002; inp.lookX = inp.lookY = 0; head.lx = clamp(head.lx, -1.2, 1.2); head.ly = clamp(head.ly, -.4, .5); }
  const nz = head.n * .010 + (c.kerb ? .0022 : 0) + (c.scr > .3 ? .0016 : 0) + Math.pow(Math.min(1, v / 95), 2) * .00055 * k; tmp.set(eyeL.x + head.x + (Math.random() - .5) * nz, eyeL.y + head.y + (Math.random() - .5) * nz * 1.6 + car.body.position.y * .6, eyeL.z + head.z); tmp.applyAxisAngle(THREE.Object3D.DEFAULT_UP, c.yaw); cam.position.set(c.x + tmp.x, tmp.y + (c.lift || 0), c.z + tmp.z); cam.rotation.set(-.055 + head.p + c.pitch * .35 + head.ly + (Math.random() - .5) * nz * .5, c.yaw + head.look + head.lx, head.r + c.roll * .5 + (Math.random() - .5) * nz * .4);
  const f = 55 + 5.5 * SM(35, 96, v) + (c.ers ? 2.2 : 0) + 1.8 * c.tow - 2.0 * c.brk * SM(20, 60, v); fov(damp(cam.fov0 || 55, f, 3.2, dt)); gfx.U.uBlur.value = damp(gfx.U.uBlur.value, SM(48, 98, v) * .055 + (c.ers ? .022 : 0) + Math.min(.05, head.n * .03), 5, dt);
}
function fov(f) { cam.fov0 = f; const a = cam.aspect; let g = f; if (a < 1.7) g = 2 * Math.atan(Math.tan(f * Math.PI / 360) * 1.7 / a * .92) * 180 / Math.PI; if (Math.abs(cam.fov - g) > .01) { cam.fov = g; cam.updateProjectionMatrix(); } }
game.fov = fov;
function idleCam() { const c = R.me; carPose(c, .016); race1P(.016); }
// ---- steering wheel lights and display --------------------------------------------------------------
const GRN = [.05, 5.5, .5], RED = [7, .15, .12], BLU = [.35, .9, 9], OFF = [.012, .012, .014], CY = [.1, 3.2, 5], PK = [6, .15, 1.6], YL = [6, 3.6, .1];
function wheelUI(c, dt) {
  const f = clamp((c.rpm - 9300) / 2750, 0, 1.02) * 15, fl = c.rpm > 12050 && c.gear < 8, bl = (now * 14 | 0) % 2; for (let i = 1; i <= 15; i++) { if (R.state === 'lights') { car.led[i].set(...(Math.ceil(i / 3) <= R.lights ? RED : OFF)); continue; } if (R.state === 'race' && R.go < .35) { car.led[i].set(...GRN); continue; } const on = f >= i - .3, col = i <= 5 ? GRN : i <= 10 ? RED : BLU; car.led[i].set(...(fl ? (bl ? BLU : OFF) : on ? col : OFF)); } const side = c.pit ? ((now * 5 | 0) % 2 ? YL : OFF) : c.ers ? ((now * 9 | 0) % 2 ? PK : CY) : c.wear > .84 ? ((now * 3 | 0) % 2 ? RED : OFF) : c.tow > .35 ? GRN : OFF; for (let i = 16; i <= 21; i++) car.led[i].set(...side);
  const o = R.order, ah = o[c.pos - 2], gap = ah ? (ah.dist - c.dist) / Math.max(25, c.v) : null, tt = R.state === 'race' || R.state === 'finish' ? R.t - (R.t0 || 0) - c.lapT : 0; let al = null; if (R.state === 'lights') al = R.lights ? null : null; if (c.pit === 1 || c.pit === 3) al = c.lim ? ['80 LIMIT', '#ffc21a', 0] : ['PIT IN', '#ffc21a', 0]; if (c.pit === 2) al = ['NEUTRAL', '#ff1a68', 1]; else if (!c.pit && c.pitReq) al = (now % 6) < 1.4 ? ['BOX BOX', '#ffffff', 1] : null; else if (st.ersA && now < st.ersA) al = null; if (c.wear > .84 && !c.pitReq && (now % 5) < 1.2) al = ['TYRES', '#ff3344', 0];
  car.lcd.update(now, { kmh: c.v * 3.6, gear: R.state === 'grid' ? 'N' : c.pit === 2 ? 'N' : c.gear, pos: c.pos, lap: Math.max(1, Math.min(c.lap, R.laps)), laps: R.laps, clock: fmt(tt).replace('-:--.---', '0:00.000'), soc: c.soc, comp: c.comp, wear: c.w4, gap, best: c.best ? fmt(c.best) : null, ers: c.ers, shift: fl, note: c.ers ? 'ERS DEPLOY' : c.tow > .3 ? 'SLIPSTREAM' : c.brk > .3 ? 'HARVEST' : 'MODE RACE', alert: al });
}
// ---- mirrors: one low-resolution rear view shared by both glasses -----------------------------------
let mirRT, mirCam, mirN = 0; function mirrors() { mirRT = new THREE.WebGLRenderTarget(768, 96, { type: gfx.type, depthBuffer: true, samples: Q.msaa ? 4 : 0, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); mirCam = new THREE.PerspectiveCamera(9, 8, .6, 420); mirCam.rotation.order = 'YXZ'; car.mirU.t.value = mirRT.texture; }
function mirror(c) {
  if (!Q.mir || !car.root.visible) { car.mirU.on.value = 0; return; } if (mirN++ % Q.mir) return; car.mirU.on.value = 1; const fx_ = -Math.sin(c.yaw), fz = -Math.cos(c.yaw); mirCam.position.set(c.x + fx_ * .1, 1.02, c.z + fz * .1); mirCam.rotation.set(-.024, c.yaw + Math.PI, 0); const hid = []; for (const o of W.objs) if (o.visible && (o.kind === 'fence' || o.kind === 'crowd' || o.kind === 'palm' || o.kind === 'water')) { o.visible = false; hid.push(o); } const vis = car.root.visible; car.root.visible = false; const r = gfx.r, u = W.gm.uniforms.uH.value; W.gm.uniforms.uH.value = 260; r.setRenderTarget(mirRT); r.autoClear = true; r.render(scene, mirCam); r.setRenderTarget(null); W.gm.uniforms.uH.value = u; car.root.visible = vis; hid.forEach(o => o.visible = true);
}
// ---- effects that belong to the field -----------------------------------------------------------------
function fieldFx(dt) {
  const m = R.me; for (const c of R.cars) { if (c.me) continue; const dx = c.x - m.x, dz = c.z - m.z, d2 = dx * dx + dz * dz; if (d2 > 32000) continue; const fx_ = -Math.sin(c.yaw), fz = -Math.cos(c.yaw); if (c.v > 68 && Math.random() < dt * (c.v > 84 ? 5.5 : 1.8)) { c.spk = .10 + Math.random() * .22; } if (c.spk > 0) { c.spk -= dt; fx.spark(c.x - fx_ * 1.9, .05, c.z - fz * 1.9, fx_ * c.v * .62, 1.4, fz * c.v * .62, 3, 1.1); } if (R.go < 2.2 && c.v > .5 && c.v < 24 && Math.random() < dt * 14) fx.smoke(c.x - fx_ * 1.7, .2, c.z - fz * 1.7, -fx_ * 1.5, .7, -fz * 1.5, 1, 1.1); }
  if (m.scr > .5 && m.v > 6) { const o = T.at(m.s + .8, m.d + m.scrS * .97), fx_ = -Math.sin(m.yaw), fz = -Math.cos(m.yaw); fx.spark(o.x, .28, o.z, fx_ * m.v * .7, 1.6, fz * m.v * .7, 5, 1.5); if (Math.random() < dt * 14) buzz(12); } if (m.slip > .35 && m.v > 20 && Math.random() < dt * 24) { const o = T.at(m.s + 1.7, m.d + (m.kap > 0 ? .8 : -.8)); fx.smoke(o.x, .2, o.z, -Math.sin(m.yaw) * m.v * .5, .6, -Math.cos(m.yaw) * m.v * .5, 1, .8); }
}
// ---- frame ---------------------------------------------------------------------------------------------
const dyn = { k: 1, a: 16.7, n: 0, cool: 90, cap: 1 };
// keep the picture sharp but the frame rate first: lower the resolution only while it really helps (a phone in power saving
// runs at 30 fps whatever we draw), then smoothing and distance
const kmin = () => Math.max(.5, Math.min(1, .75 / Math.min(Q.dpr, devicePixelRatio || 1)));
function adapt(ms) {
  if (qs.has('fix')) return; dyn.a += (Math.min(ms, 80) - dyn.a) * .05; if (dyn.cool-- > 0) return; let k = dyn.k; const lo = kmin(), was = dyn.a;
  if (was > 21.5) {
    if (dyn.hold > now) { dyn.cool = 30; return; } const f = dyn.from || (dyn.from = [k, was]);
    if (k > lo + .001) { dyn.cap = Math.min(dyn.cap, Math.max(lo, k - .05)); k = Math.max(lo, k - (was > 30 ? .14 : .08)); }
    else if (!dyn.st && f[0] > k && was > f[1] * .88) { k = dyn.cap = f[0]; dyn.from = null; dyn.hw = (dyn.hw || 60) * 3; dyn.hold = now + dyn.hw; }
    else { dyn.st = (dyn.st || 0) + 1; if (dyn.st === 1 && Q.msaa > 2) { Q.msaa = 2; gfx.w = 0; layout(); } else if (dyn.st === 2) for (const n of ['bloom', 'far', 'mir', 'near']) Q[n] = TIER.low[n]; dyn.cool = dyn.st > 2 ? 400 : 110; dyn.a = 20; return; }
  } else { dyn.from = null; if (was < 17.4 && k < dyn.cap - .001) k = Math.min(dyn.cap, k + .04); }
  if (k !== dyn.k) { dyn.k = k; gfx.scale = k; layout(); dyn.cool = was > 30 ? 60 : 110; dyn.a = dyn.hold > now ? was : Math.min(was, 20); } else dyn.cool = 30;
}
function draw() {
  const m = R.me, p = cam.position; G.uTime.value = now; gfx.U.uT.value = now % 61; if (!(mode === 'intro' && mods.intro && mods.intro.light(W))) { W.setProbe(m.s); W.nearLamps(m.s, p.x, p.z); } RU.uCamT.value.set(m.s, m.d, p.y, 0); if (mode === 'intro') { const q = T.project(p.x, p.z, 0, 220); RU.uCamT.value.set(q.s, q.d, p.y, 0); } W.sky.position.copy(p); gar.on(p); riv.update(mode === 'intro' && !game.showField ? [] : R.cars.filter(c => !c.me), p, Q.near); fx.flush(); W.cull(p); for (const k in mods) mods[k].cull && mods[k].cull(p); if (mode === 'race' || mode === 'done' || mode === 'title') mirror(m); if (free) freeCam(); if (gar.U && G.uR0.value.w) gar.reflect(gfx.r, cam); gfx.render(scene, cam);
}
// one line about this phone, shown in the settings so that a screenshot tells what went wrong
let meter = 16.7; hud.dev = () => [gfx.name(), { high: '높음', mid: '보통', low: '낮음' }[tier], `${Math.round(1000 / meter)}fps`, `${gfx.w}×${gfx.h}`, (gfx.hdr ? 'HDR' : 'LDR') + Q.msaa, gfx.errs || gfx.blank ? `오류 ${gfx.errs}-${gfx.blank || 0} ${gfx.err || ''}` : '정상'].join(' · ').replace(/[<>&]/g, ' ');
let free = null; function freeCam() { const f = free; cam.position.set(f.x, f.y, f.z); cam.rotation.set(f.p || 0, f.a || 0, 0); cam.fov = f.f || 62; cam.updateProjectionMatrix(); G.uCk.value = 1; const q = T.project(f.x, f.z, 0, 400); RU.uCamT.value.set(q.s, q.d, f.y, 0); W.cull(cam.position); gar.on(cam.position); if (f.env) { G.uEnvA.value = G.uEnvB.value = W[f.env].t; } gfx.U.uBlur.value = 0; gfx.U.uEx.value = f.ex || 1; }
function frame(t) {
  requestAnimationFrame(frame); if (!last) { last = t; return; } const ms = t - last; if (ms < 9.5) return; /* 120 Hz screens run at a steady 60 */ last = t; if (!paused && ms < 400) meter += (ms - meter) * .03; let dt = Math.min(.05, ms / 1000) * (game.slow || 1); if (paused) { if ((dyn.n++ & 15) === 0) draw(); return; } now += dt; game.now = now; adapt(ms); step(dt); draw();
}
function step(dt) {
  if (mode === 'race' || mode === 'done') { if (mode === 'race') raceStep(dt); else { R.step(dt); inp.update(dt); } race1P(dt); wheelUI(R.me, dt); fieldFx(dt); if (mode === 'race') snd.race(R, dt, cam); }
  else if (mode === 'title') { if (mods.title) mods.title.update(dt); else { carPose(R.me, dt); race1P(dt); wheelUI(R.me, dt); } }
  else if (mode === 'intro') { inp.update(dt); mods.intro.update(dt); }
  for (const k in mods) if (mods[k].tick) mods[k].tick(dt); snd.tick(dt);
}
if (DBG) { // deterministic stepping for tests
  game.sim = (sec, h = 1 / 60, f) => { for (let i = 0; i < sec / h; i++) { now += h; game.now = now; if (f && f(R, now) === 'stop') break; step(h); if (mode !== 'race' && mode !== 'intro') break; } draw(); return { s: R.me.s, v: R.me.v, d: R.me.d, pos: R.me.pos, lap: R.me.lap, mode, st: R.state }; }; game.jump = (s, v = 60, d, o = {}) => { R.state = 'race'; R.t0 = R.t; R.go = 20; R.launch = { t: .2, q: 1 }; st.phase = 'race'; hud.goBtn(false); const m = R.me; m.s = T.wrap(s); m.d = d ?? T.lerp(T.line, s); m.lap = o.lap || 1; m.dist = (m.lap - 1) * T.length + s; m.v = v; R.place(m); m.yaw = m.hd; m.gear = 5; let i = 0; for (const c of R.cars) { if (c.me) continue; const q = s + (o.gap ?? 16) * (i < (o.ahead ?? 6) ? i + 1 : -(i - (o.ahead ?? 6)) - 1); i++; c.s = T.wrap(q); c.lap = m.lap; c.dist = (m.lap - 1) * T.length + q; c.d = T.lerp(T.line, q); c.v = v; c.react = 0; R.place(c); } if (o.wear != null) m.w4 = [o.wear, o.wear, o.wear, o.wear]; resetCam(); return m.s; }; game.view = f => { free = f; if (f) { G.uTime.value = f.t || 1; draw(); } return game.info(); }; game.draw = draw; game.setMode = m => { mode = m; }; game.info = () => ({ calls: gfx.r.info.render.calls, tri: gfx.r.info.render.triangles, w: gfx.w, h: gfx.h, k: dyn.k, tier, prog: gfx.r.info.programs.length, tex: gfx.r.info.memory.textures, geo: gfx.r.info.memory.geometries });
}
addModule('intro', introMod); addModule('pit', pitMod);
boot().catch(e => { console.error(e.stack || e); trouble(navigator.onLine === false ? '인터넷 연결이 끊겼어요. 연결을 확인하고 다시 열어 주세요.' : '불러오는 중 문제가 생겼어요. 다시 열어 주세요.'); window.__ready = true; });
