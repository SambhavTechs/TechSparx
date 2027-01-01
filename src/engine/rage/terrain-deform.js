// The ground remembers: footprints and ruts in a rolling height map around the
// player, and particles (rain, splashes, dust, sparks) moved by the graphics card.
import * as THREE from 'three/webgpu';
import { texture, uniform, vec2, vec3, vec4, float, fract, smoothstep, positionLocal, instanceIndex, hash, cameraPosition, instancedDynamicBufferAttribute, uv, mix, max, step, billboarding, cross, normalize } from 'three/tsl';
import { weather } from '../core/aaaa-surface.js';

/** Red: how deep the ground is pressed. Green: how flattened the grass is. */
export class TrailMap {
  constructor({ size = 512, span = 26 } = {}) {
    this.size = size; this.span = span; this.data = new Uint8Array(size * size * 4);
    this.map = new THREE.DataTexture(this.data, size, size, THREE.RGBAFormat);
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping; this.map.magFilter = this.map.minFilter = THREE.LinearFilter; this.map.needsUpdate = true;
    this.centre = uniform(new THREE.Vector2()); this.cell = [0, 0]; this.dirty = false; this.wait = 0;
  }
  index(x, z) { const n = this.size, k = n / this.span; return [((Math.floor(x * k) % n) + n) % n, ((Math.floor(z * k) % n) + n) % n]; }
  /** The map wraps round; rows that come into range again start clean. */
  follow(x, z) {
    const k = this.size / this.span, cx = Math.floor(x * k), cz = Math.floor(z * k), half = this.size / 2, [ox, oz] = this.cell;
    const wipe = (col, line) => { const n = this.size, i = ((line % n) + n) % n; for (let j = 0; j < n; j++) this.data.fill(0, (col ? j * n + i : i * n + j) * 4, (col ? j * n + i : i * n + j) * 4 + 4); this.dirty = true; };
    if (Math.abs(cx - ox) >= this.size || Math.abs(cz - oz) >= this.size) { this.data.fill(0); this.dirty = true; } else {
      for (let c = ox; c < cx; c++) wipe(true, c + half); for (let c = ox; c > cx; c--) wipe(true, c - half - 1);
      for (let c = oz; c < cz; c++) wipe(false, c + half); for (let c = oz; c > cz; c--) wipe(false, c - half - 1);
    }
    this.cell = [cx, cz]; this.centre.value.set(x, z);
  }
  /** An oval dent, long along `yaw`. Depth 0 to 1. */
  stamp(x, z, { width = 0.1, length = 0.28, yaw = 0, depth = 0.8, trample = 1, tread = 0 } = {}) {
    const k = this.size / this.span, reach = Math.max(width, length) * 0.75, n = Math.ceil(reach * k), s = Math.sin(yaw), c = Math.cos(yaw);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const dx = i / k, dz = j / k, side = dx * c - dz * s, along = dx * s + dz * c, r = Math.hypot(side / (width / 2), along / (length / 2));
      if (r > 1.5) continue;
      const [px, pz] = this.index(x + dx, z + dz), at = (pz * this.size + px) * 4, grooves = tread ? 0.75 + 0.25 * Math.sign(Math.sin(along * tread)) : 1;
      const press = Math.max(0, Math.min(1, (1.15 - r) * 3)) * depth * grooves;
      this.data[at] = Math.max(this.data[at], press * 255); this.data[at + 1] = Math.max(this.data[at + 1], Math.max(0, 1.5 - r) * trample * 255);
    }
    this.dirty = true;
  }
  depthAt(x, z) { const [i, j] = this.index(x, z); return this.data[(j * this.size + i) * 4] / 255; }
  /** Grass stands up again; mud fills in when it rains. */
  update(dt, rain = 0) {
    this.wait -= dt; if (this.wait > 0) return;
    this.age = (this.age ?? 0) + 1;
    if (this.age % 20 === 0) for (let i = 0; i < this.data.length; i += 4) { if (this.data[i + 1]) { this.data[i + 1]--; this.dirty = true; } if (rain > 0.2 && this.data[i]) { this.data[i]--; this.dirty = true; } }
    if (this.dirty) { this.map.needsUpdate = true; this.dirty = false; this.wait = 0.05; }
  }
  /** Shader side: depth, slope and trample at a world x,z. */
  at(xz) {
    const place = xz.div(this.span), px = 1 / this.size, tap = (x, y) => texture(this.map, place.add(vec2(x * px, y * px))).level(0), here = tap(0, 0).toVar();
    const fade = smoothstep(this.span * 0.49, this.span * 0.4, max(xz.sub(this.centre).abs().x, xz.sub(this.centre).abs().y));
    return { depth: here.r.mul(fade), trample: here.g.mul(fade), slope: vec2(tap(-1, 0).r.sub(tap(1, 0).r), tap(0, -1).r.sub(tap(0, 1).r)).mul(fade) };
  }
  dispose() { this.map.dispose(); }
}

/* -------------------------------------------------------------- particles */

