// Moves a scanned person. The walk itself comes from the character-animation
// skill's Locomotion (feet that never slide); this file maps it onto the scans'
// 15 joints, fits the feet to uneven ground, lowers the hips when one foot needs
// it, keeps hands on objects and blends in the physical body after a knock.
import * as THREE from 'three/webgpu';
import { Locomotion, createMover, describe } from '../vendor/locomotion/index.js';
import { createGrip } from '../vendor/contact/contact.js';
import { ActiveBody } from './physics-world.js';

export const JOINTS = ['pelvis', 'chest', 'uaR', 'faR', 'haR', 'uaL', 'faL', 'haL', 'thR', 'shR', 'ftR', 'thL', 'shL', 'ftL', 'head'];
export const PARENT = [-1, 0, 1, 2, 3, 1, 5, 6, 0, 8, 9, 0, 11, 12, 1];
// Which of the walk's bones turns each joint. The scans' "R" side is at +X, which the walk calls L.
const DRIVER = ['hips', 'chest', 'upperL', 'lowerL', 'handL', 'upperR', 'lowerR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'head'];
const LEGS = [[8, 9, 10], [11, 12, 13]];
const LINKS = [[0, 1], [1, 14], [1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 7], [0, 8], [8, 9], [9, 10], [0, 11], [11, 12], [12, 13], [2, 5], [8, 11], [2, 14], [5, 14], [2, 8], [5, 11]];
const BODY = { thigh: 0.38, calf: 0.368, ankle: 0.092, hip: [0.095, 0, 0], ball: [0.022, 0.149] };

export function makeSkeleton({ rest, bind }) {
  const bones = rest.map((p, i) => { const b = new THREE.Bone(); b.name = JOINTS[i]; const up = PARENT[i] < 0 ? [0, 0, 0] : rest[PARENT[i]]; b.position.set(p[0] - up[0], p[1] - up[1], p[2] - up[2]); return b; });
  PARENT.forEach((p, i) => { if (p >= 0) bones[p].add(bones[i]); });
  return new THREE.Skeleton(bones, bind.map((m) => new THREE.Matrix4().fromArray(m)));
}

/** Bends thigh and shin so the ankle lands on `target`. Returns how far it fell short. */
export function solveLeg(hip, knee, target, { thigh = BODY.thigh, calf = BODY.calf } = {}) {
  const reach = new THREE.Vector3().subVectors(target, hip), want = reach.length(), d = Math.min(Math.max(want, Math.abs(thigh - calf) + 1e-4), thigh + calf - 1e-4);
  const axis = reach.divideScalar(want || 1), pole = new THREE.Vector3().subVectors(knee, hip);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-8) pole.set(0, 0, 1).addScaledVector(axis, -axis.z);
  pole.normalize();
  const along = (thigh * thigh - calf * calf + d * d) / (2 * d), out = Math.sqrt(Math.max(0, thigh * thigh - along * along));
  return { knee: new THREE.Vector3().copy(hip).addScaledVector(axis, along).addScaledVector(pole, out), ankle: new THREE.Vector3().copy(hip).addScaledVector(axis, d), short: Math.max(0, want - d) };
}

export class PersonMotion {
  /** `ground(x,z)` is height and `scale` the person's size; the walk runs at scale 1 inside. */
  constructor(skeleton, { ground = () => 0, scale = 1, x = 0, z = 0, yaw = 0 } = {}) {
    Object.assign(this, { skeleton, bones: skeleton.bones, scale });
    this.ground = (a, b) => ground(a * scale, b * scale) / scale;
    this.rest = skeleton.bones.map((b) => b.position.clone());
    this.mover = createMover({ x: x / scale, z: z / scale, yaw });
    this.walk = new Locomotion(describe(BODY), { x: x / scale, z: z / scale, yaw });
    this.world = JOINTS.map(() => new THREE.Vector3()); this.turn = JOINTS.map(() => new THREE.Quaternion());
    this.body = new ActiveBody(LINKS, this.ground);
    this.lift = this.ground(x / scale, z / scale); this.drop = 0; this.short = 0;
    this.planted = [false, false]; this.steps = []; this.grips = null; this.reach = 0; this.feet = [new THREE.Vector3(), new THREE.Vector3()];
  }
  get position() { return new THREE.Vector3(this.mover.x, this.lift, this.mover.z).multiplyScalar(this.scale); }
  get speed() { return Math.hypot(this.mover.vx, this.mover.vz) * this.scale; }
  get yaw() { return this.mover.yaw; }
  jump() { this.walk.jump(); }
  /** Hands that hold `prop`. Each hand: {side:'R'|'L', mesh, vertex, point, normal, orientation, pole}. */
  hold(prop, hands) {
    this.release(); if (!prop) return;
    const at = (n) => this.bones[JOINTS.indexOf(n)];
    this.grips = { prop, solver: createGrip(hands.map((h) => ({ ...h, shoulder: at(`ua${h.side}`), elbow: at(`fa${h.side}`), wrist: at(`ha${h.side}`) }))), weight: 0 };
  }
  release() { this.grips?.solver.restore(); this.grips = null; }
  knock(joint, impulse) { this.body.knock(this.world, JOINTS.indexOf(joint), impulse); }

