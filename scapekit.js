// Building blocks for the scapes (scapes.js): noise, painted ground textures, terrain
// with a flat pad in the middle, a sky dome, drifting particles and a few kinds of props.
// Everything is made in the browser, so nothing has to be downloaded.

import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PAD = 17.5;        // flat, level ground around the middle: covers the whole build grid
export const BLEND = 14;        // then it rises gently into the landscape over this distance
export const GROUND_Y = -0.012; // just under the grid, so models rest on it with no gap

/* ------------------------------------------------------------ random */

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// Smooth 2D gradient noise, for terrain heights (not tiled).
const PERM = (() => {
  const r = rng(1337), p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  return Uint8Array.from([...p, ...p]);
})();
const GRAD = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const g = (i, j, dx, dy) => { const v = GRAD[PERM[PERM[X + i] + Y + j] & 7]; return v[0] * dx + v[1] * dy; };
  const u = fade(xf), v = fade(yf);
  const a = g(0, 0, xf, yf), b = g(1, 0, xf - 1, yf), c = g(0, 1, xf, yf - 1), d = g(1, 1, xf - 1, yf - 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;   // about -1 .. 1
}
export function fbm(x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { sum += noise2(x * freq + i * 17.3, y * freq - i * 9.1) * amp; norm += amp; amp *= gain; freq *= lacunarity; }
  return sum / norm;
}
// Sharp crests, like wind-blown ridges.
export const ridge = (x, y, octaves = 4) => {
  let sum = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < octaves; i++) { sum += (1 - Math.abs(noise2(x * freq, y * freq))) ** 2 * amp; amp *= 0.5; freq *= 2.1; }
  return sum;
};
export const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

// How much of the landscape shows at this distance from the middle: 0 on the pad, 1 beyond it.
export const rise = (x, z) => smooth(PAD, PAD + BLEND, Math.hypot(x, z));

/* --------------------------------------------------- painted textures */

// Seamless value noise on a square texture, cells across.
export function tileNoise(size, cells, seed = 1, cellsY = cells) {
  const r = rng(seed), g = new Float32Array(cells * cellsY);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const out = new Float32Array(size * size);
  const f = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = y / size * cellsY, y0 = gy | 0, ty = f(gy - y0), r0 = y0 * cells, r1 = ((y0 + 1) % cellsY) * cells;
    for (let x = 0; x < size; x++) {
      const gx = x / size * cells, x0 = gx | 0, tx = f(gx - x0), x1 = (x0 + 1) % cells;
      const a = g[r0 + x0], b = g[r0 + x1], c = g[r1 + x0], d = g[r1 + x1];
      out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

// Seamless cells (stones, tiles, pebbles): for each texel the distance to the nearest
// and second-nearest cell centre, and which cell it is.
export function tileCells(size, count, seed = 3, jitter = 0.85) {
  const n = Math.max(1, Math.round(Math.sqrt(count)));
  const r = rng(seed);
  const pts = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    pts[(j * n + i) * 2] = (i + 0.5 + (r() - 0.5) * jitter) / n;
    pts[(j * n + i) * 2 + 1] = (j + 0.5 + (r() - 0.5) * jitter) / n;
  }
  const f1 = new Float32Array(size * size), f2 = new Float32Array(size * size), id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size, cj = Math.floor(v * n);
    for (let x = 0; x < size; x++) {
      const u = x / size, ci = Math.floor(u * n);
      let d1 = 9, d2 = 9, best = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        // the neighbouring cell, wrapped round the edge of the tile so it repeats seamlessly
        const ii = ci + di, jj = cj + dj;
        const i = ((ii % n) + n) % n, j = ((jj % n) + n) % n, k = j * n + i;
        const px = pts[k * 2] + (ii - i) / n, py = pts[k * 2 + 1] + (jj - j) / n;
        const d = (u - px) ** 2 + (v - py) ** 2;
        if (d < d1) { d2 = d1; d1 = d; best = k; } else if (d < d2) d2 = d;
      }
      const o = y * size + x;
      f1[o] = Math.sqrt(d1) * n; f2[o] = Math.sqrt(d2) * n; id[o] = (best * 0.6180339) % 1;
    }
  }
  return { f1, f2, id };
}

