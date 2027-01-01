import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, follow, lerp, smooth, smoothest, softPlus, wrap01, wrapAngle } from './curves.js';
import { FOOTING, LEG_SHAPE, closest, foothold, sidestep } from './footing.js';
import { GRAVITY, REFERENCE_LEG, flight, gaitAt } from './gaits.js';
import { ballistic, deepest, glide, rebound, sinks, touchdown, windup } from './leap.js';
import { LIMITS, RAD, limit } from './limits.js';
import { BONES } from './pose.js';

// Code-driven walking, running and jumping for a biped. There are no clips and
// no pose filter. One phase clock runs both legs, the trunk and the arms.
//
//   stance  the foot is locked to a point in the world and rolls from heel to
//           ball to toe. Inverse kinematics bends the knee to reach it.
//   swing   the hip and knee angles are driven, the foot follows from forward
//           kinematics. Each joint leaves with the angle, speed and
//           acceleration it had at toe-off and arrives with the ones the
//           planted leg will need at touchdown.
//
// Axes: +Y up, +Z forward, +X the character's left. Metres, seconds, radians.
// Every bone of the rig rests with an identity rotation while standing upright
// with the arms down, so an angle in the code is an anatomical angle.

const TAU = Math.PI * 2;
const MAX_STEP = 1 / 120;
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);
const FEEL = {
  tempo: 0.07, // smoothing of the travel velocity used for the gait
  engage: 0.13, // blending the cycle in from standing still and out again
  facing: 0.07, // the body follows the facing of the game
  surge: 0.24, // seconds of speeding up the choice of the gait looks ahead
  lead: 0.1, // seconds of turning a foot is placed ahead of the body
  openIn: 42 * RAD, // the pelvis turns this far past a standing foot, over its inside
  openOut: 58 * RAD, // and away from it
  slip: 0.045, // seconds over which a leg in the air takes over a new plan
  wait: 0.05,
  intent: 0.22, // seconds the hips look ahead
  hips: 0.12, // turning the pelvis towards the direction of travel
  lean: 0.13,
  arms: 0.17, // the arms and the trunk take up a new way of moving
  gaze: 0.13,
  leanGain: 0.55, // share of the physically balanced lean angle
  maxLean: 15 * RAD,
  stay: 0.2, // share of the stance a foot is held down for when it is the only one
  leave: 0.12, // the same while the other foot stands as well
  coast: 0.025, // seconds a joint takes to stop when nothing drives it
  spare: 3, // degrees a knee may be straighter in the air than at its landing
  yield: 8, // degrees over which it eases into that
  sag: 0.07, // of the leg length, how far the pelvis comes down to keep a foot on the floor
  give: 0.04, // metres the pelvis comes down for a long step
  reach: 0.03, // metres over which the pelvis gives way before a leg is straight
  brink: [0.04, 0.08], // seconds ahead at which a leg may run out of length
  trust: 4, // how much less a guess counts per second it looks ahead
  settle: [0.01, 0.06], // seconds for the pelvis to give way and to come back up
  foresight: 0.13, // seconds a change of speed or direction is expected to go on
  brace: 11, // more degrees of it while braking hard
  heel: 0.3, // seconds a heel stays up after the ankle ran out of range
  shift: 0.03, // seconds in which the roll of a foot leaves the clock for the body
  roll: 22, // radians per second a planted foot may roll at most
  lower: 5.5, // and lower its heel
  straightest: [10, 14], // degrees of knee flexion kept at full reach, walking and running
  stepError: 0.085, // metres a resting foot may be off before it steps
  stepYaw: 32 * RAD,
  plan: 0.025, // seconds in which a foothold moves to a better spot
  aside: 0.008, // seconds it takes to move a leg out of the way
  shy: 0.05, // metres before that at which a leg starts to give way
  cut: 0.08, // metres a leg swings wider while the body changes direction
  replan: 0.5, // share of the swing in which a foot may change that side
  ownSide: 0.3, // metres of detour a foot takes to pass the other one on its own side
  apart: 0.018, // metres of air kept between the legs
  lock: 4, // degrees of knee bend a standing leg is about to have left when it lifts
  cross: 16, // degrees a standing leg may lean across the body before it lifts
};
// Jumping and hopping. Lengths are for a leg of 0.93 m.
const LEAP = {
  depth: [0.1, 0.5, 0.3], // crouch: the least, more per metre of height, the most
  absorb: [0.05, 0.42, 0.26], // the same for the landing
  one: 0.62, // a single leg bends less
  toes: 50, // degrees the heel is up at take-off
  ball: 16, // and at touchdown
  off: 17, // degrees of knee flexion at take-off
  on: 22, // and at touchdown
  pushed: 27, // the same at the take-off of a leap, where the body moves on
  force: 2.4, // times gravity a leg pushes a leap up with at most
  heel: 0.8, // share of the crouch at which the heels start to rise
  hop: 0.27, // seconds on the floor between two hops, more for higher ones
  sink: [0.27, 0.19], // metres the legs give at most between two of them, both legs or one
  over: 0.9, // how far the body moves over a single foot
  back: 0.42, // metres the hips go back for each metre they go down
  bow: 2, // radians the trunk bends forward for each metre
  coast: 0.028, // seconds a joint takes to stop after the push
  land: 0.2, // share of the joint speed of the landing a leg already has
  stride: 0.42, // longest push from one step, in seconds
  behind: 0.42, // of the leg length, how far a foot may trail as it leaves
  pace: 2.6, // a leap uses at least the stride of this speed
  spin: 6, // radians per second a body turns in the air at most
  turn: 0.3, // share of the usual room for a turn while the feet push
  twist: 1, // radians the shoulders may turn ahead of the hips
  patience: 0.5, // seconds a jump waits for a turn to end
  steady: 7, // m/s² of speeding up or braking at which it waits as well
  still: 1.5, // the same for a jump on the spot
  risen: 0.05, // metres below standing at which a landing counts as over
  shortest: 0.16, // seconds a foot needs at least to push the body up again
  single: 0.4, // metres one leg can throw a body up at most
  fast: 2, // hopping along on one leg ends at this speed
  moving: 0.5, // from this speed on a jump comes out of a step
};
const HANG = { flex: 14, knee: 78, ankle: 14 }; // the leg that does not hop
const TRAIL = { flex: -10, knee: 62, ankle: 20 }; // the leg behind as a leap comes down
// What the arms and the trunk do while standing. They ease from here into the
// gait and from one gait into another.
const REST = { shoulder: 1.5, shoulderSwing: 0, elbow: 11, elbowSwing: 0, abduct: 6.5, inward: 9, lean: 0, chestYaw: 0 };
// Delays in cycles. The pelvis leads, then the chest, shoulder, elbow, wrist.
export const FOLLOW_THROUGH = Object.freeze({ chest: 0.025, shoulder: 0.045, elbow: 0.1, wrist: 0.16 });
// Share of the planted leg's joint speed a foot already has when it lands. The
// rest is the impact, which a real knee takes up as well.
const LANDING = 0.5;
// Share of the leg length kept back while a foot in the air is out of reach.
const SOFT = 0.03;
const STEP = 1 / 120;
// Look this many steps ahead for a joint that is about to reach its end.
const AHEAD = { ankle: 3.5, knee: 4, hip: 4, lock: 5 };
const cos = (cycles) => Math.cos(TAU * cycles);

const e = new Euler(),
  m4 = new Matrix4(),
  ax = new Vector3(),
  ay = new Vector3(),
  az = new Vector3(),
  va = new Vector3(),
  vb = new Vector3(),
  qa = new Quaternion(),
  qb = new Quaternion();

// Angles of one leg: hip flexion, abduction and twist, knee flexion, then the
// foot relative to the shin (plantar flexion, roll, yaw) and the toe hinge.
const FLEX = 0,
  ABDUCT = 1,
  TWIST = 2,
  KNEE = 3,
  ANKLE = 4,
  ROLL = 5,
  FOOT_YAW = 6,
  TOE = 7,
  COUNT = 8;

function decodeLeg(a, yaw, thigh, shin, foot, toe) {
  thigh.setFromAxisAngle(Y, yaw).multiply(qa.setFromEuler(e.set(-a[FLEX], a[TWIST], a[ABDUCT], 'XZY')));
  shin.copy(thigh).multiply(qa.setFromAxisAngle(X, a[KNEE]));
  foot.copy(shin).multiply(qa.setFromEuler(e.set(a[ANKLE], a[FOOT_YAW], a[ROLL], 'XZY')));
  toe.copy(foot).multiply(qa.setFromAxisAngle(X, -a[TOE]));
}
function encodeLeg(a, yaw, thigh, knee, foot, toe) {
  qa.setFromAxisAngle(Y, -yaw).multiply(thigh);
  e.setFromQuaternion(qa, 'XZY');
  a[FLEX] = -e.x;
  a[ABDUCT] = e.z;
  a[TWIST] = e.y;
  a[KNEE] = knee;
  qb.copy(thigh).multiply(qa.setFromAxisAngle(X, knee)).invert().multiply(foot);
  e.setFromQuaternion(qb, 'XZY');
  a[ANKLE] = e.x;
  a[ROLL] = e.z;
  a[FOOT_YAW] = e.y;
  a[TOE] = toe;
}

export class Locomotion {
  // `body` comes from measure() or describe() in rig.js.
  constructor(body, { style = {}, x = 0, z = 0, yaw = 0 } = {}) {
    this.body = body;
    this.leg = body.thigh + body.calf + body.ankle;
    this.scale = this.leg / REFERENCE_LEG;
    this.straight = this.#span(2);
    this.reach = this.#span(FEEL.straightest[0]);
    this.style = { bounce: 1, arms: 1, lean: 0, width: 0, hips: 1, cadence: 1, elbow: 0, ...style };
    this.gait = {};
    this.pose = {
      position: new Vector3(),
      world: Object.fromEntries(BONES.map((name) => [name, new Quaternion()])),
    };
    const side = (sign, offset) => ({
      sign,
      offset,
      swinging: false,
      x: 0,
      z: 0,
      yaw: 0,
      ankle: new Vector3(),
      pitch: 0,
      contact: 'flat',
      s: 0,
      from: 0,
      angles: new Float64Array(COUNT),
      history: [new Float64Array(COUNT), new Float64Array(COUNT), new Float64Array(COUNT)],
      start: new Float64Array(COUNT),
      hang: Array.from({ length: COUNT }, () => ({ x: 0, v: 0 })),
      rate: new Float64Array(COUNT),
      path: new Float64Array(COUNT),
      bend: new Float64Array(COUNT),
      ends: [new Float64Array(COUNT), new Float64Array(COUNT)],
      pitches: [0, 0, 0],
      pitch0: 0,
      swept: 0,
      push: 0,
      pitchRate: 0,
      target: { x: 0, z: 0, yaw: 0 },
      planned: [{ x: 0, v: 0 }, { x: 0, v: 0 }, { x: 0, v: 0 }],
      fresh: false,
      hand: 0, // ticks for which a new plan is still being taken over
      slip: Array.from({ length: COUNT }, () => ({ x: 0, v: 0, was: 0, rate: 0 })),
      shift: { x: 0, v: 0 },
      pivot: { x: 0, v: 0 },
      bow: { x: 0, v: 0 },
      aside: [{ x: 0, v: 0 }, { x: 0, v: 0 }],
      way: 0,
      rel: 0,
      near: 0.5,
      px: 0,
      pz: 0,
      held: 0,
      p: 0,
      hung: false,
      since: 0,
      high: 0,
      dash: { x: 0, z: 0 },
    });
    this.legs = [side(1, 0), side(-1, 0.5)];
    this.reset(x, z, yaw);
  }

  reset(x = 0, z = 0, yaw = 0) {
    this.phase = 0;
    this.time = 0;
    this.active = false;
    this.backwards = false;
    this.root = { x, z, yaw, vx: 0, vz: 0, look: yaw };
    this.vx = { x: 0, v: 0 };
    this.vz = { x: 0, v: 0 };
    this.turn = { x: 0, v: 0 };
    this.hips = { x: 0, v: 0 };
    this.sideways = { x: 0, v: 0 };
    this.engaged = { x: 0, v: 0 };
    this.drop = { x: 0, v: 0 };
    this.leanX = { x: 0, v: 0 };
    this.leanZ = { x: 0, v: 0 };
    this.look = { x: 0, v: 0 };
    this.facing = { x: yaw, v: 0 };
    this.pelvisYaw = { x: yaw, v: 0 };
    this.lag = 0;
    this.upper = Object.fromEntries(Object.entries(REST).map(([key, x]) => [key, { x, v: 0 }]));
    this.hurry = { x: 0, v: 0 };
    this.surge = { x: 0, v: 0 };
    this.ahead = { x: 1, v: 0 };
    this.brace = { x: 0, v: 0 };
    this.cutting = { x: 0, v: 0 };
    this.stretch = 0;
    this.travel = 0;
    this.lastYaw = yaw;
    this.asked = this.leap = this.bound = this.path = null;
    this.clock = this.low = this.base = 0;
    this.heights = [0, 0, 0];
    this.over = { x: 0, v: 0 };
    this.swing = { x: 0, v: 0 };
    this.fold = { x: 0, v: 0 };
    for (const leg of this.legs) {
      leg.swinging = false;
      leg.pivot.x = leg.pivot.v = leg.shift.x = leg.shift.v = leg.held = leg.pitch = 0;
      leg.pitches.fill(0);
      this.#neutral(leg, x, z, yaw, leg);
    }
    this.#step(MAX_STEP, this.root);
    for (const leg of this.legs) for (const h of leg.history) h.set(leg.angles);
  }

