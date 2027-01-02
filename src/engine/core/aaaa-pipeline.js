// Light and picture: sun shadows, planar reflections, six-direction light probes,
// screen-space bounce light and contact shade (SSGI), sun shafts, bloom,
// depth of field, ACES tone mapping and sharpening.
//
// Each quality level builds one fixed graph. If a graph fails on someone's
// graphics driver the next simpler one is used, down to a plain render, so the
// view never goes blank.
import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, diffuseColor, normalView, velocity, directionToColor, colorToDirection, sample, screenUV, uniform, vec2, vec3, vec4, float,
  smoothstep, luminance, reflector, texture, positionWorld, normalWorld, clamp, mix, step, convertToTexture, length, cameraPosition, pow,
} from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { radialBlur } from 'three/addons/tsl/display/radialBlur.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { finish, tone } from './renderer.js';

/* -------------------------------------------------------- resting shadows */

/**
 * Shadow maps are drawn again only when something that casts a shadow, or a light,
 * has changed. WebGPU keeps this switch on each light's shadow, not on the renderer.
 * Every frame this takes a fingerprint of the casters, without making any objects.
 */
const asFloat = new Float32Array(1), asBits = new Int32Array(asFloat.buffer);
class RestingShadows {
  constructor() { this.shadows = []; this.visit = (o) => this.look(o); this.reset(); }
  /** A new scene: keep drawing for a moment while its textures arrive. */
  reset() { this.print = 0; this.was = null; this.left = 90; this.shadows.length = 0; }
  add(v) { asFloat[0] = v; const h = Math.imul(this.print ^ asBits[0], 0x01000193); this.print = h ^ (h >>> 15); }
  matrix(e) { for (let c = 0; c < 16; c += 4) { this.add(e[c]); this.add(e[c + 1]); this.add(e[c + 2]); } }
  material(m) { this.add(m.id); this.add(m.version); if (m.alphaTest > 0) { this.add(m.map?.version ?? 0); this.add(m.alphaMap?.version ?? 0); } }
  place(o) { const e = o.matrixWorld.elements; for (let i = 12; i < 15; i++) this.add(Math.round(e[i] * 1000)); }
  look(o) {
    if (!o.castShadow) return;
    if (o.isLight) {
      const s = o.shadow; if (!s) return;
      this.shadows.push(s); this.add(o.id); this.place(o); if (o.target) this.place(o.target);
      this.add(s.camera.projectionMatrix.elements[0]); this.add(s.mapSize.x);
      const parts = s.shadowNode?.lights;                                      // cascades follow the camera
      if (parts) { for (const l of parts) this.shadows.push(l.shadow); this.matrix(this.camera.matrixWorld.elements); this.add(this.camera.projectionMatrix.elements[0]); this.add(this.camera.projectionMatrix.elements[5]); }
      return;
    }
    const g = o.geometry; if (!g) return;
    this.add(o.id); this.add(g.id); this.matrix(o.matrixWorld.elements);
    for (const k in g.attributes) { const a = g.attributes[k]; this.add((a.data ?? a).version); }
    if (g.index) this.add(g.index.version); this.add(g.drawRange.count);
    if (Array.isArray(o.material)) for (const m of o.material) this.material(m); else if (o.material) this.material(o.material);
    if (o.isInstancedMesh) { this.add(o.count); this.add(o.instanceMatrix.version); }
    if (o.morphTargetInfluences) for (const v of o.morphTargetInfluences) this.add(v);
    if (o.isSkinnedMesh) for (const b of o.skeleton.bones) { const e = b.matrixWorld.elements; for (let c = 0; c < 8; c += 4) { this.add(e[c]); this.add(e[c + 1]); this.add(e[c + 2]); } this.add(e[12]); this.add(e[13]); this.add(e[14]); }
  }
  update(scene, camera) {
    this.camera = camera; this.print = 17; this.shadows.length = 0; scene.traverseVisible(this.visit);
    // Two frames, because positions are worked out during the drawing that follows.
    if (this.print !== this.was) { this.was = this.print; this.left = Math.max(this.left, 2); }
    const draw = this.left > 0; if (draw) this.left--;
    for (const s of this.shadows) { s.autoUpdate = false; if (draw) s.needsUpdate = true; }
  }
}

