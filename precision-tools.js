// The Precision tool: exact modelling for parts that get made. Everything is in millimetres.
//
//   Sketch    draw a rectangle, circle or polygon on any flat face, then drag its arrow: out makes a boss, in cuts
//             a pocket or a hole right through
//   Edges     click a sharp edge and give it a round or a 45° angle. Shift+click picks more edges
//   Pattern   mirror, row or ring of the picked parts, or of one step of a part (a ring of bolt holes)
//   Slice     looks inside: a cut you can slide, with the gaps between parts and every wall that is too thin to print
//
// Sketches and edges become ordinary steps of a part (cad-kernel.js), so Edit Part can change their numbers later.
// Nothing is changed until you let go of the arrow or press Apply; until then you see the real result as a preview.

import * as THREE from 'three';
import { MM, build, crispLines, framesOf, faceRegion, sharpEdges, edgeRoom, edgeRef, readySlice, slice, onSlice, thinWalls, loadKernel } from './cad-kernel.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), { clamp } = THREE.MathUtils;
const AXES = [V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1)], XYZ = ['X', 'Y', 'Z'], CYAN = 0x3ee6ff, WARM = 0xffb03a, RED = 0xff3b46;
const mm = (v) => `${+v.toFixed(Math.abs(v) < 10 ? 2 : 1)} mm`;
const HINTS = {
  sketch: 'Click a flat face, draw on it, then drag the arrow: out to add, in to cut · hold Shift for 0.1 mm steps · Esc backs out',
  edges: 'Click a sharp edge · Shift+click for more edges · set the size, then Apply · right-drag to look round',
  pattern: 'Pick a part, set the pattern below and press Apply. The blue shapes show what you get',
  slice: 'Slide the cut through your parts · red is thinner than the wall you set · drag to look round',
};

