// World Living Studio: buildings you can walk into, and any surface changed with one click.
//
//   Walk-in buildings  houses, cabins, shops, townhouses and towers made of real rooms: an outer skin, inner
//                      plaster skins, floors, ceilings, 1.7 m doorways, glass, stairs, pendant lights and
//                      furniture. Every wall side, floor, pane and cushion is its own surface, so it can be
//                      picked, changed, saved, shared, undone and exported like anything else in the scene.
//   Surfaces           `userData.surfaces` lists what each colour region of a shape is made of. A small shader
//                      layer draws it: masonry, plaster, herringbone, marble, bouclé, brushed metal, paint, glass.
//   Material drawer    click a wall, floor, roof, cushion or vehicle panel: presets, colour, gloss, metal, scale.
//   Walking            floors to stand on and solids to slide along, for people and for first-person play.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { standardize, centerGeometry } from './geometry.js';
import { depthGLSL } from './surface-shaders.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const PI = Math.PI;

/* ================================================================ surfaces */

const LAYER = { masonry: 0, plaster: 1, herringbone: 2, marble: 3, boucle: 4, brushed: 5, shingle: 6, smooth: 7, boards: 8 };
// second: the colour of the joints, veins or gaps. tile: repeats per metre at scale 1.
const PRESETS = {
  brick: { label: 'Aged Kiln Brick', layer: 'masonry', color: '#96503c', second: '#a39a8c', gloss: 0.1, metal: 0, tile: 1, bump: 5 },
  plaster: { label: 'Venetian Plaster', layer: 'plaster', color: '#e6dccb', second: '#cdbfa9', gloss: 0.34, metal: 0, tile: 0.45, bump: 1.1 },
  oak: { label: 'Herringbone Oak', layer: 'herringbone', color: '#b07f4c', second: '#2e1d10', gloss: 0.55, metal: 0, tile: 1.1, bump: 1.6, coat: 0.25 },
  marble: { label: 'Polished Marble', layer: 'marble', color: '#ece8e1', second: '#77757a', gloss: 0.92, metal: 0, tile: 0.5, bump: 0.3, coat: 0.8 },
  boucle: { label: 'Woven Bouclé', layer: 'boucle', color: '#e4dac8', second: '#b9ab94', gloss: 0.05, metal: 0, tile: 3.2, bump: 4, sheen: 0.8 },
  titanium: { label: 'Brushed Titanium', layer: 'brushed', color: '#a7a9ae', second: '#6f7278', gloss: 0.68, metal: 1, tile: 2, bump: 0.5 },
  clearcoat: { label: 'Automotive Clearcoat', layer: 'smooth', color: '#a80f26', second: '#a80f26', gloss: 0.78, metal: 0.45, tile: 6, bump: 0.05, coat: 1 },
  smoked: { label: 'Smoked Glass', layer: 'smooth', color: '#232a33', second: '#232a33', gloss: 0.97, metal: 0, tile: 1, bump: 0, coat: 1, opacity: 0.45 },
  // the rest dress the buildings, and are not on the drawer's one-click list
  clearglass: { label: 'Clear Glass', layer: 'smooth', color: '#cfe4ee', second: '#cfe4ee', gloss: 0.97, metal: 0, tile: 1, bump: 0, coat: 1, opacity: 0.24 },
  boards: { label: 'Timber Boards', layer: 'boards', color: '#7a5433', second: '#24170c', gloss: 0.25, metal: 0, tile: 0.8, bump: 3 },
  walnut: { label: 'Walnut', layer: 'boards', color: '#5d3b25', second: '#4a2d1b', gloss: 0.6, metal: 0, tile: 0.35, bump: 0.4, coat: 0.35 },
  shingle: { label: 'Slate Shingle', layer: 'shingle', color: '#4d535c', second: '#17191d', gloss: 0.22, metal: 0, tile: 0.6, bump: 4 },
  paint: { label: 'Satin Paint', layer: 'smooth', color: '#f1eee7', second: '#f1eee7', gloss: 0.5, metal: 0, tile: 3, bump: 0.1 },
  iron: { label: 'Blackened Iron', layer: 'smooth', color: '#24272b', second: '#24272b', gloss: 0.5, metal: 0.85, tile: 4, bump: 0.2 },
  lamp: { label: 'Lit Lamp', layer: 'smooth', color: '#ffd9a0', second: '#ffd9a0', gloss: 0.4, metal: 0, tile: 1, bump: 0, glow: 7 },
};
const ONE_CLICK = ['brick', 'plaster', 'oak', 'marble', 'boucle', 'titanium', 'clearcoat', 'smoked'];
const surf = (preset, more = {}) => { const p = PRESETS[preset]; return { preset, color: p.color, gloss: p.gloss, metal: p.metal, tile: 1, ...more }; };

// One 512 x 512 picture per kind of surface, worked out once in code.
// Red: light and dark (0.5 = as is). Green: how much is joint, vein or gap. Blue: roughness wobble. Alpha: height.
let tiles = null;
function tileTexture() {
  if (tiles) return tiles;
  const S = 512, N = S * S, names = Object.keys(LAYER), data = new Uint8Array(N * 4 * names.length);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = (cells) => {
    const g = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(N), fade = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < S; y++) {
      const fy = (y / S) * cells, y0 = Math.floor(fy), ty = fade(fy - y0), a = y0 * cells, b = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * cells, x0 = Math.floor(fx), tx = fade(fx - x0), x1 = (x0 + 1) % cells;
        out[y * S + x] = (g[a + x0] * (1 - tx) + g[a + x1] * tx) * (1 - ty) + (g[b + x0] * (1 - tx) + g[b + x1] * tx) * ty;
      }
    }
    return out;
  };
  const n4 = noise(4), n8 = noise(8), n16 = noise(16), n32 = noise(32), n64 = noise(64), n128 = noise(128), fine = Float32Array.from({ length: N }, rnd);
  const at = (f, x, y) => f[(((y % S) + S) % S) * S + (((x % S) + S) % S)];
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const edge = (d, w) => clamp(d / w, 0, 1);
  const put = (name, fn) => {
    const base = LAYER[name] * N * 4;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, v = fn(x, y, i), o = base + i * 4;
      data[o] = clamp(v[0], 0, 1) * 255; data[o + 1] = clamp(v[1], 0, 1) * 255; data[o + 2] = clamp(v[2], 0, 1) * 255; data[o + 3] = clamp(v[3], 0, 1) * 255;
    }
  };
  put('masonry', (x, y, i) => {
    const rows = 12, cols = 4, ry = (y / S) * rows, row = Math.floor(ry), rx = (x / S) * cols + (row % 2) * 0.5, col = Math.floor(rx) % cols;
    const wob = (n64[i] - 0.5) * 2.5, dx = Math.min(rx % 1, 1 - (rx % 1)) * (S / cols) + wob, dy = Math.min(ry % 1, 1 - (ry % 1)) * (S / rows) + wob;
    const body = edge(Math.min(dx, dy) - 2.2, 3), tone = hash(row + 1, col + 5);
    return [0.33 + tone * 0.26 + (n32[i] - 0.5) * 0.2 + (n128[i] - 0.5) * 0.16, 1 - body, 0.5 + (n32[i] - 0.5) * 0.6, body * (0.72 + tone * 0.12) + n128[i] * 0.16];
  });
  put('plaster', (x, y, i) => {
    const sweep = at(n16, x + Math.round((n8[i] - 0.5) * 90), y + Math.round((n4[i] - 0.5) * 90));
    const m = n4[i] * 0.4 + n8[i] * 0.3 + sweep * 0.3;
    return [0.5 + (m - 0.5) * 0.14, clamp((sweep - 0.55) * 1.1, 0, 0.4), 0.5 + (sweep - 0.5) * 0.9, 0.5 + (sweep - 0.5) * 0.5 + (n64[i] - 0.5) * 0.12];
  });
  put('herringbone', (x, y, i) => {
    const n = 4, c = S / 8, cx = Math.floor(x / c), cy = Math.floor(y / c), k = (((cx - cy) % 8) + 8) % 8, across = k < n;
    const along = across ? k * c + (x % c) : (n - 1 - (k - n)) * c + (y % c), side = across ? y % c : x % c;
    const id = across ? hash(((cx - k) % 8 + 8) % 8 + 3, cy + 11) : hash(cx + 19, ((cy - (n - 1 - (k - n))) % 8 + 8) % 8 + 7);
    const gap = Math.min(side, c - side, along, n * c - along);
    const u = Math.round(along * 0.18 + id * 400), v = Math.round(side * 1.6 + id * 300);
    const grain = at(n32, u, v * 3) * 0.6 + at(n64, u, v * 4) * 0.4;
    return [0.36 + id * 0.24 + (grain - 0.5) * 0.3, 1 - edge(gap - 0.4, 1.4), 0.5 + (grain - 0.5) * 0.7, edge(gap, 3) * 0.8 + grain * 0.12];
  });
  put('marble', (x, y, i) => {
    const w = (n4[i] - 0.5) * 9 + (n8[i] - 0.5) * 4.5 + (n32[i] - 0.5) * 0.9;
    const v1 = Math.pow(1 - Math.abs(Math.sin((x + y) / S * PI * 2 + w)), 9), v2 = Math.pow(1 - Math.abs(Math.sin((x - y * 2) / S * PI * 2 + w * 1.4 + 2)), 16);
    const joint = Math.min(x, y, S - x, S - y) < 1.2 ? 0.75 : 0;
    return [0.49 + (n8[i] - 0.5) * 0.09, Math.max(joint, v1 * 0.62 + v2 * 0.4 + clamp(n4[i] - 0.6, 0, 1) * 0.5), 0.5, joint ? 0.2 : 0.6];
  });
  const loops = 34, jx = Float32Array.from({ length: loops * loops * 3 }, rnd);
  put('boucle', (x, y) => {
    const c = S / loops, cx = Math.floor(x / c), cy = Math.floor(y / c);
    let h = 0, tone = 0.5;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const gx = (cx + a + loops) % loops, gy = (cy + b + loops) % loops, k = (gy * loops + gx) * 3;
      const dx = x - (cx + a + 0.2 + jx[k] * 0.6) * c, dy = y - (cy + b + 0.2 + jx[k + 1] * 0.6) * c, d = Math.hypot(dx, dy) / (c * (0.62 + jx[k + 2] * 0.3));
      const ring = d < 1 ? Math.sqrt(1 - d * d) * (0.75 + 0.25 * Math.sin(d * 9)) : 0;
      if (ring > h) { h = ring; tone = jx[k + 2]; }
    }
    return [0.36 + h * 0.16 + tone * 0.08, clamp(0.55 - h, 0, 0.55), 0.6, h];
  });
  const scratch = Float32Array.from({ length: S }, rnd);
  put('brushed', (x, y, i) => {
    const s = scratch[y] * 0.6 + at(n128, Math.round(x * 0.04), y * 3) * 0.4;
    return [0.46 + (s - 0.5) * 0.12, (n8[i] - 0.5) * 0.12, 0.5 + (s - 0.5) * 0.7, s];
  });
  put('shingle', (x, y, i) => {
    const rows = 8, cols = 6, ry = (y / S) * rows, row = Math.floor(ry), rx = (x / S) * cols + (row % 2) * 0.5, col = Math.floor(rx) % cols, f = ry % 1;
    const gx = Math.min(rx % 1, 1 - (rx % 1)) * (S / cols), tone = hash(row + 31, col + 3);
    return [0.36 + tone * 0.24 + (n64[i] - 0.5) * 0.18, Math.max(1 - edge(gx - 1, 2), f < 0.06 ? 0.9 : 0), 0.5 + (tone - 0.5) * 0.5, (1 - f) * 0.7 * edge(gx, 3) + n64[i] * 0.2];
  });
  put('smooth', (x, y, i) => [0.5 + (n8[i] - 0.5) * 0.02, 0, 0.5, 0.5 + (fine[i] - 0.5) * 0.3]);
  put('boards', (x, y, i) => {
    const rows = 5, ry = (y / S) * rows, row = Math.floor(ry), g = Math.min(ry % 1, 1 - (ry % 1)) * (S / rows), id = hash(row + 2, 9);
    const warp = at(n8, x, row * 97) * 26, grain = at(n16, Math.round(x * 0.25 + id * 500), Math.round(y * 2 + warp)) * 0.5 + at(n64, Math.round(x * 0.12 + id * 200), Math.round(y * 3 + warp)) * 0.5;
    return [0.37 + id * 0.2 + (grain - 0.5) * 0.34, 1 - edge(g - 0.6, 2), 0.5 + (grain - 0.5) * 0.6, edge(g, 6) * 0.8 + grain * 0.14];
  });
  tiles = new THREE.DataArrayTexture(data, S, S, names.length);
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.magFilter = THREE.LinearFilter;
  tiles.minFilter = THREE.LinearMipmapLinearFilter;
  tiles.generateMipmaps = true;
  tiles.anisotropy = 8;
  tiles.needsUpdate = true;
  return tiles;
}

