// Scanned Face: a full-screen studio for the scanned actor (actor.js). It has its own small renderer, so the main
// 3D view pauses while it is open and both never fight over the graphics card. Closing it gives everything back.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadActor } from './actor.js';

const both = (values) => Object.fromEntries(Object.entries(values).flatMap(([k, v]) => (k.endsWith('*') ? [[k.replace('*', '_L'), v], [k.replace('*', '_R'), v]] : [[k, v]])));
export const MOODS = {
  Calm: {},
  Happy: both({ 'mouthSmile*': 0.75, 'cheekSquint*': 0.55, 'eyeSquint*': 0.3, 'mouthDimple*': 0.25, 'browOuterUp*': 0.1 }),
  Laughing: both({ 'mouthSmile*': 0.9, 'cheekSquint*': 0.8, 'eyeSquint*': 0.6, 'mouthUpperUp*': 0.35, jawOpen: 0.38, 'browInnerUp*': 0.15 }),
  Surprised: both({ 'browInnerUp*': 0.85, 'browOuterUp*': 0.8, 'eyeWide*': 0.8, jawOpen: 0.35, mouthFunnel: 0.2 }),
  Angry: both({ 'browDown*': 0.95, 'noseSneer*': 0.5, 'eyeSquint*': 0.45, 'mouthPress*': 0.5, 'mouthFrown*': 0.35 }),
  Sad: both({ 'browInnerUp*': 0.8, 'mouthFrown*': 0.7, mouthShrugLower: 0.4, 'eyeSquint*': 0.15, 'eyeLookDown*': 0.2 }),
  Disgusted: both({ 'noseSneer*': 0.9, 'mouthUpperUp*': 0.55, 'browDown*': 0.6, 'eyeSquint*': 0.4, 'mouthFrown*': 0.3 }),
  Doubtful: both({ browOuterUp_L: 0.9, browInnerUp_L: 0.4, browDown_R: 0.7, eyeSquint_R: 0.4, mouthLeft: 0.35, 'mouthPress*': 0.3 }),
};
const SECTIONS = [['Brows', /^brow/], ['Eyes', /^eye/], ['Cheeks and nose', /^(cheek|nose)/], ['Jaw', /^jaw/], ['Mouth', /^mouth/]];
const plain = (name) => name.replace(/_[LR]$/, '').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/* ------------------------------------------------------------------- the light */

// A photo studio built from glowing panels, photographed from the middle into a 512-pixel surround picture.
function studioLight(renderer) {
  const room = new THREE.Scene(), box = new THREE.BoxGeometry(), used = [];
  const panel = (brightness, tint, at, size, side = THREE.FrontSide) => {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(brightness), side });
    const mesh = new THREE.Mesh(box, material);
    mesh.position.set(...at); mesh.scale.set(...size);
    if (side === THREE.FrontSide) mesh.lookAt(0, 0, 0);
    used.push(material); room.add(mesh);
  };
  panel(0.10, 0xaeb6c4, [0, 0, 0], [12, 8, 12], THREE.BackSide);
  panel(9, 0xfff1e2, [-3.4, 2.6, 3.6], [2.4, 3.2, 0.05]);         // big soft window beside the camera
  panel(2.2, 0xdfeaff, [4.6, 0.8, 2.4], [1.6, 3.4, 0.05]);        // weaker cool fill
  panel(7, 0xeaf2ff, [3.0, 2.4, -4.2], [0.9, 3.4, 0.05]);         // strips behind, for the edge of the face
  panel(5, 0xfff3e6, [-3.6, 1.8, -4.0], [0.7, 3.0, 0.05]);
  panel(1.6, 0xffffff, [0, 3.9, 0.5], [4, 3, 0.05]);
  panel(0.5, 0xffd9c4, [0, -3.6, 2.0], [4, 3, 0.05]);
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.1, 30, cube);
  eye.update(renderer, room);
  const maker = new THREE.PMREMGenerator(renderer), soft = maker.fromCubemap(cube.texture);
  maker.dispose(); cube.dispose(); box.dispose();
  for (const m of used) m.dispose();
  return soft;
}

/* ------------------------------------------------------------------ the picture */

