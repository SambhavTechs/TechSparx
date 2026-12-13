// Scapes: switchable surroundings for the build. Each one swaps the ground, sky, light,
// fog and drifting particles around the models without touching them: the middle of
// every scape is a flat, level pad at floor height, so models stay exactly where they are.
//
// Scapes show up in the left panel's search and in their own Scapes tab, like models.
// Everything is made in the browser (scapekit.js), and the old scape is thrown away
// completely (geometry, textures, instance buffers) when another is chosen.

import * as THREE from 'three';
import * as K from './scapekit.js';

const { PAD, GROUND_Y, rise, fbm, noise2, ridge, smooth, rng } = K;
const SIZE = 1024;           // ground textures are 1024 x 1024, tiled
const TAU = Math.PI * 2;
const FOG = 0.4;             // all fog is kept light: the far edge fades, the build stays crisp

/* ============================================================ textures */

const col = (o, rgb, k = 1) => { o.r = rgb[0] * k; o.g = rgb[1] * k; o.b = rgb[2] * k; };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function sandMaps({ base, ripples = 26, glints = 0.0012, seed = 1, rough = 0.9 }) {
  const warp = K.tileNoise(SIZE, 5, seed), warp2 = K.tileNoise(SIZE, 13, seed + 1);
  const grain = K.tileNoise(SIZE, 340, seed + 2), blotch = K.tileNoise(SIZE, 9, seed + 3);
  const r = rng(seed * 99);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const ph = y / SIZE * ripples + (warp[i] - 0.5) * 3 + (warp2[i] - 0.5) * 0.8;
    const t = ph - Math.floor(ph);
    const crest = t < 0.72 ? t / 0.72 : (1 - t) / 0.28;      // ripples: gentle on the windward side, steep behind
    const glint = r() < glints ? 1 : 0;                        // quartz grains that sparkle in the sun
    o.h = crest * 0.5 + grain[i] * 0.25 + glint * 0.6;
    col(o, base, 0.9 + (blotch[i] - 0.5) * 0.18 + (grain[i] - 0.5) * 0.14 + crest * 0.06);
    if (glint) { o.r += 0.25; o.g += 0.25; o.b += 0.25; }
    o.rough = rough - glint * 0.78 + (grain[i] - 0.5) * 0.08;
  }, { bump: 6 });
}

function snowMaps() {
  const grain = K.tileNoise(SIZE, 260, 11), soft = K.tileNoise(SIZE, 24, 12), warp = K.tileNoise(SIZE, 6, 13);
  const r = rng(77);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const ph = y / SIZE * 12 + (warp[i] - 0.5) * 2.5;
    const wave = Math.sin(ph * TAU) * 0.5 + 0.5;
    const sparkle = r() < 0.0025 ? 1 : 0;                       // ice crystals catching the light
    o.h = wave * 0.25 + soft[i] * 0.4 + grain[i] * 0.2 + sparkle * 0.7;
    col(o, [0.9, 0.93, 0.98], 0.97 + (soft[i] - 0.5) * 0.06 - (1 - wave) * 0.03);
    o.rough = 0.72 - sparkle * 0.67 + (grain[i] - 0.5) * 0.1;
  }, { bump: 5 });
}

function mossSoilMaps(lift = 0) {      // lift: more moss, less bare soil
  const blotch = K.tileNoise(SIZE, 10, 21), fine = K.tileNoise(SIZE, 300, 22), mid = K.tileNoise(SIZE, 60, 23);
  const cells = K.tileCells(SIZE, 900, 24);
  const soil = [0.3, 0.22, 0.14], moss = [0.22, 0.33, 0.1], mossLight = [0.36, 0.46, 0.16];
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const m = smooth(0.35 - lift, 0.6 - lift, blotch[i] + (mid[i] - 0.5) * 0.4);
    const tuft = fine[i];
    let c = mixc(soil, mixc(moss, mossLight, tuft), m);
    let h = m * 0.4 + tuft * m * 0.5 + mid[i] * 0.2;
    const pebble = cells.id[i] > 0.82 && cells.f1[i] < 0.22 ? 1 - cells.f1[i] / 0.22 : 0;
    if (pebble) { c = mixc(c, [0.52, 0.5, 0.46], Math.min(1, pebble * 3)); h += pebble * 0.6; }
    col(o, c, 0.9 + (fine[i] - 0.5) * 0.2);
    o.h = h;
    o.rough = 0.9 - pebble * 0.25;
  }, { bump: 5 });
}

function forestFloorMaps(mossy = true) {
  const blotch = K.tileNoise(SIZE, 8, 31), fine = K.tileNoise(SIZE, 260, 32), cells = K.tileCells(SIZE, 700, 33);
  const needle = new Float32Array(SIZE * SIZE), needleTone = new Float32Array(SIZE * SIZE);
  const r = rng(34);
  for (let n = 0; n < 9000; n++) {                           // fallen pine needles
    let x = r() * SIZE, y = r() * SIZE;
    const a = r() * TAU, len = 10 + r() * 16, tone = r();
    for (let s = 0; s < len; s++) {
      const xi = ((Math.round(x + Math.cos(a) * s) % SIZE) + SIZE) % SIZE, yi = ((Math.round(y + Math.sin(a) * s) % SIZE) + SIZE) % SIZE;
      needle[yi * SIZE + xi] = 1; needleTone[yi * SIZE + xi] = tone;
    }
  }
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const moss = mossy ? smooth(0.45, 0.7, blotch[i]) : 0;
    const leaf = cells.id[i] > 0.86 && cells.f1[i] < 0.3 ? 1 : 0;
    let c = mixc([0.16, 0.12, 0.08], [0.17, 0.27, 0.08], moss);
    let h = fine[i] * 0.3 + moss * 0.3;
    if (leaf && !moss) { c = mixc([0.34, 0.22, 0.11], [0.46, 0.3, 0.14], cells.id[i]); h += 0.3 * (1 - cells.f1[i] / 0.3); }
    if (needle[i] && moss < 0.6) { c = mixc([0.38, 0.24, 0.12], [0.52, 0.36, 0.18], needleTone[i]); h += 0.45; }
    col(o, c, 0.9 + (fine[i] - 0.5) * 0.2);
    o.h = h;
    o.rough = 0.92 - leaf * 0.1;
  }, { bump: 5 });
}

function gravelMaps() {
  const cells = K.tileCells(SIZE, 2600, 41), fine = K.tileNoise(SIZE, 300, 42);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const stone = Math.max(0, 1 - cells.f1[i] / 0.6);
    const gap = smooth(0, 0.18, cells.f2[i] - cells.f1[i]);
    col(o, [0.84, 0.83, 0.8], (0.82 + cells.id[i] * 0.16) * (0.7 + gap * 0.3) + (fine[i] - 0.5) * 0.05);
    o.h = Math.sqrt(stone) * 0.7 * gap;
    o.rough = 0.78 + (fine[i] - 0.5) * 0.1;
  }, { bump: 4 });
}

function cobbleMaps() {
  const cells = K.tileCells(SIZE, 150, 51, 0.7), fine = K.tileNoise(SIZE, 220, 52), mossN = K.tileNoise(SIZE, 14, 53);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const edge = cells.f2[i] - cells.f1[i];
    const stone = smooth(0.02, 0.22, edge);
    const crevice = 1 - smooth(0.0, 0.06, edge);
    const tone = cells.id[i];
    let c = mixc([0.42, 0.39, 0.35], [0.58, 0.54, 0.48], tone);
    c = mixc(c, [0.2, 0.17, 0.14], crevice);
    const moss = crevice * smooth(0.45, 0.65, mossN[i]);      // moss grows in the gaps
    c = mixc(c, [0.2, 0.3, 0.1], moss);
    col(o, c, 0.92 + (fine[i] - 0.5) * 0.16);
    o.h = Math.sqrt(stone) * 0.9 + (fine[i] - 0.5) * 0.08;
    o.rough = 0.75 + crevice * 0.2 - stone * 0.1;
  }, { bump: 5 });
}

function dirtMaps() {
  const blotch = K.tileNoise(SIZE, 9, 61), fine = K.tileNoise(SIZE, 280, 62), grass = K.tileNoise(SIZE, 40, 63);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const g = smooth(0.5, 0.7, grass[i] + (blotch[i] - 0.5) * 0.5);
    col(o, mixc([0.36, 0.27, 0.18], [0.26, 0.33, 0.14], g), 0.9 + (fine[i] - 0.5) * 0.22);
    o.h = fine[i] * 0.4 + g * 0.3;
    o.rough = 0.93;
  }, { bump: 4 });
}

function asphaltMaps() {
  const fine = K.tileNoise(SIZE, 420, 71), mid = K.tileNoise(SIZE, 50, 72), blotch = K.tileNoise(SIZE, 7, 73);
  const cells = K.tileCells(SIZE, 40, 74, 0.95);
  const r = rng(75);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const stone = r() < 0.02 ? 0.5 + r() * 0.5 : 0;            // bits of light aggregate
    const crack = (1 - smooth(0.0, 0.012, cells.f2[i] - cells.f1[i])) * smooth(0.55, 0.7, blotch[i]);
    col(o, [0.12, 0.12, 0.13], 0.85 + (fine[i] - 0.5) * 0.4 + (mid[i] - 0.5) * 0.2 + stone * 0.8 - crack * 0.5);
    o.h = fine[i] * 0.5 + stone * 0.3 - crack * 0.8;
    o.rough = 0.65 + (mid[i] - 0.5) * 0.12 + crack * 0.2;
  }, { bump: 4 });
}

function paverMaps() {
  const fine = K.tileNoise(SIZE, 260, 81), mid = K.tileNoise(SIZE, 30, 82);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const v = y / SIZE * 8, row = Math.floor(v);
    const u = x / SIZE * 4 + (row % 2) * 0.5;
    const fu = u - Math.floor(u), fv = v - row;
    const joint = Math.min(fu, 1 - fu, (fv) / 2, (1 - fv) / 2);
    const slab = smooth(0.0, 0.03, joint);
    const tone = (Math.sin(Math.floor(u) * 12.9898 + row * 78.233) * 43758.5453) % 1;
    col(o, [0.4, 0.4, 0.42], (0.88 + Math.abs(tone) * 0.18) * (0.45 + slab * 0.55) + (fine[i] - 0.5) * 0.1);
    o.h = slab * 0.8 + fine[i] * 0.1;
    o.rough = 0.7 + (mid[i] - 0.5) * 0.15;
  }, { bump: 5 });
}

function concreteMaps() {
  const fine = K.tileNoise(SIZE, 380, 91), cloud = K.tileNoise(SIZE, 12, 92), oil = K.tileNoise(SIZE, 6, 93);
  const scuff = K.tileNoise(SIZE, 90, 94, 6);
  const r = rng(95);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const u = x / SIZE, v = y / SIZE;
    const joint = (u < 0.003 || u > 0.997 || v < 0.003 || v > 0.997) ? 1 : 0;   // expansion joints
    const stain = smooth(0.72, 0.85, oil[i]);
    const speck = r() < 0.03 ? r() * 0.3 : 0;
    col(o, [0.56, 0.56, 0.55], 0.88 + (cloud[i] - 0.5) * 0.18 + (fine[i] - 0.5) * 0.08 - stain * 0.3 - joint * 0.55 + speck);
    o.h = fine[i] * 0.15 - joint * 1.2;
    o.rough = 0.3 + (cloud[i] - 0.5) * 0.1 - stain * 0.1 + smooth(0.6, 0.8, scuff[i]) * 0.25 + joint * 0.4;
  }, { bump: 3 });
}

