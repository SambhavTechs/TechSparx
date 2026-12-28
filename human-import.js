// Opens a person from a .glb, .gltf or .fbx file and gives them real skin, wet eyes and proper hair (actor.js),
// keeping the shape, the picture layout and the pictures that came with the file.
//
//   kindOf()       says what each piece is: skin, cornea, eye, tear, lashes, hair, teeth or cloth
//   fitPictures()  makes pictures larger than 4096 pixels fit in graphics memory, with all their smaller sizes
//   openHuman()    does everything and gives back the same thing as loadActor(), so the studio treats both alike

import * as THREE from 'three';
import { gltfLoader } from './asset-pipeline.js';
import { GROUPS, faceMarks, skinSettings, skinShader, skinControl, newSkin, hairShader, faceRig } from './actor.js';

export const LARGEST = 4096;
const FACE_TALL = 0.335;                                          // the scanned head, collar to crown

/* ----------------------------------------------------------- what is this piece */

const words = (s) => ` ${String(s ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z]+/g, ' ').toLowerCase()} `;
const KINDS = [                                                   // the first match wins
  ['hide', / (occlusion|eye ?shadow|eye ?blend|collision|collider) /],
  ['tear', / (tear|tears|tear ?line|tear ?duct|lacrimal|meniscus|eye ?wet|eye ?edge|fluid) /],
  ['lashes', / (eye ?lash|eye ?lashes|lash|lashes) /],
  ['hair', / (hair|hairs|hair ?cards?|scalp ?cards?|beard|mou?stache|stubble|goatee|sideburns?|eye ?brows?|brows?|fringe|bangs|ponytail|fuzz) /],
  ['cornea', / (cornea|corneas|eye ?shell|eye ?wetness|eye ?reflection|eye ?gloss) /],
  ['eye', / (eyes?|eye ?balls?|iris|sclera|pupils?) /],
  ['teeth', / (teeth|tooth|tongue|gums?|jaw|mouth|denture|saliva|inner ?mouth) /],
  ['cloth', / (cloth|clothes|clothing|outfit|shirt|t ?shirt|hoodie|jacket|coat|pants|trousers|jeans|shorts|skirt|dress|shoes?|boots?|sneakers?|footwear|socks?|gloves?|hat|cap|helmet|glasses|goggles|mask|belt|armou?r|suit|tie|scarf|bag|strap|button|metal|leather|fabric|headband|headphones|headset|weapon|sword|gun) /],
  ['skin', / (skin|head|face|facial|body|torso|arms?|hands?|legs?|feet|foot|neck|human|flesh|ears?|nails?|fingers?) /],
];
export function kindOf(mesh, material, alone = false) {
  // the material's own name says more than the mesh's, and the mesh's more than its pictures'
  for (const text of [material?.name, mesh?.name, material?.map?.name].map(words)) {
    if (/ eye ?lids? /.test(text)) return 'skin';
    for (const [kind, test] of KINDS) if (test.test(text)) return kind;
  }
  return alone ? 'skin' : 'other';                                // a scan is often one mesh with a number for a name
}

// The names other programs give the same expressions: browDownLeft, browDown_L, BrowDownLeft, head_browDownLeft…
export function expressionOf(raw, known) {
  const name = String(raw).replace(/^.*[.:]/, '').replace(/(Left|_l|_left|Left_)$/, '_L').replace(/(Right|_r|_right)$/, '_R');
  const hit = known.get(name.toLowerCase()) ?? known.get(name.replace(/^[A-Za-z0-9]+_(?=[a-zA-Z]{4,})/, '').toLowerCase());
  return hit ? [hit] : known.has(`${name.toLowerCase()}_l`) ? [known.get(`${name.toLowerCase()}_l`), known.get(`${name.toLowerCase()}_r`)] : [];
}

/* ------------------------------------------------------------------- pictures */

const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'specularMap', 'specularColorMap', 'specularIntensityMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'transmissionMap', 'thicknessMap', 'sheenColorMap', 'sheenRoughnessMap'];
export const picturesOf = (materials) => new Set(materials.flatMap((m) => SLOTS.map((s) => m[s]).filter(Boolean)));
export function fitSize(w, h, largest = LARGEST) { const k = Math.min(1, largest / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }
export async function fitPictures(textures, renderer) {
  const largest = Math.min(LARGEST, renderer.capabilities.maxTextureSize); let smaller = 0;
  for (const t of textures) {
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const { image } = t; if (!image?.width || t.isCompressedTexture || t.isDataTexture) continue;
    const [w, h] = fitSize(image.width, image.height, largest);
    if (w !== image.width || h !== image.height) {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, w, h); image.close?.();
      t.image = canvas; t.source.needsUpdate = true; smaller++;
      await new Promise((r) => setTimeout(r));                    // one at a time, so the page keeps moving
    }
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  }
  return smaller;
}
const dot = (r, g, b, a = 255, name = '') => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; t.name = name; return t; };

