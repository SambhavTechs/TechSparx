// The solid kernel behind the Part Workshop (cad-studio.js).
//
// A part is a list of steps ("features"): a base shape, then pads, pockets, holes, gears, ribs and
// labels that sit on the faces of earlier steps. Nothing is baked: change a number anywhere in the
// list and the whole part is worked out again. Exact unions and cuts come from Manifold (WebAssembly,
// fetched the first time it is needed), which always gives a closed, printable solid and remembers
// which step made every triangle, so a click on a face finds the number that controls it.
//
// Everything in here is in millimetres, with Y up. One floor square is 10 mm.

import * as THREE from 'three';
import { standardize, weld, sealSeams } from './geometry.js';

export const MM = 10;                                  // millimetres in one app unit
const EPS = 0.01, THROUGH = 5000;
const { clamp, degToRad } = THREE.MathUtils;
const TAU = Math.PI * 2;

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

/* ================================================================ loading */

let M = null, loading = null;
export function loadKernel() {
  loading ??= (async () => {
    const base = 'https://cdn.jsdelivr.net/npm/manifold-3d@3.0.1/';
    const { default: Module } = await import(`${base}manifold.js`);
    const wasm = await Module({ locateFile: () => `${base}manifold.wasm` });
    wasm.setup();
    M = wasm;
    return wasm;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

let font = null, fontLoading = null;
function loadFont() {
  fontLoading ??= (async () => {
    const { FontLoader } = await import('three/addons/loaders/FontLoader.js');
    font = await new FontLoader().loadAsync('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/fonts/helvetiker_bold.typeface.json');
    return font;
  })().catch((e) => { fontLoading = null; throw e; });
  return fontLoading;
}

/* ================================================================= shapes */

// What each shape can be told, for the panel: [key, label, least, most, step].
const N = (key, label, min = 0.5, max = 400, step = 0.5) => ({ key, label, min, max, step });
export const SHAPES = {
  rect: { name: 'Block', fields: [N('w', 'Width'), N('d', 'Depth'), N('r', 'Corner radius', 0, 100)], edge: true },
  circle: { name: 'Round', fields: [N('dia', 'Diameter')], edge: true },
  slot: { name: 'Slot', fields: [N('w', 'Length'), N('d', 'Width')], edge: true },
  hex: { name: 'Hexagon', fields: [N('dia', 'Across flats')], edge: true },
  gear: { name: 'Gear', fields: [N('m', 'Tooth size (module)', 0.5, 10, 0.25), N('teeth', 'Teeth', 8, 120, 1)] },
  rack: { name: 'Gear rack', fields: [N('m', 'Tooth size (module)', 0.5, 10, 0.25), N('teeth', 'Teeth', 3, 120, 1), N('d', 'Bar depth', 1, 100)] },
  gusset: { name: 'Rib', fields: [N('w', 'Length'), N('d', 'Thickness', 0.8, 50)] },
  text: { name: 'Label', fields: [{ key: 'text', label: 'Text', text: true }, N('size', 'Letter height', 2, 100)] },
  poly: { name: 'Pulled face', fields: [] },
  mesh: { name: 'Imported solid', fields: [] },
  edge: { name: 'Edge finish', fields: [N('r', 'Size', 0.2, 15, 0.1)] },
};

const segments = (r) => clamp(Math.ceil(Math.sqrt(r) * 14 / 4) * 4, 24, 128);
const ring = (r, n, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * TAU), cy + r * Math.sin((i / n) * TAU)]);

function rounded(w, d, r) {
  r = clamp(r, 0, Math.min(w, d) / 2 - 1e-3);
  const x = w / 2 - r, y = d / 2 - r;
  if (r < 0.02) return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const n = Math.max(4, Math.round(segments(r) / 4)), out = [];
  [[x, y, 0], [-x, y, 1], [-x, -y, 2], [x, -y, 3]].forEach(([cx, cy, q]) => { for (let i = 0; i <= n; i++) { const a = ((q + i / n) * Math.PI) / 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } });
  return out;
}

function gearLoop(m, z) {
  const rp = (m * z) / 2, rb = rp * Math.cos(degToRad(20)), ra = rp + m, rf = Math.max(rp - 1.25 * m, m * 0.8), inv = (a) => Math.tan(a) - a;
  const half = (r) => Math.PI / (2 * z) - 0.04 / z + inv(degToRad(20)) - (r > rb ? inv(Math.acos(rb / r)) : 0);
  const from = Math.max(rb, rf), side = Array.from({ length: 8 }, (_, i) => from + ((ra - from) * i) / 7), out = [];
  for (let t = 0; t < z; t++) {
    const c = (t / z) * TAU, at = (r, a) => out.push([r * Math.cos(c + a), r * Math.sin(c + a)]);
    const root = Math.min(half(from) + (from > rf ? 0.15 / z : 0), Math.PI / z - 0.01);
    at(rf, -root);
    side.forEach((r) => at(r, -Math.max(half(r), 0.004)));
    [...side].reverse().forEach((r) => at(r, Math.max(half(r), 0.004)));
    at(rf, root);
  }
  return out;
}

function rackLoop(m, z, back) {
  const p = Math.PI * m, k = Math.tan(degToRad(20)), low = -1.25 * m, L = p * z, out = [[-L / 2, low - back], [L / 2, low - back]];
  for (let t = z - 1; t >= 0; t--) { const c = -L / 2 + (t + 0.5) * p, a = p / 4 - 0.03 * m; out.push([c + a + 1.25 * m * k, low], [c + a - m * k, m], [c - a + m * k, m], [c - a - 1.25 * m * k, low]); }
  out[2][0] = Math.min(out[2][0], L / 2); out[out.length - 1][0] = Math.max(out[out.length - 1][0], -L / 2);
  out.splice(2, 0, [L / 2, low]); out.push([-L / 2, low]);
  return out;
}

// The flat outline of a step, shrunk inward by `inset` (for rounded and slanted edges).
function outline(f, inset = 0) {
  const s = (v) => Math.max(v - 2 * inset, 0.05);
  if (f.shape === 'rect') return [rounded(s(f.w), s(f.d), Math.max(0, (f.r ?? 0) - inset))];
  if (f.shape === 'circle') return [ring(s(f.dia) / 2, segments(f.dia / 2))];
  if (f.shape === 'slot') return [rounded(Math.max(s(f.w), s(f.d) + 0.01), s(f.d), 1e6)];
  if (f.shape === 'hex') return [ring(s(f.dia) / 2 / Math.cos(Math.PI / 6), 6)];
  if (f.shape === 'gear') return [gearLoop(f.m, Math.round(f.teeth))];
  if (f.shape === 'rack') return [rackLoop(f.m, Math.round(f.teeth), f.d)];
  if (f.shape === 'poly') return f.loops;
  return [];
}

function textLoops(f) {
  const shapes = font.generateShapes(String(f.text || ' ').slice(0, 40), f.size), loops = [];
  for (const s of shapes) { const { shape, holes } = s.extractPoints(5); for (const l of [shape, ...holes]) loops.push(l.map((p) => [p.x, p.y])); }
  const xs = loops.flat().map((p) => p[0]), ys = loops.flat().map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return loops.map((l) => l.map(([x, y]) => [x - cx, y - cy]));
}

// One step as a solid, standing on z = 0 and rising to z = height (its own frame).
function solidOf(f, height, own) {
  const { Manifold, CrossSection } = M, e = SHAPES[f.shape].edge ? clamp(f.edge ?? 0, 0, Math.min(height * 0.49, Math.min(f.w ?? f.dia, f.d ?? f.dia) * 0.45)) : 0;
  if (f.shape === 'mesh') return own(new Manifold(new M.Mesh({ numProp: 3, vertProperties: unpack(f.mesh.p, Float32Array), triVerts: unpack(f.mesh.t, Uint32Array) })));
  if (f.shape === 'gusset') { const t = f.d / 2, w = f.w / 2, c = Math.min(1, height * 0.1); return own(Manifold.hull([-t, t].flatMap((y) => [[-w, y, 0], [w, y, 0], [-w, y, height], [-w + c, y, height], [w, y, c]]))); }
  if (e > 0.02) {                                        // rounded or slanted rims: stacked outlines, wrapped tight
    const round = f.edgeStyle !== 'chamfer', n = round ? 6 : 1, pts = [], rim = (z, inset) => outline(f, inset)[0].forEach(([x, y]) => pts.push([x, y, z]));
    for (let i = 0; i <= n; i++) {
      const a = ((i / n) * Math.PI) / 2, inset = round ? e * (1 - Math.cos(a)) : e * i, up = round ? e * Math.sin(a) : e * i;
      rim(height - e + up, inset);
      if (f.op !== 'cut' && !f.on) rim(e - up, inset);
    }
    if (f.op === 'cut' || f.on) rim(0, 0);
    return own(Manifold.hull(pts));
  }
  const flat = own(new CrossSection(f.shape === 'text' ? textLoops(f) : outline(f), 'EvenOdd'));
  return own(Manifold.extrude(flat, height));
}

/* ================================================================= frames */

// Where a step sits: o = origin, n = out of the face, u and v = along it.
const WORLD = { o: [0, 0, 0], n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] };
const frame = (o, n, u) => ({ o, n, u, v: cross(n, u) });
export const heightOf = (f) => (f.through ? THROUGH : f.h);
const spanU = (f) => f.w ?? f.dia ?? 0, spanV = (f) => f.d ?? f.dia ?? 0;

