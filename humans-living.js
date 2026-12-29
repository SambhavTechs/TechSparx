// Living people: how everyone moves, speaks, and how you step into their shoes.
//
//   Bodies      twelve real, photo-textured people (human-cast.js), bent by 15 joints. Close up you see the full
//               body with a face that moves; further away a lighter copy of the same person.
//   Movement    worked out from how far and how fast someone really moves: heel strike, push-off, hips that
//               sway, a spine that counter-twists, arms and wrists that trail behind, weight that shifts.
//   Upbringing  Street / Hood Raised, Presidential / Diplomatic Estate Raised or Local City Resident. It sets
//               their posture and words. Accent is picked separately from it.
//   Speech      a spoken voice and cinema subtitles at the bottom of the screen. Nothing floats over heads.
//   Play        "Play as Character" or P: first person, W A S D, Shift, mouse look, E to talk, Esc to leave.
//
// The saved shape is one still copy of the same person (people.js), so cutting, exporting and printing work as ever.

import * as THREE from 'three';
import { BODY, defaultPerson } from './people.js';
import { ADULTS, CHILDREN, CAST, PARENTS, castOf, sizeOf, personOf, farLook, farDepth, fullBody, nearLook, shadowOf, hold, letGo } from './human-cast.js';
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

let deck = [];
const nextName = () => { if (!deck.length) deck = NAMES.map((n) => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); return deck.pop(); };   // nobody shares a name until all are used

// A new person: any of the cast, with every other trait rolled on its own. kind: one of the cast, or just 'adult' or 'child'.
let turn_ = Math.floor(Math.random() * ADULTS.length);
function newcomer(kind) {
  const up = pick(Object.keys(UPBRINGINGS)), id = CAST[kind] ? kind : kind === 'child' ? pick(CHILDREN) : kind === 'worker' ? 'sam' : kind === 'scientist' ? 'joy' : ADULTS[turn_++ % ADULTS.length];
  return {
    ...defaultPerson(id), tall: +rand(0.97, 1.03).toFixed(3),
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

/* ================================================================ joints */

const B = { pelvis: 0, chest: 1, uaR: 2, faR: 3, haR: 4, uaL: 5, faL: 6, haL: 7, thR: 8, shR: 9, ftR: 10, thL: 11, shL: 12, ftL: 13 };
const HIP = BODY.hip.y, HX = BODY.hipX, [TH, SH] = BODY.leg, KN = HIP - TH, AN = KN - SH;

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

const reachDir = V3(), reachSide = V3();
const reach = (root, target, a, b, bend, out) => {          // two bones from root to target
  const dir = reachDir.copy(target).sub(root), d = clamp(dir.length(), 0.05, a + b - 1e-3); dir.normalize(); const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const side = reachSide.copy(bend).addScaledVector(dir, -bend.dot(dir)).normalize();
  out[0].copy(dir).multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos));
  out[1].copy(root).addScaledVector(dir, d).sub(root).addScaledVector(out[0], -a).normalize();
  return out;
};
const Q = () => new THREE.Quaternion(), cast = () => { try { return personOf('ben'); } catch { return null; } };

