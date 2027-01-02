// Accounts, chat, friends, projects and live building in the new engine. The page's own
// modules (accounts.js, collab.js, friends.js, profile.js) do the work; this gives them the
// small `app` they expect. Saved shapes carry their real triangles, so they also open in the
// regular version, and their exact settings, so they come back here as editable parts.
import * as THREE from 'three/webgpu';
import { initAccounts } from '../../../accounts.js';
import { initCollab } from '../../../collab.js';
import { initFriends } from '../../../friends.js';
import { initProfile } from '../../../profile.js';
import { triangles } from '../workspaces/cad-studio.js';

const BLANK = () => ({ own: [0, 0, 0, 1], normal: [0, 1, 0], supportId: null, anchor: null, anchorNormal: null, opacity: 1, jiggle: null, kind: null, param: null, part: null, person: null, hole: false, free: false, gaps: [], fit: null, credit: '' });
const TOUR = [
  { target: '#library', phone: '#libToggle', title: 'The library', text: 'Shapes, machine parts, people and the city. Click one to add it, or type in the search box.' },
  { target: '#tools', title: 'Your tool dock', text: 'Move, Resize and Rotate shapes. Build bends the road in the City Builder, and Circuit opens the Electronics Lab.' },
  { target: '#inspector', phone: false, title: 'Part Settings', text: 'Click anything you added: its size, colour and settings show up here.' },
  { target: '#accountBtn', title: 'Your profile', text: 'Your badges, photo and projects. Friends and chat are beside it.', out: 'Sign in here to save projects online, add friends and chat.' },
];

/** A short number that changes if anyone edits the triangles or the colours. */
const prints = new WeakMap();
export function print(g) {
  if (prints.has(g)) return prints.get(g);
  let h = 0x811c9dc5; for (const k of ['position', 'color']) { const a = g.attributes[k].array, n = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n[i], 0x01000193); }
  h >>>= 0; prints.set(g, h); return h;
}
const dot = () => triangles(new Float32Array(9), new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), new Float32Array(9));

/** One saved thing. Its triangles and settings are only worked out when somebody needs them. */
class Item {
  constructor(id, build) { this.uid = id; this.position = new THREE.Vector3(); this.quaternion = new THREE.Quaternion(); this.scale = new THREE.Vector3(1, 1, 1); this.parts = null; this.build = build; }
  make() { if (!this.build) return; const b = this.build; this.build = null; const { geometry, userData } = b(); this.shape = geometry; this.data = userData; }
  get geometry() { this.make(); return this.shape; } set geometry(g) { this.make(); this.shape = g; }
  get userData() { this.make(); return this.data; } set userData(d) { this.make(); this.data = d; }
  get id() { return this.build ? this.uid : this.data.id; }
  updateMatrixWorld() {}
}

