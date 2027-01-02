// How the Workshop's picture is made: studio lighting, glow, the camera's lens, the five shading modes,
// Studio Ray Trace, and the flat neon plan. The ray tracing itself is in ray-trace.js and loads when asked for.
import * as THREE from 'three/webgpu';
import { float, normalView, positionViewDirection, smoothstep, uniform, vec4 } from 'three/tsl';
import { neon } from '../../../neon-circuit.js';

const RIGS = {
  studio: { label: 'Studio', key: 1, rim: 1, env: 1, color: 0xfff1e0 }, dramatic: { label: 'Dramatic', key: 1.35, rim: 2.6, env: 0.42, color: 0xffe9d0 },
  soft: { label: 'Soft daylight', key: 0.55, rim: 0.5, env: 1.5, color: 0xf4f8ff }, sunset: { label: 'Sunset', key: 1.15, rim: 1.7, env: 0.7, color: 0xffb070 },
};
const MODES = [['wire', 'Wireframe'], ['clay', 'Clay'], ['material', 'Material preview'], ['studio', 'Studio'], ['spark', 'Studio Ray Trace']];
const START = { rig: 'studio', exposure: 1.05, glow: 0.12, vignette: 0.22, dof: false, fstop: 2.8, hover: true, haze: false, endless: false, snap: 0.25 };
const STORE = 'techsparx-next-look', RAYS = 300;
const icon = (d) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${d}</svg>`;

export function initPictureTools(app, { engine, core }) {
  const { $, state, world, scene, camera, controls } = app, still = new THREE.Vector3();
  let kept = {}; try { kept = JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { /* nothing was kept */ }
  const prefs = { ...START }; for (const k in START) if (typeof kept[k] === typeof START[k]) prefs[k] = kept[k]; if (!RIGS[prefs.rig]) prefs.rig = 'studio';
  const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch { /* not kept */ } };
  const button = (id, label, tip, art) => { const b = Object.assign(document.createElement('button'), { type: 'button', id, innerHTML: icon(art) }); b.setAttribute('aria-label', label); b.dataset.tip = tip; $('#viewButtons')?.append(b); return b; };

  /* ------------------------------------------------------- light and lens */
  const mist = new THREE.FogExp2(0x1b1f27, 0.018);
  /** Puts the chosen light and lens to work on whatever is being shown. */
  function applyRig() {
    const r = RIGS[prefs.rig], { room, pipeline } = core, outside = !!app.scape?.active;
    if (room && !outside) { room.key.intensity = 2.6 * r.key; room.key.color.set(r.color); room.rim.intensity = 0.9 * r.rim; scene.environmentIntensity = 0.55 * r.env; }
    scene.fog = prefs.haze && !outside && !flat ? mist : null;
    if (!pipeline) return; const { u } = pipeline; u.exposure.value = prefs.exposure * (outside ? app.scape.exposure ?? 1 : 1); u.bloom.value = prefs.glow; u.vignette.value = flat ? 0 : prefs.vignette; u.bokeh.value = 4.2 / prefs.fstop;
    const sharp = !prefs.dof || flat; if (pipeline.look && (pipeline.look.dof !== false) === sharp) { pipeline.look.dof = !sharp; pipeline.build(); }
  }
  const look = { prefs, rig: prefs.rig, applyRig, get on() { return !panel.hidden; } }; app.look = look;
  /** How far away the lens is focused: the picked shape, what the pointer is on, or the middle. */
  const lens = { prefs, get focus() { const o = state.selected; return o ? camera.position.distanceTo(app.worldBox(o).getCenter(still)) : prefs.hover && lens.hover ? lens.hover : camera.position.distanceTo(controls.target); }, hover: 0 };
  app.lens = lens;

  const lookBtn = button('lookBtn', 'Lighting and camera effects', 'Lighting, glow, the lens and the floor grid.', '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>');
  const panel = Object.assign(document.createElement('div'), { className: 'look-panel', hidden: true }), slide = (label, k, min, max, step) => `<label class="field">${label}<output></output><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}"></label>`, tick = (label, k) => `<label class="check"><input type="checkbox" data-k="${k}"> ${label}</label>`;
  panel.innerHTML = `<div class="look-head"><b>Look</b><button type="button" class="bl-x" aria-label="Close">×</button></div>
    <label class="picker">Lighting <select data-k="rig">${Object.entries(RIGS).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join('')}</select></label>
    ${slide('Brightness', 'exposure', 0.5, 1.8, 0.01)}${slide('Glow', 'glow', 0, 1.2, 0.01)}${slide('Dark corners', 'vignette', 0, 0.8, 0.01)}
    ${tick('Blur what is out of focus', 'dof')}${slide('Aperture f/', 'fstop', 1.4, 11, 0.1)}${tick('Focus follows the pointer', 'hover')}${tick('Haze in the studio', 'haze')}${tick('Endless floor', 'endless')}
    <label class="picker">Snap <select data-k="snap">${[['Off', 0], ['1 mm', 0.1], ['2.5 mm', 0.25], ['5 mm', 0.5], ['1 cm', 1]].map(([n, v]) => `<option value="${v}">${n}</option>`).join('')}</select></label><p class="note" hidden></p>`;
  $('#stage').append(panel);
  const wide = new THREE.GridHelper(600, 300, 0x56606e, 0x2b3039); wide.position.y = 0.003; wide.visible = false; Object.assign(wide.material, { transparent: true, opacity: 0.35 }); scene.add(wide); app.overlays.push(wide);
  function floor() { app.floorHalf = prefs.endless ? 5000 : undefined; app.setSnapStep?.(prefs.snap); }
  function draw() {
    for (const i of panel.querySelectorAll('[data-k]')) { const v = prefs[i.dataset.k]; if (i.type === 'checkbox') i.checked = v; else if (document.activeElement !== i) i.value = v; if (i.previousElementSibling?.tagName === 'OUTPUT') i.previousElementSibling.textContent = (+v).toFixed(i.dataset.k === 'fstop' ? 1 : 2); }
    const n = panel.querySelector('.note'); n.hidden = !(prefs.dof && !engine.tier.dof); n.textContent = 'Blur needs the Cinema picture quality (Settings).'; lookBtn.classList.toggle('active', !panel.hidden);
  }
  panel.addEventListener('input', (e) => { const i = e.target.closest('[data-k]'); if (!i) return; const k = i.dataset.k; prefs[k] = i.type === 'checkbox' ? i.checked : k === 'rig' ? i.value : +i.value; keep(); applyRig(); floor(); draw(); });
  const toggleLook = (open = panel.hidden) => { panel.hidden = !open; draw(); }; lookBtn.addEventListener('click', () => toggleLook()); panel.querySelector('.bl-x').addEventListener('click', () => toggleLook(false)); app.closers.push(() => toggleLook(false));
  let looked = 0; addEventListener('pointermove', (e) => { if (!prefs.dof || !prefs.hover || e.buttons || e.target !== engine.canvas || performance.now() - looked < 120) return; looked = performance.now(); lens.hover = app.pick(e)?.distance ?? 0; });

  /* --------------------------------------------------------- the flat plan */
  let flat = false, before = null; const paper = new THREE.GridHelper(app.FLOOR_SIZE, app.FLOOR_SIZE, 0x1f9a72, 0x0f4a38), inks = new Map(), fills = new Map(), edges = new WeakMap(), outlines = new Map(), ink = new THREE.Group();
  paper.visible = ink.visible = false; scene.add(paper, ink); app.hiddenInPictures.push(() => [paper, ink]);
  const inkOf = (c) => { if (!inks.has(c)) inks.set(c, new THREE.LineBasicMaterial({ color: c, toneMapped: false })); return inks.get(c); };
  /** Dark in the middle, and glowing where a shape curves away from you. */
  const fillOf = (c) => { if (!fills.has(c)) { const m = new THREE.MeshBasicNodeMaterial({ toneMapped: false }), edge = float(1).sub(normalView.dot(positionViewDirection).abs()); m.colorNode = vec4(uniform(new THREE.Color(c)).mul(smoothstep(0.55, 0.92, edge).mul(0.95).add(0.03)), 1); fills.set(c, m); } return fills.get(c); };
  function outline(o) {
    let line = outlines.get(o); if (line && line.userData.of === o.geometry) return line; if (line) ink.remove(line);
    if (!edges.has(o.geometry)) edges.set(o.geometry, new THREE.EdgesGeometry(o.geometry, 32)); line = new THREE.LineSegments(edges.get(o.geometry), inkOf('#3ee6ff')); line.matrixAutoUpdate = false; line.raycast = () => {}; line.userData.of = o.geometry; ink.add(line); outlines.set(o, line); return line;
  }
  const tintOf = (o) => (o === state.selected || state.extra.has(o) ? '#ff4fa3' : o.geometry.attributes.color ? neon(`#${app.colorOf(o).getHexString()}`, '#3ee6ff') : '#3ee6ff');
  function setFlat(on) {
    if (on === flat) return; if (on && app.scape?.active) { app.toast('The flat plan is for the studio. Choose Studio in the Scapes tab first.'); return; }
    flat = on; document.body.classList.toggle('blueprint', on); $('#blueprintBtn').classList.toggle('active', on); paper.visible = ink.visible = on; app.grid.visible = !on; if (core.room) { core.room.plane.visible = !on; }
    if (on) {
      if (mode !== 'studio') shade('studio');
      before = { p: camera.position.clone(), t: controls.target.clone(), fov: camera.fov, rotate: controls.enableRotate, max: controls.maxDistance, min: controls.minDistance, polar: controls.maxPolarAngle, back: scene.background };
      const high = camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(7)); scene.background = new THREE.Color(0x010403);
      camera.fov = 14; Object.assign(controls, { maxDistance: Math.max(250, high * 2), minDistance: 3, maxPolarAngle: Math.PI / 2, enableRotate: false }); controls.target.y = 0; camera.position.set(controls.target.x, high, controls.target.z + 0.001);
      app.toast('The plan from above, in neon. Drag with the right mouse button to slide the page, scroll to zoom.');
    } else { scene.background = before.back; camera.fov = before.fov; Object.assign(controls, { enableRotate: before.rotate, maxDistance: before.max, minDistance: before.min, maxPolarAngle: before.polar }); controls.target.copy(before.t); camera.position.copy(before.p); }
    camera.updateProjectionMatrix(); controls.update(); applyRig();
  }
  app.blueprint = { get on() { return flat; }, set: setFlat }; $('#blueprintBtn').addEventListener('click', () => setFlat(!flat));
  /** Draws every shape as ink for one frame. */
  function asInk(drawIt) {
    const was = []; for (const [o, line] of outlines) if (o.parent !== world) { ink.remove(line); outlines.delete(o); }
    for (const o of world.children) {
      const line = outline(o), covered = o.userData.hole || app.neonCircuit?.covers(o); line.visible = o.visible && !covered; if (!o.visible) continue; o.updateMatrixWorld(); line.matrix.copy(o.matrixWorld); line.matrix.elements[13] += 0.03; line.matrixWorldNeedsUpdate = true;
      const c = tintOf(o); line.material = inkOf(c); was.push([o, o.material, o.material.visible, o.visible, o.live]); o.material = fillOf(c); if (covered) o.visible = false; if (o.live) o.live.visible = false;
    }
    try { drawIt(); } finally { for (const [o, m, shown, seen, live] of was) { o.material = m; m.visible = shown; o.visible = seen; if (live) live.visible = true; } }
  }

  /* -------------------------------------------------------- shading modes */
  const base = app.renderFrame; let mode = 'studio', tracer = null, moved = 0, seen = '', built = false, saveIt = false, starting = false;
  const sign = () => { const e = camera.matrixWorld.elements; let s = e.map((v) => v.toFixed(4)).join() + camera.fov; for (const o of world.children) { const m = o.matrixWorld.elements; s += `${(m[12] + m[13] * 3 + m[14] * 7 + m[0] * 11 + m[5] * 13 + m[10] * 17 + m[4] + m[8]).toFixed(4)}${+o.visible}`; } return `${s}|${app.revision}|${prefs.rig}|${app.circuit?.running ?? ''}`; };
  app.renderFrame = (picture) => {
    if (flat) return asInk(() => base(picture)); if (mode === 'material') return void engine.renderer.render(scene, camera); base(picture); if (mode !== 'spark' || !tracer) return;
    const now = performance.now(), s = sign(); if (s !== seen) { seen = s; moved = now; built = false; tracer.hide(); }
    app.holdStill = now - moved > 280 && !app.isBusy() && (!app.possessed || !!app.photoOn);
    if (!app.holdStill || now - moved < 420) { badge(`moving · ${RAYS} samples when still`); return; }
    if (!built) { badge('preparing the scene'); built = true; moved = now - 1000; try { tracer.build({ root: scene, skip: new Set([...app.overlays, ...app.hiddenInPictures.flatMap((list) => list()), app.grid, core.room?.plane, ...world.children.filter((o) => o.userData.hole)]), camera, room: core.room, rig: RIGS[prefs.rig], exposure: prefs.exposure }); } catch (error) { console.error(error); fail(); } return; }
    const n = tracer.sample(RAYS); badge(n < 1 ? 'getting your graphics card ready, which can take a minute the first time' : `${Math.floor(n)}/${RAYS} samples`, n >= RAYS, n); if (saveIt && n >= RAYS) { saveIt = false; tracer.canvas.toBlob((b) => b?.arrayBuffer().then((d) => app.saveFile(d, 'techsparx-ray-trace.png', 'image/png'))); }
  };
  const fail = () => { app.toast('This computer could not run the ray tracer. Back to Studio.'); shade('studio'); };
  const tag = Object.assign(document.createElement('div'), { className: 'rt-badge', hidden: true, innerHTML: '<b>Studio Ray Trace</b><span></span><button type="button" hidden>Save picture</button>' }); $('#stage').append(tag); let told = '';
  function badge(text, done = false, n = 0) { if (told === text + done) return; told = text + done; tag.children[1].textContent = text; tag.children[2].hidden = !done; tag.style.setProperty('--done', done ? 1 : n / RAYS); }
  tag.children[2].addEventListener('click', () => { saveIt = true; });
  async function shade(next) {
    if (next === mode || starting) return; if (next === 'spark' && app.openMap) { app.toast('Ray tracing works on your own build in the studio, not in the open worlds.'); return; } if (next !== 'studio' && flat) setFlat(false);
    if (mode === 'spark') { app.holdStill = false; tracer?.hide(); } mode = next; document.body.dataset.shading = next; shadeBtn.classList.toggle('active', next !== 'studio'); tag.hidden = next !== 'spark'; told = '';
    const looks = { wire: 'wire', clay: 'clay' }[next] ?? 'full'; if (app.looks !== looks) { app.looks = looks; for (const o of world.children) app.applyLook(o); }
    if (next !== 'spark') { app.toast(`Shading: ${MODES.find(([k]) => k === next)[1]}`); return; }
    badge('loading the ray tracer'); starting = true;
    try { tracer ??= await (await import('./ray-trace.js')).startTracer(engine); seen = ''; app.toast('Hold still and the picture sharpens. Moving shows the normal view.'); } catch (error) { console.error('Ray tracing could not start:', error); starting = false; fail(); } starting = false;
  }
  app.shading = { get mode() { return mode; }, set: shade, get samples() { return mode === 'spark' && built ? tracer?.samples ?? 0 : 0; } };
  /** What is on the screen now, for a photo. */
  app.rayTrace = { get canvas() { return mode === 'spark' && tracer?.samples > 1 ? tracer.canvas : null; }, get samples() { return app.shading.samples; } };

  const menu = Object.assign(document.createElement('div'), { className: 'rt-menu', hidden: true, innerHTML: `<div class="rt-menu-head">Shading <kbd>Z</kbd></div>${MODES.map(([k, n], i) => `<button type="button" data-mode="${k}"><kbd>${i + 1}</kbd>${n}</button>`).join('')}` }); document.body.append(menu);
  const shadeBtn = button('shadeBtn', 'Shading mode', 'Shading: wireframe, clay, material preview, studio, or Studio Ray Trace. Key: Z', '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity=".55"/>');
  const openMenu = (x, y) => { menu.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode)); menu.style.left = `${Math.min(innerWidth - 220, Math.max(10, x - 100))}px`; menu.style.top = `${Math.min(innerHeight - 260, Math.max(10, y - 20))}px`; menu.hidden = false; }, closeMenu = () => { menu.hidden = true; };
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { closeMenu(); shade(b.dataset.mode); } }); shadeBtn.addEventListener('click', () => { if (!menu.hidden) return closeMenu(); const r = shadeBtn.getBoundingClientRect(); openMenu(r.left - 200, r.top); });
  addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !shadeBtn.contains(e.target)) closeMenu(); }, true); app.closers.push(closeMenu);
  addEventListener('keydown', (e) => {
    if (app.walking || state.presenting || e.target.matches?.('input, textarea, select, [contenteditable]') || app.$$('.overlay').some((o) => !o.hidden)) return; if (!menu.hidden && /^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); shade(MODES[+e.key - 1][0]); return; }
    if (e.key.toLowerCase() !== 'z' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return; e.preventDefault(); e.stopImmediatePropagation(); if (menu.hidden) openMenu(app.lastPointer.x || innerWidth / 2, app.lastPointer.y || innerHeight / 2); else closeMenu();
  }, true);
  app.commands.push({ name: 'Shading menu', keys: 'Z', run: () => openMenu(innerWidth / 2, innerHeight / 3) }, ...MODES.map(([k, n]) => ({ name: `Shading: ${n}`, run: () => shade(k) })), { name: 'Save a ray-traced picture', run: async () => { await shade('spark'); saveIt = true; app.toast('Hold still: the picture saves when all samples are done.'); } }, ...Object.entries(RIGS).map(([k, r]) => ({ name: `Lighting: ${r.label}`, run: () => { prefs.rig = k; keep(); applyRig(); draw(); } })));

  let was = null; app.frameHooks.push(() => { if (was !== core.room) { was = core.room; applyRig(); floor(); } wide.visible = prefs.endless && !flat && !app.scape?.active && !state.presenting; });
  /** Leaving the Workshop puts the ordinary picture back. */
  app.pictureOff = () => { setFlat(false); if (mode !== 'studio') shade('studio'); closeMenu(); was = null; };
  floor(); draw();
}
