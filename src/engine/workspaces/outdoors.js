// The places around the Workshop: your own world with its road and city, a mountain lake, and plain natural
// scenery. The rules come from the files both engines share (own-world.js, spline-city.js, road-life.js, open-world.js);
// this file gives them this engine's sky, light, scanned ground, buildings, cars and people.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, cameraViewMatrix, cos, cross, float, floor, fract, hash, instanceIndex, int, ivec2, max, mix, mod, mx_noise_float, normalGeometry, normalWorld, positionGeometry, positionLocal,
  positionWorld, pow, select, sin, smoothstep, step, texture, textureLoad, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LEVELS, PLACES, broadleaf, clamp, fbm, initOpenWorld, lerp, noise, palm, pine, ridge, rng, shrub, smooth, twigPicture, weather as picked } from '../../../open-world.js';
import { buildTown } from '../../../spline-city.js';
import { SCAPES, thumbnail } from '../../../scapes.js';
import { flowingNormal, groundMaterial, loadProp, loadScan, propMaterial, weather } from '../core/aaaa-surface.js';
import { WorldSim } from '../rage/world-sim.js';
import { SplineCity, buildCar } from './spline-city.js';
import { MADE, TOWNS, furnish } from './places.js';

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0), BAY = 3, pause = () => new Promise((r) => setTimeout(r, 0));
const MOODS = {
  day: { hour: 12.6, night: 0, exposure: 1 }, sunset: { hour: 17.2, night: 0.5, exposure: 1.15 }, misty: { hour: 11, grey: 0.85, fog: 6, night: 0.1, exposure: 1.1 },
  neon: { hour: 21, rain: 0.5, night: 1, neon: 1, fog: 2.4, exposure: 1.7 }, storm: { hour: 15, rain: 1, storm: 1, night: 0.5, fog: 2, exposure: 1.25 }, night: { hour: 0.5, night: 1, exposure: 1.8 },
};

/* ------------------------------------------------------- natural scenery */

const tone = new THREE.Color(), blend = (c, hex, k) => c.lerp(tone.set(hex), clamp(k, 0, 1)), none = () => 0, pad = (x, z, a = 20, b = 70) => smooth(a, b, Math.hypot(x, z));
const land = (o) => ({ city: false, reach: 900, bounds: [-480, 480, -480, 480], snow: 1e9, level: -60, grass: none, stony: none, trees: 0, stones: 0, ...o });
Object.assign(PLACES, {
  desert: land({ height: (x, z) => -0.05 + pad(x, z) * (Math.pow(1 - Math.abs(noise(x / 75 + z / 210, z / 120) * 2 - 1), 1.6) * 13 + fbm(x / 160, z / 160, 3) * 16 - 7) + smooth(420, 880, Math.hypot(x, z)) * 90 * ridge(x / 300, z / 300, 4), stones: 0.25,
    color: (h, slope, x, z, c) => { c.set('#c99a63'); blend(c, '#a8743f', smooth(0.25, 0.6, slope)); blend(c, '#dcb781', fbm(x / 9, z / 9, 2) * 0.6); blend(c, '#8a5a3a', smooth(40, 90, h)); } }),
  arctic: land({ height: (x, z) => -0.05 + pad(x, z) * (fbm(x / 60, z / 60, 4) - 0.45) * 9 + smooth(160, 800, Math.hypot(x, z)) * (10 + 230 * ridge(x / 420 + 2, z / 420, 6)), stones: 0.4, trees: 0.12, pines: true,
    color: (h, slope, x, z, c) => { c.set('#e4ecf5'); blend(c, '#b9cde2', fbm(x / 14, z / 14, 3) * 0.5); blend(c, '#555a60', smooth(0.75, 1.15, slope)); } }),
  meadow: land({ height: (x, z) => -0.05 + pad(x, z) * (fbm(x / 90, z / 90, 4) - 0.42) * 18 + smooth(300, 860, Math.hypot(x, z)) * 70 * fbm(x / 240 + 5, z / 240, 4), stones: 0.2, trees: 0.2,
    grass: (x, z, h, slope) => (Math.max(Math.abs(x), Math.abs(z)) < 13.5 ? 0 : smooth(0.9, 0.5, slope)), color: (h, slope, x, z, c) => { c.set('#4f6a2c'); blend(c, '#85813f', smooth(0.45, 0.75, fbm(x / 21, z / 21, 4))); blend(c, '#6b5a42', smooth(0.6, 0.95, slope)); } }),
  forest: land({ height: (x, z) => -0.05 + pad(x, z, 16, 50) * (fbm(x / 50, z / 50, 4) - 0.42) * 10 + smooth(260, 860, Math.hypot(x, z)) * 120 * ridge(x / 420 + 9, z / 420, 5), stones: 0.6, trees: 1, pines: true,
    grass: (x, z, h, slope) => (Math.max(Math.abs(x), Math.abs(z)) < 13.5 ? 0 : 0.5 * smooth(0.9, 0.5, slope)), color: (h, slope, x, z, c) => { c.set('#3f4526'); blend(c, '#5a4630', smooth(0.35, 0.65, fbm(x / 12, z / 12, 4))); blend(c, '#6a665e', smooth(0.6, 0.95, slope)); } }),
  beach: land({ level: -1.2, height: (x, z) => { const shore = 60 + 14 * Math.sin(x / 70) + 6 * Math.sin(x / 23); return z < shore ? -0.05 - 1.15 * smooth(24, shore, z) + smooth(60, 300, -z + 20) * 40 * fbm(x / 110, z / 110, 4) * pad(x, z, 30, 90) : -1.2 - 0.06 * (z - shore) - 2 * smooth(0, 60, z - shore); }, trees: 0.18, stones: 0.1,
    grass: (x, z, h, slope) => smooth(1, 4, h) * smooth(0.9, 0.5, slope), color: (h, slope, x, z, c) => { c.set('#d9c298'); blend(c, '#55702f', smooth(1.2, 5, h)); blend(c, '#a58d63', smooth(-0.7, -1.3, h)); blend(c, '#736b5e', smooth(0.7, 1.1, slope)); } }),
  mars: land({ tint: [1.25, 0.72, 0.48], height: (x, z) => -0.05 + pad(x, z) * ((fbm(x / 45, z / 45, 4) - 0.45) * 8 + 34 * smooth(0.52, 0.6, fbm(x / 210 + 4, z / 210, 4))) + smooth(380, 860, Math.hypot(x, z)) * 130 * ridge(x / 300, z / 300, 5), stones: 1,
    color: (h, slope, x, z, c) => { c.set('#a5532d'); blend(c, '#c97f4e', fbm(x / 17, z / 17, 3) * 0.8); blend(c, '#6d3220', smooth(0.5, 1, slope)); } }),
  moon: land({ space: true, height: (x, z) => { let h = (fbm(x / 60, z / 60, 4) - 0.45) * 7; for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 55 + i * 15, R = 8 + ((i * 7) % 19) * 1.4, d = Math.hypot(x - Math.cos(a) * r, z - Math.sin(a) * r) / R; if (d < 1.7) h += R * (d < 1 ? 0.28 * d * d - 0.18 : 0.1 * smooth(1.7, 1, d)); } return -0.05 + pad(x, z) * h + smooth(420, 860, Math.hypot(x, z)) * 90 * ridge(x / 260, z / 260, 4); }, stones: 0.8,
    color: (h, slope, x, z, c) => { c.set('#6f6d69'); blend(c, '#4a4947', fbm(x / 24, z / 24, 4)); blend(c, '#8b8984', smooth(0.5, 0.9, slope)); } }),
});
for (const [id, t] of Object.entries(TOWNS)) PLACES[`town-${id}`] = land(t);
for (const [id, m] of Object.entries(MADE)) PLACES[id] = land({ ...m.land, dress: m.dress });
PLACES.lake.trees = 1; PLACES.lake.pines = true; PLACES.lake.stones = 1;
const LIST = [
  ['studio'], ['own'], ['courtyard', 'courtyard', 'sunset'], ['bay', 'town-bay', 'day'], ['bay-sunset', 'town-bay', 'sunset'], ['bay-night', 'town-bay', 'night'], ['city', 'town-city', 'neon'], ['village', 'village', 'sunset'], ['zen', 'zen', 'day'], ['rooftop', 'rooftop', 'sunset'], ['lab', 'lab', 'day'],
  ['highland', 'lake', 'day', 'Mountain Lake'], ['grassland', 'meadow', 'day'], ['forest', 'forest', 'misty'], ['beach', 'beach', 'day'], ['desert', 'desert', 'sunset'], ['arctic', 'arctic', 'day'], ['mars', 'mars', 'day'], ['moon', 'moon', 'day'],
];

