// Electronic parts: boards, breadboards, bench tools, passives, semiconductors, sensors, motors and screens.
// Everything is drawn to scale: one 2.54 mm step is 0.5 units. A part is a list of finished pieces (each piece knows
// what it is made of, gloss-materials.js) plus a list of terminals, the legs, pins and sockets that wires connect to.
// The same pieces make two things: the plain solid that is picked, saved, cut and exported, and the detailed model with
// real materials and moving bits that is shown (electronics-live.js). The circuit simulator lives in circuit.js.
//
// Saved circuits point at terminals by their place in the list, so a list may only ever grow at its end.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PARTS, setting } from './machine.js';
import { GOLD, STEEL, BRASS, COPPER, TIN } from './gloss-materials.js';

const PITCH = 0.5;                                   // distance between breadboard holes
const MM = PITCH / 2.54;                             // one millimetre
const PI = Math.PI, TAU = PI * 2;
const BAND_COLORS = ['#141414', '#7a4a1f', '#d62828', '#f77f00', '#f2d600', '#2a9d3f', '#2563eb', '#8b5cf6', '#8d99ae', '#ffffff'];
const INK = '#15171b';

/* ------------------------------------------------------------- pieces */

// One piece: a shape, what it is made of, its color, and the moving bit it belongs to (none: it stays put).
const bit = (g, m, color, tag = '') => ({ g, m, color, tag });
const soft = (piece) => Object.assign(piece, { soft: true });      // printed on: shown, but not part of the solid

const B = (m, color, w, h, d, x, y, z, r = 0.04, tag) => bit((r ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.45, h * 0.45, d * 0.45)) : new THREE.BoxGeometry(w, h, d)).translate(x, y + h / 2, z), m, color, tag);
// A turned shape from [radius, height] points, bottom to top. Corners stay crisp, gentle curves stay smooth.
function turned(profile, segments = 32) {
  const out = [];
  profile.forEach((p, i) => {
    out.push(p);
    const a = profile[i - 1], b = profile[i + 1];
    if (!a || !b) return;
    const u = Math.atan2(p[1] - a[1], p[0] - a[0]), v = Math.atan2(b[1] - p[1], b[0] - p[0]), turn = Math.abs(((v - u + PI * 3) % TAU) - PI);
    if (turn > 0.5) out.push([...p]);
  });
  return new THREE.LatheGeometry(out.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments);
}
const L = (m, color, profile, x = 0, z = 0, segments = 32, tag = '') => bit(turned(profile, segments).translate(x, 0, z), m, color, tag);
const C = (m, color, r, y0, y1, x = 0, z = 0, segments = 24, tag = '') => { const b = Math.min(r * 0.18, (y1 - y0) * 0.2); return L(m, color, [[0, y0], [r, y0], [r, y1 - b], [r - b, y1], [0, y1]], x, z, segments, tag); };
const T = (m, color, points, r, tag = '', steps = points.length * 5, sides = 8) => bit(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2), steps, r, sides, false), m, color, tag);
const ball = (m, color, r, x, y, z, tag = '', squash = 1) => bit(new THREE.SphereGeometry(r, 24, 16).scale(1, squash, 1).translate(x, y, z), m, color, tag);
// A flat outline (drawn in x and z) given a height, with a small bevel.
function X(m, color, shape, y, h, bevel = 0.02, tag = '', curve = 10) {
  const b = Math.min(bevel, h * 0.4);
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: curve });
  return bit(g.rotateX(-PI / 2).translate(0, y + b, 0), m, color, tag);
}
const rect = (w, d, r = 0, x = 0, z = 0, Kind = THREE.Shape) => {
  const s = new Kind(), a = x - w / 2, b = x + w / 2, c = -z - d / 2, e = -z + d / 2, q = Math.min(r, w / 2, d / 2);
  if (!q) { s.moveTo(a, c); s.lineTo(b, c); s.lineTo(b, e); s.lineTo(a, e); s.closePath(); return s; }
  s.moveTo(a + q, c); s.lineTo(b - q, c); s.absarc(b - q, c + q, q, -PI / 2, 0, false); s.lineTo(b, e - q); s.absarc(b - q, e - q, q, 0, PI / 2, false);
  s.lineTo(a + q, e); s.absarc(a + q, e - q, q, PI / 2, PI, false); s.lineTo(a, c + q); s.absarc(a + q, c + q, q, PI, PI * 1.5, false); return s;
};
const round = (r, x = 0, z = 0) => { const p = new THREE.Path(); p.absarc(x, -z, r, 0, TAU, true); return p; };
const polygon = (points) => { const s = new THREE.Shape(); points.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath(); return s; };
const toothed = (r, n, depth) => polygon(Array.from({ length: n * 4 }, (_, i) => { const a = (i / (n * 4)) * TAU, q = r - ((i % 4) < 2 ? 0 : depth); return [Math.cos(a) * q, Math.sin(a) * q]; }));
// A plane facing up (or front), for a screen, a label or the printed face of a board.
const face = (m, w, h, x, y, z, { up = true, tag = '', color = '#ffffff', turn = 0 } = {}) => { const g = new THREE.PlaneGeometry(w, h); if (up) g.rotateX(-PI / 2); if (turn) g.rotateY(turn); return soft(bit(g.translate(x, y, z), m, color, tag)); };
const words = (text, w, h, x, y, z, o = {}) => face(`label:${o.ink ?? '#e8ecef'}:${w}:${h}:${o.size ?? 0.62}:${text}`, w, h, x, y, z, o);

// Moves finished pieces together: turned about the up axis, then put in place.
const at = (list, x, y, z, turn = 0) => { for (const p of list) { if (turn) p.g.rotateY(turn); p.g.translate(x, y, z); } return list; };
const upright = (list, y = 0, z = 0) => { for (const p of list) { p.g.rotateX(PI / 2); p.g.translate(0, y, z); } return list; };       // what faced up now faces front
const tip = (list) => { for (const p of list) p.g.rotateZ(-PI / 2); return list; };                                                       // what pointed up now points along x

/* ---------------------------------------------------- pieces made into shapes */

// Every shape here is unindexed, with a position, a direction, a color and a place on its picture.
function settled(piece) {
  const g = piece.g.index ? piece.g.toNonIndexed() : piece.g;
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
export function joinPieces(pieces, withUv = true) {
  const ready = pieces.map((p) => ({ g: settled(p), c: new THREE.Color(p.color) })), n = ready.reduce((s, r) => s + r.g.attributes.position.count, 0);
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), color = new Float32Array(n * 3), uv = withUv ? new Float32Array(n * 2) : null;
  let o = 0;
  for (const { g, c } of ready) {
    const count = g.attributes.position.count;
    position.set(g.attributes.position.array.subarray(0, count * 3), o * 3);
    normal.set(g.attributes.normal.array.subarray(0, count * 3), o * 3);
    for (let i = 0; i < count; i++) { color[(o + i) * 3] = c.r; color[(o + i) * 3 + 1] = c.g; color[(o + i) * 3 + 2] = c.b; }
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, count * 2), o * 2);
    o += count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3)); out.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); out.setAttribute('color', new THREE.BufferAttribute(color, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/* -------------------------------------------------------------- common pieces */

const lead = (x, z, top, color = TIN) => T('solder', color, [[x, 0, z], [x, top * 0.5, z], [x, top, z]], 0.045, '', 2);
const pinDown = (x, z, y1, y0 = 0) => B('gold', GOLD, 0.125, y1 - y0, 0.125, x, y0, z, 0.03);

// A female header: one moulded bar with a real square hole for every pin, and a gold spring inside each.
function sockets(pins, y, h = 1.62, wide = 0.25) {
  const xs = pins.map((p) => p[0]), zs = pins.map((p) => p[1]), x0 = Math.min(...xs) - wide, x1 = Math.max(...xs) + wide, z0 = Math.min(...zs) - wide, z1 = Math.max(...zs) + wide;
  const bar = rect(x1 - x0, z1 - z0, 0.03, (x0 + x1) / 2, (z0 + z1) / 2);
  for (const [x, z] of pins) bar.holes.push(rect(0.22, 0.22, 0, x, z, THREE.Path));
  return [
    X('black', '#17191d', bar, y + h * 0.3, h * 0.7, 0.012), B('black', '#0c0d0f', x1 - x0, h * 0.3, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, 0),
    ...pins.flatMap(([x, z]) => [-1, 1].map((s) => B('gold', GOLD, 0.022, h * 0.5, 0.12, x + s * 0.075, y + h * 0.3, z, 0))),
  ];
}
// A male header standing on a board.
const pinsUp = (pins, y, colors = null, tall = 1.2) => pins.flatMap(([x, z], i) => [B('black', colors?.[i] ?? '#17191d', 0.49, 0.5, 0.49, x, y, z, 0.07), B('gold', GOLD, 0.125, tall + 0.5, 0.125, x, y, z, 0.035)]);
// A chip with a real bent leg at every pin: shoulder, drop and foot.
function chip(x, z, w, d, y, n, { h = 0.5, ends = 0, text = '', lift = 0.1, size = 0.4 } = {}) {
  const out = [B('black', INK, w, h, d, x, y + lift, z, 0.06), C('soft', '#0a0b0c', 0.07, y + lift + h - 0.02, y + lift + h + 0.004, x - w / 2 + 0.2, z + d / 2 - 0.2, 14)];
  const legs = (count, span, along) => {
    const step = span / count, wide = Math.min(0.11, step * 0.5);
    for (let i = 0; i < count; i++) for (const s of [-1, 1]) {
      const q = -span / 2 + step * (i + 0.5), e = (along ? d : w) / 2, mid = y + lift + h * 0.45;
      const put = (len, high, out_, yy) => (along ? B('solder', TIN, wide, high, len, x + q, yy, z + s * out_, 0) : B('solder', TIN, len, high, wide, x + s * out_, yy, z + q, 0));
      out.push(put(0.12, 0.04, e + 0.05, mid), put(0.04, mid - y + 0.04, e + 0.11, y), put(0.12, 0.035, e + 0.16, y));
    }
  };
  legs(n, w * 0.94, true);
  if (ends) legs(ends, d * 0.94, false);
  if (text) out.push(words(text, w * 0.8, d * 0.6, x, y + lift + h + 0.006, z, { ink: '#aab2b8', size }));
  return out;
}
const smd = (x, z, y, color = '#b98b5a', turn = 0, w = 0.3, d = 0.17) => at([B('ceramic', color, w * 0.6, 0.12, d, 0, 0, 0, 0.015), B('solder', TIN, w * 0.24, 0.125, d * 1.02, -w * 0.38, 0, 0, 0.02), B('solder', TIN, w * 0.24, 0.125, d * 1.02, w * 0.38, 0, 0, 0.02)], x, y, z, turn);
const lamp = (x, z, y, color, tag) => [B('print', '#eef1ef', 0.34, 0.1, 0.2, x, y, z, 0.02), B('glow', color, 0.18, 0.05, 0.16, x, y + 0.09, z, 0.02, tag)];
const crystal = (x, z, y, turn = 0) => at([X('steel', STEEL, rect(2.2, 0.92, 0.46), 0.06, 0.62, 0.09), X('steel', '#aab0b8', rect(2.4, 1.1, 0.55), 0, 0.09, 0.02), words('16.000', 1.1, 0.3, 0, 0.69, 0, { ink: '#6a7078' })], x, y, z, turn);
const tact = (x, z, y, tag = 'cap', color = '#111317') => [
  B('black', '#1b1d21', 1.18, 0.5, 1.18, x, y, z, 0.04), B('steel', STEEL, 1.2, 0.06, 1.2, x, y + 0.5, z, 0.02), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ball('black', '#0e0f11', 0.07, x + a * 0.44, y + 0.56, z + b * 0.44, '', 0.5)),
  L('plastic', color, [[0, y + 0.5], [0.33, y + 0.5], [0.33, y + 0.82], [0.29, y + 0.88], [0, y + 0.9]], x, z, 28, tag),
];
// A metal shell you can look into: open towards -x. `w` across, `h` high, `long` deep.
function shell(w, h, long, wall, m, color, r = 0.05) {
  const s = rect(w, h, r, 0, 0); s.holes.push(rect(w - wall * 2, h - wall * 2, Math.max(0, r - wall), 0, 0, THREE.Path));
  const g = new THREE.ExtrudeGeometry(s, { depth: long, bevelEnabled: false, curveSegments: 6 }).rotateY(PI / 2).translate(0, h / 2, 0);
  return [bit(g, m, color), bit(new THREE.BoxGeometry(0.04, h - wall, w - wall).translate(long - 0.03, h / 2, 0), 'black', '#0b0c0e')];
}
const contacts = (n, w, y, x, long) => Array.from({ length: n }, (_, i) => B('gold', GOLD, long, 0.025, (w / n) * 0.5, x + long / 2, y, -w / 2 + (w / n) * (i + 0.5), 0));
const usbB = () => [...shell(2.36, 2.16, 3.15, 0.07, 'steel', STEEL), B('plastic', '#e9ecee', 1.9, 0.62, 1.1, 1.15, 0.78, 0, 0.05), ...contacts(4, 1.1, 1.4, 0.22, 1.2).slice(0, 2), ...contacts(4, 1.1, 0.755, 0.22, 1.2).slice(2), ...[-1, 1].map((s) => B('steel', STEEL, 0.5, 0.05, 0.14, 1.9, 2.15, s * 0.5, 0))];
const usbMini = (w = 1.5, h = 0.72, long = 1.75) => [...shell(w, h, long, 0.05, 'steel', STEEL, 0.16), B('black', '#121417', long * 0.55, h * 0.24, w * 0.62, long * 0.45, h * 0.4, 0, 0.02), ...contacts(5, w * 0.58, h * 0.65, 0.18, long * 0.4)];
const usbC = () => [...shell(1.76, 0.63, 1.45, 0.045, 'steel', STEEL, 0.3), B('black', '#121417', 1, 0.13, 1.26, 0.75, 0.25, 0, 0.04), ...contacts(8, 1.16, 0.382, 0.3, 0.55)];
const usbA = (color) => [...shell(2.6, 3.1, 3.35, 0.06, 'steel', STEEL), ...[0.42, 1.92].flatMap((y) => [B('plastic', color, 2.3, 0.36, 2.1, 1.3, y, 0, 0.03), ...contacts(4, 1.9, y - 0.03, 0.25, 1.3), B('steel', STEEL, 3, 0.05, 2.4, 1.6, y + 0.98, 0, 0)])];
const ethernet = () => [...shell(3.15, 2.66, 4.1, 0.07, 'steel', STEEL), B('black', '#101215', 3.4, 0.5, 2.9, 2, 0.1, 0, 0.02), ...contacts(8, 2, 2.3, 0.35, 1.5), B('glow', '#35e07a', 0.1, 0.24, 0.42, 0.03, 2.3, -1.2, 0.02), B('glow', '#ffb020', 0.1, 0.24, 0.42, 0.03, 2.3, 1.2, 0.02)];
const hdmi = () => [...shell(1.3, 0.62, 1.5, 0.045, 'steel', STEEL, 0.1), B('black', '#121417', 0.9, 0.11, 0.9, 0.8, 0.26, 0, 0.02), ...contacts(6, 0.84, 0.375, 0.35, 0.5)];
function barrel() {
  const s = rect(1.75, 2.1, 0.08, 0, 0); s.holes.push(round(0.62));
  return [bit(new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false, curveSegments: 20 }).rotateY(PI / 2).translate(0, 1.05, 0), 'black', '#15171a'), B('black', '#101215', 0.9, 2.1, 1.75, 2.5, 0, 0, 0.04),
    ...tip([L('steel', STEEL, [[0.6, 0.15], [0.6, 2.1], [0.56, 2.1], [0.56, 0.15], [0.6, 0.15]], 0, 0, 28)]).map((p) => { p.g.translate(0, 1.05, 0); return p; }), ...tip([L('steel', TIN, [[0, 0.3], [0.1, 0.34], [0.2, 0.5], [0.2, 2.1], [0, 2.1]], 0, 0, 16)]).map((p) => { p.g.translate(0, 1.05, 0); return p; })];
}
// A mounted socket for a 4 mm banana plug, facing the front.
const jack = (x, y, z, color) => { const s = upright([L('plastic', color, [[0.2, 0.02], [0.2, 0.55], [0.3, 0.6], [0.42, 0.55], [0.46, 0], [0.2, 0]], 0, 0, 28), L('gold', GOLD, [[0.13, -0.6], [0.2, -0.6], [0.2, 0.5], [0.15, 0.5], [0.15, -0.55]], 0, 0, 20)]); return at(s, x, y, z); };
const knob = (tag, r, h, color = '#22252b', mark = '#f2f5f7') => [X('soft', color, toothed(r, 30, r * 0.06), 0, h * 0.8, 0.03, tag), L('soft', color, [[0, h * 0.8], [r * 0.9, h * 0.8], [r * 0.82, h], [0, h]], 0, 0, 30, tag), B('print', mark, 0.06, 0.02, r * 0.7, 0, h, -r * 0.45, 0, tag)];
const screwHead = (x, y, z) => at([L('steel', STEEL, [[0, 0], [0.34, 0], [0.34, 0.1], [0.27, 0.16], [0, 0.16]], 0, 0, 24), B('black', '#0d0e10', 0.54, 0.02, 0.07, 0, 0.145, 0, 0)], x, y, z);

