// The three light tricks behind skin, walls and hair. Each is a small addition to an ordinary Three.js
// material, costs one short piece of shader code, and needs no ray tracing and no extra picture passes.
//
//   skin   how light bleeds under curved skin, worked out beforehand into a small table (pre-integrated scattering)
//   depth  joints and gaps with real depth: the picture on a flat wall shifts with your view (parallax occlusion)
//   hair   the two long highlights of a strand (Kajiya-Kay), one white, one the color of the hair

import * as THREE from 'three';

/* ================================================================= skin */

// Across: which way the light comes from (-1 behind .. 1 straight on). Up: how sharply the skin curves.
// Red travels furthest under skin, so round parts like the nose turn from lit to shaded through a warm band.
let table = null;
export function skinTable() {
  if (table) return table;
  const W = 64, H = 32, data = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat, TURN = 96;
  // how far each color spreads (mm squared) and how much of it, for human skin
  const SPREAD = [[0.0064, 0.233, 0.455, 0.649], [0.0484, 0.1, 0.336, 0.344], [0.187, 0.118, 0.198, 0], [0.567, 0.113, 0.007, 0.007], [1.99, 0.358, 0.004, 0], [7.41, 0.078, 0, 0]];
  for (let y = 0; y < H; y++) {
    const radius = 1 / Math.max(0.002, ((y + 0.5) / H) * 0.5), weight = new Float64Array(TURN * 3), sum = [0, 0, 0];
    for (let k = 0; k < TURN; k++) {
      const x = ((k + 0.5) / TURN - 0.5) * 2 * Math.PI, d = 2 * radius * Math.sin(Math.abs(x) / 2);
      for (const [v, r, g, b] of SPREAD) { const q = Math.exp(-(d * d) / (2 * v)) / (2 * Math.PI * v); weight[k * 3] += r * q; weight[k * 3 + 1] += g * q; weight[k * 3 + 2] += b * q; }
      for (let c = 0; c < 3; c++) sum[c] += weight[k * 3 + c];
    }
    for (let x = 0; x < W; x++) {
      const angle = Math.acos(((x + 0.5) / W) * 2 - 1), o = (y * W + x) * 4, total = [0, 0, 0];
      for (let k = 0; k < TURN; k++) { const lit = Math.max(0, Math.cos(angle + ((k + 0.5) / TURN - 0.5) * 2 * Math.PI)); for (let c = 0; c < 3; c++) total[c] += lit * weight[k * 3 + c]; }
      for (let c = 0; c < 3; c++) data[o + c] = half(sum[c] > 1e-9 ? total[c] / sum[c] : Math.max(0, Math.cos(angle)));
      data[o + 3] = half(1);
    }
  }
  table = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  table.minFilter = table.magFilter = THREE.LinearFilter;
  table.needsUpdate = true;
  return table;
}
// Needs: normal, geometryViewDir, uSkin. Gives the light that spills past what plain shading already shows.
export const SKIN_GLSL = `
  vec3 skinGlow(vec3 N, vec3 V, vec3 smoothN, vec3 at) {
    vec3 spill = vec3(0.0);
    float bend = clamp(0.2 + length(fwidth(smoothN)) / max(length(fwidth(at)), 1e-5) * 0.0055, 0.2, 0.95);
    #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      vec3 L = directionalLights[i].direction;
      float ndl = dot(N, L);
      // light spreads under small bumps too, so the softened part follows the smooth shape more than the pores
      vec3 soft = texture2D(uSkin, vec2(dot(normalize(mix(N, smoothN, 0.6)), L) * 0.5 + 0.5, bend)).rgb;
      float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0), behind = pow(clamp(dot(V, -L), 0.0, 1.0), 5.0) * rim;
      spill += directionalLights[i].color * (max(soft - max(ndl, 0.0), vec3(0.0)) + behind * vec3(1.0, 0.36, 0.22) * 0.45);
    }
    #endif
    return spill;
  }`;

/* ================================================================ depth */

// Walks into the picture along your line of sight until it meets the surface, then draws the picture from there.
// height: GLSL for the height (0 low .. 1 high) at vec2 q. Fewer steps head on, more at a slant; none once the
// shift would be under half a pixel, so far-off walls cost the same as before.
export const depthGLSL = (name, args, height) => `
  vec3 ${name}(${args}vec2 uv, vec2 gx, vec2 gy, vec2 slide, float slant, vec2 toLight) {
    float px = max(length(gx), length(gy)), show = smoothstep(0.5, 1.6, length(slide) / max(px, 1e-7) + 0.35 * length(slide) * slant / max(px, 1e-7));
    vec3 none = vec3(uv, 1.0);
    if (show <= 0.0) return none;
    float n = mix(18.0, 7.0, slant), dt = 1.0 / n, t = 0.0, h = 1.0, last = 1.0; vec2 q = uv;
    for (int i = 0; i < 18; i++) {
      h = ${height};
      if (h >= 1.0 - t || t >= 1.0) break;
      last = h; t += dt; q = uv + slide * t;
    }
    if (t > 0.0) { float a = h - (1.0 - t), b = (1.0 - t + dt) - last; t -= dt * clamp(a / max(a + b, 1e-4), 0.0, 1.0); }
    t *= show;
    vec2 hit = uv + slide * t;
    // the edge of a brick throws a small soft shadow into its own joint
    float lit = 1.0, base = 1.0 - t;
    if (dot(toLight, toLight) > 0.0 && t > 0.04) for (int i = 1; i <= 4; i++) {
      float s = float(i) * 0.25; q = hit + toLight * t * s;
      lit = min(lit, 1.0 - clamp(((${height}) - (base + (1.0 - base) * s)) * 3.0, 0.0, 1.0));
    }
    return vec3(hit, mix(1.0, lit, show) );
  }`;

