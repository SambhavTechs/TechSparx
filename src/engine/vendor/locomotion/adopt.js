import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe } from './rig.js';

// Lets the code-driven motion play on a character that was rigged for clips.
// The solver measures the character's own legs, so nothing is copied from a
// body of another size. `names` maps our bones to the character's bones.
export const QUATERNIUS = Object.freeze({
  hips: 'pelvis',
  spine: 'spine_01',
  chest: 'spine_03',
  neck: 'neck_01',
  head: 'Head',
  between: { spine_02: ['spine_01', 'spine_03', 0.5] },
  ...Object.fromEntries(
    [['L', 'l'], ['R', 'r']].flatMap(([id, s]) => [
      ['collar' + id, 'clavicle_' + s],
      ['upper' + id, 'upperarm_' + s],
      ['lower' + id, 'lowerarm_' + s],
      ['hand' + id, 'hand_' + s],
      ['thigh' + id, 'thigh_' + s],
      ['shin' + id, 'calf_' + s],
      ['foot' + id, 'foot_' + s],
      ['toe' + id, 'ball_' + s],
    ]),
  ),
});
export const MIXAMO = Object.freeze({
  hips: 'mixamorigHips',
  spine: 'mixamorigSpine',
  chest: 'mixamorigSpine2',
  neck: 'mixamorigNeck',
  head: 'mixamorigHead',
  between: { mixamorigSpine1: ['mixamorigSpine', 'mixamorigSpine2', 0.5] },
  ...Object.fromEntries(
    [['L', 'Left'], ['R', 'Right']].flatMap(([id, s]) => [
      ['collar' + id, `mixamorig${s}Shoulder`],
      ['upper' + id, `mixamorig${s}Arm`],
      ['lower' + id, `mixamorig${s}ForeArm`],
      ['hand' + id, `mixamorig${s}Hand`],
      ['thigh' + id, `mixamorig${s}UpLeg`],
      ['shin' + id, `mixamorig${s}Leg`],
      ['foot' + id, `mixamorig${s}Foot`],
      ['toe' + id, `mixamorig${s}ToeBase`],
    ]),
  ),
});