/* ------------------------------------------------------------------ sun */

const ORIGIN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** A sun whose shadow stays sharp around whatever the camera is looking at. */
export class SunLight {
  constructor(scene, tier, { reach = 60, far = 220 } = {}) {
    this.scene = scene;
    this.reach = tier.cascades > 1 ? far : reach;
    this.light = new THREE.DirectionalLight(0xffffff, 3);
    const s = this.light.shadow;
    this.light.castShadow = true;
    s.mapSize.set(tier.shadow, tier.shadow);
    s.bias = -0.0002; s.normalBias = 0.03; s.radius = 2.5;
    const half = reach / 2;
    Object.assign(s.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: far + reach });
    s.camera.updateProjectionMatrix();
    if (tier.cascades > 1) {
      this.csm = new CSMShadowNode(this.light, { cascades: tier.cascades, maxFar: far, mode: 'practical', lightMargin: 80 });
      this.csm.fade = true;
      s.shadowNode = this.csm;
    }
    scene.add(this.light, this.light.target);
    this.direction = new THREE.Vector3(0.55, 0.74, 0.38).normalize();
    this.step = (reach / tier.shadow) * 64;                  // whole texels, and far enough apart that the map can rest
    this._view = new THREE.Matrix4(); this._back = new THREE.Matrix4(); this._p = new THREE.Vector3();
  }
  aim(direction, focus) {
    this.direction.copy(direction).normalize();
    const p = this._p.copy(focus);
    // Step the shadow map in whole texels, or its edges crawl as the camera moves.
    this._view.lookAt(this.direction, ORIGIN, UP);
    p.applyMatrix4(this._back.copy(this._view).invert()).divideScalar(this.step).round().multiplyScalar(this.step).applyMatrix4(this._view);
    this.light.target.position.copy(p);
    this.light.position.copy(p).addScaledVector(this.direction, 110);
    this.light.target.updateMatrixWorld(); this.light.updateMatrixWorld();
  }
  dispose() {
    this.light.dispose();                                    // also frees its shadow maps, cascades included
    this.scene.remove(this.light, this.light.target);
  }
}

/* ------------------------------------------------------------ reflections */

/**
 * A true mirror for one flat surface. Each one draws the scene again, so the
 * engine allows only as many as the quality level's budget.
 */
let mirrors = 0;
export function planarReflection(scene, tier, { y = 0, limit = 1 } = {}) {
  if (!tier.reflect || mirrors >= limit) return null;
  mirrors++;
  const node = reflector({ resolutionScale: tier.reflect, generateMipmaps: true, bounces: false });
  node.target.rotateX(-Math.PI / 2);
  node.target.position.y = y;
  scene.add(node.target);
  let gone = false;
  return { node, dispose() { if (gone) return; gone = true; mirrors--; scene.remove(node.target); node.reflector?.dispose?.(); node.dispose?.(); } };
}

/* ------------------------------------------------- six-direction probes */

const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Evenly spread directions on a sphere, always the same ones. */
function directions(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}
/** Distance along a ray to a box, or Infinity. Boxes are {min:[x,y,z], max:[x,y,z], albedo:[r,g,b]}. */
export function hitBox(o, d, box) {
  let near = 0, far = Infinity, axis = -1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < box.min[i] || o[i] > box.max[i]) return null; continue; }
    let a = (box.min[i] - o[i]) / d[i], b = (box.max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    if (a > near) { near = a; axis = i; }
    far = Math.min(far, b);
    if (near > far) return null;
  }
  return axis < 0 ? null : { t: near, axis };
}
/**
 * Bakes what each probe sees in six directions: bounced sunlight (rgb) and how
 * much open sky there is (a). Plain arithmetic, no graphics card needed.
 */
