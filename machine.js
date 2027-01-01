// Machine parts that are rebuilt from a few plain settings.

import * as THREE from 'three';
import { standardize, tidy, fuse, box, csg, SUBTRACTION } from './geometry.js';

export const GEAR_MODULE = 0.15;      // every gear uses the same tooth size, so any two mesh

const TAU = Math.PI * 2;

/* ------------------------------------------------------------ helpers */

function circle(x, y, r, segments = 36) {
  const path = new THREE.Path();
  for (let i = 0; i <= segments; i++) {
    const a = -(i % segments) / segments * TAU;
    if (i) path.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else path.moveTo(x + r, y);
  }
  return path;
}

function polygon(points) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

const disc = (r, segments = 64) => polygon(Array.from({ length: segments }, (_, i) => {
  const a = i / segments * TAU;
  return [Math.cos(a) * r, Math.sin(a) * r];
}));

// A flat outline given thickness, lying on the floor.
function slab(shape, thickness, bevel = true) {
  // A small bevel inside the outline, so edges catch the light; the total thickness stays the same.
  // Pieces that are fused at a corner skip it: two bevels meeting there make thousands of slivers.
  // bevel can also be the largest size that is safe for this outline, for a wider machined edge.
  const b = bevel === true ? Math.min(0.035, thickness * 0.12) : bevel ? Math.min(bevel, thickness * 0.18) : 0;
  if (!b) return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 16 }).rotateX(-Math.PI / 2).translate(0, -thickness / 2, 0);
  return new THREE.ExtrudeGeometry(shape, { depth: thickness - 2 * b, curveSegments: 16, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2 })
    .rotateX(-Math.PI / 2)
    .translate(0, -thickness / 2 + b, 0);
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

// A solid made by spinning a closed [radius, height] outline.
function spun(profile, segments = 64) {
  const points = [...profile, profile[0]].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(points, segments);
}

// A round tube along a curve, with both ends closed.
function cappedTube(curve, steps, radius, sides) {
  const tube = new THREE.TubeGeometry(curve, steps, radius, sides, false).toNonIndexed();
  const source = new THREE.TubeGeometry(curve, steps, radius, sides, false).attributes.position;
  const positions = Array.from(tube.attributes.position.array);
  const point = (ring, j) => new THREE.Vector3().fromBufferAttribute(source, ring * (sides + 1) + j);
  for (const [ring, t, flip] of [[0, 0, false], [steps, 1, true]]) {
    const center = curve.getPointAt(t);
    for (let j = 0; j < sides; j++) {
      const a = point(ring, j), b = point(ring, j + 1);
      const corners = flip ? [center, b, a] : [center, a, b];
      for (const c of corners) positions.push(c.x, c.y, c.z);
    }
  }
  tube.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

// Half an outline, from the middle outward on the underside, mirrored to make the whole of it.
const bothSides = (half) => [...half, ...half.map((at) => (s) => { const [r, y] = at(s); return [r, -y]; }).reverse()];
const edgeOf = (thickness) => Math.min(0.045, thickness * 0.15);      // the turned edge on gears

const plain = (geometry, color) => tidy(standardize(geometry, color));

/* -------------------------------------------------------------- parts */

const setting = (key, label, min, max, step, value, unit = 'cm') => ({ key, label, min, max, step, value, unit });
const fit = (value, limit) => Math.min(value, limit);

/* -------------------------------------------------------------- gears */

// Every gear shares one tooth size and the standard 20 degree tooth angle, so
// any two of them can mesh. The tooth sides are true involute curves.
const PRESSURE = Math.PI / 9;
const involute = (a) => Math.tan(a) - a;
const polar = (angle, r) => [Math.cos(angle) * r, Math.sin(angle) * r];

export function gearDims(teeth) {
  const pitch = GEAR_MODULE * teeth / 2;
  return {
    pitch, base: pitch * Math.cos(PRESSURE), tip: pitch + GEAR_MODULE, root: Math.max(pitch - 1.25 * GEAR_MODULE, 0.04),
  };
}

// Half the width of a tooth, as an angle, at radius r.
function toothAngle(teeth, r) {
  const { base } = gearDims(teeth);
  const alpha = Math.acos(Math.min(1, base / Math.max(r, base)));
  return Math.PI / (2 * teeth) + involute(PRESSURE) - involute(alpha) - 0.03 / teeth;   // a little play
}

const ramp = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));

