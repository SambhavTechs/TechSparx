// The workshop: shapes and machine parts with exact sizes, mechanisms that really
// fit together and move, clay and wireframe looks, and GLB or STL files out.
// One unit is one centimetre.
import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Workspace } from '../core/scene-manager.js';
import { studio } from '../core/aaaa-pipeline.js';
import { RageCamera } from '../rage/rage-camera.js';
import { PersonMotion } from '../rage/procedural-ik.js';
import { PEOPLE, loadPerson } from './character-world.js';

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

export class CadStudio extends Workspace {
  constructor(engine, { foley } = {}) {
    super(engine); this.name = 'cad'; this.foley = foley; this.things = []; this.serial = 0; this.raws = new Map(); this.nextId = () => Math.max(0, ...this.things.map((t) => t.id)) + 1; this.looks = 'full'; this.playing = true; this.rate = 30; this.direction = 1; this.angle = 0; this.view = new RageCamera(engine.canvas, { distance: 15, yaw: 0.65, pitch: 0.42, target: [0, 1.8, 0], min: 1, max: 90, near: 0.05, far: 400, fov: 40 }); this.look = { bloom: 0.12, exposure: 1.05 };
    const list = (from, section) => Object.entries(from).map(([kind, s]) => ({ section: typeof section === 'function' ? section(s) : section, name: s.name, tip: s.tip, add: () => { this.mark(); this.select(this.add(kind)); } })); this.sheet = { name: 'Look' };
    this.items = [...list(SHAPES, (s) => (s.metal ? 'Machine Parts' : 'Shapes')), ...list(MACHINES, 'Moving Machines'), { section: 'Moving Machines', name: 'Look', tip: 'Full materials, clay or wireframe.', add: () => this.select(this.sheet) }]; this.hint = 'Add a shape, then use Move, Resize or Rotate. Motion plays the machines.';
  }
  async load() {
    this.room = studio(this.engine, this.scene, { span: 26 }); const P = (o) => new THREE.MeshPhysicalMaterial(o); this.m = { steel: P({ color: 0x8f959d, metalness: 1, roughness: 0.34 }), bright: P({ color: 0xd8dbe0, metalness: 1, roughness: 0.14 }), alloy: P({ color: 0xc4c7cc, metalness: 1, roughness: 0.38 }), cast: P({ color: 0x3c424b, metalness: 0.6, roughness: 0.58 }), brass: P({ color: 0xc99a3c, metalness: 1, roughness: 0.26 }), red: P({ color: 0xb3221c, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }), blue: P({ color: 0x1f52a8, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }) };
    this.clay = P({ color: 0xb9a89a, roughness: 0.82 }); this.lines = new THREE.MeshBasicMaterial({ color: 0x6fe3ff, wireframe: true }); const grid = new THREE.GridHelper(40, 40, 0x56606e, 0x343a44); grid.position.y = 0.004; grid.material.transparent = true; grid.material.opacity = 0.4; this.grid = grid; this.scene.add(grid);
    const c = (this.gizmo = new TransformControls(this.view.camera, this.engine.canvas)); c.setSize(0.8); c.addEventListener('dragging-changed', (e) => { this.view.enabled = !e.value; this.view.pointers.clear(); if (e.value) this.mark(); else { this.settle(); this.changed(); } }); c.addEventListener('objectChange', () => this.changed(true)); this.scene.add(c.getHelper()); this.add('piston', {}, [-3, 0, 0]); this.add('gears', {}, [4.2, 0, -0.5]); this.select(null); this.past = [];
  }
  knows(kind) { return Object.hasOwn(SHAPES, kind ?? '') || Object.hasOwn(MACHINES, kind ?? ''); }
  add(kind, values = {}, at = null, { id, raw } = {}) {
    // 'mesh' is plain triangles: a shape from the regular version, or one a friend reshaped there.
    const model = kind === 'mesh' ? this.raws.get(raw) : null, spec = model ? { name: String(model.userData.name ?? 'Shape'), values: {}, make: () => model.geometry } : this.knows(kind) ? SHAPES[kind] ?? MACHINES[kind] : null; if (!spec) return null; id ??= this.nextId(); this.serial++; const v = Object.fromEntries(Object.entries(spec.values).map(([k, f]) => [k, Number.isFinite(values[k]) ? Math.min(f.max, Math.max(f.min, values[k])) : f.value])), t = { id, raw, model, tint: false, kind, name: spec.name, values: v, spec, holder: new THREE.Group(), colour: spec.metal ? 0x9aa0a8 : [0x2f6fd8, 0xe0562c, 0x28a06a, 0xe0a526, 0x8a55d0][this.serial % 5], clear: 0 }; if (model) { const c = model.geometry.attributes.color; t.colour = new THREE.Color(c.getX(0), c.getY(0), c.getZ(0)).getHex(); }  t.holder.userData.thing = t; this.shape(t); this.scene.add(t.holder); this.things.push(t);
    if (at) t.holder.position.fromArray(at); else { const x = ((this.things.length * 2.7) % 11) - 5; t.holder.position.set(x, 0, 3.5); this.stand(t); } return t;
  }
  shape(t) {
    t.holder.traverse((o) => o.isMesh && o.geometry.dispose()); t.holder.clear(); if (t.spec.make) { t.material ??= new THREE.MeshPhysicalMaterial({ roughness: t.spec.metal ? 0.3 : 0.36, metalness: t.spec.metal ? 1 : 0, clearcoat: t.spec.metal ? 0 : 0.7, clearcoatRoughness: 0.12 }); t.holder.add(new THREE.Mesh(t.spec.make(t.values), t.material)); this.paint(t); } else { const g = t.spec.build(t.values, this.m); t.holder.add(g); g.userData.turn(this.angle); }
    t.holder.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.full = o.material; } }); this.dress();
    const who = t.model?.userData.person; if (who && !t.figure && (who.pose ?? 'stand') === 'stand') this.embody(t, who).catch((e) => console.warn('Kept the saved copy of this person:', e));
  }
  /** Swaps a saved person for the scanned one, standing in the same place at the same height. */
  async embody(t, who) {
    const p = await loadPerson(this.engine, castOf(who)), free = () => { p.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); p.group.userData.textures.forEach((x) => x.dispose()); p.skeleton.dispose(); }; if (!this.things.includes(t)) return free();
    new PersonMotion(p.skeleton, { scale: p.size }).update(1 / 60); const box = (o) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); }, still = t.holder.children[0], a = (still.geometry.computeBoundingBox(), still.geometry.boundingBox), b = box(p.group), k = (a.max.y - a.min.y) / (b.max.y - b.min.y); if (!(k > 0 && Number.isFinite(k))) return free();
    const at = new THREE.Group(), mid = a.getCenter(new THREE.Vector3()); at.userData.figure = true; at.scale.setScalar(k); at.position.set(mid.x, a.min.y - b.min.y * k, mid.z); at.add(p.group); t.figure = { at, free }; t.holder.add(at); still.visible = false;
  }
  paint(t) {
    if (!t.material) return; const ghost = !!t.model?.userData.hole, mixed = !!t.model && !t.tint && !ghost; if (t.material.vertexColors !== mixed) { t.material.vertexColors = mixed; t.material.needsUpdate = true; } if (ghost) { t.material.color.setHex(0xaab6cc); t.material.transparent = true; t.material.opacity = 0.45; return; } t.material.color.setHex(mixed ? 0xffffff : t.colour); t.material.transparent = t.clear > 0; t.material.opacity = 1 - t.clear / 100; t.material.needsUpdate = true;
  }
  dress() { for (const t of this.things) t.holder.traverse((o) => { if (o.isMesh && o.userData.full) o.material = this.looks === 'clay' ? this.clay : this.looks === 'wire' ? this.lines : o.userData.full; }); }
  stand(t) { const b = new THREE.Box3().setFromObject(t.holder); t.holder.position.y -= b.min.y; }
  settle() { const t = this.selected; if (t?.holder) { t.holder.scale.set(...t.holder.scale.toArray().map((s) => Math.max(0.05, Math.abs(s)))); } }
  select(t) { super.select(t); if (!this.gizmo) return; if (t?.holder) this.gizmo.attach(t.holder); else this.gizmo.detach(); }
  tool(name) { const mode = { move: 'translate', resize: 'scale', rotate: 'rotate' }[name]; if (mode) this.gizmo?.setMode(mode); else this.say('That tool works in the other version of TechSparx. Here you can use Move, Resize and Rotate.'); }
  click(ray) { if (this.gizmo.axis) return; const hit = ray.intersectObjects(this.things.map((t) => t.holder), true)[0]; let o = hit?.object; while (o && !o.userData.thing) o = o.parent; this.select(o?.userData.thing ?? null); }
  grab() { return this.gizmo.axis ? { move() {}, end() {} } : false; }
  remove() { const t = this.selected; if (!t?.holder) return; this.mark(); this.select(null); this.free(t); this.things = this.things.filter((x) => x !== t); }
  free(t) { if (t.figure) { t.figure.at.removeFromParent(); t.figure.free(); t.figure = null; } t.holder.traverse((o) => o.isMesh && o.geometry.dispose()); t.material?.dispose(); this.scene.remove(t.holder); }
  copy() { const t = this.selected; if (!t?.holder) return; this.mark(); const c = this.add(t.kind, t.values, t.holder.position.clone().add(new THREE.Vector3(1.5, 0, 1.5)).toArray(), { raw: t.raw }); c.tint = t.tint; c.holder.quaternion.copy(t.holder.quaternion); c.holder.scale.copy(t.holder.scale); c.colour = t.colour; c.clear = t.clear; this.paint(c); this.select(c); }
  clearAll() { this.select(null); for (const t of this.things) this.free(t); this.things = []; }
  /** For the Size, Rotation and Color controls. Sizes are in centimetres. */
  get box() { const t = this.selected; if (!t?.holder) return null; const h = t.holder, q = h.quaternion.clone(), p = h.position.clone(), s = h.scale.clone(); h.quaternion.identity(); h.position.set(0, 0, 0); h.scale.set(1, 1, 1); const size = new THREE.Box3().setFromObject(h).getSize(new THREE.Vector3()); h.quaternion.copy(q); h.position.copy(p); h.scale.copy(s); h.updateMatrixWorld(true); return { size, scale: s }; }
  get measure() { const b = this.box; if (!b) return null; const t = this.selected, e = new THREE.Euler().setFromQuaternion(t.holder.quaternion, 'YXZ'), deg = (v) => Math.round((v * 180) / Math.PI); return { width: b.size.x * b.scale.x, height: b.size.y * b.scale.y, depth: b.size.z * b.scale.z, x: t.holder.position.x, y: t.holder.position.y, z: t.holder.position.z, spin: deg(e.y), tilt: deg(e.x), roll: deg(e.z), colour: t.colour, clear: t.clear, paint: !!t.material }; }
  set(what, value) {
    const t = this.selected; if (!t?.holder || !Number.isFinite(value)) return; const h = t.holder, axis = { width: 'x', height: 'y', depth: 'z' }[what];
    if (axis) h.scale[axis] = Math.max(0.02, value / Math.max(1e-4, this.box.size[axis])); else if (['x', 'y', 'z'].includes(what)) h.position[what] = value; else if (['spin', 'tilt', 'roll'].includes(what)) { const e = new THREE.Euler().setFromQuaternion(h.quaternion, 'YXZ'); e[{ spin: 'y', tilt: 'x', roll: 'z' }[what]] = (value * Math.PI) / 180; h.quaternion.setFromEuler(e); } else if (what === 'colour') { t.colour = value & 0xffffff; t.tint = !!t.model; this.paint(t); } else if (what === 'clear') { t.clear = value; this.paint(t); } else if (what === 'reset') { h.scale.set(1, 1, 1); h.quaternion.identity(); }
  }
  step(dt) { if (this.playing) this.angle += ((this.rate * Math.PI * 2) / 60) * dt * this.direction; }
  update() { for (const t of this.things) t.holder.children[0]?.userData.turn?.(this.angle); }
  fields() {
    const t = this.selected; if (t === this.sheet) return [{ label: 'Look', type: 'select', options: { full: 'Real materials', clay: 'Clay', wire: 'Wireframe' }, value: this.looks, set: (v) => { this.looks = v; this.dress(); } }, { label: 'Grid', type: 'check', value: this.grid.visible, set: (v) => { this.grid.visible = v; } }]; if (!t) return [];
    return Object.entries(t.spec.values).map(([k, f]) => ({ ...f, type: 'range', value: t.values[k], set: (v) => { const was = t.values[k]; t.values[k] = v; const bad = t.spec.check?.(t.values); if (bad) { t.values[k] = was; this.say(bad); return false; } this.shape(t); return true; } }));
  }
  /* ------------------------------------------------------------ files out */
  exportScene() { const root = new THREE.Group(), made = []; for (const t of this.things) { t.holder.updateMatrixWorld(true); t.holder.traverse((o) => { if (!o.isMesh || !o.userData.full) return; const f = o.userData.full, m = new THREE.MeshStandardMaterial({ color: f.color, vertexColors: f.vertexColors, metalness: f.metalness, roughness: f.roughness, transparent: f.transparent, opacity: f.opacity, side: f.side }); made.push(m); const c = new THREE.Mesh(o.geometry, m); c.name = t.name; c.applyMatrix4(o.matrixWorld); root.add(c); }); } return { root, done: () => made.forEach((m) => m.dispose()) }; }
  async glb() { const { root, done } = this.exportScene(); root.scale.setScalar(0.01); root.updateMatrixWorld(true); try { return new Blob([await new GLTFExporter().parseAsync(root, { binary: true })], { type: 'model/gltf-binary' }); } finally { done(); } }
  /** Millimetres and Z up, as slicers expect. */
  stl() { const { root, done } = this.exportScene(); root.scale.setScalar(10); root.rotation.x = Math.PI / 2; root.updateMatrixWorld(true); try { return new Blob([new STLExporter().parse(root, { binary: true })], { type: 'model/stl' }); } finally { done(); } }
  state() { const r = (a) => a.map((v) => Math.round(v * 1e4) / 1e4); return { cad: { playing: this.playing, rate: this.rate, things: this.things.map((t) => ({ id: t.id, kind: t.kind, ...(t.raw ? { raw: t.raw, tint: t.tint } : {}), values: { ...t.values }, position: r(t.holder.position.toArray()), turn: r(t.holder.quaternion.toArray()), scale: r(t.holder.scale.toArray()), colour: t.colour, clear: t.clear })) } }; }
  apply({ cad: c } = {}) {
    if (!c) return; this.clearAll(); for (const s of (Array.isArray(c.things) ? c.things : []).slice(0, 2000)) this.put(s); if (c.rate >= 0 && c.rate <= 600) this.rate = c.rate; this.playing = !!c.playing; this.changed();
  }
  /** Makes one thing from its saved state, or brings the one with that id up to date. */
  put(s) {
    if (!s || (s.kind === 'mesh' ? !this.raws.has(s.raw) : !this.knows(s.kind))) return null;
    const id = Number.isSafeInteger(s.id) && s.id > 0 ? s.id : undefined; let t = id ? this.things.find((x) => x.id === id) : null; const picked = !!t && this.selected === t;
    if (t && (t.kind !== s.kind || (t.raw ?? null) !== (s.raw ?? null) || Object.keys(t.values).some((k) => t.values[k] !== s.values?.[k]))) { if (picked) this.select(null); this.free(t); this.things = this.things.filter((x) => x !== t); t = null; }
    const fresh = !t; t ??= this.add(s.kind, s.values ?? {}, [0, 0, 0], { id, raw: s.raw }); const h = t.holder; if (nums(s.position, 3)) h.position.fromArray(s.position); if (nums(s.turn, 4) && Math.hypot(...s.turn) > 0.1) h.quaternion.fromArray(s.turn); if (nums(s.scale, 3) && s.scale.every((v) => Math.abs(v) > 1e-5)) h.scale.fromArray(s.scale);
    if (Number.isInteger(s.colour) && (!t.model || s.tint)) t.colour = s.colour & 0xffffff; t.tint = !!t.model && !!s.tint; if (s.clear >= 0 && s.clear <= 100) t.clear = s.clear; this.paint(t); if (fresh && picked) this.select(t); return t;
  }
  drop(id) { const t = this.things.find((x) => x.id === id); if (!t) return; if (this.selected === t) this.select(null); this.free(t); this.things = this.things.filter((x) => x !== t); }
  /** Changes when a thing's triangles or colours do. */
  keyOf(t) { return JSON.stringify([t.kind, t.raw ?? 0, t.values, t.model ? (t.tint ? t.colour : 0) : t.colour]); }
  /** A thing as plain coloured triangles, for saving and sharing. */
  bake(t) {
    if (t.model && !t.tint) return t.model.geometry; const turn = t.holder.children[0]?.userData.turn; turn?.(0); t.holder.updateMatrixWorld(true);
    const back = t.holder.matrixWorld.clone().invert(), m = new THREE.Matrix4(), list = []; let size = 0; t.holder.traverse((o) => { if (o.isMesh && o.userData.full) { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(m.multiplyMatrices(back, o.matrixWorld)); list.push([g, o.userData.full.color]); size += g.attributes.position.count * 3; } });
    const p = new Float32Array(size), q = new Float32Array(size), c = new Float32Array(size); let at = 0; for (const [g, k] of list) { p.set(g.attributes.position.array, at); q.set(g.attributes.normal.array, at); const col = t.model ? new THREE.Color(t.colour) : k; for (let i = 0; i < g.attributes.position.count; i++) col.toArray(c, at + i * 3); at += g.attributes.position.count * 3; g.dispose(); } turn?.(this.angle); return triangles(p, q, c);
  }
  /** Looks at everything there is. */
  fit() { if (!this.things.length) return; const b = new THREE.Box3(); for (const t of this.things) b.expandByObject(t.holder); const r = b.getSize(new THREE.Vector3()).length() / 2; if (!(r > 0)) return; b.getCenter(this.view.goal.target); this.view.max = Math.max(90, r * 6); this.view.goal.distance = Math.min(this.view.max, Math.max(4, r * 2.6)); }
  dispose() { this.gizmo?.detach(); this.gizmo?.dispose(); for (const t of this.things) { t.figure?.free(); t.figure?.at.removeFromParent(); t.holder.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); t.material?.dispose(); } Object.values(this.m ?? {}).forEach((m) => m.dispose()); this.clay?.dispose(); this.lines?.dispose(); this.room?.dispose(); }
}
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 1e4);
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
