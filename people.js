// Human figures that can be posed and dressed.

import * as THREE from 'three';
import { giveFinish } from './look.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { standardize, tidy, fuse, box, paintGeometry, centerGeometry } from './geometry.js';

export const PEOPLE = {
  adult: { name: 'Person', tip: 'Adds a grown-up.', size: 1, look: { hair: 'short', shirt: '#3a86ff', pants: '#34405e' } },
  dress: { name: 'Person in Dress', tip: 'Adds a grown-up wearing a dress.', size: 0.97, look: { hair: 'long', shirt: '#e0559b', pants: '#e0559b' }, skirt: true },
  child: { name: 'Child', tip: 'Adds a child.', size: 0.68, look: { hair: 'short', shirt: '#ff9f1c', pants: '#2a9d8f' }, bigHead: 1.2 },
  student: { name: 'Student', tip: 'Adds a student with a backpack.', size: 0.82, look: { hair: 'bun', shirt: '#9b5de5', pants: '#34405e' }, bigHead: 1.1, extra: 'backpack' },
  worker: { name: 'Builder', tip: 'Adds a builder with a hard hat and safety vest.', size: 1, look: { hair: 'short', shirt: '#ff7b00', pants: '#4a4e69' }, extra: 'hardhat' },
  scientist: { name: 'Scientist', tip: 'Adds a scientist in a lab coat.', size: 1, look: { hair: 'short', shirt: '#f4f4f6', pants: '#34405e' }, extra: 'coat' },
};

// Each limb is two directions: upper then lower. x points away from the body,
// y up, z forward. "r" is the right side and "l" the left.
const down = [0.04, -1, 0];
const rest = [[0.16, -1, 0], [0.08, -1, 0.06]];
export const POSES = {
  stand: { name: 'Standing', armR: rest, armL: rest, legR: [down, down], legL: [down, down] },
  walk: {
    name: 'Walking',
    armR: [[0.14, -1, -0.45], [0.08, -1, -0.15]], armL: [[0.14, -1, 0.45], [0.05, -0.8, 0.75]],
    legR: [[0.04, -1, 0.42], [0, -1, 0.14]], legL: [[0.04, -1, -0.28], [0, -1, -0.62]],
  },
  run: {
    name: 'Running',
    armR: [[0.18, -0.8, -0.8], [0.05, 0.15, -0.8]], armL: [[0.18, -0.6, 0.85], [0.02, 0.7, 0.55]],
    legR: [[0.04, -0.7, 0.8], [0, -1, 0.05]], legL: [[0.04, -1, -0.45], [0, -0.35, -1]],
  },
  wave: { name: 'Waving', armR: [[1, 0.15, 0], [0.3, 1, 0.1]], armL: rest, legR: [down, down], legL: [down, down] },
  cheer: { name: 'Cheering', armR: [[0.6, 0.8, 0], [0.25, 1, 0]], armL: [[0.6, 0.8, 0], [0.25, 1, 0]], legR: [[0.18, -1, 0], down], legL: [[0.18, -1, 0], down] },
  point: { name: 'Pointing', armR: [[0.15, -0.05, 1], [0.02, 0, 1]], armL: rest, legR: [down, down], legL: [down, down] },
  reach: { name: 'Arms Out', armR: [[1, 0.02, 0], [1, 0, 0]], armL: [[1, 0.02, 0], [1, 0, 0]], legR: [down, down], legL: [down, down] },
  sit: {
    name: 'Sitting',
    armR: [[0.14, -1, 0.25], [-0.05, -0.35, 1]], armL: [[0.14, -1, 0.25], [-0.05, -0.35, 1]],
    legR: [[0.08, -0.06, 1], down], legL: [[0.08, -0.06, 1], down],
  },
};

export const HAIR = { short: 'Short', long: 'Long', bun: 'Bun', none: 'None' };
export const SKINS = ['#ffdbc4', '#f1c27d', '#d9a066', '#b07442', '#8d5524', '#5c3a21'];