export function faceFrame(cad, index, role, frames) {
  const f = cad.feats[index], F = frames[index], h = heightOf(f), cut = f.op === 'cut';
  if (role === 'top') return frame(add(F.o, F.n, h), F.n, F.u);
  if (role === 'floor') return frame(add(F.o, F.n, -h), F.n, F.u);
  if (role === 'bottom') return frame(F.o, F.n.map((x) => -x), F.u);
  const axis = role[1] === 'u' ? F.u : F.v, k = role[0] === '+' ? 1 : -1, out = axis.map((x) => x * k * (cut ? -1 : 1));
  const at = add(add(F.o, axis, (k * (role[1] === 'u' ? spanU(f) : spanV(f))) / 2), F.n, (cut ? -h : h) / 2);
  return frame(at, out, cross(F.n, out));
}

// A hollow follows the step it empties: `fit` is the wall that stays.
function follow(cad) {
  for (const f of cad.feats) {
    const p = f.fit != null && cad.feats.find((x) => x.id === f.on?.f);
    if (!p) continue;
    const s = (v) => Math.max(0.5, v - 2 * f.fit);
    if (p.shape === 'rect') Object.assign(f, { w: s(p.w), d: s(p.d), r: Math.max(0, (p.r ?? 0) - f.fit) }); else f.dia = s(p.dia);
    f.h = Math.max(0.5, p.h - f.fit);
  }
}

export function framesOf(cad) {
  follow(cad);
  const frames = [];
  cad.feats.forEach((f, i) => {
    let P = WORLD;
    if (f.on?.abs) P = frame(f.on.abs.o, unit(f.on.abs.n), unit(f.on.abs.u));
    else if (f.on) { const at = cad.feats.findIndex((x) => x.id === f.on.f); if (at < 0 || at >= i) throw new Error(`“${f.name}” sits on a step that is gone.`); P = faceFrame(cad, at, f.on.role, frames); }
    const o = add(add(add(P.o, P.u, f.x ?? 0), P.v, f.y ?? 0), P.n, f.z ?? 0), a = degToRad(f.turn ?? 0);
    const u = a ? add(P.u.map((x) => x * Math.cos(a)), P.v, Math.sin(a)) : P.u;
    frames.push(frame(o, P.n, u));
  });
  return frames;
}

