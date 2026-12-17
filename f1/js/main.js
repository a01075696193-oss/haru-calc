// 하루 GP — 메인: 렌더러, 메뉴↔레이스 전환, 게임 루프, 이벤트/무전, 시각 동기화
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, lerp, damp, fmtTime, fmtGap, wrapPI } from './util.js';
import { Track } from './track.js';
import { TRACK_DEFS } from './trackdefs.js';
import { TEAMS } from './teams.js';
import { buildWorld } from './trackmesh.js';
import { buildProps } from './props.js';
import { buildEnv } from './env.js';
import { createCar } from './car.js';
import { P } from './physics.js';
import { Race } from './race.js';
import { Input } from './input.js';
import { CameraRig, CAM_NAMES } from './camera.js';
import { Sound } from './audio.js';
import { FX, SpeedShader } from './fx.js';
import { HUD } from './hud.js';
import { Menu } from './menu.js';
import { Showroom } from './showroom.js';
import { TouchControls } from './touch.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer:coarse)').matches || !!Q.get('touch');
const isMobile = isTouch && Math.min(innerWidth, innerHeight) < 900;
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------------- 렌더러 ----------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: !!Q.get('shot') });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('stage').appendChild(renderer.domElement);

const QUALITY = {
  low: { pr: 1.1, maxPr: 1.5, terrainStep: 16, treeMul: 0.45, shadows: true, shadowExtent: 70, shadowRes: 1024, msaa: 0, bloom: 0.7, cars: 12, livery: 512, particles: 0.5 },
  mid: { pr: 1.25, maxPr: 1.5, terrainStep: 12, treeMul: 0.8, shadows: true, shadowExtent: 90, shadowRes: 2048, msaa: 2, bloom: 1, cars: 20, livery: 512, particles: 0.8 },
  high: { pr: 1.5, maxPr: 2, terrainStep: 10, treeMul: 1, shadows: true, shadowExtent: 100, shadowRes: 4096, msaa: 4, bloom: 1, cars: 20, livery: 1024, particles: 1 },
};
let qName = Q.get('q') || 'auto';
const pickQuality = (g) => g === 'auto' ? (isMobile ? 'low' : 'high') : g;
let quality = { ...QUALITY[pickQuality(qName)] };
let pixelRatio = Math.min(devicePixelRatio || 1, quality.pr);

let composer, renderPass, bloomPass, speedPass, outPass;
function makeComposer() {
  if (composer) { composer.dispose?.(); }
  const rt = new THREE.WebGLRenderTarget(innerWidth * pixelRatio, innerHeight * pixelRatio, { type: THREE.HalfFloatType, samples: quality.msaa });
  composer = new EffectComposer(renderer, rt);
  renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.6, 1.1);
  speedPass = new ShaderPass(SpeedShader); outPass = new OutputPass();
  composer.addPass(renderPass); composer.addPass(bloomPass); composer.addPass(speedPass); composer.addPass(outPass);
  composer.setPixelRatio(pixelRatio); composer.setSize(innerWidth, innerHeight);
}
function resize() {
  renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight);
  composer?.setPixelRatio(pixelRatio); composer?.setSize(innerWidth, innerHeight);
  if (camera) { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  if (speedPass) speedPass.uniforms.uAspect.value = innerWidth / innerHeight;
}
addEventListener('resize', resize);

// ---------------- 상태 ----------------
let state = 'boot';       // boot | menu | loading | intro | racing | paused | results
let scene = null, camera = null, world = null, env = null, fx = null, rig = null, race = null, track = null, def = null, vis = [], hud = new HUD(), sound = new Sound(), input = new Input();
let settings = null, menu = null, showroom = null, tracks = [];
let introT = 0, gridT = 0, finishT = -1, resultsShown = false, camIdx = 0, wetLast = -1, lineOn = false, hudHidden = false;
let pendingReset = false, botOn = !!Q.get('bot') && Q.get('bot') !== 'steer', botSteer = Q.get('bot') === 'steer', prevGear = 1, prevThr = 0, lastEventSound = 0, lastMsgT = {}, posPrev = 0, tTotal = 0;
const sceneStats = { frames: 0, ema: 16 };
let delta = null, trace = [], bestTrace = null, lastBin = -1;
let touchUI = isTouch, tc = null;
const sc = { score: 0, combo: 1, clean: 0, slide: 0, offT: 0, over: 0 };           // 점수/콤보
const st = { go: -1, tap: -1, done: true };                                         // 출발 반응 게임
const ctlMode = () => Q.get('ctl') || settings?.ctl || 'pro';
const vib = (p) => { if (!touchUI) return; try { navigator.vibrate?.(p); } catch (e) { /* 샌드박스에서는 거부될 수 있음 */ } };

const setProgress = (p, txt) => { $('loadBar').style.width = (p * 100).toFixed(0) + '%'; if (txt) $('loadTxt').textContent = txt; };

// ---------------- 부트 ----------------
async function boot() {
  setProgress(0.05, '폰트 불러오는 중…');
  try { await Promise.all(['400', '600', '700', '900'].map(w => document.fonts.load(`${w} 20px "Titillium Web"`)).concat(document.fonts.load('800 20px Orbitron'))); } catch (e) { /* 무시 */ }
  setProgress(0.2, '서킷 데이터 생성 중…'); await nextFrame();
  tracks = []; for (let i = 0; i < TRACK_DEFS.length; i++) { tracks.push(new Track(TRACK_DEFS[i])); setProgress(0.2 + 0.4 * (i + 1) / TRACK_DEFS.length); await nextFrame(); }
  setProgress(0.65, '쇼룸 준비 중…'); await nextFrame();
  makeComposer(); resize();
  showroom = new Showroom(renderer);
  menu = new Menu(tracks, onMenuChange, (s) => startRace(s));
  settings = menu.s; applyGfx(); showroom.setCar(TEAMS[settings.team], TEAMS[settings.team].drivers[settings.driver]);
  sound.vol = settings.vol / 100;
  setProgress(1, '완료'); await sleep(250);
  $('loading').classList.add('fade'); setTimeout(() => $('loading').classList.add('hidden'), 600);
  bindUI();
  if (Q.get('auto')) { const s = { ...settings, mode: Q.get('mode') || 'gp', track: +(Q.get('track') ?? settings.track), team: +(Q.get('team') ?? settings.team), laps: +(Q.get('laps') ?? 3), weather: Q.get('weather') || 'dry', diff: Q.get('diff') || 'pro', startPos: +(Q.get('pos') ?? 10), line: !!Q.get('line') }; Object.assign(menu.s, s); await startRace(menu.s); }
  else { enterMenu(); window.DONE = true; }
  requestAnimationFrame(frame);
}

