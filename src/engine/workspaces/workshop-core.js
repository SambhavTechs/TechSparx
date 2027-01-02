// The Workshop's hands: picking, gravity, snapping, gaps and glass, sculpting, the knife, holes, resizing,
// turning, Undo and the inspector. This is the regular version's own code (script.js), moved here so both
// engines behave the same and read the same projects. Only what it is drawn with is different.
//
// createCore() makes it once. Every tool file (combine.js, build.js, precision-tools.js and the rest) then
// works on the `app` it returns, and only while the Workshop is the open workspace.
import * as THREE from 'three/webgpu';
import { Fn, clamp, cos, float, length, positionLocal, sin, uniform, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { UP, SUBTRACTION, PARAMETRIC, box, csg, tidy, standardize, paintGeometry, centerGeometry, weld, sealSeams, subdivide, writeNormals, connectivity, buildGeometry } from '../../../geometry.js';
import { PARTS, makePart } from '../../../machine.js';
import { FACTORY } from '../../../gloss-materials.js';
import { ICONS } from '../icons.js';

const FLOOR_SIZE = 24, GRID_SNAP = 0.25, MM_PER_UNIT = 10;      // one floor square prints as 1 cm
const CLAY = ['pull', 'puff', 'dent', 'smudge', 'smooth', 'pinch'], KNIVES = ['slice', 'slot', 'window', 'free'];

/** Runs `job`, and makes every listener it adds work only while active() is true. */
export function gate(active) {
  const P = EventTarget.prototype, made = new WeakMap();
  return (job) => {
    const add = P.addEventListener;
    P.addEventListener = function (type, fn, options) {
      if (typeof fn !== 'function') return add.call(this, type, fn, options);
      let held = made.get(fn); if (!held) made.set(fn, held = function (e) { if (active()) return fn.call(this, e); });
      return add.call(this, type, held, options);
    };
    try { return job(); } finally { P.addEventListener = add; }
  };
}

/* How shiny and how metallic each kind of thing is. */
const FINISH = {
  plastic: [0.02, 0.3, 0.65, 0.14, 0], nature: [0, 0.66, 0, 0.4, 0], satin: [0.02, 0.34, 0.6, 0.14, 0], metal: [1, 0.26, 0, 0.14, 0], gloss: [0.03, 0.22, 1, 0.05, 0],
  paint: [0.08, 0.26, 0.65, 0.14, 0], person: [0, 0.74, 0, 0.5, 0.3], textile: [0, 0.9, 0, 0.35, 0.85], woodwork: [0, 0.48, 0.3, 0.3, 0],
};
const NAMED = [[/couch|sofa|armchair|bed|pillow|cushion|rug|mattress|blanket|curtain|towel|ottoman|beanbag/i, 'textile'], [/table|chair|stool|desk|shelf|shelves|cabinet|bench|dresser|wardrobe|bookcase|drawer|cupboard|counter/i, 'woodwork'],
  [/\b(trees?|pines?|palms?|oak|birch|bush|hedge|grass|flowers?|plants?|leaf|leaves|cactus|mushrooms?|rocks?|stones?|boulders?|cliff|mountain|log|stump|ground|dirt|sand|snow|terrain|hill)\b/i, 'nature']];

export function createCore({ engine, $, $$, say, metal = () => false }) {
  const { renderer } = engine, stage = $('#stage'), viewport = $('#viewport');
  let snapStep = GRID_SNAP; const snapTo = (v) => (snapStep > 0 ? Math.round(v / snapStep) * snapStep : v);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.1, 500), HOME_CAMERA = new THREE.Vector3(11.4, 10, 15.2);
  camera.position.copy(HOME_CAMERA);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.065, rotateSpeed: 0.85, zoomSpeed: 0.9, minDistance: 1.5, maxDistance: 120, maxPolarAngle: Math.PI * 0.49, autoRotateSpeed: 1.6, enabled: false });
  controls.target.set(0, 1, 0); controls.update();
  const grid = new THREE.GridHelper(FLOOR_SIZE, FLOOR_SIZE, 0x56606e, 0x343a44); grid.position.y = 0.004; grid.material.transparent = true; grid.material.opacity = 0.5;
  const floor = new THREE.Object3D(), sun = new THREE.DirectionalLight(0xffffff, 0), rim = new THREE.DirectionalLight(0xffffff, 0), fill = new THREE.HemisphereLight(0xffffff, 0x000000, 0);   // stand-ins: the room brings its own
  const world = new THREE.ClippingGroup(); world.enabled = false; scene.add(grid, world);            // everything the student builds; it can be cut open by the Precision tool

  const selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0x3ee6ff); selectionBox.visible = false;
  const brushRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: 0x3ee6ff, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false })); brushRing.renderOrder = 10; brushRing.visible = false;
  const preview = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xff2a6d, transparent: true, opacity: 0.45, depthWrite: false })); preview.visible = false; preview.renderOrder = 5;
  const gizmo = new TransformControls(camera, renderer.domElement); gizmo.setMode('rotate'); gizmo.setSpace('local'); gizmo.setRotationSnap(THREE.MathUtils.degToRad(5)); gizmo.setSize(0.9); gizmo.enabled = false;
  const gizmoHelper = gizmo.getHelper(); scene.add(selectionBox, brushRing, preview, gizmoHelper);

  const state = { tool: 'move', brush: 'pull', holeDepth: 'through', selected: null, nextId: 1, gapCount: 0, busy: false, presenting: false, extra: new Set(), multi: false };
  let gesture = null; const lastPointer = { x: 0, y: 0, inside: false }, raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), vec = (a) => new THREE.Vector3().fromArray(a), toast = say;
  const app = {
    $, $$, state, world, scene, camera, controls, renderer, raycaster, FLOOR_SIZE, revision: 0, noAxes: true, looks: 'full',
    pointerTools: {}, warmHooks: [], frameHooks: [], refreshHooks: [], dragHooks: [], dropHooks: [], closers: [], hiddenInPictures: [], buildActions: {}, commands: [],
    renderFrame: null, paintNext: () => true, dressNext() {},
  };

  /* ------------------------------------------------------------ materials */

  const makeMaterial = () => new THREE.MeshPhysicalNodeMaterial({ vertexColors: true });
  function vivid(obj) { const c = new THREE.Color(); if (obj.userData.part?.color) c.set(obj.userData.part.color); else c.fromBufferAttribute(obj.geometry.attributes.color, 0); const h = c.getHSL({}); return h.s > 0.55 && h.l > 0.12 && h.l < 0.9; }
  function finishName(obj) {
    const d = obj.userData; if (d.cad) return 'satin'; if (metal(d.next?.kind)) return 'metal';
    if (d.part) { const p = PARTS[d.part.kind]; return p?.group === 'electronics' ? 'gloss' : p?.group === 'generators' ? p.finish ?? 'plastic' : vivid(obj) ? 'paint' : 'metal'; }
    return d.person ? 'person' : NAMED.find(([words]) => words.test(d.name ?? ''))?.[1] ?? 'plastic';
  }
  function applyLook(obj) {
    const d = obj.userData, m = obj.material, hole = !!d.hole, name = finishName(obj), pbr = d.pbr, factory = FACTORY[pbr?.preset]; d.finish = name;
    let [metalness, roughness, clearcoat, clearcoatRoughness, sheen] = FINISH[name] ?? FINISH.plastic; if (pbr) { metalness = pbr.metalness ?? metalness; roughness = pbr.roughness ?? roughness; clearcoat = pbr.clearcoat ?? clearcoat; sheen = 0; if (factory) clearcoatRoughness = factory.ccRough ?? clearcoatRoughness; }
    const clay = app.looks === 'clay' && !hole, plain = hole || clay || !!factory?.color, transmission = pbr?.transmission ?? 0;
    const opacity = hole ? 0.45 : Math.min(d.opacity ?? 1, transmission > 0 ? 0.35 : 1), clear = opacity < 0.99, side = clear || m.userData.flow ? THREE.DoubleSide : THREE.FrontSide;
    const flow = m.userData.flow?.node, shake = app.wobble(obj), wobble = flow ? (shake ?? positionLocal).add(flow) : shake, own = m.userData.nodes, sig = [plain, clear, app.looks === 'wire', !!clearcoat, !!sheen, !!shake, !!flow].join();
    Object.assign(m, clay ? { metalness: 0, roughness: 0.85, clearcoat: 0, sheen: 0 } : { metalness, roughness: Math.max(0.03, roughness), clearcoat, clearcoatRoughness, sheen }, { vertexColors: !plain && !own, transparent: clear, side, depthWrite: !clear, opacity, wireframe: app.looks === 'wire', positionNode: wobble });
    if (own) for (const k in own) m[k] = plain ? null : own[k];
    m.color.set(hole ? 0xaab6cc : clay ? 0xb9a89a : factory?.color ?? 0xffffff); if (m.userData.sig !== sig) { m.userData.sig = sig; m.needsUpdate = true; }
    obj.castShadow = opacity > 0.6; app.dressNext(obj);
  }

function addObject(geometry, name, extra = {}) {
  const obj = new THREE.Mesh(geometry, makeMaterial());
  obj.receiveShadow = true;
  obj.userData = {
    id: state.nextId++, name, own: [0, 0, 0, 1], normal: [0, 1, 0],
    supportId: null, anchor: null, anchorNormal: null,
    opacity: 1, jiggle: null, kind: null, param: null, part: null, person: null, hole: false, free: false,
    gaps: [], fit: null, credit: '', ...extra,
  };
  obj.parts = null;                  // the shapes a group was made from
  applyLook(obj);
  world.add(obj);
  return obj;
}

const byId = (id) => world.children.find((o) => o.userData.id === id);
const colorOf = (obj) => new THREE.Color().fromBufferAttribute(obj.geometry.attributes.color, 0);

function dependentsOf(obj) {
  const out = [];
  const visit = (parent) => {
    for (const child of world.children) {
      if (child.userData.supportId === parent.userData.id && child !== obj && !out.includes(child)) {
        out.push(child);
        visit(child);
      }
    }
  };
  visit(obj);
  return out;
}

function geometryInUse(geometry) {
  return world.children.some((o) => o.geometry === geometry)
    || [...history, ...future].some((s) => s.items.some((i) => i.geometry === geometry));
}

function replaceGeometry(obj, geometry) {
  const old = obj.geometry;
  obj.geometry = geometry;
  if (!geometryInUse(old)) old.dispose();
}

const highlight = (obj, on = true) => obj.material.emissive.set(on ? 0x0b2a36 : 0x000000);

function select(obj) {
  // Picking something already in a multi-selection keeps the others picked.
  if (obj && state.extra.has(obj)) {
    state.extra.delete(obj);
    state.extra.add(state.selected);
  } else if (obj !== state.selected) {
    state.extra.forEach((o) => highlight(o, false));
    state.extra.clear();
    if (state.selected) highlight(state.selected, false);
  }
  state.selected = obj;
  if (obj) highlight(obj);
  syncGizmo();
  refreshInspector();
}

// Shift-click (or Select More) adds a shape to the selection, or takes it out.
function toggleSelect(obj) {
  // Doors and windows belong to their wall, so they are picked one at a time.
  if (obj.userData.mount || state.selected?.userData.mount) return select(obj);
  if (!state.selected) return select(obj);
  if (obj === state.selected) {
    const [next] = state.extra;
    highlight(obj, false);
    state.extra.delete(next);
    state.selected = next ?? null;
  } else if (state.extra.has(obj)) {
    state.extra.delete(obj);
    highlight(obj, false);
  } else {
    state.extra.add(obj);
    highlight(obj);
  }
  syncGizmo();
  return refreshInspector();
}

function removeObject(obj) {
  const orphans = world.children.filter((o) => o.userData.supportId === obj.userData.id);
  if (state.selected === obj) select(null);
  state.extra.delete(obj);
  world.remove(obj);
  obj.material.dispose();
  orphans.forEach(dropDown);
}

// Pick a free patch of floor for a new shape.
function findFreeSpot(obj) {
  const size = worldBox(obj).getSize(new THREE.Vector3());
  const others = world.children.filter((o) => o !== obj).map(worldBox);
  for (let ring = 0; ring < 9; ring++) {
    const steps = ring ? ring * 8 : 1;
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(a) * ring * 1.3;
      const z = Math.sin(a) * ring * 1.3;
      const test = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, size.y / 2, z), size).expandByScalar(0.15);
      if (!others.some((b) => b.intersectsBox(test))) return new THREE.Vector3(x, 0, z);
    }
  }
  return new THREE.Vector3();
}

function spawn(geometry, name, extra) {
  // A newly added shape should be ready to drag, whatever tool was in use.
  if (!isTransformTool()) setTool('move');
  pushUndo();
  const gap = extra?.kind === 'panel' && extra.opacity < 1 ? newestFreeGap() : null;
  // Machine parts stay where you put them, so they can float and be stacked in the air.
  const floating = (extra?.part && PARTS[extra.part.kind]?.group !== 'generators') || !$('#stickyNew').checked;
  const obj = addObject(geometry, name, floating ? { ...extra, free: true } : extra);
  const spot = app.spawnSpot?.(obj);
  if (gap) {
    fitPane(obj, gap.owner, gap.index);
    toast(`${name} fitted into the gap`);
  } else if (spot) {
    place(obj, spot.point, spot.normal);
    if (!obj.userData.free) attach(obj, spot.support, spot.point, spot.normal);
    toast(`Added ${name} where you are looking`);
  } else {
    place(obj, new THREE.Vector3(), UP);
    place(obj, findFreeSpot(obj), UP);
    toast(`Added ${name}`);
  }
  select(obj);
  wiggleKick(obj);
  return obj;
}

