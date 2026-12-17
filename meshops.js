// Mesh maths shared by the modifier stack (modifiers.js) and Edit Mode (meshedit.js).
// Shapes are handled as a "triangle soup": every corner of every triangle keeps its own
// copy of each attribute (position, color, uv...), so colors survive every operation.
// Normals are left out and worked out again at the end.

import * as THREE from 'three';

const get = (a, i, k) => (k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i));

export function toSoup(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const attrs = {};
  for (const [name, a] of Object.entries(g.attributes)) {
    if (name === 'normal') continue;
    const n = a.itemSize, out = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = get(a, i, k);
    attrs[name] = { size: n, array: out };
  }
  return { attrs, count: g.attributes.position.count };
}

export function emptyLike(s, count) {
  const attrs = {};
  for (const [name, a] of Object.entries(s.attrs)) attrs[name] = { size: a.size, array: new Float32Array(count * a.size) };
  return { attrs, count };
}

export function copyCorner(dst, di, src, si) {
  for (const name in dst.attrs) {
    const d = dst.attrs[name], s = src.attrs[name], n = d.size;
    for (let k = 0; k < n; k++) d.array[di * n + k] = s.array[si * n + k];
  }
}

function mixCorner(dst, di, src, i, j) {
  for (const name in dst.attrs) {
    const d = dst.attrs[name], s = src.attrs[name], n = d.size;
    for (let k = 0; k < n; k++) d.array[di * n + k] = (s.array[i * n + k] + s.array[j * n + k]) / 2;
  }
}

export function concat(...soups) {
  const out = emptyLike(soups[0], soups.reduce((t, s) => t + s.count, 0));
  let at = 0;
  for (const s of soups) {
    for (const name in out.attrs) out.attrs[name].array.set(s.attrs[name].array, at * out.attrs[name].size);
    at += s.count;
  }
  return out;
}

export function boxOf(s) {
  const p = s.attrs.position.array, box = new THREE.Box3();
  for (let i = 0; i < p.length; i += 3) box.expandByPoint(new THREE.Vector3(p[i], p[i + 1], p[i + 2]));
  return box;
}

// Corners at the same spot get the same number, so we know which triangles touch.
export function weld(s, eps = 1e-5) {
  const p = s.attrs.position.array;
  const ids = new Int32Array(s.count), map = new Map(), pos = [];
  for (let c = 0; c < s.count; c++) {
    const key = `${Math.round(p[c * 3] / eps)},${Math.round(p[c * 3 + 1] / eps)},${Math.round(p[c * 3 + 2] / eps)}`;
    let id = map.get(key);
    if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(p[c * 3], p[c * 3 + 1], p[c * 3 + 2]); }
    ids[c] = id;
  }
  return { ids, pos: Float32Array.from(pos), n: pos.length / 3 };
}

const edgeKey = (a, b, n) => (a < b ? a * n + b : b * n + a);

function edgeUse(ids, count, n) {
  const uses = new Map();
  for (let t = 0; t < count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const k = edgeKey(ids[t + e], ids[t + (e + 1) % 3], n);
      uses.set(k, (uses.get(k) || 0) + 1);
    }
  }
  return uses;
}

