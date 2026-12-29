// Studio finish for the 3D view: soft contact shadows in corners and crevices
// (ambient occlusion), a gentle glow on bright highlights (bloom), and crisp
// shadows that follow the model.
//
// The view is never drawn below the screen's own resolution (frame-loop.js adds pixels when there is time to spare). On slower computers it steps down
// the effects, how often shadows are redrawn and how far away detail goes, never the sharpness:
// drawing fewer pixels only blurred the picture and saved next to nothing.
// Settings → Graphics can pin it to Ultra ('high') or Performance ('fast').

import * as THREE from 'three';
import { buildDetail } from './detail.js';
import { warmPlain } from './frame-loop.js';

// The screen effects are extras: if one cannot be downloaded, the app still opens and draws plainly.
const [EffectComposer, RenderPass, GTAOPass, GlowPass, OutputPass] = await Promise.all(
  ['EffectComposer', 'RenderPass', 'GTAOPass', 'UnrealBloomPass', 'OutputPass'].map((n) => import(`three/addons/postprocessing/${n}.js`).then((m) => m[n]).catch(() => null)));

const merging = import('postprocessing').catch(() => null);      // one finishing pass in place of three (see "finish" below)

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
  const output = new OutputPass();
  composer.addPass(output);

  /* ------------------------------------------- one finishing pass */

  // Glow, ACES tone mapping and the lens finish (vignette and grain, lens.js) in a single full-screen draw, where
  // the older passes need three. The older ones stay: they draw saved pictures, and everything if this cannot load.
  let finish = null;
  merging.then((P) => {
    if (!P) return;
    class Film extends P.Effect {
      constructor() {
        super('Film', `uniform float uVig, uGrain, uTick;
          float speck(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
            vec2 c = uv - 0.5;
            vec3 col = inputColor.rgb * (1.0 - uVig * smoothstep(0.12, 0.62, dot(c, c)));
            float n = speck(uv * resolution + fract(uTick) * 91.7) - 0.5;
            col += n * uGrain * (0.25 + col) * (1.25 - dot(col, vec3(0.299, 0.587, 0.114)));
            outputColor = vec4(max(col, vec3(0.0)), inputColor.a);
          }`, { uniforms: new Map([['uVig', new THREE.Uniform(0)], ['uGrain', new THREE.Uniform(0)], ['uTick', new THREE.Uniform(0)]]) });
      }
    }
    const make = (glow) => {
      const film = new Film(), effects = [];
      const light = glow && new P.BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.6, luminanceSmoothing: 0.2, intensity: 0.3, radius: 0.6, levels: 5 });
      if (light) effects.push(light);
      const inner = new P.EffectPass(camera, ...effects, new P.ToneMappingEffect({ mode: P.ToneMappingMode.ACES_FILMIC }), film);
      inner.initialize(renderer, true, THREE.HalfFloatType);
      return {
        merged: true, film, light, enabled: false, needsSwap: true, clear: false, renderToScreen: false,
        setSize(w, h) { inner.setSize(w, h); },
        render(r, write, read, dt) { const auto = r.autoClear; r.autoClear = false; inner.render(r, read, this.renderToScreen ? null : write, dt ?? 0.016); r.autoClear = auto; },
        dispose() { inner.dispose(); },
      };
    };
    finish = [make(false), make(true)];
    finish.forEach((p) => composer.addPass(p));
    resize();
  }).catch((error) => { finish = null; console.warn('studio.js: keeps the separate finishing passes', error); });

  // Draws one frame, through the merged pass when it can.
  function drawFrame(picture) {
    const lens = composer.passes.find((p) => p.uniforms?.uVig);
    const merged = finish && !picture && app.peak?.on ? finish[bloom.enabled ? 1 : 0] : null;
    if (!merged) { composer.render(); return; }
    if (composer.passes.at(-1) !== finish[1]) for (const p of finish) { composer.passes.splice(composer.passes.indexOf(p), 1); composer.passes.push(p); }   // always last
    const was = [bloom.enabled, output.enabled, lens?.enabled], film = merged.film.uniforms;
    if (merged.light) { merged.light.intensity = bloom.strength * 2.1; merged.light.luminanceMaterial.threshold = bloom.threshold; merged.light.mipmapBlurPass.radius = 0.45 + bloom.radius * 0.6; }
    film.get('uVig').value = lens?.enabled ? lens.uniforms.uVig.value : 0;
    film.get('uGrain').value = lens?.enabled ? lens.uniforms.uGrain.value : 0;
    film.get('uTick').value = performance.now() / 1000;
    bloom.enabled = output.enabled = false;
    if (lens) lens.enabled = false;
    merged.enabled = true;
    try { composer.render(); } finally {
      merged.enabled = false;
      [bloom.enabled, output.enabled] = was;
      if (lens) lens.enabled = was[2];
    }
  }

  /* ---------------------------------------------------------- sizes */

  function resize() {
    const size = renderer.getSize(new THREE.Vector2());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
    bloom.resolution.set(size.x / 2, size.y / 2);
  }
  new ResizeObserver(resize).observe(renderer.domElement);
  resize();

  /* -------------------------------------------------------- quality */

  let mode = localStorage.getItem(KEY) || 'auto';
  // Steps from the full look to the lightest. level: 3 all effects, 2 no AO or reflections, 1 no bloom, 0 plain.
  // samples: edge smoothing. shadow: frames between shadow redraws on an open map, map: how finely they are drawn. detail: how far away its fine versions go.
  const STEPS = [
    { level: 3, samples: 4, shadow: 2, map: 2048, detail: 1 },
    { level: 3, samples: 2, shadow: 3, map: 2048, detail: 0.8 },
    { level: 2, samples: 2, shadow: 4, map: 2048, detail: 0.6 },
    { level: 1, samples: 2, shadow: 5, map: 1024, detail: 0.45 },
    { level: 0, samples: 2, shadow: 6, map: 1024, detail: 0.3 },
  ];
  const LIGHTEST = STEPS.length - 1;
  let step = mode === 'fast' ? LIGHTEST : 0, level = STEPS[step].level;
  let goodFor = 0, tried = 0, onMap = null;      // Automatic: how long it has been smooth, when a richer step may be tried again, and the map it was judged on
  let shadowBeat = 0;
  // The lightest step draws straight to the screen, and the first change to it makes the browser prepare every material
  // again (seconds, on a city). So the step an open map settled on is remembered for a day and the next one starts there.
  const MAP_KEY = 'techsparxMapStep', DAY = 864e5;
  const mapStep = () => { const [at, when] = (localStorage.getItem(MAP_KEY) || '').split('@').map(Number); return Date.now() - when < DAY && at > 0 ? Math.min(LIGHTEST, at) : 0; };
  function apply() {
    const now = STEPS[step];
    level = now.level;
    ao.enabled = level >= 3;
    bloom.enabled = level >= 2 && !app.blueprint?.on;
    for (const t of [composer.renderTarget1, composer.renderTarget2]) if (t.samples !== now.samples) { t.samples = now.samples; t.dispose(); }
    const size = mode === 'fast' ? 1024 : app.openMap ? now.map : 2048;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; shadowBeat = 0; }
  }
  apply();

  // Average frame time. Too slow for 60 pictures a second: go one step lighter (two when it is far off). After ten
  // smooth seconds it tries a richer step again, and waits a minute before the next try if that was too much.
  let frames = 0, spent = 0, hiccups = 0, plain = '', last = performance.now();
  function watch() {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (mode !== 'auto' || document.hidden || dt > 250) return;   // a hidden tab or a pause is not slowness
    if (onMap !== app.openMap) { onMap = app.openMap; frames = spent = goodFor = tried = 0; step = onMap ? mapStep() : 0; apply(); return; }     // a new place is judged afresh
    // building something new holds up a frame or two; that says nothing about the next ones
    if (dt > 70 && frames && dt > (spent / frames) * 3 && ++hiccups < 6) return;
    frames++;
    spent += dt;
    if (frames < 45) return;
    const average = spent / frames;
    frames = spent = hiccups = 0;
    if ((average > 20 || app.frame?.watch.ms > 16.6) && app.frame?.sharp.relax(now)) return;      // extra pixels go before any effect does
    if (average > 20) {
      if (goodFor < 3 && tried) tried = now + 60000;
      goodFor = 0;
      const next = Math.min(LIGHTEST, step + (average > 28 ? 2 : 1));
      if (next === LIGHTEST && plain !== 'ready') {                   // its shaders are built first, without holding up the view
        if (step < LIGHTEST - 1) { step = LIGHTEST - 1; apply(); }
        warm();
        return;
      }
      if (step < LIGHTEST) { step = next; apply(); if (onMap) localStorage.setItem(MAP_KEY, `${step}@${Date.now()}`); }
    } else if (++goodFor > 13 && step > (onMap && step === LIGHTEST ? LIGHTEST : 0) && now > tried) { step--; tried = 1; goodFor = 0; apply(); }
  }

  const warm = () => { if (!plain) { plain = 'coming'; warmPlain(app).catch(() => {}).then(() => { plain = 'ready'; if (mode === 'fast' && step < LIGHTEST) { step = LIGHTEST; apply(); } }); } };

  function setMode(next) {
    mode = next;
    localStorage.setItem(KEY, next); localStorage.removeItem(MAP_KEY);
    step = next === 'fast' ? (plain === 'ready' ? LIGHTEST : LIGHTEST - 1) : 0;      // corner shadows and glow go at once, the last step when its shaders are built
    if (next === 'fast') warm();
    goodFor = tried = 0;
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
  const eye = new THREE.Vector3(), turnTo = new THREE.Matrix4(), turnBack = new THREE.Matrix4(), ORIGIN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function followShadow(from) {
    // drawing a whole city into the shadow is costly: once every few frames is enough, and never again for the later screen passes
    sun.shadow.autoUpdate = false;
    if (shadowBeat++ % STEPS[step].shadow) return;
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
    sun.shadow.bias = -0.0002;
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
    if (level === 0) renderer.render(scene, camera);
    else drawFrame(picture);
    bloom.enabled = glow;
    if (!picture) watch();
  };

  // Settings → Graphics
  const select = document.querySelector('#qualitySelect');
  document.querySelector('#settingsBtn').addEventListener('click', () => { select.value = mode; });
  select.addEventListener('change', () => {
    setMode(select.value);
    app.toast({ auto: 'Graphics: automatic', high: 'Graphics: Ultra', fast: 'Graphics: Performance' }[select.value]);
  });

  app.graphics = {
    composer,                            // graphics-ultra.js adds depth of field to it
    resize,                              // after changing the renderer's pixel ratio (4K pictures)
    get mode() { return mode; },
    get rich() { return step === 0; },     // nothing has been turned down
    get level() { return level; },
    get lightest() { return mode !== 'auto' || step === LIGHTEST; },      // nothing left to turn down but pixels (frame-loop.js)
    get detail() { return STEPS[step].detail; },      // open-world.js, open-world-city.js and crowd.js bring their fine versions closer by this much
    get merged() { return !!finish && !!app.peak?.on; },
    set: setMode,
    refresh: apply,          // after Blueprint turns on or off
    passes: { ao, bloom },
  };
}
