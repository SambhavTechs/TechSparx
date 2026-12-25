// The Hero Lab: faces, bodies, moves, attacks, things to hold, and cars.
//
//   Archetypes     one click makes a whole character: body, face, clothes, attacks.
//   Face and body  sliders for brow, eyes, nose, cheeks, jaw, chin, lips, head and ears, muscle, and finer skin (up to 50k triangles).
//   Snap dots      drag a sword, shield, hat or cape near someone and green dots light up. Let go on one and it stays there.
//   Moves          ready-made combat moves, and a recorder: drag the joints, press + Keyframe, play it back at any speed.
//   Attacks        up to five effect layers each, on the keys 1, 2, 3 and the mouse button while you play (P).
//   Cars           swap bumper, hood, roof, spoiler and rims; ride height, camber, headlight glow and paint.
//
// Everything is kept inside the shape's own saved data, so Undo, saving and sharing work without extra code.

import * as THREE from 'three';
import { BODY, HAIR, OUTFITS, LEGS, rigOf } from './people.js';
import { CARS, CAR_PARTS } from './car-forge.js';
import { initGamePack } from './game-pack.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = V3(0, 1, 0);

/* ================================================================ moves */

const LIMBS = ['armR', 'armL', 'legR', 'legL'];
const IDLE = { armR: [[0.16, -1, 0.05], [0.08, -1, 0.12]], armL: [[0.16, -1, 0.05], [0.08, -1, 0.12]], legR: [[0.06, -1, 0], [0.04, -1, 0]], legL: [[0.06, -1, 0], [0.04, -1, 0]], spine: [0, 0, 0], head: [0, 0] };
const FIGHT = { armR: [[0.25, -0.9, 0.35], [-0.35, 0.75, 0.7]], armL: [[0.2, -0.75, 0.6], [-0.3, 0.8, 0.65]], legR: [[0.16, -1, -0.16], [0.05, -1, -0.3]], legL: [[0.12, -1, 0.34], [0.03, -1, -0.02]], spine: [0.1, -0.25, 0], head: [0.03, 0.2] };
const R = (more) => ({ ...FIGHT, ...more });
// Each move is a list of [seconds, pose].
export const MOVES = {
  jab: { name: 'Jab Combo', keys: [[0, FIGHT], [0.1, R({ armL: [[0.1, -0.05, 1], [-0.05, 0.05, 1]], spine: [0.12, -0.55, 0] })], [0.22, FIGHT], [0.34, R({ armR: [[0.05, 0, 1], [-0.1, 0.05, 1]], spine: [0.18, 0.55, 0], legR: [[0.12, -1, -0.3], [0.05, -0.9, -0.6]] })], [0.62, FIGHT]] },
  uppercut: { name: 'Uppercut', keys: [[0, FIGHT], [0.16, R({ armR: [[0.25, -1, -0.1], [0, -0.5, 1]], spine: [0.4, -0.35, 0.12], legR: [[0.18, -0.85, 0.3], [0.05, -0.85, -0.6]], legL: [[0.12, -0.8, 0.6], [0.03, -1, -0.35]], hop: -0.09 })], [0.3, R({ armR: [[0.1, 0.55, 0.85], [-0.1, 1, 0.2]], spine: [-0.2, 0.4, 0], legR: [[0.1, -1, -0.12], [0.05, -1, -0.3]], legL: [[0.1, -1, 0.1], [0.04, -1, 0]], hop: 0.06 })], [0.7, FIGHT]] },
  kick: { name: 'Roundhouse Kick', keys: [[0, FIGHT], [0.16, R({ legR: [[0.6, -0.5, 0.6], [0.1, -0.8, -0.7]], spine: [-0.1, -0.5, -0.25] })], [0.3, R({ legR: [[0.75, 0.12, 0.75], [0.35, 0.15, 1]], armR: [[0.7, -0.5, -0.4], [0.4, -0.6, 0.3]], spine: [-0.18, 0.5, -0.4] })], [0.42, R({ legR: [[0.4, -0.2, 0.9], [0.1, -0.9, 0.2]], spine: [0, 0.35, -0.2] })], [0.75, FIGHT]] },
  slash: { name: 'Sword Slash', keys: [[0, FIGHT], [0.18, R({ armR: [[0.75, 0.6, -0.25], [0.2, 0.9, -0.4]], spine: [-0.1, -0.6, 0.1] })], [0.3, R({ armR: [[0.1, -0.25, 1], [-0.55, -0.3, 0.9]], spine: [0.24, 0.45, 0] })], [0.4, R({ armR: [[-0.35, -0.7, 0.75], [-0.9, -0.5, 0.2]], spine: [0.3, 0.8, 0] })], [0.75, FIGHT]] },
  blast: { name: 'Energy Push', keys: [[0, FIGHT], [0.22, R({ armR: [[0.4, -0.7, -0.5], [0, -0.1, 1]], armL: [[0.4, -0.7, -0.5], [0, -0.1, 1]], spine: [-0.12, 0, 0] })], [0.34, R({ armR: [[0.12, 0, 1], [-0.12, 0.08, 1]], armL: [[0.12, 0, 1], [-0.12, 0.08, 1]], spine: [0.22, 0, 0] })], [0.62, R({ armR: [[0.12, 0, 1], [-0.12, 0.08, 1]], armL: [[0.12, 0, 1], [-0.12, 0.08, 1]], spine: [0.2, 0, 0] })], [0.95, FIGHT]] },
  slam: { name: 'Ground Slam', keys: [[0, FIGHT], [0.24, R({ armR: [[0.35, 1, 0.1], [-0.2, 1, -0.2]], armL: [[0.35, 1, 0.1], [-0.2, 1, -0.2]], spine: [-0.25, 0, 0], hop: 0.2 })], [0.38, R({ armR: [[0.15, -0.8, 0.7], [-0.1, -1, 0.3]], armL: [[0.15, -0.8, 0.7], [-0.1, -1, 0.3]], spine: [0.75, 0, 0], legR: [[0.2, -0.45, 0.9], [0.05, -0.9, -0.55]], legL: [[0.2, -0.45, 0.9], [0.05, -0.9, -0.55]], hop: -0.22 })], [0.62, R({ spine: [0.7, 0, 0], armR: [[0.15, -0.8, 0.7], [-0.1, -1, 0.3]], armL: [[0.15, -0.8, 0.7], [-0.1, -1, 0.3]], legR: [[0.2, -0.45, 0.9], [0.05, -0.9, -0.55]], legL: [[0.2, -0.45, 0.9], [0.05, -0.9, -0.55]], hop: -0.22 })], [1.05, FIGHT]] },
  block: { name: 'Block', keys: [[0, FIGHT], [0.1, R({ armR: [[0.1, -0.5, 0.8], [-0.35, 1, 0.1]], armL: [[0.1, -0.5, 0.8], [-0.35, 1, 0.1]], spine: [0.22, 0, 0], head: [0.25, 0] })], [0.6, R({ armR: [[0.1, -0.5, 0.8], [-0.35, 1, 0.1]], armL: [[0.1, -0.5, 0.8], [-0.35, 1, 0.1]], spine: [0.22, 0, 0], head: [0.25, 0] })], [0.8, FIGHT]] },
  victory: { name: 'Victory', keys: [[0, IDLE], [0.3, { ...IDLE, armR: [[0.4, 1, 0], [-0.1, 1, 0.1]], armL: [[0.5, -0.8, 0], [-0.8, -0.3, 0.3]], spine: [-0.12, 0, 0], head: [-0.2, 0] }], [1.2, { ...IDLE, armR: [[0.4, 1, 0], [-0.1, 1, 0.1]], armL: [[0.5, -0.8, 0], [-0.8, -0.3, 0.3]], spine: [-0.12, 0.1, 0], head: [-0.2, 0] }], [1.6, IDLE]] },
};
// The rig counts its first arm on the +x side, which is a person's own left. The moves above are written for their right, so they are swapped over.
const swap = (p) => ({ ...p, armR: p.armL, armL: p.armR, legR: p.legL, legL: p.legR, spine: [p.spine[0], -p.spine[1], -p.spine[2]], head: [p.head[0], -p.head[1]] });
for (const m of Object.values(MOVES)) m.keys = m.keys.map(([t, p]) => [t, swap(p)]);
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), vA = V3(), vB = V3();
export function blend(a, b, t) {
  const out = { spine: a.spine.map((x, i) => lerp(x, b.spine[i], t)), head: a.head.map((x, i) => lerp(x, b.head[i], t)), hop: lerp(a.hop ?? 0, b.hop ?? 0, t) };
  for (const k of LIMBS) out[k] = [0, 1].map((i) => { vA.set(...a[k][i]).normalize(); vB.set(...b[k][i]).normalize(); return vA.applyQuaternion(qA.identity().slerp(qB.setFromUnitVectors(vA, vB), t)).toArray(); });
  return out;
}
export function poseAt(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const k = (t - keys[i - 1][0]) / Math.max(1e-4, keys[i][0] - keys[i - 1][0]); return blend(keys[i - 1][1], keys[i][1], k * k * (3 - 2 * k)); }
  return keys.at(-1)[1];
}
// Standing, walking and running, worked out so exported characters have them as well.
const limb = (a, bend, x = 0.04) => [[x, -Math.cos(a), Math.sin(a)], [x * 0.5, -Math.cos(a - bend), Math.sin(a - bend)]];
const cycle = (seconds, stride, knee, arm, elbow, lean, bounce) => Array.from({ length: 13 }, (_, i) => { const p = (i / 12) * Math.PI * 2, s = Math.sin(p), leg = (q) => limb(Math.cos(q) * stride + 0.05, 0.12 + knee * Math.max(0, Math.sin(q + Math.PI)) ** 1.5); return [(i / 12) * seconds, { armR: [[0.13, -Math.cos(arm * Math.cos(p)), -Math.sin(arm * Math.cos(p))], [0.03, -Math.cos(elbow - arm * Math.cos(p)), Math.sin(elbow - arm * Math.cos(p))]], armL: [[0.13, -Math.cos(arm * Math.cos(p)), Math.sin(arm * Math.cos(p))], [0.03, -Math.cos(elbow + arm * Math.cos(p)), Math.sin(elbow + arm * Math.cos(p))]], legR: leg(p), legL: leg(p + Math.PI), spine: [lean, 0.1 * Math.cos(p), 0.02 * s], head: [-lean * 0.6, -0.06 * Math.cos(p)], hop: -bounce * Math.cos(p) ** 2 }]; });
export const LOOPS = {
  Idle: [[0, IDLE], [1.4, { ...IDLE, spine: [0.025, 0.02, 0.01], head: [-0.02, 0.08], armR: [[0.18, -1, 0.07], [0.08, -1, 0.16]] }], [2.8, IDLE]],
  Walk: cycle(1.05, 0.46, 0.95, 0.4, 0.28, 0.05, 0.035), Run: cycle(0.66, 0.78, 1.65, 0.75, 1.45, 0.2, 0.05),
};

