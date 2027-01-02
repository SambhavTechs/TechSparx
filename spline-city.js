// The highway you draw, and the city that grows along it.
//
//   layRoad()     a smooth road through your points: where it runs, how high it is, and what is nearest to any spot
//   buildTown()   asphalt with lane lines and kerbs, pavements, bridges on pillars, towers, brick houses, shops, street
//                 lamps, trees, neon, zip lines, traffic that keeps its lane and distance, and people on the pavements
//
// Every building of a kind is one draw call: a box per building, and the picture of its windows is laid out by the graphics
// card from the box's real size. Moving a point of the road builds only this part of the map again, not the sky or the land.
// It is used by own-world.js; the ground, sky, water and walking come from open-world.js.

import * as THREE from 'three';
import { clamp, lerp, smooth, rng, tinted, fuse, fbm } from './open-world.js';
import { facade, shopFront, paving, signs, STYLE, paper, picture, grit } from './open-world-city.js';
import { rooms, stock } from './facades.js';

const { PI } = Math, TAU = PI * 2, UP = new THREE.Vector3(0, 1, 0);
export const HALF = 8, WALK = 11.6, KERB = 0.15;                  // half the road, the outer edge of the pavement, how high the kerb is
const LANES = [2.05, 5.75], FLOOR = 3.4, SHOP = 4.6;

/* ------------------------------------------------------------------ the road */

export function layRoad(points, loop = false) {
  if (points.length < 2) return null;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), loop && points.length > 2, 'centripetal'), closed = curve.closed;
  curve.arcLengthDivisions = Math.min(3000, points.length * 60);
  const long = curve.getLength(), n = Math.max(2, Math.round(long / 2)), step = long / n, X = new Float32Array(n + 1), Y = new Float32Array(n + 1), Z = new Float32Array(n + 1), DX = new Float32Array(n + 1), DZ = new Float32Array(n + 1), v = new THREE.Vector3();
  for (let i = 0; i <= n; i++) { curve.getPointAt(Math.min(1, i / n), v); X[i] = v.x; Y[i] = v.y; Z[i] = v.z; }
  for (let i = 0; i <= n; i++) { const a = i ? i - 1 : closed ? n - 1 : 0, b = i < n ? i + 1 : closed ? 1 : n, x = X[b] - X[a], z = Z[b] - Z[a], l = Math.hypot(x, z) || 1; DX[i] = x / l; DZ[i] = z / l; }
  // A coarse map of what is near what, so asking about any spot costs almost nothing.
  const CELL = 4, REACH = 116; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i <= n; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
  x0 -= REACH; z0 -= REACH; x1 += REACH; z1 += REACH;
  const W = Math.ceil((x1 - x0) / CELL), H = Math.ceil((z1 - z0) / CELL), near_ = new Int32Array(W * H).fill(-1), far = new Float32Array(W * H).fill(REACH * REACH), R = Math.ceil(REACH / CELL);
  for (let i = 0; i <= n; i += 3) {
    const ci = Math.floor((X[i] - x0) / CELL), cj = Math.floor((Z[i] - z0) / CELL);
    for (let j = Math.max(0, cj - R); j <= Math.min(H - 1, cj + R); j++) for (let k = Math.max(0, ci - R); k <= Math.min(W - 1, ci + R); k++) { const dx = x0 + (k + 0.5) * CELL - X[i], dz = z0 + (j + 0.5) * CELL - Z[i], d = dx * dx + dz * dz, at = j * W + k; if (d < far[at]) { far[at] = d; near_[at] = i; } }
  }
  const found = { d: 0, y: 0, at: 0, side: 0 };                    // one answer, used again and again: read it before asking the next question
  function near(x, z) {
    const k = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL); if (k < 0 || j < 0 || k >= W || j >= H) return null;
    const c = near_[j * W + k]; if (c < 0) return null;
    let best = 1e18;
    for (let q = c - 5; q < c + 5; q++) {
      const a = closed ? (q + n) % n : q; if (a < 0 || a >= n) continue;
      const ex = X[a + 1] - X[a], ez = Z[a + 1] - Z[a], t = clamp(((x - X[a]) * ex + (z - Z[a]) * ez) / (ex * ex + ez * ez || 1), 0, 1), dx = x - X[a] - ex * t, dz = z - Z[a] - ez * t, d = dx * dx + dz * dz;
      if (d < best) { best = d; found.y = Y[a] + (Y[a + 1] - Y[a]) * t; found.at = (a + t) * step; found.side = Math.sign(-dx * DZ[a] + dz * DX[a]) || 1; }
    }
    found.d = Math.sqrt(best);
    return found;
  }
  // where you are after so many metres; across: metres to the right of the middle
  const spot = { x: 0, y: 0, z: 0, dx: 1, dz: 0 };
  function at(s, across = 0, out = spot) {
    s = closed ? ((s % long) + long) % long : clamp(s, 0, long); const f = Math.min(n - 1e-4, s / step), a = Math.floor(f), t = f - a; let dx = lerp(DX[a], DX[a + 1], t), dz = lerp(DZ[a], DZ[a + 1], t); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    out.x = lerp(X[a], X[a + 1], t) - dz * across; out.y = lerp(Y[a], Y[a + 1], t); out.z = lerp(Z[a], Z[a + 1], t) + dx * across; out.dx = dx; out.dz = dz; return out;
  }
  return { curve, closed, long, n, step, X, Y, Z, DX, DZ, near, at };
}

