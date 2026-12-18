// Living faces for the people on screen.
//
// sit.js draws each person live in moving groups; this adds an animated face to the head:
// - eyes with whites, a colored iris, a pupil, a wet clear cornea and a catchlight
// - upper eyelids that blink every few seconds, and sit lower when tired
// - brows and a mouth shaped by a mood: Happy, Curious, Focused, Surprised, Tired, Talking
// - the head and eyes turn to whatever they are looking at (you, by default, when you are near)
// - a slow shift of weight from foot to foot, and hair that swings when they move or turn
// It is only how people are drawn: the saved shape keeps its simple printable face.

import * as THREE from 'three';
import { BODY, faceLayout, SCLERA, LIP } from './people.js';

export const MOODS = {
  happy: { name: 'Happy', smile: 0.9, open: 0, brow: 0.15, tilt: 0.08, lid: -0.75 },
  curious: { name: 'Curious', smile: 0.25, open: 0.12, brow: 0.5, tilt: -0.18, lid: -0.95 },
  focused: { name: 'Focused', smile: 0, open: 0, brow: -0.3, tilt: 0.28, lid: -0.4 },
  surprised: { name: 'Surprised', smile: 0, open: 0.75, brow: 0.85, tilt: -0.1, lid: -1.1, round: true },
  tired: { name: 'Tired', smile: -0.3, open: 0, brow: -0.15, tilt: -0.3, lid: 0.3 },
  talking: { name: 'Talking', smile: 0.4, open: 0.2, brow: 0.25, tilt: 0, lid: -0.75, talk: true },
};
const IRIS = ['#4b2e1e', '#6b4423', '#7a5a2a', '#3d6ea8', '#4f7d4a', '#5a4a3a'];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;

