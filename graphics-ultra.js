// Studio graphics, turned up:
//   Contact shadows   a soft dark patch right under things that touch the floor
//   Lighting presets  the three-point rig (key, rim, fill) as Studio, Dramatic, Soft or Sunset
//   Glow              only very bright (glowing) surfaces bloom, so neon looks like neon
//   Depth of field    off unless someone turns it on in the Look panel: the whole view stays sharp
//   Material studio   presets (Brushed Metal, Frosted Glass, Car Paint, Clay, Neon, Carbon
//                     Fiber, Matte Plastic) with sliders for metal, roughness, glass,
//                     clear coat and glow, fine surface detail, and wear and wetness
// Tone mapping (ACES) and ambient occlusion were already on: see look.js and studio.js.

import * as THREE from 'three';
const BokehPass = await import('three/addons/postprocessing/BokehPass.js').then((m) => m.BokehPass).catch(() => null);   // no lens blur without it
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';
import { microTexture, finishName } from './look.js';
import { FACTORY } from './gloss-materials.js';

const STORE = 'techsparx.look';

/* ------------------------------------------------------- detail textures */

// The same layout as look.js's grain: red/green tilt the light (tiny bumps), blue wobbles roughness.
function detailTexture(kind) {
  if (kind === 'fine' || kind === 'clay' || !kind) return microTexture();
  detailTexture.cache ??= {};
  if (detailTexture.cache[kind]) return detailTexture.cache[kind];
  const size = 256;
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const height = new Float32Array(size * size), rough = new Float32Array(size * size);
  if (kind === 'brushed') {
    // long thin scratches running one way
    const rows = Float32Array.from({ length: size }, rnd);
    for (let y = 0; y < size; y++) {
      const drift = rnd() * size;
      for (let x = 0; x < size; x++) {
        const along = Math.sin((x + drift) / size * Math.PI * 2 * (1 + (y % 3))) * 0.15;
        height[y * size + x] = rows[y] * 0.85 + along;
        rough[y * size + x] = 0.5 + (rows[(y + 7) % size] - 0.5) * 0.6;
      }
    }
  } else if (kind === 'weave') {
    // a 2x2 twill: bundles of fibre over and under, like carbon fibre cloth
    const cells = 8, cell = size / cells;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
        const across = ((cx + cy) % 4) < 2;
        const u = (across ? y : x) % cell / cell;
        const bundle = Math.sin(u * Math.PI);
        const fibre = Math.sin(((across ? x : y) / size) * Math.PI * 2 * 48) * 0.08;
        height[y * size + x] = bundle * 0.9 + fibre;
        rough[y * size + x] = across ? 0.3 : 0.7;
      }
    }
  } else if (kind === 'flake') {
    // metal flakes in car paint: each one tilted a little, so it glints on its own
    const grid = 64, cell = size / grid;
    const tilt = Array.from({ length: grid * grid }, () => [rnd() - 0.5, rnd() - 0.5, rnd()]);
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = tilt[Math.floor(y / cell) * grid + Math.floor(x / cell)];
        const i = (y * size + x) * 4;
        data[i] = 128 + t[0] * 150; data[i + 1] = 128 + t[1] * 150; data[i + 2] = t[2] * 255; data[i + 3] = 255;
      }
    }
    return (detailTexture.cache[kind] = finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat)));
  }
  const data = new Uint8Array(size * size * 4);
  const h = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + (h(x + 1, y) - h(x - 1, y)) * 4 * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + (h(x, y + 1) - h(x, y - 1)) * 4 * 127));
      data[i + 2] = Math.max(0, Math.min(255, rough[y * size + x] * 255));
      data[i + 3] = 255;
    }
  }
  return (detailTexture.cache[kind] = finish(new THREE.DataTexture(data, size, size, THREE.RGBAFormat)));
}
function finish(t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/* --------------------------------------------------------- material presets */

// The sliders: metal, roughness, glass (transmission), clear coat, glow (emission).
// The rest comes with the preset: detail is the surface grain, [tiles, bump, roughness wobble].
export const PRESETS = {
  brushed: { label: 'Brushed Metal', metalness: 1, roughness: 0.3, transmission: 0, clearcoat: 0, emission: 0, detail: 'brushed', grain: [14, 0.05, 0.3], ccRough: 0.2 },
  glass: { label: 'Frosted Glass', metalness: 0, roughness: 0.22, transmission: 1, clearcoat: 0.4, emission: 0, detail: 'fine', grain: [10, 0.02, 0.25], thickness: 0.6, ior: 1.5, ccRough: 0.1 },
  carpaint: { label: 'Car Paint', metalness: 0.55, roughness: 0.38, transmission: 0, clearcoat: 1, emission: 0, detail: 'flake', grain: [60, 0.05, 0.35], ccRough: 0.02 },
  clay: { label: 'Clay', metalness: 0, roughness: 0.82, transmission: 0.12, clearcoat: 0, emission: 0, detail: 'clay', grain: [6, 0.09, 0.2], thickness: 1.5, sheen: 0.6, ccRough: 0.3 },
  neon: { label: 'Neon Glow', metalness: 0, roughness: 0.35, transmission: 0, clearcoat: 0.4, emission: 4, detail: 'fine', grain: [9, 0.01, 0.05], ccRough: 0.1 },
  carbon: { label: 'Carbon Fiber', metalness: 0.3, roughness: 0.34, transmission: 0, clearcoat: 1, emission: 0, detail: 'weave', grain: [5, 0.05, 0.4], tint: 0.28, ccRough: 0.04 },
  matte: { label: 'Matte Plastic', metalness: 0, roughness: 0.78, transmission: 0, clearcoat: 0, emission: 0, detail: 'fine', grain: [9, 0.03, 0.12], ccRough: 0.3 },
  skin: { label: 'Realistic Skin', metalness: 0, roughness: 0.5, transmission: 0.06, clearcoat: 0.18, emission: 0, detail: 'clay', grain: [26, 0.045, 0.16], thickness: 1.2, ior: 1.4, sheen: 0.35, ccRough: 0.42 },
  eyes: { label: 'Wet Eyes', metalness: 0, roughness: 0.12, transmission: 0, clearcoat: 1, emission: 0, detail: 'fine', grain: [10, 0.004, 0.04], ior: 1.376, ccRough: 0.02 },
  clearglass: { label: 'Clear Glass', metalness: 0, roughness: 0.03, transmission: 1, clearcoat: 1, emission: 0, detail: 'fine', grain: [10, 0.002, 0.02], thickness: 0.4, ior: 1.52, ccRough: 0.01 },
  stone: { label: 'Stone', metalness: 0, roughness: 0.9, transmission: 0, clearcoat: 0, emission: 0, detail: 'clay', grain: [4, 0.16, 0.3], ccRough: 0.4 },
  wood: { label: 'Wood', metalness: 0, roughness: 0.62, transmission: 0, clearcoat: 0.15, emission: 0, detail: 'brushed', grain: [5, 0.11, 0.28], ccRough: 0.35 },
};
const SLIDERS = [
  { key: 'metalness', label: 'Metallic', max: 1, step: 0.01 },
  { key: 'roughness', label: 'Roughness', max: 1, step: 0.01 },
  { key: 'transmission', label: 'Glass (see-through)', max: 1, step: 0.01 },
  { key: 'clearcoat', label: 'Clear coat', max: 1, step: 0.01 },
  { key: 'emission', label: 'Glow', max: 8, step: 0.1 },
  { key: 'wear', label: 'Wear and dust', max: 1, step: 0.01 },
  { key: 'wet', label: 'Wet', max: 1, step: 0.01 },
];

/* --------------------------------------------------------------- lighting */

const RIGS = {
  studio: { label: 'Studio', key: 1, rim: 1, fill: 1, env: 1, keyColor: null },
  dramatic: { label: 'Dramatic', key: 1.35, rim: 2.2, fill: 0.25, env: 0.45, keyColor: 0xfff1e0 },
  soft: { label: 'Soft daylight', key: 0.55, rim: 0.5, fill: 1.8, env: 1.35, keyColor: 0xf4f8ff },
  sunset: { label: 'Sunset', key: 1.15, rim: 1.6, fill: 0.6, env: 0.7, keyColor: 0xffb070 },
};

export function initGraphicsUltra(app) {
  const { $, state, world, scene, camera, renderer, sun, rim, fill } = app;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
  const prefs = { contact: true, contactStrength: 0.55, dof: false, blur: 0.4, glow: 0.14, rig: 'studio', exposure: 1, ...saved };
  if (prefs.v !== 2) { prefs.dof = false; prefs.v = 2; }      // it used to start switched on, and was saved that way by any change in this panel
  const save = () => localStorage.setItem(STORE, JSON.stringify(prefs));

  /* ------------------------------------------------------ contact shadows */

  // Seen from just under the floor looking up: anything close to the floor shows as
  // dark, fading with height. Blurred twice, then laid on the floor.
  const CS = 512, HEIGHT = 2.4;
  const rt = new THREE.WebGLRenderTarget(CS, CS), rtBlur = new THREE.WebGLRenderTarget(CS, CS);
  rt.texture.generateMipmaps = rtBlur.texture.generateMipmaps = false;
  const shadowGroup = new THREE.Group();
  shadowGroup.position.y = 0.003;
  scene.add(shadowGroup);
  const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2);
  const plane = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ map: rt.texture, transparent: true, opacity: prefs.contactStrength, depthWrite: false }));
  plane.renderOrder = 1;
  plane.raycast = () => {};
  shadowGroup.add(plane);
  const blurPlane = new THREE.Mesh(planeGeo);
  blurPlane.visible = false;
  shadowGroup.add(blurPlane);
  const shadowCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, HEIGHT);
  shadowCam.rotation.x = Math.PI / 2;
  shadowGroup.add(shadowCam);
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.darkness = { value: 1.5 };
    shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace(
      'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
      'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );')}`;
  };
  depth.depthTest = depth.depthWrite = false;
  const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader), vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
  hBlur.depthTest = vBlur.depthTest = false;

  function blur(amount) {
    blurPlane.visible = true;
    blurPlane.material = hBlur;
    hBlur.uniforms.tDiffuse.value = rt.texture;
    hBlur.uniforms.h.value = amount / 256;
    renderer.setRenderTarget(rtBlur);
    renderer.render(blurPlane, shadowCam);
    blurPlane.material = vBlur;
    vBlur.uniforms.tDiffuse.value = rtBlur.texture;
    vBlur.uniforms.v.value = amount / 256;
    renderer.setRenderTarget(rt);
    renderer.render(blurPlane, shadowCam);
    blurPlane.visible = false;
  }

  let shadowSig = '', shadowFrame = 0;
  const area = new THREE.Box3();
  function contactShadows() {
    const on = prefs.contact && !app.blueprint?.on && !app.scape?.active && (app.graphics?.level ?? 3) > 0 && !app.walking;
    plane.visible = on;
    if (!on) return;
    // only redrawn when something moved (or now and then, for things that animate)
    let sig = world.children.length * 7919 + (+app.revision || 0) * 104729;
    for (const o of world.children) { const e = o.matrixWorld.elements; sig = (sig * 31 + Math.round((e[12] + e[13] * 3 + e[14] * 7 + e[0] + e[5] + e[10] + e[1]) * 1000) * 2 + +o.visible) % 9007199254740881; }
    if (sig === shadowSig && ++shadowFrame % 30) return;
    shadowSig = sig;
    area.makeEmpty();
    for (const o of world.children) if (o.visible && !o.userData.hole) area.expandByObject(o);
    if (area.isEmpty()) { plane.visible = false; return; }
    const c = area.getCenter(new THREE.Vector3()), s = area.getSize(new THREE.Vector3());
    const w = Math.max(s.x, s.z) * 1.4 + 3;
    shadowGroup.position.set(c.x, 0.003, c.z);
    plane.scale.set(w, -1, w);
    blurPlane.scale.set(w, -1, w);
    Object.assign(shadowCam, { left: -w / 2, right: w / 2, top: w / 2, bottom: -w / 2 });
    shadowCam.updateProjectionMatrix();
    shadowGroup.updateMatrixWorld(true);

    // draw only the creation, in the dark depth material
    const hidden = [];
    // lights stay on: switching them would make every material check its shader again
    for (const o of scene.children) if (o !== world && o.visible && !o.isLight) { o.visible = false; hidden.push(o); }
    const holes = world.children.filter((o) => o.visible && o.userData.hole);
    holes.forEach((o) => { o.visible = false; });
    const bg = scene.background, fog = scene.fog, alpha = renderer.getClearAlpha(), auto = renderer.shadowMap.autoUpdate;
    scene.background = null; scene.fog = null;
    scene.overrideMaterial = depth;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(rt);
    renderer.clear();
    if (app.withSolids) app.withSolids(() => renderer.render(scene, shadowCam)); else renderer.render(scene, shadowCam);
    scene.overrideMaterial = null;
    blur(1.6);
    blur(0.6);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    renderer.shadowMap.autoUpdate = auto;
    scene.background = bg; scene.fog = fog;
    hidden.forEach((o) => { o.visible = true; });
    holes.forEach((o) => { o.visible = true; });
  }

  /* ---------------------------------------------------------- depth of field */

  const graphics = app.graphics;
  const bokeh = BokehPass && new BokehPass(scene, camera, { focus: 10, aperture: 0.002, maxblur: 0.012 });
  if (bokeh) bokeh.enabled = false;
  if (graphics?.composer && bokeh) {
    const passes = graphics.composer.passes;
    graphics.composer.insertPass(bokeh, Math.max(1, passes.length - 1));   // just before the final output
  }
  let focus = 10;
  const focusRay = new THREE.Raycaster();
  function autofocus(dt) {
    if (!bokeh) return;
    // Fast mode has no post-processing at all; with Automatic, the blur is the first thing to go
    bokeh.enabled = prefs.dof && !!graphics?.composer && (graphics.level ?? 3) >= 2 && !app.walking && !app.openMap && app.scape?.id !== 'courtyard' && !app.blueprint?.on;      // a whole world stays sharp to the horizon
    if (!bokeh.enabled) return;
    // the picked shape, else the shape under the pointer (lens.js), else the middle of the view
    let point = null;
    const hovered = app.lens?.hover?.parent === world ? app.lens.hover : null;
    if (state.selected?.parent === world) point = app.worldBox(state.selected).getCenter(new THREE.Vector3());
    else if (hovered) point = app.worldBox(hovered).getCenter(new THREE.Vector3());
    else {
      focusRay.setFromCamera(new THREE.Vector2(0, 0), camera);
      point = focusRay.intersectObjects(world.children.filter((o) => o.visible), false)[0]?.point ?? app.controls.target.clone();
    }
    const want = Math.max(0.5, -point.clone().applyMatrix4(camera.matrixWorldInverse).z);
    focus = 1 / (1 / focus + (1 / want - 1 / focus) * Math.min(1, dt * 7));      // eased the way a lens turns, so near things come sharp as fast as far ones
    bokeh.uniforms.focus.value = focus;
    // f-stop: the opening grows as the number falls, so the blur goes with 1 / f squared
    const f = app.lens?.fstop ?? 2.2;
    bokeh.uniforms.aperture.value = 0.0121 / (f * f) * (0.6 + prefs.blur);
    bokeh.uniforms.maxblur.value = THREE.MathUtils.clamp(0.03 / f, 0.004, 0.02);
  }

  /* ------------------------------------------------- glow and lighting rig */

  const base = { key: sun.intensity, rim: rim.intensity, fill: fill.intensity, keyColor: sun.color.clone(), env: scene.environmentIntensity };
  function applyRig() {
    if (app.scape?.active) return;                 // a scape brings its own sky and sun
    const r = RIGS[prefs.rig] ?? RIGS.studio;
    sun.intensity = base.key * r.key;
    rim.intensity = base.rim * r.rim;
    fill.intensity = base.fill * r.fill;
    sun.color.copy(r.keyColor ? new THREE.Color(r.keyColor) : base.keyColor);
    scene.environmentIntensity = base.env * r.env;
    renderer.toneMappingExposure = prefs.exposure;
  }
  let glowing = false;
  function applyGlow() {
    const bloom = graphics?.passes?.bloom;
    if (!bloom) return;
    // with glowing things in the scene, only really bright light blooms, and more strongly
    bloom.strength = glowing ? Math.max(prefs.glow, 0.55) : prefs.glow;
    bloom.threshold = glowing ? 2.2 : 1.6;
    bloom.radius = glowing ? 0.55 : 0.32;
  }

  /* -------------------------------------------------------- material studio */

  const canDress = (o) => o?.parent === world && o.isMesh && !o.userData.hole && !o.userData.person && o.material?.isMeshPhysicalMaterial;
  const white = new THREE.Color(1, 1, 1), dust = new THREE.Color(0.86, 0.82, 0.74);
  function dress(obj) {
    const p = obj.userData.pbr, m = obj.material, u = m.userData.wiggle;
    const pre = PRESETS[p.preset] ?? FACTORY[p.preset] ?? {};
    // a finish with a color of its own covers the color painted on the shape
    if (m.vertexColors !== !pre.color) { m.vertexColors = !pre.color; m.needsUpdate = true; }
    const rough = THREE.MathUtils.clamp(p.roughness + p.wear * 0.35 * (1 - p.roughness) - p.wet * 0.75 * p.roughness, 0.03, 1);
    m.metalness = p.metalness * (1 - p.wear * 0.3);
    m.roughness = rough;
    m.transmission = p.transmission;
    m.thickness = pre.thickness ?? 0.5;
    m.ior = pre.ior ?? 1.5;
    m.clearcoat = Math.max(p.clearcoat, p.wet);
    m.clearcoatRoughness = THREE.MathUtils.lerp(pre.ccRough ?? 0.12, 0.02, p.wet);
    m.sheen = pre.sheen ?? 0;
    if (pre.sheen) m.sheenColor.setRGB(1, 0.95, 0.9);
    if (p.transmission > 0) m.attenuationColor.copy(app.colorOf(obj)).lerp(white, 0.4); else m.attenuationColor.set(0xffffff);
    m.attenuationDistance = p.transmission > 0 ? 2 : Infinity;
    // darker when wet, dustier when worn
    (pre.color ? m.color.set(pre.color) : m.color.copy(white)).multiplyScalar(pre.tint ?? 1).lerp(dust, p.wear * 0.45).multiplyScalar(1 - p.wet * 0.35);
    if (u?.uMicro) {
      u.uMicro.value = detailTexture(pre.detail);
      const g = pre.grain ?? [9, 0.045, 0.14];
      u.uMicroSet.value.set(g[0], g[1] * (1 + p.wear * 2.5) * (1 - p.wet * 0.6), g[2] + p.wear * 0.2);
    }
    // keeps look.js from putting its own finish back the next time it runs
    m.userData.finish = finishName(obj);
    m.userData.pbrSig = sigOf(obj);
  }
  function undress(obj) {
    const m = obj.material, u = m.userData.wiggle;
    if (u?.uMicro) u.uMicro.value = microTexture();
    Object.assign(m, { transmission: 0, sheen: 0, emissiveIntensity: 1 });
    app.highlight(obj, obj === state.selected || state.extra.has(obj));
    m.color.set(0xffffff);
    m.attenuationDistance = Infinity;
    m.userData.finish = null;
    m.userData.pbrSig = null;
    app.applyLook(obj);
  }
  const sigOf = (obj) => JSON.stringify(obj.userData.pbr);

  let scan = 0;
  app.frameHooks.push((dt) => {
    contactShadowsDue = true;
    autofocus(dt);
    let glowNow = false;
    for (const o of world.children) {
      const p = o.userData.pbr;
      if (!p) { if (o.material?.userData?.pbrSig) undress(o); continue; }
      if (!canDress(o)) continue;
      // (applyLook brings the painted color back, so a finish with its own color is checked for that too)
      if (o.material.userData.pbrSig !== sigOf(o) || (FACTORY[p.preset]?.color && o.material.vertexColors)) dress(o);
      // glow is set every frame, because picking a shape tints its glow for a moment
      if (p.emission > 0.01) {
        o.material.emissive.copy(app.colorOf(o));
        o.material.emissiveIntensity = p.emission;
        if (p.emission > 0.5 && o.visible) glowNow = true;
      } else if (o.material.emissiveIntensity !== 1) {
        o.material.emissiveIntensity = 1;
        app.highlight(o, o === state.selected || state.extra.has(o));     // back to the usual picked tint, or none
      }
    }
    if (glowNow !== glowing || ++scan % 60 === 0) { glowing = glowNow; applyGlow(); }
  });

  // Contact shadows are drawn just before each frame (and each saved picture).
  let contactShadowsDue = true;
  const baseRender = app.renderFrame;
  app.renderFrame = (picture) => {
    if (contactShadowsDue || picture) { contactShadows(); contactShadowsDue = false; }
    if (baseRender) baseRender(picture); else renderer.render(scene, camera);
  };

  /* ---------------------------------------------------- the material panel */

  const box = document.createElement('div');
  box.id = 'matBox';
  box.hidden = true;
  box.innerHTML = `<h3>Material</h3>
    <label class="picker">Factory Finish
      <select id="factoryFinish" style="min-width:0;max-width:62%" data-tip="A ready-made studio finish. Electronics keep their contacts, labels and screens.">
        <option value="">Original</option>
        ${Object.entries(FACTORY).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('')}
      </select></label>
    <div class="mat-presets">
      <button type="button" data-preset="" data-tip="The normal finish for this kind of thing.">Default</button>
      ${Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-preset="${k}" class="mat-${k}">${p.label}</button>`).join('')}
    </div>
    <div class="mat-sliders">${SLIDERS.map((s) => `<label class="field">${s.label}<output></output>
      <input type="range" data-key="${s.key}" min="0" max="${s.max}" step="${s.step}"></label>`).join('')}</div>`;
  $('#picked').append(box);
  const sliders = box.querySelector('.mat-sliders');
  const targets = () => (state.selected ? [state.selected, ...state.extra] : []).filter(canDress);

  function drawPanel() {
    const list = targets();
    box.hidden = !list.length;
    if (!list.length) return;
    const p = list[0].userData.pbr;
    box.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', (p?.preset ?? '') === b.dataset.preset));
    sliders.hidden = !p;
    box.querySelector('#factoryFinish').value = FACTORY[p?.preset] ? p.preset : '';
    if (!p) return;
    for (const input of sliders.querySelectorAll('input')) {
      if (document.activeElement !== input) input.value = p[input.dataset.key];
      input.previousElementSibling.textContent = (+input.value).toFixed(input.dataset.key === 'emission' ? 1 : 2);
    }
  }
  app.refreshHooks.push(drawPanel);

  function wearPreset(name) {
    if (!targets().length) return;
    app.pushUndo();
    for (const o of targets()) {
      if (!name) { delete o.userData.pbr; undress(o); continue; }
      const pre = PRESETS[name] ?? FACTORY[name];
      if (FACTORY[name] && o.userData.opacity < 0.99) { o.userData.opacity = 1; app.applyLook(o); }        // a factory finish is solid; the glass one bends light instead of fading
      o.userData.pbr = { preset: name, metalness: pre.metalness, roughness: pre.roughness, transmission: pre.transmission, clearcoat: pre.clearcoat, emission: pre.emission, wear: 0, wet: 0 };
      dress(o);
    }
    app.refreshInspector();
    if (name === 'neon' && (app.graphics?.level ?? 3) < 2) app.toast('Glow needs the Studio graphics setting (Settings, then Graphics).');
  }
  box.querySelector('.mat-presets').addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) wearPreset(b.dataset.preset); });
  box.querySelector('#factoryFinish').addEventListener('change', (e) => wearPreset(e.target.value));
  let sliding = false;
  sliders.addEventListener('input', (e) => {
    const input = e.target.closest('input');
    if (!input) return;
    if (!sliding) { app.pushUndo(); sliding = true; }
    for (const o of targets()) {
      if (!o.userData.pbr) continue;
      o.userData.pbr = { ...o.userData.pbr, [input.dataset.key]: +input.value };
    }
    input.previousElementSibling.textContent = (+input.value).toFixed(input.dataset.key === 'emission' ? 1 : 2);
  });
  sliders.addEventListener('change', () => { sliding = false; });

  /* ------------------------------------------------------ the Look panel */

  const lookBtn = document.createElement('button');
  lookBtn.type = 'button';
  lookBtn.id = 'lookBtn';
  lookBtn.setAttribute('aria-label', 'Lighting and camera effects');
  lookBtn.dataset.tip = 'Lighting, contact shadows, glow and depth of field.';
  lookBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
  $('#viewButtons')?.append(lookBtn);
  const panel = document.createElement('div');
  panel.className = 'look-panel';
  panel.hidden = true;
  panel.innerHTML = `<div class="look-head"><b>Look</b><button type="button" class="bl-x" aria-label="Close">×</button></div>
    <label class="picker">Lighting <select data-k="rig">${Object.entries(RIGS).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join('')}</select></label>
    <label class="field">Brightness<output></output><input type="range" data-k="exposure" min="0.5" max="1.8" step="0.01"></label>
    <label class="check"><input type="checkbox" data-k="contact"> Contact shadows</label>
    <label class="field">Shadow strength<output></output><input type="range" data-k="contactStrength" min="0.1" max="1" step="0.01"></label>
    <label class="field">Glow (bloom)<output></output><input type="range" data-k="glow" min="0" max="1.5" step="0.01"></label>
    <label class="check"><input type="checkbox" data-k="dof"> Depth of field (focuses on the picked shape)</label>
    <label class="field">Background blur<output></output><input type="range" data-k="blur" min="0" max="1" step="0.01"></label>
    <p class="note">ACES tone mapping and ambient occlusion are always on with Studio graphics.</p>`;
  $('#stage').append(panel);
  function drawLook() {
    for (const input of panel.querySelectorAll('[data-k]')) {
      const k = input.dataset.k;
      if (input.type === 'checkbox') input.checked = !!prefs[k]; else if (document.activeElement !== input) input.value = prefs[k];
      if (input.previousElementSibling?.tagName === 'OUTPUT') input.previousElementSibling.textContent = (+prefs[k]).toFixed(2);
    }
    lookBtn.classList.toggle('active', !panel.hidden);
  }
  panel.addEventListener('input', (e) => {
    const input = e.target.closest('[data-k]');
    if (!input) return;
    const k = input.dataset.k;
    prefs[k] = input.type === 'checkbox' ? input.checked : input.tagName === 'SELECT' ? input.value : +input.value;
    save();
    plane.material.opacity = prefs.contactStrength;
    shadowSig = '';
    applyRig();
    applyGlow();
    if (k === 'dof' && prefs.dof && !graphics?.composer) app.toast('Depth of field needs the Studio graphics setting.');
    if (k === 'rig' && app.scape?.active) app.toast('A scape has its own sun. Lighting presets work with no scape on.');
    drawLook();
  });
  const toggleLook = (on = panel.hidden) => { panel.hidden = !on; drawLook(); };
  lookBtn.addEventListener('click', () => toggleLook());
  panel.querySelector('.bl-x').addEventListener('click', () => toggleLook(false));
  app.closers.push(() => toggleLook(false));

  applyRig();
  applyGlow();
  drawLook();
  app.commands ??= [];
  app.commands.push(
    { name: 'Look: lighting and effects', run: () => toggleLook(true) },
    { name: 'Depth of field on/off', run: () => { prefs.dof = !prefs.dof; save(); drawLook(); app.toast(`Depth of field ${prefs.dof ? 'on' : 'off'}`); } },
    { name: 'Contact shadows on/off', run: () => { prefs.contact = !prefs.contact; save(); drawLook(); } },
    ...Object.entries(RIGS).map(([k, r]) => ({ name: `Lighting: ${r.label}`, run: () => { prefs.rig = k; save(); applyRig(); drawLook(); } })),
    ...Object.entries(PRESETS).map(([k, p]) => ({ name: `Material: ${p.label}`, run: () => box.querySelector(`[data-preset="${k}"]`)?.click() })),
  );
  app.look = { prefs, applyRig, PRESETS, contactPlane: shadowGroup };
}
