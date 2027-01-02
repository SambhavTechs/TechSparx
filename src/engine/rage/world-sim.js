// The outdoors: a 24 hour sky, sun and moon, a photographed sky that lines up with
// the sun around midday, fog lit by the sun and by lamps, wind, grass and rain.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, uniformArray, texture, vec3, vec4, float, mix, smoothstep, exp, pow, max, positionWorld, positionLocal, cameraPosition, output, equirectUV, normalWorld, uv, atan, sqrt, int,
  mx_noise_float, hash, instanceIndex, floor, step, sin, attribute, transformNormalToView,
} from 'three/tsl';
import { SunLight } from '../core/aaaa-pipeline.js';
import { weather } from '../core/aaaa-surface.js';
import { makeRain } from './terrain-deform.js';

/* Measured from the picture: where the sun is in kloofendal_48d_partly_cloudy_puresky. */
export const HDRI = { url: 'public/skies/day/kloofendal_48d_partly_cloudy_puresky_4k.hdr', sun: new THREE.Vector3(0.55474, 0.74147, 0.37748) };
const WEST = new THREE.Vector3().crossVectors(HDRI.sun, new THREE.Vector3(0, 1, 0)).normalize();
/** Direction to the sun. Noon is exactly the sun in the photographed sky; it rises at 6 and sets at 18. */
export function sunAt(hour, out = new THREE.Vector3()) {
  const a = ((hour - 12) / 24) * Math.PI * 2;
  return out.copy(HDRI.sun).multiplyScalar(Math.cos(a)).addScaledVector(WEST, Math.sin(a)).normalize();
}

/* Rayleigh (air) and Mie (haze) scattering, one layer thick each. */
const AIR = [0.049, 0.113, 0.278], HAZE = 0.03;
const pathLength = (y) => 1 / (Math.max(y, 0) + 0.15 * Math.pow(93.885 - Math.acos(Math.min(1, Math.max(0, y))) * 57.2958, -1.253));
/** Sunlight left after the air between the sun and the ground. */
export const sunColour = (y) => AIR.map((t) => Math.exp(-(t + HAZE) * pathLength(y)));
export function skyAt(dir, sun, haze = HAZE) {
  const mu = dir.dot(sun), g = 0.76, ray = 0.0597 * (1 + mu * mu), mie = (0.0796 * (1 - g * g)) / Math.pow(1 + g * g - 2 * g * mu, 1.5), path = pathLength(dir.y), up = THREE.MathUtils.smoothstep(sun.y, -0.12, 0.08), left = sunColour(Math.max(sun.y, 0));
  return AIR.map((t, i) => (22 * up * left[i] * (t * ray + haze * mie) / (t + haze)) * (1 - Math.exp(-(t + haze) * path)) + [0.004, 0.006, 0.013][i]);
}

