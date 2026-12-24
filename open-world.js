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

/* How much is drawn. "near" is how far away things keep their finest version, in metres. */
export const LEVELS = {
  balanced: { name: 'Balanced', terrain: 220, sea: 120, near: 32, fine: 5, bays: 40, leaf: 0.45, grass: 5000, forest: 900, cars: 16, people: 20, looks: 4 },
  high: { name: 'High', terrain: 380, sea: 200, near: 48, fine: 9, bays: 65, leaf: 0.75, grass: 14000, forest: 2200, cars: 28, people: 40, looks: 7 },
  ultra: { name: 'Ultra', terrain: 620, sea: 300, near: 100, fine: 20, bays: 140, leaf: 1.1, grass: 34000, forest: 4500, cars: 42, people: 80, looks: 10 },
  max: { name: 'Maximum', terrain: 1000, sea: 420, near: 190, fine: 45, bays: 320, leaf: 1.7, grass: 80000, forest: 8000, cars: 60, people: 140, looks: 14 },
};

/* ------------------------------------------------------------------ noise */

const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const fbm = (x, y, n = 4) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); t += a; a *= 0.5; const k = x * 1.62 - y * 1.21 + 3.7; y = x * 1.21 + y * 1.62 + 8.3; x = k; } return s / t; };
const ridge = (x, y, n = 5) => { let s = 0, a = 0.5, t = 0, w = 1; for (let i = 0; i < n; i++) { let v = 1 - Math.abs(noise(x, y) * 2 - 1); v *= v * w; w = clamp(v * 1.7, 0, 1); s += v * a; t += a; a *= 0.5; const k = x * 1.7 - y * 1.1 + 1.3; y = x * 1.1 + y * 1.7 + 4.1; x = k; } return s / t; };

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
const faces = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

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
const limb = (points, r0, r1, sides, color, rings = 10) => {
  const path = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))), g = new THREE.TubeGeometry(path, rings, 1, sides), P = g.attributes.position, at = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) { path.getPointAt(i / rings, at); const r = lerp(r0, r1, i / rings) * (1 + 0.08 * Math.sin(i * 2.4)); for (let k = 0; k <= sides; k++) { const j = i * (sides + 1) + k; P.setXYZ(j, at.x + (P.getX(j) - at.x) * r, at.y + (P.getY(j) - at.y) * r, at.z + (P.getZ(j) - at.z) * r); } }
  return tinted(g, color, (x, y) => 0.8 + 0.3 * hash(Math.round(y * 9), 3));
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
  if (!far) for (let i = 0; i < 5; i++) list.push(tinted(new THREE.SphereGeometry(0.13, 10, 8).translate(1.3 + Math.cos(i * 1.3) * 0.22, 7.95, 0.1 + Math.sin(i * 1.3) * 0.22), '#6b4a2a'));
  return fuse(list);
}
export function broadleaf(k, far = false, seed = 5) {          // about 7 m
  const r = rng(seed), bark = '#5d4a3a', list = [limb([[0, -0.2, 0], [0.06, 1.3, 0.04], [0, 2.7, 0], [0.1, 4.4, 0.05]], 0.2, 0.07, far ? 5 : 10, bark, far ? 3 : 14)], puffs = [], all = [];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, up = 3.6 + (i / 9) * 2.6, out = 1.55 * Math.sin(PI * clamp(0.25 + (i / 9) * 0.7, 0, 1)); puffs.push([Math.cos(a) * out, up, Math.sin(a) * out, 1.15 + r() * 0.45]); if (!far) list.push(limb([[0, 2 + i * 0.22, 0], [Math.cos(a) * out * 0.5, lerp(2 + i * 0.22, up, 0.6), Math.sin(a) * out * 0.5], [Math.cos(a) * out, up, Math.sin(a) * out]], 0.075, 0.02, 6, bark, 5)); }
  const n = far ? 260 : Math.round(1900 * k), size = far ? 0.5 : 0.31 / Math.sqrt(k);
  for (const [x, y, z, R] of puffs) list.push(tinted(new THREE.IcosahedronGeometry(R * (far ? 0.72 : 0.56), far ? 1 : 2).translate(x, y, z), far ? '#3d5c26' : '#263d1c', far ? (a, b, c) => 0.55 + 0.75 * clamp((b - 2.6) / 4, 0, 1) * (0.7 + 0.6 * hash(Math.round(a * 5), Math.round(c * 5 + b * 3))) : null));
  for (let i = 0; i < n; i++) {
    const [x, y, z, R] = puffs[i % puffs.length], u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u), dx = q * Math.cos(a), dz = q * Math.sin(a), rr = R * (far ? 0.78 + 0.3 * r() : 0.5 + 0.58 * Math.sqrt(r())), light = 0.7 + 0.5 * clamp((u + 1) / 2 + (y - 4.5) * 0.12, 0, 1);
    const tone = new THREE.Color(shift('#4d7a2c', r, 0.08)).multiplyScalar(light);
    all.push([x + dx * rr, y + u * rr * 0.86, z + dz * rr, dx + (r() - 0.5) * 1.6, u * 0.5 + (r() - 0.5), dz + (r() - 0.5) * 1.6, size * (1 + r() * 0.6), size * 0.42, `#${tone.getHexString()}`, [dx * 0.8, u * 0.7 + 0.35, dz * 0.8]]);
  }
  list.push(leaves(all));
  return fuse(list);
}
export function pine(k, far = false) {                         // about 11 m
  const r = rng(23), list = [limb([[0, -0.4, 0], [0.04, 5, 0], [0, 11, 0]], 0.22, 0.02, far ? 4 : 9, '#4a382a', far ? 3 : 16)], all = [], tiers = far ? 9 : Math.round(20 + 12 * k), arms = far ? 7 : Math.round(9 + 4 * k);
  for (let t = 0; t < tiers; t++) {
    const h = t / tiers, y = 1.5 + h * 9.4, reach = lerp(2.5, 0.18, Math.pow(h, 0.85));
    for (let a = 0; a < arms; a++) {
      const g = ((a + (t % 2) * 0.5 + r() * 0.35) / arms) * TAU, dx = Math.cos(g), dz = Math.sin(g), len = reach * (0.82 + r() * 0.3), green = shift('#2f5230', r, 0.07);
      if (far) { all.push([dx * 0.1, y, dz * 0.1, dx, -0.32, dz, len, len * 0.36, green, [dx * 0.8, 0.6, dz * 0.8]]); continue; }
      const twigs = Math.round(3 + 4 * k);
      for (let i = 0; i < twigs; i++) { const s = (i + 0.4) / twigs, w = (1 - s * 0.6) * 0.42 * (0.5 + reach * 0.35); for (const q of [1, -1]) all.push([dx * len * s, y - 0.32 * len * s, dz * len * s, dx * 0.8 - dz * q, -0.3, dz * 0.8 + dx * q, w, w * 0.17, green, [dx * 0.6 - dz * q * 0.3, 0.75, dz * 0.6 + dx * q * 0.3]]); }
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
function boulder(k) {
  const g = new THREE.IcosahedronGeometry(1, clamp(Math.round(3 + k * 3), 3, 8)), P = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const n = 0.72 + 0.5 * fbm(v.x * 1.3 + 9, v.y * 1.3 + v.z * 1.9 + 4, 5); P.setXYZ(i, v.x * n * 1.2, v.y * n * 0.8, v.z * n); }
  g.computeVertexNormals();
  return tinted(g, '#8b857a', (x, y, z) => 0.75 + 0.5 * fbm(x * 4 + 5, y * 4 + z * 3, 3));
}

/* ------------------------------------------------------------------ places */

const MOODS = {
  day: { sun: [0.45, 0.75, 0.5], sunColor: 0xfff1dc, power: 3.3, zenith: '#2f6fc4', horizon: '#c4dcec', cloud: '#ffffff', shade: '#a9b9cb', fill: ['#cfe2ff', '#7c7566', 0.5], fog: '#c6d9e6', exposure: 0.95, env: 0.8, night: 0 },
  sunset: { sun: [-0.72, 0.2, 0.6], sunColor: 0xffa963, power: 3.6, zenith: '#33508f', horizon: '#ffb070', cloud: '#ffc795', shade: '#8a6f8e', fill: ['#c3b1d6', '#6d5648', 0.5], fog: '#e2ab88', exposure: 1.0, env: 0.8, night: 0.5 },
  night: { sun: [-0.4, 0.62, 0.55], sunColor: 0x9db7ff, power: 0.7, zenith: '#050a1c', horizon: '#25335c', cloud: '#2c3a60', shade: '#141c36', fill: ['#4a5c94', '#22222c', 0.5], fog: '#18213d', exposure: 1.15, env: 0.75, night: 1 },
};
const SEA = -0.9;
const PLACES = {
  bay: {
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
      else { c.set('#66803f').lerp(tint.set('#93904f'), smooth(0.35, 0.7, n)); c.lerp(tint.set('#81796c'), smooth(0.45, 0.85, slope)); }
    },
  },
  lake: {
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
      c.set('#5f8138').lerp(tint.set('#8d9647'), smooth(0.38, 0.68, n));
      c.lerp(tint.set('#4c5a30'), smooth(26, 70, h));
      c.lerp(tint.set('#77716a'), Math.max(smooth(0.42, 0.72, slope), smooth(75, 120, h + n * 30)));
      c.lerp(tint.set('#a3987f'), smooth(-0.5, -1.5, h));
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
  const place = PLACES[spec.map], mood = MOODS[spec.mood], L = { ...LEVELS[quality], id: quality }, group = new THREE.Group(), sunDir = new THREE.Vector3(...mood.sun).normalize(), sea = place.level ?? SEA;
  group.name = `scape:${spec.id}`;
  const shared = { uTime: time, uNight: { value: mood.night }, uNoise: { value: noiseTexture() } }, updates = [], lods = [];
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
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform sampler2D uNoise;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 gA = texture2D(uNoise, vAt.xz * 0.021), gB = texture2D(uNoise, vAt.xz * 0.23), gC = texture2D(uNoise, vAt.xz * 1.7);
        float away = length(vViewPosition), near = exp(-away * 0.02), mid = exp(-away * 0.0035); vec4 gD = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * vAt.xz * 0.0063);
        diffuseColor.rgb *= (0.7 + 0.6 * mix(gD.g, gA.r, 0.35 + 0.65 * mid)) * mix(1.0, 0.72 + 0.56 * gB.g, mid) * mix(1.0, 0.6 + 0.8 * gC.b, near);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 tilt = (gB.rg - 0.5) * 0.7 * mid + (gD.ba - 0.5) * 0.8 * (1.0 - mid) + (gC.ba - 0.5) * 0.9 * near;
        normal = normalize(normal + (viewMatrix * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);`);
  };
  const tiles = 8, tone = new THREE.Color(), W = N + 1;
  for (let tj = 0; tj < tiles; tj++) for (let ti = 0; ti < tiles; ti++) {
    const i0 = Math.floor((ti / tiles) * N), i1 = Math.floor(((ti + 1) / tiles) * N), j0 = Math.floor((tj / tiles) * N), j1 = Math.floor(((tj + 1) / tiles) * N), w = i1 - i0 + 1, n = w * (j1 - j0 + 1), P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), C = new Float32Array(n * 3), I = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = (j - j0) * w + i - i0, h = hs[j * W + i], a = Math.max(0, i - 1), b = Math.min(N, i + 1), c = Math.max(0, j - 1), d = Math.min(N, j + 1), sx = (hs[j * W + b] - hs[j * W + a]) / (line[b] - line[a]), sz = (hs[d * W + i] - hs[c * W + i]) / (line[d] - line[c]), l = Math.hypot(sx, 1, sz);
      P.set([line[i], h, line[j]], k * 3); Nn.set([-sx / l, 1 / l, -sz / l], k * 3);
      place.color(h, Math.hypot(sx, sz), line[i], line[j], tone); tone.toArray(C, k * 3);
      if (i < i1 && j < j1 && !(hidden(line[i], line[j]) && hidden(line[i + 1], line[j + 1]))) I.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
    if (!I.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(I);
    add(new THREE.Mesh(g, earth));
    if (ti === 0) await pause();
  }

  /* ---- water: rolling waves, fine ripples, shallows you can see through and foam at the edge */
  {
    const M = L.sea, P = [], D = [], I = [], at = new Map(), wl = (t) => 2600 * (0.2 * t + 0.8 * t * t * t), cz = place.city ? 190 : 200, cx = place.city ? 0 : 90, need = (x, z) => (place.city ? z > 95 : Math.hypot(x - 90, z - 215) < 330) && place.height(x, z) < sea + 2.5;
    const vert = (i, j) => { const key = j * (M + 1) + i; let k = at.get(key); if (k === undefined) { const x = cx + wl((i / M) * 2 - 1), z = cz + wl((j / M) * 2 - 1); k = P.length / 3; P.push(x, sea, z); D.push(sea - (Math.abs(x) < R && z < R ? place.height(x, z) : -16)); at.set(key, k); } return k; };
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const x = cx + wl(((i + 0.5) / M) * 2 - 1), z = cz + wl(((j + 0.5) / M) * 2 - 1); if (!need(x, z)) continue; const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1); I.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(), calm = place.city ? 1 : 0.18;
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
        float foam = smoothstep(0.42, 0.62, rB.g * 0.6 + rC.r * 0.5 + (swash - deep) * 0.55) * smoothstep(1.5, 0.0, deep) + smoothstep(0.24, 0.42, vLift) * smoothstep(0.5, 0.72, rB.r) * 0.6;
        foam *= ${(0.3 + 0.7 * calm).toFixed(2)};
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
    uniforms: { ...shared, uSun: { value: sunDir }, uSunColor: { value: new THREE.Color(mood.sunColor) }, uZenith: { value: new THREE.Color(mood.zenith) }, uHorizon: { value: new THREE.Color(mood.horizon) }, uCloud: { value: new THREE.Color(mood.cloud) }, uShade: { value: new THREE.Color(mood.shade) }, uFog: { value: new THREE.Color(mood.fog) }, uDisc: { value: 1 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir; uniform sampler2D uNoise; uniform float uTime, uNight, uDisc; uniform vec3 uSun, uSunColor, uZenith, uHorizon, uCloud, uShade, uFog;
      void main() {
        vec3 d = normalize(vDir); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
        col += uSunColor * (pow(s, 6.0) * 0.16 + pow(s, 90.0) * 0.35) * (1.0 - uNight * 0.75);
        if (uNight > 0.9) { vec2 q = d.xz / (h + 0.25) * 90.0; vec2 c = floor(q); float r = fract(sin(dot(c, vec2(12.99, 78.23))) * 43758.5); col += step(0.985, r) * smoothstep(0.45, 0.0, length(fract(q) - 0.5)) * (0.5 + 0.5 * sin(uTime * 2.0 + r * 900.0)) * smoothstep(0.02, 0.3, h); }
        col += uSunColor * smoothstep(0.99955, 0.9998, s) * mix(26.0, 2.0, step(0.9, uNight)) * uDisc;
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.14); vec2 drift = uTime * vec2(0.0011, 0.0004);
          float big = texture2D(uNoise, p * 0.055 + drift).r, mid = texture2D(uNoise, p * 0.16 + drift * 1.6).g, fine = texture2D(uNoise, p * 0.55 + drift * 2.4).b;
          float n = big * 0.6 + mid * 0.3 + fine * 0.13, cover = smoothstep(0.5, 0.66, n) * smoothstep(0.015, 0.16, d.y);
          float lit = clamp(0.5 + (n - texture2D(uNoise, (p + uSun.xz * 0.35) * 0.055 + drift).r * 0.6 - 0.2) * 3.2, 0.0, 1.0);
          col = mix(col, mix(uShade, uCloud, lit) + uSunColor * pow(s, 14.0) * 0.5 * (1.0 - cover * 0.6), cover * 0.88);
        }
        col = mix(col, uFog, smoothstep(0.07, -0.01, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const dome = add(new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat), { receive: false, veil: true });
  dome.frustumCulled = false; dome.renderOrder = -10;
  const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene(), copy = new THREE.Mesh(dome.geometry, skyMat);
  skyScene.add(copy); skyMat.uniforms.uDisc.value = 0.05;
  const envTarget = pmrem.fromScene(skyScene, 0, 1, 5000);
  skyMat.uniforms.uDisc.value = 1; pmrem.dispose(); skyScene.remove(copy);

  /* ---- plants: a fine version close by, a light one further away */
  const windy = (m, k) => { m.onBeforeCompile = (s) => { s.uniforms.uTime = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat sway = ${k} * position.y * position.y; vec3 root = instanceMatrix[3].xyz; transformed.x += sway * (sin(uTime * 1.3 + root.x * 0.13 + position.z) + 0.4 * sin(uTime * 3.1 + position.x * 2.0 + root.z)); transformed.z += sway * 0.7 * sin(uTime * 1.1 + root.z * 0.17 + position.x);\n#endif`); }; m.customProgramCacheKey = () => `wind${k}`; return m; };
  const leafy = windy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }), 0.0016), lawn = windy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 0.35), rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  // spots: [x, y, z, size, turn]; they are drawn in patches so near and far can be swapped patch by patch
  function scatter(spots, fine, plain, material, { patch = 80, cast = true, reach = L.near, only = 0 } = {}) {
    const patches = new Map();
    for (const s of spots) { const key = `${Math.floor(s[0] / patch)},${Math.floor(s[2] / patch)}`; if (!patches.has(key)) patches.set(key, []); patches.get(key).push(s); }
    for (const list of patches.values()) {
      const make = (g) => { const m = new THREE.InstancedMesh(g, material, list.length); list.forEach(([x, y, z, k, a], i) => { m.setMatrixAt(i, m4.compose(pv.set(x, y, z), qq.setFromAxisAngle(UP, a), sv.setScalar(k))); m.setColorAt(i, tone.setHSL(0.1, 0.2, 0.86 + 0.14 * hash(i, 5)).multiplyScalar(1.05)); }); m.computeBoundingSphere(); return add(m, { cast }); };
      const near = make(fine), far = plain ? make(plain) : null;
      lods.push({ x: near.boundingSphere.center.x, z: near.boundingSphere.center.z, r: near.boundingSphere.radius, near, far, reach, only });
    }
  }
  const solids = [], hashed = new Map(), CELL = 16;            // what stops you: { x0, x1, z0, z1, top } or { x, z, r, top }
  function solid(s) { const x0 = s.x0 ?? s.x - s.r, x1 = s.x1 ?? s.x + s.r, z0 = s.z0 ?? s.z - s.r, z1 = s.z1 ?? s.z + s.r; solids.push(s); for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = i * 4096 + j; if (!hashed.has(k)) hashed.set(k, []); hashed.get(k).push(s); } }

  const kit = { app, group, add, spec, place, mood, level: L, shared, time, updates, lods, scatter, solid, leafy, lawn, rock, terrainAt, palm, broadleaf, pine, tuft, boulder, Soup, sea, pause, focus: new THREE.Vector3() };
  let town = null;
  if (place.city) town = await (await import('./open-world-city.js')).buildCity(kit);

  // wild growth on the hills
  {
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
    scatter(wild, pine(L.leaf), pine(1, true), leafy, { patch: 110 });
    for (let i = 0; i < L.forest * 0.12; i++) { const x = lerp(-560, 560, r()), z = lerp(-600, place.city ? 160 : 600, r()); if (place.city ? Math.max(Math.abs(x) - 358, -z - 304) < 0 : Math.hypot(x, z) < 34) continue; const h = terrainAt(x, z), k = 0.3 + r() ** 3 * 2.4; stones.push([x, h - k * 0.2, z, k, r() * TAU]); if (k > 0.5) solid({ x, z, r: k * 0.8, top: h + k * 0.5 }); }
    if (stones.length) scatter(stones, boulder(L.leaf), boulder(0), rock, { patch: 160 });
    if (!place.city) {
      const tufts = [], bloom = [];
      for (let i = 0; i < L.grass; i++) { const d = 14 + 95 * Math.sqrt(r()), a = r() * TAU, x = Math.cos(a) * d, z = Math.sin(a) * d, h = terrainAt(x, z); if (h < sea + 0.4 || fbm(x / 9, z / 9, 2) < 0.36) continue; (i % 9 === 0 ? bloom : tufts).push([x, h - 0.02, z, 0.8 + r() * 0.9, r() * TAU]); }
      scatter(tufts, tuft(null), null, lawn, { patch: 24, cast: false, only: 90 });
      scatter(bloom, tuft('#f2f0ff'), null, lawn, { patch: 24, cast: false, only: 90 });
    }
  }

  /* ---- what the rest of the app can ask */
  const [ex0, ex1, ez0, ez1] = place.bounds;
  const groundAt = (x, z, y = Infinity) => town?.groundAt(x, z, y) ?? terrainAt(x, z);
  function collide(at, feet, r, tall) {
    let hit = null;
    for (const s of hashed.get(Math.floor(at.x / CELL) * 4096 + Math.floor(at.z / CELL)) ?? []) {
      if (feet > s.top - 0.25 || feet + tall < (s.base ?? -9)) continue;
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
  const c = app.camera;
  let tick = 0;
  const api = {
    id: spec.id, name: spec.name, level: quality, inView, groundAt, collide, keep, focus: kit.focus, sea,
    talk: (...a) => town?.talk(...a) ?? false, partner: (...a) => town?.partner(...a) ?? null, cars: town?.cars ?? null, town,
  };
  const config = {
    sun: { dir: sunDir, color: mood.sunColor, intensity: mood.power }, fill: { sky: mood.fill[0], ground: mood.fill[1], intensity: mood.fill[2] }, rim: null, env: mood.env, exposure: mood.exposure,
    fog: { color: mood.fog, density: place.city ? 0.0021 : 0.0017 },
  };
  function update(dt) {
    kit.focus.copy(app.walking || api.driving ? c.position : app.controls.target);
    dome.position.copy(c.position);
    if (tick++ % 12 === 0) for (const l of lods) { const d = Math.hypot(l.x - c.position.x, l.z - c.position.z) - l.r; if (l.only) { l.near.visible = d < l.only; continue; } l.near.visible = d < l.reach; if (l.far) l.far.visible = !l.near.visible && d < (l.limit ?? Infinity); }
    for (const u of updates) u(dt);
  }
  update(0);
  return { id: spec.id, group, config, env: envTarget, rig: null, openMap: api, update, release() { for (const s of [shared.uNoise.value]) s.dispose(); } };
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

  function getIn() {
    if (!map || ride) return;
    if (app.isBusy() || app.walking || app.blueprint?.on || state.presenting) { app.toast('Finish what you are doing first, then drive.'); return; }
    const car = map.town?.playerCar();
    if (!car) { app.toast('Driving is part of the Sparx Bay map.'); return; }
    app.select(null);
    ride = { car, x: car.start[0], z: car.start[1], yaw: car.start[2], v: 0, steer: 0, y: 0, pitch: 0, roll: 0, spin: 0, cam: new THREE.Vector3(), look: new THREE.Vector3(), first: true, saved: { p: camera.position.clone(), q: camera.quaternion.clone(), t: controls.target.clone(), fov: camera.fov, on: controls.enabled } };
    controls.enabled = false; camera.fov = 58; camera.updateProjectionMatrix();
    map.driving = true;
    document.body.classList.add('driving');
    dash.hidden = false;
    app.toast('W and S to go and stop, A and D to steer, Space to brake. Esc to get out.');
  }
  function getOut() {
    if (!ride) return;
    const { saved, car } = ride;
    ride = null; held.clear(); car.hide();
    if (map) map.driving = false;
    camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.fov = saved.fov; camera.updateProjectionMatrix();
    controls.target.copy(saved.t); controls.enabled = saved.on; controls.update();
    document.body.classList.remove('driving');
    dash.hidden = true;
  }
  dash.querySelector('button').addEventListener('click', getOut);
  app.closers.push(getOut);
  window.addEventListener('keydown', (e) => {
    if (!ride || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'tab') return;
    e.preventDefault(); e.stopPropagation();
    if (k === 'escape') getOut(); else if (KEY[k]) held.add(KEY[k]);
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
    r.y = r.first ? (f + b) / 2 : lerp(r.y, (f + b) / 2, k);
    r.pitch = lerp(r.pitch, Math.atan2(f - b, 2.7) + clamp((go ? 0.018 : 0) - (brake || (back && r.v > 1) ? 0.03 : 0), -0.05, 0.05), k * 0.6);
    r.roll = lerp(r.roll, Math.atan2(gy(0, 0.8) - gy(0, -0.8), 1.6) + clamp(turn * r.v * 0.006, -0.07, 0.07), k * 0.5);
    r.spin += (r.v * dt) / 0.34;
    r.car.place(r.x, r.y, r.z, r.yaw, r.pitch, r.roll, r.spin);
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
    if (beat++ % 45 === 0 && !ride) bar.querySelector('small').textContent = `${(map.inView() / 1e6).toFixed(1)}M triangles in view`;
    if (camera.far < 3900) { camera.far = 4200; camera.updateProjectionMatrix(); }
    if (controls.maxDistance < 600) controls.maxDistance = 600;
    if (ride) drive(dt);
  });
  app.mapShow = show;
  app.drive = { enter: getIn, leave: getOut, get ride() { return ride; }, held };
  app.commands?.push({ name: 'Map: drive a car', run: getIn });
}
