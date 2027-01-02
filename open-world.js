// Open world maps: large places you can walk and drive through, with your build standing in the middle of them.
//   Sparx Bay      a coastal city: streets with traffic and pedestrians, towers, a beach, a pier and hills (open-world-city.js)
//   Highland Lake  mountains, a lake, pine forest and meadows
// Everything is made in the browser from code. Nothing is downloaded and nothing goes into the user's project file.
// They appear with the other Scapes. The middle 24 m is flat, level ground at floor height, so models stay where they are.
//
// While a map is on, app.openMap answers for the ground, walls and edges when someone walks (humans-living.js),
// and the sun's shadow follows whoever is looking (studio.js).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI } = Math, TAU = PI * 2;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const pause = () => new Promise((r) => setTimeout(r, 0));

/* How much is drawn. "near" is how far away things keep their good version, in metres. "close" is how many of each kind
   are drawn in their finest version, up to "reach" metres away; "sward" is how far the grass goes, "thick" how dense it is. */
export const LEVELS = {
  balanced: { name: 'Balanced', motors: 1, terrain: 220, sea: 120, near: 32, fine: 4, bays: 40, leaf: 0.45, grass: 5000, forest: 1700, cars: 16, people: 24, looks: 5, close: 2, reach: 11, sward: 24, thick: 3.2 },
  high: { name: 'High', motors: 2, terrain: 380, sea: 200, near: 48, fine: 7, bays: 65, leaf: 0.75, grass: 14000, forest: 3200, cars: 28, people: 50, looks: 8, close: 4, reach: 16, sward: 32, thick: 6 },
  ultra: { name: 'Ultra', motors: 5, terrain: 620, sea: 300, near: 100, fine: 16, bays: 140, leaf: 1.1, grass: 34000, forest: 6000, cars: 42, people: 95, looks: 11, close: 9, reach: 26, sward: 48, thick: 9 },
  max: { name: 'Maximum', motors: 10, terrain: 1000, sea: 420, near: 190, fine: 36, bays: 320, leaf: 1.7, grass: 80000, forest: 10000, cars: 60, people: 160, looks: 15, close: 20, reach: 40, sward: 64, thick: 14 },
};

/* ------------------------------------------------------------------ noise */

const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const fbm = (x, y, n = 4) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); t += a; a *= 0.5; const k = x * 1.62 - y * 1.21 + 3.7; y = x * 1.21 + y * 1.62 + 8.3; x = k; } return s / t; };
export const ridge = (x, y, n = 5) => { let s = 0, a = 0.5, t = 0, w = 1; for (let i = 0; i < n; i++) { let v = 1 - Math.abs(noise(x, y) * 2 - 1); v *= v * w; w = clamp(v * 1.7, 0, 1); s += v * a; t += a; a *= 0.5; const k = x * 1.7 - y * 1.1 + 1.3; y = x * 1.1 + y * 1.7 + 4.1; x = k; } return s / t; };

// Soft tiling noise as a picture: four different patterns in its four channels.
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4), H = (x, y, c, n) => hash(((x % n) + n) % n + c * 91, ((y % n) + n) % n + c * 37);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 4; c++) {
    let s = 0, a = 0.5, t = 0;
    for (let n = 6 + c * 2, o = 0; o < 5; o++, n *= 2, a *= 0.55) { const px = (x / size) * n, py = (y / size) * n, i = Math.floor(px), j = Math.floor(py), u = smooth(0, 1, px - i), v = smooth(0, 1, py - j); s += a * lerp(lerp(H(i, j, c + o, n), H(i + 1, j, c + o, n), u), lerp(H(i, j + 1, c + o, n), H(i + 1, j + 1, c + o, n), u), v); t += a; }
    data[(y * size + x) * 4 + c] = clamp(s / t, 0, 1) * 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------- shapes gathered into one mesh */

const tint = new THREE.Color();
export class Soup {
  constructor() { this.p = []; this.n = []; this.c = []; this.t = []; this.i = []; }
  // four corners, counter-clockwise from outside; uv runs [u0, v0, u1, v1]
  quad(a, b, c, d, color = '#ffffff', uv = [0, 0, 1, 1]) {
    const k = this.p.length / 3, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    tint.set(color);
    for (const q of [a, b, c, d]) { this.p.push(...q); this.n.push(nx / l, ny / l, nz / l); this.c.push(tint.r, tint.g, tint.b); }
    this.t.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  box(x0, y0, z0, x1, y1, z1, color, { bottom = false, top = true, uv = 0.5 } = {}) {
    const X = (x1 - x0) * uv, Y = (y1 - y0) * uv, Z = (z1 - z0) * uv;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0, 0, X, Y]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, [0, 0, X, Y]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, [0, 0, Z, Y]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [0, 0, Z, Y]);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, [x0 * uv, -z1 * uv, x1 * uv, -z0 * uv]);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, [0, 0, X, Z]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setIndex(this.i);
    return g;
  }
}
// Colour a ready-made shape and drop what cannot be merged.
export function tinted(g, color, shade = null) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new THREE.Color();
  for (let i = 0; i < n; i++) { k.set(color); if (shade) k.multiplyScalar(shade(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i))); k.toArray(c, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
export const fuse = (list) => { const flat = list.map((g) => (g.index ? g.toNonIndexed() : g)), out = mergeGeometries(flat); list.forEach((g) => g.dispose()); flat.forEach((g) => g.dispose()); return out; };
// A light copy of a dense shape: points that share a small cell, facing and finish become one. Attributes of the first point win.
// group(i) may return a whole number below 10000 that keeps different finishes apart.
export function lighten(g, cell, group = null) {
  const src = g.index ? g.toNonIndexed() : g, P = src.attributes.position.array, N = src.attributes.normal.array, names = Object.keys(src.attributes), n = P.length / 3, seen = new Map(), first = [], sum = new Float32Array(n * 7), of = new Uint32Array(n), cellAt = typeof cell === 'function' ? cell : null;
  let step = cellAt ? 1 : cell;
  const near = (v) => Math.round(v / step) + 300;
  for (let i = 0; i < n; i++) {
    if (cellAt) step = cellAt(i);
    const j = i * 3, x = P[j], y = P[j + 1], z = P[j + 2], a = N[j], b = N[j + 1], c = N[j + 2], key = (((near(x) * 600 + near(y)) * 600 + near(z)) * 27 + (Math.round(a * 0.8) + 1) * 9 + (Math.round(b * 0.8) + 1) * 3 + Math.round(c * 0.8) + 1) * 10000 + (group ? group(i) : 0);    let k = seen.get(key);
    if (k === undefined) { k = first.length; seen.set(key, k); first.push(i); }
    const s = k * 7; sum[s] += x; sum[s + 1] += y; sum[s + 2] += z; sum[s + 3] += a; sum[s + 4] += b; sum[s + 5] += c; sum[s + 6]++; of[i] = k;
  }
  const out = new THREE.BufferGeometry(), index = [];
  for (const name of names) { const { array: from, itemSize: size } = src.attributes[name], data = new Float32Array(first.length * size); first.forEach((i, k) => { for (let c = 0; c < size; c++) data[k * size + c] = from[i * size + c]; }); out.setAttribute(name, new THREE.BufferAttribute(data, size)); }
  first.forEach((_, k) => { const s = sum.subarray(k * 7, k * 7 + 7); out.attributes.position.setXYZ(k, s[0] / s[6], s[1] / s[6], s[2] / s[6]); const l = Math.hypot(s[3], s[4], s[5]) || 1; out.attributes.normal.setXYZ(k, s[3] / l, s[4] / l, s[5] / l); });
  const done = new Set();
  for (let i = 0; i < n; i += 3) { const a = of[i], b = of[i + 1], c = of[i + 2]; if (a === b || b === c || a === c) continue; const lo = Math.min(a, b, c), hi = Math.max(a, b, c), key = (lo * 100000 + (a + b + c - lo - hi)) * 100000 + hi; if (done.has(key)) continue; done.add(key); index.push(a, b, c); }
  out.setIndex(index);
  if (src !== g) src.dispose();
  return out;
}
export const faces = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

/* ------------------------------------------------------------------ plants */

// Leaves are real leaf shapes, not see-through cards, so they stay crisp up close and need no sorting.
function leaves(list) {                                        // [x,y,z, dirX,dirY,dirZ, length, width, color, bend]
  const n = list.length, p = new Float32Array(n * 18), nn = new Float32Array(n * 18), c = new Float32Array(n * 18), d = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(), a = new THREE.Vector3();
  list.forEach(([x, y, z, dx, dy, dz, len, wide, color, soft], i) => {
    d.set(dx, dy, dz).normalize(); s.set(d.z, 0, -d.x); if (s.lengthSq() < 1e-4) s.set(1, 0, 0); s.normalize(); up.crossVectors(s, d).normalize(); if (up.y < 0) { up.negate(); s.negate(); }
    const mid = a.set(x, y, z).addScaledVector(d, len * 0.42), tip = [x + d.x * len, y + d.y * len - len * 0.12, z + d.z * len], drop = wide * 0.35;
    const l = [mid.x + s.x * wide - up.x * drop, mid.y + s.y * wide - up.y * drop, mid.z + s.z * wide - up.z * drop], r = [mid.x - s.x * wide - up.x * drop, mid.y - s.y * wide - up.y * drop, mid.z - s.z * wide - up.z * drop];
    p.set([x, y, z, ...l, ...tip, x, y, z, ...tip, ...r], i * 18);
    tint.set(color);
    const m = soft ?? [up.x, up.y, up.z];                      // canopy leaves borrow the crown's round normal, which gives soft light
    for (let k = 0; k < 6; k++) { nn.set(m, i * 18 + k * 3); c.set([tint.r, tint.g, tint.b], i * 18 + k * 3); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 12), 2));
  return g;
}
// A spray is a small twig with a dozen or more leaves on it, cut out of a picture: the way a crown gets its hundreds of thousands of leaves.
function sprays(list) {                                        // [x,y,z, dirX,dirY,dirZ, length, half width, color, soft normal]
  const n = list.length, p = new Float32Array(n * 18), nn = new Float32Array(n * 18), c = new Float32Array(n * 18), t = new Float32Array(n * 12), d = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(), a = 0.05;
  list.forEach(([x, y, z, dx, dy, dz, len, wide, color, soft], i) => {
    d.set(dx, dy, dz).normalize(); s.set(d.z, Math.sin(i * 1.7) * 0.9, -d.x); s.addScaledVector(d, -s.dot(d)); if (s.lengthSq() < 1e-4) s.set(1, 0, 0); s.normalize(); up.crossVectors(s, d);
    const q = (u, v) => [x + d.x * len * v + s.x * wide * u, y + d.y * len * v + s.y * wide * u - 0.12 * len * v * v, z + d.z * len * v + s.z * wide * u], A = q(-1, 0), B = q(1, 0), C = q(1, 1), D = q(-1, 1);
    p.set([...A, ...B, ...C, ...A, ...C, ...D], i * 18); t.set([a, a, 1, a, 1, 1, a, a, 1, 1, a, 1], i * 12); tint.set(color);
    for (let k = 0; k < 6; k++) { nn.set(soft, i * 18 + k * 3); c.set([tint.r, tint.g, tint.b], i * 18 + k * 3); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(t, 2)); g.normalizeNormals();
  return g;
}
export function twigPicture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), r = rng(88);
  const leaf = (X, Y, a, L) => { x.save(); x.translate(X, Y); x.rotate(a); const v = 175 + r() * 80, g = x.createLinearGradient(0, -L * 0.3, 0, L * 0.3); g.addColorStop(0, `rgb(${v},${v},${v * 0.86})`); g.addColorStop(0.49, `rgb(${v * 0.86},${v * 0.9},${v * 0.72})`); g.addColorStop(0.52, `rgb(${v * 0.7},${v * 0.74},${v * 0.58})`); g.addColorStop(1, `rgb(${v * 0.86},${v * 0.88},${v * 0.72})`); x.fillStyle = g; x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(L * 0.22, -L * 0.34, L * 0.62, -L * 0.28, L, 0); x.bezierCurveTo(L * 0.62, L * 0.28, L * 0.22, L * 0.34, 0, 0); x.fill(); x.strokeStyle = 'rgba(255,255,220,.4)'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(0, 0); x.lineTo(L * 0.94, 0); for (let k = 1; k < 5; k++) for (const s of [-1, 1]) { x.moveTo(L * k * 0.17, 0); x.lineTo(L * (k * 0.17 + 0.15), s * L * 0.16); } x.stroke(); x.restore(); };
  x.lineCap = 'round'; const arm = (X, Y, a, L, w, n) => { x.strokeStyle = 'rgb(112,96,74)'; x.lineWidth = w; x.beginPath(); x.moveTo(X, Y); const ex = X + Math.cos(a) * L, ey = Y + Math.sin(a) * L; x.lineTo(ex, ey); x.stroke(); for (let i = 0; i < n; i++) { const u = (i + 0.6) / n; leaf(X + Math.cos(a) * L * u, Y + Math.sin(a) * L * u, a + (i % 2 ? 1 : -1) * (0.65 + r() * 0.5), 66 + r() * 30); } leaf(ex, ey, a + (r() - 0.5) * 0.4, 84); };
  const up = -PI / 2; arm(270, 505, up, 370, 7, 8); arm(270, 420, up - 0.75, 200, 5, 6); arm(270, 385, up + 0.75, 195, 5, 6); arm(270, 270, up - 0.6, 160, 4, 4); arm(270, 250, up + 0.62, 150, 4, 4);
  x.fillStyle = '#fff'; x.fillRect(0, S - 14, 14, 14);         // plain leaves and bark take their colour from this corner
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}
const plainUv = (g) => { g.attributes.uv?.array.fill(0.004); return g; };
const limb = (points, r0, r1, sides, color, rings = 10) => {
  const path = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))), g = new THREE.TubeGeometry(path, rings, 1, sides), P = g.attributes.position, at = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) { path.getPointAt(i / rings, at); const r = lerp(r0, r1, i / rings) * (1 + 0.08 * Math.sin(i * 2.4)); for (let k = 0; k <= sides; k++) { const j = i * (sides + 1) + k; P.setXYZ(j, at.x + (P.getX(j) - at.x) * r, at.y + (P.getY(j) - at.y) * r, at.z + (P.getZ(j) - at.z) * r); } }
  return tinted(plainUv(g), color, (x, y) => 0.8 + 0.3 * hash(Math.round(y * 9), 3));
};
const shift = (hex, r, k = 0.1) => `#${new THREE.Color(hex).offsetHSL((r() - 0.5) * 0.05, (r() - 0.5) * 0.12, (r() - 0.5) * k).getHexString()}`;