// The tooth outline as {a, r} points in turning order. Teeth are centered on
// angles i * step. They point outward, or inward for a ring gear.
function gearOutline(teeth, internal = false) {
  const { pitch, tip, root } = gearDims(teeth);
  const step = TAU / teeth;
  const top = internal ? pitch - GEAR_MODULE : tip;
  const bottom = internal ? pitch + 1.25 * GEAR_MODULE : root;
  const half = internal
    ? (r) => Math.PI / (2 * teeth) + (r - pitch) * Math.tan(PRESSURE) / r - 0.03 / teeth
    : (r) => toothAngle(teeth, r);
  const points = [];
  for (let i = 0; i < teeth; i++) {
    const c = i * step;
    for (const r of ramp(bottom, top, 6)) points.push({ a: c - half(r), r });
    points.push({ a: c, r: top });
    for (const r of ramp(top, bottom, 6)) points.push({ a: c + half(r), r });
    const a0 = c + half(bottom), a1 = c + step - half(bottom);
    for (const f of [0.25, 0.5, 0.75]) points.push({ a: a0 + (a1 - a0) * f, r: bottom });
  }
  return points;
}

function pathFrom(points) {
  const path = new THREE.Path();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  return path;
}

// Radius of a round hole with a small key slot at the top, like a real shaft bore.
function boreRadius(radius, a) {
  if (radius < 0.12) return radius;
  const key = Math.min(radius * 0.32, 0.14), depth = Math.min(radius * 0.28, 0.1);
  const slot = Math.cos(a - Math.PI / 2) > 0 && Math.abs(Math.sin(a - Math.PI / 2) * radius) < key / 2;
  return radius + (slot ? depth : 0);
}

// Where a ray from the middle at angle `a` leaves an outline.
function radiusAt(outline, a) {
  const n = outline.length, first = outline[0].a;
  const turn = ((a - first) % TAU + TAU) % TAU + first;
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (outline[mid].a <= turn) lo = mid; else hi = mid - 1;
  }
  const p = outline[lo], q = outline[(lo + 1) % n];
  const qa = lo + 1 < n ? q.a : q.a + TAU;
  if (qa - p.a < 1e-9) return p.r;
  const [ax, ay] = polar(p.a, p.r), [bx, by] = polar(qa, q.r);
  const dx = Math.cos(turn), dy = Math.sin(turn);
  const cross = (ux, uy, vx, vy) => ux * vy - uy * vx;
  const s = -cross(ax, ay, dx, dy) / (cross(bx - ax, by - ay, dx, dy) || 1e-9);
  const k = Math.min(1, Math.max(0, s));
  return Math.hypot(ax + (bx - ax) * k, ay + (by - ay) * k);
}

// A closed solid built round the middle: each sample is an angle, and each
// profile step gives a [radius, height] there. Watertight, and quick to make.
function loft(samples, profile) {
  const rings = samples.map((s) => profile.map((at) => {
    const [r, y] = at(s);
    return [r * Math.cos(s.a), y, -r * Math.sin(s.a)];
  }));
  const out = [];
  const n = samples.length, m = profile.length;
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    for (let i = 0; i < m; i++) {
      const l = (i + 1) % m;
      out.push(rings[j][i], rings[k][i], rings[k][l], rings[j][i], rings[k][l], rings[j][l]);
    }
  }
  let volume = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < out.length; i += 3) {
    a.fromArray(out[i]); b.fromArray(out[i + 1]); c.fromArray(out[i + 2]);
    volume += a.dot(b.cross(c));
  }
  const flat = [];
  for (let i = 0; i < out.length; i += 3) {
    const tri = volume < 0 ? [out[i], out[i + 2], out[i + 1]] : [out[i], out[i + 1], out[i + 2]];
    tri.forEach((v) => flat.push(...v));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  g.computeVertexNormals();
  return g;
}

