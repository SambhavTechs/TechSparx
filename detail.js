// Close-up surface detail for fabric, skin, wood, hair and shoe leather.
//
// The shapes in TechSparx have no texture coordinates, so these textures are laid on
// from three sides in the shader (script.js). They are stacked into one texture array:
//
//   layer 0  woven fabric: crisp over-and-under threads with fibres and slubs
//   layer 1  skin: pores, fine lines and gentle mottling
//   layer 2  wood: growth rings, dark late-wood bands and open pores
//   layer 3  hair: fine strands
//   layer 4  leather: a small pebbled grain
//
// Each texel holds R, G = surface slope (a bump map ready for lighting), B = roughness
// variation and A = color variation. They are worked out here in the browser, one layer
// at a time while the computer is idle, so loading the page is not held up; until they
// are ready a flat stand-in is used.

import * as THREE from 'three';

export const DETAIL_LAYERS = 5;
const SIZE = 1024;

// Shared by every material, so swapping in the finished texture updates them all.
export const detailUniform = { value: flatTexture() };

function flatTexture() {
  const data = new Uint8Array(4 * DETAIL_LAYERS).fill(128);
  const t = new THREE.DataArrayTexture(data, 1, 1, DETAIL_LAYERS);
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------ noise */

let seed = 1;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const fade = (t) => t * t * (3 - 2 * t);

// Smooth value noise that wraps, so every texture tiles with no seams.
// cx and cy may differ, to stretch it into streaks (fibres, wood grain, hair).
function noise(cx, cy = cx) {
  const g = new Float32Array(cx * cy);
  for (let i = 0; i < g.length; i++) g[i] = random();
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const gy = y / SIZE * cy, y0 = gy | 0, ty = fade(gy - y0);
    const r0 = y0 * cx, r1 = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < SIZE; x++) {
      const gx = x / SIZE * cx, x0 = gx | 0, tx = fade(gx - x0), x1 = (x0 + 1) % cx;
      const a = g[r0 + x0], b = g[r0 + x1], c = g[r1 + x0], d = g[r1 + x1];
      out[y * SIZE + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

// Small round dips (pores) or bumps (pebbles), each a soft Gaussian.
function speckle(height, count, rMin, rMax, depth) {
  for (let n = 0; n < count; n++) {
    const px = random() * SIZE, py = random() * SIZE;
    const r = rMin + random() * (rMax - rMin);
    const reach = Math.ceil(r * 2.2);
    const d = depth * (0.6 + random() * 0.4);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const x = (Math.floor(px) + i + SIZE) % SIZE, y = (Math.floor(py) + j + SIZE) % SIZE;
        const q = ((i + px % 1) ** 2 + (j + py % 1) ** 2) / (r * r);
        if (q < 5) height[y * SIZE + x] += d * Math.exp(-q * 1.6);
      }
    }
  }
}

/* ----------------------------------------------------------- layers */
// Each returns { height, rough, tint }: tint and rough are around 0.5.

function fabric() {
  const T = 36;                                   // threads across one tile, each way
  const wobbleX = noise(6), wobbleY = noise(6);
  const slubX = noise(T, 8), slubY = noise(8, T); // thicker and lighter stretches along each thread
  const fibreX = noise(T * 6, 12), fibreY = noise(12, T * 6);
  const fuzz = noise(256);
  const height = new Float32Array(SIZE * SIZE), rough = new Float32Array(SIZE * SIZE), tint = new Float32Array(SIZE * SIZE);
  // Rounded thread cross-section: full in the middle, nothing in the gap between threads.
  const profile = (f) => { const t = Math.min(1, Math.max(0, (f - 0.07) / 0.86)); return Math.pow(Math.sin(Math.PI * t), 0.55); };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x;
      const u = x / SIZE * T + (wobbleX[k] - 0.5) * 0.18;
      const v = y / SIZE * T + (wobbleY[k] - 0.5) * 0.18;
      const i = Math.floor(u), j = Math.floor(v);
      const fu = u - i, fv = v - j;
      // Plain weave: the warp (running up) is on top in every other cell, like a checkerboard.
      const warpTop = ((i + j) & 1) === 0;
      const warp = profile(fu) * (0.55 + 0.45 * Math.sin(Math.PI * fv));     // arches over the weft
      const weft = profile(fv) * (0.55 + 0.45 * Math.sin(Math.PI * fu));
      const top = warpTop ? warp : weft;
      const under = (warpTop ? weft : warp) * 0.45;
      const h = Math.max(top, under);
      const onWarp = warpTop ? top >= under : under > top;
      const fibre = onWarp ? fibreX[k] : fibreY[k];
      const slub = onWarp ? slubX[k] : slubY[k];
      height[k] = h + (fibre - 0.5) * 0.18 * h;
      tint[k] = 0.5 + (slub - 0.5) * 0.28 + (fibre - 0.5) * 0.12 - (1 - h) * 0.32 + (onWarp ? 0.02 : -0.02);
      rough[k] = 0.5 + (fuzz[k] - 0.5) * 0.5 + (1 - h) * 0.2;
    }
  }
  return { height, rough, tint, gain: 9 };
}