/* ================================================== gravity + snapping */

const getNormal = (obj) => vec(obj.userData.normal);
const surfaceTurn = (normal) => new THREE.Quaternion().setFromUnitVectors(UP, normal);

function orient(obj) {
  obj.quaternion.copy(surfaceTurn(getNormal(obj)).multiply(new THREE.Quaternion().fromArray(obj.userData.own)));
}

function setRotation(obj, quaternion) {
  const own = surfaceTurn(getNormal(obj)).invert().multiply(quaternion);
  obj.userData.own = own.toArray();
  obj.quaternion.copy(quaternion);
}

// How far the shape reaches "below" its center, measured along `direction`.
function lowestAlong(obj, direction) {
  const d = direction.clone().applyQuaternion(obj.quaternion.clone().invert()).multiply(obj.scale);
  const p = obj.geometry.attributes.position.array;
  let min = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const v = p[i] * d.x + p[i + 1] * d.y + p[i + 2] * d.z;
    if (v < min) min = v;
  }
  return min;
}

function keepAboveFloor(obj) {
  const bottom = obj.position.y + lowestAlong(obj, UP);
  if (bottom < 0) obj.position.y -= bottom;
}

// Sit `obj` flat against a surface at `point` facing `normal`.
function place(obj, point, normal) {
  obj.userData.normal = normal.toArray();
  orient(obj);
  obj.position.copy(point).addScaledVector(normal, -lowestAlong(obj, normal));
  keepAboveFloor(obj);
  obj.updateMatrixWorld();
}

function worldBox(obj) {
  obj.updateMatrixWorld();
  if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
  const all = obj.children;                       // architectural dressing (architecture-ultra.js) never changes a size
  obj.children = all.filter((c) => !c.userData.isArchDressing);
  const box = new THREE.Box3().setFromObject(obj, true);
  obj.children = all;
  return box;
}

// Remember which spot of which shape this one is stuck to.
function attach(obj, support, point, normal) {
  obj.userData.fit = null;
  if (!support) {
    Object.assign(obj.userData, { supportId: null, anchor: null, anchorNormal: null });
    return;
  }
  support.updateMatrixWorld();
  const localNormal = normal.clone()
    .applyQuaternion(support.quaternion.clone().invert())
    .multiply(support.scale).normalize();
  Object.assign(obj.userData, {
    supportId: support.userData.id,
    anchor: support.worldToLocal(point.clone()).toArray(),
    anchorNormal: localNormal.toArray(),
  });
}

function anchorWorld(obj, support) {
  support.updateMatrixWorld();
  const point = support.localToWorld(vec(obj.userData.anchor));
  const normal = vec(obj.userData.anchorNormal).divide(support.scale).applyQuaternion(support.quaternion).normalize();
  return { point, normal };
}

const ridersOf = (obj) => world.children.filter((o) => o.userData.supportId === obj.userData.id
  && !o.userData.fit && !o.userData.mount && !o.userData.roof);
const panesOf = (obj) => world.children.filter((o) => o.userData.fit?.owner === obj.userData.id);

// Shapes stuck to `support` ride along when it moves, turns or resizes.
function followSupport(support, seen = new Set()) {
  seen.add(support);
  for (const child of world.children) {
    if (child.userData.supportId !== support.userData.id || seen.has(child)) continue;
    if (child.userData.mount) {
      app.seat(child, support);
    } else if (child.userData.fit) {
      fitPane(child, support, child.userData.fit.gap);
    } else {
      const { point, normal } = anchorWorld(child, support);
      place(child, point, normal);
      wiggleKick(child, 0.2);
    }
    followSupport(child, seen);
  }
}

// Gravity: land on whatever is directly underneath, or on the floor.
function dropDown(obj) {
  if (obj.userData.mount) {
    const wall = byId(obj.userData.supportId);
    if (wall) { app.seat(obj, wall); return; }
    obj.userData.mount = null;
  }
  // With its magnet off, a shape stays exactly where it was put.
  if (obj.userData.free) {
    attach(obj, null);
    followSupport(obj);
    return;
  }
  if (obj.userData.fit) {
    obj.userData.normal = [0, 1, 0];
    setRotation(obj, obj.quaternion.clone());
  }
  obj.userData.normal = [0, 1, 0];
  orient(obj);
  keepAboveFloor(obj);
  const bounds = worldBox(obj);
  const blocked = new Set([obj, ...dependentsOf(obj)]);
  const others = world.children.filter((o) => !blocked.has(o));
  const best = { y: 0, support: null };
  const down = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const origin = new THREE.Vector3(
        THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, 0.05 + i * 0.225),
        bounds.min.y + 0.02,
        THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, 0.05 + j * 0.225));
      raycaster.set(origin, down);
      const hit = raycaster.intersectObjects(others, false)[0];
      if (hit && hit.point.y > best.y) Object.assign(best, { y: hit.point.y, support: hit.object });
    }
  }
  obj.position.y += best.y - bounds.min.y;
  obj.updateMatrixWorld();
  attach(obj, best.support, new THREE.Vector3(obj.position.x, best.y, obj.position.z), UP);
  followSupport(obj);
}

// After a shape's surface changes, make sure it and its riders still touch.
function reshape(obj, edit) {
  const riders = ridersOf(obj).map((o) => ({ o, ...anchorWorld(o, obj) }));
  edit();
  obj.updateMatrixWorld();
  if (obj.userData.free) {
    keepAboveFloor(obj);
    obj.updateMatrixWorld();
  } else if (obj.userData.supportId === null) {
    obj.position.y -= obj.position.y + lowestAlong(obj, UP);
    obj.updateMatrixWorld();
  } else {
    const support = byId(obj.userData.supportId);
    const { normal } = anchorWorld(obj, support);
    raycaster.set(obj.position.clone(), normal.clone().negate());
    const hit = raycaster.intersectObject(support, false)[0];
    if (hit) {
      place(obj, hit.point, normal);
      attach(obj, support, hit.point, normal);
    } else {
      dropDown(obj);
    }
  }
  for (const { o, point, normal } of riders) {
    raycaster.set(point.clone().addScaledVector(normal, 0.6), normal.clone().negate());
    raycaster.far = 1.2;
    const hit = raycaster.intersectObject(obj, false)[0];
    raycaster.far = Infinity;
    if (hit) {
      place(o, hit.point, normal);
      attach(o, obj, hit.point, normal);
      followSupport(o);
    } else {
      dropDown(o);
    }
  }
  panesOf(obj).forEach((pane) => fitPane(pane, obj, pane.userData.fit.gap));
}

function surfaceNormal(hit) {
  const n = hit.face.normal.clone()
    .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
  if (n.dot(raycaster.ray.direction) > 0) n.negate();
  return tidyDirection(n, 0.995);
}

// Snap a nearly-straight direction so things sit perfectly flat.
function tidyDirection(n, limit) {
  for (const axis of ['x', 'y', 'z']) {
    if (Math.abs(n[axis]) > limit) {
      const sign = Math.sign(n[axis]);
      n.set(0, 0, 0);
      n[axis] = sign;
    }
  }
  return n;
}

/* ======================================================== glass fitting */

// A gap is stored on its shape as a center plus three half-size arrows.
function makeGap(center, u, v, n) {
  return { c: center.toArray(), u: u.toArray(), v: v.toArray(), n: n.toArray(), order: ++state.gapCount };
}

// Keep gaps in place when a shape's size gets baked in or it is re-centered.
function bakeGaps(obj, scale, offset) {
  app.bakeMounts?.(obj, scale, offset);
  obj.userData.gaps = obj.userData.gaps.map((g) => ({
    ...g,
    c: vec(g.c).multiply(scale).sub(offset).toArray(),
    u: vec(g.u).multiply(scale).toArray(),
    v: vec(g.v).multiply(scale).toArray(),
    n: vec(g.n).multiply(scale).toArray(),
  }));
}

function gapInWorld(owner, gap) {
  owner.updateMatrixWorld();
  const arrow = (a) => vec(a).multiply(owner.scale).applyQuaternion(owner.quaternion);
  return { center: owner.localToWorld(vec(gap.c)), u: arrow(gap.u), v: arrow(gap.v), n: arrow(gap.n) };
}

function freeGaps(pane) {
  const out = [];
  for (const owner of world.children) {
    if (owner === pane) continue;
    owner.userData.gaps.forEach((gap, index) => {
      const taken = world.children.some((o) => o !== pane && o.userData.fit?.owner === owner.userData.id && o.userData.fit.gap === index);
      if (!taken) out.push({ owner, index, gap });
    });
  }
  return out;
}

const newestFreeGap = () => freeGaps(null).sort((a, b) => b.gap.order - a.gap.order)[0] ?? null;

// Resize and turn a pane so it fills a gap exactly.
function fitPane(pane, owner, index) {
  const gap = owner.userData.gaps[index];
  if (!gap) return;
  const g = gapInWorld(owner, gap);
  const size = [g.u.length() * 2, g.v.length() * 2, g.n.length() * 2];
  const x = g.u.clone().normalize();
  const y = g.v.clone().addScaledVector(x, -g.v.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const current = currentSize(pane).toArray();
  if (size.some((s, i) => Math.abs(s - current[i]) > 1e-3) || pane.scale.x !== 1) {
    replaceGeometry(pane, tidy(standardize(box(...size), colorOf(pane))));
    pane.scale.set(1, 1, 1);
  }
  pane.userData.normal = [0, 1, 0];
  setRotation(pane, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)));
  pane.position.copy(g.center);
  pane.updateMatrixWorld();
  Object.assign(pane.userData, {
    supportId: owner.userData.id, anchor: null, anchorNormal: null, param: null,
    fit: { owner: owner.userData.id, gap: index },
  });
}

// While dragging a panel, pointing at an empty gap pops it into place.
function gapUnderPointer(pane) {
  let best = null;
  const blocked = new Set([pane, ...dependentsOf(pane)]);
  for (const { owner, index, gap } of freeGaps(pane)) {
    if (blocked.has(owner)) continue;
    const g = gapInWorld(owner, gap);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(g.n.clone().normalize(), g.center);
    const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) continue;
    const rel = point.clone().sub(g.center);
    const inside = (arrow) => Math.abs(rel.dot(arrow) / arrow.lengthSq()) <= 0.9;
    const distance = point.distanceTo(raycaster.ray.origin);
    if (inside(g.u) && inside(g.v) && (!best || distance < best.distance)) best = { owner, index, distance };
  }
  return best;
}

function fitSelected() {
  const pane = state.selected;
  if (!pane) return;
  const nearest = freeGaps(pane)
    .map((f) => ({ ...f, d: gapInWorld(f.owner, f.gap).center.distanceTo(pane.position) }))
    .filter((f) => !dependentsOf(pane).includes(f.owner))
    .sort((a, b) => a.d - b.d)[0];
  if (!nearest) {
    toast('No empty gap yet. Use Sculpt > Slot or Window to cut one.');
    return;
  }
  pushUndo();
  fitPane(pane, nearest.owner, nearest.index);
  followSupport(pane);
  refreshInspector();
  toast('Fitted into the gap');
}

function clearWorld() {
  select(null);
  for (const o of [...world.children]) {
    o.material.dispose();
    world.remove(o);
  }
}

/* ================================================================= undo */

const history = [];                 // steps that Undo can take back
const future = [];                  // steps that Redo can bring back
const MAX_HISTORY = 40;

// Geometry is never edited after it is saved, so snapshots can share it.
function snapshot() {
  return {
    selectedId: state.selected?.userData.id ?? null,
    items: world.children.map((o) => ({
      geometry: o.geometry,
      position: o.position.clone(),
      quaternion: o.quaternion.clone(),
      scale: o.scale.clone(),
      userData: structuredClone(o.userData),
      parts: o.parts,
    })),
  };
}

function pushUndo(snap = snapshot()) {
  app.revision++;
  history.push(snap);
  if (history.length > MAX_HISTORY) forget([history.shift()]);
  forget(future.splice(0));         // doing something new ends the Redo trail
  updateHistoryButtons();
}

function forget(snaps) {
  for (const snap of snaps) {
    for (const item of snap.items) if (!geometryInUse(item.geometry)) item.geometry.dispose();
  }
}

function updateHistoryButtons() {
  $('#undoBtn').disabled = !history.length;
  $('#redoBtn').disabled = !future.length;
}

// Takes one step from one trail and leaves the present on the other.
function travel(from, to, message) {
  if (gesture || state.busy || !from.length) return;
  to.push(snapshot());
  restore(from.pop());
  updateHistoryButtons();
  toast(message);
}

const undo = () => travel(history, future, 'Undone');
const redo = () => travel(future, history, 'Redone');

// Backs out of an edit that failed, without offering to redo it.
function rollback() {
  if (!history.length) return;
  restore(history.pop());
  updateHistoryButtons();
}

