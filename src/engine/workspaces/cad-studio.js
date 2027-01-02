// The workshop: shapes and machine parts with exact sizes, mechanisms that really
// fit together and move, clay and wireframe looks, and GLB or STL files out.
// One unit is one centimetre.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Workspace } from '../core/scene-manager.js';
import { studio } from '../core/aaaa-pipeline.js';
import { PersonMotion } from '../rage/procedural-ik.js';
import { PEOPLE, loadPerson } from './character-world.js';
import { box, standardize, tidy } from '../../../geometry.js';
import { FACTORY } from '../../../gloss-materials.js';

/* ------------------------------------------------- mechanisms, as numbers */

/** Where a piston is for a crank angle (0 is top). Null if the rod is too short to go round. */
export function crankSlider(angle, throw_, rod, offset = 0) { if (rod <= throw_ + Math.abs(offset)) return null; const x = throw_ * Math.sin(angle), y = throw_ * Math.cos(angle), dx = x - offset; return { pin: [x, y], piston: y + Math.sqrt(rod * rod - dx * dx), tilt: Math.asin(dx / rod) }; }
/** Four-bar linkage: ground, crank, coupler, rocker lengths. Null where the links cannot meet. */
export function fourBar(angle, { ground, crank, coupler, rocker }) { const a = [crank * Math.cos(angle), crank * Math.sin(angle)], dx = ground - a[0], dy = -a[1], d = Math.hypot(dx, dy); if (d > coupler + rocker || d < Math.abs(coupler - rocker)) return null; const k = (coupler * coupler - rocker * rocker + d * d) / (2 * d), h = Math.sqrt(Math.max(0, coupler * coupler - k * k)); return { a, b: [a[0] + (k * dx - h * dy) / d, a[1] + (k * dy + h * dx) / d], ground: [ground, 0] }; }
/** Grashof's rule: the crank can turn all the way round. */
export const turnsFully = ({ ground, crank, coupler, rocker }) => { const s = [ground, crank, coupler, rocker].sort((a, b) => a - b); return s[0] + s[3] <= s[1] + s[2] + 1e-9 && s[0] === Math.min(crank, ground); };
/** Outline of an involute gear. Pitch radius is module x teeth / 2, so gears of one module mesh. */
export function gearOutline({ teeth, module: m, pressure = 20, play = 0.02 }) {
  const rp = (m * teeth) / 2, ro = rp + m, rr = Math.max(rp - 1.25 * m, rp * 0.3), rb = rp * Math.cos((pressure * Math.PI) / 180), inv = (r) => { const t = Math.sqrt(Math.max(0, (r / rb) ** 2 - 1)); return t - Math.atan(t); }, half = Math.PI / (2 * teeth) - (play * m) / (2 * rp) + inv(rp), pts = [];
  for (let i = 0; i < teeth; i++) { const c = (i * 2 * Math.PI) / teeth, side = []; side.push([rr, half + (Math.PI / teeth - half) * 0.12]); const from = Math.max(rb, rr); for (let k = 0; k <= 7; k++) { const r = from + ((ro - from) * k) / 7; side.push([r, Math.max(0.002, half - inv(r))]); } for (const [r, a] of side) pts.push([r * Math.cos(c - a), r * Math.sin(c - a)]); for (const [r, a] of side.reverse()) pts.push([r * Math.cos(c + a), r * Math.sin(c + a)]); }
  return { points: pts, pitch: rp, outer: ro, root: rr };
}

/* ------------------------------------------------------------- solid parts */

