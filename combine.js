// Making parts: solid and hole shapes, grouping, exact placing, repeating,
// part settings and gears that lock together.

import * as THREE from 'three';
import { ADDITION, SUBTRACTION, INTERSECTION, UP, csg, weld, sealSeams, buildGeometry, centerGeometry, standardize } from './geometry.js';
import { PARTS, GEAR_MODULE, makePart, gearInfo, gearDims, rotorInfo, defaultsFor } from './machine.js';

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
    return app.working(keep ? 'Keeping the overlap' : 'Grouping', () => {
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

  const TAU = Math.PI * 2;
  const mod = (value, step) => ((value % step) + step) % step;
  const partOf = (obj) => obj.userData.part;
  const meshInfo = (obj) => (partOf(obj) && !obj.userData.hole ? gearInfo(partOf(obj)) : null);
  const direction = (obj, local) => new THREE.Vector3(...local).applyQuaternion(obj.quaternion).normalize();
  const gearAxis = (obj) => direction(obj, [0, 1, 0]);
  const pitchOf = (teeth, obj) => gearDims(teeth).pitch * obj.scale.x;

  // Where a direction points around a gear, measured from its first tooth.
  function angleIn(obj, v) {
    const x = direction(obj, [1, 0, 0]);
    const z = direction(obj, [0, 0, 1]);
    return Math.atan2(-v.dot(z), v.dot(x));
  }

  const turnAbout = (obj, axis, angle) => obj.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));

  // Line up one shaft with another, flipping the part over if it points the wrong way.
  function alignAxes(obj, from, to, flipAbout) {
    if (from().dot(to) < 0) {
      obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...flipAbout), Math.PI));
    }
    obj.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(from(), to));
  }

  // Two round gears (or a pinion and a ring gear) on parallel shafts.
  function matchGears(obj, mine, other, theirs) {
    const a = gearAxis(obj), b = gearAxis(other);
    if (Math.abs(a.dot(b)) < 0.9) return null;
    const d = obj.position.clone().sub(other.position);
    const along = d.dot(b);
    const sideways = d.clone().addScaledVector(b, -along);
    const distance = sideways.length();
    if (distance < 0.05) return null;
    const sign = Math.sign(a.dot(b));
    let best = null;
    for (const ra of mine.rows) {
      for (const rb of theirs.rows) {
        if (ra.internal && rb.internal) continue;
        const pa = pitchOf(ra.teeth, obj), pb = pitchOf(rb.teeth, other);
        const wanted = ra.internal || rb.internal ? Math.abs(pa - pb) : pa + pb;
        const midA = along + sign * (ra.y0 + ra.y1) / 2 * obj.scale.y;
        const midB = (rb.y0 + rb.y1) / 2 * other.scale.y;
        const reach = ((ra.y1 - ra.y0) * obj.scale.y + (rb.y1 - rb.y0) * other.scale.y) / 2;
        const error = Math.abs(distance - wanted);
        if (Math.abs(midA - midB) > reach + 0.15 || error >= GEAR_PULL) continue;
        if (!best || error < best.error) best = { ra, rb, pa, pb, wanted, error, midA, midB };
      }
    }
    if (!best) return null;
    return {
      error: best.error,
      apply() {
        const { ra, rb, pa, pb, wanted, midA, midB } = best;
        alignAxes(obj, () => gearAxis(obj), b, [1, 0, 0]);
        const away = sideways.clone().normalize();
        let shift = along;
        if (Math.abs(midA - midB) < 0.3) shift -= midA - midB;
        obj.position.copy(other.position).addScaledVector(away, wanted).addScaledVector(b, shift);
        obj.updateMatrixWorld();
        const stepMine = TAU / ra.teeth, stepTheirs = TAU / rb.teeth;
        let target, current;
        if (rb.internal) {                         // a small gear inside a ring gear
          const arc = TAU * pa / ra.teeth;
          target = mod((pb * angleIn(other, away) - arc / 2) / pa, stepMine);
          current = angleIn(obj, away);
        } else if (ra.internal) {                  // the ring gear is being moved
          const arc = TAU * pb / rb.teeth;
          const inward = away.clone().negate();
          target = mod((pb * angleIn(other, inward) + arc / 2) / pa, stepMine);
          current = angleIn(obj, inward);
        } else {
          target = (0.5 - mod(angleIn(other, away) / stepTheirs, 1)) * stepMine;
          current = angleIn(obj, away.clone().negate());
        }
        turnAbout(obj, b, current - target);
      },
    };
  }

  // A gear and a straight rack. The tooth line of the rack is its pitch line.
  function matchRack(obj, mine, other, theirs) {
    const rackObj = mine.rack ? obj : other;
    const gearObj = mine.rack ? other : obj;
    const rack = (mine.rack ?? theirs.rack);
    const rows = (mine.rack ? theirs : mine).rows;
    if (!rows) return null;
    const rackY = () => direction(rackObj, [0, 1, 0]);
    if (Math.abs(gearAxis(gearObj).dot(rackY())) < 0.9) return null;
    const frame = () => ({ x: direction(rackObj, [1, 0, 0]), y: rackY(), z: direction(rackObj, [0, 0, 1]) });
    const f = frame();
    const rel = gearObj.position.clone().sub(rackObj.position);
    const px = rel.dot(f.x), py = rel.dot(f.y), pz = rel.dot(f.z);
    let best = null;
    for (const row of rows) {
      if (row.internal) continue;
      const pitch = pitchOf(row.teeth, gearObj);
      const target = rack.z0 * rackObj.scale.z - pitch;
      const error = Math.abs(pz - target);
      const reach = ((row.y1 - row.y0) * gearObj.scale.y + (rack.y1 - rack.y0) * rackObj.scale.y) / 2;
      const middle = (row.y0 + row.y1) / 2 * gearObj.scale.y;
      if (error < GEAR_PULL && Math.abs(py + middle) <= reach + 0.15 && Math.abs(px) < rack.length * rackObj.scale.x / 2 + pitch) {
        if (!best || error < best.error) best = { row, pitch, target, error, middle };
      }
    }
    if (!best) return null;
    return {
      error: best.error,
      apply() {
        const { row, pitch, target, middle } = best;
        if (obj === gearObj) alignAxes(obj, () => gearAxis(obj), rackY(), [1, 0, 0]);
        else alignAxes(obj, rackY, gearAxis(gearObj), [0, 0, 1]);
        obj.updateMatrixWorld();
        const g = frame();
        const rel2 = gearObj.position.clone().sub(rackObj.position);
        const x0 = rel2.dot(g.x);
        const along = Math.abs(rel2.dot(g.y) + middle) < 0.3 ? -middle : rel2.dot(g.y);
        const axis = gearAxis(gearObj);
        const sign = Math.sign(axis.dot(g.y)) || 1;
        // Slide along the bar until a tooth of the gear meets a gap of the rack.
        const gap = rack.pitch * rackObj.scale.x;
        const reading = x0 - Math.sign(axis.clone().cross(g.z).dot(g.x)) * angleIn(gearObj, g.z) * pitch;
        const space = mod(1 - rack.teeth / 2, 1) * gap;
        let shift = mod(space - reading + gap / 2, gap) - gap / 2;
        void sign;
        const finalX = x0 + shift;
        const offset = g.x.clone().multiplyScalar(finalX).addScaledVector(g.y, along).addScaledVector(g.z, target);
        if (obj === gearObj) obj.position.copy(rackObj.position).add(offset);
        else obj.position.copy(gearObj.position).sub(offset);
      },
    };
  }

  // While dragging a gear near another one, set the exact spacing and tooth angle.
  function lockGear(obj) {
    obj.userData.axleOf = null;
    const mine = meshInfo(obj);
    if (!mine) return false;
    let best = null;
    for (const other of world.children) {
      if (other === obj || state.extra.has(other)) continue;
      const theirs = meshInfo(other);
      if (!theirs || (mine.rack && theirs.rack)) continue;
      const found = mine.rack || theirs.rack ? matchRack(obj, mine, other, theirs) : matchGears(obj, mine, other, theirs);
      if (found && (!best || found.error < best.error)) best = found;
    }
    if (!best) return false;
    best.apply();
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, obj.quaternion.clone());
    obj.userData.free = true;
    app.attach(obj, null);
    obj.updateMatrixWorld();
    return true;
  }

  /* ---------------------------------------------------- shafts and axles */

  const LINE_PULL = 0.6;
  const roleOf = (obj) => {
    const info = partOf(obj) && !obj.userData.hole ? rotorInfo(partOf(obj)) : null;
    if (!info) return null;
    return { info, kind: partOf(obj).kind, rider: info.turns && partOf(obj).kind !== 'axle', local: info.axis };
  };

  // A wheel or gear dragged near an axle (or motor shaft) slips onto it. An axle
  // dragged through a gear's center does the same. Parts on one shaft turn together.
  function lockShaft(obj) {
    const mine = roleOf(obj);
    if (!mine || state.extra.has(obj)) return false;
    let best = null;
    for (const other of world.children) {
      if (other === obj || state.extra.has(other)) continue;
      const theirs = roleOf(other);
      if (!theirs) continue;
      const fits = (mine.rider && !theirs.rider) || (!mine.rider && theirs.rider)
        || (mine.kind === 'axle' && theirs.kind === 'motor') || (mine.kind === 'motor' && theirs.kind === 'axle');
      if (!fits) continue;
      const line = direction(other, theirs.local);
      const d = obj.position.clone().sub(other.position);
      const along = d.dot(line);
      const off = d.clone().addScaledVector(line, -along).length();
      const scale = Math.abs(other.scale.x);
      let inside = true;
      if (!theirs.rider) inside = along >= (theirs.info.lo - 0.3) * scale && along <= (theirs.info.hi + 0.3) * scale;   // on the axle
      else if (mine.kind === 'axle' || mine.kind === 'motor') inside = Math.abs(along) <= mine.info.hi * obj.scale.x + 0.3;
      if (off < LINE_PULL && inside && (!best || off < best.off)) best = { other, theirs, line, along, off };
    }
    if (!best) return false;
    const { other, theirs, line, along } = best;
    const current = () => direction(obj, mine.local);
    if (current().dot(line) < 0) obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...(mine.local[1] ? [1, 0, 0] : [0, 0, 1])), Math.PI));
    obj.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(current(), line));
    let slide = along;
    if (!theirs.rider) {
      const lo = theirs.info.lo * Math.abs(other.scale.x), hi = theirs.info.hi * Math.abs(other.scale.x);
      const half = (mine.info.hi - mine.info.lo) / 2 * obj.scale.x;
      slide = THREE.MathUtils.clamp(along, lo + Math.min(half, (hi - lo) / 2), hi - Math.min(half, (hi - lo) / 2));
    } else if (mine.kind === 'axle' || mine.kind === 'motor') {
      const reach = mine.info.hi * obj.scale.x - 0.2;
      if (mine.kind === 'axle') slide = THREE.MathUtils.clamp(along, -reach, reach);
    }
    obj.position.copy(other.position).addScaledVector(line, slide);
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, obj.quaternion.clone());
    obj.userData.free = true;
    app.attach(obj, null);
    obj.userData.axleOf = other.userData.id;
    obj.updateMatrixWorld();
    return true;
  }

  /* ------------------------------------------- bolts through nuts and washers */

  // Parts with a hole for a bolt: how wide the hole is and how thick the part is.
  const HOLLOW = {
    nut: (v) => ({ hole: v.hole, thick: v.thickness }),
    washer: (v) => ({ hole: v.inner, thick: v.thickness }),
    spacer: (v) => ({ hole: v.inner, thick: v.length }),
  };
  const valuesOf = (obj) => ({ ...defaultsFor(partOf(obj).kind), ...partOf(obj).values });
  const kindOf = (obj) => (partOf(obj) && !obj.userData.hole ? partOf(obj).kind : null);

  // A bolt pushed through a nut, washer or spacer (or one of those slid over a bolt) locks
  // onto the bolt's line, and the two are attached, so they move together from then on.
  function lockBolt(obj) {
    const mine = kindOf(obj);
    if (!(mine === 'bolt' || HOLLOW[mine]) || state.extra.has(obj)) return false;
    const mineIsBolt = mine === 'bolt';
    let best = null;
    for (const other of world.children) {
      if (other === obj || state.extra.has(other) || (obj.userData.link && obj.userData.link === other.userData.link)) continue;
      const theirs = kindOf(other);
      if (mineIsBolt ? !HOLLOW[theirs] : theirs !== 'bolt') continue;
      const [bolt, hollow] = mineIsBolt ? [obj, other] : [other, obj];
      const b = valuesOf(bolt), h = valuesOf(hollow);
      const sb = Math.abs(bolt.scale.x), sh = Math.abs(hollow.scale.x);
      const info = HOLLOW[partOf(hollow).kind](h);
      const radius = (b.width * sb) / 2, hole = (info.hole * sh) / 2;
      if (hole < radius * 0.85 || hole > radius * 2.4) continue;          // not a hole this bolt fits
      const line = direction(bolt, [0, 1, 0]);
      if (Math.abs(line.dot(direction(hollow, [0, 1, 0]))) < 0.8) continue;
      const d = hollow.position.clone().sub(bolt.position);
      const along = d.dot(line);
      const off = d.clone().addScaledVector(line, -along).length();
      // The bolt is centred on its middle: the threaded shaft runs from its tip up to under the head.
      const shaft = (b.length + 0.05) * sb, total = shaft + Math.max(0.2, b.width * 0.65) * sb;
      const tip = -total / 2, under = tip + shaft;
      if (off < Math.max(hole * 1.3, radius * 1.6, 0.7) && along > tip - 0.3 && along < under + 0.3 && (!best || off < best.off)) {
        best = { bolt, hollow, line, along, off, half: (info.thick * sh) / 2, tip, under, other };
      }
    }
    if (!best) return false;
    const { bolt, hollow, line, along, half, tip, under, other } = best;
    // keep the part on the threaded stretch of the bolt
    const mid = (tip + under) / 2;
    const lo = Math.min(tip + half, mid), hi = Math.max(under - half, mid);
    const slide = THREE.MathUtils.clamp(along, lo, hi);
    if (obj === bolt) {
      const turn = new THREE.Quaternion().setFromUnitVectors(line, direction(hollow, [0, 1, 0]).multiplyScalar(Math.sign(line.dot(direction(hollow, [0, 1, 0]))) || 1));
      obj.quaternion.premultiply(turn);
      const axis = direction(obj, [0, 1, 0]);
      const gap = hollow.position.clone().sub(obj.position);
      obj.position.add(gap.addScaledVector(axis, -gap.dot(axis)));              // axis through the hole
      obj.position.addScaledVector(axis, hollow.position.clone().sub(obj.position).dot(axis) - slide);
    } else {
      const turn = new THREE.Quaternion().setFromUnitVectors(direction(hollow, [0, 1, 0]), line.clone().multiplyScalar(Math.sign(line.dot(direction(hollow, [0, 1, 0]))) || 1));
      obj.quaternion.premultiply(turn);
      obj.position.copy(bolt.position).addScaledVector(line, slide);
    }
    obj.userData.normal = [0, 1, 0];
    app.setRotation(obj, obj.quaternion.clone());
    obj.userData.free = true;
    app.attach(obj, null);
    obj.userData.axleOf = other.userData.id;
    obj.updateMatrixWorld();
    return true;
  }

  // Parts that were dropped onto a shaft are attached to it.
  function settle(obj) {
    const id = obj.userData.axleOf;
    obj.userData.axleOf = null;
    const other = id ? app.byId(id) : null;
    if (other) join([obj, other]);
  }

  /* ---------------------------------------------------- attaching parts */

  function join(list) {
    const old = new Set(list.map((o) => o.userData.link).filter(Boolean));
    const id = [...old][0] ?? Math.random().toString(36).slice(2, 8);
    for (const o of world.children) if (old.has(o.userData.link)) o.userData.link = id;
    list.forEach((o) => { o.userData.link = id; });
  }

  function attachParts() {
    const list = selection().filter((o) => !o.userData.mount);
    if (list.length < 2) {
      app.toast('Pick two or more parts first: hold Shift and click, or switch on Select More.');
      return;
    }
    app.pushUndo();
    join(list);
    app.refreshInspector();
    app.toast('Attached. They move together now.');
  }

  function detachParts() {
    const list = selection();
    if (!list.some((o) => o.userData.link)) return;
    app.pushUndo();
    list.forEach((o) => { o.userData.link = null; });
    for (const o of world.children) {
      if (o.userData.link && world.children.filter((x) => x.userData.link === o.userData.link).length < 2) o.userData.link = null;
    }
    app.refreshInspector();
    app.toast('Detached');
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
        const words = s.type === 'text';
        const input = words
          ? Object.assign(document.createElement('input'), { type: 'text', maxLength: s.max ?? 40, spellcheck: false })
          : Object.assign(document.createElement('input'), { type: 'range', min: s.min, max: s.max, step: s.step });
        input.dataset.key = s.key;
        input.setAttribute('aria-label', s.label);
        if (!words) input.addEventListener('input', () => { out.textContent = `${input.value}${s.unit ? ` ${s.unit}` : ''}`; });
        input.addEventListener('change', () => changePart(s.key, words ? input.value.slice(0, s.max ?? 40) : +input.value));
        row.append(s.label, out, input);
        holder.append(row);
      }
    }
    for (const s of PARTS[kind].settings) {
      const input = holder.querySelector(`[data-key="${s.key}"]`);
      if (document.activeElement !== input) input.value = values[s.key] ?? s.value;
      input.previousElementSibling.textContent = s.type === 'text' ? '' : `${input.value}${s.unit ? ` ${s.unit}` : ''}`;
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
      if (PARTS[part.kind].settings.find((s) => s.key === key)?.live) { obj.userData.part = part; app.refreshInspector(); return; }      // the shape stays as it is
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
    $('#attachBtn').disabled = !many;
    $('#detachBtn').disabled = !obj.userData.link;
    const mates = obj.userData.link ? world.children.filter((o) => o !== obj && o.userData.link === obj.userData.link).length : 0;
    $('#linkNote').hidden = !mates;
    $('#linkNote').textContent = `Attached to ${mates} other part${mates === 1 ? '' : 's'}. They move together.`;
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

  app.dragHooks.push((obj) => lockGear(obj) || lockShaft(obj) || lockBolt(obj));
  app.dropHooks.push(settle);
  $('#attachBtn').addEventListener('click', attachParts);
  $('#detachBtn').addEventListener('click', detachParts);
  Object.assign(app, { nudge, combine, ungroup, setHole, align, attachParts, detachParts, linkParts: join });
}
