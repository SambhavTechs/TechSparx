// Human figures that can be posed, dressed and given a body type.
//
// Every figure is sculpted from smooth closed pieces (tapered limbs with rounded joints, a
// shaped torso, hands with fingers, sneakers, a face with eyes, brows, nose, ears and lips)
// and fused into one solid, so it cuts, exports and prints like any other shape. The live
// view (sit.js, humans-pro.js) draws the same pieces in four moving groups and adds an
// animated face on top.

import * as THREE from 'three';
import { giveFinish } from './look.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { standardize, tidy, fuse, box, paintGeometry, centerGeometry } from './geometry.js';

export const PEOPLE = {
  adult: { name: 'Person', tip: 'Adds a grown-up.', size: 1, look: { hair: 'short', shirt: '#3a86ff', pants: '#34405e', outfit: 'tee', legs: 'jeans', outer: '#2b2d42' } },
  dress: { name: 'Person in Dress', tip: 'Adds a grown-up wearing a dress.', size: 0.97, look: { hair: 'long', shirt: '#e0559b', pants: '#e0559b', outfit: 'tee', legs: 'jeans', outer: '#f4f4f6' }, skirt: true },
  child: { name: 'Child', tip: 'Adds a child.', size: 0.68, look: { hair: 'curly', shirt: '#ff9f1c', pants: '#2a9d8f', outfit: 'tee', legs: 'shorts', outer: '#2a9d8f' }, bigHead: 1.2 },
  student: { name: 'Student', tip: 'Adds a student with a backpack.', size: 0.82, look: { hair: 'bun', shirt: '#9b5de5', pants: '#34405e', outfit: 'hoodie', legs: 'cargo', outer: '#34405e' }, bigHead: 1.1, extra: 'backpack' },
  worker: { name: 'Builder', tip: 'Adds a builder with a hard hat and safety vest.', size: 1, look: { hair: 'short', shirt: '#ff7b00', pants: '#4a4e69', outfit: 'tee', legs: 'cargo', outer: '#4a4e69' }, extra: 'hardhat' },
  scientist: { name: 'Scientist', tip: 'Adds a scientist in a lab coat.', size: 1, look: { hair: 'short', shirt: '#5b7cfa', pants: '#34405e', outfit: 'labcoat', legs: 'jeans', outer: '#f4f4f6' } },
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

export const HAIR = { locs: 'Locs', bob: 'Bob', short: 'Short', buzz: 'Buzz cut', long: 'Long', bun: 'Bun', ponytail: 'Ponytail', curly: 'Curly', afro: 'Big curls', none: 'None' };
export const OUTFITS = { tee: 'T-shirt', hoodie: 'Hoodie', jacket: 'Jacket', suit: 'Suit and tie', labcoat: 'Lab coat' };
export const LEGS = { jeans: 'Jeans', cargo: 'Cargo pants', shorts: 'Shorts' };
export const SKIN_NAMES = { '#3b2219': 'Deep ebony', '#5f3424': 'Warm mahogany', '#8a5533': 'Rich bronze', '#b98a5a': 'Golden olive', '#cf9f74': 'Medium tan', '#f0c8aa': 'Fair peach' };
export const SKINS = Object.keys(SKIN_NAMES);

// Body types change the girth of each part and the overall height. The joints stay where
// they are, so poses, sitting and joint handles work the same on every body.
export const BUILDS = {
  average: { name: 'Average', chest: 1, waist: 1, hip: 1, limb: 1, depth: 1, size: 1 },
  athletic: { name: 'Athletic', chest: 1.1, waist: 0.9, hip: 0.98, limb: 1.1, depth: 1.05, size: 1.02 },
  slim: { name: 'Slim', chest: 0.9, waist: 0.84, hip: 0.9, limb: 0.86, depth: 0.92, size: 1 },
  broad: { name: 'Broad', chest: 1.18, waist: 1.2, hip: 1.12, limb: 1.15, depth: 1.15, size: 1.01 },
  tall: { name: 'Tall', chest: 0.98, waist: 0.95, hip: 0.97, limb: 0.97, depth: 0.98, size: 1.1 },
  petite: { name: 'Petite', chest: 0.93, waist: 0.88, hip: 0.98, limb: 0.9, depth: 0.95, size: 0.9 },
};

// Fixed colors, also listed in look.js so the shader knows what each one is.
export const SHOE = '#26242c', SOLE = '#ecebe6', EYE = '#1d1b22', SCLERA = '#f4efe8', LIP = '#a8544e';
export const BACKPACK = '#ef476f', VEST = '#f4f4f6', TIE = '#5b7cfa';

export const defaultPerson = (kind) => ({
  kind, pose: 'stand', skin: SKINS[3], hairColor: '#2f2320', build: 'average', ...PEOPLE[kind].look,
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

const ball = (r, at, color, sx = 1, sy = 1, sz = 1, w = 22, h = 16) => standardize(
  new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz).translate(at.x, at.y, at.z), color);

const tube = (top, bottom, height, at, color, squash = 1) => standardize(
  new THREE.CylinderGeometry(top, bottom, height, 24).scale(1, 1, squash).translate(at.x, at.y, at.z), color);

// A closed, smooth limb from one joint to the next: rounded ends of radius r1 and r2 and a
// gentle swell in the middle (biceps, forearm, calf). One piece, so it fuses cleanly.
function taper(from, to, r1, r2, color, bulge = 1, seg = 14) {
  const dir = to.clone().sub(from);
  const L = Math.max(1e-4, dir.length());
  const pts = [];
  const N = 4;
  for (let i = 0; i <= N; i++) {
    const a = -Math.PI / 2 + (i / N) * (Math.PI / 2);
    pts.push(new THREE.Vector2(i === 0 ? 0 : Math.cos(a) * r1, Math.sin(a) * r1));
  }
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    const r = THREE.MathUtils.lerp(r1, r2, t) * (1 + (bulge - 1) * Math.sin(Math.PI * t));
    pts.push(new THREE.Vector2(r, t * L));
  }
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2);
    pts.push(new THREE.Vector2(i === N ? 0 : Math.cos(a) * r2, L + Math.sin(a) * r2));
  }
  const g = new THREE.LatheGeometry(pts, seg)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()))
    .translate(from.x, from.y, from.z);
  return standardize(g, color);
}

