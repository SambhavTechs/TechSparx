// Mesh tools and the built-in shape catalog.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

export { ADDITION, SUBTRACTION, INTERSECTION };

export const WELD = 2e-4;             // points closer than this are the same point
export const SEAM = 1e-3;             // widest seam that gets stitched shut
const SCULPT_MAX_TRIS = 40000;
const WALL = 0.15;                    // wall thickness of hollow containers

const UP = new THREE.Vector3(0, 1, 0);

const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal', 'color'];
evaluator.useGroups = false;

/* ------------------------------------------------------------ basics */

export function paintGeometry(geometry, color) {
  const c = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  let attribute = geometry.attributes.color;
  if (!attribute || attribute.count !== count || attribute.itemSize !== 3) {
    attribute = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geometry.setAttribute('color', attribute);
  }
  for (let i = 0; i < count; i++) attribute.setXYZ(i, c.r, c.g, c.b);
  attribute.needsUpdate = true;
  return geometry;
}

// Every shape uses the same layout: non-indexed position + normal + color.
export function standardize(source, color) {
  const g = source.index ? source.toNonIndexed() : source.clone();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
  }
  g.clearGroups();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (color !== undefined || !g.attributes.color) paintGeometry(g, color ?? '#cccccc');
  return g;
}

// Re-center a geometry on its bounding box and return the offset removed.
export function centerGeometry(g) {
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return c;
}

export function csg(geoA, geoB, operation) {
  const a = new Brush(geoA);
  const b = new Brush(geoB);
  a.updateMatrixWorld();
  b.updateMatrixWorld();
  return evaluator.evaluate(a, b, operation).geometry;
}

/* ------------------------------------------------------ mesh repair */

const cellKey = (x, y, z) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);

// Turn a triangle soup into shared points + triangles.
export function weld(geometry) {
  const pos = geometry.attributes.position.array;
  const col = geometry.attributes.color.array;
  const cell = WELD * 4;
  const cells = new Map();
  const points = [];
  const tris = [];
  const colors = [];

  const options = (v) => {
    const s = v / cell, c = Math.floor(s), f = s - c;
    return f < 0.25 ? [c, c - 1] : f > 0.75 ? [c, c + 1] : [c];
  };
  const find = (x, y, z) => {
    const xs = options(x), ys = options(y), zs = options(z);
    for (const cx of xs) {
      for (const cy of ys) {
        for (const cz of zs) {
          const bucket = cells.get(cellKey(cx, cy, cz));
          if (!bucket) continue;
          for (const id of bucket) {
            if (Math.abs(points[id * 3] - x) < WELD && Math.abs(points[id * 3 + 1] - y) < WELD
              && Math.abs(points[id * 3 + 2] - z) < WELD) return id;
          }
        }
      }
    }
    const id = points.length / 3;
    points.push(x, y, z);
    const key = cellKey(xs[0], ys[0], zs[0]);
    const bucket = cells.get(key);
    if (bucket) bucket.push(id); else cells.set(key, [id]);
    return id;
  };

  const count = geometry.attributes.position.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = find(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const b = find(pos[i * 3 + 3], pos[i * 3 + 4], pos[i * 3 + 5]);
    const c = find(pos[i * 3 + 6], pos[i * 3 + 7], pos[i * 3 + 8]);
    if (a === b || b === c || a === c) continue;
    tris.push(a, b, c);
    for (let k = i * 3; k < i * 3 + 9; k++) colors.push(col[k]);
  }
  return { points, tris, colors };
}

const edgeKey = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);

// Edges that are not used equally in both directions mean there is a gap.
export function openEdges(tris) {
  const balance = new Map();
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k], b = tris[t + (k + 1) % 3];
      const key = edgeKey(a, b);
      balance.set(key, (balance.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  const open = [];
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k], b = tris[t + (k + 1) % 3];
      const key = edgeKey(a, b);
      const net = balance.get(key);
      if (net > 0 && a < b) { open.push([t, k]); balance.set(key, net - 1); }
      else if (net < 0 && a > b) { open.push([t, k]); balance.set(key, net + 1); }
    }
  }
  return open;
}

