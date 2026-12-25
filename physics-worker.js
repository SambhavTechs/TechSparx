// TechSparx physics: a Float32Array solver that runs on its own thread (Web Worker).
//   Rigid bodies   gravity, bounce, friction, spin, and sliding along the walls and furniture around them
//   Springs        critically damped settle, solved exactly, so it is stable at any frame time
//   Droplets       viscous beads that cling to a surface, swell, merge with a neighbour and creep downhill
//
// engine-peak-glsl.js talks to it. If a browser blocks workers, the same file is loaded on the page
// instead and stepped there: `TechSparxPhysicsCore.create()` is all either side needs.

(function (root) {
  const SPRINGS = 64, BODIES = 32, DROPS = 320;
  const S = 4;             // spring:  x, v, omega, on
  const B = 13;            // body:    x y z, vx vy vz, yaw, spin, hx hy hz, state (0 off, 1 moving, 2 at rest), quiet time
  const D = 12;            // droplet: x y z, direction x y z, speed, mass, travelled, limit, state (0 off, 1 on), seed
  const G = 9.81;

  function create() {
    const springs = new Float32Array(SPRINGS * S), bodies = new Float32Array(BODIES * B), drops = new Float32Array(DROPS * D);
    let statics = new Float32Array(0);          // boxes: min x y z, max x y z

    function stepSprings(dt) {
      for (let i = 0; i < springs.length; i += S) {
        if (!springs[i + 3]) continue;
        const w = springs[i + 2], x = springs[i], c = springs[i + 1] + w * x, e = Math.exp(-w * dt);
        springs[i] = (x + c * dt) * e;                          // x(t) = (x0 + (v0 + w x0) t) e^-wt
        springs[i + 1] = (springs[i + 1] - w * c * dt) * e;
      }
    }

    function stepBody(i, dt) {
      const b = bodies;
      b[i + 4] -= G * dt;
      b[i] += b[i + 3] * dt; b[i + 1] += b[i + 4] * dt; b[i + 2] += b[i + 5] * dt;
      b[i + 6] += b[i + 7] * dt;
      let grounded = false;
      const land = (y) => {
        b[i + 1] = y + b[i + 9];
        b[i + 4] = b[i + 4] < -0.7 ? -b[i + 4] * 0.32 : 0;
        grounded = true;
      };
      if (b[i + 1] - b[i + 9] <= 0) land(0);
      for (let k = 0; k < statics.length; k += 6) {
        const px = Math.min(b[i] + b[i + 8] - statics[k], statics[k + 3] - b[i] + b[i + 8]);
        const py = Math.min(b[i + 1] + b[i + 9] - statics[k + 1], statics[k + 4] - b[i + 1] + b[i + 9]);
        const pz = Math.min(b[i + 2] + b[i + 10] - statics[k + 2], statics[k + 5] - b[i + 2] + b[i + 10]);
        if (px <= 0 || py <= 0 || pz <= 0) continue;
        if (py < 0.12 + Math.abs(b[i + 4]) * dt && b[i + 1] > (statics[k + 1] + statics[k + 4]) / 2) { land(statics[k + 4]); continue; }
        const axis = px < pz ? 0 : 2, mid = (statics[k + axis] + statics[k + 3 + axis]) / 2, side = b[i + axis] < mid ? -1 : 1;
        b[i + axis] += side * Math.min(px, pz);
        if (b[i + 3 + axis] * side < 0) b[i + 3 + axis] *= -0.35;                 // bounce off, a little
      }
      const drag = Math.exp(-(grounded ? 4.2 : 0.15) * dt);
      b[i + 3] *= drag; b[i + 5] *= drag; b[i + 7] *= Math.exp(-(grounded ? 5 : 0.3) * dt);
      const slow = Math.hypot(b[i + 3], b[i + 5]) < 0.06 && Math.abs(b[i + 4]) < 0.05 && grounded;
      b[i + 12] = slow ? b[i + 12] + dt : 0;
      if (b[i + 12] > 0.12) b[i + 11] = 2;
    }

    function stepDrops(dt) {
      const d = drops;
      for (let i = 0; i < d.length; i += D) {
        if (!d[i + 10]) continue;
        d[i + 7] += dt * 0.012 * (0.4 + d[i + 11]);                              // condensation
        const hold = 0.55 + d[i + 11] * 0.35;                                     // surface tension: small beads stick
        const pull = d[i + 7] > hold ? G * (d[i + 7] - hold) * 0.055 : 0;
        const stick = 0.55 + 0.45 * Math.sin(d[i + 8] * 40 + d[i + 11] * 30);      // it creeps in fits and starts
        d[i + 6] += (pull * stick - d[i + 6] * 5) * dt * 4;                       // viscous drag
        d[i + 6] = Math.max(0, Math.min(0.5, d[i + 6]));
        const move = d[i + 6] * dt;
        d[i] += d[i + 3] * move; d[i + 1] += d[i + 4] * move; d[i + 2] += d[i + 5] * move;
        d[i + 8] += move;
        if (move > 0) d[i + 7] -= move * 0.35;                                    // it leaves a wet trail behind
        if (d[i + 8] > d[i + 9] || d[i + 1] < 0) { d[i + 10] = 0; continue; }
        if (!pull) continue;
        for (let j = 0; j < d.length; j += D) {                                   // a sliding bead swallows the ones it touches
          if (j === i || !d[j + 10] || d[j + 7] > d[i + 7]) continue;
          const dx = d[i] - d[j], dy = d[i + 1] - d[j + 1], dz = d[i + 2] - d[j + 2];
          const r = 0.011 * (Math.cbrt(d[i + 7]) + Math.cbrt(d[j + 7]));
          if (dx * dx + dy * dy + dz * dz < r * r) { d[i + 7] = Math.min(2.4, d[i + 7] + d[j + 7] * 0.8); d[j + 10] = 0; }
        }
      }
    }

    return {
      sizes: { springs: springs.length, bodies: bodies.length, drops: drops.length, S, B, D },
      command(c) {
        if (c.t === 'statics') statics = c.v;
        else ({ spring: springs, body: bodies, drop: drops })[c.t]?.set(c.v, c.i * ({ spring: S, body: B, drop: D })[c.t]);
      },
      step(dt, out) {
        dt = Math.min(dt, 1 / 15);
        stepSprings(dt);
        const n = Math.max(1, Math.ceil(dt / (1 / 120)));                         // small steps, so nothing tunnels through a wall
        for (let i = 0; i < bodies.length; i += B) for (let k = 0; k < n && bodies[i + 11] === 1; k++) stepBody(i, dt / n);
        stepDrops(dt);
        out.set(springs, 0); out.set(bodies, springs.length); out.set(drops, springs.length + bodies.length);
      },
    };
  }

  root.TechSparxPhysicsCore = { create };

  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope && root.name !== 'fluid') {
    const core = create();
    root.postMessage({ ready: core.sizes });
    root.onmessage = ({ data }) => {
      for (const c of data.commands) core.command(c);
      core.step(data.dt, data.out);
      root.postMessage({ out: data.out }, [data.out.buffer]);
    };
  }
}(self));