/* ================================================================== build */

export const pack = (arr) => { const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const unpack = (text, Type) => new Type(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer);

// The extra copies of a step, in its own frame: a straight row, or a circle about a point on the face.
function copies(f) {
  const n = clamp(Math.round(f.count ?? 1), 1, 60), out = [[0, 0, 0]];
  for (let i = 1; i < n; i++) {
    if (f.pattern === 'circle') { const a = (i / n) * TAU, x = f.x ?? 0, y = f.y ?? 0; out.push([x * Math.cos(a) - y * Math.sin(a) - x, x * Math.sin(a) + y * Math.cos(a) - y, a]); } else if (f.pattern === 'corners') out.push(...(i === 1 ? [[-2 * (f.x ?? 0), 0, 0], [0, -2 * (f.y ?? 0), 0], [-2 * (f.x ?? 0), -2 * (f.y ?? 0), 0]] : [])); else out.push([f.pattern === 'down' ? 0 : i * (f.gap ?? 10), f.pattern === 'down' ? i * (f.gap ?? 10) : 0, 0]);
  }
  return out;
}

export async function build(cad) {
  await loadKernel();
  if (cad.feats.some((f) => f.shape === 'text' && !f.off)) await loadFont();
  const trash = [], own = (x) => { trash.push(x); return x; };
  try {
    const frames = framesOf(cad), made = new Map();
    let body = null;
    cad.feats.forEach((f, i) => {
      if (f.off) return;
      if (f.shape === 'edge') { if (body) body = finishEdges(body, f, own, (solid) => made.set(solid.originalID(), i)); return; }
      const F = frames[i], h = heightOf(f), cut = f.op === 'cut', sunk = !cut && f.on ? EPS : 0;
      let one = solidOf(f, cut ? h + EPS : h + sunk, own);
      // a pocket grows down into the material: turned over, with its rim just above the face
      const put = (dx, dy, spin) => {
        const T = f.turn ? degToRad(f.turn) : 0, c = Math.cos(-T), s = Math.sin(-T), lx = dx * c - dy * s, ly = dx * s + dy * c;       // copies step along the face, not along the turned shape
        const U = spin ? add(F.u.map((x) => x * Math.cos(spin)), F.v, Math.sin(spin)) : F.u, V = cross(F.n, U);
        const o = add(add(add(F.o, F.u, lx), F.v, ly), F.n, cut ? EPS : -sunk), n = cut ? F.n.map((x) => -x) : F.n, W = cut ? V.map((x) => -x) : V;
        return own(one.transform([...U, 0, ...W, 0, ...n, 0, ...o, 1]));
      };
      if (cut && (f.shape === 'poly' || f.shape === 'text')) one = own(one.mirror([0, 1, 0]));     // being turned over would mirror it
      const parts = f.shape === 'mesh' ? [one] : copies(f).map((c) => put(...c));
      const tool = own((parts.length > 1 ? own(M.Manifold.union(parts)) : parts[0]).asOriginal());
      made.set(tool.originalID(), i);
      if (!body) { if (cut) return; body = tool; } else body = own(cut ? body.subtract(tool) : body.add(tool));
    });
    if (!body || body.isEmpty()) throw new Error('Nothing is left of the part.');
    const mesh = body.getMesh(), volume = body.volume();
    return { ...toGeometry(cad, mesh, made), frames, volume, pieces: 1 };
  } finally {
    trash.forEach((x) => { try { x.delete(); } catch { /* already gone */ } });
  }
}

// The surface of a solid as shared points, triangles, their directions, and which triangles meet at each point.
function topology(mesh) {
  const P = mesh.vertProperties, np = mesh.numProp, T = mesh.triVerts, merge = new Map();
  for (let i = 0; i < mesh.mergeFromVert.length; i++) merge.set(mesh.mergeFromVert[i], mesh.mergeToVert[i]);
  const V = new Float32Array((P.length / np) * 3);
  for (let i = 0; i < P.length / np; i++) for (let k = 0; k < 3; k++) V[i * 3 + k] = P[i * np + k];
  const tris = new Uint32Array(T.length);
  for (let i = 0; i < T.length; i++) tris[i] = merge.get(T[i]) ?? T[i];
  return surface(V, tris);
}
function surface(V, tris) {
  const n = tris.length / 3, needles = [], face = new Float32Array(n * 3), size = new Float32Array(n);
  const around = new Map();
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => { const v = tris[t * 3 + k]; (around.get(v) ?? around.set(v, []).get(v)).push(t); return [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]; });
    const x = cross(add(b, a, -1), add(c, a, -1)), l = Math.hypot(...x);
    face.set(x.map((q) => q / (l || 1)), t * 3); size[t] = l;
    const sides = [[a, b, 0], [b, c, 1], [c, a, 2]].map(([p, q, k]) => [Math.hypot(...add(q, p, -1)), k]).sort((p, q) => q[0] - p[0]);
    if (l < sides[0][0] * 0.002) needles.push([t, sides.map((x) => x[1])]);
  }
  // a triangle with next to no height has no direction of its own: it takes the one next door, across its longest side,
  // or a shorter one when that neighbour is just as thin
  for (let pass = 0; pass < 9 && needles.length; pass++) {
    const bare = new Set(needles.map(([t]) => t));
    for (let i = needles.length - 1; i >= 0; i--) {
      const t = needles[i][0], k = needles[i][1][Math.floor(pass / 3)], p = tris[t * 3 + k], q = tris[t * 3 + ((k + 1) % 3)], by = around.get(p).find((o) => o !== t && !bare.has(o) && (tris[o * 3] === q || tris[o * 3 + 1] === q || tris[o * 3 + 2] === q));
      if (by !== undefined) { face.copyWithin(t * 3, by * 3, by * 3 + 3); needles.splice(i, 1); }
    }
  }
  return { V, tris, face, size, around };
}