// A body shell from a side profile [[height, radius], ...], squashed front to back.
function shell(rows, depth, color, grow = 1) {
  const pts = rows.map(([y, r], i) => new THREE.Vector2(i === 0 || i === rows.length - 1 ? 0 : r * grow, y));
  return standardize(new THREE.LatheGeometry(pts, 26).scale(1, 1, depth), color);
}

// The torso's half-width at a height, from the same profile.
function widthAt(rows, y) {
  for (let i = 1; i < rows.length; i++) {
    if (y <= rows[i][0]) {
      const [y0, r0] = rows[i - 1], [y1, r1] = rows[i];
      return THREE.MathUtils.lerp(r0, r1, (y - y0) / Math.max(1e-6, y1 - y0));
    }
  }
  return rows[rows.length - 1][1];
}

// A hand at the wrist pointing along dir: palm, four fingers and a thumb.
function hand(wrist, dir, color, k) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), dir.clone().normalize());
  const put = (g) => standardize(g.applyQuaternion(q).translate(wrist.x, wrist.y, wrist.z), color);
  const parts = [put(new THREE.SphereGeometry(1, 14, 10).scale(0.021 * k, 0.046 * k, 0.04 * k).translate(0, -0.045 * k, 0))];
  [0.042, 0.05, 0.048, 0.038].forEach((len, i) => {
    const z = (-0.027 + i * 0.018) * k;
    parts.push(put(new THREE.CapsuleGeometry(0.0085 * k, len * k, 3, 8).translate(0, -0.085 * k - (len * k) / 2, z)));
  });
  parts.push(put(new THREE.CapsuleGeometry(0.0105 * k, 0.03 * k, 3, 8).rotateX(-0.7).translate(0, -0.055 * k, 0.04 * k)));
  return parts;
}