/* --------------------------------------------------------------- breadboards */

const BOARD_COLUMNS = { breadboard: 17, breadboard_half: 30, breadboard_full: 60 };
const BB_GROUP_Z = [0, 1].map((g) => Array.from({ length: 5 }, (_, i) => (g ? 0.75 : -2.75) + i * PITCH)), BB_RAIL_Z = [-4.25, -3.75, 3.75, 4.25], BB_TOP = 0.5;

function breadboardHoles(columns) {
  const holes = [], x0 = -(columns - 1) * PITCH / 2;
  for (let c = 0; c < columns; c++) {
    BB_GROUP_Z.forEach((zs, g) => zs.forEach((z, r) => holes.push({ name: `${'abcdefghij'[g * 5 + r]}${c + 1}`, p: [x0 + c * PITCH, BB_TOP, z], net: `col${c}g${g}`, s: 1 })));
    BB_RAIL_Z.forEach((z, r) => holes.push({ name: `${['+', '−', '−', '+'][r]} rail ${c + 1}`, p: [x0 + c * PITCH, BB_TOP, z], net: `rail${r}`, s: 1 }));
  }
  return holes;
}
// Flat four-cornered faces, for shapes with hundreds of holes that would be slow to cut.
function quads(list) {
  const P = [], N = [], U = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const q of list) {
    a.fromArray(q[0]); b.fromArray(q[1]); c.fromArray(q[2]); n.copy(b).sub(a).cross(c.sub(a)).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...q[i]); N.push(n.x, n.y, n.z); U.push(q[i][0], q[i][2]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}
function breadboard(kind, color) {
  const columns = BOARD_COLUMNS[kind], W = (columns - 1) * PITCH + 1.4, D = 10.4, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, top = BB_TOP, c = 0.06, hx = -(columns - 1) * PITCH / 2 - PITCH / 2;
  const flat = (xa, za, xb, zb, y = top) => [[xa, y, zb], [xb, y, zb], [xb, y, za], [xa, y, za]];
  const plastic = [], deep = [], clips = [];
  const ring = (a, b, ya, yb, out) => { for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 0]]) out.push([[a[p][0], ya, a[p][1]], [a[q][0], ya, a[q][1]], [b[q][0], yb, b[q][1]], [b[p][0], yb, b[p][1]]]); };
  const corners = (e) => [[x0 + e, z1 - e], [x1 - e, z1 - e], [x1 - e, z0 + e], [x0 + e, z0 + e]];
  ring(corners(0), corners(0), 0, top - c, plastic); ring(corners(0), corners(c), top - c, top, plastic); plastic.push([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]]);
  // bands of the top face from back to front: plain, or a row of holes
  const rows = [...BB_RAIL_Z, ...BB_GROUP_Z.flat()].sort((a, b) => a - b), bands = [];
  let z = z0 + c;
  for (const r of rows) { const a = r - PITCH / 2; if (a - z > 1e-4) bands.push([z, a]); bands.push([a, a + PITCH, r]); z = a + PITCH; }
  bands.push([z, z1 - c]);
  const s = 0.115, e = 0.085, low = top - 0.3;
  for (const [a, b, r] of bands) {
    if (r === undefined) {
      if (a < 0 && b > 0) {        // the trench down the middle, where chips sit astride
        const t = top - 0.22, k = 0.14; plastic.push(flat(x0 + c, a, x1 - c, a + k), flat(x0 + c, b - k, x1 - c, b), flat(x0 + c, a + k, x1 - c, b - k, t),
          [[x0 + c, t, a + k], [x1 - c, t, a + k], [x1 - c, top, a + k], [x0 + c, top, a + k]], [[x1 - c, t, b - k], [x0 + c, t, b - k], [x0 + c, top, b - k], [x1 - c, top, b - k]]);
      } else plastic.push(flat(x0 + c, a, x1 - c, b));
      continue;
    }
    plastic.push(flat(x0 + c, a, hx, b), flat(hx + columns * PITCH, a, x1 - c, b));
    for (let i = 0; i < columns; i++) {
      const cx = hx + PITCH * (i + 0.5), A = cx - PITCH / 2, E = cx + PITCH / 2;
      plastic.push(flat(A, a, E, r - s), flat(A, r + s, E, b), flat(A, r - s, cx - s, r + s), flat(cx + s, r - s, E, r + s));
      const sq = (q) => [[cx - q, r + q], [cx + q, r + q], [cx + q, r - q], [cx - q, r - q]], up = sq(s), dn = sq(e);
      for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 0]]) deep.push([[up[p][0], top, up[p][1]], [up[q][0], top, up[q][1]], [dn[q][0], low, dn[q][1]], [dn[p][0], low, dn[p][1]]]);
      clips.push(flat(cx - e, r - e, cx + e, r + e, low));
    }
  }
  return [bit(quads(plastic), 'soft', color), bit(quads(deep), 'soft', '#2b3038'), bit(quads(clips), 'solder', '#8d949c'), face(`bb:${columns}`, W, D, 0, top + 0.004, 0)];
}

/* -------------------------------------------------------------- dev boards */

const P = (name, x, y, z, more = {}) => ({ name, p: [x, y, z], ...more });
const mil = (x, y, w) => [x * 0.005 - w / 2, 5.25 - y * 0.005];          // board drawings are in thousandths of an inch
const PWM = 'PWM ~';
const digital = (n, pwm) => ({ pin: n, ...(pwm.includes(n) ? { f: PWM } : {}) });

const UNO_Y = 0.36, BOARD_T = 1.6 * MM, UNO_TOP = UNO_Y + BOARD_T + 1.62;
function unoPins() {
  const w = 13.5, pwm = [3, 5, 6, 9, 10, 11], top = (name, m, more) => { const [x, z] = mil(m, 2000, w); return P(name, x, UNO_TOP, z, { s: 1, ...more }); }, low = (name, m, more) => { const [x, z] = mil(m, 100, w); return P(name, x, UNO_TOP, z, { s: 1, ...more }); };
  const D = (n) => top(`D${n}`, n > 7 ? 1140 + (13 - n) * 100 : 1800 + (7 - n) * 100, digital(n, pwm));
  return [
    top('GND', 1040), ...[13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map(D), low('3V3', 1400, { print: '3.3V' }), low('5V', 1500), low('GND', 1600), low('GND', 1700),      // the first 17, in the order older circuits use
    D(1), D(0), top('AREF', 940), ...[0, 1, 2, 3, 4, 5].map((n) => low(`A${n}`, 2000 + n * 100, { pin: 14 + n, a: n, ...(n === 4 ? { bus: 'SDA' } : n === 5 ? { bus: 'SCL' } : {}) })),
    low('VIN', 1800), low('RESET', 1300), low('IOREF', 1200), top('SDA', 840, { net: 'A4' }), top('SCL', 740, { net: 'A5' }),
  ].map((t) => (t.a >= 4 ? { ...t, net: `A${t.a}` } : t));
}
function megaPins() {
  const w = 20, pwm = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46], top = (name, m, more) => { const [x, z] = mil(m, 2000, w); return P(name, x, UNO_TOP, z, { s: 1, ...more }); }, low = (name, m, more) => { const [x, z] = mil(m, 100, w); return P(name, x, UNO_TOP, z, { s: 1, ...more }); };
  const list = [top('GND', 1040), top('AREF', 940)];
  for (let n = 13; n >= 0; n--) list.push(top(`D${n}`, n > 7 ? 1140 + (13 - n) * 100 : 1800 + (7 - n) * 100, digital(n, pwm)));
  for (let n = 14; n <= 21; n++) list.push(top(`D${n}`, 2700 + (n - 14) * 100, { pin: n, ...(n === 20 ? { bus: 'SDA' } : n === 21 ? { bus: 'SCL' } : {}) }));
  list.push(low('IOREF', 1200), low('RESET', 1300), low('3V3', 1400, { print: '3.3V' }), low('5V', 1500), low('GND', 1600), low('GND', 1700), low('VIN', 1800));
  for (let n = 0; n < 16; n++) list.push(low(`A${n}`, (n < 8 ? 2000 : 2100) + n * 100, { pin: 54 + n, a: n }));
  for (let n = 22; n <= 53; n++) { const k = n - 22, [x, z] = mil(3700 + (k % 2) * 100, 1850 - Math.floor(k / 2) * 100, w); list.push(P(`D${n}`, x, UNO_TOP, z, { s: 1, quiet: true, ...digital(n, pwm) })); }
  for (const [name, y] of [['5V', 1950], ['GND', 250]]) for (const m of [3700, 3800]) { const [x, z] = mil(m, y, w); list.push(P(name, x, UNO_TOP, z, { s: 1, quiet: true })); }
  return list;
}
// Boards with two rows of legs that go straight into a breadboard.
const rowsOfLegs = (near, far, half, start) => [...near.map((t, i) => ({ t, x: start + i * PITCH, z: half })), ...far.map((t, i) => ({ t, x: start + i * PITCH, z: -half }))].map(({ t: [name, more = {}], x, z }) => P(name, x, 0, z, { male: true, ...more }));
const nanoPins = () => {
  const pwm = [3, 5, 6, 9, 10, 11], D = (n) => [`D${n}`, digital(n, pwm)], A = (n) => [`A${n}`, { pin: 14 + n, a: n, ...(n === 4 ? { bus: 'SDA' } : n === 5 ? { bus: 'SCL' } : {}) }];
  return rowsOfLegs([D(13), ['3V3'], ['AREF'], ...[0, 1, 2, 3, 4, 5, 6, 7].map(A), ['5V'], ['RESET'], ['GND'], ['VIN']], [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map(D).concat([['GND'], ['RESET'], D(0), D(1)]), 1.5, -3.5);
};
const espPins = () => {
  const G = (n, more = {}) => [`D${n}`, { pin: n, ...(n < 34 ? { f: PWM } : {}), ...more }];
  return rowsOfLegs([['VIN'], ['GND'], G(13), G(12), G(14), G(27), G(26), G(25), G(33), G(32), G(35), G(34), ['VN', { pin: 39 }], ['VP', { pin: 36 }], ['EN']],
    [['3V3'], ['GND'], G(15), G(2), G(4), ['RX2', { pin: 16, f: PWM }], ['TX2', { pin: 17, f: PWM }], G(5), G(18), G(19), G(21, { bus: 'SDA' }), ['RX0', { pin: 3 }], ['TX0', { pin: 1 }], G(22, { bus: 'SCL' }), G(23)], 2.5, -3.5);
};
const PI_PINS = ['3V3', '5V', 2, '5V', 3, 'GND', 4, 14, 'GND', 15, 17, 18, 27, 'GND', 22, 23, '3V3', 24, 10, 'GND', 9, 25, 11, 8, 'GND', 7, 0, 1, 5, 'GND', 6, 12, 13, 'GND', 19, 16, 26, 20, 'GND', 21];
const PI_Y = 0.3;
const piPins = () => PI_PINS.map((t, i) => {
  const x = (32.5 - 42.5) * MM + (Math.floor(i / 2) - 9.5) * PITCH, z = (3.5 - 28) * MM + (i % 2 ? -0.25 : 0.25), at_ = [x, PI_Y + BOARD_T + 1.7, z];
  return typeof t === 'number' ? { name: `GPIO${t}`, p: at_, pin: t, quiet: true, male: true, s: 1, ...([12, 13, 18, 19].includes(t) ? { f: PWM } : {}), ...(t === 2 ? { bus: 'SDA' } : t === 3 ? { bus: 'SCL' } : {}) } : { name: t, p: at_, quiet: true, male: true, s: 1 };
});

// volts: what a pin gives when it is on. top: analogRead's largest number. a0: the number A0 stands for in a sketch.
export const BOARDS = {
  arduino: { w: 13.5, d: 10.5, volts: 5, top: 1023, a0: 14, led: 13, lamp: [-1.25, -2.1], reset: [-5.55, -4.35], pins: unoPins, name: 'UNO R3', pwm: [3, 5, 6, 9, 10, 11], labelGap: 0.45 },
  arduino_mega: { w: 20, d: 10.5, volts: 5, top: 1023, a0: 54, led: 13, lamp: [-4.5, -2.1], reset: [-8.8, -4.35], pins: megaPins, name: 'MEGA 2560', pwm: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], labelGap: 0.45 },
  arduino_nano: { w: 8.9, d: 3.56, volts: 5, top: 1023, a0: 14, led: 13, lamp: [2.9, 0.45], reset: [1.75, 0], pins: nanoPins, name: 'NANO', labelGap: 0.24, labelSize: 0.17 },
  esp32: { w: 10.2, d: 5.57, volts: 3.3, top: 4095, a0: 0, led: 2, lamp: [-2.9, 0.95], reset: [-4.1, 1.75], pins: espPins, name: 'ESP32', labelGap: 0.26, labelSize: 0.18 },
  pi4: { w: 85 * MM, d: 56 * MM, volts: 3.3, top: 1023, a0: 0, led: 21, lamp: [-7.6, 4.3], reset: null, pins: piPins, name: 'Pi 4 Model B', labelGap: 0.5 },
};
export const isBoard = (kind) => !!BOARDS[kind];
export const isBreadboard = (kind) => !!BOARD_COLUMNS[kind];
export const familyOf = (kind) => (isBoard(kind) ? 'arduino' : isBreadboard(kind) ? 'breadboard' : kind);      // the flat 2D view draws a whole family alike

