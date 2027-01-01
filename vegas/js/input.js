// Touch first: left half steers (floating wheel), right side holds the big buttons.  Works rotated when the phone is upright.
export class Input {
  constructor(root) {
    this.root = root; this.rot = false; this.steer = 0; this.raw = 0; this.sens = 1; this.mode = 'drag'; this.p = new Map(); this.keys = {}; this.btn = {}; this.lookX = 0; this.lookY = 0; this.enabled = true; this.onTap = null; const f = (t, h, o) => root.addEventListener(t, h, { passive: false, ...o });
    f('pointerdown', e => this.down(e)); f('pointermove', e => this.move(e)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) f(t, e => this.up(e)); for (const t of ['touchstart', 'touchmove', 'contextmenu', 'gesturestart', 'dblclick', 'selectstart', 'dragstart']) f(t, e => { if (!e.target.closest || !e.target.closest('.scroll,input,claude-share')) e.preventDefault(); });
    addEventListener('keydown', e => { this.keys[e.code] = 1; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.key && this.key(e.code); }); addEventListener('keyup', e => { this.keys[e.code] = 0; }); addEventListener('blur', () => { this.keys = {}; this.reset(); });
  }
  local(e) { return this.rot ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY]; }
  get w() { return this.rot ? innerHeight : innerWidth; } get h() { return this.rot ? innerWidth : innerHeight; }
  down(e) { const b = e.target.closest && e.target.closest('[data-b]'); const [x, y] = this.local(e); if (b) { e.preventDefault(); const k = b.dataset.b; this.p.set(e.pointerId, { b: k, el: b, x, y }); b.classList.add('on'); this.btn[k] = (this.btn[k] || 0) + 1; this.press && this.press(k, b); return; } if (e.target.closest && e.target.closest('.panel')) return; if (!this.enabled) return; const left = x < this.w * .52; const q = { x0: x, y0: y, x, y, k: left && this.drive ? 's' : 'l' }; this.p.set(e.pointerId, q); if (q.k === 's') { this.sp = q; this.ind && this.ind(1, x, y, 0); } }
  move(e) { const q = this.p.get(e.pointerId); if (!q || q.b) return; const [x, y] = this.local(e); if (q.k === 'l') { this.lookX += x - q.x; this.lookY += y - q.y; } q.x = x; q.y = y; }
  up(e) { const q = this.p.get(e.pointerId); if (!q) return; this.p.delete(e.pointerId); if (q.b) { this.btn[q.b] = Math.max(0, (this.btn[q.b] || 1) - 1); if (!this.btn[q.b]) q.el.classList.remove('on'); this.release && this.release(q.b); return; } if (q === this.sp) { this.sp = null; this.ind && this.ind(0); } }
  reset() { for (const q of this.p.values()) if (q.b) { this.btn[q.b] = 0; q.el.classList.remove('on'); } this.p.clear(); this.sp = null; this.ind && this.ind(0); }
  update(dt) {
    let t = 0; if (this.sp) { const w = Math.min(150, this.w * .155) / this.sens; let d = this.sp.x - this.sp.x0; if (this.mode === 'tap') t = this.sp.x < this.w * .26 ? -1 : 1; else { if (Math.abs(d) > w * 1.25) { this.sp.x0 = this.sp.x - Math.sign(d) * w * 1.25; d = this.sp.x - this.sp.x0; } const u = Math.max(-1, Math.min(1, d / w)); t = Math.sign(u) * (Math.abs(u) * .55 + u * u * .45); } } const K = this.keys; if (K.ArrowLeft || K.KeyA) t = -1; if (K.ArrowRight || K.KeyD) t = 1; const r = this.mode === 'tap' || K.ArrowLeft || K.ArrowRight ? 5.5 : 22; this.steer += (t - this.steer) * Math.min(1, dt * r); if (Math.abs(this.steer) < .002) this.steer = 0; if (this.sp && this.ind) this.ind(1, this.sp.x0, this.sp.y0, this.steer, this.sp.x);
  }
  held(k) { return !!this.btn[k]; }
}
export const buzz = p => { try { Input.haptics !== false && navigator.vibrate && navigator.vibrate(p); } catch { } };