// Flat slivers have no area and only get in the way of stitching.
function removeSlivers(mesh) {
  const { points, tris, colors } = mesh;
  const keptTris = [], keptColors = [];
  const u = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let t = 0; t < tris.length; t += 3) {
    u.fromArray(points, tris[t] * 3);
    v.fromArray(points, tris[t + 1] * 3);
    w.fromArray(points, tris[t + 2] * 3);
    const longest = Math.max(u.distanceTo(v), v.distanceTo(w), w.distanceTo(u));
    const doubleArea = v.sub(u).cross(w.sub(u)).length();
    if (doubleArea / longest < WELD) continue;
    keptTris.push(tris[t], tris[t + 1], tris[t + 2]);
    for (let i = t * 3; i < t * 3 + 9; i++) keptColors.push(colors[i]);
  }
  mesh.tris = keptTris;
  mesh.colors = keptColors;
  return mesh;
}

// Patch any tiny gaps that are left by walking each gap's rim.
function fillGaps(mesh) {
  const { tris, colors } = mesh;
  const next = new Map();
  for (const [t, k] of openEdges(tris)) {
    const a = tris[t + k], b = tris[t + (k + 1) % 3];
    const color = colors.slice((t + k) * 3, (t + k) * 3 + 3);
    if (!next.has(b)) next.set(b, []);
    next.get(b).push({ to: a, color });       // the patch runs the opposite way
  }
  for (const start of next.keys()) {
    while (next.get(start).length) {
      const path = [start];
      let color = null;
      let at = start;
      while (next.get(at)?.length) {
        const step = next.get(at).pop();
        color ??= step.color;
        at = step.to;
        const seen = path.indexOf(at);
        if (seen >= 0) {                       // closed a loop: fill it
          const loop = path.splice(seen);
          path.push(at);
          for (let i = 1; i + 1 < loop.length; i++) {
            tris.push(loop[0], loop[i], loop[i + 1]);
            colors.push(...color, ...color, ...color);
          }
          if (seen === 0) break;
        } else {
          path.push(at);
        }
      }
    }
  }
  return mesh;
}

// Cutting can leave a point sitting in the middle of a neighbor's edge.
// Splitting that neighbor closes the seam, which keeps prints watertight.
export function sealSeams(mesh) {
  const { points, tris, colors } = removeSlivers(mesh);
  for (let pass = 0; pass < 40; pass++) {
    const open = openEdges(tris);
    if (!open.length || open.length > 8000) break;
    const openPoints = new Set();
    for (const [t, k] of open) {
      openPoints.add(tris[t + k]);
      openPoints.add(tris[t + (k + 1) % 3]);
    }
    const candidates = [...openPoints].sort((i, j) => points[i * 3] - points[j * 3]);
    const xs = candidates.map((i) => points[i * 3]);
    const touched = new Set();
    let splits = 0;
    for (const [t, k] of open) {
      if (touched.has(t)) continue;
      const a = tris[t + k], b = tris[t + (k + 1) % 3], c = tris[t + (k + 2) % 3];
      const ax = points[a * 3], ay = points[a * 3 + 1], az = points[a * 3 + 2];
      const dx = points[b * 3] - ax, dy = points[b * 3 + 1] - ay, dz = points[b * 3 + 2] - az;
      const len2 = dx * dx + dy * dy + dz * dz;
      const lo = Math.min(ax, ax + dx) - SEAM, hi = Math.max(ax, ax + dx) + SEAM;
      let start = 0, end = xs.length;
      while (start < end) {
        const mid = (start + end) >> 1;
        if (xs[mid] < lo) start = mid + 1; else end = mid;
      }
      for (let n = start; n < xs.length && xs[n] <= hi; n++) {
        const v = candidates[n];
        if (v === a || v === b || v === c) continue;
        const px = points[v * 3] - ax, py = points[v * 3 + 1] - ay, pz = points[v * 3 + 2] - az;
        const s = (px * dx + py * dy + pz * dz) / len2;
        if (s <= 0 || s >= 1) continue;
        const ex = px - s * dx, ey = py - s * dy, ez = pz - s * dz;
        if (ex * ex + ey * ey + ez * ez > SEAM * SEAM) continue;
        const corner = [0, 1, 2].map((j) => colors.slice((t + (k + j) % 3) * 3, (t + (k + j) % 3) * 3 + 3));
        const mixed = corner[0].map((value, j) => value + (corner[1][j] - value) * s);
        tris[t] = a; tris[t + 1] = v; tris[t + 2] = c;
        [...corner[0], ...mixed, ...corner[2]].forEach((value, j) => { colors[t * 3 + j] = value; });
        tris.push(v, b, c);
        colors.push(...mixed, ...corner[1], ...corner[2]);
        touched.add(t);
        splits++;
        break;
      }
    }
    if (!splits) break;
  }
  return fillGaps(mesh);
}

