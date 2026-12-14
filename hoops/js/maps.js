// Three maps: indoor arena, neon rooftop at night, beach court at sunset.
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/jsm/environments/RoomEnvironment.js';
import { Sky } from '../vendor/jsm/objects/Sky.js';
import { COURT, FLOOR, courtTextures, windowsTexture, textTexture, crowdTexture, sandTexture, leafTexture, concreteTexture } from './textures.js';
import { Hoop } from './hoop.js';

export const MAPS = [
  { id: 'arena', name: '그랜드 아레나', desc: '프로 경기장 · 하드우드 · 관중석' },
  { id: 'rooftop', name: '네온 루프탑', desc: '도심 옥상 · 야경 · 조명' },
  { id: 'beach', name: '선셋 비치', desc: '해변 스트리트 코트 · 노을' },
];

function floorMesh(scene, renderer, style, mobile, matOpts) {
  const t = courtTextures(renderer, style, mobile);
  const mat = new THREE.MeshPhysicalMaterial({ map: t.map, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0, ...matOpts });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR.size, FLOOR.size), mat);
  m.rotation.x = -Math.PI / 2; m.position.set(FLOOR.x0 + FLOOR.size / 2, 0, FLOOR.z0 + FLOOR.size / 2);
  m.receiveShadow = true; scene.add(m);
  return m;
}

function shadowLight(light, size, far) {
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  const c = light.shadow.camera; c.left = -size; c.right = size; c.top = size; c.bottom = -size; c.near = 1; c.far = far;
  light.shadow.bias = -0.0004; light.shadow.normalBias = 0.02;
}

