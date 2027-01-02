// A city that grows along roads you draw: kerbs, buildings with lit windows,
// street lamps, traffic that keeps its distance, wet asphalt and flythroughs.
import * as THREE from 'three/webgpu';
import { float, fract, hash, instanceIndex, max, mix, mx_noise_float, positionWorld, smoothstep, step, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Workspace } from '../core/scene-manager.js';
import { bakeProbes, hitBox, planarReflection, probeLight } from '../core/aaaa-pipeline.js';
import { groundMaterial, loadProp, loadScan, propMaterial, weather, wetten } from '../core/aaaa-surface.js';
import { WorldSim, skyAt, sunColour, nearestFirst } from '../rage/world-sim.js';
import { RageCamera } from '../rage/rage-camera.js';
import { Vehicle } from '../rage/physics-world.js';

const BAY = 3, LANTERN = 3.3, TREES = 8, WIDTH = 12, WALK = 3.2, KERB = 0.14;
const START = [[-46, -30], [-8, -40], [36, -32], [52, 2], [34, 34], [-6, 28], [-44, 36], [-56, 4]];

/* ------------------------------------------------------------------ cars */

/** A car modelled in code: pressed side profile, glass, lamps and turning wheels. */
export function buildCar(engine, colour = 0x8c1a16, { high = false } = {}) {
  const paint = new THREE.MeshPhysicalMaterial({ color: colour, metalness: 0.55, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.04 }), glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0e12, roughness: 0.04, metalness: 0.1, clearcoat: 1 }), rubber = new THREE.MeshStandardMaterial({ color: 0x131313, roughness: 0.88 }), alloy = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, metalness: 1, roughness: 0.28 }), white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 2.5 }), red = new THREE.MeshStandardMaterial({ color: 0x500000, emissive: 0xff1408, emissiveIntensity: 1.4 });
  const press = (points, w, bevel) => { const s = new THREE.Shape(); s.moveTo(...points[0]); for (let i = 1; i < points.length; i++) { const p = points[i]; if (p.length === 2) s.lineTo(...p); else if (p.length === 4) s.quadraticCurveTo(...p); else s.absarc(p[0], p[1], p[2], p[3], p[4], true); } return new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: high ? 5 : 2, curveSegments: high ? 24 : 10 }).translate(0, 0, -w / 2 + bevel).rotateY(-Math.PI / 2); };
  // Side view: x runs forward, y up; wheel arches are cut out of the sill.
  const shell = press([[-2.05, 0.02], [-1.74, 0.02], [-1.35, 0.02, 0.39, Math.PI, 0], [0.96, 0.02], [1.35, 0.02, 0.39, Math.PI, 0], [2.0, 0.02], [2.16, 0.06, 2.15, 0.26], [2.13, 0.46, 1.82, 0.5], [1.0, 0.62], [-1.62, 0.66], [-2.08, 0.64, -2.13, 0.44], [-2.16, 0.12, -2.05, 0.02]], 1.78, 0.09);
  const cabin = press([[1.04, 0.6], [0.34, 1.0, 0.1, 1.04], [-0.6, 1.1, -1.0, 1.0], [-1.66, 0.64]], 1.48, 0.1), roof = press([[0.16, 1.03], [-0.55, 1.13, -0.96, 1.02], [-0.92, 0.985], [-0.5, 1.07, 0.1, 0.985]], 1.5, 0.03);
  const part = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; }, box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), group = new THREE.Group(), body = new THREE.Group();
  body.add(part(shell, paint), part(cabin, glass), part(roof, paint), part(mergeGeometries([box(0.42, 0.1, 0.05, 0.62, 0.38, 2.13), box(0.42, 0.1, 0.05, -0.62, 0.38, 2.13)]), white), part(mergeGeometries([box(0.4, 0.09, 0.05, 0.6, 0.47, -2.13), box(0.4, 0.09, 0.05, -0.6, 0.47, -2.13)]), red), part(mergeGeometries([box(1.5, 0.16, 0.06, 0, 0.14, 2.14), box(1.5, 0.16, 0.06, 0, 0.14, -2.12), box(0.2, 0.13, 0.1, 0.98, 0.7, 0.72), box(0.2, 0.13, 0.1, -0.98, 0.7, 0.72)]), rubber));
  group.add(body);
  const tyre = new THREE.TorusGeometry(0.25, 0.1, high ? 16 : 8, high ? 40 : 20).scale(1, 1, 1.15).rotateY(Math.PI / 2), rim = [new THREE.CylinderGeometry(0.19, 0.19, 0.1, 24, 1, true).rotateZ(Math.PI / 2), new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12).rotateZ(Math.PI / 2)]; for (let i = 0; i < 5; i++) rim.push(new THREE.BoxGeometry(0.05, 0.19, 0.045).translate(0, 0.1, 0).rotateX((i * Math.PI * 2) / 5)); const hub = mergeGeometries(rim.map((g) => g.toNonIndexed()));
  const wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(() => { const w = new THREE.Group(); w.add(part(tyre, rubber), part(hub, alloy)); group.add(w); return w; }), turn = new THREE.Quaternion(), yawed = new THREE.Quaternion(), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);
  return { group, body, wheels, parts: [[shell, paint], [cabin, glass], [roof, paint], [tyre, rubber], [hub, alloy]], pose(v) { body.position.copy(v.position); body.position.y -= 0.02; body.quaternion.copy(v.quaternion); v.wheels.forEach((w, i) => { wheels[i].position.set(w.position.x, w.position.y + v.radius, w.position.z); wheels[i].quaternion.copy(yawed.setFromAxisAngle(AY, v.yaw + (w.front ? v.steer : 0))).multiply(turn.setFromAxisAngle(AX, v.turned)); }); }, dispose() { for (const m of [paint, glass, rubber, alloy, white, red]) m.dispose(); } };
}