  update(dt, { vx = 0, vz = 0, face } = {}) {
    this.grips?.solver.restore();
    const { walk, mover, world, turn, rest, scale } = this, steady = this.body.awake ? this.body.strength : 1;
    mover.update(dt, { vx: (vx / scale) * steady, vz: (vz / scale) * steady, face }, walk.grip);
    const pose = walk.update(dt, mover), ease = 1 - Math.exp(-dt * 12);
    this.lift += (this.ground(mover.x, mover.z) - this.lift) * ease;
    // Joint turns from the walk, positions chained from the body's own bone lengths.
    JOINTS.forEach((_, i) => {
      turn[i].copy(pose.world[DRIVER[i]]);
      if (PARENT[i] < 0) world[i].copy(pose.position).setY(pose.position.y + this.lift);
      else world[i].copy(rest[i]).applyQuaternion(turn[PARENT[i]]).add(world[PARENT[i]]);
    });
    // Feet: keep each one's height above flat ground, measured from the ground really under it.
    const goal = LEGS.map(([, , f]) => { const p = world[f].clone(); p.y += this.ground(p.x, p.z) - this.lift; return p; });
    // If a foot is out of reach, the hips come down to it.
    let need = 0;
    LEGS.forEach(([h], i) => {
      const flat = Math.hypot(goal[i].x - world[h].x, goal[i].z - world[h].z), leg = (BODY.thigh + BODY.calf) * 0.998, tall = Math.sqrt(Math.max(0, leg * leg - flat * flat));
      need = Math.max(need, world[h].y - goal[i].y - tall);
    });
    this.drop += (Math.min(0.35, need) - this.drop) * (need > this.drop ? 1 : ease);
    for (const p of world) p.y -= this.drop;
    this.short = 0;
    LEGS.forEach(([h, k, f], i) => {
      const s = solveLeg(world[h], world[k].clone(), goal[i]);
      aim(turn[h], world[h], world[k], s.knee); const ankle = rest[f].clone().applyQuaternion(turn[k]).add(s.knee);
      aim(turn[k], s.knee, ankle, s.ankle);
      world[k].copy(s.knee); world[f].copy(s.ankle); this.short = Math.max(this.short, s.short);
      // Lean the sole with the slope.
      const e = 0.12, slope = new THREE.Vector3(this.ground(goal[i].x - e, goal[i].z) - this.ground(goal[i].x + e, goal[i].z), 2 * e, this.ground(goal[i].x, goal[i].z - e) - this.ground(goal[i].x, goal[i].z + e)).normalize();
      turn[f].premultiply(new THREE.Quaternion().setFromUnitVectors(UP, slope));
      this.feet[i].copy(world[f]).multiplyScalar(scale);
      const down = world[f].y - this.ground(world[f].x, world[f].z) < BODY.ankle + 0.012;
      if (down && !this.planted[i]) this.steps.push({ side: i, position: this.feet[i].clone().setY(this.ground(world[f].x, world[f].z) * scale), speed: this.speed, yaw: this.yaw });
      this.planted[i] = down;
    });
    if (this.body.awake) this.limp(dt);
    this.pose();
    if (this.grips) { this.grips.weight = Math.min(1, this.grips.weight + dt * 3); this.contact = this.grips.solver.apply(this.grips.prop, this.grips.weight); }
  }
  /** Points each bone at where the physical body has it. */
  limp(dt) {
    const { body, world, turn } = this; body.step(dt, world);
    const points = body.now, was = world.map((p) => p.clone());
    world[0].copy(points[0]);
    const spin = new THREE.Quaternion().setFromUnitVectors(was[1].clone().lerp(was[14], 1).sub(was[0]).normalize(), points[14].clone().sub(points[0]).normalize());
    for (const i of [0, 1, 14]) turn[i].premultiply(spin);
    for (const [a, b] of [[2, 3], [3, 4], [5, 6], [6, 7], [8, 9], [9, 10], [11, 12], [12, 13]]) aimFrom(turn[a], was[b].clone().sub(was[a]), points[b].clone().sub(points[a]));
  }
  /** Writes world turns into the bones. */
  pose() {
    const back = new THREE.Quaternion();
    this.bones.forEach((b, i) => {
      if (PARENT[i] < 0) { b.position.copy(this.world[i]); b.quaternion.copy(this.turn[i]); }
      else b.quaternion.copy(back.copy(this.turn[PARENT[i]]).invert()).multiply(this.turn[i]);
    });
    this.bones[0].updateMatrixWorld(true);
  }
  takeSteps() { const s = this.steps; this.steps = []; return s; }
}
const UP = new THREE.Vector3(0, 1, 0);
const aimFrom = (q, from, to) => { if (from.lengthSq() > 1e-10 && to.lengthSq() > 1e-10) q.premultiply(new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize())); };
const aim = (q, start, was, now) => aimFrom(q, was.clone().sub(start), now.clone().sub(start));
