// 메뉴 배경: 스튜디오 쇼룸에서 천천히 회전하는 머신
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCar } from './car.js';
import { damp } from './util.js';

export class Showroom {
  constructor(renderer) {
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x06070b); sc.fog = new THREE.Fog(0x06070b, 16, 44);
    const pm = new THREE.PMREMGenerator(renderer); sc.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; sc.environmentIntensity = 0.5; pm.dispose();
    this.camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.1, 100);
    // 바닥
    const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); const gr = g.createRadialGradient(256, 256, 20, 256, 256, 256); gr.addColorStop(0, '#2a2f3d'); gr.addColorStop(.5, '#12151d'); gr.addColorStop(1, '#07080c'); g.fillStyle = gr; g.fillRect(0, 0, 512, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(22, 96).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.75, envMapIntensity: 0.9 }));
    floor.receiveShadow = true; sc.add(floor);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xe8132b }); const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 5.66, 128).rotateX(-Math.PI / 2), this.ringMat); ring.position.y = 0.012; sc.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(7.4, 7.43, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a5066, transparent: true, opacity: 0.55 })); ring2.position.y = 0.01; sc.add(ring2);
    // 뒷배경 LED 패널
    const barMat = new THREE.MeshBasicMaterial({ color: 0xbfd0ff }); const bars = new THREE.Group();
    for (let i = 0; i < 15; i++) { const a = -0.95 * Math.PI + i * 0.0 + (i / 14) * 0.9 * Math.PI * 2 / 2.3 * 0 ; const ang = Math.PI * (0.18 + 0.64 * i / 14) + Math.PI; const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 7 + (i % 3) * 1.4, 0.16), barMat.clone()); m.material.color.multiplyScalar(0.25 + 0.75 * ((i * 7) % 5) / 5); m.position.set(Math.cos(ang) * 16, 3.6, Math.sin(ang) * 16); bars.add(m); }
    sc.add(bars);
    // 조명
    this.key = new THREE.SpotLight(0xffffff, 400, 40, 0.55, 0.65, 1.5); this.key.position.set(5, 12, 6); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0003; this.key.shadow.normalBias = 0.04; this.key.shadow.radius = 4; sc.add(this.key, this.key.target);
    this.rim1 = new THREE.PointLight(0xe8132b, 90, 22, 1.6); this.rim1.position.set(-6.5, 2.4, -5); sc.add(this.rim1);
    this.rim2 = new THREE.PointLight(0x5a8cff, 60, 22, 1.6); this.rim2.position.set(6.5, 2, -6); sc.add(this.rim2);
    const fill = new THREE.DirectionalLight(0xbfd0ff, 0.7); fill.position.set(-6, 5, 7); sc.add(fill);
    this.car = null; this.api = null; this.angle = 0.9; this.vel = 0.22; this.drag = false; this.pitch = 0.2; this.zoom = 1; this.bars = bars;
    this.shift = 0.14;
  }
  setCar(team, driver) {
    if (this.api) { this.scene.remove(this.api.root); this.api.dispose(); this.api = null; }
    const api = this.api = createCar(team, driver, { liveryRes: 1024 }); api.root.position.set(0, 0, 0); this.scene.add(api.root);
    api.setSpin(0, 0); api.setBrake(0.2, 0); api.setHelmetVisible(true);
    this.ringMat.color.set(team.c1); this.rim1.color.set(team.c1); this.key.target.position.set(0, 0.4, 0); this.team = team;
  }
  update(dt) {
    if (!this.drag) this.angle += this.vel * dt;
    const r = 11.5 * this.zoom, a = this.angle, cam = this.camera;
    cam.position.set(Math.sin(a) * r, 1.7 + this.pitch * 3, Math.cos(a) * r); cam.lookAt(0, 0.55, 0);
    cam.aspect = innerWidth / innerHeight; const wide = cam.aspect > 1.15;
    cam.setViewOffset(innerWidth, innerHeight, wide ? -innerWidth * this.shift : 0, wide ? 0 : innerHeight * 0.1, innerWidth, innerHeight); cam.updateProjectionMatrix();
    this.bars.rotation.y = Math.sin(performance.now() / 9000) * 0.2;
  }
  dispose() { if (this.api) { this.api.dispose(); } }
}
