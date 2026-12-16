// 서킷 3D: 지형, 노면, 연석, 자갈, 벽, 피트레인, 게이트리. 소품(관중석/나무/건물)은 props.js
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, fbm, smooth, clamp, lerp } from './util.js';
import { TEAMS } from './teams.js';

export const BRANDS = ['HARU CALC', 'NOVA CORE', 'ORBITAL', 'DAWN', 'VERDE', 'BLOSSOM', 'GRIDLINE', 'WOLF', 'VOLT', 'COMET', 'FUJIMA', 'AEROX'];
const BRAND_COL = ['#d8141c', '#00b8a9', '#ffcc00', '#ff8200', '#b6ff3c', '#ff7ab8', '#d6ad4f', '#1d6bff', '#a6ff00', '#9a55ff', '#ffffff', '#35d0ff'];

export function canvasTex(w, h, draw, { repeat = null, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

// 센터라인 샘플 공간 해시: 가장 가까운 샘플까지 거리/인덱스
export class TrackHash {
  constructor(track, cell = 48) {
    this.t = track; this.cell = cell; this.map = new Map();
    for (let i = 0; i < track.N; i++) { const k = this.key(track.x[i], track.z[i]); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(i); }
  }
  key(x, z) { return Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell); }
  nearest(x, z, rad = 2) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell); let bd = 1e18, bi = -1; const t = this.t;
    for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) {
      const arr = this.map.get((cx + a) * 100003 + (cz + b)); if (!arr) continue;
      for (const i of arr) { const dx = x - t.x[i], dz = z - t.z[i], d = dx * dx + dz * dz; if (d < bd) { bd = d; bi = i; } }
    }
    return bi < 0 ? null : { i: bi, dist: Math.sqrt(bd) };
  }
}

