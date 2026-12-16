// 절차적 F1 머신. 차량 로컬 좌표: +z 전방, +x 왼쪽, y 위, 원점은 무게중심 바로 아래 지면.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAR = { lf: 1.9, lr: 1.7, track: 1.62, rF: 0.335, rR: 0.36, wF: 0.305, wR: 0.405 };
const ZMIN = -2.5, ZMAX = 2.99;

const sgnPow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
function cr(p0, p1, p2, p3, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); }

// 단면(초타원)을 z 방향으로 이어 붙인 로프트. stations: [z,cx,hw,yTop,yBot,n]
function loft(st, slices = 70, seg = 36) {
  const n = st.length, P = (i) => st[Math.max(0, Math.min(n - 1, i))];
  const pos = [], uv = [], idx = [];
  for (let s = 0; s <= slices; s++) {
    const f = (s / slices) * (n - 1), i = Math.min(n - 2, Math.floor(f)), t = f - i;
    const q = []; for (let k = 0; k < 6; k++) q.push(cr(P(i - 1)[k], P(i)[k], P(i + 1)[k], P(i + 2)[k], t));
    const [z, cx, hw, yt, yb, np] = q, ym = (yt + yb) / 2, hh = Math.max(0.004, (yt - yb) / 2), e = 2 / Math.max(1.6, np);
    for (let k = 0; k <= seg; k++) {
      const ph = (k / seg) * Math.PI * 2;
      pos.push(cx + hw * sgnPow(Math.sin(ph), e), ym - hh * sgnPow(Math.cos(ph), e), z);
      uv.push((z - ZMIN) / (ZMAX - ZMIN), k / seg);
    }
  }
  const row = seg + 1;
  for (let s = 0; s < slices; s++) for (let k = 0; k < seg; k++) {
    const a = s * row + k, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// 얇은 날개 요소. yL(x), yT(x): 앞/뒤 가장자리 높이. 두께 th
function wing(x0, x1, zL, zT, yL, yT, { seg = 14, th = 0.014, camber = 0.02 } = {}) {
  const pos = [], idx = [], ns = 6;
  for (let i = 0; i <= seg; i++) {
    const x = x0 + (x1 - x0) * i / seg, a = yL(x), b = yT(x);
    for (const sd of [1, 0]) for (let k = 0; k <= ns; k++) {
      const t = k / ns, z = zL + (zT - zL) * t, y = a + (b - a) * t + Math.sin(Math.PI * t) * camber * (sd ? 1 : 0.4) + (sd ? th : 0);
      pos.push(x, y, z);
    }
  }
  const row = (ns + 1) * 2;
  for (let i = 0; i < seg; i++) for (const sd of [0, 1]) for (let k = 0; k < ns; k++) {
    const o = sd * (ns + 1), a = i * row + o + k, b = a + 1, c = a + row, d = c + 1;
    if (sd) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// 측면(z,y) 윤곽을 x 방향으로 압출 (엔드플레이트)
function plate(pts, x, th = 0.016) {
  const sh = new THREE.Shape(); pts.forEach(([z, y], i) => i ? sh.lineTo(-z, y) : sh.moveTo(-z, y));
  const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  g.rotateY(Math.PI / 2); g.translate(x - th / 2, 0, 0);
  return g;
}

const _up = new THREE.Vector3(0, 1, 0);
function rod(a, b, r = 0.011, seg = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, B.clone().sub(A).normalize());
  g.applyQuaternion(q); const m = A.clone().add(B).multiplyScalar(0.5); g.translate(m.x, m.y, m.z);
  return g;
}
function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d); if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z); return g;
}
const strip = (g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };   // 병합 호환: uv 제거, 비인덱스

