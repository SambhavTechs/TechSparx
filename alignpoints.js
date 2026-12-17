// Align, Tinkercad style (L): with two or more shapes picked, dots appear along the
// left/right, front/back and up/down edges of the whole selection. Hovering a dot shows
// where everything would go as see-through ghosts; clicking it lines them up.
// L again, Esc, or picking something else puts the dots away.

import * as THREE from 'three';

const COLORS = { x: 0xff5f6d, y: 0x5bd67b, z: 0x4ea8ff };
const NAMES = {
  x: { min: 'left sides', center: 'middles (left to right)', max: 'right sides' },
  y: { min: 'bottoms', center: 'middles (up and down)', max: 'tops' },
  z: { min: 'backs', center: 'middles (front to back)', max: 'fronts' },
};

export function initAlignPoints(app) {
  const { $$, state, scene, camera, renderer, raycaster } = app;
  const layer = new THREE.Group();
  const ghostLayer = new THREE.Group();
  layer.add(ghostLayer);
  layer.visible = false;
  scene.add(layer);
  app.overlays.push(layer);                       // no ambient-occlusion shadows from the dots
  app.hiddenInPictures.push(() => [layer]);

  const ghostLook = new THREE.MeshBasicMaterial({ color: 0x3ec6ff, transparent: true, opacity: 0.32, depthWrite: false });
  let active = false, nodes = [], hover = null, sides = '', cursor = '';

  const selection = () => (state.selected ? [state.selected, ...state.extra] : []).filter((o) => !o.userData.mount);
  const boundsOf = (list) => list.reduce((b, o) => b.union(app.worldBox(o)), new THREE.Box3());
  const pick = (b, axis, which) => (which === 'min' ? b.min[axis] : which === 'max' ? b.max[axis] : (b.min[axis] + b.max[axis]) / 2);

  function clear() {
    for (const o of [...layer.children]) {
      if (o === ghostLayer) continue;
      o.geometry.dispose();
      o.material.dispose();
      layer.remove(o);
    }
    ghostLayer.clear();
    nodes = [];
    hover = null;
  }

  // Which sides of the selection face the camera: the dots go there.
  const sidesNow = (c) => `${camera.position.x >= c.x ? '+' : '-'}${camera.position.z >= c.z ? '+' : '-'}`;

  function build() {
    clear();
    const list = selection();
    if (list.length < 2) return stop();
    const b = boundsOf(list);
    const c = b.getCenter(new THREE.Vector3());
    const big = Math.max(...b.getSize(new THREE.Vector3()).toArray(), 0.5);
    const gap = 0.3 + big * 0.06, r = 0.06 + big * 0.012;
    sides = sidesNow(c);
    const xSide = sides[0] === '+' ? b.max.x + gap : b.min.x - gap;
    const zSide = sides[1] === '+' ? b.max.z + gap : b.min.z - gap;
    const place = {
      x: (v) => new THREE.Vector3(v, b.min.y, zSide),
      y: (v) => new THREE.Vector3(xSide, v, zSide),
      z: (v) => new THREE.Vector3(xSide, b.min.y, v),
    };
    for (const axis of ['x', 'y', 'z']) {
      const spots = ['min', 'center', 'max'].map((which) => ({ which, at: place[axis](pick(b, axis, which)) }));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([spots[0].at, spots[2].at]),
        new THREE.LineBasicMaterial({ color: COLORS[axis], depthTest: false, transparent: true, opacity: 0.7 }));
      line.renderOrder = 998;
      layer.add(line);
      for (const { which, at } of spots) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(which === 'center' ? r * 1.15 : r, 18, 12),
          new THREE.MeshBasicMaterial({ color: COLORS[axis], depthTest: false, transparent: true }));
        dot.position.copy(at);
        dot.renderOrder = 999;
        dot.userData = { axis, which };
        layer.add(dot);
        nodes.push(dot);
      }
    }
  }

  // How far each picked shape moves to line up with that dot.
  function moves(axis, which) {
    const list = selection();
    const target = pick(boundsOf(list), axis, which);
    return list.map((o) => [o, target - pick(app.worldBox(o), axis, which)]).filter(([, d]) => Math.abs(d) > 1e-4);
  }

  function showGhosts(dot) {
    ghostLayer.clear();
    if (!dot) return;
    const k = 'xyz'.indexOf(dot.userData.axis);
    for (const [o, d] of moves(dot.userData.axis, dot.userData.which)) {
      o.updateMatrixWorld();
      const ghost = new THREE.Mesh(o.geometry, ghostLook);
      ghost.matrixAutoUpdate = false;
      ghost.matrix.copy(o.matrixWorld);
      ghost.matrix.elements[12 + k] += d;
      ghost.raycast = () => {};
      ghostLayer.add(ghost);
    }
  }

  function line(axis, which) {
    const list = moves(axis, which);
    if (!list.length) { app.toast(`Their ${NAMES[axis][which]} already line up`); return; }
    app.pushUndo();
    const moved = new Set(list.map(([o]) => o));
    for (const [o, d] of list) {
      if (o.userData.fit) app.attach(o, null);
      o.position[axis] += d;
      o.userData.free = true;                 // stays where it is lined up, even in the air
      app.attach(o, null);
      app.keepAboveFloor(o);
      o.updateMatrixWorld();
    }
    moved.forEach((o) => app.followSupport(o, moved));
    app.toast(`Lined up their ${NAMES[axis][which]}`);
    app.refreshInspector();                 // also redraws the dots for the new bounds
  }

  function dotAt(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObjects(nodes, false)[0]?.object ?? null;
  }

  function setHover(dot) {
    if (dot === hover) return;
    hover?.scale.setScalar(1);
    hover = dot;
    hover?.scale.setScalar(1.45);
    renderer.domElement.style.cursor = dot ? 'pointer' : cursor;
    showGhosts(dot);
  }

  function start() {
    if (selection().length < 2) {
      app.toast('Pick two or more shapes first (Shift + click), then press L.');
      return;
    }
    active = true;
    cursor = renderer.domElement.style.cursor;
    layer.visible = true;
    build();
    app.toast('Click a dot to line the shapes up. Hover to see where they go. L or Esc to finish.');
  }

  function stop() {
    if (!active) return;
    active = false;
    clear();
    layer.visible = false;
    renderer.domElement.style.cursor = cursor;
  }

  window.addEventListener('pointermove', (e) => {
    if (active && e.target === renderer.domElement) setHover(dotAt(e));
  });
  // Clicking a dot is ours; any other click goes on as usual.
  window.addEventListener('pointerdown', (e) => {
    if (!active || e.target !== renderer.domElement || e.button !== 0) return;
    const dot = dotAt(e);
    if (!dot) return;
    e.stopPropagation();
    e.preventDefault();
    line(dot.userData.axis, dot.userData.which);
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'l' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
    if (app.walking || state.presenting || e.target.matches?.('input, textarea, select, [contenteditable]')) return;
    if ($$('.overlay').some((o) => !o.hidden)) return;
    e.preventDefault();
    if (active) stop(); else start();
  });

  // The selection changed or moved: redraw, or finish if fewer than two are picked.
  app.refreshHooks.push(() => { if (active) build(); });
  // Turning the view round moves the dots to the sides you can see.
  app.frameHooks.push(() => {
    if (!active || !nodes.length) return;
    const c = boundsOf(selection()).getCenter(new THREE.Vector3());
    if (sidesNow(c) !== sides) build();
  });
  app.closers.push(stop);
}
