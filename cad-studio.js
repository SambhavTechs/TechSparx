// The Part Workshop: real, editable engineering parts.
//
//   Faces      hover to light one up, click to pick it, drag to pull it out or push it in. The number that
//              made the face changes, so the part stays exact and everything standing on it follows.
//   Add        blocks, rounds, pockets, holes, corner holes, hollows, ribs and labels on the picked face
//   Steps      every step stays in a list: change its numbers, switch it off, colour it, or delete it
//   Machines   parts can turn or slide together: rack lifts, gear trains, cranks
//   Files      open STEP, STL, 3MF, OBJ and GLB, and save 3MF with every part kept separate (cad-files.js)
//
// Any other closed shape can be opened here too: it becomes the first step of a new part.

import * as THREE from 'three';
import { SHAPES, MM, build, crispLines, framesOf, faceRegion, regionLoops, roleAt, pullFace, fromGeometry, loadKernel } from './cad-kernel.js';
import { initCadFiles } from './cad-files.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp } = THREE.MathUtils;
const ORANGE = '#e8762c', TEAL = '#1f7a80', BONE = '#d9d5ca', SLATE = '#2f4a55', STEEL = '#b9bec6';
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
let serial = 0;
const newId = () => `s${Date.now().toString(36)}${(serial++).toString(36)}`;
const step = (name, shape, op, more) => ({ id: newId(), name, shape, op, h: 10, ...more });

/* ============================================================ ready parts */

const on = (f, role = 'top') => ({ f: f.id, role });
const part = (name, color, ...feats) => ({ name, cad: { v: 1, color, feats } });
const STARTERS = {
  plate: ['Mounting Plate', 'A plate with rounded corners and four screw holes.', () => { const b = step('Plate', 'rect', 'add', { w: 40, d: 30, h: 4, r: 4, edge: 0.6 }); return part('Mounting Plate', BONE, b, step('Screw holes', 'circle', 'cut', { dia: 3.4, h: 4, through: true, on: on(b), x: 15, y: 10, count: 4, pattern: 'corners' })); }],
  block: ['Block', 'A plain block to pull into shape.', () => part('Block', ORANGE, step('Block', 'rect', 'add', { w: 24, d: 24, h: 16, r: 0 }))],
  shaft: ['Round Bar', 'A round bar or disc.', () => part('Round Bar', STEEL, step('Bar', 'circle', 'add', { dia: 12, h: 30, edge: 0.6, edgeStyle: 'chamfer' }))],
  gear: ['Editable Gear', 'A gear with real involute teeth, a hub and a bore. Change the teeth and tooth size.', () => { const g = step('Gear', 'gear', 'add', { m: 1, teeth: 24, h: 6 }), hub = step('Hub', 'circle', 'add', { dia: 10, h: 3, on: on(g) }); return part('Editable Gear', ORANGE, g, hub, step('Bore', 'circle', 'cut', { dia: 4, h: 5, through: true, on: on(hub) })); }],
  rack: ['Gear Rack', 'A straight bar of teeth that a gear of the same tooth size drives.', () => part('Gear Rack', ORANGE, step('Rack', 'rack', 'add', { m: 1, teeth: 14, d: 5, h: 6 }))],
  box: ['Hollow Box', 'A case with even walls and an open top. Change the wall in one number.', () => { const b = step('Case', 'rect', 'add', { w: 44, d: 30, h: 18, r: 5, edge: 1 }); return part('Hollow Box', TEAL, b, step('Hollow', 'rect', 'cut', { fit: 2, w: 40, d: 26, h: 16, on: on(b) })); }],
  bracket: ['Angle Bracket', 'An L bracket with ribs and screw holes.', () => {
    const b = step('Foot', 'rect', 'add', { w: 36, d: 24, h: 4, r: 2 }), w = step('Wall', 'rect', 'add', { w: 4, d: 24, h: 26, on: on(b), x: -16 });
    return part('Angle Bracket', SLATE, b, w, step('Ribs', 'gusset', 'add', { w: 20, d: 3, h: 20, on: on(b), x: -4, y: -9, count: 2, pattern: 'down', gap: 18 }), step('Foot holes', 'circle', 'cut', { dia: 4, h: 4, through: true, on: on(b), x: 10, y: -6, count: 2, pattern: 'down', gap: 12 }), step('Wall holes', 'circle', 'cut', { dia: 4, h: 4, on: on(w, '-u'), y: 4, x: -6, count: 2, pattern: 'row', gap: 12 }));
  }],
};