// Turn painted arrays into color, normal and roughness maps that repeat seamlessly.
// paint(i, x, y) sets out.r, out.g, out.b (0..1, sRGB), out.h (height) and out.rough.
export function paintMaps(size, paint, { bump = 4, anisotropy = 16 } = {}) {
  const color = new Uint8Array(size * size * 4), rough = new Uint8Array(size * size * 4), height = new Float32Array(size * size);
  const out = { r: 0, g: 0, b: 0, h: 0, rough: 0.5 };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    paint(i, x, y, out);
    color[i * 4] = Math.max(0, Math.min(255, out.r * 255));
    color[i * 4 + 1] = Math.max(0, Math.min(255, out.g * 255));
    color[i * 4 + 2] = Math.max(0, Math.min(255, out.b * 255));
    color[i * 4 + 3] = 255;
    const ro = Math.max(0, Math.min(255, out.rough * 255));
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = ro;   // three reads roughness from green
    rough[i * 4 + 3] = 255;
    height[i] = out.h;
  }
  const normal = new Uint8Array(size * size * 4);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const dx = (at(x + 1, y) - at(x - 1, y)) * bump, dy = (at(x, y + 1) - at(x, y - 1)) * bump;
    const l = Math.hypot(dx, dy, 1);
    normal[i * 4] = (-dx / l * 0.5 + 0.5) * 255;
    normal[i * 4 + 1] = (dy / l * 0.5 + 0.5) * 255;
    normal[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255;
    normal[i * 4 + 3] = 255;
  }
  const make = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(color, true), normalMap: make(normal, false), roughnessMap: make(rough, false) };
}

export function repeatMaps(maps, times) {
  for (const t of Object.values(maps)) if (t?.isTexture) t.repeat.set(times, times);
  return maps;
}

/* ------------------------------------------------------------ terrain */

// A square of ground, flat on the pad and shaped by height(x, z) beyond it. vertexColor(x,
// z, h, color) may tint it on a large scale (so the repeating texture does not show), and
// wet(x, z, h) gives 0..1 for darker, glossier patches (wet sand, puddles, ice).
export function terrain({ size = 240, segments = 300, height = () => 0, vertexColor, wet, mix, material }) {
  const g = new THREE.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3), wets = new Float32Array(p.count), mixes = new Float32Array(p.count);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const h = height(x, z);
    p.setY(i, h + GROUND_Y);
    c.setRGB(1, 1, 1);
    if (vertexColor) vertexColor(x, z, h, c);
    colors.set([c.r, c.g, c.b], i * 3);
    wets[i] = wet ? wet(x, z, h) : 0;
    mixes[i] = mix ? mix(x, z, h) : 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aWet', new THREE.BufferAttribute(wets, 1));
  g.setAttribute('aMix', new THREE.BufferAttribute(mixes, 1));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.userData.heightAt = height;
  return mesh;
}