function travertineMaps() {
  const veins = K.tileNoise(SIZE, 4, 101, 40), fine = K.tileNoise(SIZE, 300, 102), pores = K.tileNoise(SIZE, 70, 103, 7);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const u = x / SIZE * 2, v = y / SIZE * 4, cu = Math.floor(u), cv = Math.floor(v);
    const fu = u - cu, fv = v - cv;
    const grout = 1 - smooth(0.0, 0.008, Math.min(fu, 1 - fu, fv * 0.5, (1 - fv) * 0.5));
    const tone = Math.abs(Math.sin(cu * 91.7 + cv * 47.3) * 43758.5) % 1;
    const pit = smooth(0.1, 0.03, pores[i]);
    let c = mixc([0.8, 0.72, 0.6], [0.88, 0.81, 0.7], tone);
    c = mixc(c, [0.7, 0.6, 0.48], Math.max(0, (veins[i] - 0.5) * 0.45 + 0.1));
    c = mixc(c, [0.45, 0.39, 0.32], pit * 0.35 + grout * 0.8);
    col(o, c, 0.96 + (fine[i] - 0.5) * 0.06);
    o.h = -pit * 0.25 - grout * 0.8 + fine[i] * 0.05;
    o.rough = 0.42 + pit * 0.35 + grout * 0.3;
  }, { bump: 4 });
}

function marsMaps() {
  const fine = K.tileNoise(SIZE, 320, 111), mid = K.tileNoise(SIZE, 40, 112), blotch = K.tileNoise(SIZE, 8, 113);
  const cells = K.tileCells(SIZE, 1200, 114);
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const pebble = cells.id[i] > 0.78 && cells.f1[i] < 0.25 ? 1 - cells.f1[i] / 0.25 : 0;
    let c = mixc([0.55, 0.26, 0.14], [0.72, 0.4, 0.22], blotch[i]);
    c = mixc(c, [0.3, 0.18, 0.13], pebble * 0.8);
    col(o, c, 0.9 + (fine[i] - 0.5) * 0.22 + (mid[i] - 0.5) * 0.1);
    o.h = fine[i] * 0.3 + mid[i] * 0.3 + pebble * 0.6;
    o.rough = 0.93 - pebble * 0.15;
  }, { bump: 5 });
}

function regolithMaps() {
  const fine = K.tileNoise(SIZE, 420, 121), mid = K.tileNoise(SIZE, 50, 122), cells = K.tileCells(SIZE, 1800, 123);
  const height = new Float32Array(SIZE * SIZE);
  const r = rng(124);
  for (let n = 0; n < 260; n++) {                            // tiny impact craters
    const cx = r() * SIZE, cy = r() * SIZE, rad = 3 + r() * r() * 26;
    const reach = Math.ceil(rad * 1.6);
    for (let j = -reach; j <= reach; j++) for (let k = -reach; k <= reach; k++) {
      const d = Math.hypot(j, k) / rad;
      if (d > 1.6) continue;
      const x = ((Math.floor(cx) + k) % SIZE + SIZE) % SIZE, y = ((Math.floor(cy) + j) % SIZE + SIZE) % SIZE;
      height[y * SIZE + x] += d < 1 ? (d * d - 1) * 0.7 : Math.exp(-((d - 1) ** 2) * 14) * 0.25;
    }
  }
  return K.paintMaps(SIZE, (i, x, y, o) => {
    const gravel = cells.id[i] > 0.7 && cells.f1[i] < 0.2 ? 1 - cells.f1[i] / 0.2 : 0;
    col(o, [0.43, 0.42, 0.41], 0.88 + (fine[i] - 0.5) * 0.25 + (mid[i] - 0.5) * 0.12 + gravel * 0.15 - Math.min(0, height[i]) * -0.1);
    o.h = height[i] + fine[i] * 0.25 + gravel * 0.5;
    o.rough = 0.95;
  }, { bump: 5 });
}

function barkMaps() {
  const ridges = K.tileNoise(256, 24, 131, 3), fine = K.tileNoise(256, 90, 132);
  const size = 256;
  return K.paintMaps(size, (i, x, y, o) => {
    const g = Math.abs(ridges[i] - 0.5) * 2;
    col(o, [0.3, 0.23, 0.17], 0.7 + g * 0.4 + (fine[i] - 0.5) * 0.2);
    o.h = g + fine[i] * 0.2;
    o.rough = 0.9;
  }, { bump: 8 });
}

/* ========================================================== shared bits */

// Glass, water, light shafts and particles: left out of the ambient-occlusion pass, so they
// do not cast dark smudges on what is behind them.
const seeThrough = (o) => [o.material].flat().some((m) => m && (m.depthWrite === false || m.transmission > 0));

// A random spot in a ring around the middle.
const ringSpot = (r, min, max) => {
  const a = r() * TAU, d = Math.sqrt(min * min + r() * (max * max - min * min));
  return { x: Math.cos(a) * d, z: Math.sin(a) * d, a, d };
};

function rocksMaterial(color, rough = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, vertexColors: false });
}

// Boulders with a lighter cap (frost, moss or dust) on the parts that face up.
function cappedRock(seed, base, cap, capAmount = 0.45) {
  const g = K.rockGeometry(seed);
  const n = g.attributes.normal, colors = new Float32Array(n.count * 3);
  const a = new THREE.Color(base), b = new THREE.Color(cap), c = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const t = smooth(1 - capAmount, 1 - capAmount + 0.25, n.getY(i) + noise2(i * 0.37, seed) * 0.08);
    c.copy(a).lerp(b, t);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function boulders(ctx, { count, min, max, size = [0.4, 2.5], geometry, material, shadows = true, sink = 0.2 }) {
  return ctx.add(K.scatter(geometry, material, count, (i, r) => {
    const p = ringSpot(r, min, max);
    const s = size[0] + Math.pow(r(), 2.2) * (size[1] - size[0]);
    return { x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) - s * sink, s, sy: s * (0.6 + r() * 0.5) / s, rx: (r() - 0.5) * 0.4, rz: (r() - 0.5) * 0.4 };
  }, { shadows }));
}

function pineParts() {
  const trunk = new THREE.CylinderGeometry(0.018, 0.03, 1, 12, 1).translate(0, 0.5, 0);
  const cones = [];
  for (let k = 0; k < 7; k++) {
    const rad = 0.2 * (1 - k * 0.12), y = 0.2 + k * 0.115;
    const cone = new THREE.ConeGeometry(rad, 0.24, 11, 3).translate(0, y + 0.12, 0).rotateY(k * 0.7);
    K.tinted(cone, new THREE.Color(0x1f3a22).lerp(new THREE.Color(0x2f5530), k / 7));
    cones.push(cone);
  }
  return { trunk, foliage: K.mergeParts(cones) };
}

function roundTreeParts() {
  const trunk = new THREE.CylinderGeometry(0.03, 0.05, 0.5, 8).translate(0, 0.25, 0);
  const blobs = [];
  const r = rng(5);
  for (let k = 0; k < 6; k++) {
    const b = new THREE.IcosahedronGeometry(0.22 + r() * 0.1, 2).translate((r() - 0.5) * 0.3, 0.55 + r() * 0.3, (r() - 0.5) * 0.3);
    K.tinted(b, new THREE.Color(0x3d6b2a).lerp(new THREE.Color(0x5f8a35), r()));
    blobs.push(b);
  }
  return { trunk, foliage: K.mergeParts(blobs) };
}

// A tree or tower standing between the camera and the build would fill the screen, so any
// one in the line of sight is shrunk away until the view moves past it.
// mesh.userData.trees: { place: [{ x, z, y: base, s: height, w: spread }], full, hidden }
// Lets towers step aside too.
function canStepAside(mesh, towers) {
  const place = towers.map((t) => ({ x: t.x, z: t.z, y: t.y ?? 0, s: t.sy, w: Math.max(t.sx, t.sz) * 0.75 + 4 }));
  mesh.userData.trees = { place, full: mesh.instanceMatrix.array.slice(), hidden: new Uint8Array(towers.length) };
}
function clearView(mesh, eye, target) {
  const { place, full, hidden } = mesh.userData.trees;
  const dx = eye.x - target.x, dz = eye.z - target.z;
  const len2 = dx * dx + dz * dz || 1;
  let changed = false;
  for (let i = 0; i < place.length; i++) {
    const tree = place[i];
    const t = ((tree.x - target.x) * dx + (tree.z - target.z) * dz) / len2;   // 0 at the build, 1 at the camera
    const aside = Math.hypot(tree.x - target.x - dx * t, tree.z - target.z - dz * t);
    const sight = target.y + (eye.y - target.y) * t;                            // how high the view passes there
    const reach = tree.w ?? tree.s * 0.25 + 4;                                  // how far it spreads sideways
    const hide = t > 0.15 && t < 1.3 && aside < reach && sight < tree.y + tree.s * 1.15 + 3 ? 1 : 0;
    if (hide === hidden[i]) continue;
    hidden[i] = hide;
    for (let k = i * 16; k < i * 16 + 16; k++) mesh.instanceMatrix.array[k] = hide && k % 16 < 12 ? 0 : full[k];
    changed = true;
  }
  if (changed) mesh.instanceMatrix.needsUpdate = true;
}

function forestOf(ctx, parts, { count, min, max, height = [10, 18], trunkMaterial, shadows = false, sway = 0.004 }) {
  const place = [];
  const r = rng(count + 99);
  for (let i = 0; i < count; i++) {
    const p = ringSpot(r, min, max);
    place.push({ x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) - 0.2, s: height[0] + r() * (height[1] - height[0]), ry: r() * TAU });
  }
  const trunk = trunkMaterial ?? new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.92 });
  const leaves = K.swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), ctx.time, sway);
  for (const [geometry, material] of [[parts.trunk, trunk], [parts.foliage, leaves]]) {
    const mesh = ctx.add(K.scatter(geometry, material, count, (i) => place[i], { shadows }));
    mesh.userData.trees = { place, full: mesh.instanceMatrix.array.slice(), hidden: new Uint8Array(count) };
  }
}

function grassBlade() {
  // A tapering, slightly curved blade, 1 unit tall.
  const pts = [], idx = [];
  const segs = 4;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, w = 0.035 * (1 - t * 0.92), bend = t * t * 0.18;
    pts.push(-w, t, bend, w, t, bend);
  }
  for (let s = 0; s < segs; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function glowMaterial(color, strength = 3) {
  return new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: strength, roughness: 0.6 });
}

function pointLight(ctx, color, intensity, distance, at) {
  const l = new THREE.PointLight(color, intensity, distance, 2);
  l.position.set(...at);
  ctx.add(l);
  return l;
}

/* ============================================================== scapes */
// Each build(ctx) adds its meshes with ctx.add and returns the light and air for it.

const v3 = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

