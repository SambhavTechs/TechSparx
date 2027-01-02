// Accounts, chat, friends, projects and live building in the new engine. The page's own
// modules (accounts.js, collab.js, friends.js, profile.js) do the work; this gives them the
// `app` they expect: the Workshop's own objects, plus one hidden item for each other place (the circuit,
// the city, the character world) that carries its state. Both engines read and write the same projects.
import * as THREE from 'three/webgpu';
import { initAccounts, projectText, openText, squeeze, unsqueeze } from '../../../accounts.js';
import { initCollab } from '../../../collab.js';
import { initFriends } from '../../../friends.js';
import { initProfile } from '../../../profile.js';
import { initMobile } from '../../../mobile.js';
import { initGlide } from '../../../glide.js';
import { triangles } from '../workspaces/cad-studio.js';

const TOUR = [
  { target: '#library', phone: '#libToggle', title: 'The library', text: 'Shapes, machine parts, people and the city. Click one to add it, or type in the search box.' },
  { target: '#tools', title: 'Your tool dock', text: 'Move, resize and rotate shapes, build walls, sculpt like clay, or cut holes. Circuit opens the Electronics Lab.' },
  { target: '#inspector', phone: false, title: 'Part Settings', text: 'Click anything you added: its size, colour and settings show up here.' },
  { target: '#accountBtn', title: 'Your profile', text: 'Your badges, photo and projects. Friends and chat are beside it.', out: 'Sign in here to save projects online, add friends and chat.' },
];

/** The triangle an invisible item is saved with. */
const dot = () => triangles(new Float32Array(9), new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), new Float32Array(9));

export function startOnline({ core, say, refresh, open, manager, busy, picture, download }) {
  const shop = core.app, been = new Set(), base = {}, last = {}, told = new Set(); let rooms = [], opened = false;
  const now = () => manager.current, cad = () => (now()?.name === 'cad' ? now() : null), roomOf = (o) => o.userData.next?.room ?? null, roomItem = (name) => rooms.find((o) => roomOf(o) === name);
  const stateFor = (w) => { const s = w.state(); return w.name === 'character' ? { weather: s.weather, ...(s.pieces ? { pieces: s.pieces } : {}) } : s; };

  /** Brings the open place's hidden item up to date with what is on the screen. */
  function pull() {
    const w = now(); if (!w || w.name === 'cad' || !(w.name in last)) return; const text = JSON.stringify(stateFor(w)); if (text === last[w.name]) return; last[w.name] = text;
    let it = roomItem(w.name); if (!it) { it = shop.addObject(dot(), w.title); it.visible = false; it.removeFromParent(); rooms.push(it); } it.userData = { ...it.userData, next: { v: 1, room: w.name, state: JSON.parse(text) } };
  }
  const all = () => { pull(); return [...core.world.children, ...rooms]; };
  const over = {
    world: { get children() { return all(); } }, tourSteps: TOUR, byId: (id) => all().find((o) => o.userData.id === id) ?? null,
    applyLook(o) {
      const room = roomOf(o); if (!room) return shop.applyLook(o); o.visible = false; o.removeFromParent(); if (!rooms.includes(o)) rooms.push(o);
      const twin = rooms.find((i) => i !== o && roomOf(i) === room); if (twin) { const gone = twin.userData.id > o.userData.id ? twin : o; rooms = rooms.filter((i) => i !== gone); if (gone === o) return; }     // one of each place: everyone keeps the same one
      const w = now(); if (w?.name === room) { w.apply(o.userData.next.state ?? {}); last[room] = JSON.stringify(stateFor(w)); } else if (shop.collab?.connected() && !told.has(room)) { told.add(room); say(`${o.userData.name} is part of this project. Open it from the library.`); }
    },
    removeObject(o) { if (rooms.includes(o)) { rooms = rooms.filter((i) => i !== o); o.material.dispose(); } else shop.removeObject(o); },
    clearWorld() { rooms = []; opened = true; shop.clearWorld(); const w = now(); if (w && w.name !== 'cad' && base[w.name] && last[w.name] !== base[w.name]) { w.apply(JSON.parse(base[w.name])); last[w.name] = JSON.stringify(stateFor(w)); } },
    resetHistory() { shop.resetHistory(); const w = now(); if (w && w.name !== 'cad') { w.past = []; w.future = []; } },
    /** Undo steps follow other people's edits, so Undo only takes back your own. Hidden items are not part of them. */
    eachSnapshot: (fn) => shop.eachSnapshot((s) => { fn(s); s.items = s.items.filter((i) => !i.userData.next?.room); }),
    refreshInspector: () => (cad() ? shop.refreshInspector() : refresh()), isBusy: () => shop.isBusy() || busy() || (!!manager.name && !now()), sceneThumbnail: picture, saveFile: (data, name, type) => { download(new Blob([data], { type }), name); say(`Saved ${name} to your downloads`); },
    /** Which place a saved project opens in. */
    beforePack() { pull(); for (const o of rooms) o.userData = { ...o.userData, next: { ...o.userData.next, front: roomOf(o) === now()?.name } }; },
    async afterOpen() { const front = rooms.find((o) => o.userData.next.front) ?? (core.world.children.length ? null : rooms[0]); await open(front ? roomOf(front) : 'cad', false); cad()?.fit(); app.resetHistory(); },
  };
  // What an older tool adds to `app` (app.cloud, app.collab) is shared with the Workshop's tools.
  const app = new Proxy(shop, { get: (t, k) => (Object.hasOwn(over, k) ? over[k] : t[k]), set(t, k, v) { t[k] = v; return true; } });
  /** The Workshop's shapes as they were last saved on this computer, for somebody who is not signed in. */
  const WORK = 'techsparx-next-work', recall = async () => { let text = null; try { text = localStorage.getItem(WORK); } catch { /* private window */ } if (!text || app.cloud?.user()) return false; try { openText(Object.create(shop, { afterOpen: { value: null } }), await unsqueeze(text)); shop.resetHistory(); return true; } catch (e) { console.warn('The saved work could not be read:', e); return false; } };
  const api = {
    /** Keeps that copy. False if the browser has no room for it. */
    async keep() { if (app.cloud?.user()) return true; try { localStorage.setItem(WORK, await squeeze(projectText({ world: core.world }, 'My work'))); return true; } catch { return false; } },
    app,
    /** For each new workspace, before it loads. */
    wire(w) { if (w.name !== 'cad') for (const k of ['mark', 'travel']) { const was = w[k]; w[k] = function (...a) { shop.revision++; return was.apply(this, a); }; } return w; },
    touch() { shop.revision++; }, leave: pull,
    /** After a workspace opens. True if it was filled from the open project. */
    async enter(w) {
      if (w.name === 'cad') { const first = !been.has('cad') && !opened && !core.world.children.length; been.add('cad'); return !first || recall(); }
      base[w.name] ??= JSON.stringify(stateFor(w)); last[w.name] = base[w.name]; const it = roomItem(w.name); if (it) { w.apply(it.userData.next.state ?? {}); last[w.name] = JSON.stringify(stateFor(w)); } return !!it || opened || been.has(w.name) || !been.add(w.name);
    },
  };
  for (const start of [initAccounts, initCollab, initFriends, initProfile, initMobile, initGlide]) try { start(app); } catch (error) { console.error(`${start.name} did not start:`, error); if (start === initAccounts) throw error; }
  return api;
}