const circle = (r, x = 0, y = 0) => { const p = new THREE.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); return p; }, disc = (r) => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2); return s; };
const plate = (shape, t, bevel = Math.min(0.05, t * 0.1), seg = 40) => new THREE.ExtrudeGeometry(shape, { depth: t - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: seg }).translate(0, 0, -t / 2 + bevel);
const lathe = (pts, seg = 64) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const hexagon = (across) => { const s = new THREE.Shape(), r = across / Math.sqrt(3); for (let i = 0; i < 6; i++) s[i ? 'lineTo' : 'moveTo'](r * Math.cos((i * Math.PI) / 3), r * Math.sin((i * Math.PI) / 3)); s.closePath(); return s; };
const gearBody = ({ teeth, module, thick, bore }) => { const o = gearOutline({ teeth, module }), s = new THREE.Shape(o.points.map(([x, y]) => new THREE.Vector2(x, y))); s.holes.push(circle(Math.min(bore / 2, o.root * 0.6))); if (o.root > bore * 1.6 && teeth >= 18) for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5, r = (o.root + bore / 2) / 2; s.holes.push(circle((o.root - bore / 2) * 0.27, r * Math.cos(a), r * Math.sin(a))); } return plate(s, thick, 0.03, 28); };
const num = (label, value, min, max, step = 0.1) => ({ label, value, min, max, step });
export const SHAPES = {
  box: { name: 'Box', tip: 'A block with softened edges.', values: { edge: num('Edge radius', 0.08, 0, 0.5, 0.01) }, make: (v) => (v.edge > 0.005 ? new RoundedBoxGeometry(2, 2, 2, 5, v.edge) : new THREE.BoxGeometry(2, 2, 2)) },
  cylinder: { name: 'Cylinder', tip: 'A round bar.', values: {}, make: () => lathe([[0, -1], [0.95, -1], [1, -0.95], [1, 0.95], [0.95, 1], [0, 1]], 96) },
  sphere: { name: 'Ball', tip: 'A perfect ball.', values: {}, make: () => new THREE.SphereGeometry(1, 96, 64) },
  cone: { name: 'Cone', tip: 'A cone, or cut it short.', values: { top: num('Top width', 0, 0, 1, 0.05) }, make: (v) => new THREE.CylinderGeometry(v.top, 1, 2, 96) },
  ring: { name: 'Ring', tip: 'A round ring.', values: { thick: num('Thickness', 0.3, 0.05, 0.6, 0.05) }, make: (v) => new THREE.TorusGeometry(1, v.thick, 32, 120).rotateX(Math.PI / 2) },
  tube: { name: 'Tube', tip: 'A pipe with a real hole.', values: { wall: num('Wall', 0.25, 0.05, 0.9, 0.05) }, make: (v) => { const s = disc(1); s.holes.push(circle(1 - v.wall)); return plate(s, 2.4, 0.03, 64).rotateX(Math.PI / 2); } },
  gear: { name: 'Gear', tip: 'True involute teeth. Gears with the same module fit each other.', metal: true, values: { teeth: num('Teeth', 24, 8, 72, 1), module: num('Module', 0.15, 0.05, 0.5, 0.05), thick: num('Thickness', 0.6, 0.1, 3), bore: num('Hole', 0.6, 0.1, 3) }, make: (v) => gearBody(v) },
  bolt: { name: 'Hex Bolt', tip: 'With a real spiral thread.', metal: true, values: { size: num('Thread width', 0.8, 0.3, 2), length: num('Length', 3, 1, 10) }, make: (v) => { const r = v.size / 2, pitch = v.size * 0.16, turns = (v.length * 0.7) / pitch, pts = []; for (let i = 0; i <= turns * 24; i++) { const a = (i / 24) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r * 0.93, -v.length + (i / 24) * pitch, Math.sin(a) * r * 0.93)); } const thread = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.ceil(turns * 24), pitch * 0.46, 5), core = lathe([[0, -v.length - pitch], [r * 0.75, -v.length - pitch], [r * 0.9, -v.length], [r * 0.9, -v.length * 0.3], [r, -v.length * 0.28], [r, 0], [0, 0]], 48), head = plate(hexagon(v.size * 1.6), v.size * 0.65, v.size * 0.05, 1).rotateX(Math.PI / 2).translate(0, v.size * 0.32, 0); return mergeGeometries([thread, core, head].map(plain)); } },
  nut: { name: 'Hex Nut', tip: 'Fits a bolt of the same thread width.', metal: true, values: { size: num('Thread width', 0.8, 0.3, 2) }, make: (v) => { const s = hexagon(v.size * 1.6); s.holes.push(circle(v.size * 0.52)); return plate(s, v.size * 0.8, v.size * 0.05, 32).rotateX(Math.PI / 2); } },
  bearing: { name: 'Ball Bearing', tip: 'Two rings with balls between them.', metal: true, values: { bore: num('Hole', 1, 0.3, 4), outer: num('Outside', 2.6, 1, 8), balls: num('Balls', 9, 5, 16, 1) }, make: (v) => { const a = v.bore / 2, b = Math.max(a + 0.3, v.outer / 2), w = (b - a) * 0.9, mid = (a + b) / 2, r = Math.min((b - a) * 0.28, (mid * Math.PI) / v.balls * 0.92), ring = (i, o) => { const s = disc(o); s.holes.push(circle(i)); return plate(s, w, 0.03, 64); }, out = [ring(a, mid - r * 0.55), ring(mid + r * 0.55, b)]; for (let i = 0; i < v.balls; i++) { const t = (i * Math.PI * 2) / v.balls; out.push(new THREE.SphereGeometry(r, 24, 16).translate(mid * Math.cos(t), mid * Math.sin(t), 0)); } return mergeGeometries(out.map(plain)).rotateX(Math.PI / 2); } },
  spring: { name: 'Spring', tip: 'A wound wire spring.', metal: true, values: { width: num('Width', 1.4, 0.4, 5), turns: num('Turns', 7, 2, 20, 1), wire: num('Wire', 0.16, 0.04, 0.6, 0.02), tall: num('Length', 3, 0.5, 12) }, make: (v) => { const pts = [], n = v.turns * 24; for (let i = 0; i <= n; i++) { const a = (i / 24) * Math.PI * 2, t = i / n, flat = Math.min(1, Math.max(0, (t * v.turns - 1) / (v.turns - 2 || 1))); pts.push(new THREE.Vector3(Math.cos(a) * (v.width - v.wire) / 2, v.wire * Math.min(1, t * v.turns) - v.wire + flat * (v.tall - v.wire) + v.wire / 2, Math.sin(a) * (v.width - v.wire) / 2)); } return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, v.wire / 2, 12); } },
  bracket: { name: 'Plate with Holes', tip: 'A mounting plate. The holes go right through.', metal: true, values: { width: num('Width', 5, 1, 20), depth: num('Depth', 3, 1, 20), thick: num('Thickness', 0.4, 0.1, 2), hole: num('Hole size', 0.5, 0.1, 2), edge: num('Hole to edge', 0.6, 0.2, 3) }, make: (v) => { const w = v.width / 2, d = v.depth / 2, r = Math.min(0.5, w * 0.4, d * 0.4), s = new THREE.Shape(), e = Math.min(Math.max(v.edge, v.hole / 2 + 0.1), w - 0.01, d - 0.01), h = Math.min(v.hole / 2, w - e, d - e, e - 0.05); s.moveTo(-w + r, -d); s.lineTo(w - r, -d); s.absarc(w - r, -d + r, r, -Math.PI / 2, 0); s.lineTo(w, d - r); s.absarc(w - r, d - r, r, 0, Math.PI / 2); s.lineTo(-w + r, d); s.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -d + r); s.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5); if (h > 0.04) for (const x of [-1, 1]) for (const y of [-1, 1]) s.holes.push(circle(h, x * (w - e), y * (d - e))); return plate(s, v.thick, Math.min(0.03, v.thick / 5), 24).rotateX(-Math.PI / 2); } },
};
const plain = (g) => { const f = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(f.attributes)) if (!['position', 'normal', 'uv'].includes(k)) f.deleteAttribute(k); return f; };
/** A link with an eye at each end, lying along +X from its first eye. */
const link = (length, r, hole, t) => { const s = new THREE.Shape(); s.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5); s.lineTo(length, -r); s.absarc(length, 0, r, -Math.PI / 2, Math.PI / 2); s.lineTo(0, r); s.holes.push(circle(hole), circle(hole, length, 0)); return plate(s, t, 0.03, 32); };
const pinRod = (r, l) => lathe([[0, -l / 2], [r - 0.03, -l / 2], [r, -l / 2 + 0.03], [r, l / 2 - 0.03], [r - 0.03, l / 2], [0, l / 2]], 40).rotateX(Math.PI / 2);

