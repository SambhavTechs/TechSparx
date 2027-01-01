// The circuit in the flat 2D view, drawn as a neon schematic: glowing square-cornered
// traces, a symbol for every part, and pulses that follow the current. Everything shown
// comes from the real solver in circuit.js; this file only draws it and finds what the
// pointer is over.

import * as THREE from 'three';
import { prettyOhms, familyOf, glowsOf } from './electronics.js';
import { PARTS, defaultsFor } from './machine.js';

const GREEN = '#2fe0a0', WHITE = '#e8efe9', PINK = '#ff4fa3', TILE = '#030d0a', PULSE = '#e6fff6', PAGE = '#010403', BAD = '#ff4d5e';
const LIVE = 3e-4;                      // amps: less than this counts as no current
const TOUCH = 0.16;                     // the same reach circuit.js uses for touching legs
const TAU = Math.PI * 2;
// Parts drawn at their true size, with their pins exactly where they are.
const TRUE_SIZE = new Set(['breadboard', 'arduino', 'relay', 'motor']);
// Loose parts get room for a readable symbol: how far out the ends sit, and half the height.
const ROOM = {
  resistor: [1.05, 0.34], battery: [1.55, 0.62], led: [0.95, 0.62], diode: [0.95, 0.4], bulb: [1, 0.55], switch: [1.05, 0.55],
  button: [1, 0.55], pot: [1.05, 0.75], ldr: [1, 0.62], ntc: [1, 0.55], capacitor: [0.85, 0.48], buzzer: [0.95, 0.55], npn: [0.95, 0.8], mosfet: [0.95, 0.8],
};

/* ------------------------------------------------------------- colors */

const neonCache = new Map();
// Any color as a bright neon one. Greys have no hue to brighten, so they take `grey`.
export function neon(color, grey = '#eaf6ff') {
  const key = `${color}|${grey}`;
  if (!neonCache.has(key)) {
    if (neonCache.size > 600) neonCache.clear();
    const { h, s, l } = new THREE.Color(color).getHSL({}, THREE.SRGBColorSpace);
    const blue = h > 0.55 && h < 0.8;
    neonCache.set(key, s < 0.2 || l < 0.06 || l > 0.95 ? grey : `#${new THREE.Color().setHSL(h, 1, blue ? 0.65 : 0.57, THREE.SRGBColorSpace).getHexString()}`);
  }
  return neonCache.get(key);
}
// Black wires would vanish on black, so they glow violet here.
export const neonWire = (color) => neon(color, new THREE.Color(color).getHSL({}, THREE.SRGBColorSpace).l < 0.4 ? '#a274ff' : '#eaf6ff');

/* ------------------------------------------------------------ routing */

const crosses = (ax, az, bx, bz, r) => Math.min(ax, bx) < r.x1 && Math.max(ax, bx) > r.x0 && Math.min(az, bz) < r.z1 && Math.max(az, bz) > r.z0;

function overlap(ax, az, bx, bz, s) {
  const flat = Math.abs(az - bz) < 1e-6, flat2 = Math.abs(s[1] - s[3]) < 1e-6;
  if (flat !== flat2) return 0;
  const [p, q, lo, hi, lo2, hi2] = flat
    ? [az, s[1], Math.min(ax, bx), Math.max(ax, bx), Math.min(s[0], s[2]), Math.max(s[0], s[2])]
    : [ax, s[0], Math.min(az, bz), Math.max(az, bz), Math.min(s[1], s[3]), Math.max(s[1], s[3])];
  if (Math.abs(p - q) > 0.17) return 0;
  return Math.max(0, Math.min(hi, hi2) - Math.max(lo, lo2) - 0.05);
}

// A short straight run out of a part before the trace may turn.
function stub(pad, obstacles) {
  if (!pad.d) return [pad.x, pad.z];
  let reach = 0.4;
  for (const r of obstacles) {
    if (pad.x < r.x0 || pad.x > r.x1 || pad.z < r.z0 || pad.z > r.z1) continue;
    const out = pad.d[0] ? (pad.d[0] > 0 ? r.x1 - pad.x : pad.x - r.x0) : (pad.d[1] > 0 ? r.z1 - pad.z : pad.z - r.z0);
    reach = Math.max(reach, out + 0.3);
  }
  return [pad.x + pad.d[0] * reach, pad.z + pad.d[1] * reach];
}

