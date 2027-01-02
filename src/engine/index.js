// Starts the new engine and connects the page's existing buttons, tabs and sliders
// to it. index.html opens it unless the address says ?engine=old; the page's layout is not changed.
import * as THREE from 'three/webgpu';
import { createRenderer, pickTier } from './core/renderer.js';
import { SceneManager } from './core/scene-manager.js';
import { StreamClient } from './core/ue5-stream-client.js';
import { Foley } from './rage/foley-audio.js';
import { CharacterWorld } from './workspaces/character-world.js';
import { ElectronicsLab } from './workspaces/electronics-lab.js';
import { CadStudio, isMetal } from './workspaces/cad-studio.js';
import { createCore, gate } from './workspaces/workshop-core.js';
import { startTools } from './workspaces/workshop-tools.js';
import { SplineCity } from './workspaces/spline-city.js';
import { startOnline } from './core/online.js';
import { sketchPanel } from './workspaces/sketch-panel.js';
import { ICONS } from './icons.js';
import { PARTS, defaultsFor, makePart } from '../../machine.js';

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
const TABS = { shapes: ['cad', ['Shapes', 'Look']], parts: ['cad', ['Machine Parts', 'Moving Machines', 'Parts that Lock Together', 'Custom Shapes', 'Electronics Parts']], people: ['cad', ['People']], scapes: ['cad', ['Scapes']] };
const ROOMS = { cad: ['Workshop', 'Shapes, machine parts and moving mechanisms.'], electronics: ['Electronics Lab', 'An Arduino, a breadboard and live circuits.'], character: ['Character World', 'Walk, run and drive as a real scanned person.'], city: ['City Builder', 'Roads, buildings, traffic and flythroughs.'] };
const SHAPE_TOOLS = ['move', 'resize', 'rotate'], SHOP_TOOLS = ['sculpt', 'hole', 'precise'];
const PART_GROUPS = { generators: 'Custom Shapes', electronics: 'Electronics Parts' };