  // Call once per frame with the state the game already owns: position, facing
  // and velocity on the ground plane. `look` turns the head (optional).
  update(dt, next) {
    if (!(dt > 0)) return this.pose;
    const from = { ...this.root },
      n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9)),
      now = {};
    const turn = wrapAngle(next.yaw - from.yaw),
      look = next.look ?? next.yaw,
      lookTurn = wrapAngle(look - from.look);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      now.x = lerp(from.x, next.x, t);
      now.z = lerp(from.z, next.z, t);
      now.vx = lerp(from.vx, next.vx, t);
      now.vz = lerp(from.vz, next.vz, t);
      now.yaw = from.yaw + turn * t;
      now.look = from.look + lookTurn * t;
      this.#step(dt / n, now);
    }
    this.root = { ...now };
    return this.pose;
  }

  // Jump `height` metres off the toes. Standing, both feet push and land, moving
  // one foot pushes and the other one lands. 'left' and 'right' hop on that
  // foot, or leap off it at a run. A jump starts with the
  // next foot that can push and lands where the body is going to be. `times`
  // repeats a jump on the spot or a hop without a rest. A leap out of a walk or
  // a run goes back to the stride, so it is always a single one.
  jump({ height = 0.35, feet = 'any', times = 1 } = {}) {
    if (!(times >= 1)) return;
    this.asked = { since: this.time, height: clamp(height, 0.02, 0.8), times, feet: feet === 'left' ? [this.legs[0]] : feet === 'right' ? [this.legs[1]] : this.legs };
  }
  // The next landing is the last one.
  land() {
    this.asked = null;
    if (this.leap) this.leap.times = 1;
  }
  get airborne() {
    return this.legs.every((leg) => leg.swinging);
  }
  // How well the body can still change its way. From the push to the landing
  // there is nothing to steer with, between two hops there is a little.
  get grip() {
    if (this.leap && this.leap.stage !== 'air') return this.leap.landed ? 0.3 : this.leap.away ? 0.1 : 0.02;
    return this.leap || this.bound ? 0.1 : 1;
  }

  // Hip to ankle with the knee bent by so many degrees.
  #span(degrees) {
    const { thigh, calf } = this.body;
    return Math.sqrt(thigh ** 2 + calf ** 2 + 2 * thigh * calf * Math.cos(degrees * RAD));
  }

  // Resting place of a foot. Slightly wider than the hips, toes a little out.
  #neutral(leg, x, z, yaw, out) {
    const half = this.body.hip[0] * 1.08 + this.style.width / 2,
      back = this.body.hip[2] - 0.028 * this.scale,
      s = Math.sin(yaw),
      c = Math.cos(yaw);
    out.x = x + c * leg.sign * half + s * back;
    out.z = z - s * leg.sign * half + c * back;
    out.yaw = yaw + leg.sign * 8 * RAD;
    return out;
  }

  // Pelvis at a phase and root position. A pure function, so a landing can be
  // solved against the pelvis as it will be at that moment.
  #pelvis(phase, x, z, yaw, out, drop = this.drop.x, later = 0) {
    const g = this.gait,
      on = this.engaged.x,
      half = g.duty / 2,
      { hip } = this.body;
    const support = lerp(0.31, half, g.run);
    const wave =
      g.walkBounce * cos(2 * (phase - 0.31)) + (g.run > 0 ? g.run * flight(phase, g.duty, g.cadence) : 0);
    // A jump sets the height itself. After the landing it fades out of the gait.
    const y = this.path ? this.path.at(this.clock + later) : 0,
      set = this.leap || this.bound,
      deep = Math.max(0, this.base - y),
      low = (deep * deep) / (deep + 0.02),
      height = this.leg * lerp(0.996, g.hipHeight, set ? 0 : on) + (set ? 0 : this.style.bounce * on * wave) - (this.leap ? 0 : drop) + y;
    if (later === 0) this.low = low;
    out.yaw = yaw - on * this.style.hips * g.pelvisYaw * RAD * cos(phase - lerp(0, -0.05, g.run));
    out.list = on * this.style.hips * g.pelvisList * RAD * cos(phase - lerp(0.13, half, g.run));
    out.tilt = (on * g.pelvisTilt + 0.35 * (this.leanPitch / RAD)) * RAD + on * 1.2 * RAD * cos(2 * (phase - 0.05)) + 0.5 * LEAP.bow * low;
    const sway = on * g.sway * cos(phase - support) + this.idleSway + this.over.x;
    const back = LEAP.back * low,
      lift = this.leg * 0.32,
      s = Math.sin(yaw),
      c = Math.cos(yaw);
    out.q.setFromEuler(e.set(out.tilt, out.yaw, out.list, 'YXZ'));
    out.p.set(x + c * sway - s * back + lift * this.leanX.x, height, z - s * sway - c * back + lift * this.leanZ.x);
    out.p.y -= hip[1];
    out.drop = drop;
    return out;
  }

  #hipJoint(leg, pelvis, out) {
    const { hip } = this.body;
    return out.set(leg.sign * hip[0], hip[1], hip[2]).applyQuaternion(pelvis.q).add(pelvis.p);
  }

  // Foot pitch through stance, toes-up positive. Land, flatten, rise.
  #pitch(u) {
    const g = this.gait;
    const land = g.landPitch * (1 - smooth(u / g.flatAt)),
      t = clamp((u - g.riseAt) / (1 - g.riseAt), 0, 1.2);
    // A corrective step on the spot hardly rolls.
    const roll = this.engaged.x * lerp(0.45, 1, smooth(this.travel / 0.9));
    return roll * (land - g.offPitch * Math.pow(t, g.rise)) * RAD;
  }

  // Share of the stance that is over. The clock leads, but the heel must rise
  // when the body has passed the foot, not when a timer says so. While speeding
  // up or braking the two differ.
  #progress(leg, u, root, heading, speed) {
    const g = this.gait,
      moving = smooth((speed - 0.2) / 0.8);
    if (moving === 0) return u;
    const travel = Math.max((speed * g.duty) / g.cadence, 0.25 * this.leg),
      { hip } = this.body,
      half = leg.sign * hip[0],
      x = root.x + Math.cos(heading) * half + Math.sin(heading) * hip[2] - leg.x,
      z = root.z - Math.sin(heading) * half + Math.cos(heading) * hip[2] - leg.z;
    const passed = clamp(g.reach + (x * this.vx.x + z * this.vz.x) / speed / travel, 0, 1.2);
    return lerp(u, passed, moving * smooth((Math.max(u, passed - 0.25) - 0.2) / 0.35));
  }

  // Put the ankle where the rolling foot carries it. The sole rolls over the
  // heel, lies flat, hinges at the ball and at the end rolls over the toes.
  #roll(plant, pitch, out) {
    const { ankle, ball, rear, front } = this.body;
    let forward, up;
    out.toe = 0;
    if (pitch >= 0) {
      rear(pitch, spot);
      forward = spot.forward;
      up = spot.up;
      out.contact = pitch > 0.6 * RAD ? 'heel' : 'flat';
    } else {
      const p = -pitch,
        over = softPlus(p - 46 * RAD, 14 * RAD),
        rise = ankle - ball[0];
      front(-over, spot);
      forward = ball[1] + spot.forward - ball[1] * Math.cos(p) + rise * Math.sin(p);
      up = spot.up + ball[1] * Math.sin(p) + rise * Math.cos(p);
      out.toe = p - over;
      out.contact = over > 0.6 * RAD ? 'toe' : p > 0.6 * RAD ? 'ball' : 'flat';
    }
    const s = Math.sin(plant.yaw),
      c = Math.cos(plant.yaw);
    out.ankle.set(plant.x + s * forward, up, plant.z + c * forward);
    out.foot.setFromEuler(e.set(-pitch, plant.yaw, 0, 'YXZ'));
    return out;
  }

  // Two-bone solution. The knee points between the pelvis and the foot. In the
  // air `soft` metres are kept back, so a foot that is out of reach trails its
  // path instead of snapping the knee straight.
  #reachLeg(hip, ankle, facing, out, soft = 0, least = 0) {
    ay.subVectors(hip, ankle);
    az.set(Math.sin(facing), 0, Math.cos(facing));
    return this.#bend(hip, ankle, ax.crossVectors(ay, az), out, soft, least);
  }

  // The same with a given direction for the axis of the knee.
  #bend(hip, ankle, axis, out, soft = 0, least = 0) {
    const { thigh, calf } = this.body,
      full = (thigh + calf) * 0.99999;
    ay.subVectors(hip, ankle);
    let d = Math.max(ay.length(), Math.abs(thigh - calf) + 0.02);
    if (d > full - soft) d = soft > 0 ? full - soft * Math.exp((full - soft - d) / soft) : full;
    ay.normalize();
    ax.copy(axis).addScaledVector(ay, -axis.dot(ay)).normalize();
    az.crossVectors(ax, ay);
    let knee = Math.acos(clamp((d * d - thigh * thigh - calf * calf) / (2 * thigh * calf), -1, 1));
    if (least > 0) knee = least + softPlus(knee - least, FEEL.yield * RAD);
    const lead = Math.atan2(calf * Math.sin(knee), thigh + calf * Math.cos(knee));
    out.thigh.setFromRotationMatrix(m4.makeBasis(ax, ay, az)).multiply(qa.setFromAxisAngle(X, -lead));
    out.knee = knee;
    return out;
  }

  #stanceAngles(leg, plant, pitch, pelvis, angles) {
    const o = scratch;
    this.#roll(plant, pitch, o);
    this.#hipJoint(leg, pelvis, va);
    const facing = pelvis.yaw + 0.5 * wrapAngle(plant.yaw - pelvis.yaw);
    this.#reachLeg(va, o.ankle, facing, o);
    encodeLeg(angles, pelvis.yaw, o.thigh, o.knee, o.foot, o.toe);
    return o;
  }

  // Nobody steps where the leg does not reach. The pelvis can give way a little,
  // the rest of the way has to come off the step.
  #within(leg, spot, pelvis) {
    const o = scratch;
    this.#roll(spot, this.#pitch(0), o);
    this.#hipJoint(leg, pelvis, va);
    const dx = o.ankle.x - va.x,
      dz = o.ankle.z - va.z,
      flat = Math.hypot(dx, dz),
      // The pelvis comes down a little for a wide step. Out of a leap it falls
      // already, there the leg has to reach by itself and with a bent knee.
      falling = !!(this.bound || this.leap),
      high = va.y + pelvis.drop - (falling ? 0 : FEEL.give * this.scale) - o.ankle.y,
      most = Math.sqrt(Math.max(0.01, (falling ? this.#span(LEAP.on) : this.reach) ** 2 - high ** 2)),
      back = softPlus(flat - most, 0.03 * this.scale) / Math.max(flat, 1e-6);
    spot.x -= dx * back;
    spot.z -= dz * back;
  }

  // How far the pelvis must come down for this foot to stay within reach.
  #shortfall(leg, plant, pitch, pelvis, reach = this.reach) {
    const o = scratch;
    this.#roll(plant, pitch, o);
    this.#hipJoint(leg, pelvis, va);
    const flat = (va.x - o.ankle.x) ** 2 + (va.z - o.ankle.z) ** 2,
      room = Math.sqrt(Math.max(0.01, reach ** 2 - flat));
    return va.y + pelvis.drop - (o.ankle.y + room);
  }

  // Where the body will be in t seconds and how fast it will move. Speeding up,
  // braking and turning fade out, nobody keeps doing them for a whole step.
  #ahead(t, root, heading, out) {
    const T = FEEL.foresight,
      k = T * (1 - Math.exp(-t / T)),
      far = T * (t - k);
    out.x = root.x + this.vx.x * t + this.vx.v * far;
    out.z = root.z + this.vz.x * t + this.vz.v * far;
    out.vx = this.vx.x + this.vx.v * k;
    out.vz = this.vz.x + this.vz.v * k;
    // In a jump the hips turn by themselves and come to rest for the landing.
    const jump = this.leap || this.bound;
    out.yaw = heading + (jump ? this.pelvisYaw.v * FEEL.wait * (1 - Math.exp(-t / FEEL.wait)) : clamp(this.turn.x * k * 1.6, -1.1, 1.1));
    return out;
  }

  #aim(leg, seconds, root, heading, out) {
    // Where the pelvis will be when this foot lands, plus the lead it needs so
    // that the body travels over it during stance.
    const g = this.gait,
      stance = g.duty / g.cadence,
      then = this.#ahead(seconds, root, heading, soon);
    // The foot has to suit the body for as long as it stands, so it allows for
    // some of the turn that is still to come.
    const yaw = then.yaw + clamp(this.turn.x * FEEL.lead + this.lag, -1, 1);
    const on = this.engaged.x;
    const idle = this.#neutral(leg, 0, 0, yaw, spare);
    const moving = smooth(Math.hypot(this.vx.x, this.vz.x) / 0.9);
    // Sideways the leading foot steps out and the other one closes up to it.
    const aside = Math.abs(this.vx.x * Math.cos(yaw) - this.vz.x * Math.sin(yaw)) / (2 * g.cadence);
    const half = Math.max(
      lerp(this.body.hip[0] * 1.08, g.width / 2, moving) + this.style.width / 2,
      moving * Math.min(0.24 * this.scale, 0.5 * (aside + FOOTING.beside * this.scale)),
    );
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      back = this.body.hip[2] - 0.028 * this.scale * (1 - moving);
    // Braking plants the foot further out in front, pushing off further back.
    const slowing = this.vx.v * this.vx.x + this.vz.v * this.vz.x < 0,
      brake = (slowing ? 0.008 : 0.005) * this.scale;
    const bx = clamp(-this.vx.v * brake, -0.12, 0.12),
      bz = clamp(-this.vz.v * brake, -0.12, 0.12);
    out.x = then.x + c * leg.sign * half + s * back + then.vx * stance * g.reach + bx;
    out.z = then.z - s * leg.sign * half + c * back + then.vz * stance * g.reach + bz;
    out.yaw = lerp(idle.yaw, yaw + leg.sign * 5 * RAD + 0.3 * this.sideways.x, moving * on);
    const other = this.legs[leg === this.legs[0] ? 1 : 0],
      hip = leg.sign * this.body.hip[0];
    under.x = then.x + c * hip + then.vx * stance * g.reach;
    under.z = then.z - s * hip + then.vz * stance * g.reach;
    // Footholds come one after the other. This one has to suit the one before
    // it: where the other foot stands, left from, or will land first.
    const before = other.swinging && other.s > leg.s ? other.target : other;
    return foothold(out, before, leg.sign, yaw, under, this.leg, this.scale);
  }

  #step(dt, root) {
    const g = this.gait;
    this.time += dt;
    follow(this.vx, root.vx, dt, FEEL.tempo);
    follow(this.vz, root.vz, dt, FEEL.tempo);
    // The body has weight, so it turns a moment after the game does.
    let goal = this.facing.x + wrapAngle(root.yaw - this.facing.x);
    if (this.leap || this.bound) {
      // While a jump holds the hips the shoulders do not run ahead of them.
      const hips = this.pelvisYaw.x - this.hips.x + TAU * Math.round((this.facing.x - this.pelvisYaw.x + this.hips.x) / TAU);
      goal = clamp(goal, hips - LEAP.twist, hips + LEAP.twist);
    }
    root = { ...root, yaw: follow(this.facing, goal, dt, FEEL.facing) };
    const spin = wrapAngle(root.yaw - this.lastYaw) / dt;
    this.lastYaw = root.yaw;
    follow(this.turn, clamp(spin, -14, 14), dt, 0.05);
    const speed = Math.hypot(this.vx.x, this.vz.x),
      moving = smooth((speed - 0.05) / 0.5);
    this.speed = speed;

    // Turn the pelvis towards the direction of travel. The chest and the head
    // keep facing where the player looks, so a strafe twists at the waist.
    const travel = speed > 1e-4 ? wrapAngle(Math.atan2(this.vx.x, this.vz.x) - root.yaw) : 0;
    // Forwards or backwards. In between, the way that turns the hips less.
    const share = lerp(0.42, 0.62, g.run ?? 0);
    // The hips open before the body moves off to the side.
    // Braking alone is no wish to go the other way.
    const along = speed > 1e-4 ? (this.vx.v * this.vx.x + this.vz.v * this.vz.x) / speed ** 2 : 0,
      kept = Math.min(0, along) * smooth(speed / 0.6),
      nx = this.vx.x + FEEL.intent * (this.vx.v - kept * this.vx.x),
      nz = this.vz.x + FEEL.intent * (this.vz.v - kept * this.vz.x),
      pace = Math.hypot(nx, nz),
      soonest = pace > 0.05 ? wrapAngle(Math.atan2(nx, nz) - root.yaw) : travel,
      free = sidestep(Math.max(g.stride || 0.1, pace / (g.cadence || 1)), this.scale);
    const turned = (axis) =>
      smooth((Math.max(speed, pace) - 0.05) / 0.5) * Math.sign(axis) * Math.min(75 * RAD, Math.max(share * Math.abs(axis), Math.abs(axis) - free));
    const front = turned(soonest),
      rear = turned(wrapAngle(soonest - Math.PI));
    if (pace > 0.3) {
      const cost = Math.abs(rear - this.hips.x) - Math.abs(front - this.hips.x) + 1.1 * (Math.PI / 2 - Math.abs(soonest)) + 0.25;
      if (cost < -0.2) this.backwards = true;
      else if (cost > 0.2) this.backwards = false;
    }
    follow(this.hips, this.backwards ? rear : front, dt, FEEL.hips);
    const heading = this.#wait(root.yaw + this.hips.x, dt),
      offset = wrapAngle(travel + root.yaw - heading),
      // Up to 25 degrees off the hips still is running straight ahead.
      off = wrapAngle(this.backwards ? offset - Math.PI : offset),
      bend = Math.min(Math.PI / 2, Math.max(0, Math.abs(off) - 25 * RAD) * (90 / 65)),
      forward = follow(this.ahead, lerp(1, (this.backwards ? -1 : 1) * Math.cos(bend), moving), dt, 0.07);
    follow(this.sideways, clamp(this.backwards ? wrapAngle(offset - Math.PI) : offset, -1, 1), dt, FEEL.hips);
    // Nobody walks into a run. The first step already belongs to the pace the
    // body is speeding up to.
    const surge = Math.hypot(this.vx.x + FEEL.surge * this.vx.v, this.vz.x + FEEL.surge * this.vz.v) - speed;
    follow(this.surge, Math.max(0, surge, this.bound ? LEAP.pace * Math.sqrt(this.scale) - speed : 0), dt, 0.05);
    gaitAt(speed + this.surge.x, this.leg, forward, g);
    // Speeding up and braking take quicker, shorter steps. So does a leg that is
    // running out of reach.
    const force = Math.hypot(this.vx.v, this.vz.v);
    follow(this.hurry, smooth(this.stretch / (0.09 * this.leg)), dt, 0.03);
    g.cadence *= this.style.cadence * (1 + 0.24 * Math.tanh(force / 8)) * (1 + 0.75 * this.hurry.x) * (1 + 1 * (1 - 0.6 * g.run) * smooth(Math.abs(this.turn.x) / 4 + Math.abs(this.lag) / 1.2));

    // Lean into acceleration and into turns, as a body balancing over its feet.
    const push = FEEL.leanGain / GRAVITY;
    let lx = this.vx.v * push,
      lz = this.vz.v * push;
    const l = Math.hypot(lx, lz),
      cap = l > 1e-6 ? (FEEL.maxLean * Math.tanh(l / FEEL.maxLean)) / l : 1;
    follow(this.leanX, lx * cap, dt, FEEL.lean);
    follow(this.leanZ, lz * cap, dt, FEEL.lean);
    const s = Math.sin(root.yaw),
      c = Math.cos(root.yaw);
    this.leanPitch = s * this.leanX.x + c * this.leanZ.x;
    this.leanSide = c * this.leanX.x - s * this.leanZ.x;

    // Legs that brake a run take the load with bent knees.
    const braking = this.vx.v * this.vx.x + this.vz.v * this.vz.x < 0 ? smooth(force / 9) : 0;
    this.reach = this.#span(lerp(...FEEL.straightest, g.run) + FEEL.brace * follow(this.brace, braking, dt, 0.05));
    // A body that changes direction hard keeps its legs further apart.
    const cut = smooth(force / 4 + Math.abs(this.turn.x) / 4);
    follow(this.cutting, cut, dt, cut > this.cutting.x ? 0.03 : 0.2);
    this.travel = speed;
    if (this.path) {
      this.clock += dt;
      if (!this.leap && !this.bound && this.clock >= this.path.time) this.path = null;
    }
    if (this.asked && !this.leap && !this.bound) this.#ready(speed, root, heading);
    if (!this.leap) this.#schedule(dt, root, heading, speed);
    const on = follow(this.engaged, this.active ? 1 : 0, dt, FEEL.engage);
    const rest = 1 - on;
    this.idleSway = rest * 0.009 * this.scale * (Math.sin(this.time * 0.61) + 0.5 * Math.sin(this.time * 0.97 + 1));

    const pelvis = this.leap ? this.#fly(dt, root, heading) : this.#stride(dt, root, heading, speed);
    for (const leg of this.legs) {
      const old = leg.history.pop();
      old.set(leg.angles);
      leg.history.unshift(old);
      leg.pitches.pop();
      leg.pitches.unshift(leg.pitch);
    }
    this.#upper(root, heading, pelvis, dt);
    this.pose.position.copy(pelvis.p);
    this.pose.world.hips.copy(pelvis.q);
    this.heights.pop();
    this.heights.unshift(pelvis.p.y + this.body.hip[1] - this.leg * 0.996);
  }

  // One step of walking, running or standing.
  #stride(dt, root, heading, speed) {
    const g = this.gait;
    follow(this.over, 0, dt, 0.14);
    // Feet first: landings, take-offs and the plan for the leg in the air.
    for (const leg of this.legs) {
      const p = wrap01(this.phase + leg.offset);
      if (leg.swinging) {
        const s1 = this.bound ? this.#share(leg) : (p - leg.from) / (1 - leg.from);
        if (p < leg.p - 0.5 || (!this.bound && s1 >= 1)) {
          leg.swinging = false;
          Object.assign(leg, leg.target);
          leg.pivot.x = leg.pivot.v = leg.held = leg.shift.x = leg.shift.v = 0;
          if (leg === this.bound?.other && this.bound.air) this.#settle(root, heading);
        } else leg.s = Math.min(s1, 1);
      } else if (this.active && this.lifting !== leg && (p >= g.duty || (leg === this.bound?.other && this.#spent(leg, leg.history[1])))) {
        this.#lift(leg, p, dt);
        if (leg === this.bound?.other) this.#reach(0);
      }
      leg.p = p;
    }
    this.lifting = null;

    let need = 0;
    this.stretch = 0;
    const now = this.#pelvis(this.phase, root.x, root.z, heading, pelvisNow);
    for (const leg of this.legs) {
      if (leg.swinging) {
        need = Math.max(need, this.#plan(leg, root, heading, dt));
      } else {
        this.#twist(leg, heading, dt);
        const clock = leg.p / g.duty,
          // The push of a leap keeps its own time.
          lag = leg === this.bound?.leg ? 0 : this.#progress(leg, clock, root, heading, speed) - clock,
          u = clock + follow(leg.shift, lag, dt, FEEL.shift);
        // No foot rolls faster than a sprinter's push-off.
        const roll = this.#pitch(u) - leg.pivot.x,
          most = FEEL.roll * dt;
        // The calf lets the heel down, it does not drop it.
        leg.pitch = clamp(roll, leg.pitches[0] - most, leg.pitches[0] + Math.min(most, FEEL.lower * dt));
        const short = this.#shortfall(leg, leg, leg.pitch, now),
          other = this.legs[leg === this.legs[0] ? 1 : 0];
        this.stretch = Math.max(this.stretch, short);
        // Out of reach before its time, for example under hard acceleration.
        // A runner leaves the ground, a walker waits for the other foot unless
        // a joint of the trailing leg has come to the end of its range.
        const a = leg.angles,
          crossed = -leg.sign * (a[ABDUCT] + AHEAD.hip * (a[ABDUCT] - leg.history[1][ABDUCT])) > FEEL.cross * RAD,
          // Nor does anybody stand on a leg while it is being pulled straight.
          locks = a[KNEE] + AHEAD.lock * Math.min(0, a[KNEE] - leg.history[1][KNEE]) < FEEL.lock * RAD,
          strained =
            crossed || (locks && !other.swinging) || (a[FLEX] + pelvisNow.tilt) / RAD < LIMITS.hipFlexion[0] + 1.5 || -(a[ANKLE] + AHEAD.ankle * (a[ANKLE] - leg.history[1][ANKLE])) / RAD < LIMITS.ankle[0] + 4;
        // A runner takes off with a bent knee, never from a leg that locks.
        const late = leg.p > 0.55 * g.duty && a[KNEE] + AHEAD.knee * (a[KNEE] - leg.history[1][KNEE]) < lerp(22, 10, g.forward) * RAD * g.run;
        // Nor does anybody sink to the floor to keep a foot down. It lets go.
        const sag = this.#soon(leg, root, heading),
          far = late || short > lerp(0.05, 0.014, g.run) * this.leg || sag > FEEL.sag * this.leg || u > 1.12;
        // A foot that has only just landed stays, unless the other one stands too.
        if (this.active && !this.bound && leg.p > (other.swinging ? FEEL.stay : FEEL.leave) * g.duty && (strained || (far && (g.run > 0.5 || !other.swinging)))) {
          this.#lift(leg, leg.p, dt, smooth(short / (0.04 * this.leg)));
          need = Math.max(need, this.#plan(leg, root, heading, dt));
          continue;
        }
        need = Math.max(need, softPlus(short, FEEL.reach), sag);
      }
    }
    // Nothing on the floor holds the pelvis in a leap.
    need = this.bound?.air ? 0 : Math.min(need, this.leg * 0.2);
    const before = this.drop.x;
    follow(this.drop, need, dt, FEEL.settle[need > before ? 0 : 1]);
    // A planted foot never lets go. What the knee cannot give, the pelvis does.
    let must = 0;
    for (const leg of this.legs) if (!leg.swinging) must = Math.max(must, this.#shortfall(leg, leg, leg.pitch, now, this.straight));
    if (must > this.drop.x) {
      this.drop.x = Math.min(must, this.leg * 0.22);
      this.drop.v = (this.drop.x - before) / dt;
    }
    const pelvis = this.#pelvis(this.phase, root.x, root.z, heading, pelvisNow);

    for (const leg of this.legs) if (!leg.swinging) this.#plant(leg, pelvis, dt);
    for (const leg of this.legs) if (leg.swinging) this.#swing(leg, root, heading, pelvis, dt);
    return pelvis;
  }

  // Start a jump once its feet are on the floor. A foot that stands alone gets
  // the weight first, then the other one lifts.
  #ready(speed, root, heading) {
    const { feet, times, since } = this.asked,
      height = Math.min(this.asked.height, feet.length < 2 && speed <= LEAP.moving ? LEAP.single * this.scale : Infinity),
      moving = speed > LEAP.moving * (feet.length < 2 ? 0.6 : 1),
      // A step pushes for as long as the foot stands, so start with a new one.
      fresh = feet.find((leg) => !leg.swinging && leg.p < 0.12 * this.gait.duty);
    if (moving ? !fresh : feet.some((leg) => leg.swinging)) return;
    // Nobody takes off in the middle of a sharp turn or change of speed. A body
    // that is only setting off leaps out of its first step instead.
    const gain = Math.hypot(this.vx.v, this.vz.v),
      sharp = Math.abs(this.turn.x) > 1.5 || Math.abs(this.lag) > 0.3 || gain > LEAP.steady;
    if (!moving && gain > LEAP.still) return;
    if (sharp && this.time - since < LEAP.patience) return;
    // First the legs catch the last landing. A single one stands up again too.
    if (this.path) {
      if (this.clock < this.path.down) return;
      if ((moving || feet.length < 2) && this.heights[0] < -LEAP.risen * this.scale) return;
    }
    // To hop on the spot the body first comes to rest near that foot.
    if (feet.length < 2 && !moving) {
      if (Math.hypot(feet[0].x - root.x, feet[0].z - root.z) > 0.24 * this.scale) return;
      if (speed > 0.5 * LEAP.moving && this.time - since < 2 * LEAP.patience) return;
    }
    const [y, y1, y2] = this.heights,
      now = [y, (y - y1) / STEP, clamp((y - 2 * y1 + y2) / STEP ** 2, -GRAVITY, 2 * GRAVITY)];
    const before = [this.clock, this.drop.x, this.drop.v];
    this.clock = 0;
    this.drop.x = this.drop.v = 0;
    // Nobody hops along at a run. It becomes a leap off that foot.
    // Sideways and backwards that is so from a lower speed on.
    const along = Math.max(0, this.vx.x * Math.sin(heading) + this.vz.x * Math.cos(heading)) / Math.max(speed, 0.1),
      fast = LEAP.fast * Math.sqrt(this.scale) * (0.5 + 0.5 * along);
    if (moving && (feet.length > 1 || speed > fast)) {
      // A foot that is too far behind already cannot push. The next one can.
      if (this.#bound(fresh, height, now, speed, root, heading, this.time - since < 2 * LEAP.patience)) this.asked = null;
      else [this.clock, this.drop.x, this.drop.v] = before;
      return;
    }
    this.asked = null;
    const one = feet.length < 2,
      size = this.scale * (one ? LEAP.one : 1),
      crouch = ([least, more, most]) => size * Math.min(most, least + more * height),
      // The faster it goes, the shorter the foot can stay below the body.
      speedUp = Math.sqrt(2 * GRAVITY * height),
      hop = Math.min((LEAP.hop + 0.35 * height) * Math.sqrt(this.scale), sinks(LEAP.sink[one ? 1 : 0] * this.scale, speedUp)),
      floor = Math.min(hop, (2 * LEAP.behind * this.leg) / Math.max(speed, 0.1)),
      // The body passes over the foot while it hops along.
      away = moving ? Math.min((speed * floor) / 2, LEAP.behind * this.leg) : 0,
      low = this.#stand(LEAP.ball, LEAP.on, away);
    // From two feet the body first moves over the one that hops.
    const shift = one && !moving && this.legs.every((leg) => !leg.swinging);
    this.leap = {
      feet, one, times, height,
      away,
      side: one ? feet[0].sign * LEAP.over * this.body.hip[0] * 1.08 : 0,
      depth: crouch(LEAP.depth),
      absorb: crouch(LEAP.absorb),
      knee: moving ? LEAP.pushed : LEAP.off,
      toes: LEAP.toes,
      spent: false,
      off: [0, speedUp, -GRAVITY],
      low,
      stage: shift ? 'shift' : 'floor',
      hop,
      strike: moving ? Math.max(0, fresh.pitch) : 0,
      landed: false,
    };
    for (const leg of this.legs) leg.hung = false;
    this.active = false;
    this.base = 0;
    if (moving) this.path = this.#again(now, floor, root, heading);
    else this.path = shift ? { time: Infinity, at: () => y } : this.#crouch(now, root, heading);
  }

  // A leap out of a walk or a run is a stride with a longer time in the air. The
  // clock of the gait keeps running, only slower while nothing touches the floor.
  #bound(leg, height, now, speed, root, heading, choosy) {
    const g = this.gait;
    // The push is over when the foot is as far behind as a leg can reach.
    const { ankle } = this.#roll(leg, g.offPitch * -RAD, scratch),
      foot = { x: ankle.x, y: ankle.y, z: ankle.z },
      most = Math.min(LEAP.stride * Math.sqrt(this.scale) * (1 - 0.35 * g.back), (g.duty - leg.p) / g.cadence);
    let time = most,
      behind = 0;
    for (let i = 0; i < 6; i++) {
      const at = this.#ahead(time, root, heading, soon);
      this.#hipJoint(leg, this.#pelvis(this.phase + g.duty - leg.p, at.x, at.z, at.yaw, pelvisThen, 0, 1), va);
      behind = Math.hypot(va.x - foot.x, va.z - foot.z);
      if (behind <= LEAP.behind * this.leg || time <= 0.07) break;
      time = Math.max(0.07, time - (behind - 0.98 * LEAP.behind * this.leg) / speed);
    }
    const other = this.legs[leg === this.legs[0] ? 1 : 0];
    let top, off, path;
    for (; ; time *= 0.92) {
      top = foot.y + Math.sqrt(this.#span(LEAP.pushed) ** 2 - Math.min(behind, 0.6 * this.leg) ** 2) - this.leg * 0.996;
      // A short contact leaves less time to push.
      off = [top, Math.min(Math.sqrt(2 * GRAVITY * height), LEAP.force * GRAVITY * time), -GRAVITY];
      path = rebound(now, off, time);
      if (time < LEAP.shortest || deepest(path) >= -LEAP.sink[1] * this.scale) break;
    }
    if (choosy && (behind > 1.05 * LEAP.behind * this.leg || off[1] < 0.6 * Math.sqrt(2 * GRAVITY * height))) return false;
    // It comes down at the height the next step starts from.
    this.path = null;
    const low = this.#pelvis(wrap01(-other.offset), 0, 0, 0, pelvisThen, 0, 1).p.y + this.body.hip[1] - this.leg * 0.996,
      flight = ballistic(off, Math.min(low, top));
    this.bound = { leg, other, height, flight, low, push: time, air: false, from: 0, way: 0, start: 0, begin: 0, quick: 1 };
    if (other.swinging) this.#reach(other.s);
    this.base = now[0];
    this.path = path;
    this.active = true;
    // The foot in the air has a new place to go.
    other.fresh = true;
    if (other.swinging) other.hand = 2;
    return true;
  }
  // Back to the gait. What it falls faster than a step does, the leg takes up.
  #settle(root, heading) {
    const { height, leg } = this.bound,
      speed = this.path.at(this.clock) - this.path.at(this.clock - STEP),
      y = this.path.at(this.clock);
    this.bound = this.path = null;
    this.base = 0;
    // There is no path any more, so this is the height of the stride alone. The
    // last argument only says that it is not for the current pose.
    const at = (d) => this.#pelvis(this.phase + d * this.gait.cadence, root.x, root.z, heading, pelvisThen, this.drop.x, 1).p.y + this.body.hip[1] - this.leg * 0.996,
      gap = y - at(0),
      faster = speed / STEP - (at(STEP) - at(0)) / STEP;
    // Now the leg behind swings through as in any stride.
    const { push } = leg;
    this.#lift(leg, 0.5, STEP);
    leg.push = push;
    this.clock = 0;
    if (faster < -0.1) this.path = touchdown([gap, faster, -0.5 * GRAVITY], (0.03 + 0.2 * height) * this.scale, 0.3);
  }
  // The leg in front begins to reach for the landing.
  #reach(start) {
    const b = this.bound;
    b.start = start;
    b.begin = this.clock;
    b.quick = ((b.push + b.flight.time - b.begin) * this.gait.cadence) / (1 - b.other.from) / (1 - start);
  }
  // How far the clock goes in this step of a leap.
  #tempo(dt) {
    const b = this.bound,
      g = this.gait;
    if (!b.air) {
      const left = this.path.time - this.clock;
      if (this.clock > 0.6 * this.path.time && this.#spent(b.leg, b.leg.history[1])) {
        // The other leg goes on from where it is, in the time that is left.
        const y = this.path.at(this.clock),
          share = b.other.swinging ? this.#share(b.other) : 0;
        b.flight = ballistic([y, (y - this.path.at(this.clock - STEP)) / STEP], Math.min(b.low, y));
        b.push = this.clock;
        if (b.other.swinging) {
          this.#reach(share);
          b.other.hand = 2;
        }
        this.clock = 0;
      } else {
        if (left > 0) return (Math.max(0, Math.min(g.duty, 0.46) - b.leg.p) * dt) / (left + dt);
        this.clock -= this.path.time;
      }
      this.path = b.flight;
      b.air = true;
      b.from = b.leg.p;
      this.#lift(b.leg, b.leg.p, dt);
      this.lifting = b.leg;
    }
    // Down again, together with the foot.
    const { time } = b.flight;
    if (this.clock >= time) return 1 - b.other.p + 1e-6;
    // The legs leave and arrive as fast as in a stride and take their time in
    // between.
    const all = Math.max(0.02, 0.5 - b.from),
      way = glide(this.clock / time, (g.cadence * time) / all),
      step = Math.max(0, way - b.way) * all;
    b.way = Math.max(way, b.way);
    return step;
  }
  // Share of its swing a leg has done in a leap. The one in front has the push
  // and the flight for it, the one behind starts after the landing.
  #share(leg) {
    const b = this.bound;
    if (leg === b.leg) return 0;
    return b.start + (1 - b.start) * glide((this.clock + (b.air ? b.push : 0) - b.begin) / (b.push + b.flight.time - b.begin), b.quick);
  }
  // Seconds until this foot comes down.
  #left(leg) {
    const g = this.gait,
      b = this.bound,
      normal = ((1 - leg.s) * (1 - leg.from)) / g.cadence;
    if (!b) return normal;
    const left = this.path.time - this.clock,
      flight = b.air ? left : left + b.flight.time;
    return Math.max(0, flight) + (leg === b.leg ? 0.5 / g.cadence : 0);
  }
  // Height of the hips over a foot with its heel up, relative to standing.
  #stand(heel, knee, away = 0) {
    this.#roll({ x: 0, z: 0, yaw: 0 }, -heel * RAD, scratch);
    return scratch.ankle.y + Math.sqrt(this.#span(knee) ** 2 - away ** 2) - this.leg * 0.996;
  }

  // Will the leg be straight, or the foot at its limit, with the next tick?
  #spent({ angles }, before) {
    return 2 * angles[KNEE] - before[KNEE] < 7 * RAD || 2 * angles[ANKLE] - before[ANKLE] > 53 * RAD;
  }
  // How high the hips can be as the feet leave the floor in `time` seconds. The
  // further the body has moved from them by then, the lower. Returns how far.
  #leaving(time, root, heading) {
    const { feet, side, knee, off } = this.leap,
      at = this.#ahead(time, root, heading, soon),
      { path } = this,
      over = this.over.x;
    this.path = null;
    this.over.x = side;
    const then = this.#pelvis(this.phase, at.x, at.z, at.yaw, pelvisThen, 0, time);
    this.path = path;
    this.over.x = over;
    let away = 0,
      toes = LEAP.toes;
    for (const leg of feet) {
      const { ankle } = this.#roll(leg, -LEAP.toes * RAD, scratch);
      this.#hipJoint(leg, then, va);
      const x = ankle.x - va.x,
        z = ankle.z - va.z,
        front = x * Math.sin(leg.yaw) + z * Math.cos(leg.yaw);
      away = Math.max(away, Math.hypot(x, z));
      // The heel of a foot in front of the body cannot come up as far.
      toes = Math.min(toes, LEAP.toes - (1.1 * softPlus(front - 0.02, 0.02)) / this.leg / RAD);
    }
    this.leap.toes = Math.max(10, toes);
    off[0] = this.#stand(this.leap.toes, knee, Math.min(away, 0.6 * this.leg));
    return away;
  }
  // From standing: crouch and push off.
  #crouch(from, root, heading) {
    const L = this.leap,
      full = L.off[1];
    this.#leaving(0.5, root, heading);
    // A body that is drifting off its feet has no time for a deep crouch. From a
    // shallow one legs can only push so hard, so the jump gets lower.
    for (let depth = L.depth, i = 0; ; depth *= 0.75, i++) {
      const push = () => (L.off[1] = Math.min(full, Math.sqrt(2 * LEAP.force * GRAVITY * Math.max(0.04 * this.scale, depth + L.off[0]))));
      push();
      const { time } = windup(from, depth, L.off);
      if (this.#leaving(time, root, heading) < 0.3 * this.leg || i > 5) {
        L.depth = depth;
        push();
        return windup(from, depth, L.off);
      }
    }
  }
  // From one hop into the next. Short enough that the foot stays within reach
  // and the legs do not fold.
  #again(from, time, root, heading) {
    const L = this.leap,
      most = LEAP.sink[L.one ? 1 : 0] * this.scale;
    for (; ; time *= 0.92) {
      const away = this.#leaving(time, root, heading),
        path = rebound(from, L.off, time);
      if (time < LEAP.shortest || (away <= LEAP.behind * this.leg && deepest(path) >= -1.05 * most)) return path;
    }
  }
  #fly(dt, root, heading) {
    const L = this.leap;
    follow(this.over, L.side, dt, 0.09);
    if (L.stage === 'shift' && Math.abs(this.over.x - L.side) < 0.3 * Math.abs(L.side)) {
      L.stage = 'floor';
      this.path = this.#crouch([this.path.at(0), 0, 0], root, heading);
      this.clock = 0;
    }
    if (L.stage === 'floor' && (this.clock >= this.path.time || L.spent)) {
      L.stage = 'air';
      if (L.spent) {
        const y = this.path.at(this.clock);
        this.path = ballistic([y, (y - this.path.at(this.clock - STEP)) / STEP], Math.min(L.low, y));
        this.clock = 0;
      } else {
        this.clock -= this.path.time;
        this.path = ballistic(L.off, L.low);
      }
      L.spent = false;
      for (const leg of L.feet) this.#leave(leg, dt);
    }
    if (L.stage === 'air' && this.clock >= this.path.time) return this.#hit(dt, root, heading);
    const pelvis = this.#pelvis(this.phase, root.x, root.z, heading, pelvisNow),
      t = this.clock;
    for (const leg of this.legs) {
      if (!L.feet.includes(leg) && (L.stage !== 'shift' || leg.swinging)) {
        this.#hang(leg, pelvis, dt);
      } else if (L.stage === 'air') {
        const s = t / this.path.time,
          left = this.path.time - t;
        this.#spot(leg, left, root, heading);
        for (let k = 0; k < 2; k++) {
          const at = this.#ahead(left + k * STEP, root, heading, soon),
            then = this.#pelvis(this.phase, at.x, at.z, at.yaw, pelvisThen, 0, left + k * STEP);
          this.#stanceAngles(leg, leg.target, -LEAP.ball * RAD, then, leg.ends[k]);
        }
        this.#gather(leg, s, this.path.time);
        leg.pitch = -LEAP.ball * RAD;
        this.#limitLeg(leg, pelvis, 1 - smooth(s / 0.25));
        this.#write(leg, pelvis);
        this.#clear(leg, pelvis, smooth(s / 0.2) * smooth((1 - s) / 0.2), 1 - smooth(s / 0.25));
      } else {
        this.#twist(leg, heading, dt);
        // The heel comes down after a landing and goes up as the legs open.
        const y = this.path.at(t),
          from = LEAP.heel * (L.one && L.stage === 'floor' ? this.path.at(this.path.down) : -L.depth),
          up = L.stage === 'floor' && t > this.path.down ? smooth((y - from) / (L.off[0] - from)) : 0,
          land = L.landed ? LEAP.ball * (1 - smooth(t / 0.09)) : 0,
          // A foot that has just struck with the heel rolls down first.
          struck = L.landed ? 0 : L.strike * (1 - smooth(t / 0.1));
        leg.pitch = clamp(struck - Math.max(land, L.toes * up) * RAD - leg.pivot.x, leg.pitches[0] - FEEL.roll * dt, leg.pitches[0] + FEEL.lower * dt);
        // The heel stops rising where the ankle has no room left.
        if (leg.history[0][ANKLE] > 46 * RAD) leg.pitch = Math.max(leg.pitch, leg.pitches[0]);
        this.#plant(leg, pelvis, dt);
        // A leg that is straight has nothing left to push with. Without the
        // speed to leave it stays down.
        if (L.stage === 'floor' && t > 0.6 * this.path.time && (L.away > 0 || y - this.path.at(t - STEP) > 0.6 * L.off[1] * STEP)) L.spent ||= this.#spent(leg, leg.history[0]);
      }
    }
    for (const leg of this.legs) if (!L.feet.includes(leg) && leg.swinging) {
      const window = smooth((this.time - leg.since) / 0.06);
      this.#apart(leg, pelvis, window, dt);
      this.#clear(leg, pelvis, window, 1 - window);
    }
    return pelvis;
  }

  // Touch the floor again: hop on or come to rest.
  #hit(dt, root, heading) {
    const L = this.leap,
      from = [L.low, this.path.speed, -GRAVITY];
    for (const leg of L.feet) {
      leg.swinging = false;
      Object.assign(leg, leg.target);
      leg.pivot.x = leg.pivot.v = leg.held = leg.shift.x = leg.shift.v = 0;
    }
    this.clock -= this.path.time;
    L.landed = true;
    if (--L.times > 0 && this.speed < 1.4 * LEAP.fast * Math.sqrt(this.scale)) {
      L.stage = 'floor';
      this.path = this.#again(from, L.hop, root, heading);
      return this.#fly(0, root, heading);
    }
    this.leap = null;
    this.path = touchdown(from, L.absorb);
    if (L.one) {
      // The other foot comes down as in any other step.
      const free = this.legs[L.feet[0] === this.legs[0] ? 1 : 0],
        at = this.gait.duty + 0.02;
      this.active = true;
      this.phase = wrap01(at - free.offset);
      this.#lift(free, at, dt);
      this.#aloft(free);
    }
    return this.#stride(dt, root, heading, this.speed);
  }

  // Where a foot comes down after a jump: below the body, a little ahead of it
  // when it is moving.
  #spot(leg, seconds, root, heading) {
    const at = this.#ahead(seconds, root, heading, soon),
      ahead = this.leap.times > 1 ? this.leap.hop / 2 : 0.1,
      short = Math.min(1, (LEAP.behind * this.leg) / Math.max(1e-3, ahead * Math.hypot(at.vx, at.vz)));
    this.#neutral(leg, at.x + at.vx * ahead * short, at.z + at.vz * ahead * short, at.yaw, leg.target);
    this.#within(leg, leg.target, this.#pelvis(this.phase, at.x, at.z, at.yaw, pelvisThen, 0, seconds));
  }

  // The leg in the air. The push fades out, the leg folds as far as the time
  // allows and opens again for the floor.
  #gather(leg, s, time) {
    const { height, one } = this.leap,
      [p0, p1] = leg.ends,
      tuck = Math.min(80, 20 + (one ? 60 : 110) * height) * RAD;
    for (let i = 0; i < COUNT; i++) via[i].forEach((_, k) => put(i, k, 0.5 + 0.3 * k, 0, 0));
    put(KNEE, 0, 0.45, tuck, 1e5);
    put(KNEE, 1, 0.85, p0[KNEE] + 2 * RAD, 1e5);
    put(FLEX, 0, 0.5, tuck * 0.55, 1e5);
    put(ANKLE, 0, 0.5, 24 * RAD, 1e4);
    put(TOE, 0, 0.5, 5 * RAD, 1e4);
    for (let i = 0; i < COUNT; i++) {
      const run = leg.rate[i] * LEAP.coast;
      leg.angles[i] =
        smoothest(s, leg.start[i] + run, 0, 0, p0[i], clamp((LEAP.land * (p1[i] - p0[i])) / STEP, -13, 13) * time, via[i]) -
        run * Math.exp((-s * time) / LEAP.coast);
    }
  }

  // The leg that pushed a leap off stays behind and folds, already on its way
  // forward as the other one lands.
  #trail(leg, pelvis, dt) {
    const { time } = this.path,
      s = clamp(this.clock / time, 0, 1),
      a = leg.angles,
      end = leg.ends[0];
    end.fill(0);
    // Backwards it stays in front.
    end[FLEX] = lerp(28, TRAIL.flex, smooth(0.5 + this.ahead.x)) * RAD;
    end[KNEE] = TRAIL.knee * RAD;
    end[ANKLE] = TRAIL.ankle * RAD;
    end[ABDUCT] = leg.sign * 3 * RAD;
    end[FOOT_YAW] = leg.sign * 4 * RAD;
    for (let i = 0; i < COUNT; i++) {
      const run = leg.rate[i] * LEAP.coast,
        on = i === FLEX ? 2.5 : i === KNEE ? 4 : 0;
      a[i] = smoothest(s, leg.start[i] + run, 0, 0, end[i], on * time) - run * Math.exp(-this.clock / LEAP.coast);
    }
    const back = 1 - smooth(s / 0.25);
    this.#limitLeg(leg, pelvis, back);
    this.#write(leg, pelvis);
    this.#apart(leg, pelvis, smooth(s / 0.14), dt);
    this.#clear(leg, pelvis, smooth(s / 0.2), back);
  }

  // The other leg hangs with a bent knee and gives a little with every hop.
  #hang(leg, pelvis, dt) {
    if (!leg.hung) {
      leg.hung = true;
      leg.since = this.time;
      this.#leave(leg, dt);
      for (let i = 0; i < COUNT; i++) {
        leg.hang[i].x = leg.start[i];
        leg.hang[i].v = clamp(leg.rate[i], -8, 8);
      }
    }
    const dip = this.low / this.scale,
      a = leg.angles;
    a.fill(0);
    a[FLEX] = (HANG.flex + 90 * dip) * RAD;
    a[KNEE] = (HANG.knee + 40 * dip) * RAD;
    a[ANKLE] = HANG.ankle * RAD;
    a[ABDUCT] = leg.sign * 4 * RAD;
    a[FOOT_YAW] = leg.sign * 5 * RAD;
    a[TOE] = 5 * RAD;
    for (let i = 0; i < COUNT; i++) a[i] = follow(leg.hang[i], a[i], dt, 0.075);
    leg.pitch = -40 * RAD;
    this.#limitLeg(leg, pelvis, 1 - smooth((this.time - leg.since) / 0.2));
    this.#write(leg, pelvis);
  }

  // The pelvis cannot turn further than the planted feet let it. It waits for the
  // next foothold while the chest and the head already look the new way.
  #wait(wanted, dt) {
    const now = this.pelvisYaw,
      { leap, bound } = this;
    if (leap?.stage === 'air' || bound?.air) {
      // In the air the body turns freely, but no faster than one can throw it
      // round, and it comes to rest for the landing.
      const left = this.path.time - this.clock,
        most = LEAP.spin * FEEL.wait * smooth(left / 0.16);
      this.lag = 0;
      return follow(now, clamp(wanted, now.x - most, now.x + most), dt, FEEL.wait);
    }
    // Feet that push the body up hold it. The turn waits for the air.
    const room = leap || bound ? LEAP.turn : 1;
    let lo = -Infinity,
      hi = Infinity;
    for (const leg of this.legs) {
      if (leg.swinging) continue;
      const yaw = now.x + wrapAngle(leg.yaw - now.x);
      // Turning over the inside of the foot has less room than away from it.
      lo = Math.max(lo, yaw - room * (leg.sign > 0 ? FEEL.openOut : FEEL.openIn));
      hi = Math.min(hi, yaw + room * (leg.sign > 0 ? FEEL.openIn : FEEL.openOut));
    }
    const goal = lo > hi ? (lo + hi) / 2 : clamp(wanted, lo, hi);
    this.lag = wanted - goal;
    return follow(now, goal, dt, FEEL.wait);
  }

  // The knees give way before a leg is stretched, not when it already is. Looks
  // a moment ahead along the way of the body while this foot stays where it is.
  #soon(leg, root, heading) {
    const g = this.gait;
    let need = 0;
    for (const t of FEEL.brink) {
      const phase = leg.p + t * g.cadence;
      if (phase > g.duty) break;
      const at = this.#ahead(t, root, heading, soon),
        then = this.#pelvis(this.phase + t * g.cadence, at.x, at.z, at.yaw, pelvisThen, this.drop.x, t),
        u = this.#progress(leg, phase / g.duty, at, at.yaw, Math.hypot(at.vx, at.vz));
      need = Math.max(need, softPlus(this.#shortfall(leg, leg, this.#pitch(u), then), FEEL.reach) * (1 - t * FEEL.trust));
    }
    return need;
  }

  // Decide whether the clock runs. Standing still, it only runs to bring a foot
  // back under the body after a stop or a turn.
  #schedule(dt, root, heading, speed) {
    const g = this.gait,
      wanted = Math.hypot(root.vx, root.vz) > 0.05 || speed > 0.12;
    let worst = null,
      error = 0;
    if (!wanted) {
      for (const leg of this.legs) {
        const n = this.#neutral(leg, root.x, root.z, heading, spare);
        const off =
          Math.hypot(leg.x - n.x, leg.z - n.z) / (FEEL.stepError * this.scale) +
          Math.abs(wrapAngle(leg.yaw - n.yaw)) / FEEL.stepYaw;
        if (off > error) {
          error = off;
          worst = leg;
        }
      }
    }
    if (this.active) {
      const airborne = this.legs.some((leg) => leg.swinging);
      if (!wanted && !airborne && !this.bound && error < 0.8) this.active = false;
    } else if (wanted || error > 1) {
      this.active = true;
      if (this.engaged.x < 0.06) {
        // Start with the foot that is behind, or the one on the side of travel.
        let first = worst;
        if (wanted) {
          const n = Math.hypot(root.vx, root.vz) || 1,
            dx = root.vx / n,
            dz = root.vz / n;
          const score = (leg) =>
            -((leg.x - root.x) * dx + (leg.z - root.z) * dz) +
            leg.sign * (dx * Math.cos(heading) - dz * Math.sin(heading)) * 0.45 +
            leg.sign * clamp(this.turn.x, -1, 1) * 0.05;
          first = score(this.legs[0]) > score(this.legs[1]) ? this.legs[0] : this.legs[1];
        }
        this.phase = wrap01(g.duty - first.offset);
        this.#lift(first, g.duty, dt);
        this.lifting = first;
      }
    }
    if (this.active) {
      let rate = g.cadence;
      if (!wanted) rate = Math.max(rate, 1.05) * (this.legs.some((leg) => leg.swinging) ? 1 : 1.9);
      this.phase = wrap01(this.phase + (this.bound ? this.#tempo(dt) : rate * dt));
    }
  }

  // Where the leg in the air comes down, and how far the pelvis has to give way
  // for it by then.
  #plan(leg, root, heading, dt) {
    const left = this.#left(leg);
    const to = this.#aim(leg, left, root, heading, wish),
      [x, z, yaw] = leg.planned,
      at = this.#ahead(left, root, heading, soon),
      then = this.#pelvis(this.phase + 1 - leg.p, at.x, at.z, at.yaw, pelvisThen, this.drop.x, left);
    this.#within(leg, to, then);
    // The other foot can change the plan from one frame to the next. The spot
    // moves over, or the leg in the air would jump along with it.
    if (leg.fresh) {
      x.x = to.x;
      z.x = to.z;
      yaw.x = to.yaw;
      x.v = z.v = yaw.v = 0;
      leg.fresh = false;
    }
    leg.target.x = follow(x, to.x, dt, FEEL.plan);
    leg.target.z = follow(z, to.z, dt, FEEL.plan);
    leg.target.yaw = follow(yaw, yaw.x + wrapAngle(to.yaw - yaw.x), dt, FEEL.plan);
    const w = smooth((leg.s - 0.5) / 0.45);
    return w <= 0 ? 0 : w * softPlus(this.#shortfall(leg, leg.target, this.#pitch(0), then), FEEL.reach);
  }

  // Record where every joint of the leg was one step ago and how it was moving.
  // A leg that hung in the air begins its step from there, not from the floor.
  #aloft(leg) {
    const { ankle } = leg,
      foot = this.pose.world['foot' + (leg.sign > 0 ? 'L' : 'R')];
    vb.copy(Z).applyQuaternion(foot);
    leg.yaw = Math.atan2(vb.x, vb.z);
    leg.rel = wrapAngle(leg.yaw - pelvisNow.yaw);
    leg.pitch0 = Math.asin(clamp(vb.y, -1, 1));
    leg.pitchRate = 0;
    const o = this.#roll({ x: 0, z: 0, yaw: leg.yaw }, leg.pitch0, scratch).ankle;
    leg.x = ankle.x - o.x;
    leg.z = ankle.z - o.z;
    leg.high = ankle.y - o.y;
    leg.dash.x = this.vx.x;
    leg.dash.z = this.vz.x;
  }
  // The swing starts from there, so the leg does not pause as it leaves.
  #lift(leg, phase, dt, late = 0) {
    leg.late = late;
    leg.fresh = true;
    leg.from = Math.min(0.85, phase - this.gait.cadence * dt);
    leg.s = clamp((phase - leg.from) / (1 - leg.from), 0, 1);
    leg.p = phase;
    this.#leave(leg, dt);
  }
  #leave(leg, dt) {
    const [a, b, c] = leg.history;
    leg.swinging = true;
    leg.contact = 'air';
    const [p, q, r] = leg.pitches;
    leg.pitch0 = p;
    leg.push = smooth((-p / RAD - 12) / 24);
    leg.swept = 0;
    leg.high = leg.dash.x = leg.dash.z = leg.hand = 0;
    for (const slip of leg.slip) slip.x = slip.v = 0;
    leg.rel = wrapAngle(leg.yaw - pelvisNow.yaw);
    leg.way = 0;
    leg.bow.x = leg.bow.v = 0;
    for (const a of leg.aside) a.x = a.v = 0;
    leg.pitchRate = clamp((3 * p - 4 * q + r) / (2 * dt), -16, 16);
    for (let i = 0; i < COUNT; i++) {
      leg.start[i] = a[i];
      leg.rate[i] = clamp((3 * a[i] - 4 * b[i] + c[i]) / (2 * dt), i === FLEX ? -4 : -14, i === ANKLE ? 24 : 14);
      leg.bend[i] = clamp((a[i] - 2 * b[i] + c[i]) / (dt * dt), -200, 200);
    }
  }

  // A planted foot turns with the body only past the range of the hip. It then
  // pivots on the ball with the heel slightly raised, instead of sliding.
  #twist(leg, heading, dt) {
    const range = 22 * RAD,
      off = wrapAngle(leg.yaw - heading),
      over = Math.sign(off) * softPlus(Math.abs(off) - range, 6 * RAD);
    // The heel comes up first. While it is down, turning would drag it.
    follow(leg.pivot, Math.min(0.24, Math.abs(over) * 1.4), dt, 0.03);
    const free = smooth((leg.pitch < 0 ? -leg.pitch : leg.pivot.x) / 0.07);
    const turn = -over * free * Math.min(1, dt / 0.035);
    if (Math.abs(turn) > 1e-7) {
      const pad = this.body.ball[1] + 0.03 * this.scale,
        yaw = leg.yaw + turn;
      leg.x += pad * (Math.sin(leg.yaw) - Math.sin(yaw));
      leg.z += pad * (Math.cos(leg.yaw) - Math.cos(yaw));
      leg.yaw = yaw;
    }
  }

  #plant(leg, pelvis, dt) {
    // If the hip is still too far away after the pelvis has settled, the foot
    // rolls a little further: over the ball when it trails, over the heel when
    // it is in front. The contact point never moves.
    let pitch = leg.pitch;
    this.#hipJoint(leg, pelvis, va);
    const ahead = (leg.x - va.x) * Math.sin(leg.yaw) + (leg.z - va.z) * Math.cos(leg.yaw);
    const heel = pitch > 0.5 * RAD || (ahead > 0.12 && pitch > -3 * RAD);
    for (let i = 0; i < 12; i++) {
      const o = this.#roll(leg, pitch, scratch);
      const gap = this.#hipJoint(leg, pelvis, va).distanceTo(o.ankle) - this.straight;
      if (gap <= 0 || Math.abs(pitch) > 1.25) break;
      const roll = clamp(gap / this.body.ball[1], 0.004, 0.2);
      pitch += heel ? roll : -roll;
    }
    let o = this.#stanceAngles(leg, leg, pitch, pelvis, leg.angles);
    // The heel comes up when the shin leans further than the ankle can bend. It
    // stays up for a moment, because the body is about to move past the foot.
    if (leg.held > 0.05 * RAD) {
      pitch = Math.min(pitch, -leg.held);
      o = this.#stanceAngles(leg, leg, pitch, pelvis, leg.angles);
    }
    for (let i = 0; i < 4; i++) {
      const over = softPlus(-leg.angles[ANKLE] - (LIMITS.ankle[1] - 2) * RAD, 1.2 * RAD);
      if (over < 0.05 * RAD) break;
      pitch -= 0.7 * over;
      leg.held = Math.max(leg.held, -pitch);
      o = this.#stanceAngles(leg, leg, pitch, pelvis, leg.angles);
    }
    leg.held *= Math.exp(-dt / FEEL.heel);
    leg.pitch = pitch;
    leg.contact = o.contact;
    this.#write(leg, pelvis);
  }

  // A leg that gets a new plan in the middle of its swing goes on as it was
  // moving. The difference to the plan fades, in place and in speed.
  #blend(leg, dt) {
    const a = leg.angles,
      [now, before] = leg.history,
      end = smooth((1 - leg.s) / 0.2);
    for (let i = 0; i < COUNT; i++) {
      const slip = leg.slip[i];
      if (leg.hand === 2) {
        slip.rate = (now[i] - before[i]) / dt;
        slip.x = now[i] + slip.rate * dt - a[i];
        slip.v = 0;
      } else if (leg.hand === 1) {
        slip.v = slip.rate - (a[i] - slip.was) / dt;
      }
      slip.was = a[i];
      a[i] += (leg.hand === 2 ? slip.x : follow(slip, 0, dt, FEEL.slip)) * end;
    }
    if (leg.hand) leg.hand--;
  }
  #swing(leg, root, heading, pelvis, dt) {
    const g = this.gait,
      s = leg.s,
      a = leg.angles,
      time = (1 - leg.from) / g.cadence;
    if (this.bound?.air && leg === this.bound.leg) return this.#trail(leg, pelvis, dt);
    // Forwards and backwards the hip drives the leg. Sideways and for a small
    // corrective step the path of the foot leads for the whole swing, and so it
    // does for a foot that left early, without a push from the toes.
    this.#around(leg, this.legs[leg === this.legs[0] ? 1 : 0], dt);
    const on = this.engaged.x,
      moving = on * smooth((this.travel - 0.25) / 0.6),
      ahead = leg.push * g.forward * moving,
      behind = (1 - leg.late) * g.back * moving,
      wide = smooth(Math.abs(leg.bow.x) / (0.1 * this.scale)),
      drive = (ahead + behind) * (1 - wide);
    this.#arrive(leg, root, heading);
    if (drive > 0) this.#recover(leg, time, ahead, behind);
    if (drive < 1) {
      this.#carry(leg, pelvis, time, leg.path);
      // Let the joints run on for a moment as they were moving at take-off. They
      // coast to a stop, so a knee that was opening does not lock.
      const free = 1 - smooth(s / 0.25),
        run = FEEL.coast * (1 - Math.exp((-s * time) / FEEL.coast));
      if (free > 0) for (let i = 0; i < COUNT; i++) leg.path[i] = lerp(leg.path[i], leg.start[i] + clamp(leg.rate[i], -8, 8) * run, free);
      for (let i = 0; i < COUNT; i++) a[i] = lerp(leg.path[i], a[i], drive);
    }
    this.#blend(leg, dt);
    this.#limitLeg(leg, pelvis, 1 - smooth(s / 0.25));
    this.#write(leg, pelvis);
    this.#apart(leg, pelvis, smooth(s / 0.14) * smooth((1 - s) / 0.14), dt);
    this.#clear(leg, pelvis, smooth(s / 0.2) * smooth((1 - s) / 0.24), 1 - smooth(s / 0.25));
  }

  // Joints of a leg from the hip to the tip of the shoe.
  #joints(leg, pelvis, out) {
    const w = this.pose.world,
      id = leg.sign > 0 ? 'L' : 'R',
      { ball, ankle, thigh } = this.body;
    this.#hipJoint(leg, pelvis, out[0]);
    out[1].set(0, -thigh, 0).applyQuaternion(w['thigh' + id]).add(out[0]);
    out[0].lerp(out[1], 0.35);
    out[2].copy(leg.ankle);
    out[3].set(0, 0.55 * (ball[0] - ankle), -0.04 * this.scale).applyQuaternion(w['foot' + id]).add(leg.ankle);
    // The toes bend on their own.
    out[4]
      .set(0, 0, 0.045 * this.scale)
      .applyQuaternion(w['toe' + id])
      .add(va.set(0, ball[0] - ankle, ball[1]).applyQuaternion(w['foot' + id]))
      .add(leg.ankle);
    return out;
  }

  // A leg in the air swings around the other one, never through it.
  #apart(leg, pelvis, window, dt) {
    const other = this.legs[leg === this.legs[0] ? 1 : 0],
      k = this.scale * (this.body.girth ?? 1),
      a = this.#joints(leg, pelvis, mine),
      b = this.#joints(other, pelvis, theirs),
      // To its own side, or along the curve around the standing foot.
      curve = other.swinging ? 0 : Math.sign(leg.bow.x) * smooth(Math.abs(leg.bow.x) / (0.06 * this.scale)),
      own = leg.sign * (1 - Math.abs(curve));
    let c = own * Math.cos(pelvis.yaw) + curve * leg.px,
      s = -own * Math.sin(pelvis.yaw) + curve * leg.pz;
    const size = Math.hypot(c, s);
    c /= size || 1;
    s /= size || 1;
    const id = leg.sign > 0 ? 'L' : 'R',
      { foot } = scratch,
      base = held.copy(this.pose.world['thigh' + id]),
      length = this.#hipJoint(leg, pelvis, va).distanceTo(leg.ankle);
    foot.copy(this.pose.world['foot' + id]);
    // The whole leg opens at the hip. The knee and the foot keep their angles.
    const open = (x, z) => {
      const far = Math.hypot(x, z);
      if (far > 1e-6) scratch.thigh.copy(base).premultiply(qa.setFromAxisAngle(vb.set(-z / far, 0, x / far), far / length));
      else scratch.thigh.copy(base);
      encodeLeg(leg.angles, pelvis.yaw, scratch.thigh, leg.angles[KNEE], foot, leg.angles[TOE]);
      this.#write(leg, pelvis);
    };
    let moved = 0;
    for (let round = 0; round < 4; round++) {
      // How far the leg has to move from here. Negative is room to spare.
      let push = -Infinity;
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
          const [, r0, r1] = LEG_SHAPE[i],
            [, q0, q1] = LEG_SHAPE[j];
          closest(a[i + (i > 1)], a[i + 1 + (i > 1)], b[j + (j > 1)], b[j + 1 + (j > 1)], va, vb);
          const need = k * (lerp(r0, r1, va.along) + lerp(q0, q1, vb.along)) + FEEL.apart * this.scale;
          vb.subVectors(va, vb);
          const out = vb.x * c + vb.z * s,
            rest = Math.max(0, vb.lengthSq() - out * out);
          if (rest >= need * need) continue;
          // The hip stays where it is, so a point high on the leg moves less.
          const lever = i === 0 ? 0.35 + 0.25 * va.along : i === 1 ? 0.6 + 0.4 * va.along : 1;
          // Already past the other leg on the far side: do not pull it through.
          const by = (Math.sqrt(need * need - rest) - out) / lever;
          push = Math.max(push, by > 0 ? by * smooth((out / need + 1.3) / 0.5) : by);
        }
      const goal = Math.min((softPlus(moved + push, FEEL.shy * this.scale) + FEEL.cut * this.scale * this.cutting.x) * window, 0.2 * this.scale);
      if (Math.abs(goal - moved) < 2e-4) break;
      moved = goal;
      open(c * moved, s * moved);
      this.#joints(leg, pelvis, mine);
    }
    // The hip muscles build this up over a few frames, whatever happens.
    const x = follow(leg.aside[0], c * moved, dt, FEEL.aside),
      z = follow(leg.aside[1], s * moved, dt, FEEL.aside);
    if (moved > 0 || Math.hypot(x, z) > 1e-5) {
      open(x, z);
      this.#limitLeg(leg, pelvis, 1 - smooth(leg.s / 0.25));
      this.#write(leg, pelvis);
    }
  }

  // Solve the planted leg at touchdown and just after it. That gives the angle
  // and the speed each joint has to arrive with.
  #arrive(leg, root, heading) {
    const g = this.gait,
      left = this.#left(leg);
    let drop = 0;
    for (let k = -1; k < 2; k++) {
      const t = left + Math.max(0, k) * STEP,
        at = this.#ahead(t, root, heading, soon),
        then = this.#pelvis(this.phase + 1 - leg.p + Math.max(0, k) * STEP * g.cadence, at.x, at.z, at.yaw, pelvisThen, drop, t);
      if (k < 0) drop = softPlus(this.#shortfall(leg, leg.target, this.#pitch(0), then), FEEL.reach);
      else this.#stanceAngles(leg, leg.target, this.#pitch((k * STEP * g.cadence) / g.duty), then, leg.ends[k]);
    }
  }

  // Hip-driven recovery. The thigh swings through to its measured peak, the shin
  // folds behind it to its own peak, then both reach for the landing. A step
  // backwards is the same in reverse: the thigh lets go first and the shin folds
  // late. Leaves the angles in leg.angles.
  #recover(leg, time, ahead, behind) {
    const g = this.gait,
      s = leg.s,
      on = this.engaged.x,
      h = STEP;
    const [p0, p1] = leg.ends,
      a = leg.angles,
      reverse = behind > 0,
      full = reverse ? behind : ahead,
      landing = reverse ? 0.8 : LANDING,
      mirror = (at) => (reverse ? 1 - at : at);
    const firm = 1e8,
      middle = (leg.start[FLEX] + p0[FLEX]) / 2;
    // Backwards the thigh has no peak to reach. It stays up until the shin has
    // folded, or the foot would drag.
    if (reverse) put(FLEX, 0, 0.45, lerp(p0[FLEX], leg.start[FLEX], 0.7), 1e7);
    else put(FLEX, 0, lerp(0.55, g.thighAt, ahead), lerp(middle, g.thighPeak * RAD, ahead), 1e7, 1e5 * g.run);
    put(KNEE, 0, mirror(g.kneeAt), lerp(32, g.kneePeak, on) * RAD, firm, 1e5);
    // The knee stays soft before touchdown, never locked straight.
    put(KNEE, 1, 0.93, Math.max(9 * RAD, p0[KNEE] - lerp(-3, 7, g.run) * RAD), reverse ? 0 : 2e6);
    // Between two wide footholds the leg stays wide, it does not swing in.
    const wide = 0.7 * Math.min(leg.sign * leg.start[ABDUCT], leg.sign * p0[ABDUCT]);
    put(ABDUCT, 0, 0.45, leg.sign * Math.max(lerp(1.5, 2.5, g.run) * RAD, wide), 1e6 * full);
    // A folded shin swings sideways when the thigh is twisted, right into the
    // other leg. So the thigh untwists before the shin comes past.
    put(TWIST, 0, mirror(0.38), 0, 1e6 * full);
    // The push ends with the contact, so the foot stops pointing right after it.
    const stop = clamp(0.04 / time, 0.03, 0.2),
      pointing = smooth(leg.rate[ANKLE] / 5);
    put(ANKLE, 0, stop, leg.start[ANKLE] + 0.5 * leg.rate[ANKLE] * stop * time, firm * pointing, 1e5 * pointing);
    put(ANKLE, 1, mirror(lerp(0.42, 0.45, g.run)), lerp(-6, -10, g.run) * RAD, firm);
    put(TOE, 0, 0.4, 7 * RAD, firm);
    for (let i = 0; i < COUNT; i++)
      a[i] = smoothest(s, leg.start[i], leg.rate[i] * time, leg.bend[i] * time * time, p0[i], clamp((landing * (p1[i] - p0[i])) / h, -13, 13) * time, via[i]);
  }

  // The foot leaves its old spot at rest and arrives at the new one at rest. It
  // brakes late, and in a run leaves early, together with the body it belongs
  // to, or the leg would have to reach for a spot the hip is not near. Take-off and landing are the rolling foot
  // of the stance, so nothing changes at either end.
  #carry(leg, pelvis, time, out) {
    const g = this.gait,
      s = leg.s,
      { target } = leg,
      r = 1 - s,
      early = Math.max(g.run, leg.late),
      u = smooth(s) + 6 * s * s * r * r * (early * r - s),
      h = 1 / 240;
    const run = s * r ** 3 * time;
    spare.x = lerp(leg.x, target.x, u) + leg.dash.x * run;
    spare.z = lerp(leg.z, target.z, u) + leg.dash.z * run;
    if (Math.abs(leg.bow.x) > 1e-4) {
      // One smooth hump with its top where the other foot is.
      const { near } = leg,
        p = Math.log(0.5) / Math.log(Math.min(near, 1 - near)),
        hump = Math.sin(Math.PI * (near < 0.5 ? Math.pow(u, p) : 1 - Math.pow(1 - u, p))) ** 2;
      spare.x += leg.px * leg.bow.x * hump;
      spare.z += leg.pz * leg.bow.x * hump;
    }
    // The foot turns early. Past half a turn it keeps going the same way round.
    leg.swept += wrapAngle(target.yaw - leg.yaw - leg.swept);
    spare.yaw = leg.yaw + leg.swept * smooth(s / 0.8);
    // In the air the foot turns along with the body, as far as the hip lets it.
    leg.rel += wrapAngle(spare.yaw - pelvis.yaw - leg.rel);
    const within = Math.sign(leg.rel) * (Math.abs(leg.rel) - softPlus(Math.abs(leg.rel) - 50 * RAD, 12 * RAD));
    const turned = lerp(leg.rel, within, smooth(s / 0.3));
    spare.yaw = pelvis.yaw + turned;
    const land = this.#pitch(0),
      settle = (this.#pitch((h * g.cadence) / g.duty) - land) / h;
    hinge[0][1] = lerp(leg.pitch0, land, 0.3) - 10 * RAD;
    leg.pitch = smoothest(s, leg.pitch0, leg.pitchRate * time, 0, land, settle * time, hinge);
    const o = this.#roll(spare, leg.pitch, scratch);
    // Up fast, down slowly. A short step stays low.
    const far = Math.min(1, Math.hypot(target.x - leg.x, target.z - leg.z) / (0.6 * this.scale)),
      w = Math.pow(s, 0.85),
      rise = lerp(0.03 + 0.045 * far, 0.1, early) * this.scale;
    o.ankle.y += rise * (4 * w * (1 - w)) ** (3 - early) + leg.high * (1 - smooth(s / 0.8));
    // The toes straighten in the air. They may not dip below the ball for it.
    const bent = o.toe;
    o.toe = lerp(bent, 7 * RAD, smooth(s / 0.4) * smooth((1 - s) / 0.4));
    if (bent > o.toe) o.ankle.y += 0.09 * this.scale * Math.sin(bent - o.toe);
    this.#hipJoint(leg, pelvis, va);
    // The foot is often over its spot before the body is. The knee waits for it
    // about as bent as it will land, it does not lock to get there first.
    const least = clamp(lerp(leg.start[KNEE], leg.ends[0][KNEE], smooth(s)) - FEEL.spare * RAD, 3 * RAD, 20 * RAD);
    this.#reachLeg(va, o.ankle, pelvis.yaw + 0.5 * turned, o, SOFT * this.leg * smooth(s / 0.25) * smooth((1 - s) / 0.25), least);
    encodeLeg(out, pelvis.yaw, o.thigh, o.knee, o.foot, o.toe);
  }

  // The straight way to a foothold can lead through the standing foot. Then the
  // foot takes a curve around it, on the side where the way is shorter.
  #around(leg, other, dt) {
    const { target } = leg,
      dx = target.x - leg.x,
      dz = target.z - leg.z,
      length = Math.hypot(dx, dz);
    let bow = 0;
    if (length > 0.02 && !other.swinging) {
      leg.px = dz / length;
      leg.pz = -dx / length;
      const mid = 0.035 * this.scale,
        ox = other.x + Math.sin(other.yaw) * mid - Math.sin(leg.yaw) * mid,
        oz = other.z + Math.cos(other.yaw) * mid - Math.cos(leg.yaw) * mid,
        along = ((ox - leg.x) * dx + (oz - leg.z) * dz) / (length * length),
        side = (leg.x - ox) * leg.px + (leg.z - oz) * leg.pz;
      // The plan can still change while the foot is far from the other one.
      if (leg.way === 0 || (leg.s < FEEL.replan && along > 0.35)) {
        // On its own side, as the hips are when it lands. When the way leads
        // across the body either side will do and the shorter one wins.
        const own = leg.sign * (leg.px * Math.cos(target.yaw) - leg.pz * Math.sin(target.yaw));
        leg.way = Math.sign(side + FEEL.ownSide * this.scale * own) || 1;
      }
      leg.near = clamp(along, 0.25, 0.75);
      bow =
        softPlus(FOOTING.beside * 1.15 * this.scale - leg.way * side, 0.02 * this.scale) *
        smooth((along + 0.1) / 0.3) *
        smooth((1.1 - along) / 0.3);
    }
    follow(leg.bow, leg.way * bow, dt, 0.03);
  }

  // Keep the shoe off the floor. Lift the ankle and let the knee take it up.
  #clear(leg, pelvis, window, back) {
    const { ankle, ball, rear, front } = this.body,
      a = leg.angles,
      w = this.pose.world,
      id = leg.sign > 0 ? 'L' : 'R';
    vb.copy(Z).applyQuaternion(w['foot' + id]);
    // A banked foot touches with an edge first.
    const edge = () => Math.abs(vb.copy(X).applyQuaternion(w['foot' + id]).y) * this.body.wide,
      margin = 0.016 * this.scale * window,
      round = Math.max(1e-5, 0.025 * this.scale * window);
    const heel = () => leg.ankle.y - rear(Math.asin(clamp(vb.copy(Z).applyQuaternion(w['foot' + id]).y, -1, 1)), spot).up - edge();
    const tip = () => {
      const joint = leg.ankle.y + vb.set(0, ball[0] - ankle, ball[1]).applyQuaternion(w['foot' + id]).y;
      return joint - front(Math.asin(clamp(vb.copy(Z).applyQuaternion(w['toe' + id]).y, -1, 1)), spot).up - edge();
    };
    // The ankle lifts the toes first, that is what it does in every step. Only
    // what is left goes to the big joints.
    const toes = softPlus(margin - tip(), round);
    if (toes > 0) {
      const up = -a[ANKLE],
        most = 16 * RAD;
      a[ANKLE] -= Math.max(0, most - up) * Math.tanh(toes / (ball[1] + 0.05 * this.scale) / Math.max(0.02, most - up));
      this.#write(leg, pelvis);
    }
    // The ankle can come to the end of its range on the way. The toes then hang
    // lower again and the leg lifts a little more.
    for (let i = 0; i < 8; i++) {
      let lift = softPlus(margin * (i ? 0.5 : 1) - Math.min(heel(), tip()), i ? 1e-4 : round);
      if (!(lift > 0)) return;
      // A foot out in front rises with the hip. Behind and below the body the
      // knee folds. A nearly straight knee would have to jerk for a centimetre.
      this.#hipJoint(leg, pelvis, va);
      const fore = (leg.ankle.x - va.x) * Math.sin(pelvis.yaw) + (leg.ankle.z - va.z) * Math.cos(pelvis.yaw),
        share = smooth((fore / this.leg - 0.08) / 0.22);
      if (share > 0) {
        const raise = (share * lift) / fore;
        a[FLEX] += raise;
        a[ANKLE] += raise;
        lift *= 1 - share;
        this.#write(leg, pelvis);
        this.#hipJoint(leg, pelvis, va);
      }
      const o = scratch;
      o.ankle.copy(leg.ankle);
      o.ankle.y += lift;
      o.foot.copy(w['foot' + id]);
      vb.copy(X).applyQuaternion(w['thigh' + id]);
      this.#bend(va, o.ankle, vb, o);
      encodeLeg(a, pelvis.yaw, o.thigh, o.knee, o.foot, a[TOE]);
      this.#limitLeg(leg, pelvis, back);
      this.#write(leg, pelvis);
    }
  }

  // Eased in after toe-off, so that the first frames continue the stance.
  // Every joint stays in its range. A joint that was past it at take-off comes
  // back within the first quarter of the swing.
  #limitLeg(leg, pelvis, back) {
    const a = leg.angles;
    // The angles count from a level pelvis, the joints from the real one. It
    // tilts and drops to one side, so take the difference along.
    qa.setFromAxisAngle(Y, pelvis.yaw).multiply(qb.setFromEuler(e.set(-a[FLEX], a[TWIST], a[ABDUCT], 'XZY')));
    e.setFromQuaternion(qb.copy(pelvis.q).invert().multiply(qa), 'XZY');
    const flex = -e.x - a[FLEX],
      open = e.z - a[ABDUCT],
      twist = e.y - a[TWIST];
    const hold = (i, held) => {
      const start = leg.start[i];
      a[i] = held(a[i]) + (start - held(start)) * back;
    };
    hold(FLEX, (x) => limit('hipFlexion', (x + flex) / RAD) * RAD - flex);
    hold(ABDUCT, (x) => leg.sign * limit('hipAbduction', (leg.sign * (x + open)) / RAD) * RAD - open);
    hold(TWIST, (x) => limit('hipTwist', (x + twist) / RAD) * RAD - twist);
    hold(ANKLE, (x) => -limit('ankle', -x / RAD) * RAD);
    hold(TOE, (x) => limit('toeExtension', x / RAD) * RAD);
    a[KNEE] = clamp(a[KNEE], 1.5 * RAD, (LIMITS.kneeFlexion[1] - 2) * RAD);
  }

  #write(leg, pelvis) {
    const w = this.pose.world,
      id = leg.sign > 0 ? 'L' : 'R';
    decodeLeg(leg.angles, pelvis.yaw, w['thigh' + id], w['shin' + id], w['foot' + id], w['toe' + id]);
    this.#hipJoint(leg, pelvis, leg.ankle);
    leg.ankle
      .add(va.set(0, -this.body.thigh, 0).applyQuaternion(w['thigh' + id]))
      .add(va.set(0, -this.body.calf, 0).applyQuaternion(w['shin' + id]));
  }

  #upper(root, heading, pelvis, dt) {
    const g = this.gait,
      w = this.pose.world,
      on = this.engaged.x,
      rest = 1 - on,
      u = {},
      phase = this.phase,
      breath = Math.sin(this.time * 1.55),
      arms = this.style.arms;
    // Muscles need time to take up a new way of moving. The legs have to follow
    // the ground at once, the arms and the trunk do not.
    const mode = this.active ? 1 : 0;
    for (const key in REST) u[key] = follow(this.upper[key], lerp(REST[key], g[key], mode), dt, FEEL.arms);
    // The chest turns against the pelvis and keeps the shoulders level.
    const counter = u.chestYaw * RAD * cos(phase - FOLLOW_THROUGH.chest);
    const room = (LIMITS.spineYaw[1] - 3 - u.chestYaw - on * g.pelvisYaw) * RAD,
      ask = -0.78 * this.hips.x,
      twist = ask / (1 + (ask / (1.7 * room)) ** 4) ** 0.25;
    const chestYaw = heading + clamp(twist, -room, room) + counter;
    const pitch = (u.lean + this.style.lean) * RAD + LEAP.bow * this.low + this.leanPitch - rest * 0.6 * RAD * breath + on * 0.9 * RAD * cos(2 * (phase - 0.12));
    const roll = -this.leanSide - on * 0.28 * g.pelvisList * RAD * cos(phase - lerp(0.16, 0.2, g.run));
    w.chest.setFromEuler(e.set(pitch, chestYaw, roll, 'YXZ'));
    w.spine.slerpQuaternions(pelvis.q, w.chest, 0.5);

    // The head keeps its direction in the world. It nods by a fraction of a
    // degree against the rise and fall, as eyes held on a distant point would.
    follow(this.look, clamp(wrapAngle(root.look - root.yaw), -1, 1), dt, FEEL.gaze);
    const gaze = chestYaw + limit('neckYaw', wrapAngle(root.yaw + clamp(this.look.x, -52 * RAD, 52 * RAD) - chestYaw) / RAD, 12) * RAD;
    const rise = pelvis.p.y + this.body.hip[1] - this.leg * g.hipHeight;
    w.head.setFromEuler(
      e.set(on * clamp(rise * 0.35, -0.03, 0.03) + 0.12 * this.leanPitch + rest * 0.25 * RAD * breath, gaze, 0.25 * roll, 'YXZ'),
    );
    w.neck.slerpQuaternions(w.chest, w.head, 0.45);

    // The arms go back in the crouch, throw up with the push and come down to
    // balance the landing.
    const speed = this.path ? (this.path.at(this.clock + 0.01) - this.path.at(this.clock - 0.01)) / 0.02 : 0,
      own = this.bound ? 0.3 : 1,
      // A high jump throws them over the head, small hops keep the elbows bent.
      big = smooth(((this.leap?.height ?? 0.3) - 0.08) / 0.4),
      throwing = this.path ? own * clamp(this.leap?.stage === 'air' ? lerp(8, 70, big) : speed > 0 && this.leap ? lerp(14, 48, big) * speed : -260 * this.low * (this.leap || this.bound ? 1 : -0.7), -46, lerp(40, 125, big)) : 0,
      raise = follow(this.swing, this.path ? throwing : 0, dt, 0.075),
      folded = follow(this.fold, this.path && this.leap ? lerp(64, 26, big) : 0, dt, 0.1);
    for (const leg of this.legs) {
      const side = leg.sign,
        id = side > 0 ? 'L' : 'R';
      // An arm swings with the opposite leg. Shoulder, elbow and wrist reach
      // the end of the swing one after the other.
      const at = phase + leg.offset - 0.5,
        shoulder = cos(at - FOLLOW_THROUGH.shoulder),
        elbow = cos(at - FOLLOW_THROUGH.elbow),
        wrist = cos(at - FOLLOW_THROUGH.wrist);
      const flex = limit(
        'shoulderFlexion',
        u.shoulder + arms * u.shoulderSwing * (shoulder + 0.06 * cos(2 * at)) + rest * 0.5 * breath - 0.35 * (this.leanPitch / RAD) + raise,
      );
      const bend = limit('elbowFlexion', u.elbow + arms * u.elbowSwing * elbow + this.style.elbow + folded);
      const out = u.abduct + this.body.broad + 0.25 * folded;
      const inward = u.inward * (1 + 0.35 * on * shoulder);
      w['collar' + id].copy(w.chest).multiply(
        qa.setFromEuler(e.set(0, -side * on * lerp(1.5, 4.5, g.run) * RAD * shoulder, side * (rest * 0.5 * breath - on * g.run * 1.5) * RAD, 'YXZ')),
      );
      w['upper' + id]
        .setFromAxisAngle(Y, chestYaw)
        .multiply(qa.setFromEuler(e.set(-flex * RAD + 0.5 * pitch, -side * inward * RAD, side * out * RAD + 0.4 * roll, 'ZXY')));
      w['lower' + id].copy(w['upper' + id]).multiply(qa.setFromAxisAngle(X, -bend * RAD));
      const loose = lerp(5, lerp(9, 5, g.run), on);
      w['hand' + id].copy(w['lower' + id]).multiply(
        qa.setFromEuler(
          e.set(
            -limit('wristFlexion', loose - on * lerp(7, 9, g.run) * wrist) * RAD * 0.6,
            0,
            -side * limit('wristDeviation', 3 + on * 3 * wrist) * RAD,
            'XZY',
          ),
        ),
      );
    }
  }
}

