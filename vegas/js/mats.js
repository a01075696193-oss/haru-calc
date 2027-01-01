// Shared lighting model.  Every surface in the game goes through shade(): baked light field + floodlights + blended env probes.
import * as THREE from '../vendor/three.module.min.js';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), col = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);
const black = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();
const cube0 = (() => { const f = () => { const c = document.createElement('canvas'); c.width = c.height = 2; const x = c.getContext('2d'); x.fillStyle = '#101218'; x.fillRect(0, 0, 2, 2); return c; }; const t = new THREE.CubeTexture([f(), f(), f(), f(), f(), f()]); t.needsUpdate = true; return t; })();
const vol0 = (() => { const t = new THREE.Data3DTexture(new Uint8Array([90, 90, 90, 255]), 1, 1, 1); t.needsUpdate = true; return t; })();
export const NL = 4;
export const G = {
  uTime: { value: 0 }, uSky: { value: col('#26304a', .5) }, uGnd: { value: col('#1a1614', .5) }, uKeyDir: { value: V3(.3, .9, .2).normalize() }, uKeyCol: { value: col('#ffffff', 0) },
  uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, 10, 0, 0)) }, uLC: { value: Array.from({ length: NL }, () => new THREE.Vector3(1, 1, 1)) },
  uEnvA: { value: cube0 }, uEnvB: { value: cube0 }, uEnvK: { value: 0 }, uEnvI: { value: 1 }, uEnvLod: { value: 6 },
  uField: { value: black }, uFRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uFInt: { value: 0 },
  uVol: { value: vol0 }, uEnvG: { value: cube0 }, uR0: { value: new THREE.Vector4(0, 0, 0, 0) }, uR1: { value: new THREE.Vector4(1, 1, 1, 1) }, uV0: { value: V3(0, 0, 0) }, uV1: { value: V3(1, 1, 1) }, uGP: { value: V3(0, 0, 0) }, uGLod: { value: 6 }, uCk: { value: 0 },
  uFogC: { value: col('#0a0d18') }, uFogD: { value: .0006 }, uExpo: { value: 1 }, uBake: { value: 0 },
};
export const LIGHT = /* glsl */`
precision highp float; precision highp sampler2D; precision mediump samplerCube;
uniform float uTime,uEnvK,uEnvI,uEnvLod,uFInt,uFogD,uExpo; uniform vec3 uSky,uGnd,uKeyDir,uKeyCol,uFogC; uniform vec4 uLP[${NL}]; uniform vec3 uLC[${NL}]; uniform samplerCube uEnvA,uEnvB; uniform sampler2D uField; uniform vec4 uFRect; uniform highp sampler3D uVol; uniform samplerCube uEnvG; uniform vec4 uR0,uR1; uniform vec3 uV0,uV1,uGP; uniform float uGLod;
vec3 s2l(vec3 c){return c*(c*(c*.305306011+.682171111)+.012522878);}
float h11(float p){p=fract(p*.1031);p*=p+33.33;return fract(p*(p+p));}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
vec3 env(vec3 r,float l){vec3 a=textureLod(uEnvA,r,l).rgb;
#ifdef ENV2
a=mix(a,textureLod(uEnvB,r,l).rgb,uEnvK);
#endif
return (a.r>=0.&&a.g>=0.&&a.b>=0.?min(a,vec3(48.)):vec3(.02))*uEnvI;}
vec3 field(vec3 p){return uFInt>0.?texture2D(uField,(p.xz-uFRect.xy)*uFRect.zw).rgb*uFInt:vec3(0.);}
float room(vec3 p){if(uR0.w<=0.)return 0.;vec2 a=smoothstep(uR0.xz-.30,uR0.xz+.05,p.xz)*(1.-smoothstep(vec2(uR1.x-.7,uR1.z-.05),vec2(uR1.x+2.2,uR1.z+.30),p.xz));return a.x*a.y*step(p.y,uR1.y+.2);}
vec3 vslab(vec3 q,float d){return texture(uVol,vec3(q.x,q.z,(d*3.+q.y*2.+.5)/18.)).rgb;}
vec3 indoor(vec3 p,vec3 n){vec3 q=clamp((p-uV0)/(uV1-uV0),0.,1.);q.x=(q.x*7.+.5)/8.;q.z=(q.z*5.+.5)/6.;vec3 w=n*n;return (w.x*vslab(q,n.x>0.?0.:1.)+w.z*vslab(q,n.z<0.?2.:3.)+w.y*vslab(q,n.y>0.?4.:5.))*uR1.w;}
vec3 envG(vec3 p,vec3 r,float l){vec3 a=(uR0.xyz-p)/r,b=(vec3(uR1.x,3.52,uR1.z)-p)/r,m=max(a,b);float t=max(.0,min(min(m.x,m.y),m.z));return min(textureLod(uEnvG,p+r*t-uGP,l*uGLod).rgb,vec3(40.));}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.1416*d*d+1e-5);}
vec2 ab(float r,float nv){vec4 q=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y;return vec2(-1.04,1.04)*a+q.zw;}
vec3 fogit(vec3 c,vec3 p){float d=distance(p,cameraPosition),h=exp(-max(p.y,0.)*.012);return mix(c,uFogC,(1.-exp(-d*uFogD))*mix(.55,1.,h));}
vec3 shade(vec3 P,vec3 N,vec3 V,vec3 alb,float ro,float me,float coat,float ao,float wrap){
  vec3 nx=dFdx(N),ny=dFdy(N);float kr=min(.55*(dot(nx,nx)+dot(ny,ny)),.20);ro=sqrt(sqrt(min(1.,ro*ro*ro*ro+kr)));float ck=sqrt(sqrt(kr));vec3 F0=mix(vec3(.04),alb,me),dif=alb*(1.-me);float nv=clamp(dot(N,V),.02,1.);vec3 R=reflect(-V,N);
  float rm=room(P);vec3 fl=field(P+N*1.2);vec3 amb=mix(uGnd,uSky,N.y*.5+.5)+fl*(.25+.25*N.y+.14*wrap);if(rm>0.)amb=mix(amb,indoor(P,N),rm);vec3 c=dif*amb*ao;vec3 sp=vec3(0.),cs=vec3(0.);float a=max(ro*ro,.015);
  float kd=max(0.,(dot(N,uKeyDir)+wrap)/(1.+wrap));c+=dif*uKeyCol*kd*mix(ao,1.,.5);{vec3 H=normalize(uKeyDir+V);sp+=uKeyCol*ggx(max(dot(N,H),0.),a)*.25*step(.0,dot(N,uKeyDir));}
  for(int i=0;i<${NL};i++){vec3 L=uLP[i].xyz-P;float d2=dot(L,L);if(uLP[i].w>0.){L*=inversesqrt(d2);float at=uLP[i].w/(d2+1.)*(1.-rm);vec3 lc=uLC[i]*at;float nl=max(0.,(dot(N,L)+wrap)/(1.+wrap));c+=dif*lc*nl*mix(ao,1.,.4);vec3 H=normalize(L+V);float nh=max(dot(N,H),0.);sp+=lc*ggx(nh,a)*.25*step(0.,dot(N,L));if(coat>0.)cs+=lc*ggx(nh,max(.012,ck*ck))*.25*step(0.,dot(N,L));}}
  vec2 b=ab(ro,nv);float so=clamp(ao*ao*1.3,0.,1.);vec3 e1=env(R,ro*uEnvLod);if(rm>0.)e1=mix(e1,envG(P,R,ro),rm);c+=(e1*so+sp*mix(so,1.,.4))*(F0*b.x+b.y);
  if(coat>0.){float f=(.04+.96*pow(1.-nv,5.))*coat;vec3 e2=env(R,.6+ck*5.);if(rm>0.)e2=mix(e2,envG(P,R,.05+ck*.8),rm);c=c*(1.-f)+(e2*so+cs*mix(so,1.,.5))*f;}
  return c;}
`;
// object-space 2x2 twill, returns normal offset (xy) and tone (z); fades out before it can alias
const DETAIL = /* glsl */`
vec3 twill(vec2 p,float fw){vec2 c=floor(p),f=p-c-.5;float t=step(mod(c.x-c.y,4.),1.5);float k=1.-smoothstep(.25,.75,fw);return vec3(mix(vec2(0.,f.y),vec2(f.x,0.),t)*1.1,mix(.72,1.28,t)-1.)*vec3(k,k,k);}
`;
const common = u => ({ ...G, ...u });
export function pbr(o = {}) {
  const d = {}; for (const k of ['INST', 'SKIN', 'LIVERY', 'RIVAL', 'PLATE', 'HELMET', 'GLOVE', 'TYRE', 'LEDS', 'MORPH', 'HERO', 'CLIP', 'ENV2', 'CK']) if (o[k]) d[k] = 1; d.ENV2 = 1; Object.assign(d, o.defines || {});
  return new THREE.ShaderMaterial({
    defines: d, uniforms: common(o.uniforms || {}), side: o.side || THREE.FrontSide, transparent: !!o.transparent, depthWrite: o.depthWrite !== false,
    vertexShader: /* glsl */`
precision highp float; attribute vec4 nrm,col,mat; varying vec3 vP,vN,vO,vON; varying vec2 vUv; varying vec4 vC,vM; varying float vA;
#ifdef RIVAL
attribute vec4 iA,iB,iC; varying vec3 c1,c2,c3; varying vec2 vPat;
#endif
#ifdef TYRE
varying vec3 vTy; 
#ifdef INST
attribute vec4 iT;
#else
uniform vec4 uTy;
#endif
#endif
#ifdef MORPH
attribute vec3 p1,p2; attribute vec4 p1n,p2n; attribute float seam; uniform vec2 uMo; varying float vSeam;
#endif
void main(){vec3 p=position,n=nrm.xyz;
#ifdef MORPH
p+=(p1-position)*uMo.x+(p2-position)*uMo.y;n+=(p1n.xyz-nrm.xyz)*uMo.x+(p2n.xyz-nrm.xyz)*uMo.y;vSeam=seam;
#endif
#ifdef INST
mat4 M=modelMatrix*instanceMatrix;
#else
mat4 M=modelMatrix;
#endif
#ifdef RIVAL
c1=iA.rgb;c2=iB.rgb;c3=iC.rgb;vPat=vec2(iA.w,iB.w);
#endif
#ifdef TYRE
#ifdef INST
vTy=iT.xyz;
#else
vTy=uTy.xyz;
#endif
#endif
vec4 w=M*vec4(p,1.);vP=w.xyz;vN=mat3(M)*n;vO=p;vON=n;vUv=uv;vA=clamp(nrm.w,0.,1.);
#ifndef NOCOL
vC=col;vM=mat;
#else
vC=vec4(1.);vM=vec4(.6,0.,0.,0.);
#endif
gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: LIGHT + DETAIL + /* glsl */`
varying vec3 vP,vN,vO,vON; varying vec2 vUv; varying vec4 vC,vM; varying float vA; uniform sampler2D map,map2; uniform vec3 uTint; uniform float uFade,uCk;
#ifdef RIVAL
varying vec3 c1,c2,c3; varying vec2 vPat;
#endif
#ifdef TYRE
varying vec3 vTy;
#endif
#ifdef MORPH
varying float vSeam;
#endif
#ifdef LEDS
uniform vec3 uLed[24];
#endif
void main(){
vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.),V=normalize(cameraPosition-vP);vec3 alb=s2l(vC.rgb);float ro=vM.x,me=vM.y,coat=vM.z,ao=vA;vec3 em=vec3(0.);float det=floor(vM.w*255.+.5);
#if defined(LIVERY)
if(det==5.)alb=texture2D(map,vUv).rgb;
#elif defined(RIVAL)
if(det==5.){vec4 a=texture2D(map,vUv);vec3 b=texture2D(map2,vUv).rgb;vec2 z=vPat.x<.5?a.rg:a.ba;alb=mix(mix(c1,c2,z.x),c3,z.y);float lu=dot(alb,vec3(.3,.6,.1));alb=mix(alb,lu>.35?vec3(.012):vec3(.85),b.r);alb*=1.-.6*b.g;}
else if(det==7.)alb=mix(c1,c3,smoothstep(.0,.02,abs(vO.x)-.035)*step(vO.y,.86)*.0+step(.90,vO.y));
#elif defined(HELMET)
if(det==6.)alb=texture2D(map,vUv).rgb;
#elif defined(PLATE)
{vec4 t=texture2D(map,vUv);vec2 q=vO.xy*455.;vec3 w=twill(q,max(fwidth(q.x),fwidth(q.y)));alb=t.rgb*mix(1.+w.z,1.,t.a);ro=.33;coat=.85;N=normalize(N+vec3(w.xy*(1.-t.a)*.55,0.)*1.);}
#elif defined(GLOVE)
alb=texture2D(map,vUv).rgb;
#ifdef MORPH
alb=mix(alb,vec3(.011,.0115,.014),vSeam*.94);
#endif
ro=.86;{float f=vn(vO.xy*2600.+vO.z*1900.);float k=1.-smoothstep(.0006,.0016,fwidth(vO.x)+fwidth(vO.z));alb*=1.+(f-.5)*.34*k;N=normalize(N+(vec3(vn(vO.yz*1500.),vn(vO.zx*1500.+7.),vn(vO.xy*1500.+3.))-.5)*.32*k);}
#elif defined(TYRE)
{vec2 u=vec2(-vUv.y*2.,vUv.x);vec3 t=texture2D(map,u).rgb;float b=clamp(vTy.y,0.,1.);float m=mix(t.g,t.b,b);float wear=clamp(vTy.z,0.,1.);alb=vec3(.022+.010*(t.r-.45)*2.)*mix(1.,.75,wear);vec3 cc=vTy.x<.5?vec3(.85,.02,.03):vTy.x<1.5?vec3(.95,.62,.01):vec3(.82);alb=mix(alb,cc,m*.92);ro=mix(.86,.62,wear*.7);float tr=1.-smoothstep(.55,.64,abs(vUv.x*2.-1.));float gr=vn(vec2(vUv.y*260.,vUv.x*38.));alb*=1.+tr*(gr-.5)*(.18+1.1*wear)*(1.-b);}
#endif
if(det==1.){vec3 an=abs(vON);vec2 q=(an.x>an.y&&an.x>an.z?vO.zy:an.y>an.z?vO.xz:vO.xy)*300.;vec3 w=twill(q,max(fwidth(q.x),fwidth(q.y)));alb*=1.+w.z*.9;ro=clamp(ro+w.z*.10,.1,1.);N=normalize(N+w.x*dFdx(vP)*0.+vec3(w.x,0.,w.y)*.15);}
else if(det==2.){float k=1.-smoothstep(.0007,.002,fwidth(vO.x)+fwidth(vO.y));alb*=1.+(vn(vO.xy*1700.+vO.z*900.)-.5)*.5*k;}
else if(det==3.){alb*=.9+.2*vn(vec2(atan(vO.y,vO.x)*30.,length(vO.xy)*4000.));}
else if(det==4.){vec2 q=vUv*vec2(520.,440.);float k=1.-smoothstep(.3,.8,max(fwidth(q.x),fwidth(q.y)));vec2 f=fract(q)-.5;alb*=1.-.35*k*smoothstep(.2,.48,max(abs(f.x),abs(f.y)));}
#ifdef LEDS
{int g=int(vC.a*255.+.5);if(g>0){em=uLed[g]*(.35+.65*max(dot(N,V),0.));alb*=.35;}}
#endif
#ifdef EMIS
em+=alb*EMIS;
#endif
#ifdef CLIP
if(uFade<1.){vec2 q=mod(gl_FragCoord.xy,4.);float th=mod(q.x*3.+q.y*5.,16.)/16.+.03;if(uFade<th)discard;}
#endif
vec3 c=shade(vP,N,V,alb,ro,me,coat,ao,0.)+em;
#ifdef FOG
c=fogit(c,vP);
#endif
#ifdef CK
gl_FragColor=vec4(c,uCk);
#else
gl_FragColor=vec4(c,1.);
#endif
}` });
}
export const white = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
