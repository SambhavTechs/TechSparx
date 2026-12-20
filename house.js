// Roofs in one click, and doors and windows that open.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { UP, ADDITION, box, csg, tidy, standardize, weld, sealSeams, buildGeometry } from './geometry.js';

const ROOF_LAYER_HIDDEN = 1;       // nothing on this layer is drawn or clickable
const FRAME = 0.1;
const SPEED = 3.2;                 // how fast doors and windows swing (per second)

const DEFAULTS = {
  door: { w: 1, h: 1.9, style: 'swing', color: '#a0673f', name: 'Door' },
  window: { w: 1.3, h: 1, style: 'swing', color: '#f4f4f6', name: 'Window' },
};

/* ============================================================ geometry */

function block(w, h, d, x, y, z, color) {
  return standardize(box(w, h, d, x, y, z), color);
}

// The frame stays put; the leaf swings or slides. Local axes: x along the wall,
// y up, z out of the face. The origin is the middle of the opening.
export function fixtureGeometry(f, open) {
  const { type, style, w, h, t, color, hinge } = f;
  const door = type === 'door';
  const side = hinge === 'right' ? 1 : -1;
  const deep = t + 0.06;
  const frame = [
    block(FRAME, h, deep, -w / 2 + FRAME / 2, 0, 0, color),
    block(FRAME, h, deep, w / 2 - FRAME / 2, 0, 0, color),
    block(w - FRAME * 2, FRAME, deep, 0, h / 2 - FRAME / 2, 0, color),
  ];
  if (!door) frame.push(block(w - FRAME * 2, FRAME, deep + 0.08, 0, -h / 2 + FRAME / 2, 0, color));

  const lw = w - FRAME * 2;
  const lh = door ? h - FRAME : h - FRAME * 2;
  const ly = door ? -FRAME / 2 : 0;
  const leaf = [];
  let glass = null;
  if (door) {
    leaf.push(block(lw, lh, 0.08, 0, ly, 0, color));
    // two raised panels and a handle on each side
    for (const [py, ph] of [[lh * 0.22, lh * 0.34], [-lh * 0.24, lh * 0.34]]) {
      leaf.push(block(lw * 0.64, ph, 0.12, 0, ly + py, 0, `#${new THREE.Color(color).multiplyScalar(0.72).getHexString()}`));
    }
    leaf.push(block(0.09, 0.09, 0.24, -side * (lw / 2 - 0.14), ly - lh * 0.02, 0, '#ffd23f'));
  } else {
    const bar = Math.min(0.08, lw / 8, lh / 8);
    leaf.push(
      block(bar, lh, 0.07, -lw / 2 + bar / 2, 0, 0, color),
      block(bar, lh, 0.07, lw / 2 - bar / 2, 0, 0, color),
      block(lw - bar * 2, bar, 0.07, 0, lh / 2 - bar / 2, 0, color),
      block(lw - bar * 2, bar, 0.07, 0, -lh / 2 + bar / 2, 0, color),
      block(bar * 0.6, lh - bar * 2, 0.05, 0, 0, 0, color),
      block(0.05, 0.16, 0.14, -side * (lw / 2 - bar / 2), 0, 0, '#6c757d'),
    );
    glass = box(lw - bar * 2, lh - bar * 2, 0.025);
  }

  const move = new THREE.Matrix4();
  if (style === 'slide') {
    // slides along the outside of the wall, away from the handle side
    move.makeTranslation(side * lw * 0.94 * open, 0, t / 2 + 0.09 * Math.min(1, open * 6));
  } else {
    const pivot = new THREE.Vector3(side * lw / 2, 0, (t / 2 - 0.05) * Math.min(1, open * 6));
    const angle = side * open * THREE.MathUtils.degToRad(105);
    move.makeTranslation(pivot.x, 0, pivot.z)
      .multiply(new THREE.Matrix4().makeRotationY(angle))
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, 0, 0));
  }
  leaf.forEach((g) => g.applyMatrix4(move));
  glass?.applyMatrix4(move);
  const all = [...frame, ...leaf];
  const geometry = mergeGeometries(all);
  all.forEach((g) => g.dispose());
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData = { open, glass };
  return geometry;
}

