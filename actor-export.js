// Turns the person in the Scanned Face studio into a plain .glb or .fbx: ordinary materials, real pictures, every
// expression as a slider (blend shape) and the take on the timeline as an animation. The shaders themselves cannot
// travel in a file, so pores, sweat, blush and scattered light stay in TechSparx.

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { clone as cloneTree } from 'three/addons/utils/SkeletonUtils.js';
import { writeFBX } from './fbx-writer.js';
import { picturesOf } from './human-import.js';

/* ------------------------------------------------------------------- pictures */

// A picture that is packed on the graphics card, drawn once and read back.
function unpack(texture, renderer) {
  const { width, height } = texture.image, target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }), was = renderer.getRenderTarget();
  const material = new THREE.ShaderMaterial({ uniforms: { t: { value: texture } }, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `uniform sampler2D t; varying vec2 vAt; void main() { gl_FragColor = ${texture.colorSpace === THREE.SRGBColorSpace ? 'sRGBTransferOETF( texture2D( t, vAt ) )' : 'texture2D( t, vAt )'}; }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), data = new Uint8Array(width * height * 4); quad.frustumCulled = false;
  try { renderer.setRenderTarget(target); renderer.render(quad, new THREE.Camera()); renderer.readRenderTargetPixels(target, 0, 0, width, height, data); } finally { renderer.setRenderTarget(was); target.dispose(); material.dispose(); quad.geometry.dispose(); }
  const canvas = Object.assign(document.createElement('canvas'), { width, height }); canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer), width, height), 0, 0);
  const out = new THREE.CanvasTexture(canvas); Object.assign(out, { name: texture.name, colorSpace: texture.colorSpace, wrapS: texture.wrapS, wrapT: texture.wrapT, flipY: false, channel: texture.channel });
  return out;
}
const pngOf = (texture) => new Promise((yes, no) => {
  const { image } = texture, canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }); canvas.getContext('2d').drawImage(image, 0, 0);
  canvas.toBlob(async (b) => (b ? yes(new Uint8Array(await b.arrayBuffer())) : no(new Error('A picture could not be saved.'))), 'image/png');
});
function lashPicture() {                                          // the hairs that lashShader() cuts out, drawn once
  const canvas = Object.assign(document.createElement('canvas'), { width: 4096, height: 256 }), x = canvas.getContext('2d'); let seed = 7; const luck = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.fillStyle = '#0c0806';
  for (let i = 0; i < 12 * 24; i++) { const w = 4096 / 288, a = (i + 0.5) * w, b = a + (luck() - 0.5) * 0.45 * w, tall = 256 * (0.62 + 0.38 * luck()); x.beginPath(); x.moveTo(a - w * 0.24, 0); x.lineTo(a + w * 0.24, 0); x.lineTo(b, tall); x.fill(); }
  const t = new THREE.CanvasTexture(canvas); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.name = 'lashes'; return t;
}

/* ---------------------------------------------------------------- plain shapes */

// Part of a packed mesh as plain numbers in metres. The chosen face shape becomes the resting face.
export function plainShape(mesh, { triangles, middle = null, weights = {}, expressions = [] }) {
  const g = mesh.geometry, scale = mesh.scale.x, used = [], place = new Map(), index = new Uint32Array(triangles.length);
  triangles.forEach((v, i) => { if (!place.has(v)) { place.set(v, used.length); used.push(v); } index[i] = place.get(v); });
  const n = used.length, position = new Float32Array(n * 3), normal = new Float32Array(n * 3), book = mesh.morphTargetDictionary ?? {}, dp = g.morphAttributes.position ?? [], dn = g.morphAttributes.normal ?? [], own = Object.entries(weights).filter(([k, w]) => w && book[k] !== undefined);
  for (let i = 0; i < n; i++) {
    const v = used[i]; let long = 0;
    for (let k = 0; k < 3; k++) {
      let p = g.attributes.position.getComponent(v, k), d = g.attributes.normal.getComponent(v, k);
      for (const [name, w] of own) { p += w * dp[book[name]].getComponent(v, k); d += w * (dn[book[name]]?.getComponent(v, k) ?? 0); }
      position[i * 3 + k] = p * scale - (middle ? middle.getComponent(k) : 0); normal[i * 3 + k] = d; long += d * d;
    }
    long = Math.sqrt(long) || 1; for (let k = 0; k < 3; k++) normal[i * 3 + k] /= long;
  }
  const out = new THREE.BufferGeometry(); out.setIndex(new THREE.BufferAttribute(index, 1)); out.setAttribute('position', new THREE.BufferAttribute(position, 3)); out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (g.attributes.uv) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = g.attributes.uv.getX(used[i]); uv[i * 2 + 1] = g.attributes.uv.getY(used[i]); } out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  if (mesh.material.vertexColors) { const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = g.attributes.color.getComponent(used[i], k); out.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  const names = [], pos = [], nor = [];
  for (const name of expressions) {
    const at = book[name]; if (at === undefined) continue; const a = new Float32Array(n * 3), b = new Float32Array(n * 3); let most = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { a[i * 3 + k] = dp[at].getComponent(used[i], k) * scale; most = Math.max(most, Math.abs(a[i * 3 + k])); if (dn[at]) b[i * 3 + k] = dn[at].getComponent(used[i], k); }
    if (most > 1e-6) { names.push(name); pos.push(new THREE.BufferAttribute(a, 3)); nor.push(new THREE.BufferAttribute(b, 3)); }
  }
  if (names.length) { out.morphTargetsRelative = true; out.morphAttributes.position = pos; out.morphAttributes.normal = nor; }
  return { geometry: out, names };
}

function scanned(actor, open) {
  const { meshes, facts, rig } = actor, root = new THREE.Group(), weights = Object.fromEntries(actor.shapes.map((n) => [`shape_${n}`, rig.get(`shape_${n}`)])); root.name = 'ScannedFace';
  const list = (mesh) => Array.from(mesh.geometry.index.array.subarray(mesh.userData.ranges[0][0], mesh.userData.ranges[0][0] + mesh.userData.ranges[0][1]));
  const put = (name, mesh, material, { triangles = list(mesh), middle = null, side = null } = {}) => {
    const { geometry, names } = plainShape(mesh, { triangles, middle, weights, expressions: actor.expressions }), out = new THREE.Mesh(geometry, material); out.name = material.name = name;
    if (names.length) { out.morphTargetDictionary = Object.fromEntries(names.map((k, i) => [k, i])); out.morphTargetInfluences = names.map((k) => rig.get(k)); }
    if (middle) out.position.copy(middle); if (side !== null) out.userData.eye = side; root.add(out);
  };
  const std = (more) => new THREE.MeshStandardMaterial({ metalness: 0, ...more }), skin = meshes.Skin.material, orm = open(skin.aoMap);
  put('Skin', meshes.Skin, std({ map: open(skin.map), normalMap: open(skin.normalMap), normalScale: new THREE.Vector2(1, -1), roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1 }));
  put('EyeSockets', meshes.Cavity, std({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide })); put('Mouth', meshes.Mouth, std({ vertexColors: true, roughness: 0.3 }));
  const eye = open(meshes.Iris.material.map), glass = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.02, ior: 1.376, clearcoat: 1, clearcoatRoughness: 0.02 });
  facts.eyeCentres.forEach((c, i) => {
    const middle = new THREE.Vector3(...c), mine = (mesh) => { const t = list(mesh), p = mesh.geometry.attributes.position, out = []; for (let k = 0; k < t.length; k += 3) if (p.getX(t[k]) > 0 === (i === 0)) out.push(t[k], t[k + 1], t[k + 2]); return out; }, tag = i ? 'Right' : 'Left';
    // the clear outer eye has no white of its own in a plain file, so the inner eye carries the whole picture
    put(`Eye${tag}`, meshes.Iris, std({ map: eye, roughness: 0.25 }), { triangles: mine(meshes.Iris), middle, side: i }); put(`Cornea${tag}`, meshes.Cornea, glass(), { triangles: mine(meshes.Cornea), middle, side: i });
  });
  put('Tearline', meshes.Tearline, glass()); put('Lashes', meshes.Lashes, std({ map: lashPicture(), alphaTest: 0.4, roughness: 0.6, side: THREE.DoubleSide }));
  const uv = meshes.Shirt.geometry.attributes.uv, t = list(meshes.Shirt), worn = []; for (let k = 0; k < t.length; k += 3) if (Math.min(uv.getY(t[k]), uv.getY(t[k + 1]), uv.getY(t[k + 2])) >= 0.1) worn.push(t[k], t[k + 1], t[k + 2]);
  put('Shirt', meshes.Shirt, std({ color: meshes.Shirt.material.color.clone(), roughness: 0.95, side: THREE.DoubleSide }), { triangles: worn });
  return root;
}

function opened(actor, open) {
  const turn = actor.root.rotation.clone(); actor.root.rotation.set(0, 0, 0); const root = cloneTree(actor.root); actor.root.rotation.copy(turn); let n = 0;
  const parts = []; root.traverse((o) => { if (o.isMesh) parts.push(o); });
  for (const o of parts) {
    const g = new THREE.BufferGeometry(), from = o.geometry, mats = [o.material].flat().map((m) => {
      const c = m.type === 'MeshPhysicalMaterial' ? new THREE.MeshPhysicalMaterial().copy(m) : m.clone(); for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap']) if (c[k]) c[k] = c[k].isDataTexture ? null : open(c[k]); return c;
    });
    for (const [k, a] of Object.entries(from.attributes)) if (k !== '_tension' && !(k === 'color' && from.attributes._tension)) g.setAttribute(k, a);      // those two are the studio's own notes
    g.morphAttributes = from.morphAttributes; g.morphTargetsRelative = from.morphTargetsRelative; g.setIndex(from.index); o.name = `${o.name || 'Part'}_${n++}`; o.geometry = g; o.material = mats[0];
    if (mats.length > 1) from.groups.forEach((r, i) => {          // one material each, which every program understands
      const part = i ? o.clone(false) : o, h = i ? new THREE.BufferGeometry() : g, order = from.index ? from.index.array.slice(r.start, r.start + r.count) : Uint32Array.from({ length: r.count }, (_, k) => r.start + k);
      if (i) { for (const [k, a] of Object.entries(g.attributes)) h.setAttribute(k, a); h.morphAttributes = g.morphAttributes; h.morphTargetsRelative = g.morphTargetsRelative; if (o.isSkinnedMesh) part.bind(o.skeleton, o.bindMatrix); part.name = `${o.name}_${i}`; o.parent.add(part); }
      h.setIndex(new THREE.BufferAttribute(order, 1)); part.geometry = h; part.material = mats[r.materialIndex] ?? mats[0];
    });
  }
  return root;
}

/* --------------------------------------------------------------------- the take */

// list: the names of the take's numbers, in order.
export function takeClip(root, take, list, rate = 30) {
  if (!take?.keys.length) return null;
  const { times, values } = take.bake(rate), width = take.size, tracks = [], at = (n) => list.indexOf(n), RAD = Math.PI / 180, turn = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion();
  root.traverse((o) => {
    if (o.isMesh && o.morphTargetDictionary) {
      const n = o.morphTargetInfluences.length, out = new Float32Array(times.length * n);
      for (const [name, k] of Object.entries(o.morphTargetDictionary)) { const from = at(name); if (from >= 0) for (let i = 0; i < times.length; i++) out[i * n + k] = values[i * width + from]; }
      tracks.push(new THREE.NumberKeyframeTrack(`${o.name}.morphTargetInfluences`, times, out));
    }
    if (o.userData.eye !== undefined) {
      const s = o.userData.eye ? 'R' : 'L', way = o.userData.eye ? -1 : 1, v = (i, n) => { const k = at(`eyeLook${n}_${s}`); return k < 0 ? 0 : values[i * width + k]; }, out = new Float32Array(times.length * 4);
      for (let i = 0; i < times.length; i++) q.setFromEuler(turn.set((v(i, 'Down') - v(i, 'Up')) * 25 * RAD, (v(i, 'Out') - v(i, 'In')) * 30 * RAD * way, 0)).toArray(out, i * 4);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, out));
    }
  });
  return new THREE.AnimationClip('Take 1', take.length, tracks);
}

export async function exportPerson(kind, actor, renderer, take, list) {
  const done = new Map(), open = (t) => { if (!t) return null; if (!done.has(t)) done.set(t, t.isCompressedTexture ? unpack(t, renderer) : t); return done.get(t); };
  const root = actor.facts ? scanned(actor, open) : opened(actor, open), clip = takeClip(root, take, list), clips = [...(clip ? [clip] : [])];
  try {
    if (kind === 'glb') return { data: await new GLTFExporter().parseAsync(root, { binary: true, animations: clips }), clips: clips.length };
    const materials = new Set(); root.traverse((o) => { if (o.isMesh) materials.add(o.material); }); const wanted = new Set([...materials].flatMap((m) => [m.map, m.normalMap]).filter((t) => t?.image?.width)), pictures = new Map();
    for (const t of wanted) pictures.set(t, await pngOf(t));
    return { data: writeFBX(root, clips, pictures), clips: clips.length };
  } finally {
    for (const [from, to] of done) if (from !== to) to.dispose();
    root.traverse((o) => { if (o.isMesh) { if (actor.facts) { for (const t of picturesOf([o.material])) if (t.name === 'lashes') t.dispose(); } o.geometry.dispose(); o.material.dispose(); } });
  }
}
