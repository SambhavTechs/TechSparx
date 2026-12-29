// Living faces. Every expression is one of 26 sculpted shapes that came with the real person (human-cast.js); this decides
// how much of each to show from moment to moment:
//   moods     Happy, Curious, Focused, Surprised, Tired, Talking, Angry, Sad, eased from one to the next
//   life      blinks (now and then a double one), eyes that never hold perfectly still, brows that stir
//   gaze      eyes first, then the head, turn to whatever they are looking at (you, by default, when you are near)
//   speech    mouth shapes that follow one another while they talk
// It is only how people are drawn: the saved shape keeps its calm face.

import * as THREE from 'three';

export const FACE = ['blinkL', 'blinkR', 'lookL', 'lookR', 'lookU', 'lookD', 'squint', 'wide', 'jawOpen', 'smile', 'frown', 'browDown', 'browInUp', 'browOutUp', 'pucker', 'stretch', 'upperUp', 'lowerDown', 'sneer', 'cheek', 'press', 'sayA', 'sayE', 'sayO', 'sayP', 'sayF'];
const AT = Object.fromEntries(FACE.map((n, i) => [n, i]));
export const MOODS = {
  happy: { name: 'Happy', set: { smile: 0.5, cheek: 0.3, browOutUp: 0.12, squint: 0.08 } },
  curious: { name: 'Curious', set: { browInUp: 0.35, browOutUp: 0.3, smile: 0.16, wide: 0.12 } },
  focused: { name: 'Focused', set: { browDown: 0.45, squint: 0.25, press: 0.2 } },
  surprised: { name: 'Surprised', set: { wide: 0.75, browInUp: 0.7, browOutUp: 0.75, jawOpen: 0.32 } },
  tired: { name: 'Tired', set: { blinkL: 0.3, blinkR: 0.3, frown: 0.16, browInUp: 0.15 } },
  talking: { name: 'Talking', set: { smile: 0.14, browOutUp: 0.1 }, talk: true },
  angry: { name: 'Angry', set: { browDown: 0.95, sneer: 0.4, squint: 0.3, press: 0.35 } },
  sad: { name: 'Sad', set: { browInUp: 0.85, frown: 0.65, blinkL: 0.14, blinkR: 0.14 } },
};
for (const m of Object.values(MOODS)) { m.values = new Float32Array(FACE.length); for (const [k, v] of Object.entries(m.set)) m.values[AT[k]] = v; }
const SOUNDS = [['sayA', 0.7], ['sayE', 0.65], ['sayO', 0.75], ['sayP', 0.6], ['sayE', 0.4], ['sayF', 0.5], ['sayA', 0.4], ['sayO', 0.45]];
const { clamp } = THREE.MathUtils;

