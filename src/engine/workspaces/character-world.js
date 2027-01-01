// A scanned person on a muddy road: walk, run, jump, carry a crate, get knocked
// over, or drive. Footprints and tyre ruts stay in the mud, and rain fills them.
import * as THREE from 'three/webgpu';
import { positionWorld, vec3, mix, smoothstep, mx_noise_float } from 'three/tsl';
import { Workspace } from '../core/scene-manager.js';
import { bakeProbes, hitBox, planarReflection, probeLight } from '../core/aaaa-pipeline.js';
import { groundMaterial, loadProp, loadScan, personMaterial, propMaterial, weather } from '../core/aaaa-surface.js';
import { WorldSim, skyAt, sunColour } from '../rage/world-sim.js';
import { Bursts, TrailMap } from '../rage/terrain-deform.js';
import { RageCamera } from '../rage/rage-camera.js';
import { Vehicle, createPhysics } from '../rage/physics-world.js';
import { JOINTS, PersonMotion, makeSkeleton } from '../rage/procedural-ik.js';
import { buildCar } from './spline-city.js';

export const PEOPLE = ['ada', 'ben', 'ella', 'joy', 'kit', 'layla', 'leo', 'max', 'nina', 'sam', 'tariq', 'theo'];
const ROAD = 2.4, CRATE = new THREE.Vector3(0.24, 0.133, 0.133);
const BAKED = new Set(['ada']);          // people with light baked by scripts/blender_bake_pipeline.py --person
export const roadX = (z) => Math.sin(z * 0.045) * 3.2 + Math.sin(z * 0.017 + 1) * 2;
/** Height of the ground: a worn road between low, uneven banks. */
export function height(x, z) {
  const off = Math.abs(x - roadX(z)), bank = THREE.MathUtils.smoothstep(off, ROAD * 0.8, ROAD * 2.6);
  return bank * (0.28 + 0.3 * Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.083) + 0.06 * Math.sin(x * 0.6) * Math.sin(z * 0.53)) - 0.05 * Math.exp(-(((off - 0.8) / 0.3) ** 2)) + 0.02 * Math.sin(z * 0.9) * (1 - bank);
}

let cast = null;
export async function loadPerson(engine, id) {
  if (!PEOPLE.includes(id)) id = 'leo';
  cast ??= engine.loaders.gltf.loadAsync('models/humans/cast.glb').then((g) => g.scene.userData.people).catch((e) => { cast = null; throw e; });
  const [people, file] = await Promise.all([cast, engine.loaders.gltf.loadAsync(`models/humans/${id}.glb`)]), info = people[id], skeleton = makeSkeleton(info), group = new THREE.Group();
  const meshes = []; file.scene.traverse((o) => o.isMesh && meshes.push(o));
  const pictures = await Promise.all(meshes.map(async ({ name }) => {
    const get = async (tail, colour) => { const t = await engine.loaders.texture(`models/humans/${id}_${name}${tail}.webp`, { colour, repeat: false }); t.flipY = false; t.needsUpdate = true; return t; };
    return Promise.all([get('', true), name !== 'extra' || id === 'sam' ? get('_n', false).catch(() => null) : null, BAKED.has(id) && name !== 'extra' ? get('_bake', false).catch(() => null) : null]);
  }));
  group.add(skeleton.bones[0]); group.scale.setScalar(info.size); group.userData.textures = pictures.flat().filter(Boolean);
  meshes.forEach((source, i) => {
    const g = new THREE.BufferGeometry(); g.setIndex(source.geometry.index);
    for (const [name, a] of Object.entries(source.geometry.attributes)) {
      if (name === 'color') continue;
      if (name === 'skinIndex') { g.setAttribute(name, new THREE.Uint16BufferAttribute(Array.from(a.array), 4)); continue; }
      const data = new Float32Array(a.count * a.itemSize); for (let v = 0; v < a.count; v++) for (let c = 0; c < a.itemSize; c++) data[v * a.itemSize + c] = a.getComponent(v, c);
      g.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
    }
    const skin = new THREE.SkinnedMesh(g, personMaterial(engine, { map: pictures[i][0], normal: pictures[i][1], bake: pictures[i][2], hair: source.name === 'extra' && info.extra === 'hair' }));
    skin.name = source.name; skin.bind(skeleton, new THREE.Matrix4()); skin.frustumCulled = false; skin.castShadow = skin.receiveShadow = true; group.add(skin); source.material.dispose?.();
  });
  return { id, group, skeleton, info, size: info.size };
}
/** The point of the palm: a hand vertex on the inner side, a little below the wrist. */
function palmVertex(mesh, joint, rest, inward) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes, want = new THREE.Vector3(rest[0] + inward * 0.02, rest[1] - 0.09, rest[2]), p = new THREE.Vector3(), m = new THREE.Matrix4().makeTranslation(...rest).multiply(mesh.skeleton.boneInverses[joint]);
  let best = -1, near = Infinity;
  for (let v = 0; v < position.count; v++) { let w = 0; for (let k = 0; k < 4; k++) if (skinIndex.getComponent(v, k) === joint) w += skinWeight.getComponent(v, k); if (w < 0.9) continue; const d = p.fromBufferAttribute(position, v).applyMatrix4(m).distanceTo(want); if (d < near) { near = d; best = v; } }
  return best;
}

