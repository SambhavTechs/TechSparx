// Studio finish for the 3D view: soft contact shadows in corners and crevices
// (ambient occlusion), a gentle glow on bright highlights (bloom), and crisp
// shadows that follow the model.
//
// It watches the frame rate and steps the effects down on slower computers, so
// building always stays smooth. Settings → Graphics can pin it to Studio or Fast.

import * as THREE from 'three';
import { buildDetail } from './detail.js';

// The screen effects are extras: if one cannot be downloaded, the app still opens and draws plainly.
const [EffectComposer, RenderPass, GTAOPass, GlowPass, OutputPass] = await Promise.all(
  ['EffectComposer', 'RenderPass', 'GTAOPass', 'UnrealBloomPass', 'OutputPass'].map((n) => import(`three/addons/postprocessing/${n}.js`).then((m) => m[n]).catch(() => null)));

const KEY = 'techsparxQuality';     // 'auto' | 'high' | 'fast'

export function initStudio(app) {
  const { renderer, scene, camera, world, sun } = app;
  buildDetail(renderer);                 // close-up cloth, skin and wood detail, made in the background
  if (!EffectComposer || !RenderPass || !GTAOPass || !GlowPass || !OutputPass) { console.warn('studio.js: a screen effect did not load, so the view is drawn without them'); return; }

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
  // The pass only puts back what is in the scene, so overlays that are not in it yet (a
  // scape being built in the background) are put back here, or they would stay hidden.
  const showForAO = ao.overrideVisibility.bind(ao);
  const restoreAfterAO = ao.restoreVisibility.bind(ao);
  const hiddenForAO = [];
  ao.overrideVisibility = () => {
    showForAO();
    for (const o of app.overlays) if (o.visible) { o.visible = false; hiddenForAO.push(o); }
    scene.traverse((o) => {
      if (o.isMesh && o.material && (o.material.transparent && o.material.opacity < 0.9 || o.material.depthTest === false)) o.visible = false;
    });
  };
  ao.restoreVisibility = () => {
    restoreAfterAO();
    for (const o of hiddenForAO) o.visible = true;
    hiddenForAO.length = 0;
  };
  composer.addPass(ao);

  const bloom = new GlowPass(new THREE.Vector2(1, 1), 0.14, 0.32, 1.6);
  // A few broken pixels (too bright to store, or not a number) would be smeared by the glow
  // over the whole screen and turn it black on some graphics cards. The glow skips them.
  const pick = bloom.materialHighPassFilter;
  pick.fragmentShader = pick.fragmentShader.replace(
    /vec4 texel = texture2D\( ?tDiffuse, ?vUv ?\);/,
    `vec4 texel = texture2D( tDiffuse, vUv );
     texel.rgb = min( max( texel.rgb, vec3( 0.0 ) ), vec3( 32.0 ) );
     if ( !( texel.r + texel.g + texel.b < 1000.0 ) ) texel = vec4( 0.0 );`);
  pick.needsUpdate = true;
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
  let fitted = -1, wait = 0, litFrom = null;
  // On an open world map the shadow follows whoever is looking, in whole shadow pixels so edges never crawl.
  let shadowBeat = 0;
  const eye = new THREE.Vector3(), turnTo = new THREE.Matrix4(), turnBack = new THREE.Matrix4(), ORIGIN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function followShadow(from) {
    // drawing a whole city into the shadow is costly: once every few frames is enough, and never again for the later screen passes
    sun.shadow.autoUpdate = false;
    if (shadowBeat++ % (level > 1 ? 2 : 3)) return;
    sun.shadow.needsUpdate = true;
    const on = app.openMap, close = app.walking || on.driving, r = close ? (on.driving ? 60 : 38) : THREE.MathUtils.clamp(camera.position.distanceTo(app.controls.target) * 0.95, 30, 170), cam = sun.shadow.camera, pixel = (r * 2) / sun.shadow.mapSize.x;
    eye.copy(on.focus);
    if (close) { camera.getWorldDirection(box.min); eye.addScaledVector(box.min.setY(0).normalize(), r * 0.55); }
    turnTo.lookAt(from, ORIGIN, UP); turnBack.copy(turnTo).invert();
    eye.applyMatrix4(turnBack); eye.x = Math.round(eye.x / pixel) * pixel; eye.y = Math.round(eye.y / pixel) * pixel; eye.applyMatrix4(turnTo);
    sun.target.position.copy(eye); sun.position.copy(eye).addScaledVector(from, 190);
    if (cam.right !== r) { cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = 420; cam.updateProjectionMatrix(); }
    sun.shadow.normalBias = 0.02 + r * 0.0011; sun.shadow.bias = -0.00012;
    fitted = -1;
  }
  function fitShadow() {
    const from = app.sunDir ?? dir;      // a scape (scapes.js) can move the sun
    if (app.openMap) { followShadow(from); return; }
    if (!sun.shadow.autoUpdate) { sun.shadow.autoUpdate = true; shadowBeat = 0; }
    if (fitted === app.revision && from === litFrom && wait++ < 60) return;
    wait = 0;
    fitted = app.revision;
    litFrom = from;
    box.makeEmpty();
    for (const o of world.children) if (o.visible && !o.userData.hole) box.expandByObject(o);
    if (box.isEmpty()) box.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 2, 4));
    box.getBoundingSphere(sphere);
    const r = THREE.MathUtils.clamp(sphere.radius * 1.15 + 1, 5, 45);
    const c = sphere.center;
    sun.target.position.set(c.x, Math.max(0, c.y - sphere.radius * 0.5), c.z);
    sun.position.copy(sun.target.position).addScaledVector(from, r + 20);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 1;
    cam.far = r * 2 + 45;
    cam.updateProjectionMatrix();
    // Sharper maps need a smaller nudge against shadow speckles.
    sun.shadow.normalBias = 0.012 + r * 0.0012;
    sun.shadow.bias = -0.0001 - r * 0.000006;
    dustUniforms.uSunDir.value.copy(from);
    placeDust(c, r);
  }

  /* ------------------------------------------------ dust in the light */

  // A few hundred tiny motes drift slowly through the key light, like dust caught in a
  // studio photograph. Motes inside the slanted column of sunlight glow warm; the rest
  // are barely there. All the drifting happens on the graphics card.
  const DUST = 280;
  const unit = new Float32Array(DUST * 3), seeds = new Float32Array(DUST * 4);
  for (let i = 0; i < DUST; i++) {
    unit.set([Math.random() * 2 - 1, Math.random(), Math.random() * 2 - 1], i * 3);
    // size (mostly small, a few larger), phase, drift speed, brightness
    seeds.set([0.45 + Math.pow(Math.random(), 3) * 1.8, Math.random(), Math.random(), 0.35 + Math.random() * 0.65], i * 4);
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(unit, 3));
  dustGeometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const sprite = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const dustUniforms = {
    uTime: { value: 0 }, uSprite: { value: sprite },
    uCenter: { value: new THREE.Vector3() }, uSpan: { value: new THREE.Vector3(8, 6, 8) },
    uSunDir: { value: dir.clone() }, uBeamAt: { value: new THREE.Vector3() }, uBeamR: { value: 4 },
    uScale: { value: 600 }, uFar: { value: 60 }, uColor: { value: new THREE.Color(0xffe2c4) },
  };
  const dust = new THREE.Points(dustGeometry, new THREE.ShaderMaterial({
    uniforms: dustUniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime, uScale, uBeamR, uFar;
      uniform vec3 uCenter, uSpan, uSunDir, uBeamAt;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float speed = 0.5 + aSeed.z;
        p.y = fract(p.y + uTime * 0.0035 * speed);                    // rising very slowly, round and round
        p.x += sin(uTime * 0.10 * speed + aSeed.y * 6.283) * 0.05;     // and swirling a little
        p.z += cos(uTime * 0.08 * speed + aSeed.y * 4.0) * 0.05;
        vec3 world = uCenter + p * uSpan;
        vec3 rel = world - uBeamAt;
        float off = length(rel - uSunDir * dot(rel, uSunDir));
        float beam = 0.12 + 0.88 * smoothstep(uBeamR, uBeamR * 0.3, off);
        vec4 mv = viewMatrix * vec4(world, 1.0);
        float depth = -mv.z;
        gl_PointSize = clamp(0.04 * aSeed.x * uScale / max(depth, 0.1), 1.0, 12.0);
        // Too close they would be big blurry blobs, too far just noise: fade both.
        float fade = smoothstep(1.0, 3.5, depth) * (1.0 - smoothstep(uFar * 0.55, uFar, depth));
        float glint = 0.7 + 0.3 * sin(uTime * 1.4 + aSeed.y * 40.0);   // catching the light as it tumbles
        float edge = smoothstep(0.0, 0.08, p.y) * smoothstep(1.0, 0.85, p.y);
        vAlpha = beam * fade * glint * edge * aSeed.w;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uSprite;
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float a = texture2D(uSprite, gl_PointCoord).a * vAlpha * 0.85;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a * 3.0, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  dust.frustumCulled = false;            // the motes move in the shader, beyond their starting box
  dust.raycast = () => {};               // never picked or clicked
  dust.renderOrder = 10;
  scene.add(dust);
  app.overlays.push(dust);               // no ambient-occlusion shadow from the dust

  function placeDust(center, r) {
    dustUniforms.uCenter.value.set(center.x, 0, center.z);
    dustUniforms.uSpan.value.set(r * 0.85, r * 0.7 + 2, r * 0.85);
    dustUniforms.uBeamAt.value.copy(sun.target.position).y += r * 0.3;
    dustUniforms.uBeamR.value = r * 0.5;
    dustUniforms.uFar.value = r * 4 + 20;
  }

  /* ---------------------------------------------------------- frame */

  // picture: a still for saving. Bloom is left out there, because its glow would
  // spill a faint haze over the see-through background.
  app.renderFrame = (picture = false) => {
    fitShadow();
    // Dust only in the 3D view: not in Fast mode, the flat Blueprint plan or saved pictures.
    dust.visible = level > 0 && !picture && !app.blueprint?.on && !app.scape?.active;   // scapes bring their own air
    dustUniforms.uTime.value = performance.now() / 1000;
    dustUniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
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
    composer,                            // graphics-ultra.js adds depth of field to it
    resize,                              // after changing the renderer's pixel ratio (4K pictures)
    get mode() { return mode; },
    get level() { return level; },
    set: setMode,
    refresh: apply,          // after Blueprint turns on or off
    passes: { ao, bloom },
  };
}
