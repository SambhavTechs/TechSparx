// Architecture-Ultra: hard-surface buildings. Walls, roofs, doors, windows and house-like models are
// re-shaded (sharp split normals, gritty PBR), dressed with plinths, pilasters, recessed windows with
// sills and see-through glass panes, and layered roof tiles. The dressing is parented onto the
// building mesh itself (userData.isArchDressing, skipped when sizing), so it moves, scales and exports with it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI, LOG = '[TechSparx Architecture-Ultra]';
const BUILDING = /house|building|tower|cabin|castle|shop|structure|cottage|church|barracks|tavern|market|home|hut|barn|garage|mill|store/i;
const STONEY = /tower|castle|church|barracks/i;
const T = window.TechSparxShaders;
const ENV = window.TechSparxEngine?.ENV_INTENSITY ?? 1.25;

/* ================= materials, shared by the world and the library thumbnails ================= */

const cache = {};                                       // world materials, shared by every building
const PBR = (hex, type) => T.applyHardArchitecturePBR(new THREE.MeshPhysicalMaterial({ color: hex }), type);
const metal = (hex, rough) => new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.9, roughness: rough });
const plain = (hex) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.85 });
const MAKE = {
  stone: () => PBR(0xb4aea2, 'stone'), concrete: () => PBR(0x9d9d98, 'concrete'), curb: () => PBR(0x8a877f, 'stone'), slab: () => PBR(0xa5a39d, 'concrete'),
  marble: () => new THREE.MeshPhysicalMaterial({ color: 0xa79f92, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.06 }), plaster: () => plain(0xe9e1d2), clear: () => Object.assign(T.createClearGlass(), { opacity: 0.24, roughness: 0.03 }),
  bulb: () => new THREE.MeshPhysicalMaterial({ color: 0xffd9a0, emissive: 0xffb866, emissiveIntensity: 5 }),
  timber: () => PBR(0x6b4a2f, 'timber'), steel: () => metal(0x30343a, 0.35), iron: () => metal(0x23262a, 0.6), tact: () => plain(0xa8943a), seam: () => plain(0x55534f),
};
const getMat = (store, key) => (store[key] ??= key.startsWith('body-')
  ? T.applyHardArchitecturePBR(new THREE.MeshPhysicalMaterial({ vertexColors: true }), key.slice(5)) : MAKE[key]());
const glassFor = (store, w, h) => (store[`glass${w.toFixed(2)}x${h.toFixed(2)}`] ??= Object.assign(T.createParallaxInteriorGlass({ width: w, height: h, depth: 3 }), { side: THREE.DoubleSide }));

/* ================= library city buildings A to H, built in code ================= */
// Real brick, concrete and stone, recessed steel window bays with glass that shows a lit room, stone sills,
// rooftop plant, fire escapes and water tanks. "With base" ones stand on a kerbed concrete sidewalk.

const CITY = {
  A: { name: 'Corner Brick Shopfront', type: 'brick', floors: 3, w: 7, d: 6, shop: 1, hvac: 2 },
  B: { name: 'Modern Concrete Office Block', type: 'concrete', floors: 5, w: 9, d: 7, shop: 1, hvac: 3, ribbon: 1 },
  C: { name: 'Brick Apartment Tower', type: 'brick', floors: 7, w: 6, d: 6, hvac: 1, tank: 1, escape: 1 },
  D: { name: 'Stone Bank Hall', type: 'stone', floors: 3, w: 9, d: 7, shop: 1, hvac: 2 },
  E: { name: 'Brick Loft Warehouse', type: 'brick', floors: 4, w: 10, d: 6, hvac: 2, tank: 1, escape: 1, dark: 1 },
  F: { name: 'Brutalist Concrete Tower', type: 'concrete', floors: 8, w: 6, d: 6, hvac: 2, narrow: 1 },
  G: { name: 'Corner Brick Café Block', type: 'brick', floors: 2, w: 6, d: 6, shop: 1, hvac: 1 },
  H: { name: 'Mixed-Use Midrise', type: 'concrete', floors: 6, w: 8, d: 6, shop: 1, hvac: 2, tank: 1, escape: 1 },
};
const WALL = { brick: 0x8b4b3c, concrete: 0x9d9d98, stone: 0xb4a78c };
const T3 = 0.3;                                          // facade thickness: windows sit 0.25 deep in it

