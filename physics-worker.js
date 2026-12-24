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

  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    const core = create();
    root.postMessage({ ready: core.sizes });
    root.onmessage = ({ data }) => {
      for (const c of data.commands) core.command(c);
      core.step(data.dt, data.out);
      root.postMessage({ out: data.out }, [data.out.buffer]);
    };
  }
}(self));
