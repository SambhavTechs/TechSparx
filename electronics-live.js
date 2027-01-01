// What you see of an electronic part: the detailed model, in real materials, with bits that move, glow and show things.
// The object in your project stays one plain solid, so picking, saving, cutting and exporting work as for any shape.
// While the detailed model is on show the solid is not drawn. The solid comes back for the wireframe and clay views, and
// for anything given another material, made see-through or edited by hand. A Factory Finish stays on the detailed model:
// its case takes the finish, and contacts, labels, screens and lenses stay as they are.
//
//   dressUp(kind)        one model on its own, for the library pictures
//   initElectronicsLive  keeps a model with every part in the project, and moves it with what the circuit does

import * as THREE from 'three';
import { PARTS, defaultsFor, makePart } from './machine.js';
import { piecesOf, hasPieces, joinPieces, shapeKey, boardFace, glowsOf, isBoard, BOARDS, RIG, SCREENS } from './electronics.js';
import { gloss, boardSkin, breadboardPrint, label, makeScreen, sevenSegment, setRichGlass, reflectStudio, factoryMaterial, FACTORY, wakeLayers } from './gloss-materials.js';
import { paintMonitor } from './reality.js';

const LAMPS = new Set(['lens', 'die', 'L', 'TX', 'RX', 'ON', 'seen', ...Array.from({ length: 8 }, (_, i) => `px${i}`)]);      // these get a material of their own, to light up
const GLOSSY = { pcb: 0.5, gold: 0.6, steel: 0.55, chrome: 0.7, solder: 0.5, alu: 0.4, glass: 0.6, enamel: 0.25 };          // how much of the scene each one mirrors
const CASES = [['plastic', 'soft', 'enamel', 'alu', 'ceramic', 'pcb'], ['black', 'steel', 'chrome', 'copper'], ['solder', 'clear']];      // what a Factory Finish goes on: the first row the part has any of
const WARM = '#ffc766';
const finishKey = (obj) => shapeKey(obj.userData.part) + (obj.userData.pbr ? JSON.stringify(obj.userData.pbr) : '');

// A copy of some shapes with the part's own color swapped for the finish's color. all: whatever color they are.
function recolored(geometry, from, to, every) {
  const g = geometry.clone(), c = g.attributes.color, a = new THREE.Color(from), b = new THREE.Color(to);
  for (let i = 0; i < c.count; i++) if (every || Math.abs(c.getX(i) - a.r) + Math.abs(c.getY(i) - a.g) + Math.abs(c.getZ(i) - a.b) < 0.01) c.setXYZ(i, b.r, b.g, b.b);
  return g;
}
function hasColor(geometry, color) {
  const c = geometry.attributes.color, a = new THREE.Color(color);
  for (let i = 0; i < c.count; i++) if (Math.abs(c.getX(i) - a.r) + Math.abs(c.getY(i) - a.g) + Math.abs(c.getZ(i) - a.b) < 0.01) return true;
  return false;
}

/* ------------------------------------------------------------- the models */