// The rig: two directions per limb (as in POSES; arms are relative to the chest), the
// spine as [lean forward, twist, lean sideways] and the head as [nod, turn], in radians.
export const BODY = {
  hip: V(0, 0.84, 0), neck: V(0, 1.4, 0), shoulderY: 1.34, shoulderX: 0.22, hipX: 0.095,
  arm: [0.27, 0.25], leg: [0.38, 0.38],
};
// Where the hair swings from, relative to the neck (the live view springs the hair here).
export const HAIR_PIVOT = V(0, 0.4, -0.05);
// Where loose clothing swings from (hood, drawstrings, jacket hem, coat tails, backpack).
export const LOOSE_PIVOT = V(0, 1.2, 0);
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

// Where the face sits, in the figure's own units with the head unturned.
export function faceLayout(options) {
  const o = { ...defaultPerson(options.kind ?? 'adult'), ...options };
  const hs = 0.17 * (PEOPLE[o.kind]?.bigHead ?? 1);
  return { center: V(0, 1.5 + hs * 0.85, 0), hs };
}

// The loose pieces of a figure, in five groups that move separately: legs, chest, head, hair and
// loose clothing. With straight = true the spine and head are left unturned and the eyes, brows and
// mouth are left off (the live view turns the body itself and draws an animated face).
export function personParts(options, straight = false) {
  const o = { ...defaultPerson(options.kind ?? 'adult'), ...options };
  const spec = PEOPLE[o.kind];
  const B = BUILDS[o.build] ?? BUILDS.average;
  const outfit = OUTFITS[o.outfit] ? o.outfit : 'tee';
  const legs = LEGS[o.legs] ? o.legs : 'jeans';
  const rig = rigOf(o);
  const sitting = rig.legR[0][1] > -0.6 || rig.legL[0][1] > -0.6;
  const lower = [], upper = [], headParts = [], hair = [], loose = [];
  const hip = BODY.hip;
  const { center: head, hs } = faceLayout(o);
  const outer = ['jacket', 'labcoat', 'suit'].includes(outfit);
  const sleeve = outer ? o.outer : o.shirt;
  const depth = 0.62 * B.depth;

  /* ---------------------------------------------------------- torso */
  const rows = [
    [0.9, 0], [0.9, 0.148 * B.waist], [0.98, 0.142 * B.waist], [1.06, 0.15 * B.waist],
    [1.16, 0.17 * B.chest], [1.26, 0.19 * B.chest], [1.33, 0.2 * B.chest], [1.39, 0.16 * B.chest], [1.43, 0.08], [1.445, 0],
  ];
  const front = (y, grow = 1) => widthAt(rows, y) * depth * grow;
  upper.push(shell(rows, depth, o.shirt));
  if (outer) {
    upper.push(shell(rows, depth, o.outer, 1.07));
    // the open front, showing what is underneath (a tie on a lab coat)
    upper.push(standardize(box(0.075 * B.chest, 0.4, 0.024, 0, 1.17, front(1.17, 1.07) + 0.004), outfit === 'suit' || (outfit === 'labcoat' && o.shirt === o.outer) ? TIE : o.shirt));
    upper.push(standardize(new THREE.TorusGeometry(0.068, 0.02, 8, 20).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, 1.415, -0.005), o.outer));
  }
  if (outfit === 'hoodie') {
    loose.push(ball(0.14, V(0, 1.43, -0.11), o.shirt, 1.25, 0.72, 0.85));
    upper.push(standardize(box(0.2 * B.chest, 0.09, 0.03, 0, 1.0, front(1.0) + 0.006), o.shirt));
    for (const x of [-0.04, 0.04]) loose.push(taper(V(x, 1.37, front(1.37) + 0.012), V(x * 1.15, 1.23, front(1.23) + 0.016), 0.006, 0.007, VEST, 1, 6));
  }
  lower.push(ball(0.165 * B.hip, hip.clone().setY(0.87), o.pants, 1, 0.7, 0.7 * B.depth));
  upper.push(taper(V(0, 1.38, 0), V(0, head.y - hs * 0.6, 0), 0.052 * B.limb, 0.046 * B.limb, o.skin));

  /* ----------------------------------------------------- arms and legs */
  const L = B.limb;
  for (const [side, arm, leg] of [[1, rig.armR, rig.legR], [-1, rig.armL, rig.legL]]) {
    const aim = ([x, y, z]) => V(x * side, y, z).normalize();
    const shoulder = V(BODY.shoulderX * side, BODY.shoulderY, 0);
    const elbow = shoulder.clone().addScaledVector(aim(arm[0]), BODY.arm[0]);
    const wrist = elbow.clone().addScaledVector(aim(arm[1]), BODY.arm[1]);
    upper.push(ball(0.074 * L, shoulder.clone().add(V(0, 0.005, 0)), sleeve, 1, 0.9, 0.95, 16, 12));        // shoulder
    const bare = outfit === 'tee';
    upper.push(taper(shoulder, elbow, 0.062 * L, 0.048 * L, bare ? o.skin : sleeve, 1.1));
    if (bare) upper.push(taper(shoulder, shoulder.clone().addScaledVector(aim(arm[0]), 0.13), 0.072 * L, 0.066 * L, o.shirt, 1));
    upper.push(taper(elbow, wrist, 0.048 * L, 0.035 * L, bare ? o.skin : sleeve, 1.08));
    upper.push(...hand(wrist, aim(arm[1]), o.skin, L));

    const top = V(BODY.hipX * side, hip.y, 0);
    const knee = top.clone().addScaledVector(aim(leg[0]), BODY.leg[0]);
    const ankle = knee.clone().addScaledVector(aim(leg[1]), BODY.leg[1]);
    const shorts = legs === 'shorts' || spec.skirt;
    lower.push(taper(top, knee, 0.088 * L * B.hip, 0.06 * L, shorts ? o.skin : o.pants, 1.08));
    if (shorts) lower.push(taper(top, top.clone().addScaledVector(aim(leg[0]), 0.22), 0.098 * L * B.hip, 0.084 * L, o.pants, 1));
    lower.push(taper(knee, ankle, 0.06 * L, 0.04 * L, shorts ? o.skin : o.pants, 1.12));
    if (legs === 'cargo') {
      const mid = top.clone().lerp(knee, 0.55).add(V(side * 0.072 * L, 0, 0));
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), aim(leg[0]));
      lower.push(standardize(box(0.034, 0.1, 0.075).applyQuaternion(q).translate(mid.x, mid.y, mid.z), o.pants));
    }
    // sneakers: an upper and a pale sole
    lower.push(ball(1, ankle.clone().add(V(0, -0.035, 0.045)), SHOE, 0.06 * L, 0.05, 0.125, 18, 12));
    lower.push(ball(1, ankle.clone().add(V(0, -0.072, 0.045)), SOLE, 0.064 * L, 0.022, 0.132, 18, 10));
  }

  /* ------------------------------------------------------- head and face */
  headParts.push(ball(hs, head, o.skin, 0.92, 1, 0.96));                                                   // skull
  headParts.push(ball(hs * 0.78, head.clone().add(V(0, -hs * 0.33, hs * 0.12)), o.skin, 0.95, 0.8, 0.95));  // jaw and cheeks
  headParts.push(ball(hs * 0.13, head.clone().add(V(0, -hs * 0.1, hs * 0.92)), o.skin, 0.75, 1.15, 1, 12, 10));  // nose
  for (const side of [-1, 1]) headParts.push(ball(hs * 0.18, head.clone().add(V(side * hs * 0.9, -hs * 0.02, 0)), o.skin, 0.42, 1, 0.72, 12, 10));  // ears
  if (!straight) {
    for (const side of [-1, 1]) {
      headParts.push(ball(hs * 0.13, head.clone().add(V(side * hs * 0.34, hs * 0.06, hs * 0.8)), SCLERA, 1, 1, 1, 14, 10));
      headParts.push(ball(hs * 0.075, head.clone().add(V(side * hs * 0.34, hs * 0.06, hs * 0.9)), EYE, 1, 1, 0.55, 12, 8));
      headParts.push(standardize(box(hs * 0.3, hs * 0.055, hs * 0.07, side * hs * 0.34, head.y + hs * 0.27, hs * 0.86), o.hairColor));
    }
    headParts.push(ball(hs * 0.17, head.clone().add(V(0, -hs * 0.43, hs * 0.82)), LIP, 1.25, 0.32, 0.5, 14, 8));
  }

  /* ------------------------------------------------------------- hair */
  const cap = () => hair.push(ball(hs * 1.03, head.clone().add(V(0, hs * 0.3, -hs * 0.2)), o.hairColor, 1, 0.88, 0.96));
  if (o.hair !== 'none' && spec.extra !== 'hardhat') {
    if (o.hair === 'buzz') hair.push(ball(hs, head.clone().add(V(0, hs * 0.12, -hs * 0.05)), o.hairColor, 0.95, 0.92, 0.95));
    else if (o.hair === 'afro') hair.push(ball(hs * 1.3, head.clone().add(V(0, hs * 0.38, -hs * 0.35)), o.hairColor, 1, 0.95, 0.85));
    else cap();
    if (o.hair === 'long') hair.push(ball(hs, head.clone().add(V(0, -hs * 0.55, -hs * 0.52)), o.hairColor, 1.05, 1.3, 0.55));
    if (o.hair === 'bun') hair.push(ball(hs * 0.45, head.clone().add(V(0, hs * 0.85, -hs * 0.65)), o.hairColor));
    if (o.hair === 'ponytail') {
      const tie = head.clone().add(V(0, hs * 0.35, -hs * 0.98));
      hair.push(ball(hs * 0.22, tie, o.hairColor));
      hair.push(taper(tie, tie.clone().add(V(0, -hs * 1.3, -hs * 0.25)), hs * 0.2, hs * 0.08, o.hairColor, 1.2, 10));
    }
    if (o.hair === 'curly') {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        hair.push(ball(hs * 0.3, head.clone().add(V(Math.cos(a) * hs * 0.72, hs * (0.62 + 0.12 * Math.sin(a * 2)), Math.sin(a) * hs * 0.6 - hs * 0.22)), o.hairColor, 1, 1, 1, 12, 9));
      }
    }
  }

  /* ----------------------------------------------------------- extras */
  if (spec.skirt) {
    // a skirt hangs straight when standing and covers the lap when sitting
    if (sitting) lower.push(standardize(box(0.38, 0.16, 0.38, 0, 0.84, 0.18), o.pants));
    else lower.push(tube(0.16 * B.hip, 0.31 * B.hip, 0.44, V(0, 0.7, 0), o.pants, 0.75));
  }
  if (spec.extra === 'backpack') {
    loose.push(standardize(box(0.28, 0.36, 0.14, 0, 1.15, -front(1.15) - 0.06), BACKPACK));
    for (const x of [-0.11, 0.11]) upper.push(standardize(box(0.04, 0.4, 0.03, x, 1.17, front(1.17) + 0.01), BACKPACK));
  }
  if (spec.extra === 'hardhat') {
    headParts.push(ball(hs * 1.1, head.clone().add(V(0, hs * 0.52, 0)), '#ffd23f', 1, 0.68, 1));
    headParts.push(tube(hs * 1.3, hs * 1.3, 0.025, head.clone().add(V(0, hs * 0.52, 0)), '#ffd23f'));
    const r = widthAt(rows, 1.12) * 1.06;
    upper.push(tube(r, r * 0.97, 0.07, V(0, 1.12, 0), VEST, depth * 1.04));
  }
  if (outfit === 'labcoat' && !sitting) loose.push(tube(0.185 * B.hip, 0.25 * B.hip, 0.34, V(0, 0.76, 0), o.outer, 0.68 * B.depth));
  // an open jacket flares a little at the hem, and swings when they move
  if (outfit === 'jacket' || outfit === 'suit') loose.push(tube(widthAt(rows, 0.97) * 1.1, 0.148 * B.waist * 1.17, 0.09, V(0, 0.93, 0), o.outer, depth * 1.1));

  if (!straight) {
    const hq = headTurn(rig), sq = spineTurn(rig);
    [...headParts, ...hair].forEach((g) => turnAbout(g, hq, BODY.neck));
    for (const g of [...upper, ...headParts, ...hair, ...loose]) turnAbout(g, sq, hip);
  }
  if (o.paint) for (const g of [...lower, ...upper, ...headParts, ...hair, ...loose]) paintGeometry(g, new THREE.Color(o.paint));      // painted all one color
  return { lower, upper, head: headParts, hair, loose, size: spec.size * B.size, rig };
}

