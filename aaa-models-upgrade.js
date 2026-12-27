// Model Studio: every library model that is not a building gets studio-grade surfaces.
//   Part-aware shading   baked models are one mesh, so each surface is told apart by its colour: tyres and
//                        rubber, tinted glass, headlights, brushed chassis, car paint, fabric, leaf, bark, LEDs.
//                        Chalky pastels are deepened into richer pigment with the same hue.
//   Surface relief       cached 256 x 256 procedural height textures (weave, brushed, organic, fine), crevice
//                        darkening in folds, soft cushion puffing, and a gentle wind sway on trees and plants.
//   Library thumbnails   one shared studio sky (PMREM, built once, on the first card), ACES tone mapping and
//                        key + rim lights, so the cards look like studio renders. Cards render lazily as before.
//   Hero models          flagship items (cars, chairs, lamps, radios, bottles) swap in a real high-poly CC0 model
//                        when online, and fall back to the built-in model when offline or slow.
// Buildings (userData.isArchUpgraded, see architecture-ultra.js) are never touched here.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const LOG = '[TechSparx Model-Studio]';
const HERO_STORE = 'techsparx.hero';
const BUILDING = /house|building|tower|cabin|castle|shop|structure|cottage|church|barracks|tavern|market|home|hut|barn|garage|mill|store/i;
const CATS = [
  [1, 'vehicle', /\b(cars?|trucks?|bus|van|taxi|jeep|bikes?|scooter|planes?|jets?|aircraft|helicopter|heli|rockets?|shuttle|ships?|boats?|rover|robots?|tank|drone|ufo|train|tractor|lander|satellite|spacecraft|vehicle|ambulance|racer|sedan|hatchback|supercar|coupe|suv|pickup|van|bus|motorcycle|bicycle|rotor|drone)\b|truck|robot/i],
  [4, 'nature', /tree|bush|plant|flower|cactus|leaf|grass|palm|pine|\blog\b|stump|\brocks?\b|stone|boulder|crystal|\bgem|mountain|cliff|terrain|hill|mushroom|vine|pumpkin|hay\b|fern|moss|sapling|shrub|hedge/i],
  [2, 'soft', /sofa|couch|armchair|\bbed\b|bed |pillow|cushion|mattress|ottoman|beanbag|\brug|curtain|blanket|chair|stool|bench|table|desk|shelf|shelves|cabinet|bookcase|wardrobe|dresser|lamp|sectional/i],
  [3, 'tech', /phone|laptop|computer|monitor|screen|\btv\b|television|keyboard|mouse|console|gadget|battery|circuit|chip|servo|motor|gear|bolt|\bnut\b|screw|washer|bracket|enclosure|speaker|camera|clock|radio|oven|fridge|stove|toaster|server|rack|bearing|valve|pipe|hardware|mecanum|wheel|actuator|helical|spur|bevel|planetary|nut|bracket|pulley|enclosure|circuit|flange|spring|hinge|rivet|bushing|pulley|sprocket/i],
];
const catOf = (text) => CATS.find(([, , re]) => re.test(text)) ?? [0, 'prop'];
const PUFF = /pillow|cushion|couch|sofa|armchair|mattress|ottoman|beanbag|\bbed\b/i;
const WIND = /tree|bush|plant|flower|grass|palm|pine|fern|shrub|hedge|vine|sapling/i;
const clock = { uAqTime: { value: 0 } };            // one time value shared by every swaying plant

/* ----------------------------------------------------- cached surface textures */

const textures = {};
function texture(kind) {
  if (textures[kind]) return textures[kind];
  const S = 256, data = new Uint8Array(S * S * 4);
  let seed = kind.length * 977 + 13;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grid = (n) => Float32Array.from({ length: n * n }, rnd);
  const g16 = grid(16), g32 = grid(32), rows = grid(S).slice(0, S);
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (g, n, x, y) => {                                         // value noise that tiles
    const fx = (x / S) * n, fy = (y / S) * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fade(fx - x0), ty = fade(fy - y0);
    const at = (i, j) => g[(j % n) * n + (i % n)];
    return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n1 = noise(g16, 16, x, y), n2 = noise(g32, 32, x, y);
      let h;
      if (kind === 'weave') h = 0.5 + 0.28 * Math.sin((x * Math.PI) / 4) * Math.sin((y * Math.PI) / 4) + (n2 - 0.5) * 0.25;        // woven linen
      else if (kind === 'brushed') h = 0.5 + (rows[y] - 0.5) * 0.55 + (n1 - 0.5) * 0.2;                                          // long scratches
      else if (kind === 'organic') h = 0.55 * n1 + 0.3 * n2 + 0.15 * Math.sin((x * Math.PI) / 16 + n1 * 7);                     // bark, rock and leaf
      else h = 0.5 + (rnd() - 0.5) * 0.5;                                                                                        // fine orange-peel grain
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, h * 255));
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return (textures[kind] = t);
}
const TEXTURE_OF = { 1: 'fine', 2: 'weave', 3: 'brushed', 4: 'organic', 0: 'fine' };
const BUMP_OF = { 1: 0.4, 2: 1.1, 3: 0.7, 4: 1.6, 0: 0.4 };

