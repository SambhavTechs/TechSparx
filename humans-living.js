// Living people: how everyone looks, moves, speaks, and how you step into their shoes.
//
//   Bodies      one smooth skinned figure per person: a lofted torso, limbs that bend without seams under
//               overlapping shoulder and hip caps, sculpted hands and faces, layered clothes and real hair.
//   Movement    worked out from how far and how fast someone really moves: heel strike, push-off, hips that
//               sway, a spine that counter-twists, arms and wrists that trail behind, weight that shifts.
//   Upbringing  Street / Hood Raised, Presidential / Diplomatic Estate Raised or Local City Resident. It sets
//               their wardrobe, posture and words. Skin tone and accent are picked separately from it.
//   Speech      a spoken voice and cinema subtitles at the bottom of the screen. Nothing floats over heads.
//   Play        "Play as Character" or P: first person, W A S D, Shift, mouse look, E to talk, Esc to leave.
//
// The saved shape stays the simple solid figure in people.js, so cutting, exporting and printing are unchanged.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY, HAIR_PIVOT, PEOPLE, BUILDS, SKINS, SHOE, SOLE, TIE, VEST, BACKPACK, defaultPerson } from './people.js';
import { giveFinish } from './look.js';
import { makeChains, swing, SOFT_GLSL } from './soft-motion.js';
import { growHair, dropHair, hairMesh, hairMaterial, thin } from './hair-cards.js';
import { bodyShadow } from './frame-loop.js';
import { STATUS, VOICES, ACT_KEYS, ACT_NAMES, initSociety } from './people-society.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, lerp } = THREE.MathUtils;
const PI = Math.PI, TAU = PI * 2;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bell = (x, y, w, h) => Math.exp(-(x * x) / (w * w) - (y * y) / (h * h));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/* =========================================================== who they are */

export const UPBRINGINGS = {
  street: { name: 'Street / Hood Raised', pitch: 0.95, rate: 1.08 },
  presidential: { name: 'Presidential / Diplomatic Estate Raised', pitch: 0.92, rate: 0.94 },
  local: { name: 'Local City Resident', pitch: 1.04, rate: 1.02 },
};
export const ACCENTS = { 'en-US': 'American', 'en-GB': 'British', 'en-IN': 'Indian', 'en-AU': 'Australian', 'en-IE': 'Irish' };
const NAMES = ['Amara', 'Theo', 'Priya', 'Marcus', 'Niamh', 'Kofi', 'Elena', 'Jarrah', 'Zane', 'Leila', 'Rowan', 'Imani', 'Dev', 'Saoirse', 'Mateo', 'Ines', 'Tariq', 'Wren', 'Nia', 'Callum'];

const WARDROBE = {
  street: () => ({ outfit: pick(['hoodie', 'hoodie', 'jacket', 'tee']), legs: pick(['cargo', 'jeans', 'cargo', 'shorts']), shirt: pick(['#3b3f46', '#7c2d2d', '#22456b', '#d9d5cc', '#2f5d4a', '#c27a2c']), pants: pick(['#2b2d33', '#5b5240', '#39465c', '#44484f']), outer: pick(['#1f2024', '#5a2a2a', '#27405e', '#4a4a32']) }),
  presidential: () => ({ outfit: 'suit', legs: 'jeans', shirt: pick(['#eef0f2', '#dfe6ef', '#f0e9dc']), ...pick([{ outer: '#1d2433', pants: '#1c2231' }, { outer: '#33363c', pants: '#303339' }, { outer: '#3d2f2a', pants: '#392b26' }, { outer: '#6f6a60', pants: '#69645a' }]) }),
  local: () => ({ outfit: pick(['tee', 'jacket', 'tee', 'hoodie']), legs: pick(['jeans', 'jeans', 'cargo', 'shorts']), shirt: pick(['#4f7f9a', '#b8573c', '#e3ddd0', '#5f7a4e', '#8a5a78', '#caa24a']), pants: pick(['#34405e', '#4b4a48', '#6a5a45', '#2f3a48']), outer: pick(['#5a4634', '#39505a', '#4a5a3e']) }),
};
const UNIFORM = ['worker', 'scientist'];             // their work clothes stay on
const HAIRS = ['short', 'buzz', 'long', 'bun', 'ponytail', 'curly', 'afro', 'locs', 'bob'];
const HAIR_TONES = ['#1b1512', '#2f2320', '#4a2f20', '#6b4426', '#9a6a3a', '#8a3b22', '#b9b4ac'];

let deck = [];
const nextName = () => { if (!deck.length) deck = NAMES.map((n) => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); return deck.pop(); };   // nobody shares a name until all are used

function wardrobe(kind, up) {
  if (UNIFORM.includes(kind)) return {};
  const w = WARDROBE[up]();
  if (kind === 'child' && up === 'presidential') return { ...w, outfit: 'jacket' };
  if (kind === 'dress') { const c = { street: '#7c2d4a', presidential: '#232c4a', local: '#b8573c' }[up]; return { ...w, outfit: up === 'local' ? 'tee' : 'jacket', shirt: c, pants: c }; }
  return w;
}
// A new person: every trait rolled on its own.
function newcomer(kind) {
  const up = pick(Object.keys(UPBRINGINGS));
  return {
    ...defaultPerson(kind), skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_TONES), build: pick(['average', 'athletic', 'slim', 'average', 'broad', 'tall']), ...wardrobe(kind, up),
    persona: { up, accent: pick(Object.keys(ACCENTS)), status: pick(up === 'presidential' ? ['professional', 'wealthy', 'wealthy', 'leader', 'starting'] : Object.keys(STATUS)), voice: pick(Object.keys(VOICES)), name: nextName(), face: [0, 1, 2, 3].map(() => +Math.random().toFixed(2)) },
  };
}
// People from older projects get a character worked out from their number, so it never changes.
const personaOf = (obj) => {
  const saved = obj.userData.person?.persona, h = (k) => { const x = Math.sin(((obj.userData.id ?? 1) + k * 17.3) * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const st = Object.keys(STATUS), vo = Object.keys(VOICES), more = { status: st[Math.floor(h(8) * st.length)], voice: vo[Math.floor(h(9) * vo.length)] };
  if (saved && UPBRINGINGS[saved.up] && ACCENTS[saved.accent]) return STATUS[saved.status] && VOICES[saved.voice] ? saved : { ...more, ...saved, ...(STATUS[saved.status] ? {} : { status: more.status }), ...(VOICES[saved.voice] ? {} : { voice: more.voice }) };
  const ups = Object.keys(UPBRINGINGS), acc = Object.keys(ACCENTS);
  return { ...more, up: ups[Math.floor(h(1) * 3)], accent: acc[Math.floor(h(2) * 5)], name: NAMES[Math.floor(h(3) * NAMES.length)], face: [h(4), h(5), h(6), h(7)] };
};

const SAY = {
  bump: {
    street: ["Yo, watch your step bro, you're right in my space!", 'Ay, easy! You nearly knocked me over.', "Whoa, whoa. Plenty of pavement, my friend."],
    presidential: ['Excuse me—kindly maintain proper clearance, please.', 'I beg your pardon. A little room, if you would.', 'Do mind where you are walking, please.'],
    local: ["Oh! Sorry, didn't see you there.", 'Careful! This corner gets everyone.', "Oof. No harm done, you alright?"],
  },
  greet: {
    street: ["What's good? You from round here?", 'Yo! Respect. Nice day for it.', 'Ay, there you are. What you saying?'],
    presidential: ['Good day. A pleasure to make your acquaintance.', 'Welcome. I trust you are finding everything in order.', 'Ah, good afternoon. Do come in.'],
    local: ['Hiya! Lovely day, isn’t it?', 'Oh, hello! Are you new on the street?', 'Morning! The bakery’s just opened.'],
  },
  chat: {
    street: ['See that new place? Whole block looks different.', 'My cousin painted that wall, you know.', 'Real talk, this is the best corner in the city.', 'Court’s free tonight. You in?', 'They finally fixed the lights on our side.', 'I’m telling you, this street raised me right.'],
    presidential: ['The residence was restored entirely by hand.', 'One must admire the proportions of that façade.', 'We shall review the plans before supper.', 'My grandmother received ambassadors in a room like this.', 'I find a short walk clarifies the mind.', 'The marble is from the old quarry, I believe.'],
    local: ['Did you hear they’re opening a bookshop?', 'I walk this way to work every morning.', 'The number nine bus is late again.', 'I’d love a kitchen like that one.', 'We should all have dinner sometime.', 'It’s so much greener here than it used to be.'],
  },
  // you ask, they answer
  ask: [
    { street: 'Yo, what’s this neighbourhood about?', presidential: 'Might you tell me about this district?', local: 'What’s it like living round here?', reply: { street: 'Everybody knows everybody. You look out for people, they look out for you.', presidential: 'A district of some history. The gardens were laid out before my family arrived.', local: 'Friendly, mostly. Good coffee, terrible parking.' } },
    { street: 'Where you learn to dress like that?', presidential: 'I must compliment your attire.', local: 'I love your outfit, by the way.', reply: { street: 'Ha! Thrift store and confidence. That’s the whole secret.', presidential: 'You are very kind. My tailor would be delighted.', local: 'Oh, this? It was on sale. But thank you!' } },
    { street: 'Which house round here is the best one?', presidential: 'Which of these residences do you admire most?', local: 'Which house would you pick?', reply: { street: 'The brick one, easy. Got a proper front step to sit on.', presidential: 'The tower. One can see the whole city from the upper floor.', local: 'The little cabin. I’d put a reading chair by the window.' } },
    { street: 'What you up to today?', presidential: 'What brings you out this afternoon?', local: 'Up to anything nice today?', reply: { street: 'Just moving. Seeing people, handling business.', presidential: 'A meeting at three, and then, one hopes, some quiet.', local: 'Shopping, then absolutely nothing. It’s going to be great.' } },
    { street: 'You grow up near here?', presidential: 'Were you raised nearby?', local: 'Did you grow up around here?', reply: { street: 'Two blocks over. Learned everything I know on that corner.', presidential: 'On the estate beyond the river. A strict house, but a fond one.', local: 'Born and raised. I know every shortcut there is.' } },
  ],
};

/* ================================================================ bodies */

const B = { pelvis: 0, chest: 1, uaR: 2, faR: 3, haR: 4, uaL: 5, faL: 6, haL: 7, thR: 8, shR: 9, ftR: 10, thL: 11, shL: 12, ftL: 13 };
const NB = 14, HIP = BODY.hip.y, HX = BODY.hipX, SX = 0.182, SY = BODY.shoulderY, [UA, FA] = BODY.arm, [TH, SH] = BODY.leg;
const EL = SY - UA, WR = EL - FA, KN = HIP - TH, AN = KN - SH;
const REST = [[0, HIP, 0], [0, HIP, 0], [SX, SY, 0], [SX, EL, 0], [SX, WR, 0], [-SX, SY, 0], [-SX, EL, 0], [-SX, WR, 0], [HX, HIP, 0], [HX, KN, 0], [HX, AN, 0], [-HX, HIP, 0], [-HX, KN, 0], [-HX, AN, 0]];
const HEAD = { y: 0.166, r: 0.124 };                     // middle of the head above the neck, and its half height

let softly = false;                                       // only the figures you build carry the numbers for swinging hair and hems

// Collects welded pieces into one shape. Smooth normals are worked out inside each piece.
class Sculpt {
  constructor(skinned) { this.p = []; this.n = []; this.c = []; this.i = []; this.si = skinned ? [] : null; this.sw = skinned ? [] : null; this.h = []; this.hang = null; }
  piece(points, faces, color, weigh) {
    const base = this.p.length / 3, n = new Float64Array(points.length * 3), c = new THREE.Color(color), a = V3(), b = V3(), d = V3();
    for (const [i, j, k] of faces) {
      a.fromArray(points[i]); b.fromArray(points[j]).sub(a); d.fromArray(points[k]).sub(a); b.cross(d);
      for (const q of [i, j, k]) { n[q * 3] += b.x; n[q * 3 + 1] += b.y; n[q * 3 + 2] += b.z; }
      this.i.push(base + i, base + j, base + k);
    }
    points.forEach((q, k) => {
      const l = Math.hypot(n[k * 3], n[k * 3 + 1], n[k * 3 + 2]) || 1;
      this.p.push(...q); this.n.push(n[k * 3] / l, n[k * 3 + 1] / l, n[k * 3 + 2] / l); this.c.push(c.r, c.g, c.b); this.soft(q);
      if (this.si) this.weights(weigh(...q));
    });
  }
  // how loosely a point hangs: x as hair, y as a hem (0 held, 1 the free tip)
  soft(q) { const h = this.hang; this.h.push(h?.hair ? h.hair(q[1]) : 0, h?.hem ? h.hem(q[1]) : 0); }
  weights(list) {
    const w = list.filter((x) => x[1] > 0.001).slice(0, 4), sum = w.reduce((s, x) => s + x[1], 0) || 1;
    while (w.length < 4) w.push([0, 0]);
    for (const [bone, k] of w) { this.si.push(bone); this.sw.push(k / sum); }
  }
  // A skin over a list of rings, each a loop of [x, y, z] points. open: the loop is a strip with an inside, so its ends are left as rims.
  loft(rings, color, weigh, strip = false) {
    const m = rings[0].length, pts = rings.flat(), faces = [], quad = (a, b, c, d) => faces.push([a, b, c], [c, b, d]);
    for (let r = 0; r + 1 < rings.length; r++) for (let j = 0; j < m; j++) { const k = (j + 1) % m; quad(r * m + j, (r + 1) * m + j, r * m + k, (r + 1) * m + k); }
    const last = (rings.length - 1) * m;
    if (strip) for (let j = 0; j < m / 2 - 1; j++) { quad(j, j + 1, m - 1 - j, m - 2 - j); quad(last + j, last + m - 1 - j, last + j + 1, last + m - 2 - j); }
    else for (const [ring, at] of [[rings[0], 0], [rings.at(-1), last]]) {
      const mid = pts.push(ring.reduce((s, q) => [s[0] + q[0] / m, s[1] + q[1] / m, s[2] + q[2] / m], [0, 0, 0])) - 1;
      for (let j = 0; j < m; j++) faces.push(at ? [mid, at + (j + 1) % m, at + j] : [mid, j, (j + 1) % m]);
    }
    // turn it the right way out: the space inside must come out positive
    let vol = 0;
    const [a, b, c] = [V3(), V3(), V3()];
    for (const f of faces) { a.fromArray(pts[f[0]]); b.fromArray(pts[f[1]]); c.fromArray(pts[f[2]]); vol += a.dot(b.cross(c)); }
    this.piece(pts, vol < 0 ? faces.map(([x, y, z]) => [x, z, y]) : faces, color, weigh);
  }
  add(geometry, color, weigh) {
    const p = geometry.attributes.position, n = geometry.attributes.normal, base = this.p.length / 3, c = new THREE.Color(color);
    for (let k = 0; k < p.count; k++) {
      const q = [p.getX(k), p.getY(k), p.getZ(k)];
      this.p.push(...q); this.n.push(n.getX(k), n.getY(k), n.getZ(k)); this.c.push(c.r, c.g, c.b); this.soft(q);
      if (this.si) this.weights(weigh(...q));
    }
    for (const k of geometry.index.array) this.i.push(base + k);
    geometry.dispose();
  }
  done() {
    const g = new THREE.BufferGeometry(), f = (name, a, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, k));
    f('position', this.p, 3); f('normal', this.n, 3); f('color', this.c, 3); if (softly) f('aSoft', this.h, 2);
    if (this.si) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); f('skinWeight', this.sw, 4); }
    g.setIndex(this.i);
    return g;
  }
}