function restore(snap) {
  app.revision++;
  clearWorld();
  for (const item of snap.items) {
    const o = addObject(item.geometry, item.userData.name);
    o.userData = structuredClone(item.userData);
    o.parts = item.parts;
    o.position.copy(item.position);
    o.quaternion.copy(item.quaternion);
    o.scale.copy(item.scale);
    applyLook(o);
    o.updateMatrixWorld();
  }
  select(byId(snap.selectedId) ?? null);
}


  /* ============================================================== pointer */

function aimAt(x, y) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
}
const aim = (event) => aimAt(event.clientX, event.clientY);

function pick(event, exclude) {
  aim(event);
  // hidden and locked things (outliner) cannot be clicked
  const list = world.children.filter((o) => o.visible && !o.userData.locked && !exclude?.has(o));
  const hit = raycaster.intersectObjects(list, false)[0] ?? null;
  // in the flat 2D view a circuit symbol can be clicked anywhere on it
  if (!exclude && isTransformTool() && app.neonCircuit?.on && !app.neonCircuit.covers(hit?.object)) return app.neonCircuit.pickAt(event) ?? hit;
  return hit;
}

const isTransformTool = () => ['move', 'resize', 'rotate'].includes(state.tool);
const isKnife = () => state.tool === 'sculpt' && KNIVES.includes(state.brush);

// Starts whatever a press on the 3D view means. Used by the mouse, touch and hands.
function press(event) {
  // A second finger while drawing or dragging turns the view instead (there is no right button on a phone).
  if (gesture && event.pointerType === 'touch' && !event.isPrimary && gesture.type !== 'view') endGesture({ pointerId: gesture.id }, true);
  if (event.button !== 0 || gesture || state.presenting) return;
  if (state.busy) { event.stopPropagation(); return; }
  if ((state.tool === 'rotate' || gizmoMode) && gizmo.object && gizmo.axis && !event.hand) { controls.enabled = false; return; }
  const start = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };

  const custom = app.pointerTools[state.tool];
  if (!custom && !isTransformTool() && pick(event)?.object.userData.fixture) {
    toast('Switch to Move to use doors and windows.');
    gesture = { ...start, type: 'view' };
    return;
  }
  if (custom) {
    const handler = custom.down(event);
    if (handler) controls.enabled = false;
    gesture = handler ? { ...start, ...handler } : { ...start, type: 'view' };
    return;
  }
  // The line and free-hand knives may start on empty space, like a drawing app.
  if (isKnife() && state.brush !== 'window') {
    controls.enabled = false;
    gesture = { ...start, type: 'knife', path: [[event.clientX, event.clientY]] };
    return;
  }
  const hit = pick(event);
  if (!hit) {
    gesture = { ...start, type: 'view' };
    return;
  }
  controls.enabled = false;
  const base = { ...start, obj: hit.object };
  if (isTransformTool()) {
    if (event.shiftKey || state.multi) {
      // A click picks or unpicks on release; a drag still moves the shapes.
      gesture = { ...base, type: 'move', toggle: true, before: snapshot() };
      return;
    }
    select(hit.object);
    wiggleKick(hit.object);
    gesture = { ...base, type: 'move', before: snapshot() };
  } else if (state.tool === 'hole') {
    gesture = { ...base, type: 'hole' };
  } else if (state.brush === 'window') {
    gesture = { ...base, type: 'window', ...startWindow(hit) };
  } else {
    gesture = { ...base, type: 'sculpt', ...startStroke(hit) };
  }
}

// Registered on the parent in the capture phase so it runs before the camera.
viewport.addEventListener('pointerdown', press, true);

function moveAt(event) {
  lastPointer.x = event.clientX;
  lastPointer.y = event.clientY;
  lastPointer.inside = event.target === renderer.domElement;
  if (gesture && event.pointerId === gesture.id) {
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 5) gesture.moved = true;
    if (gesture.type === 'move' && gesture.moved && gesture.obj.userData.mount) {
      if (!gesture.warned) toast('Doors and windows stay in their wall. Delete it to put it somewhere else.');
      gesture.warned = true;
    } else if (gesture.type === 'move' && gesture.moved) {
      if (gesture.toggle && !gesture.lifted) {
        const { obj } = gesture;
        if (obj !== state.selected && !state.extra.has(obj)) toggleSelect(obj);
        select(obj);
      }
      dragMove(event);
    }
    else if (gesture.type === 'sculpt') continueStroke(event);
    else if (gesture.type === 'knife') drawKnife(event);
    else if (gesture.type === 'window') dragWindow(event);
    else if (gesture.type === 'resize') dragResize(event);
    else if (gesture.type === 'custom') gesture.move(event);
  }
  updateIndicators();
}
window.addEventListener('pointermove', moveAt);

function endGesture(event, cancelled) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const g = gesture;
  gesture = null;
  controls.enabled = true;
  if (g.type === 'view') {
    if (!cancelled && isTransformTool() && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 5) select(null);
  } else if (g.type === 'move') {
    if (g.obj.userData.mount) {
      if (!g.moved && !cancelled) app.toggleFixture(g.obj);     // a click opens or closes it
    } else if (g.moved) {
      app.dropHooks.forEach((hook) => hook(g.obj));
      pushUndo(g.before);
      wiggleKick(g.obj);
      refreshInspector();
    } else if (g.toggle && !cancelled) {
      toggleSelect(g.obj);
    }
  } else if (g.type === 'sculpt') {
    finishStroke(g);
  } else if (g.type === 'knife') {
    clearKnife();
    if (!cancelled && g.moved) (state.brush === 'free' ? freeCut : lineCut)(g.path);
    else if (!cancelled) toast(state.brush === 'free' ? 'Draw a loop around the part to remove.' : 'Drag a line across a shape.');
  } else if (g.type === 'window') {
    preview.visible = false;
    if (!cancelled) (g.done ? g.done(g) : finishWindow(g));
  } else if (g.type === 'custom') {
    g.up(event, cancelled);
  } else if (g.type === 'resize') {
    finishResize(g);
  } else if (!cancelled && !g.moved) {
    const hit = pick(event);
    if (hit && hit.object === g.obj) punchHole(hit);
    hideIndicators();
    return;
  }
  updateIndicators();
}
window.addEventListener('pointerup', (e) => endGesture(e, false));
window.addEventListener('pointercancel', (e) => endGesture(e, true));
renderer.domElement.addEventListener('pointerleave', () => {
  lastPointer.inside = false;
  hideIndicators();
});

// Parts attached together move as one.
function linkedOf(obj) {
  const id = obj.userData.link;
  return id ? world.children.filter((o) => o !== obj && o.userData.link === id && !o.userData.mount) : [];
}

function dragMove(event) {
  const obj = gesture.obj;
  const from = obj.position.clone();
  moveShape(event, obj);
  app.dragHooks.forEach((hook) => hook(obj));
  followSupport(obj);
  // Other picked shapes travel along, keeping their places relative to this one.
  const delta = obj.position.clone().sub(from);
  const riding = new Set(dependentsOf(obj));
  for (const other of new Set([...state.extra, ...linkedOf(obj)])) {
    if (riding.has(other) || delta.lengthSq() === 0) continue;
    attach(other, null);
    other.position.add(delta);
    keepAboveFloor(other);
    other.updateMatrixWorld();
    followSupport(other);
  }
}

function moveShape(event, obj) {
  if (!gesture.lifted) {
    gesture.lifted = true;
    // A fitted pane keeps its shape when pulled out, then stands upright.
    if (obj.userData.fit) attach(obj, null);
    // Where on a floating shape it was grabbed, so it does not jump.
    aimAt(gesture.x, gesture.y);
    gesture.level = new THREE.Plane(UP, -obj.position.y);
    const grabbed = raycaster.ray.intersectPlane(gesture.level, new THREE.Vector3());
    gesture.grab = grabbed ? obj.position.clone().sub(grabbed) : new THREE.Vector3();
    if (gesture.grab.length() > 8) gesture.grab.set(0, 0, 0);
  }
  aim(event);
  // Magnet off (holes and aligned parts): slide level, passing through things.
  if (obj.userData.free) {
    const point = raycaster.ray.intersectPlane(gesture.level, new THREE.Vector3());
    if (!point) return;
    point.add(gesture.grab);
    const limit = app.floorHalf ?? FLOOR_SIZE / 2;
    obj.position.x = THREE.MathUtils.clamp(snapStep === GRID_SNAP ? Math.round(point.x * 10) / 10 : snapTo(point.x), -limit, limit);
    obj.position.z = THREE.MathUtils.clamp(snapStep === GRID_SNAP ? Math.round(point.z * 10) / 10 : snapTo(point.z), -limit, limit);
    obj.updateMatrixWorld();
    attach(obj, null);
    return;
  }
  if (obj.userData.kind === 'panel') {
    const gap = gapUnderPointer(obj);
    if (gap) {
      fitPane(obj, gap.owner, gap.index);
      return;
    }
    if (obj.userData.fit) attach(obj, null);
  }
  const picked = [obj, ...state.extra];
  const blocked = new Set([...picked, ...picked.flatMap(dependentsOf)]);
  const hit = pick(event, blocked);
  if (hit) {
    const normal = surfaceNormal(hit);
    place(obj, hit.point, normal);
    attach(obj, hit.object, hit.point, normal);
  } else {
    const point = raycaster.ray.intersectPlane(new THREE.Plane(UP, 0), new THREE.Vector3());
    if (!point) return;
    const limit = app.floorHalf ?? FLOOR_SIZE / 2;
    point.x = THREE.MathUtils.clamp(snapTo(point.x), -limit, limit);
    point.z = THREE.MathUtils.clamp(snapTo(point.z), -limit, limit);
    place(obj, point, UP);
    attach(obj, null);
  }
}

/* ============================================================ sculpting */

const sculptCache = new WeakMap();   // geometry -> shared-point description

// A shape's geometry with its current width/height/depth applied.
function sizedGeometry(obj) {
  const g = obj.geometry.clone();
  g.scale(obj.scale.x, obj.scale.y, obj.scale.z);
  g.computeBoundingBox();
  return g;
}

function sculptData(obj) {
  const unscaled = obj.scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-6;
  const cached = unscaled && sculptCache.get(obj.geometry);
  if (cached) return { ...cached, points: cached.points.slice() };

  const sized = sizedGeometry(obj);
  const welded = sealSeams(weld(sized));
  const diagonal = sized.boundingBox.getSize(new THREE.Vector3()).length();
  let area = 0;
  const tri = new THREE.Triangle();
  for (let t = 0; t < welded.tris.length; t += 3) {
    tri.a.fromArray(welded.points, welded.tris[t] * 3);
    tri.b.fromArray(welded.points, welded.tris[t + 1] * 3);
    tri.c.fromArray(welded.points, welded.tris[t + 2] * 3);
    area += tri.getArea();
  }
  sized.dispose();
  const mesh = subdivide(welded, Math.max(diagonal / 40, Math.sqrt(area / 6500)));
  return { ...mesh, ...connectivity(mesh.points, mesh.tris) };
}

function startStroke(hit) {
  const obj = hit.object;
  select(obj);
  const before = snapshot();
  obj.updateMatrixWorld();
  // Hit position and direction in the shape's own space (rotation + position only).
  const point = obj.worldToLocal(hit.point.clone()).multiply(obj.scale);
  const normal = surfaceNormal(hit).applyQuaternion(obj.quaternion.clone().invert()).normalize();
  const riders = ridersOf(obj).map((o) => ({ o, ...anchorWorld(o, obj) }));

  const data = sculptData(obj);
  const geometry = buildGeometry(data, data.pointFaces);
  bakeGaps(obj, obj.scale, new THREE.Vector3());
  obj.geometry = geometry;
  obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld();
  if (obj.userData.fit) attach(obj, null);
  obj.userData.param = null;
  obj.userData.part = obj.userData.person = null;
  obj.parts = null;
  for (const r of riders) attach(r.o, obj, r.point, r.normal);

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point);
  const stroke = { before, data, geometry, obj, plane, last: point.clone(), lastWorld: hit.point.clone(), changed: false };

  if (state.brush === 'pull') {
    stroke.grabbed = verticesInBrush(data, point, normal).list;
    stroke.original = data.points.slice();
    if (state.symmetry) stroke.twin = verticesInBrush(data, mirrored(point), mirrored(normal)).list;
  } else if (state.brush !== 'smudge') {
    dab(stroke, point, normal);
  }
  return stroke;
}

// Symmetry: whatever you do on one side also happens on the other, left to right through the middle of the shape.
const mirrored = (v) => new THREE.Vector3(-v.x, v.y, v.z);

// Points inside the brush circle, with a soft edge. Skips the far side of thin parts.
function verticesInBrush(data, center, normal) {
  const radius = +$('#brushSize').value;
  const r2 = radius * radius;
  const { points, pointFaces, tris } = data;
  const list = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < points.length / 3; i++) {
    const dx = points[i * 3] - center.x, dy = points[i * 3 + 1] - center.y, dz = points[i * 3 + 2] - center.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r2) continue;
    let facing = false;
    for (const f of pointFaces[i]) {
      a.fromArray(points, tris[f * 3] * 3);
      b.fromArray(points, tris[f * 3 + 1] * 3);
      c.fromArray(points, tris[f * 3 + 2] * 3);
      n.subVectors(b, a).cross(c.sub(a)).normalize();
      if (n.dot(normal) > -0.3) { facing = true; break; }
    }
    if (!facing) continue;
    const t = 1 - d2 / r2;
    list.push([i, t * t]);
  }
  return { list, radius };
}