function route(a, b, obstacles, used) {
  const [ax, az] = stub(a, obstacles), [bx, bz] = stub(b, obstacles);
  let best = null, bestCost = Infinity;
  const test = (...turns) => {
    const path = [[ax, az], ...turns, [bx, bz]].filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-4);
    let cost = path.length * 0.6;
    for (let i = 1; i < path.length && cost < bestCost; i++) {
      const [x0, z0] = path[i - 1], [x1, z1] = path[i];
      cost += Math.abs(x1 - x0) + Math.abs(z1 - z0);
      for (const r of obstacles) if (crosses(x0, z0, x1, z1, r)) cost += 50;
      for (const s of used) { const o = overlap(x0, z0, x1, z1, s); if (o > 0) cost += 3 + 2 * o; }
      if (i === 1 && a.d && (x1 - x0) * a.d[0] + (z1 - z0) * a.d[1] < -1e-4) cost += 40;               // never back over its own part
      if (i === path.length - 1 && b.d && (x1 - x0) * b.d[0] + (z1 - z0) * b.d[1] > 1e-4) cost += 40;
    }
    if (cost < bestCost) { bestCost = cost; best = path; }
  };
  const lanes = (p, q, lo, hi) => {
    const out = [(p + q) / 2];
    for (let n = 1; n <= 5; n++) out.push(p + n * 0.34, p - n * 0.34, q + n * 0.34, q - n * 0.34);
    for (const r of obstacles) out.push(r[lo] - 0.3, r[hi] + 0.3);
    return out;
  };
  test([bx, az]);
  test([ax, bz]);
  const xs = lanes(ax, bx, 'x0', 'x1'), zs = lanes(az, bz, 'z0', 'z1');
  for (const x of xs) test([x, az], [x, bz]);
  for (const z of zs) test([ax, z], [bx, z]);
  if (bestCost > 40 && obstacles.length < 40) {
    for (const x of xs) for (const z of zs) { test([x, az], [x, z], [bx, z]); test([ax, z], [x, z], [x, bz]); }
  }
  // drop doubled points, then points in the middle of a straight run
  const path = [[a.x, a.z], ...(best ?? [[ax, az], [bx, az], [bx, bz]]), [b.x, b.z]]
    .filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-4);
  return path.filter((p, i) => {
    if (!i || i === path.length - 1) return true;
    const [q, r] = [path[i - 1], path[i + 1]];
    return Math.abs((p[0] - q[0]) * (r[1] - p[1]) - (p[1] - q[1]) * (r[0] - p[0])) > 1e-6;
  });
}

/* =============================================================== setup */

