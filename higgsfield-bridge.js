// Textures, sounds and a showcase film for your parts.
// Everything here works for free and offline: textures are drawn in code, sounds are made with Web Audio, and the film is
// recorded from your own view. With your own Higgsfield account it can also ask Higgsfield for a texture picture or a film.
//
// What it promises:
//   your key is kept only in this browser (localStorage), and is sent only to the address you chose
//   nothing is ever sent, and no credits are used, unless "Use my Higgsfield account" is ticked and you press a button
//   when Higgsfield cannot be reached, the free version is made instead
// Higgsfield's own notes say its API is meant to be called from a server, so a browser may be refused. A small helper
// (proxy) of your own can be named for that. Higgsfield makes pictures and films, not sounds, so sounds are always made here.

import * as THREE from 'three';
import { hasPieces } from './electronics.js';
import { layersFrom } from './gloss-materials.js';

const HOME = 'https://api.higgsfield.ai', KEY = 'techsparxHiggsfieldKey', HELPER = 'techsparxHiggsfieldHelper', VOICE = 'techsparxPartVoice', LARGEST = 700000;
const store = { get(k) { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } }, set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private browsing */ } } };
class Trouble extends Error {}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

/* ---------------------------------------------------- talking to Higgsfield */

const baseOf = () => (store.get(HELPER) || HOME).replace(/\/+$/, '');
async function ask(path, body, key) {
  const url = /^https?:/.test(path) ? path : `${baseOf()}${path}`;
  // the key goes only to the chosen address, whatever a reply may say
  if (new URL(url).origin !== new URL(baseOf()).origin) throw new Trouble('Higgsfield answered with an unexpected address, so nothing more was sent.');
  let r;
  try { r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Key ${key}`, ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() } : {}) }, body: body ? JSON.stringify(body) : undefined, referrerPolicy: 'no-referrer' }); } catch { throw new Trouble('Higgsfield could not be reached from the browser. It may only accept calls from a server: see the helper address below.'); }
  if (r.status === 401 || r.status === 403) throw new Trouble('Higgsfield did not accept that key.');
  if (r.status === 402) throw new Trouble('Not enough Higgsfield credits.');
  if (!r.ok) throw new Trouble(`Higgsfield answered with an error (${r.status}).`);
  return r.json();
}
async function finished(job, key, tell) {
  for (let i = 0; i < 150; i++) {
    if (job.status === 'completed') return job;
    if (['failed', 'canceled', 'nsfw'].includes(job.status)) throw new Trouble(job.status === 'nsfw' ? 'Higgsfield declined that description.' : 'Higgsfield could not finish this one.');
    tell(job.status === 'in_progress' ? 'Higgsfield is working on it…' : 'Waiting in line at Higgsfield…');
    await pause(3000);
    // a helper keeps the same path as the real address
    const at = new URL(job.status_url ?? `${HOME}/requests/${encodeURIComponent(job.request_id)}/status`), next = await ask(`${baseOf()}${at.pathname}${at.search}`, null, key); job = { ...job, ...next };
  }
  throw new Trouble('Higgsfield is taking very long. Look in your Higgsfield account for the result.');
}

/* ----------------------------------------------------- free textures, in code */

const STYLES = { circuit: 'Circuit board', brushed: 'Brushed metal', carbon: 'Carbon fiber', hex: 'Hex armor', wood: 'Wood', worn: 'Worn paint' };
const styleFor = (words, chosen) => chosen || ([['circuit', /circuit|pcb|trace|copper/i], ['carbon', /carbon|weave|fib/i], ['hex', /hex|honey|armor|sci/i], ['wood', /wood|oak|walnut/i], ['worn', /worn|rust|scratch|paint|old/i]].find(([, r]) => r.test(words)) ?? ['brushed'])[0];
export function drawTexture(style, seed, size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const q = c.getContext('2d'), rnd = () => { seed = (seed * 16807 + 11) % 2147483647; return seed / 2147483647; }, S = size, wrap = (draw) => { for (const x of [-S, 0, S]) for (const y of [-S, 0, S]) { q.save(); q.translate(x, y); draw(); q.restore(); } };      // drawn past each edge, so tiles meet
  const hue = rnd() * 360;
  if (style === 'circuit') {
    q.fillStyle = `hsl(${140 + rnd() * 80} 70% 15%)`; q.fillRect(0, 0, S, S); const u = S / 32;
    for (let i = 0; i < 46; i++) { let x = Math.floor(rnd() * 32) * u, y = Math.floor(rnd() * 32) * u; const path = [[x, y]]; for (let k = 0; k < 3; k++) { const d = Math.floor(rnd() * 8) * Math.PI / 4, l = (2 + Math.floor(rnd() * 7)) * u; x += Math.round(Math.cos(d)) * l; y += Math.round(Math.sin(d)) * l; path.push([x, y]); } const wide = u * (rnd() > 0.8 ? 0.55 : 0.24); wrap(() => { q.strokeStyle = 'rgba(120,230,170,.55)'; q.lineWidth = wide; q.lineJoin = q.lineCap = 'round'; q.beginPath(); path.forEach((p, k) => (k ? q.lineTo(...p) : q.moveTo(...p))); q.stroke(); for (const p of [path[0], path.at(-1)]) { q.fillStyle = '#e0ab45'; q.beginPath(); q.arc(...p, u * 0.5, 0, 7); q.fill(); q.fillStyle = '#0a0d0c'; q.beginPath(); q.arc(...p, u * 0.2, 0, 7); q.fill(); } }); }
  } else if (style === 'carbon') {
    const u = S / 16; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const up = ((x + y) >> 1) % 2, g = up ? q.createLinearGradient(x * u, 0, (x + 1) * u, 0) : q.createLinearGradient(0, y * u, 0, (y + 1) * u); g.addColorStop(0, '#0b0c0e'); g.addColorStop(0.5, up ? '#3d4249' : '#262a30'); g.addColorStop(1, '#0b0c0e'); q.fillStyle = g; q.fillRect(x * u, y * u, u, u); }
  } else if (style === 'hex') {
    q.fillStyle = `hsl(${hue} 14% 20%)`; q.fillRect(0, 0, S, S); const w = S / 6, h = S / 6; for (let y = 0; y < 7; y++) for (let x = -1; x < 7; x++) { const cx = (x + (y % 2) / 2) * w, cy = y * h, tone = 24 + rnd() * 14; if (y === 6) continue; wrap(() => { q.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; q.lineTo(cx + Math.cos(a) * w * 0.53, cy + Math.sin(a) * h * 0.6); } q.closePath(); q.fillStyle = `hsl(${hue} 12% ${tone}%)`; q.fill(); q.strokeStyle = 'rgba(0,0,0,.7)'; q.lineWidth = S / 130; q.stroke(); }); }
  } else if (style === 'wood') {
    q.fillStyle = '#8a5a33'; q.fillRect(0, 0, S, S); for (let i = 0; i < 90; i++) { const y = rnd() * S, a = rnd() * S / 60, dark = rnd() > 0.4; wrap(() => { q.strokeStyle = dark ? 'rgba(60,32,14,.28)' : 'rgba(220,170,110,.2)'; q.lineWidth = 0.6 + a * 0.4; q.beginPath(); for (let x = 0; x <= S; x += S / 32) q.lineTo(x, y + Math.sin((x / S) * Math.PI * 2) * a * 2); q.stroke(); }); }
  } else {
    q.fillStyle = style === 'worn' ? `hsl(${hue} 55% 38%)` : '#9aa1a9'; q.fillRect(0, 0, S, S);
    for (let i = 0; i < (style === 'worn' ? 260 : 1400); i++) { const y = rnd() * S, x = rnd() * S, l = rnd() * S * (style === 'worn' ? 0.12 : 0.8), light = rnd() > 0.5; wrap(() => { q.strokeStyle = light ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.13)'; q.lineWidth = rnd() * 1.4; q.beginPath(); q.moveTo(x, y); q.lineTo(x + l, y + (style === 'worn' ? (light ? l : -l) * 0.5 : 0)); q.stroke(); }); }
    if (style === 'worn') for (let i = 0; i < 40; i++) { const x = rnd() * S, y = rnd() * S, r = rnd() * S / 22; wrap(() => { q.fillStyle = 'rgba(70,64,60,.75)'; q.beginPath(); for (let k = 0; k < 9; k++) q.lineTo(x + Math.cos(k * 0.7) * r * (0.6 + ((k * 37) % 10) / 14), y + Math.sin(k * 0.7) * r * (0.6 + ((k * 53) % 10) / 14)); q.fill(); }); }
  }
  return c;
}
const SHEEN = { circuit: [0.34, 0.1], brushed: [0.26, 0.9], carbon: [0.3, 0.2], hex: [0.4, 0.5], wood: [0.5, 0], worn: [0.55, 0.15], picture: [0.45, 0.1] };

/* ------------------------------------------------------------------ the tools */

export function initHiggsfield(app) {
  const { $, state, world, scene } = app, made = (tag, more = {}) => Object.assign(document.createElement(tag), more);

  /* ---- texture layers: a thin coat over the picked shape, from a recipe kept with it */

  const coats = new Map(), group = new THREE.Group(); group.name = 'texture layers'; scene.add(group);
  const good = (c) => c && typeof c === 'object' && (typeof c.picture === 'string' ? /^data:image\/(jpeg|png|webp);base64,/.test(c.picture) && c.picture.length < LARGEST : !!STYLES[c.style]);
  function unwrap(source, tile) {                            // each face takes the picture from the side it looks towards
    const g = new THREE.BufferGeometry(), p = source.attributes.position, n = source.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i += 3) { const x = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), y = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), z = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)); for (let k = i; k < i + 3; k++) { uv[k * 2] = (x > y && x > z ? p.getZ(k) : p.getX(k)) / tile; uv[k * 2 + 1] = (y >= x && y >= z ? p.getZ(k) : p.getY(k)) / tile; } }
    g.setAttribute('position', p.clone()); g.setAttribute('normal', n.clone()); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
  }
  function coat(obj) {
    const c = obj.userData.coat, size = obj.geometry.boundingBox ?? (obj.geometry.computeBoundingBox(), obj.geometry.boundingBox), tile = Math.max(0.4, size.getSize(new THREE.Vector3()).length() / 2.4), [roughness, metalness] = SHEEN[c.picture ? 'picture' : c.style];
    const drawn = c.picture ? null : drawTexture(c.style, Number(c.seed) || 1, 1024), own = [], map = drawn ? new THREE.CanvasTexture(drawn) : new THREE.TextureLoader().load(c.picture, (t) => { if (coats.get(obj)?.map === t) layer(t.image); });
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
    const m = new THREE.MeshPhysicalMaterial({ map, roughness: Math.min(0.6, roughness * 1.25), metalness, clearcoat: 0.5, clearcoatRoughness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), mesh = new THREE.Mesh(unwrap(obj.geometry, tile), m);
    // relief, roughness and hollows are all worked out from the picture itself
    const layer = (picture) => { try { const { relief, packed } = layersFrom(picture); own.push(relief, packed); Object.assign(m, { normalMap: relief, aoMap: packed, roughnessMap: packed, metalnessMap: packed, needsUpdate: true }); } catch (error) { console.warn('higgsfield-bridge.js: the texture stays flat', error); } };
    if (drawn) layer(drawn);
    mesh.raycast = () => {}; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; group.add(mesh); coats.set(obj, { mesh, from: obj.geometry, recipe: c, map, own });
  }
  const peel = (obj) => { const e = coats.get(obj); e.mesh.geometry.dispose(); e.mesh.material.dispose(); e.map.dispose(); e.own.forEach((t) => t.dispose()); group.remove(e.mesh); coats.delete(obj); };
  app.frameHooks.push(() => {
    for (const obj of world.children) if (obj.userData.coat && !coats.has(obj) && good(obj.userData.coat) && !obj.userData.person && !hasPieces(obj.userData.part?.kind)) coat(obj);
    for (const [obj, e] of coats) {
      if (obj.parent !== world || obj.userData.coat !== e.recipe || obj.geometry !== e.from) { peel(obj); continue; }
      e.mesh.visible = obj.visible && !obj.userData.hole && !(obj.userData.opacity < 0.99) && !obj.userData.jiggle && !app.blueprint?.on && !['wire', 'clay'].includes(app.shading?.mode);
      obj.updateMatrixWorld(); e.mesh.matrix.copy(obj.matrixWorld); e.mesh.matrixWorldNeedsUpdate = true;
    }
  });

  /* ---- sounds of plugs, clicks and relays, made with Web Audio */

  let audio = null, voice = { pitch: 1, length: 1, bright: 1 };
  try { const v = JSON.parse(store.get(VOICE)); for (const k of Object.keys(voice)) if (v?.[k] > 0.3 && v[k] < 3) voice[k] = v[k]; } catch { /* the usual voice */ }
  const SOUNDS = {                                         // [kind, pitch, length, loudness, delay]
    plug: [['noise', 2600, 0.018, 0.5, 0], ['tone', 420, 0.05, 0.25, 0.012], ['noise', 4200, 0.012, 0.4, 0.05]], unplug: [['noise', 1900, 0.02, 0.35, 0], ['tone', 640, 0.04, 0.16, 0.01]],
    click: [['noise', 3600, 0.01, 0.4, 0], ['tone', 900, 0.02, 0.16, 0.002]], switch: [['noise', 2100, 0.018, 0.55, 0], ['tone', 240, 0.05, 0.25, 0.006], ['noise', 3800, 0.01, 0.3, 0.03]],
    relay: [['noise', 1500, 0.012, 0.6, 0], ['tone', 180, 0.05, 0.35, 0.002], ['noise', 5200, 0.008, 0.3, 0.014]], pop: [['noise', 900, 0.09, 0.9, 0], ['tone', 90, 0.12, 0.5, 0]],
    lever: [['noise', 1300, 0.05, 0.3, 0], ['tone', 310, 0.06, 0.2, 0.03], ['noise', 2300, 0.02, 0.7, 0.12], ['tone', 170, 0.07, 0.4, 0.124]], latch: [['noise', 3100, 0.012, 0.7, 0], ['tone', 520, 0.03, 0.3, 0.003], ['noise', 2500, 0.014, 0.7, 0.055], ['tone', 380, 0.04, 0.3, 0.058]],
    dip: [['noise', 4600, 0.007, 0.5, 0], ['tone', 1300, 0.014, 0.2, 0.002]], spark: [['noise', 6200, 0.05, 1, 0], ['noise', 3400, 0.03, 0.9, 0.035], ['noise', 7800, 0.07, 0.8, 0.07], ['tone', 120, 0.16, 0.5, 0]],
    trip: [['noise', 1100, 0.03, 1, 0], ['tone', 110, 0.11, 0.8, 0.002], ['noise', 2600, 0.014, 0.6, 0.045]],
  };
  let hiss = null;
  function partSound(name, late = 0) {
    if (!$('#soundToggle')?.checked || !SOUNDS[name]) return;
    try {
      const Context = window.AudioContext || window.webkitAudioContext; if (!Context) return;
      audio ??= new Context(); if (audio.state === 'suspended') audio.resume();
      if (!hiss) { hiss = audio.createBuffer(1, audio.sampleRate * 0.3, audio.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      for (const [kind, pitch, length, loud, delay] of SOUNDS[name]) {
        const t = audio.currentTime + 0.005 + delay + late, gain = audio.createGain(), long = length * voice.length; gain.gain.setValueAtTime(loud * 0.22, t); gain.gain.exponentialRampToValueAtTime(0.0001, t + long); gain.connect(audio.destination); let s;
        if (kind === 'noise') { s = audio.createBufferSource(); s.buffer = hiss; const f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = Math.min(12000, pitch * voice.bright); f.Q.value = 1.4; s.connect(f).connect(gain); } else { s = audio.createOscillator(); s.type = 'triangle'; s.frequency.setValueAtTime(pitch * voice.pitch * 1.3, t); s.frequency.exponentialRampToValueAtTime(pitch * voice.pitch, t + long); s.connect(gain); }
        s.start(t); s.stop(t + long + 0.02);
      }
    } catch (error) { console.warn('higgsfield-bridge.js: no sound', error); }
  }
  app.partSound = partSound;

  // Fans: moving air and a low motor note that rise with the speed, 0 to 1. Called all the time while a circuit runs.
  let wind = null, lastHum = 0;
  app.partHum = (level) => {
    const k = $('#soundToggle')?.checked ? Math.max(0, Math.min(1, level)) : 0;
    if (Math.abs(k - lastHum) < 0.012 && (k > 0 || lastHum === 0)) return;
    lastHum = k;
    try {
      if (!wind) {
        const Context = window.AudioContext || window.webkitAudioContext; if (!k || !Context) return;
        audio ??= new Context(); if (audio.state === 'suspended') audio.resume();
        const long = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate), d = long.getChannelData(0), n = d.length, edge = audio.sampleRate * 0.25; let v = 0; for (let i = 0; i < n; i++) { v = v * 0.96 + (Math.random() * 2 - 1) * 0.12; d[i] = v; } for (let i = 0; i < edge; i++) { const q = i / edge; d[n - 1 - i] = d[n - 1 - i] * q + d[i] * (1 - q); }
        const air = audio.createBufferSource(), band = audio.createBiquadFilter(), note = audio.createOscillator(), low = audio.createGain(), out = audio.createGain(); air.buffer = long; air.loop = true; band.type = 'lowpass'; note.type = 'triangle'; low.gain.value = 0.05; out.gain.value = 0;
        air.connect(band).connect(out); note.connect(low).connect(out); out.connect(audio.destination); air.start(); note.start(); wind = { air, band, note, out };
      }
      const t = audio.currentTime; wind.band.frequency.setTargetAtTime(300 + 1300 * k, t, 0.15); wind.note.frequency.setTargetAtTime(60 + 120 * k, t, 0.15); wind.out.gain.setTargetAtTime(0.16 * k, t, 0.12);
      if (!k) { const w = wind; wind = null; w.air.stop(t + 0.8); w.note.stop(t + 0.8); w.air.onended = () => w.out.disconnect(); }
    } catch (error) { console.warn('higgsfield-bridge.js: no sound', error); }
  };

  /* ---- the panel: one closed fold in the inspector */

  const fold = made('details', { className: 'extra-fold' }), words = made('input', { type: 'text', maxLength: 160, placeholder: 'For example: brushed titanium' }), style = made('select'), use = made('input', { type: 'checkbox' }), say = made('p', { className: 'note' }), account = made('div');
  fold.id = 'higgsBox'; words.setAttribute('aria-label', 'What the surface looks like'); style.setAttribute('aria-label', 'Free texture'); style.add(new Option('Pick for me', '')); for (const [k, n] of Object.entries(STYLES)) style.add(new Option(n, k));
  say.setAttribute('role', 'status');
  const tell = (text) => { say.textContent = text; };
  const button = (label, tip, run) => { const b = made('button', { type: 'button', className: 'btn wide' }); b.dataset.tip = tip; b.append(made('span', { textContent: label })); b.addEventListener('click', () => busy(run)); return b; };
  let working = false;
  async function busy(run) { if (working) { tell('One thing at a time: the last one is still being made.'); return; } working = true; buttons.forEach((b) => { b.disabled = true; }); try { await run(); } catch (error) { if (!(error instanceof Trouble)) console.warn('higgsfield-bridge.js', error); tell(error instanceof Trouble ? error.message : 'That did not work. Please try again.'); } finally { working = false; buttons.forEach((b) => { b.disabled = false; }); } }
  const paid = () => { if (!use.checked) return ''; const k = store.get(KEY); if (!k) throw new Trouble('Add your Higgsfield key below first, or untick the box to use the free version.'); return k; };
  const label = (text, ...kids) => { const l = made('label', { className: 'field' }); l.append(text, ...kids); return l; };

  function wear(obj, recipe) { if (obj.parent !== world) { tell('That shape is gone.'); return; } const before = app.snapshot(); obj.userData.coat = recipe; app.pushUndo(before); }
  async function texture() {
    const obj = state.selected, text = words.value.trim(), key = paid();
    if (!obj || obj.userData.person || obj.userData.hole) { tell('Pick a shape first.'); return; }
    if (hasPieces(obj.userData.part?.kind)) { tell('Electronic parts have their own surfaces already. Pick another shape.'); return; }
    const free = (why = '') => { const s = styleFor(text, style.value); wear(obj, { style: s, seed: 1 + Math.floor(Math.random() * 1e6) }); tell(`${why}${STYLES[s]} texture, drawn here for free. Press again for another.`); };
    if (!key) { free(); return; }
    try {
      tell('Sending your description to Higgsfield…');
      const job = await finished(await ask('/higgsfield-ai/soul/v2/standard', { prompt: `Seamless tileable surface texture, flat, straight from above, even light, no objects, no text: ${text || STYLES[styleFor('', style.value)]}` }, key), key, tell), url = job.images?.[0]?.url;
      if (!/^https:\/\//.test(url ?? '')) throw new Trouble('Higgsfield finished but sent no picture.');
      const img = new Image(); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer'; await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Trouble('The picture was made, but the browser may not open it. It is in your Higgsfield account.')); img.src = url; });
      const c = made('canvas', { width: 768, height: 768 }), side = Math.min(img.naturalWidth, img.naturalHeight); c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 768, 768);
      const picture = c.toDataURL('image/jpeg', 0.84); if (picture.length >= LARGEST) throw new Trouble('That picture is too big to keep.');
      wear(obj, { picture }); tell('Made by Higgsfield, and saved with your project.');
    } catch (error) { if (!(error instanceof Trouble)) console.warn(error); free(`${error instanceof Trouble ? error.message : 'Higgsfield did not work.'} Made a free one instead: `); }
  }
  function sounds() {
    const any = (a, b) => +(a + Math.random() * (b - a)).toFixed(2); voice = { pitch: any(0.7, 1.5), length: any(0.7, 1.7), bright: any(0.6, 1.6) }; store.set(VOICE, JSON.stringify(voice));
    if (!$('#soundToggle').checked) { tell('Sound is off. Switch it on in the Circuit panel.'); return; }
    ['plug', 'click', 'switch', 'relay', 'lever', 'latch', 'dip', 'trip'].forEach((n, i) => partSound(n, i * 0.24)); tell('New sounds for plugs, buttons, switches and relays, made in your browser. Higgsfield makes pictures and films only. Press again for others.');
  }
  // a slow circle round what you picked, recorded from the real view
  async function film() {
    const key = paid(), canvas = app.renderer.domElement, { camera, controls } = app;
    if (!world.children.length) { tell('Add something first.'); return; }
    if (key) {
      try {
        tell('Taking a picture of your view…'); app.renderFrame?.(true); const shot = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92)); if (!shot) throw new Trouble('The picture could not be taken.');
        tell('Sending it to Higgsfield…'); const place = await ask('/files/generate-upload-url', { content_type: 'image/jpeg' }, key); if (!/^https:\/\//.test(place.upload_url ?? '')) throw new Trouble('Higgsfield gave no place for the picture.');
        const sent = await fetch(place.upload_url, { method: 'PUT', headers: place.upload_headers ?? { 'Content-Type': 'image/jpeg' }, body: shot, referrerPolicy: 'no-referrer' }).catch(() => null); if (!sent?.ok) throw new Trouble('The picture could not be sent to Higgsfield.');
        const job = await finished(await ask('/minimax/hailuo-2.3/standard/image-to-video', { prompt: words.value.trim() || 'Slow cinematic macro camera move around this electronics build, studio light, shallow depth of field', image_url: place.public_url, duration: 6 }, key), key, tell), url = job.video?.url;
        if (!/^https:\/\//.test(url ?? '')) throw new Trouble('Higgsfield finished but sent no film.');
        const a = made('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open the film' }); say.replaceChildren('Your Higgsfield film is ready. ', a); return;
      } catch (error) { if (!(error instanceof Trouble)) console.warn(error); tell(`${error instanceof Trouble ? error.message : 'Higgsfield did not work.'} Recording a free one instead…`); await pause(1600); }
    }
    const type = window.MediaRecorder && canvas.captureStream && ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)); if (!type) { tell('This browser cannot record video. Chrome and Edge can.'); return; }
    const box = new THREE.Box3(); for (const o of state.selected ? [state.selected, ...state.extra] : world.children.filter((x) => x.visible && !x.userData.hole)) box.union(app.worldBox(o));
    const mid = box.getCenter(new THREE.Vector3()), far = Math.max(1, box.getSize(new THREE.Vector3()).length() / 2) / Math.sin((camera.fov * Math.PI) / 360), was = { p: camera.position.clone(), t: controls.target.clone(), on: controls.enabled, update: controls.update, picked: state.selected }, start = Math.atan2(was.p.x - mid.x, was.p.z - mid.z);
    const shown = app.hiddenInPictures.flatMap((list) => list()).concat(app.grid).filter((o) => o?.visible), stream = canvas.captureStream(60), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 20_000_000 }), bits = []; rec.ondataavailable = (e) => { if (e.data.size) bits.push(e.data); };
    const stopped = new Promise((ok) => { rec.onstop = ok; });
    app.select(null); shown.forEach((o) => { o.visible = false; }); controls.enabled = false; controls.update = () => false; app.cleanView = true; tell('Recording 8 seconds. Please do not touch the view…');
    try {
      rec.start(); const from = performance.now();
      await new Promise((ok) => { const go = () => { const t = Math.min(1, (performance.now() - from) / 8000), k = t * t * (3 - 2 * t), a = start - 0.9 + k * 1.9, up = 0.62 - k * 0.3, d = far * (1.12 - k * 0.34); camera.position.set(mid.x + Math.sin(a) * Math.cos(up) * d, mid.y + Math.sin(up) * d, mid.z + Math.cos(a) * Math.cos(up) * d); camera.lookAt(mid); if (t < 1) requestAnimationFrame(go); else ok(); }; go(); });
      rec.stop(); await stopped;
    } finally { stream.getTracks().forEach((t) => t.stop()); shown.forEach((o) => { o.visible = true; }); controls.update = was.update; controls.enabled = was.on; app.cleanView = false; camera.position.copy(was.p); controls.target.copy(was.t); camera.lookAt(was.t); if (was.picked?.parent === world) app.select(was.picked); }
    const ending = type.startsWith('video/mp4') ? 'mp4' : 'webm'; app.saveFile(new Blob(bits, { type: type.split(';')[0] }), `techsparx-showcase.${ending}`, type.split(';')[0]); tell(`Saved techsparx-showcase.${ending}.`);
  }

  function showAccount() {
    const has = !!store.get(KEY), helper = made('input', { type: 'url', value: store.get(HELPER), placeholder: 'https://… (only if you have one)', spellcheck: false }); helper.setAttribute('aria-label', 'Helper address');
    helper.addEventListener('change', () => { const v = helper.value.trim(); if (v && !/^(https:\/\/|http:\/\/localhost[:/])[^\s]+$/.test(v)) { tell('A helper address starts with https://'); return; } store.set(HELPER, v); tell(v ? 'Your key will be sent to that address. Use only a helper you run yourself.' : 'Helper address removed.'); });
    const rows = [];
    if (has) { const forget = made('button', { type: 'button', className: 'btn wide', textContent: 'Forget my key' }); forget.addEventListener('click', () => { store.set(KEY, ''); use.checked = false; showAccount(); tell('Your key is removed from this browser.'); }); rows.push(made('p', { className: 'note', textContent: 'Your key is saved in this browser only.' }), forget); } else {
      const box = made('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'KEY_ID:KEY_SECRET' }), save = made('button', { type: 'button', className: 'btn wide', textContent: 'Save key in this browser' }); box.setAttribute('aria-label', 'Your Higgsfield key');
      save.addEventListener('click', () => { const v = box.value.trim(); if (!/^[\w-]{6,}:[\w-]{6,}$/.test(v)) { tell('A Higgsfield key has two parts with a colon between them.'); return; } store.set(KEY, v); box.value = ''; showAccount(); tell('Key saved. Nothing is sent until you press a button.'); });
      rows.push(label('Your Higgsfield key', box), save);
    }
    account.replaceChildren(...rows, label('Helper address', helper), made('p', { className: 'note', textContent: 'Higgsfield asks for its API to be used from a server, so it may refuse a browser. The free versions always work.' }));
    account.hidden = !use.checked;
  }
  const keepFree = made('label', { className: 'check' }); keepFree.append(use, ' Use my Higgsfield account (uses your credits)'); use.addEventListener('change', showAccount);
  const buttons = [button('Generate Higgsfield Texture Layer', 'Puts a new surface on the picked shape. Free and made here, unless your account is switched on.', texture), button('Generate Component SFX', 'Makes new sounds for plugs, buttons and relays, in your browser.', sounds), button('Render Cinematic Showcase', 'Films a slow move round your build and saves it. With your account on, Higgsfield makes the film from a picture of your view.', film)];
  const off = made('button', { type: 'button', className: 'btn wide', textContent: 'Remove the texture' }); off.addEventListener('click', () => { const o = state.selected; if (!o?.userData.coat) return; const before = app.snapshot(); delete o.userData.coat; app.pushUndo(before); app.refreshInspector(); tell('Texture removed.'); });
  fold.append(made('summary', { textContent: 'Textures, Sounds and Showcase' }), label('Surface', words), label('Free texture', style), buttons[0], off, buttons[1], buttons[2], keepFree, account, say);
  $('#partBox').after(fold); showAccount();
  app.refreshHooks.push(() => { const o = state.selected; fold.hidden = !o || !!o.userData.person; off.hidden = !o?.userData.coat; });
  app.commands?.push({ name: 'Generate a texture for the picked shape', run: () => { fold.open = true; busy(texture); } }, { name: 'Render a cinematic showcase', run: () => { fold.open = true; busy(film); } });
}