// Where the middle of the figure is, in its own units: finished shapes are centered on this.
export function personCenter(options) {
  const { lower, upper, head, hair, loose, size } = personParts(options);
  const bounds = new THREE.Box3();
  for (const g of [...lower, ...upper, ...head, ...hair, ...loose]) {
    g.computeBoundingBox();
    bounds.union(g.boundingBox);
    g.dispose();
  }
  return bounds.getCenter(new THREE.Vector3()).multiplyScalar(size);
}

// A draft is only the loose pieces: instant, and good enough for a thumbnail.
export function makePerson(options, draft = false) {
  const { lower, upper, head, hair, loose, size } = personParts(options);
  const parts = [...lower, ...upper, ...head, ...hair, ...loose];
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
      if (!['pose', 'hair', 'build', 'outfit', 'legs'].includes(key)) delete person.paint;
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
  fill('#bodyBuild', Object.entries(BUILDS).map(([k, b]) => [k, b.name]));
  fill('#outfit', Object.entries(OUTFITS));
  fill('#legStyle', Object.entries(LEGS));
  for (const hex of SKINS) {
    const swatch = document.createElement('button');
    swatch.className = 'swatch';
    swatch.style.background = hex;
    swatch.dataset.skin = hex;
    swatch.dataset.tip = `${SKIN_NAMES[hex]}: changes the skin tone.`;
    swatch.setAttribute('aria-label', `Skin tone: ${SKIN_NAMES[hex]}`);
    swatch.addEventListener('click', () => change('skin', hex));
    $('#skins').append(swatch);
  }
  for (const [id, key] of [['#pose', 'pose'], ['#hairStyle', 'hair'], ['#bodyBuild', 'build'], ['#outfit', 'outfit'], ['#legStyle', 'legs']]) {
    $(id).addEventListener('change', (e) => { change(key, e.target.value); e.target.blur(); });
  }
  for (const [id, key] of [['#hairColor', 'hairColor'], ['#shirtColor', 'shirt'], ['#pantsColor', 'pants'], ['#outerColor', 'outer']]) {
    $(id).addEventListener('change', (e) => change(key, e.target.value));
  }

  app.refreshHooks.push(() => {
    const stored = state.selected?.userData.person;
    $('#personBox').hidden = !stored;
    if (!stored) return;
    const person = { ...defaultPerson(stored.kind), ...stored };
    $('#pose').value = person.pose;
    $('#hairStyle').value = person.hair;
    $('#bodyBuild').value = BUILDS[person.build] ? person.build : 'average';
    $('#outfit').value = OUTFITS[person.outfit] ? person.outfit : 'tee';
    $('#legStyle').value = LEGS[person.legs] ? person.legs : 'jeans';
    $('#hairColor').value = person.hairColor;
    $('#shirtColor').value = person.shirt;
    $('#pantsColor').value = person.pants;
    $('#outerColor').value = person.outer ?? '#2b2d42';
    $('#outerRow').hidden = !['jacket', 'labcoat', 'suit'].includes(person.outfit);
    for (const s of $('#skins').children) s.classList.toggle('chosen', s.dataset.skin === person.skin);
  });
}
