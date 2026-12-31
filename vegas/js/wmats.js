// World materials: asphalt, structures, facades, LED screens, fences, glows, sky, crowd sprites
import * as THREE from 'three';
import { G, LIGHT } from './mats.js';
const VS = (x = '', y = '') => `precision highp float;attribute vec4 nrm,col,mat;varying vec3 vP,vN;varying vec2 vUv;varying vec4 vC,vM;${x}void main(){vec4 w=modelMatrix*vec4(position,1.);vN=mat3(modelMatrix)*nrm.xyz;vUv=uv;vC=col;vM=mat;${y}vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FH = LIGHT + 'varying vec3 vP,vN;varying vec2 vUv;varying vec4 vC,vM;';
export const LAMP = { gap: 40, d: 3.6, h: 12.4 };
export const RU = { uCamT: { value: new THREE.Vector4(0, 0, 1, 0) }, uLen: { value: 6600 }, uWet: { value: 0 } };
const mk = o => new THREE.ShaderMaterial(o);
export function roadMat(T) {
  return mk({ uniforms: { ...G, ...RU, aM: { value: T.asphalt }, aN: { value: T.asphaltN }, ads: { value: T.ads } }, defines: { ENV2: 1 }, vertexShader: VS(), fragmentShader: FH + `uniform sampler2D aM,aN,ads;uniform vec4 uCamT;uniform float uLen,uWet;