// The board itself: fibreglass with real holes, rounded corners, a printed face, and gold rings round the holes.
function slab(kind, color, y, holes, corner = 0.15, cut = null, hole = 0.31) {
  const b = BOARDS[kind] ?? cut, outline = rect(b.w, b.d, corner), top = new THREE.ShapeGeometry(rect(b.w - 0.06, b.d - 0.06, corner), 8);
  for (const [x, z] of holes) outline.holes.push(round(hole, x, z));
  const q = top.attributes.position, uv = top.attributes.uv;
  for (let i = 0; i < q.count; i++) uv.setXY(i, q.getX(i) / b.w + 0.5, q.getY(i) / b.d + 0.5);
  top.rotateX(-PI / 2).translate(0, y + BOARD_T + 0.003, 0);
  return [X('mask', color, outline, y, BOARD_T, 0.03, '', 14), soft(bit(top, `pcb:${kind}:${color}`, '#ffffff')),
    ...holes.map(([x, z]) => L('gold', GOLD, [[hole - 0.03, y - 0.006], [hole * 1.4, y - 0.006], [hole * 1.4, y + BOARD_T + 0.008], [hole - 0.03, y + BOARD_T + 0.008], [hole - 0.03, y - 0.006]], x, z, 28))];
}
const UNO_HOLES = [mil(550, 2000, 13.5), mil(600, 100, 13.5), mil(2600, 1400, 13.5), mil(2600, 300, 13.5)], MEGA_HOLES = [[550, 2000], [600, 100], [2600, 1400], [2600, 300], [3550, 2000], [3800, 100]].map(([x, y]) => mil(x, y, 20));
const PI_HOLES = [[3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5]].map(([x, z]) => [x * MM - 8.37, z * MM - 5.51]);
const groupRuns = (terms) => {             // neighbouring pins share one header
  const runs = [];
  for (const t of [...terms].sort((a, b) => a.p[2] - b.p[2] || a.p[0] - b.p[0])) { const r = runs.at(-1), last = r?.at(-1); if (last && Math.abs(last[1] - t.p[2]) < 0.01 && t.p[0] - last[0] < 0.55) r.push([t.p[0], t.p[2]]); else runs.push([[t.p[0], t.p[2]]]); }
  return runs;
};
function bigBoard(kind, color, mega) {
  const b = BOARDS[kind], y = UNO_Y, top = y + BOARD_T, terms = b.pins(), left = -b.w / 2, edge = terms.filter((t) => !t.quiet), block = terms.filter((t) => t.quiet), [lx, lz] = b.lamp, [rx, rz] = b.reset;
  const from = mega ? -3.25 : 0;
  return [
    ...slab(kind, color, y, mega ? MEGA_HOLES : UNO_HOLES), ...groupRuns(edge).flatMap((r) => sockets(r, top)), ...(block.length ? sockets(block.map((t) => [t.p[0], t.p[2]]), top) : []),
    ...terms.map((t) => C('solder', TIN, 0.1, y - 0.16, y + 0.02, t.p[0], t.p[2], 8)), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => C('soft', '#1b1d21', 0.34, 0, y, a * (b.w / 2 - 0.7), e * (b.d / 2 - 0.95), 18)),
    ...at(usbB(), left - 1.22, top, -2.55), ...at(barrel(), left - 0.35, top, 3.55),
    ...(mega ? chip(2.4, 0.3, 2.9, 2.9, top, 25, { h: 0.26, ends: 25, text: 'MEGA2560', size: 0.3 }) : [B('black', '#111317', 7.1, 0.34, 1.75, 1.95, top, 2.1, 0.03), ...chip(1.95, 2.1, 6.85, 1.32, top + 0.3, 14, { h: 0.62, lift: 0.14, text: 'ATMEGA328P', size: 0.5 })]),
    ...crystal(from - 2.6, 0.35, top), ...chip(from - 3.05, -1.2, 1.35, 1.35, top, 8, { h: 0.2, ends: 8, text: '16U2', size: 0.3 }),
    ...[[-4.9, 1.1], [-3.5, 1.55]].flatMap(([x, z]) => [L('alu', '#cdd2d8', [[0, top + 0.12], [0.62, top + 0.12], [0.62, top + 0.34], [0.57, top + 0.4], [0.62, top + 0.46], [0.62, top + 1.2], [0.56, top + 1.27], [0, top + 1.27]], from + x, z, 30), B('black', '#131519', 1.3, 0.14, 1.3, from + x, top, z, 0.03), B('print', '#23262b', 0.34, 0.01, 1.05, from + x - 0.36, top + 1.27, z, 0)]),
    ...at([B('black', INK, 1.3, 0.34, 0.75, 0, 0.02, 0, 0.04), B('solder', TIN, 0.62, 0.05, 0.45, 0, 0, -0.55, 0.01), ...[-0.45, 0, 0.45].map((x) => B('solder', TIN, 0.16, 0.05, 0.4, x, 0, 0.5, 0.01))], from - 5.2, top, 2.35, PI / 2),
    ...tact(rx, rz, top, 'reset', '#c8322f'), ...lamp(lx, lz, top, '#ffb52e', 'L'), ...lamp(lx, lz + 0.55, top, '#ffb52e', 'TX'), ...lamp(lx, lz + 1, top, '#ffb52e', 'RX'), ...lamp(b.w / 2 - 1.25, -0.9, top, '#38e070', 'ON'),
    ...pinsUp([0, 1, 2].flatMap((i) => [[b.w / 2 - 0.55, 0.15 + i * PITCH], [b.w / 2 - 1.05, 0.15 + i * PITCH]]), top, null, 0.7),
    ...Array.from({ length: mega ? 18 : 12 }, (_, i) => smd(from - 1.2 + (i % 6) * 0.62, -0.75 - Math.floor(i / 6) * 0.45, top, i % 3 ? '#2a2c30' : '#b98b5a', i % 2 ? PI / 2 : 0)).flat(),
  ];
}
const build = {
  arduino: (v, color) => bigBoard('arduino', color, false),
  arduino_mega: (v, color) => bigBoard('arduino_mega', color, true),
  arduino_nano(v, color) {
    const b = BOARDS.arduino_nano, y = 0.66, top = y + BOARD_T, terms = b.pins();
    return [...slab('arduino_nano', color, y, [[-4.1, -1.47], [-4.1, 1.47], [4.15, -1.47], [4.15, 1.47]], 0.08, null, 0.17), ...[-1.5, 1.5].map((z) => B('black', '#15171a', 7.5, 0.48, 0.5, 0, y - 0.48, z, 0.05)), ...terms.flatMap((t) => [pinDown(t.p[0], t.p[2], top + 0.14), C('solder', TIN, 0.13, top, top + 0.1, t.p[0], t.p[2], 10)]),
      ...at(usbMini(1.5, 0.78, 1.8), -b.w / 2 - 0.25, top, 0), ...at(chip(0, 0, 1.38, 1.38, 0, 8, { h: 0.2, ends: 8, text: '328P', size: 0.34 }), -0.15, top, 0, PI / 4), ...tact(1.75, 0, top, 'reset', '#e9ecef').map((p) => { p.g.translate(-1.75, -top, 0).scale(0.55, 0.55, 0.55).translate(1.75, top, 0); return p; }),
      ...at([X('steel', STEEL, rect(0.9, 0.36, 0.15), 0, 0.2, 0.04)], -1.75, top, 0, PI / 2), ...lamp(2.9, 0.45, top, '#ffb52e', 'L'), ...lamp(2.9, -0.05, top, '#38e070', 'ON'), ...lamp(2.9, -0.5, top, '#ffb52e', 'TX'), ...[[3.5, 0.3], [3.5, -0.3], [-2.6, 0.7], [-2.6, -0.7], [1, 0.95], [1, -0.95]].flatMap(([x, z]) => smd(x, z, top))];
  },
  esp32(v, color) {
    const b = BOARDS.esp32, y = 0.66, top = y + BOARD_T, terms = b.pins();
    return [...slab('esp32', color, y, [[-4.72, -2.4], [-4.72, 2.4], [4.72, -2.4], [4.72, 2.4]], 0.12, null, 0.24), ...[-2.5, 2.5].map((z) => B('black', '#15171a', 7.5, 0.48, 0.5, 0, y - 0.48, z, 0.05)), ...terms.flatMap((t) => [pinDown(t.p[0], t.p[2], top + 0.14), C('solder', TIN, 0.13, top, top + 0.1, t.p[0], t.p[2], 10)]),
      B('mask', '#14161a', 5, 0.16, 3.5, 2.4, top, 0, 0.02), B('steel', STEEL, 3.5, 0.52, 3.15, 1.85, top + 0.14, 0, 0.09), ...[-1, 1].map((s) => B('steel', '#aeb4bb', 3.2, 0.03, 0.06, 1.85, top + 0.655, s * 1.4, 0)), words('WROOM-32\n2.4 GHz  Wi-Fi + BT', 2.9, 1.1, 1.85, top + 0.668, 0, { ink: '#4c525a', size: 0.6 }),
      ...Array.from({ length: 6 }, (_, i) => B('gold', GOLD, 0.08, 0.02, 2.5, 4 + i * 0.16, top + 0.16, i % 2 ? 0.14 : -0.14, 0)), ...at(usbMini(1.5, 0.52, 1.1), -b.w / 2 - 0.12, top, 0),
      ...[[-4.1, 1.75, 'reset', 'EN'], [-4.1, -1.75, 'boot', 'BOOT']].flatMap(([x, z, tag]) => tact(0, 0, 0, tag, '#e9ecef').map((p) => { p.g.scale(0.6, 0.6, 0.6).translate(x, top, z); return p; })),
      ...at(chip(0, 0, 0.9, 0.9, 0, 7, { h: 0.17, ends: 7 }), -2.5, top, -0.5), ...at([B('black', INK, 1.1, 0.32, 0.62, 0, 0, 0, 0.04), B('solder', TIN, 0.5, 0.05, 0.3, 0, 0, -0.42, 0)], -2.5, top, -1.6), ...lamp(-2.9, 0.95, top, '#3c8dff', 'L'), ...lamp(-2.9, 1.5, top, '#ff4038', 'ON'), ...[[-1.3, 0.9], [-1.3, 0.4], [-1.3, -0.4], [-1.3, -0.9], [-3.4, 0.3]].flatMap(([x, z]) => smd(x, z, top))];
  },
  pi4(v, color) {
    const b = BOARDS.pi4, y = PI_Y, top = y + BOARD_T, terms = b.pins(), ink = (t) => (t.name === '5V' ? '#d92f2f' : t.name === '3V3' ? '#f08a24' : t.name === 'GND' ? '#111316' : t.bus ? '#2f6fe0' : '#2fa35a'), right = b.w / 2;
    const fins = Array.from({ length: 7 }, (_, i) => B('alu', '#b9c0c8', 2.9, 0.75, 0.17, 0, 0.26, -1.2 + i * 0.4, 0.03));
    return [...slab('pi4', color, y, PI_HOLES, 0.6), ...PI_HOLES.map(([x, z]) => C('soft', '#1b1d21', 0.3, 0, y, x, z, 16)), ...pinsUp(terms.map((t) => [t.p[0], t.p[2]]), top, terms.map(ink)),
      ...at([B('steel', '#b9bfc6', 2.9, 0.26, 2.9, 0, 0, 0, 0.05), B('alu', '#aab1b9', 2.9, 0.1, 2.9, 0, 0.24, 0, 0.02), ...fins], -2.6, top, 0.3), ...chip(0.75, 0.6, 2.2, 2.9, top, 12, { h: 0.2, ends: 12, text: '4GB LPDDR4', size: 0.26 }), B('steel', STEEL, 2.3, 0.3, 1.8, -6.35, top, -2.2, 0.08), words('Wi-Fi  BT 5.0', 1.9, 0.5, -6.35, top + 0.306, -2.2, { ink: '#525860' }),
      ...at(usbA('#1f63c9'), right + 0.45, top, -0.1, PI), ...at(usbA('#1b1d21'), right + 0.45, top, 3.45, PI), ...at(ethernet(), right + 0.45, top, -3.55, PI),
      ...at(usbC(), (11.2 - 42.5) * MM, top, b.d / 2 + 0.12, PI / 2), ...[26, 39.5].flatMap((x) => at(hdmi(), (x - 42.5) * MM, top, b.d / 2 + 0.12, PI / 2)), ...at([C('black', '#17191d', 0.6, 0, 1.15, 0, 0, 24), L('gold', GOLD, [[0.3, 1.15], [0.42, 1.15], [0.42, 1.2], [0.3, 1.2], [0.3, 1.15]])], (54 - 42.5) * MM, top, b.d / 2 - 0.85),
      ...[[-7.9, 0, 0], [3, 3.6, PI]].flatMap(([x, z, t]) => at([B('black', '#e7e9ea', 0.5, 1.05, 4.2, 0, 0, 0, 0.05), B('black', '#15171a', 0.3, 0.3, 4.4, 0, 1.02, 0, 0.04)], x + (t ? 0.2 : 0), top, z, t)),
      ...lamp(-7.6, 4.3, top, '#38e070', 'L'), ...lamp(-7.6, 3.75, top, '#ff4038', 'ON'), ...chip(3.1, -1.1, 1.3, 1.3, top, 9, { h: 0.18, ends: 9 }), ...Array.from({ length: 14 }, (_, i) => smd(-0.8 + (i % 7) * 0.6, 2.7 + Math.floor(i / 7) * 0.5, top, i % 2 ? '#2a2c30' : '#b98b5a', i % 3 ? PI / 2 : 0)).flat()];
  },
  breadboard: (v, color) => breadboard('breadboard', color),
  breadboard_half: (v, color) => breadboard('breadboard_half', color),
  breadboard_full: (v, color) => breadboard('breadboard_full', color),
};