export class CharacterWorld extends Workspace {
  constructor(engine, { foley, person = 'ada' } = {}) {
    super(engine); this.name = 'character'; this.foley = foley; this.personId = person; this.keys = new Set(); this.boxes = []; this.props = []; this.driving = false; this.textures = [];
    this.view = new RageCamera(engine.canvas, { distance: 3.6, yaw: Math.PI, pitch: 0.16, min: 1.1, max: 14, follow: true, blocked: (a, b) => this.blocked(a, b) });
    this.look = { exposure: 1, bloom: 0.2 };
    this.items = [
      ...PEOPLE.map((id) => ({ section: 'People', name: id[0].toUpperCase() + id.slice(1), image: `models/humans/${id}.webp`, tip: 'Play as this person.', add: () => this.become(id) })),
      { section: 'World', name: 'Weather and Time', tip: 'Change the hour, the rain and the wind.', add: () => this.select(this.sky) },
      { section: 'World', name: 'Crate', tip: 'Drops a crate. Press E beside it to carry it.', add: () => this.addCrate() },
      { section: 'World', name: 'Ball', tip: 'Drops a ball to kick around.', add: () => this.addBall() },
    ];
    this.sky = { name: 'Weather and Time' }; this.hint = 'WASD or arrows to walk, Shift to run, Space to jump, E to carry, F to drive, K to stumble.';
  }
  async load() {
    const { engine, scene } = this, tier = engine.tier;
    this.world = new WorldSim(engine, scene, { hour: 12.8, fog: 0.005, reach: 44, far: 160 }); this.trail = new TrailMap();
    const [mud, , physics] = await Promise.all([loadScan(engine, 'mud'), this.world.load(), createPhysics({ ground: height, area: 120 })]);
    this.physics = physics; this.scan = mud; this.mirror = planarReflection(scene, tier, { y: -0.02 });
    this.scans = Object.fromEntries((await Promise.all(['rock_moss_set_01', 'boulder_01', 'jacaranda_tree', 'plastic_crate_03'].map((n) => loadProp(engine, n, { leafy: n === 'jacaranda_tree' })))).map((p) => [p.name, p])); const showScenery = this.addScenery();
    if (tier.probes) { const d = new THREE.Vector3(0.55, 0.74, 0.38), sky = skyAt(new THREE.Vector3(0, 1, 0), d); this.probes = probeLight(bakeProbes({ boxes: this.boxes, min: [-12, 0.25, -14], max: [12, 2.4, 14], grid: [14, 2, 16], sun: d.toArray(), sunColour: sunColour(d.y).map((c) => c * 4), sky })); }
    showScenery();
    const g = new THREE.PlaneGeometry(120, 120, 300, 300).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i))); g.computeVertexNormals();
    const bend = positionWorld.z.mul(0.045).sin().mul(3.2).add(positionWorld.z.mul(0.017).add(1).sin().mul(2)), off = positionWorld.x.sub(bend).abs().add(mx_noise_float(positionWorld.xz.mul(0.9)).mul(0.5));
    const green = smoothstep(ROAD * 0.95, ROAD * 1.5, off);
    this.ground = new THREE.Mesh(g, groundMaterial(engine, mud, { trail: this.trail, mirror: this.mirror, probes: this.probes, puddles: 0.52, tint: mix(vec3(1), vec3(0.62, 0.74, 0.4), green) })); this.ground.receiveShadow = true; scene.add(this.ground);
    this.grass = this.world.makeGrass({ trail: this.trail, spots: this.grassSpots(tier.grass) }); this.world.addRain(0); this.bursts = new Bursts(scene);
    await this.become(this.personId);
    this.addCrate(new THREE.Vector3(roadX(3) + 0.9, 0.5, 3)); this.addCrate(new THREE.Vector3(roadX(3.4) + 1, 1.3, 3.1)); this.addBall(new THREE.Vector3(roadX(5) - 0.8, 0.6, 5));
    this.carModel = buildCar(engine, 0x7c1f16, { high: true }); scene.add(this.carModel.group); this.car = new Vehicle({ ground: height, position: new THREE.Vector3(roadX(-5) - 0.2, 0, -5), yaw: 0.2 });
    for (let i = 0; i < 60; i++) this.car.step(1 / 60);
    this.view.track(this.person.position, {}); for (const k of ['x', 'y', 'z']) this.view.now[k].x = this.view.goal.target[k];
  }
  /** Mossy rocks and boulders along the banks, and a few trees behind them. */
  addScenery() {
    const rocks = this.scans.rock_moss_set_01, boulder = this.scans.boulder_01, tree = this.scans.jacaranda_tree, names = [...rocks.pieces.keys()], lists = new Map(), o = new THREE.Object3D(), put = (prop, piece) => { const k = `${prop.name}|${piece}`; if (!lists.has(k)) lists.set(k, { prop, piece, at: [] }); o.updateMatrix(); lists.get(k).at.push(o.matrix.clone()); };
    for (let i = 0; i < 26; i++) {
      const z = -26 + i * 2.05 + Math.sin(i * 5.1) * 0.7, side = i % 5 < 3 ? 1 : -1, big = i % 6 === 4, prop = big ? boulder : rocks, piece = big ? [...boulder.pieces.keys()][0] : names[(i * 7) % names.length], x = roadX(z) + side * (5.3 + 1.6 * ((i * 0.618) % 1)), g = prop.pieces.get(piece)[0].geometry; if (i % 7 === 6) continue;
      if (!g.boundingBox) g.computeBoundingBox(); const size = 0.6 + 0.5 * ((i * 0.382) % 1), dim = g.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(size), y = height(x, z) - dim.y * 0.14; o.position.set(x, y, z); o.rotation.set(0, i * 2.4, 0); o.scale.setScalar(size); put(prop, piece);
      const half = new THREE.Vector3(Math.min(dim.x, dim.z) * 0.38, dim.y * 0.42, Math.min(dim.x, dim.z) * 0.38), mid = new THREE.Vector3(x, y + dim.y * 0.45, z); this.physics.addStaticBox(mid, half); this.boxes.push({ min: mid.clone().sub(half).toArray(), max: mid.clone().add(half).toArray(), albedo: [0.2, 0.21, 0.15] });
    }
    for (const [off, z, size, turn] of [[15, 9, 0.55, 0.4], [-14, -4, 0.62, 2.1], [17, -19, 0.7, 4], [-18, 20, 0.66, 5.2]]) { const x = roadX(z) + off; o.position.set(x, height(x, z) - 0.05, z); o.rotation.set(0, turn, 0); o.scale.setScalar(size); for (const piece of tree.pieces.keys()) put(tree, piece); }
    return () => { for (const { prop, piece, at } of lists.values()) for (const { geometry, source } of prop.pieces.get(piece)) { const m = new THREE.InstancedMesh(geometry, propMaterial(prop, source, { probes: prop.leafy ? null : this.probes }), at.length); at.forEach((x, i) => m.setMatrixAt(i, x)); m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; this.scene.add(m); } };
  }
  grassSpots(count) {
    const out = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    while (out.length < count) { const z = (rnd() - 0.5) * 56, off = (ROAD * 1.05 + Math.abs(rnd() + rnd() - 1) * 15) * (rnd() < 0.5 ? -1 : 1), x = roadX(z) + off, edge = THREE.MathUtils.smoothstep(Math.abs(off), ROAD, ROAD * 1.9); if (rnd() > 0.25 + edge * 0.75) continue; out.push([x, height(x, z) - 0.01, z, (0.55 + rnd() * 0.75) * (0.5 + edge * 0.6), rnd() * 6.283]); }
    return out;
  }
  async become(id) {
    const next = await loadPerson(this.engine, id); if (this.gone) return;
    const at = this.person?.position ?? new THREE.Vector3(roadX(0), 0, 0), yaw = this.person?.yaw ?? 0; this.drop();
    if (this.figure) { this.scene.remove(this.figure.group); this.figure.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); this.figure.group.userData.textures.forEach((t) => t.dispose()); this.figure.skeleton.dispose(); }
    this.figure = next; this.personId = next.id; this.scene.add(next.group); this.person = new PersonMotion(next.skeleton, { ground: height, scale: next.size, x: at.x, z: at.z, yaw }); this.person.update(1 / 60); this.changed();
  }
  spawnSpot() { const p = this.person.position, y = this.person.yaw; return new THREE.Vector3(p.x + Math.sin(y) * 1.3, p.y + 1.1, p.z + Math.cos(y) * 1.3); }
  addCrate(at = this.spawnSpot()) { const [{ geometry, source }] = this.scans.plastic_crate_03.pieces.values().next().value, half = CRATE.clone(), mesh = new THREE.Mesh(geometry.clone().translate(0, -CRATE.y, 0), (this.crateLook ??= propMaterial(this.scans.plastic_crate_03, source))); this.addProp(mesh, { shape: 'box', half, position: at, mass: 7 }, true); }
  addBall(at = this.spawnSpot()) { const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 32, 20), (this.leather ??= new THREE.MeshPhysicalMaterial({ color: 0xc65a1e, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 }))); this.addProp(mesh, { shape: 'ball', half: new THREE.Vector3(0.12, 0.12, 0.12), position: at, mass: 0.45, bounce: 0.65 }); }
  addProp(mesh, body, carry = false) { mesh.castShadow = mesh.receiveShadow = true; this.scene.add(mesh); this.props.push({ mesh, carry, body: this.physics.addBody(body) }); if (this.props.length > 40) { const old = this.props.shift(); this.physics.remove(old.body); this.scene.remove(old.mesh); old.mesh.geometry.dispose(); } }
  carry() {
    if (this.held) return this.drop();
    const p = this.person.position, near = this.props.filter((c) => c.carry).map((c) => [c, c.body.position.distanceTo(p)]).sort((a, b) => a[1] - b[1])[0]; if (!near || near[1] > 1.5) return this.say('Stand next to a crate to carry it.');
    const skin = this.figure.group.children.filter((o) => o.isSkinnedMesh), info = this.figure.info, hands = [];
    for (const [side, sign] of [['R', 1], ['L', -1]]) { const joint = JOINTS.indexOf(`ha${side}`); for (const mesh of skin) { const vertex = palmVertex(mesh, joint, info.rest[joint], -sign); if (vertex < 0) continue; hands.push({ side, mesh, vertex, point: new THREE.Vector3(sign * CRATE.x, -0.03, 0), normal: new THREE.Vector3(sign, 0, 0), orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.25, 0, 0)), pole: new THREE.Vector3(sign * 0.35, -1, -0.35) }); break; } }
    if (hands.length !== 2) return this.say('This person cannot carry things.');
    this.held = near[0]; this.physics.remove(this.held.body); this.placeHeld(1); this.person.hold(this.held.mesh, hands);
  }
  placeHeld(k) { const p = this.person, chest = p.world[1].clone().multiplyScalar(p.scale), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), to = new THREE.Vector3(0, 0.17, 0.33).applyQuaternion(q).add(chest); this.held.mesh.position.lerp(to, k); this.held.mesh.quaternion.slerp(q, k); this.held.mesh.updateMatrixWorld(true); }
  drop() { if (!this.held) return; this.person.release(); const h = this.held; this.held = null; h.body = this.physics.addBody({ shape: 'box', half: CRATE.clone(), position: h.mesh.position, quaternion: h.mesh.quaternion, mass: 7 }); }
  knock() { const a = this.person.yaw + 2.6; this.drop(); this.person.knock('chest', new THREE.Vector3(Math.sin(a) * 3.2, 0.4, Math.cos(a) * 3.2)); this.foley?.thud(1); this.view.impulse(1.2); }
  drive() {
    if (!this.driving && this.car.position.distanceTo(this.person.position) > 3.5) return this.say('Walk up to the car first, then press F.');
    this.driving = !this.driving; this.drop(); this.figure.group.visible = !this.driving; this.view.goal.distance = this.driving ? 6.5 : 3.6;
    if (!this.driving) { const c = this.car; c.speed = 0; const x = c.position.x + Math.cos(c.yaw) * 1.6, z = c.position.z - Math.sin(c.yaw) * 1.6, yaw = c.yaw; this.person = new PersonMotion(this.figure.skeleton, { ground: height, scale: this.figure.size, x, z, yaw }); this.person.update(1 / 60); }
  }
  key(code, down) {
    if (!down) { this.keys.delete(code); return false; }
    if (!/^(Key[WASDEFK]|Arrow|Shift|Space)/.test(code)) return false; if (this.keys.has(code)) return true; this.keys.add(code);
    if (code === 'KeyE') this.carry(); else if (code === 'KeyF') this.drive(); else if (code === 'KeyK' && !this.driving) this.knock(); else if (code === 'Space' && !this.driving && !this.held) this.person.jump(); return true;
  }
  axis() { const k = (...c) => (c.some((x) => this.keys.has(x)) ? 1 : 0); return { x: k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), y: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), run: k('ShiftLeft', 'ShiftRight') }; }
  blocked(a, b) { const d = b.clone().sub(a), far = d.length(); d.divideScalar(far || 1); let best = null; for (const x of this.boxes) { const h = hitBox(a.toArray(), d.toArray(), x); if (h && h.t < far && (best === null || h.t < best)) best = h.t; } for (let t = 0.4; t < far; t += 0.25) if (a.y + d.y * t < height(a.x + d.x * t, a.z + d.z * t) + 0.12) { best = Math.min(best ?? t, t); break; } return best; }

  step(dt) {
    const a = this.axis();
    if (this.driving) {
      this.car.step(dt, { gas: Math.max(0, a.y), brake: Math.max(0, -a.y), steer: -a.x }); const c = this.car;
      if (Math.abs(c.speed) > 0.3) for (const w of c.wheels) if (w.contact) { this.trail.stamp(w.position.x, w.position.z, { width: 0.24, length: 0.3, yaw: c.yaw, depth: 0.85, tread: 90 }); if (Math.abs(c.speed) > 4 && Math.random() < 0.25) this.bursts.emit(w.position, { amount: 2, speed: 0.7, up: 0.9, colour: weather.uWetness.value > 0.3 ? [0.3, 0.26, 0.2] : [0.5, 0.42, 0.32], away: [-Math.sin(c.yaw) * 1.5, 0, -Math.cos(c.yaw) * 1.5] }); }
    } else if (this.person) {
      const yaw = this.view.goal.yaw + Math.PI, pace = a.x || a.y ? (a.run && !this.held ? 4.6 : this.held ? 1.05 : 1.45) : 0, n = Math.hypot(a.x, a.y) || 1, f = a.y / n, r = a.x / n;
      const vx = (Math.sin(yaw) * f - Math.cos(yaw) * r) * pace, vz = (Math.cos(yaw) * f + Math.sin(yaw) * r) * pace, m = this.person.mover, s = this.person.scale;
      if (this.held) this.placeHeld(0.35); this.person.update(dt, { vx, vz });
      // Walls stop the body.
      for (const b of this.boxes) { const x = m.x * s, z = m.z * s, dx = x - Math.max(b.min[0], Math.min(b.max[0], x)), dz = z - Math.max(b.min[2], Math.min(b.max[2], z)), d = Math.hypot(dx, dz); if (d < 0.28 && d > 1e-5) { m.x += (dx / d) * (0.28 - d) / s; m.z += (dz / d) * (0.28 - d) / s; } }
      for (const q of this.person.takeSteps()) this.footstep(q);
      for (const c of this.props) { if (c === this.held) continue; const d = new THREE.Vector3(c.body.position.x - m.x * s, 0, c.body.position.z - m.z * s), l = d.length(), low = c.body.position.y - this.person.position.y; if (l < 0.42 && l > 1e-4 && low < 1) c.body.push(d.multiplyScalar((Math.min(1, 0.42 - l) * 6 * Math.min(8, c.body.mass) * (0.3 + this.person.speed)) * dt * 12 / l)); }
    }
    this.physics.step(dt);
  }
  footstep({ position, speed, yaw }) {
    const off = Math.abs(position.x - roadX(position.z)), onRoad = off < ROAD * 1.15, run = Math.min(1, speed / 4.5), wet = weather.uWetness.value;
    this.trail.stamp(position.x + Math.sin(yaw) * 0.05, position.z + Math.cos(yaw) * 0.05, { width: 0.1, length: 0.29, yaw, depth: onRoad ? 0.55 + run * 0.35 : 0.2, tread: 130 });
    this.foley?.step(onRoad ? (wet > 0.5 ? 'mud' : 'dirt') : 'grass', 0.8 + run * 2.2); this.view.impulse(0.05 + run * 0.28);
    if (onRoad && (run > 0.3 || wet > 0.5)) this.bursts.emit(position, { amount: 3 + Math.round(run * 7), colour: wet > 0.4 ? [0.27, 0.23, 0.18] : [0.5, 0.42, 0.32], speed: 0.4 + run, up: 0.3 + run * 0.6 });
  }
  update(dt) {
    for (const c of this.props) if (c !== this.held) { c.mesh.position.copy(c.body.position); c.mesh.quaternion.copy(c.body.quaternion); }
    this.carModel?.pose(this.car); const at = this.driving ? this.car.position : this.person.position;
    this.trail.follow(at.x, at.z); this.trail.update(dt, this.world.rain);
    this.view.track(at, this.driving ? { speed: Math.abs(this.car.speed), yaw: this.car.yaw, height: 1.1 } : { speed: this.person.speed, yaw: this.person.yaw, height: 1.32 });
    this.world.update(dt, at, this.view.camera); this.foley?.ambient(this.world.wind, this.world.rain);
  }
  fields() {
    const w = this.world; if (this.selected !== this.sky) return [];
    return [{ label: 'Hour', type: 'range', min: 0, max: 24, step: 0.1, value: w.hour, set: (v) => w.setHour(v) }, { label: 'Rain', type: 'range', min: 0, max: 1, step: 0.05, value: w.rain, set: (v) => { w.rain = v; } }, { label: 'Wind', type: 'range', min: 0, max: 1, step: 0.05, value: w.wind, set: (v) => { w.wind = v; } }];
  }
  dive() { this.view.goal.distance = this.view.goal.distance < 1.6 ? 3.6 : 1.1; }
  state() { const p = this.person, w = this.world; return p ? { character: { id: this.personId, position: p.position.toArray().map(short), yaw: short(p.yaw), speed: short(p.speed), driving: this.driving }, weather: { hour: short(w.hour), rain: w.rain, wind: w.wind } } : {}; }
  apply({ weather: w } = {}) { if (!w || !this.world) return; for (const [k, lo, hi] of [['hour', 0, 24], ['rain', 0, 1], ['wind', 0, 1]]) if (Number.isFinite(w[k])) this.world[k] = Math.min(hi, Math.max(lo, w[k])); this.changed(); }
  dispose() { this.gone = true; this.figure?.group.userData.textures.forEach((t) => t.dispose()); this.mirror?.dispose(); this.probes?.dispose(); this.trail?.dispose(); this.bursts?.dispose(); this.scan?.dispose(); this.physics?.dispose(); this.world?.dispose(); this.crateLook?.dispose(); for (const x of Object.values(this.scans ?? {})) x.dispose(); this.leather?.dispose(); this.carModel?.dispose?.(); this.foley?.silence(); }
}
const short = (v) => Math.round(v * 1000) / 1000;
