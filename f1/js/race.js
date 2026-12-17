// 레이스 로직: 그리드, 신호등, AI, 랩/섹터 타이밍, DRS, 피트, 순위, 충돌
import { clamp, lerp, smooth, rng, wrapPI } from './util.js';
import { TEAMS } from './teams.js';
import { Vehicle, P, COMPOUNDS, wetGrip } from './physics.js';
import { G } from './track.js';

const DIFF = { rookie: 0.60, pro: 0.69, legend: 0.79 };
const aiAccel = (v) => Math.min(11.0, 640e3 / (798 * Math.max(v, 9))) - 0.5 * 1.2 * 1.45 * v * v / 798;

export class Race {
  constructor(track, o) {
    this.track = track; this.o = o; this.L = track.L; this.R = rng((Math.random() * 1e9) | 0);
    this.mode = o.mode || 'gp'; this.laps = this.mode === 'ta' ? 999 : o.laps; this.t = 0; this.phase = 'grid'; this.lightsN = 0; this.lightsT = 0; this.lightsOutAt = 0;
    this.events = []; this.finishOrder = []; this.bestLap = null; this.bestLapCar = null; this.sectorBest = [null, null, null];
    this.wetMode = o.weather || 'dry'; this.wet = this.wetMode === 'rain' ? 0.85 : 0; this.raceStartWet = this.wet;
    this.cars = []; this.order = [];
    this.veh = new Vehicle(track); this.veh.opts = { tc: o.assist?.tc ?? 0.82, abs: o.assist?.abs ?? true, steerAssist: o.assist?.steer ?? 0.5, auto: o.assist?.auto ?? true };
    this.player = null; this.shake = 0; this.reaction = null; this.jump = false; this.lastPlayerMsgT = 0; this.finishedAll = false; this.endT = 0;
    this._build();
  }

  _build() {
    const o = this.o, track = this.track, nCars = this.mode === 'ta' ? 1 : o.nCars;
    const diffK = DIFF[o.diff || 'pro'];
    // 참가 목록: 플레이어 + AI
    const entries = [];
    const pTeam = o.team, pDrv = o.driver || 0;
    entries.push({ team: pTeam, drv: pDrv, player: true });
    if (this.mode !== 'ta') {
      const pool = [];
      TEAMS.forEach((tm, ti) => tm.drivers.forEach((d, di) => { if (!(ti === pTeam && di === pDrv)) pool.push({ team: ti, drv: di, player: false }); }));
      // 같은 팀 동료 우선 포함 + 팀 페이스 순으로 채움
      pool.sort((a, b) => TEAMS[b.team].pace + this.R() * 0.05 - (TEAMS[a.team].pace + this.R() * 0.05));
      for (const e of pool.slice(0, nCars - 1)) entries.push(e);
    }
    // 그리드 순서 (페이스 + 무작위), 플레이어는 지정 위치
    const ai = entries.slice(1).sort((a, b) => (TEAMS[b.team].pace + this.R() * 0.07) - (TEAMS[a.team].pace + this.R() * 0.07));
    const startPos = clamp(o.startPos ?? Math.ceil(entries.length / 2), 1, entries.length);
    const grid = ai.slice(); grid.splice(startPos - 1, 0, entries[0]);
    const startTires = (e) => {
      if (this.wetMode === 'rain') return 'W'; const r = this.R(); return r < 0.4 ? 'S' : r < 0.8 ? 'M' : 'H';
    };
    grid.forEach((e, k) => {
      const tm = TEAMS[e.team], drv = tm.drivers[e.drv], slot = track.gridSlot(k);
      const c = {
        idx: k, team: e.team, tm, drv, isPlayer: e.player, gridPos: k + 1, pos: k + 1,
        dist: slot.s, s: ((slot.s % this.L) + this.L) % this.L, d: slot.d, speed: 0, x: 0, z: 0, y: 0, yaw: 0, steerVis: 0, rpm: 4000, gear: 1, thr: 0, brk: 0,
        lap: 0, lapStart: 0, lapTimes: [], bestLap: null, secStart: 0, secTimes: [null, null, null], bestSec: [null, null, null], lastLap: null, curSec: 0,
        finished: false, finishTime: null, totalTime: null, penalty: 0, tire: e.player ? (o.tire || 'M') : startTires(e), wear: 0, nextTire: 'M', pitCount: 0, pitWant: false, pit: null,
        drsOpen: false, drsEligible: [], detTime: [], avgSpeed: 55, gap: 0, interval: 0, sinceBest: 0, dnf: false, lapsDown: 0,
        wheelF: 0, wheelR: 0, braking: false, drsT: 0, skid: 0, smoke: 0,
        ai: null, auto: false,
      };
      c.nextTire = c.tire === 'H' ? 'M' : c.tire === 'M' ? 'H' : 'M';
      if (!e.player) {
        const k2 = diffK * (0.88 + 0.12 * ((tm.pace - 0.88) / 0.12)) * (0.975 + this.R() * 0.05);
        c.ai = { k: k2, bias: (this.R() - 0.5) * 1.4, reaction: 0.25 + this.R() * 0.4, mistake: 0, passSide: 0, passT: 0, variation: 1, lapVar: 0.995 + this.R() * 0.01, launch: false, v: 0, nudge: 0, prof: null, plannedPit: 0 };
        c.ai.prof = this._profileFor(k2, tm.pace);
        c.ai.pitLap = this.laps >= 8 ? Math.round(this.laps * (0.38 + this.R() * 0.22)) : 0;
      } else this.player = c;
      this.cars.push(c);
    });
    // 플레이어 차량 배치
    const pc = this.player, slot = track.gridSlot(pc.idx);
    this.veh.tire = pc.tire; this.veh.reset(slot.s, slot.d, 0); this.veh.hold = true;
    this._syncFromVeh(pc);
    this.cars.forEach(c => { if (!c.isPlayer) this._placeAI(c); });
    this.order = this.cars.slice();
    this.player.nextTire = this.wetMode === 'dry' ? (pc.tire === 'H' ? 'M' : 'H') : 'W';
    if (this.mode === 'ta') { this.phase = 'race'; this.veh.hold = false; this.veh.reset(-20, 0, 0); this.veh.hold = true; this.phase = 'grid'; }
  }

