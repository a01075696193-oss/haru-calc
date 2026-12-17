// 입력: 키보드 / 게임패드 / 터치. read() 가 매 프레임 조작 상태를 돌려준다.
import { clamp, lerp } from './util.js';

const KEYMAP = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'],
  drs: ['Space'], ers: ['ShiftLeft', 'ShiftRight'], up: ['KeyE'], down: ['KeyQ'],
};
const ACTION_KEYS = {
  KeyC: 'camera', KeyV: 'cameraBack', KeyP: 'pit', KeyT: 'tire', KeyR: 'reset', KeyL: 'line', KeyM: 'mute', Escape: 'pause', KeyH: 'hud', KeyF: 'fullscreen',
  Enter: 'confirm', KeyB: 'lookback', KeyN: 'night', Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', Digit4: 'cam4', Digit5: 'cam5',
};

export class Input {
  constructor() {
    this.keys = new Set(); this.handlers = {}; this.tc = null;
    this.steerRaw = 0; this.thr = 0; this.brk = 0; this.padPrev = []; this.hasPad = false; this.enabled = true; this.lastDevice = 'key';
    this.state = { steer: 0, throttle: 0, brake: 0, drs: false, ers: false, up: false, down: false, reset: false, analog: false };
    this.pendingUp = false; this.pendingDown = false; this.look = 0;
    addEventListener('keydown', (e) => this._kd(e)); addEventListener('keyup', (e) => this._ku(e));
    addEventListener('blur', () => { this.keys.clear(); });
    addEventListener('gamepadconnected', () => { this.hasPad = true; });
    addEventListener('gamepaddisconnected', () => { this.hasPad = false; });
  }
  on(name, fn) { (this.handlers[name] ||= []).push(fn); return this; }
  emit(name, ...a) { const h = this.handlers[name]; if (h) for (const f of h) f(...a); }
  _kd(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
    const c = e.code;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(c)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(c); this.lastDevice = 'key';
    if (c === 'KeyE') this.pendingUp = true; if (c === 'KeyQ') this.pendingDown = true;
    const a = ACTION_KEYS[c]; if (a) this.emit(a);
    this.emit('any', c);
  }
  _ku(e) { this.keys.delete(e.code); }
  down(group) { for (const k of KEYMAP[group]) if (this.keys.has(k)) return true; return false; }

  _pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : []; let p = null;
    for (const g of pads) if (g && g.connected && g.mapping === 'standard') { p = g; break; }
    if (!p) for (const g of pads) if (g && g.connected) { p = g; break; }
    return p;
  }

  // dt: 프레임 시간, speed: 현재 속도(m/s)
  read(dt, speed = 0) {
    const s = this.state;
    if (!this.enabled) { s.throttle = 0; s.brake = 0; s.steer = lerp(s.steer, 0, 0.2); s.drs = false; s.ers = false; s.up = s.down = s.reset = false; return s; }
    let steerT = 0, thrT = 0, brkT = 0, analog = false, drs = false, ers = false, reset = false;
    // 키보드
    const l = this.down('left'), r = this.down('right');
    if (l && !r) steerT = 1; else if (r && !l) steerT = -1;
    if (this.down('throttle')) thrT = 1;
    if (this.down('brake')) brkT = 1;
    drs = this.down('drs'); ers = this.down('ers');
    // 키보드 조향은 속도·시간에 따라 부드럽게
    const dig = steerT !== 0;
    const sp = clamp(speed / 80, 0, 1);
    let rate;
    if (dig) rate = (Math.sign(steerT) !== Math.sign(this.steerRaw) && this.steerRaw !== 0) ? 9 : lerp(3.4, 2.1, sp);
    else rate = lerp(8, 5, sp);
    const tgt = steerT * lerp(1, 0.78, sp);
    this.steerRaw += clamp(tgt - this.steerRaw, -rate * dt, rate * dt);
    let steer = this.steerRaw;
    // 터치: 드래그 조향(아날로그지만 조향 보조는 풀로 적용), 브레이크/가속/부스트 버튼
    const tc = this.tc;
    if (tc && tc.on) {
      tc.update(dt);
      if (tc.active || Math.abs(tc.steer) > 0.004) { steer = tc.steer; this.steerRaw = steer; this.lastDevice = 'touch'; }
      if (tc.brake) { brkT = 1; this.lastDevice = 'touch'; } if (tc.gas) thrT = 1; if (tc.boost) ers = true;
    }
    // 게임패드
    const p = this._pad();
    if (p) {
      this.hasPad = true;
      const ax = (i) => { const v = p.axes[i] || 0; return Math.abs(v) < 0.07 ? 0 : (v - Math.sign(v) * 0.07) / 0.93; };
      const bt = (i) => p.buttons[i] ? (p.buttons[i].value ?? (p.buttons[i].pressed ? 1 : 0)) : 0;
      const sx = -ax(0), padThr = Math.max(bt(7), bt(0) * 0), padBrk = bt(6);
      if (Math.abs(sx) > 0.01 || padThr > 0.02 || padBrk > 0.02) { this.lastDevice = 'pad'; }
      if (Math.abs(sx) > 0.01) { steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.35); analog = true; this.steerRaw = steer; }
      if (padThr > 0.02) { thrT = Math.max(thrT, padThr); analog = true; }
      if (padBrk > 0.02) { brkT = Math.max(brkT, padBrk); analog = true; }
      const pressed = (i) => { const v = bt(i) > 0.5; const was = this.padPrev[i]; this.padPrev[i] = v; return v && !was; };
      if (pressed(5)) this.pendingUp = true; if (pressed(4)) this.pendingDown = true;
      drs = drs || bt(2) > 0.5; ers = ers || bt(3) > 0.5 || bt(1) > 0.5 && false;
      if (pressed(1)) this.emit('camera'); if (pressed(0)) this.emit('pit'); if (pressed(9)) this.emit('pause'); if (pressed(8)) reset = true;
      if (pressed(12)) this.emit('tire'); if (pressed(13)) this.emit('line'); if (pressed(14) || pressed(15)) this.emit('lookback');
    }
    // 스로틀/브레이크: 키보드는 약간의 램프
    if (!analog) { this.thr += clamp(thrT - this.thr, -dt * 7, dt * 9); this.brk += clamp(brkT - this.brk, -dt * 9, dt * 10); }
    else { this.thr = thrT; this.brk = brkT; }
    s.steer = clamp(steer, -1, 1); s.throttle = this.thr; s.brake = this.brk; s.analog = analog; s.drs = drs; s.ers = ers;
    s.up = this.pendingUp; s.down = this.pendingDown; this.pendingUp = this.pendingDown = false;
    s.reset = reset || this.keys.has('KeyR') && this.keys.has('ShiftLeft');
    return s;
  }
}