// Roofs are solid and closed, so they print and cut like any other shape.
export function roofGeometry({ style, w, d, h, color }) {
  const turned = d > w;                       // the ridge runs along the longer side
  const long = turned ? d : w, short = turned ? w : d;
  const x = long / 2, z = short / 2, y = h / 2;
  const base = [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]];
  let geometry;
  if (style === 'flat') {
    geometry = box(w, 0.2, d);
  } else {
    let top;
    if (style === 'gable') top = [[-x, y, 0], [x, y, 0]];
    else if (style === 'shed') top = [[-x, y, -z], [x, y, -z]];
    else {
      const ridge = Math.max(0.02, x - z);
      top = [[-ridge, y, 0], [ridge, y, 0]];
    }
    geometry = new ConvexGeometry([...base, ...top].map((p) => new THREE.Vector3(...p)));
    if (turned) geometry.rotateY(Math.PI / 2);
  }
  const result = tidy(standardize(geometry, color));
  geometry.dispose();
  return result;
}

/* ================================================================= app */

export function initHouse(app) {
  const { $, state, world, scene, camera, controls, renderer, raycaster } = app;
  const isFixture = (o) => !!o?.userData.fixture;
  const isRoof = (o) => !!o?.userData.roof;
  const fixturesOn = (wall) => world.children.filter((o) => o.userData.mount && o.userData.supportId === wall.userData.id);
  let roofsHidden = false;

  /* ------------------------------------------------ staying in the wall */

  // Put a door or window back in its opening after the wall moved or changed size.
  function seat(obj, wall) {
    const m = obj.userData.mount;
    wall.updateMatrixWorld();
    const turn = new THREE.Quaternion().fromArray(m.q);
    obj.position.copy(wall.localToWorld(new THREE.Vector3().fromArray(m.p)));
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, wall.quaternion.clone().multiply(turn));
    const stretch = (axis) => new THREE.Vector3().setComponent(axis, 1).applyQuaternion(turn)
      .multiply(wall.scale).divide(new THREE.Vector3().fromArray(m.s)).length();
    obj.scale.set(stretch(0), stretch(1), stretch(2));
    obj.updateMatrixWorld();
  }

  // The wall's surface was re-centered or its size baked in: keep openings lined up.
  function bakeMounts(wall, scale, offset) {
    for (const obj of fixturesOn(wall)) {
      const m = obj.userData.mount;
      obj.userData.mount = {
        q: m.q,
        p: new THREE.Vector3().fromArray(m.p).multiply(scale).sub(offset).toArray(),
        s: new THREE.Vector3().fromArray(m.s).divide(scale).toArray(),
      };
    }
  }

  /* ------------------------------------------------- planning an opening */

  // Where would a door or window go if the student clicked here?
  function planOpening(hit, type, size = DEFAULTS[type]) {
    if (!hit || isFixture(hit.object) || isRoof(hit.object)) return null;
    const wall = hit.object;
    const normal = app.surfaceNormal(hit);
    if (Math.abs(normal.y) > 0.15) return { error: `Point at the side of a wall to add a ${type}.` };
    if (new THREE.Vector3(0, 1, 0).applyQuaternion(wall.quaternion).y < 0.99) return { error: 'The wall has to stand upright.' };
    normal.setY(0).normalize();
    const along = new THREE.Vector3().crossVectors(UP, normal);

    // How far the wall's face stretches sideways and up.
    wall.updateMatrixWorld();
    const p = wall.geometry.attributes.position;
    const v = new THREE.Vector3();
    const face = normal.dot(hit.point);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(wall.matrixWorld);
      if (Math.abs(normal.dot(v) - face) > 0.05) continue;
      const a = along.dot(v);
      left = Math.min(left, a); right = Math.max(right, a);
      bottom = Math.min(bottom, v.y); top = Math.max(top, v.y);
    }
    const w = Math.min(size.w, right - left - 0.3);
    const h = Math.min(size.h, top - bottom - (type === 'door' ? 0.15 : 0.3));
    if (!(w >= 0.4 && h >= 0.4)) return { error: 'That side is too small. Pick a bigger wall.' };

    const a = THREE.MathUtils.clamp(Math.round(along.dot(hit.point) * 10) / 10, left + w / 2 + 0.15, right - w / 2 - 0.15);
    const y = type === 'door' ? bottom + h / 2
      : THREE.MathUtils.clamp(Math.round(hit.point.y * 10) / 10, bottom + h / 2 + 0.15, top - h / 2 - 0.15);
    const inward = normal.clone().negate();
    const measured = app.thicknessAt(wall, hit.point, inward) ?? 0.2;
    const t = Math.min(measured, 1);
    const center = hit.point.clone()
      .addScaledVector(along, a - along.dot(hit.point))
      .setY(y)
      .addScaledVector(normal, -t / 2);
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, UP, normal));

    for (const other of fixturesOn(wall)) {
      const rel = other.position.clone().sub(center);
      const o = other.userData.fixture;
      if (Math.abs(rel.dot(normal)) < 0.5 && Math.abs(rel.dot(along)) < (o.w * other.scale.x + w) / 2 - 0.01
        && Math.abs(rel.y) < (o.h * other.scale.y + h) / 2 - 0.01) {
        return { error: 'There is already a door or window there.', existing: other };
      }
    }
    return { wall, center, quaternion, w, h, t, through: measured <= 1 };
  }

  // The cutting block, in the wall's own space.
  function openingBlock(wall, center, quaternion, w, h, depth, drop = 0) {
    const inverse = wall.quaternion.clone().invert();
    const turn = inverse.clone().multiply(quaternion);
    const middle = center.clone().sub(wall.position).applyQuaternion(inverse);
    return box(w, h + drop, depth, 0, -drop / 2, 0)
      .applyQuaternion(turn).translate(middle.x, middle.y, middle.z);
  }

  async function install(plan, type, settings) {
    const { wall, center, quaternion, w, h, t } = plan;
    const base = { ...DEFAULTS[type], ...settings };
    const f = { type, style: base.style, color: base.color, hinge: base.hinge ?? 'left', w, h, t, open: 0 };
    wall.updateMatrixWorld();
    const before = wall.geometry;
    const cutter = openingBlock(wall, center, quaternion, w, h, t + 0.05, type === 'door' ? 0.03 : 0);
    await app.cut(wall, cutter, {});
    if (wall.geometry === before) return null;            // the cut did not happen
    const obj = app.addObject(fixtureGeometry(f, 0), base.name, { fixture: f, free: true, supportId: wall.userData.id });
    wall.updateMatrixWorld();
    obj.userData.mount = {
      p: wall.worldToLocal(center.clone()).toArray(),
      q: wall.quaternion.clone().invert().multiply(quaternion).toArray(),
      s: wall.scale.toArray(),
    };
    seat(obj, wall);
    app.select(obj);
    app.toast(`${base.name} added. Click it to open and close it.`);
    return obj;
  }

  // Fill the opening back in, so removing a door leaves a whole wall again.
  function patch(obj) {
    const wall = app.byId(obj.userData.supportId);
    if (!wall) return;
    const f = obj.userData.fixture;
    seat(obj, wall);
    const shade = app.colorOf(wall);
    const filler = standardize(openingBlock(wall, obj.position, obj.quaternion,
      f.w * obj.scale.x + 0.004, f.h * obj.scale.y + (f.type === 'door' ? 0 : 0.004), f.t * obj.scale.z), shade);
    const sized = app.sizedGeometry(wall);
    try {
      const raw = csg(sized, filler, ADDITION);
      const result = buildGeometry(sealSeams(weld(raw)));
      raw.dispose();
      app.applyCut(wall, result);
    } catch (error) {
      console.warn('Could not fill the opening', error);
    }
    sized.dispose();
    filler.dispose();
  }

  // Removing a wall takes its doors and windows with it; removing one fills the hole.
  function beforeDelete(list) {
    const doomed = new Set(list);
    for (const obj of list) fixturesOn(obj).forEach((o) => doomed.add(o));
    for (const obj of doomed) {
      if (isFixture(obj) && !doomed.has(app.byId(obj.userData.supportId))) patch(obj);
    }
    return [...doomed];
  }

  /* --------------------------------------------------- opening, closing */

  function toggle(obj, open) {
    if (!isFixture(obj)) return;
    const f = obj.userData.fixture;
    obj.userData.fixture = { ...f, open: open ?? (f.open > 0.5 ? 0 : 1) };
    app.revision++;
    if (state.selected === obj) app.refreshInspector();
  }

  const allFixtures = () => world.children.filter(isFixture);

  function toggleAll() {
    const list = allFixtures();
    if (!list.length) { app.toast('Add a door or window first.'); return; }
    const open = list.some((o) => o.userData.fixture.open < 0.5) ? 1 : 0;
    list.forEach((o) => toggle(o, open));
  }

  const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0xa8e6ff, transparent: true, opacity: 0.35, roughness: 0.15, side: THREE.DoubleSide, depthWrite: false,
  });

  // Give a window its see-through pane, and make the pane clickable.
  function dressGlass(obj) {
    const shape = obj.geometry.userData.glass;
    let pane = obj.children.find((c) => !c.userData.isArchDressing);
    if (!shape) { if (pane) obj.remove(pane); return; }
    if (!pane) {
      pane = new THREE.Mesh(shape, glassMaterial);
      obj.add(pane);
      obj.raycast = function raycast(caster, found) {
        THREE.Mesh.prototype.raycast.call(this, caster, found);
        const through = [];
        this.children.find((c) => !c.userData.isArchDressing)?.raycast(caster, through);
        for (const hit of through) found.push({ ...hit, object: this });
      };
    }
    if (pane.geometry !== shape) pane.geometry = shape;
    pane.updateMatrixWorld(true);
  }

  function animate(dt) {
    for (const obj of allFixtures()) {
      const f = obj.userData.fixture;
      const shown = obj.geometry.userData.open;
      const unbuilt = shown === undefined || (f.type === 'window' && !obj.geometry.userData.glass);
      if (unbuilt || Math.abs(shown - f.open) > 1e-4) {
        const next = unbuilt ? f.open : shown + Math.sign(f.open - shown) * Math.min(Math.abs(f.open - shown), SPEED * dt);
        app.replaceGeometry(obj, fixtureGeometry(f, next));
      }
      dressGlass(obj);
    }
  }

  /* -------------------------------------------------------------- roofs */

  const yawOf = (obj) => {
    const x = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
    const a = Math.atan2(-x.z, x.x);
    return a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
  };

  // The walls that belong together with the shape that was pointed at.
  function structureAround(start) {
    const walls = world.children.filter((o) => o.userData.kind === 'wall');
    let seeds = start.userData.kind === 'wall' ? [start]
      : walls.filter((o) => o.userData.supportId === start.userData.id);
    if (!seeds.length && isFixture(start)) {
      const wall = app.byId(start.userData.supportId);
      return wall ? structureAround(wall) : null;
    }
    if (!seeds.length) return [start];
    const found = new Set(seeds);
    const queue = [...seeds];
    while (queue.length) {
      const here = app.worldBox(queue.pop()).expandByScalar(0.2);
      for (const other of walls) {
        if (found.has(other)) continue;
        const there = app.worldBox(other);
        if (here.intersectsBox(there) && Math.abs(there.max.y - here.max.y + 0.2) < 0.45) {
          found.add(other);
          queue.push(other);
        }
      }
    }
    return [...found];
  }

  const roofSettings = () => ({
    style: $('#roofStyle').value,
    h: +$('#roofRise').value,
    over: +$('#roofOver').value,
    color: $('#roofColor').value,
  });

  // The footprint is measured along the walls' own direction, so turned rooms fit too.
  function planRoof(target) {
    const members = structureAround(target);
    if (!members) return null;
    const yaw = yawOf(members[0]);
    const unturn = new THREE.Quaternion().setFromAxisAngle(UP, -yaw);
    const bounds = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const obj of members) {
      obj.updateMatrixWorld();
      const p = obj.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) bounds.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(obj.matrixWorld).applyQuaternion(unturn));
    }
    const size = bounds.getSize(new THREE.Vector3());
    if (size.x < 0.6 || size.z < 0.6) return { error: 'Build at least two walls that meet, or a room, then add the roof.' };
    const s = roofSettings();
    const roof = { ...s, w: size.x + s.over * 2, d: size.z + s.over * 2, h: s.style === 'flat' ? 0.2 : s.h };
    const quaternion = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const base = bounds.getCenter(new THREE.Vector3()).setY(bounds.max.y).applyQuaternion(quaternion);
    // Hang it from the floor under the walls when there is one, so everything moves together.
    const floor = app.byId(members[0].userData.supportId);
    const support = floor && members.every((m) => m.userData.supportId === floor.userData.id) ? floor : members[0];
    const old = world.children.find((o) => isRoof(o)
      && Math.hypot(o.position.x - base.x, o.position.z - base.z) < 0.6
      && Math.abs(o.position.y - o.userData.roof.h / 2 - base.y) < 0.4);
    return { roof, base, quaternion, support, old };
  }

  function applyRoof(obj, roof) {
    const bottom = app.worldBox(obj).min.y;
    obj.userData.roof = roof;
    app.replaceGeometry(obj, roofGeometry(roof));
    obj.scale.set(1, 1, 1);
    obj.position.y = bottom + roof.h / 2;
    obj.updateMatrixWorld();
    const support = app.byId(obj.userData.supportId);
    if (support) app.attach(obj, support, obj.position.clone().setY(bottom), UP);
  }

  function addRoof(target) {
    if (isRoof(target)) return restyle(target);
    const plan = planRoof(target);
    if (!plan) return null;
    if (plan.error) { app.toast(plan.error); return null; }
    showRoofs(true);
    app.pushUndo();
    if (plan.old) { app.select(null); plan.old.material.dispose(); world.remove(plan.old); }
    const obj = app.addObject(roofGeometry(plan.roof), 'Roof', { roof: plan.roof, free: true });
    app.setRotation(obj, plan.quaternion);
    obj.position.copy(plan.base).y += plan.roof.h / 2;
    obj.updateMatrixWorld();
    app.attach(obj, plan.support, plan.base, UP);
    app.select(obj);
    app.toast(plan.old ? 'Roof replaced' : 'Roof added. Hide Roofs lets you look inside.');
    return obj;
  }

  function restyle(obj) {
    app.pushUndo();
    const s = roofSettings();
    const was = obj.userData.roof;
    const grow = (s.over - was.over) * 2;
    applyRoof(obj, { ...s, w: was.w * obj.scale.x + grow, d: was.d * obj.scale.z + grow, h: s.style === 'flat' ? 0.2 : s.h });
    app.select(obj);
    return obj;
  }

  function showRoofs(show) {
    roofsHidden = !show;
    const button = $('#hideRoofs');
    button.classList.toggle('active', roofsHidden);
    button.querySelector('span').textContent = roofsHidden ? 'Show Roofs' : 'Hide Roofs';
    if (roofsHidden && isRoof(state.selected)) app.select(null);
  }

  /* ------------------------------------------------- build tool actions */

  const ghost = new THREE.Mesh(new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ color: 0x3ee6ff, transparent: true, opacity: 0.35, depthWrite: false }));
  ghost.visible = false;
  scene.add(ghost);
  app.hiddenInPictures.push(() => [ghost]);
  let ghostKey = '';

  const click = (action) => ({
    type: 'custom',
    move() {},
    up(event, cancelled) { if (!cancelled) action(event); },
  });

  app.buildActions.roof = (event) => {
    const hit = app.pick(event);
    if (!hit) return null;
    return click(() => addRoof(hit.object));
  };

  for (const type of ['door', 'window']) {
    app.buildActions[type] = (event) => {
      const hit = app.pick(event);
      if (!hit) return null;
      if (isFixture(hit.object)) return click(() => { app.select(hit.object); toggle(hit.object); });
      const plan = planOpening(hit, type);
      if (!plan) return null;
      return click(() => {
        if (plan.error) { app.toast(plan.error); return; }
        install(plan, type);
      });
    };
  }

  function updateGhost() {
    const mode = state.tool === 'build' ? app.buildMode() : null;
    const wanted = ['roof', 'door', 'window'].includes(mode) && app.lastPointer.inside && !app.isBusy() && !state.presenting;
    if (!wanted) { ghost.visible = false; ghostKey = ''; return; }
    const key = [mode, app.lastPointer.x, app.lastPointer.y, camera.position.toArray().map((n) => n.toFixed(2)), app.revision,
      ...Object.values(roofSettings())].join();
    if (key === ghostKey) return;
    ghostKey = key;
    const event = { clientX: app.lastPointer.x, clientY: app.lastPointer.y };
    ghost.visible = false;
    let geometry = null;
    if (mode === 'roof') {
      const hit = app.pick(event);
      const plan = hit && !isRoof(hit.object) ? planRoof(hit.object) : null;
      if (plan && !plan.error) {
        geometry = roofGeometry(plan.roof);
        ghost.quaternion.copy(plan.quaternion);
        ghost.position.copy(plan.base).y += plan.roof.h / 2;
      }
    } else {
      const plan = planOpening(app.pick(event), mode);
      if (plan && !plan.error) {
        geometry = box(plan.w, plan.h, plan.t + 0.1);
        ghost.quaternion.copy(plan.quaternion);
        ghost.position.copy(plan.center);
      }
    }
    if (geometry) {
      ghost.geometry.dispose();
      ghost.geometry = geometry;
      ghost.visible = true;
    }
  }

  app.frameHooks.push((dt) => {
    animate(dt);
    updateGhost();
    for (const obj of world.children) {
      if (isRoof(obj)) obj.layers.set(roofsHidden && !state.presenting ? ROOF_LAYER_HIDDEN : 0);
    }
  });

  /* ---------------------------------------------------------- inspector */

  // Changing a door's size means filling the old opening and cutting a new one.
  async function resizeFixture(obj, key, value) {
    const wall = app.byId(obj.userData.supportId);
    if (!wall || state.busy) return;
    const f = obj.userData.fixture;
    const settings = { style: f.style, color: f.color, hinge: f.hinge };
    const size = { w: f.w * obj.scale.x, h: f.h * obj.scale.y, [key]: value };
    const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.quaternion);
    const aimAt = obj.position.clone().addScaledVector(outward, f.t * obj.scale.z / 2);
    const bottom = obj.position.y - f.h * obj.scale.y / 2;
    app.pushUndo();
    patch(obj);
    app.select(null);
    obj.material.dispose();
    world.remove(obj);
    // Look straight at the old spot to plan the new opening there.
    if (f.type === 'door') aimAt.y = bottom + size.h / 2;
    const from = aimAt.clone().addScaledVector(outward, 0.6);
    wall.updateMatrixWorld();
    raycaster.set(from, outward.clone().negate());
    const hit = raycaster.intersectObject(wall, false)[0];
    const plan = planOpening(hit, f.type, size);
    if (!plan || plan.error) {
      app.rollback();
      app.toast(plan?.error ?? 'That size does not fit there.');
      return;
    }
    const made = await install(plan, f.type, settings);
    app.dropUndo();                                       // the cut added a second step
    if (made) toggle(made, f.open);
  }

  function change(key, value) {
    const obj = state.selected;
    if (!isFixture(obj)) return;
    if (key === 'w' || key === 'h') { resizeFixture(obj, key, value); return; }
    app.pushUndo();
    obj.userData.fixture = { ...obj.userData.fixture, [key]: value };
    const geometry = fixtureGeometry(obj.userData.fixture, obj.geometry.userData.open ?? 0);
    app.replaceGeometry(obj, geometry);
    app.refreshInspector();
  }

  app.refreshHooks.push(() => {
    const obj = state.selected;
    $('#picked').classList.toggle('fixture', isFixture(obj));
    $('#fixtureBox').hidden = !isFixture(obj);
    $('#roofBtn').hidden = !obj || isFixture(obj) || isRoof(obj)
      || !(obj.userData.kind === 'wall' || obj.userData.param?.kind === 'room'
        || world.children.some((o) => o.userData.kind === 'wall' && o.userData.supportId === obj.userData.id));
    if (isRoof(obj)) {
      const r = obj.userData.roof;
      $('#roofStyle').value = r.style;
      if (r.style !== 'flat') $('#roofRise').value = r.h;
      $('#roofOver').value = r.over;
      $('#roofColor').value = `#${app.colorOf(obj).getHexString()}`;
      labels();
    }
    $('#roofEditNote').hidden = !isRoof(obj);
    if (!isFixture(obj)) return;
    const f = obj.userData.fixture;
    $('#openBtn span').textContent = f.open > 0.5 ? 'Close' : 'Open';
    $('#openAmount').value = Math.round(f.open * 100);
    $('#fixStyle').value = f.style;
    $('#fixHinge').value = f.hinge;
    for (const [id, key, axis] of [['#fixWidth', 'w', 'x'], ['#fixHeight', 'h', 'y']]) {
      $(id).value = (f[key] * obj.scale[axis]).toFixed(2);
      $(`${id}Out`).textContent = `${(+$(id).value).toFixed(1)} cm`;
    }
    $('#fixColor').value = f.color;
  });

  $('#openBtn').addEventListener('click', () => toggle(state.selected));
  $('#openAllBtn').addEventListener('click', toggleAll);
  $('#openAllBuild').addEventListener('click', toggleAll);
  $('#openAmount').addEventListener('input', (e) => toggle(state.selected, +e.target.value / 100));
  $('#fixStyle').addEventListener('change', (e) => change('style', e.target.value));
  $('#fixHinge').addEventListener('change', (e) => change('hinge', e.target.value));
  $('#fixColor').addEventListener('change', (e) => change('color', e.target.value));
  for (const [id, key] of [['#fixWidth', 'w'], ['#fixHeight', 'h']]) {
    $(id).addEventListener('input', () => { $(`${id}Out`).textContent = `${(+$(id).value).toFixed(1)} cm`; });
    $(id).addEventListener('change', () => change(key, +$(id).value));
  }

  function labels() {
    $('#roofRiseOut').textContent = `${$('#roofRise').value} cm`;
    $('#roofOverOut').textContent = `${$('#roofOver').value} cm`;
  }
  for (const id of ['#roofStyle', '#roofRise', '#roofOver', '#roofColor']) {
    $(id).addEventListener('input', labels);
    $(id).addEventListener('change', () => {
      labels();
      if (isRoof(state.selected)) restyle(state.selected);     // edit the picked roof live
    });
  }
  labels();
  $('#hideRoofs').addEventListener('click', () => showRoofs(roofsHidden));
  $('#roofBtn').addEventListener('click', () => { if (state.selected) addRoof(state.selected); });

  // Doors and windows work during a presentation too.
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!state.presenting || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const hit = app.pick(e);
    if (isFixture(hit?.object)) toggle(hit.object);
  });
  controls.addEventListener('start', () => { if (state.presenting) controls.autoRotate = false; });

  Object.assign(app, { seat, bakeMounts, beforeDelete, toggleFixture: toggle, addRoof, planOpening, install, glassMaterial });
}