export function palm(k, far = false) {                         // about 9 m
  const r = rng(11), list = [limb([[0, -0.3, 0], [0.25, 2.5, 0.05], [0.7, 5.4, 0.1], [1.3, 8.2, 0.1]], 0.24, 0.13, far ? 5 : Math.round(9 + 5 * k), '#8d7a63', far ? 5 : Math.round(18 + 22 * k))], blades = [], fronds = far ? 11 : Math.round(15 + 7 * k);
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU * 2.62, rise = lerp(1.05, -0.35, f / fronds), len = 3 + r() * 0.7, n = far ? 7 : Math.round(18 + 22 * k), ca = Math.cos(a), sa = Math.sin(a), green = shift(f > fronds * 0.8 ? '#8a8a3e' : '#4f7f2e', r);
    let px = 1.3, py = 8.25, pz = 0.1, ang = rise;
    for (let i = 0; i < n; i++) {
      const t = i / n, st = len / n;
      px += Math.cos(ang) * ca * st; pz += Math.cos(ang) * sa * st; py += Math.sin(ang) * st; ang -= (2.0 / n) * (0.5 + t);
      const w = Math.sin(PI * clamp(0.12 + t * 0.9, 0, 1)) * 0.85;
      for (const s of [1, -1]) blades.push([px, py, pz, ca * 0.75 - sa * s, -0.42, sa * 0.75 + ca * s, w * (far ? 1.15 : 1), far ? 0.17 : 0.032 + 0.03 / k, green]);
    }
  }
  list.push(leaves(blades));
  if (!far) for (let i = 0; i < 5; i++) list.push(tinted(plainUv(new THREE.SphereGeometry(0.13, 10, 8)).translate(1.3 + Math.cos(i * 1.3) * 0.22, 7.95, 0.1 + Math.sin(i * 1.3) * 0.22), '#6b4a2a'));
  return fuse(list);
}
export function broadleaf(k, far = false, seed = 5) {          // about 7 m
  const r = rng(seed), bark = '#5d4a3a', list = [limb([[0, -0.2, 0], [0.06, 1.3, 0.04], [0, 2.7, 0], [0.1, 4.4, 0.05]], 0.2, 0.07, far ? 5 : 10, bark, far ? 3 : 14)], puffs = [], all = [];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, up = 3.6 + (i / 9) * 2.6, out = 1.55 * Math.sin(PI * clamp(0.25 + (i / 9) * 0.7, 0, 1)); puffs.push([Math.cos(a) * out, up, Math.sin(a) * out, 1.15 + r() * 0.45]); if (!far) list.push(limb([[0, 2 + i * 0.22, 0], [Math.cos(a) * out * 0.5, lerp(2 + i * 0.22, up, 0.6), Math.sin(a) * out * 0.5], [Math.cos(a) * out, up, Math.sin(a) * out]], 0.075, 0.02, 6, bark, 5)); }
  const n = far ? 300 : Math.round(1500 * Math.min(k, 9)), size = far ? 1.05 : 0.6 / Math.min(k, 9) ** 0.28;
  for (let i = 0; i < n; i++) {
    const [x, y, z, R] = puffs[i % puffs.length], u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u), dx = q * Math.cos(a), dz = q * Math.sin(a), deep = r(), rr = R * (0.28 + 0.72 * Math.sqrt(deep)), light = (0.5 + 0.5 * deep) * (0.72 + 0.5 * clamp((u + 1) / 2 + (y - 4.5) * 0.12, 0, 1));
    const tone = new THREE.Color(shift('#5f7c34', r, 0.09)).multiplyScalar(light * 1.45);
    all.push([x + dx * rr, y + u * rr * 0.86, z + dz * rr, dx + (r() - 0.5) * 1.5, u * 0.5 + (r() - 0.4), dz + (r() - 0.5) * 1.5, size * (0.8 + r() * 0.5), size * 0.45, `#${tone.getHexString()}`, [dx * 0.8, u * 0.7 + 0.35, dz * 0.8]]);
  }
  list.push(sprays(all));
  return fuse(list);
}
export function pine(k, far = false) {                         // about 11 m
  const r = rng(23), list = [limb([[0, -0.4, 0], [0.04, 5, 0], [0, 11, 0]], 0.22, 0.02, far ? 4 : 9, '#4a382a', far ? 3 : 16)], all = [], tiers = far ? 17 : Math.round(20 + 12 * k), arms = far ? 7 : Math.round(9 + 4 * k);
  for (let t = 0; t < tiers; t++) {
    const h = t / tiers, y = 1.5 + h * 9.4, reach = lerp(2.5, 0.18, Math.pow(h, 0.85));
    for (let a = 0; a < arms; a++) {
      const g = ((a + (t % 2) * 0.5 + r() * 0.35) / arms) * TAU, dx = Math.cos(g), dz = Math.sin(g), len = reach * (0.82 + r() * 0.3), green = shift('#2c4a2e', r, 0.07);
      if (far) { all.push([dx * 0.1, y, dz * 0.1, dx, -0.2 - 0.3 * r(), dz, len * (0.75 + 0.45 * r()), len * 0.25, shift(t % 2 ? '#2b4a2d' : '#22402a', r, 0.05), [dx * 0.8, 0.6, dz * 0.8]]); continue; }
      const twigs = Math.round(5 + 4 * k);
      for (let i = 0; i < twigs; i++) { const s = (i + 0.4) / twigs, w = (1 - s * 0.6) * 0.42 * (0.5 + reach * 0.35); for (const q of [1, -1]) all.push([dx * len * s, y - 0.32 * len * s, dz * len * s, dx * 0.8 - dz * q, -0.3, dz * 0.8 + dx * q, w, w * 0.11, green, [dx * 0.6 - dz * q * 0.3, 0.75, dz * 0.6 + dx * q * 0.3]]); }
      all.push([dx * len * 0.8, y - 0.26 * len, dz * len * 0.8, dx, -0.25, dz, len * 0.3, 0.06, green]);
    }
  }
  list.push(leaves(all));
  return fuse(list);
}
function tuft(flower) {                                        // a small clump of grass
  const r = rng(flower ? 31 : 7), all = [];
  for (let i = 0; i < 14; i++) { const a = r() * TAU, d = r() * 0.16; all.push([Math.cos(a) * d, 0, Math.sin(a) * d, Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35, 0.18 + r() * 0.2, 0.012, shift('#6d9440', r, 0.12), [0, 1, 0]]); }
  if (flower) for (let i = 0; i < 4; i++) { const a = r() * TAU, x = Math.cos(a) * 0.12, z = Math.sin(a) * 0.12, h = 0.27 + r() * 0.12; for (let q = 0; q < 6; q++) all.push([x, h, z, Math.cos(q * 1.05), 0.25, Math.sin(q * 1.05), 0.05, 0.02, flower, [0, 1, 0]]); }
  return leaves(all);
}
export function shrub(k) {                                            // waist-high bush
  const r = rng(61), all = [], list = [], n = Math.round(420 * k);
  for (let i = 0; i < 9 && k > 0.2; i++) { const a = i * 2.4; list.push(limb([[0, -0.1, 0], [Math.cos(a) * 0.2, 0.35, Math.sin(a) * 0.2], [Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5]], 0.018, 0.006, 5, '#4d4034', 4)); }
  for (let i = 0; i < n; i++) { const a = r() * TAU, u = r(), q = Math.sqrt(1 - u * u), R = 0.62 + 0.2 * Math.sin(a * 3) + 0.12 * Math.sin(a * 5 + 1), rr = R * (0.55 + 0.5 * Math.sqrt(r())), dx = q * Math.cos(a), dz = q * Math.sin(a), size = (0.24 + r() * 0.1) / Math.max(0.2, Math.min(k, 3)) ** 0.3; all.push([dx * rr, 0.12 + u * rr * 1.05, dz * rr, dx + (r() - 0.5) * 1.4, 0.3 + (r() - 0.3), dz + (r() - 0.5) * 1.4, size, size * 0.4, `#${new THREE.Color(shift('#45602c', r, 0.07)).multiplyScalar(0.6 + 0.55 * u).getHexString()}`, [dx * 0.8, u * 0.7 + 0.35, dz * 0.8]]); }
  list.push(sprays(all));
  return fuse(list);
}
// Blades of grass that bend, dark at the root and pale at the tip. kind: grass, tall, flower, clover, stones
function blades(kind, count, joints, seed) {
  const r = rng(seed), P = [], Nn = [], C = [], I = [], a = new THREE.Color(), b = new THREE.Color(), c = new THREE.Color();
  const blade = (x, z, turn, tall, wide, bend, low, high) => {
    const dx = Math.cos(turn), dz = Math.sin(turn), base = P.length / 3; a.set(low); b.set(high);
    for (let j = 0; j <= joints; j++) { const t = j / joints, w = wide * (1 - t * t * 0.95), out = bend * t * t, y = tall * (t - 0.22 * bend * t * t); c.copy(a).lerp(b, t); for (const s of j === joints ? [0] : [-1, 1]) { P.push(x + dx * out - dz * w * s, y, z + dz * out + dx * w * s); Nn.push(dx * 0.25 - dz * s * 0.3, 0.92, dz * 0.25 + dx * s * 0.3); C.push(c.r, c.g, c.b); } if (j < joints - 1) { const k = base + j * 2; I.push(k, k + 1, k + 3, k, k + 3, k + 2); } else if (j === joints - 1) { const k = base + j * 2; I.push(k, k + 1, k + 2); } }
  };
  const disc = (x, y, z, R, n, color, cup = 0.3) => { for (let q = 0; q < n; q++) { const t = (q / n) * TAU, u = t + (TAU / n) * 0.42, v = t - (TAU / n) * 0.42, k = P.length / 3; a.set(color); P.push(x, y, z, x + Math.cos(v) * R * 0.75, y + R * cup, z + Math.sin(v) * R * 0.75, x + Math.cos(t) * R, y + R * cup * 0.7, z + Math.sin(t) * R, x + Math.cos(u) * R * 0.75, y + R * cup, z + Math.sin(u) * R * 0.75); for (let e = 0; e < 4; e++) { Nn.push(0, 1, 0); const d = e ? 1 : 0.65; C.push(a.r * d, a.g * d, a.b * d); } I.push(k, k + 2, k + 1, k, k + 3, k + 2); } };
  for (let i = 0; i < count; i++) {
    const t = r() * TAU, d = 0.24 * Math.sqrt(r()), x = Math.cos(t) * d, z = Math.sin(t) * d, straw = r() < 0.14;
    if (kind === 'stones') { const g = new THREE.IcosahedronGeometry(0.02 + r() ** 2 * 0.07, 1), q = g.attributes.position, k = P.length / 3, squash = 0.45 + r() * 0.35, tone = 0.6 + r() * 0.6; a.set(['#8b857a', '#75706a', '#9a8f7e', '#6a6c70'][i % 4]).multiplyScalar(tone); for (let e = 0; e < q.count; e++) { const h = 0.8 + 0.35 * hash(Math.round(q.getX(e) * 900) + i * 7, Math.round(q.getZ(e) * 900 + q.getY(e) * 500)); P.push(x * 2 + q.getX(e) * h, q.getY(e) * h * squash + 0.01, z * 2 + q.getZ(e) * h); Nn.push(q.getX(e) * 20, q.getY(e) * 28, q.getZ(e) * 20); C.push(a.r, a.g, a.b); I.push(k + e); } continue; }
    if (kind === 'clover') { const y = 0.03 + r() * 0.05; disc(x * 1.3, y, z * 1.3, 0.016 + r() * 0.012, 3, shift('#4f7a35', r, 0.08), 0.15); continue; }
    if (kind === 'flower' && i % 5 === 0) { const h = 0.16 + r() * 0.18, col = ['#f0eee6', '#e9c93f', '#8f78c8', '#d98aa6'][Math.floor(r() * 4)]; blade(x, z, t, h, 0.0016, 0.05, '#4c6a30', '#5f7f3a'); disc(x + Math.cos(t) * 0.05, h * 0.98, z + Math.sin(t) * 0.05, 0.017 + r() * 0.01, 7, col); continue; }
    const tall = (kind === 'tall' ? 0.3 + r() * 0.38 : 0.07 + r() * 0.17);
    blade(x, z, t + (r() - 0.5) * 2, tall, (0.0028 + r() * 0.0026) * (joints < 3 ? 2.1 : 1), tall * (0.25 + r() * 0.65), straw ? '#6b6236' : shift('#2f4220', r, 0.05), straw ? '#b7a867' : shift('#77904a', r, 0.12));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.normalizeNormals();
  return g;
}
function boulder(k) {
  const g = new THREE.IcosahedronGeometry(1, clamp(Math.round(3 + k * 3), 3, 30)), P = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const n = 0.72 + 0.5 * fbm(v.x * 1.3 + 9, v.y * 1.3 + v.z * 1.9 + 4, 5); P.setXYZ(i, v.x * n * 1.2, v.y * n * 0.8, v.z * n); }
  g.computeVertexNormals();
  return tinted(g, '#8b857a', (x, y, z) => 0.75 + 0.5 * fbm(x * 4 + 5, y * 4 + z * 3, 3));
}

