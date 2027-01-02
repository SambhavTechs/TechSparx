// The World tool: everything that turns a scene into a place to play.
//
//   Ground brush     a round brush that raises, lowers and flattens hills, and paints grass, dirt, stone, sand or water.
//                    The ground is one ordinary saved shape; walking, people and liquid all follow its hills.
//   Player Spawn     where you start when you press P.
//   Jump / Boost     pads that throw you up or push you forward.
//   Training target  a figure with a health bar. Hits knock it back; at zero it falls as a real ragdoll, then gets up again.
//   Movie Intro      two saved camera angles. Play starts with a smooth flight from the first to the second.
//   Enter Interior   key V: walk inside the building you picked (or the nearest one).

import * as THREE from 'three';
import { BODY, rigOf } from './people.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0), DOWN = V3(0, -1, 0);

/* =============================================================== ground */

const CELLS = 96, SIZE = 48, STEP = SIZE / CELLS, SIDE = CELLS + 1, FLAT = -0.06, TOP = 9;
export const PAINTS = {
  grass: { label: 'Grass', color: '#5f7d35' }, dirt: { label: 'Dirt', color: '#7a5636' }, stone: { label: 'Stone', color: '#85837e' }, sand: { label: 'Sand', color: '#d2b47c' }, water: { label: 'Water', color: '#1c5f86' },
};
const KINDS = Object.keys(PAINTS), LINEAR = KINDS.map((k) => new THREE.Color(PAINTS[k].color));
const noise = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

// Every grid square is two triangles in a fixed order, so heights and paint can be read back from the saved shape itself.
const CORNERS = [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]];
class Land {
  constructor() { this.h = new Float32Array(SIDE * SIDE); this.k = new Uint8Array(SIDE * SIDE); }      // k: 0 untouched, else paint + 1
  static read(o) {
    const land = new Land(), p = o.geometry.attributes.position, c = o.geometry.attributes.color, t = new THREE.Color();
    for (let j = 0, v = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) for (const [a, b] of CORNERS) {
      const at = (j + b) * SIDE + i + a, y = p.getY(v) - 0.012;
      if (y > FLAT + 0.02) {
        land.h[at] = Math.max(0, y); t.fromBufferAttribute(c, v);
        let best = 0, near = 9; LINEAR.forEach((l, n) => { const d = Math.abs(l.r - t.r) + Math.abs(l.g - t.g) + Math.abs(l.b - t.b); if (d < near) { near = d; best = n; } });
        land.k[at] = best + 1;
      }
      v++;
    }
    return land;
  }
  y(at) { return this.k[at] ? this.h[at] + 0.012 : FLAT; }
  write(g) {
    const p = g.attributes.position.array, c = g.attributes.color.array, n = g.attributes.normal.array;
    for (let j = 0, v = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) for (const [a, b] of CORNERS) {
      const x = i + a, z = j + b, at = z * SIDE + x, L = this.y(z * SIDE + Math.max(0, x - 1)), Rr = this.y(z * SIDE + Math.min(CELLS, x + 1)), U = this.y(Math.max(0, z - 1) * SIDE + x), D = this.y(Math.min(CELLS, z + 1) * SIDE + x);
      p[v] = x * STEP - SIZE / 2; p[v + 1] = this.y(at); p[v + 2] = z * STEP - SIZE / 2;
      const nx = (L - Rr) / (2 * STEP), nz = (U - D) / (2 * STEP), l = Math.hypot(nx, 1, nz);
      n[v] = nx / l; n[v + 1] = 1 / l; n[v + 2] = nz / l;
      const q = LINEAR[(this.k[at] || 1) - 1]; c[v] = q.r; c[v + 1] = q.g; c[v + 2] = q.b;
      v += 3;
    }
    for (const k of ['position', 'color', 'normal']) g.attributes[k].needsUpdate = true;
    g.computeBoundingBox(); g.computeBoundingSphere();
  }
  shape() { const g = new THREE.BufferGeometry(); for (const k of ['position', 'color', 'normal']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(CELLS * CELLS * 18), 3)); this.write(g); return g; }
  at(x, z) {
    const u = (x + SIZE / 2) / STEP, v = (z + SIZE / 2) / STEP;
    if (u < 0 || v < 0 || u >= CELLS || v >= CELLS) return 0;
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, a = j * SIDE + i, A = this.y(a), B = this.y(a + 1), C = this.y(a + SIDE), D = this.y(a + SIDE + 1);
    return Math.max(0, f + g < 1 ? A + (B - A) * f + (C - A) * g : D + (C - D) * (1 - f) + (B - D) * (1 - g));
  }
}