/* --------------------------------------------------- clay resolution */

// Split long edges so there is enough "clay" to push around.
// The decision is made per edge, so neighbors always stay joined.
export function subdivide(mesh, maxEdge) {
  const points = mesh.points.slice();
  let tris = mesh.tris.slice();
  let colors = mesh.colors.slice();
  const limit2 = maxEdge * maxEdge;
  for (let pass = 0; pass < 10 && tris.length / 3 < SCULPT_MAX_TRIS; pass++) {
    const mids = new Map();
    const midpoint = (a, b) => {
      const key = edgeKey(a, b);
      let m = mids.get(key);
      if (m !== undefined) return m;
      const dx = points[a * 3] - points[b * 3];
      const dy = points[a * 3 + 1] - points[b * 3 + 1];
      const dz = points[a * 3 + 2] - points[b * 3 + 2];
      m = -1;
      if (dx * dx + dy * dy + dz * dz > limit2) {
        m = points.length / 3;
        for (let k = 0; k < 3; k++) points.push((points[a * 3 + k] + points[b * 3 + k]) / 2);
      }
      mids.set(key, m);
      return m;
    };
    const nextTris = [];
    const nextColors = [];
    let split = false;
    for (let t = 0; t < tris.length; t += 3) {
      const v = [0, 1, 2].map((k) => ({ id: tris[t + k], c: colors.slice((t + k) * 3, (t + k) * 3 + 3) }));
      const m = [0, 1, 2].map((k) => {
        const a = v[k], b = v[(k + 1) % 3];
        const id = midpoint(a.id, b.id);
        return id < 0 ? null : { id, c: a.c.map((x, j) => (x + b.c[j]) / 2) };
      });
      const emit = (...corners) => {
        for (const p of corners) { nextTris.push(p.id); nextColors.push(...p.c); }
      };
      const count = m.filter(Boolean).length;
      if (count) split = true;
      if (count === 0) {
        emit(...v);
      } else if (count === 3) {
        emit(v[0], m[0], m[2]);
        emit(m[0], v[1], m[1]);
        emit(m[2], m[1], v[2]);
        emit(m[0], m[1], m[2]);
      } else if (count === 1) {
        const k = m.findIndex(Boolean);
        emit(v[k], m[k], v[(k + 2) % 3]);
        emit(m[k], v[(k + 1) % 3], v[(k + 2) % 3]);
      } else {
        // Rotate so that the unsplit edge is the third one (c to a).
        const k = (m.findIndex((x) => !x) + 1) % 3;
        const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
        const ab = m[k], bc = m[(k + 1) % 3];
        emit(ab, b, bc);
        emit(a, ab, bc);
        emit(a, bc, c);
      }
    }
    tris = nextTris;
    colors = nextColors;
    if (!split) break;
  }
  return { points, tris, colors };
}

