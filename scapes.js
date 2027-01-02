// Scapes: switchable surroundings for the build. Each one swaps the ground, sky, light,
// fog and drifting particles around the models without touching them: the middle of
// every scape is a flat, level pad at floor height, so models stay exactly where they are.
//
// Scapes show up in the left panel's search and in their own Scapes tab, like models.
// Everything is made in the browser, and the old scape is thrown away
// completely (geometry, textures, instance buffers) when another is chosen.
//
//
// The scapes themselves are not in this file: the server sends them when one is first
// picked (route scapecode), signed in or not.

import * as THREE from 'three';
import { initOpenWorld } from './open-world.js';
import { COURTYARD, buildCourtyard } from './real-scapes.js';

const TAU = Math.PI * 2;
const FOG = 0.4;             // all fog is kept light: the far edge fades, the build stays crisp

/* ============================================================ registry */

// thumb: [sky top, sky bottom, ground, ground shade, silhouette, accent]
export const SCAPES = [
  { id: 'studio', name: 'Studio Default', group: 'Studio', tags: 'studio clean reset default plain cyclorama', thumb: ['#3d4a66', '#1b2233', '#2f3a52', '#3ee6ff', 'studio', null] },
  COURTYARD,
  { id: 'bay', name: 'Sparx Bay', group: 'Open world', map: 'bay', mood: 'day', tags: 'open world map city coast beach drive traffic explore streets people', build: true, thumb: ['#2f6fc4', '#c4dcec', '#e2cda2', '#2a7f8a', 'sea', '#fff1dc'] },
  { id: 'bay-sunset', name: 'Sparx Bay, Sunset', group: 'Open world', map: 'bay', mood: 'sunset', tags: 'open world map city coast beach drive traffic explore evening golden hour', build: true, thumb: ['#33508f', '#ffb070', '#6d5648', '#4a3b4c', 'roof', '#ffa963'] },
  { id: 'bay-night', name: 'Sparx Bay, Night', group: 'Open world', map: 'bay', mood: 'night', tags: 'open world map city coast drive traffic explore night lights', build: true, thumb: ['#050a1c', '#25335c', '#15171f', '#ffb866', 'city', '#9db7ff'] },
  { id: 'highland', name: 'Highland Lake', group: 'Open world', map: 'lake', mood: 'day', tags: 'open world map mountains lake forest nature explore hills snow', build: true, thumb: ['#2f6fc4', '#c4dcec', '#5f8138', '#5b6a66', 'peaks', '#fff1dc'] },
  { id: 'desert', name: 'Desert Dunes', group: 'Natural', tags: 'desert dunes sand sahara dry hot', build: true, thumb: ['#6a8fc4', '#f6c48a', '#e0b07a', '#b8834f', 'dunes', '#ffd28a'] },
  { id: 'arctic', name: 'Arctic Snow', group: 'Natural', tags: 'snow winter arctic glacier ice cold', build: true, thumb: ['#7aa2d6', '#e3eefa', '#f2f6fb', '#bcd2ea', 'peaks', '#fff7ea'] },
  { id: 'grassland', name: 'Lush Grassland', group: 'Natural', tags: 'grassland meadow field valley grass flowers green', build: true, thumb: ['#5a92d8', '#cfe4f2', '#5d8a33', '#3b6524', 'hills', '#fff0c8'] },
  { id: 'beach', name: 'Tropical Beach', group: 'Natural', tags: 'beach coast ocean shore sea sand tropical island', build: true, thumb: ['#3a8de0', '#bfe6ff', '#e6d3a8', '#1f8a92', 'sea', '#fff6e0'] },
  { id: 'forest', name: 'Pine Forest', group: 'Natural', tags: 'forest woods jungle nature trees pine mist', build: true, thumb: ['#8aa39c', '#b9c7bd', '#3a3a22', '#1f3a22', 'trees', null] },
  { id: 'zen', name: 'Japanese Zen Garden', group: 'Natural', tags: 'zen japanese garden rock garden cherry blossom gravel', build: true, thumb: ['#8db2dc', '#e8eef2', '#e6e4dc', '#6b6a64', 'garden', '#f7b8cf'] },
  { id: 'village', name: 'Rustic Village', group: 'Urban', tags: 'village town cottage cobblestone houses medieval', build: true, thumb: ['#26305e', '#f0a070', '#6b5a48', '#3b2f2a', 'village', '#ffb15e'] },
  { id: 'city', name: 'Rainy Night City', group: 'Urban', tags: 'night city urban street rain neon', build: true, thumb: ['#04060d', '#262a4a', '#15171f', '#ff2e93', 'city', '#22e0ff'] },
  { id: 'lab', name: 'Industrial Robotics Lab', group: 'Urban', tags: 'lab factory warehouse workshop garage robotics industrial', build: true, thumb: ['#2a2e35', '#3a3f47', '#8c8c8a', '#f2a516', 'lab', '#f4f7ff'] },
  { id: 'rooftop', name: 'Modern Glass Rooftop', group: 'Urban', tags: 'rooftop penthouse terrace skyline sunset roof', build: true, thumb: ['#2b3a6e', '#ff9a5c', '#d8c8b0', '#262a33', 'roof', '#ffa060'] },
  { id: 'mars', name: 'Mars Canyon', group: 'Space', tags: 'mars red planet canyon alien desert space', build: true, thumb: ['#c4886a', '#e9b48a', '#b5562e', '#6a2e18', 'peaks', '#fff0d8'] },
  { id: 'moon', name: 'Lunar Surface', group: 'Space', tags: 'moon lunar space crater stars earth', build: true, thumb: ['#000000', '#05060a', '#77736e', '#3d3b38', 'craters', 'earth'] },
];

