// The two light tricks behind skin and walls. Each is a small addition to an ordinary Three.js
// material, costs one short piece of shader code, and needs no ray tracing and no extra picture passes.
//
//   skin   how light bleeds under curved skin, worked out beforehand into a small table (pre-integrated scattering)
//   depth  joints and gaps with real depth: the picture on a flat wall shifts with your view (parallax occlusion)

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
