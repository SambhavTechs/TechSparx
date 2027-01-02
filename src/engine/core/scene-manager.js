// One loop, one scene at a time. Leaving a workspace frees everything it made, so
// nothing from the last one can show up in, or slow down, the next.
import * as THREE from 'three/webgpu';
import { Pipeline } from './aaaa-pipeline.js';
import { STEP } from '../rage/physics-world.js';

/** Frees every geometry, material and texture under an object, once each. */
export function disposeTree(root, keep = new Set()) {
  const seen = new Set(), free = (x) => { if (x && !seen.has(x) && !keep.has(x)) { seen.add(x); x.dispose?.(); } };
  root.traverse((o) => {
    free(o.geometry); o.skeleton?.dispose?.(); if (o.isInstancedMesh || o.isBatchedMesh || o.isLight) o.dispose?.();
    for (const m of [o.material].flat()) if (m) { for (const v of Object.values(m)) if (v?.isTexture) free(v); free(m); }
  });
  root.clear(); return seen.size;
}

/**
 * What a workspace gives the page. `items` fill the library, `fields()` fill Part
 * Settings for whatever is selected, `state()`/`apply()` go to and from Unreal and
 * saved files.
 */
export class Workspace {
  constructor(engine) { this.engine = engine; this.scene = new THREE.Scene(); this.items = []; this.selected = null; this.look = {}; this.say = () => {}; this.changed = () => {}; this.past = []; this.future = []; }
  fields() { return []; }
  state() { return {}; }
  apply() {}
  select(thing) { this.selected = thing; this.changed(); }
  /** Call before a change so Undo can bring this moment back. */
  mark() { this.past.push(JSON.stringify(this.state())); if (this.past.length > 60) this.past.shift(); this.future = []; }
  undo() { return this.travel(this.past, this.future); }
  redo() { return this.travel(this.future, this.past); }
  travel(from, to) { if (!from.length) return false; to.push(JSON.stringify(this.state())); this.select(null); this.apply(JSON.parse(from.pop())); this.changed(); return true; }
  dispose() {}
}

export class SceneManager {
  constructor(engine, { onFrame = () => {}, onNotice = () => {}, auto = true } = {}) {
    Object.assign(this, { engine, onFrame, onNotice, auto, makers: new Map(), current: null, name: '', left: 0, last: 0, slow: 0, frames: 0, ticket: 0, paused: false });
    this.pipeline = new Pipeline(engine, (_, level) => onNotice(level === 'plain' ? 'Effects are off: this graphics driver could not run them.' : 'Some effects were switched off to suit this graphics driver.'));
    this.shot = { sun: null, sunPower: 0, focus: 6 };                                                // one object and one function, used by every frame
    this.draw = () => { const w = this.current, s = this.shot; s.sun = w.world?.direction ?? null; s.sunPower = w.world?.sunPower ?? 0; s.focus = w.view.focus; this.pipeline.render(s); };
    this.unfit = engine.onResize((w, h) => this.current?.view.aspect(w, h));
    engine.renderer.setAnimationLoop((t) => this.tick(t));
  }
  register(name, make) { this.makers.set(name, make); }
  async show(name) {
    if (!this.makers.has(name)) throw new Error(`There is no workspace called ${name}.`);
    const ticket = ++this.ticket; this.close(); this.name = name;
    const next = await this.makers.get(name)(this.engine);
    try { await next.load?.(); } catch (error) { next.dispose(); disposeTree(next.scene); throw error; }
    if (ticket !== this.ticket) { next.dispose(); disposeTree(next.scene); return null; }        // another one was asked for meanwhile
    this.current = next; this.left = 0; this.failures = 0; next.view.aspect(this.engine.size.x, this.engine.size.y); next.view.update(0);
    this.pipeline.show(next.scene, next.view.camera, next.look); return next;
  }
  close() { const was = this.current; this.current = null; this.pipeline.dispose(); if (!was) return; was.view.dispose(); was.dispose(); disposeTree(was.scene); }
  /** Rebuild the picture at another quality level. The workspace is made again, as its materials depend on it. */
  async quality(tier, auto = false) { this.auto = auto; this.engine.setTier(tier); this.pipeline.plain = false; const state = this.current?.state?.(); const w = await this.show(this.name); if (w && state) w.apply?.(state); return w; }
  tick(time) {
    const dt = Math.min(0.1, Math.max(0, (time - (this.last || time)) / 1000)); this.last = time;
    const w = this.current; if (!w || this.paused) return;
    try {
      this.left = Math.min(this.left + dt, STEP * 5);
      while (this.left >= STEP) { w.step?.(STEP); this.left -= STEP; }
      w.update?.(dt); w.view.update(dt); this.failures = 0;
    } catch (error) { if (++this.failures <= 3) console.error('This frame was skipped:', error); if (this.failures === 3) this.onNotice('Something in this workspace stopped. The view still works.'); w.view.update(dt); }
    if (w.drawFrame) w.drawFrame(this.draw); else this.draw();
    this.onFrame(dt, w); this.watch(dt);
  }
  /** Too slow for a few seconds: lower the effects one level. Never the resolution. */
  watch(dt) {
    if (!this.auto || document.hidden || dt <= 0) return;
    this.frames++; if (this.frames < 90) return;                                                  // shaders are still being built
    this.slow = this.slow * 0.97 + dt * 0.03;
    if (this.frames > 260 && this.slow > 0.05 && this.engine.tier.name !== 'low') { const next = this.engine.tier.name === 'high' ? 'mid' : 'low'; this.frames = 0; this.slow = 0; this.onNotice('Using lighter effects so it runs smoothly.'); this.quality(next, true).catch((e) => console.error(e)); }
  }
  dispose() { this.engine.renderer.setAnimationLoop(null); this.ticket++; this.close(); this.unfit(); }
}
