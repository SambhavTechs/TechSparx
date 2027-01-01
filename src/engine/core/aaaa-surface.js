// Surfaces: scanned ground with real depth and no visible repeat, moving water
// normals, wetness, skin that lets light through, and cloth.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, uniform, texture, uv, vec2, vec3, vec4, float, int, mix, smoothstep, dFdx, dFdy, positionWorld, normalWorld, cameraPosition, normalMap, cameraViewMatrix,
  fract, floor, sin, mx_noise_float, pow, max, attribute, normalView, positionViewDirection, hash,
} from 'three/tsl';

/** Shared by every material, the grass, the rain and the sound. */
export const weather = { uTime: uniform(0), uWind: uniform(new THREE.Vector2(0.8, 0.3)), uWetness: uniform(0), uRain: uniform(0), uAmbient: uniform(new THREE.Vector3()) };

/* ---------------------------------------------------------------- textures */

/** A tileable normal map made of waves that fit the tile exactly. */
export function waveNormals(size = 128, waves = 14) {
  const data = new Uint8Array(size * size * 4), set = [];
  for (let i = 0; i < waves; i++) { const a = i * 2.39996, f = 1 + (i % 6); set.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), i * 1.7, 1 / (1 + f)]); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let dx = 0, dy = 0;
    for (const [fx, fy, p, k] of set) { const c = Math.cos(2 * Math.PI * (fx * x + fy * y) / size + p) * k; dx += c * fx; dy += c * fy; }
    const n = new THREE.Vector3(-dx * 0.22, -dy * 0.22, 1).normalize(), at = (y * size + x) * 4;
    data[at] = (n.x * 0.5 + 0.5) * 255; data[at + 1] = (n.y * 0.5 + 0.5) * 255; data[at + 2] = (n.z * 0.5 + 0.5) * 255; data[at + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size); t.needsUpdate = true;
  return t;
}
let waves = null;
const waveMap = (engine) => (waves ??= engine.tune(waveNormals()));

const SCANS = { mud: { tile: 1.3, depth: 0.06 }, asphalt: { tile: 3, depth: 0.014 }, cobble: { tile: 1.5, depth: 0.05 }, brick_wall_001: { tile: 3, wall: true }, factory_brick: { tile: 1.5, wall: true }, grey_plaster_02: { tile: 1, wall: true } };
/** One of the Poly Haven ground scans in public/textures. */
export async function loadScan(engine, name) {
  const base = `public/textures/${name}/`, get = (file, colour) => engine.loaders.texture(base + file, { colour });
  const [map, normal, arm, height] = await Promise.all([get('Diffuse.jpg', true), get('nor_gl.jpg'), get('arm.jpg'), SCANS[name].wall ? null : get('Height.jpg')]);
  return { ...SCANS[name], name, map, normal, arm, height, dispose() { for (const t of [map, normal, arm, height]) t?.dispose(); } };
}

/* ------------------------------------------------------------------- nodes */

/**
 * Hides the repeat of a tile. Two copies, each shifted by an amount that changes
 * slowly across the ground, are blended where the shift changes.
 */
export const scatter = (map, at, dx, dy) => {
  const k = mx_noise_float(at.mul(0.37)).mul(0.5).add(0.5).mul(8).toVar(), i = floor(k), f = smoothstep(0.2, 0.8, fract(k));
  const shift = (n) => sin(vec2(n.mul(3), n.mul(7))).mul(0.5);
  return mix(map.sample(at.add(shift(i))).grad(dx, dy), map.sample(at.add(shift(i.add(1)))).grad(dx, dy), f);
};

/** Parallax occlusion mapping on level ground: walks the view ray down into the height map. */
export const sinkInto = Fn(([heightMap, at, dx, dy, depth, steps]) => {
  const view = cameraPosition.sub(positionWorld).normalize().toVar();
  const slide = vec2(view.x, view.z.negate()).div(max(view.y, 0.25)).mul(depth).div(float(steps)).toVar();
  const layer = float(1).div(float(steps)), level = float(1).toVar(), spot = vec2(at).toVar(), before = float(0).toVar(), gap = float(0).toVar();
  const open = float(1).toVar();
  Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
    If(open.greaterThan(0.5), () => {
      gap.assign(heightMap.sample(spot).grad(dx, dy).r.sub(level));
      If(gap.greaterThanEqual(0), () => {
        // Between the last two steps, land where the ray really crossed.
        const back = gap.div(max(gap.sub(before), 1e-4));
        spot.addAssign(slide.mul(back)); open.assign(0);
      }).Else(() => { before.assign(gap); level.subAssign(layer); spot.subAssign(slide); });
    });
  });
  return spot;
});

