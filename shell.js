// The studio shell: what you see first. Two modes, a handful of big buttons, and everything else one click further in.
//
//   bar     1 Blender Cycles Studio | 2 Unreal 5.8 World & Game, the render switch, starter worlds, snapshot, GLB, Play Game
//   mode 1  left: the vault of people and models, and the scene list. right: materials, face and pose, sculpting
//   mode 2  left: road and city, light and weather, brushes. right: blueprint cards
//   dock    Move, Rotate, Scale, Clay Sculpt, Carve Hole, Camera Lens, and More for the rest of the tools
//
// It only arranges and presses: the work is done by the files that own each tool.

import * as THREE from 'three';
import { makePerson, photoOf } from './people.js';
import { skinTune, again } from './human-cast.js';
import { WORLDS, openWorld } from './starter-worlds.js';
import { openActor, openPhotoScan, importHuman } from './head-loader.js';

const S = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  play: '<path d="M7 4.5v15l12-7.500z" fill="currentColor"/>', worlds: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', snap: '<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.4"/>', cube: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', rotate: '<path d="M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5"/>', scale: '<path d="M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7"/>', clay: '<path d="M4 18c2-8 5-3 7-8s6-7 9-4c2 3-2 5-3 8s-2 5-5 5H6c-1.500 0-2.300-.5-2-1z"/>', hole: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><ellipse cx="12" cy="8" rx="3.600" ry="1.800"/><path d="M8.400 8v6c0 1 1.600 1.800 3.600 1.800s3.600-.8 3.600-1.800V8"/>', lens: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><path d="M12 3.500v4M20.500 12h-4"/>', more: '<circle cx="5" cy="12" r="1.600" fill="currentColor"/><circle cx="12" cy="12" r="1.600" fill="currentColor"/><circle cx="19" cy="12" r="1.600" fill="currentColor"/>',
  head: '<path d="M12 3c4.500 0 7 3.200 6.500 7.500S15.500 19 12 19s-6-4.200-6.500-8.500S7.500 3 12 3zM9 10h.01M15 10h.01M10 14.500c1.200.8 2.800.8 4 0"/>', scan: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 7c2.500 0 4 1.900 3.700 4.500S14 16.500 12 16.500s-3.400-2.400-3.700-5S9.500 7 12 7z"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/>',
  car: '<path d="M3 15v-3l3-1 2-4h7l3 4 3 1v3h-2M5 15h-2M9 15h6"/><circle cx="7" cy="16" r="2"/><circle cx="17" cy="16" r="2"/>', tower: '<path d="M6 21V4h8v17M14 21V9h5v12M9 8h2M9 12h2M9 16h2M4 21h17"/>', tree: '<path d="M12 21v-6M12 3 6 11h3l-4 5h14l-4-5h3z"/>', robot: '<rect x="5" y="8" width="14" height="10" rx="2"/><path d="M12 8V4M9 13h.01M15 13h.01M3 12v3M21 12v3"/>', shapes: '<path d="M4 20h8v-8H4zM17 4l4 7h-8z"/><circle cx="17.500" cy="17" r="3.500"/>', search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l5 5"/>',
  road: '<path d="M8 21 10.500 3M16 21 13.500 3M12 6v2M12 11v2.500M12 17v3"/>', plus: '<path d="M12 5v14M5 12h14"/>',
};
const EMOTIONS = [['', 'Natural Alive', '🙂'], ['happy', 'Friendly Smile', '😊'], ['focused', 'Heroic Focus', '😤'], ['surprised', 'Surprised', '😮'], ['angry', 'Angry', '😠'], ['sad', 'Sad', '😢']];
const BALLS = [['skin', 'Realistic Skin', '#d9a184'], ['eyes', 'Wet Eyes', '#e9ecee'], ['carpaint', 'Car Paint', '#b3121d'], ['brushed', 'Brushed Metal', '#b9bfc6'], ['clearglass', 'Clear Glass', '#dff1f7'], ['neon', 'Glowing Neon', '#22e0ff'], ['stone', 'Stone', '#8b8a86'], ['wood', 'Wood', '#8a5a33']];
const BRUSH = { raise: '⛰', smooth: '〰', trees: '🌳', pines: '🌲', clear: '✂', crowd: '👥', ramp: '◢', zip: '⟋', car: '🚙' };

