// Play Game (Alt+P): your scene turns into a game. You see your character from behind, run with real momentum, climb what is
// in the way, swing on a rope, ride zip lines, drive, tumble, slow time down and stop it for a picture.
//
//   W A S D  move     Shift  sprint     Space  jump, climb or let go     E  talk, use, rope or zip line
//   F  drive or get out     T  slow motion     C  photo     V  see through their eyes     R  tumble
//
// The walking itself, bumping into things and talking belong to humans-living.js, which asks here first in every picture.

import * as THREE from 'three';
import { makePerson } from './people.js';
import { again } from './human-cast.js';

const { PI } = Math, UP = new THREE.Vector3(0, 1, 0), V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, ease = (k, dt) => 1 - Math.exp(-k * dt), ROPE = 75, RIDE = /\b(car|truck|van|rover|taxi|bus|jeep|suv|ambulance|police|racer|kart|tractor|vehicle|hatchback|sedan|saloon|coupe)\b/i;
const ARMS_UP = [[0.16, 1, 0.12], [0.02, 1, 0.1]], TUCK = { legR: [[0.05, -0.85, 0.5], [0.02, -0.8, -0.6]], legL: [[0.05, -0.95, 0.15], [0.02, -0.85, -0.45]], spine: [0.08, 0, 0], head: [-0.15, 0] };
const HANG = { ...TUCK, armR: ARMS_UP, armL: ARMS_UP }, CLIMB = { armR: [[0.3, 0.3, 0.9], [-0.1, 0.7, 0.7]], armL: [[0.3, 0.1, 0.95], [-0.1, 0.5, 0.8]], legR: [[0.05, -0.3, 0.95], [0.02, -1, -0.1]], legL: [[0.05, -1, 0], [0.02, -0.95, -0.35]], spine: [0.35, 0, 0], head: [-0.2, 0] };