/* ------------------------------------------------------------------ places */

// haze: how thick the air is. cover: how much more cloud than usual. wet: how wet the streets are. rain, storm, neon: what they say.
export const MOODS = {
  day: { sun: [0.45, 0.75, 0.5], sunColor: 0xfff1dc, power: 3.3, zenith: '#2f6fc4', horizon: '#c4dcec', cloud: '#ffffff', shade: '#a9b9cb', fill: ['#cfe2ff', '#7c7566', 0.5], fog: '#c6d9e6', exposure: 0.95, env: 0.8, night: 0 },
  sunset: { sun: [-0.62, 0.42, 0.66], sunColor: 0xffb877, power: 4.6, zenith: '#3f66a8', horizon: '#ffc083', cloud: '#ffd9b0', shade: '#a08a94', fill: ['#d9d3d0', '#8a6d52', 0.55], fog: '#e8c3a0', exposure: 1.1, env: 0.8, night: 0.5 },
  night: { sun: [-0.4, 0.62, 0.55], sunColor: 0x9db7ff, power: 0.7, zenith: '#050a1c', horizon: '#25335c', cloud: '#2c3a60', shade: '#141c36', fill: ['#4a5c94', '#22222c', 0.5], fog: '#18213d', exposure: 1.15, env: 0.75, night: 1 },
  misty: { sun: [0.3, 0.8, 0.4], sunColor: 0xe8eef5, power: 1.25, zenith: '#8b9aa8', horizon: '#c3ccd2', cloud: '#d8dee3', shade: '#98a3ad', fill: ['#d6dee6', '#6f6e68', 0.9], fog: '#bcc6cc', exposure: 1, env: 0.95, night: 0.12, haze: 4.2, cover: 0.16, wet: 0.3 },
  neon: { sun: [-0.4, 0.62, 0.55], sunColor: 0x8fa4ff, power: 0.5, zenith: '#070514', horizon: '#3b1d52', cloud: '#3a2350', shade: '#140f26', fill: ['#5a4a9c', '#2a1a2c', 0.55], fog: '#1d1230', exposure: 1.2, env: 0.8, night: 1, haze: 1.8, cover: 0.04, wet: 1, rain: 0.5, neon: 1 },
  storm: { sun: [0.3, 0.7, 0.4], sunColor: 0xb8c6d8, power: 0.65, zenith: '#28323d', horizon: '#5c6872', cloud: '#59636d', shade: '#2a323b', fill: ['#8494a4', '#3b3d3c', 0.7], fog: '#55616a', exposure: 1.05, env: 0.75, night: 0.55, haze: 3, cover: 0.2, wet: 1, rain: 1, storm: 1 },
};
// The mood picked in the World panel wins over the one a map comes with (own-world.js).
export const weather = { pick: null };
const SEA = -0.9;
export const PLACES = {
  bay: {
    grass(x, z, h, slope) { return Math.max(Math.abs(x) - 356, -z - 302) < 0 ? 0 : smooth(0.2, 0.7, h) * smooth(0.75, 0.45, slope) * smooth(110, 60, z); }, stony: () => 0,
    city: true, reach: 1700, bounds: [-560, 560, -620, 230], snow: 1e9,
    shore: (x) => 170 + 13 * Math.sin(x / 130) + 7 * Math.sin(x / 47 + 1) + smooth(380, 900, Math.abs(x)) * 60 * Math.sin(x / 210),
    height(x, z) {
      const zs = this.shore(x), out = Math.max(Math.abs(x) - 350, -z - 296, 0);
      let h = z < 116 ? -0.3 : z < zs ? lerp(-0.12, SEA, Math.pow((z - 116) / (zs - 116), 1.35)) : SEA - 0.055 * (z - zs) - 0.02 * Math.min(40, z - zs);
      if (h < -16) h = -16 + noise(x / 40, z / 40) * 2;
      if (out > 0 && z < zs) h += smooth(0, 14, out) * 0.35 * smooth(6, 40, zs - z) + smooth(20, 460, out) * smooth(4, 190, zs - z) * (24 + 190 * ridge(x / 420 + 3, z / 420, 5)) + smooth(8, 60, out) * smooth(6, 60, zs - z) * 3.5 * fbm(x / 28, z / 28, 3);
      return h;
    },
    color(h, slope, x, z, c) {
      const n = fbm(x / 17, z / 17, 3), zs = this.shore(x), sand = z > 112 && zs - z < 60 + n * 16 && h < 3;
      if (sand) c.set('#e2cda2').multiplyScalar(lerp(0.62, 1, smooth(SEA - 0.1, SEA + 0.35, h)));      // darker where it is wet
      else { c.set('#566a38').lerp(tint.set('#857f4c'), smooth(0.35, 0.7, n)); c.lerp(tint.set('#81796c'), smooth(0.45, 0.85, slope)); }
    },
  },
  lake: {
    grass(x, z, h, slope) { return Math.max(Math.abs(x), Math.abs(z)) < 13.5 ? 0 : smooth(-1.1, -0.4, h) * smooth(0.75, 0.45, slope) * smooth(95, 60, h); }, stony: (h) => smooth(0.2, -0.9, h),
    city: false, reach: 1500, bounds: [-620, 620, -620, 620], snow: 118, level: -1.6,
    height(x, z) {
      const d = Math.hypot(x, z), l = Math.hypot(x - 90, (z - 215) * 0.9) + 26 * (fbm(x / 45, z / 45, 3) - 0.5) * 2;
      let h = smooth(20, 60, d) * (fbm(x / 48, z / 48, 4) - 0.42) * 9 + smooth(170, 820, d) * (24 + 330 * Math.pow(ridge(x / 520 + 7, z / 520 + 2, 6), 1.25)) + smooth(60, 300, d) * 14 * fbm(x / 90, z / 90, 4);
      if (d < 60) h = Math.max(h, -0.6 * smooth(20, 60, d));
      h = lerp(h, -1.6 - 9 * smooth(165, 60, l), smooth(200, 160, l));
      return d < 20 ? -0.05 : h - 0.05;
    },
    color(h, slope, x, z, c) {
      const n = fbm(x / 21, z / 21, 4);
      c.set('#4d5f33').lerp(tint.set('#7d7747'), smooth(0.38, 0.7, n)); c.lerp(tint.set('#5b4b38'), 0.7 * smooth(0.6, 0.72, fbm(x / 11 + 60, z / 11, 3)));
      c.lerp(tint.set('#4c5a30'), smooth(26, 70, h));
      c.lerp(tint.set('#77716a'), Math.max(smooth(0.42, 0.72, slope), smooth(75, 120, h + n * 30)));
      c.lerp(tint.set('#857a68'), smooth(-0.5, -1.2, h)); c.multiplyScalar(lerp(1, 0.5, smooth(-1.25, -1.6, h)));
      c.lerp(tint.set('#f3f7fc'), smooth(112, 138, h + n * 36) * smooth(1.25, 0.7, slope));
    },
  },
};

