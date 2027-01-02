// The real people of TechSparx: twelve photo-textured, rigged humans from Microsoft Rocketbox (MIT licence), made ready
// for the web by scripts/build_people_glb.py. No body, limb, head or hair here is made from shapes or maths.
//
//   cast.glb      a light version of everybody, loaded when the app opens: far away, in crowds, for picking and printing
//   <id>.glb      the full body with 26 face expressions, fetched the first time you are near that person
//   <id>_*.webp   their skin, clothes and hair
//
// Everyone moves with the same 15 joints. Avatars are stored with their arms held out, so BIND says, for each joint, how to
// bring its points to a limb that hangs straight down.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SKIN_GLSL, skinTable } from './surface-shaders.js';
import { bodyShadow } from './frame-loop.js';

// The new engine draws the same people with its own skin, hair and cloth.
const next = globalThis.window?.sparxNext ? await import('./src/engine/core/effects.js') : null;

const FOLDER = './models/humans/';
export const CAST = {
  ada: { name: 'Ada', tip: 'Grey T-shirt and jeans' },
  ben: { name: 'Ben', tip: 'Light blue shirt' },
  layla: { name: 'Layla', tip: 'White headscarf' },
  leo: { name: 'Leo', tip: 'Denim jacket' },
  nina: { name: 'Nina', tip: 'Purple top' },
  tariq: { name: 'Tariq', tip: 'Cap and blue hoodie' },
  max: { name: 'Max', tip: 'Red track jacket' },
  theo: { name: 'Theo', tip: 'Suit and tie' },
  sam: { name: 'Sam', tip: 'Builder with a hard hat' },
  joy: { name: 'Joy', tip: 'White coat, for a doctor or scientist' },
  kit: { name: 'Kit', tip: 'Boy in a blue jumper' },
  ella: { name: 'Ella', tip: 'Girl in a pink top' },
};
export const ADULTS = ['ada', 'ben', 'layla', 'leo', 'nina', 'tariq', 'max', 'theo'];
export const CHILDREN = ['kit', 'ella'];
const TALL = { tall: 1.06, petite: 0.93 };

/* ------------------------------------------------------------ who is who */

// People saved before the real cast arrived described themselves by clothes and hair. The same description always gives the same person.
export function castOf(p) {
  if (CAST[p?.kind]) return p.kind;
  const long = ['long', 'bun', 'ponytail', 'bob'].includes(p?.hair), dark = ['#3b2219', '#5f3424', '#8a5533'].includes(p?.skin), light = p?.skin === '#f0c8aa';
  if (p?.kind === 'worker') return 'sam';
  if (p?.kind === 'scientist' || p?.outfit === 'labcoat') return 'joy';
  if (p?.kind === 'child') return long ? 'ella' : 'kit';
  if (p?.kind === 'dress') return 'nina';
  if (p?.outfit === 'suit') return 'theo';
  if (long) return light ? 'ada' : dark ? 'nina' : 'layla';
  return dark ? (p?.outfit === 'hoodie' ? 'tariq' : 'leo') : p?.outfit === 'hoodie' ? 'tariq' : light ? 'ben' : 'max';
}
export const photoOf = (id) => `${FOLDER}${id}.webp`;

/* ------------------------------------------------------------- the light cast */

const loader = new GLTFLoader(), people = new Map();
let failure = null;
const plain = (a, turn = (x) => x) => { const k = a.itemSize, out = new Float32Array(a.count * k); for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) out[i * k + c] = turn(a.getComponent(i, c)); return new THREE.BufferAttribute(out, k); };
// the same numbers in a list of their own, not woven together with others
const loose = (a) => { const k = a.itemSize, from = a.data.array, out = new from.constructor(a.count * k); for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) out[i * k + c] = from[i * a.data.stride + a.offset + c]; return new THREE.BufferAttribute(out, k, a.normalized); };
const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
async function loadCast() {
  try {
    const gltf = await loader.loadAsync(`${FOLDER}cast.glb`), facts = gltf.scene.userData.people;
    for (const mesh of [...gltf.scene.children]) {
      const g = mesh.geometry, f = facts[mesh.name]; if (!f || !CAST[mesh.name]) continue;
      for (const [n, a] of Object.entries(g.attributes)) if (a.isInterleavedBufferAttribute) g.setAttribute(n, loose(a));
      g.setAttribute('color', plain(g.attributes.color, linear)); g.setAttribute('aMark', g.attributes._mark); g.deleteAttribute('_mark');
      if (next) next.plainShape(g);
      people.set(mesh.name, { id: mesh.name, facts: f, far: g, rest: f.rest, bind: f.bind.map((m) => new THREE.Matrix4().fromArray(m)), used: 0, full: null, looks: new Map() });
    }
    failure = null;
  } catch (e) { failure = e; console.warn('The people could not be loaded.', e); }
  return !failure;
}
await loadCast();                                             // everything else that needs people waits here; without them the app still opens
export const ready = () => people.size > 0;
export const again = () => (ready() ? Promise.resolve(true) : loadCast());
export function personOf(id) {
  const p = people.get(id) ?? people.get('ben') ?? people.values().next().value;
  if (!p) throw new Error('The people could not be loaded. Check your connection and try again.');
  return p;
}
export const sizeOf = (person) => (people.get(castOf(person))?.facts.size ?? 1) * (TALL[person?.build] ?? 1) * (person?.tall ?? 1);

