// The renderer: WebGPU first, three.js's own WebGL2 backend when a browser has no
// WebGPU. Both run the same node shaders, so every effect is written once.
//
// The picture is always drawn at the screen's own sharpness (never under 1.0x).
// Slow machines lose effects, not pixels.
import * as THREE from 'three/webgpu';
import { Fn, uv, vec2, vec3, vec4, float, min, max, sqrt, textureSize, convertToTexture, renderOutput } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.182.0/examples/jsm/libs/';

/* What each quality level switches on. Resolution is not in this list on purpose. */
// 'low', 'mid' and 'high' draw the scene once, with 4x MSAA. Only 'cinema' runs the slow
// screen-space effects; it shares the name 'high' because its worlds are just as full.
export const TIERS = {
  low: { name: 'low', shadow: 1024, cascades: 1, ssgi: false, bloom: false, rays: false, dof: false, pom: 0, grass: 6000, reflect: 0, rain: 900, probes: false },
  mid: { name: 'mid', shadow: 2048, cascades: 1, ssgi: false, bloom: true, rays: false, dof: false, pom: 12, grass: 20000, reflect: 0, rain: 2200, probes: true },
  high: { name: 'high', shadow: 2048, cascades: 1, ssgi: false, bloom: true, rays: false, dof: false, pom: 16, grass: 40000, reflect: 0, rain: 4000, probes: true },
  cinema: { name: 'high', shadow: 4096, cascades: 3, ssgi: true, bloom: true, rays: true, dof: true, pom: 32, grass: 70000, reflect: 1, rain: 6000, probes: true },
};
export const pixelRatio = () => Math.max(1, Math.min(globalThis.devicePixelRatio || 1, 2));

/** Which level fits this machine. Integrated graphics start in the middle. */
export function pickTier(choice, { webgpu, vendor = '', architecture = '' } = {}) {
  if (choice === 'cinema') return TIERS.cinema;
  if (choice === 'high') return TIERS.high;
  if (choice === 'fast') return TIERS.low;
  if (!webgpu) return TIERS.mid;
  const integrated = /intel|qualcomm|arm|img/i.test(vendor) && !/xe-?hpg|alchemist|battlemage/i.test(architecture);
  return integrated ? TIERS.mid : TIERS.high;
}

/**
 * Contrast-adaptive sharpening, run after tone mapping on display-range colour.
 * It sharpens soft areas and leaves edges that are already crisp alone.
 */
export const sharpen = Fn(([source, amount]) => {
  const at = uv(), px = vec2(1).div(vec2(textureSize(source, 0)));
  const tap = (x, y) => source.sample(at.add(px.mul(vec2(x, y)))).rgb;
  const centre = source.sample(at).toVar();
  const n = tap(0, -1).toVar(), s = tap(0, 1).toVar(), w = tap(-1, 0).toVar(), e = tap(1, 0).toVar();
  const low = min(centre.rgb, min(min(n, s), min(w, e))), high = max(centre.rgb, max(max(n, s), max(w, e)));
  const room = sqrt(min(low, vec3(1).sub(high)).div(max(high, vec3(1e-4))).saturate());
  const weight = room.mul(float(-1).div(float(8).sub(amount.mul(3))));
  const out = n.add(s).add(w).add(e).mul(weight).add(centre.rgb).div(weight.mul(4).add(1));
  return vec4(out.saturate(), centre.a);
});
/** Tone map (ACES) and convert to sRGB. MSAA pictures are already crisp and stop here. */
export const tone = (colour) => renderOutput(colour, THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace);
/** The same, then sharpened: for pictures softened by smoothing over time. */
export const finish = (colour, amount) => sharpen(convertToTexture(tone(colour)), float(amount));

export async function createRenderer(container, { quality = 'auto', forceWebGL = false } = {}) {
  let adapterInfo = {};
  let webgpu = !forceWebGL && !!globalThis.navigator?.gpu;
  if (webgpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      webgpu = !!adapter;
      adapterInfo = adapter?.info ?? {};
    } catch { webgpu = false; }
  }
  const tier = pickTier(quality, { webgpu, vendor: adapterInfo.vendor, architecture: adapterInfo.architecture });
  const make = (gl) => new THREE.WebGPURenderer({ antialias: true, samples: 4, powerPreference: 'high-performance', forceWebGL: gl });
  let renderer = make(!webgpu);
  try { await renderer.init(); } catch (error) {
    if (!webgpu) throw error;
    console.warn('WebGPU did not start, using WebGL2:', error);
    renderer.dispose();
    renderer = make(true);
    await renderer.init();
  }
  const gpu = !!renderer.backend.isWebGPUBackend;
  renderer.setPixelRatio(pixelRatio());
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
  canvas.tabIndex = 0;
  container.append(canvas);

  const anisotropy = Math.min(16, renderer.getMaxAnisotropy?.() || 16);
  /** Every picture in the engine goes through here. */
  function tune(texture, { colour = false, repeat = true } = {}) {
    if (!texture) return texture;
    texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = anisotropy;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    if (!texture.isCompressedTexture) texture.generateMipmaps = true;      // compressed files carry their own
    else if ((texture.mipmaps?.length ?? 0) < 2) texture.minFilter = THREE.LinearFilter;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  const draco = new DRACOLoader().setDecoderPath(`${THREE_CDN}draco/gltf/`);
  const ktx2 = new KTX2Loader().setTranscoderPath(`${THREE_CDN}basis/`).detectSupport(renderer);
  const gltf = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  const images = new THREE.TextureLoader(), hdr = new HDRLoader();
  const loaders = {
    gltf, ktx2, hdr, draco,
    /** A .ktx2 (UASTC or ETC1S) or an ordinary picture, tuned. */
    texture: async (url, options) => tune(await (/\.ktx2$/i.test(url) ? ktx2 : images).loadAsync(url), options),
    async model(url) {
      const file = await gltf.loadAsync(url);
      file.scene.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [o.material].flat()) for (const key of Object.keys(m)) {
          const t = m[key];
          if (t?.isTexture) { t.anisotropy = anisotropy; if (!t.isCompressedTexture) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; } t.needsUpdate = true; }
        }
        o.castShadow = o.receiveShadow = true;
      });
      return file;
    },
  };

  const size = new THREE.Vector2(1, 1);
  const watchers = new Set();
  const fit = () => {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === size.x && h === size.y && renderer.getPixelRatio() === pixelRatio()) return;
    size.set(w, h);
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(w, h, false);
    for (const fn of watchers) fn(w, h);
  };
  const observer = new ResizeObserver(fit);
  observer.observe(container);
  fit();

  return {
    THREE, renderer, canvas, container, gpu, tier, anisotropy, loaders, tune, size,
    label: gpu ? 'WebGPU' : 'WebGL2',
    setTier(next) { this.tier = TIERS[next] ?? next; },
    onResize(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    dispose() {
      observer.disconnect(); watchers.clear();
      draco.dispose(); ktx2.dispose();
      renderer.setAnimationLoop(null); renderer.dispose(); canvas.remove();
    },
  };
}