/* --------------------------------------------------- measuring the skin's squeeze */

// How much the skin around every point is squeezed and stretched by the four groups of expressions, and how curved it
// is, just as build_actor_glb.py does it for the scan. Runs once, while the file opens.
export function measureSkin(g, metres, targetsFor) {
  const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, index = g.index, corners = index ? index.count : n;
  const at = (i) => (index ? index.getX(i) : i), P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { P[i * 3 + k] = pos.getComponent(i, k); N[i * 3 + k] = nor ? nor.getComponent(i, k) : 0; }
  const count = new Float32Array(n), bend = new Float32Array(n), groups = targetsFor.map((list) => {
    if (!list.length) return null; const d = new Float32Array(n * 3);
    for (const target of list) for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] += target.getComponent(i, k) - (g.morphTargetsRelative ? 0 : P[i * 3 + k]);
    return { d, squeeze: new Float32Array(n), stretch: new Float32Array(n) };
  });
  const edge = (a, b) => {
    const x = P[a * 3] - P[b * 3], y = P[a * 3 + 1] - P[b * 3 + 1], z = P[a * 3 + 2] - P[b * 3 + 2], long = Math.sqrt(x * x + y * y + z * z); if (long < 1e-9) return;
    count[a]++; count[b]++;
    const turn = Math.hypot(N[a * 3] - N[b * 3], N[a * 3 + 1] - N[b * 3 + 1], N[a * 3 + 2] - N[b * 3 + 2]) / (long * metres * 100); bend[a] += turn; bend[b] += turn;        // per centimetre
    for (const s of groups) if (s) { const { d } = s, now = Math.hypot(x + d[a * 3] - d[b * 3], y + d[a * 3 + 1] - d[b * 3 + 1], z + d[a * 3 + 2] - d[b * 3 + 2]) / long - 1, into = now < 0 ? s.squeeze : s.stretch, v = Math.abs(now); into[a] += v; into[b] += v; }
  };
  for (let i = 0; i + 2 < corners; i += 3) { const a = at(i), b = at(i + 1), c = at(i + 2); edge(a, b); edge(b, c); edge(c, a); }
  const color = new Uint8Array(n * 4), tension = new Uint8Array(n * 4), level = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));
  for (let i = 0; i < n; i++) {
    const c = count[i] || 1; let squeeze = 0, stretch = 0;
    groups.forEach((s, k) => { if (!s) return; const a = s.squeeze[i] / c / 0.22, b = s.stretch[i] / c / 0.3; tension[i * 4 + k] = level(a); squeeze = Math.max(squeeze, a); stretch = Math.max(stretch, b); });
    color[i * 4] = level(squeeze); color[i * 4 + 1] = level(stretch); color[i * 4 + 2] = 255; color[i * 4 + 3] = level(bend[i] / c / 1.5);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 4, true)); g.setAttribute('_tension', new THREE.BufferAttribute(tension, 4, true));
}
// How many metres of skin one whole picture width covers, so that pores come out life-sized.
export function pictureSpan(g, metres) {
  const p = g.attributes.position, uv = g.attributes.uv, index = g.index, corners = index ? index.count : p.count, at = (i) => (index ? index.getX(i) : i), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let real = 0, flat = 0; const step = 3 * Math.max(1, Math.floor(corners / 3 / 4000));
  for (let i = 0; i + 2 < corners; i += step) {
    const [x, y, z] = [at(i), at(i + 1), at(i + 2)]; a.fromBufferAttribute(p, x); b.fromBufferAttribute(p, y).sub(a); c.fromBufferAttribute(p, z).sub(a); real += b.cross(c).length();
    flat += Math.abs((uv.getX(y) - uv.getX(x)) * (uv.getY(z) - uv.getY(x)) - (uv.getX(z) - uv.getX(x)) * (uv.getY(y) - uv.getY(x)));
  }
  return flat > 1e-12 ? Math.sqrt(real / flat) * metres : 0.4;
}