/** Two layers of waves pushed along by the wind, swapped before they stretch. */
export const flowingNormal = (engine, at, speed = 0.05) => {
  const map = texture(waveMap(engine)), t = weather.uTime.mul(0.25), a = fract(t), b = fract(t.add(0.5));
  const flow = weather.uWind.add(vec2(mx_noise_float(at.mul(0.4)), mx_noise_float(at.mul(0.4).add(9)))).mul(speed * 4);
  const one = map.sample(at.sub(flow.mul(a))).xyz, two = map.sample(at.mul(1.37).sub(flow.mul(b)).add(0.37)).xyz;
  return mix(one, two, a.sub(0.5).abs().mul(2)).mul(2).sub(1);
};
/** Rings where raindrops land, one drop per cell, over and over. */
export const rainRipples = Fn(([at]) => {
  const sum = vec2(0).toVar();
  for (let layer = 0; layer < 2; layer++) {
    const p = at.mul(layer ? 5.3 : 3.1).add(layer * 17.3), cell = floor(p), seed = hash(cell.x.add(cell.y.mul(157)).add(layer * 31)).toVar();
    const age = fract(weather.uTime.mul(1.3).add(seed.mul(7))).toVar(), centre = vec2(seed, fract(seed.mul(43.7))).mul(0.5).add(0.25);
    const d = fract(p).sub(centre).toVar(), r = d.length().toVar();
    const ring = sin(r.sub(age.mul(0.45)).mul(60)).mul(smoothstep(0.07, 0, r.sub(age.mul(0.45)).abs())).mul(float(1).sub(age));
    sum.addAssign(d.div(max(r, 1e-3)).mul(ring).mul(smoothstep(0.5, 0.4, r)));
  }
  return sum.mul(weather.uRain);
});

/* --------------------------------------------------------------- materials */

/**
 * Scanned ground. `trail` adds footprints and ruts, `mirror` a planar reflection
 * in puddles, `probes` bounced light.
 */