export function initShell(app) {
  const { $, state, world, camera, controls, renderer } = app, body = document.body;
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`techsparxShell.${k}`); localStorage.setItem(`techsparxShell.${k}`, v); } catch { /* nothing is remembered */ } return null; };
  const make = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
  const card = (icon, label, tip, run, cls = '') => { const b = make('button', `sh-card ${cls}`, `<i>${icon.startsWith('<img') ? icon : S(ICON[icon] ?? '')}</i><span></span>`); b.type = 'button'; b.lastChild.textContent = label; b.dataset.tip = tip; b.addEventListener('click', run); return b; };
  const fold = (title, open, id, ...kids) => { const d = make('details', 'sh-fold', '<summary></summary><div></div>'); d.firstChild.textContent = title; d.lastChild.append(...kids); d.open = store(`fold.${id}`) ? store(`fold.${id}`) === 'open' : open; d.addEventListener('toggle', () => store(`fold.${id}`, d.open ? 'open' : 'shut')); return d; };
  const grid = (...kids) => { const g = make('div', 'sh-grid'); g.append(...kids); return g; };
  const slide = (label, min, max, step, value, onInput, onChange = null, tip = '') => { const l = make('label', 'sh-slide', '<span></span><input type="range"><output></output>'), [s, i, o] = l.children; s.textContent = label; Object.assign(i, { min, max, step }); if (tip) l.dataset.tip = tip; const show = () => { o.textContent = max <= 1 ? `${Math.round(i.value * 100)}%` : i.value; }; l.set = (v) => { if (document.activeElement !== i) { i.value = v; show(); } }; i.value = value; show(); i.addEventListener('input', () => { show(); onInput?.(+i.value); }); i.addEventListener('change', () => { onChange?.(+i.value); i.blur(); }); return l; };
  const toggle = (label, on, change, tip = '') => { const l = make('label', 'sh-toggle', '<input type="checkbox" role="switch"><b></b><span></span>'); l.lastChild.textContent = label; if (tip) l.dataset.tip = tip; const i = l.firstChild; i.checked = on; i.addEventListener('change', () => { change(i.checked); i.blur(); }); l.set = (v) => { i.checked = v; }; return l; };
  const title = (t) => Object.assign(make('h4', 'sh-title'), { textContent: t });

  /* =================================================================== the bar */
  const bar = make('div', '', `
    <div class="sh-modes" role="tablist" aria-label="Mode"><button type="button" role="tab" data-mode="studio" data-tip="Build things and bring characters to life."><b>1</b><span>Blender Cycles Studio<small>Build &amp; Characters</small></span></button><button type="button" role="tab" data-mode="world" data-tip="Draw roads and cities, set the weather and make a game."><b>2</b><span>Unreal 5.8 World<small>World &amp; Game Mode</small></span></button></div>
    <div class="sh-render" role="group" aria-label="Render engine"><button type="button" data-render="studio" data-tip="Fast and rich: reflections, soft shadows and glow at 50 to 60 pictures a second."><span>Eevee High-Graphics<small>50–60 FPS</small></span></button><button type="button" data-render="spark" data-tip="Follows real rays of light. Hold still and the picture gets better and better."><span>Cycles Ray-Trace<small>Photoreal</small></span></button></div>
    <i class="sh-gap"></i>
    <button type="button" class="sh-btn" data-do="worlds" aria-expanded="false" data-tip="Five finished worlds to start from.">${S(ICON.worlds)}<span>Starter Worlds</span></button>
    <button type="button" class="sh-btn" data-do="snap" data-tip="Saves a sharp picture of what you see.">${S(ICON.snap)}<span>Snapshot</span></button>
    <button type="button" class="sh-btn" data-do="glb" data-tip="Saves your build as a .glb file for games, Blender and slides.">${S(ICON.cube)}<span>Export .GLB</span></button>
    <button type="button" class="sh-play" data-do="play" data-tip="Jump into your scene and play it. Alt+P">${S(ICON.play)}<span>PLAY GAME<small>Alt+P</small></span></button>`);
  bar.id = 'shellBar'; $('#topbar').after(bar);
  const worlds = make('div', 'sh-worlds'); worlds.id = 'starterWorlds'; worlds.hidden = true; body.append(worlds); worlds.setAttribute('role', 'dialog'); worlds.setAttribute('aria-label', 'Starter Worlds');
  worlds.innerHTML = '<h3>Starter Worlds</h3><p>Pick one, then press Play Game. Everything in it can be changed.</p><div></div>';
  for (const w of WORLDS) { const b = make('button', 'sh-world', `<i style="background:${w.look}"><svg viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${w.art}</svg></i><b></b><span></span>`); b.type = 'button'; b.querySelector('b').textContent = w.name; b.querySelector('span').textContent = w.tip; b.addEventListener('click', async () => { showWorlds(false); if (state.busy) return; try { await openWorld(app, w.id, shell); } catch (error) { console.error('starter-worlds.js', error); app.toast('That world could not be opened. Please try again.'); } }); worlds.lastElementChild.append(b); }
  function showWorlds(on = worlds.hidden) { worlds.hidden = !on; bar.querySelector('[data-do="worlds"]').setAttribute('aria-expanded', String(on)); if (on) worlds.querySelector('button').focus({ preventScroll: true }); }
  document.addEventListener('pointerdown', (e) => { if (!worlds.hidden && !e.target.closest('#starterWorlds, [data-do="worlds"]')) showWorlds(false); });
  worlds.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); showWorlds(false); bar.querySelector('[data-do="worlds"]').focus(); } }); app.closers.push(() => showWorlds(false));
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; b.blur();
    if (b.dataset.mode) mode(b.dataset.mode);
    if (b.dataset.render) render(b.dataset.render);
    ({ worlds: () => showWorlds(), snap: () => app.game.shoot(), glb: () => (app.exportGLB ? app.exportGLB() : $('#glbBtn').click()), play: () => app.game.play() })[b.dataset.do]?.();
  });
  function render(which) {
    if (which === 'spark' && app.openMap) { app.toast('Ray tracing works on your own build in the studio. In the open worlds, High-Graphics is the best there is.'); return; }
    app.shading.set(which); if (which === 'studio' && app.graphics?.mode === 'fast') app.graphics.set('auto'); sync();
  }

  /* ==================================================================== modes */
  let now = 'studio';
  function mode(next) { now = next === 'world' ? 'world' : 'studio'; body.classList.toggle('mode-world', now === 'world'); store('mode', now); for (const b of bar.querySelectorAll('[data-mode]')) b.setAttribute('aria-selected', String(b.dataset.mode === now)); if (now === 'studio' && ['road', 'worldbrush'].includes(state.tool)) app.setTool('move'); $('#library').scrollTop = 0; fill(); }

  /* ================================================== mode 1, left: the vault */
  const find = (tab, words = '') => { document.querySelector(`#tabs .tab[data-tab="${tab}"]`)?.click(); const s = $('#search'); s.value = words; s.dispatchEvent(new Event('input', { bubbles: true })); $('#tabs').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  async function addPerson(kind) { await app.working('Adding', async () => { if (!await again()) { app.toast('The people could not be loaded. Check your connection and try again.'); return; } const p = window.TechSparxHumans.newcomer(kind); app.spawn(makePerson(p), p.persona?.name ?? 'Person', { person: p }); }); tab('actor'); return state.selected; }
  async function addCar(id = 'sports_coupe', name = 'Sports Car') { const was = state.selected; await app.addModelFromUrl(`proc:${id}`, name); const o = state.selected; if (!o || o === was) return null; o.userData.blueprint = [{ when: 'key', do: 'drive', sound: 'chime', flip: false, reach: 3, every: 3, power: 9 }]; app.refreshInspector(); app.toast('Press Play Game, walk up to it and press F to drive.'); return o; }
  app.vault = { car: () => addCar(), person: addPerson };
  const faces = ['layla', 'leo', 'nina', 'tariq'].map((k) => card(`<img src="${photoOf(k)}" alt="">`, k[0].toUpperCase() + k.slice(1), 'A real scanned person. Pose them, change their mood, or play as them.', () => addPerson(k), 'photo'));
  const vault = make('div', 'sh-vault'); vault.id = 'vault';
  const list = make('ul', 'sh-list');
  vault.append(
    fold('Real Humans & Faces', true, 'people',
      grid(card('scan', 'Photorealistic Head Scan', 'A real head, measured with hundreds of photographs.', () => openPhotoScan(app)), card('head', '53-Expression Actor Rig', 'A Light Stage face with 53 expressions, living skin and wet eyes.', () => openActor(app))),
      card('upload', 'Import MetaHuman / 3D Scan .glb', 'Open your own character or scan. It stays on this computer.', () => importHuman(app), 'wide'), grid(...faces), Object.assign(card('head', 'All 12 people', 'Everyone you can add.', () => find('people')), { className: 'sh-link' })),
    fold('Kitbash & Shapes', true, 'kit', grid(
      card('car', 'Vehicles', 'Cars, trucks and more.', () => find('models', 'car')), card('tower', 'Skyscrapers', 'Towers, houses and shops.', () => find('models', 'building')), card('tree', 'Nature & Rocks', 'Trees, plants and stones.', () => find('models', 'tree')), card('robot', 'Sci-Fi Props', 'Robots, rockets and machines.', () => find('models', 'robot')), card('shapes', 'Basic Shapes', 'Boxes, balls and tubes to build with.', () => find('shapes')), card('search', 'Poly Pizza Search', 'Thousands of free models online. Type what you want.', () => { find('models'); $('#search').focus(); }))),
    fold('Scene List', false, 'scene', list));
  $('#library .search-row').before(vault);

  let listed = '';
  const EYE = S('<path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>'), SHUT = S('<path d="M3 3l18 18M4 9c-1.300 1.500-2 3-2 3s3.600 6.500 10 6.500c1.500 0 2.800-.3 4-.8M9 5.900c1-.3 2-.4 3-.4 6.400 0 10 6.500 10 6.500s-.8 1.500-2.300 3"/>'), LOCK = S('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), FREE = S('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.600-1.700"/>');
  function drawList() {
    if (!list.offsetParent) return; const all = world.children.filter((o) => !o.userData.ownWorld).slice(0, 200), sig = all.map((o) => `${o.userData.id}${o.userData.name}${+!!o.userData.hidden}${+!!o.userData.locked}${+(o === state.selected || state.extra.has(o))}${o.userData.supportId}`).join('|'); if (sig === listed) return; listed = sig;
    const row = (o, deep) => { const u = o.userData, li = make('li', `${o === state.selected || state.extra.has(o) ? 'on' : ''} ${u.hidden ? 'off' : ''}`, `<button type="button" class="nm"></button><button type="button" data-a="eye" aria-label="${u.hidden ? 'Show' : 'Hide'}">${u.hidden ? SHUT : EYE}</button><button type="button" data-a="lock" aria-label="${u.locked ? 'Unlock' : 'Lock'}" class="${u.locked ? 'shut' : ''}">${u.locked ? LOCK : FREE}</button>`); li.style.setProperty('--deep', deep); li.dataset.id = u.id; li.firstChild.textContent = u.name || 'Shape'; return li; };
    const rows = [], seen = new Set(), add = (o, deep) => { if (seen.has(o) || deep > 6) return; seen.add(o); rows.push(row(o, deep)); for (const c of all) if (c.userData.supportId === o.userData.id) add(c, deep + 1); };
    for (const o of all) if (!all.some((p) => p.userData.id === o.userData.supportId)) add(o, 0); for (const o of all) add(o, 0);
    list.replaceChildren(...(rows.length ? rows : [Object.assign(make('li', 'none'), { textContent: 'Nothing here yet. Add something from above.' })]));
  }
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]'), o = li && world.children.find((c) => String(c.userData.id) === li.dataset.id); if (!o) return; const act = e.target.closest('button')?.dataset.a, u = o.userData;
    if (act === 'eye') { app.pushUndo(); u.hidden = !u.hidden; o.visible = !u.hidden; if (u.hidden && state.selected === o) app.select(null); } else if (act === 'lock') { app.pushUndo(); u.locked = !u.locked; if (u.locked && state.selected === o) app.select(null); } else if (u.hidden || u.locked) app.toast(u.hidden ? 'Hidden: show it with the eye to pick it.' : 'Locked: unlock it with the padlock to pick it.'); else app.select(o);
    app.refreshInspector(); drawList();
  });

  /* ============================================ mode 2, left: road, light, brushes */
  const W = app.ownWorld, worldPanel = make('div', 'sh-vault'); worldPanel.id = 'worldPanel';
  const drawBtn = card('road', 'Draw Spline Highway / City', 'Lays a road with white handles you can drag. The city grows beside it.', () => W.drawRoad(), 'hero'), density = slide('City Density', 0, 1, 0.05, W.plan().density, null, (v) => W.set('density', v), 'How close and how tall the buildings stand.'), traffic = slide('AI Traffic', 0, 1, 0.05, W.plan().traffic, null, (v) => W.set('traffic', v)), walkers = slide('AI People', 0, 1, 0.05, W.plan().people, null, (v) => W.set('people', v));
  const loop = toggle('Join the ends into a ring', false, (v) => W.set('loop', v)), park = toggle('Ziplines from roof to roof', false, (v) => W.set('parkour', v)), roadBits = make('div', 'sh-stack');
  roadBits.append(grid(card('plus', 'Add Curve Point', 'Carries the road on from its end. You can also click the ground.', () => W.addPoint()), card('road', 'Edit Handles', 'Shows the white balls. Drag one to bend the road, its arrow to lift it.', () => app.setTool('road'))), density, traffic, walkers, loop, park,
    grid(Object.assign(card('plus', 'Remove Point', 'Takes away the point you touched last.', () => W.removePoint()), { className: 'sh-link' }), Object.assign(card('plus', 'New City Look', 'Other buildings in other places.', () => W.set('seed', 1 + Math.floor(Math.random() * 9999))), { className: 'sh-link' }), Object.assign(card('plus', 'Clear Road', 'Takes the whole road away. Undo brings it back.', () => W.clearRoad()), { className: 'sh-link' })));
  const skies = make('div', 'sh-skies'); for (const [id, s] of Object.entries(W.SKIES)) { const b = make('button', '', `<i style="background:${s.look}"></i><span></span>`); b.type = 'button'; b.dataset.sky = id; b.dataset.tip = s.tip; b.lastChild.textContent = s.name; b.addEventListener('click', () => W.setSky(id)); skies.append(b); }
  const brushes = make('div', 'sh-brushes'); for (const [id, b0] of Object.entries(W.BRUSHES)) { const b = make('button', '', `<i aria-hidden="true">${BRUSH[id]}</i><span></span>`); b.type = 'button'; b.dataset.wb = id; b.dataset.tip = b0.hint; b.lastChild.textContent = b0.name; b.addEventListener('click', () => W.pickBrush(id)); brushes.append(b); }
  const bSize = slide('Brush Size', 6, 70, 1, W.brush.size, (v) => { W.brush.size = v; }), bPower = slide('Brush Strength', 0.1, 1, 0.05, W.brush.power, (v) => { W.brush.power = v; });
  worldPanel.append(fold('Spline Road & Auto-City', true, 'road', drawBtn, roadBits), fold('Lumen Lighting Moods', true, 'sky', skies), fold('Quick World Brushes', true, 'brush', brushes, bSize, bPower));
  vault.after(worldPanel);

  /* ============================================================ mode 1, right */
  const insp = $('#inspector'), right = make('div', 'sh-right', '<div class="sh-tabs" role="tablist"><button type="button" role="tab" data-t="materials">Cycles Materials</button><button type="button" role="tab" data-t="actor">Actor Face &amp; Pose</button><button type="button" role="tab" data-t="sculpt">Sculpt &amp; Snap</button></div>'); right.id = 'shellRight';
  const panes = { materials: make('div', 'sh-pane'), actor: make('div', 'sh-pane'), sculpt: make('div', 'sh-pane') };
  right.append(...Object.values(panes)); let shown = 'materials';
  function tab(id) { shown = id; for (const b of right.querySelectorAll('[data-t]')) b.setAttribute('aria-selected', String(b.dataset.t === id)); for (const [k, p] of Object.entries(panes)) p.hidden = k !== id; store('tab', id); fill(); }
  right.querySelector('.sh-tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]')?.dataset.t; if (t) tab(t); });

  /* materials */
  const solids = () => (state.selected ? [state.selected, ...state.extra] : []).filter((o) => !o.userData.person && !o.userData.hole);
  const balls = make('div', 'sh-balls'); for (const [id, name, color] of BALLS) { const b = make('button', '', `<i class="ball ${id}" style="--c:${color}"></i><span></span>`); b.type = 'button'; b.dataset.ball = id; b.lastChild.textContent = name; b.dataset.tip = `Gives what you picked: ${name}.`; b.addEventListener('click', () => paint(id, color)); balls.append(b); }
  const setPbr = (o, more) => { const m = o.material; o.userData.pbr = { preset: '', metalness: m.metalness, roughness: m.roughness, transmission: 0, clearcoat: m.clearcoat ?? 0, emission: 0, wear: 0, wet: 0, ...o.userData.pbr, ...more }; };
  const tint = (hex) => { const p = $('#picker'); if (!p) return; p.value = hex; p.dispatchEvent(new Event('input', { bubbles: true })); p.dispatchEvent(new Event('change', { bubbles: true })); };
  function paint(id, color) { const what = solids(); if (!what.length) { app.toast(state.selected?.userData.person ? 'People already wear their own scanned skin. Pick a shape or a model.' : 'Pick a shape first, then choose a material.'); return; } const p = app.look.PRESETS[id]; app.pushUndo(); for (const o of what) setPbr(o, { preset: id, metalness: p.metalness, roughness: p.roughness, transmission: p.transmission, clearcoat: p.clearcoat, emission: p.emission, wear: 0, wet: 0 }); tint(color); app.revision++; app.refreshInspector(); fill(); }
  const color = make('label', 'sh-slide', '<span>Color</span><input type="color">'); color.lastChild.addEventListener('input', () => { if (solids().length) tint(color.lastChild.value); });
  let held = false; const live = (key, turn = (v) => v) => (v) => { if (!solids().length) return; if (!held) { app.pushUndo(); held = true; } for (const o of solids()) setPbr(o, { [key]: turn(v) }); }, let_ = () => { held = false; app.revision++; app.refreshInspector(); };
  const shine = slide('Shininess', 0, 1, 0.01, 0.5, live('roughness', (v) => 1 - v), let_), glow = slide('Glow', 0, 8, 0.1, 0, live('emission'), let_), matNote = make('p', 'sh-note');
  const tuned = (k, v) => { if (k === 'folds') skinTune.folds.setScalar(v); else skinTune[k].value = v; store(`skin.${k}`, v); app.revision++; }; for (const k of ['warm', 'pores', 'folds', 'spark']) { const v = parseFloat(store(`skin.${k}`)); if (Number.isFinite(v) && v >= 0 && v <= 2) { if (k === 'folds') skinTune.folds.setScalar(v); else skinTune[k].value = v; } }
  const pro = fold('Pro Shader Tweaks', false, 'pro', slide('SSS Warmth', 0, 2, 0.05, skinTune.warm.value, (v) => tuned('warm', v), null, 'How much light shines through ears, noses and fingers.'), slide('Pore Detail', 0, 2, 0.05, skinTune.pores.value, (v) => tuned('pores', v), null, 'How deep the pores are, up close.'), slide('Wrinkle Depth', 0, 2, 0.05, skinTune.folds.x, (v) => tuned('folds', v), null, 'How strongly the scanned folds of the skin show.'), Object.assign(make('p', 'sh-note'), { textContent: 'These three change the skin of the people in your scene.' }));
  panes.materials.append(matNote, balls, color, shine, glow, pro);

  /* face and pose */
  const people = () => world.children.filter((o) => o.userData.person && !o.userData.hole && o.visible), who = () => (state.selected?.userData.person ? state.selected : people()[0]) ?? null;
  const actNote = make('p', 'sh-note'), moods = make('div', 'sh-moods'), addWho = card('head', 'Add a Real Person', 'A scanned person walks into your scene.', () => addPerson('layla'), 'wide'), poses = make('label', 'sh-pick', '<span>Body Pose</span><select></select>'), pose = poses.lastChild;
  for (const [id, name, face] of EMOTIONS) { const b = make('button', '', `<i aria-hidden="true">${face}</i><span></span>`); b.type = 'button'; b.dataset.mood = id; b.lastChild.textContent = name; b.addEventListener('click', () => { const o = who(); if (!o) { app.toast('Add a person first.'); return; } app.humans.setMood(o, id || null); fill(); }); moods.append(b); }
  pose.addEventListener('change', () => { const o = who(); if (!o) return; if (state.selected !== o) app.select(o); const p = $('#pose'); p.value = pose.value; p.dispatchEvent(new Event('change', { bubbles: true })); pose.blur(); });
  let follow = store('gaze') !== 'off'; app.microLife = store('micro') !== 'off';
  const micro = toggle('Living Micro-Animations', app.microLife, (v) => { app.microLife = v; store('micro', v ? 'on' : 'off'); }, 'Blinking, tiny eye movements and looking about.'), gaze = toggle('Eyes Follow the Mouse', follow, (v) => { follow = v; if (!v) app.gazeAt = null; store('gaze', v ? 'on' : 'off'); }), spark = toggle('Eye Catchlight', skinTune.spark.value > 0, (v) => tuned('spark', v ? 1 : 0), 'The little lamp you see mirrored in a wet eye.');
  panes.actor.append(actNote, addWho, moods, poses, micro, gaze, spark, card('lens', 'Frame the Face (85mm)', 'Moves the camera in for a portrait.', () => portrait(), 'wide'), card('scan', 'Open the 53-Expression Actor', 'The big face studio, with an emotion timeline and photo lights.', () => openActor(app), 'wide'));
  const look = new THREE.Vector3();
  window.addEventListener('pointermove', (e) => { if (!follow || app.walking || e.target !== renderer.domElement) { if (!follow) app.gazeAt = null; return; } const o = who(); if (!o) return; const r = renderer.domElement.getBoundingClientRect(), far = Math.max(0.4, camera.position.distanceTo(o.position) * 0.55); look.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(far).add(camera.position); app.gazeAt = look; });
  function portrait() { const o = who(); if (!o) { app.toast('Add a person first.'); return; } const b = app.worldBox(o), k = b.max.y - b.min.y, t = new THREE.Vector3(o.position.x, b.max.y - k * 0.085, o.position.z), f = new THREE.Vector3(0.3, 0.03, 1).normalize().applyQuaternion(o.quaternion); camera.fov = 16; camera.updateProjectionMatrix(); camera.position.copy(t).addScaledVector(f, (k * 0.19) / Math.tan(THREE.MathUtils.degToRad(8))); controls.target.copy(t); controls.update(); mm = 85; drawLens(); }

  /* sculpting */
  const clay = make('div', 'sh-clay'); for (const [id, name, tip] of [['pull', 'Pull Up', 'Grab the clay and stretch it.'], ['dent', 'Push In', 'Press a dip into it.'], ['smooth', 'Smooth', 'Calm the bumps down.'], ['pinch', 'Pinch', 'Draw it together into a sharp edge.']]) { const b = make('button', ''); b.type = 'button'; b.dataset.clay = id; b.textContent = name; b.dataset.tip = tip; b.addEventListener('click', () => { state.brush = id; app.setTool('sculpt'); fill(); }); clay.append(b); }
  const mirror = (id) => (v) => { const i = $(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
  panes.sculpt.append(Object.assign(make('p', 'sh-note'), { textContent: 'Choose a brush, then drag on your shape.' }), clay, slide('Brush Size', 0.15, 2, 0.05, +$('#brushSize').value, mirror('#brushSize')), slide('Brush Power', 1, 10, 1, +$('#brushPower').value, mirror('#brushPower')), toggle('Symmetry (both sides at once)', false, (v) => { state.symmetry = v; }, 'What you do on the left also happens on the right.'), title('Snap'),
    grid(card('move', 'Drop to Floor', 'Lets it fall onto what is underneath.', () => { const o = state.selected; if (!o) { app.toast('Pick something first.'); return; } app.pushUndo(); o.userData.free = false; app.dropDown(o); app.revision++; app.refreshInspector(); }), card('cube', 'Snap to Surface', 'Puts it on top of the closest shape.', () => { if (!state.selected) { app.toast('Pick something first.'); return; } $('#topBtn').click(); })));

  /* the drawer with every other setting, and the blueprint cards of mode 2 */
  const drawer = fold('Advanced Tweaks', false, 'advanced', $('#nothingPicked'), $('#picked')); drawer.id = 'advanced'; const bp = make('div', 'sh-vault'); bp.id = 'blueprintBox'; bp.append(Object.assign(make('h3', 'sh-head'), { textContent: 'UE5 Blueprints' }), Object.assign(make('p', 'sh-note'), { textContent: 'WHEN this happens, DO that. No code.' }), app.blueprints.panel);
  insp.append(right, bp, drawer);

  /* ==================================================================== the dock */
  const dock = make('nav', ''); dock.id = 'dock'; dock.setAttribute('aria-label', 'Tools');
  for (const [id, icon, name, key] of [['move', 'move', 'Move', 'W'], ['rotate', 'rotate', 'Rotate', 'E'], ['resize', 'scale', 'Scale', 'R'], ['sculpt', 'clay', 'Clay Sculpt'], ['hole', 'hole', 'Carve Hole'], ['lens', 'lens', 'Camera Lens'], ['more', 'more', 'More']]) { const b = make('button', '', `${S(ICON[icon])}<span>${name}${key ? `<kbd>${key}</kbd>` : ''}</span>`); b.type = 'button'; b.dataset.dock = id; b.dataset.tip = { move: 'Drag things around.', rotate: 'Drag the rings to turn it.', resize: 'Drag the dots to stretch it.', sculpt: 'Shape it like clay.', hole: 'Click a side to cut a round hole through it (CSG).', lens: 'Wide, natural or portrait.', more: 'Walls and rooms, water, machines, circuits and more.' }[id]; dock.append(b); }
  const lenses = make('div', 'sh-lens'); lenses.hidden = true; for (const [n, f, t] of [[0, 0, 'Default'], [35, 38, '35mm Wide'], [50, 27, '50mm Natural'], [85, 16, '85mm Portrait']]) { const b = make('button', ''); b.type = 'button'; b.dataset.mm = n; b.dataset.fov = f; b.textContent = t; lenses.append(b); }
  $('#stage').append(dock, lenses); const plainFov = camera.fov; let mm = 0;
  const drawLens = () => { for (const b of lenses.children) b.setAttribute('aria-pressed', String(+b.dataset.mm === mm)); };
  lenses.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const f = +b.dataset.fov || plainFov, k = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(f / 2)); camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); camera.fov = f; camera.updateProjectionMatrix(); controls.update(); mm = +b.dataset.mm; drawLens(); lenses.hidden = true; }); drawLens();
  dock.addEventListener('click', (e) => { const b = e.target.closest('button'), id = b?.dataset.dock; if (!id) return; b.blur(); if (id === 'lens') { lenses.hidden = !lenses.hidden; return; } lenses.hidden = true; if (id === 'more') { body.classList.toggle('more-tools'); store('more', body.classList.contains('more-tools') ? 'on' : 'off'); fill(); return; } app.setTool(id); if (id === 'sculpt') tab('sculpt'); });
  if (store('more') === 'on') body.classList.add('more-tools'); const place = $('#viewSwitch'); if (place) $('#tools').append(place);

  const typing = (e) => e.target.matches?.('input:not([type="range"]):not([type="checkbox"]), select, textarea, [contenteditable]'), blocked = () => app.walking || app.openMap?.driving || state.presenting || state.busy || app.editMode?.active || app.modalActive?.() || app.paused || app.isBusy() || document.querySelector('dialog[open]') || [...document.querySelectorAll('.overlay')].some((o) => !o.hidden);
  window.addEventListener('keydown', (e) => { const t = { KeyW: 'move', KeyE: 'rotate', KeyR: 'resize' }[e.code]; if (!t || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || typing(e) || blocked()) return; e.preventDefault(); e.stopImmediatePropagation(); app.setTool(t); fill(); }, true);

  /* ==================================================================== the pill */
  const pill = make('div', ''); pill.id = 'fpsPill'; $('#stage').append(pill); let frames = 0, since = performance.now(); const count = () => { frames++; requestAnimationFrame(count); }; requestAnimationFrame(count);
  function sync() { const ray = app.shading?.mode === 'spark'; for (const b of bar.querySelectorAll('[data-render]')) b.setAttribute('aria-pressed', String((b.dataset.render === 'spark') === ray)); }
  setInterval(() => {
    if (document.hidden) { since = performance.now(); frames = 0; return; } const t = performance.now(), fps = Math.round((frames * 1000) / Math.max(1, t - since)); since = t; frames = 0; const ray = app.shading?.mode === 'spark';
    pill.innerHTML = `<b class="${fps >= 50 ? 'good' : fps >= 30 ? 'fair' : 'poor'}">${fps}</b> FPS <i></i> ${app.game.on ? 'Play' : now === 'world' ? 'World' : 'Studio'} <i></i> ${ray ? `Ray-Trace ${app.shading.samples || ''}` : 'High-Graphics'}`; sync(); drawList();
  }, 700);

  /* ==================================================== keeping it all in step */
  function fill() {
    for (const b of dock.querySelectorAll('[data-dock]')) b.setAttribute('aria-pressed', String(b.dataset.dock === state.tool || (b.dataset.dock === 'more' && body.classList.contains('more-tools'))));
    if (now === 'world') {
      const p = W.plan(), on = W.on, has = on && p.points.length > 1; roadBits.hidden = !has; drawBtn.hidden = has; density.set(p.density); traffic.set(p.traffic); walkers.set(p.people); loop.set(p.loop); park.set(p.parkour);
      for (const b of skies.children) b.setAttribute('aria-pressed', String(on && b.dataset.sky === p.mood)); for (const b of brushes.children) b.setAttribute('aria-pressed', String(state.tool === 'worldbrush' && W.brush.brush === b.dataset.wb)); bSize.hidden = bPower.hidden = !(state.tool === 'worldbrush' && W.BRUSHES[W.brush.brush].paint);
      return;
    }
    if (shown === 'materials') { const [o] = solids(); matNote.textContent = o ? `Material of: ${o.userData.name ?? 'Shape'}` : 'Pick a shape, then click a ball.'; for (const e of [color, shine, glow]) e.classList.toggle('sh-dim', !o); for (const b of balls.children) b.setAttribute('aria-pressed', String(!!o && o.userData.pbr?.preset === b.dataset.ball)); if (o) { if (document.activeElement !== color.lastChild) color.lastChild.value = `#${app.colorOf(o).getHexString()}`; shine.set(1 - (o.userData.pbr?.roughness ?? o.material.roughness)); glow.set(o.userData.pbr?.emission ?? 0); } }
    if (shown === 'actor') { const o = who(), m = o ? app.humans.mood(o) : null, p = $('#pose'); addWho.hidden = !!o; actNote.textContent = o ? `Acting: ${o.userData.name ?? 'Person'}` : 'There is nobody here yet.'; for (const b of moods.children) b.setAttribute('aria-pressed', String(!!o && b.dataset.mood !== '' && b.dataset.mood === m)); if (p && pose.options.length !== p.options.length) pose.replaceChildren(...[...p.options].map((x) => new Option(x.text, x.value))); if (o) pose.value = o.userData.person.pose ?? 'stand'; poses.hidden = !o; }
    if (shown === 'sculpt') for (const b of clay.children) b.setAttribute('aria-pressed', String(state.tool === 'sculpt' && state.brush === b.dataset.clay));
  }
  app.refreshHooks.push(fill); W.listen(fill);
  const wasTool = app.setTool; app.setTool = (t) => { wasTool(t); fill(); };
  const shell = app.shell = { mode, tab, lens: (n) => { mm = n; if (!n) { camera.fov = plainFov; camera.updateProjectionMatrix(); } drawLens(); }, worlds: showWorlds, get current() { return now; } };
  app.commands?.push(...WORLDS.map((w) => ({ name: `Starter world: ${w.name}`, run: () => openWorld(app, w.id, shell) })), { name: 'Mode 1: Blender Cycles Studio', run: () => mode('studio') }, { name: 'Mode 2: Unreal 5.8 World & Game', run: () => mode('world') });
  body.classList.add('has-shell'); tab(['materials', 'actor', 'sculpt'].includes(store('tab')) ? store('tab') : 'materials'); mode(store('mode') ?? 'studio'); sync();
}