function dab(stroke, center, normal, motion) {
  dabOnce(stroke, center, normal, motion);
  if (state.symmetry) dabOnce(stroke, mirrored(center), mirrored(normal), motion && mirrored(motion));
}
function dabOnce(stroke, center, normal, motion) {
  const { data } = stroke;
  const { points, neighbors } = data;
  const { list, radius } = verticesInBrush(data, center, normal);
  const power = +$('#brushPower').value / 10;
  if (state.brush === 'puff' || state.brush === 'dent') {
    const amount = (state.brush === 'puff' ? 1 : -1) * power * radius * 0.12;
    for (const [i, w] of list) {
      points[i * 3] += normal.x * amount * w;
      points[i * 3 + 1] += normal.y * amount * w;
      points[i * 3 + 2] += normal.z * amount * w;
    }
  } else if (state.brush === 'pinch') {           // towards the middle of the brush, along the surface only
    const k = 0.12 + power * 0.22;
    for (const [i, w] of list) {
      const dx = center.x - points[i * 3], dy = center.y - points[i * 3 + 1], dz = center.z - points[i * 3 + 2], up = dx * normal.x + dy * normal.y + dz * normal.z;
      points[i * 3] += (dx - normal.x * up) * w * k;
      points[i * 3 + 1] += (dy - normal.y * up) * w * k;
      points[i * 3 + 2] += (dz - normal.z * up) * w * k;
    }
  } else if (state.brush === 'smudge') {
    const k = Math.min(1, 0.35 + power);
    for (const [i, w] of list) {
      points[i * 3] += motion.x * w * k;
      points[i * 3 + 1] += motion.y * w * k;
      points[i * 3 + 2] += motion.z * w * k;
    }
  } else {
    for (let pass = 0; pass < 2; pass++) {
      const moves = list.map(([i, w]) => {
        let x = 0, y = 0, z = 0;
        for (const j of neighbors[i]) { x += points[j * 3]; y += points[j * 3 + 1]; z += points[j * 3 + 2]; }
        const n = neighbors[i].length || 1;
        const k = Math.min(1, Math.sqrt(w) * (0.25 + power * 0.65));
        return [i, (x / n - points[i * 3]) * k, (y / n - points[i * 3 + 1]) * k, (z / n - points[i * 3 + 2]) * k];
      });
      for (const [i, x, y, z] of moves) { points[i * 3] += x; points[i * 3 + 1] += y; points[i * 3 + 2] += z; }
    }
  }
  if (list.length) updateStrokeGeometry(stroke);
}

function updateStrokeGeometry(stroke) {
  const { data, geometry } = stroke;
  writeNormals(data.points, data.tris, data.pointFaces, geometry.attributes.position.array, geometry.attributes.normal.array);
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  stroke.changed = true;
}

const localDirection = (obj, v) => v.applyQuaternion(obj.quaternion.clone().invert());

function continueStroke(event) {
  const stroke = gesture;
  const obj = stroke.obj;
  aim(event);

  if (state.brush === 'pull') {
    const target = raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3());
    if (!target) return;
    const strength = 0.4 + +$('#brushPower').value * 0.12;
    const motion = localDirection(obj, target.sub(stroke.lastWorld)).multiplyScalar(strength);
    const { points } = stroke.data;
    for (const [i, w] of stroke.grabbed) {
      points[i * 3] = stroke.original[i * 3] + motion.x * w;
      points[i * 3 + 1] = stroke.original[i * 3 + 1] + motion.y * w;
      points[i * 3 + 2] = stroke.original[i * 3 + 2] + motion.z * w;
    }
    for (const [i, w] of stroke.twin ?? []) {      // where both sides meet, each point goes half of each way
      const both = stroke.grabbed.some(([j]) => j === i);
      points[i * 3] = (both ? points[i * 3] : stroke.original[i * 3]) - motion.x * w;
      points[i * 3 + 1] = both ? Math.max(points[i * 3 + 1], stroke.original[i * 3 + 1] + motion.y * w) : stroke.original[i * 3 + 1] + motion.y * w;
      points[i * 3 + 2] = both ? points[i * 3 + 2] : stroke.original[i * 3 + 2] + motion.z * w;
    }
    updateStrokeGeometry(stroke);
    return;
  }

  const hit = raycaster.intersectObject(obj, false)[0];
  if (!hit) return;
  const point = obj.worldToLocal(hit.point.clone());
  const normal = localDirection(obj, surfaceNormal(hit)).normalize();
  const size = +$('#brushSize').value;
  if (point.distanceTo(stroke.last) < size * 0.18) return;
  const motion = point.clone().sub(stroke.last).clampLength(0, size * 0.6);
  dab(stroke, state.brush === 'smudge' ? stroke.last : point, normal, motion);
  stroke.last.copy(point);
}

// Holding still keeps puffing, denting or smoothing.
setInterval(() => {
  if (gesture?.type !== 'sculpt' || !['puff', 'dent', 'smooth', 'pinch'].includes(state.brush)) return;
  aimAt(lastPointer.x, lastPointer.y);
  const hit = raycaster.intersectObject(gesture.obj, false)[0];
  if (!hit) return;
  const point = gesture.obj.worldToLocal(hit.point.clone());
  dab(gesture, point, localDirection(gesture.obj, surfaceNormal(hit)).normalize());
}, 120);

function finishStroke(stroke) {
  const obj = stroke.obj;
  if (!stroke.changed) {
    // Nothing moved: put the original shape back.
    const original = stroke.before.items[world.children.indexOf(obj)];
    stroke.geometry.dispose();
    obj.geometry = original.geometry;
    obj.scale.copy(original.scale);
    for (const item of stroke.before.items) byId(item.userData.id).userData = structuredClone(item.userData);
    refreshInspector();
    return;
  }
  pushUndo(stroke.before);
  reshape(obj, () => {
    const offset = centerGeometry(stroke.geometry);
    obj.position.add(offset.clone().applyQuaternion(obj.quaternion));
    bakeGaps(obj, new THREE.Vector3(1, 1, 1), offset);
    const { points } = stroke.data;
    for (let i = 0; i < points.length; i += 3) {
      points[i] -= offset.x; points[i + 1] -= offset.y; points[i + 2] -= offset.z;
    }
    sculptCache.set(stroke.geometry, stroke.data);
  });
  wiggleKick(obj, 0.5);
  refreshInspector();
}

/* ================================================================ knife */

// Shows a busy message and lets the screen repaint before heavy work.
async function working(label, job) {
  state.busy = true;
  $('#busyText').textContent = label;
  $('#busy').hidden = false;
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  try {
    await job();          // a job may be async (scapes build in the background)
  } catch (error) {
    console.error(error);
    toast('That cut was too tricky. Try a slightly different one.');
  } finally {
    state.busy = false;
    $('#busy').hidden = true;
  }
}

// Subtract `cutter` from a shape given in its sized local space.
function carveShape(sized, cutter, shade) {
  const tool = standardize(cutter, shade);
  const raw = csg(sized, tool, SUBTRACTION);
  const mesh = sealSeams(weld(raw));
  tool.dispose();
  raw.dispose();
  cutter.dispose();
  return mesh.tris.length < 12 ? null : buildGeometry(mesh);
}

// Swap in a cut result while keeping position, gaps and riders correct.
function applyCut(obj, result, gap) {
  reshape(obj, () => {
    const offset = centerGeometry(result);
    bakeGaps(obj, obj.scale, offset);
    if (gap) {
      obj.userData.gaps.push(makeGap(gap.center.clone().sub(offset), gap.u, gap.v, gap.n));
    }
    if (obj.userData.fit) attach(obj, null);
    obj.userData.param = null;
    obj.userData.part = obj.userData.person = null;
    obj.parts = null;
    replaceGeometry(obj, result);
    obj.scale.set(1, 1, 1);
    obj.position.add(offset.clone().applyQuaternion(obj.quaternion));
  });
}

function cut(obj, cutter, { message, gap, otherCutter } = {}) {
  return working('Cutting', () => {
    const sized = sizedGeometry(obj);
    const shade = colorOf(obj).multiplyScalar(0.6);      // darker so the cut shows
    const result = carveShape(sized, cutter, shade);
    const other = otherCutter ? carveShape(sized, otherCutter, shade) : null;
    sized.dispose();
    if (!result) {
      toast('That would remove the whole shape. Try a smaller cut.');
      return;
    }
    pushUndo();
    const start = { position: obj.position.clone(), quaternion: obj.quaternion.clone() };
    applyCut(obj, result, gap);
    if (other) {
      const offset = centerGeometry(other);
      const piece = addObject(other, `${obj.userData.name} piece`, {
        own: obj.quaternion.toArray(), opacity: obj.userData.opacity, jiggle: obj.userData.jiggle, credit: obj.userData.credit,
      });
      orient(piece);
      piece.position.copy(offset.applyQuaternion(start.quaternion)).add(start.position);
      // Slide the loose piece clear of the original, then let it fall.
      const side = piece.position.clone().sub(obj.position).setY(0);
      if (side.lengthSq() < 0.01) side.set(1, 0, 0);
      side.normalize();
      const reach = worldBox(obj).getSize(new THREE.Vector3()).dot(new THREE.Vector3(Math.abs(side.x), 0, Math.abs(side.z)));
      piece.position.addScaledVector(side, reach + 0.4);
      dropDown(piece);
    }
    select(obj);
    wiggleKick(obj, 0.5);
    toast(message);
  });
}

function drawKnife(event) {
  const path = gesture.path;
  const last = path[path.length - 1];
  if (state.brush === 'free') {
    // The pen trails a little behind the pointer, so a shaky hand still draws a smooth curve.
    const follow = event.hand ? 0.22 : 0.5;
    const points = event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event];
    const pen = gesture.pen ??= [last[0], last[1]];
    for (const p of points) {
      pen[0] += (p.clientX - pen[0]) * follow;
      pen[1] += (p.clientY - pen[1]) * follow;
      const end = path[path.length - 1];
      if (Math.hypot(pen[0] - end[0], pen[1] - end[1]) >= 3) path.push([pen[0], pen[1]]);
    }
  } else {
    path[1] = [event.clientX, event.clientY];
  }
  const rect = stage.getBoundingClientRect();
  const d = state.brush === 'free' ? curvePath(path, rect) : path.map(([x, y], i) => `${i ? 'L' : 'M'}${x - rect.left} ${y - rect.top}`).join(' ');
  $('#knifePath').setAttribute('d', d);
  $('#knifePath').style.strokeWidth = state.brush === 'slot' ? '9' : '2.5';
  $('#knife').hidden = false;
  $('#knife').style.display = 'block';
}