async function start() {
  const stage = $('#stage'), viewport = $('#viewport'), choice = store.get('techsparx-next-quality') ?? 'high';
  const engine = await createRenderer(viewport, { quality: choice, forceWebGL: new URLSearchParams(location.search).get('gl') === '1' });
  const foley = new Foley(), manager = new SceneManager(engine, { onNotice: say, auto: choice === 'auto', onFrame });
  // The Workshop's objects and tools live as long as the page does; the other places are made when they are opened.
  const shop = () => manager.current?.name === 'cad', run = gate(shop), core = run(() => createCore({ engine, $, $$, say, metal: isMetal })), shelf = (id, title, grid) => make('section', { id }, make('h3', { textContent: title }), make('div', { className: 'grid', id: grid })), shelves = { parts: shelf('cadSection', 'Part Workshop', 'cadGrid'), people: shelf('peopleSection', 'People', 'peopleGrid'), scapes: make('div', { id: 'worldShelf' }, shelf('scapesSection', 'Scapes: surroundings', 'scapesGrid')) };
  core.pipeline = manager.pipeline;
  const kit = startTools(core, { active: shop, shelves: Object.values(shelves), engine, busy });
  const closers = [...core.app.closers];
  const rooms = { character: (e) => new CharacterWorld(e, { foley, person: store.get('techsparx-next-person') ?? 'ada' }), electronics: (e) => new ElectronicsLab(e, { foley }), cad: (e) => new CadStudio(e, { core }), city: (e) => new SplineCity(e, { foley }) };
  const wire = (w) => { w.say = say; w.title = ROOMS[w.name][0]; online?.wire(w); w.changed = (quick) => { if (w === manager.current || !manager.current) refresh(quick); }; return w; };
  for (const [name, build] of Object.entries(rooms)) manager.register(name, (e) => wire(build(e)));
  const now = () => manager.current;
  const locking = Object.keys(PARTS).filter((k) => k !== 'lathe').map((kind) => ({ section: PART_GROUPS[PARTS[kind].group] ?? 'Parts that Lock Together', name: PARTS[kind].name, tip: PARTS[kind].tip, shape: () => makePart(kind, {}), add: () => core.app.spawn(makePart(kind, {}), PARTS[kind].name, { part: { kind, values: defaultsFor(kind), color: PARTS[kind].color } }) })); if (kit.turned) locking.push({ section: 'Custom Shapes', name: PARTS.lathe.name, tip: PARTS.lathe.tip ?? 'Draw half an outline and it is turned into a round part.', add: kit.turned });
  let online = null;
  let tab = 'shapes', spinning = false, lastInfo = 0;

  /* ------------------------------------------------- opening a workspace */
  async function open(name, note = true) {
    if (manager.name !== name || !now()) {
      busy(`Opening ${ROOMS[name][0]}`); $('#picked').hidden = true;
      if (now()) online?.leave(); if (shop()) { core.app.select(null); closers.forEach((close) => close()); }
      try { const w = await manager.show(name); if (!w) return null; const filled = await online?.enter(w), saved = filled ? null : store.get(`techsparx-next-${name}`); if (saved) try { w.apply(JSON.parse(saved)); w.past = []; } catch (e) { console.warn('The saved work could not be read:', e); } if (!filled) w.welcome?.(); }
      catch (error) { console.error(error); busy(''); say(`${ROOMS[name][0]} could not open. Check your internet connection and try again.`); return null; }
      busy('');
    }
    $('#motionPanel').hidden = true; for (const q of ['#viewSwitch', '#populationBtn', '#clearCrowdBtn']) if ($(q)) $(q).style.display = name === 'cad' ? '' : 'none'; $$('#picked *').forEach((el) => { if (name === 'cad') el.style.display = ''; }); $('#circuitPanel').hidden = name !== 'electronics'; $('#circuitBtn')?.classList.toggle('active', name === 'electronics'); document.body.classList.remove('wiring'); $('#wireColors').replaceChildren(...wireSets[name === 'electronics' ? 'lab' : 'shop']); if (name === 'electronics') for (const id of ['#circuitSample', '#boardSample', '#pcSample']) $(id).hidden = false; circuit(); foley.silence();
    store.set('techsparx-next-room', name); if (TABS[tab]?.[0] !== name && (tab !== 'models' || name === 'cad')) tab = name === 'cad' ? 'shapes' : 'models'; library(); refresh(); if (note && now().hint) say(now().hint); return now();
  }

  /* ------------------------------------------------------------ library */
  /* Pictures of the things themselves, drawn one at a time the first time a card is looked at. `shape()` gives a geometry, or { object, done }. */
  const pictures = new Map(), waiting = []; let drawing = 0;
  const seen = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { seen.unobserve(e.target); waiting.push(e.target); } while (drawing < 3 && waiting.length > drawing) { drawing++; setTimeout(drawNext, 0); } }, { rootMargin: '200px' });
  async function drawNext() {
    const i = waiting.shift(); if (!i) { drawing--; return; }
    if (i.isConnected) { const { key, shape } = i.item; try { if (!pictures.has(key)) { const made = await shape(), plain = made.isBufferGeometry ? new THREE.MeshBasicMaterial({ vertexColors: true }) : null; try { pictures.set(key, core.app.thumbnail(plain ? new THREE.Mesh(made, plain) : made.object)); } finally { plain?.dispose(); if (plain) made.dispose(); else made.done?.(); } } i.src = pictures.get(key); } catch (e) { console.warn(`No picture for ${key}:`, e); i.remove(); } }
    setTimeout(drawNext, 8);
  }
  function card({ name, tip, image, add, shape, section }) { const b = make('button', { className: 'item', type: 'button', title: tip ?? '' }), key = `${section}/${name}`; if (!image && shape) { const i = make('img', { alt: '' }); i.onload = () => i.classList.add('ready'); b.append(i); image = pictures.get(key); if (image) i.src = image; else { i.item = { key, shape }; seen.observe(i); } } else if (image) { const i = make('img', { src: image, alt: '', loading: 'lazy' }); i.onload = () => i.classList.add('ready'); b.append(i); } b.append(make('span', { className: 'name', textContent: name })); if (!image && !shape && tip) b.append(make('small', { textContent: tip })); b.onclick = async () => { try { await add(); refresh(); } catch (e) { console.error(e); say('That could not be added. Please try again.'); } }; return b; }
  function library() {
    const box = $('#sections'), find = ($('#search')?.value ?? '').trim().toLowerCase(), groups = new Map(), w = now(); seen.disconnect(); box.replaceChildren(); $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    if (tab === 'models') groups.set('Workspaces', Object.entries(ROOMS).map(([k, [name, tip]]) => ({ name, tip, add: () => { tab = k === 'cad' ? 'shapes' : 'models'; return open(k); } })));
    const only = shop() ? TABS[tab]?.[1] : null, place = (k) => groups.set(ROOMS[k][0], [{ name: ROOMS[k][0], tip: ROOMS[k][1], add: () => { tab = 'models'; return open(k); } }]);
    if (w && (tab !== 'models' || !shop() || find)) for (const i of shop() ? [...w.items, ...locking] : w.items) if (!only || only.includes(i.section) || find) groups.set(i.section, [...(groups.get(i.section) ?? []), i]);
    for (const [title, list] of groups) { const some = list.filter((i) => !find || `${i.name} ${i.tip ?? ''}`.toLowerCase().includes(find)); if (!some.length) continue; const grid = make('div', { className: 'grid' }); grid.append(...some.map(card)); box.append(make('section', {}, make('h3', { textContent: title }), grid)); }
    const mine = shop() ? shelves[tab] : null; if (mine) { for (const b of mine.querySelectorAll('.item')) b.hidden = !!find && !(b.dataset.search ?? b.textContent.toLowerCase()).includes(find); const worlds = mine.querySelector('#worldsSection'); if (worlds) worlds.hidden = false; box.append(mine); }
    if (mine && !find && (tab === 'people' || tab === 'scapes')) { place(tab === 'people' ? 'character' : 'city'); const [title, [i]] = [...groups].at(-1); box.append(make('section', {}, make('h3', { textContent: title }), make('div', { className: 'grid' }, card(i)))); }
    if (tab === 'models' || (find && shop())) readyMade(box, find);
    searchOnline(box, find); if (!box.children.length) box.append(make('p', { className: 'note', textContent: 'Nothing here matches that.' }));
  }
  /* Ready-made models: a pack at a time, or everything that matches the search. */
  const ready = { pack: 0, shown: 24, find: '' };
  function readyMade(box, find) {
    const { models } = kit, part = make('section', { id: 'librarySection' }); box.append(part); if (ready.find !== find) Object.assign(ready, { find, shown: 24 });
    if (!models.models.length) { part.append(make('h3', { textContent: 'Model Library' }), make('p', { className: 'note', textContent: 'Loading models' })); models.load().then(() => { if (part.isConnected) library(); }, (e) => { console.error(e); part.lastChild.textContent = 'The model list could not load. Check your connection.'; part.append(make('button', { className: 'btn wide', type: 'button', textContent: 'Try Again', onclick: () => library() })); }); return; }
    const list = find ? models.find(find) : models.models.filter((m) => m.pack === ready.pack); if (!list.length) { part.remove(); return; }
    part.append(make('h3', { textContent: find ? `Model Library (${list.length} found)` : `Model Library (${models.models.length})` }));
    if (!find) part.append(make('div', { id: 'chips' }, ...models.packs.map((label, i) => make('button', { className: `chip${i === ready.pack ? ' active' : ''}`, type: 'button', textContent: label, onclick: () => { Object.assign(ready, { pack: i, shown: 24 }); library(); } }))));
    const grid = make('div', { className: 'grid' }), more = make('button', { id: 'moreBtn', className: 'btn wide', type: 'button', textContent: 'Show More' }), fill = () => { for (const m of list.slice(grid.children.length, ready.shown)) grid.append(card({ ...m, tip: `Adds ${m.name}.`, add: () => addReady(m) })); more.hidden = list.length <= ready.shown; };
    more.onclick = () => { ready.shown += 24; fill(); }; fill(); part.append(grid, more);
  }
  async function addReady(m) {
    if (!shop()) { if (!await open('cad', false)) return; tab = 'models'; library(); }
    busy(`Adding ${m.name}`); try { await m.add(); } finally { busy(''); }
  }
  /* Poly Pizza, an outside library of free models, searched with the student's own key (Settings). */
  let asking = null, askTimer = 0;
  function searchOnline(box, find) {
    clearTimeout(askTimer); asking?.abort(); const key = store.get('polyPizzaKey'), base = (store.get('polyPizzaProxy') || 'https://api.poly.pizza').replace(/\/+$/, ''); if (find.length < 2 || !shop()) return;
    const note = make('p', { className: 'note', textContent: key ? 'Searching Poly Pizza' : 'Add a free Poly Pizza key in Settings to search thousands of online models too.' }), grid = make('div', { className: 'grid' }); box.append(make('section', {}, make('h3', { textContent: 'Online Models' }), note, grid)); if (!key) return;
    askTimer = setTimeout(async () => {
      const mine = (asking = new AbortController());
      try {
        const answer = await fetch(`${base}/v1/search/${encodeURIComponent(find)}?limit=50`, { headers: { 'X-Auth-Token': key }, signal: mine.signal });
        if (answer.status === 401 || answer.status === 403) { note.textContent = 'That key did not work. Check it with the settings button.'; return; } if (answer.status === 429) { note.textContent = 'Too many searches at once. Wait a moment and try again.'; return; } if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        const found = ((await answer.json()).results ?? []).filter((m) => m.Download); if (mine.signal.aborted) return; note.textContent = found.length ? `${found.length} found. Click one to add it.` : 'Nothing found on Poly Pizza.';
        for (const m of found) { const name = m.Title || 'Model', by = m.Creator?.Username ?? ''; grid.append(card({ name, image: m.Thumbnail, tip: by && `by ${by}`, add: () => core.app.addModelFromUrl(m.Download, name, m.Attribution || [name, by && `by ${by}`, m.Licence].filter(Boolean).join(' - ')) })); }
      } catch (e) { if (e.name === 'AbortError') return; console.error(e); note.textContent = 'The browser could not reach Poly Pizza. A teacher can add the connection helper in Settings.'; }
    }, 450);
  }
  $$('.tab').forEach((t) => on(t, 'click', () => { tab = t.dataset.tab; if (TABS[tab]) open(TABS[tab][0]); else library(); })); on('#search', 'input', library);

  /* ---------------------------------------------------------- inspector */
  const hide = (el, no) => { if (el) el.style.display = no ? 'none' : ''; };
  let shown = null;
  const nextBox = make('div', { id: 'nextBox', hidden: true }); $('#partBox').before(nextBox); let drawn = '';
  /** The Workshop's own inspector does the rest; this adds the settings of parts made in this engine. */
  function shopFields() {
    if (!shop()) return; const w = now(), o = w.selected, sig = o ? JSON.stringify([o.userData.id, o.userData.next?.kind, o.userData.next?.values, o.userData.pbr?.preset, o.userData.hole]) : ''; if (sig === drawn && !nextBox.hidden === !!o) return; if (nextBox.contains(document.activeElement) && document.activeElement.type === 'range' && o && drawn.startsWith(JSON.stringify([o.userData.id]).slice(0, -1))) { drawn = sig; return; }
    drawn = sig; const list = w.fields(); nextBox.hidden = !list.length; nextBox.replaceChildren(make('h3', { textContent: 'Part Settings' }), ...list.map(field));
  }
  core.app.refreshHooks.push(shopFields);
  function refresh(quick = false) {
    const w = now(); if (!w) return; if (shop()) { core.app.refreshInspector(); return; } nextBox.hidden = true; if (w.name === 'electronics') sketch.draw(); const t = w.selected, m = w.measure ?? null, picked = $('#picked'); picked.hidden = !t; $('#nothingPicked').hidden = !!t; $('#undoBtn').disabled = !w.past.length; $('#redoBtn').disabled = !w.future.length; if (!t) { shown = null; return; }
    $('#pickedName').textContent = t.name;
    // Show only the controls that this selection really has.
    const size = ['width', 'height', 'depth'].map((k) => $(`#${k}`).closest('.field')), turn = ['spin', 'tilt', 'roll'].map((k) => $(`#${k}`).closest('.field')), paint = [$('#swatches'), $('#picker').closest('label'), $('#clear').closest('.field')], where = $('#posX').closest('details');
    const keep = new Set([$('#pickedName'), $('#partBox')]); if (m) { for (const el of [...size, ...turn, where, $('#resetShapeBtn')]) keep.add(el); if (m.paint) paint.forEach((el) => keep.add(el)); } if (m || w.remove) keep.add($('#deleteBtn')?.parentElement);
    for (const el of picked.children) { if (el === nextBox) continue; let show = keep.has(el); if (el.tagName === 'H3') { let n = el.nextElementSibling; show = false; while (n && n.tagName !== 'H3') { if (keep.has(n)) { show = true; break; } n = n.nextElementSibling; } if (el.textContent.startsWith('Motion')) show = false; } hide(el, !show); }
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
  const set = (what, v) => { if (shop()) return; now()?.set?.(what, v); refresh(true); }; let editing = false; const begin = () => { if (!editing && !shop()) { now()?.mark(); editing = true; } }, end = () => { editing = false; if (!shop()) refresh(true); };
  for (const k of ['width', 'height', 'depth', 'spin', 'tilt', 'roll', 'clear']) { on(`#${k}`, 'input', (e) => { begin(); set(k, Number(e.target.value)); }); on(`#${k}`, 'change', end); }
  for (const k of ['width', 'height', 'depth']) on(`#${k}Num`, 'change', (e) => { begin(); set(k, Number(e.target.value)); end(); }); for (const [id, a] of [['posX', 'x'], ['posY', 'y'], ['posZ', 'z']]) on(`#${id}`, 'change', (e) => { begin(); set(a, Number(e.target.value)); end(); });
  on('#picker', 'input', (e) => { begin(); set('colour', parseInt(e.target.value.slice(1), 16)); }); on('#picker', 'change', end); on('#resetShapeBtn', 'click', () => { begin(); set('reset', 0); end(); });
  $('#swatches')?.replaceChildren(...['#ef476f', '#ff9f1c', '#ffd23f', '#19b87a', '#2ec4b6', '#5b7cfa', '#9b5de5', '#ff77c8', '#f4f4f6', '#3d405b', '#c68642', '#a8e6ff'].map((c) => { const b = make('button', { className: 'swatch', type: 'button' }); b.style.background = c; b.setAttribute('aria-label', `Color ${c}`); b.onclick = () => { if (shop()) { core.paintPicked(c); return; } begin(); set('colour', parseInt(c.slice(1), 16)); end(); }; return b; }));
  const other = (fn) => (...a) => { if (!shop()) fn(...a); };          // the Workshop has its own
  on('#copyBtn', 'click', other(() => { now()?.copy?.(); refresh(); })); on('#deleteBtn', 'click', other(() => { now()?.remove?.(); refresh(); })); on('#undoBtn', 'click', other(() => now()?.undo())); on('#redoBtn', 'click', other(() => now()?.redo()));

  /* --------------------------------------------------------- tools, view */
  async function tool(name) {
    const w = now();
    if (w?.name === 'city' && [...SHAPE_TOOLS, 'build'].includes(name)) { w.tool(name); return mark(name); }
    if (SHAPE_TOOLS.includes(name) && !shop()) return mark(name);
    if (!SHAPE_TOOLS.includes(name) && !SHOP_TOOLS.includes(name) && name !== 'build' && !core.app.pointerTools[name]) return;
    if (!shop()) { tab = 'shapes'; if (!await open('cad', false)) return; } core.app.setTool(name);
  }
  const mark = (name) => $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === name)); $$('.tool').forEach((b) => on(b, 'click', () => tool(b.dataset.tool)));
  $$('#viewButtons [data-view]').forEach((b) => on(b, 'click', () => now()?.view.press(b.dataset.view))); on('#blueprintBtn', 'click', () => { if (shop()) return; const v = now()?.view; if (!v) return; const flat = v.goal.pitch > 1.45; v.goal.pitch = flat ? v.home.pitch : 1.5; v.goal.yaw = flat ? v.home.yaw : 0; }); on('#diveBtn', 'click', () => { const w = now(); if (shop()) return; if (w?.dive) w.dive(); else w?.view.zoom(w.view.goal.distance < 6 ? 2.6 : 0.38); });
  for (const id of ['#scanBtn', '#handBtn', '#exportBtn', '#topBtn', '#fitBtn']) on(id, 'click', async () => { if (shop()) return; tab = 'shapes'; if (await open('cad', false)) $(id).click(); });
  on('#playGameBtn', 'click', async () => { if (shop()) return; tab = 'shapes'; if (await open('cad', false)) core.app.game?.play(); });

  /* ------------------------------------------------- motion and circuits */
  // Gears and motors are run by motion.js. Machines made in this engine run by themselves and share its buttons.
  const motion = () => { const w = now(); if (!shop() || !w.machines.length || !$('#motionStop').hidden) return; $('#motionPlay span').textContent = w.playing ? 'Pause' : 'Play'; $('#motionSpeedOut').textContent = `${$('#motionSpeed').value} rpm`; };
  on('#motionBtn', 'click', async () => { if (!shop()) { tab = 'parts'; if (!await open('cad', false)) return; $('#motionBtn').click(); return; } setTimeout(motion); });
  on('#motionPlay', 'click', () => { if (!shop()) return; now().playing = !now().playing; setTimeout(motion); }); on('#motionReverse', 'click', () => { if (shop()) now().direction *= -1; }); on('#motionSpeed', 'input', (e) => { if (shop()) { now().rate = Number(e.target.value); setTimeout(motion); } });
  const lab = () => (now()?.name === 'electronics' ? now() : null), circuit = () => { const w = lab(); sketch.draw(); if (!w) return; $('#circuitRun span').textContent = w.running ? 'Stop' : 'Run'; $('#wireBtn').classList.toggle('active', w.wiring); document.body.classList.toggle('wiring', w.wiring); };
  const sketch = sketchPanel($('#boardEditor'), lab, () => circuit());
  on('#circuitBtn', 'click', async () => { if (kit.wired()) return; if (lab()) { $('#circuitPanel').hidden = !$('#circuitPanel').hidden; return; } tab = 'models'; await open('electronics'); circuit(); }); on('#circuitRun', 'click', () => { lab()?.run(); circuit(); }); on('#wireBtn', 'click', () => { const w = lab(); if (!w) return; w.wiring = !w.wiring; w.from = null; w.ring.visible = false; circuit(); }); on('#circuitClose', 'click', () => { $('#circuitPanel').hidden = true; }); on('#flowToggle', 'change', (e) => { if (lab()) lab().flow = e.target.checked; }); on('#soundToggle', 'change', (e) => foley.mute(!e.target.checked));
  for (const id of ['#circuitSample', '#boardSample']) on(id, 'click', () => { const w = lab(); if (!w) return; w.mark(); w.sample(); if (id === '#boardSample') { w.sketch = BOTH; w.restart(); } circuit(); refresh(); });
  // A whole computer is built from Workshop parts.
  on('#pcSample', 'click', async () => { if (!lab()) return; tab = 'parts'; if (!await open('cad', false)) return; kit.bench = true; core.app.circuit?.toggle(true); $('#pcSample').click(); kit.bench = false; });
  const wireSets = { shop: [...$('#wireColors').children] }; wireSets.lab = [0xd01818, 0x101010, 0xe0a010, 0x1f8a3a, 0x1f55c8, 0xe8e8e8, 0xe06a10, 0x7a35b0].map((c, i) => { const b = make('button', { className: `swatch${i ? '' : ' on'}`, type: 'button' }); b.style.background = `#${c.toString(16).padStart(6, '0')}`; b.setAttribute('aria-label', 'Wire color'); b.onclick = () => { $$('#wireColors .swatch').forEach((x) => x.classList.toggle('on', x === b)); const w = lab(); if (!w) return; w.colour = c; if (w.selected?.rope) { w.mark(); w.selected.colour = c; w.selected.skin.color.setHex(c); } }; return b; });

  /* -------------------------------------------------------------- files */
  // A copy for this browser; accounts.js saves the project itself from the same button.
  const save = async () => { const w = now(); if (!w) return; if (shop()) { if (await online?.keep() === false) say('This is too big to keep in the browser. Sign in to save it online.'); return; } store.set(`techsparx-next-${w.name}`, JSON.stringify(w.state())); };
  on('#saveBtn', 'click', save); on('#clearBtn', 'click', () => { const w = now(); if (shop()) return; if (!w?.clearAll) return say('There is nothing to clear here.'); if (confirm('Clear everything in this workspace?')) { w.mark(); w.clearAll(); refresh(); } });
  on('#glbBtn', 'click', () => { if (!shop()) say('Open the Workshop to save a 3D file. Use the Shapes tab.'); });
  const frame = () => { const w = now(); manager.pipeline.render({ sun: w.world?.direction ?? null, sunPower: w.world?.sunPower ?? 0, focus: w.view.focus }); }; core.picture = frame;
  /** Draws without the grid and the blue outlines, then puts them back. */
  const clean = (draw) => { const hide = shop() ? [core.app.grid, ...core.app.overlays, ...core.app.hiddenInPictures.flatMap((list) => list()), ...core.world.children.filter((o) => o.userData.hole)].filter((o) => o?.visible) : []; hide.forEach((o) => { o.visible = false; }); try { frame(); return draw(); } finally { hide.forEach((o) => { o.visible = true; }); } };
  const snap = () => new Promise((done) => { clean(() => engine.canvas.toBlob(done, 'image/png')); }); for (const id of ['#pictureBtn', '#viewPhotoBtn']) on(id, 'click', async () => { if (!now() || (id === '#viewPhotoBtn' && shop())) return; const b = await snap(); b ? download(b, 'techsparx.png') : say('The picture could not be saved.'); });
  on('#presentBtn', 'click', () => { if (shop()) return; spinning = true; stage.requestFullscreen?.().catch(() => {}); say('Press Esc to stop.'); }); document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) spinning = false; });
  on('#shareBtn', 'click', (e) => { e.stopPropagation(); const m = $('#shareMenu'); m.hidden = !m.hidden; $('#shareBtn').setAttribute('aria-expanded', String(!m.hidden)); }); document.addEventListener('click', () => { if ($('#shareMenu')) $('#shareMenu').hidden = true; });
  $('#qualitySelect').querySelector('[value=high]').textContent = 'Ultra: sharp and smooth'; $('#qualitySelect').add(new Option('Cinema: bounce light, mirrors and blur. Slower, for strong graphics cards', 'cinema'), 2);
  on('#settingsBtn', 'click', () => { $('#settings').hidden = false; $('#apiKey').value = store.get('polyPizzaKey') ?? ''; $('#proxyUrl').value = store.get('polyPizzaProxy') ?? ''; $('#qualitySelect').value = store.get('techsparx-next-quality') ?? 'high'; }); on('#settingsCancel', 'click', () => { $('#settings').hidden = true; }); on('#settingsForm', 'submit', async (e) => { e.preventDefault(); $('#settings').hidden = true; store.set('polyPizzaKey', $('#apiKey').value.trim()); store.set('polyPizzaProxy', $('#proxyUrl').value.trim()); library(); const q = $('#qualitySelect').value; if (q === (store.get('techsparx-next-quality') ?? 'high')) return; store.set('techsparx-next-quality', q); busy('Changing the picture quality'); try { await manager.quality(pickTier(q, { webgpu: engine.gpu }), q === 'auto'); } catch (err) { console.error(err); say('That could not be changed. Refresh the page.'); } busy(''); refresh(); library(); });
  on('#helpBtn', 'click', () => { $('#welcome').hidden = false; }); on('#welcomeClose', 'click', () => { $('#welcome').hidden = true; }); on('#welcomeTour', 'click', () => { $('#welcome').hidden = true; if (!online) say(now()?.hint ?? ''); });

  /* ------------------------------------------------------------ pointer */
  const rayFor = (e) => { const r = engine.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), now().view.camera); return ray; }; let down = null, grab = null;
  on(engine.canvas, 'pointerdown', (e) => { engine.canvas.focus({ preventScroll: true }); const w = now(); if (!w || e.button || shop()) return; down = [e.clientX, e.clientY]; grab = w.grab?.(rayFor(e)) || null; if (grab) { w.view.enabled = false; w.view.pointers.clear(); } });
  on(engine.canvas, 'pointermove', (e) => { const w = now(); if (!w || shop()) return; if (grab) grab.move(rayFor(e)); else if (!e.buttons && w.hover) { const text = w.hover(rayFor(e)), h = $('#hint'); if (h && h.textContent !== text) h.textContent = text; } });
  const up = (e) => { const w = now(); if (!w || shop()) return; if (grab) { grab.end(); grab = null; w.view.enabled = true; refresh(); } if (down && e.type === 'pointerup' && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { w.click?.(rayFor(e)); refresh(); circuit(); } down = null; }; on(engine.canvas, 'pointerup', up); on(engine.canvas, 'pointercancel', up);
  const typing = (e) => e.target?.closest?.('input, select, textarea, [contenteditable]');
  addEventListener('keydown', (e) => { if (e.code === 'Escape') { for (const id of ['#welcome', '#settings']) if ($(id)) $(id).hidden = true; online?.app.closers.forEach((close) => close()); } const w = now(); if (!w || typing(e) || $$('.overlay').some((o) => !o.hidden)) return; if (shop()) { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); save(); } return; } const c = e.ctrlKey || e.metaKey; if (c && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? w.redo() : w.undo(); } else if (c && e.code === 'KeyY') { e.preventDefault(); w.redo(); } else if (c && e.code === 'KeyS') { e.preventDefault(); save(); } else if (c || e.altKey) return; else if (e.code === 'Delete' || e.code === 'Backspace') { w.remove?.(); refresh(); } else if (e.code === 'Escape') { if (lab()) { lab().wiring = false; lab().from = null; circuit(); } w.select(null); } else if (w.key?.(e.code, true)) e.preventDefault(); });
  addEventListener('keyup', (e) => now()?.key?.(e.code, false)); addEventListener('blur', () => now()?.keys?.clear?.());

  /* ------------------------------------------------------ Unreal Engine */
  const stream = new StreamClient(viewport, { onLive: () => { say('Showing the live picture from Unreal Engine.'); }, onLost: () => { say('Unreal Engine disconnected. Using the built-in engine.'); }, onState: (s) => { try { now()?.apply?.(s); } catch (e) { console.warn('Unreal sent something unusable:', e); } } }); stream.start(); let sent = 0;
  function onFrame(dt, w) {
    if (spinning) w.view.goal.yaw += dt * 0.35; lastInfo += dt; sent += dt;
    if (lastInfo > 0.25) { lastInfo = 0; if (w.name === 'electronics') $('#circuitInfo').textContent = w.info(), sketch.follow(); }
    if (stream.live && sent > 0.1) { sent = 0; const c = w.view.camera; stream.push({ workspace: w.name, camera: { position: c.position.toArray().map(round), rotation: c.quaternion.toArray().map(round), fov: round(c.fov) }, ...w.state() }); }
  }

  /* ------------------------------ accounts, chat, friends and projects */
  const picture = () => { if (!now()) return ''; return clean(() => { const k = 360 / Math.max(engine.canvas.width, engine.canvas.height, 1), c = make('canvas', { width: Math.max(1, Math.round(engine.canvas.width * k)), height: Math.max(1, Math.round(engine.canvas.height * k)) }); c.getContext('2d').drawImage(engine.canvas, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.8); }); };
  try { online = startOnline({ core, say, refresh: () => refresh(), open, manager, busy: () => editing || !!grab || (!shop() && now()?.view.enabled === false), picture, download }); kit.withProject(online.app); addEventListener('beforeunload', (e) => { if (online.app.isDirty()) e.preventDefault(); }); setInterval(() => $('#saveBtn').classList.toggle('unsaved', online.app.isDirty()), 1500); }
  catch (error) { console.error(error); say('Accounts and chat could not start. Refresh the page to try again.'); }

  const room = store.get('techsparx-next-room'); tab = !room || room === 'cad' ? 'shapes' : 'models';
  if (!await open(Object.hasOwn(ROOMS, room ?? '') ? room : 'cad') && !now()) { tab = 'shapes'; await open('cad'); }
  circuit(); window.techSparxReady = true;
}
const BOTH = '// Blinks the red LED on pin 13 and fades the blue one on pin 9\nint level = 0;\n\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(13, OUTPUT);\n  pinMode(9, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, level < 128 ? HIGH : LOW);\n  analogWrite(9, level);\n  level = (level + 5) % 256;\n  if (level < 5) Serial.println("Round again");\n  delay(30);\n}\n';
const round = (v) => Math.round(v * 1000) / 1000;
start().catch((error) => {
  console.error(error);
  // A browser that cannot run this engine gets the older one, with any invite link kept. ?engine=next stays here and says so.
  const url = new URL(location.href); if (!url.searchParams.has('engine')) { url.searchParams.set('engine', 'old'); location.replace(url); return; }
  const b = $('#bootError'); if (b) { b.textContent = 'The new engine could not start on this browser. Add ?engine=old to the address to use the older version.'; b.hidden = false; } window.techSparxReady = true;
});