function applyGfx() {
  const g = pickQuality(Q.get('q') || settings.gfx); qName = g; quality = { ...QUALITY[g] };
  pixelRatio = Math.min(devicePixelRatio || 1, quality.pr); makeComposer(); resize();
}

function onMenuChange(s, key) {
  settings = s;
  if (key === 'team' || key === 'driver') showroom.setCar(TEAMS[s.team], TEAMS[s.team].drivers[s.driver]);
  if (key === 'gfx') applyGfx();
  if (key === 'vol') sound.setVolume(s.vol / 100);
}

function enterMenu() {
  state = 'menu'; $('menu').classList.remove('hidden'); $('hud').classList.add('hidden'); $('results').classList.add('hidden'); $('pause').classList.add('hidden');
  renderPass.scene = showroom.scene; renderPass.camera = showroom.camera; renderer.toneMappingExposure = 1.05;
  bloomPass.strength = 0.28; bloomPass.threshold = 0.9; bloomPass.radius = 0.6; speedPass.uniforms.uSpeed.value = 0; speedPass.uniforms.uVig.value = 0.34; camera = null;
  sound.suspend(false);
}

function bindUI() {
  $('btnHelp').onclick = () => $('help').classList.remove('hidden'); $('helpClose').onclick = () => $('help').classList.add('hidden');
  $('btnFs').onclick = () => toggleFs(); $('pHelp').onclick = () => $('help').classList.remove('hidden');
  $('pResume').onclick = () => setPause(false); $('pRestart').onclick = () => { setPause(false); startRace(settings); }; $('pMenu').onclick = () => toMenu();
  $('rAgain').onclick = () => startRace(settings); $('rMenu').onclick = () => toMenu();
  tc = new TouchControls($('touch'), input); input.tc = tc; tc.sens = settings.tsens || 1; document.body.classList.toggle('touch', touchUI);
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') setTouchUI(true); }, { passive: true, capture: true });
  addEventListener('keydown', (e) => { if (touchUI && !isTouch && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) setTouchUI(false); });
  input.on('tap', () => { if (race && race.phase === 'race' && !st.done && st.tap < 0 && race.goT < 1.2) st.tap = race.goT; });
  input.on('any', (code) => { if (['Space', 'ShiftLeft', 'ShiftRight', 'KeyW', 'ArrowUp'].includes(code) && race && race.phase === 'race' && !st.done && st.tap < 0 && race.goT < 1.2) st.tap = race.goT; });
  input.on('pause', () => { if (state === 'racing' || state === 'intro') setPause(true); else if (state === 'paused') setPause(false); });
  input.on('camera', () => { if (state === 'racing') setCam(camIdx + 1); });
  for (let i = 1; i <= 5; i++) input.on('cam' + i, () => { if (state === 'racing') setCam(i - 1); });
  input.on('reset', () => { pendingReset = true; });
  input.on('line', () => { if (fx && state === 'racing') { lineOn = !lineOn; fx.guide.visible = lineOn; toast(lineOn ? '레이싱 라인 켜짐' : '레이싱 라인 꺼짐', 'b', '', 1400); } });
  input.on('mute', () => { const m = sound.toggleMute(); toast(m ? '소리 꺼짐' : '소리 켜짐', '', '', 1200); });
  input.on('hud', () => { hudHidden = !hud.toggle(); });
  input.on('fullscreen', toggleFs);
  input.on('pit', togglePit); input.on('tire', cycleTire);
  input.on('confirm', () => { if (state === 'intro') endIntro(); });
  input.on('any', (code) => { if (state === 'intro' && code !== 'Escape') endIntro(); });
  input.on('lookback', () => { });
  addEventListener('pointerdown', (e) => { if (state === 'intro' && e.target === renderer.domElement) endIntro(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'racing') setPause(true); });
  // 메뉴 쇼룸 회전
  let dragX = null; const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { if (state === 'menu') { dragX = e.clientX; showroom.drag = true; el.setPointerCapture(e.pointerId); } });
  el.addEventListener('pointermove', (e) => { if (state === 'menu' && dragX != null) { showroom.angle -= (e.clientX - dragX) * 0.008; dragX = e.clientX; } });
  const up = () => { dragX = null; if (showroom) showroom.drag = false; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { if (state === 'menu') showroom.zoom = clamp(showroom.zoom + e.deltaY * 0.0008, 0.6, 1.4); }, { passive: true });
  // 터치 기기에서는 터치 컨트롤 표시
}
function setTouchUI(on) {
  if (on === touchUI) return; touchUI = on; document.body.classList.toggle('touch', on); hud.setMobile(on); tc?.setVisible(on && !!race && state !== 'menu' && state !== 'loading');
}
function toggleFs() { try { const d = document.documentElement; const r = !document.fullscreenElement ? (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d) : document.exitFullscreen?.(); r?.catch?.(() => {}); } catch (e) { /* 샌드박스에서는 거부될 수 있음 */ } }

const toast = (t, k, sub, ms, big) => hud.toast(t, k, sub, ms, big);
const radio = (t, from = 'RACE ENGINEER') => { hud.radio(from, t); sound.radio(); };

