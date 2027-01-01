import { clamp, lerp, smooth, through } from './curves.js';

// Human gait as a function of speed. Everything here is measured on, or scaled
// to, a hip-to-floor leg length of 0.93 m. Another leg uses dynamic similarity:
// the same v / sqrt(g * leg), lengths in proportion to the leg and time in
// proportion to its square root. A tall and a short runner then move
// differently at the same speed, the way people do.
export const GRAVITY = 9.81;
export const REFERENCE_LEG = 0.93;

const WALK = [0.4, 0.8, 1.3, 1.8, 2.3];
const RUN = [1.6, 2.5, 3.5, 4.5, 5.2, 7.3];
const w = (...y) => through(WALK, y);
const r = (...y) => through(RUN, y);

// Angles in degrees, lengths in metres, cadence in strides per second (one
// stride is two steps). [M] marks a measured value, the rest is fitted to keep
// the measured joint angles. See references/gait.md for the studies.
export const walk = {
  cadence: (s) => 0.8 * Math.sqrt(Math.max(0.72, s)), // [M] cadence grows with the root of speed
  duty: w(0.67, 0.645, 0.62, 0.595, 0.57), // [M] 62% stance at a comfortable speed
  reach: w(0.35, 0.35, 0.345, 0.34, 0.34), // share of the stance travel ahead of the hip
  width: w(0.145, 0.135, 0.122, 0.112, 0.105),
  hipHeight: w(0.982, 0.977, 0.968, 0.957, 0.944), // share of standing hip height
  bounce: w(0.004, 0.011, 0.019, 0.023, 0.022), // half of the rise and fall
  sway: w(0.042, 0.039, 0.032, 0.026, 0.02),
  kneePeak: w(50, 57, 62, 66, 69), // [M] 60 at a comfortable speed
  kneeAt: () => 0.34,
  thighPeak: w(16, 21, 26, 30, 33), // [M] from the vertical
  thighAt: () => 0.82, // late, so the thigh rises and settles without a jerk
  landPitch: w(9, 15, 20, 22, 21), // toes up at heel strike
  offPitch: w(38, 54, 64, 67, 68), // heel up at toe-off
  flatAt: () => 0.16,
  riseAt: w(0.62, 0.56, 0.5, 0.46, 0.43),
  rise: () => 2, // how late the heel rises within that window
  pelvisYaw: w(1.5, 3, 4.5, 6, 7), // [M] half range
  pelvisYawAt: () => 0,
  pelvisList: w(1.5, 2.8, 4, 4.5, 5),
  pelvisTilt: w(1, 2, 3, 4, 5),
  lean: w(0.5, 1.2, 2.5, 4, 5.5),
  chestYaw: w(1.5, 2.6, 4, 5.5, 7),
  shoulder: w(-1, -3, -5, -7, -9), // centre of the swing, extension negative
  shoulderSwing: w(6, 11, 15, 19, 22), // [M] total range 25-30
  abduct: w(8, 8, 8, 9, 10),
  elbow: w(14, 17, 21, 28, 40),
  elbowSwing: w(3, 5, 7.5, 9, 11), // [M] total range 14-17
  inward: w(6, 6, 8, 12, 17),
};
export const run = {
  cadence: r(1.29, 1.347, 1.428, 1.529, 1.62, 1.967), // [M]
  duty: r(0.44, 0.385, 0.348, 0.312, 0.295, 0.26), // [M]
  reach: r(0.34, 0.31, 0.285, 0.285, 0.29, 0.31),
  width: r(0.105, 0.103, 0.1, 0.092, 0.087, 0.08), // [M] stride width 0.10-0.08
  hipHeight: r(0.937, 0.932, 0.926, 0.919, 0.914, 0.9),
  bounce: () => 0, // follows from gravity, see flight()
  sway: r(0.017, 0.013, 0.009, 0.007, 0.006, 0.005),
  kneePeak: r(78, 93.5, 108.7, 119.1, 121, 122), // [M]
  kneeAt: () => 0.48,
  thighPeak: r(29, 35, 43, 51, 54, 60), // [M] hip flexion less the tilt of our pelvis, about 8
  thighAt: () => 0.77, // [M] late enough for the thigh to follow a sine, as it does in runners
  landPitch: r(9, 9, 7, 4, 1, -7),
  offPitch: r(60, 65, 69, 72, 73, 75),
  flatAt: () => 0.17,
  riseAt: r(0.36, 0.32, 0.28, 0.25, 0.23, 0.18),
  rise: () => 1.9,
  pelvisYaw: r(6, 6.8, 7.9, 8.6, 9, 10), // [M] half of 14-17
  pelvisYawAt: () => -0.05,
  pelvisList: r(4.5, 5, 5.5, 6, 6, 6),
  pelvisTilt: r(5, 6.5, 8, 9, 10, 12),
  lean: r(4.5, 6, 8, 10, 11, 14),
  chestYaw: r(7, 9, 11, 12.5, 13, 14),
  shoulder: r(-12, -15, -17, -18, -18, -14),
  shoulderSwing: r(18, 23, 28, 33, 37, 48),
  abduct: r(11, 12, 13, 14, 14, 14),
  elbow: r(72, 86, 92, 95, 95, 92),
  elbowSwing: r(9, 10, 13, 16, 18, 25),
  inward: r(18, 22, 24, 24, 23, 18),
};
const KEYS = Object.keys(walk);