// The rack lift: turn the crank and a two-stage gear train raises the table. Sizes in mm, k scales the whole thing.
function rackLift(k = 0.5) {
  const s = (o) => { for (const key of ['w', 'd', 'h', 'r', 'dia', 'x', 'y', 'z', 'm', 'gap', 'size', 'edge', 'fit']) if (typeof o[key] === 'number') o[key] = +(o[key] * k).toFixed(3); return o; };
  const st = (name, shape, op, more) => step(name, shape, op, s({ h: 10, ...more }));
  const FRONT = new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), Math.PI / 2);                   // a part's up becomes toward you
  const RACK = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, 1, 0), V3(0, 0, -1), V3(-1, 0, 0)));
  const turned = (deg) => FRONT.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), THREE.MathUtils.degToRad(deg)));
  const base = st('Base plate', 'rect', 'add', { w: 150, d: 100, h: 8, r: 12, edge: 1.2 });
  const tower = st('Back wall', 'rect', 'add', { w: 90, d: 8, h: 80, r: 0 }), rail = st('Rail', 'rect', 'add', { w: 9, d: 23, h: 80 });
  const pinion = st('Small gear', 'gear', 'add', { m: 2, teeth: 14, h: 13 }), big = st('Big gear', 'gear', 'add', { m: 2, teeth: 28, h: 8, on: on(pinion) });
  const drive = st('Drive gear', 'gear', 'add', { m: 2, teeth: 12, h: 8 }), arm = st('Arm', 'slot', 'add', { w: 42, d: 13, h: 6, x: 15 }), table = st('Table', 'rect', 'add', { w: 110, d: 90, h: 5, r: 10, edge: 1 });
  const knob = st('Knob', 'circle', 'add', { dia: 13, h: 24, on: on(arm), x: 15, edge: 1.5, color: ORANGE }), slide = 14 * (12 / 28) * (Math.PI / 180) * k;
  const row = (p, at, q, move) => ({ ...p, at: at.map((x) => x * k), q, move: move && { ...move, min: 0, max: 360 } });
  return [
    row(part('Lift Base', BONE, base, st('Screw holes', 'circle', 'cut', { dia: 6, h: 8, through: true, on: on(base), x: 66, y: 41, count: 4, pattern: 'corners' }), st('Weight saver', 'rect', 'cut', { w: 100, d: 60, h: 4, r: 6, on: on(base, 'bottom'), x: 10 })), [22, 0, 0]),
    row(part('Lift Tower', BONE, tower, st('Axle holes', 'circle', 'cut', { dia: 8.6, h: 8, through: true, on: on(tower, '-v'), x: -8, y: 7, count: 2, pattern: 'row', gap: 40 })), [22, 8, -16]),
    row(part('Ruler Rail', BONE, rail, st('Marks', 'rect', 'cut', { w: 4, d: 0.8, h: 0.6, on: on(rail, '-v'), x: 2, y: -35, count: 15, pattern: 'down', gap: 5 }), st('One', 'text', 'cut', { text: '1', size: 6, h: 0.6, on: on(rail, '-v'), x: -2.4, y: -10 }), st('Two', 'text', 'cut', { text: '2', size: 6, h: 0.6, on: on(rail, '-v'), x: -2.4, y: 15 })), [-15.4, 8, -0.5]),
    row(part('Lift Rack', ORANGE, st('Rack', 'rack', 'add', { m: 2, teeth: 14, d: 7.5, h: 10 })), [0, 55, 5], RACK, { kind: 'slide', axis: [1, 0, 0], rate: slide }),
    row(part('Lift Table', TEAL, table, st('Ribs', 'rect', 'add', { w: 104, d: 4, h: 6, on: on(table, 'bottom'), turn: 38 }), st('Ribs, other way', 'rect', 'add', { w: 104, d: 4, h: 6, on: on(table, 'bottom'), turn: -38 }), st('Rack socket', 'rect', 'add', { w: 18, d: 16, h: 6, on: on(table, 'bottom'), x: -22 })), [16, 105, 0], null, { kind: 'slide', axis: [0, 1, 0], rate: slide }),
    row(part('Compound Gear', ORANGE, pinion, big, st('Bore', 'circle', 'cut', { dia: 8.4, h: 8, through: true, on: on(big) })), [14, 55, -6], FRONT, { kind: 'turn', axis: [0, 1, 0], rate: -12 / 28 }),
    row(part('Axle', STEEL, st('Axle', 'circle', 'add', { dia: 8, h: 42, edge: 1, edgeStyle: 'chamfer' }), ), [14, 55, -22], FRONT),
    row(part('Drive Gear', ORANGE, drive, st('Front shaft', 'circle', 'add', { dia: 9, h: 22, on: on(drive) }), st('Back shaft', 'circle', 'add', { dia: 8, h: 29, on: on(drive, 'bottom') })), [54, 55, 7], turned(15), { kind: 'turn', axis: [0, 1, 0], rate: 1 }),
    row(part('Crank', SLATE, arm, knob, st('Shaft hole', 'circle', 'cut', { dia: 9.2, h: 6, through: true, on: on(arm), x: -15 })), [54, 55, 30], turned(-35), { kind: 'turn', axis: [0, 1, 0], rate: 1 }),
  ];
}
// Three meshing gears on a plate.
function gearTrain() {
  const FRONT = new THREE.Quaternion(), gear = (name, z, color, x, d, rate, phase = 0) => { const g = step('Gear', 'gear', 'add', { m: 1, teeth: z, h: 6 }), hub = step('Hub', 'circle', 'add', { dia: 8, h: 3, on: on(g) }), mark = step('Mark', 'circle', 'cut', { dia: 2, h: 1.5, on: on(g), x: z / 2 - 3.2 }); return { ...part(name, color, g, hub, mark, step('Bore', 'circle', 'cut', { dia: 4.3, h: 6, through: true, on: on(hub) })), at: [x, 4.5, d], q: FRONT.clone().setFromAxisAngle(V3(0, 1, 0), THREE.MathUtils.degToRad(phase)), move: { kind: 'turn', axis: [0, 1, 0], rate } }; };
  const b = step('Plate', 'rect', 'add', { w: 74, d: 40, h: 4, r: 5, edge: 0.6 }), pin = step('Pins', 'circle', 'add', { dia: 4, h: 11, on: on(b), x: -24, y: 0 });
  return [{ ...part('Gear Plate', BONE, b, pin, step('Middle pin', 'circle', 'add', { dia: 4, h: 11, on: on(b), x: -6 }), step('End pin', 'circle', 'add', { dia: 4, h: 11, on: on(b), x: 20 })), at: [0, 0, 0] },
    gear('Drive Gear', 12, ORANGE, -24, 0, 1), gear('Idler Gear', 24, TEAL, -6, 0, -0.5, 7.5), gear('Output Gear', 28, SLATE, 20, 0, 12 / 28)];
}
const ASSEMBLIES = {
  lift: ['Rack Lift Machine', 'Nine separate parts: turn the crank and the gears raise the table. Every part can be edited.', rackLift],
  train: ['Gear Train', 'Three meshing gears on a plate. Press Run to watch the speeds change.', gearTrain],
};

/* ================================================================== start */