export function initFaces(app) {
  const { camera } = app, reduced = matchMedia('(prefers-reduced-motion: reduce)'), minds = new WeakMap();
  const mindOf = (obj) => {
    let m = minds.get(obj);
    if (!m) minds.set(obj, m = { mood: null, look: null, talking: false, idleMood: 'happy', idleUntil: 0, now: new Float32Array(FACE.length), out: new Float32Array(FACE.length), blink: 0, nextBlink: 1 + Math.random() * 3, gaze: new THREE.Quaternion(), gazeW: 0, eyeX: 0, eyeY: 0, sacc: { x: 0, y: 0, next: 0 }, react: null, sound: 0, soundAt: 0, voice: 0 });
    return m;
  };
  const IDLE = ['happy', 'happy', 'curious', 'focused', 'happy', 'curious'];
  function targetMood(m, t) {
    if (m.react && t < m.react.until) return m.react.mood;
    if (m.talking) return 'talking';
    if (m.mood) return m.mood;
    if (t > m.idleUntil) { m.idleMood = IDLE[Math.floor(Math.random() * IDLE.length)]; m.idleUntil = t + 7 + Math.random() * 8; }
    return m.idleMood;
  }

  const at = new THREE.Vector3(), way = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Quaternion(), want = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  let time = 0;
  app.frameHooks.push((dt) => {
    if (!app.sit?.actors) return;
    time += dt;
    const still = reduced.matches || app.microLife === false;                // the Blinks and small movements switch (studio-extras.js)
    for (const [obj, actor] of app.sit.actors) {
      if (!actor.root.visible || !obj.userData.person) continue;
      const m = mindOf(obj), driven = app.sit.drives.has(obj), posing = app.sit.posing(obj);
      actor.root.updateMatrixWorld(true);
      actor.head.getWorldPosition(at);
      const height = 1.7 * Math.abs(actor.root.matrix.elements[5]) || 1.7, away = camera.position.distanceTo(at) / height * (camera.fov / 36);

      /* where they look: what the mind is looking at, or you when you come close and in front */
      const reacting = m.react && time < m.react.until, target = (reacting && m.react.look) || m.look || (!driven && !app.walking && away < 9 && app.gazeAt) || (!driven && away < 6 ? camera.position : null);
      let turn = 0, ex = 0, ey = 0;
      if (target && !posing && !still && obj !== app.possessed) {
        actor.head.parent.getWorldQuaternion(q);
        way.copy(target).sub(at); way.y -= 0.09 * height;                     // the eyes sit above the joint the head turns on
        way.applyQuaternion(inv.copy(q).invert());
        const yaw = Math.atan2(way.x, way.z), pitch = -Math.atan2(way.y, Math.hypot(way.x, way.z));
        if (Math.abs(yaw) < 1.75) {
          e.set(clamp(pitch, -0.45, 0.4), clamp(yaw, -1, 1), 0, 'YXZ');
          m.gaze.slerp(want.setFromEuler(e), 1 - Math.exp(-dt * 5));
          e.setFromQuaternion(m.gaze, 'YXZ');
          ex = clamp((yaw - e.y * m.gazeW * 0.85) / 0.6, -1, 1); ey = clamp((pitch - e.x * m.gazeW * 0.85) / 0.45, -1, 1);
          turn = 1;
        }
      }
      m.gazeW += (turn - m.gazeW) * (1 - Math.exp(-dt * 3));
      if (m.gazeW > 0.01) actor.head.quaternion.slerp(m.gaze, m.gazeW * 0.85);
      const mood = MOODS[targetMood(m, time)] ?? MOODS.happy;
      if (mood.talk && !still) actor.head.quaternion.multiply(q.setFromEuler(e.set(Math.sin(time * 4.3 + actor.phase) * 0.05, 0, 0)));
      app.livingBody.settle(actor, dt, away);
      if (away > 11) continue;                                               // too far to read a face

      const { now, out } = m, k = 1 - Math.exp(-dt * 6);
      for (let i = 0; i < now.length; i++) { now[i] += (mood.values[i] - now[i]) * k; out[i] = now[i]; }
      if (!still) {
        // blinking
        m.nextBlink -= dt;
        if (m.nextBlink <= 0) { m.blink = 0.16; m.nextBlink = Math.random() < 0.15 ? 0.26 : 2.2 + Math.random() * 3.6; }
        const shut = m.blink > 0 ? Math.sin((1 - m.blink / 0.16) * Math.PI) : 0; m.blink = Math.max(0, m.blink - dt);
        out[AT.blinkL] = Math.max(out[AT.blinkL], shut); out[AT.blinkR] = Math.max(out[AT.blinkR], shut);
        // eyes flick to a new spot every moment or two
        if (time > m.sacc.next) { m.sacc.x = (Math.random() - 0.5) * 0.22; m.sacc.y = (Math.random() - 0.5) * 0.14; m.sacc.next = time + 0.35 + Math.random() * 1.6; }
        ex = clamp(ex + m.sacc.x, -1, 1); ey = clamp(ey + m.sacc.y, -1, 1);
        out[AT.browInUp] += 0.05 * Math.max(0, Math.sin(time * 0.7 + actor.phase * 3)); out[AT.press] += 0.05 * Math.max(0, Math.sin(time * 0.43 + actor.phase));
        // words
        m.voice += ((mood.talk ? 1 : 0) - m.voice) * (1 - Math.exp(-dt * 9));
        if (m.voice > 0.02) {
          m.soundAt += dt * (6.5 + 2 * Math.sin(time * 1.3 + actor.phase));
          if (m.soundAt >= 1) { m.soundAt %= 1; m.sound = Math.floor(Math.random() * SOUNDS.length); m.was = m.next ?? 0; m.next = m.sound; }
          const [a, x] = SOUNDS[m.was ?? 0], [b, y] = SOUNDS[m.next ?? 0], t = m.soundAt * m.soundAt * (3 - 2 * m.soundAt), loud = m.voice * (0.65 + 0.35 * Math.sin(time * 2.1 + actor.phase));
          out[AT[a]] += x * (1 - t) * loud; out[AT[b]] += y * t * loud;
        }
      }
      const s = 1 - Math.exp(-dt * 26); m.eyeX += (ex - m.eyeX) * s; m.eyeY += (ey - m.eyeY) * s;      // quick, but never a jump
      out[AT.lookL] = Math.max(0, m.eyeX); out[AT.lookR] = Math.max(0, -m.eyeX); out[AT.lookD] = Math.max(0, m.eyeY); out[AT.lookU] = Math.max(0, -m.eyeY);
      for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i]);
      app.livingBody.express(actor, out);
    }
  });

  /* ------------------------------------------------------ noticing things */

  // A new model appearing nearby makes people start, look at it, then grow curious.
  // Picking someone makes them notice you; dropping them gives them a little fright.
  const known = new WeakSet();
  let primed = false, lastPicked = null;
  function react(obj, mood, look, seconds) { mindOf(obj).react = { mood, look: look?.clone() ?? null, until: time + seconds }; }
  app.frameHooks.push(() => {
    let fresh = null, count = 0;
    for (const o of app.world.children) { if (known.has(o)) continue; known.add(o); if (primed && !o.userData.person && !o.userData.hole) { fresh = o; count++; } }
    primed = true;
    if (count !== 1) return;                                                 // a whole scene arriving at once (opening, Undo) is not a surprise; one new thing is
    const spot = app.worldBox(fresh).getCenter(new THREE.Vector3());
    for (const [p, actor] of app.sit?.actors ?? []) {
      if (!actor.root.visible || p.position.distanceTo(spot) > 3.5 * (1.7 * Math.abs(actor.root.matrix.elements[5]) || 1.7)) continue;
      react(p, 'surprised', spot, 1.1 + Math.random() * 0.4);
      setTimeout(() => { if (mindOf(p).react?.mood === 'surprised') react(p, 'curious', spot, 2.2); }, 1300);
    }
  });
  app.refreshHooks.push(() => { const o = app.state.selected; if (o !== lastPicked && o?.userData.person) react(o, 'happy', camera.position, 2.2); lastPicked = o; });
  app.dropHooks.push((o) => { if (o?.userData.person) react(o, 'surprised', null, 0.9); });

  app.humans = {
    MOODS,
    setMood(obj, mood) { mindOf(obj).mood = MOODS[mood] ? mood : null; },
    mood(obj) { const m = mindOf(obj); return m.talking ? 'talking' : (m.mood ?? m.idleMood); },
    setLook(obj, point) { const m = mindOf(obj); m.look = point ? (m.look ?? new THREE.Vector3()).copy(point) : null; },
    setTalking(obj, on) { mindOf(obj).talking = !!on; },
    isTalking: (obj) => mindOf(obj).talking,
    react,
  };
}