// What boardSkin (gloss-materials.js) needs to print a board's face.
export function boardFace(kind) {
  const b = BOARDS[kind];
  if (!b) return MODULE_FACES[kind];
  const big = kind === 'arduino' || kind === 'arduino_mega', m = kind === 'arduino_mega' ? -3.25 : 0, chips = {
    arduino: [{ x: 1.95, z: 2.1, w: 7, d: 1.9 }, { x: -3.05, z: -1.2, w: 1.4, d: 1.4 }], arduino_mega: [{ x: 2.4, z: 0.3, w: 3, d: 3 }, { x: -6.3, z: -1.2, w: 1.4, d: 1.4 }],
    arduino_nano: [{ x: -0.15, z: 0, w: 1.5, d: 1.5 }], esp32: [{ x: 1.85, z: 0, w: 3.5, d: 3.2 }, { x: -2.5, z: -0.5, w: 1, d: 1 }], pi4: [{ x: -2.6, z: 0.3, w: 3, d: 3 }, { x: 0.75, z: 0.6, w: 2.2, d: 2.9 }, { x: 3.1, z: -1.1, w: 1.3, d: 1.3 }],
  }[kind];
  return { w: b.w, d: b.d, pins: b.pins(), chips, holes: kind === 'arduino' ? UNO_HOLES : kind === 'arduino_mega' ? MEGA_HOLES : kind === 'pi4' ? PI_HOLES : [], labelGap: b.labelGap, labelSize: b.labelSize, notes: big ? [[b.name, 3.1 + m * -0.6, -2.45, 0.85], ['DIGITAL (PWM ~)', 3.2 + m * 0.4, -3.35, 0.3], ['POWER', 0.9 + m, 3.65, 0.28], ['ANALOG IN', 4.5 + m * 0.5, 3.65, 0.28], ['L', b.lamp[0] - 0.42, b.lamp[1], 0.28], ['TX', b.lamp[0] - 0.45, b.lamp[1] + 0.55, 0.24], ['RX', b.lamp[0] - 0.45, b.lamp[1] + 1, 0.24], ['ON', b.w / 2 - 1.75, -0.9, 0.26], ['RESET', b.reset[0] + 1.3, b.reset[1], 0.24, PI / 2], ['5V LOGIC  16 MHz', -2.6 + m, 1.15, 0.2]]
    : kind === 'pi4' ? [[b.name, 1.2, -2.6, 0.55], ['GPIO', -6.6, -4.7, 0.3]] : kind === 'esp32' ? [['EN', -4.1, 1.05, 0.2], ['BOOT', -4.1, -1.05, 0.2]] : [['NANO', 3.9, 0, 0.28, PI / 2]] };
}

/* ------------------------------------------------------------- small modules */

// A little board of its own color, for sensors and displays: printed like the big ones.
const moduleBoard = (kind, y, holes = []) => slab(kind, MODULE_FACES[kind].color, y, holes, 0.12, MODULE_FACES[kind]);
const pinRow = (names, x0, y, z, more = {}) => names.map((n, i) => ({ name: n, p: [x0 + i * PITCH, y, z], ...(['SDA', 'SCL'].includes(n) ? { bus: n } : {}), ...more }));
const MODULE_FACES = {
  ultrasonic: { w: 8.9, d: 4, color: '#1450a3', pins: [], chips: [{ x: -0.1, z: 0.3, w: 1.1, d: 0.8 }], notes: [['HC-SR04', 0, -1.15, 0.5], ['T', -1.75, 1.6, 0.35], ['R', 1.75, 1.6, 0.35]] },
  ir: { w: 6.2, d: 2.8, color: '#16324f', pins: [], chips: [{ x: 0.4, z: 0, w: 1, d: 0.8 }], notes: [['IR SENSOR', 0.4, 0.95, 0.32], ['OUT GND VCC', 2, -1, 0.2]] },
  oled: { w: 5.4, d: 5.4, color: '#1a2f5c', pins: [], chips: [{ x: 0, z: 1.9, w: 1.6, d: 0.3 }], notes: [['GND VCC SCL SDA', 0, 2, 0.24]] },
  lcd: { w: 15.7, d: 7.1, color: '#0f6b46', pins: [], chips: [{ x: -4, z: -3, w: 2, d: 0.4 }], notes: [['LCD 16 x 2   I2C', 4.5, 3.1, 0.34]] },
  neopixel: { w: 10.1, d: 2, color: '#15171b', pins: [], chips: [{ x: 0, z: 0.7, w: 8, d: 0.1 }], notes: [['8 x RGB', 3.3, 0.78, 0.26], ['DIN 5V GND', -4, -0.8, 0.2]] },
};

/* ---------------------------------------------------------------- the parts */

function ohmBands(ohms) {
  let value = Math.max(1, Math.round(ohms)), power = 0;
  while (value >= 100) { value = Math.round(value / 10); power++; }
  if (value < 10) { value *= 10; power--; }
  return [Math.floor(value / 10), value % 10, Math.max(0, Math.min(9, power))];
}
export const prettyOhms = (ohms) => (ohms >= 1e6 ? `${+(ohms / 1e6).toFixed(2)} MΩ` : ohms >= 1000 ? `${+(ohms / 1000).toFixed(2)} kΩ` : `${ohms} Ω`);

const axialLeads = (half, y, body) => [-1, 1].map((s) => T('solder', TIN, [[s * half, 0, 0], [s * half, y - 0.14, 0], [s * (half - 0.14), y, 0], [s * (body / 2 - 0.05), y, 0]], 0.045, '', 14));
const to92 = (text, color) => { const s = new THREE.Shape(); s.absarc(0, 0, 0.47, -PI * 0.16, PI * 1.16, false); s.closePath(); return [X('black', color, s, 0.55, 0.95, 0.03, '', 24), ...upright([words(text, 0.72, 0.5, 0, 0.226, 0, { ink: '#c6ccd2', size: 0.6 })], 1.05), ...[-0.5, 0, 0.5].map((x) => T('solder', TIN, [[x, 0, 0], [x, 0.18, 0], [x * 0.52, 0.42, 0], [x * 0.52, 0.6, 0]], 0.05, '', 8, 6))]; };
const to220 = (text, color) => { const tab = rect(2, 1.3, 0.08, 0, 0); tab.holes.push(round(0.36, 0, -0.12)); return [B('black', color, 2, 1.8, 0.62, 0, 0.9, 0.06, 0.05), ...upright([X('alu', '#c6ccd4', tab, 0, 0.13, 0.02), ], 3.25, -0.33), B('alu', '#c6ccd4', 2, 1.9, 0.13, 0, 0.9, -0.27, 0.02), ...upright([words(text, 1.6, 0.9, 0, 0, 0, { ink: '#c6ccd2', size: 0.62 })], 1.85, 0.376), ...[-0.5, 0, 0.5].flatMap((x) => [B('solder', TIN, 0.24, 0.35, 0.1, x, 0.65, 0.04, 0.01), B('solder', TIN, 0.13, 0.68, 0.1, x, 0, 0.04, 0.01)])]; };

const cellPack = (color, n) => {           // AA cells lying side by side in a tray, each against a real spring
  const r = n > 2 ? 0.25 : n > 1 ? 0.38 : 0.55, out = [B('black', '#16181c', 4.1, 0.34, 1.75, 0, 0, 0, 0.06), ...[-1, 1].flatMap((s) => [B('black', '#16181c', 0.16, 1.2, 1.75, s * 1.97, 0, 0, 0.04), B('black', '#16181c', 4.1, 0.75, 0.1, 0, 0, s * 0.83, 0.03)])];
  for (let i = 0; i < n; i++) {
    const z = (i - (n - 1) / 2) * r * 2.12, y = 0.36 + r;
    out.push(...at([...tip([L('enamel', color, [[0, -1.35], [r, -1.35], [r, 0.9], [0, 0.9]], 0, 0, 28), L('enamel', '#22252b', [[0, 0.89], [r, 0.89], [r, 1.4], [r * 0.92, 1.45], [0, 1.45]], 0, 0, 28), L('steel', TIN, [[0, 1.4], [r * 0.36, 1.45], [r * 0.34, 1.6], [0, 1.63]], 0, 0, 20), L('steel', TIN, [[0, -1.42], [r * 0.9, -1.4], [r * 0.96, -1.34], [0, -1.34]], 0, 0, 24)])], 0.1, y, z));
    out.push(T('steel', TIN, Array.from({ length: 26 }, (_, k) => [-1.86 + k * 0.021, y + Math.cos(k * 1.3) * r * (0.62 - k * 0.008), z + Math.sin(k * 1.3) * r * (0.62 - k * 0.008)]), 0.022, '', 78, 5));
  }
  return out;
};
const posts = () => [L('gold', GOLD, [[0, 1.18], [0.24, 1.18], [0.24, 1.3], [0.16, 1.34], [0.18, 1.5], [0, 1.52]], 1.55, 0, 24), L('gold', GOLD, [[0.1, 1.18], [0.26, 1.18], [0.28, 1.5], [0.2, 1.5], [0.17, 1.28], [0.1, 1.28]], -1.55, 0, 6), words('+', 0.34, 0.34, 1.55, 1.22, 0.52, { ink: '#ffffff', size: 1 }), words('−', 0.34, 0.34, -1.55, 1.22, 0.52, { ink: '#ffffff', size: 1 })];

