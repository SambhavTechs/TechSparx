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
import { facePool } from './face-pool.js';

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
    white: physical({ color: 0xcfc6bc, roughness: 0.5, envMapIntensity: 0.7 }),
    wet: physical({ color: 0x000000, roughness: 0.02, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.9 }),   // only its reflections show
    pupil: new THREE.MeshBasicMaterial({ color: 0x050507 }),
    cornea: physical({ color: 0xffffff, roughness: 0, clearcoat: 1, clearcoatRoughness: 0, transparent: true, opacity: 0.16, depthWrite: false }),
    catch: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    inside: physical({ color: 0x3a1418, roughness: 0.6 }),
  };

  // samples for frame-loop.js: the parts of a face that are not shared
  app.warmHooks?.push(() => [shared.inside, shared.white, shared.cornea, physical({ roughness: 0.45, clearcoat: 0.4, side: THREE.DoubleSide }), physical({ roughness: 0.55, sheen: 0.6, side: THREE.DoubleSide })].map((m) => new THREE.Mesh(SPHERE, m)));

  const faces = new WeakMap();       // actor -> face rig
  const pool = facePool(app.scene, () => app.sit.actors);
  pool.add('white', SPHERE, shared.white); pool.add('pupil', SPHERE, shared.pupil); pool.add('catch', SPHERE, shared.catch); pool.add('wet', SPHERE, shared.wet);
  pool.add('iris', SPHERE, physical({ roughness: 0.3, clearcoat: 1 }), true);
  pool.add('brow', BROW, physical({ roughness: 0.8 }), true);
  pool.add('lid', LID, physical({ roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc4a8), side: THREE.DoubleSide }), true);
  const minds = new WeakMap();       // person object -> { mood, look, talking, ... }

  function mindOf(obj) {
    if (!minds.has(obj)) {
      minds.set(obj, {
        mood: null, look: null, talking: false, idleMood: 'happy', idleUntil: 0,
        cur: { ...MOODS.happy }, blink: 0, nextBlink: 1 + Math.random() * 3, gaze: new THREE.Quaternion(), gazeW: 0,
        hair: { ax: 0, az: 0, vx: 0, vz: 0 }, loose: { ax: 0, az: 0, vx: 0, vz: 0 }, lastPos: null, lastVel: new THREE.Vector3(), lastYaw: null,
        react: null, sacc: { x: 0, y: 0, next: 0 },
      });
    }
    return minds.get(obj);
  }

  // Lips as one soft loop that opens, smiles and rounds: 0 to 1 along the mouth, upper lip then lower.
  function makeLips(hs) {
    const N = 18, M = 8, geo = new THREE.BufferGeometry(), at = new Float32Array((N + 1) * M * 2 * 3), idx = [];
    geo.setAttribute('position', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage));
    for (let l = 0; l < 2; l++) for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const o = l * (N + 1) * M, a = o + i * M + j, b = o + i * M + (j + 1) % M;
      idx.push(a, a + M, b, b, a + M, b + M);
    }
    geo.setIndex(idx);
    let last = -1;
    const nor = new Float32Array(at.length);
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    return { geo, set(smile, open, round) {
      const key = (Math.round(smile * 100) + 200) * 1e6 + (Math.round(open * 100) + 200) * 1e3 + Math.round(round * 100);
      if (key === last) return;
      last = key;
      const w = 0.2 * (1 + 0.14 * Math.max(smile, 0) - 0.34 * round);
      for (let l = 0; l < 2; l++) for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1, arch = Math.sqrt(Math.max(0, 1 - u * u)), x = u * w, up = l ? -1 : 1;
        const thick = (l ? 0.036 : 0.029) * (0.16 + 0.84 * arch ** 0.8) * (l ? 1 : 1 - 0.22 * Math.exp(-u * u * 40));
        const y = -0.4 + smile * 0.05 * (u * u - 0.35) + up * (open * 0.085 * arch + thick * 0.82), z = 0.914 - x * x * 1.2 + (l ? -0.004 : 0.004);
        for (let j = 0; j < M; j++) {
          const a = (j / M) * Math.PI * 2, k = (l * (N + 1) * M + i * M + j) * 3;
          at[k] = x * hs; at[k + 1] = (y + Math.sin(a) * thick) * hs; at[k + 2] = (z + Math.cos(a) * thick * 0.75) * hs;
          const ny = Math.sin(a) * 0.75, nz = Math.cos(a), nx = u * 0.45 * (0.4 + Math.abs(nz)), nl = Math.sqrt(nx * nx + ny * ny + nz * nz);      // round across, turning with the curve of the mouth
          nor[k] = nx / nl; nor[k + 1] = ny / nl; nor[k + 2] = nz / nl;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
    } };
  }

  function buildFace(actor, person, obj) {
    const old = faces.get(actor);
    if (old) {
      actor.head.remove(old.group);
      old.own.forEach((m) => m.dispose());
      old.lips?.geo.dispose();
    }
    const live = app.livingBody?.face;                 // a sculpted face (humans-living.js) has its own eye sockets and lips
    const { center, hs } = live ?? faceLayout(person), eyeAt = live ? [live.eyeX, live.eyeY, live.eyeZ] : [0.34, 0.06, 0.8], es = live ? live.eye / 0.13 : 1;
    const shape = person.persona?.face ?? [];             // the sculptor's sliders move brows, eyes and lips along
    const group = new THREE.Group();
    group.position.copy(center).sub(BODY.neck);       // the head group's origin is the neck
    actor.head.add(group);
    const paint = person.paint;
    const skin = physical({ color: paint ?? person.skin, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc4a8), side: THREE.DoubleSide });
    const brow = physical({ color: paint ?? person.hairColor, roughness: 0.8 });
    const lip = physical({ color: paint ?? LIP, roughness: 0.45, clearcoat: 0.4, side: THREE.DoubleSide });   // a frown is the smile flipped
    const iris = physical({ color: paint ?? IRIS[(obj.userData.id ?? 0) % IRIS.length], roughness: 0.3, clearcoat: 1 });
    const shareAs = new Map([[iris, 'iris'], [brow, 'brow'], [skin, 'lid'], [shared.white, 'white'], [shared.pupil, 'pupil'], [shared.wet, 'wet'], [shared.catch, 'catch']]), pooled = [];
    const mesh = (geo, mat, parent, at, s) => {
      const m = new THREE.Mesh(geo, mat);
      if (live && !paint && shareAs.has(mat)) { m.userData.pool = shareAs.get(mat); pooled.push(m); }      // drawn together with everyone else's (face-pool.js)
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
      socket.position.set(side * hs * eyeAt[0], hs * eyeAt[1], hs * eyeAt[2]);
      socket.scale.setScalar(es);
      if (live) socket.rotation.z = side * ((shape[5] ?? 0.5) - 0.5) * 0.5;
      group.add(socket);
      const eye = new THREE.Group();          // turns to look
      socket.add(eye);
      mesh(SPHERE, paint ? skin : live ? shared.white : shared.sclera, eye, V(0, 0, 0), hs * 0.13);
      mesh(SPHERE, iris, eye, V(0, 0, hs * (live ? 0.097 : 0.1)), V(hs * (live ? 0.066 : 0.072), hs * (live ? 0.066 : 0.072), hs * 0.04));
      mesh(SPHERE, shared.pupil, eye, V(0, 0, hs * 0.128), V(hs * 0.034, hs * 0.034, hs * 0.012));
      mesh(SPHERE, live ? shared.wet : shared.cornea, eye, V(0, 0, 0.004 * hs), hs * 0.136);
      mesh(SPHERE, shared.catch, eye, V(hs * 0.035, hs * 0.045, hs * 0.125), hs * 0.016);
      eyes.push(eye);
      lids.push(mesh(LID, skin, socket, V(0, 0, 0), hs * (live ? 0.139 : 0.145)));
      if (live) mesh(LID, skin, socket, V(0, 0, 0), hs * 0.137).rotation.x = Math.PI + 0.36;            // the lower lid
      brows.push(mesh(BROW, brow, group, V(side * hs * 0.34, hs * 0.27, hs * (live ? live.browZ + 0.1 * ((shape[4] ?? 0.5) - 0.5) : 0.86)), live ? V(hs * 0.024, hs * 0.024, hs * 0.017) : hs * 0.016));
      brows[brows.length - 1].userData.side = side;
      if (live) brows[brows.length - 1].rotation.y = side * 0.36;                                       // follows the curve of the forehead
    }
    const lips = live ? makeLips(hs) : null;
    if (lips) { lips.set(0.5, 0, 0); lip.color.set(paint ?? new THREE.Color(person.skin).lerp(new THREE.Color('#8e2f33'), 0.42)); const full = 1 + 1.1 * ((shape[10] ?? 0.5) - 0.5); mesh(lips.geo, lip, group, V(0, hs * -0.4 * (1 - full), hs * 0.05 * (full - 1)), V(1 + (full - 1) * 0.15, full, 1)); }
    const mouth = mesh(ARC, lip, group, V(0, -hs * 0.4, hs * 0.845), V(hs * 0.15, hs * 0.1, hs * 0.15));
    const open = mesh(SPHERE, shared.inside, group, V(0, -hs * 0.45, hs * 0.8), V(hs * 0.1, hs * 0.02, hs * 0.05));
    mouth.visible = !live;
    if (live) open.position.set(0, -hs * 0.4, hs * 0.872);
    const face = { group, eyes, lids, brows, mouth, open, hs, lips, pooled, none: [], live: !!live, own: [skin, brow, lip, iris], key: faceKey(person) };
    faces.set(actor, face);
    actor.face = face;
    return face;
  }
  const faceKey = (p) => `${p.kind}|${p.skin}|${p.hairColor}|${p.paint ?? ''}|${!!app.livingBody}|${p.persona?.face?.slice(4) ?? ''}`;

  /* ---------------------------------------------------------------- moods */

  const IDLE = ['happy', 'happy', 'curious', 'focused', 'happy', 'curious'];
  function targetMood(mind, t) {
    if (mind.react && t < mind.react.until) return mind.react.mood;
    if (mind.talking) return 'talking';
    if (mind.mood) return mind.mood;
    if (t > mind.idleUntil) {
      mind.idleMood = IDLE[Math.floor(Math.random() * IDLE.length)];
      mind.idleUntil = t + 7 + Math.random() * 8;
    }
    return mind.idleMood;
  }

  /* ----------------------------------------------------------- each frame */

  const tmp = { acc: new THREE.Vector3(), turn: new THREE.Euler(), p: new THREE.Vector3(), q: new THREE.Quaternion(), inv: new THREE.Quaternion(), d: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'), want: new THREE.Quaternion() };
  const EASED = ['smile', 'open', 'brow', 'tilt', 'lid'];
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
      if (!face || (face.of !== person || face.living !== !!app.livingBody) && face.key !== faceKey(person)) face = buildFace(actor, person, obj);
      face.of = person; face.living = !!app.livingBody;
      const mind = mindOf(obj);
      const driven = app.sit.drives.has(obj);
      const posing = app.sit.posing(obj);

      // mood: ease every feature toward the target mood
      const goal = MOODS[targetMood(mind, time)] ?? MOODS.happy;
      const k = 1 - Math.exp(-dt * 6);
      for (const key of EASED) mind.cur[key] += (goal[key] - mind.cur[key]) * k;
      let open = mind.cur.open;
      if (goal.talk && !still) open = 0.12 + 0.45 * Math.abs(Math.sin(time * 10.5 + actor.phase)) * (0.6 + 0.4 * Math.sin(time * 3.1));

      // blinking
      mind.nextBlink -= dt;
      // (now and then a quick double blink, as real people do)
      if (mind.nextBlink <= 0 && !still) { mind.blink = 0.13; mind.nextBlink = Math.random() < 0.15 ? 0.24 : 2.2 + Math.random() * 3.6; }
      const shut = mind.blink > 0 ? Math.sin((1 - mind.blink / 0.13) * Math.PI) : 0;
      mind.blink = Math.max(0, mind.blink - dt);
      const lid = THREE.MathUtils.lerp(face.live ? mind.cur.lid * 0.3 + 0.03 : mind.cur.lid, face.live ? 0.52 : 1.55, shut);
      for (const l of face.lids) l.rotation.x = lid;

      const hs = face.hs;
      for (const b of face.brows) {
        b.position.y = hs * (0.27 + mind.cur.brow * 0.07);
        b.rotation.z = b.userData.side * mind.cur.tilt * 0.6;
      }
      face.mouth.scale.y = hs * 0.1 * (Math.abs(mind.cur.smile) < 0.12 ? Math.sign(mind.cur.smile || 1) * 0.12 : mind.cur.smile);
      face.mouth.scale.x = hs * 0.15 * (goal.round ? 0.7 : 1);
      face.lips?.set(mind.cur.smile, open, goal.round ? 1 : 0);
      face.open.visible = open > 0.04;
      face.open.scale.set(hs * 0.1 * (goal.round ? 0.7 : 1), hs * (0.02 + open * 0.12), hs * 0.05);
      if (face.live) { face.open.visible = open > 0.06; face.open.scale.set(hs * 0.165 * (goal.round ? 0.68 : 1), hs * (0.012 + open * 0.088), hs * 0.045); }

      // where they look: what the mind is looking at, or you when you come close and in front
      actor.root.updateMatrixWorld(true);
      actor.head.getWorldPosition(tmp.p);
      const reacting = mind.react && time < mind.react.until;
      let target = (reacting && mind.react.look) || mind.look;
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
      // saccades: eyes never hold perfectly still, they flick to a new spot every moment or two
      if (!still && time > mind.sacc.next) {
        mind.sacc.x = (Math.random() - 0.5) * 0.1;
        mind.sacc.y = (Math.random() - 0.5) * 0.16;
        mind.sacc.next = time + 0.35 + Math.random() * 1.6;
      }
      for (const eye of face.eyes) { eye.rotation.x += mind.sacc.x; eye.rotation.y += mind.sacc.y; }
      mind.gazeW += (want - mind.gazeW) * (1 - Math.exp(-dt * 3));
      if (mind.gazeW > 0.01) actor.head.quaternion.slerp(mind.gaze, mind.gazeW * 0.85);
      if (goal.talk && !still) actor.head.quaternion.multiply(tmp.q.setFromEuler(tmp.e.set(Math.sin(time * 4.3 + actor.phase) * 0.05, 0, 0)));

      // weight shift from foot to foot, standing still only
      const idle = live && !driven && !posing && !person.seat && !still;
      actor.frame.rotation.z = idle && !app.livingBody ? Math.sin(time * 0.42 + actor.phase * 3) * 0.012 : 0;

      // hair on a spring: it swings against the head's movement and turning
      const h = mind.hair;
      if (!still) {
        const vel = tmp.d.copy(tmp.p).sub(mind.lastPos ?? tmp.p).divideScalar(Math.max(dt, 1e-3));
        const acc = tmp.acc.copy(vel).sub(mind.lastVel).divideScalar(Math.max(dt, 1e-3));
        mind.lastVel.copy(vel);
        (mind.lastPos ??= new THREE.Vector3()).copy(tmp.p);
        actor.head.getWorldQuaternion(tmp.q);
        acc.applyQuaternion(tmp.inv.copy(tmp.q).invert());
        const yaw = tmp.turn.setFromQuaternion(tmp.q, 'YXZ').y;
        let spin = mind.lastYaw == null ? 0 : yaw - mind.lastYaw;
        if (spin > Math.PI) spin -= Math.PI * 2; else if (spin < -Math.PI) spin += Math.PI * 2;
        mind.lastYaw = yaw;
        const s = 1 / height;
        h.vx += (-60 * h.ax - 7 * h.vx - clamp(acc.z * s, -40, 40) * 0.4) * dt;
        h.vz += (-60 * h.az - 7 * h.vz + clamp(acc.x * s, -40, 40) * 0.4 + clamp(spin / Math.max(dt, 1e-3), -8, 8) * 0.8) * dt;
        h.ax = clamp(h.ax + h.vx * dt, -0.3, 0.3);
        h.az = clamp(h.az + h.vz * dt, -0.3, 0.3);
      }
      // hair that hangs has chains of its own (soft-motion.js), so its root only nods along
      const loose = app.livingBody ? 0.35 : 1;
      actor.hairPivot.rotation.set(h.ax * loose, 0, h.az * loose);

      // loose clothing (hoods, jacket hems, coat tails, backpacks): heavier and slower than
      // hair, it trails behind when walking and sways from side to side with each step
      const c = mind.loose;
      if (!still) {
        const speed = mind.lastVel.length() / height;
        const trail = -clamp(speed, 0, 1.6) * 0.07;
        const sway = clamp(speed, 0, 1.6) * 0.05 * Math.sin(time * 5.4 + actor.phase);
        c.vx += (-38 * (c.ax - trail) - 5 * c.vx) * dt;
        c.vz += (-38 * (c.az - sway) - 5 * c.vz + (h.vz * 0.3)) * dt;
        c.ax = clamp(c.ax + c.vx * dt, -0.22, 0.22);
        c.az = clamp(c.az + c.vz * dt, -0.22, 0.22);
      }
      actor.loosePivot.rotation.set(c.ax, 0, c.az);
      app.livingBody?.settle?.(actor, dt, camera.position.distanceTo(tmp.p) / height * (camera.fov / 36), still);

    }
  });

  /* ------------------------------------------------------ noticing things */

  // A new model appearing nearby makes people start, look at it, then grow curious.
  // Picking someone makes them notice you; dropping them gives them a little fright.
  const known = new WeakSet();
  let primed = false;
  function react(obj, mood, look, seconds) {
    const m = mindOf(obj);
    m.react = { mood, look: look?.clone() ?? null, until: time + seconds };
  }
  app.frameHooks.push(() => {
    const fresh = [];
    for (const o of app.world.children) {
      if (known.has(o)) continue;
      known.add(o);
      if (primed && !o.userData.person && !o.userData.hole) fresh.push(o);
    }
    primed = true;
    // a whole scene arriving at once (opening, Undo) is not a surprise; one new thing is
    if (fresh.length > 2) return;
    for (const o of fresh) {
      const at = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      for (const [p, actor] of app.sit?.actors ?? []) {
        if (!actor.root.visible) continue;
        const h = 1.8 * Math.abs(actor.root.matrix.elements[5]) || 1.8;
        if (p.position.distanceTo(at) < h * 3.5) {
          react(p, 'surprised', at, 1.1 + Math.random() * 0.4);
          setTimeout(() => { if (mindOf(p).react?.mood === 'surprised') react(p, 'curious', at, 2.2); }, 1300);
        }
      }
    }
  });
  let lastPicked = null;
  app.refreshHooks.push(() => {
    const o = app.state.selected;
    if (o !== lastPicked && o?.userData.person) react(o, 'happy', camera.position, 2.2);
    lastPicked = o;
  });
  app.dropHooks.push((o) => { if (o?.userData.person) react(o, 'surprised', null, 0.9); });

  app.humans = {
    MOODS,
    setMood(obj, mood) { mindOf(obj).mood = MOODS[mood] ? mood : null; },
    mood(obj) { const m = mindOf(obj); return m.talking ? 'talking' : (m.mood ?? m.idleMood); },
    setLook(obj, point) { mindOf(obj).look = point ? point.clone() : null; },
    setTalking(obj, on) { mindOf(obj).talking = !!on; },
    isTalking: (obj) => mindOf(obj).talking,
    react,
  };
}
