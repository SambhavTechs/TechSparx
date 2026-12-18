// Edit Mode (Tab): change a shape's own points, edges and faces.
//   1 / 2 / 3    pick points, edges or faces. Click to pick, Shift+click for more,
//                drag on empty space to box-pick, A picks all or none
//   G / R / S    move, turn or resize what is picked (with X/Y/Z locks and typed numbers)
//   E            extrude the picked faces, then move the mouse to pull them out
//   I            inset the picked faces, then move the mouse to set how far in
//   O            soft falloff: nearby points follow along. Mouse wheel sets how far
//   Delete       removes the picked faces (leaves a hole)
//   Ctrl+Z       undoes the last edit, inside Edit Mode
//   Tab or Esc   back to Object Mode

import * as THREE from 'three';
import { centerGeometry } from './geometry.js';
import { toSoup, weld, toGeometry } from './meshops.js';

const MAX_TRIS = 60000;
const ORANGE = new THREE.Color(0xffa02e), DARK = new THREE.Color(0x0b1220), EDGE = new THREE.Color(0x2fd5ee);

export function initMeshEdit(app) {
  const { $$, state, world, scene, camera } = app;
  let ed = null;
  app.editMode = { get active() { return !!ed; }, toggle: () => (ed ? exit() : enter()) };
  const overlayOpen = () => $$('.overlay').some((o) => !o.hidden);

  /* ------------------------------------------------------------- overlays */

  const ov = new THREE.Group();
  ov.matrixAutoUpdate = false;
  ov.visible = false;
  scene.add(ov);
  app.overlays.push(ov);
  app.hiddenInPictures.push(() => (ed ? [ov] : []));
  const points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, depthTest: false, toneMapped: false }));
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85, toneMapped: false }));
  const faces = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }));
  [points, lines, faces].forEach((o) => { o.frustumCulled = false; o.renderOrder = 30; ov.add(o); });
  lines.renderOrder = 29;

  const boxEl = document.createElement('div');
  boxEl.className = 'bl-boxsel';
  boxEl.hidden = true;
  document.body.append(boxEl);

  /* ----------------------------------------------------------------- model */

  // V: the points. T: triangles, each with its three point numbers and the other
  // corner values (colors and so on). Flat neighbouring triangles make one face.
  function load(geometry) {
    const s = toSoup(geometry);
    const { ids, pos, n } = weld(s);
    const V = [];
    for (let i = 0; i < n; i++) V.push(new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    const T = [];
    for (let c = 0; c < s.count; c += 3) {
      const v = [ids[c], ids[c + 1], ids[c + 2]];
      if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
      const x = {};
      for (const [name, a] of Object.entries(s.attrs)) if (name !== 'position') x[name] = a.array.slice(c * a.size, (c + 3) * a.size);
      T.push({ v, x });
    }
    const sizes = {};
    for (const [name, a] of Object.entries(s.attrs)) if (name !== 'position') sizes[name] = a.size;
    return { V, T, sizes };
  }

  function soupOf() {
    const count = ed.T.length * 3;
    const attrs = { position: { size: 3, array: new Float32Array(count * 3) } };
    for (const [name, size] of Object.entries(ed.sizes)) attrs[name] = { size, array: new Float32Array(count * size) };
    ed.T.forEach((t, i) => {
      for (let k = 0; k < 3; k++) ed.V[t.v[k]].toArray(attrs.position.array, (i * 3 + k) * 3);
      for (const [name, size] of Object.entries(ed.sizes)) attrs[name].array.set(t.x[name], i * 3 * size);
    });
    return { attrs, count };
  }

  // The shape on screen while editing: flat shaded, rebuilt when triangles are added.
  function rebuildGeometry() {
    const s = soupOf();
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(s.attrs)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    if (ed.geo) ed.geo.dispose();
    ed.geo = g;
    ed.obj.geometry = g;
    topology();
  }
  function refreshPositions() {
    const p = ed.geo.attributes.position.array;
    ed.T.forEach((t, i) => { for (let k = 0; k < 3; k++) ed.V[t.v[k]].toArray(p, (i * 3 + k) * 3); });
    ed.geo.attributes.position.needsUpdate = true;
    ed.geo.computeVertexNormals();
    ed.geo.computeBoundingBox();
    ed.geo.computeBoundingSphere();
    ed.dirtyView = true;
  }

  const ekey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  function normalOf(t) {
    const [a, b, c] = t.v.map((i) => ed.V[i]);
    return new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  }
  // Groups flat neighbours into faces, and finds the edges worth showing.
  function topology() {
    const { T } = ed;
    const byEdge = new Map();
    T.forEach((t, i) => { for (let k = 0; k < 3; k++) { const key = ekey(t.v[k], t.v[(k + 1) % 3]); (byEdge.get(key) ?? byEdge.set(key, []).get(key)).push(i); } });
    const normals = T.map((t) => normalOf(t).normalize());
    const faceOf = new Int32Array(T.length).fill(-1);
    let count = 0;
    for (let i = 0; i < T.length; i++) {
      if (faceOf[i] >= 0) continue;
      const stack = [i];
      faceOf[i] = count;
      while (stack.length) {
        const t = stack.pop();
        for (let k = 0; k < 3; k++) {
          for (const u of byEdge.get(ekey(T[t].v[k], T[t].v[(k + 1) % 3]))) {
            if (faceOf[u] < 0 && normals[u].dot(normals[i]) > 0.9995) { faceOf[u] = count; stack.push(u); }
          }
        }
      }
      count++;
    }
    const edges = new Map();
    for (const [key, list] of byEdge) {
      if (list.length === 1 || list.some((t) => faceOf[t] !== faceOf[list[0]])) {
        const [a, b] = key.split('_').map(Number);
        edges.set(key, { a, b, tris: list });
      }
    }
    Object.assign(ed, { faceOf, edges, normals, byEdge });
    ed.dirtyView = true;
  }

  // The points that the current pick moves.
  function pickedPoints() {
    const out = new Set();
    if (ed.mode === 'vert') ed.selV.forEach((v) => out.add(v));
    else if (ed.mode === 'edge') ed.selE.forEach((k) => { const e = ed.edges.get(k); if (e) { out.add(e.a); out.add(e.b); } });
    else ed.selF.forEach((i) => ed.T[i]?.v.forEach((v) => out.add(v)));
    return out;
  }
  // In face mode the pick is kept as triangle numbers: they stay the same when faces are re-grouped.
  const pickedTris = () => [...ed.selF].filter((i) => i < ed.T.length);
  const trisOfFace = (f) => { const out = []; ed.faceOf.forEach((g, i) => { if (g === f) out.push(i); }); return out; };

  /* ------------------------------------------------------------- drawing */

  let camSig = '';
  function visibleSides() {
    ed.obj.updateMatrixWorld();
    const eye = ed.obj.worldToLocal(camera.position.clone());
    const seen = new Uint8Array(ed.T.length);
    ed.T.forEach((t, i) => {
      const n = ed.normals[i], p = ed.V[t.v[0]];
      seen[i] = n.x * (eye.x - p.x) + n.y * (eye.y - p.y) + n.z * (eye.z - p.z) > -1e-6 ? 1 : 0;
    });
    return seen;
  }
  function draw() {
    if (!ed) return;
    ed.dirtyView = false;
    ov.matrix.copy(ed.obj.matrixWorld);
    ov.matrixWorldNeedsUpdate = true;
    const seen = visibleSides();
    const vSeen = new Uint8Array(ed.V.length);
    ed.T.forEach((t, i) => { if (seen[i]) t.v.forEach((v) => { vSeen[v] = 1; }); });
    ed.seenV = vSeen;

    // points
    const pp = [], pc = [];
    if (ed.mode === 'vert') {
      ed.V.forEach((v, i) => {
        if (!vSeen[i] && !ed.selV.has(i)) return;
        pp.push(v.x, v.y, v.z);
        const c = ed.selV.has(i) ? ORANGE : DARK;
        pc.push(c.r, c.g, c.b);
      });
    }
    setAttr(points.geometry, pp, pc);

    // edges
    const lp = [], lc = [];
    ed.seenE = [];
    for (const [key, e] of ed.edges) {
      if (!e.tris.some((t) => seen[t])) continue;
      ed.seenE.push(key);
      const on = ed.mode === 'edge' ? ed.selE.has(key) : ed.mode === 'vert' && ed.selV.has(e.a) && ed.selV.has(e.b);
      const c = on ? ORANGE : EDGE;
      lp.push(ed.V[e.a].x, ed.V[e.a].y, ed.V[e.a].z, ed.V[e.b].x, ed.V[e.b].y, ed.V[e.b].z);
      lc.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    setAttr(lines.geometry, lp, lc);

    // picked faces
    const fp = [];
    if (ed.mode === 'face') for (const i of pickedTris()) for (const v of ed.T[i].v) fp.push(ed.V[v].x, ed.V[v].y, ed.V[v].z);
    setAttr(faces.geometry, fp, null);
    status();
  }
  function setAttr(g, pos, col) {
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
  }
  function status() {
    const what = { vert: ['Points', ed.selV.size], edge: ['Edges', ed.selE.size], face: ['Faces', new Set(pickedTris().map((i) => ed.faceOf[i])).size] }[ed.mode];
    app.setMode?.(`Edit · ${what[0]}${what[1] ? ` (${what[1]})` : ''}${ed.prop.on ? ` · soft ${(ed.prop.r * app.mmPerUnit).toFixed(0)} mm` : ''}`);
  }

  app.frameHooks.push(() => {
    if (!ed) return;
    // leaving Edit Mode some other way: another tool, another shape, or the shape is gone
    if (ed.obj.parent !== world) { abort(); return; }
    if (state.tool !== 'meshedit' || state.selected !== ed.obj) { exit(); return; }
    const sig = camera.matrixWorld.elements.map((v) => v.toFixed(3)).join();
    if (sig !== camSig || ed.dirtyView) { camSig = sig; draw(); }
  });

  /* -------------------------------------------------------------- picking */

  const toScreen = (v) => app.toScreen(ed.obj.localToWorld(v.clone()));
  function nearestPoint(x, y) {
    let best = null, bestD = 14;
    ed.V.forEach((v, i) => {
      if (!ed.seenV[i]) return;
      const s = toScreen(v), d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }
  function nearestEdge(x, y) {
    let best = null, bestD = 10;
    for (const key of ed.seenE) {
      const e = ed.edges.get(key), a = toScreen(ed.V[e.a]), b = toScreen(ed.V[e.b]);
      const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len));
      const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
      if (d < bestD) { bestD = d; best = key; }
    }
    return best;
  }
  function faceAt(event) {
    app.aim(event);
    const hit = app.raycaster.intersectObject(ed.obj, false)[0];
    return hit ? ed.faceOf[hit.faceIndex] : null;
  }
  const setFor = () => ({ vert: ed.selV, edge: ed.selE, face: ed.selF }[ed.mode]);
  function hitAt(event) {
    if (ed.mode === 'vert') return nearestPoint(event.clientX, event.clientY);
    if (ed.mode === 'edge') return nearestEdge(event.clientX, event.clientY);
    return faceAt(event);
  }

  app.pointerTools.meshedit = {
    hint: () => '1 points · 2 edges · 3 faces · click or drag to pick · G move · R turn · S resize · E extrude · I inset · O soft · Tab done',
    down(event) {
      if (!ed || event.button !== 0) return null;
      const hit = hitAt(event);
      const set = setFor();
      if (hit != null) {
        if (ed.mode === 'face') {
          const tris = trisOfFace(hit), had = tris.every((i) => set.has(i));
          if (!event.shiftKey) set.clear();
          tris.forEach((i) => (event.shiftKey && had ? set.delete(i) : set.add(i)));
        } else if (event.shiftKey) { if (set.has(hit)) set.delete(hit); else set.add(hit); } else { set.clear(); set.add(hit); }
        draw();
        return { type: 'custom', move() {}, up() {} };
      }
      // empty space: drag a box to pick everything inside it
      const x0 = event.clientX, y0 = event.clientY;
      return {
        type: 'custom',
        move(e) {
          Object.assign(boxEl.style, { left: `${Math.min(x0, e.clientX)}px`, top: `${Math.min(y0, e.clientY)}px`, width: `${Math.abs(e.clientX - x0)}px`, height: `${Math.abs(e.clientY - y0)}px` });
          boxEl.hidden = false;
        },
        up(e, cancelled) {
          boxEl.hidden = true;
          if (cancelled || !ed) return;
          const [l, r, t, b] = [Math.min(x0, e.clientX), Math.max(x0, e.clientX), Math.min(y0, e.clientY), Math.max(y0, e.clientY)];
          if (r - l < 4 && b - t < 4) { if (!e.shiftKey) set.clear(); draw(); return; }
          if (!e.shiftKey) set.clear();
          const inside = (v) => { const s = toScreen(v); return s.x >= l && s.x <= r && s.y >= t && s.y <= b; };
          if (ed.mode === 'vert') ed.V.forEach((v, i) => { if (ed.seenV[i] && inside(v)) set.add(i); });
          else if (ed.mode === 'edge') ed.seenE.forEach((k) => { const g = ed.edges.get(k); if (inside(ed.V[g.a]) && inside(ed.V[g.b])) set.add(k); });
          else {
            const seen = visibleSides();
            ed.T.forEach((tri, i) => {
              if (!seen[i]) return;
              const c = tri.v.reduce((s, v) => s.add(ed.V[v]), new THREE.Vector3()).divideScalar(3);
              if (inside(c)) trisOfFace(ed.faceOf[i]).forEach((j) => set.add(j));
            });
          }
          draw();
        },
      };
    },
  };

  /* ------------------------------------------------------------ edit undo */

  const keep = () => ({ V: ed.V.map((v) => v.clone()), T: ed.T.map((t) => ({ v: [...t.v], x: t.x })), selF: new Set(ed.selF), selV: new Set(ed.selV), selE: new Set(ed.selE) });
  function remember() { ed.undo.push(keep()); if (ed.undo.length > 40) ed.undo.shift(); }
  function back(silent) {
    const s = ed.undo.pop();
    if (!s) { if (!silent) app.toast('Nothing more to undo in Edit Mode.'); return; }
    Object.assign(ed, s);
    rebuildGeometry();
    draw();
  }

  /* ------------------------------------------------------- moving the pick */

  function editTarget(picked) {
    const start = ed.V.map((v) => v.clone());
    const list = [...picked];
    const centerLocal = list.reduce((s, v) => s.add(start[v]), new THREE.Vector3()).divideScalar(list.length);
    ed.obj.updateMatrixWorld();
    const world = ed.obj.matrixWorld.clone(), inv = world.clone().invert();
    const worldPos = start.map((v) => v.clone().applyMatrix4(world));
    let weights = null;
    const weigh = () => {
      weights = new Float32Array(start.length);
      list.forEach((v) => { weights[v] = 1; });
      if (!ed.prop.on) return;
      const many = start.length * list.length > 4e6;
      const center = centerLocal.clone().applyMatrix4(world);
      worldPos.forEach((p, i) => {
        if (weights[i] === 1) return;
        let d = Infinity;
        if (many) d = p.distanceTo(center);
        else for (const v of list) d = Math.min(d, p.distanceTo(worldPos[v]));
        if (d >= ed.prop.r) return;
        const t = 1 - d / ed.prop.r;
        weights[i] = t * t * (3 - 2 * t);
      });
    };
    weigh();
    const M = new THREE.Matrix4(), T1 = new THREE.Matrix4(), T2 = new THREE.Matrix4(), R = new THREE.Matrix4();
    return {
      center: centerLocal.clone().applyMatrix4(world),
      reweigh: weigh,
      apply({ move, turn, scale, pivot }) {
        M.identity();
        if (move) M.makeTranslation(move.x, move.y, move.z);
        if (turn || scale) {
          T1.makeTranslation(pivot.x, pivot.y, pivot.z);
          T2.makeTranslation(-pivot.x, -pivot.y, -pivot.z);
          R.identity();
          if (turn) R.makeRotationFromQuaternion(turn);
          if (scale) R.makeScale(scale.x, scale.y, scale.z);
          M.copy(T1).multiply(R).multiply(T2);
        }
        const L = inv.clone().multiply(M).multiply(world);
        for (let i = 0; i < start.length; i++) {
          const w = weights[i];
          if (!w) { ed.V[i].copy(start[i]); continue; }
          const moved = start[i].clone().applyMatrix4(L);
          ed.V[i].copy(start[i]).lerp(moved, w);
        }
        refreshPositions();
      },
      cancel() { start.forEach((v, i) => ed.V[i].copy(v)); refreshPositions(); },
      confirm() { ed.changed = true; topology(); draw(); },
    };
  }

  function transform(kind, picked = pickedPoints(), opts = {}) {
    if (!picked.size) { app.toast(`Pick some ${{ vert: 'points', edge: 'edges', face: 'faces' }[ed.mode]} first (click them, or press A for all).`); return; }
    if (!opts.saved) remember();
    const target = editTarget(picked);
    app.startModal(kind, target, {
      noGuides: true,
      wheel: ed.prop.on ? (dy) => { ed.prop.r = Math.max(0.05, ed.prop.r * (dy > 0 ? 1.15 : 1 / 1.15)); target.reweigh(); status(); } : null,
      onEnd: (kept) => { if (!kept) { if (opts.undoOnCancel) back(true); else ed.undo.pop(); } },
      ...opts,
    });
  }

  /* --------------------------------------------------- extrude and inset */

  // New copies of the picked faces' points, joined to the old ones by side walls.
  function extrudeFaces() {
    const tris = pickedTris();
    if (!tris.length) return null;
    const uses = new Map();
    for (const i of tris) for (let k = 0; k < 3; k++) { const key = ekey(ed.T[i].v[k], ed.T[i].v[(k + 1) % 3]); uses.set(key, (uses.get(key) || 0) + 1); }
    const fresh = new Map();
    const copyOf = (v) => { if (!fresh.has(v)) { fresh.set(v, ed.V.length); ed.V.push(ed.V[v].clone()); } return fresh.get(v); };
    const sides = [];
    for (const i of tris) {
      const t = ed.T[i];
      for (let k = 0; k < 3; k++) {
        const a = t.v[k], b = t.v[(k + 1) % 3];
        if (uses.get(ekey(a, b)) !== 1) continue;
        sides.push({ a, b, ka: k, kb: (k + 1) % 3, x: t.x });
      }
    }
    for (const i of tris) ed.T[i].v = ed.T[i].v.map(copyOf);
    const pick = (x, ks) => {
      const out = {};
      for (const [name, size] of Object.entries(ed.sizes)) {
        const arr = new Float32Array(size * 3);
        ks.forEach((k, j) => arr.set(x[name].subarray(k * size, (k + 1) * size), j * size));
        out[name] = arr;
      }
      return out;
    };
    for (const { a, b, ka, kb, x } of sides) {
      const a2 = fresh.get(a), b2 = fresh.get(b);
      ed.T.push({ v: [a, b, b2], x: pick(x, [ka, kb, kb]) });
      ed.T.push({ v: [a, b2, a2], x: pick(x, [ka, kb, ka]) });
    }
    // average outward direction of what was picked
    const n = new THREE.Vector3();
    for (const i of tris) n.add(normalOf(ed.T[i]));
    rebuildGeometry();
    return { tris, points: new Set(fresh.values()), normal: n.normalize() };
  }

  function extrude(inset) {
    if (ed.mode !== 'face') { app.toast(`${inset ? 'Inset' : 'Extrude'} works on faces: press 3, pick faces, then ${inset ? 'I' : 'E'}.`); return; }
    if (!ed.selF.size) { app.toast('Pick one or more faces first.'); return; }
    remember();                            // the extrude and the pull are one Undo step
    const made = extrudeFaces();
    if (!made) { ed.undo.pop(); return; }
    ed.changed = true;
    draw();
    // cancelling takes the extrude away too
    if (inset) transform('scale', made.points, { switchable: false, undoOnCancel: true, saved: true });
    else transform('move', made.points, { dir: made.normal.clone().transformDirection(ed.obj.matrixWorld), switchable: false, undoOnCancel: true, saved: true });
  }

  function deleteFaces() {
    if (ed.mode !== 'face' || !ed.selF.size) { app.toast('Press 3, pick faces, then Delete to remove them.'); return; }
    remember();
    ed.T = ed.T.filter((t, i) => !ed.selF.has(i));
    // forget points nothing uses any more
    const used = new Map();
    const V = [];
    for (const t of ed.T) t.v = t.v.map((v) => { if (!used.has(v)) { used.set(v, V.length); V.push(ed.V[v]); } return used.get(v); });
    ed.V = V;
    ed.selF.clear(); ed.selV.clear(); ed.selE.clear();
    ed.changed = true;
    rebuildGeometry();
    draw();
    app.toast('Faces removed. The shape now has an opening, so it is not ready to 3D print.');
  }

  function selectAll() {
    const set = setFor();
    const all = ed.mode === 'vert' ? ed.V.map((_, i) => i) : ed.mode === 'edge' ? [...ed.edges.keys()] : ed.T.map((_, i) => i);
    if (set.size >= all.length) set.clear(); else all.forEach((x) => set.add(x));
    draw();
  }

  function setMode(mode) {
    // carry the pick across, so switching modes keeps the same area picked
    const pts = pickedPoints();
    ed.mode = mode;
    ed.selV = new Set(); ed.selE = new Set(); ed.selF = new Set();
    if (mode === 'vert') pts.forEach((v) => ed.selV.add(v));
    else if (mode === 'edge') for (const [k, e] of ed.edges) { if (pts.has(e.a) && pts.has(e.b)) ed.selE.add(k); }
    else ed.T.forEach((t, i) => { if (t.v.every((v) => pts.has(v))) ed.selF.add(i); });
    draw();
  }

  /* -------------------------------------------------------- enter and exit */

  let toolBefore = 'move';
  function enter() {
    const obj = state.selected;
    if (!obj || state.extra.size) { app.toast('Pick one shape, then press Tab to edit its points and faces.'); return; }
    if (obj.userData.person || obj.userData.mount || obj.isSkinnedMesh || obj.userData.fit) { app.toast('People, doors and windows cannot be edited point by point.'); return; }
    if (obj.userData.locked) { app.toast('That shape is locked.'); return; }
    const tris = (obj.geometry.index ? obj.geometry.index.count : obj.geometry.attributes.position.count) / 3;
    if (tris > MAX_TRIS) { app.toast(`That shape has ${Math.round(tris / 1000)}k triangles: too many to edit by hand.`); return; }
    if (app.isBusy()) return;
    const { V, T, sizes } = load(obj.geometry);
    ed = { obj, original: obj.geometry, before: app.snapshot(), V, T, sizes, geo: null, mode: 'face', selV: new Set(), selE: new Set(), selF: new Set(),
      prop: { on: false, r: 1.5 }, undo: [], changed: false, dirtyView: true };
    rebuildGeometry();
    toolBefore = state.tool;
    state.tool = 'meshedit';
    app.updateToolUI();
    ov.visible = true;
    document.body.classList.add('bl-editing');
    draw();
    app.toast('Edit Mode: 1 points · 2 edges · 3 faces. Click to pick. G move, E extrude, I inset. Tab when done.');
  }

  function cleanUp() {
    ov.visible = false;
    boxEl.hidden = true;
    document.body.classList.remove('bl-editing');
    app.setMode?.('Object');
    if (state.tool === 'meshedit') { state.tool = toolBefore === 'meshedit' ? 'move' : toolBefore; app.updateToolUI(); }
  }

  function exit() {
    if (!ed) return;
    if (app.modalActive?.()) app.endModal(true);
    const { obj, original, changed, before } = ed;
    if (changed && ed.T.length) {
      const geometry = toGeometry(soupOf(), 35);
      const shift = centerGeometry(geometry);
      obj.geometry = original;
      ed.geo.dispose();
      app.pushUndo(before);
      obj.position.add(shift.multiply(obj.scale).applyQuaternion(obj.quaternion));
      app.replaceGeometry(obj, geometry);
      obj.userData.param = null;
      delete obj.userData.mods; delete obj.userData.modShift; delete obj.userData.modSig;
      app.keepAboveFloor(obj);
      obj.updateMatrixWorld();
      app.followSupport(obj);
      app.toast('Edits kept. Ctrl+Z undoes them all at once.');
    } else {
      obj.geometry = original;
      ed.geo?.dispose();
    }
    ed = null;
    cleanUp();
    app.refreshInspector();
  }

  function abort() {
    ed?.geo?.dispose();
    ed = null;
    cleanUp();
  }

  /* ------------------------------------------------------------------- keys */

  const PASS = new Set(['?', '[', ']', 'F3', 'F5', 'F11', 'F12', 'Shift', 'Control', 'Alt', 'Meta']);
  window.addEventListener('keydown', (e) => {
    if (e.target.matches?.('input:not([type="range"]), textarea, select, [contenteditable]') || overlayOpen() || state.presenting || app.walking) return;
    const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (!ed) {
      // Tab only means Edit Mode when the 3D view has the focus, so keyboard users can still tab through buttons
      const onPage = document.activeElement === document.body || document.activeElement === app.renderer.domElement;
      if (e.key === 'Tab' && !ctrl && !e.altKey && !e.shiftKey && onPage && state.selected) { e.preventDefault(); enter(); }
      return;
    }
    if (PASS.has(e.key) || (ctrl && !['z', 'y', 'd', 'g', 'a'].includes(key))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat && key !== 'z') return;
    if (e.key === 'Tab' || e.key === 'Escape') exit();
    else if (ctrl && key === 'z') back();
    else if (ctrl) { /* other Ctrl keys do nothing in Edit Mode */ }
    else if (e.key === '1' || e.key === '2' || e.key === '3') setMode({ 1: 'vert', 2: 'edge', 3: 'face' }[e.key]);
    else if (key === 'a') selectAll();
    else if (key === 'g') transform('move');
    else if (key === 'r') transform('rotate');
    else if (key === 's') transform('scale');
    else if (key === 'e') extrude(false);
    else if (key === 'i') extrude(true);
    else if (key === 'o') { ed.prop.on = !ed.prop.on; status(); app.toast(ed.prop.on ? 'Soft falloff on: nearby points follow. Scroll while moving to change how far.' : 'Soft falloff off'); }
    else if (e.key === 'Delete' || e.key === 'Backspace' || key === 'x') deleteFaces();
  }, true);

  app.commands?.push(
    { name: 'Edit Mode (points, edges, faces)', keys: 'Tab', run: () => (ed ? exit() : enter()) },
    { name: 'Edit: extrude faces', keys: 'E', run: () => ed && extrude(false) },
    { name: 'Edit: inset faces', keys: 'I', run: () => ed && extrude(true) },
    { name: 'Edit: soft falloff on/off', keys: 'O', run: () => { if (ed) { ed.prop.on = !ed.prop.on; status(); } } },
  );
}