export class WorldSim {
  constructor(engine, scene, { hour = 12.6, fog = 0.006, reach = 60, far = 220 } = {}) {
    Object.assign(this, { engine, scene, hour, rain: 0, overcast: 0, wind: 0.5, lamps: [], owned: [] });
    this.sun = new SunLight(scene, engine.tier, { reach, far });
    this.fill = new THREE.HemisphereLight(0xffffff, 0x554433, 0.5); scene.add(this.fill);
    this.direction = new THREE.Vector3();
    this.u = {
      sun: uniform(new THREE.Vector3(0, 1, 0)), left: uniform(new THREE.Vector3(1, 1, 1)), up: uniform(1), photo: uniform(0), turn: uniform(new THREE.Vector2(1, 0)), haze: uniform(HAZE),
      fogColour: uniform(new THREE.Vector3(0.6, 0.7, 0.8)), fogSun: uniform(new THREE.Vector3()), fog: uniform(fog), night: uniform(0), grey: uniform(0), lampOn: uniform(1),
    };
    this.fogBase = fog;
    this.lampAt = uniformArray(Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)), 'vec4');
    this.lampColour = uniformArray(Array.from({ length: 8 }, () => new THREE.Vector4()), 'vec4');
    this.empty = new THREE.DataTexture(new Uint8Array([120, 150, 190, 255]), 1, 1); this.empty.needsUpdate = true;
    this.photo = texture(this.empty);
    scene.add(this.dome = this.makeDome());
    scene.fogNode = this.makeFog();
    this.rainfall = null;
  }
  async load() {
    try {
      const sky = await this.engine.loaders.hdr.loadAsync(HDRI.url);
      // The sun itself comes from the lamp above, so tone down the picture's own disc.
      const top = THREE.DataUtils.toHalfFloat(24), d = sky.image.data;
      if (d instanceof Uint16Array) for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > top) d[i] = top;
      sky.mapping = THREE.EquirectangularReflectionMapping; sky.magFilter = THREE.LinearFilter; sky.minFilter = THREE.LinearMipmapLinearFilter; sky.generateMipmaps = true; sky.anisotropy = this.engine.anisotropy; sky.needsUpdate = true;
      if (this.gone) { sky.dispose(); return; }
      this.sky = sky; this.photo.value = sky; this.scene.environment = sky;
    } catch (error) { console.warn('The photographed sky did not load; using the calculated one.', error); }
  }
  makeDome() {
    const { u } = this, m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    m.colorNode = Fn(() => {
      const d = positionWorld.sub(cameraPosition).normalize().toVar(), mu = d.dot(u.sun).toVar(), y = max(d.y, 0);
      const air = vec3(...AIR), path = float(1).div(y.add(0.15).mul(0.92).sub(0.1).max(0.03));
      const ray = mu.mul(mu).add(1).mul(0.0597), mie = float(0.0336).div(pow(float(1.5776).sub(mu.mul(1.52)), 1.5)), tau = air.add(u.haze);
      const glow = u.left.mul(22).mul(u.up).mul(air.mul(ray).add(u.haze.mul(mie)).div(tau)).mul(float(1).sub(exp(tau.mul(path).negate())));
      const grid = d.mul(220), star = step(0.9985, hash(floor(grid.x).add(floor(grid.y).mul(311)).add(floor(grid.z).mul(7919)))).mul(u.night).mul(smoothstep(0, 0.2, d.y)).mul(0.7);
      const calc = glow.add(vec3(0.004, 0.006, 0.013)).add(star).toVar();
      const turned = vec3(d.x.mul(u.turn.x).sub(d.z.mul(u.turn.y)), d.y, d.x.mul(u.turn.y).add(d.z.mul(u.turn.x)));
      const both = mix(calc, this.photo.sample(equirectUV(turned)).level(0).rgb, u.photo).toVar();
      const cloud = smoothstep(0.1, 0.75, mx_noise_float(d.xz.div(y.add(0.12)).mul(1.3).add(weather.uTime.mul(0.012))).mul(0.5).add(0.5));
      const dull = u.fogColour.mul(mix(0.7, 1.1, cloud));
      const disc = smoothstep(0.99990, 0.99996, mu).mul(60).mul(u.up).mul(u.left).mul(u.grey.oneMinus());
      const ground = smoothstep(0, -0.12, d.y);
      return vec4(mix(mix(both, dull, u.grey), u.fogColour, max(ground, smoothstep(0.1, 0, d.y.abs()).mul(0.55))).add(disc), 1);
    })();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), m); dome.frustumCulled = false; dome.renderOrder = -10;
    return dome;
  }
  /** Height fog, brighter towards the sun, plus the exact glow of each lamp along the view ray. */
  makeFog() {
    const { u } = this;
    return Fn(() => {
      const ray = positionWorld.sub(cameraPosition).toVar(), far = ray.length().toVar(), d = ray.div(max(far, 1e-4)).toVar();
      const fall = float(0.09), slope = d.y.mul(fall), rise = slope.mul(far), thick = exp(cameraPosition.y.max(0).mul(fall).negate());
      const amount = u.fog.mul(thick).mul(far).mul(mix(float(1).sub(rise.mul(0.5)), float(1).sub(exp(rise.negate())).div(rise.abs().max(1e-3).mul(rise.sign())), step(1e-2, rise.abs())));
      const hide = float(1).sub(exp(amount.max(0).negate())).toVar(), mu = d.dot(u.sun).saturate();
      const tint = u.fogColour.add(u.fogSun.mul(pow(mu, 8).mul(0.6).add(pow(mu, 64))));
      let glow = vec3(0);
      const lamps = this.engine.tier.name === 'low' ? 3 : 8;
      for (let i = 0; i < lamps; i++) {
        const L = this.lampAt.element(int(i)), C = this.lampColour.element(int(i)), q = cameraPosition.sub(L.xyz), b = d.dot(q), s = float(1).div(sqrt(max(q.dot(q).sub(b.mul(b)), 0.02)));
        glow = glow.add(C.rgb.mul(s).mul(atan(far.add(b).mul(s)).sub(atan(b.mul(s)))).mul(L.w));
      }
      return vec4(mix(output.rgb, tint, hide).add(glow.mul(u.fog).mul(u.lampOn).mul(1.6)), output.a);
    })();
  }
  /** Lamps that glow in the fog: {position, colour, power}. The eight nearest are used. */
  setLamps(list) { this.lamps = list; }
  addRain(ground = 0) { this.rainfall = makeRain(this.engine.tier.rain, { ground: float(ground) }); this.scene.add(this.rainfall); }
  setHour(h) { this.hour = ((h % 24) + 24) % 24; }

  /** Thousands of grass tufts that bend in the wind and lie down where someone walked. */
  makeGrass({ spots, trail = null, tint = [0.17, 0.24, 0.06] }) {
    const blades = 6, pos = [], up = [], idx = [];
    for (let b = 0; b < blades; b++) {
      const a = b * 2.4, r = 0.05 * Math.sqrt(b), cx = Math.cos(a * 1.7) * r, cz = Math.sin(a * 1.7) * r, w = 0.006 + 0.002 * (b % 3), h = 0.2 + 0.13 * ((b * 0.618) % 1), lean = 0.06 + 0.05 * ((b * 0.37) % 1), at = pos.length / 3;
      for (let k = 0; k < 4; k++) { const t = k / 3, width = w * (1 - t * 0.85), bend = lean * t * t; for (const s of [-1, 1]) { pos.push(cx + Math.cos(a) * width * s + Math.sin(a) * bend, h * t, cz - Math.sin(a) * width * s + Math.cos(a) * bend); up.push(t, b / blades); } }
      for (let k = 0; k < 3; k++) { const o = at + k * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(up, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), t = uv().x, root = attribute('spot', 'vec3'), { uTime, uWind } = weather;
    const gust = mx_noise_float(root.xz.mul(0.16).sub(uWind.mul(uTime).mul(0.5))).mul(0.5).add(0.55), flutter = sin(uTime.mul(6).add(hash(instanceIndex).mul(6.28))).mul(0.12), push = uWind.mul(gust.add(flutter)).mul(0.1).mul(t.mul(t));
    const flat = trail ? trail.at(root.xz).trample : float(0), rise = positionLocal.y.sub(root.y);
    m.positionNode = vec3(positionLocal.x.add(push.x), root.y.add(rise.mul(float(1).sub(flat.mul(0.85)))).sub(push.length().mul(0.35)), positionLocal.z.add(push.y));
    const shade = hash(instanceIndex.add(77)).mul(0.5).add(0.75), green = mix(vec3(...tint).mul(0.35), vec3(...tint).mul(vec3(1.5, 1.35, 1)), t).mul(shade);
    m.colorNode = vec4(mix(green, green.mul(vec3(1.5, 1.1, 0.6)), smoothstep(0.55, 0.9, hash(instanceIndex.add(5)))), 1);
    m.normalNode = transformNormalToView(mix(normalWorld, vec3(0, 1, 0), 0.75).normalize());
    // Sun behind a blade shines through it.
    const look = positionWorld.sub(cameraPosition).normalize();
    m.emissiveNode = green.mul(vec3(1.2, 1.5, 0.4)).mul(pow(look.dot(this.u.sun).saturate(), 4)).mul(this.u.up).mul(this.u.grey.oneMinus()).mul(t).mul(1.8);
    m.aoNode = t.mul(0.7).add(0.3); m.roughnessNode = float(0.65).sub(weather.uWetness.mul(0.35));
    const mesh = new THREE.InstancedMesh(g, m, spots.length), o = new THREE.Object3D(), spot = new Float32Array(spots.length * 3);
    spots.forEach(([x, y, z, s = 1, turn = 0], i) => { o.position.set(x, y, z); o.rotation.y = turn; o.scale.setScalar(s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); spot.set([x, y, z], i * 3); });
    g.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 3));
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.computeBoundingSphere(); this.scene.add(mesh);
    return mesh;
  }

  update(dt, focus, camera) {
    weather.uTime.value += dt;
    const t = weather.uTime.value, w = this.wind * (0.75 + 0.25 * Math.sin(t * 0.23));
    weather.uWind.value.set(Math.cos(0.4 + Math.sin(t * 0.05) * 0.3) * w * 1.8, Math.sin(0.4 + Math.sin(t * 0.05) * 0.3) * w * 1.8);
    weather.uRain.value = this.rain;
    const wet = weather.uWetness; wet.value += (Math.min(1, this.rain * 1.4) - wet.value) * (1 - Math.exp(-dt / (this.rain * 1.4 > wet.value ? 4 : 25)));
    const sun = sunAt(this.hour, this.direction), { u } = this, grey = Math.max(this.overcast, THREE.MathUtils.smoothstep(this.rain, 0.05, 0.6)), day = THREE.MathUtils.smoothstep(sun.y, -0.1, 0.12);
    u.sun.value.copy(sun); u.left.value.fromArray(sunColour(Math.max(sun.y, 0))); u.up.value = THREE.MathUtils.smoothstep(sun.y, -0.12, 0.08); u.night.value = 1 - day; u.grey.value = grey * 0.92; u.haze.value = HAZE * (1 + this.rain * 3);
    const spin = Math.atan2(sun.z, sun.x) - Math.atan2(HDRI.sun.z, HDRI.sun.x), offset = ((this.hour - 12) / 24) * Math.PI * 2, photo = this.sky ? THREE.MathUtils.smoothstep(Math.cos(offset), 0.78, 0.95) : 0;
    u.turn.value.set(Math.cos(-spin), Math.sin(-spin)); u.photo.value = photo;
    if (this.sky) { this.scene.environmentRotation.set(0, spin, 0); this.scene.environmentIntensity = photo * (1 - grey * 0.55); }
    const side = skyAt(SIDE.set(-sun.z, 0.12, sun.x).normalize(), sun), top = skyAt(UP, sun), mean = (side[0] + side[1] + side[2]) / 3;
    u.fogColour.value.fromArray(side.map((c) => THREE.MathUtils.lerp(c, mean * 0.75, grey * 0.8)));
    weather.uAmbient.value.fromArray(side.map((c, i) => (c + top[i]) * 0.45 * (1 - grey * 0.3)));
    u.fogSun.value.fromArray(sunColour(Math.max(sun.y, 0)).map((c) => c * 1.3 * u.up.value * (1 - grey)));
    u.fog.value = this.fogBase * (1 + this.rain * 2.2 + (1 - day) * 0.8);
    this.fill.color.setRGB(...top.map((c) => c * 0.8 + mean * 0.3)); this.fill.groundColor.setRGB(mean * 0.35, mean * 0.3, mean * 0.22); this.fill.intensity = 2.2 * (1 - photo * 0.85) + 0.12;
    const moon = sun.y < -0.03, light = this.sun.light;
    if (moon) { light.color.setRGB(0.55, 0.68, 1); light.intensity = 0.22 * (1 - grey * 0.8); this.sun.aim(MOON.copy(sun).negate(), focus); }
    else { const c = sunColour(Math.max(sun.y, 0.01)), m = Math.max(...c); light.color.setRGB(c[0] / m, c[1] / m, c[2] / m); light.intensity = 4.2 * m * THREE.MathUtils.smoothstep(sun.y, -0.02, 0.06) * (1 - grey * 0.9); this.sun.aim(sun, focus); }
    u.lampOn.value = 1 - day * 0.97;
    const near = this.lamps.length > 8 ? (this.nearLamps ??= nearestFirst())(this.lamps, camera.position) : this.lamps;
    for (let i = 0; i < 8; i++) { const l = near[i]; if (l) { this.lampAt.array[i].set(l.position.x, l.position.y, l.position.z, l.power ?? 1); this.lampColour.array[i].set(l.colour.r, l.colour.g, l.colour.b, 1); } else this.lampAt.array[i].w = 0; }
    this.dome.position.copy(camera.position); this.rainfall?.update();
    this.sunPower = u.up.value * (1 - grey);
  }
  dispose() { this.gone = true; this.sun.dispose(); this.sky?.dispose(); this.empty.dispose(); this.scene.environment = null; this.scene.fogNode = null; weather.uRain.value = 0; weather.uWetness.value = 0; weather.uAmbient.value.set(0, 0, 0); }
}
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(), MOON = new THREE.Vector3();
/** Sorts lamps by distance, again only after moving a metre, a change in the list, or half a second. */
export function nearestFirst() {
  const list = [], at = new THREE.Vector3(Infinity, 0, 0), by = (a, b) => a.position.distanceToSquared(at) - b.position.distanceToSquared(at); let from = null, age = 0;
  return (lamps, p) => { if (lamps !== from || lamps.length !== list.length || ++age > 30 || !(at.distanceToSquared(p) < 1)) { from = lamps; age = 0; at.copy(p); list.length = 0; for (const l of lamps) list.push(l); list.sort(by); } return list; };
}
