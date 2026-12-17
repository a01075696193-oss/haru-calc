// 효과: 파티클(연기/먼지/스파크/물보라), 스키드 마크, 비, 속도감 포스트 패스
import * as THREE from 'three';
import { clamp, lerp, rng } from './util.js';

// ---------- 파티클 풀 ----------
const PVS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC; uniform float uScale;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.5), 0.0, 220.0); vA = aAlpha; vC = aColor; }`;
const PFS = `
varying float vA; varying vec3 vC; uniform float uAdd;
void main(){ vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float a = smoothstep(1.0, 0.0, r); a = a * a * (3.0 - 2.0 * a);
  if (uAdd > 0.5) { a = pow(a, 1.6); gl_FragColor = vec4(vC * (1.0 + 2.0 * a) , a * vA); }
  else gl_FragColor = vec4(vC, a * vA); }`;

class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0; this.head = 0;
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.life.fill(-1);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uScale: { value: 800 }, uAdd: { value: additive ? 1 : 0 } } });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5; scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, a0, r, g, b, drag = 1.5, grav = 0) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0; this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b; this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt, scale) {
    this.mat.uniforms.uScale.value = scale; const N = this.max;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt; const k = 1 - this.life[i] / this.maxLife[i];
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt; this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k; this.alpha[i] = this.a0[i] * (1 - k) * Math.min(1, k * 8);
    }
    const g = this.geo; g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true; g.attributes.aColor.needsUpdate = true;
  }
}

// ---------- 스키드 마크 ----------
class Skids {
  constructor(scene, max = 3600) {
    this.max = max; this.head = 0; this.pos = new Float32Array(max * 12); this.alpha = new Float32Array(max * 4); this.last = [null, null, null, null];
    const idx = new Uint32Array(max * 6); for (let i = 0; i < max; i++) { const a = i * 4; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.015,0.015,0.017, vA * 0.62); }' });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  // wheel: 0..3, 위치 (x,y,z), 진행 방향 (dx,dz), 강도
  add(w, x, y, z, dx, dz, k, width = 0.36) {
    const last = this.last[w];
    if (k < 0.12) { this.last[w] = null; return; }
    if (!last) { this.last[w] = { x, y, z, dx, dz }; return; }
    const sx = x - last.x, sz = z - last.z, d = Math.hypot(sx, sz);
    if (d < 0.35) return; if (d > 8) { this.last[w] = { x, y, z, dx, dz }; return; }
    const i = this.head; this.head = (this.head + 1) % this.max;
    const nx1 = -last.dz * width * 0.5, nz1 = last.dx * width * 0.5, nx2 = -dz * width * 0.5, nz2 = dx * width * 0.5, o = i * 12, ya = 0.035;
    this.pos[o] = last.x + nx1; this.pos[o + 1] = last.y + ya; this.pos[o + 2] = last.z + nz1; this.pos[o + 3] = last.x - nx1; this.pos[o + 4] = last.y + ya; this.pos[o + 5] = last.z - nz1;
    this.pos[o + 6] = x + nx2; this.pos[o + 7] = y + ya; this.pos[o + 8] = z + nz2; this.pos[o + 9] = x - nx2; this.pos[o + 10] = y + ya; this.pos[o + 11] = z - nz2;
    const a = clamp(k, 0.15, 1); this.alpha[i * 4] = this.alpha[i * 4 + 1] = this.last[w].k ?? a; this.alpha[i * 4 + 2] = this.alpha[i * 4 + 3] = a;
    this.last[w] = { x, y, z, dx, dz, k: a }; this.dirty = true;
    const g = this.geo; g.attributes.position.addUpdateRange(o, 12); g.attributes.aA.addUpdateRange(i * 4, 4); g.attributes.position.needsUpdate = true; g.attributes.aA.needsUpdate = true;
  }
  clear() { this.alpha.fill(0); this.geo.attributes.aA.needsUpdate = true; this.last.fill(null); }
}

// ---------- 비 ----------
class Rain {
  constructor(scene) {
    const N = 2600, pos = new Float32Array(N * 2 * 3), end = new Float32Array(N * 2), r = rng(7);
    for (let i = 0; i < N; i++) { const x = r(), y = r(), z = r(); for (let k = 0; k < 2; k++) { pos.set([x, y, z], (i * 2 + k) * 3); end[i * 2 + k] = k; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uVel: { value: new THREE.Vector3() }, uWet: { value: 0 }, uBox: { value: new THREE.Vector3(60, 32, 60) } },
      vertexShader: `attribute float aEnd; uniform vec3 uCam; uniform float uT; uniform vec3 uVel; uniform vec3 uBox; varying float vF;
        void main(){ vec3 base = position * uBox; vec3 p = mod(base - uCam + vec3(0.0, -uT * 24.0, 0.0), uBox) - uBox * 0.5; vec3 rel = vec3(1.5, -24.0, 0.5) - uVel; vec3 w = uCam + p - rel * 0.022 * aEnd;
          vF = (1.0 - aEnd * 0.7) * (1.0 - smoothstep(14.0, 30.0, length(p))); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: 'varying float vF; uniform float uWet; void main(){ gl_FragColor = vec4(0.82,0.88,1.0, vF * 0.42 * uWet); }' });
    this.lines = new THREE.LineSegments(g, this.mat); this.lines.frustumCulled = false; this.lines.visible = false; this.lines.renderOrder = 6; scene.add(this.lines);
  }
  update(t, cam, vel, wet) { this.lines.visible = wet > 0.12; this.mat.uniforms.uWet.value = clamp(wet, 0, 1); this.mat.uniforms.uT.value = t; this.mat.uniforms.uCam.value.copy(cam.position); this.mat.uniforms.uVel.value.copy(vel); }
}

