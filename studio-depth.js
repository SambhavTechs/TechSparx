// Studio depth: the parts of depth and touch that graphics-ultra.js, lens.js and drilldown.js do not cover.
//   Depth of field (f/2.2 autofocus), ground mist, sun-tinted haze and light shafts already live in
//   graphics-ultra.js and lens.js, and step down by themselves in Automatic and Fast graphics. Not repeated here.
//   Drill-down   while a group is opened (double-click, drilldown.js), the pieces you are not editing dim
//                to a ghost. Esc, or a click on empty space, closes the group again.
//   Spring       furniture, props, plants and characters settle with a 140 ms elastic squash when you
//                drop, stretch or snap them. Walls, roofs, doors, windows and houses stay rock-solid.

// The settle is worked out by physics-worker.js when it is running, and here when it is not.

import * as THREE from 'three';

const ARCHITECTURE = /house|building|tower|cabin|castle|shop|structure|cottage|church|barracks|tavern|market|home|hut|barn|garage|mill|store|wall|roof|door|window|floor|fence|pillar|column|stair/i;
const OMEGA = 34;                       // 1 / s, critically damped: it settles in about 140 ms with no wobble
const GHOST = 0.28;

export function initStudioDepth(app) {
  const { state, world, renderer } = app;
  const pickedNow = (o) => o === state.selected || state.extra.has(o);

  /* ------------------------------------------------------------ drill-down */

  const group = () => (app.drill?.opened.at(-1) ?? []).map((id) => app.byId(id)).filter(Boolean);
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  const dimmed = new Set();

  // Dim every piece of the open group that is not being edited; bring them back when it closes.
  function dim() {
    const pieces = group();
    const live = pieces.length > 1 && pieces.some(pickedNow) ? pieces : [];
    for (const o of live) {
      if (pickedNow(o)) { if (dimmed.delete(o)) app.applyLook(o); continue; }
      const m = o.material;
      if (m.opacity !== GHOST || m.depthWrite) { m.transparent = true; m.opacity = GHOST; m.depthWrite = false; o.castShadow = false; }
      dimmed.add(o);
    }
    for (const o of [...dimmed]) if (!live.includes(o)) { dimmed.delete(o); if (o.parent === world) app.applyLook(o); }
  }

  // Pick every piece of the open group, so drilldown.js's Esc can close it from any piece.
  function pickGroup() {
    const pieces = group();
    if (pieces.length < 2 || pieces.every(pickedNow)) return pieces.length > 1;
    app.select(pieces[0]);
    for (const o of pieces.slice(1)) { state.extra.add(o); app.highlight(o); }
    return true;
  }

  window.addEventListener('keydown', (e) => {                                   // capture: runs before drilldown.js
    if (e.key === 'Escape' && !typing() && !app.editMode?.active) pickGroup();
  }, true);

  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    const click = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5;
    down = null;
    if (!click || e.button !== 0 || !app.drill?.opened.length || app.editMode?.active || !['move', 'resize', 'rotate'].includes(state.tool)) return;
    if (app.pick(e)) return;                                                    // the click landed on a shape: carry on editing
    if (pickGroup()) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

  /* ---------------------------------------------------------------- spring */

  const springy = (o) => {
    const u = o.userData;
    return !((u.living && u.living.role !== 'furniture') || u.hole || u.fixture || u.mount || u.roof || u.kind === 'wall' || u.kind === 'panel' || u.part || u.cad || ARCHITECTURE.test(u.name ?? ''));
  };
  const watch = new WeakMap();                                                  // per shape: what it looked like last frame
  const ink = new THREE.Vector3();

  function settle(o, t) {
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
    const tall = o.geometry.boundingBox.getSize(ink).y * o.scale.y;
    t.spring = { x: -THREE.MathUtils.clamp(0.06 / Math.max(1, tall), 0.015, 0.05), v: 0, base: o.scale.clone(), wrote: o.scale.clone() };
    t.spring.far = app.physics?.spring(t.spring.x, OMEGA) ?? null;            // solved on the physics thread
  }

  function step(o, t, dt) {
    const s = t.spring;
    if (s.far) {
      s.x = s.far.read();
      if (s.far.done()) { s.far.free(); t.spring = null; return; }
    } else {
      const c = s.v + OMEGA * s.x, e = Math.exp(-OMEGA * dt);                   // the exact critically damped step
      s.x = (s.x + c * dt) * e;
      s.v = (s.v - OMEGA * c * dt) * e;
      if (Math.abs(s.x) < 4e-4 && Math.abs(s.v) < 0.02) { t.spring = null; return; }
    }
    o.scale.set(s.base.x * (1 - s.x * 0.5), s.base.y * (1 + s.x), s.base.z * (1 - s.x * 0.5));   // squash, with the volume roughly kept
    s.wrote.copy(o.scale);
  }

  // Ends a bounce at once and gives the shape its true size back, for tools that measure (precision-tools.js).
  app.atRest = (o) => {
    const t = watch.get(o); if (!t) return;
    if (t.spring) { if (o.scale.distanceToSquared(t.spring.wrote) < 1e-10) o.scale.copy(t.spring.base); t.spring.far?.free(); t.spring = null; o.updateMatrixWorld(); }
    t.moving = false;
  };

  app.frameHooks.push((dt) => {
    dim();
    const holding = app.isBusy?.() || app.gizmoDragging?.() || app.walking;
    for (const o of world.children) {
      let t = watch.get(o);
      if (!t) watch.set(o, t = { sig: null, moving: false, still: 0, spring: null });
      if (t.spring) {                                                           // take back last frame's squash first
        if (o.scale.distanceToSquared(t.spring.wrote) < 1e-10) o.scale.copy(t.spring.base);
        else { t.spring.far?.free(); t.spring = null; }                         // someone resized it meanwhile: let them have it
      }
      const sig = [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.scale.x, o.scale.y, o.scale.z];
      const changed = !t.sig || sig.some((n, i) => Math.abs(n - t.sig[i]) > 1e-5);
      t.sig = sig;
      if (changed || holding) {
        t.still = 0;
        if (changed && pickedNow(o)) { t.moving = true; t.spring?.far?.free(); t.spring = null; }      // being dragged, stretched or snapped by the person
      } else if (t.moving && ++t.still >= 3) {
        t.moving = false;
        if (springy(o)) settle(o, t);
      }
      if (t.spring) step(o, t, dt);
    }
  });
}

window.TechSparxStudioDepth = { init: initStudioDepth };
