// Dive In: step inside a room or container and look around from eye level.
// Walk with W A S D, drag to look, and click an item on the left to put it
// down where the cross points. Moving things around works as usual.

import * as THREE from 'three';

const KEYS = {
  w: 'forward', arrowup: 'forward', s: 'back', arrowdown: 'back',
  a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right',
  q: 'turnLeft', e: 'turnRight',
};

export function initWalk(app) {
  const { $, state, world, camera, controls, raycaster } = app;
  const down = new Set();
  let saved = null;
  let yaw = 0;
  let pitch = 0;
  let eye = 1.65;
  let floor = 0;
  let looking = null;

  const solids = () => world.children.filter((o) => !o.userData.hole && !o.userData.roof);

  function pose() {
    camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  }

  // Where to stand: inside the picked container, or in the middle of what is built.
  function chooseSpot() {
    const picked = state.selected;
    const hollow = picked?.userData.param;
    const box = new THREE.Box3();
    if (hollow) box.copy(app.worldBox(picked));
    else for (const o of world.children) if (!o.userData.hole) box.union(app.worldBox(o));
    if (box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3());
    raycaster.set(new THREE.Vector3(center.x, box.min.y + (box.max.y - box.min.y) * 0.5, center.z), new THREE.Vector3(0, -1, 0));
    const hit = raycaster.intersectObjects(solids(), false)[0];
    const ground = hit ? hit.point.y : box.min.y;
    return { x: center.x, z: center.z, ground, height: Math.max(box.max.y - ground, 0.8) };
  }

  function enter() {
    if (app.walking) return;
    if (app.isBusy()) return;
    const spot = chooseSpot();
    if (!spot) {
      app.toast('Build a room or add something first, then press Dive In.');
      return;
    }
    app.select(null);
    saved = {
      position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: controls.target.clone(), fov: camera.fov, near: camera.near,
      rotate: controls.enableRotate, pan: controls.enablePan, zoom: controls.enableZoom,
    };
    floor = spot.ground;
    eye = Math.min(1.65, spot.height * 0.6);
    yaw = 0;
    pitch = 0;
    camera.fov = 75;
    camera.near = 0.05;
    camera.updateProjectionMatrix();
    camera.position.set(spot.x, floor + eye, spot.z);
    pose();
    controls.enableRotate = controls.enablePan = controls.enableZoom = false;
    app.walking = true;
    document.body.classList.add('walking');
    $('#crosshair').hidden = false;
    $('#walkExit').hidden = false;
    $('#diveBtn').classList.add('active');
    app.toast('Inside! W A S D to walk, drag to look around. Click an item on the left to place it where the cross points.');
  }

  function leave() {
    if (!app.walking || app.possessed) return;
    app.walking = false;
    document.body.classList.remove('walking');
    down.clear();
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
    camera.fov = saved.fov;
    camera.near = saved.near;
    camera.updateProjectionMatrix();
    controls.target.copy(saved.target);
    controls.enableRotate = saved.rotate;
    controls.enablePan = saved.pan;
    controls.enableZoom = saved.zoom;
    controls.update();
    $('#crosshair').hidden = true;
    $('#walkExit').hidden = true;
    $('#diveBtn').classList.remove('active');
  }

  $('#diveBtn').addEventListener('click', () => (app.possessed ? app.unpossess() : app.walking ? leave() : enter()));
  $('#walkExit').addEventListener('click', leave);
  app.closers.push(leave);

  /* ------------------------------------------------------------ looking */

  const viewport = $('#viewport');
  viewport.addEventListener('contextmenu', (e) => { if (app.walking) e.preventDefault(); });
  window.addEventListener('pointerdown', (e) => {
    if (!app.walking || app.possessed || e.target !== app.renderer.domElement) return;
    looking = { id: e.pointerId, x: e.clientX, y: e.clientY, right: e.button === 2 };
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!app.walking || !looking || e.pointerId !== looking.id) return;
    // A left drag turns the view only when it started on empty space.
    if (!looking.right && app.gestureType() !== 'view') return;
    yaw -= (e.clientX - looking.x) * 0.0045;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - looking.y) * 0.0045, -1.45, 1.45);
    looking.x = e.clientX;
    looking.y = e.clientY;
    pose();
  });
  const stopLooking = () => { looking = null; };
  window.addEventListener('pointerup', stopLooking);
  window.addEventListener('pointercancel', stopLooking);

  /* ------------------------------------------------------------ walking */

  window.addEventListener('keydown', (e) => {
    if (!app.walking || app.possessed || e.target.matches?.('input, select, textarea') || e.ctrlKey || e.metaKey) return;
    const key = e.key.toLowerCase();
    if (!KEYS[key]) return;
    if (key.startsWith('arrow') && state.selected) return;          // arrows nudge a picked part instead
    down.add(KEYS[key]);
    e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (KEYS[key]) down.delete(KEYS[key]);
  });
  window.addEventListener('blur', () => down.clear());

  // A wall in the way stops you; you slide along it instead.
  function free(from, step) {
    const length = step.length();
    if (length < 1e-6) return true;
    raycaster.set(new THREE.Vector3(from.x, floor + Math.min(0.6, eye * 0.4), from.z), step.clone().normalize());
    raycaster.far = length + 0.3;
    const hit = raycaster.intersectObjects(solids(), false)[0];
    raycaster.far = Infinity;
    return !hit;
  }

  app.frameHooks.push((dt) => {
    if (!app.walking || app.possessed) return;
    const turn = (down.has('turnRight') ? -1 : 0) + (down.has('turnLeft') ? 1 : 0);
    if (turn) { yaw += turn * dt * 1.8; pose(); }
    const forward = (down.has('forward') ? 1 : 0) - (down.has('back') ? 1 : 0);
    const side = (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0);
    if (forward || side) {
      const fast = down.has('shift') ? 2 : 1;
      const speed = 1.4 * eye * dt * fast;
      const move = new THREE.Vector3(
        -Math.sin(yaw) * forward + Math.cos(yaw) * side, 0, -Math.cos(yaw) * forward - Math.sin(yaw) * side,
      ).normalize().multiplyScalar(speed);
      const here = camera.position;
      for (const step of [move, new THREE.Vector3(move.x, 0, 0), new THREE.Vector3(0, 0, move.z)]) {
        if (free(here, step)) { here.add(step); break; }
      }
      // follow steps and slabs under your feet
      raycaster.set(new THREE.Vector3(here.x, floor + eye * 0.5, here.z), new THREE.Vector3(0, -1, 0));
      raycaster.far = eye * 1.5;
      const ground = raycaster.intersectObjects(solids(), false)[0];
      raycaster.far = Infinity;
      if (ground) floor = ground.point.y;
      here.y = floor + eye;
    }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Shift') down.add('shift'); });
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') down.delete('shift'); });

  /* ----------------------------------------------------- placing things */

  // New things go where the cross points, on the floor, a wall or a shelf.
  app.spawnSpot = (obj) => {
    if (!app.walking) return null;
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hit = raycaster.intersectObjects(solids().filter((o) => o !== obj), false)[0];
    if (hit && hit.distance < 14) {
      const normal = app.surfaceNormal(hit);
      if (normal.y > -0.5) return { point: hit.point.clone(), normal, support: hit.object };
    }
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floor);
    const point = raycaster.ray.intersectPlane(ground, new THREE.Vector3())
      ?? camera.position.clone().add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(2)).setY(floor);
    return { point, normal: new THREE.Vector3(0, 1, 0), support: null };
  };

  Object.assign(app, { dive: {
    enter, leave,
    stand(x, y, z) { floor = y; eye = 1.65; pitch = 0; camera.position.set(x, floor + eye, z); pose(); },      // put down somewhere exact (Enter Interior)
  } });
}