export function initCadStudio(app) {
  const { $, state, world, scene, camera, renderer } = app;
  const metas = new WeakMap();                              // geometry -> what the kernel knows about it
  const isCad = (o) => !!o?.userData.cad && o.geometry?.attributes.position.count === o.userData.cad.n;

  /* ----------------------------------------------------- making and changing */

  const centre = (o) => V3().fromArray(o.userData.cad.center);
  function install(obj, cad, r) {
    const shift = V3(...r.meta.center);
    if (obj.userData.cad) obj.position.add(shift.clone().sub(centre(obj)).multiply(obj.scale).applyQuaternion(obj.quaternion));
    metas.set(r.geometry, r);
    app.replaceGeometry(obj, r.geometry);
    obj.userData.cad = { ...cad, center: r.meta.center, n: r.geometry.attributes.position.count };
    obj.userData.param = null; obj.userData.jiggle = null; obj.userData.home = undefined;
    obj.updateMatrixWorld();
  }
  async function known(obj) {                               // after opening a file the kernel has to look at the part once more
    const have = metas.get(obj.geometry);
    if (have) return have;
    const cad = structuredClone(obj.userData.cad), r = await build(cad);
    install(obj, cad, r);
    return r;
  }
  // Any closed shape worked out as a part, without touching the shape yet: precision-tools.js draws on it first.
  async function asPart(obj) {
    app.atRest?.(obj);
    const stretched = isCad(obj) && Math.abs(obj.scale.x - 1) + Math.abs(obj.scale.y - 1) + Math.abs(obj.scale.z - 1) > 1e-3;
    if (isCad(obj) && !stretched) { const { center: _, n: __, ...cad } = structuredClone(obj.userData.cad); return { obj, cad, r: await known(obj), fresh: false }; }
    await loadKernel();
    const size = app.currentSize(obj), plain = !obj.userData.cad && { Box: 'rect', Cylinder: 'circle' }[obj.userData.name], intact = obj.userData.name === 'Box' ? obj.geometry.attributes.position.count <= 36 : Math.abs(size.x - size.z) < 1e-3 && obj.geometry.attributes.position.count < 1200;
    const f = plain && intact && !obj.userData.gaps?.length ? step(obj.userData.name, plain, 'add', { h: +(size.y * MM).toFixed(2), z: -(size.y * MM) / 2, ...(plain === 'rect' ? { w: +(size.x * MM).toFixed(2), d: +(size.z * MM).toFixed(2), r: 0 } : { dia: +(size.x * MM).toFixed(2) }) }) : step(obj.userData.name, 'mesh', 'add', { mesh: await fromGeometry(obj.geometry, obj.scale) });
    const cad = { v: 1, color: `#${app.colorOf(obj).getHexString()}`, feats: [f] };
    return { obj, cad, r: await build(cad), fresh: true };
  }
  // Puts a worked-out part in the shape's place. It stays exactly where it was.
  function putPart({ obj, cad, r, fresh }) {
    if (!fresh) { install(obj, cad, r); return; }
    obj.scale.set(1, 1, 1);
    delete obj.userData.cad;
    obj.userData.part = null; obj.userData.mods = undefined; obj.parts = null;
    install(obj, cad, r);
    obj.position.add(V3(...r.meta.center).applyQuaternion(obj.quaternion));
    app.applyLook(obj); obj.updateMatrixWorld();
  }
  async function addPart(p, extra = {}) {
    const cad = structuredClone(p.cad), r = await build(cad), obj = app.addObject(r.geometry, p.name, { free: true, ...extra });
    metas.set(r.geometry, r);
    obj.userData.cad = { ...cad, center: r.meta.center, n: r.geometry.attributes.position.count, ...(p.move ? { move: { ...p.move, at: 0 } } : {}) };
    app.applyLook(obj);
    if (p.at) { obj.quaternion.copy(p.q ?? new THREE.Quaternion()); app.setRotation(obj, obj.quaternion.clone()); obj.position.fromArray(p.at).divideScalar(MM).add(V3(...r.meta.center).applyQuaternion(obj.quaternion)); }
    obj.updateMatrixWorld();
    return obj;
  }
  const busy = (label, job) => app.working(label, async () => { try { await job(); } catch (e) { console.warn(e); app.toast(/fetch|import|network|load/i.test(e.message) ? 'The part kernel could not be downloaded. Check the internet connection and try again.' : e.message); } });

  // A free patch of floor for a whole group, moved together.
  function settleGroup(list) {
    const box = new THREE.Box3(), others = world.children.filter((o) => !list.includes(o)).map((o) => app.worldBox(o));
    list.forEach((o) => box.union(app.worldBox(o)));
    const size = box.getSize(V3()), mid = box.getCenter(V3());
    let to = V3();
    search: for (let ring = 0; ring < 10; ring++) for (let s = 0; s < (ring ? ring * 8 : 1); s++) {
      const a = (s / Math.max(1, ring * 8)) * Math.PI * 2 + Math.PI / 2, p = V3(Math.cos(a) * ring * 1.6, size.y / 2, Math.sin(a) * ring * 1.6), t = new THREE.Box3().setFromCenterAndSize(p, size).expandByScalar(0.1);
      if (!others.some((b) => b.intersectsBox(t))) { to = p; break search; }
    }
    const by = V3(to.x - mid.x, -box.min.y, to.z - mid.z);
    list.forEach((o) => { o.position.add(by); o.updateMatrixWorld(); });
    return box.translate(by);
  }
  function showAll(box) {                                   // step back until the whole thing fits the view
    if (app.walking) return;
    const size = box.getSize(V3()).length(), look = camera.position.clone().sub(app.controls.target);
    app.controls.target.copy(box.getCenter(V3()));
    camera.position.copy(app.controls.target).add(look.setLength(Math.max(look.length(), size * 1.5)));
  }
  // Looks at one part, a little to the right so the panel never covers it.
  function frameBeside(obj) {
    const box = app.worldBox(obj), size = Math.max(0.5, box.getSize(V3()).length()), look = camera.position.clone().sub(app.controls.target), wide = renderer.domElement.clientWidth || 1;
    const far = clamp(look.length(), size * 1.3, size * 2.4), tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    const r = panel.getBoundingClientRect(), view = renderer.domElement.getBoundingClientRect(), right = r.left + r.width / 2 > view.left + wide / 2, share = wide > 640 ? (right ? -300 : 300) / wide : 0, side = V3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(-far * tan * share);
    app.controls.target.copy(box.getCenter(V3())).add(side);
    camera.position.copy(app.controls.target).add(look.setLength(far));
    app.controls.update();
  }
  const spawnPart = (id) => busy('Making the part', async () => { const p = STARTERS[id][2](); await loadKernel(); app.pushUndo(); const o = await addPart(p); o.position.set(0, 0, 0); settleGroup([o]); app.select(o); app.toast(`Added ${p.name}. Press Edit Part to pull its faces.`); });
  const spawnAssembly = (id) => busy('Assembling', async () => {
    const list = ASSEMBLIES[id][2](), g = newId(), made = [];
    await loadKernel();
    app.pushUndo();
    for (const p of list) made.push(await addPart(p.move ? { ...p, move: { ...p.move, g } } : { ...p, move: { g, kind: 'fixed' } }, { link: g }));
    showAll(settleGroup(made));
    app.select(made[0]);
    app.toast(`Added ${ASSEMBLIES[id][0]}. Press Run in the panel on the right to move it.`);
  });

  /* ------------------------------------------------------------ crisp edges */

  const ink = new THREE.LineBasicMaterial({ color: 0x11161c, transparent: true, opacity: 0.85 });
  const outlines = new WeakMap(), drawn = new Map();        // geometry -> edge lines; object -> its line drawing
  let edgesOn = localStorage.getItem('techsparx.cadEdges') !== 'off';
  const crisp = (o) => isCad(o) || o.userData.crisp === o.geometry?.attributes.position.count;      // a mirrored part keeps its lines
  function drawEdges() {
    for (const [o, l] of drawn) if (o.parent !== world || l.userData.of !== o.geometry || !edgesOn || !crisp(o)) { l.removeFromParent(); drawn.delete(o); }
    if (!edgesOn) return;
    for (const o of world.children) {
      if (drawn.has(o) || !crisp(o)) continue;
      let g = outlines.get(o.geometry);
      if (!g) { g = crispLines(o.geometry); outlines.set(o.geometry, g); const src = o.geometry; src.addEventListener('dispose', function gone() { src.removeEventListener('dispose', gone); g.dispose(); outlines.delete(src); }); }
      const l = new THREE.LineSegments(g, ink);
      l.raycast = () => {}; l.userData = { of: o.geometry }; l.renderOrder = 1;
      o.add(l); drawn.set(o, l);
    }
  }

  /* =============================================================== machines */

  const groupOf = (o) => (isCad(o) && o.userData.cad.move?.g ? world.children.filter((x) => isCad(x) && x.userData.cad.move?.g === o.userData.cad.move.g) : []);
  const spinQ = new THREE.Quaternion();
  function driveTo(list, angle) {
    for (const o of list) {
      const m = o.userData.cad.move, d = angle - (m.at ?? 0);
      m.at = angle;
      if (!d || !m.rate || m.kind === 'fixed') continue;
      const axis = V3(...m.axis);
      if (m.kind === 'slide') o.position.add(axis.applyQuaternion(o.quaternion).multiplyScalar((d * m.rate) / MM));
      else {
        const pivot = centre(o).multiply(o.scale).negate();                    // turn about the part's own zero, not its middle
        const before = pivot.clone().applyQuaternion(o.quaternion);
        app.setRotation(o, o.quaternion.clone().multiply(spinQ.setFromAxisAngle(axis, THREE.MathUtils.degToRad(d * m.rate))));
        o.position.add(before).sub(pivot.applyQuaternion(o.quaternion));
      }
      o.updateMatrixWorld();
    }
  }
  const limits = (list) => ({ min: Math.max(-7200, ...list.map((o) => o.userData.cad.move.min ?? -7200)), max: Math.min(7200, ...list.map((o) => o.userData.cad.move.max ?? 7200)) });
  let running = null;
  function run(list) {
    if (running) { running = null; app.revision++; showMachine(); return; }
    if (!list.length) return;
    app.pushUndo();
    running = { ids: list.map((o) => o.userData.id), angle: list[0].userData.cad.move.at ?? 0, way: 1 };
    showMachine();
  }
  const machine = el('div', 'cad-machine');
  machine.hidden = true;
  machine.innerHTML = `<h3>Part Workshop</h3><button type="button" class="btn wide accent" data-cad="open"><span>Edit Part</span></button>
    <div class="cad-run"><label>Machine <output></output><input type="range" step="1" aria-label="Turn the machine"></label><button type="button" class="btn" data-cad="run">Run</button></div>`;
  $('#picked').prepend(machine);
  const slider = machine.querySelector('input');
  function showMachine() {
    const o = state.selected, list = groupOf(o), can = o && !o.userData.person && !o.userData.hole;
    machine.hidden = !can;
    if (!can) return;
    machine.querySelector('[data-cad="open"] span').textContent = isCad(o) ? 'Edit Part' : 'Make Editable Part';
    const moves = list.some((x) => x.userData.cad.move.kind !== 'fixed');
    machine.querySelector('.cad-run').hidden = !moves;
    if (!moves) return;
    const l = limits(list), at = list[0].userData.cad.move.at ?? 0;
    slider.min = Math.max(l.min, -720); slider.max = Math.min(l.max, 720);
    if (document.activeElement !== slider) slider.value = at;
    machine.querySelector('output').textContent = `${Math.round(at)}°`;
    machine.querySelector('[data-cad="run"]').textContent = running ? 'Stop' : 'Run';
  }
  machine.addEventListener('click', (e) => { const b = e.target.closest('[data-cad]'); if (!b) return; b.blur(); if (b.dataset.cad === 'open') enter(state.selected); else run(groupOf(state.selected)); });
  let sliding = false;
  slider.addEventListener('input', () => { const list = groupOf(state.selected); if (!list.length) return; if (!sliding) { app.pushUndo(); sliding = true; } running = null; driveTo(list, +slider.value); showMachine(); });
  slider.addEventListener('change', () => { sliding = false; app.revision++; slider.blur(); });
  app.refreshHooks.push(showMachine);

  /* ============================================================ edit session */

  let ed = null, seq = 0;                                   // { obj, info, sel, step, hover }
  const lit = (color, opacity) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide, toneMapped: false })); m.matrixAutoUpdate = false; m.raycast = () => {}; m.visible = false; m.renderOrder = 3; scene.add(m); app.overlays.push(m); return m; };
  const hoverMesh = lit(0x3ee6ff, 0.28), pickMesh = lit(0x3ee6ff, 0.5), stepMesh = lit(0xffb03a, 0.32);
  const arrow = new THREE.ArrowHelper(V3(0, 1, 0), V3(), 1, 0x3ee6ff, 0.35, 0.2);
  arrow.visible = false; arrow.traverse((o) => { o.raycast = () => {}; if (o.material) { o.material.depthTest = false; o.material.toneMapped = false; o.material.transparent = true; } o.renderOrder = 4; });
  scene.add(arrow); app.overlays.push(arrow);
  app.hiddenInPictures.push(() => [hoverMesh, pickMesh, stepMesh, arrow]);
  function light(mesh, list) {
    mesh.visible = !!list?.length && !!ed;
    if (!mesh.visible) return;
    const src = ed.obj.geometry.attributes.position.array, out = new Float32Array(list.length * 9);
    list.forEach((t, i) => out.set(src.subarray(t * 9, t * 9 + 9), i * 9));
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3));
    mesh.matrix.copy(ed.obj.matrixWorld); mesh.matrixWorldNeedsUpdate = true;
  }

  const tag = el('div', 'cad-tag'); tag.hidden = true;
  const panel = el('aside', 'cad-panel'); panel.id = 'cadPanel'; panel.hidden = true; panel.setAttribute('aria-label', 'Part Workshop');
  $('#stage').append(panel, tag);
  panel.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

  async function enter(obj) {
    if (ed) leave();
    if (!obj || obj.userData.person || obj.userData.hole || app.walking || app.isBusy()) return;
    if (app.editMode?.active) app.editMode.toggle();
    running = null;
    await busy('Opening the part', async () => {
      if (!isCad(obj)) { const p = await asPart(obj); app.pushUndo(); putPart(p); }
      const info = await known(obj);
      app.select(obj);
      ed = { obj, id: obj.userData.id, info, sel: null, step: obj.userData.cad.feats[0].id, tool: state.tool };
    });
    if (!ed) return;
    state.tool = 'cad';
    app.setGizmoMode(null);
    app.updateToolUI();
    document.body.classList.add('cad-editing');
    panel.hidden = false;
    draw();
    frameBeside(obj);
    app.glide?.tether(panel, spot);
    app.toast('Part Workshop: click a face, then drag it or add to it. Esc when done.');
  }
  // where the line from the panel ends: the picked face, or the part
  const tip = V3();
  function spot() {
    if (!ed) return null;
    if (ed.sel) tip.copy(V3(...ed.sel.point).divideScalar(MM).sub(centre(ed.obj))).applyMatrix4(ed.obj.matrixWorld); else ed.obj.geometry.boundingBox.getCenter(tip).applyMatrix4(ed.obj.matrixWorld);
    tip.project(camera);
    const c = renderer.domElement;
    return tip.z > 1 ? null : { x: (tip.x + 1) / 2 * c.clientWidth, y: (1 - tip.y) / 2 * c.clientHeight };
  }
  function leave() {
    if (!ed) return;
    app.glide?.tether(null);
    const back = ed.tool;
    ed = null; seq++;
    [hoverMesh, pickMesh, stepMesh, arrow].forEach((m) => { m.visible = false; });
    panel.hidden = tag.hidden = true;
    document.body.classList.remove('cad-editing');
    if (state.tool === 'cad') { state.tool = back === 'cad' ? 'move' : back; app.updateToolUI(); }
    app.refreshInspector();
  }
  app.closers.push(leave);

  const cadNow = () => { const { center: _, n: __, ...cad } = structuredClone(ed.obj.userData.cad); return cad; };
  const featOf = (cad, id = ed.step) => cad.feats.find((f) => f.id === id);
  // Works out a changed part and swaps it in. `live` is for drags: nothing is added to Undo until the drag ends.
  async function change(edit, { live = false, before = null, say = null } = {}) {
    if (!ed) return false;
    const my = ++seq, cad = cadNow();
    if (edit(cad) === false) return false;
    let r;
    try { r = await build(cad); } catch (e) { if (my === seq && !live) { app.toast(/bad|table|unreachable/i.test(e.message) ? 'That change does not make a solid part.' : e.message); draw(); } return false; }
    if (!ed || my !== seq) { r.geometry.dispose(); return false; }
    const snap = before ?? app.snapshot();
    install(ed.obj, cad, r);
    ed.info = r;
    if (!live) { app.pushUndo(snap); app.followSupport(ed.obj); app.refreshInspector(); if (say) app.toast(say); }
    return true;
  }

  /* ---------------------------------------------------------- picking faces */

  function hitAt(event) {
    app.aim(event);
    const hit = app.raycaster.intersectObject(ed.obj, false)[0];
    return hit ? { ...hit, t: hit.faceIndex } : null;
  }
  const toPart = (p) => ed.obj.worldToLocal(p.clone()).add(centre(ed.obj)).multiplyScalar(MM).toArray();
  function faceAt(hit) {
    const { meta, frames } = ed.info, cad = ed.obj.userData.cad, region = faceRegion(meta, hit.t), index = meta.feat[hit.t], point = toPart(hit.point);
    return { region, index, id: cad.feats[index].id, point, normal: region.normal, role: roleAt(cad, frames, index, point, region.normal) };
  }
  // The frame of a picked face: the step's own if it has one, or one worked out from the surface.
  function frameOf(sel, cad = ed.obj.userData.cad, info = ed.info) {
    const n = sel.normal, f = cad.feats[sel.index], tied = sel.role && !['edge', 'corner', 'round'].includes(sel.role) && !(f.count > 1) && !(f.through && sel.role !== 'top');
    if (tied) return { ref: { f: sel.id, role: sel.role }, F: framesOf({ feats: [...cad.feats, { id: 'probe', name: 'probe', shape: 'rect', w: 1, d: 1, h: 1, op: 'add', on: { f: sel.id, role: sel.role } }].map((x) => ({ ...x })) }).at(-1) };
    const N = V3(...n), u = Math.abs(n[1]) > 0.9 ? V3(1, 0, 0) : V3(0, 1, 0).cross(N).normalize(), U = u.addScaledVector(N, -u.dot(N)).normalize(), V = N.clone().cross(U);
    const { tris, V: P } = info.meta, lo = [1e9, 1e9], hi = [-1e9, -1e9];
    let depth = 0;
    for (const t of sel.region.tris) for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k], p = V3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]), a = p.dot(U), b = p.dot(V); lo[0] = Math.min(lo[0], a); lo[1] = Math.min(lo[1], b); hi[0] = Math.max(hi[0], a); hi[1] = Math.max(hi[1], b); depth = p.dot(N); }
    const o = U.clone().multiplyScalar((lo[0] + hi[0]) / 2).addScaledVector(V, (lo[1] + hi[1]) / 2).addScaledVector(N, depth), F = { o: o.toArray(), n: N.toArray(), u: U.toArray(), v: V.toArray() };
    return { ref: { abs: { o: F.o, n: F.n, u: F.u } }, F };
  }
  function extent(sel, F) {                                 // how big the face is, along its frame
    const { tris, V: P } = ed.info.meta, U = V3(...F.u), V = V3(...F.v), O = V3(...F.o), lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (const t of sel.region.tris) for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k], p = V3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]).sub(O); [p.dot(U), p.dot(V)].forEach((x, i) => { lo[i] = Math.min(lo[i], x); hi[i] = Math.max(hi[i], x); }); }
    return [hi[0] - lo[0], hi[1] - lo[1]];
  }
  const thickness = () => { const s = ed.obj.geometry.boundingBox.getSize(V3()); return Math.min(s.x, s.y, s.z) * MM; };

  app.pointerTools.cad = {
    hint: () => 'Click a face to pick it · drag it to pull or push · hold Shift for fine steps · drag empty space to look round · Esc done',
    down(event) {
      if (!ed || event.button !== 0) return null;
      const hit = hitAt(event);
      if (!hit) { if (ed.sel) { ed.sel = null; draw(); } return null; }
      const sel = ed.sel = faceAt(hit);
      ed.step = sel.id;
      draw();
      // dragging: along the face's own direction, measured on the screen
      const start = hit.point.clone(), dir = V3(...sel.normal).applyQuaternion(ed.obj.quaternion).normalize(), before = app.snapshot(), first = cadNow(), line = new THREE.Ray(), stretch = V3(...sel.normal).multiply(ed.obj.scale).length();
      const along = (e) => { app.aim(e); line.copy(app.raycaster.ray); const w = line.origin.clone().sub(start), b = dir.dot(line.direction), c = 1 - b * b; return c < 0.02 ? 0 : (dir.dot(w) - b * line.direction.dot(w)) / c; };
      const zero = along(event);
      let made = null, d = 0, working = false, again = false, can = true;
      const F = !sel.role && !sel.region.round ? frameOf(sel) : null, loops = F && regionLoops(ed.info.meta, sel.region.tris, F.F);
      const edit = (cad) => {
        cad.feats = structuredClone(first.feats);
        if (!d) return true;
        if (F) { made ??= newId(); cad.feats.push({ id: made, name: d > 0 ? 'Pulled face' : 'Pushed face', shape: 'poly', op: d > 0 ? 'add' : 'cut', loops, h: Math.abs(d), on: F.ref }); return true; }
        return sel.role ? pullFace(cad, sel.index, sel.role, d) : false;
      };
      if (!F && (!sel.role || ['edge', 'corner'].includes(sel.role))) can = false;
      const go = async () => { if (working) { again = true; return; } working = true; do { again = false; await change(edit, { live: true }); } while (again && ed); working = false; if (ed) light(pickMesh, null); };
      return {
        type: 'custom',
        move: (e) => {
          if (Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4 && !d) return;
          if (!can) { if (!tag.dataset.told) { tag.dataset.told = '1'; app.toast('This face is set by the numbers in the panel.'); } return; }
          const grid = e.shiftKey ? 0.1 : 0.5, next = Math.round((((along(e) - zero) * MM) / stretch) / grid) * grid;
          tag.hidden = false; tag.style.left = `${e.clientX + 16}px`; tag.style.top = `${e.clientY - 10}px`; tag.textContent = `${next > 0 ? '+' : ''}${next.toFixed(1)} mm`;
          if (next !== d) { d = next; go(); }
        },
        up: async (e, cancelled) => {
          tag.hidden = true; delete tag.dataset.told;
          if (!d) return;
          if (cancelled) d = 0;
          while (working) await new Promise((r) => setTimeout(r, 15));
          if (!ed) return;
          if (await change(edit, { live: true }) && !cancelled) { app.pushUndo(before); app.followSupport(ed.obj); }
          if (!ed) return;
          if (made && d) ed.step = made;
          ed.sel = null;
          app.refreshInspector();
          draw();
        },
      };
    },
  };
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!ed) return;
    if (app.gestureType() || e.buttons) { hoverMesh.visible = false; return; }
    const hit = hitAt(e);
    if (!hit) { hoverMesh.visible = false; ed.hover = null; renderer.domElement.style.cursor = ''; return; }
    renderer.domElement.style.cursor = 'pointer';
    if (hoverMesh.visible && ed.hover?.has(hit.t)) return;
    const { tris } = faceRegion(ed.info.meta, hit.t);
    ed.hover = new Set(tris);
    light(hoverMesh, tris);
  });
  renderer.domElement.addEventListener('pointerleave', () => { hoverMesh.visible = false; });

  /* ------------------------------------------------------ adding to a face */

  const ADDS = [['pad', 'Block'], ['boss', 'Round'], ['pocket', 'Pocket'], ['hole', 'Hole'], ['corners', 'Corner holes'], ['hollow', 'Hollow'], ['rib', 'Rib'], ['label', 'Label']];
  function addTo(kind) {
    const sel = ed.sel;
    if (!sel || sel.region.round) { app.toast('Click a flat face first.'); return; }
    const { ref, F } = frameOf(sel), [w, d] = extent(sel, F), least = Math.min(w, d), nice = (v, lo = 1) => Math.max(lo, Math.round(v * 2) / 2), p = V3(...sel.point).sub(V3(...F.o));
    const at = { on: ref, x: nice(p.dot(V3(...F.u)), -1e4), y: nice(p.dot(V3(...F.v)), -1e4) }, t = thickness(), parent = ed.obj.userData.cad.feats[sel.index];
    const f = {
      pad: () => step('Block', 'rect', 'add', { w: nice(least * 0.35), d: nice(least * 0.35), h: nice(least * 0.25), r: 0, ...at }),
      boss: () => step('Round post', 'circle', 'add', { dia: nice(least * 0.3), h: nice(least * 0.25), ...at }),
      pocket: () => step('Pocket', 'rect', 'cut', { w: nice(least * 0.4), d: nice(least * 0.4), h: nice(t * 0.4, 0.5), r: nice(least * 0.05, 0.5), ...at }),
      hole: () => step('Hole', 'circle', 'cut', { dia: nice(least * 0.18), h: nice(t * 0.5, 0.5), through: true, ...at }),
      corners: () => step('Corner holes', 'circle', 'cut', { dia: nice(least * 0.12), h: nice(t * 0.5, 0.5), through: true, on: ref, x: nice(w / 2 - least * 0.15), y: nice(d / 2 - least * 0.15), count: 4, pattern: 'corners' }),
      hollow: () => (['rect', 'circle'].includes(parent.shape) && sel.role === 'top' ? step('Hollow', parent.shape, 'cut', { fit: Math.min(2, nice(least * 0.08, 0.5)), on: ref }) : null),
      rib: () => step('Rib', 'gusset', 'add', { w: nice(least * 0.4), d: nice(least * 0.08, 1), h: nice(least * 0.35), ...at }),
      label: () => step('Label', 'text', 'add', { text: 'TS', size: nice(least * 0.3, 2), h: 0.8, ...at }),
    }[kind]();
    if (!f) { app.toast('Hollow works on the top of a block or a round step.'); return; }
    ed.step = f.id; ed.sel = null;
    change((cad) => { cad.feats.push(f); }, { say: `${f.name} added. Set its size in the panel.` }).then(() => draw());
  }

  /* ---------------------------------------------------------------- panel */

  const ROLE = { top: 'Top', bottom: 'Underside', floor: 'Floor', '+u': 'Side', '-u': 'Side', '+v': 'Side', '-v': 'Side', round: 'Round side', edge: 'Rounded edge', corner: 'Rounded corner' };
  const PATTERNS = { none: 'Just one', row: 'Row across', down: 'Row down', circle: 'Circle', corners: 'Four corners' };
  function numberRow(f, { key, label, min, max, step: by = 0.5, text }, more = {}) {
    const row = el('label', 'cad-row'), name = el('span', '', label), box = Object.assign(el('input'), text ? { type: 'text', maxLength: 40, value: f[key] ?? '' } : { type: 'number', min, max, step: by, value: +(f[key] ?? 0).toFixed(2) });
    row.append(name, box);
    const id = f.id;
    let before = null;
    const put = (raw, live) => {
      const v = text ? raw : clamp(+raw, min, max);
      if (!text && !Number.isFinite(v)) return;
      const edit = (cad) => { const s = featOf(cad, id); s[key] = v; if (more.after) more.after(s); };
      if (live) { before ??= app.snapshot(); change(edit, { live: true }); } else { change(edit, { before }).then(() => draw()); before = null; }
    };
    box.addEventListener('change', () => put(box.value));
    if (!text) {
      const bar = Object.assign(el('input'), { type: 'range', min, max: Math.min(max, Math.max(20, Math.ceil((f[key] ?? 0) * 2.5))), step: by, value: f[key] ?? 0, ariaLabel: label });
      if (min < 0) { const reach = Math.max(20, Math.abs(f[key] ?? 0) * 2); bar.min = Math.max(min, -reach); bar.max = Math.min(max, reach); bar.value = f[key] ?? 0; }
      bar.addEventListener('input', () => { box.value = bar.value; put(bar.value, true); });
      bar.addEventListener('change', () => put(bar.value));
      row.append(bar);
    }
    return row;
  }
  const choice = (label, options, value, set) => { const row = el('label', 'cad-row pick'), s = el('select'); for (const [v, n] of Object.entries(options)) s.append(new Option(n, v)); s.value = value; s.addEventListener('change', () => { s.blur(); set(s.value); }); row.append(el('span', '', label), s); return row; };
  const redo = (edit, opts) => change(edit, opts).then(() => draw());

  function draw() {
    if (!ed) return;
    hoverMesh.visible = false; ed.hover = null;
    const { obj, info, sel } = ed, cad = obj.userData.cad, f = featOf(cad) ?? cad.feats[0], index = cad.feats.indexOf(f), size = obj.geometry.boundingBox.getSize(V3()).multiply(obj.scale).multiplyScalar(MM);
    const keep = panel.scrollTop;
    panel.replaceChildren();
    const head = el('header'), title = el('div'), done = el('button', 'btn primary', 'Done');
    done.type = 'button'; done.addEventListener('click', leave);
    const cm3 = (info.volume / 1000) * Math.abs(obj.scale.x * obj.scale.y * obj.scale.z);
    title.append(el('h3', '', 'Part Workshop'), el('b', '', obj.userData.name), el('small', '', `${size.toArray().map((x) => +x.toFixed(1)).join(' × ')} mm · ${cm3.toFixed(1)} cm³ · about ${(cm3 * 1.24).toFixed(0)} g in PLA`));
    head.append(title, done);
    app.glide?.grip(head, 'Part Workshop');
    panel.append(head);
    if (Math.abs(obj.scale.x - 1) + Math.abs(obj.scale.y - 1) + Math.abs(obj.scale.z - 1) > 1e-3) { const b = el('button', 'btn wide', 'Stretched with Resize. Go back to true sizes'); b.type = 'button'; b.addEventListener('click', () => { app.pushUndo(); obj.scale.set(1, 1, 1); obj.updateMatrixWorld(); draw(); }); panel.append(b); }

    const face = el('section');
    face.append(el('h4', '', sel ? `Picked: ${ROLE[sel.role] ?? (sel.region.round ? 'Curved face' : 'Flat face')} of ${cad.feats[sel.index].name}` : 'Click a face on the part'));
    if (sel && !sel.region.round) {
      if (sel.role && sel.role !== 'edge' || !sel.role) {
        const row = el('div', 'cad-pull'), n = Object.assign(el('input'), { type: 'number', step: 0.5, value: 5, ariaLabel: 'How far, in millimetres' });
        const pull = (k) => { const d = k * Math.abs(+n.value || 0); if (!d) return; const at = sel; if (at.role) redo((c) => pullFace(c, at.index, at.role, d) || (app.toast('This face is set by the numbers below.'), false)); else { const { ref, F } = frameOf(at), loops = regionLoops(ed.info.meta, at.region.tris, F), s = step(d > 0 ? 'Pulled face' : 'Pushed face', 'poly', d > 0 ? 'add' : 'cut', { loops, h: Math.abs(d), on: ref }); ed.step = s.id; ed.sel = null; redo((c) => { c.feats.push(s); }); } };
        const out = el('button', 'btn', 'Pull out'), inn = el('button', 'btn', 'Push in');
        out.type = inn.type = 'button'; out.addEventListener('click', () => pull(1)); inn.addEventListener('click', () => pull(-1));
        row.append(n, el('span', '', 'mm'), out, inn); face.append(row);
      }
      const adds = el('div', 'cad-adds');
      for (const [k, name] of ADDS) { const b = el('button', '', name); b.type = 'button'; b.dataset.add = k; b.addEventListener('click', () => addTo(k)); adds.append(b); }
      face.append(adds);
    }
    panel.append(face);

    const list = el('section'), ol = el('ol', 'cad-steps');
    list.append(el('h4', '', 'Steps'));
    cad.feats.forEach((x, i) => {
      const li = el('li', `${x.id === f.id ? 'active' : ''}${x.off ? ' off' : ''}`), name = el('button', 'cad-name', x.name), eye = el('button', 'cad-ic', x.off ? 'Off' : 'On'), del = el('button', 'cad-ic', '×');
      [name, eye, del].forEach((b) => { b.type = 'button'; });
      name.style.setProperty('--dot', x.color ?? cad.color ?? ORANGE);
      name.addEventListener('click', () => { ed.step = x.id; ed.sel = null; draw(); });
      eye.title = 'Switch this step on or off'; del.title = 'Delete this step'; del.ariaLabel = `Delete ${x.name}`;
      eye.disabled = del.disabled = i === 0;
      eye.addEventListener('click', () => redo((c) => { const s = featOf(c, x.id); s.off = !s.off; }));
      del.addEventListener('click', () => { const gone = new Set([x.id]); for (const o of cad.feats) if (o.on?.f && gone.has(o.on.f)) gone.add(o.id); ed.step = cad.feats[0].id; redo((c) => { c.feats = c.feats.filter((o) => !gone.has(o.id)); }, { say: gone.size > 1 ? `Deleted ${x.name} and ${gone.size - 1} step${gone.size > 2 ? 's' : ''} standing on it` : `Deleted ${x.name}` }); });
      li.append(name, eye, del); ol.append(li);
    });
    list.append(ol); panel.append(list);

    const one = el('section'), spec = SHAPES[f.shape], cut = f.op === 'cut', id = f.id;
    one.append(el('h4', '', `${f.name}: ${cut ? 'cut away' : spec.name.toLowerCase()}`));
    if (f.fit != null) one.append(numberRow(f, { key: 'fit', label: 'Wall', min: 0.4, max: 50, step: 0.1 }));
    else {
      spec.fields.forEach((x) => one.append(numberRow(f, x)));
      if (!['mesh', 'edge'].includes(f.shape) && !f.through) one.append(numberRow(f, { key: 'h', label: cut ? 'Depth' : 'Height', min: 0.2, max: 400, step: 0.5 }));
      if (cut && f.shape !== 'edge') { const row = el('label', 'cad-row check'), c = Object.assign(el('input'), { type: 'checkbox', checked: !!f.through }); c.addEventListener('change', () => redo((x) => { featOf(x, id).through = c.checked; })); row.append(c, el('span', '', 'All the way through')); one.append(row); }
    }
    if (f.shape === 'edge') one.append(choice('Edge style', { round: 'Rounded', chamfer: 'Slanted' }, f.edgeStyle ?? 'round', (v) => redo((x) => { featOf(x, id).edgeStyle = v; })));
    if (spec.edge) { one.append(numberRow(f, { key: 'edge', label: cut ? 'Floor edge' : 'Edge', min: 0, max: 40, step: 0.1 })); if (f.edge) one.append(choice('Edge style', { round: 'Rounded', chamfer: 'Slanted' }, f.edgeStyle ?? 'round', (v) => redo((x) => { featOf(x, id).edgeStyle = v; }))); }
    if (f.on && f.fit == null && f.shape !== 'poly') {
      one.append(numberRow(f, { key: 'x', label: 'Across', min: -400, max: 400 }), numberRow(f, { key: 'y', label: 'Up / down', min: -400, max: 400 }), numberRow(f, { key: 'turn', label: 'Turn (°)', min: -180, max: 180, step: 1 }));
      one.append(choice('Copies', PATTERNS, f.pattern ?? 'none', (v) => redo((x) => { const s = featOf(x, id); if (v === 'none') { delete s.pattern; delete s.count; } else { s.pattern = v; s.count = v === 'corners' ? 4 : Math.max(2, s.count ?? 3); s.gap ??= 10; if ((v === 'corners' || v === 'circle') && !s.x && !s.y) s.x = 10; } })));
      if (f.pattern && f.pattern !== 'corners') one.append(numberRow(f, { key: 'count', label: 'How many', min: 1, max: 60, step: 1 }));
      if (f.pattern === 'row' || f.pattern === 'down') one.append(numberRow(f, { key: 'gap', label: 'Spacing', min: -200, max: 200 }));
    }
    const paint = el('label', 'cad-row pick'), c = Object.assign(el('input'), { type: 'color', value: f.color ?? cad.color ?? ORANGE });
    c.addEventListener('change', () => redo((x) => { if (x.feats.length === 1) x.color = c.value; else featOf(x, id).color = c.value; }));
    paint.append(el('span', '', 'Color'), c); one.append(paint);
    panel.append(one);

    const m = cad.move ?? { kind: 'fixed' }, mach = el('section'), setMove = (more) => { app.pushUndo(); const near = m.g ?? newId(); obj.userData.cad.move = { axis: [0, 1, 0], rate: 1, at: 0, ...m, g: near, ...more }; app.revision++; draw(); showMachine(); };
    mach.append(el('h4', '', 'Movement'), choice('This part', { fixed: 'Stays still', turn: 'Turns', slide: 'Slides' }, m.kind, (v) => setMove({ kind: v, rate: v === 'slide' ? 0.1 : 1 })));
    if (m.kind !== 'fixed') {
      mach.append(choice('Along', { '1,0,0': 'X', '0,1,0': 'Y (up)', '0,0,1': 'Z' }, m.axis.join(), (v) => setMove({ axis: v.split(',').map(Number) })));
      const row = el('label', 'cad-row'), n = Object.assign(el('input'), { type: 'number', step: 0.05, value: +(m.rate).toFixed(4) });
      n.addEventListener('change', () => Number.isFinite(+n.value) && setMove({ rate: +n.value }));
      row.append(el('span', '', m.kind === 'slide' ? 'mm for each °' : 'Speed ratio'), n); mach.append(row);
      const mates = {};
      for (const o of world.children) if (o !== obj && isCad(o) && o.userData.cad.move?.g && o.userData.cad.move.g !== m.g) mates[o.userData.cad.move.g] ??= o.userData.name;
      if (Object.keys(mates).length) mach.append(choice('Join machine', { '': 'Its own', ...mates }, '', (g) => g && setMove({ g, at: world.children.find((o) => o.userData.cad?.move?.g === g).userData.cad.move.at ?? 0 })));
    }
    const lines = el('label', 'cad-row check'), lc = Object.assign(el('input'), { type: 'checkbox', checked: edgesOn });
    lc.addEventListener('change', () => { edgesOn = lc.checked; localStorage.setItem('techsparx.cadEdges', edgesOn ? 'on' : 'off'); });
    lines.append(lc, el('span', '', 'Show crisp edge lines')); mach.append(lines);
    panel.append(mach);
    panel.scrollTop = keep;

    light(pickMesh, sel?.region.tris);
    light(stepMesh, !sel && index > 0 ? [...info.meta.feat.keys()].filter((t) => info.meta.feat[t] === index) : null);
    arrow.visible = !!sel && !sel.region.round;
    if (arrow.visible) { const { F } = frameOf(sel), at = V3(...F.o).divideScalar(MM).sub(centre(obj)); arrow.position.copy(obj.localToWorld(at)); arrow.setDirection(V3(...F.n).applyQuaternion(obj.quaternion).normalize()); arrow.setLength(Math.max(0.6, camera.position.distanceTo(arrow.position) * 0.09), 0.3, 0.16); }
  }

  /* ------------------------------------------------------------- each frame */

  app.frameHooks.push((dt) => {
    drawEdges();
    if (running) {
      const list = running.ids.map((id) => app.byId(id)).filter((o) => o && isCad(o));
      if (!list.length || app.walking && !app.possessed) running = null;
      else {
        const l = limits(list), next = running.angle + running.way * dt * 70;
        running.way = next > l.max ? -1 : next < l.min ? 1 : running.way;
        running.angle = clamp(next, l.min, l.max);
        driveTo(list, running.angle);
        if (state.selected && Math.round(running.angle) % 3 === 0) showMachine();
      }
    }
    if (!ed) return;
    if (ed.obj.parent !== world) {                          // Undo and Redo rebuild every object
      const o = app.byId(ed.id);
      if (!o || !isCad(o)) { leave(); return; }
      ed.obj = o; ed.sel = null; seq++;
      const info = metas.get(o.geometry);
      if (info) { ed.info = info; if (!featOf(o.userData.cad)) ed.step = o.userData.cad.feats[0].id; draw(); } else leave();
    }
    if (state.tool !== 'cad' || app.walking) leave();
  });

  window.addEventListener('keydown', (e) => {
    if (!ed || e.target.matches?.('input:not([type="range"]), textarea, select')) { if (ed && e.key === 'Escape') { e.target.blur(); e.stopPropagation(); } return; }
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (ed.sel) { ed.sel = null; draw(); } else leave(); } else if ((e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopImmediatePropagation(); [...panel.querySelectorAll('.cad-steps li.active .cad-ic')].at(-1)?.click(); } else if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); }     // building shortcuts rest in here
  }, true);

  /* ------------------------------------------------------------ the library */

  const grid = $('#cadGrid'), files = initCadFiles(app, { addPart, settleGroup, showAll, busy, newId, fromGeometry, step, isCad });
  const icon = (d) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 112"><g fill="none" stroke="#7f8db0" stroke-width="4" stroke-linejoin="round">${d}</g></svg>`)}`;
  const cube = icon('<path d="M72 24l34 17v34L72 92 38 75V41zM38 41l34 17 34-17M72 58v34"/>'), tray = icon('<path d="M72 22v44M54 50l18 18 18-18M34 74v16h76V74"/>');
  if (grid) {
    grid.append(app.libraryButton({ name: 'Import 3D File', image: tray, tip: 'Opens STEP, STL, 3MF, OBJ or GLB files. Parts stay separate and can be edited.', subtitle: 'STEP STL 3MF OBJ GLB' }, () => files.choose()));
    const cards = [];
    for (const [id, [name, tip, make]] of Object.entries(ASSEMBLIES)) { const b = app.libraryButton({ name, image: cube, tip }, () => spawnAssembly(id)); grid.append(b); cards.push([b, make]); }
    for (const [id, [name, tip, make]] of Object.entries(STARTERS)) { const b = app.libraryButton({ name, image: cube, tip }, () => spawnPart(id)); grid.append(b); cards.push([b, make]); }
    // real pictures, drawn the first time the cards are looked at
    const seen = new IntersectionObserver(async (list) => {
      if (!list.some((x) => x.isIntersecting)) return;
      seen.disconnect();
      try {
        for (const [button, make] of cards) {
          const group = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), line = new THREE.LineBasicMaterial({ color: 0x11161c });
          for (const p of [make()].flat()) { const r = await build(structuredClone(p.cad)), m = new THREE.Mesh(r.geometry, mat), q = p.q ?? new THREE.Quaternion(); m.quaternion.copy(q); m.position.fromArray(p.at ?? [0, 0, 0]).divideScalar(MM).add(V3(...r.meta.center).applyQuaternion(q)); m.add(new THREE.LineSegments(new THREE.EdgesGeometry(r.geometry, 28), line)); group.add(m); }
          button.querySelector('img').src = app.thumbnail(group);
          group.traverse((o) => o.geometry?.dispose()); mat.dispose(); line.dispose();
          await new Promise((r) => setTimeout(r, 30));
        }
      } catch (e) { console.warn('Part pictures were not drawn', e); }
    });
    seen.observe(grid);
  }

  app.commands?.push({ name: 'Part Workshop: edit the picked part', run: () => (state.selected ? enter(state.selected) : app.toast('Pick a shape first.')) }, { name: 'Part Workshop: add the rack lift machine', run: () => spawnAssembly('lift') }, { name: 'Import a 3D file (STEP, STL, 3MF, OBJ, GLB)', run: () => files.choose() });
  app.cad = { roleAt, asPart, putPart, frameOf, ink, step, enter, leave, isCad, addPart, spawnPart, spawnAssembly, driveTo, groupOf, get session() { return ed; }, files, change };
}