function skin() {
  const height = new Float32Array(SIZE * SIZE), rough = new Float32Array(SIZE * SIZE), tint = new Float32Array(SIZE * SIZE);
  const broad = noise(24), mid = noise(64), fine = noise(220);
  const lines = noise(160, 14);                   // faint skin lines running one way
  const mottle = noise(10), oil = noise(18);
  for (let k = 0; k < height.length; k++) {
    height[k] = broad[k] * 0.25 + mid[k] * 0.2 + fine[k] * 0.12 - Math.abs(lines[k] - 0.5) * 0.12;
  }
  const pores = new Float32Array(SIZE * SIZE);
  speckle(pores, 5200, 1.1, 2.4, -1);
  for (let k = 0; k < height.length; k++) {
    height[k] += pores[k] * 0.45;
    tint[k] = 0.5 + (mottle[k] - 0.5) * 0.35 + pores[k] * 0.12;
    rough[k] = 0.5 + (oil[k] - 0.5) * 0.6 - pores[k] * 0.15;
  }
  return { height, rough, tint, gain: 7 };
}

function wood() {
  const RINGS = 14;
  const warp = noise(3, 9), warp2 = noise(6, 24);
  const pores = noise(10, 420);                   // long thin open pores along the grain
  const figure = noise(4, 12), fine = noise(30, 300);
  const height = new Float32Array(SIZE * SIZE), rough = new Float32Array(SIZE * SIZE), tint = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x;
      // Rings run along x; the warp noise makes them wander like real growth rings.
      const r = y / SIZE * RINGS + (warp[k] - 0.5) * 2.4 + (warp2[k] - 0.5) * 0.6;
      const ring = r - Math.floor(r);
      const late = Math.pow(Math.max(0, (ring - 0.62) / 0.38), 1.6) + Math.max(0, 1 - ring / 0.06) * 0.6;
      const pore = Math.max(0, (0.32 - pores[k]) / 0.32);
      height[k] = -late * 0.35 - pore * 0.5 + (fine[k] - 0.5) * 0.1;
      tint[k] = 0.62 - late * 0.42 - pore * 0.25 + (figure[k] - 0.5) * 0.3 + (fine[k] - 0.5) * 0.08;
      rough[k] = 0.45 + late * 0.15 + pore * 0.35 + (figure[k] - 0.5) * 0.2;
    }
  }
  return { height, rough, tint, gain: 6 };
}

function hair() {
  const strands = noise(340, 5), strands2 = noise(700, 9), clump = noise(40, 3), shine = noise(90, 4);
  const height = new Float32Array(SIZE * SIZE), rough = new Float32Array(SIZE * SIZE), tint = new Float32Array(SIZE * SIZE);
  for (let k = 0; k < height.length; k++) {
    height[k] = strands[k] * 0.6 + strands2[k] * 0.3 + clump[k] * 0.3;
    tint[k] = 0.5 + (strands[k] - 0.5) * 0.5 + (clump[k] - 0.5) * 0.35;
    rough[k] = 0.5 + (shine[k] - 0.5) * 0.6;
  }
  return { height, rough, tint, gain: 6 };
}

function leather() {
  const height = new Float32Array(SIZE * SIZE), rough = new Float32Array(SIZE * SIZE), tint = new Float32Array(SIZE * SIZE);
  speckle(height, 9000, 2.2, 4.2, 1);
  const creases = noise(48), wear = noise(12);
  for (let k = 0; k < height.length; k++) {
    height[k] = Math.min(height[k], 1.2) * 0.5 - Math.abs(creases[k] - 0.5) * 0.3;
    tint[k] = 0.5 + (wear[k] - 0.5) * 0.25 + height[k] * 0.1;
    rough[k] = 0.5 - height[k] * 0.25 + (wear[k] - 0.5) * 0.3;
  }
  return { height, rough, tint, gain: 5 };
}

/* ---------------------------------------------------------- packing */

function pack(layer, data, offset) {
  const { height, rough, tint, gain } = layer;
  const at = (x, y) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x, o = offset + k * 4;
      data[o] = byte(128 + (at(x + 1, y) - at(x - 1, y)) * gain * 127);
      data[o + 1] = byte(128 + (at(x, y + 1) - at(x, y - 1)) * gain * 127);
      data[o + 2] = byte(rough[k] * 255);
      data[o + 3] = byte(tint[k] * 255);
    }
  }
}

let started = false;

// Build the layers in the background, then swap the finished texture in.
export function buildDetail(renderer) {
  if (started) return;
  started = true;
  const makers = [fabric, skin, wood, hair, leather];
  const data = new Uint8Array(SIZE * SIZE * 4 * DETAIL_LAYERS);
  let next = 0;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 30));
  const step = () => {
    seed = 1 + next * 7919;
    pack(makers[next](), data, next * SIZE * SIZE * 4);
    next++;
    if (next < makers.length) { idle(step); return; }
    const t = new THREE.DataArrayTexture(data, SIZE, SIZE, DETAIL_LAYERS);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    const old = detailUniform.value;
    detailUniform.value = t;
    old.dispose();
  };
  idle(step);
}
