// The lathe: draw half an outline and it is turned into a round part. Knobs, standoffs, pulleys, caps, feet, bottles.
// A turned part is an ordinary part with settings (bore, grip, how far round), so it can be cut, joined, saved and exported.
// Its outline is drawn in the inspector: drag a dot, double-click to add one, Delete takes the picked one away.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARTS, makePart, setting } from './machine.js';

const TAU = Math.PI * 2, WIDEST = 6, TALLEST = 8, MOST = 40;
// Outlines are [distance from the middle, height], from the bottom up.
export const PROFILES = {
  Knob: { points: [[1.5, 0], [1.5, 0.25], [1.25, 0.35], [1.25, 1.35], [1.1, 1.5], [0.9, 1.5]], set: { bore: 0, knurl: 8, ribs: 30, arc: 360 } },
  Standoff: { points: [[0.55, 0], [0.55, 2.4]], set: { bore: 0.25, knurl: 0, ribs: 30, arc: 360, sides: 6 } },
  Pulley: { points: [[2, 0], [2, 0.25], [1.5, 0.65], [1.5, 0.85], [2, 1.25], [2, 1.5]], set: { bore: 0.4, knurl: 0, arc: 360 } },
  Spacer: { points: [[0.9, 0], [0.9, 0.2], [0.6, 0.25], [0.6, 1.2]], set: { bore: 0.3, knurl: 0, arc: 360 } },
  Heatsink: { points: [[0.9, 0], [0.9, 0.3], ...Array.from({ length: 6 }, (_, i) => [[2, 0.3 + i * 0.4], [2, 0.45 + i * 0.4], [0.9, 0.45 + i * 0.4], [0.9, 0.7 + i * 0.4]]).flat()], set: { bore: 0.5, knurl: 0, arc: 360 } },
  Reservoir: { points: [[1.45, 0], [1.5, 0.08], [1.5, 0.5], [1.3, 0.6], [1.3, 0.72], [1.22, 0.78], [1.22, 3.9], [1.3, 3.96], [1.3, 4.08], [1.5, 4.18], [1.5, 4.6], [1.4, 4.7], [0.5, 4.7], [0.5, 4.95], [0.42, 5]], set: { bore: 0, knurl: 0, arc: 360 } },
  Fitting: { points: [[0.55, 0], [0.55, 0.5], [0.62, 0.55], [1, 0.58], [1.05, 0.64], [1.05, 1.5], [1, 1.56], [0.72, 1.62], [0.72, 1.9], [0.66, 1.96]], set: { bore: 0.4, knurl: 7, ribs: 36, arc: 360 } },
  Foot: { points: [[1, 0], [1.05, 0.15], [0.8, 1]], set: { bore: 0.2, knurl: 0, arc: 360 } },
  Bottle: { points: [[1.1, 0], [1.25, 0.12], [1.25, 2.6], [1.1, 3.1], [0.5, 3.7], [0.5, 4.5], [0.58, 4.55], [0.58, 4.75]], set: { bore: 0, knurl: 0, arc: 360 } },
};
const START = PROFILES.Knob;

