// MIT. Independent contact solver for Three.js r180. Distances are in world units.
import { Matrix3, Quaternion, Vector3 } from "three";

const position = node => node.getWorldPosition(new Vector3());
const rotation = node => node.getWorldQuaternion(new Quaternion()).normalize();
const finite = v => v?.isVector3 && v.toArray().every(Number.isFinite);

function contains(parent, node) {
  for (let current = node; current; current = current.parent)
    if (current === parent) return true;
  return false;
}

function checkFrame(node) {
  if (!node?.isObject3D) throw new TypeError("Expected an Object3D");
  node.updateWorldMatrix(true, false);
  const m = node.matrixWorld;
  const x = new Vector3().setFromMatrixColumn(m, 0);
  const y = new Vector3().setFromMatrixColumn(m, 1);
  const z = new Vector3().setFromMatrixColumn(m, 2);
  const scale = x.lengthSq();
  if (!(scale > 0 && m.determinant() > 0) ||
      !m.elements.every(Number.isFinite) ||
      Math.max(Math.abs(scale - y.lengthSq()), Math.abs(scale - z.lengthSq()),
        Math.abs(x.dot(y)), Math.abs(y.dot(z)), Math.abs(z.dot(x))) > scale * 1e-5)
    throw new RangeError("Use uniform positive scale and no shear for " + node.name);
}

function checkSample({ mesh, vertex, point, normal }) {
  if (!mesh?.isSkinnedMesh || !mesh.skeleton ||
      !Number.isInteger(vertex) || vertex < 0 ||
      vertex >= mesh.geometry.attributes.position.count)
    throw new RangeError("Choose a valid skinned vertex");
  if (!finite(point) || !finite(normal) || !normal.lengthSq())
    throw new RangeError("Supply a local point and outward normal");
}

// Keep the mesh's attached bind inverse current. Only bones influencing this
// vertex need updating, even if the elbow just moved a large skeleton.
function palm({ mesh, vertex }) {
  mesh.parent?.updateWorldMatrix(true, false);
  mesh.updateMatrixWorld(true);
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  for (let i = 0; i < 4; i++) {
    if (!skinWeight.getComponent(vertex, i)) continue;
    const joint = mesh.skeleton.bones[skinIndex.getComponent(vertex, i)];
    joint.updateWorldMatrix(true, false);
  }
  return mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
}

export function sampleContact(prop, hand) {
  checkSample(hand);
  checkFrame(prop);
  const hit = hand.point.clone().applyMatrix4(prop.matrixWorld);
  const normal = hand.normal.clone().applyNormalMatrix(
    new Matrix3().getNormalMatrix(prop.matrixWorld)
  );
  const delta = palm(hand).sub(hit);
  const offset = delta.length();
  const signed = delta.dot(normal);
  const slip = delta.addScaledVector(normal, -signed).length();
  return { offset, slip, gap: Math.max(0, signed), penetration: Math.max(0, -signed) };
}

function orient(bone, world) {
  bone.quaternion.copy(rotation(bone.parent).invert().multiply(world));
}

function aim(bone, child, target) {
  const start = position(bone);
  const from = position(child).sub(start).normalize();
  const to = target.clone().sub(start).normalize();
  orient(bone, new Quaternion().setFromUnitVectors(from, to).multiply(rotation(bone)));
}

