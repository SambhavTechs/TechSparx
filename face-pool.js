// Eyes, eyelids and brows of everyone on screen, drawn together: seven draws for a whole crowd instead of
// seventeen for each person. Every face keeps its own parts to look, blink and frown with; only while the main
// picture is drawn do shared copies (InstancedMesh) stand in for them. Everything else that looks at the scene,
// such as exports, ray tracing and the Workshop, still finds the real parts.

import * as THREE from 'three';

// Each frame writes to the next of these copies. Writing to one the graphics card may still be reading makes it wait: that alone cost 25 ms.
const TURNS = 4;

export function facePool(scene, actors) {
  const kinds = new Map(), swapped = [], shown = [];
  let started = false, turn = 0;
  // name -> one shared mesh. tinted: takes each person's own color
  function add(name, geometry, material, tinted) {
    const own = material.clone();
    if (tinted) own.color.set(0xffffff);
    kinds.set(name, { geometry, material: own, tinted, meshes: [], mesh: null, n: 0 });
    const k = kinds.get(name);
    for (let i = 0; i < TURNS; i++) k.meshes.push(make(k, 16));
  }
  function make(k, room, old) {
    const m = new THREE.InstancedMesh(k.geometry, k.material, room);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (k.tinted) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3).setUsage(THREE.DynamicDrawUsage);
    if (old) { m.instanceMatrix.array.set(old.instanceMatrix.array); if (k.tinted) m.instanceColor.array.set(old.instanceColor.array); old.removeFromParent(); old.dispose(); }
    m.frustumCulled = false; m.visible = false; m.count = 0; m.raycast = () => {}; m.renderOrder = old?.renderOrder ?? 0;
    m.name = 'faces';
    scene.add(m);
    return m;
  }
  function put(mesh) {
    const k = kinds.get(mesh.userData.pool);
    if (!k || !mesh.visible) return;
    if (k.n >= k.mesh.instanceMatrix.count) k.mesh = k.meshes[turn] = make(k, k.n * 2, k.mesh);
    const o = k.n++ * 16, e = mesh.matrixWorld.elements, to = k.mesh.instanceMatrix.array;
    for (let i = 0; i < 16; i++) to[o + i] = e[i];
    if (k.tinted) { const c = mesh.material.color, q = (k.n - 1) * 3, a = k.mesh.instanceColor.array; a[q] = c.r; a[q + 1] = c.g; a[q + 2] = c.b; }
    mesh.visible = false;
    swapped.push(mesh);
  }
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  scene.onBeforeRender = function (...args) {
    before.apply(this, args);
    if (started) return;
    started = true;
    const list = actors();
    turn = (turn + 1) % TURNS;
    for (const k of kinds.values()) { k.n = 0; k.mesh = k.meshes[turn]; }
    for (const a of list.values()) {
      const f = a.face;
      if (!f || a.root.parent !== scene || !a.root.visible) continue;
      if (scene.overrideMaterial) { for (const m of a.strands ?? f.none) if (m.visible) { m.visible = false; swapped.push(m); } continue; }       // helper pictures have no use for strands
      if (!a.frame.visible || !a.chest.visible || !a.head.visible || !f.group.visible || a.root.matrixWorld.determinant() < 0) continue;
      for (const m of f.pooled) put(m);
    }
    for (const k of kinds.values()) if (k.n) {
      k.mesh.count = k.n; k.mesh.visible = true; shown.push(k.mesh);
      k.mesh.instanceMatrix.needsUpdate = true;
      if (k.tinted) k.mesh.instanceColor.needsUpdate = true;
    }
  };
  scene.onAfterRender = function (...args) {
    after.apply(this, args);
    for (const m of swapped) m.visible = true;
    for (const m of shown) m.visible = false;
    swapped.length = shown.length = 0;
    started = false;
  };
  return { add };
}