// Smooth shading on curves, crisp shading on sharp corners.
export function writeNormals(points, tris, pointFaces, positions, normals) {
  const faceCount = tris.length / 3;
  const raw = new Float32Array(faceCount * 3);   // area weighted
  const unit = new Float32Array(faceCount * 3);
  for (let f = 0; f < faceCount; f++) {
    const a = tris[f * 3] * 3, b = tris[f * 3 + 1] * 3, c = tris[f * 3 + 2] * 3;
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    raw[f * 3] = nx; raw[f * 3 + 1] = ny; raw[f * 3 + 2] = nz;
    unit[f * 3] = nx / len; unit[f * 3 + 1] = ny / len; unit[f * 3 + 2] = nz / len;
  }
  const blend = (p, f) => {
    let nx = 0, ny = 0, nz = 0;
    for (const g of pointFaces[p]) {
      const dot = unit[f * 3] * unit[g * 3] + unit[f * 3 + 1] * unit[g * 3 + 1] + unit[f * 3 + 2] * unit[g * 3 + 2];
      if (dot > 0.65) { nx += raw[g * 3]; ny += raw[g * 3 + 1]; nz += raw[g * 3 + 2]; }
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  };
  // Mesh repair can fan thousands of faces out of one point. Faces there that
  // point the same way share one answer, which keeps this from crawling.
  const busy = new Map();
  for (let i = 0; i < tris.length; i++) {
    const p = tris[i], f = (i / 3) | 0;
    let normal;
    if (pointFaces[p].length > 32) {
      const key = `${p},${Math.round(unit[f * 3] * 200)},${Math.round(unit[f * 3 + 1] * 200)},${Math.round(unit[f * 3 + 2] * 200)}`;
      normal = busy.get(key);
      if (!normal) busy.set(key, normal = blend(p, f));
    } else {
      normal = blend(p, f);
    }
    normals[i * 3] = normal[0]; normals[i * 3 + 1] = normal[1]; normals[i * 3 + 2] = normal[2];
    positions[i * 3] = points[p * 3];
    positions[i * 3 + 1] = points[p * 3 + 1];
    positions[i * 3 + 2] = points[p * 3 + 2];
  }
}

export function connectivity(points, tris) {
  const count = points.length / 3;
  const pointFaces = Array.from({ length: count }, () => []);
  const neighborSets = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k], b = tris[t + (k + 1) % 3];
      pointFaces[a].push(t / 3);
      neighborSets[a].add(b);
      neighborSets[b].add(a);
    }
  }
  return { pointFaces, neighbors: neighborSets.map((s) => [...s]) };
}

export function buildGeometry(mesh, pointFaces = connectivity(mesh.points, mesh.tris).pointFaces) {
  const positions = new Float32Array(mesh.tris.length * 3);
  const normals = new Float32Array(mesh.tris.length * 3);
  writeNormals(mesh.points, mesh.tris, pointFaces, positions, normals);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(mesh.colors), 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// Repair, shade and center a finished solid.
export function tidy(geometry) {
  const g = buildGeometry(sealSeams(weld(geometry)));
  centerGeometry(g);
  return g;
}

/* --------------------------------------------------------- builders */

export const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (rt, rb, h, x = 0, y = 0, z = 0, seg = 64) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);

// Fuse several parts into one solid so tools and printing work cleanly.
export function fuse(parts, color) {
  let result = standardize(parts[0], color);
  for (const part of parts.slice(1)) result = csg(result, standardize(part, color), ADDITION);
  return result;
}

const carve = (solid, hole, color) => csg(standardize(solid, color), standardize(hole, color), SUBTRACTION);

const capsule = (w, h, d) => new THREE.CapsuleGeometry(0.5, 1, 16, 56).scale(w, h / 2, d);