let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const S = {};
  // --- 차체 (livery UV 사용) ---
  const body = [
    loft([[-2.50, 0, .05, .40, .34, 2.2], [-2.35, 0, .10, .42, .30, 2.4], [-1.9, 0, .15, .56, .17, 2.4], [-1.3, 0, .22, .74, .10, 2.5], [-0.7, 0, .27, .80, .08, 2.5],
      [-0.2, 0, .30, .76, .07, 2.6], [0.2, 0, .32, .70, .06, 2.7], [0.7, 0, .31, .66, .06, 2.7], [1.2, 0, .26, .58, .07, 2.7], [1.8, 0, .19, .46, .10, 2.7],
      [2.4, 0, .12, .36, .15, 2.6], [2.85, 0, .07, .31, .20, 2.4], [2.99, 0, .012, .28, .25, 2]], 84),
    loft([[-1.85, .20, .07, .34, .14, 2.4], [-1.35, .30, .13, .42, .10, 2.4], [-0.7, .48, .21, .50, .09, 2.5], [-0.1, .56, .26, .52, .08, 2.6], [0.45, .53, .24, .50, .08, 2.6], [0.85, .46, .18, .45, .10, 2.5], [1.02, .43, .09, .40, .15, 2.3]], 50, 28),
    loft([[-1.85, -.20, .07, .34, .14, 2.4], [-1.35, -.30, .13, .42, .10, 2.4], [-0.7, -.48, .21, .50, .09, 2.5], [-0.1, -.56, .26, .52, .08, 2.6], [0.45, -.53, .24, .50, .08, 2.6], [0.85, -.46, .18, .45, .10, 2.5], [1.02, -.43, .09, .40, .15, 2.3]], 50, 28),
    loft([[-1.3, 0, .09, .86, .66, 2.4], [-1.0, 0, .17, 1.0, .62, 2.4], [-0.55, 0, .20, 1.07, .62, 2.5], [-0.3, 0, .17, 1.02, .66, 2.5], [-0.22, 0, .08, .92, .76, 2.2]], 40, 28),
  ];
  S.body = mergeGeometries(body);
  // --- 카본 ---
  const c = [];
  // 바닥/스플리터
  const fl = new THREE.Shape(); [[0.42, 2.05], [0.62, 1.55], [0.80, 1.0], [0.84, 0.2], [0.80, -0.9], [0.62, -1.6], [0.42, -2.0], [-0.42, -2.0], [-0.62, -1.6], [-0.80, -0.9], [-0.84, 0.2], [-0.80, 1.0], [-0.62, 1.55], [-0.42, 2.05]].forEach(([x, z], i) => i ? fl.lineTo(x, z) : fl.moveTo(x, z));
  const fg = new THREE.ExtrudeGeometry(fl, { depth: 0.03, bevelEnabled: false }); fg.rotateX(Math.PI / 2); fg.translate(0, 0.075, 0); c.push(fg);
  c.push(box(0.78, 0.014, 0.3, 0, 0.045, 2.18));                                   // 스플리터
  c.push(box(0.9, 0.02, 0.75, 0, 0.17, -2.05, -0.28));                             // 디퓨저 상판
  for (const x of [-0.33, -0.12, 0.12, 0.33]) c.push(box(0.012, 0.2, 0.75, x, 0.11, -2.05, -0.28));
  // 사이드포드 하단 / 벤트
  // 서스펜션 암 (고정 끝 → 휠 안쪽)
  const arms = (sx, zc, hubY, hubX) => {
    c.push(rod([sx * 0.22, 0.30, zc + 0.30], [sx * hubX, hubY + 0.07, zc]), rod([sx * 0.2, 0.28, zc - 0.28], [sx * hubX, hubY + 0.07, zc]));
    c.push(rod([sx * 0.2, 0.11, zc + 0.34], [sx * hubX, hubY - 0.07, zc]), rod([sx * 0.2, 0.10, zc - 0.32], [sx * hubX, hubY - 0.07, zc]));
    c.push(rod([sx * 0.16, 0.48, zc + 0.02], [sx * hubX, hubY - 0.03, zc], 0.014));          // 푸시로드
  };
  for (const sx of [-1, 1]) { arms(sx, CAR.lf, CAR.rF, 0.66); arms(sx, -CAR.lr, CAR.rR, 0.62); }
  // 헤일로
  const halo = new THREE.CatmullRomCurve3([[0, .71, .62], [0, .96, .44], [.12, 1.0, .27], [.26, .95, .06], [.31, .80, -.14]].map(p => new THREE.Vector3(...p)));
  const halo2 = new THREE.CatmullRomCurve3([[0, .96, .44], [-.12, 1.0, .27], [-.26, .95, .06], [-.31, .80, -.14]].map(p => new THREE.Vector3(...p)));
  c.push(new THREE.TubeGeometry(halo, 24, 0.017, 7), new THREE.TubeGeometry(halo2, 18, 0.017, 7));
  // 프론트윙
  const fwy = (x) => 0.065 + 0.04 * Math.pow(Math.max(0, 1 - Math.abs(x) / 0.93), 1.4);
  c.push(wing(-0.93, 0.93, 3.08, 2.80, fwy, (x) => fwy(x) + 0.018, { camber: 0.025 }));
  c.push(wing(-0.9, 0.9, 2.93, 2.70, (x) => fwy(x) + 0.05, (x) => fwy(x) + 0.095, { camber: 0.02 }));
  c.push(wing(-0.86, 0.86, 2.83, 2.62, (x) => fwy(x) + 0.105, (x) => fwy(x) + 0.17 + 0.03 * Math.abs(x), { camber: 0.02 }));
  c.push(wing(-0.8, 0.8, 2.74, 2.55, (x) => fwy(x) + 0.17, (x) => fwy(x) + 0.26 + 0.05 * Math.abs(x), { camber: 0.015 }));
  c.push(box(0.05, 0.14, 0.22, 0.09, 0.15, 2.85, 0.5), box(0.05, 0.14, 0.22, -0.09, 0.15, 2.85, 0.5));
  // 리어윙 (고정 하부 + 빔윙) / 기둥
  const rwy = 0.80;
  c.push(wing(-0.47, 0.47, -2.12, -2.46, () => rwy, () => rwy + 0.07, { camber: 0.03 }));
  c.push(wing(-0.42, 0.42, -2.06, -2.30, () => 0.37, () => 0.41, { camber: 0.02 }));
  c.push(box(0.06, 0.40, 0.2, 0, 0.58, -2.26), box(0.03, 0.4, 0.14, 0.19, 0.62, -2.24, 0, 0, 0.1), box(0.03, 0.4, 0.14, -0.19, 0.62, -2.24, 0, 0, -0.1));
  c.push(rod([0, 0.45, -2.1], [0, 0.4, -2.45], 0.04));
  // 거울 / 헬멧 받침 / 배기
  for (const sx of [-1, 1]) { c.push(rod([sx * 0.30, 0.68, 0.55], [sx * 0.46, 0.80, 0.52], 0.008)); }
  c.push(rod([0.04, 0.52, -2.2], [0.04, 0.52, -2.55], 0.04), rod([-0.04, 0.52, -2.2], [-0.04, 0.52, -2.55], 0.04));
  S.carbon = mergeGeometries(c.map(strip));
  // --- 강조색 ---
  const a = [];
  for (const sx of [-1, 1]) {
    a.push(plate([[3.12, 0.04], [2.5, 0.04], [2.5, 0.2], [2.75, 0.3], [3.12, 0.17]], sx * 0.94));
    a.push(plate([[-2.05, 0.30], [-2.6, 0.30], [-2.62, 1.03], [-2.22, 1.0], [-2.05, 0.7]], sx * 0.475));
    a.push(box(0.12, 0.07, 0.04, sx * 0.47, 0.8, 0.52));                    // 거울
  }
  a.push(box(0.014, 0.16, 1.1, 0, 0.93, -1.3, 0.06));                         // 샤크핀
  S.accent = mergeGeometries(a.map(strip));
  // DRS 플랩 (피벗 = 앞전)
  S.drs = wing(-0.47, 0.47, 0, -0.3, () => 0, () => 0.07, { camber: 0.03 });
  S.drsPlates = null;
  // 인테이크 / 조종석 어둠
  S.intake = new THREE.CircleGeometry(0.1, 20); S.intake.scale(1, 0.75, 1);
  // 헬멧
  S.helmet = new THREE.SphereGeometry(0.135, 24, 18);
  S.visor = new THREE.SphereGeometry(0.1385, 24, 12, -0.9, 1.8, 1.25, 0.55); S.visor.rotateY(0);
  // 바퀴 (라이스 프로파일 17점)
  const tire = (R, w) => {
    const rimR = R - 0.115, pts = [], hw = w / 2;
    const P = [[rimR, -hw + 0.012], [rimR + 0.03, -hw + 0.004], [R - 0.07, -hw], [R - 0.04, -hw + 0.004], [R - 0.022, -hw + 0.012], [R - 0.008, -hw + 0.03], [R, -hw + 0.06],
      [R, -hw * 0.3], [R, 0], [R, hw * 0.3],
      [R, hw - 0.06], [R - 0.008, hw - 0.03], [R - 0.022, hw - 0.012], [R - 0.04, hw - 0.004], [R - 0.07, hw], [rimR + 0.03, hw - 0.004], [rimR, hw - 0.012]];
    P.forEach(([r, y]) => pts.push(new THREE.Vector2(r, y)));
    const g = new THREE.LatheGeometry(pts, 40); g.rotateZ(-Math.PI / 2);
    return { g, rimR };
  };
  S.tireF = tire(CAR.rF, CAR.wF); S.tireR = tire(CAR.rR, CAR.wR);
  S.cover = (rimR, w) => { const g = new THREE.CylinderGeometry(rimR + 0.004, rimR + 0.004, w - 0.03, 28, 1); g.rotateZ(Math.PI / 2); return g; };
  S.hub = (r) => { const g = new THREE.CylinderGeometry(r, r, 0.012, 20); g.rotateZ(Math.PI / 2); return g; };
  SHARED = S; return S;
}

