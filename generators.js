// Shape generators, Tinkercad style: each one is rebuilt from sliders in the inspector
// (they use the same settings system as the machine parts). They sit with the shapes, in
// "Shape Generators", and rest on things like other shapes do.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { standardize, tidy, fuse, csg, SUBTRACTION, box } from './geometry.js';
import { PARTS, polygon, slab, spun, plain, setting } from './machine.js';

const TAU = Math.PI * 2;

/* ------------------------------------------------------------- helpers */

// Turns a hand-made solid the right way out (its triangles facing outward).
function outward(g) {
  const p = g.attributes.position, idx = g.index;
  const n = idx ? idx.count : p.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, idx ? idx.getX(i) : i);
    b.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1);
    c.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2);
    volume += a.dot(b.cross(c));
  }
  if (volume < 0 && idx) {
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) [arr[i + 1], arr[i + 2]] = [arr[i + 2], arr[i + 1]];
  }
  g.computeVertexNormals();
  return g;
}

// A closed solid from rings stacked up the Y axis: ring(j) gives the points of layer j,
// going round the same way every time. Both ends are closed with a fan.
function stacked(layers, ring) {
  const rings = Array.from({ length: layers + 1 }, (_, j) => ring(j));
  const count = rings[0].length;
  const pos = [];
  rings.forEach((r) => r.forEach((v) => pos.push(v.x, v.y, v.z)));
  const bottom = pos.length / 3, top = bottom + 1;
  const centre = (r) => r.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(r.length);
  const cb = centre(rings[0]), ct = centre(rings[layers]);
  pos.push(cb.x, cb.y, cb.z, ct.x, ct.y, ct.z);
  const index = [];
  for (let j = 0; j < layers; j++) {
    for (let i = 0; i < count; i++) {
      const a = j * count + i, b = j * count + (i + 1) % count, c = (j + 1) * count + (i + 1) % count, d = (j + 1) * count + i;
      index.push(a, c, b, a, d, c);
    }
  }
  for (let i = 0; i < count; i++) {
    index.push(bottom, i, (i + 1) % count);
    index.push(top, layers * count + (i + 1) % count, layers * count + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return outward(g);
}

const carve = (color, solid, ...holes) => holes.reduce((r, h) => csg(r, standardize(h, color), SUBTRACTION), standardize(solid, color));
const cyl = (rTop, rBottom, h, segments = 48) => new THREE.CylinderGeometry(rTop, rBottom, h, segments);

/* --------------------------------------------------------------- fonts */

// Two fonts for 3D text, fetched once. TechSparx waits a little for them while it starts;
// if they are slow or offline, text shows as a plain block until they arrive.
const FONT_FILES = [['helvetiker_bold', 'Helvetiker'], ['optimer_bold', 'Optimer']];
let fonts = [];
const fontsReady = Promise.all(FONT_FILES.map(([file]) => new FontLoader()
  .loadAsync(`https://cdn.jsdelivr.net/npm/three@0.170.0/examples/fonts/${file}.typeface.json`).catch(() => null)))
  .then((list) => { fonts = list; });
await Promise.race([fontsReady, new Promise((done) => setTimeout(done, 2500))]);

/* ----------------------------------------------------------- generators */

const GENERATORS = {
  roundBox: {
    name: 'Box', color: '#5b7cfa', tip: 'A box with sliders for size and rounded edges.',
    settings: [
      setting('width', 'Width', 0.2, 12, 0.1, 2), setting('depth', 'Depth', 0.2, 12, 0.1, 2), setting('height', 'Height', 0.2, 12, 0.1, 2),
      setting('radius', 'Edge rounding', 0, 2, 0.02, 0.1), setting('steps', 'Rounding steps', 1, 10, 1, 4, ''),
    ],
    make({ width, depth, height, radius, steps }, color) {
      const r = Math.min(radius, width / 2, depth / 2, height / 2) * 0.98;
      return plain(r < 0.005 ? new THREE.BoxGeometry(width, height, depth) : new RoundedBoxGeometry(width, height, depth, steps, r), color);
    },
  },
  sphereGen: {
    name: 'Sphere', color: '#ef476f', tip: 'A ball with sliders for size and smoothness.',
    settings: [setting('width', 'Width', 0.2, 12, 0.1, 2), setting('steps', 'Smoothness', 4, 64, 1, 32, '')],
    make: ({ width, steps }, color) => plain(new THREE.SphereGeometry(width / 2, steps * 2, steps), color),
  },
  frustum: {
    name: 'Cone', color: '#ff9f1c', tip: 'A cone. Give it a top width for a cut-off cone.',
    settings: [
      setting('bottom', 'Bottom width', 0.2, 12, 0.1, 2), setting('top', 'Top width', 0, 12, 0.1, 0),
      setting('height', 'Height', 0.2, 12, 0.1, 2), setting('sides', 'Sides', 3, 64, 1, 48, ''),
    ],
    make: ({ bottom, top, height, sides }, color) => plain(cyl(top / 2, bottom / 2, height, sides), color),
  },
  prism: {
    name: 'Polygon', color: '#4cc9f0', tip: 'A block with as many flat sides as you like.',
    settings: [setting('sides', 'Sides', 3, 16, 1, 5, ''), setting('width', 'Width', 0.2, 12, 0.1, 2), setting('height', 'Height', 0.1, 12, 0.1, 1)],
    make: ({ sides, width, height }, color) => plain(cyl(width / 2, width / 2, height, sides), color),
  },
  torus: {
    name: 'Torus', color: '#ff77c8', tip: 'A ring. Slide the thickness and how round it is.',
    settings: [setting('width', 'Width', 0.4, 12, 0.1, 2.4), setting('thickness', 'Thickness', 0.05, 4, 0.05, 0.5), setting('sides', 'Sides', 3, 48, 1, 32, '')],
    make({ width, thickness, sides }, color) {
      const tube = Math.min(thickness, width / 2 - 0.02) / 2;
      return plain(new THREE.TorusGeometry(width / 2 - tube, tube, sides, 96).rotateX(Math.PI / 2), color);
    },
  },
  wedge: {
    name: 'Wedge', color: '#f77f00', tip: 'A ramp with sliders for each size.',
    settings: [setting('width', 'Width', 0.2, 12, 0.1, 2), setting('depth', 'Depth', 0.2, 12, 0.1, 2), setting('height', 'Height', 0.1, 12, 0.1, 1.4)],
    make({ width, depth, height }, color) {
      const s = polygon([[-width / 2, 0], [width / 2, 0], [-width / 2, height]]);
      return plain(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }), color);
    },
  },
  paraboloid: {
    name: 'Paraboloid', color: '#90be6d', tip: 'A smooth bowl-shaped point, like a dish or a nose cone.',
    settings: [setting('width', 'Width', 0.2, 12, 0.1, 2), setting('height', 'Height', 0.2, 12, 0.1, 2)],
    make({ width, height }, color) {
      const R = width / 2;
      const profile = [[0, 0]];
      for (let i = 1; i <= 24; i++) { const t = i / 24; profile.push([R * t, height * t * t]); }
      profile.push([0, height]);
      return plain(outward(spun(profile)), color);
    },
  },
  star: {
    name: 'Star', color: '#ffd23f', tip: 'A star with any number of points.',
    settings: [
      setting('points', 'Points', 3, 20, 1, 5, ''), setting('width', 'Width', 0.4, 12, 0.1, 2.4),
      setting('inner', 'Inner size', 0.15, 0.95, 0.01, 0.45, '×'), setting('thickness', 'Thickness', 0.05, 6, 0.05, 0.5),
    ],
    make({ points, width, inner, thickness }, color) {
      const outline = Array.from({ length: points * 2 }, (_, i) => {
        const a = Math.PI / 2 + i * Math.PI / points, r = width / 2 * (i % 2 ? inner : 1);
        return [Math.cos(a) * r, Math.sin(a) * r];
      });
      return plain(slab(polygon(outline), thickness), color);
    },
  },
  icosa: {
    name: 'Icosahedron', color: '#9b5de5', tip: 'A 20-sided gem. Smoothness turns it into a geodesic ball.',
    settings: [setting('width', 'Width', 0.2, 12, 0.1, 2), setting('detail', 'Smoothness', 0, 4, 1, 0, '')],
    make: ({ width, detail }, color) => plain(new THREE.IcosahedronGeometry(width / 2, detail), color),
  },
  twist: {
    name: 'Twisted Extrusion', color: '#00bbf9', tip: 'A polygon pulled upward, twisting and narrowing as it goes.',
    settings: [
      setting('sides', 'Sides', 3, 12, 1, 4, ''), setting('width', 'Width', 0.2, 12, 0.1, 1.6), setting('height', 'Height', 0.2, 12, 0.1, 3),
      setting('twist', 'Twist', -360, 360, 5, 90, '°'), setting('taper', 'Top size', 0.1, 2, 0.05, 0.6, '×'),
    ],
    make({ sides, width, height, twist, taper }, color) {
      const layers = Math.max(1, Math.ceil(Math.abs(twist) / 5));
      return plain(stacked(layers, (j) => {
        const t = j / layers, s = width / 2 * (1 + (taper - 1) * t), turn = twist * t * Math.PI / 180;
        return Array.from({ length: sides }, (_, i) => {
          const a = TAU * i / sides + turn;
          return new THREE.Vector3(Math.cos(a) * s, height * t - height / 2, Math.sin(a) * s);
        });
      }), color);
    },
  },

  screw: {
    name: 'Threaded Screw', color: '#adb5bd', finish: 'metal', tip: 'A screw with a real spiral thread. Slide the pitch and thread depth.',
    settings: [
      setting('width', 'Width', 0.2, 3, 0.05, 0.8), setting('length', 'Length', 0.4, 10, 0.1, 3),
      setting('pitch', 'Thread pitch', 0.06, 1, 0.01, 0.25), setting('depth', 'Thread depth', 0.01, 0.3, 0.01, 0.07),
      setting('head', 'Hex head (0 off, 1 on)', 0, 1, 1, 1, ''),
    ],
    make({ width, length, pitch, depth, head }, color) {
      const R = width / 2, d = Math.min(depth, R * 0.4), S = 48;
      const layers = Math.min(900, Math.max(8, Math.ceil(length / pitch * 10)));
      const fade = Math.min(pitch, length * 0.2);
      const shaft = stacked(layers, (j) => {
        const y = length * j / layers;
        const ramp = Math.max(0, Math.min(1, y / fade, (length - y) / fade));
        return Array.from({ length: S }, (_, i) => {
          const a = TAU * i / S;
          const u = ((y / pitch - a / TAU) % 1 + 1) % 1;            // where on the spiral this point is
          const r = R - d + d * (1 - Math.abs(2 * u - 1)) * ramp;
          return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        });
      });
      if (!head) return plain(shaft, color);
      const tall = Math.max(0.15, width * 0.6);
      const hex = slab(polygon(Array.from({ length: 6 }, (_, i) => [Math.cos(i * TAU / 6) * R * 1.75, Math.sin(i * TAU / 6) * R * 1.75])), tall)
        .translate(0, length + tall / 2 - 0.02, 0);
      return tidy(fuse([shaft, hex], color));
    },
  },
  snapBall: {
    name: 'Snap Ball', color: '#f15bb5', tip: 'The ball half of a snap joint. A Snap Socket with the same ball width clicks onto it.',
    settings: [setting('ball', 'Ball width', 0.3, 4, 0.05, 1), setting('stem', 'Stem length', 0.1, 4, 0.05, 0.6)],
    make({ ball, stem }, color) {
      const R = ball / 2, base = Math.max(0.1, R * 0.35);
      return tidy(fuse([
        cyl(R * 1.3, R * 1.3, base).translate(0, base / 2, 0),
        cyl(R * 0.45, R * 0.45, stem + R).translate(0, base + (stem + R) / 2 - 0.01, 0),
        new THREE.SphereGeometry(R, 48, 32).translate(0, base + stem + R * 0.9, 0),
      ], color));
    },
  },
  snapSocket: {
    name: 'Snap Socket', color: '#fee440', tip: 'The cup half of a snap joint, with slots so it flexes over the ball.',
    settings: [
      setting('ball', 'Ball width', 0.3, 4, 0.05, 1), setting('gap', 'Clearance', 0, 0.2, 0.01, 0.04),
      setting('wall', 'Wall', 0.05, 1, 0.01, 0.18),
    ],
    make({ ball, gap, wall }, color) {
      const R = ball / 2, inner = R + gap, outer = inner + wall;
      const body = fuse([new THREE.SphereGeometry(outer, 48, 32), cyl(outer * 0.85, outer * 0.85, outer * 0.7).translate(0, -outer * 0.75, 0)], color);
      const cut = (g) => standardize(g, color);
      let result = csg(body, cut(box(outer * 3, outer * 2, outer * 3, 0, R * 0.55 + outer, 0)), SUBTRACTION);   // the opening, narrower than the ball
      result = csg(result, cut(new THREE.SphereGeometry(inner, 48, 32)), SUBTRACTION);
      for (const turn of [0, Math.PI / 2]) {
        result = csg(result, cut(box(outer * 2.4, outer * 1.1, R * 0.16, 0, outer * 0.45, 0).rotateY(turn)), SUBTRACTION);
      }
      return tidy(result);
    },
  },
  snapPin: {
    name: 'Snap Pin', color: '#00f5d4', tip: 'A split pin with a lip at each end, to clip two holed parts together.',
    settings: [setting('width', 'Width', 0.2, 2, 0.05, 0.6), setting('length', 'Length', 0.6, 6, 0.1, 2), setting('lip', 'Lip', 0.01, 0.2, 0.01, 0.06)],
    make({ width, length, lip }, color) {
      const r = width / 2, h = length / 2, l = Math.min(0.3, length * 0.15);
      const body = spun([[0, -h], [r - lip / 2, -h], [r + lip, -h + l], [r, -h + l + 0.01], [r, h - l - 0.01], [r + lip, h - l], [r - lip / 2, h], [0, h]], 40);
      const slot = (y) => box(width * 2, length * 0.38, r * 0.4, 0, y, 0);
      return tidy(carve(color, outward(body), slot(-h + length * 0.19 - 0.01), slot(h - length * 0.19 + 0.01)));
    },
  },
  hinge: {
    name: 'Hinge', color: '#8d99ae', finish: 'metal', tip: 'Two leaves joined by knuckles and a pin, loose enough to 3D print in one piece and still swing.',
    settings: [
      setting('width', 'Width', 0.6, 8, 0.1, 2), setting('leaf', 'Leaf length', 0.3, 5, 0.05, 1),
      setting('thickness', 'Thickness', 0.04, 0.5, 0.01, 0.12), setting('knuckles', 'Knuckles', 2, 9, 1, 5, ''),
    ],
    make({ width, leaf, thickness, knuckles }, color) {
      const rk = Math.max(thickness * 1.3, 0.08), gap = Math.min(0.04, width / knuckles * 0.15);
      const each = (width - gap * (knuckles - 1)) / knuckles;
      const pin = rk * 0.45, loose = Math.max(0.015, rk * 0.12);
      // Each knuckle is one piece with its own leaf's strip: a circle and a tab, pushed sideways.
      const parts = [];
      for (let i = 0; i < knuckles; i++) {
        const x = -width / 2 + i * (each + gap), side = i % 2 ? 1 : -1;
        const outline = new THREE.Shape();
        outline.absarc(0, 0, rk, 0, TAU, false);
        const tab = polygon([[side * rk * 0.5, -rk], [side * (rk + leaf), -rk], [side * (rk + leaf), -rk + thickness], [side * rk * 0.5, -rk + thickness]]);
        const knuckle = new THREE.ExtrudeGeometry(outline, { depth: each, bevelEnabled: false, curveSegments: 24 }).rotateY(Math.PI / 2).translate(x, 0, 0);
        // The pin belongs to one leaf; the other leaf's knuckles turn on it through a loose hole.
        parts.push(side > 0 ? carve(color, knuckle, new THREE.CylinderGeometry(pin + loose, pin + loose, each * 3, 24).rotateZ(Math.PI / 2).translate(x + each / 2, 0, 0)) : knuckle);
        parts.push(new THREE.ExtrudeGeometry(tab, { depth: each * 0.96, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x + each * 0.02, 0, 0));
      }
      parts.push(new THREE.CylinderGeometry(pin, pin, width, 24).rotateZ(Math.PI / 2));
      // the rest of each leaf, under the knuckles of the other side
      for (const side of [-1, 1]) parts.push(box(width, thickness * 1.06, leaf - rk * 0.5, 0, -rk + thickness / 2, side * (rk + (leaf + rk * 0.5) / 2)));
      return tidy(fuse(parts, color));
    },
  },

  text3d: {
    name: '3D Text', color: '#ff595e', tip: 'Words and numbers in 3D. Type your text in the part settings.',
    settings: [
      { key: 'text', label: 'Text', type: 'text', value: 'TechSparx', max: 40 },
      setting('size', 'Letter size', 0.2, 6, 0.05, 1), setting('depth', 'Depth', 0.02, 4, 0.02, 0.4),
      setting('bevel', 'Bevel', 0, 0.15, 0.005, 0.03), setting('font', `Font (1 ${FONT_FILES[0][1]}, 2 ${FONT_FILES[1][1]})`, 1, FONT_FILES.length, 1, 1, ''),
    ],
    make({ text, size, depth, bevel, font }, color) {
      const words = String(text ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 40).trim() || 'Text';
      const face = fonts[font - 1] ?? fonts.find(Boolean);
      if (!face) return plain(new THREE.BoxGeometry(size * 0.6 * words.length, size, depth), color);
      const b = Math.min(bevel, size * 0.08, depth * 0.45);
      const g = new TextGeometry(words, {
        font: face, size, depth: Math.max(0.01, depth - 2 * b), curveSegments: 6,
        bevelEnabled: b > 0.001, bevelThickness: b, bevelSize: b * 0.7, bevelSegments: 2,
      });
      return plain(g, color);
    },
  },
};

for (const [kind, spec] of Object.entries(GENERATORS)) {
  if (PARTS[kind]) throw new Error(`Two parts are called ${kind}`);
  PARTS[kind] = { ...spec, group: 'generators' };
}

export const GENERATOR_KINDS = Object.keys(GENERATORS);
export const textReady = fontsReady;