// A smooth curve through [at, value, value, ...] rows.
function curve(rows, at) {
  if (at <= rows[0][0]) return rows[0].slice(1);
  for (let i = 1; i < rows.length; i++) if (at <= rows[i][0]) {
    const p0 = rows[Math.max(0, i - 2)], p1 = rows[i - 1], p2 = rows[i], p3 = rows[Math.min(rows.length - 1, i + 1)], t = (at - p1[0]) / (p2[0] - p1[0]);
    return p1.slice(1).map((_, k) => { const a = p1[k + 1], b = p2[k + 1], ma = (b - p0[k + 1]) * 0.5, mb = (p3[k + 1] - a) * 0.5; return a + t * (ma + t * (3 * (b - a) - 2 * ma - mb + t * (2 * (a - b) + ma + mb))); });
  }
  return rows.at(-1).slice(1);
}
const oval = (y, cx, cz, rx, rz, count = 24, n = 2, bend = null) => Array.from({ length: Math.round(count * fine) }, (_, j, seg = Math.round(count * fine)) => {
  const a = (j / seg) * TAU, c = Math.cos(a), s = Math.sin(a), k = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n) * (bend ? bend(a, y) : 1);
  return [cx + c * k * rx, y, cz + s * k * rz];
});
let fine = 1;                                              // how finely the body being built is divided (Subdivide 1x / 2x)
const FINE = [1, 1.05, 1.1];                             // the finest stays under 50,000 triangles
const steps = (a, b, n) => { const m = Math.round(n * fine); return Array.from({ length: m + 1 }, (_, k) => a + ((b - a) * k) / m); };
const between = (upper, lower, y, joint, soft) => { const t = smooth(joint + soft, joint - soft, y); return [[upper, 1 - t], [lower, t]]; };

const TORSO = [[0.885, 0.152, 0.106], [0.93, 0.152, 0.106], [0.99, 0.145, 0.1], [1.05, 0.143, 0.1], [1.13, 0.153, 0.108], [1.21, 0.167, 0.116], [1.28, 0.177, 0.117], [1.325, 0.178, 0.108], [1.36, 0.164, 0.095], [1.387, 0.128, 0.083], [1.41, 0.086, 0.072], [1.428, 0.066, 0.062]];
const PEL = [[0.765, 0.03, 0.03], [0.785, 0.09, 0.07], [0.82, 0.14, 0.098], [0.87, 0.153, 0.107], [0.93, 0.146, 0.101], [0.99, 0.138, 0.094]];
const LEG = [[0.08, 0.035, 0], [0.13, 0.037, -0.002], [0.2, 0.045, -0.006], [0.3, 0.058, -0.012], [0.37, 0.058, -0.009], [0.44, 0.054, 0.002], [0.49, 0.057, 0.004], [0.58, 0.069, 0.003], [0.7, 0.083, 0.002], [0.79, 0.092, 0], [0.845, 0.088, 0], [0.88, 0.068, 0], [0.9, 0.03, 0]];
const ARM = [[0.815, 0.026, 0], [0.86, 0.029, 0], [0.93, 0.037, 0], [1.0, 0.04, 0], [1.06, 0.037, 0], [1.11, 0.039, 0], [1.19, 0.041, 0], [1.27, 0.044, 0], [1.325, 0.045, 0.006], [1.355, 0.04, 0.014], [1.375, 0.03, 0.026], [1.385, 0.012, 0.038]];

function buildBody(person) {
  const o = { ...defaultPerson(person.kind ?? 'adult'), ...person }, spec = PEOPLE[o.kind], build = BUILDS[o.build] ?? BUILDS.average, brawn = ((o.muscle ?? 0.5) - 0.5) * 2, M = { ...build, chest: build.chest * (1 + 0.15 * brawn), limb: build.limb * (1 + 0.3 * brawn), depth: build.depth * (1 + 0.1 * brawn), waist: build.waist * (1 + 0.03 * brawn) }, s = new Sculpt(true), L = M.limb;
  const paint = o.paint, tint = (c) => paint ?? c;
  const skin = tint(o.skin), shirt = tint(o.shirt), pants = tint(o.pants), outer = tint(o.outer ?? '#2b2d42'), shoe = tint(o.outfit === 'suit' ? '#1d1a19' : SHOE), sole = tint(o.outfit === 'suit' ? '#1d1a19' : SOLE);
  const open = ['jacket', 'labcoat', 'suit'].includes(o.outfit), bare = o.outfit === 'tee' || !['hoodie', 'jacket', 'labcoat', 'suit'].includes(o.outfit);
  const loose = o.outfit === 'hoodie' ? 0.006 : 0;
  const torsoAt = (y) => { const [rx, rz] = curve(TORSO, y), k = smooth(1.02, 1.2, y), g = lerp(M.waist, M.chest, k), tuck = smooth(1.06, 0.98, y);
    const w = rx * lerp(g, 1, smooth(1.35, 1.43, y)) + loose, d = rz * M.depth * lerp(g, 1, 0.5) + loose, [hx, hz] = curve(PEL, clamp(y, 0.87, 0.99));
    return [lerp(w, Math.max(w, hx * M.hip + 0.011), tuck), lerp(d, Math.max(d, hz * M.depth * M.hip + 0.011), tuck)]; };      // a hem always hangs outside the trousers
  const trunk = (x, y) => between(B.chest, B.pelvis, y, 1.04, 0.13);
  // cloth falls in soft folds, more of them where it gathers above the hem
  const folds = (k) => (a, y) => 1 + k * (Math.sin(a * 5 + y * 23) * 0.5 + Math.sin(a * 9 - y * 31) * 0.5) * smooth(1.2, 0.95, y) + 0.035 * bell(a - PI / 2 + 0.55, y - 1.25, 0.4, 0.06) + 0.035 * bell(a - PI / 2 - 0.55, y - 1.25, 0.4, 0.06);

  /* torso and hips */
  const tY = [0.89, 0.886, ...steps(0.9, 1.428, 22)];
  s.loft(tY.map((y, i) => { const [rx, rz] = torsoAt(y), k = i === 0 ? 0.93 : 1.0; return oval(y, 0, -0.004, rx * k, rz * k, 40, 2.25, folds(0.014)); }), shirt, trunk);
  s.loft(steps(0.765, 0.99, 10).map((y) => { const [rx, rz] = curve(PEL, y); return oval(y, 0, -0.006, rx * M.hip, rz * M.depth * M.hip, 32, 2.2, (a) => 1 + 0.07 * bell(a - 1.5 * PI + 0.5, y - 0.84, 0.4, 0.05) + 0.07 * bell(a - 1.5 * PI - 0.5, y - 0.84, 0.4, 0.05)); }), pants, () => [[B.pelvis, 1]]);

  /* limbs */
  for (const [side, ua, fa, ha, th, sh, ft] of [[1, B.uaR, B.faR, B.haR, B.thR, B.shR, B.ftR], [-1, B.uaL, B.faL, B.haL, B.thL, B.shL, B.ftL]]) {
    const armW = (x, y) => (y > EL + 0.09 ? between(B.chest, ua, y, 1.372, 0.045) : between(ua, fa, y, EL, 0.055));
    const armRing = (y, grow = 0, squeeze = 1, wrinkle = 0) => { const [r, inn] = curve(ARM, y); return oval(y, side * (SX - inn), 0, (r * L + grow) * squeeze, (r * L * 1.04 + grow) * squeeze, 18, 2, wrinkle ? (a) => 1 + wrinkle * Math.sin(y * 95 + Math.sin(a) * 1.6) * bell(0, y - EL, 1, 0.07) + wrinkle * 0.6 * Math.sin(y * 70 + a) * bell(0, y - 0.88, 1, 0.05) : null); };
    if (bare) {
      s.loft(steps(0.815, 1.32, 22).map((y) => armRing(y)), skin, armW);
      s.loft([armRing(1.205, 0.004), armRing(1.2, 0.014), ...steps(1.21, 1.385, 12).map((y) => armRing(y, 0.0085))], shirt, armW);
    } else {
      const c = open ? outer : shirt, g = open ? 0.01 : 0.011 + loose * 0.3;
      s.loft([armRing(0.835, 0.004), armRing(0.832, 0.012), ...steps(0.845, 1.385, 28).map((y) => armRing(y, g, 1, 0.045))], c, armW);
      if (o.outfit === 'suit') s.loft([0.822, 0.84].map((y) => armRing(y, 0.009)), shirt, armW);
    }
    // the hand: a cupped palm, four curling fingers and a thumb
    const inHand = () => [[ha, 1]], H = (x, y, z) => [side * (SX + x * L), WR + y * L, z * L];
    s.loft([[0.018, 0.022, 0.025, 0], [0, 0.021, 0.026, 0], [-0.022, 0.018, 0.034, 0.002], [-0.05, 0.016, 0.039, 0.002], [-0.078, 0.013, 0.038, 0], [-0.09, 0.008, 0.032, 0]].map(([y, rx, rz, z]) => oval(0, 0, 0, 1, 1, 16, 2.3).map(([c, , d]) => H(c * rx - 0.004 * smooth(0, -0.09, y), y, d * rz + z))), skin, (x, y) => between(fa, ha, y, WR, 0.02));
    [[0.029, 0.066, 0.0088], [0.0095, 0.076, 0.0092], [-0.0095, 0.071, 0.0088], [-0.027, 0.055, 0.0078]].forEach(([z, len, r], f) => {
      s.loft([0, 0.25, 0.5, 0.75, 0.92, 1].map((t, k) => { const rr = r * [1, 1.02, 0.96, 0.9, 0.72, 0.3][k]; return oval(0, 0, 0, rr, rr, 8).map(([c, , d]) => H(c - 0.004 - t * t * (0.02 + f * 0.003), -0.08 - t * len + c * t * 0.5, z * (1 + t * 0.1) + d)); }), skin, inHand);
    });
    s.loft([0, 0.35, 0.7, 0.92, 1].map((t, k) => { const rr = [0.013, 0.0125, 0.011, 0.008, 0.003][k]; return oval(0, 0, 0, rr, rr, 8).map(([c, , d]) => H(c - 0.006 - t * 0.012, -0.022 - t * 0.055 + d * 0.5, 0.026 + t * 0.03 + d)); }), skin, inHand);

    const short = o.legs === 'shorts' || spec.skirt, legW = (x, y) => (y > 0.66 ? between(B.pelvis, th, y, 0.848, 0.04) : y > 0.25 ? between(th, sh, y, KN, 0.06) : between(sh, ft, y, AN + 0.015, 0.02));
    const legRing = (y, grow, wrinkle = 0, floor = 0) => { const [r, z] = curve(LEG, y), R = Math.max(r * L * lerp(1, M.hip, smooth(0.6, 0.85, y)) + grow, floor); return oval(y, side * HX, z, R, R * 1.05, 20, 2, wrinkle ? (a) => 1 + wrinkle * (Math.sin(y * 80 + Math.sin(a) * 1.4) * bell(0, y - KN, 1, 0.09) + Math.sin(y * 120 + a) * bell(0, y - 0.13, 1, 0.05)) : null); };
    if (short) {
      s.loft(steps(0.07, spec.skirt ? 0.62 : 0.8, 30).map((y) => legRing(y, 0)), skin, legW);
      if (!spec.skirt) s.loft([legRing(0.505, 0.006), legRing(0.5, 0.022), ...steps(0.515, 0.9, 16).map((y) => legRing(y, 0.016, 0.02))], pants, legW);
      s.loft(steps(0.07, 0.15, 4).map((y) => legRing(y, 0.004)), tint(VEST), legW);
    } else {
      const wide = o.legs === 'cargo' ? 0.056 : o.outfit === 'suit' ? 0.05 : 0.046, g = o.legs === 'cargo' ? 0.015 : 0.009;
      s.loft([legRing(0.062, 0, 0, wide - 0.008), legRing(0.058, 0, 0, wide), ...steps(0.075, 0.9, 40).map((y) => legRing(y, g, o.outfit === 'suit' ? 0.014 : 0.04, wide))], pants, legW);
      if (o.legs === 'cargo') s.add(new THREE.CapsuleGeometry(0.05, 0.05, 4, 10).scale(0.32, 1, 0.85).translate(side * (HX + 0.09 * L), 0.6, 0), pants, legW);
    }
    // shoes: an upper that follows the foot, and a sole
    const step = [[-0.06, 0.012, 0.03], [-0.052, 0.027, 0.06], [-0.03, 0.036, 0.082], [0.0, 0.039, 0.092], [0.03, 0.041, 0.082], [0.065, 0.045, 0.063], [0.1, 0.047, 0.05], [0.135, 0.043, 0.042], [0.16, 0.032, 0.033], [0.172, 0.014, 0.02]];
    const shoeRing = ([z, w, h], lo, hi, more) => Array.from({ length: 20 }, (_, j) => { const a = (j / 20) * TAU, c = Math.cos(a), d = Math.sin(a), k = (Math.abs(c) ** 2.6 + Math.abs(d) ** 2.6) ** (-1 / 2.6); return [side * (HX + 0.004 + z * 0.06) + c * k * (w + more) * L, d > 0 ? lo + (Math.min(h, hi) - lo) * (0.5 + 0.5 * d * k) : lo + (Math.min(h, hi) - lo) * (0.5 + 0.5 * d * k), z * (1 + more)]; });
    s.loft(step.map((r) => shoeRing(r, 0.002, 1, 0)), shoe, () => [[ft, 1]]);
    s.loft(step.map((r) => shoeRing(r, -0.012, 0.014, 0.005)), sole, () => [[ft, 1]]);
  }

  /* clothes on top */
  const swing = (x, y) => { const t = smooth(0.86, 0.5, y) * 0.75, r = smooth(-0.1, 0.1, x); return y > 0.9 ? trunk(x, y) : [[B.pelvis, 1 - t], [B.thR, t * r], [B.thL, t * (1 - r)]]; };
  // an open garment: a wrap with a gap at the front and real thickness
  const wrap = (y, rx, rz, gap, thick = 0.012, seg = 26, cz = -0.004, fold = 0) => {
    const at = (a, d) => { const c = Math.cos(a), q = Math.sin(a), k = (Math.abs(c) ** 2.25 + Math.abs(q) ** 2.25) ** (-1 / 2.25) * (1 + fold * Math.sin(a * 7)); return [c * k * (rx + d), y, cz + q * k * (rz + d)]; };
    const angles = steps(PI / 2 + gap, PI / 2 - gap + TAU, seg - 1);
    return [...angles.map((a) => at(a, 0)), ...angles.reverse().map((a) => at(a, -thick))];
  };
  if (open) {
    const hem = { jacket: 0.85, suit: 0.765, labcoat: 0.5 }[o.outfit];
    const size = (y) => { const [rx, rz] = torsoAt(Math.max(y, 0.9)), f = smooth(0.92, 0.5, y); const over = 0.02 * bell(y - 0.84, 0, 0.13, 1); return [rx + 0.016 + over + f * 0.05, rz + 0.016 + over + f * 0.05]; };
    const gap = (y) => (o.outfit === 'suit' ? 0.05 + 0.55 * smooth(1.08, 1.4, y) + 0.3 * smooth(1.0, 0.76, y) : o.outfit === 'jacket' ? 0.3 + 0.25 * smooth(1.25, 1.42, y) : 0.2 + 0.4 * smooth(1.15, 1.42, y));
    s.hang = { hem: (y) => smooth(1.0, 0.5, y) * (y < 1.0 ? 1 : 0) };
    s.loft(steps(hem, 1.425, Math.round((1.425 - hem) / 0.024)).map((y) => wrap(y, ...size(y), gap(y), 0.012, 26, -0.004, 0.012 * smooth(1.0, 0.8, y))), outer, swing, true);
    s.hang = null;
    if (o.outfit === 'suit' || o.outfit === 'labcoat') for (const side of [-1, 1]) s.loft(steps(1.09, 1.41, 9).map((y) => {
      const [rx, rz] = size(y), a = PI / 2 + side * (gap(y) + 0.13), w = 0.006 + 0.026 * bell(0, y - 1.32, 1, 0.11), c = Math.cos(a), q = Math.sin(a);
      return Array.from({ length: 10 }, (_, j) => { const t = (j / 10) * TAU, u = Math.cos(t) * w, v = Math.sin(t) * 0.004 + 0.007; return [c * (rx + v) - q * u, y, -0.004 + q * (rz + v) + c * u]; });
    }), outer, trunk);
    if (o.outfit !== 'jacket') {
      s.loft(steps(1.395, 1.438, 4).map((y, i) => wrap(y, 0.069 - i * 0.002, 0.067 - i * 0.002, 0.1 + i * 0.07, 0.005, 24, -0.002)), shirt, () => [[B.chest, 1]], true);
      const front = (y) => torsoAt(y)[1] - 0.001;
      s.loft([[1.0, 0.002], [1.03, 0.022], [1.12, 0.021], [1.25, 0.016], [1.35, 0.011], [1.372, 0.011], [1.38, 0.016], [1.405, 0.018], [1.412, 0.01]].map(([y, w]) => oval(y, 0, (y > 1.36 ? lerp(front(1.36), 0.071, smooth(1.36, 1.41, y)) : front(y)) + 0.004, w, y > 1.375 ? 0.013 : 0.005, 12)), tint(TIE), trunk);
    } else s.add(new THREE.TorusGeometry(0.079, 0.017, 10, 28).rotateX(PI / 2).scale(1, 1.3, 0.92).translate(0, 1.415, -0.004), outer, () => [[B.chest, 1]]);
  } else if (o.outfit === 'hoodie') {
    s.loft(steps(1.35, 1.432, 7).map((y) => { const t = (y - 1.35) / 0.082, b = Math.sin(t * PI) ** 0.6; return wrap(y, 0.078 + 0.022 * b - t * 0.006, 0.072 + 0.05 * b, 0.16 + 0.2 * t, 0.014 + 0.01 * b, 30, -0.03 * b - 0.004); }), shirt, () => [[B.chest, 1]], true);
    s.add(new THREE.SphereGeometry(1, 24, 16).scale(0.105 * M.chest, 0.07, 0.052).rotateX(0.35).translate(0, 1.355, -torsoAt(1.33)[1] - 0.018), shirt, () => [[B.chest, 1]]);
    s.add(new THREE.CapsuleGeometry(0.045, 0.1, 5, 14).rotateZ(PI / 2).scale(1, 1, 0.3).translate(0, 1.0, torsoAt(1.0)[1] + 0.002), shirt, trunk);
    for (const x of [-0.034, 0.034]) s.loft(steps(1.21, 1.385, 6).map((y) => oval(y, x * (1.2 - (y - 1.21)), torsoAt(Math.min(y, 1.33))[1] + 0.004 - 0.045 * smooth(1.33, 1.39, y), 0.0035, 0.0035, 6)), tint(VEST), trunk);
  } else {
    s.add(new THREE.TorusGeometry(0.066, 0.0075, 8, 28).rotateX(PI / 2).scale(1, 1, 0.95).translate(0, 1.424, -0.002), shirt, () => [[B.chest, 1]]);
  }
  if (spec.skirt) s.hang = { hem: (y) => smooth(0.92, 0.48, y) };
  if (spec.skirt) s.loft(steps(0.48, 0.95, 18).map((y, i) => { const f = smooth(0.95, 0.48, y), [rx, rz] = curve(PEL, clamp(y, 0.87, 0.95)); return oval(y, 0, -0.004, rx * M.hip + 0.014 + f * 0.085, rz * M.hip + 0.014 + f * 0.09, 44, 2, (a) => 1 + 0.05 * f * Math.sin(a * 9) - (i === 0 ? 0.03 : 0)); }), pants, (x, y) => { const t = smooth(0.9, 0.74, y) * 0.96, r = smooth(-0.11, 0.11, x); return y > 0.9 ? trunk(x, y) : [[B.pelvis, 1 - t], [B.thR, t * r], [B.thL, t * (1 - r)]]; });      // rides on the thighs, so it lies over the lap when seated
  s.hang = null;
  if (spec.extra === 'backpack') {
    const z = -torsoAt(1.2)[1] - 0.06;
    s.loft([[0.98, 0.7], [0.985, 0.92], [1.02, 1], [1.18, 1], [1.3, 0.95], [1.35, 0.75], [1.365, 0.45]].map(([y, k]) => oval(y, 0, z, 0.125 * k, 0.065 * k, 28, 4)), tint(BACKPACK), () => [[B.chest, 1]]);
    for (const x of [-1, 1]) s.loft(steps(-0.4, PI + 0.3, 14).map((a) => { const y = 1.2 + Math.sin(a) * 0.19, zz = Math.cos(a) * (torsoAt(1.2)[1] + 0.012) - 0.004, w = x * (0.115 - 0.02 * Math.sin(a)); return [[-0.017, 0], [0.017, 0], [0.017, 0.007], [-0.017, 0.007]].map(([u, v]) => [w + u, y + Math.sin(a) * v, zz + Math.cos(a) * v]); }), tint(BACKPACK), () => [[B.chest, 1]]);
  }
  if (o.kind === 'worker') for (const y0 of [1.06, 1.17]) s.loft(steps(y0, y0 + 0.032, 2).map((y) => { const [rx, rz] = torsoAt(y); return oval(y, 0, -0.004, rx * 1.02 + 0.004, rz * 1.02 + 0.004, 40, 2.25, folds(0.014)); }), tint(VEST), trunk);
  // shoulders slope down from the neck
  for (let i = 0; i < s.p.length; i += 3) s.p[i + 1] -= 0.03 * smooth(0.07, 0.2, Math.abs(s.p[i])) * smooth(1.16, 1.34, s.p[i + 1]);
  return s.done();
}

