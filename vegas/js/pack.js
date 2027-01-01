// Reader for the game's geometry files: JSON holding a description plus typed arrays as base64 text
import * as THREE from '../vendor/three.module.min.js';
const TA = { f32: Float32Array, i16: Int16Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array, u32: Uint32Array };
export const progress = { want: 0, got: 0, cb: null };
const tick = () => { progress.got++; progress.cb && progress.cb(progress.got / Math.max(1, progress.want)); };
// base64 text -> bytes, then undo the filters that made the numbers compress well (see tools/pak2json.py)
const B6 = new Uint8Array(128); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => B6[c.charCodeAt(0)] = i);
function unpack([type, n, st, fl, s]) {
  const T = TA[type], w = T.BYTES_PER_ELEMENT, U = w === 1 ? Uint8Array : w === 2 ? Uint16Array : Uint32Array; let b = new Uint8Array(n * w);
  for (let i = 0, p = 0; i < s.length; i += 4) { const v = B6[s.charCodeAt(i)] << 18 | B6[s.charCodeAt(i + 1)] << 12 | B6[s.charCodeAt(i + 2)] << 6 | B6[s.charCodeAt(i + 3)]; b[p++] = v >> 16; b[p++] = v >> 8; b[p++] = v; }
  if (fl & 2 && w > 1) { const q = new Uint8Array(n * w); for (let k = 0; k < w; k++) for (let i = 0, o = k * n; i < n; i++) q[i * w + k] = b[o + i]; b = q; }
  let u = new U(b.buffer); if (fl & 4 && st > 1) { const q = new U(n), m = n / st; for (let k = 0; k < st; k++) for (let i = 0, o = k * m; i < m; i++) q[i * st + k] = u[o + i]; u = q; }
  if (fl & 1) for (let i = st; i < n; i++) u[i] += u[i - st];
  return new T(u.buffer);
}
// phones lose the network for a moment all the time: try a few times before giving up
const wait = ms => new Promise(ok => setTimeout(ok, ms));
export async function grab(url, as = 'json') { for (let i = 0; ; i++) { try { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return await r[as](); } catch (e) { if (i > 3) throw e; await wait(400 * 2 ** i); } } }
export async function loadPack(url) {
  progress.want++; const j = await grab(url), c = j.c.map(unpack); tick(); return { meta: j.m, arr: q => c[q[1]] };
}
export function loadTex(url, { srgb = true, repeat = false, aniso = 4, flip = false, mip = true } = {}) {
  progress.want++;
  return new Promise((ok, no) => {
    let tries = 0; const im = new Image(); if (location.protocol !== 'file:') im.crossOrigin = 'anonymous'; im.onload = () => {
      const t = new THREE.Texture(im); t.flipY = flip; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; tick(); ok(t);
    }; im.onerror = () => { if (++tries > 4) no(new Error('image ' + url)); else setTimeout(() => { im.src = ''; im.src = url; }, 300 * 2 ** tries); }; im.src = url;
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