/* --------------------------------------------------------------------- opening */

async function read(file, renderer) {
  const data = await file.arrayBuffer(), end = file.name.split('.').pop().toLowerCase();
  if (end === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'), manager = new THREE.LoadingManager(); let busy = false, ready; const loaded = new Promise((r) => { ready = r; });
    manager.onStart = () => { busy = true; }; manager.onLoad = ready; const root = new FBXLoader(manager).parse(data, '');
    if (busy) await Promise.race([loaded, new Promise((r) => setTimeout(r, 15000))]);              // its pictures open on their own
    return { root, clips: root.animations ?? [] };
  }
  if (end !== 'glb' && end !== 'gltf') throw new Error('Choose a .glb, .gltf or .fbx file.');
  try { const gltf = await gltfLoader(renderer).parseAsync(data, ''); return { root: gltf.scene, clips: gltf.animations }; } catch (error) {
    if (end === 'gltf') throw new Error('This .gltf keeps its pictures or shape in other files. Export it as one .glb file and open that.', { cause: error });
    throw error;
  }
}

// scan: the scanned actor's facts (expressions, wrinkles, landmarks) and its pore picture.
export async function openHuman(file, renderer, scan, say = () => {}) {
  const { root: inner, clips } = await read(file, renderer), root = new THREE.Group(); root.name = file.name.replace(/\.[^.]+$/, ''); root.add(inner);
  const meshes = []; inner.traverse((o) => { if (o.isMesh) meshes.push(o); if (o.isLight || o.isCamera) o.visible = false; });
  if (!meshes.length) throw new Error('There is no 3D shape in this file.');
  say('Fitting the pictures…');
  const before = new Set(meshes.flatMap((m) => [m.material].flat())), kept = picturesOf([...before]), smaller = await fitPictures(kept, renderer);

  /* real size, standing at 0: a whole body becomes 1.75 m, a head the size of a head */
  root.updateMatrixWorld(true);
  const all = new THREE.Box3(), one = new THREE.Box3(), size = new THREE.Vector3(), v = new THREE.Vector3();
  for (const m of meshes) { if (m.isSkinnedMesh) m.computeBoundingBox(); else if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); all.union(one.copy(m.isSkinnedMesh ? m.boundingBox : m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }
  all.getSize(size); if (!(size.y > 0)) throw new Error('This shape has no height, so it cannot be a person.');
  let headBone = null; inner.traverse((o) => { if (o.isBone && !headBone && / head /.test(words(o.name))) headBone = o; });
  const body = !!headBone || size.y / Math.max(size.x, size.z) > 2.2, tall = body ? 1.75 : FACE_TALL, scale = tall / size.y;
  inner.scale.multiplyScalar(scale); inner.position.multiplyScalar(scale); root.updateMatrixWorld(true);
  all.min.multiplyScalar(scale); all.max.multiplyScalar(scale); all.getCenter(v); inner.position.x -= v.x; inner.position.z -= v.z; inner.position.y -= body ? all.min.y : v.y; root.updateMatrixWorld(true);

  /* where the face is, matched to the scanned face so shine, sweat and blush land in the right places */
  const points = scan.landmarks, crown = Math.max(...points.map((p) => p[1])) + 0.075, chin = points[8][1], faceBox = new THREE.Box3();
  const face = meshes.find((m) => kindOf(m, [m.material].flat()[0]) === 'skin' && / (head|face) /.test(words(m.name) + words([m.material].flat()[0]?.name)) && !/ body /.test(words(m.name)));
  const top = body ? 1.75 : FACE_TALL / 2, headTall = body ? 0.235 : FACE_TALL * 0.72, headAt = new THREE.Vector3(0, top - headTall / 2, 0);
  if (headBone) { headBone.getWorldPosition(v); headAt.x = v.x; headAt.z = v.z; }
  for (const m of face ? [face] : meshes.filter((m) => kindOf(m, [m.material].flat()[0], meshes.length === 1) === 'skin')) {
    const p = m.geometry.attributes.position, step = Math.max(1, Math.floor(p.count / 20000));
    for (let i = 0; i < p.count; i += step) { m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); if (Math.abs(v.y - headAt.y) < headTall * 0.45 && Math.abs(v.x - headAt.x) < headTall * 0.5) faceBox.expandByPoint(v); }
  }
  const scanFront = points[30][2], front = faceBox.isEmpty() ? headAt.z + 0.1 : faceBox.max.z, k = (crown - chin) / headTall;
  const toFace = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-headAt.x, -(top - headTall) + chin / k, -front + scanFront / k));

  /* names of expressions */
  const known = new Map(scan.expressions.map((n) => [n.toLowerCase(), n])), have = new Set();
  for (const m of meshes) {
    if (!m.morphTargetDictionary) continue;
    const book = {}; for (const [raw, i] of Object.entries(m.morphTargetDictionary)) { const hits = expressionOf(raw, known); if (!hits.length) book[raw] = i; for (const n of hits) { book[n] ??= i; have.add(n); } }
    m.morphTargetDictionary = book;
  }

  /* new materials for the pieces that need them */
  say('Making the skin, eyes and hair…');
  const flat = dot(128, 128, 255, 255, 'no relief'), none = dot(128, 128, 128, 128, 'no folds'), open = dot(255, 255, 255, 255, 'no shade');
  const settings = skinSettings({ pores: scan.pores, folds: none, marks: faceMarks(points), lines: true }), made = [], found = {}, measured = new Map();
  const patch = (material, run, key) => { material.onBeforeCompile = run; material.customProgramCacheKey = () => `human-${key}`; return material; };
  const seeThrough = { transparent: true, premultipliedAlpha: true, depthWrite: false };
  const upgrade = (mesh, m) => {
    const kind = kindOf(mesh, m, meshes.length === 1); found[kind] = (found[kind] ?? 0) + 1;
    const g = mesh.geometry, look = { name: m.name, map: m.map ?? null, color: m.color?.clone() ?? new THREE.Color(1, 1, 1), side: m.side };
    if (kind === 'skin' && g.attributes.uv && g.attributes.normal) {
      const metres = Math.cbrt(Math.abs(mesh.matrixWorld.determinant())) || 1, skinned = mesh.isSkinnedMesh, bone = skinned && headBone ? mesh.skeleton.bones.indexOf(headBone) : -1, own = new THREE.Matrix4();
      // a skinned shape is drawn where its bones put it, so the head's own bone says where the face really is
      if (bone >= 0) own.multiplyMatrices(headBone.matrixWorld, mesh.skeleton.boneInverses[bone]).multiply(mesh.bindMatrix); else own.copy(mesh.matrixWorld);
      const real = bone >= 0 ? Math.cbrt(Math.abs(own.determinant())) : metres;
      if (!measured.has(g)) { const targets = g.morphAttributes.position ?? [], book = mesh.morphTargetDictionary ?? {}; measureSkin(g, real, GROUPS.map((name) => scan.wrinkles[name].map((n) => targets[book[n]]).filter(Boolean))); measured.set(g, pictureSpan(g, real)); }
      const tiles = measured.get(g) / 0.027, uniforms = { ...settings, uPoreTile: { value: new THREE.Vector2(tiles, tiles) }, uToFace: { value: new THREE.Matrix4().multiplyMatrices(toFace, own) } };
      const next = newSkin({ ...look, normalMap: m.normalMap ?? flat, normalScale: m.normalScale?.clone() ?? new THREE.Vector2(1, 1), aoMap: m.aoMap ?? open, roughnessMap: m.roughnessMap ?? null });
      next.roughness = m.roughnessMap ? m.roughness ?? 1 : 0.5;
      return patch(next, (s) => skinShader(s, uniforms), 'skin');
    }
    if (kind === 'cornea') return new THREE.MeshPhysicalMaterial({ name: m.name, ...seeThrough, color: 0x000000, opacity: 0.02, roughness: 0.02, ior: 1.376, clearcoat: 1, clearcoatRoughness: 0.02 });
    if (kind === 'tear') return new THREE.MeshPhysicalMaterial({ name: m.name, ...seeThrough, color: 0x000000, opacity: 0.04, roughness: 0.02, ior: 1.376, clearcoat: 1, clearcoatRoughness: 0.02 });
    if (kind === 'eye') return new THREE.MeshPhysicalMaterial({ ...look, normalMap: m.normalMap ?? null, roughness: 0.35, ior: 1.376, clearcoat: 1, clearcoatRoughness: 0.02 });
    if (kind === 'teeth') return new THREE.MeshPhysicalMaterial({ ...look, normalMap: m.normalMap ?? null, aoMap: m.aoMap ?? null, vertexColors: m.vertexColors, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.08 });
    if (kind === 'hair' || kind === 'lashes') {
      const cards = !!(m.alphaMap || m.transparent || m.alphaTest > 0);       // strips with a picture of strands, or a solid shape
      // smooth edges from the picture's own samples: no sorting, so layers of beard never flicker
      const next = new THREE.MeshPhysicalMaterial({ ...look, normalMap: m.normalMap ?? null, alphaMap: m.alphaMap ?? null, roughness: kind === 'hair' ? 0.5 : 0.6, side: THREE.DoubleSide, alphaTest: cards ? 0.35 : 0, alphaToCoverage: cards });
      return g.attributes.uv && kind === 'hair' ? patch(next, hairShader, 'hair') : next;
    }
    if (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial) { const next = m.clone(); if (kind === 'hide') next.visible = false; return next; }
    const next = new THREE.MeshStandardMaterial({ ...look, normalMap: m.normalMap ?? null, alphaMap: m.alphaMap ?? null, vertexColors: m.vertexColors, roughness: 0.8, transparent: m.transparent, opacity: m.opacity ?? 1, alphaTest: m.alphaTest ?? 0 }); if (kind === 'hide') next.visible = false; return next;
  };
  const done = new Map();
  for (const mesh of meshes) {
    const list = [mesh.material].flat().map((m) => { const key = `${m.uuid} ${mesh.geometry.uuid}`; if (!done.has(key)) { const next = upgrade(mesh, m); done.set(key, next); made.push(next); } return done.get(key); });
    mesh.material = Array.isArray(mesh.material) ? list : list[0]; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = !list.some((m) => m.transparent);
    if (list[0].transparent) mesh.renderOrder = 2;
  }
  for (const m of before) m.dispose();

  /* eyes that turn with their bones when the file has no eye expressions */
  const eyes = [null, null], rest = [], tilt = new THREE.Quaternion(), way = new THREE.Quaternion(), about = new THREE.Euler(0, 0, 0, 'YXZ');
  if (!have.has('eyeLookOut_L')) inner.traverse((o) => { const w = words(o.name); if (o.isBone && / eye /.test(w) && !/ (lid|brow|lash) /.test(w)) { if (/ (left|l) /.test(w)) eyes[0] ??= o; else if (/ (right|r) /.test(w)) eyes[1] ??= o; } });
  eyes.forEach((b, i) => { if (b) { rest[i] = { q: b.quaternion.clone(), p: b.parent.getWorldQuaternion(new THREE.Quaternion()) }; for (const n of ['Up', 'Down', 'In', 'Out']) have.add(`eyeLook${n}_${i ? 'R' : 'L'}`); } });
  const names = scan.expressions.filter((n) => have.has(n));
  const rig = faceRig({ names, meshes, settings, wrinkles: scan.wrinkles, turnEye(i, up, across) { if (!eyes[i]) return; const { q, p } = rest[i]; tilt.setFromEuler(about.set(-up * 0.4, across * 0.5, 0)); eyes[i].quaternion.copy(way.copy(p).invert()).multiply(tilt).multiply(p).multiply(q); } });

  /* a body that came with a move plays it */
  const mixer = clips.length ? new THREE.AnimationMixer(inner) : null; if (mixer) mixer.clipAction(clips.find((c) => /idle|breath|stand/i.test(c.name)) ?? clips[0]).play();
  const triangles = Math.round(meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0)); let gone = false, last = 0;
  return {
    root, rig, meshes: Object.fromEntries(meshes.map((m, i) => [`${m.name || 'Part'}-${i}`, m])), facts: null, expressions: names, shapes: [], scanned: [], skin: skinControl(settings), found, smaller, clips,
    middle: new THREE.Vector3(headAt.x, headAt.y, headAt.z), tall: body ? 0.30 : FACE_TALL, level: 0, triangles, pupil: null, get: rig.get, set: rig.set, look: rig.look, keepLevel() {},
    update(camera, height, seconds = 0) { if (gone) return; mixer?.update(Math.min(0.05, Math.max(0, seconds - last))); last = seconds; rig.apply(); settings.uClock.value = seconds; },
    dispose() { if (gone) return; gone = true; mixer?.stopAllAction(); root.removeFromParent(); for (const m of meshes) { m.geometry.dispose(); m.skeleton?.dispose?.(); } for (const m of made) m.dispose(); for (const t of [...kept, flat, none, open, settings.uScatter.value]) t.dispose(); },
  };
}
