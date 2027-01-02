// What moves along the road you drew: traffic, your own car, and people out for a walk.
//
//   Cars     each driver keeps a lane, leaves a gap that grows with speed, eases off early and stops for whatever is ahead:
//            other cars, you on foot, and your car. Shapes and paint come from motor.js.
//   People   Yuka steers them (yuka.js, a small library for game characters): they follow the pavement, keep their distance
//            from each other and step away from your car. If Yuka cannot be downloaded they follow the pavement by themselves.

import * as THREE from 'three';
import { clamp, lerp, rng } from './open-world.js';
import { crowdBodies } from './crowd.js';
import { ready } from './human-cast.js';

const { PI } = Math, TAU = PI * 2, UP = new THREE.Vector3(0, 1, 0), HALF = 8, WALK = 11.6, KERB = 0.15, LANES = [2.05, 5.75];

/* -------------------------------------------------------------------- traffic */

export async function buildTraffic(kit, own, cars) {
  const { app, level: L, shared, updates, pause, group } = kit, { buildMotor, motorPaint, MOTORS } = kit.motors ?? await import('./motor.js'), r = rng(515);
  const kinds = ['saloon', 'hatch', 'cruiser', 'van', 'coupe'], often = [30, 26, 26, 8, 10], coats = ['#e6e7e6', '#0d0e10', '#3a3d41', '#9a9ea2', '#14233d', '#5a1115', '#23372f', '#7c2a14', '#c9a512', '#2d4c66'];
  const skins = motorPaint(shared), tone = new THREE.Color(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), eul = new THREE.Euler(0, 0, 0, 'YZX'), spot = {};
  kit.mirrors.push(skins.near, skins.far, skins.glass);
  const share = (base, n, mat, cast) => {
    const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a); g.setIndex(base.index); g.boundingSphere = base.boundingSphere;
    g.setAttribute('aCoat', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLive', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    const m = new THREE.InstancedMesh(g, mat, n); m.count = 0; m.frustumCulled = false; m.userData.whole = 0; kit.add(m, { cast }); return m;
  };
  const write = (m, x, y, z, yaw, pitch, roll, c) => { const k = m.count++, A = m.geometry.attributes; if (k >= m.instanceMatrix.count) { m.count--; return; } m.setMatrixAt(k, m4.compose(p4.set(x, y, z), q4.setFromEuler(eul.set(roll, yaw, pitch)), one)); A.aLive.setXYZW(k, c.live[0], c.live[1], c.live[2], kit.motors ? yaw : c.live[3]); A.aCoat.setXYZ(k, ...c.coat); };
  const done = (m) => { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = m.geometry.attributes.aLive.needsUpdate = m.geometry.attributes.aCoat.needsUpdate = true; };
  const fleet = [];
  for (const k of kinds) {
    const mid = buildMotor(k, L.id === 'balanced' ? 0.2 : 0.35); await pause(); const far = buildMotor(k, 0.08); await pause(); const run = { k, mid, near: share(mid.body, 10, skins.near, true), pane: share(mid.glass, 10, skins.glass, false), far: share(far.body, 40, skins.far, true) };
    run.pane.renderOrder = 3; run.pane.receiveShadow = false; app.overlays.push(run.pane); fleet.push(run);
  }
  const DRIVERS = [{ top: 11, gap: 2, go: 1.3, stop: 2 }, { top: 14, gap: 1.5, go: 1.8, stop: 2.6 }, { top: 17, gap: 1.1, go: 2.6, stop: 3.2 }];
  let shown = true, parked = [];
  function lay() {                                               // new road: everyone is spread along it afresh
    cars.length = 0; parked = own.plan.cars.map(([x, z, yaw, k], i) => ({ kind: Math.round(k) % kinds.length, x, z, yaw, y: null, coat: tone.set(coats[(i * 3 + 5) % coats.length]).toArray(), live: [0, 0, 0, 1], parked: true }));
    const road = own.road; if (!road || !shown) return;
    const n = Math.round(Math.min(L.cars, road.long / 22) * own.plan.traffic);
    for (let i = 0; i < n; i++) {
      let pickd = r() * 100, k = often.findIndex((w) => (pickd -= w) < 0); if (k < 0) k = 0;
      const m = DRIVERS[Math.floor(r() * 3)], way = i % 2 ? 1 : -1, lane = LANES[Math.floor(r() * 2)];
      cars.push({ kind: k, spec: MOTORS[kinds[k]], mind: m, top: m.top * (0.9 + r() * 0.2), way, lane, across: lane * way, s: ((i + r() * 0.6) / n) * road.long, v: m.top * 0.7, x: 0, y: 0, z: 0, hx: 1, hz: 0, yaw: 0, coat: tone.set(kinds[k] === 'van' ? '#e2e3e1' : coats[Math.floor(r() * coats.length)]).toArray(), live: [0, 0, 0, 1], pitch: 0 });
    }
  }
  const focus = kit.focus, eye = app.camera.position;
  function ahead(c, road) {                                      // how much room there is, and how fast the next one goes
    let gap = 90, pace = 0;
    for (const o of cars) { if (o === c || o.way !== c.way || Math.abs(o.across - c.across) > 2) continue; let d = (o.s - c.s) * c.way; if (road.closed && d < 0) d += road.long; if (d > 0 && d - (o.spec.L + c.spec.L) / 2 < gap) { gap = d - (o.spec.L + c.spec.L) / 2; pace = o.v; } }
    const see = (x, z, room, v) => { const ox = x - c.x, oz = z - c.z, f = ox * c.hx + oz * c.hz; if (f > 0.5 && f < 45 && Math.abs(-ox * c.hz + oz * c.hx) < room && f - c.spec.L / 2 - 1.2 < gap) { gap = f - c.spec.L / 2 - 1.2; pace = v; } };
    if (app.walking && !app.openMap?.driving && Math.abs(focus.y - c.y) < 3) see(focus.x, focus.z, 1.7, 0);
    const ride = app.openMap?.driving ? app.openMap.rider : null; if (ride) see(ride.x, ride.z, 1.9, Math.max(0, ride.v * (Math.cos(ride.yaw) * c.hx - Math.sin(ride.yaw) * c.hz)));
    return [gap, pace];
  }
  updates.push((dt) => {
    const road = own.road; for (const f of fleet) f.near.count = f.pane.count = f.far.count = 0;
    if (road) {
      dt = Math.min(dt, 0.05);
      const close = 60 * (app.graphics?.detail ?? 1), far = 260 + L.near * 3;
      for (const c of cars) {
        const [gap, pace] = ahead(c, road), m = c.mind, need = 1.6 + Math.max(0, c.v * m.gap + (c.v * (c.v - pace)) / (2 * Math.sqrt(m.go * m.stop))), before = c.yaw;
        const push = gap < 1 && pace < 0.5 ? -9 : clamp(m.go * (1 - (c.v / c.top) ** 4 - (need / Math.max(gap, 0.1)) ** 2), -9, m.go);
        c.v = Math.max(0, c.v + push * dt); const step = c.v * dt; c.s += step * c.way;
        if (road.closed) c.s = ((c.s % road.long) + road.long) % road.long; else if (c.s > road.long - 2 || c.s < 2) { c.s = c.way > 0 ? 3 : road.long - 3; }
        const q = road.at(c.s, c.across, spot); c.x = q.x; c.y = q.y; c.z = q.z; c.hx = q.dx * c.way; c.hz = q.dz * c.way; c.yaw = Math.atan2(-c.hz, c.hx);
        const ahead_ = road.at(c.s + 3 * c.way, c.across, spot), slope = Math.atan2(ahead_.y - c.y, 3), swing = Math.atan2(Math.sin(c.yaw - before), Math.cos(c.yaw - before));
        c.pitch = lerp(c.pitch, slope + clamp(push * 0.0055, -0.035, 0.018), 1 - Math.exp(-7 * dt)); c.live[0] -= step / c.spec.wr; c.live[1] = lerp(c.live[1], step > 1e-3 ? clamp((swing / step) * c.spec.L * 0.6, -0.5, 0.5) : 0, 0.1); c.live[2] = push < -0.8 || c.v < 0.2 ? 1 : 0;
        const d = Math.hypot(c.x - eye.x, c.z - eye.z, c.y - eye.y), f = fleet[c.kind]; if (d > far) continue;
        if (d < close && f.near.count < 10) { write(f.near, c.x, c.y, c.z, c.yaw, c.pitch, 0, c); write(f.pane, c.x, c.y, c.z, c.yaw, c.pitch, 0, c); } else write(f.far, c.x, c.y, c.z, c.yaw, c.pitch, 0, c);
      }
    }
    for (const c of parked) {                                    // the ones you parked yourself
      if (c.away) continue; const d = Math.hypot(c.x - eye.x, c.z - eye.z), f = fleet[c.kind]; if (d > 320) continue; c.y = kit.app.openMap?.groundAt(c.x, c.z, (c.y ?? 1e5) + 0.6) ?? c.y ?? 0;
      if (d < 60 && f.near.count < 10) { write(f.near, c.x, c.y, c.z, c.yaw, 0, 0, c); write(f.pane, c.x, c.y, c.z, c.yaw, 0, 0, c); } else write(f.far, c.x, c.y, c.z, c.yaw, 0, 0, c);
    }
    for (const f of fleet) { done(f.near); done(f.pane); done(f.far); }
  });
  /* a car for you: the one the road gives you, or one that you parked */
  let own_ = null;
  function mine(kind = 'coupe', color = '#7a0d0f', start = null) {
    const base = fleet.find((f) => f.k === kind) ?? fleet.at(-1);
    if (!own_ || own_.k !== base.k) { if (own_) { group.remove(own_.body, own_.pane); } own_ = { k: base.k, body: share(base.mid.body, 1, skins.near, true), pane: share(base.mid.glass, 1, skins.glass, false), live: [0, 0, 0, 1], coat: [1, 1, 1] }; own_.pane.renderOrder = 3; own_.pane.receiveShadow = false; app.overlays.push(own_.pane); }
    const { body, pane } = own_; own_.coat = tone.set(color).toArray();
    if (!start) { const road = own.road, e = app.walking ? app.possessed?.position ?? focus : app.controls.target; if (road) { const s = road.near(e.x, e.z)?.at ?? 10, q = road.at(clamp(s, 6, road.long - 6), LANES[0], spot); start = [q.x, q.z, Math.atan2(-q.dz, q.dx)]; } else start = [e.x + 4, e.z, 0]; }
    return { start, hide() { body.visible = pane.visible = false; }, place(x, y, z, yaw, pitch, roll, spin, steer = 0, lamps = 0) { own_.live = [-spin, steer, lamps, 1]; for (const m of [body, pane]) { m.count = 0; write(m, x, y, z, yaw, pitch, -roll, own_); done(m); } } };
  }
  // the car you walk up to: parked, or one in the traffic, which then waits for you
  function near(x, z, reach = 4) { let best = null, d0 = reach; for (const c of [...parked, ...cars]) { if (c.away) continue; const d = Math.hypot(c.x - x, c.z - z); if (d < d0) { d0 = d; best = c; } } return best; }
  function borrow(c) {
    const i = cars.indexOf(c); if (i >= 0) { cars.splice(i, 1); parked.push(c); c.parked = true; }
    c.away = true; const car = mine(kinds[c.kind], '#ffffff', [c.x, c.z, c.yaw]); own_.coat = c.coat;
    return { car, back(at) { c.away = false; c.x = at.x; c.z = at.z; c.y = at.y; c.yaw = at.yaw; c.live = [0, 0, 0, 1]; } };
  }
  function bump(at, rad) {
    for (const c of parked) { if (c.away) continue; const hx = Math.cos(c.yaw), hz = -Math.sin(c.yaw); for (const s of [1.2, -1.2]) { const x = c.x + hx * s, z = c.z + hz * s, dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz), m = rad + 0.95; if (d < m && d > 1e-3) { at.x = x + (dx / d) * m; at.z = z + (dz / d) * m; return c; } } }
    for (const c of cars) for (const s of [1.2, -1.2]) { const x = c.x + c.hx * s, z = c.z + c.hz * s, dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz), m = rad + 0.95; if (d < m && d > 1e-3) { at.x = x + (dx / d) * m; at.z = z + (dz / d) * m; c.v = 0; return c; } }
    return null;
  }
  return { lay, mine, near, borrow, bump, show(on) { shown = on; lay(); } };
}

