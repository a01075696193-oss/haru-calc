// Authoritative 1-on-1 half-court simulation (rules, moves, AI). No rendering code here, so the host
// can run it and send snapshots to a guest.
import { COURT } from './const.js';
import { BallPhysics, shotVelocity, BALL_R } from './ball.js';

export const WIN_SCORE = 20;
const HOOP = { x: 0, y: COURT.rimY, z: 0 };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const SHOT_IDEAL = 0.5;   // seconds after pressing: ideal release (top of the jump)
const SHOT_MAX = 0.85;    // auto release (very late)

export function isThree(x, z) {
  if (z < Math.sqrt(COURT.threeR ** 2 - COURT.cornerX ** 2)) return Math.abs(x) > COURT.cornerX;
  return Math.hypot(x, z) > COURT.threeR;
}

function newPlayer(i) {
  return {
    i, x: 0, z: 0, y: 0, vy: 0, vx: 0, vz: 0, yaw: Math.PI, spinYaw: 0,
    act: '', actT: 0, actDur: 0, hasBall: false, ballHand: 'R', ballMode: '', defense: false,
    oneHand: false, flick: false, rim: null, reach: null, lookAt: null,
    cd: 0, stealCd: 0, lastMove: -9, velHist: [], dribT: 0, input: blankInput(), ai: null,
    shot: null, pts: 0, stats: { fg: 0, fga: 0, steals: 0, dunks: 0 },
  };
}
export function blankInput() { return { mx: 0, mz: 0, sprint: false, shoot: false, cross: false, spin: false }; }

export class Game {
  constructor({ ai = [false, true], difficulty = 0.6, seed = 1 } = {}) {
    this.p = [newPlayer(0), newPlayer(1)];
    this.ball = new BallPhysics();
    this.holder = -1; this.lastTouch = 0; this.shooter = -1; this.shotPts = 2;
    this.needsClear = false; this.phase = 'play'; this.phaseT = 0; this.winner = -1;
    this.events = []; this.t = 0; this.difficulty = difficulty;
    this.ai = ai; this.p.forEach((pl, i) => { if (ai[i]) pl.ai = { think: 0, plan: null, react: 0, mx: 0, mz: 0 }; });
    this.hype = 0;
    this.setupPossession(0);
  }

  ev(type, data = {}) { this.events.push({ type, t: this.t, ...data }); }

  setupPossession(off) {
    const o = this.p[off], d = this.p[1 - off];
    Object.assign(o, { x: 0, z: 8.6, y: 0, vy: 0, vx: 0, vz: 0, yaw: Math.PI, act: '', actT: 0, hasBall: true, ballMode: 'dribble', defense: false, spinYaw: 0, shot: null });
    Object.assign(d, { x: 0, z: 6.9, y: 0, vy: 0, vx: 0, vz: 0, yaw: 0, act: '', actT: 0, hasBall: false, ballMode: '', defense: true, spinYaw: 0, shot: null });
    this.holder = off; this.lastTouch = off; this.needsClear = false; this.shooter = -1;
    this.ball.state = 'held';
  }

  // ---------------- main step ----------------
  step(dt) {
    this.t += dt; this.hype = Math.max(0, this.hype - dt * 0.25);
    if (this.phase === 'over') { for (const p of this.p) this.tickAct(p, dt); this.updateBall(dt); return; }
    if (this.phase === 'reset') {
      this.phaseT -= dt;
      for (const p of this.p) {
        this.tickAct(p, dt); this.movePlayer(p, dt, 0, 0, false);
        if (p.pendingCelebrate && p.y === 0 && !p.act) { p.pendingCelebrate = false; this.startAct(p, 'celebrate', 1.4); }
      }
      this.updateBall(dt);
      if (this.phaseT <= 0) { this.phase = 'play'; this.setupPossession(this.nextOff); this.ev('check', { off: this.nextOff }); }
      return;
    }
    for (const p of this.p) if (p.ai) this.think(p, dt);
    for (const p of this.p) this.control(p, dt);
    this.collidePlayers();
    this.updateBall(dt);
    // defense flag
    for (const p of this.p) p.defense = this.holder >= 0 ? this.holder !== p.i : (this.lastTouch !== p.i);
    // clear check
    if (this.needsClear && this.holder >= 0) {
      const h = this.p[this.holder];
      if (isThree(h.x, h.z) && Math.hypot(h.x, h.z) > COURT.threeR + 0.15 || (isThree(h.x, h.z) && Math.abs(h.x) > COURT.cornerX + 0.15)) { this.needsClear = false; this.ev('cleared', { p: h.i }); }
    }
  }