// ------------------------------------------------------------------------------------------------ fluid
// Liquid made of up to 6,400 particles that push on each other (smoothed particle hydrodynamics, solved by double
// density relaxation), so it piles up, splashes, and fills a cup or a room instead of passing through itself.
//   Neighbours   a uniform 3D hash grid, sorted every step: each particle only looks at the 27 cells round it
//   Pressure     too crowded pushes apart; thin sheets pull together a little (surface tension)
//   Viscosity    neighbours share their speed: hardly at all for water, almost fully for honey
//   Solids       the real triangles of the shapes nearby, found through a second grid; both sides of a thin wall hold
// It runs in its own worker (name: "fluid"). Results travel in Float32Arrays that are handed over, never copied.
(function (root) {
  const H = 0.15, REST = 2.3, STRIDE = 5, HEAD = 4, SUB = 1 / 120, SKIN = 0.045, FAST = 7.5;
  const BITS = 16, CELLS = 1 << BITS;

  function createFluid(max = 6400) {
    const x = new Float32Array(max * 3), old = new Float32Array(max * 3), v = new Float32Array(max * 3), dv = new Float32Array(max * 3);
    const foam = new Float32Array(max), touch = new Uint8Array(max), rho = new Float32Array(max), near = new Float32Array(max);
    const cell = new Int32Array(max), start = new Int32Array(CELLS + 1), order = new Int32Array(max);
    const MOST = 40, list = new Int32Array(max * MOST), howMany = new Uint8Array(max), dist = new Float32Array(max * MOST);
    let count = 0, next = 0, owed = 0, p = { viscosity: 0.05, tension: 0.4, gravity: 9.81, floor: 0 };
    let tris = new Float32Array(0), grid = null;

    const row = (i, j) => (((i * 73856093) ^ (j * 19349663)) & (CELLS / 64 - 1)) * 64;

    // triangles into cells; a particle then only meets the few that pass through its own cell
    function setSolids(t) {
      tris = t;
      grid = null;
      const n = t.length / 9;
      if (!n) return;
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], P = SKIN + 0.002;
      let C = 0.1;
      for (let i = 0; i < t.length; i++) { const a = i % 3; if (t[i] < lo[a]) lo[a] = t[i]; if (t[i] > hi[a]) hi[a] = t[i]; }
      const cells = () => lo.map((a, i) => Math.max(1, Math.ceil((hi[i] - a + P * 2) / C)));
      while (cells().reduce((a, b) => a * b, 1) > 6e6) C *= 1.2;
      const size = cells();
      const heads = new Int32Array(size[0] * size[1] * size[2] + 1), from = lo.map((a) => a - P);
      const each = (fn) => {
        for (let q = 0; q < n; q++) {
          const o = q * 9, a = [], b = [];
          for (let k = 0; k < 3; k++) { const m = Math.min(t[o + k], t[o + 3 + k], t[o + 6 + k]), M = Math.max(t[o + k], t[o + 3 + k], t[o + 6 + k]); a.push(Math.max(0, Math.floor((m - P - from[k]) / C))); b.push(Math.min(size[k] - 1, Math.floor((M + P - from[k]) / C))); }
          const e1 = [t[o + 3] - t[o], t[o + 4] - t[o + 1], t[o + 5] - t[o + 2]], e2 = [t[o + 6] - t[o], t[o + 7] - t[o + 1], t[o + 8] - t[o + 2]];
          let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          const reach = C * 0.5 * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz)) + P;
          for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) {
            const d = (from[0] + (i + 0.5) * C - t[o]) * nx + (from[1] + (j + 0.5) * C - t[o + 1]) * ny + (from[2] + (k + 0.5) * C - t[o + 2]) * nz;
            if (Math.abs(d) <= reach) fn((i * size[1] + j) * size[2] + k, q);                  // a big slanted triangle skips the cells it only spans
          }
        }
      };
      each((c) => { heads[c + 1]++; });
      for (let i = 0; i < heads.length - 1; i++) heads[i + 1] += heads[i];
      const items = new Int32Array(heads[heads.length - 1]), fill = heads.slice();
      each((c, q) => { items[fill[c]++] = q; });
      // for each triangle: which way it faces, and a ball round it. Most are ruled out by these two without further work.
      const quick = new Float32Array(n * 8);
      for (let q = 0; q < n; q++) {
        const o = q * 9, k = q * 8, ax = t[o + 3] - t[o], ay = t[o + 4] - t[o + 1], az = t[o + 5] - t[o + 2], bx = t[o + 6] - t[o], by = t[o + 7] - t[o + 1], bz = t[o + 8] - t[o + 2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        const mx = (t[o] + t[o + 3] + t[o + 6]) / 3, my = (t[o + 1] + t[o + 4] + t[o + 7]) / 3, mz = (t[o + 2] + t[o + 5] + t[o + 8]) / 3;
        let r = 0;
        for (let c = 0; c < 9; c += 3) r = Math.max(r, Math.hypot(t[o + c] - mx, t[o + c + 1] - my, t[o + c + 2] - mz));
        if (l > 1e-9) { quick[k] = nx / l; quick[k + 1] = ny / l; quick[k + 2] = nz / l; quick[k + 6] = (r + SKIN) ** 2; } else quick[k + 6] = -1;      // a sliver without an area never holds anything
        quick[k + 3] = mx; quick[k + 4] = my; quick[k + 5] = mz;
      }
      grid = { C, from, size, heads, items, quick };
    }

    const cp = [0, 0, 0];
    function closest(px, py, pz, o) {                              // the nearest point of a triangle
      const t = tris, ax = t[o], ay = t[o + 1], az = t[o + 2], abx = t[o + 3] - ax, aby = t[o + 4] - ay, abz = t[o + 5] - az, acx = t[o + 6] - ax, acy = t[o + 7] - ay, acz = t[o + 8] - az;
      const set = (u, w) => { cp[0] = ax + abx * u + acx * w; cp[1] = ay + aby * u + acy * w; cp[2] = az + abz * u + acz * w; };
      const apx = px - ax, apy = py - ay, apz = pz - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
      if (d1 <= 0 && d2 <= 0) return set(0, 0);
      const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
      if (d3 >= 0 && d4 <= d3) return set(1, 0);
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) return set(d1 / (d1 - d3), 0);
      const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
      if (d6 >= 0 && d5 <= d6) return set(0, 1);
      const vb = d5 * d2 - d1 * d6;
      if (vb <= 0 && d2 >= 0 && d6 <= 0) return set(0, d2 / (d2 - d6));
      const va = d3 * d6 - d5 * d4;
      if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return set(1 - w, w); }
      const s = 1 / (va + vb + vc);
      return set(vb * s, vc * s);
    }
    function collide(i) {
      const o = i * 3;
      touch[i] = 0;
      if (x[o + 1] < p.floor + SKIN) { x[o + 1] = p.floor + SKIN; touch[i] = 1; }
      if (!grid) return;
      const { C, from, size, heads, items, quick } = grid;
      for (let pass = 0; pass < 2; pass++) {
        const a = Math.floor((x[o] - from[0]) / C), b = Math.floor((x[o + 1] - from[1]) / C), c = Math.floor((x[o + 2] - from[2]) / C);
        if (a < 0 || b < 0 || c < 0 || a >= size[0] || b >= size[1] || c >= size[2]) return;
        const at = (a * size[1] + b) * size[2] + c;
        let moved = false;
        for (let k = heads[at]; k < heads[at + 1]; k++) {
          const q = items[k] * 9, t = tris, f = items[k] * 8, mx = x[o] - quick[f + 3], my = x[o + 1] - quick[f + 4], mz = x[o + 2] - quick[f + 5];
          if (mx * mx + my * my + mz * mz > quick[f + 6]) continue;
          const nx = quick[f], ny = quick[f + 1], nz = quick[f + 2], flat = mx * nx + my * ny + mz * nz;
          if (flat > SKIN || flat < -SKIN) continue;
          closest(x[o], x[o + 1], x[o + 2], q);
          let dx = x[o] - cp[0], dy = x[o + 1] - cp[1], dz = x[o + 2] - cp[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (!(d < SKIN)) continue;
          // which side it came from decides which way it is pushed, so a thin wall holds from both sides
          const was = (old[o] - t[q]) * nx + (old[o + 1] - t[q + 1]) * ny + (old[o + 2] - t[q + 2]) * nz, now = dx * nx + dy * ny + dz * nz;
          if (was * now < 0 || d < 1e-5) { const s = was < 0 ? -1 : 1; dx = nx * s; dy = ny * s; dz = nz * s; d = 1; }
          x[o] = cp[0] + (dx / d) * SKIN; x[o + 1] = cp[1] + (dy / d) * SKIN; x[o + 2] = cp[2] + (dz / d) * SKIN;
          touch[i] = moved = 1;
        }
        if (!moved) break;
      }
    }

    // Particles that are close in space are put close in memory: the computer reads them far quicker.
    const spare = new Float32Array(max * 3), few = new Float32Array(max);
    function tidy() {
      for (const a of [x, old, v]) { for (let k = 0; k < count; k++) { const i = order[k] * 3, o = k * 3; spare[o] = a[i]; spare[o + 1] = a[i + 1]; spare[o + 2] = a[i + 2]; } a.set(spare.subarray(0, count * 3)); }
      for (let k = 0; k < count; k++) few[k] = foam[order[k]];
      foam.set(few.subarray(0, count));
    }

    const pi = new Int32Array(max * MOST), pj = new Int32Array(max * MOST), IH = 1 / H, HH = H * H;
    const R = H * 1.12, RR = R * R;                                // a little further than needed, so the list also serves the next step
    let pairs = 0;                                                 // the pairs that really touch now, packed in a row, with their crowding
    function measure() {
      let m = 0;
      rho.fill(0, 0, count); near.fill(0, 0, count);
      for (let i = 0; i < count; i++) {
        const o = i * 3, X = x[o], Y = x[o + 1], Z = x[o + 2];
        let sum = 0, tight = 0;
        for (let k = i * MOST, e = k + howMany[i]; k < e; k++) {
          const j = list[k], q = j * 3, dx = x[q] - X, dy = x[q + 1] - Y, dz = x[q + 2] - Z, rr = dx * dx + dy * dy + dz * dz;
          if (rr >= HH) continue;
          const d = Math.sqrt(rr), w = 1 - d * IH, ww = w * w, www = ww * w;
          pi[m] = i; pj[m] = j; dist[m++] = d;
          sum += ww; tight += www; rho[j] += ww; near[j] += www;
        }
        rho[i] += sum; near[i] += tight;
      }
      pairs = m;
    }
    // Cells lie in rows of 64 along z, so three neighbouring cells are one unbroken run of memory.
    const ci = new Int32Array(max), cj = new Int32Array(max), ck = new Int32Array(max), put = new Int32Array(CELLS + 1), seen = new Int32Array(5);
    const DA = [0, 0, 1, 1, 1], DB = [0, 1, -1, 0, 1];
    function neighbours() {
      start.fill(0);
      for (let i = 0; i < count; i++) { const o = i * 3, k = Math.floor(x[o + 2] / R), c = row(Math.floor(x[o] / R), Math.floor(x[o + 1] / R)) + (k & 63); cell[i] = c; start[c + 1]++; }
      for (let i = 0; i < CELLS; i++) start[i + 1] += start[i];
      put.set(start);
      for (let i = 0; i < count; i++) order[put[cell[i]]++] = i;
      tidy();
      for (let i = 0; i < count; i++) { const o = i * 3; ci[i] = Math.floor(x[o] / R); cj[i] = Math.floor(x[o + 1] / R); ck[i] = Math.floor(x[o + 2] / R); }
      for (let i = 0; i < count; i++) {
        const o = i * 3, X = x[o], Y = x[o + 1], Z = x[o + 2], a = ci[i], b = cj[i], c = ck[i], top = (i + 1) * MOST;
        let n = i * MOST;
        rows: for (let r = 0; r < 5; r++) {                        // each pair once: half of the 27 cells
          const A = a + DA[r], B = b + DB[r], base = row(A, B);
          seen[r] = base;
          let again = false;
          for (let s = 0; s < r; s++) if (seen[s] === base) again = true;                         // two rows can share a drawer
          if (again) continue;
          const lo = r ? (c - 1) & 63 : c & 63, hi = (c + 1) & 63;
          for (let part = lo > hi ? 0 : 1; part < 2; part++) {
            const from = part === 0 ? start[base + lo] : start[base + (lo > hi ? 0 : lo)], to = part === 0 ? start[base + 64] : start[base + hi + 1];
            for (let j = from; j < to; j++) {
              const q = j * 3, dx = x[q] - X, dy = x[q + 1] - Y, dz = x[q + 2] - Z;
              if (dx * dx + dy * dy + dz * dz >= RR || ci[j] !== A || cj[j] !== B || (r === 0 && ck[j] === c && j <= i)) continue;
              list[n++] = j;
              if (n === top) break rows;
            }
          }
        }
        howMany[i] = n - i * MOST;
      }
    }

    function sub(dt, fresh) {
      const g = p.gravity * dt;
      for (let i = 0; i < count; i++) { const o = i * 3; v[o + 1] -= g; old[o] = x[o]; old[o + 1] = x[o + 1]; old[o + 2] = x[o + 2]; x[o] += v[o] * dt; x[o + 1] += v[o + 1] * dt; x[o + 2] += v[o + 2] * dt; }
      if (fresh) neighbours();
      measure();
      const stiff = 95 * dt * dt * H * 0.5, hard = 260 * dt * dt * H * 0.5, pull = p.tension * 0.35, twice = REST * 2;
      for (let k = 0; k < pairs; k++) {
        const i = pi[k], j = pj[k], a = i * 3, b = j * 3, d = dist[k], q = 1 - d * IH;
        let P = rho[i] + rho[j] - twice;
        if (P < 0) P *= pull;
        let D = (stiff * P + hard * (near[i] + near[j]) * q) * q;
        if (D > 0.012) D = 0.012;
        if (d > 1e-6) {
          D /= d;
          const dx = (x[b] - x[a]) * D, dy = (x[b + 1] - x[a + 1]) * D, dz = (x[b + 2] - x[a + 2]) * D;
          x[a] -= dx; x[a + 1] -= dy; x[a + 2] -= dz; x[b] += dx; x[b + 1] += dy; x[b + 2] += dz;
        } else { x[a] -= Math.sin(i * 12.9 + j) * D; x[a + 1] -= 0.5 * D; x[b + 1] += 0.5 * D; x[b + 2] += Math.cos(i * 7.7 + j) * D; }
      }
      const inv = 1 / dt, stick = Math.exp(-(0.4 + p.viscosity * 26) * dt);
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        collide(i);
        if (!Number.isFinite(x[o] + x[o + 1] + x[o + 2])) { const ok = Number.isFinite(old[o] + old[o + 1] + old[o + 2]); for (let c = 0; c < 3; c++) { if (!ok) old[o + c] = c === 1 ? 0.1 : 0; x[o + c] = old[o + c]; } }
        let a = (x[o] - old[o]) * inv, b = (x[o + 1] - old[o + 1]) * inv, c = (x[o + 2] - old[o + 2]) * inv;
        const s = Math.sqrt(a * a + b * b + c * c);
        if (s > FAST) { const k = FAST / s; a *= k; b *= k; c *= k; }
        if (touch[i]) { a *= stick; c *= stick; b *= stick; }
        v[o] = a; v[o + 1] = b; v[o + 2] = c;
      }
      // sharing speed: thick liquids move as one
      const share = 1 - Math.exp(-(0.6 + 150 * p.viscosity * p.viscosity) * dt * 2);
      dv.fill(0, 0, count * 3); rho.fill(0, 0, count); near.fill(0, 0, count);
      for (let k = 0; k < pairs; k++) {
        const i = pi[k], j = pj[k], a = i * 3, b = j * 3, q = 1 - dist[k] * IH;
        const dx = v[b] - v[a], dy = v[b + 1] - v[a + 1], dz = v[b + 2] - v[a + 2];
        dv[a] += dx * q; dv[a + 1] += dy * q; dv[a + 2] += dz * q; dv[b] -= dx * q; dv[b + 1] -= dy * q; dv[b + 2] -= dz * q;
        rho[i] += q; rho[j] += q;
        const wild = (dx * dx + dy * dy + dz * dz) * q; near[i] += wild; near[j] += wild;
      }
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        if (rho[i] > 1e-6) { const k = share / rho[i]; v[o] += dv[o] * k; v[o + 1] += dv[o + 1] * k; v[o + 2] += dv[o + 2] * k; }
        // whitewater: fast, churning and thinly surrounded
        const s = Math.hypot(v[o], v[o + 1], v[o + 2]), make = Math.max(0, near[i] / (rho[i] + 0.4) - 2.4) * 0.3 + (s > 2.6 && howMany[i] < 5 ? 0.4 : 0);
        foam[i] = Math.min(1, Math.max(foam[i] * Math.exp(-dt * 2.2), make * (1 - p.viscosity)));
      }
    }

    return {
      floats: HEAD + max * STRIDE, max,
      command(c) {
        if (c.t === 'params') p = { ...p, ...c.v };
        else if (c.t === 'solids') setSolids(c.v);
        else if (c.t === 'clear') { count = next = 0; }
        else if (c.t === 'emit') for (let i = 0; i < c.v.length; i += 6) {                       // x y z, vx vy vz. When full, the oldest are used again.
          const k = count < max ? count++ : next++ % max, o = k * 3;
          x.set(c.v.subarray(i, i + 3), o); old.set(c.v.subarray(i, i + 3), o); v.set(c.v.subarray(i + 3, i + 6), o); foam[k] = 0;
        }
      },
      step(dt, out) {
        owed = Math.min(owed + dt, 1 / 30);                         // on a slow computer time runs slower instead of blowing up
        let n = 0;
        while (owed >= SUB) { if (count) sub(SUB, n++ % 2 === 0); owed -= SUB; }
        out[0] = count;
        for (let i = 0, q = HEAD; i < count; i++, q += STRIDE) { const o = i * 3; out[q] = x[o]; out[q + 1] = x[o + 1]; out[q + 2] = x[o + 2]; out[q + 3] = foam[i]; out[q + 4] = touch[i] + Math.min(0.98, rho[i] * 0.14); }      // touching something, plus how much company it has
      },
    };
  }
  root.TechSparxFluidCore = { create: createFluid, STRIDE, HEAD, H };

  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope && root.name === 'fluid') {
    const core = createFluid();
    root.postMessage({ ready: core.floats });
    root.onmessage = ({ data }) => {
      const t = performance.now();
      for (const c of data.commands) core.command(c);
      core.step(data.dt, data.out);
      data.out[1] = performance.now() - t;
      root.postMessage({ out: data.out }, [data.out.buffer]);
    };
  }
}(self));