/* --------------------------------------------------------------- the surfaces */

function asphalt(shared) {
  const W = 1024, H = 1536, [cc, c] = paper(W, H), r = rng(19), k = W / (HALF * 2), white = 'rgba(236,234,226,.92)';
  c.fillStyle = '#414246'; c.fillRect(0, 0, W, H); grit(c, W, H, 120000, r, 0.12);
  for (let i = 0; i < 5; i++) { c.fillStyle = `rgba(20,20,24,${0.1 + r() * 0.16})`; c.fillRect(r() * W * 0.8, r() * H, 80 + r() * 260, 160 + r() * 500); }
  for (const lane of [-LANES[1], -LANES[0], LANES[0], LANES[1]]) for (const w of [-0.85, 0.85]) { const x = (HALF + lane + w) * k, g = c.createLinearGradient(x - 28, 0, x + 28, 0); g.addColorStop(0, 'rgba(22,22,24,0)'); g.addColorStop(0.5, 'rgba(22,22,24,.32)'); g.addColorStop(1, 'rgba(22,22,24,0)'); c.fillStyle = g; c.fillRect(x - 28, 0, 56, H); }
  c.fillStyle = 'rgba(232,184,60,.95)'; for (const x of [-0.2, 0.08]) c.fillRect((HALF + x) * k, 0, 0.12 * k, H);
  c.fillStyle = white; for (const x of [-7.6, 7.48]) c.fillRect((HALF + x) * k, 0, 0.12 * k, H);
  for (const x of [-3.96, 3.84]) for (let m = 0; m < 4; m++) c.fillRect((HALF + x) * k, (m / 4) * H, 0.12 * k, H / 8);
  const map = picture(cc); map.anisotropy = 16;
  return wet(new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide }), shared, 1);
}
// Rain darkens the ground and stands in puddles, which are flat and mirror the city.
function wet(m, shared, deep) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uWet: shared.uWet, uNoise: shared.uNoise, uTime: shared.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWay;').replace('#include <project_vertex>', `vec4 way_ = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
      way_ = instanceMatrix * way_;
      #endif
      vWay = (modelMatrix * way_).xyz;
      #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWay; uniform float uWet, uTime; uniform sampler2D uNoise; float gPool;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 q1 = texture2D(uNoise, vWay.xz * 0.013), q2 = texture2D(uNoise, vWay.xz * 0.11), q3 = texture2D(uNoise, vWay.xz * 1.9), q5 = texture2D(uNoise, vWay.xz * 9.3);
        gPool = smoothstep(0.52, 0.62, q1.g * 0.55 + q2.r * 0.5) * uWet * ${deep.toFixed(1)};
        diffuseColor.rgb *= (0.74 + 0.44 * q1.r) * (0.84 + 0.3 * q2.g) * (0.86 + 0.28 * q3.b) * (0.8 + 0.4 * q5.a) * (1.0 - 0.5 * uWet) * (1.0 - 0.25 * gPool);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.36, uWet), 0.03, gPool);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gPool > 0.02) { vec4 w1 = texture2D(uNoise, vWay.xz * 0.9 + uTime * vec2(0.05, 0.03)), w2 = texture2D(uNoise, vWay.xz * 2.1 - uTime * vec2(0.06, 0.04)); normal = normalize(mix(normal, normalize(vNormal) + (viewMatrix * vec4(w1.r - 0.5, 0.0, w2.g - 0.5, 0.0)).xyz * 0.07, gPool)); }`);
  };
  m.customProgramCacheKey = () => `roadwet${deep}`;
  return m;
}
// Pictures of windows on a unit box, laid out from the size of each building.
function onBoxes(m, across, up, key) {
  const inner = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    inner?.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSize;')
      .replace('#include <uv_vertex>', `vec2 tile_ = abs(normal.y) > 0.5 ? vec2(0.0) : vec2(max(1.0, floor((abs(normal.x) > 0.5 ? aSize.z : aSize.x) / ${across.toFixed(2)} + 0.5)) * 0.25, ${up ? `floor(aSize.y / ${up.toFixed(2)} + 0.5) * 0.25` : '1.0'}); vec2 lay_ = uv * tile_ + vec2(aSize.w, 0.0);
      ${THREE.ShaderChunk.uv_vertex.replace(/vec3\(\s*\w+_UV,\s*1\s*\)/g, 'vec3( lay_, 1 )')}`)
      .replace('vOut = position; vFace = normal;', 'vOut = (instanceMatrix * vec4(position, 1.0)).xyz; vFace = normalize(mat3(instanceMatrix) * normal);');
  };
  m.customProgramCacheKey = () => `boxes-${key}`;
  return m;
}

/* ------------------------------------------------------------------- the town */

export async function buildTown(kit, own) {
  const { app, group, level: L, shared, updates, solid, unsolid, pause, focus, leafy } = kit, mood = kit.mood, night = mood.night, C = kit.city ?? null;      // C: the new engine's own materials, buildings and lamps (src/engine/workspaces/outdoors.js)
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.65 });
  const goods = C ? null : stock(), M = C ? C.materials : { shop: shopFront(night), sign: signs(night), road: asphalt(shared), pave: wet(paving(), shared, 0.5) };
  if (!C) for (const k of Object.keys(STYLE)) { M[k] = onBoxes(rooms(facade(k, night), shared, { kind: k === 'glass' ? 'office' : 'home', size: [STYLE[k].bay, FLOOR, k === 'glass' ? 8 : 4.6] }), STYLE[k].bay, FLOOR, k === 'glass' ? 'office' : 'home'); await pause(); }
  if (!C) { rooms(M.shop, shared, { kind: 'shop', size: [4.4, 4.25, 6.5], goods }); onBoxes(M.shop, 4.4, 0, 'shop');
  kit.mirrors.push(M.glass); }
  const neon = new THREE.MeshBasicMaterial({ toneMapped: true }), glowOf = () => new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: 0 }), bulbs = glowOf();
  if (!C) { M.sign.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;').replace('#include <uv_vertex>', THREE.ShaderChunk.uv_vertex.replace(/vec3\(\s*\w+_UV,\s*1\s*\)/g, 'vec3( uv * vec2( 0.5, 0.125 ) + aCell, 1 )')); }; M.sign.customProgramCacheKey = () => 'signs-inst'; }

  const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); cube.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72).fill(1), 3));
  const box = (w, h, d, x, y, z, color) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color), cyl = (a, b, h, n, x, y, z, color) => tinted(new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z), color), iron = '#2e3336';
  const lampShape = fuse([cyl(0.13, 0.17, 0.5, 14, 0, 0.25, 0, iron), cyl(0.05, 0.08, 7.2, 12, 0, 4, 0, iron), box(0.08, 0.08, 2.2, 0, 7.55, 1.05, iron), box(0.24, 0.09, 0.8, 0, 7.56, 2, iron)]), bulbShape = new THREE.BoxGeometry(0.2, 0.04, 0.66), pillar = cyl(0.9, 1.1, 1, 16, 0, 0.5, 0, '#a9a69e');
  const treeFine = kit.broadleaf(L.leaf), treeFar = kit.broadleaf(1, true), pineFine = kit.pine(L.leaf), pineFar = kit.pine(1, true), tubeShape = new THREE.BoxGeometry(1, 1, 1); await pause();
  const keepShapes = new Set([cube, lampShape, bulbShape, pillar, treeFine, treeFar, pineFine, pineFar, tubeShape]);

  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), tone = new THREE.Color(), cream = new THREE.Color('#f4f0e6');
  let land = null, road = null, lots = [], lotMap = new Map(), groves = [], lamps = [], tubes = null, zips = [], homes = 0;
  const add = (o, { cast = false, receive = true, veil = false } = {}) => { o.raycast = () => {}; o.castShadow = cast; o.receiveShadow = receive; if (veil) app.overlays.push(o); land.add(o); return o; };
  const many = (shape, mat, list, set, opts) => { if (!list.length) return null; const m = new THREE.InstancedMesh(shape, mat, list.length); list.forEach((q, i) => set(m, q, i)); m.computeBoundingSphere(); if (m.instanceColor) m.instanceColor.needsUpdate = true; return add(m, opts); };

  function clearLand() {
    if (!land) return;
    group.remove(land); unsolid('town');
    land.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !keepShapes.has(o.geometry)) o.geometry.dispose(); const i = app.overlays.indexOf(o); if (i >= 0) app.overlays.splice(i, 1); });
    app.wetThings = []; land = null;
  }

  /* ---- the strip itself: road, kerbs, pavements and the underside */
  function strip() {
    const { n, X, Y, Z, DX, DZ, step } = road, top = [], uv = [], idx = [], p = [], pu = [], pc = [], pi = [];
    for (let i = 0; i <= n; i++) {
      const rx = -DZ[i], rz = DX[i], v = -(i * step) / 24;
      top.push(X[i] - rx * HALF, Y[i], Z[i] - rz * HALF, X[i] + rx * HALF, Y[i], Z[i] + rz * HALF); uv.push(0, v, 1, v);
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(top, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
    const deck = add(new THREE.Mesh(g, M.road));
    // each band runs along the whole road: [from across, from up, to across, to up, shade]
    const bands = [[HALF, 0, HALF, KERB, 0.86], [HALF, KERB, HALF + 0.22, KERB, 0.95], [HALF + 0.22, KERB, WALK, KERB, 1], [WALK, KERB, WALK, -1.1, 0.7]];
    for (const side of [-1, 1]) for (const [a, ya, b, yb, shade] of bands) {
      const base = p.length / 3;
      for (let i = 0; i <= n; i++) { const rx = -DZ[i] * side, rz = DX[i] * side; p.push(X[i] + rx * a, Y[i] + ya, Z[i] + rz * a, X[i] + rx * b, Y[i] + yb, Z[i] + rz * b); const v = (i * step) / 2.4; pu.push(a / 2.4, v, (b + Math.abs(yb - ya)) / 2.4, v); pc.push(shade, shade, shade, shade, shade, shade); if (i < n) { const k = base + i * 2; if (side < 0) pi.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else pi.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    }
    const under = p.length / 3; for (let i = 0; i <= n; i++) { const rx = -DZ[i], rz = DX[i]; p.push(X[i] - rx * WALK, Y[i] - 1.1, Z[i] - rz * WALK, X[i] + rx * WALK, Y[i] - 1.1, Z[i] + rz * WALK); pu.push(0, i, 1, i); pc.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5); if (i < n) { const k = under + i * 2; pi.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); w.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2)); w.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3)); w.setIndex(pi); w.computeVertexNormals();
    M.pave.side = THREE.DoubleSide;
    const pave = add(new THREE.Mesh(w, M.pave), { cast: true });
    app.wetThings = shared.uWet.value > 0.4 ? [deck, pave] : [];
    land.userData.wet = [deck, pave];
    // bridges: pillars down to the ground, and a rail on both edges
    const legs = [], rails = [];
    for (let s = 6; s < road.long; s += 4) {
      const q = road.at(s), h = kit.terrainAt(q.x, q.z), high = q.y - h; if (high < 2.4) continue;
      if (Math.round(s / 4) % 6 === 0) for (const a of [-6.5, 6.5]) legs.push([q.x - q.dz * a, h - 1, q.z + q.dx * a, high]);
      for (const a of [-WALK + 0.12, WALK - 0.12]) rails.push([q.x - q.dz * a, q.y + KERB, q.z + q.dx * a, Math.atan2(q.dx, q.dz)]);
    }
    many(pillar, plain, legs, (m, [x, y, z, h], i) => m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.identity(), s4.set(1, h, 1))), { cast: true });
    many(cube, metal, rails.flatMap(([x, y, z, t]) => [[x, y, z, t, 0.08, 1.1, 0.08], [x, y + 1.02, z, t, 0.09, 0.08, 4.1], [x, y + 0.55, z, t, 0.05, 0.05, 4.1]]), (m, [x, y, z, t, a, b, c], i) => { m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(a, b, c))); m.setColorAt(i, tone.set('#aeb4b8')); }, { cast: true });
  }

  /* ---- buildings: places are tried along both sides, and kept when nothing is in the way */
  const LOT = 24, lotKey = (x, z) => Math.floor(x / LOT) * 4096 + Math.floor(z / LOT);
  const lotsBy = (x, z) => { const out = new Set(); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const l of lotMap.get(lotKey(x + i * LOT, z + j * LOT)) ?? []) out.add(l); return out; };
  const corners = (l) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [l.x + a * l.hx * l.c + b * l.hz * l.s, l.z - a * l.hx * l.s + b * l.hz * l.c]);
  function apart(a, b) { if (Math.hypot(a.x - b.x, a.z - b.z) > a.r + b.r) return true; const A = corners(a), B = corners(b); for (const l of [a, b]) for (const [ax, az] of [[l.c, -l.s], [l.s, l.c]]) { const f = (Q) => { let lo = 1e9, hi = -1e9; for (const [x, z] of Q) { const d = x * ax + z * az; lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; }, [p, q] = f(A), [u, v] = f(B); if (q < u + 0.4 || v < p + 0.4) return true; } return false; }
  const WALLS = { brick: ['#a5614a', '#8d4f3d', '#b98765', '#7f5a4a', '#c9a27e'], stone: ['#e0d6c2', '#cfc6b5', '#d9cdb8', '#bdb6aa'], stucco: ['#f6d9c4', '#f3efe4', '#cfe5e0', '#f7e3a8', '#f2c3bb', '#dfe6ee'], concrete: ['#d9d5cc', '#c6c5c0', '#e4e0d8'], glass: ['#c4d6e4', '#b2c9c6', '#d5d9de', '#a9bfd4'] };
  function place(r) {
    lots = []; lotMap = new Map();
    const dense = own.plan.density; if (dense < 0.03) return;
    const most = Math.round((C ? C.most : {  balanced: 130, high: 240, ultra: 380, max: 520 }[L.id] ?? 240) * (0.35 + 0.65 * dense)), heart = road.long * (0.35 + 0.3 * r());
    for (let row = 0; row < 3 && lots.length < most; row++) for (const side of [-1, 1]) {
      if (row > dense * 3.2) continue;
      let s = 14 + r() * 10;
      while (s < road.long - 14 && lots.length < most) {
        const core = Math.exp(-(((s - heart) / (road.long * 0.22 + 60)) ** 2)), [wide, deep] = C ? C.lot(r) : [13 + r() * 13, 13 + r() * 9], q = road.at(s, side * (WALK + 2.4 + deep / 2 + row * 27 + r() * 1.5)), yaw = Math.atan2(-q.dz, q.dx);
        s += wide + (r() < 0.75 ? 1.2 : 7 + r() * 16) + (1 - dense) * 26 * r();
        const l = { x: q.x, z: q.z, hx: wide / 2, hz: deep / 2, c: Math.cos(yaw), s: Math.sin(yaw), yaw, r: Math.hypot(wide, deep) / 2, base: q.y };
        if (Math.hypot(l.x, l.z) < 26 + l.r || Math.abs(l.x) > 500 || Math.abs(l.z) > 500) continue;        // the middle is for what you build yourself
        if (corners(l).some(([x, z]) => { const n = road.near(x, z); return n && n.d < WALK + 0.8; }) || (road.near(l.x, l.z)?.d ?? 99) < WALK + 2) continue;
        const ground = kit.terrainAt(l.x, l.z); if (Math.abs(ground - q.y) > 5) continue;                    // no houses under a bridge or in a cliff
        if ([...lotsBy(l.x, l.z)].some((o) => !apart(l, o))) continue;
        l.base = Math.min(ground, ...corners(l).map(([x, z]) => kit.terrainAt(x, z)));
        const tall = 2 + core * core * 26 * (0.4 + 0.75 * r()) * (0.45 + 0.75 * dense) + r() * 4 * dense; l.floors = C ? C.floors(Math.round(tall)) : Math.max(2, Math.round(tall));
        l.name = l.floors > 11 ? (r() < 0.62 ? 'glass' : r() < 0.5 ? 'stone' : 'concrete') : ['brick', 'brick', 'stone', 'concrete', 'stucco'][Math.floor(r() * 5)];
        l.wall = WALLS[l.name][Math.floor(r() * WALLS[l.name].length)]; l.y0 = Math.max(ground, l.base) + 0.02; l.front = row === 0 ? -side : 0; l.top = l.y0 + SHOP + l.floors * FLOOR + 0.55;
        const n = Math.ceil(l.r / LOT); lots.push(l); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const k = lotKey(l.x + i * LOT, l.z + j * LOT); if (!lotMap.has(k)) lotMap.set(k, []); if (!lotMap.get(k).includes(l)) lotMap.get(k).push(l); }
      }
    }
  }
  function raise(r) {
    if (C) { tubes = C.raise({ lots, land, solid, r }); if (tubes) tubes.visible = !!mood.neon; homes = lots.length; return; }
    const by = Object.fromEntries(Object.keys(STYLE).map((k) => [k, []])), shops = [], trims = [], boards = [], glows = [];
    const put = (l, x, y, z, w, h, d) => [l.x + x * l.c + z * l.s, y, l.z - x * l.s + z * l.c, l.yaw, w, h, d];
    for (const l of lots) {
      const W = l.hx * 2, D = l.hz * 2, pale = `#${tone.set(l.wall).lerp(cream, 0.5).getHexString()}`, off = Math.floor(r() * 4) / 4;
      shops.push([...put(l, 0, l.base - 0.6, 0, W - 0.5, l.y0 - l.base + 0.6 + SHOP - 0.3, D - 0.5), Math.floor(r() * 9) / 4, '#ffffff']);
      trims.push([...put(l, 0, l.y0 + SHOP - 0.4, 0, W + 0.35, 0.42, D + 0.35), pale], [...put(l, 0, l.base - 0.7, 0, W - 0.1, l.y0 - l.base + 0.85, D - 0.1), '#8d8a83']);
      let y = l.y0 + SHOP, w = W, d = D, left = l.floors; const steps = l.floors > 11 ? 3 : 1;
      for (let k = 0; k < steps; k++) {
        const n = k === steps - 1 ? left : Math.ceil(left * 0.45), h = n * FLOOR; left -= n;
        by[l.name].push([...put(l, 0, y, 0, w, h, d), off, l.wall]); y += h;
        trims.push([...put(l, 0, y - 0.05, 0, w + 0.5, 0.6, d + 0.5), pale]);
        if (k === steps - 1) { l.top = y + 0.55; l.tx = w / 2; l.tz = d / 2; for (let a = 0; a < 2 + r() * 3; a++) { const u = 1.1 + r() * 1.7; trims.push([...put(l, (r() - 0.5) * (w - 4), y + 0.5, (r() - 0.5) * (d - 4), u, 0.8 + r() * 1.3, u * 0.8), r() < 0.5 ? '#a9adb0' : '#60656a']); } }
        else { w -= 3.4; d -= 3.4; }
      }
      solid({ owner: 'town', x: l.x, z: l.z, r: l.r, hx: l.hx, hz: l.hz, c: l.c, s: l.s, top: l.top, building: true });
      if (l.front) {
        const face = l.front, z = face * (l.hz - 0.16), turn = l.yaw + (face > 0 ? 0 : PI), nSigns = Math.max(1, Math.floor(W / 7));
        for (let i = 0; i < nSigns; i++) { const q = put(l, ((i + 0.5) / nSigns - 0.5) * (W - 2), l.y0 + 3.86, z + face * 0.38, 1, 1, 1); boards.push([q[0], q[1], q[2], turn, Math.floor(r() * 16)]); }
        if (r() < 0.62) { const vertical = r() < 0.6, h = vertical ? 4 + r() * 7 : 0.16, wide = vertical ? 0.16 : 3 + r() * 5, hue = [[0.1, 2.6, 3.4], [3.6, 0.25, 1.9], [2.2, 0.5, 3.8], [3.6, 1.5, 0.2], [0.3, 3.2, 1.1]][Math.floor(r() * 5)]; for (const o of vertical ? [-0.32, 0.32] : [-0.2, 0.2]) { const q = put(l, (r() - 0.5) * 0.01 + (l.hx - 1.4) * (r() < 0.5 ? -1 : 1) + (vertical ? o : 0), l.y0 + 5.4 + (vertical ? h / 2 : o + 0.3), z + face * 0.42, 1, 1, 1); glows.push([q[0], q[1], q[2], l.yaw, wide, h, 0.12, hue]); } }
      }
    }
    const boxes = (list, mat, opts) => {
      if (!list.length) return;
      const g = cube.clone(), size = new Float32Array(list.length * 4); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 4));
      const m = new THREE.InstancedMesh(g, mat, list.length); list.forEach(([x, y, z, t, w, h, d, off, color], i) => { m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(w, h, d))); m.setColorAt(i, tone.set(color)); size.set([w, h, d, off], i * 4); }); m.computeBoundingSphere(); add(m, opts);
    };
    for (const k of Object.keys(by)) boxes(by[k], M[k], { cast: true });
    boxes(shops, M.shop, {});
    many(cube, plain, trims, (m, [x, y, z, t, w, h, d, color], i) => { m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(w, h, d))); m.setColorAt(i, tone.set(color)); }, { cast: true });
    if (boards.length) { const g = new THREE.PlaneGeometry(3.3, 0.74), cell = new Float32Array(boards.length * 2); boards.forEach(([, , , , k], i) => cell.set([(k % 2) / 2, 1 - (Math.floor(k / 2) + 1) / 8], i * 2)); g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2)); many(g, M.sign, boards, (m, [x, y, z, t], i) => m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(1, 1, 1))), {}); }
    tubes = many(tubeShape, neon, glows, (m, [x, y, z, t, w, h, d, hue], i) => { m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(w, h, d))); m.setColorAt(i, tone.setRGB(...hue)); }, { receive: false });
    if (tubes) tubes.visible = !!mood.neon;
    homes = lots.length;
  }

  /* ---- lamps, trees and wild plants */
  function grove(fine, light, spots) {
    if (!spots.length) return;
    const real_ = kit.tree && fine === treeFine, near = Math.min(spots.length, real_ ? kit.nearTrees : { balanced: 14, high: 30, ultra: 70, max: 120 }[L.id] ?? 30), A = real_ ? kit.tree(near) : new THREE.InstancedMesh(fine, leafy, near), B = new THREE.InstancedMesh(light, leafy, spots.length); A.frustumCulled = B.frustumCulled = false;
    spots.forEach((_, i) => B.setColorAt(i, tone.setHSL(0.1, 0.2, 0.9))); if (!real_) for (let i = 0; i < near; i++) A.setColorAt(i, tone.setHSL(0.1, 0.2, 0.9));
    add(A, { cast: true }); add(B, { cast: true }); groves.push({ A, B, near, spots, x: 1e9, z: 1e9 });
  }
  function sortGroves(force) {
    const e = app.camera.position;
    for (const g of groves) {
      if (!force && Math.hypot(e.x - g.x, e.z - g.z) < 5) continue;
      g.x = e.x; g.z = e.z; const reach = (kit.level.near + 14) * (app.graphics?.detail ?? 1), far = { balanced: 330, high: 520, ultra: 800, max: 1200 }[L.id] ?? 520;
      let a = 0, b = 0; for (const s of g.spots) { const d = Math.hypot(s[0] - e.x, s[2] - e.z); if (d > far) continue; m4.compose(p4.set(s[0], s[1], s[2]), q4.setFromAxisAngle(UP, s[4]), s4.setScalar(s[3])); if (d < reach && a < g.near) g.A.setMatrixAt(a++, m4); else g.B.setMatrixAt(b++, m4); }
      g.A.count = a; g.B.count = b; g.A.visible = a > 0; g.B.visible = b > 0; for (const o of g.A.userData.rest ?? []) { o.count = a; o.visible = a > 0; } g.A.instanceMatrix.needsUpdate = g.B.instanceMatrix.needsUpdate = true;
    }
  }
  function furnish(r) {
    lamps = []; groves = []; const street = [], wood = [], pines = [], free = (x, z, room) => { for (const l of lotsBy(x, z)) { const ox = x - l.x, oz = z - l.z; if (Math.abs(ox * l.c - oz * l.s) < l.hx + room && Math.abs(ox * l.s + oz * l.c) < l.hz + room) return false; } return true; };
    if (road) for (let s = 9, k = 0; s < road.long - 4; s += 8.5, k++) for (const side of [-1, 1]) {
      const q = road.at(s, side * (HALF + 0.9)), t = Math.atan2(q.dz * side, -q.dx * side);
      if ((k + (side > 0 ? 1 : 0)) % 3 === 0) { lamps.push([q.x, q.y + KERB, q.z, t]); solid({ owner: 'town', x: q.x, z: q.z, r: 0.17, top: q.y + 7 }); }
      else if (own.plan.density > 0.03 && r() < 0.7 && q.y - kit.terrainAt(q.x, q.z) < 1.6) { street.push([q.x, q.y + 0.1, q.z, 0.62 + r() * 0.25, r() * TAU]); solid({ owner: 'town', x: q.x, z: q.z, r: 0.2, top: q.y + 6 }); }
    }
    const wild = (x, z, k, kind) => { const h = kit.terrainAt(x, z); if (h < kit.sea + 0.5) return; (kind ? pines : wood).push([x, h - 0.15, z, k, r() * TAU]); solid({ owner: 'town', x, z, r: 0.26 * k, top: h + 7 }); };
    for (let i = 0, n = { balanced: 420, high: 900, ultra: 1700, max: 2600 }[L.id] ?? 900; i < n * 2; i++) {
      const x = (r() - 0.5) * 980, z = (r() - 0.5) * 980, clump = fbm(x / 70 + 40, z / 70, 3); if (r() > smooth(0.44, 0.62, clump) || Math.hypot(x, z) < 34) continue;
      const q = road?.near(x, z); if (q && q.d < (own.plan.density > 0.03 ? 24 : 17)) continue; if (!free(x, z, 2.4)) continue;
      const slope = Math.abs(kit.terrainAt(x + 2, z) - kit.terrainAt(x, z)); if (slope > 1.5) continue; wild(x, z, 0.65 + r() * 0.7, clump > 0.54 ? 1 : 0);
    }
    for (const [x, z, k, kind] of own.plan.plants) if (!road || (road.near(x, z)?.d ?? 99) > HALF + 1) wild(x, z, k, kind);
    grove(treeFine, treeFar, [...street, ...wood]); grove(pineFine, pineFar, pines); sortGroves(true);
    if (C) C.lamps(lamps, land); else many(lampShape, metal, lamps, (m, [x, y, z, t], i) => m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(1, 1, 1))), { cast: true });
    if (!C) many(bulbShape, bulbs, lamps, (m, [x, y, z, t], i) => m.setMatrixAt(i, m4.compose(p4.set(x + Math.sin(t) * 2, y + 7.5, z + Math.cos(t) * 2), q4.setFromAxisAngle(UP, t), s4.set(1, 1, 1))));
    pools_(); lampAt.length = 0; lampAt.push(...lamps.map(([x, y, z, t]) => [x + Math.sin(t) * arm, y + (C ? C.high : 7.2), z + Math.cos(t) * arm]));
  }
  // light on the ground under every lamp, and four real lights that follow whoever is looking
  const soft = (() => { const [cc, c] = paper(128), g = c.createRadialGradient(64, 64, 2, 64, 64, 64); g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#7a7a7a'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); return picture(cc); })();
  const poolMat = new THREE.MeshBasicMaterial({ map: soft, color: 0xffb866, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), lampAt = [], arm = C ? C.arm : 2;
  let pools = null;
  function pools_() { pools = many(new THREE.PlaneGeometry(15, 15).rotateX(-PI / 2), poolMat, C ? [] : lamps, (m, [x, y, z, t], i) => m.setMatrixAt(i, m4.makeTranslation(x + Math.sin(t) * 2.4, y - KERB + 0.04, z + Math.cos(t) * 2.4)), { receive: false, veil: true }); }
  const real = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffc987, 0, 24, 1.7); group.add(l); return l; });
  function lightUp() {
    const k = shared.uNight.value; if (C) { for (const l of real) { l.visible = k > 0.3; l.intensity = 40 * k; } if (tubes) tubes.visible = !!mood.neon || k > 0.8; return; }
    for (const s of Object.keys(STYLE)) M[s].emissiveIntensity = k * 1.3; M.shop.emissiveIntensity = 0.12 + k; bulbs.emissiveIntensity = k > 0.3 ? 7 * k : 0; poolMat.color.set(mood.neon ? 0xc9a0ff : 0xffb866).multiplyScalar(k > 0.3 ? 0.2 * k : 0); if (pools) pools.visible = k > 0.3; for (const l of real) { l.visible = k > 0.3; l.intensity = 40 * k; }
    M.sign.emissiveIntensity = 0.05 + k * (mood.neon ? 1.5 : 0.75); if (tubes) tubes.visible = !!mood.neon || k > 0.8;
    if (land?.userData.wet) app.wetThings = shared.uWet.value > 0.4 ? land.userData.wet : [];
  }

  /* ---- zip lines: a wire between two posts, or from roof to roof */
  function wires(r) {
    zips = own.plan.zips.map(([ax, ay, az, bx, by, bz]) => ({ a: new THREE.Vector3(ax, ay, az), b: new THREE.Vector3(bx, by, bz) }));
    if (own.plan.parkour) {                                       // roofs near each other are joined by themselves
      const tall = lots.filter((l) => l.floors > 5).sort((a, b) => b.top - a.top);
      for (const l of tall) { if (zips.length >= 14) break; const to = tall.find((o) => o !== l && o.top < l.top - 3 && o.top > l.top - 30 && Math.hypot(o.x - l.x, o.z - l.z) > 24 && Math.hypot(o.x - l.x, o.z - l.z) < 95 && !zips.some((w) => w.from === l || w.to === o)); if (to) zips.push({ a: new THREE.Vector3(l.x, l.top + 2.6, l.z), b: new THREE.Vector3(to.x, to.top + 2.3, to.z), from: l, to }); }
    }
    const parts = []; for (const { a, b } of zips) {
      const d = b.clone().sub(a), g = new THREE.CylinderGeometry(0.035, 0.035, d.length(), 6, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); parts.push(tinted(g, '#20242a'));
      for (const p of [a, b]) { const h = 3; parts.push(cyl(0.09, 0.12, h, 10, p.x, p.y - h / 2 + 0.2, p.z, '#f0b429'), tinted(new THREE.TorusGeometry(0.22, 0.05, 8, 20).translate(p.x, p.y, p.z), '#f0b429')); }
    }
    if (parts.length) add(new THREE.Mesh(fuse(parts), metal), { cast: true });
  }

  /* ---- ramps to run, drive and fly from: 7 m long, 2.4 m high */
  const RAMP = { long: 7, wide: 4.4, high: 2.4 };
  let ramps = [];
  function slopes() {
    ramps = own.plan.ramps.map(([x, z, yaw]) => ({ x, z, s: Math.sin(yaw), c: Math.cos(yaw), y: groundAt(x, z, 1e5) })); if (!ramps.length) return;
    const g = new THREE.BufferGeometry(), w = RAMP.wide / 2, l = RAMP.long / 2, h = RAMP.high, v = [[-w, 0, -l], [w, 0, -l], [w, 0, l], [-w, 0, l], [w, h, l], [-w, h, l]], f = [[0, 5, 1], [1, 5, 4], [0, 3, 5], [1, 4, 2], [3, 2, 5], [2, 4, 5]], a = [];
    for (const t of f) for (const i of t) a.push(...v[i]); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(f.flatMap((_, i) => { const c = tone.set(i < 2 ? '#f0b429' : '#33383d'); return [...c.toArray(), ...c.toArray(), ...c.toArray()]; }), 3));
    many(g, plain, own.plan.ramps, (m, [x, z, yaw], i) => m.setMatrixAt(i, m4.compose(p4.set(x, ramps[i].y - 0.04, z), q4.setFromAxisAngle(UP, yaw), s4.set(1, 1, 1))), { cast: true });
  }
  function rampAt(x, z, y) { let best = -1e9; for (const r of ramps) { const dx = x - r.x, dz = z - r.z, f = dx * r.s + dz * r.c, a = dx * r.c - dz * r.s; if (Math.abs(f) > RAMP.long / 2 || Math.abs(a) > RAMP.wide / 2) continue; const h = r.y + (f / RAMP.long + 0.5) * RAMP.high; if (h < y + 0.6 && h > best) best = h; } return best; }

  /* ---- all of it, once more */
  function rebuild() {
    clearLand(); land = new THREE.Group(); land.name = 'town'; group.add(land);
    road = own.road; lots = []; lotMap = new Map(); tubes = null; pools = null; const r = rng(own.plan.seed);
    if (road) { strip(); place(r); raise(r); }
    ramps = []; furnish(r); wires(r); slopes(); lightUp(); traffic?.lay(); walkers?.lay();
  }
  updates.push(() => { if (beat++ % 14 === 0) sortGroves(false); if (beat % 15 === 7 && shared.uNight.value > 0.3 && lampAt.length) { const e = focus, best = lampAt.map((p) => [(p[0] - e.x) ** 2 + (p[2] - e.z) ** 2, p]).sort((a, b) => a[0] - b[0]); real.forEach((l, k) => { if (best[k]) l.position.set(...best[k][1]); }); } });
  let beat = 0, traffic = null, walkers = null;

  function roofAt(x, z, y) {
    let best = -1e9;
    for (const l of lotMap.get(lotKey(x, z)) ?? []) { if (l.top > y + 0.6 || l.top < best) continue; const ox = x - l.x, oz = z - l.z; if (Math.abs(ox * l.c - oz * l.s) < (l.tx ?? l.hx) + 0.3 && Math.abs(ox * l.s + oz * l.c) < (l.tz ?? l.hz) + 0.3) best = l.top; }
    return best;
  }
  function groundAt(x, z, y = Infinity) {
    const land_ = kit.terrainAt(x, z); let g = land_;
    const q = road?.near(x, z); if (q && q.d < WALK) { const deck = q.y + (q.d > HALF ? KERB : 0); if (y > deck - 1.6 || deck < land_ + 1) g = Math.max(g, deck); }
    if (y < 1e6) { const top = roofAt(x, z, y); if (top > g) g = top; }
    if (ramps.length) { const top = rampAt(x, z, y); if (top > g) g = top; }
    return g;
  }
  const topAt = (x, z) => { let g = groundAt(x, z); for (const l of lotMap.get(lotKey(x, z)) ?? []) { const ox = x - l.x, oz = z - l.z; if (l.top > g && Math.abs(ox * l.c - oz * l.s) < l.hx && Math.abs(ox * l.s + oz * l.c) < l.hz) g = l.top; } return g; };      // the outside of the houses, for ropes and for the mouse

  const cars = [], people = [], api = {
    rebuild, groundAt, topAt, cars, people, light: () => 2, get mirrorAt() { const q = road?.at(road.long / 2); return q ? [q.x, q.y + 2, q.z] : [0, 2, 0]; }, get homes() { return homes; }, get zips() { return zips; }, get lots() { return lots; }, roofAt,
    relight() { lightUp(); }, bonus: 0, crowd: null,
    playerCar: () => traffic?.mine() ?? null, carNear: (x, z, reach) => traffic?.near(x, z, reach) ?? null, borrow: (c) => traffic?.borrow(c) ?? null, bump: (at, rad) => traffic?.bump(at, rad) ?? walkers?.bump(at, rad) ?? null,
    partner: (at, yaw) => walkers?.partner(at, yaw) ?? null, stand: (p) => walkers.stand(p),
    populate(on) { traffic?.show(on); walkers?.show(on); },
    release() { clearLand(); app.wetThings = []; for (const g of keepShapes) g.dispose(); for (const m of [...Object.values(M), plain, metal, neon, bulbs, poolMat]) { for (const k of ['map', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) m[k]?.dispose(); m.dispose(); } goods?.wall.dispose(); goods?.show.dispose(); },
  };
  rebuild(); await pause();
  const life = await import('./road-life.js');
  try { traffic = await life.buildTraffic(kit, own, cars); traffic.lay(); } catch (error) { console.warn('spline-city: no traffic', error); }
  try { walkers = await life.buildWalkers(kit, own, people, groundAt); walkers?.lay(); } catch (error) { console.warn('spline-city: no people', error); }
  if (app.population && !app.population.on) api.populate(false);
  return api;
}
