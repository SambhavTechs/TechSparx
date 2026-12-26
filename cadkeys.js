// Building keys:
//   Ctrl+D        duplicate in place; move, turn or resize the copy and press it again to
//                 repeat that same change (stairs, spirals, rings of gear teeth)
//   H             switch the picked shapes between Solid and Hole
//   Ctrl+G        group (holes carve into the solids); Ctrl+Shift+G ungroups
//   M             mirror left-right as you look at it; Shift+M front-back; Alt+M upside down
//   D             drop onto whatever is underneath, or the floor

import * as THREE from 'three';
import { centerGeometry } from './geometry.js';

export function initCadKeys(app) {
  const { $$, state, world, camera, controls } = app;
  const selection = () => (state.selected ? [state.selected, ...state.extra] : []);
  const alive = (o) => o.parent === world;

  /* ------------------------------------------------ duplicate and repeat */

  // After a duplicate: what was copied (prev) and the copies (last), in the same order.
  let chain = null;

  const sameSet = (a, b) => a.length === b.length && a.every((o) => b.includes(o));

  let picking = false;
  function pick(list) {
    picking = true;
    app.select(null);
    app.select(list[0]);
    list.slice(1).forEach((o) => { state.extra.add(o); app.highlight(o); });
    picking = false;
    app.refreshInspector();
  }

  function duplicate() {
    const list = selection().filter((o) => !o.userData.mount);
    if (!list.length || app.isBusy()) return;
    app.pushUndo();
    const repeating = chain && sameSet(list, chain.last) && [...chain.prev, ...chain.last].every(alive);

    if (!repeating) {
      // A twin exactly where the original is, ready to be moved.
      const copies = list.map((o) => app.duplicate(o));
      chain = { prev: list, last: copies };
      pick(copies);
      app.toast('Copied in place. Move, turn or resize it, then press Ctrl+D again to repeat that.');
      return;
    }

    // The change from each original to its copy, measured on the first one picked.
    const [p, l] = [chain.prev[0], chain.last[0]];
    p.updateMatrixWorld();
    l.updateMatrixWorld();
    const turn = l.quaternion.clone().multiply(p.quaternion.clone().invert());
    const step = l.position.clone().sub(p.position.clone().applyQuaternion(turn));   // L = turn * P + step

    const copies = chain.last.map((last, i) => {
      const prev = chain.prev[i];
      const obj = app.duplicate(last);
      // the same size change again, on each axis
      const before = app.currentSize(prev), now = app.currentSize(last);
      for (let axis = 0; axis < 3; axis++) {
        const key = 'xyz'[axis];
        if (before[key] > 1e-6 && Math.abs(now[key] - before[key]) > 1e-4) app.setDimension(obj, axis, now[key] * now[key] / before[key]);
      }
      obj.userData.free = true;
      app.attach(obj, null);
      app.setRotation(obj, turn.clone().multiply(last.quaternion));
      obj.position.copy(last.position).applyQuaternion(turn).add(step);
      app.keepAboveFloor(obj);
      obj.updateMatrixWorld();
      return obj;
    });
    chain = { prev: chain.last, last: copies };
    pick(copies);
  }

  /* ---------------------------------------------------------------- mirror */

  // Bakes a mirroring matrix into a copy of the geometry, turning the triangles back
  // the right way round so the outside stays outside (for grouping and 3D printing).
  function reflected(geometry, matrix) {
    const g = geometry.clone();
    for (const [name, attr] of Object.entries(g.attributes)) {
      if (attr.isInterleavedBufferAttribute) g.setAttribute(name, attr.clone());
    }
    g.applyMatrix4(matrix);
    if (g.index) {
      const a = g.index.array;
      for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
      g.index.needsUpdate = true;
    } else {
      for (const attr of Object.values(g.attributes)) {
        const a = attr.array, s = attr.itemSize;
        for (let v = 0; v + 2 < attr.count; v += 3) {
          for (let k = 0; k < s; k++) {
            const i1 = (v + 1) * s + k, i2 = (v + 2) * s + k;
            [a[i1], a[i2]] = [a[i2], a[i1]];
          }
        }
        attr.needsUpdate = true;
      }
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  // A group keeps its pieces for Ungroup: each piece is mirrored in its own frame.
  // New lists are made, never changed in place: copies and Undo share the old ones.
  function reflectedParts(parts, mirror) {
    return parts?.map((part) => {
      const P = new THREE.Matrix4().fromArray(part.matrix);
      const own = P.clone().invert().multiply(mirror).multiply(P);
      return { ...part, geometry: reflected(part.geometry, own), parts: reflectedParts(part.parts, own), userData: { ...part.userData, param: null } };
    }) ?? null;
  }

  // The world direction for a mirror: 'side' and 'depth' follow the view, like the arrow keys.
  function axisFor(how) {
    if (how === 'up') return new THREE.Vector3(0, 1, 0);
    const view = camera.position.clone().sub(controls.target);
    const depth = Math.abs(view.x) > Math.abs(view.z) ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    return how === 'depth' ? depth : new THREE.Vector3(depth.z, 0, depth.x);
  }

  function mirror(how) {
    const list = selection().filter((o) => !o.userData.mount && !o.userData.person && !o.isSkinnedMesh);
    if (!list.length || app.isBusy()) {
      if (state.selected) app.toast('People, doors and windows cannot be mirrored.');
      return;
    }
    app.pushUndo();
    // Everything picked flips together, around the middle of all of it.
    const box = new THREE.Box3();
    list.forEach((o) => box.union(app.worldBox(o)));
    const c = box.getCenter(new THREE.Vector3());
    const n = axisFor(how);
    const flip = new THREE.Matrix4().makeScale(n.x ? -1 : 1, n.y ? -1 : 1, n.z ? -1 : 1);
    flipWith(list, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(flip).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)));
    list.forEach((o) => app.keepAboveFloor(o));
    app.refreshInspector();
    app.toast({ side: 'Mirrored left to right', depth: 'Mirrored front to back', up: 'Mirrored upside down' }[how]);
  }

  // Turns shapes into their mirror image through a plane given as a matrix in world space.
  function flipWith(list, S) {
    for (const obj of list) {
      if (obj.userData.fit) app.attach(obj, null);
      obj.updateMatrixWorld();
      const local = obj.matrixWorld.clone().invert().multiply(S).multiply(obj.matrixWorld);
      const geometry = reflected(obj.geometry, local);
      const parts = reflectedParts(obj.parts, local);
      // keep the shape's middle at its pivot, as everywhere else
      const shift = centerGeometry(geometry);
      if (parts) {
        const back = new THREE.Matrix4().makeTranslation(-shift.x, -shift.y, -shift.z);
        parts.forEach((part) => { part.matrix = back.clone().multiply(new THREE.Matrix4().fromArray(part.matrix)).toArray(); });
      }
      app.replaceGeometry(obj, geometry);
      // the steps of an editable part describe the unmirrored one: it is worked out afresh from its surface when edited
      if (obj.userData.cad) { obj.userData.cad = null; obj.userData.crisp = geometry.attributes.position.count; }
      obj.parts = parts;
      obj.position.add(shift.multiply(obj.scale).applyQuaternion(obj.quaternion));
      obj.userData.param = null;          // its size boxes would rebuild it unmirrored
      obj.userData.free = true;
      app.attach(obj, null);
      obj.updateMatrixWorld();
    }
  }
  app.flipWith = flipWith;

  /* ------------------------------------------------------------------ drop */

  function drop() {
    const list = selection().filter((o) => !o.userData.mount);
    if (!list.length || app.isBusy()) return;
    app.pushUndo();
    // lowest first, so things land on what is under them
    for (const obj of [...list].sort((a, b) => app.worldBox(a).min.y - app.worldBox(b).min.y)) {
      const free = obj.userData.free;
      obj.userData.free = false;
      app.dropDown(obj);
      obj.userData.free = free;
      obj.updateMatrixWorld();
    }
    app.refreshInspector();
  }

  /* ------------------------------------------------------------------ keys */

  window.addEventListener('keydown', (e) => {
    if (e.repeat || app.walking || state.presenting) return;
    if (e.target.matches?.('input, textarea, select, [contenteditable]')) return;
    if ($$('.overlay').some((o) => !o.hidden)) return;
    const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    let run = null;
    if (ctrl && !e.shiftKey && !e.altKey && key === 'd') run = duplicate;
    else if (ctrl && !e.altKey && key === 'g') run = () => (e.shiftKey ? app.ungroup() : app.combine('group'));
    else if (!ctrl && !e.shiftKey && !e.altKey && key === 'h') run = () => state.selected && app.setHole(!state.selected.userData.hole);
    else if (!ctrl && key === 'm') run = () => mirror(e.altKey ? 'up' : e.shiftKey ? 'depth' : 'side');
    else if (!ctrl && !e.shiftKey && !e.altKey && key === 'd') run = drop;
    if (!run || !state.selected) return;
    e.preventDefault();
    run();
  });

  // Picking something else ends a repeat chain.
  app.refreshHooks.push(() => { if (chain && !picking && !sameSet(selection(), chain.last)) chain = null; });
}