// ---------------- 레이스 생성/해제 ----------------
function disposeRace() {
  if (!scene) return;
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose?.(); });
  });
  vis.forEach(v => v.api.dispose()); vis = []; env?.dispose?.(); scene = null; world = null; env = null; fx = null; race = null; rig = null;
}

async function startRace(s) {
  settings = s; menu.save(); sound.start(); sound.setVolume(s.vol / 100); input.enabled = true;
  if (touchUI && !Q.get('auto') && !document.fullscreenElement) { toggleFs(); try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch (e) { /* 무시 */ } }
  $('menu').classList.add('hidden'); $('results').classList.add('hidden'); $('pause').classList.add('hidden'); $('hud').classList.add('hidden');
  const ld = $('loading'); ld.classList.remove('hidden', 'fade'); setProgress(0.02, '레이스 준비 중…'); state = 'loading'; await nextFrame(); await nextFrame();
  disposeRace();
  applyGfx();
  track = tracks[s.track]; def = TRACK_DEFS[s.track]; const q = quality;
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.25, 6500); camera.position.set(0, 50, 0);
  setProgress(0.12, '서킷 건설 중…'); await nextFrame();
  world = buildWorld(track, q, def.env); scene.add(world.group);
  setProgress(0.45, '스탠드와 건물 배치 중…'); await nextFrame();
  buildProps(world, q, scene);
  setProgress(0.62, '하늘과 조명 설정 중…'); await nextFrame();
  env = buildEnv(scene, renderer, def, q, { x: world.cx, z: world.cz });
  fx = new FX(scene, track, world); fx.guide.visible = lineOn = !!s.line;
  setProgress(0.72, '머신 조립 중…'); await nextFrame();
  race = new Race(track, { mode: s.mode, laps: s.laps, nCars: q.cars, team: s.team, driver: s.driver, diff: s.diff, weather: s.weather, tire: s.tire, startPos: s.startPos, assist: { tc: s.tc, abs: s.abs, steer: s.steer ? 0.5 : 0, auto: s.auto } });
  race.veh.opts.auto = !!s.auto;
  for (let i = 0; i < race.cars.length; i++) {
    const c = race.cars[i], api = createCar(c.tm, c.drv, { liveryRes: c.isPlayer ? 1024 : q.livery }); api.setCompound(c.tire); scene.add(api.root);
    vis.push({ api, c, sf: 0, sr: 0, tire: c.tire, near: true, lastPitch: 0, ax: 0 }); if (i % 4 === 3) { setProgress(0.72 + 0.2 * i / race.cars.length); await nextFrame(); }
  }
  setProgress(0.95, '마무리 중…'); await nextFrame();
  rig = new CameraRig(camera, track, world); camIdx = Q.get('cam') ? +Q.get('cam') : 0; rig.setMode(camIdx);
  const wet0 = race.wet; wetLast = -1; applyWet(wet0, true);
  renderPass.scene = scene; renderPass.camera = camera;
  const ex = def.env.exposure * 1.6; renderer.toneMappingExposure = ex;
  const nightB = def.env.night; bloomPass.strength = (nightB ? 0.5 : 0.2) * q.bloom; bloomPass.radius = nightB ? 0.8 : 0.55; bloomPass.threshold = nightB ? 0.85 : 1.15;
  speedPass.uniforms.uVig.value = 0.3; resize();
  hud.init(track, race, touchUI); hud.addPads(fx.pads.pads); tc.sens = s.tsens || 1; tc.setMode(ctlMode()); tc.setVisible(touchUI); hud.show(true); if (hudHidden) hud.el.hud.classList.add('off'); race.events.length = 0;
  Object.assign(sc, { score: 0, combo: 1, clean: 0, slide: 0, offT: 0, over: 0 }); st.go = -1; st.tap = -1; st.done = ctlMode() === 'pro'; hud.score(0, 1, false);
  resultsShown = false; finishT = -1; trace = []; bestTrace = null; delta = null; lastBin = -1; lastMsgT = {}; posPrev = race.player.pos; gridT = 0; introT = 0; prevGear = 1; fx.skids.clear();
  world.setLights(0); env.follow({ x: race.player.x, y: race.player.y, z: race.player.z });
  setProgress(1, '출발!'); await sleep(150); ld.classList.add('fade'); setTimeout(() => ld.classList.add('hidden'), 500);
  sound.setCam(camIdx);
  if (Q.get('skipintro')) { state = 'racing'; beginGrid(); } else { state = 'intro'; introT = 0; hud.show(false); tc.setVisible(false); }
  if (touchUI && innerHeight > innerWidth * 1.05) setTimeout(() => toast('가로 화면이 더 편해요 📱↻', 'b', '', 3600), 1800);
  window.__f1 = { get race() { return race; }, get state() { return state; }, rig, camera, scene, renderer, input, hud, sound, fx, world, vis, get settings() { return settings; }, setCam, endIntro };
  window.DONE = true;
}

function endIntro() {
  if (state !== 'intro') return; state = 'racing'; hud.show(true); tc?.setVisible(touchUI); beginGrid();
}
function beginGrid() {
  gridT = 0; hud.prompt(startPrompt(true));
  rig.setMode(camIdx); rig.initialized = false; rig.blend = 0;
  if (Q.get('skipintro')) { const c = race.player; for (let i = 0; i < 4; i++) rig.update(1 / 60, camState(c, race.veh), {}); }
}
function toMenu() {
  tc?.setVisible(false); setPause(false); disposeRace(); hud.show(false); $('results').classList.add('hidden'); enterMenu();
}
let prePause = 'racing';
function setPause(on) {
  if (on && (state === 'racing' || state === 'intro')) { prePause = state; state = 'paused'; $('pause').classList.remove('hidden'); sound.suspend(true); }
  else if (!on && state === 'paused') { state = prePause; $('pause').classList.add('hidden'); $('help').classList.add('hidden'); sound.suspend(false); last = performance.now(); }
}
function setCam(i) { camIdx = rig.setMode(i); sound.setCam(camIdx); vis.forEach(v => { if (v.c.isPlayer) v.api.setHelmetVisible(!rig.hideHelmet); }); toast(CAM_NAMES[camIdx], '', '', 900); }
function togglePit() {
  if (state !== 'racing' || !race || race.mode === 'ta') return; const p = race.player; if (p.pit || p.finished) return;
  p.pitWant = !p.pitWant; toast(p.pitWant ? '피트 요청' : '피트 요청 취소', p.pitWant ? 'b' : '', p.pitWant ? `다음 진입 시 입고 · 타이어 ${p.nextTire}` : '', 1800);
}
function cycleTire() {
  if (state !== 'racing' || !race) return; const p = race.player, list = ['S', 'M', 'H', 'I', 'W']; p.nextTire = list[(list.indexOf(p.nextTire) + 1) % 5];
  const nm = { S: '소프트', M: '미디엄', H: '하드', I: '인터미디엇', W: '풀 웻' }; toast(`다음 타이어: ${p.nextTire} ${nm[p.nextTire]}`, 'b', '', 1400);
}
function applyWet(w, force) {
  if (!force && Math.abs(w - wetLast) < 0.015) return; wetLast = w; world.setWet(w); env.setWet(w);
  vis.forEach(v => v.api.setRain(w > 0.25, tTotal));
}