// v 2: the street level is hollow, with a 1.9 m doorway, see-through shop glass, a marble floor and lamps.
function buildCity({ letter, base, v }) {
  const hollow = v === 2, solids = [];
  const S = CITY[letter], { floors, w: W, d: D, type } = S;
  const wallC = S.dark ? 0x6a3a30 : WALL[type], trim = type === 'concrete' ? 'concrete' : 'stone';
  let seed = letter.charCodeAt(0) * 7919;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const parts = [], panes = [];
  let M = new THREE.Matrix4();
  const add = (g, k, c) => {
    g.computeBoundingBox();
    const sz = g.boundingBox.getSize(new THREE.Vector3()), u = g.attributes.uv, f = Math.max(sz.x, sz.y, sz.z) * 1.6;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * f, u.getY(i) * f);
    g.applyMatrix4(M);
    if (k === 'body') {                                                          // each facade piece a slightly different shade
      const col = new THREE.Color(c).multiplyScalar(0.92 + R() * 0.16), n = g.attributes.position.count, rgb = [col.r, col.g, col.b];
      g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => rgb[i % 3]), 3));
    }
    parts.push([k, g]);
  };
  const B = (w, h, d, x, y, z, k, c, rz = 0) => add(new THREE.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z), k, c);
  const Y = (rt, rb, h, x, y, z, k, seg = 14) => add(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), k);
  const block = (u0, u1, y1) => { const b = new THREE.Box3(new THREE.Vector3(u0, 0, -T3), new THREE.Vector3(u1, y1, 0)).applyMatrix4(M); solids.push([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]); };
  const pane = (w, h, x, y, street = false) => panes.push({ w, h, street, m: M.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, -0.25)) });
  const gh = S.shop ? 3.8 : 3.4, FH = 3.2, H = gh + (floors - 1) * FH;
  const level = (fl) => ({ y0: fl ? gh + (fl - 1) * FH : 0, h: fl ? FH : gh });

  for (let f = 0; f < 4; f++) {                                                   // the four facades, each built facing +z then turned
    const Wf = f % 2 ? D : W, half = f % 2 ? W / 2 : D / 2;
    M = new THREE.Matrix4().makeRotationY(f * PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, half));
    const n0 = Math.max(1, Math.round(Wf / (S.ribbon ? 3.4 : S.narrow ? 1.6 : 2.2))), nFront = Math.max(1, Math.floor(Wf / 2.6));
    let n = n0, bay = Wf / n;
    const wide = (shop) => (shop || S.ribbon ? bay - 0.5 : S.narrow ? 0.9 : Math.min(1.6, bay - 0.9));
    for (let fl = 0; fl < floors; fl++) {
      const street = hollow && fl === 0;
      n = street && f === 0 ? nFront : n0; bay = Wf / n;                                                  // room for a wide doorway at the front
      const { y0, h } = level(fl), shop = fl === 0 && S.shop, sp = shop ? 0.5 : 0.9, wh = h - sp - (shop ? 0.5 : 0.7), hd = h - sp - wh, ww0 = wide(shop);
      let edge = -Wf / 2;
      for (let i = 0; i <= n; i++) {
        const door = f === 0 && fl === 0 && i === 0, ww = street && door ? 1.9 : ww0;
        const xc = -Wf / 2 + bay * (i + 0.5), right = i < n ? xc - ww / 2 : Wf / 2;
        if (right - edge > 0.01) {
          B(right - edge, h, T3, (edge + right) / 2, y0 + h / 2, -T3 / 2, 'body', wallC);               // pier
          if (street) block(edge, right, h);
          if (type === 'concrete' && i > 0 && i < n) B(0.03, h, 0.03, (edge + right) / 2, y0 + h / 2, 0, 'seam');   // formwork seam
        }
        if (i === n) break;
        const top = y0 + sp + wh;
        if (street && door) {                                                                            // an open doorway, 2.5 m tall
          B(ww, h - 2.5, T3, xc, 2.5 + (h - 2.5) / 2, -T3 / 2, 'body', wallC);
          for (const s of [-1, 1]) B(0.05, 2.5, T3 + 0.04, xc + s * (ww / 2 - 0.025), 1.25, -T3 / 2, 'steel');
          B(ww, 0.05, T3 + 0.04, xc, 2.475, -T3 / 2, 'steel');
          edge = xc + ww / 2;
          continue;
        }
        if (street) block(xc - ww / 2, xc + ww / 2, h);
        if (!door) B(ww, sp, T3, xc, y0 + sp / 2, -T3 / 2, 'body', wallC);                              // below the window
        B(ww, hd, T3, xc, top + hd / 2, -T3 / 2, 'body', wallC);                                        // above it
        const steel = (w, h2, x, y) => B(w, h2, 0.1, x, y, -0.2, 'steel');                              // frame bars, inside the reveal
        if (door) {
          B(ww - 0.1, 2.4, 0.06, xc, 1.2, -0.2, 'steel');
          if (top - 2.4 > 0.15) pane(ww, top - 2.4, xc, 2.4 + (top - 2.4) / 2);
        } else {
          pane(ww, wh, xc, y0 + sp + wh / 2, street);
          const my = y0 + sp + wh / 2;
          steel(0.06, wh, xc - ww / 2 + 0.03, my); steel(0.06, wh, xc + ww / 2 - 0.03, my);
          steel(ww, 0.06, xc, my + wh / 2 - 0.03); steel(ww, 0.06, xc, my - wh / 2 + 0.03);
          if (ww > 1.2) steel(0.04, wh, xc, my);
          if (wh > 1.3) steel(ww, 0.04, xc, my + wh * 0.15);
          B(ww + 0.24, 0.08, 0.5, xc, y0 + sp - 0.04, 0, 'stone');                                       // protruding sill
        }
        if (type !== 'concrete') B(ww + 0.2, 0.14, 0.34, xc, top + 0.07, 0, 'stone');                   // lintel
        edge = xc + ww / 2;
      }
      if (fl < floors - 1) { if (type === 'concrete') B(Wf, 0.03, 0.03, 0, y0 + h, 0, 'seam'); else B(Wf + 0.12, 0.16, 0.4, 0, y0 + h, 0, 'stone'); }   // seam or belt course
      if (S.escape && f === 1 && fl > 0) {                                                               // fire escape: platform, rails, ladder down
        const px = -Wf / 2 + 1.7, wp = 2.2, drop = fl === 1 ? y0 : FH;
        B(wp, 0.06, 1, px, y0, 0.5, 'iron'); B(wp, 0.05, 0.04, px, y0 + 1, 1, 'iron');
        for (const s of [-1, 1]) { B(0.04, 1, 0.04, px + s * wp / 2, y0 + 0.5, 1, 'iron'); B(0.04, 0.05, 1, px + s * wp / 2, y0 + 1, 0.5, 'iron'); B(0.03, drop, 0.03, px + s * 0.22 + wp / 2 - 0.4, y0 - drop / 2, 0.9, 'iron'); }
        for (let r = 0.3; r < drop; r += 0.35) B(0.44, 0.03, 0.03, px + wp / 2 - 0.4, y0 - r, 0.9, 'iron');
      }
    }
    n = hollow && f === 0 ? nFront : n0; bay = Wf / n;
    const w0 = hollow && f === 0 ? 1.9 : wide(S.shop), gap = f === 0 ? [-Wf / 2 + bay / 2 - w0 / 2, -Wf / 2 + bay / 2 + w0 / 2] : [0, 0];   // plinth, open at the front door
    for (const [a, b] of [[-Wf / 2, gap[0]], [gap[1], Wf / 2]]) if (b - a > 0.05) B(b - a, 0.5, T3 + 0.1, (a + b) / 2, 0.25, -(T3 - 0.1) / 2, 'stone');
  }

  M = new THREE.Matrix4();
  if (!hollow) B(W - 2 * T3 + 0.06, H, D - 2 * T3 + 0.06, 0, H / 2, 0, 'body', 0x2b2623);               // solid core behind the facades
  else {
    B(W - 2 * T3 + 0.06, H - gh, D - 2 * T3 + 0.06, 0, gh + (H - gh) / 2, 0, 'body', 0x2b2623);          // the core starts above the street level
    B(W - 0.1, 0.04, D - 0.1, 0, 0.02, 0, 'marble');
    B(W - 2 * T3, 0.05, D - 2 * T3, 0, gh - 0.03, 0, 'plaster');
    const cz = -D / 2 + 1.6;                                                                             // a counter, shelves and lamps
    B(2.6, 0.95, 0.6, W / 2 - 2.3, 0.5, cz, 'timber'); B(2.7, 0.05, 0.7, W / 2 - 2.3, 1, cz, 'marble');
    solids.push([W / 2 - 3.65, 0, cz - 0.35, W / 2 - 0.95, 1.05, cz + 0.35]);
    for (let r = 0; r < 4; r++) B(2.4, 0.04, 0.32, W / 2 - 2.3, 0.5 + r * 0.5, -D / 2 + T3 + 0.18, 'timber');
    for (const x of [-W / 5, W / 5]) { Y(0.05, 0.22, 0.18, x, gh - 1, 0.4, 'iron', 24); Y(0.008, 0.008, 0.9, x, gh - 0.48, 0.4, 'iron', 6); add(new THREE.SphereGeometry(0.075, 16, 12).translate(x, gh - 1.07, 0.4), 'bulb'); }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0.5, H, 0.5, sx * W / 2, H / 2, sz * D / 2, trim);   // corner pilasters
  B(W + 0.5, 0.25, D + 0.5, 0, H - 0.12, 0, trim);                                                      // cornice
  for (const s of [-1, 1]) { B(W + 0.1, 0.9, T3, 0, H + 0.45, s * (D / 2 - 0.1), trim); B(T3, 0.9, D - 0.5, s * (W / 2 - 0.1), H + 0.45, 0, trim); }   // parapet
  for (let i = 0; i < (S.hvac ?? 0); i++) {                                                             // rooftop air-conditioning
    const x = W / 2 - 1.6 - i * 1.9, z = D / 2 - 1.6 - (i % 2) * 1.2;
    B(1.3, 0.7, 1, x, H + 0.35, z, 'steel'); Y(0.34, 0.34, 0.07, x, H + 0.74, z, 'iron');
  }
  if (floors >= 4) B(1.8, 2.4, 1.8, -W / 2 + 1.6, H + 1.2, D / 2 - 1.6, 'concrete');                    // stair bulkhead
  if (S.tank) {                                                                                         // water tower
    const tx = -W / 2 + 1.8, tz = -D / 2 + 1.8;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0.1, 2.2, 0.1, tx + sx * 0.8, H + 1.1, tz + sz * 0.8, 'steel');
    Y(1, 1, 1.7, tx, H + 3.05, tz, 'timber', 18); Y(0, 1.1, 0.7, tx, H + 4.25, tz, 'timber', 18);
    for (const y of [2.6, 3.05, 3.5]) Y(1.03, 1.03, 0.05, tx, H + y, tz, 'iron', 18);
  }
  if (base) {                                                                                           // kerbed concrete sidewalk
    const SW = W + 4.4, SD = D + 4.4;
    B(SW, 0.18, SD, 0, -0.09, 0, 'slab');
    B(W + 0.4, 0.02, D + 0.4, 0, -0.17, 0, 'body', wallC);                                              // a footing hidden inside the slab, so the library puts the sidewalk on the floor
    for (const s of [-1, 1]) { B(SW + 0.4, 0.26, 0.2, 0, -0.05, s * (SD / 2 + 0.1), 'curb'); B(0.2, 0.26, SD, s * (SW / 2 + 0.1), -0.05, 0, 'curb'); }
    for (let x = -SW / 2 + 1.5; x < SW / 2; x += 1.5) B(0.02, 0.012, SD, x, 0.002, 0, 'seam');           // expansion joints
    for (let z = -SD / 2 + 1.5; z < SD / 2; z += 1.5) B(SW, 0.012, 0.02, 0, 0.002, z, 'seam');
    const tz = D / 2 + 1.5;                                                                              // tactile paving strip with raised domes
    B(W, 0.012, 0.5, 0, 0.006, tz, 'tact');
    for (let r = 0; r < 3; r++) for (let x = -W / 2 + 0.1; x < W / 2; x += 0.12) Y(0.025, 0.025, 0.02, x, 0.02, tz - 0.15 + r * 0.15, 'tact', 6);
    const mx = W / 2 + 1.2, mz = -D / 2 + 1;                                                             // manhole cover
    Y(0.52, 0.52, 0.02, mx, 0.01, mz, 'curb', 20); Y(0.46, 0.46, 0.03, mx, 0.03, mz, 'iron', 20);
    B(0.8, 0.01, 0.05, mx, 0.047, mz, 'seam'); B(0.05, 0.01, 0.8, mx, 0.047, mz, 'seam');
  }
  const byKey = {}, lift = new THREE.Matrix4().makeTranslation(0, base ? 0.18 : 0, 0);                    // the slab sits on the floor, so lift everything by its thickness
  for (const [k, g] of parts) (byKey[k] ??= []).push(g);
  const merged = {};
  for (const [k, list] of Object.entries(byKey)) { merged[k] = mergeGeometries(list).applyMatrix4(lift); list.forEach((g) => g.dispose()); }
  panes.forEach((p) => p.m.premultiply(lift));
  const y = base ? 0.18 : 0, up = (b) => [b[0], b[1] + y, b[2], b[3], b[4] + y, b[5]];
  const walk = { solids: solids.map(up), floors: [[-W / 2, -D / 2, W / 2, D / 2, 0.04 + y]], light: [W / 5, gh - 1.05 + y, 0.4] };
  if (base) walk.floors.push([-(W + 4.8) / 2, -(D + 4.8) / 2, (W + 4.8) / 2, (D + 4.8) / 2, y]);
  return { merged, panes, walk };
}

