// Making parts: solid and hole shapes, grouping, exact placing, repeating,
// part settings and gears that lock together.

import * as THREE from 'three';
import { ADDITION, SUBTRACTION, INTERSECTION, UP, csg, weld, sealSeams, buildGeometry, centerGeometry, standardize } from './geometry.js';
import { PARTS, GEAR_MODULE, makePart } from './machine.js';

const GEAR_PULL = 0.45;       // how close a dragged gear must be before it locks on

export function initCombine(app) {
  const { $, $$, state, world, scene, camera, controls } = app;
  const selection = () => (state.selected ? [state.selected, ...state.extra] : []);

  /* ------------------------------------------------------ solid / hole */

  function setHole(on) {
    const list = selection();
    if (!list.length || state.busy || list.every((o) => !!o.userData.hole === on)) return;
    app.pushUndo();
    for (const obj of list) {
      if (obj.userData.fit) app.attach(obj, null);
      obj.userData.hole = on;
      // Holes must be able to sink into other shapes, so they float freely.
      if (on) { obj.userData.free = true; app.attach(obj, null); }
      app.applyLook(obj);
    }
    app.refreshInspector();
    app.toast(on ? 'Now a hole. Drag it into a shape, select both, then press Group.' : 'Solid again');
  }

  /* ------------------------------------------------------------- group */

  const worldGeometry = (obj, grow) => {
    obj.updateMatrixWorld();
    const g = obj.geometry.clone();
    if (grow !== 1) g.scale(grow, grow, grow);   // avoids paper-thin leftovers on flush faces
    return g.applyMatrix4(obj.matrixWorld);
  };

  function combine(mode) {
    const list = selection();
    if (state.busy) return;
    if (list.length < 2) {
      app.toast('Pick two or more shapes first: hold Shift and click, or switch on Select More.');
      return;
    }
    const keep = mode === 'overlap';
    const solids = keep ? list : list.filter((o) => !o.userData.hole);
    const holes = keep ? [] : list.filter((o) => o.userData.hole);
    if (!solids.length) {
      app.toast('At least one picked shape must be Solid.');
      return;
    }
    app.working(keep ? 'Keeping the overlap' : 'Grouping', () => {
      const shade = `#${app.colorOf(solids[0]).multiplyScalar(0.65).getHexString()}`;
      let result = worldGeometry(solids[0], 1);
      for (const obj of solids.slice(1)) {
        result = csg(result, worldGeometry(obj, 1), keep ? INTERSECTION : ADDITION);
      }
      for (const obj of holes) {
        result = csg(result, standardize(worldGeometry(obj, 1.002), shade), SUBTRACTION);
      }
      const mesh = sealSeams(weld(result));
      if (mesh.tris.length < 12) {
        app.toast(keep ? 'Those shapes do not overlap.' : 'The holes would remove everything.');
        return;
      }
      app.pushUndo();
      const geometry = buildGeometry(mesh);
      const center = centerGeometry(geometry);
      const base = solids[0].userData;
      const inverse = new THREE.Matrix4().makeTranslation(center.x, center.y, center.z).invert();
      const parts = list.map((obj) => {
        obj.updateMatrixWorld();
        return {
          geometry: obj.geometry,
          matrix: new THREE.Matrix4().multiplyMatrices(inverse, obj.matrixWorld).toArray(),
          userData: structuredClone(obj.userData),
          parts: obj.parts ?? null,
        };
      });
      const floating = center.y + geometry.boundingBox.min.y > 0.02;
      app.select(null);
      for (const obj of list) { obj.material.dispose(); world.remove(obj); }
      const group = app.addObject(geometry, keep ? 'Overlap' : (solids.length + holes.length > 1 ? 'Group' : base.name), {
        opacity: base.opacity, free: floating, credit: [...new Set(list.map((o) => o.userData.credit).filter(Boolean))].join('; '),
      });
      group.parts = parts;
      group.position.copy(center);
      group.updateMatrixWorld();
      releaseOrphans(list);
      app.select(group);
      app.toast(keep ? 'Kept only the overlap' : 'Grouped into one shape');
    });
  }

  // Shapes that were stuck to something now gone get a new footing.
  function releaseOrphans(removed) {
    const gone = new Set(removed.map((o) => o.userData.id));
    for (const obj of [...world.children]) {
      if (gone.has(obj.userData.supportId)) app.dropDown(obj);
    }
  }

  function ungroup() {
    const group = state.selected;
    if (!group?.parts || state.busy) return;
    app.pushUndo();
    group.updateMatrixWorld();
    const scale = group.scale.clone();
    const made = group.parts.map((part) => {
      const matrix = new THREE.Matrix4().multiplyMatrices(group.matrixWorld, new THREE.Matrix4().fromArray(part.matrix));
      const data = structuredClone(part.userData);
      const obj = app.addObject(part.geometry, data.name);
      Object.assign(obj.userData, data, {
        id: obj.userData.id, supportId: null, anchor: null, anchorNormal: null, fit: null, free: true, normal: [0, 1, 0],
      });
      obj.parts = part.parts;
      matrix.decompose(obj.position, obj.quaternion, obj.scale);
      obj.userData.own = obj.quaternion.toArray();
      if (scale.distanceTo(new THREE.Vector3(1, 1, 1)) > 1e-3) obj.userData.param = null;
      app.applyLook(obj);
      obj.updateMatrixWorld();
      return obj;
    });
    app.select(null);
    group.material.dispose();
    world.remove(group);
    releaseOrphans([group]);
    app.select(made[0]);
    made.slice(1).forEach((obj) => state.extra.add(obj));
    made.forEach(app.highlight);
    app.refreshInspector();
    app.toast('Ungrouped');
  }

  /* ----------------------------------------------------- exact placing */

  // Move shapes by hand; anything left in the air stays there.
  function shift(list, delta) {
    const moving = new Set(list);
    for (const obj of list) {
      if (obj.userData.fit) app.attach(obj, null);
      obj.position.add(delta);
      app.keepAboveFloor(obj);
      obj.updateMatrixWorld();
      if (!moving.has(app.byId(obj.userData.supportId))) app.attach(obj, null);
    }
    list.forEach((obj) => app.followSupport(obj, new Set(list)));
  }

  function moveSelection(delta, lift) {
    const list = selection().filter((o) => !o.userData.mount);
    if (!list.length || state.busy) return;
    app.pushUndo();
    if (lift) list.forEach((o) => { o.userData.free = true; });
    shift(list, delta);
    if (!lift) list.filter((o) => !o.userData.free).forEach(app.dropDown);
    app.refreshInspector();
  }

  function align(how) {
    const [anchor, ...others] = selection();
    if (!others.length || state.busy) return;
    app.pushUndo();
    const target = app.worldBox(anchor);
    const middle = target.getCenter(new THREE.Vector3());
    for (const obj of others) {
      const box = app.worldBox(obj);
      const center = box.getCenter(new THREE.Vector3());
      const delta = new THREE.Vector3();
      if (how === 'x' || how === 'all') delta.x = middle.x - center.x;
      if (how === 'z' || how === 'all') delta.z = middle.z - center.z;
      if (how === 'y' || how === 'all') delta.y = middle.y - center.y;
      if (how === 'top') delta.y = target.max.y - box.max.y;
      if (how === 'bottom') delta.y = target.min.y - box.min.y;
      if (how === 'on') delta.set(middle.x - center.x, target.max.y - box.min.y, middle.z - center.z);
      obj.userData.free = true;
      shift([obj], delta);
    }
    app.refreshInspector();
  }

  function nudge(key, big) {
    const step = big ? 1 : 0.1;
    // Arrow keys follow the view: "up" always means away from you.
    const view = camera.position.clone().sub(controls.target);
    const forward = Math.abs(view.x) > Math.abs(view.z)
      ? new THREE.Vector3(-Math.sign(view.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(view.z) || -1);
    const right = new THREE.Vector3().crossVectors(forward, UP);
    const moves = {
      ArrowUp: forward, ArrowDown: forward.clone().negate(), ArrowRight: right, ArrowLeft: right.clone().negate(),
      PageUp: UP, PageDown: UP.clone().negate(),
    };
    if (!moves[key] || !state.selected) return false;
    moveSelection(moves[key].clone().multiplyScalar(step), key.startsWith('Page'));
    return true;
  }

  function setMagnet(on) {
    const list = selection();
    if (!list.length || state.busy) return;
    app.pushUndo();
    for (const obj of list) {
      obj.userData.free = !on;
      if (on) app.dropDown(obj);
    }
    app.refreshInspector();
    app.toast(on ? 'Magnet on: it sticks and falls like before' : 'Magnet off: it stays exactly where you put it');
  }

  function repeat() {
    const source = state.selected;
    if (!source || state.busy) return;
    const count = THREE.MathUtils.clamp(Math.round(+$('#repeatCount').value) || 2, 2, 24);
    const gap = THREE.MathUtils.clamp(+$('#repeatGap').value || 1, 0.1, 20);
    const circle = $('#repeatShape').value === 'circle';
    app.pushUndo();
    const center = source.position.clone().add(new THREE.Vector3(-gap, 0, 0));
    const made = [];
    for (let i = 1; i < count; i++) {
      const obj = app.duplicate(source);
      obj.userData.free = true;
      app.attach(obj, null);
      if (circle) {
        const turn = new THREE.Quaternion().setFromAxisAngle(UP, i / count * Math.PI * 2);
        obj.position.sub(center).applyQuaternion(turn).add(center);
        app.setRotation(obj, turn.multiply(obj.quaternion));
      } else {
        obj.position.x += gap * i;
      }
      obj.updateMatrixWorld();
      made.push(obj);
    }
    made.forEach((obj) => state.extra.add(obj));
    made.forEach(app.highlight);
    app.refreshInspector();
    app.toast(`Made ${count} in a ${circle ? 'circle' : 'row'}`);
  }

  /* ------------------------------------------------------------- gears */

  const yawOnly = (obj) => Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(obj.quaternion).y) > 0.999;
  const isGear = (obj) => obj.userData.part?.kind === 'gear' && yawOnly(obj);
  const pitchRadius = (obj) => GEAR_MODULE * obj.userData.part.values.teeth / 2 * obj.scale.x;
  const yaw = (obj) => 2 * Math.atan2(obj.quaternion.y, obj.quaternion.w);

  // While dragging a gear near another one, set the exact spacing and tooth angle.
  function lockGear(obj) {
    if (!isGear(obj)) return false;
    let best = null;
    for (const other of world.children) {
      if (other === obj || state.extra.has(other) || !isGear(other)) continue;
      const dx = obj.position.x - other.position.x;
      const dz = obj.position.z - other.position.z;
      const distance = Math.hypot(dx, dz);
      const wanted = pitchRadius(obj) + pitchRadius(other);
      const error = Math.abs(distance - wanted);
      if (distance > 0.05 && error < GEAR_PULL && (!best || error < best.error)) best = { other, dx, dz, distance, wanted, error };
    }
    if (!best) return false;
    const { other, dx, dz, distance, wanted } = best;
    obj.position.x = other.position.x + dx / distance * wanted;
    obj.position.z = other.position.z + dz / distance * wanted;
    obj.position.y = other.position.y;
    const toward = Math.atan2(-dz, dx);                       // direction from `other` to `obj`
    const pitchA = Math.PI * 2 / other.userData.part.values.teeth;
    const pitchB = Math.PI * 2 / obj.userData.part.values.teeth;
    const phase = THREE.MathUtils.euclideanModulo((toward - yaw(other)) / pitchA, 1);
    const turn = toward + Math.PI - (0.5 - phase) * pitchB;
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, new THREE.Quaternion().setFromAxisAngle(UP, turn));
    obj.userData.free = true;
    app.attach(obj, null);
    obj.updateMatrixWorld();
    return true;
  }

  /* ----------------------------------------------------- part settings */

  let shownPart = null;

  function buildPartFields(obj) {
    const { kind, values } = obj.userData.part;
    const key = `${obj.userData.id}:${kind}`;
    const holder = $('#partFields');
    if (shownPart !== key) {
      shownPart = key;
      holder.replaceChildren();
      for (const s of PARTS[kind].settings) {
        const row = document.createElement('label');
        row.className = 'field';
        row.dataset.tip = `Changes the ${s.label.toLowerCase()} of this part.`;
        const out = document.createElement('output');
        const input = Object.assign(document.createElement('input'), { type: 'range', min: s.min, max: s.max, step: s.step });
        input.dataset.key = s.key;
        input.setAttribute('aria-label', s.label);
        input.addEventListener('input', () => { out.textContent = `${input.value}${s.unit ? ` ${s.unit}` : ''}`; });
        input.addEventListener('change', () => changePart(s.key, +input.value));
        row.append(s.label, out, input);
        holder.append(row);
      }
    }
    for (const s of PARTS[kind].settings) {
      const input = holder.querySelector(`[data-key="${s.key}"]`);
      input.value = values[s.key] ?? s.value;
      input.previousElementSibling.textContent = `${input.value}${s.unit ? ` ${s.unit}` : ''}`;
    }
    $('#partNote').textContent = kind === 'gear'
      ? `Tooth circle: ${(GEAR_MODULE * values.teeth * obj.scale.x).toFixed(2)} cm. Drag another gear close to mesh them.`
      : '';
  }

  function changePart(key, value) {
    const obj = state.selected;
    if (!obj?.userData.part || state.busy) return;
    app.working('Rebuilding part', () => {
      app.pushUndo();
      const part = structuredClone(obj.userData.part);
      part.values[key] = value;
      const geometry = makePart(part.kind, part.values, part.color);
      app.reshape(obj, () => {
        obj.userData.part = part;
        app.replaceGeometry(obj, geometry);
      });
      app.refreshInspector();
    });
  }

  /* --------------------------------------------------------- inspector */

  const boxes = [];

  app.frameHooks.push(() => {
    const extras = [...state.extra];
    while (boxes.length < extras.length) {
      const helper = new THREE.Box3Helper(new THREE.Box3(), 0xf27cc6);
      scene.add(helper);
      boxes.push(helper);
    }
    boxes.forEach((helper, i) => {
      helper.visible = i < extras.length && !state.presenting;
      if (helper.visible) helper.box.setFromObject(extras[i]);
    });
  });
  app.hiddenInPictures.push(() => boxes);

  app.refreshHooks.push(() => {
    const obj = state.selected;
    if (!obj) { shownPart = null; return; }
    const many = state.extra.size > 0;
    $('#partBox').hidden = !obj.userData.part;
    if (obj.userData.part) buildPartFields(obj);
    else shownPart = null;
    $('#solidBtn').classList.toggle('active', !obj.userData.hole);
    $('#holeBtn').classList.toggle('active', !!obj.userData.hole);
    $('#multiBtn').classList.toggle('active', state.multi);
    $('#pickCount').textContent = many ? `${state.extra.size + 1} shapes picked` : '';
    $('#groupBtn').disabled = $('#overlapBtn').disabled = !many;
    $('#ungroupBtn').disabled = !obj.parts;
    $('#alignBox').hidden = !many;
    const box = app.worldBox(obj);
    for (const [id, value] of [['#posX', obj.position.x], ['#posZ', obj.position.z], ['#posY', box.min.y]]) {
      if (document.activeElement !== $(id)) $(id).value = +value.toFixed(2);
    }
    $('#magnet').checked = !obj.userData.free;
  });

  $('#solidBtn').addEventListener('click', () => setHole(false));
  $('#holeBtn').addEventListener('click', () => setHole(true));
  $('#multiBtn').addEventListener('click', () => {
    state.multi = !state.multi;
    app.refreshInspector();
    app.toast(state.multi ? 'Select More is on: click shapes to add or remove them' : 'Select More is off');
  });
  $('#groupBtn').addEventListener('click', () => combine('group'));
  $('#overlapBtn').addEventListener('click', () => combine('overlap'));
  $('#ungroupBtn').addEventListener('click', ungroup);
  $$('[data-align]').forEach((b) => b.addEventListener('click', () => align(b.dataset.align)));
  $('#magnet').addEventListener('change', (e) => setMagnet(e.target.checked));
  $('#repeatBtn').addEventListener('click', repeat);
  for (const [id, axis] of [['#posX', 'x'], ['#posY', 'y'], ['#posZ', 'z']]) {
    $(id).addEventListener('change', (e) => {
      const obj = state.selected;
      const value = +e.target.value;
      if (!obj || !Number.isFinite(value) || e.target.value === '') return app.refreshInspector();
      const delta = new THREE.Vector3();
      delta[axis] = axis === 'y' ? value - app.worldBox(obj).min.y : value - obj.position[axis];
      e.target.blur();
      return moveSelection(delta, axis === 'y');
    });
  }

  app.dragHooks.push(lockGear);
  Object.assign(app, { nudge, combine, ungroup, setHole, align });
}