const MACHINES = {
  piston: { name: 'Piston Engine', tip: 'Crank, rod and piston in a cut-away cylinder.', values: { throw: num('Crank throw', 1, 0.4, 2), rod: num('Rod length', 3.4, 2.2, 7), bore: num('Piston width', 2, 1, 4) },
    build(v, m) { const g = new THREE.Group(), add = (geo, mat) => { const o = new THREE.Mesh(geo, mat); g.add(o); return o; }, r = v.bore / 2, web = () => { const s = new THREE.Shape(), a = v.throw; s.absarc(0, a, 0.42, 0, Math.PI); s.lineTo(-0.5, 0); s.absarc(0, 0, 1.15, Math.PI * 1.08, Math.PI * 1.92); s.lineTo(0.42, a); return plate(s, 0.35, 0.03, 32); }, crank = new THREE.Group(); g.add(crank);
      for (const z of [-0.5, 0.5]) { const w = new THREE.Mesh(web(), m.steel); w.position.z = z; crank.add(w); } for (const z of [-1.4, 1.4]) { const s = new THREE.Mesh(pinRod(0.32, 1.5), m.bright); s.position.z = z; crank.add(s); } const pin = new THREE.Mesh(pinRod(0.25, 1), m.bright); pin.position.y = v.throw; crank.add(pin); const rod = add(link(v.rod, 0.44, 0.262, 0.5).rotateZ(Math.PI / 2), m.steel), crown = add(lathe([[0, 0.9], [r - 0.06, 0.9], [r - 0.02, 0.86], [r - 0.02, 0.72], [r - 0.09, 0.7], [r - 0.09, 0.62], [r - 0.02, 0.6], [r - 0.02, 0.48], [r - 0.09, 0.46], [r - 0.09, 0.38], [r - 0.02, 0.36], [r - 0.02, -0.7], [r - 0.16, -0.7], [r - 0.16, 0.5], [0, 0.5]], 72), m.alloy), gudgeon = add(pinRod(0.255, v.bore * 0.86), m.bright), top = v.throw + v.rod;
      const wall = add(new THREE.LatheGeometry([[r, -v.throw * 2 - 0.9], [r + 0.3, -v.throw * 2 - 0.9], ...Array.from({ length: 9 }, (_, i) => { const y = -v.throw * 2 - 0.5 + (i * (v.throw * 2 + 1.5)) / 9; return [[r + 0.3, y], [r + 0.75, y + 0.03], [r + 0.75, y + 0.1], [r + 0.3, y + 0.13]]; }).flat(), [r + 0.3, 1.3], [r, 1.3], [r, -v.throw * 2 - 0.9]].map(([a, b]) => new THREE.Vector2(a, b)), 64, Math.PI * 0.75, Math.PI * 1.25), m.cast); wall.position.y = top; wall.material.side = THREE.DoubleSide; g.userData.turn = (a) => { const k = crankSlider(a, v.throw, v.rod); if (!k) return; crank.rotation.z = -a; rod.position.set(k.pin[0], k.pin[1], 0); rod.rotation.z = k.tilt; crown.position.y = gudgeon.position.y = k.piston; }; g.position.y = 1.5; return g; }, check: (v) => (v.rod > v.throw + v.bore * 0.35 + 0.4 ? '' : 'The rod is too short: the crank would hit the piston.') },
  linkage: { name: 'Four-Bar Linkage', tip: 'Turns spinning into rocking.', values: { ground: num('Base', 4, 2, 8), crank: num('Crank', 1.2, 0.5, 4), coupler: num('Coupler', 3.6, 1, 8), rocker: num('Rocker', 2.6, 1, 8) },
    build(v, m) { const g = new THREE.Group(), bar = (l, mat, z) => { const o = new THREE.Mesh(link(l, 0.34, 0.16, 0.24), mat); o.position.z = z; g.add(o); return o; }, _base = bar(v.ground, m.cast, -0.3), crank = bar(v.crank, m.red, 0), coupler = bar(v.coupler, m.steel, 0.3), rocker = bar(v.rocker, m.blue, 0), pins = [0, 1, 2, 3].map(() => { const o = new THREE.Mesh(pinRod(0.15, 1.05), m.bright); g.add(o); return o; }); g.userData.turn = (a) => { const k = fourBar(a, v); if (!k) return; crank.rotation.z = a; coupler.position.set(...k.a, 0.3); coupler.rotation.z = Math.atan2(k.b[1] - k.a[1], k.b[0] - k.a[0]); rocker.position.set(...k.ground, 0); rocker.rotation.z = Math.atan2(k.b[1], k.b[0] - v.ground); [[0, 0], k.a, k.b, k.ground].forEach((p, i) => pins[i].position.set(...p, 0)); }; g.position.set(-v.ground / 2, 3, 0); return g; }, check: (v) => (turnsFully(v) ? '' : 'With these lengths the crank cannot turn all the way round.') },
  gears: { name: 'Gear Pair', tip: 'Two gears that mesh. The ratio follows the teeth.', values: { one: num('First gear teeth', 18, 10, 48, 1), two: num('Second gear teeth', 36, 10, 72, 1), module: num('Module', 0.2, 0.1, 0.4, 0.05) },
    build(v, m) { const g = new THREE.Group(), a = new THREE.Mesh(gearBody({ teeth: v.one, module: v.module, thick: 0.6, bore: 0.6 }), m.brass), b = new THREE.Mesh(gearBody({ teeth: v.two, module: v.module, thick: 0.6, bore: 0.6 }), m.steel), d = (v.module * (v.one + v.two)) / 2; b.position.x = d; for (const x of [0, d]) { const s = new THREE.Mesh(pinRod(0.295, 2), m.bright); s.position.x = x; g.add(s); } g.add(a, b); g.userData.turn = (t) => { a.rotation.z = t; b.rotation.z = Math.PI + Math.PI / v.two - (t * v.one) / v.two; }; g.position.set(-d / 2, Math.max(v.one, v.two) * v.module * 0.5 + v.module + 0.3, 0); return g; }, check: () => '' },
};

