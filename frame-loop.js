// The heartbeat of the 3D view: one loop that makes no garbage of its own, prepares every shader before the
// curtain goes up, measures what the graphics card really spends, and decides how many pixels to draw.
//
// Sharpness stays at your screen's own pixels: drawing fewer blurs the picture. Only when every effect has already
// stepped down and a frame still takes over 20 ms does it draw 85% and then 70% of them, and goes back when it can. When the
// graphics card has plenty of time to spare it draws up to twice as many and folds them together, which
// smooths edges and fine texture. The moment a frame costs too much, those extra pixels are the first to go;
// only then do effects step down (studio.js).

import * as THREE from 'three';

const SPARE_LAYER = 29;            // the layer that marks glossy things (engine-peak-glsl.js)
const BUDGET = 16.6;               // milliseconds for 60 pictures a second
const FLOOR = 20;                  // and for 50, which is as slow as it may get before the picture gives way

/* ------------------------------------------------------------ no needless work */

// Three habits make Three.js check every material again on every frame, thousands of short texts a second:
// lights that come and go between two passes, see-through two-sided things drawn in two turns,
// and one shadow material taking turns between bodies that bend and things that do not.
export const bodyShadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
const tidyOne = (o) => {
  if (o.isLight) o.layers.enable(SPARE_LAYER);                         // every pass sees the same lights
  const m = o.material;
  if (m?.isMeshBasicMaterial && m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true;      // unlit: both turns look the same
  if (o.isSkinnedMesh && !o.customDepthMaterial && m && !Array.isArray(m) && !m.alphaTest && !m.alphaMap && !m.map) o.customDepthMaterial = bodyShadow;
};

/* ---------------------------------------------------------- the graphics card's time */

function stopwatch(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension?.('EXT_disjoint_timer_query_webgl2'), N = 5;
  if (!ext || !gl.createQuery) return { ms: 0, start() {}, stop() {} };
  const q = Array.from({ length: N }, () => gl.createQuery());
  let head = 0, tail = 0, busy = false;
  const watch = {
    ms: 0,                         // smoothed; 0 until known
    start() {
      while (tail < head && gl.getQueryParameter(q[tail % N], gl.QUERY_RESULT_AVAILABLE)) {
        const ms = gl.getQueryParameter(q[tail % N], gl.QUERY_RESULT) / 1e6;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms > 0 && ms < 500) watch.ms = watch.ms ? watch.ms + (ms - watch.ms) * 0.08 : ms;
        tail++;
      }
      if (head - tail < N) { gl.beginQuery(ext.TIME_ELAPSED_EXT, q[head % N]); busy = true; }
    },
    stop() { if (busy) { gl.endQuery(ext.TIME_ELAPSED_EXT); head++; busy = false; } },
  };
  return watch;
}

/* --------------------------------------------------------- how many pixels to draw */

function sharpness(app, watch) {
  const { renderer } = app;
  let extra = false, good = 0, slow = 0, retry = 0, fails = 0, less = 1, heavy = 0, light = 0;
  let screen = window.devicePixelRatio;
  const native = () => Math.min(window.devicePixelRatio || 1, 2);
  const apply = () => { const r = extra ? native() * 2 : native() * less; if (renderer.getPixelRatio() !== r) { renderer.setPixelRatio(r); app.graphics?.resize?.(); watch.ms = 0; } };
  const self = {
    get extra() { return extra; },
    get less() { return less; },
    get ratio() { return renderer.getPixelRatio(); },
    // Slow frames: give back the extra pixels first. True when that was possible.
    relax(now) { if (!extra) return false; extra = false; fails++; retry = now + (fails > 1 ? 6e5 : 6e4); good = slow = 0; apply(); return true; },
    tick(now, dt) {
      if (screen !== window.devicePixelRatio) { screen = window.devicePixelRatio; extra = false; good = 0; apply(); }      // moved to another screen, or zoomed
      // Exactly two by two pixels fold into one without any softness, so only ordinary screens (ratio 1) get the extra ones: 1.0 to 2.0.
      const g = app.graphics, ms = watch.ms || dt;
      if (!app.holdStill && !document.hidden) {
        heavy = ms > FLOOR && (!g || g.lightest) && less > 0.7 ? heavy + 1 : Math.max(0, heavy - 2); light = less < 1 && ms < BUDGET * 0.6 && dt < FLOOR ? light + 1 : 0;
        if (heavy > 40) { less = less > 0.9 ? 0.85 : 0.7; heavy = light = 0; apply(); return; }
        if (light > 420) { less = less < 0.8 ? 0.85 : 1; light = 0; apply(); return; }
      }
      const may = native() === 1 && !!g && g.mode !== 'fast' && g.rich && !app.openMap && !app.holdStill && !document.hidden && watch.ms > 0;
      if (extra) {
        if (!may && !app.holdStill) { extra = false; good = 0; apply(); return; }
        slow = watch.ms > BUDGET * 0.8 || dt > BUDGET * 1.25 ? slow + 1 : Math.max(0, slow - 2);
        if (slow > 24) self.relax(now);
      } else {
        good = may && now > retry && watch.ms < BUDGET * 0.2 && dt < BUDGET * 1.25 ? good + 1 : Math.max(0, good - 4);
        if (good > 240) { extra = true; good = slow = 0; apply(); }
      }
    },
  };
  return self;
}