export function initHumansPro(app) {
  const { camera } = app;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  /* ----------------------------------------------- shared shapes and materials */

  const SPHERE = new THREE.SphereGeometry(1, 20, 14);
  const LID = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);   // the top half
  const BROW = new THREE.CapsuleGeometry(1, 8, 3, 8).rotateZ(Math.PI / 2);           // 10 long, 2 thick
  const ARC = new THREE.TorusGeometry(1, 0.17, 6, 20, Math.PI).rotateZ(Math.PI);      // a smile, ends at y = 0
  const physical = (o) => new THREE.MeshPhysicalMaterial({ metalness: 0, ...o });
  const shared = {
    sclera: physical({ color: SCLERA, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 }),
    pupil: new THREE.MeshBasicMaterial({ color: 0x050507 }),
    cornea: physical({ color: 0xffffff, roughness: 0, clearcoat: 1, clearcoatRoughness: 0, transparent: true, opacity: 0.16, depthWrite: false }),
    catch: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    inside: physical({ color: 0x3a1418, roughness: 0.6 }),
  };

  const faces = new WeakMap();       // actor -> face rig
  const minds = new WeakMap();       // person object -> { mood, look, talking, ... }

  function mindOf(obj) {
    if (!minds.has(obj)) {
      minds.set(obj, {
        mood: null, look: null, talking: false, idleMood: 'happy', idleUntil: 0,
        cur: { ...MOODS.happy }, blink: 0, nextBlink: 1 + Math.random() * 3, gaze: new THREE.Quaternion(), gazeW: 0,
        hair: { ax: 0, az: 0, vx: 0, vz: 0 }, lastPos: null, lastVel: new THREE.Vector3(), lastYaw: null,
      });
    }
    return minds.get(obj);
  }

  function buildFace(actor, person, obj) {
    const old = faces.get(actor);
    if (old) {
      actor.head.remove(old.group);
      old.own.forEach((m) => m.dispose());
    }
    const { center, hs } = faceLayout(person);
    const group = new THREE.Group();
    group.position.copy(center).sub(BODY.neck);       // the head group's origin is the neck
    actor.head.add(group);
    const paint = person.paint;
    const skin = physical({ color: paint ?? person.skin, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc4a8), side: THREE.DoubleSide });
    const brow = physical({ color: paint ?? person.hairColor, roughness: 0.8 });
    const lip = physical({ color: paint ?? LIP, roughness: 0.45, clearcoat: 0.4, side: THREE.DoubleSide });   // a frown is the smile flipped
    const iris = physical({ color: paint ?? IRIS[(obj.userData.id ?? 0) % IRIS.length], roughness: 0.3, clearcoat: 1 });
    const mesh = (geo, mat, parent, at, s) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(at);
      if (typeof s === 'number') m.scale.setScalar(s); else m.scale.copy(s);
      m.raycast = () => {};
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };
    const eyes = [], lids = [], brows = [];
    for (const side of [-1, 1]) {
      const socket = new THREE.Group();
      socket.position.set(side * hs * 0.34, hs * 0.06, hs * 0.8);
      group.add(socket);
      const eye = new THREE.Group();          // turns to look
      socket.add(eye);
      mesh(SPHERE, paint ? skin : shared.sclera, eye, V(0, 0, 0), hs * 0.13);
      mesh(SPHERE, iris, eye, V(0, 0, hs * 0.1), V(hs * 0.072, hs * 0.072, hs * 0.04));
      mesh(SPHERE, shared.pupil, eye, V(0, 0, hs * 0.128), V(hs * 0.034, hs * 0.034, hs * 0.012));
      mesh(SPHERE, shared.cornea, eye, V(0, 0, 0.004 * hs), hs * 0.136);
      mesh(SPHERE, shared.catch, eye, V(hs * 0.035, hs * 0.045, hs * 0.125), hs * 0.016);
      eyes.push(eye);
      lids.push(mesh(LID, skin, socket, V(0, 0, 0), hs * 0.145));
      brows.push(mesh(BROW, brow, group, V(side * hs * 0.34, hs * 0.27, hs * 0.86), hs * 0.016));
      brows[brows.length - 1].userData.side = side;
    }
    const mouth = mesh(ARC, lip, group, V(0, -hs * 0.4, hs * 0.845), V(hs * 0.15, hs * 0.1, hs * 0.15));
    const open = mesh(SPHERE, shared.inside, group, V(0, -hs * 0.45, hs * 0.8), V(hs * 0.1, hs * 0.02, hs * 0.05));
    const face = { group, eyes, lids, brows, mouth, open, hs, own: [skin, brow, lip, iris], key: faceKey(person) };
    faces.set(actor, face);
    return face;
  }
  const faceKey = (p) => `${p.kind}|${p.skin}|${p.hairColor}|${p.paint ?? ''}`;

  /* ---------------------------------------------------------------- moods */

  const IDLE = ['happy', 'happy', 'curious', 'focused', 'happy', 'curious'];
  function targetMood(mind, t) {
    if (mind.talking) return 'talking';
    if (mind.mood) return mind.mood;
    if (t > mind.idleUntil) {
      mind.idleMood = IDLE[Math.floor(Math.random() * IDLE.length)];
      mind.idleUntil = t + 7 + Math.random() * 8;
    }
    return mind.idleMood;
  }

  /* ----------------------------------------------------------- each frame */

  const tmp = { p: new THREE.Vector3(), q: new THREE.Quaternion(), inv: new THREE.Quaternion(), d: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'), want: new THREE.Quaternion() };
  let time = 0;

  app.frameHooks.push((dt) => {
    if (!app.sit?.actors) return;
    time += dt;
    const still = reduced.matches;
    const live = app.sit.live();
    for (const [obj, actor] of app.sit.actors) {
      if (!actor.root.visible) continue;
      const person = obj.userData.person;
      if (!person) continue;
      let face = faces.get(actor);
      if (!face || face.key !== faceKey(person)) face = buildFace(actor, person, obj);
      const mind = mindOf(obj);
      const driven = app.sit.drives.has(obj);
      const posing = app.sit.posing(obj);

      // mood: ease every feature toward the target mood
      const goal = MOODS[targetMood(mind, time)] ?? MOODS.happy;
      const k = 1 - Math.exp(-dt * 6);
      for (const key of ['smile', 'open', 'brow', 'tilt', 'lid']) mind.cur[key] += (goal[key] - mind.cur[key]) * k;
      let open = mind.cur.open;
      if (goal.talk && !still) open = 0.12 + 0.45 * Math.abs(Math.sin(time * 10.5 + actor.phase)) * (0.6 + 0.4 * Math.sin(time * 3.1));

      // blinking
      mind.nextBlink -= dt;
      if (mind.nextBlink <= 0 && !still) { mind.blink = 0.13; mind.nextBlink = 2.2 + Math.random() * 3.6; }
      const shut = mind.blink > 0 ? Math.sin((1 - mind.blink / 0.13) * Math.PI) : 0;
      mind.blink = Math.max(0, mind.blink - dt);
      const lid = THREE.MathUtils.lerp(mind.cur.lid, 1.55, shut);
      face.lids.forEach((l) => { l.rotation.x = lid; });

      const hs = face.hs;
      for (const b of face.brows) {
        b.position.y = hs * (0.27 + mind.cur.brow * 0.07);
        b.rotation.z = b.userData.side * mind.cur.tilt * 0.6;
      }
      face.mouth.scale.y = hs * 0.1 * (Math.abs(mind.cur.smile) < 0.12 ? Math.sign(mind.cur.smile || 1) * 0.12 : mind.cur.smile);
      face.mouth.scale.x = hs * 0.15 * (goal.round ? 0.7 : 1);
      face.open.visible = open > 0.04;
      face.open.scale.set(hs * 0.1 * (goal.round ? 0.7 : 1), hs * (0.02 + open * 0.12), hs * 0.05);

      // where they look: what the mind is looking at, or you when you come close and in front
      actor.root.updateMatrixWorld(true);
      actor.head.getWorldPosition(tmp.p);
      let target = mind.look;
      const height = 1.8 * Math.abs(actor.root.matrix.elements[5]) || 1.8;
      if (!target && !driven && camera.position.distanceTo(tmp.p) < height * 6) target = camera.position;
      let want = 0;
      if (target && !posing && !still) {
        actor.head.parent.getWorldQuaternion(tmp.q);
        tmp.d.copy(target).sub(tmp.p).applyQuaternion(tmp.inv.copy(tmp.q).invert());
        const yaw = Math.atan2(tmp.d.x, tmp.d.z), pitch = -Math.atan2(tmp.d.y, Math.hypot(tmp.d.x, tmp.d.z));
        if (Math.abs(yaw) < 1.75) {
          tmp.e.set(clamp(pitch, -0.45, 0.4), clamp(yaw, -1.0, 1.0), 0, 'YXZ');
          tmp.want.setFromEuler(tmp.e);
          mind.gaze.slerp(tmp.want, 1 - Math.exp(-dt * 5));
          want = 1;
          for (const eye of face.eyes) eye.rotation.set(clamp(pitch - tmp.e.x, -0.3, 0.3) * 0.6, clamp(yaw - tmp.e.y, -0.4, 0.4) * 0.6, 0);
        }
      }
      if (!want) for (const eye of face.eyes) eye.rotation.set(0, 0, 0);
      mind.gazeW += (want - mind.gazeW) * (1 - Math.exp(-dt * 3));
      if (mind.gazeW > 0.01) actor.head.quaternion.slerp(mind.gaze, mind.gazeW * 0.85);
      if (goal.talk && !still) actor.head.quaternion.multiply(tmp.q.setFromEuler(tmp.e.set(Math.sin(time * 4.3 + actor.phase) * 0.05, 0, 0)));

      // weight shift from foot to foot, standing still only
      const idle = live && !driven && !posing && !person.seat && !still;
      actor.frame.rotation.z = idle ? Math.sin(time * 0.42 + actor.phase * 3) * 0.012 : 0;

      // hair on a spring: it swings against the head's movement and turning
      const h = mind.hair;
      if (!still) {
        const vel = tmp.d.copy(tmp.p).sub(mind.lastPos ?? tmp.p).divideScalar(Math.max(dt, 1e-3));
        const acc = vel.clone().sub(mind.lastVel).divideScalar(Math.max(dt, 1e-3));
        mind.lastVel.copy(vel);
        mind.lastPos = tmp.p.clone();
        actor.head.getWorldQuaternion(tmp.q);
        acc.applyQuaternion(tmp.inv.copy(tmp.q).invert());
        const yaw = new THREE.Euler().setFromQuaternion(tmp.q, 'YXZ').y;
        let spin = mind.lastYaw == null ? 0 : yaw - mind.lastYaw;
        if (spin > Math.PI) spin -= Math.PI * 2; else if (spin < -Math.PI) spin += Math.PI * 2;
        mind.lastYaw = yaw;
        const s = 1 / height;
        h.vx += (-60 * h.ax - 7 * h.vx - clamp(acc.z * s, -40, 40) * 0.4) * dt;
        h.vz += (-60 * h.az - 7 * h.vz + clamp(acc.x * s, -40, 40) * 0.4 + clamp(spin / Math.max(dt, 1e-3), -8, 8) * 0.8) * dt;
        h.ax = clamp(h.ax + h.vx * dt, -0.3, 0.3);
        h.az = clamp(h.az + h.vz * dt, -0.3, 0.3);
      }
      actor.hairPivot.rotation.set(h.ax, 0, h.az);
    }
  });

  app.humans = {
    MOODS,
    setMood(obj, mood) { mindOf(obj).mood = MOODS[mood] ? mood : null; },
    mood(obj) { const m = mindOf(obj); return m.talking ? 'talking' : (m.mood ?? m.idleMood); },
    setLook(obj, point) { mindOf(obj).look = point ? point.clone() : null; },
    setTalking(obj, on) { mindOf(obj).talking = !!on; },
  };
}