  _profileCache = new Map();
  _profileFor(k, pace) {
    const key = Math.round(k * 400);
    if (!this._profileCache.has(key)) this._profileCache.set(key, this.track.computeProfile({ mu: 1.72 * k, power: 690e3 * (0.9 + 0.1 * Math.min(1, k / 0.75)), brake: 0.92 }));
    return this._profileCache.get(key);
  }

  _placeAI(c) {
    const t = this.track, p = t.pointAt(c.dist, c.d); c.x = p.x; c.z = p.z; c.y = p.y; c.yaw = p.hd; c.s = ((c.dist % this.L) + this.L) % this.L;
  }
  _syncFromVeh(c) {
    const v = this.veh; c.x = v.x; c.z = v.z; c.y = v.ty ?? v.y; c.yaw = v.yaw; c.speed = v.speed; c.d = v.d; c.s = v.s;
  }

  startLights() { if (this.phase === 'grid') { this.phase = 'lights'; this.lightsT = 0; this.lightsN = 0; this.lightsOutAt = 5.6 + this.R() * 1.6; this.events.push({ type: 'lights' }); } }

  // ============== 메인 업데이트 ==============
  update(dt, inp, wetOverride) {
    const T = this.track;
    for (const c of this.cars) c.prevDist = c.dist;
    if (this.phase === 'lights') {
      this.lightsT += dt; const n = Math.min(5, Math.floor(this.lightsT)); if (n !== this.lightsN) { this.lightsN = n; this.events.push({ type: 'light', n }); }
      if (this.lightsT >= this.lightsOutAt) { this.phase = 'race'; this.t = 0; this.lightsN = 0; this.events.push({ type: 'go' }); this.veh.hold = false; this.cars.forEach(c => { c.lapStart = 0; c.secStart = 0; }); this.raceStartThr = inp.throttle; this.reaction = null; this.goT = 0; if (inp.throttle > 0.3 && this.mode === 'gp') { this.jump = true; } }
    }
    // 점프스타트: 점등 중 스로틀은 괜찮지만 차량은 고정. 출발 반응 시간
    if (this.phase === 'race' || this.phase === 'finish') {
      this.t += dt; this.goT = (this.goT || 0) + dt;
      if (this.reaction == null && inp.throttle > 0.4 && this.goT < 3 && !this.raceStartThr) this.reaction = this.goT;
      this._weather(dt);
    }
    const racing = this.phase === 'race' || this.phase === 'finish';
    // --- 플레이어 ---
    const pc = this.player, v = this.veh;
    if (this.phase === 'lights' || this.phase === 'grid') { v.hold = true; v.step(dt, inp, { wet: this.wet }); }
    if (racing) this._updatePlayer(dt, inp);
    // --- AI ---
    for (const c of this.cars) if (!c.isPlayer) this._updateAI(c, dt, racing);
    if (pc.auto && racing) this._updateAuto(pc, dt);
    if (racing) { this._collide(dt); this._timing(dt); }
    this._standings();
  }

  _weather(dt) {
    if (this.wetMode === 'mixed') {
      const total = this.laps * 82, f = this.t / total;
      const target = f < 0.28 ? 0 : f < 0.42 ? smooth(0.28, 0.42, f) * 0.9 : f < 0.78 ? 0.9 : 0.9 * (1 - smooth(0.78, 0.95, f));
      this.wet = lerp(this.wet, target, 1 - Math.exp(-0.4 * dt));
    } else if (this.wetMode === 'rain') this.wet = lerp(this.wet, 0.85, 0.01);
    else this.wet = lerp(this.wet, 0, 0.02);
  }