float ln(float x,float c,float w,float fw){return 1.-smoothstep(w,w+fw,abs(x-c));}
float bx(vec2 p,vec2 a,vec2 b,vec2 f){vec2 q=smoothstep(a-f,a,p)*(1.-smoothstep(b,b+f,p));return q.x*q.y;}
void main(){vec3 V=cameraPosition-vP;float D=length(V);V/=D;vec2 w=vP.xz;float kind=floor(vC.a*255.+.5);float nf=1.-smoothstep(10.,46.,D);
float g=texture2D(aM,w*.31).r,g2=texture2D(aM,w*.083+.37).r;float big=vn(w*.21)*.5+vn(w*.045)*.5;float fine=mix(.5,g,nf*.85+.15)*.7+g2*.3;
vec3 nm=texture2D(aN,w*.31).xyz*2.-1.;vec3 N=normalize(vec3(nm.x*1.25*nf,1.,-nm.y*1.25*nf));
vec3 alb=vec3(.046,.048,.054)*(.16+1.62*fine)*(.66+.68*big);float ro=.55-.16*big;float paint=0.;vec3 pc=vec3(.66);float s=vUv.x,d=vUv.y;vec2 fw=vec2(fwidth(s),fwidth(d))+1e-4;float ls=.0;
if(kind<.5){float hw=7.,line=vC.r*20.-10.,brk=vC.g;float ad=abs(d);
 if(ad<hw){float rl=exp(-pow((d-line)/1.55,2.)),t2=exp(-pow((abs(d-line)-.78)/.30,2.));float st=vn(vec2(d*7.,s*.018));alb*=1.-rl*(.34+.20*big)-t2*(.16+.30*brk)*(.6+.8*st);ro-=.16*rl+.06*t2;
  float sk=vn(vec2(d*2.3+floor(s/57.)*13.,s*.013));alb*=1.-.35*smoothstep(.80,.93,sk)*brk; // braking marks
  alb*=1.-.22*ln(abs(d),2.42,.018,fw.y*1.5)*(1.-smoothstep(.02,.09,fw.y));
  paint=ln(ad,hw-.18,.075,fw.y);float ss=s>uLen*.5?s-uLen:s;
  if(ss>-190.&&ss<3.){vec2 f2=fw*1.2;float k=floor((-ss-1.)/8.);float lat=mod(k,2.)<.5?-3.1:3.1;float q=-ss-8.*k-8.;if(k>=0.&&k<22.){vec2 z=vec2(q+7.,d-lat);float b=bx(z,vec2(-.10,-1.35),vec2(.10,1.35),f2);b=max(b,bx(z,vec2(-.10,-1.35),vec2(1.0,-1.23),f2));b=max(b,bx(z,vec2(-.10,1.23),vec2(1.0,1.35),f2));paint=max(paint,b);}
   float c=bx(vec2(ss,d),vec2(-.9,-hw),vec2(.3,hw),f2);if(c>0.){vec2 q2=floor(vec2(ss,d)/.3);float ch=mod(q2.x+q2.y,2.);ch=mix(ch,.5,smoothstep(.1,.4,max(fw.x,fw.y)));alb=mix(alb,mix(vec3(.02),vec3(.7),ch),c);ro=mix(ro,.45,c);}}
 }else{float sp=mod(s*.16+ad*.35,2.);float edge=smoothstep(hw+.9,hw+1.6,ad);vec3 c1=vec3(.10,.018,.20),c2=vec3(.42,.02,.13);float tt=smoothstep(1.-.04,1.,sp)*(1.-smoothstep(1.96,2.,sp));vec3 ro1=mix(c1,c2,tt)*(.7+.6*fine);alb=mix(alb*.9,ro1,edge*vC.b);ro=mix(ro,.5,edge*vC.b);}
}else if(kind<1.5){ // pit lane: smooth concrete with box markings
 alb=vec3(.115,.118,.124)*(.62+.55*fine)*(.85+.3*big);ro=.46;float a=-d;alb*=1.-.25*exp(-pow((a-13.4)/1.6,2.));paint=max(ln(a,15.85,.06,fw.y),ln(a,11.05,.06,fw.y));
 if(vC.b>.5){vec2 q=vec2(mod(s+90.+6.,16.)-8.,a-18.5);vec2 f2=fw*1.3;float b=bx(q,vec2(-3.4,-1.75),vec2(3.4,-1.65),f2);b=max(b,bx(q,vec2(-3.4,1.65),vec2(3.4,1.75),f2));b=max(b,bx(q,vec2(3.25,-1.75),vec2(3.4,1.75),f2));for(int i=0;i<4;i++){vec2 e=q-vec2(i<2?1.75:-1.65,mod(float(i),2.)<.5?-.8:.8);b=max(b,bx(abs(e),vec2(.30,.18),vec2(.38,.26),f2)*step(.1,1.));}pc=mix(vec3(.8),vec3(.95,.62,.02),step(3.2,abs(q.x)));paint=max(paint,b);}
}else if(kind<2.5){alb=vec3(.030,.031,.036)*(.8+.4*big);ro=.20+.10*fine;N=vec3(0.,1.,0.);vec2 t=abs(fract(w/1.2)-.5);float jl=smoothstep(.5-.006-fwidth(w.x),.5,max(t.x,t.y));alb*=1.-.45*jl;} // paddock tiles
else if(kind<3.5){float n=vn(w*46.)*.5+vn(w*17.)*.5;alb=vec3(.62,.010,.085)*(.45+.55*n);ro=.95;N=vec3(0.,1.,0.);paint=ln(abs(vUv.y),1.62,.05,fw.y)*1.;pc=vec3(.8,.62,.2);} // carpet
else if(kind<4.5){float ad=abs(d);alb*=1.15;paint=ln(ad,6.6,.07,fw.y);float ds=step(fract(s/12.),.35);paint=max(paint,ln(ad,3.3,.07,fw.y)*ds);float yl=max(ln(d,.16,.06,fw.y),ln(d,-.16,.06,fw.y));pc=mix(pc,vec3(.75,.48,.02),yl);paint=max(paint,yl);} // boulevard
else {alb=vec3(.030,.033,.034)*(.6+.8*big)*(.7+.6*fine);ro=.8;}
alb=mix(alb,pc*(.72+.35*fine),paint*.92);ro=mix(ro,.5,paint);ro=mix(ro,.12,uWet);
vec3 fl=field(vP);vec3 lit=alb*(fl*(.80+.35*dot(N,normalize(vec3(.35,.8,.25))))+uSky*.8);
// analytic streaks of the floodlight towers (track space)
vec3 sp=vec3(0.);if(kind<1.5){vec3 v=vec3(uCamT.x-s,uCamT.z,uCamT.y-d);if(v.x>uLen*.5)v.x-=uLen;if(v.x<-uLen*.5)v.x+=uLen;v=normalize(v);float dir=v.x<0.?1.:-1.;float k0=floor(s/${LAMP.gap}.)+(dir>0.?1.:0.);float a=clamp(ro*ro*.62,.06,.5);float gz=pow(1.-clamp(v.y,0.,1.),4.);vec3 n=normalize(vec3(N.x,1.,N.z)*vec3(.55,1.,.55));
 for(int i=0;i<3;i++){float k=k0+dir*float(i);float side=mod(k,2.)<.5?1.:-1.;vec3 L=vec3(k*${LAMP.gap}.-s,${LAMP.h},side*(7.+${LAMP.d}-2.)-d);float l2=dot(L,L);L*=inversesqrt(l2);vec3 H=normalize(L+v);float nh=clamp(dot(n,H),0.,1.);sp+=ggx(nh,a)*(.05+.95*gz)*vec3(1.,.97,.92)*62./(l2+90.);}sp*=mix(.6,1.,fine)*(1.-paint*.3)*uFInt;}
float nv=clamp(dot(N,V),0.,1.);float fr=.04+.92*pow(1.-nv,4.)*(1.-ro*.62);vec3 R=reflect(-V,normalize(mix(N,vec3(0.,1.,0.),.5)));R.y=abs(R.y);vec3 er=env(R,1.2+ro*4.2);lit+=er*fr*(.6+.8*fine)+sp*.075*(.55+.9*fine);
gl_FragColor=vec4(fogit(lit,vP),1.);}` });
}
export const statMat = () => mk({ uniforms: { ...G }, defines: { ENV2: 1 }, vertexShader: VS(), fragmentShader: FH + `void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);vec3 a=s2l(vC.rgb);float e=vC.a*vC.a*22.;float id=floor(vM.z*255.+.5);
if(id==1.)e*=.25+1.1*smoothstep(.35,1.,fract(vUv.x*.12-uTime*.9));else if(id==2.)e*=step(.5,fract(uTime*1.3+vUv.x));else if(id==3.)e*=.6+.4*sin(uTime*2.+vP.x*.05+vP.z*.05);else if(id==4.){float h=fract(vUv.x*.02+vUv.y*.012-uTime*.11);a=clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);a=a*a;}
vec3 fl=field(vP+N*2.2);vec3 c=a*(mix(uGnd,uSky,N.y*.5+.5)+fl*(.56+.44*N.y));if(vM.y>0.){float nv=clamp(dot(N,V),0.,1.);c=c*(1.-vM.y*.6)+env(reflect(-V,N),vM.x*6.)*mix(vec3(.05),a,vM.y)*(vM.y+.6*pow(1.-nv,5.));}gl_FragColor=vec4(fogit(c+a*e,vP),1.);}` });
export const adMat = (T, led) => mk({ uniforms: { ...G, t: { value: T } }, defines: { ENV2: 1, ...(led ? { LED: 1 } : {}) }, vertexShader: VS(), fragmentShader: FH + `uniform sampler2D t;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
#ifdef LED
vec2 u=vUv;float sl=floor(vM.x*255.+.5),T=uTime*.16+vM.y*7.;float k=floor(T),f=fract(T);float a=mod(sl+k*3.,8.),b=mod(sl+(k+1.)*3.,8.);float w=smoothstep(.93,1.,f);vec2 q=clamp(u,.004,.996);float wip=step(1.-w,u.x+.0001);float id=mix(a,b,wip*step(.001,w));vec2 c0=vec2(mod(id,2.),floor(id*.5));vec3 c=texture2D(t,(c0+vec2(q.x,1.-q.y))*vec2(.5,.25)).rgb;c=c*c*(.6+.4*c)*1.0;vec2 px=u*vM.zw*255.*vec2(8.,8.);float fw=max(fwidth(px.x),fwidth(px.y));vec2 g=abs(fract(px)-.5);c*=mix(1.35*(1.-smoothstep(.28,.46,max(g.x,g.y))),1.,smoothstep(.25,.7,fw));c*=vC.a*5.2;c+=.015;gl_FragColor=vec4(fogit(c,vP),1.);
#else
vec3 a=texture2D(t,vUv).rgb;vec3 fl=field(vP+N*2.);vec3 c=a*(mix(uGnd,uSky,.5)+fl*.62+vC.a*2.);c*=.55+.45*smoothstep(0.,.35,vP.y);float nv=clamp(dot(N,V),0.,1.);c+=env(reflect(-V,N),2.6)*(.03+.35*pow(1.-nv,5.));gl_FragColor=vec4(fogit(c,vP),1.);
#endif
}` });
// hotels and towers: windows, curtain walls, LED fins; every pattern is filtered to its mean with distance
export const facadeMat = () => mk({ uniforms: { ...G }, defines: { ENV2: 1 }, vertexShader: VS('varying float vH;', 'vH=position.y;'), fragmentShader: FH + `varying float vH;
float bar(float x,float a,float b,float f){return smoothstep(a-f,a+f,x)-smoothstep(b-f,b+f,x);}
vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}
void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);vec3 base=s2l(vC.rgb);float st=floor(vC.a*255.+.5),seed=floor(vM.x*255.+.5),hu=vM.y,lit=vM.z,sc=.7+vM.w*1.6;
vec2 cell=(st==1.?vec2(3.0,3.3):st==2.?vec2(5.2,3.5):st==3.?vec2(1.9,3.2):vec2(3.7,3.1))*sc;vec2 q=vUv/cell,i=floor(q),f=fract(q),w=fwidth(q)*.8+1e-4;float far=smoothstep(.22,.75,max(w.x,w.y));
float win=st==1.?bar(f.x,.24,.76,w.x)*bar(f.y,.20,.80,w.y):st==2.?bar(f.x,.03,.97,w.x)*bar(f.y,.30,.92,w.y):bar(f.x,.08,.92,w.x)*bar(f.y,.14,.88,w.y);win=clamp(win,0.,1.);float mean=st==1.?.31:st==2.?.58:.62;
float r=h21(i+seed*17.3),r2=h21(i*1.7+seed*3.1),on=step(1.-lit,r);vec3 wc=mix(vec3(1.,.66,.34),mix(vec3(1.,.84,.62),vec3(.62,.80,1.),step(.86,r2)),step(.5,r2))*(.25+1.1*r2*r2);float cur=mix(1.,.45,step(.6,r2)*step(.5,fract(q.x*2.)));
vec3 room=wc*cur;if(far<.6&&on>.5&&win>.02){vec3 T=normalize(vec3(-N.z,1e-4,N.x));float sg=dot(dFdx(vP),T)*dFdx(vUv.x)+dot(dFdy(vP),T)*dFdy(vUv.x);if(sg<0.)T=-T;vec3 e=vec3(dot(-V,T),-V.y,max(.05,dot(V,N)));vec3 C=vec3(cell,3.+2.5*r2),p=vec3(f*cell,0.);
 vec3 t3=vec3((e.x>0.?C.x-p.x:-p.x)/(abs(e.x)<1e-3?1e-3:e.x),(e.y>0.?C.y-p.y:-p.y)/(abs(e.y)<1e-3?1e-3:e.y),C.z/e.z);float t0=min(t3.x,min(t3.y,t3.z));vec3 h=p+e*t0;float r3=h21(i*2.3+seed),sh;vec3 hc=mix(vec3(1.),vec3(.75,.62,.52),r3);
 if(t0==t3.z){sh=.62+.30*smoothstep(0.,C.y,h.y);float fu=step(h.y,.55+.55*h21(vec2(floor(h.x*1.7),r3*9.)))*step(.35,h21(vec2(floor(h.x*1.7)+3.,r3*31.)));sh*=1.-.72*fu;float pc=step(abs(h.x-C.x*.5),.5+.4*r3)*step(abs(h.y-C.y*.62),.32);sh*=1.-.45*pc*step(.5,r3);}
 else if(t0==t3.y)sh=e.y>0.?1.05+2.6*exp(-4.*dot(h.xz-C.xz*vec2(.5,.42),h.xz-C.xz*vec2(.5,.42))):.26;else sh=.46+.16*h.y/C.y;
 vec3 rm=wc*hc*sh*exp(-h.z*.07)*1.25;float cw=.10+.34*h21(i+seed*3.3)*step(.35,r3),cx=min(f.x-.05,.95-f.x);float ct=1.-smoothstep(cw,cw+.03,cx);rm=mix(rm,wc*(.34+.16*sin(f.x*cell.x*19.))*hc,ct*.92);if(r2>.955)rm=wc*vec3(.35,.55,1.)*(.5+.5*vn(vec2(uTime*3.,r3*50.)));room=mix(rm,room,smoothstep(.25,.6,far));}