// Call it while the model stands in its bind pose, feet on y = 0, facing +Z.
// `curl` closes the fingers a little, in degrees for each finger joint.
export function adopt(model, names = QUATERNIUS, { curl = 26, broad = 2, floor = 0 } = {}) {
  model.updateMatrixWorld(true);
  const toModel = new Matrix4().copy(model.matrixWorld).invert(),
    all = [];
  model.traverse((o) => o.isBone && all.push(o));
  const find = (name) => {
    const bone = all.find((o) => o.name === name);
    if (!bone) throw new Error('The character has no bone named ' + name);
    return bone;
  };
  const spot = new Map(),
    rest = new Map(),
    m = new Matrix4(),
    s = new Vector3();
  for (const bone of all) {
    const at = new Vector3(),
      turn = new Quaternion();
    m.multiplyMatrices(toModel, bone.matrixWorld).decompose(at, turn, s);
    spot.set(bone, at);
    rest.set(bone, turn);
  }
  const bones = {};
  for (const [key, name] of Object.entries(names)) if (key !== 'between') bones[key] = find(name);
  const at = (key) => spot.get(bones[key]);
  const span = (a, b) => at(a).distanceTo(at(b));
  const pelvis = at('hips'),
    hip = at('thighL'),
    foot = at('footL'),
    toe = at('toeL');
  const ankle = foot.y - floor,
    ball = [Math.max(0.012, toe.y - floor), Math.hypot(toe.x - foot.x, toe.z - foot.z)],
    k = ball[1] / 0.149,
    low = ball[0];
  const body = describe({
    thigh: span('thighL', 'shinL'),
    calf: span('shinL', 'footL'),
    ankle,
    hip: [Math.abs(hip.x - pelvis.x), hip.y - pelvis.y, hip.z - pelvis.z],
    ball,
    broad,
    rear: [[-0.06, 0.03], [-0.052, 0.018], [-0.035, 0.003], [-0.02, 0], [0.07, 0.001], [0.14, 0]].map(([z, y]) => [z * k, y * k]),
    front: [[-0.009, 0], [0, 0], [0.045, 0], [0.072, 0.006], [0.084, 0.02]].map(([z, y]) => [z * k, y * k - low]),
  });
  // Rotation from the character's bind direction to our rest direction, which
  // is straight down for a limb and straight up for the trunk.
  const down = new Vector3(0, -1, 0),
    up = new Vector3(0, 1, 0);
  const aim = (from, to, want) => new Quaternion().setFromUnitVectors(at(to).clone().sub(at(from)).normalize(), want);
  const fix = { hips: new Quaternion(), head: new Quaternion() };
  fix.spine = new Quaternion();
  fix.chest = new Quaternion();
  fix.neck = aim('neck', 'head', up).slerp(new Quaternion(), 0.65);
  for (const id of ['L', 'R']) {
    fix['collar' + id] = new Quaternion();
    fix['upper' + id] = aim('upper' + id, 'lower' + id, down);
    fix['lower' + id] = aim('lower' + id, 'hand' + id, down);
    fix['hand' + id] = fix['lower' + id].clone();
    fix['thigh' + id] = aim('thigh' + id, 'shin' + id, down);
    fix['shin' + id] = aim('shin' + id, 'foot' + id, down);
    const d = at('toe' + id).clone().sub(at('foot' + id));
    fix['foot' + id] = new Quaternion().setFromAxisAngle(up, -Math.atan2(d.x, d.z));
    fix['toe' + id] = fix['foot' + id].clone();
  }
  const plan = new Map();
  for (const key of Object.keys(bones)) {
    const turn = fix[key].clone().multiply(rest.get(bones[key]));
    plan.set(bones[key], (pose, out) => out.copy(pose.world[key]).multiply(turn));
  }
  const key = (name) => Object.keys(bones).find((k) => bones[k].name === name);
  for (const [name, [a, b, t]] of Object.entries(names.between ?? {})) {
    const bone = find(name),
      ka = key(a),
      kb = key(b);
    plan.set(bone, (pose, out) => out.slerpQuaternions(pose.world[ka], pose.world[kb], t).multiply(rest.get(bone)));
  }
  // Fingers follow the hand with a relaxed curl towards the palm.
  const order = all.filter((bone) => under(bone, bones.hips)),
    world = new Map();
  for (const id of ['L', 'R']) {
    const hand = bones['hand' + id],
      side = id === 'L' ? 1 : -1,
      inverse = rest.get(hand).clone().invert();
    for (const bone of order) {
      const depth = below(bone, hand);
      if (!depth || !bone.children.some((o) => o.isBone)) continue;
      const thumb = /thumb/i.test(bone.name);
      const bend = new Quaternion().setFromAxisAngle(new Vector3(0, 0, -side), ((thumb ? 4 : curl) * depth * Math.PI) / 180);
      const turn = inverse.clone().multiply(bend).multiply(rest.get(bone));
      plan.set(bone, (pose, out) => out.copy(world.get(hand)).multiply(turn));
    }
  }
  for (const bone of order) world.set(bone, new Quaternion());
  const above = new Quaternion(),
    top = bones.hips.parent,
    topTurn = new Quaternion(),
    topInverse = new Matrix4(),
    place = new Vector3();
  m.multiplyMatrices(toModel, top.matrixWorld).decompose(place, topTurn, s);
  topInverse.copy(m).invert();
  function apply(pose) {
    for (const bone of order) {
      const out = world.get(bone),
        parent = world.get(bone.parent) ?? topTurn,
        rule = plan.get(bone);
      if (rule) {
        rule(pose, out);
        bone.quaternion.copy(above.copy(parent).invert()).multiply(out);
      } else out.copy(parent).multiply(bone.quaternion);
    }
    bones.hips.position.copy(pose.position).applyMatrix4(topInverse);
  }
  return { root: model, bones: { ...Object.fromEntries(order.map((bone) => [bone.name, bone])), ...bones }, body, apply };
}
function under(bone, top) {
  for (let o = bone; o; o = o.parent) if (o === top) return true;
  return false;
}
function below(bone, hand) {
  let depth = 0;
  for (let o = bone; o; o = o.parent, depth++) if (o === hand) return depth;
  return 0;
}