/* -------------------------------------------------------------- surfaces */

const viewOf = (n) => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();
/** The land: its painted colour with the grain of a scanned soil, layers in steep rock, and rain. */
function earth(scan) {
  const m = new THREE.MeshStandardNodeMaterial(), at = positionWorld.xz.div(scan.tile * 1.6), far = cameraPosition.sub(positionWorld).length(), near = smoothstep(70, 6, far), wet = weather.uWetness;
  const D = texture(scan.map), grain = D.sample(at).rgb.div(D.sample(at).level(9).rgb.max(0.03)).clamp(0.35, 1.9), wide = mx_noise_float(positionWorld.xz.mul(0.045)).mul(0.22).add(mx_noise_float(positionWorld.xz.mul(0.35)).mul(0.14)).add(1);
  const steep = smoothstep(0.84, 0.62, normalWorld.y), bed = mx_noise_float(vec3(positionWorld.x.mul(0.05), positionWorld.y.mul(0.6), positionWorld.z.mul(0.05))).mul(0.35).add(1), crack = mx_noise_float(positionWorld.mul(0.9)).mul(0.2).add(1);
  m.colorNode = vec4(attribute('color', 'vec3').mul(wide).mul(mix(vec3(1), grain, near.mul(0.8).add(0.12))).mul(mix(1, bed.mul(crack), steep)).mul(mix(1, 0.62, wet)), 1);
  const n = texture(scan.normal).sample(at).xyz.mul(2).sub(1); m.normalNode = viewOf(normalWorld.add(vec3(n.x, 0, n.y.negate()).mul(near).mul(0.8)));
  m.roughnessNode = mix(0.95, 0.5, wet); m.aoNode = mix(1, texture(scan.arm).sample(at).r, near); return m;
}
function water(engine, sim) {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true }), deep = attribute('aDepth', 'float').max(0), rip = flowingNormal(engine, positionWorld.xz.mul(0.35)).xy.mul(0.10).add(flowingNormal(engine, positionWorld.xz.mul(0.06), 0.02).xy.mul(0.09));
  const n = vec3(rip.x, 1, rip.y).normalize(), facing = cameraPosition.sub(positionWorld).normalize().dot(n).saturate(), glance = pow(facing.oneMinus(), 5).mul(0.98).add(0.02), foam = smoothstep(0.35, 0, deep.add(mx_noise_float(positionWorld.xz.mul(0.8).add(weather.uTime.mul(0.2))).mul(0.25))).mul(smoothstep(0, 0.05, deep)).mul(0.6);
  m.colorNode = vec4(mix(mix(vec3(0.03, 0.13, 0.12), vec3(0.004, 0.03, 0.045), smoothstep(0.3, 7, deep)), vec3(0.75), foam), 1); m.opacityNode = max(smoothstep(0, 2.6, deep).mul(0.94), foam).max(glance.mul(smoothstep(0, 0.3, deep)));
  m.normalNode = viewOf(n); m.roughnessNode = mix(0.05, 0.8, foam); m.emissiveNode = sim.u.fogColour.mul(glance).mul(sim.u.photo.oneMinus()).mul(0.9); return m;
}
/** Generated leaves, swaying. */
function leaves() {
  const map = twigPicture(), m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, map, alphaTest: 0.32, roughness: 0.7, side: THREE.DoubleSide }), y = positionGeometry.y, t = weather.uTime, k = y.mul(y).mul(0.0016);
  m.positionNode = positionLocal.add(vec3(sin(t.mul(1.3).add(positionLocal.x.mul(0.13))).add(sin(t.mul(3.1).add(positionLocal.z)).mul(0.4)), 0, sin(t.mul(1.1).add(positionLocal.z.mul(0.17))).mul(0.7)).mul(k)); m.userData.map = map; return m;
}

/* ------------------------------------------------------------------ cars */