  // ---------- 플레이어 ----------
  _updatePlayer(dt, inp) {
    const c = this.player, v = this.veh, T = this.track;
    if (c.pit) { this._updatePit(c, dt, true); this._syncPitVeh(c); return; }
    if (c.auto || c.finished && c.auto) return;
    // 슬립스트림
    let slip = 0, ahead = null, best = 1e9;
    for (const o of this.cars) { if (o === c) continue; const dd = o.dist - c.dist; if (dd > 3 && dd < 60 && dd < best && Math.abs(o.d - c.d) < 2.6) { best = dd; ahead = o; } }
    if (ahead) slip = clamp(1 - best / 60, 0, 1) * clamp(1 - Math.abs(ahead.d - c.d) / 2.6, 0, 1);
    const sub = 1 / 240; this._acc = (this._acc || 0) + dt; let n = 0;
    const env = { wet: this.wet, slip, slope: T.slope[v.sIdx ?? 0] || 0, wearMul: this.o.wearMul || 1 };
    while (this._acc >= sub && n < 16) {
      this._acc -= sub; n++;
      v.step(sub, inp, env);
      if (n % 4 === 0) { v.updateWheels(); v.collideWalls(); v.roughness(sub * 4, this.t); }
    }
    if (n === 0 || n % 4 !== 0) { v.updateWheels(); const imp = v.collideWalls(); v.roughness(dt, this.t); }
    // DRS 가용
    const inZone = this._drsZone(c);
    c.drsAvail = inZone >= 0 && c.drsEligible[inZone] && this.phase !== 'grid';
    if (!c.drsAvail && v.drsOn && !(inZone >= 0)) v.drsOn = false;
    if (inp.drs && !this._prevDrs && c.drsAvail && v.u > 30) v.drsOn = !v.drsOn; else if (inp.drs && !this._prevDrs && v.drsOn) v.drsOn = false;
    this._prevDrs = inp.drs;
    if (v.drsOn && !c.drsAvail) v.drsOn = false;
    v.ersOn = !!inp.ers && v.battery > 0.01;
    c.tire = v.tire; c.wear = v.wear;
    this._syncFromVeh(c);
    this._trackDist(c, v.s);
    // 피트 진입 체크
    if (c.pitWant && !c.pit && this._crossed(c, this.track.pit.inS) && Math.abs(v.d) < this.track.w + 3 && !c.finished) this._startPit(c);
    // 시각 상태
    c.rpm = v.rpm; c.gear = v.gear; c.thr = v.throttle; c.brk = v.brakeA; c.steerVis = v.delta; c.drsT = v.drsT; c.drsOpen = v.drsOn; c.skid = Math.max(v.skidF, v.skidR);
    // 리셋 요청
    if (inp.reset && !this._prevReset) this.resetPlayer();
    this._prevReset = inp.reset;
  }

  resetPlayer() {
    const c = this.player, v = this.veh, T = this.track; if (c.pit) return;
    const l = v.locate(); const s = l.s - 4;
    v.reset(s, clamp(l.d, -T.w + 3, T.w - 3) * 0.6, 8); v.tire = c.tire; v.wear = c.wear; v.battery = v.battery; v.damage = v.damage;
    c.penalty += 0; this.events.push({ type: 'reset' }); this._lastS = undefined; v.hints.fill(-1); this._syncFromVeh(c);
  }