/* ------------------------------------------------------------- the shader layer */

const FRAGMENT_HEAD = `
uniform int uAqCat; varying vec3 vAqPos;
float aqHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aqHue(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), d = mx - min(c.r, min(c.g, c.b));
  if (d < 1e-4) return 0.0;
  float h = mx == c.r ? mod((c.g - c.b) / d, 6.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  return h / 6.0;
}`;
// Which kind of surface is this? Told apart by colour, because a baked model is a single mesh.
const SURFACES = `
vec3 aqG = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(0.4545));
float aqMx = max(aqG.r, max(aqG.g, aqG.b)), aqMn = min(aqG.r, min(aqG.g, aqG.b));
float aqS = aqMx > 0.001 ? (aqMx - aqMn) / aqMx : 0.0, aqHu = aqHue(aqG);
bool aqVeh = uAqCat == 1, aqSoft = uAqCat == 2, aqTech = uAqCat == 3, aqNat = uAqCat == 4;
float aqRubber = (aqMx < 0.22 && aqS < 0.45 && (aqVeh || aqTech)) ? 1.0 : 0.0;
float aqGlass = (aqHu > 0.5 && aqHu < 0.7 && aqS > 0.2 && aqMx < 0.9 && (aqVeh || aqTech)) ? 1.0 : 0.0;
float aqLamp = (aqVeh && aqMx > 0.8 && aqS > 0.3 && (aqHu < 0.17 || aqHu > 0.95)) ? 1.0 : 0.0;
float aqLed = (aqTech && aqMx > 0.8 && aqS > 0.6 && ((aqHu > 0.25 && aqHu < 0.42) || aqHu < 0.03)) ? 1.0 : 0.0;
float aqMetal = (aqS < 0.16 && aqMx >= 0.22 && (aqMx < 0.78 || aqTech) && (aqVeh || aqTech)) ? 1.0 : 0.0;
float aqPaint = (aqVeh && aqRubber + aqGlass + aqLamp + aqMetal < 0.5) ? 1.0 : 0.0;
float aqLeaf = (aqNat && aqHu > 0.17 && aqHu < 0.48 && aqS > 0.25) ? 1.0 : 0.0;
// chalky pastel = bright and only part-saturated: push it toward rich pigment, keeping the hue
float aqPastel = smoothstep(0.7, 0.88, aqMx) * smoothstep(0.1, 0.3, aqS) * (1.0 - smoothstep(0.6, 0.9, aqS)) * (1.0 - aqLamp) * (1.0 - aqGlass);
float aqL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb = max(mix(vec3(aqL), diffuseColor.rgb, 1.0 + 0.55 * aqPastel) * (1.0 - 0.22 * aqPastel), vec3(0.0));
diffuseColor.rgb *= 1.0 - 0.45 * aqGlass;
if (aqLeaf > 0.5) diffuseColor.rgb *= 0.86 + 0.28 * aqHash(floor(vAqPos.xz * 4.0) + floor(vAqPos.y * 3.0));
#ifndef FLAT_SHADED
float aqCav = clamp(length(fwidth(vNormal)) * 5.0, 0.0, 1.0);                       // darker in folds and creases
diffuseColor.rgb *= 1.0 - ((aqSoft || aqNat) ? 0.3 : 0.15) * aqCav;
#endif`;

