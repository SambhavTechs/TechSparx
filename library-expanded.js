// About 150 built-in models, each one a different thing, made in code: no download, no key, no waiting.
// Six packs. A builder loops over colours and sizes only to describe a family; reg() keeps one card per family.
//   Hardware & Gears, Vehicles & Aerospace, Architecture & Interiors,
//   Robotics & Enclosures, Nature & Crystals, Everyday Props
// Every part has bevelled (rounded) edges, and every material is a physical one:
// woven-linen sheen on fabric, grain and satin clear-coat on wood, brushed metal, car paint.
// The library list asks for `packs` (names only). A model is only built when its thumbnail
// scrolls into view (the library already does that lazily) or when it is added, so opening
// the library stays at 60 fps. library.js (the downloadable packs) is untouched.
//
// Models are added through script.js as `proc:<id>` addresses; buildProcedural(id) answers them.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const PI = Math.PI;
const registry = new Map();          // id -> function that builds the model
const byPack = new Map();            // pack label -> ids

const PACK = {
  hardware: 'Hardware & Gears',
  vehicles: 'Vehicles & Aerospace',
  arch: 'Architecture & Interiors',
  robots: 'Robotics & Enclosures',
  nature: 'Nature & Crystals',
  props: 'Everyday Props',
};

/* Every card is one genuinely different thing. The builders below loop over colours, sizes and finishes
   to describe a family, but only the first of each family becomes a card: no "Gear Variant 17", no
   "Bolt M5" beside "Bolt M6". An old long id still opens its family, so saved links keep working. */
const STRIP = new Set(('red orange yellow green teal blue navy purple pink white graphite silver cream grey charcoal sage mustard terracotta burgundy denim olive ' +
  'oak walnut ebony cherry birch cedar steel brass bronze black chrome iron gold granite sandstone marble slate mossy brown clay sand berry ' +
  'ruby amber citrine emerald aqua sapphire amethyst quartz smoke lime opal spring deep autumn concrete ' +
  'pine small medium large young mature thin thick atlas micro standard nano mini tiny flat short wide warm cool mixed inch link cell point step groove tooth coil ' +
  'fabric leather').split(' '));
const NUMBER = /^m?\d[\d.]*(mm|m)?$/;
const LAST_TWO = /_(tree|enclosure|circuit_board|canvas_backpack)$/;
const RENAME = [[/_winners_trophy$/, 'winners_trophy'], [/_desk_globe$/, 'desk_globe'], [/_desk_table$/, 'desk'], [/_(dining|round|coffee|side|console)_table$/, '$1_table'],
  [/_bookcase$/, 'bookcase'], [/_seat_sofa$/, 'sofa'], [/_stool_chair$/, 'stool'], [/_barstool_chair$/, 'bar_stool'], [/_bench_chair$/, 'bench'], [/_office_chair$/, 'office_swivel_chair'],
  [/_shade_(floor|table|pendant|desk)_lamp$/, '$1_lamp'], [/_robot_arm$/, 'articulated_robot_arm'], [/_servo$/, 'servo_actuator'], [/_cottage$/, 'garden_cottage'],
  [/_rotor_drone$/, 'rotor_drone'], [/_rocket$/, 'rocket'], [/_tank_tread$/, 'tank_tread'], [/_oil_barrel$|_rain_barrel$/, 'barrel']];
// Old ids from before the clean-up still open the model that replaced them.
const LEGACY = { coupe_car: 'sports_coupe', sedan_car: 'family_sedan', hatchback_car: 'family_sedan', wagon_car: 'family_sedan', suv_car: 'suv', van_car: 'delivery_van', pickup_car: 'pickup_truck', gear: 'spur_gear', single_bed_with_frame: 'double_bed_with_frame', queen_bed_with_frame: 'double_bed_with_frame', king_bed_with_frame: 'double_bed_with_frame' };
const SKIPPED = /^(single|queen|king)_bed_with_frame$|^(hatchback|wagon)/;      // sizes of one bed are not new models
function family(id) {
  for (const [re, name] of RENAME) { const hit = id.match(re); if (hit) return name.replace('$1', hit[1] ?? ''); }
  const pot = id.match(/_pot_(.+)$/);
  if (pot) return `potted_${pot[1]}`;
  let t = id.replace(/_with_[a-z]+_frame/, '_with_frame').split('_');
  const last = id.match(LAST_TWO);
  if (last) return t.slice(-(last[1].split('_').length + (last[1] === 'tree' || last[1] === 'enclosure' ? 1 : 0))).join('_');
  t = t.filter((w, i) => !NUMBER.test(w) && !((STRIP.has(w) || (w === "rose" && t[i + 1] !== "flower")) && i < t.length - 1));
  return t.join('_') || id;
}
const alias = new Map();            // old long id -> the family that replaced it
function reg(pack, id, build) {
  const key = family(id);
  alias.set(id, key);
  if (SKIPPED.test(key)) return;
  if (registry.has(key)) return;
  registry.set(key, build);
  if (!byPack.has(pack)) byPack.set(pack, []);
  byPack.get(pack).push(key);
}

/* ------------------------------------------------------------- materials */