  // ---------- AI ----------
  _updateAI(c, dt, racing) {
    const T = this.track, a = c.ai, L = this.L;
    if (!racing) { return; }
    if (c.pit) { this._updatePit(c, dt, false); return; }
    if (c.dnf) return;
    const s = ((c.dist % L) + L) % L, idx = Math.floor(s / T.ds) % T.N;
    // 타이어/날씨 페이스
    const grip = COMPOUNDS[c.tire].mu * (1 - 0.24 * Math.pow(c.wear, 1.8) - (c.wear > 0.85 ? (c.wear - 0.85) * 1.6 : 0)) * wetGrip(c.tire, this.wet);
    const vMult = clamp(Math.sqrt(grip / 2.02), 0.45, 1.05);
    let vT = a.prof[idx];
    vT *= 1 - (1 - vMult) * (1 - smooth(55, 90, vT));
    vT *= a.lapVar * (a.mistake > 0 ? 0.9 : 1);
    // 고무줄 밸런스: 플레이어가 너무 멀리 뒤처지면 앞 AI가 살짝 늦추고, 한참 앞서면 뒤 AI가 추격 (난이도별 강도)
    if (this.mode === 'gp' && this.t > 10 && !this.player.finished) {
      const gp = c.dist - this.player.dist, rb = this.o.diff === 'rookie' ? 1.5 : this.o.diff === 'legend' ? 0.4 : 1;
      if (gp > 250) vT *= 1 - 0.06 * rb * clamp((gp - 250) / 600, 0, 1); else if (gp < -150) vT *= 1 + 0.05 * rb * clamp((-gp - 150) / 500, 0, 1);
    }
    if (this.phase === 'finish' && c.finished) vT = Math.min(vT, 48);
    if (this.o.diff === 'rookie' && this.R() < 0.0006) a.mistake = 1.8; a.mistake = Math.max(0, a.mistake - dt);
    // 출발 지연
    if (this.t < a.reaction) vT = 0;
    // 피트 요청
    this._aiPitLogic(c);
    // 교통 상황
    let ahead = null, best = 1e9;
    for (const o of this.cars) {
      if (o === c) continue; const dd = o.dist - c.dist; if (dd > 0.5 && dd < 55 && Math.abs(o.d - c.d) < 2.7 && dd < best && !(o.pit)) { best = dd; ahead = o; }
    }
    // 옆 차와 겹치지 않도록 횡방향 분리
    for (const o of this.cars) {
      if (o === c || o.pit) continue; const dd = o.dist - c.dist; if (dd > 5.4 || dd < -5.4) continue; const dl = c.d - o.d; if (Math.abs(dl) < 2.25) a.nudge += (dl >= 0 ? 1 : -1) * (2.25 - Math.abs(dl)) * 26 * dt;
    }
    let dTarget = T.sampleLine(T.lineD, s) * 0.94 + a.bias * 0.6;
    if (c.dist < 0) dTarget = c.d * 0.97;
    if (c.dist > 0 && c.dist < 220 && this.phase === 'race' && this.t < 14) dTarget = lerp(c.d, dTarget, smooth(0, 220, c.dist));
    // DRS
    const inZone = this._drsZone(c); const drsOn = inZone >= 0 && c.drsEligible[inZone] && c.dist > this.L;
    c.drsOpen = drsOn; if (drsOn) vT *= 1.025;
    if (ahead) {
      const gap = best - 4.9, bigClosing = c.speed - ahead.speed;
      if (gap < 28) {
        // 추월 시도
        if (a.passT <= 0 && gap < 20 && T.kap[idx] * 0 === 0 && Math.abs(T.kap[idx]) < 1 / 180) {
          const room = T.w - 1.6; const side = (ahead.d > 0 ? -1 : 1);
          const tgt = clamp(ahead.d + side * 3.6, -room, room); if (Math.abs(tgt - ahead.d) > 2.8) { a.passSide = side; a.passT = 3.2 + this.R() * 1.5; }
        }
        if (a.passT > 0 && a.passSide) { dTarget = clamp(ahead.d + a.passSide * 3.7, -(T.w - 1.5), T.w - 1.5); }
        else { vT = Math.min(vT, ahead.speed + Math.max(-6, gap * 1.1 - 4)); }
        if (gap < 6.5 && Math.abs(ahead.d - c.d) < 2.4) vT = Math.min(vT, ahead.speed - 1);
      }
    }
    a.passT -= dt; if (a.passT <= 0) a.passSide = 0;
    // 횡방향 이동 (속도에 따른 속도 제한)
    const latRate = clamp(4.2 - c.speed * 0.022, 1.2, 4);
    const prevD = c.d; c.d += clamp(dTarget - c.d, -latRate * dt, latRate * dt) + a.nudge * dt; a.nudge *= Math.max(0, 1 - 4 * dt);
    c.d = clamp(c.d, -(T.w - 1.2), T.w - 1.2);
    // 속도
    let spd = c.speed;
    if (c.dist < 0 && this.t < a.reaction) spd = 0;
    if (spd < vT) spd = Math.min(vT, spd + aiAccel(spd) * dt * (c.dist < 60 ? 0.9 : 1)); else spd = Math.max(vT, spd - 46 * dt);
    c.speed = spd; c.dist += spd * dt / (T.lineRatio[idx] || 1);
    this._aiPose(c, (c.d - prevD) / Math.max(dt, 1e-4), dt);
    // 타이어 마모 (대략)
    c.wear = clamp(c.wear + dt * COMPOUNDS[c.tire].wear * (0.5 + 1.4 * clamp(1 - vT / 95, 0, 1)) * (this.o.wearMul || 1) * (c.tire === 'W' && this.wet < 0.3 ? 2.6 : c.tire === 'I' && this.wet < 0.15 ? 1.6 : 1), 0, 1);
    c.rpm = clamp(spd / 360 * 3.6 * 15000 / 0.95 % 15000, 5000, 15000); c.drsT = lerp(c.drsT, drsOn ? 1 : 0, 1 - Math.exp(-7 * dt));
    c.brk = vT < spd - 2 ? 1 : 0; c.thr = vT > spd + 1 ? 1 : 0.2;
    this._trackDist(c, c.dist);
    if (c.pitWant && !c.pit && this._crossed(c, T.pit.inS) && !c.finished) this._startPit(c);
  }

