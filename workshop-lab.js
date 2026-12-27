// What characters can do and hold, and cars. The Workshop screen itself is in workshop-studio.js.
//
//   Archetypes     whole characters the Workshop's prompt builds on: body, face, clothes, attacks.
//   Snap dots      drag a sword, shield, hat or cape near someone and green dots light up. Let go on one and it stays there.
//   Moves          ready-made combat moves. Moves recorded in older projects still play and export.
//   Attacks        up to five effect layers each, on the keys 1, 2, 3 and the mouse button while you play (P).
//   Cars           swap bumper, hood, roof, spoiler and rims; ride height, camber, headlight glow and paint.
//
// Everything is kept inside the shape's own saved data, so Undo, saving and sharing work without extra code.

import * as THREE from 'three';
import { CARS, CAR_PARTS } from './car-forge.js';
import { initGamePack } from './game-pack.js';
import { initWorkshopStudio } from './workshop-studio.js';
import { SOCKETS, newRig, plainClip, clipOf, comboOf } from './fight-clips.js';
import { initJuice } from './fight-juice.js';
import { initFightStudio } from './fight-studio.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = V3(0, 1, 0);

/* ================================================================ moves */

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
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), vA = V3();
// Standing, walking and running, worked out so exported characters have them as well.
const limb = (a, bend, x = 0.04) => [[x, -Math.cos(a), Math.sin(a)], [x * 0.5, -Math.cos(a - bend), Math.sin(a - bend)]];
const cycle = (seconds, stride, knee, arm, elbow, lean, bounce) => Array.from({ length: 13 }, (_, i) => { const p = (i / 12) * Math.PI * 2, s = Math.sin(p), leg = (q) => limb(Math.cos(q) * stride + 0.05, 0.12 + knee * Math.max(0, Math.sin(q + Math.PI)) ** 1.5); return [(i / 12) * seconds, { armR: [[0.13, -Math.cos(arm * Math.cos(p)), -Math.sin(arm * Math.cos(p))], [0.03, -Math.cos(elbow - arm * Math.cos(p)), Math.sin(elbow - arm * Math.cos(p))]], armL: [[0.13, -Math.cos(arm * Math.cos(p)), Math.sin(arm * Math.cos(p))], [0.03, -Math.cos(elbow + arm * Math.cos(p)), Math.sin(elbow + arm * Math.cos(p))]], legR: leg(p), legL: leg(p + Math.PI), spine: [lean, 0.1 * Math.cos(p), 0.02 * s], head: [-lean * 0.6, -0.06 * Math.cos(p)], hop: -bounce * Math.cos(p) ** 2 }]; });
export const LOOPS = {
  Idle: [[0, IDLE], [1.4, { ...IDLE, spine: [0.025, 0.02, 0.01], head: [-0.02, 0.08], armR: [[0.18, -1, 0.07], [0.08, -1, 0.16]] }], [2.8, IDLE]],
  Walk: cycle(1.05, 0.46, 0.95, 0.4, 0.28, 0.05, 0.035), Run: cycle(0.66, 0.78, 1.65, 0.75, 1.45, 0.2, 0.05),
};

/* ============================================================== attacks */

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
const TONES = ['#2f1a13', '#3b2219', '#5f3424', '#7a4a2e', '#8a5533', '#a8743f', '#b98a5a', '#cf9f74', '#e0b28a', '#f0c8aa', '#f6d8c2'];