// ---------------- 시각 동기화 ----------------
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
function camState(c, v) {
  return { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: v.pitch, roll: v.roll, speed: Math.abs(c.speed), vyaw: c.yaw + Math.atan2(v.v, Math.max(Math.abs(v.u), 1)) * Math.sign(v.u || 1), ay: v.ay, ax: v.ax, r: v.r, kerbShake: v.kerbShake, s: c.s, slopeAng: Math.atan(v.slope || 0) };
}
function syncCars(dt) {
  const T = track, pc = race.player;
  for (const vs of vis) {
    const c = vs.c, api = vs.api, root = api.root, isP = c.isPlayer, v = race.veh;
    const idx = Math.floor(c.s / T.ds) % T.N, slope = Math.atan(T.slope[idx] || 0);
    let pitch = 0, roll = 0, yOff = 0;
    if (isP && !c.pit) { pitch = v.pitch; roll = v.roll; yOff = v.kerbShake * Math.sin(tTotal * 70) * 0.012 + (race.player.pit ? 0 : 0); }
    else { const ay = T.kap[idx] * c.speed * c.speed; roll = clamp(ay * 0.0016, -0.05, 0.05); vs.lastPitch = lerp(vs.lastPitch, c.brk > 0.5 ? 0.02 : c.thr > 0.8 ? -0.012 : 0, 1 - Math.exp(-6 * dt)); pitch = vs.lastPitch; }
    root.position.set(c.x, c.y + yOff, c.z); _e.set(-slope, c.yaw, 0, 'YXZ'); root.quaternion.setFromEuler(_e);
    api.body.rotation.set(pitch, 0, -roll);
    const spd = Math.abs(c.speed); vs.sf += spd * dt / P.rF0; vs.sr += spd * dt / P.rR0; api.setSpin(vs.sf, vs.sr); api.setSteer(isP ? v.delta : c.steerVis);
    api.setDRS(isP ? v.drsT : c.drsT); vs.heat = lerp(vs.heat || 0, (c.brk || 0) * spd / 70, 1 - Math.exp(-1.2 * dt)); api.setBrake(c.brk || 0, vs.heat);
    if (vs.tire !== c.tire) { vs.tire = c.tire; api.setCompound(c.tire); }
    if (race.wet > 0.25) api.setRain(true, tTotal);
    const dx = c.x - camera.position.x, dz = c.z - camera.position.z, far = dx * dx + dz * dz > 520 * 520; root.visible = !far;
  }
}

// ---------------- FX/오디오 연동 ----------------
const _w = { x: 0, z: 0 };
function updateFX(dt) {
  const p = race.player, v = race.veh, T = track; if (p.pit) return;
  const sp = Math.abs(v.u), wet = race.wet;
  // 내 차: 스키드/연기
  const rear = [[0.82, -1.7], [-0.82, -1.7]], front = [[0.82, 1.9], [-0.82, 1.9]];
  const fwdx = Math.sin(v.yaw), fwdz = Math.cos(v.yaw), vx = v.u * fwdx + v.v * fwdz, vz = v.u * fwdz - v.v * fwdx;
  const sk = Math.max(v.skidF, v.skidR);
  for (let k = 0; k < 4; k++) {
    const pt = k < 2 ? front[k] : rear[k - 2]; v.pt(pt[0], pt[1], _w); const ky = v.ty ?? v.y, ks = k < 2 ? v.skidF : v.skidR, onRoad = v.surf[k] <= 1 || v.surf[k] === 4;
    fx.skids.add(k, _w.x, ky, _w.z, fwdx, fwdz, onRoad && wet < 0.6 ? ks : 0);
    if (ks > 0.25 && onRoad && Math.random() < dt * 60 * quality.particles) fx.tireSmoke(_w.x, ky, _w.z, vx, vz, ks, 0, wet);
    if (!onRoad && sp > 8 && Math.random() < dt * 50 * quality.particles) fx.dust(_w.x, ky, _w.z, vx, vz, v.surf[k] === 3 ? 1 : 0);
  }
  if (v.spark && sp > 60 && Math.random() < dt * 40) { v.pt(0, -0.3, _w); fx.spark(_w.x, (v.ty ?? v.y) + 0.05, _w.z, vx, vz); }
  if (v.boostT > 0 && sp > 8) for (const lx of [0.3, -0.3]) if (Math.random() < dt * 70 * quality.particles) { v.pt(lx, -2.3, _w); fx.boostFlame(_w.x, v.ty ?? v.y, _w.z, vx, vz); }
  // 출발 스모크
  if (race.phase === 'race' && race.goT < 3 && v.throttle > 0.7 && sp < 25 && sp > 0.2) { for (const r of rear) { v.pt(r[0], r[1], _w); if (Math.random() < dt * 40) fx.launchSmoke(_w.x, v.ty ?? v.y, _w.z, vx, vz); } }
  // 비 물보라: 주변 차량 뒤
  if (wet > 0.3) {
    let n = 0;
    for (const c of race.cars) {
      if (c.pit || c.speed < 35) continue; const dx = c.x - camera.position.x, dz = c.z - camera.position.z; if (dx * dx + dz * dz > 120 * 120) continue; if (++n > 8) break;
      const bx = c.x - Math.sin(c.yaw) * 2.2, bz = c.z - Math.cos(c.yaw) * 2.2; if (Math.random() < dt * 55 * quality.particles) fx.spray(bx + (Math.random() - .5) * 1.4, c.y, bz + (Math.random() - .5) * 1.4, Math.sin(c.yaw) * c.speed * 0.4, Math.cos(c.yaw) * c.speed * 0.4, clamp((c.speed - 30) / 50, 0, 1) * clamp(wet * 1.4, 0, 1));
    }
  }
}

