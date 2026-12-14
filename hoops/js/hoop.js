// Hoop: glass backboard, rim, padded stanchion, and a simulated cloth net.
import * as THREE from 'three';
import { COURT } from './textures.js';

const RINGS = 6, AROUND = 14, NET_LEN = 0.45;

export class Hoop {
  constructor(scene, style) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const steel = new THREE.MeshStandardMaterial({ color: style.poleColor || 0x1c2433, metalness: 0.75, roughness: 0.35 });
    const pad = new THREE.MeshStandardMaterial({ color: style.padColor || 0x0f1d3a, roughness: 0.8 });

    // backboard glass
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 0.92, thickness: 0.02, transparent: true,
      opacity: 0.35, envMapIntensity: 1.2, side: THREE.DoubleSide,
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.03), glass);
    board.position.set(0, 2.9 + 0.525, COURT.boardZ - 0.015);
    this.group.add(board);
    // board frame & painted target square
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.6, roughness: 0.4 });
    const fr = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMat); m.position.set(x, y, COURT.boardZ - 0.02); this.group.add(m); };
    fr(1.84, 0.04, 0, 2.9 + 1.05); fr(1.84, 0.04, 0, 2.9); fr(0.04, 1.05, -0.9, 3.425); fr(0.04, 1.05, 0.9, 3.425);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ln = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineMat); m.position.set(x, y, COURT.boardZ + 0.002); this.group.add(m); };
    ln(0.59, 0.05, 0, 3.05 + 0.45 - 0.025); ln(0.59, 0.05, 0, 3.07); ln(0.05, 0.45, -0.27, 3.27); ln(0.05, 0.45, 0.27, 3.27);
    // padding under board
    const bp = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.07, 0.09), pad); bp.position.set(0, 2.88, COURT.boardZ - 0.03); this.group.add(bp);

    // rim
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xff5a14, metalness: 0.55, roughness: 0.32, emissive: 0x220800 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(COURT.rimR, 0.0095, 12, 48), rimMat);
    rim.rotation.x = Math.PI / 2; rim.position.set(0, COURT.rimY, 0); rim.castShadow = true;
    this.group.add(rim); this.rim = rim;
    // rim mount bracket
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.16), rimMat); br.position.set(0, COURT.rimY - 0.02, COURT.boardZ + 0.08); this.group.add(br);
    const br2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.02), steel); br2.position.set(0, COURT.rimY - 0.06, COURT.boardZ - 0.04); this.group.add(br2);

    // stanchion
    if (style.stanchion === 'arena') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.0, 2.2), pad); base.position.set(0, 0.5, COURT.baseZ - 2.6); base.castShadow = base.receiveShadow = true; this.group.add(base);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.8, 0.42), pad); col.position.set(0, 2.3, COURT.baseZ - 2.6); col.castShadow = true; this.group.add(col);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 2.6), steel); arm.position.set(0, 3.5, COURT.baseZ - 1.35); arm.rotation.x = -0.12; arm.castShadow = true; this.group.add(arm);
      const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.4), steel); arm2.position.set(0, 2.9, COURT.baseZ - 1.4); arm2.rotation.x = 0.3; this.group.add(arm2);
      const basePad = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.6), new THREE.MeshStandardMaterial({ color: style.accent || 0xc8102e, roughness: 0.7 }));
      basePad.position.set(0, 1.0, COURT.baseZ - 1.5); this.group.add(basePad);
    } else {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.9, 20), steel); pole.position.set(0, 1.95, COURT.baseZ - 1.0); pole.castShadow = true; this.group.add(pole);
      const ext = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.25), steel); ext.position.set(0, 3.42, COURT.baseZ - 0.4); ext.castShadow = true; this.group.add(ext);
      const pp = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.8, 20), pad); pp.position.set(0, 0.9, COURT.baseZ - 1.0); this.group.add(pp);
    }
    this.group.traverse((o) => { if (o.isMesh && o !== board) o.castShadow = true; });

    this.buildNet(style.netColor || 0xf4f4f4);
  }

  buildNet(color) {
    // points[r][a]
    this.pts = []; this.prev = [];
    for (let r = 0; r < RINGS; r++) {
      const t = r / (RINGS - 1);
      const rad = COURT.rimR * (1 - 0.42 * t);
      for (let a = 0; a < AROUND; a++) {
        const ang = (a + (r % 2) * 0.5) / AROUND * Math.PI * 2;
        const p = new THREE.Vector3(Math.cos(ang) * rad, COURT.rimY - t * NET_LEN, Math.sin(ang) * rad);
        this.pts.push(p); this.prev.push(p.clone());
      }
    }
    this.rest = this.pts.map((p) => p.clone());
    // constraints: diamond pattern (each point to two points on next ring)
    this.cons = [];
    for (let r = 0; r < RINGS - 1; r++) for (let a = 0; a < AROUND; a++) {
      const i = r * AROUND + a;
      const j1 = (r + 1) * AROUND + a, j2 = (r + 1) * AROUND + ((a + (r % 2 ? 1 : -1) + AROUND) % AROUND);
      for (const j of [j1, j2]) this.cons.push([i, j, this.rest[i].distanceTo(this.rest[j])]);
    }
    // ring-to-ring horizontal for shape
    for (let r = 1; r < RINGS; r++) for (let a = 0; a < AROUND; a++) {
      const i = r * AROUND + a, j = r * AROUND + (a + 1) % AROUND; this.cons.push([i, j, this.rest[i].distanceTo(this.rest[j]) * 1.02, true]);
    }
    const geo = new THREE.CylinderGeometry(0.0045, 0.0045, 1, 4, 1, true);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const segCount = this.cons.filter((c) => !c[3]).length;
    this.netMesh = new THREE.InstancedMesh(geo, mat, segCount);
    this.netMesh.frustumCulled = false; this.netMesh.castShadow = true;
    this.group.add(this.netMesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0); this._s = new THREE.Vector3();
    this.updateNetMesh();
  }

  // ball: {pos, vel, r}
  stepNet(dt, ball) {
    const g = -9.8 * dt * dt, damp = 0.965;
    for (let i = AROUND; i < this.pts.length; i++) {
      const p = this.pts[i], q = this.prev[i];
      const vx = (p.x - q.x) * damp, vy = (p.y - q.y) * damp, vz = (p.z - q.z) * damp;
      q.copy(p);
      p.x += vx; p.y += vy + g; p.z += vz;
      // spring back to rest shape (nets are stiff-ish)
      const rs = this.rest[i];
      p.x += (rs.x - p.x) * 0.06; p.y += (rs.y - p.y) * 0.04; p.z += (rs.z - p.z) * 0.06;
      if (ball) { // push away from ball
        this._v.subVectors(p, ball.pos); const d = this._v.length(), min = ball.r + 0.01;
        if (d < min && d > 1e-5) { this._v.multiplyScalar((min - d) / d); p.add(this._v); }
      }
    }
    for (let it = 0; it < 3; it++) for (const [i, j, L] of this.cons) {
      const a = this.pts[i], b = this.pts[j];
      this._v.subVectors(b, a); const d = this._v.length(); if (d < 1e-6) continue;
      const diff = (d - L) / d;
      if (i < AROUND) b.addScaledVector(this._v, -diff);
      else if (j < AROUND) a.addScaledVector(this._v, diff);
      else { a.addScaledVector(this._v, diff * 0.5); b.addScaledVector(this._v, -diff * 0.5); }
    }
    this.updateNetMesh();
  }

  swish(strength) { // kick the net downward/outward on a make
    for (let i = AROUND; i < this.pts.length; i++) { const p = this.pts[i]; this.prev[i].set(p.x * (1 - 0.04 * strength), p.y + 0.02 * strength, p.z * (1 - 0.04 * strength)); }
  }

  updateNetMesh() {
    let k = 0;
    for (const c of this.cons) {
      if (c[3]) continue;
      const a = this.pts[c[0]], b = this.pts[c[1]];
      this._v.subVectors(b, a); const len = this._v.length();
      this._q.setFromUnitVectors(this._up, this._v.normalize());
      this._s.set(1, len, 1);
      this._m.compose(a, this._q, this._s);
      this.netMesh.setMatrixAt(k++, this._m);
    }
    this.netMesh.instanceMatrix.needsUpdate = true;
  }
}