// A smooth curve through the points (each point is the middle of a curved piece), closed at the end.
function curvePath(path, rect) {
  const p = path.map(([x, y]) => [x - rect.left, y - rect.top]);
  if (p.length < 3) return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${mid(p[p.length - 1], p[0]).join(' ')}`;
  for (let i = 0; i < p.length; i++) {
    const m = mid(p[i], p[(i + 1) % p.length]);
    d += ` Q${p[i][0]} ${p[i][1]} ${m[0]} ${m[1]}`;
  }
  return `${d} Z`;
}

function clearKnife() {
  $('#knifePath').setAttribute('d', '');
  $('#knife').style.display = 'none';
}

// Which shape did the stroke go over? The picked one wins if it was touched.
function strokeTarget(samples) {
  const found = new Map();
  for (const [x, y] of samples) {
    aimAt(x, y);
    const hit = raycaster.intersectObjects(world.children.filter((o) => !o.userData.fixture), false)[0];
    if (!hit) continue;
    if (!found.has(hit.object)) found.set(hit.object, []);
    found.get(hit.object).push({ point: hit.point.clone(), normal: surfaceNormal(hit) });
  }
  if (found.has(state.selected)) return [state.selected, found.get(state.selected)];
  return [...found].sort((a, b) => b[1].length - a[1].length)[0] ?? [null, []];
}

const slab = (n, from, to, reach) => {
  const g = new THREE.BoxGeometry(reach, to - from, reach);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, n));
  const c = n.clone().multiplyScalar((from + to) / 2);
  return g.translate(c.x, c.y, c.z);
};

function axisPair(n) {
  const helper = Math.abs(n.y) < 0.9 ? UP : new THREE.Vector3(0, 0, 1);
  const u = new THREE.Vector3().crossVectors(helper, n).normalize();
  return [u, new THREE.Vector3().crossVectors(n, u)];
}

// Work out the flat cut described by a line drawn on the screen.
function linePlane(a, b) {
  const samples = Array.from({ length: 19 }, (_, i) => [a[0] + (b[0] - a[0]) * (i / 18), a[1] + (b[1] - a[1]) * (i / 18)]);
  const [obj, hits] = strokeTarget(samples);
  if (!obj) return null;
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const toLocal = (p) => p.clone().sub(obj.position).applyQuaternion(inverse);

  aimAt(...a);
  const first = raycaster.ray.direction.clone();
  aimAt(...b);
  let normal = new THREE.Vector3().crossVectors(first, raycaster.ray.direction).normalize();
  let through = camera.position.clone();

  if ($('#straight').checked && hits.length > 1) {
    // Cut straight into the side the line was drawn on.
    const sides = hits.map((h) => hits.filter((o) => o.normal.dot(h.normal) > 0.8));
    const side = sides.sort((x, y) => y.length - x.length)[0];
    const along = side[side.length - 1].point.clone().sub(side[0].point);
    const face = side.reduce((sum, h) => sum.add(h.normal), new THREE.Vector3()).normalize();
    const straight = new THREE.Vector3().crossVectors(along, face);
    if (side.length > 1 && straight.lengthSq() > 1e-4) {
      normal = straight.normalize();
      through = side.reduce((sum, h) => sum.add(h.point), new THREE.Vector3()).divideScalar(side.length);
    }
  }
  const n = normal.applyQuaternion(inverse).normalize();
  // A nearly level or upright cut becomes exactly level or upright.
  if ($('#straight').checked) tidyDirection(n, Math.cos(THREE.MathUtils.degToRad(30)));
  return { obj, n, d: n.dot(toLocal(through)) };
}

function lineCut(path) {
  const plane = path.length > 1 && linePlane(path[0], path[1]);
  if (!plane) {
    toast('Draw the line across a shape.');
    return;
  }
  let { obj, n, d } = plane;
  const sized = sizedGeometry(obj);
  const reach = sized.boundingBox.getSize(new THREE.Vector3()).length() * 4 + 2;
  const p = sized.attributes.position;
  const [u, v] = axisPair(n);
  const tri = new THREE.Triangle();
  let min = Infinity, max = -Infinity, above = 0, below = 0;
  const section = new THREE.Box2();
  for (let i = 0; i < p.count; i += 3) {
    tri.setFromAttributeAndIndices(p, i, i + 1, i + 2);
    const corners = [tri.a, tri.b, tri.c];
    const heights = corners.map((c) => c.dot(n));
    min = Math.min(min, ...heights);
    max = Math.max(max, ...heights);
    if ((heights[0] + heights[1] + heights[2]) / 3 > d) above += tri.getArea(); else below += tri.getArea();
    // Record the outline where the cut passes through the surface.
    for (let k = 0; k < 3; k++) {
      const h0 = heights[k] - d, h1 = heights[(k + 1) % 3] - d;
      if ((h0 < 0) === (h1 < 0)) continue;
      const q = corners[k].clone().lerp(corners[(k + 1) % 3], h0 / (h0 - h1));
      section.expandByPoint(new THREE.Vector2(q.dot(u), q.dot(v)));
    }
  }
  sized.dispose();
  if (d <= min + 0.02 || d >= max - 0.02) {
    toast('Draw the line across the middle of the shape.');
    return;
  }

  if (state.brush === 'slot') {
    const width = +$('#slotWidth').value;
    const mid = section.getCenter(new THREE.Vector2());
    const size = section.getSize(new THREE.Vector2());
    const gap = {
      center: n.clone().multiplyScalar(d).addScaledVector(u, mid.x).addScaledVector(v, mid.y),
      u: u.clone().multiplyScalar(size.x / 2), v: v.clone().multiplyScalar(size.y / 2), n: n.clone().multiplyScalar(width / 2),
    };
    cut(obj, slab(n, d - width / 2, d + width / 2, reach), { gap, message: 'Gap cut. Add a Glass Pane to fill it.' });
    return;
  }
  // Slice: the smaller side comes off.
  const removeAbove = above <= below;
  const upper = slab(n, d, d + reach, reach);
  const lower = slab(n, d - reach, d, reach);
  cut(obj, removeAbove ? upper : lower, {
    message: $('#keepBoth').checked ? 'Sliced into two pieces' : 'Sliced off',
    otherCutter: $('#keepBoth').checked ? (removeAbove ? lower : upper) : null,
  });
  if (!$('#keepBoth').checked) (removeAbove ? lower : upper).dispose();
}

const insideLoop = (x, y, loop) => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

function crossesItself(loop) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < loop.length; i++) {
    for (let j = i + 2; j < loop.length; j++) {
      if (i === 0 && j === loop.length - 1) continue;
      const a = loop[i], b = loop[i + 1], c = loop[j], d = loop[(j + 1) % loop.length];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
    }
  }
  return false;
}

// The smallest rubber-band outline around the points, used for tangled loops.
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

// Rounds the drawn loop off and spaces its points evenly, so curves stay curves.
function smoothLoop(path) {
  let loop = path.filter((p, i) => !i || Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 0.5);
  if (loop.length < 3) return loop;
  for (let round = 0; round < 2; round++) {
    const next = [];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    loop = next;
  }
  let length = 0;
  for (let i = 0; i < loop.length; i++) length += Math.hypot(loop[(i + 1) % loop.length][0] - loop[i][0], loop[(i + 1) % loop.length][1] - loop[i][1]);
  const step = Math.max(5, length / 180);
  const out = [loop[0]];
  let carried = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = step - carried;
    while (at <= seg) { out.push([a[0] + ((b[0] - a[0]) * at) / seg, a[1] + ((b[1] - a[1]) * at) / seg]); at += step; }
    carried = seg - (at - step);
  }
  return out.length >= 3 ? out : loop;
}

const loopArea = (loop) => Math.abs(loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

// A loop that crosses itself (an overshoot when closing a circle, a figure eight) keeps its biggest clean piece.
function untangle(loop) {
  for (let round = 0; round < 6 && crossesItself(loop); round++) {
    let best = null;
    const n = loop.length;
    for (let i = 0; i < n && !best; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const a = loop[i], b = loop[i + 1], c = loop[j], d = loop[(j + 1) % n];
        const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
        const denom = r[0] * s[1] - r[1] * s[0];
        if (!denom) continue;
        const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / denom;
        const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / denom;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const cross = [a[0] + r[0] * t, a[1] + r[1] * t];
        const inner = [cross, ...loop.slice(i + 1, j + 1)];
        const outer = [cross, ...loop.slice(j + 1), ...loop.slice(0, i + 1)];
        best = loopArea(inner) >= loopArea(outer) ? inner : outer;
        break;
      }
    }
    if (!best || best.length < 3) break;
    loop = best;
  }
  return loop;
}

// Free cut: everything inside the drawn loop is removed, straight through.
function freeCut(path) {
  let loop = smoothLoop(path);
  if (loop.length < 3) {
    toast('Draw a loop around the part to remove.');
    return;
  }
  if (crossesItself(loop)) loop = untangle(loop);
  if (crossesItself(loop)) loop = hull(loop);
  const xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
  const samples = [];
  for (let i = 0; i <= 5; i++) {
    for (let j = 0; j <= 5; j++) {
      const x = Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 5;
      const y = Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 5;
      if (insideLoop(x, y, loop)) samples.push([x, y]);
    }
  }
  const [obj] = strokeTarget([...samples, ...loop.filter((_, i) => i % 4 === 0)]);
  if (!obj) {
    toast('Draw the loop over a shape.');
    return;
  }
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const sphere = new THREE.Sphere();
  worldBox(obj).getBoundingSphere(sphere);
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const depth = sphere.center.clone().sub(camera.position).dot(forward);
  const ring = (distance) => loop.map(([x, y]) => {
    aimAt(x, y);
    const dir = raycaster.ray.direction;
    return camera.position.clone().addScaledVector(dir, distance / dir.dot(forward)).sub(obj.position).applyQuaternion(inverse);
  });
  const near = ring(Math.max(0.2, depth - sphere.radius - 0.5));
  const far = ring(depth + sphere.radius + 0.5);
  const flat = loop.map(([x, y]) => new THREE.Vector2(x, -y));
  const corners = [];
  const push = (...p) => p.forEach((q) => corners.push(q.x, q.y, q.z));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
    const ccw = (flat[b].x - flat[a].x) * (flat[c].y - flat[a].y) - (flat[b].y - flat[a].y) * (flat[c].x - flat[a].x) > 0;
    const [i, j, k] = ccw ? [a, b, c] : [a, c, b];
    push(near[i], near[j], near[k]);
    push(far[i], far[k], far[j]);
  }
  const ccwLoop = !THREE.ShapeUtils.isClockWise(flat);
  for (let i = 0; i < loop.length; i++) {
    const a = ccwLoop ? i : (i + 1) % loop.length;
    const b = ccwLoop ? (i + 1) % loop.length : i;
    push(near[a], far[a], far[b]);
    push(near[a], far[b], near[b]);
  }
  // Make sure the cutter's surface faces outward.
  let volume = 0;
  const t = new THREE.Triangle();
  for (let i = 0; i < corners.length; i += 9) {
    t.a.fromArray(corners, i); t.b.fromArray(corners, i + 3); t.c.fromArray(corners, i + 6);
    volume += t.a.dot(t.b.clone().cross(t.c));
  }
  if (volume < 0) {
    for (let i = 0; i < corners.length; i += 9) {
      for (let k = 0; k < 3; k++) [corners[i + 3 + k], corners[i + 6 + k]] = [corners[i + 6 + k], corners[i + 3 + k]];
    }
  }
  const cutter = new THREE.BufferGeometry();
  cutter.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  cutter.computeVertexNormals();
  cut(obj, cutter, { message: 'Trimmed' });
}

/* ---------------------------------------------------------- window cut */

function startWindow(hit) {
  const obj = hit.object;
  select(obj);
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const normal = tidyDirection(surfaceNormal(hit).applyQuaternion(inverse).normalize(), 0.97);
  const origin = hit.point.clone().sub(obj.position).applyQuaternion(inverse);
  const [u, v] = axisPair(normal);
  return { normal, origin, u, v, du: 0, dv: 0 };
}

function windowBox(g, outside, inside) {
  const center = g.origin.clone().addScaledVector(g.u, g.du / 2).addScaledVector(g.v, g.dv / 2)
    .addScaledVector(g.normal, (outside - inside) / 2);
  const geometry = new THREE.BoxGeometry(Math.max(0.02, Math.abs(g.du)), Math.max(0.02, Math.abs(g.dv)), outside + inside);
  geometry.applyMatrix4(new THREE.Matrix4().makeBasis(g.u, g.v, g.normal));
  return geometry.translate(center.x, center.y, center.z);
}

function dragWindow(event) {
  const g = gesture;
  aim(event);
  const inverse = g.obj.quaternion.clone().invert();
  const ray = new THREE.Ray(
    raycaster.ray.origin.clone().sub(g.obj.position).applyQuaternion(inverse),
    raycaster.ray.direction.clone().applyQuaternion(inverse));
  const point = ray.intersectPlane(new THREE.Plane(g.normal, -g.normal.dot(g.origin)), new THREE.Vector3());
  if (!point) return;
  point.sub(g.origin);
  g.du = point.dot(g.u);
  g.dv = point.dot(g.v);
  preview.geometry.dispose();
  preview.geometry = windowBox(g, 0.04, 0.04);
  preview.position.copy(g.obj.position);
  preview.quaternion.copy(g.obj.quaternion);
  preview.visible = true;
}

// How thick the shape is going straight in from a point on its surface.
function thicknessAt(obj, worldPoint, inward) {
  const probe = new THREE.Raycaster(worldPoint.clone().addScaledVector(inward, 0.003), inward);
  const side = obj.material.side;
  obj.material.side = THREE.DoubleSide;
  const exit = probe.intersectObject(obj, false)[0];
  obj.material.side = side;
  return exit ? exit.distance + 0.003 : null;
}

function finishWindow(g) {
  if (Math.abs(g.du) < 0.15 || Math.abs(g.dv) < 0.15) {
    toast('Drag across a side of the shape to draw the window.');
    return;
  }
  const obj = g.obj;
  const inward = g.normal.clone().negate().applyQuaternion(obj.quaternion);
  const toWorld = (p) => p.clone().applyQuaternion(obj.quaternion).add(obj.position);
  const middle = g.origin.clone().addScaledVector(g.u, g.du / 2).addScaledVector(g.v, g.dv / 2);
  const depth = thicknessAt(obj, toWorld(middle), inward) ?? thicknessAt(obj, toWorld(g.origin), inward) ?? 0.3;
  const pane = Math.min(depth, 0.12);
  const gap = {
    center: middle.clone().addScaledVector(g.normal, -depth / 2),
    u: g.u.clone().multiplyScalar(Math.abs(g.du) / 2),
    v: g.v.clone().multiplyScalar(Math.abs(g.dv) / 2),
    n: g.normal.clone().multiplyScalar(pane / 2),
  };
  return cut(obj, windowBox(g, 0.08, depth + 0.012), { gap, message: 'Window cut. Add a Glass Pane to fill it.' });
}

/* ------------------------------------------------------------ hole punch */

function holeCutter(hit) {
  const obj = hit.object;
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const point = hit.point.clone().sub(obj.position).applyQuaternion(inverse);
  const normal = surfaceNormal(hit).applyQuaternion(inverse).normalize();
  const radius = +$('#holeSize').value / 2;
  let depth = worldBox(obj).getSize(new THREE.Vector3()).length() + 1;
  if (state.holeDepth === 'half') depth = (thicknessAt(obj, hit.point, surfaceNormal(hit).negate()) ?? 1) / 2;
  const outside = Math.max(0.3, radius);
  const length = depth + outside;
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 48);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal));
  const center = point.addScaledVector(normal, outside - length / 2);
  return geometry.translate(center.x, center.y, center.z);
}

const punchHole = (hit) => cut(hit.object, holeCutter(hit), { message: 'Hole punched' });

/* ---------------------------------------------------- brush + previews */

function hideIndicators() {
  $('#brushCursor').hidden = true;
  brushRing.visible = false;
  if (gesture?.type !== 'window') preview.visible = false;
}

function updateIndicators() {
  if (state.presenting) return;
  const clay = state.tool === 'sculpt' && CLAY.includes(state.brush);
  const holing = state.tool === 'hole';
  const sculpting = gesture?.type === 'sculpt';
  if ((!clay && !holing) || (!lastPointer.inside && !sculpting) || gesture?.type === 'view' || state.busy) {
    hideIndicators();
    return;
  }
  aimAt(lastPointer.x, lastPointer.y);
  const hit = raycaster.intersectObjects(world.children, false)[0];
  if (clay) {
    preview.visible = false;
    const radius = +$('#brushSize').value;
    const distance = hit ? hit.distance : camera.position.distanceTo(controls.target);
    const pixels = (radius / (distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * (viewport.clientHeight / 2);
    const rect = stage.getBoundingClientRect();
    Object.assign($('#brushCursor').style, {
      left: `${lastPointer.x - rect.left}px`, top: `${lastPointer.y - rect.top}px`,
      width: `${pixels * 2}px`, height: `${pixels * 2}px`,
    });
    $('#brushCursor').hidden = false;
    brushRing.visible = !!hit;
    if (hit) {
      const n = surfaceNormal(hit);
      brushRing.position.copy(hit.point).addScaledVector(n, 0.02);
      brushRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      brushRing.scale.setScalar(radius);
    }
    return;
  }
  $('#brushCursor').hidden = true;
  brushRing.visible = false;
  preview.visible = !!hit && !gesture?.moved;
  if (!preview.visible) return;
  preview.geometry.dispose();
  preview.geometry = holeCutter(hit);
  preview.position.copy(hit.object.position);
  preview.quaternion.copy(hit.object.quaternion);
}

/* ====================================================== resize + rotate */

function currentSize(obj) {
  if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
  return obj.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(obj.scale);
}

// Set one of width (0), height (1) or depth (2) to an exact size.
function setDimension(obj, axis, value) {
  const size = THREE.MathUtils.clamp(value, 0.1, 40);
  const { param } = obj.userData;
  if (param) {
    param.size[axis] = size;
    replaceGeometry(obj, PARAMETRIC[param.kind](param.size, param.color));
    obj.scale.set(1, 1, 1);
  } else {
    const key = 'xyz'[axis];
    obj.scale[key] *= size / currentSize(obj)[key];
  }
}

// The first time a shape is resized or turned, how it started is remembered so
// Reset (Ctrl+Shift+D) can bring it back. A new geometry (sculpting, cutting) starts over.
function rememberHome(obj) {
  obj.userData.home = { size: currentSize(obj).toArray(), quat: obj.quaternion.toArray(), gid: obj.geometry.uuid };
}

function validHome(obj) {
  const home = obj.userData.home;
  return !!home && (!!obj.userData.param || home.gid === obj.geometry.uuid);
}

function canReset(obj) {
  if (!validHome(obj) || obj.userData.fit || obj.userData.fixture) return false;
  const { size, quat } = obj.userData.home;
  const now = currentSize(obj).toArray();
  const turn = 1 - Math.abs(obj.quaternion.dot(new THREE.Quaternion().fromArray(quat)));
  return turn > 1e-6 || size.some((v, i) => Math.abs(v - now[i]) > 1e-3);
}

function resetShape(obj) {
  const { size, quat } = obj.userData.home;
  adjust(obj, () => {
    setRotation(obj, new THREE.Quaternion().fromArray(quat));
    size.forEach((value, axis) => setDimension(obj, axis, value));
  });
}

// Change size or angle while keeping the touching side where it is.
function adjust(obj, change) {
  if (!validHome(obj)) rememberHome(obj);
  const normal = getNormal(obj);
  const contact = obj.position.dot(normal) + lowestAlong(obj, normal);
  change();
  obj.updateMatrixWorld();
  obj.position.addScaledVector(normal, contact - (obj.position.dot(normal) + lowestAlong(obj, normal)));
  keepAboveFloor(obj);
  obj.updateMatrixWorld();
  followSupport(obj);
}

function isLocked(obj) {
  if (!obj.userData.fit) return false;
  toast('This pane is fitted in a gap. Drag it out to resize or rotate it.');
  return true;
}

const handles = [];
// No bottom handle: shapes rest on that side.
for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [2, 1], [2, -1], [3, 1]]) {
  const el = document.createElement('button');
  el.className = axis === 3 ? 'handle all' : `handle axis${axis}`;
  el.dataset.tip = axis === 3 ? 'Drag to make the whole shape bigger or smaller.' : 'Drag to stretch this side.';
  el.setAttribute('aria-label', el.dataset.tip);
  el.innerHTML = axis === 3 ? `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.resize}</svg>` : '';
  el.addEventListener('pointerdown', (event) => startResize(event, axis, sign));
  $('#handles').append(el);
  handles.push({ el, axis, sign });
}

function handlePosition(obj, axis, sign) {
  const half = currentSize(obj).multiplyScalar(0.5);
  const local = axis === 3 ? half.clone() : new THREE.Vector3().setComponent(axis, half.getComponent(axis) * sign);
  return local.applyQuaternion(obj.quaternion).add(obj.position);
}

function screenPosition(world3) {
  const p = world3.clone().project(camera);
  const rect = renderer.domElement.getBoundingClientRect();
  return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, visible: p.z < 1 };
}

function updateHandles() {
  const obj = state.selected;
  const show = state.tool === 'resize' && obj && !obj.userData.fit && !obj.userData.mount && !state.presenting;
  $('#handles').hidden = !show;
  if (!show) return;
  const rect = stage.getBoundingClientRect();
  for (const { el, axis, sign } of handles) {
    const face = handlePosition(obj, axis, sign);
    // Float each dot a little outside its side so dots never pile up on thin shapes.
    const out = face.clone().sub(obj.position).normalize();
    if (axis !== 3) out.set(0, 0, 0).setComponent(axis, sign).applyQuaternion(obj.quaternion);
    const s = screenPosition(face.addScaledVector(out, camera.position.distanceTo(obj.position) * 0.028));
    el.hidden = !s.visible;
    el.style.transform = `translate(${s.x - rect.left}px, ${s.y - rect.top}px) translate(-50%, -50%)`;
  }
}

// Distance along a line (through `origin`) closest to the pointer ray.
function alongAxis(origin, direction) {
  const w = raycaster.ray.origin.clone().sub(origin);
  const b = raycaster.ray.direction.dot(direction);
  const d = raycaster.ray.direction.dot(w);
  const e = direction.dot(w);
  return Math.abs(1 - b * b) < 0.01 ? 0 : (e - b * d) / (1 - b * b);
}

function startResize(event, axis, sign) {
  const obj = state.selected;
  if (event.button !== 0 || gesture || state.busy || !obj) return;
  event.preventDefault();
  event.stopPropagation();
  controls.enabled = false;
  const g = {
    type: 'resize', id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
    obj, axis, sign, before: snapshot(), size: currentSize(obj), position: obj.position.clone(),
  };
  if (obj.userData.param) obj.userData.param = structuredClone(obj.userData.param);
  if (axis === 3) {
    const c = screenPosition(obj.position);
    g.center = c;
    g.start = Math.max(10, Math.hypot(event.clientX - c.x, event.clientY - c.y));
  } else {
    g.direction = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(obj.quaternion);
    g.origin = handlePosition(obj, axis, sign);
    aim(event);
    g.start = alongAxis(g.origin, g.direction);
  }
  gesture = g;
}

function dragResize(event) {
  const g = gesture;
  const obj = g.obj;
  if (g.axis === 3) {
    const factor = Math.max(0.1, Math.hypot(event.clientX - g.center.x, event.clientY - g.center.y) / g.start);
    adjust(obj, () => [0, 1, 2].forEach((i) => setDimension(obj, i, g.size.getComponent(i) * factor)));
  } else {
    aim(event);
    const old = g.size.getComponent(g.axis);
    const size = Math.max(0.1, Math.round((old + alongAxis(g.origin, g.direction) - g.start) * 10) / 10);
    setDimension(obj, g.axis, size);
    // Keep the opposite side still, like stretching a box in a drawing app.
    obj.position.copy(g.position).addScaledVector(g.direction, (currentSize(obj).getComponent(g.axis) - old) / 2);
    keepAboveFloor(obj);
    obj.updateMatrixWorld();
    followSupport(obj);
  }
  refreshInspector();
}

function finishResize(g) {
  if (!g.moved) return;
  pushUndo(g.before);
  settle(g.obj);
  wiggleKick(g.obj, 0.6);
  refreshInspector();
}

// Nothing is allowed to be left hanging in mid-air.
function settle(obj) {
  if (obj.userData.fit || obj.userData.free) return;
  const support = byId(obj.userData.supportId);
  if (!support) {
    if (obj.position.y + lowestAlong(obj, UP) > 0.01) dropDown(obj);
    return;
  }
  const { point, normal } = anchorWorld(obj, support);
  obj.position.addScaledVector(normal, point.dot(normal) - (obj.position.dot(normal) + lowestAlong(obj, normal)));
  obj.updateMatrixWorld();
  followSupport(obj);
}

// The on-object gizmo: rotation arcs with the Rotate tool, and from the action pill red, green
// and blue move arrows, rotation arcs or scale handles on whatever is picked.
let gizmoMode = null;               // 'translate' | 'rotate' | 'scale' from the pill, or null
gizmo.setTranslationSnap(GRID_SNAP);
app.setSnapStep = (step) => { snapStep = step; gizmo.setTranslationSnap(step > 0 ? step : null); };
app.getSnapStep = () => snapStep;
function syncGizmo() {
  const obj = state.selected;
  const mode = state.tool === 'rotate' ? 'rotate' : gizmoMode;
  if (mode && obj && !obj.userData.fit && !obj.userData.mount && !state.presenting) {
    gizmo.setMode(mode);
    gizmo.setSpace(mode === 'translate' ? 'world' : 'local');
    gizmo.attach(obj);
  } else gizmo.detach();
}
function setGizmoMode(mode) {
  gizmoMode = mode;
  syncGizmo();
}

let turning = null;
gizmo.addEventListener('mouseDown', () => {
  const obj = gizmo.object;
  const normal = getNormal(obj);
  if (gizmo.mode === 'scale' && !validHome(obj)) rememberHome(obj);
  turning = { before: snapshot(), position: obj.position.clone(), contact: obj.position.dot(normal) + lowestAlong(obj, normal) };
  controls.enabled = false;
});
gizmo.addEventListener('objectChange', () => {
  const obj = gizmo.object;
  if (!turning || !obj) return;
  const normal = getNormal(obj);
  if (gizmo.mode === 'translate') {
    // lifted off whatever it stood on; it never sinks below the floor
    attach(obj, null);
    keepAboveFloor(obj);
  } else {
    // turning or resizing keeps the touching side where it was
    if (gizmo.mode === 'rotate') setRotation(obj, obj.quaternion.clone());
    else obj.scale.set(...obj.scale.toArray().map((s) => THREE.MathUtils.clamp(s, 0.05, 40)));
    obj.position.copy(turning.position);
    obj.position.addScaledVector(normal, turning.contact - (obj.position.dot(normal) + lowestAlong(obj, normal)));
    keepAboveFloor(obj);
  }
  obj.updateMatrixWorld();
  turning.changed = true;
  followSupport(obj);
  refreshInspector();
});
gizmo.addEventListener('mouseUp', () => {
  controls.enabled = true;
  const obj = gizmo.object;
  if (turning?.changed && obj) {
    // shapes rebuilt from sizes keep even walls: bake the new size into them
    if (gizmo.mode === 'scale' && obj.userData.param) {
      const size = currentSize(obj).toArray();
      for (let axis = 0; axis < 3; axis++) setDimension(obj, axis, size[axis]);
      followSupport(obj);
    }
    pushUndo(turning.before);
    wiggleKick(obj, 0.6);
  }
  turning = null;
});


/* =============================================================== wiggle */

const motion = new WeakMap();

function motionOf(obj) {
  if (!motion.has(obj)) {
    motion.set(obj, { offset: new THREE.Vector3(), speed: new THREE.Vector3(), energy: 0, last: obj.position.clone() });
  }
  return motion.get(obj);
}

function wiggleKick(obj, strength = 1) {
  if (!obj?.userData.jiggle) return;
  const m = motionOf(obj);
  m.speed.y += 2.2 * strength;
  m.energy = Math.min(0.22, m.energy + 0.1 * strength);
}

const MODES = { sheet: 1, cable: 2, jelly: 3 };

// The wiggle runs on the graphics card, so the real shape never changes.
const shakes = new WeakMap();
app.wobble = (obj) => {
  const mode = MODES[obj.userData.jiggle]; if (!mode) { shakes.delete(obj); return null; }
  let u = shakes.get(obj); if (u?.mode === mode) return u.node;
  u = { mode, time: uniform(0), energy: uniform(0), offset: uniform(new THREE.Vector3()), centre: uniform(new THREE.Vector3()), half: uniform(new THREE.Vector3(1, 1, 1)) };
  u.node = Fn(() => {
    const p = positionLocal, rel = p.sub(u.centre).div(u.half.max(0.001)).toVar(), e = u.energy, t = u.time;
    if (mode === 1) { const w = clamp(length(rel.xz).div(1.2), 0, 1).toVar(); return p.add(u.offset.mul(w).mul(w)).add(vec3(0, sin(t.mul(13).add(rel.x.mul(5)).add(rel.z.mul(3))).mul(e).mul(w), 0)); }
    if (mode === 2) { const w = clamp(float(1).sub(rel.x.mul(rel.x)), 0, 1).toVar(); return p.add(u.offset.mul(w)).add(vec3(0, sin(t.mul(11).add(rel.x.mul(6))).mul(e).mul(w), cos(t.mul(9).add(rel.x.mul(4))).mul(e).mul(w))); }
    const w = clamp(rel.y.mul(0.5).add(0.5), 0, 1).toVar(), k = sin(t.mul(17)).mul(e).mul(float(1).sub(rel.y.abs().mul(0.7)));
    return p.add(u.offset.mul(w).mul(w)).add(vec3(rel.x.mul(u.half.x).mul(k), 0, rel.z.mul(u.half.z).mul(k)));
  })();
  shakes.set(obj, u); return u.node;
};
function updateWiggle(dt, time) {
  for (const obj of world.children) {
    const u = obj.userData.jiggle && shakes.get(obj); if (!u) continue;
    const m = motionOf(obj), delta = obj.position.clone().sub(m.last); m.last.copy(obj.position);
    m.offset.addScaledVector(delta, -0.7); m.energy = Math.min(0.22, m.energy + delta.length() * 0.12) * Math.exp(-2.6 * dt);
    m.speed.addScaledVector(m.offset, -130 * dt).multiplyScalar(Math.exp(-6 * dt)); m.offset.addScaledVector(m.speed, dt).clampLength(0, 0.9);
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox(); obj.geometry.boundingBox.getCenter(u.centre.value); obj.geometry.boundingBox.getSize(u.half.value).multiplyScalar(0.5);
    u.offset.value.copy(m.offset).applyQuaternion(obj.quaternion.clone().invert()).divide(obj.scale); u.energy.value = m.energy < 0.002 ? 0 : m.energy / Math.max(0.2, obj.scale.y); u.time.value = time;
  }
}

/* ============================================================ inspector */

const SIZE_FIELDS = ['width', 'height', 'depth'];
const TURN_FIELDS = ['tilt', 'spin', 'roll'];     // around X, Y, Z

function angles(obj) {
  const e = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
  return [e.x, e.y, e.z].map((r) => Math.round(THREE.MathUtils.radToDeg(r)));
}

function refreshInspector() {
  const obj = state.selected;
  $('#picked').hidden = !obj;
  $('#nothingPicked').hidden = !!obj;
  if (!obj) {
    app.refreshHooks.forEach((hook) => hook());
    return;
  }
  const size = currentSize(obj).toArray();
  $('#pickedName').textContent = obj.userData.name;
  SIZE_FIELDS.forEach((id, i) => {
    const slider = $(`#${id}`);
    slider.max = Math.max(10, Math.ceil(size[i]));
    slider.value = size[i];
    if (document.activeElement !== $(`#${id}Num`)) $(`#${id}Num`).value = +size[i].toFixed(2);
  });
  angles(obj).forEach((value, i) => {
    const id = TURN_FIELDS[i];
    if (document.activeElement !== $(`#${id}`)) $(`#${id}`).value = value;
    $(`#${id}Out`).textContent = `${value}°`;
  });
  const clear = Math.round((1 - obj.userData.opacity) * 100);
  $('#clear').value = clear;
  $('#resetShapeBtn').disabled = !canReset(obj);
  $('#clearOut').textContent = `${clear}%`;
  $('#picker').value = `#${colorOf(obj).getHexString()}`;
  $('#wiggle').value = obj.userData.jiggle ?? 'none';
  $('#fitBtn').hidden = obj.userData.kind !== 'panel';
  $('#fitNote').hidden = !obj.userData.fit;
  $('#credit').textContent = obj.userData.credit ? `Model credit: ${obj.userData.credit}` : '';
  app.refreshHooks.forEach((hook) => hook());
}