const _cr = new THREE.Vector3();
function updateAudio(dt) {
  const p = race.player, v = race.veh; camera.updateMatrixWorld(); _cr.setFromMatrixColumn(camera.matrixWorld, 0);
  const others = [];
  for (const c of race.cars) { if (c === p || c.pit && false) continue; const dx = c.x - camera.position.x, dz = c.z - camera.position.z, d = Math.hypot(dx, dz); if (d > 130) continue;
    const vxc = Math.sin(c.yaw) * c.speed, vzc = Math.cos(c.yaw) * c.speed, vpx = Math.sin(v.yaw) * v.u, vpz = Math.cos(v.yaw) * v.u; const radial = ((vxc - vpx) * dx + (vzc - vpz) * dz) / Math.max(d, 1);
    others.push({ dist: d, radial: -radial, pan: (dx * _cr.x + dz * _cr.z) / Math.max(d, 1), rpm: c.rpm, thr: c.thr }); }
  others.sort((a, b) => a.dist - b.dist); others.length = Math.min(others.length, 4);
  const shift = v.gear !== prevGear; prevGear = v.gear; const lift = prevThr > 0.7 && v.throttle < 0.2; prevThr = v.throttle;
  const near = race.cars.some(c => c !== p && Math.hypot(c.x - p.x, c.z - p.z) < 18);
  sound.update(dt, { rpm: p.pit ? 5000 + Math.abs(p.speed) * 120 : v.rpm, thr: p.pit ? 0.3 : v.throttle, speed: Math.abs(p.speed), skid: Math.max(v.skidF, v.skidR), kerb: v.kerb, off: v.surf.some(s => s >= 2 && s !== 4), wet: race.wet, shift, lift, others, crowd: track.def.env.stands ? 0.6 : 0.2 });
}

// ---------------- 이벤트 ----------------
function handleEvents() {
  const p = race.player;
  for (const e of race.events) {
    switch (e.type) {
      case 'light': hud.lights(e.n); world.setLights(e.n); sound.lightBeep(e.n); break;
      case 'lights': hud.prompt(''); hud.lights(0); break;
      case 'go': hud.lights(-1); world.setLights(0); sound.go(); toast('GO GO GO!', 'g', '', 1500, true); hud.prompt(''); st.go = tTotal; st.tap = -1;
        if (ctlMode() !== 'pro') { if (tc?.boost) { st.done = true; hud.pop('점프 스타트!', 'r', true); } else { st.done = false; tc?.flash(true); if (touchUI) hud.pop('TAP BOOST!', 'y', true); } } break;
      case 'drs': toast('DRS 사용 가능', 'g', ctlMode() === 'pro' ? (touchUI ? '' : '스페이스') : '자동 작동', 1800); sound.drsOpen(); break;
      case 'sector': { const k = ['S1', 'S2', 'S3'][e.k]; toast(`${k}  ${fmtTime(e.time)}`, e.flag === 2 ? 'p' : e.flag === 1 ? 'g' : 'y', '', 1700); if (e.flag === 2) addScore(300, k + ' 퍼플', 'p'); else if (e.flag === 1) addScore(150, k + ' 그린', 'g'); break; }
      case 'lap': {
        const best = e.pb; if (e.fastest) addScore(600, '최고 랩', 'p', true); else if (best) addScore(400, '개인 최고', 'g'); sound.pickup();
        toast(`랩 ${e.n}  ${fmtTime(e.time)}`, e.fastest ? 'p' : best ? 'g' : 'y', e.fastest ? '최고 랩!' : best ? '개인 최고' : '', 3200, true); sound.lap(best);
        if (best) { bestTrace = trace.slice(); const nr = menu.recordBest(e.time); if (nr && race.mode === 'ta') toast('신기록!', 'p', '', 2500); }
        trace = []; lastBin = -1; if (race.mode === 'gp' && e.n === race.laps - 1 && !p.finished) setTimeout(() => radio('마지막 랩입니다. 끝까지 집중하세요!'), 2500);
        break;
      }
      case 'fastest': if (Math.random() < 0.6) radio(`${e.car.drv.name} 최고 랩 ${fmtTime(e.time)}`, 'TIMING'); break;
      case 'pitin': if (e.car === p) { toast('피트 레인 진입', 'b', '속도 제한 80km/h', 2200); radio('피트 입구입니다. 박스로 들어오세요.'); } break;
      case 'pitstop': if (e.car === p) toast('정지 — 타이어 교체 중', 'b', '', 2400); break;
      case 'tires': if (e.car === p) { vis.find(v => v.c === p).api.setCompound(p.tire); } break;
      case 'pitout': if (e.car === p) { toast(`피트 아웃 — ${p.tire} 타이어`, 'b', '', 2200); fx.skids.clear(); } break;
      case 'chequered': toast('체커 플래그!', 'y', '', 4000, true); break;
      case 'finish': finishT = 0; toast(`피니시 — P${e.rank}`, e.rank === 1 ? 'p' : 'y', '', 5000, true); radio(e.rank === 1 ? '우승입니다!! 최고의 레이스였어요!' : e.rank <= 3 ? '포디움 피니시! 훌륭합니다.' : '레이스 완주를 축하합니다.'); sound.lap(true); break;
      case 'done': break;
      case 'contact': sound.impact(e.imp * 2); if (e.imp > 3) { breakCombo('충돌'); vib(35); } break;
      case 'reset': toast('트랙 복귀', '', '', 1000); break;
    }
  }
  race.events.length = 0;
  // 벽 충돌 효과음
  const v = race.veh; if (v.impact > 3) { breakCombo('벽 충돌'); vib([60, 30, 60]); } if (v.impact > 0.5) { sound.impact(v.impact); race.shake = Math.max(race.shake, Math.min(3, v.impact * 0.2)); } v.impact = 0;
}

