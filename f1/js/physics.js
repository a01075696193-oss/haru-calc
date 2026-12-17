// 차량 동역학 (자전거 모델 + 타이어 마찰원 + 공력). THREE 의존 없음.
import { clamp, lerp, smooth, wrapPI } from './util.js';
import { G } from './track.js';

export const P = {
  m: 798, Iz: 1350, lf: 1.9, lr: 1.7, L: 3.6, h: 0.32, rho: 1.2,
  CdA: 1.45, drsCd: 0.19, CLA: 3.7, balF: 0.43, drsDF: 0.2,
  power: 705e3, ersPower: 85e3, rpmMax: 15000, rpmIdle: 4300,
  vRed: [0, 84, 121, 158, 196, 235, 276, 319, 372].map(k => k / 3.6),   // 기어별 레드라인 속도 (m/s)
  steerMax: 0.36, brakeMax: 58000, biasF: 0.585,
  halfW: 1.0,
};
const PW = [[4000, 0.38], [6000, 0.58], [8000, 0.78], [10000, 0.93], [12000, 1.0], [13000, 0.99], [14000, 0.94], [15000, 0.84]];
const powerCurve = (rpm) => { if (rpm <= PW[0][0]) return PW[0][1]; for (let i = 1; i < PW.length; i++) if (rpm <= PW[i][0]) { const t = (rpm - PW[i - 1][0]) / (PW[i][0] - PW[i - 1][0]); return lerp(PW[i - 1][1], PW[i][1], t); } return PW[PW.length - 1][1]; };

export const COMPOUNDS = {
  S: { mu: 2.12, wear: 0.0026, name: 'SOFT' },
  M: { mu: 2.02, wear: 0.0016, name: 'MEDIUM' },
  H: { mu: 1.93, wear: 0.0010, name: 'HARD' },
  I: { mu: 1.80, wear: 0.0015, name: 'INTER' },
  W: { mu: 1.72, wear: 0.0012, name: 'WET' },
};
export function wetGrip(code, w) {
  if (code === 'I') return 0.80 + 0.35 * w - 0.28 * w * w;
  if (code === 'W') return 0.74 + 0.26 * Math.pow(w, 0.7);
  return 1 - 0.55 * Math.pow(w, 0.85);
}
const SURF = [{ mu: 1, drag: 0 }, { mu: 0.97, drag: 0.4 }, { mu: 0.52, drag: 4.0 }, { mu: 0.42, drag: 12 }, { mu: 1, drag: 0 }];

const latFun = (a) => Math.sin(1.4 * Math.atan(18 * a));

export class Vehicle {
  constructor(track) {
    this.track = track; this.loc = {}; this.locW = [{}, {}, {}, {}, {}, {}, {}]; this.hints = [-1, -1, -1, -1, -1, -1, -1];
    this.opts = { tc: 0.82, abs: true, steerAssist: 0.5, auto: true };
    this.tire = 'M'; this.wear = 0; this.damage = 0; this.battery = 1;
    this.reset(0, 0, 0);
  }
  reset(s, d, speed = 0) {
    const t = this.track, p = t.pointAt(s, d);
    this.x = p.x; this.z = p.z; this.yaw = p.hd; this.y = p.y; this.u = speed; this.v = 0; this.r = 0;
    this.steer = 0; this.delta = 0; this.gear = 1; this.rpm = P.rpmIdle; this.shiftT = 0; this.throttle = 0; this.brakeA = 0;
    this.ax = 0; this.ay = 0; this.drsT = 0; this.drsOn = false; this.ersOn = false; this.wheelF = 0; this.wheelR = 0; this.pitch = 0; this.roll = 0;
    this.hold = false; this.reverseT = 0; this.reversing = false; this.boostT = 0;
    this.skidF = 0; this.skidR = 0; this.spin = false; this.lock = false; this.surf = [0, 0, 0, 0]; this.kerb = 0; this.kerbShake = 0; this.impact = 0; this.offTrack = false;
    this.dist = 0; this.sIdx = undefined; this.wallHit = 0; this.brakeHeat = 0; this.tirePeak = 0; this.slipFront = 0; this.slipRear = 0;
    this.spark = 0; this.timeOffTrack = 0;
    this.hints.fill(-1); this.locate();
  }
  locate() {
    const t = this.track; const L = t.locate(this.x, this.z, this.hints[0], this.loc); this.hints[0] = L.i; this.sIdx = L.i; this.s = L.s; this.d = L.d; this.ty = L.y; this.slope = t.slope[L.i];
    return L;
  }
  get speed() { return Math.hypot(this.u, this.v); }

