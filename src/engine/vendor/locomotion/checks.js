import { Euler, Quaternion, Vector3 } from 'three';
import { LEG_SHAPE, closest } from './footing.js';
import { REFERENCE_LEG } from './gaits.js';
import { LIMITS, RAD } from './limits.js';
import { BONES } from './pose.js';

// Measures a finished pose, not the solver's intentions, so it also catches a
// game that edits the bones afterwards. Feed it the rig after every update.
//
// slide   how far the sole slips while it touches the floor. A rigid sole that
//         only rolls or pivots has one touching point that stands still, so the
//         slowest touching point is the slip.
// scuff   the same for a foot that is meant to be in the air
// sink    how far the sole goes below the floor, float how far a planted sole hovers
// snap    change of a joint's turning speed from one sample to the next
// range   angles outside the anatomical table
// clash   how deep the legs go into each other
// jerk    the hardest a thigh is sped up or slowed down, over 1/15 of a second
const SIDES = ['L', 'R'];
const e = new Euler(),
  q = new Quaternion(),
  p = new Vector3(),
  v = new Vector3();
const local = (bones, name) => bones[name].quaternion;

export function jointAngles(bones, out = {}) {
  for (const id of SIDES) {
    const side = id === 'L' ? 1 : -1;
    // Flexion about the pelvis, then to the side, then around the thigh: the
    // order the measured ranges use. It stays clear with the thigh raised.
    e.setFromQuaternion(local(bones, 'thigh' + id), 'XZY');
    out['hipFlexion' + id] = -e.x / RAD;
    out['hipAbduction' + id] = (side * e.z) / RAD;
    out['hipTwist' + id] = e.y / RAD;
    e.setFromQuaternion(local(bones, 'shin' + id), 'XYZ');
    out['kneeFlexion' + id] = e.x / RAD;
    e.setFromQuaternion(local(bones, 'foot' + id), 'XZY');
    out['ankle' + id] = -e.x / RAD;
    e.setFromQuaternion(local(bones, 'toe' + id), 'XYZ');
    out['toeExtension' + id] = -e.x / RAD;
    q.copy(local(bones, 'collar' + id)).multiply(local(bones, 'upper' + id));
    v.set(0, -1, 0).applyQuaternion(q);
    out['shoulderFlexion' + id] = Math.atan2(v.z, -v.y) / RAD;
    out['shoulderAbduction' + id] = (side * Math.asin(Math.max(-1, Math.min(1, v.x)))) / RAD;
    e.setFromQuaternion(local(bones, 'lower' + id), 'XYZ');
    out['elbowFlexion' + id] = -e.x / RAD;
    e.setFromQuaternion(local(bones, 'hand' + id), 'XZY');
    out['wristFlexion' + id] = -e.x / RAD;
    out['wristDeviation' + id] = (-side * e.z) / RAD;
  }
  q.copy(local(bones, 'neck')).multiply(local(bones, 'head'));
  out.neckYaw = e.setFromQuaternion(q, 'YXZ').y / RAD;
  q.copy(local(bones, 'spine')).multiply(local(bones, 'chest'));
  out.spineYaw = e.setFromQuaternion(q, 'YXZ').y / RAD;
  return out;
}

// Air between the legs, negative when they overlap. The upper third of the
// thighs is left out, there the legs of most people touch.
const ends = Object.fromEntries(SIDES.map((id) => [id, Array.from({ length: 5 }, () => new Vector3())]));
export function legGap(bones, girth = 1) {
  let scale = 0;
  for (const id of SIDES) {
    const [hip, knee, ankle, heel, tip] = ends[id];
    bones['thigh' + id].getWorldPosition(hip);
    bones['shin' + id].getWorldPosition(knee);
    bones['foot' + id].getWorldPosition(ankle);
    scale = (hip.distanceTo(knee) + knee.distanceTo(ankle)) / (REFERENCE_LEG - 0.085);
    hip.lerp(knee, 0.35);
    heel.set(0, -0.04, -0.043).multiplyScalar(scale).applyQuaternion(bones['foot' + id].getWorldQuaternion(q)).add(ankle);
    tip.set(0, 0, 0.045).multiplyScalar(scale).applyQuaternion(bones['toe' + id].getWorldQuaternion(q)).add(bones['toe' + id].getWorldPosition(v));
  }
  let gap = Infinity;
  LEG_SHAPE.forEach(([, a0, a1], i) =>
    LEG_SHAPE.forEach(([, b0, b1], j) => {
      const l = i + (i > 1),
        r = j + (j > 1),
        far = closest(ends.L[l], ends.L[l + 1], ends.R[r], ends.R[r + 1], p, v);
      const thick = a0 + (a1 - a0) * p.along + b0 + (b1 - b0) * v.along;
      gap = Math.min(gap, far - thick * scale * girth);
    }),
  );
  return gap;
}

