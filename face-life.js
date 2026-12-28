// What makes a face alive between the big expressions, and the takes you record with it.
//
//   MOODS     whole expressions in one press          BLENDS   sliders that mix many expressions and the skin at once
//   Take      key poses on a timeline                 FaceLife blinks, eye darts, breath and a head that is never quite still
//
// Everything the frame loop touches is set aside once at the start, so nothing piles up for the browser to clear away.

import * as THREE from 'three';

const both = (values) => Object.fromEntries(Object.entries(values).flatMap(([k, v]) => (k.endsWith('*') ? [[k.replace('*', '_L'), v], [k.replace('*', '_R'), v]] : [[k, v]])));
export const MOODS = {
  Calm: {},
  Happy: both({ 'mouthSmile*': 0.75, 'cheekSquint*': 0.55, 'eyeSquint*': 0.3, 'mouthDimple*': 0.25, 'browOuterUp*': 0.1 }),
  Laughing: both({ 'mouthSmile*': 0.9, 'cheekSquint*': 0.8, 'eyeSquint*': 0.6, 'mouthUpperUp*': 0.35, jawOpen: 0.38, 'browInnerUp*': 0.15 }),
  Surprised: both({ 'browInnerUp*': 0.85, 'browOuterUp*': 0.8, 'eyeWide*': 0.8, jawOpen: 0.35, mouthFunnel: 0.2 }),
  Angry: both({ 'browDown*': 0.95, 'noseSneer*': 0.5, 'eyeSquint*': 0.45, 'mouthPress*': 0.5, 'mouthFrown*': 0.35 }),
  Sad: both({ 'browInnerUp*': 0.8, 'mouthFrown*': 0.7, mouthShrugLower: 0.4, 'eyeSquint*': 0.15, 'eyeLookDown*': 0.2 }),
  Disgusted: both({ 'noseSneer*': 0.9, 'mouthUpperUp*': 0.55, 'browDown*': 0.6, 'eyeSquint*': 0.4, 'mouthFrown*': 0.3 }),
  Doubtful: both({ browOuterUp_L: 0.9, browInnerUp_L: 0.4, browDown_R: 0.7, eyeSquint_R: 0.4, mouthLeft: 0.35, 'mouthPress*': 0.3 }),
};

// The skin and the breath move with the face too.
export const BODY = ['sweat', 'flush', 'grime', 'breath'];
export const BLENDS = {
  Focus: { tip: 'Steady, narrowed eyes and a set jaw', values: both({ 'browDown*': 0.45, 'eyeSquint*': 0.4, 'mouthPress*': 0.35, mouthClose: 0.05 }) },
  Rage: { tip: 'Bared teeth, a wrinkled nose, tight neck and red skin', values: { ...both({ 'browDown*': 1, 'noseSneer*': 0.95, 'eyeSquint*': 0.35, 'eyeWide*': 0.25, 'mouthUpperUp*': 0.7, 'mouthLowerDown*': 0.6, 'mouthStretch*': 0.6, jawOpen: 0.32, 'cheekSquint*': 0.5 }), flush: 0.75, sweat: 0.2, breath: 0.6 } },
  Exhaustion: { tip: 'Heavy eyelids, a slack jaw and sweat', values: { ...both({ 'eyeBlink*': 0.38, 'browInnerUp*': 0.45, 'mouthFrown*': 0.3, jawOpen: 0.14, 'eyeLookDown*': 0.2 }), sweat: 0.6, flush: 0.35, breath: 0.45 } },
  Smirk: { tip: 'One corner of the mouth, one eyebrow', values: { mouthSmile_L: 0.6, mouthDimple_L: 0.45, cheekSquint_L: 0.35, browOuterUp_L: 0.3, eyeSquint_R: 0.2, mouthLeft: 0.12 } },
  Breathless: { tip: 'Open mouth, fast breath', values: { ...both({ jawOpen: 0.28, 'browInnerUp*': 0.35, 'mouthStretch*': 0.2, mouthFunnel: 0.12 }), flush: 0.45, sweat: 0.4, breath: 1 } },
};