  _aiPitLogic(c) {
    if (c.pit || c.pitWant || this.mode === 'ta') return;
    const dry = c.tire === 'S' || c.tire === 'M' || c.tire === 'H';
    if (this.wet > 0.5 && dry && c.lap >= 1) { c.pitWant = true; c.nextTire = this.wet > 0.7 ? 'W' : 'I'; return; }
    if (this.wet < 0.22 && !dry && c.lap >= 1 && this.wetMode === 'mixed') { c.pitWant = true; c.nextTire = this.R() < 0.5 ? 'M' : 'S'; return; }
    if (this.laps >= 8 && c.pitCount === 0 && dry && c.ai && (c.lap >= c.ai.pitLap || c.wear > 0.72) && c.lap < this.laps - 1) { c.pitWant = true; c.nextTire = c.tire === 'H' ? 'M' : 'H'; }
  }

  _aiPose(c, latSpeed, dt) {
    const T = this.track, p = T.pointAt(c.dist, c.d);
    const yaw = p.hd + Math.atan2(latSpeed, Math.max(c.speed, 5)) * 0.8;
    const dy = wrapPI(yaw - c.yaw); c.yaw = wrapPI(c.yaw + dy * Math.min(1, dt * 12)); c.x = p.x; c.z = p.z; c.y = p.y;
    const idx = Math.floor(c.s / T.ds) % T.N, kap = T.kap[idx];
    c.steerVis = lerp(c.steerVis, clamp(kap * P.L * (1 + 0.3 * Math.min(1, c.speed / 60)), -0.34, 0.34) + dy * 0.2, Math.min(1, dt * 10));
  }

  // 플레이어 자동 주행(피니시 후)
  _updateAuto(c, dt) {
    const T = this.track, v = this.veh;
    if (!c.ai) { c.ai = { prof: this._profileFor(0.6, 0.95), nudge: 0, bias: 0, lapVar: 1, mistake: 0, passSide: 0, passT: 0, reaction: 0, k: 0.6 }; c.dist = c.dist; }
    const s = ((c.dist % this.L) + this.L) % this.L, idx = Math.floor(s / T.ds) % T.N;
    let vT = Math.min(c.ai.prof[idx], 52); const prevD = c.d;
    const dT = T.sampleLine(T.lineD, s) * 0.8; c.d += clamp(dT - c.d, -2.8 * dt, 2.8 * dt); c.d = clamp(c.d, -(T.w - 1.2), T.w - 1.2);
    if (c.speed < vT) c.speed = Math.min(vT, c.speed + 9 * dt); else c.speed = Math.max(vT, c.speed - 30 * dt);
    c.dist += c.speed * dt; this._aiPose(c, (c.d - prevD) / Math.max(dt, 1e-4), dt); this._trackDist(c, c.dist); c.thr = 0.3; c.brk = 0; c.rpm = 8000;
  }
  autoPlayer() {
    const c = this.player, v = this.veh; if (c.auto) return; c.auto = true; c.ai = null; c.dist = c.dist; c.speed = v.speed; c.yaw = v.yaw; c.d = v.d;
  }

