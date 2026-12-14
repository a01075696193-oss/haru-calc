// Procedural textures drawn on canvases (no external image files needed).
import * as THREE from 'three';
import { COURT, FLOOR } from './const.js';
export { COURT, FLOOR };


function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function tex(c, renderer, srgb = true, rep = 1) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  return t;
}


export function courtTextures(renderer, style, mobile) {
  const N = mobile ? 2048 : 4096;
  const s = N / FLOOR.size;
  const X = (x) => (x - FLOOR.x0) * s, Z = (z) => (z - FLOOR.z0) * s;
  const col = canvas(N, N), g = col.getContext('2d');
  const rough = canvas(N / 4, N / 4), r = rough.getContext('2d');
  const rand = rng(7);

  // ---------- base surface ----------
  if (style.floor === 'wood') {
    const plankW = 0.075 * s; // 7.5cm boards running along z
    const tones = style.woodTones;
    for (let x = 0, i = 0; x < N; x += plankW, i++) {
      let z = -rand() * 3 * s;
      while (z < N) {
        const len = (1.6 + rand() * 2.6) * s;
        const tone = tones[Math.floor(rand() * tones.length)];
        const l = (rand() - 0.5) * 14;
        g.fillStyle = shade(tone, l);
        g.fillRect(x, z, plankW + 1, len);
        // grain
        g.globalAlpha = 0.09;
        for (let k = 0; k < 7; k++) {
          g.strokeStyle = rand() > 0.5 ? '#3a2410' : '#fff3dc';
          g.lineWidth = 0.6 + rand() * 1.4;
          g.beginPath();
          const gx = x + rand() * plankW;
          g.moveTo(gx, z);
          for (let t = 0; t <= 1; t += 0.1) g.lineTo(gx + Math.sin(t * 9 + k) * plankW * 0.12, z + len * t);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(40,22,8,0.35)';
        g.fillRect(x, z, plankW, 1.2); // board end seam
        z += len;
      }
      g.fillStyle = 'rgba(40,22,8,0.28)';
      g.fillRect(x, 0, 1, N); // board side seam
    }
    // stained apron outside the court
    g.fillStyle = style.apron;
    g.globalAlpha = 0.72;
    g.fillRect(0, 0, N, Z(COURT.baseZ));
    g.fillRect(0, 0, X(-COURT.sideX), N);
    g.fillRect(X(COURT.sideX), 0, N, N);
    g.fillRect(0, Z(COURT.halfZ), N, N);
    g.globalAlpha = 1;
    r.fillStyle = '#3c3c3c'; r.fillRect(0, 0, N / 4, N / 4); // fairly glossy
    for (let i = 0; i < 1600; i++) { r.fillStyle = `rgba(255,255,255,${rand() * 0.08})`; r.fillRect(rand() * N / 4, rand() * N / 4, 8 + rand() * 30, 2 + rand() * 6); }
  } else {
    // asphalt / acrylic
    g.fillStyle = style.base; g.fillRect(0, 0, N, N);
    const img = g.getImageData(0, 0, N, N), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rand() - 0.5) * style.noise;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    // stains & cracks
    for (let i = 0; i < 70; i++) {
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      const cx = rand() * N, cz = rand() * N, rr = (0.4 + rand() * 2.5) * s;
      g.save(); g.translate(cx, cz); g.scale(rr, rr * (0.5 + rand()));
      rg.addColorStop(0, `rgba(0,0,0,${0.05 + rand() * 0.1})`); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
    }
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < style.cracks; i++) {
      let cx = rand() * N, cz = rand() * N; g.lineWidth = 1 + rand() * 2; g.beginPath(); g.moveTo(cx, cz);
      for (let k = 0; k < 12; k++) { cx += (rand() - 0.5) * 0.6 * s; cz += (rand() - 0.5) * 0.6 * s; g.lineTo(cx, cz); }
      g.stroke();
    }
    if (style.courtColor) { // painted playing surface
      g.globalAlpha = 0.93; g.fillStyle = style.courtColor;
      g.fillRect(X(-COURT.sideX), Z(COURT.baseZ), X(COURT.sideX) - X(-COURT.sideX), Z(COURT.halfZ) - Z(COURT.baseZ));
      g.globalAlpha = 1;
      const img2 = g.getImageData(X(-COURT.sideX), Z(COURT.baseZ), X(COURT.sideX) - X(-COURT.sideX), Z(COURT.halfZ) - Z(COURT.baseZ)), d2 = img2.data;
      for (let i = 0; i < d2.length; i += 4) { const n = (rand() - 0.5) * style.noise * 0.45; d2[i] += n; d2[i + 1] += n; d2[i + 2] += n; }
      g.putImageData(img2, X(-COURT.sideX), Z(COURT.baseZ));
    }
    r.fillStyle = style.roughBase; r.fillRect(0, 0, N / 4, N / 4);
    for (let i = 0; i < 4000; i++) { r.fillStyle = `rgba(${rand() > 0.5 ? 255 : 0},${rand() > 0.5 ? 255 : 0},0,0.05)`; r.fillRect(rand() * N / 4, rand() * N / 4, 3, 3); }
  }

  // ---------- painted key ----------
  g.save();
  g.globalAlpha = style.floor === 'wood' ? 0.82 : 0.9;
  g.fillStyle = style.paint;
  g.fillRect(X(-COURT.paintW / 2), Z(COURT.baseZ), X(COURT.paintW / 2) - X(-COURT.paintW / 2), Z(COURT.ftZ) - Z(COURT.baseZ));
  if (style.floor === 'wood') { // wood grain shows through paint
    g.globalAlpha = 0.18; g.globalCompositeOperation = 'multiply';
    g.drawImage(col, X(-COURT.paintW / 2), Z(COURT.baseZ), X(COURT.paintW / 2) - X(-COURT.paintW / 2), Z(COURT.ftZ) - Z(COURT.baseZ), X(-COURT.paintW / 2), Z(COURT.baseZ), X(COURT.paintW / 2) - X(-COURT.paintW / 2), Z(COURT.ftZ) - Z(COURT.baseZ));
  }
  g.restore();

  // center logo
  if (style.logo) {
    g.save(); g.translate(X(0), Z(COURT.halfZ)); g.globalAlpha = 0.85;
    g.fillStyle = style.paint; g.beginPath(); g.arc(0, 0, 1.8 * s, Math.PI, 0); g.fill();
    g.globalAlpha = 0.9; g.fillStyle = style.line; g.font = `900 ${0.62 * s}px "Anton", Impact, sans-serif`; g.textAlign = 'center';
    g.fillText(style.logo, 0, -0.55 * s); g.restore();
  }

  // ---------- lines ----------
  const lw = 0.05 * s;
  g.strokeStyle = style.line; g.lineWidth = lw; g.lineCap = 'butt';
  const line = (x1, z1, x2, z2) => { g.beginPath(); g.moveTo(X(x1), Z(z1)); g.lineTo(X(x2), Z(z2)); g.stroke(); };
  g.globalAlpha = style.lineAlpha || 0.95;
  g.strokeRect(X(-COURT.sideX), Z(COURT.baseZ), X(COURT.sideX) - X(-COURT.sideX), Z(COURT.halfZ) - Z(COURT.baseZ));
  g.strokeRect(X(-COURT.paintW / 2), Z(COURT.baseZ), X(COURT.paintW / 2) - X(-COURT.paintW / 2), Z(COURT.ftZ) - Z(COURT.baseZ));
  // FT circle
  g.beginPath(); g.arc(X(0), Z(COURT.ftZ), 1.8 * s, 0, Math.PI); g.stroke();
  g.setLineDash([0.35 * s, 0.3 * s]); g.beginPath(); g.arc(X(0), Z(COURT.ftZ), 1.8 * s, Math.PI, Math.PI * 2); g.stroke(); g.setLineDash([]);
  // restricted arc
  g.beginPath(); g.arc(X(0), Z(0), 1.25 * s, 0, Math.PI); g.stroke();
  line(-1.25, COURT.baseZ + 1.2, -1.25, 0); line(1.25, COURT.baseZ + 1.2, 1.25, 0);
  // 3pt
  const zc = Math.sqrt(COURT.threeR ** 2 - COURT.cornerX ** 2);
  line(-COURT.cornerX, COURT.baseZ, -COURT.cornerX, zc); line(COURT.cornerX, COURT.baseZ, COURT.cornerX, zc);
  const a0 = Math.atan2(zc, COURT.cornerX);
  g.beginPath(); g.arc(X(0), Z(0), COURT.threeR * s, a0, Math.PI - a0); g.stroke();
  // center circle
  g.beginPath(); g.arc(X(0), Z(COURT.halfZ), 1.8 * s, Math.PI, 0); g.stroke();
  // lane hash marks
  for (const zz of [0.175, 1.025, 1.875, 2.725]) { line(-2.45, zz, -2.6, zz); line(2.45, zz, 2.6, zz); }
  g.globalAlpha = 1;

  // wear on street courts
  if (style.floor !== 'wood') {
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${rand() * 0.12})`; g.fillRect(rand() * N, rand() * N, rand() * 10, rand() * 10); }
    const rgx = g.createRadialGradient(X(0), Z(2.5), 0, X(0), Z(2.5), 5 * s);
    rgx.addColorStop(0, 'rgba(0,0,0,0.1)'); rgx.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rgx; g.fillRect(0, 0, N, N);
  }

  return { map: tex(col, renderer), roughnessMap: tex(rough, renderer, false) };
}

function shade(hex, l) {
  const c = new THREE.Color(hex); const hsl = {}; c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + l / 255)));
  return '#' + c.getHexString();
}

export function ballTexture(renderer) {
  const W = 1024, H = 512, c = canvas(W, H), g = c.getContext('2d'), rand = rng(3);
  g.fillStyle = '#c4561c'; g.fillRect(0, 0, W, H);
  // pebble grain
  for (let i = 0; i < 60000; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,170,110,0.16)' : 'rgba(80,25,5,0.18)';
    g.beginPath(); g.arc(rand() * W, rand() * H, 0.8 + rand() * 1.3, 0, 7); g.fill();
  }
  g.strokeStyle = '#1a0d07'; g.lineWidth = 7;
  // seams in equirect: two great circles (meridians) + equator + two curved seams
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  for (const u of [0, W / 4, W / 2, 3 * W / 4]) { if (u === W / 4 || u === 3 * W / 4) { g.beginPath(); g.moveTo(u, 0); g.lineTo(u, H); g.stroke(); } }
  // curved seams (parametric on sphere)
  const curved = (phase) => {
    g.beginPath(); let first = true, pu = 0;
    for (let i = 0; i <= 600; i++) {
      const t = i / 600 * Math.PI * 2;
      // circle tilted around x axis, then mapped
      const x = Math.cos(t) * 0.62, y = Math.sin(t) * 0.62, z = 0.785;
      const p = new THREE.Vector3(x, y, z).normalize();
      p.applyAxisAngle(new THREE.Vector3(0, 1, 0), phase);
      const u = (Math.atan2(p.x, p.z) / (Math.PI * 2) + 0.5) * W, v = (Math.acos(p.y) / Math.PI) * H;
      if (first || Math.abs(u - pu) > W / 2) { g.moveTo(u, v); first = false; } else g.lineTo(u, v);
      pu = u;
    }
    g.stroke();
  };
  curved(0); curved(Math.PI);
  // logo text
  g.fillStyle = 'rgba(20,10,5,0.75)'; g.font = 'bold 34px sans-serif'; g.fillText('PRO GRIP · 7', W * 0.08, H * 0.42);
  return tex(c, renderer);
}

export function ballBump(renderer) {
  const W = 512, c = canvas(W, W / 2), g = c.getContext('2d'), rand = rng(9);
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, W / 2);
  for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.3})`; g.beginPath(); g.arc(rand() * W, rand() * W / 2, 0.6 + rand() * 0.7, 0, 7); g.fill(); }
  return tex(c, renderer, false);
}

