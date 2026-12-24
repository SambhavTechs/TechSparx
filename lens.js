// Camera and atmosphere, kept calm:
//   Lens          real wide-aperture depth of field. The f-stop (f/1.8 to f/8, default f/2.2)
//                 sets the blur, and the focus glides onto the picked shape, or onto
//                 whatever the pointer rests on. (The blur pass itself lives in graphics-ultra.js.)
//   Atmosphere    a sun-tinted haze that thickens with distance, a low ground mist that
//                 fades with height, and a few faint light shafts along the sun's direction
//   Finish        a gentle lens vignette, a hint of colour fringing at the edges and 1.5%
//                 sensor grain, drawn after tone mapping
//   Snap Grid     bottom right: Free, 0.1, 0.5, 1, 5 (floor squares) for moving things
//   Studio grid   F3: baseplate size and an infinite studio grid from 0.05 mm to 100 m
// Everything steps down by itself: Automatic keeps the lens finish and haze, Fast mode (no
// post-processing) leaves only the cheap haze, and saved pictures are never touched.

import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const STORE = 'techsparx.lens';
const MM = 0.1;                         // one floor unit prints as 10 mm
const SNAPS = [['Free', 0], ['0.1', 0.1], ['0.5', 0.5], ['1.0', 1], ['5.0', 5]];
const SPACINGS = [['0.05 mm', 0.05], ['0.5 mm', 0.5], ['1 mm', 1], ['1 cm', 10], ['10 cm', 100], ['1 m', 1000], ['10 m', 10000], ['100 m', 100000]];
const BASEPLATES = [12, 24, 48, 96, 200];

const LensShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.2 }, uFringe: { value: 0.0014 }, uGrain: { value: 0.015 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVig, uFringe, uGrain; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 shift = c * r2 * uFringe * 6.0;               // none in the middle, a hair at the corners
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = vec3(texture2D(tDiffuse, vUv + shift).r, base.g, texture2D(tDiffuse, vUv - shift).b);
      col *= 1.0 - uVig * smoothstep(0.12, 0.62, r2);
      float n = hash(vUv * uRes + fract(uTime) * 91.7) - 0.5;
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col += n * uGrain * (1.25 - luma);                 // a little stronger in the shadows, like film
      gl_FragColor = vec4(col, base.a);
    }`,
};

export function initLens(app) {
  const { $, scene, camera, renderer, sun, controls } = app;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
  const prefs = { fstop: 2.2, hover: true, atmosphere: true, finish: true, snap: 0.25, ...saved };
  const save = () => localStorage.setItem(STORE, JSON.stringify(prefs));
  const graphics = app.graphics;
  const level = () => graphics?.level ?? 3;
  const flat = () => app.blueprint?.on || app.walking;
  app.lens = { prefs, hover: null, get fstop() { return prefs.fstop; } };

  /* --------------------------------------------------------- lens finish */

  const lens = new ShaderPass(LensShader);
  lens.enabled = false;
  graphics?.composer?.addPass(lens);          // after the final output, so it works on what is seen

  /* ---------------------------------------------------------- hover focus */

  const pointer = new THREE.Vector2(9, 9);
  let pointerMoved = false;
  renderer.domElement.addEventListener('pointermove', (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    pointerMoved = true;
  });
  renderer.domElement.addEventListener('pointerleave', () => { app.lens.hover = null; pointerMoved = false; });
  const hoverRay = new THREE.Raycaster();
  let tick = 0;
  function updateHover() {
    if (!prefs.hover || !pointerMoved || ++tick % 5) return;
    pointerMoved = false;
    hoverRay.setFromCamera(pointer, camera);
    const hit = hoverRay.intersectObjects(app.world.children.filter((o) => o.visible && !o.userData.hole), false)[0];
    app.lens.hover = hit?.object ?? null;
  }

  /* ------------------------------------------------------------ atmosphere */

  const sky = new THREE.Color(0x3a4666);
  const fog = new THREE.FogExp2(sky.clone(), 0.011);
  const thickness = fog.density;
  const dirOfSun = () => app.sunDir ?? new THREE.Vector3().subVectors(sun.position, sun.target.position).normalize();

  // low ground mist: a wide ring that is thick at the floor and gone a little higher
  const mist = new THREE.Mesh(
    new THREE.CylinderGeometry(46, 46, 7, 48, 1, true),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      uniforms: { uColor: { value: sky.clone() }, uAmount: { value: 0.5 } },
      vertexShader: 'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAmount; varying float vY; void main() { gl_FragColor = vec4(uColor, uAmount * pow(clamp(1.0 - vY, 0.0, 1.0), 2.2)); }',
    }),
  );
  mist.position.y = 3.5;
  mist.renderOrder = -1;
  mist.raycast = () => {};

  // light shafts: long soft strips along the sun's direction, crossed so they read from any side
  const shaftTexture = (() => {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 128;
    const x = c.getContext('2d');
    const gx = x.createLinearGradient(0, 0, 32, 0);
    gx.addColorStop(0, 'rgba(255,255,255,0)'); gx.addColorStop(0.5, 'rgba(255,255,255,1)'); gx.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gx; x.fillRect(0, 0, 32, 128);
    x.globalCompositeOperation = 'destination-in';
    const gy = x.createLinearGradient(0, 0, 0, 128);
    gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.25, 'rgba(0,0,0,1)'); gy.addColorStop(0.75, 'rgba(0,0,0,0.5)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gy; x.fillRect(0, 0, 32, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shaftMaterial = new THREE.MeshBasicMaterial({ map: shaftTexture, color: 0xffe2c0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const shafts = new THREE.Group();
  const shaftGeo = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < 6; i++) {
    const w = 0.8 + Math.random() * 1.6;
    for (const turn of [0, Math.PI / 2]) {
      const strip = new THREE.Mesh(shaftGeo, shaftMaterial);
      strip.scale.set(w, 16, 1);
      strip.rotation.y = turn;
      strip.position.set((i - 2.5) * 1.7 + Math.random(), 0, (Math.random() - 0.5) * 6);
      strip.raycast = () => {};
      shafts.add(strip);
    }
  }
  shafts.raycast = () => {};
  const toSun = new THREE.Quaternion(), UPV = new THREE.Vector3(0, 1, 0);

  scene.add(mist, shafts);
  app.overlays.push(mist, shafts);                                 // never darkens or is darkened by ambient occlusion
  app.hiddenInPictures.push(() => { scene.fog = null; return [mist, shafts]; });

  function atmosphere(time) {
    const on = prefs.atmosphere && !flat() && !app.scape?.active;
    // Walking inside: clear air, but the fog itself stays. Taking it away would rebuild every material and freeze the view for seconds.
    const clearAir = prefs.atmosphere && app.walking && !app.blueprint?.on && !app.scape?.active;
    fog.density = clearAir ? 0 : thickness;
    scene.fog = on || clearAir ? fog : (scene.fog === fog ? null : scene.fog);
    mist.visible = on;
    shafts.visible = on && level() >= 2;
    if (!on) return;
    const d = dirOfSun();
    fog.color.copy(sky).lerp(sun.color, 0.12);                      // tinted by the sun
    mist.material.uniforms.uColor.value.copy(fog.color);
    mist.position.set(sun.target.position.x, 3.5, sun.target.position.z);
    toSun.setFromUnitVectors(UPV, d);
    shafts.quaternion.copy(toSun);
    shafts.position.copy(sun.target.position).addScaledVector(d, 7);
    shaftMaterial.opacity = 0.035 + 0.012 * Math.sin(time * 0.35);
  }

  /* -------------------------------------------------------------- frame */

  app.frameHooks.push(() => {
    updateHover();
    const time = performance.now() / 1000;
    atmosphere(time);
    LensShader.uniforms.uTime.value = time;
    const size = renderer.getSize(new THREE.Vector2());
    LensShader.uniforms.uRes.value.set(size.x, size.y);
    lens.enabled = prefs.finish && !flat() && level() >= 1 && !!graphics?.composer;
    LensShader.uniforms.uGrain.value = level() >= 2 ? 0.015 : 0.008;
    LensShader.uniforms.uFringe.value = level() >= 2 ? 0.0014 : 0;
  });
  // saved pictures are plain: no vignette, no grain over a see-through background
  const baseRender = app.renderFrame;
  app.renderFrame = (picture) => {
    const was = lens.enabled;
    if (picture) lens.enabled = false;
    baseRender?.(picture);
    lens.enabled = was;
  };

  /* ------------------------------------------------------------ Snap Grid */

  const stage = $('#stage');
  const snapBox = document.createElement('label');
  snapBox.className = 'snap-grid';
  snapBox.dataset.tip = 'Snap Grid: how far things jump when you move them.';
  snapBox.innerHTML = `<span>Snap</span><select aria-label="Snap grid">${SNAPS.map(([l, v]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
  stage.append(snapBox);
  const snapSelect = snapBox.querySelector('select');
  function setSnap(step, say = true) {
    prefs.snap = step;
    app.setSnapStep?.(step);
    save();
    const exact = SNAPS.find(([, v]) => v === step);
    if (exact) snapSelect.value = String(step);
    if (say) app.toast?.(step ? `Snap grid: ${step}` : 'Snap grid: free');
  }
  snapSelect.addEventListener('change', () => setSnap(+snapSelect.value));
  snapSelect.value = SNAPS.some(([, v]) => v === prefs.snap) ? String(prefs.snap) : '0.25';
  if (!SNAPS.some(([, v]) => v === prefs.snap)) {                  // the built-in 0.25 step
    snapSelect.insertAdjacentHTML('beforeend', '<option value="0.25">0.25</option>');
    snapSelect.value = '0.25';
  }
  setSnap(prefs.snap, false);

  /* ------------------------------------------- baseplate and studio grid */

  const grid = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: { uCell: { value: 1 }, uFade: { value: 400 } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
        uniform float uCell, uFade; varying vec3 vW;
        float line(vec2 p, float cell) {
          vec2 g = abs(fract(p / cell - 0.5) - 0.5) / max(fwidth(p / cell), vec2(1e-6));
          vec2 fw = fwidth(p / cell);
          return (1.0 - min(min(g.x, g.y), 1.0)) * (1.0 - smoothstep(0.25, 0.5, max(fw.x, fw.y)));
        }
        void main() {
          float d = length(vW.xz - cameraPosition.xz);
          float fine = line(vW.xz, uCell), big = line(vW.xz, uCell * 10.0);
          float a = max(fine * 0.22, big * 0.5) * (1.0 - smoothstep(uFade * 0.3, uFade, d));
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.45, 0.85, 1.0, a);
        }`,
    }),
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = -0.004;
  grid.visible = false;
  grid.renderOrder = -2;
  grid.raycast = () => {};
  grid.frustumCulled = false;
  scene.add(grid);
  app.overlays.push(grid);
  app.hiddenInPictures.push(() => [grid]);

  const farDefault = camera.far, maxDefault = controls.maxDistance;
  const studio = { infinite: false, cell: 10 / 10, plate: app.FLOOR_SIZE ?? 24 };
  const fmtMm = (mm) => (mm < 10 ? `${+mm.toPrecision(3)} mm` : mm < 1000 ? `${+(mm / 10).toPrecision(3)} cm` : `${+(mm / 1000).toPrecision(3)} m`);
  function applyStudio() {
    const FS = app.FLOOR_SIZE ?? 24;
    const k = studio.plate / FS;
    app.floor.scale.set(k, k, 1);
    app.grid.scale.set(k, 1, k);
    app.floorHalf = studio.infinite ? 5000 : studio.plate / 2;
    grid.visible = studio.infinite && !app.scape?.active;
    app.grid.visible = !studio.infinite && !app.blueprint?.on;
    grid.scale.setScalar(studio.infinite ? Math.max(4000, studio.cell * 400) : 1);
    grid.material.uniforms.uCell.value = studio.cell;
    const reach = Math.max(1, studio.cell / 1);
    camera.far = studio.infinite ? Math.max(farDefault, reach * 60) : farDefault;
    controls.maxDistance = studio.infinite ? Math.max(maxDefault, reach * 30) : Math.max(maxDefault, studio.plate * 3.5);
    grid.material.uniforms.uFade.value = Math.min(camera.far * 0.8, Math.max(400, studio.cell * 80));
    camera.updateProjectionMatrix();
    app.toast?.(studio.infinite ? `Infinite grid: ${fmtMm(studio.cell * 10)}` : `Baseplate: ${studio.plate} squares`);
  }
  const keepOff = () => { if (studio.infinite && app.blueprint?.on) grid.visible = false; };
  app.frameHooks.push(() => { if (studio.infinite) { grid.visible = !app.scape?.active && !app.blueprint?.on; grid.position.x = camera.position.x - (camera.position.x % Math.max(studio.cell * 10, 1)); grid.position.z = camera.position.z - (camera.position.z % Math.max(studio.cell * 10, 1)); } keepOff(); });

  /* -------------------------------------------------------- Look panel rows */

  const panel = document.querySelector('.look-panel');
  if (panel) {
    const card = document.createElement('details');
    card.className = 'look-card';
    card.open = true;
    card.innerHTML = `<summary>Camera lens</summary>
      <label class="field">Aperture f/<output></output><input type="range" data-l="fstop" min="1.8" max="8" step="0.1"></label>
      <label class="check"><input type="checkbox" data-l="hover"> Focus follows the pointer</label>
      <label class="check"><input type="checkbox" data-l="atmosphere"> Haze, ground mist and light shafts</label>
      <label class="check"><input type="checkbox" data-l="finish"> Vignette and film grain</label>`;
    panel.querySelector('.note')?.before(card);
    const draw = () => card.querySelectorAll('[data-l]').forEach((el) => {
      const k = el.dataset.l;
      if (el.type === 'checkbox') el.checked = !!prefs[k]; else el.value = prefs[k];
      if (el.previousElementSibling?.tagName === 'OUTPUT') el.previousElementSibling.textContent = (+prefs[k]).toFixed(1);
    });
    card.addEventListener('input', (e) => {
      const el = e.target.closest('[data-l]');
      if (!el) return;
      prefs[el.dataset.l] = el.type === 'checkbox' ? el.checked : +el.value;
      save();
      draw();
    });
    draw();
  }

  /* ------------------------------------------------------------- commands */

  app.commands ??= [];
  app.commands.push(
    ...SNAPS.map(([l, v]) => ({ name: `Snap grid: ${l}`, run: () => setSnap(v) })),
    ...[1.8, 2.2, 2.8, 4, 5.6, 8].map((f) => ({ name: `Camera aperture: f/${f}`, run: () => { prefs.fstop = f; save(); if (app.look) { app.look.prefs.dof = true; } app.toast?.(`Aperture f/${f}`); } })),
    { name: 'Haze and light shafts on/off', run: () => { prefs.atmosphere = !prefs.atmosphere; save(); } },
    { name: 'Vignette and film grain on/off', run: () => { prefs.finish = !prefs.finish; save(); } },
    ...BASEPLATES.map((n) => ({ name: `Baseplate size: ${n} squares`, run: () => { studio.infinite = false; studio.plate = n; applyStudio(); } })),
    { name: 'Infinite studio grid on/off', run: () => { studio.infinite = !studio.infinite; applyStudio(); } },
    ...SPACINGS.map(([l, mm]) => ({ name: `Infinite grid spacing: ${l}`, run: () => { studio.cell = mm * MM; studio.infinite = true; applyStudio(); } })),
  );
}