function spurGear({ teeth, thickness, bore, hub = 0 }, color) {
  const { root } = gearDims(teeth);
  const hole = Math.min(bore, root * 1.2) / 2;
  const hubR = Math.max(hole * 1.7, root * 0.3);
  const raised = hub > 0.02 && hole > 0.05 && hubR < root - 0.06;
  const t = thickness / 2, h = (thickness + (raised ? hub : 0)) / 2;
  const inner = (s) => (hole > 0.03 ? boreRadius(hole, s.a) : 0);
  const samples = gearOutline(teeth);
  // turned edges on the teeth, the hub and the bore; the middle of every tooth keeps its exact size, so gears still mesh
  const c = edgeOf(thickness), k = hole > 0.03 ? Math.min(c, hole * 0.12) : 0, e = Math.min(c, hole * 0.2, (h - t) * 0.4);
  const profile = bothSides([
    ...(k ? [(s) => [inner(s), k - h]] : []), (s) => [inner(s) + k, -h],
    ...(raised ? [() => [hubR - e, -h], () => [hubR, e - h], () => [hubR, -t]] : []),
    (s) => [s.r - c, -t], (s) => [s.r, c - t],
  ]);
  return tidy(standardize(loft(samples, profile), color));
}

// With lightening holes the plate is not round any more, so it is extruded flat.
function drilledGear({ teeth, thickness, bore, spokes }, color) {
  const { root } = gearDims(teeth);
  const shape = polygon(gearOutline(teeth).map(({ a, r }) => polar(a, r)));
  const hole = Math.min(bore, root * 1.2) / 2;
  const hubR = Math.max(hole * 1.7, root * 0.3);
  if (hole > 0.03) shape.holes.push(pathFrom(Array.from({ length: 40 }, (_, i) => polar(i / 40 * TAU, boreRadius(hole, i / 40 * TAU)))));
  const room = root - 0.09 - hubR;
  if (room > 0.2) {
    const middle = hubR + room / 2, size = room / 2 * 0.82;
    for (let i = 0; i < spokes; i++) shape.holes.push(circle(...polar((i + 0.5) / spokes * TAU, middle), size, 20));
  }
  return plain(slab(shape, thickness), color);
}

// A big gear with a smaller one stacked on the same shaft, as one solid.
function doubleGear({ teeth, small, thickness, bore }, color) {
  const rootBig = gearDims(teeth).root;
  const little = Math.max(8, Math.min(small, teeth - 6));
  const big = gearOutline(teeth), lit = gearOutline(little);
  const hole = Math.min(bore, gearDims(little).root * 1.2) / 2;
  const samples = [
    ...big.map(({ a, r }) => ({ a, big: r, little: radiusAt(lit, a) })),
    ...lit.map(({ a, r }) => ({ a, little: r, big: radiusAt(big, a) })),
  ].sort((u, v) => u.a - v.a);
  const first = samples[0].a;
  samples.forEach((s) => { s.a = ((s.a - first) % TAU + TAU) % TAU + first; });
  const inner = (s) => (hole > 0.03 ? boreRadius(hole, s.a) : 0);
  const t = thickness, c = edgeOf(t), k = hole > 0.03 ? Math.min(c, hole * 0.12) : 0;
  void rootBig;
  return tidy(standardize(loft(samples, [
    ...(k ? [(s) => [inner(s), k - t]] : []), (s) => [inner(s) + k, -t], (s) => [s.big - c, -t], (s) => [s.big, c - t], (s) => [s.big, -c], (s) => [s.big - c, 0], (s) => [s.little, 0],
    (s) => [s.little, t - c], (s) => [s.little - c, t], (s) => [inner(s) + k, t], ...(k ? [(s) => [inner(s), t - k]] : []),
  ]), color));
}