/* ================================================================= heads */

// The face, as a push and pull on a rounded skull. d is a direction; lengths are in half head heights.
function face(dx, dy, dz, f) {
  if (typeof f.fine === 'function') return f.fine(dx, dy, dz, f);      // a finer sculpt (crowd.js)
  const k = smooth(0.05, -0.95, dy);
  let x = dx * 0.745 * (1 - (0.21 - f[0] * 0.13) * k), y = dy, z = dz * 0.93;
  if (dz < 0) z *= 1.04 - 0.3 * smooth(-0.35, -0.95, dy);
  const front = smooth(0.0, 0.4, dz);
  if (front > 0) {
    const a = Math.abs(x), wide = 0.8 + f[1] * 0.5;
    z += front * (0.05 * k
      - 0.085 * bell(a - 0.32, y - 0.055, 0.15, 0.095) + (0.025 + f[2] * 0.02) * bell(a - 0.27, y - 0.235, 0.22, 0.07)
      + 0.115 * bell(x, 0, 0.068, 1) * smooth(0.3, -0.12, y) * smooth(-0.27, -0.17, y) + 0.115 * bell(x, y + 0.15, 0.085 * wide, 0.062) + 0.055 * bell(a - 0.085 * wide, y + 0.185, 0.045, 0.045)
      + (0.02 + f[3] * 0.03) * bell(a - 0.43, y + 0.14, 0.17, 0.13) + 0.028 * bell(x, y + 0.4, 0.21, 0.13) - 0.03 * bell(x, y + 0.585, 0.17, 0.05) + 0.06 * bell(x, y + 0.77, 0.24, 0.12));
    y -= front * 0.02 * bell(x, y + 0.77, 0.2, 0.12);
    // lips, the groove above them and nostrils, for faces drawn without a moving mouth
    if (f.fine) {
      const u = 1 - 0.35 * bell(x, 0, 0.03, 1);
      z += front * (-0.05 * bell(a - 0.19, y - 0.045, 0.05, 0.06) + 0.034 * u * bell(x, y + 0.368, 0.16, 0.03) + 0.042 * bell(x, y + 0.452, 0.135, 0.04) - 0.034 * bell(x, y + 0.405 + 0.012 * Math.cos(x * 16), 0.2, 0.013) - 0.012 * bell(x, y + 0.31, 0.03, 0.05) - 0.012 * bell(a - 0.225, y + 0.405, 0.03, 0.03) - 0.03 * bell(a - 0.045, y + 0.222, 0.026, 0.016) - 0.012 * bell(a - 0.15 - (y + 0.3) * -0.25, y + 0.27, 0.025, 0.09));
    }
  }
  if (f.length > 4) {                                              // the sculptor's own sliders (workshop-lab.js); 0.5 is untouched
    const h = (i) => (f[i] ?? 0.5) - 0.5, a = Math.abs(x);
    if (front > 0) {
      z += front * (0.13 * h(4) * bell(a - 0.27, y - 0.24, 0.26, 0.08) + 0.17 * h(6) * bell(x, y - 0.0, 0.07, 0.13) + 0.13 * h(7) * bell(a - 0.46, y + 0.1, 0.15, 0.11) + 0.2 * h(9) * bell(x, y + 0.79, 0.2, 0.13) + 0.05 * h(10) * bell(x, y + 0.41, 0.17, 0.07));
      x += Math.sign(x) * front * (0.1 * h(7) * bell(a - 0.52, y + 0.1, 0.17, 0.12) + 0.09 * h(0) * bell(a - 0.42, y + 0.62, 0.18, 0.16));
      y += front * (0.13 * h(5) * bell(a - 0.3, y - 0.055, 0.17, 0.11) * clamp((a - 0.3) / 0.14, -1, 1) - 0.13 * h(9) * bell(x, y + 0.86, 0.26, 0.17));
    }
    const top = 1 + 0.26 * h(11) * smooth(0.12, 0.8, y);
    x *= 1 + (top - 1) * 0.6; y *= top; z *= 1 + (top - 1) * 0.6;
  }
  return [x, y, z];
}
// A round grid that is finest over the nose, eyes and mouth.
function globe(cols, rows, at) {
  const pts = [at(0, -1, 0)], faces = [];
  for (let r = 1; r < rows; r++) {
    const lat = -PI / 2 + (r / rows) * PI, y = Math.sin(lat), w = Math.cos(lat);
    for (let c = 0; c < cols; c++) { const t = (c / cols) * TAU, a = t - 0.6 * Math.sin(t); pts.push(at(Math.sin(a) * w, y, Math.cos(a) * w)); }
  }
  const top = pts.push(at(0, 1, 0)) - 1;
  for (let c = 0; c < cols; c++) {
    const n = (c + 1) % cols;
    faces.push([0, 1 + n, 1 + c], [top, top - cols + c, top - cols + n]);
    for (let r = 0; r < rows - 2; r++) { const a = 1 + r * cols + c, b = 1 + r * cols + n; faces.push([a, b, a + cols], [b, b + cols, a + cols]); }
  }
  return [pts, faces];
}
const HAIRLINE = [[0, 0.6], [0.45, 0.57], [0.85, 0.42], [1.15, 0.2], [1.4, -0.08], [1.55, 0.06], [1.8, 0.1], [2.1, -0.3], [2.6, -0.5], [PI, -0.54]];
const HAIRLINE_LONG = [[0, 0.58], [0.45, 0.52], [0.8, 0.3], [1.05, -0.1], [1.3, -0.45], [2.1, -0.6], [PI, -0.62]];

// where hanging hair starts to move, and where it ends, in half head heights from the middle of the head
const FALL = { long: [0.1, -1.75], bob: [0.1, -0.85], ponytail: [0.42, -1.5], locs: [0.2, -1.2] };