Object.assign(build, {
  battery(v, color) {
    const top = posts();
    if (v.volts <= 6 && (v.volts * 2) % 3 === 0) return [...cellPack(color, Math.round(v.volts / 1.5)), ...[-1, 1].map((s) => B('black', '#16181c', 0.7, 0.3, 0.7, s * 1.55, 0.9, 0, 0.05)), ...top];
    if (v.volts === 9) return [B('enamel', '#23262c', 4, 1.18, 1.72, 0, 0, 0, 0.16), B('enamel', color, 2.5, 1.2, 1.74, 0.35, -0.01, 0, 0.16), B('steel', TIN, 0.1, 1.1, 1.64, 1.98, 0.04, 0, 0.04), B('steel', TIN, 0.1, 1.1, 1.64, -1.98, 0.04, 0, 0.04), words('9V', 1.5, 0.95, 0.35, 1.196, 0, { ink: '#ffffff', size: 1 }), ...top];
    return [B('plastic', '#b9c0c9', 3.9, 1.12, 1.7, 0, 0.02, 0, 0.3), B('enamel', color, 2.3, 1.14, 1.72, 0, 0.015, 0, 0.3), B('soft', '#e9b92c', 0.55, 1.15, 1.6, 1.65, 0.01, 0, 0.2), words(`LiPo ${v.volts} V`, 1.9, 0.6, 0, 1.162, 0, { ink: '#ffffff', size: 0.8 }), ...[-1, 1].map((s) => B('black', '#16181c', 0.62, 0.14, 0.62, s * 1.55, 1.06, 0, 0.03)), ...top];
  },
  resistor(v, color) {
    const half = v.span / 2, l = Math.min(1.24, v.span - 0.35), y = 0.5, e = l / 2, [a, b, m] = ohmBands(v.ohms), lump = (r) => [[0, -e], [r * 0.6, -e], [r * 0.95, -e + l * 0.05], [r, -e + l * 0.12], [r, -e + l * 0.2], [r * 0.82, -e + l * 0.29], [r * 0.82, e - l * 0.29], [r, e - l * 0.2], [r, e - l * 0.12], [r * 0.95, e - l * 0.05], [r * 0.6, e], [0, e]];
    const ring = (x, r, c) => L('ceramic', c, [[r - 0.02, x - l * 0.038], [r + 0.006, x - l * 0.038], [r + 0.006, x + l * 0.038], [r - 0.02, x + l * 0.038]], 0, 0, 32);
    return [...axialLeads(half, y, l), ...at(tip([L('ceramic', color, lump(0.24), 0, 0, 36), ring(-e + l * 0.16, 0.24, BAND_COLORS[a]), ring(-l * 0.13, 0.197, BAND_COLORS[b]), ring(l * 0.03, 0.197, BAND_COLORS[m]), ring(e - l * 0.16, 0.24, '#d4a62f')]), 0, y, 0)];
  },
  led(v, color) {
    const dome = [[0, 0.8], [0.57, 0.8], [0.57, 0.95], [0.5, 0.98], [0.5, 1.45], ...Array.from({ length: 9 }, (_, i) => [0.5 * Math.cos((i + 1) * PI / 18), 1.45 + 0.5 * Math.sin((i + 1) * PI / 18)])];
    return [L('epoxy', color, dome, 0, 0, 40, 'lens'), lead(-0.25, 0, 0.85), lead(0.25, 0, 0.85), B('solder', TIN, 0.1, 0.42, 0.14, -0.14, 0.82, 0, 0.01), B('solder', TIN, 0.24, 0.34, 0.22, 0.13, 0.82, 0, 0.02), L('chrome', TIN, [[0.03, 1.15], [0.1, 1.15], [0.2, 1.3], [0.17, 1.3], [0.08, 1.18], [0.03, 1.18]], 0.11, 0, 20), B('glow', color, 0.1, 0.05, 0.1, 0.11, 1.18, 0, 0.01, 'die'), T('gold', GOLD, [[0.11, 1.23, 0], [0.02, 1.4, 0], [-0.13, 1.24, 0]], 0.01, '', 10, 4)];
  },
  diode: (v, color) => [...axialLeads(0.5, 0.4, 0.8), ...at(tip([L('black', color, [[0, -0.42], [0.18, -0.42], [0.22, -0.38], [0.22, 0.38], [0.18, 0.42], [0, 0.42]], 0, 0, 32), L('print', '#dfe3e8', [[0.2, 0.2], [0.225, 0.2], [0.225, 0.31], [0.2, 0.31]], 0, 0, 32)]), 0, 0.4, 0)],
  bulb(v, color) {
    const glass = [[0.42, 0.82], [0.44, 1], [0.6, 1.3], [0.76, 1.65], [0.78, 1.95], [0.68, 2.3], [0.46, 2.57], [0.22, 2.68], [0, 2.7]], thread = [[0.3, 0.22], [0.44, 0.3], ...Array.from({ length: 10 }, (_, i) => [i % 2 ? 0.5 : 0.44, 0.34 + i * 0.048]), [0.46, 0.84], [0.4, 0.86]];
    return [L('clear', color, glass, 0, 0, 44, 'lens'), L('copper', BRASS, thread, 0, 0, 36), L('ceramic', '#1b1d21', [[0, 0.16], [0.24, 0.18], [0.32, 0.24], [0, 0.24]], 0, 0, 24), L('solder', TIN, [[0, 0.1], [0.12, 0.12], [0.14, 0.18], [0, 0.18]], 0, 0, 16), lead(-0.5, 0, 0.34), lead(0.5, 0, 0.34), ...[-1, 1].map((s) => T('solder', TIN, [[s * 0.1, 0.84, 0], [s * 0.12, 1.3, 0], [s * 0.3, 1.8, 0]], 0.014, '', 10, 5)), L('clear', '#dfe8ee', [[0, 0.84], [0.16, 0.86], [0.1, 1.1], [0.06, 1.3], [0, 1.32]], 0, 0, 16), T('glow', '#ffcf7a', Array.from({ length: 41 }, (_, i) => [-0.3 + i * 0.015, 1.82 + Math.sin(i * 0.0785) * 0.08 + Math.cos(i * 1.9) * 0.035, Math.sin(i * 1.9) * 0.035]), 0.012, 'die', 120, 5)];
  },
  switch: (v, color) => [lead(-0.5, 0, 0.3), lead(0.5, 0, 0.3), B('black', color, 1.75, 0.72, 0.95, 0, 0.26, 0, 0.05), B('steel', STEEL, 1.8, 0.06, 1, 0, 0.96, 0, 0.02), L('steel', TIN, [[0.2, 1], [0.34, 1], ...Array.from({ length: 8 }, (_, i) => [i % 2 ? 0.34 : 0.31, 1.04 + i * 0.05]), [0.3, 1.44], [0.2, 1.44]], 0, 0, 28), X('steel', STEEL, toothed(0.5, 6, 0), 1.02, 0.12, 0.03), L('chrome', TIN, [[0, 1.2], [0.1, 1.2], [0.12, 1.6], [0.17, 2], [0.19, 2.15], [0.15, 2.28], [0, 2.32]], 0, 0, 24, 'lever')],
  button: (v, color) => [...[[-0.5, -0.3], [-0.5, 0.3], [0.5, -0.3], [0.5, 0.3]].map(([x, z]) => T('solder', TIN, [[x, 0, z], [x * 1.12, 0.14, z], [x * 1.06, 0.34, z]], 0.05, '', 6, 6)), B('black', '#1c1e23', 1.2, 0.46, 1.2, 0, 0.3, 0, 0.05), B('steel', STEEL, 1.22, 0.06, 1.22, 0, 0.74, 0, 0.02), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ball('black', '#0e0f11', 0.07, a * 0.46, 0.8, b * 0.46, '', 0.5)), L('plastic', color, [[0, 0.76], [0.2, 0.76], [0.2, 0.9], [0.42, 0.92], [0.44, 0.98], [0.44, 1.16], [0.39, 1.24], [0, 1.28]], 0, 0, 36, 'cap')],
  pot: (v, color) => [...[-0.5, 0, 0.5].map((x) => T('solder', TIN, [[x, 0, 0], [x, 0.2, 0], [x, 0.36, 0]], 0.055, '', 3, 6)), B('mask', '#7a4a22', 1.6, 0.08, 1.3, 0, 0.3, 0, 0.02), L('steel', STEEL, [[0, 0.36], [0.8, 0.36], [0.82, 0.4], [0.82, 0.68], [0.76, 0.76], [0, 0.76]], 0, 0, 44), L('steel', TIN, [[0, 0.76], [0.28, 0.76], ...Array.from({ length: 6 }, (_, i) => [i % 2 ? 0.28 : 0.25, 0.8 + i * 0.04]), [0, 1.02]], 0, 0, 28), ...knob('knob', 0.62, 0.75, color).map((p) => { p.g.translate(0, 1.04, 0); return p; })],
  ldr(v, color) {
    const path = []; for (let i = 0; i <= 8; i++) { const x = -0.32 + i * 0.08, e = Math.sqrt(0.36 * 0.36 - Math.min(0.1296, x * x)) * 0.92; path.push([x, 0.63, i % 2 ? e : -e], [x, 0.63, i % 2 ? -e : e]); }
    return [lead(-0.25, 0, 0.52), lead(0.25, 0, 0.52), L('ceramic', '#efe6d4', [[0, 0.5], [0.48, 0.5], [0.5, 0.52], [0.5, 0.6], [0.47, 0.62], [0, 0.62]], 0, 0, 36), T('ceramic', color, path, 0.022, '', 110, 5), ...[-0.4, 0.4].map((x) => B('solder', TIN, 0.1, 0.02, 0.4, x, 0.615, 0, 0)), L('clear', '#f5ead0', [[0.48, 0.52], [0.505, 0.54], [0.5, 0.68], [0.4, 0.72], [0, 0.73]], 0, 0, 32)];
  },
  capacitor: (v, color) => { const h = 1.15 + Math.min(1, v.uf / 1000) * 0.6, t = 0.28 + h; return [lead(-0.25, 0, 0.3), lead(0.25, 0, 0.3), L('black', '#14161a', [[0, 0.26], [0.42, 0.26], [0.42, 0.3], [0, 0.3]], 0, 0, 30), L('enamel', color, [[0, 0.28], [0.46, 0.28], [0.5, 0.33], [0.5, 0.42], [0.44, 0.47], [0.44, 0.5], [0.5, 0.56], [0.5, t - 0.06], [0.46, t], [0.4, t]], 0, 0, 44), L('alu', TIN, [[0, t - 0.03], [0.41, t - 0.03], [0.41, t + 0.005], [0, t + 0.005]], 0, 0, 32), ...[0, 1, 2].map((i) => at([B('soft', '#767c84', 0.34, 0.012, 0.03, 0.17, 0, 0, 0)], 0, t + 0.002, 0, i * TAU / 3)).flat(), soft(bit(new THREE.CylinderGeometry(0.504, 0.504, h - 0.42, 12, 1, true, PI * 0.36, 0.8).translate(0, 0.28 + h * 0.5 + 0.09, 0), 'print', '#e6eaee'))]; },
  npn: (v, color) => to92('NPN\n2N2222', color),
  mosfet: (v, color) => to220('MOSFET\nIRLZ44N', color),
  relay(v, color) {
    const wind = Array.from({ length: 15 }, (_, i) => [[0.36, -0.7 + i * 0.1], [0.41, -0.65 + i * 0.1]]).flat();
    return [...[[-1, -0.5], [1, -0.5], [-1, 0.5], [0, 0.5], [1, 0.5]].map(([x, z]) => B('solder', TIN, 0.14, 0.42, 0.09, x, 0, z, 0.02)), B('black', '#15171b', 2.95, 0.22, 1.85, 0, 0.3, 0, 0.04), B('clear', color, 2.9, 1.6, 1.8, 0, 0.42, 0, 0.08, 'lens'),
      ...at(tip([L('copper', COPPER, [[0.3, -0.75], ...wind, [0.3, 0.85]], 0, 0, 30), L('plastic', '#f0f2f3', [[0, -0.85], [0.5, -0.85], [0.5, -0.76], [0, -0.76]], 0, 0, 28), L('plastic', '#f0f2f3', [[0, 0.84], [0.5, 0.84], [0.5, 0.93], [0, 0.93]], 0, 0, 28), L('steel', STEEL, [[0, -1], [0.14, -1], [0.14, 1.04], [0, 1.04]], 0, 0, 16)]), -0.25, 1.05, -0.2),
      B('steel', STEEL, 0.07, 1.15, 0.7, -1.28, 0.5, -0.2, 0.01), B('steel', TIN, 2, 0.06, 0.6, -0.2, 1.66, -0.2, 0.02, 'armature'), B('copper', BRASS, 0.9, 0.03, 0.3, 0.9, 1.64, 0.15, 0.01, 'armature'), C('solder', TIN, 0.08, 1.58, 1.64, 1.2, 0.15, 12, 'armature'), B('copper', BRASS, 0.3, 0.03, 0.4, 1.2, 1.35, 0.3, 0), B('copper', BRASS, 0.3, 0.03, 0.4, 1.2, 1.86, 0.3, 0), C('solder', TIN, 0.08, 1.38, 1.43, 1.2, 0.15, 12), words('5V RELAY\n10A 250V~', 2, 0.9, 0, 2.03, 0.1, { ink: '#f2f6fa', size: 0.7 })];
  },
  buzzer: (v, color) => [lead(-0.5, 0, 0.35), lead(0.5, 0, 0.35), L('black', color, [[0, 0.3], [0.9, 0.3], [0.94, 0.34], [0.94, 1.3], [0.86, 1.42], [0.2, 1.42], [0.18, 1.38], [0.18, 1.2], [0, 1.2]], 0, 0, 44), L('steel', TIN, [[0, 1.16], [0.17, 1.16], [0.17, 1.21], [0, 1.21]], 0, 0, 20), words('+', 0.34, 0.34, -0.55, 1.426, 0, { ink: '#f1f3f5', size: 1 }), words('BUZZER', 0.9, 0.24, 0.05, 1.426, 0.55, { ink: '#8d959d', size: 0.8 })],
  ntc: (v, color) => [lead(-0.25, 0, 0.5), lead(0.25, 0, 0.5), L('ceramic', color, [[0, 0.42], [0.2, 0.45], [0.3, 0.6], [0.31, 0.78], [0.22, 0.95], [0, 1]], 0, 0, 30)],
  ceramic: (v, color) => [lead(-0.25, 0, 0.5), lead(0.25, 0, 0.5), ...upright([L('ceramic', color, [[0, -0.16], [0.24, -0.15], [0.42, -0.09], [0.47, 0], [0.42, 0.09], [0.24, 0.15], [0, 0.16]], 0, 0, 32), words(v.nf >= 100 ? '104' : v.nf >= 10 ? '103' : '102', 0.5, 0.26, 0, 0.17, 0, { ink: '#3a2410', size: 0.9 })], 0.85)],
  inductor(v, color) {
    const n = Math.round(12 + Math.min(14, v.mh / 12)), R = 0.72, r = 0.3, pts = Array.from({ length: n * 9 + 1 }, (_, i) => { const a = (i / (n * 9)) * TAU * 0.92 + PI * 0.58, b = (i / 9) * TAU, q = R + Math.cos(b) * r; return [Math.cos(a) * q, 1.1 + Math.sin(a) * q, Math.sin(b) * r]; });
    return [T('solder', TIN, [[-0.5, 0, 0], [-0.5, 0.2, 0.02], [pts.at(-1)[0], 0.3, pts.at(-1)[2]]], 0.05, '', 10, 6), T('solder', TIN, [[0.5, 0, 0], [0.5, 0.2, 0.02], [pts[0][0] * 0.9, 0.3, pts[0][2]]], 0.05, '', 10, 6), bit(new THREE.TorusGeometry(R, 0.23, 16, 48).translate(0, 1.1, 0), 'ferrite', color), T('copper', COPPER, pts, 0.055, '', n * 14, 7)];
  },
  regulator: (v, color) => [...to220(`L78${String(Math.round(v.out)).padStart(2, '0')}\n${v.out} V`, color), ...Array.from({ length: 6 }, (_, i) => B('alu', '#8f979f', 0.1, 2.6, 0.9, -1.25 + i * 0.5, 1, -0.84, 0.02)), B('alu', '#8f979f', 2.7, 2.6, 0.12, 0, 1, -0.42, 0.02)],
  tmp36: (v, color) => to92('TMP36', color),
  motor(v, color) {
    const s = v.size, r = s * 0.5, l = s * 0.7;
    return [...tip([L('steel', color, [[0, -l], [r * 0.9, -l], [r, -l + s * 0.06], [r, l - s * 0.06], [r * 0.9, l], [0, l]], 0, 0, 48), L('black', '#22252b', [[0, -l - s * 0.07], [r * 0.82, -l - s * 0.07], [r * 0.82, -l + 0.01], [0, -l + 0.01]], 0, 0, 36), L('steel', STEEL, [[0, l], [s * 0.26, l], [s * 0.26, l + s * 0.1], [s * 0.22, l + s * 0.13], [0, l + s * 0.13]], 0, 0, 30), L('chrome', TIN, [[0, l], [s * 0.1, l], [s * 0.1, l + v.shaft - 0.03], [s * 0.08, l + v.shaft], [0, l + v.shaft]], 0, 0, 24, 'shaft')]),
      ...[-1, 1].flatMap((z) => [B('enamel', '#5b626c', s * 0.5, s * 0.13, s * 0.42, 0, -r, z * s * 0.6, 0.04), C('black', '#15171a', s * 0.08, -r + s * 0.125, -r + s * 0.135, 0, z * s * 0.68, 18), B('copper', BRASS, s * 0.16, s * 0.1, s * 0.12, -s * 0.78, -s * 0.05, z * s * 0.25, 0.01)]), B('enamel', '#5b626c', s * 0.5, s * 0.2, s * 0.8, 0, -r, 0, 0.04), B('chrome', TIN, v.shaft * 0.5, 0.02, s * 0.1, l + v.shaft * 0.7, s * 0.088, 0, 0, 'shaft')];
  },
  gearmotor: (v, color) => [
    B('plastic', color, 7.4, 3.6, 3.5, 2.2, 0.25, 0, 0.22), B('plastic', color, 1.2, 2.2, 3.4, 6.2, 0.95, 0, 0.3), ...[[-0.9, 0.65], [-0.9, 3.45], [5.2, 0.65], [5.2, 3.45]].flatMap(([x, y]) => at(upright([L('steel', TIN, [[0, 0], [0.2, 0], [0.2, 0.06], [0.14, 0.1], [0, 0.1]], 0, 0, 16)]), x, y, 1.74)), ...at(tip([L('steel', STEEL, [[0, -2.5], [1.55, -2.5], [1.66, -2.4], [1.66, 2.2], [0, 2.2]], 0, 0, 40), L('black', '#f0f2f3', [[0, -2.85], [1.1, -2.85], [1.3, -2.7], [1.3, -2.48], [0, -2.48]], 0, 0, 30)]), -3.6, 2.05, 0),
    ...at(upright([L('plastic', '#f2f4f5', [[0, 0], [0.56, 0], [0.56, 1.5], [0.5, 1.56], [0, 1.56]], 0, 0, 30, 'shaft'), X('plastic', '#dfe3e6', toothed(1.5, 5, 0.25), 1.05, 0.3, 0.05, 'shaft'), B('print', '#15171a', 0.2, 0.02, 1.1, 0, 1.36, -0.75, 0, 'shaft')]), 4.2, 2.05, 1.7), ...[-0.5, 0.5].map((z) => B('copper', BRASS, 0.7, 0.55, 0.08, -6.6, 1.8, z, 0.01)), B('soft', '#2a2d33', 0.3, 3.9, 0.5, -1.55, 0.1, 1.72, 0.05),
  ],
  servo: (v, color) => [
    B('plastic', color, 4.55, 4.45, 2.4, 0, 0, 0, 0.12), B('black', '#1d2a44', 4, 3.1, 1.9, 0, 0.3, 0, 0.1), X('plastic', color, (() => { const s = rect(6.4, 2.4, 0.1); for (const x of [-2.75, 2.75]) s.holes.push(round(0.2, x, 0)); return s; })(), 3.1, 0.48, 0.03), L('plastic', color, [[0, 4.4], [1.16, 4.4], [1.16, 5.2], [1.1, 5.28], [0, 5.28]], 1.1, 0, 36), L('plastic', color, [[0, 4.4], [0.52, 4.4], [0.52, 5.2], [0.48, 5.26], [0, 5.26]], -0.1, 0, 28), L('copper', BRASS, [[0, 5.28], [0.46, 5.28], [0.46, 5.75], [0, 5.75]], 1.1, 0, 24), words('SG90\n9g SERVO', 2.6, 1.6, 0, 3.6, 0, { ink: '#dfe8ff', size: 0.5, up: true }), ...at(upright([words('SG90  9g', 3.4, 0.9, 0, 0, 0, { ink: '#e8efff', size: 0.8 })], 1.7, 1.206), 0, 0, 0),
    L('plastic', '#f4f6f7', [[0, 5.5], [0.62, 5.5], [0.62, 6.05], [0.5, 6.14], [0, 6.14]], 1.1, 0, 28, 'horn'), X('plastic', '#f4f6f7', (() => { const s = new THREE.Shape(); s.absarc(1.1, 0, 0.5, PI * 0.56, PI * 1.44, false); s.lineTo(4.05, -0.22); s.absarc(4.05, 0, 0.22, -PI / 2, PI / 2, false); s.closePath(); for (const x of [2.4, 3, 3.6]) s.holes.push(round(0.07, x, 0)); return s; })(), 5.72, 0.28, 0.03, 'horn'), C('steel', STEEL, 0.2, 6.1, 6.2, 1.1, 0, 16, 'horn'),
    ...[['#6b3f1d', -0.5], ['#d22f2f', 0], ['#ef8a1d', 0.5]].map(([c, z]) => T('plastic', c, [[-2.2, 0.5, z * 0.5], [-2.9, 0.3, z * 0.6], [-3.5, 0.45, z]], 0.12, '', 14, 7)), ...sockets([-0.5, 0, 0.5].map((z) => [-4.1, z]), 0.05, 0.9),
  ],
  neopixel(v) {
    const y = 0.12, top = y + BOARD_T, out = [...moduleBoard('neopixel', y, [[-4.65, 0.55], [4.65, 0.55]])];
    for (let i = 0; i < 8; i++) { const x = -3.75 + i * 1.07; out.push(B('ceramic', '#f6f8f8', 0.96, 0.3, 0.96, x, top, 0.05, 0.03), L('epoxy', '#f4f7ee', [[0, top + 0.2], [0.37, top + 0.2], [0.37, top + 0.33], [0, top + 0.33]], x, 0.05, 24), C('glow', '#ffffff', 0.3, top + 0.12, top + 0.318, x, 0.05, 20, `px${i}`), ...[-0.3, 0.3].flatMap((z) => [-1, 1].map((s) => B('solder', TIN, 0.08, 0.08, 0.22, x + s * 0.48, top, 0.05 + z, 0)))); }
    return [...out, ...[-4.5, -4, -3.5, 4.5].map((x) => B('gold', GOLD, 0.3, 0.02, 0.3, x, top, -0.78, 0)), ...pinsUp([-4.5, -4, -3.5, 4.5].map((x) => [x, -0.78]), top, null, 0.5)];
  },
  oled(v) {
    const flat = [...moduleBoard('oled', -BOARD_T, [[-2.35, -2.35], [2.35, -2.35], [-2.35, 2.35], [2.35, 2.35]]), B('black', '#0b0c0f', 5.1, 0.26, 3.7, 0, 0, 0.1, 0.03), face('screen', 4.35, 2.18, 0, 0.268, -0.25, { tag: 'screen' }), B('glass', '#dfeaf2', 5.05, 0.04, 3.66, 0, 0.275, 0.1, 0.01), B('copper', '#a8703a', 2.2, 0.03, 0.5, 0, 0.03, 2.15, 0)];
    return [...upright(flat, 3.6, 0.02), ...[-0.75, -0.25, 0.25, 0.75].flatMap((x) => [pinDown(x, 0, 1.3), B('black', '#15171a', 0.49, 0.48, 0.49, x, 0.42, 0, 0.06)])];
  },
  lcd: () => [
    ...moduleBoard('lcd', 0.2, [[-7.45, -3.15], [7.45, -3.15], [-7.45, 3.15], [7.45, 3.15]]), X('black', '#14171b', (() => { const s = rect(14, 4.7, 0.1); s.holes.push(rect(12.7, 3.1, 0.05, 0, 0, THREE.Path)); return s; })(), 0.2 + BOARD_T, 1.3, 0.06), B('black', '#0b0c0f', 13, 0.9, 3.5, 0, 0.55, 0, 0), face('screen', 12.7, 3.1, 0, 1.5, 0, { tag: 'screen' }), B('glass', '#dfeaf2', 12.68, 0.04, 3.08, 0, 1.62, 0, 0.01),
    ...[[-7.45, -3.15], [7.45, -3.15], [-7.45, 3.15], [7.45, 3.15]].map(([x, z]) => C('soft', '#22252b', 0.28, 0, 0.2, x, z, 14)), ...pinsUp([-0.75, -0.25, 0.25, 0.75].map((z) => [-7.35, z]), 0.2 + BOARD_T, null, 0.8),
  ],
  ultrasonic() {
    const can = (x) => [L('alu', '#d3d8de', [[0, 0], [1.56, 0], [1.56, 2.2], [1.5, 2.32], [1.34, 2.32], [1.3, 2.2], [1.3, 1.95], [0, 1.95]], x, 0, 44), ...Array.from({ length: 5 }, (_, i) => bit(new THREE.TorusGeometry(0.2 + i * 0.25, 0.018, 5, 32).rotateX(PI / 2).translate(x, 2.02, 0), 'alu', '#8b939b')), ...[0, 1, 2, 3].map((i) => at([B('alu', '#8b939b', 2.5, 0.03, 0.035, 0, 2.0, 0, 0)], x, 0, 0, i * PI / 4)).flat(), L('soft', '#23262b', [[0, 1.94], [1.28, 1.94], [1.28, 1.97], [0, 1.97]], x, 0, 30)];
    const flat = [...moduleBoard('ultrasonic', -BOARD_T, [[-4.1, -1.65], [4.1, -1.65], [-4.1, 1.65], [4.1, 1.65]]), ...can(-2.55), ...can(2.55), ...at(crystal(0, 0, 0), 0, 0, -0.55)];
    return [...upright(flat, 2.7, 0.02), ...[-0.75, -0.25, 0.25, 0.75].flatMap((x) => [pinDown(x, 0, 1), B('black', '#15171a', 0.49, 0.48, 0.49, x, 0.3, 0, 0.06)]), soft(B('print', '#ff9d3c', 3.4, 2.6, 0.12, 0, 1.4, 3, 0.05, 'target')), ...[0.55, 1].flatMap((r) => [soft(bit(new THREE.TorusGeometry(r, 0.07, 6, 40).translate(0, 2.7, 3.07), 'print', '#ffffff', 'target'))])];
  },
  ir: () => [...moduleBoard('ir', 0.5, [[-0.5, 1], [-0.5, -1]]), ...[['#1b1d22', -0.5], ['#dfe9f5', 0.5]].map(([c, z]) => tip([L('epoxy', c, [[0, 0], [0.55, 0], [0.55, 0.14], [0.48, 0.16], [0.48, 0.8], [0.4, 1.08], [0.2, 1.24], [0, 1.28]], 0, 0, 28)]).map((p) => { p.g.rotateY(PI).translate(-3.1, 1.35, z); return p; })).flat(), ...chip(0.4, 0, 0.95, 0.75, 0.5 + BOARD_T, 4, { h: 0.24, text: '393', size: 0.5 }), B('plastic', '#2a67c9', 1.1, 0.75, 1.1, -1.3, 0.5 + BOARD_T, 0, 0.05), L('copper', BRASS, [[0, 1.5], [0.24, 1.5], [0.24, 1.62], [0, 1.62]], -1.3, 0, 20), ...lamp(1.5, 0.75, 0.5 + BOARD_T, '#38e070', 'seen'), ...lamp(1.5, -0.75, 0.5 + BOARD_T, '#ff4038', 'ON'), ...[-0.5, 0, 0.5].flatMap((z) => [T('gold', GOLD, [[2.5, 1, z], [3.1, 1.0, z], [3.5, 0.5, z], [3.5, 0, z]], 0.062, '', 12, 6), B('black', '#15171a', 0.5, 0.48, 0.49, 2.7, 0.8, z, 0.06)])],
  jst: (v, color) => { const s = rect(1.6, 1.15, 0.05); s.holes.push(rect(1.25, 0.78, 0.03, 0, 0, THREE.Path)); return [X('plastic', color, s, 0.3, 1.35, 0.03), B('plastic', color, 1.55, 0.25, 1.1, 0, 0.2, 0, 0.02), ...[-0.25, 0.25].flatMap((x) => [B('solder', TIN, 0.13, 1.45, 0.13, x, 0, 0, 0.03)]), ...[-0.5, 0.5].map((x) => B('plastic', color, 0.22, 0.9, 0.1, x, 0.5, 0.55, 0.02)), B('plastic', '#f7f4ea', 1.15, 0.75, 0.68, 0, 1.1, 0, 0.04), ...[['#d22f2f', -0.25], ['#15171b', 0.25]].map(([c, x]) => T('soft', c, [[x, 1.7, 0], [x, 2.1, 0], [x * 1.4, 2.6, 0]], 0.11, '', 10, 8))]; },
  terminal: (v, color) => { const s = rect(2, 1.5, 0.05); for (const x of [-0.5, 0.5]) s.holes.push(round(0.36, x, 0)); return [...[-0.5, 0.5].map((x) => lead(x, 0, 0.3)), B('plastic', color, 2, 1.1, 1.5, 0, 0.2, 0, 0.05), X('plastic', color, s, 1.28, 0.55, 0.03), B('plastic', color, 2, 0.3, 0.6, 0, 0.2, 0.75, 0.04), ...[-0.5, 0.5].flatMap((x) => [...screwHead(x, 1.28, 0), B('black', '#0b0c0e', 0.62, 0.56, 0.04, x, 0.55, 0.74, 0), B('steel', STEEL, 0.5, 0.06, 0.1, x, 0.62, 0.73, 0)])]; },
});

