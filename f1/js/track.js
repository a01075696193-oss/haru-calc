// 서킷 수학: 중심선 스플라인, 레이싱 라인, 속도 프로파일, 위치 질의. (THREE 의존 없음 → node에서 테스트 가능)
// 좌표계: x 동쪽, z 남쪽, y 위. 차 진행방향 f=(sinψ,cosψ), 왼쪽 법선 n=(tz,-tx). d>0 은 진행방향 왼쪽.

export const G = 9.81;

function catmull(p0, p1, p2, p3, t) {
  // centripetal 대신 균일 Catmull-Rom (제어점 간격이 비슷하게 설계됨) + 이후 평활화
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.w = def.width / 2;                 // 반폭
    this.ds = 2;
    this._build();
  }

  _build() {
    const def = this.def, pts = def.points, n = pts.length;
    // 1) 촘촘히 샘플링
    const dense = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let k = 0; k < 40; k++) dense.push(catmull(p0, p1, p2, p3, k / 40));
    }
    // 2) 평활화 (곡률 연속에 가깝게)
    let cur = dense;
    for (let pass = 0; pass < (def.smooth ?? 6); pass++) {
      const m = cur.length, nx = new Array(m);
      for (let i = 0; i < m; i++) {
        const a = cur[(i - 2 + m) % m], b = cur[(i - 1 + m) % m], c = cur[i], d = cur[(i + 1) % m], e = cur[(i + 2) % m];
        nx[i] = [(a[0] + 4 * b[0] + 6 * c[0] + 4 * d[0] + e[0]) / 16, (a[1] + 4 * b[1] + 6 * c[1] + 4 * d[1] + e[1]) / 16];
      }
      cur = nx;
    }
    // 3) 시작점(제어점0)에 가장 가까운 샘플을 0번으로
    let best = 0, bd = 1e18;
    for (let i = 0; i < cur.length; i++) {
      const dx = cur[i][0] - pts[0][0], dz = cur[i][1] - pts[0][1], dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = i; }
    }
    cur = cur.slice(best).concat(cur.slice(0, best));
    // 4) 호장 균일 재샘플
    const m = cur.length, cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const a = cur[i], b = cur[(i + 1) % m];
      cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const total = cum[m];
    const N = Math.round(total / this.ds);
    this.N = N; this.L = N * this.ds; const ds = this.ds;
    const x = new Float32Array(N), z = new Float32Array(N);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const target = (i / N) * total;
      while (cum[j + 1] < target) j++;
      const a = cur[j], b = cur[(j + 1) % m], t = (target - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      x[i] = a[0] + (b[0] - a[0]) * t; z[i] = a[1] + (b[1] - a[1]) * t;
    }
    this.x = x; this.z = z;
    this._derive();
    this._heights();
    this._racingLine();
    this._zones();
  }

  _derive() {
    const { N, x, z, ds } = this;
    const tx = new Float32Array(N), tz = new Float32Array(N), nx = new Float32Array(N), nz = new Float32Array(N), kap = new Float32Array(N), hd = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = x[b] - x[a], dz = z[b] - z[a]; const l = Math.hypot(dx, dz);
      dx /= l; dz /= l; tx[i] = dx; tz[i] = dz; nx[i] = dz; nz[i] = -dx; hd[i] = Math.atan2(dx, dz);
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N;
      let dh = hd[b] - hd[a]; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      kap[i] = dh / (6 * ds);                // 왼쪽 회전이 +
    }
    this.tx = tx; this.tz = tz; this.nx = nx; this.nz = nz; this.kap = kap; this.hd = hd;
  }

  _heights() {
    const { N, L, ds } = this, y = new Float32Array(N), waves = this.def.elev || [];
    for (let i = 0; i < N; i++) {
      const s = i * ds; let h = 0;
      for (const [amp, k, ph] of waves) h += amp * Math.sin(2 * Math.PI * k * s / L + ph);
      y[i] = h;
    }
    // 시작 직선은 평평하게: 0 근처 가중
    const flat = this.def.flatAround;
    if (flat) for (let i = 0; i < N; i++) {
      let s = i * ds; if (s > L / 2) s -= L; const a = Math.abs(s);
      if (a < flat[1]) { const t = a < flat[0] ? 0 : (a - flat[0]) / (flat[1] - flat[0]); y[i] = y[i] * (t * t * (3 - 2 * t)); }
    }
    if (this.def.yBase) for (let i = 0; i < N; i++) y[i] += this.def.yBase;
    const slope = new Float32Array(N);
    for (let i = 0; i < N; i++) slope[i] = (y[(i + 2) % N] - y[(i - 2 + N) % N]) / (4 * ds);
    this.y = y; this.slope = slope;
  }

  _racingLine() {
    const { N, x, z, nx, nz, w } = this;
    const lim = w - 1.6, d = new Float32Array(N);
    // 거친 격자(약 16m)에서 최소곡률 해를 구한 뒤 보간 → 장파장 수렴이 빠름
    const M = Math.floor(N / 8), idx = new Int32Array(M);
    for (let j = 0; j < M; j++) idx[j] = Math.round(j * N / M) % N;
    const cd = new Float64Array(M), cx = new Float64Array(M), cz = new Float64Array(M);
    const P = (j) => { const i = idx[j]; return [x[i] + nx[i] * cd[j], z[i] + nz[i] * cd[j]]; };
    for (let it = 0; it < 1600; it++) {
      for (let j = 0; j < M; j++) {
        const i = idx[j];
        const a = P((j - 2 + M) % M), b = P((j - 1 + M) % M), c = P((j + 1) % M), e = P((j + 2) % M);
        const tx = (-a[0] + 4 * b[0] + 4 * c[0] - e[0]) / 6, tz = (-a[1] + 4 * b[1] + 4 * c[1] - e[1]) / 6;
        let nd = (tx - x[i]) * nx[i] + (tz - z[i]) * nz[i];
        nd = Math.max(-lim, Math.min(lim, nd));
        cd[j] = cd[j] + (nd - cd[j]) * 1.4;
        cd[j] = Math.max(-lim, Math.min(lim, cd[j]));
      }
    }
    for (let j = 0; j < M; j++) {
      const a = idx[j], b = idx[(j + 1) % M], span = (b - a + N) % N || N;
      for (let k = 0; k < span; k++) {
        const t = k / span, sm = t * t * (3 - 2 * t);
        d[(a + k) % N] = cd[j] + (cd[(j + 1) % M] - cd[j]) * sm;
      }
    }
    const px = new Float32Array(N), pz = new Float32Array(N);
    for (let it = 0; it < 60; it++) {
      for (let i = 0; i < N; i++) { px[i] = x[i] + nx[i] * d[i]; pz[i] = z[i] + nz[i] * d[i]; }
      for (let i = 0; i < N; i++) {
        const a = (i - 1 + N) % N, b = (i + 1) % N, a2 = (i - 2 + N) % N, b2 = (i + 2) % N;
        const tx = (-px[a2] + 4 * px[a] + 4 * px[b] - px[b2]) / 6, tz = (-pz[a2] + 4 * pz[a] + 4 * pz[b] - pz[b2]) / 6;
        let nd = (tx - x[i]) * nx[i] + (tz - z[i]) * nz[i];
        nd = Math.max(-lim, Math.min(lim, nd));
        d[i] = d[i] + (nd - d[i]) * 0.8;
        px[i] = x[i] + nx[i] * d[i]; pz[i] = z[i] + nz[i] * d[i];
      }
    }
    // 한 번 더 부드럽게
    for (let pass = 0; pass < 6; pass++) {
      const c = d.slice();
      for (let i = 0; i < N; i++) d[i] = (c[(i - 1 + N) % N] + 2 * c[i] + c[(i + 1) % N]) / 4;
    }
    this.lineD = d;
    // 라인 곡률, 호길이 비율
    const lk = new Float32Array(N), ratio = new Float32Array(N);
    const lx = new Float32Array(N), lz = new Float32Array(N);
    for (let i = 0; i < N; i++) { lx[i] = x[i] + nx[i] * d[i]; lz[i] = z[i] + nz[i] * d[i]; }
    const S = 3;
    for (let i = 0; i < N; i++) {
      const a = (i - S + N) % N, b = (i + S) % N;
      const ax = lx[i] - lx[a], az = lz[i] - lz[a], bx = lx[b] - lx[i], bz = lz[b] - lz[i];
      const cross = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(lx[b] - lx[a], lz[b] - lz[a]);
      // 부호: 왼쪽 회전이 +. 우리 좌표에서 cross<0 이 왼쪽 회전 (f=(sinψ,cosψ), ψ 증가=왼쪽)
      lk[i] = -2 * cross / (la * lb * lc + 1e-9);
      const nn = (i + 1) % N; ratio[i] = Math.hypot(lx[nn] - lx[i], lz[nn] - lz[i]) / this.ds;
    }
    for (let pass = 0; pass < 4; pass++) {
      const c = lk.slice();
      for (let i = 0; i < N; i++) lk[i] = (c[(i - 1 + N) % N] + 2 * c[i] + c[(i + 1) % N]) / 4;
    }
    this.lineK = lk; this.lineRatio = ratio; this.lineX = lx; this.lineZ = lz;
    this.baseProfile = this.computeProfile();
  }

  // 공력 포함 한계 속도 프로파일 (AI/라인 보조용). 단위 m/s, 샘플별.
  computeProfile(o = {}) {
    const mu = o.mu ?? 1.72, mass = 798, cla = o.cla ?? 3.7, cda = o.cda ?? 1.45, P = o.power ?? 690e3, vmax = o.vmax ?? 110, brakeK = o.brake ?? 1.0;
    const { N, ds, lineK, lineRatio, slope } = this;
    const v = new Float32Array(N), rho = 1.2;
    const k = 0.5 * rho * cla, kD = 0.5 * rho * cda;
    for (let i = 0; i < N; i++) {
      const kp = Math.abs(lineK[i]);
      const denom = kp - mu * k / mass;
      v[i] = denom <= 1e-6 ? vmax : Math.min(vmax, Math.sqrt(mu * G / denom));
    }
    const accel = (vv, i) => {
      const tract = mu * 0.9 * (0.53 * mass * G + 0.57 * k * vv * vv) / mass;
      const eng = P / (mass * Math.max(vv, 8));
      return Math.max(0.3, Math.min(tract, eng) - kD * vv * vv / mass - G * slope[i] - 0.14);
    };
    const brake = (vv, i) => brakeK * (mu * 0.97 * (mass * G + k * vv * vv)) / mass + kD * vv * vv / mass + G * slope[i];
    for (let rep = 0; rep < 3; rep++) {
      for (let i = 0; i < N * 2; i++) {
        const a = i % N, b = (i + 1) % N, step = ds * lineRatio[a];
        const vn = Math.sqrt(v[a] * v[a] + 2 * accel(v[a], a) * step);
        if (vn < v[b]) v[b] = vn;
      }
      for (let i = N * 2; i > 0; i--) {
        const b = i % N, a = (i - 1 + N) % N, step = ds * lineRatio[a];
        const vp = Math.sqrt(v[b] * v[b] + 2 * brake(v[b], a) * step);
        if (vp < v[a]) v[a] = vp;
      }
    }
    return v;
  }

  _zones() {
    const def = this.def, L = this.L;
    this.sectors = def.sectors.map(f => f * L);
    this.drs = (def.drs || []).map(([a, b, det]) => ({ a: a * L, b: b * L, det: det * L }));
    // 피트 레인 (오른쪽, d<0)
    const pit = def.pit;
    this.pit = {
      offset: -(this.w + 3.6 + 6.5),            // 피트 레인 중심
      width: 11,
      inS: L - pit.before, outS: pit.after,
      blend: pit.blend ?? 120,
      limit: 80 / 3.6,
      boxS: Array.from({ length: 10 }, (_, k) => -126 + k * 28 + 14 + (pit.boxShift || 0)),
    };
    // 코너 방향 (그리드 쪽 결정): 직선 끝 이후의 첫 코너 방향
    let sgn = 0;
    for (let i = 0; i < this.N * 0.5 && !sgn; i++) { const kk = this.kap[i]; if (Math.abs(kk) > 1 / 120) sgn = Math.sign(kk); }
    this.gridSide = sgn || 1;                 // +1이면 왼쪽 코너 → 인코스는 왼쪽
    // 연석/자갈 플래그
    const N = this.N, kerbL = new Uint8Array(N), kerbR = new Uint8Array(N), grvL = new Uint8Array(N), grvR = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const kp = this.kap[i], a = Math.abs(kp);
      if (a > 1 / 420) { if (kp > 0) kerbL[i] = 1; else kerbR[i] = 1; }
      if (a > 1 / 110) { if (kp > 0) kerbR[i] = 1; else kerbL[i] = 1; }
      if (a > 1 / 260) { if (kp > 0) grvR[i] = 1; else grvL[i] = 1; }
    }
    // 연석 덩어리 다듬기: 짧은 구간 제거, 가장자리 확장
    const clean = (arr) => {
      const out = new Uint8Array(N); let i = 0;
      while (i < N) { if (arr[i]) { let j = i; while (j < N && arr[j]) j++; if (j - i >= 12) for (let k = i - 6; k < j + 6; k++) out[(k + N) % N] = 1; i = j; } else i++; }
      return out;
    };
    this.kerbL = clean(kerbL); this.kerbR = clean(kerbR); this.grvL = clean(grvL); this.grvR = clean(grvR);
    // 피트 구간에서는 오른쪽 연석/자갈 제거
    for (let i = 0; i < N; i++) { const s = i * this.ds; if (this.inPitZone(s, 40)) { this.kerbR[i] = 0; this.grvR[i] = 0; } }
    this.kerbW = def.kerbWidth ?? 1.6;
    this.wallBase = def.wall;               // {near:bool, dist:[...]} 아래 wallDist에서 사용
  }

  // 피트 구간(오른쪽 피트월/레인이 있는 s)인지. pad: 여유
  inPitZone(s, pad = 0) {
    const L = this.L; s = ((s % L) + L) % L; const p = this.pit;
    return s >= p.inS - pad || s <= p.outS + pad;
  }
  pitOffsetAt(s) {                           // 피트 레인 중심의 횡위치 (연결로 포함)
    const L = this.L, p = this.pit; let u = ((s % L) + L) % L; if (u > L / 2) u -= L;
    const a = p.inS - L, b = p.outS;           // a<0, b>0
    if (u < a || u > b) return 0;
    const t1 = Math.min(1, (u - a) / p.blend), t2 = Math.min(1, (b - u) / p.blend);
    const sm = (t) => t * t * (3 - 2 * t);
    return p.offset * sm(t1) * sm(t2);
  }

  // 벽까지 거리(중심선 기준). side +1 왼쪽, -1 오른쪽
  wallDist(i, side) {
    const w = this.w, wd = this.def.wall;
    const s = i * this.ds;
    if (side < 0 && this.inPitZone(s, 0)) {
      // 피트월은 진입/진출 연결로 제외한 구간에서만
      const p = this.pit, L = this.L; let u = s; if (u > L / 2) u -= L;
      const a = p.inS - L + p.blend + 10, b = p.outS - p.blend - 10;
      if (u > a && u < b) return w + 2.4;
      return Infinity;
    }
    const base = wd.near ? w + wd.near : w + wd.far;
    const varia = wd.vary ? Math.sin(i * 0.013 + (side > 0 ? 0 : 2)) * wd.vary + Math.sin(i * 0.041) * wd.vary * 0.4 : 0;
    return Math.max(w + 2.2, base + varia + ((side > 0 ? this.grvL[i] : this.grvR[i]) ? 14 : 0));
  }

  // 위치 질의. out: {i,s,d,y,tx,tz,hd}. hint=이전 인덱스(없으면 전체 탐색)
  locate(px, pz, hint, out = {}) {
    const { N, x, z, ds } = this;
    let lo, hi, best = -1, bd = 1e30;
    const search = (a, b, step) => {
      for (let k = a; k <= b; k += step) {
        const i = ((k % N) + N) % N, dx = px - x[i], dz = pz - z[i], dd = dx * dx + dz * dz;
        if (dd < bd) { bd = dd; best = i; }
      }
    };
    if (hint === undefined || hint < 0) { search(0, N - 1, 4); const c = best; bd = 1e30; search(c - 6, c + 6, 1); }
    else { search(hint - 45, hint + 45, 1); if (Math.sqrt(bd) > 60) { bd = 1e30; search(0, N - 1, 4); const c = best; bd = 1e30; search(c - 6, c + 6, 1); } }
    // 선분 투영
    const i0 = best, i1 = (i0 + 1) % N, im = (i0 - 1 + N) % N;
    const proj = (a, b) => {
      const sx = x[b] - x[a], sz = z[b] - z[a], l2 = sx * sx + sz * sz;
      let t = ((px - x[a]) * sx + (pz - z[a]) * sz) / l2; return Math.max(0, Math.min(1, t));
    };
    const tA = proj(i0, i1), tB = proj(im, i0);
    const dA = Math.hypot(px - (x[i0] + (x[i1] - x[i0]) * tA), pz - (z[i0] + (z[i1] - z[i0]) * tA));
    const dB = Math.hypot(px - (x[im] + (x[i0] - x[im]) * tB), pz - (z[im] + (z[i0] - z[im]) * tB));
    let a, b, t;
    if (dA <= dB) { a = i0; b = i1; t = tA; } else { a = im; b = i0; t = tB; }
    const cx = x[a] + (x[b] - x[a]) * t, cz = z[a] + (z[b] - z[a]) * t;
    const tx = this.tx[a] + (this.tx[b] - this.tx[a]) * t, tz = this.tz[a] + (this.tz[b] - this.tz[a]) * t;
    const tl = Math.hypot(tx, tz), ux = tx / tl, uz = tz / tl;
    out.i = a; out.t = t;
    out.s = (a + t) * ds;
    out.d = (px - cx) * uz + (pz - cz) * -ux;     // 왼쪽 법선 (tz,-tx)
    out.y = this.y[a] + (this.y[b] - this.y[a]) * t;
    out.tx = ux; out.tz = uz; out.hd = Math.atan2(ux, uz);
    out.kap = this.kap[a];
    return out;
  }

  // s(연속, m) → 세계 좌표 (중심선 + 횡 d)
  pointAt(s, d = 0, out = {}) {
    const { N, ds, L } = this; s = ((s % L) + L) % L;
    const f = s / ds, a = Math.floor(f) % N, b = (a + 1) % N, t = f - Math.floor(f);
    const lerp = (arr) => arr[a] + (arr[b] - arr[a]) * t;
    const tx = lerp(this.tx), tz = lerp(this.tz), tl = Math.hypot(tx, tz) || 1;
    const ux = tx / tl, uz = tz / tl;
    out.x = lerp(this.x) + uz * d; out.z = lerp(this.z) - ux * d; out.y = lerp(this.y);
    out.tx = ux; out.tz = uz; out.hd = Math.atan2(ux, uz); out.i = a;
    out.slope = lerp(this.slope);
    return out;
  }

  sampleLine(arr, s) {                           // 샘플 배열을 s에서 선형보간
    const { N, ds, L } = this; s = ((s % L) + L) % L; const f = s / ds, a = Math.floor(f) % N, b = (a + 1) % N, t = f - Math.floor(f);
    return arr[a] + (arr[b] - arr[a]) * t;
  }

  surfaceAt(i, d) {                              // 0 아스팔트 1 연석 2 잔디 3 자갈 4 피트
    const w = this.w, ad = Math.abs(d), left = d > 0;
    const s = i * this.ds;
    if (!left && this.inPitZone(s, 0)) {
      const po = this.pitOffsetAt(s);
      if (po !== 0 && Math.abs(d - po) < this.pit.width / 2) return 4;
    }
    if (ad <= w) return 0;
    const kerb = left ? this.kerbL[i] : this.kerbR[i];
    if (kerb && ad <= w + this.kerbW) return 1;
    const grv = left ? this.grvL[i] : this.grvR[i];
    if (grv && ad > w + 7 && ad < w + 20) return 3;
    if (this.def.paved && ad < w + this.def.paved) return 0;
    return 2;
  }

  // 그리드 슬롯: k=0 이 폴. 반환 {s,d}
  gridSlot(k) {
    const side = -this.gridSide;                 // 인코스 쪽이 폴 (코너 방향의 반대가 아니라 같은 쪽)
    const inner = this.gridSide;                 // 왼쪽 코너면 +1(왼쪽)
    const sgn = (k % 2 === 0) ? inner : -inner;
    return { s: -(10 + k * 8.2 + (k % 2 ? 4 : 0)), d: sgn * 3.0 };
  }
}
