// The people of an open world map: how they move and what they are like.
//   Figure    the same real, photo-textured people as everywhere else (human-cast.js), drawn many at a time
//   Movement  recorded once as rows of bone positions (six ways to walk, eleven things to do while standing or
//             sitting) and played back on the graphics card, blended from one to the next
//   Character everyone has a temper, a pace and an errand. They stroll in pairs, stand and chat, read their phone,
//             look in shop windows, rest on benches, watch the sea, glance at you, and mind being stared at,
//             bumped into or nearly run over, each in their own way
// Words people say are written for TechSparx.

import * as THREE from 'three';
import { clamp, lerp, smooth } from './open-world.js';
import { PARENTS, personOf, sizeOf, farSheet, ready } from './human-cast.js';
import { SKIN_GLSL, skinTable } from './surface-shaders.js';

const { PI } = Math, TAU = PI * 2, rand = (a, b) => a + Math.random() * (b - a), pick = (list) => list[Math.floor(Math.random() * list.length)];
/* ------------------------------------------------------------------ movement */

// ways to walk
const GAITS = {
  easy: { stride: 1.36, lean: 0.03, roll: 0.045, twist: 0.12, arm: 0.4, bend: 0.28, head: 0 },
  brisk: { stride: 1.58, lean: 0.09, roll: 0.035, twist: 0.15, arm: 0.58, bend: 0.75, head: 0.03 },
  stroll: { stride: 1.14, lean: -0.02, roll: 0.05, twist: 0.08, arm: 0.2, bend: 0.2, head: -0.05, hands: 'pockets' },
  swagger: { stride: 1.38, lean: -0.05, roll: 0.085, twist: 0.2, arm: 0.5, bend: 0.32, head: -0.08, spread: 0.13 },
  weary: { stride: 0.98, lean: 0.14, roll: 0.06, twist: 0.06, arm: 0.2, bend: 0.24, head: 0.22 },
  scroll: { stride: 1.12, lean: 0.05, roll: 0.04, twist: 0.05, arm: 0.22, bend: 0.22, head: 0.42, hands: 'phone' },
  coffee: { stride: 1.28, lean: 0.02, roll: 0.045, twist: 0.08, arm: 0.34, bend: 0.26, head: 0, hands: 'cup' },
};
// arm shapes as [upper, lower] directions: x away from the body, y up, z forward; then a twist of the hand
const REST_ARM = [[0.13, -1, 0.02], [0.05, -1, 0.17], 0], POCKET = [[0.2, -1, -0.12], [-0.14, -1, 0.26], 0], PHONE_ARM = [[0.1, -1, 0.34], [-0.42, 0.42, 0.9], -1.25], CUP_ARM = [[0.12, -1, 0.12], [-0.2, 0.1, 1], 0], CROSS_A = [[0.16, -1, 0.26], [-0.95, 0.1, 0.42], 0], CROSS_B = [[0.16, -1, 0.2], [-0.95, 0.0, 0.52], 0], HIP_ARM = [[0.62, -0.85, -0.22], [-0.72, -0.72, 0.2], 0], RAIL = [[0.14, -0.9, 0.5], [-0.3, -0.05, 1], 0], LAP = [[0.1, -1, 0.32], [-0.3, -0.3, 1], 0];
const mix = (a, b, t) => [a[0].map((v, i) => lerp(v, b[0][i], t)), a[1].map((v, i) => lerp(v, b[1][i], t)), lerp(a[2], b[2], t)];
const S = (t, k = 1, o = 0) => Math.sin((t * k + o) * TAU), pulse = (t, a, b, soft = 0.06) => smooth(a, a + soft, t) * smooth(b, b - soft, t);
// things people do on the spot; t runs 0 to 1 and joins up with itself
const ACTS = {
  stand: { seconds: 7, at: (t) => ({ shift: 0.022 * S(t), roll: 0.03 * S(t), chest: [0.012 * S(t, 2), 0.05 * S(t, 1, 0.2), 0], head: [0.02 * S(t, 1, 0.1), 0.22 * pulse(t, 0.15, 0.45) - 0.25 * pulse(t, 0.6, 0.85), 0], R: REST_ARM, L: REST_ARM }) },
  pockets: { seconds: 8, at: (t) => ({ shift: 0.03 * S(t), roll: 0.04 * S(t), chest: [-0.03, 0.04 * S(t), 0], head: [-0.03 + 0.03 * S(t, 2), 0.3 * S(t, 1, 0.3), 0.03 * S(t)], R: POCKET, L: POCKET }) },
  phone: { seconds: 6, prop: 1, at: (t) => ({ shift: 0.02 * S(t), roll: 0.025 * S(t), chest: [0.05, 0, 0], head: [0.42 + 0.04 * S(t, 2), -0.1 + 0.05 * S(t), 0], R: mix(PHONE_ARM, [[0.1, -1, 0.36], [-0.4, 0.48, 0.88], -1.25], 0.5 + 0.5 * S(t, 3)), L: POCKET }) },
  crossed: { seconds: 7, at: (t) => ({ shift: -0.03 + 0.012 * S(t), roll: -0.045, chest: [-0.05 + 0.012 * S(t, 2), 0.05 * S(t), 0], head: [0.02, 0.16 * S(t, 1, 0.2), -0.04], R: CROSS_A, L: CROSS_B }) },
  hips: { seconds: 7, at: (t) => ({ shift: 0.035, roll: 0.06 + 0.012 * S(t), chest: [-0.03, 0.08 * S(t), -0.03], head: [0, 0.2 * S(t, 1, 0.4), 0.02], R: HIP_ARM, L: mix(REST_ARM, HIP_ARM, 0.0) }) },
  talk: { seconds: 6, at: (t) => { const a = pulse(t, 0.04, 0.4), b = pulse(t, 0.46, 0.9), w = 0.5 + 0.5 * S(t, 5); return { shift: 0.02 * S(t), roll: 0.03 * S(t), chest: [0.03 + 0.03 * a, 0.12 * S(t), 0], head: [0.05 * S(t, 4), 0.1 * S(t, 2), 0.05 * S(t, 1, 0.2)], R: mix(REST_ARM, mix([[0.3, -0.95, 0.32], [0.3, 0.05, 0.95], 0.5], [[0.4, -0.9, 0.35], [0.55, 0.35, 0.8], 0.8], w), a), L: mix(REST_ARM, mix([[0.24, -0.95, 0.3], [-0.2, 0.1, 0.95], 0.4], [[0.3, -0.95, 0.3], [0.3, 0.3, 0.9], 0.7], w), b) }; } },
  listen: { seconds: 6, at: (t) => ({ shift: -0.03, roll: -0.04, chest: [0.02, 0.05 * S(t), 0], head: [0.1 * pulse(t, 0.2, 0.3, 0.04) + 0.12 * pulse(t, 0.34, 0.44, 0.04) + 0.1 * pulse(t, 0.7, 0.8, 0.04), 0.05 * S(t), 0.07], R: mix(REST_ARM, CROSS_A, 0.92), L: [[0.14, -1, 0.12], [-0.8, -0.05, 0.5], 0] }) },
  laugh: { seconds: 3, at: (t) => { const k = Math.abs(S(t, 3)); return { shift: 0, roll: 0, chest: [0.1 + 0.05 * k, 0, 0.03], head: [-0.16 + 0.07 * k, 0.05, 0.05], R: mix(REST_ARM, [[0.1, -1, 0.3], [-0.6, 0.1, 0.7], 0], 0.9), L: REST_ARM }; } },
  wave: { seconds: 1.6, at: (t) => ({ shift: 0, roll: 0.02, chest: [-0.02, 0, 0], head: [0.03, 0, 0.04], R: [[0.6, -0.42, 0.35], [0.25 + 0.28 * S(t, 2), 1, 0.25], 0], L: REST_ARM }) },
  protest: { seconds: 1.8, at: (t) => { const k = Math.abs(S(t, 1)); return { shift: 0, roll: 0, chest: [0.07 * k, 0, 0], head: [0.05, 0, 0.08 * S(t, 2)], R: [[0.55, -0.8, 0.3], [0.7, 0.2 + 0.5 * k, 0.7], 1], L: [[0.55, -0.8, 0.3], [0.7, 0.1 + 0.5 * k, 0.7], 1] }; } },
  startle: { seconds: 1.4, at: (t) => ({ crouch: 0.07, shift: 0, roll: 0, chest: [-0.12, 0, 0], head: [-0.04, 0, 0], R: [[0.4, -0.8, 0.45], [0.05, 0.85, 0.7], 0.5], L: [[0.4, -0.8, 0.45], [0.05, 0.8, 0.7], 0.5] }) },
  gaze: { seconds: 8, at: (t) => ({ shift: 0.02 * S(t), roll: 0.02 * S(t), chest: [0.22, 0.05 * S(t), 0], head: [-0.2, 0.35 * S(t), 0], R: RAIL, L: RAIL }) },
  sit: { seconds: 9, sit: true, at: (t) => ({ chest: [-0.12 + 0.015 * S(t, 2), 0.06 * S(t), 0], head: [0.08, 0.45 * S(t), 0], R: LAP, L: LAP }) },
  sitPhone: { seconds: 7, sit: true, prop: 1, at: (t) => ({ chest: [0.1, 0, 0], head: [0.42 + 0.03 * S(t, 2), 0, 0], R: mix(PHONE_ARM, [[0.1, -1, 0.4], [-0.4, 0.3, 0.95], -1.25], 0.6), L: LAP }) },
  sitTalk: { seconds: 6, sit: true, at: (t) => ({ chest: [-0.02, 0.14 * S(t), 0], head: [0.05 * S(t, 4), 0.12 * S(t), 0.04], R: mix(LAP, [[0.3, -0.9, 0.4], [0.35, 0.25, 0.9], 0.6], pulse(t, 0.1, 0.55) * (0.7 + 0.3 * S(t, 4))), L: LAP }) },
};