function engineerRadio(dt) {
  const p = race.player, now = tTotal; const can = (k, gap) => !(lastMsgT[k] > now - gap);
  if (race.phase !== 'race') return;
  if (race.mode === 'gp') {
    if (p.wear > 0.72 && !p.pitWant && !p.pit && can('wear', 60) && race.laps >= 5 && p.lap < race.laps) { lastMsgT.wear = now; radio('타이어 마모가 심합니다. 피트 입고를 고려하세요. (P)'); }
    if (race.wet > 0.4 && (p.tire === 'S' || p.tire === 'M' || p.tire === 'H') && can('rain', 50)) { lastMsgT.rain = now; radio('비가 내리고 있습니다! 인터미디엇이나 웻 타이어로 교체하세요. (T 선택 → P 입고)'); if (!p.pitWant) p.nextTire = race.wet > 0.7 ? 'W' : 'I'; }
    if (race.wet < 0.15 && (p.tire === 'W' || p.tire === 'I') && race.wetMode === 'mixed' && race.t > 60 && can('dry', 50)) { lastMsgT.dry = now; radio('노면이 말랐습니다. 드라이 타이어로 교체하세요.'); p.nextTire = 'M'; }
    const b = race.order[p.pos], a = race.order[p.pos - 2];
    if (b && !b.pit && b.interval < 0.7 && p.pos < race.cars.length && can('behind', 45)) { lastMsgT.behind = now; radio(`${b.drv.name} 이(가) 바짝 따라옵니다.`); }
    if (a && !a.pit && p.interval < 0.9 && can('ahead', 60) && p.lap > 1) { lastMsgT.ahead = now; radio(`앞 차 ${a.drv.name} 와 간격 ${p.interval.toFixed(1)}초. 추월 기회를 노리세요.`); }
    if (p.pos !== posPrev) {
      if (posPrev && race.t > 4) {
        if (p.pos < posPrev) { const n = posPrev - p.pos; sc.over += n; addScore(150 * n, `추월 P${p.pos}`, 'g', true); sound.pickup(); vib(25); if (!touchUI) toast(`▲ P${p.pos}`, 'g', '', 1400); }
        else toast(`▼ P${p.pos}`, 'r', '', 1400);
      }
      posPrev = p.pos;
    }
  }
  if (race.veh.damage > 0.35 && can('dmg', 90)) { lastMsgT.dmg = now; radio('차체 손상이 큽니다. 무리하지 마세요.'); }
}

