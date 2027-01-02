// The picture of poured liquid in this engine. fluid-ssfr.js and physics-worker.js move the drops; this wraps
// one smooth skin around them on every frame (marching cubes over how crowded each spot is).
import * as THREE from 'three/webgpu';
import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';

const HEAD = 4, STRIDE = 5, REACH = 0.165, ISO = 0.7, MOST = 600000, VERTS = 90000;
const CORNER = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], EDGE = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];

export class LiquidSkin {
  constructor(scene) {
    const g = (this.geometry = new THREE.BufferGeometry()), dyn = (n, k) => new THREE.BufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dyn(VERTS, 3)); g.setAttribute('normal', dyn(VERTS, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(VERTS * 6), 1).setUsage(THREE.DynamicDrawUsage)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.setDrawRange(0, 0);
    this.skins = new Map(); this.mesh = new THREE.Mesh(g); this.mesh.frustumCulled = false; this.mesh.raycast = () => {}; this.mesh.castShadow = true; this.mesh.visible = false; scene.add(this.mesh); this.field = new Float32Array(MOST); this.made = new Int32Array(MOST * 3); this.on = new Int32Array(12); this.turn = 0;
  }
  look(liquid) {
    if (!this.skins.has(liquid)) { const { pbr: p } = liquid, c = new THREE.Color(liquid.color); this.skins.set(liquid, new THREE.MeshPhysicalMaterial({ color: p.transmission > 0.5 ? 0xffffff : c, metalness: p.metalness, roughness: p.roughness, clearcoat: p.clearcoat, clearcoatRoughness: 0.03, transmission: p.transmission, thickness: 0.5, ior: 1.33, attenuationColor: c, attenuationDistance: 0.9, emissive: p.emission ? c : 0, emissiveIntensity: p.emission })); }
    return this.skins.get(liquid);
  }
  /** `data` holds the drops as fluid-ssfr.js receives them. Returns how many corners the skin has. */
  draw(data, count, liquid, middle) {
    this.mesh.visible = count > 0; if (!count) return 0; this.mesh.material = this.look(liquid);
    if (count > 3500 && (this.turn ^= 1)) return this.count;                       // a lot of liquid: a new skin every second frame
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], end = HEAD + count * STRIDE; for (let q = HEAD; q < end; q += STRIDE) for (let k = 0; k < 3; k++) { const x = data[q + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    for (let k = 0; k < 3; k++) { const m = k === 1 ? 4 : middle.getComponent(k); lo[k] = Math.max(lo[k], m - 7) - REACH * 2; hi[k] = Math.min(hi[k], m + 7) + REACH * 2; if (!(hi[k] > lo[k])) { this.mesh.visible = false; return 0; } }
    let C = 0.085; const dims = () => lo.map((a, k) => Math.ceil((hi[k] - a) / C) + 1); while (dims().reduce((a, b) => a * b, 1) > MOST) C *= 1.1;
    const [nx, ny, nz] = dims(), layer = nx * ny, all = layer * nz, field = this.field, made = this.made, wide = Math.max(REACH, C * 1.6), rr = 1 / (wide * wide); field.fill(0, 0, all); made.fill(-1, 0, all * 3);
    for (let q = HEAD; q < end; q += STRIDE) {
      const px = data[q] - lo[0], py = data[q + 1] - lo[1], pz = data[q + 2] - lo[2], x0 = Math.max(0, Math.ceil((px - wide) / C)), x1 = Math.min(nx - 1, Math.floor((px + wide) / C)), y0 = Math.max(0, Math.ceil((py - wide) / C)), y1 = Math.min(ny - 1, Math.floor((py + wide) / C)), z0 = Math.max(0, Math.ceil((pz - wide) / C)), z1 = Math.min(nz - 1, Math.floor((pz + wide) / C));
      for (let z = z0; z <= z1; z++) { const c = (z * C - pz) ** 2; for (let y = y0; y <= y1; y++) { const b = c + (y * C - py) ** 2, row = nx * (y + ny * z); for (let x = x0; x <= x1; x++) { const k = 1 - (b + (x * C - px) ** 2) * rr; if (k > 0) field[row + x] += k * k * k; } } }
    }
    const P = this.geometry.attributes.position, N = this.geometry.attributes.normal, I = this.geometry.index, pos = P.array, nor = N.array, idx = I.array, on = this.on, off = CORNER.map(([x, y, z]) => x + nx * (y + ny * z)); let n = 0, m = 0;
    const slope = (i, d) => (field[i + d] ?? 0) - (field[i - d] ?? 0);
    for (let z = 0; z < nz - 1 && n < VERTS - 12; z++) for (let y = 0; y < ny - 1 && n < VERTS - 12; y++) for (let x = 0, at = nx * (y + ny * z); x < nx - 1; x++, at++) {
      let bits = 0; for (let k = 0; k < 8; k++) if (field[at + off[k]] < ISO) bits |= 1 << k; const cut = edgeTable[bits]; if (!cut) continue; if (n > VERTS - 12 || m > idx.length - 16) break;
      for (let e = 0; e < 12; e++) {
        if (!(cut & (1 << e))) continue; const [a, b] = EDGE[e], A = at + off[a], B = at + off[b], gap = Math.abs(A - B), name = Math.min(A, B) * 3 + (gap === 1 ? 0 : gap === nx ? 1 : 2); let id = made[name];
        if (id < 0) { id = made[name] = n++; const t = (ISO - field[A]) / (field[B] - field[A] || 1), p = CORNER[a], q = CORNER[b], i = id * 3; pos[i] = lo[0] + (x + p[0] + (q[0] - p[0]) * t) * C; pos[i + 1] = lo[1] + (y + p[1] + (q[1] - p[1]) * t) * C; pos[i + 2] = lo[2] + (z + p[2] + (q[2] - p[2]) * t) * C; const u = slope(A, 1) * (1 - t) + slope(B, 1) * t, v = slope(A, nx) * (1 - t) + slope(B, nx) * t, w = slope(A, layer) * (1 - t) + slope(B, layer) * t, l = -1 / (Math.hypot(u, v, w) || 1); nor[i] = u * l; nor[i + 1] = v * l; nor[i + 2] = w * l; }
        on[e] = id;
      }
      // the table winds the other way round for a field that is full inside
      for (let k = bits * 16; triTable[k] !== -1; k += 3) { const a = on[triTable[k]], b = on[triTable[k + 1]], c = on[triTable[k + 2]], i = a * 3, j = b * 3, o = c * 3, ux = pos[j] - pos[i], uy = pos[j + 1] - pos[i + 1], uz = pos[j + 2] - pos[i + 2], vx = pos[o] - pos[i], vy = pos[o + 1] - pos[i + 1], vz = pos[o + 2] - pos[i + 2], out = (uy * vz - uz * vy) * nor[i] + (uz * vx - ux * vz) * nor[i + 1] + (ux * vy - uy * vx) * nor[i + 2]; idx[m++] = a; idx[m++] = out < 0 ? c : b; idx[m++] = out < 0 ? b : c; }
    }
    for (const [attr, size] of [[P, n * 3], [N, n * 3], [I, m]]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, size); attr.needsUpdate = true; } this.geometry.setDrawRange(0, m); return (this.count = n);
  }
}
