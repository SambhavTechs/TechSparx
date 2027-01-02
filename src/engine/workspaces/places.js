// The seven built places: Golden Courtyard, Sparx Bay, the Zen Garden, the Rustic Village, the Rainy Night
// City, the Robotics Lab and the Glass Rooftop. Same ideas as in the older version, furnished with the
// scans and the newer models. outdoors.js draws their land, sky and weather.
import * as THREE from 'three/webgpu';
import { groundMaterial, loadScan, propMaterial } from '../core/aaaa-surface.js';
import { clamp, fbm, lerp, noise, ridge, rng, smooth } from '../../../open-world.js';
import { ROADS, cleanPlan } from '../../../own-world.js';
import { layRoad } from '../../../spline-city.js';
import { SCANS } from './model-library.js';

const TAU = Math.PI * 2, tone = new THREE.Color(), blend = (c, hex, k) => c.lerp(tone.set(hex), clamp(k, 0, 1)), far = (x, z) => Math.hypot(x, z);
const green = (h, slope, x, z, c) => { c.set('#55662f'); blend(c, '#82793f', smooth(0.4, 0.75, fbm(x / 21, z / 21, 4))); blend(c, '#6f685d', smooth(0.6, 1, slope)); };
const lawn = (from) => (x, z, h, slope) => (Math.max(Math.abs(x), Math.abs(z)) < from ? 0 : smooth(0.9, 0.5, slope));
const hills = (from, high) => (x, z) => -0.05 + smooth(from, from + 60, far(x, z)) * (fbm(x / 70, z / 70, 4) - 0.42) * 9 + smooth(260, 860, far(x, z)) * high * ridge(x / 380 + 4, z / 380, 5);

/** Flat land with a town along its own road, which is not the road of Your Own World. */
function townPlace(plan, height, more) {
  const own = { plan: cleanPlan(plan), road: null, hills: new Float32Array(1) }; own.road = layRoad(own.plan.points, own.plan.loop);
  return { plan: own, level: -2.6, trees: 0, stones: 0, ...more,
    height(x, z) { const h = height(x, z), q = own.road?.near(x, z); return q && q.d < 106 ? lerp(q.y - 0.55 + 0.5 * smooth(9, 14, q.d), h, smooth(60, 106, q.d)) : h; },
    grass: (x, z, h, slope) => { const q = own.road?.near(x, z); return lawn(13.5)(x, z, h, slope) * smooth(-0.9, 0, h) * (q ? smooth(40, 66, q.d) : 1); },
    color(h, slope, x, z, c) { green(h, slope, x, z, c); blend(c, '#d9c298', smooth(-0.3, -0.9, h)); const q = own.road?.near(x, z); if (q && q.d < 64) blend(c, '#67655d', 0.8 * smooth(64, 46, q.d)); } };
}
const shore = (x, z) => { const s = 185 + 13 * Math.sin(x / 130) + 7 * Math.sin(x / 47); return z > 120 ? lerp(-0.1, -2.6, clamp((z - 120) / (s - 120), 0, 1) ** 1.35) - Math.max(0, z - s) * 0.05 : -0.1 + smooth(-170, -760, z) * 190 * ridge(x / 420 + 3, z / 420, 5); };
const bay = townPlace({ points: [[-330, 0, 62], [-180, 0, 34], [-40, 0, 52], [90, 0, 40], [210, 0, 66], [330, 0, 40]], density: 0.9, traffic: 0.9, people: 0.9, seed: 41, cars: [[6, 16, 0.4, 0]] }, shore, { bounds: [-480, 480, -480, 190] });
const city = townPlace({ points: ROADS.street, density: 1, traffic: 0.8, people: 1, seed: 57, cars: [[4, 16, 0.2, 4]] }, (x, z) => -0.1 + smooth(430, 860, far(x, z)) * 60 * ridge(x / 420, z / 420, 4), {});

