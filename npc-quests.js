// Quests and dialogue. Pick anyone to write what they say, what they want done and what the reward glows like.
// While you play (P), press E near them: their lines run along the bottom of the screen like a film, then the quest is yours.
// A quest finishes by itself: defeat targets, reach a place, bring something to them, or talk to someone else.

import * as THREE from 'three';

const THEMES = { classic: 'Classic Film', noir: 'Black and White', gold: 'Golden Scroll', neon: 'Neon Night', clean: 'Clean Light' };
const GOALS = { talk: 'Come back and talk', defeat: 'Defeat training targets', visit: 'Reach a named thing', bring: 'Bring a named thing here' };
const MAX_SOUND = 6 * 1024 * 1024;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// Uploaded sound is kept in this browser (it is far too big for a saved project), under its own key.
let opened = null;
const store = (mode, act) => (opened ??= new Promise((ok, no) => { const r = indexedDB.open('techsparx-sounds', 1); r.onupgradeneeded = () => r.result.createObjectStore('sounds'); r.onsuccess = () => ok(r.result); r.onerror = () => { opened = null; no(r.error); }; })).then((db) => new Promise((ok, no) => { const t = db.transaction('sounds', mode), r = act(t.objectStore('sounds')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); }));

export function initQuests(app) {
  const { $, state, world, scene } = app, isPerson = (o) => !!o?.userData.person && !o.userData.target && o.parent === world;
  const questOf = (o) => ({ title: '', goal: 'talk', target: '', count: 3, lines: [], done: 'Thank you. You did it.', aura: '#ffcf66', theme: 'classic', sound: null, ...(o.userData.person.quest ?? {}) });
  const active = new Map();                                       // person id -> { state: 'on' | 'ready' | 'done', hits }

  /* ------------------------------------------------------------ editor */

  const box = document.createElement('details');
  box.id = 'questBox';
  box.innerHTML = `<summary>Quest and Dialogue</summary>
    <label class="quest-field">Name<input type="text" data-q="name" maxlength="40"></label>
    <label class="picker">Upbringing <select data-q="up"><option value="street">Street-Raised</option><option value="presidential">Estate-Raised</option><option value="local">Local</option></select></label>
    <label class="quest-field">What they say, one line each<textarea data-q="lines" rows="4" maxlength="1200" placeholder="Hey, over here!&#10;I need a hand with something."></textarea></label>
    <label class="quest-field">Quest Objective<input type="text" data-q="title" maxlength="90" placeholder="Knock out three dummies"></label>
    <label class="picker">Finished when you <select data-q="goal">${Object.entries(GOALS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label class="quest-field" id="questTarget">Its name<input type="text" data-q="target" maxlength="40" placeholder="Sword"></label>
    <label class="quest-field" id="questCount">How many<input type="number" data-q="count" min="1" max="50"></label>
    <label class="quest-field">What they say when it is done<input type="text" data-q="done" maxlength="200"></label>
    <label class="check">Reward Aura <input type="color" data-q="aura"></label>
    <label class="picker">Subtitle Theme <select data-q="theme">${Object.entries(THEMES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <div class="lab-row"><label class="btn" id="questFile"><span>Upload .mp3 or .wav</span><input type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" hidden></label><button type="button" class="chip" id="questNoSound" hidden>Remove sound</button></div>
    <p class="note" id="questSound"></p><div class="lab-row"><button type="button" class="btn" id="questTry"><span>Hear It</span></button></div>`;
  $('#personBox').append(box);
  box.addEventListener('keydown', (e) => e.stopPropagation());
  const field = (k) => box.querySelector(`[data-q="${k}"]`);
  function save(o, more) { app.pushUndo(); o.userData.person = { ...o.userData.person, quest: { ...questOf(o), ...more } }; active.delete(o.userData.id); app.revision++; refresh(); }
  box.addEventListener('change', (e) => {
    const k = e.target.dataset?.q, o = state.selected, v = e.target.value;
    if (!k || !isPerson(o) || app.isBusy()) return;
    if (k === 'name') { app.pushUndo(); o.userData.person = { ...o.userData.person, persona: { ...app.livingHumans.personaOf(o), name: v.trim() || app.livingHumans.personaOf(o).name } }; app.revision++; refresh(); } else if (k === 'up') { const s = $('#upbringing'); s.value = v; s.dispatchEvent(new Event('change')); } else save(o, { [k]: k === 'lines' ? v.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12) : k === 'count' ? Math.min(50, Math.max(1, Math.round(+v) || 1)) : v.trim() });
  });
  box.querySelector('input[type="file"]').addEventListener('change', async (e) => {
    const file = e.target.files[0], o = state.selected; e.target.value = '';
    if (!file || !isPerson(o)) return;
    if (!/\.(mp3|wav)$/i.test(file.name)) { app.toast('Choose an .mp3 or .wav file.'); return; }
    if (file.size > MAX_SOUND) { app.toast('That sound is over 6 MB. Choose a shorter one.'); return; }
    try { const key = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`; await store('readwrite', (s) => s.put(file, key)); if (isPerson(o)) save(o, { sound: { key, name: file.name.slice(0, 60) } }); } catch { app.toast('This browser could not keep the sound.'); }
  });
  $('#questNoSound').addEventListener('click', () => { if (isPerson(state.selected)) save(state.selected, { sound: null }); });
  $('#questTry').addEventListener('click', () => { if (isPerson(state.selected)) speak(state.selected, questOf(state.selected).lines); });
  function refresh() {
    const o = state.selected; if (!isPerson(o)) { return; }
    const q = questOf(o), me = app.livingHumans.personaOf(o);
    for (const el of box.querySelectorAll('[data-q]')) if (el !== document.activeElement) { const k = el.dataset.q; el.value = k === 'name' ? me.name : k === 'up' ? me.up : k === 'lines' ? q.lines.join('\n') : q[k]; }
    $('#questTarget').hidden = !['visit', 'bring'].includes(q.goal); $('#questCount').hidden = q.goal !== 'defeat';
    $('#questSound').textContent = q.sound ? `Plays ${q.sound.name} instead of the spoken voice. It is kept in this browser only.` : 'Lines are spoken in their accent. An uploaded sound plays instead.'; $('#questNoSound').hidden = !q.sound;
  }
  app.refreshHooks.push(refresh);

  /* ----------------------------------------------------------- talking */

  const subs = $('#cinemaSubs');
  let talking = null, tune = null;
  const hush = () => { if (tune) { tune.pause(); URL.revokeObjectURL(tune.src); tune = null; } };
  async function speak(o, lines) {
    if (talking) return false;
    const q = questOf(o), mine = talking = { o }; subs.dataset.theme = q.theme;
    try {
      let recorded = null;
      if (q.sound) { recorded = await store('readonly', (s) => s.get(q.sound.key)).catch(() => null); if (talking !== mine) return false; if (recorded) { tune = new Audio(URL.createObjectURL(recorded)); tune.play().catch(() => {}); } }
      const list = lines.length ? lines : [`Hi. I'm ${app.livingHumans.personaOf(o).name}.`];
      for (const text of list) { if (!(await app.cinema.say(o, text, { urgent: true, aloud: !recorded })) || talking !== mine) return false; }
      return true;
    } finally { if (talking === mine) { talking = null; hush(); subs.dataset.theme = ''; } }
  }

  /* ------------------------------------------------- the quest you are on */

  const card = Object.assign(document.createElement('div'), { id: 'questHud', hidden: true }); card.setAttribute('role', 'status'); $('#stage').append(card);
  const named = (name, but) => { const n = name.trim().toLowerCase(); return n ? world.children.filter((o) => o !== but && o.visible && ((o.userData.name ?? '').toLowerCase().includes(n) || (isPerson(o) && app.livingHumans.personaOf(o).name.toLowerCase().includes(n)))) : []; };
  function draw() {
    const rows = [...active].filter(([, a]) => a.state !== 'done').map(([id, a]) => { const o = app.byId(id); if (!isPerson(o)) return null; const q = questOf(o); return [a.state === 'ready' ? `Go back to ${app.livingHumans.personaOf(o).name}` : q.title || GOALS[q.goal], q.goal === 'defeat' && a.state === 'on' ? `${a.hits} / ${q.count}` : '']; }).filter(Boolean);
    card.hidden = !rows.length || !app.livingHumans.playing;
    card.replaceChildren(...rows.map(([t, n]) => { const p = document.createElement('p'); p.append(Object.assign(document.createElement('b'), { textContent: t }), n ? ` ${n}` : ''); return p; }));
  }
  async function talk(npc) {
    const raw = npc.userData.person.quest;
    if (!raw || (!raw.title && !raw.lines?.length)) return false;
    if (talking) return true;
    const q = questOf(npc), id = npc.userData.id, a = active.get(id), you = app.livingHumans.playing;
    app.npc?.hold?.(npc, { seconds: 4 + q.lines.length * 3, face: you.obj.position, look: you.obj.position.clone().setY(app.worldBox(you.obj).max.y - 0.12) });
    if (a?.state === 'ready') { active.set(id, { state: 'done', hits: 0 }); draw(); reward(you.obj, q.aura); app.toast(`Quest finished: ${q.title}`); speak(npc, [q.done]); } else if (a?.state === 'on') speak(npc, [`Not finished yet. ${q.title}`]); else if (a?.state === 'done') speak(npc, [q.done]); else speak(npc, q.lines).then((heard) => { if (heard && q.title && app.livingHumans.playing && isPerson(npc)) { active.set(id, { state: q.goal === 'talk' ? 'ready' : 'on', hits: 0 }); app.toast(`New quest: ${q.title}`); draw(); } });
    return true;
  }
  app.playHooks.talk.push((npc) => { const raw = npc.userData.person?.quest; if (!raw || (!raw.title && !raw.lines?.length)) return false; talk(npc); return true; });
  const down = new WeakSet(); let wait = 0;
  app.playHooks.enter.push(() => { active.clear(); draw(); });
  app.playHooks.leave.push(() => { active.clear(); talking = null; hush(); subs.dataset.theme = ''; app.cinema.stop(); card.hidden = true; });
  app.playHooks.frame.push((you, dt) => {
    if (!active.size || (wait -= dt) > 0) return;
    wait = 0.2;
    let changed = false;
    const fallen = [];
    for (const o of world.children) if (o.userData.target) { const f = app.playKit?.foe(o); if (f && f.hp <= 0) { if (!down.has(o)) { down.add(o); fallen.push(o); } } else down.delete(o); }
    for (const [id, a] of active) {
      if (a.state !== 'on') continue;
      const npc = app.byId(id); if (!isPerson(npc)) { active.delete(id); changed = true; continue; }
      const q = questOf(npc), near = (o, p, r) => { const b = app.worldBox(o); return b.distanceToPoint(p) < r; };
      if (q.goal === 'defeat') { if (fallen.length) { a.hits += fallen.length; changed = true; } if (a.hits >= q.count) { a.state = 'ready'; changed = true; } } else if (q.goal === 'visit') { if (named(q.target, you.obj).some((o) => near(o, you.obj.position, 1.3))) { a.state = 'ready'; changed = true; } } else if (q.goal === 'bring') { if (named(q.target, you.obj).some((o) => o.userData.socket?.to === you.obj.userData.id && you.obj.position.distanceTo(npc.position) < 3)) { a.state = 'ready'; changed = true; } }
    }
    if (changed) draw();
  });
  // bringing something: E near a loose object picks it up into your hand
  app.playHooks.key.push((key, you) => {
    if (key !== 'e') return false;
    const wanted = [...active].filter(([, a]) => a.state === 'on').map(([id]) => app.byId(id)).filter((n) => n && questOf(n).goal === 'bring').flatMap((n) => named(questOf(n).target, you.obj));
    const o = wanted.find((x) => !x.userData.person && !x.userData.socket && app.worldBox(x).distanceToPoint(you.obj.position) < 1.8 && app.currentSize(x).length() < 4);
    if (!o) return false;
    app.sockets.attach(o, you.obj, 'hand'); app.toast(`You picked up: ${o.userData.name}`);
    return true;
  });

  /* ----------------------------------------------------- the reward glow */

  const glows = [];
  app.hiddenInPictures.push(() => glows.map((g) => g.m));
  function reward(o, color) {
    const material = app.effects ? app.effects.reward(color) : new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Color(color) } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 u; uniform float t; uniform vec3 c; void main(){ float s = 0.55 + 0.45 * sin(u.x * 44.0 + u.y * 9.0 - t * 14.0); float a = pow(1.0 - u.y, 1.6) * s * smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.55, t); gl_FragColor = vec4(c * 2.2 * a, a); }' });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.55, 2.4, 40, 1, true).translate(0, 1.2, 0), material); m.raycast = () => {}; scene.add(m); app.overlays.push(m); glows.push({ m, o, t: 0 });
  }
  app.frameHooks.push((dt) => { for (let i = glows.length - 1; i >= 0; i--) { const g = glows[i]; g.t += dt / 3; g.m.material.uniforms.t.value = g.t; g.m.position.copy(g.o.position).setY(app.worldBox(g.o).min.y); if (g.t >= 1 || g.o.parent !== world) { g.m.removeFromParent(); g.m.geometry.dispose(); g.m.material.dispose(); app.overlays.splice(app.overlays.indexOf(g.m), 1); glows.splice(i, 1); } } });
  app.quests = { talk, speak, active, questOf, reward, save, GOALS, THEMES };
}