// Every movement as rows of bone positions; three texels a bone.
// rest: where each joint is on this person; bind: how their points reach it (human-cast.js).
export function motionClips(parts, { rest: spots, bind }, frames = 40) {
  const { B, HIP, TH, SH } = parts, width = spots.length * 3, names = [...Object.keys(GAITS), ...Object.keys(ACTS)], data = new Float32Array(width * frames * names.length * 4), clips = {};
  const bones = spots.map(() => new THREE.Bone()), hold = new THREE.Group(), m = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YXZ'), DOWN = new THREE.Vector3(0, -1, 0), v0 = new THREE.Vector3(), v1 = new THREE.Vector3();
  const parent = PARENTS;
  bones.forEach((x, i) => { const p = parent[i]; x.position.fromArray(spots[i]); if (p == null) hold.add(x); else { x.position.sub(new THREE.Vector3().fromArray(spots[p])); bones[p].add(x); } });
  const near = (p, c, w) => { let d = Math.abs(p - c); if (d > PI) d = TAU - d; return Math.exp(-(d * d) / (w * w)); };
  const leg = (ph, stride) => { const p = ((ph % TAU) + TAU) % TAU, A = Math.asin(stride / 4 / 0.8), k = stride / 1.34; return { hip: A * Math.cos(p) + 0.05, knee: 0.07 + 0.13 * near(p, 0.32 * PI, 0.55) + 1.0 * k * near(p, 1.43 * PI, 0.95), foot: 0.3 * near(p, 0, 0.42) - 0.62 * k * near(p, 1.12 * PI, 0.6) + 0.1 * near(p, 1.75 * PI, 0.6) }; };
  const drop = (g) => { let d = -1; for (const [y, z] of [[-0.092, -0.052], [-0.092, 0.1], [-0.082, 0.16]]) d = Math.max(d, -(y * Math.cos(g.foot) + z * Math.sin(g.foot))); return TH * Math.cos(g.hip) + SH * Math.cos(g.hip - g.knee) + d; };
  const world = (bone, q) => { const up = new THREE.Quaternion(); if (bone.parent !== hold) bone.parent.getWorldQuaternion(up); bone.quaternion.copy(up.invert().multiply(q)); bone.updateMatrixWorld(true); };
  const about = (x, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(e.set(x, y, z, 'YXZ'));
  const arms = [[1, B.uaR, B.faR, B.haR, 'R'], [-1, B.uaL, B.faL, B.haL, 'L']], legs = [[1, B.thR, B.shR, B.ftR], [-1, B.thL, B.shL, B.ftL]];
  // an arm from its shape, turned with the chest
  const shape = ([up, lo, twist], side, ua, fa, ha, turn) => {
    v0.set(up[0] * side, up[1], up[2]).normalize(); v1.set(lo[0] * side, lo[1], lo[2]).normalize();
    const a = new THREE.Quaternion().setFromUnitVectors(DOWN, v0), b = new THREE.Quaternion().setFromUnitVectors(v0, v1).multiply(a), h = b.clone().multiply(new THREE.Quaternion().setFromAxisAngle(DOWN, twist * side));
    for (const [bone, q] of [[ua, a], [fa, b], [ha, h]]) world(bones[bone], turn.clone().multiply(q));
  };
  names.forEach((name, n) => {
    const G = GAITS[name], act = ACTS[name];
    clips[name] = { row: n * frames, stride: G?.stride, seconds: act?.seconds, prop: G ? (G.hands === 'phone' ? 1 : G.hands === 'cup' ? 2 : 0) : act.prop ?? 0 };
    for (let f = 0; f < frames; f++) {
      const t = f / frames;
      if (G) {
        const ph = t * TAU, c = Math.cos(ph), s = Math.sin(ph), g = [leg(ph, G.stride), leg(ph + PI, G.stride)], lift = Math.max(drop(g[0]), drop(g[1])) - (TH + SH + 0.092);
        for (const k of [B.pelvis, B.chest]) bones[k].position.set(0.024 * s, HIP + lift, 0);
        world(bones[B.pelvis], about(G.lean * 0.6, -0.1 * c, -G.roll * s)); world(bones[B.chest], about(G.lean, G.twist * c, G.roll * 0.65 * s)); world(bones[14], about(G.head + 0.012 * Math.cos(ph * 2), G.twist * 0.2 * c, 0));
        legs.forEach(([side, th, sh, ft], k) => { world(bones[th], about(-g[k].hip, side * 0.05)); world(bones[sh], about(-(g[k].hip - g[k].knee), side * 0.05)); world(bones[ft], about(-g[k].foot, side * 0.1)); });
        for (const [side, ua, fa, ha] of arms) {
          if (G.hands === 'pockets' || (side > 0 && G.hands)) { const j = 0.03 * Math.cos(ph + (side > 0 ? PI : 0)), k = { pockets: POCKET, phone: PHONE_ARM, cup: CUP_ARM }[G.hands]; shape([[k[0][0], k[0][1], k[0][2] + j], k[1], k[2]], side, ua, fa, ha, about(0, G.twist * 0.5 * c)); continue; }
          const swing = Math.cos(ph + (side > 0 ? PI : 0) - 0.12), a = G.arm * swing + 0.03, bend = G.bend + 0.2 * Math.max(0, swing), out = side * (0.1 + (G.spread ?? 0));
          world(bones[ua], about(-a, 0, out)); world(bones[fa], about(-(a + bend), side * -0.25, side * -0.02)); world(bones[ha], about(-(a + bend) * 0.9, side * -0.25, side * -0.02));
        }
      } else {
        const p = act.at(t), low = act.sit ? 0.52 - HIP : -(p.crouch ?? 0);
        for (const k of [B.pelvis, B.chest]) bones[k].position.set(p.shift ?? 0, HIP + low - Math.abs(p.shift ?? 0) * 0.12, act.sit ? -0.06 : 0);
        world(bones[B.pelvis], about(act.sit ? -0.12 : 0, 0, p.roll ?? 0)); world(bones[B.chest], about(...p.chest)); world(bones[14], about(p.head[0], p.head[1], p.head[2]));
        for (const [side, th, sh, ft] of legs) {
          if (act.sit) { world(bones[th], about(-1.4, side * 0.1)); world(bones[sh], about(side > 0 ? 0.06 : -0.1, side * 0.08)); world(bones[ft], about(0, side * 0.14)); continue; }
          // the feet stay where they are while the hips sway over them, and the free knee gives
          const bend = p.crouch ? Math.acos(clamp(1 - p.crouch / (TH + SH), -1, 1)) : 0.02 + 0.16 * Math.max(0, (p.shift ?? 0) * side * -28), out = Math.atan2(-(p.shift ?? 0), TH + SH) + side * 0.035;
          world(bones[th], about(-bend, side * 0.09, out)); world(bones[sh], about(bend, side * 0.09, out)); world(bones[ft], about(0, side * 0.18));
        }
        const turn = about(p.chest[0] * 0.6, p.chest[1], 0);
        for (const [side, ua, fa, ha, k] of arms) shape(p[k], side, ua, fa, ha, turn);
      }
      hold.updateMatrixWorld(true);
      bones.forEach((bone, k) => { const q = m.multiplyMatrices(bone.matrixWorld, bind[k]).elements; for (let row = 0; row < 3; row++) data.set([q[row], q[row + 4], q[row + 8], q[row + 12]], ((n * frames + f) * width + k * 3 + row) * 4); });
    }
  });
  return { data, width, height: frames * names.length, frames, clips };
}

/* ------------------------------------------------------------------ surface */

// One look for one person: their picture, and the movements of everyone built like them.
function surface(clip, map, neck) {
  const shared = { uClip: { value: clip.tex }, uNeck: { value: new THREE.Vector3().fromArray(neck) }, uSkin: { value: skinTable() } };
  const head = `attribute vec4 skinIndex; attribute vec4 skinWeight; attribute vec4 aMark; attribute vec4 aGait; attribute vec4 aLook; uniform sampler2D uClip; uniform vec3 uNeck; varying vec4 vMark; varying float vSeed;
    mat4 boneAt(float b, int row) { int k = int(b + 0.5) * 3; vec4 x = texelFetch(uClip, ivec2(k, row), 0), y = texelFetch(uClip, ivec2(k + 1, row), 0), z = texelFetch(uClip, ivec2(k + 2, row), 0); return mat4(x.x, y.x, z.x, 0.0, x.y, y.y, z.y, 0.0, x.z, y.z, z.z, 0.0, x.w, y.w, z.w, 1.0); }
    mat4 skinAt(int row) { mat4 m = boneAt(skinIndex.x, row) * skinWeight.x; if (skinWeight.y > 0.0) m += boneAt(skinIndex.y, row) * skinWeight.y; if (skinWeight.z > 0.0) m += boneAt(skinIndex.z, row) * skinWeight.z; if (skinWeight.w > 0.0) m += boneAt(skinIndex.w, row) * skinWeight.w; return m; }
    vec3 nod(vec3 p, float k) { float a = aLook.y * k, b = aLook.x * k, c = cos(a), s = sin(a); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); c = cos(b); s = sin(b); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }`;
  const place = `vMark = aMark; vSeed = aLook.z; vec3 rest = position;
    vec4 onHead = vec4(greaterThan(skinIndex, vec4(13.5))); float turned = dot(onHead, skinWeight);
    if (turned > 0.0) rest = uNeck + nod(rest - uNeck, turned);
    mat4 skin = skinAt(int(aGait.x + 0.5)) * (1.0 - aGait.z) + skinAt(int(aGait.y + 0.5)) * aGait.z;`;
  const patch = (m, lit) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`);
      if (!lit) { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `${place}\nvec3 transformed = (skin * vec4(rest, 1.0)).xyz;`); return; }
      s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `${place}\nvec3 objectNormal = mat3(skin) * (turned > 0.0 ? nod(normal, turned) : normal);`).replace('#include <begin_vertex>', 'vec3 transformed = (skin * vec4(rest, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vMark; varying float vSeed; uniform sampler2D uSkin;')
        .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${SKIN_GLSL}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        // the same person twice in one street wears another shade
        float cloth = (1.0 - vMark.x) * (1.0 - vMark.y) * (1.0 - vMark.z); vec3 dye = fract(vec3(vSeed * 3.7, vSeed * 7.1, vSeed * 11.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.6 + 0.7 * dye), 0.7 * cloth);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.55, vMark.x), 0.1, vMark.y);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (vMark.x > 0.02) reflectedLight.directDiffuse += skinGlow(normal, geometryViewDir, nonPerturbedNormal, vViewPosition) * diffuseColor.rgb * 0.8 * vMark.x;`);
    };
    m.customProgramCacheKey = () => `crowd3${lit}`;
    return m;
  };
  return { lit: patch(new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, roughness: 0.86, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }), true), depth: patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42 }), false) };
}