const tint = new THREE.Color();
function toGeometry(cad, mesh, made) {
  const { V, tris, face, size, around } = topology(mesh), n = tris.length / 3, feat = new Int32Array(n);
  for (let r = 0; r < mesh.runOriginalID.length; r++) for (let t = mesh.runIndex[r] / 3; t < mesh.runIndex[r + 1] / 3; t++) feat[t] = made.get(mesh.runOriginalID[r]) ?? 0;
  const position = new Float32Array(n * 9), normal = new Float32Array(n * 9), color = new Float32Array(n * 9), soft = Math.cos(degToRad(32));
  const paints = cad.feats.map((f) => tint.set(f.color ?? cad.color ?? '#e8762c').toArray());
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const v = tris[t * 3 + k], at = t * 9 + k * 3, fx = face[t * 3], fy = face[t * 3 + 1], fz = face[t * 3 + 2];
    let x = 0, y = 0, z = 0;
    for (const o of around.get(v)) if (face[o * 3] * fx + face[o * 3 + 1] * fy + face[o * 3 + 2] * fz > soft) { x += face[o * 3] * size[o]; y += face[o * 3 + 1] * size[o]; z += face[o * 3 + 2] * size[o]; }
    const l = Math.hypot(x, y, z) || 1;
    for (let q = 0; q < 3; q++) position[at + q] = V[v * 3 + q] / MM;
    normal[at] = x / l; normal[at + 1] = y / l; normal[at + 2] = z / l;
    color.set(paints[feat[t]], at);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return { geometry: g, meta: { V, tris, feat, face, around, center: c.toArray() } };
}

/* ================================================================== faces */

// Every triangle of the face that triangle t belongs to: flat faces stay flat, round ones wrap round.
export function faceRegion(meta, t, onlyFlat = false) {
  const { tris, face, around, feat, V } = meta, n = [0, 1, 2].map((k) => face[t * 3 + k]), v0 = tris[t * 3], d = V[v0 * 3] * n[0] + V[v0 * 3 + 1] * n[1] + V[v0 * 3 + 2] * n[2];
  const flat = new Set([t]), grow = (set, test) => { const todo = [t]; while (todo.length) { const a = todo.pop(); for (let k = 0; k < 3; k++) { const p = tris[a * 3 + k], q = tris[a * 3 + ((k + 1) % 3)]; for (const b of around.get(p)) if (!set.has(b) && (tris[b * 3] === q || tris[b * 3 + 1] === q || tris[b * 3 + 2] === q) && test(a, b)) { set.add(b); todo.push(b); } } } };
  grow(flat, (a, b) => face[b * 3] * n[0] + face[b * 3 + 1] * n[1] + face[b * 3 + 2] * n[2] > 0.99995 && Math.abs(V[tris[b * 3] * 3] * n[0] + V[tris[b * 3] * 3 + 1] * n[1] + V[tris[b * 3] * 3 + 2] * n[2] - d) < 0.02);
  if (onlyFlat) return { tris: [...flat], round: false, normal: n };
  const curved = new Set([t]);
  grow(curved, (a, b) => feat[a] === feat[b] && face[a * 3] * face[b * 3] + face[a * 3 + 1] * face[b * 3 + 1] + face[a * 3 + 2] * face[b * 3 + 2] > 0.9);
  const round = curved.size > flat.size;
  return { tris: [...(round ? curved : flat)], round, normal: n };
}

// The edges round a flat face, as closed loops in a frame lying on it.
export function regionLoops(meta, list, F) {
  const next = new Map(), { tris, V } = meta, seen = new Set();
  for (const t of list) for (let k = 0; k < 3; k++) seen.add(`${tris[t * 3 + k]}_${tris[t * 3 + ((k + 1) % 3)]}`);
  for (const e of seen) { const [a, b] = e.split('_'); if (!seen.has(`${b}_${a}`)) (next.get(+a) ?? next.set(+a, []).get(+a)).push(+b); }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value, loop = [];
    let at = start;
    do { const to = next.get(at); if (!to) break; const b = to.pop(); if (!to.length) next.delete(at); const p = add([V[at * 3], V[at * 3 + 1], V[at * 3 + 2]], F.o, -1); loop.push([+dot(p, F.u).toFixed(4), +dot(p, F.v).toFixed(4)]); at = b; } while (at !== start);
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

// Which number of a step controls the face at this point.
export function roleAt(cad, frames, index, point, normal) {
  const f = cad.feats[index], F = frames[index], up = dot(normal, F.n), cut = f.op === 'cut', p = add(point, F.o, -1);
  if (f.shape === 'mesh' || f.shape === 'edge' || (f.count > 1 && Math.abs(up) < 0.99)) return null;
  if (up > 0.99) return cut ? 'floor' : 'top';
  if (up < -0.99) return !cut && !f.on ? 'bottom' : null;
  if (Math.abs(up) > 0.05) return 'edge';
  if (f.shape === 'circle') return 'round';
  if (f.shape !== 'rect') return null;
  const x = dot(p, F.u), y = dot(p, F.v);
  if (Math.abs(dot(normal, F.u)) > 0.99) return x > 0 ? '+u' : '-u';
  if (Math.abs(dot(normal, F.v)) > 0.99) return y > 0 ? '+v' : '-v';
  return 'corner';
}

// Pull a face d millimetres out of the material (or push it in) by changing the step that made it.
export function pullFace(cad, index, role, d) {
  const f = cad.feats[index], cut = f.op === 'cut', keep = (v) => Math.max(0.5, +v.toFixed(3));
  if (f.fit != null) { f.fit = Math.max(0.4, +(f.fit + d).toFixed(3)); return role !== 'corner' && role !== 'edge'; }
  if (role === 'top') f.h = keep(f.h + d);
  else if (role === 'bottom') { const was = f.h; f.h = keep(f.h + d); f.z = +((f.z ?? 0) - (f.h - was)).toFixed(3); } else if (role === 'floor') { if (f.through) return false; f.h = keep(f.h - d); } else if (role === 'round') f.dia = keep(f.dia + (cut ? -2 : 2) * d);
  else if (/^[+-][uv]$/.test(role)) {
    const key = role[1] === 'u' ? 'w' : 'd', was = f[key], a = degToRad(f.turn ?? 0);
    f[key] = keep(was + (cut ? -d : d));
    const s = ((f[key] - was) / 2) * (role[0] === '+' ? 1 : -1), [x, y] = role[1] === 'u' ? [s * Math.cos(a), s * Math.sin(a)] : [-s * Math.sin(a), s * Math.cos(a)];
    f.x = +((f.x ?? 0) + x).toFixed(3); f.y = +((f.y ?? 0) + y).toFixed(3);
  } else return false;
  return true;
}

/* ================================================================== edges */

const CREASE = Math.cos(degToRad(28)), BEND = Math.cos(degToRad(32)), LAP = 0.02;
const at3 = (V, v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]];