// Bench tools stand upright and face the front.
const TOOL_Y = 0.3;
Object.assign(build, {
  bench_psu: (v, color) => [
    B('enamel', color, 9, 6.2, 7, 0, TOOL_Y, -0.3, 0.18), B('plastic', '#14171c', 8.6, 5.8, 0.3, 0, TOOL_Y + 0.2, 3.25, 0.1), ...[-3.6, 3.6].flatMap((x) => [-2.9, 2.5].map((z) => C('soft', '#101215', 0.42, 0, TOOL_Y, x, z, 20))), ...Array.from({ length: 9 }, (_, i) => B('black', '#0c0e11', 0.1, 0.03, 4, -2 + i * 0.5, TOOL_Y + 6.19, -0.4, 0)),
    ...at(upright([face('screen', 7.4, 2.1, 0, 0, 0, { tag: 'screen' })]), 0, 4.9, 3.42), B('glass', '#dfeaf2', 7.5, 2.2, 0.04, 0, 3.8, 3.44, 0.01),
    ...[['kv', -2.2], ['ka', 0.2]].flatMap(([tag, x]) => at(upright(knob(tag, 0.72, 0.85)), x, 2.3, 3.4)), ...at(upright([words('VOLTS', 1.5, 0.34, 0, 0, 0)]), -2.2, 3.3, 3.41), ...at(upright([words('AMPS', 1.5, 0.34, 0, 0, 0)]), 0.2, 3.3, 3.41), ...jack(2.1, 1.7, 3.4, '#d32f2f'), ...jack(3.4, 1.7, 3.4, '#16181c'), ...at(upright([words('+', 0.5, 0.5, 0, 0, 0, { ink: '#ff6b62', size: 1 })]), 2.1, 2.5, 3.41), ...at(upright([words('−', 0.5, 0.5, 0, 0, 0, { size: 1 })]), 3.4, 2.5, 3.41), B('plastic', '#d32f2f', 0.55, 0.9, 0.22, -3.7, 1.3, 3.42, 0.06),
  ],
  oscilloscope: (v, color) => [
    B('enamel', color, 12, 6.6, 3, 0, TOOL_Y, 0, 0.3), B('plastic', '#1b1f26', 11.6, 6.2, 0.3, 0, TOOL_Y + 0.2, 1.45, 0.14), ...[-4.6, 4.6].map((x) => B('soft', '#101215', 1.4, 0.34, 2.6, x, 0, 0, 0.08)), ...at(upright([face('screen', 7.4, 4.6, 0, 0, 0, { tag: 'screen' })]), -1.75, 4, 1.62), B('glass', '#dfeaf2', 7.6, 4.8, 0.04, -1.75, 1.6, 1.63, 0.01), T('soft', '#22252b', [[-3, 6.8, -0.4], [-2.7, 7.6, -0.4], [2.7, 7.6, -0.4], [3, 6.8, -0.4]], 0.2, '', 24, 10),
    ...[['kt', 3.1, 5.6, 0.46], ['kv', 4.7, 5.6, 0.46], ['kp', 3.1, 4.1, 0.36], ['kq', 4.7, 4.1, 0.36]].flatMap(([tag, x, y, r]) => at(upright(knob(tag, r, 0.55)), x, y, 1.6)), ...Array.from({ length: 6 }, (_, i) => B('plastic', i ? '#3a4150' : '#2fae62', 0.6, 0.3, 0.14, 2.75 + (i % 3) * 0.95, 2.75 - Math.floor(i / 3) * 0.5, 1.6, 0.05)),
    ...[['#ffd43b', 2.6], ['#35c7ff', 4]].flatMap(([c, x]) => at(upright([L('steel', STEEL, [[0.3, -0.1], [0.42, -0.1], [0.42, 0.6], [0.3, 0.6], [0.3, -0.1]], 0, 0, 28), L('gold', GOLD, [[0, -0.1], [0.08, -0.1], [0.08, 0.5], [0, 0.52]], 0, 0, 12), L('enamel', c, [[0.43, 0], [0.5, 0], [0.5, 0.06], [0.43, 0.06]], 0, 0, 28)]), x, 1.25, 1.6)), ...at(upright([L('steel', STEEL, [[0, 0], [0.18, 0], [0.18, 0.4], [0, 0.42]], 0, 0, 16)]), 5.2, 1.25, 1.6), ...[['CH1', 2.6], ['CH2', 4], ['GND', 5.2]].flatMap(([t, x]) => at(upright([words(t, 0.9, 0.28, 0, 0, 0)]), x, 0.72, 1.61)),
  ],
  multimeter: (v, color) => [
    B('soft', color, 4.2, 1.5, 7.6, 0, 0, 0, 0.3), B('plastic', '#1b1e24', 3.7, 0.3, 7, 0, 1.3, 0, 0.12), face('screen', 3.1, 1.6, 0, 1.612, -2.25, { tag: 'screen' }), B('glass', '#dfeaf2', 3.2, 0.03, 1.7, 0, 1.615, -2.25, 0.01), L('black', '#0f1114', [[0, 1.6], [1.15, 1.6], [1.15, 1.66], [0, 1.66]], 0, 0.45, 44), ...at(knob('dial', 0.8, 0.5), 0, 1.66, 0.45), words('V', 0.5, 0.4, -0.9, 1.63, -0.55, { size: 0.9 }), words('mA', 0.6, 0.4, 0, 1.63, -0.85, { size: 0.8 }), words('Ω', 0.5, 0.4, 0.9, 1.63, -0.55, { size: 0.9 }),
    ...[['#d32f2f', 0.8], ['#16181c', -0.8]].flatMap(([c, x]) => [L('plastic', c, [[0.19, 1.3], [0.19, 1.62], [0.26, 1.68], [0.44, 1.68], [0.48, 1.6], [0.19, 1.3]], x, 2.65, 28), L('gold', GOLD, [[0.15, 1], [0.19, 1], [0.19, 1.62], [0.15, 1.62], [0.15, 1]], x, 2.65, 18)]), words('VΩmA', 1, 0.3, 0.8, 1.63, 1.95, { size: 0.8 }), words('COM', 0.8, 0.3, -0.8, 1.63, 1.95, { size: 0.8 }),
  ],
});