/* ============================================================== attacks */

export const SHAPES = { slash: 'Slash Ribbon', burst: 'Particle Burst', vortex: 'Spiral Vortex', beam: 'Energy Beam', ring: 'Shockwave Ring' };
export const MOTIONS = { shoot: 'Shoot Forward', expand: 'Expand', orbit: 'Orbit', rise: 'Rise', spiral: 'Spiral' };
const layer = (shape, motion, core, edge, more = {}) => ({ shape, motion, speed: 1, noise: 0.4, core, edge, glow: 1.6, ...more });
export const EFFECTS = {
  ember: { name: 'Ember Slash', move: 'slash', layers: [layer('slash', 'expand', '#fff2c0', '#ff5a1c', { noise: 0.6 }), layer('burst', 'shoot', '#ffd27a', '#ff3a10', { speed: 1.2 })] },
  tide: { name: 'Tide Bolt', move: 'blast', layers: [layer('beam', 'shoot', '#eaffff', '#1f9dff'), layer('vortex', 'shoot', '#bdf4ff', '#2a5cff', { noise: 0.7 }), layer('burst', 'shoot', '#ffffff', '#38c8ff')] },
  quake: { name: 'Quake Ring', move: 'slam', layers: [layer('ring', 'expand', '#ffeab0', '#c0691e', { glow: 1.2 }), layer('ring', 'expand', '#fff7dd', '#ffb13a', { speed: 1.6 }), layer('burst', 'rise', '#d9b98a', '#7b5230', { glow: 0.5 })] },
  storm: { name: 'Storm Coil', move: 'uppercut', layers: [layer('vortex', 'rise', '#f3eaff', '#8a4dff', { noise: 0.9, glow: 2.2 }), layer('burst', 'spiral', '#ffffff', '#b07bff')] },
  frost: { name: 'Frost Bloom', move: 'kick', layers: [layer('slash', 'expand', '#ffffff', '#7fe3ff', { noise: 0.2 }), layer('ring', 'expand', '#eaffff', '#58b8ff'), layer('burst', 'expand', '#ffffff', '#9fe8ff', { speed: 0.7 })] },
  comet: { name: 'Shadow Comet', move: 'jab', layers: [layer('burst', 'shoot', '#ff9df0', '#5b1bff', { speed: 1.4 }), layer('ring', 'shoot', '#ffd0fa', '#9a22ff'), layer('vortex', 'orbit', '#ffb6f5', '#3a0f9c')] },
};
const DEFAULT_ATTACKS = () => ({ 1: structuredClone(EFFECTS.ember), 2: structuredClone(EFFECTS.tide), 3: structuredClone(EFFECTS.quake) });

const FX_NOISE = `float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p) { return fn(p) * 0.55 + fn(p * 2.1 + 7.0) * 0.3 + fn(p * 4.3 + 3.0) * 0.15; }`;
const FX_HEAD = `varying vec2 vUv; uniform float uT, uNoise, uGlow; uniform vec3 uCore, uEdge; ${FX_NOISE}
  void ink(float body, float heat) { float a = clamp(body, 0.0, 1.0); if (a < 0.004) discard; vec3 c = mix(uEdge, uCore, clamp(heat, 0.0, 1.0)); gl_FragColor = vec4(c * (0.35 + 0.85 * uGlow) * a, a); }`;
const FX_FRAGMENT = {
  slash: `void main() { float head = uT * 1.75, n = fb(vec2(vUv.x * 7.0 - uT * 3.0, vUv.y * 3.0)); float trail = smoothstep(head - 0.95, head - 0.05, vUv.x) * smoothstep(head + 0.02, head - 0.04, vUv.x);
    float rim = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.9, vUv.y); float b = trail * rim * mix(1.0, smoothstep(0.25, 0.7, n + vUv.y * 0.45), uNoise) * smoothstep(1.0, 0.75, uT); ink(b * 1.5, pow(vUv.y, 3.0) * 1.2 * trail); }`,
  ring: `void main() { float n = fb(vec2(vUv.x * 18.0, vUv.y * 2.0 + uT * 2.0)); float r = smoothstep(0.0, 0.7, vUv.y) * smoothstep(1.0, 0.86, vUv.y); ink(r * mix(1.0, smoothstep(0.2, 0.7, n + vUv.y * 0.3), uNoise) * pow(1.0 - uT, 1.3) * 1.6, pow(vUv.y, 5.0) * 1.3); }`,
  beam: `void main() { float n = fb(vec2(vUv.x * 6.0, vUv.y * 9.0 - uT * 14.0)); float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.82, vUv.y); ink(ends * mix(0.85, 0.25 + n * 1.2, uNoise) * smoothstep(1.0, 0.6, uT) * smoothstep(0.0, 0.08, uT), 0.35 + n * 0.8); }`,
  vortex: `void main() { float w = fract(vUv.x * 2.0 + vUv.y * 2.4 - uT * 2.6), n = fb(vec2(vUv.x * 9.0, vUv.y * 8.0 - uT * 5.0)); float s = smoothstep(0.05, 0.45, w) * smoothstep(0.62, 0.5, w); ink(s * mix(1.0, 0.3 + n * 1.3, uNoise) * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.6, vUv.y) * smoothstep(1.0, 0.65, uT) * smoothstep(0.0, 0.1, uT) * 1.3, smoothstep(0.3, 0.5, w)); }`,
};
const FX_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const BURST_VERTEX = `attribute vec4 aSeed; uniform float uT, uNoise, uHigh; varying float vLife;
  void main() { float t = min(1.0, uT * (0.75 + aSeed.w * 0.6)); vLife = 1.0 - t; float out_ = 1.0 - pow(1.0 - t, 2.2);
    vec3 p = aSeed.xyz * out_ * 1.15; p += vec3(sin(aSeed.w * 40.0 + t * 9.0), cos(aSeed.w * 57.0 + t * 8.0), sin(aSeed.w * 71.0 - t * 7.0)) * uNoise * 0.22 * t; p.y -= t * t * 0.35;
    vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uHigh * projectionMatrix[1][1] * (0.018 + 0.05 * aSeed.w * vLife) / max(0.1, -mv.z), 1.0, 90.0); }`;
