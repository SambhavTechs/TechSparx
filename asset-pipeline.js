// The way 3D files get into TechSparx: one shared loader for every kind of packed file, and a background
// thread that turns what was loaded into an editable shape.
//
//   geometry   Meshopt or Draco, unpacked in worker threads
//   pictures   KTX2 / Basis, unpacked in worker threads into whatever format this graphics card reads directly
//   editing    parts, pictures and colors are joined, scaled and shaded by bake-worker.js, also off the main thread
//
// The main thread only copies numbers, so orbiting and walking stay smooth while a model arrives.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bakeArrays } from './bake-worker.js';

const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/';
const THREADS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));

let renderer = null, loader = null;

// Everything that opens a .glb or .gltf shares this loader, and so its worker threads.
export function gltfLoader(r) {
  if (r) renderer = r;
  if (loader) return loader;
  const draco = new DRACOLoader().setDecoderPath(`${LIBS}draco/`).setWorkerLimit(THREADS);
  loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  try { MeshoptDecoder.useWorkers?.(Math.min(2, THREADS)); } catch (error) { console.warn('asset-pipeline: Meshopt stays on the main thread', error); }
  // the KTX2 reader is only downloaded when a file with such pictures turns up
  let packed = null;
  const reader = () => (packed ??= import('three/addons/loaders/KTX2Loader.js').then((m) => new m.KTX2Loader().setTranscoderPath(`${LIBS}basis/`).setWorkerLimit(THREADS).detectSupport(renderer)));
  if (renderer) loader.setKTX2Loader({ load(url, done, progress, fail) { reader().then((k) => k.load(url, done, progress, fail)).catch((e) => { packed = null; fail?.(e); }); } });
  return loader;
}

/* ---------------------------------------------------- reading a picture's colors */

// KTX2 pictures stay packed on the graphics card, so they are drawn once, small, and read back.
let quad = null;
function drawPacked(texture, w, h) {
  if (!quad) {
    quad = { scene: new THREE.Scene(), camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material: new THREE.ShaderMaterial({
      uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = sRGBTransferOETF(texture2D(t, vUv)); }',
    }) };
    quad.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quad.material));
  }
  const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), was = renderer.getRenderTarget();
  quad.material.uniforms.t.value = texture;
  renderer.setRenderTarget(target);
  renderer.render(quad.scene, quad.camera);
  renderer.setRenderTarget(was);
  quad.material.uniforms.t.value = null;
  return target;
}
function readPicture(texture, wait) {
  const image = texture?.image;
  if (!image?.width) return null;
  const w = Math.min(image.width, 1024), h = Math.min(image.height, 1024);
  if (texture.isCompressedTexture) {
    if (!renderer) return null;
    const target = drawPacked(texture, w, h), data = new Uint8Array(w * h * 4), done = () => { target.dispose(); return { width: w, height: h, data }; };
    if (wait) return renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h, data).then(done, () => { target.dispose(); return null; });
    renderer.readRenderTargetPixels(target, 0, 0, w, h, data);
    return done();
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, w, h);
    return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
  } catch { return null; }
}

/* --------------------------------------------------------- one editable shape */

// Any attribute (packed small, interleaved or plain) as simple numbers.
function numbers(a, size) {
  if (a.itemSize === size && !a.isInterleavedBufferAttribute && !a.normalized && a.array instanceof Float32Array) return a.array;
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
  return out;
}

function takeApart(root) {
  root.updateMatrixWorld(true);
  const parts = [], maps = [], v = new THREE.Vector3(), grey = new THREE.Color(0xcccccc);
  root.traverse((node) => {
    if (!node.isMesh) return;
    const g = node.geometry, pos = g.attributes.position, total = g.index ? g.index.count : pos.count;
    let position = numbers(pos, 3);
    if (node.isSkinnedMesh) {
      position = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); node.applyBoneTransform(i, v); v.toArray(position, i * 3); }
    }
    const groups = (Array.isArray(node.material) && g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }]).map((group) => {
      const m = Array.isArray(node.material) ? node.material[group.materialIndex] : node.material, map = m.map;
      const uv = map && g.attributes[map.channel ? `uv${map.channel}` : 'uv'];
      if (uv && !maps.includes(map)) maps.push(map);
      if (uv) map.updateMatrix();
      return { start: group.start, count: Math.min(group.count, total), tint: (m.color ?? grey).toArray(), pixels: uv ? maps.indexOf(map) : -1, uv: uv ? numbers(uv, 2) : null, uvMatrix: uv ? map.matrix.toArray() : null, flipY: !!map?.flipY };
    });
    const color = g.attributes.color;
    parts.push({ position, index: g.index ? g.index.array : null, total, color: color ? numbers(color, color.itemSize) : null, colorSize: color?.itemSize ?? 3, matrix: node.matrixWorld.toArray(), flipped: node.matrixWorld.determinant() < 0, groups });
  });
  return { parts, maps };
}
function putTogether(done) {
  if (!done) throw new Error('That model has no solid parts.');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(done.position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(done.color, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(done.normal, 3));
  return g;
}
const finish = (parts, pictures, options) => {
  for (const p of parts) for (const g of p.groups) if (g.pixels >= 0 && !pictures[g.pixels]) g.pixels = -1;      // a picture that cannot be read leaves the plain color
  return { parts, textures: pictures, crease: Math.PI / 3, ...options };
};

// Right now, on this thread (small shapes built in code).
export function bakeNow(root, options) {
  const { parts, maps } = takeApart(root);
  return putTogether(bakeArrays(finish(parts, maps.map((m) => readPicture(m, false)), options)));
}

// In the background thread.
let worker = null, broken = false, next = 1;
const waiting = new Map();
function thread() {
  if (worker || broken) return worker;
  try {
    worker = new Worker(new URL('./bake-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.no(new Error(data.error)); else w?.yes(data.done); };
    worker.onerror = (e) => { console.warn('asset-pipeline: models are prepared on the main thread', e.message); broken = true; worker = null; for (const w of waiting.values()) w.yes(bakeArrays(w.job)); waiting.clear(); };
  } catch { broken = true; }
  return worker;
}
export async function bake(root, options) {
  const { parts, maps } = takeApart(root), job = finish(parts, await Promise.all(maps.map((m) => readPicture(m, true))), options), w = thread();
  if (!w) return putTogether(bakeArrays(job));
  return putTogether(await new Promise((yes, no) => { const id = next++; waiting.set(id, { yes, no, job }); w.postMessage({ id, job }); }));
}
