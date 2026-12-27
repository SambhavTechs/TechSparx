// The Animate screen: grab a hand, foot, elbow, hip or blade in the ordinary 3D view and pull it where it should go.
//
//   Poses     every pull is kept by itself as a key on a layer over the move. The move underneath is never changed, so
//             the layer can be turned down, switched off or cleared at any time.
//   Timing    snap (drawn on twos or threes), a hold at the wind-up, a freeze at the hit, speed, trail and shake.
//   Gear      six places on the body for weapons and orbs.
//   Combo     moves run together, with a cut or a blend between them.
//
// The view is the app's own, with all its light and effects; this only adds dots and lines on top. Handles are found
// against a few spheres and capsules around the bones, never against the figure's triangles, and nothing is made anew
// while a move plays or a limb is pulled. The maths is in fight-clips.js, trails and shake in fight-juice.js.

import * as THREE from 'three';
import { FPS, LIMBS, SOCKETS, newRig, moveList, clipOf, comboOf, keysOf, layerInto, blank, poser, tidy, editTimes, dropKeys, shiftKeys } from './fight-clips.js';
import { makePerson } from './people.js';
import { initAnimateTour } from './animate-tour.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q4 = () => new THREE.Quaternion();
const { clamp } = THREE.MathUtils, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// The handles: which bone each sits on and which bone it turns from. Bones are numbered as in humans-living.js.
const LIMB = { armR: [1, 2, 3, 4, 1], armL: [1, 5, 6, 7, -1], legR: [0, 8, 9, 10, 1], legL: [0, 11, 12, 13, -1] };      // parent, upper, lower, end, side
const JOINT = { armR: ['Left hand', 'Left elbow'], armL: ['Right hand', 'Right elbow'], legR: ['Left foot', 'Left knee'], legL: ['Right foot', 'Right knee'] };
const HANDLES = [
  ...LIMBS.map((part) => ({ kind: 'end', part, bone: LIMB[part][3], size: 17, label: JOINT[part][0] })), ...LIMBS.map((part) => ({ kind: 'mid', part, bone: LIMB[part][2], size: 11, label: JOINT[part][1] })),
  { kind: 'head', part: 'head', size: 17, label: 'Head' }, { kind: 'chest', part: 'spine', size: 17, label: 'Body: lean and bend, Shift to twist' }, { kind: 'hips', part: 'hips', bone: 0, size: 17, label: 'Hips: down to crouch, up to jump' },
  { kind: 'tip', part: 'hand', size: 13, label: 'Right-hand weapon' }, { kind: 'tip', part: 'left', size: 13, label: 'Left-hand weapon' },
].map((h) => ({ ...h, p: V3(), on: true }));
const LINES = [[2, 3], [3, 4], [5, 6], [6, 7], [8, 9], [9, 10], [11, 12], [12, 13], [2, 5], [0, 14]];

const FEEL = { snap: 0, hold: 0, stop: 0, speed: 1 };
const PRESETS = { Smooth: { ...FEEL }, Anime: { snap: 2, hold: 3 / FPS, stop: 2, speed: 1.15 }, 'Heavy hit': { snap: 2, hold: 7 / FPS, stop: 4, speed: 0.9 }, Quick: { snap: 3, hold: 0, stop: 1, speed: 1.6 } };
const HELP = 'Grab a hand, foot, elbow or hip and pull it. Drag empty space to look around.';