// Adds the layer to any physical material (the app's own, or a thumbnail's), chained after whatever it already does.
function enhance(mat, cat, { textures: useTextures = false, wind = 0, ymin = 0, yh = 1 } = {}) {
  if (mat.userData.aq !== undefined) return mat;
  mat.userData.aq = cat;
  if (cat === 1) { mat.clearcoat = 1; mat.clearcoatRoughness = 0.05; } else if (cat === 3) mat.clearcoat = Math.max(mat.clearcoat, 0.3);
  if (cat === 2) mat.sheen = Math.max(mat.sheen, 0.85);
  if (cat === 4) { mat.sheen = Math.max(mat.sheen, 0.6); mat.sheenColor?.setRGB(0.55, 0.8, 0.35); }
  if (useTextures && !mat.bumpMap) { mat.bumpMap = texture(TEXTURE_OF[cat]); mat.bumpScale = BUMP_OF[cat]; }
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    before?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, clock, mat.userData.aqPaint ??= { uAqMetal: { value: 0.85 }, uAqRough: { value: 0.26 } }, { uAqCat: { value: cat }, uAqWind: { value: wind }, uAqYmin: { value: ymin }, uAqYh: { value: yh } });
    shader.vertexShader = `uniform float uAqTime, uAqWind, uAqYmin, uAqYh; varying vec3 vAqPos;\n${shader.vertexShader}`.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      vAqPos = position;
      float aqH = clamp((position.y - uAqYmin) / max(uAqYh, 0.001), 0.0, 1.0); aqH *= aqH;
      transformed.x += sin(uAqTime * 1.7 + position.y * 1.3 + position.z * 0.9) * uAqWind * aqH;
      transformed.z += cos(uAqTime * 1.3 + position.y * 1.1 + position.x * 0.8) * uAqWind * 0.6 * aqH;`);
    shader.fragmentShader = `uniform float uAqMetal, uAqRough;\n${FRAGMENT_HEAD}\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACES}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (aqRubber > 0.5) roughnessFactor = 0.95;
        else if (aqGlass > 0.5) roughnessFactor = 0.04;
        else if (aqMetal > 0.5) roughnessFactor = clamp(0.32 + (aqHash(vec2(floor(vAqPos.y * 260.0), floor(vAqPos.x * 5.0))) - 0.5) * 0.2, 0.1, 0.6);
        else if (aqPaint > 0.5) roughnessFactor = uAqRough;
        else if (aqLeaf > 0.5) roughnessFactor = 0.55;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (aqRubber + aqGlass + aqLeaf > 0.5) metalnessFactor = 0.0;
        else if (aqMetal > 0.5) metalnessFactor = 0.9;
        else if (aqPaint > 0.5) metalnessFactor = uAqMetal;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (aqLamp * 2.2 + aqLed * 3.0 + aqLeaf * 0.1);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
        if (aqPaint + aqGlass > 0.5) { material.clearcoat = 1.0; material.clearcoatRoughness = 0.05; }
        else if (aqRubber > 0.5) material.clearcoat = 0.0;
        #endif`);
  };
  mat.needsUpdate = true;
  return mat;
}

/* ---------------------------------------------------------------- the world */

// Box-projected texture coordinates, for the height textures.
function project(g) {
  if (g.attributes.uv || g.index || !g.attributes.normal) return;
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u * 1.6; uv[i * 2 + 1] = v * 1.6;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Cushions swell outward, most in the middle of each face. It depends only on position, so no seams open up.
function puff(g) {
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3()), s = g.boundingBox.getSize(new THREE.Vector3()), p = g.attributes.position, v = new THREE.Vector3();
  const reach = Math.min(s.x, s.y, s.z) * 0.035;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(c);
    const u = (v.x / (s.x / 2 || 1)) ** 2, w = (v.y / (s.y / 2 || 1)) ** 2, z = (v.z / (s.z / 2 || 1)) ** 2;
    const bulge = Math.max(0, 1 - Math.max(u, w, z)) * (0.8 + 0.2 * Math.sin(v.x * 9 + v.z * 7));
    v.normalize().multiplyScalar(reach * bulge);
    p.setXYZ(i, p.getX(i) + v.x, p.getY(i) + v.y, p.getZ(i) + v.z);
  }
  p.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