// Surface textures need every face to be covered at the same size, so their places are worked out from the shape itself.
// Parts with a printed picture (boards, labels, screens) keep the places they were drawn with.
function laidOut(g, finish) {
  if (/^(pcb|bb|label|screen)/.test(finish)) return g;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, K = 0.25;
  for (let i = 0; i < p.count; i += 3) {
    const x = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), y = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), z = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)), side = x > y && x > z, up = y >= x && y >= z;
    for (let k = i; k < i + 3; k++) uv.setXY(k, (side ? p.getZ(k) : p.getX(k)) * K, (up ? p.getZ(k) : p.getY(k)) * K);
  }
  return g;
}
const models = new Map();                 // one set of shapes for all parts that look alike
function modelOf(part) {
  const key = shapeKey(part);
  let m = models.get(key);
  if (!m) {
    const heaps = new Map();
    for (const p of piecesOf(part.kind, part.values ?? {}, part.color ?? PARTS[part.kind].color)) { const k = `${p.tag}|${p.m}`; if (!heaps.has(k)) heaps.set(k, { tag: p.tag, m: p.m, list: [] }); heaps.get(k).list.push(p); }
    m = { users: 0, sets: [...heaps.values()].map(({ tag, m: finish, list }) => ({ tag, m: finish, geometry: laidOut(joinPieces(list), finish) })) };
    models.set(key, m);
    if (models.size > 70) for (const [k, old] of models) if (!old.users && k !== key) { old.sets.forEach((s) => s.geometry.dispose()); models.delete(k); }
  }
  return m;
}
function finishOf(name, plain, skin = 2048) {
  const [kind, ...rest] = name.split(':');
  if (kind === 'pcb') return boardSkin(rest[0], rest[1], boardFace(rest[0]), skin);
  if (kind === 'bb') return breadboardPrint(+rest[0]);
  if (kind === 'label') return label(rest.slice(4).join(':'), { color: rest[0], w: +rest[1], h: +rest[2], size: +rest[3] });
  return gloss(name, plain);
}

// A model on its own. plain: no refraction and small board pictures, which is all a library card needs.
export function dressUp(kind, values = {}, color = PARTS[kind].color) {
  const g = new THREE.Group();
  for (const s of modelOf({ kind, values, color }).sets) if (s.tag !== 'target') g.add(new THREE.Mesh(s.geometry, finishOf(s.m, true, 512)));
  return g;
}

/* -------------------------------------------------------------- the screens */