// Shapes that are rebuilt when resized, so their walls keep the same thickness.
export const PARAMETRIC = {
  openBox([w, h, d], color) {
    const t = Math.min(WALL, w / 4, h / 4, d / 4);
    return tidy(carve(box(w, h, d), box(w - 2 * t, h, d - 2 * t, 0, t, 0), color));
  },
  room([w, h, d], color) {
    const t = Math.min(0.2, w / 5, h / 5, d / 5);
    return tidy(fuse([
      box(w, t, d, 0, -h / 2 + t / 2, 0),
      box(w, h - t / 2, t, 0, t / 4, -d / 2 + t / 2),
      box(t, h - t / 2, d - t / 2, -w / 2 + t / 2, t / 4, t / 4),
      box(t, h - t / 2, d - t / 2, w / 2 - t / 2, t / 4, t / 4),
    ], color));
  },
  cup([w, h, d], color) {
    const t = Math.min(WALL, w / 4, h / 4, d / 4);
    const outer = cyl(0.5, 0.5, 1).scale(w, h, d);
    const inner = cyl(0.5, 0.5, 1).scale(w - 2 * t, h, d - 2 * t).translate(0, t, 0);
    return tidy(carve(outer, inner, color));
  },
  pipe([w, h, d], color) {
    const t = Math.min(WALL, w / 4, d / 4);
    const outer = cyl(0.5, 0.5, 1).scale(w, h, d);
    const inner = cyl(0.5, 0.5, 1).scale(w - 2 * t, h * 1.4, d - 2 * t);
    return tidy(carve(outer, inner, color));
  },
  hollowCapsule([w, h, d], color) {
    const t = Math.min(WALL, w / 5, h / 5, d / 5);
    return tidy(carve(capsule(w, h, d), capsule(w - 2 * t, h - 2 * t, d - 2 * t), color));
  },
};

const solid = (make, color) => () => tidy(standardize(make(), color));

function parametricItem(name, kind, size, color, tip) {
  return {
    name, tip,
    make: () => PARAMETRIC[kind](size, color),
    extra: () => ({ param: { kind, size: [...size], color } }),
  };
}

function item(name, make, tip, extra = {}) {
  return { name, make, tip, extra: () => ({ ...extra }) };
}

function wedge() {
  const s = new THREE.Shape([new THREE.Vector2(-1, 0), new THREE.Vector2(1, 0), new THREE.Vector2(-1, 1.4)]);
  return new THREE.ExtrudeGeometry(s, { depth: 2, bevelEnabled: false });
}

function stairs() {
  return fuse([0, 1, 2, 3].map((i) => box(0.6, 0.45 * (i + 1), 2, i * 0.6, 0.225 * (i + 1), 0)), '#8d99ae');
}

function cableCurve() {
  const points = [];
  for (let i = 0; i <= 8; i++) points.push(new THREE.Vector3(i * 0.65 - 2.6, 0, Math.sin(i * 0.9) * 0.45));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 110, 0.12, 14, false);
}

function drinkingGlass() {
  const profile = [[0, 0], [0.55, 0], [0.75, 2], [0.65, 2], [0.47, 0.2], [0, 0.2]].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, 72);
}

function wallCharger() {
  const body = fuse([box(1.4, 1.4, 1), box(0.14, 0.5, 0.55, -0.3, 0.9, 0), box(0.14, 0.5, 0.55, 0.3, 0.9, 0)], '#e9ecf2');
  return csg(body, standardize(box(0.55, 0.3, 0.24, 0, -0.7, 0), '#3d405b'), SUBTRACTION);
}

function table() {
  const legs = [[-1, -0.6], [1, -0.6], [-1, 0.6], [1, 0.6]].map(([x, z]) => box(0.25, 1.45, 0.25, x * 1.2, 0.72, z));
  return fuse([box(3, 0.22, 1.9, 0, 1.52, 0), ...legs], '#c68642');
}

function chair() {
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(0.18, 0.95, 0.18, x * 0.5, 0.47, z * 0.5));
  return fuse([box(1.25, 0.2, 1.25, 0, 1, 0), box(1.25, 1.05, 0.18, 0, 1.55, -0.53), ...legs], '#2ec4b6');
}

