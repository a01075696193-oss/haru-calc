// Character visuals: skinned model + animation clips + procedural layer (IK hands on the ball,
// shooting/dunking/stealing/falling poses). Works with any humanoid rig (Meshy / Mixamo naming).
import * as THREE from 'three';
import { clone as skClone } from '../vendor/jsm/utils/SkeletonUtils.js';

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

const BONE_KEYS = {
  hips: ['hips', 'pelvis'], spine: ['spine'], spine1: ['spine1', 'spine01'], spine2: ['spine2', 'spine02', 'chest'],
  neck: ['neck'], head: ['head'],
  lShoulder: ['leftshoulder', 'lshoulder', 'shoulderl', 'leftclavicle'], lArm: ['leftarm', 'leftupperarm', 'larm', 'upperarml'], lFore: ['leftforearm', 'leftlowerarm', 'lforearm', 'forearml'], lHand: ['lefthand', 'lhand', 'handl'],
  rShoulder: ['rightshoulder', 'rshoulder', 'shoulderr', 'rightclavicle'], rArm: ['rightarm', 'rightupperarm', 'rarm', 'upperarmr'], rFore: ['rightforearm', 'rightlowerarm', 'rforearm', 'forearmr'], rHand: ['righthand', 'rhand', 'handr'],
  lUpLeg: ['leftupleg', 'leftthigh', 'leftupperleg', 'thighl'], lLeg: ['leftleg', 'leftcalf', 'leftlowerleg', 'calfl', 'leftshin'], lFoot: ['leftfoot', 'footl'],
  rUpLeg: ['rightupleg', 'rightthigh', 'rightupperleg', 'thighr'], rLeg: ['rightleg', 'rightcalf', 'rightlowerleg', 'calfr', 'rightshin'], rFoot: ['rightfoot', 'footr'],
};

function norm(n) { return n.toLowerCase().replace(/mixamorig[:_]?/, '').replace(/[^a-z0-9]/g, ''); }

export function findBones(root) {
  const all = {}; root.traverse((o) => { if (o.isBone) all[norm(o.name)] = o; });
  const out = {};
  for (const [k, names] of Object.entries(BONE_KEYS)) { for (const n of names) if (all[n]) { out[k] = all[n]; break; } }
  return out;
}

// rotate bone by a world-space quaternion (keeps rig-local axes irrelevant)
function rotateWorld(bone, qWorld, weight = 1) {
  if (!bone) return;
  if (weight < 1) qWorld = _q3.identity().slerp(qWorld, weight);
  bone.parent.getWorldQuaternion(_q1);
  _q2.copy(_q1).invert().multiply(qWorld).multiply(_q1);
  bone.quaternion.premultiply(_q2);
  bone.updateMatrixWorld(true);
}
function rotAxis(bone, axis, ang, weight = 1) { if (!bone || !ang) return; rotateWorld(bone, new THREE.Quaternion().setFromAxisAngle(axis, ang), weight); }

// aim bone so the direction (bone -> child) points along dir (world)
function aimBone(bone, child, dir, weight = 1) {
  if (!bone || !child) return;
  bone.getWorldPosition(_v1); child.getWorldPosition(_v2);
  const cur = _v2.sub(_v1).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(cur, _v3.copy(dir).normalize());
  rotateWorld(bone, q, weight);
}

// two-bone IK: upper -> lower -> end reaches target, elbow bends toward pole
function solveIK(upper, lower, end, target, pole, weight = 1) {
  if (!upper || !lower || !end || weight <= 0) return;
  const a = upper.getWorldPosition(new THREE.Vector3()), b = lower.getWorldPosition(new THREE.Vector3()), c = end.getWorldPosition(new THREE.Vector3());
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const t = target.clone();
  const toT = t.clone().sub(a); let d = toT.length();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  toT.normalize();
  // elbow position
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const poleDir = pole.clone().sub(a); poleDir.sub(toT.clone().multiplyScalar(poleDir.dot(toT))).normalize();
  const elbow = a.clone().add(toT.clone().multiplyScalar(cosA * l1)).add(poleDir.multiplyScalar(sinA * l1));
  aimBone(upper, lower, elbow.sub(a), weight);
  const b2 = lower.getWorldPosition(new THREE.Vector3());
  const goal = a.clone().add(toT.multiplyScalar(d));
  aimBone(lower, end, goal.sub(b2), weight);
}

