// HUD: 타이밍 타워, 계기판, 랩 박스, 미니맵, 토스트/무전, 신호등, 결과
import { clamp, fmtTime, fmtGap } from './util.js';
import { TEAMS } from './teams.js';
import { COMPOUND } from './car.js';

const $ = (id) => document.getElementById(id);
const WEAR_COL = (w) => w < 0.5 ? '#27e07b' : w < 0.75 ? '#ffd426' : w < 0.9 ? '#ff8a00' : '#ff3a3a';
const TIRE_COL = { S: '#ff3a3a', M: '#ffd426', H: '#f0f0f0', I: '#27c957', W: '#3a8bff' };

export class HUD {
  constructor() {
    this.el = { hud: $('hud'), tower: $('tower'), msg: $('msg'), radio: $('radio'), lights: $('lights'), prompt: $('prompt'), leds: $('leds') };
    this.ledEls = []; for (let i = 0; i < 15; i++) { const e = document.createElement('i'); e.className = i < 5 ? 'g' : i < 10 ? 'r' : 'b'; this.el.leds.appendChild(e); this.ledEls.push(e); }
    this.pods = [...this.el.lights.querySelectorAll('.pod')]; this.rows = []; this.acc = 0; this.mini = $('minimap'); this.mctx = this.mini.getContext('2d'); this.visible = true;
    this._last = {};
  }
  setMobile(on) { this.mobile = !!on; this.el.hud.classList.toggle('mob', !!on); }
  show(on) { this.el.hud.classList.toggle('hidden', !on); }
  toggle() { this.visible = !this.visible; this.el.hud.classList.toggle('off', !this.visible); return this.visible; }
  set(id, v, key = id) { if (this._last[key] !== v) { this._last[key] = v; $(id).textContent = v; } }
  cls(id, v, key = id + '_c') { if (this._last[key] !== v) { this._last[key] = v; $(id).className = v; } }

  init(track, race, touch) {
    this.track = track; this.race = race; this._last = {}; this.el.tower.innerHTML = ''; this.rows = [];
    this.nRows = Math.min(race.cars.length, innerHeight < 720 ? 10 : 20);
    for (let i = 0; i < this.nRows; i++) { const r = document.createElement('div'); r.className = 'tw-row'; r.innerHTML = '<span class="tw-p"></span><span class="tw-t"></span><span class="tw-c"></span><span class="tw-g"></span>'; this.el.tower.appendChild(r); this.rows.push({ r, p: r.children[0], t: r.children[1], c: r.children[2], g: r.children[3], key: '' }); }
    this.el.tower.style.display = race.mode === 'ta' ? 'none' : '';
    this.el.msg.innerHTML = ''; this.el.radio.innerHTML = ''; this.lights(-1); this.prompt('');
    this.setMobile(touch); this.score(0, 1, false); $('pops').innerHTML = ''; $('posbox').style.visibility = race.mode === 'ta' ? 'hidden' : '';
    this._buildMap(track);
    $('tbWx').textContent = race.wetMode === 'rain' ? '🌧 비' : race.wetMode === 'mixed' ? '⛅ 변덕' : '☀ 맑음';
    this.dtime = 0; this.bestShown = null;
  }

