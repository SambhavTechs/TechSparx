// Surface Glide: a dragged shape eases after the pointer instead of jumping, and settles with a
// tiny elastic dip when it is let go.
//
// The real position still snaps exactly (onto floors, tables, walls and roofs, as script.js
// decides), so magnets, attaching, Undo and saving are unchanged. Only the picture on screen
// follows a quarter of the way each frame (lerp 0.25 at 60 frames a second), with the shapes
// riding on it, and a person's live figure, moving along.

import * as THREE from 'three';

const LERP = 0.25;          // share of the gap closed each frame (at 60 fps)
const SETTLE = 0.12;        // seconds of the elastic settle after letting go

export function initSurfaceGlide(app) {
  const { state, world, renderer, scene, camera } = app;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const shown = new Map();        // shape -> where it is drawn
  const settles = new Map();      // shape -> seconds since it was let go
  const lastSeen = new WeakMap();  // shape -> where it was before the drag started
  let active = null;

  app.dragHooks.push((obj) => {
    if (reduced.matches) return;
    if (active !== obj) {
      active = obj;
      if (!shown.has(obj)) shown.set(obj, (lastSeen.get(obj) ?? obj.position).clone());
      settles.delete(obj);
    }
  });
  app.dropHooks.push((obj) => {
    if (active === obj) active = null;
    if (!reduced.matches) settles.set(obj, 0);
  });

  app.frameHooks.push((dt) => {
    if (active && app.gestureType?.() !== 'move') active = null;           // cancelled
    if (!active && state.selected) lastSeen.set(state.selected, state.selected.position.clone());
    const k = 1 - (1 - LERP) ** (dt * 60);
    for (const [obj, p] of shown) {
      if (obj.parent !== world) { shown.delete(obj); continue; }
      p.lerp(obj.position, k);
      if (obj !== active && p.distanceToSquared(obj.position) < 1e-6) shown.delete(obj);
    }
    for (const [obj, t] of settles) {
      if (obj.parent !== world || t >= SETTLE) settles.delete(obj);
      else if (!shown.has(obj)) settles.set(obj, t + dt);    // the bounce starts once it has arrived
    }
  });

  // Everything that moves along with a shape: what stands on it, picked and linked shapes.
  const riders = (obj) => {
    const set = new Set([obj, ...(app.dependentsOf?.(obj) ?? [])]);
    if (obj === state.selected) state.extra.forEach((o) => set.add(o));
    (app.linkedOf?.(obj) ?? []).forEach((o) => set.add(o));
    return set;
  };

  const shift = (o, off) => {
    o.position.add(off);
    o.updateMatrixWorld();
    const actor = app.sit?.actors?.get(o);
    if (actor?.root.visible) {
      actor.root.matrix.elements[12] += off.x;
      actor.root.matrix.elements[13] += off.y;
      actor.root.matrix.elements[14] += off.z;
      actor.root.matrixWorldNeedsUpdate = true;
    }
  };

  const inner = app.renderFrame;
  app.renderFrame = (picture = false) => {
    const draw = () => (inner ? inner(picture) : renderer.render(scene, camera));
    if (picture || (!shown.size && !settles.size)) return draw();
    const moved = [];
    const offsets = new Map();
    for (const [obj, p] of shown) offsets.set(obj, p.clone().sub(obj.position));
    for (const [obj, t] of settles) {
      if (shown.has(obj)) continue;
      const tau = t / SETTLE;
      const dip = -0.03 * Math.sin(Math.PI * 2 * tau) * (1 - tau);
      offsets.set(obj, (offsets.get(obj) ?? new THREE.Vector3()).add(new THREE.Vector3(0, dip, 0)));
    }
    for (const [obj, off] of offsets) {
      if (off.lengthSq() < 1e-10) continue;
      for (const o of riders(obj)) {
        shift(o, off);
        moved.push([o, off]);
      }
    }
    try {
      return draw();
    } finally {
      for (const [o, off] of moved) shift(o, off.clone().negate());
    }
  };
}