// ---------- 텍스처 ----------
const COMPOUND = { S: ['#ff2a2a', 'SOFT'], M: ['#ffd400', 'MEDIUM'], H: ['#f2f2f2', 'HARD'], I: ['#26c24a', 'INTER'], W: ['#2b86ff', 'WET'] };
export { COMPOUND };
const tireTexCache = {};
function tireTex(code) {
  if (tireTexCache[code]) return tireTexCache[code];
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#17171a'; g.fillRect(0, 0, 512, 128);
  // 트레드 노이즈
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; g.fillRect(Math.random() * 512, 30 + Math.random() * 68, 2 + Math.random() * 6, 1); }
  const col = COMPOUND[code][0];
  for (const y of [0.78, 0.22]) { // 측벽 링 (v=y)
    g.fillStyle = col; g.fillRect(0, y * 128 - 4, 512, 8);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 14px "Titillium Web",sans-serif';
    for (let i = 0; i < 4; i++) g.fillText(COMPOUND[code][1], 20 + i * 128, y * 128 + (y > 0.5 ? 20 : -9));
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false; tireTexCache[code] = t; return t;
}

export function makeLivery(team, num, w = 1024, h = 512) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const X = (u) => u * w, Y = (t) => t * h, P = team.c1, A = team.c2, D = team.c3 || '#101014';
  g.fillStyle = P; g.fillRect(0, 0, w, h);
  // 하부 카본
  g.fillStyle = '#121216'; g.fillRect(0, 0, w, Y(0.1)); g.fillRect(0, Y(0.9), w, h);
  // 측면 스웨시(보조색)
  const swoosh = (flip) => {
    g.save(); if (flip) { g.translate(0, h); g.scale(1, -1); }
    g.fillStyle = A; g.beginPath(); g.moveTo(X(0.0), Y(0.1)); g.lineTo(X(0.0), Y(0.2)); g.bezierCurveTo(X(0.3), Y(0.18), X(0.55), Y(0.3), X(0.8), Y(0.38)); g.lineTo(X(0.8), Y(0.30)); g.bezierCurveTo(X(0.55), Y(0.22), X(0.3), Y(0.12), X(0.2), Y(0.1)); g.closePath(); g.fill();
    g.fillStyle = D; g.beginPath(); g.moveTo(X(0.0), Y(0.2)); g.bezierCurveTo(X(0.3), Y(0.18), X(0.55), Y(0.3), X(0.8), Y(0.38)); g.lineTo(X(0.8), Y(0.405)); g.bezierCurveTo(X(0.55), Y(0.33), X(0.3), Y(0.215), X(0), Y(0.23)); g.closePath(); g.fill();
    g.restore();
  };
  swoosh(false); swoosh(true);
  // 상단 중앙 스트라이프
  g.fillStyle = A; g.fillRect(X(0.06), Y(0.475), X(0.8) - X(0.06), Y(0.05));
  g.fillStyle = D; g.fillRect(X(0.06), Y(0.465), X(0.8) - X(0.06), Y(0.01)); g.fillRect(X(0.06), Y(0.525), X(0.8) - X(0.06), Y(0.01));
  // 노즈 캡
  g.fillStyle = team.nose || '#ffffff'; g.fillRect(X(0.9), 0, w, h);
  // 콕핏
  g.fillStyle = '#08080a'; g.beginPath(); g.ellipse(X(0.545), Y(0.5), X(0.082), Y(0.065), 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.ellipse(X(0.52), Y(0.495), X(0.05), Y(0.02), 0, 0, 7); g.fill();
  // 번호
  const number = (cx, cy, rot, size) => {
    g.save(); g.translate(cx, cy); g.rotate(rot);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, size * 0.62, 0, 7); g.fill();
    g.fillStyle = '#0b0b0f'; g.font = `900 italic ${size}px "Titillium Web",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), 0, size * 0.04);
    g.restore();
  };
  number(X(0.80), Y(0.5), -Math.PI / 2, 46);
  number(X(0.31), Y(0.5), -Math.PI / 2, 40);
  // 측면 스폰서 / 팀 이름. 왼쪽(t=.25)은 180° 회전해서 그림
  const side = (cy, rot) => {
    g.save(); g.translate(X(0.5), Y(cy)); g.rotate(rot);
    g.fillStyle = team.text || '#fff'; g.font = '900 italic 52px "Titillium Web",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(team.short, -X(0.14), -Y(0.022));
    g.font = '700 22px "Titillium Web",Arial,sans-serif'; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(team.sponsor || 'GP SERIES', X(0.16), -Y(0.025));
    g.restore();
    g.save(); g.translate(X(0.62), Y(cy)); g.rotate(rot); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill();
    g.fillStyle = '#0b0b0f'; g.font = '900 italic 34px "Titillium Web",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), 0, 2); g.restore();
  };
  side(0.25, Math.PI); side(0.75, 0);
  // 미세 노이즈 (페인트 질감)
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.wrapS = THREE.ClampToEdgeWrapping; return t;
}

function helmetTex(team) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = team.c1; g.fillRect(0, 0, 256, 128);
  g.fillStyle = team.c2; g.fillRect(0, 50, 256, 22); g.fillStyle = '#fff'; g.fillRect(0, 74, 256, 6);
  g.fillStyle = team.c3 || '#111'; g.fillRect(0, 0, 256, 14);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const MAT = {};
function sharedMats() {
  if (MAT.carbon) return MAT;
  MAT.carbon = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.36, metalness: 0.55, side: THREE.DoubleSide });
  MAT.dark = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.6, metalness: 0.2 });
  MAT.visor = new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.04, metalness: 0.9, clearcoat: 1 });
  MAT.cover = new THREE.MeshStandardMaterial({ color: 0x2a2b30, roughness: 0.35, metalness: 0.8 });
  MAT.hub = new THREE.MeshStandardMaterial({ color: 0xcfd2d8, roughness: 0.25, metalness: 1 });
  MAT.light = new THREE.MeshBasicMaterial({ color: 0x300000 });
  return MAT;
}

// ---------- 머신 생성 ----------
export function createCar(team, driver, { liveryRes = 1024 } = {}) {
  const S = shared(), M = sharedMats();
  const root = new THREE.Group(); root.name = 'car';
  const body = new THREE.Group(); root.add(body);          // 서스펜션 피치/롤용
  const livery = makeLivery(team, driver.num, liveryRes, liveryRes / 2);
  const bodyMat = new THREE.MeshPhysicalMaterial({ map: livery, roughness: 0.32, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  const accMat = new THREE.MeshPhysicalMaterial({ color: team.c2, roughness: 0.3, metalness: 0.1, clearcoat: 1, side: THREE.DoubleSide });
  const mk = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; body.add(m); return m; };
  mk(S.body, bodyMat); mk(S.carbon, M.carbon); mk(S.accent, accMat);
  const drs = new THREE.Group(); drs.position.set(0, 0.88, -2.2); body.add(drs);
  const drsMesh = new THREE.Mesh(S.drs, M.carbon); drsMesh.castShadow = true; drs.add(drsMesh);
  const drsPlate = []; // 플랩 위 얇은 강조 스트립
  const strip2 = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.004, 0.06), accMat); strip2.position.set(0, 0.075, -0.27); drs.add(strip2);
  // 인테이크 어둠
  const intake = new THREE.Mesh(S.intake, M.dark); intake.position.set(0, 0.8, -0.2); intake.rotation.y = 0; intake.scale.set(1, 1.1, 1); body.add(intake);
  for (const sx of [-1, 1]) { const m = new THREE.Mesh(S.intake, M.dark); m.scale.set(0.9, 0.6, 1); m.position.set(sx * 0.43, 0.27, 1.025); body.add(m); }
  // 헬멧
  const hm = new THREE.MeshPhysicalMaterial({ map: helmetTex(team), roughness: 0.25, clearcoat: 1 });
  const helmet = new THREE.Mesh(S.helmet, hm); helmet.position.set(0, 0.86, 0.06); helmet.rotation.y = Math.PI; helmet.castShadow = true; body.add(helmet);
  const visor = new THREE.Mesh(S.visor, M.visor); visor.position.copy(helmet.position); visor.rotation.y = Math.PI; body.add(visor);
  // 후미등
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x500000 })); tail.position.set(0, 0.46, -2.58); body.add(tail);
  const rain = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: 0x300000 })); rain.position.set(0, 0.3, -2.45); body.add(rain);

  // 바퀴
  const wheels = [];
  const wheelDefs = [[1, CAR.lf, S.tireF, CAR.rF, CAR.wF, true], [-1, CAR.lf, S.tireF, CAR.rF, CAR.wF, true], [1, -CAR.lr, S.tireR, CAR.rR, CAR.wR, false], [-1, -CAR.lr, S.tireR, CAR.rR, CAR.wR, false]];
  const tireMat = new THREE.MeshStandardMaterial({ map: tireTex('M'), roughness: 0.88, metalness: 0 });
  const trk = CAR.track / 2;
  for (const [sx, z, t, R, w, front] of wheelDefs) {
    const pivot = new THREE.Group(); pivot.position.set(sx * (trk + 0.01), R, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const tm = new THREE.Mesh(t.g, tireMat); tm.castShadow = true; tm.receiveShadow = true; spin.add(tm);
    for (const side of [-1, 1]) {
      const cv = new THREE.Mesh(S.hub(t.rimR + 0.004), M.cover); cv.position.x = side * (w / 2 - 0.01); spin.add(cv);
      const nut = new THREE.Mesh(S.hub(0.034), M.hub); nut.position.x = side * (w / 2 - 0.0); spin.add(nut);
    }
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(t.rimR - 0.01, t.rimR - 0.01, w - 0.05, 20).rotateZ(Math.PI / 2), M.dark); spin.add(inner);
    // 브레이크 디스크 (제동 시 빛남)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(t.rimR - 0.03, t.rimR - 0.03, 0.02, 24).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xff5a10, emissiveIntensity: 0, roughness: 0.5 }));
    disc.position.x = -sx * (w / 2 - 0.045); spin.add(disc);
    wheels.push({ pivot, spin, front, disc, R, sx });
  }

  const api = {
    root, body, wheels, team, driver,
    setSteer(a) { wheels[0].pivot.rotation.y = a; wheels[1].pivot.rotation.y = a; },
    setSpin(fa, ra) { wheels[0].spin.rotation.x = fa; wheels[1].spin.rotation.x = fa; wheels[2].spin.rotation.x = ra; wheels[3].spin.rotation.x = ra; },
    setDRS(t) { drs.rotation.x = -0.55 * t; },     // 앞전 기준으로 뒷전이 위로
    setBrake(b, heat = 0) {
      tail.material.color.setRGB(0.3 + b * 0.7, 0, 0); rain.material.color.setRGB(0.2 + b * 0.8, 0, 0);
      for (const w of wheels) w.disc.material.emissiveIntensity = Math.min(2.4, heat * 2.2 + b * 0.6);
    },
    setRain(on, t) { rain.material.color.setRGB(on ? (Math.sin(t * 22) > 0 ? 1 : 0.15) : 0.2, 0, 0); },
    setCompound(code) { tireMat.map = tireTex(code); tireMat.needsUpdate = true; },
    setHelmetVisible(v) { helmet.visible = v; visor.visible = v; },
    dispose() { livery.dispose(); bodyMat.dispose(); accMat.dispose(); hm.map.dispose(); hm.dispose(); tireMat.dispose(); },
  };
  api.setCompound('M');
  return api;
}