export function bakeProbes({ boxes = [], min, max, grid = [12, 2, 12], sun = [0.55, 0.74, 0.38], sunColour = [3, 2.8, 2.5], sky = [0.5, 0.65, 0.9], ground = [0.16, 0.13, 0.1], rays = 48 }) {
  const [nx, ny, nz] = grid, data = new Float32Array(nx * nz * ny * 6 * 4), dirs = directions(rays);
  const first = (o, d) => {
    let best = null;
    for (const b of boxes) { const h = hitBox(o, d, b); if (h && (!best || h.t < best.t)) best = { ...h, box: b }; }
    if (d[1] < -1e-6) { const t = -o[1] / d[1]; if (t > 0 && (!best || t < best.t)) best = { t, ground: true }; }
    return best;
  };
  const blocked = (o) => boxes.some((b) => hitBox(o, sun, b));
  for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const at = [[x, nx, 0], [y, ny, 1], [z, nz, 2]].map(([i, n, k]) => min[k] + (max[k] - min[k]) * (n > 1 ? i / (n - 1) : 0.5));
    const seen = dirs.map((d) => {
      const h = first(at, d);
      if (!h) return { light: [0, 0, 0], open: 1 };
      const n = h.ground ? [0, 1, 0] : [0, 0, 0];
      if (!h.ground) n[h.axis] = -Math.sign(d[h.axis]);
      const p = d.map((v, i) => at[i] + v * h.t + n[i] * 0.02), albedo = h.ground ? ground : h.box.albedo ?? [0.5, 0.5, 0.5];
      const facing = Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]), lit = facing > 0 && !blocked(p) ? facing : 0;
      return { light: albedo.map((a, i) => a * (sunColour[i] * lit / Math.PI + sky[i] * 0.25 * (n[1] * 0.5 + 0.5))), open: 0 };
    });
    AXES.forEach((axis, face) => {
      const sum = [0, 0, 0, 0]; let weight = 0;
      dirs.forEach((d, i) => {
        const w = Math.max(0, d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]);
        if (!w) return;
        weight += w;
        for (let c = 0; c < 3; c++) sum[c] += seen[i].light[c] * w;
        sum[3] += seen[i].open * w;
      });
      const at4 = ((y * 6 + face) * nz + z) * nx * 4 + x * 4;
      for (let c = 0; c < 4; c++) data[at4 + c] = sum[c] / (weight || 1);
    });
  }
  return { grid, min, max, data };
}
/** Turns baked probes into shader light: `{ bounce, open }` at the shaded point. */
export function probeLight(baked) {
  const [nx, ny, nz] = baked.grid, half = new Uint16Array(baked.data.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(6e4, baked.data[i]));
  const map = new THREE.DataTexture(half, nx, nz * ny * 6, THREE.RGBAFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const low = uniform(new THREE.Vector3(...baked.min)), span = uniform(new THREE.Vector3(...baked.max).sub(new THREE.Vector3(...baked.min)));
  const at = clamp(positionWorld.add(normalWorld.mul(0.3)).sub(low).div(span), 0, 1);
  const u = at.x.mul(nx - 1).add(0.5).div(nx), row = at.z.mul(nz - 1).add(0.5);          // centres only: rows never mix
  const face = (index, level) => texture(map, vec2(u, row.add(float(level * 6).add(index).mul(nz)).div(nz * ny * 6))).level(0);
  const weight = normalWorld.mul(normalWorld), side = step(0, normalWorld);
  const atLevel = (l) => face(float(1).sub(side.x), l).mul(weight.x).add(face(float(3).sub(side.y), l).mul(weight.y)).add(face(float(5).sub(side.z), l).mul(weight.z));
  const light = (ny > 1 ? mix(atLevel(0), atLevel(ny - 1), at.y) : atLevel(0)).toVar();
  return { bounce: light.rgb, open: light.a, map, dispose: () => map.dispose() };
}
/** Probes written by scripts/blender_bake_pipeline.py have the same layout. */
export async function loadProbes(url) {
  const file = await (await fetch(url)).json();
  const [nx, ny, nz] = file.grid;
  if (!Array.isArray(file.data) || file.data.length !== nx * ny * nz * 24) throw new Error('This probe file has the wrong size.');
  return { grid: file.grid, min: file.min, max: file.max, data: Float32Array.from(file.data) };
}

/* ---------------------------------------------------------------- studio */

/** Soft room light, one shadowed key lamp and a faintly mirrored floor, for the lab and the workshop. */
export function studio(engine, scene, { span = 24, floor = 0x23262d, y = 0, mirror = true } = {}) {
  const maker = new THREE.PMREMGenerator(engine.renderer), room = new RoomEnvironment(), baked = maker.fromScene(room, 0.03);
  scene.environment = baked.texture; scene.environmentIntensity = 0.55; scene.background = new THREE.Color(0x15171c);
  const key = new THREE.DirectionalLight(0xfff1e0, 2.6), rim = new THREE.DirectionalLight(0x9fc4ff, 0.9), s = span * 0.62;
  key.position.set(span * 0.45, span * 0.9, span * 0.35); rim.position.set(-span * 0.5, span * 0.4, -span * 0.6);
  key.castShadow = true; key.shadow.mapSize.set(engine.tier.shadow, engine.tier.shadow); key.shadow.bias = -0.0002; key.shadow.normalBias = span * 0.0008; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.1, far: span * 3 });
  const glass = mirror ? planarReflection(scene, engine.tier, { y }) : null, m = new THREE.MeshStandardNodeMaterial({ color: floor, roughness: 0.42 });
  const away = positionWorld.xz.length().div(span * 2.2), fade = smoothstep(1, 0.25, away);
  m.colorNode = vec4(mix(vec3(0.0075, 0.0085, 0.0116), vec3(...new THREE.Color(floor).toArray()), fade), 1);
  if (glass) { const facing = cameraPosition.sub(positionWorld).normalize().y.saturate(); m.emissiveNode = glass.node.rgb.mul(pow(float(1).sub(facing), 3).mul(0.5).add(0.05)).mul(fade); }
  const plane = new THREE.Mesh(new THREE.CircleGeometry(span * 2.4, 64).rotateX(-Math.PI / 2), m); plane.position.y = y; plane.receiveShadow = true; plane.name = 'floor';
  scene.add(key, rim, plane);
  return { key, rim, plane, dispose() { glass?.dispose(); baked.dispose(); maker.dispose(); room.dispose?.(); key.shadow.dispose?.(); scene.environment = null; } };
}