// ---------------- 조작 보조 · 출발 반응 · 점수 ----------------
function startPrompt(grid) {
  const lvl = ctlMode(), tapName = touchUI ? '<b>BOOST</b> 버튼' : '<b>Space</b>';
  if (lvl === 'pro') return race.mode === 'ta' ? '<b>W</b> 를 눌러 시동 — 곧 신호등이 켜집니다' : (grid ? '출발 준비 — <b>W</b> 를 누른 채 신호등이 꺼지길 기다리세요' : '<b>W</b> 를 누른 채 신호등이 꺼지길 기다리세요');
  return touchUI ? `신호등이 꺼지는 순간 ${tapName}을 탭!<br><small>왼쪽 화면을 드래그해서 조향</small>` : `신호등이 꺼지는 순간 ${tapName} 를 누르세요!`;
}
function addScore(base, label, kind = '', big = false) {
  const pts = Math.round(base * sc.combo); sc.score += pts; hud.pop(`${label} +${pts}`, kind, big); hud.score(sc.score, sc.combo, true);
}
function breakCombo(why) {
  if (sc.combo > 1) { hud.pop((why ? why + ' · ' : '') + '콤보 끊김', 'r'); vib(40); }
  sc.combo = 1; sc.clean = 0; sc.slide = 0; hud.score(sc.score, 1, false);
}
function scoreTick(dt) {
  const p = race.player, v = race.veh; if (race.phase !== 'race' || p.pit || p.finished) return;
  sc.clean += dt; if (sc.clean >= 8 && sc.combo < 8) { sc.combo++; sc.clean = 0; hud.pop(`COMBO ×${sc.combo}`, 'y'); hud.score(sc.score, sc.combo, true); sound.pickup(); }
  const off = v.surf.some(k => k >= 2 && k !== 4);
  if (off) { sc.offT += dt; if (sc.offT > 0.9) { sc.offT = 0; breakCombo('오프 트랙'); } } else sc.offT = Math.max(0, sc.offT - dt);
  const sk = Math.max(v.skidF, v.skidR), sp = Math.abs(v.u);
  if (sk > 0.3 && !off && sp > 28) sc.slide += dt * sp * 0.9;
  else if (sc.slide > 0 && sk < 0.12) { if (sc.slide > 45) addScore(Math.min(600, Math.round(sc.slide)), 'DRIFT', 'y'); sc.slide = 0; }
  tc?.setBoost(v.battery, v.ersOn); tc?.setPit(p.pitWant);
}
function onPad() {
  const v = race.veh; v.boostT = 2.4; rig.kick = 1; speedPass.uniforms.uFlash.value = 0.25; sound.boost(); vib([20, 30, 50]);
  hud.pop('BOOST!', 'b', true); addScore(80, '', 'b'); race.shake = Math.max(race.shake, 0.4);
}
function gradeOf(score) {
  const n = race.mode === 'ta' ? Math.max(1, race.player.lapTimes.length) : race.laps, nc = race.cars.length;
  const k = score / n + (race.mode === 'gp' ? (nc - race.player.pos) / Math.max(1, nc - 1) * 600 : 150);      // 랩당 점수 + 순위 보너스
  return k >= 2300 ? 'S' : k >= 1500 ? 'A' : k >= 800 ? 'B' : 'C';
}
// 쉬움/보통: 가속·브레이크·DRS·피트를 자동으로 (조향과 부스트만 직접)
function assistInput(inp, dt) {
  const v = race.veh, p = race.player, T = track, lvl = ctlMode();
  if (race.phase === 'grid' || race.phase === 'lights') { inp.throttle = 0; inp.brake = 0; return inp; }
  if (race.phase === 'race' && !st.done) {                                           // 출발 반응 게임
    const gt = race.goT;
    if (st.tap >= 0) {
      st.done = true; tc?.flash(false); const rt = st.tap;
      if (rt < 0.22) { v.boostT = Math.max(v.boostT, 2.2); rig.kick = 0.8; hud.pop('PERFECT START!', 'p', true); addScore(300, `${Math.round(rt * 1000)}ms`, 'p'); sound.boost(); vib([30, 40, 60]); }
      else if (rt < 0.45) { v.boostT = Math.max(v.boostT, 1.1); hud.pop('GOOD START', 'g', true); addScore(100, `${Math.round(rt * 1000)}ms`, 'g'); vib(30); }
      else hud.pop(`${Math.round(rt * 1000)}ms`, '', false);
    } else if (gt > 0.7) { st.done = true; tc?.flash(false); hud.pop('출발이 늦었어요', 'r'); }
    else { inp.throttle = 0; inp.brake = 0; return inp; }
  }
  if (lvl === 'easy' || lvl === 'normal') {
    if (lvl === 'easy') {                                                              // 쉬움: 코너 속도를 알아서 맞춰 줌 (검증된 봇과 같은 기준)
      const idx = Math.floor((((v.s + Math.max(v.u, 0) * 0.25) % T.L) + T.L) % T.L / T.ds) % T.N, vt = T.baseProfile[idx] * 0.8 * (1 - 0.2 * race.wet);
      inp.brake = Math.max(inp.brake, clamp((v.u - vt) * 0.35 - 0.05, 0, 1)); if (v.u < vt - 1 && !tc?.brake) inp.brake = 0;
      inp.throttle = inp.brake > 0.05 ? 0 : clamp((vt - v.u) * 0.6 + 0.15, 0, 1);
    } else inp.throttle = inp.brake > 0.05 ? 0 : 1;
    inp.drs = !!p.drsAvail && v.u > 40;
    autoPit(p);
  }
  return inp;
}
function autoPit(p) {
  if (race.mode !== 'gp' || race.phase !== 'race' || p.pit || p.finished || p.pitWant || p.lap >= race.laps) return;
  const dry = p.tire === 'S' || p.tire === 'M' || p.tire === 'H', wet = race.wet;
  let why = null, next = p.nextTire;
  if (wet > 0.45 && dry) { why = '비가 내려요! 웻 타이어로 교체'; next = wet > 0.7 ? 'W' : 'I'; }
  else if (wet < 0.12 && (p.tire === 'W' || p.tire === 'I') && race.wetMode === 'mixed' && race.t > 60) { why = '노면이 말랐어요! 드라이 타이어로 교체'; next = 'M'; }
  else if (p.wear > 0.8 && race.laps >= 5) { why = '타이어가 닳았어요! 피트 입고'; next = wet > 0.45 ? 'I' : (p.tire === 'H' ? 'M' : 'H'); }
  if (why) { p.pitWant = true; p.nextTire = next; toast('피트 자동 요청', 'b', `${why} · ${next}`, 2400); }
}

// ---------------- 봇 (테스트용: ?bot=1) ----------------
const botInp = { steer: 0, throttle: 0, brake: 0, drs: false, ers: false, up: false, down: false, reset: false, analog: true };
function bot(race, margin = 0.8) {
  const v = race.veh, T = race.track, s = v.s, sp = Math.max(8, v.speed), Ld = 9 + 0.42 * sp, inp = botInp;
  const tp = T.pointAt(s + Ld, T.sampleLine(T.lineD, s + Ld)); const dx = tp.x - v.x, dz = tp.z - v.z; const lx = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw), lz = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
  const delta = Math.atan(P.L * 2 * lx / (lx * lx + lz * lz)); const maxSteer = P.steerMax / (1 + Math.pow(Math.abs(v.u) / 34, 1.7)); inp.steer = clamp(delta / maxSteer, -1, 1);
  const idx = Math.floor((((s + sp * 0.25) % T.L) + T.L) % T.L / T.ds) % T.N; const vt = T.baseProfile[idx] * margin;
  inp.throttle = clamp((vt - v.u) * 0.6, 0, 1); inp.brake = clamp((v.u - vt) * 0.35 - 0.05, 0, 1); if (v.u < vt - 1) inp.brake = 0; inp.drs = race.player.drsAvail && v.u > 40; inp.ers = false; inp.reset = false;
  return inp;
}