/* ------------------------------------------------------------- workspace */

const spec = (kind) => (Object.hasOwn(SHAPES, kind ?? '') ? SHAPES[kind] : Object.hasOwn(MACHINES, kind ?? '') ? MACHINES[kind] : null);
/** True for parts that come as bare metal. */
export const isMetal = (kind) => !!SHAPES[kind]?.metal;
const COLOURS = [0x2f6fd8, 0xe0562c, 0x28a06a, 0xe0a526, 0x8a55d0];
const P = (o) => new THREE.MeshPhysicalMaterial(o);

/** The page's view buttons and the scene manager work this orbit like any other camera. */
class View {
  constructor(core) { const { camera, controls } = core; Object.assign(this, { core, camera, pointers: new Map(), home: { yaw: 0.64, pitch: 0.44 } }); const s = () => new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), put = (fn) => { const k = s(); fn(k); k.phi = Math.min(controls.maxPolarAngle, Math.max(0.02, k.phi)); k.radius = Math.min(controls.maxDistance, Math.max(controls.minDistance, k.radius)); camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(k)); };
    this.goal = { target: controls.target, get yaw() { return s().theta; }, set yaw(v) { put((k) => { k.theta = v; }); }, get pitch() { return Math.PI / 2 - s().phi; }, set pitch(v) { put((k) => { k.phi = Math.PI / 2 - v; }); }, get distance() { return s().radius; }, set distance(v) { put((k) => { k.radius = v; }); } }; }
  get enabled() { return this.core.controls.enabled; } set enabled(v) { this.core.controls.enabled = v; }
  get focus() { return this.core.app.lens?.focus || this.camera.position.distanceTo(this.core.controls.target); }
  press(name) { this.core.moveView(name); } zoom(k) { this.goal.distance *= k; }
  aspect(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); } update() {} dispose() {}
}