  _buildMap(track) {
    const S = 240, pad = 22, N = track.N; let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < N; i++) { minx = Math.min(minx, track.x[i]); maxx = Math.max(maxx, track.x[i]); minz = Math.min(minz, track.z[i]); maxz = Math.max(maxz, track.z[i]); }
    const sc = (S - pad * 2) / Math.max(maxx - minx, maxz - minz), ox = (S - (maxx - minx) * sc) / 2, oz = (S - (maxz - minz) * sc) / 2;
    this.mp = (x, z) => [ox + (x - minx) * sc, S - (oz + (z - minz) * sc)];     // 북쪽이 위
    const cv = this.bg = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
    const path = () => { g.beginPath(); for (let i = 0; i <= N; i += 3) { const [px, pz] = this.mp(track.x[i % N], track.z[i % N]); i ? g.lineTo(px, pz) : g.moveTo(px, pz); } g.closePath(); };
    g.lineJoin = 'round'; g.lineCap = 'round';
    path(); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 9; g.stroke(); path(); g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = 5; g.stroke(); path(); g.strokeStyle = 'rgba(30,34,44,.95)'; g.lineWidth = 3; g.stroke();
    // 섹터 경계
    const cols = ['#ff3a3a', '#3a8bff', '#ffd426'];
    [0, ...track.sectors].forEach((s, k) => { const i = Math.floor(s / track.ds) % N, [px, pz] = this.mp(track.x[i], track.z[i]); const nx = track.nx[i], nz = track.nz[i];
      const [ax, az] = this.mp(track.x[i] + nx * 12, track.z[i] + nz * 12), [bx, bz] = this.mp(track.x[i] - nx * 12, track.z[i] - nz * 12);
      g.strokeStyle = k === 0 ? '#fff' : cols[k % 3]; g.lineWidth = k === 0 ? 3.5 : 2.5; g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke(); });
    // DRS 구간
    track.drs.forEach(z => { g.strokeStyle = 'rgba(39,224,123,.95)'; g.lineWidth = 2.2; g.beginPath(); for (let s = z.a; s <= z.b; s += 6) { const i = Math.floor(s / track.ds) % N, [px, pz] = this.mp(track.x[i], track.z[i]); s === z.a ? g.moveTo(px, pz) : g.lineTo(px, pz); } g.stroke(); });
  }

  addPads(list) {
    const g = this.bg.getContext('2d'); g.save(); for (const p of list) { const [px, pz] = this.mp(p.x, p.z); g.fillStyle = '#33d6ff'; g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 1.4; g.beginPath(); g.arc(px, pz, 3.1, 0, 6.283); g.stroke(); g.fill(); } g.restore();
  }

  // 타이밍 타워 (5Hz)
  _tower(race) {
    const order = race.order, me = race.player, n = order.length, max = this.nRows; let list;
    if (n <= max) list = order.slice(); else { const mi = order.indexOf(me); list = [order[0]]; let a = clamp(mi - Math.floor((max - 1) / 2), 1, n - (max - 1)); for (let k = 0; k < max - 1; k++) list.push(order[a + k]); }
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i], c = list[i]; if (!c) { r.r.style.display = 'none'; continue; } r.r.style.display = '';
      let g = ''; let tag = '';
      if (c.pit) tag = 'pit'; else if (race.bestLapCar === c) tag = 'fl';
      if (c.finished) g = c.pos === 1 ? 'FIN' : fmtGap(c.gap); else if (c.pos === 1) g = race.laps < 900 ? 'L' + Math.min(c.lap || 1, race.laps) : '';
      else g = c.lapsDown > 0 ? '+' + c.lapsDown + 'L' : fmtGap(c.gap);
      const key = c.pos + '|' + c.drv.code + '|' + g + '|' + tag + '|' + (c === me);
      if (key === r.key) continue; r.key = key;
      r.p.textContent = c.pos; r.t.style.background = c.tm.c1; r.c.textContent = c.drv.code; r.r.classList.toggle('me', c === me);
      r.g.innerHTML = (tag === 'pit' ? '<span class="tw-x tw-pit">PIT</span>' : tag === 'fl' ? '<span class="tw-x tw-fl">FL</span>' : '') + g;
    }
  }

  _posbox(race) {
    const p = race.player, n = race.cars.length, a = race.order[p.pos - 2], b = race.order[p.pos];
    this.set('pbPos', 'P' + p.pos); this.set('pbOf', '/' + n);
    const gp = (c, g) => c.pit ? 'PIT' : g > 99 ? '--' : g.toFixed(1) + 's';
    this.set('pbAhead', a ? '' : '선두', 'pbA0'); if (a) { const h = `<em>▲</em><b>${a.drv.code}</b>${gp(a, p.interval)}`; if (this._last.pbA1 !== h) { this._last.pbA1 = h; $('pbAhead').innerHTML = h; } } else this._last.pbA1 = null;
    if (b) { const h = `<em>▼</em><b>${b.drv.code}</b>${gp(b, b.interval)}`; if (this._last.pbB1 !== h) { this._last.pbB1 = h; $('pbBehind').innerHTML = h; } } else { this._last.pbB1 = null; $('pbBehind').textContent = ''; }
  }

  _minimap(race) {
    const g = this.mctx, T = this.track; g.clearRect(0, 0, 240, 240); g.drawImage(this.bg, 0, 0);
    const cars = race.cars;
    for (const c of cars) { if (c === race.player) continue; const [px, pz] = this.mp(c.x, c.z); g.fillStyle = c.tm.c1; g.beginPath(); g.arc(px, pz, 4.2, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1; g.stroke(); }
    const p = race.player, [px, pz] = this.mp(p.x, p.z); g.save(); g.translate(px, pz); g.rotate(p.yaw * -1 + Math.PI); g.fillStyle = '#ffd426'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 6); g.lineTo(0, 3); g.lineTo(-6.5, 6); g.closePath(); g.stroke(); g.fill(); g.restore();
  }

  update(dt, race, st) {
    const p = race.player, v = race.veh, T = this.track; this.acc += dt;
    // ----- 계기 -----
    const kmh = Math.round(Math.abs(p.speed) * 3.6); this.set('speed', kmh);
    const gear = v.reversing ? 'R' : (race.phase === 'grid' || kmh < 2 && v.throttle < 0.05 && v.gear <= 1 ? 'N' : v.gear); this.set('gear', gear);
    const rpm = v.rpm, lit = Math.round(clamp((rpm - 8200) / (15000 - 8200), 0, 1) * 15);
    for (let i = 0; i < 15; i++) { const on = i < lit && (lit < 15 || ((st.t * 12) | 0) % 2 === 0); if (this.ledEls[i]._on !== on) { this.ledEls[i]._on = on; this.ledEls[i].classList.toggle('on', on); } }
    $('pThr').style.height = (v.throttle * 100).toFixed(0) + '%'; $('pBrk').style.height = (v.brakeA * 100).toFixed(0) + '%';
    const avail = p.drsAvail && !v.drsOn; this.cls('drsTag', 'tag' + (v.drsOn ? ' open' : avail ? ' avail' : ''));
    $('ersBar').style.width = (v.battery * 100).toFixed(0) + '%'; $('ersBar').parentElement.classList.toggle('on', !!v.ersOn);
    // ----- 타이어/손상 -----
    const tc = $('tcmp'); this.set('tcmp', p.tire); tc.style.borderColor = TIRE_COL[p.tire];
    const w = Math.round(p.wear * 100); this.set('twear', w + '%'); $('twearBar').style.width = w + '%'; $('twearBar').style.background = WEAR_COL(p.wear);
    const dm = Math.round(v.damage * 100); this.set('tdmg', dm + '%'); $('tdmgBar').style.width = dm + '%';
    $('pitReq').classList.toggle('hidden', !p.pitWant && !p.pit); this.set('pitNext', p.nextTire); $('pitNext').style.background = TIRE_COL[p.nextTire]; $('pitNext').style.color = p.nextTire === 'H' || p.nextTire === 'M' ? '#000' : '#fff';
    $('pitlimit').classList.toggle('hidden', !p.pit);
    // ----- 랩 박스 -----
    const showTime = race.phase === 'race' || race.phase === 'finish' || race.phase === 'done';
    const cur = showTime && p.lap >= 1 ? race.t - p.lapStart : 0; this.set('lbCur', fmtTime(cur)); this.set('lbLast', fmtTime(p.lastLap)); this.set('lbBest', fmtTime(p.bestLap));
    const dl = $('lbDelta'); if (st.delta != null && p.lap >= 1 && !p.pit) { const s = (st.delta >= 0 ? '+' : '−') + Math.abs(st.delta).toFixed(2); this.set('lbDelta', s); dl.className = 'lb-delta ' + (st.delta > 0.005 ? 'pos' : st.delta < -0.005 ? 'neg' : ''); } else this.set('lbDelta', '');
    // 섹터 칩: 현재 섹터 표시
    const curSec = p.s < T.sectors[0] ? 0 : p.s < T.sectors[1] ? 1 : 2;
    for (let k = 0; k < 3; k++) { const f = p.secFlag?.[k], t = p.secTimes[k]; const cl = k === curSec && showTime ? 'cur' : t == null ? '' : f === 2 ? 'p' : f === 1 ? 'f' : 'g'; this.cls('sec' + k, cl); }
    // 상단바
    const lap = race.mode === 'ta' ? Math.max(1, p.lap) : Math.min(Math.max(1, p.lap), race.laps);
    const lt = race.mode === 'ta' ? `${lap}` : `${lap} / ${race.laps}`; if (this._last.tbLapT !== lt) { this._last.tbLapT = lt; $('tbLap').innerHTML = `<small>LAP</small><b>${lt}</b>`; }
    const tm = Math.max(0, race.t); this.set('tbMid', `${Math.floor(tm / 60)}:${String(Math.floor(tm % 60)).padStart(2, '0')}`);
    // 5Hz
    if (this.acc > 0.2) { this.acc = 0; if (race.mode !== 'ta') { this._tower(race); this._posbox(race); } }
    this._minimap(race);
  }

  toast(text, kind = '', sub = '', ms = 2600, big = false) {
    const t = document.createElement('div'); t.className = 'toast ' + kind + (big ? ' big' : ''); t.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    this.el.msg.appendChild(t); while (this.el.msg.children.length > 3) this.el.msg.firstChild.remove();
    setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 500);
  }
  radio(from, text, ms = 4800) {
    const d = document.createElement('div'); d.className = 'rd'; d.innerHTML = `<b>${from}</b>${text}`; this.el.radio.appendChild(d); while (this.el.radio.children.length > 2) this.el.radio.firstChild.remove();
    setTimeout(() => d.classList.add('out'), ms); setTimeout(() => d.remove(), ms + 700);
  }
  lights(n) { this.el.lights.classList.toggle('show', n >= 0); this.pods.forEach((p, i) => p.classList.toggle('on', i < n)); }
  score(v, combo, bump) {
    this.set('sbScore', v.toLocaleString('en-US'), 'sbS'); const cb = $('sbCombo'), t = combo > 1 ? '×' + combo : ''; if (this._last.sbC !== t) { this._last.sbC = t; cb.textContent = t; }
    if (bump) { cb.classList.remove('bump'); void cb.offsetWidth; cb.classList.add('bump'); setTimeout(() => cb.classList.remove('bump'), 160); }
  }
  pop(text, kind = '', big = false) {
    const el = document.createElement('div'); el.className = 'pop ' + kind + (big ? ' big' : ''); el.textContent = text; const box = $('pops'); box.appendChild(el);
    while (box.children.length > 4) box.firstChild.remove(); setTimeout(() => el.remove(), 1350);
  }
  prompt(html) { this.el.prompt.innerHTML = html; }

  results(race, best, newRecord, extra) {
    const list = race.results(), me = race.player, tbl = $('resTable'); tbl.innerHTML = '';
    const my = list.find(r => r.car === me);
    $('resTitle').textContent = race.mode === 'ta' ? '타임어택 결과' : my.pos === 1 ? '🏆 우승!' : my.pos <= 3 ? `포디움 · P${my.pos}` : `P${my.pos} 피니시`;
    $('resSub').textContent = `${race.track.def.name} · ${race.mode === 'ta' ? '최고 ' + fmtTime(me.bestLap) : race.laps + '랩'}${newRecord ? ' · 🎉 신기록!' : ''}`;
    const rs = $('resScore'); rs.innerHTML = extra ? `<span class="g g${extra.grade}">${extra.grade}</span><span class="v"><small>SCORE</small><b>${extra.score.toLocaleString('en-US')}</b></span><span class="v"><small>${extra.newBest ? '신기록!' : 'BEST'}</small><b>${extra.best.toLocaleString('en-US')}</b></span><span class="v"><small>OVERTAKES</small><b>${extra.over}</b></span>` : '';
    if (race.mode === 'ta') {
      me.lapTimes.forEach((t, i) => { const d = document.createElement('div'); d.className = 'rr' + (t === me.bestLap ? ' me' : ''); d.innerHTML = `<span class="p">${i + 1}</span><span class="t" style="background:${me.tm.c1}"></span><span class="n">랩 ${i + 1}</span><span class="g">${fmtTime(t)}</span>`; tbl.appendChild(d); });
      return;
    }
    list.forEach(r => {
      const c = r.car, d = document.createElement('div'); d.className = 'rr' + (c === me ? ' me' : '') + (r.pos <= 3 ? ' pod' + r.pos : '');
      const gap = r.pos === 1 ? fmtTime(r.time) : r.gap != null ? fmtGap(r.gap) : r.lapsDown > 0 ? '+' + r.lapsDown + ' LAP' : '—';
      d.innerHTML = `<span class="p">${r.pos}</span><span class="t" style="background:${c.tm.c1}"></span><span class="n">${c.drv.name}<small>${c.tm.short}</small></span><span class="b">${c.bestLap ? (race.bestLapCar === c ? '<span class="fl">● </span>' : '') + fmtTime(c.bestLap) : ''}</span><span class="g">${gap}</span>`;
      tbl.appendChild(d);
    });
    const mine = tbl.querySelector('.me'); if (mine) setTimeout(() => mine.scrollIntoView({ block: 'nearest' }), 50);
  }
}
