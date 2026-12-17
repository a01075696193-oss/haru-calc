// 메뉴 UI: 서킷/팀/레이스 설정. 설정은 localStorage 에 저장
import { TEAMS } from './teams.js';
import { TRACK_DEFS } from './trackdefs.js';
import { fmtTime } from './util.js';

const KEY = 'haruGP.settings.v1', BEST = 'haruGP.best.v1', SCORE = 'haruGP.score.v1';
export const DEFAULTS = { mode: 'gp', track: 0, team: 0, driver: 0, laps: 5, diff: 'pro', weather: 'dry', tire: 'M', startPos: 10, ctl: 'pro', tsens: 1, tc: 0.82, abs: true, auto: true, line: false, steer: true, gfx: 'auto', vol: 80 };

export const loadBest = () => { try { return JSON.parse(localStorage.getItem(BEST) || '{}'); } catch (e) { return {}; } };
export const saveBest = (b) => { try { localStorage.setItem(BEST, JSON.stringify(b)); } catch (e) { /* 무시 */ } };

export class Menu {
  constructor(tracks, onChange, onStart) {
    this.tracks = tracks; this.onChange = onChange; this.onStart = onStart;
    this.coarse = matchMedia('(pointer:coarse)').matches; this.scores = {}; try { this.scores = JSON.parse(localStorage.getItem(SCORE) || '{}'); } catch (e) { /* 무시 */ }
    this.s = { ...DEFAULTS, ctl: this.coarse ? 'easy' : 'pro', laps: this.coarse ? 3 : DEFAULTS.laps }; try { Object.assign(this.s, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* 무시 */ }
    if (this.s.track >= tracks.length) this.s.track = 0; if (this.s.team >= TEAMS.length) this.s.team = 0;
    this.panel = document.getElementById('menuPanel'); this.info = document.getElementById('menuInfo'); this.best = loadBest();
    this.build(); document.getElementById('btnStart').onclick = () => { this.save(); this.onStart(this.s); };
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch (e) { /* 무시 */ } }
  set(k, v) { this.s[k] = v; this.save(); this.refresh(); this.onChange(this.s, k); }

  seg(key, opts, cls = '') {
    const d = document.createElement('div'); d.className = 'seg ' + cls;
    opts.forEach(([v, label, color]) => { const b = document.createElement('button'); b.textContent = label; b.dataset.v = v; if (color) b.dataset.c = color; b.onclick = () => this.set(key, typeof this.s[key] === 'number' && !isNaN(+v) ? +v : v); d.appendChild(b); });
    d.dataset.key = key; return d;
  }
  sec(title, ...nodes) { const s = document.createElement('div'); s.className = 'sec'; const t = document.createElement('div'); t.className = 'sec-t'; t.textContent = title; s.appendChild(t); nodes.forEach(n => s.appendChild(n)); this.panel.appendChild(s); return s; }
  toggle(key, label) { const b = document.createElement('button'); b.className = 'tg'; b.dataset.key = key; b.innerHTML = `<span>${label}</span><i></i>`; b.onclick = () => this.set(key, !this.s[key]); return b; }

  build() {
    const P = this.panel; P.innerHTML = '';
    this.sec('모드', this.seg('mode', [['gp', '그랑프리'], ['ta', '타임어택']]));
    // 서킷 카드
    const tr = document.createElement('div'); tr.className = 'tracks'; this.tcards = [];
    this.tracks.forEach((T, i) => {
      const b = document.createElement('button'); b.className = 'tcard'; const cv = document.createElement('canvas'); cv.width = 150; cv.height = 120; this.drawThumb(cv, T, TRACK_DEFS[i]);
      b.appendChild(cv); b.insertAdjacentHTML('beforeend', `<b>${TRACK_DEFS[i].ko}</b><span>${(T.L / 1000).toFixed(2)} km${TRACK_DEFS[i].env.night ? ' · 야간' : ''}</span><em></em>`);
      b.onclick = () => this.set('track', i); tr.appendChild(b); this.tcards.push(b);
    });
    this.sec('서킷', tr);
    // 팀
    const row = document.createElement('div'); row.className = 'teamrow';
    const prev = document.createElement('button'); prev.className = 'arrow'; prev.textContent = '◀'; prev.onclick = () => { this.s.driver = 0; this.set('team', (this.s.team + TEAMS.length - 1) % TEAMS.length); };
    const next = document.createElement('button'); next.className = 'arrow'; next.textContent = '▶'; next.onclick = () => { this.s.driver = 0; this.set('team', (this.s.team + 1) % TEAMS.length); };
    this.teamName = document.createElement('div'); this.teamName.className = 'teamname'; row.append(prev, this.teamName, next);
    this.drv = document.createElement('div'); this.drv.className = 'drvrow'; this.sec('팀 · 드라이버', row, this.drv);
    // 조작 방식 (모바일 기본: 쉬움)
    this.ctlHint = document.createElement('div'); this.ctlHint.className = 'ctl-hint';
    this.sec('조작 방식', this.seg('ctl', [['easy', '쉬움'], ['normal', '보통'], ['pro', '프로']]), this.ctlHint);
    this.lapsSec = this.sec('랩 수', this.seg('laps', [[3, '3'], [5, '5'], [10, '10'], [20, '20']]));
    // 상세 설정 (모바일에서는 접어둠)
    let adv = null; if (this.coarse) { adv = document.createElement('button'); adv.id = 'advBtn'; adv.textContent = '상세 설정 ▾'; P.appendChild(adv); }
    const first = P.children.length, add = [];
    add.push(this.sec('난이도', this.seg('diff', [['rookie', '루키'], ['pro', '프로'], ['legend', '레전드']])));
    add.push(this.sec('날씨', this.seg('weather', [['dry', '☀ 맑음'], ['rain', '🌧 비'], ['mixed', '⛅ 변덕']])));
    const sl = document.createElement('div'); sl.className = 'slider'; sl.innerHTML = '<input type="range" min="1" max="20" step="1"><b></b>'; const inp = sl.querySelector('input');
    inp.oninput = () => { this.s.startPos = +inp.value; sl.querySelector('b').textContent = 'P' + inp.value; this.save(); }; this.posSlider = sl; this.posInp = inp;
    const a = document.createElement('div'); a.appendChild(this.seg('tire', [['S', 'S 소프트'], ['M', 'M 미디엄'], ['H', 'H 하드']], 'tires')); const b2 = document.createElement('div'); b2.appendChild(sl);
    this.tireSec = this.sec('출발 타이어 (맑음)', a); this.posSec = this.sec('그리드 위치', b2); add.push(this.tireSec, this.posSec);
    const tg = document.createElement('div'); tg.className = 'toggles';
    tg.append(this.toggle('auto', '자동 기어'), this.toggle('abs', 'ABS'), this.toggle('steer', '조향 보조'), this.toggle('line', '레이싱 라인'));
    add.push(this.sec('주행 보조', this.seg('tc', [[0, 'TC 끔'], [0.55, 'TC 약'], [0.82, 'TC 강']]), tg));
    if (this.coarse) add.push(this.sec('터치 조향 감도', this.seg('tsens', [[0.8, '낮음'], [1, '보통'], [1.25, '높음']])));
    add.push(this.sec('그래픽 · 소리', this.seg('gfx', [['auto', '자동'], ['low', '낮음'], ['mid', '중간'], ['high', '높음']])));
    const vs = document.createElement('div'); vs.className = 'slider'; vs.style.marginTop = '8px'; vs.innerHTML = '<span style="font-size:13px;color:#9aa3b5">볼륨</span><input type="range" min="0" max="100" step="5"><b></b>'; const vi = vs.querySelector('input');
    vi.oninput = () => { this.s.vol = +vi.value; vs.querySelector('b').textContent = vi.value; this.save(); this.onChange(this.s, 'vol'); }; this.vi = vi; this.vs = vs; P.lastChild.appendChild(vs);
    if (adv) { add.forEach(e => e.classList.add('adv', 'closed')); adv.onclick = () => { const open = add[0].classList.contains('closed'); add.forEach(e => e.classList.toggle('closed', !open)); adv.textContent = open ? '상세 설정 ▴' : '상세 설정 ▾'; if (open) setTimeout(() => adv.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30); }; }
    this.refresh();
  }

  drawThumb(cv, T, def) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, N = T.N; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < N; i++) { a = Math.min(a, T.x[i]); b = Math.max(b, T.x[i]); c = Math.min(c, T.z[i]); d = Math.max(d, T.z[i]); }
    const sc = Math.min((W - 18) / (b - a), (H - 18) / (d - c)), ox = (W - (b - a) * sc) / 2, oz = (H - (d - c) * sc) / 2;
    const P = (i) => [ox + (T.x[i % N] - a) * sc, H - (oz + (T.z[i % N] - c) * sc)];
    g.lineJoin = g.lineCap = 'round';
    const path = () => { g.beginPath(); for (let i = 0; i <= N; i += 4) { const [x, y] = P(i); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); };
    path(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 8; g.stroke(); path(); g.strokeStyle = '#e9ecf3'; g.lineWidth = 4.5; g.stroke(); path(); g.strokeStyle = '#242836'; g.lineWidth = 2.4; g.stroke();
    const [sx, sy] = P(0); g.fillStyle = '#e8132b'; g.beginPath(); g.arc(sx, sy, 4, 0, 6.3); g.fill();
  }