const quad = () => new THREE.PlaneGeometry(1, 1);
/** Endless rain in a box that follows the camera. Nothing is sent to the card per frame. */
export function makeRain(count, { ground = float(0), height = 9, span = 22 } = {}) {
  const group = new THREE.Group(), seed = (n) => hash(instanceIndex.add(n * 7919)), t = weather.uTime, box = vec3(seed(1), seed(2), seed(3));
  const wrap = (v, around) => fract(v.sub(around.div(span))).sub(0.5).mul(span).add(around);
  const fall = fract(box.y.sub(t.mul(seed(4).mul(0.25).add(1)))), wind = weather.uWind.mul(0.9);
  const spot = vec2(wrap(box.x, cameraPosition.x), wrap(box.z, cameraPosition.z));
  const drop = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const base = vec3(spot.x.add(wind.x.mul(fall).mul(-1)), fall.mul(height).add(ground), spot.y.add(wind.y.mul(fall).mul(-1)));
  const along = normalize(vec3(wind.x, -8.5, wind.y)), side = normalize(cross(along, cameraPosition.sub(base)));
  drop.positionNode = base.add(side.mul(positionLocal.x.mul(0.006))).add(along.mul(positionLocal.y.mul(-0.38)));
  drop.colorNode = vec4(0.75, 0.82, 0.9, smoothstep(0.5, 0, uv().x.sub(0.5).abs()).mul(0.22).mul(step(seed(5), weather.uRain)));
  const streaks = new THREE.InstancedMesh(quad(), drop, count);
  // Small crowns where drops hit.
  const age = fract(t.mul(2.2).add(seed(9))), crown = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const pop = vec3(spot.x, float(ground).add(0.02).add(age.mul(age.oneMinus()).mul(0.16)), spot.y), size = age.mul(0.05).add(0.012);
  crown.vertexNode = billboarding({ position: pop, horizontal: true, vertical: true });
  crown.positionNode = positionLocal.mul(size);
  crown.colorNode = vec4(0.8, 0.86, 0.95, smoothstep(0.5, 0.32, uv().sub(0.5).length()).mul(age.oneMinus()).mul(0.3).mul(step(seed(6), weather.uRain)));
  const splashes = new THREE.InstancedMesh(quad(), crown, Math.floor(count / 2));
  for (const m of [streaks, splashes]) { const one = new THREE.Matrix4(); for (let i = 0; i < m.count; i++) m.setMatrixAt(i, one); m.frustumCulled = false; m.castShadow = m.receiveShadow = false; group.add(m); }
  group.update = () => { group.visible = weather.uRain.value > 0.01; };
  return group;
}

/** Dust, sparks and splashes: each puff is written once, then the card moves it. */
export class Bursts {
  constructor(scene, count = 600) {
    this.count = count; this.next = 0; this.scene = scene;
    const make = () => new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.from = make(); this.move = make(); this.look = make(); this.from.array.fill(-999);
    const from = instancedDynamicBufferAttribute(this.from, 'vec4'), move = instancedDynamicBufferAttribute(this.move, 'vec4'), look = instancedDynamicBufferAttribute(this.look, 'vec4');
    const age = weather.uTime.sub(from.w), life = move.w, k = age.div(max(life, 0.01)).clamp(0, 1), alive = step(age, life);
    const spark = look.w, drag = float(1).sub(k.mul(mix(0.55, 0.12, spark)));
    const place = from.xyz.add(move.xyz.mul(age).mul(drag)).add(vec3(0, -1, 0).mul(age.mul(age)).mul(mix(0.25, 4.9, spark)));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    m.vertexNode = billboarding({ position: vec3(place.x, max(place.y, 0.005), place.z), horizontal: true, vertical: true });
    m.positionNode = positionLocal.mul(mix(k.mul(0.7).add(0.1), 0.014, spark)).mul(alive);
    const soft = smoothstep(0.5, 0, uv().sub(0.5).length());
    m.colorNode = vec4(look.xyz.mul(mix(1, float(9).mul(k.oneMinus()), spark)), soft.mul(k.oneMinus()).mul(mix(0.22, 1, spark)));
    this.mesh = new THREE.InstancedMesh(quad(), m, count); const one = new THREE.Matrix4(); for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, one);
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  emit(at, { amount = 8, colour = [0.5, 0.42, 0.33], spark = 0, speed = 0.8, life = 1.1, up = 0.6, spread = 0.1, away = [0, 0, 0] } = {}) {
    for (let i = 0; i < amount; i++) {
      const n = this.next, a = Math.random() * 6.283, r = Math.random() * speed; this.next = (n + 1) % this.count;
      this.from.setXYZW(n, at.x + (Math.random() - 0.5) * spread, at.y + 0.03, at.z + (Math.random() - 0.5) * spread, weather.uTime.value);
      this.move.setXYZW(n, Math.cos(a) * r + away[0], up * (0.4 + Math.random()), Math.sin(a) * r + away[2], life * (0.6 + Math.random() * 0.6));
      this.look.setXYZW(n, ...colour, spark);
    }
    this.from.needsUpdate = this.move.needsUpdate = this.look.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
