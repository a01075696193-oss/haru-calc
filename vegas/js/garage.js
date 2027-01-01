// The HARU garage: baked interior, indoor light volume, glossy floor with a live reflection, pit equipment
import * as THREE from '../vendor/three.module.min.js';
import { loadPack, loadTex, geom } from './pack.js';
import { G, LIGHT, pbr } from './mats.js';
export const GAR = { x: -30.3, z: 8, car: { x: -29.7, z: 8, yaw: -Math.PI / 2 }, door: { x: -37.9, z: 4.5 }, lo: [-37.9, 0, 2], hi: [-22.5, 4.2, 14], probe: [-30.6, 1.75, 8.2] };
export async function loadGarage() { const [p, tex] = await Promise.all([loadPack('assets/garage.json'), loadTex('assets/tex/garage.webp', { aniso: 8 })]); return { p, tex }; }
const VERT = /* glsl */`precision highp float;attribute vec4 nrm,col,mat,li;varying vec3 vP,vN,vL;varying vec2 vUv;varying vec4 vC,vM,vR;uniform mat4 uRM;
void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*nrm.xyz;vUv=uv;vC=col;vM=mat;
#ifdef BAKED
vL=li.rgb*li.rgb*4.;
#else
vL=vec3(1.);
#endif
vR=uRM*w;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FRAG = LIGHT + /* glsl */`varying vec3 vP,vN,vL;varying vec2 vUv;varying vec4 vC,vM,vR;uniform sampler2D map,uRf;uniform float uRfK,uScr;
void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);float det=floor(vM.w*255.+.5);vec3 alb=s2l(vC.rgb),em=vec3(0.);float ro=vM.x,me=vM.y,coat=vM.z;
if(det==11.||det==15.)alb=texture2D(map,vUv).rgb;
else if(det==12.){vec3 t=texture2D(map,vUv).rgb;float sc=.94+.06*sin(vP.y*900.);float ro_=fract(uTime*.09+vP.z*.37+vP.x*.11);em=t*uScr*sc*(1.+.25*smoothstep(.02,.0,abs(fract(vUv.y*9.7)-ro_)));alb=vec3(.012);}
else if(det==14.){em=alb*(vC.a*6.);alb*=.2;}
vec3 L=vL*uR1.w;
#ifndef BAKED
L=indoor(vP,N);
#endif
float fl=0.;if(det==13.||det==15.){fl=1.;float d=length(cameraPosition-vP),nf=1.-smoothstep(3.,11.,d);float g=vn(vP.xz*1.7)*.6+vn(vP.xz*7.3)*.4,h=vn(vP.xz*61.)*nf+.5*(1.-nf);alb*=.90+.20*g*.8+.05*h;ro=clamp(ro+(g-.5)*.16+(h-.5)*.05,.05,.5);vec2 j=abs(fract((vP.xz-vec2(.3,.0))/3.)-.5);float jl=smoothstep(.5-.0018-fwidth(vP.x)/3.,.5,max(j.x,j.y));alb*=1.-.45*jl;}
float nv=clamp(dot(N,V),.02,1.);vec3 R=reflect(-V,N);R+=step(abs(R),vec3(1e-4))*1e-3;vec3 F0=mix(vec3(.04),alb,me);vec2 b=ab(ro,nv);float lum=dot(L,vec3(.3,.6,.1)),so=clamp(lum*1.7,0.,1.);
vec3 e=envG(vP,R,ro);
#ifdef REFL
if(fl>.5&&uRfK>0.){vec2 q=vR.xy/vR.w;q+=(vec2(vn(vP.xz*9.),vn(vP.zx*9.+4.))-.5)*.006;vec4 r=textureLod(uRf,q,1.2+ro*5.);e=mix(e,r.rgb/max(r.a,.05),clamp(r.a*1.05,0.,1.)*uRfK);so=max(so,r.a);}
#endif
vec3 c=alb*(1.-me)*L+e*so*(F0*b.x+b.y);
if(coat>0.){float f=(.04+.96*pow(1.-nv,5.))*coat;c=c*(1.-f)+envG(vP,R,.04)*so*f;}
c+=em;c=fogit(c,vP);gl_FragColor=vec4(c,1.);}`;
export class Garage {
  constructor(A, scene, q) {
    const { p, tex } = A, M = p.meta; this.scene = scene; this.q = q; this.tex = tex; this.U = { ...G, map: { value: tex }, uRf: { value: null }, uRfK: { value: 0 }, uScr: { value: 1.5 }, uRM: { value: new THREE.Matrix4() } };
    const mk = (d) => new THREE.ShaderMaterial({ uniforms: this.U, defines: d, vertexShader: VERT, fragmentShader: FRAG });
    this.refl = q.refl !== 0; this.m = mk({ BAKED: 1, ENV2: 1, ...(this.refl ? { REFL: 1 } : {}) }); this.mDyn = mk({ ENV2: 1 }); const g = geom(p, M.gar); g.setAttribute('li', new THREE.BufferAttribute(p.arr(M.gar.li), 4, true)); this.mesh = new THREE.Mesh(g, this.m); this.mesh.matrixAutoUpdate = false; scene.add(this.mesh); this.mesh.frustumCulled = false; this.geo = {}; for (const k in M) if (M[k].nv && k !== 'gar') this.geo[k] = geom(p, M[k]);
    this.mProp = pbr({}); // gear carried by people: lit by the shared model so that it also works outside
    const v = M.vol, f = p.arr(v.a), h = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) h[i] = THREE.DataUtils.toHalfFloat(f[i]); const t = new THREE.Data3DTexture(h, v.n[0], v.n[1], 18); t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; G.uVol.value = t; G.uV0.value.set(...v.lo); G.uV1.value.set(...v.hi); G.uR0.value.set(...GAR.lo, 0); G.uR1.value.set(...GAR.hi, .62); G.uGP.value.set(...GAR.probe);
    if (this.refl) { this.rt = new THREE.WebGLRenderTarget(512, 256, { type: q.type ?? THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); this.vc = new THREE.PerspectiveCamera(); this.vc.layers.set(1); this.U.uRf.value = this.rt.texture; }
  }
  dyn(k, mat) { return new THREE.Mesh(this.geo[k], mat || this.mProp); }
  probe(r, size = 128) { // reflections of the room itself
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: this.q.type ?? THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(.15, 400, rt), e = G.uEnvI.value, c0 = G.uEnvG.value; cc.position.set(...GAR.probe); G.uEnvI.value = 0; const a = G.uR0.value.w; G.uR0.value.w = 0; cc.update(r, this.scene); G.uR0.value.w = a; G.uEnvI.value = e; G.uEnvG.value = rt.texture; G.uGLod.value = Math.log2(size) - .5; void c0;
  }
  on(p) { const d = Math.hypot(p.x - GAR.x, p.z - GAR.z), v = d < 150; this.mesh.visible = v; G.uR0.value.w = d < 70 ? 1 : 0; return v; }
  // mirror image of everything on layer 1 (car, people, gear) in the epoxy floor
  reflect(r, cam) {
    const inn = cam.position.x > GAR.lo[0] - 1 && cam.position.x < GAR.hi[0] + 6 && Math.abs(cam.position.z - GAR.z) < 9; this.U.uRfK.value = inn && this.refl ? 1 : 0; if (!inn || !this.refl) return; const v = this.vc, m = cam.matrixWorld.elements; cam.updateMatrixWorld(); const p = cam.position, d = new THREE.Vector3(-m[8], -m[9], -m[10]), u = new THREE.Vector3(m[4], m[5], m[6]); v.position.set(p.x, -p.y, p.z); v.up.set(u.x, -u.y, u.z); v.lookAt(p.x + d.x, -(p.y + d.y), p.z + d.z); v.near = cam.near; v.far = 60; v.projectionMatrix.copy(cam.projectionMatrix); v.projectionMatrixInverse.copy(cam.projectionMatrixInverse); v.updateMatrixWorld(); this.U.uRM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const c = r.getClearColor(new THREE.Color()).getHex(), a = r.getClearAlpha(); r.setClearColor(0, 0); this.U.uRf.value = null; r.setRenderTarget(this.rt); r.autoClear = true; r.render(this.scene, v); r.setRenderTarget(null); this.U.uRf.value = this.rt.texture; r.setClearColor(c, a);
  }
  resize(w, h) { if (this.rt) { const k = 512 / Math.max(w, h); this.rt.setSize(512, Math.max(128, Math.round(h * k))); } }
}
