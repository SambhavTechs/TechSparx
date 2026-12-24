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

const tint = new THREE.Color();
function toGeometry(cad, mesh, made) {
  const P = mesh.vertProperties, np = mesh.numProp, T = mesh.triVerts, n = T.length / 3, merge = new Map();
  for (let i = 0; i < mesh.mergeFromVert.length; i++) merge.set(mesh.mergeFromVert[i], mesh.mergeToVert[i]);
  const V = new Float32Array((P.length / np) * 3);
  for (let i = 0; i < P.length / np; i++) for (let k = 0; k < 3; k++) V[i * 3 + k] = P[i * np + k];
  const tris = new Uint32Array(T.length), feat = new Int32Array(n), face = new Float32Array(n * 3), size = new Float32Array(n);
  for (let i = 0; i < T.length; i++) tris[i] = merge.get(T[i]) ?? T[i];
  for (let r = 0; r < mesh.runOriginalID.length; r++) for (let t = mesh.runIndex[r] / 3; t < mesh.runIndex[r + 1] / 3; t++) feat[t] = made.get(mesh.runOriginalID[r]) ?? 0;
  const around = new Map();
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => { const v = tris[t * 3 + k]; (around.get(v) ?? around.set(v, []).get(v)).push(t); return [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]; });
    const x = cross(add(b, a, -1), add(c, a, -1)), l = Math.hypot(...x) || 1;
    face.set(x.map((q) => q / l), t * 3); size[t] = l;
  }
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
export function faceRegion(meta, t) {
  const { tris, face, around, feat, V } = meta, n = [0, 1, 2].map((k) => face[t * 3 + k]), v0 = tris[t * 3], d = V[v0 * 3] * n[0] + V[v0 * 3 + 1] * n[1] + V[v0 * 3 + 2] * n[2];
  const flat = new Set([t]), grow = (set, test) => { const todo = [t]; while (todo.length) { const a = todo.pop(); for (let k = 0; k < 3; k++) { const p = tris[a * 3 + k], q = tris[a * 3 + ((k + 1) % 3)]; for (const b of around.get(p)) if (!set.has(b) && (tris[b * 3] === q || tris[b * 3 + 1] === q || tris[b * 3 + 2] === q) && test(a, b)) { set.add(b); todo.push(b); } } } };
  grow(flat, (a, b) => face[b * 3] * n[0] + face[b * 3 + 1] * n[1] + face[b * 3 + 2] * n[2] > 0.99995 && Math.abs(V[tris[b * 3] * 3] * n[0] + V[tris[b * 3] * 3 + 1] * n[1] + V[tris[b * 3] * 3 + 2] * n[2] - d) < 0.02);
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
  if (f.shape === 'mesh' || (f.count > 1 && Math.abs(up) < 0.99)) return null;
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
