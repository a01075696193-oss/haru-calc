// Ball physics: gravity, spin, floor, rim (torus), backboard, pole. Pure math so it can run headless.
import { COURT } from './const.js';

export const BALL_R = 0.12;
const G = -9.81;

export class BallPhysics {
  constructor() {
    this.pos = { x: 0, y: 1, z: 5 }; this.vel = { x: 0, y: 0, z: 0 };
    this.spin = { x: 0, y: 0, z: 0 };
    this.r = BALL_R;
    this.state = 'held'; // held | flight | loose
    this.events = []; // {type:'rim'|'board'|'floor'|'make'|'net', strength}
    this.prevY = 0; this.madeThisFlight = false; this.inNet = 0;
  }

  set(p, v) { this.pos.x = p.x; this.pos.y = p.y; this.pos.z = p.z; if (v) { this.vel.x = v.x; this.vel.y = v.y; this.vel.z = v.z; } }

  // velocity to go from p to target t with flight time T
  static launch(p, t, T) {
    return { x: (t.x - p.x) / T, y: (t.y - p.y - 0.5 * G * T * T) / T, z: (t.z - p.z) / T };
  }

  step(dt) {
    const sub = 6, h = dt / sub;
    for (let i = 0; i < sub; i++) this._sub(h);
  }

  _sub(h) {
    const p = this.pos, v = this.vel, r = this.r;
    const drag = 1 - 0.012 * h;
    v.x *= drag; v.z *= drag; v.y += G * h;
    // net drag: ball inside net cylinder under rim slows down
    const dxz = Math.hypot(p.x, p.z);
    if (p.y < COURT.rimY && p.y > COURT.rimY - 0.5 && dxz < COURT.rimR) {
      v.x *= 1 - 3 * h; v.z *= 1 - 3 * h; v.y *= 1 - 1.6 * h;
      if (this.inNet <= 0) this.events.push({ type: 'net', strength: Math.abs(v.y) });
      this.inNet = 0.3;
      // pull toward center axis so it drops through
      v.x -= p.x * 6 * h; v.z -= p.z * 6 * h;
    }
    this.inNet -= h;
    const py = p.y;
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    // make detection: crossing rim plane downward inside ring
    if (py >= COURT.rimY && p.y < COURT.rimY && v.y < 0) {
      const d = Math.hypot(p.x, p.z);
      if (d < COURT.rimR - 0.015 && !this.madeThisFlight) { this.madeThisFlight = true; this.events.push({ type: 'make' }); }
    }

    // floor
    if (p.y < r) {
      p.y = r;
      if (v.y < 0) {
        const s = -v.y;
        v.y = s > 0.4 ? s * 0.76 : 0;
        v.x *= 0.86; v.z *= 0.86;
        if (s > 0.6) this.events.push({ type: 'floor', strength: s });
      }
      if (Math.abs(v.y) < 0.01) { v.x *= 1 - 1.2 * h; v.z *= 1 - 1.2 * h; }
    }

    // rim torus: nearest point on circle (radius R, y=rimY) to ball center
    {
      const R = COURT.rimR, tube = 0.0095;
      const ang = Math.atan2(p.z, p.x);
      const cx = Math.cos(ang) * R, cz = Math.sin(ang) * R;
      let nx = p.x - cx, ny = p.y - COURT.rimY, nz = p.z - cz;
      const d = Math.hypot(nx, ny, nz), min = r + tube;
      if (d < min && d > 1e-6) {
        nx /= d; ny /= d; nz /= d;
        p.x += nx * (min - d); p.y += ny * (min - d); p.z += nz * (min - d);
        const vn = v.x * nx + v.y * ny + v.z * nz;
        if (vn < 0) {
          const e = 0.58;
          v.x -= (1 + e) * vn * nx; v.y -= (1 + e) * vn * ny; v.z -= (1 + e) * vn * nz;
          // tangential friction
          v.x *= 0.9; v.z *= 0.9;
          if (-vn > 0.5) this.events.push({ type: 'rim', strength: -vn });
        }
      }
      // rim bracket (front of board) treat as small box near board
    }

    // backboard (thin box) face at z=boardZ, x in [-0.9,0.9], y in [2.9,3.95]
    {
      const z0 = COURT.boardZ, bz = z0 - 0.03;
      if (p.x > -0.9 - r && p.x < 0.9 + r && p.y > 2.9 - r && p.y < 3.95 + r) {
        if (p.z - r < z0 && p.z > bz) {
          p.z = z0 + r;
          if (v.z < 0) { const s = -v.z; v.z = s * 0.62; v.x *= 0.85; v.y *= 0.9; if (s > 0.5) this.events.push({ type: 'board', strength: s }); }
        } else if (p.z + r > bz && p.z < z0 && p.z < bz) {
          p.z = bz - r; if (v.z > 0) v.z *= -0.5;
        }
      }
    }
    // pole behind the board
    {
      const pz = COURT.baseZ - 1.0, dx = p.x, dz = p.z - pz, d = Math.hypot(dx, dz), min = r + 0.13;
      if (p.y < 3.9 && d < min && d > 1e-6) {
        p.x += dx / d * (min - d); p.z += dz / d * (min - d);
        const vn = (v.x * dx + v.z * dz) / d; if (vn < 0) { v.x -= 1.5 * vn * dx / d; v.z -= 1.5 * vn * dz / d; }
      }
    }
    // soft walls keep it near the court
    for (const [k, lo, hi] of [['x', -11, 11], ['z', -5.5, 17]]) {
      if (p[k] < lo) { p[k] = lo; v[k] = Math.abs(v[k]) * 0.4; }
      if (p[k] > hi) { p[k] = hi; v[k] = -Math.abs(v[k]) * 0.4; }
    }
  }
}

// Compute a shot: returns {vel, T} from release point to target (rim center + offset) with nice arc.
export function shotVelocity(from, target, arcDeg = 50) {
  const dx = target.x - from.x, dz = target.z - from.z, dy = target.y - from.y;
  const d = Math.hypot(dx, dz);
  // pick angle, solve speed: dy = d*tan(a) - g d^2 / (2 v^2 cos^2 a)
  const a = arcDeg * Math.PI / 180;
  const denom = 2 * Math.cos(a) ** 2 * (d * Math.tan(a) - dy);
  const v = Math.sqrt((-G) * d * d / Math.max(0.05, denom));
  const vh = v * Math.cos(a), vy = v * Math.sin(a);
  return { vel: { x: dx / d * vh, y: vy, z: dz / d * vh }, T: d / vh };
}
