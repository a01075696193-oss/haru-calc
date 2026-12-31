// Reader for the game's own geometry containers ("HGP1": JSON header + typed arrays)
import * as THREE from 'three';
const TA = { f32: Float32Array, i16: Int16Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array, u32: Uint32Array };
export const progress = { want: 0, got: 0, cb: null };
const tick = () => { progress.got++; progress.cb && progress.cb(progress.got / Math.max(1, progress.want)); };
export async function loadPack(url) {
  progress.want++; const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const buf = await r.arrayBuffer(), dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x31504748) throw new Error('bad pack ' + url);
  const n = dv.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), base = 8 + n; tick();
  return { meta, arr: q => new TA[q[0]](buf, base + q[1], q[2]) };
}
export function loadTex(url, { srgb = true, repeat = false, aniso = 4, flip = false, mip = true } = {}) {
  progress.want++;
  return new Promise((ok, no) => {
    const im = new Image(); im.onload = () => {
      const t = new THREE.Texture(im); t.flipY = flip; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; tick(); ok(t);
    }; im.onerror = () => no(new Error('image ' + url)); im.src = url;
  });
}
// geometry from a mesh record; positions are expanded to floats, everything else stays quantised
export function geom(p, m) {
  const g = new THREE.BufferGeometry(), q = p.arr(m.pos), v = new Float32Array(m.nv * 3), k = m.s / 32767, c = m.c;
  for (let i = 0; i < m.nv; i++) { v[i * 3] = q[i * 4] * k + c[0]; v[i * 3 + 1] = q[i * 4 + 1] * k + c[1]; v[i * 3 + 2] = q[i * 4 + 2] * k + c[2]; }
  g.setAttribute('position', new THREE.BufferAttribute(v, 3)); g.setAttribute('nrm', new THREE.BufferAttribute(p.arr(m.nrm), 4, true));
  const uv = p.arr(m.uv); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, m.uv[0] === 'u16'));
  if (m.col) g.setAttribute('col', new THREE.BufferAttribute(p.arr(m.col), 4, true)); if (m.mat) g.setAttribute('mat', new THREE.BufferAttribute(p.arr(m.mat), 4, true));
  if (m.ji) { g.setAttribute('ji', new THREE.BufferAttribute(p.arr(m.ji), 4, false)); g.setAttribute('jw', new THREE.BufferAttribute(p.arr(m.jw), 4, true)); }
  if (m.seam) g.setAttribute('seam', new THREE.BufferAttribute(p.arr(m.seam), 1, true));
  for (const e of ['p1', 'p2']) if (m[e]) { const a = p.arr(m[e]), b = new Float32Array(m.nv * 3); for (let i = 0; i < m.nv; i++) for (let j = 0; j < 3; j++) b[i * 3 + j] = a[i * 4 + j] * k + c[j]; g.setAttribute(e, new THREE.BufferAttribute(b, 3)); g.setAttribute(e + 'n', new THREE.BufferAttribute(p.arr(m[e + 'n']), 4, true)); }
  g.setIndex(new THREE.BufferAttribute(p.arr(m.idx), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...c), m.s * 1.8); return g;
}
