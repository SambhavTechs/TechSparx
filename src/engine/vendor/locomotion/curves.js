// Small, allocation-free curve helpers shared by the gait table and the solver.
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrap01 = (x) => x - Math.floor(x);
export const wrapAngle = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
export function smooth(t) {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
}

// Monotone cubic through measured points. It never overshoots a measurement,
// so a value between two studied speeds stays between the two results.
export function through(xs, ys) {
  const n = xs.length,
    d = [],
    m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  for (let i = 0; i < n; i++) {
    if (i === 0) m.push(d[0]);
    else if (i === n - 1) m.push(d[n - 2]);
    else m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i],
      t = (x - xs[i]) / h,
      a = 1 - t;
    return (
      a * a * (1 + 2 * t) * ys[i] +
      t * a * a * h * m[i] +
      t * t * (3 - 2 * t) * ys[i + 1] -
      t * t * a * h * m[i + 1]
    );
  };
}

// Quintic from (p0, v0, a0) to (p1, v1, a1) over a span of h, at t in [0, 1].
export function quintic(t, h, p0, v0, a0, p1, v1, a1) {
  const t2 = t * t,
    t3 = t2 * t,
    t4 = t3 * t,
    t5 = t4 * t;
  return (
    p0 * (1 - 10 * t3 + 15 * t4 - 6 * t5) +
    h * v0 * (t - 6 * t3 + 8 * t4 - 3 * t5) +
    h * h * a0 * 0.5 * (t2 - 3 * t3 + 3 * t4 - t5) +
    p1 * (10 * t3 - 15 * t4 + 6 * t5) +
    h * v1 * (-4 * t3 + 7 * t4 - 3 * t5) +
    h * h * a1 * 0.5 * (t3 - 2 * t4 + t5)
  );
}

// The smoothest curve on s in [0, 1] that leaves and arrives with a given value
// and rate, starts out close to a given acceleration, and passes near a few
// points on the way. Smoothest means the least total jerk, which is how people
// move a limb (Flash and Hogan 1985). `via` is a list of
// [s, value, weight, level]. A weight of 0 ignores the point, 1e7 and above
// passes through it. `level` is the same for a zero rate, so the point becomes
// the top of the curve.
const MAX = 3 * 4,
  START = 6; // pull towards the given starting acceleration
const K = new Float64Array(36),
  A = new Float64Array(MAX * MAX),
  B = new Float64Array(MAX);
function energy(h) {
  const h2 = h * h,
    h3 = h2 * h,
    h4 = h3 * h,
    q = 1 / (h4 * h);
  const v = [
    720, 360 * h, 60 * h2, -720, 360 * h, -60 * h2, 192 * h2, 36 * h3, -360 * h, 168 * h2, -24 * h3, 9 * h4,
    -60 * h2, 24 * h3, -3 * h4, 720, -360 * h, 60 * h2, 192 * h2, -36 * h3, 9 * h4,
  ];
  for (let r = 0, n = 0; r < 6; r++) for (let c = r; c < 6; c++) K[r * 6 + c] = K[c * 6 + r] = v[n++] * q;
}
export function smoothest(s, p0, v0, a0, p1, v1, via = []) {
  // Unknowns: value, rate and acceleration at each point, then the acceleration
  // at both ends. Everything else is known and goes to the right-hand side.
  const m = via.length,
    n = 3 * m + 2;
  A.fill(0);
  B.fill(0);
  const known = [p0, v0, p1, v1];
  const slot = (knot, k) => {
    if (knot === 0) return k === 2 ? n - 1 : -1 - k;
    if (knot === m + 1) return k === 2 ? n - 2 : -3 - k;
    return 3 * (knot - 1) + k;
  };
  const at = (knot) => (knot === 0 ? 0 : knot === m + 1 ? 1 : via[knot - 1][0]);
  for (let g = 0; g <= m; g++) {
    energy(at(g + 1) - at(g));
    for (let r = 0; r < 6; r++) {
      const i = slot(g + (r > 2 ? 1 : 0), r % 3);
      if (i < 0) continue;
      for (let c = 0; c < 6; c++) {
        const j = slot(g + (c > 2 ? 1 : 0), c % 3);
        if (j < 0) B[i] -= K[r * 6 + c] * known[-1 - j];
        else A[i * n + j] += K[r * 6 + c];
      }
    }
  }
  for (let k = 0; k < m; k++) {
    A[3 * k * n + 3 * k] += via[k][2];
    B[3 * k] += via[k][2] * via[k][1];
    A[(3 * k + 1) * n + 3 * k + 1] += via[k][3];
  }
  A[n * n - 1] += START;
  B[n - 1] += START * a0;
  // Symmetric and positive definite, so elimination needs no pivoting.
  for (let k = 0; k < n; k++)
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / A[k * n + k];
      if (f === 0) continue;
      for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      B[i] -= f * B[k];
    }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) B[i] -= A[i * n + j] * B[j];
    B[i] /= A[i * n + i];
  }
  let g = 0;
  while (g < m && s > via[g][0]) g++;
  const value = (knot, k) => {
    const i = slot(knot, k);
    return i < 0 ? known[-1 - i] : B[i];
  };
  const from = at(g),
    h = at(g + 1) - from;
  return quintic(
    (s - from) / h, h,
    value(g, 0), value(g, 1), value(g, 2),
    value(g + 1, 0), value(g + 1, 1), value(g + 1, 2),
  );
}

// max(0, x) with a rounded corner of the given width.
export function softPlus(x, width) {
  if (x <= -width) return 0;
  if (x >= width) return x;
  const t = x + width;
  return (t * t) / (4 * width);
}

// Critically damped follower. State is {x, v}. Stable for any dt.
export function follow(state, target, dt, tau) {
  const w = 1 / tau,
    e = Math.exp(-w * dt),
    d = state.x - target,
    c = (state.v + w * d) * dt;
  state.x = target + (d + c) * e;
  state.v = (state.v - w * c) * e;
  return state.x;
}