/* ----------------------------------------------------------------- roads */

/** Evenly spaced points and sideways directions along a closed road. */
export function layRoad(points, gap = 2) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal'), length = curve.getLength(), n = Math.max(8, Math.round(length / gap)), at = [], side = [];
  for (let i = 0; i < n; i++) { const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n); at.push(p); side.push(new THREE.Vector3(t.z, 0, -t.x).normalize()); }
  return { curve, length, at, side, n };
}
export function ribbon({ at, side, n, length }, from, to, y) {
  const pos = [], uvs = [], idx = []; for (let i = 0; i <= n; i++) { const p = at[i % n], s = side[i % n]; for (const o of [from, to]) { pos.push(p.x + s.x * o, y, p.z + s.z * o); uvs.push(o, (i / n) * length); } }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}
/** Keeps buildings off the road, wherever it bends, and off each other. */
export function placeBuildings(road, seed = 3) {
  const out = []; let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646, edge = WIDTH / 2 + WALK;
  for (const way of [1, -1]) for (let i = 0, next = 0; i < road.n; i++) {
    if (i < next) continue; const w = BAY * (3 + Math.floor(rnd() * 4)), d = BAY * (3 + Math.floor(rnd() * 3)), floors = 3 + Math.floor(rnd() ** 1.4 * 7), h = floors * BAY + 1, p = road.at[i], n = road.side[i], c = p.clone().addScaledVector(n, way * (edge + d / 2 + 0.4)), r = Math.hypot(w, d) / 2;
    const yaw = Math.atan2(-way * n.x, -way * n.z), inside = (q, grow) => { const x = q.x - c.x, z = q.z - c.z, a = Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)), b = Math.abs(x * Math.sin(yaw) + z * Math.cos(yaw)); return a < w / 2 + grow && b < d / 2 + grow; };
    if (road.at.some((q) => inside(q, edge - 0.3)) || out.some((b) => b.centre.distanceTo(c) < (b.r + r) * 0.78)) continue;
    out.push({ centre: c, w, d, h, floors, yaw, r, seed: rnd() }); next = i + Math.ceil((w + 1.2) / (road.length / road.n));
  }
  return out;
}

/* ------------------------------------------------------------- workspace */