/* ------------------------------------------------------- shaders before the curtain */

// What is in the scene is prepared before it is shown. Never holds the app back for longer than `most` milliseconds.
const samples = new THREE.Group();
export async function warmUp(app, most = 2500) {
  app.scene.traverse(tidyOne);
  const { renderer, scene, camera } = app, was = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(picture(app));
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(was);
    await Promise.race([ready, pause(most)]);
  } catch (error) { renderer.setRenderTarget(was); console.warn('frame-loop: shaders are prepared as they are needed', error); }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const picture = (app) => (app.graphics?.level === 0 ? null : app.graphics?.composer?.readBuffer ?? null);       // what the scene is drawn into: shaders differ between that and the screen

// While the app is in use things may be deleted at any moment, which compileAsync cannot take. So the work is only
// started here, and the list of programs says when the graphics card has finished it.
function begin(app, what, target, fog) {
  const { renderer, scene, camera } = app, was = renderer.getRenderTarget(), air = scene.fog;
  try { renderer.setRenderTarget(target); scene.fog = fog; renderer.compile(what, camera, what === scene ? null : scene); }
  catch (error) { console.warn('frame-loop: shaders are prepared as they are needed', error); }
  finally { scene.fog = air; renderer.setRenderTarget(was); }
}
async function finished(renderer, most) {
  for (const end = performance.now() + most; performance.now() < end && !renderer.info.programs.every((p) => p.isReady());) await pause(30);
}

// After the reveal: one sample of each kind of thing you are likely to add, a little at a time, with haze in the air
// (lens.js turns it on once there is something to look at) and without.
async function warmLater(app) {
  const haze = app.scene.fog ?? new THREE.FogExp2(0x8899aa, 0.011);
  await pause(300);
  for (const make of app.warmHooks ?? []) {
    try { samples.add(...make()); } catch (error) { console.warn('frame-loop: no sample', error); }
    await pause(60);
  }
  // started one by one so no frame is held up for long; the graphics card then builds them side by side
  for (const fog of [haze, null]) for (const what of [...samples.children, app.scene]) { begin(app, what, picture(app), fog); await pause(20); }
  await finished(app.renderer, 15000);
  app.frame.warm = true;
}

// The lightest graphics step draws straight to the screen, which needs its own set of shaders. They are built
// in the background while the step before it carries on, instead of freezing the view for seconds.
export async function warmPlain(app) {
  begin(app, app.scene, null, app.scene.fog);
  begin(app, samples, null, app.scene.fog);
  await finished(app.renderer, 15000);
}

/* ----------------------------------------------------------------------- the loop */

export function startLoop(app, { update, draw }) {
  const { renderer, scene } = app, watch = stopwatch(renderer), sharp = sharpness(app, watch);
  let last = performance.now(), beat = 0;
  app.frame = { watch, sharp, dt: 0 };
  warmLater(app);
  renderer.setAnimationLoop((now) => {
    if (app.paused) { last = now; return; }               // a full-screen studio of its own is open (actor-studio.js)
    const took = now - last, dt = Math.max(1e-5, Math.min(Math.max(took, 0) / 1000, 1 / 30) * (app.timeScale ?? 1));      // timeScale: slow motion (play-runtime.js)
    last = now;
    app.frame.dt = dt;
    if (beat++ % 90 === 0) scene.traverse(tidyOne);       // things added since
    update(dt, now / 1000);
    watch.start();
    try { draw(); } finally { watch.stop(); }
    sharp.tick(now, took);
  });
}