  // ---------- 피트 ----------
  _startPit(c) {
    const T = this.track, P_ = T.pit, L = this.L;
    const lapBase = Math.floor((c.dist + 5) / L) * L;          // 진입선(L - before)은 같은 랩의 끝
    const boxS = P_.boxS[c.team] + (c.drv === c.tm.drivers[0] ? -4 : 4);
    const sIn = lapBase + P_.inS;
    let boxDist = lapBase + ((boxS % L) + L) % L; if (boxDist < sIn) boxDist += L;
    c.pit = { phase: 'in', t: 0, sIn, boxDist, d0: c.d, v: Math.max(c.speed, 5), stop: c.isPlayer ? 2.6 : 2.1 + this.R() * 1.3, changed: false, dist: c.dist, outDist: 0 };
    c.pitWant = false; this.events.push({ type: 'pitin', car: c });
    if (c.isPlayer) this.veh.hold = false;
  }
  _pitExitDist(c) { // 출구선(outS) 절대 거리: 박스 이후 첫 번째
    const L = this.L, outS = this.track.pit.outS; let d = Math.floor(c.pit.boxDist / L) * L + outS; if (d < c.pit.boxDist) d += L; return d;
  }
  _updatePit(c, dt, isPlayer) {
    const T = this.track, p = c.pit, P_ = T.pit, L = this.L;
    const lim = P_.limit;
    if (p.phase === 'in') {
      const remaining = p.boxDist - p.dist;
      const vT = remaining > 12 ? Math.min(lim, Math.sqrt(2 * 7 * Math.max(remaining - 3, 0)) + 3) : Math.max(1.2, Math.sqrt(2 * 5 * Math.max(remaining, 0)));
      if (p.v > vT) p.v = Math.max(vT, p.v - 40 * dt); else p.v = Math.min(vT, p.v + 9 * dt);
      p.dist += p.v * dt;
      if (remaining < 0.35) { p.phase = 'stop'; p.t = 0; p.v = 0; p.dist = p.boxDist; this.events.push({ type: 'pitstop', car: c }); }
    } else if (p.phase === 'stop') {
      p.t += dt; p.v = 0;
      if (!p.changed && p.t > p.stop * 0.55) { p.changed = true; c.tire = c.nextTire; c.wear = 0; c.pitCount++; if (isPlayer) { this.veh.tire = c.tire; this.veh.wear = 0; this.veh.damage = Math.max(0, this.veh.damage - 0.5); } this.events.push({ type: 'tires', car: c }); }
      if (p.t >= p.stop) { p.phase = 'out'; p.outDist = this._pitExitDist(c); c.nextTire = c.tire === 'H' ? 'M' : 'H'; if (this.wetMode !== 'dry') c.nextTire = this.wet > 0.5 ? 'W' : 'M'; }
    } else if (p.phase === 'out') {
      p.v = Math.min(lim, p.v + 11 * dt); p.dist += p.v * dt;
      if (p.dist >= p.outDist) {
        c.pit = null; c.dist = p.dist; c.speed = p.v; c.d = 0; if (isPlayer) { const v = this.veh; const pp = T.pointAt(p.dist, 0); v.reset(p.dist, 0, p.v); v.tire = c.tire; v.wear = c.wear; v.hold = false; v.hints.fill(-1); }
        this.events.push({ type: 'pitout', car: c }); return;
      }
    }
    // 횡 위치: 진입 시 d0 → 피트 오프셋
    const s = p.dist, sl = ((s % L) + L) % L; const off = T.pitOffsetAt(sl);
    const tIn = smooth(0, P_.blend * 0.75, s - p.sIn);
    let d = p.phase === 'out' || p.phase === 'stop' ? off : lerp(p.d0, off, tIn);
    const dprev = c.d; c.d = d; c.dist = p.dist; c.speed = p.v;
    const pt = T.pointAt(p.dist, d); c.x = pt.x; c.z = pt.z; c.y = pt.y;
    const lat = (d - dprev) / Math.max(dt, 1e-4); const yaw = pt.hd + Math.atan2(lat, Math.max(p.v, 3)) * 0.8;
    c.yaw = wrapPI(c.yaw + wrapPI(yaw - c.yaw) * Math.min(1, dt * 10)); c.steerVis = clamp((c.yaw - pt.hd) * 0.5, -0.3, 0.3);
    c.rpm = 4500 + p.v * 120; c.thr = p.phase === 'out' ? 0.6 : 0; c.brk = p.phase === 'in' && p.v > 12 ? 0.8 : 0; c.drsT = 0; c.drsOpen = false;
    this._trackDist(c, p.dist);
  }
  _syncPitVeh(c) {
    const v = this.veh, p = c.pit; if (!p) return;
    v.x = c.x; v.z = c.z; v.yaw = c.yaw; v.u = p.v; v.v = 0; v.r = 0; v.locate(); v.updateWheels(); v.rpm = c.rpm; v.gear = Math.max(1, Math.min(3, Math.ceil(p.v / 8))); v.throttle = c.thr; v.brakeA = c.brk; v.delta = c.steerVis; v.drsT = 0; v.drsOn = false;
    v.wheelF += p.v / 0.335 * (1 / 60); v.wheelR += p.v / 0.36 * (1 / 60);
  }

  // ---------- 거리/랩/섹터/DRS ----------
  _trackDist(c, sNow) {
    // sNow 는 플레이어: 0..L 곡선 s, AI: 이미 누적 거리
    const L = this.L;
    if (c.isPlayer && !c.pit && !c.auto) {
      let prev = c._prevS; if (prev === undefined) prev = sNow; let ds = sNow - prev; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
      c.dist += ds; c._prevS = sNow;
    } else c._prevS = ((c.dist % L) + L) % L;
    c.s = ((c.dist % L) + L) % L;
    c.avgSpeed = lerp(c.avgSpeed, clamp(c.speed, 25, 100), 0.02);
  }
  _crossed(c, mark) {   // 이번 프레임에 mark(s) 를 통과했는가
    const L = this.L; if (c.dist <= c.prevDist) return false;
    return Math.floor((c.dist - mark) / L) !== Math.floor((c.prevDist - mark) / L);
  }
  _drsZone(c) { const z = this.track.drs; for (let i = 0; i < z.length; i++) if (c.s >= z[i].a && c.s <= z[i].b) return i; return -1; }