export const defaultPerson = (kind) => ({
  kind, pose: 'stand', skin: SKINS[2], hairColor: '#2f2320', ...PEOPLE[kind].look,
});

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Joining in pairs is much quicker than adding the pieces to one growing solid.
function join(parts) {
  let list = parts;
  while (list.length > 1) {
    const next = [];
    for (let i = 0; i < list.length; i += 2) next.push(i + 1 < list.length ? fuse([list[i], list[i + 1]]) : list[i]);
    list = next;
  }
  return list[0];
}

// A rounded rod from one joint to the next.
function rod(from, to, radius, color) {
  const direction = to.clone().sub(from);
  const g = new THREE.CapsuleGeometry(radius, direction.length(), 4, 14)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), direction.normalize()));
  const middle = from.clone().add(to).multiplyScalar(0.5);
  return standardize(g.translate(middle.x, middle.y, middle.z), color);
}

const ball = (r, at, color, sx = 1, sy = 1, sz = 1) => standardize(
  new THREE.SphereGeometry(r, 22, 16).scale(sx, sy, sz).translate(at.x, at.y, at.z), color);

const tube = (top, bottom, height, at, color, squash = 1) => standardize(
  new THREE.CylinderGeometry(top, bottom, height, 24).scale(1, 1, squash).translate(at.x, at.y, at.z), color);

// The rig: two directions per limb (as in POSES; arms are relative to the chest), the
// spine as [lean forward, twist, lean sideways] and the head as [nod, turn], in radians.
export const BODY = {
  hip: V(0, 0.84, 0), neck: V(0, 1.4, 0), shoulderY: 1.34, shoulderX: 0.22, hipX: 0.095,
  arm: [0.27, 0.25], leg: [0.38, 0.38],
};
const LIMBS = ['armR', 'armL', 'legR', 'legL'];
const num = (x, min, max) => (Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : 0);

export function rigOf(o) {
  const pose = POSES[o.pose] ?? POSES.stand;
  const rig = {};
  for (const k of LIMBS) {
    rig[k] = [0, 1].map((i) => {
      const d = o.rig?.[k]?.[i];
      const ok = Array.isArray(d) && d.length === 3 && d.every(Number.isFinite) && Math.hypot(...d) > 1e-6;
      return V(...(ok ? d : pose[k][i])).normalize().toArray();
    });
  }
  rig.spine = [0, 1, 2].map((i) => num(o.rig?.spine?.[i], -1.6, 1.6));
  rig.head = [0, 1].map((i) => num(o.rig?.head?.[i], -1.5, 1.5));
  return rig;
}

export const spineTurn = (rig) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...rig.spine, 'YXZ'));
export const headTurn = (rig) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rig.head[0], rig.head[1], 0, 'YXZ'));

const turnAbout = (g, q, pivot) => g.translate(-pivot.x, -pivot.y, -pivot.z).applyQuaternion(q).translate(pivot.x, pivot.y, pivot.z);