export function initPlayKit(app) {
  const { $, state, world, scene, camera, controls, renderer, raycaster } = app;
  const landOf = () => world.children.find((o) => o.userData.ground);
  let land = null, from = null;                                     // the heights, and the geometry they were read from
  const fresh = () => { const o = landOf(); if (!o) { land = from = null; return null; } if (from !== o.geometry) { from = o.geometry; land = Land.read(o); } return land; };
  app.terrain = { heightAt: (x, z) => fresh()?.at(x, z) ?? 0 };

  const clock = { uTime: { value: 0 } };
  function dress(o) {                                               // grass, stone and water get their own grain and shine on top of the usual material
    const m = o.material;
    if (m.userData.land) return;
    m.userData.land = true;
    if (app.effects) { app.effects.land(m, clock.uTime); return; }
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      before?.call(m, s, r);
      s.uniforms.uTime = clock.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vLand; uniform float uTime; float landWet = 0.0;
        float lh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ln(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lh(i), lh(i + vec2(1, 0)), f.x), mix(lh(i + vec2(0, 1)), lh(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 k = diffuseColor.rgb; landWet = smoothstep(1.4, 3.0, k.b / max(k.r, 0.004));
          float a = ln(vLand.xz * 1.3), b = ln(vLand.xz * 9.0), c = ln(vLand.xz * 41.0);
          diffuseColor.rgb = mix(k * (0.62 + 0.32 * a + 0.28 * b + 0.3 * c), k * (0.75 + 0.25 * a), landWet); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.93, 0.05, landWet);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 w = vec2(ln(vLand.xz * 3.0 + uTime * 0.5) - ln(vLand.xz * 3.0 + vec2(0.35, 0.0) + uTime * 0.5), ln(vLand.zx * 3.0 - uTime * 0.4) - ln(vLand.zx * 3.0 + vec2(0.35, 0.0) - uTime * 0.4));
          vec2 d = vec2(ln(vLand.xz * 22.0) - ln(vLand.xz * 22.0 + vec2(0.3, 0.0)), ln(vLand.xz * 22.0) - ln(vLand.xz * 22.0 + vec2(0.0, 0.3)));
          vec2 q = mix(d * 0.55, w * 0.22, landWet); normal = normalize(normal + (viewMatrix * vec4(q.x, 0.0, q.y, 0.0)).xyz); }`);
    };
    const key = m.customProgramCacheKey?.bind(m);
    m.customProgramCacheKey = () => `${key?.() ?? ''}|land`;
    m.needsUpdate = true;
  }

  // the brush: a ring that lies on the ground, with a soft fill
  const N = 72, ringAt = new Float32Array((N + 1) * 3), ring = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ringAt, 3)), new THREE.LineBasicMaterial({ color: 0x40e0ff, transparent: true, depthTest: false }));
  const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.12, depthWrite: false, depthTest: false }));
  const brush = new THREE.Group(); brush.add(ring, fill); brush.visible = false; ring.frustumCulled = fill.frustumCulled = false; ring.renderOrder = fill.renderOrder = 20;
  scene.add(brush); app.overlays.push(brush); app.hiddenInPictures.push(() => [brush]);

  const set = { mode: 'raise', paint: 'grass', size: 3, strength: 0.5, pad: 'jump', power: 6, foe: 'dummy', seconds: 5, intro: localStorage.getItem('techsparxIntro') !== 'off' };
  const spot = new THREE.Raycaster(), mouse = new THREE.Vector2();
  function groundPoint(event) {                                     // where the pointer meets the ground: hills first, then the flat floor
    const r = renderer.domElement.getBoundingClientRect();
    spot.setFromCamera(mouse.set((event.clientX - r.left) / r.width * 2 - 1, 1 - (event.clientY - r.top) / r.height * 2), camera);
    const o = landOf(), hit = o && spot.intersectObject(o, false)[0];
    if (hit && hit.point.y > 0) return hit.point;
    const p = spot.ray.intersectPlane(new THREE.Plane(UP, 0), V3());
    return p && p.distanceTo(camera.position) < 90 ? p : null;
  }
  const active = () => state.tool === 'ground' && !app.walking && !state.presenting;
  let last = null;
  function drawBrush(p) {
    last = p;
    brush.visible = active() && !!p && ['raise', 'lower', 'flatten', 'paint'].includes(set.mode);
    if (!brush.visible) return;
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, x = p.x + Math.cos(a) * set.size, z = p.z + Math.sin(a) * set.size; ringAt[i * 3] = x; ringAt[i * 3 + 1] = app.terrain.heightAt(x, z) + 0.04; ringAt[i * 3 + 2] = z; }
    ring.geometry.attributes.position.needsUpdate = true;
    fill.visible = app.terrain.heightAt(p.x, p.z) < 0.15;             // a flat disc only makes sense on flat ground
    fill.position.set(p.x, app.terrain.heightAt(p.x, p.z) + 0.03, p.z); fill.scale.setScalar(set.size);
    const c = set.mode === 'paint' ? PAINTS[set.paint].color : set.mode === 'lower' ? '#ff9f5a' : '#40e0ff'; ring.material.color.set(c); fill.material.color.set(c);
  }
  window.addEventListener('pointermove', (e) => { if (active() && (e.target === renderer.domElement || app.gestureType() === 'custom')) drawBrush(groundPoint(e)); else brush.visible = false; });

  function stroke(event) {
    const p = groundPoint(event);
    if (!p) return null;
    let o = landOf();
    app.pushUndo();
    if (!o) {
      o = app.addObject(new Land().shape(), 'Ground', { ground: true, locked: true, free: true });
      o.position.set(0, 0, 0); o.updateMatrixWorld(true);
    } else { const g = o.geometry.clone(); app.replaceGeometry(o, g); }      // earlier Undo steps keep the old one
    fresh();
    const mode = event.shiftKey && set.mode === 'raise' ? 'lower' : set.mode, level = app.terrain.heightAt(p.x, p.z);
    let at = p, done = false, before = performance.now();
    const work = () => {
      if (done) return;
      const now = performance.now(), dt = Math.min(0.05, (now - before) / 1000); before = now;
      const r = set.size, lo = (v) => Math.max(0, Math.floor((v - r + SIZE / 2) / STEP)), hi = (v) => Math.min(CELLS, Math.ceil((v + r + SIZE / 2) / STEP));
      for (let j = lo(at.z); j <= hi(at.z); j++) for (let i = lo(at.x); i <= hi(at.x); i++) {
        const x = i * STEP - SIZE / 2, z = j * STEP - SIZE / 2, d = Math.hypot(x - at.x, z - at.z) / r, k = j * SIDE + i;
        if (d >= 1) continue;
        const soft = (1 - d * d) ** 2, power = set.strength * soft * dt;
        if (mode === 'paint') { if (d < 0.92 + 0.16 * (noise(i, j) - 0.5)) land.k[k] = KINDS.indexOf(set.paint) + 1; continue; }
        if (!land.k[k] && (mode === 'lower' || (mode === 'flatten' && level < 0.01))) continue;
        if (!land.k[k]) land.k[k] = 1;
        land.h[k] = clamp(mode === 'raise' ? land.h[k] + power * 7 : mode === 'lower' ? land.h[k] - power * 7 : lerp(land.h[k], level, 1 - Math.exp(-power * 16)), 0, TOP);
      }
      land.write(o.geometry);
      drawBrush(at);
      requestAnimationFrame(work);
    };
    requestAnimationFrame(work);
    return { type: 'custom', move(e) { const q = groundPoint(e); if (q) at = q; }, up() { done = true; app.revision++; } };
  }

  /* ================================================================ pads */

  const merge = (list) => {                                         // simple parts with one colour each, as one shape
    const pos = [], nor = [], col = [], c = new THREE.Color();
    for (const [g, color] of list) { const q = g.index ? g.toNonIndexed() : g, k = c.set(color); pos.push(...q.attributes.position.array); nor.push(...q.attributes.normal.array); for (let i = 0; i < q.attributes.position.count; i++) col.push(k.r, k.g, k.b); }
    const out = new THREE.BufferGeometry();
    [['position', pos], ['normal', nor], ['color', col]].forEach(([k, a]) => out.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)));
    return out;
  };
  const arrow = (z, y, color) => { const s = new THREE.Shape(); s.moveTo(0, 0.34); s.lineTo(0.34, 0); s.lineTo(0.34, -0.17); s.lineTo(0, 0.17); s.lineTo(-0.34, -0.17); s.lineTo(-0.34, 0); return [new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y, z), color]; };
  const cyl = (a, b, h, y, n = 48) => new THREE.CylinderGeometry(a, b, h, n).translate(0, y, 0), torus = (r, t, y) => new THREE.TorusGeometry(r, t, 10, 56).rotateX(Math.PI / 2).translate(0, y, 0);
  const PADS = {
    spawn: () => merge([[cyl(0.86, 0.94, 0.07, 0.035), '#23272e'], [torus(0.8, 0.028, 0.075), '#40e0ff'], [torus(0.46, 0.016, 0.075), '#40e0ff'], [cyl(0.3, 0.3, 0.02, 0.078), '#40e0ff'], arrow(0.62, 0.1, '#eafcff')]),
    jump: () => merge([[cyl(0.8, 0.9, 0.08, 0.04), '#24262b'], [torus(0.74, 0.036, 0.09), '#ffb23e'], [torus(0.5, 0.03, 0.12), '#ff7a2e'], [torus(0.26, 0.026, 0.15), '#ffd76a'], [cyl(0.18, 0.18, 0.03, 0.15), '#fff0c4']]),
    boost: () => merge([[new THREE.BoxGeometry(1.5, 0.07, 2.2).translate(0, 0.035, 0), '#24262b'], [new THREE.BoxGeometry(0.05, 0.05, 2.2).translate(0.72, 0.08, 0), '#40ff9f'], [new THREE.BoxGeometry(0.05, 0.05, 2.2).translate(-0.72, 0.08, 0), '#40ff9f'], arrow(0.72, 0.1, '#40ff9f'), arrow(0.1, 0.1, '#40ff9f'), arrow(-0.52, 0.1, '#40ff9f')]),
  };
  const LABEL = { spawn: 'Player Spawn Pad', jump: 'Jump Pad', boost: 'Boost Pad' };
  function put(o, p) { o.geometry.computeBoundingBox(); o.position.set(p.x, app.terrain.heightAt(p.x, p.z) - o.geometry.boundingBox.min.y * o.scale.y + 0.004, p.z); o.updateMatrixWorld(true); }
  function addPad(type, p) {
    app.pushUndo();
    if (type === 'spawn') for (const o of world.children.filter((x) => x.userData.play?.type === 'spawn')) app.removeObject(o);      // one start only
    const o = app.addObject(PADS[type](), LABEL[type], { play: { type, power: set.power }, free: true, pbr: { preset: '', metalness: 0.1, roughness: 0.4, transmission: 0, clearcoat: 0.6, emission: 0.35, wear: 0, wet: 0 } });
    const yaw = Math.atan2(p.x - camera.position.x, p.z - camera.position.z);
    app.setRotation(o, new THREE.Quaternion().setFromAxisAngle(UP, Math.round(yaw / (Math.PI / 4)) * Math.PI / 4));
    put(o, p); app.revision++;
    app.toast(type === 'spawn' ? 'You will start here when you press P. The arrow shows which way you face.' : type === 'jump' ? 'Step on it while playing (P) to fly up.' : 'Step on it while playing (P) to be pushed the way the arrows point.');
    return o;
  }

  app.dropHooks.push((o) => {                                       // things let go over a hill stand on it
    if (!o || o.userData.ground || o.userData.supportId) return;
    const h = app.terrain.heightAt(o.position.x, o.position.z), low = app.worldBox(o).min.y;
    if (h > 0.02 && low < h) { o.position.y += h - low; o.updateMatrixWorld(true); }
  });

  /* ============================================================= targets */

  const LOOK = { dummy: { kind: 'max' }, enemy: { kind: 'leo' } };
  function addTarget(p) {
    const human = window.TechSparxHumans, person = { ...human.newcomer('adult'), ...LOOK[set.foe], pose: 'stand' };
    person.persona = { ...person.persona, name: set.foe === 'enemy' ? 'Enemy' : 'Training Dummy' };
    app.working('Making a target', () => {
      import('./people.js').then(({ makePerson }) => {
        const o = app.addObject((app.pushUndo(), makePerson(person)), set.foe === 'enemy' ? 'Enemy Target' : 'Training Dummy', { person, target: { max: 100, kind: set.foe }, free: true });
        app.setRotation(o, new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(camera.position.x - p.x, camera.position.z - p.z)));
        put(o, p); app.revision++;
        app.toast('Press P to play, then hit it with 1, 2, 3 or a click.');
      });
    });
  }

  // Several dummies at once, facing someone (the Workshop's prompt). They share one shape, so it only has to be made once.
  function addDummies(spots, facing, makePerson) {
    const person = { ...window.TechSparxHumans.newcomer('adult'), ...LOOK.dummy, pose: 'stand' }, shape = makePerson(person), feet = app.worldBox(facing).min.y;
    const out = spots.map((p) => {
      const mine = { ...person, persona: { ...person.persona, name: 'Training Dummy' } }, o = app.addObject(shape.clone(), 'Training Dummy', { person: mine, target: { max: 100, kind: 'dummy', by: 'workshop' }, free: true });
      app.setRotation(o, new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(facing.position.x - p.x, facing.position.z - p.z)));
      put(o, p);
      const ground = app.openMap?.groundAt(p.x, p.z, feet + 0.5) ?? 0; if (ground > app.worldBox(o).min.y) { o.position.y += ground - app.worldBox(o).min.y; o.updateMatrixWorld(true); }      // open maps have their own ground
      return o;
    });
    shape.dispose(); app.revision++;
    return out;
  }

  const foes = new Map();                                           // object -> what is happening to it right now (never saved)
  const barTexture = () => { const c = document.createElement('canvas'); c.width = 256; c.height = 40; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return [c, t]; };
  function foe(o) {
    let f = foes.get(o);
    if (!f) {
      const [canvas, map] = barTexture(), bar = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false }));
      bar.scale.set(0.95, 0.148, 1); bar.renderOrder = 30; bar.raycast = () => {}; scene.add(bar); app.overlays.push(bar);
      foes.set(o, f = { hp: o.userData.target.max, shown: -1, bar, canvas, map, home: { p: o.position.clone(), q: o.quaternion.clone() }, v: V3(), flinch: 0, doll: null, down: 0, seen: 0 });
    }
    return f;
  }
  function drawBar(o, f) {
    const c = f.canvas.getContext('2d'), k = clamp(f.hp / o.userData.target.max, 0, 1);
    c.clearRect(0, 0, 256, 40);
    c.fillStyle = 'rgba(10,12,16,.82)'; c.beginPath(); c.roundRect(0, 6, 256, 28, 9); c.fill();
    c.fillStyle = k > 0.5 ? '#46e08a' : k > 0.22 ? '#ffbe3d' : '#ff5148'; if (k > 0) { c.beginPath(); c.roundRect(5, 11, 246 * k, 18, 6); c.fill(); }
    f.map.needsUpdate = true;
  }

  // The falling body: eleven joints held together by sticks of fixed length, pulled down by gravity.
  const JOINTS = ['hip', 'neck', 'head', 'shR', 'shL', 'elR', 'haR', 'elL', 'haL', 'hR', 'hL', 'knR', 'ftR', 'knL', 'ftL'];
  const unit = (d, side) => V3(d[0] * side, d[1], d[2]).normalize();
  function makeDoll(o, push) {
    const rig = rigOf(o.userData.person), k = app.currentSize(o).y / 1.8, feet = app.worldBox(o).min.y, at = {}, base = V3(o.position.x, feet, o.position.z), w = (p) => p.multiplyScalar(k).applyQuaternion(o.quaternion).add(base);
    at.hip = V3(0, BODY.hip.y, 0); at.neck = V3(0, BODY.neck.y, 0); at.head = V3(0, BODY.neck.y + 0.26, 0);
    for (const [S, s] of [['R', 1], ['L', -1]]) {
      at[`sh${S}`] = V3(s * 0.19, BODY.shoulderY, 0); at[`el${S}`] = at[`sh${S}`].clone().addScaledVector(unit(rig[`arm${S}`][0], s), BODY.arm[0]); at[`ha${S}`] = at[`el${S}`].clone().addScaledVector(unit(rig[`arm${S}`][1], s), BODY.arm[1]);
      at[`h${S}`] = V3(s * BODY.hipX, BODY.hip.y, 0); at[`kn${S}`] = at[`h${S}`].clone().addScaledVector(unit(rig[`leg${S}`][0], s), BODY.leg[0]); at[`ft${S}`] = at[`kn${S}`].clone().addScaledVector(unit(rig[`leg${S}`][1], s), BODY.leg[1]);
    }
    const now = {}, was = {}, r = {};
    for (const j of JOINTS) {
      now[j] = w(at[j]); const lift = smoothstep(now[j].y - feet, 0.4 * k, 1.7 * k);
      was[j] = now[j].clone().addScaledVector(push, -(0.35 + 0.75 * lift) / 60).add(V3((Math.random() - 0.5) * 0.012, 0, (Math.random() - 0.5) * 0.012));
      r[j] = (j === 'head' ? 0.12 : j === 'hip' || j === 'neck' ? 0.12 : j.startsWith('ft') ? 0.05 : 0.055) * k;
    }
    const sticks = [['hip', 'neck'], ['neck', 'head'], ['neck', 'shR'], ['neck', 'shL'], ['shR', 'shL'], ['hip', 'shR'], ['hip', 'shL'], ['hip', 'hR'], ['hip', 'hL'], ['hR', 'hL'], ['hR', 'shR'], ['hL', 'shL'], ['hR', 'shL'], ['hL', 'shR'], ['shR', 'elR'], ['elR', 'haR'], ['shL', 'elL'], ['elL', 'haL'], ['hR', 'knR'], ['knR', 'ftR'], ['hL', 'knL'], ['knL', 'ftL']].map(([a, b]) => [a, b, now[a].distanceTo(now[b]), 0]);
    // and limits, so nothing folds flat: [a, b, shortest distance]
    const limits = [['head', 'hip', 0.62], ['knR', 'knL', 0.1], ['ftR', 'hR', 0.36], ['ftL', 'hL', 0.36], ['haR', 'shR', 0.16], ['haL', 'shL', 0.16], ['knR', 'neck', 0.36], ['knL', 'neck', 0.36]].map(([a, b, d]) => [a, b, d * k, 1]);
    return { now, was, r, k, list: [...sticks, ...limits] };
  }
  const tA = V3(), tB = V3(), tC = V3();
  function stepDoll(o, f, dt, muscles = null) {
    const { now, was, r, k, list } = f.doll, n = Math.max(1, Math.round(dt * 120)), h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const j of JOINTS) { const p = now[j], q = was[j]; tA.copy(p).sub(q).multiplyScalar(0.995).clampLength(0, 0.12); q.copy(p); p.add(tA); p.y -= 9.8 * h * h; }
      muscles?.(f.doll, h);
      for (let it = 0; it < 5; it++) for (const [a, b, d, loose] of list) { tA.copy(now[b]).sub(now[a]); const l = tA.length() || 1e-5; if (loose && l >= d) continue; tA.multiplyScalar((l - d) / l / 2); now[a].add(tA); now[b].sub(tA); }
      for (const j of JOINTS) {
        const p = now[j], g = Math.max(app.living?.groundAt(p.x, p.z, p.y, 0.3) ?? 0, app.openMap ? app.openMap.groundAt(p.x, p.z, p.y + 0.3) : 0) + r[j];
        if (p.y < g) { p.y = g; was[j].x = lerp(was[j].x, p.x, 0.18); was[j].z = lerp(was[j].z, p.z, 0.18); if (was[j].y > g) was[j].y = g; }
        if (s === 0) { tB.copy(p); if (app.living?.collide(tB, p.y - 0.45, r[j], 0.6, o)) { p.x = tB.x; p.z = tB.z; } if (app.openMap?.collide(tB.copy(p), p.y - 0.3, r[j], 0.5)) { p.x = tB.x; p.z = tB.z; } }
      }
    }
    // turn the joints back into a pose: how the trunk lies, then every limb seen from it
    const up = tA.copy(now.neck).sub(now.hip).normalize(), right = tB.copy(now.shR).sub(now.shL).add(tC.copy(now.hR).sub(now.hL)), ahead = tC.copy(right).cross(up).normalize();
    right.copy(up).cross(ahead).normalize();
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, ahead)), inv = turn.clone().invert(), dir = (a, b, s) => { const d = now[b].clone().sub(now[a]).applyQuaternion(inv).normalize(); return [d.x * s, d.y, d.z]; };
    const nod = now.head.clone().sub(now.neck).applyQuaternion(inv).normalize();
    f.rig = { armR: [dir('shR', 'elR', 1), dir('elR', 'haR', 1)], armL: [dir('shL', 'elL', -1), dir('elL', 'haL', -1)], legR: [dir('hR', 'knR', 1), dir('knR', 'ftR', 1)], legL: [dir('hL', 'knL', -1), dir('knL', 'ftL', -1)], spine: [0, 0, 0], head: [clamp(Math.atan2(nod.z, nod.y), -0.8, 0.8), 0] };
    // the figure's own middle is not its hips: move it so the hips land on the hip joint
    const mid = (f.high ??= (f.home.p.y - f.base) / k - BODY.hip.y) * k;
    o.quaternion.copy(turn); o.position.copy(now.hip).add(V3(0, mid, 0).applyQuaternion(turn)); o.updateMatrixWorld(true);
  }

  const GUARD = { armR: [[0.3, -0.8, 0.45], [-0.45, 0.72, 0.6]], armL: [[0.3, -0.8, 0.5], [-0.35, 0.75, 0.65]], legR: [[0.16, -1, 0.1], [0.05, -1, -0.12]], legL: [[0.16, -1, 0.32], [0.05, -1, -0.05]], spine: [0.08, 0, 0], head: [0.05, 0] };
  const flinch = (base, k, side) => ({ ...base, spine: [base.spine[0] - 0.42 * k, 0.5 * k * side, 0.12 * k * side], head: [base.head[0] - 0.45 * k, 0.3 * k * side], armR: [[0.3 + 0.4 * k, -0.8, 0.3], base.armR[1]], armL: [[0.3 + 0.4 * k, -0.8, 0.3], base.armL[1]] });
  // A blow somewhere: everything breakable within reach feels it. Used by every attack (workshop-lab.js).
  function hit(at, reach, damage, push, seen = null) {
    let n = 0;
    for (const o of world.children) {
      if (!o.userData.target || !o.visible || o === app.possessed || seen?.has(o)) continue;
      const f = foe(o);
      if (f.doll) { for (const j of JOINTS) if (f.doll.now[j].distanceTo(at) < reach) f.doll.was[j].addScaledVector(push, -0.4 / 60); continue; }
      const tall = app.currentSize(o).y, low = app.worldBox(o).min.y, y = clamp(at.y, low, low + tall);
      if (Math.hypot(o.position.x - at.x, y - at.y, o.position.z - at.z) > reach + 0.25) continue;
      f.hp -= damage; f.seen = 6; f.flinch = 1; f.side = Math.random() < 0.5 ? -1 : 1; n++; seen?.add(o);
      if (f.hp <= 0) { f.hp = 0; f.home = { p: o.position.clone(), q: o.quaternion.clone() }; f.base = low; f.high = undefined; f.doll = makeDoll(o, push.clone().multiplyScalar(1.1).add(V3(0, 1.6, 0))); f.down = 4.2; } else f.v.addScaledVector(push, 0.55).setY(0);
    }
    return n;
  }
  const heal = (o, f) => { f.hp = o.userData.target.max; f.doll = null; f.v.set(0, 0, 0); f.flinch = 0; o.position.copy(f.home.p); o.quaternion.copy(f.home.q); o.updateMatrixWorld(true); app.sit.drives.delete(o); };
  app.combat = { hit, foes, reset() { for (const [o, f] of foes) if (o.parent === world && f.start) { f.home = f.start; heal(o, f); } } };

  /* ======================================================== movie camera */

  const shotShape = () => merge([[new THREE.BoxGeometry(0.34, 0.24, 0.42), '#2a2d33'], [new THREE.CylinderGeometry(0.1, 0.12, 0.2, 24).rotateX(Math.PI / 2).translate(0, 0, -0.3), '#15171b'], [new THREE.CylinderGeometry(0.1, 0.1, 0.05, 24).rotateZ(Math.PI / 2).translate(0, 0.21, 0.1), '#40e0ff'], [new THREE.CylinderGeometry(0.1, 0.1, 0.05, 24).rotateZ(Math.PI / 2).translate(0, 0.21, -0.12), '#40e0ff']]);
  const shots = () => [1, 2].map((n) => world.children.find((o) => o.userData.play?.type === 'shot' && o.userData.play.n === n));
  function saveAngle(n) {
    app.pushUndo();
    const old = shots()[n - 1];
    if (old) app.removeObject(old);
    const o = app.addObject(shotShape(), `Movie Camera, Angle ${n}`, { play: { type: 'shot', n, at: camera.position.toArray(), turn: camera.quaternion.toArray(), fov: camera.fov }, free: true });
    o.quaternion.copy(camera.quaternion); o.position.copy(camera.position); o.updateMatrixWorld(true);
    app.revision++; buttons();
    app.toast(n === 1 ? 'Angle 1 saved. Move your view, then save Angle 2.' : 'Angle 2 saved. Press Play Movie to watch it.');
  }
  const bars = document.createElement('div'); bars.id = 'movieBars'; bars.hidden = true; bars.innerHTML = '<i></i><i></i><button type="button" class="btn">Skip</button>'; $('#stage').append(bars);
  let film = null;
  function playMovie(then) {
    const [a, b] = shots();
    if (!a || !b) { app.toast('Save Angle 1 and Angle 2 first.'); then?.(); return false; }
    if (film) return false;
    const A = a.userData.play, B = b.userData.play;
    app.select(null);
    film = { t: 0, A: [V3(...A.at), new THREE.Quaternion(...A.turn), A.fov], B: [V3(...B.at), new THREE.Quaternion(...B.turn), B.fov], then, saved: [camera.position.clone(), camera.quaternion.clone(), camera.fov, controls.enabled] };
    controls.enabled = false; bars.hidden = false; requestAnimationFrame(() => bars.classList.add('on'));
    a.visible = b.visible = false;
    return true;
  }
  function endMovie() {
    if (!film) return;
    const { saved, then } = film; film = null;
    [camera.position, camera.quaternion].forEach((x, i) => x.copy(saved[i])); camera.fov = saved[2]; camera.updateProjectionMatrix(); controls.enabled = saved[3]; controls.update();
    bars.classList.remove('on'); setTimeout(() => { bars.hidden = true; }, 400);
    shots().forEach((o) => { if (o) o.visible = true; });
    then?.();
  }
  bars.querySelector('button').addEventListener('click', endMovie);
  window.addEventListener('keydown', (e) => { if (film && ['Escape', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); endMovie(); } }, true);
  app.closers.push(endMovie);

  // P plays the movie first, when there is one
  const enter = app.possess;
  app.possess = (obj, quiet) => enter(obj, quiet);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'p' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, select, textarea, [contenteditable]') || app.walking || film || !set.intro || state.presenting || !shots().every(Boolean) || app.editMode?.active || [...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
    const who = state.selected?.userData.person && !state.selected.userData.target ? state.selected : world.children.find((o) => o.userData.person && !o.userData.target && o.visible && !o.userData.hole);
    if (!who) return;
    e.preventDefault(); e.stopImmediatePropagation();
    playMovie(() => app.possess(who));
  }, true);

  /* ============================================================= playing */

  app.playHooks.enter.push((you) => {
    const start = world.children.find((o) => o.userData.play?.type === 'spawn');
    for (const o of world.children) if (o.userData.target) { const f = foe(o); f.start = { p: o.position.clone(), q: o.quaternion.clone() }; f.home = f.start; f.hp = o.userData.target.max; f.shown = -1; }
    if (!start || app.game?.swapping) return;                 // stepping out of a car is not a new game
    const face = V3(0, 0, 1).applyQuaternion(start.quaternion);
    you.obj.position.x = start.position.x; you.obj.position.z = start.position.z; you.feet = app.worldBox(start).max.y; you.yaw = Math.atan2(face.x, face.z) + Math.PI; you.body = you.yaw + Math.PI;
  });
  app.playHooks.leave.push(() => app.combat.reset());
  app.playHooks.frame.push((you) => {
    const now = performance.now();
    for (const o of world.children) {
      const p = o.userData.play;
      if (!p || (p.type !== 'jump' && p.type !== 'boost') || !o.visible) continue;
      tA.copy(you.obj.position).setY(you.feet).applyMatrix4(tM.copy(o.matrixWorld).invert());
      const on = Math.abs(tA.y) < 0.45 && (p.type === 'jump' ? Math.hypot(tA.x, tA.z) < 0.9 : Math.abs(tA.x) < 0.85 && Math.abs(tA.z) < 1.2);
      if (!on || now - (o.userData.padAt ?? 0) < 350) continue;
      Object.defineProperty(o.userData, 'padAt', { value: now, configurable: true, enumerable: false });
      if (p.type === 'jump') { you.air = true; you.fall = -Math.sqrt(2 * 9.8 * p.power * 0.6); } else { you.push = V3(0, 0, 1).applyQuaternion(o.quaternion).setY(0).normalize().multiplyScalar(p.power * 1.6); you.boost = 0.9; }
    }
  });
  const tM = new THREE.Matrix4();

  // V: into the building you picked, or the nearest one. V again, or Esc, comes back out.
  function enterInterior() {
    if (app.possessed) return;
    if (app.walking) { $('#walkExit').click(); return; }
    const floors = world.children.filter((o) => o.userData.living?.floors?.length && o.visible), pickd = state.selected?.userData.living?.home, goal = state.selected?.position ?? controls.target;
    const mine = pickd ? floors.filter((o) => o.userData.living.home === pickd) : floors;
    let best = null, score = 1e9;
    for (const o of mine) for (const f of o.userData.living.floors) {
      const c = V3((f[0] + f[2]) / 2, f[4], (f[1] + f[3]) / 2).applyMatrix4(o.matrixWorld), area = Math.abs((f[2] - f[0]) * (f[3] - f[1])), d = c.distanceTo(goal) + c.y * 3 - Math.min(area, 30) * 0.05;
      if (area > 3 && d < score) { score = d; best = c; }
    }
    if (!best) { app.toast('Add a walk-in home first (Models, Walk-In Homes), then press V.'); return; }
    app.isBusy() || $('#diveBtn').click();
    if (!app.walking) return;
    const at = V3(best.x, 0, best.z);
    app.living?.collide(at, best.y, 0.3, 1.7);
    app.dive.stand(at.x, best.y, at.z);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'v' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.target.matches?.('input, select, textarea, [contenteditable]') || app.possessed || film || state.presenting || app.editMode?.active || [...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
    e.preventDefault(); enterInterior();
  });
  app.enterInterior = enterInterior;

  /* ========================================================= every frame */

  app.frameHooks.unshift((dt) => {
    clock.uTime.value += dt;
    const o = landOf();
    if (o) dress(o);
    if (!active()) brush.visible = false;
    if (film) {
      film.t = Math.min(1, film.t + dt / set.seconds);
      const k = film.t * film.t * (3 - 2 * film.t), { A, B } = film, side = tA.copy(B[0]).sub(A[0]).cross(UP).multiplyScalar(0.12 * Math.sin(k * Math.PI));
      camera.position.lerpVectors(A[0], B[0], k).add(side); camera.quaternion.slerpQuaternions(A[1], B[1], k); camera.fov = lerp(A[2], B[2], k); camera.updateProjectionMatrix();
      if (film.t >= 1) endMovie();
    }
    for (const x of world.children) if (x.userData.target) foe(x);
    for (const [x, f] of foes) {
      if (x.parent !== world) { f.bar.removeFromParent(); f.map.dispose(); f.bar.material.dispose(); app.overlays.splice(app.overlays.indexOf(f.bar), 1); foes.delete(x); continue; }
      dt = Math.min(dt, 0.033);
      if (f.doll) {
        stepDoll(x, f, dt);
        app.sit.drives.set(x, { rig: f.rig, key: 'doll', full: true });
        if ((f.down -= dt) <= 0) heal(x, f);
      } else {
        if (f.v.lengthSq() > 1e-4) { x.position.addScaledVector(f.v, dt); f.v.multiplyScalar(Math.exp(-5 * dt)); app.living?.collide(x.position, app.worldBox(x).min.y, 0.28, 1.6, x); x.updateMatrixWorld(true); }
        const enemy = x.userData.target.kind === 'enemy' && app.possessed;
        if (enemy) {                                                // an enemy turns to you and walks up
          tB.copy(app.possessed.position).sub(x.position).setY(0); const far = tB.length();
          x.quaternion.slerp(new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(tB.x, tB.z)), 1 - Math.exp(-5 * dt));
          if (far > 1.5 && far < 14 && f.flinch < 0.2) { x.position.addScaledVector(tB.normalize(), 1.1 * dt); app.living?.collide(x.position, app.worldBox(x).min.y, 0.28, 1.6, x); }
          x.updateMatrixWorld(true);
        }
        f.flinch = Math.max(0, f.flinch - dt * 2.6);
        if (f.flinch > 0 || enemy) { const base = enemy ? GUARD : rigOf(x.userData.person); app.sit.drives.set(x, { rig: f.flinch ? flinch(base, Math.sin(f.flinch * Math.PI) , f.side) : base, key: `foe${f.flinch.toFixed(2)}`, upper: enemy, full: !enemy }); } else app.sit.drives.delete(x);
      }
      f.seen -= dt;
      f.bar.visible = x.visible && !state.presenting && (!!app.possessed || f.seen > 0 || state.selected === x);
      if (f.bar.visible) { if (f.shown !== f.hp) { drawBar(x, f); f.shown = f.hp; } const b = app.worldBox(x); f.bar.position.set(x.position.x, b.max.y + 0.22, x.position.z); }
    }
    for (const x of world.children) { const p = x.userData.play; if (p && p.type !== 'shot') x.material.emissiveIntensity = 0.75 + 0.35 * Math.sin(clock.uTime.value * 3); if (p?.type === 'shot') x.visible = !app.walking && !film && !state.presenting; }
  });

  /* =============================================================== panel */

  const MODES = { raise: 'Raise Hills', lower: 'Lower', flatten: 'Flatten', paint: 'Paint Ground', spawn: 'Player Spawn Pad', pad: 'Jump / Boost Pad', foe: 'Training Target', movie: 'Movie Intro Camera' };
  const HINT = { raise: 'Hold and drag on the ground to raise a hill. Shift lowers it.', lower: 'Hold and drag to lower a hill.', flatten: 'Hold and drag: the ground becomes level with where you started.', paint: 'Drag to paint the ground.', spawn: 'Click where the player should start.', pad: 'Click to place a pad. It points away from you.', foe: 'Click to place a target to fight.', movie: 'Move your view, save two angles, then press Play Movie.' };
  app.pointerTools.ground = {
    hint: () => HINT[set.mode],
    down(event) {
      if (['raise', 'lower', 'flatten', 'paint'].includes(set.mode)) return stroke(event);
      if (set.mode === 'movie') return null;
      const p = groundPoint(event);
      if (!p) return null;
      return { type: 'custom', move() {}, up(e, cancelled) { if (cancelled) return; if (set.mode === 'foe') addTarget(p); else addPad(set.mode === 'spawn' ? 'spawn' : set.pad, p); } };
    },
  };
  const panel = document.createElement('div');
  panel.className = 'options'; panel.dataset.for = 'ground'; panel.hidden = true;
  const chips = (key, list) => Object.entries(list).map(([k, l]) => `<button type="button" class="choice" data-${key}="${k}">${l.color ? `<i class="drop" style="background:${l.color}"></i>` : ''}${l.label ?? l}</button>`).join('');
  panel.innerHTML = `<div class="choice-row">${chips('mode', MODES)}</div>
    <div class="group settings" data-in="paint"><div class="choice-row">${chips('paint', PAINTS)}</div></div>
    <div class="group settings" data-in="pad"><div class="choice-row">${chips('pad', { jump: 'Jump Pad', boost: 'Boost Pad' })}</div><label data-tip="How high it throws you, or how hard it pushes.">Power <output id="padPowerOut"></output><input type="range" id="padPower" min="2" max="14" step="0.5"></label></div>
    <div class="group settings" data-in="foe"><div class="choice-row">${chips('foe', { dummy: 'Training Dummy', enemy: 'Enemy Target' })}</div></div>
    <div class="group settings" data-in="movie"><button type="button" class="btn" data-angle="1"><span>Save Angle 1</span></button><button type="button" class="btn" data-angle="2"><span>Save Angle 2</span></button><button type="button" class="btn primary" id="moviePlay"><span>Play Movie</span></button>
      <label>Length <output id="movieLongOut"></output><input type="range" id="movieLong" min="2" max="15" step="0.5"></label><label class="check" data-tip="Shows the movie before you start playing with P."><input type="checkbox" id="movieIntro"> Play before P</label></div>
    <div class="group settings" data-in="raise lower flatten paint"><label data-tip="How wide the brush is.">Brush size <output id="groundSizeOut"></output><input type="range" id="groundSize" min="0.6" max="10" step="0.2"></label><label data-in="raise lower flatten" data-tip="How quickly the ground moves.">Strength <input type="range" id="groundPower" min="0.1" max="1" step="0.05"></label><button type="button" class="btn" id="groundClear"><span>Clear Ground</span></button></div>`;
  $('#toolOptions').append(panel);
  function buttons() { const [a, b] = shots(); panel.querySelector('[data-angle="1"]').classList.toggle('active', !!a); panel.querySelector('[data-angle="2"]').classList.toggle('active', !!b); }
  function sync() {
    for (const k of ['mode', 'paint', 'pad', 'foe']) panel.querySelectorAll(`[data-${k}]`).forEach((b) => b.classList.toggle('active', b.dataset[k] === set[k]));
    panel.querySelectorAll('[data-in]').forEach((el) => { el.hidden = !el.dataset.in.split(' ').includes(set.mode); });
    $('#groundSize').value = set.size; $('#groundSizeOut').textContent = `${set.size.toFixed(1)} m`; $('#groundPower').value = set.strength; $('#padPower').value = set.power; $('#padPowerOut').textContent = set.power; $('#movieLong').value = set.seconds; $('#movieLongOut').textContent = `${set.seconds} s`; $('#movieIntro').checked = set.intro;
    buttons();
    if (state.tool === 'ground') $('#hint').textContent = HINT[set.mode];
  }
  panel.addEventListener('click', (e) => { for (const k of ['mode', 'paint', 'pad', 'foe']) { const v = e.target.closest(`[data-${k}]`)?.dataset[k]; if (v) { set[k] = v; sync(); } } const n = e.target.closest('[data-angle]')?.dataset.angle; if (n) saveAngle(+n); });
  for (const [id, k] of [['#groundSize', 'size'], ['#groundPower', 'strength'], ['#padPower', 'power'], ['#movieLong', 'seconds']]) $(id).addEventListener('input', (e) => { set[k] = +e.target.value; sync(); if (last) drawBrush(last); });
  $('#groundClear').addEventListener('click', () => { const o = landOf(); if (!o) return; app.pushUndo(); app.removeObject(o); app.revision++; app.toast('The hills and paint are gone. Undo brings them back.'); });
  $('#moviePlay').addEventListener('click', () => playMovie());
  $('#movieIntro').addEventListener('change', (e) => { set.intro = e.target.checked; localStorage.setItem('techsparxIntro', set.intro ? 'on' : 'off'); });
  sync();
  app.playKit = { set, sync, addPad, addTarget, addDummies, saveAngle, playMovie, foe, doll: { make: makeDoll, step: stepDoll } };
  app.commands?.push({ name: 'Enter Interior: walk inside the nearest building (V)', run: enterInterior }, { name: 'Play the movie intro', run: () => playMovie() }, ...Object.entries(MODES).map(([k, l]) => ({ name: `World: ${l}`, run: () => { app.setTool('ground'); set.mode = k; sync(); } })));
}