  _timing(dt) {
    const T = this.track, L = this.L;
    for (const c of this.cars) {
      if (c.dnf) continue;
      // DRS 감지/종료
      T.drs.forEach((z, zi) => {
        if (this._crossed(c, z.det)) {
          c.detTime[zi] = this.t; c.drsEligible[zi] = false;
          if (c.dist > L * 0.9 && this.mode !== 'ta') {
            const idx = this.order.indexOf(c); const ah = idx > 0 ? this.order[idx - 1] : null;
            if (ah && ah.detTime[zi] !== undefined && this.t - ah.detTime[zi] < 1.0 && ah.dist - c.dist < 120 && !ah.pit && !c.pit) { c.drsEligible[zi] = true; if (c.isPlayer) this.events.push({ type: 'drs', zone: zi }); }
          }
        }
        if (this._crossed(c, z.b)) c.drsEligible[zi] = false;
      });
      // 섹터
      for (let k = 0; k < 2; k++) if (this._crossed(c, T.sectors[k]) && c.lap >= 1) {
        const tt = this.t - (c.dist - Math.floor((c.dist - T.sectors[k]) / L) * L - T.sectors[k]) / Math.max(c.speed, 20) * 0;
        const st = tt - c.secStart; c.secTimes[k] = st; c.secStart = tt;
        if (c.bestSec[k] == null || st < c.bestSec[k]) c.bestSec[k] = st;
        let flag = (this.sectorBest[k] == null || st < this.sectorBest[k]) ? 2 : (c.bestSec[k] === st ? 1 : 0); if (flag === 2) this.sectorBest[k] = st;
        c.secFlag = c.secFlag || []; c.secFlag[k] = flag; if (c.isPlayer) this.events.push({ type: 'sector', k, time: st, flag });
      }
      // 랩
      const nNow = Math.floor(c.dist / L), nPrev = Math.floor(c.prevDist / L);
      if (nNow > nPrev && c.dist > 0) {
        const tc = this.t - (c.dist - nNow * L) / Math.max(c.speed, 20);
        if (nNow === 0) { c.lap = 1; }
        else {
          const lt = tc - c.lapStart; const st3 = tc - c.secStart; c.secTimes[2] = st3; if (c.bestSec[2] == null || st3 < c.bestSec[2]) c.bestSec[2] = st3;
          let f3 = (this.sectorBest[2] == null || st3 < this.sectorBest[2]) ? 2 : (c.bestSec[2] === st3 ? 1 : 0); if (f3 === 2) this.sectorBest[2] = st3; c.secFlag = c.secFlag || []; c.secFlag[2] = f3;
          c.lastLap = lt; c.lapTimes.push(lt); c.lapStart = tc; c.secStart = tc; c.lap = nNow + 1;
          const pb = c.bestLap == null || lt < c.bestLap; if (pb) c.bestLap = lt;
          const fl = this.bestLap == null || lt < this.bestLap; if (fl) { this.bestLap = lt; this.bestLapCar = c; }
          if (c.isPlayer) this.events.push({ type: 'lap', time: lt, pb, fastest: fl, n: nNow, sectors: c.secTimes.slice(), flags: (c.secFlag || []).slice() });
          else if (fl) this.events.push({ type: 'fastest', car: c, time: lt });
          if (this.mode === 'ta' && c.isPlayer) this._ghostLap(lt, pb);
          if (nNow >= this.laps && !c.finished) this._finish(c, tc);
        }
      }
    }
    if (this.mode === 'gp' && this.player.finished) {
      this.endT += dt;
      const allDone = this.cars.every(c => c.finished || c.dnf);
      if (!this.finishedAll && (allDone || this.endT > 14)) { this.finishedAll = true; this.phase = 'done'; this.events.push({ type: 'done' }); }
    }
  }
  _ghostLap() {}

  _finish(c, tc) {
    c.finished = true; c.finishTime = tc; c.finishRank = this.finishOrder.length; this.finishOrder.push(c);
    if (this.finishOrder.length === 1) { this.phase = 'finish'; this.events.push({ type: 'chequered', car: c }); }
    if (c.isPlayer) { this.events.push({ type: 'finish', car: c, rank: c.finishRank + 1 }); this.autoPlayer(); }
  }

