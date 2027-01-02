// Your own open world: a highway you draw with white handles, the city that grows along it, hills, trees, people, ramps,
// zip lines, parked cars and the weather. It is one more place in the Scapes list, built by the open-world engine
// (open-world.js) with the town from spline-city.js.
//
// Everything about it is one small plan (points, sliders, painted spots). The plan travels with your project as a hidden
// locked piece called "World Plan", so Save, Undo and sharing treat it like anything else you make.

import * as THREE from 'three';
import { PLACES, MOODS, weather, clamp, lerp, smooth, noise, fbm, ridge } from './open-world.js';
import { SCAPES } from './scapes.js';
import { layRoad, WALK } from './spline-city.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SIDE = 161, CELL = 6.25, EDGE = 430, MOST = 24, HIGH = 60;      // painted hills: 161 x 161 heights, 6.25 m apart

export const SKIES = {
  day: { name: 'Sunny Day', tip: 'Blue sky and crisp shadows.', look: 'linear-gradient(#2f6fc4, #c4dcec 62%, #6f8a4a 63%)' },
  sunset: { name: 'Golden Sunset', tip: 'Low warm sun and long shadows.', look: 'linear-gradient(#3f66a8, #ffc083 62%, #6d5648 63%)' },
  misty: { name: 'Misty Overcast', tip: 'Thick clouds and soft fog.', look: 'linear-gradient(#8b9aa8, #c3ccd2 62%, #77806f 63%)' },
  neon: { name: 'Cyber Neon Night', tip: 'Glowing signs on wet streets.', look: 'linear-gradient(#070514, #7a2a8f 60%, #0d0a1c 63%, #22e0ff 82%, #0d0a1c 84%)' },
  storm: { name: 'Thunderstorm Rain', tip: 'Heavy rain, puddles and lightning.', look: 'linear-gradient(#28323d, #5c6872 62%, #2c3236 63%)' },
  night: { name: 'Clear Night', tip: 'Stars, street lamps and lit windows.', look: 'linear-gradient(#050a1c, #25335c 62%, #15171f 63%)' },
};

/* ------------------------------------------------------------------- the plan */

const EMPTY = { v: 1, mood: 'day', points: [], loop: false, density: 0.6, traffic: 0.7, people: 0.7, parkour: false, seed: 7, hills: '', plants: [], crowd: [], zips: [], ramps: [], cars: [] };
export const ROADS = {
  winding: [[-330, 0, 120], [-210, 0, 40], [-95, 0, 78], [10, 5, 62], [105, 11, 95], [205, 5, 20], [130, 0, -95], [-20, 0, -80], [-150, 0, -140], [-300, 0, -70]],
  loop: [[-150, 0, 70], [-40, 0, 110], [90, 0, 80], [150, 0, -10], [90, 0, -100], [-50, 0, -115], [-150, 0, -50]],
  street: [[-260, 0, 52], [-120, 0, 40], [0, 0, 46], [120, 0, 38], [260, 0, 54]],
};
const num = (v, lo, hi, other = 0) => (Number.isFinite(+v) ? clamp(+v, lo, hi) : other);
const rows = (list, most, shape) => (Array.isArray(list) ? list.slice(0, most).filter((r) => Array.isArray(r) && r.length >= shape.length).map((r) => shape.map(([lo, hi], i) => num(r[i], lo, hi))) : []);
const XZ = [-500, 500], UPY = [-5, 260];
// A plan can come out of somebody else's project file, so nothing in it is taken on trust.
export function cleanPlan(raw) {
  let p = raw; if (typeof raw === 'string') { try { p = JSON.parse(raw); } catch { p = null; } } p = p && typeof p === 'object' ? p : {};
  return {
    v: 1, mood: Object.hasOwn(SKIES, p.mood) ? p.mood : 'day', points: rows(p.points, MOST, [[-EDGE, EDGE], [-2, 45], [-EDGE, EDGE]]), loop: p.loop === true, density: num(p.density, 0, 1, 0.6), traffic: num(p.traffic, 0, 1, 0.7), people: num(p.people, 0, 1, 0.7), parkour: p.parkour === true, seed: Math.round(num(p.seed, 1, 1e6, 7)),
    hills: typeof p.hills === 'string' && p.hills.length < 90000 && /^[A-Za-z0-9+/=]*$/.test(p.hills) ? p.hills : '',
    plants: rows(p.plants, 1500, [XZ, XZ, [0.3, 2], [0, 1]]), crowd: rows(p.crowd, 80, [XZ, XZ]), zips: rows(p.zips, 20, [XZ, UPY, XZ, XZ, UPY, XZ]), ramps: rows(p.ramps, 40, [XZ, XZ, [-7, 7]]), cars: rows(p.cars, 30, [XZ, XZ, [-7, 7], [0, 5]]),
  };
}
function readHills(text) {
  const out = new Float32Array(SIDE * SIDE); if (!text) return out;
  try { const b = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)), v = new Int16Array(b.buffer, 0, Math.min(out.length, b.length >> 1)); for (let i = 0; i < v.length; i++) out[i] = clamp(v[i] * 0.05, -20, HIGH); } catch { /* a damaged list of heights is flat ground */ }
  return out;
}
function writeHills(h) {
  if (!h.some((v) => Math.abs(v) > 0.02)) return '';
  const b = new Uint8Array(Int16Array.from(h, (v) => Math.round(v / 0.05)).buffer); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t);
}