// The scene is drawn once in full brightness range, then turned into screen colours. See-through layers such as the
// wet film on the eye only add up correctly before that step.
function screen(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const material = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: target.texture } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `uniform sampler2D tScene; varying vec2 vAt;
      void main() {
        vec2 c = vAt - 0.5;
        gl_FragColor = vec4( texture2D( tScene, vAt ).rgb * ( 1.0 - 0.75 * smoothstep( 0.08, 0.62, dot( c, c ) ) ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const g = new THREE.BufferGeometry();                           // one triangle that covers the screen
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(g, material), flat = new THREE.Camera();
  quad.frustumCulled = false;
  return {
    target,
    draw(scene, camera) {
      renderer.setRenderTarget(target); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.render(quad, flat);
    },
    dispose() { target.dispose(); material.dispose(); g.dispose(); },
  };
}

/* ------------------------------------------------------------------- the panel */

const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

let open = null;

export async function openActorStudio(app) {
  if (open) return;
  const canvas = make('canvas', { ariaLabel: 'A scanned human face. Drag to look around it.' });
  const status = make('p', { className: 'actor-status', textContent: 'Loading the face (5 MB)…' });
  status.setAttribute('role', 'status');
  const stats = make('p', { className: 'actor-stats' });
  const panel = make('div', { className: 'actor-panel' });
  const leave = make('button', { className: 'btn', type: 'button', textContent: 'Close' });
  const dialog = make('dialog', { className: 'actor-studio' }, make('div', { className: 'actor-view' }, canvas, status, stats), panel);
  dialog.setAttribute('aria-label', 'Scanned Face');
  panel.append(make('header', {}, make('h2', { textContent: 'Scanned Face' }), leave));
  document.body.append(dialog);

  const undo = [];                                                // everything to give back, last first
  let closed = false;
  const wasPaused = app.paused;
  app.paused = true;
  const close = () => {
    if (closed) return;
    closed = true;
    for (const step of undo.reverse()) { try { step(); } catch (error) { console.warn('actor-studio: closing', error); } }
    dialog.remove();
    app.paused = wasPaused;
    open = null;
  };
  open = { close };
  leave.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', close);
  dialog.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });       // the main view's shortcuts stay out of it
  dialog.showModal();

  try {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    undo.push(() => { renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss(); });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(22, 1, 0.05, 10);
    scene.background = new THREE.Color(0x24272d);
    const light = studioLight(renderer);
    undo.push(() => light.dispose());
    scene.environment = light.texture;
    scene.environmentIntensity = 0.6;

    const key = new THREE.DirectionalLight(0xfff0e0, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -0.21, right: 0.21, top: 0.21, bottom: -0.21, near: 0.4, far: 1.7 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.0015;
    key.target.position.set(0, -0.02, 0);
    const rim = new THREE.DirectionalLight(0xdbe8ff, 1.6);
    rim.position.set(0.8, 0.5, -0.9);
    scene.add(key, key.target, rim);
    undo.push(() => key.dispose());
    const turnKey = (degrees) => { const a = degrees * Math.PI / 180; key.position.set(Math.sin(a) * 0.85, 0.5, Math.cos(a) * 0.85); };
    turnKey(-42);

    const output = screen(renderer);
    undo.push(() => output.dispose());
    const orbit = new OrbitControls(camera, canvas);
    undo.push(() => orbit.dispose());
    Object.assign(orbit, { enableDamping: true, enablePan: false, minDistance: 0.3, maxDistance: 3, minPolarAngle: 0.9, maxPolarAngle: 1.85 });
    orbit.target.set(0, -0.012, 0.02);
    camera.position.set(0.17, 0.02, 1.0);

    const resize = () => {
      const w = canvas.parentElement.clientWidth || 1, h = canvas.parentElement.clientHeight || 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      output.target.setSize(canvas.width, canvas.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const watcher = new ResizeObserver(resize);
    watcher.observe(canvas.parentElement);
    undo.push(() => watcher.disconnect());
    resize();

    const actor = await loadActor(renderer);
    if (closed) { actor.dispose(); return; }
    undo.push(() => actor.dispose());
    scene.add(actor.root);
    renderer.setRenderTarget(output.target);                      // shaders differ between a target and the screen
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await ready;
    if (closed) return;

    /* ---- controls */

    const wanted = Object.fromEntries(actor.expressions.map((n) => [n, 0])), now = { ...wanted }, sliders = {};
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const life = { blink: true, follow: true, together: true };
    const mirror = (n) => (/_[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : null);
    const want = (name, value) => {
      wanted[name] = value;
      if (sliders[name]) sliders[name].value = value;
    };
    const mood = (values) => { for (const n of actor.expressions) want(n, values[n] ?? 0); };

    const moods = make('div', { className: 'actor-moods' });
    for (const [name, values] of Object.entries(MOODS)) {
      const b = make('button', { className: 'btn', type: 'button', textContent: name });
      b.addEventListener('click', () => mood(values));
      moods.append(b);
    }
    const tick = (label, on, change) => {
      const input = make('input', { type: 'checkbox', checked: on });
      input.addEventListener('change', () => change(input.checked));
      return make('label', { className: 'actor-tick' }, input, label);
    };
    const slide = (label, min, max, step, value, change) => {
      const input = make('input', { type: 'range', min, max, step, value });
      input.addEventListener('input', () => change(Number(input.value)));
      return [make('label', { className: 'actor-slide' }, make('span', { textContent: label }), input), input];
    };
    const detail = make('select', {}, ...[['auto', 'Automatic'], ['0', 'Full'], ['1', 'Middle'], ['2', 'Far away']].map(([value, textContent]) => make('option', { value, textContent })));
    detail.addEventListener('change', () => actor.keepLevel(detail.value === 'auto' ? null : Number(detail.value)));
    panel.append(moods,
      tick('Blink', life.blink, (v) => { life.blink = v; }),
      tick('Eyes follow the pointer', life.follow, (v) => { life.follow = v; }),
      tick('Move left and right together', life.together, (v) => { life.together = v; panel.classList.toggle('both', !v); }),
      slide('Light direction', -150, 150, 1, -42, turnKey)[0],
      slide('Pupil size', 0.6, 1.7, 0.01, 1, (v) => { actor.pupil = v; })[0],
      make('label', { className: 'actor-slide' }, make('span', { textContent: 'Detail' }), detail));
    for (const [title, test] of SECTIONS) {
      const box = make('details', {}, make('summary', { textContent: title }));
      for (const name of actor.expressions.filter((n) => test.test(n))) {
        const side = name.endsWith('_L') ? 'left' : name.endsWith('_R') ? 'right' : '';
        const [row, input] = slide(plain(name), 0, 1, 0.01, 0, (v) => { want(name, v); const other = mirror(name); if (other && life.together) want(other, v); });
        if (side) row.firstChild.append(make('i', { textContent: ` ${side}` }));
        if (side === 'right') row.classList.add('second');
        sliders[name] = input;
        box.append(row);
      }
      panel.append(box);
    }
    panel.append(make('p', { className: 'note', textContent: `The face, eyes, teeth, lashes and all 53 expressions are real 3D scans (ICT-FaceKit, © 2020 USC Institute for Creative Technologies, MIT License). ${actor.scanned.length ? 'Its skin pictures are scanned too.' : 'Its skin and eye colours are painted.'}` }));

    /* ---- every frame */

    const pointer = { x: 0, y: 0 }, gaze = { x: 0, y: 0, dartX: 0, dartY: 0 };
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = (e.clientX - r.left) / r.width * 2 - 1;
      pointer.y = 1 - (e.clientY - r.top) / r.height * 2;
    });
    const gazeNames = actor.expressions.filter((n) => n.startsWith('eyeLook'));
    const turned = new THREE.Vector3();
    let last = performance.now(), blinkAt = last + 1500, dartAt = last + 900, frames = 0, counted = last;
    renderer.setAnimationLoop((time) => {
      const t = performance.now(), dt = Math.min((t - last) / 1000, 0.05);
      last = t;
      const ease = 1 - Math.exp(-dt * 11);
      for (const n of actor.expressions) {
        const d = wanted[n] - now[n];
        now[n] = Math.abs(d) < 0.001 ? wanted[n] : now[n] + d * ease;
        actor.set(n, now[n]);
      }
      if (life.follow && gazeNames.every((n) => wanted[n] === 0)) {
        if (t > dartAt) { gaze.dartX = (Math.random() - 0.5) * 0.09; gaze.dartY = (Math.random() - 0.5) * 0.06; dartAt = t + 500 + Math.random() * 1900; }
        // towards the camera first, then to where the pointer is on the screen
        turned.copy(camera.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -actor.root.rotation.y);
        const yaw = Math.atan2(turned.x, turned.z), pitch = Math.atan2(turned.y - 0.035, Math.hypot(turned.x, turned.z));
        const aimX = Math.max(-0.9, Math.min(0.9, yaw / 0.52 + pointer.x * 0.45 + gaze.dartX)), aimY = Math.max(-0.8, Math.min(0.8, pitch / 0.44 + pointer.y * 0.35 + gaze.dartY));
        const quick = 1 - Math.exp(-dt * 24);                     // eyes jump, they do not glide
        gaze.x += (aimX - gaze.x) * quick; gaze.y += (aimY - gaze.y) * quick;
        actor.look(gaze.x, gaze.y);
      }
      if (life.blink) {
        const into = t - blinkAt;                                 // shut in 70 ms, held 30, open in 150
        if (into > 250) blinkAt = t + (Math.random() < 0.15 ? 120 : 1800 + Math.random() * 3800);
        else if (into > 0) {
          const shut = into < 70 ? into / 70 : into < 100 ? 1 : 1 - (into - 100) / 150;
          for (const n of ['eyeBlink_L', 'eyeBlink_R']) actor.set(n, Math.max(now[n], shut * shut * (3 - 2 * shut)));
        }
      }
      if (!calm) actor.root.rotation.set(Math.sin(time * 0.00071) * 0.010, Math.sin(time * 0.00043) * 0.022, Math.sin(time * 0.00057) * 0.007);
      orbit.update(dt);
      actor.update(camera, canvas.height);
      renderer.info.reset();
      output.draw(scene, camera);
      frames++;
      if (t - counted > 1000) {
        stats.textContent = `${Math.round(frames * 1000 / (t - counted))} frames a second, ${Math.round(actor.triangles).toLocaleString('en')} triangles`;
        frames = 0; counted = t;
      }
    });
    status.hidden = true;
  } catch (error) {
    if (closed) return;
    console.error('actor-studio.js', error);
    status.textContent = 'The face could not be loaded. Check your connection, then close this and open it again.';
  }
}