/* ------------------------------------------------------------- terminals */

const TERMINALS = {
  battery: () => [{ name: '+', p: [1.55, 1.5, 0], s: 1 }, { name: '−', p: [-1.55, 1.5, 0], s: 1 }],
  resistor: (v) => [{ name: 'A', p: [-v.span / 2, 0, 0] }, { name: 'B', p: [v.span / 2, 0, 0] }],
  led: () => [{ name: 'anode (long leg, +)', p: [-0.25, 0, 0] }, { name: 'cathode (short leg, −)', p: [0.25, 0, 0] }],
  diode: () => [{ name: 'anode', p: [-0.5, 0, 0] }, { name: 'cathode (stripe)', p: [0.5, 0, 0] }],
  bulb: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  switch: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  button: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  pot: () => [{ name: 'end A', p: [-0.5, 0, 0] }, { name: 'wiper', p: [0, 0, 0] }, { name: 'end B', p: [0.5, 0, 0] }],
  ldr: () => [{ name: 'A', p: [-0.25, 0, 0] }, { name: 'B', p: [0.25, 0, 0] }],
  motor: (v) => [{ name: 'A', p: [-0.7 * v.size - 0.1, 0, -0.25 * v.size] }, { name: 'B', p: [-0.7 * v.size - 0.1, 0, 0.25 * v.size] }],
  ...Object.fromEntries(Object.keys(BOARD_COLUMNS).map((k) => [k, () => breadboardHoles(BOARD_COLUMNS[k])])),
  ...Object.fromEntries(Object.keys(BOARDS).map((k) => [k, () => BOARDS[k].pins()])),
  capacitor: () => [{ name: '+ (long leg)', p: [-0.25, 0, 0] }, { name: '− (short leg)', p: [0.25, 0, 0] }],
  npn: () => [{ name: 'collector', p: [0.5, 0, 0] }, { name: 'base', p: [0, 0, 0] }, { name: 'emitter', p: [-0.5, 0, 0] }],
  mosfet: () => [{ name: 'drain', p: [0, 0, 0] }, { name: 'gate', p: [-0.5, 0, 0] }, { name: 'source', p: [0.5, 0, 0] }],
  relay: () => [
    { name: 'coil A', p: [-1, 0, -0.5] }, { name: 'coil B', p: [1, 0, -0.5] },
    { name: 'common', p: [-1, 0, 0.5] }, { name: 'normally open', p: [0, 0, 0.5] }, { name: 'normally closed', p: [1, 0, 0.5] },
  ],
  buzzer: () => [{ name: '+', p: [-0.5, 0, 0] }, { name: '−', p: [0.5, 0, 0] }],
  ntc: () => [{ name: 'A', p: [-0.25, 0, 0] }, { name: 'B', p: [0.25, 0, 0] }],
  ceramic: () => [{ name: 'A', p: [-0.25, 0, 0] }, { name: 'B', p: [0.25, 0, 0] }],
  inductor: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  regulator: () => [{ name: 'IN', p: [-0.5, 0, 0] }, { name: 'GND', p: [0, 0, 0] }, { name: 'OUT', p: [0.5, 0, 0] }],
  tmp36: () => [{ name: 'VCC', p: [-0.5, 0, 0] }, { name: 'OUT', p: [0, 0, 0] }, { name: 'GND', p: [0.5, 0, 0] }],
  gearmotor: () => [{ name: 'A', p: [-6.85, 2.05, -0.5] }, { name: 'B', p: [-6.85, 2.05, 0.5] }],
  servo: () => [['GND (brown)', -0.5], ['V+ (red)', 0], ['SIGNAL (orange)', 0.5]].map(([name, z]) => ({ name, p: [-4.1, 0.95, z], s: 1 })),
  neopixel: () => [['DIN', -4.5], ['5V IN', -4], ['GND', -3.5], ['DOUT', 4.5]].map(([name, x]) => ({ name, p: [x, 1.4, -0.78], s: 1, male: true })),
  oled: () => pinRow(['GND', 'VCC', 'SCL', 'SDA'], -0.75, 0, 0),
  lcd: () => ['GND', 'VCC', 'SDA', 'SCL'].map((name, i) => ({ name, p: [-7.35, 1.75, -0.75 + i * PITCH], s: 1, male: true, ...(i > 1 ? { bus: name } : {}) })),
  ultrasonic: () => pinRow(['VCC', 'TRIG', 'ECHO', 'GND'], -0.75, 0, 0),
  ir: () => [['OUT', -0.5], ['GND', 0], ['VCC', 0.5]].map(([name, z]) => ({ name, p: [3.5, 0, z] })),
  jst: () => [{ name: 'pin 1', p: [-0.25, 0, 0], net: 'one' }, { name: 'pin 2', p: [0.25, 0, 0], net: 'two' }, { name: 'lead 1 (red)', p: [-0.35, 2.6, 0], net: 'one' }, { name: 'lead 2 (black)', p: [0.35, 2.6, 0], net: 'two' }],
  terminal: () => [{ name: 'pin 1', p: [-0.5, 0, 0], net: 'one' }, { name: 'pin 2', p: [0.5, 0, 0], net: 'two' }, { name: 'screw 1', p: [-0.5, 0.85, 1], net: 'one' }, { name: 'screw 2', p: [0.5, 0.85, 1], net: 'two' }],
  bench_psu: () => [{ name: '+', p: [2.1, 1.7, 4], s: 1, out: 1 }, { name: '−', p: [3.4, 1.7, 4], s: 1, out: 1 }],
  oscilloscope: () => [{ name: 'CH1 probe', p: [2.6, 1.25, 2.2], s: 1, out: 1 }, { name: 'CH2 probe', p: [4, 1.25, 2.2], s: 1, out: 1 }, { name: 'GND clip', p: [5.2, 1.25, 2], s: 1, out: 1 }],
  multimeter: () => [{ name: 'VΩmA probe', p: [0.8, 1.68, 2.65], s: 1 }, { name: 'COM probe', p: [-0.8, 1.68, 2.65], s: 1 }],
};