export const PARTS = {
  gear: {
    name: 'Spur Gear', color: '#ffb703', tip: 'Adds a gear. Drag two gears close and their teeth lock together.',
    settings: [
      setting('teeth', 'Teeth', 8, 60, 1, 16, ''),
      setting('thickness', 'Thickness', 0.1, 2, 0.05, 0.4),
      setting('bore', 'Center hole', 0, 2, 0.05, 0.5),
      setting('hub', 'Raised hub', 0, 1, 0.05, 0.2),
      setting('spokes', 'Lightening holes', 0, 8, 1, 0, ''),
    ],
    make(values, color) {
      return values.spokes >= 3 ? drilledGear(values, color) : spurGear(values, color);
    },
  },

  compound: {
    name: 'Double Gear', color: '#fb8500', tip: 'Adds a big and a small gear on one shaft, for gear trains.',
    settings: [
      setting('teeth', 'Big gear teeth', 14, 48, 1, 24, ''),
      setting('small', 'Small gear teeth', 8, 30, 1, 12, ''),
      setting('thickness', 'Thickness of each', 0.1, 1.5, 0.05, 0.3),
      setting('bore', 'Center hole', 0, 2, 0.05, 0.5),
    ],
    make: doubleGear,
  },

  rack: {
    name: 'Gear Rack', color: '#ffd166', tip: 'Adds a straight gear bar. Gears push it along as they turn.',
    settings: [
      setting('teeth', 'Teeth', 3, 30, 1, 10, ''),
      setting('thickness', 'Thickness', 0.1, 2, 0.05, 0.4),
      setting('depth', 'Bar depth', 0.3, 2, 0.05, 0.6),
    ],
    make({ teeth, thickness, depth }, color) {
      const p = Math.PI * GEAR_MODULE, m = GEAR_MODULE, length = teeth * p;
      const half = (y) => p / 4 - y * Math.tan(PRESSURE) - 0.006;
      const points = [[0, -1.25 * m - depth], [length, -1.25 * m - depth]];
      for (let i = teeth - 1; i >= 0; i--) {
        const c = (i + 0.5) * p;
        points.push([c + half(-1.25 * m), -1.25 * m], [c + half(m), m], [c - half(m), m], [c - half(-1.25 * m), -1.25 * m]);
      }
      return plain(slab(polygon(points), thickness), color);
    },
  },

  ring: {
    name: 'Ring Gear', color: '#e9c46a', tip: 'Adds a gear with its teeth on the inside. Small gears turn inside it.',
    settings: [
      setting('teeth', 'Teeth', 24, 72, 1, 36, ''),
      setting('thickness', 'Thickness', 0.1, 2, 0.05, 0.4),
      setting('rim', 'Rim width', 0.2, 1.5, 0.05, 0.5),
    ],
    make({ teeth, thickness, rim }, color) {
      const outer = gearDims(teeth).pitch + 1.25 * GEAR_MODULE + rim;
      const t = thickness / 2, c = edgeOf(thickness);
      return tidy(standardize(loft(gearOutline(teeth, true), bothSides([
        (s) => [s.r, c - t], (s) => [s.r + c, -t], () => [outer - c, -t], () => [outer, c - t],
      ])), color));
    },
  },
  bolt: {
    name: 'Bolt', color: '#adb5bd', tip: 'Adds a bolt with a six-sided head.',
    settings: [
      setting('width', 'Shaft width', 0.2, 2, 0.05, 0.6),
      setting('length', 'Shaft length', 0.4, 8, 0.1, 2),
    ],
    make({ width, length }, color) {
      const r = width / 2;
      const deep = Math.min(0.08, r * 0.22);
      const pitch = Math.max(0.14, width * 0.28);
      const threads = Math.max(1, Math.floor(length * 0.75 / pitch));
      const lead = Math.min(pitch * 0.3, (r - deep) * 0.35);          // the pointed end that finds the hole
      const profile = [[0, 0], [r - deep - lead, 0], [r - deep, lead]];
      for (let i = 0; i < threads; i++) {
        profile.push([r, (i + 0.35) * pitch], [r, (i + 0.6) * pitch], [r - deep, (i + 0.95) * pitch]);
      }
      profile.push([r, threads * pitch + 0.02], [r, length + 0.05], [0, length + 0.05]);
      const shaft = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40);
      const headHeight = Math.max(0.2, width * 0.65);
      const head = slab(disc(width * 0.9, 6), headHeight, Math.min(0.09, width * 0.12)).translate(0, length + headHeight / 2, 0);
      return tidy(fuse([shaft, head], color));
    },
  },

  nut: {
    name: 'Hex Nut', color: '#8d99ae', tip: 'Adds a six-sided nut.',
    settings: [
      setting('hole', 'Hole width', 0.2, 2, 0.05, 0.6),
      setting('thickness', 'Thickness', 0.1, 2, 0.05, 0.5),
    ],
    make({ hole, thickness }, color) {
      const shape = disc(hole * 0.95, 6);
      shape.holes.push(circle(0, 0, hole / 2));
      return plain(slab(shape, thickness, Math.min(0.08, hole * 0.1)), color);
    },
  },

  washer: {
    name: 'Washer', color: '#ced4da', tip: 'Adds a thin flat ring.',
    settings: [
      setting('outer', 'Outside width', 0.4, 6, 0.05, 1.4),
      setting('inner', 'Hole width', 0.1, 5.6, 0.05, 0.65),
      setting('thickness', 'Thickness', 0.05, 1, 0.05, 0.15),
    ],
    make({ outer, inner, thickness }, color) {
      const shape = disc(outer / 2);
      shape.holes.push(circle(0, 0, fit(inner, outer - 0.1) / 2, 48));
      return plain(slab(shape, thickness, Math.min(0.06, (outer - fit(inner, outer - 0.1)) * 0.15)), color);
    },
  },

  spacer: {
    name: 'Spacer Tube', color: '#4cc9f0', tip: 'Adds a short tube that holds parts apart.',
    settings: [
      setting('outer', 'Outside width', 0.3, 4, 0.05, 1),
      setting('inner', 'Hole width', 0.1, 3.8, 0.05, 0.6),
      setting('length', 'Length', 0.2, 8, 0.1, 1.2),
    ],
    make({ outer, inner, length }, color) {
      const shape = disc(outer / 2);
      shape.holes.push(circle(0, 0, fit(inner, outer - 0.1) / 2, 48));
      return plain(slab(shape, length, Math.min(0.06, (outer - fit(inner, outer - 0.1)) * 0.15)), color);
    },
  },

  axle: {
    name: 'Axle Rod', color: '#6c757d', tip: 'Adds a long rod that gears and wheels turn on.',
    settings: [
      setting('width', 'Width', 0.1, 2, 0.05, 0.5),
      setting('length', 'Length', 0.5, 16, 0.1, 5),
    ],
    make({ width, length }, color) {
      const r = width / 2, c = Math.min(0.08, r * 0.3), h = length / 2;
      const rod = new THREE.LatheGeometry(
        [[0, -h], [r - c, -h], [r, -h + c], [r, h - c], [r - c, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
      return plain(rod.rotateZ(Math.PI / 2), color);
    },
  },

  bearing: {
    name: 'Ball Bearing', color: '#adb5bd', tip: 'Adds a ring of steel balls between two bands.',
    settings: [
      setting('outer', 'Outside width', 1.2, 6, 0.1, 2.6),
      setting('bore', 'Center hole', 0.2, 4, 0.1, 0.8),
      setting('thickness', 'Thickness', 0.3, 2, 0.05, 0.7),
    ],
    make({ outer, bore, thickness }, color) {
      const R = outer / 2;
      const r = fit(bore, outer - 0.8) / 2;
      const gap = R - r;
      const band = gap * 0.26;
      const h = thickness / 2;
      const c = Math.min(0.06, band * 0.25, h * 0.25);                // rounded lips on both races
      const ring = (a, b) => spun([[a, c - h], [a + c, -h], [b - c, -h], [b, c - h], [b, h - c], [b - c, h], [a + c, h], [a, h - c]]);
      const web = spun([[r + band * 0.7, -h * 0.25], [R - band * 0.7, -h * 0.25], [R - band * 0.7, h * 0.25], [r + band * 0.7, h * 0.25]]);
      const middle = (R + r) / 2;
      const ball = Math.min(gap / 2 - band * 0.8, h * 0.95);
      const count = Math.max(5, Math.min(14, Math.floor(TAU * middle / (ball * 2.4))));
      const balls = Array.from({ length: count }, (_, i) => {
        const a = i / count * TAU;
        return new THREE.SphereGeometry(ball, 20, 14).translate(Math.cos(a) * middle, 0, Math.sin(a) * middle);
      });
      return tidy(fuse([ring(r, r + band), ring(R - band, R), web, ...balls], color));
    },
  },

  pulley: {
    name: 'Pulley', color: '#e76f51', tip: 'Adds a grooved wheel for a belt or string.',
    settings: [
      setting('outer', 'Width', 0.8, 8, 0.1, 2.4),
      setting('thickness', 'Thickness', 0.3, 2, 0.05, 0.7),
      setting('bore', 'Center hole', 0.1, 2, 0.05, 0.5),
    ],
    make({ outer, thickness, bore }, color) {
      const R = outer / 2, h = thickness / 2;
      const r = fit(bore, outer * 0.4) / 2;
      const groove = Math.min(thickness * 0.45, (R - r) * 0.4);
      const c = Math.min(0.06, h * 0.12, (R - r) * 0.1);
      return plain(spun([[r, c - h], [r + c, -h], [R - c, -h], [R, c - h], [R, -h * 0.65], [R - groove, 0], [R, h * 0.65], [R, h - c], [R - c, h], [r + c, h], [r, h - c]]), color);
    },
  },

  wheel: {
    name: 'Wheel', color: '#2b2d42', tip: 'Adds a wheel with a tire and a hub.',
    settings: [
      setting('outer', 'Width', 0.8, 8, 0.1, 2.4),
      setting('thickness', 'Tire thickness', 0.3, 3, 0.05, 0.8),
      setting('bore', 'Axle hole', 0.1, 1.5, 0.05, 0.5),
    ],
    make({ outer, thickness, bore }, color) {
      const R = outer / 2, h = thickness / 2;
      const rim = R * 0.68;
      const r = fit(bore, rim) / 2;
      const soft = Math.min(h * 0.55, (R - rim) * 0.55);
      const boss = r + rim * 0.24;
      // One outline from the axle hole to the tire, spun round.
      const body = standardize(spun([
        [r, -h * 0.9], [boss, -h * 0.9], [boss, -h * 0.55], [rim, -h * 0.55], [rim, -h],
        [R - soft, -h], [R, -h + soft], [R, h - soft], [R - soft, h],
        [rim, h], [rim, h * 0.55], [boss, h * 0.55], [boss, h * 0.9], [r, h * 0.9],
      ]), color);
      // Everything inside the tire is painted as the hub.
      const p = body.attributes.position, c = body.attributes.color, light = new THREE.Color('#d9dde6');
      for (let i = 0; i < p.count; i += 3) {
        if ([0, 1, 2].some((k) => Math.hypot(p.getX(i + k), p.getZ(i + k)) > rim + 1e-3)) continue;
        for (let k = 0; k < 3; k++) c.setXYZ(i + k, light.r, light.g, light.b);
      }
      return tidy(body.rotateX(Math.PI / 2));
    },
  },
  flange: {
    name: 'Flange', color: '#457b9d', tip: 'Adds a round mounting disc with bolt holes.',
    settings: [
      setting('outer', 'Width', 1.5, 8, 0.1, 3),
      setting('bore', 'Center hole', 0.2, 3, 0.05, 0.8),
      setting('holes', 'Bolt holes', 3, 12, 1, 6, ''),
      setting('thickness', 'Thickness', 0.15, 1.5, 0.05, 0.35),
    ],
    make({ outer, bore, holes, thickness }, color) {
      const R = outer / 2;
      const r = fit(bore, outer * 0.45) / 2;
      const ring = R * 0.76;
      const drill = Math.min(R * 0.11, Math.PI * ring / holes * 0.6);
      const plate = disc(R);
      plate.holes.push(circle(0, 0, r, 48));
      for (let i = 0; i < holes; i++) {
        const a = i / holes * TAU;
        plate.holes.push(circle(Math.cos(a) * ring, Math.sin(a) * ring, drill, 24));
      }
      const neck = disc(Math.min(r + R * 0.2, ring - drill - 0.03));
      neck.holes.push(circle(0, 0, r, 48));
      return tidy(fuse([slab(plate, thickness, Math.min(0.06, R * 0.04)), slab(neck, thickness * 1.8).translate(0, thickness * 1.2, 0)], color));
    },
  },

  plate: {
    name: 'Mounting Plate', color: '#90be6d', tip: 'Adds a flat plate with a grid of screw holes.',
    settings: [
      setting('width', 'Width', 1, 14, 0.25, 4),
      setting('depth', 'Depth', 1, 14, 0.25, 3),
      setting('columns', 'Holes across', 1, 12, 1, 4, ''),
      setting('rows', 'Holes deep', 1, 12, 1, 3, ''),
      setting('hole', 'Hole width', 0.1, 1.5, 0.05, 0.35),
      setting('thickness', 'Thickness', 0.1, 1.5, 0.05, 0.25),
    ],
    make({ width, depth, columns, rows, hole, thickness }, color) {
      const shape = roundedRect(width, depth, Math.min(0.25, width / 5, depth / 5));
      const cell = [width / columns, depth / rows];
      const radius = Math.min(hole / 2, cell[0] * 0.38, cell[1] * 0.38);
      for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
          shape.holes.push(circle(-width / 2 + cell[0] * (i + 0.5), -depth / 2 + cell[1] * (j + 0.5), radius, 24));
        }
      }
      return plain(slab(shape, thickness, Math.min(0.06, cell[0] * 0.1, cell[1] * 0.1)), color);
    },
  },

  beam: {
    name: 'Link Beam', color: '#f94144', tip: 'Adds a bar with evenly spaced holes, for arms and frames.',
    settings: [
      setting('holes', 'Holes', 2, 20, 1, 7, ''),
      setting('width', 'Width', 0.4, 1.5, 0.05, 0.6),
      setting('thickness', 'Thickness', 0.1, 1.5, 0.05, 0.4),
    ],
    make({ holes, width, thickness }, color) {
      const spacing = width * 1.05;
      const half = (holes - 1) * spacing / 2;
      const r = width / 2;
      const shape = new THREE.Shape();
      shape.moveTo(-half, -r);
      shape.lineTo(half, -r);
      shape.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
      shape.lineTo(-half, r);
      shape.absarc(-half, 0, r, Math.PI / 2, Math.PI * 1.5, false);
      for (let i = 0; i < holes; i++) shape.holes.push(circle(-half + i * spacing, 0, width * 0.27, 24));
      return plain(slab(shape, thickness, Math.min(0.06, width * 0.08)), color);
    },
  },

  bracket: {
    name: 'L Bracket', color: '#577590', tip: 'Adds a corner bracket with screw holes.',
    settings: [
      setting('width', 'Width', 0.6, 6, 0.1, 1.6),
      setting('leg', 'Arm length', 0.8, 6, 0.1, 2),
      setting('thickness', 'Thickness', 0.1, 0.8, 0.05, 0.25),
      setting('hole', 'Hole width', 0.1, 1.2, 0.05, 0.4),
    ],
    make({ width, leg, thickness, hole }, color) {
      const radius = Math.min(hole / 2, width * 0.3, (leg - thickness) * 0.25);
      // one bent piece with beveled sides, then a screw hole through each arm
      const t = thickness, at = t + (leg - t) / 2;
      const body = slab(polygon([[0, 0], [leg, 0], [leg, t], [t, t], [t, leg], [0, leg]]), width, Math.min(0.05, t * 0.2)).rotateX(Math.PI / 2);
      const drill = () => new THREE.CylinderGeometry(radius, radius, t * 3, 28);
      let solid = standardize(body, color);
      for (const hole of [drill().translate(at, t / 2, 0), drill().rotateZ(Math.PI / 2).translate(t / 2, at, 0)]) solid = csg(solid, standardize(hole, color), SUBTRACTION);
      return tidy(solid);
    },
  },

  spring: {
    name: 'Spring', color: '#cdb4db', tip: 'Adds a coil spring.',
    settings: [
      setting('width', 'Width', 0.6, 4, 0.1, 1.4),
      setting('length', 'Length', 0.8, 8, 0.1, 2.6),
      setting('coils', 'Coils', 2, 14, 1, 6, ''),
      setting('wire', 'Wire thickness', 0.08, 0.6, 0.02, 0.18),
    ],
    make({ width, length, coils, wire }, color) {
      const thick = Math.min(wire, length / coils * 0.8);
      const radius = (width - thick) / 2;
      const curve = new (class extends THREE.Curve {
        getPoint(t, target = new THREE.Vector3()) {
          const a = t * coils * TAU;
          return target.set(Math.cos(a) * radius, t * length, Math.sin(a) * radius);
        }
      })();
      return plain(cappedTube(curve, coils * 28, thick / 2, 10), color);
    },
  },

  motor: {
    name: 'Motor', color: '#f4a261', tip: 'Adds a motor block with a turning shaft and screw tabs.',
    settings: [
      setting('size', 'Size', 0.8, 5, 0.1, 1.8),
      setting('shaft', 'Shaft length', 0.3, 3, 0.1, 1),
    ],
    make({ size, shaft }, color) {
      const s = size;
      const body = standardize(box(s * 1.4, s, s), color);
      const rod = standardize(new THREE.CylinderGeometry(s * 0.12, s * 0.12, shaft + 0.1, 32)
        .rotateZ(Math.PI / 2).translate(s * 0.7 + shaft / 2 - 0.05, 0, 0), '#ced4da');
      const collar = standardize(new THREE.CylinderGeometry(s * 0.28, s * 0.28, s * 0.16, 36)
        .rotateZ(Math.PI / 2).translate(s * 0.76, 0, 0), '#6c757d');
      const tabShape = polygon([[-s * 0.25, -s * 0.85], [s * 0.25, -s * 0.85], [s * 0.25, s * 0.85], [-s * 0.25, s * 0.85]]);
      for (const z of [-1, 1]) tabShape.holes.push(circle(0, z * s * 0.68, s * 0.09, 24));
      const tabs = standardize(slab(tabShape, s * 0.14).translate(0, -s * 0.43, 0), '#6c757d');
      // two small contacts on the back, where wires from a circuit connect
      const lugs = [-1, 1].map((z) => standardize(box(s * 0.16, s * 0.1, s * 0.12).translate(-s * 0.78, 0, z * s * 0.25), '#d9b24c'));
      return tidy(fuse([body, collar, rod, tabs, ...lugs]));
    },
  },
};

