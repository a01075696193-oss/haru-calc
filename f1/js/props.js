// 서킷 소품: 관중석, 나무, 건물, 가로등, 바다, 피트 차고, 아치, 타이어 배리어
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, BRANDS } from './trackmesh.js';
import { TEAMS } from './teams.js';
import { rng, fbm, smooth, clamp, lerp } from './util.js';

const tri = (g) => { g = g.index ? g.toNonIndexed() : g; return g; };
function colorize(g, hex) { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
const prep = (g, hex) => { g = tri(g); g.deleteAttribute('uv'); return colorize(g, hex); };

export function buildProps(world, q, scene) {
  const { track, group, hash, heightAt, E } = world, def = track.def, N = track.N, w = track.w, R = world.R, night = E.night;
  const upd = [];
  const out = new THREE.Group(); out.name = 'props'; group.add(out);
  const dummy = new THREE.Object3D();
  const dist = (x, z) => { const n = hash.nearest(x, z, 2); return n ? n.dist : 999; };

  // ---------- 관중석 ----------
  const crowdTex = canvasTex(512, 256, (g, W, H) => {
    g.fillStyle = '#23252c'; g.fillRect(0, 0, W, H);
    const cols = ['#c9ccd4', '#8a8f9c', '#3a3f4c', '#2a2d36', '#b23b3b', '#3b6bb2', '#d6c25a', '#4a4f5e', '#e8e8ee', '#2f3340'];
    for (let r = 0; r < 26; r++) for (let x = 0; x < W; x += 7) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.globalAlpha = 0.7 + Math.random() * 0.3; g.fillRect(x + Math.random() * 2, r * 10 + 4, 5, 6); g.fillStyle = '#d2a688'; g.fillRect(x + 1 + Math.random() * 2, r * 10, 3, 3); }
    g.globalAlpha = 1;
  }, { repeat: true });
  const standMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.9, side: THREE.DoubleSide, emissive: night ? 0x151822 : 0x000000, emissiveMap: night ? crowdTex : null, emissiveIntensity: 0.5 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb9bcc4, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x4a4d57, roughness: 0.5, metalness: 0.7 });
  const standList = def.stands || [];
  const apex = (a, b) => { let bi = a, bk = 0; for (let i = a; i < b; i++) { const k = Math.abs(track.kap[i % N]); if (k > bk) { bk = k; bi = i; } } return bi % N; };
  const stands = [{ s0: -230, s1: 380, side: 1, roof: true }];
  const c1 = apex(Math.floor(N * 0.05), Math.floor(N * 0.35)), c2 = apex(Math.floor(N * 0.4), Math.floor(N * 0.65)), c3 = apex(Math.floor(N * 0.7), Math.floor(N * 0.93));
  for (const c of [c1, c2, c3]) stands.push({ s0: c * track.ds - 90, s1: c * track.ds + 90, side: -Math.sign(track.kap[c]) || 1, roof: false });
  if (!standList.length) { /* 기본 배치 사용 */ }
  const stepN = 9, treadD = 1.05, riser = 0.95;
  for (const st of stands) {
    const a = Math.round(st.s0 / track.ds), b = Math.round(st.s1 / track.ds), geos = [];
    const make = (ia, ib) => {
      const prof = []; // 바깥으로의 (거리, 높이)
      prof.push([0, 0]); for (let k = 0; k < stepN; k++) { prof.push([k * treadD, (k + 1) * riser]); prof.push([(k + 1) * treadD, (k + 1) * riser]); }
      const n = prof.length, side = st.side;
      const { N: NN, ds } = track, pos = [], uv = [], idx = [];
      for (let i = ia; i <= ib; i++) {
        const ii = ((i % NN) + NN) % NN, d0 = track.wallDist(ii, side), safeD0 = isFinite(d0) ? d0 + 4.5 : w + 14;
        const order = side > 0 ? prof.map((p, k) => [p, k]) : prof.map((p, k) => [p, k]).reverse();
        for (const [[dd, hh], k] of order) {
          const d = side * (safeD0 + dd), y = track.y[ii] + hh - (hh === 0 ? 1 : 0);
          pos.push(track.x[ii] + track.nx[ii] * d, y, track.z[ii] + track.nz[ii] * d); uv.push(k / (n - 1) * 1.0, (i - ia) * ds / 14);
        }
      }
      for (let r = 0; r < ib - ia; r++) for (let k = 0; k < n - 1; k++) { const p = r * n + k, qq = p + n; idx.push(p, qq, p + 1, p + 1, qq, qq + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
    };
    const m = new THREE.Mesh(make(a, b), standMat); m.receiveShadow = true; m.castShadow = true; out.add(m);
    if (st.roof) {   // 지붕 + 기둥
      const roofPos = [], roofIdx = [];
      for (let i = a; i <= b; i += 2) {
        const ii = ((i % N) + N) % N, d0 = track.wallDist(ii, st.side) + 4.5, y = track.y[ii] + stepN * riser + 6.5;
        for (const dd of [-1.5, stepN * treadD + 2]) { const d = st.side * (d0 + dd); roofPos.push(track.x[ii] + track.nx[ii] * d, y + (dd < 0 ? 0 : 1.6), track.z[ii] + track.nz[ii] * d); }
      }
      for (let r = 0; r < (roofPos.length / 6) - 1; r++) { const p = r * 2, qq = p + 2; roofIdx.push(p, qq, p + 1, p + 1, qq, qq + 1); }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3)); rg.setIndex(roofIdx); rg.computeVertexNormals();
      const rm = new THREE.Mesh(rg, roofMat); rm.castShadow = true; out.add(rm);
      const pil = [];
      for (let i = a; i <= b; i += 12) { const ii = ((i % N) + N) % N, d0 = track.wallDist(ii, st.side) + 4.5; for (const dd of [-1.2, stepN * treadD + 1.5]) { const d = st.side * (d0 + dd), h = dd < 0 ? stepN * riser * 0.2 + 6 : stepN * riser + 7.5; const bx = new THREE.BoxGeometry(0.5, h + 2, 0.5); bx.translate(track.x[ii] + track.nx[ii] * d, track.y[ii] + h / 2 - 1, track.z[ii] + track.nz[ii] * d); pil.push(prep(bx, 0x5b5f6a)); } }
      if (pil.length) { const pm = new THREE.Mesh(mergeGeometries(pil), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 })); pm.castShadow = true; out.add(pm); }
    }
  }

  // ---------- 아치 / 배너 ----------
  const arches = [0.2, 0.45, 0.72];
  arches.forEach((f, k) => {
    const s = f * track.L, p = track.pointAt(s, 0), g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = p.hd;
    const wd = Math.max(track.wallDist(Math.round(s / track.ds) % N, 1), w + 3) + 1.5;
    const tex = canvasTex(1024, 128, (c, W, H) => { c.fillStyle = '#0d0f14'; c.fillRect(0, 0, W, H); c.fillStyle = ['#e10600', '#00b8a9', '#ffcc00'][k]; c.fillRect(0, 0, W, 10); c.fillRect(0, H - 10, W, 10); c.fillStyle = '#fff'; c.font = '900 italic 70px "Titillium Web",Arial'; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText(BRANDS[(k * 4 + 1) % 12] + '  ·  ' + BRANDS[(k * 4 + 6) % 12], W / 2, H / 2 + 4); });
    const bn = new THREE.Mesh(new THREE.PlaneGeometry(wd * 2, 3.4), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: true })); bn.position.y = 9.5; g.add(bn);
    const bm = new THREE.Mesh(new THREE.BoxGeometry(wd * 2 + 1, 0.6, 0.6), steelMat); bm.position.y = 11.4; bm.castShadow = true; g.add(bm);
    for (const sx of [-1, 1]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 12, 0.7), steelMat); pl.position.set(sx * wd, 6, 0); pl.castShadow = true; g.add(pl); }
    out.add(g);
  });

  // ---------- 타이어 배리어 ----------
  {
    const cyl = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 10), mats = [0xd01218, 0xf2f2f2, 0x1d1d22, 0x1d6bff];
    const items = [];
    for (const side of [1, -1]) { const flag = side > 0 ? track.grvL : track.grvR; for (let i = 0; i < N; i += 1) if (flag[i] && i % 1 === 0) { const d = track.wallDist(i, side); if (isFinite(d)) items.push([i, side, d]); } }
    const im = new THREE.InstancedMesh(cyl, new THREE.MeshStandardMaterial({ roughness: 0.85 }), items.length * 3); let n = 0; const col = new THREE.Color();
    for (const [i, side, d] of items) {
      for (let r = 0; r < 3; r++) {
        const dd = side * (d - 0.7 - (r % 2) * 0.0), y = track.y[i] + 0.17 + r * 0.34;
        dummy.position.set(track.x[i] + track.nx[i] * dd, y, track.z[i] + track.nz[i] * dd); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); im.setMatrixAt(n, dummy.matrix);
        col.setHex(mats[(Math.floor(i / 22) + r) % 4]); im.setColorAt(n, col); n++;
      }
    }
    im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.castShadow = false; im.receiveShadow = true; out.add(im);
  }

  // ---------- 가로등 / 투광등 ----------
  if (night) {
    const poleG = new THREE.CylinderGeometry(0.11, 0.16, 9.5, 6).translate(0, 4.75, 0);
    const armG = new THREE.BoxGeometry(0.12, 0.12, 3.2).translate(0, 9.5, 1.5);
    const pole = mergeGeometries([prep(poleG, 0x303642), prep(armG, 0x303642)]);
    const heads = [], lampPos = [];
    const spacing = 22;
    for (let i = 0; i < N; i += spacing) for (const side of [1, -1]) {
      const d = track.wallDist(i, side); if (!isFinite(d) || (i / spacing + (side > 0 ? 1 : 0)) % 2 > 0) continue;
      lampPos.push([i, side, d + 1.0]);
    }
    const pm = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.6 }), lampPos.length);
    const hm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.14, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.9, 0.72).multiplyScalar(5), toneMapped: false }), lampPos.length);
    const poolTex = canvasTex(128, 128, (g, W, H) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,226,170,.55)'); gr.addColorStop(0.5, 'rgba(255,214,150,.18)'); gr.addColorStop(1, 'rgba(255,210,140,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); });
    const cone = new THREE.InstancedMesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, fog: false, toneMapped: false, color: 0xaa9a80 }), lampPos.length);
    lampPos.forEach(([i, side, d], k) => {
      const dd = side * d, yaw = Math.atan2(track.tx[i], track.tz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      dummy.position.set(track.x[i] + track.nx[i] * dd, track.y[i], track.z[i] + track.nz[i] * dd); dummy.rotation.set(0, yaw, 0); dummy.updateMatrix(); pm.setMatrixAt(k, dummy.matrix);
      const base = dummy.matrix.clone(); const hx = new THREE.Vector3(0, 9.45, 2.9).applyMatrix4(base); dummy.position.copy(hx); dummy.updateMatrix(); hm.setMatrixAt(k, dummy.matrix);
      const gx = track.x[i] + track.nx[i] * side * (d - 7), gz = track.z[i] + track.nz[i] * side * (d - 7); dummy.position.set(gx, track.y[i] + 0.05, gz); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); cone.setMatrixAt(k, dummy.matrix);
    });
    out.add(pm, hm, cone);
  }

  // ---------- 건물 (시가지 + 스카이라인) ----------
  const facade = canvasTex(256, 512, (g, W, H) => {
    g.fillStyle = night ? '#0d111b' : '#aeb7c4'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
      const lit = Math.random() < (night ? 0.42 : 0.5), hue = Math.random();
      g.fillStyle = night ? (lit ? (hue < 0.6 ? '#ffd9a0' : hue < 0.85 ? '#a8d4ff' : '#ff9ad0') : '#151a28') : (lit ? '#5b7aa0' : '#8397b3');
      g.fillRect(x * 32 + 6, y * 32 + 7, 20, 18);
    }
  }, { repeat: true });
  const facEmis = night ? canvasTex(256, 512, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.drawImage(facade.image, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, W, H); }, { repeat: true }) : null;
  const bMat = new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.55, metalness: 0.2, emissive: night ? 0xffffff : 0x000000, emissiveMap: facEmis, emissiveIntensity: night ? 1.15 : 0 });
  const bgeo = [], placeBox = (x, z, wd, dp, h, rot, tone) => {
    const g = new THREE.BoxGeometry(wd, h, dp); const uvA = g.attributes.uv, nrm = g.attributes.normal, off = R();
    for (let i = 0; i < uvA.count; i++) { const ny = Math.abs(nrm.getY(i)); const isX = Math.abs(nrm.getX(i)) > 0.5; const wu = isX ? dp : wd; uvA.setXY(i, uvA.getX(i) * wu / 9 + off, ny > 0.5 ? 0.99 : uvA.getY(i) * h / 9); }
    g.rotateY(rot); g.translate(x, heightAt(x, z) + h / 2 - 2, z); colorize(g, tone); bgeo.push(g);
  };
  const tones = [0xffffff, 0xd9e0ec, 0xc7cfdd, 0xeadfd2, 0xf3f3f3];
  if (E.kind === 'city' || E.kind === 'coast') {
    const lim = E.kind === 'city' ? 150 : 14;
    let tries = 0, placed = 0;
    while (placed < lim && tries++ < 6000) {
      const i = Math.floor(R() * N), side = R() < 0.5 ? 1 : -1; if (side < 0 && track.inPitZone(i * track.ds, 80)) continue;
      const wd0 = track.wallDist(i, side); if (!isFinite(wd0)) continue;
      const off = (E.kind === 'city' ? 8 : 60) + R() * (E.kind === 'city' ? 45 : 200), bw = 16 + R() * 26, bd = 16 + R() * 26, h = E.kind === 'city' ? 22 + Math.pow(R(), 2.2) * 110 : 18 + R() * 30;
      const d = side * (wd0 + off + bw * 0.7), x = track.x[i] + track.nx[i] * d, z = track.z[i] + track.nz[i] * d;
      let ok = true; for (const [ox, oz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { if (dist(x + ox * bw * 0.7, z + oz * bd * 0.7) < w + 9) { ok = false; break; } }
      if (ok && dist(x, z) < w + 12) ok = false; if (E.kind === 'coast' && heightAt(x, z) < 1.5) ok = false;
      if (!ok) continue; placeBox(x, z, bw, bd, h, Math.atan2(track.tx[i], track.tz[i]), tones[(R() * tones.length) | 0]); placed++;
    }
  }
  if (E.kind === 'city') {   // 원경 스카이라인
    const cx = world.cx, cz = world.cz;
    for (let k = 0; k < 190; k++) { const a = R() * Math.PI * 2, r = 700 + R() * 1100, x = cx + Math.cos(a) * r * 1.2, z = cz + Math.sin(a) * r, bw = 30 + R() * 60, h = 60 + Math.pow(R(), 2) * 280; if (dist(x, z) < 120) continue; placeBox(x, z, bw, bw * (0.7 + R() * 0.6), h, R() * 3, tones[(R() * tones.length) | 0]); }
  }
  if (bgeo.length) { const bm = new THREE.Mesh(mergeGeometries(bgeo), bMat); bm.castShadow = false; bm.receiveShadow = true; out.add(bm); }
  // 네온 간판
  if (E.kind === 'city') {
    const texts = [['HARU', '#ff2d6f'], ['NEON GP', '#35e0ff'], ['FUJIMA', '#ffd43b'], ['AEROX', '#8f6bff'], ['VOLT', '#7dff6b'], ['NOVA', '#ff8a2d']];
    for (let k = 0; k < 18; k++) {
      let ok = false, x = 0, z = 0, i = 0, side = 1, tries = 0;
      while (!ok && tries++ < 200) { i = Math.floor(R() * N); side = R() < 0.5 ? 1 : -1; const wd0 = track.wallDist(i, side); if (!isFinite(wd0)) continue; const d = side * (wd0 + 6 + R() * 6); x = track.x[i] + track.nx[i] * d; z = track.z[i] + track.nz[i] * d; ok = dist(x, z) > w + 6; }
      const [tx, cl] = texts[k % texts.length]; const tex = canvasTex(512, 160, (g, W, H) => { g.fillStyle = '#05060a'; g.fillRect(0, 0, W, H); g.strokeStyle = cl; g.lineWidth = 8; g.strokeRect(8, 8, W - 16, H - 16); g.fillStyle = cl; g.shadowColor = cl; g.shadowBlur = 24; g.font = '900 italic 92px "Titillium Web",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tx, W / 2, H / 2 + 6); });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.4), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(2.2, 2.2, 2.2) })); const gy = heightAt(x, z);
      m.position.set(x, gy + 6 + R() * 18, z); m.rotation.y = Math.atan2(-track.nx[i] * side, -track.nz[i] * side); out.add(m);
      const pl = new THREE.Mesh(new THREE.BoxGeometry(0.4, m.position.y - gy + 2, 0.4), steelMat); pl.position.set(x, gy + (m.position.y - gy) / 2 - 1, z); out.add(pl);
    }
  }

  // ---------- 나무 / 야자 ----------
  const treeCount = Math.round((E.trees || 0) * q.treeMul);
  if (treeCount > 0 && E.kind !== 'city') {
    const pine = mergeGeometries([prep(new THREE.CylinderGeometry(0.35, 0.5, 3, 6).translate(0, 1.5, 0), 0x5b4128), prep(new THREE.ConeGeometry(3.4, 6, 8).translate(0, 5.4, 0), 0x2f5a2a), prep(new THREE.ConeGeometry(2.7, 5, 8).translate(0, 8.4, 0), 0x336631), prep(new THREE.ConeGeometry(1.8, 4.2, 8).translate(0, 11.4, 0), 0x3a7436)]);
    const broadBlob = new THREE.IcosahedronGeometry(3.8, 1); { const p = broadBlob.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.82 + 0.3 * Math.sin(p.getX(i) * 1.7 + p.getY(i) * 2.3 + p.getZ(i) * 1.1); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.9, p.getZ(i) * k); } broadBlob.computeVertexNormals(); }
    const broad = mergeGeometries([prep(new THREE.CylinderGeometry(0.4, 0.6, 4.6, 6).translate(0, 2.3, 0), 0x5a432b), prep(broadBlob.translate(0, 7.4, 0), 0x6fa044)]);
    const palmParts = [prep(new THREE.CylinderGeometry(0.22, 0.34, 9, 6).translate(0, 4.5, 0), 0x8a6a45)];
    for (let k = 0; k < 8; k++) { const f = new THREE.PlaneGeometry(1.5, 5.6, 1, 4); const p = f.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 2.8; p.setXYZ(i, p.getX(i) * (1 - y / 7), y * 0.9 - 0.0, -y * y * 0.07); } f.rotateX(Math.PI / 2 - 0.35); f.rotateY(k / 8 * Math.PI * 2); f.translate(0, 9.1, 0); palmParts.push(prep(f, 0x3f7a35)); }
    const palm = mergeGeometries(palmParts);
    const types = E.kind === 'coast' ? [[palm, 1]] : [[pine, 0.6], [broad, 0.4]];
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    const ims = types.map(([g]) => new THREE.InstancedMesh(g, treeMat, treeCount)), cnt = types.map(() => 0);
    let tries = 0, got = 0; const col = new THREE.Color();
    while (got < treeCount && tries++ < treeCount * 14) {
      const i = Math.floor(R() * N), side = R() < 0.5 ? 1 : -1, wd0 = track.wallDist(i, side); const base = isFinite(wd0) ? wd0 : w + 30;
      const off = 6 + Math.pow(R(), 1.5) * (E.kind === 'coast' ? 110 : 320), d = side * (base + off), jx = (R() - 0.5) * 60;
      const x = track.x[i] + track.nx[i] * d + track.tx[i] * jx, z = track.z[i] + track.nz[i] * d + track.tz[i] * jx, dd = dist(x, z);
      if (dd < w + 24) continue; const hgt = heightAt(x, z); if (E.kind === 'coast' && hgt < 1.2) continue; if (fbm(x / 160, z / 160, 2, 41) < (E.kind === 'coast' ? 0.3 : 0.42)) continue;
      let ti = 0; if (types.length > 1) ti = R() < types[0][1] ? 0 : 1;
      const sc = 0.75 + R() * 0.8; dummy.position.set(x, hgt - 0.2, z); dummy.rotation.set((R() - 0.5) * 0.08, R() * 6.28, (R() - 0.5) * (E.kind === 'coast' ? 0.25 : 0.08)); dummy.scale.set(sc, sc * (0.9 + R() * 0.4), sc); dummy.updateMatrix();
      ims[ti].setMatrixAt(cnt[ti]++, dummy.matrix); col.setHSL(0.27 + (R() - 0.5) * 0.06, 0.2 + R() * 0.2, 0.5 + R() * 0.25); ims[ti].setColorAt(cnt[ti] - 1, E.kind === 'coast' ? col.setHSL(0.26, 0.3, 0.8) : col); got++;
    }
    ims.forEach((im, k) => { im.count = cnt[k]; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.castShadow = false; im.receiveShadow = false; out.add(im); });
  }

  // ---------- 바다 ----------
  if (E.kind === 'coast') {
    const nTex = canvasTex(256, 256, (g, W, H) => {
      const img = g.createImageData(W, H), hmap = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) hmap[y * W + x] = fbm(x / 22, y / 22, 3, 5) + fbm(x / 7, y / 7, 2, 8) * 0.35;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = hmap[y * W + (x - 1 + W) % W], r2 = hmap[y * W + (x + 1) % W], u = hmap[((y - 1 + H) % H) * W + x], d = hmap[((y + 1) % H) * W + x]; const nx = (l - r2) * 4, ny = (u - d) * 4, nz = 1, ln = Math.hypot(nx, ny, nz), o = (y * W + x) * 4; img.data[o] = (nx / ln * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / ln * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / ln * 0.5 + 0.5) * 255; img.data[o + 3] = 255; }
      g.putImageData(img, 0, 0);
    }, { repeat: true, srgb: false });
    nTex.repeat.set(70, 70);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0a566f, roughness: 0.06, metalness: 0.2, normalMap: nTex, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 1.5 }));
    sea.position.set(world.cx, -0.25, world.cz); out.add(sea);
    upd.push((dt, t) => { nTex.offset.set(t * 0.004, t * 0.0027); });
  }

  // ---------- 피트 차고 ----------
  {
    const P = track.pit, dIn = -(P.offset * -1 + P.width / 2 + 1.2), g = [], frontG = [];
    TEAMS.forEach((tm, k) => {
      const s0 = P.boxS[k] - 13.5, p = track.pointAt(P.boxS[k], 0), grp = new THREE.Group(); grp.position.set(p.x, p.y, p.z); grp.rotation.y = p.hd;
      const dep = 13, hgt = 5.2, xo = -(Math.abs(P.offset) + P.width / 2 + 1.2);   // 레인 바깥쪽 시작 (오른쪽, x'=-d)
      // 로컬: 차량 기준 x 왼쪽 + → 피트는 오른쪽(-)이므로 xo 음수
      const body = new THREE.Mesh(new THREE.BoxGeometry(dep, hgt, 27), new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.6 })); body.position.set(xo - dep / 2, hgt / 2, 0); body.castShadow = true; body.receiveShadow = true; grp.add(body);
      const sign = canvasTex(512, 128, (c, W, H) => { c.fillStyle = tm.c1; c.fillRect(0, 0, W, H); c.fillStyle = tm.c2; c.fillRect(0, H - 16, W, 16); c.fillStyle = tm.text || (tm.c1 === '#ffffff' ? '#000' : '#fff'); c.font = '900 italic 64px "Titillium Web",Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(tm.name.toUpperCase(), W / 2, H / 2 - 4); });
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(22, 5.5), new THREE.MeshBasicMaterial({ map: sign })); sg.position.set(xo + 0.06, hgt - 1.1, 0); sg.rotation.y = Math.PI / 2; grp.add(sg);
      const doorTex = canvasTex(256, 128, (c, W, H) => { const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0a0b0e'); gr.addColorStop(1, '#1c1f27'); c.fillStyle = gr; c.fillRect(0, 0, W, H); c.fillStyle = tm.c1; c.globalAlpha = 0.5; c.fillRect(0, H - 26, W, 5); c.globalAlpha = 1; c.fillStyle = night ? 'rgba(255,240,210,.7)' : 'rgba(255,255,255,.14)'; c.fillRect(0, 10, W, 4); });
      for (const zz of [-6.5, 6.5]) { const dr = new THREE.Mesh(new THREE.PlaneGeometry(11, 3.4), new THREE.MeshBasicMaterial({ map: doorTex })); dr.position.set(xo + 0.08, 1.7, zz); dr.rotation.y = Math.PI / 2; grp.add(dr); }
      out.add(grp);
    });
    // 피트 월 위 모니터 갠트리
    const items = [];
    for (let k = 0; k < 10; k++) { const p = track.pointAt(P.boxS[k], -(w + 2.4)); items.push(p); }
    const monG = new THREE.BoxGeometry(0.2, 1.6, 2.2).translate(0, 1.4, 0), im = new THREE.InstancedMesh(monG, new THREE.MeshStandardMaterial({ color: 0x15171c, emissive: 0x1b4a7a, emissiveIntensity: 0.9 }), items.length);
    items.forEach((p, k) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.hd, 0); dummy.updateMatrix(); im.setMatrixAt(k, dummy.matrix); }); out.add(im);
    // 피트 레인 가이드 라인 / 속도 제한 표시
    const lim = canvasTex(256, 256, (c, W, H) => { c.clearRect(0, 0, W, H); c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.arc(128, 128, 118, 0, 7); c.fill(); c.fillStyle = '#d01218'; c.beginPath(); c.arc(128, 128, 100, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(128, 128, 76, 0, 7); c.fill(); c.fillStyle = '#111'; c.font = '900 92px "Titillium Web",Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('80', 128, 136); });
    const lp = track.pointAt(P.inS + P.blend + 20, P.offset);
    const lm = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: lim, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })); lm.rotation.y = lp.hd + Math.PI; lm.position.set(lp.x, lp.y + 0.04, lp.z); lm.renderOrder = 2; out.add(lm);
  }

  world.props = out;
  world.updateProps = (dt, t) => { for (const f of upd) f(dt, t); };
  return out;
}
