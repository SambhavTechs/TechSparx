import { clamp } from './curves.js';

// Rolls a sole over the floor without slipping. Give it the outline seen from
// the side as [forward, up] points in metres, relative to the pivot the segment
// hangs from. The result tells where the pivot is for a pitch angle.
//
// H(a) is the height of the pivot when the lowest point touches the floor. A
// body that rolls without slipping moves its pivot by -H for each radian, so
// one integral places it. Smoothing H over a few degrees rounds the corners of
// a polygonal sole, otherwise the knee would jerk at every corner.
const N = 360,
  STEP = Math.PI / N;

export function rocker(points, round = 7) {
  const raw = new Float64Array(N + 1),
    high = new Float64Array(N + 1),
    slope = new Float64Array(N + 1),
    along = new Float64Array(N + 1);
  const at = (i) => -Math.PI / 2 + i * STEP;
  for (let i = 0; i <= N; i++) {
    const s = Math.sin(at(i)),
      c = Math.cos(at(i));
    let low = Infinity;
    for (const [z, y] of points) low = Math.min(low, y * c + z * s);
    raw[i] = -low;
  }
  const flat = N / 2;
  for (let i = 0; i <= N; i++) {
    // The window closes at zero so that a flat foot rests exactly on the floor.
    const wide = Math.min(round, Math.abs(i - flat) * 0.7);
    let sum = 0,
      total = 0;
    for (let k = -Math.floor(wide); k <= wide; k++) {
      const w = 1 - Math.abs(k) / (wide + 1);
      sum += w * raw[clamp(i + k, 0, N)];
      total += w;
    }
    high[i] = sum / total;
  }
  for (let i = 0; i <= N; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(N, i + 1);
    slope[i] = (high[b] - high[a]) / ((b - a) * STEP);
  }
  for (let i = flat + 1; i <= N; i++) along[i] = along[i - 1] - ((high[i] + high[i - 1]) / 2) * STEP;
  for (let i = flat - 1; i >= 0; i--) along[i] = along[i + 1] + ((high[i] + high[i + 1]) / 2) * STEP;
  // Pitch in radians, toes up positive. Writes the pivot's travel and height.
  return (pitch, out) => {
    const x = clamp((pitch + Math.PI / 2) / STEP, 0, N - 1e-6),
      i = Math.floor(x),
      t = x - i,
      a = 1 - t;
    const mix = (p, q, dp, dq) =>
      a * a * (1 + 2 * t) * p + t * a * a * STEP * dp + t * t * (3 - 2 * t) * q - t * t * a * STEP * dq;
    out.up = mix(high[i], high[i + 1], slope[i], slope[i + 1]);
    out.forward = mix(along[i], along[i + 1], -high[i], -high[i + 1]);
    return out;
  };
}