export function initNeonCircuit(app) {
  const { state, camera, renderer } = app;
  const canvas = Object.assign(document.createElement('canvas'), { id: 'neonCircuit', hidden: true });
  canvas.setAttribute('aria-hidden', 'true');
  app.$('#viewport').after(canvas);
  const ctx = canvas.getContext('2d');

  let layout = null, layoutKey = '';
  let view = null;                      // plan units -> screen pixels: x' = ox + x*ax + z*bx, y' = oy + x*ay + z*by
  let clock = 0;
  let font = 'sans-serif';
  const phases = new Map();
  const pointer = { x: 0, y: 0, inside: false };
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = e.target === renderer.domElement; });

  const showing = () => !!app.blueprint?.on && !app.walking;
  const valuesOf = (p) => ({ ...defaultsFor(p.kind), ...p.part.values });

  /* ---------------------------------------------------------- layout */

  // Where a part's pins and body sit on the page, in the part's own directions (u along it, v across it).
  function seat(p, touching) {
    const { obj } = p, kind = familyOf(p.kind);      // every board is drawn alike, and so is every breadboard
    const m = obj.matrixWorld.elements;
    let ux = m[0], uz = m[2];
    const long = Math.hypot(ux, uz);
    if (long < 1e-3) { ux = 1; uz = 0; } else { ux /= long; uz /= long; }
    const k = obj.scale.x || 1;
    const c = [m[12], m[14]];
    const toPlan = (u, v) => [c[0] + (ux * u - uz * v) * k, c[1] + (uz * u + ux * v) * k];
    const snap = (u, v) => {
      const x = ux * u - uz * v, z = uz * u + ux * v;
      return Math.abs(x) >= Math.abs(z) ? [Math.sign(x) || 1, 0] : [0, Math.sign(z) || 1];
    };
    const exact = TRUE_SIZE.has(kind) || !ROOM[kind];
    const plugged = !exact && p.terms.some(touching);
    const box = obj.geometry.boundingBox ?? (obj.geometry.computeBoundingBox(), obj.geometry.boundingBox);
    const pads = [];
    let L = 0, h = 0, u0, u1, v0, v1;
    if (exact) {
      [u0, u1, v0, v1] = [box.min.x, box.max.x, box.min.z, box.max.z];
      for (const t of p.terms) {
        const local = kind === 'relay' ? (t.i < 2 ? [0, -1] : [0, 1]) : kind === 'motor' ? [-1, 0] : kind === 'arduino' ? [0, Math.sign(t.p[2]) || 1] : [Math.sign(t.p[0]) || 1, 0];
        pads.push({ u: t.p[0], v: t.p[2], x: t.w.x, z: t.w.z, d: kind === 'breadboard' ? null : snap(...local) });
      }
    } else {
      [L, h] = ROOM[kind];
      const spread = Math.max(...p.terms.map((t) => Math.abs(t.p[0])));
      if (plugged) { L = spread; h = 0.3; } else L = Math.max(L, spread + (kind === 'resistor' ? 0.05 : 0));
      for (const t of p.terms) {
        if (plugged) { pads.push({ u: t.p[0], v: 0, x: t.w.x, z: t.w.z, d: null }); continue; }
        const middle = ['wiper', 'base', 'gate'].includes(t.name);                    // comes in from the side
        const side = kind === 'mosfet' ? (t.name === 'drain' ? 1 : -1) : Math.sign(t.p[0]) || 1;
        const [u, v] = middle ? [0, h + 0.2] : [side * L, 0];
        const [x, z] = toPlan(u, v);
        pads.push({ u, v, x, z, d: snap(middle ? 0 : u, middle ? 1 : 0) });
      }
      const third = !plugged && p.terms.length === 3;                                    // room for the pin on the side
      [u0, u1, v0, v1] = [-L + 0.12, L - 0.12, -h, third ? h + 0.32 : h];
    }
    const corners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => toPlan(u, v));
    const xs = corners.map((q) => q[0]), zs = corners.map((q) => q[1]);
    return {
      p, kind, obj, L, h, k, c, ux, uz, pads, plugged, u0, u1, v0, v1, box, toPlan,
      area: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) },
    };
  }

  function arrange(model) {
    const key = model.parts.map((p) => {
      const a = p.terms[0].w, b = p.terms[p.terms.length - 1].w;
      return `${p.id}${p.kind}${a.x.toFixed(2)},${a.y.toFixed(2)},${a.z.toFixed(2)},${b.x.toFixed(2)},${b.z.toFixed(2)}`;
    }).join('|') + model.wires.map((w) => `${w.w.uid}:${w.a.n}-${w.b.n}`).join();
    if (key === layoutKey && layout) {
      // the solver hands out fresh part records every step; keep the drawing, swap the records
      model.parts.forEach((p, i) => { layout.seats[i].p = p; layout.seats[i].obj = p.obj; });
      layout.wires.forEach((w, i) => { w.w = model.wires[i].w; });
      return;
    }
    layoutKey = key;
    const cells = new Map(), cellOf = (w) => `${Math.round(w.x / 0.25)},${Math.round(w.z / 0.25)}`;
    for (const t of model.all) { const c = cellOf(t.w); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(t); }
    const touching = (t) => {
      const cx = Math.round(t.w.x / 0.25), cz = Math.round(t.w.z / 0.25);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const o of cells.get(`${cx + i},${cz + j}`) ?? []) if (o.part !== t.part && o.w.distanceTo(t.w) < TOUCH) return true;
      }
      return false;
    };
    const seats = model.parts.map((p) => seat(p, touching));
    const byPart = new Map(seats.map((s) => [s.p, s]));
    const obstacles = seats.filter((s) => s.kind !== 'breadboard' && !s.plugged).map((s) => s.area);
    const used = [];
    const wires = model.wires.map((w) => {
      const a = byPart.get(w.a.part).pads[w.a.i], b = byPart.get(w.b.part).pads[w.b.i];
      const path = route(a, b, obstacles, used);
      for (let i = 1; i < path.length; i++) used.push([...path[i - 1], ...path[i]]);
      return { w: w.w, path };
    });
    layout = { seats, wires, byObj: new Map(seats.map((s) => [s.obj, s])) };
  }

  /* ------------------------------------------------------------ view */

  const probe = new THREE.Vector3();
  function look() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    camera.updateMatrixWorld();
    const at = app.controls.target;
    const spot = (x, z) => { probe.set(x, 0.4, z).project(camera); return [(probe.x + 1) / 2 * w, (1 - probe.y) / 2 * h]; };
    const o = spot(at.x, at.z), x = spot(at.x + 1, at.z), z = spot(at.x, at.z + 1);
    const ax = x[0] - o[0], ay = x[1] - o[1], bx = z[0] - o[0], by = z[1] - o[1];
    view = { w, h, dpr, ax, ay, bx, by, ox: o[0] - at.x * ax - at.z * bx, oy: o[1] - at.x * ay - at.z * by, scale: Math.hypot(ax, ay) || 1 };
  }
  const px = (x, z) => [view.ox + x * view.ax + z * view.bx, view.oy + x * view.ay + z * view.by];
  const base = () => ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  const into = (s) => {                 // draw in the part's own units from here on
    const a = view.dpr * s.k, [ox, oy] = px(...s.c);
    const cx = s.ux * view.ax + s.uz * view.bx, cy = s.ux * view.ay + s.uz * view.by;
    const dx = -s.uz * view.ax + s.ux * view.bx, dy = -s.uz * view.ay + s.ux * view.by;
    ctx.setTransform(cx * a, cy * a, dx * a, dy * a, ox * view.dpr, oy * view.dpr);
    return s.k * view.scale;
  };
  const local = (event) => { const r = canvas.getBoundingClientRect(); return [event.clientX - r.left, event.clientY - r.top]; };

  /* --------------------------------------------------------- drawing */

  function word(text, x, y, size, color, align = 'center', weight = 600) {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
  const wordAt = (s, u, v, text, size, color, weight) => { base(); word(text, ...px(...s.toPlan(u, v)), size, color, 'center', weight); into(s); };

  function glowDot(u, v, r, color, strength) {
    if (strength < 0.02) return;
    const g = ctx.createRadialGradient(u, v, 0, u, v, r);
    g.addColorStop(0, color); g.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, strength);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(u, v, r, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function tracePath(points) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length - 1; i++) {
      const [p, q, r] = [points[i - 1], points[i], points[i + 1]];
      const room = Math.min(Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1])) / 2;
      ctx.arcTo(...q, ...r, Math.min(view.scale * 0.2, room));
    }
    ctx.lineTo(...points[points.length - 1]);
  }

  function trace(path, color, level) {  // level 0 waiting, 1 carrying current
    const points = path.map((q) => px(...q)), w = Math.max(1.6, Math.min(5, view.scale * 0.075));
    ctx.strokeStyle = color;
    ctx.lineJoin = ctx.lineCap = 'round';
    tracePath(points);
    for (const [wide, alpha] of level ? [[5, 0.1], [3, 0.2], [1.15, 1]] : [[3, 0.07], [1, 0.55]]) { ctx.lineWidth = w * wide; ctx.globalAlpha = alpha; ctx.stroke(); }
    if (level) { ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.45; ctx.lineWidth = w * 0.35; ctx.stroke(); }
    ctx.globalAlpha = 1;
    return points;
  }

  // the soft light around a pulse, painted once
  const spark = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  {
    const s = spark.getContext('2d'), g = s.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(150,255,215,.75)'); g.addColorStop(0.35, 'rgba(90,255,190,.25)'); g.addColorStop(1, 'rgba(47,224,160,0)');
    s.fillStyle = g; s.fillRect(0, 0, 64, 64);
  }
  function pulses(uid, points, I, dt) {
    let total = 0;
    const runs = points.slice(1).map((q, i) => { const d = Math.hypot(q[0] - points[i][0], q[1] - points[i][1]); total += d; return d; });
    const gap = Math.max(26, view.scale * 0.95);
    const phase = ((phases.get(uid) ?? 0) + dt * Math.sign(I) * (0.7 + Math.min(3, Math.abs(I) * 90))) % 1;
    phases.set(uid, phase);
    const r = Math.max(1.8, Math.min(5, view.scale * (0.055 + Math.min(0.03, Math.abs(I)))));
    for (let d = ((phase % 1) + 1) % 1 * gap; d < total; d += gap) {
      let rest = d, i = 0;
      while (i < runs.length - 1 && rest > runs[i]) rest -= runs[i++];
      const t = runs[i] ? rest / runs[i] : 0;
      const x = points[i][0] + (points[i + 1][0] - points[i][0]) * t, y = points[i][1] + (points[i + 1][1] - points[i][1]) * t;
      ctx.drawImage(spark, x - r * 5, y - r * 5, r * 10, r * 10);
      ctx.fillStyle = PULSE;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  }

  // Lines given as lists of points: a soft halo first, then the bright line.
  function pen(unit, runs, color = WHITE, wide = 1) {
    ctx.beginPath();
    for (const run of runs) run.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q)));
    ink(unit, color, wide);
  }
  function ink(unit, color = WHITE, wide = 1) {
    const w = Math.max(0.062, 1.3 / unit) * wide;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.09; ctx.lineWidth = w * 2.8; ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = w; ctx.stroke();
  }
  const circle = (u, v, r) => { ctx.beginPath(); ctx.arc(u, v, r, 0, TAU); };
  const zigzag = (r, high) => [[-r, 0], ...Array.from({ length: 6 }, (_, i) => [-r + (i + 0.5) * r / 3, i % 2 ? high : -high]), [r, 0]];

  /* --------------------------------------------------------- symbols */

  // Each one gets the seat, how big a unit is in pixels, the half length L, a size s and what the solver says.
  const leads = (unit, L, r) => { if (L > r) pen(unit, [[[-L, 0], [-r, 0]], [[r, 0], [L, 0]]]); };
  const arrow = (unit, a, b, color = WHITE) => {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), n = 0.12;
    pen(unit, [[a, b], [[b[0] - Math.cos(t - 0.5) * n, b[1] - Math.sin(t - 0.5) * n], b, [b[0] - Math.cos(t + 0.5) * n, b[1] - Math.sin(t + 0.5) * n]]], color, 0.8);
  };

  const SYMBOLS = {
    battery(s, unit, L) {               // the + end is on the +u side
      leads(unit, L, 0.36);
      for (const [u, h] of [[0.36, 0.5], [0.12, 0.26], [-0.12, 0.5], [-0.36, 0.26]]) pen(unit, [[[u, -h], [u, h]]], WHITE, h < 0.4 ? 1.7 : 1);
      wordAt(s, 0.72, -0.3, '+', Math.max(11, unit * 0.36), '#ff7a86', 700);
      wordAt(s, -0.72, -0.3, '−', Math.max(11, unit * 0.36), '#8fb4ff', 700);
    },
    resistor(s, unit, L) { const r = Math.min(L, 0.62 * Math.max(1, L * 0.8)); leads(unit, L, r); pen(unit, [zigzag(r, s.plugged ? 0.15 : 0.2)]); },
    diode(s, unit, L) {
      const r = s.plugged ? 0.17 : 0.24;
      leads(unit, L, r);
      pen(unit, [[[-r, -r], [r, 0], [-r, r], [-r, -r]], [[r, -r], [r, r]]]);
    },
    led(s, unit, L, live) {             // current runs from -u to +u
      const color = neon(s.p.part.color), b = live.bright, r = s.plugged ? 0.15 : 0.24, R = s.plugged ? 0.27 : 0.45;
      glowDot(0, 0, R * (3 + b * 2.4), color, b * 0.75);
      leads(unit, L, r);
      circle(0, 0, R); ctx.fillStyle = TILE; ctx.fill();
      if (b > 0.02) { ctx.globalAlpha = 0.25 + b * 0.35; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1; }
      ink(unit, live.burnt ? '#5d6a66' : color, 0.8);
      pen(unit, [[[-R, 0], [R, 0]]], WHITE, 0.8);
      ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, 0); ctx.lineTo(-r, r); ctx.closePath();
      ctx.fillStyle = b > 0.02 ? color : '#0c1f19'; ctx.fill(); ink(unit, WHITE, 0.9);
      pen(unit, [[[r, -r], [r, r]]], WHITE, 0.9);
      if (live.burnt) pen(unit, [[[-R, -R], [R, R]], [[-R, R], [R, -R]]], BAD, 1.3);
      else if (!s.plugged) { arrow(unit, [0.22, -0.42], [0.42, -0.66], color); arrow(unit, [0.42, -0.32], [0.62, -0.56], color); }
    },
    bulb(s, unit, L, live) {
      const R = s.plugged ? 0.27 : 0.42, d = R * Math.SQRT1_2, b = live.bright;
      glowDot(0, 0, R * (3 + b * 3.4), '#ffc766', b * 0.85);
      leads(unit, L, R);
      circle(0, 0, R); ctx.fillStyle = TILE; ctx.fill();
      if (b > 0.02) { ctx.globalAlpha = b * 0.8; ctx.fillStyle = '#ffd98a'; ctx.fill(); ctx.globalAlpha = 1; }
      ink(unit, b > 0.02 ? '#ffd98a' : WHITE);
      pen(unit, [[[-d, -d], [d, d]], [[-d, d], [d, -d]]]);
    },
    switch(s, unit, L) {
      const r = Math.min(L, 0.5), on = valuesOf(s.p).on, turn = on ? 0 : -0.5;
      leads(unit, L, r);
      pen(unit, [[[-r, 0], [-r + Math.cos(turn) * r * 2, Math.sin(turn) * r * 2]]], on ? GREEN : WHITE, 1.2);
      for (const u of [-r, r]) { circle(u, 0, 0.075); ctx.fillStyle = on ? GREEN : WHITE; ctx.fill(); }
    },
    button(s, unit, L, live) {
      const r = Math.min(L, 0.42), y = live.held ? -0.06 : -0.24, c = live.held ? GREEN : WHITE;
      leads(unit, L, r);
      pen(unit, [[[-r, y], [r, y]], [[0, y], [0, y - 0.24]], [[-0.14, y - 0.24], [0.14, y - 0.24]]], c, 1.1);
      for (const u of [-r, r]) { circle(u, 0, 0.07); ctx.fillStyle = c; ctx.fill(); }
    },
    pot(s, unit, L) {
      const r = s.plugged ? 0.42 : 0.62, at = -r * 0.8 + valuesOf(s.p).turn / 100 * r * 1.6, high = s.plugged ? 0.13 : 0.2;
      leads(unit, L, r);
      pen(unit, [zigzag(r, high)]);
      const pad = s.pads[1];
      pen(unit, [[[pad.u, pad.v], [pad.u, 0.5], [at, 0.5]]], WHITE, 0.8);
      arrow(unit, [at, 0.5], [at, high + 0.05], GREEN);
    },
    ldr(s, unit, L) {
      const R = s.plugged ? 0.28 : 0.46, r = R * 0.72;
      leads(unit, L, R);
      circle(0, 0, R); ctx.fillStyle = TILE; ctx.fill(); ink(unit, WHITE, 0.8);
      pen(unit, [[[-R, 0], ...zigzag(r, R * 0.32), [R, 0]]]);
      const light = 0.3 + valuesOf(s.p).light / 100 * 0.7;
      ctx.save(); ctx.globalAlpha = light;
      const sun = `rgba(255,217,102,${light.toFixed(2)})`;
      arrow(unit, [-0.72, -0.62], [-0.46, -0.4], sun); arrow(unit, [-0.48, -0.74], [-0.24, -0.5], sun);
      ctx.restore();
    },
    ntc(s, unit, L) {
      const r = s.plugged ? 0.25 : 0.5, warm = Math.max(0, Math.min(1, (valuesOf(s.p).temp + 10) / 110));
      leads(unit, L, r);
      pen(unit, [zigzag(r, s.plugged ? 0.13 : 0.2)]);
      pen(unit, [[[-r * 0.9, 0.36], [-r * 0.6, 0.36], [r * 0.7, -0.36]]], `hsl(${Math.round(200 - warm * 200)} 100% 66%)`, 0.9);
    },
    capacitor(s, unit, L, live) {
      const h = s.plugged ? 0.26 : 0.4;
      leads(unit, L, 0.1);
      const full = Math.min(1, Math.abs(live.volts ?? 0) / 9);
      if (full > 0.02) { ctx.globalAlpha = full * 0.8; ctx.fillStyle = GREEN; ctx.fillRect(-0.1, -h, 0.2, h * 2); ctx.globalAlpha = 1; }
      pen(unit, [[[-0.1, -h], [-0.1, h]], [[0.1, -h], [0.1, h]]], WHITE, 1.3);
      if (!s.plugged) wordAt(s, -0.34, -0.3, '+', Math.max(9, unit * 0.24), '#ff7a86', 700);
    },
    buzzer(s, unit, L, live) {
      const R = s.plugged ? 0.27 : 0.4;
      leads(unit, L, R);
      circle(0, 0, R); ctx.fillStyle = live.buzz ? '#0d3a2c' : TILE; ctx.fill(); ink(unit, live.buzz ? GREEN : WHITE);
      circle(0, 0, R * 0.25); ctx.fillStyle = live.buzz ? GREEN : WHITE; ctx.fill();
      if (live.buzz) for (let i = 0; i < 2; i++) {
        const t = (clock * 2.4 + i / 2) % 1;
        ctx.save(); ctx.globalAlpha = (1 - t) * 0.7; ctx.strokeStyle = GREEN; ctx.lineWidth = 0.05;
        circle(0, 0, R * (1 + t * 1.5)); ctx.stroke(); ctx.restore();
      }
    },
    npn(s, unit, L, live) { transistor(s, unit, live, false); },
    mosfet(s, unit, L, live) { transistor(s, unit, live, true); },
    motor(s, unit, L, live) {
      const R = Math.min(s.v1 - s.v0, s.u1 - s.u0) * 0.42, u = (s.u0 + s.u1) / 2, on = Math.abs(live.volts ?? 0) > 0.3, color = on ? GREEN : WHITE;
      box(s, unit);
      for (const pad of s.pads) pen(unit, [[[pad.u, pad.v], [u - Math.sqrt(Math.max(0, R * R - pad.v * pad.v)), pad.v]]]);
      if (on) glowDot(u, 0, R * 1.7, GREEN, 0.3);
      circle(u, 0, R); ctx.fillStyle = TILE; ctx.fill(); ink(unit, color);
      const turn = live.turn ?? 0;
      pen(unit, [0, 1, 2].map((i) => { const a = turn + i * TAU / 3; return [[u + Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62], [u + Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86]]; }), color, 1.3);
      wordAt(s, u, 0, 'M', Math.max(10, unit * R * 0.75), color, 700);
    },
    relay(s, unit, L, live) {
      box(s, unit);
      const [a, b, com, no, nc] = s.pads, to = live.on ? no : nc, color = live.on ? GREEN : WHITE;
      ctx.beginPath(); ctx.rect(-0.45, a.v - 0.17, 0.9, 0.34); ink(unit, color, 0.9);
      pen(unit, [[[a.u, a.v], [-0.45, a.v]], [[0.45, b.v], [b.u, b.v]], [[-0.45, a.v + 0.17], [0.45, a.v - 0.17]]], color, 0.9);
      pen(unit, [[[com.u, com.v], [com.u + 0.18, com.v - 0.34], [to.u - 0.12, com.v - 0.34], [to.u, to.v]]], color, 1.1);
      const size = Math.min(12, unit * 0.2);
      if (size > 6) [['COM', com], ['NO', no], ['NC', nc]].forEach(([t, q]) => wordAt(s, q.u, q.v + 0.24, t, size, '#6fc9a8'));
    },
    breadboard(s, unit) {
      box(s, unit, '#04100c');
      const by = s.pads;
      const hole = Math.max(0.07, 1 / unit);
      ctx.lineCap = 'round';
      // the hidden metal strips: five holes in a column are one connection
      ctx.strokeStyle = 'rgba(47,224,160,.13)'; ctx.lineWidth = 0.2; ctx.beginPath();
      for (let i = 0; i + 13 < by.length; i += 14) { ctx.moveTo(by[i].u, by[i].v); ctx.lineTo(by[i + 4].u, by[i + 4].v); ctx.moveTo(by[i + 5].u, by[i + 5].v); ctx.lineTo(by[i + 9].u, by[i + 9].v); }
      ctx.stroke();
      [[10, '#ff4d5e'], [11, '#5b8cff'], [12, '#5b8cff'], [13, '#ff4d5e']].forEach(([k, color]) => {
        const a = by[k], b = by[by.length - 14 + k];
        if (a && b) { ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.lineWidth = 0.08; ctx.beginPath(); ctx.moveTo(a.u, a.v); ctx.lineTo(b.u, b.v); ctx.stroke(); ctx.globalAlpha = 1; }
      });
      ctx.fillStyle = '#4fa98a';
      for (const q of by) ctx.fillRect(q.u - hole, q.v - hole, hole * 2, hole * 2);
    },
    arduino(s, unit, L, live) {
      box(s, unit, '#0a1a16', '#3a8f72');
      const size = Math.min(13, unit * 0.23), pins = s.p.pins ?? {};
      s.p.terms.forEach((t, i) => {
        const q = s.pads[i], n = /^D(\d+)$/.exec(t.name)?.[1], hot = live.running && ((n && pins[n] > 0.5) || t.name === '5V' || t.name === '3V3');
        if (size > 5.5) wordAt(s, q.u, q.v - Math.sign(q.v) * 0.42, n ?? (t.name === '3V3' ? '3.3' : t.name), n ? size : size * 0.82, hot ? '#d4ff00' : '#b6c2bd');
      });
      const [[lx, , lz], [ox, , oz]] = glowsOf(s.p.part).map((g) => g.p), led = glowsOf(s.p.part)[0].pin, lit = live.running && pins[led] > 0.5;
      if (lit) glowDot(lx, lz, 0.9, '#d4ff00', 0.8);
      circle(lx, lz, 0.15); ctx.fillStyle = lit ? '#d4ff00' : '#173a2f'; ctx.fill();
      circle(ox, oz, 0.12); ctx.fillStyle = live.running ? GREEN : '#173a2f'; ctx.fill();
      wordAt(s, lx + 0.5, lz, String(led), Math.max(7, size), '#6fc9a8');
      wordAt(s, 0.3, 0, 'BOARD', Math.max(10, unit * 0.62), '#6fc9a8', 800);
    },
  };

  function transistor(s, unit, live, gate) {
    const f = s.plugged ? 0.6 : 1, on = live.state > 0, color = on ? GREEN : WHITE;
    const pick = (...names) => s.pads[s.p.terms.findIndex((t) => names.includes(t.name))];
    const top = pick('collector', 'drain'), mid = pick('base', 'gate'), low = pick('emitter', 'source');
    const y = 0.16 * f, out = -0.24 * f, R = 0.46 * f;
    circle(0, 0, R); ctx.fillStyle = on ? '#0d3a2c' : TILE; ctx.fill(); ink(unit, color, 0.8);
    pen(unit, [[[-0.27 * f, y], [0.27 * f, y]]], WHITE, 1.5);
    pen(unit, [[[mid.u, mid.v], [0, gate ? y + 0.12 * f : y]]]);
    if (gate) pen(unit, [[[-0.24 * f, y + 0.12 * f], [0.24 * f, y + 0.12 * f]]]);
    for (const [q, mark] of [[top, false], [low, true]]) {
      const side = Math.sign(q.u) || 1, a = [side * 0.12 * f, y], b = [side * 0.32 * f, out];
      if (mark) arrow(unit, a, b, color); else pen(unit, [[a, b]]);
      pen(unit, [[b, [q.u, s.plugged ? out : 0], [q.u, q.v]]]);
    }
  }

  function box(s, unit, fill = TILE, edge = 'rgba(47,224,160,.45)') {
    ctx.beginPath();
    ctx.roundRect(s.u0, s.v0, s.u1 - s.u0, s.v1 - s.v0, 0.18);
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = Math.max(0.035, 1 / unit); ctx.stroke();
  }

  // The dark patch that hides the 3D part under its symbol.
  const corner = new THREE.Vector3();
  function cover(s) {
    const { min, max } = s.box, pts = [];
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(s.obj.matrixWorld).project(camera);
      pts.push([(corner.x + 1) / 2 * view.w, (1 - corner.y) / 2 * view.h]);
    }
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
      const out = [];
      for (const q of list) {
        while (out.length > 1) {
          const [a, b] = out.slice(-2);
          if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
          out.pop();
        }
        out.push(q);
      }
      return out.slice(0, -1);
    };
    ctx.beginPath();
    [...half(pts), ...half([...pts].reverse())].forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q)));
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = PAGE;
    ctx.lineWidth = 6; ctx.lineJoin = 'round';
    ctx.fill(); ctx.stroke();
  }

  // Everything the solver knows about one part, in the shape the symbols want.
  const turns = new WeakMap();
  function liveOf(s, result, dt) {
    const c = app.circuit, live = { running: c.running, bright: 0, burnt: c.burnt.has(s.p.id), held: c.held.has(s.obj) };
    if (!result) return live;
    const led = result.leds.get(s.obj), lamp = result.lamps.get(s.obj), motor = result.motors.get(s.obj);
    if (led) { live.I = live.burnt ? 0 : led.I; live.bright = live.I < LIVE ? 0 : Math.min(1, (live.I / 0.02) ** 0.6); }
    if (lamp) { live.I = Math.abs(lamp.I); live.bright = Math.min(1, (lamp.P / 0.45) ** 0.7); }
    if (motor) { live.volts = motor.V; live.I = Math.abs(motor.I); live.turn = (turns.get(s.obj) ?? 0) + motor.V * dt * 1.4; turns.set(s.obj, live.turn); }
    live.on = result.relays.get(s.obj)?.on;
    live.state = result.transistors.get(s.obj)?.state ?? 0;
    if (result.caps.has(s.obj)) live.volts = result.caps.get(s.obj).V;
    if (s.kind === 'buzzer') { const V = Math.abs(result.volt(s.p.terms[0]) - result.volt(s.p.terms[1])); live.buzz = V > 1.5; }
    if (s.kind === 'battery') live.I = result.batteries.find((b) => b.obj === s.obj)?.I;
    return live;
  }

  function labelOf(s, live) {
    const v = valuesOf(s.p), amps = live.I > LIVE ? `${(live.I * 1000).toFixed(live.I < 0.01 ? 1 : 0)} mA` : '';
    switch (s.kind) {
      case 'resistor': return prettyOhms(v.ohms);
      case 'battery': return [`${v.volts} V`, amps].filter(Boolean).join(', ');
      case 'pot': return `${prettyOhms(v.ohms)} at ${v.turn}%`;
      case 'switch': return v.on ? 'Closed' : 'Open';
      case 'led': return live.burnt ? 'Burned out' : amps || 'LED';
      case 'bulb': case 'motor': return amps || PARTS[s.kind].name;
      case 'capacitor': return live.running ? `${Math.abs(live.volts ?? 0).toFixed(1)} V` : `${v.uf} µF`;
      case 'ldr': return `Light ${v.light}%`;
      case 'ntc': return `${v.temp} °C`;
      case 'arduino': case 'breadboard': return '';
      default: return PARTS[s.kind].name;
    }
  }

  /* ----------------------------------------------------------- frame */

  function draw(dt) {
    const c = app.circuit, result = c.running ? c.last : null;
    clock += dt;
    base();
    ctx.clearRect(0, 0, view.w, view.h);
    const byWire = new Map((result?.wires ?? []).map((w) => [w.w.w.uid, w.I]));
    const seats = layout.seats.filter((s) => s.obj.visible && !s.obj.userData.hole);
    const lives = new Map(seats.map((s) => [s, liveOf(s, result, dt)]));
    const paint = (s) => {
      const unit = into(s);
      (SYMBOLS[s.kind] ?? ((q, n) => { box(q, n); }))(s, unit, s.L, lives.get(s));
      base();
    };

    // hide the solid parts first, so no wire starts out of sight; a breadboard already hides what is plugged into it
    const boards = seats.filter((s) => s.kind === 'breadboard');
    const onBoard = (s) => s.plugged && boards.some(({ area: r }) => s.c[0] > r.x0 && s.c[0] < r.x1 && s.c[1] > r.z0 && s.c[1] < r.z1);
    for (const s of seats) if (!onBoard(s)) cover(s);
    boards.forEach(paint);
    const flowing = app.$('#flowToggle').checked, hover = c.wiring && !c.linking && !c.hover && pointer.inside ? wireAt({ clientX: pointer.x, clientY: pointer.y }) : null;
    const drawn = layout.wires.map(({ w, path }) => {
      const I = byWire.get(w.uid) ?? 0;
      return { uid: w.uid, I, points: trace(path, w.uid === hover ? BAD : neonWire(w.color), Math.abs(I) > LIVE || w.uid === hover ? 1 : 0) };
    });
    if (flowing) for (const q of drawn) if (Math.abs(q.I) > LIVE) pulses(q.uid, q.points, q.I, dt);
    seats.filter((s) => s.kind !== 'breadboard').forEach(paint);

    // connection points, big and bright while wiring
    const r = Math.max(c.wiring ? 4 : 2.6, view.scale * (c.wiring ? 0.12 : 0.085));
    for (const s of seats) {
      if (s.kind === 'breadboard') continue;
      for (const q of s.pads) {
        const [x, y] = px(q.x, q.z);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = '#010504'; ctx.fill();
        ctx.lineWidth = Math.max(1.4, r * 0.45); ctx.strokeStyle = c.wiring ? '#3ee6ff' : GREEN; ctx.stroke();
      }
    }

    if (!state.presenting) for (const s of seats) {
      if (s.obj !== state.selected && !state.extra.has(s.obj)) continue;
      const m = s.kind === 'breadboard' ? 0.12 : 0.2, corners = [[s.u0 - m, s.v0 - m], [s.u1 + m, s.v0 - m], [s.u1 + m, s.v1 + m], [s.u0 - m, s.v1 + m]].map((q) => px(...s.toPlan(...q)));
      ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = PINK;
      ctx.beginPath(); corners.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (view.scale > 14) {
      const size = Math.max(11, Math.min(15, view.scale * 0.27));
      for (const s of seats) {
        if (s.plugged && view.scale < 45) continue;
        const live = lives.get(s), text = labelOf(s, live);
        if (!text) continue;
        const ys = [[s.u0, s.v0], [s.u1, s.v0], [s.u1, s.v1], [s.u0, s.v1]].map((q) => px(...s.toPlan(...q)));
        const xx = ys.map((q) => q[0]), yy = ys.map((q) => q[1]), left = Math.min(...xx), right = Math.max(...xx), low = Math.max(...yy);
        // under a part that lies flat, beside one that stands upright, so it never sits on a pin or a wire
        const e = px(...s.toPlan(1, 0)), o = px(...s.toPlan(0, 0)), upright = !TRUE_SIZE.has(s.kind) && Math.abs(e[1] - o[1]) > Math.abs(e[0] - o[0]);
        const x = upright ? right + 6 : (left + right) / 2, y = upright ? (Math.min(...yy) + low) / 2 : low + size * 0.9, align = upright ? 'left' : 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = '#010504'; ctx.lineJoin = 'round';
        ctx.font = `600 ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.strokeText(text, x, y);
        word(text, x, y, size, live.burnt ? BAD : live.I > LIVE ? '#d4ff00' : '#8fd9bd', align);
      }
    }

    // the wire being drawn
    if (c.linking) {
      const a = padOf(c.linking), end = c.hover ? padOf(c.hover) : null;
      if (a) {
        const [mx, my] = local({ clientX: pointer.x, clientY: pointer.y });
        const b = end ?? { ...toPage(mx, my), d: null };
        trace(route(a, b, [], []), PINK, 1);
      }
    }
    if (c.wiring && c.hover) {
      const q = padOf(c.hover);
      if (q) { const [x, y] = px(q.x, q.z); ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.lineWidth = 2.5; ctx.strokeStyle = PINK; ctx.stroke(); }
    }
  }

  const padOf = ({ p, t }) => layout?.byObj.get(p.obj)?.pads[t.i];
  function toPage(x, y) {
    const det = view.ax * view.by - view.bx * view.ay || 1, dx = x - view.ox, dy = y - view.oy;
    return { x: (dx * view.by - dy * view.bx) / det, z: (dy * view.ax - dx * view.ay) / det };
  }

  /* --------------------------------------------- what is under the pointer */

  function wireAt(event) {
    if (!layout || !view) return null;
    const [x, y] = local(event);
    let best = null, near = 9;
    for (const { w, path } of layout.wires) {
      for (let i = 1; i < path.length; i++) {
        const [ax, ay] = px(...path[i - 1]), [bx, by] = px(...path[i]);
        const l = (bx - ax) ** 2 + (by - ay) ** 2, t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0;
        const d = Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
        if (d < near) { near = d; best = w.uid; }
      }
    }
    return best;
  }

  // A symbol is bigger than the part under it, so all of it can be clicked.
  function pickAt(event) {
    if (!showing() || !layout || !view || canvas.hidden) return null;
    const { x, z } = toPage(...local(event));
    for (const s of [...layout.seats].reverse()) {
      if (s.kind === 'breadboard' || !s.obj.visible || s.obj.userData.locked || s.obj.userData.hole || !s.obj.parent) continue;
      const dx = (x - s.c[0]) / s.k, dz = (z - s.c[1]) / s.k, u = dx * s.ux + dz * s.uz, v = -dx * s.uz + dz * s.ux;
      if (u < s.u0 || u > s.u1 || v < s.v0 || v > s.v1) continue;
      const point = new THREE.Vector3(x, s.obj.position.y, z);
      return { object: s.obj, point, distance: camera.position.distanceTo(point), face: { normal: new THREE.Vector3(0, 1, 0), a: 0, b: 1, c: 2 }, faceIndex: 0 };
    }
    return null;
  }

  app.frameHooks.push((dt) => {
    const model = showing() ? app.circuit.model : null;
    const show = !!model?.parts.length;
    if (canvas.hidden === show) {
      canvas.hidden = !show;
      if (show) font = getComputedStyle(document.body).fontFamily || font;
      else { layout = null; layoutKey = ''; phases.clear(); }
    }
    if (!show) return;
    arrange(model);
    look();
    draw(Math.min(dt, 0.05));
  });

  app.neonCircuit = {
    get on() { return showing() && !canvas.hidden && !!layout; },
    covers: (obj) => showing() && !!layout?.byObj.has(obj),
    // where a leg or pin is on the screen, in page pixels
    screenOf(p, t) {
      const q = view && padOf({ p, t });
      if (!q) return null;
      const r = canvas.getBoundingClientRect(), [x, y] = px(q.x, q.z);
      return [r.left + x, r.top + y];
    },
    wireAt, pickAt,
  };
}
