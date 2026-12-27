// People who sit, move and can be posed by hand.
//
// - Drop a person on a sofa, chair, stool, bench or bed and they sit down on it. The seat
//   is read from the furniture's own shape: how high it is, which side the back is on and
//   whether it has arms. Drag them off and they stand up again.
// - While they are on screen, people breathe, shift a little and look around. That is only
//   how they are drawn: the saved shape stays still, so Undo, saving and printing are exact.
// - Pick a person and press Move joints to drag their hands, elbows, knees, feet, head and chest.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { giveFinish } from './look.js';
import { BODY, HAIR_PIVOT, LOOSE_PIVOT, rigOf, spineTurn, headTurn, personParts, personCenter, makePerson } from './people.js';

const SEATS = /couch|sofa|armchair|chair|stool|bench|\bbed|bed_|ottoman|beanbag|seat/i;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/* ---------------------------------------------------------- postures */

// Arms and spine for each way of sitting. The legs are worked out from the seat height.
const POSTURES = {
  lounge: { name: 'Lean back, arms loose', spine: [-0.26, 0, 0], head: [0.12, 0], arm: [[0.26, -0.88, 0.4], [-0.53, -0.69, 0.5]] },
  armrest: { name: 'Arms on the armrests', spine: [-0.2, 0, 0], head: [0.08, 0], arm: [[0.5, -0.85, 0.12], [0.02, 0.02, 1]] },
  focused: { name: 'Concentrated', spine: [0.28, 0, 0], head: [0.12, 0], arm: [[0.1, -0.9, 0.5], [-0.12, -0.42, 0.9]] },
  upright: { name: 'Upright', spine: [0, 0, 0], head: [0, 0], arm: [[0.14, -1, 0.25], [-0.05, -0.35, 1]] },
  relaxed: { name: 'Leaning on hands', spine: [-0.28, 0, 0], head: [0.1, 0], arm: [[0.3, -0.88, -0.42], [0.1, -1, -0.12]] },
  thinking: { name: 'Thinking', spine: [0.22, 0, 0.05], head: [0.18, -0.15], arm: [[0.08, -0.75, 0.68], [-0.45, 0.88, 0.2]], armL: [[0.1, -0.9, 0.5], [-0.3, -0.3, 0.9]] },
  crossed: { name: 'Legs crossed', spine: [-0.14, 0, 0], head: [0.05, 0], arm: [[0.12, -0.95, 0.35], [-0.5, -0.25, 0.85]], cross: true },
};

function postureFor(name, seat) {
  if (/couch|sofa|beanbag/i.test(name)) return 'lounge';
  if (/armchair/i.test(name) || seat.arms) return 'armrest';
  if (/bed|ottoman/i.test(name)) return 'relaxed';
  if (seat.back) return 'focused';
  return 'upright';
}

/* ------------------------------------------- reading the furniture */