  // ---------------- per-player control ----------------
  control(p, dt) {
    const inp = p.input;
    this.tickAct(p, dt);
    p.cd -= dt; p.stealCd -= dt;
    const busy = ['fall', 'getup', 'dunk', 'layup'].includes(p.act) || (p.act === 'shoot');
    // velocity history for "over-committing" detection
    p.velHist.push({ t: this.t, vx: p.vx, vz: p.vz }); while (p.velHist.length && this.t - p.velHist[0].t > 0.3) p.velHist.shift();

    let mx = inp.mx, mz = inp.mz; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    if (busy) { mx = 0; mz = 0; }
    this.movePlayer(p, dt, mx, mz, inp.sprint);

    // ---- buttons (edge-triggered by the input layer: cross/spin are one-shot flags) ----
    if (p.hasBall) {
      if (inp.shoot && !p.act) this.startShot(p);
      if (!inp.shoot && p.act === 'shoot' && p.shot && !p.shot.released && p.actT > 0.08) this.release(p);
      if (inp.cross && !p.act && p.cd <= 0) this.startCross(p);
      if (inp.spin && !p.act && p.cd <= 0) this.startSpin(p);
    } else {
      if (inp.shoot && !p.act && p.y === 0) this.startBlock(p);
      if ((inp.cross || inp.spin) && !p.act && p.stealCd <= 0) this.startSteal(p);
    }
    inp.cross = false; inp.spin = false;
    if (p.act === 'shoot' && p.shot && !p.shot.released && p.actT >= SHOT_MAX) this.release(p);

    // facing
    const sp = Math.hypot(p.vx, p.vz);
    if (p.act === 'shoot' || p.act === 'layup' || p.act === 'dunk') p.yaw = lerpAng(p.yaw, Math.atan2(-p.x, -p.z), dt * 12);
    else if (p.defense && this.holder >= 0 && p.act !== 'fall' && p.act !== 'getup') { const h = this.p[this.holder]; p.yaw = lerpAng(p.yaw, Math.atan2(h.x - p.x, h.z - p.z), dt * 10); }
    else if (sp > 0.6 && p.act !== 'fall' && p.act !== 'getup') p.yaw = lerpAng(p.yaw, Math.atan2(p.vx, p.vz), dt * 9);
    else if (p.hasBall && !p.act) p.yaw = lerpAng(p.yaw, Math.atan2(-p.x, -p.z), dt * 3);

    p.lookAt = this.holder >= 0 && this.holder !== p.i ? { x: this.p[this.holder].x, y: 1.2, z: this.p[this.holder].z } : (this.holder === p.i ? HOOP : this.ball.pos);
    // carry / dribble ball
    if (p.hasBall) this.carryBall(p, dt);
    else if (this.holder < 0 && p.act !== 'fall' && p.act !== 'getup') this.tryGrab(p);
  }