const planes = new Map();
const walks = new Map(), walkKey = (s) => `${s.letter}|${!!s.base}|${s.v ?? 1}`;                            // where you can stand and what stops you, in the body's own space
const walkOf = (o) => (o.userData.archBuilding ? walks.get(walkKey(o.userData.archBuilding)) : null);
// body: the baked facade (brick, concrete or stone); dress: everything else, as its own meshes with their own materials.
function assemble(spec, { fresh = false, bodyOnly = false } = {}) {
  const { merged, panes, walk } = buildCity(spec), store = fresh ? {} : cache, dress = new THREE.Group();
  const body = merged.body;
  delete merged.body;
  body.computeBoundingBox();
  const center = body.boundingBox.getCenter(new THREE.Vector3());
  walks.set(walkKey(spec), spec.v === 2 ? {
    solids: walk.solids.map((b) => [b[0] - center.x, b[1] - center.y, b[2] - center.z, b[3] - center.x, b[4] - center.y, b[5] - center.z]),
    floors: walk.floors.map((f) => [f[0] - center.x, f[1] - center.z, f[2] - center.x, f[3] - center.z, f[4] - center.y]),
    light: [walk.light[0] - center.x, walk.light[1] - center.y, walk.light[2] - center.z],
  } : null);
  for (const [k, g] of Object.entries(merged)) {
    if (bodyOnly) { g.dispose(); continue; }
    const m = new THREE.Mesh(g, getMat(store, k));
    m.castShadow = m.receiveShadow = true;
    dress.add(m);
  }
  if (!bodyOnly) for (const p of panes) {
    const key = `${p.w.toFixed(2)}x${p.h.toFixed(2)}`;
    if (!planes.has(key)) planes.set(key, new THREE.PlaneGeometry(p.w, p.h));
    const m = new THREE.Mesh(planes.get(key), p.street ? getMat(store, 'clear') : glassFor(store, p.w, p.h));
    m.matrixAutoUpdate = false;
    m.matrix.copy(p.m);
    dress.add(m);
  }
  return { body, dress, center, store };
}

