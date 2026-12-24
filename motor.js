// Motor: the cars of the open world, modelled the way a body shop would.
//   Shell      one smooth skin from side profile, plan shape and cross-section curves, with shoulder crease and flared arches
//   Cutting    windows, doors, bonnet, lamps, grille and wheel arches are really cut out of that skin along exact curves,
//              then set back, with the thickness of the metal showing in every gap
//   Fittings   see-through glass over a cabin with seats, dashboard, wheel and driver; mirrors, wipers, handles, plates,
//              treaded tyres, spoked rims, brake discs and calipers
//   Alive      wheels roll and steer, brake lamps, indicators and headlamps work, and paint has clear coat, flakes and road dust
// Every design is an original TechSparx one, with no maker's name or badge.

import * as THREE from 'three';

const { PI, hypot, max, min, abs, sin, cos, sign } = Math, TAU = PI * 2;
const clamp = (x, a, b) => min(b, max(a, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// a curve through [t, value] keys that never overshoots
function curve(keys) {
  const n = keys.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (keys[i + 1][0] < t) i++;
    const h = keys[i + 1][0] - keys[i][0], s = (t - keys[i][0]) / h, a = s * s, b = a * s;
    return (2 * b - 3 * a + 1) * keys[i][1] + (b - 2 * a + s) * h * m[i] + (3 * a - 2 * b) * keys[i + 1][1] + (b - a) * h * m[i + 1];
  };
}
const smax = (a, b, r) => { const h = max(r - abs(a - b), 0) / r; return max(a, b) + h * h * r * 0.25; };      // rounded corners where two edges meet
const all = (r, ...d) => d.reduce((a, b) => smax(a, b, r));

/* t runs from the tail (0) to the nose (1); heights are metres above the road.
   top: centre line over bonnet, glass and roof. belt: the edge under the windows. low: the lower edge.
   glass: [windscreen foot, windscreen head, rear glass head, rear glass foot]; doors: shut lines from front to back. */
export const MOTORS = {
  saloon: { L: 4.82, W: 1.87, wr: 0.34, wheels: [0.198, 0.812], tumble: 0.66, caps: [0.42, 3.2, 0.62, 2.5], rim: 'twin', doors: [0.7, 0.49, 0.268], hood: [0.735, 0.965], boot: 0.15, seats: [0.52, 0.375],
    top: [[0, 0.74], [0.012, 0.95], [0.035, 1.07], [0.12, 1.11], [0.175, 1.14], [0.3, 1.37], [0.4, 1.445], [0.48, 1.455], [0.56, 1.435], [0.62, 1.385], [0.745, 1.01], [0.86, 0.925], [0.94, 0.82], [0.98, 0.71], [1, 0.56]],
    belt: [[0, 0.7], [0.03, 0.94], [0.12, 0.985], [0.3, 0.965], [0.6, 0.93], [0.74, 0.905], [0.88, 0.825], [0.95, 0.735], [1, 0.52]], low: [[0, 0.36], [0.03, 0.26], [0.1, 0.2], [0.9, 0.185], [0.97, 0.2], [1, 0.27]],
    glass: [0.742, 0.605, 0.325, 0.18], face: 'wide' },
  hatch: { L: 4.18, W: 1.79, wr: 0.325, wheels: [0.168, 0.8], tumble: 0.7, caps: [0.36, 3.6, 0.58, 2.5], rim: 'five', doors: [0.7, 0.475, 0.235], hood: [0.755, 0.965], seats: [0.53, 0.36], tail: true,
    top: [[0, 0.86], [0.02, 1.1], [0.07, 1.33], [0.105, 1.42], [0.2, 1.46], [0.42, 1.485], [0.54, 1.465], [0.62, 1.4], [0.765, 1.03], [0.87, 0.95], [0.95, 0.83], [0.985, 0.71], [1, 0.57]],
    belt: [[0, 0.78], [0.04, 0.985], [0.2, 0.99], [0.45, 0.955], [0.76, 0.92], [0.9, 0.83], [0.96, 0.74], [1, 0.53]], low: [[0, 0.38], [0.04, 0.27], [0.1, 0.2], [0.9, 0.18], [0.97, 0.2], [1, 0.27]],
    glass: [0.76, 0.605, 0, 0], face: 'smile' },
  cruiser: { L: 4.74, W: 1.94, wr: 0.385, wheels: [0.183, 0.808], tumble: 0.71, caps: [0.36, 4, 0.55, 2.9], rim: 'multi', doors: [0.7, 0.485, 0.25], hood: [0.75, 0.968], seats: [0.53, 0.36], step: 0.26, tail: true, clad: true, rails: true,
    top: [[0, 1.0], [0.02, 1.26], [0.06, 1.53], [0.09, 1.61], [0.2, 1.67], [0.42, 1.695], [0.55, 1.68], [0.625, 1.61], [0.765, 1.2], [0.87, 1.125], [0.95, 1.02], [0.985, 0.88], [1, 0.7]],
    belt: [[0, 0.92], [0.04, 1.13], [0.2, 1.145], [0.45, 1.11], [0.76, 1.085], [0.9, 1.01], [0.96, 0.92], [1, 0.64]], low: [[0, 0.46], [0.04, 0.36], [0.1, 0.27], [0.9, 0.25], [0.97, 0.28], [1, 0.36]],
    glass: [0.76, 0.612, 0, 0], face: 'tall' },
  coupe: { L: 4.56, W: 1.92, wr: 0.35, wheels: [0.19, 0.806], tumble: 0.61, caps: [0.46, 2.8, 0.7, 2.3], rim: 'turbine', doors: [0.665, 0.375], hood: [0.7, 0.96], boot: 0.125, seats: [0.46], wing: 0.05,
    top: [[0, 0.7], [0.012, 0.9], [0.03, 1.0], [0.1, 1.045], [0.2, 1.15], [0.32, 1.27], [0.42, 1.305], [0.5, 1.29], [0.57, 1.235], [0.715, 0.915], [0.84, 0.84], [0.93, 0.74], [0.98, 0.62], [1, 0.48]],
    belt: [[0, 0.66], [0.03, 0.88], [0.12, 0.935], [0.25, 0.92], [0.55, 0.84], [0.71, 0.825], [0.86, 0.755], [0.95, 0.65], [1, 0.45]], low: [[0, 0.34], [0.03, 0.23], [0.1, 0.16], [0.9, 0.14], [0.97, 0.15], [1, 0.2]],
    glass: [0.71, 0.555, 0.33, 0.125], face: 'keen' },
  meteor: { L: 4.52, W: 2.02, wr: 0.36, wheels: [0.185, 0.8], tumble: 0.55, caps: [0.5, 2.8, 0.85, 2.2], rim: 'turbine', doors: [0.69, 0.445], hood: [0.77, 0.95], boot: 0.1, seats: [0.545], wing: 0.17, scoop: true,
    top: [[0, 0.68], [0.012, 0.86], [0.04, 0.95], [0.15, 1.0], [0.3, 1.09], [0.42, 1.165], [0.5, 1.18], [0.57, 1.155], [0.65, 1.08], [0.785, 0.88], [0.87, 0.82], [0.94, 0.69], [0.985, 0.54], [1, 0.42]],
    belt: [[0, 0.64], [0.03, 0.84], [0.15, 0.9], [0.3, 0.88], [0.55, 0.79], [0.7, 0.8], [0.8, 0.815], [0.87, 0.77], [0.95, 0.6], [1, 0.38]], low: [[0, 0.32], [0.03, 0.2], [0.1, 0.13], [0.9, 0.11], [0.97, 0.12], [1, 0.16]],
    glass: [0.785, 0.61, 0.36, 0.15], face: 'keen' },
  van: { L: 5.3, W: 2.02, wr: 0.36, wheels: [0.2, 0.832], tumble: 0.86, caps: [0.2, 6, 0.55, 2.9], rim: 'steel', doors: [0.785, 0.6], hood: [0.862, 0.975], seats: [0.67], step: 0.5, cargo: 0.6, tail: true, clad: true,
    top: [[0, 1.5], [0.008, 1.95], [0.03, 2.08], [0.2, 2.14], [0.5, 2.15], [0.65, 2.11], [0.72, 2.0], [0.868, 1.27], [0.93, 1.14], [0.975, 0.98], [1, 0.72]],
    belt: [[0, 1.05], [0.04, 1.14], [0.4, 1.15], [0.8, 1.13], [0.88, 1.09], [0.95, 0.95], [1, 0.66]], low: [[0, 0.42], [0.04, 0.32], [0.1, 0.24], [0.9, 0.22], [0.97, 0.25], [1, 0.33]],
    glass: [0.866, 0.705, 0, 0], face: 'tall' },
  hauler: { L: 5.4, W: 2.0, wr: 0.41, wheels: [0.2, 0.822], tumble: 0.74, caps: [0.16, 5, 0.5, 3], rim: 'five', doors: [0.72, 0.555, 0.405], hood: [0.765, 0.97], seats: [0.585, 0.45], step: 0.32, bed: [0.03, 0.352], clad: true, tail: true,
    top: [[0, 1.05], [0.006, 1.22], [0.02, 1.26], [0.352, 1.29], [0.366, 1.55], [0.385, 1.77], [0.42, 1.825], [0.5, 1.845], [0.58, 1.825], [0.645, 1.74], [0.775, 1.32], [0.87, 1.24], [0.95, 1.12], [0.985, 0.96], [1, 0.76]],
    belt: [[0, 1.0], [0.02, 1.2], [0.36, 1.23], [0.5, 1.215], [0.77, 1.19], [0.9, 1.11], [0.96, 1.0], [1, 0.7]], low: [[0, 0.56], [0.04, 0.44], [0.1, 0.33], [0.9, 0.3], [0.97, 0.33], [1, 0.42]],
    glass: [0.77, 0.63, 0, 0], face: 'tall' },
};

//            r, g, b, roughness, metalness, coat, what it does (1 headlamp, 2 tail, 3 brake, 4 left and 5 right indicator, 7 driver, 8 a dimly lit dial)
const LOOK = {
  paint: [1, 1, 1, 0.34, 0.3, 1, 0], gap: [0.004, 0.004, 0.005, 0.95, 0, 0, 0], black: [0.012, 0.012, 0.014, 0.14, 0, 0, 0], rubber: [0.014, 0.014, 0.015, 0.75, 0, 0, 0], clad: [0.03, 0.03, 0.032, 0.7, 0, 0, 0],
  glass: [0.012, 0.017, 0.02, 0.04, 0.1, 0, 0], lens: [0.5, 0.52, 0.55, 0.05, 0, 0, 0], chrome: [0.72, 0.73, 0.75, 0.13, 1, 0, 0], alloy: [0.42, 0.43, 0.45, 0.27, 0.95, 0, 0], gun: [0.07, 0.072, 0.078, 0.32, 0.9, 0, 0], well: [0.008, 0.008, 0.009, 1, 0, 0, 0],
  tyre: [0.017, 0.017, 0.018, 0.9, 0, 0, 0], disc: [0.3, 0.29, 0.28, 0.32, 1, 0, 0], caliper: [0.35, 0.02, 0.015, 0.4, 0.1, 0, 0], housing: [0.09, 0.095, 0.1, 0.22, 0.8, 0, 0], lamp: [0.6, 0.64, 0.7, 0.06, 0.2, 0, 9], day: [0.8, 0.85, 0.9, 0.2, 0, 0, 1],
  tail: [0.2, 0.006, 0.006, 0.12, 0, 0, 2], stop: [0.36, 0.01, 0.008, 0.12, 0, 0, 3], left: [0.3, 0.07, 0.01, 0.15, 0, 0, 4], right: [0.3, 0.07, 0.01, 0.15, 0, 0, 5], back: [0.6, 0.6, 0.62, 0.12, 0, 0, 0],
  cabin: [0.03, 0.029, 0.028, 0.85, 0, 0, 0], seat: [0.055, 0.047, 0.04, 0.8, 0, 0, 0], light: [0.2, 0.19, 0.175, 0.9, 0, 0, 0], dial: [0.012, 0.03, 0.045, 0.3, 0, 0, 8], plate: [0.72, 0.72, 0.68, 0.45, 0, 0, 0], ink: [0.02, 0.05, 0.14, 0.5, 0, 0, 0],
  skin: [0.42, 0.24, 0.16, 0.6, 0, 0, 7], hair: [0.025, 0.017, 0.012, 0.7, 0, 0, 7], shirt: [0.12, 0.16, 0.22, 0.9, 0, 0, 7],
};

/* ---------------------------------------------------------------- building one */

// fine: how dense the skin is. 1 is the showroom version, 0.2 the one seen from far away (which also skips the small fittings).
export function buildMotor(id, fine = 1) { const work = motorSteps(id, fine); for (;;) { const { done, value } = work.next(); if (done) return value; } }
// the same work in small steps, so it can be spread over many frames
export function* motorSteps(id, fine = 1) {
  const s = MOTORS[id], { L, W, wr } = s, H = W / 2, far = fine < 0.3, tiny = fine < 0.05, X = (t) => (t - 0.5) * L, T = (x) => x / L + 0.5;
  const top = curve(s.top), belt = curve(s.belt), low = curve(s.low), [cr, nr, cf, nf] = s.caps, ra = wr + 0.05, axle = s.wheels.map(X), peak = max(...s.top.map((k) => k[1]));
  const P = [], N = [], F = [], M = [];                        // points, normals, triangles and what each triangle is made of
  const inner = new Map();
  const vert = (x, y, z, a, b, c) => { P.push(x, y, z); N.push(a, b, c); return P.length / 3 - 1; };

  /* ---- the skin */
  const plan = (x) => {                                        // half width from above, rounded at nose and tail
    const q = x > L / 2 - cf ? (x - L / 2 + cf) / cf : 0, p = x < -L / 2 + cr ? (-L / 2 + cr - x) / cr : 0, body = H * (0.965 + 0.035 * cos((x / L) * 3.4));
    return body * (q > 0 ? (1 - min(1, q) ** nf) ** (1 / nf) : p > 0 ? (1 - min(1, p) ** nr) ** (1 / nr) : 1);
  };
  const rail = (t, w) => { const g = clamp((top(t) - belt(t)) / (peak - belt(t)), 0, 1); return w * lerp(0.85, s.tumble, smooth(0.05, 0.95, g)); };
  function section(x) {
    const t = T(x), w = plan(x), lo = low(t), be = belt(t), to = top(t), h = be - lo, g = to - be, R = rail(t, w);
    return [[0.72 * w, lo + 0.015], [0.9 * w, lo], [0.965 * w, lo + 0.1 * h], [0.985 * w, lo + 0.32 * h], [w, lo + 0.58 * h], [0.995 * w, lo + 0.8 * h], [0.962 * w, be - 0.035], [0.905 * w, be + 0.004], [lerp(0.905 * w, R, 0.4), be + 0.45 * g], [R * 1.035, be + 0.86 * g], [R * 0.93, to - 0.012 - 0.03 * min(1, g)], [R * 0.62, to - 0.002], [R * 0.3, to + 0.006], [0, to + 0.01]];
  }
  const crease = curve([[0, belt(0.05) - 0.1], [0.2, belt(0.2) - 0.075], [0.5, belt(0.5) - 0.1], [0.85, belt(0.85) - 0.085], [1, belt(0.95) - 0.1]]);
  const press = (x, y, z) => {                                 // the pressings: shoulder crease, scooped door, flared arches
    const t = T(x), be = belt(t), lo = low(t), k = smooth(0.3, 0.7, z / H) * smooth(L / 2, L / 2 - 0.5, abs(x)); if (k <= 0) return z;
    const c = y - crease(t); let o = c > 0 ? -0.2 * c * smooth(0.16, 0.02, c) : 0.05 * c * smooth(-0.14, 0, c);
    const v = (y - lo) / (be - lo), mid = smooth(axle[0] + ra, axle[0] + ra + 0.5, x) * smooth(axle[1] - ra, axle[1] - ra - 0.5, x);
    o -= 0.03 * mid * smooth(0.08, 0.34, v) * smooth(0.62, 0.36, v); o += 0.014 * mid * smooth(0.12, 0, v);
    for (const a of axle) { const d = hypot(x - a, y - wr) - ra; o += (s.clad ? 0.034 : 0.024) * Math.exp(-((max(0, d) / 0.085) ** 2)) * smooth(be - 0.02, be - 0.2, y); }
    return z + o * k;
  };
  const cols = Math.round(26 + 244 * fine), per = tiny ? 1 : Math.max(2, Math.round(11 * fine)), stations = [];
  const nEnd = Math.round(cols * 0.27), nMid = cols - nEnd * 2;
  for (let i = 0; i <= nEnd; i++) { const a = (i / nEnd) * PI / 2; stations.push(-L / 2 + cr - cr * cos(a) ** (2 / nr)); }
  for (let i = 1; i < nMid; i++) stations.push(lerp(-L / 2 + cr, L / 2 - cf, i / nMid));
  for (let i = 0; i <= nEnd; i++) { const a = (i / nEnd) * PI / 2; stations.push(L / 2 - cf + cf * sin(a) ** (2 / nf)); }
  const rows = [];
  for (const x of stations) {
    const c = section(x), n = c.length, k = [[0.4 * c[0][0], c[0][1] + 0.01], ...c, [-c[n - 2][0], c[n - 2][1]]], row = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < per || (i === n - 2 && j === per); j++) {
      const u = j / per, a = (1 - u) ** 3 / 6, b = (3 * u ** 3 - 6 * u * u + 4) / 6, d = (-3 * u ** 3 + 3 * u * u + 3 * u + 1) / 6, e = u ** 3 / 6, q = [0, 1].map((o) => a * k[i][o] + b * k[i + 1][o] + d * k[i + 2][o] + e * k[i + 3][o]);
      row.push([x, q[1], i === n - 2 && j === per ? 0 : max(0, press(x, q[1], q[0]))]);
    }
    rows.push(row);
  }
  const R = rows.length, C = rows[0].length;
  for (const row of rows) for (const p of row) vert(...p, 0, 0, 0);
  { const tri = (a, b, c) => { F.push([a, b, c]); M.push('paint'); };
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { const a = i * C + j, b = a + C; tri(a, b, a + 1); tri(b, b + 1, a + 1); }
    for (const [a, b, c] of F) { const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a, b, c].flatMap((i) => P.slice(i * 3, i * 3 + 3)), ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az, n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (const i of [a, b, c]) for (let o = 0; o < 3; o++) N[i * 3 + o] += n[o]; }
    for (let i = 0; i < R * C; i++) { if (P[i * 3 + 2] < 1e-4) N[i * 3 + 2] = 0; const l = hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let o = 0; o < 3; o++) N[i * 3 + o] /= l; } }
  yield; const skin = F.map((f) => f.slice());                        // the uncut skin, for finding places on it

  /* ---- cutting */
  // everything made of one of `from` that lies where d < 0 becomes `into`
  function cut(from, into, d) {
    const D = new Map(), at = (i) => { let v = D.get(i); if (v === undefined) { v = d(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); if (abs(v) < 1e-5) v = 1e-5; D.set(i, v); } return v; }, edge = new Map();
    const between = (a, b) => { const key = a < b ? a * 1e7 + b : b * 1e7 + a; let i = edge.get(key); if (i !== undefined) return i; const u = at(a) / (at(a) - at(b)), q = [0, 1, 2].map((o) => lerp(P[a * 3 + o], P[b * 3 + o], u)), n = [0, 1, 2].map((o) => lerp(N[a * 3 + o], N[b * 3 + o], u)), l = hypot(...n) || 1; i = vert(...q, n[0] / l, n[1] / l, n[2] / l); edge.set(key, i); return i; };
    for (let f = 0, count = F.length; f < count; f++) {
      if (!from.includes(M[f])) continue;
      const [a, b, c] = F[f], ia = at(a) < 0, ib = at(b) < 0, ic = at(c) < 0, k = ia + ib + ic; if (!k) continue;
      const was = M[f]; if (k === 3) { M[f] = into; continue; }
      const odd = k === 1 ? (ia ? 0 : ib ? 1 : 2) : (!ia ? 0 : !ib ? 1 : 2), p = F[f][odd], q = F[f][(odd + 1) % 3], r = F[f][(odd + 2) % 3], pq = between(p, q), pr = between(p, r), one = k === 1 ? into : was, two = k === 1 ? was : into;
      F[f] = [p, pq, pr]; M[f] = one; F.push([pq, q, r], [pq, r, pr]); M.push(two, two);
    }
  }
  // move one material inwards, leaving a wall round its edge
  function sink(name, depth, wall = 'gap', across = null) {
    const edge = new Map(), copy = new Map(), mine = []; F.forEach((f, i) => { if (M[i] === name) mine.push(i); });
    for (const i of mine) for (let k = 0; k < 3; k++) { const a = F[i][k], b = F[i][(k + 1) % 3], back = b * 1e7 + a; if (edge.has(back)) edge.delete(back); else edge.set(a * 1e7 + b, [a, b]); }
    const down = (i) => { let j = copy.get(i); if (j === undefined) { const [nx, ny, nz] = across ?? N.slice(i * 3, i * 3 + 3); j = vert(P[i * 3] - nx * depth, P[i * 3 + 1] - ny * depth, max(0, P[i * 3 + 2] - nz * depth), nx, ny, nz); copy.set(i, j); } return j; };
    for (const [a, b] of edge.values()) {
      if (P[a * 3 + 2] < 1e-3 && P[b * 3 + 2] < 1e-3) continue;
      const c = down(b), d = down(a), u = [0, 1, 2].map((o) => P[b * 3 + o] - P[a * 3 + o]), v = [0, 1, 2].map((o) => P[d * 3 + o] - P[a * 3 + o]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hypot(...n) || 1, q = [a, b, c, d].map((i) => vert(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], n[0] / l, n[1] / l, n[2] / l));
      F.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); M.push(wall, wall);
    }
    for (const i of mine) F[i] = F[i].map(down);
  }
  const drop = (name) => { for (let i = F.length - 1; i >= 0; i--) if (M[i] === name) { F[i] = F.at(-1); M[i] = M.at(-1); F.pop(); M.pop(); } };
  const seam = (d, width = 0.0032) => { if (far) return; for (const m of ['paint', 'clad', 'black']) { cut([m], 'edge_', (...a) => d(...a) - width); cut(['edge_'], m, (...a) => d(...a) + width); for (let i = 0; i < M.length; i++) if (M[i] === 'edge_') M[i] = 'groove'; } };
  const cladTop = (x) => low(T(x)) + (s.clad ? 0.13 : 0);

  // wheel arches first
  for (const a of axle) cut(['paint'], 'hole', (x, y, z) => max(hypot(x - a, y - wr) - ra, 0.42 * W / 2 - z));
  yield; sink('hole', 0.1, 'well', [0, 0, 1]); drop('hole');

  /* ---- glass */
  const railY = (x) => { const t = T(x), b = belt(t); return b + 0.83 * (top(t) - b); }, slope = (f, x) => (f(x + 0.02) - f(x - 0.02)) / 0.04;
  const [foot, head, rearHead, rearFoot] = s.glass.map(X), bt = (x) => belt(T(x)), B0 = X(s.doors[1]), last = X(s.doors.at(-1)), aLean = 0.12;
  const over = (x, y) => (y - railY(x)) / hypot(1, slope(railY, x)), under = (x, y) => (bt(x) + 0.028 - y);
  const front = foot - (s.kind === 'van' ? 0.2 : 0.17), behind = s.cargo ? B0 + 0.03 : s.bed ? X(s.bed[1]) + 0.13 : rearFoot > -L / 2 + 0.1 ? rearFoot + 0.2 : -L / 2 + (id === 'cruiser' ? 0.34 : 0.4);
  const lean = s.bed || s.cargo ? 0 : 0.75, dlo = (x, y, z) => all(0.05, over(x, y) + 0.012, under(x, y), x - front, (behind + (y - bt(x)) * lean) - x, 0.35 * H - z);
  yield; cut(['paint'], 'black', (x, y, z) => dlo(x, y, z) - 0.02);
  const posts = s.cargo ? [] : s.doors.slice(1).map(X);         // pillars between the side windows
  if (s.doors.length > 2) posts.splice(1, 9, X(s.doors[2]) + 0.12); else if (!s.cargo) posts.splice(1);
  const bars = posts.map((x) => (px, y) => abs(px - x - (y - bt(x)) * -0.09) - 0.034);
  yield; cut(['black'], 'window', (x, y, z) => max(dlo(x, y, z) + 0.006, ...bars.map((b) => -b(x, y))));
  const screen = (x, y, z) => { const t = T(x), r = rail(t, plan(x)), k = (z / r) ** 2; return all(0.09, z - (r * 0.985 - 0.045), x - (foot + 0.05 - 0.13 * k), (head + 0.01 - 0.05 * k) - x, bt(x) - y); };
  yield; cut(['paint'], 'black', screen); cut(['black'], 'window', (x, y, z) => max(screen(x, y, z) + 0.032, head - 0.1 - x));
  let rear = null;
  if (rearFoot > -L / 2 + 0.1) rear = (x, y, z) => { const r = rail(T(x), plan(x)), k = (z / r) ** 2; return all(0.09, z - (r * 0.97 - 0.05), x - (rearHead - 0.01 + 0.06 * k), (rearFoot + 0.02 + 0.07 * k) - x, bt(x) - y); };
  else if (s.bed) rear = (x, y, z) => all(0.05, z - 0.62, y - 1.7, 1.35 - y, x - X(0.43), X(0.35) - x);
  else rear = (x, y, z) => all(0.08, z - (rail(T(max(x, -L / 2 + 0.25)), H) - (s.cargo ? 0.1 : 0.07)), y - (top(0.12) - (s.cargo ? 0.3 : 0.17)), belt(0.05) + (s.cargo ? 0.2 : 0.07) - y, x + L / 2 - 0.62);
  yield; cut(['paint'], 'black', rear); cut(['black'], 'window', (x, y, z) => max(rear(x, y, z) + 0.03, x + 0.1));

  /* ---- shut lines */
  yield; if (s.clad) { cut(['paint'], 'clad', (x, y, z) => { let d = y - cladTop(x); for (const a of axle) d = min(d, hypot(x - a, y - wr) - ra - 0.055); return max(d, 0.3 * H - z); }); }
  const lowDoor = (x) => low(T(x)) + (s.clad ? 0.15 : 0.085);
  if (!s.cargo) for (let i = 0; i < s.doors.length - 1; i++) {
    const a = X(s.doors[i]), b = X(s.doors[i + 1]), end = i === s.doors.length - 2;
    seam((x, y, z) => { let d = all(0.09, x - a - (y < bt(x) ? 0.05 * sin((y - lowDoor(x)) * 3.2) - 0.02 : -(y - bt(x)) * 1.2), (b - (y - bt(x)) * (y > bt(x) ? -0.09 * (end ? -4 : 1) : 0.02)) - x, lowDoor(x) - y, over(x, y) - 0.03, 0.4 * H - z); d = smax(d, ra + 0.045 - hypot(x - axle[0], y - wr), 0.06); return smax(d, ra + 0.05 - hypot(x - axle[1], y - wr), 0.06); });
  } else {
    seam((x, y, z) => all(0.08, x - X(0.785) - (y > 1.13 ? -(y - 1.13) * 0.85 : 0), B0 - x, lowDoor(x) - y, y - 1.93, 0.5 * H - z));
    seam((x, y, z) => all(0.05, x - B0 + 0.03, X(0.325) - x, lowDoor(x) - y, y - 1.9, 0.5 * H - z));
  }
  const [h0, h1] = s.hood.map(X);
  yield; seam((x, y, z) => { const w = plan(min(x, L / 2 - cf)); return all(0.14, z - (w * 0.845 - 0.05 * smooth(h0, h1, x)), x - (h1 - 0.42 * (z / w) ** 2 * cf), h0 - 0.02 - x, bt(x) - 0.03 - y); });
  yield; if (s.boot) seam((x, y, z) => all(0.12, z - plan(max(x, -L / 2 + cr)) * 0.78, x - (rearFoot - 0.02), (belt(0.03) - 0.2) - y, x + L / 2 - L * s.boot - 0.35, bt(max(x, -L / 2 + 0.2)) - 0.34 - y));
  yield; if (s.tail) seam((x, y, z) => all(0.1, z - H * (s.bed ? 0.8 : 0.82), 0.62 + (s.cargo ? 0 : 0.1) - y + (s.clad ? 0.05 : 0), y - (s.bed ? 9 : top(0.1) - 0.07), x + L / 2 - 0.2));
  yield; if (s.cargo) seam((x, y, z) => max(z - 0.0001, y - 1.98, x + L / 2 - 0.3, 0.6 - y), 0.004);
  yield; seam((x, y, z) => all(0.06, L / 2 - cf * 0.62 - x, y - (belt(0.93) - 0.12), -y, 0.62 * H - z), 0.0025);                                                                 // bumper corners
  yield; seam((x, y, z) => all(0.06, x + L / 2 - cr * 0.75, y - (belt(0.06) - 0.26), -y, 0.62 * H - z), 0.0025);
  yield; if (!s.cargo) seam((x, y, z) => max(hypot(x - (axle[0] + 0.02), y - (bt(axle[0]) - 0.13)) - 0.075, -9, 0.5 * H - z), 0.0024);                                                // filler flap

  /* ---- lamps and grille, drawn on the nose and tail seen from the front */
  const fb = belt(0.94), nose = top(0.985), FACE = {
    wide: { lamp: (z, y) => all(0.05, y - (fb + 0.005 + (z - 0.7) * 0.13), (fb - 0.105 + (z - 0.7) * 0.06) - y, 0.47 + (fb - y) * 0.5 - z), day: 0.02, grille: (z, y) => all(0.05, z - (0.4 + (y - 0.4) * 0.22), y - (fb - 0.05), 0.4 - y), bars: 5, lower: (z, y) => all(0.05, z - 0.5, y - 0.335, 0.225 - y), vent: (z, y) => all(0.04, z - 0.84, 0.62 - z, y - 0.43, 0.27 - y - (z - 0.62) * 0.1) },
    smile: { lamp: (z, y) => all(0.09, y - (fb + 0.02), (fb - 0.15) - y, 0.5 + (y - fb + 0.15) * 0.3 - z), day: 0.022, grille: (z, y) => all(0.04, z - 0.5, y - (fb - 0.075), fb - 0.13 - y), bars: 0, lower: (z, y) => all(0.07, z - (0.62 - (0.46 - y) * 0.7), y - 0.46, 0.24 - y), vent: null },
    tall: { lamp: (z, y) => all(0.04, y - (fb + 0.012), (fb - 0.13) - y, 0.55 - z), day: 0.018, grille: (z, y) => all(0.05, z - 0.5, y - (fb + 0.01), fb - 0.32 - y), bars: 7, lower: (z, y) => all(0.05, z - 0.6, y - (low(0.97) + 0.24), low(0.97) + 0.09 - y), vent: null },
    keen: { lamp: (z, y) => all(0.035, y - (fb + 0.04 + (z - 0.75) * 0.24), (fb - 0.035 + (z - 0.75) * 0.1) - y, 0.5 + (fb - y) * 1.1 - z), day: 0.014, grille: (z, y) => all(0.06, z - (0.52 - abs(y - 0.33) * 0.7), y - (nose - 0.22), 0.2 - y), bars: 0, lower: null, vent: (z, y) => all(0.05, z - 0.9, 0.62 + (y - 0.2) * 0.35 - z, y - 0.45, 0.19 - y) },
  }[s.face];
  const nosePart = (f) => (x, y, z) => max(f(z, y), L / 2 - cf * 1.02 - x), SK = ['paint', 'clad'];
  yield; cut([...SK, 'groove'], 'housing', nosePart(FACE.lamp));
  if (!far) {
    cut(['housing'], 'day', nosePart((z, y) => FACE.lamp(z, y) + 0.012)); cut(['day'], 'housing', nosePart((z, y) => max(FACE.lamp(z, y) + 0.012 + FACE.day))); cut(['day'], 'housing', nosePart((z, y) => fb - (s.face === 'keen' ? -0.03 : 0.06) - y));
  } else for (let i = 0; i < M.length; i++) if (M[i] === 'housing') M[i] = 'lamp';
  yield; cut(SK, 'black', nosePart((z, y) => FACE.grille(z, y) - 0.014)); cut(['black'], 'mesh', nosePart(FACE.grille));
  yield; if (FACE.lower) cut(SK, 'mesh', nosePart(FACE.lower)); if (FACE.vent) { cut(SK, 'black', nosePart((z, y) => FACE.vent(z, y) - 0.012)); cut(['black'], 'mesh', nosePart(FACE.vent)); }
  const tb = belt(0.045) + (s.cargo ? 0.05 : 0), upright = s.tail && !s.boot, tailLamp = upright ? (s.cargo || s.bed ? (z, y) => all(0.03, H * 0.83 - z, y - (tb + (s.bed ? 0 : 0.42)), tb - 0.36 - y) : (z, y) => all(0.05, 0.5 + (tb - y) * 0.6 - z, y - (tb + 0.05), tb - 0.17 - y)) : s.face === 'keen' ? (z, y) => all(0.03, 0.05 - z - 0.06, y - (tb - 0.045 + z * 0.03), tb - 0.125 + z * 0.012 - y) : (z, y) => all(0.04, 0.42 - (y - tb) * 0.3 - z, y - (tb - 0.01), tb - 0.17 + (z - 0.5) * 0.05 - y);
  const back = (f) => (x, y, z) => max(f(z, y), x + L / 2 - (s.cargo || s.bed ? 0.16 : cr * 0.85));
  yield; cut([...SK, 'groove'], 'tail', back(tailLamp));
  if (!far) {
    cut(['tail'], 'stop', back((z, y) => tailLamp(z, y) + 0.012)); cut(['stop'], 'tail', back((z, y) => tailLamp(z, y) + 0.034));
    cut(['tail'], 'blink', back((z, y) => max(tailLamp(z, y) + 0.036, upright ? y - (tb - (s.cargo ? 0.05 : 0.09)) : z - 0.62, upright ? -9 : 0.5 - z)));
  } else cut(['tail'], 'stop', back((z, y) => tailLamp(z, y) + 0.03));
  yield; cut(SK, 'clad', (x, y, z) => all(0.05, x + L / 2 - 0.3, y - (low(0.04) + (s.clad ? 0.16 : 0.09)), z - 0.72 * H));                                            // diffuser
  const lensOf = far ? [] : F.map((f, i) => i).filter((i) => ['housing', 'day', 'tail', 'stop', 'blink'].includes(M[i])).map((i) => [F[i].slice(), M[i] === 'housing' || M[i] === 'day']);

  // the inside of the bodywork: door cards, pillars and headliner
  if (!far) for (let f = 0, count = F.length; f < count; f++) { if (!['paint', 'black', 'groove'].includes(M[f])) continue; const [a, b, c] = F[f], x = P[a * 3], y = P[a * 3 + 1]; if (x > foot + 0.05 || y < 0.35 || (s.bed && x < X(s.bed[1])) || (s.boot && x < rearFoot)) continue; F.push([a, c, b].map((i) => { let j = inner.get(i); if (j === undefined) { const [nx, ny, nz] = N.slice(i * 3, i * 3 + 3); j = vert(P[i * 3] - nx * 0.024, P[i * 3 + 1] - ny * 0.024, max(0, P[i * 3 + 2] - nz * 0.024), -nx, -ny, -nz); inner.set(i, j); } return j; })); M.push(y > belt(T(x)) - 0.02 ? 'light' : 'cabin'); }
  yield; sink('groove', 0.014); sink('window', 0.006, 'rubber'); sink('housing', 0.05, 'housing'); sink('day', 0.018, 'housing'); sink('mesh', far ? 0.02 : 0.06, 'black');
  if (!far) { sink('tail', 0.022, 'tail'); sink('blink', 0.014, 'tail'); }

  /* ---- finding a place on the skin */
  const grids = [null, null, null], hit = (axis, a, b, from = 1, strict = false) => {                      // look along an axis at the skin: axis 0 → (y, z), 1 → (x, z), 2 → (x, y)
    const [u, v] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1]; let best = null;
    if (!grids[axis]) { const g = grids[axis] = new Map(); for (const t of skin) { const q = t.map((i) => P[i * 3 + u]), w = t.map((i) => P[i * 3 + v]); for (let a_ = Math.floor(min(...q) / 0.08); a_ <= Math.floor(max(...q) / 0.08); a_++) for (let b_ = Math.floor(min(...w) / 0.08); b_ <= Math.floor(max(...w) / 0.08); b_++) { const key = a_ * 1000 + b_; if (g.has(key)) g.get(key).push(t); else g.set(key, [t]); } } }
    for (const [i, j, k] of grids[axis].get(Math.floor(a / 0.08) * 1000 + Math.floor(b / 0.08)) ?? []) {
      const x1 = P[i * 3 + u], y1 = P[i * 3 + v], x2 = P[j * 3 + u], y2 = P[j * 3 + v], x3 = P[k * 3 + u], y3 = P[k * 3 + v], den = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3); if (abs(den) < 1e-12) continue;
      const p = ((y2 - y3) * (a - x3) + (x3 - x2) * (b - y3)) / den, q = ((y3 - y1) * (a - x3) + (x1 - x3) * (b - y3)) / den, r = 1 - p - q; if (p < -1e-6 || q < -1e-6 || r < -1e-6) continue;
      const d = p * P[i * 3 + axis] + q * P[j * 3 + axis] + r * P[k * 3 + axis]; if (axis === 0 && d * from < 0) continue; if (best === null || d * from > best * from) best = d;
    }
    return best ?? (strict ? null : axis === 0 ? from * (L / 2 - 0.1) : axis === 1 ? 1 : H);
  };

  /* ---- fittings: ready-made shapes, on this side only (mirror = true gives the other side too) */
  const few = (n) => (fine < 0.6 ? Math.max(3, Math.round(n * 0.5)) : n);
  const both = [], once = [];                                  // [geometry, material, wheel]
  const mt = new THREE.Matrix4(), eu = new THREE.Euler();
  const put = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, list = both, wheel = null) => { g.applyMatrix4(mt.makeRotationFromEuler(eu.set(rx, ry, rz)).setPosition(x, y, z)); list.push([g, m, wheel]); };
  const rbox = (w, h, d, r = 0.02, seg = far || fine < 0.6 ? 1 : 3) => {     // a box with rounded edges
    const g = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), e = [w / 2 - r, h / 2 - r, d / 2 - r], size = [w, h, d];
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = v.toArray().map((q, o) => { const k = Math.round((q / size[o] + 0.5) * (seg * 2 + 1)); return k <= seg ? -e[o] - r * (1 - k / seg) : e[o] + r * (1 - (seg * 2 + 1 - k) / seg); }); c.set(...a.map((q, o) => clamp(q, -e[o], e[o]))); v.set(...a).sub(c); if (v.lengthSq() < 1e-12) v.set(0, 1, 0); v.normalize(); n.setXYZ(i, v.x, v.y, v.z); p.setXYZ(i, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r); }
    return g;
  };
  const rod = (a, b, r, n = 8) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), g = new THREE.CylinderGeometry(r, r, D.length(), n); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.clone().normalize())); return g.translate(A.x + D.x / 2, A.y + D.y / 2, A.z + D.z / 2); };
  const tube = (pts, r, n = 40, k = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), few(n), r, few(k));

  // underside, wheel houses
  put(new THREE.BoxGeometry(L * 0.9, 0.03, W * 0.6), 'well', 0, low(0.5) + 0.05, 0, 0, 0, 0, once);
  put(new THREE.BoxGeometry(axle[1] - axle[0] - ra * 2.1, 0.03, W * 0.9), 'well', (axle[0] + axle[1]) / 2, low(0.5) + 0.045, 0, 0, 0, 0, once);
  for (const a of axle) { yield;
    const g = new THREE.CylinderGeometry(ra + 0.012, ra + 0.012, 0.42, far ? 10 : 36, 1, true, PI / 2 - 0.25, PI + 0.5), i = g.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; const n = g.attributes.normal.array; for (let k = 0; k < n.length; k++) n[k] *= -1;
    put(g, 'well', a, wr, H - 0.25, PI / 2, 0, 0); put(new THREE.CircleGeometry(ra + 0.02, far ? 10 : 32, -0.25, PI + 0.5), 'well', a, wr, H - 0.44);
    wheel(a, a === axle[1]);
  }

  function wheel(x, steers) {
    const wide = s.wr > 0.38 ? 0.255 : id === 'coupe' || id === 'meteor' ? 0.265 : 0.225, z = H - 0.03 - wide / 2, spin = [x, wr, z, steers ? 2 : 1], still = [x, wr, z, steers ? 3 : 0], rr = wr * (s.rim === 'steel' ? 0.62 : 0.7), h = wide / 2, n = tiny ? 10 : far ? 18 : fine < 0.6 ? 44 : Math.round(60 + 100 * fine);
    const own = (g, m, a = spin, ...r) => put(g, m, ...(r.length ? r : [0, 0, 0]), 0, 0, 0, both, a);
    const turn = (pts, seg = n) => new THREE.LatheGeometry(pts.map(([r, zz]) => new THREE.Vector2(r, zz)), seg).rotateX(PI / 2).translate(x, wr, z);
    // tyre: tread with grooves across and around, rounded shoulders, a sidewall with rings
    const prof = [[rr - 0.012, -h * 0.86], [rr + 0.006, -h * 0.98], [lerp(rr, wr, 0.45), -h * 1.06], [lerp(rr, wr, 0.8), -h * 1.0], [wr - 0.012, -h * 0.88], [wr, -h * 0.72], ...(far ? [] : [[wr, -h * 0.36], [wr - 0.009, -h * 0.34], [wr - 0.009, -h * 0.27], [wr + 0.001, -h * 0.25], [wr + 0.001, h * 0.25], [wr - 0.009, h * 0.27], [wr - 0.009, h * 0.34], [wr, h * 0.36]]), [wr, h * 0.72], [wr - 0.012, h * 0.88], [lerp(rr, wr, 0.82), h * 1.0], ...(far ? [] : [[lerp(rr, wr, 0.62), h * 1.055], [lerp(rr, wr, 0.6), h * 1.04], [lerp(rr, wr, 0.4), h * 1.05], [lerp(rr, wr, 0.38), h * 1.035]]), [rr + 0.006, h * 0.98], [rr - 0.012, h * 0.86]];
    const ty = turn(prof); if (!far) { const p = ty.attributes.position; for (let i = 0; i < p.count; i++) { const dx = p.getX(i) - x, dy = p.getY(i) - wr, r = hypot(dx, dy); if (r < wr - 0.004) continue; const a = Math.atan2(dy, dx), zz = (p.getZ(i) - z) / h; if (sin(a * 34 + abs(zz) * 2.4) > 0.72 && abs(zz) > 0.3) { const k = (r - 0.008) / r; p.setX(i, x + dx * k); p.setY(i, wr + dy * k); } } ty.computeVertexNormals(); }
    own(ty, 'tyre');
    own(turn([[rr - 0.03, -h * 0.85], [rr - 0.034, h * 0.2], [rr - 0.02, h * 0.7], [rr - 0.008, h * 0.92], [rr + 0.004, h * 0.985], [rr + 0.006, h * 0.93]]), s.rim === 'steel' ? 'gun' : 'alloy');
    if (far) { own(new THREE.CircleGeometry(rr - 0.01, 18).translate(x, wr, z + h * 0.5), 'gun'); const k = tiny ? 0 : s.rim === 'multi' ? 10 : 5; for (let i = 0; i < k; i++) own(new THREE.BoxGeometry(rr * 0.8, 0.05, 0.02).translate(rr * 0.52, 0, 0).rotateZ((i / k) * TAU).translate(x, wr, z + h * 0.7), 'alloy'); return; }
    own(new THREE.CylinderGeometry(rr * 0.8, rr * 0.8, 0.024, few(72)).rotateX(PI / 2).translate(x, wr, z - h * 0.05), 'disc'); own(new THREE.CylinderGeometry(rr * 0.42, rr * 0.44, 0.06, few(40)).rotateX(PI / 2).translate(x, wr, z + h * 0.02), 'gun');
    if (fine > 0.6) for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU, q = rr * (0.52 + 0.08 * (i % 3)); own(new THREE.CylinderGeometry(0.0048, 0.0048, 0.003, few(7)).rotateX(PI / 2).translate(x + cos(a) * q, wr + sin(a) * q, z - h * 0.05 + 0.013), 'gap'); }
    const cal = rbox(0.075, 0.17, 0.07, 0.018); own(cal.translate(rr * 0.68, 0, 0).rotateZ(steers ? PI : 0).translate(x, wr, z), 'caliper', still);
    const spoke = (w0, w1, dz, twist = 0) => {                 // one spoke: rounded, dished towards the hub, optionally swept
      const g = new THREE.BoxGeometry(1, 1, 1, few(14), few(4), few(4)), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5, v = p.getY(i) * 2, w = p.getZ(i) * 2, r = lerp(0.045, rr - 0.012, u), half = lerp(w0, w1, u) * (0.5 + 0.12 * (u - 0.5) ** 2 * 4), round = Math.sqrt(1 - 0.45 * v * v), a = twist * u * u + (v * half) / max(r, 0.09), depth = 0.018; p.setXYZ(i, cos(a) * r, sin(a) * r, h * dz + 0.026 * Math.sin(u * PI * 0.62) - 0.03 * (1 - u) + w * depth * round); }
      g.computeVertexNormals(); return g;
    };
    const mat = s.rim === 'steel' ? 'gun' : 'alloy', add = (g, a) => own(g.rotateZ(a).translate(x, wr, z), mat);
    if (s.rim === 'twin') for (let i = 0; i < 5; i++) for (const o of [-0.17, 0.17]) add(spoke(0.05, 0.042, 0.72), (i / 5) * TAU + o);
    if (s.rim === 'five') for (let i = 0; i < 5; i++) add(spoke(0.085, 0.12, 0.72), (i / 5) * TAU);
    if (s.rim === 'multi') for (let i = 0; i < 10; i++) add(spoke(0.045, 0.05, 0.74), (i / 10) * TAU);
    if (s.rim === 'turbine') for (let i = 0; i < 9; i++) add(spoke(0.045, 0.038, 0.74, 0.55), (i / 9) * TAU);
    if (s.rim === 'steel') { own(turn([[0.03, h * 0.62], [rr * 0.45, h * 0.66], [rr * 0.62, h * 0.5], [rr * 0.86, h * 0.44], [rr - 0.02, h * 0.62]], 60), 'gun'); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; own(new THREE.CylinderGeometry(0.02, 0.02, 0.006, few(16)).rotateX(PI / 2).translate(x + cos(a) * rr * 0.76, wr + sin(a) * rr * 0.76, z + h * 0.48), 'gap'); } }
    own(new THREE.SphereGeometry(0.036, few(24), few(12)).scale(1, 1, 0.45).translate(x, wr, z + h * 0.72), s.rim === 'steel' ? 'gun' : 'chrome');
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; own(new THREE.CylinderGeometry(0.0085, 0.0085, 0.02, few(6)).rotateX(PI / 2).translate(x + cos(a) * 0.058, wr + sin(a) * 0.058, z + h * 0.66), 'gun'); }
  }

  if (s.bed) {                                                 // the load bed: a real opening with inner walls
    const [a, b] = s.bed.map(X), y1 = belt(0.2) + 0.01, y0 = 0.86, w = H * 0.78;
    cut(['paint'], 'hole', (x, y, z) => all(0.05, x - b + 0.02, a - x, z - w, y1 - y)); drop('hole');
    const inner = (g, x, y, z) => put(g, 'clad', x, y, z, 0, 0, 0, once); inner(new THREE.BoxGeometry(b - a, 0.02, w * 2), (a + b) / 2, y0, 0); for (const q of [a - 0.01, b - 0.01]) inner(new THREE.BoxGeometry(0.02, y1 - y0 + 0.02, w * 2), q, (y0 + y1) / 2, 0); put(new THREE.BoxGeometry(b - a, y1 - y0 + 0.03, 0.02), 'clad', (a + b) / 2, (y0 + y1) / 2, w);
    if (!far) for (let i = 0; i < 9; i++) inner(rbox(b - a - 0.05, 0.018, 0.05, 0.006), (a + b) / 2, y0 + 0.016, lerp(-w + 0.12, w - 0.12, i / 8)); put(rbox(b - a + 0.05, 0.03, 0.07, 0.012), 'clad', (a + b) / 2, y1 + 0.052, w + 0.015);
  }

  yield; // mirrors
  { const x = foot - (s.cargo ? 0.02 : 0.16), y = bt(x) + 0.06, z = hit(2, x, bt(x) - 0.02), big = s.cargo || s.bed ? 1.25 : 1, g = new THREE.SphereGeometry(1, far ? 8 : 40, far ? 6 : 24), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { let [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)]; const f = (v, k) => sign(v) * abs(v) ** k; a = a < -0.25 ? -0.25 : a; p.setXYZ(i, a * 0.13 * big, f(b, 0.7) * 0.075 * big * (s.cargo ? 1.5 : 1), f(c, 0.75) * 0.115 * big); } g.computeVertexNormals();
    put(g, s.cargo ? 'clad' : 'paint', x, y + 0.055 * big, z + 0.13 * big); put(rbox(0.07, 0.03, 0.12, 0.012), 'black', x, y - 0.01, z + 0.025, 0.25);
    if (!far) { put(rbox(0.006, 0.108 * big * (s.cargo ? 1.5 : 1), 0.185 * big, 0.002), 'chrome', x - 0.034 * big, y + 0.055 * big, z + 0.13 * big); put(rbox(0.012, 0.012, 0.1, 0.004), 'blink', x + 0.125 * big, y + 0.05 * big, z + 0.15 * big, 0, 0.35); } }

  if (!far) {
    yield; // handles, in a scooped cup
    for (const [k, xx] of (s.cargo ? [[0, X(0.63)]] : s.doors.slice(1).map((d, i) => [i, X(d) + 0.13]))) { const x = i1(k, xx), y = crease(T(x)) - 0.028, z = hit(2, x, y); put(new THREE.SphereGeometry(1, few(24), few(12)).scale(0.075, 0.03, 0.006), 'gap', x, y, z - 0.002); put(rbox(0.17, 0.021, 0.016, 0.0075), 'paint', x, y + 0.004, z + 0.021); for (const o of [-0.07, 0.07]) put(rbox(0.018, 0.016, 0.03, 0.005), 'paint', x + o, y + 0.004, z + 0.008); }
    yield; // wipers lying on the foot of the windscreen
    for (const [z0, z1] of [[-0.55, 0.02], [0.02, 0.6]]) { const pt = (z, o) => { const x = foot - 0.0 - 0.13 * (z / (H * 0.8)) ** 2 - o; return [x, hit(1, x, abs(z)) + 0.014, z]; }; put(tube([pt(z0, 0.02), pt((z0 + z1) / 2, 0.05), pt(z1, 0.09)], 0.0055, 20, 5), 'rubber', 0, 0, 0, 0, 0, 0, once); put(tube([pt(z0 + 0.05, -0.03), pt(z0 + 0.22, 0.02), pt((z0 + z1) / 2 + 0.05, 0.052)], 0.008, 16, 6), 'black', 0, 0.006, 0, 0, 0, 0, once); }
    yield; // grille bars that follow the nose
    const span = (f, y) => { let z = 0; while (z < 1 && f(z, y) < 0) z += 0.01; return z - 0.012; }, line = (f, y, off, r, m) => { const w = span(f, y); if (w < 0.06) return; const pts = []; for (let i = 0; i <= 10; i++) { const z = (w * i) / 10; const x = hit(0, y, z, 1, true); if (x !== null) pts.push([x - off, y, z]); } if (pts.length < 4) return; put(tube([...pts.slice(1).reverse().map(([a, b, c]) => [a, b, -c]), ...pts], r, 60, 6), m, 0, 0, 0, 0, 0, 0, once); };
    const range = (f) => { let a = 1, b = 0; for (let y = 0.1; y < 1.3; y += 0.01) if (f(0.02, y) < 0) { a = min(a, y); b = max(b, y); } return [a, b]; }, [g0, g1] = range(FACE.grille);
    if (FACE.bars) for (let i = 1; i <= FACE.bars; i++) line(FACE.grille, lerp(g0, g1, i / (FACE.bars + 1)), 0.014, 0.0085, id === 'saloon' ? 'chrome' : 'black');
    const weave = (f, a, b, step) => { if (fine < 0.6) return; for (let y = a + step; y < b - 0.004; y += step) line(f, y, 0.042, 0.0035, 'gun'); const w = span(f, (a + b) / 2); for (let z = step * 0.6; z < w; z += step * 1.25) { let lo = a, hi = b; while (f(z, lo) > 0 && lo < hi) lo += 0.01; while (f(z, hi) > 0 && hi > lo) hi -= 0.01; if (hi - lo < 0.03) continue; const pts = [0, 0.5, 1].map((u) => { const y = lerp(lo + 0.006, hi - 0.006, u); const x = hit(0, y, z, 1, true); return x === null ? null : [x - 0.042, y, z]; }); if (!pts.includes(null)) put(tube(pts, 0.0035, 8, 5), 'gun'); } };
    yield; if (g1 > g0) weave(FACE.grille, g0, g1, 0.026); if (FACE.lower) weave(FACE.lower, ...range(FACE.lower), 0.03);
    if (g1 - g0 > 0.1) { const y = lerp(g0, g1, 0.62), x = hit(0, y, 0.01) - 0.004; put(new THREE.OctahedronGeometry(0.036, 0).scale(0.4, 1, 1), 'chrome', x + 0.006, y, 0, 0, 0, 0, once); put(new THREE.TorusGeometry(0.045, 0.005, few(10), few(40)), 'chrome', x, y, 0, 0, PI / 2, 0, once); }
    yield; // projector lamps: a bowl, a bright lens and a ring, set into the housing
    const lampAt = []; for (let z = 0.4; z < H - 0.04; z += 0.012) { let a = null, b = null; for (let y = fb - 0.25; y < fb + 0.15; y += 0.006) if (FACE.lamp(z, y) < -0.004) { a ??= y; b = y; } if (a !== null && b - a > 0.045) lampAt.push([z, (a + b) / 2, b - a]); }
    yield; if (lampAt.length > 4) for (const u of [0.22, 0.5, 0.76]) { const [z, y, tall] = lampAt[Math.floor(u * (lampAt.length - 1))], r = min(0.042, tall * 0.33), yy = y + tall * 0.08, x = hit(0, yy, z) - 0.036, yaw = -0.5 * smooth(0.55, 0.85, z); put(new THREE.CylinderGeometry(r, r * 0.8, 0.03, few(32), 1, true).rotateZ(-PI / 2), 'chrome', x, yy, z, 0, yaw); put(new THREE.SphereGeometry(r * 0.86, few(28), few(14), 0, TAU, 0, PI / 2).scale(1, 0.55, 1).rotateZ(-PI / 2), 'lamp', x - 0.004, yy, z, 0, yaw); }
    yield; // plates with raised characters
    const glyph = (ch, m) => { const B = { a: [0, 1, 1, 0], b: [0.5, 0.5, 0, 1], c: [0.5, -0.5, 0, 1], d: [0, -1, 1, 0], e: [-0.5, -0.5, 0, 1], f: [-0.5, 0.5, 0, 1], g: [0, 0, 1, 0] }, on = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', S: 'afgcd', P: 'abfge', A: 'abcefg', E: 'afged', H: 'bcefg', L: 'fed', C: 'afed', F: 'afge', U: 'bcdef', J: 'bcd' }[ch] ?? 'g'; return [...on].map((k) => { const [zz, yy, hor] = B[k]; return new THREE.BoxGeometry(0.003, hor ? 0.008 : 0.036, hor ? 0.03 : 0.008).translate(m, yy * 0.03, zz * 0.026); }); };
    const code = { saloon: 'SPA 418', hatch: 'LUC 206', cruiser: 'HFE 731', coupe: 'JEL 095', meteor: 'SPA 001', van: 'CAL 562', hauler: 'FUL 347' }[id];
    yield; for (const dir of [1, -1]) { const y = dir > 0 ? (FACE.lower ? (range(FACE.lower)[1] + g0) / 2 : 0.3) : s.cargo ? 0.75 : s.tail ? (s.bed ? 0.82 : belt(0.05) - 0.27) : belt(0.05) - 0.33, x = hit(0, y, 0.02, dir) + dir * 0.008; put(rbox(0.01, 0.112, 0.5, 0.004), 'plate', x, y, 0, 0, 0, 0, once); [...code].forEach((c, i) => { if (c !== ' ') for (const g of glyph(c, 0)) { if (dir > 0) g.rotateY(PI); const z = (i - 3) * -0.058 * dir; put(g, 'ink', x + dir * 0.006, y - 0.004, z, 0, 0, 0, once); } }); }
    yield; // exhausts, roof fin, rails, wing
    if (!s.cargo) { const y = low(0.03) + 0.05, x = hit(0, y + 0.03, 0.5, -1); for (const z of s.face === 'keen' ? [0.45, 0.56] : [0.55]) { put(new THREE.CylinderGeometry(0.04, 0.04, 0.12, few(32), 1, true).rotateZ(PI / 2), 'chrome', x + 0.045, y, z); put(new THREE.TorusGeometry(0.04, 0.005, few(8), few(32)), 'chrome', x - 0.015, y, z, 0, PI / 2); put(new THREE.CircleGeometry(0.039, 24).rotateY(-PI / 2), 'gap', x + 0.02, y, z); } }
    { const x = X(s.cargo ? 0.62 : s.bed ? 0.44 : 0.3), g = new THREE.SphereGeometry(1, few(24), few(14)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = max(0, p.getY(i)); p.setXYZ(i, p.getX(i) * 0.1 - y * 0.06, y * 0.065, p.getZ(i) * 0.024 * (1 - y * 0.6)); } g.computeVertexNormals(); put(g, 'paint', x, hit(1, x, 0) - 0.003, 0, 0, 0, 0, once); }
    if (s.rails) { const pts = [0.14, 0.2, 0.32, 0.45, 0.56, 0.6].map((t, i) => [X(t), hit(1, X(t), rail(t, H) * 0.92) + (i % 5 ? 0.045 : 0), rail(t, H) * 0.92]); put(tube(pts, 0.013, 60, 8), 'alloy'); }
    yield; // cabin
    const sy = low(0.5) + (s.step ?? 0.14), roofy = peak - 0.09, seat = (x, z, w, less = 0) => { const h = clamp(roofy - sy - 0.42, 0.42, 0.62) - less; put(rbox(0.5, 0.17, w, 0.06, fine < 0.6 ? 2 : 5), 'seat', x, sy + 0.16, z, 0, 0, 0.1, once); put(rbox(0.13, h, w, 0.055, fine < 0.6 ? 2 : 5), 'seat', x - 0.3, sy + 0.2 + h / 2, z, 0, 0, 0.24, once); put(rbox(0.09, 0.17, w * 0.52, 0.04, fine < 0.6 ? 2 : 5), 'seat', x - 0.42, sy + 0.3 + h, z, 0, 0, 0.15, once); };
    yield; for (const z of [-0.37, 0.37]) seat(X(s.seats[0]), z, 0.48); if (s.seats[1]) for (const z of [-0.4, 0.4]) seat(X(s.seats[1]), z, 0.62, 0.1);
    const dx = foot - 0.36, dy = bt(foot) - 0.02; put(rbox(0.5, 0.26, W * 0.76, 0.09, 5), 'cabin', dx + 0.02, dy - 0.12, 0, 0, 0, 0, once); put(rbox(0.02, 0.13, 0.3, 0.01), 'dial', dx - 0.235, dy + 0.02, 0.0, 0, 0, 0.2, once); put(rbox(0.02, 0.1, 0.26, 0.01), 'dial', dx - 0.22, dy + 0.01, -0.37, 0, 0, 0.2, once); put(rbox(0.75, 0.24, 0.2, 0.05), 'cabin', X(s.seats[0]) + 0.1, sy + 0.18, 0, 0, 0, 0, once);
    yield; const wx = dx - 0.33, wy = dy - 0.03; put(new THREE.TorusGeometry(0.175, 0.014, few(12), few(48)), 'cabin', wx, wy, -0.37, 0, PI / 2, 0.0, once); put(rbox(0.03, 0.05, 0.32, 0.012), 'cabin', wx + 0.02, wy, -0.37, 0, 0, 0, once); put(new THREE.CylinderGeometry(0.03, 0.03, 0.2, few(14)).rotateZ(PI / 2), 'cabin', wx + 0.12, wy, -0.37, 0, 0, 0, once);
    put(rbox(L * 0.6, 0.02, W * 0.72, 0.01), 'cabin', X(0.45), sy, 0, 0, 0, 0, once); put(rbox(0.03, 0.06, 0.24, 0.012), 'black', head + 0.12, hit(1, head + 0.12, 0) - 0.075, 0, 0, 0, 0, once);
    if (s.cargo) put(new THREE.BoxGeometry(0.03, 1.5, W * 0.86), 'cabin', X(s.cargo) - 0.06, 1.15, 0, 0, 0, 0, once);
    driver(X(s.seats[0]) - 0.13, sy + 0.24, -0.37, wx, wy);
  } else { put(new THREE.BoxGeometry(L * 0.3, 0.3, W * 0.7), 'cabin', X(0.48), low(0.5) + 0.3, 0, 0, 0, 0, once); }
  function i1(_, x) { return x; }
  if (s.wing) { const x = X(s.wing), w = plan(x) * 0.8, y = hit(1, x, 0), up = id === 'meteor' ? 0.2 : 0.035, g = new THREE.BoxGeometry(0.24, 0.026, w * 2, 8, 2, far ? 6 : 40), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.12, zz = p.getZ(i) / w; p.setXYZ(i, p.getX(i) - 0.05 * zz * zz * -1, p.getY(i) * (1 - 0.7 * u * u) + 0.02 * u * -u - 0.03 * zz ** 4, p.getZ(i)); } g.computeVertexNormals(); put(g, id === 'meteor' ? 'black' : 'paint', x, y + up, 0, 0, 0, -0.1, once); if (id === 'meteor') for (const z of [w * 0.55]) put(rbox(0.12, 0.2, 0.014, 0.005), 'black', x, y + 0.1, z); }
  if (s.scoop) { const x = X(0.33), y = belt(0.33) - 0.13, z = hit(2, x, y); put(new THREE.SphereGeometry(1, few(28), few(16)).scale(0.24, 0.1, 0.012), 'gap', x, y, z - 0.004, 0, 0, 0.12); put(tube([[x - 0.24, y - 0.06, z], [x, y + 0.095, z + 0.012], [x + 0.25, y + 0.07, z + 0.004]], 0.014, 24, 8), 'black'); }

  function driver(x, y, z, wx, wy) {                           // someone at the wheel, seen through the glass
    const h = clamp((peak - y) - 0.4, 0.3, 0.52), n = y + h + 0.02, blob = (sx, sy, sz, m, a, b, c, rz = 0) => put(new THREE.SphereGeometry(1, few(26), few(18)).scale(sx, sy, sz), m, a, b, c, 0, 0, rz, once), limb = (a, b, r0, r1, m) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), g = new THREE.CapsuleGeometry(1, 1, few(6), few(16)), p = g.attributes.position, l = D.length(); for (let i = 0; i < p.count; i++) { const v = clamp((p.getY(i) + 0.5), 0, 1), r = lerp(r0, r1, v); p.setXYZ(i, p.getX(i) * r, v * l + (p.getY(i) + 0.5 - v) * r, p.getZ(i) * r); } g.computeVertexNormals(); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize())); g.translate(...a); once.push([g, m, null]); };
    limb([x + 0.02, y, z], [x - 0.07, y + h * 0.75, z], 0.145, 0.15, 'shirt'); blob(0.11, 0.09, 0.215, 'shirt', x - 0.06, y + h * 0.82, z); limb([x - 0.07, y + h * 0.9, z], [x - 0.045, n + 0.07, z], 0.052, 0.05, 'skin');
    blob(0.095, 0.118, 0.077, 'skin', x - 0.02, n + 0.155, z); blob(0.068, 0.062, 0.06, 'skin', x + 0.004, n + 0.095, z); blob(0.018, 0.022, 0.014, 'skin', x + 0.078, n + 0.14, z); blob(0.104, 0.105, 0.087, 'hair', x - 0.04, n + 0.19, z);
    for (const o of [-1, 1]) { const e = [x + 0.13, y + h * 0.36, z + o * 0.25], w = [wx - 0.01, wy + 0.06, z + o * 0.165]; limb([x - 0.05, y + h * 0.8, z + o * 0.19], e, 0.055, 0.045, 'shirt'); limb(e, w, 0.043, 0.03, 'skin'); blob(0.035, 0.045, 0.03, 'skin', ...w); limb([x + 0.05, y - 0.03, z + o * 0.09], [x + 0.46, y + 0.06, z + o * 0.12], 0.085, 0.065, 'shirt'); }
  }

  /* ---- everything into two meshes: the car, and the glass you look through */
  const out = { p: [], n: [], c: [], s: [], w: [], i: [] }, pane = { p: [], n: [], c: [], s: [], w: [], i: [] };
  const NAMES = { groove: 'gap', mesh: 'gap', window: 'glass' };
  function gather(tris, mats, flip, into) {
    const seen = new Map();
    tris.forEach((f, k) => {
      const name = mats(k); if (!name) return; const m = NAMES[name] ?? (name === 'blink' ? (flip ? 'left' : 'right') : name), L_ = LOOK[m];
      const id_ = f.map((i) => { const key = i * 64 + (matNo.get(m) ?? (matNo.set(m, matNo.size), matNo.size - 1)); let j = seen.get(key); if (j !== undefined) return j; j = into.p.length / 3; seen.set(key, j); into.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2] * (flip ? -1 : 1)); into.n.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2] * (flip ? -1 : 1)); into.c.push(L_[0], L_[1], L_[2]); into.s.push(L_[3], L_[4], L_[5], L_[6]); into.w.push(0, 0, 0, 0); return j; });
      into.i.push(...(flip ? [id_[0], id_[2], id_[1]] : id_));
    });
  }
  const matNo = new Map(), open = !far;
  yield; for (const flip of [false, true]) {
    yield; gather(F, (k) => (open && M[k] === 'window' ? null : M[k]), flip, out);
    if (open) { gather(F, (k) => (M[k] === 'window' ? 'glass' : null), flip, pane); gather(lensOf.map((l) => l[0]), (k) => (lensOf[k][1] ? 'lens' : 'stop_'), flip, pane); }
    yield; for (const [g, m, w] of both) solid(g, m, w, flip);
  }
  for (const [g, m, w] of once) solid(g, m, w, false);
  function solid(g, m, w, flip) {
    const name = m === 'blink' ? (flip ? 'left' : 'right') : m, l = LOOK[name], p = g.attributes.position, n = g.attributes.normal, base = out.p.length / 3, k = flip ? -1 : 1, ix = g.index?.array;
    for (let i = 0; i < p.count; i++) { out.p.push(p.getX(i), p.getY(i), p.getZ(i) * k); out.n.push(n.getX(i), n.getY(i), n.getZ(i) * k); out.c.push(l[0], l[1], l[2]); out.s.push(l[3], l[4], l[5], l[6]); if (w) out.w.push(w[0], w[1], w[2] * k, w[3]); else out.w.push(0, 0, 0, 0); }
    const c = ix ? ix.length : p.count; for (let i = 0; i < c; i += 3) { const a = base + (ix ? ix[i] : i), b = base + (ix ? ix[i + 1] : i + 1), d = base + (ix ? ix[i + 2] : i + 2); if (flip) out.i.push(a, d, b); else out.i.push(a, b, d); }
  }
  const mesh = (o) => { const g = new THREE.BufferGeometry(); for (const [k, a, z] of [['position', o.p, 3], ['normal', o.n, 3], ['color', o.c, 3], ['aSurf', o.s, 4], ['aWheel', o.w, 4]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), z)); g.setIndex(o.i); g.computeBoundingSphere(); return g; };
  return { body: mesh(out), glass: open ? mesh(pane) : null };
}
LOOK.stop_ = [0.3, 0.01, 0.01, 0.05, 0, 0, 0];