const rng = (seed) => { let s = (seed * 9301 + 49297) % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

const bumps = {};
// Tiny tiling height maps drawn on a canvas, only when first needed.
function bump(kind) {
  if (typeof document === 'undefined') return null;
  if (bumps[kind]) return bumps[kind];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const r = rng(kind.length * 17 + 5);
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 128, 128);
  if (kind === 'wood') {                                   // long wavy grain lines
    for (let i = 0; i < 70; i++) {
      const y = r() * 128, v = 90 + Math.floor(r() * 90), wob = 1 + r() * 3, ph = r() * 6.28;
      x.strokeStyle = `rgba(${v},${v},${v},0.55)`;
      x.lineWidth = 0.6 + r() * 1.8;
      x.beginPath();
      for (let px = 0; px <= 128; px += 8) x.lineTo(px, y + Math.sin(px / 20 + ph) * wob);
      x.stroke();
    }
  } else if (kind === 'fabric') {                          // an over-under linen weave
    for (let py = 0; py < 128; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const over = ((px + py) / 4) % 2 === 0;
        x.fillStyle = over ? '#9a9a9a' : '#6c6c6c';
        x.fillRect(px, py, over ? 4 : 3, over ? 3 : 4);
      }
    }
  } else if (kind === 'metal') {                           // brushed: fine lines one way
    for (let i = 0; i < 220; i++) {
      const v = 100 + Math.floor(r() * 60);
      x.fillStyle = `rgb(${v},${v},${v})`;
      x.fillRect(0, r() * 128, 128, 1);
    }
  } else {                                                 // a fine speckle
    for (let i = 0; i < 700; i++) {
      const v = 110 + Math.floor(r() * 36);
      x.fillStyle = `rgb(${v},${v},${v})`;
      x.fillRect(r() * 128, r() * 128, 1.5, 1.5);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  bumps[kind] = t;
  return t;
}

const SURFACE = {
  wood: () => ({ roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.32, bumpMap: bump('wood'), bumpScale: 0.6 }),
  fabric: () => ({ roughness: 0.95, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffffff), bumpMap: bump('fabric'), bumpScale: 0.9 }),
  leather: () => ({ roughness: 0.55, sheen: 0.35, sheenRoughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5, bumpMap: bump('speckle'), bumpScale: 0.8 }),
  metal: () => ({ metalness: 1, roughness: 0.32, bumpMap: bump('metal'), bumpScale: 0.35 }),
  chrome: () => ({ metalness: 1, roughness: 0.08 }),
  paint: () => ({ metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
  plastic: () => ({ roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.35 }),
  rubber: () => ({ roughness: 0.95, bumpMap: bump('speckle'), bumpScale: 0.5 }),
  glass: () => ({ roughness: 0.04, metalness: 0.1, clearcoat: 1 }),
  stone: () => ({ roughness: 0.88, bumpMap: bump('speckle'), bumpScale: 1.2 }),
  leaf: () => ({ roughness: 0.7, sheen: 0.4, sheenColor: new THREE.Color(0xc9f2a0) }),
  ceramic: () => ({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 }),
  crystal: () => ({ roughness: 0.06, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.6 }),
};
const mats = new Map();
function M(kind, color) {
  const key = `${kind}:${color}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshPhysicalMaterial({ color, ...SURFACE[kind]() }));
  return mats.get(key);
}

/* --------------------------------------------------------------- helpers */

function part(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;       // every sub-part casts and receives shadows
  return m;
}
// A box with rounded (bevelled) edges.
const rb = (w, h, d, r = 0.03, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)));
const cyl = (rt, rbt, h, seg = 24, hs = 1, open = false, from = 0, sweep = PI * 2) => new THREE.CylinderGeometry(rt, rbt, h, seg, hs, open, from, sweep);
const group = (...kids) => { const g = new THREE.Group(); kids.flat().forEach((k) => k && g.add(k)); return g; };

// A rod from a to b.
function rod(a, b, r, mat, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len || 1));
  m.castShadow = m.receiveShadow = true;
  return m;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Soft cushion puff and fabric folds: moves points of a dense rounded box outward, most in
// the middle of each face and least at the seams, with a gentle wave for creases.
function puff(geo, amount, seed = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  geo.computeBoundingBox();
  const s = geo.boundingBox.getSize(new THREE.Vector3());
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / (s.x || 1)) * 2, v = (p.getY(i) / (s.y || 1)) * 2, w = (p.getZ(i) / (s.z || 1)) * 2;
    const mid = (1 - Math.abs(u) ** 3) * (1 - Math.abs(w) ** 3) * (1 - Math.abs(v) ** 3);
    const fold = 0.75 + 0.25 * Math.sin(u * 9 + seed) * Math.sin(w * 7 + seed * 2);
    const k = amount * mid * fold;
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}
const cushion = (w, h, d, r, amount, seed) => puff(new RoundedBoxGeometry(w, h, d, 8, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)), amount, seed);

// Gear, ring and nut outlines.
function toothed(n, ro, ri, hole, depth) {
  const s = new THREE.Shape(), step = (PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const a = i * step;
    const pts = [[ri, a - 0.27 * step], [ro, a - 0.14 * step], [ro, a + 0.14 * step], [ri, a + 0.27 * step]];
    pts.forEach(([r, t], j) => (i === 0 && j === 0 ? s.moveTo(Math.cos(t) * r, Math.sin(t) * r) : s.lineTo(Math.cos(t) * r, Math.sin(t) * r)));
  }
  s.closePath();
  const h = new THREE.Path();
  h.absarc(0, 0, hole, 0, PI * 2, true);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function polyRing(sides, ro, ri, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const t = (i / sides) * PI * 2;
    if (i === 0) s.moveTo(Math.cos(t) * ro, Math.sin(t) * ro); else s.lineTo(Math.cos(t) * ro, Math.sin(t) * ro);
  }
  s.closePath();
  const h = new THREE.Path();
  h.absarc(0, 0, ri, 0, PI * 2, true);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/* palettes */
const PAINTS = [['red', 0xc8283a], ['orange', 0xe8731c], ['yellow', 0xf0c419], ['green', 0x2f9e5a], ['teal', 0x1fa8a0], ['blue', 0x2a5fd0],
  ['navy', 0x1c2b5e], ['purple', 0x7b45c6], ['pink', 0xe56fb0], ['white', 0xeeeeee], ['graphite', 0x3a3d44], ['silver', 0xb4bac4]];
const FABRICS = [['cream', 0xe9dfc9], ['grey', 0x8b8f98], ['charcoal', 0x3b3f46], ['navy', 0x24324f], ['sage', 0x8aa38b], ['rose', 0xd9a3a5],
  ['mustard', 0xd0a233], ['terracotta', 0xc0694a], ['teal', 0x2a7f87], ['burgundy', 0x6e2434], ['denim', 0x4a6a94], ['olive', 0x6d7140]];
const WOODS = [['oak', 0xb98a52], ['walnut', 0x5b3b27], ['pine', 0xd9b779], ['ebony', 0x2b2420], ['cherry', 0x8a4a33], ['birch', 0xe6d2a8]];
const METALS = [['steel', 0xb9bec7, 'metal'], ['brass', 0xc9a24a, 'metal'], ['bronze', 0x9a6a3a, 'metal'], ['black', 0x23262b, 'metal'], ['chrome', 0xe4e8ee, 'chrome']];
const STONES = [['granite', 0x8d9097], ['sandstone', 0xc7a77d], ['marble', 0xe7e4dd], ['slate', 0x4d535b]];
const GEMS = [['ruby', 0xd1203c], ['amber', 0xf0a21c], ['citrine', 0xf2d338], ['emerald', 0x1f9e63], ['aqua', 0x3fd0cc], ['sapphire', 0x2858d6],
  ['amethyst', 0x8a52d6], ['rose', 0xf08cc0], ['quartz', 0xe8ecf4], ['smoke', 0x6a6070], ['lime', 0x9ede3a], ['opal', 0xb7e3ff]];

/* =========================================================================
   1. HARDWARE & GEARS (278)
   ========================================================================= */
{
  const P = PACK.hardware;
  {                                                       // four different gears, each with its own silhouette
    const steel = M('metal', 0xb9bec7), dark = M('metal', 0x5b5f66), R = 0.5, y0 = R + 0.02;
    reg(P, 'steel_spur_gear', () => group(part(toothed(20, R, R * 0.86, R * 0.2, 0.16), steel, 0, y0, 0),
      part(cyl(R * 0.34, R * 0.34, 0.26, 20), steel, 0, y0, 0, PI / 2, 0, 0)));
    reg(P, 'steel_helical_gear', () => {                  // teeth slanted: thin slices twisted one after another
      const kids = [];
      for (let i = 0; i < 6; i++) kids.push(part(toothed(22, R, R * 0.86, R * 0.2, 0.06), steel, 0, y0, (i - 2.5) * 0.058, 0, 0, i * 0.075));
      kids.push(part(cyl(R * 0.3, R * 0.3, 0.46, 20), dark, 0, y0, 0, PI / 2, 0, 0));
      return group(kids);
    });
    reg(P, 'steel_bevel_gear', () => group(part(cyl(R * 0.4, R, 0.3, 28), steel, 0, y0, 0, PI / 2, 0, 0),
      part(toothed(26, R * 1.05, R * 0.9, R * 0.15, 0.1), steel, 0, y0, 0.18), part(cyl(R * 0.2, R * 0.2, 0.52, 16), dark, 0, y0, -0.1, PI / 2, 0, 0)));
    reg(P, 'steel_planetary_gearbox', () => {             // ring gear housing, sun gear, three planets and an output shaft
      const kids = [part(polyRing(40, R * 1.12, R * 0.92, 0.34), dark, 0, y0, 0), part(toothed(12, R * 0.3, R * 0.24, R * 0.07, 0.22), steel, 0, y0, 0),
        part(cyl(R * 0.07, R * 0.07, 0.8, 12), steel, 0, y0, -0.2, PI / 2, 0, 0), part(cyl(R * 1.12, R * 1.12, 0.05, 40), dark, 0, y0, 0.2, PI / 2, 0, 0)];
      for (let i = 0; i < 3; i++) { const t = (i / 3) * PI * 2; kids.push(part(toothed(14, R * 0.26, R * 0.2, R * 0.05, 0.2), steel, Math.cos(t) * R * 0.56, y0 + Math.sin(t) * R * 0.56, 0, 0, 0, t)); }
      for (let i = 0; i < 4; i++) { const t = (i / 4) * PI * 2 + 0.4; kids.push(part(cyl(0.025, 0.025, 0.1, 8), steel, Math.cos(t) * R * 1.02, y0 + Math.sin(t) * R * 1.02, 0.2, PI / 2, 0, 0)); }
      return group(kids);
    });
  }
  for (const [fn, fc, fk] of METALS.slice(0, 4)) {
    for (const head of ['hex', 'round', 'flat']) {
      for (const len of [10, 16, 20, 25, 30, 40, 50, 60]) {
        reg(P, `${fn}_${head}_head_bolt_${len}mm`, () => {
          const L = len / 22, r = 0.07, mat = M(fk, fc);
          const rings = Math.max(3, Math.round(len / 3));
          const kids = [part(cyl(r, r, L, 16), mat, 0, L / 2, 0)];
          for (let i = 0; i < rings; i++) kids.push(part(new THREE.TorusGeometry(r, 0.014, 6, 16), mat, 0, 0.06 + (i * (L - 0.1)) / rings, 0, PI / 2, 0, 0));
          const top = L + 0.04;
          if (head === 'hex') kids.push(part(cyl(0.14, 0.14, 0.09, 6), mat, 0, top, 0));
          else if (head === 'round') kids.push(part(new THREE.SphereGeometry(0.15, 20, 10, 0, PI * 2, 0, PI / 2), mat, 0, L, 0));
          else kids.push(part(cyl(0.16, r, 0.08, 20), mat, 0, top, 0));
          return group(kids);
        });
      }
    }
  }
  for (const [fn, fc, fk] of METALS.slice(0, 4)) {
    for (const shape of ['hex', 'square', 'knurled']) {
      for (const size of [4, 5, 6, 8, 10, 12, 16, 20]) {
        reg(P, `${fn}_${shape}_nut_m${size}`, () => {
          const ro = 0.12 + size * 0.012, sides = shape === 'hex' ? 6 : shape === 'square' ? 4 : 22;
          return group(part(polyRing(sides, ro, ro * 0.5, 0.12 + size * 0.008), M(fk, fc), 0, ro + 0.02, 0, 0, 0, shape === 'square' ? PI / 4 : 0));
        });
      }
    }
  }
  for (const [fn, fc, fk] of METALS.slice(0, 2)) {
    for (const coils of [4, 6, 8, 10, 12]) {
      reg(P, `${fn}_${coils}_coil_spring`, () => {
        const pts = [], H = coils * 0.12;
        for (let i = 0; i <= coils * 16; i++) { const t = i / 16; pts.push(V(Math.cos(t * PI * 2) * 0.22, 0.06 + (t / coils) * H, Math.sin(t * PI * 2) * 0.22)); }
        return group(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), coils * 16, 0.028, 8), M(fk, fc)));
      });
    }
  }
  for (const [fn, fc, fk] of METALS.slice(0, 2)) {
    for (const grooves of [1, 2]) {
      for (const diam of [30, 40, 50, 60, 80]) {
        reg(P, `${fn}_${grooves}_groove_pulley_${diam}mm`, () => {
          const r = diam / 120, w = 0.12 * grooves + 0.1, pts = [V(r * 0.2, -w / 2, 0), V(r, -w / 2, 0)];
          for (let i = 0; i < grooves; i++) { const y = -w / 2 + 0.09 + i * 0.12; pts.push(V(r, y, 0), V(r * 0.78, y + 0.03, 0), V(r, y + 0.07, 0)); }
          pts.push(V(r, w / 2, 0), V(r * 0.2, w / 2, 0));
          return group(part(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p.x, p.y)), 36), M(fk, fc), 0, r + 0.02, 0, PI / 2, 0, 0));
        });
      }
    }
  }
  for (const [fn, fc, fk] of METALS.slice(0, 2)) {
    for (const size of ['small', 'medium', 'large']) {
      for (const kind of ['L', 'T', 'U']) {
        reg(P, `${fn}_${size}_${kind}_bracket`, () => {
          const s = { small: 0.7, medium: 1, large: 1.4 }[size], t = 0.07 * s, mat = M(fk, fc);
          const kids = [];
          const plate = (w, h, x, y) => part(rb(w, h, 0.35 * s, 0.015), mat, x, y, 0);
          if (kind === 'L') kids.push(plate(1 * s, t, 0, t / 2), plate(t, 1 * s, -0.5 * s + t / 2, 0.5 * s));
          if (kind === 'T') kids.push(plate(1.2 * s, t, 0, t / 2), plate(t, 0.9 * s, 0, 0.45 * s));
          if (kind === 'U') kids.push(plate(0.9 * s, t, 0, t / 2), plate(t, 0.7 * s, -0.45 * s, 0.35 * s), plate(t, 0.7 * s, 0.45 * s, 0.35 * s));
          kids.push(part(cyl(0.05 * s, 0.05 * s, t * 1.4, 12), M('metal', 0x5b5f66), 0.25 * s, t, 0));
          return group(kids);
        });
      }
    }
  }
  for (const [fn, fc, fk] of METALS.slice(0, 2)) {
    for (const size of [6, 8, 10, 12, 16, 20, 25]) {
      reg(P, `${fn}_ball_bearing_${size}mm`, () => {
        const ro = 0.18 + size * 0.012, ri = ro * 0.55, mat = M(fk, fc), kids = [];
        kids.push(part(polyRing(36, ro, ro * 0.82, 0.16), mat, 0, ro + 0.02, 0), part(polyRing(36, ro * 0.68, ri, 0.16), mat, 0, ro + 0.02, 0));
        for (let i = 0; i < 9; i++) { const t = (i / 9) * PI * 2, rr = (ro * 0.75 + ro * 0.68) / 2; kids.push(part(new THREE.SphereGeometry(ro * 0.07, 10, 8), M('chrome', 0xffffff), Math.cos(t) * rr, ro + 0.02 + Math.sin(t) * rr, 0)); }
        return group(kids);
      });
    }
  }
}

/* =========================================================================
   2. VEHICLES & AEROSPACE (278)
   ========================================================================= */
{
  const P = PACK.vehicles;
  const wheel = (r, w, x, y, z) => group(
    part(cyl(r, r, w, 22), M('rubber', 0x1b1c1f), 0, 0, 0, PI / 2, 0, 0),
    part(cyl(r * 0.62, r * 0.62, w * 1.04, 18), M('chrome', 0xdde1e8), 0, 0, 0, PI / 2, 0, 0),
  ).translateX(x).translateY(y).translateZ(z);

  const STYLES = {
    coupe: { id: 'sports_coupe', hex: 0xc8283a, L: 4.2, W: 1.85, hb: 0.46, cl: 1.5, ch: 0.42, co: -0.35, wr: 0.33 },
    sedan: { id: 'family_sedan', hex: 0x2a5fd0, L: 4.7, W: 1.8, hb: 0.6, cl: 2.3, ch: 0.55, co: -0.1, wr: 0.34 },
    suv: { id: 'suv', hex: 0x3a4a3a, L: 4.6, W: 1.95, hb: 0.8, cl: 3.0, ch: 0.74, co: -0.2, wr: 0.42 },
    van: { id: 'delivery_van', hex: 0xf1f2f5, L: 4.9, W: 2.0, hb: 0.9, cl: 3.7, ch: 0.95, co: 0.2, wr: 0.4 },
    pickup: { id: 'pickup_truck', hex: 0xe8731c, L: 5.3, W: 2.0, hb: 0.8, cl: 1.7, ch: 0.7, co: 0.9, wr: 0.45, bed: true },
  };
  for (const [color] of PAINTS.slice(0, 1)) {
    for (const [style, s] of Object.entries(STYLES)) {
      reg(P, `${s.id}`, () => {
        const paint = M('paint', s.hex), glass = M('glass', 0x1a2330), y0 = s.wr;
        const kids = [part(rb(s.L, s.hb, s.W, 0.12, 5), paint, 0, y0 + s.hb / 2, 0),
          part(rb(s.cl, s.ch, s.W * 0.88, 0.14, 5), glass, s.co, y0 + s.hb + s.ch / 2 - 0.02, 0),
          part(rb(s.cl * 1.02, 0.07, s.W * 0.9, 0.03), paint, s.co, y0 + s.hb + s.ch, 0),
          part(rb(0.14, 0.18, s.W * 0.92, 0.04), M('chrome', 0xe0e4ea), s.L / 2, y0 + 0.15, 0),
          part(rb(0.14, 0.18, s.W * 0.92, 0.04), M('chrome', 0xe0e4ea), -s.L / 2, y0 + 0.15, 0)];
        for (const z of [-1, 1]) {
          kids.push(part(rb(0.06, 0.12, 0.34, 0.02), M('plastic', 0xfff3c4), s.L / 2 - 0.02, y0 + s.hb * 0.7, z * s.W * 0.33),
            part(rb(0.06, 0.1, 0.3, 0.02), M('plastic', 0xcc1f1f), -s.L / 2 + 0.02, y0 + s.hb * 0.7, z * s.W * 0.33));
          for (const x of [-1, 1]) kids.push(wheel(s.wr, 0.26, x * s.L * 0.31, s.wr, z * (s.W / 2 - 0.08)));
        }
        const dark = M('metal', 0x2a2d33), trim = M('chrome', 0xe0e4ea);
        if (style === 'coupe') {                                       // low wedge with a wing and a long hood vent
          for (const z of [-1, 1]) kids.push(rod(V(-s.L / 2 + 0.3, y0 + s.hb + 0.05, z * 0.5), V(-s.L / 2 + 0.3, y0 + s.hb + 0.3, z * 0.5), 0.02, dark));
          kids.push(part(rb(0.4, 0.04, s.W * 0.9, 0.015), paint, -s.L / 2 + 0.3, y0 + s.hb + 0.32, 0), part(rb(1.0, 0.02, 0.5, 0.01), dark, s.L * 0.22, y0 + s.hb + 0.005, 0));
        } else if (style === 'sedan') {                                // separate boot lid and a chrome grille bar
          kids.push(part(rb(0.9, 0.05, s.W * 0.86, 0.02), paint, -s.L * 0.36, y0 + s.hb + 0.03, 0), part(rb(0.05, 0.1, 0.9, 0.02), trim, s.L / 2 + 0.01, y0 + 0.3, 0));
        } else if (style === 'suv') {                                  // roof rails, bull bar and a spare wheel on the tailgate
          for (const z of [-1, 1]) kids.push(rod(V(s.co - s.cl / 2 + 0.2, y0 + s.hb + s.ch + 0.1, z * s.W * 0.38), V(s.co + s.cl / 2 - 0.2, y0 + s.hb + s.ch + 0.1, z * s.W * 0.38), 0.025, dark));
          kids.push(rod(V(s.L / 2 + 0.1, y0 + 0.2, -0.7), V(s.L / 2 + 0.1, y0 + 0.65, -0.7), 0.04, dark), rod(V(s.L / 2 + 0.1, y0 + 0.2, 0.7), V(s.L / 2 + 0.1, y0 + 0.65, 0.7), 0.04, dark),
            part(cyl(0.04, 0.04, 1.4, 10), dark, s.L / 2 + 0.1, y0 + 0.65, 0, PI / 2, 0, 0), wheel(0.33, 0.2, -s.L / 2 - 0.2, y0 + s.hb * 0.6, 0).rotateY(PI / 2));
        } else if (style === 'van') {                                  // tall cargo box with a roll-up door line and a roof vent
          kids.push(part(rb(s.L * 0.58, 1.2, s.W * 0.98, 0.1, 4), M('paint', 0xf1f2f5), -s.L * 0.22, y0 + s.hb + 0.62, 0), part(rb(0.04, 0.9, s.W * 0.8, 0.01), dark, -s.L / 2 + 0.01, y0 + s.hb + 0.55, 0),
            part(rb(0.5, 0.12, 0.5, 0.03), dark, -s.L * 0.2, y0 + s.hb + 1.25, 0));
        } else if (style === 'pickup') {                               // cab-top light bar and a roll hoop over the bed
          kids.push(part(rb(0.1, 0.08, s.W * 0.6, 0.02), M('plastic', 0xfff3c4), s.co + 0.4, y0 + s.hb + s.ch + 0.1, 0), part(new THREE.TorusGeometry(0.4, 0.025, 8, 20, PI), dark, -s.L * 0.3, y0 + s.hb + 0.3, 0, 0, PI / 2, 0));
        }
        if (s.bed) {                                                  // the open load bed behind the cab
          const bx = -s.L * 0.2, bl = s.L * 0.42;
          kids.push(part(rb(bl, 0.06, s.W * 0.92, 0.02), M('metal', 0x3a3d44), bx, y0 + s.hb + 0.03, 0));
          for (const z of [-1, 1]) kids.push(part(rb(bl, 0.32, 0.07, 0.02), paint, bx, y0 + s.hb + 0.18, z * s.W * 0.45));
          kids.push(part(rb(0.07, 0.32, s.W * 0.92, 0.02), paint, bx - bl / 2, y0 + s.hb + 0.18, 0));
        }
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 1)) {
    reg(P, `${color}_motorcycle`, () => {
      const paint = M('paint', hex), dark = M('metal', 0x2a2d33);
      return group(wheel(0.4, 0.14, 0.85, 0.4, 0), wheel(0.4, 0.14, -0.85, 0.4, 0),
        part(new THREE.CapsuleGeometry(0.2, 0.45, 6, 14), paint, 0.1, 0.95, 0, 0, 0, PI / 2),
        part(rb(0.7, 0.12, 0.2, 0.05), M('leather', 0x1e1a18), -0.35, 1.12, 0),
        rod(V(0.85, 0.4, 0), V(0.62, 1.1, 0), 0.035, dark), rod(V(0.62, 1.1, 0), V(0.5, 1.25, 0), 0.03, dark),
        part(cyl(0.02, 0.02, 0.7, 8), dark, 0.5, 1.25, 0, PI / 2, 0, 0),
        part(cyl(0.2, 0.2, 0.3, 14), dark, 0, 0.6, 0, PI / 2, 0, 0), rod(V(-0.85, 0.4, 0), V(-0.1, 0.65, 0), 0.04, dark));
    });
    reg(P, `${color}_bicycle`, () => {
      const f = M('paint', 0x2f9e5a), d = M('metal', 0x2a2d33), kids = [wheel(0.36, 0.05, 0.72, 0.36, 0), wheel(0.36, 0.05, -0.72, 0.36, 0)];
      const A = V(-0.72, 0.36, 0), B = V(0.72, 0.36, 0), S = V(-0.2, 0.36, 0), T = V(-0.28, 0.98, 0), H = V(0.45, 0.98, 0);
      kids.push(rod(A, S, 0.018, f), rod(S, T, 0.02, f), rod(A, T, 0.016, f), rod(T, H, 0.022, f), rod(S, H, 0.022, f), rod(H, B, 0.02, f),
        rod(V(0.45, 0.98, 0), V(0.5, 1.1, 0), 0.018, d), part(cyl(0.015, 0.015, 0.5, 8), d, 0.5, 1.1, 0, PI / 2, 0, 0),
        part(rb(0.3, 0.05, 0.12, 0.02), M('leather', 0x1b1b1b), -0.32, 1.06, 0));
      return group(kids);
    });
    reg(P, `${color}_city_bus`, () => {
      const paint = M('paint', 0xf0c419), glass = M('glass', 0x1a2330), kids = [part(rb(10, 2.4, 2.5, 0.18, 4), paint, 0, 1.55, 0)];
      for (let i = 0; i < 6; i++) for (const z of [-1, 1]) kids.push(part(rb(1.1, 0.8, 0.05, 0.02), glass, -3.7 + i * 1.5, 1.95, z * 1.27));
      kids.push(part(rb(0.06, 0.9, 2.2, 0.02), glass, 5.02, 1.9, 0));
      for (const x of [-3, 3.2]) for (const z of [-1, 1]) kids.push(wheel(0.5, 0.35, x, 0.5, z * 1.1));
      return group(kids);
    });
  }
  const PLANES = {
    jet: { r: 0.5, len: 8, span: 6, chord: 1.8, sweep: 0.5, fin: 1.3 },
    prop: { r: 0.45, len: 5.4, span: 8.2, chord: 1.3, sweep: 0, fin: 1.1, prop: true },
    glider: { r: 0.3, len: 6, span: 14, chord: 0.8, sweep: 0, fin: 0.9 },
    airliner: { r: 0.95, len: 15, span: 15, chord: 2.8, sweep: 0.32, fin: 2.4, engines: true },
    bizjet: { r: 0.6, len: 9, span: 8, chord: 1.5, sweep: 0.28, fin: 1.6, rear: true },
  };
  for (const [color, hex] of PAINTS.slice(0, 1)) {
    for (const [kind, p] of Object.entries(PLANES)) {
      reg(P, `${color}_${kind}_plane`, () => {
        const body = M('paint', 0xf1f2f5), trim = M('paint', hex), y = 1.4, kids = [];
        kids.push(part(new THREE.CapsuleGeometry(p.r, p.len - p.r * 2, 8, 20), body, 0, y, 0, 0, 0, PI / 2));
        kids.push(part(new THREE.CapsuleGeometry(p.r * 1.01, p.len * 0.2, 6, 16), trim, p.len * 0.12, y - p.r * 0.2, 0, 0, 0, PI / 2));
        for (const z of [-1, 1]) {
          kids.push(part(rb(p.chord, 0.1, p.span / 2, 0.04), trim, -p.len * 0.04 - (p.sweep ? Math.sin(p.sweep) * p.span * 0.12 : 0), y - p.r * 0.35, z * p.span * 0.25, 0, z * p.sweep, 0));
          kids.push(part(rb(p.chord * 0.5, 0.07, p.span * 0.17, 0.03), trim, -p.len / 2 + 0.5, y + (p.rear ? p.fin : 0.1), z * p.span * 0.09, 0, z * p.sweep * 0.5, 0));
        }
        kids.push(part(rb(p.chord * 0.6, p.fin, 0.1, 0.04), trim, -p.len / 2 + 0.55, y + p.r * 0.5 + p.fin / 2 - 0.15, 0, 0, 0, 0.15));
        kids.push(part(new THREE.SphereGeometry(p.r * 0.62, 14, 10), M('glass', 0x16202c), p.len * 0.3, y + p.r * 0.5, 0));
        if (p.engines) for (const z of [-1, 1]) kids.push(part(cyl(0.38, 0.32, 1.5, 20), M('metal', 0xa8adb6), 0.3, y - 0.95, z * p.span * 0.2, 0, 0, PI / 2));
        if (p.rear) for (const z of [-1, 1]) kids.push(part(cyl(0.26, 0.22, 1.3, 18), M('metal', 0xa8adb6), -p.len / 2 + 1.1, y + 0.3, z * (p.r + 0.3), 0, 0, PI / 2));
        if (p.prop) {
          kids.push(part(new THREE.ConeGeometry(0.18, 0.4, 16), M('metal', 0x2a2d33), p.len / 2 + 0.1, y, 0, 0, 0, -PI / 2));
          kids.push(part(rb(0.04, 1.8, 0.16, 0.015), M('metal', 0x2a2d33), p.len / 2 + 0.15, y, 0));
        }
        return group(kids);
      });
    }
    reg(P, `${color}_helicopter`, () => {
      const paint = M('paint', hex), dark = M('metal', 0x2a2d33), y = 1.1;
      return group(part(new THREE.CapsuleGeometry(0.75, 1.5, 8, 18), paint, 0, y, 0, 0, 0, PI / 2),
        part(new THREE.SphereGeometry(0.62, 14, 10), M('glass', 0x16202c), 1.0, y + 0.1, 0),
        part(cyl(0.12, 0.05, 3.2, 12), paint, -2.6, y + 0.15, 0, 0, 0, PI / 2), part(rb(0.4, 0.8, 0.06, 0.02), paint, -4.1, y + 0.5, 0),
        part(cyl(0.1, 0.1, 0.4, 10), dark, 0, y + 0.85, 0),
        part(rb(6.4, 0.04, 0.22, 0.01), dark, 0, y + 1.08, 0), part(rb(0.22, 0.04, 6.4, 0.01), dark, 0, y + 1.08, 0),
        rod(V(-1.2, 0.1, 0.8), V(1.5, 0.1, 0.8), 0.04, dark), rod(V(-1.2, 0.1, -0.8), V(1.5, 0.1, -0.8), 0.04, dark),
        rod(V(-0.6, 0.1, 0.8), V(-0.4, y - 0.3, 0.5), 0.03, dark), rod(V(0.8, 0.1, 0.8), V(0.7, y - 0.3, 0.5), 0.03, dark),
        rod(V(-0.6, 0.1, -0.8), V(-0.4, y - 0.3, -0.5), 0.03, dark), rod(V(0.8, 0.1, -0.8), V(0.7, y - 0.3, -0.5), 0.03, dark));
    });
  }
  const ROCKETS = { small: { r: 0.45, h: 3.5, fins: 3 }, medium: { r: 0.6, h: 6, fins: 4 }, tall: { r: 0.5, h: 9, fins: 4 }, heavy: { r: 0.9, h: 8, fins: 4, boosters: true } };
  for (const [color, hex] of PAINTS.slice(5, 6)) {
    for (const [kind, p] of Object.entries(ROCKETS)) {
      reg(P, `${color}_${kind}_rocket`, () => {
        const body = M('paint', 0xf1f2f5), trim = M('paint', hex), kids = [];
        kids.push(part(cyl(p.r, p.r, p.h, 28), body, 0, p.h / 2 + 0.3, 0), part(new THREE.ConeGeometry(p.r, p.r * 2.2, 28), trim, 0, p.h + 0.3 + p.r * 1.1, 0),
          part(cyl(p.r * 1.02, p.r * 1.02, p.h * 0.12, 28), trim, 0, p.h * 0.25, 0), part(cyl(p.r * 0.7, p.r * 0.45, 0.45, 20), M('metal', 0x3a3d44), 0, 0.22, 0));
        for (let i = 0; i < p.fins; i++) { const t = (i / p.fins) * PI * 2; kids.push(part(rb(p.r * 1.1, p.r * 2, 0.07, 0.02), trim, Math.cos(t) * (p.r + 0.2), 0.8, Math.sin(t) * (p.r + 0.2), 0, -t, 0)); }
        if (p.boosters) for (const z of [-1, 1]) kids.push(part(cyl(0.3, 0.3, p.h * 0.7, 20), body, 0, p.h * 0.35 + 0.3, z * (p.r + 0.32)), part(new THREE.ConeGeometry(0.3, 0.7, 20), trim, 0, p.h * 0.7 + 0.65, z * (p.r + 0.32)));
        return group(kids);
      });
    }
    for (const arms of [4, 6, 8]) {
      reg(P, `${color}_${arms}_rotor_drone`, () => {
        const paint = M('paint', hex), dark = M('plastic', 0x24262b), kids = [part(rb(0.7, 0.2, 0.7, 0.07), paint, 0, 0.5, 0), part(new THREE.SphereGeometry(0.12, 10, 8), dark, 0.38, 0.45, 0)];
        for (let i = 0; i < arms; i++) {
          const t = (i / arms) * PI * 2 + PI / arms, x = Math.cos(t) * 1.1, z = Math.sin(t) * 1.1;
          kids.push(rod(V(0, 0.5, 0), V(x, 0.5, z), 0.04, dark), part(cyl(0.1, 0.1, 0.12, 14), dark, x, 0.55, z), part(cyl(0.4, 0.4, 0.015, 24), M('plastic', 0x777c88), x, 0.64, z));
        }
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(3, 4)) {
    reg(P, `${color}_sail_boat`, () => group(part(rb(3.6, 0.5, 1.2, 0.2, 4), M('paint', hex), 0, 0.3, 0), part(cyl(0.05, 0.05, 4, 10), M('wood', 0xb98a52), 0, 2.3, 0),
      part(rb(0.04, 3, 1.5, 0.015), M('fabric', 0xf5f1e8), 0.2, 2.1, 0.0)));
    reg(P, `${color}_speed_boat`, () => group(part(rb(4, 0.55, 1.4, 0.22, 4), M('paint', hex), 0, 0.3, 0), part(rb(1.3, 0.5, 1.1, 0.15), M('glass', 0x16202c), -0.2, 0.8, 0),
      part(cyl(0.2, 0.2, 0.5, 14), M('metal', 0x2a2d33), -2.05, 0.4, 0, PI / 2, 0, 0)));
    reg(P, `${color}_row_boat`, () => group(part(rb(2.8, 0.4, 1.0, 0.18, 4), M('wood', 0x8a4a33), 0, 0.25, 0), part(rb(2.4, 0.06, 0.8, 0.02), M('paint', hex), 0, 0.46, 0),
      part(rb(0.1, 0.1, 0.9, 0.02), M('wood', 0xb98a52), 0, 0.5, 0), rod(V(0, 0.55, 0.5), V(0, 0.5, 1.5), 0.03, M('wood', 0xd9b779))));
    reg(P, `${color}_ferry_boat`, () => group(part(rb(8, 0.9, 2.4, 0.3, 4), M('paint', 0xf1f2f5), 0, 0.6, 0), part(rb(5.5, 0.8, 2.2, 0.15), M('paint', hex), 0, 1.45, 0),
      part(rb(3.5, 0.7, 2.0, 0.15), M('glass', 0x16202c), 0.2, 2.15, 0), part(cyl(0.3, 0.3, 0.9, 16), M('paint', hex), -1.5, 2.8, 0)));
  }
}

/* =========================================================================
   3. ARCHITECTURE & INTERIORS (421)
   ========================================================================= */
{
  const P = PACK.arch;
  const BEDS = { single: [1.0, 2.0], double: [1.4, 2.0], queen: [1.6, 2.05], king: [1.9, 2.1], bunk: [1.0, 2.0] };
  for (const [fn, fc] of FABRICS.slice(0, 8)) {
    for (const [size, [w, l]] of Object.entries(BEDS)) {
      for (const [wn, wc] of WOODS.slice(0, 2)) {
        reg(P, `${fn}_${size}_bed_with_${wn}_frame`, () => {
          const wood = M('wood', wc), fab = M('fabric', fc), sheet = M('fabric', 0xf1ece0), bunk = size === 'bunk', kids = [];
          const level = (y) => {
            kids.push(part(rb(l, 0.24, w, 0.03), wood, 0, y + 0.3, 0),
              part(cushion(l - 0.1, 0.28, w - 0.1, 0.1, 0.05, w), sheet, 0.02, y + 0.55, 0),
              part(cushion(l * 0.6, 0.12, w - 0.04, 0.05, 0.035, l), fab, -l * 0.18, y + 0.7, 0),
              part(cushion(0.4, 0.14, w * 0.4, 0.06, 0.05, 3), M('fabric', 0xf7f4ee), l / 2 - 0.35, y + 0.74, w * 0.22),
              part(cushion(0.4, 0.14, w * 0.4, 0.06, 0.05, 5), M('fabric', 0xf7f4ee), l / 2 - 0.35, y + 0.74, -w * 0.22));
          };
          level(0.0);
          kids.push(part(rb(0.08, 1.0, w + 0.1, 0.025), wood, l / 2 + 0.04, 0.8, 0), part(rb(0.08, 0.5, w + 0.1, 0.025), wood, -l / 2 - 0.04, 0.55, 0));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) kids.push(part(rb(0.1, bunk ? 2.0 : 0.3, 0.1, 0.02), wood, sx * (l / 2 - 0.02), bunk ? 1.0 : 0.15, sz * (w / 2 + 0.02)));
          if (bunk) { level(1.0); for (let i = 0; i < 5; i++) kids.push(part(rb(0.04, 0.04, 0.4, 0.01), wood, l / 2 + 0.1, 0.35 + i * 0.36, w / 2 - 0.2)); }
          return group(kids);
        });
      }
    }
  }
  const SOFAS = { loveseat: [1.5, 1], sofa3: [2.1, 1], sofa4: [2.7, 1], sectional: [2.6, 1], armchair: [0.95, 1] };
  for (const [fn, fc] of FABRICS.slice(0, 8)) {
    for (const [kind, [w]] of Object.entries(SOFAS)) {
      for (const lk of ['fabric', 'leather']) {
        reg(P, `${fn}_${lk}_${kind === 'sofa3' ? '3_seat_sofa' : kind === 'sofa4' ? '4_seat_sofa' : kind}`, () => {
          const fab = M(lk, fc), leg = M('wood', 0x5b3b27), d = 0.95, kids = [];
          kids.push(part(rb(w, 0.28, d, 0.05), fab, 0, 0.4, 0), part(rb(w, 0.55, 0.22, 0.08), fab, 0, 0.78, -d / 2 + 0.11));
          for (const s of [-1, 1]) kids.push(part(rb(0.2, 0.5, d, 0.08), fab, s * (w / 2 - 0.1), 0.62, 0));
          const seats = Math.max(1, Math.round((w - 0.4) / 0.62));
          for (let i = 0; i < seats; i++) kids.push(part(cushion((w - 0.4) / seats - 0.02, 0.16, d - 0.3, 0.07, 0.04, i + 1), fab, -(w - 0.4) / 2 + ((i + 0.5) * (w - 0.4)) / seats, 0.62, 0.08));
          for (const s of [-1, 1]) kids.push(part(cushion(0.4, 0.4, 0.14, 0.06, 0.045, s + 4), M(lk, 0xd8d2c4), s * (w / 2 - 0.4), 0.85, -d / 2 + 0.3, -0.25, 0, 0));
          if (kind === 'sectional') kids.push(part(rb(0.95, 0.28, 1.0, 0.05), fab, -w / 2 + 0.47, 0.4, 0.95), part(cushion(0.8, 0.16, 0.8, 0.07, 0.04, 2), fab, -w / 2 + 0.47, 0.62, 0.95));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) kids.push(part(cyl(0.035, 0.025, 0.2, 10), leg, sx * (w / 2 - 0.1), 0.1, sz * (d / 2 - 0.1)));
          return group(kids);
        });
      }
    }
  }
  for (const [wn, wc] of WOODS.slice(0, 4)) {
    for (const leg of ['square', 'tapered']) {
      for (const kind of ['dining', 'round', 'coffee', 'side', 'desk', 'console']) {
        reg(P, `${wn}_${leg}_leg_${kind}_table`, () => {
          const wood = M('wood', wc), dims = { dining: [1.8, 0.75, 0.9], round: [1.1, 0.74, 1.1], coffee: [1.1, 0.42, 0.6], side: [0.5, 0.55, 0.5], desk: [1.4, 0.74, 0.7], console: [1.2, 0.8, 0.35] }[kind];
          const [w, h, d] = dims, kids = [];
          kids.push(kind === 'round' ? part(cyl(w / 2, w / 2, 0.05, 40), wood, 0, h - 0.025, 0) : part(rb(w, 0.05, d, 0.015), wood, 0, h - 0.025, 0));
          const lx = kind === 'round' ? 0.18 : w / 2 - 0.08, lz = kind === 'round' ? 0.18 : d / 2 - 0.08;
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) kids.push(part(leg === 'square' ? rb(0.06, h - 0.05, 0.06, 0.01) : cyl(0.04, 0.02, h - 0.05, 12), wood, sx * lx, (h - 0.05) / 2, sz * lz));
          if (kind === 'desk') kids.push(part(rb(0.4, 0.5, d - 0.1, 0.02), wood, w / 2 - 0.3, h - 0.32, 0));
          return group(kids);
        });
      }
    }
  }
  for (const [fn, fc] of FABRICS.slice(0, 6)) {
    for (const kind of ['dining', 'office', 'stool', 'bench', 'barstool', 'lounge']) {
      reg(P, `${fn}_${kind}_chair`, () => {
        const fab = M('fabric', fc), wood = M('wood', 0x8a4a33), metal = M('metal', 0x2a2d33), kids = [];
        const seatH = { dining: 0.46, office: 0.5, stool: 0.45, bench: 0.45, barstool: 0.7, lounge: 0.38 }[kind], w = kind === 'bench' ? 1.2 : 0.46;
        kids.push(part(cushion(w, 0.08, 0.46, 0.04, 0.025, fc), fab, 0, seatH, 0));
        if (kind === 'office') kids.push(part(cyl(0.03, 0.03, seatH - 0.2, 10), metal, 0, (seatH - 0.1) / 2 + 0.1, 0), part(cyl(0.28, 0.28, 0.03, 5), metal, 0, 0.06, 0));
        else for (const sx of [-1, 1]) for (const sz of [-1, 1]) kids.push(part(cyl(0.022, 0.016, seatH, 8), wood, sx * (w / 2 - 0.05), seatH / 2, sz * 0.19));
        if (kind === 'dining' || kind === 'office' || kind === 'lounge') kids.push(part(cushion(w, 0.46, 0.06, 0.03, 0.025, 2), fab, 0, seatH + 0.28, -0.22, kind === 'lounge' ? -0.3 : 0, 0, 0));
        return group(kids);
      });
    }
  }
  for (const [wn, wc] of WOODS.slice(0, 3)) {
    for (const rows of [2, 3, 4, 5, 6]) {
      for (const wide of [0.6, 1.0]) {
        reg(P, `${wn}_${rows}_shelf_${wide === 1 ? 'wide' : 'narrow'}_bookcase`, () => {
          const wood = M('wood', wc), h = rows * 0.38 + 0.1, kids = [];
          for (const s of [-1, 1]) kids.push(part(rb(0.04, h, 0.3, 0.01), wood, s * (wide / 2), h / 2, 0));
          for (let i = 0; i <= rows; i++) kids.push(part(rb(wide, 0.035, 0.3, 0.008), wood, 0, 0.02 + i * 0.38, 0));
          const r = rng(rows * 7 + Math.floor(wide * 10));
          for (let i = 0; i < rows; i++) { let x = -wide / 2 + 0.06; while (x < wide / 2 - 0.12) { const t = 0.03 + r() * 0.04, bh = 0.2 + r() * 0.12; kids.push(part(rb(t, bh, 0.2, 0.004), M('paint', [0xc8283a, 0x2a5fd0, 0x2f9e5a, 0xf0c419, 0x7b45c6][Math.floor(r() * 5)]), x + t / 2, 0.04 + i * 0.38 + bh / 2, 0)); x += t + 0.004; } }
          return group(kids);
        });
      }
    }
  }
  for (const [color, hex] of FABRICS.slice(0, 6)) {
    for (const kind of ['floor', 'table', 'pendant', 'desk']) {
      reg(P, `${color}_shade_${kind}_lamp`, () => {
        const shade = M('fabric', hex), metal = M('metal', 0xc9a24a), kids = [];
        const h = { floor: 1.5, table: 0.5, pendant: 0.4, desk: 0.45 }[kind];
        if (kind === 'pendant') kids.push(rod(V(0, 2.4, 0), V(0, 1.4, 0), 0.01, M('metal', 0x2a2d33)), part(cyl(0.18, 0.34, 0.3, 28, 1, true), shade, 0, 1.3, 0));
        else if (kind === 'desk') kids.push(part(cyl(0.12, 0.14, 0.03, 20), metal, 0, 0.015, 0), rod(V(0, 0.03, 0), V(0.2, 0.4, 0), 0.012, metal), part(new THREE.ConeGeometry(0.1, 0.16, 20, 1, true), shade, 0.28, 0.42, 0, 0, 0, PI / 2 + 0.3));
        else kids.push(part(cyl(0.16, 0.18, 0.03, 20), metal, 0, 0.015, 0), part(cyl(0.015, 0.015, h, 10), metal, 0, h / 2, 0), part(cyl(0.16, 0.26, 0.28, 28, 1, true), shade, 0, h + 0.1, 0));
        return group(kids);
      });
    }
  }
  for (const [wn, wc] of WOODS.slice(0, 4)) {
    for (const style of ['panel', 'plain', 'glass', 'arched']) {
      reg(P, `${wn}_${style}_door`, () => {
        const wood = M('wood', wc), kids = [part(rb(0.95, 2.05, 0.05, 0.01), wood, 0, 1.03, 0), part(cyl(0.025, 0.025, 0.12, 10), M('metal', 0xc9a24a), 0.36, 1.0, 0.05, PI / 2, 0, 0)];
        if (style === 'panel') for (const y of [0.55, 1.5]) kids.push(part(rb(0.6, 0.6, 0.02, 0.01), wood, 0, y, 0.03));
        if (style === 'glass') kids.push(part(rb(0.5, 1.0, 0.06, 0.01), M('glass', 0x9fc7e6), 0, 1.3, 0));
        if (style === 'arched') kids.push(part(cyl(0.475, 0.475, 0.05, 28, 1, false, PI / 2, PI), wood, 0, 2.05, 0, PI / 2, 0, 0));
        kids.push(part(rb(1.1, 0.06, 0.1, 0.01), wood, 0, 2.1, 0), part(rb(0.06, 2.1, 0.1, 0.01), wood, -0.52, 1.05, 0), part(rb(0.06, 2.1, 0.1, 0.01), wood, 0.52, 1.05, 0));
        return group(kids);
      });
    }
  }
  for (const [sn, sc] of STONES.slice(0, 3)) {
    for (const style of ['doric', 'square', 'fluted']) {
      for (const h of [2.4, 3.2, 4.2]) {
        reg(P, `${sn}_${style}_column_${h}m`, () => {
          const stone = M('stone', sc), r = 0.25, kids = [part(rb(0.8, 0.18, 0.8, 0.03), stone, 0, 0.09, 0), part(rb(0.8, 0.18, 0.8, 0.03), stone, 0, h - 0.09, 0)];
          if (style === 'square') kids.push(part(rb(0.5, h - 0.36, 0.5, 0.025), stone, 0, h / 2, 0));
          else {
            kids.push(part(cyl(r * 0.88, r, h - 0.36, style === 'fluted' ? 16 : 32), stone, 0, h / 2, 0));
            if (style === 'doric') kids.push(part(cyl(0.34, 0.26, 0.1, 32), stone, 0, h - 0.23, 0), part(cyl(0.3, 0.3, 0.08, 32), stone, 0, 0.22, 0));
          }
          return group(kids);
        });
      }
    }
  }
  const STAIR_MATS = [['oak', 'wood', 0xb98a52], ['concrete', 'stone', 0x9a9a98], ['steel', 'metal', 0x8f949c]];
  for (const [mn, mk, mc] of STAIR_MATS) {
    for (const steps of [4, 6, 8, 10, 12, 16]) {
      reg(P, `${mn}_${steps}_step_staircase`, () => {
        const mat = M(mk, mc), kids = [];
        for (let i = 0; i < steps; i++) kids.push(part(rb(0.3, 0.05, 1.1, 0.012), mat, i * 0.28, 0.18 + i * 0.18, 0), part(rb(0.04, 0.14, 1.1, 0.01), M('paint', 0xdddddd), i * 0.28 - 0.13, 0.1 + i * 0.18, 0));
        for (const z of [-1, 1]) kids.push(rod(V(0, 0.9, z * 0.5), V(steps * 0.28, 0.9 + steps * 0.18, z * 0.5), 0.02, M('metal', 0x2a2d33)));
        return group(kids);
      });
    }
  }
  for (const [color, hex] of [['white', 0xf2efe8], ['cedar', 0x9a6a3a], ['graphite', 0x3a3d44], ['sage', 0x8aa38b]]) {
    for (const style of ['picket', 'rail', 'wire']) {
      for (const len of [2, 4, 6]) {
        reg(P, `${color}_${style}_fence_${len}m`, () => {
          const m = M(style === 'wire' ? 'metal' : 'wood', style === 'wire' ? 0x777b83 : hex), kids = [];
          const posts = len / 2 + 1;
          for (let i = 0; i < posts; i++) kids.push(part(rb(0.1, 1.2, 0.1, 0.012), M('wood', hex), -len / 2 + i * 2, 0.6, 0));
          if (style === 'picket') for (let i = 0; i < len * 7; i++) kids.push(part(rb(0.07, 1.0 - (i % 2) * 0.08, 0.02, 0.006), m, -len / 2 + 0.07 + i * (len / (len * 7)), 0.5, 0.05));
          if (style === 'rail') for (const y of [0.4, 0.8, 1.1]) kids.push(part(rb(len, 0.07, 0.04, 0.01), m, 0, y, 0));
          if (style === 'wire') for (let y = 0.15; y < 1.15; y += 0.1) kids.push(part(cyl(0.004, 0.004, len, 4), m, 0, y, 0, 0, 0, PI / 2));
          return group(kids);
        });
      }
    }
  }
  for (const [sn, sc] of STONES.slice(0, 2)) {
    for (const w of [2, 3, 4]) {
      reg(P, `${sn}_${w}m_stone_arch`, () => {
        const m = M('stone', sc), kids = [], r = w / 2;
        for (const s of [-1, 1]) kids.push(part(rb(0.4, w * 0.9, 0.5, 0.03), m, s * (r + 0.2), w * 0.45, 0));
        kids.push(part(new THREE.TorusGeometry(r + 0.2, 0.2, 10, 32, PI), m, 0, w * 0.9, 0));
        return group(kids);
      });
    }
  }
  const WALLS = [['cream', 0xefe3c8], ['white', 0xf2f2f0], ['brick', 0xa94b3a], ['stone', 0x9a9a92]];
  for (const [rn, rc] of PAINTS.slice(0, 8)) {
    for (const [wn, wc] of WALLS) {
      reg(P, `${rn}_roof_${wn}_cottage`, () => {
        const wall = M(wn === 'stone' ? 'stone' : 'plastic', wc), roof = M('paint', rc), kids = [part(rb(4, 2.4, 3.2, 0.05), wall, 0, 1.2, 0)];
        const shape = new THREE.Shape([new THREE.Vector2(-1.8, 0), new THREE.Vector2(1.8, 0), new THREE.Vector2(0, 1.4)]);
        const g = new THREE.ExtrudeGeometry(shape, { depth: 4.4, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 });
        g.translate(0, 0, -2.2);
        kids.push(part(g, roof, 0, 2.4, 0, 0, PI / 2, 0), part(rb(0.9, 1.9, 0.08, 0.01), M('wood', 0x5b3b27), 0, 0.95, 1.62), part(rb(0.7, 0.7, 0.08, 0.01), M('glass', 0x9fc7e6), 1.25, 1.4, 1.62), part(rb(0.7, 0.7, 0.08, 0.01), M('glass', 0x9fc7e6), -1.25, 1.4, 1.62), part(rb(0.5, 1.2, 0.5, 0.02), M('stone', 0x8d5a4a), 1.2, 3.1, -0.5));
        return group(kids);
      });
    }
  }
}

/* =========================================================================
   4. ROBOTICS & ENCLOSURES (268)
   ========================================================================= */
{
  const P = PACK.robots;
  const ROBOTS = ['boxy', 'round', 'tall', 'tank', 'spider', 'rover'];
  for (const [color, hex] of PAINTS.slice(0, 8)) {
    for (const kind of ROBOTS) {
      reg(P, `${color}_${kind}_robot`, () => {
        const paint = M('paint', hex), dark = M('metal', 0x2a2d33), eye = M('plastic', 0x7ee8ff), kids = [];
        if (kind === 'boxy' || kind === 'tall') {
          const h = kind === 'tall' ? 1.1 : 0.7;
          kids.push(part(rb(0.7, h, 0.5, 0.06), paint, 0, 0.5 + h / 2, 0), part(rb(0.46, 0.4, 0.4, 0.07), paint, 0, 0.5 + h + 0.25, 0), part(rb(0.34, 0.1, 0.05, 0.03), eye, 0, 0.5 + h + 0.28, 0.2));
          for (const s of [-1, 1]) kids.push(part(cyl(0.07, 0.07, 0.6, 12), dark, s * 0.45, 0.5 + h * 0.6, 0), part(cyl(0.08, 0.1, 0.5, 12), dark, s * 0.2, 0.25, 0), part(rb(0.2, 0.08, 0.34, 0.03), dark, s * 0.2, 0.04, 0.04));
        } else if (kind === 'round') {
          kids.push(part(new THREE.SphereGeometry(0.45, 28, 20), paint, 0, 0.55, 0), part(new THREE.SphereGeometry(0.3, 24, 16), paint, 0, 1.15, 0), part(rb(0.3, 0.07, 0.05, 0.03), eye, 0, 1.17, 0.27), part(cyl(0.02, 0.02, 0.25, 8), dark, 0, 1.55, 0), part(new THREE.SphereGeometry(0.05, 10, 8), M('paint', 0xc8283a), 0, 1.7, 0));
        } else if (kind === 'tank') {
          kids.push(part(rb(1.2, 0.35, 0.8, 0.07), paint, 0, 0.4, 0), part(rb(0.7, 0.3, 0.6, 0.08), paint, 0, 0.7, 0), part(cyl(0.05, 0.05, 0.8, 10), dark, 0.7, 0.75, 0, 0, 0, PI / 2));
          for (const s of [-1, 1]) kids.push(part(rb(1.4, 0.3, 0.22, 0.1), M('rubber', 0x1b1c1f), 0, 0.2, s * 0.5));
        } else if (kind === 'spider') {
          kids.push(part(new THREE.SphereGeometry(0.35, 20, 14), paint, 0, 0.6, 0), part(new THREE.SphereGeometry(0.22, 16, 12), paint, 0.35, 0.65, 0), part(rb(0.04, 0.1, 0.2, 0.02), eye, 0.5, 0.68, 0));
          for (let i = 0; i < 6; i++) { const t = (i / 6) * PI * 2 + 0.3, c = Math.cos(t), s = Math.sin(t); kids.push(rod(V(c * 0.3, 0.6, s * 0.3), V(c * 0.8, 0.9, s * 0.8), 0.03, dark), rod(V(c * 0.8, 0.9, s * 0.8), V(c * 1.15, 0.0, s * 1.15), 0.025, dark)); }
        } else {
          kids.push(part(rb(1.0, 0.3, 0.7, 0.07), paint, 0, 0.45, 0), part(cyl(0.04, 0.04, 0.5, 8), dark, -0.3, 0.85, 0), part(rb(0.2, 0.14, 0.3, 0.04), eye, -0.3, 1.12, 0), part(cyl(0.2, 0.2, 0.3, 14), paint, 0.3, 0.7, 0));
          for (const x of [-0.4, 0, 0.4]) for (const z of [-1, 1]) kids.push(part(cyl(0.2, 0.2, 0.14, 18), M('rubber', 0x1b1c1f), x, 0.2, z * 0.42, PI / 2, 0, 0));
        }
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 6)) {
    for (const joints of [2, 3, 4]) {
      for (const base of ['plate', 'pedestal']) {
        reg(P, `${color}_${joints}_joint_${base}_robot_arm`, () => {
          const paint = M('paint', hex), dark = M('metal', 0x2a2d33), kids = [];
          kids.push(base === 'plate' ? part(cyl(0.45, 0.5, 0.1, 28), dark, 0, 0.05, 0) : part(cyl(0.3, 0.4, 0.5, 28), dark, 0, 0.25, 0));
          let p = V(0, base === 'plate' ? 0.1 : 0.5, 0), ang = 0.5;
          kids.push(part(cyl(0.2, 0.2, 0.3, 24), paint, p.x, p.y + 0.15, p.z)); p = p.clone().add(V(0, 0.3, 0));
          for (let j = 0; j < joints; j++) {
            const len = 0.9 - j * 0.15, q = p.clone().add(V(Math.cos(ang) * len, Math.sin(ang) * len, 0));
            kids.push(part(new THREE.SphereGeometry(0.14 - j * 0.015, 18, 12), dark, p.x, p.y, p.z), rod(p, q, 0.09 - j * 0.012, paint, 16));
            p = q; ang -= 0.9;
          }
          kids.push(part(rb(0.06, 0.2, 0.06, 0.015), dark, p.x, p.y - 0.1, 0.06), part(rb(0.06, 0.2, 0.06, 0.015), dark, p.x, p.y - 0.1, -0.06));
          return group(kids);
        });
      }
    }
  }
  const BOXES = { tiny: [0.6, 0.3, 0.4], small: [0.8, 0.4, 0.55], flat: [1.2, 0.25, 0.8], medium: [1.0, 0.6, 0.7], tall: [0.7, 1.1, 0.6], wide: [1.6, 0.5, 0.8], large: [1.4, 0.9, 1.0], rack: [0.8, 1.6, 0.9] };
  for (const [cn, ch] of [['graphite', 0x3a3d44], ['white', 0xeeeeee], ['orange', 0xe8731c]]) {
    for (const [sn, [w, h, d]] of Object.entries(BOXES)) {
      for (const kind of ['plain', 'vented', 'display', 'handled']) {
        reg(P, `${cn}_${sn}_${kind}_enclosure`, () => {
          const shell = M('plastic', ch), dark = M('plastic', 0x16181c), kids = [part(rb(w, h, d, 0.05, 4), shell, 0, h / 2, 0)];
          if (kind === 'vented') for (let i = 0; i < 6; i++) kids.push(part(rb(w * 0.6, 0.015, 0.02, 0.005), dark, 0, h * 0.25 + i * (h * 0.09), d / 2 + 0.002));
          if (kind === 'display') kids.push(part(rb(w * 0.6, h * 0.4, 0.02, 0.01), M('glass', 0x0c2a3a), 0, h * 0.58, d / 2 + 0.005), part(cyl(0.03, 0.03, 0.03, 12), M('plastic', 0x2fd07a), -w * 0.35, h * 0.2, d / 2 + 0.01, PI / 2, 0, 0));
          if (kind === 'handled') for (const s of [-1, 1]) kids.push(rod(V(s * w * 0.35, h * 0.8, d / 2 + 0.01), V(s * w * 0.35, h * 0.8, d / 2 + 0.12), 0.02, dark), rod(V(s * w * 0.35, h * 0.8, d / 2 + 0.12), V(s * w * 0.35, h * 0.55, d / 2 + 0.12), 0.02, dark));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) kids.push(part(cyl(0.025, 0.025, 0.03, 8), dark, sx * (w / 2 - 0.06), -0.0, sz * (d / 2 - 0.06)));
          return group(kids);
        });
      }
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 6)) {
    for (const [sn, k] of [['micro', 0.7], ['standard', 1], ['heavy', 1.4]]) {
      reg(P, `${color}_${sn}_servo`, () => {
        const body = M('plastic', hex), dark = M('metal', 0x2a2d33);
        return group(part(rb(0.4 * k, 0.4 * k, 0.2 * k, 0.03), body, 0, 0.2 * k, 0), part(rb(0.7 * k, 0.04 * k, 0.2 * k, 0.01), body, 0, 0.3 * k, 0), part(cyl(0.07 * k, 0.07 * k, 0.1 * k, 16), dark, 0.1 * k, 0.45 * k, 0), part(rb(0.4 * k, 0.04 * k, 0.1 * k, 0.015), M('plastic', 0xf1f2f5), 0.28 * k, 0.5 * k, 0));
      });
    }
  }
  reg(P, 'black_mecanum_wheel', () => {                       // hub plus ten rollers set at 45 degrees around the rim
    const R = 0.5, y0 = R + 0.02, steel = M('metal', 0x8f949c), rubber = M('rubber', 0x1b1c1f), kids = [];
    kids.push(part(cyl(R * 0.62, R * 0.62, 0.34, 28), steel, 0, y0, 0, PI / 2, 0, 0), part(cyl(R * 0.2, R * 0.2, 0.46, 16), M('metal', 0x2a2d33), 0, y0, 0, PI / 2, 0, 0));
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * PI * 2, roller = part(new THREE.CapsuleGeometry(0.075, 0.2, 6, 12), rubber, Math.cos(t) * R * 0.9, y0 + Math.sin(t) * R * 0.9, 0);
      roller.quaternion.setFromUnitVectors(V(0, 1, 0), V(-Math.sin(t) * 0.7071, Math.cos(t) * 0.7071, 0.7071).normalize());
      kids.push(roller);
    }
    return group(kids);
  });
  for (const [tn, tr] of [['4', 0.4], ['5', 0.5], ['6', 0.6], ['8', 0.8], ['10', 1]]) {
    for (const tread of ['smooth', 'knobby']) {
      for (const [cn, ch] of [['black', 0x24262b], ['orange', 0xe8731c], ['grey', 0x8b8f98]]) {
        reg(P, `${cn}_${tread}_${tn}_inch_robot_wheel`, () => {
          const tire = M('rubber', ch), kids = [part(cyl(tr, tr, 0.4 * tr, 28), tire, 0, tr, 0, PI / 2, 0, 0), part(cyl(tr * 0.62, tr * 0.62, 0.43 * tr, 20), M('metal', 0xb9bec7), 0, tr, 0, PI / 2, 0, 0), part(cyl(tr * 0.12, tr * 0.12, 0.5 * tr, 12), M('metal', 0x2a2d33), 0, tr, 0, PI / 2, 0, 0)];
          if (tread === 'knobby') for (let i = 0; i < 16; i++) { const t = (i / 16) * PI * 2; kids.push(part(rb(0.4 * tr, 0.1 * tr, 0.16 * tr, 0.02), tire, 0, tr + Math.cos(t) * tr, Math.sin(t) * tr, t, 0, 0)); }
          return group(kids);
        });
      }
    }
  }
  for (const [cn, ch] of [['black', 0x24262b], ['olive', 0x5b6034], ['grey', 0x8b8f98]]) {
    for (const links of [6, 8, 10, 14]) {
      reg(P, `${cn}_${links}_link_tank_tread`, () => {
        const mat = M('rubber', ch), L = links * 0.12, kids = [];
        for (let i = 0; i < links; i++) kids.push(part(rb(0.1, 0.05, 0.4, 0.01), mat, -L / 2 + i * 0.12, 0.45, 0), part(rb(0.1, 0.05, 0.4, 0.01), mat, -L / 2 + i * 0.12, 0.05, 0));
        for (const s of [-1, 1]) kids.push(part(cyl(0.22, 0.22, 0.4, 20), M('metal', 0x8f949c), s * (L / 2), 0.25, 0, PI / 2, 0, 0));
        return group(kids);
      });
    }
  }
  for (const [cn, ch] of [['green', 0x1f7a3d], ['blue', 0x2a5fd0], ['black', 0x1b1c1f], ['red', 0xc8283a]]) {
    for (const [sn, w, d] of [['nano', 0.45, 0.2], ['uno', 0.68, 0.53], ['mega', 1.0, 0.53], ['mini', 0.35, 0.35], ['pro', 0.85, 0.6]]) {
      reg(P, `${cn}_${sn}_circuit_board`, () => {
        const kids = [part(rb(w, 0.03, d, 0.01), M('plastic', ch), 0, 0.04, 0)], r = rng(w * 100 + d * 10);
        for (let i = 0; i < 9; i++) kids.push(part(rb(0.06 + r() * 0.08, 0.04 + r() * 0.04, 0.05 + r() * 0.07, 0.008), M('plastic', 0x16181c), (r() - 0.5) * w * 0.8, 0.075, (r() - 0.5) * d * 0.7));
        kids.push(part(rb(0.12, 0.08, 0.14, 0.01), M('metal', 0xb9bec7), -w / 2 + 0.06, 0.1, 0));
        for (let i = 0; i < 8; i++) kids.push(part(rb(0.015, 0.05, 0.015, 0.003), M('chrome', 0xffd36b), -w * 0.4 + i * (w * 0.8 / 8), 0.09, d / 2 - 0.03));
        return group(kids);
      });
    }
  }
  for (const [cn, ch] of [['yellow', 0xf0c419], ['blue', 0x2a5fd0]]) {
    for (const cells of [2, 4, 6, 8]) {
      reg(P, `${cn}_${cells}_cell_battery_pack`, () => {
        const kids = [part(rb(0.2 + cells * 0.15, 0.3, 0.5, 0.05), M('plastic', ch), 0, 0.15, 0)];
        for (let i = 0; i < cells; i++) kids.push(part(cyl(0.05, 0.05, 0.04, 12), M('metal', 0xc9a24a), -0.05 * cells + i * 0.15, 0.32, 0));
        return group(kids);
      });
    }
  }
}

/* =========================================================================
   5. NATURE & CRYSTALS (313)
   ========================================================================= */
{
  const P = PACK.nature;
  const LEAVES = [['spring', 0x57b84a], ['deep', 0x2f7d3a], ['autumn', 0xd9792b]];
  for (const kind of ['pine', 'oak', 'palm', 'willow']) {
    for (const [sn, scale] of [['young', 0.7], ['mature', 1], ['tall', 1.35]]) {
      for (const [ln, lc] of LEAVES) {
        reg(P, `${ln}_${sn}_${kind}_tree`, () => {
          const bark = M('wood', kind === 'birch' ? 0xe6e1d6 : 0x5b3b27), leaf = M('leaf', kind === 'blossom' ? { spring: 0xf4a8c8, deep: 0xd6609a, autumn: 0xf6d6a0 }[ln] : lc), kids = [], h = 3 * scale;
          const trunk = (rr, hh, y) => part(cyl(rr * 0.7, rr, hh, 12), bark, 0, y + hh / 2, 0);
          if (kind === 'pine') { kids.push(trunk(0.16, h * 0.4, 0)); for (let i = 0; i < 5; i++) kids.push(part(new THREE.ConeGeometry(1.0 * scale * (1 - i * 0.17), h * 0.4, 14), leaf, 0, h * 0.3 + i * h * 0.17 + h * 0.2, 0)); }
          else if (kind === 'palm') { kids.push(part(new THREE.CylinderGeometry(0.1, 0.16, h * 1.3, 10), bark, 0.1, h * 0.65, 0, 0, 0, 0.12)); for (let i = 0; i < 7; i++) { const t = (i / 7) * PI * 2; kids.push(part(rb(1.5 * scale, 0.04, 0.3, 0.015), leaf, 0.25 + Math.cos(t) * 0.7 * scale, h * 1.3, Math.sin(t) * 0.7 * scale, 0, -t, -0.45)); } }
          else if (kind === 'willow') { kids.push(trunk(0.2, h * 0.5, 0)); kids.push(part(new THREE.SphereGeometry(1.0 * scale, 16, 12), leaf, 0, h * 0.7, 0)); for (let i = 0; i < 10; i++) { const t = (i / 10) * PI * 2; kids.push(part(rb(0.1, h * 0.55, 0.1, 0.03), leaf, Math.cos(t) * 0.95 * scale, h * 0.45, Math.sin(t) * 0.95 * scale)); } }
          else { kids.push(trunk(kind === 'birch' ? 0.12 : 0.2, h * 0.5, 0)); const r = rng(Math.floor(scale * 10) + lc % 97); for (let i = 0; i < 6; i++) kids.push(part(new THREE.IcosahedronGeometry((0.5 + r() * 0.35) * scale, 1), leaf, (r() - 0.5) * 1.2 * scale, h * 0.62 + r() * 0.6 * scale, (r() - 0.5) * 1.2 * scale)); }
          return group(kids);
        });
      }
    }
  }
  for (const [tn, tc] of [['granite', 0x8d9097], ['sandstone', 0xc7a77d], ['mossy', 0x6f7a5a]]) {
    for (let seed = 1; seed <= 24; seed++) {
      reg(P, `${tn}_boulder_${seed}`, () => {
        const g = new THREE.IcosahedronGeometry(0.7, 2), p = g.attributes.position, r = rng(seed * 31 + tc % 13);
        const ph = [r() * 6, r() * 6, r() * 6];
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.22 * Math.sin(x * 3 + ph[0]) * Math.sin(y * 2.6 + ph[1]) + 0.14 * Math.sin(z * 4.5 + ph[2]); p.setXYZ(i, x * k * (1 + (seed % 5) * 0.08), y * k * (0.6 + (seed % 3) * 0.12), z * k); }
        g.computeVertexNormals();
        return group(part(g, M('stone', tc), 0, 0.4, 0));
      });
    }
  }
  for (const [gn, gc] of GEMS) {
    for (const count of [3, 5, 8]) {
      reg(P, `${gn}_${count}_point_crystal_cluster`, () => {
        const mat = M('crystal', gc), r = rng(count * 13 + gc % 101), kids = [part(new THREE.IcosahedronGeometry(0.4, 0), M('stone', 0x4d535b), 0, 0.1, 0)];
        for (let i = 0; i < count; i++) { const h = 0.7 + r() * 1.1, t = (i / count) * PI * 2, lean = 0.15 + r() * 0.3; kids.push(part(cyl(0.13, 0.15, h, 6), mat, Math.cos(t) * 0.22, h / 2 + 0.1, Math.sin(t) * 0.22, Math.sin(t) * lean, 0, -Math.cos(t) * lean), part(new THREE.ConeGeometry(0.13, 0.28, 6), mat, Math.cos(t) * (0.22 + Math.cos(t) * lean * h * 0.5), h + 0.2, Math.sin(t) * (0.22 + Math.sin(t) * lean * h * 0.5), Math.sin(t) * lean, 0, -Math.cos(t) * lean)); }
        return group(kids);
      });
    }
    for (const h of [0.6, 1.0, 1.6]) {
      reg(P, `${gn}_${h === 0.6 ? 'short' : h === 1 ? 'medium' : 'tall'}_crystal_prism`, () => {
        const mat = M('crystal', gc);
        return group(part(cyl(0.22, 0.28, h, 6), mat, 0, h / 2, 0), part(new THREE.ConeGeometry(0.22, h * 0.35, 6), mat, 0, h + h * 0.175, 0));
      });
    }
  }
  const PLANTS = ['fern', 'succulent', 'snake_plant', 'bushy', 'trailing'];
  for (const [pn, pc, pk] of [['terracotta', 0xc0694a, 'ceramic'], ['white', 0xf1f2f5, 'ceramic'], ['black', 0x24262b, 'ceramic']]) {
    for (const kind of PLANTS) {
      for (const potShape of ['round', 'square', 'tall']) {
        reg(P, `${pn}_${potShape}_pot_${kind}`, () => {
          const pot = M(pk, pc), leaf = M('leaf', 0x3f9a45), kids = [], ph = potShape === 'tall' ? 0.6 : 0.4;
          kids.push(potShape === 'square' ? part(rb(0.46, ph, 0.46, 0.05), pot, 0, ph / 2, 0) : part(cyl(potShape === 'tall' ? 0.2 : 0.26, 0.18, ph, 24), pot, 0, ph / 2, 0), part(cyl(0.2, 0.2, 0.03, 20), M('stone', 0x3a2c20), 0, ph - 0.01, 0));
          const n = { fern: 12, succulent: 14, snake_plant: 7, bushy: 5, trailing: 9 }[kind], r = rng(n * 7 + ph * 10);
          for (let i = 0; i < n; i++) {
            const t = (i / n) * PI * 2, hgt = kind === 'snake_plant' ? 0.5 + r() * 0.4 : kind === 'succulent' ? 0.18 : 0.3 + r() * 0.3;
            if (kind === 'bushy') kids.push(part(new THREE.IcosahedronGeometry(0.16 + r() * 0.1, 1), leaf, (r() - 0.5) * 0.3, ph + 0.18 + r() * 0.25, (r() - 0.5) * 0.3));
            else if (kind === 'trailing') kids.push(part(rb(0.04, 0.5 + r() * 0.3, 0.07, 0.015), leaf, Math.cos(t) * 0.24, ph - 0.1 - r() * 0.1, Math.sin(t) * 0.24, 0, 0, 0));
            else kids.push(part(new THREE.ConeGeometry(kind === 'succulent' ? 0.07 : 0.06, hgt, 5), leaf, Math.cos(t) * 0.1, ph + hgt / 2, Math.sin(t) * 0.1, Math.sin(t) * 0.35, 0, -Math.cos(t) * 0.35));
          }
          return group(kids);
        });
      }
    }
  }
  for (const [color, hex] of [['red', 0xc8283a], ['orange', 0xe8731c], ['brown', 0x8a5a3a], ['white', 0xf1ece0], ['purple', 0x7b45c6], ['yellow', 0xf0c419], ['pink', 0xe56fb0], ['blue', 0x4a74c6]]) {
    for (const form of ['single', 'pair', 'cluster']) {
      reg(P, `${color}_cap_${form}_mushroom`, () => {
        const cap = M('plastic', hex), stem = M('plastic', 0xf1ece0), kids = [], n = { single: 1, pair: 2, cluster: 4 }[form], r = rng(n + hex % 17);
        for (let i = 0; i < n; i++) { const s = n === 1 ? 1 : 0.55 + r() * 0.5, x = (r() - 0.5) * 0.5 * (n > 1), z = (r() - 0.5) * 0.5 * (n > 1); kids.push(part(cyl(0.1 * s, 0.14 * s, 0.4 * s, 14), stem, x, 0.2 * s, z), part(new THREE.SphereGeometry(0.28 * s, 18, 10, 0, PI * 2, 0, PI / 2), cap, x, 0.4 * s, z)); }
        return group(kids);
      });
    }
  }
  for (const [color, hex] of [['red', 0xc8283a], ['yellow', 0xf0c419], ['pink', 0xe56fb0], ['white', 0xf1f2f5], ['purple', 0x7b45c6], ['orange', 0xe8731c]]) {
    for (const kind of ['daisy', 'tulip', 'rose', 'lily']) {
      reg(P, `${color}_${kind}_flower`, () => {
        const stem = M('leaf', 0x3f8a3c), petal = M('fabric', hex), kids = [part(cyl(0.012, 0.015, 0.6, 8), stem, 0, 0.3, 0), part(rb(0.2, 0.02, 0.06, 0.01), stem, 0.1, 0.2, 0, 0, 0, 0.5)];
        if (kind === 'tulip') kids.push(part(new THREE.SphereGeometry(0.09, 14, 10), petal, 0, 0.66, 0));
        else if (kind === 'rose') for (let i = 0; i < 4; i++) kids.push(part(new THREE.SphereGeometry(0.1 - i * 0.015, 12, 8), petal, 0, 0.66 + i * 0.01, 0));
        else for (let i = 0; i < (kind === 'daisy' ? 12 : 6); i++) { const t = (i / (kind === 'daisy' ? 12 : 6)) * PI * 2; kids.push(part(rb(0.14, 0.015, 0.045, 0.01), petal, Math.cos(t) * 0.09, 0.62, Math.sin(t) * 0.09, 0, -t, kind === 'lily' ? 0.5 : 0)); }
        if (kind === 'daisy') kids.push(part(new THREE.SphereGeometry(0.045, 10, 8), M('plastic', 0xf0c419), 0, 0.63, 0));
        return group(kids);
      });
    }
  }
  for (const form of ['saguaro', 'barrel', 'paddle', 'columnar', 'cluster']) {
    for (const pot of ['clay', 'sand']) {
      reg(P, `${pot}_pot_${form}_cactus`, () => {
        const g = M('leaf', 0x4f8a4a), kids = [part(cyl(0.22, 0.17, 0.28, 18), M('ceramic', pot === 'clay' ? 0xc0694a : 0xd8bb8e), 0, 0.14, 0)];
        if (form === 'saguaro') kids.push(part(new THREE.CapsuleGeometry(0.11, 0.7, 6, 14), g, 0, 0.7, 0), part(new THREE.CapsuleGeometry(0.06, 0.25, 4, 10), g, 0.2, 0.7, 0), part(new THREE.CapsuleGeometry(0.06, 0.3, 4, 10), g, -0.2, 0.62, 0));
        else if (form === 'barrel') kids.push(part(new THREE.SphereGeometry(0.26, 18, 14), g, 0, 0.5, 0));
        else if (form === 'paddle') for (let i = 0; i < 3; i++) { const pad = part(new THREE.SphereGeometry(0.2, 14, 10), g, (i - 1) * 0.16, 0.5 + i * 0.12, 0); pad.scale.set(1, 1.3, 0.25); kids.push(pad); }
        else if (form === 'columnar') kids.push(part(new THREE.CapsuleGeometry(0.12, 1.0, 6, 14), g, 0, 0.8, 0));
        else for (let i = 0; i < 5; i++) kids.push(part(new THREE.SphereGeometry(0.12, 12, 10), g, Math.cos(i * 1.3) * 0.12, 0.38 + (i % 2) * 0.05, Math.sin(i * 1.3) * 0.12));
        return group(kids);
      });
    }
  }
  for (const [tone, tc] of [['green', 0x3f8a3c], ['olive', 0x6d7140], ['blue', 0x2f6b64], ['berry', 0x6e2434]]) {
    for (const form of ['round', 'hedge', 'tall']) {
      reg(P, `${tone}_${form}_shrub`, () => {
        const leaf = M('leaf', tc), r = rng(tc % 37), kids = [];
        const n = form === 'hedge' ? 7 : 5;
        for (let i = 0; i < n; i++) kids.push(part(new THREE.IcosahedronGeometry(form === 'tall' ? 0.28 : 0.4, 1), leaf, form === 'hedge' ? (i - 3) * 0.4 : (r() - 0.5) * 0.5, form === 'tall' ? 0.3 + i * 0.28 : 0.38 + r() * 0.2, (r() - 0.5) * 0.4));
        return group(kids);
      });
    }
  }
}

/* =========================================================================
   6. EVERYDAY PROPS (301)
   ========================================================================= */
{
  const P = PACK.props;
  for (const [color, hex] of PAINTS) {
    for (const shape of ['cup', 'tall', 'stein']) {
      reg(P, `${color}_${shape}_coffee_mug`, () => {
        const m = M('ceramic', hex), h = shape === 'tall' ? 0.6 : 0.4, kids = [part(cyl(0.2, 0.17, h, 32), m, 0, h / 2, 0), part(cyl(0.17, 0.17, 0.02, 28), M('plastic', 0x4a2e1c), 0, h - 0.04, 0), part(new THREE.TorusGeometry(0.12, 0.03, 10, 20, PI), m, 0.2, h / 2, 0, 0, 0, -PI / 2)];
        if (shape === 'stein') kids.push(part(cyl(0.21, 0.21, 0.04, 32), M('metal', 0xb9bec7), 0, h, 0));
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 8)) {
    for (const shape of ['water', 'wine', 'flask']) {
      reg(P, `${color}_${shape}_bottle`, () => {
        const m = shape === 'flask' ? M('metal', hex) : M('glass', hex), cap = M('plastic', 0x24262b);
        const prof = shape === 'wine' ? [[0.001, 0], [0.16, 0], [0.16, 0.6], [0.1, 0.8], [0.05, 0.92], [0.05, 1.1]] : shape === 'water' ? [[0.001, 0], [0.14, 0], [0.14, 0.5], [0.1, 0.62], [0.06, 0.7], [0.06, 0.8]] : [[0.001, 0], [0.12, 0], [0.12, 0.7], [0.1, 0.78], [0.08, 0.8]];
        return group(part(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 28), m), part(cyl(0.065, 0.065, 0.1, 14), cap, 0, prof[prof.length - 1][1] + 0.04, 0));
      });
    }
  }
  const VASES = { bulb: [[0.001, 0], [0.15, 0], [0.3, 0.3], [0.12, 0.65], [0.1, 0.8], [0.14, 0.88]], slim: [[0.001, 0], [0.12, 0], [0.14, 0.5], [0.08, 0.95], [0.12, 1.0]], urn: [[0.001, 0], [0.12, 0], [0.28, 0.25], [0.3, 0.45], [0.16, 0.7], [0.12, 0.8], [0.2, 0.86]], cylinder: [[0.001, 0], [0.2, 0], [0.2, 0.8]], amphora: [[0.001, 0], [0.1, 0], [0.26, 0.35], [0.2, 0.6], [0.09, 0.78], [0.12, 0.9]] };
  for (const [color, hex] of PAINTS.slice(0, 8)) {
    for (const [shape, prof] of Object.entries(VASES)) {
      reg(P, `${color}_${shape}_vase`, () => group(part(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 32), M('ceramic', hex), 0, 0, 0)));
    }
  }
  for (const [color, hex] of PAINTS) {
    for (const [tn, t] of [['thin', 0.05], ['medium', 0.09], ['thick', 0.15], ['atlas', 0.22]]) {
      reg(P, `${color}_${tn}_hardcover_book`, () => group(part(rb(0.5, t, 0.36, 0.01), M('leather', hex), 0, t / 2, 0), part(rb(0.46, t * 0.8, 0.34, 0.004), M('fabric', 0xf1ece0), 0.02, t / 2, 0), part(rb(0.02, t * 0.9, 0.36, 0.005), M('metal', 0xc9a24a), -0.25, t / 2, 0)));
    }
  }
  for (const n of [2, 3, 5]) {
    for (const [wn, order] of [['warm', [0, 1, 2, 3, 4]], ['cool', [5, 6, 4, 7, 3]], ['mixed', [9, 2, 5, 0, 10]], ['dark', [10, 6, 1, 7, 4]]]) {
      reg(P, `${wn}_${n}_book_stack`, () => {
        const kids = []; let y = 0; const r = rng(n * 5 + order[0]);
        for (let i = 0; i < n; i++) { const t = 0.06 + r() * 0.1; kids.push(part(rb(0.5 - i * 0.03, t, 0.36 - i * 0.02, 0.01), M('leather', PAINTS[order[i % order.length]][1]), (r() - 0.5) * 0.05, y + t / 2, 0, 0, (r() - 0.5) * 0.3, 0)); y += t; }
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 6)) {
    for (const [shape, face] of [['round', 0], ['square', 1]]) {
      reg(P, `${color}_${shape}_wall_clock`, () => {
        const kids = [face ? part(rb(0.8, 0.8, 0.07, 0.04), M('plastic', hex), 0, 0.5, 0) : part(cyl(0.4, 0.4, 0.07, 40), M('plastic', hex), 0, 0.5, 0, PI / 2, 0, 0), face ? part(rb(0.68, 0.68, 0.02, 0.01), M('plastic', 0xf8f6ee), 0, 0.5, 0.04) : part(cyl(0.34, 0.34, 0.02, 40), M('plastic', 0xf8f6ee), 0, 0.5, 0.04, PI / 2, 0, 0)];
        for (let i = 0; i < 12; i++) { const t = (i / 12) * PI * 2; kids.push(part(rb(0.02, i % 3 ? 0.05 : 0.09, 0.01, 0.003), M('plastic', 0x24262b), Math.sin(t) * 0.28, 0.5 + Math.cos(t) * 0.28, 0.055, 0, 0, -t)); }
        kids.push(part(rb(0.025, 0.2, 0.01, 0.004), M('plastic', 0x24262b), 0, 0.58, 0.06), part(rb(0.02, 0.28, 0.01, 0.004), M('plastic', 0x24262b), 0.08, 0.52, 0.065, 0, 0, -1.2));
        return group(kids);
      });
    }
  }
  for (const [fn, fc] of FABRICS) {
    for (const shape of ['square', 'round', 'bolster']) {
      reg(P, `${fn}_${shape}_cushion_pillow`, () => {
        const m = M('fabric', fc);
        const g = shape === 'square' ? cushion(0.5, 0.14, 0.5, 0.06, 0.07, fc) : shape === 'bolster' ? new THREE.CapsuleGeometry(0.11, 0.5, 8, 16) : puff(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 32, 6), 0.05, 2);
        if (shape === 'bolster') g.rotateZ(PI / 2);
        return group(part(g, m, 0, shape === 'bolster' ? 0.12 : 0.08, 0), part(new THREE.SphereGeometry(0.02, 8, 6), M('fabric', 0x24262b), 0, 0.16, 0));
      });
    }
  }
  for (const [wn, wc] of WOODS.slice(0, 3)) {
    for (const [sn, s] of [['small', 0.6], ['medium', 0.9], ['large', 1.2], ['pallet', 1.0]]) {
      reg(P, `${wn}_${sn}_wooden_crate`, () => {
        const m = M('wood', wc), kids = [];
        if (sn === 'pallet') { for (let i = 0; i < 3; i++) kids.push(part(rb(1.2, 0.1, 0.12, 0.01), m, 0, 0.05, -0.4 + i * 0.4)); for (let i = 0; i < 6; i++) kids.push(part(rb(0.14, 0.03, 1.0, 0.008), m, -0.5 + i * 0.2, 0.115, 0)); return group(kids); }
        kids.push(part(rb(s, 0.04, s, 0.01), m, 0, 0.02, 0));
        for (const [px, pz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let i = 0; i < 3; i++) kids.push(part(rb(px ? 0.04 : s, 0.12 * s, pz ? 0.04 : s, 0.01), m, px * s / 2, 0.15 * s + i * 0.15 * s, pz * s / 2));
        return group(kids);
      });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 6)) {
    reg(P, `${color}_metal_bucket`, () => group(part(new THREE.CylinderGeometry(0.28, 0.2, 0.4, 28, 1, true), M('metal', hex), 0, 0.2, 0), part(cyl(0.2, 0.2, 0.02, 28), M('metal', hex), 0, 0.01, 0), part(new THREE.TorusGeometry(0.28, 0.012, 8, 24, PI), M('metal', 0x8f949c), 0, 0.4, 0)));
    for (const [sn, k] of [['pocket', 0.6], ['pack', 1]]) {
      reg(P, `${color}_${sn}_canvas_backpack`, () => group(part(cushion(0.34 * k, 0.5 * k, 0.2 * k, 0.07, 0.03, k * 3), M('fabric', hex), 0, 0.3 * k, 0), part(cushion(0.22 * k, 0.2 * k, 0.1 * k, 0.04, 0.02, 1), M('fabric', hex), 0, 0.16 * k, 0.13 * k), part(rb(0.04 * k, 0.4 * k, 0.02, 0.008), M('leather', 0x3a2c20), 0.1 * k, 0.32 * k, 0.11 * k), part(rb(0.04 * k, 0.4 * k, 0.02, 0.008), M('leather', 0x3a2c20), -0.1 * k, 0.32 * k, 0.11 * k)));
    }
    reg(P, `${color}_garden_umbrella`, () => group(part(cyl(0.02, 0.02, 2.2, 8), M('metal', 0x8f949c), 0, 1.1, 0), part(new THREE.ConeGeometry(1.2, 0.5, 12, 1, true), M('fabric', hex), 0, 2.15, 0), part(cyl(0.3, 0.3, 0.08, 18), M('stone', 0x6a6e76), 0, 0.04, 0)));
    reg(P, `${color}_camping_lantern`, () => group(part(cyl(0.16, 0.18, 0.08, 18), M('metal', hex), 0, 0.04, 0), part(cyl(0.14, 0.14, 0.38, 18), M('glass', 0xffe9a8), 0, 0.27, 0), part(cyl(0.18, 0.14, 0.08, 18), M('metal', hex), 0, 0.5, 0), part(new THREE.TorusGeometry(0.1, 0.012, 8, 18, PI), M('metal', 0x2a2d33), 0, 0.54, 0)));
  }
  for (const [color, hex] of PAINTS) {
    for (const [sn, r] of [['small', 0.14], ['standard', 0.22], ['large', 0.4]]) {
      reg(P, `${color}_${sn}_play_ball`, () => group(part(new THREE.SphereGeometry(r, 28, 20), M('plastic', hex), 0, r, 0), part(new THREE.TorusGeometry(r, r * 0.02, 6, 28), M('plastic', 0xf1f2f5), 0, r, 0, PI / 2, 0, 0)));
    }
  }
  for (const [mn, mc, mk] of [['gold', 0xe6b43a, 'metal'], ['silver', 0xd5dae2, 'chrome'], ['bronze', 0xa8693a, 'metal'], ['crystal', 0xb7e3ff, 'crystal']]) {
    reg(P, `${mn}_winners_trophy`, () => { const m = M(mk, mc); return group(part(rb(0.4, 0.12, 0.4, 0.02), M('wood', 0x2b2420), 0, 0.06, 0), part(cyl(0.05, 0.08, 0.3, 14), m, 0, 0.27, 0), part(new THREE.LatheGeometry([[0.001, 0], [0.1, 0.05], [0.2, 0.35], [0.22, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), 24), m, 0, 0.42, 0), part(new THREE.TorusGeometry(0.1, 0.015, 8, 14, PI), m, 0.22, 0.65, 0, 0, 0, -PI / 2), part(new THREE.TorusGeometry(0.1, 0.015, 8, 14, PI), m, -0.22, 0.65, 0, 0, 0, PI / 2)); });
    reg(P, `${mn}_desk_globe`, () => { const base = M(mk, mc); return group(part(cyl(0.22, 0.25, 0.04, 24), base, 0, 0.02, 0), part(cyl(0.02, 0.02, 0.3, 8), base, 0, 0.19, 0), part(new THREE.SphereGeometry(0.28, 28, 20), M('plastic', 0x2f7a9a), 0, 0.5, 0), part(new THREE.SphereGeometry(0.281, 12, 8, 0, 2.4, 0.9, 1.4), M('plastic', 0x4a9a52), 0, 0.5, 0), part(new THREE.TorusGeometry(0.31, 0.012, 8, 36), base, 0, 0.5, 0, 0.4, 0, 0)); });
  }
  for (const [wn, wc] of WOODS.slice(0, 3)) {
    for (const [mn, mc] of [['brass', 0xc9a24a], ['iron', 0x3a3d44]]) {
      reg(P, `${wn}_${mn}_bound_treasure_chest`, () => { const w = M('wood', wc), m = M('metal', mc); return group(part(rb(0.9, 0.45, 0.55, 0.03), w, 0, 0.225, 0), part(cyl(0.275, 0.275, 0.9, 20, 1, false, 0, PI), w, 0, 0.45, 0, 0, 0, PI / 2), part(rb(0.1, 0.48, 0.58, 0.01), m, -0.3, 0.24, 0), part(rb(0.1, 0.48, 0.58, 0.01), m, 0.3, 0.24, 0), part(rb(0.08, 0.14, 0.04, 0.01), M('metal', 0xc9a24a), 0, 0.42, 0.29)); });
    }
  }
  for (const [color, hex] of PAINTS.slice(0, 6)) {
    for (const kind of ['oil']) {
      reg(P, `${color}_${kind}_barrel`, () => group(part(cyl(0.3, 0.3, 0.9, 28), kind === 'oil' ? M('metal', hex) : M('wood', 0x8a4a33), 0, 0.45, 0), ...[0.15, 0.45, 0.75].map((y) => part(new THREE.TorusGeometry(0.305, 0.015, 6, 28), M('metal', 0x5b5f66), 0, y, 0, PI / 2, 0, 0))));
    }
  }
}

/* ------------------------------------------------------------- the API */

export function buildProcedural(id) {
  const build = registry.get(id) ?? registry.get(alias.get(id) ?? family(id)) ?? registry.get(LEGACY[family(id)] ?? LEGACY[id.replace(/^[a-z]+_/, '')]);       // found by name, never by position in a list
  if (!build) throw new Error(`No built-in model called ${id}.`);
  const model = build();
  model.updateMatrixWorld(true);
  return model;
}

export const packs = [...byPack.entries()].map(([label, files]) => ({ label, base: 'proc:', files }));
export const total = registry.size;