// `sole` holds points of the shoe: { foot: [[x, y, z], ...], toe: [...] } in the
// frames of the foot and toe bones. Use vertices of the visible shoe.
export function inspector(bones, sole, { touch = 0.0008, girth = 1, onSnap } = {}) {
  const report = {
    slide: 0,
    scuff: 0,
    sink: 0,
    float: 0,
    snap: 0,
    snapJoint: '',
    turnSpeed: 0,
    range: 0,
    rangeJoint: '',
    clash: 0,
    jerk: 0,
    headTilt: 0,
    samples: 0,
  };
  const points = SIDES.flatMap((id) =>
    ['foot', 'toe'].flatMap((part) =>
      sole[part].map((at) => ({ id, bone: bones[part + id], at: new Vector3(...at), x: 0, z: 0, down: false })),
    ),
  );
  const slip = { L: 0, R: 0 },
    state = {};
  const thighs = { L: [], R: [] };
  let clock = 0;
  const last = new Map(),
    speed = new Map(),
    angles = {};
  function sample(dt, planted = null) {
    bones.hips.parent?.updateMatrixWorld(true);
    const low = { L: Infinity, R: Infinity },
      least = { L: Infinity, R: Infinity };
    for (const point of points) {
      p.copy(point.at).applyMatrix4(point.bone.matrixWorld);
      low[point.id] = Math.min(low[point.id], p.y);
      const down = p.y <= touch;
      if (down && point.down) least[point.id] = Math.min(least[point.id], Math.hypot(p.x - point.x, p.z - point.z));
      point.x = p.x;
      point.z = p.z;
      point.down = down;
    }
    for (const id of SIDES) {
      const kind = planted && !planted[id] ? 'scuff' : 'slide';
      if (low[id] > touch || state[id] !== kind) slip[id] = 0;
      else if (least[id] < Infinity) slip[id] += least[id];
      state[id] = kind;
      if (slip[id] > report[kind]) {
        report[kind] = slip[id];
        report[kind + 'At'] = report.samples;
      }
    }
    for (const id of SIDES) {
      report.sink = Math.max(report.sink, -low[id]);
      if (planted?.[id]) report.float = Math.max(report.float, low[id]);
    }
    for (const name of BONES) {
      const now = bones[name].quaternion,
        old = last.get(name);
      if (old) {
        // Turning speed as a vector in the joint's own frame.
        q.copy(old).invert().multiply(now);
        if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        const s = Math.hypot(q.x, q.y, q.z),
          k = s > 1e-9 ? (2 * Math.atan2(s, q.w)) / s / dt / RAD : 2 / dt / RAD;
        const w = new Vector3(q.x * k, q.y * k, q.z * k),
          before = speed.get(name);
        report.turnSpeed = Math.max(report.turnSpeed, w.length());
        if (before) {
          const jump = before.distanceTo(w);
          onSnap?.(name, jump);
          if (jump > report.snap) {
            report.snap = jump;
            report.snapJoint = name;
            report.snapAt = report.samples;
          }
        }
        speed.set(name, w);
        old.copy(now);
      } else last.set(name, now.clone());
    }
    jointAngles(bones, angles);
    for (const [key, value] of Object.entries(angles)) {
      const [lo, hi] = LIMITS[key.replace(/[LR]$/, '')];
      const over = Math.max(lo - value, value - hi);
      if (over > report.range) {
        report.range = over;
        report.rangeJoint = key;
        report.rangeAt = report.samples;
      }
    }
    report.clash = Math.max(report.clash, -legGap(bones, girth));
    clock += dt;
    for (const id of SIDES) {
      const trail = thighs[id];
      v.set(0, -1, 0).applyQuaternion(bones['thigh' + id].getWorldQuaternion(q));
      trail.push([clock, v.clone()]);
      const half = Math.max(1, Math.round(1 / 30 / dt)),
        n = trail.length - 1;
      if (n < 2 * half) continue;
      const [t0, a] = trail[n - 2 * half],
        [t1, b] = trail[n - half],
        [t2, c] = trail[n],
        h = (t2 - t0) / 2;
      // Along the great circle the direction of the thigh moves on.
      const turn = (from, to) => new Vector3().crossVectors(from, to).normalize().multiplyScalar(from.angleTo(to));
      const hard = turn(b, c).sub(turn(a, b)).length() / (h * h);
      if (hard > report.jerk) {
        report.jerk = hard;
        report.jerkAt = t1;
      }
      trail.shift();
    }
    v.set(0, 1, 0).applyQuaternion(bones.head.getWorldQuaternion(q));
    report.headTilt = Math.max(report.headTilt, Math.acos(Math.min(1, v.y)) / RAD);
    report.samples++;
  }
  return { sample, report, angles };
}