// The loose pieces of a figure, in three groups that move separately: legs, chest and head.
// With straight = true the spine and head are left unturned (the live view turns them itself).
export function personParts(options, straight = false) {
  const o = { ...defaultPerson(options.kind ?? 'adult'), ...options };
  const spec = PEOPLE[o.kind];
  const rig = rigOf(o);
  const sitting = rig.legR[0][1] > -0.6 || rig.legL[0][1] > -0.6;
  const lower = [], upper = [], headParts = [];
  const hip = BODY.hip;
  const headSize = 0.17 * (spec.bigHead ?? 1);
  const head = V(0, 1.5 + headSize * 0.85, 0);

  // body
  upper.push(tube(0.2, 0.16, 0.52, V(0, 1.14, 0), o.shirt, 0.65));
  upper.push(ball(0.2, V(0, 1.36, 0), o.shirt, 1, 0.45, 0.65));
  lower.push(ball(0.165, hip.clone().setY(0.87), o.pants, 1, 0.7, 0.7));
  upper.push(rod(V(0, 1.38, 0), V(0, head.y - headSize * 0.6, 0), 0.055, o.skin));

  for (const [side, arm, leg] of [[1, rig.armR, rig.legR], [-1, rig.armL, rig.legL]]) {
    const aim = ([x, y, z]) => V(x * side, y, z).normalize();
    const shoulder = V(BODY.shoulderX * side, BODY.shoulderY, 0);
    const elbow = shoulder.clone().addScaledVector(aim(arm[0]), BODY.arm[0]);
    const wrist = elbow.clone().addScaledVector(aim(arm[1]), BODY.arm[1]);
    upper.push(rod(shoulder, elbow, 0.064, o.shirt));
    upper.push(rod(elbow, wrist, 0.05, o.kind === 'scientist' ? o.shirt : o.skin));
    upper.push(ball(0.062, wrist.clone().addScaledVector(aim(arm[1]), 0.06), o.skin));

    const top = V(BODY.hipX * side, hip.y, 0);
    const knee = top.clone().addScaledVector(aim(leg[0]), BODY.leg[0]);
    const ankle = knee.clone().addScaledVector(aim(leg[1]), BODY.leg[1]);
    lower.push(rod(top, knee, 0.084, o.pants));
    lower.push(rod(knee, ankle, 0.064, spec.skirt ? o.skin : o.pants));
    lower.push(standardize(box(0.13, 0.085, 0.24, ankle.x, ankle.y - 0.05, ankle.z + 0.05), '#26242c'));
  }

  // head and face
  headParts.push(ball(headSize, head, o.skin, 0.94, 1, 0.94));
  for (const side of [-1, 1]) {
    headParts.push(ball(headSize * 0.11, head.clone().add(V(side * headSize * 0.33, headSize * 0.08, headSize * 0.87)), '#1d1b22'));
  }
  headParts.push(standardize(box(headSize * 0.42, headSize * 0.07, headSize * 0.12, 0, head.y - headSize * 0.38, headSize * 0.84), '#8c3b3b'));

  if (o.hair !== 'none' && spec.extra !== 'hardhat') {
    const cap = head.clone().add(V(0, headSize * 0.3, -headSize * 0.2));
    headParts.push(ball(headSize * 1.03, cap, o.hairColor, 1, 0.88, 0.96));
    if (o.hair === 'long') headParts.push(ball(headSize, head.clone().add(V(0, -headSize * 0.55, -headSize * 0.52)), o.hairColor, 1.05, 1.3, 0.55));
    if (o.hair === 'bun') headParts.push(ball(headSize * 0.45, head.clone().add(V(0, headSize * 0.85, -headSize * 0.65)), o.hairColor));
  }

  if (spec.skirt) {
    // a skirt hangs straight when standing and covers the lap when sitting
    if (sitting) lower.push(standardize(box(0.38, 0.16, 0.38, 0, 0.84, 0.18), o.pants));
    else lower.push(tube(0.16, 0.31, 0.44, V(0, 0.7, 0), o.pants, 0.75));
  }
  if (spec.extra === 'backpack') {
    upper.push(standardize(box(0.28, 0.36, 0.14, 0, 1.15, -0.18), '#ef476f'));
    for (const x of [-0.11, 0.11]) upper.push(standardize(box(0.04, 0.4, 0.03, x, 1.17, 0.125), '#ef476f'));
  }
  if (spec.extra === 'hardhat') {
    headParts.push(ball(headSize * 1.1, head.clone().add(V(0, headSize * 0.52, 0)), '#ffd23f', 1, 0.68, 1));
    headParts.push(tube(headSize * 1.3, headSize * 1.3, 0.025, head.clone().add(V(0, headSize * 0.52, 0)), '#ffd23f'));
    upper.push(tube(0.205, 0.172, 0.07, V(0, 1.12, 0), '#f4f4f6', 0.67));
  }
  if (spec.extra === 'coat') {
    if (!sitting) lower.push(tube(0.175, 0.24, 0.34, V(0, 0.76, 0), o.shirt, 0.68));
    upper.push(standardize(box(0.035, 0.5, 0.03, 0, 1.12, 0.12), '#5b7cfa'));
    for (const side of [-1, 1]) headParts.push(standardize(box(headSize * 0.46, headSize * 0.3, 0.015, side * headSize * 0.33, head.y + headSize * 0.08, headSize * 0.99), '#4a4e69'));
  }

  if (!straight) {
    const hq = headTurn(rig), sq = spineTurn(rig);
    headParts.forEach((g) => turnAbout(g, hq, BODY.neck));
    for (const g of [...upper, ...headParts]) turnAbout(g, sq, hip);
  }
  if (o.paint) for (const g of [...lower, ...upper, ...headParts]) paintGeometry(g, new THREE.Color(o.paint));      // painted all one color
  return { lower, upper, head: headParts, size: spec.size, rig };
}