const DEEP = { masonry: 0.02, plaster: 0.004, herringbone: 0.004, boucle: 0.009, shingle: 0.024, boards: 0.009 };
const MAX = 6;                    // colour regions a shape can have changed
const vecs = (Type) => ({ value: Array.from({ length: MAX }, () => new Type()) });
const HEAD = `
  uniform sampler2DArray uTile; uniform int uSwN; uniform vec3 uSwFrom[${MAX}]; uniform vec3 uSwTint[${MAX}]; uniform vec3 uSwJoint[${MAX}];
  uniform vec4 uSwA[${MAX}]; uniform vec4 uSwB[${MAX}]; uniform vec2 uSwC[${MAX}];
  const float SW_DEEP[9] = float[9](${Object.keys(LAYER).map((k) => (DEEP[k] ?? 0).toFixed(4)).join(', ')});      // how deep the joints go, in metres
  ${depthGLSL('swDepth', 'float kind, ', 'textureGrad(uTile, vec3(q, kind), gx, gy).a')}`;
const PICK = `
  int swI = -1; vec3 swSlope = vec3(0.0); vec4 swB = vec4(0.0); vec3 swTint = vec3(0.0); float swRough = 0.5; float swSun = 1.0;
  #if defined( USE_COLOR )
  for (int i = 0; i < ${MAX}; i++) { vec3 d = vColor.rgb - uSwFrom[i]; if (i < uSwN && swI < 0 && dot(d, d) < uSwC[i].x) swI = i; }
  #endif
  vec3 swPx = dFdx(vMicroPos), swPy = dFdy(vMicroPos);
  if (swI >= 0) {
    vec4 A = uSwA[swI]; swB = uSwB[swI]; swTint = uSwTint[swI];
    vec3 ax = abs(vMicroNormal); vec2 uv, gx, gy; vec3 U, V, W;
    if (ax.y > ax.x && ax.y > ax.z) { uv = vMicroPos.xz; gx = swPx.xz; gy = swPy.xz; U = vMicroX; V = vMicroZ; W = vMicroY * sign(vMicroNormal.y); }
    else if (ax.x > ax.z) { uv = vMicroPos.zy; gx = swPx.zy; gy = swPy.zy; U = vMicroZ; V = vMicroY; W = vMicroX * sign(vMicroNormal.x); }
    else { uv = vMicroPos.xy; gx = swPx.xy; gy = swPy.xy; U = vMicroX; V = vMicroY; W = vMicroZ * sign(vMicroNormal.z); }
    uv *= A.z; gx *= A.z; gy *= A.z;
    // real depth in the joints: look into the picture along the line of sight (surface-shaders.js)
    float deep = SW_DEEP[int(A.w + 0.5)] * A.z;
    if (deep > 0.0 && swB.z > 0.99) {
      vec3 eye = normalize(vViewPosition); float slant = max(dot(eye, W), 0.0);
      vec2 sun = vec2(0.0);
      #if NUM_DIR_LIGHTS > 0
      vec3 L = directionalLights[0].direction; float up = dot(L, W);
      if (up > 0.05) sun = vec2(dot(L, U), dot(L, V)) / max(up, 0.3) * deep;
      #endif
      vec3 found = swDepth(A.w, uv, gx, gy, -vec2(dot(eye, U), dot(eye, V)) / max(slant, 0.28) * deep, slant, sun);
      uv = found.xy; swSun = found.z;
    }
    vec4 t = textureGrad(uTile, vec3(uv, A.w), gx, gy);
    float e = 1.0 / 512.0;
    float hu = textureGrad(uTile, vec3(uv + vec2(e, 0.0), A.w), gx, gy).a - t.a, hv = textureGrad(uTile, vec3(uv + vec2(0.0, e), A.w), gx, gy).a - t.a;
    swSlope = (U * hu + V * hv) * swB.w;
    diffuseColor.rgb = mix(swTint * t.r * 2.0, uSwJoint[swI], t.g);
    diffuseColor.a *= swB.z;
    swRough = clamp(A.x + (t.b - 0.5) * 0.3 * smoothstep(0.03, 0.3, A.x) + t.g * 0.12 * step(0.1, A.x), 0.02, 1.0);
    roughnessFactor = swRough; metalnessFactor = A.y * (1.0 - t.g * 0.5);
  }`;

