// The black SUV that brings the driver to the circuit: baked cabin with passing street light, opening door, outside body
import * as THREE from '../vendor/three.module.min.js';
import { loadPack, geom } from './pack.js';
import { G, LIGHT, pbr } from './mats.js';
import { shadowMat } from './car.js';
const VERT = `precision highp float;attribute vec4 nrm,col,mat,li;varying vec3 vP,vN,vO;varying vec2 vUv;varying vec4 vC,vM,vL;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vO=position;vN=mat3(modelMatrix)*nrm.xyz;vUv=uv;vC=col;vM=mat;vL=li;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FRAG = LIGHT + `varying vec3 vP,vN,vO;varying vec2 vUv;varying vec4 vC,vM,vL;uniform sampler2D map;uniform float uSw,uLit,uDoor;uniform vec3 uOut;
void main(){vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.),V=normalize(cameraPosition-vP);float det=floor(vM.w*255.+.5);vec3 alb=s2l(vC.rgb),em=vec3(0.);float ro=vM.x,me=vM.y,coat=vM.z,vis=vL.a;
if(det==12.){em=texture2D(map,vUv).rgb*.85;alb=vec3(.01);}else if(det==14.){em=alb*vC.a*2.6;alb*=.2;}
float y=vO.z+uSw,b=mod(y,20.)-10.;float sw=exp(-b*b*1.1)*smoothstep(.0,.25,vis);vec3 L=vL.rgb*vL.rgb*4.*(uLit*.9)+vec3(.040,.038,.046)+vis*(uOut*.55+vec3(1.,.90,.76)*sw*2.1*step(.001,uSw)+uDoor*vec3(.55,.5,.5));
float nv=clamp(dot(N,V),.02,1.);vec3 R=reflect(-V,N),F0=mix(vec3(.04),alb,me);vec2 k=ab(ro,nv);float so=clamp(vis*1.3+.10,0.,1.);vec3 e=env(R,ro*uEnvLod)*so*.8+vL.rgb*vL.rgb*.9*uLit;vec3 c=alb*(1.-me)*L+e*(F0*k.x+k.y);if(coat>0.){float f=(.04+.96*pow(1.-nv,5.))*coat;c=c*(1.-f)+(env(R,.4)*so*.8+vL.rgb*vL.rgb*uLit)*f;}gl_FragColor=vec4(c+em,1.);}`;
export async function loadSuv() { return loadPack('assets/suv.json'); }
export class Suv {
  constructor(p, map, scene) {
    const M = p.meta, g = this.root = new THREE.Group(); scene.add(g); this.U = { ...G, map: { value: map }, uSw: { value: 0 }, uLit: { value: 1.7 }, uDoor: { value: 0 }, uOut: { value: new THREE.Vector3(.30, .28, .34) } }; const m = this.m = new THREE.ShaderMaterial({ uniforms: this.U, defines: { ENV2: 1 }, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: FRAG });
    const mk = (k, mat, par = g) => { const q = geom(p, M[k]); if (M[k].li) q.setAttribute('li', new THREE.BufferAttribute(p.arr(M[k].li), 4, true)); const o = new THREE.Mesh(q, mat); par.add(o); return o; };
    this.inn = mk('inn', m); this.hood = mk('hood', m); const c = new THREE.Vector3(-.38, 1.02, -.70), tilt = .419; const hub = new THREE.Group(); hub.position.copy(c); hub.rotation.x = tilt * 0; g.add(hub); this.hub = hub; this.stw = new THREE.Group(); hub.add(this.stw); const w = mk('stw', m, this.stw); w.position.copy(c).multiplyScalar(-1); this.ax = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    this.hinge = new THREE.Group(); this.hinge.position.set(.90, 0, .19); g.add(this.hinge); this.door = mk('door', m, this.hinge); this.door.position.set(-.90, 0, -.19);
    const glm = new THREE.ShaderMaterial({ uniforms: this.U, defines: { ENV2: 1 }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERT.replace('vL=li;', 'vL=vec4(0.);').replace(',li;', ';').replace('attribute vec4 nrm,col,mat;', 'attribute vec4 nrm,col,mat;'), fragmentShader: LIGHT + 'varying vec3 vP,vN,vO;varying vec2 vUv;varying vec4 vC,vM,vL;uniform float uLit;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);float nv=abs(dot(N,V));if(dot(N,V)<0.)N=-N;vec3 R=reflect(-V,N);float f=.035+.9*pow(1.-nv,5.);vec3 c=env(R,1.)*f*.5+uLit*vec3(1.,.08,.30)*.05*exp(-pow((vO.y-1.22-.05*sin(vO.z*2.))/.012,2.));float sm=smoothstep(.55,.9,vn(vO.zy*vec2(3.,9.)))*.012;gl_FragColor=vec4(c+sm*(field(vP)+.02),.16+f*.4);}' }); glm.blending = THREE.CustomBlending; glm.blendSrc = THREE.OneFactor; glm.blendDst = THREE.OneMinusSrcAlphaFactor; this.gls = mk('gls', glm); this.gls.renderOrder = 20; this.glsd = mk('glsd', glm, this.hinge); this.glsd.position.set(-.90, 0, -.19); this.glsd.renderOrder = 20;
    this.mExt = new THREE.ShaderMaterial({ uniforms: this.U, defines: { ENV2: 1 }, side: THREE.DoubleSide, vertexShader: VERT.replace('vL=li;', 'vL=vec4(.0,.0,.0,clamp(.25+position.y*.7,0.,1.));').replace(',li;', ';'), fragmentShader: FRAG.replace('uOut*.55+vec3(1.,.90,.76)*sw*2.1*step(.001,uSw)+uDoor*vec3(.55,.5,.5)', 'field(vP+N)*.8+uSky') }); this.ext = mk('ext', this.mExt); this.ext.visible = false;
    this.sh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.9).rotateX(-Math.PI / 2), shadowMat()); this.sh.position.y = .012; this.sh.renderOrder = 1; g.add(this.sh);
  }
  steer(a) { this.stw.setRotationFromAxisAngle(this.ax, a); }
  open(k) { this.hinge.rotation.y = 1.18 * k; this.U.uDoor.value = k * .8; }
  inside(on) { this.ext.visible = !on; this.hood.visible = on; this.gls.visible = this.glsd.visible = on; }
}