/* ================================================================= hair */

// A dozen fine strands on one card: brightness in red, cover in alpha. Tips thin out to points.
let strands = null;
function strandTexture() {
  if (strands) return strands;
  const W = 128, H = 128, data = new Uint8Array(W * H * 4);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const list = Array.from({ length: 13 }, (_, i) => ({ x: (i + 0.5 + (rnd() - 0.5) * 0.8) / 13, w: 0.03 + rnd() * 0.022, end: 0.66 + rnd() * 0.34, from: rnd() * 0.16, lean: (rnd() - 0.5) * 0.12, tone: 0.62 + rnd() * 0.38 }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / (H - 1), u = (x + 0.5) / W, o = (y * W + x) * 4;
    let cover = 0, tone = 0.7;
    for (const s of list) {
      const thick = s.w * (1 - (v / s.end) ** 3) * Math.min(1, 0.25 + (v - s.from) * 9) + 1e-4, d = Math.abs(u - s.x - s.lean * v * v), c = v > s.end || v < s.from ? 0 : Math.min(1, Math.max(0, 1.5 - d / thick));
      if (c > cover) { cover = c; tone = s.tone * (1 - 0.25 * d / thick); }
    }
    data[o] = data[o + 1] = data[o + 2] = Math.min(255, tone * 255); data[o + 3] = cover * 255;
  }
  strands = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  strands.minFilter = THREE.LinearMipmapLinearFilter; strands.magFilter = THREE.LinearFilter;
  strands.generateMipmaps = true; strands.anisotropy = 4; strands.needsUpdate = true;
  return strands;
}

// bend: GLSL that moves a strand (soft-motion.js). uniforms: shared with it.
export function hairMaterial(color, { bend, head = '', uniforms = {} } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, map: strandTexture(), roughness: 0.62, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.32, alphaToCoverage: true });
  m.forceSinglePass = true;
  // The edge smoothing reads the strand's cover from its alpha. What is written behind stays solid, or the page would shine through.
  Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlpha });
  const u = m.userData.hair = { uWide: { value: 1 }, ...uniforms };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = `attribute vec4 aStrand; uniform float uWide; varying vec3 vAlong; varying vec2 vKind;
      ${head}
      ${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `
      float along = position.y, wide = length(instanceMatrix[0].xyz), tall = length(instanceMatrix[1].xyz);
      // rounded across, and tipped the way the strand curls over
      vec3 objectNormal = vec3(position.x * 1.3 * wide, 2.0 * aStrand.x * along * tall * tall, 1.0);`)
      .replace('#include <begin_vertex>', `
      float wave = sin(along * aStrand.w * 9.0 + aStrand.z * 6.28) * aStrand.w;
      vec3 transformed = vec3(position.x * uWide * (1.0 - 0.45 * along * along) + (aStrand.y * along * along + wave * along) * tall / wide,
        along * (1.0 - 0.12 * aStrand.w), -aStrand.x * along * along * tall * tall + wave * along * tall * 0.5);
      vAlong = normalize(normalMatrix * (instanceMatrix[1].xyz / tall - instanceMatrix[2].xyz * 2.0 * aStrand.x * along * tall + instanceMatrix[0].xyz / wide * 2.0 * aStrand.y * along));
      vKind = vec2(aStrand.z, along);`)
      .replace('#include <project_vertex>', `
      vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
      ${bend ? `mvPosition.xyz += ${bend};` : ''}
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = `varying vec3 vAlong; varying vec2 vKind; float hairShift;
      ${shader.fragmentShader}`
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
      // Light wraps round a strand, and shines in two bands across it instead of one spot.
      void hairLight(const in IncidentLight light, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 C, const in PhysicalMaterial material, inout ReflectedLight sum) {
        vec3 T = normalize(vAlong), H = normalize(light.direction + V);
        float ndl = dot(N, light.direction), wrap = clamp(ndl * 0.72 + 0.28, 0.0, 1.0);
        float one = dot(normalize(T + N * (hairShift - 0.1)), H), two = dot(normalize(T + N * (hairShift + 0.16)), H);
        float shine = pow(sqrt(max(1.0 - one * one, 0.0)), 110.0) * smoothstep(-1.0, 0.0, one), glow = pow(sqrt(max(1.0 - two * two, 0.0)), 22.0) * smoothstep(-1.0, 0.0, two);
        float through = pow(clamp(dot(V, -light.direction), 0.0, 1.0), 6.0);
        sum.directDiffuse += light.color * wrap * BRDF_Lambert(material.diffuseColor);
        sum.directSpecular += light.color * clamp(ndl * 1.6 + 0.35, 0.0, 1.0) * (vec3(0.045) * shine + (material.diffuseColor * 0.34 + 0.003) * glow) + light.color * material.diffuseColor * through * 0.12;
      }
      #undef RE_Direct
      #define RE_Direct hairLight`)
      // a strand has no back: seen from either side it is lit as part of the head it covers
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      hairShift = (sampledDiffuseColor.r - 0.8) * 0.22 + (vKind.x - 0.5) * 0.1;
      // every lock its own shade, darker near the roots where others cover it
      diffuseColor.rgb *= (0.82 + 0.36 * fract(vKind.x * 7.13)) * mix(0.86, 1.08, smoothstep(0.0, 0.7, vKind.y));`);
  };
  m.customProgramCacheKey = () => `strands|${head.length}|${bend ?? ''}`;
  return m;
}