/* ---------------------------------------------------------------- character */

// gait, how likely to be on the phone, how they take being looked at, walked into or nearly run over
const TEMPERS = {
  calm: { gait: 'stroll', pace: [0.9, 1.1], phone: 0.1, linger: 0.5, stare: 'wave', idle: ['stand', 'pockets'] },
  hurried: { gait: 'brisk', pace: [1.6, 1.9], phone: 0.3, linger: 0.05, stare: 'ignore', idle: ['phone', 'hips'] },
  curious: { gait: 'easy', pace: [1.05, 1.3], phone: 0.05, linger: 0.7, stare: 'wave', idle: ['stand', 'hips'], looks: 1 },
  grumpy: { gait: 'weary', pace: [0.95, 1.15], phone: 0.1, linger: 0.2, stare: 'protest', idle: ['crossed', 'crossed', 'pockets'] },
  friendly: { gait: 'easy', pace: [1.2, 1.4], phone: 0.1, linger: 0.4, stare: 'wave', idle: ['stand', 'pockets', 'hips'], looks: 0.8 },
  shy: { gait: 'scroll', pace: [1.0, 1.2], phone: 0.7, linger: 0.2, stare: 'leave', idle: ['phone', 'pockets'] },
  proud: { gait: 'swagger', pace: [1.2, 1.4], phone: 0.1, linger: 0.3, stare: 'crossed', idle: ['hips', 'crossed'], looks: 0.4 },
  dreamy: { gait: 'coffee', pace: [1.0, 1.2], phone: 0, linger: 0.6, stare: 'ignore', idle: ['stand', 'pockets'] },
};
const WORDS = {
  stare: {
    wave: ['Oh, hi there!', 'Morning! Do I know you?', 'Hey. Nice day for it.', 'You look lost. The pier is down past the promenade.'],
    protest: ['Can I help you with something?', 'What? Have I got something on my face?', 'Take a photo, it lasts longer.', 'I am not in the mood today.'],
    leave: ['Um. Excuse me.', 'Sorry, I really have to go.'],
    crossed: ['Yes, I know. Great jacket.', 'Seen enough?'],
    ignore: [],
  },
  bump: {
    calm: ['No harm done.', 'Easy, friend.'], hurried: ['Watch it, I am late!', 'Mind out, please!'], curious: ['Whoa! Where did you come from?'], grumpy: ['Oi! Eyes up!', 'Unbelievable.'],
    friendly: ['Ha, sorry! My fault.', 'Oops! After you.'], shy: ['Oh! Sorry, sorry.'], proud: ['Careful with the coat.'], dreamy: ['Oh. I was miles away.'],
  },
  car: ['Are you mad?!', 'Hey! Slow down!', 'This is a pavement!', 'Learn to drive!'],
};