  // 바퀴/모서리 지점의 월드 좌표
  pt(lx, lz, out) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); out.x = this.x + c * lx + s * lz; out.z = this.z - s * lx + c * lz; return out; }

  step(dt, inp, env) {
    const track = this.track, W = env.wet || 0;
    if (this.hold) { this.u = this.v = this.r = 0; this.rpm = P.rpmIdle + inp.throttle * 9500; this.throttle = inp.throttle; this.locate(); this.updateWheels(); return; }
    const u = this.u, v = this.v, r = this.r, speed = Math.hypot(u, v), au = Math.abs(u);
    // --- 입력 ---
    this.throttle = lerp(this.throttle, inp.throttle, 1 - Math.exp(-14 * dt));
    this.brakeA = lerp(this.brakeA, inp.brake, 1 - Math.exp(-18 * dt));
    const thr = this.throttle, brk = this.brakeA;
    // DRS 토글
    const drsTarget = this.drsOn && brk < 0.1 && thr > 0.5 ? 1 : 0; if (!drsTarget) this.drsOn = false;
    this.drsT = lerp(this.drsT, drsTarget, 1 - Math.exp(-7 * dt));
    // 공력
    if (this.boostT > 0) this.boostT = Math.max(0, this.boostT - dt);
    const slip = (env.slip || 0) + (this.boostT > 0 ? 0.6 * Math.min(1, this.boostT / 0.5) : 0), dmg = this.damage;
    const ersK = this.ersOn && this.battery > 0.01 && thr > 0.6;
    const cd = P.CdA * (1 - P.drsCd * this.drsT) * (1 - 0.2 * slip), cl = P.CLA * (1 - 0.1 * slip);
    const qv = 0.5 * P.rho * u * u;
    const dfTot = cl * qv, dfF = dfTot * P.balF * (1 - 0.35 * dmg) * (1 - 0.1 * slip), dfR = dfTot * (1 - P.balF) * (1 - P.drsDF * this.drsT);
    // 하중
    const W0 = P.m * G;
    const axL = this.ax;
    const Fzf = Math.max(900, W0 * P.lr / P.L - P.m * axL * P.h / P.L + dfF), Fzr = Math.max(900, W0 * P.lf / P.L + P.m * axL * P.h / P.L + dfR);
    // 그립
    const comp = COMPOUNDS[this.tire];
    const wearF = 1 - 0.24 * Math.pow(this.wear, 1.8) - (this.wear > 0.85 ? (this.wear - 0.85) * 1.6 : 0);
    const baseMu = comp.mu * wearF * wetGrip(this.tire, W) * (env.gripMul || 1);
    const sf = (this.surf[0] + this.surf[1]) / 2, sr = (this.surf[2] + this.surf[3]) / 2;
    const ls = (fz) => clamp(1 - 0.08 * (fz / 2 / 4000 - 1), 0.72, 1.05);
    const muF = baseMu * ls(Fzf) * lerp(SURF[this.surf[0]].mu, SURF[this.surf[1]].mu, 0.5), muR = baseMu * ls(Fzr) * lerp(SURF[this.surf[2]].mu, SURF[this.surf[3]].mu, 0.5);
    const capF = muF * Fzf, capR = muR * Fzr;
    // 조향
    const sgn = u >= 0 ? 1 : -1, uu = Math.max(au, 0.1);
    const maxSteer = Math.min(P.steerMax, 79.5 / Math.max(au * au, 1) + 0.0225 + 0.012);
    let del = inp.steer * maxSteer;
    if (this.opts.steerAssist > 0 && au > 4) { const beta = Math.atan2(v, Math.max(au, 5)) * sgn; del += clamp(this.opts.steerAssist * 1.1 * beta, -0.45 * maxSteer, 0.45 * maxSteer) * (inp.analog ? 0.4 : 1); }
    this.delta = lerp(this.delta, del, 1 - Math.exp(-16 * dt)); const delta = this.delta;
    // 슬립각
    const ux = Math.max(au, 3.0);
    const alF = Math.atan2(v + P.lf * r, ux) - delta * sgn, alR = Math.atan2(v - P.lr * r, ux);
    // 구동/제동
    const rpmW = au / P.vRed[this.gear] * P.rpmMax;
    let Fdrive = 0;
    if (!this.reversing && thr > 0 && this.shiftT <= 0 && this.gear >= 1) {
      const pw = powerCurve(Math.max(this.rpm, P.rpmIdle)) * P.power + (ersK ? P.ersPower : 0);
      Fdrive = thr * pw * 0.97 / Math.max(au, 7) * (this.rpm >= P.rpmMax - 50 ? 0.0 : 1);
      if (this.boostT > 0) Fdrive += P.m * 6.2 * Math.min(1, this.boostT / 0.5) * (this.rpm >= P.rpmMax - 50 ? 0.0 : 1);
    }
    let Fbrake = brk * P.brakeMax;
    if (this.reversing) { Fdrive = -Math.min(9000, inp.brake * 9000); Fbrake = 0; }
    // 후륜: 구동 + 제동 합성 (횡하중이 클수록 앞쪽으로 배분)
    const tc = this.opts.tc, latLoad = clamp(Math.abs(this.ay) / (G * 3.2), 0, 1), bF = clamp(P.biasF + 0.24 * latLoad, 0.5, 0.84);
    const brF = Fbrake * bF, brR = Fbrake * (1 - bF);
    let Fxr = Fdrive - brR * sgn, Fxf = -brF * sgn;
    const uxMaxR = tc > 0 ? tc : 1.0;
    let spin = false, lock = false, lfScale = 1, lrScale = 1;
    if (Fdrive > capR * uxMaxR) { spin = Fdrive > capR * uxMaxR * 1.04; Fxr = capR * uxMaxR - brR * sgn; }
    if (this.opts.abs) {
      if (brF > capF * 0.97) Fxf = -capF * 0.97 * sgn;
      const rl = capR * (0.85 - 0.35 * latLoad); if (brR > rl) Fxr = (Fdrive > 0 ? Math.min(Fdrive, capR * uxMaxR) : 0) - rl * sgn;
    } else {
      if (brF > capF) { Fxf = -capF * 0.84 * sgn; lfScale = 0.35; lock = true; }
      if (brR > capR) { Fxr = -capR * 0.84 * sgn; lrScale = 0.3; lock = true; }
    }
    // 마찰원
    const uxf = clamp(Math.abs(Fxf) / Math.max(capF, 1), 0, 0.999), uxr = clamp(Math.abs(Fxr) / Math.max(capR, 1), 0, 0.999);
    let Fyf = -capF * latFun(alF) * Math.sqrt(1 - uxf * uxf) * lfScale, Fyr = -capR * latFun(alR) * Math.sqrt(1 - uxr * uxr) * lrScale;
    if (spin) Fyr *= 0.78;
    // 저항
    const surfDrag = (SURF[this.surf[0]].drag + SURF[this.surf[1]].drag + SURF[this.surf[2]].drag + SURF[this.surf[3]].drag) / 4;
    const drag = 0.5 * P.rho * cd * u * Math.abs(u), roll = (au > 0.2 ? 0.014 * W0 * Math.sign(u) : 0), sd = P.m * surfDrag * clamp(au / 18, 0, 1) * Math.sign(u);
    const eb = au > 1 && thr < 0.05 && brk < 0.05 ? 1400 * (this.rpm / P.rpmMax) * Math.sign(u) : 0;
    const slopeF = -P.m * G * (env.slope || 0);
    const cdl = 0.5 * P.rho * 0.8 * v * Math.abs(v);
    const cosd = Math.cos(delta), sind = Math.sin(delta);
    const Fx = Fxr + Fxf * cosd - Fyf * sind - drag - roll - sd - eb + slopeF;
    const Fy = Fyr + Fyf * cosd + Fxf * sind - cdl;
    const Mz = P.lf * (Fyf * cosd + Fxf * sind) - P.lr * Fyr - 450 * r;
    let du = Fx / P.m + v * r, dv = Fy / P.m - u * r, dr = Mz / P.Iz;
    this.ax = lerp(this.ax, Fx / P.m, 1 - Math.exp(-10 * dt)); this.ay = lerp(this.ay, Fy / P.m, 1 - Math.exp(-10 * dt));
    this.u += du * dt; this.v += dv * dt; this.r += dr * dt;
    // 저속 키네마틱 블렌딩 (수치 안정)
    if (au < 9) {
      const k = 1 - au / 9, rK = this.u * Math.tan(delta) / P.L;
      this.r += (rK - this.r) * Math.min(1, k * dt * 16); this.v += -this.v * Math.min(1, k * dt * 9);
    }
    // 정지 상태 고정
    if (thr < 0.02 && Math.abs(this.u) < 0.35 && !this.reversing) { this.u *= Math.max(0, 1 - 8 * dt); if (brk > 0.05 || Math.abs(this.u) < 0.08) this.u = 0; }
    // 후진 전환
    if (inp.brake > 0.25 && this.u < 0.6 && inp.throttle < 0.1) this.reverseT += dt; else if (inp.throttle > 0.1 || this.u > 1.5) this.reverseT = 0;
    this.reversing = this.reverseT > 0.4 && this.u < 1.0 && inp.throttle < 0.1;
    if (this.reversing && this.u < -14) this.u = -14;
    if (this.u < 0 && !this.reversing) this.u = Math.min(0, this.u + 6 * dt) ;
    // 위치 적분
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    this.x += (this.u * sn + this.v * cs) * dt; this.z += (this.u * cs - this.v * sn) * dt; this.yaw = wrapPI(this.yaw + this.r * dt);
    // 변속기
    this.rpm = this.reversing ? P.rpmIdle + 1500 : Math.max(P.rpmIdle, au / P.vRed[this.gear] * P.rpmMax);
    if (this.gear === 1 && thr > 0.1 && this.rpm < 9500 && au < 12) this.rpm = Math.max(this.rpm, 6500 + thr * 3000);
    if (spin) this.rpm = Math.min(P.rpmMax, this.rpm * 1.08 + 300);
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.opts.auto && !this.reversing) {
      if (this.rpm > 14300 && this.gear < 8 && this.shiftT <= 0 && thr > 0.2) { this.gear++; this.shiftT = 0.07; this.shiftEvent = 1; }
      else if (this.rpm < 7000 && this.gear > 1 && this.shiftT <= 0) { this.gear--; this.shiftT = 0.04; this.shiftEvent = -1; }
    } else if (!this.opts.auto) {
      if (inp.up && this.gear < 8) { this.gear++; this.shiftT = 0.07; this.shiftEvent = 1; }
      if (inp.down && this.gear > 1) { this.gear--; this.shiftT = 0.04; this.shiftEvent = -1; }
      if (this.rpm > 14950) this.rpm = 14950;
    }
    if (this.rpm >= P.rpmMax) this.rpm = P.rpmMax;
    // ERS
    if (ersK) this.battery = Math.max(0, this.battery - dt / 13);
    else this.battery = Math.min(1, this.battery + dt * (brk * 0.11 * (au > 35 ? 1 : 0.3) + (thr < 0.1 ? 0.014 : 0.006)));
    if (this.battery <= 0.005) this.ersOn = false;
    // 타이어 마모/상태
    const gl = Math.hypot(this.ay, this.ax) / (G * 4.2), usage = (gl * gl + 0.25 * brk + 0.2 * (spin ? 1 : 0) + (lock ? 0.8 : 0));
    this.wear = clamp(this.wear + dt * comp.wear * (0.18 + 2.3 * usage) * (env.wearMul || 1) * (this.tire === 'W' && W < 0.3 ? 2.4 : this.tire === 'I' && W < 0.15 ? 1.6 : 1) * (this.tire !== 'W' && this.tire !== 'I' ? 1 : 1) * (this.surf[2] >= 2 ? 1.6 : 1), 0, 1);
    // 시각용 지표
    this.slipFront = Math.abs(alF) / 0.13; this.slipRear = Math.abs(alR) / 0.13;
    this.skidF = clamp((Math.abs(alF) - 0.11) * 12 + (lock && brF > 0 ? 1 : 0), 0, 1) * (au > 6 ? 1 : 0); this.skidR = clamp((Math.abs(alR) - 0.11) * 12 + (spin ? 0.8 : 0) + (lock ? 0.6 : 0), 0, 1) * (au > 3 ? 1 : 0);
    this.spin = spin; this.lock = lock;
    this.brakeHeat = lerp(this.brakeHeat, clamp(brk * speed / 60, 0, 1.2), 1 - Math.exp(-(brk > 0.05 ? 3 : 0.7) * dt));
    this.wheelF += au / P.rF0 * dt * sgn; this.wheelR += (au + (spin ? 18 : 0)) / P.rR0 * dt * sgn;
    // 서스펜션 피치/롤
    this.pitch = lerp(this.pitch, clamp(-this.ax * 0.0021, -0.05, 0.05), 1 - Math.exp(-12 * dt)); this.roll = lerp(this.roll, clamp(this.ay * 0.0016, -0.05, 0.05), 1 - Math.exp(-12 * dt));
  }

  // 프레임당 1회: 트랙 질의, 표면, 벽, 연석
  updateWheels() {
    const t = this.track; this.locate();
    const L = this.loc, pts = [[0.82, 1.9], [-0.82, 1.9], [0.82, -1.7], [-0.82, -1.7]], tmp = { x: 0, z: 0 };
    let kerb = 0, off = 0;
    for (let k = 0; k < 4; k++) {
      this.pt(pts[k][0], pts[k][1], tmp); const l = t.locate(tmp.x, tmp.z, this.hints[k + 1], this.locW[k + 1]); this.hints[k + 1] = l.i;
      const sf = t.surfaceAt(l.i, l.d); this.surf[k] = sf; if (sf === 1) kerb++; if (sf >= 2) off++;
    }
    this.kerb = kerb; this.offTrack = off >= 4; this.nOff = off;
    this.timeOffTrack = this.offTrack ? this.timeOffTrack + 1 : 0;
  }

  // 벽 충돌. 반환: 충격 세기
  collideWalls() {
    const t = this.track, pts = [[0, 3.0], [0.93, 2.95], [-0.93, 2.95], [0.95, 1.9], [-0.95, 1.9], [0.95, -1.7], [-0.95, -1.7], [0, -2.5], [0.48, -2.5], [-0.48, -2.5]];
    const tmp = { x: 0, z: 0 }, lc = this.locW[0]; let worst = 0, imp = 0;
    for (let k = 0; k < pts.length; k++) {
      this.pt(pts[k][0], pts[k][1], tmp); const l = t.locate(tmp.x, tmp.z, this.hints[5], lc); if (k === 0) this.hints[5] = l.i;
      const side = l.d >= 0 ? 1 : -1, wd = t.wallDist(l.i, side); if (!isFinite(wd)) continue;
      const pen = Math.abs(l.d) - (wd - 0.18);
      if (pen > 0) {
        const nxw = t.nx[l.i] * side, nzw = t.nz[l.i] * side;           // 바깥쪽 법선
        // 위치 보정
        this.x -= nxw * pen; this.z -= nzw * pen;
        const vwx = this.u * Math.sin(this.yaw) + this.v * Math.cos(this.yaw), vwz = this.u * Math.cos(this.yaw) - this.v * Math.sin(this.yaw);
        const vn = vwx * nxw + vwz * nzw;
        if (vn > 0) {
          const e = 0.22, j = (1 + e) * vn; const tx = -nzw, tz = nxw; let vt = vwx * tx + vwz * tz;
          const fr = Math.min(Math.abs(vt), 0.35 * j) * Math.sign(vt);
          const dvx = -j * nxw - fr * tx, dvz = -j * nzw - fr * tz;
          const nvx = vwx + dvx, nvz = vwz + dvz;
          this.u = nvx * Math.sin(this.yaw) + nvz * Math.cos(this.yaw); this.v = nvx * Math.cos(this.yaw) - nvz * Math.sin(this.yaw);
          const armx = tmp.x - this.x, armz = tmp.z - this.z;
          this.r += (armz * dvx - armx * dvz) / (P.Iz / P.m) * 0.55 * 1;
          this.r = clamp(this.r, -4, 4);
          imp = Math.max(imp, vn); if (pts[k][1] > 2.5 && pts[k][0] !== 0) this.damage = clamp(this.damage + vn * 0.012, 0, 1); else this.damage = clamp(this.damage + vn * 0.003, 0, 1);
        }
        worst = Math.max(worst, pen);
      }
    }
    if (imp > 0) { this.impact = Math.max(this.impact, imp); this.wallHit = imp; }
    return imp;
  }

  // 연석 충격/지면 효과 (프레임당)
  roughness(dt, t) {
    if (this.kerb > 0 && Math.abs(this.u) > 12) { this.kerbShake = lerp(this.kerbShake, Math.min(1, this.kerb * 0.5 + Math.abs(this.u) / 120), 0.3); this.v += Math.sin(t * 70) * 0.04 * this.kerb; this.r += Math.sin(t * 53 + 1) * 0.004 * this.kerb; }
    else this.kerbShake = lerp(this.kerbShake, 0, 0.15);
    this.spark = (Math.abs(this.u) > 70 && (this.kerb > 0 || this.pitch > 0.035) ? 1 : 0);
  }
}
P.rF0 = 0.335; P.rR0 = 0.36;
