import { Bone, Group, Quaternion, Vector3 } from 'three';
import { BONES } from './pose.js';
import { rocker } from './sole.js';

// A 21-bone skeleton made for code instead of for captured clips. Every bone
// rests with an identity rotation, upright, arms down, facing +Z. An angle in
// the solver is therefore the anatomical angle, with no bind pose, no bone roll
// and no T-pose correction in between.
export const PARENTS = Object.freeze({
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  ...Object.fromEntries(
    ['L', 'R'].flatMap((id) => [
      ['collar' + id, 'chest'],
      ['upper' + id, 'collar' + id],
      ['lower' + id, 'upper' + id],
      ['hand' + id, 'lower' + id],
      ['thigh' + id, 'hips'],
      ['shin' + id, 'thigh' + id],
      ['foot' + id, 'shin' + id],
      ['toe' + id, 'foot' + id],
    ]),
  ),
});

// Side outline of the sole as [forward, up]: the rear part from the ankle's
// floor point, the front part from the toe hinge. Taken from the tread of the
// running shoe the sample characters wear.
const REAR = [[-0.064, 0.033], [-0.056, 0.026], [-0.021, 0.006], [0, 0], [0.06, 0.004], [0.14, 0.002]];
const FRONT = [[-0.009, -0.021], [0.005, -0.022], [0.041, -0.022], [0.075, -0.015], [0.088, 0.002], [0.089, 0.006]];

// What the solver needs to know about a body. `hip` is the left hip joint in
// the frame of the hips bone, `ball` the height and forward distance of the toe
// hinge from the floor point below the ankle, `wide` half the width of the sole,
// `girth` how thick the legs are.
export function describe({ thigh, calf, ankle, hip, ball, rear = REAR, front = FRONT, wide = 0.05, broad = 0, girth = 1 }) {
  return Object.freeze({
    thigh,
    calf,
    ankle,
    hip: Object.freeze([...hip]),
    ball: Object.freeze([...ball]),
    broad,
    girth,
    wide,
    rear: rocker(rear.map(([z, y]) => [z, y - ankle])),
    front: rocker(front),
  });
}

// `shoulder` is the distance of the shoulder joint from the middle.
export function createRig({ legs = 1, build = 1, shoulder = 0.203, name = 'actor' } = {}) {
  const thigh = 0.44 * legs,
    calf = 0.435 * legs,
    ankle = 0.085,
    ball = [0.022, 0.149],
    half = 0.0915 * build;
  const at = {
    hips: [0, thigh + calf + ankle, 0],
    spine: [0, 0.108, 0],
    chest: [0, 0.182, 0],
    neck: [0, 0.237, 0.007],
    head: [0, 0.092, 0.021],
  };
  for (const [id, s] of [['L', 1], ['R', -1]]) {
    at['collar' + id] = [s * 0.03 * build, 0.162, -0.008];
    at['upper' + id] = [s * (shoulder - 0.03) * build, 0.006, 0];
    at['lower' + id] = [0, -0.303, 0];
    at['hand' + id] = [0, -0.257, 0];
    at['thigh' + id] = [s * half, 0, 0];
    at['shin' + id] = [0, -thigh, 0];
    at['foot' + id] = [0, -calf, 0];
    at['toe' + id] = [0, ball[0] - ankle, ball[1]];
  }
  const root = new Group(),
    bones = {};
  root.name = name;
  for (const key of BONES) {
    const bone = new Bone();
    bone.name = key;
    bone.position.set(...at[key]);
    (PARENTS[key] ? bones[PARENTS[key]] : root).add(bone);
    bones[key] = bone;
  }
  const body = describe({ thigh, calf, ankle, hip: [half, 0, 0], ball, broad: 14 * Math.max(0, build - 1) + 130 * (0.203 - shoulder), girth: Math.max(1, build) });
  return { root, bones, body, apply: (pose) => applyPose(bones, pose) };
}

const inverse = new Quaternion();
export function applyPose(bones, pose) {
  bones.hips.position.copy(pose.position);
  for (const key of BONES) {
    const parent = PARENTS[key];
    if (parent) bones[key].quaternion.copy(inverse.copy(pose.world[parent]).invert()).multiply(pose.world[key]);
    else bones[key].quaternion.copy(pose.world[key]);
  }
}
export const footPoint = (bone, z, y, out = new Vector3()) => out.set(0, y, z).applyMatrix4(bone.matrixWorld);