function buildHead(person, feat) {
  const o = { ...defaultPerson(person.kind ?? 'adult'), ...person }, spec = PEOPLE[o.kind], r = HEAD.r, s = new Sculpt(false), tail = new Sculpt(false);
  const tint = (c) => o.paint ?? c, skin = tint(o.skin), hair = tint(o.hairColor), P = ([x, y, z]) => [x * r, HEAD.y + y * r, z * r];
  const [pts, faces] = globe(feat.fine ? 150 : [84, 98, 110][o.detail ?? 0] ?? 84, feat.fine ? 132 : [70, 80, 88][o.detail ?? 0] ?? 70, (x, y, z) => P(face(x, y, z, feat)));
  s.piece(pts, faces, skin);
  const L = (BUILDS[o.build] ?? BUILDS.average).limb * (1 + 0.22 * ((o.muscle ?? 0.5) - 0.5) * 2), big = 1 + 0.9 * ((feat[12] ?? 0.5) - 0.5);
  s.loft(steps(-0.045, 0.15, 8).map((y) => { const t = smooth(0.02, -0.045, y); return oval(y, 0, lerp(-0.012, -0.004, t), (0.05 + t * 0.012) * L, (0.052 + t * 0.008) * L, 24, 2, (a) => 1 + 0.04 * bell(a - PI / 2 - 0.6, y - 0.03, 0.25, 0.06) + 0.04 * bell(a - PI / 2 + 0.6, y - 0.03, 0.25, 0.06)); }), skin);
  if (feat.ears) feat.ears(s, r, HEAD.y, skin); else for (const side of [-1, 1]) {
    s.add(new THREE.SphereGeometry(1, 18, 14).scale(0.05 * r * big, 0.17 * r * big, 0.1 * r * big).rotateX(-0.18).rotateY(side * 0.4).translate(side * 0.745 * r, HEAD.y - 0.03 * r, -0.03 * r), skin);
    s.add(new THREE.TorusGeometry(0.105 * r, 0.026 * r, 8, 22).scale(0.85 * big, 1.35 * big, big).rotateY(side * (PI / 2 - 0.35)).rotateX(-0.18).translate(side * 0.77 * r, HEAD.y - 0.01 * r, -0.035 * r), skin);
  }

  const style = o.hair, hat = spec.extra === 'hardhat', grows = [];       // grows: for each point of the hair, 0 inside the head .. 1 past the hairline
  let capAt = 0;
  if (style !== 'none') {
    const T = { short: 0.05, buzz: 0.022, long: 0.085, bun: 0.05, ponytail: 0.05, curly: 0.12, afro: 0.36, locs: 0.08, bob: 0.11 }[style] ?? 0.07, line = ['long', 'bob', 'locs'].includes(style) ? HAIRLINE_LONG : HAIRLINE;
    const [hp, hf] = globe(feat.fine ? 120 : [64, 70, 76][o.detail ?? 0] ?? 64, feat.fine ? 84 : [44, 48, 52][o.detail ?? 0] ?? 44, (x, y, z) => {
      const a = Math.atan2(x, z), edge = curve(line, Math.abs(a))[0] + 0.02 * Math.sin(a * 7 + 1) + 0.006 * Math.sin(a * 31), on = smooth(edge - 0.05, edge + (style === 'afro' ? 0.16 : 0.09), y), up = smooth(0.1, 0.9, y), q = face(x, y, z, feat);
      let t = T;
      if (style === 'short') t += 0.075 * up * (0.6 + 0.4 * Math.sin(a + 0.9)) + 0.012 * Math.sin(a * 22 + y * 9);
      if (style === 'curly' || style === 'afro') t += 0.035 * (Math.sin(x * 23 + y * 11) * Math.sin(y * 21 - z * 9) + Math.sin(z * 25 + x * 7) * 0.7);
      if (['long', 'bob', 'bun', 'ponytail'].includes(style)) t += 0.014 * Math.sin(a * 26 + y * 5) + (style === 'bob' || style === 'long' ? 0.05 * up - 0.05 * bell(x - 0.18, 0, 0.05, 1) * up : 0);
      if (style === 'locs') t += 0.03 * Math.sin(a * 15) * smooth(0.95, 0.5, y);
      if (hat) t = Math.min(t, 0.04);
      grows.push(on);
      const k = 1 + lerp(-0.07, t, on);
      return P([q[0] * (style === 'afro' ? 1 + (k - 1) * 1.25 : k), q[1] * k, q[2] * k - (style === 'afro' ? 0.1 * on : 0)]);
    });
    capAt = s.p.length / 3;
    s.piece(hp, hf, hair);
    // what hangs or is tied back swings by itself (humans-pro.js and soft-motion.js move it)
    const fall = FALL[style];
    if (fall) tail.hang = { hair: (y) => clamp((HEAD.y + fall[0] * r - y) / ((fall[0] - fall[1]) * r), 0, 1) };
    const hang = (rows, seg = 14) => tail.loft(rows.map(([x, y, z, rx, rz]) => oval(y, x, z, rx, rz, seg, 2, (a) => 1 + 0.05 * Math.sin(a * 6)).map(P)), hair);
    if (style === 'long' || style === 'bob') {
      const end = style === 'long' ? -1.75 : -0.85, arc = steps(0.62, TAU - 0.62, 25);
      tail.loft(steps(end, 0.42, 17).map((y) => {                      // its top narrows up under the rest of the hair, so no edge shows
        const t = smooth(0.12, end, y), R = (0.86 + 0.05 * Math.sin(t * PI) - (style === 'long' ? 0.1 * t : -0.05 * t * (1 - t))) * (1 - 0.24 * smooth(-0.4, 0.42, y)), th = 0.16 * (1 - t * 0.6), at = (a, d) => P([Math.sin(a) * (R + d) * 0.98, y + 0.05 * Math.sin(a * 9) * t, Math.cos(a) * (R * 0.98 + d) - 0.1 - 0.06 * t]);
        return [...arc.map((a) => at(a, 0.014 * Math.sin(a * 24))), ...arc.slice().reverse().map((a) => at(a, -th))];
      }), hair, null, true);
    } else if (style === 'bun') {
      const [bp, bf] = globe(28, 20, (x, y, z) => { const k = 0.33 + 0.02 * Math.sin(Math.atan2(y, x) * 9 + z * 6); return P([x * k, 0.62 + y * k * 0.9, -0.95 + z * k * 0.8]); });
      tail.piece(bp, bf, hair);
    } else if (style === 'ponytail') hang([[0, -1.5, -1.1, 0.03, 0.03], [0, -1.35, -1.14, 0.1, 0.08], [0, -0.9, -1.26, 0.18, 0.15], [0, -0.3, -1.34, 0.2, 0.17], [0, 0.15, -1.26, 0.17, 0.15], [0, 0.42, -1.06, 0.1, 0.1], [0, 0.46, -0.94, 0.06, 0.06]]);
    else if (style === 'locs') for (let i = 0; i < 26; i++) {
      const a = 0.95 + (i / 25) * (TAU - 1.9), sx = Math.sin(a), cz = Math.cos(a), len = 1.15 + 0.35 * Math.sin(i * 2.7), row = i % 2 ? 0.92 : 0.82;
      hang([0, 0.2, 0.5, 0.8, 1].map((t) => [sx * (0.72 + 0.12 * Math.sin(t * 2.4)) * row * 1.06, 0.25 - t * len, cz * row * 0.96 - 0.08, 0.062 * (1 - t * 0.35), 0.062 * (1 - t * 0.35)]).reverse(), 7);
    }
  }
  if (hat) {
    const [hp, hf] = globe(40, 26, (x, y, z) => { const m = smooth(-0.02, 0.05, y), ridge = 0.05 * bell(x, 0, 0.12, 1) * smooth(0.2, 0.6, y); return P([x * 0.92 * lerp(0.9, 1, m), 0.42 + Math.max(y, -0.03) * (0.78 + ridge), z * 1.08 * lerp(0.9, 1, m)]); });
    s.piece(hp, hf, tint('#ffd23f'));
    s.loft([0.4, 0.42, 0.45].map((y, i) => oval(y, 0, 0.1, 1.02 - i * 0.02, 1.26 - i * 0.03, 40).map(P)), tint('#ffd23f'));
  }
  // blood under the skin: warmer cheeks, nose and ears, shade round the eyes and under the nose and lip
  if (!o.paint && !feat.fine) {
    const k = new THREE.Color(skin);
    for (let i = 0; i < s.p.length; i += 3) {
      if (s.c[i] !== k.r || s.c[i + 1] !== k.g || s.c[i + 2] !== k.b) continue;
      const x = Math.abs(s.p[i]) / r, y = (s.p[i + 1] - HEAD.y) / r, z = s.p[i + 2] / r, f = smooth(0.2, 0.6, z), warm = f * (0.6 * bell(x - 0.42, y + 0.2, 0.2, 0.17) + 0.7 * bell(x, y + 0.14, 0.13, 0.1)) + 0.7 * smooth(0.72, 0.78, x), dark = 1 - f * (0.2 * bell(x - 0.3, y - 0.07, 0.17, 0.1) + 0.18 * bell(x, y + 0.27, 0.1, 0.03) + 0.13 * bell(x, y + 0.55, 0.18, 0.05));
      s.c[i] *= dark * (1 + 0.04 * warm); s.c[i + 1] *= dark * (1 - 0.17 * warm); s.c[i + 2] *= dark * (1 - 0.2 * warm);
    }
  }
  return { head: s.done(), tail: tail.p.length ? tail.done() : null, grows: { at: capAt, on: grows } };
}

/* ============================================================== movement */

const DOWN = V3(0, -1, 0), X = V3(1, 0, 0), Y = V3(0, 1, 0), Z = V3(0, 0, 1);
const STYLE = {                                          // posture: lean, sway, how much the upper body rolls, arm swing
  street: { lean: -0.035, sway: 1.35, roll: 1.5, arm: 1.12, spread: 0.022, beat: 1.25 },
  presidential: { lean: -0.05, sway: 0.55, roll: 0.55, arm: 0.72, spread: 0, beat: 0.7 },
  local: { lean: 0.01, sway: 1, roll: 1, arm: 1, spread: 0.01, beat: 1 },
};
const RELAX = [[0.13, -1, 0.02], [0.05, -1, 0.16]], REST_ARMS = [RELAX, RELAX];
// arm shapes as [upper, lower] directions: x away from the body, y up, z forward
const IDLE = {
  street: [[RELAX, RELAX], [[[0.24, -1, -0.16], [-0.12, -1, 0.3]], [[0.24, -1, -0.16], [-0.12, -1, 0.3]]], [[[0.16, -1, 0.2], [-0.95, 0.05, 0.5]], [[0.16, -1, 0.14], [-0.95, -0.1, 0.42]]]],
  presidential: [[[[0.1, -1, 0.14], [-0.95, -0.52, 0.62]], [[0.1, -1, 0.14], [-0.95, -0.46, 0.62]]], [[[0.2, -1, -0.34], [-0.85, -0.55, -0.45]], [[0.2, -1, -0.34], [-0.85, -0.5, -0.45]]], [RELAX, RELAX]],
  local: [[RELAX, RELAX], [[[0.18, -1, -0.1], [-0.08, -1, 0.34]], RELAX], [RELAX, [[0.2, -1, -0.08], [-0.1, -1, 0.3]]], [[[0.14, -1, 0.1], [-0.85, -0.75, 0.55]], [[0.14, -1, 0.1], [-0.85, -0.68, 0.55]]]],
};
const TALK = {
  street: [[[[0.4, -0.9, 0.3], [0.5, 0.1, 0.9]], [[0.3, -1, 0.1], [0.25, -0.4, 0.9]]], [[[0.2, -0.9, 0.5], [-0.35, 0.35, 0.9]], RELAX], [[[0.5, -0.8, 0.25], [0.7, 0.3, 0.7]], [[0.5, -0.8, 0.25], [0.7, 0.2, 0.7]]], [[[0.15, -0.9, 0.4], [-0.6, 0.5, 0.6]], [[0.3, -1, 0], [0.1, -0.7, 0.7]]]],
  presidential: [[[[0.12, -1, 0.3], [-0.35, 0.05, 0.95]], [[0.12, -1, 0.3], [-0.35, 0.05, 0.95]]], [[[0.18, -1, 0.3], [0.15, 0.18, 0.95]], [[0.1, -1, 0.14], [-0.8, -0.3, 0.6]]], [[[0.14, -1, 0.25], [-0.5, 0.35, 0.8]], [[0.1, -1, 0.14], [-0.8, -0.3, 0.6]]]],
  local: [[[[0.25, -1, 0.25], [0.3, 0.05, 0.95]], [[0.2, -1, 0.1], [0.1, -0.5, 0.85]]], [[[0.3, -0.95, 0.3], [0.4, 0.3, 0.85]], [[0.3, -0.95, 0.3], [0.4, 0.2, 0.85]]], [RELAX, [[0.25, -0.95, 0.35], [0.1, 0.3, 0.95]]]],
};
const REACT = {
  bump: { street: [[[0.6, -0.8, 0.25], [0.85, 0.05, 0.6]], [[0.6, -0.8, 0.25], [0.85, 0.05, 0.6]]], presidential: [[[0.1, -0.85, 0.45], [0.02, 0.75, 0.75]], [[0.1, -1, 0.14], [-0.8, -0.3, 0.6]]], local: [[[0.35, -0.85, 0.35], [0.12, 0.9, 0.5]], [[0.35, -0.85, 0.35], [0.12, 0.9, 0.5]]] },
  greet: { street: [[[0.25, -0.8, 0.45], [0.1, 0.8, 0.7]], RELAX], presidential: [[[0.1, -0.95, 0.35], [-0.85, 0.35, 0.45]], RELAX], local: [[[0.7, -0.45, 0.35], [0.25, 1, 0.2]], RELAX] },
};

// how far each kind of hanging strand follows the chains: the part it grows from, and more toward its tip
const HAIR_BEND = `uniform vec3 uHair[6]; ${SOFT_GLSL('uHair')}`;
const HAIR_BY = Object.fromEntries(Object.entries(FALL).map(([k, [top, low]]) => [k, `uHairBend(mvPosition.xyz, clamp((${(HEAD.y + top * HEAD.r).toFixed(4)} - mvPosition.y) / ${((top - low) * HEAD.r).toFixed(4)}, 0.0, 1.0))`]));

const reachDir = V3(), reachSide = V3();
const reach = (root, target, a, b, bend, out) => {          // two bones from root to target
  const dir = reachDir.copy(target).sub(root), d = clamp(dir.length(), 0.05, a + b - 1e-3); dir.normalize(); const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const side = reachSide.copy(bend).addScaledVector(dir, -bend.dot(dir)).normalize();
  out[0].copy(dir).multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos));
  out[1].copy(root).addScaledVector(dir, d).sub(root).addScaledVector(out[0], -a).normalize();
  return out;
};
const Q = () => new THREE.Quaternion();

