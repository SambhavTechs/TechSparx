// Puts the newer features where they belong in the studio, so nothing needs a bar of its own:
//   top bar       Play
//   Share         Photo of This View
//   Scapes tab    starter worlds, and three folds: Road and City, Weather, Brushes and Game Pieces
//   People tab    a photo-scanned head, and opening your own character
//   inspector     Face and Skin for a person, Game Cards (WHEN / DO) for anything else
//   Look panel    the camera lens
// It only arranges and presses: the work is done by the files that own each tool.

import * as THREE from 'three';
import { skinTune } from './human-cast.js';
import { WORLDS, openWorld } from './starter-worlds.js';
import { openPhotoScan, importHuman } from './head-loader.js';

const MOODS = [['', 'Natural'], ['happy', 'Friendly smile'], ['focused', 'Heroic focus'], ['surprised', 'Surprised'], ['angry', 'Angry'], ['sad', 'Sad']];
const drawing = (path) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -4 36 32" width="144" height="112" fill="none" stroke="#8fb4d8" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`)}`;

export function initExtras(app) {
  const { $, state, world, camera, controls, renderer } = app;
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`techsparxExtras.${k}`); localStorage.setItem(`techsparxExtras.${k}`, v); } catch { /* nothing is remembered */ } return null; };
  const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const press = (label, tip, run, cls = 'btn wide') => { const b = make('button', cls); b.type = 'button'; b.dataset.tip = tip; b.append(make('span', '', label)); b.addEventListener('click', run); return b; };
  const fold = (title, ...kids) => { const d = make('details', 'extra-fold'); d.append(make('summary', '', title), ...kids); return d; };
  const slide = (label, min, max, step, value, { input = null, change = null, tip = '' }) => { const l = make('label', 'field', label), o = make('output'), i = Object.assign(make('input'), { type: 'range' }); Object.assign(i, { min, max, step, value }); if (tip) l.dataset.tip = tip; l.append(o, i); const show = () => { o.textContent = max <= 2 ? `${Math.round(i.value * 100)}%` : i.value; }; show(); i.addEventListener('input', () => { show(); input?.(+i.value); }); i.addEventListener('change', () => { change?.(+i.value); i.blur(); }); l.set = (v) => { if (document.activeElement !== i) { i.value = v; show(); } }; return l; };
  const tick = (label, on, change, tip = '') => { const l = make('label', 'check'), i = Object.assign(make('input'), { type: 'checkbox', checked: on }); if (tip) l.dataset.tip = tip; l.append(i, ` ${label}`); i.addEventListener('change', () => { change(i.checked); i.blur(); }); l.set = (v) => { i.checked = v; }; return l; };
  const pair = (...kids) => { const d = make('div', 'extra-pair'); d.append(...kids); return d; };

  /* ------------------------------------------------------- top bar and Share */
  $('#playGameBtn').addEventListener('click', (e) => { e.currentTarget.blur(); app.game.play(); });
  $('#viewPhotoBtn').addEventListener('click', () => app.game.shoot());

  $('#symmetry').addEventListener('change', (e) => { state.symmetry = e.target.checked; });

  /* -------------------------------------------------------------- Scapes tab */
  const W = app.ownWorld, section = make('section'), worlds = make('div', 'grid'); section.id = 'worldsSection';
  const openStarter = async (id) => { if (state.busy) return; try { await openWorld(app, id, extras); } catch (error) { console.error('starter-worlds.js', error); app.toast('That world could not be opened. Please try again.'); } };
  for (const w of WORLDS) { const b = make('button', 'item'), art = make('i', 'world-art'); b.type = 'button'; b.dataset.tip = w.tip; art.style.background = w.look; art.innerHTML = `<svg viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${w.art}</svg>`; b.append(art, make('span', 'name', w.name)); b.addEventListener('click', () => openStarter(w.id)); worlds.append(b); }

  const draw = press('Draw a Road and City', 'Lays a road with white balls you can drag. The city grows beside it.', () => W.drawRoad(), 'btn wide accent'), bits = make('div'), p0 = W.plan();
  const density = slide('City size', 0, 1, 0.05, p0.density, { change: (v) => W.set('density', v), tip: 'How close and how tall the buildings stand.' }), traffic = slide('Traffic', 0, 1, 0.05, p0.traffic, { change: (v) => W.set('traffic', v) }), walkers = slide('People', 0, 1, 0.05, p0.people, { change: (v) => W.set('people', v) });
  const loop = tick('Join the ends into a ring', false, (v) => W.set('loop', v)), park = tick('Ziplines between roofs', false, (v) => W.set('parkour', v));
  bits.append(pair(press('Edit Road', 'Shows the white balls. Drag one to bend the road, its arrow to lift it.', () => app.setTool('road')), press('Add Point', 'Carries the road on from its end. You can also click the ground.', () => W.addPoint())), density, traffic, walkers, loop, park,
    pair(press('Remove Point', 'Takes away the point you touched last.', () => W.removePoint()), press('New Buildings', 'Other buildings in other places.', () => W.set('seed', 1 + Math.floor(Math.random() * 9999)))), press('Clear Road', 'Takes the whole road away. Undo brings it back.', () => W.clearRoad()));
  const skies = make('div', 'extra-chips'); for (const [id, s] of Object.entries(W.SKIES)) { const b = make('button', 'chip', s.name); b.type = 'button'; b.dataset.sky = id; b.dataset.tip = s.tip; b.addEventListener('click', () => W.setSky(id)); skies.append(b); }
  const brushes = make('div', 'extra-chips'); for (const [id, k] of Object.entries(W.BRUSHES)) { const b = make('button', 'chip', k.name); b.type = 'button'; b.dataset.wb = id; b.dataset.tip = k.hint; b.addEventListener('click', () => W.pickBrush(id)); brushes.append(b); }
  const size = slide('Brush size', 6, 70, 1, W.brush.size, { input: (v) => { W.brush.size = v; } }), power = slide('Brush power', 0.1, 1, 0.05, W.brush.power, { input: (v) => { W.brush.power = v; } });
  const pieces = app.blueprints.panel.querySelector('.bp-kit'); pieces.previousElementSibling.remove();
  const road = fold('Road and City', draw, bits), sky = fold('Weather', skies), brush = fold('Brushes and Game Pieces', brushes, size, power, pieces);
  section.append(make('h3', '', 'Starter Worlds'), worlds, road, sky, brush); $('#scapesSection').before(section);
  const place = () => { section.hidden = document.querySelector('#tabs .tab.active')?.dataset.tab !== 'scapes' || !!$('#search').value.trim(); };
  $('#search').addEventListener('input', place); $('#tabs').addEventListener('click', place); place();

  /* -------------------------------------------------------------- People tab */
  $('#peopleGrid').append(
    app.libraryButton({ name: 'Photo Head Scan', image: drawing('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 7c2.500 0 4 1.900 3.700 4.500S14 16.500 12 16.500s-3.400-2.400-3.700-5S9.500 7 12 7z"/>'), tip: 'A real head, measured with hundreds of photographs.' }, () => openPhotoScan(app)),
    app.libraryButton({ name: 'Import Character', image: drawing('<path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/>'), tip: 'Open a MetaHuman or 3D scan (.glb, .gltf or .fbx). It stays on this computer.' }, () => importHuman(app)));

  /* --------------------------------------------------------------- inspector */
  const isPerson = (o) => !!o?.userData.person && !o.userData.hole, who = () => (isPerson(state.selected) ? state.selected : null);
  const mood = make('label', 'picker', 'Mood '), moods = make('select'); for (const [v, n] of MOODS) moods.append(new Option(n, v)); mood.append(moods);
  const chosen = new WeakMap(); moods.addEventListener('change', () => { const o = who(); if (o) { chosen.set(o, moods.value); app.humans.setMood(o, moods.value || null); } moods.blur(); });
  const tuned = (k, v) => { if (k === 'folds') skinTune.folds.setScalar(v); else skinTune[k].value = v; };
  for (const k of ['warm', 'pores', 'folds', 'spark']) { const v = parseFloat(store(`skin.${k}`)); if (v >= 0 && v <= 2) tuned(k, v); }
  const skin = (k) => ({ input: (v) => { tuned(k, v); app.revision++; }, change: (v) => store(`skin.${k}`, v) });
  let follow = store('gaze') !== 'off'; app.microLife = store('micro') !== 'off';
  const face = fold('Face and Skin', mood, press('Frame the Face', 'Moves the camera in for a portrait.', () => portrait()),
    tick('Blinks and small movements', app.microLife, (v) => { app.microLife = v; store('micro', v ? 'on' : 'off'); }), tick('Eyes follow the mouse', follow, (v) => { follow = v; if (!v) app.gazeAt = null; store('gaze', v ? 'on' : 'off'); }), tick('Light in the eyes', skinTune.spark.value > 0, (v) => { tuned('spark', v ? 1 : 0); store('skin.spark', v ? 1 : 0); app.revision++; }),
    slide('Skin warmth', 0, 2, 0.05, skinTune.warm.value, { ...skin('warm'), tip: 'How much light shines through ears, noses and fingers. Changes everybody.' }), slide('Pores', 0, 2, 0.05, skinTune.pores.value, skin('pores')), slide('Wrinkles', 0, 2, 0.05, skinTune.folds.x, skin('folds')));
  $('#personBox').append(face);
  const cards = fold('Game Cards', app.blueprints.panel); $('#picked').append(cards);

  const at = new THREE.Vector3();
  window.addEventListener('pointermove', (e) => {
    if (!follow || app.walking || e.target !== renderer.domElement) return;
    const o = who() ?? world.children.find((x) => isPerson(x) && x.visible); if (!o) return;
    const r = renderer.domElement.getBoundingClientRect(), far = Math.max(0.4, camera.position.distanceTo(o.position) * 0.55);
    app.gazeAt = at.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(far).add(camera.position);
  });

  /* -------------------------------------------------------------- the camera */
  const plain = camera.fov, ANGLE = { 0: plain, 35: 38, 50: 27, 85: 16 }, lens = make('label', 'picker', 'Lens '), mm = make('select'); for (const [v, n] of [[0, 'Default'], [35, '35 mm, wide'], [50, '50 mm, natural'], [85, '85 mm, portrait']]) mm.append(new Option(n, v)); lens.append(mm);
  mm.addEventListener('change', () => { const f = ANGLE[mm.value], k = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(f / 2)); camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); camera.fov = f; camera.updateProjectionMatrix(); controls.update(); mm.blur(); });      // the subject keeps its size
  document.querySelector('.look-panel .look-head')?.after(lens);
  function portrait() {
    const o = who(); if (!o) return; const b = app.worldBox(o), k = b.max.y - b.min.y, t = new THREE.Vector3(o.position.x, b.max.y - k * 0.085, o.position.z), f = new THREE.Vector3(0.3, 0.03, 1).normalize().applyQuaternion(o.quaternion);
    camera.fov = 16; camera.updateProjectionMatrix(); camera.position.copy(t).addScaledVector(f, (k * 0.19) / Math.tan(THREE.MathUtils.degToRad(8))); controls.target.copy(t); controls.update(); mm.value = 85;
  }

  /* ------------------------------------------------------ keeping it in step */
  function fill() {
    const p = W.plan(), on = W.on, has = on && p.points.length > 1; bits.hidden = !has; draw.hidden = has; density.set(p.density); traffic.set(p.traffic); walkers.set(p.people); loop.set(p.loop); park.set(p.parkour);
    for (const b of skies.children) b.classList.toggle('active', on && b.dataset.sky === p.mood); for (const b of brushes.children) b.classList.toggle('active', state.tool === 'worldbrush' && W.brush.brush === b.dataset.wb); size.hidden = power.hidden = !(state.tool === 'worldbrush' && W.BRUSHES[W.brush.brush].paint);
    const o = state.selected; cards.hidden = !o || isPerson(o) || !!o.userData.ground; if (isPerson(o)) moods.value = chosen.get(o) ?? '';
  }
  app.refreshHooks.push(fill); W.listen(fill); const setTool = app.setTool; app.setTool = (t) => { setTool(t); fill(); };
  // a car you can drive, for the game pieces
  app.vault = { async car() { const was = state.selected; await app.addModelFromUrl('proc:sports_coupe', 'Sports Car'); const o = state.selected; if (!o || o === was) return null; o.userData.blueprint = [{ when: 'key', do: 'drive', sound: 'chime', flip: false, reach: 3, every: 3, power: 9 }]; app.refreshInspector(); return o; } };
  const extras = {
    open(id) { if (id === 'road') { document.querySelector('#tabs .tab[data-tab="scapes"]')?.click(); road.open = true; } if (id === 'face') face.open = true; },
    lens(n) { mm.value = n; camera.fov = ANGLE[n]; camera.updateProjectionMatrix(); },
  };
  app.commands?.push(...WORLDS.map((w) => ({ name: `Starter world: ${w.name}`, run: () => openStarter(w.id) })));
  fill();
}