// ---------------- 메인 루프 ----------------
const INTRO_LEN = 7;
const WARP = +(Q.get('warp') || 0);   // 테스트용: 프레임당 추가 시뮬레이션 횟수
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 1 / 20); last = now; if (!(dt > 0)) dt = 1 / 60; if (WARP) dt = 1 / 30; tTotal += dt;
  sceneStats.ema = lerp(sceneStats.ema, dt * 1000, 0.05); sceneStats.frames++; adaptive(dt);
  if (state === 'menu') { showroom.update(dt); if (composer) composer.render(dt); return; }
  if (!race || state === 'loading') return;
  if (state === 'paused') { composer.render(dt); return; }

  const p = race.player, v = race.veh;
  if (state === 'intro') {
    introT += dt; rig.intro(clamp(introT / INTRO_LEN, 0, 1), { s: p.s, x: p.x, y: p.y, z: p.z }); if (introT >= INTRO_LEN) endIntro();
    race.update(dt, input.read(dt, 0)); syncCars(dt); env.follow(camera.position.y < 30 ? p : camera.position); world.updateProps?.(dt, tTotal); fx.update(dt, tTotal, camera, _zero, 0, innerHeight * pixelRatio); composer.render(dt); return;
  }

  // ----- 레이스 진행 -----
  gridT += dt;
  if (race.phase === 'grid' && gridT > (Q.get('skipintro') ? 1.2 : 1.8)) { race.startLights(); if (race.mode === 'ta') race.lightsOutAt = 3.4; hud.prompt(startPrompt(false)); }
  if (WARP && race.phase !== 'grid') for (let i = 0; i < WARP; i++) { const wi = bot(race); if (race.phase === 'lights') { wi.throttle = 1; wi.brake = 0; } if (botSteer) { if (st.go >= 0 && !st.done && race.goT > 0.15) st.tap = race.goT; assistInput(wi, dt); } race.update(dt, wi); tTotal += dt; handleEvents(); engineerRadio(dt); if (race.phase === 'race' && !race.player.pit && !race.player.finished) { if (fx.pads.update(dt, tTotal, race.veh.s, race.veh.d)) onPad(); } scoreTick(dt); }
  let inp = botOn ? bot(race) : input.read(dt, Math.abs(p.speed));
  if (botSteer) { inp.steer = bot(race).steer; inp.analog = true; if (st.go >= 0 && !st.done && race.goT > 0.15) st.tap = race.goT; }
  if (!botOn && ctlMode() !== 'pro') inp = assistInput(inp, dt);
  if (race.phase === 'grid' || race.phase === 'lights') { if (botOn) inp.throttle = 1; }
  inp.reset = pendingReset; pendingReset = false;
  if (race.phase === 'lights' && botOn) { inp.throttle = 1; inp.brake = 0; }
  input.enabled = !p.pit && !p.auto; const doneInp = (p.auto || p.pit) ? { ...inp, throttle: 0, brake: 0, steer: 0 } : inp;
  race.update(dt, doneInp);
  if (hudHidden === false && race.phase === 'race' && race.goT > 3) hud.prompt('');
  handleEvents(); engineerRadio(dt);
  if (race.phase === 'race' && !p.pit && !p.finished) { const hit = fx.pads.update(dt, tTotal, v.s, v.d); if (hit) onPad(); } else fx.pads.update(dt, tTotal, null, 0);
  scoreTick(dt);
  applyWet(race.wet);

  // 델타 (플레이어 vs 베스트랩)
  if (race.phase === 'race' && p.lap >= 1) { const bin = Math.floor(p.s / 25); if (bin !== lastBin) { lastBin = bin; trace[bin] = race.t - p.lapStart; } if (bestTrace && bestTrace[bin] != null && trace[bin] != null) delta = trace[bin] - bestTrace[bin]; else delta = null; } else delta = null;

  syncCars(dt);
  const cs = camState(p, v);
  if (p.finished || race.phase === 'done') { if (finishT >= 0) finishT += dt; rig.orbitAround(dt, cs, 0.3); }
  else rig.update(dt, cs, { shake: race.shake, lookBack: input.keys.has('KeyB') });
  race.shake *= Math.exp(-5 * dt);
  env.follow(p); world.updateProps?.(dt, tTotal);
  const camVel = _camVel.set(Math.sin(p.yaw) * p.speed, 0, Math.cos(p.yaw) * p.speed);
  updateFX(dt); fx.guide.update(p.s, world); fx.update(dt, tTotal, camera, camVel, race.wet, innerHeight * pixelRatio);
  updateAudio(dt); hud.update(dt, race, { t: tTotal, delta });
  // 속도감 후처리
  const su = speedPass.uniforms; su.uSpeed.value = damp(su.uSpeed.value, clamp((Math.abs(p.speed) - 40) / 55, 0, 1) * (camIdx === 2 ? 0.8 : 1) + (v.boostT > 0 ? 0.35 * Math.min(1, v.boostT / 0.5) : 0), 4, dt); su.uTime.value = tTotal; su.uFlash.value = damp(su.uFlash.value, Math.min(0.8, race.veh.wallHit * 0.05), 8, dt); race.veh.wallHit *= Math.exp(-8 * dt);
  // 피니시 후 결과창
  if (finishT > 4.2 && !resultsShown) showResults();
  composer.render(dt);
}
const _zero = new THREE.Vector3(), _camVel = new THREE.Vector3();

function showResults() {
  resultsShown = true; const nr = false; tc?.setVisible(false);
  const rec = menu.recordScore(sc.score), extra = { score: sc.score, grade: gradeOf(sc.score), best: rec.best, newBest: rec.isNew && rec.prev > 0, over: sc.over };
  hud.results(race, null, nr, extra); $('results').classList.remove('hidden'); input.enabled = false;
}

// 적응형 해상도
let adaptT = 0, adaptCool = 0;
function adaptive(dt) {
  adaptT += dt; adaptCool -= dt; if (adaptT < 1.5 || state === 'loading' || state === 'paused') return; adaptT = 0;
  const ms = sceneStats.ema, min = 0.65, max = Math.min(devicePixelRatio || 1, quality.maxPr);
  if (adaptCool > 0) return;
  if (ms > 24 && pixelRatio > min) { pixelRatio = Math.max(min, pixelRatio * 0.86); adaptCool = 2.5; resize(); }
  else if (ms < 12.5 && pixelRatio < max - 0.02 && !Q.get('q')) { pixelRatio = Math.min(max, pixelRatio * 1.1); adaptCool = 6; resize(); }
}

boot().catch((e) => { console.error(e); $('loadTxt').textContent = '오류: ' + e.message + ' — WebGL2 를 지원하는 브라우저가 필요합니다.'; window.DONE = 'error'; });