const DRAW = {
  drawPixel: (q, x, y) => q.fillRect(x, y, 1, 1), drawLine: (q, a, b, c, d) => { q.beginPath(); q.moveTo(a + 0.5, b + 0.5); q.lineTo(c + 0.5, d + 0.5); q.stroke(); }, drawRect: (q, x, y, w, h) => q.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1), fillRect: (q, x, y, w, h) => q.fillRect(x, y, w, h),
  drawCircle: (q, x, y, r) => { q.beginPath(); q.arc(x, y, Math.max(0, r), 0, 7); q.stroke(); }, fillCircle: (q, x, y, r) => { q.beginPath(); q.arc(x, y, Math.max(0, r), 0, 7); q.fill(); }, drawFastHLine: (q, x, y, w) => q.fillRect(x, y, w, 1), drawFastVLine: (q, x, y, h) => q.fillRect(x, y, 1, h),
  drawRoundRect: (q, x, y, w, h, r) => { q.beginPath(); q.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0, r)); q.stroke(); }, fillRoundRect: (q, x, y, w, h, r) => { q.beginPath(); q.roundRect(x, y, w, h, Math.max(0, r)); q.fill(); },
  drawTriangle: (q, a, b, c, d, e, f) => { q.beginPath(); q.moveTo(a, b); q.lineTo(c, d); q.lineTo(e, f); q.closePath(); q.stroke(); }, fillTriangle: (q, a, b, c, d, e, f) => { q.beginPath(); q.moveTo(a, b); q.lineTo(c, d); q.lineTo(e, f); q.closePath(); q.fill(); },
};
const INKS = { drawPixel: 2, drawLine: 4, drawRect: 4, fillRect: 4, drawCircle: 3, fillCircle: 3, drawFastHLine: 3, drawFastVLine: 3, drawRoundRect: 5, fillRoundRect: 5, drawTriangle: 6, fillTriangle: 6 };      // where each command keeps its color
const off = (q, w, h) => { q.fillStyle = '#020304'; q.fillRect(0, 0, w, h); };
const PAINT = {
  monitor: paintMonitor,
  oled(screen, s) {
    screen.show(s?.on ? JSON.stringify(s.ops) : 'off', (q, w, h) => {
      off(q, w, h); if (!s?.on) return;
      q.scale(w / 128, h / 64); q.textBaseline = 'top';
      for (const [op, ...a] of s.ops) {
        const ink = op === 't' ? a[4] : a[INKS[op]] ?? 1; q.fillStyle = q.strokeStyle = ink ? '#bfe9ff' : '#020304'; q.lineWidth = 1;
        if (op === 't') { q.font = `700 ${a[2] * 8.6}px Consolas, monospace`; [...String(a[3])].forEach((c, i) => q.fillText(c, a[0] + i * 6 * a[2], a[1])); } else DRAW[op]?.(q, ...a);
      }
    });
  },
  lcd(screen, s) {
    screen.show(s?.on ? s.rows.join('\n') + s.light : 'off', (q, w, h) => {
      q.fillStyle = !s?.on ? '#0a140c' : s.light ? '#1f6ff2' : '#0d2450'; q.fillRect(0, 0, w, h); if (!s?.on) return;
      const cw = w / 17, ch = h / 2.4; q.font = `700 ${ch * 0.74}px Consolas, monospace`; q.textAlign = 'center'; q.textBaseline = 'middle';
      for (let r = 0; r < 2; r++) for (let i = 0; i < 16; i++) { const x = cw * (i + 1), y = h / 2 + (r - 0.5) * ch * 1.1; q.fillStyle = 'rgba(0,10,50,.16)'; q.fillRect(x - cw * 0.44, y - ch * 0.48, cw * 0.88, ch * 0.94); q.fillStyle = s.light ? '#f4f9ff' : '#54709f'; q.fillText(s.rows[r]?.[i] ?? ' ', x, y); }
    });
  },
  bench_psu(screen, s, v) {
    const volts = (s?.V ?? 0).toFixed(2), amps = (s?.I ?? 0).toFixed(3);
    screen.show(s ? `${volts}${amps}${s.limited}${v.volts}${v.amps}` : 'off', (q, w, h) => {
      off(q, w, h); if (!s) return;
      q.transform(1, 0, -0.06, 1, 8, 0); sevenSegment(q, volts.padStart(5, ' '), 26, 30, 78, '#ff4b3a'); sevenSegment(q, amps, 292, 30, 78, '#43e67a');
      q.globalAlpha = 1; q.font = '700 20px Arial, sans-serif'; q.fillStyle = '#ff8d80'; q.fillText('V', 236, 108); q.fillStyle = '#8df0ac'; q.fillText('A', 482, 108);
      q.font = '600 16px Arial, sans-serif'; q.fillStyle = '#8b97a5'; q.fillText(`SET ${v.volts.toFixed(1)} V`, 30, 136); q.fillText(`LIMIT ${v.amps.toFixed(2)} A`, 296, 136); q.fillStyle = s.limited ? '#ffb020' : '#43e67a'; q.fillText(s.limited ? 'LIMITING' : 'STEADY', 180, 136);
    });
  },
  multimeter(screen, s) {
    screen.show(s ? s.text + s.unit : 'off', (q, w, h) => {
      q.fillStyle = s ? '#b9c7a4' : '#5d6554'; q.fillRect(0, 0, w, h); if (!s) return;
      sevenSegment(q, s.text.padStart(6, ' ').slice(-6), 26, 48, 96, '#10150d'); q.globalAlpha = 1; q.fillStyle = '#10150d'; q.font = '700 30px Arial, sans-serif'; q.textAlign = 'right'; q.fillText(s.unit, w - 10, 34); q.font = '600 17px Arial, sans-serif'; q.textAlign = 'left'; q.fillText('SIMULATED', 12, 26);
    });
  },
  oscilloscope(screen, s, v) {
    screen.show(s ? `${s.now.toFixed(2)}${v.time}${v.scale}` : 'off', (q, w, h) => {
      off(q, w, h); if (!s) return;
      const base = h * 0.84, X = (t) => w - (s.now - t) / v.time * w, Y = (y) => base - y / v.scale * h * 0.72;
      q.strokeStyle = 'rgba(120,160,190,.25)'; q.lineWidth = 1; for (let i = 1; i < 10; i++) { q.beginPath(); q.moveTo(i * w / 10, 0); q.lineTo(i * w / 10, h); q.stroke(); } for (let i = 1; i < 8; i++) { q.beginPath(); q.moveTo(0, i * h / 8); q.lineTo(w, i * h / 8); q.stroke(); }
      q.strokeStyle = 'rgba(160,190,210,.5)'; q.beginPath(); q.moveTo(0, base); q.lineTo(w, base); q.stroke();
      s.ch.forEach((c, k) => {
        if (!c) return;
        q.strokeStyle = q.fillStyle = ['#ffd43b', '#35c7ff'][k]; q.lineWidth = 3; q.lineJoin = 'round'; q.beginPath();
        c.points.forEach(([t, y], i) => (i ? q.lineTo(X(t), Y(y)) : q.moveTo(X(t), Y(y)))); q.stroke();
        q.font = '700 21px Arial, sans-serif'; q.fillText(`CH${k + 1}  ${c.now.toFixed(2)} V   high ${c.high.toFixed(2)}   low ${c.low.toFixed(2)}   ${c.hz ? `${c.hz.toFixed(c.hz < 10 ? 2 : 0)} Hz` : 'steady'}`, 14, 28 + k * 28);
      });
      q.fillStyle = '#9fb2c4'; q.font = '600 17px Arial, sans-serif'; q.fillText(`${v.time.toFixed(1)} s across   ${v.scale} V high   simulated`, 14, h - 12);
    });
  },
};

