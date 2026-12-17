// The modifier stack: changes that can be switched off, reordered or removed at any time,
// because the shape underneath is kept as it was.
//   Subdivision  splits and smooths, rounding the whole shape
//   Bevel        softens the edges and corners (by smoothing, so it rounds rather than cuts a flat chamfer)
//   Mirror       a flipped copy next to it
//   Array        a row of copies
//   Solidify     hollow walls of an even thickness (optionally open on top, for cups and trays)

import * as THREE from 'three';
import { centerGeometry } from './geometry.js';
import { toSoup, toGeometry, subdivide, smooth, mirrorSoup, arraySoup, solidifySoup, boxOf } from './meshops.js';

const MAX_TRIS = 400000;
const TYPES = {
  subdiv: { label: 'Subdivision', tip: 'Splits every face and smooths it, so the shape turns round and soft.',
    fields: [{ key: 'levels', label: 'Levels', min: 1, max: 3, step: 1, value: 1 }] },
  bevel: { label: 'Bevel', tip: 'Rounds off the sharp edges and corners.',
    fields: [{ key: 'amount', label: 'Roundness', min: 1, max: 10, step: 1, value: 3 }, { key: 'detail', label: 'Detail', min: 1, max: 3, step: 1, value: 2 }] },
  mirror: { label: 'Mirror', tip: 'Adds a flipped copy on the far side.',
    fields: [{ key: 'axis', label: 'Axis', options: ['X', 'Y', 'Z'], value: 0 }, { key: 'gap', label: 'Gap', min: 0, max: 100, step: 1, value: 0, unit: 'mm' }] },
  array: { label: 'Array', tip: 'A row of copies, evenly spaced.',
    fields: [{ key: 'count', label: 'Copies', min: 2, max: 16, step: 1, value: 3 }, { key: 'axis', label: 'Axis', options: ['X', 'Y', 'Z'], value: 0 }, { key: 'gap', label: 'Gap', min: 0, max: 200, step: 1, value: 5, unit: 'mm' }] },
  solidify: { label: 'Solidify', tip: 'Hollow inside with walls this thick. Open top turns it into a cup or tray.',
    fields: [{ key: 'thick', label: 'Wall', min: 0.4, max: 30, step: 0.2, value: 2, unit: 'mm' }, { key: 'open', label: 'Open top', check: true, value: 0 }] },
};

