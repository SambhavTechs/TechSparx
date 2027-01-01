// Physics in fixed steps of 1/60 s, so the same input always gives the same result.
// Rapier (WASM) does the rigid bodies; if it cannot load, a small built-in solver
// takes over with the same calls. Ropes, car suspension and the limp/active body
// are always our own, so they behave the same with either.
import * as THREE from 'three/webgpu';

export const STEP = 1 / 60;
const GRAVITY = -9.81;
const V = () => new THREE.Vector3();

/* ------------------------------------------------- built-in rigid bodies */

class SimpleWorld {
  constructor(ground) { this.kind = 'built-in'; this.ground = ground; this.bodies = []; this.statics = []; }
  addStaticBox(position, half, yaw = 0) { const b = { p: position.clone(), h: half.clone(), yaw }; this.statics.push(b); return b; }
  addBody({ shape = 'box', half = new THREE.Vector3(0.25, 0.25, 0.25), position = V(), quaternion = new THREE.Quaternion(), mass = 1, friction = 0.6, bounce = 0.15 }) {
    const r = half.x, i = shape === 'ball' ? [0.4 * mass * r * r, 0.4 * mass * r * r, 0.4 * mass * r * r] : [half.y ** 2 + half.z ** 2, half.x ** 2 + half.z ** 2, half.x ** 2 + half.y ** 2].map((v) => (mass * v) / 3);
    const body = {
      shape, half: half.clone(), position: position.clone(), quaternion: quaternion.clone(), velocity: V(), spin: V(), mass, inertia: new THREE.Vector3(...i), friction, bounce, asleep: 0,
      radius: shape === 'ball' ? r : half.length(),
      push(impulse, at = null) { this.asleep = 0; this.velocity.addScaledVector(impulse, 1 / this.mass); if (at) turn(this, V().copy(at).sub(this.position).cross(impulse)); },
      moveTo(p, q) { this.position.copy(p); if (q) this.quaternion.copy(q); this.velocity.set(0, 0, 0); this.spin.set(0, 0, 0); this.asleep = 0; },
    };
    this.bodies.push(body); return body;
  }
  remove(body) { this.bodies = this.bodies.filter((b) => b !== body); this.statics = this.statics.filter((b) => b !== body); }
  step(dt) {
    for (const b of this.bodies) {
      if (b.asleep > 40) continue;
      b.velocity.y += GRAVITY * dt;
      b.position.addScaledVector(b.velocity, dt);
      const w = b.spin.length();
      if (w > 1e-6) b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V().copy(b.spin).divideScalar(w), w * dt)).normalize();
      for (let pass = 0; pass < 4; pass++) for (const c of this.contacts(b)) resolve(b, c, pass === 0);
      b.velocity.multiplyScalar(0.999); b.spin.multiplyScalar(0.985);
      b.asleep = b.velocity.lengthSq() < 0.006 && b.spin.lengthSq() < 0.02 ? b.asleep + 1 : 0;
    }
    for (let i = 0; i < this.bodies.length; i++) for (let j = i + 1; j < this.bodies.length; j++) bump(this.bodies[i], this.bodies[j]);
  }
  contacts(b) {
    const points = [], out = [];
    if (b.shape === 'ball') points.push(V());
    else for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) points.push(V().set(x, y, z).multiply(b.half).applyQuaternion(b.quaternion));
    const r = b.shape === 'ball' ? b.half.x : 0;
    for (const arm of points) {
      const p = V().copy(b.position).add(arm), floor = this.ground(p.x, p.z);
      if (p.y - r < floor) out.push({ arm: arm.clone().setY(arm.y - r), normal: V().set(0, 1, 0), deep: floor - (p.y - r) });
      for (const s of this.statics) {
        const q = V().copy(p).sub(s.p).applyAxisAngle(UP, -s.yaw), gap = [s.h.x + r - Math.abs(q.x), s.h.y + r - Math.abs(q.y), s.h.z + r - Math.abs(q.z)];
        if (Math.min(...gap) <= 0) continue;
        const k = gap.indexOf(Math.min(...gap)), n = V(); n.setComponent(k, Math.sign(q.getComponent(k)) || 1); n.applyAxisAngle(UP, s.yaw);
        out.push({ arm: arm.clone().addScaledVector(n, -r), normal: n, deep: gap[k] });
      }
    }
    return out;
  }
  dispose() { this.bodies = []; this.statics = []; }
}
const UP = new THREE.Vector3(0, 1, 0);
const turn = (b, torque) => { const local = torque.applyQuaternion(b.quaternion.clone().invert()).divide(b.inertia).applyQuaternion(b.quaternion); b.spin.add(local); };
const grip = (b, arm, n) => { const t = arm.clone().cross(n).applyQuaternion(b.quaternion.clone().invert()).divide(b.inertia).applyQuaternion(b.quaternion).cross(arm); return 1 / (1 / b.mass + t.dot(n)); };
function resolve(b, { arm, normal, deep }, move) {
  const speed = V().copy(b.spin).cross(arm).add(b.velocity), into = speed.dot(normal);
  if (move) b.position.addScaledVector(normal, Math.max(0, deep - 0.002) * 0.35);
  if (into >= 0) return;
  const j = -(1 + (into < -0.8 ? b.bounce : 0)) * into * grip(b, arm, normal), hit = V().copy(normal).multiplyScalar(j);
  b.velocity.addScaledVector(hit, 1 / b.mass); turn(b, V().copy(arm).cross(hit));
  const slide = V().copy(b.spin).cross(arm).add(b.velocity); slide.addScaledVector(normal, -slide.dot(normal));
  const fast = slide.length(); if (fast < 1e-5) return;
  slide.divideScalar(fast);
  const f = slide.clone().multiplyScalar(-Math.min(fast * grip(b, arm, slide), b.friction * j));
  b.velocity.addScaledVector(f, 1 / b.mass); turn(b, V().copy(arm).cross(f));
}
function bump(a, b) {
  const d = V().copy(b.position).sub(a.position), gap = a.radius * 0.8 + b.radius * 0.8 - d.length();
  if (gap <= 0 || (a.asleep > 40 && b.asleep > 40)) return;
  const n = d.lengthSq() > 1e-9 ? d.normalize() : V().set(0, 1, 0), total = a.mass + b.mass;
  a.position.addScaledVector(n, -gap * 0.5 * b.mass / total); b.position.addScaledVector(n, gap * 0.5 * a.mass / total);
  const into = V().copy(b.velocity).sub(a.velocity).dot(n);
  if (into < 0) { const j = (-1.15 * into) / (1 / a.mass + 1 / b.mass); a.velocity.addScaledVector(n, -j / a.mass); b.velocity.addScaledVector(n, j / b.mass); a.asleep = b.asleep = 0; }
}

