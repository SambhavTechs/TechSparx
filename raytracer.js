// Shading modes (Z), TechSparx viewport styles:
//   Wireframe          just the edges
//   Clay               one soft clay color, to judge the shape
//   Material preview   colors and finishes, no camera effects
//   Studio             the normal TechSparx look
//   Studio Ray Trace   a real path tracer: reflections, see-through glass, soft area
//                      shadows and light bouncing between things. While the view moves
//                      it shows the normal look; when everything is still it refines,
//                      1 to 128 samples, shown on the badge.
//
// The ray tracer is an open-source GPU path tracer pinned to 0.0.23 (the last version that
// works with the 3D engine release used here), loaded only the first time Studio Ray Trace is switched on.

import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

const TRACER_URL = 'https://cdn.jsdelivr.net/npm/three-gpu-pathtracer@0.0.23/build/index.module.js';
const MAX_SAMPLES = 128;
const MODES = [
  { id: 'wire', label: 'Wireframe', key: '1' },
  { id: 'clay', label: 'Clay', key: '2' },
  { id: 'material', label: 'Material preview', key: '3' },
  { id: 'studio', label: 'Studio', key: '4' },
  { id: 'spark', label: 'Studio Ray Trace', key: '5' },
];

// A soft clay ball, drawn in code, for the Clay mode's matcap.
function clayMatcap() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(96, 82, 10, 128, 128, 140);
  g.addColorStop(0, '#fff6ee');
  g.addColorStop(0.35, '#d9c9bb');
  g.addColorStop(0.75, '#8c7c70');
  g.addColorStop(1, '#3a322d');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function initRaytracer(app) {
  const { $, state, world, scene, camera, renderer, sun } = app;
  let mode = 'studio';
  const baseRender = app.renderFrame ?? (() => renderer.render(scene, camera));

  /* --------------------------------------------- wireframe, clay, preview */

  const wire = new THREE.MeshBasicMaterial({ color: 0x3ee6ff, wireframe: true, toneMapped: false });
  const clay = new THREE.MeshMatcapMaterial({ matcap: clayMatcap(), color: 0xe8dcd0 });
  function swapped(material, draw) {
    const saved = [];
    for (const o of world.children) if (o.isMesh && o.visible && !o.userData.hole) { saved.push([o, o.material]); o.material = material; }
    try { draw(); } finally { for (const [o, m] of saved) o.material = m; }
  }

  /* ----------------------------------------------------------------- spark trace */

  let lib = null, tracer = null, loading = null;
  let built = false, sceneSig = '', camSig = '', lastChange = 0, done = false, failed = false;
  let area = null, env = null;
  const saved = {};

  function studioEnvironment(P) {
    // The same studio as look.js (backdrop and softboxes), painted onto a sphere,
    // because the tracer needs a plain picture of the surroundings.
    const t = new P.ProceduralEquirectTexture(512, 256);
    const top = new THREE.Color(0x8a909c), middle = new THREE.Color(0x4a4f5a), bottom = new THREE.Color(0x1d2026);
    const panels = [
      [[14, 16, 12], 0.27, 0xfff0e0, 5.5], [[0, 30, 0], 0.27, 0xf2f5ff, 1.15], [[-22, 9, -6], 0.17, 0xdbe7ff, 4.5],
      [[20, 8, -18], 0.14, 0xfff6ec, 2.2], [[0, -2, 28], 0.19, 0xffffff, 0.9],
    ].map(([d, r, c, s]) => ({ dir: new THREE.Vector3(...d).normalize(), r, color: new THREE.Color(c).multiplyScalar(s) }));
    const dir = new THREE.Vector3();
    t.generationCallback = (polar, uv, coord, color) => {
      dir.setFromSpherical(polar);
      const y = dir.y;
      if (y > 0) color.copy(middle).lerp(top, y); else color.copy(middle).lerp(bottom, Math.min(1, -y * 2));
      for (const p of panels) {
        const a = dir.angleTo(p.dir);
        if (a < p.r) { const k = 1 - THREE.MathUtils.smoothstep(a, p.r * 0.75, p.r); color.r += p.color.r * k; color.g += p.color.g * k; color.b += p.color.b * k; }
      }
    };
    t.update();
    return t;
  }

  async function load() {
    if (tracer || failed) return tracer;
    loading ??= (async () => {
      try {
        lib = await import(TRACER_URL);
        RectAreaLightUniformsLib.init();
        tracer = new lib.WebGLPathTracer(renderer);
        Object.assign(tracer, { minSamples: 1, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, rasterizeScene: true, filterGlossyFactor: 0.5 });
        tracer.renderScale = Math.min(1, 1.25 / (window.devicePixelRatio || 1));
        tracer.tiles.set(2, 2);
        tracer.bounces = 6;
        tracer.transmissiveBounces = 8;
        tracer.rasterizeSceneCallback = () => baseRender(false);
        env = studioEnvironment(lib);
        area = new lib.ShapedAreaLight(0xfff0e0, 1, 6, 6);
        area.visible = false;
        scene.add(area);
      } catch (error) {
        console.warn('Ray tracing could not start', error);
        failed = true;
        tracer = null;
      }
      return tracer;
    })();
    return loading;
  }

  // Everything the tracer should not see: helpers, previews, hole ghosts, the fake contact shadow.
  function hideHelpers() {
    const out = [];
    const hide = (o) => { if (o?.visible) { o.visible = false; out.push(o); } };
    app.overlays.forEach(hide);
    app.hiddenInPictures.forEach((list) => list().forEach(hide));
    world.children.forEach((o) => { if (o.userData.hole) hide(o); });
    app.dressedSolids?.().forEach(hide);            // electronics are traced as their detailed models (electronics-live.js)
    // people are traced as they look on screen; without a living body, their solid shape stands in
    app.sit?.actors.forEach((a, o) => hide(app.livingBody && a.root.visible ? o : a.root));
    hide(app.look?.contactPlane);
    hide(app.grid);
    return () => out.forEach((o) => { o.visible = true; });
  }

  // The key light becomes a big soft panel, so shadows have soft edges.
  function placeAreaLight() {
    const target = sun.target.position.clone();
    const from = sun.position.clone().sub(target).normalize();
    const d = 14, size = 6;
    area.position.copy(target).addScaledVector(from, d);
    area.lookAt(target);
    area.width = area.height = size;
    area.color.copy(sun.color);
    // about the same light falling on the model as from the sun
    area.intensity = sun.intensity * (d * d) / (size * size) * 1.1;
  }

  function buildScene() {
    const show = hideHelpers(), swapped = [];
    // The tracer joins every shape into one and needs the same kind of color on each: red, green, blue and see-through.
    scene.traverse((o) => {
      const c = o.isMesh && o.geometry?.attributes?.color;
      if (!c || c.itemSize !== 3) return;
      const four = new Float32Array(c.count * 4);
      for (let i = 0; i < c.count; i++) { four[i * 4] = c.getX(i); four[i * 4 + 1] = c.getY(i); four[i * 4 + 2] = c.getZ(i); four[i * 4 + 3] = 1; }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(four, 4)); swapped.push([o.geometry, c]);
    });
    try {
      placeAreaLight();
      tracer.setScene(scene, camera);
    } finally { swapped.forEach(([g, c]) => g.setAttribute('color', c)); show(); }
    built = true;
    done = false;
  }

  function enterTrace() {
    saved.environment = scene.environment;
    saved.sun = sun.visible;
    scene.environment = env;
    sun.visible = false;
    area.visible = true;
    built = false;
    sceneSig = '';
  }
  function leaveTrace() {
    app.holdStill = false;
    if (saved.environment !== undefined) scene.environment = saved.environment;
    if (saved.sun !== undefined) sun.visible = saved.sun;
    if (area) area.visible = false;
    tracer?.reset();
    built = false;
  }

  const sigOfScene = () => {
    let s = `${app.circuit?.running}|${app.revision}|${world.children.length}|${app.scape?.active ?? ''}|${sun.position.toArray().join()}`;
    for (const o of world.children) {
      const e = o.matrixWorld.elements;
      s += `${(e[12] + e[13] * 3 + e[14] * 7 + e[0] * 11 + e[5] * 13 + e[10] * 17 + e[4] + e[8]).toFixed(4)}${+o.visible}${o.material?.uuid?.slice(0, 4)}`;
    }
    for (const o of world.children) { const p = o.userData.pbr; if (p) s += JSON.stringify(p); }
    return s;
  };

  app.rayTrace = { get samples() { return tracer?.samples ?? 0; }, get compiling() { return !!tracer?.isCompiling; } };
  let shotWanted = false, lastCam = '', camAt = 0, lastRun;
  function traceFrame() {
    if (!tracer) { baseRender(false); return; }
    const now = performance.now();
    const cam = camera.matrixWorld.elements.map((v) => v.toFixed(4)).join() + camera.fov;
    const sig = sigOfScene();
    if (sig !== sceneSig) { sceneSig = sig; built = false; lastChange = now; }
    if (cam !== camSig) { camSig = cam; lastChange = now; if (built) tracer.updateCamera(); done = false; }
    // while anything moves: the normal look, so building stays quick
    // with the camera at rest, people and everything they carry stop too, or the picture could never sharpen
    if (cam !== lastCam || lastRun !== app.circuit?.running) { lastCam = cam; lastRun = app.circuit?.running; camAt = now; }      // a circuit gets a moment to light up first
    app.holdStill = now - camAt > 280 && !app.isBusy() && !app.modalActive?.() && (!app.possessed || (!!app.photoOn && now - (app.photoAim ?? 0) > 400));
    const still = now - lastChange > 280 && !app.isBusy() && !app.modalActive?.();
    if (!still) { baseRender(false); badge(`moving · ${MAX_SAMPLES} samples when still`); return; }
    if (!built) {
      badge('preparing the scene…');
      baseRender(false);
      // one frame later, so the badge shows before the (blocking) build
      if (!buildScene.pending) {
        buildScene.pending = true;
        setTimeout(() => { buildScene.pending = false; if (mode === 'spark' && tracer) { try { buildScene(); } catch (error) { console.warn(error); fail(); } } }, 30);
      }
      return;
    }
    tracer.pausePathTracing = tracer.samples >= MAX_SAMPLES;
    tracer.renderSample();
    const n = Math.min(MAX_SAMPLES, Math.floor(tracer.samples));
    done = n >= MAX_SAMPLES;
    if (tracer.isCompiling) { badge('getting your graphics ready · the first time can take minutes'); return; }
    badge(done ? `${MAX_SAMPLES}/${MAX_SAMPLES} samples · done` : `${n}/${MAX_SAMPLES} samples`, done);
    if (shotWanted && done) {
      shotWanted = false;
      // taken now, before anything else is drawn over the frame
      renderer.domElement.toBlob((blob) => {
        if (!blob) return;
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'techsparx-spark-trace.png' });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        app.toast('Ray-traced picture saved.');
      }, 'image/png');
    }
  }

  function fail() {
    failed = true;
    app.toast('This computer\'s graphics cannot run the ray tracer. Back to Studio.');
    setMode('studio');
  }

  /* --------------------------------------------------------------- frames */

  app.renderFrame = (picture) => {
    if (picture || mode === 'studio') { baseRender(picture); return; }
    if (mode === 'material') { renderer.render(scene, camera); return; }
    if (mode === 'wire') { swapped(wire, () => renderer.render(scene, camera)); return; }
    if (mode === 'clay') { swapped(clay, () => baseRender(false)); return; }
    traceFrame();
  };

  /* ------------------------------------------------------------ the menu */

  const badgeEl = document.createElement('div');
  badgeEl.className = 'rt-badge';
  badgeEl.hidden = true;
  badgeEl.innerHTML = '<b>Studio Ray Trace</b><span></span><button type="button" hidden>Save picture</button>';
  $('#stage').append(badgeEl);
  const badgeText = badgeEl.querySelector('span'), saveBtn = badgeEl.querySelector('button');
  let lastBadge = '';
  function badge(text, finished = false) {
    const key = text + finished;
    if (key === lastBadge) return;
    lastBadge = key;
    badgeText.textContent = text;
    saveBtn.hidden = !finished;
    const n = parseInt(text, 10);
    badgeEl.style.setProperty('--done', Number.isFinite(n) ? n / MAX_SAMPLES : finished ? 1 : 0);
  }
  saveBtn.addEventListener('click', () => { shotWanted = true; app.toast('Saving the ray-traced picture…'); });

  const menu = document.createElement('div');
  menu.className = 'rt-menu';
  menu.hidden = true;
  menu.innerHTML = `<div class="rt-menu-head">Shading <kbd>Z</kbd></div>${MODES.map((m) => `<button type="button" data-mode="${m.id}"><kbd>${m.key}</kbd>${m.label}</button>`).join('')}`;
  document.body.append(menu);
  const shadeBtn = document.createElement('button');
  shadeBtn.type = 'button';
  shadeBtn.id = 'shadeBtn';
  shadeBtn.setAttribute('aria-label', 'Shading mode');
  shadeBtn.dataset.tip = 'Shading: wireframe, clay, material preview, studio, or Studio Ray Trace. Key: Z';
  shadeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity=".55"/></svg>';
  $('#viewButtons')?.append(shadeBtn);

  function openMenu(x, y) {
    menu.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    menu.style.left = `${Math.min(innerWidth - 220, Math.max(10, x - 100))}px`;
    menu.style.top = `${Math.min(innerHeight - 260, Math.max(10, y - 20))}px`;
    menu.hidden = false;
  }
  const closeMenu = () => { menu.hidden = true; };
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { closeMenu(); setMode(b.dataset.mode); } });
  shadeBtn.addEventListener('click', () => {
    if (!menu.hidden) { closeMenu(); return; }
    const r = shadeBtn.getBoundingClientRect();
    openMenu(r.left - 200, r.top);
  });
  window.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== shadeBtn && !shadeBtn.contains(e.target)) closeMenu(); }, true);
  app.closers.push(closeMenu);

  async function setMode(next) {
    if (next === mode) return;
    if (next === 'spark' && app.openMap) { app.toast('Ray tracing works on your own build in the studio, not in the open worlds.'); return; }
    if (mode === 'spark') leaveTrace();
    mode = next;
    document.body.dataset.shading = next;
    shadeBtn.classList.toggle('active', next !== 'studio');
    badgeEl.hidden = next !== 'spark';
    lastBadge = '';
    if (next === 'spark') {
      badge('loading the ray tracer…');
      const ok = await load();
      if (mode !== 'spark') return;           // switched away while it loaded
      if (!ok) { fail(); return; }
      enterTrace();
      app.toast('Studio Ray Trace: hold still and the picture sharpens. Moving shows the normal view.');
    } else {
      app.toast(`Shading: ${MODES.find((m) => m.id === next).label}`);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (app.modalActive?.() || app.walking || state.presenting) return;
    if (e.target.matches?.('input, textarea, select, [contenteditable]') || $$overlay()) return;
    if (!menu.hidden && /^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); setMode(MODES[+e.key - 1].id); return; }
    if (e.key.toLowerCase() !== 'z' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!menu.hidden) closeMenu(); else openMenu(app.lastPointer.x || innerWidth / 2, app.lastPointer.y || innerHeight / 2);
  }, true);
  const $$overlay = () => app.$$('.overlay').some((o) => !o.hidden);

  app.commands ??= [];
  app.commands.push(
    { name: 'Shading menu', keys: 'Z', run: () => openMenu(innerWidth / 2, innerHeight / 3) },
    ...MODES.map((m) => ({ name: `Shading: ${m.label}`, run: () => setMode(m.id) })),
    { name: 'Save a ray-traced picture (Studio Ray Trace)', run: async () => { await setMode('spark'); shotWanted = true; app.toast('Hold still: the picture saves when all samples are done.'); } },
  );
  app.shading = { get mode() { return mode; }, set: setMode, get samples() { return tracer ? Math.floor(tracer.samples) : 0; } };
}