// Ground material: painted maps, large-scale tint from vertex colors, and wet patches that
// are darker, smoother and get a clear coat. Optional raked-gravel grooves for the zen garden.
// second: another set of maps blended in where the terrain's mix value is 1 (cobbles and
// dirt, asphalt and paving stones).
export function groundMaterial(maps, { wetRough = 0.1, wetDark = 0.55, sheen, rake, second, ...rest } = {}) {
  const material = new THREE.MeshPhysicalMaterial({ ...maps, vertexColors: true, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, ...rest });
  if (sheen) Object.assign(material, sheen);
  const stones = rake?.stones.length ? rake.stones : [new THREE.Vector3(9999, 9999, 0)];
  const uniforms = {
    uWetRough: { value: wetRough }, uWetDark: { value: wetDark }, uStones: { value: stones }, uRake: { value: rake ? 1 : 0 },
    uMap2: { value: second?.map ?? maps.map }, uNormal2: { value: second?.normalMap ?? maps.normalMap },
    uRough2: { value: second?.roughnessMap ?? maps.roughnessMap }, uHasSecond: { value: second ? 1 : 0 },
  };
  material.userData.extraTextures = second ? [second.map, second.normalMap, second.roughnessMap] : [];
  material.customProgramCacheKey = () => `ground-${stones.length}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWet; attribute float aMix; varying float vWet; varying float vMix; varying vec3 vGroundPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = aWet; vMix = aMix; vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vWet; varying float vMix; varying vec3 vGroundPos; uniform float uWetRough, uWetDark; uniform int uRake, uHasSecond;
        uniform vec3 uStones[${stones.length}];
        uniform sampler2D uMap2, uNormal2;
        uniform sampler2D uRough2;
        // Raked gravel: straight grooves, bending into rings around each stone. Returns the
        // groove's phase, and in grad the direction across the grooves.
        float rakePhase(vec2 p, out vec2 grad) {
          grad = vec2(0.0, 1.0); float phase = p.y, best = 1e9;
          for (int i = 0; i < ${stones.length}; i++) {
            vec2 d = p - uStones[i].xy; float r = length(d) - uStones[i].z;
            if (r < 4.0 && r < best) { best = r; grad = d / max(length(d), 1e-3); phase = r; }
          }
          return phase * 6.2832 * 2.2;                    // a groove every 0.45 units
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uRake == 1) { vec2 g; float ph = rakePhase(vGroundPos.xz, g); diffuseColor.rgb *= 0.74 + 0.26 * smoothstep(-1.0, 0.6, cos(ph)); }
        if (uHasSecond == 1) diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * texture2D(uMap2, vMapUv).rgb * vColor.rgb, vMix);
        diffuseColor.rgb *= mix(1.0, uWetDark, vWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (uHasSecond == 1) roughnessFactor = mix(roughnessFactor, roughness * texture2D(uRough2, vRoughnessMapUv).g, vMix);
        roughnessFactor = mix(roughnessFactor, uWetRough, vWet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uHasSecond == 1) {
          vec3 mapN2 = texture2D(uNormal2, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN2.xy *= normalScale;
          normal = normalize(tbn * normalize(mix(mapN, mapN2, vMix)));
        }
        if (uRake == 1) {
          vec2 grad; float ph = rakePhase(vGroundPos.xz, grad);
          float groove = -sin(ph) * 0.75 * (1.0 - vMix);   // the slope of the groove; none on the moss
          vec3 worldN = normalize(vec3(-grad.x * groove, 1.0, -grad.y * groove));
          vec3 mapped = (vec4(normal, 0.0) * viewMatrix).xyz;          // view to world
          worldN = normalize(worldN + (mapped - vec3(0.0, 1.0, 0.0)));
          normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
        }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n #ifdef USE_CLEARCOAT\n material.clearcoat *= vWet;\n #endif');
  };
  return material;
}

/* ---------------------------------------------------------------- sky */

// A big dome around everything: color from horizon to zenith, a glowing sun, optional
// stars. The same dome lights the scene's reflections (see envFromSky).
export function skyDome({ top, horizon, bottom, sunDir, sunColor = 0xfff1d6, sunSize = 0.9995, glow = 0.35, stars = 0, haze = 0.0 }) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(top) }, uHorizon: { value: new THREE.Color(horizon) }, uBottom: { value: new THREE.Color(bottom) },
      uSunDir: { value: sunDir.clone().normalize() }, uSunColor: { value: new THREE.Color(sunColor) },
      uSunSize: { value: sunSize }, uGlow: { value: glow }, uStars: { value: stars }, uHaze: { value: haze },
    },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uTop, uHorizon, uBottom, uSunDir, uSunColor; uniform float uSunSize, uGlow, uStars, uHaze;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float up = d.y;
        vec3 col = up > 0.0 ? mix(uHorizon, uTop, pow(clamp(up, 0.0, 1.0), 0.55)) : mix(uHorizon, uBottom, pow(clamp(-up, 0.0, 1.0), 0.35));
        col += uHorizon * uHaze * exp(-abs(up) * 9.0);
        float s = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(s, 8.0) * uGlow * 0.6 + pow(s, 64.0) * uGlow + smoothstep(uSunSize, uSunSize + 0.0003, s) * 14.0);
        if (uStars > 0.0 && up > -0.02) {
          vec3 cell = floor(d * 420.0);
          float h = hash(cell);
          float star = step(1.0 - 0.0035 * uStars, h) * (0.4 + 2.6 * fract(h * 91.7));
          col += vec3(0.85, 0.9, 1.0) * star * smoothstep(-0.02, 0.15, up);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(280, 48, 24), material);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

// Soft reflections that match the sky: the dome, the sun as a bright disc, plus any glowing
// extras (neon signs, softboxes) passed in.
export function envFromSky(renderer, dome, extras = []) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  scene.add(dome.clone());
  for (const e of extras) scene.add(e);
  const target = pmrem.fromScene(scene, 0.035, 0.1, 1000);
  pmrem.dispose();
  for (const e of extras) { e.geometry?.dispose(); e.material?.dispose(); }
  return target;                    // dispose the target itself, not just its texture
}

// A glowing panel for envFromSky.
export function envPanel(color, strength, w, h, at, lookAt = [0, 0, 0]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }));
  m.position.set(...at);
  m.lookAt(...lookAt);
  return m;
}

/* ---------------------------------------------------------- particles */

const SHAPES = { dot: 0, flake: 1, streak: 2, petal: 3, glow: 4 };

// Drifting specks: snow, rain, sand, pollen, petals, fireflies. All the movement is in
// the shader, so thousands cost next to nothing.
//   motion: fall | rain | drift | swirl | rise
export function particles({ count = 600, radius = 34, height = 14, color = 0xffffff, size = 0.06, opacity = 0.8,
  motion = 'drift', shape = 'dot', speed = 1, wind = [0, 0], additive = false, colors }, time) {
  const r = rng(count * 7 + 3);
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4), tint = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * radius;
    pos.set([Math.cos(a) * d, r() * height, Math.sin(a) * d], i * 3);
    seed.set([0.5 + r() * r() * 1.5, r(), r(), 0.4 + r() * 0.6], i * 4);
    c.set(colors ? colors[Math.floor(r() * colors.length)] : color);
    tint.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: time, uHeight: { value: height }, uRadius: { value: radius }, uSize: { value: size },
      uOpacity: { value: opacity }, uSpeed: { value: speed }, uWind: { value: new THREE.Vector2(...wind) },
      uMotion: { value: ['fall', 'rain', 'drift', 'swirl', 'rise'].indexOf(motion) }, uShape: { value: SHAPES[shape] },
      uScale: { value: 1000 },
    },
    vertexShader: `
      attribute vec4 aSeed; attribute vec3 aTint;
      uniform float uTime, uHeight, uRadius, uSize, uSpeed, uScale; uniform vec2 uWind; uniform int uMotion;
      varying vec3 vTint; varying float vAlpha; varying float vSpin;
      void main() {
        vec3 p = position;
        float t = uTime * uSpeed * (0.6 + aSeed.z * 0.8);
        float ph = aSeed.y * 6.2832;
        if (uMotion == 0) {          // falling snow or petals, swaying
          p.y = uHeight - mod(uHeight - p.y + t * 0.9, uHeight);
          p.x += sin(t * 0.7 + ph) * 0.6 + uWind.x * t; p.z += cos(t * 0.5 + ph) * 0.6 + uWind.y * t;
        } else if (uMotion == 1) {   // rain: fast and straight
          p.y = uHeight - mod(uHeight - p.y + t * 14.0, uHeight);
          p.x += uWind.x * t; p.z += uWind.y * t;
        } else if (uMotion == 2) {   // floating: pollen, dust, spores
          p += vec3(sin(t * 0.3 + ph), sin(t * 0.23 + ph * 1.7) * 0.5, cos(t * 0.27 + ph)) * 1.2;
          p.xz += uWind * t;
        } else if (uMotion == 3) {   // blowing sand or dust, low and fast
          p.x += uWind.x * t * 4.0 + sin(t * 1.3 + ph) * 0.8;
          p.z += uWind.y * t * 4.0 + cos(t * 1.1 + ph) * 0.8;
          p.y = mod(p.y * 0.35 + sin(t * 0.9 + ph) * 0.4 + 0.4, uHeight * 0.35);
        } else {                      // rising and wandering, like fireflies
          p.y = mod(p.y + t * 0.25, uHeight);
          p.xz += vec2(sin(t * 0.4 + ph), cos(t * 0.33 + ph)) * 1.5;
        }
        // wrap sideways so the cloud of specks always surrounds the middle
        p.xz = mod(p.xz + uRadius, uRadius * 2.0) - uRadius;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float depth = max(-mv.z, 0.1);
        gl_PointSize = clamp(uSize * aSeed.x * uScale / depth, 1.0, 48.0);
        float fade = smoothstep(0.8, 3.0, depth) * (1.0 - smoothstep(uRadius * 1.2, uRadius * 2.4, depth));
        float edge = smoothstep(0.0, 0.6, p.y) * (1.0 - smoothstep(uHeight * 0.85, uHeight, p.y));
        float blink = uMotion == 4 ? smoothstep(0.2, 1.0, sin(uTime * 1.7 + ph * 3.0) * 0.5 + 0.5) : 1.0;
        vAlpha = fade * edge * aSeed.w * blink;
        vTint = aTint;
        vSpin = t * 2.0 + ph;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uOpacity; uniform int uShape;
      varying vec3 vTint; varying float vAlpha; varying float vSpin;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float a;
        if (uShape == 2) {                     // rain streak
          a = exp(-pow(q.x * 14.0, 2.0)) * smoothstep(0.5, 0.1, abs(q.y));
        } else if (uShape == 3) {              // petal, turning as it falls
          float c = cos(vSpin), s = sin(vSpin);
          vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
          a = smoothstep(0.5, 0.42, length(r * vec2(1.0, 2.0)));
        } else if (uShape == 1) {              // snowflake: a crisp centre and a soft edge
          float d = length(q);
          a = smoothstep(0.5, 0.15, d) * 0.6 + smoothstep(0.2, 0.05, d) * 0.4;
        } else {
          float d = length(q);
          a = exp(-d * d * (uShape == 4 ? 14.0 : 22.0));
        }
        a *= vAlpha * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vTint * (uShape == 4 ? 2.5 : 1.0), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.userData.isParticles = true;
  return points;
}

/* -------------------------------------------------------------- props */

// Place an InstancedMesh: place(i, r) returns { x, z, y?, s?, sx?, sy?, sz?, ry?, rx?, rz?, color? }.
export function scatter(geometry, material, count, place, { shadows = false } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const r = rng(count * 13 + 5);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count; i++) {
    const t = place(i, r);
    if (!t) continue;
    e.set(t.rx ?? 0, t.ry ?? r() * Math.PI * 2, t.rz ?? 0);
    q.setFromEuler(e);
    const k = t.s ?? 1;
    s.set((t.sx ?? 1) * k, (t.sy ?? 1) * k, (t.sz ?? 1) * k);
    p.set(t.x, t.y ?? 0, t.z);
    mesh.setMatrixAt(n, m.compose(p, q, s));
    if (t.color !== undefined) mesh.setColorAt(n, c.set(t.color));
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// A weathered boulder: a lumpy, smooth-shaded ball with a flattened base.
export function rockGeometry(seed = 1, lumpiness = 0.35, detail = 3) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 1.3 + seed * 3.1, v.z * 1.3 + v.y * 0.9 - seed, 4) * lumpiness + noise2(v.x * 5 + seed, v.y * 5) * 0.06;
    v.multiplyScalar(1 + n);
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.25;   // sits flat on the ground
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const welded = mergeVertices(g);
  welded.computeVertexNormals();
  g.dispose();
  return welded;
}