function init(app) {
  const { $, state, world, camera, controls, renderer } = app;
  const canvas = renderer.domElement, isPerson = (o) => !!o?.userData.person && o.parent === world;

  /* -------------------------------------------------- shapes, kept to share */

  const cache = new Map();
  const kept = (key, make) => { if (!cache.has(key)) cache.set(key, { n: 0, value: make() }); return cache.get(key); };
  const drop = (key) => { const e = cache.get(key); if (e && --e.n <= 0) { [e.value].flat().forEach((g) => (g.isBufferGeometry ? g.dispose() : ([g.head, g.tail].forEach((x) => x?.dispose()), dropHair(g.hair)))); cache.delete(key); } };
  const live = new Map();                                   // actor -> its living body

  function material(person) {
    const m = app.makeMaterial();
    m.defines = { ...m.defines, SOFT_BODY: '' };
    const soft = Array.from({ length: 6 }, () => V3()), hem = Array.from({ length: 6 }, () => V3());
    Object.assign(m.userData.wiggle, { uHair: { value: soft }, uHem: { value: hem } });
    giveFinish({ material: m, userData: { person, name: 'Person' } });
    const u = m.userData.wiggle, c = u.uPalC.value, l = u.uPalL.value;
    if (!person.paint) [[person.skin, 1], [person.hairColor, 3], [person.shirt, 0], [person.pants, 0], [person.outfit === 'suit' ? '#1d1a19' : SHOE, 4], [person.outer ?? '#2b2d42', 0], [TIE, 0], [person.kind === 'student' ? BACKPACK : VEST, 0]].forEach(([hex, k], i) => { c[i].set(hex); l[i] = k; });
    m.envMapIntensity = window.TechSparxEngine?.ENV_INTENSITY ?? 1.25;
    m.side = THREE.DoubleSide;
    m.shadowSide = THREE.FrontSide;
    return m;
  }
  const keyOf = (obj) => { const p = obj.userData.person; return JSON.stringify([p.kind, p.build, p.outfit, p.legs, p.skin, p.shirt, p.pants, p.outer, p.paint, p.hair, p.hairColor, p.muscle, p.detail, personaOf(obj).face]); };

  function strip(actor) {
    const b = live.get(actor);
    if (!b) return;
    [b.body, b.head, b.tail, ...b.strands].forEach((m) => m?.removeFromParent());
    b.hairMaterial?.dispose();
    b.bones.forEach((x) => x.removeFromParent());
    b.body.skeleton.dispose();
    b.material.dispose(); b.body.material.dispose();
    drop(b.bodyKey); drop(b.headKey);
    live.delete(actor);
    actor.strands = null;
  }
  function ensure(obj, actor) {
    const old = live.get(actor), person = obj.userData.person;
    if (old && old.ref === person) return old;
    const key = keyOf(obj);
    if (old && old.key === key) { old.ref = person; return old; }
    const motion = old?.motion;
    strip(actor);
    const full = { ...defaultPerson(person.kind ?? 'adult'), ...person }, feat = personaOf(obj).face;
    const bodyKey = `b${JSON.stringify([full.kind, full.build, full.outfit, full.legs, full.skin, full.shirt, full.pants, full.outer, full.paint, full.muscle, full.detail])}`, headKey = `h${JSON.stringify([full.kind, full.build, full.skin, full.hair, full.hairColor, full.paint, full.muscle, full.detail, feat])}`;
    const finely = (make) => { fine = FINE[full.detail] ?? 1; softly = true; try { return make(); } finally { fine = 1; softly = false; } };
    const bg = kept(bodyKey, () => finely(() => buildBody(full))), hg = kept(headKey, () => { softly = true; try { const h = buildHead(full, feat); h.hair = growHair(h, full, HEAD, PEOPLE[full.kind]?.extra === 'hardhat'); return h; } finally { softly = false; } });
    bg.n++; hg.n++;
    const mat = material(full), quiet = (m) => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.raycast = () => {}; return m; };
    const bones = REST.map(() => new THREE.Bone());
    const parent = [null, null, B.chest, B.uaR, B.faR, B.chest, B.uaL, B.faL, B.pelvis, B.thR, B.shR, B.pelvis, B.thL, B.shL];
    bones.forEach((x, i) => { const p = parent[i]; x.position.fromArray(REST[i]); if (p == null) actor.frame.add(x); else { x.position.sub(V3().fromArray(REST[p])); bones[p].add(x); } });
    // the same look twice: one bends with the bones, one does not. A material shared by both would have its shader checked again on every frame
    const bend = material(full); Object.assign(bend.userData.wiggle, { uHem: mat.userData.wiggle.uHem });
    const body = quiet(new THREE.SkinnedMesh(bg.value, bend));
    body.bind(new THREE.Skeleton(bones, REST.map((p) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]))), new THREE.Matrix4());
    body.customDepthMaterial = bodyShadow;
    actor.frame.add(body);
    const head = quiet(new THREE.Mesh(hg.value.head, mat)), tail = hg.value.tail ? quiet(new THREE.Mesh(hg.value.tail, mat)) : null;
    actor.head.add(head);
    if (tail) { tail.position.copy(HAIR_PIVOT).negate(); actor.hairPivot.add(tail); }
    actor.meshes.forEach((m) => { m.visible = false; });
    // strands over the smooth hair, and the chains that swing them
    const u = mat.userData.wiggle, hair = hg.value.hair, strands = [], wide = hair && hairMaterial(full.hairColor, { head: HAIR_BEND, bend: HAIR_BY[full.hair] ?? 'uHairBend(mvPosition.xyz, along * along * 0.8)', uniforms: { uHair: u.uHair } });
    if (hair?.cap) { const m = hairMesh(hair.cap, wide); actor.head.add(m); strands.push(m); }
    if (hair?.fall) { const m = hairMesh(hair.fall, wide); m.position.copy(HAIR_PIVOT).negate(); actor.hairPivot.add(m); strands.push(m); }
    const b = { ref: person, key, bodyKey, headKey, material: mat, body, head, tail, bones, strands, hairMaterial: wide || null, soft: chainsFor(full), motion: motion ?? newMotion(obj) };
    live.set(actor, b);
    actor.strands = strands;
    return b;
  }

  /* ------------------------------------------------- hair and hems that swing */

  function chainsFor(p) {
    const r = HEAD.r, fall = FALL[p.hair], top = HEAD.y + (fall ? fall[0] : 0.5) * r, low = fall ? HEAD.y + fall[1] * r : top - 0.45 * r, rest = [], hems = [];
    const back = ['ponytail'].includes(p.hair);
    for (let c = 0; c < 6; c++) for (let k = 0; k < 5; k++) { const a = (c / 6) * TAU; rest.push(back ? 0 : Math.sin(a) * 0.98 * r, lerp(top, low, k / 4), back ? -1.3 * r : Math.cos(a) * 0.98 * r - 0.08 * r); }
    const hem = PEOPLE[p.kind]?.skirt ? 0.48 : { jacket: 0.85, suit: 0.765, labcoat: 0.5 }[p.outfit];
    if (hem) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) { const a = (c / 4) * TAU, y = lerp(0.95, Math.min(hem, 0.8), k / 3); hems.push(Math.sin(a) * 0.2, y, Math.cos(a) * 0.16); }
    return {
      hair: p.hair === 'none' ? null : makeChains(6, 5, Float32Array.from(rest), { stiff: fall ? 0.03 : 0.09, damp: 0.972, ball: [0, HEAD.y, 0, 0.8 * r], reach: fall ? 0.4 : 0.3 }),
      hem: hem ? makeChains(4, 4, Float32Array.from(hems), { stiff: 0.05, damp: 0.955, drop: 0.5, reach: 0.22 }) : null,
    };
  }
  // Called once everything else has moved this person (humans-pro.js). far: how many body heights away you are.
  const skullAt = new THREE.Matrix4();
  function settle(actor, dt, far, still) {
    const b = live.get(actor);
    if (!b) return;
    for (const m of b.strands) thin(m, b.hairMaterial.userData.hair.uWide, far);
    if (far > 14 || still) return;
    const u = b.material.userData.wiggle, t = b.motion.t, breeze = 0.5 + 0.5 * Math.sin(t * 0.7), wx = 0.5 * breeze * Math.sin(t * 1.9), wz = 0.35 * breeze * Math.cos(t * 1.4);
    actor.head.updateMatrix();
    skullAt.multiplyMatrices(actor.head.parent.matrixWorld, actor.head.matrix);
    if (b.soft.hair) swing(b.soft.hair, skullAt.elements, dt, u.uHair.value, wx, wz);
    if (b.soft.hem) {
      swing(b.soft.hem, actor.frame.matrixWorld.elements, dt, u.uHem.value, wx * 0.6, wz * 0.6);
      // cloth can lift away from the legs but not sink into them
      const h = u.uHem.value; for (let i = 0; i < 2; i++) { const v = h[i * 3], push = Math.hypot(v.x, v.z) * 0.6; h[i * 3 + 1].x += push; h[i * 3 + 2].z += push; }
    }
  }

  /* ----------------------------------------------------- one frame of motion */

  const newMotion = (obj) => ({
    first: true, phase: obj.userData.id ?? 0, t: (obj.userData.id ?? 0) * 3.7, w: 0, run: 0, speed: 0, vel: V3(), acc: 0, spin: 0, last: null, yaw: 0, side: 0, back: 1, shift: 0, shiftTo: 0.6, shiftAt: 0,
    spine: V3(), hips: V3(), tilt: V3(), lift: 0, arm: [Q(), Q(), Q(), Q()], hand: [Q(), Q()], pose: 0, poseAt: 0, beat: 0, beatAt: 0, react: null, step: 0,
  });
  const t1 = V3(), t2 = V3(), dirs = [V3(), V3()], eu = new THREE.Euler(0, 0, 0, 'YXZ'), qa = Q(), qb = Q(), qc = Q(), pelvisQ = Q(), chestQ = Q();
  const yawOf = (q) => eu.setFromQuaternion(q, 'YXZ').y;
  const aim = (d, side, out) => out.set(d[0] * side, d[1], d[2]).normalize();
  const turnX = (a, out) => out.setFromAxisAngle(X, a);

  const walkR = { hip: 0, knee: 0, foot: 0 }, walkL = { hip: 0, knee: 0, foot: 0 }, bend3 = V3(), heading = Q(), home = Q(), turnA = Q(), turnB = Q();
  const nearTo = (p, c, w) => { let d = Math.abs(p - c); if (d > PI) d = TAU - d; return Math.exp(-(d * d) / (w * w)); };
  function gait(ph, m, out) {                                   // hip, knee and foot angles for one leg, phase 0 = heel strike
    const A = Math.min(0.68, Math.asin(clamp(m.stride / 4 / 0.8, 0, 0.9))) * m.stepIn, p = ((ph % TAU) + TAU) % TAU;
    const lift = 0.35 + 0.65 * clamp(m.speed / 1.1, 0, 1);
    out.hip = A * Math.cos(p) + 0.05 + 0.22 * m.run * nearTo(p, 1.6 * PI, 0.9);
    out.knee = 0.07 + (0.13 + 0.3 * m.run) * nearTo(p, 0.32 * PI, 0.55) + (1.0 + 0.65 * m.run) * lift * nearTo(p, 1.43 * PI, 0.95);
    out.foot = (0.3 - 0.25 * m.run) * nearTo(p, 0, 0.42) - (0.62 + 0.2 * m.run) * lift * nearTo(p, 1.12 * PI, 0.6) + 0.1 * nearTo(p, 1.75 * PI, 0.6);
    return out;
  }
  const legDrop = (g) => { const c = Math.cos(g.foot), s = Math.sin(g.foot), d = Math.max(-1, 0.092 * c + 0.052 * s, 0.092 * c - 0.1 * s, 0.082 * c - 0.16 * s); return TH * Math.cos(g.hip) + SH * Math.cos(g.hip - g.knee) + d; };

  function pose(obj, actor, person, rig, { dt, live: alive, posing, animating, seated }) {
    const b = ensure(obj, actor), m = b.motion, { bones } = b, me = personaOf(obj), S = STYLE[me.up], unit = Math.abs(actor.root.matrix.elements[5]) || 1;
    const drive = app.sit.drives.get(obj), fixed = posing || animating || seated || !!drive?.full || ((!!person.rig || (person.pose ?? 'stand') !== 'stand') && !drive?.upper), gesture = drive?.key ?? '', crisp = !!drive?.full || !!drive?.upper;
    const step = clamp(dt, 1e-4, 0.05);
    m.t += step;
    // how fast they are really going
    const yaw = yawOf(obj.quaternion);
    if (!m.last) { m.last = obj.position.clone(); m.yaw = yaw; }
    t1.copy(obj.position).sub(m.last).setY(0);
    const dragged = app.gestureType?.() && app.gestureType() !== 'view';
    if (t1.length() > unit * 0.9 || dragged || fixed) t1.set(0, 0, 0);
    let spin = Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw)) / step;
    if (dragged || Math.abs(spin) > 14) spin = 0;
    m.last.copy(obj.position); m.yaw = yaw;
    const gone = t1.length() / unit, before = m.speed;
    m.vel.lerp(t1.divideScalar(unit * step), ease(14, step));
    m.speed = m.vel.length();
    m.acc = lerp(m.acc, clamp((m.speed - before) / step, -6, 6), ease(5, step));
    m.spin = lerp(m.spin, spin, ease(9, step));
    const forward = m.vel.x * Math.sin(yaw) + m.vel.z * Math.cos(yaw), across = m.vel.x * Math.cos(yaw) - m.vel.z * Math.sin(yaw);
    const moving = m.speed > 0.06 && !fixed, turning = !moving && !fixed && Math.abs(m.spin) > 0.5;
    if (moving) { m.back = forward < -0.25 * m.speed ? -1 : 1; m.side = lerp(m.side, Math.atan2(across * m.back, Math.max(Math.abs(forward), 1e-3)), ease(10, step)); }
    m.w = lerp(m.w, moving ? 1 : turning ? 0.75 : 0, ease(moving || turning ? 9 : 6, step));
    m.run = lerp(m.run, smooth(1.9, 2.9, m.speed), ease(6, step));
    m.stride = clamp(0.5 + 0.62 * m.speed, 0.5, 2.35);
    m.stepIn = moving || m.speed > 0.06 ? 1 : 0.25;
    const was = m.phase;
    m.phase += moving ? (m.back * gone / m.stride) * TAU : turning ? Math.min(Math.abs(m.spin), 4) * step * 1.7 : 0;
    // standing still again: glide on to the nearest moment with both feet down
    if (!moving && !turning && m.w > 0.02) m.phase += Math.sin(m.phase * 2) * -step * 5;
    if (Math.floor(was / PI) !== Math.floor(m.phase / PI) && m.w > 0.4) footfall(obj, m, unit);
    const ph = m.phase, w = m.w, c = Math.cos(ph), s = Math.sin(ph);

    // weight moves from foot to foot, never on a fixed beat
    if (m.t > m.shiftAt) { m.shiftTo = Math.abs(m.shift) > 0.4 && Math.random() < 0.3 ? 0 : -Math.sign(m.shift || 1) * rand(0.6, 1); m.shiftAt = m.t + rand(3.5, 8); }
    m.shift = lerp(m.shift, alive && !fixed ? m.shiftTo : 0, ease(1.5, step));
    const still = 1 - w, breath = alive ? Math.sin(m.t * 1.65) : 0;
    const talking = app.humans?.isTalking?.(obj), react = m.react && m.t < m.react.until ? m.react : null;

    /* hips */
    const gR = gait(ph, m, walkR), gL = gait(ph + PI, m, walkL);
    const lift = Math.max(legDrop(gR), legDrop(gL)) - (TH + SH + 0.092) + m.run * 0.05 * Math.sin(ph * 2 - 0.6) ** 2;
    m.hips.set(w * 0.024 * S.sway * s + still * 0.03 * S.sway * m.shift, w * lift - still * 0.008 * Math.abs(m.shift), 0);
    m.tilt.set(0.03 * w + 0.1 * m.run, -0.1 * S.sway * c * w, (-0.045 * S.sway * s * w) - 0.05 * S.sway * m.shift * still);
    if (fixed) { m.hips.set(0, drive?.hop ?? 0, 0); m.tilt.set(0, 0, 0); }
    pelvisQ.setFromEuler(eu.set(m.tilt.x, m.tilt.y, m.tilt.z, 'YXZ'));
    bones[B.pelvis].position.copy(BODY.hip).add(m.hips);
    bones[B.pelvis].quaternion.copy(pelvisQ);

    /* spine: leans into speed and turns, twists against the hips, and settles a moment late */
    const lean = fixed ? 0 : S.lean + w * (0.045 + 0.17 * m.run) * m.back + clamp(m.acc * 0.022, -0.12, 0.12);
    t2.set(lean + (react?.type === 'bump' ? -0.13 * bell(m.t - react.from - 0.18, 0, 0.3, 1) : 0) + (react?.type === 'greet' && me.up === 'presidential' ? 0.2 * bell(m.t - react.from - 0.6, 0, 0.35, 1) : 0),
      fixed ? 0 : w * 0.15 * c * (1 + m.run * 0.5) + (react?.type === 'bump' ? 0.3 * bell(m.t - react.from - 0.2, 0, 0.35, 1) : 0),
      fixed ? 0 : w * 0.03 * S.roll * s - clamp(m.spin * m.speed * 0.035, -0.14, 0.14) + still * 0.05 * S.sway * m.shift);
    if (talking && !fixed) { t2.x += 0.022 * S.beat * Math.sin(m.t * 5.1); t2.y += 0.05 * S.beat * Math.sin(m.t * 1.9); }
    m.spine.lerp(t2, m.first ? 1 : ease(10, step));
    chestQ.copy(actor.chest.quaternion).multiply(qa.setFromEuler(eu.set(m.spine.x + breath * 0.008, m.spine.y, m.spine.z, 'YXZ')));
    actor.chest.position.copy(BODY.hip).add(m.hips);
    actor.chest.quaternion.copy(chestQ);
    bones[B.chest].position.copy(actor.chest.position);
    bones[B.chest].quaternion.copy(chestQ);
    bones[B.chest].scale.copy(actor.chest.scale);
    // the head stays level and lets the body move under it
    actor.head.quaternion.premultiply(qa.setFromEuler(eu.set(-m.spine.x * 0.75, -m.spine.y * 0.85, -m.spine.z * 0.8, 'YXZ')));

    /* legs */
    for (let side = 1; side >= -1; side -= 2) {
      const right = side === 1, th = right ? B.thR : B.thL, sh = right ? B.shR : B.shL, ft = right ? B.ftR : B.ftL, g = right ? gR : gL, given = right ? rig.legR : rig.legL, foot = qc;
      if (fixed) { aim(given[0], side, dirs[0]); aim(given[1], side, dirs[1]); foot.identity(); } else {
        const from = t1.set(HX * side, 0, 0).applyQuaternion(pelvisQ).add(BODY.hip).add(m.hips), to = t2.set(side * (HX + S.spread + 0.008), AN, side * 0.022 * (me.up === 'presidential' ? 0.3 : 1));
        reach(from, to, TH, SH, bend3.set(side * 0.12, 0, 1), dirs);
        foot.setFromAxisAngle(Y, side * 0.17);
      }
      qa.setFromUnitVectors(DOWN, dirs[0]);
      qb.setFromUnitVectors(dirs[0], dirs[1]).multiply(qa);
      if (w > 0.001 && !fixed) {
        heading.setFromAxisAngle(Y, m.side); home.copy(heading).invert().multiply(turnB.setFromAxisAngle(Y, side * 0.07));
        qa.slerp(turnA.copy(heading).multiply(turnX(-g.hip, turnB)).multiply(home), w);
        qb.slerp(turnA.copy(heading).multiply(turnX(g.knee - g.hip, turnB)).multiply(home), w);
        foot.slerp(turnA.copy(heading).multiply(turnX(-g.foot, turnB)).multiply(home), w);
      }
      bones[th].quaternion.copy(pelvisQ).invert().multiply(qa);
      bones[sh].quaternion.copy(qa).invert().multiply(qb);
      bones[ft].quaternion.copy(qb).invert().multiply(foot);
    }

    /* arms: a gesture, a resting way to stand, or a swing that trails the legs */
    if (m.t > m.poseAt) { m.pose = Math.floor(Math.random() * IDLE[me.up].length); m.poseAt = m.t + rand(7, 15); }
    if (m.t > m.beatAt) { m.beat = Math.floor(Math.random() * TALK[me.up].length); m.beatAt = m.t + rand(0.75, 1.6); }
    const plain = !fixed && (!gesture || /^(walk|talk|listen|player)/.test(gesture));
    const shape = react && !fixed ? REACT[react.type][me.up] : !plain ? null : talking ? TALK[me.up][m.beat % TALK[me.up].length] : alive && gesture !== 'player' ? IDLE[me.up][m.pose % IDLE[me.up].length] : REST_ARMS;
    const free = react ? 0 : talking ? w * 0.45 : plain ? w : 0;
    for (let side = 1; side >= -1; side -= 2) {
      const right = side === 1, ua = right ? B.uaR : B.uaL, fa = right ? B.faR : B.faL, ha = right ? B.haR : B.haL, k = right ? 0 : 1, off = right ? PI : 0, to = shape ? shape[k] : right ? rig.armR : rig.armL;
      aim(to[0], side, dirs[0]); aim(to[1], side, dirs[1]);
      if (react?.type === 'greet' && me.up === 'local' && side === 1) dirs[1].applyAxisAngle(Z, 0.35 * Math.sin(m.t * 11));
      if (talking && plain) dirs[1].y += 0.12 * S.beat * Math.sin(m.t * 6.3 + k);
      dirs[1].normalize();
      qa.setFromUnitVectors(DOWN, dirs[0]);
      qb.setFromUnitVectors(dirs[0], dirs[1]).multiply(qa);
      if (free > 0.001) {
        const swing = Math.cos(ph + off - 0.12), amp = (0.42 * Math.min(1, m.stride / 1.3) + 0.35 * m.run) * S.arm * (m.stepIn < 1 ? 0.2 : 1), a = amp * swing + 0.03, bend = lerp(0.3 + 0.2 * Math.max(0, swing), 1.5, m.run);
        qa.slerp(turnA.setFromAxisAngle(Z, side * (0.1 + 0.03 * (me.up === 'street' ? 1 : 0))).multiply(turnX(-a, turnB)), free);
        qb.slerp(turnA.setFromAxisAngle(Z, side * -0.02).multiply(turnX(-(a + bend), turnB)).multiply(turnB.setFromAxisAngle(Y, side * -0.25)), free);
      }
      const now = m.first || posing || crisp ? 1 : 0, U = m.arm[k * 2], F = m.arm[k * 2 + 1], H = m.hand[k];
      U.slerp(qa, now || ease(lerp(8, 16, free), step)); F.slerp(qb, now || ease(lerp(7, 12, free), step)); H.slerp(F, now || ease(11, step));
      bones[ua].quaternion.copy(U);
      bones[fa].quaternion.copy(U).invert().multiply(F);
      bones[ha].quaternion.copy(F).invert().multiply(H);
    }
    m.first = false;
  }

  // one small sample of each shader a person needs, so adding the first one does not stall (frame-loop.js)
  app.warmHooks?.push(() => {
    const mat = material({ ...defaultPerson('adult') }), bend = material({ ...defaultPerson('adult') }), dot = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aSoft', 2], ['skinWeight', 4]]) dot.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3), size));
    dot.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(12), 4));
    const body = new THREE.SkinnedMesh(dot, bend), bone = new THREE.Bone(); body.bind(new THREE.Skeleton([bone]));
    const list = [body, new THREE.Mesh(dot, mat)], hair = growHair(buildHead({ ...defaultPerson('adult'), hair: 'short' }, [0.5, 0.5, 0.5, 0.5]), { hair: 'buzz', hairColor: defaultPerson('adult').hairColor }, HEAD, false);
    for (const by of new Set(['uHairBend(mvPosition.xyz, along * along * 0.8)', ...Object.values(HAIR_BY)])) if (hair?.cap) list.push(hairMesh(hair.cap, hairMaterial('#333333', { head: HAIR_BEND, bend: by, uniforms: { uHair: mat.userData.wiggle.uHair } })));
    list.forEach((m) => { m.receiveShadow = m.castShadow = true; });
    return list;
  });

  app.livingBody = {
    pose, strip, settle,
    // where the face goes, for humans-pro.js (in half head heights)
    face: { center: V3(0, BODY.neck.y + HEAD.y, 0), hs: HEAD.r, eyeX: 0.3, eyeY: 0.055, eyeZ: 0.692, eye: 0.138, browZ: 0.822 },
    react(obj, type, seconds) { const m = live.get(app.sit.actors.get(obj))?.motion; if (m) m.react = { type, from: m.t, until: m.t + seconds }; },
    motion: (obj) => live.get(app.sit.actors.get(obj))?.motion ?? null,
    parts: (obj) => live.get(app.sit.actors.get(obj)) ?? null,      // the meshes themselves, for the Workshop
    bones: (obj) => { const b = live.get(app.sit.actors.get(obj)); return b && { bones: b.bones, head: app.sit.actors.get(obj).head, triangles: [b.body, b.head, b.tail].reduce((s, m) => s + (m ? m.geometry.index.count / 3 : 0), 0) }; },
  };

  /* ================================================== sound, voice, subtitles */

  let sound = null, muted = localStorage.getItem('techsparxVoices') === 'off', voices = [];
  function unlock() {                                      // browsers only allow sound after a click or a key
    if (sound) { if (sound.ctx.state === 'suspended') sound.ctx.resume().catch(() => {}); return; }
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (Context) sound = city(new Context());
      sound?.ctx.resume?.().catch(() => {});
    } catch (error) { console.warn('humans-living: no city sound', error); }
    try { voices = window.speechSynthesis?.getVoices() ?? []; window.speechSynthesis?.addEventListener?.('voiceschanged', () => { voices = window.speechSynthesis.getVoices(); }); } catch { /* no voices here: subtitles still show */ }
  }
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });

  // The city, made in code: traffic on three sides, birds and the odd horn, all placed around you.
  function city(ctx) {
    const master = ctx.createGain(), wall = ctx.createBiquadFilter(), noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = noise.getChannelData(0);
    let low = 0;
    for (let i = 0; i < d.length; i++) { low = low * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = low * 6 * Math.min(1, i / 4000, (d.length - i) / 4000); }
    master.gain.value = 0;
    wall.type = 'lowpass'; wall.frequency.value = 9000;
    wall.connect(master).connect(ctx.destination);
    const place = (x, y, z, ref = 6) => { const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; p.connect(wall); return p; };
    [[-26, 1, 6, 0.13, 0.8], [24, 1, -14, 0.09, 1.1], [3, 1, 30, 0.07, 0.95]].forEach(([x, y, z, rate, tone]) => {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      src.buffer = noise; src.loop = true; src.playbackRate.value = tone; f.type = 'lowpass'; f.frequency.value = 420 * tone; g.gain.value = 0.55; lfo.frequency.value = rate; depth.gain.value = 0.3;
      lfo.connect(depth).connect(g.gain); src.connect(f).connect(g).connect(place(x, y, z, 14)); src.start(); lfo.start();
    });
    const tone = (at, list, type, loud) => { const g = ctx.createGain(), p = place(...at); g.gain.value = 0; g.connect(p); let end = 0; for (const [t, len, f0, f1] of list) { const o = ctx.createOscillator(), t0 = ctx.currentTime + t; o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + len); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(loud, t0 + len * 0.2); g.gain.linearRampToValueAtTime(0, t0 + len); o.connect(g); o.start(t0); o.stop(t0 + len); end = Math.max(end, t + len); } setTimeout(() => p.disconnect(), end * 1000 + 300); };
    return {
      ctx, master, wall,
      bird: () => { const f = rand(2600, 4200); tone([rand(-14, 14), rand(5, 9), rand(-14, 14)], Array.from({ length: 3 + Math.floor(Math.random() * 3) }, (_, i) => [i * 0.13, 0.09, f * rand(0.9, 1.1), f * rand(1.1, 1.4)]), 'sine', 0.12); },
      horn: () => tone([rand(-30, 30), 1, rand(-30, 30)], [[0, 0.28, 392, 390], [0, 0.28, 494, 492]], 'triangle', 0.35),
      step(at, loud) {
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = place(at.x, at.y, at.z, 1.4), t = ctx.currentTime;
        src.buffer = noise; src.playbackRate.value = rand(1.7, 2.3); f.type = 'bandpass'; f.frequency.value = rand(170, 330); f.Q.value = 0.8;
        g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
        src.connect(f).connect(g).connect(p); src.start(t, rand(0.2, 2), 0.16); setTimeout(() => p.disconnect(), 400);
      },
    };
  }
  function footfall(obj, m, unit) {
    if (!sound || muted || !app.walking || sound.ctx.state !== 'running' || obj.position.distanceTo(camera.position) > 14) return;
    sound.step(t2.copy(obj.position).setY(obj.position.y - 0.85 * unit), clamp(0.35 + m.speed * 0.22, 0.3, 1.1) * (obj === you?.obj ? 0.8 : 1));
  }

  const subs = document.createElement('div');
  subs.id = 'cinemaSubs';
  subs.setAttribute('role', 'status');
  subs.setAttribute('aria-live', 'polite');
  $('#stage').append(subs);
  const HUD = ['#toolOptions', '#actionPill', '.bl-bar', '#hint', '#playPrompt', '#motionBar', '#handPanel'];
  // sit just above whatever controls are showing at the bottom right now
  function clearHud() {
    const box = $('#stage').getBoundingClientRect(), x0 = box.left + box.width * 0.2, x1 = box.right - box.width * 0.2;
    let bottom = 26;
    for (const q of HUD) for (const el of $('#stage').querySelectorAll(q)) {
      const r = el.getBoundingClientRect(), style = getComputedStyle(el);
      if (!r.width || !r.height || el.hidden || style.visibility === 'hidden' || +style.opacity < 0.05 || r.top < box.top + box.height * 0.5 || r.right < x0 || r.left > x1) continue;
      bottom = Math.max(bottom, box.bottom - r.top + 12);
    }
    subs.style.bottom = `${Math.round(bottom)}px`;
  }
  let line = null;                                          // what is being said now
  function subtitle(name, text) {
    const p = document.createElement('p');
    p.append(Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('span'), { textContent: text }));
    subs.replaceChildren(p);                                // one line at a time, so lines never pile up
    clearHud();
    requestAnimationFrame(() => p.classList.add('on'));
    return () => { p.classList.remove('on'); setTimeout(() => p.remove(), 380); };
  }
  function voiceFor(accent, who = 0) {
    const same = (v) => v.lang?.replace('_', '-').toLowerCase() === accent.toLowerCase();
    const all = voices.filter(same), here = all.filter((v) => v.localService), from = here.length ? here : all;
    if (from.length) return from[who % from.length];            // people with the same accent do not all share one voice
    return voices.find((v) => same(v) && v.localService) ?? voices.find(same) ?? voices.find((v) => v.lang?.startsWith('en') && v.localService) ?? null;
  }
  // Someone says something. Resolves true once they have finished, false if they were cut off or could not start.
  function say(obj, text, { urgent = false, aloud = true } = {}) {
    if (line) { if (!urgent) return Promise.resolve(false); line.stop(false); }
    const me = personaOf(obj), up = UPBRINGINGS[me.up], words = text.split(/\s+/).length;
    return new Promise((done) => {
      const hide = subtitle(me.name, text), mine = { obj };
      let timer = 0, over = false;
      const stop = (finished) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        hide();
        app.humans?.setTalking(obj, false);
        if (line === mine) line = null;
        if (!finished) try { window.speechSynthesis?.cancel(); } catch { /* nothing was speaking */ }
        done(finished);
      };
      mine.stop = stop;
      line = mine;
      app.humans?.setTalking(obj, true);
      let wait = 900 + words * 360;
      if (aloud && !muted && window.speechSynthesis && window.SpeechSynthesisUtterance) try {
        const u = new SpeechSynthesisUtterance(text), child = PEOPLE[obj.userData.person.kind]?.bigHead ? 0.28 : 0, far = obj === you?.obj ? 0 : obj.position.distanceTo(camera.position);
        u.lang = me.accent; u.voice = voiceFor(me.accent, obj.userData.id ?? 0);
        const tone = VOICES[me.voice] ?? VOICES.natural;
        u.pitch = clamp((up.pitch + child + ((me.face?.[0] ?? 0.5) - 0.5) * 0.35) * tone.pitch, 0.3, 1.8); u.rate = up.rate * tone.rate; u.volume = clamp((1.15 - far / 12) * (tone.volume ?? 1), 0.12, 1);
        u.onend = () => { if (!over) { clearTimeout(timer); timer = setTimeout(() => stop(true), 350); } };
        mine.u = u;                                           // keep hold of it: some browsers forget a line nobody holds
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
        if (voices.length) wait = wait * 1.5 + 1500;          // the voice's own ending comes first; this is only a safety net
      } catch { /* the subtitle is enough */ }
      timer = setTimeout(() => stop(true), wait);
    });
  }
  app.cinema = { say, get busy() { return !!line; }, stop: () => line?.stop(false) };

  const fresh = new Map();                                  // no line twice in a row
  const lineFor = (topic, up) => { const list = SAY[topic][up], key = topic + up; let i = Math.floor(Math.random() * list.length); if (i === fresh.get(key)) i = (i + 1) % list.length; fresh.set(key, i); return list[i]; };
  // two people chatting (npc-ai.js): you hear about it only when you are close enough
  function chat(obj) {
    if (line || state.presenting || document.hidden || camera.position.distanceTo(obj.position) > (app.walking ? 9 : 14)) return;
    say(obj, app.society.line(obj, 'chat') ?? lineFor('chat', personaOf(obj).up), { aloud: app.walking });
  }

  /* ---------------------------------------------- noticing you close by */

  const nerves = new WeakMap();
  const headAt = (o) => t2.copy(o.position).setY(app.worldBox(o).max.y - 0.12).clone();
  function answer(npc, type, at) {
    const up = personaOf(npc).up, eyes = you ? headAt(you.obj) : camera.position.clone();
    app.livingBody.react(npc, type, type === 'bump' ? 2 : 1.9);
    app.humans?.react?.(npc, type === 'bump' ? 'surprised' : 'happy', eyes, 3);
    app.npc?.hold?.(npc, { seconds: 3.4, face: at, look: eyes });
    if (type === 'bump') app.society.witness(npc, eyes);
    say(npc, app.society.line(npc, type) ?? lineFor(type, up), { urgent: type === 'bump' });
  }
  function notice(at, r) {                                    // at: where you stand
    const now = performance.now() / 1000;
    for (const o of world.children) {
      if (!isPerson(o) || o === you?.obj || !o.visible || o.userData.hole) continue;
      const box = app.worldBox(o), n = nerves.get(o) ?? { bump: -99, greet: -99, was: 99 };
      nerves.set(o, n);
      if (at.y > box.max.y || at.y + 1.8 < box.min.y) continue;
      const d = Math.hypot(o.position.x - at.x, o.position.z - at.z), touch = r + 0.27;
      if (d < touch + 0.05 && now - n.bump > 4) { n.bump = n.greet = now; answer(o, 'bump', at); } else if (d < 1.6 && n.was >= 1.6 && now - n.greet > 14 && !line && !talk) { n.greet = now; answer(o, 'greet', at); }
      n.was = d;
    }
  }

  /* ================================================== stepping into someone */

  // Other files join in here (play-kit.js, workshop-lab.js, npc-quests.js): each hook gets the player.
  const hooks = app.playHooks = { enter: [], leave: [], frame: [], key: [], press: [], talk: [] };
  let you = null, talk = null;
  const held = new Set(), KEYS = { w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r', shift: 'run' };
  const hud = document.createElement('div');
  hud.id = 'playHud';
  hud.hidden = true;
  hud.innerHTML = '<div id="playName"></div><button type="button" class="btn" id="playSound"></button><button type="button" class="btn" id="playExit">Stop playing <kbd>Esc</kbd></button>';
  const prompt = document.createElement('div');
  prompt.id = 'playPrompt';
  prompt.hidden = true;
  $('#stage').append(hud, prompt);
  const label = () => { $('#playSound').textContent = muted ? 'Sound off' : 'Sound on'; $('#playSound').setAttribute('aria-pressed', String(!muted)); };
  function setMuted(v) { muted = v; localStorage.setItem('techsparxVoices', v ? 'off' : 'on'); if (v) try { window.speechSynthesis?.cancel(); } catch { /* none */ } label(); }
  label();
  $('#playSound').addEventListener('click', () => setMuted(!muted));
  $('#playExit').addEventListener('click', () => leave());

  function enter(obj) {
    if (you || !isPerson(obj)) return;
    if (app.walking) app.dive.leave();
    if (app.isBusy() || obj.userData.hole || app.blueprint?.on || state.presenting) { app.toast('Finish what you are doing first, then play as them.'); return; }
    if (app.collab?.connected?.() && app.collab.room?.()) { app.toast('Playing as a character is off while the project is shared live.'); return; }
    unlock();
    if (app.editMode?.active) app.editMode.toggle();
    app.pushUndo();
    if (obj.userData.person.seat) app.sit.standUp(obj);
    const p = obj.userData.person;
    if (p.rig || (p.pose ?? 'stand') !== 'stand') { const { rig: _, ...rest } = p; app.sit.rebuild(obj, { ...rest, pose: 'stand' }); }
    if (obj.userData.supportId) app.attach(obj, null);
    app.npc?.stop?.(obj);
    app.setRotation(obj, Q().setFromAxisAngle(Y, yawOf(obj.quaternion)));
    app.select(null);
    const box = app.worldBox(obj), tall = box.max.y - box.min.y, feet = box.min.y;
    you = {
      obj, tall, feet, off: obj.position.y - feet, eye: Math.min(1.7, tall * 0.945), r: clamp(tall * 0.14, 0.12, 0.3), yaw: yawOf(obj.quaternion) + PI, body: yawOf(obj.quaternion), pitch: 0, v: V3(), fall: 0, bob: 0, start: obj.position.clone(), kicked: false, locked: false,
      saved: { position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: controls.target.clone(), fov: camera.fov, near: camera.near, enabled: controls.enabled, rotate: controls.enableRotate, pan: controls.enablePan, zoom: controls.enableZoom },
    };
    controls.enabled = controls.enableRotate = controls.enablePan = controls.enableZoom = false;
    camera.fov = 68; camera.near = 0.05;
    camera.updateProjectionMatrix();
    app.possessed = obj;
    app.walking = true;
    document.body.classList.add('walking', 'possessing');
    $('#crosshair').hidden = false;
    hud.hidden = false;
    const me = personaOf(obj);
    $('#playName').replaceChildren(Object.assign(document.createElement('b'), { textContent: me.name }), Object.assign(document.createElement('span'), { textContent: `${me.role ? `${me.role} · ` : ''}${STATUS[me.status].name} · ${UPBRINGINGS[me.up].name} · ${ACCENTS[me.accent]} accent` }));
    grab();
    app.toast('W A S D to walk, Shift to run, Space to jump, mouse to look, E to talk, 1 2 3 or click to attack, 4 for a combo. Esc to stop.');
    hooks.enter.forEach((h) => h(you));
  }
  function grab() {                                         // catch the mouse; if the browser says no, dragging looks around instead
    try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag to look */ }
  }
  function headShown(on) { const a = you && app.sit.actors.get(you.obj); if (a) a.head.visible = on; }
  function leave() {
    if (!you) return;
    headShown(true);
    const { obj, saved, start } = you, was = you;
    you = null;
    app.possessed = null;
    app.walking = false;
    held.clear();
    talk = null;
    app.cinema.stop();
    hooks.leave.forEach((h) => h(was));
    app.sit.drives.delete(obj);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    camera.fov = saved.fov; camera.near = saved.near;
    camera.updateProjectionMatrix();
    camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion);
    controls.target.copy(saved.target);
    [controls.enabled, controls.enableRotate, controls.enablePan, controls.enableZoom] = [saved.enabled, saved.rotate, saved.pan, saved.zoom];
    controls.update();
    document.body.classList.remove('walking', 'possessing');
    $('#crosshair').hidden = hud.hidden = prompt.hidden = true;
    if (obj.parent === world && (was.kicked || obj.position.distanceTo(start) > 0.01)) app.revision++;
    app.npc?.settle?.(obj);
    app.refreshInspector();
  }
  Object.assign(app, { possess: enter, unpossess: leave });
  app.closers.push(leave);

  document.addEventListener('pointerlockchange', () => {
    if (!you) return;
    if (document.pointerLockElement === canvas) { you.locked = true; return; }
    if (you.locked && document.hasFocus()) leave();          // Esc lets go of the mouse, and of the character
    else if (you) you.locked = false;
  });
  let look = null;
  const turn = (dx, dy, k) => { you.yaw -= dx * k; you.pitch = clamp(you.pitch - dy * k, -1.35, 1.35); };
  window.addEventListener('pointerdown', (e) => {
    if (!you || e.target !== canvas) return;
    e.stopPropagation(); e.preventDefault();
    if (e.button === 0 && (you.locked || e.pointerType !== 'mouse')) hooks.press.forEach((h) => h(you));
    if (document.pointerLockElement !== canvas) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; if (e.pointerType === 'mouse') grab(); }
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!you) return;
    if (document.pointerLockElement === canvas) turn(clamp(e.movementX, -160, 160), clamp(e.movementY, -160, 160), 0.0022);
    else if (look?.id === e.pointerId) { turn(e.clientX - look.x, e.clientY - look.y, 0.0045); look.x = e.clientX; look.y = e.clientY; }
  }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { look = null; }, true);
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('keyup', (e) => { held.delete(KEYS[e.key.toLowerCase()]); }, true);
  window.addEventListener('keydown', (e) => {
    if (e.target.matches?.('input, select, textarea, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (!you) {
      if (key !== 'p' || e.repeat || app.walking || state.presenting || app.editMode?.active || [...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
      const who = isPerson(state.selected) ? state.selected : world.children.filter((o) => isPerson(o) && o.visible && !o.userData.hole).sort((a, b) => a.position.distanceTo(controls.target) - b.position.distanceTo(controls.target))[0];
      if (!who) { app.toast('Add a person first, then press P to play as them.'); return; }
      e.preventDefault(); e.stopPropagation();
      enter(who);
      return;
    }
    if (key === 'escape') { e.preventDefault(); e.stopPropagation(); leave(); return; }
    if (key === 'tab') return;
    e.preventDefault(); e.stopPropagation();                // building shortcuts rest while you are someone
    if (KEYS[key]) held.add(KEYS[key]);
    else if (e.repeat) return;
    else if (hooks.key.some((h) => h(key, you))) return;
    else if (key === ' ') { if (!you.air) { you.air = true; you.fall = -3.6; } }
    else if (key === 'e') { const near = partner(); if (!near || !hooks.talk.some((h) => h(near, you))) converse(); }
    else if (ACT_KEYS[key]) converse(ACT_KEYS[key]);
    else if (key === 'm') setMuted(!muted);
    else if (key === 'p') leave();
  }, true);

  // The person you are most nearly facing, close enough to talk to.
  function partner() {
    let best = null, score = 0.35;
    for (const o of world.children) {
      if (!isPerson(o) || o.userData.target || o === you.obj || !o.visible || o.userData.hole) continue;
      const dx = o.position.x - you.obj.position.x, dz = o.position.z - you.obj.position.z, d = Math.hypot(dx, dz);
      if (d > 2.5 || Math.abs(o.position.y - you.obj.position.y) > 1.2) continue;
      const s = (dx * -Math.sin(you.yaw) + dz * -Math.cos(you.yaw)) / Math.max(d, 0.01) - d * 0.12;
      if (s > score) { score = s; best = o; }
    }
    return best;
  }
  async function converse(kind = null) {
    const npc = partner();
    if (!npc && !talk) { const passer = app.openMap?.partner(you.obj.position, you.yaw); if (passer) await greetPasser(passer, kind); return; }
    if (!npc || talk) return;
    const social = kind && app.society.act(you.obj, npc, kind);
    const mine = talk = { npc }, me = you.obj, topic = pick(SAY.ask.filter((x) => x !== converse.last));
    if (!social) { converse.last = topic; app.society.change(npc, me, 0.04); }
    nerves.set(npc, { bump: performance.now() / 1000 - 3, greet: performance.now() / 1000, was: 0 });
    const face = () => { if (you) app.npc?.hold?.(npc, { seconds: 7, face: you.obj.position, look: headAt(you.obj) }); };
    face();
    const asked = await say(me, social ? social.ask : topic[personaOf(me).up], { urgent: true });
    if (asked && talk === mine && you && isPerson(npc)) { face(); if (social) { app.humans?.react?.(npc, social.good ? 'happy' : 'focused', headAt(me), 3); if (social.good) app.livingBody.react(npc, 'greet', 1.4); } await say(npc, social ? social.reply : topic.reply[personaOf(npc).up], { urgent: true }); }
    if (talk === mine) talk = null;
  }

  // Someone walking by on an open world map: they stop, turn to you and answer, then carry on.
  async function greetPasser(p, kind) {
    const npc = app.openMap.town.stand(p), me = you.obj, mine = talk = { npc }, topic = pick(SAY.ask.filter((x) => x !== converse.last)), up = p.persona.up, talked = kind && app.society.passer(me, npc, kind);
    if (!kind) converse.last = topic;
    p.talk = 30;
    const asked = await say(me, talked ? talked.ask : topic[personaOf(me).up], { urgent: true });
    if (asked && talk === mine && you) await say(npc, talked ? talked.reply : topic.reply[up], { urgent: true });
    p.talk = 0.5;
    if (talk === mine) talk = null;
  }

  const aimAt = V3(), wish = V3(), ray = new THREE.Raycaster(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
  function ground(x, z, y) {
    let g = app.living?.groundAt(x, z, y, 0.42) ?? 0;
    if (app.openMap && g < 0.001) g = app.openMap.groundAt(x, z, y + 0.42);      // hills, kerbs and piers of an open world map
    ray.set(aimAt.set(x, y + 0.42, z), DOWN);
    ray.far = 1.4;
    for (const o of world.children) {                        // slabs, ramps and steps built from ordinary shapes
      if (!o.visible || o.userData.hole || o.userData.person || o.userData.living || o.userData.socket || o.userData.ground || o === you.obj) continue;
      const hit = ray.intersectObject(o, false)[0];
      if (hit && hit.point.y > g) g = hit.point.y;
    }
    return g;
  }
  const small = (o) => { const u = o.userData, s = app.currentSize(o); return !u.fixture && !u.link && !u.mount && !u.part && !['wall', 'panel'].includes(u.kind) && Math.max(s.x, s.y, s.z) < 0.75 && !world.children.some((c) => c.userData.supportId === u.id); };

  function walk(dt) {
    if (!you) return;
    const { obj } = you;
    if (!isPerson(obj) || state.presenting) { leave(); return; }
    dt = Math.min(dt, 0.05);
    app.sit.drives.set(obj, app.actions?.drive(obj, you.v.length() > 0.3) ?? { rig: STANDING, key: 'player' });
    const f = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), s = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0), k = you.tall / 1.8, fast = held.has('run') && f > 0;
    wish.set(-Math.sin(you.yaw) * f + Math.cos(you.yaw) * s, 0, -Math.cos(you.yaw) * f - Math.sin(you.yaw) * s);
    if (wish.lengthSq()) wish.normalize().multiplyScalar((fast ? 3.7 : f < 0 ? 1.1 : 1.45) * k);
    if (you.boost > 0) { you.boost -= dt; wish.addScaledVector(you.push, clamp(you.boost * 2, 0, 1)); }      // a boost pad carries you
    you.v.lerp(wish, ease(wish.lengthSq() ? 8 : 11, dt));
    const at = obj.position, going = you.v.length();
    if (going > 0.01) {
      const from = at.clone(), parts = Math.ceil((going * dt) / (you.r * 0.5));
      for (let i = 0; i < parts; i++) {                       // small steps, so nobody passes through a thin wall
        at.x += (you.v.x * dt) / parts; at.z += (you.v.z * dt) / parts;
        const hit = app.living?.collide(at, you.feet, you.r, you.tall * 0.95, obj);
        if (hit && !hit.userData.living?.home && going > 0.8 && !app.physics?.moving(hit) && small(hit)) { if (app.physics?.kick(hit, you.v.x * 1.5, 1.2 + going * 0.25, you.v.z * 1.5, app.living.staticsNear(hit))) you.kicked = true; }
        app.openMap?.collide(at, you.feet, you.r, you.tall);
        for (const o of world.children) {                     // people are solid too
          if (!isPerson(o) || o === obj || o.userData.hole || !o.visible || Math.abs(o.position.y - at.y) > 1.2) continue;
          const dx = at.x - o.position.x, dz = at.z - o.position.z, d = Math.hypot(dx, dz), min = you.r + 0.25;
          if (d < min && d > 1e-4) { at.x = o.position.x + (dx / d) * min; at.z = o.position.z + (dz / d) * min; }
        }
      }
      if (app.openMap) app.openMap.keep(at, from); else { const edge = app.FLOOR_SIZE * 1.5; at.x = clamp(at.x, -edge, edge); at.z = clamp(at.z, -edge, edge); }
      // walking into a wall costs you your speed, sliding along it does not
      t1.copy(at).sub(from).setY(0).divideScalar(dt);
      if (t1.length() < going * 0.9) you.v.lerp(t1, 0.5);
      for (const o of world.children) if (o.userData.fixture?.type === 'door' && o.userData.fixture.open < 0.5 && Math.hypot(o.position.x - at.x, o.position.z - at.z) < 1.15 * k && Math.abs(o.position.y - at.y) < 2) app.toggleFixture(o, 1);
    }
    const g = ground(at.x, at.z, you.feet);
    if (you.air || you.fall < 0 || (you.feet > g + 0.03 && you.feet - g > 0.45)) {
      you.air = true; you.fall += 9.8 * dt; you.feet = Math.max(g, you.feet - you.fall * dt);
      if (you.fall > 0 && you.feet <= g + 0.001) { you.air = false; you.fall = 0; }
    } else { you.fall = 0; you.feet = lerp(you.feet, g, ease(16, dt)); }
    at.y = you.feet + you.off;
    // the body follows your eyes: at once when walking, after a while when you only look around
    const want = you.yaw + PI, diff = Math.atan2(Math.sin(want - you.body), Math.cos(want - you.body));
    you.turning = Math.abs(diff) > 0.85 || (you.turning && Math.abs(diff) > 0.08);
    if (going > 0.15 || you.turning) you.body += diff * ease(going > 0.15 ? 12 : 6, dt);
    app.setRotation(obj, qa.setFromAxisAngle(Y, you.body));
    obj.updateMatrixWorld();
    headShown(false);
    // the camera rides the hips' rise and fall
    const m = app.livingBody.motion(obj), bob = m ? m.hips.y * 0.75 * k : 0, sway = m ? Math.sin(m.phase) * 0.012 * m.w * k : 0;
    you.bob = lerp(you.bob, bob, ease(20, dt));
    const ahead = 0.17 * k;
    camera.position.set(at.x - Math.sin(you.yaw) * ahead + Math.cos(you.yaw) * sway, you.feet + you.eye + you.bob, at.z - Math.cos(you.yaw) * ahead - Math.sin(you.yaw) * sway);
    camera.quaternion.setFromEuler(eul.set(you.pitch, you.yaw, sway * -0.12, 'YXZ'));
    controls.target.set(-Math.sin(you.yaw), 0, -Math.cos(you.yaw)).multiplyScalar(3).add(camera.position);
    hooks.frame.forEach((h) => h(you, dt));
    if (!you) return;
    notice(t1.set(at.x, you.feet, at.z).clone(), you.r);
    const passer = !talk && !line && !partner() ? app.openMap?.partner({ x: at.x, z: at.z }, you.yaw) : null, near = talk || line ? null : partner() ?? (passer && app.openMap.town.stand(passer));
    prompt.hidden = !near;
    if (near && prompt.dataset.who !== String(near.userData.id)) { prompt.dataset.who = String(near.userData.id); prompt.replaceChildren(Object.assign(document.createElement('kbd'), { textContent: 'E' }), ` Talk to ${personaOf(near).name}`, ...Object.entries(ACT_KEYS).flatMap(([k, a]) => [Object.assign(document.createElement('kbd'), { textContent: k }), ` ${ACT_NAMES[a]}`])); }
  }
  const STANDING = { armR: RELAX, armL: RELAX, legR: [[0.04, -1, 0], [0.04, -1, 0]], legL: [[0.04, -1, 0], [0.04, -1, 0]], spine: [0, 0, 0], head: [0, 0] };
  app.frameHooks.unshift(walk);                              // before the bodies are drawn, so yours never lags behind your eyes

  let tick = 0, nextBird = 2, nextHorn = 12, indoors = false;
  const facing = V3();
  app.frameHooks.push((dt) => {
    if (app.walking && !you) notice(t1.copy(camera.position).setY(camera.position.y - 1.6).clone(), 0.24);     // Dive In counts as being there as well
    if (line && tick % 6 === 0) clearHud();
    if (++tick % 20 === 0 && app.walking) indoors = world.children.some((o) => { if (o.userData.living?.role !== 'ceiling') return false; const b = app.worldBox(o), c = camera.position; return c.x > b.min.x && c.x < b.max.x && c.z > b.min.z && c.z < b.max.z && b.min.y > c.y && b.min.y - c.y < 2.5; });
    if (!sound) return;
    const { ctx, master, wall } = sound, on = app.walking && !muted && !document.hidden;
    master.gain.setTargetAtTime(on ? (line ? 0.1 : 0.2) : 0, ctx.currentTime, 0.35);
    if (!on || ctx.state !== 'running') return;
    wall.frequency.setTargetAtTime(indoors ? 700 : 9000, ctx.currentTime, 0.25);
    const l = ctx.listener, c = camera.position;
    camera.getWorldDirection(facing);
    if (l.positionX) { l.positionX.value = c.x; l.positionY.value = c.y; l.positionZ.value = c.z; l.forwardX.value = facing.x; l.forwardY.value = facing.y; l.forwardZ.value = facing.z; } else { l.setPosition(c.x, c.y, c.z); l.setOrientation(facing.x, facing.y, facing.z, 0, 1, 0); }
    if ((nextBird -= dt) < 0) { nextBird = rand(3, 9); sound.bird(); }
    if ((nextHorn -= dt) < 0) { nextHorn = rand(18, 45); sound.horn(); }
  });

  /* ------------------------------------------------- upbringing and accent */

  const box = document.createElement('div');
  box.id = 'lifeBox';
  box.innerHTML = `<label class="picker" data-tip="Sets their wardrobe, posture and how they talk.">Upbringing <select id="upbringing"></select></label><label class="picker" data-tip="The voice they speak with.">Accent <select id="accent"></select></label><label class="picker" data-tip="What their life is like: it shapes their day, their walk and what they talk about.">Social status <select id="socialStatus"></select></label><label class="picker" data-tip="How they sound, on top of the accent.">Voice <select id="voiceStyle"></select></label>
    <button type="button" class="btn wide accent" id="playBtn" data-tip="See through their eyes and walk around. Key: P"><span>Play as Character</span></button>`;
  $('#personBox').prepend(box);
  for (const [v, u] of Object.entries(UPBRINGINGS)) $('#upbringing').append(new Option(u.name, v));
  for (const [v, n] of Object.entries(ACCENTS)) $('#accent').append(new Option(n, v));
  for (const [v, s] of Object.entries(STATUS)) $('#socialStatus').append(new Option(s.name, v));
  for (const [v, s] of Object.entries(VOICES)) $('#voiceStyle').append(new Option(s.name, v));
  for (const [id, key] of [['#socialStatus', 'status'], ['#voiceStyle', 'voice']]) $(id).addEventListener('change', (e) => {
    const obj = state.selected;
    e.target.blur();
    if (!isPerson(obj) || state.busy) return;
    app.pushUndo();
    obj.userData.person = { ...obj.userData.person, persona: { ...personaOf(obj), [key]: e.target.value } };
    app.revision++;
    say(obj, app.society.line(obj, 'chat') ?? lineFor('greet', personaOf(obj).up), { urgent: true });
  });
  $('#playBtn').addEventListener('click', () => enter(state.selected));
  $('#upbringing').addEventListener('change', (e) => {
    const obj = state.selected;
    e.target.blur();
    if (!isPerson(obj) || state.busy) return;
    const { paint: _, ...person } = obj.userData.person;
    app.pushUndo();
    app.sit.rebuild(obj, { ...person, ...wardrobe(person.kind, e.target.value), persona: { ...personaOf(obj), up: e.target.value } });
  });
  $('#accent').addEventListener('change', (e) => {
    const obj = state.selected;
    e.target.blur();
    if (!isPerson(obj) || state.busy) return;
    app.pushUndo();
    obj.userData.person = { ...obj.userData.person, persona: { ...personaOf(obj), accent: e.target.value } };
    app.revision++;
    say(obj, lineFor('greet', personaOf(obj).up), { urgent: true });
  });
  app.refreshHooks.push(() => {
    if (!isPerson(state.selected)) return;
    const me = personaOf(state.selected);
    $('#upbringing').value = me.up; $('#accent').value = me.accent; $('#socialStatus').value = me.status; $('#voiceStyle').value = me.voice;
  });
  app.commands?.push({ name: 'People: play as character', run: () => { const o = isPerson(state.selected) ? state.selected : world.children.find(isPerson); if (o) enter(o); else app.toast('Add a person first.'); } }, { name: 'People: voices and city sound on or off', run: () => { setMuted(!muted); app.toast(muted ? 'Voices and city sound are off' : 'Voices and city sound are on'); } });

  app.livingHumans = { overhear: (obj, text) => { if (!line && !state.presenting && camera.position.distanceTo(obj.position) < 12) say(obj, text, { aloud: app.walking }); }, chat, personaOf, say, enter, leave, get playing() { return you; }, get soundState() { return sound?.ctx.state ?? null; } };
  initSociety(app);
}

// A still figure for the library card.
function portrait(kind, material) {
  const o = { ...defaultPerson(kind) }, g = new THREE.Group(), r = HEAD.r, { head, tail } = buildHead(o, [0.5, 0.5, 0.5, 0.5]), up = new THREE.Group();
  g.add(new THREE.Mesh(buildBody(o), material), up);
  up.position.y = BODY.neck.y;
  up.add(new THREE.Mesh(head, material));
  if (tail) up.add(new THREE.Mesh(tail, material));
  const dot = (x, y, z, sx, sy, sz, color) => { const s = new Sculpt(false); s.add(new THREE.SphereGeometry(1, 14, 10).scale(sx * r, sy * r, sz * r).translate(x * r, HEAD.y + y * r, z * r), color); up.add(new THREE.Mesh(s.done(), material)); };
  for (const s of [-1, 1]) { dot(s * 0.32, 0.055, 0.735, 0.12, 0.075, 0.1, '#f4efe8'); dot(s * 0.32, 0.055, 0.81, 0.055, 0.06, 0.035, '#2a1a12'); dot(s * 0.33, 0.26, 0.83, 0.15, 0.025, 0.03, o.hairColor); }
  dot(0, -0.4, 0.885, 0.18, 0.045, 0.05, '#a8544e');
  return g;
}

window.TechSparxHumans = { init, portrait, newcomer, personaOf, UPBRINGINGS, ACCENTS, figure: (full, feat) => { fine = FINE[full.detail] ?? 1; try { return { body: buildBody(full), ...buildHead(full, feat) }; } finally { fine = 1; } }, parts: { Sculpt, buildHead, buildBody, face, HEAD, REST, B, HIP, TH, SH, SX, WR, BODY }, sizeOf: (person) => (PEOPLE[person.kind ?? 'adult'].size ?? 1) * (BUILDS[person.build]?.size ?? 1) };