// A small painted picture for each scape's button.
export function thumbnail([top, bottom, ground, shade, shape, accent]) {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 120;
  const x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 80);
  sky.addColorStop(0, top); sky.addColorStop(1, bottom);
  x.fillStyle = sky; x.fillRect(0, 0, 160, 120);
  if (shape === 'craters' || shape === 'city') for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect((i * 53) % 160, (i * 29) % 60, 1, 1); }
  if (accent === 'earth') {
    const g = x.createRadialGradient(118, 30, 2, 118, 30, 16); g.addColorStop(0, '#9fd0ff'); g.addColorStop(0.7, '#2a6bd1'); g.addColorStop(1, 'rgba(42,107,209,0)');
    x.fillStyle = g; x.beginPath(); x.arc(118, 30, 16, 0, TAU); x.fill();
  } else if (accent && shape !== 'city' && shape !== 'lab' && shape !== 'garden' && shape !== 'village') {
    const g = x.createRadialGradient(118, 38, 1, 118, 38, 22); g.addColorStop(0, accent); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(118, 38, 22, 0, TAU); x.fill();
  }
  const fill = (pts, color) => { x.fillStyle = color; x.beginPath(); x.moveTo(0, 120); pts.forEach(([a, b]) => x.lineTo(a, b)); x.lineTo(160, 120); x.fill(); };
  const groundGrad = x.createLinearGradient(0, 70, 0, 120); groundGrad.addColorStop(0, shade); groundGrad.addColorStop(1, ground);
  if (shape === 'dunes') { fill([[0, 78], [40, 64], [70, 80], [110, 60], [160, 76]], shade); fill([[0, 96], [50, 82], [100, 98], [160, 86]], ground); }
  else if (shape === 'peaks') { fill([[0, 80], [30, 50], [55, 72], [90, 38], [125, 70], [160, 52]], shade); fill([[0, 98], [60, 86], [160, 94]], ground); }
  else if (shape === 'hills') { fill([[0, 82], [50, 68], [100, 80], [160, 66]], shade); fill([[0, 96], [80, 86], [160, 98]], ground); for (let i = 0; i < 60; i++) { x.fillStyle = '#ffffff'; x.fillRect((i * 37) % 160, 96 + (i * 13) % 22, 2, 2); } }
  else if (shape === 'sea') { x.fillStyle = shade; x.fillRect(0, 70, 160, 22); x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect(0, 90, 160, 3); fill([[0, 94], [160, 90]], ground); }
  else if (shape === 'trees') { x.fillStyle = ground; x.fillRect(0, 92, 160, 28); for (let i = 0; i < 9; i++) { const tx = 8 + i * 18, h = 40 + (i % 3) * 14; x.fillStyle = shade; x.beginPath(); x.moveTo(tx, 96 - h); x.lineTo(tx - 10, 96); x.lineTo(tx + 10, 96); x.fill(); } x.fillStyle = 'rgba(255,245,210,.25)'; x.beginPath(); x.moveTo(70, 0); x.lineTo(100, 0); x.lineTo(120, 100); x.lineTo(80, 100); x.fill(); }
  else if (shape === 'garden') { x.fillStyle = ground; x.fillRect(0, 78, 160, 42); x.strokeStyle = 'rgba(0,0,0,.12)'; for (let i = 0; i < 8; i++) { x.beginPath(); x.ellipse(60, 100, 10 + i * 7, 4 + i * 3, 0, 0, TAU); x.stroke(); } x.fillStyle = shade; x.beginPath(); x.ellipse(60, 98, 12, 8, 0, Math.PI, 0); x.fill(); x.fillStyle = accent; for (let i = 0; i < 18; i++) x.fillRect((i * 41) % 160, (i * 23) % 70, 3, 2); }
  else if (shape === 'village') { x.fillStyle = ground; x.fillRect(0, 88, 160, 32); for (let i = 0; i < 4; i++) { const hx = 10 + i * 38; x.fillStyle = '#d8cbb0'; x.fillRect(hx, 66, 26, 24); x.fillStyle = shade; x.beginPath(); x.moveTo(hx - 3, 66); x.lineTo(hx + 13, 52); x.lineTo(hx + 29, 66); x.fill(); x.fillStyle = accent; x.fillRect(hx + 8, 74, 6, 6); } }
  else if (shape === 'city') { for (let i = 0; i < 10; i++) { const bx = i * 16, h = 30 + ((i * 37) % 40); x.fillStyle = '#1a1d2a'; x.fillRect(bx, 92 - h, 14, h); for (let w = 0; w < 10; w++) if ((i + w) % 3) { x.fillStyle = '#ffd59a'; x.fillRect(bx + 2 + (w % 3) * 4, 96 - h + Math.floor(w / 3) * 7, 2, 3); } } x.fillStyle = ground; x.fillRect(0, 92, 160, 28); x.fillStyle = shade; x.fillRect(20, 100, 40, 2); x.fillStyle = accent; x.fillRect(90, 106, 40, 2); }
  else if (shape === 'lab') { x.fillStyle = ground; x.fillRect(0, 80, 160, 40); x.fillStyle = accent; for (let i = 0; i < 3; i++) x.fillRect(20 + i * 50, 10, 30, 4); x.fillStyle = '#4c5563'; x.fillRect(10, 18, 4, 62); x.fillRect(146, 18, 4, 62); x.fillRect(10, 18, 140, 3); for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#111' : shade; x.fillRect(30 + i * 6.5, 104, 6.5, 5); } }
  else if (shape === 'roof') { for (let i = 0; i < 12; i++) { x.fillStyle = shade; const h = 20 + (i * 29) % 30; x.fillRect(i * 14, 84 - h, 12, h); } x.fillStyle = ground; x.fillRect(0, 84, 160, 36); x.fillStyle = 'rgba(220,240,255,.35)'; x.fillRect(0, 74, 160, 10); }
  else if (shape === 'craters') { x.fillStyle = groundGrad; x.fillRect(0, 76, 160, 44); for (const [cx, cy, rr] of [[40, 100, 14], [110, 92, 9], [130, 110, 6]]) { x.fillStyle = shade; x.beginPath(); x.ellipse(cx, cy, rr, rr * 0.35, 0, 0, TAU); x.fill(); } }
  else { const g = x.createLinearGradient(0, 70, 0, 120); g.addColorStop(0, '#4a5878'); g.addColorStop(1, ground); x.fillStyle = g; x.fillRect(0, 76, 160, 44); x.strokeStyle = shade; x.globalAlpha = 0.5; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(80 + (i - 4) * 10, 76); x.lineTo(80 + (i - 4) * 40, 120); x.stroke(); } x.globalAlpha = 1; }
  return c.toDataURL('image/png');
}