const SIZES = { saloon: [1.1, 1, 1.04], hatch: [0.94, 1.03, 1], cruiser: [1.08, 1.17, 1.08], van: [1.12, 1.32, 1.1], coupe: [1.02, 0.94, 1.03] };
const MOTORS = Object.fromEntries(Object.entries(SIZES).map(([k, [l]]) => [k, { L: 4.32 * l, W: 1.8, wr: 0.35 }]));
/** This engine's car as two shapes: everything solid, and the glass. Marks say what each point is made of and which wheel it turns with. */
function buildMotor(kind, fine = 1) {
  const car = buildCar(null, 0xffffff, { high: fine > 0.15 }), [l, h, w] = SIZES[kind], [paint, glass, , rubber, alloy] = car.parts.map((p) => p[1]), solid = [], panes = [];
  const take = (o, hub = null, turning = 0) => {
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(src.attributes)) if (k !== 'position' && k !== 'normal') src.deleteAttribute(k);
    if (hub) { src.translate(...hub); } src.rotateY(Math.PI / 2); const n = src.attributes.position.count, mark = new Float32Array(n * 4), at = new Float32Array(n * 4), col = new Float32Array(n * 3), m = o.material;
    if (!hub) src.scale(l, h, w); src.translate(0, 0.36, 0); const c = hub ? [hub[2] * l, 0.36, -hub[0] * w] : [0, 0, 0]; if (hub) src.translate(hub[2] * (l - 1), 0, -hub[0] * (w - 1));
    const [pv, metal, rough, lamp] = m === paint ? [1, 0.5, 0.32, 0] : m === rubber ? [0, 0, 0.88, 0] : m === alloy ? [0, 1, 0.28, 0] : m === glass ? [0, 0.1, 0.05, 0] : [0, 0, 0.3, m.emissive.b > 0.3 ? 1 : 2];
    for (let i = 0; i < n; i++) { mark.set([pv, metal, rough, lamp], i * 4); at.set([...c, turning], i * 4); m.color.toArray(col, i * 3); }
    src.setAttribute('aMark', new THREE.BufferAttribute(mark, 4)); src.setAttribute('aHub', new THREE.BufferAttribute(at, 4)); src.setAttribute('color', new THREE.BufferAttribute(col, 3)); (m === glass && fine > 0.15 ? panes : solid).push(src);
  };
  car.body.children.forEach((o) => take(o)); car.wheels.forEach((g, i) => g.children.forEach((o) => take(o, [i % 2 ? 0.8 : -0.8, 0, i < 2 ? 1.35 : -1.35], i < 2 ? 2 : 1)));
  const join = (list) => { const g = mergeGeometries(list), n = g.attributes.position.count; list.forEach((x) => x.dispose()); g.setIndex(Array.from({ length: n }, (_, i) => i)); g.computeBoundingSphere(); return g; }, out = { body: join(solid), glass: panes.length ? join(panes) : null };
  car.group.traverse((o) => o.isMesh && o.geometry.dispose()); car.dispose(); return out;
}
function motorPaint({ uNight }) {
  const mark = attribute('aMark', 'vec4'), hub = attribute('aHub', 'vec4'), live = attribute('aLive', 'vec4'), night = uniform(0).onFrameUpdate(() => uNight.value);
  // Wheels roll and steer about their own hub. The fourth number of aLive is the way the car faces.
  const wheel = Fn(() => {
    const p = positionGeometry.sub(hub.xyz), c = cos(live.x), s = sin(live.x), r = vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z), a = select(hub.w.greaterThan(1.5), live.y, float(0)), ca = cos(a), sa = sin(a), q = vec3(r.x.mul(ca).add(r.z.mul(sa)), r.y, r.z.mul(ca).sub(r.x.mul(sa))), d = q.sub(p).mul(step(0.5, hub.w)), cy = cos(live.w), sy = sin(live.w);
    return positionLocal.add(vec3(d.x.mul(cy).add(d.z.mul(sy)), d.y, d.z.mul(cy).sub(d.x.mul(sy))));
  });
  const make = (glass) => {
    const m = new THREE.MeshPhysicalNodeMaterial(), head = step(0.5, mark.w).mul(step(mark.w, 1.5)), tail = step(1.5, mark.w), brake = mod(live.z, 2);
    m.positionNode = wheel(); m.colorNode = vec4(mix(attribute('color', 'vec3'), attribute('aCoat', 'vec3'), mark.x), 1); m.metalnessNode = mark.y; m.roughnessNode = mark.z; m.clearcoatNode = mark.x; m.clearcoatRoughnessNode = float(0.05);
    m.emissiveNode = vec3(1, 0.9, 0.7).mul(head).mul(night.mul(5).add(0.5)).add(vec3(1, 0.04, 0.02).mul(tail).mul(night.add(0.15).add(brake.mul(2.5)))); if (glass) m.userData.glass = true; return m;
  };
  return { near: make(), far: make(), glass: make(true) };
}

/* ---------------------------------------------------------------- people */

/** One scanned person drawn many times, each with their own step: bones are read from a picture of recorded movement. */
function crowdMesh(who, clip, map, room) {
  const far = who.far, n = far.attributes.position.count, g = new THREE.BufferGeometry(), pack = new Float32Array(n * 12), I = far.attributes.skinIndex, W = far.attributes.skinWeight, K = far.attributes.aMark;
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, far.attributes[k].clone()); g.setIndex(far.index.clone()); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { pack[i * 12 + c] = I.getComponent(i, c); pack[i * 12 + 4 + c] = W.getComponent(i, c); pack[i * 12 + 8 + c] = K.getComponent(i, c); }
  // Packed together, because a shape may use only eight buffers.
  const body = new THREE.InterleavedBuffer(pack, 12), life = new THREE.InstancedInterleavedBuffer(new Float32Array(room * 12), 12).setUsage(THREE.DynamicDrawUsage);
  ['aBone', 'aHold', 'aMark'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(body, 4, i * 4))); ['aGait', 'aLook', 'aPlace'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(life, 4, i * 4)));
  const bone = attribute('aBone', 'vec4'), hold = attribute('aHold', 'vec4'), mark = attribute('aMark', 'vec4'), gait = attribute('aGait', 'vec4'), look = attribute('aLook', 'vec4'), place = attribute('aPlace', 'vec4'), neck = vec3(...who.rest[14]);
  const nod = (p, k) => { const a = look.y.mul(k), b = look.x.mul(k), q = vec3(p.x, p.y.mul(cos(a)).sub(p.z.mul(sin(a))), p.y.mul(sin(a)).add(p.z.mul(cos(a)))); return vec3(q.x.mul(cos(b)).add(q.z.mul(sin(b))), q.y, q.z.mul(cos(b)).sub(q.x.mul(sin(b)))); };
  const turned = step(13.5, bone).dot(hold), row = (r, j) => { let v = vec4(0); for (const c of ['x', 'y', 'z', 'w']) v = v.add(textureLoad(clip.tex, ivec2(int(bone[c].add(0.5)).mul(3).add(j), int(r.add(0.5)))).mul(hold[c])); return v; };
  const bones = () => [0, 1, 2].map((j) => mix(row(gait.x, j), row(gait.y, j), gait.z).toVar()), face = (p) => vec3(p.x.mul(cos(place.w)).add(p.z.mul(sin(place.w))), p.y, p.z.mul(cos(place.w)).sub(p.x.mul(sin(place.w))));
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42 });
  m.positionNode = Fn(() => { const p = vec4(neck.add(nod(positionGeometry.sub(neck), turned)), 1).toVar(), b = bones(); return face(vec3(b[0].dot(p), b[1].dot(p), b[2].dot(p)).mul(look.w)).add(place.xyz); })();
  const normal = Fn(() => { const q = vec4(nod(normalGeometry, turned), 0).toVar(), b = bones(); return face(vec3(b[0].dot(q), b[1].dot(q), b[2].dot(q))); })(); m.normalNode = viewOf(varying(normal).normalize());
  const pic = texture(map, uv()), cloth = mark.x.oneMinus().mul(mark.y.oneMinus()).mul(mark.z.oneMinus()).saturate(), dye = fract(vec3(3.7, 7.1, 11.3).mul(look.z)); m.colorNode = vec4(mix(pic.rgb, pic.rgb.mul(dye.mul(0.7).add(0.6)), cloth.mul(0.7)), 1); m.opacityNode = pic.a; m.roughnessNode = mix(mix(0.86, 0.5, mark.x), 0.1, mark.y.saturate());
  const mesh = new THREE.InstancedMesh(g, m, room); mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; mesh.userData.whole = 0; return mesh;
}