export function groundMaterial(engine, scan, { trail = null, mirror = null, probes = null, puddles = 0.5, tint = null, lane = null } = {}) {
  const m = new THREE.MeshStandardNodeMaterial(), tier = engine.tier;
  const H = texture(scan.height), D = texture(scan.map), N = texture(scan.normal), A = texture(scan.arm);
  const flat = vec2(positionWorld.x, positionWorld.z.negate()).div(scan.tile).toVar(), dx = dFdx(flat).toVar(), dy = dFdy(flat).toVar();
  const at = (tier.pom ? sinkInto(H, flat, dx, dy, float(scan.depth / scan.tile), tier.pom) : flat).toVar();
  const base = scatter(D, at, dx, dy).rgb.toVar(), arm = scatter(A, at, dx, dy).toVar(), bump = scatter(N, at, dx, dy).xyz.mul(2).sub(1).toVar();
  const height = scatter(H, at, dx, dy).r;
  const broad = mx_noise_float(positionWorld.xz.mul(0.11)).mul(0.5).add(0.5).toVar();
  // Fine grain so the ground holds up when the camera is at ankle height.
  const grain = mx_noise_float(positionWorld.xz.mul(140)).mul(0.05);
  let colour = base.mul(broad.mul(0.35).add(0.82)).mul(grain.add(1)), low = float(0), normalXY = bump.xy;
  if (tint) colour = colour.mul(tint);
  if (trail) {
    const pressed = trail.at(positionWorld.xz);
    low = pressed.depth;
    normalXY = normalXY.add(vec2(pressed.slope.x.negate(), pressed.slope.y).mul(1.6));
    colour = colour.mul(float(1).sub(low.mul(0.4)));
  }
  const level = height.mul(0.55).add(broad.mul(0.45)).sub(low.mul(0.5));
  const wet = weather.uWetness, pool = smoothstep(wet.mul(puddles).add(0.06), wet.mul(puddles).sub(0.04), level).mul(smoothstep(0.02, 0.2, wet)).toVar();
  const soak = max(wet.mul(0.75), pool).toVar();
  colour = colour.mul(mix(1, 0.5, soak));
  if (lane) colour = mix(colour, lane.colour, lane.mask.mul(float(1).sub(pool.mul(0.6))));
  const water = flowingNormal(engine, positionWorld.xz.mul(0.8)).xy.mul(0.05).add(rainRipples(positionWorld.xz).mul(0.35));
  const n2 = mix(normalXY, water, pool);
  // The ground plane's own axes: picture right is +X, picture up is -Z.
  const up = vec3(n2.x, 1, n2.y.negate()).normalize().toVar();
  const worldN = up.add(normalWorldTilt()).normalize();
  m.colorNode = vec4(colour, 1);
  m.normalNode = worldToView(worldN);
  m.roughnessNode = mix(mix(arm.g, arm.g.mul(0.45), wet), 0.04, pool).clamp(0.03, 1);
  m.metalnessNode = float(0);
  const open = arm.r.mul(float(1).sub(low.mul(0.35)));
  m.aoNode = probes ? open.mul(probes.open.mul(0.8).add(0.2)) : open;
  let glow = vec3(0);
  if (probes) glow = glow.add(colour.mul(probes.bounce));
  if (mirror) {
    const facing = cameraPosition.sub(positionWorld).normalize().dot(up).saturate();
    const fresnel = pow(float(1).sub(facing), 5).mul(0.98).add(0.02);
    mirror.node.uvNode = mirror.node.uvNode.add(n2.mul(0.06));
    glow = glow.add(mirror.node.rgb.mul(fresnel).mul(max(pool, wet.mul(0.3))));
  }
  m.emissiveNode = glow;
  return m;
}
/* Level ground faces up; slopes lean the scan's normal with them. */
const normalWorldTilt = () => normalWorld.sub(vec3(0, 1, 0));
const worldToView = (n) => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();

/** Walls, metal and everything upright: rain darkens it and runs down in streaks. */
export function wetten(material, { colour, roughness, probes = null }) {
  const wall = smoothstep(0.7, 0.2, normalWorld.y.abs()), side = positionWorld.x.add(positionWorld.z);
  const lane = mx_noise_float(vec2(side.mul(9), 0)).mul(0.5).add(0.5), run = mx_noise_float(vec2(side.mul(9), positionWorld.y.mul(1.1).add(weather.uTime.mul(0.7)))).mul(0.5).add(0.5);
  const drip = smoothstep(0.55, 0.8, lane.mul(0.5).add(run.mul(0.5))).mul(wall).mul(weather.uWetness);
  const soak = weather.uWetness.mul(0.5).add(drip.mul(0.5));
  material.colorNode = vec4(colour.mul(mix(1, 0.62, soak)), 1);
  material.roughnessNode = mix(roughness, 0.12, soak);
  if (probes) { material.emissiveNode = (material.emissiveNode ?? vec3(0)).add(colour.mul(probes.bounce)); material.aoNode = probes.open.mul(0.8).add(0.2); }
  return material;
}

/**
 * A scanned person. `_mark` says what each point is: x skin, y eye, z hair.
 * Light passes through skin as warm red, cloth catches light at grazing angles,
 * and eyes are wet.
 */