// Ready-made takes: seconds, and the mood or blends at that moment.
export const READY = {
  'Slow smile': [[0, {}], [0.6, { Focus: 0.15 }], [2, { mood: 'Happy' }], [3.4, { mood: 'Happy' }], [4.4, {}]],
  'Rage builds': [[0, { Focus: 0.3 }], [1.2, { Focus: 1 }], [2, { Focus: 0.7, Rage: 0.35 }], [2.5, { Rage: 1 }], [4.2, { Rage: 0.9 }], [5.6, { Exhaustion: 0.7 }]],
  'Out of breath': [[0, { Breathless: 1 }], [1.6, { Breathless: 0.8, Exhaustion: 0.4 }], [3.4, { Exhaustion: 0.7, Breathless: 0.4 }], [5, { Exhaustion: 0.4 }]],
};

export const channels = (names) => [...names, ...BODY];

// Adds sliders and blends together into one list of numbers. manual and out are Float32Arrays in the order of channels().
export function mixer(list) {
  const parts = Object.entries(BLENDS).map(([name, b]) => [name, Object.entries(b.values).map(([k, v]) => [list.indexOf(k), v]).filter(([i]) => i >= 0)]);
  return (manual, amounts, out) => {
    out.set(manual);
    for (let p = 0; p < parts.length; p++) {
      const amount = amounts[parts[p][0]]; if (!amount) continue;
      const set = parts[p][1];
      for (let i = 0; i < set.length; i++) { const k = set[i][0]; out[k] = Math.min(1, out[k] + set[i][1] * amount * (1 - out[k])); }      // fills what is left, so two blends never push past the end
    }
    return out;
  };
}

/* ------------------------------------------------------------------------- takes */

const SAME = 0.02;
export class Take {
  constructor(size, length = 6) { this.size = size; this.length = length; this.keys = []; }
  // Puts a pose at a moment. A pose already there is replaced. live: part of a recording, joined by straight lines.
  add(t, values, live = false) {
    t = Math.min(this.length, Math.max(0, Math.round(t * 1000) / 1000));
    const old = this.keys.findIndex((k) => Math.abs(k.t - t) < SAME), key = { t, v: Float32Array.from(values), live };
    if (old >= 0) { key.t = this.keys[old].t; this.keys[old] = key; } else { this.keys.push(key); this.sort(); }
    return key;
  }
  sort() { this.keys.sort((a, b) => a.t - b.t); }
  remove(key) { this.keys = this.keys.filter((k) => k !== key); }
  move(key, t) {
    t = Math.min(this.length, Math.max(0, Math.round(t * 1000) / 1000));
    if (this.keys.some((k) => k !== key && Math.abs(k.t - t) < SAME)) return false;
    key.t = t; this.sort(); return true;
  }
  near(t, slack = SAME) { return this.keys.find((k) => Math.abs(k.t - t) < slack) ?? null; }
  clear(from = 0, to = Infinity) { this.keys = this.keys.filter((k) => k.t < from || k.t > to); }
  sample(t, out) {
    const { keys } = this, n = keys.length; if (!n) return false;
    let i = 0; while (i < n && keys[i].t < t) i++;
    const b = keys[Math.min(i, n - 1)], a = i > 0 ? keys[i - 1] : b;
    let k = a === b ? 0 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))); if (!b.live) k = k * k * (3 - 2 * k);
    for (let c = 0; c < this.size; c++) out[c] = a.v[c] + (b.v[c] - a.v[c]) * k;
    return true;
  }
  // Leaves out the recorded keys that a straight line between their neighbours already gives.
  thin(slack = 0.015) {
    const keep = new Set(), { keys } = this;
    const walk = (a, b) => {
      keep.add(keys[a]).add(keys[b]); let worst = slack, at = 0;
      for (let i = a + 1; i < b; i++) { if (!keys[i].live) { worst = Infinity; at = i; break; } const k = (keys[i].t - keys[a].t) / (keys[b].t - keys[a].t); for (let c = 0; c < this.size; c++) { const d = Math.abs(keys[a].v[c] + (keys[b].v[c] - keys[a].v[c]) * k - keys[i].v[c]); if (d > worst) { worst = d; at = i; } } }
      if (at) { walk(a, at); walk(at, b); }
    };
    if (keys.length > 2) { walk(0, keys.length - 1); this.keys = keys.filter((k) => keep.has(k)); }
  }
  // The whole take as evenly spaced pictures, for a file.
  bake(rate = 30) {
    const count = Math.max(2, Math.round(this.length * rate) + 1), times = new Float32Array(count), values = new Float32Array(count * this.size);
    for (let i = 0; i < count; i++) { times[i] = i / rate; this.sample(times[i], values.subarray(i * this.size, (i + 1) * this.size)); }
    return { times, values };
  }
}