/**
 * The Workshop. Everything in it is an ordinary object in core.world, the same as in the regular
 * version. A part made here also remembers what it is, in userData.next = { v, kind, values, colour,
 * print, mid }, so its sizes stay editable. Once somebody cuts or sculpts it, it is just that shape.
 */
export class CadStudio extends Workspace {
  constructor(engine, { core }) {
    super(engine); this.name = 'cad'; this.core = core; this.app = core.app; this.scene = core.scene; this.view = new View(core); this.look = { bloom: 0.12, exposure: 1.05, dof: false }; this.playing = true; this.rate = 30; this.direction = 1; this.angle = 0; this.time = 0;
    const list = (from, section) => Object.entries(from).map(([kind, s]) => ({ section: typeof section === 'function' ? section(s) : section, name: s.name, tip: s.tip, shape: () => this.solid(kind, this.values(kind), s.metal || from === MACHINES ? 0x9aa0a8 : COLOURS[Object.keys(from).indexOf(kind) % 5]).geometry, add: () => this.add(kind) }));
    this.items = [...list(SHAPES, (s) => (s.metal ? 'Machine Parts' : 'Shapes')), { section: 'Shapes', name: 'Glass Pane', tip: 'Fills a gap or window you cut.', shape: () => standardize(box(2, 2, 0.1), '#a8e6ff'), add: () => this.app.spawn(tidy(standardize(box(2, 2, 0.1), '#a8e6ff')), 'Glass Pane', { kind: 'panel', opacity: 0.35 }) }, { section: 'Shapes', name: 'Flat Panel', tip: 'A panel that snaps into gaps.', shape: () => standardize(box(3, 0.15, 2), '#cbc0d3'), add: () => this.app.spawn(tidy(standardize(box(3, 0.15, 2), '#cbc0d3')), 'Panel', { kind: 'panel' }) }, ...list(MACHINES, 'Moving Machines'), { section: 'Look', name: 'Change Look', tip: 'Real materials, clay, or wireframe.', add: () => { const all = ['full', 'clay', 'wire'], i = (all.indexOf(this.app.looks) + 1) % 3; this.setLook(all[i]); this.say(['Real materials', 'Clay', 'Wireframe'][i]); } }];
    this.hint = ''; this.app.dressNext = (o) => this.dress(o); this.app.paintNext = (o, c) => this.recolour(o, c); this.app.liveMachines = () => this.machines.length;
  }
  get selected() { return this.app.state.selected; } set selected(_) {}
  get past() { return this.core.history; } set past(v) { if (this.core && !v.length) this.app.resetHistory(); } get future() { return this.core.future; } set future(_) {}
  get things() { return this.core.world.children; } get machines() { return this.things.filter((o) => MACHINES[o.userData.next?.kind]); }
  select(o) { this.app.select(o); } mark() { this.app.pushUndo(); } undo() { this.app.undo(); } redo() { this.app.redo(); } remove() { this.app.deleteSelected(); } clearAll() { this.app.clearWorld(); }
  async load() {
    const had = new Set(this.scene.children); this.room = studio(this.engine, this.scene, { span: 26 }); this.mine = this.scene.children.filter((o) => !had.has(o)); this.room.parts = this.mine; this.core.room = this.room; this.core.enter(); this.ready = true;
    for (const o of this.things) this.app.applyLook(o);
    const place = this.core.place; this.core.place = null; if (place) setTimeout(() => { if (this.ready) this.app.scapes?.choose(place, true); });
  }
  /** The sky outside, when one of the worlds is open. */
  get world() { return this.app.outdoors?.sim ?? null; } set world(_) {}
  /** The first time somebody looks in: two machines, running. */
  welcome() { if (this.things.length) return; for (const [kind, x] of [['piston', -3], ['gears', 4.2]]) { const o = this.make(kind); this.app.place(o, new THREE.Vector3(x, 0, 0), new THREE.Vector3(0, 1, 0)); } this.app.resetHistory(); }