const held = new Quaternion();
const mine = Array.from({ length: 5 }, () => new Vector3()),
  theirs = Array.from({ length: 5 }, () => new Vector3());
const pelvisNow = { p: new Vector3(), q: new Quaternion(), yaw: 0, drop: 0, tilt: 0 },
  pelvisThen = { p: new Vector3(), q: new Quaternion(), yaw: 0, drop: 0 },
  scratch = { ankle: new Vector3(), foot: new Quaternion(), thigh: new Quaternion(), knee: 0, toe: 0, contact: '' },
  hinge = [[0.3, 0, 2e4, 0]],
  spare = { x: 0, z: 0, yaw: 0 },
  soon = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0 },
  under = { x: 0, z: 0 },
  wish = { x: 0, z: 0, yaw: 0 },
  spot = { forward: 0, up: 0 };
// Points each joint passes in the air: [share of the swing, angle, weight, level].
const via = Array.from({ length: COUNT }, () => []);
for (const joint of [FLEX, KNEE, KNEE, ABDUCT, TWIST, ANKLE, ANKLE, TOE]) via[joint].push([0.5, 0, 0, 0]);
function put(joint, k, at, value, weight, level = 0) {
  const v = via[joint][k];
  v[0] = at;
  v[1] = value;
  v[2] = weight;
  v[3] = level;
}
