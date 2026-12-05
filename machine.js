// Machine parts that are rebuilt from a few plain settings.

import * as THREE from 'three';
import { standardize, tidy, fuse, box } from './geometry.js';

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
function slab(shape, thickness) {
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 12 })
    .rotateX(-Math.PI / 2)
    .translate(0, -thickness / 2, 0);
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
function spun(profile, segments = 56) {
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

const plain = (geometry, color) => tidy(standardize(geometry, color));

/* -------------------------------------------------------------- parts */

const setting = (key, label, min, max, step, value, unit = 'cm') => ({ key, label, min, max, step, value, unit });
const fit = (value, limit) => Math.min(value, limit);

export const PARTS = {
  gear: {
    name: 'Gear', color: '#ffb703', tip: 'Adds a gear. Drag two gears close and their teeth lock together.',
    settings: [
      setting('teeth', 'Teeth', 8, 48, 1, 16, ''),
      setting('thickness', 'Thickness', 0.1, 2, 0.05, 0.4),
      setting('bore', 'Center hole', 0, 2, 0.05, 0.5),
    ],
    make({ teeth, thickness, bore }, color) {
      const pitch = GEAR_MODULE * teeth / 2;
      const root = pitch - GEAR_MODULE * 1.25;
      const tip = pitch + GEAR_MODULE;
      const step = TAU / teeth;
      const points = [];
      for (let i = 0; i < teeth; i++) {
        for (const [f, r] of [[-0.3, root], [-0.14, tip], [0.14, tip], [0.3, root], [0.5, root]]) {
          const a = (i + f) * step;
          points.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
      }
      const shape = polygon(points);
      const hole = fit(bore, root * 1.6) / 2;
      if (hole > 0.02) shape.holes.push(circle(0, 0, hole));
      return plain(slab(shape, thickness), color);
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
      const profile = [[0, 0], [r - deep, 0]];
      for (let i = 0; i < threads; i++) {
        profile.push([r, (i + 0.35) * pitch], [r, (i + 0.6) * pitch], [r - deep, (i + 0.95) * pitch]);
      }
      profile.push([r, threads * pitch + 0.02], [r, length + 0.05], [0, length + 0.05]);
      const shaft = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40);
      const headHeight = Math.max(0.2, width * 0.65);
      const head = slab(disc(width * 0.9, 6), headHeight).translate(0, length + headHeight / 2, 0);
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
      return plain(slab(shape, thickness), color);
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
      return plain(slab(shape, thickness), color);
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
      return plain(slab(shape, length), color);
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
      const ring = (a, b) => spun([[a, -h], [b, -h], [b, h], [a, h]]);
      const web = spun([[r + band * 0.7, -h * 0.25], [R - band * 0.7, -h * 0.25], [R - band * 0.7, h * 0.25], [r + band * 0.7, h * 0.25]]);
      const middle = (R + r) / 2;
      const ball = Math.min(gap / 2 - band * 0.8, h * 0.95);
      const count = Math.max(5, Math.min(14, Math.floor(TAU * middle / (ball * 2.4))));
      const balls = Array.from({ length: count }, (_, i) => {
        const a = i / count * TAU;
        return new THREE.SphereGeometry(ball, 14, 10).translate(Math.cos(a) * middle, 0, Math.sin(a) * middle);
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
      return plain(spun([[r, -h], [R, -h], [R, -h * 0.65], [R - groove, 0], [R, h * 0.65], [R, h], [r, h]]), color);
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
      return tidy(fuse([slab(plate, thickness), slab(neck, thickness * 1.8).translate(0, thickness * 1.2, 0)], color));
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
      return plain(slab(shape, thickness), color);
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
      return plain(slab(shape, thickness), color);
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
      const arm = () => {
        const s = polygon([[0, -width / 2], [leg, -width / 2], [leg, width / 2], [0, width / 2]]);
        s.holes.push(circle(thickness + (leg - thickness) / 2, 0, radius, 28));
        return slab(s, thickness).translate(0, thickness / 2, 0);
      };
      const flat = arm();
      const upright = arm().rotateZ(Math.PI / 2).translate(thickness, 0, 0);
      return tidy(fuse([flat, upright], color));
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
      return tidy(fuse([body, collar, rod, tabs]));
    },
  },
};

export const defaultsFor = (kind) => Object.fromEntries(PARTS[kind].settings.map((s) => [s.key, s.value]));

export function makePart(kind, values, color = PARTS[kind].color) {
  return PARTS[kind].make({ ...defaultsFor(kind), ...values }, color);
}
