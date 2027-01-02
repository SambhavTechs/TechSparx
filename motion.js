// SparxLogics: machines you build really run. Gears turn their neighbors at the
// right speed and direction, racks slide, and a jammed machine is spotted.
// Also: the lift arrow, so any part can be raised into the air.

import * as THREE from 'three';
import { rotorInfo, gearInfo, gearDims } from './machine.js';

const TAU = Math.PI * 2;
const MESH_SLACK = 0.12;                 // how far from perfect two gears may be and still count as meshed

export function initMotion(app) {
  const { $, state, world, scene, camera } = app;
  const x = (o, local) => new THREE.Vector3(...local).applyQuaternion(o.quaternion).normalize();
  const axisScale = (o, local) => Math.abs(local[0]) * o.scale.x + Math.abs(local[1]) * o.scale.y + Math.abs(local[2]) * o.scale.z;

  let open = false;
  let running = false;          // the machine is turning
  let active = false;           // parts are posed by the simulation (turning or paused)
  let sign = 1;                 // reverse button
  let bounce = 1;               // flips when a rack reaches the end of its travel
  let graph = null;
  let scanned = 0;

  const links = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }),
  );
  links.renderOrder = 20;
  links.frustumCulled = false;
  links.visible = false;
  scene.add(links);
  app.hiddenInPictures.push(() => [links]);

  /* --------------------------------------------------------- the graph */

  function collect() {
    const found = [];
    for (const obj of world.children) {
      const part = obj.userData.part;
      if (!part || obj.userData.hole) continue;
      const rotor = rotorInfo(part);
      const gear = gearInfo(part);
      if (!rotor && !gear) continue;
      obj.updateMatrixWorld();
      found.push({
        obj, part, rotor, gear,
        axis: rotor ? x(obj, rotor.axis) : null,
        gearAxis: gear?.rows ? x(obj, [0, 1, 0]) : null,
      });
    }
    return found;
  }

  function coaxial(a, b) {
    if (Math.abs(a.axis.dot(b.axis)) < 0.995) return false;
    const d = b.obj.position.clone().sub(a.obj.position);
    const along = d.dot(a.axis);
    if (d.addScaledVector(a.axis, -along).length() > 0.14) return false;
    const sa = axisScale(a.obj, a.rotor.axis), sb = axisScale(b.obj, b.rotor.axis);
    const flip = a.axis.dot(b.axis) < 0;
    const aLo = a.rotor.lo * sa, aHi = a.rotor.hi * sa;
    const bLo = along + (flip ? -b.rotor.hi : b.rotor.lo) * sb, bHi = along + (flip ? -b.rotor.lo : b.rotor.hi) * sb;
    return Math.min(aHi, bHi) - Math.max(aLo, bLo) > -0.12;
  }

  const pitchOf = (teeth, obj) => gearDims(teeth).pitch * obj.scale.x;

  function meshes(a, b) {
    if (!a.gear?.rows || !b.gear?.rows || Math.abs(a.gearAxis.dot(b.gearAxis)) < 0.98) return [];
    const d = b.obj.position.clone().sub(a.obj.position);
    const along = d.dot(a.gearAxis);
    const distance = d.addScaledVector(a.gearAxis, -along).length();
    const sign = Math.sign(a.gearAxis.dot(b.gearAxis));
    const out = [];
    for (const ra of a.gear.rows) {
      for (const rb of b.gear.rows) {
        if (ra.internal && rb.internal) continue;
        const pa = pitchOf(ra.teeth, a.obj), pb = pitchOf(rb.teeth, b.obj);
        const wanted = ra.internal || rb.internal ? Math.abs(pa - pb) : pa + pb;
        const midA = (ra.y0 + ra.y1) / 2 * a.obj.scale.y, midB = along + sign * (rb.y0 + rb.y1) / 2 * b.obj.scale.y;
        const reach = ((ra.y1 - ra.y0) * a.obj.scale.y + (rb.y1 - rb.y0) * b.obj.scale.y) / 2;
        if (Math.abs(distance - wanted) < MESH_SLACK && Math.abs(midA - midB) < reach + 0.1) {
          out.push({ na: ra.teeth, nb: rb.teeth, internal: !!(ra.internal || rb.internal) });
        }
      }
    }
    return out;
  }

  function rackFrame(r) {
    return { x: x(r.obj, [1, 0, 0]), y: x(r.obj, [0, 1, 0]), z: x(r.obj, [0, 0, 1]) };
  }

  function rackMeets(rack, gear) {
    if (!gear.gear?.rows || Math.abs(gear.gearAxis.dot(x(rack.obj, [0, 1, 0]))) < 0.98) return null;
    const f = rackFrame(rack);
    const rel = gear.obj.position.clone().sub(rack.obj.position);
    const k = rack.gear.rack;
    for (const row of gear.gear.rows) {
      if (row.internal) continue;
      const pitch = pitchOf(row.teeth, gear.obj);
      const target = k.z0 * rack.obj.scale.z - pitch;
      const reach = ((row.y1 - row.y0) * gear.obj.scale.y + (k.y1 - k.y0) * rack.obj.scale.y) / 2;
      if (Math.abs(rel.dot(f.z) - target) < MESH_SLACK && Math.abs(rel.dot(f.y)) < reach + 0.1
        && Math.abs(rel.dot(f.x)) < k.length * rack.obj.scale.x / 2 + pitch) return { pitch, frame: f };
    }
    return null;
  }

  const find = (parent, i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };

  // Works out what turns what. Speeds are for a driver turning at 1 radian a second.
  function analyse(grab = null) {
    const parts = collect();
    const turners = parts.map((p, i) => (p.rotor ? i : -1)).filter((i) => i >= 0);
    const parent = parts.map((_, i) => i);
    const shafts = [];                                  // pairs of parts on one shaft
    for (let i = 0; i < turners.length; i++) {
      for (let j = i + 1; j < turners.length; j++) {
        const a = parts[turners[i]], b = parts[turners[j]];
        if (coaxial(a, b)) {
          parent[find(parent, turners[i])] = find(parent, turners[j]);
          shafts.push([a.obj, b.obj]);
        }
      }
    }
    const edges = [];                                   // meshed gears
    const racks = [];
    for (let i = 0; i < parts.length; i++) {
      for (let j = 0; j < parts.length; j++) {
        if (i < j) for (const m of meshes(parts[i], parts[j])) edges.push({ i, j, ...m });
        if (parts[i].gear?.rack && i !== j) {
          const hit = rackMeets(parts[i], parts[j]);
          if (hit) racks.push({ rack: i, gear: j, ...hit });
        }
      }
    }

    // Who drives: any motor shaft, or else the part you picked.
    const drivers = [];
    if (!grab) for (const i of turners) if (parts[i].rotor.shaft) drivers.push({ root: find(parent, i), axis: parts[i].axis.clone(), motor: parts[i].obj });
    let driven = 'motor';
    const grabbed = grab ? parts.findIndex((p) => p.obj === grab && p.rotor?.turns) : -1;
    if (grabbed >= 0) {
      drivers.push({ root: find(parent, grabbed), axis: parts[grabbed].axis.clone(), motor: null });
      driven = 'hand';
    } else if (!drivers.length) {
      const picked = parts.findIndex((p) => p.obj === state.selected && p.rotor?.turns);
      if (picked >= 0) { drivers.push({ root: find(parent, picked), axis: parts[picked].axis.clone(), motor: null }); driven = 'hand'; }
      else driven = 'none';
    }

    const speed = new Map();                            // shaft group -> turning vector
    let jam = null;
    const set = (root, vector, a, b) => {
      const old = speed.get(root);
      if (!old) { speed.set(root, vector); return true; }
      if (old.distanceTo(vector) > 1e-3 * (1 + old.length())) jam ??= [a, b];
      return false;
    };
    const queue = [];
    for (const d of drivers) if (set(d.root, d.axis.clone(), d.motor, d.motor)) queue.push(d.root);
    while (queue.length && !jam) {
      const root = queue.shift();
      const w = speed.get(root);
      for (const e of edges) {
        for (const [from, to, ratio] of [[e.i, e.j, e.na / e.nb], [e.j, e.i, e.nb / e.na]]) {
          if (find(parent, from) !== root) continue;
          const next = w.clone().multiplyScalar((e.internal ? 1 : -1) * ratio);
          if (set(find(parent, to), next, parts[from].obj, parts[to].obj)) queue.push(find(parent, to));
        }
      }
    }

    const slide = new Map();                            // rack -> speed along its length
    for (const r of racks) {
      const w = speed.get(find(parent, r.gear));
      if (!w) continue;
      const v = new THREE.Vector3().crossVectors(w, r.frame.z).dot(r.frame.x) * r.pitch;
      const old = slide.get(r.rack);
      if (old === undefined) slide.set(r.rack, v);
      else if (Math.abs(old - v) > 1e-3 * (1 + Math.abs(old))) jam ??= [parts[r.rack].obj, parts[r.gear].obj];
    }

    const spins = new Map();                            // object -> turning about its own axis
    parts.forEach((p, i) => {
      if (!p.rotor?.turns || p.rotor.shaft) return;
      const w = speed.get(find(parent, i));
      if (w) spins.set(p.obj, { spin: w.dot(p.axis), axis: p.axis });
    });
    const slides = new Map();
    slide.forEach((v, i) => slides.set(parts[i].obj, { v, frame: rackFrame(parts[i]), limit: Math.max(0.5, parts[i].gear.rack.length * parts[i].obj.scale.x / 2 - 0.4) }));
    return { parts, edges, shafts, racks, spins, slides, jam, driven, drivers, grabbed: grabbed >= 0 ? parts[grabbed] : null };
  }

  /* --------------------------------------------------------- the panel */

  const rpm = () => +$('#motionSpeed').value;
  const radians = () => rpm() * TAU / 60;

  function describe(g) {
    if (g.jam) return 'Jammed! These parts would turn against each other, so the machine cannot move.';
    if (g.driven === 'none') return 'Place a Motor with its shaft through a gear, or pick a gear, then press Play.';
    if (!g.spins.size && !g.slides.size) return 'Nothing is connected yet. Drag gears together until their teeth lock, or slide them onto an axle.';
    const lines = [`${g.spins.size} turning part${g.spins.size === 1 ? '' : 's'}${g.slides.size ? ` and ${g.slides.size} sliding` : ''}. Driven ${g.driven === 'motor' ? 'by the motor' : 'by hand'}.`];
    const picked = state.selected;
    if (g.spins.has(picked)) lines.push(`Picked part: ${Math.abs(g.spins.get(picked).spin * rpm()).toFixed(0)} turns a minute.`);
    else if (g.slides.has(picked)) lines.push(`Picked rack: ${Math.abs(g.slides.get(picked).v * radians()).toFixed(1)} cm a second.`);
    return lines.join(' ');
  }

  function drawLinks(g) {
    const points = [], colors = [];
    const add = (a, b, color) => {
      points.push(...a.position.toArray(), ...b.position.toArray());
      colors.push(...color, ...color);
    };
    for (const [a, b] of g.shafts) add(a, b, [0.24, 0.9, 1]);
    for (const e of g.edges) add(g.parts[e.i].obj, g.parts[e.j].obj, [0.95, 0.5, 0.78]);
    for (const r of g.racks) add(g.parts[r.rack].obj, g.parts[r.gear].obj, [0.95, 0.5, 0.78]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    links.geometry.dispose();
    links.geometry = geometry;
  }

  function refresh() {
    if (active) return;
    graph = analyse();
    $('#motionInfo').textContent = describe(graph);
    $('#motionInfo').classList.toggle('bad', !!graph.jam);
    drawLinks(graph);
    links.visible = open && $('#motionLinks').checked && !state.presenting;
    for (const p of graph.parts) app.highlight(p.obj, p.obj === state.selected || state.extra.has(p.obj));
    if (graph.jam) graph.jam.forEach((o) => o?.material.emissive.set(0x7a1d1d));
  }

  /* ------------------------------------------------------------ running */

  const base = new Map();       // object -> start pose
  const turned = new Map();     // object -> angle so far
  const slid = new Map();

  function begin() {
    graph = analyse();
    if (graph.jam) { refresh(); app.toast('Jammed! Those gears would turn against each other.'); return false; }
    if (app.liveMachines?.() && !graph.spins.size && !graph.slides.size) return false;      // the new engine's machines run by themselves
    if (graph.driven === 'none') { app.toast('Place a Motor on a gear shaft, or pick a gear first.'); return false; }
    if (!graph.spins.size && !graph.slides.size) { app.toast('Nothing is connected to turn yet.'); return false; }
    for (const obj of [...graph.spins.keys(), ...graph.slides.keys()]) {
      base.set(obj, { quaternion: obj.quaternion.clone(), position: obj.position.clone() });
      turned.set(obj, 0);
      slid.set(obj, 0);
    }
    active = true;
    bounce = 1;
    return true;
  }

  // Puts everything back where it was before the machine ran.
  function end() {
    if (!active) { running = false; return; }
    for (const [obj, pose] of base) {
      obj.quaternion.copy(pose.quaternion);
      obj.position.copy(pose.position);
      obj.updateMatrixWorld();
    }
    base.clear(); turned.clear(); slid.clear();
    active = false;
    running = false;
    syncButtons();
    refresh();
  }

  function syncButtons() {
    $('#motionPlay span').textContent = running ? 'Pause' : (active ? 'Resume' : 'Play');
    $('#motionBtn').classList.toggle('active', open);
    $('#motionStop').hidden = !active;
  }

  function play() {
    if (running) { running = false; syncButtons(); return; }
    if (!active && !begin()) return;
    running = true;
    syncButtons();
  }

  function toggle(show) {
    open = show ?? !open;
    $('#motionPanel').hidden = !open;
    if (!open) { end(); links.visible = false; for (const o of world.children) app.highlight(o, o === state.selected || state.extra.has(o)); }
    else refresh();
    syncButtons();
  }

  $('#motionBtn').addEventListener('click', () => toggle());
  $('#motionClose').addEventListener('click', () => toggle(false));
  $('#motionPlay').addEventListener('click', play);
  $('#motionStop').addEventListener('click', end);
  $('#motionReverse').addEventListener('click', () => { sign = -sign; });
  $('#motionLinks').addEventListener('change', () => { links.visible = open && $('#motionLinks').checked; });
  $('#motionSpeed').addEventListener('input', () => { $('#motionSpeedOut').textContent = `${rpm()} turns a minute`; });
  $('#motionSpeedOut').textContent = `${rpm()} turns a minute`;
  app.closers.push(() => { finishCrank(); toggle(false); });
  app.motionActive = () => active;   // live sharing waits while a machine is running

  // Touching the model, or pressing a key, stops the machine and puts the parts back first.
  window.addEventListener('pointerdown', (event) => {
    if (!active || event.target.closest?.('#motionPanel, #viewButtons, #circuitPanel')) return;
    if (app.circuit?.interactive?.(event)) return;
    if (event.target === app.renderer.domElement && !app.pick(event)) return;
    end();
  }, true);
  window.addEventListener('keydown', (event) => {
    if (!active || event.target.closest?.('#motionPanel, #circuitPanel') || ['Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(event.key)) return;
    end();
  }, true);

  app.frameHooks.push((dt) => {
    if (running) {
      const drive = app.circuit?.motorDrive?.();
      const factor = radians() * sign * bounce * (drive ?? 1);
      for (const [obj, { spin, axis }] of graph.spins) {
        const angle = turned.get(obj) + spin * factor * dt;
        turned.set(obj, angle);
        obj.quaternion.copy(base.get(obj).quaternion).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
        obj.updateMatrixWorld();
      }
      for (const [obj, { v, frame, limit }] of graph.slides) {
        let distance = slid.get(obj) + v * factor * dt;
        if (Math.abs(distance) > limit) {                // reached the end: run back the other way
          distance = Math.sign(distance) * limit;
          bounce = -bounce;
        }
        slid.set(obj, distance);
        obj.position.copy(base.get(obj).position).addScaledVector(frame.x, distance);
        obj.updateMatrixWorld();
      }
    } else if (open && !active && !crank && !app.gestureType?.()) {
      scanned += dt;
      if (scanned > 0.5) { scanned = 0; refresh(); }
    }
  });

  /* ------------------------------------------------- turn it by hand */

  // Drag any gear or wheel that is joined to others and the whole machine turns with it.
  let crank = null;

  function applyCrank(c) {
    const theta = c.theta;
    for (const [obj, { spin, axis }] of c.graph.spins) {
      obj.quaternion.copy(c.base.get(obj).quaternion).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, spin * theta));
      obj.updateMatrixWorld();
    }
    for (const [obj, { v, frame }] of c.graph.slides) {
      obj.position.copy(c.base.get(obj).position).addScaledVector(frame.x, v * theta);
      obj.updateMatrixWorld();
    }
  }

  function finishCrank() {
    if (!crank) return;
    const done = crank;
    crank = null;
    if (done.moved) { app.pushUndo(done.before); app.refreshInspector(); }
    refresh();
  }

  window.addEventListener('pointerdown', (event) => {
    if (crank) finishCrank();
    if (!open || active || event.button !== 0 || !$('#motionHand').checked || event.target !== app.renderer.domElement) return;
    if (app.isBusy() || app.walking) return;
    const part = app.pick(event)?.object;
    if (!part?.userData.part || part.userData.hole) return;
    const graph = analyse(part);
    if (!graph.grabbed || (graph.spins.size + graph.slides.size) < 2) return;      // alone: just move it
    event.stopPropagation();
    event.preventDefault();
    if (graph.jam) { app.toast('Jammed! Those gears would turn against each other.'); refresh(); return; }
    const base = new Map();
    for (const obj of [...graph.spins.keys(), ...graph.slides.keys()]) base.set(obj, { quaternion: obj.quaternion.clone(), position: obj.position.clone() });
    let limit = Infinity;
    for (const { v, limit: l } of graph.slides.values()) if (Math.abs(v) > 1e-6) limit = Math.min(limit, l / Math.abs(v));
    const axis = graph.grabbed.axis;
    const toCamera = camera.position.clone().sub(part.position);
    crank = {
      obj: part, graph, base, limit, theta: 0, moved: false, id: event.pointerId, velocity: 0, coasting: false,
      facing: Math.sign(axis.dot(toCamera)) || 1, before: app.snapshot(), last: null, at: performance.now(),
    };
    crank.last = spinAngle(event, part);
    app.select(part);
    $('#motionInfo').textContent = 'Turning by hand. Let go and it keeps spinning.';
  }, true);

  function spinAngle(event, obj) {
    const rect = app.renderer.domElement.getBoundingClientRect();
    const p = obj.position.clone().project(camera);
    const cx = rect.left + (p.x + 1) / 2 * rect.width, cy = rect.top + (1 - p.y) / 2 * rect.height;
    return Math.atan2(-(event.clientY - cy), event.clientX - cx);
  }

  window.addEventListener('pointermove', (event) => {
    if (!crank || crank.coasting || event.pointerId !== crank.id) return;
    const now = spinAngle(event, crank.obj);
    let delta = now - crank.last;
    if (delta > Math.PI) delta -= TAU; else if (delta < -Math.PI) delta += TAU;
    crank.last = now;
    if (!delta) return;
    const time = performance.now();
    const dt = Math.max(0.008, (time - crank.at) / 1000);
    crank.at = time;
    crank.moved = true;
    const step = crank.facing * delta;
    crank.theta = Math.max(-crank.limit, Math.min(crank.limit, crank.theta + step));
    crank.velocity = crank.velocity * 0.6 + (step / dt) * 0.4;
    applyCrank(crank);
  });

  const letGo = (event) => {
    if (!crank || event.pointerId !== crank.id || crank.coasting) return;
    if (crank.moved && Math.abs(crank.velocity) > 1.5 && performance.now() - crank.at < 120) crank.coasting = true;
    else finishCrank();
  };
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', letGo);

  app.frameHooks.push((dt) => {
    if (!crank?.coasting) return;
    crank.theta += crank.velocity * dt;
    crank.velocity *= Math.exp(-2.6 * dt);
    if (Math.abs(crank.theta) >= crank.limit) { crank.theta = Math.sign(crank.theta) * crank.limit; crank.velocity = 0; }
    applyCrank(crank);
    if (Math.abs(crank.velocity) < 0.05) finishCrank();
  });

  /* ---------------------------------------------------------- lift arrow */

  const lift = $('#liftHandle');
  let drag = null;

  app.frameHooks.push(() => {
    const obj = state.selected;
    const show = obj && !obj.userData.mount && !obj.userData.fit && !state.presenting && !app.walking
      && ['move', 'resize', 'rotate'].includes(state.tool) && (!app.gestureType?.() || drag);
    lift.hidden = !show;
    if (!show) return;
    const box = app.worldBox(obj);
    const top = box.getCenter(new THREE.Vector3());
    top.y = box.max.y;
    const p = top.project(camera);
    const frame = app.renderer.domElement.getBoundingClientRect();
    const stage = $('#stage').getBoundingClientRect();
    lift.hidden = p.z > 1;
    lift.style.left = `${frame.left - stage.left + (p.x + 1) / 2 * frame.width}px`;
    lift.style.top = `${frame.top - stage.top + (1 - p.y) / 2 * frame.height - 30}px`;
  });

  const group = (obj) => [obj, ...state.extra, ...app.linkedOf(obj)].filter((o, i, all) => all.indexOf(o) === i);

  lift.addEventListener('pointerdown', (event) => {
    const obj = state.selected;
    if (!obj || app.isBusy()) return;
    event.preventDefault();
    event.stopPropagation();
    lift.setPointerCapture(event.pointerId);
    app.aim(event);
    const normal = camera.position.clone().sub(obj.position).setY(0);
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), obj.position);
    const start = app.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    drag = { before: app.snapshot(), plane, startY: start?.y ?? 0, moved: false, y0: obj.position.y };
  });
  lift.addEventListener('pointermove', (event) => {
    const obj = state.selected;
    if (!drag || !obj) return;
    app.aim(event);
    const hit = app.raycaster.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!hit) return;
    const wanted = Math.max(0, Math.round((drag.y0 + hit.y - drag.startY) * 20) / 20);
    const delta = wanted - obj.position.y;
    if (Math.abs(delta) < 1e-6) return;
    drag.moved = true;
    for (const o of group(obj)) {
      o.userData.free = true;
      app.attach(o, null);
      o.position.y += delta;
      app.keepAboveFloor(o);
      o.updateMatrixWorld();
      app.followSupport(o);
    }
    app.refreshInspector();
  });
  const finish = (event) => {
    if (!drag) return;
    const done = drag;
    drag = null;
    if (lift.hasPointerCapture?.(event.pointerId)) lift.releasePointerCapture(event.pointerId);
    if (done.moved) {
      app.pushUndo(done.before);
      app.toast('Lifted. Magnet is off, so it stays in the air.');
      app.refreshInspector();
    }
  };
  lift.addEventListener('pointerup', finish);
  lift.addEventListener('pointercancel', finish);

  // The mouse wheel raises or lowers a floating part while you drag it.
  window.addEventListener('wheel', (event) => {
    const obj = state.selected;
    if (!obj || app.gestureType?.() !== 'move' || !obj.userData.free) return;
    event.preventDefault();
    const delta = -Math.sign(event.deltaY) * 0.25;
    for (const o of group(obj)) {
      o.position.y = Math.max(0, o.position.y + delta);
      app.keepAboveFloor(o);
      o.updateMatrixWorld();
    }
  }, { passive: false, capture: true });

  // For the circuit (reality.js): everything that turns with this part, or null when the gears are jammed
  const linked = (obj) => { const g = analyse(obj); return g.jam ? null : g.spins; };
  Object.assign(app, { motion: { analyse, play, end, toggle, linked, get load() { return active && graph ? graph.spins.size : 0; } } });
}