/* ------------------------------------------------------------------ town */

/** What spline-city.js asks for when this engine draws the town. */
async function cityParts(engine, sim, tier) {
  const [asphalt, cobble, brick, factory, plaster, ...list] = await Promise.all([...['asphalt', 'cobble', 'brick_wall_001', 'factory_brick', 'grey_plaster_02'].map((n) => loadScan(engine, n)), ...['apartments', 'street_lamp_01', 'metal_trash_can', 'fire_hydrant', 'exterior_aircon_unit'].map((n) => loadProp(engine, n))]);
  const props = Object.fromEntries(list.map((p) => [p.name, p])), x = uv().x.mul(16).sub(8), along = uv().y.mul(24), line = (at, w) => smoothstep(w, w - 0.03, x.sub(at).abs()), worn = smoothstep(-0.5, 0.1, mx_noise_float(positionWorld.xz.mul(2.4))), dash = step(fract(along.div(6)), 0.5), middle = max(line(-0.14, 0.06), line(0.14, 0.06));
  const road = groundMaterial(engine, asphalt, { puddles: 0.6, lane: { colour: mix(vec3(0.72, 0.7, 0.64), vec3(0.78, 0.5, 0.08), middle), mask: max(middle, max(max(line(-3.9, 0.06), line(3.9, 0.06)).mul(dash), max(line(-7.54, 0.06), line(7.54, 0.06)))).mul(worn).mul(0.85) } }), pave = groundMaterial(engine, cobble, { puddles: 0.3, tint: vec3(0.9) }); road.side = THREE.DoubleSide;
  const looks = new Map(), reach = { low: 90, mid: 140, high: 230 }[tier.name] ?? 140; let chunks = [], spare = [];
  /* Far houses: a plain block with windows worked out from its real size. */
  const size = attribute('aSize', 'vec4'), p = positionGeometry.mul(size.xyz), sideways = step(0.5, abs(normalGeometry.x)), wallward = step(abs(normalGeometry.y), 0.5), u = mix(p.x.add(size.x.mul(0.5)), p.z.add(size.z.mul(0.5)), sideways).div(BAY), v = p.y.div(BAY), pane = smoothstep(0.24, 0.27, fract(u)).mul(smoothstep(0.76, 0.73, fract(u))).mul(smoothstep(0.2, 0.23, fract(v))).mul(smoothstep(0.82, 0.79, fract(v))).mul(wallward), cell = floor(u).add(floor(v).mul(57)).add(size.w.mul(4001)).add(sideways.mul(977)), lit = step(0.5, hash(cell));
  const block = new THREE.MeshStandardNodeMaterial(); block.colorNode = vec4(mix(mix(vec3(0.27, 0.11, 0.075), vec3(0.42, 0.37, 0.3), step(0.5, size.w)).mul(hash(size.w.mul(991)).mul(0.5).add(0.7)), vec3(0.02, 0.025, 0.03), pane), 1); block.roughnessNode = mix(0.9, 0.12, pane); block.emissiveNode = vec3(1, 0.62, 0.3).mul(pane).mul(lit).mul(sim.u.lampOn).mul(hash(cell.add(7)).mul(0.9).add(0.2));
  const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), stone = new THREE.MeshStandardMaterial({ color: 0x6f6c66, roughness: 0.95 }), neon = new THREE.MeshBasicMaterial(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3();
  const builder = (group) => Object.assign(Object.create(SplineCity.prototype), { engine, scene: group, world: sim, props, brick, factory, plaster, looks, parts: [], triangles: 0, probes: null });
  return {
    materials: { road, pave }, arm: 0, high: 3.3, most: { low: 70, mid: 110, high: 170 }[tier.name] ?? 110, lot: (r) => [BAY * (4 + Math.floor(r() * 4)), BAY * (4 + Math.floor(r() * 3))], floors: (n) => Math.min(12, Math.max(3, n)),
    /** Apartment houses, in groups: near groups in full, far ones as blocks. Returns the neon signs. */
    raise({ lots, land: into, solid, r }) {
      spare.forEach((m) => m.dispose()); spare = []; chunks = []; const by = new Map(), glows = [];
      for (const l of lots) { l.top = l.y0 + l.floors * BAY + 0.3; l.tx = l.hx; l.tz = l.hz; l.seed = r(); solid({ owner: 'town', x: l.x, z: l.z, r: l.r, hx: l.hx, hz: l.hz, c: l.c, s: l.s, top: l.top, building: true }); const k = `${Math.floor(l.x / 90)},${Math.floor(l.z / 90)}`; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
      for (const list of by.values()) {
        const fine = new THREE.Group(), b = builder(fine), turn = (l) => l.yaw + (l.front < 0 ? Math.PI : 0); b.buildings(list.map((l) => ({ centre: new THREE.Vector3(l.x, l.y0 - 0.14, l.z), w: l.hx * 2, d: l.hz * 2, floors: l.floors, h: l.floors * BAY + 1, yaw: turn(l), seed: l.seed }))); spare.push(...b.parts.map((o) => o.material).filter((m) => ![...looks.values()].includes(m)));
        const g = cube.clone(), sizes = new Float32Array(list.length * 4), far = new THREE.InstancedMesh(g, block, list.length), foot = new THREE.InstancedMesh(cube, stone, list.length); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 4));
        list.forEach((l, i) => { const w = l.hx * 2, d = l.hz * 2, h = l.top - l.y0; sizes.set([w, h, d, l.seed], i * 4); q4.setFromAxisAngle(UP, turn(l)); far.setMatrixAt(i, m4.compose(p4.set(l.x, l.y0, l.z), q4, s4.set(w, h, d))); foot.setMatrixAt(i, m4.compose(p4.set(l.x, l.base - 1, l.z), q4, s4.set(w - 0.06, l.y0 - l.base + 1.1, d - 0.06))); });
        for (const o of [far, foot]) { o.castShadow = o.receiveShadow = true; o.computeBoundingSphere(); into.add(o); } into.add(fine); fine.traverse((o) => { o.raycast = () => {}; }); far.raycast = foot.raycast = () => {}; chunks.push({ fine, far, x: list.reduce((t, l) => t + l.x, 0) / list.length, z: list.reduce((t, l) => t + l.z, 0) / list.length });
        for (const l of list) if (l.front && r() < 0.6) { const up = r() < 0.6, h = up ? 3 + r() * 5 : 0.16, w = up ? 0.16 : 3 + r() * 4, hue = [[0.1, 2.6, 3.4], [3.6, 0.25, 1.9], [2.2, 0.5, 3.8], [3.6, 1.5, 0.2], [0.3, 3.2, 1.1]][Math.floor(r() * 5)], x = (l.hx - 1.4) * (r() < 0.5 ? -1 : 1), z = l.front * (l.hz + 0.45); for (const o of [-0.25, 0.25]) { const a = x + (up ? o : 0); glows.push([l.x + a * l.c + z * l.s, l.y0 + 4 + (up ? h / 2 : o), l.z - a * l.s + z * l.c, l.yaw, w, h, hue]); } }
      }
      if (!glows.length) return null; const signs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), neon, glows.length); glows.forEach(([x, y, z, t, w, h, hue], i) => { signs.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, t), s4.set(w, h, 0.12))); signs.setColorAt(i, tone.setRGB(...hue)); }); signs.computeBoundingSphere(); signs.raycast = () => {}; into.add(signs); return signs;
    },
    /** Scanned lamps, with a bin or a hydrant beside some of them. */
    lamps(list, into) {
      const b = builder(into), at = (k, n, off = 0) => list.filter((_, i) => i % k === n).map(([x, y, z, t]) => new THREE.Matrix4().makeRotationY(t).setPosition(x + Math.cos(t) * off, y, z - Math.sin(t) * off)), glow = vec3(1, 0.7, 0.4).mul(sim.u.lampOn.mul(5).add(0.06));
      for (const [name, spots, o] of [['street_lamp_01', at(1, 0), { glow }], ['metal_trash_can', at(3, 0, 1.1)], ['fire_hydrant', at(5, 2, 1.3)]]) for (const piece of props[name].pieces.keys()) b.place(props[name], piece, spots, o); b.parts.forEach((o) => { o.raycast = () => {}; });
      const warm = new THREE.Color(1, 0.68, 0.36); sim.setLamps(list.map(([x, y, z]) => ({ position: new THREE.Vector3(x, y + 3.3, z), colour: warm, power: 1 })));
    },
    sort(eye) { for (const c of chunks) { const near = Math.hypot(c.x - eye.x, c.z - eye.z) < reach; c.fine.visible = near; c.far.visible = !near; } },
    dispose() { for (const o of [asphalt, cobble, brick, factory, plaster, ...list, road, pave, block, stone, neon, cube, ...looks.values(), ...spare]) o.dispose(); },
  };
}