export function windowsTexture(renderer, seed, warm) {
  const W = 256, H = 512, c = canvas(W, H), g = c.getContext('2d'), rand = rng(seed);
  g.fillStyle = '#07090f'; g.fillRect(0, 0, W, H);
  const cols = 8, rows = 24;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const on = rand() < 0.42;
    const hue = warm ? (rand() < 0.7 ? '255,206,140' : '190,220,255') : (rand() < 0.6 ? '170,210,255' : '255,220,170');
    g.fillStyle = on ? `rgba(${hue},${0.55 + rand() * 0.45})` : `rgba(30,40,60,${0.6})`;
    g.fillRect(x * W / cols + 4, y * H / rows + 4, W / cols - 8, H / rows - 9);
  }
  return tex(c, renderer);
}

export function textTexture(renderer, text, opts = {}) {
  const W = opts.w || 1024, H = opts.h || 128, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = opts.bg || '#000'; g.fillRect(0, 0, W, H);
  if (opts.grad) { const gr = g.createLinearGradient(0, 0, W, 0); opts.grad.forEach((cc, i) => gr.addColorStop(i / (opts.grad.length - 1), cc)); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  g.fillStyle = opts.color || '#fff'; g.font = opts.font || `900 ${H * 0.62}px Anton, Impact, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const reps = opts.repeat || 1;
  for (let i = 0; i < reps; i++) g.fillText(text, (i + 0.5) * W / reps, H / 2);
  return tex(c, renderer);
}

export function crowdTexture(renderer, seed) {
  const W = 1024, H = 256, c = canvas(W, H), g = c.getContext('2d'), rand = rng(seed);
  g.fillStyle = '#0b0b10'; g.fillRect(0, 0, W, H);
  const jerseys = ['#7a1f24', '#1f3d7a', '#e0e0e0', '#c9a227', '#2a2a2a', '#5a2b78', '#1f6a4a', '#b3541e'];
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 46; i++) {
      const x = i * W / 46 + (rand() - 0.5) * 8 + (row % 2) * 10, y = H - row * 58 - 20;
      const skin = ['#f0c8a0', '#c99068', '#8d5a3b', '#5b3a24', '#e8b48c'][Math.floor(rand() * 5)];
      g.fillStyle = jerseys[Math.floor(rand() * jerseys.length)];
      g.beginPath(); g.ellipse(x, y, 9, 16, 0, 0, 7); g.fill();
      g.fillStyle = skin; g.beginPath(); g.arc(x, y - 22, 7, 0, 7); g.fill();
      if (rand() < 0.2) { g.fillRect(x - 11, y - 40, 3, 22); }
    }
  }
  return tex(c, renderer);
}

export function sandTexture(renderer) {
  const W = 1024, c = canvas(W, W), g = c.getContext('2d'), rand = rng(5);
  g.fillStyle = '#d9b98a'; g.fillRect(0, 0, W, W);
  const img = g.getImageData(0, 0, W, W), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rand() - 0.5) * 40; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.8; }
  g.putImageData(img, 0, 0);
  return tex(c, renderer, true, 8);
}

export function leafTexture(renderer) {
  const W = 256, H = 512, c = canvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.strokeStyle = '#3d5a1e'; g.lineWidth = 6; g.beginPath(); g.moveTo(W / 2, H); g.quadraticCurveTo(W / 2 + 10, H / 2, W / 2, 0); g.stroke();
  for (let i = 0; i < 46; i++) {
    const t = i / 46, y = H - t * H, len = Math.sin(t * Math.PI) * W * 0.5 + 10;
    for (const sgn of [-1, 1]) {
      g.strokeStyle = i % 2 ? '#4c7326' : '#3f6420'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + sgn * len * 0.6, y - 10, W / 2 + sgn * len, y + 24); g.stroke();
    }
  }
  const t = tex(c, renderer); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export function concreteTexture(renderer, tint = '#8a8a88', rep = 4) {
  const W = 512, c = canvas(W, W), g = c.getContext('2d'), rand = rng(11);
  g.fillStyle = tint; g.fillRect(0, 0, W, W);
  const img = g.getImageData(0, 0, W, W), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rand() - 0.5) * 30; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  return tex(c, renderer, true, rep);
}