let sliderBusy = false;

function liveSlider(selector, apply) {
  const input = $(selector);
  input.addEventListener('input', () => {
    if (!state.selected || state.busy) return;
    if (!sliderBusy) {
      pushUndo();
      const { param } = state.selected.userData;
      if (param) state.selected.userData.param = structuredClone(param);
      sliderBusy = true;
    }
    apply(state.selected, +input.value, input.value);
  });
  input.addEventListener('change', () => {
    sliderBusy = false;
    if (state.selected) refreshInspector();
  });
}

SIZE_FIELDS.forEach((id, axis) => {
  liveSlider(`#${id}`, (obj, value) => {
    if (isLocked(obj)) return;
    adjust(obj, () => setDimension(obj, axis, value));
    $(`#${id}Num`).value = value;
  });
  $(`#${id}Num`).addEventListener('change', (event) => {
    const obj = state.selected;
    const value = +event.target.value;
    if (!obj || !(value > 0) || isLocked(obj)) return refreshInspector();
    pushUndo();
    if (obj.userData.param) obj.userData.param = structuredClone(obj.userData.param);
    adjust(obj, () => setDimension(obj, axis, value));
    event.target.blur();
    return refreshInspector();
  });
});

TURN_FIELDS.forEach((id) => {
  liveSlider(`#${id}`, (obj) => {
    if (isLocked(obj)) return;
    const [x, y, z] = TURN_FIELDS.map((f) => THREE.MathUtils.degToRad(+$(`#${f}`).value));
    adjust(obj, () => setRotation(obj, new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))));
    $(`#${id}Out`).textContent = `${$(`#${id}`).value}°`;
    wiggleKick(obj, 0.08);
  });
});