  // ---------- 충돌 (플레이어 ↔ AI) ----------
  _collide(dt) {
    const v = this.veh, pc = this.player; if (pc.pit || pc.auto) return;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), offs = [-1.55, 0, 1.55];
    for (const c of this.cars) {
      if (c === pc || c.pit || c.dnf) continue;
      const dx = c.x - v.x, dz = c.z - v.z; if (dx * dx + dz * dz > 36) continue;
      const cfx = Math.sin(c.yaw), cfz = Math.cos(c.yaw);
      let best = 0, nx = 0, nz = 0, px = 0, pz = 0;
      for (const a of offs) for (const b of offs) {
        const ax = v.x + fx * a, az = v.z + fz * a, bx = c.x + cfx * b, bz = c.z + cfz * b, ddx = ax - bx, ddz = az - bz, dd = Math.hypot(ddx, ddz), ov = 2.0 - dd;
        if (ov > best) { best = ov; nx = ddx / Math.max(dd, 1e-4); nz = ddz / Math.max(dd, 1e-4); px = (ax + bx) / 2; pz = (az + bz) / 2; }
      }
      if (best <= 0) continue;
      v.x += nx * best * 0.7; v.z += nz * best * 0.7;
      { // 충격 법선은 횡방향 성분을 줄여 접촉 시 차가 옆으로 튕겨 나가지 않게 함
        const lon = nx * fx + nz * fz, lat = nx * fz - nz * fx, k = this.t < 8 ? 0.25 : 0.45; const sx = lon * fx + k * lat * fz, sz = lon * fz - k * lat * fx, sl = Math.hypot(sx, sz) || 1; nx = sx / sl; nz = sz / sl;
      }
      const T = this.track, i = c.s / T.ds | 0; const tnx = T.nx[i % T.N], tnz = T.nz[i % T.N];
      c.ai && (c.ai.nudge += -(nx * tnx + nz * tnz) * best * 3.0);
      c.d = clamp(c.d - (nx * tnx + nz * tnz) * best * 0.3, -(T.w - 1.2), T.w - 1.2);
      const vwx = v.u * fx + v.v * fz * 0, wx = v.u * Math.sin(v.yaw) + v.v * Math.cos(v.yaw), wz = v.u * Math.cos(v.yaw) - v.v * Math.sin(v.yaw);
      const avx = cfx * c.speed, avz = cfz * c.speed; const vn = (wx - avx) * nx + (wz - avz) * nz;
      if (vn < 0) {
        const e = 0.1, j = -(1 + e) * vn * (this.t < 6 ? 0.32 : 0.45); const dvx = nx * j, dvz = nz * j;
        const nwx = wx + dvx, nwz = wz + dvz; v.u = nwx * Math.sin(v.yaw) + nwz * Math.cos(v.yaw); v.v = nwx * Math.cos(v.yaw) - nwz * Math.sin(v.yaw);
        const armx = px - v.x, armz = pz - v.z; v.r += clamp((armz * dvx - armx * dvz) / 3.2, -1.2, 1.2) * (this.t < 6 ? 0.06 : 0.16);
        const along = nx * cfx + nz * cfz; c.speed = Math.max(0, c.speed - j * along * 0.9 - Math.abs(vn) * 0.12);
        const imp = Math.abs(vn); v.impact = Math.max(v.impact, imp); this.shake = Math.max(this.shake, imp * 0.1); if (this.t > 8) v.damage = clamp(v.damage + imp * 0.0016, 0, 1);
        if (imp > 1.5) this.events.push({ type: 'contact', imp });
      }
    }
  }

  // ---------- 순위/갭 ----------
  _standings() {
    const L = this.L;
    const ord = this.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishRank - b.finishRank; if (a.finished) return -1; if (b.finished) return 1; return b.dist - a.dist;
    });
    this.order = ord;
    const leader = ord[0];
    ord.forEach((c, i) => {
      c.pos = i + 1;
      if (i === 0) { c.gap = 0; c.interval = 0; c.gapStr = ''; c.lapsDown = 0; return; }
      const ah = ord[i - 1];
      const sp = Math.max(c.avgSpeed, 38);
      c.lapsDown = Math.max(0, Math.floor((leader.dist - c.dist) / L + 0.0001));
      c.gap = Math.max(0, (leader.dist - c.dist) / sp); c.interval = Math.max(0, (ah.dist - c.dist) / sp);
      if (c.finished && leader.finished) { c.gap = Math.max(0, c.finishTime - leader.finishTime); }
    });
  }

  get playerPos() { return this.player.pos; }
  // 결과표
  results() {
    const L = this.L, ord = this.order, leader = ord[0];
    return ord.map((c, i) => ({
      pos: i + 1, car: c, laps: Math.min(this.laps, Math.floor(c.dist / L)), time: c.finished ? c.finishTime + c.penalty : null, gap: i === 0 ? 0 : c.finished && leader.finished ? c.finishTime + c.penalty - leader.finishTime : null,
      lapsDown: c.finished ? 0 : Math.max(0, this.laps - Math.floor(c.dist / L)), best: c.bestLap,
    }));
  }

  step_all_prev() { for (const c of this.cars) c.prevDist = c.dist; }
}