// Limits that a good movement stays inside, for samples taken at 120 Hz.
// Lengths in metres, angles in degrees, turning speed in degrees per second. A
// jump of 700 is a joint that ends up 6 degrees away from where it was heading.
export const TOLERANCE = Object.freeze({ slide: 0.002, sink: 0.002, float: 0.002, snap: 700, range: 0.01, clash: 0, jerk: 200, headTilt: 9 });
// Starts, stops and reversals at a full run load the joints much harder.
export const TRANSITION = Object.freeze({ slide: 0.005, sink: 0.002, float: 0.002, snap: 1200, range: 1, clash: 0, jerk: 300, headTilt: 9 });
export function failures(report, tolerance = TOLERANCE) {
  return Object.keys(tolerance)
    .filter((key) => !(report[key] <= tolerance[key]))
    .map((key) => `${key} ${report[key].toFixed(4)} is over ${tolerance[key]} ${report[key + 'Joint'] ?? ''}`.trim());
}

// A clip has to end in the pose it began with and go on moving the same way.
// `pose` is the gap between the two ends. `rate` is how much larger a joint's
// change of motion across the seam is than the largest one inside the clip, for
// that joint or its twin on the other side. A foot that lands exactly on the
// seam is normal, because the other one lands the same way in the middle. Both
// in degrees, or in centimetres for the hips, per frame.
const twin = (name) =>
  name
    .replace(/Left|Right/, (s) => (s === 'Left' ? 'Right' : 'Left'))
    .replace(/_([lr])(?=\.)/, (_, s) => (s === 'l' ? '_r' : '_l'))
    .replace(/([a-z])([LR])(?=\.)/, (_, a, s) => a + (s === 'L' ? 'R' : 'L'));
export function seam(clip) {
  let pose = 0,
    rate = 0;
  const seen = new Map();
  for (const { name, times, values } of clip.tracks) {
    const size = values.length / times.length,
      n = times.length;
    if (n < 4) continue;
    const at = (i) => Array.from(values.slice(i * size, (i + 1) * size));
    // The step from a to b, as a rotation vector or a displacement.
    const step = (a, b) => {
      if (size !== 4) return new Vector3(...b).sub(p.set(...a)).multiplyScalar(100);
      q.set(...a).invert().multiply(new Quaternion(...b));
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      const l = Math.hypot(q.x, q.y, q.z),
        k = l > 1e-9 ? (2 * Math.atan2(l, q.w)) / l / RAD : 2 / RAD;
      return new Vector3(q.x * k, q.y * k, q.z * k);
    };
    const steps = Array.from({ length: n - 1 }, (_, i) => step(at(i), at(i + 1)));
    pose = Math.max(pose, step(at(n - 1), at(0)).length());
    let inside = 0;
    for (let i = 1; i < steps.length; i++) inside = Math.max(inside, steps[i - 1].distanceTo(steps[i]));
    seen.set(name, { across: steps.at(-1).distanceTo(steps[0]), inside });
  }
  for (const [name, { across, inside }] of seen)
    rate = Math.max(rate, across - Math.max(inside, seen.get(twin(name))?.inside ?? 0));
  return { pose, rate };
}
