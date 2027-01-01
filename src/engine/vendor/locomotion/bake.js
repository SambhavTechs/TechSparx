import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { RAD } from './limits.js';
import { Locomotion } from './locomotion.js';

// Writes one exact stride into an AnimationClip for a game that already runs on
// clips. The clip stays in place and starts at the left foot's touchdown.
// `target` is a rig from createRig() or adopt(). `heading` is the direction of
// travel relative to the facing, in radians. 0 is forward, PI backwards.
export function bakeStride(target, { name = 'stride', speed, heading = 0, frames = 0, style } = {}) {
  const motion = new Locomotion(target.body, { style }),
    state = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const go = (dt, pace) => {
    state.vx = Math.sin(heading) * pace;
    state.vz = Math.cos(heading) * pace;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    motion.update(dt, state);
  };
  // Run in until every stride is the same.
  for (let i = 1; i <= 840; i++) go(1 / 120, speed * Math.min(1, i / 160));
  // A trailing leg hurries the clock a little, so the stride can be shorter than
  // the cadence says. Time it on the clip's own frames until it fits.
  let duration = 1 / motion.gait.cadence;
  // An even number, so that the right foot lands on a frame as well.
  const n = frames || 2 * Math.max(12, Math.round(duration * 30));
  for (let k = 0; k < 12; k++) {
    const from = motion.phase;
    let turns = 0;
    for (let i = 0; i < n; i++) {
      const before = motion.phase;
      go(duration / n, speed);
      if (motion.phase < before) turns++;
    }
    duration /= turns + motion.phase - from;
  }
  // Stop on the left foot's touchdown and let the frames settle there.
  for (let k = 0; k < 6; k++) {
    const left = (motion.phase > 0.5 ? 1 - motion.phase : 2 - motion.phase) * duration,
      steps = Math.ceil(left * 120);
    for (let i = 0; i < steps; i++) go(left / steps, speed);
  }
  go(1e-9, speed);
  for (let i = 0; i < 12 * n; i++) go(duration / n, speed);
  const { bones } = target,
    list = Object.values(bones),
    rows = [];
  // One frame more than the stride has, to see how the motion goes on.
  for (let i = 0; i <= n + 1; i++) {
    target.apply({ position: new Vector3(motion.pose.position.x - state.x, motion.pose.position.y, motion.pose.position.z - state.z), world: motion.pose.world });
    rows.push({ position: bones.hips.position.clone(), rotation: list.map((bone) => bone.quaternion.clone()) });
    if (i <= n) go(duration / n, speed);
  }
  const next = rows.pop();
  // What is left between the ends is rounding. Spread it over the stride.
  const first = rows[0],
    end = rows[n],
    shift = first.position.clone().sub(end.position),
    turn = first.rotation.map((r, k) => r.clone().multiply(end.rotation[k].clone().invert()));
  const none = new Quaternion();
  const residual = Math.max(shift.length(), ...turn.map((r) => r.angleTo(none)));
  // The first step of the loop against the one the body takes after the last frame.
  const step = (a, b) => a.clone().invert().multiply(b);
  const drift = Math.max(...first.rotation.map((r, k) => step(r, rows[1].rotation[k]).angleTo(step(end.rotation[k], next.rotation[k])))) / RAD;
  rows.forEach((row, i) => {
    row.position.addScaledVector(shift, i / n);
    row.rotation.forEach((r, k) => {
      r.premultiply(none.clone().slerp(turn[k], i / n));
      if (i && r.dot(rows[i - 1].rotation[k]) < 0) r.set(-r.x, -r.y, -r.z, -r.w);
    });
  });
  const times = rows.map((_, i) => (i * duration) / n);
  const tracks = [new VectorKeyframeTrack(bones.hips.name + '.position', times, rows.flatMap((row) => row.position.toArray()))];
  list.forEach((bone, k) => {
    tracks.push(new QuaternionKeyframeTrack(bone.name + '.quaternion', times, rows.flatMap((row) => row.rotation[k].toArray())));
  });
  const clip = new AnimationClip(name, duration, tracks);
  // Numbers a clip player needs to match the playback rate to the ground.
  clip.userData = { speed, heading, stride: speed * duration, duty: motion.gait.duty, left: 0, right: 0.5, residual, drift };
  return clip;
}