export const defaultsFor = (kind) => Object.fromEntries(PARTS[kind].settings.map((s) => [s.key, s.value]));

export function makePart(kind, values, color = PARTS[kind].color) {
  return PARTS[kind].make({ ...defaultsFor(kind), ...values }, color);
}

/* ---------------------------------------------- how parts move and mesh */

// The line a part turns about, in its own space (gears lie flat, so it is Y).
const AXES = { wheel: [0, 0, 1], axle: [1, 0, 0], motor: [1, 0, 0] };
const TURNERS = ['gear', 'compound', 'ring', 'pulley', 'wheel', 'flange', 'axle'];

const settingsOf = (part) => ({ ...defaultsFor(part.kind), ...part.values });

// Teeth rows (for meshing) or the rack's tooth line, all in the part's own space.
export function gearInfo(part) {
  const v = settingsOf(part);
  if (part.kind === 'gear') return { rows: [{ teeth: v.teeth, y0: -v.thickness / 2, y1: v.thickness / 2 }] };
  if (part.kind === 'compound') {
    return { rows: [{ teeth: v.teeth, y0: -v.thickness, y1: 0.02 }, { teeth: v.small, y0: 0, y1: v.thickness }] };
  }
  if (part.kind === 'ring') return { rows: [{ teeth: v.teeth, y0: -v.thickness / 2, y1: v.thickness / 2, internal: true }] };
  if (part.kind === 'rack') {
    const pitch = Math.PI * GEAR_MODULE;
    return {
      rack: {
        teeth: v.teeth, pitch, length: v.teeth * pitch, z0: -(0.25 * GEAR_MODULE + v.depth) / 2,
        y0: -v.thickness / 2, y1: v.thickness / 2,
      },
    };
  }
  return null;
}

// Which way a part turns and how far along that line it reaches.
export function rotorInfo(part) {
  const v = settingsOf(part);
  const axis = AXES[part.kind] ?? [0, 1, 0];
  let lo = -0.2, hi = 0.2;
  switch (part.kind) {
    case 'gear': hi = v.thickness / 2 + (v.hub > 0.02 ? v.hub / 2 : 0); lo = -hi; break;
    case 'compound': lo = -v.thickness; hi = v.thickness; break;
    case 'ring': hi = v.thickness / 2; lo = -hi; break;
    case 'pulley': case 'wheel': hi = v.thickness / 2; lo = -hi; break;
    case 'flange': hi = v.thickness * 1.5; lo = -hi; break;
    case 'axle': hi = v.length / 2; lo = -hi; break;
    case 'motor': lo = v.size * 0.7 - 0.1 - v.shaft / 2; hi = v.size * 0.7 + v.shaft / 2; break;
    default: return null;
  }
  return { axis, lo, hi, turns: TURNERS.includes(part.kind), shaft: part.kind === 'motor' };
}
// Small building blocks that other part files (such as electronics) reuse.
export { circle, polygon, slab, roundedRect, spun, cappedTube, plain, setting };