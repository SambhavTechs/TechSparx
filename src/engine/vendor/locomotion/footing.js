import { Vector3 } from 'three';
import { clamp, lerp, smooth, softPlus, wrapAngle } from './curves.js';

// Where a foot may go. A movement is a list of footholds: walking and running
// alternate the feet, a hop uses the same foot again, a jump with both feet
// plans two at once. Each one is chosen when the foot leaves the ground and
// follows these rules, whatever the movement is.
//
//   own side   the feet do not cross. Side by side there is room for both shoes.
//   reach      close to where the body comes past, so the leg can carry it.
//   turn       a foot opens outwards with ease and turns in only a little.
//
// Metres are for a leg of 0.93 m and grow with `scale`.
export const FOOTING = Object.freeze({
  beside: 0.135, // between the middles of two feet that stand next to each other
  inline: 0.07, // the same with one foot well in front of the other
  sideways: 0.62, // longest sideways part of a stride before the hips turn along
  reach: 0.44, // of the leg length, away from where the hip needs it
  toeIn: 14 * (Math.PI / 180), // against the other foot
  toeOut: 75 * (Math.PI / 180),
});

// Moves `spot` {x, z, yaw} to the nearest place that follows the rules. `other`
// is where the other foot stands or is about to land, `side` is +1 for the left
// foot, `yaw` the direction of the pelvis at that moment and `ideal` the point on
// the floor that lies below the hip in the middle of the step.
export function foothold(spot, other, side, yaw, ideal, leg, scale = 1) {
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  let dx = spot.x - other.x,
    dz = spot.z - other.z;
  const fore = Math.abs(dx * s + dz * c),
    out = side * (dx * c - dz * s),
    room = lerp(FOOTING.beside, FOOTING.inline, smooth((fore / scale - 0.16) / 0.24)) * scale,
    push = softPlus(room - out, 0.015 * scale);
  spot.x += side * c * push;
  spot.z -= side * s * push;
  // A leg that cannot carry the body is worse than a crossed step.
  const max = FOOTING.reach * leg;
  dx = spot.x - ideal.x;
  dz = spot.z - ideal.z;
  const far = Math.hypot(dx, dz);
  if (far > 0.7 * max) {
    const d = max - 0.3 * max * Math.exp((0.7 * max - far) / (0.3 * max));
    spot.x = ideal.x + (dx * d) / far;
    spot.z = ideal.z + (dz * d) / far;
    // Crossed or not, it never comes down on the other shoe. That comes before
    // the reach here. The solver checks the spot against the real leg afterwards
    // and pulls it in if the knee and the pelvis cannot make up for it.
    dx = spot.x - other.x;
    dz = spot.z - other.z;
    const near = Math.hypot(dx, dz) || 1e-6,
      more = softPlus(FOOTING.beside * 1.2 * scale - near, 0.02 * scale) / near;
    spot.x += dx * more;
    spot.z += dz * more;
  }
  const open = side * wrapAngle(spot.yaw - other.yaw);
  spot.yaw = other.yaw + side * clamp(open, -FOOTING.toeIn, FOOTING.toeOut);
  return spot;
}

// The hips turn far enough towards the travel that no step has to cross the
// other leg. Returns the largest angle that may be left between the two.
export function sidestep(stride, scale = 1) {
  return Math.asin(Math.min(1, (FOOTING.sideways * scale) / Math.max(stride, 1e-3)));
}

// Thickness of a leg as [from, to, radius, radius] between its joints, for a leg
// of 0.93 m. The upper third of the thigh is left out, there the legs touch.
export const LEG_SHAPE = Object.freeze([
  ['thigh', 0.072, 0.057],
  ['shin', 0.057, 0.04],
  ['foot', 0.044, 0.044],
]);
const d1 = new Vector3(),
  d2 = new Vector3(),
  r = new Vector3();
// Closest points of two segments a-b and c-d. Leaves them in p and q.
export function closest(a, b, c, d, p, q) {
  d1.subVectors(b, a);
  d2.subVectors(d, c);
  r.subVectors(a, c);
  const A = d1.dot(d1),
    E = d2.dot(d2),
    f = d2.dot(r),
    C = d1.dot(r),
    B = d1.dot(d2),
    den = A * E - B * B;
  let s = den > 1e-9 ? clamp((B * f - C * E) / den, 0, 1) : 0,
    t = (B * s + f) / E;
  if (t < 0) {
    t = 0;
    s = clamp(-C / A, 0, 1);
  } else if (t > 1) {
    t = 1;
    s = clamp((B - C) / A, 0, 1);
  }
  p.copy(a).addScaledVector(d1, s);
  q.copy(c).addScaledVector(d2, t);
  p.along = s;
  q.along = t;
  return p.distanceTo(q);
}