// 리본 메시: runs=[[a,b]...] (포함), lat(i)->오프셋배열(오름차순), h(i,d,k)->y오프셋, vs=텍스처 반복 길이(m)
function ribbon(track, runs, { lat, h, vs = 10, col, flip = false, swap = false, rev = false }) {
  const { N, ds } = track, pos = [], uv = [], cols = col ? [] : null, idx = []; let base = 0;
  for (const [a, b] of runs) {
    let nv = 0;
    for (let i = a; i <= b; i++) {
      const ii = ((i % N) + N) % N, offs = lat(ii), n = offs.length; nv = n;
      for (let k = 0; k < n; k++) {
        const d = offs[k];
        pos.push(track.x[ii] + track.nx[ii] * d, track.y[ii] + (h ? h(ii, d, k) : 0), track.z[ii] + track.nz[ii] * d);
        const v = (i - a) * ds / vs, u = n > 1 ? k / (n - 1) : 0; if (swap) uv.push(rev ? -v : v, u); else uv.push(u, v);
        if (cols) { const c = col(ii, d, k); cols.push(c[0], c[1], c[2]); }
      }
    }
    for (let r = 0; r < b - a; r++) for (let k = 0; k < nv - 1; k++) {
      const p = base + r * nv + k, q = p + nv;
      if (flip) idx.push(p, p + 1, q, p + 1, q + 1, q); else idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
    base += (b - a + 1) * nv;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (cols) g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

// 불리언 플래그 배열 → 연속 구간들 (순환 고려)
function runsOf(N, fn, minLen = 2) {
  const out = []; let start = -1;
  for (let i = 0; i < N; i++) {
    if (fn(i)) { if (start < 0) start = i; } else if (start >= 0) { if (i - 1 - start >= minLen) out.push([start, i - 1]); start = -1; }
  }
  if (start >= 0) out.push([start, N - 1]);
  return out;
}

export function buildWorld(track, q, env) {
  const def = track.def, E = def.env, N = track.N, w = track.w, group = new THREE.Group(); group.name = 'world';
  const R = rng(def.id.length * 7919 + 13), hash = new TrackHash(track, 64);
  const mats = {}, disposables = [];
  const night = E.night;

  // ---------- 텍스처 ----------
  const asphalt = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#37383c'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) { const l = 30 + Math.random() * 60; g.fillStyle = `rgba(${l},${l},${l + 3},${0.28 + Math.random() * 0.3})`; g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6); }
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(10,10,12,${0.1 + Math.random() * 0.15})`; g.lineWidth = 1; g.beginPath(); let x = Math.random() * W, y = Math.random() * H; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 70; y += (Math.random() - 0.5) * 70; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.05})`; g.beginPath(); g.ellipse(Math.random() * W, Math.random() * H, 30 + Math.random() * 80, 20 + Math.random() * 50, Math.random() * 3, 0, 7); g.fill(); }
    // 가장자리 흰 선 (u=0/1)
    g.fillStyle = 'rgba(235,235,235,.92)'; g.fillRect(6, 0, 7, H); g.fillRect(W - 13, 0, 7, H);
  }, { repeat: true });
  const asphaltPlain = canvasTex(512, 512, (g, W, H) => {
    g.drawImage(asphalt.image, 0, 0); g.fillStyle = '#37383c'; g.fillRect(0, 0, 16, H); g.fillRect(W - 16, 0, 16, H);
  }, { repeat: true });
  const kerbTex = canvasTex(64, 128, (g, W, H) => { for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#f2f2f2' : '#d01218'; g.fillRect(0, i * 32, W, 32); } for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .12})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } }, { repeat: true });
  const gravelTex = canvasTex(256, 256, (g, W, H) => { g.fillStyle = '#b79f78'; g.fillRect(0, 0, W, H); for (let i = 0; i < 9000; i++) { const l = 120 + Math.random() * 100; g.fillStyle = `rgb(${l},${l * 0.86},${l * 0.64})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } }, { repeat: true });
  const grassTex = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 38000; i++) { const l = 90 + Math.random() * 110; g.fillStyle = `rgba(${l},${l},${l},.5)`; g.fillRect(Math.random() * W, Math.random() * H, 1, 2 + Math.random() * 3); }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * .06})`; g.beginPath(); g.arc(Math.random() * W, Math.random() * H, 10 + Math.random() * 30, 0, 7); g.fill(); }
  }, { repeat: true });
  const wallTex = canvasTex(1024, 128, (g, W, H) => {
    g.fillStyle = '#d9dade'; g.fillRect(0, 0, W, H);
    const pw = W / 4;
    for (let i = 0; i < 4; i++) {
      const bi = (i * 3 + Math.floor(R() * 12)) % 12; g.fillStyle = '#101218'; g.fillRect(i * pw + 6, 14, pw - 12, H - 40);
      g.fillStyle = BRAND_COL[bi]; g.fillRect(i * pw + 6, 14, 10, H - 40);
      g.fillStyle = '#fff'; g.font = '900 italic 50px "Titillium Web",Arial'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(BRANDS[bi], i * pw + pw / 2 + 6, H / 2 - 6);
    }
    g.fillStyle = '#c9ccd2'; g.fillRect(0, H - 22, W, 22); g.fillStyle = '#b02027'; g.fillRect(0, H - 8, W, 8);
  }, { repeat: true });
  const startTex = canvasTex(512, 512, (g, W, H) => {   // 스타트 라인 체커 (가로=트랙 폭 방향)
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); const cs = W / 40;
    for (let y = 0; y < 2; y++) for (let x = 0; x < 40; x++) { g.fillStyle = (x + y) % 2 ? '#fff' : '#111'; g.fillRect(x * cs, y * H / 2, cs, H / 2); }
  });
  [asphalt, asphaltPlain, kerbTex, gravelTex, grassTex, wallTex, startTex].forEach(t => disposables.push(t));

  // ---------- 재질 ----------
  const road = new THREE.MeshStandardMaterial({ map: asphalt, bumpMap: asphalt, bumpScale: 0.7, roughness: 0.93, metalness: 0, vertexColors: true });
  const pitMat = new THREE.MeshStandardMaterial({ map: asphalt, bumpMap: asphalt, bumpScale: 0.6, roughness: 0.9, color: 0xb8bcc4 });
  const paved = new THREE.MeshStandardMaterial({ map: asphaltPlain, roughness: 0.95, color: 0x8d9097 });
  const kerb = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6 });
  const gravel = new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1 });
  const wall = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.7, side: THREE.DoubleSide });
  const wallTop = new THREE.MeshStandardMaterial({ color: 0xcfd1d6, roughness: 0.8 });
  const gcol = (i) => new THREE.Color(E.grass[i]);
  const terrainMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, vertexColors: true });
  Object.assign(mats, { road, pitMat, paved, kerb, gravel, wall, terrainMat });
  const wetTargets = [road, pitMat, paved];

  // ---------- 지형 ----------
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (let i = 0; i < N; i++) { minX = Math.min(minX, track.x[i]); maxX = Math.max(maxX, track.x[i]); minZ = Math.min(minZ, track.z[i]); maxZ = Math.max(maxZ, track.z[i]); }
  const MARGIN = E.kind === 'city' ? 900 : 1100, step = q.terrainStep;
  const gx0 = Math.floor((minX - MARGIN) / step) * step, gz0 = Math.floor((minZ - MARGIN) / step) * step;
  const nx = Math.ceil((maxX + MARGIN - gx0) / step) + 1, nz = Math.ceil((maxZ + MARGIN - gz0) / step) + 1;
  const H = new Float32Array(nx * nz), pos = new Float32Array(nx * nz * 3), uvs = new Float32Array(nx * nz * 2), colr = new Float32Array(nx * nz * 3);
  const seaLevel = E.kind === 'coast' ? 0 : -999;
  const baseH = (x, z, D) => {
    if (E.kind === 'city') return 0;
    const hill = (fbm(x / 520, z / 520, 4, 3) - 0.38) * 48 + (fbm(x / 140, z / 140, 3, 9) - 0.5) * 6;
    if (E.kind === 'coast') return hill * 0.4 + 6 - 22 * smooth(150, 380, D) + (fbm(x / 60, z / 60, 2, 5) - 0.5) * 1.2;
    return hill * smooth(40, 130, D) + 1.5 * (fbm(x / 70, z / 70, 2, 7) - 0.5);
  };
  const c1 = gcol(0), c2 = gcol(1), tmp = new THREE.Color();
  const sand = new THREE.Color(0xd8c28f), rock = new THREE.Color(0x6e665a);
  const coarse = { N: Math.ceil(N / 8), x: [], z: [] }; for (let i = 0; i < N; i += 8) { coarse.x.push(track.x[i]); coarse.z.push(track.z[i]); }
  const hashFar = new TrackHash(coarse, 256);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = gx0 + i * step, z = gz0 + j * step, k = j * nx + i;
    const nr = hash.nearest(x, z, 2); let D, yt = 0, sIdx = 0;
    if (nr) { D = nr.dist; yt = track.y[nr.i]; sIdx = nr.i; } else { const f = hashFar.nearest(x, z, 3); D = f ? f.dist : 999; }
    const dEdge = D - w, wgt = smooth(30, 100, dEdge), base = baseH(x, z, D);
    const hgt = nr ? lerp(yt - 0.13, base, wgt) : base;
    H[k] = hgt; pos[k * 3] = x; pos[k * 3 + 1] = hgt; pos[k * 3 + 2] = z; uvs[k * 2] = x / 16; uvs[k * 2 + 1] = z / 16;
    const n1 = fbm(x / 90, z / 90, 3, 21), n2 = fbm(x / 18, z / 18, 2, 33);
    tmp.copy(c1).lerp(c2, clamp(n1 * 1.4 - 0.2, 0, 1)); tmp.multiplyScalar(0.82 + n2 * 0.4);
    if (nr && dEdge < 40) { const band = Math.floor(sIdx * track.ds / 14) % 2; tmp.multiplyScalar(band ? 0.9 : 1.04); }
    if (E.kind === 'coast') { const sandMix = 1 - smooth(0.4, 2.6, hgt); tmp.lerp(sand, sandMix * 0.95); tmp.lerp(rock, smooth(14, 30, base) * 0.5); }
    else if (E.kind === 'park') tmp.lerp(rock, smooth(22, 44, base) * 0.45);
    colr[k * 3] = tmp.r; colr[k * 3 + 1] = tmp.g; colr[k * 3 + 2] = tmp.b;
  }
  const tidx = []; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; tidx.push(a, c, b, b, c, d); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); tg.setAttribute('color', new THREE.BufferAttribute(colr, 3)); tg.setIndex(tidx); tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, terrainMat); terrain.receiveShadow = true; terrain.name = 'terrain'; group.add(terrain);
  const heightAt = (x, z) => {
    const fx = (x - gx0) / step, fz = (z - gz0) / step, i = clamp(Math.floor(fx), 0, nx - 2), j = clamp(Math.floor(fz), 0, nz - 2), tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], d = H[(j + 1) * nx + i + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  };

  // ---------- 노면 ----------
  const allRun = [[0, N]];
  const lineD = track.lineD, SUB = 8;
  const roadGeo = ribbon(track, allRun, {
    lat: () => Array.from({ length: SUB + 1 }, (_, k) => -w + (2 * w * k) / SUB), vs: 16,
    h: () => 0.0,
    col: (i, d) => {
      const dd = d - lineD[i], rub = Math.exp(-dd * dd / (2 * 1.7 * 1.7)), edge = smooth(w - 3.5, w, Math.abs(d));
      const k = Math.abs(track.kap[i]); const v = 1 - 0.17 * rub - 0.05 * Math.exp(-((d - lineD[i] * -0.6) ** 2) / 8) * 0;
      const marbles = 1 + 0.06 * edge;
      return [v * marbles, v * marbles, v * marbles];
    },
  });
  const roadMesh = new THREE.Mesh(roadGeo, road); roadMesh.receiveShadow = true; group.add(roadMesh);

  // 연석
  const kerbRuns = (flag) => runsOf(N, (i) => flag[i], 4);
  const kw = track.kerbW;
  for (const side of [1, -1]) {
    const flag = side > 0 ? track.kerbL : track.kerbR, runs = kerbRuns(flag);
    if (!runs.length) continue;
    const g = ribbon(track, runs, { lat: () => side > 0 ? [w - 0.05, w + kw] : [-(w + kw), -(w - 0.05)], h: (i, d, k) => (side > 0 ? (k === 0 ? 0.01 : 0.035) : (k === 0 ? 0.035 : 0.01)), vs: 3.6, flip: false });
    const m = new THREE.Mesh(g, kerb); m.receiveShadow = true; group.add(m);
  }
  // 포장 런오프 (시가지)
  if (def.paved) for (const side of [1, -1]) {
    const runs = runsOf(N, (i) => !(side < 0 && track.inPitZone(i * track.ds, 0)), 4);
    const pv = def.paved;
    const g = ribbon(track, runs, { lat: () => side > 0 ? [w + 0.1, w + pv] : [-(w + pv), -(w + 0.1)], h: () => -0.01, vs: 12 });
    const m = new THREE.Mesh(g, paved); m.receiveShadow = true; group.add(m);
  }
  // 자갈 트랩
  for (const side of [1, -1]) {
    const flag = side > 0 ? track.grvL : track.grvR, runs = runsOf(N, (i) => flag[i], 6);
    if (!runs.length || def.paved) continue;
    const g = ribbon(track, runs, { lat: () => side > 0 ? [w + 7, w + 20] : [-(w + 20), -(w + 7)], h: (i, d, k) => -0.06, vs: 12 });
    const m = new THREE.Mesh(g, gravel); m.receiveShadow = true; group.add(m);
  }
  // 피트 레인
  const P = track.pit;
  const pitRuns = [[Math.floor((P.inS - 10) / track.ds), N - 1], [0, Math.ceil((P.outS + 10) / track.ds)]];
  const pitGeo = ribbon(track, pitRuns, {
    lat: (i) => {
      const s = i * track.ds, c = track.pitOffsetAt(s), outer = Math.min(-w - 0.2, c - P.width / 2 * Math.min(1, Math.abs(c) / Math.abs(P.offset) * 1.6));
      return [outer, outer * 0.5 + (-w - 0.05) * 0.5, -w - 0.05];
    }, h: () => 0.012, vs: 14,
  });
  const pitMesh = new THREE.Mesh(pitGeo, pitMat); pitMesh.receiveShadow = true; group.add(pitMesh);

  // 벽
  for (const side of [1, -1]) {
    const runs = runsOf(N, (i) => isFinite(track.wallDist(i, side)), 4);
    const height = def.wall.near ? 1.25 : 1.05;
    const g = ribbon(track, runs, { lat: (i) => { const d = side * track.wallDist(i, side); return [d, d]; }, h: (i, d, k) => (k ? height : -0.1), vs: 24, flip: side < 0, swap: true, rev: side < 0 });
    const m = new THREE.Mesh(g, wall); m.castShadow = true; m.receiveShadow = true; group.add(m);
    const tg2 = ribbon(track, runs, { lat: (i) => { const d = side * track.wallDist(i, side); return [d - 0.25, d + 0.25]; }, h: () => height, vs: 24, flip: false });
    const m2 = new THREE.Mesh(tg2, wallTop); m2.receiveShadow = true; group.add(m2);
  }
  // 피트 월 위 구조물 + 가드레일 느낌(레인 바깥 벽)은 props에서

  // 스타트/피니시 라인 + 그리드 박스
  const sl = new THREE.Mesh(ribbon(track, [[0, 1]], { lat: () => [-w, w], h: () => 0.02, vs: 1.4 }), new THREE.MeshStandardMaterial({ map: startTex, roughness: 0.7 })); sl.receiveShadow = true; group.add(sl);
  const gridA = Math.floor((N * track.ds - 190) / track.ds), sA = gridA * track.ds - track.L, span = (N - 1 - gridA) * track.ds;
  const gridTex = canvasTex(256, 2048, (g, W, H) => {
    g.clearRect(0, 0, W, H); g.strokeStyle = 'rgba(245,245,245,.95)'; g.lineWidth = 5;
    for (let k = 0; k < 22; k++) {
      const slot = track.gridSlot(k), cx = (slot.d + w) / (2 * w) * W, yF = (slot.s + 2.7 - sA) / span * H, bw = 3.0 / (2 * w) * W, bh = 5.6 / span * H;
      g.strokeRect(cx - bw / 2, yF - bh, bw, bh);
      g.beginPath(); g.moveTo(cx - bw / 2, yF - bh * 0.18); g.lineTo(cx + bw / 2, yF - bh * 0.18); g.stroke();
    }
  });
  gridTex.flipY = false; disposables.push(gridTex);
  const gm = new THREE.Mesh(ribbon(track, [[gridA, N - 1]], { lat: () => [-w, w], h: () => 0.014, vs: span }), new THREE.MeshBasicMaterial({ map: gridTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, color: 0xdddddd }));
  gm.renderOrder = 1; group.add(gm);
  // 피트 박스 표식(팀 색)
  const boxDecals = [];
  TEAMS.forEach((tm, k) => {
    const s = P.boxS[k], p = track.pointAt(s, P.offset + P.width * 0.1);
    const t = canvasTex(128, 256, (g, W, H) => { g.strokeStyle = tm.c1; g.lineWidth = 12; g.strokeRect(10, 10, W - 20, H - 20); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(14, 14, W - 28, 8); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI / 2; m.position.set(p.x, p.y + 0.03, p.z); m.renderOrder = 1; group.add(m); disposables.push(t);
  });

  // ---------- 스타트 게이트리 + 신호등 ----------
  const gantry = new THREE.Group(); const gp = track.pointAt(0, 0); gantry.position.set(gp.x, gp.y, gp.z); gantry.rotation.y = gp.hd; group.add(gantry);
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2c33, roughness: 0.5, metalness: 0.7 });
  const gw = w + 6;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(gw * 2 + 2, 1.5, 1.6), steel); beam.position.y = 9.2; beam.castShadow = true; gantry.add(beam);
  for (const sx of [-1, 1]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9.2, 1.2), steel); pl.position.set(sx * (gw + 0.2), 4.6, 0); pl.castShadow = true; gantry.add(pl); }
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(gw * 2 - 2, 1.2), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 96, (g, W, H) => { g.fillStyle = '#0d0f14'; g.fillRect(0, 0, W, H); g.fillStyle = '#e10600'; g.fillRect(0, 0, 14, H); g.fillStyle = '#fff'; g.font = '900 italic 66px "Titillium Web",Arial'; g.textBaseline = 'middle'; g.fillText('HARU GRAND PRIX  ·  ' + def.ko.toUpperCase(), 30, H / 2 + 2); }), side: THREE.DoubleSide }));
  banner.position.set(0, 9.2, 0.82); gantry.add(banner); const banner2 = banner.clone(); banner2.rotation.y = Math.PI; banner2.position.z = -0.82; gantry.add(banner2);
  // 신호등 5열
  const lightMatOff = new THREE.MeshBasicMaterial({ color: 0x2a0000 }), lightMatOn = new THREE.MeshBasicMaterial({ color: 0xff1a10 });
  const lights = [];
  const housing = new THREE.Mesh(new THREE.BoxGeometry(9, 1.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.4 })); housing.position.set(0, 7.9, 0.3); gantry.add(housing);
  for (let k = 0; k < 5; k++) {
    const x = (k - 2) * 1.6, pair = [];
    for (const yy of [0.32, -0.32]) { const lm = new THREE.Mesh(new THREE.CircleGeometry(0.27, 20), lightMatOff.clone()); lm.position.set(x, 7.9 + yy, 0.57); gantry.add(lm); pair.push(lm); }
    lights.push(pair);
  }
  const setLights = (n) => { lights.forEach((p, k) => p.forEach(m => m.material.color.setHex(k < n ? 0xff2a14 : 0x2a0000)));
    gantryGlow.intensity = n > 0 ? 6 + n * 2 : 0; };
  const gantryGlow = new THREE.PointLight(0xff2010, 0, 40, 2); gantryGlow.position.set(0, 7.2, 3); gantry.add(gantryGlow);

  const world = {
    group, track, hash, heightAt, mats, terrain, setLights, wetTargets, disposables, E, R, lights, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2,
    setWet(wv) {
      road.roughness = lerp(0.93, 0.2, wv); pitMat.roughness = lerp(0.9, 0.22, wv); paved.roughness = lerp(0.95, 0.25, wv);
      road.color.setScalar(lerp(1, 0.58, wv)); pitMat.color.setScalar(lerp(0.72, 0.42, wv)); paved.color.setScalar(lerp(0.55, 0.33, wv));
      terrainMat.color.setScalar(lerp(1, 0.72, wv)); gravel.color.setScalar(lerp(1, 0.7, wv)); road.envMapIntensity = lerp(1, 1.8, wv);
    },
    update() {},
  };
  return world;
}