function desert(ctx) {
  const dir = v3(8, 3.2, -6);
  const height = (x, z) => {
    const d = Math.hypot(x, z);
    const w = (x * 0.8 + z * 0.6) / 22 + fbm(x * 0.025, z * 0.025, 3) * 1.4;
    const t = w - Math.floor(w);
    const dune = t < 0.78 ? smooth(0, 1, t / 0.78) : smooth(0, 1, (1 - t) / 0.22);   // long windward slope, steep slip face
    const amp = (0.6 + fbm(x * 0.012 + 3, z * 0.012, 3) * 0.8) * (1 + d / 70);
    return rise(x, z) * (dune * 4.5 * amp + fbm(x * 0.03, z * 0.03, 4) * 2 + 0.8);
  };
  const maps = K.repeatMaps(sandMaps({ base: [0.88, 0.7, 0.47], ripples: 30, glints: 0.0016 }), 60);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9) }),
    vertexColor: (x, z, h, c) => c.setRGB(1, 0.98, 0.95).multiplyScalar(0.92 + smooth(0, 8, h) * 0.12 + fbm(x * 0.05, z * 0.05, 2) * 0.06),
  }));
  boulders(ctx, { count: 36, min: 22, max: 110, size: [0.5, 4], geometry: cappedRock(3, 0x9a6a46, 0xd9b07c, 0.35), material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }) });
  // dry scrub: wiry little bushes
  const twigs = [];
  for (let k = 0; k < 14; k++) {
    const a = k / 14 * TAU, tilt = 0.4 + (k % 3) * 0.2;
    twigs.push(K.tinted(new THREE.ConeGeometry(0.03, 1, 4).translate(0, 0.5, 0).rotateZ(tilt).rotateY(a), k % 2 ? 0x7a6a3c : 0x5d5a32));
  }
  const scrub = K.mergeParts(twigs);
  ctx.add(K.scatter(scrub, K.swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), ctx.time, 0.05), 160, (i, r) => {
    const p = ringSpot(r, PAD + 1, 70);
    return { x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) - 0.05, s: 0.4 + r() * 0.6 };
  }));
  ctx.add(K.particles({ count: 900, color: 0xe2c08d, size: 0.05, opacity: 0.45, motion: 'swirl', wind: [1.2, 0.4], height: 10 }, ctx.time));
  return {
    sun: { dir, color: 0xffb36b, intensity: 3.3 }, fill: { sky: 0xffd2a1, ground: 0xb07a4a, intensity: 0.55 }, rim: { color: 0xffc89a, intensity: 0.6 },
    sky: { top: 0x5f88c2, horizon: 0xf6c48a, bottom: 0xc7965d, sunColor: 0xffc27a, glow: 0.7, haze: 0.25 },
    fog: { color: 0xe6c39a, density: 0.0022 }, env: 0.8, exposure: 1.0,
  };
}

function arctic(ctx) {
  const dir = v3(6, 5.5, 8);
  const height = (x, z) => {
    const d = Math.hypot(x, z);
    return rise(x, z) * (ridge(x * 0.03, z * 0.03, 4) * 9 + fbm(x * 0.012, z * 0.012, 4) * 6 + 1.5 + Math.max(0, d - 60) * 0.25);
  };
  const maps = K.repeatMaps(snowMaps(), 50);
  ctx.ground(K.terrain({
    height,
    material: K.groundMaterial(maps, { roughness: 1, wetRough: 0.05, wetDark: 0.82, sheen: { sheen: 0.7, sheenColor: new THREE.Color(0xa8d4ff), sheenRoughness: 0.4 } }),
    // hollows look faintly blue, like light scattered inside the snow
    vertexColor: (x, z, h, c) => c.setRGB(0.86, 0.92, 1).lerp(new THREE.Color(1, 1, 1), smooth(0, 6, h) * 0.7 + 0.3),
    wet: (x, z) => smooth(0.6, 0.68, fbm(x * 0.05 + 7, z * 0.05, 3) * 0.5 + 0.5),     // icy crust patches
  }));
  boulders(ctx, { count: 40, min: 22, max: 100, size: [0.5, 3.5], geometry: cappedRock(7, 0x3c434d, 0xf1f5fb, 0.55), material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }) });
  ctx.add(K.particles({ count: 1500, color: 0xffffff, size: 0.07, opacity: 0.9, motion: 'fall', shape: 'flake', wind: [0.3, 0.1], height: 16 }, ctx.time));
  return {
    sun: { dir, color: 0xfff4e6, intensity: 2.6 }, fill: { sky: 0xcfe3ff, ground: 0xa9bfd6, intensity: 0.75 }, rim: { color: 0xbcd7ff, intensity: 0.8 },
    sky: { top: 0x7aa2d6, horizon: 0xe3eefa, bottom: 0xdfe8f2, sunColor: 0xfff7ea, glow: 0.4, haze: 0.3 },
    fog: { color: 0xdde8f3, density: 0.0032 }, env: 0.9, exposure: 0.92,
  };
}

function grassland(ctx) {
  const dir = v3(7, 8, 5);
  const height = (x, z) => rise(x, z) * (fbm(x * 0.015, z * 0.015, 4) * 9 + fbm(x * 0.06, z * 0.06, 3) * 1.2 + 2.5 + Math.max(0, Math.hypot(x, z) - 70) * 0.12);
  // Thick moss, with patches of bare earth placed across the world (not in the tile, so
  // the pattern never repeats).
  const maps = K.repeatMaps(mossSoilMaps(0.45), 60);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1, second: K.repeatMaps(dirtMaps(), 60) }),
    mix: (x, z) => smooth(0.12, 0.32, fbm(x * 0.09 + 4, z * 0.09, 3) + noise2(x * 0.4, z * 0.4) * 0.12),
    vertexColor: (x, z, h, c) => c.setRGB(1, 1, 1).multiplyScalar(0.85 + fbm(x * 0.04, z * 0.04, 3) * 0.25),
  }));
  // Thousands of grass blades, thick at the edge of the pad and out across the fields.
  const blades = K.swaying(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, side: THREE.DoubleSide }), ctx.time, 0.22);
  ctx.add(K.scatter(grassBlade(), blades, 18000, (i, r) => {
    const p = ringSpot(r, PAD + 0.3, 64);
    if (r() > 1.15 - p.d / 40) return null;                  // thinning towards the pad
    const g = 0.75 + r() * 0.35;
    return { x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) - 0.02, s: 0.35 + r() * 0.55, sx: 1.4, rx: (r() - 0.5) * 0.3,
      color: new THREE.Color(0.22 * g, 0.42 * g, 0.12 * g).lerp(new THREE.Color(0.55, 0.55, 0.22), r() * r() * 0.6) };
  }));
  const petals = [0xfff36b, 0xffffff, 0xc58bff, 0xff8fb8, 0xffb24d];
  ctx.add(K.scatter(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 1400, (i, r) => {
    const p = ringSpot(r, PAD + 0.6, 55);
    return { x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) + 0.25 + r() * 0.3, s: 0.6 + r() * 0.8, sy: 0.6, color: petals[Math.floor(r() * petals.length)] };
  }));
  boulders(ctx, { count: 260, min: PAD + 0.5, max: 40, size: [0.05, 0.25], geometry: K.rockGeometry(11, 0.25, 2), material: rocksMaterial(0x77736a), shadows: false, sink: 0.4 });
  forestOf(ctx, roundTreeParts(), { count: 60, min: 55, max: 115, height: [7, 13] });
  ctx.add(K.particles({ count: 500, color: 0xfff0b0, size: 0.045, opacity: 0.7, motion: 'drift', additive: true, height: 8 }, ctx.time));
  return {
    sun: { dir, color: 0xffe2b0, intensity: 3.0 }, fill: { sky: 0xbfdcff, ground: 0x5b6b3a, intensity: 0.6 }, rim: { color: 0xfff0d0, intensity: 0.5 },
    sky: { top: 0x5a92d8, horizon: 0xcfe4f2, bottom: 0x7b8f5a, sunColor: 0xfff0c8, glow: 0.45, haze: 0.2 },
    fog: { color: 0xcfe0ea, density: 0.0025 }, env: 0.85, exposure: 1.0,
  };
}