export function initPrecision(app) {
  const { $, state, world, scene, camera, renderer, raycaster } = app, canvas = renderer.domElement;
  const rigid = (o) => !!o?.geometry && o.isMesh && !o.userData.person && !o.userData.hole && !o.userData.mount && !o.userData.fixture && !o.userData.ground && !o.userData.play;
  const set = { mode: 'sketch', shape: 'rect', edge: 'round', size: 2, pattern: 'mirror', axis: 0, count: 4, gap: 20, radius: 30, space: 0, other: false, join: false, what: 'part', cut: 0, at: null, flip: 1, wall: 1.2, only: false };
  const trouble = (e) => { console.warn('precision-tools:', e.message); app.toast(/fetch|import|network/i.test(e.message) ? 'The part kernel could not be downloaded. Check the internet connection and try again.' : e.message.length < 140 ? e.message : 'That does not make a solid part. Try another size.'); };

  /* =============================================================== on screen */

  const layer = new THREE.Group(); scene.add(layer); app.overlays.push(layer); app.hiddenInPictures.push(() => [layer, preview]);
  const over = (o) => { o.renderOrder = 6; o.frustumCulled = false; o.raycast = () => {}; o.visible = false; layer.add(o); return o; };
  const thinLine = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false });
  const outline = over(new THREE.LineSegments(new THREE.BufferGeometry(), thinLine(CYAN))), sheet = over(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.22, depthTest: false, side: THREE.DoubleSide, toneMapped: false })));
  const faceGlow = over(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide, toneMapped: false })));
  // edges are drawn as thin tubes, so they show clearly on every graphics card
  const tube = (color) => over(new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), new THREE.MeshBasicMaterial({ color, toneMapped: false, depthTest: false, transparent: true }), 2000)), hoverTube = tube(CYAN), pickTube = tube(WARM);
  const arrows = [CYAN, WARM].map((c) => { const a = new THREE.ArrowHelper(V3(0, 1, 0), V3(), 1, c, 0.3, 0.18); a.traverse((o) => { o.raycast = () => {}; o.renderOrder = 7; if (o.material) { o.material.depthTest = false; o.material.transparent = true; o.material.toneMapped = false; } }); a.visible = false; layer.add(a); return a; });
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), one = V3(1, 1, 1);
  const screen = (p) => { const r = canvas.getBoundingClientRect(), v = p.clone().project(camera); return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, behind: v.z > 1 }; };
  const perPixel = (p) => (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(p)) / canvas.clientHeight;
  function drawTube(mesh, segs) {
    mesh.visible = segs.length > 0; mesh.count = Math.min(segs.length, 2000);
    for (let i = 0; i < mesh.count; i++) { const [a, b] = segs[i], d = b.clone().sub(a), l = d.length() || 1e-6, w = perPixel(a) * 2; mesh.setMatrixAt(i, M.compose(a.clone().add(b).multiplyScalar(0.5), q0.setFromUnitVectors(AXES[1], d.divideScalar(l)), V3(w, l, w))); }
    mesh.instanceMatrix.needsUpdate = true;
  }
  const tags = [];
  function label(list) {                                    // [[world point, text], ...]
    while (tags.length < list.length) { const t = Object.assign(document.createElement('div'), { className: 'cad-tag px-tag' }); $('#stage').append(t); tags.push(t); }
    tags.forEach((t, i) => { t.hidden = !list[i]; if (!list[i]) return; const s = screen(list[i][0]); t.textContent = list[i][1]; t.style.left = `${s.x}px`; t.style.top = `${s.y}px`; t.hidden = s.behind; });
  }

  /* ================================================================= a part */

  // Any rigid shape as a part, worked out once and kept until the shape changes. Nothing in the scene is touched.
  const known = new WeakMap();
  const sizeKey = (o) => (app.atRest?.(o), o.scale).toArray().map((x) => x.toFixed(5)).join();
  const have = (o) => { const k = known.get(o.geometry); return k?.key === sizeKey(o) && k.part ? aimPart(k.part, o) : null; };
  function aimPart(part, obj) {
    part.obj = obj; obj.updateMatrixWorld();
    if (part.fresh) part.M.compose(obj.position, obj.quaternion, one); else part.M.copy(obj.matrixWorld).multiply(M.makeTranslation(...obj.userData.cad.center.map((x) => -x)));
    part.M.multiply(M.makeScale(1 / MM, 1 / MM, 1 / MM));
    return part;
  }
  async function partOf(obj) {
    const key = sizeKey(obj), was = known.get(obj.geometry);
    if (was?.key === key) { if (was.error) throw was.error; if (!was.part) await was.wait; if (was.error) throw was.error; return aimPart(was.part, obj); }
    const k = { key }; known.set(obj.geometry, k);
    k.wait = app.cad.asPart(obj).then((p) => { k.part = { ...p, M: new THREE.Matrix4() }; }, (e) => { if (/fetch|import|network/i.test(e.message)) known.delete(obj.geometry); k.error = e; });
    await k.wait;
    if (k.error) throw k.error;
    return aimPart(k.part, obj);
  }
  const triangles = (o) => (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
  const toMm = (part, p) => p.clone().applyMatrix4(M2.copy(part.M).invert()).toArray(), toWorld = (part, a) => V3(...a).applyMatrix4(part.M);

  /* ------------------------------------------------------------- preview */

  const preview = new THREE.Mesh(new THREE.BufferGeometry()), previewLines = new THREE.LineSegments(new THREE.BufferGeometry());
  preview.matrixAutoUpdate = false; preview.visible = false; preview.castShadow = preview.receiveShadow = true; preview.raycast = previewLines.raycast = () => {}; preview.frustumCulled = false; preview.add(previewLines); scene.add(preview);
  let pv = null, turn = 0;                                  // { part, cad, r }: what the preview shows now
  let waiting = null, working = false;
  async function show(part, cad) {                          // the newest wish wins; older ones are dropped
    const mine = ++turn; waiting = { part, cad, mine };
    if (working) return;
    working = true;
    while (waiting) {
      const w = waiting; waiting = null;
      let r = null;
      try { r = await build(structuredClone(w.cad)); } catch (e) { if (w.mine === turn) hidePreview(); lastError = e; continue; }
      if (w.mine < drop) { r.geometry.dispose(); continue; }
      lastError = null;
      if (pv && pv.r !== r) pv.r.geometry.dispose();
      if (pv && pv.part.obj !== w.part.obj) pv.part.obj.visible = true;
      pv = { ...w, r };
      preview.geometry = r.geometry; preview.material = w.part.obj.material; preview.matrix.copy(w.part.M).multiply(M.makeScale(MM, MM, MM)).multiply(M.makeTranslation(...r.meta.center)); preview.matrixWorldNeedsUpdate = true;
      previewLines.geometry.dispose(); previewLines.geometry = crispLines(r.geometry); previewLines.material = app.cad.ink;
      preview.visible = true; w.part.obj.visible = false;
    }
    working = false;
  }
  let drop = 0, lastError = null;
  function hidePreview() {
    drop = turn + 1; waiting = null;
    if (pv) { pv.part.obj.visible = true; if (preview.geometry === pv.r.geometry) preview.geometry = new THREE.BufferGeometry(); pv.r.geometry.dispose(); }
    pv = null; preview.visible = false;
  }
  // Makes it real: one Undo step.
  async function commit(part, cad, say) {
    const { obj } = part;
    let r;
    try { r = await build(structuredClone(cad)); } catch (e) { hidePreview(); trouble(e); return false; }
    hidePreview();
    if (obj.parent !== world) { r.geometry.dispose(); return false; }
    app.pushUndo();
    app.cad.putPart({ obj, cad: structuredClone(cad), r, fresh: part.fresh });
    app.followSupport(obj); app.select(obj); app.refreshInspector();
    app.toast(say);
    return true;
  }
  const stepId = () => app.cad.step('', 'rect', 'add').id;

  /* ================================================================= sketch */

  let sk = null, hoverFace = null;                          // { part, sel, ref, F, half, data, points, live, d, cut }
  const at = (F, u, v, n = 0) => [0, 1, 2].map((k) => F.o[k] + F.u[k] * u + F.v[k] * v + F.n[k] * n);
  function glow(part, tris) {
    faceGlow.visible = !!tris; if (!tris) return;
    const { V, tris: T } = part.r.meta, out = new Float32Array(tris.length * 9);
    tris.forEach((t, i) => { for (let k = 0; k < 9; k++) out[i * 9 + k] = V[T[t * 3 + Math.floor(k / 3)] * 3 + (k % 3)]; });
    faceGlow.geometry.dispose(); faceGlow.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3));
    faceGlow.matrixAutoUpdate = false; faceGlow.matrix.copy(part.M); faceGlow.matrixWorldNeedsUpdate = true;
  }
  // What the pointer is on: the shape, the spot in part millimetres and the triangle of the part's surface there.
  function under(event) {
    const hit = app.pick(event);
    if (!hit || !rigid(hit.object)) return hit ? { obj: hit.object, no: true } : null;
    return { obj: hit.object, point: hit.point, part: have(hit.object) };
  }
  function triangleAt(part, world, dir) {                   // the part's own surface can be numbered differently from the shape on screen
    const { V, tris, face } = part.r.meta, p = toMm(part, world), d = dir.clone().transformDirection(M2.copy(part.M).invert()), v = (i) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]], A = V3(), B = V3(), C = V3(), P = V3(...p), Q = V3(), T = new THREE.Triangle(A, B, C);
    let best = -1, near = 1e9;
    for (let t = 0; t < tris.length / 3; t++) {
      if (face[t * 3] * d.x + face[t * 3 + 1] * d.y + face[t * 3 + 2] * d.z > 0) continue;
      const [a, b, c] = [v(tris[t * 3]), v(tris[t * 3 + 1]), v(tris[t * 3 + 2])];
      if (Math.abs((p[0] - a[0]) * face[t * 3] + (p[1] - a[1]) * face[t * 3 + 1] + (p[2] - a[2]) * face[t * 3 + 2]) > Math.min(near, 1)) continue;
      A.fromArray(a); B.fromArray(b); C.fromArray(c); T.closestPointToPoint(P, Q);
      const k = Q.distanceTo(P); if (k < near) { near = k; best = t; }
    }
    return best;
  }
  function faceUnder(part, world, dir) {
    const t = triangleAt(part, world, dir);
    if (t < 0) return null;
    const { meta } = part.r, region = faceRegion(meta, t), index = meta.feat[t], point = toMm(part, world);
    return { region, index, id: part.cad.feats[index].id, point, normal: region.normal, t };
  }
  function openFace(part, world, dir) {
    const sel = faceUnder(part, world, dir);
    if (!sel) return false;
    if (sel.region.round) { app.toast('That face is curved. Pick a flat one.'); return false; }
    sel.role = app.cad.roleAt(part.cad, part.r.frames, sel.index, sel.point, sel.normal);
    const { ref, F } = app.cad.frameOf(sel, part.cad, part.r), { V, tris } = part.r.meta, lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (const t of sel.region.tris) for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k], p = V3(V[v * 3], V[v * 3 + 1], V[v * 3 + 2]).sub(V3(...F.o)); [p.dot(V3(...F.u)), p.dot(V3(...F.v))].forEach((x, i) => { lo[i] = Math.min(lo[i], x); hi[i] = Math.max(hi[i], x); }); }
    dropSketch();
    sk = { part, sel, ref, F, lo, hi, geo: part.obj.geometry, data: null, points: [], live: null, d: 0, across: V3(...F.n).transformDirection(part.M) };
    glow(part, sel.region.tris); app.select(part.obj); bar();
    return true;
  }
  function dropSketch() { if (sk) hidePreview(); sk = null; faceGlow.visible = outline.visible = sheet.visible = arrows[0].visible = arrows[1].visible = false; label([]); }
  // The pointer on the plane of the face, in millimetres from the middle of it.
  function onFace(event, loose = false) {
    app.aim(event);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(sk.across, toWorld(sk.part, sk.F.o)), p = raycaster.ray.intersectPlane(plane, V3());
    if (!p) return null;
    const a = V3(...toMm(sk.part, p)).sub(V3(...sk.F.o)), big = Math.max(sk.hi[0] - sk.lo[0], sk.hi[1] - sk.lo[1]), grid = event.shiftKey ? 0.1 : big < 80 ? 0.5 : big < 300 ? 1 : 5, raw = [a.dot(V3(...sk.F.u)), a.dot(V3(...sk.F.v))];
    if (!loose && raw.some((x, i) => x < sk.lo[i] - big * 0.05 || x > sk.hi[i] + big * 0.05)) return null;
    return raw.map((x) => +(Math.round(x / grid) * grid).toFixed(2));
  }
  const loopOf = (d) => (d.shape === 'rect' ? [[d.x - d.w / 2, d.y - d.d / 2], [d.x + d.w / 2, d.y - d.d / 2], [d.x + d.w / 2, d.y + d.d / 2], [d.x - d.w / 2, d.y + d.d / 2]] : d.shape === 'circle' ? Array.from({ length: 72 }, (_, i) => [d.x + (d.dia / 2) * Math.cos((i / 36) * Math.PI), d.y + (d.dia / 2) * Math.sin((i / 36) * Math.PI)]) : d.points);
  const middle = (l) => { const f = (k) => (Math.min(...l.map((p) => p[k])) + Math.max(...l.map((p) => p[k]))) / 2; return [f(0), f(1)]; };
  function drawSketch() {                                   // every frame while a face is open, so labels follow the view
    const { part, F, data, points, live } = sk, w = (p, n = 0) => toWorld(part, at(F, p[0], p[1], n)), loop = data ? loopOf(data) : live ? [...points, live] : points, lines = [], say = [];
    const lift = sk.d || 0, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    loop.forEach((p, i) => { const next = loop[i + 1] ?? (data ? loop[0] : null); if (next) lines.push(w(p), w(next)); if (lift && data) { if (next) lines.push(w(p, lift), w(next, lift)); if (data.shape !== 'circle' ? true : i % 18 === 0) lines.push(w(p), w(p, lift)); } });
    if (!data) points.forEach((p) => { const k = 0.6 * Math.max(0.2, perPixel(w(p)) * 60); for (const [x, y] of [[k, 0], [0, k]]) lines.push(w([p[0] - x, p[1] - y]), w([p[0] + x, p[1] + y])); });
    outline.visible = lines.length > 0; outline.geometry.dispose(); outline.geometry = new THREE.BufferGeometry().setFromPoints(lines); outline.material.color.set(lift < 0 ? WARM : CYAN);
    sheet.visible = !!data;
    if (data) {
      const flat = loop.map((p) => new THREE.Vector2(...p)), pos = loop.map((p) => w(p));
      sheet.geometry.dispose(); sheet.geometry = new THREE.BufferGeometry().setFromPoints(pos); sheet.geometry.setIndex(THREE.ShapeUtils.triangulateShape(flat, []).flat()); sheet.material.color.set(lift < 0 ? WARM : CYAN);
      if (data.shape === 'rect') say.push([w([data.x, data.y - data.d / 2]), mm(data.w)], [w([data.x + data.w / 2, data.y]), mm(data.d)]); else if (data.shape === 'circle') say.push([w([data.x, data.y - data.dia / 2]), `Ø ${mm(data.dia)}`]); else if (loop.length < 9) loop.forEach((p, i) => { const n = loop[(i + 1) % loop.length]; say.push([w([(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]), mm(dist(p, n))]); });
    } else for (let i = 1; i < loop.length; i++) say.push([w([(loop[i][0] + loop[i - 1][0]) / 2, (loop[i][1] + loop[i - 1][1]) / 2]), mm(dist(loop[i], loop[i - 1]))]);
    arrows.forEach((a, i) => {
      a.visible = !!data && !sk.drawing;
      if (!a.visible) return;
      const from = w(middle(loop), lift), len = perPixel(from) * (i ? 46 : 78);
      a.position.copy(from); a.setDirection(i ? sk.across.clone().negate() : sk.across); a.setLength(len, len * 0.34, len * 0.2);
      if (!i && lift) say.push([from.clone().addScaledVector(sk.across, len * 1.15), `${lift > 0 ? 'Boss +' : 'Cut −'}${mm(Math.abs(lift))}`]);
    });
    label(say);
  }
  const onArrow = (e) => arrows[0].visible && arrows.some((a, i) => {
    const s = screen(a.position), t = screen(a.position.clone().addScaledVector(i ? sk.across.clone().negate() : sk.across, a.scale.x && perPixel(a.position) * (i ? 46 : 78))), x = t.x - s.x, y = t.y - s.y, k = clamp(((e.clientX - s.x) * x + (e.clientY - s.y) * y) / (x * x + y * y || 1), 0, 1.15);
    return Math.hypot(e.clientX - s.x - x * k, e.clientY - s.y - y * k) < (e.pointerType === 'touch' ? 26 : 15);
  });
  // The sketch as a step of the part.
  function sketched(d, through = false) {
    const { data, part, ref } = sk, cad = structuredClone(part.cad), cut = d < 0 || through, base = { id: sk.id ??= stepId(), op: cut ? 'cut' : 'add', on: ref, h: +Math.max(0.2, Math.abs(d)).toFixed(2), ...(through ? { through: true, h: 10 } : {}) }, name = cut ? (through ? 'Hole' : 'Pocket') : 'Boss';
    cad.feats.push(data.shape === 'rect' ? { ...base, name, shape: 'rect', w: data.w, d: data.d, r: 0, x: data.x, y: data.y } : data.shape === 'circle' ? { ...base, name, shape: 'circle', dia: data.dia, x: data.x, y: data.y } : { ...base, name, shape: 'poly', loops: [data.points] });
    return cad;
  }
  async function finishSketch(d, through = false) {
    if (!sk?.data || (!d && !through)) return;
    const { part, id: _ } = sk, cad = sketched(d, through), step = cad.feats.at(-1);
    sk.d = 0;
    if (await commit(part, cad, through ? 'Cut right through. Edit Part changes its numbers.' : `${d > 0 ? 'Boss' : 'Pocket'} ${mm(Math.abs(d))} ${d > 0 ? 'high' : 'deep'}. Edit Part changes its numbers.`)) last = { obj: part.obj.userData.id, id: step.id };
    dropSketch(); bar();
  }
  let last = null;                                          // the newest step, so Pattern can offer it
  const crosses = (l) => { const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), n = l.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const [a, b, c, d] = [l[i], l[i + 1], l[j], l[(j + 1) % n]]; if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true; } return false; };
  function closePolygon() {
    const p = sk.points.filter((x, i, all) => !i || Math.hypot(x[0] - all[i - 1][0], x[1] - all[i - 1][1]) > 0.05);
    if (p.length < 3) { app.toast('A polygon needs at least three corners.'); return; }
    if (crosses(p)) { app.toast('The sides cross each other. Backspace takes back the last corner.'); return; }
    sk.data = { shape: 'poly', points: p }; sk.points = []; sk.live = null; bar();
  }

  function sketchDown(event) {
    const custom = (move, up = () => {}) => ({ type: 'custom', move, up });
    if (sk && sk.data && onArrow(event)) {                  // pull or push
      const start = toWorld(sk.part, at(sk.F, ...middle(loopOf(sk.data)), sk.d)), dir = sk.across, line = new THREE.Ray();
      const along = (e) => { app.aim(e); line.copy(raycaster.ray); const w = line.origin.clone().sub(start), b = dir.dot(line.direction), c = 1 - b * b; return c < 0.02 ? 0 : (dir.dot(w) - b * line.direction.dot(w)) / c; };
      const zero = along(event), was = sk.d;
      return custom((e) => {
        if (!sk) return;
        const grid = e.shiftKey ? 0.1 : 0.5, d = Math.round((was + (along(e) - zero) * MM) / grid) * grid;
        if (d === sk.d) return;
        sk.d = d; if (d) show(sk.part, sketched(d)); else hidePreview();
      }, (e, cancelled) => { if (!sk) return; if (cancelled || !sk.d) { sk.d = 0; hidePreview(); } else finishSketch(sk.d); });
    }
    const draw = () => {
      const p = onFace(event);
      if (!p) return null;
      if (set.shape === 'poly') {
        if (sk.data) { sk.data = null; sk.points = []; }
        const first = sk.points[0], s = first && screen(toWorld(sk.part, at(sk.F, ...first)));
        if (sk.points.length > 2 && Math.hypot(event.clientX - s.x, event.clientY - s.y) < 12) { closePolygon(); return custom(() => {}); }
        sk.points.push(p); sk.live = null;
        return custom((e) => { const q = onFace(e, true); if (q && sk?.points.length) sk.points[sk.points.length - 1] = q; });
      }
      const old = sk.data;
      return custom((e) => {
        const q = onFace(e, true); if (!q || !sk) return;
        const w = Math.abs(q[0] - p[0]), d = Math.abs(q[1] - p[1]), r = Math.hypot(w, d);
        if (set.shape === 'rect' ? w < 0.2 || d < 0.2 : r < 0.2) return;
        sk.drawing = true;
        sk.data = set.shape === 'rect' ? { shape: 'rect', x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, w: +w.toFixed(2), d: +d.toFixed(2) } : { shape: 'circle', x: p[0], y: p[1], dia: +(Math.round(r * (e.shiftKey ? 20 : 4)) / (e.shiftKey ? 10 : 2)).toFixed(2) };
      }, (e, cancelled) => { if (!sk) return; sk.drawing = false; if (cancelled) sk.data = old; bar(); });
    };
    const u = under(event);
    if (sk) { const f = u?.part === sk.part ? faceUnder(sk.part, u.point, raycaster.ray.direction) : null, same = f && f.region.tris.includes(sk.sel.t); if (same || (!u && onFace(event)) || (sk.points.length && onFace(event))) return draw(); if (!u) return null; }
    if (!u) return null;
    if (u.no) { app.toast(u.obj.userData.person ? 'People are soft. Pick a rigid part.' : 'Pick a solid part to sketch on.'); return null; }
    const dir = raycaster.ray.direction.clone();
    if (u.part) return openFace(u.part, u.point, dir) ? draw() ?? custom(() => {}) : null;
    app.working('Opening the part', () => partOf(u.obj).then((p) => { openFace(p, u.point, dir); }, trouble));
    return custom(() => {});
  }

  /* ================================================================== edges */

  let eg = null, hoverEdge = null;                          // { part, picks: [{ run, i }], auto }
  const segsOf = (part, run) => run.e.map((_, i) => [toWorld(part, run.pts[i]), toWorld(part, run.pts[(i + 1) % run.pts.length])]);
  // The sharp edge nearest the pointer that is not hidden behind the part.
  function edgeAt(event, part, reach) {
    const found = [], probe = new THREE.Raycaster();
    for (const run of sharpEdges(part.r.meta)) {
      const s = run.pts.map((p) => screen(toWorld(part, p)));
      run.e.forEach((_, i) => {
        const a = s[i], b = s[(i + 1) % s.length]; if (a.behind || b.behind) return;
        const x = b.x - a.x, y = b.y - a.y, k = clamp(((event.clientX - a.x) * x + (event.clientY - a.y) * y) / (x * x + y * y || 1), 0, 1), d = Math.hypot(event.clientX - a.x - x * k, event.clientY - a.y - y * k);
        if (d < reach) found.push({ run, i, d, k });
      });
    }
    found.sort((a, b) => a.d - b.d);
    for (const f of found.slice(0, 24)) {
      const p = toWorld(part, f.run.pts[f.i]).lerp(toWorld(part, f.run.pts[(f.i + 1) % f.run.pts.length]), f.k), far = p.distanceTo(camera.position);
      probe.set(camera.position, p.clone().sub(camera.position).normalize());
      const hit = probe.intersectObject(part.obj, false)[0];
      if (!hit || hit.distance > far * 0.995 - 0.01) return f;
    }
    return null;
  }
  function shapeNear(event, reach) {                        // an outside edge is often missed by a pixel or two
    for (const [x, y] of [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]]) { const hit = app.pick({ clientX: event.clientX + x, clientY: event.clientY + y }); if (hit) return hit.object; }
    return null;
  }
  const pill = document.createElement('div');
  pill.id = 'edgePill'; pill.className = 'action-pill edge-pill'; pill.hidden = true; pill.setAttribute('role', 'toolbar'); pill.setAttribute('aria-label', 'Round or angle the picked edge');
  pill.innerHTML = `<button type="button" data-edge="round">Round</button><button type="button" data-edge="chamfer">45° Angle</button><input type="range" id="edgeSize" min="1" max="15" step="0.5" aria-label="Size in millimetres"><label><input type="number" id="edgeNum" min="0.2" max="15" step="0.1" aria-label="Size in millimetres"> mm</label><button type="button" data-edge="apply" class="go">Apply</button><button type="button" data-edge="close" aria-label="Cancel">×</button>`;
  $('#stage').append(pill);
  const room = () => Math.min(15, ...eg.picks.map((p) => edgeRoom(eg.part.r.meta, p.run, set.edge)));
  const finished = () => { const cad = structuredClone(eg.part.cad); cad.feats.push({ id: eg.id ??= stepId(), name: set.edge === 'round' ? 'Rounded edge' : 'Angled edge', shape: 'edge', op: eg.picks[0].run.convex ? 'cut' : 'add', r: eg.r, edgeStyle: set.edge, edges: eg.picks.map((p) => edgeRef(p.run, p.i)) }); return cad; };
  function edgeSize(v, touched = true) {
    const most = Math.floor(room() * 10) / 10;
    if (most < 0.2) { app.toast('There is no room to shape that edge.'); dropEdges(); return; }
    if (touched) set.size = clamp(+v || 1, 0.2, 15);
    eg.r = Math.min(set.size, most); eg.most = most;
    const s = $('#edgeSize'), n = $('#edgeNum'); s.min = Math.min(1, most); s.max = Math.max(1, most); s.step = most < 3 ? 0.1 : 0.5; s.value = eg.r; if (document.activeElement !== n || !touched) n.value = eg.r; n.max = most;
    pill.title = most < 15 ? `Up to ${most} mm fits here` : '';
    pill.querySelectorAll('[data-edge="round"], [data-edge="chamfer"]').forEach((b) => b.classList.toggle('active', b.dataset.edge === set.edge));
    if (!eg.quiet) show(eg.part, finished());
  }
  function pickEdge(part, f, more, quiet = false) {
    if (more && eg?.part.obj === part.obj) { const i = eg.picks.findIndex((p) => p.run === f.run); if (i >= 0) eg.picks.splice(i, 1); else eg.picks.push(f); if (!eg.picks.length) { dropEdges(); return; } } else { if (eg) dropEdges(); eg = { part, geo: part.obj.geometry, picks: [f], quiet }; }
    pill.hidden = false; edgeSize(set.size, false);
  }
  function dropEdges() { if (eg) hidePreview(); eg = null; pill.hidden = true; pickTube.visible = false; }
  async function applyEdges() {
    if (!eg) return;
    const { part, picks } = eg, cad = finished(), r = eg.r; pill.hidden = true;
    await commit(part, cad, `${picks.length > 1 ? `${picks.length} edges` : 'Edge'} ${set.edge === 'round' ? 'rounded' : 'angled'} by ${mm(r)}.`);
    dropEdges();
  }
  pill.addEventListener('pointerdown', (e) => e.stopPropagation());
  pill.addEventListener('click', (e) => { const k = e.target.closest('[data-edge]')?.dataset.edge; if (!k || !eg) return; if (k === 'close') dropEdges(); else if (k === 'apply') applyEdges(); else { set.edge = k; eg.quiet = false; edgeSize(set.size, false); } });
  $('#edgeSize').addEventListener('input', (e) => { if (eg) { eg.quiet = false; edgeSize(e.target.value); } });
  $('#edgeNum').addEventListener('input', (e) => { if (eg && +e.target.value > 0) { eg.quiet = false; edgeSize(e.target.value); } });
  $('#edgeNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyEdges(); });
  function edgeDown(event) {
    const touch = event.pointerType === 'touch', reach = touch ? 20 : 10, still = { type: 'custom', move() {}, up() {} };
    const go = (part) => { const f = edgeAt(event, part, reach); if (f) pickEdge(part, f, event.shiftKey || state.multi); return !!f; };
    if (eg && go(eg.part)) return still;                     // while it is previewed the shape itself is hidden
    const obj = shapeNear(event, reach);
    if (!obj) { if (!event.shiftKey) dropEdges(); return null; }
    if (!rigid(obj)) { app.toast('Pick a rigid part.'); return null; }
    const part = have(obj);
    if (part) { if (!go(part) && !event.shiftKey) dropEdges(); return part && eg ? still : null; }
    app.working('Opening the part', () => partOf(obj).then((p) => { if (!go(p)) app.toast('Ready. Now click one of its sharp edges.'); }, trouble));
    return still;
  }
  // With the ordinary Move tool, a plain click on a dark edge of a part offers the same pill.
  let pressed = null;
  canvas.addEventListener('pointerdown', (e) => { pressed = e.button === 0 && !e.shiftKey && state.tool === 'move' && !state.multi ? { x: e.clientX, y: e.clientY } : null; if (state.tool === 'move' && eg) dropEdges(); });
  window.addEventListener('pointerup', (e) => {
    const p = pressed; pressed = null;
    if (!p || e.target !== canvas || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 3 || state.tool !== 'move' || app.walking || state.presenting || app.editMode?.active) return;
    const obj = app.pick(e)?.object;
    if (!obj || !app.cad.isCad(obj)) return;
    partOf(obj).then((part) => { if (state.tool !== 'move' || state.selected !== obj) return; const f = edgeAt(e, part, 5); if (f) pickEdge(part, f, false, true); }, () => {});
  });

  /* ================================================================ pattern */

  const ghosts = new THREE.Group(); layer.add(ghosts);
  const ghostLook = new THREE.MeshBasicMaterial({ color: 0x3ec6ff, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const picked = () => (state.selected ? [state.selected, ...state.extra] : []).filter((o) => !o.userData.mount && !o.userData.ground && !(set.pattern === 'mirror' && o.userData.person));
  const repeatable = (o) => (app.cad.isCad(o) ? o.userData.cad.feats.filter((f, i) => i && !f.off && f.fit == null && !['mesh', 'edge'].includes(f.shape)) : []);
  const boxOf = (list) => list.reduce((b, o) => b.union(app.worldBox(o)), new THREE.Box3());
  // Where every copy goes, as world matrices.
  function places(list) {
    const a = 'xyz'[set.axis], axis = AXES[set.axis], box = boxOf(list), mid = box.getCenter(V3());
    if (set.pattern === 'mirror') { const at = set.other ? box.min[a] - set.space / MM / 2 : box.max[a] + set.space / MM / 2, s = V3(1, 1, 1), t = V3(); s[a] = -1; t[a] = 2 * at; return [new THREE.Matrix4().makeTranslation(t).scale(s)]; }
    if (set.pattern === 'row') return Array.from({ length: set.count - 1 }, (_, i) => new THREE.Matrix4().makeTranslation(axis.clone().multiplyScalar(((i + 1) * set.gap) / MM)));
    const c = mid.clone().add((set.axis === 1 ? V3(0, 0, -1) : V3(0, 1, 0)).multiplyScalar(set.radius / MM)), to = new THREE.Matrix4().makeTranslation(c), from = new THREE.Matrix4().makeTranslation(c.clone().negate());
    return Array.from({ length: set.count - 1 }, (_, i) => to.clone().multiply(new THREE.Matrix4().makeRotationAxis(axis, ((i + 1) / set.count) * Math.PI * 2)).multiply(from));
  }
  // A step repeated on its own face, in the part's own numbers.
  function stepPattern(part) {
    const cad = structuredClone(part.cad), i = cad.feats.findIndex((f) => f.id === set.what), f = cad.feats[i];
    if (!f) return null;
    if (set.pattern === 'ring') {
      if (f.shape === 'poly' && !f.x && !f.y) { const [x, y] = middle(f.loops.flat()); f.loops = f.loops.map((l) => l.map((p) => [p[0] - x, p[1] - y])); f.x = x; f.y = y; }
      if (Math.hypot(f.x ?? 0, f.y ?? 0) < 0.2) throw new Error('That step is in the middle of its face. Move it off centre to make a ring.');
      f.pattern = 'circle'; f.count = set.count; return cad;
    }
    const F = framesOf(cad.feats.reduce((c, x) => (c.feats.push({ ...x, ...(x.id === f.id ? { turn: 0 } : {}) }), c), { feats: [] }))[i], a = AXES[set.axis].clone().transformDirection(M2.copy(part.M).invert()), u = a.dot(V3(...F.u)), v = a.dot(V3(...F.v)), side = Math.abs(u) > Math.abs(v) ? 'u' : 'v', k = side === 'u' ? u : v;
    if (Math.abs(k) < 0.7) throw new Error(`${XYZ[set.axis]} points out of that face. Choose another direction.`);
    if (set.pattern === 'row') { f.pattern = side === 'u' ? 'row' : 'down'; f.count = set.count; f.gap = +(set.gap * Math.sign(k)).toFixed(2); return cad; }
    const g = structuredClone(f), n = side === 'u' ? 0 : 1;
    g.id = stepId(); g.name = `${f.name} mirrored`; g[side === 'u' ? 'x' : 'y'] = -(f[side === 'u' ? 'x' : 'y'] ?? 0); g.turn = -(f.turn ?? 0);
    if (g.loops) g.loops = g.loops.map((l) => l.map((p) => p.map((c, j) => (j === n ? -c : c))).reverse());
    if (g.gap && (g.pattern === 'row') === (side === 'u')) g.gap = -g.gap;
    if (!g.loops && Math.abs(g[side === 'u' ? 'x' : 'y']) < 0.01) throw new Error('That step is already in the middle, so its mirror image is itself.');
    cad.feats.push(g); return cad;
  }
  let shownPattern = '';
  function drawPattern() {
    const list = picked(), one = list.length === 1 ? list[0] : null, step = one && set.what !== 'part' && repeatable(one).some((f) => f.id === set.what);
    const key = [set.pattern, set.axis, set.count, set.gap, set.radius, set.space, set.other, set.what, ...list.map((o) => `${o.userData.id}|${o.geometry.uuid}|${o.position.toArray().map((x) => x.toFixed(4))}|${o.quaternion.toArray().map((x) => x.toFixed(4))}|${sizeKey(o)}`)].join();
    if (key === shownPattern) return;
    shownPattern = key;
    ghosts.children.slice().forEach((g) => { g.removeFromParent(); g.dispose(); });
    if (step) { partOf(one).then((part) => { if (shownPattern !== key) return; try { show(part, stepPattern(part)); note(''); } catch (e) { hidePreview(); note(e.message); } }, trouble); return; }
    hidePreview(); note(list.length ? '' : 'Pick a part first');
    if (!list.length) return;
    const all = places(list);
    for (const o of list) { o.updateMatrixWorld(); const g = new THREE.InstancedMesh(o.geometry, ghostLook, all.length); all.forEach((m, i) => g.setMatrixAt(i, M.multiplyMatrices(m, o.matrixWorld))); g.raycast = () => {}; g.frustumCulled = false; ghosts.add(g); }
  }
  const dropPattern = () => { if (shownPattern) hidePreview(); shownPattern = ''; ghosts.children.slice().forEach((g) => { g.removeFromParent(); g.dispose(); }); };
  async function applyPattern() {
    const list = picked();
    if (!list.length) { app.toast('Pick a part first.'); return; }
    if (list.length === 1 && set.what !== 'part' && repeatable(list[0]).some((f) => f.id === set.what)) {
      try { const part = await partOf(list[0]), cad = stepPattern(part); shownPattern = 'busy'; await commit(part, cad, set.pattern === 'mirror' ? 'Mirrored on the same face.' : `${set.count} in a ${set.pattern}. Edit Part changes the pattern.`); } catch (e) { trouble(e); }
      set.what = 'part'; shownPattern = ''; bar(); return;
    }
    const all = places(list), total = list.reduce((n, o) => n + triangles(o), 0) * all.length;
    if (total > 4e6) { app.toast('That is too much detail to copy so many times. Lower the count.'); return; }
    dropPattern();
    app.pushUndo();
    const made = [], p = V3(), r = new THREE.Quaternion(), s = V3();
    for (const m of all) for (const o of list) {
      const c = app.duplicate(o); app.attach(c, null); c.userData.free = true;
      if (set.pattern === 'mirror') app.flipWith([c], m);
      else { M.multiplyMatrices(m, o.matrixWorld).decompose(p, r, s); app.setRotation(c, r.clone()); c.position.copy(p); c.updateMatrixWorld(); }
      made.push(c);
    }
    app.revision++;
    const say = `${made.length} cop${made.length === 1 ? 'y' : 'ies'} made`;
    if (set.join) {
      app.select(null); app.select(list[0]); [...list.slice(1), ...made].forEach((o) => { state.extra.add(o); app.highlight(o); });
      await app.combine('group'); app.dropUndo();             // copying and joining are taken back together
      app.toast(`${say} and joined into one part.`);
    } else { app.select(null); app.toast(`${say}.`); }
    bar();
  }

  /* ================================================================== slice */

  const plane = new THREE.Plane(), caps = new THREE.Group(); scene.add(caps);
  const capLook = (color) => window.sparxNext ? new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }) : new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uColor: { value: new THREE.Color(color) } }, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `uniform vec3 uColor; void main() { float d = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 11.0) - 0.5) * 11.0; gl_FragColor = vec4(mix(uColor * 0.42, uColor, smoothstep(0.4, 1.4, d)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` });
  const flatLook = (color, k = 1) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false, transparent: k < 1, opacity: k, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const thinLook = flatLook(RED), clashLook = flatLook(0xff3bd0), wallLook = flatLook(RED, 0.85), gapLine = over(new THREE.LineSegments(new THREE.BufferGeometry(), thinLine(0xffffff)));
  let cut = null;                                           // { list, ready, sign, lo, hi, touched, walls, key }
  const targets = (all = false) => { const only = !all && set.only && state.selected ? new Set([state.selected, ...state.extra]) : null; return world.children.filter((o) => rigid(o) && o.visible && (!only || only.has(o))); };
  const keyOf = (list) => list.map((o) => `${o.geometry.uuid}${o.position.toArray().map((x) => x.toFixed(3))}${o.quaternion.toArray().map((x) => x.toFixed(3))}${sizeKey(o)}`).join('|');
  const wallCache = new WeakMap();
  // Every wall of these shapes thinner than `wall` mm: { min, thin: how many shapes, found: [[shape, triangles], ...] }
  async function checkWalls(list, wall, scale = 1, stop = () => false) {
    let min = Infinity, thin = 0; const found = [], limit = wall / scale, share = Math.max(4000, Math.min(30000, 90000 / Math.max(1, list.length)));
    for (const o of list) {
      if (stop()) break;
      const key = `${limit.toFixed(4)}|${sizeKey(o)}|${Math.round(share)}`; let w = wallCache.get(o.geometry);
      if (w?.key !== key) { w = { key, ...(await thinWalls(o.geometry, o.scale, limit, share)) }; wallCache.set(o.geometry, w); await new Promise((r) => setTimeout(r)); }
      min = Math.min(min, w.min * scale); if (w.positions.length) { thin++; found.push([o, w.positions]); }
    }
    return { min, thin, found };
  }
  function unclip() {
    if (!cut) return;
    for (const m of cut.touched) { m.clippingPlanes = null; m.clipShadows = false; }
    cut.touched.clear();
  }
  function endSlice() { if (!cut) return; unclip(); cut.ready.forEach((s) => s?.free()); cut = null; renderer.localClippingEnabled = false; clearCaps(); wallMeshes.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); }); wallMeshes = []; gapLine.visible = false; label([]); app.graphics?.refresh?.(); }
  const clearCaps = () => caps.children.slice().forEach((m) => { m.removeFromParent(); m.geometry.dispose(); if (![thinLook, clashLook].includes(m.material)) m.material.dispose(); });
  let wallMeshes = [], preparing = false, again = false;
  async function startSlice() {
    if (preparing) { again = true; return; }                // another direction or wall was asked for: start over with it
    preparing = true; again = false;
    const list = targets(), keep = set.at, job = async () => {
      await loadKernel();
      endSlice();
      if (!list.length) { note('Add a solid part first'); return; }
      const box = boxOf(list), a = 'xyz'[set.cut];
      cut = { list, ready: [], key: keyOf(list), lo: box.min[a] * MM, hi: box.max[a] * MM, sign: camera.position[a] >= (box.min[a] + box.max[a]) / 2 ? 1 : -1, touched: new Set(), open: 0, axis: set.cut };
      for (const o of list) { o.updateMatrixWorld(); const s = triangles(o) < 250000 ? readySlice(o.geometry, o.matrixWorld, set.cut) : null; if (!s) cut.open++; cut.ready.push(s); if (cut.ready.length % 6 === 0) await new Promise((r) => setTimeout(r)); if (!cut) return; }
      set.at = keep != null && keep > cut.lo && keep < cut.hi ? keep : (cut.lo + cut.hi) / 2;
      drawCut();                                            // the cut shows at once, the wall check follows
    }, walls = async () => {
      if (!cut || again || !(set.wall > 0)) return;
      const mine = cut, found = await checkWalls(list, set.wall, 1, () => again || cut !== mine);
      if (cut !== mine || again) return;
      cut.walls = found;
      wallMeshes = (cut.walls?.found ?? []).map(([o, p]) => { const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), wallLook); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld); m.raycast = () => {}; m.renderOrder = 2; caps.parent.add(m); return m; });
      report();
    };
    try { await app.working('Looking inside', async () => { try { await job(); } catch (e) { trouble(e); } }); bar(); await walls(); } catch (e) { trouble(e); } finally { preparing = false; if (state.tool !== 'precise' || set.mode !== 'slice') endSlice(); else if (again) startSlice(); else bar(); }
  }
  function drawCut() {
    if (!cut) return;
    const s = cut.sign * set.flip, live = cut.list.map((o, i) => [o, cut.ready[i]]).filter(([, r]) => r), at = clamp(set.at + 0.0037, cut.lo + 0.005, cut.hi - 0.005);      // never exactly on a face
    plane.normal.copy(AXES[cut.axis]).multiplyScalar(-s); plane.constant = (s * at) / MM;
    const res = slice(live.map(([, r]) => ({ solid: r.solid })), at, set.wall), mesh = (f, look, lift) => { if (!f?.tris.length) return; const P = f.loops.flat(), g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P.flatMap((p) => onSlice(cut.axis, at + s * lift, p).map((x) => x / MM))), 3)); g.setIndex(f.tris); const m = new THREE.Mesh(g, look); m.raycast = () => {}; m.renderOrder = 1; caps.add(m); };
    clearCaps();
    res.parts.forEach((p, i) => { if (!p) return; mesh(p, capLook(app.colorOf(live[i][0]).lerp(new THREE.Color(1, 1, 1), 0.12)), 0.02); mesh(p.thin, thinLook, 0.04); });
    res.overlaps.forEach((o) => mesh(o, clashLook, 0.05));
    cut.res = res; cut.names = live.map(([o]) => o.userData.name); cut.shown = at;
    gapLine.visible = !!res.gap;
    if (res.gap) { const [a, b] = [res.gap.a, res.gap.b].map((p) => V3(...onSlice(cut.axis, at + s * 0.1, p)).divideScalar(MM)); gapLine.geometry.dispose(); gapLine.geometry = new THREE.BufferGeometry().setFromPoints([a, b]); cut.gapAt = a.clone().add(b).multiplyScalar(0.5); }
    report();
  }
  function report() {
    if (!cut?.res) return;
    const { res, names, walls } = cut, lines = !walls && set.wall > 0 ? ['Checking the walls...'] : [];
    if (walls) lines.push(walls.thin ? `<b class="bad">${walls.thin} part${walls.thin === 1 ? ' has walls' : 's have walls'} under ${set.wall} mm</b> (thinnest ${mm(walls.min)})` : `<b class="good">No wall under ${set.wall} mm</b>${Number.isFinite(walls.min) ? ` (thinnest ${mm(walls.min)})` : ''}`);
    const safe = (t) => String(t).replace(/[<>&]/g, '');
    if (res.overlaps.length) lines.push(`<b class="bad">${safe(names[res.overlaps[0].i])} and ${safe(names[res.overlaps[0].j])} overlap here</b>`);
    if (res.gap) lines.push(`Smallest gap here ${mm(res.gap.d)}: ${safe(names[res.gap.i])} to ${safe(names[res.gap.j])}`);
    if (cut.open) lines.push(`${cut.open} part${cut.open === 1 ? ' is' : 's are'} not a closed solid, so ${cut.open === 1 ? 'it has' : 'they have'} no filled cut`);
    note(lines.join(' · '), true);
    const range = panel.querySelector('[data-k="at"]'); if (range) { range.min = cut.lo; range.max = cut.hi; range.step = Math.max(0.05, +((cut.hi - cut.lo) / 400).toFixed(2)); range.value = set.at; panel.querySelector('[data-out="at"]').textContent = mm(set.at - cut.lo); }
  }
  let due = 0, checked = 0;
  function frameSlice(now) {
    renderer.localClippingEnabled = true;
    const fresh = new Set(), add = (m) => { fresh.add(m); if (m.clippingPlanes?.[0] !== plane) { m.clippingPlanes = [plane]; m.clipShadows = true; cut.touched.add(m); } };
    for (const o of cut.list) if (o.parent === world) o.traverse((c) => { if (c.material) [c.material].flat().forEach(add); });
    wallMeshes.forEach((m) => add(m.material));
    const picks = scene.getObjectByName('pickEdges'); if (picks) add(picks.material);
    if (now - checked > 300 && !preparing) {                 // something moved, or Undo brought other shapes back
      checked = now;
      const list = targets();
      if (list.length !== cut.list.length || keyOf(list) !== cut.key) startSlice();
    }
    label(cut.res?.gap && cut.gapAt ? [[cut.gapAt, `Gap ${mm(cut.res.gap.d)}`]] : []);
  }

  /* ==================================================================== bar */

  const panel = document.createElement('div');
  panel.className = 'options precise'; panel.dataset.for = 'precise'; panel.hidden = true; $('#toolOptions').append(panel);
  const seg = (key, options, value) => `<div class="choice-row" role="group">${options.map(([v, t, tip = '']) => `<button type="button" class="choice${String(v) === String(value) ? ' active' : ''}" data-set="${key}" data-v="${v}" aria-pressed="${String(v) === String(value)}"${tip ? ` data-tip="${tip}"` : ''}>${t}</button>`).join('')}</div>`;
  const num = (key, text, value, min, max, step = 0.5) => `<label>${text}<input type="number" data-k="${key}" value="${+(+value).toFixed(2)}" min="${min}" max="${max}" step="${step}"></label>`;
  const check = (key, text, on) => `<label class="check"><input type="checkbox" data-k="${key}"${on ? ' checked' : ''}>${text}</label>`;
  const note = (t, html = false) => { const n = panel.querySelector('.px-note'); if (n) { if (html) n.innerHTML = t; else n.textContent = t; n.hidden = !t; } };
  function bar() {
    const axes = XYZ.map((x, i) => [i, x]), body = {
      sketch: () => {
        const d = sk?.data;
        return `${seg('shape', [['rect', 'Rectangle'], ['circle', 'Circle'], ['poly', 'Polygon']], set.shape)}${!sk ? '<p>Click a flat face to start.</p>' : !d ? `<p>${set.shape === 'poly' ? 'Click each corner. Enter or the first corner closes it.' : set.shape === 'rect' ? 'Drag from corner to corner.' : 'Drag from the middle outward.'}</p>` : `${d.shape === 'rect' ? num('w', 'Width', d.w, 0.2, 2000) + num('d', 'Height', d.d, 0.2, 2000) : d.shape === 'circle' ? num('dia', 'Diameter', d.dia, 0.2, 2000) : ''}${num('deep', 'Distance', set.deep ?? 5, 0.2, 2000)}<button type="button" class="btn" data-do="boss"><span>Extrude Boss</span></button><button type="button" class="btn" data-do="pocket"><span>Cut Pocket</span></button><button type="button" class="btn" data-do="through"><span>Cut Through</span></button>`}`;
      },
      edges: () => '<p>Click a sharp edge to round or angle it. Shift+click adds more edges.</p>',
      pattern: () => {
        const list = picked(), steps = list.length === 1 ? repeatable(list[0]) : [];
        if (last && list[0]?.userData.id === last.obj && steps.some((f) => f.id === last.id)) { set.what = last.id; last = null; }
        if (!steps.some((f) => f.id === set.what)) set.what = 'part';
        const step = set.what !== 'part';
        return `${seg('pattern', [['mirror', 'Mirror'], ['row', 'Row'], ['ring', 'Ring']], set.pattern)}${step && set.pattern === 'ring' ? '' : seg('axis', axes, set.axis)}${steps.length ? `<label>Copy<select data-k="what"><option value="part">Whole part</option>${steps.map((f) => `<option value="${f.id}"${f.id === set.what ? ' selected' : ''}>${f.name.replace(/[<>&"]/g, '')}</option>`).join('')}</select></label>` : ''}${set.pattern === 'mirror' ? '' : num('count', 'How many', set.count, 2, 60, 1)}${set.pattern === 'row' ? num('gap', 'Spacing mm', set.gap, -2000, 2000) : ''}${set.pattern === 'ring' && !step ? num('radius', 'Radius mm', set.radius, 1, 2000) : ''}${set.pattern === 'mirror' && !step ? num('space', 'Gap mm', set.space, 0, 2000) + check('other', 'Other side', set.other) : ''}${step ? '' : check('join', 'Join into one', set.join)}<button type="button" class="btn primary" data-do="apply"><span>Apply</span></button>`;
      },
      slice: () => `${seg('cut', axes, set.cut)}<label class="wide">Cut at <output data-out="at"></output><input type="range" data-k="at" min="0" max="1" step="0.1" aria-label="Where the cut is"></label><button type="button" class="btn" data-do="flip"><span>Other Side</span></button>${num('wall', 'Thin under mm', set.wall, 0, 20, 0.1)}${check('only', 'Only picked', set.only)}`,
    };
    panel.innerHTML = `${seg('mode', [['sketch', 'Sketch', 'Draw on a face, then pull it out or cut it in.'], ['edges', 'Edges', 'Round or angle a sharp edge.'], ['pattern', 'Pattern', 'Mirror, row or ring.'], ['slice', 'Slice', 'Look inside, and find walls too thin to print.']], set.mode)}<div class="group settings">${body[set.mode]()}</div><p class="px-note" role="status" hidden></p>`;
    if (set.mode === 'slice') report();
    shownPattern = set.mode === 'pattern' ? '' : shownPattern;
    if (state.tool === 'precise') $('#hint').textContent = HINTS[set.mode];
  }
  function mode(m) { if (m === set.mode && active) return; leave(); set.mode = m; if (state.tool !== 'precise') app.setTool('precise'); active = true; if (m === 'slice') { set.at = null; startSlice(); } bar(); }
  let active = false;
  function leave() { dropSketch(); dropEdges(); dropPattern(); endSlice(); hoverTube.visible = false; faceGlow.visible = false; hoverFace = hoverEdge = null; canvas.style.cursor = ''; }
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set], [data-do]'); if (!b) return; b.blur();
    const { set: k, v, do: d } = b.dataset;
    if (k === 'mode') mode(v);
    else if (k === 'shape') { set.shape = v; if (sk) { sk.data = null; sk.points = []; sk.live = null; } bar(); } else if (k === 'pattern') { set.pattern = v; bar(); } else if (k === 'axis') { set.axis = +v; bar(); } else if (k === 'cut') { set.cut = +v; set.at = null; set.flip = 1; bar(); startSlice(); } else if (d === 'flip') { set.flip *= -1; drawCut(); } else if (d === 'apply') applyPattern();
    else if (d) { const deep = +panel.querySelector('[data-k="deep"]').value || 5; set.deep = deep; finishSketch(d === 'pocket' ? -deep : deep, d === 'through'); }
  });
  const change = (e) => {
    const el = e.target, k = el.dataset.k; if (!k) return;
    if (k === 'at') { set.at = +el.value; panel.querySelector('[data-out="at"]').textContent = mm(set.at - (cut?.lo ?? 0)); cancelAnimationFrame(due); due = requestAnimationFrame(drawCut); return; }
    if (el.type === 'checkbox') { set[k] = el.checked; if (k === 'only') startSlice(); return; }
    if (k === 'what') { set.what = el.value; bar(); return; }
    if (el.value === '' || !Number.isFinite(+el.value)) return;
    const v = clamp(+el.value, +el.min, +el.max);
    if (sk?.data && ['w', 'd', 'dia'].includes(k)) { sk.data[k] = v; return; }
    if (k === 'deep') { set.deep = v; return; }
    if (k === 'wall') { if (e.type === 'change') { set.wall = v; startSlice(); } return; }
    set[k] = k === 'count' ? Math.round(v) : v;
  };
  panel.addEventListener('input', change); panel.addEventListener('change', change);

  app.pointerTools.precise = {
    hint: () => HINTS[set.mode],
    down(event) {
      if (set.mode === 'sketch') return sketchDown(event);
      if (set.mode === 'edges') return edgeDown(event);
      if (set.mode === 'pattern') { const hit = app.pick(event); if (!hit) return null; const was = [event.clientX, event.clientY]; return { type: 'custom', move() {}, up(e, no) { if (no || Math.hypot(e.clientX - was[0], e.clientY - was[1]) > 5) return; if (event.shiftKey || state.multi) { const all = new Set([state.selected, ...state.extra]); if (state.selected && !all.has(hit.object)) { state.extra.add(hit.object); app.highlight(hit.object); app.refreshInspector(); } } else app.select(hit.object); bar(); } }; }
      return null;
    },
  };
  let hovered = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (state.tool !== 'precise' || e.buttons || app.gestureType() || state.busy) return;
    if (sk && set.shape === 'poly' && sk.points.length && !sk.data) sk.live = onFace(e, true);
    if (performance.now() - hovered < 30) return; hovered = performance.now();
    if (set.mode === 'sketch') {
      if (sk) { canvas.style.cursor = sk.data && onArrow(e) ? 'grab' : 'crosshair'; return; }
      const u = under(e); if (u && !u.no && !u.part && triangles(u.obj) < 15000) partOf(u.obj).catch(() => {});      // ready by the time it is clicked
      const f = u?.part ? faceUnder(u.part, u.point, raycaster.ray.direction) : null; glow(u?.part, f && !f.region.round ? f.region.tris : null); canvas.style.cursor = f && !f.region.round ? 'crosshair' : 'default';
    } else if (set.mode === 'edges') {
      const obj = pv?.part.obj ?? shapeNear(e, 9), part = eg?.part.obj === obj ? eg.part : obj && rigid(obj) ? have(obj) : null;
      if (obj && rigid(obj) && !part && triangles(obj) < 15000) partOf(obj).catch(() => {});
      hoverEdge = part ? edgeAt(e, part, 10) : null; if (hoverEdge) hoverEdge.part = part; canvas.style.cursor = hoverEdge ? 'pointer' : 'default';
    }
  });

  window.addEventListener('keydown', (e) => {
    const typing = e.target.matches?.('input:not([type="range"]):not([type="checkbox"]), textarea, select'), mine = state.tool === 'precise' || eg;
    if (!mine || [...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Escape') { if (typing) e.target.blur(); if (sk?.points.length) { sk.points = []; sk.live = null; } else if (sk?.data) { sk.data = null; sk.d = 0; hidePreview(); } else if (sk) dropSketch(); else if (eg) dropEdges(); else if (state.tool === 'precise') app.setTool('move'); bar(); stop(); return; }
    if (typing) return;
    if (e.key === 'Enter' && set.mode === 'sketch' && sk?.points.length) { closePolygon(); stop(); } else if (e.key === 'Enter' && eg) { applyEdges(); stop(); } else if (e.key === 'Backspace' && sk?.points.length) { sk.points.pop(); stop(); } else if ((e.key === 'Delete' || e.key === 'Backspace') && (sk || eg)) stop();
  }, true);

  app.frameHooks.push(() => {
    if (state.tool !== 'precise') { if (active) { active = false; leave(); } if (!eg) return; } else if (!active) { active = true; if (set.mode === 'slice') startSlice(); bar(); }
    if (app.walking || state.presenting) { leave(); return; }
    if (sk && (sk.part.obj.parent !== world || sk.part.obj.geometry !== sk.geo)) { dropSketch(); bar(); }
    if (eg && (eg.part.obj.parent !== world || eg.part.obj.geometry !== eg.geo)) dropEdges();
    if (sk) { aimPart(sk.part, sk.part.obj); drawSketch(); } else if (set.mode !== 'slice') label([]);
    if (state.tool === 'precise' && set.mode === 'edges' || eg) drawTube(hoverTube, hoverEdge && have(hoverEdge.part.obj) ? segsOf(hoverEdge.part, hoverEdge.run) : []);
    if (eg) {
      drawTube(pickTube, eg.picks.flatMap((p) => segsOf(eg.part, p.run))); pickTube.material.opacity = pv ? 0.35 : 1;
      const p = eg.picks.at(-1), s = screen(toWorld(eg.part, edgeRef(p.run, p.i).p)), box = $('#stage').getBoundingClientRect(), w = pill.offsetWidth / 2 + 8;
      pill.style.left = `${clamp(s.x - box.left, w, box.width - w)}px`; pill.style.top = `${clamp(s.y - box.top - 64, 92, box.height - 190)}px`;
    }
    if (state.tool === 'precise' && set.mode === 'pattern' && !state.busy && shownPattern !== 'busy') drawPattern();
    if (cut?.res) frameSlice(performance.now());
  });
  let shownFor = null;
  app.refreshHooks.push(() => { const id = [state.selected, ...state.extra].map((o) => o?.userData.id).join(); if (state.tool === 'precise' && set.mode === 'pattern' && id !== shownFor) { shownFor = id; bar(); } });
  app.closers.push(() => dropEdges());

  bar();
  const start = (m) => () => { app.setTool('precise'); active = false; set.mode = m; if (m === 'slice') set.at = null; };
  app.commands?.push({ name: 'Precision: sketch on a face, extrude or cut', run: start('sketch') }, { name: 'Precision: round or angle an edge', run: start('edges') }, { name: 'Precision: mirror, row or ring', run: start('pattern') }, { name: 'Precision: slice and look inside', run: start('slice') }, { name: 'Precision: find walls too thin to print', run: start('slice') });
  app.precision = { mode, set, checkWalls, targets, get sketch() { return sk; }, get edges() { return eg; }, get cut() { return cut; }, get preview() { return pv; }, applyPattern, partOf, pickEdge, applyEdges, openSlice: start('slice') };
}
