// Blueprints without code: pick a shape and give it cards that read like a sentence.
//
//   WHEN  you press E near it / you touch it / you come close / a timer ticks
//   DO    throw a rope to it, drive it, shatter it, play a sound, slow time down, add points, send you flying
//
// Cards are kept on the shape (userData.blueprint), so they are saved, copied and undone with it. They run in Play Game.

import * as THREE from 'three';
import { fuse, tinted } from './open-world.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const WHEN = { key: { name: 'Player presses E', icon: 'E' }, touch: { name: 'Player touches it', icon: '✋' }, zone: { name: 'Player comes close', icon: '◎' }, timer: { name: 'Timer ticks', icon: '⏱' } };
export const DO = { grapple: { name: 'Launch grapple', icon: '🪝' }, drive: { name: 'Enter vehicle', icon: '🚗' }, shatter: { name: 'Shatter object', icon: '💥' }, sound: { name: 'Play sound', icon: '🔊' }, slowmo: { name: 'Slow-mo bullet time', icon: '⏳' }, score: { name: 'Add +10 score', icon: '⭐' }, launch: { name: 'Launch me up', icon: '⤴' } };
export const SOUNDS = { chime: 'Chime', coin: 'Coin', boom: 'Boom', horn: 'Horn', jump: 'Boing' };
const RANGE = { reach: [1, 12, 3], every: [1, 30, 3], power: [4, 20, 9] };
const clean = (list) => (Array.isArray(list) ? list.slice(0, 6).filter((k) => k && Object.hasOwn(WHEN, k.when) && Object.hasOwn(DO, k.do)).map((k) => ({ when: k.when, do: k.do, sound: Object.hasOwn(SOUNDS, k.sound) ? k.sound : 'chime', flip: k.flip === true, ...Object.fromEntries(Object.entries(RANGE).map(([n, [lo, hi, d]]) => [n, Number.isFinite(k[n]) ? Math.min(hi, Math.max(lo, k[n])) : d])) })) : []);
export const card = (when, what, more = {}) => clean([{ when, do: what, ...more }])[0];

/* -------------------------------------------------------- ready-made game pieces */

const at = (g, x, y, z) => g.translate(x, y, z), cyl = (a, b, h, n = 32) => new THREE.CylinderGeometry(a, b, h, n), middle = (g) => { g.computeBoundingBox(); const c = g.boundingBox.getCenter(V3()); g.translate(-c.x, -c.y, -c.z); return g; };
const SHAPES = {
  hook: () => middle(fuse([tinted(cyl(0.09, 0.14, 7, 20), '#3a3f46'), tinted(at(cyl(0.5, 0.6, 0.2, 32), 0, -3.4, 0), '#2a2e33'), tinted(at(new THREE.TorusGeometry(0.42, 0.09, 16, 40), 0, 3.9, 0), '#ffb454'), tinted(at(new THREE.SphereGeometry(0.16, 24, 16), 0, 3.9, 0), '#ffe2a8')])),
  barrel: () => middle(fuse([tinted(cyl(0.3, 0.3, 0.88, 40), '#b3261e'), ...[-0.4, -0.13, 0.13, 0.4].map((y) => tinted(at(new THREE.TorusGeometry(0.302, 0.018, 10, 40).rotateX(Math.PI / 2), 0, y, 0), '#8c1a14')), tinted(at(cyl(0.302, 0.302, 0.16, 40), 0, 0, 0), '#f2c230'), tinted(at(cyl(0.05, 0.05, 0.03, 16), 0.14, 0.455, 0), '#d9d9d9')])),
};

