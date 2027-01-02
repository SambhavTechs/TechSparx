// Starts the new engine and connects the page's existing buttons, tabs and sliders
// to it. Opened with index.html?engine=next; the page's layout is not changed.
import * as THREE from 'three/webgpu';
import { createRenderer, pickTier } from './core/renderer.js';
import { SceneManager } from './core/scene-manager.js';
import { StreamClient } from './core/ue5-stream-client.js';
import { Foley } from './rage/foley-audio.js';
import { CharacterWorld } from './workspaces/character-world.js';
import { ElectronicsLab } from './workspaces/electronics-lab.js';
import { CadStudio } from './workspaces/cad-studio.js';
import { SplineCity } from './workspaces/spline-city.js';
import { startOnline } from './core/online.js';
import { ICONS } from './icons.js';

const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
const on = (q, type, fn) => { const el = typeof q === 'string' ? $(q) : q; el?.addEventListener(type, fn); return el; };
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
for (const el of $$('[data-icon]')) el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon] ?? ''}</svg>`;

let toastTimer = 0;
function say(text) { const t = $('#toast'); if (!t) return; t.textContent = text; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4200); }
function busy(text) { const b = $('#busy'); if (!b) return; b.hidden = !text; if (text) $('#busyText').textContent = text; }
const download = (blob, name) => { const a = make('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

/* Which workspace each library tab opens, and which of its sections it lists. */
const TABS = { shapes: ['cad', ['Shapes']], parts: ['cad', ['Machine Parts', 'Moving Machines']], people: ['character', null], scapes: ['city', null] };
const ROOMS = { cad: ['Workshop', 'Shapes, machine parts and moving mechanisms.'], electronics: ['Electronics Lab', 'An Arduino, a breadboard and live circuits.'], character: ['Character World', 'Walk, run and drive as a real scanned person.'], city: ['City Builder', 'Roads, buildings, traffic and flythroughs.'] };
const SHAPE_TOOLS = ['move', 'resize', 'rotate'];

async function start() {
  const stage = $('#stage'), viewport = $('#viewport'), choice = store.get('techsparx-next-quality') ?? 'high';
  const engine = await createRenderer(viewport, { quality: choice, forceWebGL: new URLSearchParams(location.search).get('gl') === '1' });
  const foley = new Foley(), manager = new SceneManager(engine, { onNotice: say, auto: choice === 'auto', onFrame });
  const rooms = { character: (e) => new CharacterWorld(e, { foley, person: store.get('techsparx-next-person') ?? 'ada' }), electronics: (e) => new ElectronicsLab(e, { foley }), cad: (e) => new CadStudio(e, { foley }), city: (e) => new SplineCity(e, { foley }) };
  const wire = (w) => { w.say = say; w.title = ROOMS[w.name][0]; online?.wire(w); w.changed = (quick) => { if (w === manager.current || !manager.current) refresh(quick); }; return w; };
  for (const [name, build] of Object.entries(rooms)) manager.register(name, (e) => wire(build(e)));
  const now = () => manager.current;
  let online = null;
  let tab = 'shapes', spinning = false, lastInfo = 0;

  /* ------------------------------------------------- opening a workspace */
  async function open(name, note = true) {
    if (manager.name !== name || !now()) {
      busy(`Opening ${ROOMS[name][0]}`); $('#picked').hidden = true;
      if (now()) online?.leave();
      try { const w = await manager.show(name); if (!w) return null; const saved = online?.enter(w) ? null : store.get(`techsparx-next-${name}`); if (saved) try { w.apply(JSON.parse(saved)); w.past = []; } catch (e) { console.warn('The saved work could not be read:', e); } }
      catch (error) { console.error(error); busy(''); say(`${ROOMS[name][0]} could not open. Check your internet connection and try again.`); return null; }
      busy('');
    }
    $('#circuitPanel').hidden = name !== 'electronics'; $('#circuitBtn')?.classList.toggle('active', name === 'electronics'); document.body.classList.remove('wiring'); foley.silence();
    store.set('techsparx-next-room', name); library(); refresh(); if (note && now().hint) say(now().hint); return now();
  }

  /* ------------------------------------------------------------ library */
  function card({ name, tip, image, add }) { const b = make('button', { className: 'item', type: 'button', title: tip ?? '' }); if (image) { const i = make('img', { src: image, alt: '', loading: 'lazy' }); i.onload = () => i.classList.add('ready'); b.append(i); } b.append(make('span', { className: 'name', textContent: name })); if (!image && tip) b.append(make('small', { textContent: tip })); b.onclick = async () => { try { await add(); refresh(); } catch (e) { console.error(e); say('That could not be added. Please try again.'); } }; return b; }
  function library() {
    const box = $('#sections'), find = ($('#search')?.value ?? '').trim().toLowerCase(), groups = new Map(), w = now(); box.replaceChildren(); $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    if (tab === 'models') groups.set('Workspaces', Object.entries(ROOMS).map(([k, [name, tip]]) => ({ name, tip, add: () => { tab = Object.keys(TABS).find((t) => TABS[t][0] === k) ?? 'models'; return open(k); } })));
    const only = w?.name === 'electronics' ? null : TABS[tab]?.[1];
    if (w && tab !== 'models' || w?.name === 'electronics') for (const i of w.items) if (!only || only.includes(i.section) || find) groups.set(i.section, [...(groups.get(i.section) ?? []), i]);
    for (const [title, list] of groups) { const some = list.filter((i) => !find || `${i.name} ${i.tip ?? ''}`.toLowerCase().includes(find)); if (!some.length) continue; const grid = make('div', { className: 'grid' }); grid.append(...some.map(card)); box.append(make('section', {}, make('h3', { textContent: title }), grid)); }
    if (!box.children.length) box.append(make('p', { className: 'note', textContent: 'Nothing here matches that.' }));
  }
  $$('.tab').forEach((t) => on(t, 'click', () => { tab = t.dataset.tab; if (TABS[tab]) open(TABS[tab][0]); else library(); })); on('#search', 'input', library);

  /* ---------------------------------------------------------- inspector */
  const hide = (el, no) => { if (el) el.style.display = no ? 'none' : ''; };
  let shown = null;
  function refresh(quick = false) {
    const w = now(); if (!w) return; const t = w.selected, m = w.measure ?? null, picked = $('#picked'); picked.hidden = !t; $('#nothingPicked').hidden = !!t; $('#undoBtn').disabled = !w.past.length; $('#redoBtn').disabled = !w.future.length; if (!t) { shown = null; return; }
    $('#pickedName').textContent = t.name;
    // Show only the controls that this selection really has.
    const size = ['width', 'height', 'depth'].map((k) => $(`#${k}`).closest('.field')), turn = ['spin', 'tilt', 'roll'].map((k) => $(`#${k}`).closest('.field')), paint = [$('#swatches'), $('#picker').closest('label'), $('#clear').closest('.field')], where = $('#posX').closest('details');
    const keep = new Set([$('#pickedName'), $('#partBox')]); if (m) { for (const el of [...size, ...turn, where, $('#resetShapeBtn')]) keep.add(el); if (m.paint) paint.forEach((el) => keep.add(el)); } if (m || w.remove) keep.add($('#deleteBtn')?.parentElement);
    for (const el of picked.children) { let show = keep.has(el); if (el.tagName === 'H3') { let n = el.nextElementSibling; show = false; while (n && n.tagName !== 'H3') { if (keep.has(n)) { show = true; break; } n = n.nextElementSibling; } if (el.textContent.startsWith('Motion')) show = false; } hide(el, !show); }
    hide($('#copyBtn'), !w.copy); hide($('#deleteBtn'), !m && !(t.kind || t.rope)); hide($('#magnet')?.closest('label'), true);
    if (m) { for (const k of ['width', 'height', 'depth']) { $(`#${k}`).value = m[k]; if (document.activeElement !== $(`#${k}Num`)) $(`#${k}Num`).value = m[k].toFixed(2); } for (const k of ['spin', 'tilt', 'roll']) { $(`#${k}`).value = m[k]; $(`#${k}Out`).textContent = `${m[k]}°`; } for (const [k, a] of [['posX', 'x'], ['posZ', 'z'], ['posY', 'y']]) if (document.activeElement !== $(`#${k}`)) $(`#${k}`).value = m[a].toFixed(2); $('#picker').value = `#${m.colour.toString(16).padStart(6, '0')}`; $('#clear').value = m.clear; $('#clearOut').textContent = `${m.clear}%`; }
    if (quick && shown === t) return; shown = t; const list = w.fields(), box = $('#partFields'); $('#partBox').hidden = !list.length; $('#partNote').textContent = ''; box.replaceChildren(...list.map(field));
  }
  function field(f) {
    const label = `${f.label}`; if (f.type === 'select') { const s = make('select', {}, ...Object.entries(f.options).map(([v, t]) => make('option', { value: v, textContent: t, selected: String(f.value) === v }))); s.onchange = () => f.set(s.value); return make('label', { className: 'picker' }, `${label} `, s); }
    if (f.type === 'check') { const c = make('input', { type: 'checkbox', checked: !!f.value }); c.onchange = () => f.set(c.checked); return make('label', { className: 'check' }, c, ` ${label}`); }
    const show = (v) => String(Math.round(v * 100) / 100), out = make('output', { textContent: show(f.value) }), r = make('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: f.value }); r.setAttribute('aria-label', label); let good = f.value, marked = false;
    r.oninput = () => { const v = Number(r.value), w = now(); if (!marked) { if (w.name === 'character') online?.touch(); else w.mark(); marked = true; } if (f.set && f.set(v) === false) { r.value = good; return; } good = v; out.textContent = show(v); }; r.onchange = () => { marked = false; f.commit?.(Number(r.value)); if (w_measured()) refresh(true); }; return make('div', { className: 'field' }, `${label} `, out, r);
  }
  const w_measured = () => !!now()?.measure;
  const set = (what, v) => { now()?.set?.(what, v); refresh(true); }; let editing = false; const begin = () => { if (!editing) { now()?.mark(); editing = true; } }, end = () => { editing = false; refresh(true); };
  for (const k of ['width', 'height', 'depth', 'spin', 'tilt', 'roll', 'clear']) { on(`#${k}`, 'input', (e) => { begin(); set(k, Number(e.target.value)); }); on(`#${k}`, 'change', end); }
  for (const k of ['width', 'height', 'depth']) on(`#${k}Num`, 'change', (e) => { begin(); set(k, Number(e.target.value)); end(); }); for (const [id, a] of [['posX', 'x'], ['posY', 'y'], ['posZ', 'z']]) on(`#${id}`, 'change', (e) => { begin(); set(a, Number(e.target.value)); end(); });
  on('#picker', 'input', (e) => { begin(); set('colour', parseInt(e.target.value.slice(1), 16)); }); on('#picker', 'change', end); on('#resetShapeBtn', 'click', () => { begin(); set('reset', 0); end(); });
  $('#swatches')?.replaceChildren(...['#ef476f', '#ff9f1c', '#ffd23f', '#19b87a', '#2ec4b6', '#5b7cfa', '#9b5de5', '#ff77c8', '#f4f4f6', '#3d405b', '#c68642', '#a8e6ff'].map((c) => { const b = make('button', { className: 'swatch', type: 'button' }); b.style.background = c; b.setAttribute('aria-label', `Color ${c}`); b.onclick = () => { begin(); set('colour', parseInt(c.slice(1), 16)); end(); }; return b; }));
  on('#copyBtn', 'click', () => { now()?.copy?.(); refresh(); }); on('#deleteBtn', 'click', () => { now()?.remove?.(); refresh(); }); on('#undoBtn', 'click', () => now()?.undo()); on('#redoBtn', 'click', () => now()?.redo());

  /* --------------------------------------------------------- tools, view */
  function tool(name) { const w = now(); if (SHAPE_TOOLS.includes(name) && w?.name !== 'cad') { if (w?.name === 'city') w.tool(name); $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === name)); return; } if (name === 'build') { tab = 'scapes'; return open('city', false).then((c) => { c?.tool('build'); mark(name); }); } if (name === 'ground') { tab = 'people'; return open('character', false).then((c) => { c?.select(c.sky); mark(name); }); } if (!SHAPE_TOOLS.includes(name)) return regular(); w.tool(name); mark(name); }
  const mark = (name) => $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === name)); $$('.tool').forEach((b) => on(b, 'click', () => tool(b.dataset.tool)));
  $$('#viewButtons [data-view]').forEach((b) => on(b, 'click', () => now()?.view.press(b.dataset.view))); on('#blueprintBtn', 'click', () => { const v = now()?.view; if (!v) return; const flat = v.goal.pitch > 1.45; v.goal.pitch = flat ? v.home.pitch : 1.5; v.goal.yaw = flat ? v.home.yaw : 0; }); on('#diveBtn', 'click', () => { const w = now(); if (w?.dive) w.dive(); else w?.view.zoom(w.view.goal.distance < 6 ? 2.6 : 0.38); });
  on('#playGameBtn', 'click', () => { tab = 'people'; open('character'); });

  /* ------------------------------------------------- motion and circuits */
  const motion = () => { const w = now(); if (w?.name !== 'cad') return; $('#motionPlay span').textContent = w.playing ? 'Pause' : 'Play'; $('#motionStop').hidden = false; $('#motionSpeed').value = w.rate; $('#motionSpeedOut').textContent = `${w.rate} rpm`; $('#motionInfo').textContent = w.things.some((t) => t.spec.build) ? '' : 'Add a moving machine from the Parts tab.'; };
  on('#motionBtn', 'click', async () => { const p = $('#motionPanel'); if (!p.hidden) { p.hidden = true; return; } if (now()?.name !== 'cad') { tab = 'parts'; await open('cad', false); } p.hidden = false; motion(); }); on('#motionPlay', 'click', () => { const w = now(); w.playing = !w.playing; motion(); }); on('#motionReverse', 'click', () => { now().direction *= -1; }); on('#motionStop', 'click', () => { const w = now(); w.playing = false; w.angle = 0; motion(); }); on('#motionClose', 'click', () => { $('#motionPanel').hidden = true; }); on('#motionSpeed', 'input', (e) => { now().rate = Number(e.target.value); motion(); }); for (const id of ['#motionLinks', '#motionHand']) hide($(id)?.closest('label'), true);
  const lab = () => (now()?.name === 'electronics' ? now() : null), circuit = () => { const w = lab(); if (!w) return; $('#circuitRun span').textContent = w.running ? 'Stop' : 'Run'; $('#wireBtn').classList.toggle('active', w.wiring); document.body.classList.toggle('wiring', w.wiring); };
  on('#circuitBtn', 'click', async () => { if (lab()) { $('#circuitPanel').hidden = !$('#circuitPanel').hidden; return; } tab = 'models'; await open('electronics'); circuit(); }); on('#circuitRun', 'click', () => { lab()?.run(); circuit(); }); on('#wireBtn', 'click', () => { const w = lab(); if (!w) return; w.wiring = !w.wiring; w.from = null; w.ring.visible = false; circuit(); }); on('#circuitClose', 'click', () => { $('#circuitPanel').hidden = true; }); on('#flowToggle', 'change', (e) => { if (lab()) lab().flow = e.target.checked; }); on('#soundToggle', 'change', (e) => foley.mute(!e.target.checked));
  for (const id of ['#circuitSample', '#boardSample']) on(id, 'click', () => { const w = lab(); if (!w) return; w.mark(); w.sample(); circuit(); refresh(); }); $('#wireColors')?.replaceChildren(...[0xd01818, 0x101010, 0xe0a010, 0x1f8a3a, 0x1f55c8, 0xe8e8e8, 0xe06a10, 0x7a35b0].map((c, i) => { const b = make('button', { className: `swatch${i ? '' : ' on'}`, type: 'button' }); b.style.background = `#${c.toString(16).padStart(6, '0')}`; b.setAttribute('aria-label', 'Wire color'); b.onclick = () => { $$('#wireColors .swatch').forEach((x) => x.classList.toggle('on', x === b)); const w = lab(); if (!w) return; w.colour = c; if (w.selected?.rope) { w.mark(); w.selected.colour = c; w.selected.skin.color.setHex(c); } }; return b; }));

  /* -------------------------------------------------------------- files */
  // A copy for this browser; accounts.js saves the project itself from the same button.
  const save = () => { const w = now(); if (w) store.set(`techsparx-next-${w.name}`, JSON.stringify(w.state())); if (!online) say('Saved in this browser.'); };
  on('#saveBtn', 'click', save); on('#clearBtn', 'click', () => { const w = now(); if (!w?.clearAll) return say('There is nothing to clear here.'); if (confirm('Clear everything in this workspace?')) { w.mark(); w.clearAll(); refresh(); } });
  const file = (ext) => async () => { const w = now(); if (!w?.glb) return say('Open the Workshop to save a 3D file. Use the Shapes tab.'); if (!w.things.length) return say('Add something first.'); busy('Making the file'); try { download(ext === 'glb' ? await w.glb() : w.stl(), `techsparx.${ext}`); } catch (e) { console.error(e); say('The file could not be made.'); } busy(''); }; on('#glbBtn', 'click', file('glb')); on('#exportBtn', 'click', file('stl'));
  const snap = () => new Promise((done) => { const w = now(); manager.pipeline.render({ sun: w.world?.direction ?? null, sunPower: w.world?.sunPower ?? 0, focus: w.view.focus }); engine.canvas.toBlob(done, 'image/png'); }); on('#pictureBtn', 'click', async () => { if (!now()) return; const b = await snap(); b ? download(b, 'techsparx.png') : say('The picture could not be saved.'); });
  on('#presentBtn', 'click', () => { spinning = true; stage.requestFullscreen?.().catch(() => {}); say('Press Esc to stop.'); }); document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) spinning = false; });
  on('#shareBtn', 'click', (e) => { e.stopPropagation(); const m = $('#shareMenu'); m.hidden = !m.hidden; $('#shareBtn').setAttribute('aria-expanded', String(!m.hidden)); }); document.addEventListener('click', () => { if ($('#shareMenu')) $('#shareMenu').hidden = true; });
  on('#settingsBtn', 'click', () => { $('#settings').hidden = false; $('#qualitySelect').value = store.get('techsparx-next-quality') ?? 'high'; }); on('#settingsCancel', 'click', () => { $('#settings').hidden = true; }); on('#settingsForm', 'submit', async (e) => { e.preventDefault(); $('#settings').hidden = true; const q = $('#qualitySelect').value; if (q === (store.get('techsparx-next-quality') ?? 'high')) return; store.set('techsparx-next-quality', q); busy('Changing the picture quality'); try { await manager.quality(pickTier(q, { webgpu: engine.gpu }).name, q === 'auto'); } catch (err) { console.error(err); say('That could not be changed. Refresh the page.'); } busy(''); refresh(); library(); });
  on('#helpBtn', 'click', () => { $('#welcome').hidden = false; }); on('#welcomeClose', 'click', () => { $('#welcome').hidden = true; }); on('#welcomeTour', 'click', () => { $('#welcome').hidden = true; if (!online) say(now()?.hint ?? ''); });

  /* Anything else on the page belongs to features that only the regular version has. */
  const regular = () => say('This is in the regular version of TechSparx. Open the page without ?engine=next to use it.');
  for (const id of ['pcSample', 'topBtn', 'fitBtn', 'scanBtn', 'voiceBtn']) on(`#${id}`, 'click', regular);

  /* ------------------------------------------------------------ pointer */
  const rayFor = (e) => { const r = engine.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), now().view.camera); return ray; }; let down = null, grab = null;
  on(engine.canvas, 'pointerdown', (e) => { engine.canvas.focus({ preventScroll: true }); const w = now(); if (!w || e.button) return; down = [e.clientX, e.clientY]; grab = w.grab?.(rayFor(e)) || null; if (grab) { w.view.enabled = false; w.view.pointers.clear(); } });
  on(engine.canvas, 'pointermove', (e) => { const w = now(); if (!w) return; if (grab) grab.move(rayFor(e)); else if (!e.buttons && w.hover) { const text = w.hover(rayFor(e)), h = $('#hint'); if (h && h.textContent !== text) h.textContent = text; } });
  const up = (e) => { const w = now(); if (!w) return; if (grab) { grab.end(); grab = null; w.view.enabled = true; refresh(); } if (down && e.type === 'pointerup' && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { w.click?.(rayFor(e)); refresh(); circuit(); } down = null; }; on(engine.canvas, 'pointerup', up); on(engine.canvas, 'pointercancel', up);
  const typing = (e) => e.target?.closest?.('input, select, textarea, [contenteditable]');
  addEventListener('keydown', (e) => { if (e.code === 'Escape') { for (const id of ['#welcome', '#settings']) if ($(id)) $(id).hidden = true; online?.app.closers.forEach((close) => close()); } const w = now(); if (!w || typing(e) || $$('.overlay').some((o) => !o.hidden)) return; const c = e.ctrlKey || e.metaKey; if (c && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? w.redo() : w.undo(); } else if (c && e.code === 'KeyY') { e.preventDefault(); w.redo(); } else if (c && e.code === 'KeyS') { e.preventDefault(); save(); } else if (c || e.altKey) return; else if (e.code === 'Delete' || e.code === 'Backspace') { w.remove?.(); refresh(); } else if (e.code === 'Escape') { if (lab()) { lab().wiring = false; lab().from = null; circuit(); } w.select(null); } else if (w.key?.(e.code, true)) e.preventDefault(); });
  addEventListener('keyup', (e) => now()?.key?.(e.code, false)); addEventListener('blur', () => now()?.keys?.clear());

  /* ------------------------------------------------------ Unreal Engine */
  const stream = new StreamClient(viewport, { onLive: () => { say('Showing the live picture from Unreal Engine.'); }, onLost: () => { say('Unreal Engine disconnected. Using the built-in engine.'); }, onState: (s) => { try { now()?.apply?.(s); } catch (e) { console.warn('Unreal sent something unusable:', e); } } }); stream.start(); let sent = 0;
  function onFrame(dt, w) {
    if (spinning) w.view.goal.yaw += dt * 0.35; lastInfo += dt; sent += dt;
    if (lastInfo > 0.25) { lastInfo = 0; if (w.name === 'electronics') $('#circuitInfo').textContent = w.info(); }
    if (stream.live && sent > 0.1) { sent = 0; const c = w.view.camera; stream.push({ workspace: w.name, camera: { position: c.position.toArray().map(round), rotation: c.quaternion.toArray().map(round), fov: round(c.fov) }, ...w.state() }); }
  }

  /* ------------------------------ accounts, chat, friends and projects */
  const picture = () => { const w = now(); if (!w) return ''; manager.pipeline.render({ sun: w.world?.direction ?? null, sunPower: w.world?.sunPower ?? 0, focus: w.view.focus }); const k = 360 / Math.max(engine.canvas.width, engine.canvas.height, 1), c = make('canvas', { width: Math.max(1, Math.round(engine.canvas.width * k)), height: Math.max(1, Math.round(engine.canvas.height * k)) }); c.getContext('2d').drawImage(engine.canvas, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.8); };
  try { online = startOnline({ $, $$, say, refresh: () => refresh(), open, manager, busy: () => editing || !!grab || now()?.view.enabled === false, picture, download }); addEventListener('beforeunload', (e) => { if (online.app.isDirty()) e.preventDefault(); }); setInterval(() => $('#saveBtn').classList.toggle('unsaved', online.app.isDirty()), 1500); }
  catch (error) { console.error(error); say('Accounts and chat could not start. Refresh the page to try again.'); }

  const room = store.get('techsparx-next-room'); tab = Object.keys(TABS).find((t) => TABS[t][0] === room) ?? (room === 'electronics' ? 'models' : 'shapes');
  if (!await open(Object.hasOwn(ROOMS, room ?? '') ? room : 'cad') && !now()) { tab = 'shapes'; await open('cad'); }
  circuit(); window.techSparxReady = true;
}
const round = (v) => Math.round(v * 1000) / 1000;
start().catch((error) => { console.error(error); const b = $('#bootError'); if (b) { b.textContent = 'The new engine could not start on this browser. Open the page without ?engine=next to use the regular version.'; b.hidden = false; } window.techSparxReady = true; });