function beach(ctx) {
  const dir = v3(5, 11, 7);
  const WATER = -1.1;
  const height = (x, z) => {
    const slope = z > 0 ? z * 0.05 + fbm(x * 0.04, z * 0.04, 3) * 2.2 : z * 0.09 + fbm(x * 0.03, z * 0.03, 3) * 0.6;
    return rise(x, z) * slope;
  };
  const maps = K.repeatMaps(sandMaps({ base: [0.9, 0.8, 0.62], ripples: 22, glints: 0.0009, seed: 5 }), 60);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1, wetRough: 0.12, wetDark: 0.55 }),
    wet: (x, z, h) => smooth(-0.35, -0.85, h),                 // dark glossy wet sand near the water
  }));
  // The sea: gentle waves, see-through near the shore, with foam where it meets the sand.
  const sea = new THREE.PlaneGeometry(400, 220, 220, 120).rotateX(-Math.PI / 2).translate(0, 0, -128);
  const p = sea.attributes.position, depth = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) depth[i] = WATER - height(p.getX(i), p.getZ(i));
  sea.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
  const water = new THREE.MeshPhysicalMaterial({ color: 0x1f8a92, roughness: 0.05, metalness: 0, transmission: 0.6, thickness: 2.5, ior: 1.33, attenuationColor: new THREE.Color(0x1d7480), attenuationDistance: 5, clearcoat: 1, clearcoatRoughness: 0.05 });
  water.customProgramCacheKey = () => 'sea';
  water.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aDepth; varying float vDepth; varying vec3 vSeaPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float w = sin(transformed.z * 0.35 + uTime * 1.3) * 0.12 + sin(transformed.x * 0.21 - uTime * 0.9) * 0.08 + sin((transformed.x + transformed.z) * 0.6 + uTime * 2.1) * 0.035;
        transformed.y += w * smoothstep(0.0, 1.5, aDepth);
        vDepth = aDepth; vSeaPos = transformed;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; varying float vDepth; varying vec3 vSeaPos;\nfloat seaHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float band = sin(vDepth * 9.0 - uTime * 1.6 + sin(vSeaPos.x * 0.3) * 1.5) * 0.5 + 0.5;
        float foam = smoothstep(0.55, 0.0, vDepth) * (0.55 + band * 0.45) + smoothstep(0.9, 0.2, vDepth) * smoothstep(0.82, 0.95, band) * 0.6;
        foam *= 0.75 + seaHash(floor(vSeaPos.xz * 7.0)) * 0.25;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.95), clamp(foam, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.2, 0.32), smoothstep(1.0, 9.0, vDepth));`)
      .replace('#include <transmission_fragment>', `#include <transmission_fragment>
        material.transmission *= 1.0 - clamp(foam, 0.0, 1.0);`);
  };
  const seaMesh = new THREE.Mesh(sea, water);
  seaMesh.position.y = WATER;
  seaMesh.receiveShadow = true;
  ctx.add(seaMesh);
  // shells and driftwood along the tide line
  const shell = new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.45, 0.75);
  ctx.add(K.scatter(shell, new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6 }), 220, (i, r) => {
    const x = (r() - 0.5) * 70, z = -PAD - 1 - r() * 10;
    if (Math.hypot(x, z) < PAD + 0.5) return null;
    return { x, z, y: ctx.groundAt(x, z) - 0.01, s: 0.06 + r() * 0.09, color: [0xf4e3d7, 0xf2c6b5, 0xe8d8c3, 0xd9a48f][Math.floor(r() * 4)] };
  }));
  const log = new THREE.CylinderGeometry(0.12, 0.18, 3, 10, 12).rotateZ(Math.PI / 2);
  const lp = log.attributes.position;
  for (let i = 0; i < lp.count; i++) lp.setY(i, lp.getY(i) + Math.sin(lp.getX(i) * 1.1) * 0.15 + noise2(lp.getX(i) * 3, lp.getZ(i) * 3) * 0.03);
  log.computeVertexNormals();
  ctx.add(K.scatter(log, new THREE.MeshStandardMaterial({ color: 0x8d7f6e, roughness: 0.95 }), 9, (i, r) => {
    const x = (r() - 0.5) * 60, z = -PAD - 2 - r() * 6;
    return { x, z, y: ctx.groundAt(x, z) + 0.08, s: 0.7 + r() * 0.8 };
  }, { shadows: true }));
  // palms behind the beach
  const palmTrunk = new THREE.CylinderGeometry(0.012, 0.022, 1, 10, 8).translate(0, 0.5, 0);
  const pt = palmTrunk.attributes.position;
  for (let i = 0; i < pt.count; i++) pt.setX(i, pt.getX(i) + Math.pow(pt.getY(i), 2) * 0.12);
  palmTrunk.computeVertexNormals();
  const fronds = [];
  for (let k = 0; k < 9; k++) {
    const leaf = new THREE.PlaneGeometry(0.34, 0.06, 8, 1).translate(0.17, 0, 0);
    const lp2 = leaf.attributes.position;
    leaf.rotateX(-Math.PI / 2);                                // lie flat, then droop towards the tip
    for (let i = 0; i < lp2.count; i++) lp2.setY(i, -Math.pow(lp2.getX(i), 2) * 1.3);
    leaf.rotateY(k / 9 * TAU).translate(0.12, 1, 0);     // on top of the leaning trunk
    fronds.push(K.tinted(leaf, k % 2 ? 0x3d7a2e : 0x2f6a28));
  }
  const palms = { trunk: palmTrunk, foliage: K.mergeParts(fronds) };
  palms.foliage.computeVertexNormals();
  forestOf(ctx, palms, { count: 14, min: 26, max: 60, height: [7, 11], trunkMaterial: new THREE.MeshStandardMaterial({ color: 0x7a6650, roughness: 0.9 }) });
  ctx.add(K.particles({ count: 260, color: 0xfff6e6, size: 0.04, opacity: 0.35, motion: 'drift', additive: true, height: 6 }, ctx.time));
  return {
    sun: { dir, color: 0xfff1dc, intensity: 3.2 }, fill: { sky: 0xa9d8ff, ground: 0xd9c39a, intensity: 0.7 }, rim: { color: 0xd6f0ff, intensity: 0.6 },
    sky: { top: 0x3a8de0, horizon: 0xbfe6ff, bottom: 0x2a7f99, sunColor: 0xfff6e0, glow: 0.4, haze: 0.25 },
    fog: { color: 0xcfeaf5, density: 0.0016 }, env: 1.0, exposure: 0.88,
  };
}

function forest(ctx) {
  const dir = v3(4, 10, -3);
  const height = (x, z) => rise(x, z) * (fbm(x * 0.02, z * 0.02, 4) * 5 + fbm(x * 0.08, z * 0.08, 2) * 0.6 + 1);
  // needles and leaves, with moss in patches placed across the world rather than in the tile
  const maps = K.repeatMaps(forestFloorMaps(false), 55);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1, second: K.repeatMaps(mossSoilMaps(0.45), 55) }),
    mix: (x, z) => smooth(-0.05, 0.2, fbm(x * 0.07 + 9, z * 0.07, 3) + noise2(x * 0.5, z * 0.5) * 0.12),
  }));
  const bark = K.repeatMaps(barkMaps(), 1);
  bark.map.repeat.set(2, 10); bark.normalMap.repeat.set(2, 10); bark.roughnessMap.repeat.set(2, 10);
  forestOf(ctx, pineParts(), { count: 150, min: 23, max: 100, height: [14, 24], trunkMaterial: new THREE.MeshStandardMaterial({ ...bark, roughness: 1 }), shadows: true });
  // ferns: fronds spreading from the middle
  const fronds = [];
  for (let k = 0; k < 8; k++) {
    const f = new THREE.PlaneGeometry(0.16, 1, 2, 8).translate(0, 0.5, 0);
    const fp = f.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const t = fp.getY(i);
      fp.setX(i, fp.getX(i) * Math.max(0.12, Math.sin(t * Math.PI) * 1.6 * (1 + 0.4 * Math.sin(t * 40))));   // leaflets along the stem
      fp.setZ(i, t * t * 0.55);
    }
    f.rotateX(-0.5).rotateY(k / 8 * TAU);
    fronds.push(K.tinted(f, k % 2 ? 0x3b6a26 : 0x2f5c20));
  }
  const fern = K.mergeParts(fronds);
  fern.computeVertexNormals();
  ctx.add(K.scatter(fern, K.swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), ctx.time, 0.08), 420, (i, r) => {
    const p = ringSpot(r, PAD + 0.8, 50);
    return { x: p.x, z: p.z, y: ctx.groundAt(p.x, p.z) - 0.05, s: 0.6 + r() * 0.9 };
  }));
  boulders(ctx, { count: 30, min: 20, max: 70, size: [0.4, 2.2], geometry: cappedRock(13, 0x5a5a54, 0x3f5e22, 0.55), material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }) });
  // god rays slanting down through the mist
  const r = rng(17);
  for (let k = 0; k < 7; k++) {
    const shaft = K.lightShaft(0xfff1c9, 46, 3 + r() * 3, 0.015 + r() * 0.015);
    const p = ringSpot(r, 6, 34);
    shaft.position.set(p.x + dir.x * 24, 24, p.z + dir.z * 24);
    shaft.lookAt(p.x, 0, p.z);
    shaft.rotateX(Math.PI / 2);
    ctx.add(shaft);
  }
  ctx.add(K.particles({ count: 260, color: 0xd8ff9a, size: 0.05, opacity: 0.9, motion: 'rise', shape: 'glow', additive: true, height: 7 }, ctx.time));
  ctx.add(K.particles({ count: 400, color: 0xfff6dc, size: 0.03, opacity: 0.4, motion: 'drift', additive: true, height: 12 }, ctx.time));
  return {
    sun: { dir, color: 0xfff0d0, intensity: 2.4 }, fill: { sky: 0x9fb8a0, ground: 0x3a3020, intensity: 0.55 }, rim: { color: 0xd8f0c8, intensity: 0.4 },
    sky: { top: 0x8aa39c, horizon: 0xb9c7bd, bottom: 0x58614f, sunColor: 0xfff4d8, glow: 0.5, haze: 0.15 },
    fog: { color: 0x9fb0a3, density: 0.0065 }, env: 0.7, exposure: 1.0,
  };
}

function zen(ctx) {
  const dir = v3(5, 10, 4);
  const stones = [];
  const r = rng(23);
  const rockSpots = [[22, -6, 2.2], [24, -9, 1.3], [-23, 4, 1.8], [-6, -24, 2.5], [-9, -22.5, 1.2], [8, 24, 1.6], [-20, 18, 1.4]];
  for (const [x, z, s] of rockSpots) stones.push(new THREE.Vector3(x, z, s * 0.9 + 0.6));
  const height = (x, z) => { const d = Math.hypot(x, z); return smooth(46, 60, d) * (fbm(x * 0.02, z * 0.02, 4) * 8 + 6); };
  const maps = K.repeatMaps(gravelMaps(), 70);
  const moss = K.repeatMaps(mossSoilMaps(), 60);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1, rake: { stones }, second: moss }),
    mix: (x, z) => smooth(45, 47, Math.hypot(x, z)),           // gravel inside the garden wall, moss beyond
  }));
  const rockGeo = cappedRock(29, 0x6b6a64, 0x4f6b2a, 0.5);
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  ctx.add(K.scatter(rockGeo, rockMat, rockSpots.length, (i) => {
    const [x, z, s] = rockSpots[i];
    return { x, z, y: -s * 0.25, s, sy: s * 0.7 / s };
  }, { shadows: true }));
  // stone lanterns (toro) with a warm light inside
  const stone = (g) => K.tinted(g, 0x8c8a83);
  const toro = K.mergeParts([
    stone(new THREE.CylinderGeometry(0.55, 0.65, 0.3, 6).translate(0, 0.15, 0)),
    stone(new THREE.CylinderGeometry(0.16, 0.2, 1.4, 12).translate(0, 1.0, 0)),
    stone(new THREE.CylinderGeometry(0.5, 0.42, 0.22, 6).translate(0, 1.8, 0)),
    stone(new THREE.BoxGeometry(0.62, 0.55, 0.62).translate(0, 2.2, 0)),
    stone(new THREE.ConeGeometry(0.85, 0.55, 6).translate(0, 2.75, 0)),
    stone(new THREE.SphereGeometry(0.14, 12, 8).translate(0, 3.1, 0)),
  ]);
  const lanternSpots = [[-14, -21], [19, -15], [-21, 12], [14, 20]];
  ctx.add(K.scatter(toro, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), 4, (i) => ({ x: lanternSpots[i][0], z: lanternSpots[i][1], ry: i })));
  ctx.add(K.scatter(new THREE.BoxGeometry(0.66, 0.32, 0.4), glowMaterial(0xffb46b, 4), 8, (i) => ({ x: lanternSpots[i >> 1][0], z: lanternSpots[i >> 1][1], y: 2.2, ry: i >> 1 + (i & 1) * Math.PI / 2 })));
  for (const [x, z] of lanternSpots) pointLight(ctx, 0xffb46b, 6, 9, [x, 2.2, z]);
  // a wooden deck along one side
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.6 });
  ctx.add(K.scatter(new THREE.BoxGeometry(0.3, 0.08, 4), wood, 140, (i) => ({ x: -21 + i * 0.31, z: -29, y: 0.42, ry: 0 }), { shadows: true }));
  ctx.add(K.scatter(new THREE.BoxGeometry(0.2, 0.42, 0.2), wood, 16, (i) => ({ x: -21 + (i >> 1) * 6, z: -29 + ((i & 1) ? 1.8 : -1.8), y: 0.2, ry: 0 })));
  // the garden wall, white plaster with a dark tiled top
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(45.5, 45.5, 2.4, 160, 1, true), new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.95, side: THREE.DoubleSide }));
  wall.position.y = 1.2;
  wall.receiveShadow = true;
  ctx.add(wall);
  const cap = new THREE.Mesh(new THREE.TorusGeometry(45.5, 0.35, 8, 200).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2d2f33, roughness: 0.6 }));
  cap.position.y = 2.45;
  ctx.add(cap);
  // cherry trees in bloom, beyond the wall
  const blossom = [];
  for (let k = 0; k < 14; k++) blossom.push(K.tinted(new THREE.IcosahedronGeometry(0.16 + r() * 0.08, 2).translate((r() - 0.5) * 0.7, 0.7 + r() * 0.35, (r() - 0.5) * 0.7), r() > 0.5 ? 0xf7b8cf : 0xfbd1e0));
  forestOf(ctx, { trunk: new THREE.CylinderGeometry(0.035, 0.06, 0.8, 8).translate(0, 0.4, 0), foliage: K.mergeParts(blossom) },
    { count: 26, min: 49, max: 80, height: [6, 9], trunkMaterial: new THREE.MeshStandardMaterial({ color: 0x3b2a24, roughness: 0.9 }) });
  ctx.add(K.particles({ count: 280, colors: [0xf7b8cf, 0xfbd1e0, 0xffe6ef], size: 0.09, opacity: 0.95, motion: 'fall', shape: 'petal', wind: [0.4, 0.15], height: 12, speed: 0.6 }, ctx.time));
  return {
    sun: { dir, color: 0xfff3e6, intensity: 2.3 }, fill: { sky: 0xdde8f5, ground: 0x9a9a8a, intensity: 0.8 }, rim: { color: 0xffe9f0, intensity: 0.5 },
    sky: { top: 0x8db2dc, horizon: 0xe8eef2, bottom: 0x9aa08a, sunColor: 0xfff6ea, glow: 0.35, haze: 0.25 },
    fog: { color: 0xe6ece9, density: 0.0025 }, env: 0.9, exposure: 1.0,
  };
}

function village(ctx) {
  const dir = v3(-8, 2.4, -5);
  const paths = [0.3, 2.4, 4.4].map((a) => [Math.cos(a), Math.sin(a)]);
  const pathDist = (x, z) => Math.min(...paths.map(([cx, cz]) => { const t = Math.max(0, x * cx + z * cz); return Math.hypot(x - cx * t, z - cz * t); }));
  const height = (x, z) => rise(x, z) * (fbm(x * 0.02, z * 0.02, 4) * 3 + 0.4) * smooth(2.5, 6, pathDist(x, z)) + smooth(55, 90, Math.hypot(x, z)) * fbm(x * 0.03, z * 0.03, 3) * 12;
  const cobble = K.repeatMaps(cobbleMaps(), 55);
  const dirt = K.repeatMaps(dirtMaps(), 55);
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(cobble, { roughness: 1, second: dirt }),
    mix: (x, z) => Math.hypot(x, z) < PAD + 1 ? 0 : smooth(2.2, 3.2, pathDist(x, z)),   // cobbles on the square and the lanes
  }));
  // cottages: timber and plaster or stone, with warm windows
  const r = rng(31);
  const houses = [], windows = [];
  for (let k = 0; k < 9; k++) {
    const a = k / 9 * TAU + 0.15, d = 27 + r() * 14;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (pathDist(x, z) < 6) continue;
    const w = 4.5 + r() * 2.5, h = 3 + r() * 1.2, dp = 4 + r() * 1.5;
    const wallColor = [0xe6dcc6, 0xd8cbb0, 0x9a948a, 0xc9b79a][Math.floor(r() * 4)];
    const roofColor = [0x6b3a2a, 0x4a3f3a, 0x8a6a3a][Math.floor(r() * 3)];
    const roof = new THREE.BufferGeometry();
    const hw = w / 2 + 0.35, hd = dp / 2 + 0.35, rh = 2.2;
    roof.setAttribute('position', new THREE.Float32BufferAttribute([
      -hw, 0, -hd, hw, 0, -hd, hw, rh, 0, -hw, 0, -hd, hw, rh, 0, -hw, rh, 0,
      -hw, 0, hd, -hw, rh, 0, hw, rh, 0, -hw, 0, hd, hw, rh, 0, hw, 0, hd,
      -hw + 0.35, 0, -hd + 0.35, -hw + 0.35, rh - 0.2, 0, -hw + 0.35, 0, hd - 0.35,
      hw - 0.35, 0, -hd + 0.35, hw - 0.35, 0, hd - 0.35, hw - 0.35, rh - 0.2, 0,
    ], 3));
    roof.computeVertexNormals();
    const parts = [
      K.tinted(new THREE.BoxGeometry(w, h, dp).translate(0, h / 2, 0), wallColor),
      K.tinted(roof.translate(0, h, 0), roofColor),
      K.tinted(new THREE.BoxGeometry(0.7, 1.6, 0.7).translate(w * 0.25, h + 1.8, -dp * 0.15), 0x6d5f55),
      K.tinted(new THREE.BoxGeometry(1, 2, 0.12).translate(0, 1, dp / 2 + 0.03), 0x3d2a1e),
    ];
    for (const bx of [-w / 2 + 0.1, w / 2 - 0.1]) parts.push(K.tinted(new THREE.BoxGeometry(0.22, h, 0.22).translate(bx, h / 2, dp / 2), 0x3f2c20));
    parts.push(K.tinted(new THREE.BoxGeometry(w, 0.22, 0.22).translate(0, h * 0.55, dp / 2 + 0.02), 0x3f2c20));
    const house = K.mergeParts(parts).rotateY(-a - Math.PI / 2).translate(x, ctx.groundAt(x, z), z);
    houses.push(house);
    for (const wx of [-w * 0.3, w * 0.3]) {
      windows.push(new THREE.BoxGeometry(0.8, 0.9, 0.1).translate(wx, h * 0.55 - 0.7, dp / 2 + 0.04).rotateY(-a - Math.PI / 2).translate(x, ctx.groundAt(x, z), z));
    }
  }
  const cottageMesh = new THREE.Mesh(K.mergeParts(houses), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
  cottageMesh.castShadow = cottageMesh.receiveShadow = true;
  ctx.add(cottageMesh);
  ctx.add(new THREE.Mesh(K.mergeParts(windows), glowMaterial(0xffa94d, 3.5)));
  // fences along the lanes
  const posts = [], rails = [];
  for (const [cx, cz] of paths) for (const side of [-1, 1]) for (let t = PAD + 3; t < 48; t += 2.4) {
    const x = cx * t - cz * side * 3.4, z = cz * t + cx * side * 3.4;
    posts.push({ x, z, y: ctx.groundAt(x, z), ry: Math.atan2(cx, cz) });
    rails.push({ x: x + cx * 1.2, z: z + cz * 1.2, y: ctx.groundAt(x, z) + 0.75, ry: Math.atan2(cx, cz) });
  }
  const fenceWood = new THREE.MeshStandardMaterial({ color: 0x6a5038, roughness: 0.9 });
  ctx.add(K.scatter(new THREE.BoxGeometry(0.16, 1.1, 0.16).translate(0, 0.55, 0), fenceWood, posts.length, (i) => posts[i], { shadows: true }));
  ctx.add(K.scatter(new THREE.BoxGeometry(0.08, 0.12, 2.4), fenceWood, rails.length, (i) => rails[i]));
  // lantern posts with a warm glow
  const lampSpots = [];
  for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + 0.5; lampSpots.push([Math.cos(a) * (PAD + 1.2), Math.sin(a) * (PAD + 1.2)]); }
  const iron = new THREE.MeshStandardMaterial({ color: 0x23211f, roughness: 0.5, metalness: 0.6 });
  ctx.add(K.scatter(new THREE.CylinderGeometry(0.07, 0.1, 3, 10).translate(0, 1.5, 0), iron, 6, (i) => ({ x: lampSpots[i][0], z: lampSpots[i][1] }), { shadows: true }));
  ctx.add(K.scatter(new THREE.BoxGeometry(0.4, 0.5, 0.4), glowMaterial(0xffb15e, 5), 6, (i) => ({ x: lampSpots[i][0], z: lampSpots[i][1], y: 3.2 })));
  for (const [x, z] of lampSpots) pointLight(ctx, 0xffb15e, 9, 13, [x, 3.1, z]);
  forestOf(ctx, roundTreeParts(), { count: 50, min: 50, max: 110, height: [7, 12] });
  ctx.add(K.particles({ count: 160, color: 0xffd27a, size: 0.05, opacity: 0.9, motion: 'rise', shape: 'glow', additive: true, height: 6 }, ctx.time));
  return {
    sun: { dir, color: 0xff9a5c, intensity: 1.7 }, fill: { sky: 0x7070a8, ground: 0x3b2f2a, intensity: 0.6 }, rim: { color: 0x9fb4ff, intensity: 0.7 },
    sky: { top: 0x26305e, horizon: 0xf0a070, bottom: 0x3b3346, sunColor: 0xff9a5c, glow: 0.9, haze: 0.3, stars: 0.3 },
    fog: { color: 0x6b5f78, density: 0.004 }, env: 0.6, exposure: 1.0,
  };
}

function nightCity(ctx) {
  const dir = v3(-4, 10, -6);
  const ROAD_IN = PAD + 2.5, ROAD_OUT = PAD + 12;
  const asphalt = K.repeatMaps(asphaltMaps(), 60);
  const pavers = K.repeatMaps(paverMaps(), 60);
  ctx.ground(K.terrain({
    size: 300, segments: 260, height: () => 0,
    material: K.groundMaterial(asphalt, { roughness: 1, wetRough: 0.08, wetDark: 0.5, second: pavers }),
    mix: (x, z) => { const d = Math.hypot(x, z); return d < ROAD_IN || d > ROAD_OUT ? 1 : 0; },
    wet: (x, z) => smooth(0.56, 0.64, fbm(x * 0.07, z * 0.07, 3) * 0.5 + 0.5),      // rain puddles, like mirrors
  }));
  // road markings: a dashed centre line and four crossings
  const paint = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  const mid = (ROAD_IN + ROAD_OUT) / 2;
  ctx.add(K.scatter(new THREE.BoxGeometry(0.2, 0.01, 2), paint, 60, (i) => {
    const a = i / 60 * TAU;
    return { x: Math.cos(a) * mid, z: Math.sin(a) * mid, y: 0.0, ry: -a };
  }));
  const stripes = [];
  for (let k = 0; k < 4; k++) for (let s = 0; s < 9; s++) {
    const a = k / 4 * TAU + Math.PI / 4, along = ROAD_IN + 0.8 + s * 1.05;
    stripes.push({ x: Math.cos(a) * along, z: Math.sin(a) * along, y: 0.0, ry: -a });
  }
  ctx.add(K.scatter(new THREE.BoxGeometry(0.55, 0.01, 4), paint, stripes.length, (i) => stripes[i]));
  // curbs
  const curb = new THREE.MeshStandardMaterial({ color: 0x6d6d70, roughness: 0.8 });
  for (const rad of [ROAD_IN, ROAD_OUT]) {
    ctx.add(K.scatter(new THREE.BoxGeometry(1.3, 0.18, 0.32), curb, 120, (i) => {
      const a = i / 120 * TAU;
      return { x: Math.cos(a) * rad, z: Math.sin(a) * rad, y: 0.09, ry: -a + Math.PI / 2 };
    }, { shadows: true }));
  }
  // tower blocks with lit windows
  const towers = [];
  const r = rng(41);
  for (let gx = -150; gx <= 150; gx += 11) for (let gz = -150; gz <= 150; gz += 11) {
    const d = Math.hypot(gx, gz);
    if (d < 40 || d > 150 || r() < 0.18) continue;
    const w = 6 + r() * 3, dp = 6 + r() * 3, h = 14 + r() * r() * 50 + d * 0.15;
    towers.push({ x: gx + (r() - 0.5) * 2, z: gz + (r() - 0.5) * 2, sx: w, sy: h, sz: dp, ry: 0 });
  }
  canStepAside(ctx.add(K.scatter(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), K.towerMaterial({ litShare: 0.42, glow: 2.4 }), towers.length, (i) => towers[i])), towers);
  // street lights
  const lampSpots = [];
  for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; lampSpots.push([Math.cos(a) * (ROAD_OUT + 1), Math.sin(a) * (ROAD_OUT + 1), a]); }
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.7 });
  ctx.add(K.scatter(K.mergeParts([new THREE.CylinderGeometry(0.08, 0.12, 6, 10).translate(0, 3, 0), new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.95, -0.75)]), metal, 10,
    (i) => ({ x: lampSpots[i][0], z: lampSpots[i][1], ry: -lampSpots[i][2] - Math.PI / 2 }), { shadows: true }));
  ctx.add(K.scatter(new THREE.BoxGeometry(0.5, 0.12, 0.8), glowMaterial(0xdfeaff, 6), 10, (i) => {
    const [x, z, a] = lampSpots[i];
    return { x: x - Math.cos(a) * 1.45, z: z - Math.sin(a) * 1.45, y: 5.85, ry: -a };
  }));
  for (let k = 0; k < 10; k += 2) { const [x, z, a] = lampSpots[k]; pointLight(ctx, 0xcfe2ff, 14, 20, [x - Math.cos(a) * 1.5, 5.5, z - Math.sin(a) * 1.5]); }
  // neon signs, pink and cyan, mirrored in the puddles
  const neon = [[0xff2e93, 0.6], [0x22e0ff, 1.9], [0xa855f7, 3.3], [0xff2e93, 4.4], [0x22e0ff, 5.5]];
  const envExtras = [];
  for (const [color, a] of neon) {
    const x = Math.cos(a) * 41, z = Math.sin(a) * 41;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(5, 1.2, 0.15), glowMaterial(color, 7));
    sign.position.set(x, 5 + (a % 1) * 4, z);
    sign.lookAt(0, sign.position.y, 0);
    ctx.add(sign);
    pointLight(ctx, color, 22, 30, [x * 0.9, 3, z * 0.9]);
    envExtras.push(K.envPanel(color, 6, 12, 4, [x * 2, 10, z * 2]));
  }
  ctx.add(K.particles({ count: 2600, color: 0xaec8e8, size: 0.16, opacity: 0.4, motion: 'rain', shape: 'streak', height: 18, wind: [0.4, 0.1], radius: 30 }, ctx.time));
  return {
    sun: { dir, color: 0x9fb4ff, intensity: 0.9 }, fill: { sky: 0x4a5a90, ground: 0x1a1d2a, intensity: 0.85 }, rim: { color: 0x58e0ff, intensity: 0.7 },
    sky: { top: 0x04060d, horizon: 0x262a4a, bottom: 0x0a0c14, sunColor: 0x9fb4ff, glow: 0.05, sunSize: 1.1, haze: 0.5 },
    envExtras, fog: { color: 0x161b2e, density: 0.0065 }, env: 0.9, exposure: 1.05,
  };
}

function lab(ctx) {
  const dir = v3(2, 14, 3);
  const concrete = K.repeatMaps(concreteMaps(), 75);
  ctx.ground(K.terrain({ size: 300, segments: 40, height: () => 0, material: K.groundMaterial(concrete, { roughness: 1 }) }));
  // yellow and black hazard stripes round the pad
  const hazard = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  hazard.customProgramCacheKey = () => 'hazard';
  hazard.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHz = position.xy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vHz;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ang = atan(vHz.y, vHz.x) * ${(PAD * 1.7).toFixed(2)} + length(vHz);
        diffuseColor.rgb = mix(vec3(0.02), vec3(0.95, 0.72, 0.05), step(0.5, fract(ang)));`);
  };
  const ring = new THREE.Mesh(new THREE.RingGeometry(PAD + 0.2, PAD + 1.1, 200, 1).rotateX(-Math.PI / 2), hazard);
  ring.position.y = GROUND_Y + 0.004;
  ring.receiveShadow = true;
  ctx.add(ring);
  // the hall: walls, steel columns and trusses, overhead softboxes
  const hall = new THREE.Mesh(new THREE.BoxGeometry(300, 120, 300).translate(0, 60, 0), new THREE.MeshStandardMaterial({ color: 0x6a7280, roughness: 0.8, side: THREE.BackSide }));
  hall.receiveShadow = true;
  ctx.add(hall);
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.5, metalness: 0.45 });
  const cols = [];
  for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; cols.push({ x: Math.cos(a) * 32, z: Math.sin(a) * 32, ry: -a }); }
  ctx.add(K.scatter(new THREE.BoxGeometry(0.7, 18, 0.7).translate(0, 9, 0), steel, cols.length, (i) => cols[i], { shadows: true }));
  // a truss: two chords and zigzag braces, repeated round the hall
  const truss = [];
  for (const y of [0, 1.6]) truss.push(new THREE.BoxGeometry(20, 0.25, 0.25).translate(0, y, 0));
  for (let k = 0; k < 10; k++) {
    const brace = new THREE.BoxGeometry(0.14, 2.3, 0.14).rotateZ((k % 2 ? 1 : -1) * 0.78).translate(-9 + k * 2, 0.8, 0);
    truss.push(brace);
  }
  const trussGeo = K.mergeParts(truss);
  const spans = [];
  for (let k = 0; k < 10; k++) {
    const a = (k + 0.5) / 10 * TAU;
    spans.push({ x: Math.cos(a) * 30.5, z: Math.sin(a) * 30.5, y: 16, ry: -a + Math.PI / 2 });
  }
  for (const z of [-12, 0, 12]) spans.push({ x: 0, z, y: 17.5, ry: 0, sx: 3 });
  ctx.add(K.scatter(trussGeo, steel, spans.length, (i) => spans[i]));
  const envExtras = [];
  const panelSpots = [[-8, -6], [8, -6], [-8, 6], [8, 6], [0, 0], [0, -14], [0, 14]];
  ctx.add(K.scatter(new THREE.BoxGeometry(6, 0.15, 3), glowMaterial(0xf4f7ff, 3.2), panelSpots.length, (i) => ({ x: panelSpots[i][0], z: panelSpots[i][1], y: 15.5, ry: 0 })));
  for (const [x, z] of panelSpots) {
    envExtras.push(K.envPanel(0xf4f7ff, 4, 6, 3, [x, 15.5, z], [x, 0, z]));
    const shaft = K.lightShaft(0xeef3ff, 15, 3.5, 0.018);
    shaft.position.set(x, 15.4, z);
    ctx.add(shaft);
  }
  // robot arms and crates around the edge
  const yellow = (g) => K.tinted(g, 0xf2a516), grey = (g) => K.tinted(g, 0x3a3f46);
  const arm = K.mergeParts([
    grey(new THREE.CylinderGeometry(0.9, 1.1, 0.6, 24).translate(0, 0.3, 0)),
    yellow(new THREE.CylinderGeometry(0.6, 0.7, 1.2, 24).translate(0, 1.2, 0)),
    grey(new THREE.SphereGeometry(0.5, 20, 14).translate(0, 1.9, 0)),
    yellow(new THREE.BoxGeometry(0.55, 3, 0.55).rotateZ(-0.5).translate(0.75, 3.2, 0)),
    grey(new THREE.SphereGeometry(0.42, 20, 14).translate(1.5, 4.5, 0)),
    yellow(new THREE.BoxGeometry(0.45, 2.4, 0.45).rotateZ(1.1).translate(2.5, 4, 0)),
    grey(new THREE.CylinderGeometry(0.2, 0.25, 0.6, 16).rotateZ(1.6).translate(3.6, 3.5, 0)),
  ]);
  ctx.add(K.scatter(arm, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 }), 3, (i) => {
    const a = [0.8, 2.9, 4.6][i];
    return { x: Math.cos(a) * 25, z: Math.sin(a) * 25, ry: -a + Math.PI };
  }, { shadows: true }));
  ctx.add(K.scatter(new THREE.BoxGeometry(1.6, 1.2, 1.6).translate(0, 0.6, 0), new THREE.MeshStandardMaterial({ color: 0x5b6b4a, roughness: 0.8 }), 12, (i, r) => {
    const p = ringSpot(r, 22, 29);
    return { x: p.x, z: p.z, s: 0.8 + r() * 0.5, ry: r() };
  }, { shadows: true }));
  ctx.add(K.particles({ count: 380, color: 0xfff4e0, size: 0.03, opacity: 0.4, motion: 'drift', additive: true, height: 14 }, ctx.time));
  return {
    sun: { dir, color: 0xf3f6ff, intensity: 2.4 }, fill: { sky: 0xd8e2f0, ground: 0x50545c, intensity: 0.6 }, rim: { color: 0xbfd4ff, intensity: 0.8 },
    sky: { top: 0x2a2e35, horizon: 0x3a3f47, bottom: 0x22252b, sunColor: 0xffffff, glow: 0, sunSize: 1.1 },
    envExtras, fog: { color: 0x8a9099, density: 0.0018 }, env: 1.0, exposure: 1.0,
  };
}