/* ------------------------------------------------------- a still pose, worked out here */

export const JOINTS = ['pelvis', 'chest', 'uaR', 'faR', 'haR', 'uaL', 'faL', 'haL', 'thR', 'shR', 'ftR', 'thL', 'shL', 'ftL', 'head'];
export const PARENTS = [null, null, 1, 2, 3, 1, 5, 6, 0, 8, 9, 0, 11, 12, 1];
const DOWN = new THREE.Vector3(0, -1, 0), one = new THREE.Vector3(1, 1, 1);

// Where each joint is, and which way it points, for a rig (people.js).
export function poseOf(rig, rest) {
  const at = rest.map(() => new THREE.Vector3()), turn = rest.map(() => new THREE.Quaternion()), hip = new THREE.Vector3().fromArray(rest[0]), e = new THREE.Euler(0, 0, 0, 'YXZ');
  at[0].copy(hip); at[1].copy(hip);
  turn[1].setFromEuler(e.set(rig.spine[0], rig.spine[1], rig.spine[2]));
  turn[14].copy(turn[1]).multiply(new THREE.Quaternion().setFromEuler(e.set(rig.head[0], rig.head[1], 0)));
  at[14].fromArray(rest[14]).sub(hip).applyQuaternion(turn[1]).add(hip);
  for (const [side, arm, leg, a, l] of [[1, rig.armR, rig.legR, 2, 8], [-1, rig.armL, rig.legL, 5, 11]]) for (const [dirs, k, body] of [[arm, a, 1], [leg, l, 0]]) {
    const up = new THREE.Vector3(dirs[0][0] * side, dirs[0][1], dirs[0][2]).normalize(), low = new THREE.Vector3(dirs[1][0] * side, dirs[1][1], dirs[1][2]).normalize();
    turn[k].setFromUnitVectors(DOWN, up); turn[k + 1].setFromUnitVectors(up, low).multiply(turn[k]);
    if (body) { turn[k].premultiply(turn[1]); turn[k + 1].premultiply(turn[1]); turn[k + 2].copy(turn[k + 1]); }
    at[k].fromArray(rest[k]).sub(hip).applyQuaternion(turn[body]).add(hip);
    for (const j of [k + 1, k + 2]) at[j].fromArray(rest[j]).sub(new THREE.Vector3().fromArray(rest[j - 1])).applyQuaternion(turn[j - 1]).add(at[j - 1]);
  }
  return at.map((p, i) => new THREE.Matrix4().compose(p, turn[i], one));
}
// The light body bent into a pose, as one ordinary shape with painted points: what is picked, cut, exported and printed.
export function stillShape(person, rig) {
  const who = personOf(castOf(person)), g = who.far, mats = poseOf(rig, who.rest).map((m, i) => m.multiply(who.bind[i]).elements), P = g.attributes.position, N = g.attributes.normal, S = g.attributes.skinIndex, W = g.attributes.skinWeight;
  const n = P.count, p = new Float32Array(n * 3), q = new Float32Array(n * 3), k = sizeOf(person);
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = N.getX(i), b = N.getY(i), c = N.getZ(i); let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
    for (let j = 0; j < 4; j++) {
      const w = W.getComponent(i, j); if (!w) continue;
      const m = mats[S.getComponent(i, j)];
      px += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); py += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); pz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
      nx += w * (m[0] * a + m[4] * b + m[8] * c); ny += w * (m[1] * a + m[5] * b + m[9] * c); nz += w * (m[2] * a + m[6] * b + m[10] * c);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    p[i * 3] = px * k; p[i * 3 + 1] = py * k; p[i * 3 + 2] = pz * k; q[i * 3] = nx / l; q[i * 3 + 1] = ny / l; q[i * 3 + 2] = nz / l;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(q, 3));
  const color = g.attributes.color.clone();
  if (person.paint) { const c = new THREE.Color(person.paint); for (let i = 0; i < n; i++) c.toArray(color.array, i * 3); }
  out.setAttribute('color', color); out.setIndex(g.index.clone());
  return out;
}