/* ---------------------------------------------------------------- Rapier */

class RapierWorld {
  constructor(R, ground, area) {
    this.kind = 'Rapier'; this.R = R; this.world = new R.World({ x: 0, y: GRAVITY, z: 0 }); this.world.timestep = STEP; this.bodies = [];
    // The ground as a height field: rows run along +Z, columns along +X.
    const n = 64, heights = new Float32Array((n + 1) * (n + 1));
    for (let col = 0; col <= n; col++) for (let row = 0; row <= n; row++) heights[col * (n + 1) + row] = ground((col / n - 0.5) * area, (row / n - 0.5) * area);
    this.world.createCollider(R.ColliderDesc.heightfield(n, n, heights, { x: area, y: 1, z: area }).setFriction(0.9));
  }
  addStaticBox(p, h, yaw = 0) {
    const c = this.world.createCollider(this.R.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(p.x, p.y, p.z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }));
    return { collider: c };
  }
  addBody({ shape = 'box', half = new THREE.Vector3(0.25, 0.25, 0.25), position = V(), quaternion = new THREE.Quaternion(), mass = 1, friction = 0.6, bounce = 0.15 }) {
    const { R, world } = this, rigid = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setRotation(quaternion).setCcdEnabled(true));
    const d = shape === 'ball' ? R.ColliderDesc.ball(half.x) : shape === 'capsule' ? R.ColliderDesc.capsule(half.y, half.x) : R.ColliderDesc.cuboid(half.x, half.y, half.z);
    world.createCollider(d.setMass(mass).setFriction(friction).setRestitution(bounce), rigid);
    const body = {
      shape, half: half.clone(), rigid, mass, position: position.clone(), quaternion: quaternion.clone(), velocity: V(),
      push(j, at = null) { at ? rigid.applyImpulseAtPoint(j, at, true) : rigid.applyImpulse(j, true); },
      moveTo(p, q) { rigid.setTranslation(p, true); if (q) rigid.setRotation(q, true); rigid.setLinvel({ x: 0, y: 0, z: 0 }, true); rigid.setAngvel({ x: 0, y: 0, z: 0 }, true); this.position.copy(p); if (q) this.quaternion.copy(q); },
    };
    this.bodies.push(body); return body;
  }
  remove(b) { if (b.rigid) this.world.removeRigidBody(b.rigid); else if (b.collider) this.world.removeCollider(b.collider, true); this.bodies = this.bodies.filter((x) => x !== b); }
  step() { this.world.step(); for (const b of this.bodies) { b.position.copy(b.rigid.translation()); b.quaternion.copy(b.rigid.rotation()); b.velocity.copy(b.rigid.linvel()); } }
  dispose() { this.world.free(); this.bodies = []; }
}

