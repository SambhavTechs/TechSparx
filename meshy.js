// AI Maker: people in different roles, objects and landmarks made by Meshy, an outside service, from a description.
//   Your own account   the key is typed in by the person using this browser. It is kept for this visit only, unless they ask
//                      for it to be remembered here. It is never part of a project, a backup or the code.
//   People             describe or pick a role, Meshy models them, gives them a skeleton and records standing, walking, running
//                      and waving. The finished character is worn by a normal TechSparx person, who keeps their mind, voice,
//                      friends and walking.
//   Objects            up to 300,000 faces, dropped into the build like any library model
//   No account         any character saved as a GLB file can be worn as well
// Finished characters are kept in this browser (IndexedDB). Projects only remember which one a person wears.

import * as THREE from 'three';
import { gltfLoader } from './asset-pipeline.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
const api = () => (LOCAL && window.__meshyTestBase) || 'https://api.meshy.ai/openapi/v2/';      // tests on this computer use a stand-in
const KEY = 'techsparxMeshyKey', JOBS = 'techsparxMeshyJobs', MOST = 400000;

// role: [name, what they wear and look like, social status]
export const ROLES = {
  chef: ['Chef', 'a white double-breasted chef jacket, a neat apron, checked trousers and a tall chef hat', 'working'],
  doctor: ['Doctor', 'a clean white doctor coat over blue scrubs, a stethoscope round the neck', 'professional'],
  nurse: ['Nurse', 'teal hospital scrubs, a name badge and comfortable white trainers', 'working'],
  firefighter: ['Firefighter', 'a tan turnout coat and trousers with reflective bands, black boots and a red helmet', 'working'],
  teacher: ['Teacher', 'a knitted cardigan over a shirt, chinos, reading glasses', 'professional'],
  builder: ['Builder', 'an orange safety vest, a white hard hat, work trousers with knee pads and steel-toe boots', 'working'],
  farmer: ['Farmer', 'denim overalls, a checked shirt, a straw hat and rubber boots', 'working'],
  mechanic: ['Mechanic', 'navy mechanic coveralls with a few oil marks, rolled sleeves and a cap', 'working'],
  pilot: ['Pilot', 'a navy airline uniform with gold stripes on the sleeves, a tie and a peaked cap', 'professional'],
  astronaut: ['Astronaut', 'a white modern space suit with blue piping, no helmet', 'professional'],
  scientist: ['Scientist', 'an open lab coat over a jumper, safety glasses pushed up on the head', 'professional'],
  judge: ['Judge', 'a long black judicial robe with a white collar', 'leader'],
  executive: ['Executive', 'a sharp charcoal three-piece suit, a silk tie and polished shoes', 'wealthy'],
  artist: ['Artist', 'a paint-splashed smock over casual clothes, a beret and a colourful scarf', 'starting'],
  musician: ['Musician', 'a leather jacket, a band T-shirt with no lettering, black jeans and ankle boots', 'starting'],
  dancer: ['Dancer', 'a fitted long-sleeved dance top, loose joggers and light shoes', 'starting'],
  athlete: ['Athlete', 'a running vest, sports shorts over leggings and running shoes', 'working'],
  surfer: ['Surfer', 'a full-length blue and black wetsuit, bare feet, sun-bleached hair', 'starting'],
  lifeguard: ['Lifeguard', 'a red and yellow lifeguard shirt, long red swim shorts and a whistle on a cord', 'working'],
  student: ['Student', 'a plain hoodie, jeans, trainers and a backpack', 'starting'],
};
const LOOKS = { real: ['Realistic', 'Photorealistic, natural human proportions, detailed fabric and skin.'], styled: ['Stylized', 'Stylized animated-film character, clean shapes, appealing proportions.'] };
const DETAIL = {
  light: { name: 'Light, 15,000 faces', credits: 20, body: { ai_model: 'meshy-t2.5', target_polycount: 15000, texture_model: 'meshy-n1' } },
  high: { name: 'High, 100,000 faces', credits: 30, body: { ai_model: 'meshy-7.5', should_remesh: true, target_polycount: 100000, texture_model: 'meshy-7', texture_resolution: '4k' } },
  highest: { name: 'Highest, 300,000 faces', credits: 40, body: { ai_model: 'meshy-7.5', geometry_resolution: '2k', should_remesh: true, target_polycount: 300000, texture_model: 'meshy-7', texture_resolution: '8k' } },
};
const CREDITS = { person: 20 + 5 + 12 };                       // the model, its skeleton, and four movements at 3 each
// What this maker will not ask for.
const REFUSED = /\b(guns?|rifles?|pistols?|revolvers?|shotguns?|firearms?|ammo|ammunition|bullets?|silencers?|suppressors?|grenades?|bombs?|explosives?|missiles?|warheads?|landmines?|weapons?|nude|naked|nsfw|porn\w*|sexual\w*|lingerie)\b/i;

