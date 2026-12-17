// 모바일 터치 조작: 왼쪽 화면 어디서나 드래그로 조향(플로팅 슬라이더), 오른쪽 아래 브레이크/부스트, 상단 작은 아이콘.
// 화면을 가리지 않도록 평소에는 거의 투명하게 두고, 손가락이 닿을 때만 또렷해진다.
import { clamp } from './util.js';
const cap = (el, id) => { try { el.setPointerCapture?.(id); } catch (_) { /* 합성 이벤트 등에서는 무시 */ } };

export class TouchControls {
  constructor(root, input) {
    this.root = root; this.input = input; this.on = false; this.mode = 'easy'; this.sens = 1;
    this.steer = 0; this.target = 0; this.active = false; this.brake = 0; this.boost = 0; this.gas = 0; this.touches = 0;
    root.innerHTML = `
      <div id="tSteer"><div id="tHint"><i>◀</i><span>드래그로 조향</span><i>▶</i></div><div id="tRing"><b id="tKnob"></b></div></div>
      <button id="tBoost" class="tb round"><svg viewBox="0 0 36 36"><circle class="rg" cx="18" cy="18" r="16"/><circle class="rp" id="tBoostRing" cx="18" cy="18" r="16" pathLength="100"/></svg><span>BOOST</span></button>
      <button id="tBrake" class="tb round"><span>BRAKE</span></button>
      <button id="tGas" class="tb round hidden"><span>GAS</span></button>
      <div id="tIcons"><button data-act="camera" class="ti">📷</button><button data-act="pit" class="ti" id="tPitBtn">PIT</button><button data-act="pause" class="ti">❚❚</button></div>`;
    this.el = { steer: root.querySelector('#tSteer'), ring: root.querySelector('#tRing'), knob: root.querySelector('#tKnob'), hint: root.querySelector('#tHint'), brake: root.querySelector('#tBrake'), boost: root.querySelector('#tBoost'), gas: root.querySelector('#tGas'), ring2: root.querySelector('#tBoostRing'), pit: root.querySelector('#tPitBtn') };
    this._bindSteer(); this._hold(this.el.brake, 'brake'); this._hold(this.el.boost, 'boost'); this._hold(this.el.gas, 'gas');
    root.querySelectorAll('[data-act]').forEach(b => { b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); input.emit(b.dataset.act); try { navigator.vibrate?.(8); } catch (_) { /* 무시 */ } }); });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  setMode(m) { this.mode = m; this.el.gas.classList.toggle('hidden', m !== 'pro'); }
  setVisible(v) { this.on = v; this.root.classList.toggle('hidden', !v); if (!v) { this.brake = this.boost = this.gas = 0; this.target = this.steer = 0; this.active = false; } }
  setBoost(frac, on) { this.el.ring2.style.strokeDashoffset = (100 - clamp(frac, 0, 1) * 100).toFixed(1); this.el.boost.classList.toggle('low', frac < 0.08); this.el.boost.classList.toggle('on', !!on); }
  flash(on) { this.el.boost.classList.toggle('flash', !!on); }
  setPit(on) { this.el.pit.classList.toggle('on', !!on); }

  _bindSteer() {
    const z = this.el.steer; let pid = null, x0 = 0, y0 = 0, used = 0;
    const range = () => clamp(innerWidth * 0.085, 46, 84) / this.sens;        // 이 만큼 밀면 풀 스티어
    z.addEventListener('pointerdown', (e) => {
      if (pid !== null) return; e.preventDefault(); pid = e.pointerId; cap(z, pid); x0 = e.clientX; y0 = e.clientY; this.active = true; this.touches++;
      this.el.ring.style.cssText = `left:${x0}px;top:${y0}px;opacity:1`; this.el.knob.style.transform = 'translateX(0)'; this.el.hint.style.opacity = this.touches > 2 ? '0' : '';
    });
    z.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return; const r = range(); let dx = e.clientX - x0;
      if (Math.abs(dx) > r * 1.25) { x0 = e.clientX - Math.sign(dx) * r * 1.25; dx = e.clientX - x0; }     // 원점이 손가락을 따라옴
      const v = clamp(dx / r, -1, 1); this.target = -Math.sign(v) * Math.pow(Math.abs(v), 1.15);              // 오른쪽으로 밀면 우회전 (steer>0 = 좌)
      this.el.knob.style.transform = `translateX(${clamp(dx, -r, r)}px)`;
    });
    const end = (e) => { if (e.pointerId !== pid) return; pid = null; this.active = false; this.target = 0; this.el.ring.style.opacity = '0'; };
    z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end); z.addEventListener('lostpointercapture', end);
  }
  _hold(el, key) {
    const ids = new Set();
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); cap(el, e.pointerId); ids.add(e.pointerId); this[key] = 1; el.classList.add('down'); try { navigator.vibrate?.(6); } catch (_) { /* 무시 */ } if (key === 'boost') this.input.emit('tap'); });
    const up = (e) => { ids.delete(e.pointerId); if (!ids.size) { this[key] = 0; el.classList.remove('down'); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  }
  update(dt) { const k = this.active ? 20 : 11; this.steer += (this.target - this.steer) * (1 - Math.exp(-k * dt)); if (Math.abs(this.steer) < 0.003 && !this.active) this.steer = 0; }
}