export function initPlayRuntime(app) {
  const { $, state, scene, world, camera, renderer, raycaster } = app, hooks = app.playHooks;
  let sp = null, third = localStorage.getItem('techsparxView') !== 'first', slow = false, swap = false, me = null, shake = 0, headY = 0;
  const kept = new Map(), a = V3(), b = V3(), c = V3(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion();
  const remember = (o) => { if (!kept.has(o)) kept.set(o, { p: o.position.clone(), q: o.quaternion.clone(), v: o.visible }); };      // put back when the game stops

  /* ------------------------------------------------------------------- sounds */
  let ctx = null;
  function sfx(name) {
    if ($('#playSound')?.getAttribute('aria-pressed') === 'false') return;
    try {
      ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); const t = ctx.currentTime;
      const tone = (type, f0, f1, at, len, loud) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + at + len); g.gain.setValueAtTime(loud, t + at); g.gain.exponentialRampToValueAtTime(0.001, t + at + len); o.connect(g).connect(ctx.destination); o.start(t + at); o.stop(t + at + len); };
      const hiss = (len, cut, loud) => { const n = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = n; f.type = 'lowpass'; f.frequency.value = cut; g.gain.value = loud; s.connect(f).connect(g).connect(ctx.destination); s.start(t); };
      ({ coin() { tone('square', 988, 988, 0, 0.08, 0.05); tone('square', 1319, 1319, 0.08, 0.3, 0.05); }, boom() { hiss(1.1, 900, 0.7); tone('sine', 110, 30, 0, 0.6, 0.5); }, rope() { hiss(0.25, 5000, 0.15); tone('triangle', 300, 900, 0, 0.15, 0.08); }, slow() { tone('sine', 500, 90, 0, 0.6, 0.15); }, fast() { tone('sine', 110, 520, 0, 0.35, 0.12); }, chime() { [523, 659, 784].forEach((f, i) => tone('sine', f, f, i * 0.1, 0.5, 0.1)); }, horn() { tone('sawtooth', 392, 390, 0, 0.45, 0.06); tone('sawtooth', 494, 492, 0, 0.45, 0.06); }, jump() { tone('sine', 220, 720, 0, 0.22, 0.15); }, thud() { hiss(0.25, 260, 0.6); }, snap() { hiss(0.06, 9000, 0.3); }, thunder() { hiss(3, 240, 0.9); } })[name]?.();
    } catch { /* no sound here */ }
  }
  app.onThunder = () => setTimeout(() => { if (app.walking || app.openMap?.driving) sfx('thunder'); }, 400 + Math.random() * 1500);

  /* ------------------------------------------------------------ what is around */
  const solid = (o) => o.visible && !o.userData.hole && !o.userData.person && !o.userData.ownWorld && !o.userData.socket && o !== me?.obj;
  // the first thing a straight line meets: a shape, or the outside of a house on the map
  function look(from, dir, far) {
    raycaster.set(from, dir); raycaster.far = far; let best = null;
    for (const hit of raycaster.intersectObjects(world.children.filter(solid), false)) { best = hit.point.clone(); break; }
    raycaster.far = Infinity;
    const top = app.openMap?.town?.topAt; if (top) for (let s = 1.5, end = best ? best.distanceTo(from) : far; s < end; s += 0.5) { c.copy(from).addScaledVector(dir, s); if (c.y < top(c.x, c.z)) return c.clone(); }
    return best;
  }
  const ahead = (you, up = 0, side = 0) => V3(-Math.sin(you.yaw + side) * Math.cos(you.pitch + up), Math.sin(you.pitch + up), -Math.cos(you.yaw + side) * Math.cos(you.pitch + up));
  const chest = (you) => V3(you.obj.position.x, you.feet + you.tall * 0.72, you.obj.position.z);
  function anchorFor(you) {                                      // where you look, or a little above and beside it
    const from = camera.position.clone();
    for (const [u, s] of [[0, 0], [0.15, 0], [0.3, 0], [0.3, 0.15], [0.3, -0.15], [0.5, 0], [0.5, 0.35], [0.5, -0.35], [0.75, 0]]) { if (you.pitch + u > 1.3) continue; const p = look(from, ahead(you, u, s), ROPE); if (p && p.y > you.feet + 3.2 && p.distanceTo(chest(you)) > 4) return p; }
    return null;
  }
  const wire = (you) => { const p = chest(you); let best = null, near = 3.4; for (const z of app.openMap?.town?.zips ?? []) for (const [from, to] of [[z.a, z.b], [z.b, z.a]]) { if (to.y > from.y + 0.5) continue; const d = Math.hypot(from.x - p.x, (from.y - p.y) * 0.6, from.z - p.z); if (d < near) { near = d; best = { from, to }; } } return best; };
  function wheels(you) {                                         // the nearest thing with a steering wheel
    const at = you.obj.position; let best = null, near = 4.2;
    for (const o of world.children) { if (!solid(o)) continue; const cards = o.userData.blueprint, s = app.currentSize(o); if (!cards?.some?.((k) => k.do === 'drive') && !(RIDE.test(o.userData.name ?? '') && Math.max(s.x, s.z) > 0.8)) continue; const box = app.worldBox(o), d = Math.hypot(clamp(at.x, box.min.x, box.max.x) - at.x, clamp(at.z, box.min.z, box.max.z) - at.z); if (d < near && Math.abs(box.min.y - you.feet) < 2.5) { near = d; best = { o }; } }
    const car = app.openMap?.town?.carNear?.(at.x, at.z, near + 1.4); if (car && Math.abs((car.y ?? you.feet) - you.feet) < 2.5 && (!best || Math.hypot(car.x - at.x, car.z - at.z) - 1.6 < near)) best = { car };
    return best;
  }

  /* --------------------------------------------------------------------- rope */
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.6 })), hook = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), new THREE.MeshStandardMaterial({ color: 0xffb454, metalness: 0.7, roughness: 0.3 }));
  cord.visible = hook.visible = false; cord.frustumCulled = false; cord.raycast = hook.raycast = () => {}; scene.add(cord, hook); app.overlays.push(cord, hook);
  function drawCord(you) {
    const on = sp?.type === 'swing'; cord.visible = hook.visible = on; if (!on) return;
    a.set(you.obj.position.x, you.feet + you.tall * 1.12, you.obj.position.z); b.copy(sp.at).sub(a); cord.position.copy(a); cord.scale.set(1, b.length() * Math.min(1, sp.t * 6), 1); cord.quaternion.setFromUnitVectors(UP, b.normalize()); hook.position.copy(sp.at);
  }
  function grapple(point = null) {
    const you = me; if (!you || sp) return false; const at = point ?? anchorFor(you); if (!at) return false;
    sp = { type: 'swing', at: at.clone(), len: at.distanceTo(chest(you)), v: V3(you.v.x, you.air ? -you.fall : 1.5, you.v.z).multiplyScalar(1.1), t: 0 }; you.air = true; sfx('rope'); pills(); return true;
  }
  function letGo(you, hop = 0) {
    const v = sp.v ?? V3(); you.v.set(v.x, 0, v.z); you.air = true; you.fall = -v.y - hop; sp = null; you.face = undefined; pills();
  }

  /* ----------------------------------------------------------- your own tumble */
  // The ragdoll has muscles: arms reach out towards the fall, knees come up, and strength fades until you lie still.
  function tumble(push = null, seconds = 2.2) {
    const you = me, kit = app.playKit?.doll; if (!you || !kit || sp?.type === 'doll' || sp?.type === 'car') return;
    remember(you.obj); const v = push ?? V3(you.v.x, you.air ? -you.fall : 1.2, you.v.z).multiplyScalar(1.4), f = { home: { p: you.obj.position.clone() }, base: you.feet, high: undefined, rig: null }; f.doll = kit.make(you.obj, v);
    sp = { type: 'doll', f, t: 0, calm: 0, seconds }; you.air = false; you.fall = 0; you.v.set(0, 0, 0); hooks.clear(); sfx('thud'); pills();
  }
  function brace(d, h) {
    const { now, was, k } = d, s = clamp(1.25 - sp.t * 0.42, 0.12, 1), hip = now.hip, go = a.copy(hip).sub(was.hip).divideScalar(h), speed = go.length(), low = hip.y - app.playHooks.ground(hip.x, hip.z, hip.y) < 0.5 * k;
    if (speed < 0.4) return; go.divideScalar(speed); const w = ease((low ? 4 : 11) * s * Math.min(1, speed / 3), h);
    const pull = (j, x, y, z) => { b.set(x, y, z).sub(now[j]).multiplyScalar(w); now[j].add(b); was[j].addScaledVector(b, 0.75); };
    for (const S of ['R', 'L']) { const sh = now[`sh${S}`], hj = now[`h${S}`]; pull(`ha${S}`, sh.x + go.x * 0.45 * k, sh.y + go.y * 0.3 * k + 0.08, sh.z + go.z * 0.45 * k); if (!low) pull(`kn${S}`, hj.x + go.x * 0.3 * k, hj.y - 0.18 * k, hj.z + go.z * 0.3 * k); }
    pull('head', now.neck.x - go.x * 0.06, now.neck.y + 0.25 * k, now.neck.z - go.z * 0.06);      // the head stays up as long as it can
  }

  /* -------------------------------------------------------- your own turn to move */
  function rig(you) {
    if (sp?.type === 'swing' || sp?.type === 'zip') return { rig: HANG, key: 'hang', full: true };
    if (sp?.type === 'climb') return { rig: CLIMB, key: 'climb', full: true };
    if (sp?.type === 'doll' && sp.f.rig) return { rig: sp.f.rig, key: 'doll', full: true };
    return null;
  }
  const bump = (you) => { const at = you.obj.position, x = at.x, z = at.z; app.living?.collide(at, you.feet, you.r, you.tall * 0.95, you.obj); app.openMap?.collide(at, you.feet, you.r, you.tall); return Math.hypot(at.x - x, at.z - z) > 1e-4; };
  function move(you, dt, held) {
    me = you; you.third = third || !!sp; you.face = undefined;
    if (app.photoOn) return 'still';
    if (!sp) return null;
    const at = you.obj.position; sp.t += dt;
    if (sp.type === 'swing') {
      const v = sp.v, from = a.copy(at).clone(), f = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), s = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0);
      v.y -= 9.8 * dt; v.x += (-Math.sin(you.yaw) * f + Math.cos(you.yaw) * s) * 7 * dt; v.z += (-Math.cos(you.yaw) * f - Math.sin(you.yaw) * s) * 7 * dt; v.multiplyScalar(Math.exp(-0.06 * dt));
      sp.len = Math.max(3, sp.len - (held.has('run') ? 9 : sp.t < 0.5 ? 7 : 1.2) * dt);
      const p = chest(you).addScaledVector(v, dt), rope = b.copy(p).sub(sp.at), d = rope.length();
      if (d > sp.len) { rope.divideScalar(d); p.copy(sp.at).addScaledVector(rope, lerp(d, sp.len, ease(18, dt))); const out = v.dot(rope); if (out > 0) v.addScaledVector(rope, -out); }
      at.x = p.x; at.z = p.z; you.feet = p.y - you.tall * 0.72;
      if (bump(you)) { v.x = lerp(v.x, (at.x - from.x) / Math.max(dt, 1e-3), 0.6); v.z = lerp(v.z, (at.z - from.z) / Math.max(dt, 1e-3), 0.6); }
      app.openMap?.keep(at, from);
      const g = hooks.ground(at.x, at.z, you.feet); you.v.set(v.x, 0, v.z); if (Math.hypot(v.x, v.z) > 0.5) you.face = Math.atan2(v.x, v.z);
      if (you.feet <= g) { you.feet = g; if (sp.t > 0.45 && v.y < 0.5) { sp = null; you.air = false; you.fall = 0; pills(); } else v.y = Math.max(v.y, 0.6); }
      return 'swing';
    }
    if (sp.type === 'zip') {
      const long = sp.from.distanceTo(sp.to); sp.speed = Math.min(15, sp.speed + (2.5 + ((sp.from.y - sp.to.y) / long) * 9.8) * dt); sp.at += (sp.speed * dt) / long;
      const k = Math.min(1, sp.at), sag = Math.sin(k * PI) * long * 0.012; b.lerpVectors(sp.from, sp.to, k); const near = ease(sp.t < 0.35 ? 9 : 60, dt);
      at.x = lerp(at.x, b.x, near); at.z = lerp(at.z, b.z, near); you.feet = lerp(you.feet, b.y - sag - you.tall * 1.2, near);
      sp.v.copy(sp.to).sub(sp.from).normalize().multiplyScalar(sp.speed); you.v.set(sp.v.x, 0, sp.v.z); you.face = Math.atan2(sp.v.x, sp.v.z);
      if (sp.at >= 0.985) { sp.v.multiplyScalar(0.35); letGo(you, 1); }
      return 'zip';
    }
    if (sp.type === 'climb') {
      const k = Math.min(1, sp.t / sp.long), up = Math.min(1, k * 1.5), on = clamp((k - 0.4) / 0.6, 0, 1); you.feet = lerp(sp.from.y, sp.to.y, up * up * (3 - 2 * up)); at.x = lerp(sp.from.x, sp.to.x, on); at.z = lerp(sp.from.z, sp.to.z, on); you.face = sp.face;
      if (k >= 1) { you.v.set(Math.sin(sp.face), 0, Math.cos(sp.face)).multiplyScalar(sp.keep); you.air = false; you.fall = 0; sp = null; }
      return 'climb';
    }
    if (sp.type === 'doll') {
      const { f } = sp; app.playKit.doll.step(you.obj, f, dt, brace); app.sit.drives.set(you.obj, { rig: f.rig, key: 'doll', full: true });
      const { hip } = f.doll.now, moving = hip.distanceTo(f.doll.was.hip) / Math.max(dt / Math.max(1, Math.round(dt * 120)), 1e-4); sp.calm = moving < 0.5 ? sp.calm + dt : 0; you.feet = hooks.ground(hip.x, hip.z, hip.y); view(you, dt, hip);
      if ((sp.calm > 0.6 && sp.t > 1.2) || sp.t > sp.seconds + 2.5) { sp = null; at.set(hip.x, you.feet + you.off, hip.z); bump(you); you.body = you.yaw + PI; you.v.set(0, 0, 0); app.setRotation(you.obj, q.setFromAxisAngle(UP, you.body)); app.sit.drives.delete(you.obj); pills(); }
      return 'body';
    }
    if (sp.type === 'car') { drive(you, dt, held); return 'car'; }
    return null;
  }

  /* ---- Space: over it, onto it, or just up */
  function jump(you) {
    if (sp?.type === 'swing' || sp?.type === 'zip') { letGo(you, 3.2); sfx('jump'); return true; }
    if (sp) return true;
    const at = you.obj.position, yaw = third && you.v.length() > 0.3 ? Math.atan2(you.v.x, you.v.z) : you.yaw + PI, fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const d of [0.45, 0.75, 1.05]) for (const reach of [2.3, 1.5, 0.75]) {
      const x = at.x + fx * (you.r + d), z = at.z + fz * (you.r + d), top = hooks.ground(x, z, you.feet + reach - 0.42), rise = top - you.feet; if (rise < 0.5 || rise > 2.35) continue;
      if (Math.abs(hooks.ground(x + fx * 0.35, z + fz * 0.35, top) - top) > 0.6 && rise > 1.3) continue;      // too thin to stand on
      sp = { type: 'climb', t: 0, long: 0.28 + rise * 0.2, from: V3(at.x, you.feet, at.z), to: V3(x + fx * 0.25, top, z + fz * 0.25), face: yaw, keep: Math.min(you.v.length(), 4) }; return true;
    }
    if (!you.air) { you.air = true; you.fall = -(third ? 4.2 + Math.min(1.2, you.v.length() * 0.2) : 3.6); }
    return true;
  }
  function landed(you, hard) { if (hard > 5) { shake = Math.min(0.09, hard * 0.006); sfx('thud'); } if (hard > 13.5) tumble(V3(you.v.x, 1.5, you.v.z)); }

  /* ------------------------------------------------------------------- driving */
  function getIn() {
    const you = me; if (!you) return false; if (sp?.type === 'car') { getOut(); return true; }
    if (sp) return true; const w = wheels(you); if (!w) { app.toast('Walk up to a car, then press F.'); return true; }
    if (w.car) { mapCar(you, w.car); return true; }
    const { o } = w, size = app.currentSize(o), box = app.worldBox(o); remember(o); remember(you.obj);
    const axis = size.x > size.z ? V3(1, 0, 0) : V3(0, 0, 1); if (o.userData.blueprint?.some?.((k) => k.flip)) axis.negate(); const f = axis.clone().applyQuaternion(o.quaternion).setY(0).normalize();
    sp = { type: 'car', o, t: 0, v: 0, steer: 0, vy: 0, yaw: Math.atan2(f.x, f.z), yaw0: Math.atan2(f.x, f.z), q0: o.quaternion.clone(), lift: o.position.y - box.min.y, feet: box.min.y, long: Math.max(size.x, size.z), wide: Math.min(size.x, size.z), tall: box.max.y - box.min.y, tilt: 0 };
    you.obj.visible = false; you.yaw = sp.yaw + PI; you.pitch = -0.12; sfx('snap'); pills(); app.toast('W and S to go and stop, A and D to steer, Space to brake, F to get out.'); return true;
  }
  function drive(you, dt, held) {
    const s = sp, { o } = s; if (o.parent !== world) { getOut(); return; }
    const go = held.has('f'), back = held.has('b'), top = 24, force = you.brake > 0 ? -Math.sign(s.v) * 16 : go ? (s.v < 0 ? 14 : 8 * (1 - s.v / top)) : back ? (s.v > 0.3 ? -14 : -4 * (1 + s.v / 7)) : -Math.sign(s.v) * 1.4; you.brake = Math.max(0, (you.brake ?? 0) - dt);
    const next = s.v + (force - s.v * 0.05) * dt; s.v = !go && !back && Math.sign(next) !== Math.sign(s.v) ? 0 : next; s.steer = lerp(s.steer, ((held.has('l') ? 1 : 0) - (held.has('r') ? 1 : 0)) * lerp(0.58, 0.13, clamp(Math.abs(s.v) / 20, 0, 1)), ease(6, dt));
    const turn = (s.v / Math.max(1.2, s.long * 0.62)) * Math.tan(s.steer) * dt; s.yaw += turn; you.yaw += turn; if (Math.abs(s.v) > 3) { const want = s.yaw + PI; you.yaw += Math.atan2(Math.sin(want - you.yaw), Math.cos(want - you.yaw)) * ease(1.6, dt); }
    const at = o.position, from = at.clone(), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw); at.x += fx * s.v * dt; at.z += fz * s.v * dt; const px = at.x, pz = at.z, r = Math.max(0.35, s.wide * 0.5);
    app.living?.collide(at, s.feet, r, s.tall, o); app.openMap?.collide(at, s.feet, r, s.tall); app.openMap?.town?.bump?.(at, r); if (Math.hypot(at.x - px, at.z - pz) > 0.01) { if (Math.abs(s.v) > 7) { sfx('thud'); shake = 0.06; } s.v *= 0.55; }
    if (app.openMap) app.openMap.keep(at, from, 0.35); else { const edge = app.FLOOR_SIZE * 1.5; at.x = clamp(at.x, -edge, edge); at.z = clamp(at.z, -edge, edge); }
    o.visible = false; const w = s.long * 0.35, g1 = hooks.ground(at.x + fx * w, at.z + fz * w, s.feet + 0.3), g2 = hooks.ground(at.x - fx * w, at.z - fz * w, s.feet + 0.3), g = (g1 + g2) / 2; o.visible = true;
    if (s.feet > g + 0.15) { s.vy -= 9.8 * dt; s.feet = Math.max(g, s.feet + s.vy * dt); if (s.feet === g) s.vy = 0; } else { const y = s.feet; s.feet = lerp(s.feet, g, ease(14, dt)); s.vy = clamp((s.feet - y) / Math.max(dt, 1e-3), 0, 9); }
    s.tilt = lerp(s.tilt, Math.atan2(g1 - g2, w * 2), ease(8, dt)); at.y = s.feet + s.lift;
    q.setFromAxisAngle(b.set(fz, 0, -fx), -s.tilt); o.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, s.yaw - s.yaw0)).multiply(s.q0); o.updateMatrixWorld(true);
    you.obj.position.x = at.x; you.obj.position.z = at.z; you.feet = s.feet; you.v.set(fx * s.v, 0, fz * s.v); you.face = s.yaw;
    if (Math.abs(s.v) > 3 && app.combat) app.combat.hit(a.set(at.x + fx * s.long * 0.5, s.feet + 0.8, at.z + fz * s.long * 0.5), s.wide * 0.5, 60, b.set(fx, 0.35, fz).multiplyScalar(Math.abs(s.v)));
  }
  function getOut() {
    const you = me, s = sp; sp = null; if (!you || !s) return; you.obj.visible = true; const at = you.obj.position, side = s.wide * 0.5 + 0.6; at.x = s.o.position.x + Math.cos(s.yaw) * side; at.z = s.o.position.z - Math.sin(s.yaw) * side; you.v.set(0, 0, 0); you.feet = hooks.ground(at.x, at.z, s.feet + 0.5); bump(you); pills();
  }
  // Cars of the open world have their own suspension, lights and mirrors (open-world.js), so you hand over to them.
  function mapCar(you, car) {
    const who = you.obj, { town } = app.openMap, lent = town.borrow(car); if (!lent) return; remember(who); swap = true; app.unpossess();
    who.visible = false; pills();
    const back = (at) => {
      lent.back(at); who.visible = true; const x = at.x + Math.sin(at.yaw) * 1.7, z = at.z + Math.cos(at.yaw) * 1.7, low = app.worldBox(who).min.y; who.position.set(x, who.position.y - low + app.openMap.groundAt(x, z, at.y + 1), z); app.setRotation(who, q.setFromAxisAngle(UP, at.yaw + PI / 2)); who.updateMatrixWorld(true); app.possess(who, true); swap = false; pills();
    };
    app.drive.enter({ car: lent.car, after: (at) => setTimeout(() => (app.openMap?.town === town ? back(at) : (swap = false, who.visible = true, finish())), 0) });
    if (!app.drive.ride) back({ x: car.x, y: car.y ?? 0, z: car.z, yaw: car.yaw });
  }

  /* -------------------------------------------------------- slow motion, photos */
  app.timeScale = 1;
  function slowmo(on = !slow, seconds = 0) { if (slow !== on) sfx(on ? 'slow' : 'fast'); slow = on; clearTimeout(slowmo.timer); if (on && seconds) slowmo.timer = setTimeout(() => slowmo(false), seconds * 1000); document.body.classList.toggle('slowmo', on); pills(); }
  app.frameHooks.push(() => { const want = app.photoOn ? 0 : slow && (app.walking || app.openMap?.driving) ? 0.22 : 1; app.timeScale = Math.abs(want - app.timeScale) < 0.01 ? want : lerp(app.timeScale, want, 0.18); });
  let shadeWas = null;
  window.addEventListener('pointermove', (e) => { if (app.photoOn && (e.movementX || e.movementY)) app.photoAim = performance.now(); }, true);      // the picture starts again once you have framed it
  function photo(on = !app.photoOn) {
    if (on === !!app.photoOn) return; app.photoOn = on; document.body.classList.toggle('photo-mode', on); sfx('snap');
    if (on) { app.timeScale = 0; if (!app.openMap && app.shading && app.shading.mode !== 'spark') { shadeWas = app.shading.mode; app.shading.set('spark'); } app.toast(app.openMap ? 'Time stands still. Enter saves the picture, C goes back.' : 'Hold still: rays of light build up the picture. Enter saves it, C goes back.'); } else { if (shadeWas) app.shading.set(shadeWas); shadeWas = null; app.timeScale = 1; app.holdStill = false; }
    pills();
  }
  function shoot() {                                             // what is on the screen, drawn once more so that it can be read
    if (!app.openMap && app.photoOn && app.shading?.samples > 0) return keep_();
    const was = renderer.getPixelRatio(), size = renderer.getDrawingBufferSize(new THREE.Vector2()), more = Math.min(2, 3840 / Math.max(size.x, 1)); if (more > 1.1) { renderer.setPixelRatio(was * more); app.graphics?.resize?.(); }
    try { app.renderFrame ? app.renderFrame() : renderer.render(scene, camera); keep_(); } finally { if (more > 1.1) { renderer.setPixelRatio(was); app.graphics?.resize?.(); } }
  }
  function keep_() { if (app.photoOn && app.renderFrame && !app.openMap) app.renderFrame(); const el = app.rayTrace?.canvas ?? renderer.domElement, out = document.createElement('canvas'); out.width = el.width; out.height = el.height; out.getContext('2d').drawImage(el, 0, 0); out.toBlob((blob) => { if (blob) blob.arrayBuffer().then((data) => app.saveFile(data, 'techsparx-photo.png', 'image/png')); }); }

  /* ---------------------------------------------------------------- the camera */
  function view(you, dt, at = you.obj.position) {
    const car = sp?.type === 'car' ? sp : null, k = you.tall / 1.8, eye = car ? car.feet + Math.max(1.1, car.tall * 0.9) : sp?.type === 'doll' ? at.y + 0.5 : you.feet + you.tall * 0.88; headY = Math.abs(headY - eye) > 3 ? eye : lerp(headY, eye, ease(14, dt));
    const head = c.set(at.x, headY, at.z).clone(), f = ahead(you), side = car ? 0 : 0.42 * k; head.x += Math.cos(you.yaw) * side; head.z -= Math.sin(you.yaw) * side;
    const want = car ? 3.2 + car.long * 1.15 : (sp ? 4.6 : 2.9 + Math.min(1, you.v.length() * 0.09)) * k; let far = want;
    raycaster.set(head, b.copy(f).negate()); raycaster.far = want + 0.2; const hit = raycaster.intersectObjects(world.children.filter((o) => solid(o) && o !== car?.o && !o.userData.ground && !o.userData.play), false)[0]; raycaster.far = Infinity; if (hit) far = Math.max(0.5, hit.distance - 0.2);
    for (let s = 0.4; s < far; s += 0.25) { a.copy(head).addScaledVector(f, -s); const low = Math.max(app.openMap?.terrainAt?.(a.x, a.z) ?? 0, app.terrain?.heightAt(a.x, a.z) ?? 0), x = a.x, z = a.z; if (a.y < low + 0.18) { far = Math.max(0.4, s - 0.2); break; } if (app.openMap && app.openMap.collide(a, a.y - 0.2, 0.12, 0.4) && Math.hypot(a.x - x, a.z - z) > 0.02) { far = Math.max(0.4, s - 0.25); break; } }
    you.far = you.far === undefined || far < you.far ? far : lerp(you.far, far, ease(5, dt));
    shake *= Math.exp(-7 * dt); camera.position.copy(head).addScaledVector(f, -you.far); if (shake > 0.002) camera.position.y += Math.sin(performance.now() * 0.06) * shake;
    camera.quaternion.setFromEuler(eul.set(you.pitch, you.yaw, 0, 'YXZ')); app.controls.target.copy(head);
    const fov = lerp(60, 74, clamp((sp?.v?.length?.() ?? Math.abs(car?.v ?? you.v.length())) / 20, 0, 1)); if (Math.abs(camera.fov - fov) > 0.1) { camera.fov = lerp(camera.fov, fov, ease(4, dt)); camera.updateProjectionMatrix(); }
    app.livingBody.bare(you.obj, you.far < 0.7);
  }

  /* ------------------------------------------------------- start, stop and keys */
  const bar = document.createElement('div'); bar.id = 'playPills'; bar.hidden = true; $('#stage').append(bar);
  const score = document.createElement('div'); score.id = 'playScore'; score.hidden = true; score.innerHTML = '<b>0</b> points'; $('#stage').append(score);
  let points = 0;
  function pills() {
    bar.hidden = !me && !swap; if (bar.hidden) return;
    const car = sp?.type === 'car' || app.openMap?.driving, hang = sp?.type === 'swing' || sp?.type === 'zip';
    const list = app.photoOn ? [['Enter', 'Save Picture'], ['C', 'Back to the Game']] : car ? [['WASD', 'Drive'], ['Space', 'Brake'], ['F', 'Get Out']] : hang ? [['WASD', 'Swing'], ['Shift', 'Pull In'], ['Space', 'Let Go']] : [['WASD', 'Move'], ['Shift', 'Sprint'], ['Space', 'Jump / Climb'], ['E', 'Use / Grapple'], ['F', 'Drive'], ['T', 'Slow-Mo', slow], ['C', 'Photo'], ['V', third ? 'First Person' : 'Third Person']];
    bar.replaceChildren(...list.map(([k, n, on]) => { const p = document.createElement('span'); if (on) p.className = 'on'; p.append(Object.assign(document.createElement('kbd'), { textContent: k }), n); return p; }));
  }
  function addScore(n) { points += n; score.hidden = false; score.querySelector('b').textContent = points; score.classList.remove('pop'); void score.offsetWidth; score.classList.add('pop'); sfx('coin'); }

  hooks.enter.push((you) => { me = you; you.third = third; headY = you.feet + you.tall * 0.88; if (!swap) { points = 0; score.hidden = true; remember(you.obj); app.playPhysics?.prepare(); app.blueprints?.begin?.(); } document.body.classList.add('playing-game'); pills(); });
  hooks.leave.push((you) => { if (sp?.type === 'car') you.obj.visible = true; if (sp?.type === 'doll') app.setRotation(you.obj, q.setFromAxisAngle(UP, you.yaw + PI)); sp = null; me = null; drawCord(you); if (app.photoOn) photo(false); if (!swap) finish(); });
  function finish() {
    slow = false; app.timeScale = 1; document.body.classList.remove('playing-game', 'slowmo'); score.hidden = true; bar.hidden = true; app.blueprints?.end?.(); app.playPhysics?.clear();
    for (const [o, k] of kept) if (o.parent === world) { o.position.copy(k.p); o.quaternion.copy(k.q); o.visible = k.v; o.updateMatrixWorld(true); } kept.clear();
  }
  hooks.frame.push((you) => { drawCord(you); });
  hooks.key.push((key, you) => {
    if (app.photoOn) { if (key === 'c') photo(false); else if (key === 'enter') shoot(); return true; }
    if (key === 'c') { photo(true); return true; } if (key === 't') { slowmo(); return true; } if (key === 'f') return getIn();
    if (sp?.type === 'car') { if (key === ' ') { you.brake = 0.5; return true; } return key !== 'm' && key !== 'p'; }
    if (key === ' ') return jump(you);
    if (key === 'v') { third = !third; localStorage.setItem('techsparxView', third ? 'third' : 'first'); pills(); return true; }
    if (key === 'r') { tumble(); return true; }
    if (key === 'e') {
      if (sp?.type === 'swing' || sp?.type === 'zip') { letGo(you, 2); return true; } if (sp) return true;
      if (app.blueprints?.use?.(you)) return true;
      const z = wire(you); if (z) { sp = { type: 'zip', ...z, t: 0, at: 0, speed: Math.max(4, you.v.length()), v: V3() }; you.air = true; sfx('rope'); pills(); return true; }
      if (hooks.partner()) return false;
      if (grapple()) return true; app.toast('Look up at something tall and close, then press E to throw your rope.'); return true;
    }
    return false;
  });
  async function play() {
    if (app.openMap?.driving) { app.drive.leave(); return; } if (app.walking) { app.unpossess(); return; } if (state.busy || state.presenting) return;
    const person = (o) => !!o?.userData.person && !o.userData.hole && !o.userData.target && o.visible; let who = person(state.selected) ? state.selected : world.children.find(person);
    if (!who) {
      if (!await again()) { app.toast('Your character could not be loaded. Check your connection and try again.'); return; }
      const p = window.TechSparxHumans.newcomer('leo'); who = app.spawn(makePerson(p), 'Player', { person: p }) ?? world.children.findLast(person); if (!who) return;
      const at = app.game.start; if (at) { who.position.x = at[0]; who.position.z = at[1]; who.updateMatrixWorld(true); }
      await new Promise((r) => setTimeout(r, 250));
    }
    document.activeElement?.blur?.(); app.possess(who, true);
    if (me && app.openMap && !world.children.some((o) => o.userData.play?.type === 'spawn')) { const { position: p } = me.obj; me.feet = app.openMap.groundAt(p.x, p.z, 1e4); if (app.game.face !== null) me.yaw = app.game.face; }
  }
  window.addEventListener('keydown', (e) => { if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat || e.code !== 'KeyP') return; e.preventDefault(); e.stopImmediatePropagation(); play(); }, true);
  app.game = { rig, move, view, landed, play, grapple, tumble, slowmo, photo, shoot, sfx, addScore, remember, getIn, look, start: null, face: null, get on() { return !!me || swap; }, get swapping() { return swap; }, get you() { return me; }, get special() { return sp?.type ?? null; } };
  app.commands?.push({ name: 'Play Game (Alt+P)', run: play });
}