// Each side counts by the angle it makes at the point, so a box corner points exactly diagonally.
function vertexNormals(ids, pos, n, count) {
  const out = new Float32Array(n * 3);
  const P = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let t = 0; t < count; t += 3) {
    const v = [ids[t], ids[t + 1], ids[t + 2]], p = v.map(P);
    fn.crossVectors(e1.subVectors(p[1], p[0]), e2.subVectors(p[2], p[0]));
    if (fn.lengthSq() < 1e-20) continue;
    fn.normalize();
    for (let k = 0; k < 3; k++) {
      e1.subVectors(p[(k + 1) % 3], p[k]); e2.subVectors(p[(k + 2) % 3], p[k]);
      const w = e1.angleTo(e2);
      out[v[k] * 3] += fn.x * w; out[v[k] * 3 + 1] += fn.y * w; out[v[k] * 3 + 2] += fn.z * w;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
  return out;
}

// Splits every triangle into four. Nothing moves, so it is still the same shape.
export function subdivide(s) {
  const out = emptyLike(s, s.count * 4);
  let o = 0;
  const tmp = emptyLike(s, 3);
  for (let t = 0; t < s.count; t += 3) {
    const [a, b, c] = [t, t + 1, t + 2];
    mixCorner(tmp, 0, s, a, b); mixCorner(tmp, 1, s, b, c); mixCorner(tmp, 2, s, c, a);
    const ab = [tmp, 0], bc = [tmp, 1], ca = [tmp, 2], A = [s, a], B = [s, b], C = [s, c];
    for (const [src, i] of [A, ab, ca, ab, B, bc, ca, bc, C, ab, bc, ca]) copyCorner(out, o++, src, i);
  }
  return out;
}

// Laplacian smoothing. Taubin's two-step version (lambda then mu) hardly shrinks the shape.
// With `alongNormal` only the part of the move that goes in or out is kept, so flat
// sides stay flat and only the edges and corners get rounded.
export function smooth(s, { iterations = 1, lambda = 0.5, mu = -0.53, alongNormal = false } = {}) {
  const { ids, pos, n } = weld(s);
  const adj = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < s.count; t += 3) {
    for (let e = 0; e < 3; e++) { const a = ids[t + e], b = ids[t + (e + 1) % 3]; adj[a].add(b); adj[b].add(a); }
  }
  const uses = edgeUse(ids, s.count, n);
  const fixed = new Uint8Array(n);
  for (let t = 0; t < s.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = ids[t + e], b = ids[t + (e + 1) % 3];
      if (uses.get(edgeKey(a, b, n)) === 1) fixed[a] = fixed[b] = 1;     // open edges stay put
    }
  }
  const lists = adj.map((set) => Int32Array.from(set));
  const move = new Float32Array(n * 3);
  const pass = (f) => {
    const nrm = alongNormal ? vertexNormals(ids, pos, n, s.count) : null;
    for (let v = 0; v < n; v++) {
      const list = lists[v];
      if (fixed[v] || !list.length) { move[v * 3] = move[v * 3 + 1] = move[v * 3 + 2] = 0; continue; }
      let x = 0, y = 0, z = 0;
      for (const u of list) { x += pos[u * 3]; y += pos[u * 3 + 1]; z += pos[u * 3 + 2]; }
      x = x / list.length - pos[v * 3]; y = y / list.length - pos[v * 3 + 1]; z = z / list.length - pos[v * 3 + 2];
      if (nrm) {
        const d = x * nrm[v * 3] + y * nrm[v * 3 + 1] + z * nrm[v * 3 + 2];
        x = nrm[v * 3] * d; y = nrm[v * 3 + 1] * d; z = nrm[v * 3 + 2] * d;
      }
      move[v * 3] = x * f; move[v * 3 + 1] = y * f; move[v * 3 + 2] = z * f;
    }
    for (let i = 0; i < pos.length; i++) pos[i] += move[i];
  };
  for (let i = 0; i < iterations; i++) {
    pass(lambda);
    if (mu) pass(mu);
  }
  const out = { attrs: { ...s.attrs, position: { size: 3, array: new Float32Array(s.count * 3) } }, count: s.count };
  const p = out.attrs.position.array;
  for (let c = 0; c < s.count; c++) { p[c * 3] = pos[ids[c] * 3]; p[c * 3 + 1] = pos[ids[c] * 3 + 1]; p[c * 3 + 2] = pos[ids[c] * 3 + 2]; }
  return out;
}

// Smooth normals across gentle bends, sharp ones across corners sharper than `angle`.
export function creaseNormals(s, angle = 35) {
  const { ids, n } = weld(s);
  const p = s.attrs.position.array, tris = s.count / 3;
  const fn = new Float32Array(tris * 3), un = new Float32Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    const a = t * 9;
    const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2];
    const vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    fn[t * 3] = x; fn[t * 3 + 1] = y; fn[t * 3 + 2] = z;
    un[t * 3] = x / l; un[t * 3 + 1] = y / l; un[t * 3 + 2] = z / l;
  }
  // which triangles touch each point, packed into one list
  const start = new Int32Array(n + 1);
  for (let c = 0; c < s.count; c++) start[ids[c] + 1]++;
  for (let v = 0; v < n; v++) start[v + 1] += start[v];
  const fill = start.slice(0, n), list = new Int32Array(s.count);
  for (let c = 0; c < s.count; c++) list[fill[ids[c]]++] = (c / 3) | 0;
  const cos = Math.cos(THREE.MathUtils.degToRad(angle));
  const out = new Float32Array(s.count * 3);
  for (let c = 0; c < s.count; c++) {
    const t = (c / 3) | 0, v = ids[c];
    let x = 0, y = 0, z = 0;
    for (let i = start[v]; i < start[v + 1]; i++) {
      const u = list[i];
      if (un[t * 3] * un[u * 3] + un[t * 3 + 1] * un[u * 3 + 1] + un[t * 3 + 2] * un[u * 3 + 2] < cos) continue;
      x += fn[u * 3]; y += fn[u * 3 + 1]; z += fn[u * 3 + 2];
    }
    const l = Math.hypot(x, y, z) || 1;
    out[c * 3] = x / l; out[c * 3 + 1] = y / l; out[c * 3 + 2] = z / l;
  }
  return out;
}