function projectPole(pole, axis, previous) {
  const project = v => v.addScaledVector(axis, -v.dot(axis));
  if (project(pole).lengthSq() > 1e-10) return pole.normalize();
  if (project(previous).lengthSq() > 1e-10) return previous.normalize();
  // Collinear pole and straight arm. Choose a reproducible orthogonal plane.
  return project(Math.abs(axis.x) < .8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize();
}

function solve(hand, prop) {
  const { shoulder, elbow, wrist, orientation, point, pole } = hand;
  const start = position(shoulder), mid = position(elbow), end = position(wrist);
  const a = start.distanceTo(mid), b = end.distanceTo(mid);
  if (!(Math.min(a, b) > 1e-8)) throw new RangeError("Zero-length arm segment");
  const frame = rotation(prop);
  const turn = frame.clone().multiply(orientation);
  const hit = point.clone().applyMatrix4(prop.matrixWorld);
  const patch = palm(hand).sub(end).applyQuaternion(rotation(wrist).invert()).applyQuaternion(turn);
  const goal = hit.clone().sub(patch);
  const epsilon = Math.min(a, b) * 1e-6;
  let clamp = 0;
  for (let pass = 0; pass < 4; pass++) {
    const axis = goal.clone().sub(start);
    const distance = axis.length();
    if (distance < epsilon) axis.subVectors(mid, start);
    axis.normalize();
    const reach = Math.max(Math.abs(a - b) + epsilon, Math.min(a + b - epsilon, distance));
    clamp = Math.abs(reach - distance);
    const along = (a * a - b * b + reach * reach) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, a * a - along * along));
    const outward = projectPole(pole.clone().normalize().applyQuaternion(frame), axis, mid.clone().sub(start));
    aim(shoulder, elbow, start.clone().addScaledVector(axis, along).addScaledVector(outward, bend));
    aim(elbow, wrist, start.clone().addScaledVector(axis, reach));
    orient(wrist, turn);
    const error = hit.clone().sub(palm(hand));
    if (clamp > 0 || error.lengthSq() <= epsilon * epsilon) break;
    // A glove shared by several joints moves slightly during the solve.
    goal.add(error);
  }
  return clamp;
}

export function createGrip(hands) {
  if (!Array.isArray(hands) || ![1, 2].includes(hands.length))
    throw new RangeError("Supply one or two hands");
  const chains = hands.map(hand => {
    checkSample(hand);
    const { shoulder, elbow, wrist, mesh, vertex, orientation, pole } = hand;
    if (!shoulder?.isBone || !elbow?.isBone || !wrist?.isBone || !shoulder.parent ||
        elbow.parent !== shoulder || wrist.parent !== elbow)
      throw new TypeError("Expected a direct shoulder, elbow, wrist chain");
    if (!orientation?.isQuaternion || !(Math.abs(orientation.lengthSq() - 1) < 1e-5) ||
        !finite(pole) || !pole.lengthSq())
      throw new RangeError("Supply a unit wrist quaternion and an elbow pole");
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    if (![0, 1, 2, 3].some(i => skinWeight.getComponent(vertex, i) > 0 &&
        contains(wrist, mesh.skeleton.bones[skinIndex.getComponent(vertex, i)])))
      throw new RangeError("Selected patch must follow this wrist");
    return { hand: { ...hand }, joints: [shoulder, elbow, wrist] };
  });
  if (chains.some(({ hand: a }) => chains.some(({ hand: b }) =>
      a !== b && contains(a.shoulder, b.shoulder))))
    throw new RangeError("Arms must be independent");
  const saved = chains.flatMap(({ joints }) => joints.map(bone => ({ bone, base: new Quaternion() })));
  let active = false;
  function restore() {
    if (!active) return;
    for (const { bone, base } of saved) bone.quaternion.copy(base);
    active = false;
  }
  function apply(prop, weight = 1) {
    if (active) throw new Error("Call restore() before sampling the next animation pose");
    if (!(Number.isFinite(weight) && weight >= 0 && weight <= 1))
      throw new RangeError("Contact weight must lie in [0, 1]");
    if (weight === 0) return [];
    checkFrame(prop);
    for (const { hand } of chains)
      if (contains(hand.shoulder, prop)) throw new Error("Use an independent prop target");
    for (const { bone, base } of saved) {
      checkFrame(bone);
      base.copy(bone.quaternion);
    }
    active = true;
    try {
      const clamps = chains.map(({ hand }) => solve(hand, prop));
      if (weight < 1)
        for (const { bone, base } of saved) bone.quaternion.slerp(base, 1 - weight);
      return chains.map(({ hand }, i) => ({ ...sampleContact(prop, hand), clamp: clamps[i] }));
    } catch (error) {
      restore();
      throw error;
    }
  }
  return { restore, apply };
}