const BURST_FRAGMENT = `varying float vLife; uniform float uGlow; uniform vec3 uCore, uEdge; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); float a = smoothstep(1.0, 0.0, d) * vLife; if (a < 0.01) discard; gl_FragColor = vec4(mix(uEdge, uCore, smoothstep(0.5, 0.0, d) * vLife) * (0.45 + 1.2 * uGlow) * a, a); }`;

let kit = null;
function fxGeometry(shape) {
  kit ??= (() => {
    const seeds = 240, at = new Float32Array(seeds * 4);
    for (let i = 0; i < seeds; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u), r = 0.35 + 0.65 * Math.random(); at.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r, Math.random()], i * 4); }
    const burst = new THREE.BufferGeometry(); burst.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seeds * 3), 3)); burst.setAttribute('aSeed', new THREE.BufferAttribute(at, 4));
    const arc = (r0, r1, from, sweep, n) => { const g = new THREE.PlaneGeometry(1, 1, n, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5, a = from + sweep * u, r = lerp(r0, r1, v); p.setXYZ(i, Math.sin(a) * r, (v - 0.5) * 0.06, Math.cos(a) * r); } return g; };
    return { burst, slash: arc(0.62, 1.3, 1.75, -3.5, 60), ring: arc(0.55, 1, 0, Math.PI * 2, 90), beam: new THREE.CylinderGeometry(0.16, 0.1, 1, 28, 24, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), vortex: new THREE.CylinderGeometry(0.62, 0.22, 1.5, 48, 24, true) };
  })();
  return kit[shape] ?? kit.ring;
}

/* ================================================================ looks */

// face: jaw, nose width, brow, cheeks | brow ridge, eye tilt, nose bridge, cheekbones, (spare), chin, lips, cranium, ears
const ARCHETYPES = {
  anime: { name: 'Anime Fighter', person: { build: 'athletic', muscle: 0.62, outfit: 'tee', legs: 'cargo', shirt: '#ff7a1a', pants: '#1f3fae', hair: 'curly', hairColor: '#f2c230', skin: '#f0c8aa' }, up: 'local', face: [0.15, 0.2, 0.7, 0.4, 0.6, 0.85, 0.35, 0.6, 0.5, 0.35, 0.3, 0.7, 0.4], attacks: ['tide', 'comet', 'quake'] },
  boss: { name: 'Street Boss', person: { build: 'broad', muscle: 0.8, outfit: 'jacket', legs: 'cargo', shirt: '#1c1d21', pants: '#26282e', outer: '#4a1f1f', hair: 'buzz', hairColor: '#1b1512', skin: '#8a5533' }, up: 'street', face: [0.9, 0.75, 0.8, 0.4, 0.9, 0.35, 0.6, 0.55, 0.5, 0.8, 0.6, 0.45, 0.55], attacks: ['comet', 'ember', 'quake'] },
  cyber: { name: 'Cyber Shadow', person: { build: 'slim', muscle: 0.55, outfit: 'hoodie', legs: 'cargo', shirt: '#15181f', pants: '#0f1116', hair: 'bob', hairColor: '#3ce0ff', skin: '#cf9f74' }, up: 'street', face: [0.3, 0.3, 0.5, 0.7, 0.45, 0.8, 0.6, 0.85, 0.5, 0.5, 0.55, 0.5, 0.4], attacks: ['storm', 'comet', 'frost'] },
  vip: { name: 'Estate VIP', person: { build: 'tall', muscle: 0.5, outfit: 'suit', legs: 'jeans', shirt: '#eef0f2', pants: '#1c2231', outer: '#1d2433', hair: 'short', hairColor: '#4a2f20', skin: '#5f3424' }, up: 'presidential', face: [0.55, 0.45, 0.5, 0.65, 0.5, 0.5, 0.7, 0.75, 0.5, 0.6, 0.55, 0.5, 0.45], attacks: ['frost', 'storm', 'tide'] },
  athlete: { name: 'Athlete', person: { build: 'athletic', muscle: 0.85, outfit: 'tee', legs: 'shorts', shirt: '#e9edf2', pants: '#c9302c', hair: 'ponytail', hairColor: '#2f2320', skin: '#b98a5a' }, up: 'local', face: [0.55, 0.45, 0.5, 0.6, 0.5, 0.6, 0.5, 0.65, 0.5, 0.55, 0.55, 0.5, 0.5], attacks: ['ember', 'frost', 'storm'] },
};
const FACE = [[4, 'Brow Ridge'], [5, 'Eye Tilt'], [6, 'Nose Bridge'], [1, 'Nose Width'], [7, 'Cheekbones'], [0, 'Jawline'], [9, 'Chin'], [10, 'Lip Fullness'], [11, 'Cranium'], [12, 'Ears']];
const TONES = ['#2f1a13', '#3b2219', '#5f3424', '#7a4a2e', '#8a5533', '#a8743f', '#b98a5a', '#cf9f74', '#e0b28a', '#f0c8aa', '#f6d8c2'];
const fullFace = (f = []) => Array.from({ length: 13 }, (_, i) => f[i] ?? 0.5);