// Adds the surface layer to a shape's own material, after whatever that material already does.
let effects = null;               // how the new engine draws the same surfaces
function layer(m) {
  if (m.userData.living) return m.userData.living;
  const u = m.userData.living = { uTile: { value: tileTexture() }, uSwN: { value: 0 }, uSwFrom: vecs(THREE.Vector3), uSwTint: vecs(THREE.Color), uSwJoint: vecs(THREE.Color), uSwA: vecs(THREE.Vector4), uSwB: vecs(THREE.Vector4), uSwC: vecs(THREE.Vector2) };
  if (effects) { effects.surfaces(m, u); return u; }
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m)();
  m.onBeforeCompile = (shader, renderer) => {
    before?.call(m, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = `${HEAD}\n${shader.fragmentShader}`
      .replace('#include <normal_fragment_begin>', `${PICK}\n#include <normal_fragment_begin>`)
      .replace('#include <clearcoat_normal_fragment_begin>', 'if (swI >= 0) normal = normalize(normal - swSlope);\n#include <clearcoat_normal_fragment_begin>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (swI >= 0) totalEmissiveRadiance += swTint * uSwC[swI].y;')
      .replace('#include <lights_fragment_begin>', `if (swI >= 0) {
        #ifdef USE_CLEARCOAT
        material.clearcoat = swB.x; material.clearcoatRoughness = clamp(swRough * 0.45, 0.02, 0.4);
        #endif
        #ifdef USE_SHEEN
        material.sheenColor = mix(swTint, vec3(1.0), 0.3) * swB.y; material.sheenRoughness = 0.6;
        #endif
      }
      #include <lights_fragment_begin>`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif (swI >= 0) { reflectedLight.directDiffuse *= mix(0.35, 1.0, swSun); reflectedLight.directSpecular *= swSun; }');
  };
  m.customProgramCacheKey = () => `living|${key}`;
  m.needsUpdate = true;
  return u;
}

const linear = (hex) => new THREE.Color(hex);
function dress(o, env) {
  const list = o.userData.surfaces, m = o.material, u = layer(m), whole = list.length === 1 && o.userData.living;
  u.uSwN.value = Math.min(MAX, list.length);
  let clear = false;
  list.slice(0, MAX).forEach((s, i) => {
    const p = PRESETS[s.preset] ?? PRESETS.paint, tint = linear(s.color), own = linear(p.color), joint = linear(p.second);
    // a new colour carries over to joints that are only a shade of the surface itself; mortar and dark gaps stay
    if (['plaster', 'boucle', 'smooth', 'brushed'].includes(p.layer)) joint.setRGB(joint.r / own.r * tint.r, joint.g / own.g * tint.g, joint.b / own.b * tint.b);
    u.uSwFrom.value[i].fromArray(s.from);
    u.uSwTint.value[i].copy(tint);
    u.uSwJoint.value[i].copy(joint);
    u.uSwA.value[i].set(clamp(1 - s.gloss, 0.03, 1), s.metal, p.tile * s.tile, LAYER[p.layer]);
    u.uSwB.value[i].set(p.coat ?? 0, p.sheen ?? 0, whole ? 1 : p.opacity ?? 1, p.bump);
    u.uSwC.value[i].set(s.near ?? 6e-5, p.glow ?? 0);
    if (p.opacity && !whole) clear = true;
  });
  if (!m.clearcoat) { m.clearcoat = 0.01; m.needsUpdate = true; }
  if (!m.sheen) { m.sheen = 0.01; m.needsUpdate = true; }
  m.userData.livingSig = sig(o);
  m.userData.livingClear = clear;
  m.envMapIntensity = window.TechSparxEngine?.ENV_INTENSITY ?? 1.55;
  if (m.envMap !== env) { if (!m.envMap !== !env) m.needsUpdate = true; m.envMap = env; }
}
const sig = (o) => JSON.stringify(o.userData.surfaces);

/* ============================================================== blueprints */

const T_OUT = 0.14, T_IN = 0.06, STOREY = 3, FLOOR = 0.04, DOOR = 1.8, DOOR_H = 2.2;      // the frame takes 5 cm a side: 1.7 m clear

// Boxes for a straight wall with openings. axis x runs along x at z = at. Each box: x0 y0 z0 x1 y1 z1.
function wallBoxes(axis, a, b, at, t, y0, y1, holes) {
  const out = [], put = (u0, u1, v0, v1) => { if (u1 - u0 > 1e-3 && v1 - v0 > 1e-3) out.push(axis === 'x' ? [u0, v0, at - t / 2, u1, v1, at + t / 2] : [at - t / 2, v0, u0, at + t / 2, v1, u1]); };
  const mine = holes.filter((h) => h.axis === axis && Math.abs(h.at - at) < 0.2 && h.c > a && h.c < b && h.hi > y0 && h.lo < y1);
  const cuts = [...new Set([a, b, ...mine.flatMap((h) => [clamp(h.c - h.w / 2, a, b), clamp(h.c + h.w / 2, a, b)])])].sort((p, q) => p - q);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const u0 = cuts[i], u1 = cuts[i + 1], mid = (u0 + u1) / 2;
    let y = y0;
    for (const h of mine.filter((k) => Math.abs(k.c - mid) < k.w / 2).sort((p, q) => p.lo - q.lo)) { put(u0, u1, y, h.lo); y = Math.max(y, h.hi); }
    put(u0, u1, y, y1);
  }
  return out;
}
// A flat rectangle with a rectangular hole in it (the stairwell).
function deck([x0, z0, x1, z1], y0, y1, hole) {
  if (!hole || hole[0] >= x1 || hole[2] <= x0 || hole[1] >= z1 || hole[3] <= z0) return [[x0, y0, z0, x1, y1, z1]];
  const [a, b, c, d] = [Math.max(x0, hole[0]), Math.max(z0, hole[1]), Math.min(x1, hole[2]), Math.min(z1, hole[3])];
  return [[x0, y0, z0, a, y1, z1], [c, y0, z0, x1, y1, z1], [a, y0, z0, c, y1, b], [a, y0, d, c, y1, z1]].filter((k) => k[3] - k[0] > 1e-3 && k[5] - k[2] > 1e-3);
}
const boxGeo = ([x0, y0, z0, x1, y1, z1]) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const rb = (w, h, d, x, y, z, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
const cyl = (a, b, h, x, y, z, seg = 24) => new THREE.CylinderGeometry(a, b, h, seg).translate(x, y, z);

// Furniture faces +z and stands at the origin. Each piece is a list of [geometry, surface].
const FURNITURE = {
  sofa(c = '#d9cdb8') {
    const f = surf('boucle', { color: c }), leg = surf('walnut'), g = [];
    g.push([rb(2.2, 0.2, 0.9, 0, 0.24, 0, 0.06), f], [rb(2.2, 0.5, 0.24, 0, 0.55, -0.35, 0.1), f]);
    for (const s of [-1, 1]) g.push([rb(0.22, 0.44, 0.9, s * 1.0, 0.36, 0, 0.09), f], [rb(0.85, 0.17, 0.66, s * 0.44, 0.415, 0.09, 0.07), f], [rb(0.82, 0.42, 0.17, s * 0.44, 0.67, -0.2, 0.08), f]);
    for (const x of [-0.98, 0.98]) for (const z of [-0.36, 0.36]) g.push([cyl(0.025, 0.018, 0.14, x, 0.07, z, 12), leg]);
    return g;
  },
  armchair() {
    const f = surf('boucle', { color: '#9fae9a' }), leg = surf('walnut'), g = [[rb(0.86, 0.2, 0.82, 0, 0.26, 0, 0.07), f], [rb(0.86, 0.56, 0.2, 0, 0.58, -0.32, 0.09), f], [rb(0.54, 0.16, 0.6, 0, 0.43, 0.06, 0.07), f]];
    for (const s of [-1, 1]) g.push([rb(0.16, 0.36, 0.8, s * 0.36, 0.42, 0, 0.07), f]);
    for (const x of [-0.34, 0.34]) for (const z of [-0.32, 0.32]) g.push([cyl(0.024, 0.016, 0.17, x, 0.085, z, 12), leg]);
    return g;
  },
  coffeetable() {
    const w = surf('walnut'), g = [[rb(1.15, 0.05, 0.62, 0, 0.4, 0, 0.02), w], [rb(1.0, 0.03, 0.48, 0, 0.16, 0, 0.012), w]];
    for (const x of [-0.5, 0.5]) for (const z of [-0.24, 0.24]) g.push([rb(0.05, 0.39, 0.05, x, 0.195, z, 0.012), w]);
    return g;
  },
  table() {
    const w = surf('walnut'), g = [[rb(1.8, 0.05, 0.9, 0, 0.745, 0, 0.02), w], [rb(1.6, 0.08, 0.7, 0, 0.68, 0, 0.012), w]];
    for (const x of [-0.8, 0.8]) for (const z of [-0.36, 0.36]) g.push([cyl(0.035, 0.022, 0.72, x, 0.36, z, 16), w]);
    return g;
  },
  chair() {
    const w = surf('walnut'), f = surf('boucle', { color: '#c9bda8' }), g = [[rb(0.44, 0.06, 0.44, 0, 0.46, 0, 0.028), f], [rb(0.42, 0.26, 0.035, 0, 0.8, -0.2, 0.015), w]];
    for (const x of [-0.18, 0.18]) g.push([cyl(0.018, 0.014, 0.44, x, 0.22, 0.18, 12), w], [cyl(0.018, 0.014, 0.92, x, 0.46, -0.2, 12), w]);
    return g;
  },
  island() {
    const top = surf('marble'), body = surf('oak', { color: '#8f6a45' }), tap = surf('titanium');
    const arch = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(-0.5, 0.95, -0.22), V3(-0.5, 1.24, -0.22), V3(-0.5, 1.33, -0.12), V3(-0.5, 1.24, -0.03)]), 24, 0.013, 10);
    return [[rb(2, 0.05, 0.95, 0, 0.925, 0, 0.012), top], [rb(1.8, 0.86, 0.75, 0, 0.45, 0, 0.012), body], [arch, tap], [rb(0.5, 0.012, 0.38, -0.5, 0.952, 0.05, 0.005), tap]];
  },
  counter() {
    const top = surf('marble'), body = surf('paint', { color: '#50605a' }), metal = surf('titanium'), g = [[rb(2.4, 0.04, 0.62, 0, 0.92, 0, 0.01), top], [rb(2.4, 0.86, 0.58, 0, 0.47, 0, 0.008), body], [rb(2.4, 0.62, 0.34, 0, 1.85, -0.13, 0.008), body]];
    for (let i = 0; i < 4; i++) g.push([rb(0.24, 0.015, 0.02, -0.9 + i * 0.6, 0.74, 0.3, 0.006), metal], [rb(0.16, 0.015, 0.02, -0.9 + i * 0.6, 1.6, 0.05, 0.006), metal]);
    g.push([rb(0.6, 0.012, 0.5, 0.6, 0.945, 0, 0.004), surf('smoked', { preset: 'iron' })]);
    return g;
  },
  bed() {
    const w = surf('walnut'), sheet = surf('boucle', { color: '#efeae0' }), cover = surf('boucle', { color: '#5f7488' });
    return [[rb(1.75, 0.2, 2.1, 0, 0.2, 0, 0.03), w], [rb(1.75, 0.9, 0.09, 0, 0.55, -1.05, 0.03), w], [rb(1.62, 0.24, 1.98, 0, 0.4, 0.02, 0.09), sheet], [rb(1.68, 0.1, 1.35, 0, 0.52, 0.34, 0.05), cover],
      [rb(0.66, 0.15, 0.42, -0.4, 0.58, -0.72, 0.07), sheet], [rb(0.66, 0.15, 0.42, 0.4, 0.58, -0.72, 0.07), sheet]];
  },
  nightstand() { return [[rb(0.46, 0.5, 0.4, 0, 0.27, 0, 0.015), surf('walnut')], [rb(0.12, 0.014, 0.02, 0, 0.36, 0.205, 0.005), surf('titanium')], [cyl(0.05, 0.06, 0.02, 0, 0.53, 0, 20), surf('iron')], [cyl(0.008, 0.008, 0.2, 0, 0.63, 0, 10), surf('iron')], [cyl(0.07, 0.1, 0.15, 0, 0.78, 0, 24), surf('lamp')]]; },
  bookshelf() {
    const w = surf('walnut'), g = [[rb(1.1, 1.95, 0.02, 0, 0.98, -0.15, 0.004), w]], ink = ['#7a2f2a', '#2f4b63', '#c9b183', '#3f5742'];
    for (const x of [-0.54, 0.54]) g.push([rb(0.03, 1.95, 0.32, x, 0.98, 0, 0.006), w]);
    for (let r = 0; r < 5; r++) {
      g.push([rb(1.08, 0.028, 0.31, 0, 0.05 + r * 0.46, 0, 0.005), w]);
      if (r === 4) break;
      for (let k = 0, x = -0.48; x < 0.3 + (r % 2) * 0.16; k++) { const t = 0.028 + ((k * 7 + r * 5) % 4) * 0.009, h = 0.23 + ((k * 5 + r * 3) % 5) * 0.025; g.push([rb(t, h, 0.2, x + t / 2, 0.066 + r * 0.46 + h / 2, 0.02, 0.004), surf('paint', { color: ink[(k + r) % 4] })]); x += t + 0.003; }
    }
    return g;
  },
  desk() { const w = surf('oak', { color: '#a77b50' }), i = surf('iron'), g = [[rb(1.4, 0.04, 0.66, 0, 0.74, 0, 0.01), w], [rb(0.62, 0.36, 0.025, 0, 1.06, -0.18, 0.01), i], [rb(0.05, 0.14, 0.03, 0, 0.83, -0.19, 0.008), i], [rb(0.24, 0.012, 0.18, 0, 0.766, -0.17, 0.005), i]]; for (const x of [-0.64, 0.64]) for (const z of [-0.28, 0.28]) g.push([rb(0.035, 0.72, 0.035, x, 0.36, z, 0.006), i]); return g; },
  till() { return [[rb(2.4, 0.95, 0.62, 0, 0.475, 0, 0.015), surf('oak', { color: '#94704a' })], [rb(2.5, 0.05, 0.72, 0, 0.975, 0, 0.012), surf('marble')], [rb(0.3, 0.22, 0.03, 0.7, 1.13, -0.05, 0.01), surf('iron')]]; },
  display() { const g = [], m = surf('iron'), w = surf('oak'); for (const x of [-0.7, 0.7]) for (const z of [-0.18, 0.18]) g.push([rb(0.03, 1.7, 0.03, x, 0.85, z, 0.005), m]); for (let r = 0; r < 4; r++) { g.push([rb(1.44, 0.03, 0.42, 0, 0.3 + r * 0.45, 0, 0.006), w]); for (let k = 0; k < 4; k++) g.push([cyl(0.07, 0.08, 0.2, -0.5 + k * 0.33, 0.415 + r * 0.45, 0, 18), surf('clearcoat', { color: ['#c9a24a', '#42706c'][(k + r) % 2] })]); } return g; },
  rug(c = '#7d4a3d') { return [[rb(2.8, 0.016, 1.9, 0, 0.008, 0, 0.007), surf('boucle', { color: c })], [rb(2.55, 0.018, 1.65, 0, 0.01, 0, 0.007), surf('boucle', { color: '#d8c7a8' })]]; },
  pendant() {
    const shade = new THREE.LatheGeometry([[0.03, 0.2], [0.05, 0.2], [0.12, 0.16], [0.2, 0.06], [0.23, 0], [0.22, 0], [0.19, 0.055], [0.11, 0.15], [0.03, 0.185]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
    return [[shade, surf('iron')], [cyl(0.006, 0.006, 0.55, 0, 0.47, 0, 8), surf('iron')], [cyl(0.05, 0.05, 0.02, 0, 0.74, 0, 20), surf('iron')], [new THREE.SphereGeometry(0.065, 20, 14).translate(0, 0.06, 0), surf('lamp')]];
  },
};
const NAMES = { sofa: 'Bouclé Sofa', armchair: 'Bouclé Armchair', coffeetable: 'Walnut Coffee Table', table: 'Walnut Dining Table', chair: 'Walnut Dining Chair', island: 'Marble Kitchen Island', counter: 'Kitchen Counter', bed: 'Walnut Bed', nightstand: 'Nightstand', bookshelf: 'Walnut Bookcase', desk: 'Oak Desk', till: 'Shop Counter', display: 'Display Shelves', rug: 'Woven Rug', pendant: 'Pendant Light' };

// What each building is. Rooms: [name, x0, z0, x1, z1, floor surface, wall surface]. Doors: [axis, at, centre].
// Windows: [axis, at, centre, width, sill, height]. Furniture: [kind, x, z, quarter turns, option].
const HOUSE = {
  w: 10, d: 8, storeys: 1, out: ['brick'], roof: 'gable',
  rooms: [['Living Room', -5, -4, 0.6, 4, 'oak', 'plaster'], ['Kitchen', 0.6, 0, 5, 4, 'marble', 'plaster'], ['Bedroom', 0.6, -4, 5, 0, 'oak', 'plaster']],
  doors: [['x', 4, -2.6], ['z', 0.6, 2.4], ['z', 0.6, -1.4]],
  windows: [['x', 4, -0.6, 1.4, 0.9, 1.3], ['x', 4, 2.8, 1.8, 1.05, 1.15], ['z', -5, -1.6, 2.2, 0.6, 1.7], ['z', -5, 1.8, 1.6, 0.9, 1.3], ['x', -4, -2.6, 2.2, 0.7, 1.6], ['x', -4, 2.8, 1.6, 0.9, 1.3], ['z', 5, 2, 1.4, 1.05, 1.1]],
  stuff: [['rug', -2.7, -2, 0], ['sofa', -2.7, -3.3, 0], ['coffeetable', -2.7, -2, 0], ['armchair', -4.4, -1.6, 1], ['bookshelf', -0.4, -3.74, 0], ['table', -3.6, 1.3, 1], ['chair', -4.45, 0.9, 1], ['chair', -4.45, 1.7, 1], ['chair', -2.75, 0.9, 3], ['chair', -2.75, 1.7, 3],
    ['counter', 3.0, 0.42, 0], ['island', 3.1, 2.3, 0], ['bed', 3.4, -2.8, 0], ['nightstand', 2.15, -3.6, 0], ['nightstand', 4.65, -3.6, 0]],
  lamps: [[-2.7, -2], [-3.6, 1.3], [3.1, 2.3], [3, -2]],
};
const PLANS = {
  sunlit_family_house: HOUSE,
  timber_lake_cabin: {
    w: 7, d: 6, storeys: 1, out: ['boards'], roof: 'gable', roofLook: ['shingle', { color: '#3f4a3f' }], chimney: true,
    rooms: [['Great Room', -3.5, -3, 0.8, 3, 'boards', 'boards'], ['Sleeping Nook', 0.8, -3, 3.5, 3, 'boards', 'plaster']],
    doors: [['x', 3, -1.6], ['z', 0.8, 1.4]],
    windows: [['z', -3.5, 0, 1.8, 0.8, 1.4], ['x', 3, 2.1, 1.2, 0.9, 1.2], ['x', -3, -1.4, 2, 0.8, 1.4], ['z', 3.5, -1, 1.4, 0.9, 1.2]],
    stuff: [['rug', -1.5, -1, 0, '#4b5a49'], ['sofa', -1.5, -2.4, 0, '#8a6f55'], ['coffeetable', -1.5, -1.1, 0], ['armchair', -2.9, 0.4, 1], ['bookshelf', 0.2, -2.78, 0], ['bed', 2.25, -1.8, 0]],
    lamps: [[-1.5, -1], [2.1, 0.6]],
  },
  corner_street_shop: {
    w: 8, d: 7, storeys: 1, out: ['brick', { color: '#5f3a30' }], roof: 'flat', awning: true,
    rooms: [['Shop Floor', -4, -1.4, 4, 3.5, 'marble', 'plaster'], ['Back Room', -4, -3.5, 4, -1.4, 'oak', 'plaster']],
    doors: [['x', 3.5, 0], ['x', -1.4, 2.4]],
    windows: [['x', 3.5, -2.5, 2.3, 0.35, 2.05], ['x', 3.5, 2.5, 2.3, 0.35, 2.05], ['z', -4, 1.4, 2, 0.9, 1.4], ['x', -3.5, -2, 1.4, 1, 1.1]],
    stuff: [['till', -1.4, -0.4, 0], ['display', -3.55, 1.2, 1], ['display', 3.55, 0.9, 3], ['rug', 0, 1.9, 0, '#2f4b63'], ['desk', -2.4, -3.0, 0], ['chair', -2.4, -2.3, 2], ['bookshelf', 1.0, -3.28, 0]],
    lamps: [[-2, 1.4], [2, 1.4], [-1, -2.4]],
  },
  brick_townhouse: { storeys: 2, out: ['brick', { color: '#84483a' }], tall: true },
  marble_view_tower: { storeys: 4, out: ['marble', { color: '#cfcac0', tile: 0.7 }], tall: true, big: true },
};
// Townhouses and towers: a lobby below, a home above, and stairs all the way up.
const LOWER = [['rug', 0.6, 1.3, 0, '#2f4b63'], ['sofa', 3.2, 1.3, 3], ['coffeetable', 1.6, 1.3, 1], ['bookshelf', -1.9, 3.72, 2], ['desk', -3.1, 0.6, 1]];
const UPPER = [['rug', 1.2, 1.4, 1], ['sofa', 3.25, 1.4, 3], ['coffeetable', 1.9, 1.4, 1], ['bed', -2.5, 2.75, 2], ['nightstand', -3.65, 3.6, 2], ['armchair', 0.2, 3.3, 2]];
function tallPlan(p) {
  const w = 8, d = 8, rooms = [], doors = [['x', 4, 0]], windows = [], stuff = [], lamps = [];
  for (let s = 0; s < p.storeys; s++) {
    rooms.push([s ? `Level ${s + 1}` : 'Lobby', -4, -4, 4, 4, s ? 'oak' : 'marble', 'plaster', s]);
    for (const c of s ? [-2.4, 0, 2.4] : [-2.6, 2.6]) windows.push(['x', 4, c, p.big ? 2 : 1.4, p.big ? 0.4 : 0.8, p.big ? 2.1 : 1.5, s]);
    for (const c of [-0.2, 2.4]) windows.push(['z', 4, c, p.big ? 2 : 1.4, p.big ? 0.4 : 0.9, p.big ? 2.1 : 1.4, s], ['z', -4, c, 1.4, 0.9, 1.4, s]);
    (s ? UPPER : LOWER).forEach((f) => stuff.push([...f.slice(0, 4), f[4], s]));
    lamps.push([1.4, 1.4, s], [-2, 1.6, s]);
  }
  return { ...p, w, d, rooms, doors, windows, stuff, lamps, roof: 'flat', stairs: true };
}

// Turns a plan into parts, in the building's own space with the ground at y = 0.
function blueprint(id, look = {}) {
  let p = PLANS[id];
  if (p.tall) p = tallPlan(p);
  p = { ...p, ...look };
  const { w, d, storeys } = p, W = w / 2, D = d / 2, parts = [], out = surf(p.out[0], p.out[1]);
  const base = (s) => FLOOR + s * STOREY, top = storeys * STOREY - 0.02;
  const holes = [
    ...p.doors.map(([axis, at, c, s = 0]) => ({ axis, at, c, w: DOOR, lo: -1, hi: base(s) + DOOR_H, door: true, y: base(s) })),
    ...p.windows.map(([axis, at, c, ww, sill, h, s = 0]) => ({ axis, at, c, w: ww, lo: base(s) + sill, hi: base(s) + sill + h })),
  ];
  const part = (name, role, boxes, look1, more = {}) => boxes.length && parts.push({ name, role, geos: boxes.map((b) => [boxGeo(b), look1]), solids: ['wall', 'glass'].includes(role) ? boxes : null, ...more });

  // the outside: one skin per side
  const o = T_OUT / 2;
  const side = (n, axis, at, a, b) => part(`${n} Outside Wall`, 'wall', wallBoxes(axis, a, b, at, T_OUT, 0, top, holes), out);
  side('Front', 'x', D + o, -W - T_OUT, W + T_OUT); side('Back', 'x', -D - o, -W - T_OUT, W + T_OUT);
  side('Left', 'z', -W - o, -D, D); side('Right', 'z', W + o, -D, D);

  // stairs climb along the back wall; the hole above them leaves headroom
  const run = 4.05, n = 15, sx = -2.05, z0 = -D + T_IN + 0.02, z1 = z0 + 1.35, well = p.stairs ? [sx + 0.95, -D, sx + run + 0.02, z1 + 0.06] : null;
  // rooms: floor, ceiling and four inner walls each
  for (const [name, x0, za, x1, zb, floorLook, wallLook, s = 0] of p.rooms) {
    const y = base(s), hi = y + STOREY - 0.24, t = T_IN / 2, up = s + 1 < storeys ? well : null;
    const f = deck([x0, za, x1, zb], s ? y - 0.2 : 0, y, s ? well : null);
    part(`${name} Floor`, 'floor', f, surf(floorLook), { floors: f.map((b) => [b[0], b[2], b[3], b[5], b[4]]) });
    part(`${name} Ceiling`, 'ceiling', deck([x0, za, x1, zb], hi, hi + 0.03, up), surf('plaster', { color: '#f4f0e8' }));
    const inner = (n2, axis, at, a, b) => part(`${name} ${n2} Wall`, 'wall', wallBoxes(axis, a, b, at, T_IN, y, hi, holes), surf(wallLook, wallLook === 'plaster' && s % 2 ? { color: '#d9dcd6' } : {}), { inside: true });
    inner('Front', 'x', zb - t, x0, x1); inner('Back', 'x', za + t, x0, x1);
    inner('Left', 'z', x0 + t, za + T_IN, zb - T_IN); inner('Right', 'z', x1 - t, za + T_IN, zb - T_IN);
    if (up) {
      // close the edge of the slab around the stairwell, and rail it off above
      const e = surf('plaster', { color: '#f4f0e8' }), yy = y + STOREY;
      part('Stairwell Edge', 'trim', [[well[0] - 0.02, hi, z1 + 0.06, well[2], yy - 0.02, z1 + 0.09], [well[0] - 0.03, hi, -D, well[0], yy - 0.02, z1 + 0.06], [well[2], hi, -D, well[2] + 0.03, yy - 0.02, z1 + 0.06]], e);
      const rail = [];
      for (let k = 0; k <= 6; k++) { const x = well[0] + (well[2] - well[0]) * (k / 6); rail.push([x - 0.012, yy, z1 + 0.08, x + 0.012, yy + 0.95, z1 + 0.104]); }
      rail.push([well[0] - 0.012, yy + 0.95, z1 + 0.07, well[2] + 0.012, yy + 0.99, z1 + 0.115]);
      parts.push({ name: 'Stair Railing', role: 'rail', geos: rail.map((b) => [boxGeo(b), surf('iron')]), solids: [[well[0], yy, z1 + 0.06, well[2], yy + 1, z1 + 0.12]] });
      const treads = Array.from({ length: n }, (_, k) => [sx + (k * run) / n, y + ((k + 1) * STOREY) / n - 0.05, z0, sx + ((k + 1) * run) / n + 0.03, y + ((k + 1) * STOREY) / n, z1]);
      const beam = new THREE.BoxGeometry(Math.hypot(run, STOREY), 0.2, 0.05).rotateZ(Math.atan2(STOREY, run));
      parts.push({ name: 'Oak Stairs', role: 'stairs', geos: [...treads.map((b) => [boxGeo(b), surf('walnut')]), ...[z0 + 0.03, z1 - 0.03].map((z) => [beam.clone().translate(sx + run / 2, y + STOREY / 2 - 0.08, z), surf('iron')])],
        floors: treads.map((b) => [b[0], b[2], b[3], b[5], b[4]]) });
    }
  }

  // door linings, window frames and the glass
  const trim = [], frames = [];
  for (const h of holes) {
    const outer = Math.abs(Math.abs(h.at) - (h.axis === 'x' ? D : W)) < 0.01, mid = outer ? h.at + Math.sign(h.at) * (T_OUT - T_IN) / 2 : h.at, t = outer ? 0.24 : 0.16;
    const bar = (u0, u1, v0, v1, dd = t) => (h.axis === 'x' ? [u0, v0, mid - dd / 2, u1, v1, mid + dd / 2] : [mid - dd / 2, v0, u0, mid + dd / 2, v1, u1]);
    const a = h.c - h.w / 2, b = h.c + h.w / 2, k = 0.05;
    if (h.door) { trim.push(bar(a, a + k, h.y, h.hi), bar(b - k, b, h.y, h.hi), bar(a, b, h.hi - k, h.hi)); if (outer) parts.push({ name: 'Front Step', role: 'floor', geos: [[boxGeo(bar(a, b, 0, FLOOR, 0.3)), surf('marble', { color: '#b9b4aa', gloss: 0.45 })]], floors: [bar(a, b, 0, FLOOR, 0.3)].map((q) => [q[0], q[2], q[3], q[5], q[4]]) }); continue; }
    frames.push(bar(a, a + k, h.lo, h.hi), bar(b - k, b, h.lo, h.hi), bar(a, b, h.hi - k, h.hi), bar(a - 0.04, b + 0.04, h.lo, h.lo + k, t + 0.08));
    if (h.w > 1.3) frames.push(bar(h.c - 0.02, h.c + 0.02, h.lo, h.hi, 0.06));
    part('Window Glass', 'glass', [bar(a + k, b - k, h.lo + k, h.hi - k, 0.014)], surf('clearglass'));
  }
  part('Door Frames', 'trim', trim, surf('walnut'));
  part('Window Frames', 'trim', frames, surf('iron'));

  // the roof
  const H = top, roofLook = surf(...(p.roofLook ?? ['shingle']));
  if (p.roof === 'gable') {
    const rise = d * 0.32, over = 0.45, run2 = D + over, tilt = Math.atan2(rise, D), len = Math.hypot(run2, rise * run2 / D) + 0.06, geos = [];
    for (const s of [-1, 1]) geos.push([new THREE.BoxGeometry(w + 1, 0.14, len).rotateX(s * tilt).translate(0, H + rise - (rise * run2 / D) / 2 + 0.1, s * run2 / 2), roofLook]);
    parts.push({ name: 'Shingle Roof', role: 'roof', geos: [...geos, [new THREE.BoxGeometry(w + 1.02, 0.1, 0.2).translate(0, H + rise + 0.17, 0), roofLook]] });
    const tri = new THREE.Shape([new THREE.Vector2(-D - T_OUT, 0), new THREE.Vector2(D + T_OUT, 0), new THREE.Vector2(0, rise * (1 + T_OUT / D))]);
    for (const s of [-1, 1]) parts.push({ name: `${s < 0 ? 'Left' : 'Right'} Gable`, role: 'roof', geos: [[new THREE.ExtrudeGeometry(tri, { depth: T_OUT, bevelEnabled: false }).rotateY(PI / 2).translate(s < 0 ? -W - T_OUT : W, H, 0), out]] });
  } else {
    const e = W + T_OUT, f = D + T_OUT;
    parts.push({ name: 'Flat Roof', role: 'roof', geos: [[boxGeo([-e, H, -f, e, H + 0.18, f]), surf('plaster', { color: '#8e8c86' })]], floors: [[-e, -f, e, f, H + 0.18]] });
    parts.push({ name: 'Roof Parapet', role: 'roof', geos: [[-e - 0.05, H, f - 0.12, e + 0.05, H + 0.8, f + 0.05], [-e - 0.05, H, -f - 0.05, e + 0.05, H + 0.8, -f + 0.12], [-e - 0.05, H, -f, -e + 0.12, H + 0.8, f], [e - 0.12, H, -f, e + 0.05, H + 0.8, f]].map((b) => [boxGeo(b), out]) });
  }
  if (p.chimney) parts.push({ name: 'Stone Chimney', role: 'wall', geos: [[boxGeo([-W - 0.85, 0, -1.75, -W - T_OUT, H + 2.4, -0.95]), surf('brick', { color: '#8b857a' })]], solids: [[-W - 0.85, 0, -1.75, -W - T_OUT, H + 2.4, -0.95]] });
  if (p.awning) parts.push({ name: 'Canvas Awning', role: 'trim', geos: [[new THREE.BoxGeometry(w - 0.4, 0.04, 1.3).rotateX(0.32).translate(0, 2.72, D + T_OUT + 0.6), surf('boucle', { color: '#2d5a50' })]] });

  // furniture and lights
  for (const [kind, x, z, q = 0, option, s = 0] of p.stuff) parts.push({ name: NAMES[kind], role: kind === 'rug' ? 'rug' : 'furniture', geos: FURNITURE[kind](option), move: [x, base(s), z, (q * PI) / 2], loose: true });
  for (const [x, z, s = 0] of p.lamps) parts.push({ name: NAMES.pendant, role: 'lamp', geos: FURNITURE.pendant(), move: [x, base(s) + STOREY - 0.24 - 0.75, z, 0], light: [0, 0.02, 0] });
  return { parts, w: w + 1.4, d: d + 1.8, h: H };
}

// One mesh for a part: every colour region gets its own exact vertex colour, so it can be told apart and changed.
function bake(p) {
  const surfaces = [], byKey = new Map(), geos = [];
  for (const [g, s] of p.geos) {
    const key = JSON.stringify(s);
    if (!byKey.has(key)) {
      const c = linear(s.color);
      while (surfaces.some((k) => Math.hypot(k.from[0] - c.r, k.from[1] - c.g, k.from[2] - c.b) < 0.011)) c.b += c.b > 0.5 ? -0.013 : 0.013;
      byKey.set(key, c);
      surfaces.push({ ...s, from: [c.r, c.g, c.b].map(Math.fround) });
    }
    const flat = standardize(g, 0xffffff), c = byKey.get(key), a = flat.attributes.color;
    for (let i = 0; i < a.count; i++) a.setXYZ(i, c.r, c.g, c.b);
    geos.push(flat);
    g.dispose();
  }
  const geometry = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  if (p.move) geometry.rotateY(p.move[3]).translate(p.move[0], p.move[1], p.move[2]);
  const off = centerGeometry(geometry), cut = (b) => [b[0] - off.x, b[1] - off.y, b[2] - off.z, b[3] - off.x, b[4] - off.y, b[5] - off.z];
  let solids = p.solids?.map(cut) ?? null;
  if (p.role === 'furniture') { const { min, max } = geometry.boundingBox; solids = [[min.x, min.y, min.z, max.x, max.y, max.z]]; }
  const living = { role: p.role };
  if (p.inside) living.inside = true;
  if (solids) living.solids = solids;
  if (p.floors) living.floors = p.floors.map((f) => [f[0] - off.x, f[1] - off.z, f[2] - off.x, f[3] - off.z, f[4] - off.y]);
  if (p.light) living.light = [0, (p.move[1] + 0.02) - off.y, 0];
  return { geometry, at: off, living, surfaces };
}

/* ============================================ what the library asks for */

const PACK = { label: 'Walk-In Homes', base: 'living:', files: Object.keys(PLANS) };
const PAINT = { red: '#8c2f2a', blue: '#2f5273', green: '#39604a', yellow: '#b98e33', orange: '#b0602c', purple: '#5a4377', white: '#d7d5cf', black: '#24262a' };
// Older library names that used to be solid blocks now open the matching walk-in plan.
function match(url) {
  const file = String(url).split('/').pop();
  if (url.startsWith('living:')) return PLANS[url.slice(7)] ? { id: url.slice(7), look: {} } : null;
  const cottage = /([a-z]+)_roof_(cream|white|brick|stone)_cottage$/.exec(file);
  if (cottage) {
    const walls = { cream: ['plaster', { color: '#e5d8bb' }], white: ['plaster', { color: '#eeece6' }], brick: ['brick'], stone: ['brick', { color: '#8f8a80' }] };
    return { id: 'timber_lake_cabin', look: { out: walls[cottage[2]], roofLook: ['shingle', { color: PAINT[cottage[1]] ?? '#4d535c' }] } };
  }
  const village = /^building_(home_A|home_B|tavern|tower_A|tower_B)_/.exec(file);
  if (village) return { id: { home_A: 'sunlit_family_house', home_B: 'timber_lake_cabin', tavern: 'brick_townhouse', tower_A: 'marble_view_tower', tower_B: 'marble_view_tower' }[village[1]], look: village[1] === 'tower_B' ? { out: ['brick', { color: '#6f6a62' }], storeys: 3 } : {} };
  return null;
}
// A small stand-in for the library card.
function libraryScene(url) {
  const m = match(url);
  if (!m) return null;
  const g = new THREE.Group(), mats = [];
  for (const p of blueprint(m.id, m.look).parts) {
    if (p.loose || p.role === 'ceiling') { p.geos.forEach(([x]) => x.dispose()); continue; }
    const { geometry, at, surfaces } = bake(p), s = PRESETS[surfaces[0].preset];
    const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1 - s.gloss, metalness: s.metal, clearcoat: s.coat ?? 0, transparent: !!s.opacity, opacity: s.opacity ?? 1 });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.copy(at);
    mats.push(mat);
    g.add(mesh);
  }
  g.userData.dispose = () => { g.traverse((c) => c.geometry?.dispose()); mats.forEach((x) => x.dispose()); };
  return g;
}