const CITY_URL = /kaykit_city_builder_bits\/.*?building_([A-H])(_withoutBase)?\.gltf$/i;
function citySpec(url) {
  const m = T && CITY_URL.exec(url);
  return m ? { letter: m[1].toUpperCase(), base: !m[2], v: 2, type: CITY[m[1].toUpperCase()].type } : null;
}

// The library asks these three things (script.js): a name, a thumbnail scene, and a body to spawn.
function libraryName(file, label) {
  const m = label === 'City & Cars' && /^building_([A-H])(_withoutBase)?\.gltf$/.exec(file);
  if (!m) return null;
  const s = CITY[m[1]];
  return { name: `${s.name} (${m[2] ? 'No Sidewalk' : 'With Sidewalk'})`, words: `building ${m[1]} ${m[2] ? 'without base' : 'with base'} ${s.type} sidewalk` };
}
function libraryScene(url) {
  const spec = citySpec(url);
  if (!spec) return null;
  const { body, dress, store } = assemble(spec, { fresh: true });          // own materials: the thumbnail has its own graphics context
  const g = new THREE.Group();
  g.add(new THREE.Mesh(body, getMat(store, `body-${spec.type}`)), dress);
  g.userData.dispose = () => { g.traverse((c) => c.geometry?.dispose()); Object.values(store).forEach((m) => m.dispose()); };
  return g;
}
function libraryBuilding(url) {
  const spec = citySpec(url);
  if (!spec) return null;
  const { body, center } = assemble(spec, { bodyOnly: true });
  const geometry = body.toNonIndexed().translate(-center.x, -center.y, -center.z);
  geometry.deleteAttribute('uv');
  body.dispose();
  return { geometry, spec };
}

