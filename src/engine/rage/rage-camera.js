// One camera for every workspace: a spring arm behind a person or car, or an
// orbit around a model. Critically damped, so it never overshoots or wobbles.
import * as THREE from 'three/webgpu';

/** Exact critically damped spring; stable at any frame rate. */
export function spring(state, target, dt, rate) {
  const gap = state.x - target, k = Math.exp(-rate * dt), v = state.v + rate * gap;
  state.x = target + (gap + v * dt) * k; state.v = (state.v - rate * v * dt) * k;
  return state.x;
}
const s = (x) => ({ x, v: 0 });

export class RageCamera {
  /** `blocked(from, to)` returns the distance to the first wall, or null. */
  constructor(canvas, { fov = 50, distance = 5, yaw = 0.6, pitch = 0.3, target = [0, 1, 0], follow = false, blocked = null, min = 0.4, max = 60, near = 0.05, far = 1000 } = {}) {
    this.camera = new THREE.PerspectiveCamera(fov, 1, near, far);
    Object.assign(this, { canvas, follow, blocked, min, max, fov, home: { distance, yaw, pitch, target: [...target] } });
    this.goal = { yaw, pitch, distance, target: new THREE.Vector3(...target) };
    this.now = { yaw: s(yaw), pitch: s(pitch), distance: s(distance), x: s(target[0]), y: s(target[1]), z: s(target[2]), fov: s(fov) };
    this.shake = new THREE.Vector3(); this.jolt = new THREE.Vector3(); this.speed = 0; this.focus = distance; this.time = 0; this.enabled = true; this.flight = null;
    this.pointers = new Map(); this.off = new AbortController();
    const on = (type, fn, opt = {}) => canvas.addEventListener(type, fn, { signal: this.off.signal, ...opt });
    on('pointerdown', (e) => { if (!this.enabled) return; this.pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture?.(e.pointerId); });
    on('pointermove', (e) => this.drag(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(t, (e) => this.pointers.delete(e.pointerId));
    on('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0035)); }, { passive: false });
    on('contextmenu', (e) => e.preventDefault());
  }
  drag(e) {
    const was = this.pointers.get(e.pointerId); if (!was || !this.enabled) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.entries()].map(([id, p]) => (id === e.pointerId ? [[e.clientX, e.clientY], p] : [p, p])), d = (i) => Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]);
      if (d(0) > 10) this.zoom(d(1) / d(0));
      this.pan(dx / 2, dy / 2);
    } else if (e.buttons & 6 || e.shiftKey) this.pan(dx, dy);
    else { this.goal.yaw -= dx * 0.0052; this.goal.pitch = Math.max(-0.25, Math.min(1.5, this.goal.pitch + dy * 0.0045)); this.touched = this.time; }
    was[0] = e.clientX; was[1] = e.clientY;
  }
  pan(dx, dy) { if (this.follow) return; const k = (this.goal.distance * 1.1) / (this.canvas.clientHeight || 1), e = this.camera.matrixWorld.elements; this.goal.target.x -= (e[0] * dx - e[4] * dy) * k; this.goal.target.y -= (e[1] * dx - e[5] * dy) * k; this.goal.target.z -= (e[2] * dx - e[6] * dy) * k; }
  zoom(k) { this.goal.distance = Math.max(this.min, Math.min(this.max, this.goal.distance * k)); }
  /** The page's arrow, plus, minus and home buttons. */
  press(view) {
    const g = this.goal;
    if (view === 'left') g.yaw -= 0.45; else if (view === 'right') g.yaw += 0.45; else if (view === 'up') g.pitch = Math.min(1.5, g.pitch + 0.3); else if (view === 'down') g.pitch = Math.max(-0.1, g.pitch - 0.3);
    else if (view === 'in') this.zoom(0.75); else if (view === 'out') this.zoom(1.33); else if (view === 'home') { const h = this.home; g.yaw = h.yaw; g.pitch = h.pitch; g.distance = h.distance; if (!this.follow) g.target.fromArray(h.target); this.flight = null; }
  }
  /** Follow something: position, its speed and which way it faces. */
  track(position, { speed = 0, yaw = null, height = 1.35 } = {}) {
    this.goal.target.set(position.x, position.y + height, position.z); this.speed = speed;
    if (yaw !== null && speed > 0.4 && this.time - (this.touched ?? -9) > 2.2) { let d = yaw + Math.PI - this.goal.yaw; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2)); this.goal.yaw += d * 0.018; }
  }
  /** A small kick from a footstep, landing or bump. */
  impulse(strength) { this.jolt.add(new THREE.Vector3((Math.random() - 0.5) * 0.4, -1, (Math.random() - 0.5) * 0.4).multiplyScalar(strength)); }
  /** Fly along a curve of camera places, looking ahead. */
  fly(curve, seconds = 20, look = null) { this.flight = { curve, seconds, look, t: 0 }; }
  aspect(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  update(dt) {
    this.time += dt; const { camera, goal, now } = this;
    if (this.flight) {
      const f = this.flight; f.t += dt / f.seconds;
      if (f.t >= 1) { if (f.curve.closed) f.t %= 1; else { this.flight = null; return; } }
      camera.position.copy(f.curve.getPointAt(f.t)); const to = f.look ? f.look(f.t) : f.curve.getPointAt(f.curve.closed ? (f.t + 0.03) % 1 : Math.min(1, f.t + 0.03)); camera.lookAt(to); this.focus = camera.position.distanceTo(to); camera.updateMatrixWorld(); return;
    }
    const yaw = spring(now.yaw, goal.yaw, dt, 16), pitch = spring(now.pitch, goal.pitch, dt, 16), far = spring(now.distance, goal.distance + (this.follow ? Math.min(1.2, this.speed * 0.06) : 0), dt, 9), tight = this.follow ? 13 : 16;
    const at = new THREE.Vector3(spring(now.x, goal.target.x, dt, tight), spring(now.y, goal.target.y, dt, this.follow ? 7 : 16), spring(now.z, goal.target.z, dt, tight));
    const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); let arm = far;
    if (this.blocked) { const hit = this.blocked(at, at.clone().addScaledVector(back, far)); if (hit !== null && hit < far) { arm = Math.max(0.35, hit - 0.22); now.distance.x = arm; now.distance.v = 0; } }
    this.jolt.addScaledVector(this.shake, -420 * dt).multiplyScalar(Math.exp(-22 * dt)); this.shake.addScaledVector(this.jolt, dt); this.shake.clampLength(0, 0.12);
    camera.position.copy(at).addScaledVector(back, arm).add(this.shake); camera.lookAt(at.x + this.shake.x * 0.6, at.y + this.shake.y * 0.6, at.z);
    const fov = spring(now.fov, this.fov + Math.min(16, Math.max(0, this.speed - 2) * 0.75), dt, 4);
    if (Math.abs(fov - camera.fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    this.focus = arm; camera.updateMatrixWorld();
  }
  dispose() { this.off.abort(); this.pointers.clear(); }
}