/* ------------------------------------------------------------- people walking */

export async function buildWalkers(kit, own, people, groundAt) {
  if (!ready()) return null;
  const { app, level: L, updates, focus, time } = kit, H = window.TechSparxHumans, most = Math.min(L.people, 120), kinds = Math.min(L.looks + 3, 10), { looks, clip } = await crowdBodies(kit, kinds, Math.ceil((most / kinds) * 2.2));
  let Y = null; try { Y = await Promise.race([import('yuka'), new Promise((_, no) => setTimeout(() => no(new Error('too slow')), 6000))]); } catch (error) { console.warn('road-life: people walk without Yuka', error?.message); }
  const r = rng(88), N = clip.frames, eye = app.camera.position, m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), sc = new THREE.Vector3(), GAITS = ['easy', 'stroll', 'brisk', 'scroll', 'coffee', 'weary', 'swagger'].filter((g) => clip.clips[g]), IDLE = ['stand', 'phone', 'pockets', 'hips', 'talk', 'listen'].filter((g) => clip.clips[g]);
  let world = null, shown = true;
  const person = (k, x, z) => {
    const look = looks[k % looks.length], p = { id: -1000 - k, look, x, z, y: 0, yaw: r() * TAU, pace: 1 + r() * 0.6, gait: GAITS[k % GAITS.length], phase: r(), clock: r() * 9, seed: r(), size: look.size * (0.96 + r() * 0.09), talk: 0, v: 0, row: 0, act: null, home: null, idle: IDLE[k % IDLE.length] };
    p.persona = H.newcomer(look.person.kind).persona; people.push(p); return p;
  };
  function lay() {
    people.length = 0; world = Y ? new Y.EntityManager() : null; if (!shown) return;
    const road = own.road, plan = own.plan;
    if (road && plan.density > 0.03) {
      const n = Math.round(Math.min(most * 0.8, road.long / 9) * plan.people), ring = [];
      for (const side of [1, -1]) for (let i = 0, m = Math.floor(road.long / 7); i <= m; i++) { const q = road.at((side > 0 ? i : m - i) * 7, side * ((HALF + WALK) / 2 + 0.55)); ring.push([q.x, q.z]); }       // out on one side, back on the other
      for (let k = 0; k < n; k++) {
        const from = Math.floor((k / n) * ring.length), back = k % 2 === 1, p = person(k, 0, 0); p.path = [];
        for (let i = 0; i < ring.length; i++) { const q = ring[(((back ? from - i : from + i) % ring.length) + ring.length) % ring.length], o = (r() - 0.5) * 1.6; p.path.push([q[0] + o, q[1] + o * 0.6]); }
        [p.x, p.z] = p.path[0]; p.next = 1; steer(p);
      }
    }
    plan.crowd.forEach(([x, z], i) => { if (people.length >= most) return; const p = person(people.length + i, x, z); p.home = [x, z]; steer(p); });                // people you put there yourself stay about
  }
  function steer(p) {
    if (!world) return;
    const v = p.agent = new Y.Vehicle(); v.position.set(p.x, 0, p.z); v.maxSpeed = p.pace; v.maxForce = 6; v.mass = 1; v.updateNeighborhood = true; v.neighborhoodRadius = 1.6; v.smoother = new Y.Smoother(12);
    if (p.path) { const path = new Y.Path(); path.loop = true; for (const [x, z] of p.path) path.add(new Y.Vector3(x, 0, z)); path.advance(); v.steering.add(new Y.FollowPathBehavior(path, 2)); } else { const w = new Y.WanderBehavior(1, 4, 3); w.weight = 0.6; v.steering.add(w); }
    const s = new Y.SeparationBehavior(); s.weight = 0.55; v.steering.add(s); world.add(v);
  }
  updates.push((dt) => {
    dt = Math.min(dt, 0.05); for (const l of looks) l.mesh.count = 0;
    if (world && people.length) world.update(dt);
    const ride = app.openMap?.driving ? app.openMap.rider : null, you = app.walking && !ride ? focus : null, far = 90 + L.near * 1.4, dir = app.camera.getWorldDirection(p4), ax = dir.x, az = dir.z, flat = Math.abs(dir.y) < 0.8;
    for (const p of people) {
      let act = null; const bx = p.x, bz = p.z, v = p.agent;
      if (p.talk > 0) { p.talk -= dt; act = p.talk > 1 ? 'listen' : 'talk'; }
      if (p.home) { const t = (time.value * 0.05 + p.seed) % 1; if (t < 0.62) act ??= p.idle; const d = Math.hypot(p.x - p.home[0], p.z - p.home[1]); if (v && d > 5) { v.velocity.x += (p.home[0] - p.x) * dt; v.velocity.z += (p.home[1] - p.z) * dt; } }
      if (act) { if (v) { v.velocity.set(0, 0, 0); v.position.set(p.x, 0, p.z); } } else if (v) { p.x = v.position.x; p.z = v.position.z; } else if (p.path) {
        const q = p.path[p.next], dx = q[0] - p.x, dz = q[1] - p.z, d = Math.hypot(dx, dz) || 1; if (d < 1.2) p.next = (p.next + 1) % p.path.length; p.x += (dx / d) * p.pace * dt; p.z += (dz / d) * p.pace * dt;
      }
      // out of the way of your car, and not through you
      for (const [o, room, k] of [[ride, 3.4, 5], [you, 0.7, 2.5]]) { if (!o) continue; const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz); if (d < room && d > 1e-3 && Math.abs((o.y ?? 0) - p.y) < 3) { p.x += (dx / d) * k * dt; p.z += (dz / d) * k * dt; } }
      p4.set(p.x, 0, p.z); if (kit.collide(p4, p.y, 0.24, 1.6)) { p.x = p4.x; p.z = p4.z; }
      if (v) v.position.set(p.x, 0, p.z);
      const mx = p.x - bx, mz = p.z - bz, moved = Math.hypot(mx, mz); p.v = lerp(p.v, moved / Math.max(dt, 1e-4), 1 - Math.exp(-9 * dt));
      const want = p.talk > 0 && you ? Math.atan2(you.x - p.x, you.z - p.z) : p.v > 0.2 ? Math.atan2(mx, mz) : p.yaw; p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-6 * dt));
      const ex = p.x - eye.x, ez = p.z - eye.z, away = Math.hypot(ex, ez), walking = !act && p.v > 0.15, name = walking ? p.gait : act ?? p.idle, c = clip.clips[name] ?? clip.clips.stand; p.clock += dt; p.phase += moved / ((c.stride ?? 1.3) * p.size);
      if (away > far || (flat && ex * ax + ez * az < -8)) continue;
      p.y = lerp(p.y, groundAt(p.x, p.z, p.y + 1), away < 40 ? 1 - Math.exp(-14 * dt) : 1);
      const m = p.look.mesh; if (m.count >= p.look.room) continue; const slot = m.count++, g = m.geometry.attributes, t = (walking ? p.phase : p.clock / c.seconds) % 1, at = t * N, a = Math.floor(at) % N, look = you && away < 6 ? clamp(Math.atan2(Math.sin(Math.atan2(you.x - p.x, you.z - p.z) - p.yaw), Math.cos(Math.atan2(you.x - p.x, you.z - p.z) - p.yaw)), -1, 1) : 0.4 * Math.sin(time.value * 0.4 + p.seed * 30);
      m.setMatrixAt(slot, m4.compose(p4.set(p.x, p.y, p.z), q4.setFromAxisAngle(UP, p.yaw), sc.setScalar(p.size)));
      g.aGait.setXYZW(slot, c.row + a, c.row + ((a + 1) % N), at - Math.floor(at), c.prop ?? 0); p.turned = lerp(p.turned ?? 0, look, 1 - Math.exp(-4 * dt)); g.aLook.setXYZW(slot, p.turned, 0, p.seed, p.size); g.aPlace?.setXYZW(slot, p.x, p.y, p.z, p.yaw);
    }
    for (const { mesh: m } of looks) { m.visible = m.count > 0; if (m.count) m.instanceMatrix.needsUpdate = m.geometry.attributes.aGait.needsUpdate = m.geometry.attributes.aLook.needsUpdate = true; }
  });
  return {
    lay, show(on) { shown = on; lay(); },
    stand: (p) => ({ position: new THREE.Vector3(p.x, p.y + 0.9, p.z), userData: { id: p.id, person: { ...p.look.person, persona: p.persona } } }),
    partner(at, yaw) { let best = null, score = 0.35; for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d > 2.6) continue; const s = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / Math.max(d, 0.01) - d * 0.12; if (s > score) { score = s; best = p; } } return best; },
    bump(at, rad) { for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d < rad + 0.6 && d > 1e-3) { p.x = at.x + (dx / d) * (rad + 0.7); p.z = at.z + (dz / d) * (rad + 0.7); p.agent?.position.set(p.x, 0, p.z); } } return null; },
  };
}