// Every sharp edge of a solid, joined end to end into runs: a straight side, or the whole rim of a hole.
// { pts, closed, convex, tris: [[left, right] for each stretch], n: [[n1, n2] for each stretch] }
export function sharpEdges(meta) {
  if (meta.edges) return meta.edges;
  const { V, tris, face } = meta, side = new Map(), n = tris.length / 3, key = (a, b) => a * 4194304 + b, nor = (t) => [face[t * 3], face[t * 3 + 1], face[t * 3 + 2]];
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) side.set(key(tris[t * 3 + k], tris[t * 3 + ((k + 1) % 3)]), t);
  const from = new Map(), all = [];
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = tris[t * 3 + k], b = tris[t * 3 + ((k + 1) % 3)], u = side.get(key(b, a));
    if (a > b || u === undefined) continue;
    const n1 = nor(t), n2 = nor(u);
    if (dot(n1, n2) > CREASE) continue;
    const d = add(at3(V, b), at3(V, a), -1);
    if (Math.hypot(...d) < 0.05) continue;
    const e = unit(d), convex = dot(n1, cross(n2, e)) > 0, one = { used: false, convex };       // into the second face is e x n2: behind the first one on an outside edge
    const put = (p, q, dir, x, y, s, r) => { const w = { one, a: p, b: q, e: dir, n1: x, n2: y, tris: [s, r] }; (from.get(p) ?? from.set(p, []).get(p)).push(w); return w; };
    all.push(put(a, b, e, n1, n2, t, u)); put(b, a, e.map((x) => -x), n2, n1, u, t);
  }
  const next = (w) => (from.get(w.b) ?? []).filter((x) => !x.one.used && x.one.convex === w.one.convex && dot(x.e, w.e) > BEND && dot(x.n1, w.n1) > 0.8 && dot(x.n2, w.n2) > 0.8).sort((x, y) => dot(y.e, w.e) - dot(x.e, w.e))[0];
  const back = (w) => from.get(w.b).find((x) => x.one === w.one), runs = [];
  for (const seed of all) {
    if (seed.one.used) continue;
    seed.one.used = true;
    const list = [seed];
    let closed = false;
    for (let w = seed; (w = next(w));) { w.one.used = true; list.push(w); if (w.b === seed.a) { closed = list.length > 2; break; } }
    if (!closed) for (let w = back(seed); (w = next(w));) { w.one.used = true; list.unshift(back(w)); }
    if (closed && dot(list.at(-1).e, seed.e) < BEND) closed = false;
    runs.push({ pts: [...list.map((w) => at3(V, w.a)), ...(closed ? [] : [at3(V, list.at(-1).b)])], ids: [...list.map((w) => w.a), ...(closed ? [] : [list.at(-1).b])], closed, convex: seed.one.convex, tris: list.map((w) => w.tris), n: list.map((w) => [w.n1, w.n2]), e: list.map((w) => w.e) });
  }
  return (meta.edges = runs);
}

// The same edges as plain lines, for drawing, from any shape's triangles.
export function crispLines(geometry) {
  const p = geometry.attributes.position, idx = geometry.index, n = idx ? idx.count : p.count, seen = new Map(), V = [], tris = [];
  for (let i = 0; i < n; i += 3) {
    const t = [0, 1, 2].map((k) => { const v = idx ? idx.getX(i + k) : i + k, q = [p.getX(v) * MM, p.getY(v) * MM, p.getZ(v) * MM], id = q.map((x) => Math.round(x * 2000)).join(); if (!seen.has(id)) { seen.set(id, V.length / 3); V.push(...q); } return seen.get(id); });
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(...t);
  }
  const out = [];
  for (const run of sharpEdges(surface(V, tris))) run.e.forEach((_, i) => out.push(...run.pts[i].map((x) => x / MM), ...run.pts[(i + 1) % run.pts.length].map((x) => x / MM)));
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
}

// Straight across each face, away from the edge.
const across = (run, i) => [cross(run.n[i][0], run.e[i]), cross(run.e[i], run.n[i][1])];
// The angle between the two faces, and how far from the edge a finish of this size reaches along them.
const opening = (run, i) => { const [a, b] = across(run, i); return Math.acos(clamp(dot(a, b), -1, 1)); };