export function startOnline({ $, $$, say, refresh, open, manager, busy, picture, download }) {
  const raws = new Map(), been = new Set(), base = {}, last = {}, told = new Set(); let items = [], opened = false;
  const now = () => manager.current, cad = () => (now()?.name === 'cad' ? now() : null);
  const roomOf = (it) => (it.build ? null : it.data.next?.room ?? null), shapes = () => items.filter((i) => !roomOf(i)), roomItem = (name) => items.find((i) => roomOf(i) === name);
  const stateFor = (w) => { const s = w.state(); return w.name === 'character' ? { weather: s.weather } : s; };

  /* ------------------------------------------------ workshop <-> saved things */
  /** How the Workshop should show an item: with its settings, or as plain triangles if somebody reshaped it elsewhere. */
  function stateOf(it) {
    const d = it.userData, n = d.next, known = n && cad()?.knows(n.kind) && n.print === print(it.geometry);
    const s = { id: d.id, position: it.position.toArray(), turn: it.quaternion.toArray(), scale: it.scale.toArray(), clear: Math.round((1 - (Number.isFinite(d.opacity) ? d.opacity : 1)) * 100) };
    if (known) return { ...s, kind: n.kind, values: n.values ?? {}, colour: n.colour };
    const raw = it.geometry.uuid; raws.set(raw, { geometry: it.geometry, userData: d, parts: it.parts }); return { ...s, kind: 'mesh', raw };
  }
  function show(it, w = cad()) { const t = w?.put(stateOf(it)); if (t) { it.live = w; it.key = w.keyOf(t); it.clear = t.clear; } }
  /** Brings the list up to date with what is on the screen. */
  function pull() {
    const w = now(); if (!w) return items;
    if (w.name !== 'cad') {
      if (!(w.name in last)) return items; const text = JSON.stringify(stateFor(w)); if (text === last[w.name]) return items; last[w.name] = text;
      let it = roomItem(w.name); if (!it) { const id = app.state.nextId++; it = new Item(id, null); it.shape = dot(); it.data = { ...BLANK(), id, name: w.title, next: { v: 1, room: w.name } }; items.push(it); }
      it.data = { ...it.data, next: { ...it.data.next, state: JSON.parse(text) } }; return items;
    }
    const byId = new Map(items.map((i) => [i.id, i])), seen = new Set();
    for (const t of w.things) {
      let it = byId.get(t.id); const key = w.keyOf(t); seen.add(t.id);
      if (!it) { it = new Item(t.id, null); items.push(it); it.key = null; if (t.model) it.parts = t.model.parts; }
      it.live = w;
      if (it.key !== key) { it.key = key; it.clear = t.clear; it.uid = t.id; it.build = () => { const geometry = w.bake(t), old = t.model?.userData; return { geometry, userData: { ...(old ?? BLANK()), id: t.id, name: t.name, opacity: 1 - t.clear / 100, ...(old ? {} : { next: { v: 1, kind: t.kind, values: { ...t.values }, colour: t.colour, print: print(geometry) } }) } }; }; }
      else if (it.clear !== t.clear) { it.clear = t.clear; it.userData = { ...it.userData, opacity: 1 - t.clear / 100 }; }
      const h = t.holder; it.position.copy(h.position); it.quaternion.copy(h.quaternion); it.scale.copy(h.scale);
    }
    if (items.some((i) => i.live === w && !seen.has(i.id))) items = items.filter((i) => i.live !== w || seen.has(i.id));
    return items;
  }

  /* ------------------------------------------------------------ the `app` */
  const app = {
    $, $$, revision: 0, closers: [], tourSteps: TOUR, state: { nextId: 1, gapCount: 0 }, toast: say,
    world: { get children() { return [...pull()]; } },
    addObject(geometry, name) { const id = app.state.nextId++, it = new Item(id, null); it.shape = geometry; it.data = { ...BLANK(), id, name }; items.push(it); return it; },
    applyLook(it) {
      const room = roomOf(it); if (!room) { show(it); return; }
      const twin = items.find((i) => i !== it && roomOf(i) === room); if (twin) { const gone = twin.id > it.id ? twin : it; items = items.filter((i) => i !== gone); if (gone === it) return; }     // one of each place: everyone keeps the same one
      const w = now(); if (w?.name === room) { w.apply(it.userData.next.state ?? {}); last[room] = JSON.stringify(stateFor(w)); } else if (app.collab?.connected() && !told.has(room)) { told.add(room); say(`${it.userData.name} is part of this project. Open it from the library.`); }
    },
    byId: (id) => items.find((i) => i.id === id), replaceGeometry(it, g) { it.geometry = g; },
    removeObject(it) { items = items.filter((i) => i !== it); cad()?.drop(it.id); },
    clearWorld() { items = []; opened = true; raws.clear(); const w = now(); if (w?.name === 'cad') w.clearAll(); else if (w && base[w.name] && last[w.name] !== base[w.name]) { w.apply(JSON.parse(base[w.name])); last[w.name] = JSON.stringify(stateFor(w)); } },
    select: (it) => { if (!it) now()?.select(null); }, pushUndo: () => cad()?.mark(), resetHistory() { const w = now(); if (w) { w.past = []; w.future = []; } },
    /** Undo steps follow other people's edits, so Undo only takes back your own. */
    eachSnapshot(fn) {
      const w = cad(); if (!w) return;
      for (const list of [w.past, w.future]) list.forEach((text, i) => { const s = JSON.parse(text), snap = { items: (s.cad?.things ?? []).map((t) => ({ userData: { id: t.id }, was: t })) }; fn(snap); s.cad.things = snap.items.map((x) => x.was ?? stateOf(Object.assign(new Item(x.userData.id, null), { shape: x.geometry, data: x.userData, parts: x.parts, position: x.position, quaternion: x.quaternion, scale: x.scale }))); list[i] = JSON.stringify(s); });
    },
    refreshInspector: refresh, isBusy: () => busy() || (!!manager.name && !now()),
    sceneThumbnail: picture, saveFile: (data, name, type) => download(new Blob([data], { type }), name),
    /** Which place a saved project opens in. */
    beforePack() { pull(); for (const it of items) { const room = roomOf(it); if (room) it.data = { ...it.data, next: { ...it.data.next, front: room === now()?.name } }; } },
    async afterOpen() { const front = items.find((i) => roomOf(i) && i.data.next.front) ?? (shapes().length ? null : items.find(roomOf)); await open(front ? roomOf(front) : 'cad', false); cad()?.fit(); this.resetHistory(); },
  };
  const api = {
    app,
    /** For each new workspace, before it loads. */
    wire(w) { w.raws = raws; w.nextId = () => { let id; do id = app.state.nextId++; while (items.some((i) => i.id === id) || w.things?.some((t) => t.id === id)); return id; }; for (const k of ['mark', 'travel']) { const was = w[k]; w[k] = function (...a) { app.revision++; return was.apply(this, a); }; } return w; },
    touch() { app.revision++; },
    /** Before a workspace closes: keep what was made in it. */
    leave() { pull(); for (const it of items) { it.make(); it.live = null; } },
    /** After a workspace opens. True if it was filled from the open project. */
    enter(w) {
      if (w.name === 'cad') { const mine = shapes(), fill = mine.length || been.has('cad') || opened; been.add('cad'); if (fill) { w.clearAll(); mine.forEach((it) => show(it, w)); w.past = []; } return !!fill; }
      base[w.name] ??= JSON.stringify(stateFor(w)); last[w.name] = base[w.name]; const it = roomItem(w.name); if (it) { w.apply(it.data.next.state ?? {}); last[w.name] = JSON.stringify(stateFor(w)); } return !!it || opened || been.has(w.name) || !been.add(w.name);
    },
  };
  for (const start of [initAccounts, initCollab, initFriends, initProfile]) start(app);
  return api;
}