const logged = new WeakSet();
function upgrade(o) {
  const u = o.userData, m = o.material;
  if (!u.aaa || u.living || u.isArchUpgraded || u.archBuilding || u.person || u.hole || u.part || !m?.isMeshPhysicalMaterial || m.userData.arch || m.userData.aq !== undefined) return;
  if (BUILDING.test(u.name ?? '')) return;
  const [cat, label] = catOf(u.name ?? '');
  const g = o.geometry;
  if (cat === 2 && PUFF.test(u.name) && !u.aaaPuffed) { puff(g); u.aaaPuffed = true; }
  project(g);
  g.boundingBox ?? g.computeBoundingBox();
  const yh = g.boundingBox.max.y - g.boundingBox.min.y;
  enhance(m, cat, { textures: !!g.attributes.uv, wind: cat === 4 && WIND.test(u.name) ? 0.025 * yh : 0, ymin: g.boundingBox.min.y, yh });
  o.receiveShadow = true;
  if ((u.opacity ?? 1) > 0.6) o.castShadow = true;
  if (!logged.has(o)) { logged.add(o); console.log(`${LOG} Upgraded ${u.name} (${label})`); }
}

/* ------------------------------------------------------------- the thumbnails */

let thumb = null;
function studioThumbs(renderer, scene) { thumb = { renderer, scene, ready: false }; }

// Built once, on the first card that needs it: ACES, one shared studio sky, a warm key and a cool rim.
function ensureStudio() {
  if (!thumb || thumb.ready) return;
  thumb.ready = true;
  const { renderer, scene } = thumb;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.traverse((l) => {
    if (l.isHemisphereLight) l.intensity = 0.55;
    if (l.isDirectionalLight) { l.intensity = 2.6; l.color.set(0xfff1e0); }
  });
  const rim = new THREE.DirectionalLight(0xa9c8ff, 1.5);
  rim.position.set(-4, 3, -5);
  scene.add(rim);
}

const thumbMaterials = new WeakMap();
// Called for each card just before it is drawn. `object` is a clone, so swapping its materials leaves the model cache alone.
function prepareThumb(object, url, isBuilding = false) {
  ensureStudio();
  const text = decodeURIComponent(String(url).split('/').pop()).replace(/[_-]+/g, ' ');
  if (isBuilding || BUILDING.test(text)) return;
  const [cat] = catOf(text);
  object.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || !o.material) return;
    const key = o.material;
    if (!thumbMaterials.has(key)) {
      let p = key;
      if (!key.isMeshPhysicalMaterial) { p = new THREE.MeshPhysicalMaterial(); THREE.MeshStandardMaterial.prototype.copy.call(p, key); p.defines = { STANDARD: '', PHYSICAL: '' }; }
      else p = key.clone();
      thumbMaterials.set(key, enhance(p, cat));
    }
    o.material = thumbMaterials.get(key);
  });
}

/* ----------------------------------------------------------------- hero models */

// Real sculpted CC0 models (verified CC0 1.0), pinned to one release so they never change under us.
const HERO_BASE = 'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@6927e3f720516e33929f0361d564a2c075f4b3d2/Models/';
// Cars are not in this list: one stand-in made every sedan, taxi and police car come out as the same car.
const HERO = [
  [/chair|armchair/i, 'SheenChair'], [/lamp|lantern/i, 'Lantern'],
  [/radio|boombox|stereo|speaker/i, 'BoomBox'], [/bottle|flask/i, 'WaterBottle'],
];
const heroOn = () => { try { return localStorage.getItem(HERO_STORE) !== 'off'; } catch { return true; } };
// The address of a high-poly model for this library name, or null (offline, switched off, or no match).
function heroUrl(name) {
  if (!heroOn() || !navigator.onLine || BUILDING.test(name)) return null;
  const hit = HERO.find(([re]) => re.test(name));
  return hit ? `${HERO_BASE}${hit[1]}/glTF-Binary/${hit[1]}.glb` : null;
}

function init(app) {
  app.frameHooks.push((dt) => {
    clock.uAqTime.value += dt;
    for (const o of app.world.children) if (o.userData.aaa) upgrade(o);
  });
  app.commands ??= [];
  app.commands.push({ name: 'High-poly CC0 models on/off', run: () => {
    const next = heroOn() ? 'off' : 'on';
    try { localStorage.setItem(HERO_STORE, next); } catch { /* private mode */ }
    app.toast?.(`High-poly CC0 models ${next}`);
  } });
}

window.TechSparxModels = { init, project, upgrade, studioThumbs, prepareThumb, heroUrl, heroCredit: 'CC0 public-domain model' };