export function toGeometry(s, angle = 35) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(s.attrs)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size));
  g.setAttribute('normal', new THREE.BufferAttribute(creaseNormals(s, angle), 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// A copy flipped over the far side (plus a gap), so the shape doubles up.
export function mirrorSoup(s, axis, gap = 0) {
  const box = boxOf(s);
  const plane = box.max.getComponent(axis) + gap / 2;
  const copy = emptyLike(s, s.count);
  for (let t = 0; t < s.count; t += 3) {
    copyCorner(copy, t, s, t); copyCorner(copy, t + 1, s, t + 2); copyCorner(copy, t + 2, s, t + 1);
  }
  const p = copy.attrs.position.array;
  for (let c = 0; c < s.count; c++) p[c * 3 + axis] = 2 * plane - p[c * 3 + axis];
  return concat(s, copy);
}

export function arraySoup(s, count, axis, gap = 0) {
  const box = boxOf(s);
  const step = box.max.getComponent(axis) - box.min.getComponent(axis) + gap;
  const copies = [];
  for (let i = 0; i < count; i++) {
    const c = emptyLike(s, s.count);
    for (const name in c.attrs) c.attrs[name].array.set(s.attrs[name].array);
    const p = c.attrs.position.array;
    for (let k = axis; k < p.length; k += 3) p[k] += step * i;
    copies.push(c);
  }
  return concat(...copies);
}

// Walls of an even thickness: an inside surface facing inwards, joined to the outside
// along any open edges. With `openTop` the top is taken off first, making a cup or tray.
export function solidifySoup(s, thickness, openTop = false) {
  if (openTop) {
    const box = boxOf(s), h = box.max.y - box.min.y, p = s.attrs.position.array;
    const keep = [];
    for (let t = 0; t < s.count; t += 3) {
      const a = t * 3;
      const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2];
      const vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const up = ny / (Math.hypot(nx, ny, nz) || 1);
      const high = Math.min(p[a + 1], p[a + 4], p[a + 7]) > box.max.y - h * 0.08;
      if (!(up > 0.85 && high)) keep.push(t);
    }
    if (keep.length * 3 < s.count) {
      const cut = emptyLike(s, keep.length * 3);
      keep.forEach((t, i) => { for (let k = 0; k < 3; k++) copyCorner(cut, i * 3 + k, s, t + k); });
      s = cut;
    }
  }
  const { ids, pos, n } = weld(s);
  const nrm = vertexNormals(ids, pos, n, s.count);
  // even thickness: a point at a corner moves further, so each flat side moves by exactly `thickness`
  const reach = new Float32Array(n).fill(1);
  for (let t = 0; t < s.count; t += 3) {
    const a = ids[t] * 3, b = ids[t + 1] * 3, c = ids[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (l < 1e-12) continue;
    x /= l; y /= l; z /= l;
    for (const v of [ids[t], ids[t + 1], ids[t + 2]]) {
      const d = x * nrm[v * 3] + y * nrm[v * 3 + 1] + z * nrm[v * 3 + 2];
      if (d < reach[v]) reach[v] = d;
    }
  }
  for (let v = 0; v < n; v++) reach[v] = 1 / Math.max(0.35, reach[v]);
  const inner = emptyLike(s, s.count);
  for (let t = 0; t < s.count; t += 3) {
    copyCorner(inner, t, s, t); copyCorner(inner, t + 1, s, t + 2); copyCorner(inner, t + 2, s, t + 1);
  }
  const offset = (soup, c, v) => {
    const p = soup.attrs.position.array;
    const d = thickness * reach[v];
    p[c * 3] -= nrm[v * 3] * d; p[c * 3 + 1] -= nrm[v * 3 + 1] * d; p[c * 3 + 2] -= nrm[v * 3 + 2] * d;
  };
  for (let t = 0; t < s.count; t += 3) { offset(inner, t, ids[t]); offset(inner, t + 1, ids[t + 2]); offset(inner, t + 2, ids[t + 1]); }

  const uses = edgeUse(ids, s.count, n);
  const rims = [];
  for (let t = 0; t < s.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const ca = t + e, cb = t + (e + 1) % 3;
      if (uses.get(edgeKey(ids[ca], ids[cb], n)) === 1) rims.push([ca, cb]);
    }
  }
  const rim = emptyLike(s, rims.length * 6);
  rims.forEach(([ca, cb], i) => {
    const o = i * 6;
    // b, a, a', b'  as two triangles
    copyCorner(rim, o, s, cb); copyCorner(rim, o + 1, s, ca); copyCorner(rim, o + 2, s, ca); offset(rim, o + 2, ids[ca]);
    copyCorner(rim, o + 3, s, cb); copyCorner(rim, o + 4, s, ca); offset(rim, o + 4, ids[ca]); copyCorner(rim, o + 5, s, cb); offset(rim, o + 5, ids[cb]);
  });
  return concat(s, inner, rim);
}

// How much space a closed shape takes up. Negative means it is inside out.
export function soupVolume(s) {
  const p = s.attrs.position.array;
  let v = 0;
  for (let a = 0; a < p.length; a += 9) {
    v += p[a] * (p[a + 4] * p[a + 8] - p[a + 5] * p[a + 7])
      - p[a + 1] * (p[a + 3] * p[a + 8] - p[a + 5] * p[a + 6])
      + p[a + 2] * (p[a + 3] * p[a + 7] - p[a + 4] * p[a + 6]);
  }
  return v / 6;
}

// Edges used by only one triangle: 0 means watertight.
export function openEdges(s) {
  const { ids, n } = weld(s);
  let open = 0;
  for (const c of edgeUse(ids, s.count, n).values()) if (c === 1) open++;
  return open;
}
