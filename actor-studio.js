// Scanned Face: a full-screen studio for digital people. Characters and moods on the left, the picture in the middle,
// face, skin, shape and light on the right, and a timeline of emotions below.
//
// It has its own small renderer, so the main 3D view pauses while it is open and both never fight over the graphics
// card. Closing it gives everything back. Sliders write straight into the numbers the graphics card reads: moving one
// never rebuilds any part of the page.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadActor, SKIN_START } from './actor.js';
import { MOODS, BLENDS, BODY, READY, channels, mixer, Take, FaceLife } from './face-life.js';
import { RIGS, LENSES, lensAngle, studioLights, studioScreen } from './actor-light.js';

export { MOODS };
const SECTIONS = [['Brows', /^brow/], ['Eyes', /^eye/], ['Cheeks and nose', /^(cheek|nose)/], ['Jaw', /^jaw/], ['Mouth', /^mouth/]];
const plain = (name) => name.replace(/_[LR]$/, '').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const SKINS = [['sweat', 'Sweat', 'Wet shine, beads and drops that run'], ['flush', 'Blush', 'Blood in the cheeks, ears and nose'], ['grime', 'Dirt', 'Dust and ash in the creases'], ['age', 'Age lines', 'Folds that stay when the face is at rest'], ['oil', 'Natural shine', 'Oil on the forehead, nose and lips']];
const RECORD_RATE = 15, SLOW = 1000 / 48;

const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const press = (label, run, more = {}) => { const b = make('button', { className: 'btn', type: 'button', textContent: label, ...more }); b.addEventListener('click', run); return b; };
let open = null;