export const SHAPE_GROUPS = [
  {
    id: 'basic', title: 'Basic Shapes', items: [
      item('Box', solid(() => new RoundedBoxGeometry(2, 2, 2, 3, 0.08), '#5b7cfa'), 'Adds a square block.'),
      item('Ball', solid(() => new THREE.SphereGeometry(1, 64, 48), '#ef476f'), 'Adds a round ball.'),
      item('Cylinder', solid(() => cyl(1, 1, 2), '#19b87a'), 'Adds a round can shape.'),
      item('Cone', solid(() => cyl(0, 1, 2), '#ff9f1c'), 'Adds a pointy cone.'),
      item('Capsule', solid(() => new THREE.CapsuleGeometry(0.65, 1.2, 16, 56), '#9b5de5'), 'Adds a solid pill shape.'),
      item('Dome', () => tidy(carve(new THREE.SphereGeometry(1.2, 64, 40), box(3, 2, 3, 0, -1, 0), '#2ec4b6')), 'Adds half of a ball.'),
      item('Donut', solid(() => new THREE.TorusGeometry(0.75, 0.32, 32, 96).rotateX(Math.PI / 2), '#ff77c8'), 'Adds a ring with a hole in the middle.'),
      item('Pyramid', solid(() => cyl(0, 1.4, 2, 0, 0, 0, 4).rotateY(Math.PI / 4), '#ffd23f'), 'Adds a pyramid with a square bottom.'),
      item('Hexagon', solid(() => cyl(1.1, 1.1, 1.2, 0, 0, 0, 6), '#4cc9f0'), 'Adds a six-sided block.'),
      item('Ramp', solid(wedge, '#f77f00'), 'Adds a sloped ramp.'),
    ],
  },
  {
    id: 'build', title: 'Containers & Building', items: [
      parametricItem('Open Box', 'openBox', [3, 2, 2.4], '#6c8ebf', 'Adds a box that is empty inside with an open top.'),
      parametricItem('Round Container', 'cup', [2.2, 2.4, 2.2], '#52b69a', 'Adds a round tub that is empty inside.'),
      parametricItem('Pipe', 'pipe', [1.6, 3, 1.6], '#adb5bd', 'Adds a tube that is open at both ends.'),
      parametricItem('Hollow Capsule', 'hollowCapsule', [1.8, 3, 1.8], '#b388eb', 'Adds a pill shape that is empty inside.'),
      parametricItem('Room', 'room', [5, 3, 4], '#d9cbb6', 'Adds a floor with three walls for room models.'),
      item('Panel / Slab', solid(() => box(4, 0.2, 3), '#b08968'), 'Adds a flat board you can resize and put things on.', { kind: 'panel' }),
      item('Wall', solid(() => box(4, 2.6, 0.25), '#cbc0d3'), 'Adds a standing wall.'),
      item('Glass Pane', solid(() => box(2, 2, 0.1), '#a8e6ff'), 'Adds see-through glass that can fit itself into a cut gap.', { kind: 'panel', opacity: 0.35 }),
      item('Stairs', () => tidy(stairs()), 'Adds a set of steps.'),
    ],
  },
  {
    id: 'flex', title: 'Wiggly Things', items: [
      item('Paper Sheet', solid(() => new THREE.BoxGeometry(3, 0.04, 2.2, 36, 1, 26), '#f4f4f6'), 'Adds paper that flutters when moved.', { jiggle: 'sheet' }),
      item('Cloth', solid(() => new THREE.BoxGeometry(3, 0.08, 3, 34, 1, 34), '#e56b6f'), 'Adds fabric that ripples when moved.', { jiggle: 'sheet' }),
      item('Cable', solid(cableCurve, '#343a40'), 'Adds a bendy cable that wobbles when moved.', { jiggle: 'cable' }),
      item('Jelly Block', solid(() => new RoundedBoxGeometry(2, 1.6, 2, 8, 0.4), '#80ed99'), 'Adds a squishy block that wobbles.', { jiggle: 'jelly', opacity: 0.8 }),
    ],
  },
  {
    id: 'props', title: 'Ready-Made', items: [
      item('Drinking Glass', solid(drinkingGlass, '#9fd8f5'), 'Adds a see-through drinking glass.', { opacity: 0.55 }),
      item('Wall Charger', () => tidy(wallCharger()), 'Adds a phone charger plug.'),
      item('Table', () => tidy(table()), 'Adds a table with four legs.'),
      item('Chair', () => tidy(chair()), 'Adds a chair with a back rest.'),
    ],
  },
];

export { UP };
