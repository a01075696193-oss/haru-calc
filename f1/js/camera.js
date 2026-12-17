// 카메라 리그: 추적(원/근), 칵핏, T-캠, 중계(TV) 카메라, 인트로 플라이오버, 피니시 오빗
import * as THREE from 'three';
import { clamp, lerp, damp, smooth, wrapPI } from './util.js';

export const CAM_NAMES = ['추적 (뒤)', '추적 (근접)', '칵핏', 'T-캠', '중계'];
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class CameraRig {
  constructor(camera, track, world) {
    this.cam = camera; this.track = track; this.world = world;
    this.mode = 0; this.yawC = 0; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.fov = 62; this.roll = 0;
    this.blend = 1; this.t = 0; this.shake = 0; this.lookBack = 0; this.initialized = false; this.tvIdx = -1; this.tvPos = new THREE.Vector3(); this.tvFov = 40; this.orbit = 0;
    // 중계 카메라 위치 (트랙 따라 배치)
    this.tv = []; const L = track.L, step = 330;
    for (let s = 120, k = 0; s < L; s += step, k++) {
      const side = k % 2 ? 1 : -1; const kk = track.kap[Math.floor(s / track.ds) % track.N];
      const sd = Math.abs(kk) > 1 / 200 ? -Math.sign(kk) : side;       // 코너 바깥쪽
      const p = track.pointAt(s, sd * (track.w + 13 + (k % 3) * 4)); const gy = world.heightAt ? world.heightAt(p.x, p.z) : p.y;
      this.tv.push({ s, x: p.x, z: p.z, y: Math.max(gy, p.y - 0.5) + 3.2 + (k % 3) * 1.4 });
    }
  }
  setMode(m) { this.mode = ((m % CAM_NAMES.length) + CAM_NAMES.length) % CAM_NAMES.length; this.blend = 0.0; this.tvIdx = -1; return this.mode; }
  next() { return this.setMode(this.mode + 1); }
  get hideHelmet() { return this.mode === 2; }

  // 차량 시각 상태: {x,y,z,yaw,pitch,roll,speed,vyaw(속도 방향),ay,kerbShake,impact}
  update(dt, c, o = {}) {
    const cam = this.cam; this.t += dt;
    const sp = c.speed, fwdx = Math.sin(c.yaw), fwdz = Math.cos(c.yaw);
    // 속도 방향과 차체 방향을 섞어 드리프트 시 카메라가 따라오도록
    let tgtYaw = c.yaw; if (sp > 12) { const dy = wrapPI(c.vyaw - c.yaw); tgtYaw = c.yaw + clamp(dy, -0.5, 0.5) * 0.45; }
    if (!this.initialized) { this.yawC = tgtYaw; this.initialized = true; }
    this.yawC = this.yawC + wrapPI(tgtYaw - this.yawC) * (1 - Math.exp(-(4.5 + sp * 0.02) * dt));
    // 쉐이크
    const sh = (c.kerbShake || 0) * 0.018 + (o.shake || 0) * 0.03 + clamp(sp / 95, 0, 1) * 0.0035;
    this.shake = Math.max(this.shake * Math.exp(-6 * dt), sh);
    const tt = this.t, shx = (Math.sin(tt * 61) + Math.sin(tt * 37.7 + 1)) * this.shake, shy = (Math.sin(tt * 53 + 2) + Math.sin(tt * 29)) * this.shake;
    let tfov = 62, troll = 0;
    const lb = this.lookBack = damp(this.lookBack, o.lookBack ? 1 : 0, 10, dt);

    if (this.mode <= 1) {
      const near = this.mode === 1;
      const dist = (near ? 5.7 : 8.4) + sp * (near ? 0.014 : 0.02), h = (near ? 1.75 : 2.55) + sp * 0.004;
      const side = c.ay ? clamp(-c.ay * 0.004, -0.5, 0.5) : 0;
      const ty = this.yawC + Math.PI * lb;
      _v.set(c.x - Math.sin(ty) * dist + Math.cos(ty) * side, c.y + h, c.z - Math.cos(ty) * dist - Math.sin(ty) * side);
      const lookAhead = (near ? 9 : 13) * (1 - lb * 2);
      _v2.set(c.x + Math.sin(ty) * lookAhead, c.y + (near ? 0.85 : 1.1), c.z + Math.cos(ty) * lookAhead);
      const k = this.blend < 1 ? 1 - Math.exp(-3 * dt) : 1 - Math.exp(-22 * dt);
      if (this.blend < 1 || !this.pos.lengthSq()) this.pos.lerp(_v, k); else this.pos.copy(_v);
      this.look.lerp(_v2, this.blend < 1 ? k : 1 - Math.exp(-30 * dt));
      this.blend = Math.min(1, this.blend + dt * 1.2);
      tfov = (near ? 66 : 60) + clamp(sp / 95, 0, 1) * (near ? 20 : 14); troll = clamp(-c.ay * 0.0011, -0.05, 0.05);
      cam.position.copy(this.pos); cam.position.x += shx; cam.position.y += shy * 1.3;
      cam.up.set(0, 1, 0); cam.lookAt(this.look); cam.rotateZ(troll);
    } else if (this.mode === 2 || this.mode === 3) {
      // 차체 좌표계 기반 (칵핏: 헬멧 위치 / T-캠: 에어박스 위)
      _e.set(-(c.slopeAng || 0) + c.pitch, c.yaw + Math.PI * lb, -c.roll, 'YXZ'); _q.setFromEuler(_e);
      const cock = this.mode === 2;
      const lean = clamp(-(c.ay || 0) * 0.0016, -0.07, 0.07);
      _v.set(cock ? lean : 0, cock ? 0.93 : 1.28, cock ? 0.16 - (c.ax || 0) * 0.0004 : -0.42).applyQuaternion(_q).add(_v2.set(c.x, c.y, c.z));
      this.pos.copy(_v); cam.position.copy(_v); cam.position.x += shx * 0.6; cam.position.y += shy * 0.6;
      cam.quaternion.copy(_q);
      // 코너 안쪽으로 시선 이동
      const yawLook = clamp(-(c.r || 0) * 0.16, -0.22, 0.22) * (cock ? 1 : 0.4);
      cam.rotateY(Math.PI + yawLook);   // 모델 +z 가 전방, three 카메라는 -z 를 봄 → 180° 회전
      tfov = cock ? 86 + clamp(sp / 95, 0, 1) * 10 : 70 + clamp(sp / 95, 0, 1) * 10;
      this.blend = 1; this.look.set(c.x + fwdx * 20, c.y, c.z + fwdz * 20);
    } else {
      // 중계 카메라: 플레이어 앞쪽의 가장 가까운 고정 카메라
      const L = this.track.L; let best = -1, bd = 1e9;
      for (let i = 0; i < this.tv.length; i++) { let ds = this.tv[i].s - c.s; if (ds < -40) ds += L; if (ds > -40 && ds < bd) { bd = ds; best = i; } }
      if (best !== this.tvIdx) { this.tvIdx = best; const t = this.tv[best]; this.tvPos.set(t.x, t.y, t.z); }
      cam.position.copy(this.tvPos); this.pos.copy(cam.position);
      _v.set(c.x + fwdx * 3, c.y + 0.7, c.z + fwdz * 3);
      this.look.lerp(_v, this.blend < 1 ? 0.12 : 1 - Math.exp(-14 * dt)); this.blend = Math.min(1, this.blend + dt * 2);
      cam.up.set(0, 1, 0); cam.lookAt(this.look);
      const dist = cam.position.distanceTo(_v);
      tfov = clamp(2 * Math.atan(4.6 / Math.max(dist, 8)) * 180 / Math.PI, 14, 52);
    }
    this.kick = damp(this.kick || 0, 0, 2.2, dt); this.fov = damp(this.fov, tfov + this.kick * 13, 6, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    // 지형 아래로 파고들지 않도록
    if (this.world.heightAt && this.mode !== 2 && this.mode !== 3) { const gy = this.world.heightAt(cam.position.x, cam.position.z) + 0.7; if (cam.position.y < gy) cam.position.y = gy; }
  }

  // 인트로 플라이오버: u ∈ [0,1], 플레이어 차량의 그리드 위치를 향해 내려옴
  intro(u, p, speedLook) {
    const T = this.track, cam = this.cam;
    const e = u * u * (3 - 2 * u);
    const s = lerp(420, p.s - 14, e), side = lerp(-1, 0.0, smooth(0.55, 1, u)) * 18;
    const ground = T.pointAt(s, side);
    const hgt = lerp(46, 3.4, Math.pow(e, 0.8));
    cam.position.set(ground.x, ground.y + hgt, ground.z);
    const tp = T.pointAt(s - lerp(80, 0, smooth(0.2, 0.9, u)), 0);
    _v.set(lerp(tp.x, p.x, smooth(0.35, 1, u)), lerp(tp.y, p.y + 0.8, smooth(0.35, 1, u)), lerp(tp.z, p.z, smooth(0.35, 1, u)));
    cam.up.set(0, 1, 0); cam.lookAt(_v);
    cam.fov = lerp(46, 58, e); cam.updateProjectionMatrix(); this.pos.copy(cam.position); this.look.copy(_v);
    this.blend = 0; this.initialized = false;
  }

  // 피니시 후 오빗
  orbitAround(dt, c, speed = 0.25) {
    const cam = this.cam; this.orbit += dt * speed;
    const r = 9 + Math.sin(this.orbit * 0.7) * 2.5, a = this.orbit + c.yaw + Math.PI * 0.8;
    _v.set(c.x + Math.sin(a) * r, c.y + 2.3 + Math.sin(this.orbit * 0.9) * 0.9, c.z + Math.cos(a) * r);
    cam.position.lerp(_v, 1 - Math.exp(-3 * dt)); this.look.lerp(_v2.set(c.x, c.y + 0.7, c.z), 1 - Math.exp(-6 * dt));
    cam.up.set(0, 1, 0); cam.lookAt(this.look); cam.fov = damp(cam.fov, 42, 3, dt); cam.updateProjectionMatrix();
  }
}