export function initBlueprints(app) {
  const { $, state, world, controls, camera } = app, S = app.game;
  const cardsOf = (o) => o?.userData.blueprint ?? [];
  const spot = () => { const o = state.selected; if (o) { const b = app.worldBox(o); return V3(b.max.x + 1.4, 0, (b.min.z + b.max.z) / 2); } return V3(controls.target.x, 0, controls.target.z); };
  function stand(o, p) { const box = app.worldBox(o); o.position.set(p.x, o.position.y - box.min.y + (app.openMap ? app.openMap.groundAt(p.x, p.z, 1e4) : app.terrain?.heightAt(p.x, p.z) ?? 0), p.z); o.updateMatrixWorld(true); }
  const metal = { preset: '', metalness: 0.55, roughness: 0.38, transmission: 0, clearcoat: 0.4, emission: 0, wear: 0.15, wet: 0 };
  function make(shape, name, cards, p = spot(), pbr = metal) { app.pushUndo(); const o = app.addObject(SHAPES[shape](), name, { free: true, pbr, blueprint: clean(cards) }); stand(o, p); app.revision++; return o; }

  const TEMPLATES = {
    hook: { name: 'Grapple Hook Point', icon: '🪝', tip: 'A tall post. Press E while playing to swing from it.', run: (p) => make('hook', 'Grapple Hook Point', [{ when: 'key', do: 'grapple' }], p) },
    car: { name: 'Drivable Car', icon: '🚗', tip: 'Makes the model you picked drivable. With nothing picked it parks a car.', async run(p) {
      const o = state.selected; if (o && !o.userData.person) { app.pushUndo(); o.userData.blueprint = clean([...cardsOf(o).filter((k) => k.do !== 'drive'), { when: 'key', do: 'drive' }]); app.revision++; return o; }
      return app.vault?.car?.(p ?? spot());
    } },
    barrel: { name: 'Exploding Barrel', icon: '💥', tip: 'Touch it, hit it or drive into it. Boom, and +10.', run: (p) => make('barrel', 'Exploding Barrel', [{ when: 'touch', do: 'shatter' }, { when: 'touch', do: 'score' }], p) },
    pad: { name: 'Jump Pad', icon: '⤴', tip: 'Step on it to fly up.', run: (p) => app.playKit.addPad('jump', p ?? spot()) },
  };
  async function add(id, p) { const o = await TEMPLATES[id].run(p); if (o) { app.select(o); draw(); if (id !== 'pad') app.toast(`${TEMPLATES[id].name} added. Press Play Game to try it.`); } return o; }

  /* ------------------------------------------------------------- while playing */
  let run = new Map(), box = null;
  const here = new THREE.Vector3(), mid = new THREE.Vector3();
  const reachOf = (you, o) => { box = app.worldBox(o); const p = you.obj.position; return Math.hypot(Math.min(box.max.x, Math.max(box.min.x, p.x)) - p.x, Math.max(0, box.min.y - you.feet - you.tall, you.feet - box.max.y), Math.min(box.max.z, Math.max(box.min.z, p.z)) - p.z); };
  function shatter(o, push = null) {
    if (!o.visible) return; S.remember(o); const b = app.worldBox(o), size = b.getSize(V3()), c = b.getCenter(V3()), colour = app.colorOf(o)?.clone?.() ?? new THREE.Color('#999'), boom = /barrel|bomb|tnt|mine|explo/i.test(o.userData.name ?? '');
    o.visible = false; app.playPhysics?.burst(c, size, colour, { force: boom ? 8 : 4, pieces: boom ? 30 : 20, push: push ?? V3() }); S.sfx('boom');
    if (!boom) return;
    flash(c); app.combat?.hit(c, 3.5, 200, V3(0, 5, 0));
    const you = S.you; if (you) { const d = here.copy(you.obj.position).sub(c); if (d.length() < 4 && S.special !== 'car') S.tumble(d.setY(0).normalize().multiplyScalar(7).setY(4)); }
    for (const other of world.children) if (other !== o && other.visible && /barrel|bomb|tnt/i.test(other.userData.name ?? '') && cardsOf(other).some((k) => k.do === 'shatter') && app.worldBox(other).getCenter(mid).distanceTo(c) < 3.6) setTimeout(() => { if (S.on) shatter(other); }, 140 + Math.random() * 160);
  }
  const lamp = new THREE.PointLight(0xffa040, 0, 26, 1.6), glow = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); lamp.visible = glow.visible = false; glow.raycast = () => {}; app.scene.add(glow); app.overlays.push(glow); let heat = 0;
  function flash(p) { glow.position.copy(p); glow.visible = true; heat = 1; }
  app.frameHooks.push((dt) => { if (heat <= 0) return; heat = Math.max(0, heat - dt * 2.4); glow.scale.setScalar(0.6 + (1 - heat) * 3.6); glow.material.opacity = heat * heat * 0.9; glow.visible = heat > 0; });

  function fire(o, k, you) {
    switch (k.do) {
      case 'grapple': { const b = app.worldBox(o); return S.grapple(V3((b.min.x + b.max.x) / 2, b.max.y - 0.35, (b.min.z + b.max.z) / 2)); }
      case 'drive': return S.special === 'car' ? false : S.getIn();
      case 'shatter': shatter(o, you.v.clone().multiplyScalar(0.5)); return true;
      case 'sound': S.sfx(k.sound); return true;
      case 'slowmo': S.slowmo(true, 4); return true;
      case 'score': S.addScore(10); if (k.when === 'touch' && cardsOf(o).length === 1) { S.remember(o); o.visible = false; } return true;      // a thing that is only worth points is collected
      case 'launch': if (S.special) return false; you.air = true; you.fall = -k.power; S.sfx('jump'); return true;
      default: return false;
    }
  }
  // E: the nearest thing with an E card. A grapple point may be far away, as long as you look towards it.
  function use(you) {
    let best = null, score = 1e9;
    for (const o of world.children) {
      const list = o.visible ? cardsOf(o).filter((k) => k.when === 'key') : []; if (!list.length) continue;
      const d = reachOf(you, o), far = list.some((k) => k.do === 'grapple');
      if (d > (far ? 55 : 2.6)) continue;
      if (far && d > 2.6) { box.getCenter(mid).setY(box.max.y).sub(camera.position).normalize(); if (mid.dot(camera.getWorldDirection(here)) < 0.55) continue; }
      if (d < score) { score = d; best = [o, list]; }
    }
    if (!best) return false; let did = false; for (const k of best[1]) did = fire(best[0], k, you) || did; return did;
  }
  app.playHooks.frame.push((you, dt) => {
    if (app.photoOn) return;
    for (const o of world.children) {
      const list = cardsOf(o); if (!list.length) continue; if (!o.visible) continue;
      let s = run.get(o); if (!s) run.set(o, s = { on: {}, clock: 0 }); const d = reachOf(you, o), done = [];
      list.forEach((k, i) => {
        if (k.when === 'timer') { s.clock += i === list.findIndex((x) => x.when === 'timer') ? dt : 0; if (Math.floor(s.clock / k.every) > (s.on[i] ?? 0)) { s.on[i] = Math.floor(s.clock / k.every); done.push(k); } return; }
        if (k.when === 'key') return;
        const near = d < (k.when === 'touch' ? you.r + 0.14 : k.reach); if (near && !s.on[i]) done.push(k); s.on[i] = near;
      });
      for (const k of done) fire(o, k, you);
    }
  });
  // hitting something that can shatter breaks it
  if (app.combat) { const hit = app.combat.hit; app.combat.hit = (p, reach, damage, push, seen) => { const n = hit(p, reach, damage, push, seen); if (S.on) for (const o of world.children) if (o.visible && cardsOf(o).some((k) => k.do === 'shatter') && app.worldBox(o).distanceToPoint(p) < reach) { shatter(o, push.clone().multiplyScalar(0.4)); if (cardsOf(o).some((k) => k.do === 'score')) S.addScore(10); } return n; }; }

  /* ----------------------------------------------------------------- the panel */
  const panel = document.createElement('div'); panel.id = 'bpPanel';
  panel.innerHTML = '<div class="bp-now"></div><div class="bp-cards"></div><button type="button" class="btn wide" data-bp="add">+ Add Card</button><h4>Ready-Made Pieces</h4><div class="bp-kit"></div>';
  for (const [id, t] of Object.entries(TEMPLATES)) { const b = document.createElement('button'); b.type = 'button'; b.dataset.kit = id; b.dataset.tip = t.tip; b.innerHTML = `<i aria-hidden="true">${t.icon}</i><span>${t.name}</span>`; panel.querySelector('.bp-kit').append(b); }
  let shown = undefined;
  const picker = (label, options, value, set) => { const w = document.createElement('label'), s = document.createElement('select'); w.append(Object.assign(document.createElement('b'), { textContent: label }), s); for (const [k, o] of Object.entries(options)) s.append(new Option(o.name ?? o, k, false, k === value)); s.addEventListener('change', () => { s.blur(); set(s.value); }); return w; };
  const slider = (label, [lo, hi], value, unit, set) => { const w = document.createElement('label'), r = document.createElement('input'), out = document.createElement('output'); w.className = 'bp-num'; Object.assign(r, { type: 'range', min: lo, max: hi, step: 1, value }); out.textContent = `${value}${unit}`; r.addEventListener('input', () => { out.textContent = `${r.value}${unit}`; }); r.addEventListener('change', () => set(+r.value)); w.append(label, r, out); return w; };
  function change(o, list) { app.pushUndo(); o.userData.blueprint = clean(list); if (!o.userData.blueprint.length) delete o.userData.blueprint; app.revision++; draw(); }
  function draw() {
    const o = state.selected, usable = o && !o.userData.person && !o.userData.ground, list = usable ? cardsOf(o) : [], now = panel.querySelector('.bp-now'), box_ = panel.querySelector('.bp-cards'); shown = o ? `${o.userData.id}|${JSON.stringify(list)}` : '';
    now.textContent = usable ? `Cards on: ${o.userData.name ?? 'Shape'}` : 'Pick a shape to give it cards, or add a ready-made piece.'; panel.querySelector('[data-bp="add"]').hidden = !usable || list.length >= 6;
    box_.replaceChildren(...list.map((k, i) => {
      const el = document.createElement('div'), set = (more) => change(o, list.map((x, j) => (j === i ? { ...x, ...more } : x))); el.className = 'bp-card';
      const bin = Object.assign(document.createElement('button'), { type: 'button', className: 'bp-x', textContent: '×', ariaLabel: 'Remove this card' }); bin.addEventListener('click', () => change(o, list.filter((_, j) => j !== i)));
      el.append(bin, picker('WHEN', WHEN, k.when, (when) => set({ when }))); if (k.when === 'zone') el.append(slider('How close', RANGE.reach, k.reach, ' m', (reach) => set({ reach }))); if (k.when === 'timer') el.append(slider('Every', RANGE.every, k.every, ' s', (every) => set({ every })));
      el.append(picker('DO', DO, k.do, (what) => set({ do: what }))); if (k.do === 'sound') el.append(picker('Sound', SOUNDS, k.sound, (sound) => { app.game.sfx(sound); set({ sound }); })); if (k.do === 'launch') el.append(slider('How hard', RANGE.power, k.power, '', (power) => set({ power })));
      if (k.do === 'drive') { const w = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.checked = k.flip; c.addEventListener('change', () => set({ flip: c.checked })); w.className = 'check'; w.append(c, ' It drives backwards: turn it round'); el.append(w); }
      return el;
    }));
  }
  panel.addEventListener('click', (e) => { const kit = e.target.closest('[data-kit]')?.dataset.kit; if (kit) { add(kit); return; } if (e.target.closest('[data-bp="add"]') && state.selected) change(state.selected, [...cardsOf(state.selected), { when: 'touch', do: 'score' }]); });
  app.refreshHooks.push(() => { const o = state.selected, key = o ? `${o.userData.id}|${JSON.stringify(cardsOf(o))}` : ''; if (key !== shown) draw(); });
  draw();
  app.blueprints = { panel, add, use, cardsOf, make, TEMPLATES, shatter, begin() { run = new Map(); }, end() { run.clear(); heat = 0; glow.visible = false; } };
  for (const [id, t] of Object.entries(TEMPLATES)) app.commands?.push({ name: `Game piece: ${t.name}`, run: () => add(id) });
}