// The largest size that still fits on both faces of a run.
export function edgeRoom(meta, run, style = 'round') {
  const every = Math.max(1, Math.floor(run.e.length / 8)), mine = new Set(run.tris.map((t) => t.join()));
  let most = 1e9;
  for (let i = 0; i < run.e.length; i += every) {
    const p = run.pts[i], mid = add(p, run.pts[(i + 1) % run.pts.length] ?? p).map((x) => x / 2), dirs = across(run, i), open = opening(run, i);
    dirs.forEach((dir, s) => {
      const region = faceRegion(meta, run.tris[i][s], true).tris, inside = new Set(region);
      let room = 1e9;
      for (const t of region) for (let k = 0; k < 3; k++) {
        const a = meta.tris[t * 3 + k], b = meta.tris[t * 3 + ((k + 1) % 3)], other = meta.around.get(a).find((o) => o !== t && [0, 1, 2].some((q) => meta.tris[o * 3 + q] === b));
        if (other !== undefined && inside.has(other)) continue;
        const A = add(at3(meta.V, a), mid, -1), B = add(at3(meta.V, b), mid, -1), ya = dot(A, run.e[i]), yb = dot(B, run.e[i]);
        if ((ya > 0) === (yb > 0)) continue;
        const x = dot(A, dir) + ((dot(B, dir) - dot(A, dir)) * ya) / (ya - yb);
        if (x > 0.02) room = Math.min(room, mine.has(`${t},${other}`) || mine.has(`${other},${t}`) ? x / 2 : x);
      }
      most = Math.min(most, room * 0.98 * (style === 'round' ? Math.tan(open / 2) : 1));
    });
  }
  return most;
}

// The sliver between the sharp corner and its new round or slanted face, as one closed solid along the run.
function edgeTool(meta, run, r, style) {
  const N = run.pts.length, last = run.e.length - 1, sign = run.convex ? 1 : -1, rings = [];
  for (let i = 0; i < N; i++) {
    const p = i - 1 < 0 ? (run.closed ? last : 0) : i - 1, q = Math.min(i, last), e = unit(add(run.e[p], run.e[q])), square = (n) => unit(add(n, e, -dot(n, e)));
    const n1 = square(add(run.n[p][0], run.n[q][0])), n2 = square(add(run.n[p][1], run.n[q][1])), t1 = cross(n1, e), t2 = cross(e, n2), open = Math.acos(clamp(dot(t1, t2), -1, 1));
    const set = style === 'round' ? r / Math.tan(open / 2) : r, E = run.pts[i], p1 = add(E, t1, set), p2 = add(E, t2, set), lap = LAP * sign, line = [p1];
    if (style === 'round') {
      const C = add(E, unit(add(t1, t2)), r / Math.sin(open / 2)), a = unit(add(p1, C, -1)), b = unit(add(p2, C, -1)), turn = Math.acos(clamp(dot(a, b), -1, 1)), steps = clamp(Math.ceil(turn / degToRad(r > 4 ? 5 : 7.5)), 4, 40);
      run.steps ??= steps;
      for (let k = 1; k < run.steps; k++) { const x = (turn * k) / run.steps; line.push(add(C, add(a.map((v) => (v * Math.sin(turn - x)) / Math.sin(turn)), b, Math.sin(x) / Math.sin(turn)), r)); }
    }
    line.push(p2);
    // both ends run on a little, through the faces: ending exactly on a face would leave hair-thin slivers
    const on = (tip, from, n) => { const d = unit(add(tip, from, -1)), rise = Math.abs(dot(d, n)); return add(tip, d, Math.min(LAP / Math.max(rise, 0.02), set * 0.6)); };
    line[0] = on(p1, line[1], n1); line[line.length - 1] = on(p2, line.at(-2), n2);
    const ring = [add(E, add(n1, n2), lap / Math.max(0.15, 1 + dot(n1, n2))), ...line];
    // an open end is cut to lie on the face it runs into
    if (!run.closed && (i === 0 || i === N - 1)) {
      const out = i ? e : e.map((x) => -x), wall = meta.around.get(run.ids[i]).map((t) => [0, 1, 2].map((k) => meta.face[t * 3 + k])).filter((n) => dot(n, run.n[q][0]) < 0.98 && dot(n, run.n[q][1]) < 0.98).sort((a, b) => Math.abs(dot(b, out)) - Math.abs(dot(a, out)))[0], lean = wall ? dot(wall, out) : 1;
      const past = (lean > 0) === run.convex ? LAP : 0, W = wall && Math.abs(lean) > 0.25 ? wall : out, k = dot(W, out);
      ring.forEach((v, j) => { ring[j] = add(v, out, dot(W, add(E, v, -1)) / k + past); });
    }
    rings.push(ring);
  }
  delete run.steps;
  const K = rings[0].length, P = rings.flat(2), T = [], id = (i, k) => (i % N) * K + (k % K);
  for (let i = 0; i < (run.closed ? N : N - 1); i++) for (let k = 0; k < K; k++) T.push(id(i, k), id(i + 1, k), id(i + 1, k + 1), id(i, k), id(i + 1, k + 1), id(i, k + 1));
  if (!run.closed) for (let k = 1; k < K - 1; k++) T.push(id(0, 0), id(0, k), id(0, k + 1), id(N - 1, 0), id(N - 1, k + 1), id(N - 1, k));
  let volume = 0;
  for (let i = 0; i < T.length; i += 3) { const [a, b, c] = [T[i], T[i + 1], T[i + 2]].map((v) => add(P.slice(v * 3, v * 3 + 3), run.pts[0], -1)); volume += dot(a, cross(b, c)); }
  if (volume < 0) for (let i = 0; i < T.length; i += 3) [T[i + 1], T[i + 2]] = [T[i + 2], T[i + 1]];
  return new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(T) }));
}