function stripRootMotion(clip, hipsName) {
  clip.tracks = clip.tracks.filter((t) => !(t.name.endsWith('.position') && !t.name.startsWith(hipsName + '.')));
  for (const t of clip.tracks) {
    if (t.name === hipsName + '.position') {
      const v = t.values; const x0 = v[0], z0 = v[2];
      for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
    }
  }
  return clip;
}

export class Character {
  // template: {scene, animations, clipMap, height, jerseyMap?}
  constructor(template, opts = {}) {
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.model = skClone(template.scene);
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        if (o.material) {
          o.material = o.material.clone();
          if (opts.tint && opts.tint !== '#ffffff' && o.material.color) o.material.color.multiply(new THREE.Color(opts.tint));
          if (opts.maps) {
            if (opts.maps.base) o.material.map = opts.maps.base;
            if (opts.maps.normal && o.material.normalMap) o.material.normalMap = opts.maps.normal;
            if (opts.maps.mr) { if (o.material.roughnessMap) o.material.roughnessMap = opts.maps.mr; if (o.material.metalnessMap) o.material.metalnessMap = opts.maps.mr; }
          }
          o.material.envMapIntensity = 0.6;
        }
      }
    });
    // scale to target height
    this.model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    const h = box.max.y - box.min.y;
    const s = (opts.height || 1.96) / h;
    this.model.scale.setScalar(s * this.model.scale.x);
    this.model.position.y -= box.min.y * s;
    if (template.yaw) this.model.rotation.y = template.yaw;
    this.root.add(this.model);
    this.bones = findBones(this.model);
    this.hipsBase = this.bones.hips ? this.bones.hips.position.clone() : null;

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    const hipsName = this.bones.hips ? this.bones.hips.name : 'Hips';
    for (const [key, clip] of Object.entries(template.clips || {})) {
      const c = stripRootMotion(clip.clone(), hipsName);
      const a = this.mixer.clipAction(c); a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.actions[key] = a;
    }
    this.oneShot = null;
    this.phase = 0;
    this.lean = 0; this.crouch = 0; this.armsOut = 0;
    this.prevYaw = 0;
  }

  has(k) { return !!this.actions[k]; }
  meta(k) { return (this.actions[k] && this.actions[k].getClip().userData) || {}; }

  // game time inside an action -> clip time (piecewise linear through manifest keys)
  clipTime(k, t, dur) {
    const a = this.actions[k], clip = a.getClip(), keys = this.meta(k).keys;
    if (!keys) return Math.min(clip.duration - 1e-3, t * clip.duration / Math.max(0.01, dur || clip.duration));
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) { const [g0, c0] = keys[i - 1], [g1, c1] = keys[i]; return c0 + (c1 - c0) * (t - g0) / (g1 - g0); }
    }
    const [gl, cl] = keys[keys.length - 1];
    return Math.min(clip.duration - 1e-3, cl + (t - gl) * 0.6);
  }

  // where a ball held in both hands sits (world)
  handBall() {
    const b = this.bones; if (!b.lHand || !b.rHand) return null;
    const l = b.lHand.getWorldPosition(new THREE.Vector3()), r = b.rHand.getWorldPosition(new THREE.Vector3());
    const yaw = this.root.rotation.y, fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const mid = l.clone().add(r).multiplyScalar(0.5);
    const sep = l.distanceTo(r);
    if (sep > 0.42) { // one-handed: sit on the higher hand
      const hi = l.y > r.y ? l : r; return hi.clone().addScaledVector(UP, 0.1).addScaledVector(fwd, 0.04);
    }
    return mid.addScaledVector(fwd, 0.06).addScaledVector(UP, 0.03);
  }

  // s = visual state from the simulation
  update(dt, s, ballPos) {
    const b = this.bones;
    const act = s.act, t = s.actT || 0;
    const actKey = act && this.has(act) ? act : null;
    const am = actKey ? this.meta(actKey) : {};
    this.actKey = actKey; this.holdsBall = !!am.holdsBall;
    this.root.position.set(s.x, am.vertical ? 0 : (s.y || 0), s.z);
    this.root.rotation.y = s.yaw + (am.ownsYaw ? 0 : (s.spinYaw || 0));
    // procedural fall if the rig has no fall clip
    const fallT = !actKey && act === 'fall' ? Math.min(1, t / 0.35) : (!actKey && act === 'getup' ? 1 - Math.min(1, t / 0.6) : 0);
    this.fallT = fallT;
    this.root.rotation.x = -fallT * 1.05;
    this.root.position.y += fallT * 0.12;

    // ---- clip layer (cross-faded) ----
    const speed = Math.hypot(s.vx || 0, s.vz || 0);
    const run = Math.min(1, Math.max(0, (speed - 1.5) / 3)), walk = Math.min(1, speed / 1.5);
    const D = s.hasBall;
    const idleKey = D && this.has('dribbleIdle') ? 'dribbleIdle' : (!D && s.defense && this.has('defense') ? 'defense' : 'idle');
    const runKey = D && this.has('dribbleRun') ? 'dribbleRun' : 'run';
    const moveKey = D && this.has('dribbleRun') ? 'dribbleRun' : (s.defense && !D && this.has('defense') ? 'defense' : 'walk');
    const w = {};
    w[idleKey] = 1 - walk;
    if (moveKey === 'walk' && this.has('walk')) { w.walk = walk * (1 - run); w[runKey] = (w[runKey] || 0) + walk * run; }
    else w[moveKey] = (w[moveKey] || 0) + walk;
    if (!this.fw) this.fw = {};
    const fade = actKey ? 18 : 9;
    let sum = 0;
    for (const [k, a] of Object.entries(this.actions)) {
      const target = actKey ? (k === actKey ? 1 : 0) : (w[k] || 0);
      const cur = this.fw[k] || 0;
      const nw = cur + (target - cur) * Math.min(1, dt * fade);
      this.fw[k] = nw < 1e-3 && target === 0 ? 0 : nw; sum += this.fw[k];
    }
    for (const [k, a] of Object.entries(this.actions)) {
      const wt = sum > 0 ? this.fw[k] / sum : 0;
      a.setEffectiveWeight(wt);
      if (k === actKey && !this.meta(k).loop) { a.timeScale = 0; a.time = this.clipTime(k, t, s.actDur); }
      else if (k === 'dribbleRun' || k === 'run') a.timeScale = Math.max(0.7, speed / 5);
      else if (k === 'walk') a.timeScale = Math.max(0.6, speed / 1.4);
      else if (k === 'defense') a.timeScale = 0.6 + Math.min(1, speed / 3) * 0.6;
      else a.timeScale = 1;
    }
    this.mixer.update(dt);
    this.model.updateMatrixWorld(true);

    // ---- procedural layer ----
    if (!b.hips) return;
    const yaw = this.root.rotation.y;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const baseHasPose = (idleKey === 'dribbleIdle' || idleKey === 'defense');

    if (!actKey) {
      // crouch only where the clips don't already provide it
      let wantCrouch = 0;
      if (!baseHasPose) { if (s.defense && act !== 'steal' && act !== 'block') wantCrouch = 0.85; else if (D && !act) wantCrouch = 0.42; }
      if (act === 'cross') wantCrouch = 0.75;
      if (act === 'spin') wantCrouch = 0.6;
      if ((act === 'shoot' && t < 0.17) || (act === 'dunk' && t < 0.22)) wantCrouch = 1;
      if (act === 'steal') wantCrouch = 0.7;
      if ((s.y || 0) > 0.02) wantCrouch = 0;
      if (this.wasAir && !(s.y > 0.02)) this.landT = 0.18;
      this.wasAir = (s.y || 0) > 0.02;
      if (this.landT > 0) { this.landT -= dt; wantCrouch = Math.max(wantCrouch, 0.7); }
      this.crouch += (wantCrouch - this.crouch) * Math.min(1, dt * 14);
      if (this.fallT > 0) {
        const k = this.fallT;
        rotAxis(b.lUpLeg, right, -1.3 * k); rotAxis(b.rUpLeg, right, -1.0 * k);
        rotAxis(b.lLeg, right, 1.5 * k); rotAxis(b.rLeg, right, 0.9 * k);
        rotAxis(b.spine, right, -0.35 * k); rotAxis(b.neck, right, -0.3 * k);
        rotAxis(b.lArm, right, 0.9 * k); rotAxis(b.rArm, right, 0.9 * k);
      }
      if (act !== 'fall' && act !== 'getup') {
        if ((s.y || 0) > 0.02) this.tuckLegs(fwd, right, Math.min(1, s.y * 2));
        else this.applyCrouch(this.crouch, fwd, right);
      }
      if (!this.has('dribbleRun')) {
        const leanT = Math.min(1, speed / 6) * 0.22;
        this.lean += (leanT - this.lean) * Math.min(1, dt * 8);
        rotAxis(b.spine, right, -this.lean * 0.6);
      }
      if (s.defense && !this.has('defense') && act !== 'steal' && act !== 'block' && act !== 'fall') {
        rotAxis(b.lArm, fwd, -0.55); rotAxis(b.rArm, fwd, 0.55);
      }
      if (act === 'steal') {
        const k = Math.sin(Math.min(1, t / 0.45) * Math.PI);
        const tgt = s.reach ? new THREE.Vector3(s.reach.x, s.reach.y, s.reach.z) : b.rHand.getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 0.6);
        solveIK(b.rArm, b.rFore, b.rHand, tgt, b.rArm.getWorldPosition(new THREE.Vector3()).addScaledVector(right, 0.5).addScaledVector(UP, -0.5), k);
      }
      if (act === 'block') {
        const k = Math.min(1, t / 0.15);
        for (const [up, lo, hand, side] of [[b.lArm, b.lFore, b.lHand, -1], [b.rArm, b.rFore, b.rHand, 1]]) {
          const sp = up.getWorldPosition(new THREE.Vector3());
          solveIK(up, lo, hand, sp.clone().addScaledVector(UP, 0.75).addScaledVector(fwd, 0.18).addScaledVector(right, side * 0.12), sp.clone().addScaledVector(right, side).addScaledVector(fwd, -0.3), k);
        }
      }
    }

    // hands on the ball
    if (ballPos) {
      if (s.ballMode === 'dribble' || s.ballMode === 'rim') this.handsOnBall(s, ballPos, fwd, right, dt);
      else if (!this.holdsBall && (s.ballMode === 'hold' || s.ballMode === 'shoot' || s.ballMode === 'dunk')) this.handsOnBall(s, ballPos, fwd, right, dt);
      else if (!actKey && s.ballMode === 'follow') this.handsOnBall(s, ballPos, fwd, right, dt);
    }
    // head turns toward the ball / man
    if (b.head && b.neck && !actKey && s.lookAt) {
      const hp = b.head.getWorldPosition(new THREE.Vector3());
      const dir = new THREE.Vector3(s.lookAt.x, s.lookAt.y, s.lookAt.z).sub(hp); dir.y = 0; dir.normalize();
      let ang = Math.atan2(dir.x, dir.z) - yaw; ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      rotAxis(b.neck, UP, THREE.MathUtils.clamp(ang, -0.9, 0.9) * 0.45);
    }
  }

  applyCrouch(c, fwd, right) {
    const b = this.bones; if (c < 0.01 || !b.lUpLeg || !b.lFoot || !b.rFoot) return;
    const lf = b.lFoot.getWorldPosition(new THREE.Vector3()), rf = b.rFoot.getWorldPosition(new THREE.Vector3());
    // drop the pelvis (world space) and push it back a little
    const hp = b.hips.getWorldPosition(new THREE.Vector3());
    hp.y -= 0.24 * c; hp.addScaledVector(fwd, -0.05 * c);
    b.hips.parent.worldToLocal(hp); b.hips.position.copy(hp); b.hips.updateMatrixWorld(true);
    // widen the stance slightly
    lf.addScaledVector(right, -0.06 * c); rf.addScaledVector(right, 0.06 * c);
    for (const [up, lo, ft, tgt] of [[b.lUpLeg, b.lLeg, b.lFoot, lf], [b.rUpLeg, b.rLeg, b.rFoot, rf]]) {
      const knee = up.getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 1.2).addScaledVector(UP, -0.3);
      solveIK(up, lo, ft, tgt, knee, 1);
      rotAxis(ft, right, -0.35 * c);
    }
    // chest leans forward to keep balance
    rotAxis(b.spine, right, -0.28 * c); rotAxis(b.spine1 || b.spine2, right, -0.12 * c);
  }

  tuckLegs(fwd, right, k) {
    const b = this.bones; if (!b.lUpLeg) return;
    rotAxis(b.lUpLeg, right, -0.55 * k); rotAxis(b.lLeg, right, 0.9 * k);
    rotAxis(b.rUpLeg, right, -0.25 * k); rotAxis(b.rLeg, right, 0.45 * k);
  }

  handsOnBall(s, ballPos, fwd, right, dt) {
    const b = this.bones; if (!b.rArm) return;
    const ball = new THREE.Vector3(ballPos.x, ballPos.y, ballPos.z);
    const hand = s.ballHand === 'L' ? 'l' : 'r';
    const other = hand === 'l' ? 'r' : 'l';
    const side = hand === 'l' ? -1 : 1;
    const H = (k) => b[(k[0]) + k.slice(1)];
    const up = b[hand + 'Arm'], lo = b[hand + 'Fore'], ha = b[hand + 'Hand'];
    const up2 = b[other + 'Arm'], lo2 = b[other + 'Fore'], ha2 = b[other + 'Hand'];
    if (!up || !lo || !ha) return;
    const sp = up.getWorldPosition(new THREE.Vector3());
    const pole = sp.clone().addScaledVector(right, side * 0.6).addScaledVector(fwd, -0.4).addScaledVector(UP, -0.3);
    const pole2 = up2 ? up2.getWorldPosition(new THREE.Vector3()).addScaledVector(right, -side * 0.6).addScaledVector(fwd, -0.4).addScaledVector(UP, -0.3) : null;

    if (s.ballMode === 'dribble') {
      // palm on top of ball when it's high; follow it down a little
      const top = ball.clone().addScaledVector(UP, 0.13);
      const waist = b.hips.getWorldPosition(new THREE.Vector3()).y;
      const tgt = top.clone(); if (tgt.y < waist - 0.12) tgt.y = waist - 0.12;
      solveIK(up, lo, ha, tgt, pole, 0.9);
      // wrist pushes the ball down
      rotAxis(ha, right, 0.5 * side * 0 + 0.45);
      // guard arm up and out
      if (up2) { const g = up2.getWorldPosition(new THREE.Vector3()); solveIK(up2, lo2, ha2, g.clone().addScaledVector(fwd, 0.4).addScaledVector(right, -side * 0.35).addScaledVector(UP, -0.35), pole2, this.has('dribbleIdle') ? 0 : 0.75); }
    } else if (s.ballMode === 'hold' || s.ballMode === 'shoot' || s.ballMode === 'dunk') {
      // two hands: shooting hand behind/below, guide hand on side
      const behind = ball.clone().addScaledVector(fwd, -0.11).addScaledVector(UP, -0.03);
      const sideP = ball.clone().addScaledVector(right, -side * 0.12);
      const shooting = s.act === 'shoot' || s.act === 'layup' || s.act === 'dunk';
      const poleUp = shooting ? sp.clone().addScaledVector(fwd, 0.7).addScaledVector(UP, -0.9).addScaledVector(right, side * 0.15) : pole;
      solveIK(up, lo, ha, behind, poleUp, 1);
      if (up2 && !s.oneHand) solveIK(up2, lo2, ha2, sideP, pole2, 1);
      if (ha) rotAxis(ha, right, s.flick ? 0.9 : -0.3);
    } else if (s.ballMode === 'follow') {
      // follow-through after release: arm extended up toward hoop, wrist snapped
      const tgt = sp.clone().addScaledVector(UP, 0.55).addScaledVector(fwd, 0.35);
      const k = THREE.MathUtils.clamp(1 - (s.actT - (s.actDur || 1.2) + 0.35) / 0.35, 0, 1);
      solveIK(up, lo, ha, tgt, sp.clone().addScaledVector(fwd, 0.6).addScaledVector(UP, -0.4), k);
      if (ha) rotAxis(ha, right, 1.1 * k);
      if (up2) { const g2 = up2.getWorldPosition(new THREE.Vector3()); solveIK(up2, lo2, ha2, g2.clone().addScaledVector(UP, 0.35).addScaledVector(fwd, 0.35).addScaledVector(right, -side * 0.1), pole2, k * 0.8); }
    } else if (s.ballMode === 'rim') {
      // hanging on rim
      const tgt = new THREE.Vector3(s.rim.x, s.rim.y, s.rim.z);
      solveIK(up, lo, ha, tgt.clone().addScaledVector(right, side * 0.12), sp.clone().addScaledVector(fwd, -0.5), 1);
      if (up2) solveIK(up2, lo2, ha2, tgt.clone().addScaledVector(right, -side * 0.12), pole2, 1);
    }
  }
}