/* ======================================================== switching */

export function initScapes(app) {
  const { scene, renderer, camera, floor, grid, sun, fill, rim } = app;
  const studioEnv = scene.environment;
  const time = { value: 0 };
  let pack = null;          // the scape code, once the server has sent it
  let wanted = 'studio';    // the latest pick
  let current = null;       // { id, group, config, env }

  initOpenWorld(app);

  // Throw a scape away completely: geometry, textures, instance buffers and lights.
  function dispose(s) {
    scene.remove(s.group);
    // forget its glass, light shafts and sky in the ambient-occlusion skip list
    for (let i = app.overlays.length - 1; i >= 0; i--) { let o = app.overlays[i]; while (o && o !== s.group) o = o.parent; if (o) app.overlays.splice(i, 1); }
    const seen = new Set();
    // textures marked keep (the cloud noise) are shared by every scape
    const dropTexture = (t) => { if (t?.isTexture && !t.userData?.keep && !seen.has(t)) { seen.add(t); t.dispose(); } };
    s.group.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        for (const value of Object.values(m)) dropTexture(value);
        for (const u of Object.values(m.uniforms ?? {})) dropTexture(u.value);
        (m.userData.extraTextures ?? []).forEach(dropTexture);
        m.dispose();
      }
      if (o.isLight) o.dispose?.();
    });
    s.env?.dispose();
    s.rig?.dispose();
    s.release?.();
  }

  // Fetches the scape code.
  async function loadPack() {
    if (pack) return pack;
    const { code } = await app.cloud.call('scapecode');
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try { pack = (await import(url)).pack; } finally { URL.revokeObjectURL(url); }
    return pack;
  }

  // Newer scapes build in the background (Web Workers in the pack) and bring their own
  // sky (config.rig): a volumetric sky that redraws itself and its reflections. Older ones
  // build at once and get the painted dome below.
  async function build(spec) {
    if (spec.local) return buildCourtyard(app, spec, { time, renderer });
    if (spec.map) return (await import('./open-world.js')).buildMap(app, spec, { time, renderer });      // large maps are made here, not sent by the server
    const group = new THREE.Group();
    group.name = `scape:${spec.id}`;
    let ground = null;
    const ctx = {
      time, renderer, camera, graphics: app.graphics,
      add(o) { o.raycast = () => {}; group.add(o); if (pack.seeThrough(o)) app.overlays.push(o); return o; },     // never picked or clicked
      ground(mesh) { ground = mesh; ctx.add(mesh); return mesh; },
      groundAt: (x, z) => (ground?.userData.heightAt(x, z) ?? 0) + pack.GROUND_Y,
    };
    const config = await pack.builders[spec.id](ctx);
    const rig = config.rig ?? null;
    let env = null;
    if (rig) ctx.add(rig.object);
    else {
      const dome = pack.skyDome({ ...config.sky, sunDir: config.sun.dir });
      dome.raycast = () => {};
      app.overlays.push(dome);
      group.add(dome);
      env = pack.envFromSky(renderer, dome, config.envExtras ?? []);
    }
    return { id: spec.id, group, config, env, rig };
  }

  // Get the graphics card to prepare the new scape's shaders in the background, with the
  // fog and reflections it will have, so showing it does not freeze a frame. The view is
  // drawn into an off-screen picture first (studio.js), so they are prepared for one too:
  // otherwise they would be made for the screen and made again when first drawn.
  const offscreen = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  async function prepare(s) {
    const c = s.config;
    const before = { fog: scene.fog, environment: scene.environment, target: renderer.getRenderTarget() };
    scene.fog = c.fog ? new THREE.FogExp2(c.fog.color, c.fog.density * FOG) : null;
    scene.environment = s.rig ? s.rig.envTexture : s.env.texture;
    let ready;
    try {
      renderer.setRenderTarget(offscreen);
      ready = Promise.all([renderer.compileAsync(s.group, camera, scene), renderer.compileAsync(app.world ?? scene, camera, scene)]);
    } finally {
      renderer.setRenderTarget(before.target);
      scene.fog = before.fog;
      scene.environment = before.environment;
    }
    await ready;
  }

  async function choose(id, force = false) {
    if (state.busy && !force) return;
    wanted = id;
    if ((current?.id ?? 'studio') === id) return;
    const spec = SCAPES.find((s) => s.id === id);
    if (!spec) return;
    if (spec.build && !spec.map && !spec.local && !pack) {
      app.toast(`Getting ${spec.name}...`);
      try {
        await loadPack();
      } catch (error) {
        app.toast(/not found|sign in|beta testers/i.test(error.message) ? 'Scapes are not available right now. Please try again later.' : error.message);
        return;
      }
      if (wanted !== id) return;                        // something else was picked meanwhile
    }
    // The new scape is built while the old one stays on screen, then they swap in one frame.
    const job = async () => {
      let next = null;
      if (spec.build) {
        try {
          next = await build(spec);
          await prepare(next);
        } catch (error) {
          console.error(error);
          if (next) dispose(next);
          app.toast(`Sorry, ${spec.name} could not be built here.`);
          return;
        }
        if (wanted !== id) { dispose(next); return; }      // something else was picked meanwhile
      }
      if (current) dispose(current);
      current = next;
      if (current) scene.add(current.group);
      apply(true);
      markChosen();
      app.toast(spec.build ? `${spec.name}: your models stay where they are` : 'Back to the studio');
    };
    if (spec.build) await app.working(`Building ${spec.name}`, job); else await job();
  }
  const state = { get busy() { return !!document.querySelector('#busy:not([hidden])'); } };

  // Light, air and floor for the scape (or the studio). Run every frame, because the
  // Blueprint view and the studio code change some of these too.
  function apply() {
    const s = current;
    const plan = !!app.blueprint?.on;
    const on = !!s && !plan;
    if (s) s.group.visible = !plan;
    app.scape = { active: on, id: s?.id ?? 'studio' };
    app.mapShow((on && s.openMap) || null);
    floor.visible = !on;
    grid.material.transparent = true;
    grid.material.opacity = on ? 0.13 : 1;
    if (!on) {
      if (scene.fog) scene.fog = null;
      if (s || app.sunDir) {
        app.sunDir = null;
        scene.environment = studioEnv;
        sun.color.set(0xffe4c8); sun.intensity = 2.6;
        fill.color.set(0xdfe7ff); fill.groundColor.set(0x3a3444); fill.intensity = 0.35;
        rim.color.set(0xa9c8ff); rim.intensity = 1.35;
        renderer.toneMappingExposure = 1.0;
        if (!plan) { scene.environmentIntensity = 0.85; rim.visible = true; }
      }
      return;
    }
    const c = s.config;
    app.sunDir = c.sun.dir;
    sun.color.set(c.sun.color); sun.intensity = c.sun.intensity;
    fill.color.set(c.fill.sky); fill.groundColor.set(c.fill.ground); fill.intensity = c.fill.intensity;
    rim.visible = !!c.rim;
    if (c.rim) { rim.color.set(c.rim.color); rim.intensity = c.rim.intensity; }
    scene.environment = s.rig ? s.rig.envTexture : s.env.texture;
    scene.environmentIntensity = c.env;
    renderer.toneMappingExposure = c.exposure;
    if (c.fog) {
      if (!scene.fog) scene.fog = new THREE.FogExp2(c.fog.color, c.fog.density);
      scene.fog.color.set(c.fog.color);
      scene.fog.density = c.fog.density * FOG;
    } else scene.fog = null;
  }

  app.frameHooks.push((dt) => {
    time.value += Math.min(dt ?? 0.016, 0.1);
    if (!current && !app.sunDir) return;
    apply();
    if (current?.update && current.group.visible) current.update(Math.min(dt ?? 0.016, 0.1));
    // the volumetric sky: its low-resolution pass and, now and then, its reflections
    if (current?.rig && current.group.visible && !document.hidden) current.rig.update(Math.min(dt ?? 0.016, 0.1), camera);
    // particles keep the same size on screen whatever the window size
    const scale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    current?.group.traverse((o) => {
      if (o.userData.isParticles) o.material.uniforms.uScale.value = scale;
      if (o.userData.trees && pack) pack.clearView(o, camera.position, app.controls.target);
    });
  });
  // Saved pictures keep their see-through background: no scape, no fog.
  app.hiddenInPictures.push(() => { if (current) scene.fog = null; return current ? [current.group] : []; });

  /* ------------------------------------------------- the left panel */

  const sectionEl = document.createElement('section');
  sectionEl.id = 'scapesSection';
  sectionEl.hidden = true;
  const heading = document.createElement('h3');
  heading.textContent = 'Scapes: surroundings';
  const note = document.createElement('p');
  note.className = 'note scape-note';
  note.textContent = 'Changes the ground, sky and light around your build. Your models stay where they are.';
  const gridEl = document.createElement('div');
  gridEl.className = 'grid';
  gridEl.id = 'scapesGrid';
  sectionEl.append(heading, note, gridEl);
  document.querySelector('#sections').prepend(sectionEl);

  for (const spec of SCAPES) {
    const button = document.createElement('button');
    button.className = 'item scape-item';
    button.dataset.scape = spec.id;
    button.dataset.tip = spec.build ? `Puts your build in the ${spec.name}.` : 'Back to the plain studio.';
    // found by name, its keywords, and the words scape, environment, background or world
    button.dataset.search = `${spec.name} ${spec.tags} ${spec.group} scape scapes environment background world surroundings`.toLowerCase();
    const img = document.createElement('img');
    img.alt = '';
    img.src = thumbnail(spec.thumb);
    img.classList.add('ready');
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = spec.name;
    const badge = document.createElement('small');
    badge.className = 'badge';
    badge.textContent = 'Environment';
    button.append(img, label, badge);
    button.addEventListener('click', () => choose(spec.id));
    gridEl.append(button);
  }
  function markChosen() {
    const id = current?.id ?? 'studio';
    for (const b of gridEl.children) b.classList.toggle('chosen', b.dataset.scape === id);
  }
  markChosen();

  // build the map that is showing once more, after its detail was changed
  async function again() { const id = current?.id; if (!id) return; dispose(current); current = null; apply(true); await choose(id, true); }

  app.scapes = { choose, again, list: SCAPES, get current() { return current?.id ?? 'studio'; } };
}
