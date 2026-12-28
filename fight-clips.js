// The maths behind the Animate screen (fight-studio.js), the fights in Play and the exported files (game-pack.js).
//
//   Clip    one move: its own keys, never changed, with a layer of your poses added on top and its timing bent:
//           a hold at the wind-up, a freeze at each hit, and drawing "on twos" or "on threes" like hand-drawn anime.
//   Combo   several clips run together, with a cut or a blend between them.
//
// Both answer sample(t, rig) by writing into a rig made once by newRig(). Nothing in here is made while something plays.
// What is on screen and what is exported are the same samples.
//
// Saved with each person as person.anim:
//   { clips: { [move]: { name, base, len, on, weight, layer: { [part]: [[seconds, numbers]] }, feel: { snap, hold, stop, speed, hit, wind } } },
//     combo: [{ id, speed, blend, cancel }], juice: { trail, shake, color } }

import * as THREE from 'three';
import { BODY } from './people.js';
import { MOVES, LOOPS } from './workshop-lab.js';      // only used inside functions: the two files load each other

export const FPS = 24;
export const LIMBS = ['armR', 'armL', 'legR', 'legL'];
// The rig counts its first side on +x, which is a person's own left.
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// Places to fix things: the bone (as in game-pack.js; 14 is the head) and how far from it.
export const SOCKETS = {
  hand: { name: 'Right Hand', bone: 7, off: V3(0, -0.075, 0.012), node: 'RightHand' }, left: { name: 'Left Hand', bone: 4, off: V3(0, -0.075, 0.012), node: 'LeftHand' },
  back: { name: 'Back', bone: 1, off: V3(0, 0.38, -0.16), node: 'Back' }, hipR: { name: 'Right Hip', bone: 0, off: V3(-0.17, 0.03, 0), node: 'RightHip' }, hipL: { name: 'Left Hip', bone: 0, off: V3(0.17, 0.03, 0), node: 'LeftHip' },
  head: { name: 'Head', bone: 14, off: V3(0, 0.27, -0.005), node: 'Head' },
};
// Where each ready-made move winds up and lands, and what does the hitting (their own right and left).
const INFO = {
  jab: { wind: 0.22, hits: [0.1, 0.34], ends: ['handL', 'handR'] }, uppercut: { wind: 0.16, hits: [0.3], ends: ['handR'] }, kick: { wind: 0.16, hits: [0.3], ends: ['footR'] }, slash: { wind: 0.18, hits: [0.3], ends: ['handR'] },
  blast: { wind: 0.22, hits: [0.34], ends: [null] }, slam: { wind: 0.24, hits: [0.38], ends: ['handR'] }, block: { wind: null, hits: [], ends: [] }, victory: { wind: null, hits: [], ends: [] },
};
const FEEL = { snap: 0, hold: 0, stop: 0, speed: 1, hit: null, wind: null };

const [THIGH, SHIN] = BODY.leg;
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qC = new THREE.Quaternion(), qI = new THREE.Quaternion(), vA = V3(), vB = V3();
const { clamp } = THREE.MathUtils, smooth = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;

export const newRig = () => ({ armR: [[0, -1, 0], [0, -1, 0]], armL: [[0, -1, 0], [0, -1, 0]], legR: [[0, -1, 0], [0, -1, 0]], legL: [[0, -1, 0], [0, -1, 0]], spine: [0, 0, 0], head: [0, 0], hop: 0, grip: { hand: new THREE.Quaternion(), left: new THREE.Quaternion() } });

/* -------------------------------------------------------------- blending */