  refresh() {
    const s = this.s;
    this.panel.querySelectorAll('.seg').forEach(seg => { const k = seg.dataset.key; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(s[k]) === b.dataset.v)); });
    this.panel.querySelectorAll('.tg').forEach(t => t.classList.toggle('on', !!s[t.dataset.key]));
    this.tcards.forEach((c, i) => { c.classList.toggle('on', s.track === i); const bt = this.best[i + (s.mode === 'ta' ? 't' : 'g')]; c.querySelector('em').textContent = bt ? '★ ' + fmtTime(bt) : ''; });
    this.ctlHint.textContent = { easy: '가속·브레이크·DRS·피트가 자동 — 조향과 부스트에만 집중!', normal: '가속은 자동, 브레이크는 직접 (BRAKE 버튼)', pro: '가속·브레이크·DRS·피트 전부 직접 조작' }[s.ctl] || '';
    const tm = TEAMS[s.team]; this.panel.style.setProperty('--tc', tm.c1); this.info.style.setProperty('--tc', tm.c1); this.teamName.style.setProperty('--tc', tm.c1);
    this.teamName.innerHTML = `<b>${tm.name}</b><span>${tm.sponsor} · 전력 ${'★'.repeat(Math.max(1, Math.round((tm.pace - 0.93) / 0.012)))}</span>`;
    this.drv.innerHTML = ''; this.drv.style.setProperty('--tc', tm.c1);
    tm.drivers.forEach((d, i) => { const b = document.createElement('button'); b.className = i === s.driver ? 'on' : ''; b.innerHTML = `#${d.num} ${d.name}<small>${d.code}</small>`; b.onclick = () => this.set('driver', i); this.drv.appendChild(b); });
    const ta = s.mode === 'ta'; this.lapsSec.style.display = ta ? 'none' : ''; this.posSec.style.display = ta ? 'none' : '';
    this.tireSec.style.display = s.weather === 'dry' ? '' : 'none';
    this.posInp.value = s.startPos; this.posSlider.querySelector('b').textContent = 'P' + s.startPos; this.vi.value = s.vol; this.vs.querySelector('b').textContent = s.vol;
    const drv = tm.drivers[s.driver], sc = (tm.pace - 0.94) / 0.06;
    const bar = (n, v) => `<div class="stat">${n}<div class="bar"><i style="width:${Math.round(clamp01(v) * 100)}%"></i></div></div>`;
    this.info.innerHTML = `<div class="mi-team">${tm.name.toUpperCase()}</div><div class="mi-name">${drv.name}</div><div class="mi-num">${drv.num}</div>${bar('파워', 0.5 + sc * 0.5)}${bar('다운포스', 0.45 + sc * 0.5)}${bar('그립', 0.55 + sc * 0.4)}`;
  }
  recordScore(score) {
    const k = this.bestKey(), prev = this.scores[k] || 0, isNew = score > prev; if (isNew) { this.scores[k] = score; try { localStorage.setItem(SCORE, JSON.stringify(this.scores)); } catch (e) { /* 무시 */ } }
    return { best: Math.max(prev, score), isNew, prev };
  }
  bestKey() { return this.s.track + (this.s.mode === 'ta' ? 't' : 'g'); }
  recordBest(time) { const k = this.bestKey(); if (!this.best[k] || time < this.best[k]) { this.best[k] = time; saveBest(this.best); this.refresh(); return true; } return false; }
}
const clamp01 = (v) => Math.max(0.05, Math.min(1, v));