  /* --------------------------------------------------------- parts made here */
  values(kind, given = {}) { return Object.fromEntries(Object.entries(spec(kind).values).map(([k, f]) => [k, Number.isFinite(given[k]) ? Math.min(f.max, Math.max(f.min, given[k])) : f.value])); }
  materials() { return (this.core.metals ??= { steel: P({ color: 0x8f959d, metalness: 1, roughness: 0.34 }), bright: P({ color: 0xd8dbe0, metalness: 1, roughness: 0.14 }), alloy: P({ color: 0xc4c7cc, metalness: 1, roughness: 0.38 }), cast: P({ color: 0x3c424b, metalness: 0.6, roughness: 0.58 }), brass: P({ color: 0xc99a3c, metalness: 1, roughness: 0.26 }), red: P({ color: 0xb3221c, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }), blue: P({ color: 0x1f52a8, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }) }); }
  /** A part as plain coloured triangles around its own middle. */
  solid(kind, values, colour) {
    const s = spec(kind), list = [], c = new THREE.Color(colour); if (s.make) list.push([s.make(values), c]); else { const g = s.build(values, this.materials()); g.userData.turn(0); g.updateMatrixWorld(true); g.traverse((o) => { if (o.isMesh) list.push([o.geometry.applyMatrix4(o.matrixWorld), o.material.color]); }); }
    const flat = list.map(([g, k]) => { const f = g.index ? g.toNonIndexed() : g; if (f !== g) g.dispose(); return [f, k]; }), n = flat.reduce((t, [g]) => t + g.attributes.position.count * 3, 0), p = new Float32Array(n), q = new Float32Array(n), r = new Float32Array(n); let at = 0;
    for (const [g, k] of flat) { const m = g.attributes.position.count * 3; p.set(g.attributes.position.array, at); q.set(g.attributes.normal.array, at); for (let i = 0; i < m; i += 3) k.toArray(r, at + i); at += m; g.dispose(); }
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); } const mid = lo.map((v, i) => Math.fround((v + hi[i]) / 2)); for (let i = 0; i < n; i++) p[i] -= mid[i % 3];
    const geometry = triangles(p, q, r); geometry.computeBoundingBox(); geometry.computeBoundingSphere(); return { geometry, mid };
  }
  note(kind, values, colour, { geometry, mid }) { return { v: 1, kind, values, colour, mid, print: print(geometry) }; }
  make(kind, given, colour) { const values = this.values(kind, given), s = spec(kind); colour ??= s.metal ? 0x9aa0a8 : COLOURS[(this.app.state.nextId + 1) % 5]; const made = this.solid(kind, values, colour); return this.app.addObject(made.geometry, s.name, { next: this.note(kind, values, colour, made) }); }
  add(kind, given) { const values = this.values(kind, given), s = spec(kind), colour = s.metal ? 0x9aa0a8 : COLOURS[this.app.state.nextId % 5], made = this.solid(kind, values, colour); return this.app.spawn(made.geometry, s.name, { next: this.note(kind, values, colour, made), ...(s.metal || s.build ? { free: true } : {}) }); }
  /** Changes a part's own numbers. The side it stands on stays put. */
  rebuild(o, values, colour = o.userData.next.colour) {
    const was = o.userData.next, made = this.solid(was.kind, values, colour); this.app.reshape(o, () => { const shift = new THREE.Vector3(...made.mid).sub(new THREE.Vector3(...(was.mid ?? [0, 0, 0]))).multiply(o.scale).applyQuaternion(o.quaternion); this.app.replaceGeometry(o, made.geometry); o.position.add(shift); o.userData.next = this.note(was.kind, values, colour, made); o.seen = null; }); this.app.applyLook(o);
  }
  recolour(o, c) { const n = o.userData.next; if (!n?.kind) return true; if (MACHINES[n.kind]) { this.say('This machine keeps its real metals. Use Finish to change them.'); return false; } const made = this.solid(n.kind, n.values, c.getHex()), mid = n.mid ?? [0, 0, 0]; if (!n.mid) made.geometry.translate(...made.mid); this.app.replaceGeometry(o, made.geometry); o.userData.next = { ...this.note(n.kind, n.values, c.getHex(), { ...made, mid }), ...(n.mid ? {} : { mid: undefined }) }; o.seen = null; this.app.applyLook(o); return false; }

  /* ------------------------------------------------- what is drawn for them */
  /** Shows a machine's moving pieces, or a scanned person, in place of the saved triangles. */
  dress(o) {
    const d = o.userData; if (d.next?.kind && o.seen !== o.geometry) { o.seen = o.geometry; if (!spec(d.next.kind) || d.next.print !== print(o.geometry)) d.next = null; }
    const build = MACHINES[d.next?.kind], sig = build && !d.hole && !d.pbr && !d.jiggle ? JSON.stringify([d.next.kind, d.next.values]) : ''; if ((o.live?.userData.sig ?? '') !== sig) { this.strip(o); if (sig) { const turns = build.build(d.next.values, this.materials()), at = new THREE.Group(); at.userData = { isArchDressing: true, sig, turn: turns.userData.turn }; at.position.set(...(d.next.mid ?? [0, 0, 0]).map((v) => -v)); at.add(turns); at.traverse((m) => { if (m.isMesh) { m.userData.full = m.material; m.castShadow = m.receiveShadow = true; } }); at.userData.turn(this.angle); o.add(at); o.live = at; } }
    if (o.live && !o.live.userData.figure) { const looks = this.app.looks; o.live.traverse((m) => { if (m.isMesh) m.material = looks === 'clay' ? (this.core.clay ??= P({ color: 0xb9a89a, roughness: 0.85 })) : looks === 'wire' ? (this.core.lines ??= new THREE.MeshBasicMaterial({ color: 0x6fe3ff, wireframe: true })) : m.userData.full; }); }
    const who = d.person; if (o.live?.userData.figure && (o.live.userData.of !== o.geometry || d.hole || !who || this.app.sit)) this.strip(o); if (this.ready && who && !this.app.sit && !who.avatar && !d.hole && !o.live && o.asked !== o.geometry && (who.pose ?? 'stand') === 'stand') { o.asked = o.geometry; this.embody(o, who).catch((e) => console.warn('Kept the saved copy of this person:', e)); }
    this.dressScan(o); o.material.visible = !o.live;
  }
  /** A scanned model is shown with its own photographs until somebody paints, cuts or sculpts it. */
  dressScan(o) {
    const d = o.userData, g = o.geometry, paint = g.attributes.color?.version ?? 0;
    if (d.scan && o.scanned !== g) { o.scanned = g; o.painted = paint; const now = print(g); d.scan.print ??= now; if (d.scan.print !== now) d.scan = null; } else if (d.scan && o.painted !== paint) d.scan = null;
    const on = this.ready && d.scan && !d.hole && !d.pbr && this.app.scanGroup; if (o.live?.userData.scan && (!on || o.live.userData.of !== g)) this.strip(o);
    if (on && !o.live && o.askedScan !== g) { o.askedScan = g; this.showScan(o, g).catch((e) => console.warn('Kept the plain copy of this model:', e)).finally(() => { o.askedScan = null; }); }
  }
  async showScan(o, g) {
    const { object, done } = await this.app.scanGroup(o.userData.scan.id); if (!this.ready || o.parent !== this.core.world || o.live || o.geometry !== g || !o.userData.scan) return done();
    g.computeBoundingBox(); const a = g.boundingBox, b = new THREE.Box3().setFromObject(object), k = (a.max.y - a.min.y) / (b.max.y - b.min.y); if (!(k > 0 && Number.isFinite(k))) return done();
    const at = new THREE.Group(); at.userData = { isArchDressing: true, scan: true, of: g, free: done, sig: '' }; at.scale.setScalar(k); a.getCenter(at.position).sub(b.getCenter(new THREE.Vector3()).multiplyScalar(k)); object.traverse((m) => { if (m.isMesh) { m.userData.full = m.material; m.castShadow = m.receiveShadow = true; } });
    at.add(object); o.add(at); o.live = at; this.app.applyLook(o);
  }
  strip(o) { const l = o.live; if (!l) return; o.live = null; l.removeFromParent(); if (l.userData.free) l.userData.free(); else l.traverse((m) => m.isMesh && m.geometry.dispose()); o.material.visible = true; }
  /** Swaps a saved person for the scanned one, standing in the same place at the same height. */
  async embody(o, who) {
    const p = await loadPerson(this.engine, castOf(who)), free = () => { p.group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } }); p.group.userData.textures.forEach((x) => x.dispose()); p.skeleton.dispose(); }; if (o.parent !== this.core.world || o.live || o.asked !== o.geometry) return free();
    new PersonMotion(p.skeleton, { scale: p.size }).update(1 / 60); p.group.updateMatrixWorld(true); o.geometry.computeBoundingBox(); const a = o.geometry.boundingBox, b = new THREE.Box3().setFromObject(p.group), k = (a.max.y - a.min.y) / (b.max.y - b.min.y); if (!(k > 0 && Number.isFinite(k))) return free();
    const at = new THREE.Group(), mid = a.getCenter(new THREE.Vector3()); at.userData = { isArchDressing: true, figure: true, of: o.geometry, free, sig: '' }; at.scale.setScalar(k); at.position.set(mid.x, a.min.y - b.min.y * k, mid.z); at.add(p.group); o.add(at); o.live = at; o.material.visible = false;
  }
  setLook(name) { this.app.looks = name; for (const o of this.things) this.app.applyLook(o); }

  /* ------------------------------------------------------------- each frame */
  step(dt) { if (this.playing) this.angle += ((this.rate * Math.PI * 2) / 60) * dt * this.direction; }
  update(dt) {
    for (const o of this.things) { if (o.seen && o.seen !== o.geometry) this.app.applyLook(o); o.live?.userData.turn?.(this.angle); }
    this.core.frame(dt); const plane = [...(this.app.precision?.cut?.touched ?? [])].find((m) => m.clippingPlanes?.length)?.clippingPlanes[0] ?? null, w = this.core.world; if (w.enabled !== !!plane || (plane && w.clippingPlanes[0] !== plane)) { w.enabled = !!plane; w.clippingPlanes = plane ? [plane] : []; w.clipShadows = true; }
  }
  /** Lets surface-glide.js ease dragged shapes, and nothing else, around the drawing of a frame. */
  drawFrame(picture) { const { app } = this; if (!app.renderFrame) return picture(); this.core.picture = picture; app.renderFrame(); }

  /* -------------------------------------------------------------- inspector */
  fields() {
    const o = this.selected, n = o?.userData.next, s = spec(n?.kind); if (!o) return []; const out = s ? Object.entries(s.values).map(([k, f]) => ({ ...f, type: 'range', value: n.values[k], set: (v) => { const values = { ...o.userData.next.values, [k]: v }, bad = s.check?.(values); if (bad) { this.say(bad); return false; } this.rebuild(o, values); return true; } })) : [];
    if (!o.userData.hole) out.push({ label: 'Finish', type: 'select', options: { '': 'Automatic', ...Object.fromEntries(Object.entries(FACTORY).map(([k, f]) => [k, f.label])) }, value: o.userData.pbr?.preset ?? '', set: (v) => { const f = FACTORY[v]; this.app.pushUndo(); for (const x of [o, ...this.app.state.extra]) { if (f) { x.userData.pbr = { preset: v, metalness: f.metalness, roughness: f.roughness, transmission: f.transmission, clearcoat: f.clearcoat, emission: f.emission, wear: 0, wet: 0 }; x.userData.opacity = 1; } else delete x.userData.pbr; this.app.applyLook(x); } } });
    return out;
  }

  /* ------------------------------------------------------------ files, state */
  async glb() { return new Blob([await this.core.glb()], { type: 'model/gltf-binary' }); }
  stl() { return new Blob([this.core.stl()], { type: 'model/stl' }); }
  /** What Unreal Engine is told. Plain shapes go by name and size only. */
  state() { const r = (a) => a.map((v) => Math.round(v * 1e4) / 1e4); return { cad: { live: true, playing: this.playing, rate: this.rate, things: this.things.map((o) => ({ id: o.userData.id, kind: o.userData.next?.kind ?? 'mesh', name: o.userData.name, values: { ...o.userData.next?.values }, position: r(o.position.toArray()), turn: r(o.quaternion.toArray()), scale: r(o.scale.toArray()), colour: o.userData.next?.colour ?? 0 })) } }; }
  /** Parts saved by the first preview of this engine, or sent by Unreal. Never replaces what is being worked on here. */
  apply({ cad: c } = {}) {
    if (!c || (c.live && this.things.length)) return; this.clearAll(); for (const s of (Array.isArray(c.things) ? c.things : []).slice(0, 2000)) {
      if (!spec(s?.kind)) continue; const o = this.make(s.kind, s.values ?? {}, Number.isInteger(s.colour) ? s.colour & 0xffffff : undefined); if (nums(s.scale, 3) && s.scale.every((v) => Math.abs(v) > 1e-5)) o.scale.fromArray(s.scale); if (nums(s.turn, 4) && Math.hypot(...s.turn) > 0.1) this.app.setRotation(o, new THREE.Quaternion().fromArray(s.turn).normalize());
      if (nums(s.position, 3)) o.position.fromArray(s.position).add(new THREE.Vector3(...(c.live ? [0, 0, 0] : o.userData.next.mid)).multiply(o.scale).applyQuaternion(o.quaternion)); o.userData.free = true; if (s.clear > 0 && s.clear <= 100) o.userData.opacity = 1 - s.clear / 100; o.updateMatrixWorld(); this.app.applyLook(o);
    } if (c.rate >= 0 && c.rate <= 600) this.rate = c.rate; this.playing = !!c.playing; this.app.resetHistory();
  }
  /** Looks at everything there is. */
  fit() { const b = new THREE.Box3(); for (const o of this.things) if (!o.userData.hole) b.union(this.app.worldBox(o)); const r = b.getSize(new THREE.Vector3()).length() / 2; if (!(r > 0)) return; b.getCenter(this.view.goal.target); this.core.controls.maxDistance = Math.max(120, r * 6); this.view.goal.distance = Math.max(6, r * 2.8); }
  dispose() { this.ready = false; this.app.pictureOff?.(); const place = this.app.outdoors?.pack(); this.core.place = place && place !== 'studio' ? place : null; this.core.room = null; this.core.leave(); this.room?.dispose(); this.scene = new THREE.Scene(); if (this.mine?.length) this.scene.add(...this.mine); }
}
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 1e4);
/** A short number that changes if anyone edits the triangles or the colours. */
const prints = new WeakMap();
export function print(g) {
  if (prints.has(g)) return prints.get(g);
  let h = 0x811c9dc5; for (const k of ['position', 'color']) { const a = g.attributes[k].array, n = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n[i], 0x01000193); }
  h >>>= 0; prints.set(g, h); return h;
}
/** Which scanned person stands in for one saved before the scans: the same choice as human-cast.js. */
export function castOf(p) {
  if (PEOPLE.includes(p?.kind)) return p.kind; const long = ['long', 'bun', 'ponytail', 'bob'].includes(p?.hair), dark = ['#3b2219', '#5f3424', '#8a5533'].includes(p?.skin), light = p?.skin === '#f0c8aa', hoodie = p?.outfit === 'hoodie';
  if (p?.kind === 'worker') return 'sam'; if (p?.kind === 'scientist' || p?.outfit === 'labcoat') return 'joy'; if (p?.kind === 'child') return long ? 'ella' : 'kit'; if (p?.kind === 'dress') return 'nina'; if (p?.outfit === 'suit') return 'theo';
  if (long) return light ? 'ada' : dark ? 'nina' : 'layla'; return hoodie ? 'tariq' : dark ? 'leo' : light ? 'ben' : 'max';
}
/** Plain triangles with position, normal and colour: the form both engines save. */
export function triangles(position, normal, color) {
  // Dropping the last few bits cannot be seen, and makes the file several times smaller.
  for (const a of [position, normal, color]) { const n = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < n.length; i++) n[i] &= 0xfffff800; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); return g;
}