// Looks down at the furniture from above on a grid. The commonest height is the seat;
// an edge that stands well above it is a back, and two facing raised edges are arms.
function findSeat(piece, at) {
  piece.updateMatrixWorld();
  if (!piece.geometry.boundingBox) piece.geometry.computeBoundingBox();
  const local = piece.geometry.boundingBox;
  const N = 25;
  const ray = new THREE.Raycaster();
  const world = new THREE.Box3().setFromObject(piece, true);
  const floor = world.min.y, tall = world.max.y - floor;
  if (tall < 1e-3) return null;
  const cells = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const p = V(THREE.MathUtils.lerp(local.min.x, local.max.x, (i + 0.5) / N), 0, THREE.MathUtils.lerp(local.min.z, local.max.z, (j + 0.5) / N)).applyMatrix4(piece.matrixWorld);
      ray.set(V(p.x, world.max.y + 1, p.z), V(0, -1, 0));
      const hit = ray.intersectObject(piece, false)[0];
      if (hit) cells.push({ i, j, p: hit.point });
    }
  }
  if (!cells.length) return null;
  const bins = new Array(30).fill(0);
  const binOf = (y) => Math.min(29, Math.floor(((y - floor) / tall) * 30));
  for (const c of cells) bins[binOf(c.p.y)]++;
  let best = -1, score = 0;
  for (let b = 3; b < 30; b++) {
    const s = bins[b] + 0.6 * ((bins[b - 1] ?? 0) + (bins[b + 1] ?? 0));
    if (s > score) { score = s; best = b; }
  }
  if (best < 0) return null;
  const near = cells.filter((c) => Math.abs(binOf(c.p.y) - best) <= 1);
  const seatY = near.reduce((s, c) => s + c.p.y, 0) / near.length;

  const raised = (c) => c.p.y > seatY + tall * 0.1;
  const share = (test) => {
    const edge = cells.filter(test);
    return edge.length ? edge.filter(raised).length / edge.length : 0;
  };
  const band = Math.ceil(N * 0.2);
  const mid = (k) => k > N * 0.25 && k < N * 0.75;
  const sides = [
    { dir: V(-1, 0, 0), share: share((c) => c.i < band && mid(c.j)) },
    { dir: V(1, 0, 0), share: share((c) => c.i >= N - band && mid(c.j)) },
    { dir: V(0, 0, -1), share: share((c) => c.j < band && mid(c.i)) },
    { dir: V(0, 0, 1), share: share((c) => c.j >= N - band && mid(c.i)) },
  ];
  const back = [...sides].sort((a, b) => b.share - a.share)[0];
  const hasBack = back.share > 0.25;
  const size = local.getSize(V(0, 0, 0)).multiply(piece.scale);
  let front;
  if (/bed/i.test(piece.userData.name)) {
    // on a bed you sit on the long edge nearest to where you were dropped
    const l = piece.worldToLocal(at.clone());
    front = size.x > size.z ? V(0, 0, Math.sign(l.z) || 1) : V(Math.sign(l.x) || 1, 0, 0);
  } else front = hasBack ? back.dir.clone().negate() : V(0, 0, 1);
  const across = V(front.z, 0, -front.x);
  const arms = sides.filter((s) => Math.abs(s.dir.dot(across)) > 0.9).every((s) => s.share > 0.35);
  const q = piece.getWorldQuaternion(new THREE.Quaternion());
  front.applyQuaternion(q).setY(0).normalize();
  across.set(front.z, 0, -front.x);

  const flat = near.filter((c) => !raised(c));
  // a bed's blanket can stop short of its edge, so there the whole footprint counts
  const pool = /bed/i.test(piece.userData.name) ? cells : flat.length ? flat : near;
  const range = (axis) => {
    const v = pool.map((c) => c.p.dot(axis));
    return [Math.min(...v), Math.max(...v)];
  };
  return { seatY, floor, front, across, back: hasBack, arms, depth: range(front), width: range(across), bed: /bed/i.test(piece.userData.name) };
}

/* -------------------------------------------------------- joint math */

// Two bones from `root` reaching for `target`, bending towards `bend`.
function reach(root, target, [a, b], bend) {
  const to = target.clone().sub(root);
  const d = clamp(to.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const dir = to.lengthSq() > 1e-10 ? to.normalize() : V(0, -1, 0);
  const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  let side = bend.clone().addScaledVector(dir, -bend.dot(dir));
  if (side.lengthSq() < 1e-8) side = V(0, 0, 1).addScaledVector(dir, -dir.z);
  if (side.lengthSq() < 1e-8) side = V(1, 0, 0);
  side.normalize();
  const first = dir.clone().multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos));
  const joint = root.clone().addScaledVector(first, a);
  const second = root.clone().addScaledVector(dir, d).sub(joint).normalize();
  return [first, second];
}

function seatedRig(key, drop, unit) {
  const p = POSTURES[key];
  const hip = V(0, BODY.hip.y, 0);
  // the foot goes to the floor if the legs are long enough, and dangles if not
  const ankleY = hip.y - Math.min(drop / unit - 0.09, 0.72);
  const [thigh] = BODY.leg;
  const down = hip.y - ankleY;
  const kneeY = Math.max(hip.y - 0.04, ankleY + BODY.leg[1]);
  const forward = Math.sqrt(Math.max(0.01, thigh * thigh - (kneeY - hip.y) ** 2));
  const leg = reach(hip, V(0.03, ankleY, forward + (down < 0.34 ? 0.2 : 0.03)), BODY.leg, V(0, 1, 1)).map((v) => v.toArray());
  const rig = { armR: p.arm, armL: p.armL ?? p.arm, legR: leg, legL: leg, spine: [...p.spine], head: [...p.head] };
  if (p.cross) { rig.legR = [[-0.32, 0.25, 0.92], [-0.5, -0.78, 0.38]]; }
  return JSON.parse(JSON.stringify(rig));
}

function mixRig(a, b, t) {
  const out = {};
  for (const k of ['armR', 'armL', 'legR', 'legL']) {
    out[k] = [0, 1].map((i) => {
      const from = V(...a[k][i]).normalize(), to = V(...b[k][i]).normalize();
      const q = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(from, to), t);
      return from.applyQuaternion(q).toArray();
    });
  }
  out.spine = a.spine.map((x, i) => x + (b.spine[i] - x) * t);
  out.head = a.head.map((x, i) => x + (b.head[i] - x) * t);
  return out;
}

