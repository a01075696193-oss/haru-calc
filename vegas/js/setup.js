// Loads shared textures and assembles the circuit
import * as THREE from '../vendor/three.module.min.js';
import { loadTex } from './pack.js';
import { G } from './mats.js';
import { Track } from './track.js';
import { World, crowdAtlas } from './world.js';
import { Crowd } from './people.js';
export const FANS = ['f01', 'f03', 'f05', 'f08', 'f12', 'f13', 'fp2', 'm01', 'm04', 'm05', 'm06', 'm08', 'm09', 'm10', 'm12', 'm17', 'm20'];
export const FCLIPS = k => k[0] === 'f' ? ['fcheer1', 'fcheer2', 'fcheer4', 'fcheer5', 'fclap2', 'fphoto', 'fwave'] : ['cheer1', 'cheer2', 'cheer4', 'cheer5', 'clap1', 'photo', 'wave'];
export async function loadWorldTex() { const D = 'assets/tex/'; const [asphalt, asphaltN, ads, screens, signs, pits] = await Promise.all([loadTex(D + 'asphalt.webp', { srgb: false, repeat: true, aniso: 8 }), loadTex(D + 'asphalt_n.webp', { srgb: false, repeat: true, aniso: 4 }), loadTex(D + 'ads.webp', { aniso: 8 }), loadTex(D + 'screens.webp', { aniso: 4 }), loadTex(D + 'signs.webp', { aniso: 4 }), loadTex(D + 'pits.webp', { aniso: 8 })]); return { asphalt, asphaltN, ads, screens, signs, pits }; }
export async function setup(gfx, scene, q, step = async () => { }) {
  const tex = await loadWorldTex(); const T = new Track(), W = new World(T, tex, scene, q); W.gfx = gfx; await step(.05); G.uSky.value.setRGB(.050, .052, .085); G.uGnd.value.setRGB(.045, .036, .042); G.uKeyCol.value.setRGB(0, 0, 0); G.uFogC.value.setRGB(.030, .024, .048); G.uFogD.value = .00075;
  W.signMat = new THREE.ShaderMaterial({ side: THREE.FrontSide, uniforms: { ...G, t: { value: tex.signs } }, vertexShader: 'varying vec2 vUv;varying vec3 vP;varying float k;attribute vec4 col;void main(){vUv=uv;k=col.a;vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vUv;varying vec3 vP;varying float k;uniform sampler2D t;uniform float uTime;void main(){vec3 c=texture2D(t,vUv).rgb;float m=max(c.r,max(c.g,c.b));if(m<.03)discard;float f=1.-.75*step(.985,fract(sin(floor(uTime*11.)*12.9+floor(vP.x*.1))*437.5));gl_FragColor=vec4(c*k*5.*f,1.);}', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  await W.build(step); for (const m of W.lateStat || []) { m.material = W.m.stat; W.root.add(m); W.objs.push(m); }
  const crowd = new Crowd(scene); if (q.crowd !== 0) { const names = q.fans || FANS; await crowd.load(names); for (const k of names) crowd.bake(k, FCLIPS(k)); await step(.9); const A = crowdAtlas(gfx, crowd, names); W.addCrowd(A.tex, A.cols, A.rows, A.frames, A.n); W.atlas = A; } await step(.95);
  const n = q.probes || 30, P = []; for (let i = 0; i < n; i++) { const s = i / n * T.length, o = T.at(s, T.lerp(T.line, s)); P.push([o.x, o.z, s, 2.4]); } P.push([-50, 8, null, 2], [-96, 60, null, 2]); W.probes(P, q.probeSize || 64); W.prPad = W.pr[n]; W.prRoad = W.pr[n + 1]; await step(1); return { T, W, crowd, tex };
}