function rooftop(ctx) {
  const dir = v3(-9, 2.2, -6);
  const EDGE = 31;
  const tiles = K.repeatMaps(travertineMaps(), 26);
  ctx.ground(K.terrain({ size: EDGE * 2, segments: 30, height: () => 0, material: K.groundMaterial(tiles, { roughness: 1 }) }));
  // the building under the terrace, and the stone coping round its edge
  const tower = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, 200, EDGE * 2).translate(0, -100.05, 0), K.towerMaterial({ wall: 0x2b2f37, litShare: 0.3 }));
  ctx.add(tower);
  const coping = new THREE.MeshStandardMaterial({ color: 0xcfc6b8, roughness: 0.6 });
  for (const [x, z, w, d] of [[0, EDGE, EDGE * 2 + 0.6, 0.6], [0, -EDGE, EDGE * 2 + 0.6, 0.6], [EDGE, 0, 0.6, EDGE * 2], [-EDGE, 0, 0.6, EDGE * 2]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), coping);
    m.position.set(x, 0.15, z);
    m.receiveShadow = m.castShadow = true;
    ctx.add(m);
  }
  // frameless glass railings
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xeaf6ff, metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.05, ior: 1.5, transparent: true, opacity: 1 });
  const panes = [];
  for (let s = 0; s < 4; s++) for (let k = 0; k < 26; k++) {
    const t = -EDGE + 1.2 + k * 2.4;
    const [x, z, ry] = [[t, EDGE, 0], [t, -EDGE, 0], [EDGE, t, Math.PI / 2], [-EDGE, t, Math.PI / 2]][s];
    panes.push({ x, z, y: 0.85, ry });
  }
  ctx.add(K.scatter(new THREE.BoxGeometry(2.35, 1.1, 0.04), glass, panes.length, (i) => panes[i]));
  // planters with shrubs and tall grass
  const planterMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.7 });
  const planters = [[-24, -26], [-12, -26], [12, -26], [24, -26], [-26, 10], [26, 10]];
  ctx.add(K.scatter(new THREE.BoxGeometry(5, 0.9, 1.4).translate(0, 0.45, 0), planterMat, planters.length, (i) => ({ x: planters[i][0], z: planters[i][1], ry: Math.abs(planters[i][0]) > 25 ? Math.PI / 2 : 0 }), { shadows: true }));
  const shrubParts = [];
  const r = rng(51);
  for (let k = 0; k < 7; k++) shrubParts.push(K.tinted(new THREE.IcosahedronGeometry(0.45 + r() * 0.2, 2).translate(-1.8 + k * 0.6, 1.1 + r() * 0.3, (r() - 0.5) * 0.4), r() > 0.5 ? 0x3e6b2e : 0x2f5a26));
  ctx.add(K.scatter(K.mergeParts(shrubParts), K.swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), ctx.time, 0.02), planters.length,
    (i) => ({ x: planters[i][0], z: planters[i][1], ry: Math.abs(planters[i][0]) > 25 ? Math.PI / 2 : 0 }), { shadows: true }));
  // the city below, and its lights blurred far away
  const towers = [];
  for (let gx = -230; gx <= 230; gx += 16) for (let gz = -230; gz <= 230; gz += 16) {
    const d = Math.hypot(gx, gz);
    if (d < 60 || d > 230 || r() < 0.25) continue;
    towers.push({ x: gx, z: gz, y: -160, sx: 8 + r() * 6, sy: 105 + r() * r() * r() * 150, sz: 8 + r() * 6, ry: 0 });
  }
  canStepAside(ctx.add(K.scatter(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), K.towerMaterial({ wall: 0x262a33, litShare: 0.32, glow: 2.0 }), towers.length, (i) => towers[i])), towers);
  const bokeh = K.particles({ count: 700, colors: [0xffd59a, 0xfff2d6, 0xff9e6b, 0xbfdcff], size: 2.4, opacity: 0.55, motion: 'drift', shape: 'glow', additive: true, height: 50, radius: 210, speed: 0.05 }, ctx.time);
  const bp = bokeh.geometry.attributes.position;
  for (let i = 0; i < bp.count; i++) { const p = ringSpot(r, 80, 205); bp.setXYZ(i, p.x, 1 + r() * 45, p.z); }
  bokeh.position.y = -40;
  ctx.add(bokeh);
  return {
    sun: { dir, color: 0xff9a5a, intensity: 2.5 }, fill: { sky: 0xffb48a, ground: 0x3a2f3a, intensity: 0.6 }, rim: { color: 0xffc4a0, intensity: 0.8 },
    sky: { top: 0x2b3a6e, horizon: 0xff9a5c, bottom: 0x2a2030, sunColor: 0xffa060, glow: 1.0, haze: 0.35 },
    fog: { color: 0xd98a6a, density: 0.0012 }, env: 0.9, exposure: 1.0,
  };
}