// Where a glowing part shines from, in the part's own space.
const boardGlow = (kind, on) => { const b = BOARDS[kind], y = (kind === 'pi4' ? PI_Y : kind === 'arduino' || kind === 'arduino_mega' ? UNO_Y : 0.66) + BOARD_T + 0.15; return () => [{ p: [b.lamp[0], y, b.lamp[1]], size: 0.6, pin: b.led }, { p: on(b, y), size: 0.5, always: true, color: '#3dff7a' }]; };
const GLOWS = {
  led: () => [{ p: [0, 1.4, 0], size: 1.5 }],
  bulb: () => [{ p: [0, 1.85, 0], size: 3.2 }],
  arduino: boardGlow('arduino', (b, y) => [b.w / 2 - 1.25, y, -0.9]),
  arduino_mega: boardGlow('arduino_mega', (b, y) => [b.w / 2 - 1.25, y, -0.9]),
  arduino_nano: boardGlow('arduino_nano', (b, y) => [2.9, y, -0.05]),
  esp32: boardGlow('esp32', (b, y) => [-2.9, y, 1.5]),
  pi4: boardGlow('pi4', (b, y) => [-7.6, y, 3.75]),
};

/* -------------------------------------------------------- moving and live bits */

// Where each moving bit turns, and about which way. Everything else about them is in electronics-live.js.
export const RIG = {
  switch: { lever: [0, 1.2, 0] }, pot: { knob: [0, 0, 0] }, relay: { armature: [-1.25, 1.66, 0] }, servo: { horn: [1.1, 0, 0] }, motor: { shaft: [0, 0, 0] }, gearmotor: { shaft: [4.2, 2.05, 0] },
  bench_psu: { kv: [-2.2, 2.3, 0], ka: [0.2, 2.3, 0] }, multimeter: { dial: [0, 0, 0.45] }, oscilloscope: { kt: [3.1, 5.6, 0], kv: [4.7, 5.6, 0], kp: [3.1, 4.1, 0], kq: [4.7, 4.1, 0] },
};
export const SCREENS = { oled: [512, 256], lcd: [1024, 256], bench_psu: [512, 148], oscilloscope: [740, 460], multimeter: [372, 192] };

/* ------------------------------------------------------------ the registry */

const live = (...a) => ({ ...setting(...a), live: true });          // changes while the circuit runs, without changing the shape
const usb = live('usb', 'USB power (1 on, 0 off)', 0, 1, 1, 1, '');
const LIST = {
  arduino: ['Arduino Uno Board', '#0b6a86', 'A tiny computer you program with blocks or code. Wire its pins to LEDs, buttons and more.', [usb]],
  arduino_nano: ['Arduino Nano', '#0b5c86', 'The small one. Its legs go straight into a breadboard.', [usb]],
  arduino_mega: ['Arduino Mega 2560', '#0b6a86', 'The big one: 54 pins on the outside and 16 that measure voltage.', [usb]],
  esp32: ['ESP32 DevKit', '#15181d', 'A fast 3.3 volt board with Wi-Fi. Its legs go into a breadboard.', [usb]],
  pi4: ['Raspberry Pi 4', '#12703f', 'A small computer with 40 colored pins. Its pins are 3.3 volts. Runs the same sketches here.', [usb]],
  breadboard: ['Breadboard, Small', '#eef1f4', 'Plug parts in. Holes in the same column are joined, so no wires are needed.', []],
  breadboard_half: ['Breadboard, Half', '#eef1f4', '30 columns and two power rails. Holes in the same column are joined.', []],
  breadboard_full: ['Breadboard, Full', '#eef1f4', '60 columns and two power rails, for big circuits.', []],
  battery: ['Battery', '#e63946', 'The round post is + and the other is −. 1.5, 3, 4.5 and 6 volts are AA cells, 9 is a block, the rest are LiPo packs.', [setting('volts', 'Voltage', 1.5, 24, 0.5, 9, 'V')]],
  bench_psu: ['Bench Power Supply', '#d8dde3', 'Gives any voltage, and stops at the current you allow. Drag a knob while the circuit runs.', [live('volts', 'Voltage', 0, 30, 0.1, 5, 'V'), live('amps', 'Most current', 0.01, 5, 0.01, 0.5, 'A')]],
  oscilloscope: ['Oscilloscope', '#e3e7ec', 'Draws voltage over time. Wire its probes to any pin.', [live('time', 'Time across', 0.1, 5, 0.1, 2, 's'), live('scale', 'Volts up and down', 1, 30, 1, 6, 'V')]],
  multimeter: ['Multimeter', '#f2b705', 'Wire its two probes to a circuit. Click it while the circuit runs to change between volts, milliamps and ohms.', [live('mode', 'Volts (0), mA (1), ohms (2)', 0, 2, 1, 0, '')]],
  resistor: ['Resistor', '#d9bd86', 'Limits the current. The color bands show its value.', [setting('ohms', 'Resistance', 10, 10000, 10, 220, 'Ω'), setting('span', 'Leg spacing', 1, 4, 0.5, 2)]],
  led: ['LED', '#ff3047', 'A light that glows when current flows the right way. Always use a resistor with it!', [], true],
  neopixel: ['RGB Light Strip', '#15171b', 'Eight lights that can each be any color. Run it from a sketch.', []],
  diode: ['Diode', '#1b1d22', 'Lets current go one way only (the stripe side is the exit).', []],
  bulb: ['Light Bulb', '#fff3dc', 'A small lamp. It glows warm when enough current flows.', []],
  switch: ['Toggle Switch', '#2b2f3a', 'Opens or closes the circuit. Click it while the circuit runs.', [live('on', 'Closed (1) or open (0)', 0, 1, 1, 0, '')]],
  button: ['Push Button', '#2563eb', 'Connects the circuit only while you hold it down. Press it while the circuit runs.', [], true],
  pot: ['Potentiometer', '#22252b', 'A turning knob that changes resistance. Drag it sideways while the circuit runs.', [live('turn', 'Knob position', 0, 100, 1, 50, '%'), live('ohms', 'Total resistance', 1000, 50000, 1000, 10000, 'Ω')]],
  ldr: ['Light Sensor', '#b5532a', 'Its resistance drops in bright light. Use it to make a night light.', [live('light', 'Light level', 0, 100, 1, 60, '%')]],
  capacitor: ['Capacitor', '#1f3f8f', 'Stores a little charge. It fills slowly through a resistor, so lights fade in and out.', [setting('uf', 'Capacitance', 1, 1000, 1, 100, 'µF')], true],
  ceramic: ['Ceramic Capacitor', '#d98a3a', 'A tiny capacitor that smooths out quick changes.', [setting('nf', 'Capacitance', 1, 1000, 1, 100, 'nF')], true],
  inductor: ['Coil (Inductor)', '#2b3a33', 'Copper wire round a ring. It slows down changes in current.', [setting('mh', 'Inductance', 1, 1000, 1, 100, 'mH')]],
  npn: ['NPN Transistor', '#1b1d22', 'A switch controlled by electricity. A small current into the base lets a big current flow from collector to emitter.', []],
  mosfet: ['Power MOSFET', '#17191e', 'A switch with no control current. A voltage above about 2.5 V on the gate turns it on.', []],
  regulator: ['Voltage Regulator', '#17191e', 'Turns a higher voltage into a steady lower one. It needs about 2 volts more than it gives.', [setting('out', 'Output voltage', 3.3, 12, 0.1, 5, 'V')]],
  relay: ['Relay', '#3f7fd0', 'A switch moved by a coil. A small current in the coil clicks the contacts over, so it can control a bigger circuit.', [], true],
  buzzer: ['Buzzer', '#16181d', 'Beeps when it is powered. A sketch can play notes on it with tone().', []],
  ntc: ['Temperature Sensor', '#1d2b24', 'Its resistance falls as it gets warmer. Drag it up and down while the circuit runs to heat or cool it.', [live('temp', 'Temperature', -10, 100, 1, 25, '°C')], true],
  tmp36: ['Thermometer Chip', '#1b1d22', 'Gives a voltage that rises with temperature. Read it with analogRead.', [live('temp', 'Temperature', -40, 125, 1, 25, '°C')]],
  ultrasonic: ['Distance Sensor', '#1450a3', 'Measures how far away the orange target is. Drag it sideways while the circuit runs to move the target.', [live('dist', 'Distance to target', 2, 400, 1, 40, 'cm')]],
  ir: ['Obstacle Sensor', '#16324f', 'Its output drops to 0 volts when something is near. Click it while the circuit runs.', [live('near', 'Something near (1)', 0, 1, 1, 0, '')]],
  servo: ['Servo Motor', '#2f6fe0', 'Turns its arm to the angle your sketch asks for.', []],
  gearmotor: ['Gear Motor', '#f2b705', 'A small geared motor. It turns faster with more voltage, and backwards if you swap its wires.', []],
  oled: ['OLED Screen', '#1a2f5c', 'A tiny bright screen. A sketch can write on it and draw shapes.', []],
  lcd: ['LCD Screen, 16 x 2', '#0f6b46', 'Two lines of 16 letters. A sketch can write on it.', []],
  jst: ['Battery Plug (JST)', '#f4efe2', 'A plug with a red and a black lead. It joins them to its two pins.', []],
  terminal: ['Screw Terminal', '#2f8f4e', 'Joins thick wires to a breadboard.', []],
};

export const piecesOf = (kind, values, color = PARTS[kind].color) => build[kind]({ ...defaultsOf(kind), ...values }, color);
export const hasPieces = (kind) => !!build[kind];
const solidOf = (kind) => (v, color) => joinPieces(build[kind](v, color).filter((p) => !p.soft), false);

for (const [kind, [name, color, tip_, settings, tinted]] of Object.entries(LIST)) PARTS[kind] = { name, color, tip: tip_, settings, group: 'electronics', ...(tinted ? { tinted: true } : {}), make: solidOf(kind) };
PARTS.motor.make = solidOf('motor');
PARTS.motor.tip = 'Adds a motor with a turning shaft and screw tabs. Wire it to a battery, or let it drive gears.';

function defaultsOf(kind) { return Object.fromEntries(PARTS[kind].settings.map((s) => [s.key, s.value])); }
export const terminalsOf = (part) => TERMINALS[part?.kind]?.({ ...defaultsOf(part.kind), ...part.values }) ?? null;
export const glowsOf = (part) => GLOWS[part?.kind]?.() ?? null;
// The settings that change the shape itself: two parts that agree on these can share one model.
export const shapeKey = (part) => { const v = { ...defaultsOf(part.kind), ...part.values }; return `${part.kind}|${part.color ?? PARTS[part.kind].color}|${PARTS[part.kind].settings.filter((s) => !s.live).map((s) => v[s.key]).join()}`; };

// More parts can be added from other files (pc-parts.js), made of the same pieces.
export const kit = { bit, B, L, C, T, X, ball, rect, round, polygon, face, words, at, upright, tip, tact, sockets, pinsUp, chip, smd, lamp, usbA, usbC, ethernet, hdmi, jack, slab, BOARD_T, live, setting };
export function addKinds({ list, builds, terminals, rig = {}, screens = {}, faces = {} }) {
  Object.assign(build, builds); Object.assign(TERMINALS, terminals); Object.assign(RIG, rig); Object.assign(SCREENS, screens); Object.assign(MODULE_FACES, faces);
  for (const [kind, [name, color, tip_, settings, tinted]] of Object.entries(list)) PARTS[kind] = { name, color, tip: tip_, settings, group: 'electronics', ...(tinted ? { tinted: true } : {}), make: solidOf(kind) };
}
export { PITCH };