function mixLimb(out, a, b, k) {
  for (let i = 0; i < 2; i++) {
    vA.fromArray(a[i]).normalize();
    if (k > 0) { vB.fromArray(b[i]).normalize(); vA.applyQuaternion(qA.identity().slerp(qB.setFromUnitVectors(vA, vB), k)); }
    vA.toArray(out[i]);
  }
}
export function mixRigs(out, a, b, k) {
  for (let i = 0; i < 4; i++) { const l = LIMBS[i]; mixLimb(out[l], a[l], b[l], k); }
  for (let i = 0; i < 3; i++) out.spine[i] = mix(a.spine[i], b.spine[i], k);
  for (let i = 0; i < 2; i++) out.head[i] = mix(a.head[i], b.head[i], k);
  out.hop = mix(a.hop ?? 0, b.hop ?? 0, k);
  if (a.grip && b.grip) { out.grip.hand.copy(qA.copy(a.grip.hand).slerp(b.grip.hand, k)); out.grip.left.copy(qA.copy(a.grip.left).slerp(b.grip.left, k)); } else { out.grip.hand.identity(); out.grip.left.identity(); }
}
// The move as it was made, at one moment.
export function poseInto(out, keys, u) {
  const n = keys.length;
  let i = 1;
  while (i < n - 1 && u > keys[i][0]) i++;
  if (n === 1) { mixRigs(out, keys[0][1], keys[0][1], 0); return out; }
  const a = keys[i - 1], b = keys[i];
  mixRigs(out, a[1], b[1], smooth(clamp((u - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1)));
  return out;
}

/* ------------------------------------------------------- the pose layer */

// Numbers for a part that changes nothing. Limbs: a turn for the upper and one for the lower bone. Grips: one turn. The rest are simply added.
export const blank = (part) => (LIMBS.includes(part) ? [0, 0, 0, 1, 0, 0, 0, 1] : part === 'hand' || part === 'left' ? [0, 0, 0, 1] : part === 'spine' ? [0, 0, 0] : part === 'head' ? [0, 0] : [0]);
const turning = (part) => part !== 'spine' && part !== 'head' && part !== 'hips';

// A part's numbers at one moment: eased between keys, held before the first and after the last.
export function layerInto(out, part, keys, u) {
  const n = keys?.length ?? 0;
  if (!n) return false;
  let i = 0;
  while (i < n && keys[i][0] < u) i++;
  const b = keys[Math.min(i, n - 1)], a = i > 0 ? keys[i - 1] : b, line = a === b ? 0 : clamp((u - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1), k = b[2] ? line : smooth(line), size = a[1].length;      // recorded keys (a third entry) follow one another at an even pace
  if (turning(part)) for (let o = 0; o < size; o += 4) qA.fromArray(a[1], o).slerp(qB.fromArray(b[1], o), k).toArray(out, o);
  else for (let o = 0; o < size; o++) out[o] = mix(a[1][o], b[1][o], k);
  return true;
}
const held = new Array(8).fill(0);
function addLayer(rig, layer, u, weight) {
  for (let l = 0; l < 4; l++) {
    const part = LIMBS[l], limb = rig[part];
    if (!layerInto(held, part, layer[part], u)) continue;
    for (let i = 0; i < 2; i++) vA.fromArray(limb[i]).applyQuaternion(qC.copy(qI).slerp(qB.fromArray(held, i * 4), weight)).normalize().toArray(limb[i]);
  }
  if (layerInto(held, 'spine', layer.spine, u)) for (let i = 0; i < 3; i++) rig.spine[i] = clamp(rig.spine[i] + held[i] * weight, -1.6, 1.6);
  if (layerInto(held, 'head', layer.head, u)) for (let i = 0; i < 2; i++) rig.head[i] = clamp(rig.head[i] + held[i] * weight, -1.5, 1.5);
  if (layerInto(held, 'hand', layer.hand, u)) rig.grip.hand.slerp(qB.fromArray(held), weight);
  if (layerInto(held, 'left', layer.left, u)) rig.grip.left.slerp(qB.fromArray(held), weight);
  return layerInto(held, 'hips', layer.hips, u) ? held[0] * weight : 0;
}

/* ------------------------------------------------------------- one move */

export class Clip {
  constructor(keys, edit = null, info = null, speed = 1) {
    this.keys = keys; this.edit = edit; this.info = info; this.own = speed;
    this.outs = []; this.srcs = []; this.hitOut = []; this.swings = [];
    this.retime();
  }
  // Works out the bent timing again. Call it after changing the edit's feel, not while playing.
  retime() {
    const f = { ...FEEL, ...(this.edit?.feel ?? {}) }, end = this.end = Math.max(0.05, this.keys.at(-1)[0]), speed = clamp(f.speed, 0.25, 4) * this.own;
    const first = f.hit != null ? [clamp(f.hit, 0.02, end)] : (this.info?.hits ?? []).filter((h) => h <= end), last = first.at(-1);
    this.hits = first; this.wind = f.wind ?? this.info?.wind ?? (last != null ? Math.max(0, last - 0.14) : null);
    if (this.wind != null) this.wind = clamp(this.wind, 0, Math.max(0, (last ?? end) - 0.02));
    this.snap = f.snap; this.hold = Math.max(0, f.hold); this.stop = clamp(f.stop, 0, 4) / FPS;
    const { outs, srcs, hitOut, swings } = this;
    outs.length = srcs.length = hitOut.length = swings.length = 0;
    let t = 0, u = 0, free = 0;
    const mark = () => { outs.push(t); srcs.push(u); }, go = (to) => { t += (to - u) / speed; u = to; mark(); }, wait = (s) => { if (s > 0) { t += s; mark(); } };
    mark();
    const events = [...this.hits.map((h, i) => [h, i])]; if (this.wind != null) events.push([this.wind, -1]);
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    this.windOut = null;
    for (const [at, i] of events) {
      go(at);
      if (i < 0) { this.windOut = t; wait(this.hold); free = t; continue; }
      hitOut.push(t);
      const limb = this.info?.ends ? this.info.ends[i] ?? null : 'handR';
      if (limb) swings.push({ from: Math.max(free, t - 0.18), to: t + this.stop + 0.06, end: limb });
      wait(this.stop); free = t;
    }
    go(end);
    this.duration = t;
    return this;
  }
  // Which moment of the move is showing at time t.
  at(t) {
    t = clamp(t, 0, this.duration);
    if (this.snap) {
      const step = this.snap / FPS;
      let shown = Math.floor((t + 1e-5) / step) * step;
      for (let i = 0; i < this.hitOut.length; i++) { const h = this.hitOut[i]; if (h > shown && h <= t + 1e-5) shown = h; }      // the hit itself is never skipped
      t = shown;
    }
    const { outs, srcs } = this;
    let i = 1;
    while (i < outs.length - 1 && t > outs[i]) i++;
    const a = outs[i - 1], b = outs[i];
    return b - a < 1e-6 ? srcs[i] : mix(srcs[i - 1], srcs[i], (t - a) / (b - a));
  }
  // The first time at which a moment of the move is showing.
  when(u) {
    const { outs, srcs } = this;
    for (let i = 1; i < outs.length; i++) if (u <= srcs[i] + 1e-6) return srcs[i] - srcs[i - 1] < 1e-6 ? outs[i - 1] : mix(outs[i - 1], outs[i], clamp((u - srcs[i - 1]) / (srcs[i] - srcs[i - 1]), 0, 1));
    return this.duration;
  }
  sampleAt(u, rig, layered = true) {
    poseInto(rig, this.keys, u);
    const e = this.edit, lift = layered && e?.layer && e.on !== false ? addLayer(rig, e.layer, u, e.weight ?? 1) : 0;
    // The hips drop as the knees bend, so the lower foot stays on the ground; hops up to 5 cm are the bob of a step, which this already gives.
    const low = Math.min(rig.legR[0][1] * THIGH + rig.legR[1][1] * SHIN, rig.legL[0][1] * THIGH + rig.legL[1][1] * SHIN);
    rig.hop = -(THIGH + SHIN) - low + Math.max(0, rig.hop - 0.05) + lift;
    return rig;
  }
  sample(t, rig) { return this.sampleAt(this.at(t), rig); }
  // Every time an exported file needs a key at. Stepped moves get two keys at each change, a millisecond apart, so
  // they stay stepped in any program, even one that only knows straight lines between keys.
  marks(add, from = 0, to = this.duration, speed = 1, start = 0) {
    const put = (t) => { if (t >= from - 1e-6 && t <= to + 1e-6) add(start + (t - from) / speed); };
    put(from); put(to);
    if (this.snap) {
      const jump = (t) => { put(t - 0.001 * speed); put(t); };
      for (let i = 1; i * this.snap / FPS < this.duration; i++) jump(i * this.snap / FPS);
      this.hitOut.forEach(jump);
    } else { for (let i = 0; i / FPS < this.duration; i++) put(i / FPS); this.outs.forEach(put); }
  }
}

/* ------------------------------------------------------------- a combo */

export class Combo {
  constructor(clips, steps) {
    this.parts = []; this.hitOut = []; this.swings = []; this.snap = 0;
    let start = 0;
    clips.forEach((clip, i) => {
      const s = steps[i], speed = clamp(s.speed ?? 1, 0.25, 4), lastHit = clip.hitOut.at(-1), more = i < clips.length - 1;
      // "Quick chain" leaves just after the hit instead of waiting for the fighter to settle again
      const used = more && s.cancel !== false && lastHit != null ? Math.min(clip.duration, lastHit + clip.stop + 0.08) : clip.duration, length = used / speed;
      const blend = i ? Math.min(clamp(s.blend ?? 0.08, 0, 0.4), this.parts[i - 1].length * 0.45, length * 0.45) : 0;
      start -= blend;
      this.parts.push({ clip, speed, start, length, used, blend, id: s.id });
      for (const h of clip.hitOut) if (h <= used + 1e-6) this.hitOut.push(start + h / speed);
      for (const w of clip.swings) if (w.from < used) this.swings.push({ from: start + w.from / speed, to: start + Math.min(w.to, used) / speed, end: w.end });
      start += length;
    });
    this.duration = Math.max(0.05, start); this.spare = newRig();
  }
  sample(t, rig) {
    t = clamp(t, 0, this.duration);
    let i = this.parts.length - 1;
    while (i > 0 && t < this.parts[i].start - 1e-6) i--;
    const p = this.parts[i];
    p.clip.sample(Math.min(p.used, (t - p.start) * p.speed), rig);
    if (p.blend > 1e-3 && t < p.start + p.blend) {
      const before = this.parts[i - 1]; let k = t - p.start;
      if (p.clip.snap) { const step = p.clip.snap / FPS; k = Math.floor((k + 1e-5) / step) * step; }
      before.clip.sample(Math.min(before.used, (t - before.start) * before.speed), this.spare);
      mixRigs(rig, this.spare, rig, smooth(clamp(k / p.blend, 0, 1)));
    }
    return rig;
  }
  marks(add) {
    for (const p of this.parts) {
      p.clip.marks(add, 0, p.used, p.speed, p.start);
      if (p.start > 0) add(p.start - 0.001);                                       // a hard cut stays hard
      if (p.blend) for (let t = 0; t < p.blend; t += 1 / FPS) add(p.start + t);
    }
  }
}

// The times to bake, in order and without doubles.
export function bakeTimes(clip) {
  const list = [];
  clip.marks((t) => list.push(clamp(t, 0, clip.duration)));
  list.sort((a, b) => a - b);
  return list.filter((t, i) => !i || t - list[i - 1] > 4e-4);
}

/* --------------------------------------------------- a person's moves */

export const stance = () => MOVES.jab.keys[0][1];
const plain = new WeakMap();
export const plainClip = (keys) => plain.get(keys) ?? plain.set(keys, new Clip(keys)).get(keys);

// Everything this person can do: [id, name, group].
export function moveList(person) {
  return [
    ...Object.entries(person.anim?.clips ?? {}).filter(([id]) => id.startsWith('new:')).map(([id, c]) => [id, c.name, 'mine']),
    ...(person.moves ?? []).map((m, i) => [`own:${i}`, m.name, 'mine']),
    ...Object.entries(MOVES).map(([id, m]) => [id, m.name, 'attack']), ...Object.keys(LOOPS).map((id) => [id, id, 'loop']),
  ];
}
const still = new WeakMap();                                                        // a new move starts as a held fighting stance
export function keysOf(person, id) {
  if (id.startsWith('own:')) return person.moves?.[+id.slice(4)]?.keys ?? null;
  if (id.startsWith('new:')) { const c = person.anim?.clips?.[id]; if (!c) return null; if (c.base && !c.base.startsWith('new:')) return keysOf(person, c.base); const was = still.get(c); if (was && was[1][0] === c.len) return was; const keys = [[0, stance()], [c.len ?? 1, stance()]]; still.set(c, keys); return keys; }
  return MOVES[id]?.keys ?? LOOPS[id] ?? null;
}
export function clipOf(person, id) {
  const keys = keysOf(person, id);
  if (!keys) return null;
  const from = person.anim?.clips?.[id]?.base ?? id;                                  // a copy of another move keeps that one's hits
  const own = from.startsWith('own:') ? person.moves[+from.slice(4)].speed ?? 1 : 1;
  const mine = from.startsWith('new:') ? { hits: [], ends: ['handR'], wind: null } : INFO[from] ?? (LOOPS[from] ? { hits: [], ends: [], wind: null } : { hits: [keys[Math.max(1, Math.ceil(keys.length / 2) - (keys.length > 4 ? 1 : 0))]?.[0] ?? 0], ends: ['handR'] });
  return new Clip(keys, person.anim?.clips?.[id] ?? null, mine, own);
}
export function comboOf(person) {
  const steps = (person.anim?.combo ?? []).filter((s) => keysOf(person, s.id));
  return steps.length ? new Combo(steps.map((s) => clipOf(person, s.id)), steps) : null;
}

/* ------------------------------------------------------- changing them */

export const tidy = (list) => list.map((x) => Math.round(x * 1e4) / 1e4);
const NEAR = 0.021;
export const keyAt = (keys, u) => keys?.find((k) => Math.abs(k[0] - u) < NEAR) ?? null;

// Gets a part ready to be posed at moment u and gives back a function that takes its new numbers as often as wanted.
// 'here' changes only this moment: the move comes back to itself on both sides. 'all' shifts the whole move the same way.
export function poser(edit, part, u, end, scope, width = 0.16) {
  const layer = edit.layer ??= {}, keys = layer[part] ??= [], start = blank(part);
  layerInto(start, part, keys, u);
  if (scope === 'all') {
    if (!keys.length) keys.push([0, blank(part)]);
    const from = keys.map((k) => [...k[1]]);
    return (to) => keys.forEach((k, n) => {
      if (turning(part)) for (let o = 0; o < to.length; o += 4) qA.fromArray(to, o).multiply(qB.fromArray(start, o).invert()).multiply(qB.fromArray(from[n], o)).normalize().toArray(k[1], o);
      else for (let o = 0; o < to.length; o++) k[1][o] = from[n][o] + to[o] - start[o];
    });
  }
  let key = keyAt(keys, u);
  if (!key) {
    const fence = (at) => { if (at < 0 || at > end || keyAt(keys, at) || Math.abs(at - u) < NEAR) return null; const v = blank(part); layerInto(v, part, keys, at); return [at, v]; };
    const nearBefore = keys.some((k) => k[0] < u && k[0] >= u - width), nearAfter = keys.some((k) => k[0] > u && k[0] <= u + width);
    const extra = [nearBefore ? null : fence(Math.max(0, u - width)), nearAfter ? null : fence(Math.min(end, u + width))].filter(Boolean);
    key = [Math.round(u * 1e4) / 1e4, [...start]];
    keys.push(key, ...extra); keys.sort((a, b) => a[0] - b[0]);
  }
  return (to) => { for (let o = 0; o < to.length; o++) key[1][o] = to[o]; };
}
// The moments that have a pose of yours, over all parts.
export function editTimes(edit) {
  const out = [];
  for (const keys of Object.values(edit?.layer ?? {})) for (const [t, , live] of keys) if (!live && !out.some((x) => Math.abs(x - t) < NEAR)) out.push(t);
  return out.sort((a, b) => a - b);
}

/* ------------------------------------------------ pose by pose, and live */

// Makes sure a part has a key of its own at each of these moments, looking just as it does now. After that, changing
// one pose never changes another. A recorded part already has its own path and is left alone.
export function pinPoses(edit, part, moments) {
  const keys = (edit.layer ??= {})[part] ??= []; if (isRecorded(edit, part)) return;
  const add = moments.filter((u) => !keyAt(keys, u)).map((u) => { const v = blank(part); layerInto(v, part, keys, u); return [u, v]; });
  keys.push(...add); keys.sort((a, b) => a[0] - b[0]);
}
export const isRecorded = (edit, part) => !!edit?.layer?.[part]?.some((k) => k[2]);
export const recordedParts = (edit) => Object.keys(edit?.layer ?? {}).filter((part) => isRecorded(edit, part));
export function forgetRecording(edit, part) { const left = (edit?.layer?.[part] ?? []).filter((k) => !k[2]); if (left.length) edit.layer[part] = left; else if (edit?.layer) delete edit.layer[part]; }

// Gives the stretch between two moments a new length. What lies inside is squeezed or spread, what comes later moves along.
export function stretch(edit, from, to, length) {
  const rate = to > from ? length / (to - from) : 1, by = length - (to - from), move = (t) => (t <= from + 1e-4 ? t : Math.round((t < to - 1e-4 ? from + (t - from) * rate : t + by) * 1e4) / 1e4);
  for (const keys of Object.values(edit?.layer ?? {})) for (const k of keys) k[0] = move(k[0]);
  if (edit?.feel?.hitSet && edit.feel.hit != null) edit.feel.hit = move(edit.feel.hit);
}
export const lastKey = (edit) => Math.max(0, ...Object.values(edit?.layer ?? {}).flat().map((k) => k[0]));

// Leaves out every recorded key that a straight line between its neighbours already gives.
export function thin(part, keys, slack = 0.02) {
  if (keys.length < 3) return keys;
  const [a, b] = [keys[0], keys.at(-1)], v = blank(part), pair = [a, [b[0], b[1], 1]]; let worst = slack, at = 0;
  for (let i = 1; i < keys.length - 1; i++) {
    layerInto(v, part, pair, keys[i][0]); let d = 0;
    if (turning(part)) for (let o = 0; o < v.length; o += 4) { let dot = 0; for (let j = 0; j < 4; j++) dot += v[o + j] * keys[i][1][o + j]; d = Math.max(d, 2 * Math.acos(Math.min(1, Math.abs(dot)))); } else for (let o = 0; o < v.length; o++) d = Math.max(d, Math.abs(v[o] - keys[i][1][o]));
    if (d > worst) { worst = d; at = i; }
  }
  return at ? [...thin(part, keys.slice(0, at + 1), slack), ...thin(part, keys.slice(at), slack).slice(1)] : [a, b];
}

export function dropKeys(edit, u) { for (const [part, keys] of Object.entries(edit?.layer ?? {})) { const left = keys.filter((k) => Math.abs(k[0] - u) >= NEAR); if (left.length) edit.layer[part] = left; else delete edit.layer[part]; } }
export function shiftKeys(edit, from, to) { for (const keys of Object.values(edit?.layer ?? {})) { for (const k of keys) if (Math.abs(k[0] - from) < NEAR) k[0] = to; keys.sort((a, b) => a[0] - b[0]); } }