/* What stands in each place. `k.put(model, height in metres, [[x, z, turn, size]], options)`. */
const ring = (n, r, from = 0) => Array.from({ length: n }, (_, i) => { const a = from + (i / n) * TAU; return [Math.cos(a) * r, Math.sin(a) * r, -a - Math.PI / 2]; });
const sides = (half, steps, gap = 0) => [0, 1, 2, 3].flatMap((s) => steps.filter((v) => Math.abs(v) >= gap).map((v) => (s === 0 ? [v, -half, 0] : s === 1 ? [half, v, -Math.PI / 2] : s === 2 ? [v, half, Math.PI] : [-half, v, Math.PI / 2])));
const CITY = 'https://cdn.jsdelivr.net/gh/KayKit-Game-Assets/kaykit_city_builder_bits/', ROCK = 'scan:rock_moss_set_01', LAMP = 'scan:street_lamp_01', TREE = 'scan:jacaranda_tree';

export const MADE = {
  courtyard: { mood: 'sunset', land: { height: hills(40, 260), color: green, grass: lawn(25), trees: 0.15, stones: 0.1 }, async dress(k) {
    await k.floor('cobble', 48, 48); const wall = await k.skin('brick_wall_001');
    for (const s of [-1, 1]) for (const v of [-1, 1]) { k.block(wall, 20.5, 1, 0.45, s * 13.75, 0, v * 24); k.block(wall, 0.45, 1, 20.5, v * 24, 0, s * 13.75); }
    for (const [x, z] of sides(24, [-3.4, 3.4])) k.block(wall, 0.8, 1.7, 0.8, x, 0, z);
    await Promise.all([k.put('proc:tall_shrub', 4.6, sides(26.4, [-20, -14, -8, 8, 14, 20])), k.put(TREE, 7.5, [[-17, -17, 0.4], [17, -16, 2], [-16, 17, 4]], { solid: 0.5 }), k.put(LAMP, 4.2, [[-9, -18, 0], [9, 18, Math.PI], [18, -9, -1.57], [-18, 9, 1.57]], { solid: 0.25 }),
      k.put('proc:bench', 0.9, [[0, -21, 0], [0, 21, Math.PI], [-21, 0, 1.57], [21, 0, -1.57]], { solid: 0.8 }), k.put('proc:amphora_vase', 1.1, sides(21.5, [-5, 5]), { solid: 0.35 }), k.put('proc:hedge_shrub', 1.1, sides(21.8, [-16, -12, 12, 16]))]);
  } },
  zen: { mood: 'day', land: { height: hills(30, 210), color: green, grass: lawn(20), trees: 0.35, stones: 0.3 }, async dress(k) {
    k.gravel(38, [[-8, -7, 2.6], [7, 5, 2.1], [9, -11, 1.7], [-10, 10, 1.9]]);
    await Promise.all([k.put('scan:boulder_01', 1.9, [[-8, -7, 0.3], [7, 5, 2.2, 0.8]], { solid: 1.3 }), k.put(ROCK, 1, [[9, -11, 1], [-10, 10, 2.4, 1.2], [-6, -8.6, 4, 0.6], [8.9, 5.8, 5, 0.6]], { solid: 0.8 }), k.put(TREE, 7, [[-16, -16, 1], [16, 15, 3], [17, -15, 5]], { solid: 0.5 }),
      k.put('proc:willow_tree', 7.5, [[-17, 16, 1]], { solid: 0.5 }), k.put('proc:round_shrub', 1, ring(22, 20.5)), k.put('proc:rail_fence', 1.1, sides(23, [-18, -14.5, -11, -7.5, -4, 4, 7.5, 11, 14.5, 18])), k.put('proc:stone_arch', 3.6, [[0, 23, 0]]), k.put('proc:bench', 0.85, [[0, -19.4, 0]], { solid: 0.8 }), k.put('proc:camping_lantern', 0.6, [[-3, 18, 0], [3, 18, 0], [-3, -18, 0], [3, -18, 0]])]);
  } },
  village: { mood: 'sunset', land: { height: hills(62, 230), color: green, grass: (x, z, h, slope) => (far(x, z) < 21 ? 0 : lawn(13.5)(x, z, h, slope) * smooth(3.5, 5.5, Math.abs(z))), trees: 0.35, stones: 0.3, pines: true }, async dress(k) {
    await k.floor('cobble', 42, 42, 0, 0, true); await k.floor('cobble', 110, 6.4);
    const face = (x, z) => Math.round(Math.atan2(-x, -z) / (Math.PI / 2)) * (Math.PI / 2), homes = (list) => list.map(([x, z]) => [x, z, face(x, z)]);
    await k.put('living:timber_lake_cabin', 4.9, homes([[-27, -13], [28, 15], [-46, 13], [47, -14], [-13, 31]]), { box: true }); await k.put('living:sunlit_family_house', 8, homes([[14, -31], [-30, 16], [30, -15]]), { box: true }); await k.put('proc:garden_cottage', 5, homes([[-14, -31], [14, 31], [-47, -14], [46, 14]]), { box: true });
    await Promise.all([k.put('proc:oak_tree', 8, [[-20, 24, 1], [21, 25, 3], [-21, -24, 5], [23, -24, 2], [-37, -26, 4], [38, 27, 0]], { solid: 0.5 }), k.put(LAMP, 4.2, [[-11, -4.5, 0], [11, 4.5, Math.PI], [-36, 4.5, Math.PI], [36, -4.5, 0]], { solid: 0.25 }), k.put('proc:barrel', 1, [[-19, -8, 0], [-18.2, -8.5, 1], [20, 9, 2]], { solid: 0.4 }), k.put('proc:wooden_crate', 0.9, [[-20, -9.2, 0.3], [19, 10, 1]], { solid: 0.5 }),
      k.put('proc:bench', 0.9, [[-8, 15, Math.PI], [8, -15, 0]], { solid: 0.8 }), k.put('proc:picket_fence', 1, [-34, -31, 31, 34, 52, -52].map((x) => [x, x > 0 ? 6 : -6, 0]))]);
  } },
  lab: { mood: 'day', land: { height: hills(60, 90), color: green, grass: lawn(30), trees: 0.15 }, async dress(k) {
    k.block(k.plain(0x85888b, 0.34), 44, 0.06, 36, 0, -0.045, 0); const wall = await k.skin('factory_brick'), steel = k.plain(0x3a4048, 0.45, 0.8), yellow = k.plain(0xe0a51c, 0.6), lit = k.plain(0xffffff, 1); lit.emissive = new THREE.Color(0xdfeaff); lit.emissiveIntensity = 3;
    k.block(wall, 44, 7, 0.4, 0, 0, -18); for (const x of [-22, 22]) { k.block(wall, 0.4, 7, 36, x, 0, 0); for (const z of [-12, -4, 4, 12, 17.8]) k.block(steel, 0.35, 7.4, 0.35, x * 0.975, 0, z); }
    for (const z of [-12, -4, 4, 12]) { k.block(steel, 44, 0.35, 0.25, 0, 7.1, z, false); for (const x of [-13, 0, 13]) k.block(lit, 4, 0.06, 0.3, x, 7, z, false); }
    for (const s of [-1, 1]) { k.block(yellow, 0.12, 0.012, 30, s * 9, 0.015, 0, false); k.block(steel, 3, 0.9, 9, s * 14, 0, -5); }
    await Promise.all([k.put('proc:articulated_robot_arm', 2.8, [[-14, -8, 1.57], [-14, -2, 1.57], [14, -8, -1.57], [14, -2, -1.57]], { y: 0.9 }), k.put('proc:rover_robot', 1.1, [[-5, 11, 0.6], [6, 12, 2.4]], { solid: 0.9 }), k.put('proc:tank_robot', 1.4, [[16, 9, -1.2]], { solid: 0.9 }), k.put('proc:spider_robot', 0.9, [[-16, 9, 1]], { solid: 0.8 }),
      k.put('scan:plastic_crate_03', 0.5, [[-19, 3, 0], [-19, 3.9, 0.1], [-18, 3.4, 1.4], [19, 4, 0.2], [18.2, 4.6, 1]], { solid: 0.4 }), k.put('proc:barrel', 1, [[-19.5, 14, 0], [-18.6, 14.4, 1], [19.4, 14, 2]], { solid: 0.4 }), k.put('scan:exterior_aircon_unit', 1, [[-6, -17.2, 0], [6, -17.2, 0]], { y: 4 }), k.put('proc:handled_enclosure', 1.9, [[-3, -17, 0], [0, -17, 0], [3, -17, 0]], { solid: 0.7 })]);
  } },
  rooftop: { mood: 'sunset', land: { deck: 15, bounds: [-14, 14, -14, 14], height: (x, z) => -36 + smooth(330, 860, far(x, z)) * 120 * ridge(x / 420, z / 420, 5), color: (h, slope, x, z, c) => { c.set('#55565a'); blend(c, '#55662f', smooth(-34, -10, h)); } }, async dress(k) {
    const wall = await k.skin('grey_plaster_02'), glass = k.plain(0xbfd8e4, 0.05); Object.assign(glass, { transparent: true, opacity: 0.22 }); const steel = k.plain(0x23262b, 0.35, 0.9), wood = k.plain(0x7b5a3c, 0.6);
    k.block(wall, 30, 35.9, 30, 0, -36, 0); for (let i = -9; i <= 9; i++) k.block(wood, 1.5, 0.04, 29.4, i * 1.56, -0.05, 0, false);
    for (const [x, z, turn] of sides(14.8, [-11.1, -3.7, 3.7, 11.1])) k.block(glass, turn % Math.PI ? 0.04 : 7.3, 1.1, turn % Math.PI ? 7.3 : 0.04, x, 0, z, false);
    for (const s of [-14.8, 14.8]) { k.block(steel, 29.7, 0.05, 0.08, 0, 1.1, s, false); k.block(steel, 0.08, 0.05, 29.7, s, 1.1, 0, false); }
    const r = rng(17), names = 'ABCDEFGH', spots = Array.from({ length: 8 }, () => []); for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { if (Math.abs(i) < 2 && Math.abs(j) < 2) continue; spots[Math.floor(r() * 8)].push([i * 36 + r() * 6, j * 36 + r() * 6, Math.floor(r() * 4) * Math.PI / 2, 0.75 + r() * 0.55]); }
    for (let n = 0; n < 8; n++) await k.put(`${CITY}building_${names[n]}_withoutBase.gltf`, 30, spots[n], { y: -36.2 });
    await Promise.all([k.put('proc:sectional', 0.9, [[-8, -9, 0]], { solid: 1.5 }), k.put('proc:lounge_chair', 0.95, [[-4, -5.5, 2.6], [9, 8, -2.2], [11, 5, -1.7]], { solid: 0.5 }), k.put('proc:coffee_table', 0.45, [[-8, -6.3, 0]], { solid: 0.6 }), k.put('proc:garden_umbrella', 2.6, [[10.5, 7.5, 0]], { solid: 0.2 }), k.put('proc:palm_tree', 3.6, [[-12.5, 12, 0], [12.5, -12, 2]], { solid: 0.4 }),
      k.put('proc:hedge_shrub', 0.9, [-9, -6, 6, 9].map((x) => [x, 13.6, 0])), k.put('proc:camping_lantern', 0.45, [[-12, -12, 0], [12, 12, 0], [-5, 13, 0], [5, 13, 0]]), k.put('scan:exterior_aircon_unit', 1.2, [[9, -13.4, 0], [6.6, -13.4, 0]], { solid: 0.7 })]);
  } },
};
export const TOWNS = { bay, city };