// The bodies a crowd is drawn with: one instanced mesh for each person of the cast that is about.
export async function crowdBodies(kit, kinds, room) {
  const H = window.TechSparxHumans, parts = H.parts, clipsOf = new Map(), looks = [];
  let finest = 0, clip = null;
  for (let k = 0; k < kinds; k++) {
    const kid = k % 7 === 6, person = H.newcomer(kid ? 'child' : 'adult'), who = personOf(person.kind);
    if (looks.some((l) => l.person.kind === person.kind)) continue;
    // people with the same bones share one set of recorded movements
    const key = JSON.stringify(who.rest); if (!clipsOf.has(key)) { const c = motionClips(parts, who); c.tex = new THREE.DataTexture(c.data, c.width, c.height, THREE.RGBAFormat, THREE.FloatType); c.tex.needsUpdate = true; clipsOf.set(key, c); await kit.pause(); }
    clip = clipsOf.get(key);
    if (kit.crowdMesh) { looks.push({ mesh: kit.add(kit.crowdMesh(who, clip, farSheet(person.kind), Math.max(1, room)), { cast: true }), room: Math.max(1, room), person, kid, size: sizeOf(person) }); continue; }
    const g = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'aMark']) g.setAttribute(n, who.far.attributes[n].clone()); g.setIndex(who.far.index.clone());      // its own copy, because closing a map frees it
    const size = Math.max(1, room); for (const n of ['aGait', 'aLook']) g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const skin = surface(clip, farSheet(person.kind), who.rest[14]); skin.lit.userData.extraTextures = [clip.tex];
    const m = new THREE.InstancedMesh(g, skin.lit, size); m.customDepthMaterial = skin.depth; m.frustumCulled = false; m.count = 0; m.visible = false; m.userData.whole = 0;
    finest = g.index.count / 3;
    looks.push({ mesh: kit.add(m, { cast: true }), room: size, person, kid, size: sizeOf(person) });
  }
  return { looks, clip, finest };
}

