// The glowing and moving surfaces that the regular version's tools ask for, written for this renderer:
// attack effects, blade trails, pose dots, the reward glow, cloth in the wind, painted ground and skin.
// The tools keep their own timing. They only read and set `uniforms.name.value`, as they always have.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, clamp, cos, dot, float, floor, fract, instancedBufferAttribute, instancedDynamicBufferAttribute, length, materialMetalness, materialRoughness, min, mix, normalMap, normalView, positionLocal, positionView, positionViewDirection, pow, screenSize, sin, smoothstep, step, texture, transformNormalToView, uniform, uv, varying, vec2, vec3, vec4, vertexColor } from 'three/tsl';

const hash2 = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const noise2 = Fn(([p]) => { const i = floor(p), q = fract(p), f = q.mul(q).mul(float(3).sub(q.mul(2))); return mix(mix(hash2(i), hash2(i.add(vec2(1, 0))), f.x), mix(hash2(i.add(vec2(0, 1))), hash2(i.add(vec2(1, 1))), f.x), f.y); });
const cloud = (p) => noise2(p).mul(0.55).add(noise2(p.mul(2.1).add(7)).mul(0.3)).add(noise2(p.mul(4.3).add(3)).mul(0.15));
const live = (holder) => uniform(holder.value).onFrameUpdate(() => holder.value);          // follows a value the tool keeps to itself
const nodes = (values) => { const out = {}; for (const [k, v] of Object.entries(values)) out[k] = uniform(v.value); return out; };
const GLOW = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };
const still = (o) => Object.assign(o, { frustumCulled: false, raycast() {} });

const SHAPES = {
  slash: (t, rough) => { const u = uv(), head = t.mul(1.75), n = cloud(vec2(u.x.mul(7).sub(t.mul(3)), u.y.mul(3))), trail = smoothstep(head.sub(0.95), head.sub(0.05), u.x).mul(smoothstep(head.sub(0.04), head.add(0.02), u.x).oneMinus()), rim = smoothstep(0, 0.5, u.y).mul(smoothstep(0.9, 1, u.y).oneMinus()); return [trail.mul(rim).mul(mix(1, smoothstep(0.25, 0.7, n.add(u.y.mul(0.45))), rough)).mul(smoothstep(0.75, 1, t).oneMinus()).mul(1.5), pow(u.y, 3).mul(1.2).mul(trail)]; },
  ring: (t, rough) => { const u = uv(), n = cloud(vec2(u.x.mul(18), u.y.mul(2).add(t.mul(2)))), r = smoothstep(0, 0.7, u.y).mul(smoothstep(0.86, 1, u.y).oneMinus()); return [r.mul(mix(1, smoothstep(0.2, 0.7, n.add(u.y.mul(0.3))), rough)).mul(pow(t.oneMinus().max(0), 1.3)).mul(1.6), pow(u.y, 5).mul(1.3)]; },
  beam: (t, rough) => { const u = uv(), n = cloud(vec2(u.x.mul(6), u.y.mul(9).sub(t.mul(14)))), ends = smoothstep(0, 0.08, u.y).mul(smoothstep(0.82, 1, u.y).oneMinus()); return [ends.mul(mix(0.85, n.mul(1.2).add(0.25), rough)).mul(smoothstep(0.6, 1, t).oneMinus()).mul(smoothstep(0, 0.08, t)), n.mul(0.8).add(0.35)]; },
  vortex: (t, rough) => { const u = uv(), w = fract(u.x.mul(2).add(u.y.mul(2.4)).sub(t.mul(2.6))), n = cloud(vec2(u.x.mul(9), u.y.mul(8).sub(t.mul(5)))), s = smoothstep(0.05, 0.45, w).mul(smoothstep(0.5, 0.62, w).oneMinus()); return [s.mul(mix(1, n.mul(1.3).add(0.3), rough)).mul(smoothstep(0, 0.15, u.y)).mul(smoothstep(0.6, 1, u.y).oneMinus()).mul(smoothstep(0.65, 1, t).oneMinus()).mul(smoothstep(0, 0.1, t)).mul(1.3), smoothstep(0.3, 0.5, w)]; },
};

