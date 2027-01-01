import { Vector3 } from 'three';
import { GRAVITY } from './gaits.js';

// Where the body's weight is and what the ground has to do for a movement to
// happen. It reads joint positions only, so it judges our own rig, an adopted
// character and a motion capture clip by the same rules.
//
// Mass and centre of each segment as [from, to, share of body mass, distance
// from the first joint as a share of the length]. Means of women and men from
// de Leva 1996. The trunk runs from the middle of the shoulders to the hips.
export const SEGMENTS = Object.freeze([
  ['shoulders', 'pelvis', 0.4302, 0.505],
  ['neck', 'crown', 0.0681, 0.55],
  ...['L', 'R'].flatMap((id) => [
    ['upper' + id, 'lower' + id, 0.0263, 0.5763],
    ['lower' + id, 'hand' + id, 0.015, 0.4567],
    ['hand' + id, 'palm' + id, 0.0059, 0.7687],
    ['thigh' + id, 'shin' + id, 0.1447, 0.3854],
    ['shin' + id, 'foot' + id, 0.0457, 0.4374],
    ['foot' + id, 'toe' + id, 0.0133, 0.4215],
  ]),
]);
const TOTAL = SEGMENTS.reduce((sum, [, , mass]) => sum + mass, 0);

export function centreOfMass(bones, out = new Vector3()) {
  const at = {},
    place = (name) => (at[name] ??= bones[name].getWorldPosition(new Vector3()));
  at.shoulders = place('upperL').clone().add(place('upperR')).multiplyScalar(0.5);
  at.pelvis = place('thighL').clone().add(place('thighR')).multiplyScalar(0.5);
  const up = place('head').clone().sub(place('neck'));
  at.crown = place('head').clone().addScaledVector(up.normalize(), 0.13 * at.shoulders.distanceTo(at.pelvis) * 2);
  for (const id of ['L', 'R']) at['palm' + id] = place('hand' + id).clone().lerp(place('lower' + id), -0.35);
  out.set(0, 0, 0);
  for (const [from, to, mass, share] of SEGMENTS) {
    const a = place(from),
      b = place(to);
    out.x += mass * (a.x + share * (b.x - a.x));
    out.y += mass * (a.y + share * (b.y - a.y));
    out.z += mass * (a.z + share * (b.z - a.z));
  }
  return out.divideScalar(TOTAL);
}

// Convex outline of points on the floor, counterclockwise.
function outline(points) {
  const list = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (list.length < 3) return list;
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (source) => {
    const hull = [];
    for (const point of source) {
      while (hull.length > 1 && turn(hull.at(-2), hull.at(-1), point) <= 0) hull.pop();
      hull.push(point);
    }
    hull.pop();
    return hull;
  };
  return [...half(list), ...half(list.reverse())];
}

// Distance from a point to the edge of the support area. Positive inside,
// negative outside. The margin of stability of Hof 2005 is this distance for
// the extrapolated centre of mass.
export function margin(point, contacts) {
  const hull = outline(contacts);
  if (!hull.length) return -Infinity;
  let inside = hull.length > 2,
    best = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length],
      ex = b[0] - a[0],
      ez = b[1] - a[1],
      l2 = ex * ex + ez * ez;
    const t = l2 ? Math.max(0, Math.min(1, ((point[0] - a[0]) * ex + (point[1] - a[1]) * ez) / l2)) : 0;
    best = Math.min(best, Math.hypot(point[0] - a[0] - t * ex, point[1] - a[1] - t * ez));
    if (ex * (point[1] - a[1]) - ez * (point[0] - a[0]) < 0) inside = false;
  });
  return inside ? best : -best;
}

// Feed it after every update. `contacts` are the points [x, z] of the soles
// that touch the floor. Forces are in body weights and use a window of about
// 70 ms, close to the filters used with force plates.
//
// peak    highest vertical force. A run presses two to three times the weight.
// pull    the floor would have to hold the body down. Always wrong.
// hover   force on a body that touches nothing. In the air there is only gravity.
// grip    sideways force as a share of the vertical one. Above 1 a shoe slips.
// tip     how far outside the feet the ground would have to push. The body
//         would fall over, or could not have moved that way.
export function balanceInspector(bones, { window = 0.034, still = 0.15 } = {}) {
  const report = { peak: 0, pull: 0, hover: 0, grip: 0, tip: 0, lean: 0, samples: 0 };
  const trail = [],
    track = [];
  let time = 0;
  function sample(dt, contacts) {
    time += dt;
    trail.push({ time, dt, at: centreOfMass(bones), contacts });
    const step = Math.max(1, Math.round(window / dt)),
      n = trail.length - 1;
    if (n < 2 * step) return null;
    const first = trail[n - 2 * step],
      now = trail[n - step],
      { at } = now,
      // Frames differ in length, so take the real times.
      before = now.time - first.time,
      after = time - now.time,
      axes = ['x', 'y', 'z'];
    const v = axes.map((k) => (trail[n].at[k] - first.at[k]) / (before + after)),
      acc = axes.map((k) => (2 * ((trail[n].at[k] - at[k]) / after - (at[k] - first.at[k]) / before)) / (before + after));
    const force = [acc[0] / GRAVITY, 1 + acc[1] / GRAVITY, acc[2] / GRAVITY];
    // Touching down or leaving within the window mixes ground and flight.
    const around = trail.slice(n - 2 * step),
      planted = around.every((x) => x.contacts.length),
      flying = around.every((x) => !x.contacts.length);
    const out = { time: now.time, at, v, force, planted, flying, tip: 0, lean: 0 };
    const note = (key, value) => {
      if (value > report[key]) {
        report[key] = value;
        report[key + 'At'] = now.time;
      }
    };
    note('peak', force[1]);
    if (flying) note('hover', Math.hypot(...force));
    if (planted) {
      note('pull', Math.max(0, -force[1]));
      if (force[1] > 0.3) {
        note('grip', Math.hypot(force[0], force[2]) / force[1]);
        // The point the ground has to push at for this acceleration.
        const arm = at.y / force[1],
          feet = around.flatMap((x) => x.contacts);
        out.push = [at.x - arm * force[0], at.z - arm * force[2]];
        out.tip = Math.max(0, -margin(out.push, feet));
        note('tip', out.tip);
      }
      if (Math.hypot(v[0], v[2]) < still) {
        const w = Math.sqrt(GRAVITY / at.y);
        out.lean = Math.max(0, -margin([at.x + v[0] / w, at.z + v[2] / w], now.contacts));
        note('lean', out.lean);
      }
    }
    trail.shift();
    track.push(out);
    report.samples++;
    return out;
  }
  return { sample, report, track };
}
