// Things that break, fly and tumble while you play. The Jolt physics engine (WebAssembly) does the work when the browser
// can load it. When it cannot (offline, blocked, too slow), the small solver at the bottom takes over and nothing stops.

import * as THREE from 'three';

const JOLT = 'https://cdn.jsdelivr.net/npm/jolt-physics@0.29.0/dist/jolt-physics.wasm-compat.js';
const MOST = 160, LIFE = 9, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rand = (a, b) => a + Math.random() * (b - a);

/* ---------------------------------------------------------------------- Jolt */

async function startJolt() {
  const init = (await import(JOLT)).default, J = await init(), set = new J.JoltSettings(), pairs = new J.ObjectLayerPairFilterTable(2), still = new J.BroadPhaseLayer(0), loose = new J.BroadPhaseLayer(1), layers = new J.BroadPhaseLayerInterfaceTable(2, 2);
  pairs.EnableCollision(0, 1); pairs.EnableCollision(1, 1);
  layers.MapObjectToBroadPhaseLayer(0, still); layers.MapObjectToBroadPhaseLayer(1, loose);
  set.mObjectLayerPairFilter = pairs; set.mBroadPhaseLayerInterface = layers; set.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(layers, 2, pairs, 2);
  const world = new J.JoltInterface(set); J.destroy(set);
  const bodies = world.GetPhysicsSystem().GetBodyInterface(), v = new J.Vec3(0, 0, 0);
  function box(p, q, half, moving) {
    v.Set(half.x, half.y, half.z);
    const shape = new J.BoxShape(v, Math.min(0.02, half.x * 0.4, half.y * 0.4, half.z * 0.4), null), at = new J.RVec3(p.x, p.y, p.z), turn = new J.Quat(q.x, q.y, q.z, q.w), make = new J.BodyCreationSettings(shape, at, turn, moving ? J.EMotionType_Dynamic : J.EMotionType_Static, moving ? 1 : 0);
    make.mRestitution = 0.25; make.mFriction = 0.7;
    const body = bodies.CreateBody(make); J.destroy(make); J.destroy(at); J.destroy(turn);
    bodies.AddBody(body.GetID(), moving ? J.EActivation_Activate : J.EActivation_DontActivate); return body;
  }
  return {
    name: 'Jolt', box,
    push(body, vel, spin) { v.Set(vel.x, vel.y, vel.z); body.SetLinearVelocity(v); v.Set(spin.x, spin.y, spin.z); body.SetAngularVelocity(v); },
    read(body, p, q) { const a = body.GetPosition(), b = body.GetRotation(); p.set(a.GetX(), a.GetY(), a.GetZ()); q.set(b.GetX(), b.GetY(), b.GetZ(), b.GetW()); },
    drop(body) { const id = body.GetID(); bodies.RemoveBody(id); bodies.DestroyBody(id); },
    step(dt) { world.Step(dt, 1); },
  };
}

/* ------------------------------------------------------------------ the app side */

