// Studio finish for the 3D view: soft contact shadows in corners and crevices
// (ambient occlusion), a gentle glow on bright highlights (bloom), and crisp
// shadows that follow the model.
//
// It watches the frame rate and steps the effects down on slower computers, so
// building always stays smooth. Settings → Graphics can pin it to Studio or Fast.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const KEY = 'techsparxQuality';     // 'auto' | 'high' | 'fast'

export function initStudio(app) {
  const { renderer, scene, camera, world, sun } = app;

  /* --------------------------------------------------------- passes */

  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,                        // smooth edges inside the effects
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.blendIntensity = 0.9;
  ao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.6, thickness: 1.4, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  // Helpers (the turn gizmo, cut previews, see-through shapes) do not darken what is behind them.
  const showForAO = ao.overrideVisibility.bind(ao);
  ao.overrideVisibility = () => {
    showForAO();
    for (const o of app.overlays) o.visible = false;
    scene.traverse((o) => {
      if (o.isMesh && o.material && (o.material.transparent && o.material.opacity < 0.9 || o.material.depthTest === false)) o.visible = false;
    });
  };
  composer.addPass(ao);

  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.32, 1.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------------------------------------------------------- sizes */

  let scale = 1;                         // drops to 0.75 on very slow computers
  function resize() {
    const size = renderer.getSize(new THREE.Vector2());
    composer.setPixelRatio(renderer.getPixelRatio() * scale);
    composer.setSize(size.x, size.y);
    bloom.resolution.set(size.x / 2, size.y / 2);
  }
  new ResizeObserver(resize).observe(renderer.domElement);
  resize();

  /* -------------------------------------------------------- quality */

  let mode = localStorage.getItem(KEY) || 'auto';
  let level = mode === 'fast' ? 0 : 3;    // 3 all effects, 2 no AO, 1 no bloom, 0 plain
  function apply() {
    ao.enabled = level >= 3;
    bloom.enabled = level >= 2 && !app.blueprint?.on;
    const nextScale = level >= 1 ? 1 : 0.75;
    if (nextScale !== scale) { scale = nextScale; resize(); }
  }
  apply();

  // Average frame time; if it stays slow, take away the most expensive effect.
  let frames = 0, spent = 0, last = performance.now();
  function watch() {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (mode !== 'auto' || document.hidden || dt > 250) return;   // a hidden tab or a pause is not slowness
    frames++;
    spent += dt;
    if (frames < 90) return;
    const average = spent / frames;
    frames = spent = 0;
    if (average > 30 && level > 0) { level--; apply(); }   // it does not step back up by itself, to avoid flicker
  }

  function setMode(next) {
    mode = next;
    localStorage.setItem(KEY, next);
    level = next === 'fast' ? 0 : 3;
    frames = spent = 0;
    apply();
  }

  /* -------------------------------------------- shadows that fit */

  // The key light's shadow covers just the model, so its 2048 x 2048 map stays sharp.
  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();
  const dir = new THREE.Vector3(7, 13, 6).normalize();
  let fitted = -1, wait = 0;
  function fitShadow() {
    if (fitted === app.revision && wait++ < 60) return;
    wait = 0;
    fitted = app.revision;
    box.makeEmpty();
    for (const o of world.children) if (o.visible && !o.userData.hole) box.expandByObject(o);
    if (box.isEmpty()) box.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 2, 4));
    box.getBoundingSphere(sphere);
    const r = THREE.MathUtils.clamp(sphere.radius * 1.15 + 1, 5, 45);
    const c = sphere.center;
    sun.target.position.set(c.x, Math.max(0, c.y - sphere.radius * 0.5), c.z);
    sun.position.copy(sun.target.position).addScaledVector(dir, r + 20);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 1;
    cam.far = r * 2 + 45;
    cam.updateProjectionMatrix();
    // Sharper maps need a smaller nudge against shadow speckles.
    sun.shadow.normalBias = 0.012 + r * 0.0012;
    sun.shadow.bias = -0.0001 - r * 0.000006;
  }

  /* ---------------------------------------------------------- frame */

  // picture: a still for saving. Bloom is left out there, because its glow would
  // spill a faint haze over the see-through background.
  app.renderFrame = (picture = false) => {
    fitShadow();
    const glow = bloom.enabled;
    if (picture) bloom.enabled = false;
    if (level === 0 && scale === 1) renderer.render(scene, camera);
    else composer.render();
    bloom.enabled = glow;
    if (!picture) watch();
  };

  // Settings → Graphics
  const select = document.querySelector('#qualitySelect');
  document.querySelector('#settingsBtn').addEventListener('click', () => { select.value = mode; });
  select.addEventListener('change', () => {
    setMode(select.value);
    app.toast({ auto: 'Graphics: automatic', high: 'Graphics: studio look', fast: 'Graphics: fast' }[select.value]);
  });

  app.graphics = {
    get mode() { return mode; },
    get level() { return level; },
    set: setMode,
    refresh: apply,          // after Blueprint turns on or off
  };
}
