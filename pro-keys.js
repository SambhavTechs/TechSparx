// TechSparx Pro Keys: power-user controls, kept simple:
//   G / R / S     move, turn or resize with the mouse. Then X, Y or Z keeps it on one
//                 axis, Shift+X/Y/Z keeps it off that axis. Type a number for an exact
//                 amount, hold Shift to go slowly, Ctrl to snap. Click or Enter to keep
//                 it, right-click or Esc to cancel.
//   F3            search every command by name
//   Shift+S       snap menu: to the floor, the grid, the middle, or the picked shape
//   Shift+O       outliner: every object, with show/hide and lock
//   Dragging      laser guides line shapes up with each other, with a small tick
//   Axis gizmo    bottom right: click X, Y or Z to look straight along it

import * as THREE from 'three';
import { ViewHelper } from 'three/addons/helpers/ViewHelper.js';
import { centerGeometry } from './geometry.js';
import { toSoup, toGeometry } from './meshops.js';

const AXES = ['x', 'y', 'z'];
const AXIS_COLORS = [0xff4f6d, 0x7dff6a, 0x4fa3ff];
const STORE = 'techsparx.prokeys';

export function initProKeys(app) {
  const { $, $$, state, world, scene, camera, controls, renderer } = app;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
  const prefs = { guides: saved.guides ?? true, outliner: saved.outliner ?? false, telemetry: saved.telemetry ?? true };
  const savePrefs = () => localStorage.setItem(STORE, JSON.stringify(prefs));
  const selection = () => (state.selected ? [state.selected, ...state.extra] : []);
  const usable = (o) => o.parent === world && !o.userData.mount && !o.userData.locked;
  const overlayOpen = () => $$('.overlay').some((o) => !o.hidden);
  const typing = (e) => e.target.matches?.('input:not([type="range"]), textarea, select, [contenteditable]');
  const mm = (units) => units * app.mmPerUnit;

  const stage = $('#stage');
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  /* ------------------------------------------------------------ the HUD line */

  const hud = el('div', 'bl-hud');
  hud.hidden = true;
  stage.append(hud);
  const showHud = (html) => { hud.innerHTML = html; hud.hidden = false; };
  const hideHud = () => { hud.hidden = true; };

  /* ----------------------------------------------------- tick sound (Web Audio) */

  let audio = null;
  function tick(pitch = 1) {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      const t = audio.currentTime;
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1700 * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(900 * pitch, t + 0.03);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.09, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    } catch { /* no sound is fine */ }
  }

  /* ----------------------------------------------------------- laser lines */

  // One set of glowing lines drawn over everything, reused for guides and axis locks.
  const laserMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
  const laser = new THREE.LineSegments(new THREE.BufferGeometry(), laserMaterial);
  laser.renderOrder = 20;
  laser.frustumCulled = false;
  laser.visible = false;
  scene.add(laser);
  app.overlays.push(laser);
  function drawLasers(segments) {
    if (!segments.length) { laser.visible = false; return; }
    const pos = [], col = [];
    for (const { a, b, color } of segments) {
      const c = new THREE.Color(color);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    laser.geometry.dispose();
    laser.geometry = new THREE.BufferGeometry();
    laser.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    laser.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    laser.visible = true;
  }

  /* ------------------------------------------------- snap guides while dragging */

  // Lines a dragged shape's sides and middle up with the shapes around it.
  let guideCache = null;               // the other shapes' boxes, measured once per drag
  let lastSnap = '';

  function ridersOf(obj) {
    const out = new Set([obj]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const o of world.children) {
        if (!out.has(o) && [...out].some((p) => p.userData.id === o.userData.supportId)) { out.add(o); grew = true; }
      }
    }
    return out;
  }

  function snapGuides(obj, extraMoving = []) {
    if (!prefs.guides || app.walking || heldAlt) { drawLasers([]); return; }
    if (!guideCache || guideCache.obj !== obj) {
      const moving = new Set([...ridersOf(obj), ...state.extra, ...extraMoving]);
      const near = obj.position;
      const others = world.children.filter((o) => !moving.has(o) && o.visible && !o.userData.hole)
        .sort((a, b) => a.position.distanceToSquared(near) - b.position.distanceToSquared(near))
        .slice(0, 60)
        .map((o) => app.worldBox(o));
      guideCache = { obj, others };
    }
    obj.updateMatrixWorld();
    const box = app.worldBox(obj);
    const reach = camera.position.distanceTo(controls.target) * 0.012;
    const segments = [];
    let key = '';
    for (const axis of [0, 2, 1]) {
      const k = AXES[axis];
      const mine = [box.min[k], (box.min[k] + box.max[k]) / 2, box.max[k]];
      let best = null;
      for (const other of guideCache.others) {
        const theirs = [other.min[k], (other.min[k] + other.max[k]) / 2, other.max[k]];
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) {
            if (axis === 1 && (i === 1 || j === 1)) continue;          // up-down: only tops and bottoms
            const d = theirs[j] - mine[i];
            if (Math.abs(d) < reach && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, other, at: theirs[j], i, j };
          }
        }
      }
      if (!best) continue;
      if (axis === 1 && !obj.userData.free) continue;                  // resting shapes sit where gravity puts them
      obj.position[k] += best.d;
      box.min[k] += best.d;
      box.max[k] += best.d;
      key += `${k}${best.i}${best.j}${best.other.min.x.toFixed(2)}|`;
      // a laser from the middle of this shape to the middle of the other, along the line they share
      const ca = box.getCenter(new THREE.Vector3()), cb = best.other.getCenter(new THREE.Vector3());
      ca[k] = cb[k] = best.at;
      if (axis !== 1) ca.y = cb.y = Math.max(0.02, Math.min(box.min.y, best.other.min.y) + 0.02);
      const dir = cb.clone().sub(ca);
      const len = dir.length();
      if (len > 1e-4) dir.divideScalar(len);
      segments.push({ a: ca.clone().addScaledVector(dir, -0.6), b: cb.clone().addScaledVector(dir, 0.6), color: AXIS_COLORS[axis] });
    }
    drawLasers(segments);
    if (key && key !== lastSnap) tick(segments.length > 1 ? 1.25 : 1);
    lastSnap = key;
  }

  let heldAlt = false;
  window.addEventListener('keydown', (e) => { if (e.key === 'Alt') heldAlt = true; });
  window.addEventListener('keyup', (e) => { if (e.key === 'Alt') heldAlt = false; });
  window.addEventListener('blur', () => { heldAlt = false; });

  app.dragHooks.push((obj) => snapGuides(obj));
  app.dropHooks.push(() => { guideCache = null; lastSnap = ''; drawLasers([]); });
  window.addEventListener('pointerup', () => { if (!modal) { guideCache = null; drawLasers([]); } });

  /* --------------------------------------------------- G / R / S modal transform */

  let modal = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function rayAt(x, y) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray;
  }
  function toScreen(p) {
    const rect = renderer.domElement.getBoundingClientRect();
    const v = p.clone().project(camera);
    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
  }

  // A target is what G/R/S works on: whole objects here, or points in Edit Mode (meshedit.js).
  function objectTarget(list) {
    const all = world.children.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), u: structuredClone(o.userData) }));
    const starts = list.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
    const box = new THREE.Box3();
    list.forEach((o) => box.union(app.worldBox(o)));
    const before = app.snapshot();
    return {
      center: box.getCenter(new THREE.Vector3()),
      local: list.length === 1 ? list[0].quaternion.clone() : null,
      apply({ move, turn, scale, pivot, guides }) {
        for (const { o, p, q, s } of starts) {
          let pos = p.clone();
          if (turn) { pos.sub(pivot).applyQuaternion(turn).add(pivot); app.setRotation(o, turn.clone().multiply(q)); }
          if (scale) {
            // scales along the shape's own sides that line up best with the locked axes
            const ns = s.clone();
            for (let a = 0; a < 3; a++) {
              const side = new THREE.Vector3().setComponent(a, 1).applyQuaternion(q);
              const f = Math.abs(side.x) * scale.x + Math.abs(side.y) * scale.y + Math.abs(side.z) * scale.z;
              ns.setComponent(a, Math.max(1e-3, s.getComponent(a) * f));
            }
            o.scale.copy(ns);
            pos.sub(pivot).multiply(scale).add(pivot);
          }
          if (move) pos.add(move);
          o.position.copy(pos);
          app.attach(o, null);
          o.updateMatrixWorld();
          app.followSupport(o);
        }
        // free moves line up with nearby shapes; the rest of the selection keeps its place
        if (move && guides && starts.length) {
          const lead = starts[0].o, from = lead.position.clone();
          snapGuides(lead, list);
          const d = lead.position.clone().sub(from);
          if (d.lengthSq() > 0) {
            for (const { o } of starts.slice(1)) { o.position.add(d); o.updateMatrixWorld(); app.followSupport(o); }
            lead.updateMatrixWorld();
            app.followSupport(lead);
          }
        }
      },
      cancel() {
        for (const { o, p, q, s, u } of all) {
          if (o.parent !== world) continue;
          o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); o.userData = u;
          o.updateMatrixWorld();
        }
        drawLasers([]);
      },
      confirm() {
        drawLasers([]);
        for (const { o } of starts) {
          // a resized parametric shape is rebuilt at its new size, so edges stay crisp
          if (o.userData.param && (o.scale.x !== 1 || o.scale.y !== 1 || o.scale.z !== 1)) {
            const size = app.currentSize(o);
            o.scale.set(1, 1, 1);
            for (let a = 0; a < 3; a++) app.setDimension(o, a, size.getComponent(a));
          }
          o.userData.free = true;
          app.attach(o, null);
          app.keepAboveFloor(o);
          o.updateMatrixWorld();
          app.followSupport(o);
        }
        app.pushUndo(before);
        app.dropHooks.forEach((hook) => hook(starts[0].o));
        app.refreshInspector();
      },
    };
  }

  function startModal(kind, target, opts = {}) {
    if (modal) return;
    const center = target.center.clone();
    const c = toScreen(center);
    const p = { x: app.lastPointer.x, y: app.lastPointer.y };
    modal = {
      kind, target, center, c, opts,
      start: { ...p }, now: { ...p }, virt: { ...p },
      axis: opts.axis ?? null, plane: false, typed: '', snap: false,
      startHit: null,
      startAngle: Math.atan2(p.y - c.y, p.x - c.x),
      startDist: Math.max(8, Math.hypot(p.x - c.x, p.y - c.y)),
    };
    controls.enabled = false;
    guideCache = null;
    document.body.classList.add('bl-modal');
    update();
  }

  // The world direction for an axis number (0 x, 1 y, 2 z).
  const axisVec = (a) => new THREE.Vector3().setComponent(a, 1);

  function planeFor(m) {
    const view = camera.getWorldDirection(new THREE.Vector3());
    const A = m.axis != null ? axisVec(m.axis) : m.opts.dir;
    if (!A) return new THREE.Plane().setFromNormalAndCoplanarPoint(view.clone().negate(), m.center);
    if (m.plane && m.axis != null) return new THREE.Plane().setFromNormalAndCoplanarPoint(A, m.center);
    // the plane that holds the axis and faces the camera best
    const side = new THREE.Vector3().crossVectors(A, view);
    const n = new THREE.Vector3().crossVectors(A, side);
    if (n.lengthSq() < 1e-8) n.copy(view);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), m.center);
  }

  function update() {
    const m = modal;
    if (!m) return;
    const num = m.typed && m.typed !== '-' && m.typed !== '.' ? parseFloat(m.typed) : null;
    const label = { move: 'Move', rotate: 'Turn', scale: 'Resize' }[m.kind];
    const lock = m.axis == null ? (m.opts.dir ? 'along the face' : 'free') : m.plane ? `not ${'XYZ'[m.axis]}` : `${'XYZ'[m.axis]} axis`;
    let shown = '';
    const segs = [];
    if (m.axis != null) {
      const draw = (a) => segs.push({ a: m.center.clone().addScaledVector(axisVec(a), -60), b: m.center.clone().addScaledVector(axisVec(a), 60), color: AXIS_COLORS[a] });
      if (m.plane) [0, 1, 2].filter((a) => a !== m.axis).forEach(draw); else draw(m.axis);
    } else if (m.opts.dir) {
      segs.push({ a: m.center.clone().addScaledVector(m.opts.dir, -60), b: m.center.clone().addScaledVector(m.opts.dir, 60), color: 0xffa02e });
    }

    if (m.kind === 'move') {
      let move;
      if (num != null) {
        const units = num / app.mmPerUnit;
        // a typed number with no axis locked goes along X
        move = (m.axis != null && !m.plane ? axisVec(m.axis) : m.opts.dir?.clone() ?? axisVec(0)).multiplyScalar(units);
        shown = `${num} mm`;
      } else {
        const plane = planeFor(m);
        const hit0 = rayAt(m.start.x, m.start.y).intersectPlane(plane, new THREE.Vector3());
        const hit1 = rayAt(m.virt.x, m.virt.y).intersectPlane(plane, new THREE.Vector3());
        move = hit0 && hit1 ? hit1.sub(hit0) : new THREE.Vector3();
        if (m.axis != null && !m.plane) move = axisVec(m.axis).multiplyScalar(move.getComponent(m.axis));
        if (m.axis != null && m.plane) move.setComponent(m.axis, 0);
        if (m.axis == null && m.opts.dir) move = m.opts.dir.clone().multiplyScalar(move.dot(m.opts.dir));
        if (m.snap) move.set(Math.round(move.x * 2) / 2, Math.round(move.y * 2) / 2, Math.round(move.z * 2) / 2);
        shown = `${mm(move.x).toFixed(1)}, ${mm(move.y).toFixed(1)}, ${mm(move.z).toFixed(1)} mm`;
      }
      m.target.apply({ move, guides: m.axis == null && num == null });
    } else if (m.kind === 'rotate') {
      let deg;
      if (num != null) deg = num;
      else {
        const a = Math.atan2(m.virt.y - m.c.y, m.virt.x - m.c.x);
        deg = THREE.MathUtils.radToDeg(-(a - m.startAngle));
        deg = ((deg + 540) % 360) - 180;
        if (m.snap) deg = Math.round(deg / 15) * 15;
      }
      const view = camera.getWorldDirection(new THREE.Vector3()).negate();
      let axis = m.axis != null ? axisVec(m.axis) : view;
      // turning the same way the mouse goes, seen from where the camera is
      if (m.axis != null && axis.dot(view) < 0) axis = axis.clone().negate();
      const turn = new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
      m.target.apply({ turn, pivot: m.center });
      shown = `${deg.toFixed(1)}°`;
    } else {
      let f;
      if (num != null) f = num;
      else {
        f = Math.hypot(m.virt.x - m.c.x, m.virt.y - m.c.y) / m.startDist;
        if (m.snap) f = Math.round(f * 10) / 10;
      }
      f = Math.max(0.01, f);
      const scale = new THREE.Vector3(1, 1, 1);
      if (m.axis == null) scale.setScalar(f);
      else if (m.plane) scale.set(f, f, f).setComponent(m.axis, 1);
      else scale.setComponent(m.axis, f);
      m.target.apply({ scale, pivot: m.center });
      shown = `× ${f.toFixed(3)}`;
    }
    if (m.kind !== 'move' || segs.length || m.opts.noGuides) drawLasers(segs);
    const typed = m.typed ? ` · typing <b>${m.typed}</b>` : '';
    showHud(`<b>${label}</b> · ${lock} · <span class="mono">${shown}</span>${typed}
      <small>X Y Z lock · Shift+X not X · type a number · Shift slow · Ctrl snap${m.opts.wheel ? ' · wheel: reach' : ''} · click or Enter keeps · right-click or Esc cancels</small>`);
    m.opts.onUpdate?.();
  }

  function endModal(keep) {
    const m = modal;
    if (!m) return;
    modal = null;
    guideCache = null;
    controls.enabled = true;
    document.body.classList.remove('bl-modal');
    hideHud();
    if (keep) m.target.confirm(); else m.target.cancel();
    m.opts.onEnd?.(keep);
  }

  window.addEventListener('pointermove', (e) => {
    if (!modal) return;
    const slow = e.shiftKey ? 0.15 : 1;
    modal.virt.x += (e.clientX - modal.now.x) * slow;
    modal.virt.y += (e.clientY - modal.now.y) * slow;
    modal.now = { x: e.clientX, y: e.clientY };
    modal.snap = e.ctrlKey || e.metaKey;
    update();
  }, true);
  window.addEventListener('pointerdown', (e) => {
    if (!modal) return;
    e.preventDefault();
    e.stopPropagation();
    // the right-click that cancels should not open the browser's menu too
    if (e.button === 2) { swallowMenu = true; setTimeout(() => { swallowMenu = false; }, 600); }
    endModal(e.button === 0);
  }, true);
  let swallowMenu = false;
  window.addEventListener('contextmenu', (e) => { if (modal || swallowMenu) e.preventDefault(); }, true);
  window.addEventListener('wheel', (e) => {
    if (!modal?.opts.wheel) return;
    e.preventDefault();
    e.stopPropagation();
    modal.opts.wheel(e.deltaY);
    update();
  }, { capture: true, passive: false });

  function modalKey(e) {
    const m = modal;
    const k = e.key;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (k === 'Escape') { endModal(false); return; }
    if (k === 'Enter' || k === ' ') { endModal(true); return; }
    const lower = k.toLowerCase();
    if (['x', 'y', 'z'].includes(lower)) {
      const a = AXES.indexOf(lower);
      // pressing the same lock again turns it off
      if (m.axis === a && m.plane === e.shiftKey) { m.axis = null; m.plane = false; } else { m.axis = a; m.plane = e.shiftKey; }
    } else if (/^[0-9.]$/.test(k)) m.typed += k;
    else if (k === '-') m.typed = m.typed.startsWith('-') ? m.typed.slice(1) : `-${m.typed}`;
    else if (k === 'Backspace') m.typed = m.typed.slice(0, -1);
    else if (['g', 'r', 's'].includes(lower) && m.opts.switchable !== false) {
      // switch between move, turn and resize without leaving
      const kind = { g: 'move', r: 'rotate', s: 'scale' }[lower];
      if (kind !== m.kind) {
        m.target.cancel();
        const { target, opts } = m;
        modal = null;
        startModal(kind, target, opts);
        return;
      }
    } else if (k === 'Control' || k === 'Meta') m.snap = true;
    else return;
    update();
  }
  window.addEventListener('keyup', (e) => { if (modal && (e.key === 'Control' || e.key === 'Meta')) { modal.snap = false; update(); } }, true);

  function beginObjectModal(kind) {
    const list = selection().filter(usable);
    if (!list.length) { if (state.selected?.userData.locked) app.toast('That shape is locked. Unlock it in the outliner (Shift+O).'); return; }
    if (list.some((o) => o.userData.fit)) list.forEach((o) => app.attach(o, null));
    startModal(kind, objectTarget(list));
  }

  /* ---------------------------------------------------------- Shift+S snap pie */

  const pie = el('div', 'bl-pie');
  pie.hidden = true;
  document.body.append(pie);
  const PIE = [
    { label: 'To the floor', key: '1', run: () => moveSel((o, b) => new THREE.Vector3(0, -b.min.y, 0)) },
    { label: 'To the grid', key: '2', run: () => moveSel((o) => new THREE.Vector3(Math.round(o.position.x * 2) / 2 - o.position.x, 0, Math.round(o.position.z * 2) / 2 - o.position.z)) },
    { label: 'To the middle', key: '3', run: () => moveAll((c) => new THREE.Vector3(-c.x, 0, -c.z)) },
    { label: 'Onto the picked one', key: '4', run: toActive },
    { label: 'Look at selection', key: '5', run: frameSelection },
    { label: 'Line up in a row', key: '6', run: lineUp },
  ];
  function selBox(list) { const b = new THREE.Box3(); list.forEach((o) => b.union(app.worldBox(o))); return b; }
  function moveSel(delta) {
    const list = selection().filter(usable);
    if (!list.length) return app.toast('Pick a shape first.');
    app.pushUndo();
    for (const o of list) {
      const d = delta(o, app.worldBox(o));
      o.position.add(d);
      o.userData.free = true;
      app.attach(o, null);
      app.keepAboveFloor(o);
      o.updateMatrixWorld();
      app.followSupport(o);
    }
    app.refreshInspector();
  }
  function moveAll(delta) {
    const list = selection().filter(usable);
    if (!list.length) return app.toast('Pick a shape first.');
    const d = delta(selBox(list).getCenter(new THREE.Vector3()));
    moveSel(() => d);
  }
  function toActive() {
    const list = [...state.extra].filter(usable);
    if (!state.selected || !list.length) return app.toast('Pick two or more shapes. The others move onto the first one picked.');
    const to = state.selected.position.clone();
    app.pushUndo();
    for (const o of list) { o.position.copy(to); o.userData.free = true; app.attach(o, null); app.keepAboveFloor(o); o.updateMatrixWorld(); app.followSupport(o); }
    app.refreshInspector();
  }
  function lineUp() {
    const list = selection().filter(usable);
    if (list.length < 2) return app.toast('Pick two or more shapes to line them up.');
    app.pushUndo();
    const boxes = list.map((o) => app.worldBox(o));
    let x = boxes[0].min.x;
    const z = boxes[0].getCenter(new THREE.Vector3()).z;
    list.forEach((o, i) => {
      const b = boxes[i], w = b.max.x - b.min.x, c = b.getCenter(new THREE.Vector3());
      o.position.x += x - b.min.x;
      o.position.z += z - c.z;
      x += w + 0.2;
      o.userData.free = true; app.attach(o, null); o.updateMatrixWorld(); app.followSupport(o);
    });
    app.refreshInspector();
  }
  function frameSelection() {
    const list = selection();
    const box = list.length ? selBox(list) : selBox(world.children.filter((o) => o.visible));
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(1, box.getSize(new THREE.Vector3()).length() * 0.9);
    const dir = camera.position.clone().sub(controls.target).normalize();
    controls.target.copy(c);
    camera.position.copy(c).addScaledVector(dir, r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    controls.update();
  }
  function openPie() {
    const x = app.lastPointer.x || innerWidth / 2, y = app.lastPointer.y || innerHeight / 2;
    pie.innerHTML = '<div class="bl-pie-hub">Snap</div>' + PIE.map((p, i) => {
      const a = (i / PIE.length) * Math.PI * 2 - Math.PI / 2;
      return `<button type="button" style="left:${Math.cos(a) * 118}px;top:${Math.sin(a) * 92}px" data-i="${i}"><kbd>${p.key}</kbd>${p.label}</button>`;
    }).join('');
    pie.style.left = `${Math.min(innerWidth - 190, Math.max(190, x))}px`;
    pie.style.top = `${Math.min(innerHeight - 130, Math.max(130, y))}px`;
    pie.hidden = false;
  }
  const closePie = () => { pie.hidden = true; };
  pie.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    closePie();
    if (b) PIE[+b.dataset.i].run();
  });
  window.addEventListener('pointerdown', (e) => { if (!pie.hidden && !pie.contains(e.target)) closePie(); }, true);
  app.closers.push(closePie);

  /* --------------------------------------------------------- F3 command search */

  const palette = el('div', 'bl-palette');
  palette.hidden = true;
  palette.innerHTML = '<div class="bl-palette-card"><input type="search" placeholder="Search commands… (F3)" autocomplete="off" spellcheck="false"><ul></ul></div>';
  document.body.append(palette);
  const pIn = palette.querySelector('input'), pList = palette.querySelector('ul');
  let pItems = [], pIndex = 0;

  const fire = (key, mods = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }));
  const click = (sel) => () => { const b = $(sel); if (b && !b.disabled) b.click(); else app.toast('That is not available right now.'); };
  const needs = (fn) => () => (state.selected ? fn() : app.toast('Pick a shape first.'));
  // Other files add their own: app.commands.push({ name, keys, run })
  app.commands = [
    ...(app.commands || []),
    { name: 'Move (grab)', keys: 'G', run: needs(() => beginObjectModal('move')) },
    { name: 'Turn (rotate)', keys: 'R', run: needs(() => beginObjectModal('rotate')) },
    { name: 'Resize (scale)', keys: 'S', run: needs(() => beginObjectModal('scale')) },
    { name: 'Duplicate', keys: 'Ctrl+D', run: needs(() => fire('d', { ctrlKey: true })) },
    { name: 'Mirror left-right', keys: 'M', run: needs(() => fire('m')) },
    { name: 'Mirror front-back', keys: 'Shift+M', run: needs(() => fire('M', { shiftKey: true })) },
    { name: 'Mirror upside down', keys: 'Alt+M', run: needs(() => fire('m', { altKey: true })) },
    { name: 'Group', keys: 'Ctrl+G', run: needs(() => fire('g', { ctrlKey: true })) },
    { name: 'Ungroup', keys: 'Ctrl+Shift+G', run: needs(() => fire('G', { ctrlKey: true, shiftKey: true })) },
    { name: 'Make hole / solid', keys: 'H', run: needs(() => fire('h')) },
    { name: 'Drop to floor', keys: 'D', run: needs(() => fire('d')) },
    { name: 'Align points', keys: 'L', run: needs(() => fire('l')) },
    { name: 'Delete', keys: 'Del', run: needs(() => fire('Delete')) },
    { name: 'Undo', keys: 'Ctrl+Z', run: () => app.undo() },
    { name: 'Redo', keys: 'Ctrl+Y', run: () => app.redo() },
    { name: 'Snap menu', keys: 'Shift+S', run: openPie },
    { name: 'Add curve tube (draw a path)', keys: 'Shift+A', run: () => startCurve() },
    { name: 'Look at selection', keys: 'Numpad .', run: frameSelection },
    { name: 'Snap to floor', run: PIE[0].run }, { name: 'Snap to grid', run: PIE[1].run },
    { name: 'Snap to the middle', run: PIE[2].run }, { name: 'Line up in a row', run: lineUp },
    { name: 'Outliner (show, hide, lock)', keys: 'Shift+O', run: () => setOutliner(!prefs.outliner) },
    { name: 'Laser snap guides on/off', run: () => { prefs.guides = !prefs.guides; savePrefs(); syncBar(); app.toast(`Snap guides ${prefs.guides ? 'on' : 'off'}`); } },
    { name: 'Info bar on/off', run: () => { prefs.telemetry = !prefs.telemetry; savePrefs(); syncBar(); } },
    { name: 'Show everything', run: () => { world.children.forEach((o) => { o.userData.hidden = false; o.visible = true; }); app.revision++; drawOutliner(true); } },
    { name: 'Export Studio', run: click('#exportBtn') },
    { name: 'Save', keys: 'Ctrl+S', run: click('#saveBtn') },
    { name: 'Projects', run: click('#projectsBtn') },
    { name: 'Controls (all keys)', keys: '?', run: click('#controlsBtn') },
    { name: 'Hide or show the shapes panel', keys: '[', run: () => fire('[') },
    { name: 'Hide or show the properties panel', keys: ']', run: () => fire(']') },
    { name: 'Start over', run: click('#clearBtn') },
  ];
  // the tools in the top bar of the 3D view
  for (const b of $$('#tools [data-tool], #tools .action')) {
    const name = (b.getAttribute('aria-label') || b.textContent || '').trim();
    if (name) app.commands.push({ name: `Tool: ${name}`, run: () => b.click() });
  }

  const score = (name, q) => {
    const n = name.toLowerCase();
    if (!q) return 1;
    if (n.startsWith(q)) return 3;
    if (n.includes(q)) return 2;
    // letters in order, like "dup" in "Duplicate"
    let i = 0;
    for (const ch of n) if (ch === q[i]) i++;
    return i === q.length ? 1 : 0;
  };
  function renderPalette() {
    const q = pIn.value.trim().toLowerCase();
    pItems = app.commands.map((c) => ({ c, s: score(c.name, q) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.c);
    pIndex = Math.min(pIndex, Math.max(0, pItems.length - 1));
    pList.innerHTML = pItems.map((c, i) => `<li class="${i === pIndex ? 'on' : ''}" data-i="${i}"><span>${c.name}</span>${c.keys ? `<kbd>${c.keys}</kbd>` : ''}</li>`).join('')
      || '<li class="none">No command has that name.</li>';
  }
  function openPalette() { palette.hidden = false; pIn.value = ''; pIndex = 0; renderPalette(); pIn.focus(); }
  const closePalette = () => { palette.hidden = true; pIn.blur(); };
  function runPalette(i) {
    const c = pItems[i];
    closePalette();
    if (c) setTimeout(() => c.run(), 0);
  }
  pIn.addEventListener('input', () => { pIndex = 0; renderPalette(); });
  pIn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { pIndex = Math.min(pItems.length - 1, pIndex + 1); renderPalette(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { pIndex = Math.max(0, pIndex - 1); renderPalette(); e.preventDefault(); }
    else if (e.key === 'Enter') { runPalette(pIndex); e.preventDefault(); }
    else if (e.key === 'Escape' || e.key === 'F3') { closePalette(); e.preventDefault(); }
    e.stopPropagation();
  });
  pList.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) runPalette(+li.dataset.i); });
  palette.addEventListener('pointerdown', (e) => { if (e.target === palette) closePalette(); });
  app.closers.push(closePalette);

  /* ------------------------------------------------------------- the info bar */

  const bar = el('div', 'bl-bar');
  bar.innerHTML = `<span class="bl-mode">Object</span><span class="bl-sel mono"></span><span class="bl-stats mono"></span>
    <button type="button" data-act="guides" data-tip="Laser guides line shapes up while you drag them. Hold Alt to drag without them.">Guides</button>
    <button type="button" data-act="outliner" data-tip="Every object in a list, with show/hide and lock. Shift+O">Outliner</button>
    <button type="button" data-act="search" data-tip="Find any command by name. F3">F3</button>`;
  stage.append(bar);
  const barSel = bar.querySelector('.bl-sel'), barStats = bar.querySelector('.bl-stats'), barMode = bar.querySelector('.bl-mode');
  bar.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'guides') { prefs.guides = !prefs.guides; savePrefs(); syncBar(); app.toast(`Snap guides ${prefs.guides ? 'on' : 'off'}`); }
    if (act === 'outliner') setOutliner(!prefs.outliner);
    if (act === 'search') openPalette();
  });
  function syncBar() {
    bar.hidden = !prefs.telemetry;
    bar.querySelector('[data-act="guides"]').classList.toggle('on', prefs.guides);
    bar.querySelector('[data-act="outliner"]').classList.toggle('on', prefs.outliner);
  }
  app.setMode = (name) => { barMode.textContent = name; barMode.classList.toggle('edit', name !== 'Object'); };

  let fpsTime = 0, frames = 0, fps = 0, lastText = 0;
  const triangles = (o) => (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  app.frameHooks.push((dt) => {
    frames++; fpsTime += dt;
    if (fpsTime >= 0.5) { fps = Math.round(frames / fpsTime); frames = 0; fpsTime = 0; }
    // hidden objects stay hidden, even after Undo brings them back
    for (const o of world.children) if (o.userData.hidden && o.visible) o.visible = false;
    if (viewHelper.animating) viewHelper.update(dt);
    const now = performance.now();
    if (!prefs.telemetry || now - lastText < 250) return;
    lastText = now;
    const o = state.selected;
    if (o && o.parent === world) {
      const s = app.currentSize(o), e = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ');
      const deg = (r) => Math.round(THREE.MathUtils.radToDeg(r));
      const more = state.extra.size ? ` +${state.extra.size}` : '';
      barSel.innerHTML = `<b>${escape(o.userData.name || 'Shape')}${more}</b> ${mm(s.x).toFixed(1)} × ${mm(s.z).toFixed(1)} × ${mm(s.y).toFixed(1)} mm`
        + ` · at ${mm(o.position.x).toFixed(0)}, ${mm(o.position.z).toFixed(0)}, ${mm(o.position.y).toFixed(0)}`
        + ` · ${deg(e.x)}° ${deg(e.y)}° ${deg(e.z)}°`;
    } else barSel.textContent = 'Nothing picked';
    let tris = 0;
    for (const c of world.children) if (c.isMesh) tris += triangles(c);
    barStats.textContent = `${world.children.length} obj · ${tris >= 1e6 ? (tris / 1e6).toFixed(2) + 'M' : tris >= 1e4 ? Math.round(tris / 1e3) + 'k' : Math.round(tris)} tris · ${fps} fps`;
  });
  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------------------------------------------------------------- outliner */

  const outliner = el('div', 'bl-outliner glass');
  outliner.innerHTML = '<div class="bl-out-head"><b>Outliner</b><button type="button" class="bl-x" aria-label="Close">×</button></div><ul></ul>';
  stage.append(outliner);
  const oList = outliner.querySelector('ul');
  const EYE = '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.6A10 10 0 0 1 12 5.5C18.4 5.5 22 12 22 12a17 17 0 0 1-3.1 3.9M6.3 6.8C3.6 8.6 2 12 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.2-1"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const UNLOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>';
  let outSig = '';
  function setOutliner(on) { prefs.outliner = on; savePrefs(); outliner.hidden = !on; syncBar(); drawOutliner(true); }
  outliner.querySelector('.bl-x').addEventListener('click', () => setOutliner(false));
  function drawOutliner(force) {
    if (outliner.hidden) return;
    const picked = new Set(selection());
    const sig = world.children.map((o) => `${o.userData.id}${o.userData.name}${+!!o.userData.hidden}${+!!o.userData.locked}${+picked.has(o)}`).join('|');
    if (!force && sig === outSig) return;
    outSig = sig;
    const rows = world.children.filter((o) => !o.userData.ownWorld).slice(0, 300).map((o) => {
      const u = o.userData;
      const kind = u.person ? 'person' : u.hole ? 'hole' : u.part ? 'part' : u.mount ? 'fixture' : 'shape';
      return `<li data-id="${u.id}" class="${picked.has(o) ? 'on' : ''} ${u.hidden ? 'off' : ''}">
        <i class="bl-kind ${kind}"></i><span>${escape(u.name || 'Shape')}</span>
        <button type="button" data-act="eye" aria-label="${u.hidden ? 'Show' : 'Hide'}">${u.hidden ? EYE_OFF : EYE}</button>
        <button type="button" data-act="lock" class="${u.locked ? 'locked' : ''}" aria-label="${u.locked ? 'Unlock' : 'Lock'}">${u.locked ? LOCK : UNLOCK}</button></li>`;
    });
    oList.innerHTML = rows.join('') || '<li class="none">Nothing here yet.</li>';
  }
  oList.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const o = world.children.find((c) => String(c.userData.id) === li.dataset.id);
    if (!o) return;
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'eye') {
      app.pushUndo();
      o.userData.hidden = !o.userData.hidden;
      o.visible = !o.userData.hidden;
      if (o.userData.hidden && selection().includes(o)) app.select(null);
    } else if (act === 'lock') {
      app.pushUndo();
      o.userData.locked = !o.userData.locked;
      if (o.userData.locked && selection().includes(o)) app.select(null);
    } else if (o.userData.locked) {
      app.toast('Locked: unlock it with the padlock to pick it.');
      return;
    } else if (o.userData.hidden) {
      app.toast('Hidden: show it with the eye to pick it.');
      return;
    } else if (e.shiftKey && state.selected && o !== state.selected) {
      if (state.extra.has(o)) { state.extra.delete(o); app.highlight(o, false); } else { state.extra.add(o); app.highlight(o); }
    } else app.select(o);
    app.refreshInspector();
    drawOutliner(true);
  });
  app.refreshHooks.push(() => drawOutliner());
  let outFrame = 0;
  app.frameHooks.push(() => { if (!outliner.hidden && ++outFrame % 15 === 0) drawOutliner(); });

  /* ------------------------------------------------------------ axis gizmo */

  const viewHelper = new ViewHelper(camera, renderer.domElement);
  viewHelper.center = controls.target;
  const baseRender = app.renderFrame;
  app.renderFrame = (picture) => {
    if (baseRender) baseRender(picture); else renderer.render(scene, camera);
    if (!picture && !app.noAxes && !app.walking && !app.cleanView && !state.presenting && renderer.getRenderTarget() === null) {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      viewHelper.render(renderer);
      renderer.autoClear = auto;
    }
  };
  // a click on its X, Y or Z turns the view to look along that axis
  window.addEventListener('pointerdown', (e) => {
    if (modal || e.button !== 0 || e.target !== renderer.domElement || app.walking || state.presenting || app.noAxes) return;
    const r = renderer.domElement.getBoundingClientRect();
    if (e.clientX < r.right - 128 || e.clientY < r.bottom - 128) return;
    viewHelper.center = controls.target;
    if (viewHelper.handleClick(e)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  /* ------------------------------------------------------ Shift+A curve tube */

  // Click points on the floor or on shapes; a smooth tube follows them.
  let curve = null;
  function startCurve() {
    if (curve || modal) return;
    curve = { points: [], radius: 0.2 };
    controls.enabled = true;
    curveHud();
  }
  function curveHud() {
    showHud(`<b>Curve tube</b> · <span class="mono">${curve.points.length} points · ${mm(curve.radius * 2).toFixed(0)} mm thick</span>
      <small>click to add points · Shift+wheel: thickness · Backspace removes the last · Enter or double-click makes it · Esc cancels</small>`);
    const pts = curve.points;
    const segs = [];
    if (pts.length > 1) {
      const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(pts.length * 16);
      for (let i = 1; i < path.length; i++) segs.push({ a: path[i - 1], b: path[i], color: 0x3ee6ff });
    }
    for (const p of pts) segs.push({ a: p.clone().add(new THREE.Vector3(0, -0.15, 0)), b: p.clone().add(new THREE.Vector3(0, 0.15, 0)), color: 0xffa02e });
    drawLasers(segs);
  }
  function endCurve(make) {
    const c = curve;
    curve = null;
    hideHud();
    drawLasers([]);
    if (!make || !c) return;
    if (c.points.length < 2) { app.toast('A tube needs at least two points.'); return; }
    const path = new THREE.CatmullRomCurve3(c.points, false, 'centripetal');
    const tube = new THREE.TubeGeometry(path, Math.min(400, c.points.length * 24), c.radius, 16, false);
    const soup = toSoup(tube);
    // flat caps on both ends, so it is closed and can be 3D printed
    const p = soup.attrs.position.array, ring = 17, rings = tube.parameters.tubularSegments + 1;
    const pos = tube.attributes.position;
    const caps = [];
    for (const [j, end, t] of [[0, path.getPointAt(0), path.getTangentAt(0).negate()], [rings - 1, path.getPointAt(1), path.getTangentAt(1)]]) {
      for (let i = 0; i < ring - 1; i++) {
        const a = new THREE.Vector3().fromBufferAttribute(pos, j * ring + i), b = new THREE.Vector3().fromBufferAttribute(pos, j * ring + i + 1);
        const n = new THREE.Vector3().subVectors(a, end).cross(new THREE.Vector3().subVectors(b, end));
        caps.push(...(n.dot(t) > 0 ? [end, a, b] : [end, b, a]));
      }
    }
    const all = new Float32Array(p.length + caps.length * 3);
    all.set(p);
    caps.forEach((v, i) => v.toArray(all, p.length + i * 3));
    const color = new Float32Array(all.length);
    const col = new THREE.Color(0x3ee6ff);
    for (let i = 0; i < color.length; i += 3) col.toArray(color, i);
    const g = toGeometry({ attrs: { position: { size: 3, array: all }, color: { size: 3, array: color } }, count: all.length / 3 }, 50);
    const center = centerGeometry(g);
    const obj = app.spawn(g, 'Curve Tube', { free: true });
    obj.position.copy(center);
    obj.quaternion.identity();
    obj.userData.free = true;
    obj.userData.normal = [0, 1, 0];
    obj.userData.own = [0, 0, 0, 1];
    app.attach(obj, null);
    app.keepAboveFloor(obj);
    obj.updateMatrixWorld();
    app.refreshInspector();
    app.toast('Curve tube added. Its color, size and modifiers are in the panel on the right.');
  }
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  window.addEventListener('pointerdown', (e) => {
    if (!curve || e.button !== 0 || e.target !== renderer.domElement) return;
    e.preventDefault();
    e.stopPropagation();
    const hit = app.pick(e);
    let point;
    if (hit) {
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      point = hit.point.clone().addScaledVector(n, curve.radius);
    } else {
      point = app.rayAt(e.clientX, e.clientY).intersectPlane(floorPlane, new THREE.Vector3());
      if (point) point.y = curve.radius;
    }
    if (!point) return;
    if (e.detail >= 2 && curve.points.length >= 2) { endCurve(true); return; }
    curve.points.push(point);
    curveHud();
  }, true);
  window.addEventListener('wheel', (e) => {
    // the plain wheel still zooms; with Shift or Alt it sets the thickness
    if (!curve || !(e.altKey || e.shiftKey)) return;
    e.preventDefault();
    e.stopPropagation();
    const d = e.deltaY || e.deltaX;
    curve.radius = THREE.MathUtils.clamp(curve.radius * (d > 0 ? 1 / 1.12 : 1.12), 0.03, 3);
    curveHud();
  }, { capture: true, passive: false });
  app.closers.push(() => endCurve(false));

  /* ----------------------------------------------------------------- keys */

  window.addEventListener('keydown', (e) => {
    if (modal) { modalKey(e); return; }
    if (curve && !typing(e)) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); endCurve(true); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); curve.points.pop(); curveHud(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endCurve(false); return; }
    }
    if (e.key === 'F3') {
      e.preventDefault();
      if (palette.hidden) { if (!overlayOpen() && !state.presenting) openPalette(); } else closePalette();
      return;
    }
    if (e.repeat || app.walking || state.presenting || typing(e) || overlayOpen() || !palette.hidden) return;
    if (app.editMode?.active) return;                 // meshedit.js has its own keys
    const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (ctrl || e.altKey) return;
    if (e.shiftKey && key === 's') { e.preventDefault(); e.stopImmediatePropagation(); if (pie.hidden) openPie(); else closePie(); return; }
    if (e.shiftKey && key === 'a') { e.preventDefault(); if (curve) endCurve(false); else startCurve(); return; }
    if (e.shiftKey && key === 'o') { e.preventDefault(); setOutliner(!prefs.outliner); return; }
    if (!pie.hidden && /^[1-6]$/.test(e.key)) { e.preventDefault(); closePie(); PIE[+e.key - 1].run(); return; }
    if (e.code === 'NumpadDecimal') { e.preventDefault(); frameSelection(); return; }
    if (e.shiftKey || !['g', 'r', 's'].includes(key) || !state.selected || app.isBusy()) return;
    if (!app.lastPointer.inside) return;               // only while the mouse is over the 3D view
    e.preventDefault();
    e.stopImmediatePropagation();
    beginObjectModal({ g: 'move', r: 'rotate', s: 'scale' }[key]);
  }, true);

  outliner.hidden = !prefs.outliner;
  syncBar();
  drawOutliner(true);

  // shared with meshedit.js and modifiers.js
  Object.assign(app, { startModal, endModal, drawLasers, tick, modalActive: () => !!modal, rayAt, toScreen, openPalette });
}