function mars(ctx) {
  const dir = v3(8, 7, -4);
  const r = rng(61);
  const craters = [];
  for (let k = 0; k < 10; k++) { const p = ringSpot(r, PAD + 10, 80); craters.push([p.x, p.z, 3 + r() * 7]); }
  const height = (x, z) => {
    const d = Math.hypot(x, z);
    let h = fbm(x * 0.012, z * 0.012, 5) * 7 + 2 + smooth(42, 75, d) * (16 + fbm(x * 0.02 + 5, z * 0.02, 4) * 14);   // canyon walls
    h = Math.floor(h / 2.2) * 2.2 + smooth(0.7, 1, (h / 2.2) % 1) * 2.2;            // layered sandstone ledges
    for (const [cx, cz, cr] of craters) {
      const t = Math.hypot(x - cx, z - cz) / cr;
      if (t < 1.5) h += t < 1 ? (t * t - 1) * cr * 0.28 : Math.exp(-((t - 1) ** 2) * 12) * cr * 0.12;
    }
    return rise(x, z) * h;
  };
  const maps = K.repeatMaps(marsMaps(), 55);
  const bands = [new THREE.Color(0.72, 0.34, 0.19), new THREE.Color(0.84, 0.55, 0.33), new THREE.Color(0.48, 0.23, 0.14)];
  ctx.ground(K.terrain({
    height, material: K.groundMaterial(maps, { roughness: 1 }),
    vertexColor: (x, z, h, c) => {
      const b = Math.sin(h * 2.8 + fbm(x * 0.05, z * 0.05, 2) * 1.5);
      c.copy(bands[0]).lerp(b > 0 ? bands[1] : bands[2], Math.abs(b) * smooth(0.5, 3, h)).multiplyScalar(1.3);
    },
  }));
  boulders(ctx, { count: 110, min: PAD + 1, max: 80, size: [0.2, 2.6], geometry: K.rockGeometry(17, 0.4), material: rocksMaterial(0x2d2622, 0.8) });
  ctx.add(K.particles({ count: 1100, color: 0xc98a5a, size: 0.05, opacity: 0.45, motion: 'swirl', wind: [1.5, -0.4], height: 12 }, ctx.time));
  return {
    sun: { dir, color: 0xffe0c0, intensity: 2.7 }, fill: { sky: 0xe0a080, ground: 0x6a3420, intensity: 0.55 }, rim: { color: 0xffc8a0, intensity: 0.5 },
    sky: { top: 0xc4886a, horizon: 0xe9b48a, bottom: 0x8a4a2e, sunColor: 0xfff0d8, glow: 0.35, sunSize: 0.9997, haze: 0.45 },
    fog: { color: 0xd29a72, density: 0.003 }, env: 0.8, exposure: 1.0,
  };
}