export const effects = {
  /** One layer of an attack. Returns what to put in the scene; its material has the same uniforms as before. */
  attack(shape, geometry, values) {
    const u = nodes(values);
    if (shape === 'burst') {
      const from = geometry.attributes.aSeed, seed = instancedBufferAttribute(new THREE.InstancedBufferAttribute(from.array, 4)), t = min(1, u.uT.mul(seed.w.mul(0.6).add(0.75))), life = varying(t.oneMinus()), away = pow(t.oneMinus(), 2.2).oneMinus(), w = seed.w;
      const shake = vec3(sin(w.mul(40).add(t.mul(9))), cos(w.mul(57).add(t.mul(8))), sin(w.mul(71).sub(t.mul(7)))).mul(u.uNoise).mul(0.22).mul(t), m = new THREE.SpriteNodeMaterial({ ...GLOW, premultipliedAlpha: true });
      m.positionNode = seed.xyz.mul(away).mul(1.15).add(shake).sub(vec3(0, t.mul(t).mul(0.35), 0)); m.scaleNode = vec2(w.mul(life).mul(0.05).add(0.018).mul(1.1));
      const d = length(uv().mul(2).sub(1)), a = smoothstep(0, 1, d).oneMinus().mul(life); m.colorNode = vec4(mix(u.uEdge, u.uCore, smoothstep(0, 0.5, d).oneMinus().mul(life)).mul(u.uGlow.mul(1.2).add(0.45)), a);
      m.uniforms = u; const s = still(new THREE.Sprite(m)); s.count = from.count; return s;
    }
    const [body, heat] = (SHAPES[shape] ?? SHAPES.ring)(u.uT, u.uNoise), m = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide, premultipliedAlpha: true });
    m.colorNode = vec4(mix(u.uEdge, u.uCore, clamp(heat, 0, 1)).mul(u.uGlow.mul(0.85).add(0.35)), clamp(body, 0, 1)); m.uniforms = u; return still(new THREE.Mesh(geometry, m));
  },
  /** The light a blade leaves behind it. */
  trail(clock, colour, seconds) {
    const m = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide }), c = live({ get value() { return colour; } }), life = varying(clamp(float(1).sub(live(clock).sub(attribute('aBorn', 'float')).div(seconds)), 0, 1)), side = varying(attribute('aSide', 'float')), edge = smoothstep(0.82, 1, side).mul(life);
    m.colorNode = vec4(mix(c, vec3(1), edge.mul(0.75)).mul(edge.mul(1.1).add(0.55)), life.mul(life).mul(smoothstep(0, 0.55, side)).mul(0.85)); return m;
  },
  /** Dots on a body's joints. `at` and `look` (size in pixels, how hot) are changed by the tool. */
  dots(at, look) {
    const ratio = uniform(1), p = instancedDynamicBufferAttribute(at), l = instancedDynamicBufferAttribute(look), hot = varying(l.y), m = new THREE.SpriteNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    m.sizeAttenuation = false; m.positionNode = p; m.scaleNode = vec2(l.x.mul(ratio).mul(hot.mul(0.35).add(1)).mul(2).div(screenSize.y.mul(cameraProjectionMatrix.element(1).y)));
    const d = length(uv().mul(2).sub(1)), c = mix(vec3(0.05, 0.72, 0.95), vec3(1, 0.55, 0.1), hot), core = smoothstep(0.44, 0.56, d).oneMinus(), rim = smoothstep(0.7, 0.82, d);
    m.colorNode = vec4(mix(mix(vec3(0.01, 0.02, 0.04), vec3(1), rim), c, core), smoothstep(0.88, 1, d).oneMinus().mul(0.95)); m.uniforms = { uScale: ratio };
    const s = still(new THREE.Sprite(m)); s.count = at.count; return s;
  },
  /** The ring of light round somebody who has been rewarded. */
  reward(colour) {
    const u = { t: uniform(0), c: uniform(new THREE.Color(colour)) }, at = uv(), m = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide }), s = sin(at.x.mul(44).add(at.y.mul(9)).sub(u.t.mul(14))).mul(0.45).add(0.55);
    m.colorNode = vec4(u.c.mul(2.2), pow(at.y.oneMinus().max(0), 1.6).mul(s).mul(smoothstep(0, 0.1, u.t)).mul(smoothstep(0.55, 1, u.t).oneMinus())); m.uniforms = u; return m;
  },
  /** Cloth that hangs from its top edge. Returns the shift for each point of the shape. */
  cloth(u, wind) {
    const top = live(u.uTop), long = live(u.uLong), flow = live(u.uFlow), pull = uniform(new THREE.Vector3()).onFrameUpdate(() => u.uPull.value), w = live(wind.uWind), p = positionLocal, h = clamp(top.sub(p.y).div(long), 0, 1), hang = h.mul(h).mul(flow);
    return pull.mul(hang).add(vec3(sin(w.mul(2.3).add(p.y.mul(5))).mul(0.05), 0, sin(w.mul(3.1).add(p.y.mul(7)).add(p.x.mul(6))).mul(0.09).sub(0.16)).mul(hang).mul(long));
  },
  /** Grass, stone and water on ground you painted: each gets its own grain and shine. */
  land(m, clock) {
    const k = vertexColor().rgb, p = positionLocal.xz, t = live(clock), wet = smoothstep(1.4, 3, k.b.div(k.r.max(0.004))), a = noise2(p.mul(1.3)), b = noise2(p.mul(9)), c = noise2(p.mul(41)), slope = (q, by) => noise2(q).sub(noise2(q.add(by)));
    const nodes = { colorNode: vec4(mix(k.mul(a.mul(0.32).add(b.mul(0.28)).add(c.mul(0.3)).add(0.62)), k.mul(a.mul(0.25).add(0.75)), wet), 1), roughnessNode: mix(0.93, 0.05, wet) };
    const w = vec2(slope(p.mul(3).add(t.mul(0.5)), vec2(0.35, 0)), slope(p.yx.mul(3).sub(t.mul(0.4)), vec2(0.35, 0))), d = vec2(slope(p.mul(22), vec2(0.3, 0)), slope(p.mul(22), vec2(0, 0.3))), q = mix(d.mul(0.55), w.mul(0.22), wet);
    nodes.normalNode = normalView.add(transformNormalToView(vec3(q.x, 0, q.y))).normalize(); m.userData.nodes = nodes; Object.assign(m, nodes, { vertexColors: false }); m.needsUpdate = true;
  },
  /** Walls, roofs and soft furnishings with a finish of their own for each colour on them (world-living-studio.js). */
  surfaces(m, u) {
    const own = vertexColor().rgb, n = live(u.uSwN), p = positionLocal, grain = noise2(p.xz.add(p.y).mul(38)).mul(0.1).add(0.95); let free = float(1), c = own, rough = materialRoughness, metal = materialMetalness, glow = vec3(0);
    for (let i = 0; i < u.uSwFrom.value.length; i++) {
      const d = own.sub(uniform(u.uSwFrom.value[i])), a = uniform(u.uSwA.value[i]), more = uniform(u.uSwC.value[i]), tint = uniform(u.uSwTint.value[i]), hit = step(d.dot(d), more.x).mul(step(i + 0.5, n)).mul(free);
      c = mix(c, tint.mul(grain), hit); rough = mix(rough, a.x, hit); metal = mix(metal, a.y, hit); glow = glow.add(tint.mul(more.y).mul(hit)); free = free.mul(hit.oneMinus());
    }
    const nodes = { colorNode: vec4(c, 1), roughnessNode: rough, metalnessNode: metal, emissiveNode: glow }; m.userData.nodes = nodes; Object.assign(m, nodes, { vertexColors: false }); m.needsUpdate = true;
  },
  noise2, cloud, live,
};