  movePlayer(p, dt, mx, mz, sprint) {
    const fallen = p.act === 'fall' || p.act === 'getup';
    let max = p.hasBall ? (sprint ? 6.2 : 4.3) : (sprint ? 6.6 : 4.8);
    if (p.defense && !sprint) max = 4.6;
    if (p.act === 'cross') max *= 1.25; if (p.act === 'spin') max *= 1.1;
    if (p.act === 'steal') max *= 0.6;
    let tvx = mx * max, tvz = mz * max;
    if (p.act === 'cross' && p.burst) { tvx += p.burst.x; tvz += p.burst.z; }
    if (p.act === 'spin' && p.burst) { tvx = p.burst.x; tvz = p.burst.z; }
    if (fallen) { tvx = 0; tvz = 0; }
    const acc = p.y > 0 ? 2 : (fallen ? 8 : 16);
    p.vx += clamp(tvx - p.vx, -acc * dt, acc * dt); p.vz += clamp(tvz - p.vz, -acc * dt, acc * dt);
    if (Math.hypot(tvx, tvz) < 0.01 && p.y === 0) { p.vx *= 1 - Math.min(1, 9 * dt); p.vz *= 1 - Math.min(1, 9 * dt); }
    p.x += p.vx * dt; p.z += p.vz * dt;
    // jump
    if (p.y > 0 || p.vy > 0) { p.vy -= 9.81 * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; this.ev('land', { p: p.i }); } }
    p.x = clamp(p.x, -8.6, 8.6); p.z = clamp(p.z, -1.3, 13.2);
    // keep out of the stanchion
    if (p.z < -0.9 && Math.abs(p.x) < 0.5) p.z = -0.9;
  }

  collidePlayers() {
    const a = this.p[0], b = this.p[1];
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = 0.72;
    if (d < min && d > 1e-4) {
      const push = (min - d) / 2, nx = dx / d, nz = dz / d;
      // defender holds position a little better
      const wa = a.defense ? 0.35 : 0.65, wb = 1 - wa;
      a.x -= nx * push * 2 * wa; a.z -= nz * push * 2 * wa; b.x += nx * push * 2 * wb; b.z += nz * push * 2 * wb;
    }
  }

  tickAct(p, dt) {
    if (!p.act) return;
    p.actT += dt;
    if (p.act === 'spin') p.spinYaw = -p.spinDir * TAU * easeInOut(Math.min(1, p.actT / p.actDur));
    if (p.act === 'cross') {
      if (p.actT > p.actDur * 0.5 && !p.crossed) { p.crossed = true; p.ballHand = p.ballHand === 'R' ? 'L' : 'R'; }
    }
    if (p.act === 'dunk') this.tickDunk(p, dt);
    if (p.act === 'layup') this.tickLayup(p, dt);
    if (p.act === 'steal' && !p.stealDone && p.actT > 0.17) this.resolveSteal(p);
    if (p.act === 'shoot' && p.shot) {
      if (!p.shot.jumped && p.actT > 0.17) { p.shot.jumped = true; p.vy = 3.1; p.y = 0.001; }
      if (p.shot.released) p.ballMode = 'follow';
    }
    if (p.actT >= p.actDur) {
      const was = p.act;
      p.act = ''; p.actT = 0; p.spinYaw = 0; p.burst = null; p.reach = null; p.flick = false; p.oneHand = false;
      if (was === 'fall') { p.act = 'getup'; p.actDur = 0.7; }
      if (p.hasBall) p.ballMode = 'dribble';
      if (p.ballMode === 'rim') p.ballMode = '';
      if (!p.hasBall && (was === 'shoot' || was === 'layup' || was === 'dunk')) p.ballMode = '';
    }
  }

  startAct(p, act, dur) { p.act = act; p.actT = 0; p.actDur = dur; }

  // ---------------- dribble moves ----------------
  startCross(p) {
    this.startAct(p, 'cross', 0.42); p.crossed = false; p.cd = 0.55; p.lastMove = this.t;
    const side = p.ballHand === 'R' ? 1 : -1; // move toward new hand side (left if ball goes to left)
    const yaw = p.yaw; const rx = -Math.cos(yaw), rz = Math.sin(yaw); // character right
    p.burst = { x: -side * rx * 3.6 + Math.sin(yaw) * 1.2, z: -side * rz * 3.6 + Math.cos(yaw) * 1.2 };
    this.ev('move', { p: p.i, kind: 'cross' });
    this.ankleCheck(p, 0.4);
  }
  startSpin(p) {
    this.startAct(p, 'spin', 0.62); p.cd = 0.8; p.lastMove = this.t;
    const d = this.p[1 - p.i];
    // spin away from the defender's side, ending up moving toward the hoop
    const toHoop = Math.atan2(-p.x, -p.z);
    const rel = angDiff(Math.atan2(d.x - p.x, d.z - p.z), toHoop);
    p.spinDir = rel > 0 ? -1 : 1;
    const dir = toHoop - p.spinDir * 0.85;
    p.burst = { x: Math.sin(dir) * 5.2, z: Math.cos(dir) * 5.2 };
    p.ballMode = 'hold';
    this.ev('move', { p: p.i, kind: 'spin' });
    this.ankleCheck(p, 0.3);
  }
  ankleCheck(p, chance) {
    const d = this.p[1 - p.i];
    const dist = Math.hypot(d.x - p.x, d.z - p.z);
    if (dist > 2.0 || d.act === 'fall' || d.act === 'getup' || d.y > 0) return;
    // reaching or sliding hard the wrong way when the move happens
    const committed = d.act === 'steal' ? 0.45 : Math.min(0.25, Math.hypot(d.vx, d.vz) / 20);
    if (Math.random() < (chance * 0.4 + committed) * (1 - this.difficultyFor(d) * 0.35)) {
      this.fall(d, 'ankle');
    }
  }
  difficultyFor(p) { return p.ai ? this.difficulty : 0.5; }
  fall(p, why) { this.startAct(p, 'fall', 1.0); p.vx *= 0.3; p.vz *= 0.3; this.ev('fall', { p: p.i, why }); this.hype = Math.min(1, this.hype + 0.6); }

  // ---------------- defense ----------------
  startSteal(p) {
    this.startAct(p, 'steal', 0.45); p.stealDone = false; p.stealCd = 0.9;
    // remember the reach direction to judge over-committing
    p.stealDir = Math.atan2(p.input.mx || Math.sin(p.yaw), p.input.mz || Math.cos(p.yaw));
    if (this.holder >= 0) { const b = this.ball.pos; p.reach = { x: b.x, y: Math.max(0.5, b.y), z: b.z }; }
  }
  resolveSteal(p) {
    p.stealDone = true;
    const h = this.holder >= 0 ? this.p[this.holder] : null;
    const b = this.ball.pos;
    const dBall = Math.hypot(b.x - p.x, b.z - p.z);
    let ok = false;
    if (h && h !== p && dBall < 1.25 && h.act !== 'shoot' && h.act !== 'dunk' && h.act !== 'layup') {
      let chance = 0.32;
      // ball on the side facing the stealer is easier to poke
      const side = (h.ballHand === 'R' ? 1 : -1);
      const rx = -Math.cos(h.yaw), rz = Math.sin(h.yaw);
      const towards = ((p.x - h.x) * rx + (p.z - h.z) * rz) * side;
      chance += towards > 0 ? 0.18 : -0.12;
      if (h.act === 'spin') chance -= 0.3;
      if (h.act === 'cross') chance += 0.05;
      // reaching from behind is easier
      const behind = Math.cos(angDiff(Math.atan2(p.x - h.x, p.z - h.z), h.yaw)) < -0.2;
      if (behind) chance += 0.2;
      chance *= p.ai ? (0.7 + this.difficulty * 0.4) : 1;
      ok = Math.random() < clamp(chance, 0.03, 0.75);
    }
    if (ok) {
      h.hasBall = false; h.ballMode = ''; this.holder = -1; this.lastTouch = p.i;
      this.ball.state = 'loose';
      const dx = p.x - b.x, dz = p.z - b.z, l = Math.hypot(dx, dz) || 1;
      this.ball.set(b, { x: dx / l * 2.2 + p.vx * 0.3, y: 1.4, z: dz / l * 2.2 + p.vz * 0.3 });
      this.ball.madeThisFlight = false; this.stealBy = p.i;
      p.stats.steals++;
      this.ev('steal', { p: p.i }); this.hype = Math.min(1, this.hype + 0.5);
    } else {
      this.ev('reach', { p: p.i });
      // over-committing: sharp change of direction while reaching, or got crossed -> fall
      let turn = 0;
      if (p.velHist.length) {
        const o = p.velHist[0]; const sp0 = Math.hypot(o.vx, o.vz), sp1 = Math.hypot(p.input.mx, p.input.mz);
        if (sp0 > 1.6 && sp1 > 0.4) turn = Math.abs(angDiff(Math.atan2(p.input.mx, p.input.mz), Math.atan2(o.vx, o.vz)));
      }
      const crossed = h && this.t - h.lastMove < 0.45;
      if (turn > 1.6 || (turn > 1.1 && Math.random() < 0.6) || (crossed && Math.random() < 0.55)) this.fall(p, crossed ? 'ankle' : 'overreach');
    }
  }
  startBlock(p) { this.startAct(p, 'block', 0.75); p.vy = 3.7; p.y = 0.001; this.ev('jump', { p: p.i }); }

  // ---------------- shooting ----------------
  startShot(p) {
    if (this.needsClear) { this.ev('needClear', { p: p.i }); return; }
    const d = Math.hypot(p.x, p.z);
    const sp = Math.hypot(p.vx, p.vz);
    const towardRim = sp > 0.5 ? -(p.vx * p.x + p.vz * p.z) / (sp * Math.max(0.1, d)) : 0;
    if (d < 2.6 && (p.input.sprint || sp > 3.2 || d < 1.6) && towardRim > -0.2) return this.startDunk(p);
    if (d < 3.6 && sp > 2.2 && towardRim > 0.3) return this.startLayup(p);
    this.startAct(p, 'shoot', 1.25);
    p.ballMode = 'hold';
    p.shot = { released: false, jumped: false, dist: d, three: isThree(p.x, p.z), contest: this.contest(p) };
    p.vx *= 0.3; p.vz *= 0.3;
    this.ev('shotStart', { p: p.i });
  }

  contest(p) {
    const d = this.p[1 - p.i];
    const dist = Math.hypot(d.x - p.x, d.z - p.z);
    // defender between shooter and hoop?
    const toH = Math.atan2(-p.x, -p.z), toD = Math.atan2(d.x - p.x, d.z - p.z);
    const front = Math.cos(angDiff(toD, toH));
    if (d.act === 'fall' || d.act === 'getup') return 0;
    let c = clamp((2.2 - dist) / 1.6, 0, 1) * clamp(0.3 + front, 0, 1);
    if (d.act === 'block' || d.y > 0.1) c = Math.min(1, c * 1.5 + 0.1);
    return c;
  }

  // perfect-window half width (seconds)
  shotWindow(p) {
    const s = p.shot; const d = s ? s.dist : Math.hypot(p.x, p.z);
    const base = clamp(0.075 - (d - 2) * 0.0065, 0.028, 0.075);
    return base * (1 - 0.45 * (s ? s.contest : 0));
  }

  release(p) {
    const s = p.shot; s.released = true;
    s.contest = Math.max(s.contest, this.contest(p));
    const e = p.actT - SHOT_IDEAL, w = this.shotWindow(p);
    const ae = Math.abs(e);
    let grade, makeP;
    const dn = clamp((s.dist - 2) / 6.5, 0, 1);
    if (ae <= w) { grade = 'perfect'; makeP = 0.97 - s.contest * 0.25; }
    else if (ae <= w * 2.4) { grade = 'good'; makeP = (0.82 - dn * 0.3) * (1 - s.contest * 0.45); }
    else if (ae <= w * 4.5) { grade = e < 0 ? 'early' : 'late'; makeP = (0.36 - dn * 0.24) * (1 - s.contest * 0.5); }
    else { grade = e < 0 ? 'veryEarly' : 'veryLate'; makeP = 0.05; }
    s.grade = grade;
    const make = Math.random() < makeP;
    const airball = !make && grade.startsWith('very') && s.dist > 5.5 && Math.random() < 0.55;
    this.launch(p, make, grade === 'perfect' && make, airball, e);
    this.ev('release', { p: p.i, grade, timing: e, window: w });
  }

  // hand position when shooting
  releasePoint(p) {
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    return { x: p.x + f.x * 0.3, y: 2.45 + p.y, z: p.z + f.z * 0.3 };
  }

  launch(p, make, swish, airball, timingErr) {
    const from = this.releasePoint(p);
    const d = Math.hypot(from.x, from.z);
    const dir = { x: -from.x / d, z: -from.z / d };
    const arc = 52 - Math.min(8, d * 0.6);
    let pick = null;
    // search an aim point that produces the decided outcome with real physics
    for (let tries = 0; tries < 40 && !pick; tries++) {
      let off, lat;
      const k = tries / 40;
      if (make) {
        const best = 0.06 + d * 0.008;
        off = swish ? best + (Math.random() - 0.5) * 0.02 : best + (Math.random() - 0.5) * (0.2 + k * 0.1);
        lat = swish ? (Math.random() - 0.5) * 0.03 : (Math.random() - 0.5) * 0.22;
      } else if (airball) {
        off = (timingErr < 0 ? -1 : 1) * (0.5 + Math.random() * 0.4); lat = (Math.random() - 0.5) * 0.6;
      } else {
        const sgn = timingErr < 0 ? -1 : 1;
        off = sgn > 0 ? 0.2 + Math.random() * 0.2 : -0.18 - Math.random() * 0.15; lat = (Math.random() - 0.5) * 0.35;
        if (Math.random() < 0.3) { off = 0.05 + Math.random() * 0.1; lat = (Math.random() < 0.5 ? -1 : 1) * (0.16 + Math.random() * 0.08); }
      }
      const tgt = { x: dir.x * off + dir.z * lat, y: COURT.rimY, z: dir.z * off - dir.x * lat };
      const sv = shotVelocity(from, tgt, arc + (Math.random() - 0.5) * 2);
      const res = simulate(from, sv.vel);
      if (res.made === make && (!swish || !res.rim) && (!airball || !res.rim)) pick = sv;
    }
    if (!pick) pick = shotVelocity(from, { x: 0, y: COURT.rimY, z: 0 }, arc);
    p.hasBall = false; this.holder = -1; this.lastTouch = p.i; this.shooter = p.i;
    this.shotPts = p.shot && p.shot.three ? 3 : 2;
    this.ball.state = 'flight'; this.ball.madeThisFlight = false; this.ball.events.length = 0;
    this.ball.set(from, pick.vel);
    p.stats.fga++;
    this.blockCheck = { t: 0, shooter: p.i };
  }

  startLayup(p) {
    this.startAct(p, 'layup', 0.95);
    p.ballMode = 'hold'; p.oneHand = true;
    p.shot = { released: false, dist: Math.hypot(p.x, p.z), contest: this.contest(p), layup: true };
    const l = Math.hypot(p.x, p.z);
    p.layTarget = { x: p.x / l * 0.9, z: p.z / l * 0.9 };
    this.ev('shotStart', { p: p.i, layup: true });
  }
  tickLayup(p, dt) {
    const t = p.actT;
    if (t < 0.3) { // gather steps toward rim
      const dx = p.layTarget.x - p.x, dz = p.layTarget.z - p.z, l = Math.hypot(dx, dz) || 1;
      p.vx = dx / l * Math.min(5, l / 0.4); p.vz = dz / l * Math.min(5, l / 0.4);
    } else if (!p.layJump) { p.layJump = true; p.vy = 3.6; p.y = 0.001; this.ev('jump', { p: p.i }); }
    else if (!p.shot.released && t > 0.62) {
      p.shot.released = true; p.layJump = false;
      const contest = Math.max(p.shot.contest, this.contest(p));
      const make = Math.random() < (0.9 - contest * 0.45);
      p.flick = true;
      const blocked = contest > 0.6 && this.p[1 - p.i].y > 0.3 && Math.random() < 0.45;
      if (blocked) { this.doBlock(p, this.p[1 - p.i]); return; }
      const from = { x: p.x + Math.sin(p.yaw) * 0.3, y: 2.75 + p.y, z: p.z + Math.cos(p.yaw) * 0.3 };
      let pick = null;
      for (let i = 0; i < 40 && !pick; i++) {
        // bank it off the glass or roll it in
        const tgt = make ? { x: (Math.random() - 0.5) * 0.08, y: COURT.rimY + 0.0, z: 0.06 + Math.random() * 0.04 } : { x: (Math.random() - 0.5) * 0.5, y: COURT.rimY, z: (Math.random() < 0.5 ? -0.22 : 0.25) };
        const sv = shotVelocity(from, tgt, 62 + Math.random() * 6);
        if (simulate(from, sv.vel).made === make) pick = sv;
      }
      if (!pick) pick = shotVelocity(from, { x: 0, y: COURT.rimY, z: 0.08 }, 62);
      p.hasBall = false; this.holder = -1; this.lastTouch = p.i; this.shooter = p.i; this.shotPts = 2;
      this.ball.state = 'flight'; this.ball.madeThisFlight = false; this.ball.set(from, pick.vel);
      p.stats.fga++; p.ballMode = 'follow';
      this.ev('release', { p: p.i, grade: 'layup' });
    }
  }

  startDunk(p) {
    this.startAct(p, 'dunk', 1.35);
    p.ballMode = 'dunk'; p.dunkFrom = { x: p.x, z: p.z }; p.dunked = false;
    const l = Math.hypot(p.x, p.z) || 1;
    p.dunkSpot = { x: p.x / l * 0.55, z: p.z / l * 0.55 };
    p.shot = { released: false, dist: l, contest: this.contest(p), dunk: true };
    this.ev('shotStart', { p: p.i, dunk: true });
  }
  tickDunk(p, dt) {
    const t = p.actT;
    if (t < 0.22) { p.vx *= 0.9; p.vz *= 0.9; return; } // gather
    if (!p.dunkJump) {
      p.dunkJump = true; p.vy = 4.6; p.y = 0.001; this.ev('jump', { p: p.i });
      p.jumpT0 = t;
    }
    if (!p.dunked) {
      // glide toward the rim
      const k = clamp((t - 0.22) / 0.42, 0, 1);
      p.x = lerp(p.dunkFrom.x, p.dunkSpot.x, easeOut(k)); p.z = lerp(p.dunkFrom.z, p.dunkSpot.z, easeOut(k)); p.vx = 0; p.vz = 0;
      if (k >= 1) {
        p.dunked = true; p.shot.released = true;
        const d = this.p[1 - p.i];
        const blocked = p.shot.contest > 0.5 && d.y > 0.4 && Math.random() < 0.3;
        if (blocked) { this.doBlock(p, d); return; }
        p.hasBall = false; this.holder = -1; this.lastTouch = p.i; this.shooter = p.i; this.shotPts = 2;
        this.ball.state = 'flight'; this.ball.madeThisFlight = false;
        this.ball.set({ x: 0, y: COURT.rimY + 0.2, z: 0.02 }, { x: 0, y: -5.5, z: 0 });
        p.stats.fga++; p.stats.dunks++;
        p.ballMode = 'rim'; p.rim = { x: p.dunkSpot.x * 0.45, y: COURT.rimY, z: p.dunkSpot.z * 0.45 };
        p.hang = 0.45; p.vy = 0;
        this.ev('dunk', { p: p.i }); this.hype = 1;
      }
    } else if (p.hang > 0) { p.hang -= dt; p.vy = 0; p.y = Math.max(p.y, 0.95); if (p.hang <= 0) { p.ballMode = ''; p.rim = null; p.vy = -0.5; p.vx = (p.dunkSpot.x) * 1.5; p.vz = p.dunkSpot.z * 1.5; } }
    if (p.y === 0 && p.dunked && p.hang <= 0) { p.actT = Math.max(p.actT, p.actDur - 0.15); }
  }

  doBlock(shooter, blocker) {
    shooter.hasBall = false; this.holder = -1; this.lastTouch = blocker.i;
    const b = this.releasePoint(shooter);
    const dx = shooter.x - blocker.x, dz = shooter.z - blocker.z, l = Math.hypot(dx, dz) || 1;
    this.ball.state = 'loose'; this.ball.set(b, { x: dx / l * 4 + (Math.random() - 0.5) * 2, y: -1.5, z: dz / l * 4 });
    shooter.ballMode = ''; shooter.shot && (shooter.shot.released = true);
    this.shooter = -1;
    this.ev('block', { p: blocker.i }); this.hype = Math.min(1, this.hype + 0.8);
  }

  // ---------------- ball ----------------
  carryBall(p, dt) {
    const yaw = p.yaw + p.spinYaw;
    const f = { x: Math.sin(yaw), z: Math.cos(yaw) }, r = { x: -Math.cos(yaw), z: Math.sin(yaw) };
    const side = p.ballHand === 'R' ? 1 : -1;
    const sp = Math.hypot(p.vx, p.vz);
    let pos;
    if (p.ballMode === 'dribble' && p.act === 'cross') {
      // low crossover bounce: in front from one hand to the other
      const k = clamp(p.actT / p.actDur, 0, 1);
      const s0 = side * (p.crossed ? -1 : 1); // original side sign
      const from = p.crossed ? -side : side;
      const lateral = lerp(from * 0.32, -from * 0.32, k);
      const y = BALL_R + (0.75 - BALL_R) * Math.abs(1 - 2 * k) ** 1.3;
      pos = { x: p.x + f.x * 0.42 + r.x * lateral, y, z: p.z + f.z * 0.42 + r.z * lateral };
      if (k > 0.5 && !p.crossBounced) { p.crossBounced = true; this.ev('bounce', { p: p.i }); }
      if (k < 0.5) p.crossBounced = false;
    } else if (p.ballMode === 'dribble') {
      const period = sp > 3.5 ? 0.42 : 0.52;
      const prev = p.dribT; p.dribT = (p.dribT + dt / period) % 1;
      if (prev < 0.5 && p.dribT >= 0.5) this.ev('bounce', { p: p.i });
      const hand = 0.82 + (p.defense ? 0 : 0.08) - (sp > 3.5 ? 0.0 : 0.06);
      const y = BALL_R + (hand - BALL_R) * Math.abs(1 - 2 * p.dribT) ** 1.5;
      const fw = 0.3 + Math.min(0.35, sp * 0.06);
      pos = { x: p.x + f.x * fw + r.x * side * 0.34, y, z: p.z + f.z * fw + r.z * side * 0.34 };
    } else if (p.ballMode === 'hold' && p.act === 'spin') {
      pos = { x: p.x + f.x * 0.25 + r.x * side * 0.3, y: 1.0, z: p.z + f.z * 0.25 + r.z * side * 0.3 };
    } else if (p.act === 'shoot') {
      const t = p.actT;
      const lift = clamp((t - 0.05) / 0.4, 0, 1);
      const y = lerp(1.15, 2.12, easeInOut(lift)) + p.y;
      pos = { x: p.x + f.x * lerp(0.34, 0.2, lift) + r.x * 0.1, y, z: p.z + f.z * lerp(0.34, 0.2, lift) + r.z * 0.1 };
    } else if (p.act === 'layup' || p.act === 'dunk') {
      const t = p.act === 'dunk' ? clamp((p.actT - 0.22) / 0.42, 0, 1) : clamp((p.actT - 0.3) / 0.32, 0, 1);
      const y = lerp(1.2, p.act === 'dunk' ? 2.75 : 2.55, easeInOut(t)) + p.y;
      pos = { x: p.x + f.x * lerp(0.3, 0.38, t) + r.x * side * 0.12, y, z: p.z + f.z * lerp(0.3, 0.38, t) + r.z * side * 0.12 };
    } else {
      pos = { x: p.x + f.x * 0.3 + r.x * side * 0.1, y: 1.1, z: p.z + f.z * 0.3 + r.z * side * 0.1 };
    }
    this.ball.set(pos, { x: p.vx, y: 0, z: p.vz });
  }

  tryGrab(p) {
    const b = this.ball.pos;
    if (this.ball.state === 'flight' && this.shooter === p.i && b.y > 2.0) return;
    const reachY = 2.35 + p.y;
    const dh = Math.hypot(b.x - p.x, b.z - p.z);
    if (dh < 0.75 && b.y < reachY && b.y > 0) {
      // can't grab ball that's still going toward the hoop above the rim height (goaltending-ish)
      if (this.ball.state === 'flight' && this.ball.vel.y < 0 && Math.hypot(b.x, b.z) < 1.0 && b.y > COURT.rimY - 0.2) return;
      const def = this.shooter >= 0 ? this.shooter !== p.i : this.lastTouch !== p.i;
      const wasSteal = this.stealBy === p.i;
      this.holder = p.i; p.hasBall = true; p.ballMode = 'dribble'; p.dribT = 0.1; p.ballHand = 'R';
      if (p.act === 'block' || p.act === 'steal') { p.act = ''; p.actT = 0; }
      this.ball.state = 'held';
      // possession changed -> must clear the ball beyond the arc
      const changed = this.lastTouch !== p.i || def || wasSteal;
      if ((this.shooter >= 0 && this.shooter !== p.i) || wasSteal || (this.shooter < 0 && changed && this.lastTouch !== p.i)) {
        this.needsClear = !isThree(p.x, p.z) || Math.hypot(p.x, p.z) < COURT.threeR + 0.15;
        if (this.needsClear) this.ev('mustClear', { p: p.i });
      } else if (this.shooter === p.i) this.needsClear = false;
      this.lastTouch = p.i; this.shooter = -1; this.stealBy = -1;
      this.ev(this.ball.state === 'held' && def ? 'rebound' : 'grab', { p: p.i });
    }
  }

  updateBall(dt) {
    if (this.holder >= 0) return;
    const b = this.ball;
    b.step(dt);
    // block check right after release
    if (this.blockCheck && this.ball.state === 'flight') {
      this.blockCheck.t += dt;
      const sh = this.p[this.blockCheck.shooter], d = this.p[1 - this.blockCheck.shooter];
      if (this.blockCheck.t < 0.28 && b.vel.y > 0 && (d.act === 'block' || d.y > 0.2)) {
        const hy = 2.6 + d.y + 0.25;
        const dist = Math.hypot(b.pos.x - d.x, b.pos.z - d.z);
        if (dist < 0.62 && Math.abs(b.pos.y - hy) < 0.45 && Math.random() < 0.5 + this.difficultyFor(d) * 0.2) {
          this.ev('block', { p: d.i }); this.hype = Math.min(1, this.hype + 0.8);
          b.vel.x = (b.pos.x - d.x) * 6 + (Math.random() - 0.5) * 3; b.vel.z = (b.pos.z - d.z) * 6 + 2; b.vel.y = -2;
          this.ball.state = 'loose'; this.shooter = -1; this.lastTouch = d.i; this.blockCheck = null;
        }
      }
      if (this.blockCheck && this.blockCheck.t > 0.3) this.blockCheck = null;
    }
    for (const e of b.events) {
      if (e.type === 'make' && this.shooter >= 0 && this.phase === 'play') this.score(this.shooter);
      else this.ev(e.type, { strength: e.strength || 0 });
    }
    b.events.length = 0;
    if (b.state === 'flight' && b.pos.y < 1.5 && !b.madeThisFlight) { b.state = 'loose'; }
  }

  score(i) {
    const p = this.p[i], pts = this.shotPts;
    p.pts += pts; p.stats.fg++;
    const sh = p.shot || {};
    this.ev('score', { p: i, pts, swish: !!(sh.grade === 'perfect'), dunk: !!sh.dunk });
    this.hype = Math.min(1, this.hype + (pts === 3 ? 0.9 : 0.6));
    this.shooter = -1;
    if (p.pts >= WIN_SCORE) { this.phase = 'over'; this.winner = i; this.ev('win', { p: i }); this.startAct(p, 'celebrate', 99); return; }
    this.phase = 'reset'; this.phaseT = 1.9; this.nextOff = 1 - i;
    p.pendingCelebrate = true;
  }

  // ---------------- AI ----------------
  think(p, dt) {
    const a = p.ai, o = this.p[1 - p.i], skill = this.difficulty;
    a.think -= dt;
    const inp = p.input;
    const smooth = (mx, mz) => { const k = Math.min(1, dt * (6 + skill * 8)); a.mx += (mx - a.mx) * k; a.mz += (mz - a.mz) * k; inp.mx = a.mx; inp.mz = a.mz; };
    if (p.act === 'fall' || p.act === 'getup') { inp.mx = inp.mz = 0; inp.shoot = false; return; }

    // shooting in progress: release near ideal timing
    if (p.act === 'shoot' && p.shot && !p.shot.released) {
      if (!a.releaseAt) a.releaseAt = SHOT_IDEAL + gauss() * (0.095 - skill * 0.065);
      inp.shoot = p.actT < a.releaseAt; return;
    }
    a.releaseAt = 0;

    if (this.holder === p.i) {
      // ---- offense ----
      const d = Math.hypot(p.x, p.z);
      const od = Math.hypot(o.x - p.x, o.z - p.z);
      const toH = Math.atan2(-p.x, -p.z), toO = Math.atan2(o.x - p.x, o.z - p.z);
      const inFront = Math.cos(angDiff(toO, toH)) > 0.35 && od < 2.3 && o.act !== 'fall' && o.act !== 'getup';
      inp.shoot = false; inp.sprint = false;
      if (this.needsClear) {
        const l = d || 1; const tx = p.x / l * 7.6, tz = Math.max(2.5, p.z / l * 7.6);
        const dx = tx - p.x, dz = tz - p.z, dl = Math.hypot(dx, dz) || 1; smooth(dx / dl, dz / dl); inp.sprint = true; return;
      }
      if (a.think <= 0) {
        a.think = 0.18 + Math.random() * 0.2;
        const open = !inFront || od > 2.4;
        if (d < 2.4 && Math.random() < 0.8) { inp.sprint = true; inp.shoot = true; return; }
        if (open && d < 7.4 && Math.random() < (d < 5 ? 0.55 : 0.3) * (od > 3 ? 1.4 : 1)) { inp.shoot = true; return; }
        if (inFront && od < 1.7 && p.cd <= 0) {
          const r = Math.random();
          if (r < 0.32) inp.cross = true; else if (r < 0.5) inp.spin = true;
          else if (r < 0.6 && d > 5.5 && d < 7.5) { inp.shoot = true; return; }
        }
        // choose drive lane
        const side = angDiff(toO, toH) > 0 ? -1 : 1;
        a.lane = inFront ? side * (0.6 + Math.random() * 0.4) : (Math.random() - 0.5) * 0.4;
        a.sprint = d < 8 && Math.random() < 0.6;
      }
      const dir = toH + (a.lane || 0);
      smooth(Math.sin(dir), Math.cos(dir)); inp.sprint = !!a.sprint;
      return;
    }
    if (this.holder === o.i) {
      // ---- defense ----
      inp.shoot = false;
      const dHoop = Math.hypot(o.x, o.z);
      const cushion = dHoop > 7.2 ? 1.7 : 1.15;
      const tx = o.x + (-o.x / (dHoop || 1)) * cushion, tz = o.z + (-o.z / (dHoop || 1)) * cushion;
      const dx = tx - p.x, dz = tz - p.z, dl = Math.hypot(dx, dz);
      const k = Math.min(1, dl / 0.6);
      smooth(dl > 0.05 ? dx / dl * k : 0, dl > 0.05 ? dz / dl * k : 0); inp.sprint = dl > 1.6;
      const od = Math.hypot(o.x - p.x, o.z - p.z);
      // contest shots
      if ((o.act === 'shoot' || o.act === 'layup' || o.act === 'dunk') && od < 2.2 && !p.act) {
        a.react += dt;
        if (a.react > 0.22 - skill * 0.12 && Math.random() < 0.75) { inp.shoot = true; a.react = 0; }
      } else a.react = 0;
      // poke
      if (od < 1.25 && p.stealCd <= 0 && !p.act && Math.random() < dt * (0.5 + skill * 0.6)) inp.cross = true;
      return;
    }
    // ---- loose ball: chase ----
    inp.shoot = false;
    const b = this.ball.pos;
    let tx = b.x + this.ball.vel.x * 0.35, tz = b.z + this.ball.vel.z * 0.35;
    const dx = tx - p.x, dz = tz - p.z, dl = Math.hypot(dx, dz) || 1;
    smooth(dx / dl, dz / dl); inp.sprint = true;
    if (b.y > 2.4 && dl < 1.2 && this.ball.vel.y < 0 && Math.hypot(b.x, b.z) > 0.6 && !p.act && Math.random() < 0.05) inp.shoot = true;
  }

  // ---------------- snapshot ----------------
  snapshot() {
    const P = (p) => ({
      x: p.x, z: p.z, y: p.y, vx: p.vx, vz: p.vz, yaw: p.yaw, spinYaw: p.spinYaw, act: p.act, actT: p.actT, actDur: p.actDur,
      hasBall: p.hasBall, ballHand: p.ballHand, ballMode: p.ballMode, defense: p.defense, oneHand: p.oneHand, flick: p.flick,
      rim: p.rim, reach: p.reach, lookAt: p.lookAt, pts: p.pts,
      meter: p.act === 'shoot' && p.shot && !p.shot.released ? { t: p.actT, ideal: SHOT_IDEAL, w: this.shotWindow(p), max: SHOT_MAX } : null,
    });
    return {
      p: this.p.map(P), b: { ...this.ball.pos }, bs: this.ball.state, holder: this.holder,
      needsClear: this.needsClear, phase: this.phase, winner: this.winner, hype: this.hype, t: this.t,
    };
  }
}

// --- quick physics preview so the decided outcome matches what the ball really does ---
function simulate(from, vel) {
  const b = new BallPhysics(); b.set(from, vel);
  let rim = false;
  for (let i = 0; i < 360; i++) {
    b.step(1 / 120);
    for (const e of b.events) if (e.type === 'rim' || e.type === 'board') rim = true;
    b.events.length = 0;
    if (b.madeThisFlight) return { made: true, rim };
    if (b.pos.y < 1.2 && b.vel.y < 0) break;
  }
  return { made: false, rim };
}

function lerp(a, b, t) { return a + (b - a) * t; }
function lerpAng(a, b, t) { return a + angDiff(b, a) * Math.min(1, t); }
function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; }
function easeOut(t) { return 1 - (1 - t) ** 2; }
function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 0.5 * 0.5; }
export { SHOT_IDEAL, SHOT_MAX };