function init(app) {
  const { $, state, world, camera, controls, renderer } = app;
  const canvas = renderer.domElement, isPerson = (o) => !!o?.userData.person && o.parent === world;

  /* -------------------------------------------------- shapes, kept to share */

  const live = new Map();                                   // actor -> its living body
  const quiet = (m) => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.raycast = () => {}; return m; };

  function strip(actor) {
    const b = live.get(actor);
    if (!b) return;
    [b.far, ...b.near].forEach((m) => m.removeFromParent());
    b.bones.forEach((x) => x.removeFromParent());
    b.skeleton.dispose();
    if (b.asked) letGo(b.id);
    live.delete(actor);
  }
  function ensure(obj, actor) {
    const old = live.get(actor), person = obj.userData.person;
    if (old && old.ref === person) return old;
    const id = castOf(person), key = `${id}|${person.paint ?? ''}`;
    if (old && old.key === key) { old.ref = person; return old; }
    const motion = old?.motion;
    strip(actor);
    const who = personOf(id), { rest } = who, bones = rest.slice(0, 14).map(() => new THREE.Bone());
    bones.forEach((x, i) => { const p = PARENTS[i]; x.position.fromArray(rest[i]); if (p == null) actor.frame.add(x); else { x.position.sub(V3().fromArray(rest[p])); bones[p].add(x); } });
    actor.head.position.fromArray(rest[14]).sub(BODY.hip);
    const skeleton = new THREE.Skeleton([...bones, actor.head], who.bind), far = quiet(new THREE.SkinnedMesh(who.far, farLook(id, person.paint)));
    far.bind(skeleton, new THREE.Matrix4());
    far.customDepthMaterial = farDepth(id);
    actor.frame.add(far);
    actor.meshes.forEach((m) => { m.visible = false; });
    const b = { ref: person, key, id, paint: person.paint ?? null, facts: who.facts, far, body: far, near: [], faces: [], asked: false, close: false, bare: false, skeleton, bones, motion: motion ?? newMotion(obj) };
    live.set(actor, b);
    return b;
  }
  // The full body, fetched the first time you come close.
  function bringNear(actor, b) {
    if (b.asked) return;
    b.asked = true;
    hold(b.id);
    fullBody(b.id).then((full) => {
      if (live.get(actor) !== b) return;
      for (const part of full.parts) {
        const m = quiet(new THREE.SkinnedMesh(part.geometry, nearLook(full, part, b.paint)));
        m.name = part.name; m.bind(b.skeleton, new THREE.Matrix4()); m.customDepthMaterial = shadowOf(full, part); m.visible = false;
        actor.frame.add(m); b.near.push(m);
        if (part.names.length) b.faces.push({ mesh: m, scales: part.scales });
      }
      b.body = b.near.find((m) => m.name === 'body') ?? b.far;
    }).catch((e) => { console.warn('The full body did not load; the light one stays.', e); setTimeout(() => { if (live.get(actor) === b) { b.asked = false; letGo(b.id); } }, 15000); });
  }
  // Called once everything else has moved this person (faces.js). far: how many body heights away you are.
  function settle(actor, dt, far) {
    const b = live.get(actor);
    if (!b) return;
    if (far < 9) bringNear(actor, b);
    b.close = b.near.length > 0 && far < (b.close ? 11 : 9);
    b.far.visible = !b.close && !b.bare;
    for (const m of b.near) m.visible = b.close && !(b.bare && m.name !== 'body');
  }
  // values: one number for each expression, in the order of FACE (faces.js)
  function express(actor, values) {
    const b = live.get(actor);
    if (!b?.close) return;
    for (const { mesh, scales } of b.faces) { const w = mesh.morphTargetInfluences; for (let i = 0; i < w.length; i++) w[i] = values[i] * scales[i]; }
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
    if (!cast()) return [];
    const who = personOf('ben'), bones = [...Array(15)].map(() => new THREE.Bone()), m = quiet(new THREE.SkinnedMesh(who.far, farLook('ben')));
    m.bind(new THREE.Skeleton(bones, who.bind), new THREE.Matrix4());
    return [m];
  });

  app.livingBody = {
    pose, strip, settle, express,
    react(obj, type, seconds) { const m = live.get(app.sit.actors.get(obj))?.motion; if (m) m.react = { type, from: m.t, until: m.t + seconds }; },
    motion: (obj) => live.get(app.sit.actors.get(obj))?.motion ?? null,
    parts: (obj) => live.get(app.sit.actors.get(obj)) ?? null,      // the meshes themselves, for the Workshop
    bones: (obj) => { const b = live.get(app.sit.actors.get(obj)); return b && { bones: b.bones, head: app.sit.actors.get(obj).head, triangles: b.facts.triangles }; },
    // in first person you do not see your own head
    bare(obj, on) { const b = live.get(app.sit.actors.get(obj)); if (b) b.bare = on; },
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
        const u = new SpeechSynthesisUtterance(text), child = CHILDREN.includes(castOf(obj.userData.person)) ? 0.28 : 0, far = obj === you?.obj ? 0 : obj.position.distanceTo(camera.position);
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
  const hooks = app.playHooks = { enter: [], leave: [], frame: [], key: [], press: [], talk: [], ground: (...a) => ground(...a), partner: () => partner() ?? app.openMap?.partner(you.obj.position, you.yaw) ?? null, bare: (on) => headShown(!on), clear: () => held.clear() };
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

  function enter(obj, quiet = false) {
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
    if (quiet !== true) app.toast('W A S D to walk, Shift to run, Space to jump, mouse to look, E to talk, 1 2 3 or click to attack, 4 for a combo. Esc to stop.');
    hooks.enter.forEach((h) => h(you));
  }
  function grab() {                                         // catch the mouse; if the browser says no, dragging looks around instead
    try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag to look */ }
  }
  function headShown(on) { if (you) app.livingBody.bare(you.obj, !on); }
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
    app.sit.drives.set(obj, app.game?.rig(you) ?? app.actions?.drive(obj, you.v.length() > 0.3) ?? { rig: STANDING, key: 'player' });
    const special = app.game?.move(you, dt, held) ?? null;       // swinging, riding, climbing or falling over: play-runtime.js moves you
    if (!you) return;
    if (special === 'body') { headShown(true); prompt.hidden = true; hooks.frame.forEach((h) => h(you, dt)); return; }
    const f = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), s = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0), k = you.tall / 1.8, third = !!you.third, fast = held.has('run') && (f > 0 || (third && s !== 0));
    wish.set(-Math.sin(you.yaw) * f + Math.cos(you.yaw) * s, 0, -Math.cos(you.yaw) * f - Math.sin(you.yaw) * s);
    if (wish.lengthSq()) wish.normalize().multiplyScalar((third ? (fast ? 6.4 : 2.7) : fast ? 3.7 : f < 0 ? 1.1 : 1.45) * k);
    if (you.boost > 0) { you.boost -= dt; wish.addScaledVector(you.push, clamp(you.boost * 2, 0, 1)); }      // a boost pad carries you
    // momentum: a sprint takes a moment to build and to stop, and in the air you keep the speed you left the ground with
    if (!special) you.v.lerp(wish, ease(you.air ? (third ? 0.9 : 3) : third ? (fast ? 3.2 : wish.lengthSq() ? 6 : 7.5) : wish.lengthSq() ? 8 : 11, dt));
    const at = obj.position, going = you.v.length();
    if (!special && going > 0.01) {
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
    if (special) { /* already moved */ } else if (you.air || you.fall < 0 || (you.feet > g + 0.03 && you.feet - g > 0.45)) {
      you.air = true; you.fall += 9.8 * dt; you.feet = Math.max(g, you.feet - you.fall * dt);
      if (you.fall > 0 && you.feet <= g + 0.001) { const hard = you.fall; you.air = false; you.fall = 0; app.game?.landed(you, hard); if (!you) return; }
    } else { you.fall = 0; you.feet = lerp(you.feet, g, ease(16, dt)); }
    at.y = you.feet + you.off;
    // the body follows your eyes: at once when walking, after a while when you only look around
    const want = special && you.face !== undefined ? you.face : third && going > 0.2 ? Math.atan2(you.v.x, you.v.z) : third ? you.body : you.yaw + PI, diff = Math.atan2(Math.sin(want - you.body), Math.cos(want - you.body));
    you.turning = Math.abs(diff) > 0.85 || (you.turning && Math.abs(diff) > 0.08);
    if (going > 0.15 || you.turning) you.body += diff * ease(going > 0.15 ? 12 : 6, dt);
    app.setRotation(obj, qa.setFromAxisAngle(Y, you.body));
    obj.updateMatrixWorld();
    headShown(third);
    // the camera rides the hips' rise and fall
    const m = app.livingBody.motion(obj), bob = m ? m.hips.y * 0.75 * k : 0, sway = m ? Math.sin(m.phase) * 0.012 * m.w * k : 0;
    you.bob = lerp(you.bob, bob, ease(20, dt));
    const ahead = 0.17 * k;
    camera.position.set(at.x - Math.sin(you.yaw) * ahead + Math.cos(you.yaw) * sway, you.feet + you.eye + you.bob, at.z - Math.cos(you.yaw) * ahead - Math.sin(you.yaw) * sway);
    camera.quaternion.setFromEuler(eul.set(you.pitch, you.yaw, sway * -0.12, 'YXZ'));
    controls.target.set(-Math.sin(you.yaw), 0, -Math.cos(you.yaw)).multiplyScalar(3).add(camera.position);
    if (third) app.game.view(you, dt);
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
  box.innerHTML = `<label class="picker" data-tip="Sets their posture and how they talk.">Upbringing <select id="upbringing"></select></label><label class="picker" data-tip="The voice they speak with.">Accent <select id="accent"></select></label><label class="picker" data-tip="What their life is like: it shapes their day, their walk and what they talk about.">Social status <select id="socialStatus"></select></label><label class="picker" data-tip="How they sound, on top of the accent.">Voice <select id="voiceStyle"></select></label>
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
    const { person } = obj.userData;
    app.pushUndo();
    obj.userData.person = { ...person, persona: { ...personaOf(obj), up: e.target.value } };
    app.revision++;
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

window.TechSparxHumans = { init, newcomer, personaOf, UPBRINGINGS, ACCENTS, sizeOf, parts: { B, HIP, TH, SH, BODY } };
