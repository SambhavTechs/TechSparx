// Hair and cloth that lag, swing and settle: chains of points on springs (Verlet), stepped at a steady
// 120 times a second whatever the screen is doing, and drawn in between two steps so nothing judders.
// The chains only guide: the graphics card bends thousands of strands and every hem between them.
// Everything lives in number arrays made once per person. A step makes no garbage.

const STEP = 1 / 120, MOST = 6;                    // never more than 6 steps behind, so a slow frame cannot pile up work

// rest: chains x points positions in the space of what they hang from, first point of each chain held.
export function makeChains(chains, points, rest, { stiff = 0.03, damp = 0.965, drop = 1, ball = null, reach = 0.35 } = {}) {
  const n = chains * points, links = new Float32Array(n);
  for (let c = 0; c < chains; c++) for (let k = 1; k < points; k++) {
    const a = (c * points + k) * 3, b = a - 3;
    links[c * points + k] = Math.hypot(rest[a] - rest[b], rest[a + 1] - rest[b + 1], rest[a + 2] - rest[b + 2]);
  }
  let length = 0; for (let k = 1; k < points; k++) length += links[k];
  return {
    chains, points, rest, links, length, stiff, damp, drop, ball, reach: reach * length,
    at: new Float32Array(n * 3), was: new Float32Array(n * 3), shown: new Float32Array(n * 3), goal: new Float32Array(n * 3), off: new Float32Array(n * 3),
    from: new Float64Array(16), to: new Float64Array(16), m: new Float64Array(16), owed: 0, ready: false,
  };
}