export async function buildCrowd(kit, ctx) {
  if (!ready()) return null;
  const { app, level: L, time, updates, focus } = kit, { people, clear, greenFor, groundAt, seats, PX, PZ, BX, BZ } = ctx, H = window.TechSparxHumans, night = kit.mood.night;
  const eyeAt = app.camera.position, per = Math.ceil(L.people / Math.min(L.looks, 10)) + 1, far = 80 + L.near, { looks, clip, finest } = await crowdBodies(kit, Math.min(L.looks, 10), per * 2);
  const N = clip.frames;

  /* where people can be */
  const corner = (p) => [p.i * PX + p.cx * (BX - 2.4) + p.side * 0.75 * p.cx, p.j * PZ + p.cz * (BZ - 2.4) + p.side * 0.75 * p.cz];
  const taken = new Map(), benches = seats.map(([x, y, z, , turn], k) => ({ k, x, y, z, turn }));
  const benchNear = (x, z, room, least = 0) => { let best = null, d0 = room; for (const b of benches) { const d = Math.hypot(b.x - x, b.z - z); if (d < d0 && d >= least && (taken.get(b.k) ?? 0) < 1) { best = b; d0 = d; } } return best; };
  const options = (p) => { const list = [{ cx: -p.cx }, { cz: -p.cz }, { cx: -p.cx }, { cz: -p.cz }]; if (Math.abs(p.i + p.cx) <= 4) list.push({ i: p.i + p.cx, cx: -p.cx, axis: 'x' }); if (p.j + p.cz <= 1 && p.j + p.cz >= -4) list.push({ j: p.j + p.cz, cz: -p.cz, axis: 'z' }); return list; };
  function aim(p) {
    const back = p.last, list = options(p).filter((o) => !(back && (o.i ?? p.i) === back.i && (o.j ?? p.j) === back.j && (o.cx ?? p.cx) === back.cx && (o.cz ?? p.cz) === back.cz)), o = pick(list), node = [p.i + 4 + (p.cx > 0 ? 1 : 0), p.j + 4 + (p.cz > 0 ? 1 : 0)];
    p.last = { i: p.i, j: p.j, cx: p.cx, cz: p.cz };
    p.i = o.i ?? p.i; p.j = o.j ?? p.j; p.cx = o.cx ?? p.cx; p.cz = o.cz ?? p.cz; p.need = o.axis ? [...node, o.axis] : null;
    [p.tx, p.tz] = corner(p);
  }
  const leaveBench = (p) => { if (p.bench) { taken.set(p.bench.k, Math.max(0, (taken.get(p.bench.k) ?? 1) - 1)); p.bench = null; } };
  // someone new comes round a corner that is about, but never in front of your nose
  function settle(p, first) {
    leaveBench(p); p.spot = null; p.pause = null; p.cross = false;
    for (let n = 0; n < 40; n++) {
      p.i = clamp(Math.round(focus.x / PX + (Math.random() - 0.5) * 3.4), -4, 4); p.j = clamp(Math.round(focus.z / PZ + (Math.random() - 0.5) * 3.4), -4, 1); p.cx = Math.random() < 0.5 ? 1 : -1; p.cz = Math.random() < 0.5 ? 1 : -1;
      const [x, z] = corner(p), d = Math.hypot(x - focus.x, z - focus.z); if (d > (first ? 6 : 45) && d < 135) break;
    }
    [p.x, p.z] = corner(p); aim(p);
    if (first) { const t = Math.random(); p.x = lerp(p.x, p.tx, t); p.z = lerp(p.z, p.tz, t); if (p.need) { p.x = p.tx; p.z = p.tz; p.need = null; } }
    if (Math.random() < (first ? 0.24 : 0.12) * (1 - night * 0.6)) sitDown(p, 90, first);
  }
  function sitDown(p, room, now = false) {
    const b = benchNear(p.x, p.z, room); if (!b) return false;
    taken.set(b.k, (taken.get(b.k) ?? 0) + 1); p.bench = b;
    p.spot = { x: b.x + Math.sin(b.turn) * 0.62, z: b.z + Math.cos(b.turn) * 0.62, sit: b, yaw: b.turn, act: Math.random() < 0.4 ? 'sitPhone' : 'sit', until: rand(40, 140), there: now };
    if (now) { p.x = p.spot.x; p.z = p.spot.z; p.yaw = b.turn; p.sat = 1; }
    return true;
  }
  // stop at a shop window, or just stand aside for a while
  function window_(p) {
    const special = p.i === 0 && p.j >= 0, alongX = Math.abs(p.tx - p.x) > Math.abs(p.tz - p.z), bx = p.i * PX, bz = p.j * PZ;
    if (special || p.need) return;
    const depth = 3.95 + rand(0, 0.25);
    p.spot = alongX ? { x: p.x, z: bz + p.cz * (BZ - depth), yaw: p.cz > 0 ? PI : 0 } : { x: bx + p.cx * (BX - depth), z: p.z, yaw: p.cx > 0 ? -PI / 2 : PI / 2 };
    Object.assign(p.spot, { act: pick(['stand', 'hips', 'pockets']), until: rand(6, 18), look: 0.12 });
  }

  /* who they are */
  const tempers = Object.keys(TEMPERS), say = (p, list) => { if (!list?.length || !app.walking || performance.now() - (say.last ?? -1e9) < 5000) return; say.last = performance.now(); app.cinema?.say?.(stand(p), pick(list), { urgent: true }); };
  const stand = (p) => ({ position: new THREE.Vector3(p.x, 0.9, p.z), userData: { id: p.id, person: { ...p.look.person, persona: p.persona } } });
  for (let k = 0; k < L.people; k++) {
    const look = looks[k % looks.length], temper = tempers[(k * 5 + Math.floor(Math.random() * 3)) % tempers.length], T = TEMPERS[temper];
    const p = { look, temper, side: Math.random() * 2 - 1, pace: rand(...T.pace) * (look.kid ? 0.9 : 1), gait: look.kid ? 'easy' : Math.random() < 0.75 ? T.gait : pick(['easy', 'brisk', 'stroll', 'coffee']), phase: Math.random(), yaw: 0, x: 0, z: 0, talk: 0, last: null, id: -1 - k, seed: Math.random(), size: look.size * rand(0.96, 1.05), act: 'stand', from: 0, blend: 1, clock: Math.random() * 9, headY: 0, headP: 0, react: null, calm: 0, stared: 0, sat: 0, with: null, group: null };
    p.persona = { ...H.newcomer(look.person.kind).persona, face: look.person.persona.face };
    people.push(p);
  }
  // some are out together: a pair side by side, or a few standing and talking
  for (let k = 0; k < people.length; k++) {
    const p = people[k]; if (p.with || p.group || p.lead) continue;
    const u = k / people.length;
    settle(p, true);
    if (u < 0.3 && people[k + 1] && !p.spot) { const q = people[k + 1]; q.with = p; p.lead = q; p.pace = q.pace = Math.min(p.pace, 1.2); if (p.gait === 'brisk' || p.gait === 'scroll') p.gait = 'easy'; if (q.gait === 'brisk' || q.gait === 'scroll') q.gait = 'stroll'; q.side_ = Math.random() < 0.5 ? 1 : -1; q.x = p.x; q.z = p.z; k++; }
    else if (u < 0.62 && people[k + 2] && !p.need && !p.spot) {
      const n = Math.random() < 0.5 ? 2 : 3, g = { members: people.slice(k, k + n), turn: 0, at: 0, until: rand(50, 160) };
      window_(p); const cx = p.spot ? lerp(p.x, p.spot.x, 0.55) : p.x, cz = p.spot ? lerp(p.z, p.spot.z, 0.55) : p.z, a0 = Math.random() * TAU; p.spot = null;
      g.members.forEach((q, i) => { if (i) { Object.assign(q, { i: p.i, j: p.j, cx: p.cx, cz: p.cz, tx: p.tx, tz: p.tz, need: null }); } const a = a0 + (i / n) * TAU; q.x = cx + Math.cos(a) * 0.62; q.z = cz + Math.sin(a) * 0.62; q.yaw = Math.atan2(cx - q.x, cz - q.z); q.group = g; });
      g.x = cx; g.z = cz; k += n - 1;
    }
  }
  const breakUp = (g) => { for (const q of g.members) { q.group = null; q.last = null; } };

  /* each frame */
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), ahead = new THREE.Vector3(), youWas = { x: 0, z: 0, still: 0 };
  const turnTo = (p, want, rate, dt) => { p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-rate * dt)); };
  updates.push((dt) => {
    dt = Math.min(dt, 0.05);
    const you = app.walking && focus.y < 5 ? focus : null, ride = app.openMap?.driving ? app.openMap.rider : null;
    const near_ = app.graphics?.detail ?? 1;                       // on slower computers the fine versions stay closer to you (studio.js)
    app.camera.getWorldDirection(ahead);
    if (you) { youWas.still = Math.hypot(you.x - youWas.x, you.z - youWas.z) < 0.3 * dt ? youWas.still + dt : 0; youWas.x = you.x; youWas.z = you.z; }
    const flat = Math.abs(ahead.y) > 0.8 ? 0 : 1;
    for (const l of looks) l.mesh.count = 0;
    for (const p of people) {
      const T = TEMPERS[p.temper];
      if (!p.with && !p.group && Math.hypot(p.x - focus.x, p.z - focus.z) > 150) settle(p, false);
      if (p.group && p.group.members[0] === p) { const g = p.group; g.until -= dt; g.at -= dt; if (g.at <= 0) { g.turn = Math.floor(Math.random() * g.members.length); g.at = rand(3, 7); g.fun = Math.random() < 0.25; } if (g.until <= 0 && Math.hypot(g.x - focus.x, g.z - focus.z) > 12) breakUp(g); else if (Math.hypot(g.x - focus.x, g.z - focus.z) > 170) { breakUp(g); } }
      let act = null, go = 0, dx = 0, dz = 0, d = 0, want = null, hy = 0, hp = 0, shut = 0, sit = null;
      p.calm -= dt;

      /* something just happened to them */
      if (p.react) { p.react.t -= dt; act = p.react.act; want = p.react.face?.(); if (p.react.t <= 0) { const next = p.react.then; p.react = next ?? null; } }
      if (p.talk > 0) { p.talk -= dt; act = act ?? (p.talk > 1 ? 'listen' : 'talk'); if (you) want = Math.atan2(you.x - p.x, you.z - p.z); }
      else if (!p.react) {
        if (p.group) {
          const g = p.group, i = g.members.indexOf(p), speaker = g.members[g.turn] ?? p;
          act = speaker === p ? 'talk' : g.fun && g.at < 2 ? 'laugh' : i % 2 ? 'listen' : 'pockets'; want = Math.atan2(g.x - p.x, g.z - p.z);
          if (speaker !== p) hy = Math.atan2(Math.sin(Math.atan2(speaker.x - p.x, speaker.z - p.z) - p.yaw), Math.cos(Math.atan2(speaker.x - p.x, speaker.z - p.z) - p.yaw)) * 0.8;
        } else if (p.with) {                                   // beside a friend
          const q = p.with, hx = Math.sin(q.yaw), hz = Math.cos(q.yaw), sx = q.x + hz * 0.62 * p.side_ - hx * 0.05, sz = q.z - hx * 0.62 * p.side_ - hz * 0.05;
          dx = sx - p.x; dz = sz - p.z; d = Math.hypot(dx, dz); go = Math.min(2.6, d * 2.2); if (d > 30) { p.x = sx; p.z = sz; go = 0; }
          if (d < 0.3 && !(q.v > 0.2)) { go = 0; want = Math.atan2(q.x - p.x, q.z - p.z); act = 'listen'; } else if (d < 0.4) want = q.yaw;
          hy = -p.side_ * (0.75 * (0.5 + 0.5 * Math.sin(time.value * 0.5 + p.seed * 9)));
        } else if (p.spot) {
          const s = p.spot; dx = s.x - p.x; dz = s.z - p.z; d = Math.hypot(dx, dz);
          if (!s.there && d > 0.14) { go = Math.min(p.pace, 0.35 + d * 1.6); s.wait = (s.wait ?? 0) + dt; if (s.wait > 14) { leaveBench(p); p.spot = null; } }
          else { s.there = true; act = s.act; want = s.yaw; hp = s.look ?? 0; sit = s.sit; s.until -= dt; if (s.until <= 0) { leaveBench(p); p.spot = null; p.calm = rand(12, 30); } }
        } else {
          dx = p.tx - p.x; dz = p.tz - p.z; d = Math.hypot(dx, dz); go = p.pace * (1 + night * 0.1);
          if (p.need) { const t = greenFor(...p.need); if (t < 5 && !p.cross) p.cross = true; if (!p.cross) { go = 0; act = T.phone > 0.25 ? 'phone' : T.idle[0]; want = Math.atan2(dx, dz); hy = 0.9 * Math.sin(time.value * 0.8 + p.seed * 9) * smooth(0.3, 0.6, Math.sin(time.value * 0.23 + p.seed * 20)); } else go = Math.max(go, 1.5); }      // cross only at the start of a green light
          if (d < 0.3) { p.cross = false; p.need = null; aim(p); go = 0; if (p.lead == null && p.calm <= 0 && Math.random() < T.linger * 0.35) sitDown(p, 26); }
          else if (!p.need && p.calm <= 0 && d > 6) { p.calm = rand(8, 22); if (Math.random() < T.linger * (1 - night * 0.5)) window_(p); }
          if (T.looks) { hy += 0.7 * T.looks * Math.sin(time.value * 0.37 + p.seed * 30) * smooth(0.1, 0.5, Math.sin(time.value * 0.21 + p.seed * 12)); hp -= 0.16 * T.looks * smooth(0.5, 0.9, Math.sin(time.value * 0.17 + p.seed * 7)); }
        }
      }

      /* they notice you */
      if (you) {
        const ox = you.x - p.x, oz = you.z - p.z, k = Math.hypot(ox, oz), to = Math.atan2(ox, oz), side = Math.atan2(Math.sin(to - p.yaw), Math.cos(to - p.yaw));
        if (k < 5.5 && Math.abs(side) < 1.9 && !p.cross) {
          const glance = p.talk > 0 ? 1 : T.stare === 'ignore' ? 0 : T.stare === 'leave' ? 0.4 * smooth(0.2, 0.5, Math.sin(time.value * 1.1 + p.seed * 9)) : smooth(5.5, 3.5, k) * (0.45 + 0.55 * smooth(-0.3, 0.3, Math.sin(time.value * 0.6 + p.seed * 9)));
          hy = lerp(hy, clamp(side, -1.15, 1.15), glance); hp = lerp(hp, 0, glance);
          const facing = (ahead.x * -ox + ahead.z * -oz) / Math.max(k, 0.01);
          p.stared = k < 3 && facing > 0.94 && youWas.still > 0.6 && !p.talk && !p.react && !p.spot?.sit ? p.stared + dt : Math.max(0, p.stared - dt * 2);
          if (p.stared > 2.6 && T.stare !== 'ignore') { p.stared = -25; const face = () => Math.atan2(focus.x - p.x, focus.z - p.z); if (T.stare !== 'leave') p.react = { act: T.stare, t: 1.9, face, then: { act: T.stare === 'protest' ? 'crossed' : pick(T.idle), t: 1.6, face } }; else { p.pace = 1.75; p.gait = 'brisk'; } say(p, WORDS.stare[T.stare]); }
        }
      }
      /* a car on the pavement, or far too close */
      if (ride && Math.abs(ride.v) > 4 && !p.react) { const ox = p.x - ride.x, oz = p.z - ride.z, k = Math.hypot(ox, oz), way = (ox * Math.cos(ride.yaw) - oz * Math.sin(ride.yaw)) * Math.sign(ride.v); if (k < 7 && way > 0) { const face = () => Math.atan2(ride.x - p.x, ride.z - p.z), s = Math.sign(ox * Math.sin(ride.yaw) + oz * Math.cos(ride.yaw)) || 1; leaveBench(p); p.spot = null; p.react = { act: 'startle', t: 0.7, face, jump: [Math.sin(ride.yaw) * s * 2.4, Math.cos(ride.yaw) * s * 2.4], then: { act: p.temper === 'shy' ? 'startle' : 'protest', t: 2.4, face } }; if (p.group) breakUp(p.group); } }

      dx /= d || 1; dz /= d || 1;
      // step round you and round each other
      let push = 0;
      const avoid = (x, z, room) => { const ox = x - p.x, oz = z - p.z, f = ox * dx + oz * dz, s = -ox * dz + oz * dx, k = Math.hypot(ox, oz); if (k < room && f > -0.3 && Math.abs(s) < 0.75) { push += (s > 0 ? -1 : 1) * (1 - k / room) * 1.5; if (k < 0.75 && f > 0) go *= 0.35; } };
      if (act && !(p.spot && !p.spot.there)) go = 0;
      if (go) { if (you) avoid(you.x, you.z, 2.6); if (ride) avoid(ride.x, ride.z, 5); for (const o of people) if (o !== p && o !== p.with && o !== p.lead && Math.abs(o.x - p.x) < 2 && Math.abs(o.z - p.z) < 2) avoid(o.x, o.z, 1.8); }
      const px = p.x, pz = p.z;
      if (p.group && !p.clear_) { p.clear_ = true; clear?.(p, 0.3); }      // nobody stands inside a lamp post
      if (go) { p.x += (dx * go - dz * push) * dt; p.z += (dz * go + dx * push) * dt; clear?.(p, 0.22); }
      if (p.react?.jump) { p.x += p.react.jump[0] * dt; p.z += p.react.jump[1] * dt; clear?.(p, 0.22); }
      if (you && !p.sat) { const ox = p.x - you.x, oz = p.z - you.z, k = Math.hypot(ox, oz); if (k < 0.5 && k > 0.01) { p.x = you.x + (ox / k) * 0.5; p.z = you.z + (oz / k) * 0.5; if (!p.react && !p.talk && !(p.hit > time.value)) { p.hit = time.value + 6; const face = () => Math.atan2(focus.x - p.x, focus.z - p.z); p.react = { act: p.temper === 'grumpy' || p.temper === 'proud' ? 'protest' : 'startle', t: 0.9, face }; say(p, WORDS.bump[p.temper]); } } }
      const mx = p.x - px, mz = p.z - pz, moved = Math.hypot(mx, mz), v = p.v = lerp(p.v ?? 0, moved / Math.max(dt, 1e-4), 1 - Math.exp(-10 * dt)), walking = !act && v > 0.12;
      turnTo(p, want ?? (v > 0.15 ? Math.atan2(mx, mz) : p.yaw), sit ? 4 : 6, dt);

      /* which movement, and how far through it */
      const name = walking ? (p.pace > 1.5 && p.gait !== 'brisk' && !p.with ? 'brisk' : p.gait) : act ?? (p.last_ && !T.idle.includes(p.last_) ? T.idle[0] : p.last_ ?? T.idle[0]);
      if (!walking && !act) p.last_ = name;
      if (name !== p.act) { p.from = p.row ?? clip.clips[p.act].row; p.act = name; p.blend = 0; if (!walking) p.clock = 0; }
      const c = clip.clips[name]; p.clock += dt; p.phase += moved / ((c.stride ?? 1.3) * p.size);
      const t = walking ? p.phase % 1 : (p.clock / c.seconds) % 1, at = t * N, a = Math.floor(at) % N, b = (a + 1) % N;
      p.row = c.row + a; p.blend = Math.min(1, p.blend + dt / (act === 'startle' ? 0.12 : 0.38));
      p.headY = lerp(p.headY, hy, 1 - Math.exp(-5 * dt)); p.headP = lerp(p.headP, hp, 1 - Math.exp(-5 * dt)); p.sat = lerp(p.sat, sit ? 1 : 0, 1 - Math.exp(-6 * dt)); if (p.sat < 0.01) p.sat = 0;
      const y = groundAt(p.x, p.z), ex = p.x - eyeAt.x, ez = p.z - eyeAt.z, away = Math.hypot(ex, ez, y + 1 - eyeAt.y);
      p.y = lerp(p.y ?? y, y, 1 - Math.exp(-14 * dt));
      if (away > far * (0.5 + 0.5 * near_) || (flat && ex * ahead.x + ez * ahead.z < -9)) continue;
      const m = p.look.mesh; if (m.count >= p.look.room) continue; const slot = m.count++, back = p.sat * 0.62, g = m.geometry.attributes, soft = smooth(0, 1, p.blend), seat = p.spot?.sit ?? null;
      m.setMatrixAt(slot, m4.compose(p4.set(p.x - Math.sin(p.yaw) * back, p.y + (seat ? seat.y : 0), p.z - Math.cos(p.yaw) * back), q4.setFromAxisAngle(UP, p.yaw), sc.setScalar(p.size)));
      if (p.blend < 1) g.aGait.setXYZW(slot, p.from, c.row + a, soft, c.prop); else g.aGait.setXYZW(slot, c.row + a, c.row + b, at - Math.floor(at), c.prop);
      g.aLook.setXYZW(slot, clamp(p.headY, -1.15, 1.15), p.headP, p.seed, shut);
    }
    for (const { mesh: m } of looks) { m.visible = m.count > 0; if (!m.count) continue; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aGait.needsUpdate = true; m.geometry.attributes.aLook.needsUpdate = true; }
  });
  return { stand, finest, clip, looks, whole: looks.reduce((s, l) => s + (l.mesh.geometry.index.count / 3) * people.filter((p) => p.look === l).length, 0) };
}