liveSlider('#clear', (obj, value) => {
  obj.userData.opacity = 1 - value / 100;
  applyLook(obj);
  $('#clearOut').textContent = `${value}%`;
});

// Painting makes a fresh geometry once per gesture so Undo can restore colors.
let paintedGeometry = null;

function recolor(obj, color) {
  paintOver(obj, color);
  applyLook(obj);           // a bright color makes a metal part painted, gray makes it bare metal
}

function paintOver(obj, color) {
  const c = new THREE.Color(color);
  if (obj.userData.next && !app.paintNext(obj, c)) return;
  if (obj.geometry !== paintedGeometry) {
    const data = sculptCache.get(obj.geometry);
    obj.geometry = paintedGeometry = obj.geometry.clone();
    if (data) sculptCache.set(paintedGeometry, { ...data, colors: data.colors.slice() });
  }
  const spec = obj.userData.part && PARTS[obj.userData.part.kind];
  if (spec?.tinted) {            // multi-colored parts only change their own tint
    const fresh = makePart(obj.userData.part.kind, obj.userData.part.values, `#${c.getHexString()}`);
    obj.geometry.attributes.color.array.set(fresh.attributes.color.array);
    obj.geometry.attributes.color.needsUpdate = true;
    fresh.dispose();
    obj.userData.part = { ...obj.userData.part, color: `#${c.getHexString()}` };
    return;
  }
  const data = sculptCache.get(obj.geometry);
  if (data) for (let i = 0; i < data.colors.length; i += 3) c.toArray(data.colors, i);
  paintGeometry(obj.geometry, c);
  if (obj.userData.param) obj.userData.param.color = `#${c.getHexString()}`;
  if (obj.userData.part) obj.userData.part = { ...obj.userData.part, color: `#${c.getHexString()}` };
  if (obj.userData.person) obj.userData.person = { ...obj.userData.person, paint: `#${c.getHexString()}` };
}

liveSlider('#picker', (obj, _, hex) => recolor(obj, hex));
$('#picker').addEventListener('change', () => { paintedGeometry = null; });


/** Paints everything that is picked. */
function paintPicked(hex) {
  if (!state.selected || state.busy) return; pushUndo();
  for (const o of [state.selected, ...state.extra]) { if (o.userData.param) o.userData.param = structuredClone(o.userData.param); paintedGeometry = null; recolor(o, hex); }
  paintedGeometry = null; refreshInspector();
}
$('#wiggle').addEventListener('change', (event) => {
  const obj = state.selected;
  if (!obj) return;
  pushUndo();
  obj.userData.jiggle = event.target.value === 'none' ? null : event.target.value;
  motion.delete(obj);
  wiggleKick(obj);
  event.target.blur();
});


function putOnTop() {
  const obj = state.selected;
  if (!obj || state.busy) return;
  const riding = new Set([obj, ...dependentsOf(obj)]);
  const flatDistance = (o) => Math.hypot(o.position.x - obj.position.x, o.position.z - obj.position.z);
  const target = world.children.filter((o) => !riding.has(o)).sort((a, b) => flatDistance(a) - flatDistance(b))[0];
  if (!target) {
    toast('Add another shape first, then press Put on Top.');
    return;
  }
  pushUndo();
  const bounds = worldBox(target);
  const center = bounds.getCenter(new THREE.Vector3());
  if (obj.userData.fit) attach(obj, null);
  obj.userData.free = false;
  place(obj, new THREE.Vector3(center.x, bounds.max.y + 0.5, center.z), UP);
  dropDown(obj);
  wiggleKick(obj);
  refreshInspector();
  toast(`${obj.userData.name} is on top of ${target.userData.name}`);
}

// An exact twin in the same place.
function duplicate(source) {
  const { id, supportId, anchor, anchorNormal, fit, ...data } = structuredClone(source.userData);
  data.link = null;
  data.wires = null;
  const obj = addObject(source.geometry, data.name, data);
  obj.parts = source.parts;
  obj.position.copy(source.position);
  obj.quaternion.copy(source.quaternion);
  obj.scale.copy(source.scale);
  applyLook(obj);
  obj.updateMatrixWorld();
  return obj;
}

function copySelected() {
  const source = state.selected;
  if (!source || state.busy) return;
  pushUndo();
  const others = [...state.extra];
  const obj = duplicate(source);
  obj.userData.free = false;
  place(obj, new THREE.Vector3(), UP);
  place(obj, findFreeSpot(obj), UP);
  const delta = obj.position.clone().sub(source.position);
  const twins = others.map((other) => {
    const twin = duplicate(other);
    twin.position.add(delta);
    keepAboveFloor(twin);
    twin.updateMatrixWorld();
    return twin;
  });
  // A hole copied alone still floats; everything else rests again.
  obj.userData.free = source.userData.hole || (!!source.userData.part && PARTS[source.userData.part.kind]?.group !== 'generators');
  select(null);
  select(obj);
  twins.forEach((twin) => { state.extra.add(twin); highlight(twin); });
  if (source.userData.link && twins.length) app.linkParts([obj, ...twins]);
  refreshInspector();
  wiggleKick(obj);
}

function deleteSelected() {
  if (!state.selected || state.busy || gesture) return;
  pushUndo();
  const picked = [state.selected, ...state.extra];
  select(null);
  const doomed = app.beforeDelete(picked);
  doomed.forEach(removeObject);
  toast('Deleted. Undo brings it back.');
}


/* ================================================================ files */

function saveFile(data, name, type) {
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([data], { type })); link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000); toast(`Saved ${name} to your downloads`);
}
/** Every solid thing as plain meshes. Machines and people are written as you see them. */
function exportGroup(matrix) {
  const group = new THREE.Group(), m4 = new THREE.Matrix4();
  for (const obj of world.children) {
    if (obj.userData.hole || obj.userData.ownWorld) continue; obj.updateMatrixWorld(true); const live = []; obj.traverse((o) => { if (o !== obj && o.isMesh && !o.isSkinnedMesh) live.push(o); });
    for (const o of obj.material.visible ? [obj, ...live] : live.length ? live : [obj]) {
      const f = o.userData.full ?? o.material, mesh = new THREE.Mesh(o.geometry.clone().applyMatrix4(m4.multiplyMatrices(matrix, o.matrixWorld)), new THREE.MeshStandardMaterial({ vertexColors: !!f.vertexColors && !!o.geometry.attributes.color, color: f.color, roughness: f.roughness ?? 0.5, metalness: f.metalness ?? 0, opacity: f.opacity, transparent: f.opacity < 0.99, side: f.side }));
      mesh.name = obj.userData.name; group.add(mesh);
    }
  }
  group.updateMatrixWorld(true); return group;
}
const disposeGroup = (group) => group.children.forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
function needShapes() { if (world.children.some((o) => !o.userData.hole && !o.userData.ownWorld)) return false; toast('Add a solid shape first.'); return true; }
const holeWarning = () => (world.children.some((o) => o.userData.hole) ? ' Holes that are not grouped were left out.' : '');
/** Millimetres with "up" along Z, as printers expect. */
function stl() { const group = exportGroup(new THREE.Matrix4().makeScale(MM_PER_UNIT, MM_PER_UNIT, MM_PER_UNIT).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))); try { return new STLExporter().parse(group, { binary: true }); } finally { disposeGroup(group); } }
async function glb() { const group = exportGroup(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01)); try { return await new GLTFExporter().parseAsync(group, { binary: true }); } finally { disposeGroup(group); } }
async function downloadGLB() { if (needShapes()) return; try { saveFile(await glb(), 'my-creation.glb', 'model/gltf-binary'); if (holeWarning()) toast(`Saved my-creation.glb.${holeWarning()}`); } catch (e) { console.error(e); toast('The file could not be made.'); } }