/* ---------------------------------------------------------- skin, cloth and hair */

// A tile of pores, as slopes that tilt the light: many small pits joined by fine creases.
let pores = null;
function poreTile() {
  if (pores) return pores;
  const S = 512, h = new Float32Array(S * S); let seed = 77; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 5200; k++) {
    const cx = rnd() * S, cy = rnd() * S, r = 2 + rnd() * 2.6, d = 0.4 + rnd() * 0.6, R = Math.ceil(r * 1.7);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const q = Math.hypot(x, y) / r; if (q < 1.7) h[((cy + y + S) & (S - 1)) * S + ((cx + x + S) & (S - 1))] -= d * Math.exp(-q * q * 1.6); }
  }
  const data = new Uint8Array(S * S * 4), at = (x, y) => h[((y + S) & (S - 1)) * S + ((x + S) & (S - 1))];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4; data[o] = 127.5 + 110 * Math.max(-1, Math.min(1, at(x - 1, y) - at(x + 1, y))); data[o + 1] = 127.5 + 110 * Math.max(-1, Math.min(1, at(x, y - 1) - at(x, y + 1))); data[o + 2] = 127.5 + 60 * Math.max(-1, Math.min(1, h[y * S + x] + 0.6)); data[o + 3] = 255; }
  pores = new THREE.DataTexture(data, S, S); pores.wrapS = pores.wrapT = THREE.RepeatWrapping; pores.minFilter = THREE.LinearMipmapLinearFilter; pores.magFilter = THREE.LinearFilter; pores.generateMipmaps = true; pores.anisotropy = 4; pores.needsUpdate = true;
  return pores;
}

// What the sliders under Face and Skin change on everybody at once: light under the skin, pores, folds and the spark in the eyes.
export const skinTune = { warm: { value: 0.8 }, pores: { value: 0.5 }, spark: { value: 1 }, folds: new THREE.Vector2(1, 1) };
// aMark: x skin, y eye, z hair. Skin lets light in, has pores and a soft oily shine; eyes are wet; the rest is cloth.
function dress(m, near) {
  m.userData.person = true;
  m.onBeforeCompile = (s) => {
    s.uniforms.uSkin = { value: skinTable() }; s.uniforms.uWarm = skinTune.warm; s.uniforms.uDeep = skinTune.pores; s.uniforms.uSpark = skinTune.spark; if (near) s.uniforms.uPores = { value: poreTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aMark; varying vec4 vMark;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vMark; uniform sampler2D uSkin; uniform float uWarm, uDeep, uSpark; ${near ? 'uniform sampler2D uPores;' : ''}`)
      .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${SKIN_GLSL}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.52, vMark.x), 0.08, vMark.y); roughnessFactor = mix(roughnessFactor, 0.46, vMark.z);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #if ${near ? 1 : 0} && defined( USE_NORMALMAP_TANGENTSPACE )
      if (vMark.x > 0.02) {
        vec2 poreAt = vNormalMapUv * 22.0; float seen = 1.0 - smoothstep(0.25, 0.9, max(length(dFdx(poreAt)), length(dFdy(poreAt))) * 34.0);
        vec3 pore = texture2D(uPores, poreAt).xyz - 0.5; normal = normalize(normal + (tbn[0] * pore.x + tbn[1] * pore.y) * uDeep * seen * vMark.x); roughnessFactor += pore.z * 0.2 * seen * vMark.x;
      }
      #endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
      material.clearcoat *= vMark.y;
      #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (vMark.x > 0.02) {
        reflectedLight.directDiffuse += skinGlow(normal, geometryViewDir, nonPerturbedNormal, vViewPosition) * diffuseColor.rgb * uWarm * vMark.x;
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.04, 0.99, 0.96), vMark.x);
      }
      // the photographer's lamp, caught in the wet of the eye
      if (vMark.y > 0.02) reflectedLight.directSpecular += vec3(1.0, 0.98, 0.95) * 5.0 * uSpark * vMark.y * pow(max(dot(reflect(-geometryViewDir, normal), normalize(vec3(-0.34, 0.5, 0.8))), 0.0), 260.0);`);
  };
  m.customProgramCacheKey = () => `person${near ? 1 : 0}`;
  m.envMapIntensity = globalThis.window?.TechSparxEngine?.ENV_INTENSITY ?? 1.25;
  return m;
}
const pictures = new THREE.TextureLoader();
function picture(id, name, color, tiles = false) {
  const t = pictures.load(`${FOLDER}${id}_${name}.webp`); t.flipY = false; t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace; if (tiles) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const loadPicture = async (id, name, color) => { const t = await pictures.loadAsync(`${FOLDER}${id}_${name}.webp`); t.flipY = false; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t; };

// One sheet for the light body: clothes, face and hair side by side.
export function farLook(id, paint = null) {
  const who = personOf(id), key = `far${paint ?? ''}`; if (who.looks.has(key)) return who.looks.get(key);
  who.sheet ??= picture(who.id, 'far', true);
  const m = next ? next.personLook({ map: who.sheet, paint, cut: paint ? 0 : 0.42, tune: skinTune }) : dress(new THREE.MeshPhysicalMaterial(paint ? { color: paint, roughness: 0.7 } : { map: who.sheet, alphaTest: 0.42, roughness: 0.84, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }), false);
  who.looks.set(key, m);
  return m;
}
export const farSheet = (id) => { const who = personOf(id); return (who.sheet ??= picture(who.id, 'far', true)); };
export const farDepth = (id) => { const who = personOf(id); return (who.depth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: farSheet(id), alphaTest: 0.42 })); };