/* ===================================================================== app */

function init(app) {
  effects = app.effects ?? null;
  const { $, state, world, scene, camera, renderer } = app;

  /* ------------------------------------------------------ putting one down */

  function freeSpot(w, d) {
    const taken = world.children.filter((o) => !o.userData.hole).map((o) => app.worldBox(o));
    for (let ring = 0; ring < 14; ring++) for (let k = 0; k < (ring ? ring * 8 : 1); k++) {
      const a = (k / (ring ? ring * 8 : 1)) * PI * 2, x = Math.round(Math.cos(a) * ring * 1.5), z = Math.round(Math.sin(a) * ring * 1.5);
      const area = new THREE.Box3(V3(x - w / 2, 0.02, z - d / 2), V3(x + w / 2, 4, z + d / 2));
      if (!taken.some((b) => b.intersectsBox(area))) return V3(x, 0, z);
    }
    return V3();
  }

  function spawn(url, name) {
    const m = match(url);
    if (!m) return false;
    const plan = blueprint(m.id, m.look), at = freeSpot(plan.w, plan.d), link = Math.random().toString(36).slice(2, 8);
    app.pushUndo();
    const made = plan.parts.map((p) => {
      const b = bake(p), opacity = b.surfaces.length === 1 ? PRESETS[b.surfaces[0].preset].opacity ?? 1 : 1;
      const o = app.addObject(b.geometry, p.name, { living: { ...b.living, home: link }, surfaces: b.surfaces, opacity, free: !p.loose, link: p.loose ? null : link });
      o.position.copy(at).add(b.at);
      o.updateMatrixWorld();
      dress(o, scene.environment);
      return o;
    });
    // furniture stands on the floor under it, so it comes along when the building is moved
    const floors = made.filter((o) => o.userData.living.role === 'floor' && o.userData.name !== 'Front Step');
    for (const o of made) {
      if (o.userData.free) continue;
      const box = app.worldBox(o), c = box.getCenter(V3()), f = floors.find((q) => { const b = app.worldBox(q); return c.x > b.min.x && c.x < b.max.x && c.z > b.min.z && c.z < b.max.z && Math.abs(b.max.y - box.min.y) < 0.1; });
      if (f) app.attach(o, f, V3(o.position.x, box.min.y, o.position.z), V3(0, 1, 0));
    }
    app.revision++;
    app.select(null);
    // stand back far enough to see it
    const c = app.controls;
    c.target.set(at.x, plan.h * 0.42, at.z);
    const reach = Math.hypot(plan.w, plan.d, plan.h) * 1.75;
    camera.position.set(at.x + reach * 0.5, plan.h * 0.42 + reach * 0.36, at.z + reach * 0.8);
    c.update();
    app.toast(`${name} added. Click any surface to change it, or play as a person and walk in.`);
    return true;
  }

  /* --------------------------------------------- standing and bumping */

  const inv = new THREE.Matrix4(), p = V3(), q = V3();
  const solidsOf = (o) => o.userData.living?.solids ?? (o.userData.living ? [] : window.TechSparxArchitecture?.solidsOf?.(o)) ?? null;
  const floorsOf = (o) => o.userData.living?.floors ?? window.TechSparxArchitecture?.floorsOf?.(o) ?? null;
  // The highest floor or stair under a point that is no more than a step up.
  function groundAt(x, z, y, reach = 0.45) {
    let best = app.terrain?.heightAt(x, z) ?? 0;             // hills made with the ground brush (play-kit.js)
    for (const o of world.children) {
      const list = o.visible && floorsOf(o);
      if (!list?.length) continue;
      inv.copy(o.matrixWorld).invert();
      p.set(x, y, z).applyMatrix4(inv);
      for (const f of list) {
        if (p.x < f[0] || p.x > f[2] || p.z < f[1] || p.z > f[3]) continue;
        const h = q.set(p.x, f[4], p.z).applyMatrix4(o.matrixWorld).y;
        if (h <= y + reach && h > best) best = h;
      }
    }
    return best;
  }
  const ray = new THREE.Raycaster(), box = new THREE.Box3();
  // Pushes an upright round body of radius r out of everything solid between y + 0.4 and y + tall. It slides along walls.
  function collide(at, y, r, tall, skip = null) {
    const near = world.children.filter((o) => {
      if (o === skip || !o.visible || o.userData.hole || o.userData.person || o.userData.socket || o.userData.ground || o.userData.play || o.userData.roof || (o.userData.fixture?.type === 'door' && o.userData.fixture.open > 0.5)) return false;
      const s = solidsOf(o);
      if (s && !s.length) return false;
      box.copy(app.worldBox(o));
      return box.max.y > y + 0.4 && box.min.y < y + tall && at.x > box.min.x - r && at.x < box.max.x + r && at.z > box.min.z - r && at.z < box.max.z + r;
    });
    let hit = null;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const o of near) {
        const solids = solidsOf(o);
        if (solids) {
          const s = o.getWorldScale(q).clone();
          inv.copy(o.matrixWorld).invert();
          for (const b of solids) {
            p.set(at.x, y, at.z).applyMatrix4(inv);
            if (b[4] < p.y + 0.4 / s.y || b[1] > p.y + tall / s.y) continue;
            const cx = clamp(p.x, b[0], b[3]), cz = clamp(p.z, b[2], b[5]), dx = (p.x - cx) * s.x, dz = (p.z - cz) * s.z, dd = Math.hypot(dx, dz);
            if (dd >= r) continue;
            if (dd > 1e-5) { p.x = cx + (dx / dd) * r / s.x; p.z = cz + (dz / dd) * r / s.z; } else {
              const out = [[p.x - b[0], 0, -1], [b[3] - p.x, 0, 1], [p.z - b[2], 2, -1], [b[5] - p.z, 2, 1]].sort((m, n) => m[0] - n[0])[0];
              if (out[1]) p.z += out[2] * (out[0] + r / s.z); else p.x += out[2] * (out[0] + r / s.x);
            }
            p.applyMatrix4(o.matrixWorld);
            at.x = p.x; at.z = p.z;
            moved = true; hit = o;
          }
        } else if (pass === 0) {
          for (const h of [0.45, 1.1, tall - 0.2]) for (let k = 0; k < 10; k++) {                // any other shape: feel around for its real surface
            const a = (k / 10) * PI * 2;
            ray.set(p.set(at.x, y + h, at.z), q.set(Math.cos(a), 0, Math.sin(a)));
            ray.far = r;
            const f = ray.intersectObject(o, false)[0];
            if (!f) continue;
            at.x -= Math.cos(a) * (r - f.distance); at.z -= Math.sin(a) * (r - f.distance);
            hit = o;
          }
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  /* --------------------------------------------------- lights and shades */

  const lamps = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffc98a, 0, 7.5, 1.7); scene.add(l); return l; });
  const coneMaterial = effects ? new THREE.MeshBasicMaterial({ color: 0xffbd6b, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }) : new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float vH; varying vec3 vN, vE; void main() { vH = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying float vH; varying vec3 vN, vE; void main() { float soft = pow(abs(dot(normalize(vN), normalize(vE))), 1.6); gl_FragColor = vec4(vec3(1.0, 0.74, 0.42) * pow(max(vH, 0.0), 1.7) * soft * 0.3, 1.0); }',
  });
  const coneGeo = new THREE.CylinderGeometry(0.2, 0.95, 1.7, 36, 1, true).translate(0, -0.85, 0), cones = [];
  const coneBox = new THREE.Group();
  scene.add(coneBox);
  app.overlays?.push(coneBox);
  app.hiddenInPictures?.push(() => [coneBox]);
  const spot = V3(), lightOf = (o) => o.userData.living?.light ?? window.TechSparxArchitecture?.lightOf?.(o) ?? null;
  let lampTick = 0, lit = [];
  function lighting(dt) {
    if (lampTick++ % 15 === 0) {
      lit = world.children.filter((o) => o.visible && lightOf(o));
      const from = app.walking ? camera.position : app.controls.target;
      lit.sort((a, b) => a.position.distanceToSquared(from) - b.position.distanceToSquared(from));
    }
    while (cones.length < Math.min(12, lit.length)) { const c = new THREE.Mesh(coneGeo, coneMaterial); c.raycast = () => {}; coneBox.add(c); cones.push(c); }
    cones.forEach((c, i) => {
      c.visible = !!lit[i] && lit[i].parent === world;
      if (c.visible) c.position.copy(lit[i].localToWorld(spot.fromArray(lightOf(lit[i]))));
    });
    lamps.forEach((l, i) => {                                        // always in the scene, so no shader has to be built again
      const o = lit[i], on = !!o && o.parent === world;
      if (on) { spot.fromArray(lightOf(o)); spot.y -= 0.12; o.localToWorld(spot); if (l.position.distanceToSquared(spot) > 0.04 && l.intensity > 0.2) { l.intensity *= Math.exp(-dt * 14); return; } l.position.copy(spot); }
      l.intensity += ((on ? 7 : 0) - l.intensity) * (1 - Math.exp(-dt * 6));
    });
  }

  /* ----------------------------------------------------- keeping it dressed */

  const seen = new WeakMap();
  let roofs = false;
  app.frameHooks.push((dt) => {
    const hide = !!$('#hideRoofs')?.classList.contains('active') && !state.presenting && !app.walking;
    for (const o of world.children) {
      const u = o.userData;
      if (u.living && (hide || roofs) && (u.living.role === 'roof' || u.living.role === 'ceiling')) o.layers.set(hide ? 1 : 0);
      if (!u.surfaces?.length || u.hole) continue;
      const m = o.material, age = (seen.get(m) ?? 0) + 1;
      seen.set(m, age);
      if (!u.living && age < 3) continue;                           // let the other finishes go on first
      if (u.living && u.surfaces.length === 1) {                    // painted with the ordinary colour picker: keep the surface, take the colour
        const c = app.colorOf(o), f = u.surfaces[0].from;
        if (Math.abs(c.r - f[0]) + Math.abs(c.g - f[1]) + Math.abs(c.b - f[2]) > 0.02) u.surfaces = [{ ...u.surfaces[0], color: `#${c.getHexString()}`, from: [c.r, c.g, c.b] }];
      }
      if (m.userData.livingSig !== sig(o) || m.envMap !== scene.environment) dress(o, scene.environment);
      if (m.userData.livingClear && !m.transparent) { m.transparent = true; m.needsUpdate = true; }
    }
    roofs = hide;
    lighting(dt);
  });

  /* ------------------------------------------------------ the drawer */

  const drawer = document.createElement('aside');
  drawer.id = 'surfaceDrawer';
  drawer.hidden = true;
  drawer.setAttribute('aria-label', 'Change material');
  drawer.innerHTML = `<header><div><h3>Change / Material</h3><b id="swName"></b></div><button type="button" class="sw-x" aria-label="Close">×</button></header>
    <div class="sw-presets">${ONE_CLICK.map((k) => `<button type="button" data-surface="${k}"><i class="sw-${k}"></i>${PRESETS[k].label}</button>`).join('')}</div>
    <label class="sw-color">Color <input type="color" data-sw="color"></label>
    ${[['gloss', 'Gloss', 0, 1, 0.01], ['metal', 'Metallic', 0, 1, 0.01], ['tile', 'Tile scale', 0.25, 4, 0.05]].map(([k, l, a, b, s]) => `<label class="field">${l}<output></output><input type="range" data-sw="${k}" min="${a}" max="${b}" step="${s}"></label>`).join('')}
    <label class="check"><input type="checkbox" id="swAll"> Change every matching surface in this building</label>`;
  $('#stage').append(drawer);
  drawer.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  let on = null;                                                     // { obj, color: [r, g, b] } the region being changed

  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const entryOf = (o, c) => o.userData.surfaces?.find((s) => dist(s.from, c) < (s.near ?? 6e-5)) ?? null;
  const regionAt = (hit) => new THREE.Color().fromBufferAttribute(hit.object.geometry.attributes.color, hit.face.a).toArray();
  // Library models painted from a picture have hundreds of near-equal colours: take the whole patch.
  const spread = new WeakMap();
  function nearness(o) {
    if (!spread.has(o.geometry)) {
      const a = o.geometry.attributes.color, set = new Set();
      for (let i = 0; i < a.count && set.size < 60; i += 3) set.add(`${Math.round(a.getX(i) * 200)},${Math.round(a.getY(i) * 200)},${Math.round(a.getZ(i) * 200)}`);
      spread.set(o.geometry, set.size > 40 ? 0.006 : 6e-5);
    }
    return spread.get(o.geometry);
  }

  let owned = null;                                                  // geometry already copied for this gesture
  function change(o, c, patch) {
    const list = o.userData.surfaces ?? [], old = entryOf(o, c);
    const next = { ...(old ?? surf('paint', { color: `#${new THREE.Color().fromArray(c).getHexString()}`, from: c })), ...patch };
    const near = old?.near ?? (old ? 6e-5 : nearness(o)), to = linear(next.color);
    const rest = list.filter((s) => s !== old);
    if (rest.length >= MAX && !old) { app.toast('That shape already has six changed surfaces.'); return c; }
    // the colour also goes into the shape itself, so saving, exporting and printing keep it
    if (!owned?.has(o.geometry)) { app.replaceGeometry(o, o.geometry.clone()); owned?.add(o.geometry); }
    const a = o.geometry.attributes.color, others = rest.map((s) => s.from);
    while (others.some((f) => dist(f, [to.r, to.g, to.b]) < 1.4e-4)) to.b += to.b > 0.5 ? -0.013 : 0.013;
    for (let i = 0; i < a.count; i++) if (dist([a.getX(i), a.getY(i), a.getZ(i)], old?.from ?? c) < near) a.setXYZ(i, to.r, to.g, to.b);
    a.needsUpdate = true;
    const { near: _, ...clean } = next;
    o.userData.surfaces = [...rest, { ...clean, from: [to.r, to.g, to.b].map(Math.fround) }];
    if (o.userData.living && o.userData.surfaces.length === 1) o.userData.opacity = PRESETS[next.preset]?.opacity ?? 1;
    if (o.userData.pbr) delete o.userData.pbr;                       // the older whole-shape finish would hide this one
    app.applyLook(o);
    return o.userData.surfaces.at(-1).from;
  }
  function targets() {
    const { obj, color } = on, e = entryOf(obj, color), l = obj.userData.living, out = [[obj, color]];
    if (!$('#swAll').checked || !l || !e) return out;
    for (const o of world.children) {
      const k = o.userData.living;
      if (o === obj || k?.home !== l.home || k.role !== l.role || !!k.inside !== !!l.inside) continue;
      const s = o.userData.surfaces?.find((x) => x.preset === e.preset && x.color === e.color);
      if (s) out.push([o, s.from]);
    }
    return out;
  }
  function apply(patch) {
    if (!on || on.obj.parent !== world) return;
    for (const [o, c] of targets()) { const f = change(o, c, patch); if (o === on.obj) on.color = f; }
    draw();
  }
  function draw() {
    if (!on) return;
    const e = entryOf(on.obj, on.color), shown = e ?? { preset: '', color: `#${new THREE.Color().fromArray(on.color).getHexString()}`, gloss: 0.5, metal: 0, tile: 1 };
    $('#swName').textContent = on.obj.userData.name;
    drawer.querySelectorAll('[data-surface]').forEach((b) => b.classList.toggle('active', b.dataset.surface === shown.preset));
    drawer.querySelectorAll('[data-sw]').forEach((i) => { if (document.activeElement !== i) i.value = shown[i.dataset.sw]; if (i.type === 'range') i.previousElementSibling.textContent = (+i.value).toFixed(2); });
    $('#swAll').closest('label').hidden = !on.obj.userData.living;
  }
  function open(hit) {
    on = { obj: hit.object, color: regionAt(hit) };
    drawer.hidden = false;
    draw();
  }
  function close() { on = null; drawer.hidden = true; }
  drawer.querySelector('.sw-x').addEventListener('click', close);
  app.closers.push(close);

  drawer.querySelector('.sw-presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-surface]');
    if (!b || !on || state.busy) return;
    app.pushUndo();
    owned = new Set();
    const { from, ...fresh } = surf(b.dataset.surface);
    apply(fresh);
    owned = null;
    app.toast(`${on.obj.userData.name}: ${PRESETS[b.dataset.surface].label}`);
  });
  drawer.addEventListener('input', (e) => {
    const k = e.target.dataset?.sw;
    if (!k || !on || state.busy) return;
    if (!owned) { app.pushUndo(); owned = new Set(); }
    apply({ [k]: k === 'color' ? e.target.value : +e.target.value });
  });
  drawer.addEventListener('change', (e) => { if (e.target.dataset?.sw) owned = null; });

  // A plain click on a building, soft furnishing or vehicle opens the drawer on the exact surface clicked.
  const OPENS = /sofa|couch|armchair|chair|cushion|pillow|bed|mattress|ottoman|rug|curtain|car\b|coupe|supercar|suv|truck|van|bus|taxi|sedan|hatchback|pickup|motorcycle|plane|boat|helicopter|wall|floor|roof|house|cottage|building|tower|cabin|shop/i;
  const suits = (o) => !o.userData.person && !o.userData.hole && !o.userData.fixture && !o.userData.part && (o.userData.living || ['wall', 'panel'].includes(o.userData.kind) || o.userData.roof || OPENS.test(o.userData.name ?? ''));
  let press = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { press = e.button === 0 && !e.shiftKey ? [e.clientX, e.clientY] : null; }, true);
  renderer.domElement.addEventListener('pointerup', (e) => {
    const click = press && Math.hypot(e.clientX - press[0], e.clientY - press[1]) < 5;
    press = null;
    if (!click || app.walking || state.presenting || state.multi || app.editMode?.active || !['move', 'resize', 'rotate'].includes(state.tool) || app.blueprint?.on) return;
    const hit = app.pick(e);
    if (hit?.face && suits(hit.object)) open(hit);
  });
  app.refreshHooks.push(() => { if (on && (state.selected !== on.obj || on.obj.parent !== world)) close(); });

  /* ----- in reach of the other files ----- */
  app.living = {
    spawn, match, groundAt, collide, solidsOf, floorsOf, openDrawer(o) {
      const c = app.colorOf(o);
      on = { obj: o, color: c.toArray() };
      drawer.hidden = false;
      draw();
    },
    // boxes around a moving thing, for the physics thread
    staticsNear(obj, reach = 6) {
      const list = [];
      for (const o of world.children) {
        if (o === obj || !o.visible || o.userData.hole || o.userData.person || o.position.distanceTo(obj.position) > reach + 8) continue;
        const s = solidsOf(o), fl = floorsOf(o);
        const add = (b) => { box.min.set(b[0], b[1], b[2]); box.max.set(b[3], b[4], b[5]); box.applyMatrix4(o.matrixWorld); list.push(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z); };
        if (s) s.forEach(add); else if (!fl) { box.copy(app.worldBox(o)); list.push(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z); }
        fl?.forEach((f) => add([f[0], f[4] - 0.2, f[1], f[2], f[4], f[3]]));
      }
      return new Float32Array(list);
    },
  };
  app.commands ??= [];
  app.commands.push(...Object.keys(PLANS).map((id) => ({ name: `Add a walk-in building: ${id.replace(/_/g, ' ')}`, run: () => spawn(`living:${id}`, id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())) })));
}

window.TechSparxLiving = { init, match, libraryScene, packs: [PACK], PRESETS };
