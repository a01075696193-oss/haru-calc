// HDR render target, bloom chain, filmic composite with visor / speed effects, dynamic resolution
import * as THREE from '../vendor/three.module.min.js';
const QV = 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
export class Gfx {
  constructor(canvas, q) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!q.keep });
    this.r.autoClear = true; this.r.toneMapping = THREE.NoToneMapping; this.r.outputColorSpace = THREE.LinearSRGBColorSpace; this.r.info.autoReset = false; this.r.setClearColor(0x05070d, 1);
    this.q = q; this.scale = q.scale; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad);
    const ext = this.r.getContext().getExtension('EXT_color_buffer_float') || this.r.getContext().getExtension('EXT_color_buffer_half_float'); this.hdr = !!ext && !q.ldr; const M = (u, f) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: QV, fragmentShader: 'precision highp float;varying vec2 vUv;' + f, depthTest: false, depthWrite: false });
    this.mDown = M({ t: { value: null }, px: { value: new THREE.Vector2() }, th: { value: 0 } }, `uniform sampler2D t;uniform vec2 px;uniform float th;vec3 s(vec2 o){vec3 c=texture2D(t,vUv+o*px).rgb;return c.r>=0.&&c.g>=0.&&c.b>=0.?min(c,vec3(60.)):vec3(0.);}
void main(){vec3 c;if(th>0.){vec3 a=s(vec2(-1,-1)),b=s(vec2(1,-1)),d=s(vec2(-1,1)),e=s(vec2(1,1));vec4 w=1./(1.+vec4(dot(a,vec3(.33)),dot(b,vec3(.33)),dot(d,vec3(.33)),dot(e,vec3(.33))));c=(a*w.x+b*w.y+d*w.z+e*w.w)/dot(w,vec4(1.));float l=max(c.r,max(c.g,c.b));c*=smoothstep(th*.55,th*1.6,l);}
else c=s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625;gl_FragColor=vec4(c,1.);}`);
    this.mUp = M({ t: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: .6 } }, `uniform sampler2D t,b;uniform vec2 px;uniform float k;void main(){vec3 c=texture2D(t,vUv).rgb*.25;c+=(texture2D(t,vUv+vec2(px.x,0)).rgb+texture2D(t,vUv-vec2(px.x,0)).rgb+texture2D(t,vUv+vec2(0,px.y)).rgb+texture2D(t,vUv-vec2(0,px.y)).rgb)*.125;c+=(texture2D(t,vUv+px).rgb+texture2D(t,vUv-px).rgb+texture2D(t,vUv+vec2(px.x,-px.y)).rgb+texture2D(t,vUv+vec2(-px.x,px.y)).rgb)*.0625;gl_FragColor=vec4(texture2D(b,vUv).rgb+c*k,1.);}`);
    this.U = { t: { value: null }, b: { value: null }, uBloom: { value: .9 }, uEx: { value: 1 }, uVig: { value: .35 }, uBlur: { value: 0 }, uT: { value: 0 }, uAsp: { value: 2 }, uVisor: { value: 0 }, uFade: { value: 0 }, uFlash: { value: 0 }, uSat: { value: 1.06 }, uDirt: { value: 0 }, uC: { value: new THREE.Vector2(.5, .56) }, uRain: { value: 0 }, uTintC: { value: new THREE.Vector3(1, 1, 1) } };
    this.mOut = M(this.U, `uniform sampler2D t,b;uniform float uBloom,uEx,uVig,uBlur,uT,uAsp,uVisor,uFade,uFlash,uSat,uDirt;uniform vec2 uC;uniform vec3 uTintC;
float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
vec3 tm(vec3 x){x*=.86;x=max(vec3(0.),x);vec3 a=x*(x+.0245786)-.000090537,c=x*(.983729*x+.4329510)+.238081;return a/c;}
void main(){vec2 d=vUv-uC;float r2=dot(d*vec2(uAsp*.62,1.),d*vec2(uAsp*.62,1.));vec4 c0=texture2D(t,vUv);vec3 c=c0.rgb;
if(uBlur>.001&&c0.a>.5){float k=uBlur*smoothstep(.05,.55,r2),n=1.;float j=h(gl_FragCoord.xy+fract(uT)*61.)-.5;for(int i=1;i<7;i++){float f=(float(i)+j)/6.;vec4 q=texture2D(t,vUv-d*k*f);float w=step(.5,q.a);c+=q.rgb*w;n+=w;}c/=n;}
vec3 bl=texture2D(b,vUv).rgb;c+=bl*uBloom;if(uDirt>0.){float sm=pow(n2(vUv*vec2(3.,2.)*3.),3.)*.8+pow(n2(vUv*vec2(uAsp,1.)*38.),18.)*4.+.25*n2(vec2(vUv.x*5.,vUv.y*90.));c+=bl*sm*uDirt;}
c*=uEx*uTintC;c*=1.-uVig*smoothstep(.12,.95,r2);c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;c=tm(c);c=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c;
float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,uSat);
if(uVisor>0.){vec2 v=(vUv-vec2(.5,.52))*vec2(1.,1.18);float e=pow(abs(v.x)*2.,5.)+pow(abs(v.y)*2.,3.6);float m=smoothstep(.86,1.10,e);c=mix(c,vec3(.006,.006,.008)+.03*smoothstep(1.25,.95,e)*smoothstep(.86,1.,e),m*uVisor);}
c=clamp(c,0.,1.);c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));c+=(h(gl_FragCoord.xy+fract(uT*7.)*97.)-.5)*.018;c=mix(c,vec3(1.),uFlash);gl_FragColor=vec4(c*(1.-uFade),1.);}`);
    this.w = this.h = 0; this.errs = 0; this.r.debug.onShaderError = (gl, p, v, f) => { this.errs++; const l = String(gl.getShaderInfoLog(f) || gl.getShaderInfoLog(v) || gl.getProgramInfoLog(p)).trim().slice(0, 300); this.err = this.err || l; console.error('shader', l); };
  }
  name() { let g = ''; try { const c = this.r.getContext(), e = c.getExtension('WEBGL_debug_renderer_info'); g = String(c.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : c.RENDERER)); } catch { } return ((/(Adreno[^,)]*\)?\s*\d+|Mali-\w+|Immortalis-\w+|Xclipse \w+|Apple [\w ]+|PowerVR[^,)]*|SwiftShader)/.exec(g) || [g])[0] || '?').slice(0, 40); }
  get type() { return this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType; }
  // Draw a tiny picture with every format we rely on and read it back: some phone drivers accept a format and then draw nothing.
  // Whatever does not really work is switched off before the game is built.
  check() {
    const r = this.r, o = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), px = new Uint8Array(4), M = (u, f, b) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: QV, fragmentShader: 'precision highp float;varying vec2 vUv;' + f, depthTest: false, depthWrite: false, ...(b ? { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } : {}) });
    const a = M({}, 'void main(){gl_FragColor=vec4(1.,.25,.5,1.);}', 1), b = M({ t: { value: null } }, 'uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,vUv).rgb*.25,1.);}'), cc = r.getClearColor(new THREE.Color()).getHex(), ca = r.getClearAlpha();
    const ok = (samples, mip) => { // the same colour added twice: 2, .5, 1 in HDR
      const t = new THREE.WebGLRenderTarget(32, 32, { type: this.type, samples, depthBuffer: !mip, generateMipmaps: !!mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter }); px.fill(0);
      try { r.setClearColor(0, 1); r.setRenderTarget(t); r.clear(); r.autoClear = false; this.pass(a, t); this.pass(a, t); r.autoClear = true; b.uniforms.t.value = t.texture; this.pass(b, o); r.readRenderTargetPixels(o, 1, 1, 1, 1, px); } catch (e) { console.warn(e); } finally { r.autoClear = true; r.setRenderTarget(null); r.setClearColor(cc, ca); t.dispose(); }
      return [this.hdr ? 127.5 : 63.75, 31.9, 63.75].every((v, i) => Math.abs(px[i] - v) < 6);
    };
    if (this.hdr && !(ok(0) && ok(0, 1))) this.hdr = false; const q = this.q; if (q.msaa && !ok(q.msaa)) q.msaa = q.msaa > 2 && ok(2) ? 2 : 0; for (const x of [o, a, b]) x.dispose(); return this;
  }
  // is the picture on the screen one flat colour? (only valid right after render)
  flat() { const gl = this.r.getContext(), w = this.w, px = new Uint8Array(w * 4); let a = 999, b = 0; for (const y of [.2, .45, .7]) { gl.readPixels(0, Math.floor(this.h * y), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let i = 0; i < px.length; i += 16) { const l = px[i] + px[i + 1] + px[i + 2]; if (l < a) a = l; if (l > b) b = l; } } return b - a < 14; }
  plain() { this.hdr = false; this.q.msaa = 0; this.w = 0; }
  size(w, h, dpr) {
    const k = Math.min(dpr, this.q.dpr) * this.scale, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)); this.css = [w, h, dpr]; if (W === this.w && H === this.h) return; this.w = W; this.h = H; this.r.setPixelRatio(1); this.r.setSize(W, H, false);
    this.rt && this.rt.dispose(); (this.bl || []).forEach(b => b.dispose()); const type = this.type; this.rt = new THREE.WebGLRenderTarget(W, H, { type, samples: this.q.msaa, depthBuffer: true, stencilBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
    this.bl = []; let bw = W >> 1, bh = H >> 1; for (let i = 0; i < this.q.bloom; i++) { this.bl.push(new THREE.WebGLRenderTarget(Math.max(2, bw), Math.max(2, bh), { type, depthBuffer: false })); bw >>= 1; bh >>= 1; } this.up = []; this.U.uAsp.value = W / H;
  }
  // compile every material of a scene ahead of time so nothing stutters when it first appears
  async warm(scene, cam) { const r = this.r; r.setRenderTarget(this.rt); let p; try { p = r.compileAsync(scene, cam); } finally { r.setRenderTarget(null); } await Promise.race([p, new Promise(ok => setTimeout(ok, 9000))]); }
  async upload(list) { for (const t of list) { if (!t || !t.image) continue; this.r.initTexture(t); await new Promise(ok => setTimeout(ok, 24)); } }
  pass(m, rt) { this.quad.material = m; this.r.setRenderTarget(rt); this.r.render(this.qs, this.cam); }
  render(scene, cam) {
    const r = this.r; r.info.reset(); r.setRenderTarget(this.rt); r.autoClear = true; r.render(scene, cam); r.autoClear = false; let src = this.rt.texture, sw = this.w, sh = this.h; const B = this.bl;
    for (let i = 0; i < B.length; i++) { const u = this.mDown.uniforms; u.t.value = src; u.px.value.set(1 / sw, 1 / sh); u.th.value = i ? 0 : 1.0; this.pass(this.mDown, B[i]); src = B[i].texture; sw = B[i].width; sh = B[i].height; }
    // additive upsample straight into the larger level
    const mu = this.mUp; mu.blending = THREE.CustomBlending; mu.blendSrc = THREE.OneFactor; mu.blendDst = THREE.OneFactor; mu.blendEquation = THREE.AddEquation; mu.transparent = true;
    for (let i = B.length - 1; i > 0; i--) { const u = mu.uniforms; u.t.value = B[i].texture; u.b.value = this._blk || (this._blk = blackTex()); u.px.value.set(1 / B[i].width, 1 / B[i].height); u.k.value = .78; this.pass(mu, B[i - 1]); }
    this.U.t.value = this.rt.texture; this.U.b.value = B.length ? B[0].texture : (this._blk || (this._blk = blackTex())); this.pass(this.mOut, null); r.autoClear = true;
  }
}
function blackTex() { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; }
