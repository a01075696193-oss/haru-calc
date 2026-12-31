// Circuit geometry: straights + arcs with clothoid blends, sampled every STEP metres.
// Heading 0 = east, 90 = north.  World axes: x east, z south (three.js), y up.
export const STEP = 2;
const HALF = 7;                         // half track width
// [type, length|radius, angle(+left), name]
const SEG = [
  ['S', 296, 'START'], ['A', 25, 118, 'T1'], ['S', 64], ['A', 58, -52, 'T2'], ['S', 150], ['A', 74, -66, 'T3'],
  ['S', 420], ['A', 44, 84, 'T4'], ['S', 130], ['A', 112, -92, 'T5'], ['S', 190], ['A', 62, 58, 'T6'], ['S', 150], ['A', 48, 50, 'T7'],
  ['S', 270], ['A', 250, 21, 'T8'], ['S', 260], ['A', 190, -31, 'T9'], ['S', 100, 'x1'], ['A', 36, 90, 'T10'],
  ['S', 460, 'STRIP'], ['A', 1000, -8, 'T11'], ['S', 400], ['A', 1000, 8, 'T12'], ['S', 440, 'y1'],
  ['A', 32, 74, 'T13'], ['S', 42], ['A', 34, -58, 'T14'], ['S', 58], ['A', 60, 74, 'T15'],
  ['S', 480, 'x2'], ['A', 300, 24, 'T16'], ['S', 400], ['A', 320, -24, 'T17'], ['S', 260], ['A', 40, 90, 'T18'], ['S', 480, 'y2'],
];
const rad = Math.PI / 180;
function walk(seg, ds) {
  // curvature profile, then integrate
  const K = [], names = []; let s = 0;
  for (const g of seg) {
    if (g[0] === 'S') { K.push([s, s + g[1], 0]); s += g[1]; if (g[2]) names.push([g[2], s - g[1], s]); }
    else { const L = Math.abs(g[2]) * rad * g[1]; K.push([s, s + L, Math.sign(g[2]) / g[1]]); names.push([g[3], s, s + L, g[1], g[2]]); s += L; }
  }
  const L = s, n = Math.round(L / ds), h = L / n, k = new Float64Array(n);
  // exact cell averages keep every corner's total angle
  for (const [a, b, c] of K) if (c) for (let i = Math.floor(a / h); i < n && i * h < b; i++) k[i] += c * (Math.min(b, (i + 1) * h) - Math.max(a, i * h)) / h;
  return { L, n, h, k, names };
}
function smooth(k, r) { // box blur twice = clothoid-like entries that keep the total turning angle
  const n = k.length; let a = k; for (let p = 0; p < 2; p++) { const b = new Float64Array(n); let w = 0; for (let i = -r; i <= r; i++) w += a[(i + n) % n]; for (let i = 0; i < n; i++) { b[i] = w / (2 * r + 1); w += a[(i + r + 1) % n] - a[(i - r + n) % n]; } a = b; } return a;
}
function integrate(k, h, a0) { const n = k.length, x = new Float64Array(n + 1), y = new Float64Array(n + 1), a = new Float64Array(n + 1); a[0] = a0; for (let i = 0; i < n; i++) { const m = a[i] + k[i] * h / 2; x[i + 1] = x[i] + Math.cos(m) * h; y[i + 1] = y[i] + Math.sin(m) * h; a[i + 1] = a[i] + k[i] * h; } return { x, y, a }; }
export class Track {
  constructor() {
    const seg = SEG.map(g => g.slice()), id = q => seg.find(g => g[0] === 'S' && g[2] === q);
    // close the loop by adjusting two opposite pairs of straights
    let W; for (let it = 0; it < 12; it++) {
      W = walk(seg, STEP); const k = smooth(W.k, 5), P = integrate(k, W.h, 90 * rad), ex = P.x[W.n], ey = P.y[W.n]; this._k = k; this._P = P; if (Math.hypot(ex, ey) < .002) break; if (it > 10) break;
      // x2 runs east, x1 west, y1 (strip) south, y2 north
      id('x2')[1] -= ex * .5; id('x1')[1] += ex * .5; id('y2')[1] -= ey * .5; id('y1')[1] += ey * .5;
    }
    const n = this.n = W.n, h = this.h = W.h, P = this._P; this.length = W.L; this.half = HALF; this.err = Math.hypot(P.x[n], P.y[n]);
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.tx = new Float32Array(n); this.tz = new Float32Array(n); this.k = new Float32Array(n);
    // spread the last millimetres of closure error
    for (let i = 0; i < n; i++) { const f = i / n; this.x[i] = P.x[i] - P.x[n] * f; this.z[i] = -(P.y[i] - P.y[n] * f); this.tx[i] = Math.cos(P.a[i]); this.tz[i] = -Math.sin(P.a[i]); this.k[i] = this._k[i]; }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { x0 = Math.min(x0, this.x[i]); x1 = Math.max(x1, this.x[i]); z0 = Math.min(z0, this.z[i]); z1 = Math.max(z1, this.z[i]); }
    this.box = [x0, z0, x1, z1]; this.corners = W.names.filter(q => q[0][0] === 'T'); this.names = W.names; this.seg = seg;
    this._line(); this._speed(); this._walls();
  }
  wrap(s) { const L = this.length; s %= L; return s < 0 ? s + L : s; }
  delta(a, b) { let d = (b - a) % this.length; if (d > this.length / 2) d -= this.length; if (d < -this.length / 2) d += this.length; return d; }
  _f(s) { const u = this.wrap(s) / this.h, i = Math.floor(u) % this.n; return [i, (i + 1) % this.n, u - Math.floor(u)]; }
  lerp(A, s) { const [i, j, f] = this._f(s); return A[i] + (A[j] - A[i]) * f; }
  // world position at distance s, lateral d (+right)
  at(s, d = 0, o = {}) {
    const [i, j, f] = this._f(s); let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * f, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * f; const q = 1 / Math.hypot(tx, tz); tx *= q; tz *= q;
    o.x = this.x[i] + (this.x[j] - this.x[i]) * f - tz * d; o.z = this.z[i] + (this.z[j] - this.z[i]) * f + tx * d; o.tx = tx; o.tz = tz; o.k = this.k[i] + (this.k[j] - this.k[i]) * f; o.yaw = Math.atan2(-tx, -tz); return o;
  }
  // nearest (s,d) from a world point, searching around a hint
  project(x, z, hint, span = 30) {
    const n = this.n; let c = hint == null ? -1 : Math.round(this.wrap(hint) / this.h) % n, best = 1e18, b = 0;
    if (c < 0) { for (let i = 0; i < n; i += 4) { const e = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2; if (e < best) { best = e; b = i; } } c = b; best = 1e18; }
    for (let q = -span; q <= span; q++) { const i = (c + q + n * 2) % n, e = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2; if (e < best) { best = e; b = i; } }
    const dx = x - this.x[b], dz = z - this.z[b], a = dx * this.tx[b] + dz * this.tz[b], k = this.k[b]; const lat = -dx * this.tz[b] + dz * this.tx[b]; const along = a / Math.max(.3, 1 + k * lat);
    return { s: this.wrap(b * this.h + along), d: lat, i: b };
  }
  _line() { // racing line: minimise curvature inside the usable width
    const n = this.n, w = HALF - 1.55; let d = new Float64Array(n); const k = this.k, h = this.h;
    const m = 6, N = Math.floor(n / m); let q = new Float64Array(N); const kk = new Float64Array(N); for (let i = 0; i < N; i++) { let a = 0; for (let j = 0; j < m; j++) a += k[(i * m + j) % n]; kk[i] = a / m; } const H = h * n / N;
    for (let it = 0; it < 5200; it++) for (let i = (it & 1); i < N; i += 2) { // relax: path curvature k_p = k + d'' (d to the left positive here)
      const a2 = q[(i + N - 2) % N], a = q[(i + N - 1) % N], b = q[(i + 1) % N], b2 = q[(i + 2) % N], r = kk[(i + N - 1) % N] - 2 * kk[i] + kk[(i + 1) % N]; const t = (4 * (a + b) - a2 - b2 - r * H * H) / 6; q[i] = Math.max(-w, Math.min(w, q[i] + (t - q[i]) * .9)); }
    for (let i = 0; i < n; i++) { const u = i / m, a = Math.floor(u) % N, f = u - Math.floor(u); const p = q[(a + N - 1) % N], b = q[a], c = q[(a + 1) % N], e = q[(a + 2) % N]; d[i] = b + .5 * f * (c - p + f * (2 * p - 5 * b + 4 * c - e + f * (3 * (b - c) + e - p))); }
    this.line = new Float32Array(n); for (let i = 0; i < n; i++) this.line[i] = -d[i]; // +right
    this.kl = new Float32Array(n); for (let i = 0; i < n; i++) { const a = d[(i + n - 3) % n], b = d[i], c = d[(i + 3) % n]; this.kl[i] = k[i] + (a - 2 * b + c) / (9 * h * h); }
  }
  _speed() { // ideal speed along the line (m/s): grip circle with downforce, braking backwards, power forwards
    const n = this.n, h = this.h, v = new Float64Array(n), V = 96; for (let i = 0; i < n; i++) { const k = Math.abs(this.kl[i]) + 1e-5; const mu = 1.75, aero = .0036; const q = k - aero * 1.0 / 9.81 * 9.81 * .32; let u = Math.sqrt(mu * 9.81 / Math.max(k - mu * aero * .55, 1e-4)); v[i] = Math.min(V, u); }
    const brake = u => 16 + u * u * .0034, acc = u => Math.min(12.5, 640 / Math.max(u, 20)) - u * u * .00068;
    for (let p = 0; p < 2; p++) for (let i = n - 1; i >= 0; i--) { const j = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * brake(v[j]) * h)); }
    this.vmax = new Float32Array(v); // corner + braking envelope
    for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const j = (i + n - 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * Math.max(.2, acc(v[j])) * h)); }
    this.v = new Float32Array(v); let t = 0; for (let i = 0; i < n; i++) t += h / v[i]; this.lapTime = t;
  }
  _walls() { // distance of the barriers from the centre line, more run-off outside slow corners
    const n = this.n, L = new Float32Array(n).fill(HALF + 1.7), R = new Float32Array(n).fill(HALF + 1.7), h = this.h; const add = (A, s0, s1, w) => { for (let s = s0; s <= s1; s += h) { const i = Math.round(this.wrap(s) / h) % n, t = (s - s0) / (s1 - s0), b = Math.sin(Math.PI * t) ** .75; A[i] = Math.max(A[i], HALF + 1.7 + w * b); } };
    for (const c of this.corners) { const [nm, a, b, r, ang] = c; const o = ang > 0 ? R : L, i = ang > 0 ? L : R; if (r < 130) { add(o, a - 46, b + 62, r < 45 ? 11 : 6.5); add(i, a - 12, b + 12, 1.2); } }
    // pit side of the main straight is a low pit wall
    this.wl = L; this.wr = R;
  }
}