/* ------------------------------------------------------------- the picture */

export class Pipeline {
  constructor(engine, onTrouble = () => {}) {
    this.engine = engine; this.onTrouble = onTrouble;
    this.post = null; this.owned = [];
    this.u = {
      sun: uniform(new THREE.Vector2(0.5, 0.8)), rays: uniform(0), exposure: uniform(1),
      focus: uniform(6), focal: uniform(6), bokeh: uniform(1.2), sharp: uniform(0.45), bloom: uniform(0.22), vignette: uniform(0.22),
    };
    this._v = new THREE.Vector3(); this._ahead = new THREE.Vector3(); this.resting = new RestingShadows();
  }
  /** Draw this scene from now on. */
  show(scene, camera, look = {}) {
    this.scene = scene; this.camera = camera; this.look = look; this.resting.reset();
    this.u.exposure.value = look.exposure ?? 1;
    this.u.bloom.value = look.bloom ?? 0.22;
    this.u.vignette.value = look.vignette ?? 0.22;
    this.build();
  }
  build() {
    this.release();
    const { scene, camera, u } = this, tier = this.engine.tier, keep = (n) => { this.owned.push(n); return n; };
    if (this.plain) return;
    try {
      const post = new THREE.PostProcessing(this.engine.renderer);
      post.outputColorTransform = false;
      let picture, viewZ;
      if (tier.ssgi) {
        // Cinema: one pass with everything the screen-space effects need, smoothed over time.
        const main = keep(pass(scene, camera, { samples: 0 }));
        main.setMRT(mrt({ output, diffuseColor, normal: directionToColor(normalView), velocity }));
        for (const name of ['diffuseColor', 'normal']) main.getTexture(name).type = THREE.UnsignedByteType;
        const beauty = main.getTextureNode('output'), depth = main.getTextureNode('depth'), packed = main.getTextureNode('normal');
        const normals = sample((at) => colorToDirection(packed.sample(at)));
        const light = keep(ssgi(beauty, depth, normals, camera));
        light.sliceCount.value = 2; light.stepCount.value = 8; light.giIntensity.value = 6; light.aoIntensity.value = 1.4;
        const lit = vec4(beauty.rgb.mul(light.a).add(main.getTextureNode('diffuseColor').rgb.mul(light.rgb)), beauty.a);
        picture = keep(traa(lit, depth, main.getTextureNode('velocity'), camera));
        viewZ = main.getViewZNode();
      } else {
        // Everything else: the scene is drawn once, into a half-float picture with 4x MSAA.
        // Never draw this scene with this camera again from inside that pass: the renderer keeps
        // one list for the pair, and the inner drawing would empty it while it is being read.
        const main = keep(pass(scene, camera, { samples: 4 }));
        picture = main.getTextureNode('output');
      }
      if (tier.dof && this.look.dof !== false && viewZ) picture = keep(dof(picture, viewZ, u.focus, u.focal, u.bokeh));
      let colour = vec4(picture).rgb;
      if (tier.rays || tier.bloom) {
        const source = keep(convertToTexture(picture));
        if (tier.rays) {
          const bright = source.rgb.mul(smoothstep(1.4, 3.5, luminance(source.rgb))).min(vec3(8));
          const shafts = radialBlur(vec4(bright, 1), { center: u.sun, count: 24, decay: float(0.93), weight: float(0.8), exposure: float(1) });
          colour = vec4(source).rgb.add(shafts.rgb.mul(u.rays));
        } else colour = vec4(source).rgb;
        if (tier.bloom) colour = colour.add(keep(bloom(source, 1, 0.55, 1.1)).rgb.mul(u.bloom));
      }
      const edge = smoothstep(0.35, 0.95, length(screenUV.sub(0.5)).mul(1.15));
      colour = colour.mul(u.exposure).mul(float(1).sub(edge.mul(u.vignette)));
      post.outputNode = tier.ssgi ? finish(vec4(colour, 1), u.sharp) : tone(vec4(colour, 1));
      this.post = post;
    } catch (error) { this.stepDown(error); }
  }
  stepDown(error) {
    console.warn('Picture effects stepped down:', error);
    const { name } = this.engine.tier;
    if (name === 'high') this.engine.setTier('mid');
    else if (name === 'mid') this.engine.setTier('low');
    else this.plain = true;
    this.onTrouble(error, this.plain ? 'plain' : this.engine.tier.name);
    this.build();
  }
  /** `sun` is the direction to the sun, or null indoors. */
  render({ sun = null, sunPower = 0, focus = 6 } = {}) {
    const { renderer } = this.engine, { camera, u } = this;
    if (!this.scene) return;
    u.focus.value = focus; u.focal.value = Math.max(1.5, focus * 0.9);
    let strength = 0;
    if (sun && sunPower > 0) {
      const p = this._v.copy(camera.position).addScaledVector(sun, 500).project(camera);
      const facing = camera.getWorldDirection(this._ahead).dot(sun);
      if (facing > 0) {
        u.sun.value.set(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
        strength = sunPower * THREE.MathUtils.smoothstep(facing, 0.35, 0.9) * 0.35;
      }
    }
    u.rays.value = strength; this.resting.update(this.scene, camera);
    if (!this.post) { renderer.render(this.scene, camera); return; }
    const { saveRendererState, restoreRendererState } = THREE.RendererUtils, { contextNode, transparent, opaque } = renderer, { overrideMaterial } = this.scene, { mask } = camera.layers;
    this.before = saveRendererState(renderer, this.before);
    try { this.post.render(); } catch (error) {
      // A drawing that stops half way leaves its own settings behind, and the simpler one would fail on them too.
      restoreRendererState(renderer, this.before); Object.assign(renderer, { contextNode, transparent, opaque }); this.scene.overrideMaterial = overrideMaterial; camera.layers.mask = mask;
      this.stepDown(error); renderer.render(this.scene, camera);
    }
  }
  release() {
    this.post?.dispose(); this.post = null;
    for (const n of this.owned) try { n.dispose?.(); } catch { /* already gone */ }
    this.owned = [];
  }
  dispose() { this.release(); this.resting.reset(); this.scene = this.camera = this.resting.camera = null; }
}