vec3 em=mix(win*on*room,vec3(1.,.74,.47)*lit*mean*.62,far)*1.5;
float up=exp(-vUv.y/26.);vec3 nc=hue(hu);nc=mix(vec3(1.),nc,.86);vec3 wall=base*(field(vP+N*5.)*.5+uSky*.75+nc*up*.55+vec3(1.,.72,.42)*up*.35);float glass=mix(win,mean,far);
float nv=clamp(dot(N,V),0.,1.);vec3 R=reflect(-V,N);vec3 rf=env(R,1.4)*(.10+.7*pow(1.-nv,4.));vec3 c=mix(wall,rf*.8+vec3(.004,.006,.012),glass)+em;
// LED jewellery
float t=uTime;if(st==2.||st==4.){float z=vUv.y*.02-t*.25;float b=bar(fract(q.y),.0,.16,w.y*1.2);b=mix(b,.16,smoothstep(.5,1.2,w.y));c+=nc*b*(1.4+1.6*pow(max(0.,.5+.5*sin(z*6.283+floor(vUv.x*.03))),4.));}
if(st==3.){float x=vUv.x/(cell.x*3.),fx=fract(x),wx=fwidth(x);float b=mix(bar(fx,.42,.58,wx),.16,smoothstep(.4,1.,wx));float a=.35+1.9*smoothstep(.55,1.,vn(vec2(floor(x)*.7,vUv.y*.05-t*1.3)));c+=mix(nc,vec3(.95,.97,1.),.15)*b*a*1.25;}
if(st==1.){float x=vUv.x/22.,fx=fract(x),wx=fwidth(x);c+=vec3(1.,.70,.36)*mix(bar(fx,.40,.60,wx*2.),.2,smoothstep(.4,1.,wx))*exp(-fract(vUv.y/42.)*4.5)*.9*base*3.;}
if(st==5.){float x=vUv.x*.06+vUv.y*.03;vec3 h2=hue(fract(x*.35-t*.07+hu));float b=mix(bar(f.x,.1,.9,w.x)*bar(f.y,.1,.9,w.y),.62,far);c=base*.1+h2*b*(.35+1.3*pow(vn(vec2(vUv.x*.09-t*.5,vUv.y*.13+t*.35)),2.))*2.1;}
gl_FragColor=vec4(fogit(c,vP),1.);}` });
export const fenceMat = () => mk({ uniforms: { ...G }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VS(), fragmentShader: FH + `float gl(float x,float w){float f=fwidth(x)+1e-4;float a=abs(fract(x-.5)-.5);return clamp((w+f*.6-a)/f,0.,1.)*min(1.,2.*w/f+.0);}
void main(){vec2 u=vUv;float D=distance(vP,cameraPosition);vec2 g=vec2(u.x+u.y,u.x-u.y)*9.;float m=max(gl(g.x,.05),gl(g.y,.05));m=mix(m*.75,.10,smoothstep(8.,26.,D));float post=gl(u.x/4.,.009);float cb=gl(u.y/.92,.012);float a=max(m,max(post,cb*.8));vec3 c=mix(vec3(.30,.31,.33),vec3(.42),post)*(field(vP)*.55+uSky);gl_FragColor=vec4(fogit(c,vP),a*(1.-smoothstep(180.,320.,D)));}` });
export const glowMat = () => mk({ uniforms: { ...G, uH: { value: 720 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute vec4 gc;uniform float uH;varying vec3 c;varying float vK;void main(){vec4 v=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;float d=-v.z;gl_PointSize=clamp(uH*gc.w/max(d,1.),1.5,uH*.35);c=gc.rgb*exp(-d*.0007);vK=clamp((d-3.)/12.,0.,1.);}', fragmentShader: 'varying vec3 c;varying float vK;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;float a=pow(1.-r,3.)*.35+.9*exp(-r*42.)+.18*exp(-abs(p.y)*26.)*pow(1.-abs(p.x),2.);gl_FragColor=vec4(c*a*vK,1.);}' });
export const skyMat = () => mk({ uniforms: { ...G }, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}', fragmentShader: LIGHT + `varying vec3 d;void main(){vec3 r=normalize(d);float y=r.y;float a=atan(r.x,r.z);vec3 c=mix(vec3(.030,.036,.080),vec3(.0045,.006,.017),smoothstep(0.,.55,y));float gl=exp(-max(y,0.)*7.);c+=gl*(vec3(.24,.115,.17)+vec3(.05,.03,.12)*sin(a*2.+1.)+vec3(.10,.05,.02)*sin(a*3.+2.))*.55;c+=exp(-max(y,0.)*26.)*vec3(.34,.20,.12)*.55;
float cl=vn(vec2(a*5.+uTime*.004,y*13.))*.6+vn(vec2(a*13.,y*31.+uTime*.006))*.4;c+=smoothstep(.5,.95,cl)*gl*vec3(.17,.08,.13)*.6;
vec2 sp=vec2(a*150.,y*170.);vec2 i=floor(sp);float h=h21(i);if(h>.985&&y>.10){vec2 f=fract(sp)-.5;c+=exp(-dot(f,f)*46.)*(h-.985)*48.*smoothstep(.1,.5,y)*vec3(.8,.9,1.);}
vec3 md=normalize(vec3(-.55,.40,-.72));float m=dot(r,md);if(m>.9993){float e=smoothstep(.9993,.99936,m);c=mix(c,vec3(1.5,1.42,1.25)*(.72+.5*vn(r.xy*260.)),e);}c+=pow(max(m,0.),900.)*.30+pow(max(m,0.),60.)*.012;
if(y<.055&&y>-.01){vec2 q=vec2(a*520.,y*900.);vec2 j=floor(q);float z=h21(j);float hh=.010+.045*pow(h21(vec2(floor(a*70.),7.)),2.);if(z>.80&&y<hh)c+=mix(vec3(1.,.62,.30),hue2(z*37.),step(.96,z))*.55*(z-.8)*5.;}
gl_FragColor=vec4(y<-.01?uFogC:c,1.);}`.replace('void main(){vec3 r', 'vec3 hue2(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}void main(){vec3 r') });
export const crowdMat = (atlas, cols, rows, fr) => mk({ uniforms: { ...G, t: { value: atlas }, uCheer: { value: 1 } }, transparent: false, vertexShader: `precision highp float;attribute vec4 iA,iB;uniform float uTime,uCheer;varying vec2 vUv;varying vec3 vL,vP;varying float vF;uniform sampler2D uField;uniform vec4 uFRect;uniform float uFInt;
float h1(float p){p=fract(p*.1031);p*=p+33.33;return fract(p*(p+p));}
void main(){vec3 b=iA.xyz;vec3 e=cameraPosition-b;float l=length(e.xz);vec2 f=e.xz/max(l,.01);vec2 r=vec2(f.y,-f.x);float ang=atan(f.x,f.y)-iA.w;ang=mod(ang+3.14159,6.28318)-3.14159;float vw=abs(ang)>.52?1.:0.;float flip=ang<0.?-1.:1.;float ph=iB.y;float fr=floor(mod(uTime*(5.5+2.5*fract(ph*7.7))+ph*61.,${fr}.));float idx=iB.x*${fr * 2}.+vw*${fr}.+fr;vec2 c=vec2(mod(idx,${cols}.),floor(idx/${cols}.));vec2 p=position.xy;float hop=max(0.,sin(uTime*(6.+ph*3.)+ph*40.))*.10*step(.55,fract(ph*13.))*uCheer;vec3 P=b+vec3(r.x,0.,r.y)*p.x*1.3*iB.z+vec3(0.,p.y*2.5*iB.z+hop,0.);vec2 q=vec2(p.x+.5,p.y);if(vw>.5&&flip>0.)q.x=1.-q.x;vUv=vec2((c.x+mix(.02,.98,q.x))/${cols}.,(c.y+mix(.01,.99,q.y))/${rows}.);vec3 fl=texture2D(uField,(b.xz-uFRect.xy)*uFRect.zw).rgb*uFInt;vL=(fl*.62+vec3(.10,.10,.14))*iB.w;float tk=floor(uTime*2.6+ph*9.);vF=step(.9972,h1(tk*3.17+ph*977.+iA.x*1.31+iA.y*7.))*step(fract(uTime*2.6+ph*9.),.22);if(vF>.5){P=b+vec3(r.x,0.,r.y)*p.x*1.5+vec3(0.,1.62+(p.y-.5)*1.5,0.);vUv=vec2(p.x+.5,p.y);}vP=P;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`, fragmentShader: LIGHT + 'varying vec2 vUv;varying vec3 vL,vP;varying float vF;uniform sampler2D t;void main(){if(vF>.5){vec2 p=vUv*2.-1.;float r=dot(p,p);if(r>.5)discard;float a=exp(-r*22.);if(a<.03)discard;gl_FragColor=vec4(vec3(1.,1.,1.1)*a*26.,1.);return;}vec4 c=texture2D(t,vUv);if(c.a<.5)discard;gl_FragColor=vec4(fogit(s2l(c.rgb/c.a)*vL,vP),1.);}' });
export const waterMat = () => mk({ uniforms: { ...G }, defines: { ENV2: 1 }, vertexShader: VS(), fragmentShader: FH + `void main(){vec2 w=vP.xz;float t=uTime;vec3 N=normalize(vec3((vn(w*1.3+t*.7)-.5)*.22+(vn(w*3.7-t)-.5)*.12,1.,(vn(w*1.5-t*.6+9.)-.5)*.22+(vn(w*3.1+t)-.5)*.12));vec3 V=normalize(cameraPosition-vP);vec3 R=reflect(-V,N);R.y=abs(R.y);float f=.03+.97*pow(1.-clamp(dot(N,V),0.,1.),5.);vec3 c=vec3(.004,.016,.026)+env(R,.6)*f+field(vP)*vec3(.02,.05,.06);gl_FragColor=vec4(fogit(c,vP),1.);}` });