let rapier = null;
async function loadRapier(wait = 8000) {
  rapier ??= (async () => { const R = await import('@dimforge/rapier3d-compat'); const api = R.default?.World ? R.default : R; await api.init(); return api; })();
  return Promise.race([rapier, new Promise((_, no) => setTimeout(() => no(new Error('Rapier took too long')), wait))]);
}
/** `ground(x, z)` is the height of the floor. */
export async function createPhysics({ ground = () => 0, area = 240, simple = false } = {}) {
  if (!simple) try { return new RapierWorld(await loadRapier(), ground, area); } catch (error) { rapier = null; console.warn('Using the built-in physics:', error.message); }
  return new SimpleWorld(ground);
}

/* ----------------------------------------------------------- soft cables */

/** A cable with weight: points joined by fixed lengths, pinned at both ends. */
export class Rope {
  constructor(from, to, { slack = 1.18, points = 16, radius = 0.004, floor = () => -Infinity } = {}) {
    this.a = from.clone(); this.b = to.clone(); this.floor = floor; this.radius = radius; this.slack = slack;
    this.now = []; this.was = [];
    for (let i = 0; i < points; i++) { const p = V().lerpVectors(from, to, i / (points - 1)); p.y += Math.sin((i / (points - 1)) * Math.PI) * from.distanceTo(to) * 0.3; this.now.push(p); this.was.push(p.clone()); }
    this.measure();
  }
  measure() { this.length = Math.max(0.02, this.a.distanceTo(this.b)) * this.slack; this.link = this.length / (this.now.length - 1); this.still = 0; }
  pin(from, to) { if (from.distanceToSquared(this.a) + to.distanceToSquared(this.b) < 1e-12) return; this.a.copy(from); this.b.copy(to); this.measure(); }
  /** False once it has come to rest, so nothing is redrawn for a hanging cable. */
  step(dt) {
    if (this.still > 50) return false;
    const { now, was } = this, last = now.length - 1; let moved = 0;
    for (let i = 1; i < last; i++) {
      const p = now[i], keep = p.clone();
      p.addScaledVector(V().copy(p).sub(was[i]), 0.94); p.y += GRAVITY * 0.35 * dt * dt; was[i].copy(keep);
    }
    for (let pass = 0; pass < 14; pass++) {
      now[0].copy(this.a); now[last].copy(this.b);
      for (let i = 0; i < last; i++) {
        const d = V().copy(now[i + 1]).sub(now[i]), l = d.length() || 1e-6, fix = (l - this.link) / l, A = i === 0 ? 0 : 1, B = i + 1 === last ? 0 : 1, sum = A + B || 1;
        now[i].addScaledVector(d, (fix * A) / sum); now[i + 1].addScaledVector(d, (-fix * B) / sum);
      }
      for (let i = 1; i < last; i++) now[i].y = Math.max(now[i].y, this.floor(now[i].x, now[i].z) + this.radius);
    }
    for (let i = 1; i < last; i++) moved = Math.max(moved, now[i].distanceToSquared(was[i]));
    this.still = moved < 1e-10 ? this.still + 1 : 0;
    return true;
  }
}

/* ---------------------------------------------------------------- vehicle */