// What is remembered about a picked edge: a spot on it and the faces beside it. That is enough to find it again after
// an earlier step changes size.
export function edgeRef(run, i) {
  const a = run.pts[i], b = run.pts[(i + 1) % run.pts.length], round = (v) => v.map((x) => +x.toFixed(4));
  return { p: round(add(a, b).map((x) => x / 2)), n1: round(run.n[i][0]), n2: round(run.n[i][1]), out: run.convex };
}
export function findEdge(meta, ref) {
  let best = null, near = 1e9;
  for (const run of sharpEdges(meta)) {
    if (run.convex !== ref.out) continue;
    run.e.forEach((e, i) => {
      const [x, y] = run.n[i];
      if (!((dot(x, ref.n1) > 0.9 && dot(y, ref.n2) > 0.9) || (dot(x, ref.n2) > 0.9 && dot(y, ref.n1) > 0.9))) return;
      const A = run.pts[i], B = run.pts[(i + 1) % run.pts.length], L = Math.hypot(...add(B, A, -1)), t = clamp(dot(add(ref.p, A, -1), e), 0, L), d = Math.hypot(...add(ref.p, add(A, e, t), -1));
      if (d < near) { near = d; best = run; }
    });
  }
  return best;
}

function finishEdges(body, f, own, note) {
  const meta = topology(body.getMesh()), runs = [...new Set(f.edges.map((x) => findEdge(meta, x)).filter(Boolean))], cut = [], fill = [];
  for (const run of runs) { const r = Math.min(f.r, edgeRoom(meta, run, f.edgeStyle)); if (r > 0.05) (run.convex ? cut : fill).push(own(edgeTool(meta, run, r, f.edgeStyle ?? 'round'))); }
  const join = (list) => { const one = own((list.length > 1 ? own(M.Manifold.union(list)) : list[0]).asOriginal()); note(one); return one; };
  if (cut.length) body = own(body.subtract(join(cut)));
  if (fill.length) body = own(body.add(join(fill)));
  return body;
}

/* ================================================================= slices */

// Shared points in millimetres, after a matrix. Tiny gaps are stitched when the plain way does not close.
function solidFrom(geometry, matrix) {
  const p = new THREE.Vector3(), make = (points, tris) => {
    const P = new Float32Array(points.length);
    for (let i = 0; i < points.length; i += 3) { p.set(points[i], points[i + 1], points[i + 2]).applyMatrix4(matrix).multiplyScalar(MM); P[i] = p.x; P[i + 1] = p.y; P[i + 2] = p.z; }
    const T = Uint32Array.from(tris); if (matrix.determinant() < 0) for (let i = 0; i < T.length; i += 3) [T[i + 1], T[i + 2]] = [T[i + 2], T[i + 1]];
    let s = null;
    try { s = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: P, triVerts: T })); if (!s.isEmpty() && s.volume() > 0) return s; } catch { /* not closed */ }
    s?.delete(); return null;
  };
  const flat = standardize(geometry), w = weld(flat); flat.dispose();
  return make(w.points, w.tris) ?? (() => { try { const s = sealSeams(w); return make(s.points, s.tris); } catch { return null; } })();
}

const PLANES = [[[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]]];      // two directions along the cut and the one across it, for X, Y and Z
// A solid lying ready to be sliced across one axis. Call free() when done.
export function readySlice(geometry, matrix, axis) {
  const s = solidFrom(geometry, matrix);
  if (!s) return null;
  const [u, v, n] = PLANES[axis], turned = s.transform([u[0], v[0], n[0], 0, u[1], v[1], n[1], 0, u[2], v[2], n[2], 0, 0, 0, 0, 1]); s.delete();
  return { solid: turned, free: () => turned.delete() };
}
export const onSlice = (axis, at, [a, b]) => add(add(PLANES[axis][2].map((x) => x * at), PLANES[axis][0], a), PLANES[axis][1], b);

// Cuts every ready solid at one height (mm). Gives back, for each: its filled outline, the places thinner than `wall`,
// and between them: overlaps and the smallest gap.
export function slice(list, at, wall) {
  const trash = [], own = (x) => { trash.push(x); return x; }, fill = (cs) => { const loops = cs.toPolygons(); return { loops, tris: loops.length ? M.triangulate(loops).flat() : [] }; };
  try {
    const cuts = list.map((s) => { const cs = own(s.solid.slice(at)); return cs.isEmpty() ? null : cs; });
    const parts = cuts.map((cs) => {
      if (!cs) return null;
      let thin = null;
      if (wall) {                                          // shrink by half the wall and grow back: whatever is lost was too thin
        const kept = own(own(cs.offset(-wall / 2, 'Miter', 3)).offset(wall / 2 + 0.01, 'Miter', 3)), lost = own(cs.subtract(kept)), real = lost.decompose().map(own).filter((x) => { const core = own(x.offset(-0.03, 'Miter', 3)); return !core.isEmpty() && x.area() > 0.15; });
        if (real.length) thin = fill(real.length > 1 ? own(M.CrossSection.compose(real)) : real[0]);
      }
      return { ...fill(cs), thin };
    });
    const overlaps = [];
    let gap = null;
    const boxes = cuts.map((cs) => cs?.bounds());
    for (let i = 0; i < cuts.length; i++) for (let j = i + 1; j < cuts.length; j++) {
      if (!cuts[i] || !cuts[j]) continue;
      const A = boxes[i], B = boxes[j], far = Math.max(A.min[0] - B.max[0], B.min[0] - A.max[0], A.min[1] - B.max[1], B.min[1] - A.max[1]);
      if (far > (gap?.d ?? 5)) continue;
      if (far < 0) { const both = own(cuts[i].intersect(cuts[j])); if (both.area() > 0.05) { overlaps.push({ i, j, area: both.area(), ...fill(both) }); continue; } }
      const near = nearest(parts[i].loops, parts[j].loops, gap?.d ?? 5);
      if (near && near.d > 0.005) gap = { i, j, ...near };                       // touching faces are meant to touch
    }
    return { parts, overlaps, gap };
  } finally { trash.forEach((x) => { try { x.delete(); } catch { /* already gone */ } }); }
}
// The closest two points of two sets of outlines, if nearer than `most`.
function nearest(a, b, most) {
  let best = null, d = most;
  const go = (P, Q, turn) => {
    const segs = [];
    for (const l of Q) for (let i = 0; i < l.length; i++) segs.push([l[i], l[(i + 1) % l.length]]);
    for (const l of P) for (const p of l) for (const [s, e] of segs) {
      if (Math.min(s[0], e[0]) - p[0] > d || p[0] - Math.max(s[0], e[0]) > d || Math.min(s[1], e[1]) - p[1] > d || p[1] - Math.max(s[1], e[1]) > d) continue;
      const x = e[0] - s[0], y = e[1] - s[1], t = clamp(((p[0] - s[0]) * x + (p[1] - s[1]) * y) / (x * x + y * y || 1), 0, 1), q = [s[0] + x * t, s[1] + y * t], k = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (k < d) { d = k; best = { d: k, a: turn ? q : p, b: turn ? p : q }; }
    }
  };
  go(a, b, false); go(b, a, true);
  return best;
}