// Where the middle of the figure is, in its own units: finished shapes are centered on this.
export function personCenter(options) {
  const { lower, upper, head, size } = personParts(options);
  const bounds = new THREE.Box3();
  for (const g of [...lower, ...upper, ...head]) {
    g.computeBoundingBox();
    bounds.union(g.boundingBox);
    g.dispose();
  }
  return bounds.getCenter(new THREE.Vector3()).multiplyScalar(size);
}

// A draft is only the loose pieces: instant, and good enough for a thumbnail.
export function makePerson(options, draft = false) {
  const { lower, upper, head, size } = personParts(options);
  const parts = [...lower, ...upper, ...head];
  // Fused into one solid, so the figure cuts and prints like any other shape.
  const body = draft ? mergeGeometries(parts) : join(parts);
  parts.forEach((p) => p.dispose());
  body.scale(size, size, size);
  if (!draft) return tidy(body);
  centerGeometry(body);
  return body;
}

/* ================================================================== app */

export function initPeople(app) {
  const { $, state } = app;

  function change(key, value) {
    const obj = state.selected;
    if (!obj?.userData.person || state.busy) return;
    app.working('Posing', () => {
      // choosing a skin, hair or clothes color takes a painted figure back to colors
      const person = { ...obj.userData.person, [key]: value };
      if (!['pose', 'hair'].includes(key)) delete person.paint;
      // someone sitting or posed by hand stays where they are when only their looks change
      if (key !== 'pose' && (person.seat || person.rig)) { app.pushUndo(); app.sit.rebuild(obj, person); return; }
      if (key === 'pose') {
        if (person.seat) obj.scale.divideScalar(person.seat.grow || 1);
        delete person.rig;
        delete person.seat;
      }
      const geometry = makePerson(person);
      app.pushUndo();
      app.reshape(obj, () => {
        obj.userData.person = person;
        app.replaceGeometry(obj, geometry);
        giveFinish(obj);      // tell the shader the new skin, hair and clothes colors
      });
      app.refreshInspector();
    });
  }

  const fill = (select, entries) => {
    for (const [value, label] of entries) $(select).append(new Option(label, value));
  };
  fill('#pose', Object.entries(POSES).map(([k, p]) => [k, p.name]));
  fill('#hairStyle', Object.entries(HAIR));
  for (const hex of SKINS) {
    const swatch = document.createElement('button');
    swatch.className = 'swatch';
    swatch.style.background = hex;
    swatch.dataset.skin = hex;
    swatch.dataset.tip = 'Changes the skin color.';
    swatch.setAttribute('aria-label', `Skin color ${hex}`);
    swatch.addEventListener('click', () => change('skin', hex));
    $('#skins').append(swatch);
  }
  $('#pose').addEventListener('change', (e) => { change('pose', e.target.value); e.target.blur(); });
  $('#hairStyle').addEventListener('change', (e) => { change('hair', e.target.value); e.target.blur(); });
  for (const [id, key] of [['#hairColor', 'hairColor'], ['#shirtColor', 'shirt'], ['#pantsColor', 'pants']]) {
    $(id).addEventListener('change', (e) => change(key, e.target.value));
  }

  app.refreshHooks.push(() => {
    const person = state.selected?.userData.person;
    $('#personBox').hidden = !person;
    if (!person) return;
    $('#pose').value = person.pose;
    $('#hairStyle').value = person.hair;
    $('#hairColor').value = person.hairColor;
    $('#shirtColor').value = person.shirt;
    $('#pantsColor').value = person.pants;
    for (const s of $('#skins').children) s.classList.toggle('chosen', s.dataset.skin === person.skin);
  });
}
