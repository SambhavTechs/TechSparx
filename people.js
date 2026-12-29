// The people you can add: twelve real, photo-textured humans (human-cast.js), and how they can be posed.
//
// Nothing here makes a body. makePerson bends the scanned person into the pose and hands back one ordinary shape,
// so people cut, export and print like anything else. The live view (sit.js, humans-living.js) moves the full figure.

import * as THREE from 'three';
import { giveFinish } from './look.js';
import { centerGeometry } from './geometry.js';
import { CAST, castOf, sizeOf, stillShape, photoOf } from './human-cast.js';

export { castOf, sizeOf, photoOf };
export const PEOPLE = CAST;
// the kinds people were saved as before the real cast arrived; human-cast.js says who each of them is now
export const OLD_KINDS = ['adult', 'dress', 'child', 'student', 'worker', 'scientist'];
export const isKind = (kind) => !!PEOPLE[kind] || OLD_KINDS.includes(kind);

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

export const defaultPerson = (kind) => ({ kind: castOf({ kind }), pose: 'stand' });

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// The rig: two directions per limb (as in POSES; arms are relative to the chest), the
// spine as [lean forward, twist, lean sideways] and the head as [nod, turn], in radians.
// Legs are the same on everyone; shoulders and necks differ a little (each person's own are in human-cast.js).
export const BODY = {
  hip: V(0, 0.84, 0), neck: V(0, 1.44, 0), shoulderY: 1.31, shoulderX: 0.18, hipX: 0.095,
  arm: [0.26, 0.245], leg: [0.38, 0.368],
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

const shapeOf = (options) => { const o = { ...defaultPerson(options.kind), ...options }; return stillShape(o, rigOf(o)); };

// Where the middle of the figure is, in its own units: finished shapes are centered on this.
export function personCenter(options) {
  const g = shapeOf(options); g.computeBoundingBox();
  const c = g.boundingBox.getCenter(V(0, 0, 0)); g.dispose();
  return c;
}

export function makePerson(options) {
  const g = shapeOf(options);
  centerGeometry(g);
  return g;
}

/* ================================================================== app */

export function initPeople(app) {
  const { $, state } = app;

  function change(key, value) {
    const obj = state.selected;
    if (!obj?.userData.person || state.busy) return;
    const person = { ...obj.userData.person, [key]: value };
    if (key === 'kind') delete person.paint;
    // someone sitting or posed by hand stays where they are when only who they are changes
    if (key !== 'pose' && (person.seat || person.rig)) { app.pushUndo(); app.sit.rebuild(obj, person); return; }
    if (key === 'pose') {
      if (person.seat) obj.scale.divideScalar(person.seat.grow || 1);
      delete person.rig;
      delete person.seat;
    }
    let geometry;
    try { geometry = makePerson(person); } catch (e) { app.toast(e.message); return; }
    app.pushUndo();
    app.reshape(obj, () => {
      obj.userData.person = person;
      app.replaceGeometry(obj, geometry);
      giveFinish(obj);
    });
    app.refreshInspector();
  }

  for (const [value, p] of Object.entries(POSES)) $('#pose').append(new Option(p.name, value));
  $('#pose').addEventListener('change', (e) => { change('pose', e.target.value); e.target.blur(); });
  // swap who it is: a row of photos, not a wardrobe
  for (const [id, p] of Object.entries(PEOPLE)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'cast-face', title: `${p.name}: ${p.tip}` });
    b.dataset.cast = id; b.setAttribute('aria-label', `Change to ${p.name}`);
    b.append(Object.assign(new Image(), { src: photoOf(id), alt: '', loading: 'lazy' }));
    b.addEventListener('click', () => change('kind', id));
    $('#castRow').append(b);
  }

  app.refreshHooks.push(() => {
    const person = state.selected?.userData.person;
    $('#personBox').hidden = !person;
    if (!person) return;
    $('#pose').value = POSES[person.pose] ? person.pose : 'stand';
    const me = castOf(person);
    for (const b of $('#castRow').children) b.classList.toggle('chosen', b.dataset.cast === me);
  });
}