/* ------------------------------------------------------- parts in the project */

export function initElectronicsLive(app) {
  const { $, state, world, scene, camera } = app;
  const crew = new THREE.Group(), all = new Map(), rough = new WeakMap(), sizes = new Map();      // all: each part's model. rough: parts whose solid is known to be up to date
  crew.name = 'electronics'; scene.add(crew);

  // Projects saved before these models existed: bring the solid up to date, and keep an old board the size it was.
  function renew(obj) {
    const part = obj.userData.part;
    if (rough.get(obj) === obj.geometry || obj.userData.mods) return;
    if (part.kind === 'arduino' && part.values?.usb === undefined) { obj.userData.part = { ...part, values: { ...part.values, usb: 1 } }; obj.scale.multiplyScalar(0.711); }
    const key = shapeKey(obj.userData.part), here = obj.geometry.attributes.position.count;
    if (!sizes.has(key) || sizes.get(key) !== here) {
      const fresh = makePart(part.kind, part.values, part.color); sizes.set(key, fresh.attributes.position.count);
      if (here === fresh.attributes.position.count) fresh.dispose(); else { app.replaceGeometry(obj, fresh); obj.updateMatrixWorld(); app.revision++; }
    }
    rough.set(obj, obj.geometry);
  }

  function build(obj) {
    const part = obj.userData.part, model = modelOf(part), group = new THREE.Group(), e = { group, model, key: finishKey(obj), bits: {}, own: [], cut: [], mirrors: [], lamps: {}, spin: 0, at: {} };
    wakeLayers((app.graphics?.level ?? 3) >= 2 ? 2048 : 1024);
    model.users++; group.matrixAutoUpdate = false;
    const pbr = FACTORY[obj.userData.pbr?.preset] ? obj.userData.pbr : null, kindOf = (s) => s.m.split(':')[0], free = (s) => !LAMPS.has(s.tag);
    const row = pbr ? CASES.find((names) => model.sets.some((s) => free(s) && names.includes(kindOf(s)))) ?? [] : [];
    const own = part.color ?? PARTS[part.kind].color, paint = pbr && FACTORY[pbr.preset].color, every = !!paint && !model.sets.some((s) => free(s) && row.includes(kindOf(s)) && kindOf(s) !== 'pcb' && hasColor(s.geometry, own));
    for (const s of model.sets) {
      let m, shape = s.geometry;
      if (s.m === 'screen') { e.screen = makeScreen(...SCREENS[part.kind]); m = e.screen.material; } else {
        m = finishOf(s.m, false);
        if (free(s) && row.includes(kindOf(s))) {
          const board = kindOf(s) === 'pcb';
          m = factoryMaterial(pbr, board ? m : null); e.own.push(m);
          if (paint && !board) { shape = recolored(shape, own, paint, every); e.cut.push(shape); }
        }
        if (LAMPS.has(s.tag)) { m = m.clone(); m.emissive.set(0); e.own.push(m); (e.lamps[s.tag] ??= []).push(m); }
      }
      const mesh = new THREE.Mesh(shape, m), see = m.userData.clearSpec || s.m.startsWith('label') || s.m.startsWith('bb');
      mesh.castShadow = !see; mesh.receiveShadow = true; mesh.raycast = () => {};
      const shine = GLOSSY[s.m.split(':')[0]]; if (shine) e.mirrors.push([mesh, shine]);
      if (!s.tag || s.tag === 'screen') { group.add(mesh); continue; }
      if (!e.bits[s.tag]) { const pivot = RIG[part.kind]?.[s.tag] ?? [0, 0, 0], b = new THREE.Group(); b.position.fromArray(pivot); b.userData.home = b.position.clone(); e.bits[s.tag] = b; group.add(b); }
      mesh.position.copy(e.bits[s.tag].userData.home).negate(); e.bits[s.tag].add(mesh);
    }
    crew.add(group); all.set(obj, e);
    return e;
  }
  function drop(obj, e) {
    e.model.users--; crew.remove(e.group); e.own.forEach((m) => m.dispose()); e.cut.forEach((g) => g.dispose()); e.screen?.dispose(); all.delete(obj);
    if (obj.material?.userData.dressed) { obj.material.visible = true; delete obj.material.userData.dressed; }
  }
  // Is the detailed model the one to show?
  const dressed = (o) => { const u = o.userData; return hasPieces(u.part?.kind) && !u.hole && (!u.pbr || !!FACTORY[u.pbr.preset]) && !u.mods?.length && !(u.opacity < 0.99) && !u.jiggle && !app.blueprint?.on && !app.neonCircuit?.on && !['wire', 'clay'].includes(app.shading?.mode); };

  /* ---------------------------------------------------------------- light */

  const halo = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const q = c.getContext('2d'), g = q.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = g; q.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const glowGroup = new THREE.Group(), haloes = new THREE.Group(), sprites = [], lights = [], tint = new THREE.Color(); glowGroup.add(haloes); scene.add(glowGroup); app.overlays.push(haloes);
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffffff, 0, 7, 2); l.visible = false; glowGroup.add(l); lights.push(l); }
  let beams = [];
  const shine = (obj, p, b, color, size) => { if (b > 0.02) beams.push({ at: new THREE.Vector3(...p).applyMatrix4(obj.matrixWorld), b: Math.min(1, b), color, size: size * obj.scale.x }); };
  function lightUp() {
    beams.sort((a, b) => b.b * b.size - a.b * a.size);
    beams.slice(0, 60).forEach((e, i) => {
      const s = sprites[i] ??= (() => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); q.renderOrder = 15; q.raycast = () => {}; haloes.add(q); return q; })();
      s.visible = true; s.position.copy(e.at).addScaledVector(camera.position.clone().sub(e.at).normalize(), 0.5); s.material.color.set(e.color); s.material.opacity = Math.min(0.75, e.b * 0.7); s.scale.setScalar(e.size * (0.6 + e.b));
      const l = e.size > 0.9 ? lights.find((q) => !q.visible) : null;
      if (l) { l.visible = true; l.position.copy(e.at).y += 0.3; l.color.set(e.color); l.intensity = e.b * 9; }
    });
    for (let i = beams.length; i < sprites.length; i++) sprites[i].visible = false;
  }
  const light = (e, tag, color, power) => { for (const m of e.lamps[tag] ?? []) { m.emissive.copy(tint.set(color)); m.emissiveIntensity = power; } };
  const ease = (e, k, to, dt, rate = 16) => { const now = e.at[k] ?? to, next = Math.abs(to - now) < 1e-4 ? to : now + (to - now) * (1 - Math.exp(-dt * rate)); e.at[k] = next; return next; };
  const bright = (I) => (I < 3e-4 ? 0 : Math.min(1, (I / 0.02) ** 0.6));

  /* --------------------------------------------------------------- movement */

  function move(obj, e, r, dt) {
    const { kind, color } = obj.userData.part, v = { ...defaultsFor(kind), ...obj.userData.part.values }, id = obj.userData.id, b = e.bits, c = app.circuit, on = !!r;
    if (kind === 'led') { const I = bright(r?.leds.get(obj)?.I ?? 0), dead = c?.burnt.has(id), k = dead ? 0 : I; light(e, 'lens', color, k * 1.6); light(e, 'die', color, k * 9); for (const m of e.lamps.lens ?? []) m.color.set(dead ? '#3a302c' : '#ffffff'); shine(obj, glowsOf(obj.userData.part)[0].p, k, color, 1.5); }
    if (kind === 'bulb') { const k = Math.min(1, ((r?.lamps.get(obj)?.P ?? 0) / 0.45) ** 0.7); light(e, 'lens', WARM, k * 0.5); light(e, 'die', WARM, k * 14); shine(obj, glowsOf(obj.userData.part)[0].p, k, WARM, 3.2); }
    if (kind === 'neopixel') for (let i = 0; i < 8; i++) {
      const q = r?.strips.get(obj)?.[i], k = q ? Math.max(...q) / 255 : 0, tone = k ? `rgb(${q.map((x) => Math.round(x / k)).join()})` : '#000000';
      light(e, `px${i}`, tone, k * 5); for (const m of e.lamps[`px${i}`] ?? []) m.color.set(k ? '#ffffff' : '#57605a'); shine(obj, [-3.75 + i * 1.07, 0.75, 0.05], k, tone, 1);
    }
    if (isBoard(kind)) {
      const live = r?.boards.get(id), glows = glowsOf(obj.userData.part), level = live?.levels.get(BOARDS[kind].led) ?? 0, talk = live?.talking ? (Math.random() > 0.5 ? 1 : 0.15) : 0;
      light(e, 'L', glows[0].color ?? '#ffb52e', level * 5); light(e, 'ON', kind === 'esp32' || kind === 'pi4' ? '#ff4038' : '#38e070', live?.on ? 3 : 0); light(e, 'TX', '#ffb52e', talk * 4); light(e, 'RX', '#ffb52e', 0);
      shine(obj, glows[0].p, level, '#ffb52e', 0.6); if (live?.on) shine(obj, glows[1].p, 0.5, kind === 'esp32' || kind === 'pi4' ? '#ff4038' : glows[1].color, 0.45);
      if (b.reset) b.reset.position.y = ease(e, 'reset', c?.resetting === id ? -0.14 : 0, dt, 30);
    }
    if (b.lever) b.lever.rotation.z = ease(e, 'lever', v.on ? -0.36 : 0.36, dt, 24);
    if (b.cap) b.cap.position.y = ease(e, 'cap', c?.held.has(obj) ? -0.2 : 0, dt, 34);
    if (b.knob) b.knob.rotation.y = ease(e, 'knob', (0.5 - v.turn / 100) * 4.7, dt);
    if (b.armature) b.armature.rotation.z = ease(e, 'armature', r?.relays.get(obj)?.on ? -0.085 : 0, dt, 40);
    if (b.horn) b.horn.rotation.y = ((r?.servos.get(obj)?.angle ?? e.at.horn ?? 90) * Math.PI) / 180; if (b.horn && r?.servos.has(obj)) e.at.horn = r.servos.get(obj).angle;
    if (b.shaft && kind !== 'stepper') { const V = r?.motors.get(obj)?.w ?? 0; if (Math.abs(V) > 0.3) e.spin += V * dt * (kind === 'gearmotor' ? 2.2 : 6); b.shaft.rotation[kind === 'gearmotor' ? 'z' : 'x'] = e.spin; }
    if (b.kv) { b.kv.rotation.z = ease(e, 'kv', (0.5 - v.volts / 30) * 4.7, dt); b.ka.rotation.z = ease(e, 'ka', (0.5 - v.amps / 5) * 4.7, dt); }
    if (b.dial) b.dial.rotation.y = ease(e, 'dial', [0.95, 0, -0.95][v.mode] ?? 0, dt);
    if (b.kt) { b.kt.rotation.z = ease(e, 'kt', (0.5 - v.time / 5) * 4.7, dt); b.kv.rotation.z = ease(e, 'kv', (0.5 - v.scale / 30) * 4.7, dt); }
    if (b.target) { b.target.visible = on || state.selected === obj; b.target.position.z = ease(e, 'target', Math.sqrt(v.dist) * 1.2 - 1.2, dt); }
    if (kind === 'ir') { const live = r?.sensors.get(obj); light(e, 'ON', '#ff4038', live ? 3 : 0); light(e, 'seen', '#38e070', live && v.near ? 4 : 0); }
    c?.reality?.move(obj, e, r, dt, { light, ease, shine, v, b });
    if (e.screen) { e.wait = (e.wait ?? 0) - dt; if (e.wait <= 0) { e.wait = 0.05; PAINT[kind](e.screen, r?.screens.get(obj) ?? null, v); } }
  }

  /* ----------------------------------------------------------------- frames */

  let level = null; const raise = new THREE.Matrix4();
  function sync(dt, still = false) {
    const wanted = (app.graphics?.level ?? 3) >= 2;
    if (wanted !== level && all.size) { level = wanted; setRichGlass(wanted, [...all.values()].flatMap((e) => e.own)); }
    const r = app.circuit?.running ? app.circuit.last : null, here = new Set(); beams = [];
    for (const l of lights) { l.visible = false; l.intensity = 0; }
    for (const obj of world.children) {
      if (!hasPieces(obj.userData.part?.kind)) continue;
      here.add(obj);
      let e = all.get(obj);
      if (!still) { try { renew(obj); } catch (error) { console.warn('electronics-live.js', error); } }
      if (e && e.key !== finishKey(obj)) { const at = e.at, spin = e.spin; drop(obj, e); e = build(obj); Object.assign(e, { at, spin }); }
      e ??= build(obj);
      const show = dressed(obj);
      e.group.visible = show && obj.visible;
      if (obj.material && !Array.isArray(obj.material) && (!obj.material.visible) !== show) { obj.material.visible = !show; if (show) obj.material.userData.dressed = true; else delete obj.material.userData.dressed; }
      obj.updateMatrixWorld(); e.group.matrix.copy(obj.matrixWorld); const lift = app.circuit?.reality?.liftOf(obj); if (lift) e.group.matrix.multiply(raise.makeTranslation(0, lift, 0)); e.group.matrixWorldNeedsUpdate = true;
      move(obj, e, r, dt);
    }
    for (const [obj, e] of all) if (!here.has(obj)) drop(obj, e);
    if (app.neonCircuit?.on) beams = [];
    reflectStudio(scene, [...all.values()].flatMap((e) => e.own));
    lightUp();
  }

  // the contact shadow pass draws only the project itself, so the solids come back for it
  app.withSolids = (draw) => { const back = []; for (const [o, e] of all) if (e.group.visible && o.material.visible === false) { o.material.visible = true; back.push(o); } try { draw(); } finally { back.forEach((o) => { o.material.visible = false; }); } };
  app.mirrorThings = () => [...all.values()].flatMap((e) => (e.group.visible ? e.mirrors : []));
  app.dressedSolids = () => [...all].filter(([, e]) => e.group.visible).map(([o]) => o);      // for the ray tracer, which should see the model and not the solid
  app.hiddenInPictures.push(() => [glowGroup]);
  app.warmHooks?.push(() => {
    const g = new THREE.BoxGeometry(0.1, 0.1, 0.1).toNonIndexed(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    return ['mask', 'gold', 'steel', 'epoxy'].map((n) => new THREE.Mesh(g, gloss(n)));
  });
  return { sync, all, bench: $('#circuitPanel') };
}