/** Puts the things in. Everything is drawn once per kind, however many there are. */
export async function furnish(kit, { engine, own, dress }) {
  const { app, add, solid } = kit, m4 = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
  const spread = (geometry, material, spots, k, mid, y, cast = true) => { const mesh = new THREE.InstancedMesh(geometry, material, spots.length); spots.forEach(([x, z, turn = 0, size = 1], i) => { q.setFromEuler(e.set(0, turn, 0)); s3.setScalar(k * size); v.set(-mid.x, -mid.y, -mid.z).multiply(s3).applyQuaternion(q); mesh.setMatrixAt(i, m4.compose(v.add(tone3.set(x, (y ?? kit.terrainAt(x, z)), z)), q, s3)); }); mesh.computeBoundingSphere(); return add(mesh, { cast }); };
  const tone3 = new THREE.Vector3(), walls = new Map();
  const k = {
    plain: (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    async skin(name) { const scan = own(await loadScan(engine, name)), m = new THREE.MeshStandardMaterial({ map: scan.map, normalMap: scan.normal, roughness: 0.88 }); walls.set(m, scan.tile ?? 2); return m; },
    /** A box standing on y. Scanned walls are laid out in metres. */
    block(material, w, h, d, x, y, z, hard = h > 0.3) {
      const g = new THREE.BoxGeometry(w, h, d), tile = walls.get(material); if (tile) { const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) + z : p.getX(i) + x) / tile, (Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) + z : p.getY(i)) / tile); }
      const o = add(new THREE.Mesh(g, material), { cast: !material.transparent && h > 0.1 }); o.position.set(x, y + h / 2, z); if (hard) solid({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: y + h, base: y }); return o;
    },
    async floor(name, w, d, x = 0, z = 0, round = false) { const scan = own(await loadScan(engine, name)), g = (round ? new THREE.CircleGeometry(w / 2, 64) : new THREE.PlaneGeometry(w, d)).rotateX(-Math.PI / 2), o = add(new THREE.Mesh(g, groundMaterial(engine, scan, { puddles: 0.15 }))); o.position.set(x, round ? -0.012 : -0.018, z); return o; },
    /** Raked gravel: lines that run straight and bend round each stone. */
    gravel(size, stones) {
      const n = 380, g = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); let wave = z; for (const [a, b, r] of stones) { const d = Math.hypot(x - a, z - b); wave = lerp(d, wave, smooth(r + 1.3, r + 1.5, d)); } p.setY(i, Math.sin(wave * 14) * 0.018 + noise(x * 9, z * 9) * 0.006); }
      g.computeVertexNormals(); add(new THREE.Mesh(g, k.plain(0xd6d0c2, 0.95))).position.y = -0.03;
    },
    async put(url, height, spots, { solid: r = 0, box = false, y = null } = {}) {
      if (!spots.length) return; let size, ratio;
      try {
        if (url.startsWith('scan:')) {                      // with its own photographs
          const id = url.slice(5), prop = await app.models.prop(id), only = SCANS[id][2], bounds = new THREE.Box3(), list = [...prop.pieces].filter(([name]) => !only || name === only).flatMap(([, x]) => x); for (const { geometry } of list) { geometry.computeBoundingBox(); bounds.union(geometry.boundingBox); }
          size = bounds.getSize(new THREE.Vector3()); ratio = height / size.y; const mid = bounds.getCenter(new THREE.Vector3()); mid.y = bounds.min.y; for (const { geometry, source } of list) spread(geometry.clone(), propMaterial(prop, source), spots, ratio, mid, y);
        } else {
          const g = await app.models.shape(url); g.computeBoundingBox(); size = g.boundingBox.getSize(new THREE.Vector3()); ratio = height / size.y; const mid = g.boundingBox.getCenter(new THREE.Vector3()); mid.y = g.boundingBox.min.y;
          spread(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }), spots, ratio, mid, y);
        }
      } catch (error) { console.warn(`${url} was left out of this place:`, error); return; }
      for (const [x, z, turn = 0, times = 1] of spots) { const top = (y ?? 0) + height * times; if (r) solid({ x, z, r, top }); else if (box) { const over = Math.abs(Math.sin(turn)) > 0.5, a = (size.x * ratio * times) / 2, b = (size.z * ratio * times) / 2, w = (over ? b : a) * 0.94, d = (over ? a : b) * 0.94; solid({ x0: x - w, x1: x + w, z0: z - d, z1: z + d, top }); } }
    },
  };
  await dress(k);
}
