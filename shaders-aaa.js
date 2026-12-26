// TechSparx hard-architecture shaders: gritty wall materials and glass with a 3D room behind it.
// Exposed as window.TechSparxShaders = { applyHardArchitecturePBR, createParallaxInteriorGlass }.

import * as THREE from 'three';
import { depthGLSL } from './surface-shaders.js';

const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const cache = {};

// A small tiling height + roughness texture, drawn once per kind (gray: dark = low, light = high).
function surfaceTexture(type) {
  if (cache[type]) return cache[type];
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(type.length * 31 + type.charCodeAt(0));
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, 0, S, S);
  const speckle = (n, lo, hi, size) => {
    for (let i = 0; i < n; i++) { const v = lo + r() * (hi - lo) | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * S, r() * S, size, size); }
  };
  if (type === 'brick') {
    g.fillStyle = '#505050'; g.fillRect(0, 0, S, S);                       // mortar is low
    for (let row = 0; row < 8; row++) for (let col = -1; col < 4; col++) {
      const v = 170 + r() * 60 | 0, x = col * 32 + (row % 2) * 16;
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 2, row * 16 + 2, 28, 12);
    }
    speckle(500, 90, 210, 1.5);
  } else if (type === 'stone') {
    g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) { const v = 150 + r() * 80 | 0, w = 18 + r() * 22; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.ellipse(r() * S, r() * S, w, w * 0.7, r() * 3, 0, 7); g.fill(); }
    speckle(700, 100, 220, 1.5);
  } else if (type === 'timber') {
    for (let i = 0; i < 90; i++) { const v = 90 + r() * 120 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, r() * S, S, 0.6 + r() * 1.8); }
    speckle(120, 70, 150, 1);
  } else if (type === 'slate') {
    for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) {
      const v = 130 + r() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(col * 26 + (row % 2) * 13 + 1, row * 16 + 1, 24, 14);
      g.fillStyle = '#303030'; g.fillRect(col * 26 + (row % 2) * 13 + 1, row * 16 + 14, 24, 2);   // shadow under each tile
    }
    speckle(300, 90, 190, 1);
  } else {                                                                  // concrete: pitted and mottled
    speckle(1800, 80, 220, 2);
    for (let i = 0; i < 40; i++) { g.fillStyle = '#282828'; g.beginPath(); g.arc(r() * S, r() * S, 0.8 + r() * 1.6, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return (cache[type] = t);
}

// How deep each wall goes, in metres. The picture shifts with your view so joints and gaps have real depth (surface-shaders.js).
const DEEP = { brick: 0.016, stone: 0.03, slate: 0.02, timber: 0.005 };
const chunk = (name) => THREE.ShaderChunk[name].replace(/v(BumpMap|RoughnessMap)Uv/g, 'deepUv');
function addDepth(shader, metres) {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <bumpmap_pars_fragment>', `vec2 deepUv; float deepSun = 1.0;
      ${chunk('bumpmap_pars_fragment')}
      ${depthGLSL('wallDepth', '', 'textureGrad(bumpMap, q, gx, gy).g')}`)
    .replace('#include <roughnessmap_fragment>', chunk('roughnessmap_fragment'))
    .replace('#include <color_fragment>', `deepUv = vBumpMapUv;
      {
        vec2 gx = dFdx(vBumpMapUv), gy = dFdy(vBumpMapUv);
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), eye = normalize(vViewPosition);
        vec3 a = cross(py, n), b = cross(n, px); float det = dot(px, a);
        if (abs(det) > 1e-12) {
          vec3 U = (a * gx.x + b * gy.x) / det, V = (a * gx.y + b * gy.y) / det;       // how the picture runs along the wall
          float slant = max(dot(eye, n), 0.0); vec2 sun = vec2(0.0);
          #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction; float up = dot(L, n);
          if (up > 0.05) sun = vec2(dot(L, U), dot(L, V)) / max(up, 0.3) * ${metres.toFixed(4)};
          #endif
          vec3 found = wallDepth(vBumpMapUv, gx, gy, -vec2(dot(eye, U), dot(eye, V)) / max(slant, 0.28) * ${metres.toFixed(4)}, slant, sun);
          deepUv = found.xy; deepSun = found.z;
        }
      }
      #include <color_fragment>`)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= mix(0.35, 1.0, deepSun); reflectedLight.directSpecular *= deepSun;');
}

const ROUGH = { brick: 0.88, concrete: 0.9, stone: 0.84, timber: 0.78, slate: 0.8 };

// Hard, matte building surface with dirt at the foot of the wall and rain streaks running down it.
function applyHardArchitecturePBR(mat, type = 'concrete') {
  const t = surfaceTexture(type);
  mat.flatShading = false;                      // the split normals come from the geometry itself
  mat.roughness = ROUGH[type] ?? 0.85;
  mat.metalness = 0;
  mat.clearcoat = 0;
  mat.bumpMap = t; mat.bumpScale = type === 'timber' ? 1.2 : 3.5;
  mat.roughnessMap = t;
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    before?.call(mat, shader, renderer);
    shader.vertexShader = `varying vec3 vWorld;\n${shader.vertexShader}`.replace('#include <project_vertex>',
      `#include <project_vertex>
      vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec3 vWorld;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      ${shader.fragmentShader}`.replace('#include <color_fragment>',
      `#include <color_fragment>
      float along = vWorld.x + vWorld.z;
      float dirt = 1.0 - smoothstep(0.0, 0.45, vWorld.y);                        // ground contact, first 0.45 m
      float col = floor(along * 9.0);
      float streak = step(0.62, h21(vec2(col, 3.0))) * smoothstep(0.35, 0.0, abs(fract(along * 9.0) - 0.5) - 0.18)
        * smoothstep(0.0, 1.6, vWorld.y) * (0.35 + 0.65 * h21(vec2(col, 9.0)));  // each streak runs down from above
      float grime = clamp(dirt * (0.55 + 0.45 * h21(floor(vWorld.xz * 24.0))) + streak * 0.5, 0.0, 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.22, 0.2, 0.18), grime);`)
      .replace('#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor, 0.78, 0.95);`);
    if (DEEP[type]) addDepth(shader, DEEP[type]);
  };
  mat.customProgramCacheKey = () => `hardarch-${type}`;
  mat.needsUpdate = true;
  return mat;
}

// Glossy glass over a lit room that is really ray-traced inside a box, so it shifts as the camera moves.
// Window local axes: x across, y up, z out of the wall. Set uSize (width, height) and uDepth to fit it.
function createParallaxInteriorGlass(opts = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xbfd8e8, roughness: 0.03, metalness: 0, ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.02,
    transparent: false, envMapIntensity: 1.4,
  });
  const u = {
    uSize: { value: new THREE.Vector2(opts.width ?? 1.2, opts.height ?? 1) },
    uDepth: { value: opts.depth ?? 3 },
    uWarm: { value: new THREE.Color(opts.light ?? 0xffc27a) },
  };
  mat.userData.room = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = `varying vec3 vPos; varying vec3 vCam;\n${shader.vertexShader}`.replace('#include <project_vertex>',
      `#include <project_vertex>
      vPos = position; vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec3 vPos; varying vec3 vCam; uniform vec2 uSize; uniform float uDepth; uniform vec3 uWarm;
      ${shader.fragmentShader}`.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        vec3 d = normalize(vPos - vCam);  d.z = -max(abs(d.z), 0.02);               // look into the room
        vec3 p = vec3(vPos.xy, 0.0), half3 = vec3(uSize * 0.5, uDepth);
        vec3 tt = vec3((sign(d.x) * half3.x - p.x) / d.x, (sign(d.y) * half3.y - p.y) / d.y, -half3.z / d.z);
        float t = min(tt.x, min(tt.y, tt.z));
        vec3 h = p + d * t;
        vec3 lamp = vec3(0.0, half3.y * 0.9, -half3.z * 0.4);
        float glow = 1.0 / (1.0 + 0.5 * dot(h - lamp, h - lamp));                   // the light fades with distance
        vec3 surf = vec3(0.78, 0.7, 0.6);                                           // plaster walls
        if (t == tt.z) {                                                            // back wall, with blinds
          float slat = step(0.35, fract(h.y * 9.0));
          surf = mix(vec3(0.5, 0.42, 0.32), surf, slat) * (h.y > half3.y * 0.35 ? 0.55 + 0.45 * slat : 1.0);
          surf *= 0.9 + 0.1 * step(0.5, fract(h.x * 3.0));                          // a picture-rail stripe
        } else if (t == tt.y) surf = d.y > 0.0 ? vec3(0.92, 0.9, 0.85) : vec3(0.42, 0.28, 0.17) * (0.8 + 0.2 * step(0.5, fract(h.x * 6.0 + h.z * 0.3)));
        vec3 room = surf * (uWarm * (0.35 + 1.6 * glow) + 0.06);
        room *= 1.0 - 0.45 * smoothstep(0.6, 3.0, t);                               // far corners fall into shade
        totalEmissiveRadiance += room * 0.9;
      }`);
  };
  mat.customProgramCacheKey = () => 'parallax-room';
  return mat;
}

// Real see-through architectural glass for windows the student builds: you can look straight in.
function createClearGlass() {
  return new THREE.MeshPhysicalMaterial({ color: 0xcfe6f2, transparent: true, opacity: 0.32, roughness: 0.04, metalness: 0, ior: 1.52,
    clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
}

window.TechSparxShaders = { applyHardArchitecturePBR, createParallaxInteriorGlass, createClearGlass };
export { applyHardArchitecturePBR, createParallaxInteriorGlass, createClearGlass };
