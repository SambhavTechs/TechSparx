import { clamp, quintic } from './curves.js';
import { GRAVITY } from './gaits.js';

// The height of the hips through a jump or a hop, relative to standing. On the
// floor the legs shape it, in the air only gravity does. Every part takes over
// the height, speed and acceleration of the one before.
//
// A state is [height, speed, acceleration].

// Through one low point `depth` below standing. Its acceleration follows from
// the change of force being the same on both sides, so the push grows out of the
// crouch.
export function dip(from, depth, to, down, up) {
  const [p0, v0, a0] = from,
    [p1, v1, a1] = to,
    before = (-60 * p0 - 24 * down * v0 - 3 * down ** 2 * a0 - 60 * depth) / down ** 3,
    after = (60 * depth + 60 * p1 - 24 * up * v1 + 3 * up ** 2 * a1) / up ** 3,
    low = [-depth, 0, (after - before) / (9 / down + 9 / up)];
  return {
    time: down + up,
    down,
    at: (t) => (t < down ? quintic(t / down, down, ...from, ...low) : quintic(Math.min(1, (t - down) / up), up, ...low, ...to)),
  };
}
// The hardest the body falls on the way down, in m/s². Past gravity the floor
// would have to pull.
function fastest(path) {
  let most = 0;
  const h = path.down / 24;
  for (let i = 1; i < 24; i++) most = Math.min(most, (path.at((i + 1) * h) - 2 * path.at(i * h) + path.at((i - 1) * h)) / h ** 2);
  return -most;
}
// Crouch and push off, as quickly as a body can fall into the crouch.
export function windup(from, depth, to) {
  // Legs that let go low, or are bent already, need a deeper crouch.
  depth = Math.max(depth, 0.08 - to[0], 0.02 - from[0]);
  const up = (depth + to[0]) / (0.52 * to[1]),
    // A body that is still being pushed up by the last step loses that push
    // first. Stretched over the whole crouch it would rise instead.
    push = Math.max(0, from[2]),
    fade = 0.2,
    still = [from[0], from[1], from[2] - push];
  for (let down = 0.12; ; down += 0.02) {
    const path = dip(still, depth, to, down, up),
      { at } = path;
    path.at = (t) => at(t) + (t < fade ? 0.5 * push * t * t * (1 - t / fade) ** 3 : 0);
    if (down > 0.7 || fastest(path) < 0.8 * GRAVITY) return path;
  }
}
// Come down and stand up again.
export function touchdown(from, depth, rise = 0.42) {
  // Hips that are low already still need some room to stop in.
  const low = Math.max(depth, 0.04 - from[0]),
    room = low + from[0],
    // A slow one is over before gravity could carry the hips past that room.
    down = Math.min(room / (0.5 * Math.max(0.1, -from[1])), 2.2 * Math.sqrt(room / GRAVITY));
  return dip(from, low, [0, 0, 0], Math.max(0.05, down), rise);
}
// Down and up again without a rest, as in hopping.
export function rebound(from, to, time) {
  return { time, down: time / 2, at: (t) => quintic(Math.min(1, t / time), time, ...from, ...to) };
}
// The time for a rebound that sinks by `depth` when it comes down and goes up
// at `speed`.
export function sinks(depth, speed) {
  const a = GRAVITY / 32,
    b = (5 / 16) * speed;
  return (Math.sqrt(b * b + 4 * a * depth) - b) / (2 * a);
}
// The lowest point of a path.
export function deepest(path) {
  let low = 0;
  for (let i = 1; i < 16; i++) low = Math.min(low, path.at((i * path.time) / 16));
  return low;
}
// Thrown up from `from` until the hips are back at the height `land`.
export function ballistic([height, speed], land) {
  const time = (speed + Math.sqrt(Math.max(0, speed ** 2 + 2 * GRAVITY * (height - land)))) / GRAVITY;
  return { time, speed: speed - GRAVITY * time, at: (t) => height + speed * t - 0.5 * GRAVITY * t * t };
}
// A share that starts and ends `quick` times faster than it would evenly and
// takes its time in between.
export function glide(u, quick) {
  u = clamp(u, 0, 1);
  if (quick <= 1) return u;
  const ease = Math.min(0.1, 0.4 / quick),
    end = Math.exp(-1 / ease),
    edge = ((quick - 1) * ease) / (1 - 2 * ease);
  return u * (1 - 2 * edge * (1 - end)) + edge * (1 - Math.exp(-u / ease) + Math.exp((u - 1) / ease) - end);
}