export async function openActorStudio(app, { file: firstFile = null, head = undefined } = {}) {      // file: a character to open at once; head: another scanned head (head-loader.js)
  if (open) return;
  /* ------------------------------------------------------------- the screen */

  const canvas = make('canvas', { ariaLabel: 'A human face. Drag to look around it.' }), status = make('p', { className: 'actor-status', textContent: 'Loading the face (5 MB)…' }), stats = make('p', { className: 'actor-stats' }), note = make('p', { className: 'actor-note' });
  status.setAttribute('role', 'status'); note.setAttribute('role', 'status');
  const left = make('aside', { className: 'actor-panel actor-left' }), right = make('aside', { className: 'actor-panel actor-right' }), line = make('footer', { className: 'actor-line' }), bar = make('header', { className: 'actor-bar' });
  left.setAttribute('aria-label', 'Characters and moods'); right.setAttribute('aria-label', 'Face, skin, shape and light'); line.setAttribute('aria-label', 'Emotion timeline');
  const dialog = make('dialog', { className: 'actor-studio' }, bar, left, make('div', { className: 'actor-view' }, canvas, status, note, stats), right, line); dialog.setAttribute('aria-label', 'Scanned Face');
  const side = (label, panel, name) => { const b = press(label, () => { panel.hidden = !panel.hidden; dialog.classList.toggle(name, panel.hidden); b.setAttribute('aria-pressed', String(!panel.hidden)); }); b.setAttribute('aria-pressed', 'true'); return b; };
  const lens = make('div', { className: 'actor-seg' }), tools = make('div', { className: 'actor-tools' }), leave = press('Close', () => dialog.close());
  lens.setAttribute('role', 'group'); lens.setAttribute('aria-label', 'Camera lens');
  bar.append(make('h2', { textContent: 'Scanned Face' }), side('Characters', left, 'no-left'), side('Controls', right, 'no-right'), make('i', { className: 'actor-gap' }), lens, tools, leave);
  document.body.append(dialog);
  let noteTimer = 0; const tell = (text) => { note.textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 6000); };

  const undo = [], wasPaused = app.paused; let closed = false;     // undo: everything to give back, last first
  app.paused = true;
  const close = () => {
    if (closed) return;
    closed = true; clearTimeout(noteTimer);
    for (const step of undo.reverse()) { try { step(); } catch (error) { console.warn('actor-studio: closing', error); } }
    dialog.remove(); app.paused = wasPaused; open = null;
  };
  open = { close };
  dialog.addEventListener('close', close); dialog.showModal();

  try {
    /* ----------------------------------------------------------- the camera */

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    undo.push(() => { renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss(); });
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.info.autoReset = false;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(lensAngle(85), 1, 0.05, 10), lights = studioLights(renderer, scene), output = studioScreen(renderer), orbit = new OrbitControls(camera, canvas);
    undo.push(() => lights.dispose(), () => output.dispose(), () => orbit.dispose());
    lights.set('Portrait'); Object.assign(orbit, { enableDamping: true, enablePan: false, minPolarAngle: 0.9, maxPolarAngle: 1.85 });

    let actor = null, life = null, busy = false, taking = false, recorder = null;
    const resize = () => {
      if (taking) return; const w = canvas.parentElement.clientWidth || 1, h = canvas.parentElement.clientHeight || 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setSize(w, h, false); output.size(canvas.width, canvas.height); camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    const watcher = new ResizeObserver(resize); watcher.observe(canvas.parentElement); undo.push(() => watcher.disconnect()); resize();
    // Another lens keeps the face the same size: the camera walks back as the view narrows.
    let mm = 85; const distance = () => (actor?.tall ?? 0.335) * 1.32 / 2 / Math.tan(lensAngle(mm) * Math.PI / 360);
    function useLens(next, start = false) {
      const from = Math.tan(camera.fov * Math.PI / 360); mm = next; camera.fov = lensAngle(mm); const away = start ? distance() : camera.position.distanceTo(orbit.target) * from / Math.tan(camera.fov * Math.PI / 360);
      if (start) camera.position.copy(orbit.target).add(new THREE.Vector3(0.17, 0.03, 0.98).multiplyScalar(away)); else camera.position.sub(orbit.target).setLength(away).add(orbit.target);
      orbit.minDistance = distance() * 0.3; orbit.maxDistance = distance() * 7; camera.far = orbit.maxDistance + 4; camera.updateProjectionMatrix(); orbit.update(); mark(lens, String(mm));
    }
    const mark = (box, value) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.value === value)); };
    for (const f of LENSES) lens.append(press(`${f} mm`, () => useLens(f), { value: String(f), title: f === 35 ? 'Wide: close and lively' : f === 50 ? 'Natural' : 'Portrait: calm and flattering' }));

    const face = await loadActor(renderer, head).catch((error) => { if (!head) throw error; console.warn('actor-studio: that head did not open, the built-in one is used', error); return loadActor(renderer); });
    if (closed) { face.dispose(); return; }
    undo.push(() => { if (actor && actor !== face) actor.dispose(); face.dispose(); });
    const scan = { ...face.facts, pores: face.pores };

    /* --------------------------------------------------- what the face is doing */

    // manual: the sliders. blends: how much of each mix. now: what is shown. All in the order of list.
    let list = [], manual, aim, now, mix, take = null, blends = {}; const at = { t: 0, on: false, rec: 0, last: 0 }, sliders = new Map(), shapes = {}, skin = { ...SKIN_START };
    const want = (name, value) => { const i = list.indexOf(name); if (i < 0) return; manual[i] = value; const s = sliders.get(name); if (s) s.value = value; };
    const calmBlends = () => { for (const [k, input] of Object.entries(blendInputs)) { blends[k] = 0; input.value = 0; } };
    const letGo = () => { if (at.on && !at.rec) play(false); at.show = false; };       // a slider in the hand wins over the timeline
    const mood = (values) => { letGo(); calmBlends(); for (const n of list) want(n, BODY.includes(n) ? (n === 'breath' ? 0 : skin[n] ?? 0) : values[n] ?? 0); };
    function pose(name, value) {                                   // for ready-made takes: a mood and blends as numbers
      const out = new Float32Array(list.length), base = new Float32Array(list.length); for (const k of BODY) base[list.indexOf(k)] = k === 'breath' ? 0 : SKIN_START[k]; for (const [k, v] of Object.entries(MOODS[name] ?? {})) if (list.includes(k)) base[list.indexOf(k)] = v; return mix(base, value, out);
    }

    /* -------------------------------------------------------------- the panels */

    const slide = (label, min, max, step, value, change, tip) => { const input = make('input', { type: 'range', min, max, step, value }); input.addEventListener('input', () => change(Number(input.value))); const row = make('label', { className: 'actor-slide' }, make('span', { textContent: label }), input); if (tip) row.title = tip; return [row, input]; };
    const tick = (label, on, change) => { const input = make('input', { type: 'checkbox', checked: on }); input.addEventListener('change', () => change(input.checked)); return make('label', { className: 'actor-tick' }, input, label); };
    const own = make('div', { className: 'actor-people' }), moods = make('div', { className: 'actor-moods' }), picker = make('input', { type: 'file', accept: '.glb,.gltf,.fbx', hidden: true });
    for (const [name, values] of Object.entries(MOODS)) moods.append(press(name, () => mood(values)));
    left.append(make('h3', { textContent: 'Characters' }), own, press('Open a character', () => picker.click(), { title: 'A .glb, .gltf or .fbx file from your computer' }), picker, make('p', { className: 'note', textContent: 'A scan or a rigged character. It stays on this computer.' }), make('h3', { textContent: 'Moods' }), moods);

    const tabs = make('div', { className: 'actor-seg actor-tabs' }), pages = {}; tabs.setAttribute('role', 'tablist');
    const page = (name) => { const box = make('div', { className: 'actor-page' }); box.setAttribute('role', 'tabpanel'); box.setAttribute('aria-label', name); pages[name] = box; const b = press(name, () => showPage(name), { value: name }); b.setAttribute('role', 'tab'); tabs.append(b); return box; };
    const showPage = (name) => { for (const [k, box] of Object.entries(pages)) box.hidden = k !== name; for (const b of tabs.children) b.setAttribute('aria-selected', String(b.value === name)); };
    const pFace = page('Face'), pSkin = page('Skin'), pShape = page('Shape'), pLight = page('Light'); right.append(tabs, ...Object.values(pages)); showPage('Face');

    const blendInputs = {}, fine = make('div', { className: 'actor-fine' }), habits = { blink: true, follow: true, idle: true, together: true };
    for (const [name, b] of Object.entries(BLENDS)) { blends[name] = 0; const [row, input] = slide(name, 0, 1, 0.01, 0, (v) => { letGo(); blends[name] = v; }, b.tip); blendInputs[name] = input; pFace.append(row); }
    const camButton = press('Copy my face', toggleCamera, { title: 'Your webcam moves this face. The video never leaves your computer.' });
    pFace.append(camButton, tick('Blink', true, (v) => { habits.blink = v; }), tick('Eyes follow the pointer', true, (v) => { habits.follow = v; }), tick('Small movements when still', true, (v) => { habits.idle = v; }), tick('Move left and right together', true, (v) => { habits.together = v; right.classList.toggle('both', !v); }), make('h3', { textContent: 'Every muscle' }), fine);
    const skinInputs = {}; for (const [k, label, tip] of SKINS) { const [row, input] = slide(label, 0, 1, 0.01, skin[k], (v) => { skin[k] = v; if (BODY.includes(k)) { letGo(); want(k, v); } else actor.skin.set(k, v); }, tip); skinInputs[k] = input; pSkin.append(row); }
    const [pupilRow, pupil] = slide('Pupil size', 0.6, 1.7, 0.01, 1, (v) => { if (actor.pupil !== null) actor.pupil = v; });
    pSkin.append(pupilRow, press('Reset the skin', () => { for (const k in SKIN_START) { skin[k] = SKIN_START[k]; skinInputs[k].value = skin[k]; if (BODY.includes(k)) want(k, skin[k]); else actor.skin.set(k, skin[k]); } letGo(); }));
    const rigs = make('div', { className: 'actor-moods' }), [turnRow, turn] = slide('Main light', -180, 180, 1, lights.turn, (v) => { lights.turn = v; lights.place(); });
    const light = (name) => { lights.set(name); turn.value = lights.turn; mark(rigs, name); };
    for (const [name, r] of Object.entries(RIGS)) rigs.append(press(name, () => light(name), { value: name, title: r.tip })); mark(rigs, 'Portrait');
    const detail = make('select', {}, ...[['auto', 'Automatic'], ['0', 'Full'], ['1', 'Middle'], ['2', 'Far away']].map(([value, textContent]) => make('option', { value, textContent }))); detail.addEventListener('change', () => actor.keepLevel(detail.value === 'auto' ? null : Number(detail.value)));
    const shadeTick = tick('Soft shadows in the creases', true, (v) => { output.creases = v; }); pLight.append(rigs, turnRow, shadeTick, make('label', { className: 'actor-slide' }, make('span', { textContent: 'Detail' }), detail));

    function fill() {                                              // the sliders this character has
      sliders.clear(); fine.replaceChildren(); pShape.replaceChildren();
      for (const [title, test] of SECTIONS) {
        const box = make('details', {}, make('summary', { textContent: title })), names = actor.expressions.filter((n) => test.test(n)); if (!names.length) continue;
        for (const name of names) {
          const one = name.endsWith('_L') ? 'left' : name.endsWith('_R') ? 'right' : '', other = one ? name.slice(0, -1) + (one === 'left' ? 'R' : 'L') : null;
          const [row, input] = slide(plain(name), 0, 1, 0.01, 0, (v) => { letGo(); want(name, v); if (other && habits.together) want(other, v); });
          if (one) row.firstChild.append(make('i', { textContent: ` ${one}` })); if (one === 'right') row.classList.add('second'); sliders.set(name, input); box.append(row);
        }
        fine.append(box);
      }
      if (!actor.expressions.length) fine.append(make('p', { className: 'note', textContent: 'This file has no expressions, so its face cannot move. The skin, light and camera still work.' }));
      if (actor.shapes.length) {
        const inputs = actor.shapes.map((n) => { const [row, input] = slide(plain(n), -1, 1, 0.01, shapes[n] ?? 0, (v) => { shapes[n] = v; actor.set(`shape_${n}`, v); }); pShape.append(row); return [n, input]; });
        pShape.append(make('div', { className: 'actor-moods' }, press('Someone new', () => { for (const [n, input] of inputs) { shapes[n] = Math.round((Math.random() + Math.random() - 1) * 85) / 100; input.value = shapes[n]; actor.set(`shape_${n}`, shapes[n]); } }), press('Reset', () => { for (const [n, input] of inputs) { shapes[n] = 0; input.value = 0; actor.set(`shape_${n}`, 0); } })), make('p', { className: 'note', textContent: 'Each slider mixes 100 real scanned people, so the face stays a believable one.' }));
      } else pShape.append(make('p', { className: 'note', textContent: 'Shape sliders work on the scanned face. An opened character keeps its own shape.' }));
      pupilRow.hidden = actor.pupil === null; detail.parentElement.hidden = !actor.facts; camButton.disabled = !actor.expressions.length;
      pFace.querySelector('.credit')?.remove(); if (actor.facts) pFace.append(make('p', { className: 'note credit', textContent: `The face, eyes, teeth, lashes and all 53 expressions are real 3D scans (ICT-FaceKit, © 2020 USC Institute for Creative Technologies, MIT License). ${actor.scanned.length ? 'Its skin pictures are scanned too.' : 'Its skin and eye colours are painted.'}` }));
    }

    /* ------------------------------------------------------------ the timeline */

    const track = make('div', { className: 'actor-track', tabIndex: 0 }), head = make('i', { className: 'actor-needle' }), clock = make('span', { className: 'actor-clock' }), keyBox = make('div', { className: 'actor-keys' }), playButton = press('Play', () => { if (at.rec) record(false); else play(!at.on); }, { className: 'btn primary' }), recButton = press('Record', () => record(!at.rec), { className: 'btn actor-rec', title: 'Records every slider you move, or your own face from the webcam' });
    track.setAttribute('role', 'slider'); track.setAttribute('aria-label', 'Time'); track.setAttribute('aria-valuemin', '0'); track.append(keyBox, head);
    const dropKey = press('Remove pose', () => { const k = take.near(at.t, 0.05); if (k) { take.remove(k); drawKeys(); } }), length = make('select', { ariaLabel: 'Length of the take' }, ...[3, 6, 10, 20].map((s) => make('option', { value: s, textContent: `${s} seconds`, selected: s === 6 })));
    const ready = make('select', { ariaLabel: 'Ready-made takes' }, make('option', { value: '', textContent: 'Ready-made takes' }), ...Object.keys(READY).map((n) => make('option', { value: n, textContent: n })));
    line.append(make('div', { className: 'actor-row' }, playButton, press('Add pose', () => { play(false); take.add(at.t, now); at.show = true; drawKeys(); tell('Pose saved here. Move along the line, change the face and add the next one.'); }, { title: 'Saves the face as it is now, at this moment' }), dropKey, recButton, clock, make('i', { className: 'actor-gap' }), ready, length, press('Clear', () => { play(false); take.clear(); drawKeys(); })), track);
    length.addEventListener('change', () => { take.length = Number(length.value); take.keys = take.keys.filter((k) => k.t <= take.length); seek(Math.min(at.t, take.length)); drawKeys(); });
    ready.addEventListener('change', () => { const rows = READY[ready.value]; ready.value = ''; if (!rows || !actor.expressions.length) return; const end = rows.at(-1)[0], room = [3, 6, 10, 20].find((s) => s >= end); length.value = room; take.length = room; take.clear(); for (const [t, { mood: name, ...b }] of rows) take.add(t, pose(name, b)); drawKeys(); seek(0); play(true); });
    function drawKeys() {
      keyBox.replaceChildren(...take.keys.filter((k) => !k.live).map((k) => { const b = make('button', { type: 'button', className: 'actor-key', ariaLabel: `Pose at ${k.t.toFixed(1)} seconds` }); b.style.left = `${k.t / take.length * 100}%`; b.key = k; return b; }));
      const live = take.keys.filter((k) => k.live); if (live.length > 1) { const s = make('i', { className: 'actor-live' }); s.style.left = `${live[0].t / take.length * 100}%`; s.style.width = `${(live.at(-1).t - live[0].t) / take.length * 100}%`; keyBox.prepend(s); }
      track.classList.toggle('empty', !take.keys.length); track.setAttribute('aria-valuemax', String(take.length)); needle(true);
    }
    let shown = -1; function needle(force) { const tenth = Math.round(at.t * 20); head.style.transform = `translateX(${at.t / take.length * track.clientWidth}px)`; if (tenth === shown && !force) return; shown = tenth; clock.textContent = `${at.t.toFixed(1)} / ${take.length} s`; track.setAttribute('aria-valuenow', at.t.toFixed(1)); dropKey.disabled = !take.near(at.t, 0.05); }
    function seek(t) { at.t = Math.min(take.length, Math.max(0, t)); at.show = take.keys.length > 0; needle(); }
    function play(on) { if (on && !take.keys.length) { tell('Add a pose first, or pick a ready-made take.'); on = false; } if (at.on && !on && at.show) hold(); at.on = on; at.show = on || at.show; if (on && at.t >= take.length - 0.01) at.t = 0; playButton.textContent = on ? 'Pause' : 'Play'; }
    function hold() { calmBlends(); for (let i = 0; i < list.length; i++) want(list[i], now[i]); }          // the sliders take over from where the take stopped
    function record(on) {
      if (on === !!at.rec) return; if (on && !actor.expressions.length) return;
      if (on) { at.on = false; at.show = false; if (at.t >= take.length - 0.2) at.t = 0; take.clear(at.t + 1e-4); at.rec = 1; at.last = -1; tell('Recording. Move the sliders, or press Copy my face.'); } else { at.rec = 0; take.thin(); at.t = 0; drawKeys(); play(true); tell('Recorded. Press Record again to replace it.'); }
      recButton.classList.toggle('active', on); recButton.textContent = on ? 'Stop' : 'Record'; playButton.disabled = false;
    }
    let slip = null; const timeAt = (e) => { const r = track.getBoundingClientRect(); return (e.clientX - r.left) / r.width * take.length; };
    track.addEventListener('pointerdown', (e) => { if (e.button || at.rec) return; play(false); const k = e.target.key ?? null; slip = { k }; track.setPointerCapture(e.pointerId); seek(k ? k.t : timeAt(e)); });
    track.addEventListener('pointermove', (e) => { if (!slip) return; if (slip.k) { if (take.move(slip.k, timeAt(e))) { drawKeys(); seek(slip.k.t); } } else seek(timeAt(e)); });
    const lift = () => { if (slip && at.show) hold(); slip = null; }; track.addEventListener('pointerup', lift); track.addEventListener('pointercancel', lift);
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return; e.stopPropagation(); const typing = e.target.matches('input, select'), pressing = e.target.matches('button, summary');
      if (e.key === ' ' && !typing && !pressing) { e.preventDefault(); play(!at.on); }
      if (e.target === track || (pressing && e.target.key)) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); play(false); seek(at.t + (e.key === 'ArrowLeft' ? -0.1 : 0.1)); hold(); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (e.target.key) seek(e.target.key.t); dropKey.click(); } else if (e.target.key && e.key === 'Enter') { e.preventDefault(); play(false); seek(e.target.key.t); hold(); } }
    });

    /* ------------------------------------------------- the webcam, files, pictures */

    let stopCamera = null, wait = false;
    async function toggleCamera() {
      if (stopCamera) { stopCamera(); stopCamera = null; camButton.textContent = 'Copy my face'; camButton.classList.remove('active'); return; } if (wait) return;
      wait = true; camButton.textContent = 'Starting…';
      try {
        const { startFaceCamera } = await import('./face-camera.js'), names = actor.expressions, stop = await startFaceCamera(names, (values) => { if (!values) return; if (at.on) play(false); at.show = false; for (let i = 0; i < names.length; i++) manual[i] = values[i]; });
        if (closed || names !== actor.expressions) stop(); else { stopCamera = stop; tell('This face now copies yours. Press Record to keep it.'); }
      } catch (error) { console.warn('face-camera.js', error); tell(error.message); }
      wait = false; camButton.textContent = stopCamera ? 'Stop copying' : 'Copy my face'; camButton.classList.toggle('active', !!stopCamera);
    }
    undo.push(() => stopCamera?.());

    async function wear(next) {                                    // puts another character in front of the camera
      if (stopCamera) await toggleCamera(); const before = actor; if (at.rec) record(false); actor = next; list = channels(actor.expressions); manual = new Float32Array(list.length); aim = new Float32Array(list.length); now = new Float32Array(list.length); mix = mixer(list); at.on = at.show = false; at.t = 0; take = new Take(list.length, Number(length.value)); playButton.textContent = 'Play';
      life = new FaceLife(actor, { still: matchMedia('(prefers-reduced-motion: reduce)').matches }); fill(); calmBlends(); for (const k in skin) actor.skin.set(k, skin[k]); for (const k of BODY) if (k !== 'breath') want(k, skin[k]); now.set(manual);
      if (before && before !== next) { scene.remove(before.root); if (before !== face) before.dispose(); } scene.add(actor.root); orbit.target.copy(actor.middle); lights.aim(actor.middle, actor.middle.y > 0.5); useLens(mm, true); drawKeys();
      renderer.setRenderTarget(output.target); const ready_ = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); await ready_;            // shaders differ between a target and the screen
    }
    const card = (name, picture, run) => { const b = make('button', { type: 'button', className: 'actor-card' }, picture ? make('img', { src: picture, alt: '' }) : make('span', { textContent: name[0]?.toUpperCase() ?? '?' }), make('b', { textContent: name })); b.addEventListener('click', async () => { if (busy || b.getAttribute('aria-pressed') === 'true') return; await run(); }); own.append(b); return b; };
    const choose = (b) => { for (const c of own.children) c.setAttribute('aria-pressed', String(c === b)); };
    const scannedCard = card('Scanned face', 'public/models/actor_head.png', async () => { await wear(face); choose(scannedCard); });
    async function load(file, b = null) {
      if (busy || taking) return; busy = true; status.hidden = false; status.textContent = `Opening ${file.name}…`;
      try {
        const { openHuman } = await import('./human-import.js'), next = await openHuman(file, renderer, scan, (t) => { status.textContent = t; }); if (closed) { next.dispose(); return; }
        await wear(next); if (closed) return; b ??= card(file.name.replace(/\.[^.]+$/, ''), null, () => load(file, b)); choose(b);
        const n = next.found, has = [n.skin && 'skin', (n.eye || n.cornea) && 'eyes', n.hair && 'hair', n.teeth && 'teeth'].filter(Boolean);
        tell(`${has.length ? `Found ${has.join(', ')}.` : 'No skin, eyes or hair were recognised by name, so the file keeps its own look.'} ${next.expressions.length} expressions.${next.smaller ? ` ${next.smaller} very large pictures were fitted to 4096 pixels.` : ''}`);
      } catch (error) { console.error('human-import.js', error); tell(`That file could not be opened. ${error.message}`); } finally { busy = false; status.hidden = true; }
    }
    picker.addEventListener('change', () => { const [f] = picker.files; picker.value = ''; if (f) load(f); });
    dialog.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); } }); dialog.addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); load(f); } });

    const work = (label, run, title) => { const b = press(label, async () => { if (busy || taking || at.rec || recorder) return; busy = true; const was = b.textContent; b.textContent = 'Working…'; await new Promise((r) => setTimeout(r, 30)); try { await run(b); } catch (error) { console.error('actor-studio.js', error); tell(`That did not work: ${error.message}`); } finally { b.textContent = was; busy = false; } }, { title }); tools.append(b); return b; };
    const stamp = () => (actor.facts ? 'scanned-face' : actor.root.name.replace(/[^\w-]+/g, '_') || 'character');
    work('Take photo', async (b) => {
      taking = true;
      try { const png = await output.photo(scene, camera, lights, { step: (p) => { b.textContent = `${Math.round(p * 100)}%`; }, stopped: () => closed }); if (png) { app.saveFile(png, `${stamp()}.png`, 'image/png'); tell('Photo saved: 64 pictures joined into one, with softer shadows and clean edges.'); } } finally { taking = false; if (!closed) resize(); }
    }, 'Slower and cleaner than the live view: real soft shadows, twice the size');
    work('Film take', async () => {
      if (!take.keys.length) throw new Error('add a pose or pick a ready-made take first.'); if (!window.MediaRecorder || !canvas.captureStream) throw new Error('this browser cannot record video.');
      const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)), stream = canvas.captureStream(60), parts = []; recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 20_000_000 }); recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      const finished = new Promise((yes, no) => { recorder.onstop = yes; recorder.onerror = (e) => no(e.error ?? new Error('the recorder stopped.')); });
      try { seek(0); play(true); recorder.start(); await finished; if (!closed) app.saveFile(new Blob(parts, { type }), `${stamp()}.${type.includes('mp4') ? 'mp4' : 'webm'}`, type); } finally { for (const t of stream.getTracks()) t.stop(); recorder = null; }
    }, 'Plays the timeline once and saves it as a video');
    for (const kind of ['glb', 'fbx']) work(`Export .${kind.toUpperCase()}`, async () => {
      play(false); const { exportPerson } = await import('./actor-export.js'), out = await exportPerson(kind, actor, renderer, take, list); if (closed) return; app.saveFile(out.data, `${stamp()}.${kind}`, kind === 'glb' ? 'model/gltf-binary' : 'application/octet-stream');
      tell(`Saved with every expression${out.clips ? ' and your take' : ''}. Pores, sweat and blush are drawn live and stay here.`);
    }, 'For Unity, Blender, Godot and other 3D programs');

    /* ------------------------------------------------------------- every frame */

    await wear(face); if (closed) return; choose(scannedCard);
    canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); life?.pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); });
    let last = performance.now(), frames = 0, counted = last, slow = 0, quick = 0;
    renderer.setAnimationLoop(() => {
      const t = performance.now(), took = t - last, dt = Math.min(took / 1000, 0.05); last = t;
      if (taking || !actor) return;
      if (at.on) { at.t += dt; if (at.t >= take.length) { if (recorder?.state === 'recording') { at.t = take.length; recorder.stop(); at.on = false; playButton.textContent = 'Play'; } else at.t %= take.length; } needle(); }
      if (at.show && !at.rec && take.sample(at.t, now)) { /* the take is what you see */ } else {
        mix(manual, blends, aim); const ease = 1 - Math.exp(-dt * 11);
        for (let i = 0; i < now.length; i++) { const d = aim[i] - now[i]; now[i] = d < 0.001 && d > -0.001 ? aim[i] : now[i] + d * ease; }
      }
      if (at.rec) { if (at.last < 0 || at.t - at.last >= 1 / RECORD_RATE) { take.add(at.t, now, true); at.last = at.t; } at.t = Math.min(take.length, at.t + dt); needle(); if (at.t >= take.length) record(false); }
      const n = actor.expressions.length; for (let i = 0; i < n; i++) actor.rig.put(i, now[i]);
      actor.skin.set('sweat', now[n]); actor.skin.set('flush', now[n + 1]); actor.skin.set('grime', now[n + 2]);
      life.blink = habits.blink && !(stopCamera && !at.show); life.follow = habits.follow; life.idle = habits.idle; life.update(dt, camera, now);
      orbit.update(dt); actor.update(camera, canvas.height, t / 1000, life.breath); renderer.info.reset(); output.draw(scene, camera); frames++;
      // Staying smooth: if frames keep coming late the crease shadows go first. The picture never gets blurrier.
      if (took > SLOW) { slow++; quick = 0; } else { quick++; if (quick > 120) slow = 0; }
      if (slow > 90 && output.creases) { output.creases = false; slow = 0; shadeTick.firstChild.checked = false; tell('Soft shadows are off to keep things smooth. You can switch them back on under Light.'); }
      if (t - counted > 1000) { stats.textContent = `${Math.round(frames * 1000 / (t - counted))} frames a second, ${Math.round(actor.triangles).toLocaleString('en')} triangles`; frames = 0; counted = t; }
    });
    status.hidden = true;
    if (firstFile) await load(firstFile);
  } catch (error) {
    if (closed) return;
    console.error('actor-studio.js', error);
    status.hidden = false; status.textContent = 'The face could not be loaded. Check your connection, then close this and open it again.';
  }
}