/** A small shaded drawing of a model for its library card, made without the graphics card. */
function thumbnail(object) {
  object.updateMatrixWorld(true); const W = 288, H = 224, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), ball = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere()), eye = new THREE.PerspectiveCamera(30, W / H, 0.01, 2000);
  eye.position.set(0.75, 0.55, 1).normalize().multiplyScalar(ball.radius / Math.sin(Math.PI / 12) * 0.98).add(ball.center); eye.lookAt(ball.center); eye.updateMatrixWorld(); eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
  const faces = [], light = new THREE.Vector3(0.45, 0.8, 0.5).normalize(), v = [0, 1, 2].map(() => new THREE.Vector3()), n = new THREE.Vector3(), e1 = new THREE.Vector3(), col = new THREE.Color();
  object.traverse((o) => {
    if (!o.isMesh || !o.visible) return; const p = o.geometry.attributes.position, k = o.geometry.attributes.color, ix = o.geometry.index, m = [o.material].flat()[0];
    for (let i = 0; i + 2 < (ix ?? p).count; i += 3) {
      const at = [0, 1, 2].map((j) => (ix ? ix.getX(i + j) : i + j)); at.forEach((a, j) => v[j].fromBufferAttribute(p, a).applyMatrix4(o.matrixWorld)); n.subVectors(v[1], v[0]).cross(e1.subVectors(v[2], v[0])).normalize(); if (n.dot(e1.subVectors(eye.position, v[0])) <= 0) continue;
      col.copy(m.color ?? new THREE.Color(1, 1, 1)); if (k && m.vertexColors) col.multiply(new THREE.Color().fromBufferAttribute(k, at[0])); col.multiplyScalar(0.35 + 0.75 * Math.max(0, n.dot(light)));
      const s = v.map((q) => q.clone().project(eye)); faces.push([Math.max(...s.map((q) => q.z)), s.map((q) => [(q.x + 1) * W / 2, (1 - q.y) * H / 2]), `#${col.getHexString()}`]);
    }
  });
  faces.sort((a, b) => b[0] - a[0]); g.lineWidth = 0.8; for (const [, s, fill2] of faces) { g.fillStyle = g.strokeStyle = fill2; g.beginPath(); s.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.fill(); g.stroke(); }
  return c.toDataURL();
}
function libraryButton({ name, image, subtitle, tip }, onClick) {
  const b = Object.assign(document.createElement('button'), { className: 'item', type: 'button' }), img = Object.assign(document.createElement('img'), { alt: '', className: 'ready' }), label = Object.assign(document.createElement('span'), { className: 'name', textContent: name });
  b.dataset.tip = tip ?? ''; b.dataset.search = name.toLowerCase(); if (image) img.src = image; b.append(img, label); if (subtitle) b.append(Object.assign(document.createElement('small'), { textContent: subtitle })); b.onclick = () => { if (!state.busy) onClick(); }; return b;
}
function present(on) {
  state.presenting = on; document.body.classList.toggle('presenting', on); controls.autoRotate = on; grid.visible = !on; world.children.forEach((o) => { o.visible = !on || !o.userData.hole; }); hideIndicators(); if (on) select(null); syncGizmo();
}

/* ================================================================ tools */

const HINTS = {
  move: 'Drag a shape to move it. Shift-click to pick several. Drag empty space to look around.',
  resize: 'Click a shape, then drag the glowing dots to stretch it.',
  rotate: 'Click a shape, then drag the colored rings to turn it.',
  hole: 'Click any side of a shape to punch a hole.',
  pull: 'Drag on a shape to stretch the clay. Drag empty space to look around.',
  puff: 'Drag or hold on a shape to grow a bump.',
  dent: 'Drag or hold on a shape to press a dip.',
  smudge: 'Drag across a shape to smear it.',
  smooth: 'Drag over rough spots to smooth them.',
  pinch: 'Drag along an edge to pull the clay together and make it sharp.',
  slice: 'Draw a line across a shape. The smaller part comes off. Right-drag to look around.',
  slot: 'Draw a line across a shape to cut an even gap. Right-drag to look around.',
  window: 'Drag on a side of a shape to cut a window. Drag empty space to look around.',
  free: 'Draw any shape, even curves, around the part to carve it away. Right-drag (or two fingers) to look around.',
};

function updateToolUI() {
  $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === state.tool));
  $$('.options').forEach((o) => { o.hidden = o.dataset.for !== state.tool; });
  const custom = app.pointerTools[state.tool];
  $$('#brushChoices .choice, #knifeChoices .choice').forEach((b) => b.classList.toggle('active', b.dataset.brush === state.brush));
  $$('[data-when]').forEach((el) => { el.hidden = !el.dataset.when.split(' ').includes(state.brush); });
  $('#hint').textContent = custom ? custom.hint() : HINTS[state.tool === 'sculpt' ? state.brush : state.tool];
  const drawing = (isKnife() && state.brush !== 'window') || !!custom;
  controls.mouseButtons.RIGHT = drawing ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  renderer.domElement.style.cursor = isTransformTool() ? 'grab' : 'crosshair';
  hideIndicators();
  syncGizmo();
}

function setTool(tool) {
  state.tool = tool;
  updateToolUI();
}

function moveView(action) {
  const offset = camera.position.clone().sub(controls.target);
  const s = new THREE.Spherical().setFromVector3(offset);
  if (app.blueprint?.on) {               // the flat page: quarter turns, zoom and back to the middle, but never tilted
    if (action === 'left') s.theta -= Math.PI / 2;
    if (action === 'right') s.theta += Math.PI / 2;
    if (action === 'in') s.radius *= 0.8;
    if (action === 'out') s.radius *= 1.25;
    if (action === 'home') { controls.target.set(0, 0, 0); s.theta = 0; s.radius = 90; }
    s.phi = 1e-4;
    s.radius = THREE.MathUtils.clamp(s.radius, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
    controls.update();
    return;
  }
  if (action === 'left') s.theta -= Math.PI / 8;
  if (action === 'right') s.theta += Math.PI / 8;
  if (action === 'up') s.phi -= Math.PI / 12;
  if (action === 'down') s.phi += Math.PI / 12;
  if (action === 'in') s.radius *= 0.8;
  if (action === 'out') s.radius *= 1.25;
  s.phi = THREE.MathUtils.clamp(s.phi, 0.05, controls.maxPolarAngle);
  s.radius = THREE.MathUtils.clamp(s.radius, controls.minDistance, controls.maxDistance);
  if (action === 'home') {
    controls.target.set(0, 1, 0);
    camera.position.copy(HOME_CAMERA);
  } else {
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
  }
  controls.update();
}


// Tool settings are remembered once everything has loaded, then put back on request.
const toolDefaults = new Map();

function rememberToolDefaults() {
  for (const el of $$('#toolOptions input, #toolOptions select')) {
    toolDefaults.set(el, el.type === 'checkbox' ? el.checked : el.value);
  }
}

function resetToolSettings() {
  let changed = 0;
  for (const el of $$('#toolOptions .options:not([hidden]) input, #toolOptions .options:not([hidden]) select')) {
    const original = toolDefaults.get(el);
    const box = el.type === 'checkbox';
    if (original === undefined || (box ? el.checked : el.value) === original) continue;
    if (box) el.checked = original; else el.value = original;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    changed++;
  }
  if (state.tool === 'hole' && state.holeDepth !== 'through') {
    $('#holeChoices [data-depth="through"]').click();
    changed++;
  }
  return changed;
}

function resetToDefault() {
  if (state.busy || gesture) return;
  const shapes = [state.selected, ...state.extra].filter((o) => o && canReset(o));
  if (shapes.length) {
    pushUndo();
    shapes.forEach(resetShape);
    refreshInspector();
  }
  const settings = resetToolSettings();
  toast(shapes.length && settings ? 'Size, angle and settings are back to the start'
    : shapes.length ? 'Back to the original size and angle'
      : settings ? 'Settings are back to the start' : 'Nothing to reset');
}


  /* ================================================================= page */

  for (const q of ['#brushChoices', '#knifeChoices']) $(q).addEventListener('click', (e) => { const b = e.target.closest('.choice'); if (b) { state.brush = b.dataset.brush; updateToolUI(); } });
  $('#holeChoices').addEventListener('click', (e) => { const b = e.target.closest('.choice'); if (!b) return; state.holeDepth = b.dataset.depth; $$('#holeChoices .choice').forEach((x) => x.classList.toggle('active', x === b)); });
  for (const [input, output] of [['#holeSize', '#holeOut'], ['#slotWidth', '#slotOut']]) { const show = () => { $(output).textContent = `${$(input).value} cm`; }; $(input).addEventListener('input', show); show(); }
  for (const [q, run] of [['#undoBtn', undo], ['#redoBtn', redo], ['#glbBtn', downloadGLB], ['#topBtn', putOnTop], ['#fitBtn', fitSelected], ['#copyBtn', copySelected], ['#deleteBtn', deleteSelected], ['#resetShapeBtn', resetToDefault], ['#presentExit', () => present(false)], ['#presentBtn', () => { if (!needShapes()) present(true); }], ['#clearBtn', () => { if (!world.children.length || state.busy) return; pushUndo(); clearWorld(); toast('All clear. Undo brings it back.'); }]]) $(q)?.addEventListener('click', run);
  $$('[data-reset-settings]').forEach((b) => b.addEventListener('click', resetToDefault));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.presenting) present(false);
    if (e.target.matches?.('input:not([type="range"]), select, textarea') || $$('.overlay').some((o) => !o.hidden) || state.presenting) return;
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (c && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo(); }
    else if (c && e.shiftKey && k === 'd') { e.preventDefault(); resetToDefault(); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelected(); }
    else if (e.key.startsWith('Page') || (e.key.startsWith('Arrow') && !e.target.matches?.('input'))) { if (!gesture && !state.busy && app.nudge?.(e.key, e.shiftKey)) e.preventDefault(); }
  });

  Object.assign(app, {
    rim, fill, overlays: [selectionBox, gizmoHelper, brushRing, preview], floor, grid, sun, pushUndo, snapshot, addObject, removeObject, applyLook, select, highlight, byId, colorOf, spawn, duplicate, clearWorld,
    place, dropDown, attach, followSupport, keepAboveFloor, worldBox, setRotation, reshape, replaceGeometry, setDimension, currentSize, surfaceNormal, axisPair, aim, pick, working, toast, updateToolUI, setTool, refreshInspector,
    startWindow, finishWindow, fitPane, freeGaps, gapInWorld, newestFreeGap, saveFile, press, moveAt, thumbnail, libraryButton, makeMaterial, cut, applyCut, sizedGeometry, thicknessAt, undo, redo, rollback, lastPointer, exportGLB: downloadGLB,
    dropUndo: () => { history.pop(); updateHistoryButtons(); }, resetHistory: () => { forget(history.splice(0)); forget(future.splice(0)); updateHistoryButtons(); }, eachSnapshot: (fn) => [...history, ...future].forEach(fn),
    linkedOf, walking: false, mmPerUnit: MM_PER_UNIT, setGizmoMode, gizmoMode: () => gizmoMode, gizmoDragging: () => !!turning, copySelected, deleteSelected, dependentsOf, isBusy: () => state.busy || !!gesture,
    releaseAt: (event, cancelled) => endGesture(event, cancelled), gestureType: () => gesture?.type ?? null, cancelGesture: () => { gesture = null; controls.enabled = true; },
    pressHandle(element, event) { const h = handles.find((x) => x.el === element); if (h) startResize(event, h.axis, h.sign); },
    hover(event) { lastPointer.inside = event.target === renderer.domElement; lastPointer.x = event.clientX; lastPointer.y = event.clientY; updateIndicators(); },
    orbit(turn, tip) { const offset = camera.position.clone().sub(controls.target), s = new THREE.Spherical().setFromVector3(offset); s.theta += turn; s.phi = THREE.MathUtils.clamp(s.phi + tip, 0.05, controls.maxPolarAngle); camera.position.copy(controls.target).add(offset.setFromSpherical(s)); controls.update(); },
    spin(obj, angle) { if (obj.userData.fit) return; adjust(obj, () => setRotation(obj, new THREE.Quaternion().setFromAxisAngle(UP, angle).multiply(obj.quaternion))); refreshInspector(); },
  });

  let time = 0;
  return {
    app, scene, camera, controls, world, history, future, moveView, present, paintPicked, rememberToolDefaults, exportGroup, disposeGroup, stl, glb,
    enter() { controls.enabled = true; gizmo.enabled = true; updateToolUI(); updateHistoryButtons(); refreshInspector(); },
    leave() { if (gesture) endGesture({ pointerId: gesture.id, clientX: gesture.x, clientY: gesture.y }, true); if (state.presenting) present(false); select(null); hideIndicators(); controls.enabled = false; gizmo.enabled = false; $('#handles').hidden = true; $$('.options').forEach((o) => { o.hidden = true; }); },
    frame(took) { const dt = app.paused ? 0 : Math.max(1e-5, Math.min(took, 1 / 30) * (app.timeScale ?? 1)); time += dt; if (!app.walking) controls.update(dt); updateWiggle(dt, time); selectionBox.visible = !!state.selected && !state.presenting && !app.walking; if (state.selected) selectionBox.box.copy(worldBox(state.selected)); updateHandles(); if (!app.holdStill && !app.paused) for (const hook of app.frameHooks) hook(dt); },
  };
}