/* ------------------------------------------------------------- one place */

async function buildMap(app, { engine, core }, spec) {
  const { scene, camera, controls } = app, place = PLACES[spec.map], tier = engine.tier, L = { ...LEVELS[tier.name === 'high' ? 'high' : 'balanced'], id: tier.name === 'high' ? 'high' : 'balanced' }, sea = place.level ?? -0.9, sim = new WorldSim(engine, scene, { fog: 0.0016, reach: 110, far: 260 }), group = new THREE.Group(), owned = [];
  group.name = `scape:${spec.id}`; const own = (o) => { owned.push(o); return o; }, [scan] = await Promise.all([loadScan(engine, 'mud').then(own), sim.load()]), rainy = uniform(0); sim.addRain(rainy);
  const mood = {}, shared = { uTime: weather.uTime, uNight: { value: 0 }, uWet: { value: 0 } }, updates = [], redo = [], lods = [], focus = new THREE.Vector3();
  const add = (o, { cast = false, receive = true } = {}) => { o.raycast = () => {}; o.castShadow = cast; o.receiveShadow = receive; group.add(o); return o; };

  /* the ground: a grid that is finer near the middle, in tiles so what is behind you is skipped */
  const N = { low: 200, mid: 280, high: 400 }[tier.name] ?? 280, W = N + 1, R = place.reach, warp = (t) => R * (0.42 * t + 0.58 * t * t * t), line = Float64Array.from({ length: W }, (_, i) => warp((i / N) * 2 - 1)), hs = new Float32Array(W * W);
  for (let j = 0; j <= N; j++) { for (let i = 0; i <= N; i++) hs[j * W + i] = place.height(line[i], line[j]); if (j % 40 === 0) await pause(); }
  const cell = (v) => { let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (line[m] <= v) a = m; else b = m; } return a; };
  const terrainAt = (x, z) => { x = clamp(x, -R, R); z = clamp(z, -R, R); const i = cell(x), j = cell(z), u = (x - line[i]) / (line[i + 1] - line[i]), v = (z - line[j]) / (line[j + 1] - line[j]), a = hs[j * W + i], b = hs[j * W + i + 1], c = hs[(j + 1) * W + i], d = hs[(j + 1) * W + i + 1]; return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); };
  const soil = own(earth(scan)), plots = [], tiles = 8, paint = new THREE.Color();
  function survey({ i0, i1, j0, j1, w, P, Q, C }) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = (j - j0) * w + i - i0, h = hs[j * W + i], a = Math.max(0, i - 1), b = Math.min(N, i + 1), c = Math.max(0, j - 1), d = Math.min(N, j + 1), sx = (hs[j * W + b] - hs[j * W + a]) / (line[b] - line[a]), sz = (hs[d * W + i] - hs[c * W + i]) / (line[d] - line[c]), l = Math.hypot(sx, 1, sz);
      P[k * 3] = line[i]; P[k * 3 + 1] = h; P[k * 3 + 2] = line[j]; Q[k * 3] = -sx / l; Q[k * 3 + 1] = 1 / l; Q[k * 3 + 2] = -sz / l; place.color(h, Math.hypot(sx, sz), line[i], line[j], paint); paint.toArray(C, k * 3);
    }
  }
  for (let tj = 0; tj < tiles; tj++) for (let ti = 0; ti < tiles; ti++) {
    const i0 = Math.floor((ti / tiles) * N), i1 = Math.floor(((ti + 1) / tiles) * N), j0 = Math.floor((tj / tiles) * N), j1 = Math.floor(((tj + 1) / tiles) * N), w = i1 - i0 + 1, n = w * (j1 - j0 + 1), P = new Float32Array(n * 3), Q = new Float32Array(n * 3), C = new Float32Array(n * 3), I = [], plot = { i0, i1, j0, j1, w, P, Q, C }; survey(plot);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const k = (j - j0) * w + i - i0; I.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
    const g = (plot.g = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Q, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(I); plots.push(plot); add(new THREE.Mesh(g, soil), { cast: place.reach > 0 && ti > 1 && ti < 6 && tj > 1 && tj < 6 }); if (ti === 0) await pause();
  }
  function reshape(x0 = -R, z0 = -R, x1 = R, z1 = R) {
    const a = cell(clamp(x0, -R, R)), b = Math.min(N, cell(clamp(x1, -R, R)) + 1), c = cell(clamp(z0, -R, R)), d = Math.min(N, cell(clamp(z1, -R, R)) + 1); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) hs[j * W + i] = place.height(line[i], line[j]);
    for (const p of plots) { if (p.i1 < a - 1 || p.i0 > b + 1 || p.j1 < c - 1 || p.j0 > d + 1) continue; survey(p); for (const k of ['position', 'normal', 'color']) p.g.attributes[k].needsUpdate = true; p.g.computeBoundingSphere(); } for (const again of redo) again(x0, z0, x1, z1);
  }

  /* water wherever the land dips under its level */
  const M = { low: 90, mid: 130, high: 190 }[tier.name] ?? 130, waves = new THREE.Mesh(new THREE.BufferGeometry(), own(water(engine, sim))); waves.renderOrder = 2; add(waves);
  function flood() {
    const P = [], D = [], I = [], at = new Map(), reach = R * 0.98, pos = (i) => reach * (0.35 * ((i / M) * 2 - 1) + 0.65 * ((i / M) * 2 - 1) ** 3), vert = (i, j) => { const key = j * (M + 1) + i; let k = at.get(key); if (k === undefined) { const x = pos(i), z = pos(j); k = P.length / 3; P.push(x, sea, z); D.push(sea - terrainAt(x, z)); at.set(key, k); } return k; };
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { if (Math.min(terrainAt(pos(i), pos(j)), terrainAt(pos(i + 1), pos(j)), terrainAt(pos(i), pos(j + 1)), terrainAt(pos(i + 1), pos(j + 1))) > sea) continue; const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1); I.push(a, c, b, b, c, d); }
    waves.visible = I.length > 0; if (!I.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 1)), 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(D, 1)); g.setIndex(I); waves.geometry.dispose(); waves.geometry = g;
  }
  flood(); let wetter = 0; redo.push(() => { clearTimeout(wetter); wetter = setTimeout(() => { if (group.parent) flood(); }, 300); });

  /* what stops you: { x0, x1, z0, z1, top }, { x, z, r, top } or a box standing at an angle */
  let solids = []; const hashed = new Map(), CELL = 16;
  function solid(s) { const x0 = s.x0 ?? s.x - s.r, x1 = s.x1 ?? s.x + s.r, z0 = s.z0 ?? s.z - s.r, z1 = s.z1 ?? s.z + s.r; solids.push(s); for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = i * 4096 + j; if (!hashed.has(k)) hashed.set(k, []); hashed.get(k).push(s); } }
  function unsolid(owner) { solids = solids.filter((x) => x.owner !== owner); for (const [k, list] of hashed) { const left = list.filter((x) => x.owner !== owner); if (left.length) hashed.set(k, left); else hashed.delete(k); } }
  function collide(at, feet, r, tall) {
    let hit = null;
    for (const s of hashed.get(Math.floor(at.x / CELL) * 4096 + Math.floor(at.z / CELL)) ?? []) {
      if (feet > s.top - 0.25 || feet + tall < (s.base ?? -9)) continue;
      if (s.hx) { const ox = at.x - s.x, oz = at.z - s.z, lx = ox * s.c - oz * s.s, lz = ox * s.s + oz * s.c, cx = clamp(lx, -s.hx, s.hx), cz = clamp(lz, -s.hz, s.hz), dx = lx - cx, dz = lz - cz, d = Math.hypot(dx, dz); if (d >= r) continue; let nx = lx, nz = lz; if (d > 1e-4) { nx = cx + (dx / d) * r; nz = cz + (dz / d) * r; } else if (s.hx - Math.abs(lx) < s.hz - Math.abs(lz)) nx = Math.sign(lx || 1) * (s.hx + r); else nz = Math.sign(lz || 1) * (s.hz + r); at.x = s.x + nx * s.c + nz * s.s; at.z = s.z - nx * s.s + nz * s.c; hit = s; continue; }
      const dx = at.x - s.x, dz = at.z - s.z, d = Math.hypot(dx, dz), m = s.r + r; if (d < m) { const q = d > 1e-4 ? m / d : 0; at.x = s.x + (q ? dx * q : m); at.z = s.z + dz * q; hit = s; }
    }
    return hit;
  }

  /* plants: a fine version near you, a light one further away, patch by patch */
  const leafy = own(leaves()); own(leafy.userData.map); const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), put = (m, i, [x, y, z, k, a]) => m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(UP, a), s4.setScalar(k)));
  function scatter(spots, fine, light, { patch = 80, reach = 60 } = {}) {
    const patches = new Map(); for (const s of spots) { const k = `${Math.floor(s[0] / patch)},${Math.floor(s[2] / patch)}`; if (!patches.has(k)) patches.set(k, []); patches.get(k).push(s); }
    for (const list of patches.values()) { const make = (g, cast) => { const m = new THREE.InstancedMesh(g, leafy, list.length); list.forEach((s, i) => { put(m, i, s); m.setColorAt(i, tone.setScalar(0.85 + 0.3 * noise(s[0], s[2]))); }); m.computeBoundingSphere(); return add(m, { cast }); }, near = make(fine, true), far = light ? make(light, false) : null; lods.push({ near, far, x: near.boundingSphere.center.x, z: near.boundingSphere.center.z, r: near.boundingSphere.radius, reach }); }
  }
  const wood = own(await loadProp(engine, 'jacaranda_tree', { leafy: true })), bark = [...wood.pieces.values()].flat().map(({ geometry, source }) => ({ geometry: own(geometry.clone().scale(0.37, 0.37, 0.37)), material: own(propMaterial(wood, source)) }));
  /** The few nearest leafy trees as scanned ones: the first mesh, with the rest of the tree following it. */
  const tree = (room) => { const [a, ...rest] = bark.map(({ geometry, material }) => { const m = new THREE.InstancedMesh(geometry, material, room); m.frustumCulled = false; return m; }); a.userData.rest = rest; for (const m of rest) { m.instanceMatrix = a.instanceMatrix; add(m, { cast: true }); } return a; };

  const kit = { app, group, add, spec, place, mood, level: L, shared, time: weather.uTime, updates, lods, redo, reshape, solid, unsolid, leafy, terrainAt, sea, pause, focus, mirrors: [], collide, pine, broadleaf, motors: { MOTORS, buildMotor, motorPaint }, crowdMesh, tree, nearTrees: { low: 3, mid: 6, high: 12 }[tier.name] ?? 6 };
  function tune(name) {
    for (const k of Object.keys(mood)) delete mood[k]; Object.assign(mood, { name }, MOODS[name] ?? MOODS.day); sim.setHour(mood.hour); sim.rain = mood.rain ?? 0; sim.overcast = mood.grey ?? 0; sim.fogBase = 0.0016 * (mood.fog ?? 1) * (place.space ? 0 : 1); sim.wind = mood.storm ? 1 : 0.45;
    shared.uNight.value = mood.night; shared.uWet.value = mood.rain ? 1 : 0; if (mood.rain) weather.uWetness.value = 1; else if (weather.uWetness.value > 0.3) weather.uWetness.value = 0.3;
  }
  tune(picked.pick ?? spec.mood ?? 'day');
  let town = null, city = null; const plan = place === PLACES.own ? app.ownWorld.own : place.plan; if (plan) { city = kit.city = own(await cityParts(engine, sim, tier)); town = await buildTown(kit, plan); }
  if (place.dress) await furnish(kit, { engine, own, dress: place.dress });
  if (place.trees) {
    const r = rng(99), trunks = [], oaks = [], bushes = [], many = { low: 500, mid: 1100, high: 2600 }[tier.name] * place.trees, wide = Math.min(R * 0.7, 560);
    for (let i = 0; i < many * 6 && trunks.length + oaks.length < many; i++) {
      const x = (r() - 0.5) * 2 * wide, z = (r() - 0.5) * 2 * wide, clump = fbm(x / 70 + 40, z / 70, 3); if (Math.hypot(x, z) < 30 || r() > smooth(0.36, 0.6, clump) + 0.05) continue; const h = terrainAt(x, z), slope = Math.hypot(terrainAt(x + 2, z) - h, terrainAt(x, z + 2) - h) / 2; if (h < sea + 1 || slope > 0.85 || h > place.snow + 20) continue;
      const k = 0.65 + r() * 0.75, spot = [x, h - 0.15, z, k, r() * TAU]; if (r() < 0.3) bushes.push([x + 3, terrainAt(x + 3, z) - 0.05, z + 2, 0.5 + r() * 0.8, r() * TAU]); (place.pines && r() < 0.88 ? trunks : oaks).push(spot); solid({ x, z, r: 0.27 * k, top: h + 8 });
    }
    const shapes = [pine(L.leaf), pine(1, true), ...(place === PLACES.beach ? [palm(L.leaf), palm(1, true)] : [broadleaf(L.leaf), broadleaf(1, true)]), shrub(L.leaf), shrub(0.12)].map(own); scatter(trunks, shapes[0], shapes[1]); scatter(oaks, shapes[2], shapes[3]); if (place !== PLACES.arctic) scatter(bushes, shapes[4], shapes[5]); await pause();
  }
  if (place.stones) {
    const rocks = own(await loadProp(engine, 'rock_moss_set_01')), r = rng(7), many = ({ low: 50, mid: 110, high: 240 }[tier.name] ?? 110) * place.stones, sets = [...rocks.pieces.values()], lists = sets.map(() => []);
    for (let i = 0; i < many; i++) { const a = r() * TAU, d = 28 + r() ** 1.6 * 330, x = Math.cos(a) * d, z = Math.sin(a) * d, h = terrainAt(x, z), k = 0.7 + r() ** 3 * 5, n = i % sets.length, box = sets[n][0].geometry; box.computeBoundingBox(); const c = box.boundingBox.getCenter(new THREE.Vector3()); lists[n].push(new THREE.Matrix4().makeRotationY(r() * TAU).setPosition(x, h - 0.1 * k, z).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.boundingBox.min.y, -c.z))); if (k > 1.2) solid({ x, z, r: 0.45 * k, top: h + 0.6 * k }); }
    sets.forEach((set, n) => { for (const { geometry, source } of set) { if (!lists[n].length) continue; const mat = own(propMaterial(rocks, source)); if (place.tint || place.space || place === PLACES.desert) { const t = texture(source.map).rgb, grey = t.dot(vec3(0.33)); mat.colorNode = vec4(grey.mul(place.space ? vec3(1.4) : place.tint ? vec3(2, 0.9, 0.5) : vec3(1.9, 1.35, 0.85)), 1); } const m = new THREE.InstancedMesh(geometry, mat, lists[n].length); lists[n].forEach((q, i) => m.setMatrixAt(i, q)); m.computeBoundingSphere(); add(m, { cast: true }); } });
  }

  /* grass in small tiles round the viewer; every spot always grows the same tufts */
  if (place.grass !== none) {
    const SIZE = 8, reach = { low: 20, mid: 28, high: 40 }[tier.name] ?? 28, half = Math.ceil(reach / SIZE), slots = (half * 2 + 1) ** 2, per = Math.floor(tier.grass / slots), mesh = sim.makeGrass({ spots: Array.from({ length: per * slots }, () => [0, -999, 0, 0]) }), spot = mesh.geometry.attributes.spot, tilesOf = new Map(), free = Array.from({ length: slots }, (_, i) => i), M0 = new THREE.Matrix4().makeScale(0, 0, 0);
    group.add(mesh); mesh.raycast = () => {}; mesh.frustumCulled = false; const root = attribute('spot', 'vec3'), bent = mesh.material.positionNode; mesh.material.positionNode = mix(root, bent, smoothstep(reach, reach * 0.6, root.xz.sub(cameraPosition.xz).length()));
    const changed = () => { mesh.instanceMatrix.needsUpdate = true; spot.needsUpdate = true; }, drop = (key, t) => { tilesOf.delete(key); free.push(t.slot); for (let i = 0; i < per; i++) mesh.setMatrixAt(t.slot * per + i, M0); };
    const fill = (t) => { const r = rng(Math.imul(t.i, 73856093) ^ Math.imul(t.j, 19349663)); for (let n = 0; n < per; n++) { const k = t.slot * per + n, x = (t.i + r()) * SIZE, z = (t.j + r()) * SIZE, h = terrainAt(x, z), slope = Math.hypot(terrainAt(x + 0.7, z) - h, terrainAt(x, z + 0.7) - h) / 0.7, u = r(), a = r(), b = r(); if (h < sea + 0.05 || u > place.grass(x, z, h, slope) * smooth(0.15, 0.4, fbm(x / 6 + 9, z / 6, 2))) { mesh.setMatrixAt(k, M0); continue; } put(mesh, k, [x, h - 0.01, z, 0.7 + a * 0.9, b * TAU]); spot.setXYZ(k, x, h - 0.01, z); } };
    let first = true; redo.push((x0, z0, x1, z1) => { for (const [key, t] of tilesOf) if (t.i * SIZE < x1 && (t.i + 1) * SIZE > x0 && t.j * SIZE < z1 && (t.j + 1) * SIZE > z0) { drop(key, t); } first = true; });
    updates.push(() => {
      const e = camera.position, ci = Math.floor(e.x / SIZE), cj = Math.floor(e.z / SIZE), high = e.y - terrainAt(e.x, e.z) > reach; mesh.visible = !high; if (high) return; let made = 0, any = false;
      for (const [key, t] of tilesOf) if (Math.abs(t.i - ci) > half || Math.abs(t.j - cj) > half) { drop(key, t); any = true; }
      for (let q = 0; q <= half && (first || made < 1); q++) for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== q || (made && !first) || !free.length) continue; const key = `${ci + i},${cj + j}`; if (tilesOf.has(key)) continue; const t = { i: ci + i, j: cj + j, slot: free.pop() }; fill(t); tilesOf.set(key, t); made++; }
      if (made || any) changed(); first = false;
    });
  }

  /* what the rest of the app can ask */
  const [ex0, ex1, ez0, ez1] = place.bounds, groundAt = (x, z, y = Infinity) => (place.deck && Math.max(Math.abs(x), Math.abs(z)) < place.deck ? 0 : town?.groundAt(x, z, y) ?? terrainAt(x, z)); let whole = 0; group.traverse((o) => { if (o.isMesh) whole += ((o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0) / 3) * (o.isInstancedMesh ? o.instanceMatrix.count : 1); });
  const api = {
    id: spec.id, name: spec.name, level: L.id, whole, inView: () => engine.renderer.info?.render?.triangles ?? 0, groundAt, collide, focus, sea, reshape, terrainAt, kit, town, get mood() { return mood; }, get cars() { return town?.cars ?? null; }, talk: () => false, partner: (...a) => town?.partner(...a) ?? null,
    keep(at, from, wade = 1.05) { at.x = clamp(at.x, ex0, ex1); at.z = clamp(at.z, ez0, ez1); if (from && groundAt(at.x, at.z) < sea - wade && groundAt(at.x, at.z) < groundAt(from.x, from.z)) { at.x = from.x; at.z = from.z; } },
    relight(name) { if (!MOODS[name]) return false; tune(name); town?.relight(); app.scape.exposure = mood.exposure; app.look?.applyRig(); return true; },
  };
  let tick = 0, flash = 0, bolt = 4;
  return {
    id: spec.id, group, sim, map: api, mood,
    update(dt) {
      focus.copy(app.walking || api.driving ? camera.position : controls.target); sim.update(dt, focus, camera); if (tick % 10 === 0) rainy.value = groundAt(camera.position.x, camera.position.z, camera.position.y);
      if (place.tint) { sim.u.photo.value = 0; scene.environmentIntensity = 0.25; sim.u.fogColour.value.multiply(p4.set(...place.tint)); sim.fill.color.multiply(tone.setRGB(...place.tint)); }
      if (place.space) { sim.dome.visible = false; scene.environmentIntensity = 0.03; sim.fill.intensity = 0.08; }
      if (mood.storm) { if ((bolt -= dt) < 0) { bolt = 5 + Math.random() * 11; flash = 1; app.onThunder?.(); } flash = Math.max(0, flash - dt * 2.6); if (flash) sim.fill.intensity += flash * (0.55 + 0.45 * Math.sin(flash * 40)) * 5; }
      if (tick % 12 === 0) { const c = camera.position; for (const l of lods) { l.near.visible = Math.hypot(l.x - c.x, l.z - c.z) - l.r < l.reach; if (l.far) l.far.visible = !l.near.visible; } city?.sort(c); } tick++; for (const u of updates) u(dt);
    },
    dispose() {
      clearTimeout(wetter); town?.release?.(); group.removeFromParent(); scene.remove(sim.dome, sim.fill, sim.rainfall); sim.dome.geometry.dispose(); sim.dome.material.dispose(); for (const m of sim.rainfall.children) { m.geometry.dispose(); m.material.dispose(); m.dispose(); } sim.dispose();
      const seen = new Set(); group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.isLight) o.dispose?.(); if (o.geometry) seen.add(o.geometry); for (const m of [o.material].flat()) if (m) seen.add(m); }); for (const o of [...seen, ...owned]) o.dispose?.();
    },
  };
}