/* -------------------------------------------------------------------------- life */

export class FaceLife {
  constructor(actor, { still = false } = {}) {
    this.actor = actor; this.still = still; this.blink = true; this.follow = true; this.idle = true;
    this.pointer = new THREE.Vector2(); this.effort = 0; this.breath = 0;
    this.gaze = new THREE.Vector2(); this.dart = new THREE.Vector2(); this.toward = new THREE.Vector3(); this.turn = new THREE.Quaternion();
    this.clock = 0; this.phase = 0; this.blinkAt = 1.4; this.dartAt = 0.8; this.lag = 0;
    this.lids = [actor.expressions.indexOf('eyeBlink_L'), actor.expressions.indexOf('eyeBlink_R')];
    this.eyes = actor.expressions.map((n, i) => (n.startsWith('eyeLook') ? i : -1)).filter((i) => i >= 0);
  }
  // values: what the face is doing now, in the order of channels(). Call it after those are on the rig.
  update(dt, camera, values) {
    const { actor, gaze, dart, toward } = this, t = this.clock += dt;
    this.effort += (values[values.length - 1] - this.effort) * (1 - Math.exp(-dt * 1.5));
    this.phase += dt * (0.24 + 0.75 * this.effort);                // breaths a second: 14 a minute at rest, about 60 when spent
    const wave = Math.sin(this.phase * Math.PI * 2); this.breath = this.still ? 0 : (wave + 0.25 * Math.sin(this.phase * Math.PI * 4)) * (0.5 + 1.1 * this.effort);

    let free = this.follow; for (let i = 0; i < this.eyes.length && free; i++) if (values[this.eyes[i]] > 0.02) free = false;
    if (free) {
      if (t > this.dartAt) { dart.set((Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.06); this.dartAt = t + 0.5 + Math.random() * 1.9; }
      // towards the camera first, then to where the pointer is on the screen
      toward.copy(camera.position).sub(actor.middle).applyQuaternion(this.turn.copy(actor.root.quaternion).invert());
      const yaw = Math.atan2(toward.x, toward.z), pitch = Math.atan2(toward.y - 0.047, Math.hypot(toward.x, toward.z)), quick = 1 - Math.exp(-dt * 24);      // eyes jump, they do not glide
      gaze.x += (Math.max(-0.9, Math.min(0.9, yaw / 0.52 + this.pointer.x * 0.45 + dart.x)) - gaze.x) * quick;
      gaze.y += (Math.max(-0.8, Math.min(0.8, pitch / 0.44 + this.pointer.y * 0.35 + dart.y)) - gaze.y) * quick;
      actor.rig.look(gaze.x, gaze.y);
    }
    if (this.blink) for (let s = 0; s < 2; s++) {                   // shut in 70 ms, held 30, open in 150; one eye a touch behind the other
      const into = t - this.blinkAt - (s ? this.lag : 0), i = this.lids[s]; if (i < 0 || into <= 0) continue;
      const shut = into < 0.07 ? into / 0.07 : into < 0.1 ? 1 : Math.max(0, 1 - (into - 0.1) / 0.15);
      actor.rig.put(i, Math.max(values[i], shut * shut * (3 - 2 * shut)));
      if (s && into > 0.25) { this.blinkAt = t + (Math.random() < 0.15 ? 0.12 : 3 + Math.random() * 2); this.lag = Math.random() * 0.018; }
    }
    if (!this.still && this.idle) actor.root.rotation.set(Math.sin(t * 0.71) * 0.010 - this.breath * 0.007, Math.sin(t * 0.43) * 0.022, Math.sin(t * 0.57) * 0.007);
    else actor.root.rotation.set(0, 0, 0);
  }
}