/* ================================================================ app */

export function initSit(app) {
  const { $, state, world, scene, camera, controls, renderer } = app;
  const isPerson = (o) => !!o?.userData.person;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let alive = localStorage.getItem('techsparxAlive') !== 'off';

  const centers = new WeakMap();           // person data -> middle of the figure
  // Measuring means building the whole figure, so it is done once for each look, never while drawing.
  const sizes = new WeakMap(), measured = new Map(), texts = new WeakMap();
  const centerOf = (person) => {
    if (!centers.has(person)) {
      const { persona: _, moves: __, attacks: ___, quest: ____, anim: ________, breeze: _____, detail: ______, muscle: _______, ...look } = person, key = JSON.stringify(look);
      if (!measured.has(key)) { if (measured.size > 400) measured.clear(); measured.set(key, personCenter(person)); }
      centers.set(person, measured.get(key));
    }
    return centers.get(person);
  };
  const textOf = (person) => texts.get(person) ?? texts.set(person, JSON.stringify(person)).get(person);
  const hipOffset = (person, size) => BODY.hip.clone().multiplyScalar(size).sub(centerOf(person));
  const sizeOf = (person) => {
    if (!sizes.has(person)) { const parts = personParts(person); [parts.lower, parts.upper, parts.head, parts.hair, parts.loose].flat().forEach((g) => g.dispose()); sizes.set(person, parts.size); }
    return sizes.get(person);
  };
  const hipWorld = (obj) => {
    obj.updateMatrixWorld();
    return hipOffset(obj.userData.person, sizeOf(obj.userData.person)).applyMatrix4(obj.matrixWorld);
  };

  // Puts a new body on a person, with their hips at a given spot.
  function settle(obj, person, hip, turn = obj.quaternion.clone(), scale = obj.scale.clone(), support = app.byId(obj.userData.supportId)) {
    app.replaceGeometry(obj, makePerson(person));
    obj.userData.person = person;
    obj.scale.copy(scale);
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, turn);
    obj.position.copy(hip).sub(hipOffset(person, sizeOf(person)).multiply(scale).applyQuaternion(turn));
    obj.updateMatrixWorld();
    if (support && !obj.userData.free) {
      const foot = obj.position.clone().setY(app.worldBox(obj).min.y);
      app.attach(obj, support, foot, UP);
    }
    giveFinish(obj);
    app.revision++;
  }

  function rebuild(obj, person) {
    settle(obj, person, hipWorld(obj));
    app.refreshInspector();
  }

  /* ------------------------------------------- the figures on screen */

  const actors = new Map();                // person object -> how it is drawn
  let editing = null;                      // { obj, rig } while joints are being moved
  let preview = null;                      // { obj, rig, hip } while a slider or joint is dragged

  function makeActor(obj) {
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    const frame = new THREE.Group();
    const chest = new THREE.Group(), head = new THREE.Group(), hairPivot = new THREE.Group();
    chest.position.copy(BODY.hip);
    head.position.copy(BODY.neck).sub(BODY.hip);
    hairPivot.position.copy(HAIR_PIVOT);          // the hair swings from the crown (humans-pro.js)
    head.add(hairPivot);
    const loosePivot = new THREE.Group();         // hoods, hems and coat tails swing from the chest
    loosePivot.position.copy(LOOSE_PIVOT).sub(BODY.hip);
    chest.add(loosePivot);
    const offsets = [V(0, 0, 0), BODY.hip.clone().negate(), BODY.neck.clone().negate(), BODY.neck.clone().add(HAIR_PIVOT).negate(), LOOSE_PIVOT.clone().negate()];
    const meshes = [frame, chest, head, hairPivot, loosePivot].map((parent, k) => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), obj.material);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.raycast = () => {};
      m.position.copy(offsets[k]);
      parent.add(m);
      return m;
    });
    chest.add(head);
    frame.add(chest);
    root.add(frame);
    scene.add(root);
    root.visible = false;
    (app.hiddenInPictures ?? []).push(() => (app.livingBody ? [] : [root]));      // living bodies are in the picture, the solid stand-ins are not
    return { root, frame, chest, head, hairPivot, loosePivot, meshes, key: null, rig: null, anim: null, shared: false, phase: (obj.userData.id * 2.399) % 6.283 };
  }

  // Bodies in motion (walking, talking) come back to the same few rigs again and again, so
  // those are kept, ready to show, instead of being rebuilt every frame.
  const shapeCache = new Map();
  const inUse = (geos) => [...actors.values()].some((a) => a.meshes[0].geometry === geos[0]);
  function shapeActor(actor, person, rig, cacheKey = null) {
    if (app.livingBody) return;                   // humans-living.js bends one smooth body instead
    let geos = cacheKey ? shapeCache.get(cacheKey) : null;
    if (!geos) {
      const parts = personParts({ ...person, rig }, true);
      geos = [parts.lower, parts.upper, parts.head, parts.hair, parts.loose].map((list) => {
        const g = list.length ? mergeGeometries(list) : new THREE.BufferGeometry();
        list.forEach((p) => p.dispose());
        return g;
      });
      if (cacheKey) {
        shapeCache.set(cacheKey, geos);
        for (const [key, old] of shapeCache) {
          if (shapeCache.size <= 260) break;
          if (key === cacheKey || inUse(old)) continue;
          old.forEach((g) => g.dispose());
          shapeCache.delete(key);
        }
      }
    }
    actor.meshes.forEach((m, k) => { if (!actor.shared) m.geometry.dispose(); m.geometry = geos[k]; });
    actor.shared = !!cacheKey;
  }

  function dropActor(obj, actor) {
    app.livingBody?.strip(actor);
    scene.remove(actor.root);
    if (!actor.shared) actor.meshes.forEach((m) => m.geometry.dispose());
    actors.delete(obj);
  }

  // Other files (npc-ai.js) can steer how a person is drawn: { rig, key, bob }. The key names
  // the rig so its shape can be kept; bob lifts the hips a little with each step.
  const drives = new Map();

  // Start moving smoothly from how the person looked a moment ago to how they are now.
  function glide(obj, from, seconds = 0.75) {
    const actor = actors.get(obj) ?? actors.set(obj, makeActor(obj)).get(obj);
    actor.anim = { ...from, t: 0, seconds };
  }
  const look = (obj) => ({
    rig: rigOf(obj.userData.person), hip: hipWorld(obj),
    turn: obj.quaternion.clone(), scale: obj.scale.clone(),
  });

  const time = { t: 0 }, rigs = new WeakMap(), spare = { scale: V(0, 0, 0), e: new THREE.Euler(0, 0, 0, 'YXZ'), q: new THREE.Quaternion() };
  app.frameHooks.push((dt) => {
    time.t += dt;
    const lively = alive && !reduced.matches, held = app.sit.held;        // held: being posed in the Animate screen, so they keep perfectly still
    for (const [obj, actor] of actors) if (!world.children.includes(obj) || !isPerson(obj)) dropActor(obj, actor);
    for (const obj of drives.keys()) if (!world.children.includes(obj) || !isPerson(obj)) drives.delete(obj);
    for (const obj of world.children) {
      if (!isPerson(obj)) continue;
      let actor = actors.get(obj);
      const live = lively && obj !== held;
      const posing = preview?.obj === obj;
      const drive = editing?.obj === obj ? null : drives.get(obj);
      if (!actor && (live || posing || drive)) actors.set(obj, actor = makeActor(obj));
      if (!actor) continue;
      actor.root.visible = (live || posing || !!actor.anim || !!drive) && !obj.userData.hole && obj.visible;
      if (!actor.root.visible) continue;

      const person = obj.userData.person;
      let rig, hip = hipWorld(obj), turn = obj.quaternion, scale = obj.scale;
      if (posing) {
        rig = preview.rig;
        shapeActor(actor, person, rig);
        actor.key = null;
      } else if (actor.anim) {
        const a = actor.anim;
        a.t = Math.min(1, a.t + dt / a.seconds);
        const k = ease(a.t);
        rig = mixRig(a.rig, rigOf(person), k);
        if (!a.follow) {
          hip = a.hip.clone().lerp(hip, k);
          hip.y += Math.sin(Math.PI * k) * 0.12 * scale.y;
          turn = a.turn.clone().slerp(obj.quaternion, k);
          scale = a.scale.clone().lerp(obj.scale, k);
        }
        shapeActor(actor, person, rig);
        actor.key = null;
        if (a.t >= 1) actor.anim = null;
      } else if (drive?.rig) {
        rig = drive.rig;
        if (!app.livingBody) { const key = `${textOf(person)}|${drive.key}`; if (actor.key !== key) { shapeActor(actor, person, rig, key); actor.key = key; } }
        if (drive.bob && !app.livingBody) hip.y += drive.bob;
      } else {
        rig = rigs.get(person) ?? rigs.set(person, rigOf(person)).get(person);
        if (!app.livingBody) { const key = `${obj.geometry.uuid}|${textOf(person)}`; if (actor.key !== key) { shapeActor(actor, person, rig); actor.key = key; } }
      }
      actor.rig = rig;

      const size = sizeOf(person);
      actor.root.matrix.compose(hip, turn, spare.scale.copy(scale).multiplyScalar(size));
      actor.frame.position.copy(BODY.hip).negate();
      actor.chest.quaternion.setFromEuler(spare.e.set(rig.spine[0], rig.spine[1], rig.spine[2], 'YXZ'));
      actor.head.quaternion.setFromEuler(spare.e.set(rig.head[0], rig.head[1], 0, 'YXZ'));
      actor.chest.scale.setScalar(1);
      if (live && !posing && editing?.obj !== obj) {
        const t = time.t + actor.phase * 7, p = actor.phase;
        const breath = Math.sin(t * 1.7);
        actor.chest.scale.set(1 + breath * 0.008, 1 + breath * 0.006, 1 + breath * 0.022);
        const e = spare.e.set(
          Math.sin(t * 0.43 + p) * 0.018 + breath * 0.006, Math.sin(t * 0.29 + p * 2) * 0.035, Math.sin(t * 0.37 + p * 3) * 0.02, 'YXZ');
        actor.chest.quaternion.multiply(spare.q.setFromEuler(e));
        // the head rests, then turns to something new, like someone looking about
        const beat = t / 3.6, n = Math.floor(beat), f = ease(clamp((beat - n) * 2.6, 0, 1));
        const x0 = Math.sin((n - 1) * 12.9898 + p) * 0.16, y0 = Math.sin((n - 1) * 78.233 + p * 1.7) * 0.6, x1 = Math.sin(n * 12.9898 + p) * 0.16, y1 = Math.sin(n * 78.233 + p * 1.7) * 0.6;
        e.set(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, Math.sin(t * 0.5 + p) * 0.03, 'YXZ');
        actor.head.quaternion.multiply(spare.q.setFromEuler(e));
      }
      app.livingBody?.pose(obj, actor, person, rig, { dt, live, posing: posing || editing?.obj === obj, animating: !!actor.anim, seated: !!person.seat });
      actor.root.matrixWorldNeedsUpdate = true;
    }
    drawHandles();
  });

  // While a person is drawn live, their still shape is left out of the picture on screen.
  const render = app.renderFrame, hidden = [];
  app.renderFrame = (picture = false) => {
    hidden.length = 0;
    for (const [obj, actor] of actors) {
      if (!actor.root.visible) continue;
      if (picture && !app.livingBody) { actor.root.visible = false; continue; }
      obj.visible = false;
      hidden.push(obj);
    }
    try {
      if (render) render(picture); else renderer.render(scene, camera);
    } finally {
      for (const obj of hidden) obj.visible = true;
    }
  };

  /* --------------------------------------------- sitting and standing */

  function seatUnder(obj) {
    let o = app.byId(obj.userData.supportId);
    for (let hops = 0; o && isPerson(o) && hops < 8; hops++) o = app.byId(o.userData.supportId);
    return o && SEATS.test(o.userData.name) ? o : null;
  }

  function sitDown(obj, piece) {
    const seat = findSeat(piece, obj.position);
    if (!seat) return;
    const before = look(obj);
    const old = obj.userData.person;
    const size = sizeOf(old);
    const height = seat.seatY - seat.floor;
    // library furniture comes in all sizes, so the person grows or shrinks to suit it
    const base = obj.scale.clone().divideScalar(old.seat?.grow || 1);
    const natural = 0.46 * size * base.y;
    let grow = 1;
    if (height > 0.05) grow = clamp(height / natural, 0.55, seat.bed ? 1.55 : 1.8);
    if (Math.abs(grow - 1) < 0.12) grow = 1;
    const scale = base.multiplyScalar(grow);
    const unit = size * scale.y;

    const key = postureFor(piece.userData.name, seat);
    const person = { ...old, pose: 'sit', seat: { posture: key, grow, drop: height + 0.1 * unit, unit } };
    person.rig = seatedRig(key, person.seat.drop, unit);

    const margin = 0.24 * unit;
    let along = obj.position.dot(seat.across);
    along = seat.width[1] - seat.width[0] > margin * 2 ? clamp(along, seat.width[0] + margin, seat.width[1] - margin) : (seat.width[0] + seat.width[1]) / 2;
    // far enough forward that the knees clear the front edge and the shins hang in front of it
    const deep = Math.max(seat.depth[1] - (seat.bed ? 0.2 : 0.27) * unit, seat.depth[0] + 0.12 * unit);
    const hip = seat.front.clone().multiplyScalar(deep).addScaledVector(seat.across, along);
    hip.y = seat.seatY + 0.1 * unit;
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(seat.front.x, seat.front.z));
    obj.userData.free = false;
    settle(obj, person, hip, turn, scale, piece);
    glide(obj, before);
    app.toast(`${obj.userData.name} sat down. Press Move joints to pose them.`);
  }

  function standUp(obj) {
    const old = obj.userData.person;
    const from = rigOf(old);
    const person = { ...old, pose: 'stand' };
    delete person.seat;
    delete person.rig;
    app.replaceGeometry(obj, makePerson(person));
    obj.userData.person = person;
    obj.scale.divideScalar(old.seat.grow || 1);
    obj.updateMatrixWorld();
    giveFinish(obj);
    glide(obj, { rig: from, follow: true }, 0.4);
  }

  app.dragHooks.push((obj) => { if (isPerson(obj) && obj.userData.person.seat) standUp(obj); });
  app.dropHooks.push((obj) => {
    if (!isPerson(obj) || obj.userData.person.seat || state.extra.size) return;
    const piece = seatUnder(obj);
    if (piece) sitDown(obj, piece);
  });

  /* ----------------------------------------------------- joint handles */

  const layer = document.createElement('div');
  layer.id = 'jointLayer';
  layer.hidden = true;
  const KNOBS = [
    ['handR', 'Right hand'], ['handL', 'Left hand'], ['elbowR', 'Right arm: drag to swing it all the way round'], ['elbowL', 'Left arm: drag to swing it all the way round'],
    ['footR', 'Right foot'], ['footL', 'Left foot'], ['kneeR', 'Right leg'], ['kneeL', 'Left leg'],
    ['head', 'Head'], ['chest', 'Spine'],
  ];
  const knobs = new Map(KNOBS.map(([id, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `joint ${id.replace(/[RL]$/, '')}`;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => grab(id, e));
    layer.append(b);
    return [id, b];
  }));
  $('#viewport').parentElement.append(layer);

  // Every joint's place in the figure's own units, for a given rig.
  function joints(rig) {
    const sq = spineTurn(rig);
    const chest = (p) => p.sub(BODY.hip).applyQuaternion(sq).add(BODY.hip);
    const out = { sq };
    for (const [s, side] of [['R', 1], ['L', -1]]) {
      const aim = ([x, y, z]) => V(x * side, y, z).normalize();
      const shoulder = V(BODY.shoulderX * side, BODY.shoulderY, 0);
      const elbow = shoulder.clone().addScaledVector(aim(rig[`arm${s}`][0]), BODY.arm[0]);
      const hand = elbow.clone().addScaledVector(aim(rig[`arm${s}`][1]), BODY.arm[1]);
      out[`elbow${s}`] = chest(elbow);
      out[`hand${s}`] = chest(hand);
      const top = V(BODY.hipX * side, BODY.hip.y, 0);
      out[`knee${s}`] = top.clone().addScaledVector(aim(rig[`leg${s}`][0]), BODY.leg[0]);
      out[`foot${s}`] = out[`knee${s}`].clone().addScaledVector(aim(rig[`leg${s}`][1]), BODY.leg[1]);
    }
    out.head = chest(V(0, 0.3, 0).applyQuaternion(headTurn(rig)).add(BODY.neck));
    out.chest = chest(V(0, 1.2, 0));
    return out;
  }

  // figure units -> the world, with the hips held where they are
  function figureMatrix(obj) {
    const size = sizeOf(obj.userData.person);
    const hip = preview?.obj === obj ? preview.hip : hipWorld(obj);
    return new THREE.Matrix4().compose(hip, obj.quaternion, obj.scale.clone().multiplyScalar(size))
      .multiply(new THREE.Matrix4().makeTranslation(-BODY.hip.x, -BODY.hip.y, -BODY.hip.z));
  }

  function drawHandles() {
    if (editing && (state.selected !== editing.obj || !world.children.includes(editing.obj) || !isPerson(editing.obj) || app.walking)) stopEditing();
    layer.hidden = !editing || state.presenting;
    if (layer.hidden) return;
    const rig = preview?.obj === editing.obj ? preview.rig : rigOf(editing.obj.userData.person);
    const m = figureMatrix(editing.obj), j = joints(rig);
    const rect = renderer.domElement.getBoundingClientRect(), host = layer.getBoundingClientRect();
    for (const [id, b] of knobs) {
      const p = j[id].clone().applyMatrix4(m).project(camera);
      b.hidden = p.z > 1;
      b.style.transform = `translate(${rect.left - host.left + (p.x + 1) / 2 * rect.width}px, ${rect.top - host.top + (1 - p.y) / 2 * rect.height}px)`;
    }
  }

  function grab(id, down) {
    if (!editing || state.busy || down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const obj = editing.obj;
    const before = app.snapshot();
    const rig = rigOf(obj.userData.person);
    preview = { obj, rig, hip: hipWorld(obj) };
    controls.enabled = false;
    const m = figureMatrix(obj), inverse = m.clone().invert();
    const at = joints(rig)[id].applyMatrix4(m);
    let last = { x: down.clientX, y: down.clientY }, moved = false;
    const ray = new THREE.Raycaster();

    const move = (e) => {
      if (e.pointerId !== down.pointerId) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      if (!dx && !dy) return;
      moved = true;
      const s = id.slice(-1), side = s === 'L' ? -1 : 1;
      if (/^(hand|foot)/.test(id)) {
        // hands and feet follow the cursor; with Shift they go nearer or further away
        const view = camera.getWorldDirection(V(0, 0, 0));
        if (e.shiftKey) at.addScaledVector(view, -dy * 0.006 * obj.scale.y);
        else {
          const rect = renderer.domElement.getBoundingClientRect();
          ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2), camera);
          ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(view, at), at);
        }
        const target = at.clone().applyMatrix4(inverse);
        const arm = id.startsWith('hand');
        let root;
        if (arm) {
          target.sub(BODY.hip).applyQuaternion(spineTurn(rig).invert()).add(BODY.hip);
          root = V(BODY.shoulderX * side, BODY.shoulderY, 0);
        } else root = V(BODY.hipX * side, BODY.hip.y, 0);
        const k = `${arm ? 'arm' : 'leg'}${s}`;
        const bend = V(rig[k][0][0] * side, rig[k][0][1], rig[k][0][2]).add(arm ? V(0, -0.15, -0.15) : V(0, 0.15, 0.3));
        rig[k] = reach(root, target, arm ? BODY.arm : BODY.leg, bend).map((v) => [v.x * side, v.y, v.z]);
      } else if (/^(elbow|knee)/.test(id)) {
        // the whole limb swings freely, as far round as you like
        const arm = id.startsWith('elbow');
        const k = `${arm ? 'arm' : 'leg'}${s}`;
        const frame = obj.quaternion.clone();
        if (arm) frame.multiply(spineTurn(rig));
        const inv = frame.invert();
        const right = V(1, 0, 0).applyQuaternion(camera.quaternion).applyQuaternion(inv);
        const toward = V(0, 0, 1).applyQuaternion(camera.quaternion).applyQuaternion(inv);
        const q = e.shiftKey
          ? new THREE.Quaternion().setFromAxisAngle(right, dy * 0.012)
          : new THREE.Quaternion().setFromAxisAngle(toward, (dx + dy) * -0.012 * (s === 'L' ? -1 : 1));
        rig[k] = rig[k].map(([x, y, z]) => {
          const v = V(x * side, y, z).applyQuaternion(q);
          return [v.x * side, v.y, v.z];
        });
      } else if (id === 'head') {
        rig.head = [clamp(rig.head[0] + dy * 0.008, -0.9, 0.9), clamp(rig.head[1] + dx * 0.01, -1.4, 1.4)];
      } else {
        rig.spine = [clamp(rig.spine[0] + dy * 0.006, -0.9, 1.2), e.shiftKey ? clamp(rig.spine[1] + dx * 0.008, -1, 1) : rig.spine[1], e.shiftKey ? rig.spine[2] : clamp(rig.spine[2] - dx * 0.006, -0.7, 0.7)];
      }
    };
    const up = (e) => {
      if (e.pointerId !== down.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      controls.enabled = true;
      if (moved) commitRig(obj, rig, before); else preview = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  function commitRig(obj, rig, before) {
    const hip = preview?.obj === obj ? preview.hip : hipWorld(obj);
    preview = null;
    if (!world.children.includes(obj) || !isPerson(obj)) return;
    app.pushUndo(before);
    settle(obj, { ...obj.userData.person, rig: JSON.parse(JSON.stringify(rig)) }, hip);
    app.refreshInspector();
  }

  function stopEditing() {
    editing = null;
    preview = null;
    layer.hidden = true;
    $('#jointsBtn')?.classList.remove('active');
  }

  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing) stopEditing(); });

  /* ----------------------------------------------- the settings panel */

  const panel = document.createElement('div');
  panel.id = 'bodyBox';
  panel.innerHTML = `
    <button type="button" class="btn wide accent" id="jointsBtn" data-tip="Shows dots on the body. Drag hands and feet to place them, elbows and knees to swing a limb right round, the head and chest to turn them. Hold Shift for depth or twist."><span>Move joints</span></button>
    <label class="picker" id="postureRow" data-tip="How they sit.">Sitting posture <select id="posture"></select></label>
    <div id="bodySliders"></div>
    <button type="button" class="btn wide" id="resetBody" data-tip="Puts the body back the way the pose started."><span>Reset body</span></button>
    <label class="check" data-tip="People breathe and look around."><input type="checkbox" id="aliveBox"> Bring people to life</label>`;
  $('#personBox').append(panel);

  const SLIDERS = [
    ['Lean forward / back', 'spine', 0, -50, 65], ['Twist', 'spine', 1, -55, 55], ['Lean sideways', 'spine', 2, -40, 40],
    ['Head up / down', 'head', 0, -50, 50], ['Head left / right', 'head', 1, -80, 80],
  ];
  let sliderBefore = null;
  const sliders = SLIDERS.map(([label, part, i, min, max]) => {
    const row = document.createElement('label');
    row.className = 'joint-slider';
    const name = document.createElement('span');
    name.textContent = label;
    const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step: 1, value: 0 });
    input.addEventListener('input', () => {
      const obj = state.selected;
      if (!isPerson(obj) || state.busy) return;
      if (preview?.obj !== obj) {
        sliderBefore = app.snapshot();
        preview = { obj, rig: rigOf(obj.userData.person), hip: hipWorld(obj) };
      }
      preview.rig[part][i] = THREE.MathUtils.degToRad(+input.value);
    });
    input.addEventListener('change', () => {
      const obj = state.selected;
      if (preview?.obj === obj && sliderBefore) commitRig(obj, preview.rig, sliderBefore);
      sliderBefore = null;
    });
    row.append(name, input);
    $('#bodySliders').append(row);
    return { input, part, i };
  });

  for (const [value, p] of Object.entries(POSTURES)) $('#posture').append(new Option(p.name, value));
  $('#posture').addEventListener('change', (e) => {
    const obj = state.selected;
    e.target.blur();
    if (!isPerson(obj) || !obj.userData.person.seat || state.busy) return;
    const before = look(obj);
    app.pushUndo();
    const seat = { ...obj.userData.person.seat, posture: e.target.value };
    settle(obj, { ...obj.userData.person, seat, rig: seatedRig(seat.posture, seat.drop, seat.unit) }, before.hip);
    glide(obj, before, 0.6);
    app.refreshInspector();
  });

  $('#jointsBtn').addEventListener('click', () => {
    if (editing) return stopEditing();
    const obj = state.selected;
    if (!isPerson(obj)) return;
    editing = { obj };
    $('#jointsBtn').classList.add('active');
    app.toast('Drag the dots. Hold Shift to push a hand or foot nearer or further away. Esc when you are done.');
  });
  $('#resetBody').addEventListener('click', () => {
    const obj = state.selected;
    if (!isPerson(obj) || state.busy) return;
    const person = { ...obj.userData.person };
    const before = look(obj);
    app.pushUndo();
    if (person.seat) person.rig = seatedRig(person.seat.posture, person.seat.drop, person.seat.unit);
    else delete person.rig;
    settle(obj, person, before.hip);
    glide(obj, before, 0.5);
    app.refreshInspector();
  });
  $('#aliveBox').checked = alive;
  $('#aliveBox').addEventListener('change', (e) => {
    alive = e.target.checked;
    localStorage.setItem('techsparxAlive', alive ? 'on' : 'off');
  });

  app.refreshHooks.push(() => {
    const person = state.selected?.userData.person;
    if (!person) return;
    const rig = rigOf(person);
    for (const s of sliders) if (document.activeElement !== s.input) s.input.value = Math.round(THREE.MathUtils.radToDeg(rig[s.part][s.i]));
    $('#postureRow').hidden = !person.seat;
    if (person.seat && POSTURES[person.seat.posture]) $('#posture').value = person.seat.posture;
  });

  app.sit = {
    rebuild, actors, drives, sitDown, standUp, seatUnder,
    isSeat: (o) => !!o && !isPerson(o) && SEATS.test(o.userData.name ?? ''),
    live: () => alive && !reduced.matches,
    held: null,
    posing: (obj) => editing?.obj === obj || preview?.obj === obj || app.sit.held === obj,
  };
}