export class SplineCity extends Workspace {
  constructor(engine, { foley } = {}) {
    super(engine); this.name = 'city'; this.foley = foley; this.points = START.map((p) => [...p]); this.cars = 26; this.keys = new Set(); this.drawing = false; this.parts = []; this.boxes = [];
    this.view = new RageCamera(engine.canvas, { distance: 30, yaw: 0.9, pitch: 0.32, target: [-6, 4, 8], min: 3, max: 220, far: 1400, fov: 48, blocked: (a, b) => (this.driving ? this.blocked(a, b) : null) }); this.look = { bloom: 0.3, exposure: 1 };
    this.sky = { name: 'Weather and Traffic' }; this.hint = 'Choose Build to move the road: drag a marker, or click the ground to add one. Press F to drive.';
    this.items = [{ section: 'City', name: 'Weather and Traffic', tip: 'Hour, rain, wind and how many cars.', add: () => this.select(this.sky) }, { section: 'City', name: 'Flythrough', tip: 'Flies the camera along the road.', add: () => this.dive() }, { section: 'City', name: 'Drive', tip: 'Drive a car yourself. F gets out again.', add: () => this.drive() }, { section: 'City', name: 'New Buildings', tip: 'Another set of buildings on the same road.', add: () => { this.mark(); this.seed = (this.seed ?? 3) + 11; this.rebuild(); } }];
  }
  async load() {
    const { engine, scene } = this; this.world = new WorldSim(engine, scene, { hour: 17.1, fog: 0.0032, reach: 110, far: 260 }); this.world.rain = 0;
    [this.asphalt, this.cobble] = await Promise.all([loadScan(engine, 'asphalt'), loadScan(engine, 'cobble'), this.world.load()]); [this.brick, this.factory, this.plaster] = await Promise.all(['brick_wall_001', 'factory_brick', 'grey_plaster_02'].map((n) => loadScan(engine, n)));
    this.props = Object.fromEntries((await Promise.all(['apartments', 'street_lamp_01', 'jacaranda_tree', 'covered_car', 'metal_trash_can', 'fire_hydrant', 'exterior_aircon_unit'].map((n) => loadProp(engine, n, { leafy: n === 'jacaranda_tree' })))).map((p) => [p.name, p])); this.world.addRain(0); weather.uWetness.value = 0.55; this.mirror = planarReflection(scene, engine.tier, { y: 0.02 });
    this.marks = new THREE.Group(); this.marks.visible = false; scene.add(this.marks); this.rebuild();
  }
  clear() { for (const o of this.parts) { this.scene.remove(o); o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); if (!o.userData.shared) o.material?.dispose?.(); } this.parts = []; this.probes?.dispose(); this.probes = null; }
  put(mesh, shared = false) { mesh.userData.shared = shared; mesh.receiveShadow = true; this.parts.push(mesh); this.scene.add(mesh); return mesh; }
  many(geometry, material, matrices, shadow = true) { const m = new THREE.InstancedMesh(geometry, material, Math.max(1, matrices.length)); matrices.forEach((x, i) => m.setMatrixAt(i, x)); m.count = matrices.length; m.castShadow = shadow; m.computeBoundingSphere(); return this.put(m); }
  rebuild() {
    this.clear(); this.looks = new Map(); this.triangles = 0; const { engine } = this, road = (this.road = layRoad(this.points)), blocks = (this.blocks = placeBuildings(road, this.seed ?? 3));
    this.boxes = blocks.map((b) => { const c = Math.abs(Math.cos(b.yaw)), s = Math.abs(Math.sin(b.yaw)), x = (b.w * c + b.d * s) / 2, z = (b.w * s + b.d * c) / 2; return { min: [b.centre.x - x, 0, b.centre.z - z], max: [b.centre.x + x, b.h, b.centre.z + z], albedo: [0.34 + b.seed * 0.2, 0.3 + b.seed * 0.16, 0.27 + b.seed * 0.12] }; });
    if (engine.tier.probes) { const d = new THREE.Vector3(); this.world.update(0, new THREE.Vector3(), this.view.camera); d.copy(this.world.direction); this.probes = probeLight(bakeProbes({ boxes: this.boxes, min: [-80, 1, -62], max: [80, 26, 62], grid: [26, 2, 20], rays: 40, sun: d.toArray(), sunColour: sunColour(Math.max(0, d.y)).map((c) => c * 4), sky: skyAt(new THREE.Vector3(0, 1, 0), d) })); }
    const across = uv().x, along = uv().y, line = (x, w) => smoothstep(w, w - 0.02, across.sub(x).abs()), worn = smoothstep(-0.35, 0.2, mx_noise_float(positionWorld.xz.mul(2.4))), dash = step(fract(along.div(6)), 0.5);
    const lane = { colour: vec3(0.72, 0.7, 0.64), mask: max(line(0, 0.07).mul(dash), max(line(WIDTH / 2 - 2.15, 0.05), line(-WIDTH / 2 + 2.15, 0.05))).mul(worn).mul(0.85) };
    this.put(new THREE.Mesh(ribbon(road, -WIDTH / 2, WIDTH / 2, 0.02), groundMaterial(engine, this.asphalt, { lane, mirror: this.mirror, probes: this.probes, puddles: 0.6 })));
    for (const s of [1, -1]) { const path = this.put(new THREE.Mesh(ribbon(road, s * (WIDTH / 2 + 0.16), s * (WIDTH / 2 + WALK), KERB), s === 1 ? (this.paving = groundMaterial(engine, this.cobble, { probes: this.probes, puddles: 0.3, tint: vec3(0.9) })) : this.paving), s === 1); path.castShadow = false; }
    const stone = []; for (let i = 0; i < road.n; i++) for (const s of [1, -1]) { const a = road.at[i].clone().addScaledVector(road.side[i], s * (WIDTH / 2 + 0.08)), b = road.at[(i + 1) % road.n].clone().addScaledVector(road.side[(i + 1) % road.n], s * (WIDTH / 2 + 0.08)), d = b.clone().sub(a), m = new THREE.Matrix4().makeRotationY(Math.atan2(d.x, d.z)); stone.push(m.setPosition(a.add(b).multiplyScalar(0.5).setY(KERB / 2)).multiply(new THREE.Matrix4().makeScale(0.17, KERB + 0.02, d.length() * 0.985))); }
    const kerb = new THREE.MeshStandardNodeMaterial(); wetten(kerb, { colour: vec3(0.33, 0.33, 0.325).mul(mx_noise_float(positionWorld.mul(9)).mul(0.14).add(1)), roughness: float(0.8), probes: this.probes }); this.many(new THREE.BoxGeometry(1, 1, 1), kerb, stone);
    const base = this.put(new THREE.Mesh(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), groundMaterial(engine, this.asphalt, { probes: null, puddles: 0.2, tint: vec3(0.72, 0.72, 0.7) }))); base.position.y = -0.03;
    this.buildings(blocks); this.streetLamps(road); this.traffic(road); this.markers();
  }
  /** One instanced mesh for each material of a prop piece. */
  place(prop, piece, matrices, { shadow = true, glow = null, scan = null } = {}) {
    if (!matrices.length) return;
    for (const { geometry, source } of prop.pieces.get(piece) ?? []) {
      const glass = /glass|bulb/.test(source.name), key = `${prop.name}|${source.name}|${scan?.name ?? ''}|${glass}`, m = this.looks.get(key) ?? propMaterial(prop, source, { probes: this.probes, glow: glass ? glow : null, scan: glass ? null : scan }); this.looks.set(key, m);
      this.many(scan ? flatMapped(geometry, scan.tile) : geometry, m, matrices, shadow && !glass); this.triangles += ((geometry.index?.count ?? geometry.attributes.position.count) / 3) * matrices.length;
    }
  }
  /**
   * Apartment blocks put together from a real facade kit: 3 metre bays, one piece each.
   * Window frames near the street are full detail; higher floors and side walls use a light copy.
   */
  buildings(blocks) {
    const kit = this.props.apartments, lists = new Map(), at = new THREE.Matrix4(), night = this.world.u.lampOn, add = (piece, style, m) => { const k = `${piece}|${style}`; if (!lists.has(k)) lists.set(k, []); lists.get(k).push(m); }, cores = [], roofs = [], units = [];
    for (const b of blocks) {
      const home = new THREE.Matrix4().makeRotationY(b.yaw).setPosition(b.centre.x, b.centre.y + KERB, b.centre.z), floors = b.floors, style = Math.floor(b.seed * 3.999), pick = (n) => { const x = Math.sin((b.seed * 97 + n) * 12.9898) * 43758.5453; return x - Math.floor(x); };
      for (let side = 0; side < 4; side++) {
        const bays = (side % 2 ? b.d : b.w) / BAY, half = [[-b.w / 2, b.d / 2], [b.w / 2, b.d / 2], [b.w / 2, -b.d / 2], [-b.w / 2, -b.d / 2]][side], wall = home.clone().multiply(new THREE.Matrix4().makeRotationY((side * Math.PI) / 2).setPosition(half[0], 0, half[1])), spot = (x, y) => wall.clone().multiply(at.makeTranslation(x, y, 0));
        for (let i = 0; i < bays; i++) {
          const column = side === 0 ? ['small_01', 'double_02', 'large_02'][Math.floor(pick(Math.min(i, bays - 1 - i)) * 3)] : pick(side * 9 + i) > 0.45 ? 'small_01' : null;
          for (let f = 0; f < floors; f++) {
            const m = spot(i * BAY, f * BAY), door = side === 0 && f === 0 && i === Math.floor(bays / 2);
            if (door) { const d = b.w > 12 ? 'large_01' : 'small_01'; add(`wall_door_centered_${d}`, style, m); add(`door_centered_${d}`, 0, m); } else if (!column) add('wall_standard_standard_01', style, m);
            else { add(`wall_window_centered_${column}`, style, m); add(`${side === 0 && f < 3 ? '' : 'far_'}window_centered_${column}`, 0, m); }
          }
          add('cornice_standard_standard_01', 0, spot(i * BAY, BAY - 0.1)); add('crown_standard_standard_01', 0, spot(i * BAY, floors * BAY));
        }
        for (let f = 0; f < floors; f++) add('wall_pier_corner_01', style, spot(0, f * BAY));
        add('cornice_pier_corner_01', 0, spot(0, BAY - 0.1)); add('crown_pier_corner_01', 0, spot(0, floors * BAY));
      }
      const box = (x, y, z, w, h, d) => home.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeScale(w, h, d)), top = floors * BAY; cores.push(box(0, top / 2, 0, b.w - 0.7, top, b.d - 0.7)); roofs.push(box(0, KERB / -2, 0.35, b.w + 0.1, KERB + 0.1, b.d + 0.8), box(0, top + 0.05, 0, b.w - 0.04, 0.12, b.d - 0.04));
      for (let i = 0; i < 1 + Math.floor(b.seed * 3); i++) units.push(home.clone().multiply(new THREE.Matrix4().makeRotationY(b.seed * 6).setPosition((pick(i + 40) - 0.5) * (b.w - 3), top + 0.11, (pick(i + 50) - 0.5) * (b.d - 3))));
    }
    const lit = step(0.5, hash(instanceIndex.add(13))), warm = mix(vec3(1, 0.6, 0.26), vec3(0.78, 0.87, 1), step(0.82, hash(instanceIndex.add(301)))), glow = warm.mul(lit).mul(hash(instanceIndex.add(97)).mul(0.9).add(0.3)).mul(night), walls = [null, this.brick, this.factory, this.plaster];
    for (const [key, list] of lists) { const [piece, style] = key.split('|'); this.place(kit, piece, list, { glow, scan: walls[style], shadow: !/^(far_)?window/.test(piece) }); }
    const dark = new THREE.MeshStandardNodeMaterial({ color: 0x0b0c0e, roughness: 1 }); this.many(new THREE.BoxGeometry(1, 1, 1), dark, cores); const felt = new THREE.MeshStandardNodeMaterial(); wetten(felt, { colour: vec3(0.16, 0.16, 0.165).mul(mx_noise_float(positionWorld.mul(1.6)).mul(0.2).add(1)), roughness: float(0.9), probes: this.probes }); this.many(new THREE.BoxGeometry(1, 1, 1), felt, roofs);
    this.place(this.props.exterior_aircon_unit, 'exterior_aircon_unit', units);
  }
  /** Lamps, trees, parked cars, bins and hydrants along the pavement. */
  streetLamps(road) {
    const { props } = this, all = (prop, list, o) => { for (const piece of prop.pieces.keys()) this.place(prop, piece, list, o); }, lampsAt = [], lamps = [], trees = [], parked = [], bins = [], hydrants = [], warm = new THREE.Color(1, 0.68, 0.36), gap = road.length / road.n, every = Math.max(3, Math.round(16 / gap)), spot = (i, off, y, turn = 0, size = 1) => { const n = road.side[i % road.n], p = road.at[i % road.n]; return new THREE.Matrix4().makeRotationY(Math.atan2(-n.z, n.x) + turn).setPosition(p.x + n.x * off, y, p.z + n.z * off).multiply(new THREE.Matrix4().makeScale(size, size, size)); }; this.solids = [...this.boxes];
    for (let i = 0, k = 0; i < road.n - every / 2; i += every, k++) {
      const way = k % 2 ? 1 : -1, edge = WIDTH / 2 + 0.55; lampsAt.push(spot(i, way * edge, KERB)); const n = road.side[i], p = road.at[i]; lamps.push({ position: new THREE.Vector3(p.x + n.x * way * edge, LANTERN + KERB, p.z + n.z * way * edge), colour: warm, power: 1 });
      if (k % 3 === 0) bins.push(spot(i + 1, way * edge, KERB, k)); if (k % 5 === 2) hydrants.push(spot(i + 2, way * edge, KERB, way > 0 ? 0 : Math.PI));
      if (k % 4 !== 3) { const j = (i + Math.floor(every / 2)) % road.n, q = road.at[j], m = road.side[j], x = q.x - m.x * way * (WIDTH / 2 - 1.05), z = q.z - m.z * way * (WIDTH / 2 - 1.05); parked.push(spot(j, -way * (WIDTH / 2 - 1.05), 0.02, k % 3 ? 0 : Math.PI)); this.solids.push({ min: [x - 1.2, 0, z - 1.2], max: [x + 1.2, 1.4, z + 1.2] }); }
      for (const s of [1, -1]) { const j = (i + Math.floor(every / 3)) % road.n, q = road.at[j].clone().addScaledVector(road.side[j], s * (WIDTH / 2 + 5)); if (trees.length < TREES && !this.boxes.some((b) => q.x > b.min[0] - 4 && q.x < b.max[0] + 4 && q.z > b.min[2] - 4 && q.z < b.max[2] + 4) && !road.at.some((r) => r.distanceTo(q) < WIDTH / 2 + 1.5)) trees.push(spot(j, s * (WIDTH / 2 + 5), -0.03, i * 1.7, 0.34 + 0.1 * ((k * 0.618) % 1))); }
    }
    const lit = vec3(1, 0.7, 0.4).mul(this.world.u.lampOn.mul(5).add(0.06)); all(props.street_lamp_01, lampsAt, { glow: lit }); all(props.jacaranda_tree, trees); all(props.covered_car, parked); all(props.metal_trash_can, bins); all(props.fire_hydrant, hydrants); this.parked = parked.length; this.trees = trees.length; this.world.setLamps(lamps);
    // Real lights for the nearest few only; the fog glow covers the rest.
    this.spots = Array.from({ length: this.engine.tier.name === 'low' ? 2 : 6 }, () => { const s = new THREE.SpotLight(0xffb469, 0, 18, 1.3, 0.8, 2); s.userData.shared = true; this.scene.add(s, s.target); this.parts.push(s, s.target); return s; });
  }
  traffic(road) {
    const looks = [0xa8201a, 0x20324a, 0xd8d8d4, 0x15171a, 0x4d5a52, 0xb98a2f], model = buildCar(this.engine, 0xffffff), count = this.cars; model.dispose(); this.fleet = [];
    for (let i = 0; i < count; i++) this.fleet.push({ way: i % 2 ? 1 : -1, s: ((i >> 1) * road.length * 2) / count + (i % 2) * 5, v: 8, top: 8 + ((i * 0.618) % 1) * 4, colour: looks[i % looks.length], turned: 0 });
    const paint = new THREE.MeshPhysicalMaterial({ metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 }), shared = model.parts.map(([g, m]) => [g, m.color.getHex() === 0xffffff ? paint : m.clone()]); const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.4, 3.4) }), tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.12, 0.05) }), light = (z) => mergeGeometries([new THREE.BoxGeometry(0.4, 0.1, 0.05).translate(0.62, 0.42, z), new THREE.BoxGeometry(0.4, 0.1, 0.05).translate(-0.62, 0.42, z)]); shared.push([light(2.14), lamp], [light(-2.14), tail]);
    this.fleetMeshes = shared.map(([g, m], k) => { const wheel = k === 3 || k === 4, mesh = new THREE.InstancedMesh(g, m, Math.max(1, count * (wheel ? 4 : 1))); mesh.count = count * (wheel ? 4 : 1); mesh.frustumCulled = false; mesh.castShadow = k < 4; mesh.userData.wheel = wheel; if (m === paint) { const c = new THREE.Color(); this.fleet.forEach((f, i) => mesh.setColorAt(i, c.setHex(f.colour))); } return this.put(mesh); });
  }
  markers() {
    this.marks.children.slice().forEach((o) => { o.geometry.dispose(); this.marks.remove(o); }); this.markMaterial ??= new THREE.MeshBasicMaterial({ color: 0x4fe3ff });
    this.points.forEach(([x, z], i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1.1, 20, 12), this.markMaterial); m.position.set(x, 1.4, z); m.userData.index = i; this.marks.add(m); });
  }
  tool(name) { this.drawing = name === 'build'; this.marks.visible = this.drawing; if (this.drawing) this.say('Drag a marker to bend the road, or click the ground to add one.'); }
  grab(ray) {
    if (!this.drawing) return false; const hit = ray.intersectObjects(this.marks.children)[0]; if (!hit) return false; this.mark(); const i = hit.object.userData.index, plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), at = new THREE.Vector3();
    return { move: (r) => { if (r.ray.intersectPlane(plane, at)) { this.points[i] = [clampTo(at.x), clampTo(at.z)]; hit.object.position.set(this.points[i][0], 1.4, this.points[i][1]); } }, end: () => this.rebuild() };
  }
  click(ray) {
    if (!this.drawing) return; const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); if (!at || this.points.length > 24) return; this.mark();
    let best = 0, near = Infinity; this.points.forEach((p, i) => { const q = this.points[(i + 1) % this.points.length], d = at.distanceTo(new THREE.Vector3((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2)); if (d < near) { near = d; best = i + 1; } }); this.points.splice(best, 0, [clampTo(at.x), clampTo(at.z)]); this.rebuild();
  }
  dive() { if (this.view.flight) { this.view.flight = null; return; } const pts = this.road.at.filter((_, i) => i % 4 === 0).map((p, i) => p.clone().setY(3.2 + 2.2 * Math.sin(i * 0.35))); this.view.fly(new THREE.CatmullRomCurve3(pts, true), this.road.length / 11); this.say('Press the button again to stop flying.'); }
  drive() {
    if (this.driving) { this.driving = false; this.view.follow = false; this.scene.remove(this.mine.group); this.view.press('home'); return; }
    if (!this.mine) { this.mine = buildCar(this.engine, 0xc4560f, { high: true }); } this.view.flight = null; const p = this.road.at[0].clone().addScaledVector(this.road.side[0], 2), t = this.road.at[1].clone().sub(this.road.at[0]); this.car = new Vehicle({ position: p, yaw: Math.atan2(t.x, t.z) }); this.scene.add(this.mine.group); this.driving = true; this.view.follow = true; this.view.goal.distance = 6.5; this.view.goal.pitch = 0.18; this.view.goal.yaw = this.car.yaw + Math.PI; this.say('WASD or arrows to drive, F to get out.');
  }
  key(code, down) { if (!/^(Key[WASDF]|Arrow)/.test(code)) return false; if (!down) { this.keys.delete(code); return false; } if (code === 'KeyF' && !this.keys.has(code)) this.drive(); this.keys.add(code); return this.driving || code === 'KeyF'; }
  blocked(a, b) { const d = b.clone().sub(a), far = d.length(); d.divideScalar(far || 1); let best = null; for (const x of this.boxes) { const h = hitBox(a.toArray(), d.toArray(), x); if (h && h.t < far && (best === null || h.t < best)) best = h.t; } return best; }
  step(dt) {
    const L = this.road.length; for (const c of this.fleet) { let gap = 99; for (const o of this.fleet) if (o !== c && o.way === c.way) { const d = ((((o.s - c.s) * c.way) % L) + L) % L; if (d < gap) gap = d; } const want = Math.min(c.top, Math.max(0, (gap - 6.5) * 0.9)); c.v += Math.max(-7, Math.min(2.5, (want - c.v) * 1.6)) * dt; c.s = (((c.s + c.v * c.way * dt) % L) + L) % L; c.turned += (c.v * dt) / 0.33; }
    if (this.driving) { const k = (...x) => (x.some((q) => this.keys.has(q)) ? 1 : 0), was = this.car.position.clone(); this.car.step(dt, { gas: k('KeyW', 'ArrowUp'), brake: k('KeyS', 'ArrowDown'), steer: k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') }); const p = this.car.position; if (this.solids.some((b) => p.x > b.min[0] - 1 && p.x < b.max[0] + 1 && p.z > b.min[2] - 1 && p.z < b.max[2] + 1)) { p.x = was.x; p.z = was.z; if (Math.abs(this.car.speed) > 2) { this.foley?.thud(Math.abs(this.car.speed) / 6); this.view.impulse(0.8); } this.car.speed *= -0.25; } }
  }
  update(dt) {
    const { road } = this, { m, w, one, up, p, t, side } = LOOP;
    this.fleet.forEach((c, i) => { const u = c.s / road.length, k0 = u % 1; road.curve.getPointAt(k0, p); road.curve.getTangentAt(k0, t).multiplyScalar(c.way); p.addScaledVector(side.set(-t.z, 0, t.x), 2); m.makeRotationAxis(up, Math.atan2(t.x, t.z)).setPosition(p.x, 0.36, p.z); for (const mesh of this.fleetMeshes) if (!mesh.userData.wheel) mesh.setMatrixAt(i, m); else for (let k = 0; k < 4; k++) { w.makeRotationX(c.turned).setPosition(k % 2 ? 0.8 : -0.8, 0, k < 2 ? 1.35 : -1.35); mesh.setMatrixAt(i * 4 + k, one.copy(m).multiply(w)); } }); for (const mesh of this.fleetMeshes) mesh.instanceMatrix.needsUpdate = true;
    const focus = this.driving ? this.car.position : this.view.flight ? this.view.camera.position : this.view.goal.target; if (this.driving) { this.mine.pose(this.car); this.view.track(this.car.position, { speed: Math.abs(this.car.speed), yaw: this.car.yaw, height: 1.15 }); }
    this.world.update(dt, focus, this.view.camera); this.foley?.ambient(this.world.wind * 0.6, this.world.rain); const near = (this.nearSpots ??= nearestFirst())(this.world.lamps, focus); this.spots.forEach((s, i) => { const l = near[i]; if (!l) { s.intensity = 0; return; } s.position.copy(l.position); s.target.position.copy(l.position).setY(0); s.target.updateMatrixWorld(); s.intensity = 75 * this.world.u.lampOn.value; });
  }
  fields() { const w = this.world; if (this.selected !== this.sky) return []; return [{ label: 'Hour', type: 'range', min: 0, max: 24, step: 0.1, value: w.hour, set: (v) => w.setHour(v) }, { label: 'Rain', type: 'range', min: 0, max: 1, step: 0.05, value: w.rain, set: (v) => { w.rain = v; } }, { label: 'Wind', type: 'range', min: 0, max: 1, step: 0.05, value: w.wind, set: (v) => { w.wind = v; } }, { label: 'Cars', type: 'range', min: 0, max: 60, step: 2, value: this.cars, commit: (v) => { this.cars = v; this.rebuild(); } }]; }
  state() { const w = this.world; return { city: { points: this.points.map((p) => p.map((v) => Math.round(v * 10) / 10)), cars: this.cars, seed: this.seed ?? 3 }, weather: { hour: Math.round(w.hour * 100) / 100, rain: w.rain, wind: w.wind } }; }
  apply({ city, weather: k } = {}) {
    if (k) for (const [n, lo, hi] of [['hour', 0, 24], ['rain', 0, 1], ['wind', 0, 1]]) if (Number.isFinite(k[n])) this.world[n] = Math.min(hi, Math.max(lo, k[n]));
    if (city) { const p = Array.isArray(city.points) ? city.points.filter((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)).slice(0, 25).map((q) => q.map(clampTo)) : []; if (p.length >= 4) this.points = p; if (Number.isFinite(city.cars)) this.cars = Math.min(60, Math.max(0, Math.round(city.cars))); if (Number.isInteger(city.seed) && city.seed > 0 && city.seed < 1e9) this.seed = city.seed; this.rebuild(); } this.changed();
  }
  dispose() { this.clear(); this.mirror?.dispose(); this.asphalt?.dispose(); this.cobble?.dispose(); for (const x of [this.brick, this.factory, this.plaster, ...Object.values(this.props ?? {})]) x?.dispose(); this.mine?.dispose(); this.markMaterial?.dispose(); this.world?.dispose(); this.foley?.silence(); }
}
/** A wall panel whose picture is laid out in metres, so bricks run on from one bay to the next. */
function flatMapped(geometry, tile) { const g = geometry.clone(), p = g.attributes.position, at = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { at[i * 2] = (p.getX(i) - p.getZ(i)) / tile; at[i * 2 + 1] = p.getY(i) / tile; } g.setAttribute('uv', new THREE.BufferAttribute(at, 2)); return g; }
/** Used by every frame, so the loop makes no new ones. */
const LOOP = { m: new THREE.Matrix4(), w: new THREE.Matrix4(), one: new THREE.Matrix4(), up: new THREE.Vector3(0, 1, 0), p: new THREE.Vector3(), t: new THREE.Vector3(), side: new THREE.Vector3() };
const clampTo = (v) => Math.max(-75, Math.min(75, v));
