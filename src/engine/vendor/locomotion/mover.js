import { follow, wrapAngle } from './curves.js';

// Turns a stick or key direction into a body that starts, brakes and turns with
// weight. A game with its own movement code can skip this and pass its position,
// velocity and facing straight to Locomotion.update().
export function createMover({ x = 0, z = 0, yaw = 0, accelerate = 5, brake = 5.5, turn = 0.26, spin = 4.2, ease = 0.07 } = {}) {
  const state = { x, z, yaw, vx: 0, vz: 0, look: yaw };
  const ax = { x: 0, v: 0 },
    az = { x: 0, v: 0 },
    rate = { x: 0, v: 0 };
  function step(dt, want, grip) {
    const ex = (want.vx - state.vx) / 0.2,
      ez = (want.vz - state.vz) / 0.2;
    const slowing = want.vx * state.vx + want.vz * state.vz < state.vx ** 2 + state.vz ** 2,
      // Nobody sets off for a stroll with the push of a sprinter.
      top = slowing ? brake : accelerate,
      cap = grip * Math.min(top, 1.4 + 1.3 * Math.max(Math.hypot(want.vx, want.vz), Math.hypot(state.vx, state.vz))),
      size = Math.hypot(ex, ez),
      k = size > cap ? cap / size : 1;
    follow(ax, ex * k, dt, ease);
    follow(az, ez * k, dt, ease);
    state.vx += ax.x * dt;
    state.vz += az.x * dt;
    if (Math.hypot(want.vx, want.vz) < 1e-6 && Math.hypot(state.vx, state.vz) < 0.02) {
      state.vx = state.vz = 0;
      ax.x = ax.v = az.x = az.v = 0;
    }
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    const pace = Math.hypot(want.vx, want.vz);
    const face = want.face ?? (pace > 0.05 ? Math.atan2(want.vx, want.vz) : state.look);
    state.look = face;
    const off = wrapAngle(face - state.yaw);
    const most = spin * (0.5 + 0.5 * grip);
    follow(rate, Math.max(-most, Math.min(most, off / turn)), dt, 0.022);
    state.yaw += rate.x * dt;
  }
  // `want` is a velocity in metres per second and an optional facing. Without a
  // facing the body turns to where it is going. With one, it strafes.
  // Pass `motion.grip`: a body that has begun a jump can hardly steer any more.
  state.update = (dt, want, grip = 1) => {
    const n = Math.max(1, Math.ceil(dt * 120 - 1e-9));
    for (let i = 0; i < n; i++) step(dt / n, want, grip);
    return state;
  };
  return state;
}