export function personMaterial(engine, { map, normal = null, hair = false, bake = null }) {
  const m = new THREE.MeshSSSNodeMaterial({ side: hair ? THREE.DoubleSide : THREE.FrontSide });
  const mark = attribute('_mark', 'vec4'), skin = mark.x.saturate(), eye = mark.y.saturate(), strand = mark.z.saturate(), cloth = float(1).sub(max(skin, max(eye, strand)));
  const picture = texture(map, uv()), c = picture.rgb;
  const rim = pow(float(1).sub(normalView.dot(positionViewDirection).saturate()), 3);
  m.colorNode = vec4(mix(c, c.mul(vec3(1.1, 0.9, 0.84)), rim.mul(skin).mul(0.6)), 1);
  if (hair) { m.opacityNode = picture.a; m.alphaTest = 0.45; }
  if (normal) m.normalNode = normalMap(texture(normal, uv()), vec2(0.9));
  m.roughnessNode = skin.mul(0.48).add(eye.mul(0.05)).add(strand.mul(0.42)).add(cloth.mul(0.86)).sub(weather.uWetness.mul(0.28)).clamp(0.04, 1);
  m.metalnessNode = float(0);
  m.thicknessColorNode = c.mul(vec3(1, 0.28, 0.14)).mul(skin);
  m.thicknessDistortionNode = float(0.35); m.thicknessAmbientNode = float(0.02); m.thicknessAttenuationNode = float(0.35); m.thicknessPowerNode = float(3); m.thicknessScaleNode = float(1.6);
  m.sheenNode = c.mul(cloth).mul(0.5); m.sheenRoughnessNode = float(0.55);
  m.clearcoatNode = eye; m.clearcoatRoughnessNode = float(0.03);
  if (bake) { const b = texture(bake, uv()); m.aoNode = b.a; m.emissiveNode = c.mul(b.rgb.mul(b.rgb)).mul(weather.uAmbient); }
  return m;
}
/* ------------------------------------------------------------ real props */

/**
 * A Poly Haven model prepared by scripts/prepare_props.py and baked in Cycles by
 * scripts/blender_bake_pipeline.py. `pieces` maps each part's name to its meshes.
 */
export async function loadProp(engine, name, { leafy = false } = {}) {
  const base = `public/models/${name}/`, [file, bake] = await Promise.all([engine.loaders.model(`${base}model.glb`), leafy ? null : engine.loaders.texture(`${base}bake.webp`, { repeat: false })]), pieces = new Map(), textures = new Set(bake ? [bake] : []);
  if (bake) { bake.flipY = false; bake.needsUpdate = true; }
  for (const node of file.scene.children) { const list = []; node.traverse((o) => { if (!o.isMesh) return; list.push({ geometry: o.geometry, source: o.material }); for (const v of Object.values(o.material)) if (v?.isTexture) textures.add(v); }); if (list.length) pieces.set(node.name, list); }
  return { name, pieces, bake, leafy, dispose() { textures.forEach((t) => t.dispose()); for (const list of pieces.values()) for (const p of list) { p.geometry.dispose(); p.source.dispose(); } } };
}
/** The model's own pictures, plus its Cycles bake, bounced light from the street and rain. `glow` lights glass up. */
export function propMaterial(prop, source, { probes = null, glow = null, scan = null } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ side: prop.leafy && /leaves/.test(source.name) ? THREE.DoubleSide : source.side }), wet = weather.uWetness;
  m.name = source.name;
  if (glow) { m.colorNode = vec4(0.02, 0.024, 0.03, 1); m.roughnessNode = float(0.06); m.metalnessNode = float(0); m.emissiveNode = glow; return m; }
  const map = scan?.map ?? source.map, rough = scan?.arm ?? source.roughnessMap, metal = scan ? null : source.metalnessMap, picture = map ? texture(map) : vec4(1), c = scan ? picture.rgb : picture.rgb.mul(vec3(source.color.r, source.color.g, source.color.b));
  m.normalMap = scan?.normal ?? source.normalMap; if (!scan) m.normalScale.copy(source.normalScale);
  m.colorNode = vec4(c.mul(mix(1, 0.66, wet)), 1);
  const r = rough ? texture(rough).g.mul(scan ? 1 : source.roughness) : float(source.roughness);
  m.roughnessNode = mix(r, r.mul(0.35), wet).clamp(0.04, 1); m.metalnessNode = metal ? texture(metal).b.mul(source.metalness) : float(scan || rough ? 0 : source.metalness);
  if (source.transparent || source.alphaTest > 0) { m.opacityNode = picture.a; m.alphaTest = 0.45; }
  let open = float(1), light = vec3(0);
  if (prop.leafy) { open = attribute('color').g; light = weather.uAmbient.mul(open).mul(0.35); } else if (prop.bake) { const b = texture(prop.bake, uv(1)); open = b.a; light = b.rgb.mul(b.rgb).mul(weather.uAmbient); }
  if (probes) { open = open.mul(probes.open.mul(0.8).add(0.2)); light = light.add(probes.bounce); }
  m.aoNode = open; m.emissiveNode = c.mul(light);
  return m;
}
export const disposeSurfaces = () => { waves?.dispose(); waves = null; };