function aim(s, m) {
  const { rest, goal } = s;
  for (let i = 0; i < goal.length; i += 3) {
    const x = rest[i], y = rest[i + 1], z = rest[i + 2];
    goal[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    goal[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    goal[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
}

function step(s, unit, wx, wz) {
  const { chains, points, at, was, goal, links, damp, stiff, ball, m } = s;
  // pull of gravity beyond what the resting shape already hangs by: nothing upright, all of it lying down
  const g = 9.8 * unit * STEP * STEP * s.drop, gx = m[4] / unit * g + wx * STEP * STEP, gy = (m[5] / unit - 1) * g, gz = m[6] / unit * g + wz * STEP * STEP;
  let bx = 0, by = 0, bz = 0, br = 0;
  if (ball) { bx = m[0] * ball[0] + m[4] * ball[1] + m[8] * ball[2] + m[12]; by = m[1] * ball[0] + m[5] * ball[1] + m[9] * ball[2] + m[13]; bz = m[2] * ball[0] + m[6] * ball[1] + m[10] * ball[2] + m[14]; br = ball[3] * unit; }
  for (let c = 0; c < chains; c++) {
    const o = c * points * 3;
    for (let a = 0; a < 3; a++) { was[o + a] = at[o + a]; at[o + a] = goal[o + a]; }
    for (let k = 1; k < points; k++) {
      const i = o + k * 3, hold = stiff * (1.6 - k / points);
      for (let a = 0; a < 3; a++) {
        const p = at[i + a], v = (p - was[i + a]) * damp;
        was[i + a] = p;
        const q = p + v + (a === 0 ? gx : a === 1 ? gy : gz);
        at[i + a] = q + (goal[i + a] - q) * hold;
      }
    }
    for (let turn = 0; turn < 2; turn++) for (let k = 1; k < points; k++) {        // strands keep their length
      const i = o + k * 3, j = i - 3, dx = at[i] - at[j], dy = at[i + 1] - at[j + 1], dz = at[i + 2] - at[j + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const pull = (d - links[c * points + k] * unit) / d, share = k === 1 ? 1 : 0.5;
      at[i] -= dx * pull * share; at[i + 1] -= dy * pull * share; at[i + 2] -= dz * pull * share;
      if (k > 1) { at[j] += dx * pull * 0.5; at[j + 1] += dy * pull * 0.5; at[j + 2] += dz * pull * 0.5; }
    }
    if (ball) for (let k = 1; k < points; k++) {                                    // and stay outside the head
      const i = o + k * 3, dx = at[i] - bx, dy = at[i + 1] - by, dz = at[i + 2] - bz, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < br * br && d2 > 1e-9) { const f = br / Math.sqrt(d2); at[i] = bx + dx * f; at[i + 1] = by + dy * f; at[i + 2] = bz + dz * f; }
    }
  }
}

// e: where it hangs from now (a world matrix). out: six Vector3s for the shader: how far the middle (three) and the tips (three) are from rest.
export function swing(s, e, dt, out, wx = 0, wz = 0) {
  const { from, to, m, at, was, shown, goal, off, rest, chains, points } = s, unit = Math.hypot(e[4], e[5], e[6]) || 1;
  if (!s.ready || Math.hypot(e[12] - to[12], e[13] - to[13], e[14] - to[14]) > unit * 0.8 || dt > 0.25) {      // new, or moved in one jump: start at rest
    for (let i = 0; i < 16; i++) from[i] = to[i] = m[i] = e[i];
    aim(s, m); at.set(goal); was.set(goal); s.ready = true; s.owed = 0;
  }
  for (let i = 0; i < 16; i++) { from[i] = to[i]; to[i] = e[i]; }
  s.owed += dt;
  let todo = Math.floor(s.owed / STEP);
  s.owed -= todo * STEP;
  if (todo > MOST) todo = MOST;
  for (let k = 1; k <= todo; k++) {
    const t = k / todo;
    for (let i = 0; i < 16; i++) m[i] = from[i] + (to[i] - from[i]) * t;          // what it hangs from moves smoothly between frames
    aim(s, m);
    step(s, unit, wx * unit, wz * unit);
  }
  // between the last two steps, then back into the space of what it hangs from
  const f = s.owed / STEP;
  for (let i = 0; i < at.length; i++) shown[i] = was[i] + (at[i] - was[i]) * f;
  aim(s, to);
  const a = to[0], b = to[4], c = to[8], d = to[1], g = to[5], h = to[9], k = to[2], l = to[6], n = to[10], det = a * (g * n - h * l) - b * (d * n - h * k) + c * (d * l - g * k) || 1;
  for (let i = 0; i < at.length; i += 3) {
    const x = shown[i] - goal[i], y = shown[i + 1] - goal[i + 1], z = shown[i + 2] - goal[i + 2];
    off[i] = ((g * n - h * l) * x + (c * l - b * n) * y + (b * h - c * g) * z) / det;
    off[i + 1] = ((h * k - d * n) * x + (a * n - c * k) * y + (c * d - a * h) * z) / det;
    off[i + 2] = ((d * l - g * k) * x + (b * k - a * l) * y + (a * g - b * d) * z) / det;
  }
  const middle = (points - 1) >> 1, tip = points - 1;
  for (let w = 0; w < 2; w++) {
    const all = out[w * 3].set(0, 0, 0), across = out[w * 3 + 1].set(0, 0, 0), deep = out[w * 3 + 2].set(0, 0, 0), top = s.reach * (w ? 1 : 0.55);
    for (let q = 0; q < chains; q++) {
      const i = (q * points + (w ? tip : middle)) * 3, x = off[i], y = off[i + 1], z = off[i + 2], far = Math.sqrt(x * x + y * y + z * z), cut = (far > top ? top / far : 1) / chains;
      const turn = (q / chains) * 2 * Math.PI, sin = Math.sin(turn) * 2 * cut, cos = Math.cos(turn) * 2 * cut;
      all.x += x * cut; all.y += y * cut; all.z += z * cut;
      across.x += x * sin; across.y += y * sin; across.z += z * sin;
      deep.x += x * cos; deep.y += y * cos; deep.z += z * cos;
    }
  }
}

// Bends a point by the chains around it. swing() has already boiled those down to three vectors (all round, sideways,
// front to back), so this is a handful of sums for each point: no loop, no angles. along: 0 where it is held, 1 at the tip.
export const SOFT_GLSL = (name) => `
  vec3 ${name}Bend(vec3 at, float along) {
    vec2 d = at.xz / max(length(at.xz), 1e-4);
    return (${name}[0] + ${name}[1] * d.x + ${name}[2] * d.y) * (4.0 * along * (1.0 - along)) + (${name}[3] + ${name}[4] * d.x + ${name}[5] * d.y) * (along * (2.0 * along - 1.0));
  }`;