/* ------------------------------------------------------ choosing a place */

export function initOutdoors(app, { engine, core }) {
  const { $, scene } = app; let here = null, was = null, turn = 0;
  initOpenWorld(app); const detail = $('#mapBar')?.querySelector('label'); if (detail) detail.style.display = 'none';        // the picture quality in Settings decides this here
  const list = LIST.map(([id, map, mood, name]) => { const s = SCAPES.find((x) => x.id === id) ?? { id: 'own', name: 'Your Own World', map: 'own', thumb: ['#2f6fc4', '#c4dcec', '#5f8138', '#4f6a30', 'hills', '#fff1dc'] }; return id === 'own' ? s : { ...s, name: name ?? s.name, map, mood }; });
  app.scape = { active: false, id: 'studio', exposure: 1 }; app.sunDir = null;
  const mark = () => { for (const b of $('#scapesGrid')?.querySelectorAll('[data-scape]') ?? []) b.classList.toggle('chosen', b.dataset.scape === scapes.current); };
  function leave() {
    if (!here) return; app.mapShow(null); here.dispose(); here = null; app.sunDir = null; app.scape = { active: false, id: 'studio', exposure: 1 };
    if (was) { Object.assign(scene, { environment: was.environment, environmentIntensity: was.intensity, background: was.background }); scene.environmentRotation.set(0, 0, 0); for (const o of was.hid) o.visible = true; was = null; } app.look?.applyRig(); mark();
  }
  async function choose(id, force = false) {
    const spec = list.find((s) => s.id === id) ?? list[0]; if (spec.id === scapes.current && !force) return; const mine = ++turn; if (app.blueprint?.on) app.blueprint.set(false);
    if (spec.id === 'studio') { leave(); app.toast('Back to the studio'); return; }
    if (app.shading?.mode === 'spark') app.shading.set('studio');
    await app.working(`Building ${spec.name}`, async () => {
      leave(); const hid = [...(core.room?.parts ?? []), app.grid].filter((o) => o?.visible), before = { environment: scene.environment, intensity: scene.environmentIntensity, background: scene.background, hid };
      let made = null; try { made = await buildMap(app, { engine, core }, spec); } catch (error) { console.error(error); scene.fogNode = null; scene.environment = before.environment; app.toast(`Sorry, ${spec.name} could not be built here. Check your connection and try again.`); return; }
      if (mine !== turn || !core.room) { made.dispose(); scene.environment = before.environment; return; }
      was = before; for (const o of hid) o.visible = false; scene.background = null; here = made; scene.add(made.group); app.scape = { active: true, id: spec.id, exposure: made.mood.exposure }; app.sunDir = made.sim.direction; app.mapShow(made.map); app.look?.applyRig(); mark();
    });
    if (here && mine === turn) app.toast(`${spec.name}: your models stay where they are`);
  }
  const scapes = { choose, again: () => choose(scapes.current, true), list, get current() { return here?.id ?? 'studio'; } }; app.scapes = scapes;
  app.outdoors = {
    get sim() { return here?.sim ?? null; },
    /** The Workshop is closing: take the place down and say which it was. */
    pack() { turn++; const id = scapes.current; leave(); return id; },
  };
  const grid = $('#scapesGrid'); if (grid) for (const s of list) { const b = app.libraryButton({ name: s.name, image: thumbnail(s.thumb), tip: s.id === 'studio' ? 'Back to the plain studio.' : s.id === 'own' ? 'Draw a road and a city grows along it. Hills, people, ramps and weather too.' : `Puts your build in the ${s.name}.` }, () => app.scapes.choose(s.id)); b.dataset.scape = s.id; b.dataset.search = `${b.dataset.search ?? s.name.toLowerCase()} ${s.tags ?? ''} scape background world surroundings`; grid.append(b); } mark();
  app.frameHooks.push((dt) => { here?.update(dt); });
}