// Going backwards or sideways is a different movement. Ratios are relative to
// forward travel at the same speed. Backward values are from Arata's matched
// speed comparison: stride 2.50 vs 3.60 m, stance 31 vs 27%, knee 83 vs 119 deg.
export const DIRECTIONS = Object.freeze({
  back: { topSpeed: 0.7, cadence: 1.5, slowCadence: 1.4, duty: 0.04, knee: 0.7 },
  side: { topSpeed: 0.75, cadence: 1.34, slowCadence: 1.36, duty: 0.03, knee: 0.74 },
});

// Speed at which half of the movement is a run. Froude number 0.45.
export const TRANSITION = [1.75, 2.35];
export const runShare = (s) => smooth((s - TRANSITION[0]) / (TRANSITION[1] - TRANSITION[0]));

// `forward` is the cosine between travel and the pelvis. +1 forward, 0 sideways
// and -1 backward. The three weights always add up to one.
export function gaitAt(speed, leg = REFERENCE_LEG, forward = 1, out = {}) {
  const scale = leg / REFERENCE_LEG,
    time = Math.sqrt(scale),
    s = Math.max(0, (speed * time) / scale),
    mix = runShare(s);
  for (const key of KEYS) out[key] = lerp(walk[key](s), run[key](s), mix);
  const back = forward < 0 ? forward * forward : 0,
    side = 1 - forward * forward,
    fast = smooth((s - 0.4) / 1.6);
  const turnover =
    1 +
    back * (lerp(DIRECTIONS.back.slowCadence, DIRECTIONS.back.cadence, fast) - 1) +
    side * (lerp(DIRECTIONS.side.slowCadence, DIRECTIONS.side.cadence, fast) - 1);
  out.cadence *= turnover;
  out.duty += back * DIRECTIONS.back.duty + side * DIRECTIONS.side.duty;
  out.kneePeak *= 1 - back * (1 - DIRECTIONS.back.knee) - side * (1 - DIRECTIONS.side.knee);
  out.reach = lerp(lerp(out.reach, lerp(0.63, 0.45, mix), back), 0.47, side);
  out.flatAt = lerp(out.flatAt, lerp(0.36, 0.34, mix), back);
  // Walking backwards is close to forward walking played in reverse: the toes
  // land first and the heel leaves last. Sideways steps land on the ball.
  out.landPitch = lerp(lerp(out.landPitch, lerp(-40, -20, mix), back), -5, side);
  out.offPitch = lerp(lerp(out.offPitch, lerp(-16, 18, mix), back), lerp(22, 34, mix), side);
  out.width += side * lerp(0.07, 0.03, mix);
  out.hipHeight -= side * 0.02 + back * 0.022;
  out.lean = lerp(lerp(out.lean, lerp(2, 5, mix), back), lerp(2, 6, mix), side);
  out.shoulderSwing *= 1 - 0.4 * back - 0.35 * side;
  out.shoulder *= 1 - 0.4 * back - 0.3 * side;
  out.pelvisYaw *= 1 - 0.4 * back - 0.45 * side;
  out.chestYaw *= 1 - 0.35 * back - 0.45 * side;
  out.forward = Math.max(0, forward) ** 2;
  out.back = back;
  out.walkBounce = (1 - mix) * walk.bounce(s) * (1 - 0.45 * (back + side));
  out.run = mix;
  out.cadence /= time;
  for (const key of ['width', 'sway', 'walkBounce']) out[key] *= scale;
  out.stride = speed / out.cadence;
  return out;
}

// Height of a running body around its mean, in metres. In the air it is a
// projectile. On the ground the leg pushes like a spring: nothing at touchdown,
// most in the middle, nothing at take-off, and in total exactly as much as
// gravity takes away over the whole step. `phase` is the cycle of the left leg,
// which stands from 0 to `duty`.
export function flight(phase, duty, cadence) {
  const step = 1 / (2 * cadence),
    c = Math.min(0.97, 2 * duty),
    on = c * step,
    air = step - on,
    peak = Math.PI / (2 * c), // in body weights
    k = on / Math.PI,
    q = (2 * phase - Math.floor(2 * phase)) * step;
  const mean =
    (GRAVITY / step) *
    ((-air * on * on) / 4 - on ** 3 / 6 + peak * ((k * on * on) / 2 - (2 * k * k * on) / Math.PI) + air ** 3 / 12);
  if (q < on) return GRAVITY * (-(air * q) / 2 - (q * q) / 2 + peak * (k * q - k * k * Math.sin(q / k))) - mean;
  const t = q - on;
  return (GRAVITY * t * (air - t)) / 2 - mean;
}
