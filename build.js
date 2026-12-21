// The Build tool: draw walls, floors, rooms, panels and glass straight onto the scene.

import * as THREE from 'three';
import { UP, box, tidy, standardize } from './geometry.js';

const STEP = 0.25;                  // lengths snap to quarter centimeters
const CORNER_REACH = 0.4;           // how close a drag must be to join a wall end
const ANGLE_STEP = Math.PI / 12;    // walls prefer multiples of 15 degrees

const HINTS = {
  wall: 'Drag on the floor to draw a wall. Ends snap together. Press Move to drag shapes.',
  room: 'Drag a rectangle to raise a whole room with a floor and four walls.',
  slab: 'Drag a rectangle to lay a floor. Start on top of a wall to lay a roof.',
  stick: 'Drag on any side of a shape to stick a flat panel onto it.',
  glaze: 'Drag on a wall to cut a fixed pane of glass. Click an empty opening to fill it.',
  door: 'Click a wall to add a door. Click a door to open or close it.',
  window: 'Click a wall to add a window. Click a window to open or close it.',
  roof: 'Point at a room or its walls and click. The blue shape shows the roof.',
};

export function initBuild(app) {
  const { $, $$, state, world, scene, camera, raycaster } = app;
  let mode = 'wall';

  const ghost = new THREE.Group();
  scene.add(ghost);
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: 0x3ee6ff, transparent: true, opacity: 0.4, depthWrite: false });
  app.hiddenInPictures.push(() => [ghost]);

  const snap = (v) => Math.round(v / STEP) * STEP;
  const wallHeight = () => +$('#buildHeight').value;
  const thickness = () => +$('#buildThick').value;

  function showGhost(pieces) {
    clearGhost();
    for (const p of pieces) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...p.size), ghostMaterial);
      mesh.position.copy(p.position);
      mesh.quaternion.copy(p.quaternion);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0x3ee6ff })));
      ghost.add(mesh);
    }
  }

  function clearGhost() {
    for (const mesh of ghost.children) {
      mesh.geometry.dispose();
      mesh.children.forEach((c) => { c.geometry.dispose(); c.material.dispose(); });
    }
    ghost.clear();
    $('#measure').hidden = true;
  }

  function measure(event, text) {
    const rect = $('#stage').getBoundingClientRect();
    const el = $('#measure');
    el.textContent = text;
    el.style.left = `${event.clientX - rect.left + 16}px`;
    el.style.top = `${event.clientY - rect.top + 16}px`;
    el.hidden = false;
  }

  /* ---------------------------------------------------------- snapping */

  // Both ends of every wall already built, so new walls can join them.
  function corners(level) {
    const out = [];
    for (const obj of world.children) {
      if (obj.userData.kind !== 'wall') continue;
      if (Math.abs(app.worldBox(obj).min.y - level) > 0.3) continue;
      const size = app.currentSize(obj);
      const along = new THREE.Vector3(Math.max(0, size.x - size.z) / 2, 0, 0).applyQuaternion(obj.quaternion);
      for (const sign of [1, -1]) out.push(obj.position.clone().addScaledVector(along, sign).setY(level));
    }
    return out;
  }

  function snapPoint(point) {
    const near = corners(point.y)
      .map((c) => ({ c, d: Math.hypot(c.x - point.x, c.z - point.z) }))
      .filter((x) => x.d < CORNER_REACH)
      .sort((a, b) => a.d - b.d)[0];
    return near ? near.c : new THREE.Vector3(snap(point.x), point.y, snap(point.z));
  }

  function wallEnd(start, raw) {
    const joined = corners(raw.y).find((c) => Math.hypot(c.x - raw.x, c.z - raw.z) < CORNER_REACH && c.distanceTo(start) > 0.3);
    if (joined) return joined;
    const dx = raw.x - start.x, dz = raw.z - start.z;
    let angle = Math.atan2(dz, dx);
    const tidy15 = Math.round(angle / ANGLE_STEP) * ANGLE_STEP;
    if (Math.abs(angle - tidy15) < THREE.MathUtils.degToRad(6)) angle = tidy15;
    const length = snap(Math.hypot(dx, dz));
    return new THREE.Vector3(start.x + Math.cos(angle) * length, start.y, start.z + Math.sin(angle) * length);
  }

  /* ----------------------------------------------------------- pieces */

  const flatTurn = (angle) => new THREE.Quaternion().setFromAxisAngle(UP, angle);

  function wallPiece(a, b, name = 'Wall') {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const t = thickness(), h = wallHeight();
    return {
      name, kind: 'wall', length,
      size: [length + t, h, t],                 // a little extra so corners close up
      position: a.clone().add(b).multiplyScalar(0.5).setY(a.y + h / 2),
      quaternion: flatTurn(Math.atan2(a.z - b.z, b.x - a.x)),
    };
  }

  function slabPiece(a, b, name = 'Floor Panel') {
    const t = thickness();
    return {
      name, kind: 'panel',
      size: [Math.abs(b.x - a.x), t, Math.abs(b.z - a.z)],
      position: new THREE.Vector3((a.x + b.x) / 2, a.y + t / 2, (a.z + b.z) / 2),
      quaternion: new THREE.Quaternion(),
    };
  }

  function roomPieces(a, b) {
    const floor = slabPiece(a, b, 'Room Floor');
    const t = thickness();
    const y = a.y + t;
    const [x0, x1] = [Math.min(a.x, b.x) + t / 2, Math.max(a.x, b.x) - t / 2];
    const [z0, z1] = [Math.min(a.z, b.z) + t / 2, Math.max(a.z, b.z) - t / 2];
    const side = (px, pz, qx, qz, name) => wallPiece(new THREE.Vector3(px, y, pz), new THREE.Vector3(qx, y, qz), name);
    return [floor,
      side(x0, z0, x1, z0, 'Back Wall'), side(x1, z1, x0, z1, 'Front Wall'),
      side(x0, z1, x0, z0, 'Left Wall'), side(x1, z0, x1, z1, 'Right Wall')];
  }

  function create(piece, support, normal = UP) {
    const color = $('#buildColor').value;
    const obj = app.addObject(tidy(standardize(box(...piece.size), color)), piece.name, { kind: piece.kind });
    obj.userData.normal = normal.toArray();
    app.setRotation(obj, piece.quaternion);
    obj.position.copy(piece.position);
    obj.updateMatrixWorld();
    if (support) {
      const base = piece.position.clone().addScaledVector(normal, -piece.size[1] / 2);
      app.attach(obj, support, base, normal);
    }
    window.TechSparxArchitecture?.upgrade(obj);          // hook 1: walls, rooms, floors and panels get their hard-surface look at once (architecture-ultra.js)
    return obj;
  }

  /* ------------------------------------------------------------ gestures */

  function floorPoint(event, level) {
    app.aim(event);
    const point = raycaster.ray.intersectPlane(new THREE.Plane(UP, -level), new THREE.Vector3());
    if (!point) return null;
    const limit = app.FLOOR_SIZE / 2;
    point.x = THREE.MathUtils.clamp(point.x, -limit, limit);
    point.z = THREE.MathUtils.clamp(point.z, -limit, limit);
    return point;
  }

  // Walls, rooms and floors are drawn on the floor or on top of something.
  function drawOnLevel(event) {
    const hit = app.pick(event);
    const onTop = hit && app.surfaceNormal(hit).y > 0.9;
    const level = onTop ? hit.point.y : 0;
    const raw = floorPoint(event, level);
    if (!raw) return null;
    if (!hit && (Math.abs(raw.x) >= app.FLOOR_SIZE / 2 || Math.abs(raw.z) >= app.FLOOR_SIZE / 2)) return null;
    const support = onTop ? hit.object : null;
    const start = snapPoint(raw);
    let pieces = [];
    return {
      type: 'custom',
      move(e) {
        const now = floorPoint(e, level);
        if (!now) return;
        if (mode === 'wall') {
          const end = wallEnd(start, now);
          pieces = start.distanceTo(end) < 0.25 ? [] : [wallPiece(start, end)];
          measure(e, pieces.length ? `${pieces[0].length.toFixed(2)} cm` : '');
        } else {
          const end = snapPoint(now);
          const w = Math.abs(end.x - start.x), d = Math.abs(end.z - start.z);
          const small = mode === 'room' ? 1 : 0.25;
          pieces = w < small || d < small ? [] : (mode === 'room' ? roomPieces(start, end) : [slabPiece(start, end)]);
          measure(e, `${w.toFixed(2)} × ${d.toFixed(2)} cm`);
        }
        showGhost(pieces);
      },
      up(e, cancelled) {
        clearGhost();
        if (cancelled || !pieces.length) {
          if (!cancelled) app.toast(mode === 'wall' ? 'Drag to draw the wall.' : 'Drag a bigger rectangle.');
          return;
        }
        app.pushUndo();
        const first = create(pieces[0], support);
        pieces.slice(1).forEach((p) => create(p, first));
        app.select(first);
        app.toast(mode === 'room' ? 'Room built. Try Glass Window on a wall.' : `${pieces[0].name} added`);
      },
    };
  }

  function drawOnFace(event) {
    const hit = app.pick(event);
    if (!hit) return null;
    const normal = app.surfaceNormal(hit);
    const [u, v] = app.axisPair(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, normal, u.clone().cross(normal)));
    let pieces = [];
    return {
      type: 'custom',
      move(e) {
        app.aim(e);
        const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
        if (!point) return;
        const rel = point.sub(hit.point);
        const du = snap(rel.dot(u)), dv = snap(rel.dot(v));
        const w = u.clone().cross(normal);
        const along = dv * Math.sign(w.dot(v));
        pieces = Math.abs(du) < 0.25 || Math.abs(dv) < 0.25 ? [] : [{
          name: 'Panel', kind: 'panel',
          size: [Math.abs(du), thickness(), Math.abs(dv)],
          position: hit.point.clone().addScaledVector(u, du / 2).addScaledVector(w, along / 2).addScaledVector(normal, thickness() / 2),
          quaternion: turn,
        }];
        showGhost(pieces);
        measure(e, `${Math.abs(du).toFixed(2)} × ${Math.abs(dv).toFixed(2)} cm`);
      },
      up(e, cancelled) {
        clearGhost();
        if (cancelled || !pieces.length) return;
        app.pushUndo();
        create(pieces[0], hit.object, normal);
        app.toast('Panel stuck on');
      },
    };
  }

  function addGlass(gap) {
    const pane = app.addObject(tidy(standardize(box(1, 1, 0.1), '#a8e6ff')), 'Glass Pane', { kind: 'panel', opacity: 0.35 });
    app.fitPane(pane, gap.owner, gap.index);
    app.select(null);
  }

  // The empty opening under the pointer, if there is one.
  function openingAt(event) {
    app.aim(event);
    let best = null;
    for (const free of app.freeGaps(null)) {
      const g = app.gapInWorld(free.owner, free.gap);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(g.n.clone().normalize(), g.center);
      const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
      if (!point) continue;
      const rel = point.sub(g.center);
      const inside = (arrow) => Math.abs(rel.dot(arrow) / arrow.lengthSq()) <= 1;
      const distance = g.center.distanceTo(raycaster.ray.origin);
      if (inside(g.u) && inside(g.v) && (!best || distance < best.distance)) best = { ...free, distance };
    }
    return best;
  }

  function glaze(event) {
    const opening = openingAt(event);
    if (opening) {
      return {
        type: 'custom',
        move() {},
        up(e, cancelled) {
          if (cancelled) return;
          app.pushUndo();
          addGlass(opening);
          app.toast('Glass fitted');
        },
      };
    }
    const hit = app.pick(event);
    if (!hit) return null;
    return {
      type: 'window', obj: hit.object, ...app.startWindow(hit),
      async done(g) {
        const before = state.gapCount;
        await app.finishWindow(g);
        const gap = app.newestFreeGap();
        if (gap && gap.gap.order > before) {
          addGlass(gap);                  // one Undo removes the glass and the window
          app.toast('Glass window added');
        }
      },
    };
  }

  // Roofs, doors and windows are made in house.js. Once the click finishes (and again after the opening is cut), dress them.
  function dressAfter(gesture) {
    if (!gesture?.up) return gesture;
    const up = gesture.up;
    gesture.up = function (...args) {
      const result = up.apply(this, args);
      for (const ms of [0, 700]) setTimeout(() => window.TechSparxArchitecture?.refresh(), ms);
      return result;
    };
    return gesture;
  }

  app.buildMode = () => mode;
  app.pointerTools.build = {
    hint: () => HINTS[mode],
    down(event) {
      if (app.buildActions[mode]) return dressAfter(app.buildActions[mode](event));   // hook 2: roof, door and window clicks
      if (mode === 'stick') return drawOnFace(event);
      if (mode === 'glaze') return glaze(event);
      return drawOnLevel(event);
    },
  };

  $('#buildChoices').addEventListener('click', (event) => {
    const button = event.target.closest('.choice');
    if (!button) return;
    mode = button.dataset.build;
    $$('#buildChoices .choice').forEach((b) => b.classList.toggle('active', b === button));
    $$('[data-mode-of]').forEach((el) => { el.hidden = !el.dataset.modeOf.split(' ').includes(mode); });
    app.updateToolUI();
  });
  for (const [input, output] of [['#buildHeight', '#buildHeightOut'], ['#buildThick', '#buildThickOut']]) {
    const update = () => { $(output).textContent = `${$(input).value} cm`; };
    $(input).addEventListener('input', update);
    update();
  }
  $('#planBtn').addEventListener('click', () => {
    const distance = camera.position.distanceTo(app.controls.target);
    app.controls.target.set(0, 0, 0);
    camera.position.set(0, Math.max(20, distance), 0.02);
    app.controls.update();
  });
}
