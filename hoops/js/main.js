import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { MAPS, buildMap } from './maps.js';
import { ballTexture, ballBump } from './textures.js';
import { Game, blankInput, WIN_SCORE } from './game.js';
import { Character } from './character.js';
import { Sound } from './audio.js';
import { Net } from './net.js';
import { COURT } from './const.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const mobile = isTouch || Math.min(screen.width, screen.height) < 700;

// ---------------- renderer ----------------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 3000);
camera.position.set(0, 4, 14);

let composer, bloomPass, world = null, currentMap = null;
// Post-processing needs float render targets. Some phones/GPUs can't render to them (or overflow half
// floats to Infinity, which the bloom smears into a fully white screen), so: check support up front,
// scrub NaN/Inf and clamp HDR values before the bloom, and keep a direct-render fallback ("safe" mode).
const gl = renderer.getContext();
const canFloatRT = renderer.capabilities.isWebGL2 && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
let safeRender = /[?&]safe/.test(location.search) || !canFloatRT || localStorage.getItem('hoopsSafe') === '1';
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (c.r != c.r || c.g != c.g || c.b != c.b || c.r > 6e4 || c.g > 6e4 || c.b > 6e4) c.rgb = vec3(0.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 24.0), 1.0); }`,
};
function makeComposer(scene) {
  if (composer) composer.dispose();
  composer = null; bloomPass = null;
  if (safeRender) return;
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new ShaderPass(SanitizeShader));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.4, 0.5, 0.9);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}
function applyBloom() {
  if (bloomPass && world) { bloomPass.strength = world.bloom.strength; bloomPass.radius = world.bloom.radius; bloomPass.threshold = world.bloom.threshold; }
}
function draw() {
  if (composer) composer.render(); else renderer.render(world.scene, camera);
}
// Watchdog: if the post-processed picture comes out (almost) all white for a while, switch to safe mode.
const probe = new Uint8Array(4); let whiteRun = 0, watchFrames = 0;
function watchdog() {
  if (!composer || watchFrames > 720) return;
  watchFrames++;
  if (watchFrames % 20) return;
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; let white = 0, n = 0;
  for (let i = 1; i <= 4; i++) for (let j = 1; j <= 3; j++) {
    gl.readPixels(Math.floor(w * i / 5), Math.floor(h * j / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe); n++;
    if (probe[0] > 238 && probe[1] > 238 && probe[2] > 238) white++;
  }
  whiteRun = white >= n - 1 ? whiteRun + 1 : 0;
  if (whiteRun >= 3) { console.warn('white screen detected, switching to safe rendering'); safeRender = true; localStorage.setItem('hoopsSafe', '1'); makeComposer(world.scene); }
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  composer && composer.setSize(innerWidth, innerHeight);
});

// ---------------- assets ----------------
const loader = new GLTFLoader();
const progress = { total: 0, done: 0 };
function setLoad(p, txt) { $('loadbar').style.width = `${Math.round(p * 100)}%`; if (txt) $('loadtxt').textContent = txt; }
function loadGLB(url) {
  progress.total++;
  return new Promise((res, rej) => loader.load(url, (g) => { progress.done++; setLoad(progress.done / progress.total); res(g); },
    (e) => { if (e.total) setLoad((progress.done + e.loaded / e.total) / progress.total, `캐릭터 불러오는 중… ${(e.loaded / 1048576).toFixed(1)}MB`); }, rej));
}

let templates = null;
async function loadAssets() {
  let manifest;
  try { manifest = await (await fetch('assets/manifest.json', { cache: 'no-cache' })).json(); } catch (e) { manifest = null; }
  if (!manifest) throw new Error('manifest');
  const files = new Set([manifest.player.file, ...(manifest.opponent ? [manifest.opponent.file] : []), ...Object.values(manifest.clips).map((c) => c.file)]);
  const loaded = {};
  await Promise.all([...files].map(async (f) => {
    if (f.endsWith('.json')) { progress.total++; const j = await (await fetch(f)).json(); progress.done++; setLoad(progress.done / progress.total); loaded[f] = { animations: [THREE.AnimationClip.parse(j)] }; }
    else loaded[f] = await loadGLB(f);
  }));
  const clips = {};
  for (const [k, c] of Object.entries(manifest.clips)) {
    const anims = loaded[c.file].animations;
    const clip = c.name ? anims.find((a) => a.name === c.name) : anims[c.index || 0];
    if (clip) { clips[k] = clip.clone(); clips[k].userData = { ...c }; }
  }
  const mk = (m) => ({ scene: loaded[m.file].scene, clips, yaw: m.yaw || 0, height: m.height || 1.96, tint: m.tint });
  const textureLoader = new THREE.TextureLoader();
  let oppMaps = null;
  if (manifest.opponentTextures) {
    oppMaps = {};
    await Promise.all(Object.entries(manifest.opponentTextures).map(async ([k, url]) => {
      const t = await textureLoader.loadAsync(url); t.flipY = false; if (k === 'base') t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4; oppMaps[k] = t;
    }));
  }
  templates = { a: mk(manifest.player), b: manifest.opponent ? mk(manifest.opponent) : { ...mk(manifest.player), tint: manifest.opponentTint }, oppMaps };
}

// ---------------- visuals for a match ----------------
let chars = [], ballMesh, ballShadowSpin = new THREE.Quaternion();
function setupWorld(mapId) {
  if (world) { world.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  world = buildMap(mapId, renderer, mobile);
  currentMap = mapId;
  renderer.toneMappingExposure = world.exposure;
  makeComposer(world.scene); applyBloom();
  // ball
  const bm = new THREE.MeshPhysicalMaterial({ map: ballTexture(renderer), bumpMap: ballBump(renderer), bumpScale: 1.5, roughness: 0.72, sheen: 0.3, sheenRoughness: 0.8 });
  ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 48, 32), bm);
  ballMesh.castShadow = true; world.scene.add(ballMesh);
  // characters
  chars = [new Character(templates.a, { height: templates.a.height }), new Character(templates.b, { height: templates.b.height * 0.985, tint: templates.b.tint, maps: templates.oppMaps })];
  for (const c of chars) world.scene.add(c.root);
}

// ---------------- input ----------------
const keys = {};
const input = { mx: 0, my: 0, sprint: false, shoot: false, crossN: 0, spinN: 0 };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (!keys[e.code]) {
    if (e.code === 'KeyK' || e.code === 'KeyE') input.crossN++;
    if (e.code === 'KeyL' || e.code === 'KeyQ') input.spinN++;
  }
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// joystick
const joy = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
const joyEl = $('joy'), baseEl = joyEl.querySelector('.base'), knobEl = joyEl.querySelector('.knob');
const resetJoy = () => { joy.id = null; joy.x = joy.y = 0; knobEl.style.transform = ''; baseEl.style.left = ''; baseEl.style.top = ''; baseEl.style.bottom = ''; };
joyEl.addEventListener('pointerdown', (e) => {
  joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId);
  const r = joyEl.getBoundingClientRect(); joy.ox = e.clientX; joy.oy = e.clientY;
  baseEl.style.left = `${e.clientX - r.left}px`; baseEl.style.top = `${e.clientY - r.top}px`; baseEl.style.bottom = 'auto';
  baseEl.style.margin = '-60px 0 0 -60px';
  sound.init();
});
joyEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const l = Math.hypot(dx, dy), m = 55;
  if (l > m) { dx = dx / l * m; dy = dy / l * m; }
  joy.x = dx / m; joy.y = dy / m; knobEl.style.transform = `translate(${dx}px,${dy}px)`;
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) joyEl.addEventListener(ev, (e) => { if (e.pointerId === joy.id) resetJoy(); });

const btn = { shoot: false, drive: false };
function bindBtn(el, down, up) {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); sound.init(); down(); });
  const end = (e) => { el.classList.remove('on'); up && up(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindBtn($('bShoot'), () => { btn.shoot = true; }, () => { btn.shoot = false; });
bindBtn($('bDrive'), () => { btn.drive = true; }, () => { btn.drive = false; });
bindBtn($('bCross'), () => { input.crossN++; });
bindBtn($('bSpin'), () => { input.spinN++; });

function readInput() {
  let x = joy.x, y = joy.y;
  if (keys.KeyA || keys.ArrowLeft) x -= 1; if (keys.KeyD || keys.ArrowRight) x += 1;
  if (keys.KeyW || keys.ArrowUp) y -= 1; if (keys.KeyS || keys.ArrowDown) y += 1;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  input.mx = x; input.my = y;
  input.sprint = btn.drive || keys.ShiftLeft || keys.ShiftRight;
  input.shoot = btn.shoot || keys.Space || keys.KeyJ;
  return input;
}
// screen-space stick -> world direction using the camera yaw
function toWorld(inp) {
  const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; f.normalize();
  const r = new THREE.Vector3(-f.z, 0, f.x);
  return { x: r.x * inp.mx - f.x * inp.my, z: r.z * inp.mx - f.z * inp.my };
}

// ---------------- sound ----------------
const sound = new Sound();
addEventListener('pointerdown', () => sound.init(), { once: false });
addEventListener('keydown', () => sound.init());
$('mute').addEventListener('click', () => { sound.init(); sound.muted = !sound.muted; $('mute').textContent = sound.muted ? '🔇' : '🔊'; sound.setAmbience(sound.muted ? 0 : ambience(), currentMap === 'arena'); });
const ambience = () => (currentMap === 'arena' ? 0.06 : currentMap === 'beach' ? 0.03 : 0.025);

// ---------------- match state ----------------
const S = { mode: 'menu', me: 0, game: null, net: null, snap: null, snaps: [], remote: { inp: blankInput(), crossN: 0, spinN: 0 }, lastCross: 0, lastSpin: 0, sendT: 0, pendingEvents: [], diff: 0.6, map: 'arena', names: ['나', 'AI'] };

function startMatch({ map, mode, me = 0, diff }) {
  S.mode = mode; S.me = me; S.map = map;
  setupWorld(map);
  if (mode !== 'guest') S.game = new Game({ ai: [false, mode === 'ai'], difficulty: diff ?? S.diff });
  S.snap = S.game ? S.game.snapshot() : null; S.snaps = [];
  S.lastCross = input.crossN; S.lastSpin = input.spinN;
  S.names = mode === 'ai' ? ['나', 'AI'] : (me === 0 ? ['나', '친구'] : ['친구', '나']);
  $('nameA').textContent = S.names[S.me]; $('nameB').textContent = S.names[1 - S.me];
  show('hud'); hideScreens();
  sound.init(); sound.setAmbience(ambience(), map === 'arena'); sound.whistle();
  camState.init = false; watchFrames = 0; whiteRun = 0;
}

function endToMenu() {
  if (S.net) { S.net.close(); S.net = null; }
  S.mode = 'menu'; S.game = null; S.snap = null;
  $('hud').classList.add('hide'); $('over').classList.remove('show');
  openMenu();
}
$('exit').addEventListener('click', endToMenu);
$('toMenu').addEventListener('click', endToMenu);
$('again').addEventListener('click', () => {
  $('over').classList.remove('show');
  if (S.mode === 'guest') { S.net.send({ type: 'again' }); return; }
  startMatch({ map: S.map, mode: S.mode, me: S.me });
  if (S.mode === 'host') S.net.send({ type: 'start', map: S.map });
});

// ---------------- loop ----------------
const clock = new THREE.Clock();
let acc = 0, fpsT = 0, fpsN = 0, timeT = 0;
const STEP = 1 / 120;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  timeT += dt; fpsT += dt; fpsN++;
  if (fpsT > 0.5) { $('fps').textContent = `${Math.round(fpsN / fpsT)} FPS`; fpsT = 0; fpsN = 0; }

  if (S.mode === 'ai' || S.mode === 'host') {
    const inp = readInput(); const w = toWorld(inp); const me = S.game.p[S.me];
    me.input.mx = w.x; me.input.mz = w.z; me.input.sprint = inp.sprint; me.input.shoot = inp.shoot;
    if (input.crossN !== S.lastCross) { me.input.cross = true; S.lastCross = input.crossN; }
    if (input.spinN !== S.lastSpin) { me.input.spin = true; S.lastSpin = input.spinN; }
    if (S.mode === 'host') {
      const o = S.game.p[1 - S.me], r = S.remote;
      Object.assign(o.input, { mx: r.inp.mx, mz: r.inp.mz, sprint: r.inp.sprint, shoot: r.inp.shoot });
      if (r.inp.crossN !== r.crossN) { o.input.cross = true; r.crossN = r.inp.crossN; }
      if (r.inp.spinN !== r.spinN) { o.input.spin = true; r.spinN = r.inp.spinN; }
    }
    acc += dt;
    while (acc >= STEP) { S.game.step(STEP); acc -= STEP; }
    S.snap = S.game.snapshot();
    const evs = S.game.events.splice(0);
    handleEvents(evs);
    if (S.mode === 'host') {
      S.pendingEvents.push(...evs);
      S.sendT += dt;
      if (S.sendT > 1 / 30) { S.sendT = 0; S.net.send({ type: 'snap', s: S.snap, e: S.pendingEvents.splice(0) }); }
    }
  } else if (S.mode === 'guest') {
    const inp = readInput(); const w = toWorld(inp);
    S.sendT += dt;
    if (S.sendT > 1 / 40) { S.sendT = 0; S.net.send({ type: 'in', i: { mx: w.x, mz: w.z, sprint: inp.sprint, shoot: inp.shoot, crossN: input.crossN, spinN: input.spinN } }); }
    S.snap = interpSnap();
  }

  if (world) {
    world.update(timeT, S.snap ? S.snap.hype : 0);
    if (S.snap) renderSnap(S.snap, dt);
    else menuCamera(dt);
    draw(); watchdog();
  }
}

// guest interpolation (render ~100ms behind the host)
function interpSnap() {
  const buf = S.snaps; if (!buf.length) return null;
  const now = performance.now() - 100;
  while (buf.length > 2 && buf[1].rt <= now) buf.shift();
  if (buf.length < 2 || buf[0].rt > now) return buf[buf.length - 1].s;
  const a = buf[0], b = buf[1], k = Math.min(1, (now - a.rt) / Math.max(1, b.rt - a.rt));
  const L = (x, y) => x + (y - x) * k;
  const LA = (x, y) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k;
  const s = JSON.parse(JSON.stringify(b.s));
  s.p.forEach((p, i) => { const pa = a.s.p[i], pb = b.s.p[i]; p.x = L(pa.x, pb.x); p.z = L(pa.z, pb.z); p.y = L(pa.y, pb.y); p.yaw = LA(pa.yaw, pb.yaw); if (pa.act === pb.act) p.actT = L(pa.actT, pb.actT); });
  s.b = { x: L(a.s.b.x, b.s.b.x), y: L(a.s.b.y, b.s.b.y), z: L(a.s.b.z, b.s.b.z) };
  return s;
}

// ---------------- rendering a snapshot ----------------
const camState = { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false, shake: 0 };
const prevBall = new THREE.Vector3(), ballBlend = new THREE.Vector3();
function renderSnap(s, dt) {
  // characters first (hands need to be posed before the ball is placed)
  s.p.forEach((p, i) => chars[i].update(dt, p, (p.hasBall || p.ballMode === 'follow' || p.ballMode === 'rim') ? s.b : null));
  // ball: physics position, but sits in the hands while a mocap move holds it; blends out on release
  const phys = new THREE.Vector3(s.b.x, s.b.y, s.b.z);
  let bp = phys.clone();
  const h = s.holder >= 0 ? chars[s.holder] : null;
  if (h && h.holdsBall && s.p[s.holder].hasBall) { const hb = h.handBall(); if (hb) { bp.copy(hb); ballBlend.copy(hb).sub(phys); } }
  else { ballBlend.multiplyScalar(Math.exp(-dt * 10)); bp.add(ballBlend); }
  const bv = bp.clone().sub(prevBall); prevBall.copy(bp);
  ballMesh.position.copy(bp);
  if (s.holder < 0) { // roll / backspin
    const sp = bv.length();
    if (sp > 1e-4 && sp < 1) { const axis = new THREE.Vector3(bv.z, 0, -bv.x).normalize(); if (axis.lengthSq() > 0) ballMesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, sp / 0.12 * (bv.y > 0 ? -1 : 1))); }
  } else { ballMesh.rotation.x += dt * 9; }
  // net
  world.hoop.stepNet(Math.min(dt, 1 / 30), { pos: bp, r: 0.12 });
  // hoop shake after dunk
  if (camState.rimShake > 0) { camState.rimShake -= dt; world.hoop.rim.position.y = COURT.rimY - Math.sin(camState.rimShake * 60) * 0.03 * camState.rimShake; } else world.hoop.rim.position.y = COURT.rimY;

  // camera: behind my player, looking toward the hoop
  const me = s.p[S.me];
  const pp = new THREE.Vector3(me.x, 0, me.z);
  const away = pp.clone().setY(0); if (away.lengthSq() < 0.01) away.set(0, 0, 1); away.normalize();
  // bias the view toward the action when the ball is loose/in flight
  const focus = s.holder < 0 ? bp.clone().setY(0) : pp;
  const target = pp.clone().addScaledVector(away, 6.2).setY(4.1);
  const look = new THREE.Vector3().lerpVectors(pp, new THREE.Vector3(0, 0, 0), 0.45).lerp(focus, 0.2).setY(1.2);
  if (!camState.init) { camState.pos.copy(target); camState.look.copy(look); camState.init = true; }
  camState.pos.lerp(target, 1 - Math.exp(-dt * 4)); camState.look.lerp(look, 1 - Math.exp(-dt * 5));
  camera.position.copy(camState.pos);
  if (camState.shake > 0) { camState.shake -= dt; const k = camState.shake * 0.12; camera.position.add(new THREE.Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, 0)); }
  camera.lookAt(camState.look);
  if (window.__camOverride) { const o = window.__camOverride(s); camera.position.set(...o.pos); camera.lookAt(...o.look); }

  updateHUD(s);
}

let menuT = 0;
function menuCamera(dt) {
  menuT += dt * 0.12;
  camera.position.set(Math.sin(menuT) * 9, 3.6, 5 + Math.cos(menuT) * 9);
  camera.lookAt(0, 1.6, 2);
  world.hoop.stepNet(Math.min(dt, 1 / 30), null);
  if (chars.length) {
    const demo = { x: 1.2, z: 4.5, y: 0, yaw: Math.PI + 0.3, vx: 0, vz: 0, hasBall: true, ballHand: 'R', ballMode: 'dribble', act: '', defense: false };
    const t = performance.now() / 1000, ph = (t / 0.52) % 1;
    const yaw = demo.yaw, fw = 0.3;
    const bp = { x: demo.x + Math.sin(yaw) * fw - Math.cos(yaw) * 0.34, y: 0.12 + 0.72 * Math.abs(1 - 2 * ph) ** 1.5, z: demo.z + Math.cos(yaw) * fw + Math.sin(yaw) * 0.34 };
    ballMesh.position.set(bp.x, bp.y, bp.z);
    chars[0].update(dt, demo, bp);
    chars[1].update(dt, { x: 0.6, z: 2.9, y: 0, yaw: 0.2, vx: 0, vz: 0, hasBall: false, act: '', defense: true }, null);
  }
}

// ---------------- HUD ----------------
const meterEl = $('meter'), fillEl = meterEl.querySelector('.fill'), zoneEl = meterEl.querySelector('.zone'), goodEl = meterEl.querySelector('.good'), lblEl = meterEl.querySelector('.lbl');
let meterHold = 0, lastStatus = '';
function updateHUD(s) {
  const me = s.p[S.me], op = s.p[1 - S.me];
  $('scoreA').textContent = me.pts; $('scoreB').textContent = op.pts;
  document.querySelector('.team.me').classList.toggle('poss', s.holder === S.me);
  document.querySelector('.team.op').classList.toggle('poss', s.holder === 1 - S.me);
  let st = s.phase === 'reset' ? '득점!' : s.holder === S.me ? (s.needsClear ? '클리어 필요' : '공격') : s.holder === 1 - S.me ? '수비' : '루즈볼';
  if (st !== lastStatus) { $('status').textContent = st; lastStatus = st; }
  $('clear').classList.toggle('hide', !(s.needsClear && s.holder === S.me));
  // buttons switch labels on defense
  const def = s.holder !== S.me;
  setBtn('bShoot', def ? '블록' : '슛', def); setBtn('bCross', def ? '뺏기' : '크로스', def); setBtn('bSpin', def ? '뺏기' : '스핀', def);
  // shot meter above my head
  const m = me.meter;
  if (m) {
    meterHold = 0.7;
    const head = new THREE.Vector3(me.x, 2.55 + me.y, me.z).project(camera);
    meterEl.style.left = `${(head.x * 0.5 + 0.5) * innerWidth}px`; meterEl.style.top = `${(-head.y * 0.5 + 0.5) * innerHeight - 8}px`;
    const span = m.max;
    fillEl.style.width = `${Math.min(1, m.t / span) * 100}%`;
    zoneEl.style.left = `${(m.ideal - m.w) / span * 100}%`; zoneEl.style.width = `${(2 * m.w) / span * 100}%`;
    goodEl.style.left = `${(m.ideal - m.w * 2.4) / span * 100}%`; goodEl.style.width = `${(4.8 * m.w) / span * 100}%`;
    meterEl.classList.remove('hide');
  } else if (meterHold > 0) { meterHold -= 1 / 60; if (meterHold <= 0) { meterEl.classList.add('hide'); lblEl.textContent = ''; } }
}
const btnState = {};
function setBtn(id, label, def) {
  const k = label + def; if (btnState[id] === k) return; btnState[id] = k;
  const el = $(id); el.querySelector('.l').textContent = label; el.classList.toggle('def', def);
}
function pop(text, cls = 'w', sub = '') {
  const d = document.createElement('div'); d.className = `pop ${cls}`; d.innerHTML = '';
  d.textContent = text; if (sub) { const s = document.createElement('small'); s.textContent = sub; d.appendChild(s); }
  $('pops').appendChild(d); setTimeout(() => d.remove(), 1500);
}

// ---------------- events -> sound / effects ----------------
const GRADE = { perfect: ['완벽!', 'perfect'], good: ['좋음', 'good'], early: ['빠름', 'bad'], late: ['늦음', 'bad'], veryEarly: ['너무 빠름', 'bad'], veryLate: ['너무 늦음', 'bad'] };
function distToCam(x, y, z) { return camera.position.distanceTo(new THREE.Vector3(x, y, z)); }
function handleEvents(evs) {
  const s = S.snap;
  for (const e of evs) {
    switch (e.type) {
      case 'bounce': { const p = s.p[e.p]; sound.bounce(1, distToCam(p.x, 0, p.z) / 4); break; }
      case 'floor': sound.bounce(e.strength, distToCam(s.b.x, 0, s.b.z) / 4); break;
      case 'rim': sound.rim(e.strength); break;
      case 'board': sound.board(e.strength); break;
      case 'net': break;
      case 'move': sound.squeak(); if (Math.random() < 0.5) setTimeout(() => sound.squeak(), 120); break;
      case 'release':
        if (e.p === S.me && GRADE[e.grade]) { const [t, c] = GRADE[e.grade]; lblEl.textContent = t; lblEl.className = `lbl ${c}`; if (e.grade === 'perfect') sound.perfectChime(); }
        break;
      case 'score': {
        sound.swish(e.swish || e.dunk);
        world.hoop.swish(e.dunk ? 2 : 1.3);
        const mine = e.p === S.me;
        const label = e.dunk ? '덩크!' : e.pts === 3 ? '+3' : '+2';
        pop(label, mine ? (e.swish ? 'g' : 'o') : 'b', e.swish ? '클린 스위시' : (mine ? '' : S.names[e.p]));
        sound.cheer(currentMap === 'arena' ? 1 : 0.6);
        if (e.dunk) { camState.shake = 0.5; camState.rimShake = 0.6; }
        break;
      }
      case 'dunk': sound.rim(3); camState.shake = 0.4; break;
      case 'steal': pop('스틸!', e.p === S.me ? 'g' : 'r'); sound.ooh(); break;
      case 'block': pop('블록!', e.p === S.me ? 'g' : 'r'); sound.ooh(); sound.cheer(0.6); break;
      case 'fall': pop(e.why === 'ankle' ? '앵클 브레이크!' : '헛방! 넘어짐', e.p === S.me ? 'r' : 'g'); sound.ooh(); break;
      case 'needClear': if (e.p === S.me) pop('클리어 먼저!', 'o', '3점 라인 밖으로'); break;
      case 'mustClear': if (e.p === S.me) pop('공격권!', 'o', '3점 라인 밖으로 빼세요'); break;
      case 'cleared': if (e.p === S.me) pop('클리어', 'g'); break;
      case 'check': sound.whistle(); break;
      case 'win': {
        sound.cheer(1.4);
        setTimeout(() => showOver(e.p), 1600);
        break;
      }
    }
  }
}

function showOver(w) {
  const s = S.snap; const me = s.p[S.me], op = s.p[1 - S.me];
  $('overTitle').innerHTML = w === S.me ? '<span>승리!</span>' : '패배';
  $('overScore').textContent = `${me.pts} : ${op.pts}`;
  const st = S.game ? S.game.p : null;
  if (st) {
    const a = st[S.me].stats, b = st[1 - S.me].stats;
    $('overStats').innerHTML = `<span></span><b>${S.names[S.me]}</b><b>${S.names[1 - S.me]}</b>` +
      `<span>야투</span><span>${a.fg}/${a.fga}</span><span>${b.fg}/${b.fga}</span>` +
      `<span>덩크</span><span>${a.dunks}</span><span>${b.dunks}</span>` +
      `<span>스틸</span><span>${a.steals}</span><span>${b.steals}</span>`;
  } else $('overStats').innerHTML = '';
  $('over').classList.add('show');
}

// ---------------- menu ----------------
function show(id) { $(id).classList.remove('hide'); }
function hideScreens() { for (const id of ['menu', 'loading', 'over']) $(id).classList.remove('show'); }
const steps = ['stepMode', 'stepJoin', 'stepMap', 'stepHost'];
function step(id) { for (const s of steps) $(s).classList.toggle('hide', s !== id); }
let menuMode = 'ai';
function openMenu() {
  hideScreens(); $('menu').classList.add('show'); step('stepMode');
  if (currentMap !== S.map || !world) setupWorld(S.map);
  S.snap = null;
}
const MAP_ART = {
  arena: 'radial-gradient(ellipse at 50% 20%,#ffe6b0 0,transparent 30%),linear-gradient(#0b0c14 0,#0b0c14 45%,#c99a62 45%,#b88550 100%)',
  rooftop: 'radial-gradient(circle at 70% 25%,#ff3da8 0,transparent 18%),radial-gradient(circle at 25% 30%,#36e0ff 0,transparent 15%),linear-gradient(#060814 0,#121a3a 50%,#1f4f8a 50%,#173a66 100%)',
  beach: 'radial-gradient(circle at 50% 46%,#ffe08a 0,#ff9a4a 10%,transparent 26%),linear-gradient(#3b4a8a 0,#ff8a5a 40%,#ffb37a 48%,#2f6b4f 50%,#244f3b 100%)',
};
$('maps').innerHTML = MAPS.map((m) => `<button class="map${m.id === S.map ? ' on' : ''}" data-map="${m.id}"><div class="art" style="background:${MAP_ART[m.id]}"></div><div class="cap"><b>${m.name}</b><small>${m.desc}</small></div></button>`).join('');
$('maps').addEventListener('click', (e) => {
  const b = e.target.closest('.map'); if (!b) return; sound.init(); sound.click();
  S.map = b.dataset.map; for (const x of $('maps').children) x.classList.toggle('on', x === b);
  setupWorld(S.map);
});
$('diffRow').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.diff = +b.dataset.diff; for (const x of $('diffRow').querySelectorAll('button')) x.classList.toggle('on', x === b); });
$('stepMode').addEventListener('click', (e) => {
  const b = e.target.closest('.opt'); if (!b) return; sound.init(); sound.click();
  menuMode = b.dataset.mode;
  if (menuMode === 'join') { step('stepJoin'); setTimeout(() => $('joinCode').focus(), 50); return; }
  $('diffRow').classList.toggle('hide', menuMode !== 'ai');
  $('startGo').textContent = menuMode === 'host' ? '방 만들기' : '경기 시작';
  step('stepMap');
});
for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => { if (S.net) { S.net.close(); S.net = null; } step('stepMode'); });
$('startGo').addEventListener('click', async () => {
  sound.init(); sound.click();
  if (menuMode === 'ai') { startMatch({ map: S.map, mode: 'ai' }); return; }
  // host an online room
  step('stepHost'); $('hostMsg').textContent = '방을 만드는 중…'; $('hostCode').textContent = '-----';
  const net = new Net(); S.net = net;
  for (let tries = 0; tries < 3; tries++) {
    try { const code = await net.host(Net.code()); $('hostCode').textContent = code; $('hostMsg').textContent = '친구를 기다리는 중…'; break; }
    catch (err) { net.close(); if (tries === 2) { $('hostMsg').textContent = '연결 서버에 접속하지 못했어요. 잠시 후 다시 시도하세요.'; return; } }
  }
  net.onOpen = () => { net.send({ type: 'start', map: S.map }); startMatch({ map: S.map, mode: 'host', me: 0 }); };
  net.onData = (d) => {
    if (d.type === 'in') S.remote.inp = d.i;
    if (d.type === 'again') { $('over').classList.remove('show'); startMatch({ map: S.map, mode: 'host', me: 0 }); net.send({ type: 'start', map: S.map }); }
  };
  net.onClose = () => { if (S.mode === 'host') { pop('친구 연결 끊김', 'r'); setTimeout(endToMenu, 1500); } };
});
$('copyCode').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('hostCode').textContent); $('copyCode').textContent = '복사됨'; } catch (e) { $('copyCode').textContent = '직접 입력해 주세요'; } });
$('joinGo').addEventListener('click', async () => {
  const code = $('joinCode').value.trim().toUpperCase(); if (code.length < 4) { $('joinMsg').textContent = '코드를 확인해 주세요.'; return; }
  $('joinMsg').textContent = '연결 중…';
  const net = new Net(); S.net = net;
  net.onData = (d) => {
    if (d.type === 'start') { S.snaps = []; startMatch({ map: d.map, mode: 'guest', me: 1 }); }
    if (d.type === 'snap') {
      S.snaps.push({ rt: performance.now(), s: d.s });
      if (S.snaps.length > 12) S.snaps.shift();
      S.snap = d.s; handleEvents(d.e || []);
      if (d.s.phase === 'over' && !$('over').classList.contains('show') && d.e.some((x) => x.type === 'win')) { /* handled by win event */ }
    }
  };
  net.onClose = () => { if (S.mode === 'guest') { pop('호스트 연결 끊김', 'r'); setTimeout(endToMenu, 1500); } };
  try { await net.join(code); $('joinMsg').textContent = '연결됨! 곧 시작합니다.'; }
  catch (e) { console.warn('join failed', e && (e.type || e.message)); $('joinMsg').textContent = e && e.type === 'peer-unavailable' ? '방을 찾지 못했어요. 코드를 확인해 주세요.' : '연결이 안 돼요. 잠시 후 다시 시도하거나 와이파이/LTE를 바꿔 보세요.'; net.close(); S.net = null; }
});
$('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinGo').click(); });

// ---------------- boot ----------------
(async () => {
  setLoad(0.05, '코트 준비 중…');
  try { await loadAssets(); }
  catch (e) { console.error(e); $('loadtxt').textContent = '캐릭터를 불러오지 못했어요. 새로고침해 주세요.'; return; }
  setLoad(1, '완료');
  setupWorld(S.map);
  $('loading').classList.remove('show');
  openMenu();
  frame();
  // debug hooks for automated tests
  window.__hoops = { S, startMatch, input, keys, btn, renderer };
})();