// Paint a geometry one color (for merging parts of different colors).
export function tinted(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// Merge parts that may differ in attributes, keeping position, normal and color only.
export function mergeParts(parts) {
  const clean = parts.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k);
    if (!x.attributes.normal) x.computeVertexNormals();
    if (!x.attributes.color) tinted(x, 0xffffff);
    return x;
  });
  const merged = mergeGeometries(clean);
  clean.forEach((g) => g.dispose());
  return merged;
}

// Wind sway for grass, ferns and flowers: the higher up a vertex, the more it moves.
export function swaying(material, time, strength = 0.25) {
  material.customProgramCacheKey = () => `sway-${strength}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vec2 root = instanceMatrix[3].xz;
        #else
        vec2 root = vec2(0.0);
        #endif
        float bend = transformed.y * transformed.y;
        float gust = sin(uTime * 1.6 + root.x * 0.35 + root.y * 0.2) * 0.6 + sin(uTime * 3.1 + root.x * 1.3) * 0.25;
        transformed.x += bend * gust * ${strength.toFixed(3)};
        transformed.z += bend * sin(uTime * 1.2 + root.y * 0.4) * ${(strength * 0.5).toFixed(3)};`);
  };
  return material;
}

// A soft beam of light: a tall cone that is brightest along its middle and fades out
// at the ends, drawn additively (god rays, lamp light in haze).
export function lightShaft(color, length, radius, opacity = 0.12) {
  const g = new THREE.CylinderGeometry(radius * 0.25, radius, length, 32, 1, true).translate(0, -length / 2, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: `varying float vAlong; varying float vFacing;
      void main() {
        vAlong = uv.y;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vAlong; varying float vFacing;
      void main() {
        float a = pow(vFacing, 2.5) * smoothstep(0.0, 0.35, vAlong) * smoothstep(1.0, 0.75, vAlong) * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(g, material);
}

// Windows lit at night on tower blocks, worked out from the wall position (no textures).
export function towerMaterial({ wall = 0x20242e, lit = 0xffd59a, litShare = 0.45, glow = 2.2, roughness = 0.6, metalness = 0.3 } = {}) {
  const material = new THREE.MeshStandardMaterial({ color: wall, roughness, metalness, emissive: 0xffffff });
  material.customProgramCacheKey = () => `tower-${litShare}-${glow}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLit = { value: new THREE.Color(lit) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTowerPos; varying vec3 vTowerN; varying float vTowerId;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 towerWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        towerWorld = instanceMatrix * towerWorld;
        vTowerId = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71;
        #else
        vTowerId = 0.0;
        #endif
        vTowerPos = (modelMatrix * towerWorld).xyz;
        vTowerN = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLit; varying vec3 vTowerPos; varying vec3 vTowerN; varying float vTowerId;\nfloat towerHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 an = abs(vTowerN);
          vec2 face = an.x > an.z ? vTowerPos.zy : vTowerPos.xy;
          vec2 cell = face / vec2(1.4, 1.9);
          vec2 f = fract(cell);
          float window = step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.8) * step(an.y, 0.5);
          float on = step(${(1 - litShare).toFixed(3)}, towerHash(floor(cell) + vTowerId));
          float warm = towerHash(floor(cell) * 1.7 + vTowerId);
          vec3 tint = mix(uLit, vec3(0.75, 0.88, 1.0), step(0.7, warm));
          totalEmissiveRadiance = tint * window * on * ${glow.toFixed(2)} * (0.6 + 0.4 * warm);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.08), window * (1.0 - on));
        }`);
  };
  return material;
}

// The time shared by everything that moves (water, grass, particles).
export const makeTime = () => ({ value: 0 });