export function initWorkshopLab(app) {
  const { $, state, world, scene, camera, renderer } = app;
  const isPerson = (o) => !!o?.userData.person && o.parent === world, el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const personaOf = (o) => app.livingHumans.personaOf(o);
  const free = () => { if (state.busy || app.isBusy()) return false; return true; };

  /* ============================================================= acting */

  // person -> the move they are doing. Each has its own rig, written over every frame, so playing makes nothing new.
  const acts = new Map();
  function act(o, what, { speed = 1, loop = false, from = 0, paused = false, onHit = null } = {}) {
    const rig = newRig(), a = { clip: what.sample ? what : plainClip(what), speed, loop, t: from, hitI: 0, paused, rig, drive: { rig, key: 'act', full: true, upper: false, hop: 0 }, onHit };
    seek(a, from); a.clip.sample(from, rig); a.drive.hop = rig.hop; acts.set(o, a);
    return a;
  }
  const seek = (a, t) => { a.t = t; a.hitI = 0; while (a.hitI < a.clip.hitOut.length && a.clip.hitOut[a.hitI] < t - 1e-4) a.hitI++; };
  const steer = (a, moving) => { const d = a.drive; d.full = !moving; d.upper = moving; d.hop = a.rig.hop; if (!app.livingBody) d.key = `act${a.t.toFixed(3)}`; return d; };
  app.actions = {
    act, seek, busy: (o) => acts.has(o), of: (o) => acts.get(o) ?? null, stop: (o) => { acts.delete(o); app.sit.drives.delete(o); }, each: (fn) => { eachFn = fn; acts.forEach(eachOne); },
    drive(o, moving) { const a = acts.get(o); return a ? steer(a, moving) : null; },
  };
  let eachFn = null, beat = 0;
  const eachOne = (a, o) => eachFn(o, a);
  function advance(a, o) {
    if (o.parent !== world) { acts.delete(o); return; }
    if (!a.paused) {
      const end = a.clip.duration, hits = a.clip.hitOut;
      a.t += beat * a.speed;
      while (a.hitI < hits.length && a.t >= hits[a.hitI]) { app.juice.impact(o); a.onHit?.(o, a.hitI); a.hitI++; }
      if (a.t > end) { if (a.loop) { a.t %= Math.max(end, 0.05); a.hitI = 0; } else { acts.delete(o); if (o !== app.possessed) app.sit.drives.delete(o); return; } }
    }
    a.clip.sample(a.t, a.rig);
    if (o !== app.possessed) app.sit.drives.set(o, steer(a, false));
  }
  app.frameHooks.unshift((dt) => { beat = Math.min(dt, 0.05); acts.forEach(advance); });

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
  function burst(o, A, yaw, hurt) {
    const tall = app.currentSize(o).y, low = app.worldBox(o).min.y, now = o === app.possessed ? app.livingHumans.playing.yaw + Math.PI : yaw ?? new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y;
    cast(V3(o.position.x, low + tall * 0.66, o.position.z), now, A.layers, { hurt, size: tall / 1.8 });
  }
  // The effect leaves when the move lands, wherever its wind-up and hits have been put. Gives back the seconds until it is over with.
  function attack(o, n, { yaw = null, hurt = false } = {}) {
    const A = attacksOf(o)[n], clip = clipOf(o.userData.person, A.move) ?? clipOf(o.userData.person, 'jab'), pace = A.pace ?? 1, last = clip.hitOut.at(-1);
    act(o, clip, { speed: pace, onHit: (who, i) => { if (i === clip.hitOut.length - 1) burst(who, A, yaw, hurt); } });
    if (last == null) burst(o, A, yaw, hurt);                                          // nothing in it hits, so the effect comes at once
    return ((last ?? 0) + clip.stop) / pace;
  }
  // Their own combo from the Animate screen, with the effects of keys 1, 2 and 3 in turn, one for each hit.
  function combo(o, { yaw = null, hurt = false } = {}) {
    const clip = comboOf(o.userData.person); if (!clip) return 0;
    const all = attacksOf(o); act(o, clip, { onHit: (who, i) => burst(who, all[(i % 3) + 1], yaw, hurt) });
    return clip.hitOut.at(-1) ?? 0;
  }
  const strikeNow = (n) => {
    const now = performance.now(), o = app.possessed; if (!o || now < ready) return;
    if (n === 4 && !o.userData.person.anim?.combo?.length) { app.toast('No combo yet. Stop playing, then make one in Animate.'); return; }
    ready = now + Math.max(380, (n === 4 ? combo(o, { hurt: true }) : attack(o, n, { hurt: true })) * 1000 + 40);
  };
  app.playHooks.key.push((key) => { if (!['1', '2', '3', '4'].includes(key)) return false; strikeNow(+key); return true; });
  app.playHooks.press.push(() => strikeNow(1));
  app.playHooks.leave.push((you) => acts.delete(you.obj));

  /* ========================================================= snap dots */

  const DOTS = { ...Object.fromEntries(Object.entries(SOCKETS).map(([k, s]) => [k, s.name])), roof: 'Car Roof' }, ON_BODY = Object.keys(SOCKETS);
  const dotMaterial = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#5dff9b'); g.addColorStop(0.6, 'rgba(40,255,130,.35)'); g.addColorStop(1, 'rgba(40,255,130,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }); };
  const dotMat = dotMaterial(), dots = Array.from({ length: 18 }, () => { const s = new THREE.Sprite(dotMat); s.visible = false; s.renderOrder = 40; s.raycast = () => {}; scene.add(s); app.overlays.push(s); app.hiddenInPictures.push(() => [s]); return s; });
  const isCar = (o) => !!o.userData.car || (/car\b|coupe|supercar|suv|hatchback|sedan|pickup|van\b|taxi|truck/i.test(o.userData.name ?? '') && !o.userData.living && !o.userData.person);
  // Where a place on someone is right now, as position and turn (the same on every body size).
  const sP = V3(), sQ = new THREE.Quaternion(), sS = V3(), sOff = V3(), STILL = { hand: [-0.26, 0.82, 0.06], left: [0.26, 0.82, 0.06], back: [0, 1.2, -0.17], head: [0, 1.68, 0], hipR: [-0.17, 0.87, 0], hipL: [0.17, 0.87, 0] };
  // Writes the place into sP and the turn into sQ, and gives back the size. Used every frame, so it makes nothing.
  function findSocket(o, place) {
    if (place === 'roof') { const b = app.worldBox(o); sP.set((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2); sQ.copy(o.quaternion); return 1; }
    const live = app.livingBody?.parts(o), actor = app.sit.actors.get(o), at = SOCKETS[place];
    if (!live) { const k = app.currentSize(o).y / 1.8; sP.fromArray(STILL[place]).multiplyScalar(k).applyQuaternion(o.quaternion); sP.x += o.position.x; sP.y += app.worldBox(o).min.y; sP.z += o.position.z; sQ.copy(o.quaternion); return k; }
    actor.root.updateMatrixWorld(true);
    (at.bone === 14 ? actor.head : live.bones[at.bone]).matrixWorld.decompose(sP, sQ, sS);
    sP.add(sOff.copy(at.off).multiply(sS).applyQuaternion(sQ));
    const grip = app.sit.drives.get(o)?.rig?.grip?.[place]; if (grip) sQ.multiply(grip);      // a weapon turned in the hand (Animate)
    return sS.y;
  }
  const socketAt = (o, place) => { const k = findSocket(o, place); return { p: sP.clone(), q: sQ.clone(), k }; };
  function placesNear(o) {
    const out = [];
    for (const x of world.children) {
      if (x === o || !x.visible || x.userData.hole || x.position.distanceTo(camera.position) > 25) continue;
      if (isPerson(x)) for (const p of ON_BODY) out.push([x, p, socketAt(x, p).p]);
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
    if (/\borb\b/i.test(o.userData.name ?? '')) {                 // orbs float: before the palm, behind the back, beside the hip, over the head
      const off = { hand: [0, -s.y / 2 - 0.07, 0.03], left: [0, -s.y / 2 - 0.07, 0.03], back: [0, 0.08, -s.z / 2 - 0.08], hipR: [-s.x / 2 - 0.05, 0, 0.02], hipL: [s.x / 2 + 0.05, 0, 0.02], head: [0, s.y / 2 + 0.07, 0], roof: [0, s.y / 2 + 0.07, 0] }[place];
      return { p: p.add(V3(...off)), q: new THREE.Quaternion() };
    }    if (place === 'head' || place === 'roof') return { p: p.add(V3(0, s.y / 2 - (place === 'head' ? Math.min(0.06, s.y * 0.6) : 0), 0)), q: new THREE.Quaternion() };
    if (place === 'hand' || place === 'left') {
      if (shield) { q.setFromEuler(new THREE.Euler(0, place === 'left' ? Math.PI / 2 : -Math.PI / 2, 0)); p.applyQuaternion(q).add(V3(place === 'left' ? 0.1 : -0.1, 0.06, 0)); return { p, q }; }
      const stand = new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), 1.75); p.applyQuaternion(q).add(V3(0, long > 0.35 ? long * 0.38 : 0, 0)).applyQuaternion(stand); return { p, q: stand.multiply(q) };
    }
    if (place === 'back') {
      if (cloth) { p.applyQuaternion(q).add(V3(0, -s.y / 2 + 0.13, -s.z / 2 + 0.005)); return { p, q }; }
      const lean = new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), shield ? 0 : 0.6); p.applyQuaternion(q).applyQuaternion(lean).add(V3(0, -0.05, -Math.min(s.x, s.y, s.z) / 2 - 0.02)); return { p, q: lean.multiply(q) };
    }
    if (place === 'hipR' || place === 'hipL') {
      const out = place === 'hipL' ? 1 : -1, side = new THREE.Quaternion().setFromAxisAngle(Y, out * Math.PI / 2);
      if (shield || cloth || long < 0.35) { p.applyQuaternion(q).applyQuaternion(side).add(V3(out * (Math.min(s.x, s.z) / 2 + 0.02), 0, 0)); return { p, q: side.multiply(q) }; }
      const hang = new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), -2.42).multiply(side);      // handle up and forward, blade down and back
      p.applyQuaternion(q).add(V3(0, long * 0.36, 0)).applyQuaternion(hang).add(V3(out * 0.03, 0, 0.02)); return { p, q: hang.multiply(q) };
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
    findSocket(to, s.at);
    o.quaternion.copy(sQ).multiply(qA.fromArray(s.q)); o.position.fromArray(s.p).applyQuaternion(sQ).add(sP);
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

  const ORBS = { flame: ['#ff7a2a', '#ffd27a'], tide: ['#2f9dff', '#bdf4ff'], storm: ['#a06bff', '#e9dcff'], frost: ['#8fe6ff', '#ffffff'], shadow: ['#7a2bff', '#ff8af0'] };
  function gear(kind) {
    const parts = [], add = (g, color) => parts.push([g.index ? g.toNonIndexed() : g, new THREE.Color(color)]);
    if (kind === 'sword') { const s = new THREE.Shape(); s.moveTo(-0.032, 0); s.lineTo(-0.026, 0.74); s.lineTo(0, 0.86); s.lineTo(0.026, 0.74); s.lineTo(0.032, 0); add(new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2 }).translate(0, 0.2, -0.003), '#dfe5ec'); add(new THREE.CapsuleGeometry(0.016, 0.24, 6, 14).rotateZ(Math.PI / 2).translate(0, 0.19, 0), '#caa14a'); add(new THREE.CylinderGeometry(0.017, 0.02, 0.18, 18, 10).translate(0, 0.09, 0), '#3a2418'); add(new THREE.SphereGeometry(0.028, 18, 14).translate(0, -0.005, 0), '#caa14a'); }
    if (kind === 'shield') { const g = new THREE.SphereGeometry(0.62, 48, 20, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2).translate(0, 0, -0.5); add(g, '#39507a'); add(new THREE.TorusGeometry(0.36, 0.018, 10, 60), '#caa14a'); add(new THREE.SphereGeometry(0.075, 24, 14).scale(1, 1, 0.55).translate(0, 0, 0.115), '#caa14a'); }
    if (kind === 'cape') { const g = new THREE.BoxGeometry(0.62, 1.05, 0.014, 30, 44, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = 0.5 - y / 1.05; p.setX(i, p.getX(i) * (0.62 + 0.5 * t)); p.setZ(i, p.getZ(i) + Math.sin(p.getX(i) * 26) * 0.022 * (0.25 + t) + Math.abs(p.getX(i)) * 0.12 * (1 - t)); } g.computeVertexNormals(); add(g, '#8e1f2e'); }
    if (kind === 'crown') { const n = 96, g = new THREE.CylinderGeometry(0.128, 0.118, 0.09, n, 1, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, 0.03 + 0.05 * Math.abs(Math.sin((i % (n + 1)) / n * Math.PI * 7))); g.computeVertexNormals(); const inner = g.clone().scale(0.95, 1, 0.95), ix = inner.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; add(g, '#e8bf4a'); add(inner, '#b98f2c'); add(new THREE.TorusGeometry(0.119, 0.009, 8, 60).rotateX(Math.PI / 2).translate(0, -0.045, 0), '#f2d16b'); }
    if (ORBS[kind]) { const [core, ring] = ORBS[kind], g = new THREE.SphereGeometry(0.075, 40, 28); add(g, core); add(new THREE.TorusGeometry(0.112, 0.006, 10, 72).rotateX(1.15), ring); add(new THREE.TorusGeometry(0.126, 0.004, 8, 72).rotateX(1.9).rotateZ(0.5), ring); }
    const pos = [], nor = [], col = [];
    for (const [g, c] of parts) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); }
    const out = new THREE.BufferGeometry(); [['position', pos], ['normal', nor], ['color', col]].forEach(([k, a]) => out.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)));
    out.computeBoundingBox(); const c = out.boundingBox.getCenter(V3()); return out.translate(-c.x, -c.y, -c.z);
  }
  const GEAR = { sword: ['Sword', 'hand', { preset: '', metalness: 0.9, roughness: 0.22, clearcoat: 0.4 }], shield: ['Shield', 'left', { preset: '', metalness: 0.6, roughness: 0.3, clearcoat: 0.6 }], cape: ['Cape', 'back', null], crown: ['Crown', 'head', { preset: '', metalness: 1, roughness: 0.18, clearcoat: 0.5 }],
    ...Object.fromEntries(Object.keys(ORBS).map((k) => [k, [`${k[0].toUpperCase()}${k.slice(1)} Orb`, 'left', { preset: '', metalness: 0, roughness: 0.35, clearcoat: 0.4, emission: 3 }]])) };
  function give(kind, to = state.selected, quiet = false, where = null) {
    const [name, usual, look] = GEAR[kind], place = where ?? usual;
    if (!quiet) app.pushUndo();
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

  /* ============================================================= panels */

  const range = (id, label, value = 0.5, min = 0, max = 1, step = 0.01) => `<label class="lab-slider"><span>${label}</span><input type="range" data-lab="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const options = (list) => Object.entries(list).map(([k, l]) => `<option value="${k}">${l.name ?? l}</option>`).join('');
  const carBox = el(`<div id="carLab" hidden><h3>Panel Workshop</h3>${Object.entries({ bumper: 'Front Bumper', hood: 'Hood', roof: 'Roof', spoiler: 'Spoiler', rims: 'Rims' }).map(([k, l]) => `<label class="picker">${l} <select data-part="${k}">${options(CAR_PARTS[k])}</select></label>`).join('')}
    ${range('ride', 'Ride Height', 0, -9, 16, 1)}${range('camber', 'Wheel Camber', 0, 0, 12, 0.5)}${range('glow', 'Headlight Glow', 0)}${range('gloss', 'Clearcoat Shine', 0.7)}${range('metal', 'Metallic Flake', 0.85)}
    <label class="check">Paint <input type="color" id="carPaint"></label></div>`);
  $('#personBox').after(carBox);
  const flowBtn = el('<button type="button" class="btn wide" id="flowBtn" data-tip="Makes it wave like cloth in the wind, hanging from its top edge."><span>Flowing Cloth</span></button>');
  carBox.after(flowBtn); flowBtn.addEventListener('click', () => { if (state.selected) flow(state.selected); });

  function become(o, id) {
    const a = ARCHETYPES[id], { rig: _, paint: __, ...was } = o.userData.person, me = personaOf(o);
    app.pushUndo();
    app.sit.rebuild(o, { ...was, pose: was.seat ? was.pose : 'stand', ...a.person, detail: Math.max(1, was.detail ?? 0), persona: { ...me, up: a.up, face: [...a.face] }, attacks: Object.fromEntries(a.attacks.map((k, i) => [i + 1, structuredClone(EFFECTS[k])])) });
    app.refreshInspector(); app.toast(`${me.name} is now: ${a.name}`);
  }
  carBox.addEventListener('change', (e) => {
    const o = state.selected, k = e.target.dataset?.part ?? e.target.dataset?.lab ?? (e.target.id === 'carPaint' ? 'paint' : null);
    if (!k || !o?.userData.car || !free()) return;
    tune(o, { [k]: e.target.type === 'range' ? +e.target.value : e.target.value }); e.target.blur();
  });

  function refresh() {
    const o = state.selected, person = isPerson(o);
    carBox.hidden = !o?.userData.car;
    flowBtn.hidden = !o || person || !!o.userData.car || !!o.userData.living || !!o.userData.ground || !!o.userData.play;
    flowBtn.firstElementChild.textContent = o?.userData.flow ? 'Stop Flowing' : 'Flowing Cloth';
    if (o?.userData.car) { const T = o.userData.car.tune ?? {}; carBox.querySelectorAll('[data-part]').forEach((s) => { s.value = T[s.dataset.part] ?? 'stock'; }); for (const [k, d] of [['ride', 0], ['camber', 0], ['glow', 0], ['gloss', 0.7], ['metal', 0.85]]) carBox.querySelector(`[data-lab="${k}"]`).value = T[k] ?? d; $('#carPaint').value = T.paint ?? `#${CARS[o.userData.car.id].hex.toString(16).padStart(6, '0')}`; }
  }
  app.refreshHooks.push(refresh);
  app.lab = { become, give, tune, attack, combo, cast, act, attacksOf, ARCHETYPES, refresh };
  initJuice(app);                 // after the hook that moves held things, so the trails follow where they are now
  initGamePack(app);
  initWorkshopStudio(app, { act, idle: LOOPS.Idle, victory: MOVES.victory.keys, give, ARCHETYPES, EFFECTS, TONES });
  initFightStudio(app, { act, give, GEAR, attacksOf });
  app.commands?.push(...Object.keys(GEAR).map((k) => ({ name: `Add a ${GEAR[k][0].toLowerCase()}`, run: () => give(k) })), ...Object.entries(ARCHETYPES).map(([k, a]) => ({ name: `Character: ${a.name}`, run: () => { if (isPerson(state.selected)) become(state.selected, k); else app.toast('Pick a person first.'); } })));
}