function moon(ctx) {
  const dir = v3(9, 4.5, 3);
  const r = rng(71);
  const craters = [];
  for (let k = 0; k < 45; k++) {
    const cr = 1.5 + Math.pow(r(), 2.5) * 16;
    const p = ringSpot(r, PAD + cr + 1, 110);
    craters.push([p.x, p.z, cr]);
  }
  const height = (x, z) => {
    let h = fbm(x * 0.015, z * 0.015, 4) * 2.2 + 0.6;
    for (const [cx, cz, cr] of craters) {
      const t = Math.hypot(x - cx, z - cz) / cr;
      if (t < 1.8) h += t < 1 ? (t * t - 1) * cr * 0.3 : Math.exp(-((t - 1) ** 2) * 9) * cr * 0.1;
    }
    return rise(x, z) * h;
  };
  const maps = K.repeatMaps(regolithMaps(), 55);
  ctx.ground(K.terrain({ height, material: K.groundMaterial(maps, { roughness: 1 }) }));
  boulders(ctx, { count: 60, min: PAD + 1, max: 70, size: [0.1, 1.4], geometry: K.rockGeometry(23, 0.35), material: rocksMaterial(0x5c5a57, 0.95) });
  // the Earth, low over the horizon, lit from the side by the same sun
  const earth = new THREE.Mesh(new THREE.SphereGeometry(16, 64, 32), new THREE.ShaderMaterial({
    fog: false,
    uniforms: { uSun: { value: dir.clone() } },
    vertexShader: `varying vec3 vN; varying vec3 vP; void main() { vN = normalize(normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vP;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        vec3 p = normalize(vP) * 2.2;
        float land = n3(p) * 0.6 + n3(p * 2.3) * 0.3 + n3(p * 5.0) * 0.1;
        float cloud = smoothstep(0.55, 0.8, n3(p * 3.0 + 7.0) * 0.7 + n3(p * 7.0) * 0.3);
        vec3 c = land > 0.56 ? mix(vec3(0.12, 0.3, 0.1), vec3(0.55, 0.45, 0.3), smoothstep(0.6, 0.75, land)) : vec3(0.03, 0.12, 0.35);
        c = mix(c, vec3(0.95), cloud);
        float light = clamp(dot(vN, normalize(uSun)) * 1.2 + 0.1, 0.0, 1.0);
        float rim = pow(1.0 - abs(vN.z), 3.0);
        gl_FragColor = vec4(c * light * 1.4 + vec3(0.3, 0.55, 1.0) * rim * (0.3 + light), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  earth.position.set(-150, 42, -200);
  ctx.add(earth);
  return {
    sun: { dir, color: 0xffffff, intensity: 4.2 }, fill: { sky: 0x1a1d24, ground: 0x111111, intensity: 0.08 }, rim: null,
    sky: { top: 0x000000, horizon: 0x05060a, bottom: 0x000000, sunColor: 0xffffff, glow: 0.12, sunSize: 0.9998, stars: 1 },
    fog: null, env: 0.15, exposure: 1.0,
  };
}

/* ============================================================ registry */

// thumb: [sky top, sky bottom, ground, ground shade, silhouette, accent]
export const SCAPES = [
  { id: 'studio', name: 'Studio Default', group: 'Studio', tags: 'studio clean reset default plain cyclorama', thumb: ['#3d4a66', '#1b2233', '#2f3a52', '#3ee6ff', 'studio', null] },
  { id: 'desert', name: 'Desert Dunes', group: 'Natural', tags: 'desert dunes sand sahara dry hot', build: desert, thumb: ['#6a8fc4', '#f6c48a', '#e0b07a', '#b8834f', 'dunes', '#ffd28a'] },
  { id: 'arctic', name: 'Arctic Snow', group: 'Natural', tags: 'snow winter arctic glacier ice cold', build: arctic, thumb: ['#7aa2d6', '#e3eefa', '#f2f6fb', '#bcd2ea', 'peaks', '#fff7ea'] },
  { id: 'grassland', name: 'Lush Grassland', group: 'Natural', tags: 'grassland meadow field valley grass flowers green', build: grassland, thumb: ['#5a92d8', '#cfe4f2', '#5d8a33', '#3b6524', 'hills', '#fff0c8'] },
  { id: 'beach', name: 'Tropical Beach', group: 'Natural', tags: 'beach coast ocean shore sea sand tropical island', build: beach, thumb: ['#3a8de0', '#bfe6ff', '#e6d3a8', '#1f8a92', 'sea', '#fff6e0'] },
  { id: 'forest', name: 'Pine Forest', group: 'Natural', tags: 'forest woods jungle nature trees pine mist', build: forest, thumb: ['#8aa39c', '#b9c7bd', '#3a3a22', '#1f3a22', 'trees', null] },
  { id: 'zen', name: 'Japanese Zen Garden', group: 'Natural', tags: 'zen japanese garden rock garden cherry blossom gravel', build: zen, thumb: ['#8db2dc', '#e8eef2', '#e6e4dc', '#6b6a64', 'garden', '#f7b8cf'] },
  { id: 'village', name: 'Rustic Village', group: 'Urban', tags: 'village town cottage cobblestone houses medieval', build: village, thumb: ['#26305e', '#f0a070', '#6b5a48', '#3b2f2a', 'village', '#ffb15e'] },
  { id: 'city', name: 'Rainy Night City', group: 'Urban', tags: 'night city urban cyberpunk street rain neon', build: nightCity, thumb: ['#04060d', '#262a4a', '#15171f', '#ff2e93', 'city', '#22e0ff'] },
  { id: 'lab', name: 'Industrial Robotics Lab', group: 'Urban', tags: 'lab factory warehouse workshop garage robotics industrial', build: lab, thumb: ['#2a2e35', '#3a3f47', '#8c8c8a', '#f2a516', 'lab', '#f4f7ff'] },
  { id: 'rooftop', name: 'Modern Glass Rooftop', group: 'Urban', tags: 'rooftop penthouse terrace skyline sunset roof', build: rooftop, thumb: ['#2b3a6e', '#ff9a5c', '#d8c8b0', '#262a33', 'roof', '#ffa060'] },
  { id: 'mars', name: 'Mars Canyon', group: 'Space', tags: 'mars red planet canyon alien desert space', build: mars, thumb: ['#c4886a', '#e9b48a', '#b5562e', '#6a2e18', 'peaks', '#fff0d8'] },
  { id: 'moon', name: 'Lunar Surface', group: 'Space', tags: 'moon lunar space crater stars earth', build: moon, thumb: ['#000000', '#05060a', '#77736e', '#3d3b38', 'craters', 'earth'] },
];

// A small painted picture for each scape's button.
function thumbnail([top, bottom, ground, shade, shape, accent]) {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 120;
  const x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 80);
  sky.addColorStop(0, top); sky.addColorStop(1, bottom);
  x.fillStyle = sky; x.fillRect(0, 0, 160, 120);
  if (shape === 'craters' || shape === 'city') for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect((i * 53) % 160, (i * 29) % 60, 1, 1); }
  if (accent === 'earth') {
    const g = x.createRadialGradient(118, 30, 2, 118, 30, 16); g.addColorStop(0, '#9fd0ff'); g.addColorStop(0.7, '#2a6bd1'); g.addColorStop(1, 'rgba(42,107,209,0)');
    x.fillStyle = g; x.beginPath(); x.arc(118, 30, 16, 0, TAU); x.fill();
  } else if (accent && shape !== 'city' && shape !== 'lab' && shape !== 'garden' && shape !== 'village') {
    const g = x.createRadialGradient(118, 38, 1, 118, 38, 22); g.addColorStop(0, accent); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(118, 38, 22, 0, TAU); x.fill();
  }
  const fill = (pts, color) => { x.fillStyle = color; x.beginPath(); x.moveTo(0, 120); pts.forEach(([a, b]) => x.lineTo(a, b)); x.lineTo(160, 120); x.fill(); };
  const groundGrad = x.createLinearGradient(0, 70, 0, 120); groundGrad.addColorStop(0, shade); groundGrad.addColorStop(1, ground);
  if (shape === 'dunes') { fill([[0, 78], [40, 64], [70, 80], [110, 60], [160, 76]], shade); fill([[0, 96], [50, 82], [100, 98], [160, 86]], ground); }
  else if (shape === 'peaks') { fill([[0, 80], [30, 50], [55, 72], [90, 38], [125, 70], [160, 52]], shade); fill([[0, 98], [60, 86], [160, 94]], ground); }
  else if (shape === 'hills') { fill([[0, 82], [50, 68], [100, 80], [160, 66]], shade); fill([[0, 96], [80, 86], [160, 98]], ground); for (let i = 0; i < 60; i++) { x.fillStyle = '#ffffff'; x.fillRect((i * 37) % 160, 96 + (i * 13) % 22, 2, 2); } }
  else if (shape === 'sea') { x.fillStyle = shade; x.fillRect(0, 70, 160, 22); x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect(0, 90, 160, 3); fill([[0, 94], [160, 90]], ground); }
  else if (shape === 'trees') { x.fillStyle = ground; x.fillRect(0, 92, 160, 28); for (let i = 0; i < 9; i++) { const tx = 8 + i * 18, h = 40 + (i % 3) * 14; x.fillStyle = shade; x.beginPath(); x.moveTo(tx, 96 - h); x.lineTo(tx - 10, 96); x.lineTo(tx + 10, 96); x.fill(); } x.fillStyle = 'rgba(255,245,210,.25)'; x.beginPath(); x.moveTo(70, 0); x.lineTo(100, 0); x.lineTo(120, 100); x.lineTo(80, 100); x.fill(); }
  else if (shape === 'garden') { x.fillStyle = ground; x.fillRect(0, 78, 160, 42); x.strokeStyle = 'rgba(0,0,0,.12)'; for (let i = 0; i < 8; i++) { x.beginPath(); x.ellipse(60, 100, 10 + i * 7, 4 + i * 3, 0, 0, TAU); x.stroke(); } x.fillStyle = shade; x.beginPath(); x.ellipse(60, 98, 12, 8, 0, Math.PI, 0); x.fill(); x.fillStyle = accent; for (let i = 0; i < 18; i++) x.fillRect((i * 41) % 160, (i * 23) % 70, 3, 2); }
  else if (shape === 'village') { x.fillStyle = ground; x.fillRect(0, 88, 160, 32); for (let i = 0; i < 4; i++) { const hx = 10 + i * 38; x.fillStyle = '#d8cbb0'; x.fillRect(hx, 66, 26, 24); x.fillStyle = shade; x.beginPath(); x.moveTo(hx - 3, 66); x.lineTo(hx + 13, 52); x.lineTo(hx + 29, 66); x.fill(); x.fillStyle = accent; x.fillRect(hx + 8, 74, 6, 6); } }
  else if (shape === 'city') { for (let i = 0; i < 10; i++) { const bx = i * 16, h = 30 + ((i * 37) % 40); x.fillStyle = '#1a1d2a'; x.fillRect(bx, 92 - h, 14, h); for (let w = 0; w < 10; w++) if ((i + w) % 3) { x.fillStyle = '#ffd59a'; x.fillRect(bx + 2 + (w % 3) * 4, 96 - h + Math.floor(w / 3) * 7, 2, 3); } } x.fillStyle = ground; x.fillRect(0, 92, 160, 28); x.fillStyle = shade; x.fillRect(20, 100, 40, 2); x.fillStyle = accent; x.fillRect(90, 106, 40, 2); }
  else if (shape === 'lab') { x.fillStyle = ground; x.fillRect(0, 80, 160, 40); x.fillStyle = accent; for (let i = 0; i < 3; i++) x.fillRect(20 + i * 50, 10, 30, 4); x.fillStyle = '#4c5563'; x.fillRect(10, 18, 4, 62); x.fillRect(146, 18, 4, 62); x.fillRect(10, 18, 140, 3); for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#111' : shade; x.fillRect(30 + i * 6.5, 104, 6.5, 5); } }
  else if (shape === 'roof') { for (let i = 0; i < 12; i++) { x.fillStyle = shade; const h = 20 + (i * 29) % 30; x.fillRect(i * 14, 84 - h, 12, h); } x.fillStyle = ground; x.fillRect(0, 84, 160, 36); x.fillStyle = 'rgba(220,240,255,.35)'; x.fillRect(0, 74, 160, 10); }
  else if (shape === 'craters') { x.fillStyle = groundGrad; x.fillRect(0, 76, 160, 44); for (const [cx, cy, rr] of [[40, 100, 14], [110, 92, 9], [130, 110, 6]]) { x.fillStyle = shade; x.beginPath(); x.ellipse(cx, cy, rr, rr * 0.35, 0, 0, TAU); x.fill(); } }
  else { const g = x.createLinearGradient(0, 70, 0, 120); g.addColorStop(0, '#4a5878'); g.addColorStop(1, ground); x.fillStyle = g; x.fillRect(0, 76, 160, 44); x.strokeStyle = shade; x.globalAlpha = 0.5; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(80 + (i - 4) * 10, 76); x.lineTo(80 + (i - 4) * 40, 120); x.stroke(); } x.globalAlpha = 1; }
  return c.toDataURL('image/png');
}

/* ======================================================== switching */

export function initScapes(app) {
  const { scene, renderer, camera, floor, grid, sun, fill, rim } = app;
  const studioEnv = scene.environment;
  const time = K.makeTime();
  let current = null;       // { id, group, config, env }

  // Throw a scape away completely: geometry, textures, instance buffers and lights.
  function dispose(s) {
    scene.remove(s.group);
    // forget its glass, light shafts and sky in the ambient-occlusion skip list
    for (let i = app.overlays.length - 1; i >= 0; i--) { let o = app.overlays[i]; while (o && o !== s.group) o = o.parent; if (o) app.overlays.splice(i, 1); }
    const seen = new Set();
    const dropTexture = (t) => { if (t?.isTexture && !seen.has(t)) { seen.add(t); t.dispose(); } };
    s.group.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        for (const value of Object.values(m)) dropTexture(value);
        for (const u of Object.values(m.uniforms ?? {})) dropTexture(u.value);
        (m.userData.extraTextures ?? []).forEach(dropTexture);
        m.dispose();
      }
      if (o.isLight) o.dispose?.();
    });
    s.env?.dispose();
  }

  function build(spec) {
    const group = new THREE.Group();
    group.name = `scape:${spec.id}`;
    let ground = null;
    const ctx = {
      time, renderer,
      add(o) { o.raycast = () => {}; group.add(o); if (seeThrough(o)) app.overlays.push(o); return o; },     // never picked or clicked
      ground(mesh) { ground = mesh; ctx.add(mesh); return mesh; },
      groundAt: (x, z) => (ground?.userData.heightAt(x, z) ?? 0) + GROUND_Y,
    };
    const config = spec.build(ctx);
    const dome = K.skyDome({ ...config.sky, sunDir: config.sun.dir });
    dome.raycast = () => {};
    app.overlays.push(dome);
    group.add(dome);
    const env = K.envFromSky(renderer, dome, config.envExtras ?? []);
    return { id: spec.id, group, config, env };
  }

  // Scapes are for beta testers and admins for now; everyone else keeps the studio.
  const allowed = () => !!app.cloud?.can?.('beta');

  function choose(id, force = false) {
    if (state.busy && !force) return;
    if ((current?.id ?? 'studio') === id) return;
    const spec = SCAPES.find((s) => s.id === id);
    if (!spec) return;
    if (spec.build && !allowed()) {
      app.toast('This scape is in beta: only beta testers can use it for now.');
      return;
    }
    const job = () => {
      if (current) dispose(current);
      current = null;
      if (spec.build) {
        try {
          current = build(spec);
          scene.add(current.group);
        } catch (error) {
          console.error(error);
          app.toast(`Sorry, ${spec.name} could not be built here.`);
          apply(); markChosen();
          return;
        }
      }
      apply(true);
      markChosen();
      app.toast(spec.build ? `${spec.name}: your models stay where they are` : 'Back to the studio');
    };
    if (spec.build) app.working(`Building ${spec.name}`, job); else job();
  }
  const state = { get busy() { return !!document.querySelector('#busy:not([hidden])'); } };

  // Light, air and floor for the scape (or the studio). Run every frame, because the
  // Blueprint view and the studio code change some of these too.
  function apply() {
    const s = current;
    const plan = !!app.blueprint?.on;
    const on = !!s && !plan;
    if (s) s.group.visible = !plan;
    app.scape = { active: on, id: s?.id ?? 'studio' };
    floor.visible = !on;
    grid.material.transparent = true;
    grid.material.opacity = on ? 0.13 : 1;
    if (!on) {
      if (scene.fog) scene.fog = null;
      if (s || app.sunDir) {
        app.sunDir = null;
        scene.environment = studioEnv;
        sun.color.set(0xffe4c8); sun.intensity = 2.6;
        fill.color.set(0xdfe7ff); fill.groundColor.set(0x3a3444); fill.intensity = 0.35;
        rim.color.set(0xa9c8ff); rim.intensity = 1.35;
        renderer.toneMappingExposure = 1.0;
        if (!plan) { scene.environmentIntensity = 0.85; rim.visible = true; }
      }
      return;
    }
    const c = s.config;
    app.sunDir = c.sun.dir;
    sun.color.set(c.sun.color); sun.intensity = c.sun.intensity;
    fill.color.set(c.fill.sky); fill.groundColor.set(c.fill.ground); fill.intensity = c.fill.intensity;
    rim.visible = !!c.rim;
    if (c.rim) { rim.color.set(c.rim.color); rim.intensity = c.rim.intensity; }
    scene.environment = s.env.texture;
    scene.environmentIntensity = c.env;
    renderer.toneMappingExposure = c.exposure;
    if (c.fog) {
      if (!scene.fog) scene.fog = new THREE.FogExp2(c.fog.color, c.fog.density);
      scene.fog.color.set(c.fog.color);
      scene.fog.density = c.fog.density * FOG;
    } else scene.fog = null;
  }

  app.frameHooks.push((dt) => {
    time.value += Math.min(dt ?? 0.016, 0.1);
    if (!current && !app.sunDir) return;
    apply();
    // particles keep the same size on screen whatever the window size
    const scale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    current?.group.traverse((o) => {
      if (o.userData.isParticles) o.material.uniforms.uScale.value = scale;
      if (o.userData.trees) clearView(o, camera.position, app.controls.target);
    });
  });
  // Saved pictures keep their see-through background: no scape, no fog.
  app.hiddenInPictures.push(() => { if (current) scene.fog = null; return current ? [current.group] : []; });

  /* ------------------------------------------------- the left panel */

  const sectionEl = document.createElement('section');
  sectionEl.id = 'scapesSection';
  sectionEl.hidden = true;
  const heading = document.createElement('h3');
  heading.textContent = 'Scapes: surroundings';
  const note = document.createElement('p');
  note.className = 'note scape-note';
  note.textContent = 'Changes the ground, sky and light around your build. Your models stay where they are.';
  const gridEl = document.createElement('div');
  gridEl.className = 'grid';
  gridEl.id = 'scapesGrid';
  sectionEl.append(heading, note, gridEl);
  document.querySelector('#sections').prepend(sectionEl);

  for (const spec of SCAPES) {
    const button = document.createElement('button');
    button.className = 'item scape-item';
    button.dataset.scape = spec.id;
    button.dataset.tip = spec.build ? `Puts your build in the ${spec.name}.` : 'Back to the plain studio.';
    // found by name, its keywords, and the words scape, environment, background or world
    button.dataset.search = `${spec.name} ${spec.tags} ${spec.group} scape scapes environment background world surroundings`.toLowerCase();
    const img = document.createElement('img');
    img.alt = '';
    img.src = thumbnail(spec.thumb);
    img.classList.add('ready');
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = spec.name;
    const badge = document.createElement('small');
    badge.className = 'badge';
    badge.textContent = spec.build ? 'BETA' : 'Environment';
    button.append(img, label, badge);
    if (spec.build) {
      button.dataset.betaOnly = '';
      const lock = document.createElement('span');
      lock.className = 'lock';
      lock.setAttribute('aria-hidden', 'true');
      lock.innerHTML = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
      button.append(lock);
    }
    button.addEventListener('click', () => choose(spec.id));
    gridEl.append(button);
  }
  function markChosen() {
    const id = current?.id ?? 'studio';
    for (const b of gridEl.children) b.classList.toggle('chosen', b.dataset.scape === id);
  }
  markChosen();

  // A locked scape says why when pointed at.
  function markLocks() {
    for (const b of gridEl.querySelectorAll('[data-beta-only]')) {
      const spec = SCAPES.find((s) => s.id === b.dataset.scape);
      b.dataset.tip = allowed() ? `Puts your build in the ${spec.name}.` : `${spec.name} is in beta: only beta testers can use it for now.`;
      b.setAttribute('aria-disabled', String(!allowed()));
    }
  }
  markLocks();

  // Losing the beta role (or signing out) takes the scape away.
  (app.roleHooks ??= []).push(() => {
    markLocks();
    if (!allowed() && current) choose('studio', true);
  });

  app.scapes = { choose, list: SCAPES, get current() { return current?.id ?? 'studio'; } };
}
