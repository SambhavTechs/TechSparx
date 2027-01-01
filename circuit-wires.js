// Wires you can handle: real plugs, a pull that helps them find the socket, and easy changes afterwards.
//   Snap        every pin and hole has a target far bigger than it looks, measured on the screen, so it works from across
//               the bench. The nearest one lights up with its name, its voltage and what a click will do.
//   Warnings    green is a good place, amber would short-circuit, grey is joined already
//   Changing    drag either plug to another hole. Click a wire for its bend handles, colors, neat routing and Remove
//   Seating     a part dragged over a breadboard drops all its legs into holes, and the holes light up first
//   F           goes close to the picked board, at a comfortable angle

import * as THREE from 'three';
import { isBoard, isBreadboard, hasPieces, joinPieces, BOARDS } from './electronics.js';
import { neonWire } from './neon-circuit.js';
import { gloss, GOLD, TIN } from './gloss-materials.js';
import { CABLES } from './pc-parts.js';

export const WIRE_COLORS = ['#e63946', '#1d1d24', '#f4c20d', '#2ecc71', '#2563eb', '#ffffff'];
const WIRE_NAMES = { '#e63946': 'Red, for power', '#1d1d24': 'Black, for ground', '#f4c20d': 'Yellow, signal', '#2ecc71': 'Green, signal', '#2563eb': 'Blue, signal', '#ffffff': 'White, signal' };
const REACH = 24;                         // pixels: the least a socket pulls from
const SOCKET = 0.11 * 2.5;                // and 2.5 times its real size when you are close
const LOOKS = { ok: 0x35f0a0, bad: 0xffb020, same: 0x8a97a8, free: 0x3ee6ff, odd: 0xffb020 };      // odd: a plug of another kind
const UP = new THREE.Vector3(0, 1, 0);