export function buildMap(id, renderer, mobile) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const updaters = [];
  let hoop, bloom = { strength: 0.35, radius: 0.5, threshold: 0.85 }, exposure = 1;

  if (id === 'arena') {
    scene.background = new THREE.Color(0x05060a);
    scene.fog = new THREE.Fog(0x05060a, 30, 70);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.55;
    floorMesh(scene, renderer, {
      floor: 'wood', woodTones: ['#c99a62', '#d4a86f', '#be8d58', '#cfa06a', '#b88550'], apron: '#5a2a16',
      paint: '#8c1d2a', line: '#f5f1e6', logo: 'HARU',
    }, mobile, { clearcoat: 0.9, clearcoatRoughness: 0.12 });
    // ambient + overhead lights
    scene.add(new THREE.HemisphereLight(0xfff4e0, 0x241810, 0.3));
    const key = new THREE.DirectionalLight(0xfff2dd, 1.1); key.position.set(4, 18, 8); key.target.position.set(0, 0, 4);
    shadowLight(key, 12, 40); scene.add(key, key.target);
    for (const [x, z] of [[-5, 1], [5, 1], [-5, 8], [5, 8], [0, 4.5]]) {
      const sp = new THREE.SpotLight(0xfff1dc, 70, 30, 0.6, 0.6, 1.6); sp.position.set(x, 14, z); sp.target.position.set(x * 0.5, 0, z); scene.add(sp, sp.target);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.25, 16), new THREE.MeshBasicMaterial({ color: 0xfff6e8 }));
      lamp.position.set(x, 14, z); scene.add(lamp);
    }
    // stands: tiered blocks with crowd textures on 3 sides
    const standMat = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.9 });
    const sides = [
      { pos: [-13.5, 0, 5], rot: Math.PI / 2, len: 22 }, { pos: [13.5, 0, 5], rot: -Math.PI / 2, len: 22 },
      { pos: [0, 0, 19], rot: Math.PI, len: 27 }, { pos: [0, 0, -9], rot: 0, len: 27 },
    ];
    sides.forEach((sd, si) => {
      const grp = new THREE.Group(); grp.position.set(...sd.pos); grp.rotation.y = sd.rot; scene.add(grp);
      for (let row = 0; row < 8; row++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(sd.len, 0.55, 1.1), standMat);
        step.position.set(0, 0.6 + row * 0.55, -row * 1.0); step.receiveShadow = true; grp.add(step);
        const ct = crowdTexture(renderer, si * 31 + row); ct.repeat.set(sd.len / 9, 1);
        const crowd = new THREE.Mesh(new THREE.PlaneGeometry(sd.len, 1.25), new THREE.MeshStandardMaterial({ map: ct, roughness: 1, transparent: false }));
        crowd.position.set(0, 1.45 + row * 0.55, -row * 1.0 - 0.3); grp.add(crowd);
        crowd.userData.phase = Math.random() * 6; crowd.userData.baseY = crowd.position.y;
        updaters.push((t, hype) => { crowd.position.y = crowd.userData.baseY + Math.max(0, Math.sin(t * (6 + hype * 6) + crowd.userData.phase)) * 0.03 * (0.3 + hype * 2); });
      }
      // LED ribbon board
      const led = textTexture(renderer, 'HARU HOOPS  ·  1 ON 1  ·  FIRST TO 20  ·', { w: 2048, h: 96, grad: ['#0c1a4a', '#601020', '#0c1a4a'], repeat: 2, color: '#ffd24a' });
      led.repeat.set(sd.len / 14, 1);
      const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(sd.len, 0.5), new THREE.MeshBasicMaterial({ map: led, toneMapped: false }));
      ribbon.position.set(0, 0.45, 0.56); grp.add(ribbon);
      updaters.push((t) => { led.offset.x = t * 0.05; });
    });
    // jumbotron
    const jt = new THREE.Group(); jt.position.set(0, 11, 6); scene.add(jt);
    const box = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 5), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.7, roughness: 0.4 })); jt.add(box);
    const sTex = textTexture(renderer, 'HARU', { w: 512, h: 300, grad: ['#1b2f80', '#8c1d2a'], color: '#fff' });
    for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.6), new THREE.MeshBasicMaterial({ map: sTex, toneMapped: false })); s.position.set(Math.sin(i * Math.PI / 2) * 2.52, 0, Math.cos(i * Math.PI / 2) * 2.52); s.rotation.y = i * Math.PI / 2; jt.add(s); }
    // walls
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(32, 32, 20, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x0a0b10, side: THREE.BackSide, roughness: 1 }));
    wall.position.set(0, 10, 5); scene.add(wall);
    hoop = new Hoop(scene, { stanchion: 'arena', padColor: 0x0f1d3a, poleColor: 0x1a1f2b, accent: 0x8c1d2a });
    bloom = { strength: 0.45, radius: 0.55, threshold: 0.92 }; exposure = 1.05;
  }

  if (id === 'rooftop') {
    scene.background = new THREE.Color(0x05070f);
    scene.fog = new THREE.FogExp2(0x070a18, 0.012);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.18;
    floorMesh(scene, renderer, {
      floor: 'acrylic', base: '#3a3d45', courtColor: '#1f4f8a', paint: '#a3263c', line: '#f0f0f0', noise: 18, cracks: 10, roughBase: '#7a7a7a', logo: 'NEON',
    }, mobile, { clearcoat: 0.35, clearcoatRoughness: 0.4 });
    scene.add(new THREE.HemisphereLight(0x6a7cff, 0x1a0b20, 0.35));
    const moon = new THREE.DirectionalLight(0xa8b8ff, 0.5); moon.position.set(-10, 20, -6); scene.add(moon);
    // floodlights on poles
    for (const [x, z] of [[-9, -2], [9, -2], [-9, 11], [9, 11]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 8, 10), new THREE.MeshStandardMaterial({ color: 0x333842, metalness: 0.8, roughness: 0.4 }));
      pole.position.set(x, 4, z); pole.castShadow = true; scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
      head.position.set(x * 0.95, 8, z); head.lookAt(0, 0, 5); scene.add(head);
      const sp = new THREE.SpotLight(0xe8f0ff, 110, 40, 0.62, 0.5, 1.7); sp.position.set(x * 0.95, 8, z); sp.target.position.set(0, 0, 5);
      if (x < 0 && z < 0) shadowLight(sp, 12, 40), sp.shadow.mapSize.set(2048, 2048);
      scene.add(sp, sp.target);
    }
    // fence
    const fenceTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.strokeStyle = '#b8bec8'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke(); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(80, 12); return t; })();
    const fenceMat = new THREE.MeshStandardMaterial({ alphaMap: fenceTex, color: 0x9aa3b0, transparent: true, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide, alphaTest: 0.3 });
    fenceTex.colorSpace = THREE.NoColorSpace;
    for (const [w, x, z, ry] of [[24, 0, -5.5, 0], [24, 0, 17.5, 0], [23, -11.5, 6, Math.PI / 2], [23, 11.5, 6, Math.PI / 2]]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(w, 4), fenceMat); f.position.set(x, 2, z); f.rotation.y = ry; scene.add(f);
    }
    // roof ledge
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(26, 1.2, 26), new THREE.MeshStandardMaterial({ map: concreteTexture(renderer, '#55575c'), roughness: 0.95 }));
    ledge.position.set(0, -0.61, 6); ledge.receiveShadow = true; scene.add(ledge);
    // skyline (instanced)
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const mats = [0, 1, 2, 3].map((i) => new THREE.MeshStandardMaterial({ color: 0x111622, emissive: 0xffffff, emissiveMap: windowsTexture(renderer, 100 + i, i % 2 === 0), emissiveIntensity: 1.4, roughness: 0.8, metalness: 0.2 }));
    const rand = (() => { let s = 42; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    for (let i = 0; i < 220; i++) {
      const ang = rand() * Math.PI * 2, dist = 70 + rand() * 230;
      const h = 20 + rand() * (dist > 150 ? 160 : 90), w = 10 + rand() * 18, dpt = w * (0.6 + rand() * 0.8);
      const geo = new THREE.BoxGeometry(w, h, dpt);
      const uv = geo.attributes.uv; // windows ~3m apart regardless of building size
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * Math.max(1, Math.round(w / 9)), uv.getY(k) * Math.max(1, Math.round(h / 30)));
      const b = new THREE.Mesh(geo, mats[i % 4]);
      b.position.set(Math.cos(ang) * dist, h / 2 - 35, 6 + Math.sin(ang) * dist); b.rotation.y = rand() * 0.4; scene.add(b);
      if (rand() < 0.15) { const blink = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false })); blink.position.set(b.position.x, h - 35 + 0.8, b.position.z); scene.add(blink); updaters.push((t) => { blink.visible = (t + i) % 1.6 < 0.4; }); }
    }
    // night sky gradient with stars
    const skyC = document.createElement('canvas'); skyC.width = 1024; skyC.height = 512; const sg = skyC.getContext('2d');
    const grd = sg.createLinearGradient(0, 0, 0, 512); grd.addColorStop(0, '#02030a'); grd.addColorStop(0.55, '#0a1030'); grd.addColorStop(0.75, '#2a1a4a'); grd.addColorStop(1, '#ff6a4a');
    sg.fillStyle = grd; sg.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 500; i++) { sg.fillStyle = `rgba(255,255,255,${rand() * 0.8})`; sg.fillRect(rand() * 1024, rand() * 280, 1.2, 1.2); }
    const skyT = new THREE.CanvasTexture(skyC); skyT.colorSpace = THREE.SRGBColorSpace; skyT.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = skyT; scene.fog = new THREE.FogExp2(0x0c0f26, 0.0045);
    // neon signs
    const neon = (txt, color, x, y, z, ry, w) => {
      const t = textTexture(renderer, txt, { w: 1024, h: 256, bg: 'rgba(0,0,0,0)', color, font: '900 170px "Anton", Impact, sans-serif' });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, color: 0xffffff }));
      m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
      const l = new THREE.PointLight(color, 30, 16, 2); l.position.set(x, y, z + (ry === 0 ? 1 : 0)); scene.add(l);
      updaters.push((tt) => { m.material.opacity = 0.85 + Math.sin(tt * 23 + x) * 0.05 + (Math.random() < 0.004 ? -0.6 : 0); });
    };
    // canvas text with transparent bg: draw on cleared canvas
    neon('HOOPS', '#ff3da8', -6, 5.2, -5.4, 0, 7);
    neon('NIGHT', '#36e0ff', -11.4, 5.5, 6, Math.PI / 2, 7);
    // water tank & AC units
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3, 20), new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.9 }));
    tank.position.set(-9, 4.6, 16); scene.add(tank);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.1, 2.6), new THREE.MeshStandardMaterial({ color: 0x222222, wireframe: true })); legs.position.set(-9, 1.55, 16); scene.add(legs);
    for (let i = 0; i < 3; i++) { const ac = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.5, roughness: 0.5 })); ac.position.set(8.5 + (i % 2) * 1.6, 0.5, 14 + i * 1.6); ac.castShadow = true; scene.add(ac); }
    hoop = new Hoop(scene, { stanchion: 'street', padColor: 0x1b1b1b, poleColor: 0x2b2f38 });
    bloom = { strength: 0.85, radius: 0.6, threshold: 0.75 }; exposure = 1.1;
  }

  if (id === 'beach') {
    const sky = new Sky(); sky.scale.setScalar(4000); scene.add(sky);
    const u = sky.material.uniforms; u.turbidity.value = 3.5; u.rayleigh.value = 2.2; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(86), THREE.MathUtils.degToRad(160));
    u.sunPosition.value.copy(sun);
    const envScene = new THREE.Scene(); const sky2 = new Sky(); sky2.scale.setScalar(4000); Object.assign(sky2.material.uniforms.sunPosition.value, sun); envScene.add(sky2);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = u[k].value;
    scene.environment = pmrem.fromScene(envScene).texture; scene.environmentIntensity = 0.9;
    scene.fog = new THREE.Fog(0xd88a6a, 120, 600);
    floorMesh(scene, renderer, {
      floor: 'asphalt', base: '#4b4a48', courtColor: '#2f6b4f', paint: '#b5462e', line: '#f4efe4', noise: 28, cracks: 34, roughBase: '#c8c8c8', logo: 'VENICE', lineAlpha: 0.85,
    }, mobile, {});
    const sunL = new THREE.DirectionalLight(0xffb070, 3.2); sunL.position.copy(sun).multiplyScalar(30); sunL.position.y = Math.max(sunL.position.y, 4.5); sunL.position.add(new THREE.Vector3(0, 0, 5));
    sunL.target.position.set(0, 0, 5); shadowLight(sunL, 16, 70); scene.add(sunL, sunL.target);
    scene.add(new THREE.HemisphereLight(0x9bb8ff, 0x8a5a3a, 0.75));
    // sand + ocean
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: sandTexture(renderer), roughness: 1 }));
    sand.rotation.x = -Math.PI / 2; sand.position.y = -0.03; sand.receiveShadow = true; scene.add(sand);
    const oceanMat = new THREE.MeshPhysicalMaterial({ color: 0x0a2a44, roughness: 0.18, metalness: 0.1, envMapIntensity: 0.9 });
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000, 120, 120), oceanMat);
    ocean.rotation.x = -Math.PI / 2; ocean.position.set(0, -0.15, -1028); scene.add(ocean);
    const op = ocean.geometry.attributes.position; const base = op.array.slice();
    updaters.push((t) => {
      for (let i = 0; i < op.count; i++) { const x = base[i * 3], y = base[i * 3 + 1]; op.array[i * 3 + 2] = Math.sin(x * 0.05 + t * 0.9) * 0.35 + Math.cos(y * 0.07 + t * 0.6) * 0.3; }
      op.needsUpdate = true; ocean.geometry.computeVertexNormals();
    });
    // palm trees
    const leafTex = leafTexture(renderer);
    const palm = (x, z, h, lean) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean * 0.3, h * 0.4, 0), new THREE.Vector3(lean * 0.8, h * 0.75, 0), new THREE.Vector3(lean, h, 0)]);
      const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.22, 10), new THREE.MeshStandardMaterial({ color: 0x7a5f43, roughness: 1 }));
      trunk.castShadow = true; g.add(trunk);
      const top = new THREE.Group(); top.position.set(lean, h, 0); g.add(top);
      for (let i = 0; i < 9; i++) {
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 4.2, 1, 6), new THREE.MeshStandardMaterial({ map: leafTex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 }));
        const lp = leaf.geometry.attributes.position; for (let k = 0; k < lp.count; k++) { const yy = lp.getY(k) + 2.1; lp.setZ(k, -yy * yy * 0.09); }
        leaf.geometry.translate(0, 2.1, 0); leaf.castShadow = true;
        const holder = new THREE.Group(); holder.rotation.y = i / 9 * Math.PI * 2; leaf.rotation.x = 1.0 + Math.random() * 0.3;
        holder.add(leaf); top.add(holder);
        updaters.push((t) => { leaf.rotation.x = 1.05 + Math.sin(t * 1.3 + i + x) * 0.05; });
      }
      return g;
    };
    for (const [x, z, h, l] of [[-11, -4, 9, 1.2], [11.5, -3, 10.5, -1.4], [-12, 14, 8, 0.8], [12.5, 15, 11, -1], [-16, 5, 12, 1.5], [17, 6, 9.5, -0.8], [24, -8, 13, -2], [-25, -10, 11, 1.6]]) palm(x, z, h, l);
    // low wall + benches + boardwalk
    const wallMat = new THREE.MeshStandardMaterial({ map: concreteTexture(renderer, '#c9b9a2', 6), roughness: 1 });
    for (const [w, x, z, ry] of [[22, 0, -6.2, 0], [22, -11, 6, Math.PI / 2], [22, 11, 6, Math.PI / 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, 0.4), wallMat); m.position.set(x, 0.4, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m);
    }
    const graffiti = textTexture(renderer, 'BALL IS LIFE', { w: 1024, h: 128, grad: ['#ff5e3a', '#ffcc33', '#3ad0ff'], color: '#141414' });
    const gw = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.75), new THREE.MeshStandardMaterial({ map: graffiti, roughness: 0.9 })); gw.position.set(0, 0.42, -5.99); scene.add(gw);
    // distant hills + pier lights
    for (let i = 0; i < 20; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(6, 4 + Math.random() * 10, 6), new THREE.MeshStandardMaterial({ color: 0xd8b49a, roughness: 1 })); b.position.set(-60 + i * 7 + Math.random() * 4, 2, 60 + Math.random() * 30); scene.add(b); }
    hoop = new Hoop(scene, { stanchion: 'street', padColor: 0x8a2a1a, poleColor: 0x2c4a3a, netColor: 0xe8e8e8 });
    bloom = { strength: 0.35, radius: 0.6, threshold: 0.85 }; exposure = 0.62;
  }

  return {
    scene, hoop, bloom, exposure,
    update(t, hype = 0) { for (const u of updaters) u(t, hype); },
  };
}
