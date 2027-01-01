// Real-looking people: motion-captured actors with IK, look-at and faces, plus a GPU-instanced crowd
import * as THREE from '../vendor/three.module.min.js';
import { loadPack, loadTex, geom } from './pack.js';
import { G, LIGHT } from './mats.js';
const BASE = 'assets/people/';
// --- quaternion helpers on flat arrays -------------------------------------------------
const qm = (o, i, a, j, b, k) => { const ax = a[j], ay = a[j + 1], az = a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3]; o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz; };
const qv = (o, i, q, j, x, y, z) => { const qx = q[j], qy = q[j + 1], qz = q[j + 2], w = q[j + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x); o[i] = x + w * tx + qy * tz - qz * ty; o[i + 1] = y + w * ty + qz * tx - qx * tz; o[i + 2] = z + w * tz + qx * ty - qy * tx; };
const T = new Float32Array(64);
function qFromTo(o, i, ax, ay, az, bx, by, bz) { let d = ax * bx + ay * by + az * bz; if (d < -.9999) { o[i] = 1; o[i + 1] = o[i + 2] = o[i + 3] = 0; return; } let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, w = 1 + d; const n = 1 / Math.hypot(x, y, z, w); o[i] = x * n; o[i + 1] = y * n; o[i + 2] = z * n; o[i + 3] = w * n; }
const slerpI = (o, i, w) => { const n = o[i + 3] < 0 ? -1 : 1; o[i] *= w; o[i + 1] *= w; o[i + 2] *= w; o[i + 3] = 1 + (o[i + 3] * n - 1) * w; if (n < 0) { o[i] *= -1; o[i + 1] *= -1; o[i + 2] *= -1; } const l = 1 / Math.hypot(o[i], o[i + 1], o[i + 2], o[i + 3]); o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; o[i + 3] *= l; };
export const clips = { map: {}, bones: null, idx: {} };
// walking loops keep their stride but lose the forward drift, so that the game moves the feet at exactly the right speed
function inPlace(P, c) { const n = c.f, d = P[(n - 1) * 3 + 2] - P[2]; if (!c.loop || Math.abs(d) < .5) return P; const k = d / (n - 1), m = P[2] + d / 2; c.vel = k * c.fps; for (let i = 0; i < n; i++) P[i * 3 + 2] -= P[2] * 0 + m + k * (i - (n - 1) / 2); return P; }
export async function loadClips() {
  if (clips.bones) return; const p = await loadPack(BASE + 'clips.json'), B = clips.bones = p.meta.bones.map(b => b.replace('Bip01 ', '')); B.forEach((b, i) => clips.idx[b] = i); clips.crowd = p.meta.crowd.map(b => clips.idx[b.replace('Bip01 ', '')]);
  for (const k in p.meta.clips) { const c = p.meta.clips[k], st = p.arr(c.st), q = p.arr(c.q), n = B.length, slot = new Int16Array(n).fill(-1); c.mv.forEach((b, i) => slot[b] = i); clips.map[k] = { name: k, f: c.f, fps: c.fps, loop: c.loop, n: c.mv.length, slot, st, q, p: inPlace(Float32Array.from(p.arr(c.p)), c), dur: c.f / c.fps, vel: c.vel || 0 }; }
}
// sample a clip into local quaternions; returns pelvis position in P
function sample(c, t, Q, P) {
  let u = t * c.fps, i, j, f; if (c.loop) { u = ((u % c.f) + c.f) % c.f; i = Math.floor(u); f = u - i; j = (i + 1) % c.f; } else { u = Math.max(0, Math.min(c.f - 1, u)); i = Math.floor(u); f = u - i; j = Math.min(c.f - 1, i + 1); }
  const n = c.slot.length, m = c.n, a = i * m * 4, b = j * m * 4, q = c.q, S = 1 / 32767;
  for (let k = 0; k < n; k++) { const s = c.slot[k], o = k * 4; if (s < 0) { Q[o] = c.st[o] * S; Q[o + 1] = c.st[o + 1] * S; Q[o + 2] = c.st[o + 2] * S; Q[o + 3] = c.st[o + 3] * S; continue; } const x = a + s * 4, y = b + s * 4; const d = q[x] * q[y] + q[x + 1] * q[y + 1] + q[x + 2] * q[y + 2] + q[x + 3] * q[y + 3] < 0 ? -f : f, e = 1 - f; const X = q[x] * e + q[y] * d, Y = q[x + 1] * e + q[y + 1] * d, Z = q[x + 2] * e + q[y + 2] * d, W = q[x + 3] * e + q[y + 3] * d, l = 1 / Math.hypot(X, Y, Z, W); Q[o] = X * l; Q[o + 1] = Y * l; Q[o + 2] = Z * l; Q[o + 3] = W * l; }
  P[0] = c.p[i * 3] * (1 - f) + c.p[j * 3] * f; P[1] = c.p[i * 3 + 1] * (1 - f) + c.p[j * 3 + 1] * f; P[2] = c.p[i * 3 + 2] * (1 - f) + c.p[j * 3 + 2] * f;
}
const blendQ = (A, B, w, n) => { for (let i = 0; i < n * 4; i += 4) { const s = A[i] * B[i] + A[i + 1] * B[i + 1] + A[i + 2] * B[i + 2] + A[i + 3] * B[i + 3] < 0 ? -w : w, e = 1 - w; const x = A[i] * e + B[i] * s, y = A[i + 1] * e + B[i + 1] * s, z = A[i + 2] * e + B[i + 2] * s, v = A[i + 3] * e + B[i + 3] * s, l = 1 / Math.hypot(x, y, z, v); A[i] = x * l; A[i + 1] = y * l; A[i + 2] = z * l; A[i + 3] = v * l; } };
class Rig { // rest skeleton of one avatar
  constructor(p, r) {
    this.par = r.par; this.n = r.par.length; this.off = p.arr(r.off); this.q = p.arr(r.q); const n = this.n, gq = new Float32Array(n * 4), gp = new Float32Array(n * 3); this.iq = new Float32Array(n * 4); this.ip = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = this.par[i]; if (a < 0) { gq.set(this.q.subarray(i * 4, i * 4 + 4), i * 4); gp.set(this.off.subarray(i * 3, i * 3 + 3), i * 3); } else { qm(gq, i * 4, gq, a * 4, this.q, i * 4); qv(gp, i * 3, gq, a * 4, this.off[i * 3], this.off[i * 3 + 1], this.off[i * 3 + 2]); for (let k = 0; k < 3; k++) gp[i * 3 + k] += gp[a * 3 + k]; } }
    this.gq = gq; this.gp = gp; for (let i = 0; i < n; i++) { const o = i * 4; this.iq[o] = -gq[o]; this.iq[o + 1] = -gq[o + 1]; this.iq[o + 2] = -gq[o + 2]; this.iq[o + 3] = gq[o + 3]; qv(this.ip, i * 3, this.iq, o, -gp[i * 3], -gp[i * 3 + 1], -gp[i * 3 + 2]); }
    this.hip = this.off[1];
  }
}
const writeBone = (M, o, q, i, px, py, pz) => { const x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3]; M[o] = 1 - 2 * (y * y + z * z); M[o + 1] = 2 * (x * y - z * w); M[o + 2] = 2 * (x * z + y * w); M[o + 3] = px; M[o + 4] = 2 * (x * y + z * w); M[o + 5] = 1 - 2 * (x * x + z * z); M[o + 6] = 2 * (y * z - x * w); M[o + 7] = py; M[o + 8] = 2 * (x * z - y * w); M[o + 9] = 2 * (y * z + x * w); M[o + 10] = 1 - 2 * (x * x + y * y); M[o + 11] = pz; };
const SK = /* glsl */`uniform highp sampler2D uBones;attribute vec4 ji,jw;
void sk(inout vec3 p,inout vec3 n,int row){vec3 P=vec3(0.),N=vec3(0.);float W=0.;vec4 q=vec4(p,1.);for(int i=0;i<4;i++){float w=i==0?jw.x:i==1?jw.y:i==2?jw.z:jw.w;if(w>.01){W+=w;int j=int((i==0?ji.x:i==1?ji.y:i==2?ji.z:ji.w)+.5)*3;vec4 a=texelFetch(uBones,ivec2(j,row),0),b=texelFetch(uBones,ivec2(j+1,row),0),c=texelFetch(uBones,ivec2(j+2,row),0);P+=w*vec3(dot(a,q),dot(b,q),dot(c,q));N+=w*vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n));}}p=P/W;n=N/W;}`;
const FRAG = LIGHT + /* glsl */`varying vec3 vP,vN;varying vec2 vUv;varying float vA;varying vec4 vT;uniform sampler2D map,nmap;uniform float uSpec,uBake;uniform vec2 uCut;
void main(){vec4 t=texture2D(map,vUv);if(t.a<.42)discard;vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.),V=normalize(cameraPosition-vP);
#ifdef NRM
vec3 q=texture2D(nmap,vUv).xyz*2.-1.;vec3 dx=dFdx(vP),dy=dFdy(vP);vec2 ux=dFdx(vUv),uy=dFdy(vUv);vec3 T=dx*uy.y-dy*ux.y,B=dy*ux.x-dx*uy.x;float iv=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-12));N=normalize(T*iv*q.x*.9-B*iv*q.y*.9+N*q.z);
#endif
float sk=smoothstep(.02,.12,t.r-t.b)*smoothstep(.0,.03,t.r-t.g);float cl=step(vUv.y,uCut.y)*step(vUv.x,uCut.x)*(1.-smoothstep(.28,.38,(t.r-t.g)/max(t.r,.02))*step(t.b,t.g));if(abs(vT.w)>.01){float mx=max(t.r,max(t.g,t.b)),mn=min(t.r,min(t.g,t.b)),den=step(t.r,t.b)*(1.-smoothstep(.78,.9,(mx-mn)/max(mx,.01))),hc=cos(vT.w),hs=sin(vT.w);vec3 h=t.rgb*hc+hs*.57735*vec3(t.b-t.g,t.r-t.b,t.g-t.r)+(1.-hc)*.33333*(t.r+t.g+t.b);t.rgb=mix(t.rgb,max(h,vec3(0.)),cl*(1.-den));}t.rgb=mix(t.rgb,t.rgb*vT.rgb+vec3(.0115,.0115,.0135)*(1.-smoothstep(.0,.06,t.g)),cl);vec3 c=shade(vP,N,V,t.rgb,mix(.82,.50,sk),0.,0.,vA,.35+.25*sk);c+=t.rgb*pow(1.-clamp(dot(N,V),0.,1.),3.)*.10*(uSky*2.+field(vP));c=fogit(c,vP);gl_FragColor=vec4(uBake>.5?pow(clamp(c,0.,1.),vec3(.4545)):c,1.);}`;
const cut = t => { const a = t.image.width > t.image.height; return new THREE.Vector2(a ? .5 : 1, a ? 1 : .598); }; // where clothes end and faces begin in the atlas
const W = 57 * 3, ROWS = 96;
export class People {
  constructor(scene) { this.scene = scene; this.data = new Float32Array(W * ROWS * 4); this.tex = new THREE.DataTexture(this.data, W, ROWS, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true; this.free = Array.from({ length: ROWS }, (_, i) => ROWS - 1 - i); this.kinds = {}; this.actors = []; }
  async load(names) {
    await loadClips(); await Promise.all(names.map(async k => {
      if (this.kinds[k]) return; const K = this.kinds[k] = { users: [] }; const nrm = k === 'crew' || k === 'eng'; const [p, t, n] = await Promise.all([loadPack(BASE + k + '.json'), loadTex(BASE + k + '.webp', { aniso: 4 }), nrm ? loadTex(BASE + k + '_n.webp', { srgb: false }) : null]);
      K.rig = new Rig(p, p.meta.rig); const g = geom(p, p.meta.hero), ig = new THREE.InstancedBufferGeometry(); for (const a in g.attributes) ig.setAttribute(a, g.attributes[a]); ig.setIndex(g.index); K.max = 24; K.row = new THREE.InstancedBufferAttribute(new Float32Array(K.max), 1); K.tint = new THREE.InstancedBufferAttribute(new Float32Array(K.max * 4).fill(1), 4); K.row.setUsage(THREE.DynamicDrawUsage); ig.setAttribute('aRow', K.row); ig.setAttribute('aTint', K.tint); ig.instanceCount = 0; K.g = ig; K.map = t; K.nmap = n;
      const m = new THREE.ShaderMaterial({ defines: nrm ? { NRM: 1, ENV2: 1 } : { ENV2: 1 }, side: THREE.DoubleSide, uniforms: { ...G, map: { value: t }, nmap: { value: n }, uSpec: { value: .3 }, uCut: { value: cut(t) }, uBones: { value: this.tex } }, vertexShader: 'precision highp float;' + SK + 'attribute vec4 nrm;attribute float aRow;attribute vec4 aTint;varying vec3 vP,vN;varying vec4 vT;varying vec2 vUv;varying float vA;void main(){vec3 p=position,n=nrm.xyz;sk(p,n,int(aRow+.5));vP=p;vN=n;vUv=uv;vT=aTint;vA=clamp(.35+.65*smoothstep(-.1,1.1,p.y),0.,1.);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}', fragmentShader: FRAG });
      K.mesh = new THREE.Mesh(ig, m); K.mesh.frustumCulled = false; K.mesh.visible = false; this.scene.add(K.mesh);
    }));
  }
  add(kind, o = {}) { const K = this.kinds[kind], a = new Actor(this, K, kind, o); a.row = this.free.pop(); K.users.push(a); this.actors.push(a); this._sync(K); return a; }
  remove(a) { const K = this.kinds[a.kind]; K.users.splice(K.users.indexOf(a), 1); this.actors.splice(this.actors.indexOf(a), 1); this.free.push(a.row); this._sync(K); }
  _sync(K) { let n = 0; K.users.forEach(a => { if (!a.visible) return; K.row.array[n] = a.row; K.tint.array.set([a.tint[0], a.tint[1], a.tint[2], a.tint[3] || 0], n * 4); n++; }); K.row.needsUpdate = K.tint.needsUpdate = true; K.g.instanceCount = n; K.mesh.visible = n > 0; }
  sync() { for (const k in this.kinds) if (this.kinds[k].g) this._sync(this.kinds[k]); }
  update(dt, cam) { let any = false; for (const a of this.actors) if (a.visible) { a.update(dt, cam); any = true; } if (any) this.tex.needsUpdate = true; }
  rest(names) { for (const k of names) { const K = this.kinds[k]; if (!K || !K.g || K.users.length) continue; K.g.dispose(); K.map.dispose(); K.nmap && K.nmap.dispose(); } } // frees video memory only, everything uploads again when shown next
  dispose(names) { for (const k of names || Object.keys(this.kinds)) { const K = this.kinds[k]; if (!K || !K.g) continue; while (K.users.length) this.remove(K.users[0]); K.g.dispose(); K.map.dispose(); K.nmap && K.nmap.dispose(); K.mesh.material.dispose(); this.scene.remove(K.mesh); delete this.kinds[k]; } }
}
let IX = null; const HQ = new THREE.Quaternion(), HY = new THREE.Quaternion(0, 1, 0, 0), HP = new THREE.Vector3(), HS = new THREE.Vector3();
class Actor {
  constructor(sys, K, kind, o) {
    this.sys = sys; this.K = K; this.kind = kind; this.rig = K.rig; this.x = o.x || 0; this.y = o.y || 0; this.z = o.z || 0; this.yaw = o.yaw || 0; this.scale = o.scale || 1; this.tint = o.tint || [1, 1, 1]; this.visible = o.visible !== false; this.t = o.t ?? Math.random() * 9; this.speed = o.speed || 1; this.clip = clips.map[o.clip || 'idle']; this.old = null; this.fade = 1;
    const n = this.rig.n; this.Q = new Float32Array(n * 4); this.Q2 = new Float32Array(n * 4); this.gq = new Float32Array(n * 4); this.gp = new Float32Array(n * 3); this.P = [0, 0, 0]; this.P2 = [0, 0, 0]; this.look = null; this.lookW = 0; this.lq = new Float32Array([0, 0, 0, 1]); this.ik = {}; this.jaw = 0; this.talk = 0; this.blink = Math.random() * 4; this.lean = 0; this.fist = 0; this.skip = 0; this.hide = null; if (!IX) { IX = {}; for (const b in clips.idx) IX[b] = clips.idx[b]; }
  }
  play(name, fade = .35, t = 0, speed = 1) { const c = clips.map[name]; if (c === this.clip) return; this.old = this.clip; this.ot = this.t; this.os = this.speed; this.clip = c; this.t = t; this.speed = speed; this.fade = 0; this.fd = Math.max(.01, fade); return this; }
  // helmet matrix: model-space head orientation, worn facing forward
  head(m, oy, oz, k) { const h = IX.Head, g = this.gp, S = this.scale; qm(T, 48, this.gq, h * 4, this.rig.iq, h * 4); qv(T, 52, T, 48, 0, oy * S, oz * S); HQ.set(T[48], T[49], T[50], T[51]).multiply(HY); return m.compose(HP.set(g[h * 3] + T[52], g[h * 3 + 1] + T[53], g[h * 3 + 2] + T[54]), HQ, HS.setScalar(S * k)); }
  bone(name, out) { const i = IX[name] * 3, g = this.gp; out.set(g[i], g[i + 1], g[i + 2]); return out; }
  update(dt, cam) {
    const R = this.rig, n = R.n, Q = this.Q, P = this.P; this.t += dt * this.speed; sample(this.clip, this.t, Q, P);
    if (this.old) { this.ot += dt * this.os; this.fade += dt / this.fd; if (this.fade >= 1) this.old = null; else { sample(this.old, this.ot, this.Q2, this.P2); const w = 1 - this.fade * this.fade * (3 - 2 * this.fade); blendQ(Q, this.Q2, w, n); for (let k = 0; k < 3; k++) P[k] += (this.P2[k] - P[k]) * w; } }
    // face: talking jaw and blinking
    this.blink -= dt; if (this.blink < -.16) this.blink = 1.5 + Math.random() * 4; if (this.talk > 0) { const s = this.t * 9.5; this.jaw = this.talk * (.035 + .11 * Math.abs(Math.sin(s) * .6 + Math.sin(s * 1.73 + 1) * .4) * (Math.sin(s * .31) > -.72 ? 1 : .1)); } if (this.jaw > .001) { const j = IX.MJaw * 4; T[0] = 0; T[1] = 0; T[2] = Math.sin(this.jaw / 2); T[3] = Math.cos(this.jaw / 2); T.set(Q.subarray(j, j + 4), 4); qm(Q, j, T, 4, T, 0); }
    if (this.fist > 0) this.curl('L', this.fist), this.curl('R', this.fist); if (this.mod) this.mod(Q, P, this);
    const c = Math.cos(this.yaw / 2), s = Math.sin(this.yaw / 2), g = this.gq, gp = this.gp, S = this.scale; T[8] = 0; T[9] = s; T[10] = 0; T[11] = c;
    // root, then the hierarchy
    qm(g, 0, T, 8, Q, 0); const hk = R.hip / .895; qv(gp, 0, T, 8, P[0] * S, P[1] * S * hk, P[2] * S); gp[0] += this.x; gp[1] += this.y; gp[2] += this.z; const par = R.par, off = R.off;
    for (let i = 1; i < n; i++) { const a = par[i]; qm(g, i * 4, g, a * 4, Q, i * 4); qv(gp, i * 3, g, a * 4, off[i * 3] * S, off[i * 3 + 1] * S, off[i * 3 + 2] * S); gp[i * 3] += gp[a * 3]; gp[i * 3 + 1] += gp[a * 3 + 1]; gp[i * 3 + 2] += gp[a * 3 + 2]; }
    if (this.look || this.lookW > .01) this.doLook(dt, cam); for (const k in this.ik) { const q = this.ik[k]; if (q && q.w > 0) this.limb(k, q); }
    // eyelids
    if (this.blink < 0) { const u = Math.sin(Math.min(1, -this.blink / .16) * Math.PI) * .0085 * S, h = IX.Head * 4; for (const b of ['REyeBlinkTop', 'LEyeBlinkTop']) { const i = IX[b] * 3; qv(T, 20, T, 8, 0, -u, u * .18); gp[i] += T[20]; gp[i + 1] += T[21]; gp[i + 2] += T[22]; } }
    // skinning matrices
    const M = this.sys.data, o0 = this.row * W * 4, iq = R.iq, ip = R.ip; for (let i = 0; i < n; i++) { qm(T, 24, g, i * 4, iq, i * 4); qv(T, 28, g, i * 4, ip[i * 3] * S, ip[i * 3 + 1] * S, ip[i * 3 + 2] * S); const o = o0 + i * 12; writeBone(M, o, T, 24, T[28] + gp[i * 3], T[29] + gp[i * 3 + 1], T[30] + gp[i * 3 + 2]); if (S !== 1) for (let k = 0; k < 12; k++) if (k % 4 !== 3) M[o + k] *= S; if (this.hide && this.hide(i)) for (let k = 0; k < 12; k++) if (k % 4 !== 3) M[o + k] *= 0; }
  }
  curl(sd, w) { for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) { const i = IX[`${sd} Finger${f}${j || ''}`] * 4, a = (f ? [1.15, 1.35, .8][j] : [.25, .5, .5][j]) * w / 2; T[0] = 0; T[1] = 0; T[2] = -Math.sin(a) * 1; T[3] = Math.cos(a); T.set(this.Q.subarray(i, i + 4), 4); qm(this.Q, i, T, 4, T, 0); } }
  // rotate a bone and everything below it by the world quaternion in T[at]
  turn(i, at) { const n = this.rig.n, g = this.gq, p = this.gp, par = this.rig.par, x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; const F = this._f || (this._f = new Uint8Array(n)); F.fill(0); F[i] = 1; for (let k = i; k < n; k++) { if (k !== i && !F[par[k]]) continue; F[k] = 1; T.set(g.subarray(k * 4, k * 4 + 4), 40); qm(g, k * 4, T, at, T, 40); if (k !== i) { qv(T, 44, T, at, p[k * 3] - x, p[k * 3 + 1] - y, p[k * 3 + 2] - z); p[k * 3] = T[44] + x; p[k * 3 + 1] = T[45] + y; p[k * 3 + 2] = T[46] + z; } } }
  doLook(dt, cam) {
    const h = IX.Head, p = this.gp; const tgt = this.look === true ? cam : this.look, w = tgt ? 1 : 0; this.lookW += (w - this.lookW) * Math.min(1, dt * 4); const L = tgt || this._lt; if (!L) return; this._lt = L; let dx = L.x - p[h * 3], dy = L.y - (p[h * 3 + 1] + .09), dz = L.z - p[h * 3 + 2]; const l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l;
    // current facing = head's own forward derived from the rest pose (+z)
    qm(T, 48, this.gq, h * 4, this.rig.iq, h * 4); qv(T, 52, T, 48, 0, 0, 1); let fx = T[52], fy = T[53], fz = T[54]; let d = fx * dx + fy * dy + fz * dz; const mx = Math.cos(1.05); let k = 1; if (d < mx) k = Math.max(0, 1.05 / Math.acos(Math.max(-1, d))) * (d < -.35 ? 0 : 1); qFromTo(T, 56, fx, fy, fz, dx, dy, dz); slerpI(T, 56, k * this.lookW); const e = this.lq, f = Math.min(1, dt * 7); if (e[0] * T[56] + e[1] * T[57] + e[2] * T[58] + e[3] * T[59] < 0) for (let i = 56; i < 60; i++) T[i] *= -1; for (let i = 0; i < 4; i++) e[i] += (T[56 + i] - e[i]) * f; const m = 1 / Math.hypot(e[0], e[1], e[2], e[3]); for (let i = 0; i < 4; i++) e[i] *= m;
    T.set(e, 56); slerpI(T, 56, .32); this.turn(IX.Neck, 56); T.set(e, 56); slerpI(T, 56, .68); this.turn(h, 56);
  }
  // two-bone IK.  k = 'L Hand' | 'R Hand' | 'L Foot' | 'R Foot';  q = {x,y,z,w,pole:[x,y,z]}
  limb(k, q) {
    const sd = k[0], arm = k[2] === 'H', a = IX[`${sd} ${arm ? 'UpperArm' : 'Thigh'}`], b = IX[`${sd} ${arm ? 'Forearm' : 'Calf'}`], c = IX[k], p = this.gp; const A = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]], C = [p[c * 3], p[c * 3 + 1], p[c * 3 + 2]]; const tx = C[0] + (q.x - C[0]) * q.w, ty = C[1] + (q.y - C[1]) * q.w, tz = C[2] + (q.z - C[2]) * q.w; const l1 = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), l2 = Math.hypot(C[0] - B[0], C[1] - B[1], C[2] - B[2]); let dx = tx - A[0], dy = ty - A[1], dz = tz - A[2], d = Math.hypot(dx, dy, dz); const D = Math.min(d, (l1 + l2) * .9985); dx /= d; dy /= d; dz /= d; const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    let px = B[0] - A[0], py = B[1] - A[1], pz = B[2] - A[2]; if (q.pole) { px += (q.pole[0] - px) * q.w; py += (q.pole[1] - py) * q.w; pz += (q.pole[2] - pz) * q.w; } let dt = px * dx + py * dy + pz * dz; px -= dx * dt; py -= dy * dt; pz -= dz * dt; const pl = 1 / (Math.hypot(px, py, pz) || 1); px *= pl; py *= pl; pz *= pl;
    const ex = A[0] + dx * x + px * h, ey = A[1] + dy * x + py * h, ez = A[2] + dz * x + pz * h; qFromTo(T, 56, (B[0] - A[0]) / l1, (B[1] - A[1]) / l1, (B[2] - A[2]) / l1, (ex - A[0]) / l1, (ey - A[1]) / l1, (ez - A[2]) / l1); this.turn(a, 56); const fx = p[c * 3] - p[b * 3], fy = p[c * 3 + 1] - p[b * 3 + 1], fz = p[c * 3 + 2] - p[b * 3 + 2], f = 1 / Math.hypot(fx, fy, fz); const gx = A[0] + dx * D - p[b * 3], gy = A[1] + dy * D - p[b * 3 + 1], gz = A[2] + dz * D - p[b * 3 + 2], g = 1 / Math.hypot(gx, gy, gz); qFromTo(T, 56, fx * f, fy * f, fz * f, gx * g, gy * g, gz * g); this.turn(b, 56);
    if (q.q) { T.set(q.q, 48); const o = c * 4, gq = this.gq; T[56] = -gq[o]; T[57] = -gq[o + 1]; T[58] = -gq[o + 2]; T[59] = gq[o + 3]; qm(T, 60, T, 48, T, 56); slerpI(T, 60, q.w); this.turn(c, 60); }
  }
}
// ---- instanced crowd: bone matrices of whole clips are baked into one texture per avatar ----
export class Crowd {
  constructor(scene) { this.scene = scene; this.kinds = {}; this.meshes = []; }
  async load(names) { await loadClips(); await Promise.all(names.map(async k => { if (this.kinds[k]) return; const [p, t] = await Promise.all([loadPack(BASE + k + '.json'), loadTex(BASE + k + '_s.webp', { aniso: 2 })]); this.kinds[k] = { p, t, rig: new Rig(p, p.meta.crig), g: geom(p, p.meta.crowd) }; })); }
  bake(k, names) { // -> texture with rows = frames of all clips (24 fps), returns row ranges
    const K = this.kinds[k], n = K.rig.n, fps = 24, rng = {}; let rows = 0; for (const c of names) { const C = clips.map[c]; rng[c] = [rows, Math.round(C.dur * fps)]; rows += rng[c][1]; } const w = n * 3, D = new Float32Array(w * rows * 4), Qa = new Float32Array(clips.bones.length * 4), P = [0, 0, 0], Q = new Float32Array(n * 4), g = new Float32Array(n * 4), gp = new Float32Array(n * 3), R = K.rig;
    for (const c of names) { const C = clips.map[c], [r0, f] = rng[c]; for (let i = 0; i < f; i++) { sample(C, i / fps, Qa, P); clips.crowd.forEach((b, j) => Q.set(Qa.subarray(b * 4, b * 4 + 4), j * 4)); if (/cheer|dance/.test(c)) { const j = 6 * 4, a = .16 + .12 * Math.sin(i * .5); T[0] = 0; T[1] = 0; T[2] = Math.sin(a / 2); T[3] = Math.cos(a / 2); T.set(Q.subarray(j, j + 4), 4); qm(Q, j, T, 4, T, 0); } g.set(Q.subarray(0, 4)); gp[0] = P[0]; gp[1] = P[1] * R.hip / .895; gp[2] = P[2]; for (let j = 1; j < n; j++) { const a = R.par[j]; qm(g, j * 4, g, a * 4, Q, j * 4); qv(gp, j * 3, g, a * 4, R.off[j * 3], R.off[j * 3 + 1], R.off[j * 3 + 2]); gp[j * 3] += gp[a * 3]; gp[j * 3 + 1] += gp[a * 3 + 1]; gp[j * 3 + 2] += gp[a * 3 + 2]; } const o0 = (r0 + i) * w * 4; for (let j = 0; j < n; j++) { qm(T, 24, g, j * 4, R.iq, j * 4); qv(T, 28, g, j * 4, R.ip[j * 3], R.ip[j * 3 + 1], R.ip[j * 3 + 2]); writeBone(D, o0 + j * 12, T, 24, T[28] + gp[j * 3], T[29] + gp[j * 3 + 1], T[30] + gp[j * 3 + 2]); } } }
    const t = new THREE.DataTexture(D, w, rows, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; K.bones = t; K.rng = rng; return rng;
  }
  // list: [{x,y,z,yaw,scale,clip,phase,tint}]
  place(k, list) {
    const K = this.kinds[k], ig = new THREE.InstancedBufferGeometry(); for (const a in K.g.attributes) ig.setAttribute(a, K.g.attributes[a]); ig.setIndex(K.g.index); const A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 4), C = new Float32Array(list.length * 4); let sx = 0, sy = 0, sz = 0; list.forEach((e, i) => { A.set([e.x, e.y, e.z, e.yaw], i * 4); const r = K.rng[e.clip]; B.set([r[0], r[1], e.phase ?? Math.random() * r[1], e.scale || 1], i * 4); const t = e.tint || [1, 1, 1]; C.set([t[0], t[1], t[2], t[3] || 0], i * 4); sx += e.x; sy += e.y; sz += e.z; }); ig.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); ig.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); ig.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); ig.instanceCount = list.length; const c = new THREE.Vector3(sx, sy, sz).divideScalar(list.length); let r = 0; list.forEach(e => r = Math.max(r, Math.hypot(e.x - c.x, e.z - c.z))); ig.boundingSphere = new THREE.Sphere(c, r + 2.5);
    if (!K.m) K.m = new THREE.ShaderMaterial({ defines: { ENV2: 1 }, side: THREE.DoubleSide, uniforms: { ...G, map: { value: K.t }, nmap: { value: null }, uSpec: { value: .2 }, uCut: { value: cut(K.t) }, uBones: { value: K.bones } }, vertexShader: 'precision highp float;uniform float uTime;' + SK + 'attribute vec4 nrm,iA,iB,iC;varying vec3 vP,vN;varying vec4 vT;varying vec2 vUv;varying float vA;void main(){vec3 p=position,n=nrm.xyz;float f=mod(uTime*24.*(.92+.16*fract(iB.z*.137))+iB.z,iB.y);sk(p,n,int(iB.x+floor(f)+.5));vA=clamp(.35+.65*smoothstep(-.1,1.1,p.y),0.,1.);p*=iB.w;float c=cos(iA.w),s=sin(iA.w);p=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z)+iA.xyz;n=vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z);vP=p;vN=n;vUv=uv;vT=iC;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}', fragmentShader: FRAG });
    const m = new THREE.Mesh(ig, K.m); this.scene.add(m); this.meshes.push(m); return m;
  }
}
