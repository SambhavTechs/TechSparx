// Reaching inside things:
//   Double-click a grouped shape (a Solid/Hole group, or anything combined) to open it up
//   into its own pieces, ready to edit one by one. Press Esc to close it back up.
//   Origin commands (F3): move a shape's pivot to its base centre, middle, top centre or
//   lowest corner. The shape stays exactly where it is; only the point it turns and
//   resizes around changes.
// Models from the library are one baked shape, so they open with Tab (Edit Mode) instead.

import * as THREE from 'three';

export function initDrillDown(app) {
  const { state, world, renderer } = app;
  const opened = [];                       // each entry: the ids of the pieces that came out of one group
  app.drill = { opened };                  // studio-depth.js dims the other pieces and closes the group on a click outside

  function ids() { return [state.selected, ...state.extra].filter(Boolean).map((o) => o.userData.id); }

  renderer.domElement.addEventListener('dblclick', () => {
    const obj = state.selected;
    if (!obj?.parts || state.busy || app.editMode?.active) return;
    app.ungroup();
    opened.push(ids());
    app.toast(`Opened up. ${opened[opened.length - 1].length} pieces. Esc closes it again.`);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !opened.length || app.editMode?.active || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    const want = opened[opened.length - 1];
    const objs = want.map((id) => app.byId(id)).filter(Boolean);
    if (objs.length !== want.length || objs.length < 2) { opened.pop(); return; }
    const picked = new Set(ids());
    if (!want.every((id) => picked.has(id))) { opened.length = 0; return; }       // the person moved on: forget it
    opened.pop();
    app.combine('group');
  });

  /* ---------------------------------------------------------------- origin */

  function setOrigin(where) {
    const obj = state.selected;
    if (!obj || state.busy) { app.toast('Pick a shape first.'); return; }
    const g = obj.geometry;
    g.computeBoundingBox();
    const b = g.boundingBox, c = b.getCenter(new THREE.Vector3());
    const spot = {
      base: new THREE.Vector3(c.x, b.min.y, c.z),
      middle: c,
      top: new THREE.Vector3(c.x, b.max.y, c.z),
      corner: b.min.clone(),
    }[where];
    if (spot.lengthSq() < 1e-10) { app.toast('That is already the origin.'); return; }
    app.pushUndo();
    const moved = g.clone().translate(-spot.x, -spot.y, -spot.z);        // snapshots share geometry, so never edit it in place
    obj.geometry = moved;
    obj.position.add(spot.clone().multiply(obj.scale).applyQuaternion(obj.quaternion));
    if (obj.parts) {
      const shift = new THREE.Matrix4().makeTranslation(-spot.x, -spot.y, -spot.z);
      for (const part of obj.parts) part.matrix = new THREE.Matrix4().multiplyMatrices(shift, new THREE.Matrix4().fromArray(part.matrix)).toArray();
    }
    obj.userData.param = null;
    obj.updateMatrixWorld();
    app.refreshInspector();
    app.toast(`Origin: ${{ base: 'base centre', middle: 'middle', top: 'top centre', corner: 'lowest corner' }[where]}`);
  }

  app.commands ??= [];
  app.commands.push(
    { name: 'Origin: move to base centre', run: () => setOrigin('base') },
    { name: 'Origin: move to middle', run: () => setOrigin('middle') },
    { name: 'Origin: move to top centre', run: () => setOrigin('top') },
    { name: 'Origin: move to lowest corner', run: () => setOrigin('corner') },
    { name: 'Open up the picked group (double-click)', run: () => { if (state.selected?.parts) app.ungroup(); else app.toast('Pick a grouped shape first.'); } },
  );
  void world;
}