// Outlines come from saved and shared projects too, so they are checked before anything is built from them.
export function cleanProfile(list) {
  const out = (Array.isArray(list) ? list : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(0, MOST).map(([r, y]) => [Math.max(0, Math.min(WIDEST, r)), Math.max(0, Math.min(TALLEST, y))]);
  return out.length > 1 && Math.max(...out.map((p) => p[0])) > 0.05 && Math.max(...out.map((p) => p[1])) - Math.min(...out.map((p) => p[1])) > 0.02 ? out : START.points;
}

function turn(v, color) {
  const outline = cleanProfile(v.profile), low = Math.min(...outline.map((p) => p[1])), widest = Math.max(...outline.map((p) => p[0])), bore = Math.min(v.bore, Math.max(0, Math.min(...outline.map((p) => p[0]))) * 0.95);
  const points = outline.map(([r, y]) => [Math.max(bore + 0.001, r), y - low]), loop = [[bore, points[0][1]], ...points, [bore, points.at(-1)[1]]];
  const whole = v.arc >= 359.5, arc = (Math.min(360, v.arc) / 360) * TAU, n = Math.max(3, Math.round(v.knurl > 0 ? Math.max(v.sides, v.ribs * 4) : v.sides)), P = [];
  const at = ([r, y], k) => { const a = (k / n) * arc, grip = v.knurl > 0 && r > widest * 0.8 && r > bore + 0.05 ? r * (1 - (v.knurl / 100) * (0.5 - 0.5 * Math.cos(a * v.ribs))) : r; return [Math.cos(a) * grip, y, -Math.sin(a) * grip]; };
  const face = (a, b, c) => { if (a.every((x, i) => Math.abs(x - b[i]) < 1e-7) || b.every((x, i) => Math.abs(x - c[i]) < 1e-7) || a.every((x, i) => Math.abs(x - c[i]) < 1e-7)) return; P.push(...a, ...b, ...c); };
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    for (let k = 0; k < n; k++) { const e = whole && k === n - 1 ? 0 : k + 1, a = at(p, k), b = at(p, e), c = at(q, e), d = at(q, k); face(a, b, c); face(a, c, d); }
  }
  if (!whole) {
    const flat = loop.map(([r, y]) => new THREE.Vector2(r, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) { face(at(loop[a], 0), at(loop[b], 0), at(loop[c], 0)); face(at(loop[a], n), at(loop[c], n), at(loop[b], n)); }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g = toCreasedNormals(g, v.sides < 9 ? 0.1 : 0.55);
  const c = new THREE.Color(color), colors = new Float32Array(P.length);
  for (let i = 0; i < colors.length; i += 3) { colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

PARTS.lathe ??= {
  name: 'Lathe Part', color: '#b9c0c9', finish: 'metal', group: 'generators', tip: 'Draw half an outline and it is turned into a round part: knobs, standoffs, pulleys and more.',
  settings: [
    setting('bore', 'Hole through the middle', 0, 3, 0.05, 0), setting('sides', 'Smoothness', 3, 128, 1, 72, ''), setting('knurl', 'Grip depth', 0, 25, 1, START.set.knurl, '%'),
    setting('ribs', 'Grip ridges', 6, 80, 1, START.set.ribs, ''), setting('arc', 'How far round', 30, 360, 5, 360, '°'),
  ],
  make: turn,
};

/* ------------------------------------------------------- the outline editor */

export function initLathe(app) {
  const { $, state } = app, box = document.createElement('div'), canvas = document.createElement('canvas'), chips = document.createElement('div'), note = document.createElement('p');
  box.id = 'latheBox'; box.hidden = true; canvas.width = 480; canvas.height = 420; canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Outline of the turned part. Drag a dot to change it, double-click to add one.'); chips.className = 'extra-chips'; note.className = 'note';
  note.textContent = 'Drag a dot. Double-click adds one, Delete takes the picked one away. The dashed line is the middle.';
  box.append(canvas, chips, note); $('#partFields').before(box);
  const q = canvas.getContext('2d');
  let points = [], picked = -1, drag = null, view = { k: 50 };

  const mine = () => (state.selected?.userData.part?.kind === 'lathe' ? state.selected : null);
  const X = (r) => 44 + r * view.k, Y = (y) => canvas.height - 30 - y * view.k;
  const from = (e) => { const r = canvas.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * canvas.width, y = ((e.clientY - r.top) / r.height) * canvas.height; return { x, y, r: (x - 44) / view.k, h: (canvas.height - 30 - y) / view.k }; };
  const fit = () => { view.k = Math.min((canvas.width - 90) / Math.max(1.5, ...points.map((p) => p[0] * 1.15)), (canvas.height - 60) / Math.max(1.5, ...points.map((p) => p[1] * 1.15))); };
  const near = (p) => points.findIndex(([r, y]) => Math.hypot(X(r) - p.x, Y(y) - p.y) < 20);

  function draw() {
    q.clearRect(0, 0, canvas.width, canvas.height);
    q.strokeStyle = 'rgba(140,170,200,.14)'; q.lineWidth = 1; q.beginPath();
    for (let i = 0; i <= 16; i++) { q.moveTo(X(i * 0.5), 0); q.lineTo(X(i * 0.5), canvas.height); q.moveTo(0, Y(i * 0.5)); q.lineTo(canvas.width, Y(i * 0.5)); } q.stroke();
    q.setLineDash([8, 8]); q.strokeStyle = 'rgba(62,230,255,.6)'; q.beginPath(); q.moveTo(X(0), 0); q.lineTo(X(0), canvas.height); q.stroke(); q.setLineDash([]);
    const bore = mine()?.userData.part.values.bore ?? 0;
    q.beginPath(); q.moveTo(X(bore), Y(points[0][1])); for (const p of points) q.lineTo(X(p[0]), Y(p[1])); q.lineTo(X(bore), Y(points.at(-1)[1])); q.closePath(); q.fillStyle = 'rgba(62,230,255,.14)'; q.fill();
    q.strokeStyle = '#3ee6ff'; q.lineWidth = 4; q.lineJoin = 'round'; q.beginPath(); points.forEach((p, i) => (i ? q.lineTo(X(p[0]), Y(p[1])) : q.moveTo(X(p[0]), Y(p[1])))); q.stroke();
    points.forEach((p, i) => { q.beginPath(); q.arc(X(p[0]), Y(p[1]), i === picked ? 11 : 8, 0, TAU); q.fillStyle = i === picked ? '#ffb020' : '#ffffff'; q.fill(); });
  }
  // rebuilds the part. The undo picture was taken before the first change.
  function apply(before, more = {}) {
    const obj = mine(); if (!obj) return;
    const part = structuredClone(obj.userData.part); part.values.profile = points.map((p) => p.map((v) => +v.toFixed(3))); Object.assign(part.values, more);
    const geometry = makePart(part.kind, part.values, part.color);
    app.reshape(obj, () => { obj.userData.part = part; app.replaceGeometry(obj, geometry); });
    if (before) app.pushUndo(before); else app.revision++;
  }

  canvas.addEventListener('pointerdown', (e) => { if (!mine() || state.busy) return; picked = near(from(e)); if (picked >= 0) { drag = { before: app.snapshot(), moved: false, due: 0 }; canvas.setPointerCapture(e.pointerId); } draw(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) { canvas.style.cursor = near(from(e)) >= 0 ? 'grab' : 'crosshair'; return; }
    const p = from(e), snap = e.altKey ? 0.01 : 0.05, low = points[picked - 1]?.[1] ?? 0, high = points[picked + 1]?.[1] ?? TALLEST;
    points[picked] = [Math.max(0.05, Math.min(WIDEST, Math.round(p.r / snap) * snap)), Math.max(low, Math.min(high, Math.round(p.h / snap) * snap))];
    drag.moved = true; draw();
    if (performance.now() > drag.due) { apply(null); drag.due = performance.now() + 60; }
  });
  const end = () => { if (drag?.moved) { apply(drag.before); fit(); draw(); } drag = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('dblclick', (e) => {
    if (!mine() || points.length >= MOST) return;
    const p = from(e), before = app.snapshot(); let best = points.length, least = 1e9;
    for (let i = 1; i < points.length; i++) { const [a, b] = [points[i - 1], points[i]], l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = l ? Math.max(0, Math.min(1, ((p.r - a[0]) * (b[0] - a[0]) + (p.h - a[1]) * (b[1] - a[1])) / l)) : 0, d = Math.hypot(p.r - a[0] - (b[0] - a[0]) * t, p.h - a[1] - (b[1] - a[1]) * t); if (d < least) { least = d; best = i; } }
    const top = points.at(-1)[1]; if (p.h > top + 0.1) best = points.length;
    const h = Math.max(points[best - 1]?.[1] ?? 0, Math.min(points[best]?.[1] ?? TALLEST, p.h));
    points.splice(best, 0, [Math.max(0.05, Math.min(WIDEST, p.r)), h]); picked = best; apply(before); draw();
  });
  // Delete means this dot, and not the whole part, while the drawing has the keyboard
  window.addEventListener('keydown', (e) => { if (e.target !== canvas || !['Delete', 'Backspace'].includes(e.key)) return;
    e.stopImmediatePropagation(); e.preventDefault(); if (picked < 0 || !mine()) return;
    if (points.length < 3) { app.toast('An outline needs at least two dots.'); return; }
    const before = app.snapshot(); points.splice(picked, 1); picked = -1; apply(before); draw();
  }, true);

  for (const [name, p] of Object.entries(PROFILES)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: name }); b.dataset.tip = `Starts again from a ${name.toLowerCase()}.`;
    b.addEventListener('click', () => { if (!mine() || state.busy) return; const before = app.snapshot(); points = structuredClone(p.points); picked = -1; apply(before, { sides: 72, ...p.set }); app.refreshInspector(); });
    chips.append(b);
  }

  let shown = '';
  app.refreshHooks.push(() => {
    const obj = mine(); box.hidden = !obj;
    if (!obj) { shown = ''; return; }
    const key = `${obj.userData.id}${JSON.stringify(obj.userData.part.values)}`;
    if (key === shown || drag) return;
    shown = key; points = structuredClone(cleanProfile(obj.userData.part.values.profile)); if (picked >= points.length) picked = -1; fit(); draw();
  });
  app.commands?.push({ name: 'Lathe: change the outline of the picked part', run: () => { if (mine()) canvas.focus(); else app.toast('Add a Lathe Part from Shape Generators first.'); } });
}
