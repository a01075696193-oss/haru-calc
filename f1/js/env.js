// 하늘, 조명, 환경맵(IBL), 구름, 별, 안개
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { canvasTex } from './trackmesh.js';
import { rng, lerp } from './util.js';

export function buildEnv(scene, renderer, def, q, center) {
  const E = def.env, night = E.night, group = new THREE.Group(); group.name = 'env'; scene.add(group);
  const sunDir = new THREE.Vector3();
  const setDir = (v, elev, azim) => { const e = THREE.MathUtils.degToRad(elev), a = THREE.MathUtils.degToRad(azim); v.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)); return v; };
  setDir(sunDir, E.sun.elev, E.sun.azim);
  const sky = new Sky(); sky.scale.setScalar(4800); const u = sky.material.uniforms;
  u.turbidity.value = E.sky.turbidity; u.rayleigh.value = E.sky.rayleigh; u.mieCoefficient.value = E.sky.mie; u.mieDirectionalG.value = E.sky.g; u.sunPosition.value.copy(sunDir);
  group.add(sky);
  let skyU = null; const gradHor = E.skyGrad ? new THREE.Color(...E.skyGrad.hor) : null, gradZen = E.skyGrad ? new THREE.Color(...E.skyGrad.zen) : null, gradGrey = new THREE.Color(0.42, 0.45, 0.5);
  if (E.skyGrad) {
    sky.visible = false;
    skyU = { uSun: { value: sunDir.clone() }, uHor: { value: gradHor.clone() }, uZen: { value: gradZen.clone() }, uFog: { value: new THREE.Color(E.fog[0]) } };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4600, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; uniform vec3 uSun, uHor, uZen, uFog;
        void main(){ vec3 d = normalize(vP); float h = clamp(d.y, 0.0, 1.0); vec3 c = mix(uHor, uZen, pow(h, 0.5));
          float s = max(dot(d, normalize(uSun)), 0.0); c += vec3(1.0, 0.86, 0.62) * (pow(s, 6.0) * 0.22 + pow(s, 160.0) * 0.9 + pow(s, 3000.0) * 8.0);
          c = mix(c, uFog * 0.9, exp(-h * 7.0) * 0.55); gl_FragColor = vec4(c, 1.0); }` }));
    group.add(dome);
  }
  if (night) {
    sky.visible = false;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4600, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); vec3 hor = vec3(0.10,0.13,0.30); vec3 zen = vec3(0.012,0.016,0.05); vec3 c = mix(hor, zen, pow(h, 0.5)); c += vec3(0.20,0.07,0.16) * exp(-h*9.0); gl_FragColor = vec4(c, 1.0); }' }));
    group.add(dome);
  }
  scene.fog = new THREE.FogExp2(E.fog[0], E.fog[1]); scene.background = null;

  // 광원
  const hemi = new THREE.HemisphereLight(E.hemi[0], E.hemi[1], E.hemi[2]); scene.add(hemi);
  const lightDir = E.lightDir ? setDir(new THREE.Vector3(), E.lightDir.elev, E.lightDir.azim) : sunDir.clone();
  const sun = new THREE.DirectionalLight(E.sunColor, E.sunIntensity); sun.castShadow = q.shadows;
  const sc = sun.shadow.camera, ext = q.shadowExtent; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 10; sc.far = 420;
  sun.shadow.mapSize.set(q.shadowRes, q.shadowRes); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2.4;
  scene.add(sun, sun.target);

  // 환경 맵 (하늘 + 소프트박스 + 도시 불빛)
  const envScene = new THREE.Scene();
  const eSky = new Sky(); eSky.scale.setScalar(4800); Object.keys(u).forEach(k => { eSky.material.uniforms[k].value = u[k].value instanceof THREE.Vector3 ? u[k].value.clone() : u[k].value; }); envScene.add(eSky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: night ? 0x151826 : new THREE.Color(E.grass[1]).multiplyScalar(0.6) })); ground.position.y = -2; envScene.add(ground);
  const panel = (w, h, pos, col, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); envScene.add(m); };
  if (night) { panel(900, 300, [-1500, 700, 900], 0x8fb0ff, 12); panel(700, 200, [1700, 500, -400], 0xff3fa8, 14); panel(800, 200, [200, 450, -1900], 0x35e0ff, 14); panel(500, 500, [-900, 900, -1500], 0xffffff, 10); }
  else panel(1200, 500, [-900, 1400, 700], 0xffffff, 3.5);
  const pm = new THREE.PMREMGenerator(renderer); const envRT = pm.fromScene(envScene, 0.02); scene.environment = envRT.texture; scene.environmentIntensity = E.envI ?? (night ? 0.9 : 0.75); pm.dispose();

  // 별/달
  let stars = null;
  if (night) {
    const R = rng(5), n = 1400, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = R() * Math.PI * 2, e = Math.acos(1 - R() * 0.95) * 0.5 + 0.05; const r = 4000; p[i * 3] = Math.cos(a) * Math.sin(e) * r; p[i * 3 + 1] = Math.cos(e) * r; p[i * 3 + 2] = Math.sin(a) * Math.sin(e) * r; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, color: 0xcfdcff, fog: false, transparent: true, opacity: 0.85, depthWrite: false })); group.add(stars);
    const moonTex = canvasTex(256, 256, (g2, W, H) => { const gr = g2.createRadialGradient(128, 128, 6, 128, 128, 128); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.16, 'rgba(235,242,255,.95)'); gr.addColorStop(0.17, 'rgba(180,205,255,.35)'); gr.addColorStop(1, 'rgba(120,160,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, W, H); });
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false, transparent: true })); moon.scale.set(520, 520, 1);
    const md = setDir(new THREE.Vector3(), 32, 215); moon.position.copy(md).multiplyScalar(3800); group.add(moon);
  }
  // 구름
  const clouds = [];
  if (!night) {
    const tex = canvasTex(256, 128, (g, W, H) => { for (let i = 0; i < 26; i++) { const x = 30 + Math.random() * 196, y = 40 + Math.random() * 50, r = 18 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } });
    const tint = E.kind === 'coast' ? new THREE.Color(0xffc4a0) : new THREE.Color(0xffffff); const R = rng(77);
    for (let i = 0; i < 26; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: tint, fog: false, depthWrite: false, transparent: true, opacity: 0.55 + R() * 0.3 }));
      const a = R() * Math.PI * 2, r = 2200 + R() * 1500, s = 900 + R() * 1500; sp.scale.set(s, s * 0.4, 1);
      sp.position.set(center.x + Math.cos(a) * r, 380 + R() * 420, center.z + Math.sin(a) * r); group.add(sp); clouds.push(sp);
    }
  }

  const grey = new THREE.Color(0x6f7783);
  const carLight = new THREE.PointLight(0xffe2b8, 0, 55, 1.6); scene.add(carLight);
  const tgt = new THREE.Vector3();
  return {
    sky, sun, hemi, carLight, sunDir, lightDir, group, clouds,
    follow(p) {                                   // 그림자 카메라를 플레이어에 고정
      const snap = 2 * q.shadowExtent / q.shadowRes; tgt.set(Math.round(p.x / snap) * snap, p.y, Math.round(p.z / snap) * snap);
      sun.target.position.copy(tgt); sun.position.copy(tgt).addScaledVector(lightDir, 180); sun.target.updateMatrixWorld();
      if (night) carLight.position.set(p.x, p.y + 9, p.z);
    },
    setWet(wv) {
      scene.fog.density = E.fog[1] * (1 + wv * 1.6); const base = new THREE.Color(E.fog[0]).lerp(new THREE.Color(0x6d7480), wv * 0.7); scene.fog.color.copy(base);
      sun.intensity = E.sunIntensity * (1 - wv * 0.72); hemi.intensity = E.hemi[2] * (1 - wv * 0.15);
      if (skyU) { skyU.uHor.value.copy(gradHor).lerp(gradGrey, wv * 0.85); skyU.uZen.value.copy(gradZen).lerp(gradGrey, wv * 0.8); skyU.uFog.value.copy(base); }
      sky.material.uniforms.turbidity.value = lerp(E.sky.turbidity, 18, wv); sky.material.uniforms.rayleigh.value = lerp(E.sky.rayleigh, 0.3, wv);
      for (const c of clouds) { const u = c.userData; if (!u.c0) { u.c0 = c.material.color.clone(); u.o0 = c.material.opacity; } c.material.color.copy(u.c0).lerp(grey, wv * 0.85); c.material.opacity = Math.min(1, u.o0 + wv * 0.35); }
    },
    dispose() { envRT.dispose(); },
  };
}