// ---------- 레이싱 라인 ----------
class LineGuide {
  constructor(scene, track, world) {
    this.track = track; this.n = 110; const n = this.n;
    this.pos = new Float32Array(n * 2 * 3), this.col = new Float32Array(n * 2 * 3);
    const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false; scene.add(this.mesh);
    // 색: 제동/가속/유지
    const prof = track.baseProfile, N = track.N; this.c = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = prof[i], b = prof[(i + 6) % N], rat = b / a; let r, gg, bb;
      if (rat < 0.985) { r = 1; gg = 0.12; bb = 0.1; } else if (rat > 1.012) { r = 0.2; gg = 1; bb = 0.35; } else { r = 1; gg = 0.82; bb = 0.12; }
      this.c[i * 3] = r; this.c[i * 3 + 1] = gg; this.c[i * 3 + 2] = bb;
    }
    // 브레이크 구간 전체를 앞쪽으로 확장 (브레이킹 포인트 미리 표시)
    for (let i = N - 1; i >= 0; i--) { /* 한 번 평탄화 */ }
  }
  set visible(v) { this.mesh.visible = v; } get visible() { return this.mesh.visible; }
  update(s, world) {
    if (!this.mesh.visible) return; const T = this.track, N = T.N, n = this.n, step = 4, i0 = Math.floor(s / T.ds);
    for (let k = 0; k < n; k++) {
      const i = (i0 + 1 + k * 2) % N, x = T.lineX[i], z = T.lineZ[i], y = T.y[i] + 0.06, nx = T.nx[i], nz = T.nz[i]; const hw = 0.55 * (k < 6 ? k / 6 : 1);
      this.pos[k * 6] = x + nx * hw; this.pos[k * 6 + 1] = y; this.pos[k * 6 + 2] = z + nz * hw; this.pos[k * 6 + 3] = x - nx * hw; this.pos[k * 6 + 4] = y; this.pos[k * 6 + 5] = z - nz * hw;
      for (let j = 0; j < 6; j += 3) { this.col[k * 6 + j] = this.c[i * 3]; this.col[k * 6 + j + 1] = this.c[i * 3 + 1]; this.col[k * 6 + j + 2] = this.c[i * 3 + 2]; }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

// ---------- 포스트 프로세싱: 속도감 ----------
export const SpeedShader = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uChroma: { value: 0.0006 }, uVig: { value: 0.32 }, uTime: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: 1 }, uWetLens: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSpeed, uChroma, uVig, uTime, uFlash, uAspect, uWetLens; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0)); vec2 dir = normalize(c + 1e-5);
      // 방사형 블러 (가장자리만)
      float blur = uSpeed * 0.034 * smoothstep(0.03, 0.34, r2);
      vec3 col = vec3(0.0); float tw = 0.0;
      for (int i = 0; i < 9; i++) { float t = float(i) / 8.0; float w = 1.0 - t * 0.55; vec2 uv = vUv - c * blur * t;
        vec2 ca = c * (uChroma + r2 * 0.012 * uSpeed) ; col.r += texture2D(tDiffuse, uv - ca * (1.0 + t)).r * w; col.g += texture2D(tDiffuse, uv).g * w; col.b += texture2D(tDiffuse, uv + ca * (1.0 + t)).b * w; tw += w; }
      col /= tw;
      float vg = smoothstep(0.1, 0.62 + 0.0, r2 * 1.5); col *= 1.0 - vg * uVig;
      col += uFlash * vec3(1.0, 0.35, 0.2) * smoothstep(0.05, 0.4, r2) * 0.5;
      col += (h(vUv * 1000.0 + uTime) - 0.5) * 0.012;
      gl_FragColor = vec4(col, 1.0);
    }`,
};


// ---------- 부스트 패드 ----------
const PAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const PAD_FS = `
  uniform float uTime, uAct; varying vec2 vUv;
  void main(){
    float x = abs(vUv.x - 0.5) * 2.0;
    float f = vUv.y * 3.0 - uTime * 2.4;
    float chev = fract(f + x * 0.62);
    float band = smoothstep(0.0, 0.08, chev) * (1.0 - smoothstep(0.40, 0.52, chev));
    float edge = smoothstep(0.80, 0.96, x);
    float fade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    float a = clamp(band * 0.95 + edge * 0.85 + 0.16, 0.0, 1.0) * fade;
    vec3 col = mix(vec3(0.05, 0.75, 1.0), vec3(1.0, 0.82, 0.25), band) * (1.5 + edge * 1.3 + uAct * 2.5);
    gl_FragColor = vec4(col, a * (0.8 + 0.2 * sin(uTime * 9.0)));
  }`;

export class BoostPads {
  constructor(scene, track) {
    const T = track, L = T.L, N = T.N; this.track = track; this.pads = []; this.t = 0;
    const kapAt = (s) => Math.abs(T.kap[Math.floor((((s % L) + L) % L) / T.ds) % N]);
    const bend = (s) => { let m = 0; for (let k = -44; k <= 44; k += 8) m = Math.max(m, kapAt(s + k)); return m; };
    const count = clamp(Math.round(L / 640), 5, 8), win = L / count * 0.42;
    for (let k = 0; k < count; k++) {
      const target = L * (k + 0.5) / count; let best = null, bv = 1e9;
      for (let o = -win; o <= win; o += 6) {
        const s = ((target + o) % L + L) % L; if (s > L - 190 || s < 170) continue;       // 그리드/출발선 근처는 제외
        const b = bend(s) * 1000; if (b > 3.6) continue;                                     // 충분히 곧은 곳만
        let mx = 0; for (let k = 0; k <= 320; k += 16) mx = Math.max(mx, T.baseProfile[Math.floor((((s + k) % L) + L) % L / T.ds) % N]);
        const ratio = T.baseProfile[Math.floor(s / T.ds) % N] / mx;                          // 낮을수록 '코너 탈출 후 가속 구간'
        const sc = b + ratio * 4 + Math.abs(o) * 0.0012; if (sc < bv) { bv = sc; best = s; }
      }
      if (best == null) continue;
      this.pads.push(this._make(scene, best));
    }
  }
  _make(scene, s0) {
    const T = this.track, d0 = T.sampleLine(T.lineD, s0), hw = 2.7, len = 15, seg = 8, pos = [], uv = [], idx = [], p = {};
    for (let j = 0; j <= seg; j++) {
      const s = s0 - len / 2 + len * j / seg; T.pointAt(s, d0, p); const nx = p.tz, nz = -p.tx, y = p.y + 0.075;      // 왼쪽 법선 (tz,-tx)
      pos.push(p.x + nx * hw, y, p.z + nz * hw, p.x - nx * hw, y, p.z - nz * hw); uv.push(0, j / seg, 1, j / seg);
      if (j < seg) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({ vertexShader: PAD_VS, fragmentShader: PAD_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uTime: { value: 0 }, uAct: { value: 0 } } });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; scene.add(mesh);
    T.pointAt(s0, d0, p); return { s: s0, d: d0, x: p.x, z: p.z, mat, cd: 0, act: 0 };
  }
  // 플레이어가 패드를 밟았는지: 밟은 패드를 돌려준다
  update(dt, t, s, d) {
    const L = this.track.L; let hit = null;
    for (const pd of this.pads) {
      pd.mat.uniforms.uTime.value = t; pd.act = Math.max(0, pd.act - dt * 1.6); pd.mat.uniforms.uAct.value = pd.act; pd.cd -= dt;
      let ds = (s ?? 0) - pd.s; ds = ds - Math.round(ds / L) * L;
      if (s != null && pd.cd <= 0 && Math.abs(ds) < 8.5 && Math.abs(d - pd.d) < 3.3) { pd.cd = 2.5; pd.act = 1; hit = pd; }
    }
    return hit;
  }
}

export class FX {
  constructor(scene, track, world) {
    this.scene = scene; this.smoke = new Particles(scene, 700, false); this.sparks = new Particles(scene, 260, true);
    this.skids = new Skids(scene); this.rain = new Rain(scene); this.guide = new LineGuide(scene, track, world); this.pads = new BoostPads(scene, track); this.R = rng(99); this.track = track; this.sparkT = 0;
  }
  update(dt, t, cam, camVel, wet, viewH) {
    const scale = viewH / (2 * Math.tan(cam.fov * Math.PI / 360));
    this.smoke.update(dt, scale); this.sparks.update(dt, scale * 0.25); this.rain.update(t, cam, camVel, wet);
  }
  // 타이어 연기: 위치(바퀴), 차 속도 벡터
  tireSmoke(x, y, z, vx, vz, k, off = 0, wet = 0) {
    const R = this.R; if (k < 0.15) return;
    const white = off ? 0.55 : 0.84 - wet * 0.1, c = off ? [0.5, 0.42, 0.32] : [white, white, white];
    this.smoke.emit(x + (R() - 0.5) * 0.3, y + 0.15, z + (R() - 0.5) * 0.3, vx * 0.35 + (R() - 0.5) * 1.5, 0.8 + R() * 1.4, vz * 0.35 + (R() - 0.5) * 1.5, 0.9 + R() * 0.9, 0.7, 3.0 + k * 3, 0.38 * k, c[0], c[1], c[2], 1.8, -0.3);
  }
  dust(x, y, z, vx, vz, grav = 0) { const R = this.R; this.smoke.emit(x + (R() - 0.5) * 0.6, y + 0.1, z + (R() - 0.5) * 0.6, vx * 0.3 + (R() - 0.5) * 3, 1 + R() * 2.2, vz * 0.3 + (R() - 0.5) * 3, 0.9 + R() * 0.9, 0.5, 2.4, 0.5, grav ? 0.45 : 0.55, grav ? 0.42 : 0.48, grav ? 0.4 : 0.38, 2.2, 1.2); }
  spark(x, y, z, vx, vz) { const R = this.R; for (let i = 0; i < 3; i++) this.sparks.emit(x + (R() - 0.5) * 0.5, y + 0.06, z + (R() - 0.5) * 0.5, vx * 0.15 + (R() - 0.5) * 6, 1 + R() * 3, vz * 0.15 + (R() - 0.5) * 6, 0.35 + R() * 0.4, 0.13, 0.05, 1, 1.0, 0.55, 0.2, 0.4, 9); }
  spray(x, y, z, vx, vz, k) { const R = this.R; if (k < 0.1) return; this.smoke.emit(x + (R() - 0.5) * 0.5, y + 0.2, z + (R() - 0.5) * 0.5, vx * 0.18 + (R() - 0.5) * 2, 1.5 + R() * 2, vz * 0.18 + (R() - 0.5) * 2, 0.8 + R() * 0.8, 0.8, 4.4, 0.2 * k, 0.78, 0.82, 0.86, 1.6, -0.2); }
  boostFlame(x, y, z, vx, vz) { const R = this.R; this.sparks.emit(x + (R() - 0.5) * 0.3, y + 0.3, z + (R() - 0.5) * 0.3, vx * 0.55 + (R() - 0.5) * 2, 0.4 + R() * 1.2, vz * 0.55 + (R() - 0.5) * 2, 0.35 + R() * 0.25, 0.5, 0.1, 1, 0.3, 0.75, 1.0, 2.5, 0); }
  launchSmoke(x, y, z, vx, vz) { const R = this.R; for (let i = 0; i < 2; i++) this.smoke.emit(x + (R() - 0.5), y + 0.15, z + (R() - 0.5), vx * 0.2 + (R() - 0.5) * 2, 0.6 + R(), vz * 0.2 + (R() - 0.5) * 2, 1.2 + R(), 1, 5, 0.5, 0.92, 0.92, 0.92, 1.3, -0.2); }
}