// bench: { scan, open, flat, localTerminals, last, running }
export function initWires(app, bench) {
  const { $, state, world, scene, camera } = app, stage = $('#stage'), flat = bench.flat;
  const made = (tag, more) => Object.assign(document.createElement(tag), more);
  let wireMode = false, color = WIRE_COLORS[0], linking = null, hover = null, press = null, drag = null, picked = null, model = null;

  /* ------------------------------------------------------------- shapes */

  const wireGroup = new THREE.Group(), meshes = new Map();
  scene.add(wireGroup);
  const turn = new THREE.Quaternion();

  // Which way a wire leaves its socket: out of the top, out of the front of a bench tool, or outwards from a bare leg.
  function leaving(t) {
    const q = t.part.obj.getWorldQuaternion(new THREE.Quaternion());
    if (t.dir) return new THREE.Vector3(...t.dir).applyQuaternion(q);
    if (t.s) return (t.out ? new THREE.Vector3(0, 0, 1) : UP.clone()).applyQuaternion(q);
    const [x, , z] = t.p, far = Math.hypot(x, z) || 1;
    return new THREE.Vector3(x / far, 0.75, z / far).normalize().applyQuaternion(q);
  }
  const isProbe = (t) => t.part.kind === 'oscilloscope' || t.part.kind === 'multimeter';
  const plugLength = (t, far) => (t.plug ? 1.25 : isProbe(far) && !isProbe(t) ? 2.3 : t.s ? (t.male ? 0.35 : 1.15) : 0.42);
  function plugPieces(t, far, tint) {
    const d = leaving(t), pieces = [], k = t.part.obj.scale.x || 1;
    const add = (g, tone) => { g.applyMatrix4(new THREE.Matrix4().compose(t.w, turn.setFromUnitVectors(UP, d), new THREE.Vector3(k, k, k))); pieces.push({ g, color: tone }); };
    if (t.plug) {                       // a moulded plug with a clip, and the cable's sleeve
      const [w, h] = CABLES[t.plug], [a, c] = t.turn ? [h, w] : [w, h];
      add(new THREE.BoxGeometry(a * 0.94, 1, c * 0.94).translate(0, 0.35, 0), '#17191e'); add(new THREE.BoxGeometry(a * 0.99, 0.12, c * 0.99).translate(0, 0.5, 0), '#2a2e36');
      if (t.plug !== 'HDMI') add(new THREE.BoxGeometry(t.turn ? 0.12 : 0.42, 0.8, t.turn ? 0.42 : 0.12).translate(t.turn ? a * 0.55 : 0, 0.25, t.turn ? 0 : c * 0.55), '#2a2e36');
      add(new THREE.CylinderGeometry(0.24, Math.min(a, c) * 0.44, 0.5, 20).translate(0, 1.08, 0), '#22252c');
    } else if (isProbe(far) && !isProbe(t)) { add(new THREE.CylinderGeometry(0.05, 0.012, 0.5, 12).translate(0, 0.25, 0), TIN); add(new THREE.CylinderGeometry(0.17, 0.09, 1.5, 20).translate(0, 1.2, 0), tint); add(new THREE.CylinderGeometry(0.25, 0.25, 0.1, 20).translate(0, 0.62, 0), tint); add(new THREE.CylinderGeometry(0.1, 0.16, 0.36, 16).translate(0, 2.1, 0), '#15171a'); } else if (t.out || (isProbe(t) && t.s)) { add(new THREE.CylinderGeometry(0.24, 0.21, 0.95, 20).translate(0, 0.42, 0), tint); add(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 12).translate(0, -0.35, 0), GOLD); add(new THREE.CylinderGeometry(0.1, 0.2, 0.3, 16).translate(0, 1, 0), '#15171a'); } else if (t.s) {
      const low = t.male ? -1 : 0.02, long = 1.3;
      add(new THREE.BoxGeometry(0.42, long, 0.42).translate(0, low + long / 2, 0), '#15171b'); add(new THREE.BoxGeometry(0.44, 0.12, 0.3).translate(0, low + long * 0.55, 0), '#24272d');
      if (!t.male) add(new THREE.BoxGeometry(0.1, 0.5, 0.1).translate(0, -0.2, 0), GOLD);
    } else { add(new THREE.CylinderGeometry(0.095, 0.095, 0.4, 14).translate(0, 0.22, 0), tint); add(new THREE.SphereGeometry(0.075, 12, 8), TIN); }
    return pieces;
  }

  function rounded(points, r) {              // square corners, softened
    const out = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i], a = points[i - 1].clone().sub(p), b = points[i + 1].clone().sub(p), la = a.length(), lb = b.length();
      if (la < 1e-3 || lb < 1e-3) continue;
      const q = Math.min(r, la / 2, lb / 2), from = p.clone().addScaledVector(a, q / la), to = p.clone().addScaledVector(b, q / lb), c = new THREE.QuadraticBezierCurve3(from, p, to);
      for (let k = 0; k <= 4; k++) out.push(c.getPoint(k / 4));
    }
    out.push(points.at(-1));
    return new THREE.CatmullRomCurve3(out, false, 'centripetal');
  }
  function curveOf(a, b, da, db, w = {}, order = 0) {
    if (w.neat) {
      const top = Math.max(a.y, b.y) + 0.55 + (order % 7) * 0.2;
      return rounded([a, new THREE.Vector3(a.x, top, a.z), new THREE.Vector3(b.x, top, a.z), new THREE.Vector3(b.x, top, b.z), b], 0.32);
    }
    const lift = Math.min(4, 0.7 + a.distanceTo(b) * 0.32), [m, n] = w.bend ?? [[0, 0, 0], [0, 0, 0]];
    return new THREE.CubicBezierCurve3(a, a.clone().addScaledVector(da, lift).add(new THREE.Vector3(...m)), b.clone().addScaledVector(db, lift).add(new THREE.Vector3(...n)), b);
  }

  const at3 = (v) => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
  function drawWires(nets) {
    model = nets;
    const alive = new Set();
    nets.wires.forEach(({ w, a, b }, order) => {
      alive.add(w.uid);
      const e = a.part.obj.quaternion, f = b.part.obj.quaternion;
      const key = `${at3(a.w)}|${at3(b.w)}|${w.color}|${w.neat ? order : ''}|${w.bend ? JSON.stringify(w.bend) : ''}|${(e.x + e.y * 3 + e.z * 7 + e.w * 11 + f.x * 13 + f.y * 17 + f.z * 19 + f.w * 23).toFixed(4)}|${a.part.obj.scale.x + b.part.obj.scale.x}`;
      let entry = meshes.get(w.uid);
      if (entry?.key === key) return;
      if (!entry) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.16 })), plugs = new THREE.Mesh(new THREE.BufferGeometry(), gloss('black'));
        mesh.castShadow = plugs.castShadow = mesh.receiveShadow = true; mesh.userData.wire = w.uid;
        mesh.raycast = plugs.raycast = () => {};
        mesh.add(plugs); wireGroup.add(mesh);
        entry = { mesh, plugs }; meshes.set(w.uid, entry);
      }
      const da = leaving(a), db = leaving(b), A = a.w.clone().addScaledVector(da, plugLength(a, b) * (a.part.obj.scale.x || 1)), B = b.w.clone().addScaledVector(db, plugLength(b, a) * (b.part.obj.scale.x || 1)), curve = curveOf(A, B, da, db, w, order);
      entry.mesh.geometry.dispose(); entry.plugs.geometry.dispose();
      entry.mesh.geometry = new THREE.TubeGeometry(curve, w.neat ? 72 : 36, a.plug ? (a.plug === 'HDMI' ? 0.13 : 0.22) : 0.072, a.plug ? 14 : 9, false);
      entry.mesh.material.color.set(w.color);
      entry.plugs.geometry = joinPieces([...plugPieces(a, b, w.color), ...plugPieces(b, a, w.color)], false);
      Object.assign(entry, { points: curve.getSpacedPoints(32), length: A.distanceTo(B) + 1, key, a, b });
    });
    for (const [uid, entry] of meshes) {
      if (alive.has(uid)) continue;
      entry.mesh.geometry.dispose(); entry.mesh.material.dispose(); entry.plugs.geometry.dispose();
      wireGroup.remove(entry.mesh); meshes.delete(uid);
      if (picked === uid) choose(null);
    }
  }

  /* ------------------------------------------------------ moving current */

  const flow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: 0x8ff7ff, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending }), 700);
  flow.count = 0; flow.frustumCulled = false; flow.renderOrder = 14; flow.raycast = () => {};
  scene.add(flow);
  const dummy = new THREE.Object3D();
  function drawFlow(wires, dt) {
    let n = 0;
    // far too much current makes a wire glow, and it takes a moment to cool again
    for (const { w, I } of wires) { const e = meshes.get(w.w.uid); if (!e) continue; const hot = (e.hot ?? 0) + ((Math.abs(I) > (w.a.plug ? 90 : 4) ? 1 : 0) - (e.hot ?? 0)) * Math.min(1, dt * (Math.abs(I) > 4 ? 9 : 0.9)); if (hot > 0.01 || e.hot) { e.hot = hot > 0.01 ? hot : 0; e.mesh.material.emissive.setRGB(1, 0.24, 0.04); e.mesh.material.emissiveIntensity = e.hot * 5; } }
    if ($('#flowToggle').checked) for (const { w, I } of wires) {
      const entry = meshes.get(w.w.uid);
      if (!entry?.points || Math.abs(I) < 3e-4 || n > 660) continue;
      entry.phase = ((entry.phase ?? 0) + dt * Math.sign(I) * (0.5 + Math.min(2.5, Math.abs(I) * 90)) / Math.max(1, entry.length / 4)) % 1;
      const dots = Math.max(2, Math.round(entry.length / 1.3));
      for (let k = 0; k < dots; k++) {
        const u = (((k / dots + entry.phase) % 1) + 1) % 1;
        dummy.position.copy(entry.points[Math.min(entry.points.length - 1, Math.floor(u * (entry.points.length - 1)))]);
        dummy.scale.setScalar(0.6 + Math.min(0.9, Math.abs(I) * 40)); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
        flow.setMatrixAt(n++, dummy.matrix);
      }
    }
    flow.count = n; flow.instanceMatrix.needsUpdate = true;
  }

  /* ---------------------------------------------------- lights and labels */

  const over = (g, tone, opacity = 0.95, order = 16) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: tone, depthTest: false, transparent: true, opacity, toneMapped: false })); m.renderOrder = order; m.visible = false; m.frustumCulled = false; m.raycast = () => {}; scene.add(m); return m; };
  const markers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, toneMapped: false }), 2400);
  markers.setColorAt(0, new THREE.Color(1, 1, 1));
  markers.renderOrder = 13; markers.frustumCulled = false; markers.count = 0; markers.raycast = () => {};
  const seats = new THREE.InstancedMesh(new THREE.RingGeometry(0.15, 0.22, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LOOKS.ok, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide, toneMapped: false }), 128);
  seats.renderOrder = 15; seats.frustumCulled = false; seats.count = 0; seats.raycast = () => {};
  scene.add(markers, seats);
  const ring = over(new THREE.TorusGeometry(0.25, 0.035, 10, 40), LOOKS.free), glow = over(new THREE.RingGeometry(0.28, 0.5, 40), LOOKS.free, 0.28, 15), preview = over(new THREE.BufferGeometry(), 0xffffff, 0.9, 12);
  const handles = [0, 1].map(() => over(new THREE.SphereGeometry(0.17, 20, 14), 0xffffff, 0.9, 18));
  const tipEl = made('div', { id: 'termTip', hidden: true }), bar = made('div', { id: 'wireBar', hidden: true });
  stage.append(tipEl, bar);
  app.hiddenInPictures.push(() => [flow, markers, seats, ring, glow, preview, ...handles]);
  app.overlays.push(flow, markers, seats, ring, glow, preview, ...handles);

  /* ---------------------------------------------------------- the target */

  const spot = new THREE.Vector3(), edge = new THREE.Vector3(), side = new THREE.Vector3();
  const box = () => app.renderer.domElement.getBoundingClientRect();
  const onPage = (v, r) => { spot.copy(v).project(camera); return spot.z > 1 ? null : [r.left + (spot.x + 1) / 2 * r.width, r.top + (1 - spot.y) / 2 * r.height]; };
  const pagePlace = (p, t, r) => (flat() ? app.neonCircuit.screenOf(p, t) : null) ?? onPage(t.w, r);
  function nearest(event, except = null) {
    const r = box(); let best = null, least = 1;
    side.setFromMatrixColumn(camera.matrixWorld, 0);
    for (const p of bench.scan().parts) for (const t of p.terms) {
      if (t === except || t.hidden) continue;
      const q = pagePlace(p, t, r);
      if (!q) continue;
      const d = Math.hypot(q[0] - event.clientX, q[1] - event.clientY);
      if (d > 90) continue;
      const e = onPage(edge.copy(t.w).addScaledVector(side, SOCKET), r), reach = Math.max(REACH, e ? Math.hypot(e[0] - q[0], e[1] - q[1]) : 0);
      const score = d / reach - (isBreadboard(p.kind) ? 0 : 0.12);          // loose legs win ties with the hole they stand in
      if (d < reach && score < least) { least = score; best = { p, t }; }
    }
    return best;
  }
  const live = (end) => { const p = end && bench.scan().parts.find((q) => q.obj === end.p.obj), t = p?.terms[end.t.i]; return t ? { p, t } : null; };      // the same socket, in the newest list

  // Is this a good place for the other end?
  function verdict(from, to) {
    const nets = bench.scan();
    if (from.t.plug !== to.t.plug) return 'odd';
    if (nets.group(from.t) === nets.group(to.t)) return 'same';
    if (nets.clash(from.t, to.t)) return 'bad';
    return 'ok';
  }
  function volts({ p, t }) {
    const r = bench.running() && bench.last();
    if (r) return `${r.volt(t).toFixed(2)} V`;
    if (t.name === 'GND' || t.name === '−') return '0V';
    if (t.name === '3V3') return '3.3V';
    if (t.name === '5V') return '5V';
    if (p.kind === 'battery' || p.kind === 'bench_psu') return `${p.v.volts}V`;
    return t.pin !== undefined && isBoard(p.kind) ? `${BOARDS[p.kind].volts}V` : '';
  }
  function describe(end, how) {
    const { p, t } = end, name = isBreadboard(p.kind) ? `Hole ${t.name}` : isBoard(p.kind) ? `${t.name}${t.f ? ` (${t.f})` : t.a !== undefined ? ' (analog)' : ''}${t.bus ? ` ${t.bus}` : ''}` : `${p.obj.userData.name}: ${t.name}`;
    return [name, volts(end), how === 'bad' ? 'Short circuit!' : how === 'odd' ? 'This plug does not fit here' : how === 'same' ? 'Joined already' : drag ? 'Let go to plug' : linking ? 'Click to plug' : 'Click or drag to start a wire'].filter(Boolean).join(' • ');
  }
  function point(end, how, event) {
    ring.visible = glow.visible = !!end;
    tipEl.hidden = !end;
    if (!end) return;
    const tone = LOOKS[how], near = Math.max(1, camera.position.distanceTo(end.t.w) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.11);
    for (const m of [ring, glow]) { m.position.copy(end.t.w); m.quaternion.copy(camera.quaternion); m.material.color.setHex(tone); m.scale.setScalar(near); }
    tipEl.textContent = describe(end, how); tipEl.dataset.how = how;
    const f = stage.getBoundingClientRect();
    tipEl.style.left = `${Math.min(f.width - tipEl.offsetWidth - 8, event.clientX - f.left + 18)}px`; tipEl.style.top = `${Math.max(6, event.clientY - f.top - 38)}px`;
  }
  function loose(event, from) { app.aim(event); return app.raycaster.ray.at(camera.position.distanceTo(from), new THREE.Vector3()); }
  function stretch(from, end, event, tone) {
    const A = from.t.w.clone(), B = end ? end.t.w.clone() : loose(event, A), da = leaving(from.t), db = end ? leaving(end.t) : UP.clone();
    preview.geometry.dispose();
    preview.geometry = new THREE.TubeGeometry(curveOf(A, B, da, db), 24, 0.08, 7, false);
    preview.material.color.set(tone); preview.visible = true;
  }

  // Every socket in view gets a light while a wire is in the hand. Worked out again only when something changed.
  let lit = '';
  const tint = new THREE.Color();
  function light() {
    const nets = bench.scan(), from = drag?.fixed ?? linking, key = `${nets.key}|${wireMode}|${from ? `${from.p.id}:${from.t.i}` : ''}`;
    if (key === lit) return;
    lit = key;
    let n = 0;
    for (const p of nets.parts) for (const t of p.terms) {
      const board = isBreadboard(p.kind);
      if (n >= 2400 || t.hidden || (board && !from)) continue;
      const how = from ? (from.t === t || (from.p.id === p.id && from.t.i === t.i) ? 'free' : verdict(from, { p, t })) : 'free';
      dummy.position.copy(t.w); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(board ? 0.55 : 1.1); dummy.updateMatrix();
      markers.setMatrixAt(n, dummy.matrix); markers.setColorAt(n++, tint.setHex(LOOKS[how]));
    }
    markers.count = n; markers.instanceMatrix.needsUpdate = true; markers.instanceColor.needsUpdate = true;
  }

  /* ------------------------------------------------------- a wire's place */

  // The wire under the pointer, and whether the pointer is on one of its plugs.
  function wireUnder(event) {
    const r = box(), x = event.clientX, y = event.clientY;
    if (flat()) {
      const uid = app.neonCircuit.wireAt(event), e = uid && model?.wires.find((q) => q.w.uid === uid);
      if (!e) return null;
      const d = [e.a, e.b].map((t) => { const q = pagePlace(t.part, t, r); return q ? Math.hypot(q[0] - x, q[1] - y) : 1e9; });
      return { uid, end: Math.min(...d) < 20 ? (d[0] < d[1] ? 'a' : 'b') : null };
    }
    let best = null, least = 9;
    for (const [uid, e] of meshes) {
      let was = null;
      const ends = [[e.a, 0, 'a'], [e.b, 32, 'b']];
      for (const [t, k, end] of ends) {
        const p = onPage(t.w, r), q = p && onPage(e.points[k], r);
        if (!p || !q) continue;
        const d = away(x, y, ...p, ...q) - 4;
        if (d < least) { least = d; best = { uid, end }; }
      }
      for (let i = 0; i <= 32; i += 2) {
        const q = onPage(e.points[i], r);
        if (q && was) { const d = away(x, y, ...was, ...q); if (d < least) { least = d; best = { uid, end: null }; } }
        was = q;
      }
    }
    return best;
  }
  const away = (x, y, ax, ay, bx, by) => { const l = (bx - ax) ** 2 + (by - ay) ** 2, t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0; return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t); };
  const holder = (uid) => world.children.find((o) => o.userData.wires?.some((w) => w.uid === uid));
  const wireOf = (uid) => holder(uid)?.userData.wires.find((w) => w.uid === uid) ?? null;

  /* ------------------------------------------------------------- changes */

  function keepUndo(job) { const before = app.snapshot(); job(); app.pushUndo(before); lit = ''; }
  const fits = (from, to) => { if (from?.t.plug === to.t.plug) return true; app.toast('That plug does not fit there. Look for the same name at both ends.'); return false; };
  function addWire(from, to) {
    if (!fits(from, to)) return;
    keepUndo(() => { const o = from.p.obj; o.userData.wires = [...(o.userData.wires ?? []), { uid: `w${Math.random().toString(36).slice(2, 9)}`, a: from.t.i, to: { id: to.p.id, i: to.t.i }, color }]; });
    app.partSound?.('plug');
    if (verdict(from, to) === 'bad') app.toast('Careful: that joins power straight to ground.');
  }
  function removeWire(uid) { const o = holder(uid); if (!o) return; keepUndo(() => { o.userData.wires = o.userData.wires.filter((w) => w.uid !== uid); }); choose(null); app.partSound?.('unplug'); app.toast('Wire removed'); }
  function editWire(uid, change) { const o = holder(uid); if (!o) return; keepUndo(() => { o.userData.wires = o.userData.wires.map((w) => (w.uid === uid ? { ...w, ...change } : w)); }); }
  // Moves one plug of a wire to another socket. Its color and shape stay.
  function replug(uid, end, to) {
    const o = holder(uid), w = wireOf(uid);
    if (!o || !w) return;
    keepUndo(() => {
      if (end === 'b') { o.userData.wires = o.userData.wires.map((x) => (x.uid === uid ? { ...x, to: { id: to.p.id, i: to.t.i } } : x)); return; }
      o.userData.wires = o.userData.wires.filter((x) => x.uid !== uid);
      to.p.obj.userData.wires = [...(to.p.obj.userData.wires ?? []), { ...w, a: to.t.i }];
    });
    app.partSound?.('plug');
  }

  const dots = WIRE_COLORS.map((c) => { const b = made('button', { type: 'button', className: 'swatch', title: WIRE_NAMES[c] }); b.style.background = c; b.setAttribute('aria-label', WIRE_NAMES[c]); b.addEventListener('click', () => { if (picked) editWire(picked, { color: c }); }); return b; });
  const tool = (text, hint, run) => { const b = made('button', { type: 'button', textContent: text, title: hint }); b.addEventListener('click', () => { if (picked) run(picked); }); return b; };
  const neat = tool('Neat', 'Lays this wire out in straight lines with square corners', (uid) => { const w = wireOf(uid); editWire(uid, w.neat ? { neat: undefined } : { neat: 1, bend: undefined }); });
  bar.append(...dots, neat, tool('Remove', 'Takes this wire away (Delete)', removeWire));
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  function choose(uid) { picked = uid; bar.hidden = !uid; if (!uid) handles.forEach((h) => { h.visible = false; }); }

  /* ------------------------------------------------------------ pointer */

  const onCanvas = (event) => event.target === app.renderer.domElement;
  const busy = () => app.walking || app.possessed || state.presenting || state.busy;
  const take = (event) => { event.stopPropagation(); event.preventDefault(); };
  const sameEnd = (a, b) => a && b && a.p.obj === b.p.obj && a.t.i === b.t.i;

  window.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !onCanvas(event) || busy() || !(bench.open() || wireMode)) return;
    press = null;
    if (picked && !flat()) {
      const r = box(), k = handles.findIndex((h) => { const q = h.visible && onPage(h.position, r); return q && Math.hypot(q[0] - event.clientX, q[1] - event.clientY) < 17; });
      if (k >= 0) { take(event); const w = wireOf(picked), e = meshes.get(picked); drag = { kind: 'bend', k, uid: picked, before: app.snapshot(), start: handles[k].position.clone(), bend: structuredClone(w.bend ?? [[0, 0, 0], [0, 0, 0]]), e }; return; }
    }
    const near = wireMode ? nearest(event) : null, hit = linking ? null : wireUnder(event);
    if (!near && !hit) { if (linking) { linking = null; preview.visible = false; take(event); } if (picked) choose(null); return; }
    if (!wireMode && bench.touches?.(event)) return;         // a switch or a knob that is in front
    take(event);
    press = { x: event.clientX, y: event.clientY, near, hit };
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (drag?.kind === 'bend') {
      app.aim(event);
      const to = app.raycaster.ray.at(camera.position.distanceTo(drag.start), new THREE.Vector3()), d = to.sub(drag.start).multiplyScalar(2.1), o = holder(drag.uid);
      if (!o) { drag = null; return; }
      const bend = structuredClone(drag.bend); bend[drag.k] = bend[drag.k].map((v, i) => +(v + d.getComponent(i)).toFixed(2));
      o.userData.wires = o.userData.wires.map((w) => (w.uid === drag.uid ? { ...w, bend, neat: undefined } : w));
      drag.moved = true;
      return;
    }
    if (press && !drag && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) {
      if (press.hit?.end) {
        const e = bench.scan().wires.find((q) => q.w.uid === press.hit.uid);
        if (e) { const t = press.hit.end === 'a' ? e.b : e.a; drag = { kind: 'plug', uid: press.hit.uid, end: press.hit.end, fixed: { p: t.part, t }, color: e.w.color }; const m = meshes.get(press.hit.uid)?.mesh; if (m) m.visible = false; choose(null); app.partSound?.('unplug'); }
      } else if (press.near) { linking = press.near; drag = { kind: 'link', fixed: linking, color }; }
      press = null;
    }
    if (!onCanvas(event) && !drag) { if (wireMode) point(null); hover = null; return; }
    const from = live(drag?.fixed ?? linking);
    if (!from && !wireMode) return;
    hover = nearest(event, from?.t);
    const how = hover && from ? verdict(from, hover) : 'free';
    point(hover, how, event);
    if (from) stretch(from, hover, event, how === 'bad' || how === 'odd' ? '#ffb020' : drag?.color ?? color); else preview.visible = false;
  });

  function letGo(event, cancelled = false) {
    const p = press, d = drag;
    press = drag = null;
    if (d?.kind === 'bend') { if (d.moved) app.pushUndo(d.before); return; }
    if (d) {
      const to = cancelled ? null : nearest(event, live(d.fixed)?.t), m = d.uid && meshes.get(d.uid)?.mesh;
      if (m) m.visible = true;
      if (d.kind === 'link') { if (to && !sameEnd(to, d.fixed)) addWire(live(d.fixed), to); linking = null; } else if (to && !sameEnd(to, d.fixed)) { if (fits(live(d.fixed), to)) replug(d.uid, d.end, to); } else if (!cancelled) app.toast('Put back. Drop a plug on a pin or hole to move it.');
      preview.visible = false; point(null); lit = '';
      return;
    }
    if (!p || cancelled) return;
    if (p.near) {
      if (!linking) { linking = p.near; lit = ''; return; }
      const from = live(linking);
      if (from && !sameEnd(from, p.near)) addWire(from, p.near);
      linking = null; preview.visible = false; lit = '';
    } else if (p.hit) choose(p.hit.uid);
  }
  window.addEventListener('pointerup', (event) => { if (press || drag) letGo(event); });
  window.addEventListener('pointercancel', (event) => { if (press || drag) letGo(event, true); });

  const typing = (e) => e.target.matches?.('input:not([type="range"]), textarea, select, [contenteditable]');
  window.addEventListener('keydown', (event) => {
    if (typing(event)) return;
    if (event.key === 'Escape' && (wireMode || picked)) { event.stopPropagation(); if (drag) letGo(event, true); else if (linking) { linking = null; preview.visible = false; lit = ''; } else if (picked) choose(null); else setWireMode(false); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && picked) { event.stopPropagation(); event.preventDefault(); removeWire(picked); return; }
    if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.repeat && !busy() && !app.modalActive?.() && !app.$$('.overlay').some((o) => !o.hidden)) { const o = subject(); if (o) { event.preventDefault(); event.stopPropagation(); macro(o); } }
  }, true);

  /* ---------------------------------------------------------- going close */

  // What F looks at: the picked part, or the nearest board if the Circuit panel is open.
  function subject() {
    const o = state.selected;
    if (o && hasPieces(o.userData.part?.kind)) return o;
    if (!bench.open() || o) return null;
    const boards = world.children.filter((x) => x.visible && (isBoard(x.userData.part?.kind) || isBreadboard(x.userData.part?.kind)));
    return boards.sort((a, b) => a.position.distanceTo(app.controls.target) - b.position.distanceTo(app.controls.target))[0] ?? null;
  }
  let flight = null;
  function macro(o) {
    if (app.blueprint?.on) { app.toast('Close-ups are in the 3D view.'); return; }
    const b = app.worldBox(o), c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()), front = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion); front.y = 0;
    if (front.lengthSq() < 0.01) front.set(0, 0, 1);
    front.normalize();
    // round to whichever long side faces the viewer already
    if (front.dot(camera.position.clone().sub(c).setY(0)) < 0) front.negate();
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), wide = Math.hypot(size.x, size.z) / 2, d = Math.max(app.controls.minDistance * 1.05, (wide * 0.92) / (half * Math.min(1.5, camera.aspect)));
    const to = c.clone().addScaledVector(front.multiplyScalar(Math.SQRT1_2).addScaledVector(UP, Math.SQRT1_2), d);
    flight = { t: 0, from: camera.position.clone(), to, look: app.controls.target.clone(), end: c };
    bar.hidden = true;
  }
  for (const stop of ['pointerdown', 'wheel']) window.addEventListener(stop, (e) => { if (onCanvas(e)) flight = null; }, { capture: true, passive: true });

  /* ---------------------------------------------------- plugging in parts */

  const mark = (spots, tone) => { seats.count = Math.min(128, spots.length); seats.material.color.setHex(tone); spots.slice(0, 128).forEach((p, i) => { dummy.position.copy(p).y += 0.02; dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); seats.setMatrixAt(i, dummy.matrix); }); seats.instanceMatrix.needsUpdate = true; };
  const holesOf = (b) => { b.updateMatrixWorld(); return { b, inverse: b.matrixWorld.clone().invert(), list: bench.localTerminals(b, b.userData.part).map((t) => new THREE.Vector3(...t.p)) }; };
  // Legs over a breadboard snap into its holes. A green ring shows each hole; amber means some legs would miss.
  function seat(obj) {
    const part = obj.userData.part, list = part && bench.localTerminals(obj, part), legs = list?.filter((t) => t.p[1] < 0.1);
    seats.count = 0;
    if (!legs?.length || legs.length < Math.min(2, list.length) || isBreadboard(part.kind)) return;
    obj.updateMatrixWorld();
    const mine = legs.map((t) => new THREE.Vector3(...t.p).applyMatrix4(obj.matrixWorld)), v = new THREE.Vector3();
    for (const o of world.children) {
      if (o === obj || !o.visible || !isBreadboard(o.userData.part?.kind)) continue;
      const area = app.worldBox(o).clone().expandByScalar(0.3); area.max.y += 3;
      if (!mine.some((p) => area.containsPoint(p))) continue;
      const { b, inverse, list: holes } = holesOf(o), map = new Map(holes.map((h) => [`${Math.round(h.x * 4)},${Math.round(h.z * 4)}`, h]));
      const close = (p) => { v.copy(p).applyMatrix4(inverse); let best = null, d = 0.42; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const h = map.get(`${Math.round(v.x * 4) + i},${Math.round(v.z * 4) + j}`), q = h ? Math.hypot(h.x - v.x, h.z - v.z) : 9; if (q < d) { d = q; best = h; } } return best; };
      const first = close(mine[0]);
      if (!first) continue;
      const shift = first.clone().applyMatrix4(b.matrixWorld).sub(mine[0]), found = mine.map((p) => { const h = close(p.clone().add(shift)); return h && Math.hypot(h.x - v.x, h.z - v.z) < 0.08 ? h.clone().applyMatrix4(b.matrixWorld) : null; }), fits = found.filter(Boolean);
      if (fits.length < mine.length) { mark(fits, LOOKS.bad); continue; }
      obj.position.add(shift); obj.updateMatrixWorld();
      mark(fits, LOOKS.ok);
      return;
    }
  }
  app.dragHooks.push(seat);
  app.dropHooks.push(() => { if (seats.count && seats.material.color.getHex() === LOOKS.ok) app.partSound?.('plug'); seats.count = 0; });

  /* ------------------------------------------------------------- switches */

  function setWireMode(on) {
    wireMode = on; linking = null; press = null; lit = '';
    preview.visible = false; point(null);
    if (!on) choose(null);
    $('#wireBtn').classList.toggle('active', on);
    document.body.classList.toggle('wiring', on);
    if (on) app.toast('Click a pin, then where it should go, or drag between them. Drag a plug to move it. Click a wire to bend or color it.');
  }
  const swatches = $('#wireColors');
  for (const c of WIRE_COLORS) {
    const b = made('button', { className: 'swatch', type: 'button', title: WIRE_NAMES[c] });
    b.style.background = c; b.style.setProperty('--neon', neonWire(c)); b.setAttribute('aria-label', `Wire color: ${WIRE_NAMES[c]}`);
    b.addEventListener('click', () => { color = c; swatches.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === b)); });
    if (c === color) b.classList.add('on');
    swatches.append(b);
  }
  $('#wireBtn').addEventListener('click', () => setWireMode(!wireMode));
  app.commands?.push({ name: 'Close-up of the picked circuit part', keys: 'F', run: () => { const o = subject(); if (o) macro(o); else app.toast('Pick a board or a breadboard first.'); } });

  let pulse = 0;
  function frame(dt) {
    pulse += dt;
    const plan = flat(), showing = (wireMode || !!drag?.fixed) && !busy() && !plan;
    wireGroup.visible = !plan; flow.visible = !plan;
    markers.visible = showing;
    if (!app.circuit?.running) for (const e of meshes.values()) if (e.hot) { e.hot = 0; e.mesh.material.emissiveIntensity = 0; }
    if (showing) light();
    for (const m of [ring, glow, preview]) m.material.visible = !plan;
    if (glow.visible) glow.material.opacity = 0.2 + 0.16 * Math.sin(pulse * 7);
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 0.65);
      const k = 1 - (1 - flight.t) ** 3;
      camera.position.lerpVectors(flight.from, flight.to, k); app.controls.target.lerpVectors(flight.look, flight.end, k); app.controls.update();
      if (flight.t >= 1) flight = null;
    }
    const e = picked && meshes.get(picked), w = e && wireOf(picked);
    if (!w || !(bench.open() || wireMode) || busy()) { if (picked && !drag) choose(null); return; }
    [11, 21].forEach((i, k) => { handles[k].visible = !plan; handles[k].position.copy(e.points[i]); handles[k].scale.setScalar(Math.max(0.7, camera.position.distanceTo(e.points[i]) * 0.045 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2)); });
    const q = onPage(e.points[16], box()), f = stage.getBoundingClientRect();
    bar.hidden = !q || !!drag || !!flight;
    if (!bar.hidden) { bar.style.left = `${Math.max(8, Math.min(f.width - bar.offsetWidth - 8, q[0] - f.left - bar.offsetWidth / 2))}px`; bar.style.top = `${Math.max(8, q[1] - f.top - 58)}px`; }
    dots.forEach((d, i) => d.classList.toggle('on', WIRE_COLORS[i] === w.color)); neat.classList.toggle('on', !!w.neat);
  }

  return { drawWires, drawFlow, frame, setWireMode, flow, get size() { return meshes.size; }, get wireMode() { return wireMode; }, get linking() { return drag?.fixed ?? linking; }, get hover() { return hover; } };
}