/* ------------------------------------------------------- the land it stands on */

const own = { plan: cleanPlan(EMPTY), road: null, hills: new Float32Array(SIDE * SIDE) };
const B = (t) => { const a = 1 - t; return [a * a * a / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, t * t * t / 6]; };
function painted(x, z) {                                          // painted hills, rounded off so no grid shows
  const u = x / CELL + (SIDE - 1) / 2, v = z / CELL + (SIDE - 1) / 2, i = Math.floor(u), j = Math.floor(v); if (i < 1 || j < 1 || i > SIDE - 3 || j > SIDE - 3) return 0;
  const a = B(u - i), b = B(v - j); let s = 0; for (let n = 0; n < 4; n++) for (let m = 0; m < 4; m++) s += own.hills[(j + n - 1) * SIDE + i + m - 1] * a[m] * b[n]; return s;
}
PLACES.own = {
  city: false, reach: 900, bounds: [-540, 540, -540, 540], snow: 135, level: -2.6,
  town: (kit) => import('./spline-city.js').then((m) => m.buildTown(kit, own)),
  height(x, z) {
    const d = Math.hypot(x, z); let h = -0.06 + smooth(120, 420, d) * (fbm(x / 60, z / 60, 3) - 0.45) * 7 + smooth(440, 860, d) * (16 + 150 * ridge(x / 420 + 11, z / 420 + 4, 5)) + painted(x, z);
    const q = own.road?.near(x, z); if (!q) return h;
    const flat = own.plan.density > 0.03 ? 60 : 17, wide = flat + 46; if (q.d > wide) return h;
    if (q.y - h > 3.4) return q.d < WALK + 2 ? Math.min(h, q.y - 2) : h;                    // the road is a bridge here
    const target = q.d < WALK ? q.y - 0.55 : q.y - 0.55 + 0.5 * smooth(WALK, WALK + 5, q.d);
    return lerp(target, h, smooth(flat, wide, q.d));
  },
  color(h, slope, x, z, c) {
    const n = fbm(x / 21, z / 21, 4); c.set('#4d5f33').lerp(tone.set('#77773f'), smooth(0.38, 0.7, n)); c.lerp(tone.set('#5b4b38'), 0.6 * smooth(0.6, 0.72, fbm(x / 11 + 60, z / 11, 3))); c.lerp(tone.set('#77716a'), Math.max(smooth(0.5, 0.85, slope), smooth(85, 130, h + n * 30)));
    if (own.plan.density > 0.03) { const q = own.road?.near(x, z); if (q && q.d < 62) c.lerp(tone.set('#6f6d64').multiplyScalar(0.8 + 0.3 * noise(x / 3, z / 3)), 0.75 * smooth(62, 44, q.d)); }
    c.lerp(tone.set('#f3f7fc'), smooth(120, 150, h + n * 36) * smooth(1.25, 0.7, slope));
  },
  grass(x, z, h, slope) { if (Math.max(Math.abs(x), Math.abs(z)) < 13.5) return 0; const q = own.road?.near(x, z); return smooth(0.75, 0.45, slope) * smooth(110, 70, h) * (q ? smooth(own.plan.density > 0.03 ? 34 : WALK + 1, own.plan.density > 0.03 ? 62 : WALK + 4, q.d) : 1); },
  stony: () => 0.02,
};
const tone = new THREE.Color();
if (!SCAPES.some((s) => s.id === 'own')) SCAPES.splice(2, 0, { id: 'own', name: 'Your Own World', group: 'Open world', map: 'own', get mood() { return own.plan.mood; }, tags: 'own world road highway spline city hills draw build open world map drive', build: true, thumb: ['#2f6fc4', '#c4dcec', '#5f8138', '#4f6a30', 'hills', '#fff1dc'] });