export function initFightStudio(app, { act, give, GEAR, attacksOf }) {
  const { $, state, world, scene, camera, controls, renderer } = app, dom = renderer.domElement;
  const isPerson = (o) => !!o?.userData.person && !o.userData.target && o.parent === world, nameOf = (o) => app.livingHumans.personaOf(o).name;

  /* ----------------------------------------------------------- the screen */

  const ui = document.createElement('section');
  ui.id = 'animator'; ui.hidden = true; ui.setAttribute('aria-label', 'Animate');
  const slide = (id, label, min, max, step) => `<label class="lab-slider"><span>${label}</span><input type="range" data-feel="${id}" min="${min}" max="${max}" step="${step}"><output></output></label>`;
  const chips = (key, list) => list.map(([v, l, tip]) => `<button type="button" class="chip" data-${key}="${v}"${tip ? ` title="${tip}"` : ''}>${l}</button>`).join('');
  ui.innerHTML = `
    <header class="an-top"><b>Animate</b><span id="anName"></span>
      <button type="button" class="btn square" data-do="undo" aria-label="Undo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2"/></svg></button>
      <button type="button" class="btn square" data-do="redo" aria-label="Redo" title="Redo (Ctrl+Y)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10h2"/></svg></button>
      <i class="an-gap"></i>
      <div class="an-seg" role="group" aria-label="Graphics">${chips('gfx', [['high', 'Ultra', 'All light, shadow and glow effects'], ['fast', 'Performance', 'Leaves out corner shadows and glow for a smoother picture. Just as sharp.']])}</div>
      <button type="button" class="btn square" data-do="tour" aria-label="Tutorial" title="Make your first move, step by step"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 2.2M12 17.5h.01"/><circle cx="12" cy="12" r="9.5"/></svg></button>
      <button type="button" class="btn" data-do="glb"><span>Export .GLB</span></button><button type="button" class="btn" data-do="fbx"><span>Export .FBX</span></button>
      <button type="button" class="btn primary" data-do="close"><span>Done</span></button></header>
    <aside class="an-moves" aria-label="Moves"><div id="anMoves"></div>
      <div class="an-row"><button type="button" class="btn" data-do="new"><span>New move</span></button><button type="button" class="btn" data-do="copy" title="Makes your own version of this move"><span>Copy</span></button><button type="button" class="btn danger" data-do="remove" hidden><span>Delete</span></button></div>
      <div class="an-row" id="anKeys"><span>Play it with key</span>${chips('slot', [[1, '1'], [2, '2'], [3, '3']])}</div></aside>
    <aside class="an-side"><div class="an-seg an-tabs" role="tablist">${[['timing', 'Timing'], ['gear', 'Gear'], ['combo', 'Combo']].map(([k, l]) => `<button type="button" class="chip" role="tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div data-page="timing"><p class="note" id="anLoopNote">Changes to Walk, Run and Idle go into your exported files. In the app, people keep their own way of walking.</p>
        <div id="anOwn"><label class="an-field">Name <input type="text" id="anRename" maxlength="30" autocomplete="off"></label>${slide('len', 'Length', 0.3, 3, 0.05)}</div>
        <div class="an-row">${chips('preset', Object.keys(PRESETS).map((k) => [k, k]))}</div>
        <h4>Anime snap</h4><div class="an-seg" role="group" aria-label="Anime snap">${chips('snap', [[0, 'Smooth', 'A new drawing every frame'], [2, 'On twos', 'Holds each drawing for two frames'], [3, 'On threes', 'Holds each drawing for three frames']])}</div>
        ${slide('hold', 'Wind-up hold', 0, 12, 1)}${slide('stop', 'Hit-stop', 0, 4, 1)}${slide('speed', 'Speed', 0.5, 2, 0.05)}
        <div class="an-row"><button type="button" class="btn" data-do="hit" title="The freeze, the trail and the shake happen at the hit"><span>Put the hit here</span></button><button type="button" class="btn" data-do="plain"><span>Reset timing</span></button></div>
        <h4>Hit effects</h4><div class="an-row"><label class="check"><input type="checkbox" id="anTrail"> Slash trail</label><input type="color" id="anColor" aria-label="Trail color"><label class="check"><input type="checkbox" id="anShake"> Camera shake</label></div></div>
      <div data-page="gear"><p class="note">Pick a place on the body, then what goes there.</p><div id="anSockets"></div><div class="an-row">${Object.entries(GEAR).map(([k, [name]]) => `<button type="button" class="chip" data-gear="${k}">${name}</button>`).join('')}</div></div>
      <div data-page="combo"><div id="anSteps"></div><div class="an-row"><select id="anPick" aria-label="Move to add"></select><button type="button" class="btn" data-do="add"><span>Add</span></button></div><p class="note">While you play as someone, key 4 runs their combo.</p></div></aside>
    <footer class="an-strip"><div class="an-row an-bar">
        <button type="button" class="btn square" data-do="play" aria-label="Play or pause" title="Play or pause (Space)"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="an-play" d="M8 5l11 7-11 7z"/><path class="an-pause" d="M8 5v14M16 5v14"/></svg></button>
        <span id="anTime"></span><span id="anHint" role="status"></span>
        <div class="an-seg" role="group" aria-label="What pulling a hand or foot does">${chips('reach', [[1, 'Reach', 'The whole arm or leg follows your hand'], [0, 'Bend', 'Only the lower arm or leg turns']])}</div>
        <div class="an-seg" role="group" aria-label="How much of the move a pose changes">${chips('scope', [['here', 'This moment', 'Changes the pose here and blends back into the move'], ['all', 'Whole move', 'Shifts the pose the same way all through the move']])}</div>
        <label class="check" title="Switch your poses off to see the move underneath"><input type="checkbox" id="anOn"> My poses</label><input type="range" id="anWeight" min="0" max="1" step="0.05" aria-label="Strength of my poses">
        <button type="button" class="btn" data-do="drop" title="Delete"><span>Remove pose here</span></button><button type="button" class="btn" data-do="clear"><span>Clear poses</span></button></div>
      <div class="an-film" id="anFilm"><canvas></canvas><canvas></canvas></div></footer>`;
  $('#stage').append(ui);
  const q = (s) => ui.querySelector(s), all = (s) => ui.querySelectorAll(s), film = q('#anFilm'), [strip, needle] = film.querySelectorAll('canvas'), ink = strip.getContext('2d'), pen = needle.getContext('2d');
  let said = '';
  const tell = (t) => { if (t !== said) { said = t; q('#anHint').textContent = t; } };

  /* ------------------------------------------------------------- the state */

  let who = null, id = null, a = null, move = 'slash', tab = 'timing', chain = false, scope = 'here', reach = true, place = 'hand', before = null, saved = null, stale = true, mapped = -1;
  const anim = () => (who.userData.person.anim ??= {}), record = () => who.userData.person.anim?.clips?.[move] ?? null, own = () => move.startsWith('new:');
  const edit = () => { const e = (anim().clips ??= {})[move] ??= {}; if (a && !chain) a.clip.edit = e; return e; };
  const feelOf = () => ({ ...FEEL, ...(record()?.feel ?? {}) });
  const drawn = (e) => Object.keys(e?.layer ?? {}).length > 0, touched = (e) => drawn(e) || Object.entries(e?.feel ?? {}).some(([k, v]) => v != null && v !== FEEL[k]);

  // Every change goes through here: the build as it was is kept before the first of them and given to Undo at the end.
  const begin = () => { before ??= app.snapshot(); };
  const commit = () => { if (!before) return; app.pushUndo(before); before = null; };
  const once = (work) => { begin(); work(); commit(); show(); };

  function load(t = 0, paused = true) {                            // the chosen move, or the combo, on the live figure
    const combo = tab === 'combo' ? comboOf(who.userData.person) : null; chain = !!combo;
    let clip = combo ?? clipOf(who.userData.person, move);
    if (!clip) { move = 'slash'; clip = clipOf(who.userData.person, move); }
    a = act(who, clip, { loop: true, paused, from: clamp(t, 0, clip.duration) }); stale = true;
  }
  const retime = () => { if (!chain) { const u = a.clip.at(a.t); a.clip.retime(); app.actions.seek(a, a.paused ? a.clip.when(u) : Math.min(a.t, a.clip.duration)); } stale = true; };
  const pause = (on) => { if (a.paused === on) return; a.paused = on; app.actions.seek(a, a.t >= a.clip.duration ? 0 : a.t); ui.classList.toggle('playing', !on); };
  const goTo = (t) => { pause(true); app.actions.seek(a, clamp(t, 0, a.clip.duration)); };
  function choose(next, t = 0, paused = true) { move = next; if (tab === 'combo') tab = 'timing'; load(t, paused); show(); ui.classList.toggle('playing', !paused); }

  /* ------------------------------------------------------------ the dots */

  const n = HANDLES.length, dots = new THREE.BufferGeometry(), at = new Float32Array(n * 3), look = new Float32Array(n * 2), wires = new THREE.BufferGeometry(), wire = new Float32Array(LINES.length * 6);
  const attr = (g, name, array, k) => { const x = new THREE.BufferAttribute(array, k).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, x); return x; };
  const dotAt = attr(dots, 'position', at, 3), dotLook = attr(dots, 'aLook', look, 2), wireAt = attr(wires, 'position', wire, 3), plain = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
  const points = new THREE.Points(dots, new THREE.ShaderMaterial({ ...plain, uniforms: { uScale: { value: 1 } },
    vertexShader: 'attribute vec2 aLook; uniform float uScale; varying float vHot; void main() { vHot = aLook.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aLook.x * uScale * (1.0 + 0.35 * vHot); }',
    fragmentShader: `varying float vHot; void main() { float d = length(gl_PointCoord * 2.0 - 1.0), w = fwidth(d); if (d > 1.0) discard;
      vec3 c = mix(vec3(0.05, 0.72, 0.95), vec3(1.0, 0.55, 0.1), vHot); float core = 1.0 - smoothstep(0.5 - w, 0.5 + w, d), rim = smoothstep(0.76 - w, 0.76 + w, d);
      gl_FragColor = vec4(mix(mix(vec3(0.01, 0.02, 0.04), vec3(1.0), rim), c, core), (1.0 - smoothstep(1.0 - w * 2.0, 1.0, d)) * 0.95);
      #include <colorspace_fragment>
    }` }));
  const skeleton = new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ ...plain, color: 0x6fe9ff, opacity: 0.4 }));
  for (const [k, m] of [skeleton, points].entries()) { Object.assign(m, { frustumCulled: false, visible: false, renderOrder: 50 + k, raycast() {} }); scene.add(m); app.overlays.push(m); }
  app.hiddenInPictures.push(() => [skeleton, points]);

  const vA = V3(), vB = V3(), vC = V3(), shoulder = [V3(), V3()];
  const spotOf = (live, actor, bone, out) => out.setFromMatrixPosition((bone === 14 ? actor.head : live.bones[bone]).matrixWorld);
  function mark() {                                                // puts every dot where its joint is now
    const live = app.livingBody?.parts(who), actor = app.sit.actors.get(who); if (!live || !actor) return false;
    actor.root.updateMatrixWorld(true);
    for (let i = 0; i < n; i++) {
      const h = HANDLES[i]; h.on = true;
      if (h.kind === 'head') h.p.set(0, 0.14, 0).applyMatrix4(actor.head.matrixWorld); else if (h.kind === 'chest') h.p.set(0, 0.36, 0).applyMatrix4(live.bones[1].matrixWorld);
      else if (h.kind === 'tip') h.on = tipOf(h, live); else spotOf(live, actor, h.bone, h.p);
      h.p.toArray(at, i * 3); look[i * 2] = h.on ? h.size : 0; look[i * 2 + 1] = h === held || (!held && h === hover) ? 1 : 0;
    }
    for (let i = 0; i < LINES.length; i++) { spotOf(live, actor, LINES[i][0], vA).toArray(wire, i * 6); spotOf(live, actor, LINES[i][1], vA).toArray(wire, i * 6 + 3); }
    dotAt.needsUpdate = dotLook.needsUpdate = wireAt.needsUpdate = true; points.material.uniforms.uScale.value = renderer.getPixelRatio();
    return true;
  }
  function tipOf(h, live) {                                        // the far end of what is held, if it is long enough to aim
    const item = app.juice.heldIn(who, h.part); if (!item) return false;
    const e = app.juice.endsOf(item); vA.copy(e.a).applyMatrix4(item.matrixWorld); vB.copy(e.b).applyMatrix4(item.matrixWorld); if (vA.distanceToSquared(vB) < 0.12) return false;
    vC.setFromMatrixPosition(live.bones[SOCKETS[h.part].bone].matrixWorld); const far = vA.distanceToSquared(vC) > vB.distanceToSquared(vC); h.p.copy(far ? vA : vB); h.end = far ? e.a : e.b; h.item = item;
    return true;
  }

  // What is under the pointer: first the dots, measured on screen, then the capsule around each bone.
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), facing = V3();
  const perPixel = (p) => { camera.getWorldDirection(facing); return Math.max(0.05, facing.dot(vC.copy(p).sub(camera.position))) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, dom.clientHeight); };
  let best = null, front = 0, girth = 1;
  function capsule(h, from_, to, thick) { if (ray.ray.distanceSqToSegment(from_, to, vC) >= (thick * girth) ** 2) return; const d = vC.distanceToSquared(camera.position); if (d < front) { front = d; best = h; } }
  function find(x, y, touch) {
    const live = app.livingBody?.parts(who), actor = app.sit.actors.get(who); if (!live || !actor) return null;
    const r = dom.getBoundingClientRect(); mouse.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); ray.setFromCamera(mouse, camera);
    best = null; let near = touch ? 24 : 14;
    for (let i = 0; i < n; i++) { const h = HANDLES[i]; if (!h.on) continue; const px = Math.sqrt(ray.ray.distanceSqToPoint(h.p)) / perPixel(h.p); if (px < near) { near = px; best = h; } }
    if (best) return best;
    girth = Math.abs(actor.root.matrix.elements[5]) || 1; front = 1e9;
    for (let i = 0; i < 4; i++) {
      const l = LIMB[LIMBS[i]], thick = i < 2 ? 0.055 : 0.08; spotOf(live, actor, l[1], vA); spotOf(live, actor, l[2], vB);
      capsule(HANDLES[4 + i], vA, vB, thick); spotOf(live, actor, l[3], vA); capsule(HANDLES[i], vB, vA, thick);
    }
    capsule(HANDLES[8], HANDLES[8].p, HANDLES[8].p, 0.13); spotOf(live, actor, 0, vA); spotOf(live, actor, 14, vB); capsule(HANDLES[9], vA, vB, 0.14);
    return best;
  }

  /* ------------------------------------------------------------- pulling */

  let held = null, hover = null, moved = null;
  const base = newRig(), shown = newRig(), goal = V3(), from = V3(), inverse = new THREE.Matrix4(), step = V3(), right = V3(), up = V3(), dir = V3(), pole = V3(), upper = V3(), lower = V3(), upper0 = V3(), lower0 = V3(), local = V3(), qA = Q4(), qB = Q4(), qC = Q4();
  const feet = { legR: { at: V3(), pole: V3() }, legL: { at: V3(), pole: V3() } }, numbers = { armR: blank('armR'), armL: blank('armL'), legR: blank('legR'), legL: blank('legL'), spine: blank('spine'), head: blank('head'), hips: blank('hips'), hand: blank('hand'), left: blank('left') };
  const start = { spine: blank('spine'), head: blank('head'), hips: blank('hips') };
  const LEGS = ['legR', 'legL'];
  let put = {}, twist = 0, sign = 1, slack = 0;

  // Writes a limb's new directions as turns away from the move underneath.
  function setLimb(part, u, l) {
    vA.fromArray(base[part][0]).normalize(); vB.fromArray(base[part][1]).normalize();
    qA.setFromUnitVectors(vA, u).toArray(numbers[part], 0); qA.setFromUnitVectors(vB, l).toArray(numbers[part], 4); put[part](numbers[part]);
  }
  // Two bones reaching for a spot, with the elbow or knee kept on the side it already bends to.
  function reachFor(part, spot, bend) {
    const [, u, l, e, side] = LIMB[part], bones = app.livingBody.parts(who).bones, A = bones[l].position.length(), B = bones[e].position.length();
    dir.copy(spot).sub(bones[u].position); dir.x *= side;
    const long = clamp(dir.length(), Math.abs(A - B) + 0.09, A + B - 5e-4); dir.normalize();
    vA.copy(bend).addScaledVector(dir, -bend.dot(dir)); if (vA.lengthSq() < 1e-4) vA.set(0, 0, part[0] === 'a' ? -1 : 1).addScaledVector(dir, -dir.z * (part[0] === 'a' ? -1 : 1)); vA.normalize();
    const c = clamp((A * A + long * long - B * B) / (2 * A * long), -1, 1);
    upper.copy(dir).multiplyScalar(c).addScaledVector(vA, Math.sqrt(1 - c * c)); lower.copy(dir).multiplyScalar(long).addScaledVector(upper, -A).normalize();
    if (c < 0.995) bend.copy(upper);                               // a nearly straight limb says nothing about where it bends
    setLimb(part, upper, lower);
  }
  function bendOf(part, out) {                                     // where the elbow or knee points as the pull begins
    const lean = part[0] === 'a' ? -1 : 1; out.fromArray(shown[part][0]); vA.fromArray(shown[part][1]);
    if (out.dot(vA) > 0.985) out.set(0, -0.3, lean); return out;
  }

  function grab(h, e) {
    if (chain) {                                                   // pulling during a combo opens the move that is showing
      let i = a.clip.parts.length - 1; while (i > 0 && a.t < a.clip.parts[i].start) i--;
      const p = a.clip.parts[i]; choose(p.id, Math.min(p.used, (a.t - p.start) * p.speed));
    }
    pause(true); begin();
    const x = edit(), u = a.clip.at(a.t), part = h.part, live = app.livingBody.parts(who), scratch = own() && !x.base;
    x.on = true; x.weight = 1;
    a.clip.sampleAt(u, base, false); a.clip.sampleAt(u, shown, true); mark();
    const key = (p) => { put[p] = poser(x, p, u, a.clip.end, scope, scratch ? 99 : undefined); }; put = {};      // a move from nothing glides from pose to pose
    key(part); for (const p in start) { start[p].fill(0); layerInto(start[p], p, x.layer?.[p], u); }
    goal.copy(h.p); from.copy(h.p); twist = 0; right.setFromMatrixColumn(camera.matrixWorld, 0);
    const limb = LIMB[part], parent = limb ? live.bones[limb[0]] : h.kind === 'head' ? live.bones[1] : h.kind === 'tip' ? live.bones[SOCKETS[part].bone] : live.bones[0];
    inverse.copy(parent.matrixWorld).invert();
    if (limb) { bendOf(part, pole); upper0.fromArray(shown[part][0]).normalize(); lower0.fromArray(shown[part][1]).normalize(); }
    if (h.kind === 'hips') {
      slack = start.hips[0] > 0.01 ? 0 : 1;                        // how far they can stand up before the feet leave the ground
      for (const l of LEGS) { const [, u0, l0, e0] = LIMB[l], f = feet[l]; key(l); f.at.setFromMatrixPosition(live.bones[e0].matrixWorld).applyMatrix4(inverse); bendOf(l, f.pole); slack = Math.min(slack, Math.max(0, live.bones[l0].position.length() + live.bones[e0].position.length() - 0.004 - f.at.distanceTo(live.bones[u0].position))); }
    }
    vA.setFromMatrixColumn(who.matrixWorld, 0); sign = vA.dot(right) < 0 ? -1 : 1;                    // seen from behind, left and right swap over
    held = h; moved = { x: e.clientX, y: e.clientY }; dom.style.cursor = 'grabbing'; tell(h.label);
  }
  function pull(e) {
    const h = held, dx = e.clientX - moved.x, dy = e.clientY - moved.y, px = perPixel(goal), turning = h.kind === 'chest' && e.shiftKey; moved.x = e.clientX; moved.y = e.clientY;
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1); camera.getWorldDirection(facing);
    if (turning) twist += dx * 0.012 * sign; else if (e.shiftKey) goal.addScaledVector(right, dx * px).addScaledVector(facing, -dy * px * 1.6); else goal.addScaledVector(right, dx * px).addScaledVector(up, -dy * px);
    local.copy(goal).applyMatrix4(inverse); step.copy(from).applyMatrix4(inverse); step.subVectors(local, step);
    if (h.kind === 'end') {
      if (reach) reachFor(h.part, local, pole);
      else { const [, u, l, , side] = LIMB[h.part], bones = app.livingBody.parts(who).bones; dir.copy(upper0); dir.x *= side; dir.multiplyScalar(bones[l].position.length()).add(bones[u].position); lower.copy(local).sub(dir); lower.x *= side; if (lower.lengthSq() > 1e-5) setLimb(h.part, upper0, lower.normalize()); }
    } else if (h.kind === 'mid') {
      const [, u, , , side] = LIMB[h.part]; upper.copy(local).sub(app.livingBody.parts(who).bones[u].position); upper.x *= side; if (upper.lengthSq() < 1e-5) return;
      upper.normalize(); lower.copy(lower0).applyQuaternion(qB.setFromUnitVectors(upper0, upper)); setLimb(h.part, upper, lower);
    } else if (h.kind === 'head') {
      const v = numbers.head; v[0] = clamp(start.head[0] + (step.z - step.y) * 4, -1.5, 1.5); v[1] = clamp(start.head[1] + step.x * 5, -1.5, 1.5); put.head(v);
    } else if (h.kind === 'chest') {
      const v = numbers.spine; v[0] = clamp(start.spine[0] + step.z * 2.6, -1.6, 1.6); v[1] = clamp(start.spine[1] + twist, -1.6, 1.6); v[2] = clamp(start.spine[2] - step.x * 2.6, -1.6, 1.6); put.spine(v);
    } else if (h.kind === 'hips') {
      const lift = start.hips[0] + step.y, down = lift < 0 ? Math.min(0.62, -lift) : -Math.min(lift, slack); numbers.hips[0] = clamp(lift - slack, 0, 1.5); put.hips(numbers.hips);
      for (let i = 0; i < 2; i++) { const f = feet[LEGS[i]]; step.copy(f.at); step.y += down; reachFor(LEGS[i], step, f.pole); }      // the feet stay where they are while the hips go down
    } else {
      const s = h.item.userData.socket; dir.copy(h.end).multiply(h.item.scale).applyQuaternion(qA.fromArray(s.q)).add(vB.fromArray(s.p)); if (dir.lengthSq() < 1e-6) return;
      dir.normalize().applyQuaternion(qC.copy(shown.grip[h.part])); local.sub(SOCKETS[h.part].off); if (local.lengthSq() < 1e-6) return;
      qB.setFromUnitVectors(dir, local.normalize()).multiply(qC).toArray(numbers[h.part]); put[h.part](numbers[h.part]);
    }
    stale = true;
  }
  function letGo(cancelled) {
    held = null; dom.style.cursor = ''; put = {};
    if (cancelled) { const was = before?.items.find((i) => i.userData.id === id)?.userData.person.anim; before = null; who.userData.person.anim = was ? structuredClone(was) : undefined; if (!was) delete who.userData.person.anim; load(a.t); } else { pulls++; for (const keys of Object.values(record()?.layer ?? {})) for (const k of keys) k[1] = tidy(k[1]); commit(); }
    show();
  }
  app.pointerTools.animate = {
    hint: () => HELP,
    down(e) {
      const h = who && find(e.clientX, e.clientY, e.pointerType === 'touch'); if (!h) return null;
      const x = e.clientX, y = e.clientY;
      return { type: 'custom', move(m) { if (!held) { if (Math.hypot(m.clientX - x, m.clientY - y) < 3) return; grab(h, e); } pull(m); }, up(_, cancelled) { if (held) letGo(cancelled); else tell(h.label); } };
    },
  };
  const pointer = { x: 0, y: 0, fresh: false, touch: false };
  dom.addEventListener('pointermove', (e) => { if (!who) return; pointer.x = e.clientX; pointer.y = e.clientY; pointer.touch = e.pointerType === 'touch'; pointer.fresh = true; });
  dom.addEventListener('pointerleave', () => { if (!held) hover = null; });

  /* ------------------------------------------- the strip under the picture */

  // Each block is one drawing: as wide as it stays on screen, as tall as the body moves to the next. So a wind-up is
  // low, a strike is a peak, a hold is a flat amber stretch and a hit-stop a bright slab.
  const PAD = 16, TOP = 20, FLOOR = 74, ROW = 91, HIGH = 104, one = newRig(), two = newRig(), hue = {}, times = [];
  let breadth = 1; const wide = () => breadth, scale = () => (wide() - PAD * 2) / a.clip.duration, xOf = (t) => PAD + t * scale();
  const far = (p, r) => { let s = 0; for (const l of LIMBS) for (let i = 0; i < 2; i++) for (let k = 0; k < 3; k++) s += Math.abs(p[l][i][k] - r[l][i][k]); for (let k = 0; k < 3; k++) s += Math.abs(p.spine[k] - r.spine[k]); return s + Math.abs(p.hop - r.hop) * 4; };
  function fitCanvas(c) { const r = devicePixelRatio || 1, w = Math.round(wide() * r), h = Math.round(HIGH * r); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.getContext('2d').setTransform(r, 0, 0, r, 0, 0); }
  function drawStrip() {
    stale = false; mapped = -1; breadth = film.clientWidth || 1; fitCanvas(strip); fitCanvas(needle);
    const css = getComputedStyle(ui); for (const k of ['cyan', 'line', 'muted', 'text', 'red', 'lamp', 'raised']) hue[k] = css.getPropertyValue(`--${k}`).trim() || '#8899aa';
    const { clip } = a, W = wide(), s = scale(), x = ink; x.clearRect(0, 0, W, HIGH); x.font = `11px ${css.fontFamily}`; x.textBaseline = 'middle';
    // seconds
    const every = [0.1, 0.25, 0.5, 1, 2].find((v) => v * s > 58) ?? 5; x.fillStyle = hue.muted; x.textAlign = 'left';
    if (!chain) for (let t = 0; t <= clip.duration + 1e-6; t += every) { x.globalAlpha = 0.35; x.fillRect(xOf(t), TOP - 4, 1, FLOOR - TOP + 4); x.globalAlpha = 1; x.fillText(`${+t.toFixed(2)}s`, xOf(t) + 4, 9); }
    if (chain) clip.parts.forEach((p, i) => { x.globalAlpha = i % 2 ? 0.5 : 1; x.fillStyle = hue.raised; x.fillRect(xOf(p.start), TOP - 4, p.length * s - 2, FLOOR - TOP + 4); x.globalAlpha = 1; x.fillStyle = hue.text; x.save(); x.beginPath(); x.rect(xOf(p.start), 0, p.length * s - 6, 18); x.clip(); x.fillText(nameFor(p.id), xOf(p.start) + 2, 9); x.restore(); });
    // the drawings
    const frame = (chain ? 1 : clip.snap || 1) / FPS, count = Math.max(1, Math.ceil(clip.duration / frame - 1e-4)), tall = []; let most = 0.5;
    for (let i = 0; i < count; i++) { clip.sample(i * frame + 1e-4, one); clip.sample(Math.min(clip.duration, (i + 1) * frame + 1e-4), two); tall[i] = far(one, two); most = Math.max(most, tall[i]); }
    for (let i = 0; i < count; i++) {
      const t = i * frame, mid = t + frame / 2, h = 5 + (FLOOR - TOP - 8) * Math.sqrt(tall[i] / most), w = Math.min(frame, clip.duration - t) * s - (clip.snap ? 3 : 1), hot = clip.swings.some((v) => mid >= v.from && mid <= v.to);
      x.fillStyle = hot ? hue.cyan : hue.muted; x.globalAlpha = hot ? 0.95 : 0.55; x.fillRect(xOf(t), FLOOR - h, Math.max(1, w), h);
    }
    // holds and hit-stops
    x.globalAlpha = 1;
    const freeze = (c, start, speed) => {
      if (c.windOut != null && !chain) { x.fillStyle = hue.lamp; if (c.hold) { x.globalAlpha = 0.35; x.fillRect(xOf(start + c.windOut / speed), TOP, c.hold / speed * s, FLOOR - TOP); x.globalAlpha = 1; } flag(xOf(start + c.windOut / speed), hue.lamp, 'Wind-up'); }
      for (const h of c.hitOut) { const left = xOf(start + h / speed); if (c.stop) { x.globalAlpha = 0.9; x.fillStyle = hue.text; x.fillRect(left, TOP, Math.max(2, c.stop / speed * s), FLOOR - TOP); x.globalAlpha = 1; } if (!chain) flag(left, hue.red, 'Hit'); }
    };
    if (chain) for (const p of clip.parts) freeze({ windOut: null, stop: p.clip.stop, hitOut: p.clip.hitOut.filter((h) => h <= p.used) }, p.start, p.speed); else freeze(clip, 0, 1);
    x.fillStyle = hue.line; x.fillRect(PAD, FLOOR, W - PAD * 2, 1);
    // your poses
    times.length = 0; if (chain) return; times.push(...editTimes(record())); const off = record()?.on === false;
    if (!times.length) { x.fillStyle = hue.muted; x.fillText('Your poses appear here as you pull.', PAD, ROW); }
    for (const u of times) { const k = xOf(clip.when(u)); x.beginPath(); x.moveTo(k, ROW - 7); x.lineTo(k + 7, ROW); x.lineTo(k, ROW + 7); x.lineTo(k - 7, ROW); x.closePath(); x.fillStyle = hue.cyan; x.strokeStyle = hue.cyan; x.lineWidth = 1.5; if (off) x.stroke(); else x.fill(); }
  }
  function flag(at_, color, label) { ink.fillStyle = color; ink.fillRect(at_ - 1, TOP - 6, 2, FLOOR - TOP + 6); ink.beginPath(); ink.moveTo(at_ - 1, TOP - 8); ink.lineTo(at_ + 9, TOP - 3); ink.lineTo(at_ - 1, TOP + 2); ink.fill(); ink.fillText(label, at_ + 12, TOP - 1); }
  const clockText = [];
  function drawNeedle() {
    const at_ = xOf(a.t); if (at_ === mapped) return; mapped = at_;
    pen.clearRect(0, 0, wide(), HIGH); pen.fillStyle = hue.text; pen.fillRect(at_ - 1, 2, 2, HIGH - 4); pen.beginPath(); pen.arc(at_, 5, 5, 0, 6.2832); pen.fill();
    const f = Math.round(a.t * FPS); if (f !== drawNeedle.f) { drawNeedle.f = f; q('#anTime').textContent = clockText[f] ??= `${(f / FPS).toFixed(2)} s`; }
  }
  const nameFor = (k) => moveList(who.userData.person).find(([m]) => m === k)?.[1] ?? 'Move';

  // Drag the hit, the wind-up or a pose along the strip; anywhere else moves the playhead.
  let slip = null;
  film.addEventListener('pointerdown', (e) => {
    if (e.button || !who) return; const r = film.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, { clip } = a, touch = e.pointerType === 'touch' ? 16 : 9, by = (t) => t != null && Math.abs(xOf(t) - x) < touch;
    let what = 'time', u = 0;
    if (!chain && y > FLOOR + 4) { for (const k of times) if (by(clip.when(k))) { what = 'pose'; u = k; } } else if (!chain) { if (clip.hits.length === 1 && by(clip.hitOut[0])) { what = 'hit'; u = clip.hits[0]; } else if (by(clip.windOut)) { what = 'wind'; u = clip.wind; } }
    slip = { what, u, x, id: e.pointerId, rate: clamp(feelOf().speed, 0.25, 4) * clip.own / scale() }; try { film.setPointerCapture(e.pointerId); } catch { /* already lifted */ }
    pause(true); if (what === 'time') goTo((x - PAD) / scale()); else goTo(clip.when(u));
  });
  film.addEventListener('pointermove', (e) => {
    if (!who) return; const x = e.clientX - film.getBoundingClientRect().left; if (!slip || e.pointerId !== slip.id) return;
    if (slip.what === 'time') { goTo((x - PAD) / scale()); return; }
    const { clip } = a, to = clamp(slip.u + (x - slip.x) * slip.rate, 0, clip.end); if (Math.abs(x - slip.x) < 2 && !slip.on) return; slip.on = true; begin();
    if (slip.what === 'pose') { const next = Math.round(to * 1e4) / 1e4; if (times.some((t) => Math.abs(t - next) < 0.03 && Math.abs(t - (slip.now ?? slip.u)) > 1e-3)) return; shiftKeys(edit(), slip.now ?? slip.u, next); slip.now = next; goTo(clip.when(next)); stale = true; times.length = 0; times.push(...editTimes(record())); return; }
    const f = edit().feel ??= {}; f[slip.what] = Math.round(to * 1e3) / 1e3; clip.retime(); app.actions.seek(a, clip.when(to)); stale = true;
  });
  const drop = (e) => { if (!slip || e.pointerId !== slip.id) return; const on = slip.on; slip = null; if (on) { commit(); show(); } };
  film.addEventListener('pointerup', drop); film.addEventListener('pointercancel', drop); new ResizeObserver(() => { stale = true; }).observe(film);

  /* ------------------------------------------------------------ the panels */

  function show() {                                                // brings every control in line with what is saved
    if (!who) return;
    const p = who.userData.person, e = record(), f = feelOf(), juice = app.juice.lookOf(who), list = moveList(p), loop = list.find(([k]) => k === move)?.[2] === 'loop', set = (s, on) => all(s).forEach((b) => { const yes = on(b); b.classList.toggle('active', yes); b.setAttribute('aria-pressed', String(yes)); });
    q('#anName').textContent = nameOf(who); stale = true;
    q('#anMoves').innerHTML = [['mine', 'Your moves'], ['attack', 'Attacks'], ['loop', 'Basics']].map(([g, title]) => { const rows = list.filter(([, , k]) => k === g); return rows.length ? `<h4>${title}</h4>${rows.map(([k, name]) => `<button type="button" class="an-move${k === move && !chain ? ' active' : ''}" data-move="${esc(k)}">${esc(name)}${!k.startsWith('new:') && touched(p.anim?.clips?.[k]) ? '<i title="Changed by you"></i>' : ''}</button>`).join('')}` : ''; }).join('');
    q('[data-do="remove"]').hidden = !own(); q('#anKeys').hidden = loop; const keys = attacksOf(who); set('[data-slot]', (b) => keys[b.dataset.slot]?.move === move);
    all('[data-page]').forEach((d) => { d.hidden = d.dataset.page !== tab; }); all('[data-tab]').forEach((b) => { b.classList.toggle('active', b.dataset.tab === tab); b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
    // timing
    q('#anLoopNote').hidden = !loop; q('#anOwn').hidden = !own(); if (own()) { if (document.activeElement !== q('#anRename')) q('#anRename').value = e?.name ?? ''; q('[data-feel="len"]').closest('label').hidden = !!e?.base; }
    set('[data-snap]', (b) => +b.dataset.snap === f.snap); set('[data-preset]', (b) => Object.entries(PRESETS[b.dataset.preset]).every(([k, v]) => Math.abs(f[k] - v) < 1e-3));
    for (const [k, v, text] of [['len', e?.len ?? 1, `${(e?.len ?? 1).toFixed(2)} s`], ['hold', Math.round(f.hold * FPS), `${Math.round(f.hold * FPS)} fr`], ['stop', f.stop, `${f.stop} fr`], ['speed', f.speed, `${Math.round(f.speed * 100)}%`]]) { const i = q(`[data-feel="${k}"]`); if (document.activeElement !== i) i.value = v; i.nextElementSibling.textContent = text; }
    q('#anTrail').checked = juice.trail !== false; q('#anShake').checked = juice.shake !== false; q('#anColor').value = juice.color ?? '#6fe9ff';
    // gear
    q('#anSockets').innerHTML = Object.entries(SOCKETS).map(([k, s]) => { const item = app.juice.heldIn(who, k); return `<div class="an-place${k === place ? ' active' : ''}"><button type="button" data-place="${k}" aria-pressed="${k === place}"><b>${s.name}</b><span>${item ? esc(item.userData.name) : 'Empty'}</span></button>${item ? `<button type="button" class="an-x" data-off="${k}" aria-label="Take off: ${esc(item.userData.name)}">&times;</button>` : ''}</div>`; }).join('');
    // combo
    if (tab === 'combo') {
      const steps = p.anim?.combo ?? [];
      q('#anSteps').innerHTML = steps.length ? `<ol>${steps.map((s, i) => `<li data-step="${i}"><div class="an-row"><b>${esc(nameFor(s.id))}</b><button type="button" class="an-x" data-shift="-1" aria-label="Earlier"${i ? '' : ' disabled'}>&uarr;</button><button type="button" class="an-x" data-shift="1" aria-label="Later"${i < steps.length - 1 ? '' : ' disabled'}>&darr;</button><button type="button" class="an-x" data-shift="0" aria-label="Remove">&times;</button></div>
        <label class="lab-slider"><span>Speed</span><input type="range" data-link="speed" min="0.5" max="2" step="0.05" value="${s.speed ?? 1}"><output>${Math.round((s.speed ?? 1) * 100)}%</output></label>
        ${i ? `<label class="lab-slider"><span>Blend in</span><input type="range" data-link="blend" min="0" max="0.3" step="0.01" value="${s.blend ?? 0.08}"><output>${(s.blend ?? 0.08) < 0.005 ? 'Snap' : `${(s.blend ?? 0.08).toFixed(2)} s`}</output></label>` : ''}
        ${i < steps.length - 1 ? `<label class="check" title="Goes to the next move right after the hit"><input type="checkbox" data-link="cancel"${s.cancel !== false ? ' checked' : ''}> Quick chain</label>` : ''}</li>`).join('')}</ol>` : '<p class="note">Line up moves and they play as one chain. Add the first one below, or start with a ready-made one.</p><button type="button" class="btn wide" data-do="starter"><span>Start with a four-hit combo</span></button>';
      const pick = q('#anPick'), was = pick.value; pick.innerHTML = list.filter(([, , g]) => g !== 'loop').map(([k, name]) => `<option value="${esc(k)}">${esc(name)}</option>`).join(''); if (list.some(([k]) => k === was)) pick.value = was; q('[data-do="add"]').disabled = steps.length >= 8;
    }
    // the bar
    set('[data-reach]', (b) => !!+b.dataset.reach === reach); set('[data-scope]', (b) => b.dataset.scope === scope); set('[data-gfx]', (b) => (b.dataset.gfx === 'fast') === (app.graphics?.mode === 'fast'));
    q('#anOn').checked = e?.on !== false; q('#anWeight').value = e?.weight ?? 1; for (const s of ['#anOn', '#anWeight', '[data-do="drop"]', '[data-do="clear"]']) q(s).disabled = chain || !drawn(e);
    ui.classList.toggle('playing', !a.paused); steps_();
  }
  const steps_ = () => { q('[data-do="undo"]').disabled = $('#undoBtn').disabled; q('[data-do="redo"]').disabled = $('#redoBtn').disabled; };

  const looks = (more) => once(() => { anim().juice = { ...app.juice.lookOf(who), ...more }; });
  const feel = (more) => { const e = edit(); e.feel = { ...(e.feel ?? {}), ...more }; if (chain) load(a.t, a.paused); else { a.clip.edit = e; retime(); } };
  const fresh = () => { let k = 1; while (anim().clips?.[`new:${k}`]) k++; return `new:${k}`; };
  const relink = (work) => { once(() => { const p = anim(); p.combo = (p.combo ?? []).map((s) => ({ ...s })); work(p.combo); }); load(0, !comboOf(who.userData.person)); show(); };
  let saving = false, pulls = 0, saves = 0; const clicks = {};       // the counts are for the tutorial
  async function save(kind) {
    if (saving) return; saving = true; const buttons = all('[data-do="glb"], [data-do="fbx"]'), o = who; buttons.forEach((b) => { b.disabled = true; }); pause(true); show(); tell('Building your file...'); await new Promise((r) => setTimeout(r, 40));
    try { const out = await app.gamePack[kind]({ all: false, only: o }); app.saveFile(out.data, `${nameOf(o).replace(/[^\w-]+/g, '_') || 'character'}.${kind}`, kind === 'glb' ? 'model/gltf-binary' : 'application/octet-stream'); saves++; tell(`Saved with ${out.clips} moves. Your poses, timing and gear are in the file.`); } catch (error) { console.error(error); tell(`The export did not work: ${error.message}`); } finally { saving = false; buttons.forEach((b) => { b.disabled = false; }); }
  }
  const jobs = {
    tour: () => { tour.finish(false); tour.start(); }, close: () => close(), glb: () => save('glb'), fbx: () => save('fbx'), undo: () => app.undo(), redo: () => app.redo(), play: () => { pause(!a.paused); show(); },
    new() { begin(); const k = fresh(), num = k.slice(4); (anim().clips ??= {})[k] = { name: `My move ${num}`, len: 1, layer: {}, feel: { hit: 0.5 } }; commit(); choose(k); tell('Move the playhead, pull a pose, and repeat. It glides from pose to pose.'); },
    copy() { begin(); const k = fresh(), was = structuredClone(record() ?? {}), old = nameFor(move); (anim().clips ??= {})[k] = { layer: {}, feel: {}, ...was, name: `${old} copy`.slice(0, 30), ...(own() ? {} : { base: move }) }; commit(); choose(k, a.t); tell('This copy is yours to change.'); },
    remove() { begin(); const p = who.userData.person, gone = move; delete p.anim.clips[gone]; if (p.anim.combo) p.anim.combo = p.anim.combo.filter((s) => s.id !== gone); commit(); choose('slash'); },
    hit() { const u = Math.round(a.clip.at(a.t) * 1e3) / 1e3; once(() => feel({ hit: u, wind: null })); goTo(a.clip.when(u)); },
    plain: () => once(() => { const e = edit(); e.feel = own() && !e.base ? { hit: 0.5 * (e.len ?? 1) } : {}; retime(); }),
    drop() { const u = chain ? 0 : a.clip.at(a.t), k = times.find((t) => Math.abs(t - u) < 0.03); if (chain || k == null) { tell('Put the playhead on a diamond to remove that pose.'); return; } once(() => dropKeys(edit(), k)); },
    clear: () => once(() => { edit().layer = {}; }),
    add: () => relink((c) => c.push({ id: q('#anPick').value, speed: 1, blend: 0.08, cancel: true })),
    starter: () => relink((c) => c.push(...['jab', 'kick', 'uppercut', 'slam'].map((k) => ({ id: k, speed: 1, blend: 0.06, cancel: true })))),
  };
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !who || b.disabled) return; const d = b.dataset;
    if (d.preset) clicks.preset = (clicks.preset ?? 0) + 1; if (d.slot) clicks.slot = (clicks.slot ?? 0) + 1;
    if (d.do) jobs[d.do]();
    else if (d.move) { choose(d.move, 0, false); tell(HELP); } else if (d.tab) { const was = chain; tab = d.tab; if (was || tab === 'combo') load(0, tab !== 'combo' || !comboOf(who.userData.person)); show(); }
    else if (d.gfx) { app.graphics?.set(d.gfx); show(); tell(d.gfx === 'fast' ? 'Performance: smoother, and just as sharp.' : 'Ultra: every effect is on.'); } else if (d.reach) { reach = !!+d.reach; show(); } else if (d.scope) { scope = d.scope; show(); }
    else if (d.snap) once(() => feel({ snap: +d.snap })); else if (d.preset) { once(() => feel({ ...PRESETS[d.preset] })); goTo(0); pause(false); show(); }
    else if (d.slot) once(() => { const p = who.userData.person, had = attacksOf(who); p.attacks = { ...had, [d.slot]: { ...had[d.slot], move } }; });
    else if (d.place) { place = d.place; show(); } else if (d.off) once(() => { const x = app.juice.heldIn(who, d.off); if (x) app.removeObject(x); }); else if (d.gear) once(() => { give(d.gear, who, true, place); app.select(null); });
    else if (d.shift) { const i = +b.closest('[data-step]').dataset.step, by = +d.shift; relink((c) => { const [s] = c.splice(i, 1); if (by) c.splice(i + by, 0, s); }); }
    if (e.detail) document.activeElement?.blur?.();                                   // after a click the keys go back to the timeline
  });
  ui.addEventListener('input', (e) => {
    if (!who) return; const t = e.target, d = t.dataset;
    if (d.feel) { begin(); const v = +t.value; if (d.feel === 'len') { edit().len = v; const f = edit().feel ??= {}; if (f.hit > v) f.hit = v * 0.5; load(Math.min(a.t, v), a.paused); } else feel({ [d.feel]: d.feel === 'hold' ? v / FPS : v }); show(); }
    else if (t.id === 'anWeight') { begin(); edit().weight = +t.value; stale = true; }
    else if (d.link && t.type === 'range') { begin(); const p = anim(), i = +t.closest('[data-step]').dataset.step; p.combo = p.combo.map((s, k) => (k === i ? { ...s, [d.link]: +t.value } : s)); t.nextElementSibling.textContent = d.link === 'speed' ? `${Math.round(t.value * 100)}%` : +t.value < 0.005 ? 'Snap' : `${(+t.value).toFixed(2)} s`; load(a.t, a.paused); }
  });
  ui.addEventListener('change', (e) => {
    if (!who) return; const t = e.target, d = t.dataset;
    if (t.id === 'anTrail') looks({ trail: t.checked }); else if (t.id === 'anShake') looks({ shake: t.checked }); else if (t.id === 'anColor') looks({ color: t.value, trail: true }); else if (t.id === 'anOn') once(() => { edit().on = t.checked; });
    else if (t.id === 'anRename') once(() => { edit().name = t.value.trim().slice(0, 30) || 'My move'; }); else if (d.link === 'cancel') { const i = +t.closest('[data-step]').dataset.step; relink((c) => { c[i].cancel = t.checked; }); }
    else if (t.type === 'range') { commit(); t.blur(); show(); }
  });

  /* ------------------------------------------------------- coming and going */

  function frameView() {                                           // the whole figure in the space the panels leave free
    const tall = app.currentSize(who).y, low = app.worldBox(who).min.y, H = dom.clientHeight || 1, free = Math.max(120, H - 64 - q('.an-strip').offsetHeight - 30), ahead = V3(0, 0, 1).applyQuaternion(who.quaternion).setY(0); if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, 1); ahead.normalize().applyAxisAngle(V3(0, 1, 0), 0.6);
    const unit = tall * 1.3 / free, dist = unit * H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))), shift = (q('.an-strip').offsetHeight - 64) / 2 * unit;
    controls.target.set(who.position.x, low + tall * 0.55 - shift, who.position.z); camera.position.copy(controls.target).addScaledVector(ahead, dist); camera.position.y += dist * 0.12; controls.update();
  }
  function open(o = isPerson(state.selected) ? state.selected : world.children.find(isPerson)) {
    if (who) return;
    if (state.busy || app.isBusy() || state.presenting || app.walking || app.possessed || app.openMap?.driving) { app.toast('Finish what you are doing first, then open Animate.'); return; }
    if (o?.userData.person.seat) { app.toast('Stand them up first. Animate works with someone standing.'); return; }
    if (app.blueprint?.on) $('#blueprintBtn').click();
    if (!o) {
      app.pushUndo(); const person = { ...window.TechSparxHumans.newcomer('adult'), detail: 1 };
      o = app.addObject(makePerson(person), 'Person', { person }); o.position.set(0, app.currentSize(o).y / 2, 0); o.updateMatrixWorld(true); app.revision++;
    }
    app.closers.forEach((c) => { if (c !== close) c(); });
    saved = { at: camera.position.clone(), to: controls.target.clone(), near: controls.minDistance, tool: state.tool, clean: app.cleanView };
    app.select(null); app.npc?.stop?.(o); app.humans?.setLook?.(o, null);
    who = o; id = o.userData.id; app.sit.held = o; app.animator.person = o; app.cleanView = true; controls.minDistance = 0.8; state.tool = 'animate'; dom.style.cursor = '';
    ui.hidden = false; document.body.classList.add('in-animator'); button.classList.add('active'); button.setAttribute('aria-pressed', 'true');
    tab = 'timing'; if (!keysOf(o.userData.person, move)) move = 'slash';
    load(0, false); show(); tell(HELP); requestAnimationFrame(() => { if (who) frameView(); }); tour.first();
  }
  function close() {
    if (!who) return;
    tour.finish(false);
    if (held) { app.cancelGesture(); letGo(true); } if (before) commit(); if (slip) slip = null;
    const o = who; who = a = hover = null; app.sit.held = null; app.animator.person = null; points.visible = skeleton.visible = false;
    ui.hidden = true; document.body.classList.remove('in-animator'); button.classList.remove('active'); button.setAttribute('aria-pressed', 'false');
    camera.position.copy(saved.at); controls.target.copy(saved.to); controls.minDistance = saved.near; app.cleanView = saved.clean; controls.update(); app.setTool(saved.tool);
    if (o.parent === world) { app.actions.stop(o); app.npc?.settle?.(o); app.select(o); }
  }
  let rev = -1;
  app.frameHooks.push(() => {
    if (!who) return;
    if (who.parent !== world) {                                    // Undo and Redo build everyone again
      const o = app.byId(id); if (!isPerson(o)) { close(); return; }
      const { t, paused } = a; before = null; who = o; app.sit.held = o; app.animator.person = o; load(t, paused); show();
    } else if (app.actions.of(who) !== a) load(a.t, a.paused);
    if (state.selected) app.select(null);
    if (rev !== app.revision) { rev = app.revision; steps_(); }
    const seen = mark(); skeleton.visible = seen; points.visible = seen;
    if (pointer.fresh && !held && seen) { pointer.fresh = false; const h = pointer.touch || app.gestureType() ? null : find(pointer.x, pointer.y, false); if (h !== hover) { hover = h; dom.style.cursor = h ? 'grab' : ''; tell(h ? h.label : HELP); } }
    if (stale) drawStrip();
    drawNeedle();
  });
  // while it is open the keys belong to it, apart from Undo, Redo and Tab
  window.addEventListener('keydown', (e) => {
    if (!who || e.key === 'Tab') return;
    const t = e.target, typing = t.matches?.('input[type="text"], select');
    if (((e.ctrlKey || e.metaKey) && /^[zysr]$/i.test(e.key)) || e.key === 'F5') { if (held) e.stopImmediatePropagation(); return; }
    if (e.key === 'Escape') { e.stopImmediatePropagation(); if (typing) t.blur(); else if (tour.on && !held) tour.finish(); else if (held) { app.cancelGesture(); letGo(true); } else close(); return; }
    if (typing || ((e.key === ' ' || e.key === 'Enter') && t.matches?.('button, input')) || (e.key.startsWith('Arrow') && t.matches?.('input'))) { if (!ui.contains(t)) e.stopImmediatePropagation(); return; }
    e.stopImmediatePropagation(); if (e.ctrlKey || e.metaKey || held) return;
    if (e.key === ' ') { e.preventDefault(); jobs.play(); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const s = (a.clip.snap || 1) / FPS; goTo((Math.round(a.t / s) + (e.key === 'ArrowLeft' ? -1 : 1)) * s); show(); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); jobs.drop(); }
  }, true);
  ui.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); });
  app.closers.push(close);

  const button = Object.assign(document.createElement('button'), { type: 'button', id: 'animateBtn', textContent: 'Animate' });
  button.dataset.tip = 'Pull someone into poses, time their attacks and build combos.'; button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => (who ? close() : open())); $('#viewSwitch .duo').append(button);
  const enter = Object.assign(document.createElement('button'), { type: 'button', className: 'btn wide accent', innerHTML: '<span>Animate</span>' });
  enter.addEventListener('click', () => open(state.selected)); $('#personBox h3').after(enter);
  /* ------------------------------------------- what the tutorial sees and does */

  const seenNow = { clicks }, ring = { left: 0, top: 0, right: 0, bottom: 0, width: 88, height: 88, away: 'left' };
  const tour = initAnimateTour(app, {
    ui,
    now() { if (!who) return null; return Object.assign(seenNow, { move, own: own(), paused: a.paused, u: chain ? -1 : a.clip.at(a.t), held: !!held, pulls, saves }); },
    seek(u) { if (chain) { tab = 'timing'; load(); } goTo(a.clip.when(u)); show(); },
    hand() {                                                       // a square on the screen around the right hand, and the side the body is not on
      if (!points.visible) return null; const r = dom.getBoundingClientRect(), h = HANDLES[1]; vA.copy(h.p).project(camera); vB.copy(HANDLES[9].p).project(camera);
      const x = r.left + (vA.x + 1) / 2 * r.width, y = r.top + (1 - vA.y) / 2 * r.height;
      return { ...ring, left: x - 44, right: x + 44, top: y - 44, bottom: y + 44, away: vA.x < vB.x ? 'left' : 'right' };
    },
    pose(u, l) {                                                   // sets the right arm, just as a pull would
      if (chain) return; pause(true); begin(); const x = edit(), t = a.clip.at(a.t); x.on = true; x.weight = 1; a.clip.sampleAt(t, base, false);
      put = { armL: poser(x, 'armL', t, a.clip.end, 'here', own() && !x.base ? 99 : undefined) }; setLimb('armL', upper.fromArray(u).normalize(), lower.fromArray(l).normalize()); put = {}; pulls++; commit(); show();
    },
  });
  app.animator = { open, close, tour, person: null, get on() { return !!who; } };
  app.commands?.push({ name: 'Animate: poses, timing and combos', run: () => open() }, { name: 'Animate tutorial: make your first move', run: () => { open(); setTimeout(() => tour.start(), 300); } }, { name: 'Graphics: Performance', run: () => { app.graphics?.set('fast'); app.toast('Graphics: Performance'); } }, { name: 'Graphics: Ultra', run: () => { app.graphics?.set('high'); app.toast('Graphics: Ultra'); } });
}