/** A car body on four springs. Steering follows a bicycle model; the springs give dive, squat and roll. */
export class Vehicle {
  constructor({ position = V(), yaw = 0, ground = () => 0, base = 2.7, track = 1.6, mass = 1400, radius = 0.33, travel = 0.16 } = {}) {
    Object.assign(this, { ground, base, track, mass, radius, travel, yaw, speed: 0, steer: 0, roll: 0, pitch: 0, turned: 0 });
    this.rates = { y: 0, roll: 0, pitch: 0 };
    this.position = position.clone(); this.position.y = ground(position.x, position.z) + radius;
    this.quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    this.stiff = (mass * 9.81) / (4 * travel * 0.5); this.damp = 2 * 0.32 * Math.sqrt(this.stiff * mass / 4);
    this.wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]) => ({ x: (x * track) / 2, z: (z * base) / 2, drop: 0, front: z > 0, position: V(), contact: false }));
  }
  /** gas and brake 0 to 1, steer -1 (right) to 1 (left). */
  step(dt, { gas = 0, brake = 0, steer = 0 } = {}) {
    this.steer += (steer * 0.55 / (1 + Math.abs(this.speed) * 0.06) - this.steer) * Math.min(1, dt * 7);
    const was = this.speed, drag = 0.0045 * this.speed * Math.abs(this.speed) + 0.12 * this.speed;
    this.speed += (gas * 5.2 - drag) * dt;
    if (brake) this.speed = this.speed > 0.1 ? Math.max(0, this.speed - brake * 8.5 * dt) : Math.max(-4, this.speed - brake * 2.5 * dt);
    const along = (this.speed - was) / dt, rate = (this.speed * Math.tan(this.steer)) / this.base;
    this.yaw += rate * dt;
    this.position.x += Math.sin(this.yaw) * this.speed * dt; this.position.z += Math.cos(this.yaw) * this.speed * dt;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw); let lift = 0, rollTurn = 0, pitchTurn = 0;
    for (const w of this.wheels) {
      const x = this.position.x + w.x * c + w.z * s, z = this.position.z - w.x * s + w.z * c;
      const corner = this.position.y + w.x * this.roll - w.z * this.pitch, floor = this.ground(x, z) + this.radius;
      const squeeze = Math.min(this.travel, Math.max(0, floor - corner + this.travel * 0.5)), push = this.rates.y + w.x * this.rates.roll - w.z * this.rates.pitch;
      const force = squeeze > 0 ? Math.max(0, this.stiff * squeeze - this.damp * push) : 0;
      lift += force; rollTurn += force * w.x; pitchTurn -= force * w.z;
      w.contact = squeeze > 0; w.drop = Math.max(-this.travel, Math.min(this.travel, floor - corner)); w.position.set(x, floor - this.radius, z);
    }
    rollTurn += this.mass * this.speed * rate * 0.45 * -1; pitchTurn -= this.mass * along * 0.35;
    this.rates.y += (lift / this.mass + GRAVITY) * dt; this.rates.roll += (rollTurn / (this.mass * 0.45)) * dt; this.rates.pitch += (pitchTurn / (this.mass * 1.4)) * dt;
    this.position.y += this.rates.y * dt; this.roll += this.rates.roll * dt; this.pitch += this.rates.pitch * dt;
    this.turned += (this.speed * dt) / this.radius;
    this.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
  }
}

/* --------------------------------------------------------- limp / active body */

/**
 * A body of joined points. `strength` is how hard the muscles hold the animated
 * pose: 1 follows it, 0 is fully limp. After a knock it drops and slowly returns.
 */
export class ActiveBody {
  constructor(links, ground) { this.links = links; this.ground = ground; this.now = null; this.was = null; this.strength = 1; this.recover = 0.9; this.awake = false; }
  knock(joints, index, impulse) {
    this.now = joints.map((p) => p.clone()); this.was = joints.map((p) => p.clone());
    this.now.forEach((p, i) => { const near = Math.max(0.12, 1 - joints[i].distanceTo(joints[index]) * 1.4); this.was[i].addScaledVector(impulse, -near * STEP); });
    this.lengths = this.links.map(([a, b]) => joints[a].distanceTo(joints[b]));
    this.strength = Math.max(0, 0.75 - impulse.length() * 0.16); this.awake = true;
  }
  step(dt, pose) {
    if (!this.awake) return;
    this.strength = Math.min(1, this.strength + this.recover * dt * (0.25 + this.strength));
    const pull = this.strength ** 2 * 0.4;
    this.now.forEach((p, i) => {
      const keep = p.clone();
      p.addScaledVector(V().copy(p).sub(this.was[i]), 0.97); p.y += GRAVITY * (1 - this.strength) * dt * dt; this.was[i].copy(keep); p.lerp(pose[i], pull);
    });
    for (let pass = 0; pass < 10; pass++) {
      this.links.forEach(([a, b], i) => { const d = V().copy(this.now[b]).sub(this.now[a]), l = d.length() || 1e-6, k = ((l - this.lengths[i]) / l) * 0.5; this.now[a].addScaledVector(d, k); this.now[b].addScaledVector(d, -k); });
      for (const p of this.now) p.y = Math.max(p.y, this.ground(p.x, p.z) + 0.05);
    }
    if (this.strength >= 1 && this.now.every((p, i) => p.distanceToSquared(pose[i]) < 4e-4)) this.awake = false;
  }
}