/* --------------------------------------------------------------------- editing */

export function initOwnWorld(app) {
  const { state, scene, camera, renderer, world, raycaster } = app, plan = () => own.plan;
  let seen = '', saving = false;
  const carrier = () => world.children.find((o) => o.userData.ownWorld);
  const map = () => (app.scapes.current === 'own' ? app.openMap : null), listeners = new Set(), tell = () => listeners.forEach((f) => f());

  function save(undo = true) {                                   // keep the plan with the project
    const text = JSON.stringify(own.plan); saving = true;
    if (undo) app.pushUndo();
    let o = carrier();
    if (!o) { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(9), 3)); o = app.addObject(g, 'World Plan', { ownWorld: text, locked: true, free: true }); o.position.y = -3; }
    o.userData.ownWorld = seen = text; o.visible = false; app.revision++; saving = false; tell();
  }
  const lay = () => { own.road = layRoad(own.plan.points, own.plan.loop); };
  function take(text) { own.plan = cleanPlan(text); own.hills = readHills(own.plan.hills); lay(); }
  async function open(mood = null) {
    if (mood && Object.hasOwn(SKIES, mood)) own.plan.mood = mood;
    if (!carrier()) save(false);
    weather.pick = null; if (app.scapes.current !== 'own') await app.scapes.choose('own', true); else if (mood) map()?.relight(own.plan.mood);
    tell(); return !!map();
  }
  const settle = () => new Promise((r) => setTimeout(r, 30));
  async function build(message = 'Building your road') {          // the road, the city and the ground under them
    lay(); const m = map(); if (!m) return;
    await app.working(message, async () => { await settle(); m.reshape(); m.town.rebuild(); });
  }
  const again = () => { map()?.town?.rebuild(); };

  // Something else changed the plan: undo, a project that was opened, a friend.
  app.frameHooks.push(() => {
    if (saving || state.busy) return;
    const o = carrier(), text = o?.userData.ownWorld ?? '';
    if (o) o.visible = false;
    if (text === seen) return;
    const first = !seen; seen = text; take(text || EMPTY); if (!text) own.plan = cleanPlan(EMPTY);
    if (!text) { if (app.scapes.current === 'own') app.scapes.choose('studio', true); } else if (app.scapes.current !== 'own') app.scapes.choose('own', true); else { map()?.relight(own.plan.mood); if (!first || own.road) build('Updating your world'); }
    tell();
  });

  async function setSky(id) {
    if (!Object.hasOwn(MOODS, id)) return;
    if (app.scapes.current === 'own') { own.plan.mood = id; save(); map()?.relight(id); } else if (app.openMap) { weather.pick = id; if (!app.openMap.relight(id)) await app.scapes.again(); tell(); } else { own.plan.mood = id; await open(id); save(false); }
    app.toast(SKIES[id]?.name ?? id);
  }
  const choose = app.scapes.choose; app.scapes.choose = (id, force) => { if (id !== app.scapes.current) weather.pick = null; return choose(id, force); };

  /* ---- the white handles */
  const handles = new THREE.Group(), ball = new THREE.SphereGeometry(1, 24, 16), cone = new THREE.ConeGeometry(0.62, 1.3, 20), stem = new THREE.CylinderGeometry(0.09, 0.09, 1, 8).translate(0, 0.5, 0), white = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, toneMapped: false }), hot = white.clone(), line = white.clone(); hot.color.set(0xffb454); line.opacity = 0.75;
  handles.visible = false; handles.renderOrder = 40; scene.add(handles); app.overlays.push(handles); app.hiddenInPictures.push(() => [handles, ribbon]);
  const SEG = 420, ribbonAt = new Float32Array((SEG + 1) * 6), ribbonIdx = []; for (let i = 0; i < SEG; i++) ribbonIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const ribbonShape = new THREE.BufferGeometry(); ribbonShape.setAttribute('position', new THREE.BufferAttribute(ribbonAt, 3)); ribbonShape.setIndex(ribbonIdx);
  const ribbon = new THREE.Mesh(ribbonShape, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); ribbon.frustumCulled = false; ribbon.visible = false; ribbon.raycast = () => {}; ribbon.renderOrder = 39; scene.add(ribbon); app.overlays.push(ribbon);
  function drawRibbon() {
    const pts = own.plan.points; if (pts.length < 2) { ribbon.visible = false; return; }
    const c = new THREE.CatmullRomCurve3(pts.map((p) => V3(...p)), own.plan.loop && pts.length > 2, 'centripetal'), a = V3(), b = V3();
    for (let i = 0; i <= SEG; i++) { c.getPoint(i / SEG, a); c.getPoint(Math.min(1, (i + 0.5) / SEG), b).sub(a); if (i === SEG) { c.getPoint((i - 0.5) / SEG, b); b.sub(a).negate(); } const l = Math.hypot(b.x, b.z) || 1, rx = (-b.z / l) * 8, rz = (b.x / l) * 8; ribbonAt.set([a.x - rx, a.y + 0.25, a.z - rz, a.x + rx, a.y + 0.25, a.z + rz], i * 6); }
    ribbonShape.attributes.position.needsUpdate = true;
  }
  let picked = -1;
  function drawHandles() {
    const pts = own.plan.points;
    while (handles.children.length < pts.length) { const g = new THREE.Group(), s = new THREE.Mesh(ball, white), up = new THREE.Mesh(cone, white), pole = new THREE.Mesh(stem, line); up.position.y = 4.2; pole.scale.y = 3.6; g.add(s, up, pole); g.children.forEach((m) => { m.renderOrder = 41; m.raycast = () => {}; }); handles.add(g); }
    handles.children.forEach((g, i) => { g.visible = i < pts.length; if (!g.visible) return; g.position.set(pts[i][0], pts[i][1] + 0.4, pts[i][2]); g.children[0].material = g.children[1].material = i === picked ? hot : white; });
  }
  const eye = V3(), at2 = V3(), active = () => state.tool === 'road' && !app.walking && !!map();
  app.frameHooks.push(() => {
    const on = active(); handles.visible = on; if (!on) { if (!dragging) ribbon.visible = false; cursor.visible = brushing() && cursor.visible; return; }
    drawHandles(); for (const g of handles.children) if (g.visible) g.scale.setScalar(clamp(camera.position.distanceTo(g.position) * 0.0125, 0.35, 6));
  });
  const screen = (v) => { const r = renderer.domElement.getBoundingClientRect(); at2.copy(v).project(camera); return at2.z > 1 ? null : [r.left + (at2.x + 1) / 2 * r.width, r.top + (1 - at2.y) / 2 * r.height]; };
  function grabbed(e) {
    const reach = e.pointerType === 'touch' ? 34 : 20; let best = null, near = reach;
    own.plan.points.forEach((p, i) => { const g = handles.children[i]; if (!g) return; for (const [part, lift] of [['move', 0], ['lift', 4.2 * g.scale.x]]) { const s = screen(eye.copy(g.position).setY(g.position.y + lift)); if (!s) continue; const d = Math.hypot(s[0] - e.clientX, s[1] - e.clientY); if (d < near) { near = d; best = { i, part }; } } });
    return best;
  }
  // where the pointer meets hills, roads and roofs
  function meets(e, roofs = false) {
    app.aim(e); const { origin: o, direction: d } = raycaster.ray, m = map(); if (!m) return null; let t = 0.5;
    for (let n = 0; n < 900 && t < 1100; n++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, g = roofs ? Math.max(m.groundAt(x, z), m.town.topAt(x, z)) : m.terrainAt(x, z); if (Math.abs(x) > 540 || Math.abs(z) > 540) { t += 4; continue; }
      if (y <= g) return V3(x, g, z);
      t += roofs ? clamp((y - g) * 0.3, 0.35, 5) : Math.max(0.3, (y - g) * 0.5);
    }
    return null;
  }
  const flat = new THREE.Plane(), hit = V3();
  let dragging = false, tap = null;
  app.pointerTools.road = {
    hint: () => (own.plan.points.length ? 'Drag a white ball to bend the road, or its arrow to lift it into a bridge. Click the ground to add a point.' : 'Click the ground to place the first points of your road.'),
    down(e) {
      if (!map()) { open(); return null; }
      const g = grabbed(e); if (!g) { tap = { x: e.clientX, y: e.clientY, t: performance.now() }; return null; }
      const p = own.plan.points[g.i], y0 = p[1], py = e.clientY, k = camera.position.distanceTo(V3(...p)) * 0.0016; picked = g.i; dragging = true; app.pushUndo(); drawRibbon(); ribbon.visible = true;
      return {
        type: 'custom',
        move(q) { if (g.part === 'lift') p[1] = Math.round(clamp(y0 + (py - q.clientY) * k, -2, 45) * 10) / 10; else { app.aim(q); flat.set(new THREE.Vector3(0, 1, 0), -p[1]); if (raycaster.ray.intersectPlane(flat, hit)) { p[0] = Math.round(clamp(hit.x, -EDGE, EDGE) * 10) / 10; p[2] = Math.round(clamp(hit.z, -EDGE, EDGE) * 10) / 10; } } drawRibbon(); },
        up() { dragging = false; save(false); build().then(() => { ribbon.visible = false; }); },
      };
    },
  };
  window.addEventListener('pointerup', (e) => {
    const t = tap; tap = null; if (!t || !active() || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 6 || performance.now() - t.t > 450) return;
    const p = meets(e); if (p) addPoint([p.x, Math.max(0, p.y), p.z]);
  });
  function addPoint(p = null) {
    const pts = own.plan.points; if (pts.length >= MOST) { app.toast(`A road can have ${MOST} points.`); return; }
    if (!p) {                                                     // the button: carry on the way the road was going
      if (pts.length < 2) p = pts.length ? [pts[0][0] + 70, 0, pts[0][2]] : [-60, 0, 50];
      else { const a = pts.at(-2), b = pts.at(-1), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; let x = b[0] + ((b[0] - a[0]) / l) * 75, z = b[2] + ((b[2] - a[2]) / l) * 75; if (Math.abs(x) > EDGE || Math.abs(z) > EDGE) { x = b[0] - ((b[2] - a[2]) / l) * 75; z = b[2] + ((b[0] - a[0]) / l) * 75; } p = [x, b[1], z]; }
    }
    p = [clamp(p[0], -EDGE, EDGE), clamp(p[1], -2, 45), clamp(p[2], -EDGE, EDGE)].map((v) => Math.round(v * 10) / 10);
    const near = own.road?.near(p[0], p[2]);
    app.pushUndo();
    if (near && near.d < 30 && pts.length > 1) {                  // on the road: a new handle between the two it lies between
      const c = own.road.curve, n = own.plan.loop ? pts.length : pts.length - 1; let best = 1, d0 = 1e9; for (let i = 0; i < n; i++) for (let k = 1; k < 8; k++) { c.getPoint((i + k / 8) / n, hit); const d = Math.hypot(hit.x - p[0], hit.z - p[2]); if (d < d0) { d0 = d; best = i + 1; } }
      pts.splice(best, 0, p); picked = best;
    } else if (pts.length > 1 && !own.plan.loop && Math.hypot(pts[0][0] - p[0], pts[0][2] - p[2]) < Math.hypot(pts.at(-1)[0] - p[0], pts.at(-1)[2] - p[2])) { pts.unshift(p); picked = 0; } else { pts.push(p); picked = pts.length - 1; }
    save(false); build();
  }
  function removePoint() { const pts = own.plan.points; if (!pts.length) return; app.pushUndo(); pts.splice(picked >= 0 && picked < pts.length ? picked : pts.length - 1, 1); picked = -1; save(false); build(); }
  async function drawRoad(kind = 'winding') {                     // the big button: a first road with handles to pull at
    await open(); if (!map()) return; if (own.plan.points.length < 2) { app.pushUndo(); own.plan.points = ROADS[kind].map((p) => [...p]); own.plan.loop = kind === 'loop'; save(false); await build('Building your highway and city'); view([-120, 95, 210], [10, 6, 10]); }
    app.setTool('road'); app.toast('Drag the white balls to bend the road. The city moves along with it.');
  }
  function set(key, value, rebuild = true) { own.plan[key] = value; save(); if (rebuild) { if (key === 'density' || key === 'loop') build('Growing the city'); else again(); } }
  function clearRoad() { app.pushUndo(); own.plan.points = []; save(false); build('Taking the road away'); }
  function view(p, t) { camera.position.set(...p); app.controls.target.set(...t); app.controls.update(); }

  /* ---- quick brushes */
  const BRUSHES = {
    raise: { name: 'Raise Hills', hint: 'Hold and drag to raise the ground. Shift lowers it.', paint: true }, smooth: { name: 'Smooth', hint: 'Hold and drag to calm the ground down.', paint: true },
    trees: { name: 'Trees', hint: 'Drag to plant leafy trees.', paint: true }, pines: { name: 'Pines', hint: 'Drag to plant pine trees.', paint: true }, clear: { name: 'Clear Plants', hint: 'Drag to take planted trees away.', paint: true },
    crowd: { name: 'AI Crowd', hint: 'Click a spot: six people who chat, look about and stroll.' }, ramp: { name: 'Ramp', hint: 'Click where the ramp goes. It faces the way you are looking.' }, zip: { name: 'Zipline', hint: 'Click where it starts, then where it ends. Roofs work too.' }, car: { name: 'Car', hint: 'Click to park a car. Press F next to it while playing.' },
  };
  const set_ = { brush: 'raise', size: 26, power: 0.5 }, brushing = () => state.tool === 'worldbrush' && !app.walking && !!map();
  const N = 72, ringAt = new Float32Array((N + 1) * 3), cursor = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ringAt, 3)), new THREE.LineBasicMaterial({ color: 0xffb454, transparent: true, depthTest: false, toneMapped: false })); cursor.frustumCulled = false; cursor.visible = false; cursor.raycast = () => {}; cursor.renderOrder = 38; scene.add(cursor); app.overlays.push(cursor); app.hiddenInPictures.push(() => [cursor]);
  function drawCursor(p) { cursor.visible = !!p && brushing(); if (!cursor.visible) return; const m = map(), r = BRUSHES[set_.brush].paint ? set_.size : 2.5; for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; ringAt.set([x, m.terrainAt(x, z) + 0.3, z], i * 3); } cursor.geometry.attributes.position.needsUpdate = true; }
  let lastMove = 0; window.addEventListener('pointermove', (e) => { if (!brushing()) { cursor.visible = false; return; } const now = performance.now(); if (now - lastMove < 30 || (e.target !== renderer.domElement && app.gestureType?.() !== 'custom')) return; lastMove = now; drawCursor(meets(e)); });
  let ghost = null; function sprout(list, kind) {                 // plants you are painting show at once; they take root when you let go
    const kit = map().kit; if (!ghost) { ghost = new THREE.InstancedMesh(kind ? kit.pine(1, true) : kit.broadleaf(1, true), kit.leafy, 500); ghost.frustumCulled = false; ghost.count = 0; ghost.raycast = () => {}; scene.add(ghost); }
    const m = new THREE.Matrix4(); while (ghost.count < Math.min(500, list.length)) { const [x, z, k] = list[ghost.count]; ghost.setMatrixAt(ghost.count++, m.makeScale(k, k, k).setPosition(x, map().terrainAt(x, z), z)); } ghost.instanceMatrix.needsUpdate = true;
  }
  const noGhost = () => { if (!ghost) return; scene.remove(ghost); ghost.geometry.dispose(); ghost.dispose(); ghost = null; };
  let first = null;
  app.pointerTools.worldbrush = {
    hint: () => BRUSHES[set_.brush].hint,
    down(e) {
      const m = map(); if (!m) { open(); return null; }
      const mode = set_.brush, p = meets(e, !BRUSHES[mode].paint); if (!p) return null;
      if (!BRUSHES[mode].paint) return { type: 'custom', move() {}, up(q, cancelled) { if (!cancelled) stamp(mode, p); } };
      let at = p, done = false, before = performance.now(); const lower = e.shiftKey, fresh = []; app.pushUndo();
      const work = () => {
        if (done || !map()) return; const now = performance.now(), dt = Math.min(0.05, (now - before) / 1000), r = set_.size; before = now;
        if (mode === 'raise' || mode === 'smooth') {
          const lo = (v) => clamp(Math.floor((v - r) / CELL + (SIDE - 1) / 2), 1, SIDE - 2), hi = (v) => clamp(Math.ceil((v + r) / CELL + (SIDE - 1) / 2), 1, SIDE - 2), h = own.hills;
          for (let j = lo(at.z); j <= hi(at.z); j++) for (let i = lo(at.x); i <= hi(at.x); i++) { const d = Math.hypot((i - (SIDE - 1) / 2) * CELL - at.x, (j - (SIDE - 1) / 2) * CELL - at.z) / r; if (d >= 1) continue; const k = j * SIDE + i, soft = (1 - d * d) ** 2 * dt * set_.power; h[k] = mode === 'smooth' ? lerp(h[k], (h[k - 1] + h[k + 1] + h[k - SIDE] + h[k + SIDE]) / 4, Math.min(1, soft * 14)) : clamp(h[k] + soft * 34 * (lower ? -1 : 1), -12, HIGH); }
          m.reshape(at.x - r - 14, at.z - r - 14, at.x + r + 14, at.z + r + 14);
        } else if (mode === 'clear') { const list = own.plan.plants; for (let i = list.length - 1; i >= 0; i--) if (Math.hypot(list[i][0] - at.x, list[i][1] - at.z) < r) list.splice(i, 1); } else for (let n = 0; n < 1 + set_.power * 3 && own.plan.plants.length < 1500; n++) {
          const a = Math.random() * 7, d = r * Math.sqrt(Math.random()), x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d, all = own.plan.plants; if (all.some((q) => Math.hypot(q[0] - x, q[1] - z) < 3.4) || (own.road?.near(x, z)?.d ?? 99) < WALK + 1) continue;
          const q = [Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round((0.6 + Math.random() * 0.75) * 100) / 100, mode === 'pines' ? 1 : 0]; all.push(q); fresh.push(q); sprout(fresh, q[3]);
        }
        drawCursor(at); requestAnimationFrame(work);
      };
      requestAnimationFrame(work);
      return { type: 'custom', move(q) { const n = meets(q); if (n) at = n; }, up() { done = true; own.plan.hills = writeHills(own.hills); save(false); noGhost(); again(); } };
    },
  };
  function stamp(mode, p) {
    const m = map(), yaw = Math.atan2(p.x - camera.position.x, p.z - camera.position.z), r1 = (v) => Math.round(v * 10) / 10;
    if (mode === 'crowd') { const list = []; for (let i = 0; i < 6; i++) { const a = i * 1.05 + Math.random() * 0.4, d = 1.1 + Math.random() * 2.6; list.push([r1(p.x + Math.cos(a) * d), r1(p.z + Math.sin(a) * d)]); } if (own.plan.crowd.length + 6 > 80) { app.toast('That is as many people as fit here.'); return; } own.plan.crowd.push(...list); save(); again(); app.toast('Six people are here now. Press E next to one while playing to talk.'); return; }
    if (mode === 'ramp') { own.plan.ramps.push([r1(p.x), r1(p.z), Math.round(yaw * 100) / 100]); save(); again(); app.toast('Run up it, or drive over it and fly.'); return; }
    if (mode === 'car') { own.plan.cars.push([r1(p.x), r1(p.z), Math.round((yaw - Math.PI / 2) * 100) / 100, own.plan.cars.length % 5]); save(); again(); app.toast('Parked. Press F next to it while playing.'); return; }
    if (mode === 'zip') {
      if (!first) { first = p; app.toast('Now click where the zipline ends.'); return; }
      const a = first, b = p; first = null; if (a.distanceTo(b) < 8) { app.toast('Put the two ends further apart.'); return; }
      own.plan.zips.push([r1(a.x), r1(a.y + 2.8), r1(a.z), r1(b.x), r1(b.y + 2.8), r1(b.z)]); save(); again(); app.toast('Zipline ready. Press E next to a post while playing.');
    }
  }

  const useful = {
    own, plan, SKIES, BRUSHES, brush: set_, listen: (f) => listeners.add(f), open, setSky, get sky() { return app.scapes.current === 'own' ? own.plan.mood : weather.pick ?? app.openMap?.mood?.name ?? null; },
    drawRoad, addPoint: () => (map() ? addPoint() : drawRoad()), removePoint, clearRoad, set, build, again, view,
    // a whole world at once (starter-worlds.js); shape(x, z) gives the height of its hills
    async load({ shape = null, ...next }) { app.pushUndo(); take(JSON.stringify({ ...EMPTY, ...next })); if (shape) { for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) own.hills[j * SIDE + i] = clamp(shape((i - (SIDE - 1) / 2) * CELL, (j - (SIDE - 1) / 2) * CELL), -20, HIGH); own.plan.hills = writeHills(own.hills); } save(false); if (app.scapes.current === 'own') await app.scapes.again(); else await app.scapes.choose('own', true); tell(); return !!map(); },
    pickBrush(id) { first = null; set_.brush = id; if (!map()) open(); app.setTool('worldbrush'); tell(); },
    get on() { return !!map(); }, get map() { return map(); },
  };
  app.ownWorld = useful;
  app.commands?.push({ name: 'World: draw a highway and city', run: () => drawRoad() }, ...Object.entries(SKIES).map(([k, s]) => ({ name: `Sky: ${s.name}`, run: () => setSky(k) })), ...Object.entries(BRUSHES).map(([k, b]) => ({ name: `World brush: ${b.name}`, run: () => useful.pickBrush(k) })));
}