/* ---------------------------------------------------------------- people */

/** Scanned skin, hair, eyes and clothes. `tune` is what the Face and Skin sliders change. */
export function personLook({ map = null, normal = null, paint = null, hair = false, cut = 0, tune, size = null }) {
  const m = new THREE.MeshSSSNodeMaterial({ side: hair || cut ? THREE.DoubleSide : THREE.FrontSide }), mark = attribute('aMark', 'vec4'), skin = mark.x.saturate(), eye = mark.y.saturate(), strand = mark.z.saturate(), cloth = float(1).sub(skin.max(eye).max(strand));
  const picture = paint || !map ? vec4(uniform(new THREE.Color(paint ?? '#ffffff')), 1) : texture(map, uv()), c = picture.rgb, warm = live(tune.warm), spark = live(tune.spark), fine = live(tune.pores), rim = pow(float(1).sub(normalView.dot(positionViewDirection).saturate()), 3);
  const near = smoothstep(1, 5, positionView.z.negate()).oneMinus(), pores = noise2(uv().mul(900)).sub(0.5).mul(near).mul(skin).mul(fine);
  m.colorNode = vec4(mix(c, c.mul(vec3(1.1, 0.9, 0.84)), rim.mul(skin).mul(0.75).mul(warm)).mul(pores.mul(0.16).add(1)), 1);
  if (hair || cut) { m.opacityNode = picture.a; m.alphaTest = cut || 0.45; }
  if (normal) m.normalNode = normalMap(texture(normal, uv()), size ? uniform(size) : vec2(0.9));
  m.roughnessNode = skin.mul(pores.mul(0.5).add(0.5)).add(eye.mul(0.05)).add(strand.mul(0.42)).add(cloth.mul(0.86)).clamp(0.04, 1); m.metalnessNode = float(0);
  m.thicknessColorNode = c.mul(vec3(1, 0.28, 0.14)).mul(skin).mul(warm); m.thicknessDistortionNode = float(0.35); m.thicknessAmbientNode = float(0.02); m.thicknessAttenuationNode = float(0.35); m.thicknessPowerNode = float(3); m.thicknessScaleNode = float(1.6);
  m.sheenNode = c.mul(cloth).mul(0.5); m.sheenRoughnessNode = float(0.55); m.clearcoatNode = eye; m.clearcoatRoughnessNode = float(0.03);
  const shine = pow(positionViewDirection.negate().reflect(normalView).dot(vec3(-0.34, 0.5, 0.8).normalize()).max(0), 260); m.emissiveNode = vec3(1, 0.98, 0.95).mul(shine).mul(eye).mul(spark).mul(2);
  Object.assign(m.userData, { person: true, map, paint, cut: hair || cut ? cut || 0.45 : 0 }); return m;
}
/** This renderer wants every list of numbers as plain ones. */
export function plainShape(g) {
  const turn = (a) => { const k = a.itemSize, out = new Float32Array(a.count * k); for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) out[i * k + c] = a.getComponent(i, c); return new THREE.BufferAttribute(out, k); };
  for (const [name, a] of Object.entries(g.attributes)) g.setAttribute(name, name === 'skinIndex' ? new THREE.Uint16BufferAttribute(Array.from({ length: a.count * 4 }, (_, i) => a.getComponent(i >> 2, i & 3)), 4) : turn(a));
  return g;
}