export function initWorkshopLab(app) {
  const { $, state, world, scene, camera, renderer } = app;
  const isPerson = (o) => !!o?.userData.person && o.parent === world, el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const personaOf = (o) => app.livingHumans.personaOf(o);
  const free = () => { if (state.busy || app.isBusy()) return false; return true; };

  /* ============================================================= acting */

  const acts = new Map();                                           // person -> the move they are doing
  function act(o, keys, { speed = 1, loop = false, from = 0 } = {}) { acts.set(o, { keys, speed, loop, t: from, rig: keys[0][1], start: performance.now() }); }
  const moveOf = (o, id) => (id?.startsWith?.('own:') ? o.userData.person.moves?.[+id.slice(4)]?.keys : MOVES[id]?.keys) ?? MOVES.jab.keys;
  app.actions = {
    act, stop: (o) => { acts.delete(o); app.sit.drives.delete(o); },
    drive(o, moving) { const a = acts.get(o); return a ? { rig: a.rig, key: `act${a.t.toFixed(3)}`, full: !moving, upper: moving, hop: a.rig.hop ?? 0 } : null; },
  };
  app.frameHooks.unshift((dt) => {
    for (const [o, a] of acts) {
      const end = a.keys.at(-1)[0];
      a.t += Math.min(dt, 0.05) * a.speed;
      if (a.t > end) { if (a.loop) a.t %= Math.max(end, 0.05); else { acts.delete(o); if (o !== app.possessed) app.sit.drives.delete(o); if (rec.preview === o) stopPreview(); continue; } }
      if (o.parent !== world) { acts.delete(o); continue; }
      a.rig = poseAt(a.keys, a.t);
      if (o !== app.possessed) app.sit.drives.set(o, app.actions.drive(o, false));
    }
  });

  /* =========================================================== effects */

  const casts = [], fxRoot = new THREE.Group(); fxRoot.name = 'effects'; scene.add(fxRoot); app.overlays.push(fxRoot); app.hiddenInPictures.push(() => [fxRoot]);
  function cast(origin, yaw, layers, { hurt = false, size = 1 } = {}) {
    const seen = new Set();
    for (const L of layers.slice(0, 5)) {
      const uniforms = { uT: { value: 0 }, uNoise: { value: L.noise }, uGlow: { value: L.glow }, uCore: { value: new THREE.Color(L.core) }, uEdge: { value: new THREE.Color(L.edge) }, uHigh: { value: renderer.domElement.height / 2 } };
      const burst = L.shape === 'burst', material = new THREE.ShaderMaterial({ uniforms, vertexShader: burst ? BURST_VERTEX : FX_VERTEX, fragmentShader: burst ? BURST_FRAGMENT : `${FX_HEAD}\n${FX_FRAGMENT[L.shape] ?? FX_FRAGMENT.ring}`, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, toneMapped: false });
      material.blending = THREE.AdditiveBlending; material.premultipliedAlpha = true;
      const mesh = new (burst ? THREE.Points : THREE.Mesh)(fxGeometry(L.shape), material); mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 12;
      const pivot = new THREE.Group(); pivot.position.copy(origin); pivot.rotation.y = yaw; pivot.add(mesh); fxRoot.add(pivot);
      casts.push({ L, mesh, pivot, material, t: 0, life: (L.motion === 'shoot' ? 1 : 0.8) / clamp(L.speed, 0.5, 2), size, hurt, seen, yaw, forward: V3(Math.sin(yaw), 0, Math.cos(yaw)) });
    }
  }
  const at = V3();
  app.frameHooks.push((dt) => {
    for (let i = casts.length - 1; i >= 0; i--) {
      const c = casts[i], { L, mesh } = c;
      c.t += dt / c.life;
      if (c.t >= 1) { c.pivot.removeFromParent(); c.material.dispose(); casts.splice(i, 1); continue; }
      const t = c.t, a = t * Math.PI * 2 * 1.5, flat = L.shape === 'ring', soft = 1 - (1 - t) ** 2;
      let s = c.size, x = 0, y = 0, z = 0.55;
      if (L.motion === 'shoot') { z = 0.5 + soft * 7; s *= 0.65 + 0.5 * t; } else if (L.motion === 'expand') { s *= 0.35 + soft * (flat ? 3.4 : 1.5); z = flat ? 0 : 0.2; } else if (L.motion === 'orbit') { x = Math.sin(a) * 1.15; z = Math.cos(a) * 1.15; s *= 0.55; } else if (L.motion === 'rise') { y = -0.7 + soft * 2.1; z = 0.7; } else { x = Math.sin(a) * (0.4 + t); z = Math.cos(a) * (0.4 + t); y = -0.6 + soft * 2; s *= 0.6; }
      if (flat && L.motion === 'expand') y = -0.95 * c.size;
      mesh.position.set(x, y, z); mesh.rotation.set(0, 0, 0);
      if (L.shape === 'slash') { mesh.rotation.set(0.12, 0, 0.42); mesh.position.z -= 0.35; } else if (flat && L.motion !== 'expand') mesh.rotation.x = Math.PI / 2; else if (L.shape === 'vortex' && L.motion === 'shoot') mesh.rotation.x = Math.PI / 2;
      if (L.shape === 'beam') { mesh.scale.set(s * 1.1, s * 1.1, L.motion === 'shoot' ? 0.6 + soft * 7 : s * 2.4); if (L.motion === 'shoot') mesh.position.z = 0.5; if (L.motion === 'rise') mesh.rotation.x = -Math.PI / 2; } else mesh.scale.setScalar(s);
      c.material.uniforms.uT.value = t;
      if (c.hurt && app.combat) {
        c.pivot.updateMatrixWorld(true); mesh.getWorldPosition(at);
        if (L.shape === 'beam') for (let k = 0.5; k < 0.6 + soft * 7; k += 0.6) app.combat.hit(at.copy(c.pivot.position).addScaledVector(c.forward, k), 0.35, 24, c.forward.clone().multiplyScalar(6), c.seen);
        else app.combat.hit(at, flat && L.motion === 'expand' ? s : L.shape === 'slash' ? 1.15 : 0.7 * Math.max(0.7, s), 24, L.motion === 'shoot' || L.shape === 'slash' ? c.forward.clone().multiplyScalar(6) : at.set(0, 0, 0).addScaledVector(c.forward, 4), c.seen);
      }
    }
  });
  const attacksOf = (o) => ({ ...DEFAULT_ATTACKS(), ...(o.userData.person.attacks ?? {}) });
  let ready = 0;
  function attack(o, n, { yaw = null, hurt = false } = {}) {
    const A = attacksOf(o)[n], keys = moveOf(o, A.move), turn = yaw ?? new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y, tall = app.currentSize(o).y;
    act(o, keys, { speed: A.pace ?? 1 });
    // the effect leaves at the move's strongest moment
    const strike = keys[Math.max(1, Math.ceil(keys.length / 2) - (keys.length > 4 ? 1 : 0))][0] / (A.pace ?? 1);
    setTimeout(() => { if (o.parent !== world) return; const low = app.worldBox(o).min.y, now = o === app.possessed ? app.livingHumans.playing.yaw + Math.PI : turn; cast(V3(o.position.x, low + tall * 0.66, o.position.z), now, A.layers, { hurt, size: tall / 1.8 }); }, strike * 1000);
  }
  const strikeNow = (n) => { const now = performance.now(), o = app.possessed; if (!o || now < ready) return; ready = now + 380; attack(o, n, { hurt: true }); };
  app.playHooks.key.push((key) => { if (!['1', '2', '3'].includes(key)) return false; strikeNow(+key); return true; });
  app.playHooks.press.push(() => strikeNow(1));
  app.playHooks.leave.push((you) => acts.delete(you.obj));

  /* ========================================================= snap dots */

  const DOTS = { hand: 'Right Hand', left: 'Left Hand', back: 'Back', head: 'Head', roof: 'Car Roof' };
  const dotMaterial = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#5dff9b'); g.addColorStop(0.6, 'rgba(40,255,130,.35)'); g.addColorStop(1, 'rgba(40,255,130,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }); };
  const dotMat = dotMaterial(), dots = Array.from({ length: 12 }, () => { const s = new THREE.Sprite(dotMat); s.visible = false; s.renderOrder = 40; s.raycast = () => {}; scene.add(s); app.overlays.push(s); app.hiddenInPictures.push(() => [s]); return s; });
  const isCar = (o) => !!o.userData.car || (/car\b|coupe|supercar|suv|hatchback|sedan|pickup|van\b|taxi|truck/i.test(o.userData.name ?? '') && !o.userData.living && !o.userData.person);
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), one = V3(1, 1, 1);
  // Where a place on someone is right now, as position and turn (the same on every body size).
  function socketAt(o, place) {
    if (place === 'roof') { const b = app.worldBox(o); return { p: V3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2), q: o.quaternion.clone(), k: 1 }; }
    const live = app.livingBody.bones(o), k = app.currentSize(o).y / 1.8;
    if (!live) { const low = app.worldBox(o).min.y, l = { hand: V3(-0.26, 0.82, 0.06), left: V3(0.26, 0.82, 0.06), back: V3(0, 1.2, -0.17), head: V3(0, 1.68, 0) }[place].multiplyScalar(k).applyQuaternion(o.quaternion); return { p: l.add(V3(o.position.x, low, o.position.z)), q: o.quaternion.clone(), k }; }
    app.sit.actors.get(o).root.updateMatrixWorld(true);
    const bone = place === 'hand' ? live.bones[7] : place === 'left' ? live.bones[4] : place === 'back' ? live.bones[1] : live.head, p = V3(), q = new THREE.Quaternion(), s = V3();
    bone.matrixWorld.decompose(p, q, s);
    p.add((place === 'hand' || place === 'left' ? V3(0, -0.075, 0.012) : place === 'back' ? V3(0, 0.38, -0.16) : V3(0, 0.27, -0.005)).multiply(s).applyQuaternion(q));
    return { p, q, k: s.y };
  }
  function placesNear(o) {
    const out = [];
    for (const x of world.children) {
      if (x === o || !x.visible || x.userData.hole || x.position.distanceTo(camera.position) > 25) continue;
      if (isPerson(x)) for (const p of ['hand', 'left', 'back', 'head']) out.push([x, p, socketAt(x, p).p]);
      else if (isCar(x)) out.push([x, 'roof', socketAt(x, 'roof').p]);
    }
    return out;
  }
  const holdable = (o) => o && !o.userData.person && !o.userData.living && !o.userData.mount && !o.userData.ground && !o.userData.play && !isCar(o) && app.currentSize(o).length() < 4;
  let near = null;
  const hand = { x: -1e4, y: -1e4 };
  window.addEventListener('pointermove', (e) => { hand.x = e.clientX; hand.y = e.clientY; }, true);
  function showDots(o) {
    const list = holdable(o) ? placesNear(o) : [];
    // what counts is how close the pointer is on screen: a dragged thing slides along the floor, so it may be far behind the hand it is over
    const r = renderer.domElement.getBoundingClientRect(), far = list.map(([, , v]) => { at.copy(v).project(camera); return at.z > 1 ? 1e9 : Math.hypot(r.left + (at.x + 1) / 2 * r.width - hand.x, r.top + (1 - at.y) / 2 * r.height - hand.y); });
    near = null; let best = 44;
    list.forEach(([x, p], i) => { if (far[i] < best) { best = far[i]; near = [x, p]; } });
    for (let i = list.length - 1; i >= 0; i--) if (far[i] > 260) list.splice(i, 1);
    dots.forEach((s, i) => { const e = list[i]; s.visible = !!e; if (e) { const on = near && near[0] === e[0] && near[1] === e[1]; s.position.copy(e[2]); s.scale.setScalar((on ? 0.34 : 0.2) + 0.03 * Math.sin(performance.now() / 160 + i)); } });
  }
  // How an object sits in each place: long things are held at their lower end, capes hang, hats rest.
  function fit(o, place) {
    const g = o.geometry; g.boundingBox ?? g.computeBoundingBox();
    const s = app.currentSize(o), c = g.boundingBox.getCenter(V3()).multiply(o.scale), q = new THREE.Quaternion(), tallest = s.y >= s.x && s.y >= s.z ? 'y' : s.x >= s.z ? 'x' : 'z', cloth = /cape|cloak|scarf|banner|flag/i.test(o.userData.name ?? ''), shield = /shield/i.test(o.userData.name ?? '');
    if (tallest === 'x' && !cloth && !shield) q.setFromAxisAngle(V3(0, 0, 1), Math.PI / 2); else if (tallest === 'z' && !cloth && !shield) q.setFromAxisAngle(V3(1, 0, 0), -Math.PI / 2);
    const long = Math.max(s.x, s.y, s.z), p = c.clone().negate();
    if (place === 'head' || place === 'roof') return { p: p.add(V3(0, s.y / 2 - (place === 'head' ? Math.min(0.06, s.y * 0.6) : 0), 0)), q: new THREE.Quaternion() };
    if (place === 'hand' || place === 'left') {
      if (shield) { q.setFromEuler(new THREE.Euler(0, place === 'left' ? Math.PI / 2 : -Math.PI / 2, 0)); p.applyQuaternion(q).add(V3(place === 'left' ? 0.1 : -0.1, 0.06, 0)); return { p, q }; }
      const stand = new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), 1.75); p.applyQuaternion(q).add(V3(0, long > 0.35 ? long * 0.38 : 0, 0)).applyQuaternion(stand); return { p, q: stand.multiply(q) };
    }
    if (place === 'back') {
      if (cloth) { p.applyQuaternion(q).add(V3(0, -s.y / 2 + 0.13, -s.z / 2 + 0.005)); return { p, q }; }
      const lean = new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), shield ? 0 : 0.6); p.applyQuaternion(q).applyQuaternion(lean).add(V3(0, -0.05, -Math.min(s.x, s.y, s.z) / 2 - 0.02)); return { p, q: lean.multiply(q) };
    }
    return { p, q };
  }
  function attach(o, to, place) {
    const f = fit(o, place);
    app.attach(o, null);
    o.userData.free = true; o.userData.socket = { to: to.userData.id, at: place, p: f.p.toArray(), q: f.q.toArray() };
    follow(o); app.revision++;
  }
  function follow(o) {
    const s = o.userData.socket, to = app.byId(s.to);
    if (!to) { delete o.userData.socket; o.visible = true; return; }
    const { p, q, k } = socketAt(to, s.at), small = s.at === 'roof' ? 1 : k;
    o.quaternion.copy(q).multiply(qA.set(...s.q)); o.position.set(...s.p).multiplyScalar(s.at === 'roof' ? 1 : lerp(1, small, 0.0)).applyQuaternion(q).add(p);
    if (app.possessed === to && s.at === 'head') o.visible = false; else if (!o.visible && app.possessed !== to) o.visible = true;
    o.updateMatrixWorld(true);
  }
  app.dragHooks.push((o) => { if (o.userData.socket) { delete o.userData.socket; } });
  app.dropHooks.push((o) => {
    if (near && holdable(o)) { const [to, place] = near; attach(o, to, place); app.toast(`${o.userData.name} is on ${to.userData.person ? personaOf(to).name : to.userData.name}: ${DOTS[place]}. Drag it away to take it off.`); }
    near = null; dots.forEach((d) => { d.visible = false; });
  });
  app.sockets = { attach, at: socketAt, places: DOTS };

  /* ================================================ cloth in the wind */

  const wind = { uWind: { value: 0 } };
  function drape(o) {
    const m = o.material;
    if (m.userData.flow) { const k = m.userData.flow; k.uFlow.value = o.userData.flow ?? 0; return k; }
    if (!o.userData.flow) return null;
    const u = m.userData.flow = { uFlow: { value: o.userData.flow }, uTop: { value: 1 }, uLong: { value: 1 }, uPull: { value: V3() }, pull: V3(), last: o.position.clone() }, before = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
    m.side = THREE.DoubleSide;
    m.onBeforeCompile = (s, r) => {
      before?.call(m, s, r); Object.assign(s.uniforms, wind, { uFlow: u.uFlow, uTop: u.uTop, uLong: u.uLong, uPull: u.uPull });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind, uFlow, uTop, uLong; uniform vec3 uPull;')
        .replace('#include <project_vertex>', `float hang = clamp((uTop - position.y) / uLong, 0.0, 1.0); hang *= hang * uFlow;
          transformed += uPull * hang + vec3(sin(uWind * 2.3 + position.y * 5.0) * 0.05, 0.0, sin(uWind * 3.1 + position.y * 7.0 + position.x * 6.0) * 0.09 - 0.16) * hang * uLong;
          #include <project_vertex>`);
    };
    m.customProgramCacheKey = () => `${key?.() ?? ''}|flow`; m.needsUpdate = true;
    return u;
  }
  function flow(o) {
    app.pushUndo();
    if (isPerson(o)) { o.userData.person = { ...o.userData.person, breeze: !o.userData.person.breeze }; app.toast(o.userData.person.breeze ? 'Their hair flows in the wind' : 'Their hair hangs still'); } else { o.userData.flow = o.userData.flow ? 0 : 1; app.toast(o.userData.flow ? 'It flows like cloth in the wind' : 'It is still again'); }
    app.revision++; refresh();
  }

  /* ============================================== things to pick up */

  function gear(kind) {
    const parts = [], add = (g, color) => parts.push([g.index ? g.toNonIndexed() : g, new THREE.Color(color)]);
    if (kind === 'sword') { const s = new THREE.Shape(); s.moveTo(-0.032, 0); s.lineTo(-0.026, 0.74); s.lineTo(0, 0.86); s.lineTo(0.026, 0.74); s.lineTo(0.032, 0); add(new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2 }).translate(0, 0.2, -0.003), '#dfe5ec'); add(new THREE.CapsuleGeometry(0.016, 0.24, 6, 14).rotateZ(Math.PI / 2).translate(0, 0.19, 0), '#caa14a'); add(new THREE.CylinderGeometry(0.017, 0.02, 0.18, 18, 10).translate(0, 0.09, 0), '#3a2418'); add(new THREE.SphereGeometry(0.028, 18, 14).translate(0, -0.005, 0), '#caa14a'); }
    if (kind === 'shield') { const g = new THREE.SphereGeometry(0.62, 48, 20, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2).translate(0, 0, -0.5); add(g, '#39507a'); add(new THREE.TorusGeometry(0.36, 0.018, 10, 60), '#caa14a'); add(new THREE.SphereGeometry(0.075, 24, 14).scale(1, 1, 0.55).translate(0, 0, 0.115), '#caa14a'); }
    if (kind === 'cape') { const g = new THREE.BoxGeometry(0.62, 1.05, 0.014, 30, 44, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = 0.5 - y / 1.05; p.setX(i, p.getX(i) * (0.62 + 0.5 * t)); p.setZ(i, p.getZ(i) + Math.sin(p.getX(i) * 26) * 0.022 * (0.25 + t) + Math.abs(p.getX(i)) * 0.12 * (1 - t)); } g.computeVertexNormals(); add(g, '#8e1f2e'); }
    if (kind === 'crown') { const n = 96, g = new THREE.CylinderGeometry(0.128, 0.118, 0.09, n, 1, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, 0.03 + 0.05 * Math.abs(Math.sin((i % (n + 1)) / n * Math.PI * 7))); g.computeVertexNormals(); const inner = g.clone().scale(0.95, 1, 0.95), ix = inner.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; add(g, '#e8bf4a'); add(inner, '#b98f2c'); add(new THREE.TorusGeometry(0.119, 0.009, 8, 60).rotateX(Math.PI / 2).translate(0, -0.045, 0), '#f2d16b'); }
    const pos = [], nor = [], col = [];
    for (const [g, c] of parts) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); }
    const out = new THREE.BufferGeometry(); [['position', pos], ['normal', nor], ['color', col]].forEach(([k, a]) => out.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)));
    out.computeBoundingBox(); const c = out.boundingBox.getCenter(V3()); return out.translate(-c.x, -c.y, -c.z);
  }
  const GEAR = { sword: ['Sword', 'hand', { preset: '', metalness: 0.9, roughness: 0.22, clearcoat: 0.4 }], shield: ['Shield', 'left', { preset: '', metalness: 0.6, roughness: 0.3, clearcoat: 0.6 }], cape: ['Cape', 'back', null], crown: ['Crown', 'head', { preset: '', metalness: 1, roughness: 0.18, clearcoat: 0.5 }] };
  function give(kind, to = state.selected) {
    const [name, place, look] = GEAR[kind];
    app.pushUndo();
    if (isPerson(to)) for (const x of world.children.filter((x) => x.userData.socket?.to === to.userData.id && x.userData.socket.at === place)) app.removeObject(x);
    const o = app.addObject(gear(kind), name, { free: true, ...(look ? { pbr: { transmission: 0, emission: 0, wear: 0, wet: 0, ...look } } : {}), ...(kind === 'cape' ? { flow: 1 } : {}) });
    if (isPerson(to)) attach(o, to, place); else { o.position.set(0, app.currentSize(o).y / 2 + 0.02, 0); o.updateMatrixWorld(true); }
    app.revision++;
    return o;
  }

  /* ============================================================ cars */

  async function tune(o, change) {
    const car = { ...o.userData.car, tune: { ...(o.userData.car.tune ?? {}), ...change } };
    const shapeKeys = Object.keys(change).some((k) => !['glow', 'gloss', 'metal'].includes(k));
    app.pushUndo();
    if (shapeKeys) {
      const { buildCar } = await import('./library-expanded.js?v=thumbs3'), model = buildCar(car.id, car.tune), before = new THREE.Box3().setFromObject(model), c = before.getCenter(V3()), size = before.getSize(V3()), g = app.bakeModel(model);
      g.computeBoundingBox(); const k = g.boundingBox.getSize(V3()).x / size.x;
      car.lamps = model.userData.lamps.map((p) => V3(...p).sub(c).multiplyScalar(k).toArray());
      window.TechSparxModels?.project?.(g);
      app.reshape(o, () => { o.userData.car = car; app.replaceGeometry(o, g); });
    } else o.userData.car = car;
    app.revision++; refresh();
  }
  const beams = new Map(), glowMap = dotMat.map;
  function carLights(o) {
    const { lamps, tune: T = {} } = o.userData.car, g = o.visible ? T.glow ?? 0 : 0, paint = o.material.userData.aqPaint;
    if (paint) { paint.uAqMetal.value = T.metal ?? 0.85; paint.uAqRough.value = 0.62 - 0.52 * (T.gloss ?? 0.7); }
    let b = beams.get(o);
    if (!g || !lamps) { if (b) b.forEach((s) => { s.visible = false; }); return; }
    if (!b) { b = [0, 1].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap2(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); s.raycast = () => {}; scene.add(s); app.overlays.push(s); return s; }); beams.set(o, b); }
    b.forEach((s, i) => { s.visible = true; s.position.set(...lamps[i]); s.position.x += 0.07; s.position.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position); s.scale.setScalar(0.25 + 0.45 * g); s.material.color.set(T.glowColor ?? '#fff1cf').multiplyScalar(0.5 + 2 * g); });
  }
  let soft = null;
  function glowMap2() { if (soft) return soft; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 1, 32, 32, 31); g.addColorStop(0, '#fff'); g.addColorStop(0.2, 'rgba(255,255,255,.55)'); g.addColorStop(0.5, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (soft = new THREE.CanvasTexture(c)); }

  /* ====================================================== every frame */

  app.frameHooks.push((dt) => {
    wind.uWind.value += dt;
    const held = app.gestureType() === 'move' ? state.selected : null;
    if (held && holdable(held)) showDots(held); else if (dots[0].visible) dots.forEach((d) => { d.visible = false; });
    for (const o of world.children) {
      if (o.userData.socket && o !== held) follow(o);
      if (o.userData.car) carLights(o);
      if (o.userData.flow || o.material.userData.flow) {
        const u = drape(o); if (!u) continue;
        const b = o.geometry.boundingBox ?? (o.geometry.computeBoundingBox(), o.geometry.boundingBox); u.uTop.value = b.max.y; u.uLong.value = Math.max(0.05, b.max.y - b.min.y);
        // it trails behind when its wearer moves, and swings back
        vA.copy(o.position).sub(u.last).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 6); u.last.copy(o.position); u.pull.lerp(vA.multiplyScalar(-0.17), 1 - Math.exp(-6 * dt)); u.uPull.value.copy(u.pull).applyQuaternion(qB.copy(o.quaternion).invert());
      }
    }
    for (const [o, b] of beams) if (o.parent !== world) { b.forEach((s) => { s.removeFromParent(); s.material.dispose(); app.overlays.splice(app.overlays.indexOf(s), 1); }); beams.delete(o); }
    for (const [o, a] of app.sit.actors) if (o.userData.person?.breeze) { const t = wind.uWind.value + a.phase; a.hairPivot.rotation.x += 0.12 + 0.07 * Math.sin(t * 2.6); a.hairPivot.rotation.z += 0.08 * Math.sin(t * 1.9 + 1); }
  });

  /* =========================================================== recorder */

  const rec = { keys: [], gap: 0.3, speed: 1, preview: null, who: null };
  const plain = (r) => JSON.parse(JSON.stringify(r));
  function addKey() {
    const o = state.selected;
    if (!isPerson(o)) return;
    if (rec.who !== o) { rec.who = o; rec.keys = []; }
    stopPreview();
    rec.keys.push([rec.keys.length ? +(rec.keys.at(-1)[0] + rec.gap).toFixed(3) : 0, plain(rigOf(o.userData.person))]);
    drawKeys();
    app.toast(rec.keys.length === 1 ? 'First pose kept. Drag the joints, then add the next one.' : `Pose ${rec.keys.length} kept`);
  }
  function stopPreview() { if (rec.preview) { const o = rec.preview; rec.preview = null; acts.delete(o); app.sit.drives.delete(o); $('#recPlay').textContent = 'Preview'; } }
  function preview(keys, speed, loop) {
    const o = state.selected;
    if (!isPerson(o)) return;
    if (rec.preview) { stopPreview(); return; }
    if (app.sit.posing(o)) $('#jointsBtn').click();
    rec.preview = o; act(o, keys, { speed, loop }); $('#recPlay').textContent = 'Stop';
  }
  function keepMove() {
    const o = state.selected;
    if (!isPerson(o) || rec.keys.length < 2) { app.toast('Add at least two poses first.'); return; }
    const p = o.userData.person, moves = [...(p.moves ?? []), { name: ($('#recName').value.trim() || `My Move ${(p.moves?.length ?? 0) + 1}`).slice(0, 40), speed: rec.speed, keys: plain(rec.keys) }].slice(-12);
    app.pushUndo(); stopPreview();
    o.userData.person = { ...p, moves }; rec.keys = []; $('#recName').value = ''; app.revision++; refresh();
    app.toast(`Saved. Put it on an attack below, or export it with the character.`);
  }

  /* ============================================================= panels */

  const range = (id, label, value = 0.5, min = 0, max = 1, step = 0.01) => `<label class="lab-slider"><span>${label}</span><input type="range" data-lab="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const options = (list) => Object.entries(list).map(([k, l]) => `<option value="${k}">${l.name ?? l}</option>`).join('');
  const lab = el(`<div id="heroLab">
    <h3>Hero Lab</h3>
    <div class="lab-chips" id="archetypes">${Object.entries(ARCHETYPES).map(([k, a]) => `<button type="button" class="chip" data-arch="${k}">${a.name}</button>`).join('')}</div>
    <details><summary>Face</summary>${FACE.map(([i, l]) => range(`face${i}`, l)).join('')}</details>
    <details><summary>Body and skin</summary>${range('muscle', 'Muscle Build')}<div class="lab-row">Smoothness <button type="button" class="chip" data-detail="0">Normal</button><button type="button" class="chip" data-detail="1">Subdivide 1x</button><button type="button" class="chip" data-detail="2">Subdivide 2x</button></div><p class="note" id="labTris"></p><div class="lab-row lab-tones" id="labTones">${TONES.map((t) => `<button type="button" class="tone" data-tone="${t}" style="background:${t}" aria-label="Skin tone ${t}"></button>`).join('')}</div></details>
    <details><summary>Things to hold and wear</summary><div class="lab-chips">${Object.entries(GEAR).map(([k, g]) => `<button type="button" class="chip" data-gear="${k}">+ ${g[0]}</button>`).join('')}</div><p class="note">Or drag anything small near them and let go on a green dot.</p><button type="button" class="btn wide" data-flow><span>Flowing Hair</span></button></details>
    <details id="labMoves"><summary>Moves and Joint Recorder</summary><div class="lab-chips">${Object.entries(MOVES).map(([k, m]) => `<button type="button" class="chip" data-move="${k}">${m.name}</button>`).join('')}</div>
      <p class="note">Record your own: show the joints, drag them, press + Keyframe, repeat.</p>
      <div class="lab-row"><button type="button" class="btn" id="recJoints"><span>Show Joints</span></button><button type="button" class="btn primary" id="recAdd"><span>+ Keyframe</span></button></div>
      <div id="recKeys"></div>${range('gap', 'Time between poses', 0.3, 0.05, 1.5, 0.05)}
      <div class="lab-row">${[0.5, 1, 1.5, 2].map((s) => `<button type="button" class="chip" data-speed="${s}">${s}x</button>`).join('')}<button type="button" class="btn" id="recPlay">Preview</button></div>
      <div class="lab-row"><input type="text" id="recName" maxlength="40" placeholder="Name this move"><button type="button" class="btn" id="recSave"><span>Save Move</span></button></div><div class="lab-chips" id="ownMoves"></div></details>
    <details id="labFx"><summary>VFX and Attacks</summary><div class="lab-row" id="fxSlots">${[1, 2, 3].map((n) => `<button type="button" class="chip" data-slot="${n}">Attack ${n}</button>`).join('')}<button type="button" class="btn primary" id="fxTry"><span>Try It</span></button></div>
      <div class="lab-chips">${Object.entries(EFFECTS).map(([k, e]) => `<button type="button" class="chip" data-effect="${k}">${e.name}</button>`).join('')}</div>
      <label class="picker">Move <select id="fxMove"></select></label><div id="fxLayers"></div><button type="button" class="btn wide" id="fxAdd"><span>+ Add Layer</span></button><p class="note">While playing (P): keys 1, 2, 3, or click for Attack 1.</p></details></div>`);
  $('#personBox').append(lab);
  const carBox = el(`<div id="carLab" hidden><h3>Panel Workshop</h3>${Object.entries({ bumper: 'Front Bumper', hood: 'Hood', roof: 'Roof', spoiler: 'Spoiler', rims: 'Rims' }).map(([k, l]) => `<label class="picker">${l} <select data-part="${k}">${options(CAR_PARTS[k])}</select></label>`).join('')}
    ${range('ride', 'Ride Height', 0, -9, 16, 1)}${range('camber', 'Wheel Camber', 0, 0, 12, 0.5)}${range('glow', 'Headlight Glow', 0)}${range('gloss', 'Clearcoat Shine', 0.7)}${range('metal', 'Metallic Flake', 0.85)}
    <label class="check">Paint <input type="color" id="carPaint"></label></div>`);
  $('#personBox').after(carBox);
  const flowBtn = el('<button type="button" class="btn wide" id="flowBtn" data-tip="Makes it wave like cloth in the wind, hanging from its top edge."><span>Flowing Cloth</span></button>');
  carBox.after(flowBtn); flowBtn.addEventListener('click', () => { if (state.selected) flow(state.selected); });

  // people: sliders change the live figure while you drag; one Undo step per drag
  let sliding = false;
  const begin = () => { if (!sliding) { sliding = true; app.pushUndo(); } };
  const patch = (o, more) => { o.userData.person = { ...o.userData.person, ...more }; };
  let queued = null;
  lab.addEventListener('input', (e) => {
    const id = e.target.dataset?.lab, o = state.selected, v = +e.target.value;
    if (!id || !isPerson(o)) return;
    if (id === 'gap') { rec.gap = v; return; }
    begin(); cancelAnimationFrame(queued);
    queued = requestAnimationFrame(() => { if (id === 'muscle') patch(o, { muscle: v }); else { const me = personaOf(o), face = fullFace(me.face); face[+id.slice(4)] = v; patch(o, { persona: { ...me, face } }); } });
  });
  lab.addEventListener('change', (e) => { if (e.target.dataset?.lab) { sliding = false; app.revision++; e.target.blur(); } });
  let slot = 1;
  const saveAttack = (o, next) => { patch(o, { attacks: { ...(o.userData.person.attacks ?? {}), [slot]: next } }); app.revision++; };
  function become(o, id) {
    const a = ARCHETYPES[id], { rig: _, paint: __, ...was } = o.userData.person, me = personaOf(o);
    app.pushUndo();
    app.sit.rebuild(o, { ...was, pose: was.seat ? was.pose : 'stand', ...a.person, detail: Math.max(1, was.detail ?? 0), persona: { ...me, up: a.up, face: [...a.face] }, attacks: Object.fromEntries(a.attacks.map((k, i) => [i + 1, structuredClone(EFFECTS[k])])) });
    app.refreshInspector(); app.toast(`${me.name} is now: ${a.name}`);
  }
  lab.addEventListener('click', (e) => {
    const b = e.target.closest('button'), o = state.selected, d = b?.dataset;
    if (!b || !isPerson(o) || !free()) return;
    if (d.arch) become(o, d.arch);
    else if (d.detail) { app.pushUndo(); patch(o, { detail: +d.detail }); app.revision++; setTimeout(refresh, 120); refresh(); }
    else if (d.tone) { app.pushUndo(); const { paint: _, ...p } = o.userData.person; app.sit.rebuild(o, { ...p, skin: d.tone }); app.refreshInspector(); }
    else if (d.gear) give(d.gear, o);
    else if ('flow' in d) flow(o);
    else if (d.move) { stopPreview(); act(o, moveOf(o, d.move), { speed: rec.speed }); }
    else if (d.speed) { rec.speed = +d.speed; if (rec.preview) acts.get(rec.preview) && (acts.get(rec.preview).speed = rec.speed); refresh(); }
    else if (b.id === 'recJoints') $('#jointsBtn').click();
    else if (b.id === 'recAdd') addKey();
    else if (b.id === 'recPlay') { if (rec.preview) stopPreview(); else if (rec.keys.length > 1) preview(rec.keys, rec.speed, true); else app.toast('Add at least two poses first.'); }
    else if (b.id === 'recSave') keepMove();
    else if (d.dropkey) { rec.keys.splice(+d.dropkey, 1); const g = rec.gap; rec.keys.forEach((k, i) => { k[0] = +(i * g).toFixed(3); }); drawKeys(); }
    else if (d.own) { const m = o.userData.person.moves[+d.own]; stopPreview(); act(o, m.keys, { speed: m.speed ?? 1 }); }
    else if (d.dropown) { app.pushUndo(); patch(o, { moves: o.userData.person.moves.filter((_, i) => i !== +d.dropown) }); app.revision++; refresh(); }
    else if (d.slot) { slot = +d.slot; refresh(); }
    else if (d.effect) { app.pushUndo(); saveAttack(o, structuredClone(EFFECTS[d.effect])); refresh(); attack(o, slot); }
    else if (b.id === 'fxTry') attack(o, slot);
    else if (b.id === 'fxAdd') { const A = structuredClone(attacksOf(o)[slot]); if (A.layers.length >= 5) { app.toast('Five layers is the most one attack can have.'); return; } app.pushUndo(); A.layers.push(layer('ring', 'expand', '#ffffff', '#40e0ff')); saveAttack(o, A); refresh(); }
    else if (d.droplayer) { const A = structuredClone(attacksOf(o)[slot]); if (A.layers.length < 2) return; app.pushUndo(); A.layers.splice(+d.droplayer, 1); saveAttack(o, A); refresh(); }
  });
  lab.addEventListener('change', (e) => {
    const o = state.selected, f = e.target.dataset?.fx;
    if (!isPerson(o) || (!f && e.target.id !== 'fxMove')) return;
    const A = structuredClone(attacksOf(o)[slot]);
    if (f) { const [i, k] = f.split('.'); A.layers[+i][k] = ['speed', 'noise', 'glow'].includes(k) ? +e.target.value : e.target.value; } else A.move = e.target.value;
    app.pushUndo(); saveAttack(o, A); attack(o, slot);
  });
  lab.addEventListener('keydown', (e) => e.stopPropagation());
  carBox.addEventListener('change', (e) => {
    const o = state.selected, k = e.target.dataset?.part ?? e.target.dataset?.lab ?? (e.target.id === 'carPaint' ? 'paint' : null);
    if (!k || !o?.userData.car || !free()) return;
    tune(o, { [k]: e.target.type === 'range' ? +e.target.value : e.target.value }); e.target.blur();
  });

  function drawKeys() {
    $('#recKeys').innerHTML = rec.who === state.selected && rec.keys.length ? rec.keys.map(([t], i) => `<button type="button" class="chip" data-dropkey="${i}" title="Remove this pose">${i + 1} <small>${t.toFixed(2)}s ×</small></button>`).join('') : '';
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function refresh() {
    const o = state.selected, person = isPerson(o);
    carBox.hidden = !o?.userData.car;
    flowBtn.hidden = !o || person || !!o.userData.car || !!o.userData.living || !!o.userData.ground || !!o.userData.play;
    flowBtn.firstElementChild.textContent = o?.userData.flow ? 'Stop Flowing' : 'Flowing Cloth';
    if (o?.userData.car) { const T = o.userData.car.tune ?? {}; carBox.querySelectorAll('[data-part]').forEach((s) => { s.value = T[s.dataset.part] ?? 'stock'; }); for (const [k, d] of [['ride', 0], ['camber', 0], ['glow', 0], ['gloss', 0.7], ['metal', 0.85]]) carBox.querySelector(`[data-lab="${k}"]`).value = T[k] ?? d; $('#carPaint').value = T.paint ?? `#${CARS[o.userData.car.id].hex.toString(16).padStart(6, '0')}`; }
    if (!person) return;
    const p = o.userData.person, face = fullFace(personaOf(o).face);
    for (const [i] of FACE) lab.querySelector(`[data-lab="face${i}"]`).value = face[i];
    lab.querySelector('[data-lab="muscle"]').value = p.muscle ?? 0.5;
    lab.querySelectorAll('[data-detail]').forEach((b) => b.classList.toggle('active', +b.dataset.detail === (p.detail ?? 0)));
    lab.querySelectorAll('[data-tone]').forEach((b) => b.classList.toggle('active', b.dataset.tone === p.skin));
    lab.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('active', +b.dataset.speed === rec.speed));
    lab.querySelectorAll('[data-slot]').forEach((b) => b.classList.toggle('active', +b.dataset.slot === slot));
    lab.querySelector('[data-flow] span').textContent = p.breeze ? 'Stop Flowing Hair' : 'Flowing Hair';
    const tris = app.livingBody.bones(o)?.triangles; $('#labTris').textContent = tris ? `${Math.round(tris).toLocaleString()} triangles` : '';
    $('#ownMoves').innerHTML = (p.moves ?? []).map((m, i) => `<span class="pair"><button type="button" class="chip" data-own="${i}">${esc(m.name)}</button><button type="button" class="chip" data-dropown="${i}" aria-label="Delete ${esc(m.name)}">×</button></span>`).join('');
    drawKeys();
    const A = attacksOf(o)[slot];
    $('#fxMove').innerHTML = options(MOVES) + (p.moves ?? []).map((m, i) => `<option value="own:${i}">${esc(m.name)}</option>`).join(''); $('#fxMove').value = A.move;
    $('#fxLayers').innerHTML = A.layers.map((L, i) => `<div class="fx-layer"><b>Layer ${i + 1}</b><button type="button" class="chip" data-droplayer="${i}" aria-label="Remove layer ${i + 1}">×</button>
      <select data-fx="${i}.shape" aria-label="Layer shape">${options(SHAPES)}</select><select data-fx="${i}.motion" aria-label="Motion">${options(MOTIONS)}</select>
      <label class="lab-slider"><span>Speed</span><input type="range" data-fx="${i}.speed" min="0.5" max="2" step="0.05" value="${+L.speed}"></label><label class="lab-slider"><span>Turbulence</span><input type="range" data-fx="${i}.noise" min="0" max="1" step="0.05" value="${+L.noise}"></label><label class="lab-slider"><span>Bloom</span><input type="range" data-fx="${i}.glow" min="0" max="4" step="0.1" value="${+L.glow}"></label>
      <label class="check">Core <input type="color" data-fx="${i}.core" value="${esc(L.core)}"></label><label class="check">Edge <input type="color" data-fx="${i}.edge" value="${esc(L.edge)}"></label></div>`).join('');
    A.layers.forEach((L, i) => { lab.querySelector(`[data-fx="${i}.shape"]`).value = L.shape; lab.querySelector(`[data-fx="${i}.motion"]`).value = L.motion; });
  }
  app.refreshHooks.push(refresh);
  app.lab = { become, give, tune, attack, cast, act, addKey, keepMove, rec, attacksOf, moveOf, ARCHETYPES, refresh };
  initGamePack(app);
  app.commands?.push(...Object.keys(GEAR).map((k) => ({ name: `Add a ${GEAR[k][0].toLowerCase()}`, run: () => give(k) })), ...Object.entries(ARCHETYPES).map(([k, a]) => ({ name: `Hero Lab: ${a.name}`, run: () => { if (isPerson(state.selected)) become(state.selected, k); else app.toast('Pick a person first.'); } })));
}