// Library models that are not city buildings (castles, mills, towers) keep their shape but lose the pastel paint.
function weather(scene, url) {
  if (!/building_|watertower|windmill/i.test(url) || citySpec(url)) return;
  const tint = new THREE.Color(0.62, 0.58, 0.54);
  scene.traverse((o) => {
    for (const m of o.isMesh ? [].concat(o.material) : []) if (!m.userData.weathered) { m.userData.weathered = true; m.color?.multiply(tint); m.roughness = 0.92; m.metalness = 0; }
  });
}

export function initArchitectureUltra(app) {
  if (!T) { console.warn(`${LOG} shaders-aaa.js is missing`); return; }
  const { world, scene, sun, renderer } = app;

  /* ----- studio light: ACES tone mapping, and a softbox sky (PMREM) if look.js has not made one ----- */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (!scene.environment) { const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose(); }

  /* ----- sun shadows: 4096 x 4096, fixed bias (studio.js keeps trying to move it) ----- */
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
  Object.defineProperty(sun.shadow, 'bias', { get: () => -0.00015, set() {}, configurable: true });

  /* ----- materials ----- */
  const keep = (key, make) => (cache[key] ??= make());
  const stone = () => getMat(cache, 'stone');
  const steel = () => getMat(cache, 'steel');
  const tiles = (hex) => keep(`tile${hex}`, () => PBR(hex, 'slate'));

  /* ----- helpers ----- */
  // A shadow-casting box; its texture coordinates follow its size so the grain keeps one scale.
  function bx(w, h, d, x, y, z, material, rx = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    const k = Math.max(w, h, d) * 1.6, uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
    const m = new THREE.Mesh(g, material);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  // Rigid architecture is mostly flat walls, floors and ceilings square to the axes (even with rounded edges).
  // Curved or organic shapes (domes, round towers, lamps, trees, characters) are not, and keep smooth shading.
  function isRigid(g) {
    const p = g.attributes.position;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let square = 0, total = 0;
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      b.sub(a); c.sub(a); b.cross(c);                                            // twice the triangle's area, pointing along its face
      const area = b.length();
      total += area;
      if (area > 0 && Math.max(Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)) / area > 0.996) square += area;
    }
    return total > 0 && square / total > 0.55;
  }
  // Crisp faces (one normal per triangle) on rigid parts, and box-projected coordinates for the surface grain.
  function harden(g, force = false) {
    if (g.userData.hard !== undefined || !g.attributes.position) return;
    const src = g.index ? g.toNonIndexed() : g;
    if (src !== g) { g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal); g.setAttribute('color', src.attributes.color ?? g.attributes.color); g.setIndex(null); }
    g.userData.hard = force || isRigid(g);
    if (g.userData.hard) g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
      uv[i * 2] = u * 1.6; uv[i * 2 + 1] = v * 1.6;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  // A material's own envMap follows the studio sky; a program rebuild is only needed when it appears or disappears.
  const sync = (m) => { const e = scene.environment; if (m.envMap === e) return; const flip = !m.envMap !== !e; m.envMap = e; if (flip) m.needsUpdate = true; };
  const bounds = (g) => (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox));

  /* ----- dressing for each kind of part ----- */
  function dressWall(o, g, doors) {
    const b = bounds(o.geometry), w = b.max.x - b.min.x, h = b.max.y - b.min.y, t = b.max.z - b.min.z, m = stone();
    const cuts = doors.map((d) => [d.p - d.w / 2 - 0.05, d.p + d.w / 2 + 0.05]).sort((a, c) => a[0] - c[0]);
    let x = b.min.x;
    for (const [from, to] of [...cuts, [b.max.x, b.max.x]]) {                  // the plinth stops at every doorway
      if (from - x > 0.06) g.add(bx(from - x, 0.45, t + 0.14, (x + from) / 2, b.min.y + 0.225, 0, m), bx(from - x + 0.04, 0.06, t + 0.2, (x + from) / 2, b.min.y + 0.48, 0, m));
      x = Math.max(x, to);
    }
    if (w > 1.5) for (const s of [-1, 1]) g.add(bx(0.3, h - 0.45, t + 0.1, s * (w / 2 - 0.15), b.min.y + 0.45 + (h - 0.45) / 2, 0, m));   // corner pilasters
    g.add(bx(w + 0.06, 0.1, t + 0.12, 0, b.max.y - 0.05, 0, m));              // cornice
    if (h > 3.2) g.add(bx(w + 0.04, 0.08, t + 0.08, 0, b.min.y + 3, 0, m));   // floor ledge
  }

  function dressFixture(o, g) {
    const f = o.userData.fixture, m = stone();
    g.add(bx(f.w + 0.24, 0.12, f.t + 0.12, 0, f.h / 2 + 0.06, 0.03, m));      // lintel
    if (f.type === 'door') { g.add(bx(f.w + 0.3, 0.1, 0.5, 0, -f.h / 2 + 0.05, f.t / 2 + 0.25, m)); return; }
    g.add(bx(f.w + 0.2, 0.07, f.t + 0.22, 0, -f.h / 2 - 0.035, 0.08, m));    // protruding sill
    const z = -f.t / 2 + 0.06;                                                  // steel mullions in front of the glass
    g.add(bx(0.04, f.h - 0.2, 0.06, 0, 0, z, steel()), bx(f.w - 0.2, 0.04, 0.06, 0, 0, z, steel()));
  }

  // A library city building: rebuilt from its saved letter, so the dressing is there even after a project is reopened.
  function dressBuilding(o, g) {
    const { body, dress, center } = assemble(o.userData.archBuilding);
    body.dispose();
    g.add(...dress.children);
    g.position.copy(center).negate();                                           // the body was centred when it was spawned
  }

  function dressRoof(o, g) {
    const r = o.userData.roof, b = bounds(o.geometry), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const turned = size.z > size.x, L = Math.max(size.x, size.z), S = Math.min(size.x, size.z), H = size.y, half = S / 2;
    const rg = new THREE.Group();
    rg.position.copy(c);
    rg.rotation.y = turned ? PI / 2 : 0;
    g.add(rg);
    const roofTone = tiles(app.colorOf(o).getHex());
    if (r.style === 'flat') {                                                   // parapet walls and rooftop plant
      const m = stone();
      for (const s of [-1, 1]) rg.add(bx(L, 0.35, 0.15, 0, H / 2 + 0.175, s * (half - 0.075), m), bx(0.15, 0.35, S - 0.3, s * (L / 2 - 0.075), H / 2 + 0.175, 0, m));
      rg.add(bx(1, 0.6, 0.8, L * 0.2, H / 2 + 0.3, 0, steel()), bx(0.3, 0.4, 0.3, -L * 0.25, H / 2 + 0.2, half * 0.3, steel()));
      return;
    }
    const shed = r.style === 'shed', hip = r.style === 'hip';
    for (const side of shed ? [1] : [1, -1]) {
      const e = [side * half, -H / 2], tz = shed ? -half : 0;
      const dz = tz - e[0], len = Math.hypot(dz, H), angle = Math.atan2(H, Math.abs(dz)), n = Math.max(2, Math.ceil(len / 0.25));
      for (let i = 0; i < n; i++) {                                             // overlapping rows, each a little proud of the one below
        const f = (i + 0.5) / n;
        rg.add(bx(hip ? Math.max(0.2, L - 2 * half * f) : L, 0.045, len / n + 0.07, 0, e[1] + H * f + 0.02 + (i % 2) * 0.012, e[0] + dz * f, roofTone, side * angle));
      }
      rg.add(bx(L, 0.14, 0.05, 0, e[1], e[0] + side * 0.02, roofTone), bx(L, 0.07, 0.1, 0, e[1] - 0.09, e[0] + side * 0.07, steel()));   // fascia and gutter
    }
    if (!shed) rg.add(bx(hip ? Math.max(0.2, L - 2 * half) : L, 0.08, 0.22, 0, H / 2 + 0.03, 0, roofTone));   // ridge cap
  }

  /* ----- per-frame upgrade ----- */
  const dressed = new Map();
  const logged = new WeakSet();

  function kindOf(o) {
    const u = o.userData;
    if (u.hole || u.person || u.part || u.living || u.param?.kind === 'person') return null;
    if (u.archBuilding) return 'structure';
    if (u.fixture) return u.fixture.type;
    if (u.roof) return 'roof';
    if (u.kind === 'wall') return 'wall';
    if (u.kind === 'panel') return (u.opacity ?? 1) >= 0.99 ? 'slab' : null;
    return !u.cad && BUILDING.test(u.name ?? '') ? 'structure' : null;
  }

  function upgrade(o, kind, doors) {
    o.userData.isArchUpgraded = true;
    if (!logged.has(o)) { logged.add(o); console.log(`${LOG} Upgraded ${o.userData.name}`); }
    o.userData.jiggle = null;
    harden(o.geometry, kind !== 'structure' || !!o.userData.archBuilding);                                   // Build parts are always rigid; library models are tested first
    const mat = o.material;
    o.receiveShadow = true;
    if ((o.userData.opacity ?? 1) > 0.6) o.castShadow = true;
    sync(mat);       // three r170 only applies envMapIntensity to a material's own envMap
    if (!mat.userData.arch) {                                                   // changed in place: colour, map and emissive stay exactly as they were
      mat.userData.arch = kind;
      mat.envMapIntensity = ENV;
      const type = { wall: 'brick', roof: 'slate', slab: 'concrete', structure: o.userData.archBuilding?.type ?? (STONEY.test(o.userData.name) ? 'stone' : 'brick') }[kind] ?? 'timber';
      T.applyHardArchitecturePBR(mat, type);
    }
    if (kind === 'window') {                                                    // real see-through glass, set back into the reveal
      const pane = o.children.find((c) => !c.userData.isArchDressing);
      if (pane?.geometry) {
        if (!pane.userData.clear) { pane.userData.clear = true; pane.material = T.createClearGlass(); pane.castShadow = false; }
        pane.position.z = -Math.max(0, o.userData.fixture.t / 2 - 0.02);
      }
    }
    if (kind === 'slab' || (kind === 'structure' && !o.userData.archBuilding)) return;
    const f = o.userData.fixture;
    const sig = [o.geometry.uuid, f ? `${f.w}${f.h}${f.t}` : '', o.userData.roof?.style, JSON.stringify(o.userData.archBuilding ?? 0), kind === 'wall' ? JSON.stringify(doors) : ''].join('|');
    let d = dressed.get(o);
    if (d?.sig !== sig) {
      if (d) { o.remove(d.group); d.group.traverse((c) => c.geometry?.dispose()); }
      const group = new THREE.Group();
      ({ wall: () => dressWall(o, group, doors), roof: () => dressRoof(o, group), window: () => dressFixture(o, group), door: () => dressFixture(o, group), structure: () => dressBuilding(o, group) })[kind]();
      group.traverse((c) => { c.userData.isArchDressing = true; });
      o.add(group);
      dressed.set(o, d = { group, sig });
    }
    if (kind === 'roof') d.group.traverse((c) => { c.layers.mask = o.layers.mask; });   // Hide Roofs hides the tiles too
  }

  // Dress whatever is in `list` (default: everything). Runs every frame, and build.js / script.js call it directly the moment a part is made.
  function scan(list = world.children) {
    const doors = new Map();                                                    // wall id -> its doors, so the plinth leaves them clear
    for (const o of world.children) {
      const f = o.userData.fixture;
      if (f?.type !== 'door' || !o.userData.mount) continue;
      const id = o.userData.supportId, wall = app.byId(id);
      // a stretched door is wider than its frame: its width in the wall's own units is f.w x scale / wall scale
      doors.set(id, [...(doors.get(id) ?? []), { p: o.userData.mount.p[0], w: +(f.w * o.scale.x / (wall?.scale.x || 1)).toFixed(3) }]);
    }
    for (const o of list) {
      const kind = kindOf(o);
      if (kind && o.geometry && o.material?.isMeshPhysicalMaterial) upgrade(o, kind, doors.get(o.userData.id) ?? []);
    }
    for (const [o, d] of dressed) {
      if (o.parent === world) continue;
      d.group.traverse((c) => c.geometry?.dispose());
      dressed.delete(o);
    }
    for (const m of Object.values(cache)) { sync(m); m.envMapIntensity = ENV; }
  }
  app.frameHooks.push(() => scan());
  api.upgrade = (o) => o && scan([o]);
  api.refresh = () => scan();
}

const api = window.TechSparxArchitecture = { init: initArchitectureUltra, upgrade() {}, refresh() {}, libraryName, libraryScene, libraryBuilding, weather,
  solidsOf: (o) => walkOf(o)?.solids ?? null, floorsOf: (o) => walkOf(o)?.floors ?? null, lightOf: (o) => walkOf(o)?.light ?? null };