/* ============================================================= thin walls */

let tree = null;
// Looks straight through the material from many spots on the surface. Every place thinner than `wall` (mm) comes back as
// triangles in the shape's own units, with the thinnest wall found.
export async function thinWalls(geometry, scale, wall, budget = 30000) {
  tree ??= import('three-mesh-bvh');
  const { MeshBVH } = await tree, g = new THREE.BufferGeometry(), src = geometry.index ? geometry.toNonIndexed() : geometry, P = Float32Array.from({ length: src.attributes.position.count * 3 }, (_, i) => src.attributes.position.getComponent(Math.floor(i / 3), i % 3));
  g.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3)); g.scale(scale.x * MM, scale.y * MM, scale.z * MM);
  const Q = g.attributes.position.array, n = Q.length / 9, bvh = new MeshBVH(g, { indirect: true }), ray = new THREE.Ray(), flip = scale.x * scale.y * scale.z < 0 ? -1 : 1, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nor = new THREE.Vector3(), e = new THREE.Vector3(), out = [];
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), half = (p, q) => p.map((x, i) => (x + q[i]) / 2);
  let total = 0, min = Infinity;
  for (let t = 0; t < n; t++) { a.fromArray(Q, t * 9); total += b.fromArray(Q, t * 9 + 3).sub(a).cross(c.fromArray(Q, t * 9 + 6).sub(a)).length() / 2; }
  const cell = Math.max(0.6, Math.sqrt((total / budget) * 2.5)), skip = Math.max(1, Math.ceil(n / budget / 3));
  let rest = performance.now();
  for (let t = 0; t < n; t += skip) {
    if (performance.now() - rest > 25) { await new Promise((r) => setTimeout(r)); rest = performance.now(); }      // the page stays smooth
    a.fromArray(Q, t * 9); b.fromArray(Q, t * 9 + 3); c.fromArray(Q, t * 9 + 6);
    nor.copy(b).sub(a).cross(e.copy(c).sub(a)); if (nor.lengthSq() < 1e-8) continue; nor.normalize().multiplyScalar(-flip);
    // halve the longest side until every piece is small: long slivers stay cheap
    const todo = [[a.toArray(), b.toArray(), c.toArray(), 0]];
    while (todo.length) {
      const [p, q, r, deepness] = todo.pop(), pq = far(p, q), qr = far(q, r), rp = far(r, p), most = Math.max(pq, qr, rp);
      if (most > cell && deepness < 16) {
        if (most === pq) { const m = half(p, q); todo.push([p, m, r, deepness + 1], [m, q, r, deepness + 1]); } else if (most === qr) { const m = half(q, r); todo.push([q, m, p, deepness + 1], [m, r, p, deepness + 1]); } else { const m = half(r, p); todo.push([r, m, q, deepness + 1], [m, p, q, deepness + 1]); }
        continue;
      }
      ray.origin.set((p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3).addScaledVector(nor, 0.003); ray.direction.copy(nor);
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (!hit || hit.face.normal.dot(nor) * flip < 0.7) continue;                 // only a wall if the far side faces the other way
      const deep = hit.distance + 0.003;
      if (deep < 0.02) continue;
      min = Math.min(min, deep);
      if (deep < wall - 1e-3) for (const v of [p, q, r]) out.push(v[0] / (scale.x * MM), v[1] / (scale.y * MM), v[2] / (scale.z * MM));
    }
  }
  g.dispose(); if (src !== geometry) src.dispose();
  return { min, positions: new Float32Array(out) };
}

/* ============================================================ make editable */

// Any closed shape can become a part: its surface is the first step, and faces can then be pulled, drilled and built on.
export async function fromGeometry(geometry, scale = new THREE.Vector3(1, 1, 1)) {
  await loadKernel();
  const pos = geometry.attributes.position, idx = geometry.index, n = idx ? idx.count : pos.count;
  if (n / 3 > 60000) throw new Error('That shape has too many triangles to edit as a part (the limit is 60,000).');
  const key = new Map(), P = [], T = [];
  for (let i = 0; i < n; i += 3) {
    const t = [0, 1, 2].map((k) => { const v = idx ? idx.getX(i + k) : i + k, p = [pos.getX(v) * scale.x * MM, pos.getY(v) * scale.y * MM, pos.getZ(v) * scale.z * MM], id = p.map((x) => Math.round(x * 500)).join(); if (!key.has(id)) { key.set(id, P.length / 3); P.push(...p); } return key.get(id); });
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) T.push(...(scale.x * scale.y * scale.z < 0 ? [t[0], t[2], t[1]] : t));
  }
  const p = new Float32Array(P), t = new Uint32Array(T), mesh = new M.Mesh({ numProp: 3, vertProperties: p, triVerts: t });
  let solid;
  try { solid = new M.Manifold(mesh); } catch { throw new Error('That shape has gaps in its surface, so it cannot be edited as a solid part.'); }
  try { if (solid.isEmpty() || solid.volume() <= 0) throw new Error('That shape is not a closed solid, so it cannot be edited as a part.'); } finally { solid.delete(); }
  return { p: pack(p), t: pack(t) };
}