/* ----------------------------------------------------------- characters kept here */

let opened = null;
const database = () => (opened ??= new Promise((ok, fail) => { const q = indexedDB.open('techsparx-characters', 1); q.onupgradeneeded = () => q.result.createObjectStore('characters', { keyPath: 'id' }); q.onsuccess = () => ok(q.result); q.onerror = () => { opened = null; fail(q.error); }; }));
async function store(mode, job) { const db = await database(); return new Promise((ok, fail) => { const t = db.transaction('characters', mode), q = job(t.objectStore('characters')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => fail(t.error ?? new Error('This browser would not save the character.')); }); }

/* ------------------------------------------------------------------ talking to Meshy */

class Trouble extends Error { constructor(message, kind) { super(message); this.kind = kind; } }
const key = { get: () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '', set(v, keep) { key.drop(); (keep ? localStorage : sessionStorage).setItem(KEY, v); }, drop() { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); }, get kept() { return !!localStorage.getItem(KEY); } };
async function call(path, body) {
  let r;
  try { r = await fetch(api() + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key.get()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
  catch { throw new Trouble('Meshy could not be reached. Check the internet connection.', 'network'); }
  const data = await r.json().catch(() => ({}));
  if (r.ok) return { data, wait: clamp(Number(r.headers.get('retry-after')) || 5, 2, 60) };
  const said = String(data.message ?? '').slice(0, 220);
  if (r.status === 401) throw new Trouble('Meshy did not accept that key. Check it and connect again.', 'key');
  if (r.status === 402) throw new Trouble(/plan/.test(data.code ?? '') ? 'Your Meshy plan does not include this. Meshy asks for a paid plan to create through a key.' : 'Not enough Meshy credits for this.', 'credits');
  if (r.status === 429) throw new Trouble('Meshy is busy with your other tasks. Try again in a minute.', 'busy');
  throw new Trouble(said || `Meshy answered with an error (${r.status}).`, r.status >= 500 ? 'network' : 'refused');
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const later = (s) => new Promise((r) => setTimeout(r, s * 1000));

/* ====================================================================== the app */

export function initMeshy(app) {
  const { $, state, world, scene } = app, loader = gltfLoader(app.renderer);
  const isPerson = (o) => !!o?.userData.person && !o.userData.hole;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  /* ---- wearing a character */
  const shapes = new Map(), worn = new Map();                  // character id -> loaded model; person -> what they wear now
  async function open(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const g = await loader.loadAsync(url), root = g.scene, box = new THREE.Box3();
      let faces = 0;
      root.updateMatrixWorld(true);
      root.traverse((o) => { if (!o.isMesh) return; faces += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.raycast = () => {}; if (o.isSkinnedMesh) o.computeBoundingBox(); });
      if (!faces) throw new Error('That file has no 3D shape in it.');
      if (faces > MOST) throw new Error(`That character has ${Math.round(faces / 1000)}k faces. Please use one with fewer than ${MOST / 1000}k.`);
      box.setFromObject(root);
      const find = (re) => g.animations.find((c) => re.test(c.name)), clips = { idle: find(/idle|stand|breath/i), walk: find(/walk|stroll/i), run: find(/\brun|run\b|running|jog|sprint/i), wave: find(/wave|hello|greet/i) };
      clips.walk ??= g.animations.find((c) => !Object.values(clips).includes(c));
      for (const c of Object.values(clips)) if (c) still(c, root);
      return { root, clips, faces, base: box.min.y, tall: box.max.y - box.min.y || 1, mid: box.getCenter(new THREE.Vector3()) };
    } finally { URL.revokeObjectURL(url); }
  }
  // The person decides where they walk, so a clip may lift the hips but not carry them away.
  function still(clip) {
    for (const t of clip.tracks) if (/(hips|pelvis|root)[^.]*\.position$/i.test(t.name)) { const v = t.values, n = v.length / 3, k = Math.max(1, n - 1), dx = v[(n - 1) * 3] - v[0], dz = v[(n - 1) * 3 + 2] - v[2]; for (let i = 0; i < n; i++) { v[i * 3] -= dx * (i / k); v[i * 3 + 2] -= dz * (i / k); } }
  }
  const shapeOf = (id) => { if (!shapes.has(id)) shapes.set(id, store('readonly', (s) => s.get(id)).then((r) => (r ? open(r.file) : null)).catch((e) => { console.warn('meshy: a character did not open', e); return null; })); return shapes.get(id); };
  function takeOff(obj) { const w = worn.get(obj); if (!w) return; w.root?.removeFromParent(); w.mixer?.stopAllAction(); worn.delete(obj); const a = app.sit?.actors.get(obj); if (a) a.frame.visible = true; if (!app.sit) app.applyLook?.(obj); }
  function dress(obj, id) {
    takeOff(obj);
    const w = { id, root: null }; worn.set(obj, w);
    shapeOf(id).then((shape) => {
      if (worn.get(obj) !== w || !shape) return;
      const body = clone(shape.root), root = new THREE.Group(), k = 1 / shape.tall;
      body.position.x -= shape.mid.x; body.position.z -= shape.mid.z; body.position.y -= shape.base;
      const inner = new THREE.Group(); inner.scale.setScalar(k); inner.add(body); root.add(inner);      // one unit tall, feet at zero
      w.shape = shape; w.root = root; w.mixer = new THREE.AnimationMixer(body); w.on = {};
      for (const [name, clip] of Object.entries(shape.clips)) if (clip) { const a = w.mixer.clipAction(clip); a.play(); a.setEffectiveWeight(0); w.on[name] = a; }
      root.visible = false; scene.add(root);
    });
  }
  const size = new THREE.Box3(), last = new THREE.Vector3(), facing = new THREE.Euler();
  app.frameHooks.push((dt) => {
    for (const obj of worn.keys()) if (!world.children.includes(obj) || obj.userData.person?.avatar !== worn.get(obj).id) takeOff(obj);
    for (const obj of world.children) {
      const id = obj.userData.person?.avatar;
      if (!id || obj.userData.hole) continue;
      if (!worn.has(obj)) { dress(obj, id); continue; }
      const w = worn.get(obj), actor = app.sit?.actors.get(obj), p = obj.userData.person;
      if (!w.root) continue;
      // a character stands, walks and runs; sitting and special poses fall back to the standard body
      const show = (app.sit ? !!actor?.root.visible : true) && obj.visible && !p.seat && !p.rig && (p.pose ?? 'stand') === 'stand';
      if (actor) actor.frame.visible = !show;
      w.root.visible = show && app.possessed !== obj;
      if (!app.sit) obj.material.visible = !show && !obj.live;              // the new engine has no standard body to hide, only the saved shape
      if (!show) continue;
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      size.copy(obj.geometry.boundingBox);
      const tall = (size.max.y - size.min.y) * obj.scale.y, moved = w.at ? last.copy(obj.position).sub(w.at).setY(0).length() : 0;
      w.at ??= obj.position.clone();
      const speed = moved > 1 ? 0 : moved / Math.max(dt, 1e-3);
      w.at.copy(obj.position); w.speed = THREE.MathUtils.lerp(w.speed ?? 0, speed, 1 - Math.exp(-9 * dt));
      w.root.position.set(obj.position.x, obj.position.y + size.min.y * obj.scale.y, obj.position.z); w.root.scale.setScalar(tall);
      w.root.rotation.y = facing.setFromQuaternion(obj.quaternion, 'YXZ').y;
      const pace = w.speed / (tall / 1.75), run = w.on.run ? THREE.MathUtils.smoothstep(pace, 1.9, 2.8) : 0, go = THREE.MathUtils.smoothstep(pace, 0.05, 0.4), greet = app.livingBody?.motion(obj)?.react, wave = w.on.wave && greet?.type === 'greet' && greet.until > (app.livingBody.motion(obj)?.t ?? 0) ? 1 - go : 0;
      const want = { walk: go * (1 - run), run: go * run, idle: (1 - go) * (1 - wave), wave };
      if (!w.on.idle && w.on.walk) want.walk = Math.max(want.walk, want.idle);                      // no standing clip: hold the walk still
      w.w ??= {};
      for (const [name, a] of Object.entries(w.on)) { w.w[name] = THREE.MathUtils.lerp(w.w[name] ?? 0, want[name], 1 - Math.exp(-10 * dt)); a.setEffectiveWeight(w.w[name]); }
      w.on.walk?.setEffectiveTimeScale(go < 0.05 && !w.on.idle ? 0 : clamp(pace / 1.35, 0.4, 1.7)); w.on.run?.setEffectiveTimeScale(clamp(pace / 3.4, 0.6, 1.5));
      w.mixer.update(dt);
    }
  });

  async function keep(name, file, more = {}) {
    const shape = await open(file), id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    let image = '';
    try { image = app.thumbnail(clone(shape.root)); } catch { /* the card shows a name only */ }
    await store('readwrite', (s) => s.put({ id, name: name.slice(0, 40), file, image, faces: Math.round(shape.faces), clips: Object.keys(shape.clips).filter((k) => shape.clips[k]), at: Date.now(), ...more }));
    shapes.set(id, Promise.resolve(shape));
    drawSaved();
    return id;
  }
  async function addPerson(saved) {
    const H = window.TechSparxHumans, { makePerson } = await import('./people.js'), person = H.newcomer('adult'), role = ROLES[saved.role];
    Object.assign(person, { avatar: saved.id, persona: { ...person.persona, ...(role ? { status: role[2], role: role[0] } : {}) } });
    app.spawn(makePerson(person), saved.name, { person });
  }
  function wear(obj, id) { app.pushUndo(); const { avatar: _, ...rest } = obj.userData.person; obj.userData.person = id ? { ...rest, avatar: id } : rest; app.revision++; app.refreshInspector(); }

  /* ---- jobs: each runs model, skeleton, movements in turn, and carries on after a reload */
  let jobs = [], balance = null, clipIds = null;
  try { jobs = (JSON.parse(localStorage.getItem(JOBS)) ?? []).filter((j) => j?.id && j.task); } catch { jobs = []; }
  const running = new Set(), saveJobs = () => { localStorage.setItem(JOBS, JSON.stringify(jobs.filter((j) => j.task).map(({ id, kind, name, role, stage, task, link }) => ({ id, kind, name, role, stage, task, link })))); drawJobs(); };
  const STAGE = { model: 'Modelling', rig: 'Adding a skeleton', move: 'Recording movements', file: 'Fetching' };
  async function clips() {
    if (clipIds) return clipIds;
    const all = (await call('animations/library')).data, list = (Array.isArray(all) ? all : []).filter((a) => a.rig_type !== 'quadruped'), pick = (...tests) => { for (const t of tests) { const hit = list.filter((a) => t.test(`${a.key}`)).sort((a, b) => a.key.length - b.key.length)[0]; if (hit) return hit.action_id; } return null; };
    clipIds = [...new Set([pick(/^idle/i, /idle/i), pick(/^walking/i, /^casual_?walk/i, /walk/i), pick(/^running/i, /^run/i, /run/i), pick(/big_wave/i, /wave/i)].filter((x) => x !== null))];
    if (!clipIds.length) throw new Trouble('Meshy did not list any movements.', 'refused');
    return clipIds;
  }
  async function follow(job) {
    if (running.has(job.id) || !key.get()) return;
    running.add(job.id); job.error = null; drawJobs();
    try {
      for (;;) {
        const { data: t, wait } = await call(`tasks/${encodeURIComponent(job.task)}`);
        if (!jobs.includes(job)) return;
        if (t.status === 'FAILED' || t.status === 'CANCELED') { job.task = null; throw new Trouble(t.task_error?.message || 'Meshy could not finish this one. Meshy refunds failed tasks.', 'failed'); }
        if (t.status !== 'SUCCEEDED') { job.progress = t.progress ?? 0; drawJobs(); await later(wait); continue; }
        if (job.kind === 'person' && job.stage === 'model') Object.assign(job, { stage: 'rig', progress: 0, task: (await call('rigging', { input_task_id: job.task, height_meters: 1.8 })).data.id });
        else if (job.kind === 'person' && job.stage === 'rig') Object.assign(job, { stage: 'move', progress: 0, task: (await call('animations', { rig_task_id: job.task, action_ids: await clips() })).data.id });
        else { job.link = t.output?.animation_glb_url ?? t.output?.model_urls?.glb; if (!job.link) throw new Trouble('Meshy finished but sent no file.', 'failed'); saveJobs(); await fetchFile(job); return; }
        saveJobs();
      }
    } catch (e) { job.error = e.message; if (e.kind === 'key') key.drop(); if (!(e instanceof Trouble)) console.warn(e); saveJobs(); drawAccount(); }
    finally { running.delete(job.id); drawJobs(); refreshBalance(); }
  }
  async function fetchFile(job) {
    job.progress = 100; drawJobs();
    let file;
    try { const r = await fetch(job.link); if (!r.ok) throw 0; file = await r.blob(); }
    catch { job.byHand = true; job.error = 'Finished. The browser could not fetch the file by itself: save it, then open it here.'; saveJobs(); return; }
    await finish(job, file);
  }
  async function finish(job, file) {
    if (job.kind === 'person') { const id = await keep(job.name, file, { role: job.role }); await addPerson({ id, name: job.name, role: job.role }); app.toast(`${job.name} is ready and has joined your build.`); }
    else { const url = URL.createObjectURL(file); try { await app.addModelFromUrl(url, job.name, 'Made with Meshy'); } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); } app.toast(`${job.name} is ready.`); }
    jobs = jobs.filter((j) => j !== job); saveJobs();
  }
  async function make() {
    const kind = mode, prompt = text.value.trim(), name = (nameBox.value.trim() || (kind === 'person' ? ROLES[role]?.[0] : prompt.split(/\s+/).slice(0, 4).join(' ')) || 'Made with AI').slice(0, 40);
    if (!prompt) { tell('Describe it first, or pick a role.'); return; }
    if (REFUSED.test(`${prompt} ${name}`)) { tell('That is something this maker does not do. Try a different description.'); return; }
    const cost = price();
    if (balance !== null && balance < cost) { tell(`This needs about ${cost} credits and you have ${balance}.`); return; }
    makeBtn.disabled = true; tell('Sending to Meshy...');
    try {
      const body = kind === 'person'
        ? { prompt: `Full body adult person, ${prompt} ${LOOKS[lookBox.value][1]} Standing upright, facing forward, empty hands, separated fingers, plain neutral expression, single character, no base, no background.`.slice(0, 800), ai_model: 'meshy-t2.5', target_polycount: 30000, texture_model: 'meshy-n1', pose_mode: 'a-pose', target_formats: ['glb'] }
        : { prompt: prompt.slice(0, 800), ...DETAIL[detailBox.value].body, target_formats: ['glb'] };
      const { data } = await call('text-to-3d', body);
      const job = { id: `j${Date.now().toString(36)}`, kind, name, role: kind === 'person' ? role : null, stage: 'model', task: data.id ?? data.result, progress: 0 };
      if (!job.task) throw new Trouble('Meshy did not start the task.', 'refused');
      jobs.push(job); saveJobs(); tell('Started. It takes a few minutes. You can close this and keep building.');
      follow(job);
    } catch (e) { tell(e.message); if (e.kind === 'key') { key.drop(); drawAccount(); } }
    finally { makeBtn.disabled = !key.get(); }
  }

  /* ---- the panel */
  let mode = 'person', role = 'chef';
  const panel = el('div', { className: 'overlay', id: 'meshyPanel', hidden: true }), card = el('div', { className: 'card' });
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'AI Maker');
  const closeBtn = el('button', { type: 'button', className: 'btn', textContent: 'Close' }), note = el('p', { className: 'note', textContent: 'Uses Meshy, an outside service, with your own account and credits. What you write here is sent to Meshy.' });
  const account = el('div', { className: 'mk-account' }), tabs = el('div', { className: 'mk-tabs' }), roles = el('div', { className: 'mk-roles' }), text = el('textarea', { rows: 3, maxLength: 480 }), nameBox = el('input', { type: 'text', maxLength: 40, placeholder: 'Name' });
  text.setAttribute('aria-label', 'Description'); nameBox.setAttribute('aria-label', 'Name');
  const lookBox = el('select', {}, ...Object.entries(LOOKS).map(([v, [n]]) => new Option(n, v))), detailBox = el('select', {}, ...Object.entries(DETAIL).map(([v, d]) => new Option(d.name, v))), lookRow = el('label', { className: 'mk-field' }, 'Look ', lookBox), detailRow = el('label', { className: 'mk-field' }, 'Detail ', detailBox);
  detailBox.value = 'high';
  const makeBtn = el('button', { type: 'button', className: 'btn primary' }), said = el('p', { className: 'note mk-said' }), jobList = el('div', { className: 'mk-jobs' }), saved = el('div', { className: 'mk-saved' }), fileBtn = el('button', { type: 'button', className: 'btn', textContent: 'Open a character file (.glb)' }), picker = el('input', { type: 'file', accept: '.glb', hidden: true });
  said.setAttribute('aria-live', 'polite');
  const tell = (t) => { said.textContent = t; };
  const price = () => (mode === 'person' ? CREDITS.person : DETAIL[detailBox.value].credits);
  for (const [m, n] of [['person', 'A person'], ['object', 'An object or landmark']]) tabs.append(el('button', { type: 'button', textContent: n, onclick: () => { mode = m; if (m === 'object') text.value = ''; else pickRole(role); draw(); } }));
  function pickRole(id) { role = id; const [n, wears] = ROLES[id]; text.value = `a ${n.toLowerCase()} wearing ${wears}.`; nameBox.value = n; for (const b of roles.children) b.classList.toggle('on', b.dataset.role === id); }
  for (const [id, [n]] of Object.entries(ROLES)) { const b = el('button', { type: 'button', textContent: n, onclick: () => pickRole(id) }); b.dataset.role = id; roles.append(b); }
  function draw() {
    [...tabs.children].forEach((b, i) => b.classList.toggle('on', (i === 0) === (mode === 'person')));
    roles.hidden = lookRow.hidden = mode !== 'person'; detailRow.hidden = mode === 'person';
    text.placeholder = 'For example: a weathered stone lighthouse with a red lantern room';
    if (mode === 'object') nameBox.value = '';
    makeBtn.textContent = `Make it (about ${price()} credits)`; makeBtn.disabled = !key.get();
  }
  detailBox.addEventListener('change', draw);
  function drawAccount() {
    account.replaceChildren();
    if (key.get()) {
      account.append(el('span', { textContent: balance === null ? 'Connected to Meshy' : `Connected to Meshy, ${balance} credits left` }), el('button', { type: 'button', className: 'btn', textContent: 'Forget my key', onclick: () => { key.drop(); balance = null; drawAccount(); } }));
    } else {
      const box = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Your Meshy key (msy_...)' }), keepIt = el('input', { type: 'checkbox' }), go = el('button', { type: 'button', className: 'btn accent', textContent: 'Connect' });
      box.setAttribute('aria-label', 'Your Meshy key');
      const connect = async () => {
        const v = box.value.trim();
        if (!/^msy_[\w-]{8,}$/.test(v)) { tell('A Meshy key starts with msy_.'); return; }
        key.set(v, keepIt.checked); go.disabled = true; tell('Checking...');
        try { balance = Number((await call('balance')).data.balance); if (!Number.isFinite(balance)) balance = null; tell('Connected.'); drawAccount(); draw(); jobs.forEach((j) => !j.byHand && follow(j)); }
        catch (e) { key.drop(); tell(e.message); go.disabled = false; }
      };
      go.addEventListener('click', connect); box.addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(); });
      account.append(el('div', { className: 'mk-key' }, box, go), el('label', { className: 'mk-keep' }, keepIt, ' Remember it in this browser'), el('p', { className: 'note' }, 'Create a key on ', el('a', { href: 'https://www.meshy.ai/developers/keys', target: '_blank', rel: 'noopener noreferrer', textContent: 'Meshy\'s website' }), '. Anyone using this browser could spend its credits while it is kept here, so do not use a shared computer, and set a credit limit on the key.'));
    }
    makeBtn.disabled = !key.get();
  }
  async function refreshBalance() { if (!key.get()) return; try { const b = Number((await call('balance')).data.balance); balance = Number.isFinite(b) ? b : null; } catch { /* shown when it matters */ } drawAccount(); }
  function drawJobs() {
    jobList.replaceChildren(...jobs.map((j) => {
      const row = el('div', { className: 'mk-job' }, el('b', { textContent: j.name }), el('span', { textContent: j.error ?? `${STAGE[j.stage]}, ${Math.round(j.progress ?? 0)}%` }));
      const part = j.progress ?? 0, done = j.kind === 'person' ? (['model', 'rig', 'move'].indexOf(j.stage) * 100 + part) / 3 : part;
      if (!j.error) row.append(el('i', {}, Object.assign(el('em'), { style: `width:${clamp(done, 2, 100)}%` })));
      if (j.byHand && (/^https:/.test(j.link) || LOCAL)) row.append(el('a', { className: 'btn', href: j.link, target: '_blank', rel: 'noopener noreferrer', textContent: 'Save the file' }), el('button', { type: 'button', className: 'btn accent', textContent: 'Open it', onclick: () => { waiting = j; picker.click(); } }));
      else if (j.error && j.task) row.append(el('button', { type: 'button', className: 'btn', textContent: 'Try again', onclick: () => follow(j) }));
      if (j.error) row.append(el('button', { type: 'button', className: 'btn', textContent: 'Remove', onclick: () => { jobs = jobs.filter((x) => x !== j); saveJobs(); } }));
      return row;
    }));
  }
  let waiting = null;
  async function drawSaved() {
    let list = [];
    try { list = (await store('readonly', (s) => s.getAll())) ?? []; } catch { /* private window: nothing kept */ }
    saved.replaceChildren(...list.sort((a, b) => b.at - a.at).map((c) => {
      const pic = el('img', { alt: '', src: c.image || 'logo.svg' }), who = isPerson(state.selected) ? state.selected : null;
      return el('div', { className: 'mk-card' }, pic, el('b', { textContent: c.name }), el('small', { textContent: `${Math.round(c.faces / 100) / 10}k faces` }),
        el('button', { type: 'button', className: 'btn accent', textContent: who ? 'Wear' : 'Add', onclick: async () => { if (who?.parent === world) wear(who, c.id); else await addPerson(c); show(false); } }),
        el('button', { type: 'button', className: 'btn', textContent: 'Delete', onclick: async (e) => { if (e.target.dataset.sure) { await store('readwrite', (s) => s.delete(c.id)); shapes.delete(c.id); drawSaved(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sure?'; } } }));
    }));
    savedHead.hidden = !list.length;
  }
  const savedHead = el('h3', { textContent: 'Your characters' });
  fileBtn.addEventListener('click', () => { waiting = null; picker.click(); });
  picker.addEventListener('change', async () => {
    const file = picker.files[0], job = waiting; picker.value = ''; waiting = null;
    if (!file) return;
    tell('Opening...');
    try { if (job) await finish(job, file); else { const id = await keep(file.name.replace(/\.glb$/i, ''), file); tell('Saved to your characters.'); void id; } if (job) show(false); }
    catch (e) { tell(e.message || 'That file could not be opened.'); }
  });
  makeBtn.addEventListener('click', make);
  closeBtn.addEventListener('click', () => show(false));
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) show(false); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); show(false); } });
  card.append(el('div', { className: 'mk-head' }, el('h2', { textContent: 'AI Maker' }), closeBtn), note, account, tabs, roles, text, el('div', { className: 'mk-row' }, nameBox, lookRow, detailRow, makeBtn), said, jobList, savedHead, saved, el('div', { className: 'mk-foot' }, fileBtn, el('span', { className: 'note', textContent: 'No account needed. A character with a skeleton and walking clips will move.' })), picker);
  panel.append(card); document.body.append(panel);
  function show(on = true) { panel.hidden = !on; if (!on) return; if (!text.value && mode === 'person') pickRole(role); draw(); drawAccount(); drawJobs(); drawSaved(); tell(''); refreshBalance(); if (key.get()) jobs.forEach((j) => !j.byHand && follow(j)); }

  const opener = el('button', { type: 'button', className: 'btn wide accent', id: 'meshyBtn', textContent: 'Make a person with AI' });
  opener.dataset.tip = 'Describe a role and an outside AI service models them. Needs your own Meshy account.';
  opener.dataset.search = 'ai maker person people role generate meshy character';
  opener.addEventListener('click', () => show(true));
  $('#peopleSection')?.querySelector('h3')?.after(opener);
  // on a person who wears one
  const off = el('div', { id: 'avatarBox', hidden: true }), offText = el('p', { className: 'note' }), offBtn = el('button', { type: 'button', className: 'btn wide', textContent: 'Use the standard body' });
  offBtn.addEventListener('click', () => { if (isPerson(state.selected)) wear(state.selected, null); });
  off.append(offText, offBtn); $('#personBox').prepend(off);
  app.refreshHooks.push(async () => {
    const id = isPerson(state.selected) ? state.selected.userData.person.avatar : null; off.hidden = !id;
    if (!id) return;
    const has = await shapeOf(id);
    offText.textContent = has ? 'Wearing one of your characters. Sitting, 3D prints and exports use the standard body.' : 'The character they wear is not kept in this browser, so the standard body is shown.';
  });
  app.commands?.push({ name: 'People: make a person with AI', run: () => show(true) });
  app.meshy = { show, keep, wear, addPerson, get jobs() { return jobs; }, worn, get open() { return !panel.hidden; } };
  if (key.get()) jobs.forEach((j) => !j.byHand && follow(j));      // carry on with what was being made before the page closed
}