/* ------------------------------------------------------------- building a map */

let picked = !!LEVELS[localStorage.getItem('techsparxMapDetail')], quality = LEVELS[localStorage.getItem('techsparxMapDetail')] ? localStorage.getItem('techsparxMapDetail') : 'high';
export const mapDetail = { get value() { return quality; }, set(v) { if (LEVELS[v]) { quality = v; picked = true; localStorage.setItem('techsparxMapDetail', v); } } };

export async function buildMap(app, spec, { time, renderer }) {
  const gl = renderer.getContext(), chip = gl.getExtension('WEBGL_debug_renderer_info'), small = /intel|mali|adreno|powervr|swiftshader/i.test(chip ? gl.getParameter(chip.UNMASKED_RENDERER_WEBGL) : '');
  if (!picked && (small || (app.graphics?.level ?? 3) < 3)) quality = 'balanced';      // built-in graphics start light; the Detail menu goes all the way up
  const place = PLACES[spec.map], sky0 = MOODS[weather.pick] ?? MOODS[spec.mood], mood = { ...sky0 }, L = { ...LEVELS[quality], id: quality }, group = new THREE.Group(), sunDir = new THREE.Vector3(...mood.sun).normalize(), sea = place.level ?? SEA;
  group.name = `scape:${spec.id}`;
  const shared = { uTime: time, uNight: { value: mood.night }, uNoise: { value: noiseTexture() }, uWet: { value: mood.wet ?? 0 } }, updates = [], lods = [], redo = [];
  const add = (o, { cast = false, receive = true, veil = false } = {}) => { o.raycast = () => {}; o.castShadow = cast; o.receiveShadow = receive; if (veil) app.overlays.push(o); group.add(o); return o; };

  /* ---- the ground: a grid that is finer near the middle, in tiles so what is behind you is skipped */
  const N = L.terrain, R = place.reach, warp = (t) => R * (0.42 * t + 0.58 * t * t * t), line = Float64Array.from({ length: N + 1 }, (_, i) => warp((i / N) * 2 - 1)), hs = new Float32Array((N + 1) ** 2);
  for (let j = 0; j <= N; j++) { for (let i = 0; i <= N; i++) hs[j * (N + 1) + i] = place.height(line[i], line[j]); if (j % 40 === 0) await pause(); }
  const cell = (v) => { let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (line[m] <= v) a = m; else b = m; } return a; };
  // the height of the drawn surface itself, so feet never float above it or sink in
  const terrainAt = (x, z) => {
    x = clamp(x, -R, R); z = clamp(z, -R, R);
    const i = cell(x), j = cell(z), u = (x - line[i]) / (line[i + 1] - line[i]), v = (z - line[j]) / (line[j + 1] - line[j]), W = N + 1, a = hs[j * W + i], b = hs[j * W + i + 1], c = hs[(j + 1) * W + i], d = hs[(j + 1) * W + i + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const hidden = (x, z) => place.city && Math.abs(x) < 344 && z > -290 && z < 100;      // under the streets
  const earth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
  earth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform sampler2D uNoise; vec3 gTilt; float gRock;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 gA = texture2D(uNoise, vAt.xz * 0.021), gB = texture2D(uNoise, vAt.xz * 0.23), gC = texture2D(uNoise, mat2(0.87, 0.5, -0.5, 0.87) * vAt.xz * 1.1), gE = texture2D(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * vAt.xz * 5.3);
        float away = length(vViewPosition), near = exp(-away * 0.03), mid = exp(-away * 0.0035), tight = exp(-away * 0.16); vec4 gD = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * vAt.xz * 0.0063);
        vec3 up_ = inverseTransformDirection(normalize(vNormal), viewMatrix); gRock = smoothstep(0.86, 0.7, up_.y + (gB.r - 0.5) * 0.16 + (gD.b - 0.5) * 0.1);
        // earth: clods, small stones, damp and dry patches
        float grit_ = smoothstep(0.56, 0.7, gE.r) * near, damp = smoothstep(0.42, 0.62, gB.b * 0.6 + gA.g * 0.4);
        vec3 soil = diffuseColor.rgb * (0.74 + 0.52 * mix(gD.g, gA.r, 0.35 + 0.65 * mid)) * mix(1.0, 0.66 + 0.68 * gB.g, mid) * mix(1.0, 0.45 + 1.1 * gC.b, near) * mix(1.0, 0.5 + 1.0 * gE.b, tight);
        soil *= mix(vec3(0.86, 0.88, 0.9), vec3(1.08, 1.03, 0.94), damp); soil = mix(soil, vec3(0.34, 0.32, 0.29) * (0.6 + 0.9 * gE.g), grit_ * 0.55);
        // rock: layers that follow the height, cracks, lichen
        vec2 rx = vec2(vAt.z, vAt.y), rz = vec2(vAt.x, vAt.y); float side_ = smoothstep(0.35, 0.65, abs(up_.x) / (abs(up_.x) + abs(up_.z) + 1e-4));
        vec2 wide_ = texture2D(uNoise, vAt.xz * 0.0031 + vAt.y * 0.002).rg; rx += (wide_ - 0.5) * 16.0; rz += (wide_.yx - 0.5) * 16.0;
        vec4 r1 = mix(texture2D(uNoise, rz * vec2(0.0075, 0.019)), texture2D(uNoise, rx * vec2(0.0075, 0.019)), side_); rx += (r1.rg - 0.5) * 3.0; rz += (r1.gr - 0.5) * 3.0;
        vec4 r2 = mix(texture2D(uNoise, rz * vec2(0.09, 0.2)), texture2D(uNoise, rx * vec2(0.09, 0.2)), side_), r3 = mix(texture2D(uNoise, rz * 1.7), texture2D(uNoise, rx * 1.7), side_);
        float bed = 0.5 + 0.5 * sin(vAt.y * 0.55 + r1.r * 13.0), crack = smoothstep(0.045, 0.0, abs(r2.r - 0.5)) * mid;
        vec3 stone = mix(vec3(0.23, 0.22, 0.21), vec3(0.42, 0.39, 0.35), bed * 0.45 * (0.3 + 0.7 * mid) + r1.g * 0.75) * (0.55 + 0.9 * r1.b) * mix(1.0, 0.55 + 0.9 * r2.b, 0.35 + 0.65 * mid) * mix(1.0, 0.55 + 0.9 * r3.g, near) * (1.0 - 0.55 * crack); stone = mix(stone, vec3(0.27, 0.29, 0.18), smoothstep(0.58, 0.72, r2.g) * 0.5);
        float snow_ = smoothstep(0.62, 0.8, min(diffuseColor.r, diffuseColor.b));
        diffuseColor.rgb = mix(mix(soil, diffuseColor.rgb, snow_ * 0.8), stone, gRock * (1.0 - snow_ * 0.55));
        vec2 flat_ = (gB.rg - 0.5) * 0.7 * mid + (gD.ba - 0.5) * 0.8 * (1.0 - mid) + (gC.ba - 0.5) * 1.3 * near + (gE.ba - 0.5) * 1.5 * tight;
        vec3 face_ = vec3((r1.b - 0.5) * 2.4 + (r2.r - 0.5) * 1.5 * mid + (r3.r - 0.5) * 1.2 * near, (r1.a - 0.5) * 2.0 + (r2.a - 0.5) * 1.6 * mid + (r3.b - 0.5) * 1.2 * near - crack * 0.5, 0.0);
        gTilt = mix(vec3(flat_.x, 0.0, flat_.y) * (1.0 - snow_ * 0.6), mix(vec3(face_.x, face_.y, 0.0), vec3(0.0, face_.y, face_.x), side_), gRock);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(gTilt, 0.0)).xyz);');
  };
  const tiles = 8, tone = new THREE.Color(), W = N + 1, plots = [];
  function survey({ i0, i1, j0, j1, w, P, Nn, C }) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = (j - j0) * w + i - i0, h = hs[j * W + i], a = Math.max(0, i - 1), b = Math.min(N, i + 1), c = Math.max(0, j - 1), d = Math.min(N, j + 1), sx = (hs[j * W + b] - hs[j * W + a]) / (line[b] - line[a]), sz = (hs[d * W + i] - hs[c * W + i]) / (line[d] - line[c]), l = Math.hypot(sx, 1, sz);
      P[k * 3] = line[i]; P[k * 3 + 1] = h; P[k * 3 + 2] = line[j]; Nn[k * 3] = -sx / l; Nn[k * 3 + 1] = 1 / l; Nn[k * 3 + 2] = -sz / l;
      place.color(h, Math.hypot(sx, sz), line[i], line[j], tone); tone.toArray(C, k * 3);
    }
  }
  for (let tj = 0; tj < tiles; tj++) for (let ti = 0; ti < tiles; ti++) {
    const i0 = Math.floor((ti / tiles) * N), i1 = Math.floor(((ti + 1) / tiles) * N), j0 = Math.floor((tj / tiles) * N), j1 = Math.floor(((tj + 1) / tiles) * N), w = i1 - i0 + 1, n = w * (j1 - j0 + 1), P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), C = new Float32Array(n * 3), I = [], plot = { i0, i1, j0, j1, w, P, Nn, C };
    survey(plot);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (!(hidden(line[i], line[j]) && hidden(line[i + 1], line[j + 1]))) { const k = (j - j0) * w + i - i0; I.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
    if (!I.length) continue;
    const g = plot.g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(I);
    plots.push(plot);
    add(new THREE.Mesh(g, earth));
    if (ti === 0) await pause();
  }
  // The ground changed inside this square: hills painted or a road moved (own-world.js).
  function reshape(x0 = -R, z0 = -R, x1 = R, z1 = R) {
    const a = cell(clamp(x0, -R, R)), b = Math.min(N, cell(clamp(x1, -R, R)) + 1), c = cell(clamp(z0, -R, R)), d = Math.min(N, cell(clamp(z1, -R, R)) + 1);
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) hs[j * W + i] = place.height(line[i], line[j]);
    for (const p of plots) {
      if (p.i1 < a - 1 || p.i0 > b + 1 || p.j1 < c - 1 || p.j0 > d + 1) continue;
      survey(p); for (const k of ['position', 'normal', 'color']) p.g.attributes[k].needsUpdate = true; p.g.computeBoundingSphere();
    }
    for (const again of redo) again(x0, z0, x1, z1);
  }

  /* ---- water: rolling waves, fine ripples, shallows you can see through and foam at the edge */
  {
    const M = L.sea, P = [], D = [], I = [], at = new Map(), wl = (t) => 2600 * (0.2 * t + 0.8 * t * t * t), cz = place.city ? 190 : place.town ? 0 : 200, cx = place.city || place.town ? 0 : 90, need = (x, z) => (place.city ? z > 95 : place.town ? Math.hypot(x, z) < 620 : Math.hypot(x - 90, z - 215) < 330) && place.height(x, z) < sea + 2.5;
    const vert = (i, j) => { const key = j * (M + 1) + i; let k = at.get(key); if (k === undefined) { const x = cx + wl((i / M) * 2 - 1), z = cz + wl((j / M) * 2 - 1); k = P.length / 3; P.push(x, sea, z); D.push(sea - (Math.abs(x) < R && z < R ? place.height(x, z) : -16)); at.set(key, k); } return k; };
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const x = cx + wl(((i + 0.5) / M) * 2 - 1), z = cz + wl(((j + 0.5) / M) * 2 - 1); if (!need(x, z)) continue; const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1); I.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(), calm = place.city ? 1 : 0.18;
    if (!P.length) { P.push(0, -99, 0, 0, -99, 0, 0, -99, 0); D.push(0, 0, 0); I.push(0, 1, 2); }                                  // a dry world
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(D, 1)); g.setIndex(I);
    const water = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0, transparent: true, envMapIntensity: 1.35 });
    water.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute float aDepth; uniform float uTime; varying vec3 vAt; varying float vDepth; varying vec2 vSlope; varying float vLift;
        void wave(vec2 d, float len, float amp, float speed, vec2 p, inout float h, inout vec2 s) { float k = 6.2832 / len, f = dot(d, p) * k + uTime * speed * k; float e = exp(sin(f) - 1.0); h += amp * (e * 2.0 - 0.9); s += d * amp * 2.0 * k * e * cos(f); }`)
        .replace('#include <begin_vertex>', `vec3 transformed = position; vDepth = aDepth; vAt = position; float h = 0.0; vec2 sl = vec2(0.0);
        wave(vec2(0.1, -0.995), 31.0, 0.26, 3.4, position.xz, h, sl); wave(vec2(-0.32, -0.947), 17.0, 0.13, 2.6, position.xz, h, sl); wave(vec2(0.55, -0.835), 9.0, 0.06, 2.0, position.xz, h, sl); wave(vec2(-0.8, -0.6), 5.0, 0.03, 1.5, position.xz, h, sl);
        float ease = ${calm.toFixed(2)} * smoothstep(-0.2, 3.5, aDepth); transformed.y += h * ease; vSlope = sl * ease; vLift = h * ease;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying float vDepth; varying vec2 vSlope; varying float vLift; uniform sampler2D uNoise; uniform float uTime, uNight;')
        .replace('#include <color_fragment>', `
        vec4 rA = texture2D(uNoise, vAt.xz * 0.045 + uTime * vec2(0.006, -0.011)), rB = texture2D(uNoise, vAt.xz * 0.17 + uTime * vec2(-0.017, -0.02)), rC = texture2D(uNoise, vAt.xz * 0.6 + uTime * vec2(0.03, -0.04));
        float deep = max(vDepth + vLift, 0.0);
        vec3 body = mix(vec3(0.10, 0.42, 0.42), vec3(0.008, 0.085, 0.14), smoothstep(0.3, 7.0, deep)) * mix(1.0, 0.18, uNight * uNight);
        float swash = 0.55 + 0.4 * sin(uTime * 0.7 + vAt.x * 0.05 + rA.r * 5.0);
        float foam = smoothstep(0.42, 0.62, rB.g * 0.6 + rC.r * 0.5 + (swash - deep) * 0.55) * smoothstep(${place.city ? '1.5' : '0.22'}, 0.0, deep) + smoothstep(0.24, 0.42, vLift) * smoothstep(0.5, 0.72, rB.r) * 0.6;
        foam *= ${(0.16 + 0.84 * calm).toFixed(2)};
        diffuseColor.rgb = mix(body, vec3(0.93) * mix(1.0, 0.35, uNight), clamp(foam, 0.0, 1.0));
        diffuseColor.a = max(smoothstep(0.0, 2.6, deep) * 0.95, clamp(foam, 0.0, 1.0) * smoothstep(0.0, 0.05, deep));`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, clamp(foam, 0.0, 1.0));')
        .replace('#include <normal_fragment_maps>', `float far = 1.0 / (1.0 + length(vViewPosition) * 0.012);
        vec2 rip = vSlope * 0.8 + ((rA.rg - 0.5) * 0.5 + (rB.ba - 0.5) * 0.65 * far + (rC.rg - 0.5) * 0.5 * far) * ${(0.55 + 0.45 * calm).toFixed(2)};
        normal = normalize((viewMatrix * vec4(normalize(vec3(-rip.x, 1.0, -rip.y)), 0.0)).xyz);`);
    };
    const m = add(new THREE.Mesh(g, water), { veil: true });
    m.renderOrder = 2;
  }

  /* ---- the sky, and the light it gives */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...shared, uCover: { value: mood.cover ?? 0 }, uDeep: { value: L.id === 'balanced' ? 0 : 1 }, uSun: { value: sunDir }, uSunColor: { value: new THREE.Color(mood.sunColor) }, uZenith: { value: new THREE.Color(mood.zenith) }, uHorizon: { value: new THREE.Color(mood.horizon) }, uCloud: { value: new THREE.Color(mood.cloud) }, uShade: { value: new THREE.Color(mood.shade) }, uFog: { value: new THREE.Color(mood.fog) }, uDisc: { value: 1 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir; uniform sampler2D uNoise; uniform float uTime, uNight, uDisc, uCover, uDeep; uniform vec3 uSun, uSunColor, uZenith, uHorizon, uCloud, uShade, uFog;
      // how thick the cloud is at a point of the layer; y runs from its flat base to its tops
      float puff(vec3 p, vec2 drift) {
        float n = texture2D(uNoise, p.xz * 0.055 + drift).r * 0.6 + texture2D(uNoise, p.xz * 0.16 + vec2(p.y * 0.05, p.y * 0.03) + drift * 1.6).g * 0.3 + texture2D(uNoise, p.xz * 0.55 + vec2(p.y * 0.13, -p.y * 0.09) + drift * 2.4).b * 0.13;
        return smoothstep(0.5 - uCover, 0.7 - uCover * 0.8, n - 0.17 * p.y * p.y - 0.1 * smoothstep(0.16, 0.0, p.y));
      }
      void main() {
        vec3 d = normalize(vDir); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
        col += uSunColor * (pow(s, 6.0) * 0.16 + pow(s, 90.0) * 0.35) * (1.0 - uNight * 0.75);
        if (uNight > 0.9) { vec2 q = d.xz / (h + 0.25) * 90.0; vec2 c = floor(q); float r = fract(sin(dot(c, vec2(12.99, 78.23))) * 43758.5); col += step(0.985, r) * smoothstep(0.45, 0.0, length(fract(q) - 0.5)) * (0.5 + 0.5 * sin(uTime * 2.0 + r * 900.0)) * smoothstep(0.02, 0.3, h); }
        col += uSunColor * smoothstep(0.99955, 0.9998, s) * mix(26.0, 2.0, step(0.9, uNight)) * uDisc;
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.14); vec2 drift = uTime * vec2(0.0011, 0.0004);
          float big = texture2D(uNoise, p * 0.055 + drift).r, mid = texture2D(uNoise, p * 0.16 + drift * 1.6).g, fine = texture2D(uNoise, p * 0.55 + drift * 2.4).b;
          float n = big * 0.6 + mid * 0.3 + fine * 0.13, cover = smoothstep(0.5 - uCover, 0.66 - uCover * 0.8, n) * smoothstep(0.015, 0.16, d.y);
          if (uDeep > 0.5) {
            // walk through the layer: light that gets in is scattered, light from the sun has to come through the cloud above
            vec3 step_ = vec3(d.xz / (d.y + 0.14) * 0.055, 0.1), at_ = vec3(p, 0.0); at_ = at_.xzy; float clear_ = 1.0; vec3 glow_ = vec3(0.0);
            float shake = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); at_ += vec3(step_.x, step_.z, step_.y) * shake;
            for (int i = 0; i < 10; i++) {
              float c = puff(at_, drift);
              if (c > 0.01) {
                float above = puff(at_ + vec3(uSun.x * 0.45, 0.22, uSun.z * 0.45), drift), through = exp(-above * 1.7) * (0.55 + 0.45 * at_.y), take = 1.0 - exp(-c * 0.62);
                glow_ += clear_ * take * (mix(uShade, uCloud, through) + uSunColor * pow(s, 14.0) * 0.6 * through); clear_ *= 1.0 - take;
              }
              at_ += vec3(step_.x, step_.z, step_.y); if (clear_ < 0.04) break;
            }
            float show = smoothstep(0.015, 0.16, d.y); col = mix(col, col * clear_ + glow_, show);
          } else {
          float lit = clamp(0.5 + (n - texture2D(uNoise, (p + uSun.xz * 0.35) * 0.055 + drift).r * 0.6 - 0.2) * 3.2, 0.0, 1.0);
          col = mix(col, mix(uShade, uCloud, lit) + uSunColor * pow(s, 14.0) * 0.5 * (1.0 - cover * 0.6), cover * 0.88);
          }
        }
        col = mix(col, uFog, smoothstep(0.07, -0.01, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const dome = add(new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat), { receive: false, veil: true });
  dome.frustumCulled = false; dome.renderOrder = -10;
  function skyLight() {
    const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene(), copy = new THREE.Mesh(dome.geometry, skyMat), was = renderer.getRenderTarget();
    skyScene.add(copy); skyMat.uniforms.uDisc.value = 0.05;
    const made = pmrem.fromScene(skyScene, 0, 1, 5000);
    skyMat.uniforms.uDisc.value = 1; pmrem.dispose(); skyScene.remove(copy); renderer.setRenderTarget(was);
    return made;
  }
  const envTarget = skyLight();

  /* ---- plants: a fine version close by, a light one further away */
  const windy = (m, k) => { m.onBeforeCompile = (s) => { s.uniforms.uTime = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat sway = ${k} * position.y * position.y; vec3 root = instanceMatrix[3].xyz; transformed.x += sway * (sin(uTime * 1.3 + root.x * 0.13 + position.z) + 0.4 * sin(uTime * 3.1 + position.x * 2.0 + root.z)); transformed.z += sway * 0.7 * sin(uTime * 1.1 + root.z * 0.17 + position.x);\n#endif`); }; m.customProgramCacheKey = () => `wind${k}`; return m; };
  const leafy = windy(new THREE.MeshStandardMaterial({ vertexColors: true, map: twigPicture(), alphaTest: 0.32, roughness: 0.66, side: THREE.DoubleSide }), 0.0016), lawn = windy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 0.35), rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  // spots: [x, y, z, size, turn]; they are drawn in patches so near and far can be swapped patch by patch
  // best() makes the finest version; the few nearest are drawn with it in place of their ordinary one
  const closest = [], NONE = new THREE.Matrix4().makeScale(0, 0, 0), best_ = new Map();
  function scatter(spots, fine, plain, material, { patch = 80, cast = true, reach = L.near, only = 0, best = null } = {}) {
    if (!spots.length) return;
    let group_ = null;
    if (best) { const g = best_.get(best) ?? best(); best_.set(best, g); const m = new THREE.InstancedMesh(g, material, L.close); m.count = 0; m.frustumCulled = false; m.userData.whole = -1; add(m, { cast }); m.visible = false; closest.push(group_ = { mesh: m, lists: [], held: [] }); }
    const patches = new Map();
    for (const s of spots) { const key = `${Math.floor(s[0] / patch)},${Math.floor(s[2] / patch)}`; if (!patches.has(key)) patches.set(key, []); patches.get(key).push(s); }
    for (const list of patches.values()) {
      const make = (g) => { const m = new THREE.InstancedMesh(g, material, list.length); list.forEach(([x, y, z, k, a], i) => { m.setMatrixAt(i, m4.compose(pv.set(x, y, z), qq.setFromAxisAngle(UP, a), sv.setScalar(k))); m.setColorAt(i, tone.setHSL(0.1, 0.2, 0.86 + 0.14 * hash(i, 5)).multiplyScalar(1.05)); }); m.computeBoundingSphere(); return add(m, { cast }); };
      const near = make(fine), far = plain ? make(plain) : null;
      if (far) far.userData.whole = -1;
      if (group_) { near.userData.whole = faces(group_.mesh.geometry); group_.lists.push({ near, list }); }
      lods.push({ x: near.boundingSphere.center.x, z: near.boundingSphere.center.z, r: near.boundingSphere.radius, near, far, reach, only });
    }
  }
  const mm = new THREE.Matrix4(), cc = new THREE.Color();
  const detail = () => app.graphics?.detail ?? 1;            // on slower computers the fine versions stay closer to you (studio.js)
  function choose() {
    const e = app.camera.position, reach = L.reach * detail();
    for (const g of closest) {
      const found = [];
      for (const { near, list } of g.lists) {
        if (!near.visible || Math.hypot(near.boundingSphere.center.x - e.x, near.boundingSphere.center.z - e.z) - near.boundingSphere.radius > reach) continue;
        list.forEach((s, i) => { const d = Math.hypot(s[0] - e.x, s[2] - e.z, (s[1] - e.y) * 0.5) - (g.held.some((h) => h.near === near && h.i === i) ? 1.5 : 0); if (d < reach) found.push({ d, near, i, s }); });
      }
      found.sort((a, b) => a.d - b.d); found.length = Math.min(found.length, L.close);
      if (found.length === g.held.length && found.every((x) => g.held.some((h) => h.near === x.near && h.i === x.i))) continue;
      const place_ = ([x, y, z, k, a]) => mm.compose(pv.set(x, y, z), qq.setFromAxisAngle(UP, a), sv.setScalar(k));
      for (const h of g.held) { h.near.setMatrixAt(h.i, place_(h.s)); h.near.instanceMatrix.needsUpdate = true; }
      found.forEach((x, k) => { g.mesh.setMatrixAt(k, place_(x.s)); x.near.getColorAt(x.i, cc); g.mesh.setColorAt(k, cc); x.near.setMatrixAt(x.i, NONE); x.near.instanceMatrix.needsUpdate = true; });
      g.held = found; g.mesh.count = found.length; g.mesh.visible = found.length > 0; g.mesh.instanceMatrix.needsUpdate = true; if (g.mesh.instanceColor) g.mesh.instanceColor.needsUpdate = true;
    }
  }
  const FINEST = { pine: () => pine(3), tree: () => broadleaf(9), palm: () => palm(3.2), rock: () => boulder(12) };
  let solids = []; const hashed = new Map(), CELL = 16;            // what stops you: { x0, x1, z0, z1, top } or { x, z, r, top }
  function solid(s) { const x0 = s.x0 ?? s.x - s.r, x1 = s.x1 ?? s.x + s.r, z0 = s.z0 ?? s.z - s.r, z1 = s.z1 ?? s.z + s.r; solids.push(s); for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = i * 4096 + j; if (!hashed.has(k)) hashed.set(k, []); hashed.get(k).push(s); } }

  // everything one part of a map put up is taken away again, before that part is built anew
  function unsolid(owner) { solids = solids.filter((x) => x.owner !== owner); for (const [k, list] of hashed) { const left = list.filter((x) => x.owner !== owner); if (left.length) hashed.set(k, left); else hashed.delete(k); } }

  const c0 = app.camera, kit = { app, group, add, spec, place, mood, level: L, shared, time, updates, lods, redo, reshape, scatter, unsolid, solid, leafy, lawn, rock, terrainAt, FINEST, palm, broadleaf, pine, tuft, boulder, Soup, sea, pause, focus: new THREE.Vector3(), mirrors: [] };
  let town = null;
  if (place.city) town = await (await import('./open-world-city.js')).buildCity(kit);
  if (place.town) town = await place.town(kit);                // the road, city and plants of your own world (spline-city.js)

  // wild growth on the hills
  if (!place.town) {
    const r = rng(99), wild = [], stones = [], many = L.forest * (place.city ? 1 : 2.2), tries = many * 5, wide = place.city ? 900 : 620, [bx0, bx1, bz0, bz1] = [-wide, wide, place.city ? -1000 : -wide, place.city ? 160 : wide];
    for (let i = 0; i < tries && wild.length < many; i++) {
      const x = lerp(bx0, bx1, r()), z = lerp(bz0, bz1, r()), clump = fbm(x / 70 + 40, z / 70, 3);
      if (place.city ? Math.max(Math.abs(x) - 358, -z - 304) < 0 : Math.hypot(x, z) < 30) continue;
      if (r() > smooth(0.38, 0.62, clump) * (place.city ? 0.8 : 1)) continue;
      const h = terrainAt(x, z), slope = Math.hypot(terrainAt(x + 2, z) - h, terrainAt(x, z + 2) - h) / 2;
      if (h < sea + 1 || slope > 0.85 || h > place.snow + 20 || (place.city && h < 1)) continue;
      const k = 0.65 + r() * 0.75;
      wild.push([x, h - 0.15, z, k, r() * TAU]);
      if (Math.abs(x) < 640 && Math.abs(z) < 640) solid({ x, z, r: 0.28 * k, top: h + 8 });
    }
    scatter(wild, pine(L.leaf), pine(1, true), leafy, { patch: 78, best: FINEST.pine });
    // broad-leaved trees and bushes along the edges of the wood and near the water
    const oaks = [], bushes = [];
    for (let i = 0; i < many * 1.3; i++) {
      const x = lerp(bx0, bx1, r()), z = lerp(bz0, bz1, r()), edge = fbm(x / 70 + 40, z / 70, 3), h = terrainAt(x, z);
      if (place.city ? Math.max(Math.abs(x) - 358, -z - 304) < 0 : Math.hypot(x, z) < 26) continue;
      if (h < sea + 0.7 || h > 48 || edge > 0.56 || edge < 0.36 || Math.abs(terrainAt(x + 2, z) - h) > 1.2 || (place.city && (h < 1 || z > 90))) continue;
      if (i % 4 === 0) { const k = 0.7 + r() * 0.7; oaks.push([x, h - 0.1, z, k, r() * TAU]); if (Math.abs(x) < 640 && Math.abs(z) < 640) solid({ x, z, r: 0.24 * k, top: h + 7 }); }
      else bushes.push([x, h - 0.05, z, 0.5 + r() * 0.8, r() * TAU]);
    }
    scatter(oaks, broadleaf(L.leaf, false, 9), broadleaf(1, true, 9), leafy, { patch: 110, best: FINEST.tree });
    scatter(bushes, shrub(L.leaf), shrub(0.12), leafy, { patch: 110, best: () => shrub(5) });
    for (let i = 0; i < L.forest * 0.12; i++) { const x = lerp(-560, 560, r()), z = lerp(-600, place.city ? 160 : 600, r()); if (place.city ? Math.max(Math.abs(x) - 358, -z - 304) < 0 : Math.hypot(x, z) < 34) continue; const h = terrainAt(x, z), k = 0.3 + r() ** 3 * 2.4; stones.push([x, h - k * 0.2, z, k, r() * TAU]); if (k > 0.5) solid({ x, z, r: k * 0.8, top: h + k * 0.5 }); }
    if (stones.length) scatter(stones, boulder(L.leaf), boulder(0), rock, { patch: 160, best: FINEST.rock });
  }
  updates.push(sward());

  // Grass, flowers, clover and pebbles in small tiles round the viewer. Each spot always grows the same plants, wherever you walk.
  function sward() {
    const SIZE = 8, half = Math.ceil(L.sward / SIZE), across = half * 2 + 1, edge = { value: L.sward }, per = Math.round(SIZE * SIZE * L.thick), eye = c0.position;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => { s.uniforms.uTime = time; s.uniforms.uEdge = edge; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uEdge;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 root = instanceMatrix[3].xyz; float shrink = smoothstep(uEdge, uEdge * 0.62, distance(root.xz, cameraPosition.xz)); transformed *= shrink;
      float gust = sin(uTime * 0.9 + root.x * 0.21 + root.z * 0.13) * 0.5 + 0.5, lean = position.y * position.y * (0.35 + 0.9 * gust); transformed.x += lean * (0.7 + 0.5 * sin(uTime * 3.1 + root.x * 3.0)); transformed.z += lean * 0.4 * sin(uTime * 2.3 + root.z * 2.7);`); };
    const KINDS = [['grass', 26, 5], ['tall', 16, 4], ['flower', 14, 2], ['clover', 40, 1], ['stones', 9, 1]], fineOnes = KINDS.map(([k, n, j], i) => blades(k, n, Math.max(2, j - (L.id === 'balanced' ? 2 : 1)), 40 + i)), lightOnes = KINDS.map(([k, n], i) => blades(k, Math.ceil(n * (k === 'stones' ? 0.5 : 0.36)), 2, 70 + i)), share = [1, 0.3, 0.16, 0.14, 0.34];
    const tilesOf = new Map(), pool = [];
    const fresh = () => { const sets = KINDS.map((_, i) => { const m = new THREE.InstancedMesh(fineOnes[i], mat, Math.max(1, Math.ceil(per * share[i]))); m.count = 0; m.userData.whole = -1; m.boundingSphere = new THREE.Sphere(); return add(m, { cast: false }); }); return { sets, key: '' }; };
    const fill = (t, ti, tj) => {
      const r = rng(Math.imul(ti, 73856093) ^ Math.imul(tj, 19349663)), n = KINDS.map(() => 0); let lo = 1e9, hi = -1e9;
      for (let i = 0; i < per; i++) {
        const x = (ti + r()) * SIZE, z = (tj + r()) * SIZE, h = terrainAt(x, z), u = r(), size = r(), turn = r() * TAU; if (h < sea + 0.05) continue;
        const slope = Math.hypot(terrainAt(x + 0.7, z) - h, terrainAt(x, z + 0.7) - h) / 0.7, g = place.grass(x, z, h, slope), patch_ = fbm(x / 6 + 9, z / 6, 2), bare = place.stony(h);
        const kind = u > g * smooth(0.2, 0.42, patch_) ? (u < 0.12 + bare * 0.7 && Math.max(Math.abs(x), Math.abs(z)) > 13.5 && (g > 0.02 || bare > 0.05) ? 4 : -1) : patch_ > 0.6 && size > 0.4 ? 1 : size < 0.1 ? 2 : size < 0.2 ? 3 : 0;
        if (kind < 0 || n[kind] >= t.sets[kind].instanceMatrix.count) continue;
        t.sets[kind].setMatrixAt(n[kind], m4.compose(pv.set(x, h - 0.012, z), qq.setFromAxisAngle(UP, turn), sv.setScalar(0.75 + size * 0.75)));
        const dry = smooth(0.4, 0.7, fbm(x / 21, z / 21, 3)); t.sets[kind].setColorAt(n[kind]++, kind === 4 ? tone.setScalar(1) : tone.setRGB(1 + dry * 0.35, 1 + dry * 0.05, 1 - dry * 0.25).multiplyScalar(0.8 + 0.4 * r())); lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      t.sets.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.boundingSphere.center.set((ti + 0.5) * SIZE, (lo + hi) / 2, (tj + 0.5) * SIZE); m.boundingSphere.radius = Math.max(1, SIZE * 0.75 + (hi - lo) / 2); });
    };
    let first = true;
    redo.push((x0, z0, x1, z1) => { for (const [key, t] of tilesOf) if (t.i * SIZE < x1 && (t.i + 1) * SIZE > x0 && t.j * SIZE < z1 && (t.j + 1) * SIZE > z0) { tilesOf.delete(key); t.sets.forEach((m) => { m.visible = false; }); pool.push(t); } first = true; });
    return () => {
      const ci = Math.floor(eye.x / SIZE), cj = Math.floor(eye.z / SIZE), high = eye.y - terrainAt(eye.x, eye.z) > L.sward;
      for (const [key, t] of tilesOf) if (high || Math.abs(t.i - ci) > half || Math.abs(t.j - cj) > half) { tilesOf.delete(key); t.sets.forEach((m) => { m.visible = false; }); pool.push(t); }
      if (high) return;
      let made = 0;
      for (let ring = 0; ring <= half && made < (first ? 1e9 : 2); ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring || (made >= 2 && !first)) continue;
        const ti = ci + i, tj = cj + j, key = `${ti},${tj}`; if (tilesOf.has(key)) continue;
        if (Math.hypot((ti + 0.5) * SIZE - eye.x, (tj + 0.5) * SIZE - eye.z) > L.sward + SIZE * 0.7) continue;
        const t = pool.pop() ?? fresh(); t.i = ti; t.j = tj; fill(t, ti, tj); tilesOf.set(key, t); made++;
      }
      first = false;
      for (const t of tilesOf.values()) { const d = Math.hypot((t.i + 0.5) * SIZE - eye.x, (t.j + 0.5) * SIZE - eye.z), g = d < Math.max(9, L.sward * 0.34) ? fineOnes : lightOnes; t.sets.forEach((m, k) => { if (m.geometry !== g[k]) m.geometry = g[k]; }); }
    };
  }

  /* ---- what the rest of the app can ask */
  const [ex0, ex1, ez0, ez1] = place.bounds;
  const groundAt = (x, z, y = Infinity) => town?.groundAt(x, z, y) ?? terrainAt(x, z);
  function collide(at, feet, r, tall) {
    let hit = null;
    for (const s of hashed.get(Math.floor(at.x / CELL) * 4096 + Math.floor(at.z / CELL)) ?? []) {
      if (feet > s.top - 0.25 || feet + tall < (s.base ?? -9)) continue;
      if (s.hx) {                                              // a box standing at an angle: c and s are its turn
        const ox = at.x - s.x, oz = at.z - s.z, lx = ox * s.c - oz * s.s, lz = ox * s.s + oz * s.c, cx = clamp(lx, -s.hx, s.hx), cz = clamp(lz, -s.hz, s.hz), dx = lx - cx, dz = lz - cz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        let nx, nz;
        if (d > 1e-4) { nx = cx + (dx / d) * r; nz = cz + (dz / d) * r; } else { const px = s.hx - Math.abs(lx), pz = s.hz - Math.abs(lz); nx = lx; nz = lz; if (px < pz) nx = Math.sign(lx || 1) * (s.hx + r); else nz = Math.sign(lz || 1) * (s.hz + r); }
        at.x = s.x + nx * s.c + nz * s.s; at.z = s.z - nx * s.s + nz * s.c; hit = s; continue;
      }
      if (s.r) { const dx = at.x - s.x, dz = at.z - s.z, d = Math.hypot(dx, dz), m = s.r + r; if (d < m) { const q = d > 1e-4 ? m / d : 0; at.x = s.x + (q ? dx * q : m); at.z = s.z + dz * q; hit = s; } continue; }
      const cx = clamp(at.x, s.x0, s.x1), cz = clamp(at.z, s.z0, s.z1), dx = at.x - cx, dz = at.z - cz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      hit = s;
      if (d > 1e-4) { at.x = cx + (dx / d) * r; at.z = cz + (dz / d) * r; continue; }
      const out = [[at.x - s.x0, -1, 0], [s.x1 - at.x, 1, 0], [at.z - s.z0, 0, -1], [s.z1 - at.z, 0, 1]].sort((a, b) => a[0] - b[0])[0];      // inside: leave by the nearest side
      at.x += out[1] * (out[0] + r); at.z += out[2] * (out[0] + r);
    }
    return hit;
  }
  kit.collide = collide;
  // keep to the map and out of deep water
  function keep(at, from, wade = 1.05) { at.x = clamp(at.x, ex0, ex1); at.z = clamp(at.z, ez0, ez1); if (from && groundAt(at.x, at.z) < sea - wade && groundAt(at.x, at.z) < groundAt(from.x, from.z)) { at.x = from.x; at.z = from.z; } }

  // triangles in front of the camera at this moment
  const cone = new THREE.Frustum(), ball = new THREE.Sphere();
  function inView() {
    let n = 0;
    cone.setFromProjectionMatrix(m4.multiplyMatrices(app.camera.projectionMatrix, app.camera.matrixWorldInverse));
    group.traverseVisible((o) => { if (!o.isMesh || o === dome) return; if (o.frustumCulled) { const s = o.boundingSphere ?? (o.geometry.boundingSphere || o.geometry.computeBoundingSphere(), o.geometry.boundingSphere); if (!cone.intersectsSphere(ball.copy(s).applyMatrix4(o.matrixWorld))) return; } n += faces(o.geometry) * (o.isInstancedMesh ? o.count : 1); });
    return n;
  }
  // everything on the map in its finest version (the grass that grows round you is left out)
  let whole = town?.crowd?.whole ?? 0;
  group.traverse((o) => { if (!o.isMesh || o === dome || o.userData.whole === -1 || o.userData.whole === 0) return; whole += (o.userData.whole ?? faces(o.geometry)) * (o.isInstancedMesh ? o.instanceMatrix.count : 1); });
  const c = app.camera;
  let tick = 0;
  const api = {
    id: spec.id, name: spec.name, level: quality, inView, get whole() { return whole + (town?.bonus ?? 0); }, groundAt, collide, keep, focus: kit.focus, sea,
    relight, reshape, terrainAt, kit, get mood() { return mood; }, talk: (...a) => town?.talk(...a) ?? false, partner: (...a) => town?.partner(...a) ?? null, cars: town?.cars ?? null, town,
  };
  const config = {
    sun: { dir: sunDir, color: mood.sunColor, intensity: mood.power }, fill: { sky: mood.fill[0], ground: mood.fill[1], intensity: mood.fill[2] }, rim: null, env: mood.env, exposure: mood.exposure,
    fog: { color: mood.fog, density: (place.city ? 0.0021 : 0.0017) * (mood.haze ?? 1) },
  };
  // paint and glass show the street round them: one picture of it in every direction, taken when the map opens
  let street = null;
  function mirror() {
    if (!group.parent) { tick = 3; return; }
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), eye = new THREE.CubeCamera(0.4, 3500, cube), gen = new THREE.PMREMGenerator(renderer), off = [];
    eye.position.set(...(town?.mirrorAt ?? [0, 2, 0])); group.traverse((o) => { if (o.isInstancedMesh && !o.frustumCulled && o.visible) { o.visible = false; off.push(o); } });
    const shade = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; eye.update(renderer, app.scene); renderer.shadowMap.autoUpdate = shade; for (const o of off) o.visible = true;
    street?.dispose(); street = gen.fromCubemap(cube.texture); gen.dispose(); cube.dispose();
    for (const m of kit.mirrors) { m.userData.plain ??= m.envMapIntensity; m.envMap = street.texture; m.envMapIntensity = m.userData.plain * (mood.env ?? 1); m.needsUpdate = true; }
  }
  const rain = rainfall(app, group, add, shared, terrainAt);
  let flash = 0, bolt = 4;
  // Another time of day or weather without building anything again. False when this map can only do that by being made anew.
  function relight(name) {
    const next = MOODS[name]; if (!next || (town && !town.relight)) return false;
    for (const k of Object.keys(mood)) delete mood[k]; Object.assign(mood, next);
    sunDir.set(...mood.sun).normalize(); shared.uNight.value = mood.night; shared.uWet.value = mood.wet ?? 0;
    const u = skyMat.uniforms; u.uSunColor.value.set(mood.sunColor); u.uZenith.value.set(mood.zenith); u.uHorizon.value.set(mood.horizon); u.uCloud.value.set(mood.cloud); u.uShade.value.set(mood.shade); u.uFog.value.set(mood.fog); u.uCover.value = mood.cover ?? 0;
    Object.assign(config.sun, { color: mood.sunColor, intensity: mood.power }); Object.assign(config.fill, { sky: mood.fill[0], ground: mood.fill[1], intensity: mood.fill[2] }); Object.assign(config.fog, { color: mood.fog, density: (place.city ? 0.0021 : 0.0017) * (mood.haze ?? 1) }); config.env = mood.env; config.exposure = mood.exposure;
    const old = out.env; out.env = skyLight(); old.dispose();
    town?.relight?.(mood); if (kit.mirrors.length) tick = 3;
    return true;
  }
  function weatherNow(dt) {
    rain.amount = mood.rain ?? 0; rain.update(dt);
    if (mood.storm) { if ((bolt -= dt) < 0) { bolt = 5 + Math.random() * 11; flash = 1; app.onThunder?.(); } } else flash = 0;
    flash = Math.max(0, flash - dt * 2.6); const k = flash > 0 ? flash * (0.55 + 0.45 * Math.sin(flash * 40)) : 0;
    config.sun.intensity = mood.power + k * 5; config.fill.intensity = mood.fill[2] + k * 1.4;
  }
  function update(dt) {
    weatherNow(dt);
    kit.focus.copy(app.walking || api.driving ? c.position : app.controls.target);
    dome.position.copy(c.position);
    const k = detail();
    if (tick++ % 12 === 0) for (const l of lods) { const d = Math.hypot(l.x - c.position.x, l.z - c.position.z) - l.r; if (l.only) { l.near.visible = d < l.only * k; continue; } l.near.visible = d < l.reach * k; if (l.far) l.far.visible = !l.near.visible && d < (l.limit ?? Infinity); }
    if (tick % 12 === 1) choose();
    for (const u of updates) u(dt);
    if (kit.mirrors.length && tick === 4) mirror();
  }
  const out = { id: spec.id, group, config, env: envTarget, rig: null, openMap: api, update, release() { town?.release?.(); street?.dispose(); for (const s of [shared.uNoise.value]) s.dispose(); } };
  update(0);
  return out;
}

/* ------------------------------------------------------------------- rain */

// Streaks that fall round the viewer, moved by the graphics card alone: one draw however hard it rains.
function rainfall(app, group, add, shared, groundAt) {
  const N = 5000, SPAN = 34, TALL = 22, p = new Float32Array(N * 6), k = new Float32Array(N * 2), r = rng(71), fall = { value: 0 }, dim = { value: 0 }, floor_ = { value: 0 };
  for (let i = 0; i < N; i++) { const x = r() * SPAN, y = r() * TALL, z = r() * SPAN; p.set([x, y, z, x, y, z], i * 6); k.set([0, 1], i * 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(k, 1));
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { uFall: fall, uDim: dim, uFloor: floor_, uNight: shared.uNight },
    vertexShader: `attribute float aEnd; uniform float uFall, uFloor; varying float vA;
      void main() {
        vec3 c = cameraPosition, q = position; q.y = mod(position.y - uFall * (0.85 + 0.3 * fract(position.x * 7.13)), ${TALL.toFixed(1)});
        q.x = mod(position.x - c.x, ${SPAN.toFixed(1)}) - ${(SPAN / 2).toFixed(1)} + c.x; q.z = mod(position.z - c.z, ${SPAN.toFixed(1)}) - ${(SPAN / 2).toFixed(1)} + c.z; q.y += c.y - ${(TALL * 0.4).toFixed(1)};
        q.y += aEnd * 0.55; q.x += aEnd * 0.05; float d = distance(q, c); vA = smoothstep(17.0, 6.0, d) * smoothstep(0.4, 1.6, d) * step(uFloor, q.y) * (0.35 + 0.65 * aEnd);
        gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
      }`,
    fragmentShader: `uniform float uDim, uNight; varying float vA; void main() { gl_FragColor = vec4(mix(vec3(0.78, 0.84, 0.9), vec3(0.5, 0.56, 0.75), uNight), vA * uDim * 0.42); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6; m.visible = false; add(m, { receive: false, veil: true });
  let under = 0;
  return { amount: 0, update(dt) {
    dim.value += (this.amount - dim.value) * Math.min(1, dt * 1.5); m.visible = dim.value > 0.02; if (!m.visible) return;
    fall.value = (fall.value + dt * 11) % (TALL * 1000); g.setDrawRange(0, Math.round(N * Math.min(1, 0.35 + dim.value * 0.65)) * 2);
    if (under++ % 10 === 0) floor_.value = groundAt(app.camera.position.x, app.camera.position.z);
  } };
}

/* --------------------------------------------- the bar, and driving */

export function initOpenWorld(app) {
  const { $, state, camera, controls, scene } = app, bar = document.createElement('div');
  bar.id = 'mapBar';
  bar.hidden = true;
  bar.innerHTML = `<b></b><button type="button" class="btn accent" data-go="walk" data-tip="Walk through the map as one of your people.">Walk Here</button><button type="button" class="btn" data-go="drive" data-tip="Take a car for a drive. W A S D to steer, Space to brake, Esc to get out.">Drive</button>
    <label>Detail <select aria-label="Map detail">${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('')}</select></label><small></small>`;
  $('#stage').append(bar);
  const dash = document.createElement('div');
  dash.id = 'driveHud';
  dash.hidden = true;
  dash.innerHTML = '<b>0</b><span>km/h</span><button type="button" class="btn">Get Out <kbd>Esc</kbd></button>';
  $('#stage').append(dash);
  let map = null, before = null, ride = null;
  const held = new Set(), KEY = { w: 'go', arrowup: 'go', s: 'back', arrowdown: 'back', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', ' ': 'brake' };

  // scapes.js calls this when a map comes on or goes away
  function show(next) {
    if (map === next) return;
    if (map) getOut();
    map = next;
    app.openMap = map;
    bar.hidden = !map;
    document.body.classList.toggle('on-map', !!map);
    if (map) {
      before ??= { far: camera.far, max: controls.maxDistance };
      bar.querySelector('b').textContent = map.name;
      bar.querySelector('[data-go="drive"]').hidden = !map.town;
      bar.querySelector('select').value = map.level;
    } else if (before) { camera.far = before.far; controls.maxDistance = before.max; camera.updateProjectionMatrix(); before = null; }
  }
  bar.querySelector('select').addEventListener('change', (e) => { e.target.blur(); if (state.busy) return; mapDetail.set(e.target.value); if (map) app.scapes.again(); });
  bar.addEventListener('click', async (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go === 'drive') getIn();
    if (go === 'walk') {
      const person = (o) => !!o?.userData.person && !o.userData.hole;
      let who = person(state.selected) ? state.selected : app.world.children.find(person);
      if (!who) { document.querySelector('[data-person="adult"], #peopleGrid .item')?.click(); await new Promise((r) => setTimeout(r, 400)); who = app.world.children.find(person); }
      if (who) app.possess(who); else app.toast('Add a person from the People tab first, then press Walk Here.');
    }
  });

  function getIn(opts = null) {                               // opts: { car, after(where) } when you climb in while playing
    if (!map || ride) return;
    if (app.isBusy() || app.walking || app.blueprint?.on || state.presenting) { app.toast('Finish what you are doing first, then drive.'); return; }
    const car = opts?.car ?? map.town?.playerCar();
    if (!car) { app.toast('Draw a road first, then you can drive on it.'); return; }
    app.select(null);
    ride = { car, after: opts?.after, vy: 0, air: false, x: car.start[0], z: car.start[1], yaw: car.start[2], v: 0, steer: 0, y: 0, pitch: 0, roll: 0, spin: 0, cam: new THREE.Vector3(), look: new THREE.Vector3(), first: true, saved: { p: camera.position.clone(), q: camera.quaternion.clone(), t: controls.target.clone(), fov: camera.fov, on: controls.enabled } };
    controls.enabled = false; camera.fov = 58; camera.updateProjectionMatrix();
    map.driving = true;
    document.body.classList.add('driving');
    dash.hidden = false;
    app.toast('W and S to go and stop, A and D to steer, Space to brake. Esc to get out.');
  }
  function getOut() {
    if (!ride) return;
    const { saved, car, after, x, y, z, yaw, v } = ride;
    ride = null; held.clear(); car.hide();
    if (map) map.driving = false;
    camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.fov = saved.fov; camera.updateProjectionMatrix();
    controls.target.copy(saved.t); controls.enabled = saved.on; controls.update();
    document.body.classList.remove('driving');
    dash.hidden = true;
    after?.({ x, y, z, yaw, v });
  }
  dash.querySelector('button').addEventListener('click', getOut);
  app.closers.push(getOut);
  window.addEventListener('keydown', (e) => {
    if (!ride || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'tab') return;
    e.preventDefault(); e.stopPropagation();
    if (k === 'escape' || (k === 'f' && !e.repeat)) getOut(); else if (KEY[k]) held.add(KEY[k]);
  }, true);
  window.addEventListener('keyup', (e) => held.delete(KEY[e.key.toLowerCase()]), true);
  window.addEventListener('blur', () => held.clear());

  const at = new THREE.Vector3(), was = new THREE.Vector3();
  function drive(dt) {
    dt = Math.min(dt, 0.05);
    const r = ride, go = held.has('go'), back = held.has('back'), brake = held.has('brake');
    const force = brake ? -Math.sign(r.v) * 14 : go ? (r.v < 0 ? 12 : 6.2 * (1 - r.v / 34)) : back ? (r.v > 0.3 ? -12 : -3.5 * (1 + r.v / 7)) : -Math.sign(r.v) * 0.9;
    const next = r.v + (force - r.v * 0.04) * dt;
    r.v = (brake || (!go && !back)) && Math.sign(next) !== Math.sign(r.v) ? 0 : next;
    r.steer = lerp(r.steer, ((held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0)) * lerp(0.56, 0.09, smooth(3, 30, Math.abs(r.v))), 1 - Math.exp(-6 * dt));
    const turn = (r.v / 2.75) * Math.tan(r.steer);
    r.yaw += turn * dt;
    const fx = Math.cos(r.yaw), fz = -Math.sin(r.yaw);
    was.set(r.x, 0, r.z);
    r.x += fx * r.v * dt; r.z += fz * r.v * dt;
    // the front and the back are each a round bumper, so a corner hit turns the car
    for (const s of [1.25, -1.25]) {
      at.set(r.x + fx * s, 0, r.z + fz * s);
      const px = at.x, pz = at.z, hit = map.collide(at, map.groundAt(px, pz, r.y + 1), 0.98, 1.4) ?? map.town.bump(at, 0.98);
      if (!hit) continue;
      const dx = at.x - px, dz = at.z - pz;
      r.x += dx; r.z += dz;
      r.yaw += clamp((dz * -fx + dx * -fz) * s * 0.25, -0.06, 0.06);
      const into = Math.abs(dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1);
      r.v *= 1 - into * 0.75;
    }
    at.set(r.x, 0, r.z); map.keep(at, was, 0.35);
    if (at.x !== r.x || at.z !== r.z) { r.v *= 0.5; r.x = at.x; r.z = at.z; }
    const gy = (s, w) => map.groundAt(r.x + fx * s - fz * w, r.z + fz * s + fx * w, r.y + 1), f = (gy(1.35, 0.7) + gy(1.35, -0.7)) / 2, b = (gy(-1.35, 0.7) + gy(-1.35, -0.7)) / 2, k = 1 - Math.exp(-12 * dt);
    // off the end of a ramp or over a crest the car flies, and falls
    const floor = (f + b) / 2, y0 = r.y;
    if (r.first) r.y = floor;
    else if (r.air || (r.vy - 9.8 * dt) * dt + r.y > floor + 0.12) { r.air = true; r.vy -= 9.8 * dt; r.y += r.vy * dt; if (r.y <= floor) { r.y = floor; r.air = false; r.vy = 0; } } else { r.y = lerp(r.y, floor, k); r.vy = clamp((r.y - y0) / Math.max(dt, 1e-3), -12, 12); }
    r.pitch = lerp(r.pitch, (r.air ? clamp(r.vy * 0.025, -0.3, 0.3) : Math.atan2(f - b, 2.7)) + clamp((go ? 0.018 : 0) - (brake || (back && r.v > 1) ? 0.03 : 0), -0.05, 0.05), k * 0.6);
    r.roll = lerp(r.roll, Math.atan2(gy(0, 0.8) - gy(0, -0.8), 1.6) + clamp(turn * r.v * 0.006, -0.07, 0.07), k * 0.5);
    r.spin += (r.v * dt) / 0.34;
    r.car.place(r.x, r.y, r.z, r.yaw, r.pitch, r.roll, r.spin, r.steer, (brake || (back && r.v > 0.3) ? 1 : 0) + (r.steer > 0.12 && Math.abs(r.v) < 9 ? 2 : r.steer < -0.12 && Math.abs(r.v) < 9 ? 4 : 0));
    map.rider = r;
    // a camera on a soft spring behind the car, never inside a wall
    const far = 6.4 + Math.abs(r.v) * 0.07, side = r.v < -1 ? -1 : 1;
    was.set(r.x - fx * far * side, r.y + 2.3, r.z - fz * far * side);
    map.collide(was, was.y - 1, 0.5, 1.5);
    was.y = Math.max(was.y, map.groundAt(was.x, was.z, was.y) + 0.8);
    r.cam.lerp(was, r.first ? 1 : 1 - Math.exp(-5 * dt)); r.look.lerp(at.set(r.x + fx * 3 * side, r.y + 1.05, r.z + fz * 3 * side), r.first ? 1 : 1 - Math.exp(-11 * dt));
    r.first = false;
    camera.position.copy(r.cam); camera.lookAt(r.look); controls.target.copy(r.look);
    camera.fov = lerp(58, 72, smooth(5, 34, Math.abs(r.v))); camera.updateProjectionMatrix();
    dash.querySelector('b').textContent = Math.round(Math.abs(r.v) * 3.6);
  }
  let beat = 0;
  app.frameHooks.push((dt) => {
    if (!map) return;
    if (beat++ % 45 === 0 && !ride) bar.querySelector('small').textContent = `${Math.round(map.whole / 1e6)}M triangles in this world, ${(map.inView() / 1e6).toFixed(1)}M in view`;
    if (camera.far < 3900) { camera.far = 4200; camera.updateProjectionMatrix(); }
    if (controls.maxDistance < 600) controls.maxDistance = 600;
    if (ride) drive(dt);
  });
  app.mapShow = show;
  app.drive = { enter: getIn, leave: getOut, get ride() { return ride; }, held };
  app.commands?.push({ name: 'Map: drive a car', run: () => getIn() });
}