/* ---------------------------------------------------------------- the materials */

// aCoat: paint colour. aLive: [how far the wheels have rolled, steering, lamps (1 brake + 2 left + 4 right), driver at the wheel]
export function motorPaint(shared, env = null) {
  const setup = (glass) => (s) => {
    Object.assign(s.uniforms, { uNight: shared.uNight, uTime: shared.uTime, uNoise: shared.uNoise });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aSurf; attribute vec4 aWheel; attribute vec3 aCoat; attribute vec4 aLive; varying vec4 vSurf; varying vec3 vCoat; varying vec3 vIn; varying float vLamps; varying float vOwn; varying float vOn;
        vec3 rolled(vec3 v) { if (aWheel.w > 0.5 && aWheel.w < 2.5) { float c = cos(aLive.x), z = sin(aLive.x); v.xy = mat2(c, z, -z, c) * v.xy; } if (aWheel.w > 1.5) { float c = cos(aLive.y), z = sin(aLive.y); v.xz = mat2(c, -z, z, c) * v.xz; } return v; }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = rolled(normal);')
      .replace('#include <begin_vertex>', `vec3 transformed = rolled(position - aWheel.xyz) + aWheel.xyz; if (aSurf.w > 6.5 && aSurf.w < 7.5 && aLive.w < 0.5) transformed = vec3(0.0, 0.5, 0.0);
        vSurf = aSurf; vCoat = mix(vec3(1.0), aCoat, aSurf.z); vIn = position; vLamps = aLive.z; vOn = aLive.w; vOwn = fract(aCoat.r * 7.3 + aCoat.g * 3.1);
        #ifdef USE_INSTANCING
        vOwn = fract(vOwn + instanceMatrix[3].x * 0.013);
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vSurf; varying vec3 vCoat; varying vec3 vIn; varying float vLamps; varying float vOwn; varying float vOn; uniform float uNight; uniform float uTime; uniform sampler2D uNoise; float mDust;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vCoat; vec4 g1 = texture2D(uNoise, vIn.xy * vec2(0.35, 0.8) + vOwn), g2 = texture2D(uNoise, vIn.xz * 2.7 + vIn.y);
        mDust = ${glass ? '0.12 * smoothstep(0.55, 0.8, g1.r)' : '(1.0 - smoothstep(0.1, 0.75, vIn.y + g1.g * 0.35)) * (0.25 + 0.6 * vOwn) * (0.5 + g2.r)'};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.145, 0.115), clamp(mDust, 0.0, 0.7) * step(vSurf.w, 0.5) * 0.7);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + mDust * 0.6 + (g2.g - 0.5) * 0.05 * vSurf.z, 0.03, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float code = floor(vSurf.w + 0.5), blink = step(0.5, fract(uTime * 1.45)), left = step(1.5, mod(vLamps, 4.0)), right = step(3.5, vLamps), brake = step(0.5, mod(vLamps, 2.0));
        float glow = code == 1.0 ? (0.55 + uNight * 7.0) * vOn : code == 2.0 ? uNight * 3.5 * vOn + brake * 1.5 : code == 3.0 ? uNight * 2.6 * vOn + brake * 9.0 : code == 4.0 ? left * blink * 7.0 : code == 5.0 ? right * blink * 7.0 : code == 9.0 ? 0.04 + uNight * 9.0 * vOn : code == 8.0 ? 0.15 + uNight * 0.6 : 0.0;
        totalEmissiveRadiance += diffuseColor.rgb * glow;`);
    if (!glass) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vSurf.z * (1.0 - mDust); material.clearcoatRoughness += mDust * 0.3;\n#endif');
    else s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float edge_ = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 4.0); diffuseColor.a = vSurf.x < 0.045 ? mix(0.5, 0.94, edge_) : mix(0.16, 0.8, edge_); outgoingLight = totalSpecular / max(diffuseColor.a, 0.3) + totalDiffuse + totalEmissiveRadiance;\n#include <opaque_fragment>`);
  };
  const near = new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25 }), far = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.35 }), glass = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, envMapIntensity: 1.5 });
  near.onBeforeCompile = setup(false); far.onBeforeCompile = setup(false); glass.onBeforeCompile = setup(true);
  near.customProgramCacheKey = () => 'motor-near'; far.customProgramCacheKey = () => 'motor-far'; glass.customProgramCacheKey = () => 'motor-glass';
  if (env) for (const m of [near, far, glass]) m.envMap = env;
  return { near, far, glass };
}