// The full body. `hold` keeps it on the graphics card; when the last holder lets go it is given back after a while.
export function fullBody(id) {
  const who = personOf(id);
  return (who.full ??= (async () => {
    const { slots, extra } = who.facts, [gltf, ...maps] = await Promise.all([loader.loadAsync(`${FOLDER}${who.id}.glb`), ...slots.flatMap((s) => [loadPicture(who.id, s, true), s === 'extra' && extra === 'hair' ? null : loadPicture(who.id, `${s}_n`, false)])]);
    const parts = slots.map((name, i) => {
      const mesh = gltf.scene.getObjectByName(name), g = mesh.geometry; g.setAttribute('aMark', g.attributes._mark); g.deleteAttribute('_mark'); g.deleteAttribute('color'); if (next) next.plainShape(g);
      return { name, geometry: g, map: maps[i * 2], normalMap: maps[i * 2 + 1], names: mesh.userData.targetNames ?? [], scales: mesh.userData.scales ?? [], hair: name === 'extra' && extra === 'hair' };
    });
    return { parts, looks: new Map() };
  })().catch((e) => { who.full = null; throw e; }));
}
export function nearLook(full, part, paint = null) {
  const key = `${part.name}${paint ?? ''}`; if (full.looks.has(key)) return full.looks.get(key);
  if (next) { const look = next.personLook({ map: part.map, normal: part.normalMap ?? null, paint, hair: part.hair, tune: skinTune, size: part.name === 'head' ? skinTune.folds : null }); if (part.name === 'extra') look.side = THREE.DoubleSide; full.looks.set(key, look); return look; }
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.84, normalMap: part.normalMap ?? null });
  if (paint) m.color.set(paint); else m.map = part.map;
  if (part.name === 'head') { m.clearcoat = 1; m.clearcoatRoughness = 0.03; m.normalScale = skinTune.folds; }
  if (part.hair) { m.alphaMap = null; m.map = part.map; m.alphaHash = true; m.side = THREE.DoubleSide; m.shadowSide = THREE.FrontSide; m.forceSinglePass = true; }
  if (part.name === 'extra' && !part.hair) m.side = THREE.DoubleSide;
  dress(m, true); full.looks.set(key, m);
  if (part.hair) full.hairDepth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: part.map, alphaTest: 0.5 });
  return m;
}
export const shadowOf = (full, part) => (part.hair ? full.hairDepth : bodyShadow);
export function hold(id) { const who = personOf(id); who.used++; clearTimeout(who.leaving); }
export function letGo(id) {
  const who = people.get(id); if (!who || --who.used > 0) return;
  who.used = 0; clearTimeout(who.leaving);
  who.leaving = setTimeout(async () => {
    if (who.used || !who.full) return;
    const full = await who.full.catch(() => null); if (who.used || !full) return;
    who.full = null;
    for (const p of full.parts) { p.geometry.dispose(); p.map?.dispose(); p.normalMap?.dispose(); }
    for (const m of full.looks.values()) m.dispose();
    full.hairDepth?.dispose();
  }, 30000);
}