export function initModifiers(app) {
  const { $, state, world } = app;

  // result geometry -> the shape it was made from; and a shape's fingerprint -> the same, for copies
  const bases = new WeakMap();
  const bySig = new Map();
  const sigOf = (g) => {
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    return `${g.attributes.position.count}:${[...b.min.toArray(), ...b.max.toArray()].map((v) => v.toFixed(4)).join(',')}`;
  };
  const canHave = (o) => o && o.parent === world && o.isMesh && !o.userData.person && !o.userData.mount && !o.userData.fit && !o.isSkinnedMesh;

  function run(base, mods) {
    let s = toSoup(base);
    const tris = () => s.count / 3;
    const unit = 1 / app.mmPerUnit;
    for (const m of mods) {
      if (m.off) continue;
      if (m.type === 'subdiv') {
        for (let i = 0; i < m.levels && tris() * 4 <= MAX_TRIS; i++) s = smooth(subdivide(s), { iterations: 1, mu: 0 });
      } else if (m.type === 'bevel') {
        for (let i = 0; i < m.detail && tris() * 4 <= MAX_TRIS; i++) s = subdivide(s);
        s = smooth(s, { iterations: m.amount, mu: 0, alongNormal: true });
      } else if (m.type === 'mirror') {
        if (tris() * 2 <= MAX_TRIS) s = mirrorSoup(s, m.axis, m.gap * unit);
      } else if (m.type === 'array') {
        const count = Math.min(m.count, Math.floor(MAX_TRIS / Math.max(1, tris())));
        if (count > 1) s = arraySoup(s, count, m.axis, m.gap * unit);
      } else if (m.type === 'solidify') {
        const size = boxOf(s).getSize(new THREE.Vector3());
        const limit = Math.min(size.x, size.y, size.z) * 0.45;
        s = solidifySoup(s, Math.min(m.thick * unit, limit), !!m.open);
      }
    }
    return toGeometry(s, 35);
  }

  // Builds the shape again from what it was made from, keeping its first part where it was.
  function rebuild(obj, base) {
    const mods = obj.userData.mods || [];
    const before = new THREE.Vector3().fromArray(obj.userData.modShift || [0, 0, 0]);
    let result = base, shift = new THREE.Vector3();
    if (mods.some((m) => !m.off)) {
      result = run(base, mods);
      shift = centerGeometry(result);
      bases.set(result, base);
    }
    obj.position.add(shift.clone().sub(before).multiply(obj.scale).applyQuaternion(obj.quaternion));
    if (result !== obj.geometry) app.replaceGeometry(obj, result);
    if (mods.length) {
      bases.set(result, base);
      obj.userData.modShift = shift.toArray();
      const sig = sigOf(result);
      obj.userData.modSig = sig;
      bySig.set(sig, base);
      if (bySig.size > 80) bySig.delete(bySig.keys().next().value);
    } else {
      delete obj.userData.mods; delete obj.userData.modShift; delete obj.userData.modSig;
    }
    obj.updateMatrixWorld();
    app.keepAboveFloor(obj);
    obj.updateMatrixWorld();
    app.followSupport(obj);
  }

  const baseOf = (obj) => bases.get(obj.geometry) ?? (obj.userData.mods ? null : obj.geometry);

  // The shape changed some other way. A part rebuilt from its settings is a new starting
  // shape, so the modifiers go on top again. Anything else (sculpting, cutting, opening a
  // saved file) has them baked in already.
  function check(obj) {
    if (!obj.userData.mods || bases.has(obj.geometry)) return;
    const sig = sigOf(obj.geometry);
    if (bySig.has(sig)) { bases.set(obj.geometry, bySig.get(sig)); return; }
    if (sig !== obj.userData.modSig && (obj.userData.param || obj.userData.part)) { rebuild(obj, obj.geometry); return; }
    delete obj.userData.mods; delete obj.userData.modShift; delete obj.userData.modSig;
    if (obj === state.selected) draw(true);
  }
  let scan = 0;
  app.frameHooks.push(() => {
    if (++scan % 10) return;
    for (const o of world.children) if (o.userData.mods) check(o);
  });

  /* ------------------------------------------------------------------ panel */

  const box = document.createElement('div');
  box.id = 'modBox';
  box.hidden = true;
  box.innerHTML = `<h3>Modifiers</h3>
    <div class="mod-add"><select aria-label="Add a modifier"><option value="">+ Add modifier…</option>
    ${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('')}</select>
    <button type="button" class="btn" data-act="apply" data-tip="Makes the modifiers part of the shape for good, so you can sculpt it or edit it with Tab.">Apply</button></div>
    <div class="mod-list"></div>`;
  $('#picked').append(box);
  const list = box.querySelector('.mod-list'), adder = box.querySelector('select');
  let shownFor = null;

  function draw(force) {
    const obj = state.selected;
    const ok = canHave(obj) && !state.extra.size;
    box.hidden = !ok;
    if (!ok) { shownFor = null; return; }
    const mods = obj.userData.mods || [];
    const sig = `${obj.userData.id}|${JSON.stringify(mods)}`;
    if (!force && sig === shownFor) return;
    if (!force && list.contains(document.activeElement)) return;
    shownFor = sig;
    box.querySelector('[data-act="apply"]').hidden = !mods.length;
    list.innerHTML = mods.map((m, i) => {
      const t = TYPES[m.type];
      const fields = t.fields.map((f) => {
        if (f.options) return `<label class="picker">${f.label}<select data-i="${i}" data-key="${f.key}">${f.options.map((o, j) => `<option value="${j}" ${m[f.key] === j ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
        if (f.check) return `<label class="check"><input type="checkbox" data-i="${i}" data-key="${f.key}" ${m[f.key] ? 'checked' : ''}> ${f.label}</label>`;
        return `<label class="field">${f.label}<output>${m[f.key]}${f.unit ? ` ${f.unit}` : ''}</output>
          <input type="range" data-i="${i}" data-key="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${m[f.key]}"></label>`;
      }).join('');
      return `<div class="mod-card ${m.off ? 'off' : ''}" data-tip="${t.tip}"><div class="mod-head"><b>${t.label}</b>
        <button type="button" data-i="${i}" data-act="up" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" data-i="${i}" data-act="down" aria-label="Move down" ${i < mods.length - 1 ? '' : 'disabled'}>↓</button>
        <button type="button" data-i="${i}" data-act="off" aria-label="${m.off ? 'Turn on' : 'Turn off'}" class="${m.off ? '' : 'on'}">●</button>
        <button type="button" data-i="${i}" data-act="del" aria-label="Remove">×</button></div>${fields}</div>`;
    }).join('');
  }
  app.refreshHooks.push(() => draw());

  function change(fn, { undo = true } = {}) {
    const obj = state.selected;
    if (!canHave(obj) || app.isBusy()) return;
    const base = baseOf(obj);
    if (!base) return;
    if (undo) app.pushUndo();
    const mods = structuredClone(obj.userData.mods || []);
    fn(mods);
    obj.userData.mods = mods;
    obj.userData.param = obj.userData.param ? structuredClone(obj.userData.param) : obj.userData.param;
    const t = performance.now();
    rebuild(obj, base);
    if (performance.now() - t > 900) app.toast('That took a while. Fewer levels or copies will be quicker.');
    app.refreshInspector();
    draw(true);
  }

  adder.addEventListener('change', () => {
    const type = adder.value;
    adder.value = '';
    if (!type) return;
    const fresh = { type };
    for (const f of TYPES[type].fields) fresh[f.key] = f.value;
    change((mods) => mods.push(fresh));
  });

  // Sliders rebuild while they move; one Undo step covers the whole drag.
  let dragging = false, pending = null;
  list.addEventListener('input', (e) => {
    const input = e.target.closest('input[type="range"]');
    if (!input) return;
    input.previousElementSibling.textContent = input.value + (input.closest('.field').textContent.includes('mm') ? ' mm' : '');
    const undo = !dragging;
    dragging = true;
    pending = { i: +input.dataset.i, key: input.dataset.key, value: +input.value, undo: pending?.undo || undo };
    requestAnimationFrame(flush);
  });
  function flush() {
    if (!pending) return;
    const { i, key, value, undo } = pending;
    pending = null;
    change((mods) => { if (mods[i]) mods[i][key] = value; }, { undo });
  }
  list.addEventListener('change', (e) => {
    const input = e.target;
    if (input.type === 'range') { flush(); dragging = false; return; }
    const i = +input.dataset.i, key = input.dataset.key;
    const value = input.type === 'checkbox' ? +input.checked : +input.value;
    change((mods) => { if (mods[i]) mods[i][key] = value; });
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const i = +b.dataset.i;
    change((mods) => {
      if (b.dataset.act === 'del') mods.splice(i, 1);
      if (b.dataset.act === 'off') mods[i].off = !mods[i].off;
      if (b.dataset.act === 'up' && i > 0) [mods[i - 1], mods[i]] = [mods[i], mods[i - 1]];
      if (b.dataset.act === 'down' && i < mods.length - 1) [mods[i + 1], mods[i]] = [mods[i], mods[i + 1]];
    });
  });
  box.querySelector('[data-act="apply"]').addEventListener('click', () => applyAll(state.selected));

  // Keeps the shape as it looks now and forgets how it was made.
  function applyAll(obj, quiet) {
    if (!obj?.userData.mods) return;
    if (!quiet) app.pushUndo();
    delete obj.userData.mods; delete obj.userData.modShift; delete obj.userData.modSig;
    obj.userData.param = null;
    if (!quiet) { app.toast('Modifiers applied: they are part of the shape now.'); app.refreshInspector(); draw(true); }
  }

  for (const [type, t] of Object.entries(TYPES)) {
    app.commands?.push({ name: `Add modifier: ${t.label}`, run: () => {
      if (!canHave(state.selected)) return app.toast('Pick one shape first.');
      const fresh = { type };
      for (const f of t.fields) fresh[f.key] = f.value;
      change((mods) => mods.push(fresh));
    } });
  }
  app.commands?.push({ name: 'Apply modifiers', run: () => applyAll(state.selected) });
  app.applyModifiers = applyAll;
}