export function initPlayPhysics(app) {
  const { scene } = app, shape = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.15 }), mesh = new THREE.InstancedMesh(shape, mat, MOST);
  mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; mesh.raycast = () => {}; mesh.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(mesh); app.overlays.push(mesh);
  let jolt = null, asked = null; const bits = [], fixed = [], m4 = new THREE.Matrix4(), size = V3(), turn = new THREE.Quaternion(), t = V3(), color = new THREE.Color(), hsl = {};
  const ground = (x, y, z) => Math.max(app.living?.groundAt(x, z, y, 0.4) ?? 0, app.openMap ? app.openMap.groundAt(x, z, y + 0.4) : 0);

  // Asked for once, when play starts. Six seconds is as long as anyone should wait for it, and nobody does: play has begun.
  function prepare() {
    asked ??= Promise.race([startJolt(), new Promise((_, no) => setTimeout(() => no(new Error('too slow')), 6000))]).then((j) => { jolt = j; }).catch((error) => { console.warn('play-physics: the built-in solver is used instead of Jolt.', error?.message ?? error); });
    return asked;
  }
  const guard = (job) => { try { return job(); } catch (error) { console.warn('play-physics: Jolt stopped, the built-in solver carries on', error); jolt = null; for (const b of bits) b.body = null; fixed.length = 0; return null; } };

  // Break something into pieces: a box of the given size at `middle`, thrown outwards.
  function burst(middle, box, paint, { force = 5, pieces = 22, push = V3() } = {}) {
    while (bits.length + pieces > MOST) forget(0);
    const floor = ground(middle.x, middle.y, middle.z);
    if (jolt) guard(() => {                                      // the floor under it and whatever stands close by
      for (const b of fixed.splice(0)) jolt.drop(b);
      fixed.push(jolt.box(V3(middle.x, floor - 1, middle.z), turn.identity(), V3(40, 1, 40), false));
      const near = app.living?.staticsNear?.({ position: middle }, 6) ?? []; for (let i = 0; i + 5 < near.length && fixed.length < 40; i += 6) { const h = V3(near[i + 3] - near[i], near[i + 4] - near[i + 1], near[i + 5] - near[i + 2]).multiplyScalar(0.5); if (Math.min(h.x, h.y, h.z) < 0.03 || (Math.abs(middle.x - near[i] - h.x) < h.x && Math.abs(middle.y - near[i + 1] - h.y) < h.y && Math.abs(middle.z - near[i + 2] - h.z) < h.z)) continue; fixed.push(jolt.box(V3(near[i] + h.x, near[i + 1] + h.y, near[i + 2] + h.z), turn.identity(), h, false)); }
    });
    paint.getHSL(hsl); const each = Math.cbrt((box.x * box.y * box.z) / pieces);
    for (let i = 0; i < pieces; i++) {
      const b = { p: V3(rand(-0.42, 0.42) * box.x, rand(-0.4, 0.42) * box.y, rand(-0.42, 0.42) * box.z).add(middle), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))), s: V3(rand(0.6, 1.4), rand(0.5, 1.2), rand(0.6, 1.4)).multiplyScalar(Math.min(each, 0.9)), v: V3(), w: V3(rand(-9, 9), rand(-9, 9), rand(-9, 9)), age: 0, c: new THREE.Color().setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l * rand(0.7, 1.2), 0, 1)), body: null };
      b.p.y = Math.max(b.p.y, floor + b.s.y * 0.6); b.v.copy(b.p).sub(middle).normalize().multiplyScalar(force * rand(0.5, 1.2)).add(push); b.v.y += force * rand(0.4, 1);
      if (jolt) guard(() => { b.body = jolt.box(b.p, b.q, t.copy(b.s).multiplyScalar(0.5), true); jolt.push(b.body, b.v, b.w); });
      bits.push(b);
    }
  }
  function forget(i) { const [b] = bits.splice(i, 1); if (b?.body && jolt) guard(() => jolt.drop(b.body)); }
  function clear() { while (bits.length) forget(0); if (jolt) guard(() => { for (const b of fixed.splice(0)) jolt.drop(b); }); mesh.count = 0; mesh.visible = false; }

  let owed = 0; const STEP = 1 / 60;
  app.frameHooks.push((dt) => {
    if (!bits.length) { if (mesh.visible) { mesh.visible = false; mesh.count = 0; } return; }
    owed = Math.min(owed + dt, 0.1);
    while (owed >= STEP) {
      owed -= STEP; if (jolt) guard(() => jolt.step(STEP));
      for (const b of bits) {
        if (b.body) { guard(() => jolt.read(b.body, b.p, b.q)); continue; }
        b.v.y -= 9.8 * STEP; b.p.addScaledVector(b.v, STEP); turn.set(b.w.x * STEP / 2, b.w.y * STEP / 2, b.w.z * STEP / 2, 1).normalize(); b.q.premultiply(turn);
        const g = ground(b.p.x, b.p.y, b.p.z) + b.s.y * 0.45; if (b.p.y < g) { b.p.y = g; b.v.y = Math.abs(b.v.y) > 0.6 ? Math.abs(b.v.y) * 0.32 : 0; b.v.x *= 0.72; b.v.z *= 0.72; b.w.multiplyScalar(0.6); }
      }
    }
    for (let i = bits.length - 1; i >= 0; i--) if ((bits[i].age += dt) > LIFE) forget(i);
    mesh.visible = bits.length > 0; mesh.count = bits.length;
    bits.forEach((b, i) => { mesh.setMatrixAt(i, m4.compose(b.p, b.q, size.copy(b.s).multiplyScalar(Math.min(1, (LIFE - b.age) * 1.5)))); mesh.setColorAt(i, color.copy(b.c)); });
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  });
  app.playPhysics = { prepare, burst, clear, get engine() { return jolt ? jolt.name : 'built-in'; } };
}
