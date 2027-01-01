// Steering-wheel display: a real 2D canvas that is redrawn while driving
import * as THREE from '../vendor/three.module.min.js';
const W = 640, H = 372, F = (w, s) => `${w} ${s}px SX, "Arial Narrow", sans-serif`;
const TY = ['#ff3344', '#ffc21a', '#f2f4f8'];
export class LCD {
  constructor() { const c = this.c = document.createElement('canvas'); c.width = W; c.height = H; this.g = c.getContext('2d'); this.t = new THREE.CanvasTexture(c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.flipY = false; this.t.anisotropy = 4; this.t.generateMipmaps = true; this.t.minFilter = THREE.LinearMipmapLinearFilter; this.next = 0; this.mode = 'off'; this.boot = 0; }
  update(now, s, force) { if (!force && now < this.next) return; this.next = now + 1 / 18; this.draw(now, s || {}); this.t.needsUpdate = true; }
  box(x, y, w, h, c, r = 6) { const g = this.g; g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }
  tx(t, x, y, f, c, a = 'left') { const g = this.g; g.font = f; g.fillStyle = c; g.textAlign = a; g.fillText(t, x, y); }
  draw(now, s) {
    const g = this.g; g.textBaseline = 'alphabetic'; g.fillStyle = '#020306'; g.fillRect(0, 0, W, H); if (this.mode === 'off') return;
    if (this.mode === 'boot') { // power-on self test
      const t = this.boot; if (t < .35) return; const a = Math.min(1, (t - .35) / .5); g.globalAlpha = a; g.save(); g.translate(W / 2, 150); g.transform(1, 0, -.18, 1, 0, 0); this.tx('HARU', 0, 36, F(800, 132), '#f4f6fb', 'center'); g.restore(); this.box(170, 214, 300, 7, '#1a2030', 3); this.box(170, 214, 300 * Math.max(0, Math.min(1, (t - .6) / 1.9)), 7, '#ff1a68', 3); const L = ['POWER UNIT', 'HYDRAULICS', 'ERS  CELL', 'BRAKE BY WIRE', 'RADIO']; L.forEach((l, i) => { const on = t > .9 + i * .33; this.tx(l, 186 + (i % 3) * 112, 262 + (i / 3 | 0) * 34, F(600, 24), on ? '#28d6ff' : '#364056', 'left'); if (on) this.box(170 + (i % 3) * 112, 248 + (i / 3 | 0) * 34, 9, 9, '#37e07a', 2); }); if (t > 2.7) this.tx('READY', W / 2, 352, F(800, 34), '#37e07a', 'center'); g.globalAlpha = 1; return;
    }
    const kmh = Math.round(s.kmh || 0), gear = s.gear ?? 'N', soc = Math.max(0, Math.min(1, s.soc ?? 1)), blink = (now * 6 | 0) % 2;
    // top strip
    this.box(0, 0, W, 50, '#0c111d', 0); this.tx(`P${s.pos || 1}`, 16, 40, F(800, 44), '#ffffff'); this.tx(`LAP ${s.lap || 0}/${s.laps || 0}`, 112, 38, F(600, 36), '#aeb9d2'); this.tx(s.clock || '0:00.000', W - 16, 38, F(600, 38), '#ffffff', 'right'); if (s.sector) this.box(300, 12, 34, 26, s.sector, 5);
    // gear
    this.box(236, 60, 168, 208, '#0a0e18', 14); this.tx(String(gear), W / 2, 244, F(800, 236), s.shift ? (blink ? '#28d6ff' : '#fff') : '#ffffff', 'center');
    // left column
    this.tx('KM/H', 16, 86, F(600, 24), '#6f7d9c'); this.tx(String(kmh), 214, 150, F(800, 104), '#ffffff', 'right'); this.box(16, 164, 204, 3, '#1c2436', 1); this.tx('GAP', 16, 194, F(600, 24), '#6f7d9c'); const gp = s.gap; this.tx(gp == null ? '--.--' : (gp < 0 ? '-' : '+') + Math.abs(gp).toFixed(2), 214, 202, F(800, 48), gp == null ? '#6f7d9c' : '#ffd23a', 'right'); this.tx('BEST', 16, 246, F(600, 24), '#6f7d9c'); this.tx(s.best || '-:--.---', 214, 250, F(600, 38), '#c78bff', 'right');
    // right column: tyres
    const w = s.wear || [0, 0, 0, 0], cT = TY[s.comp ?? 1]; for (let i = 0; i < 4; i++) { const x = 424 + (i % 2) * 104, y = 62 + (i >> 1) * 78, v = Math.max(0, 1 - w[i]), c = v > .55 ? '#2fd46c' : v > .3 ? '#ffc21a' : (blink ? '#ff3344' : '#7a1420'); this.box(x, y, 96, 70, '#0a0e18', 10); this.box(x + 6, y + 64 - 56 * v, 12, 56 * v, c, 4); this.tx(String(Math.round(v * 100)), x + 86, y + 50, F(800, 48), '#ffffff', 'right'); }
    this.box(424, 222, 200, 44, '#0a0e18', 10); g.lineWidth = 6; g.strokeStyle = cT; g.beginPath(); g.arc(448, 244, 13, 0, 7); g.stroke(); this.tx(['SOFT', 'MEDIUM', 'HARD'][s.comp ?? 1], 612, 257, F(600, 34), '#dfe6f5', 'right');
    // ERS store
    this.box(16, 282, 608, 40, '#0a0e18', 8); const cc = s.ers ? (blink ? '#ffffff' : '#ff1a68') : soc < .15 ? '#ff3344' : '#28d6ff'; const n = 30; for (let i = 0; i < n; i++) this.box(22 + i * 20, 288, 16, 28, i < soc * n ? cc : '#151c2c', 3);
    this.tx('ERS', 16, 358, F(800, 34), s.ers ? '#ff1a68' : '#6f7d9c'); this.tx(Math.round(soc * 100) + '%', 74, 358, F(600, 34), '#ffffff'); this.tx(s.note || 'MODE RACE', W / 2, 358, F(600, 32), '#aeb9d2', 'center'); this.tx('BB ' + (s.bb || '56.5'), W - 16, 358, F(600, 32), '#aeb9d2', 'right');
    // full-width alerts
    const al = s.alert; if (al) { const [t, c, k] = al; if (k || blink) { this.box(60, 92, W - 120, 150, c, 18); g.save(); g.translate(W / 2, 200); g.transform(1, 0, -.12, 1, 0, 0); this.tx(t, 0, 0, F(800, t.length > 11 ? 78 : 100), c === '#ffc21a' || c === '#28d6ff' || c === '#ffffff' ? '#05070d' : '#ffffff', 'center'); g.restore(); } }
  }
}
