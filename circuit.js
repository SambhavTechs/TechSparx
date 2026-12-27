// Circuits: wire parts together, press Run, and the circuit really works.
// A small solver finds the voltage everywhere, so LEDs and bulbs glow with the
// right brightness, motors drive SparxLogics, and wrong circuits fail the way
// real ones do (an LED with no resistor burns out).

import * as THREE from 'three';
import { PARTS, defaultsFor, makePart } from './machine.js';
import { terminalsOf, glowsOf, prettyOhms } from './electronics.js';
import { neonWire } from './neon-circuit.js';

const CONTACT = 0.16;                   // legs closer than this are touching
const WIRE_G = 20;                      // a wire is a tiny 0.05 ohm resistor
const GMIN = 1e-9;
const BASE_R = 500;                     // transistor base resistance
const GAIN_G = 100 / BASE_R;            // current gain of 100
const WIRE_COLORS = ['#e63946', '#1d1d24', '#2563eb', '#2ecc71', '#f4c20d', '#ffffff'];
const LED_DROP = { red: 1.9, yellow: 2.0, green: 2.1, white: 3.0, blue: 3.0 };
// Parts you can drag while the circuit runs: which setting changes and which way to drag.
const DRAGGABLE = {
  pot: { key: 'turn', min: 0, max: 100, sideways: true },
  ldr: { key: 'light', min: 0, max: 100, sideways: false },
  ntc: { key: 'temp', min: -10, max: 100, sideways: false },
};
const PIN_CHOICES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const DEFAULT_PROGRAM = [{ pin: 13, mode: 'blink', n: 1 }];
const MODES = [
  ['off', 'is off'], ['on', 'is on'], ['blink', 'blinks every (s)'], ['fade', 'fades every (s)'],
  ['follow', 'copies pin'], ['invert', 'does the opposite of pin'],
];

const valuesOf = (part) => ({ ...defaultsFor(part.kind), ...part.values });

function ledDrop(color) {
  const c = new THREE.Color(color);
  const hsl = c.getHSL({});
  if (hsl.l > 0.85 || hsl.s < 0.2) return LED_DROP.white;
  const hue = hsl.h * 360;
  if (hue < 20 || hue > 330) return LED_DROP.red;
  if (hue < 70) return LED_DROP.yellow;
  if (hue < 170) return LED_DROP.green;
  return LED_DROP.blue;
}

/* ----------------------------------------------------- linear algebra */

// Solves A x = b in place (A is an array of rows).
function gauss(A, b, n) {
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[best][col])) best = r;
    if (Math.abs(A[best][col]) < 1e-18) continue;
    if (best !== col) { [A[best], A[col]] = [A[col], A[best]]; [b[best], b[col]] = [b[col], b[best]]; }
    const pivot = A[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / pivot;
      if (!f) continue;
      const rowR = A[r], rowC = A[col];
      for (let c = col; c < n; c++) rowR[c] -= f * rowC[c];
      b[r] -= f * b[col];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c];
    x[r] = Math.abs(A[r][r]) < 1e-18 ? 0 : s / A[r][r];
  }
  return x;
}

/* =============================================================== setup */

export function initCircuit(app) {
  const { $, state, world, scene, camera } = app;
  const cache = new WeakMap();
  const diodeOn = new Map();
  const capV = new Map();               // voltage each capacitor has stored
  const qState = new Map();             // transistor: 0 off, 1 amplifying, 2 fully on
  const relayOn = new Map();
  const burnt = new Set();
  const stress = new Map();
  const held = new Set();
  const glowed = new Set();             // objects whose emissive glow we are currently driving
  let running = false;
  let wireMode = false;
  let time = 0;
  let model = null;                     // parts, wires and nets from the last step
  let result = null;                    // voltages and currents from the last step
  let wireColor = WIRE_COLORS[0];
  let linking = null;                   // first terminal chosen while drawing a wire
  let hover = null;
  let startedMotion = false;
  let report = '';
  let notified = false;

  /* -------------------------------------------------------- terminals */

  function localTerminals(obj, part) {
    const key = `${part.kind}|${JSON.stringify(part.values)}`;
    const found = cache.get(obj);
    if (found?.key === key) return found.list;
    const list = terminalsOf({ kind: part.kind, values: part.values });
    cache.set(obj, { key, list });
    return list;
  }

  function gather() {
    const parts = [];
    for (const obj of world.children) {
      const part = obj.userData.part;
      if (!part || obj.userData.hole) continue;
      const list = localTerminals(obj, part);
      if (!list) continue;
      obj.updateMatrixWorld();
      parts.push({
        obj, part, kind: part.kind, v: valuesOf(part), id: obj.userData.id,
        terms: list.map((term, i) => ({ ...term, i, w: new THREE.Vector3(...term.p).applyMatrix4(obj.matrixWorld) })),
      });
    }
    return parts;
  }

  /* ------------------------------------------------------------- nets */

  function buildNets(parts) {
    const all = [];
    for (const p of parts) for (const t of p.terms) { t.n = all.length; t.part = p; all.push(t); }
    const up = all.map((_, i) => i);
    const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    const join = (a, b) => { up[find(a)] = find(b); };

    const labels = new Map();
    for (const p of parts) {
      for (const t of p.terms) {
        const label = t.net ?? (p.kind === 'arduino' && t.name === 'GND' ? 'gnd' : null);
        if (!label) continue;
        const key = `${p.id}:${label}`;
        if (labels.has(key)) join(labels.get(key), t.n); else labels.set(key, t.n);
      }
    }

    const cell = 0.2;
    const grid = new Map();
    const at = (x, y, z) => `${x},${y},${z}`;
    for (const t of all) {
      const c = [Math.floor(t.w.x / cell), Math.floor(t.w.y / cell), Math.floor(t.w.z / cell)];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const o of grid.get(at(c[0] + dx, c[1] + dy, c[2] + dz)) ?? []) {
          if (o.part !== t.part && o.w.distanceTo(t.w) < CONTACT) join(o.n, t.n);
        }
      }
      const key = at(...c);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(t);
    }

    const byId = new Map(parts.map((p) => [p.id, p]));
    const wires = [];
    for (const p of parts) {
      for (const w of p.obj.userData.wires ?? []) {
        const other = byId.get(w.to?.id);
        const a = p.terms[w.a], b = other?.terms[w.to.i];
        if (a && b) wires.push({ w, a, b, owner: p.obj });
      }
    }
    const sizes = new Map();
    for (const t of all) sizes.set(find(t.n), (sizes.get(find(t.n)) ?? 0) + 1);
    for (const w of wires) sizes.set(find(w.a.n), (sizes.get(find(w.a.n)) ?? 0) + 1);
    return { parts, all, find, wires, lonely: (t) => (sizes.get(find(t.n)) ?? 0) < 2 && !wires.some((w) => w.a === t || w.b === t) };
  }

  /* ------------------------------------------------------- the solver */

  function level(rule, t, read) {
    switch (rule.mode) {
      case 'on': return 1;
      case 'blink': return (time % (rule.n * 1)) < rule.n / 2 ? 1 : 0;
      case 'fade': return 0.5 - 0.5 * Math.cos(time * Math.PI * 2 / Math.max(0.2, rule.n));
      case 'follow': return read(rule.n) ? 1 : 0;
      case 'invert': return read(rule.n) ? 0 : 1;
      default: return 0;
    }
  }

  function simulate(dt) {
    const parts = gather();
    const nets = buildNets(parts);
    const nodeOf = new Map();
    const node = (t) => {
      const r = nets.find(t.n);
      if (!nodeOf.has(r)) nodeOf.set(r, nodeOf.size);
      return nodeOf.get(r);
    };
    const G = [], S = [], D = [], grounds = [];
    const g = (a, b, value) => G.push({ a, b, g: value });
    const src = (a, b, I) => S.push({ a, b, I });

    const motors = [], lamps = [], leds = [], boards = [], batteries = [], Q = [], caps = [], relays = [], buzzers = [];

    for (const p of nets.parts) {
      const T = p.terms;
      const by = (name) => T.find((t) => t.name === name);
      switch (p.kind) {
        case 'battery': {
          const a = node(by('+')), b = node(by('−'));
          g(a, b, 1 / 0.3); src(a, b, p.v.volts / 0.3); grounds.push({ n: b, rank: 2 });
          batteries.push({ p, a, b });
          break;
        }
        case 'resistor': g(node(T[0]), node(T[1]), 1 / Math.max(1, p.v.ohms)); break;
        case 'led': case 'diode': {
          const ref = { a: node(T[0]), k: node(T[1]), Vf: p.kind === 'led' ? ledDrop(p.part.color) : 0.7, Rs: p.kind === 'led' ? 8 : 1, p, id: p.id };
          if (!burnt.has(p.id)) D.push(ref);
          if (p.kind === 'led') leds.push(ref);
          break;
        }
        case 'bulb': { const e = { a: node(T[0]), b: node(T[1]), R: 60, p }; g(e.a, e.b, 1 / e.R); lamps.push(e); break; }
        case 'switch': g(node(T[0]), node(T[1]), p.v.on ? 100 : GMIN); break;
        case 'button': g(node(T[0]), node(T[1]), held.has(p.obj) ? 100 : GMIN); break;
        case 'pot': {
          const turn = Math.min(0.999, Math.max(0.001, p.v.turn / 100));
          g(node(T[0]), node(T[1]), 1 / Math.max(1, p.v.ohms * turn));
          g(node(T[1]), node(T[2]), 1 / Math.max(1, p.v.ohms * (1 - turn)));
          break;
        }
        case 'ldr': g(node(T[0]), node(T[1]), 1 / (500 + (1 - p.v.light / 100) ** 2 * 150000)); break;
        case 'capacitor': {
          const e = { a: node(T[0]), b: node(T[1]), p, id: p.id };
          const gc = p.v.uf * 1e-6 / Math.max(dt, 0.001);
          g(e.a, e.b, gc); src(e.a, e.b, gc * (capV.get(p.id) ?? 0));
          caps.push(e);
          break;
        }
        case 'npn': Q.push({ kind: 'npn', c: node(T[0]), b: node(T[1]), e: node(T[2]), p, id: p.id }); break;
        case 'mosfet': Q.push({ kind: 'mosfet', d: node(T[0]), gt: node(T[1]), s: node(T[2]), p, id: p.id }); break;
        case 'relay': {
          const e = { A: node(T[0]), B: node(T[1]), com: node(T[2]), no: node(T[3]), nc: node(T[4]), p, id: p.id };
          const on = relayOn.get(p.id) ?? false;
          g(e.A, e.B, 1 / 100); g(e.com, e.no, on ? 100 : GMIN); g(e.com, e.nc, on ? GMIN : 100);
          relays.push(e);
          break;
        }
        case 'buzzer': { const e = { a: node(T[0]), b: node(T[1]), p }; g(e.a, e.b, 1 / 800); buzzers.push(e); break; }
        case 'ntc': {
          const kelvin = p.v.temp + 273.15;
          g(node(T[0]), node(T[1]), 1 / Math.max(20, 10000 * Math.exp(3950 * (1 / kelvin - 1 / 298.15))));
          break;
        }
        case 'motor': { const e = { a: node(T[0]), b: node(T[1]), p }; g(e.a, e.b, 1 / 12); motors.push(e); break; }
        case 'arduino': {
          const gnd = node(by('GND'));
          grounds.push({ n: gnd, rank: 0 });
          for (const [name, volts] of [['5V', 5], ['3V3', 3.3]]) {
            const n = node(by(name));
            g(n, gnd, 1 / 0.5); src(n, gnd, volts / 0.5);
          }
          const program = p.obj.userData.program ?? DEFAULT_PROGRAM;
          const outputs = new Map(program.map((rule) => [rule.pin, rule]));
          const readPin = (pin) => {
            const found = by(`D${pin}`);
            return found ? (result?.v.get(`${p.id}:${found.i}`) ?? 0) > 2.5 : false;
          };
          for (const t of T) {
            if (!/^D\d+$/.test(t.name)) continue;
            const pinNumber = +t.name.slice(1);
            const n = node(t);
            const rule = outputs.get(pinNumber);
            const duty = rule ? level(rule, time, readPin) : 0;
            if (rule) { g(n, gnd, 1 / 25); src(n, gnd, 5 * duty / 25); } else g(n, gnd, 1e-5);
            p.pins ??= {};
            p.pins[pinNumber] = duty;
          }
          boards.push(p);
          break;
        }
        default: break;
      }
    }
    const wireElements = nets.wires.map((w) => ({ w, a: node(w.a), b: node(w.b) }));
    for (const w of wireElements) g(w.a, w.b, WIRE_G);

    // each connected group needs one reference node (0 volts)
    const count = nodeOf.size;
    const up = Array.from({ length: count }, (_, i) => i);
    const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (const e of [...G, ...S]) up[find(e.a)] = find(e.b);
    for (const d of D) up[find(d.a)] = find(d.k);
    for (const q of Q) {
      const [x, y, z] = q.kind === 'npn' ? [q.c, q.b, q.e] : [q.d, q.gt, q.s];
      up[find(x)] = find(z); up[find(y)] = find(z);
    }
    const reference = new Map();
    for (const gr of grounds.sort((x, y) => x.rank - y.rank)) if (!reference.has(find(gr.n))) reference.set(find(gr.n), gr.n);
    const unknown = new Int32Array(count).fill(-1);
    let m = 0;
    for (let i = 0; i < count; i++) if (reference.has(find(i)) && reference.get(find(i)) !== i) unknown[i] = m++;

    const voltages = new Float64Array(count);
    const states = D.map((d) => diodeOn.get(d.id) ?? false);
    const qs = Q.map((q) => qState.get(q.id) ?? 0);
    for (let pass = 0; pass < 30 && m; pass++) {
      const A = Array.from({ length: m }, () => new Float64Array(m));
      const b = new Float64Array(m);
      for (let i = 0; i < m; i++) A[i][i] += GMIN;
      const stamp = (x, y, value) => {
        const i = unknown[x], j = unknown[y];
        if (i >= 0) A[i][i] += value;
        if (j >= 0) A[j][j] += value;
        if (i >= 0 && j >= 0) { A[i][j] -= value; A[j][i] -= value; }
      };
      const inject = (x, y, I) => { if (unknown[x] >= 0) b[unknown[x]] += I; if (unknown[y] >= 0) b[unknown[y]] -= I; };
      const cell = (r, c, value) => { if (unknown[r] >= 0 && unknown[c] >= 0) A[unknown[r]][unknown[c]] += value; };
      const rhs = (r, value) => { if (unknown[r] >= 0) b[unknown[r]] += value; };
      for (const e of G) stamp(e.a, e.b, e.g);
      for (const e of S) inject(e.a, e.b, e.I);
      D.forEach((d, i) => {
        if (states[i]) { stamp(d.a, d.k, 1 / d.Rs); inject(d.a, d.k, d.Vf / d.Rs); } else stamp(d.a, d.k, GMIN);
      });
      Q.forEach((q, i) => {
        if (q.kind === 'npn') {
          if (qs[i] === 0) { stamp(q.b, q.e, GMIN); stamp(q.c, q.e, GMIN); return; }
          stamp(q.b, q.e, 1 / BASE_R); inject(q.b, q.e, 0.7 / BASE_R);
          if (qs[i] === 1) {
            cell(q.c, q.b, GAIN_G); cell(q.c, q.e, -GAIN_G); cell(q.e, q.b, -GAIN_G); cell(q.e, q.e, GAIN_G);
            rhs(q.c, GAIN_G * 0.7); rhs(q.e, -GAIN_G * 0.7);
          } else stamp(q.c, q.e, 1 / 4);
        } else stamp(q.d, q.s, qs[i] ? 1 : GMIN);
      });
      const x = gauss(A, b, m);
      for (let i = 0; i < count; i++) voltages[i] = unknown[i] >= 0 ? x[unknown[i]] : 0;
      let changed = false;
      D.forEach((d, i) => {
        const drop = voltages[d.a] - voltages[d.k];
        const next = drop > d.Vf;
        if (next !== states[i]) { states[i] = next; changed = true; }
      });
      Q.forEach((q, i) => {
        let next;
        if (q.kind === 'npn') {
          const vbe = voltages[q.b] - voltages[q.e], vce = voltages[q.c] - voltages[q.e];
          next = vbe > 0.7 ? (qs[i] === 2 ? (vce > 0.7 ? 1 : 2) : (vce < 0.25 ? 2 : 1)) : 0;
        } else next = voltages[q.gt] - voltages[q.s] > 2.5 ? 1 : 0;
        if (next !== qs[i]) { qs[i] = next; changed = true; }
      });
      if (!changed) break;
    }
    D.forEach((d, i) => diodeOn.set(d.id, states[i]));
    Q.forEach((q, i) => qState.set(q.id, qs[i]));

    const v = new Map();
    const volt = (t) => { const k = nodeOf.get(nets.find(t.n)); return k === undefined ? 0 : voltages[k]; };
    for (const p of nets.parts) for (const t of p.terms) if (/^D\d+$/.test(t.name)) v.set(`${p.id}:${t.i}`, volt(t));

    const out = { v, leds: new Map(), lamps: new Map(), motors: new Map(), batteries: [], wires: [], nets, boards, volt };
    D.forEach((d, i) => {
      if (!leds.includes(d)) return;
      const drop = voltages[d.a] - voltages[d.k];
      const I = states[i] ? (drop - d.Vf) / d.Rs : 0;
      out.leds.set(d.p.obj, { I, drop });
    });
    for (const l of lamps) {
      const V = voltages[l.a] - voltages[l.b];
      out.lamps.set(l.p.obj, { V, I: V / l.R, P: V * V / l.R });
    }
    for (const mo of motors) {
      const V = voltages[mo.a] - voltages[mo.b];
      const wired = !nets.lonely(mo.p.terms[0]) || !nets.lonely(mo.p.terms[1]);
      out.motors.set(mo.p.obj, { V, I: V / 12, wired });
    }
    for (const bt of batteries) {
      const V = voltages[bt.a] - voltages[bt.b];
      out.batteries.push({ obj: bt.p.obj, I: (bt.p.v.volts - V) / 0.3 });
    }
    out.caps = new Map(); out.relays = new Map(); out.transistors = new Map(); out.buzz = 0;
    for (const c of caps) {
      const V = voltages[c.a] - voltages[c.b];
      out.caps.set(c.p.obj, { V });
      if (dt > 0) capV.set(c.id, V);
    }
    for (const r of relays) {
      const V = Math.abs(voltages[r.A] - voltages[r.B]);
      const on = V > 3.5 ? true : V < 1.5 ? false : (relayOn.get(r.id) ?? false);
      relayOn.set(r.id, on);
      out.relays.set(r.p.obj, { on, V });
    }
    Q.forEach((q, i) => {
      const I = q.kind === 'npn'
        ? (qs[i] === 1 ? GAIN_G * (voltages[q.b] - voltages[q.e] - 0.7) : qs[i] === 2 ? (voltages[q.c] - voltages[q.e]) / 4 : 0)
        : (qs[i] ? (voltages[q.d] - voltages[q.s]) : 0);
      out.transistors.set(q.p.obj, { state: qs[i], I });
    });
    for (const z of buzzers) {
      const V = Math.abs(voltages[z.a] - voltages[z.b]);
      if (V > 1.5) out.buzz = Math.max(out.buzz, Math.min(1, V / 4));
    }
    out.wires = wireElements.map((w) => ({ ...w, I: (voltages[w.a] - voltages[w.b]) * WIRE_G }));

    // too much current ruins an LED
    for (const [obj, r] of out.leds) {
      const id = obj.userData.id;
      if (r.I > 0.04) stress.set(id, (stress.get(id) ?? 0) + dt * 6 * (r.I / 0.04));
      if ((stress.get(id) ?? 0) > 1 && !burnt.has(id)) {
        burnt.add(id);
        app.toast('Pop! An LED burned out. Put a resistor in line with it.');
      }
    }
    return out;
  }

  /* ----------------------------------------------------------- glow */

  const glowGroup = new THREE.Group();
  scene.add(glowGroup);
  const halo = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  })();
  const sprites = [];
  const lights = [];
  for (let i = 0; i < 4; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 7, 2);
    light.visible = false;
    glowGroup.add(light);
    lights.push(light);
  }
  const flat = () => !!app.neonCircuit?.on;      // the 2D view draws its own circuit (neon-circuit.js)
  const takeSprite = (i) => {
    if (!sprites[i]) {
      sprites[i] = new THREE.Sprite(new THREE.SpriteMaterial({
        map: halo, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
      }));
      sprites[i].renderOrder = 15;
      glowGroup.add(sprites[i]);
    }
    return sprites[i];
  };

  function lightUp(entries) {
    let used = 0;
    entries.sort((x, y) => y.b - x.b);
    entries.forEach((e, i) => {
      const s = takeSprite(i);
      s.visible = e.b > 0.02;
      s.position.copy(e.at);
      s.material.color.set(e.color);
      s.material.opacity = Math.min(1, e.b * 1.1);
      s.scale.setScalar(e.size * (0.55 + e.b * 0.9));
      if (e.b > 0.05 && used < lights.length) {
        const l = lights[used++];
        l.visible = true;
        l.position.copy(e.at).y += 0.3;
        l.color.set(e.color);
        l.intensity = e.b * 9;
      }
    });
    for (let i = entries.length; i < sprites.length; i++) sprites[i].visible = false;
    for (let i = used; i < lights.length; i++) { lights[i].visible = false; lights[i].intensity = 0; }
  }

  function dark() {
    sprites.forEach((s) => { s.visible = false; });
    lights.forEach((l) => { l.visible = false; l.intensity = 0; });
    for (const o of glowed) if (world.children.includes(o)) app.highlight(o, o === state.selected || state.extra.has(o));
    glowed.clear();
  }

  const brightness = (I) => (I < 3e-4 ? 0 : Math.min(1, (I / 0.02) ** 0.6));

  function glowAll(r) {
    const entries = [];
    const glowing = new Set();
    const addGlow = (obj, spec, b, color) => {
      const at = new THREE.Vector3(...spec.p).applyMatrix4(obj.matrixWorld);
      entries.push({ at, b, color, size: spec.size * obj.scale.x });
    };
    for (const [obj, e] of r.leds) {
      const b = burnt.has(obj.userData.id) ? 0 : brightness(e.I);
      const color = obj.userData.part.color;
      addGlow(obj, glowsOf(obj.userData.part)[0], b, color);
      obj.material.emissive.set(color).multiplyScalar(b * 0.55);
      glowing.add(obj);
    }
    for (const [obj, e] of r.lamps) {
      const b = Math.min(1, (e.P / 0.45) ** 0.7);
      addGlow(obj, glowsOf(obj.userData.part)[0], b, '#ffc766');
      obj.material.emissive.set('#ffb347').multiplyScalar(b * 0.5);
      glowing.add(obj);
    }
    for (const p of r.boards) {
      const [pin13, power] = glowsOf(p.part);
      addGlow(p.obj, pin13, p.pins?.[13] > 0.5 ? 1 : 0, '#ffd166');
      addGlow(p.obj, power, 0.8, power.color);
    }
    for (const o of glowed) if (!glowing.has(o) && world.children.includes(o)) app.highlight(o, o === state.selected || state.extra.has(o));
    glowed.clear();
    glowing.forEach((o) => glowed.add(o));
    lightUp(flat() ? [] : entries);
  }

  /* ----------------------------------------------------------- wires */

  const wireGroup = new THREE.Group();
  scene.add(wireGroup);
  const wireMeshes = new Map();
  const flow = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.075, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0x8ff7ff, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending }),
    700,
  );
  flow.count = 0;
  flow.frustumCulled = false;
  flow.renderOrder = 14;
  scene.add(flow);

  function curveOf(a, b) {
    const lift = Math.min(3.2, 0.5 + a.distanceTo(b) * 0.28);
    return new THREE.CubicBezierCurve3(a, a.clone().add(new THREE.Vector3(0, lift, 0)), b.clone().add(new THREE.Vector3(0, lift, 0)), b);
  }

  function drawWires(nets) {
    const alive = new Set();
    for (const { w, a, b } of nets.wires) {
      alive.add(w.uid);
      const key = `${a.w.toArray().map((n) => n.toFixed(3))}|${b.w.toArray().map((n) => n.toFixed(3))}|${w.color}`;
      let entry = wireMeshes.get(w.uid);
      if (entry && entry.key === key) continue;
      if (!entry) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({
          color: w.color, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, metalness: 0,
        }));
        mesh.castShadow = true;
        mesh.userData.wire = w.uid;
        wireGroup.add(mesh);
        entry = { mesh };
        wireMeshes.set(w.uid, entry);
      }
      const curve = curveOf(a.w.clone(), b.w.clone());
      entry.mesh.geometry.dispose();
      entry.mesh.geometry = new THREE.TubeGeometry(curve, 28, 0.05, 8, false);
      entry.mesh.material.color.set(w.color);
      entry.points = curve.getSpacedPoints(32);
      entry.length = a.w.distanceTo(b.w) + 1;
      entry.key = key;
    }
    for (const [uid, entry] of wireMeshes) {
      if (alive.has(uid)) continue;
      entry.mesh.geometry.dispose();
      entry.mesh.material.dispose();
      wireGroup.remove(entry.mesh);
      wireMeshes.delete(uid);
    }
  }

  const dummy = new THREE.Object3D();
  function drawFlow(wires, dt) {
    let n = 0;
    if ($('#flowToggle').checked) {
      for (const { w, I } of wires) {
        const entry = wireMeshes.get(w.w.uid);
        if (!entry?.points || Math.abs(I) < 3e-4 || n > 660) continue;
        entry.phase = ((entry.phase ?? 0) + dt * Math.sign(I) * (0.5 + Math.min(2.5, Math.abs(I) * 90))) % 1;
        const dots = Math.max(2, Math.round(entry.length / 1.3));
        for (let k = 0; k < dots; k++) {
          const u = (((k / dots + entry.phase) % 1) + 1) % 1;
          const p = entry.points[Math.min(entry.points.length - 1, Math.floor(u * (entry.points.length - 1)))];
          dummy.position.copy(p);
          dummy.scale.setScalar(0.6 + Math.min(0.9, Math.abs(I) * 40));
          dummy.updateMatrix();
          flow.setMatrixAt(n++, dummy.matrix);
        }
      }
    }
    flow.count = n;
    flow.instanceMatrix.needsUpdate = true;
  }

  /* ------------------------------------------------- terminal markers */

  const markers = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.09, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x3ee6ff, transparent: true, opacity: 0.9, depthTest: false }),
    500,
  );
  markers.renderOrder = 13;
  markers.frustumCulled = false;
  markers.count = 0;
  scene.add(markers);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.22, 0.03, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xff4fa3, depthTest: false, transparent: true, opacity: 0.95 }),
  );
  ring.renderOrder = 16;
  ring.visible = false;
  scene.add(ring);
  const preview = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff4fa3, depthTest: false }));
  preview.renderOrder = 16;
  preview.visible = false;
  preview.frustumCulled = false;
  scene.add(preview);
  const tip = Object.assign(document.createElement('div'), { id: 'termTip', hidden: true });
  $('#stage').append(tip);

  app.hiddenInPictures.push(() => [glowGroup, flow, markers, ring, preview, wireGroup]);

  function nearestTerminal(event, parts) {
    const rect = app.renderer.domElement.getBoundingClientRect();
    let best = null, bestD = 18 * 18;
    const v = new THREE.Vector3();
    for (const p of parts) {
      for (const t of p.terms) {
        v.copy(t.w).project(camera);
        if (v.z > 1) continue;
        const pad = flat() ? app.neonCircuit.screenOf(p, t) : null;
        const dx = (pad ? pad[0] : rect.left + (v.x + 1) / 2 * rect.width) - event.clientX;
        const dy = (pad ? pad[1] : rect.top + (1 - v.y) / 2 * rect.height) - event.clientY;
        const d = dx * dx + dy * dy - (p.kind === 'breadboard' ? 0 : 60);   // loose legs win ties
        if (d < bestD) { bestD = d; best = { p, t }; }
      }
    }
    return best;
  }

  /* ---------------------------------------------------- wire drawing */

  function setWireMode(on) {
    wireMode = on;
    linking = null;
    preview.visible = ring.visible = false;
    tip.hidden = true;
    $('#wireBtn').classList.toggle('active', on);
    document.body.classList.toggle('wiring', on);
    if (on) app.toast('Click a leg or pin, then click where it should connect. Click a wire to remove it.');
  }

  function addWire(from, to) {
    const before = app.snapshot();
    const owner = from.p.obj;
    owner.userData.wires = [...(owner.userData.wires ?? []), {
      uid: `w${Math.random().toString(36).slice(2, 9)}`, a: from.t.i, to: { id: to.p.id, i: to.t.i }, color: wireColor,
    }];
    app.pushUndo(before);
  }

  function removeWire(uid) {
    const owner = world.children.find((o) => o.userData.wires?.some((w) => w.uid === uid));
    if (!owner) return;
    const before = app.snapshot();
    owner.userData.wires = owner.userData.wires.filter((w) => w.uid !== uid);
    app.pushUndo(before);
    app.toast('Wire removed');
  }

  const onCanvas = (event) => event.target === app.renderer.domElement;

  window.addEventListener('pointerdown', (event) => {
    if (!wireMode || event.button !== 0 || !onCanvas(event) || app.walking) return;
    const near = nearestTerminal(event, gather());
    if (near) {
      event.stopPropagation();
      event.preventDefault();
      if (!linking) { linking = near; return; }
      if (linking.p.obj === near.p.obj && linking.t.i === near.t.i) { linking = null; return; }
      addWire(linking, near);
      linking = null;
      return;
    }
    app.aim(event);
    const hit = flat() ? app.neonCircuit.wireAt(event) : app.raycaster.intersectObjects(wireGroup.children, false)[0]?.object.userData.wire;
    if (hit && !linking) { event.stopPropagation(); removeWire(hit); return; }
    linking = null;
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (!wireMode || !onCanvas(event)) return;
    const parts = gather();
    const near = nearestTerminal(event, parts);
    hover = near;
    ring.visible = !!near;
    if (near) {
      ring.position.copy(near.t.w);
      ring.quaternion.copy(camera.quaternion);
      tip.hidden = false;
      tip.textContent = near.p.kind === 'breadboard' ? `Hole ${near.t.name}` : `${near.p.obj.userData.name}: ${near.t.name}`;
      const frame = app.$('#stage').getBoundingClientRect();
      tip.style.left = `${event.clientX - frame.left + 14}px`;
      tip.style.top = `${event.clientY - frame.top - 28}px`;
    } else tip.hidden = true;
    if (linking) {
      const end = near ? near.t.w : (() => { app.aim(event); const d = camera.position.distanceTo(linking.t.w); return app.raycaster.ray.at(d, new THREE.Vector3()); })();
      preview.geometry.dispose();
      preview.geometry = new THREE.BufferGeometry().setFromPoints(curveOf(linking.t.w.clone(), end.clone()).getPoints(24));
      preview.visible = true;
    } else preview.visible = false;
  });

  window.addEventListener('keydown', (event) => {
    if (wireMode && event.key === 'Escape') { event.stopPropagation(); setWireMode(false); }
  }, true);

  /* ------------------------------------------------ plugging in parts */

  // Legs dropped near a breadboard snap into its holes.
  function plug(obj) {
    const part = obj.userData.part;
    const list = part && localTerminals(obj, part);
    if (!list || part.kind === 'breadboard' || !list.every((t) => t.p[1] < 0.1)) return;
    const boards = world.children.filter((o) => o !== obj && o.userData.part?.kind === 'breadboard');
    if (!boards.length) return;
    obj.updateMatrixWorld();
    const mine = list.map((t) => new THREE.Vector3(...t.p).applyMatrix4(obj.matrixWorld));
    const holes = boards.flatMap((b) => {
      b.updateMatrixWorld();
      return localTerminals(b, b.userData.part).map((t) => new THREE.Vector3(...t.p).applyMatrix4(b.matrixWorld));
    });
    const nearest = (p) => holes.reduce((best, h) => (h.distanceTo(p) < best.distanceTo(p) ? h : best), holes[0]);
    const target = nearest(mine[0]);
    const shift = target.clone().sub(mine[0]);
    if (Math.hypot(shift.x, shift.z) > 0.4 || Math.abs(shift.y) > 0.7) return;
    if (!mine.slice(1).every((p) => nearest(p.clone().add(shift)).distanceTo(p.clone().add(shift)) < 0.06)) return;
    obj.position.add(shift);
    obj.updateMatrixWorld();
  }

  app.dragHooks.push(plug);

  /* ------------------------------------------- touching a running part */

  function refit(obj, values) {
    const part = { ...obj.userData.part, values: { ...obj.userData.part.values, ...values } };
    const geometry = makePart(part.kind, part.values, part.color);
    app.reshape(obj, () => { obj.userData.part = part; app.replaceGeometry(obj, geometry); });
    app.revision++;
    if (state.selected === obj) app.refreshInspector();
  }

  let drag = null;
  const handled = (event) => {
    if (!running || wireMode || !onCanvas(event) || event.button !== 0) return null;
    const hit = app.pick(event);
    const obj = hit?.object;
    return ['switch', 'button', ...Object.keys(DRAGGABLE)].includes(obj?.userData.part?.kind) ? obj : null;
  };

  window.addEventListener('pointerdown', (event) => {
    const obj = handled(event);
    if (!obj) return;
    event.stopPropagation();
    event.preventDefault();
    const kind = obj.userData.part.kind;
    if (kind === 'switch') { refit(obj, { on: obj.userData.part.values.on ? 0 : 1 }); return; }
    if (kind === 'button') { held.add(obj); return; }
    drag = { obj, kind, x: event.clientX, y: event.clientY, value: valuesOf(obj.userData.part)[DRAGGABLE[kind].key] };
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const { key, min, max, sideways } = DRAGGABLE[drag.kind];
    const delta = sideways ? event.clientX - drag.x : drag.y - event.clientY;
    const value = Math.max(min, Math.min(max, Math.round(drag.value + delta / 2)));
    if (valuesOf(drag.obj.userData.part)[key] !== value) refit(drag.obj, { [key]: value });
  });
  const release = () => { held.clear(); drag = null; };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  /* -------------------------------------------------------- the panel */

  const swatches = $('#wireColors');
  for (const color of WIRE_COLORS) {
    const b = Object.assign(document.createElement('button'), { className: 'swatch', type: 'button' });
    b.style.background = color;
    b.style.setProperty('--neon', neonWire(color));      // how this wire looks in the 2D view
    b.setAttribute('aria-label', `Wire color ${color}`);
    b.addEventListener('click', () => {
      wireColor = color;
      swatches.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === b));
    });
    if (color === wireColor) b.classList.add('on');
    swatches.append(b);
  }

  function syncButtons() {
    $('#circuitRun span').textContent = running ? 'Stop' : 'Run';
    $('#circuitRun').classList.toggle('running', running);
    $('#circuitBtn').classList.toggle('active', !$('#circuitPanel').hidden);
  }

  function run() {
    if (running) return stop();
    burnt.clear(); stress.clear(); diodeOn.clear(); capV.clear(); qState.clear(); relayOn.clear();
    time = 0;
    running = true;
    notified = false;
    result = null;
    syncButtons();
    const probe = simulate(0);
    result = probe;
    startedMotion = false;
    if ([...probe.motors.values()].some((m) => m.wired)) {
      app.motion?.toggle(true);
      app.motion?.play();
      startedMotion = true;
    }
    return true;
  }

  // The buzzer: one square wave, louder with more voltage.
  let audio = null;
  function sound(level) {
    const wanted = $('#soundToggle').checked ? level : 0;
    if (!audio) {
      if (!wanted) return;
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const ctx = new Context();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 2300;
      gain.gain.value = 0;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      audio = { ctx, gain };
    }
    if (wanted && audio.ctx.state === 'suspended') audio.ctx.resume();
    audio.gain.gain.setTargetAtTime(wanted * 0.03, audio.ctx.currentTime, 0.02);
  }

  function stop() {
    running = false;
    held.clear();
    dark();
    sound(0);
    flow.count = 0;
    if (startedMotion) app.motion?.end();
    startedMotion = false;
    result = null;
    syncButtons();
    return false;
  }

  function toggle(show) {
    const open = show ?? $('#circuitPanel').hidden;
    $('#circuitPanel').hidden = !open;
    if (!open) { stop(); setWireMode(false); markers.count = 0; }
    syncButtons();
  }

  // A small working circuit to start from: a battery, a switch, a resistor and an LED in one loop.
  function sample() {
    const before = app.snapshot();
    const right = world.children.filter((o) => o.visible).reduce((x, o) => Math.max(x, app.worldBox(o).max.x), -Infinity);
    const cx = Number.isFinite(right) ? right + 7 : 0;
    const put = (kind, x, z, turn, values = {}, color = PARTS[kind].color) => {
      const all = { ...defaultsFor(kind), ...values };
      const obj = app.addObject(makePart(kind, all, color), PARTS[kind].name, { part: { kind, values: all, color }, free: true });
      obj.userData.own = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn).toArray();
      app.place(obj, new THREE.Vector3(cx + x, 0, z), new THREE.Vector3(0, 1, 0));
      return obj;
    };
    const battery = put('battery', -4.5, 0, Math.PI / 2, { volts: 9 }), resistor = put('resistor', 0, -3, 0, { ohms: 330 });
    const led = put('led', 4.5, 0, -Math.PI / 2, {}, '#c8ff00'), gate = put('switch', 0, 3, 0, { on: 0 });
    const join = (from, a, to, i) => {
      from.userData.wires = [...(from.userData.wires ?? []), { uid: `w${Math.random().toString(36).slice(2, 9)}`, a, to: { id: to.userData.id, i }, color: '#2ecc71' }];
    };
    join(battery, 0, resistor, 0); join(resistor, 1, led, 0); join(led, 1, gate, 1); join(gate, 0, battery, 1);
    app.pushUndo(before);
    const slide = new THREE.Vector3(cx, app.controls.target.y, 0).sub(app.controls.target);      // bring it to the middle of the view
    app.controls.target.add(slide);
    camera.position.add(slide);
    app.controls.update();
    app.toast('Here is a starter circuit. Press Run, then click the switch.');
  }

  $('#circuitBtn').addEventListener('click', () => toggle());
  $('#circuitClose').addEventListener('click', () => toggle(false));
  $('#circuitRun').addEventListener('click', run);
  $('#wireBtn').addEventListener('click', () => setWireMode(!wireMode));
  $('#circuitSample').addEventListener('click', sample);
  app.closers.push(() => toggle(false));

  /* ---------------------------------------------- the Arduino blocks */

  let shownBoard = null;
  function editor() {
    const obj = state.selected;
    const isBoard = obj?.userData.part?.kind === 'arduino';
    $('#boardEditor').hidden = !isBoard || $('#circuitPanel').hidden;
    if (!isBoard) { shownBoard = null; return; }
    const program = obj.userData.program ?? DEFAULT_PROGRAM;
    const key = `${obj.userData.id}:${JSON.stringify(program)}`;
    if (shownBoard === key) return;
    shownBoard = key;
    const holder = $('#boardRules');
    holder.replaceChildren();
    const commit = (next) => {
      const before = app.snapshot();
      obj.userData.program = next;
      app.pushUndo(before);
      shownBoard = null;
      editor();
    };
    program.forEach((rule, i) => {
      const row = document.createElement('div');
      row.className = 'rule';
      const pin = Object.assign(document.createElement('select'), { ariaLabel: 'Pin' });
      PIN_CHOICES.forEach((n) => pin.add(new Option(`Pin ${n}`, n, false, n === rule.pin)));
      const mode = Object.assign(document.createElement('select'), { ariaLabel: 'What it does' });
      MODES.forEach(([m, label]) => mode.add(new Option(label, m, false, m === rule.mode)));
      const n = Object.assign(document.createElement('input'), {
        type: 'number', value: rule.n ?? 1, min: rule.mode === 'follow' || rule.mode === 'invert' ? 2 : 0.2,
        max: rule.mode === 'follow' || rule.mode === 'invert' ? 13 : 20, step: rule.mode === 'follow' || rule.mode === 'invert' ? 1 : 0.1,
      });
      n.hidden = !['blink', 'fade', 'follow', 'invert'].includes(rule.mode);
      const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'link danger', textContent: '✕', title: 'Remove this rule' });
      const edit = () => commit(program.map((r, k) => (k === i
        ? { pin: +pin.value, mode: mode.value, n: +n.value || 1 } : r)));
      pin.addEventListener('change', edit);
      mode.addEventListener('change', () => {
        if (mode.value === 'follow' || mode.value === 'invert') n.value = 2; else if (mode.value === 'blink' || mode.value === 'fade') n.value = 1;
        edit();
      });
      n.addEventListener('change', edit);
      remove.addEventListener('click', () => commit(program.filter((_, k) => k !== i)));
      row.append(pin, mode, n, remove);
      holder.append(row);
    });
  }

  $('#addRule').addEventListener('click', () => {
    const obj = state.selected;
    if (obj?.userData.part?.kind !== 'arduino') return;
    const program = obj.userData.program ?? DEFAULT_PROGRAM;
    const used = new Set(program.map((r) => r.pin));
    const pin = PIN_CHOICES.find((n) => !used.has(n));
    if (!pin) { app.toast('Every pin already has a rule.'); return; }
    const before = app.snapshot();
    obj.userData.program = [...program, { pin, mode: 'on', n: 1 }];
    app.pushUndo(before);
    shownBoard = null;
    editor();
  });
  app.refreshHooks.push(editor);

  /* -------------------------------------------------------- readouts */

  function describe() {
    $('#circuitSample').hidden = running || world.children.some((o) => PARTS[o.userData.part?.kind]?.group === 'electronics');
    if (!running) {
      const parts = gather().filter((p) => p.kind !== 'breadboard');
      const wires = parts.reduce((n, p) => n + (p.obj.userData.wires?.length ?? 0), 0);
      return parts.length
        ? `${parts.length} electronic part${parts.length === 1 ? '' : 's'}, ${wires} wire${wires === 1 ? '' : 's'}. Press Run to power it up.`
        : 'Start with the sample, or add a Battery, a Resistor and an LED from the Parts tab, join them with Wire, then press Run.';
    }
    const lines = [];
    const lit = [...result.leds].filter(([o, e]) => !burnt.has(o.userData.id) && e.I > 3e-4).length;
    const lamps = result.lamps.size, motors = [...result.motors.values()].filter((m) => m.wired);
    if (lamps) lines.push(`${[...result.lamps.values()].filter((l) => l.P > 0.02).length} of ${lamps} bulb${lamps === 1 ? '' : 's'} lit.`);
    if (motors.length) lines.push(`${motors.filter((m) => Math.abs(m.V) > 0.3).length} of ${motors.length} motor${motors.length === 1 ? '' : 's'} running.`);
    if (result.leds.size) lines.push(`${lit} of ${result.leds.size} LED${result.leds.size === 1 ? '' : 's'} lit.`);
    if (result.batteries.some((b) => b.I > 1.5)) lines.push('Short circuit! A wire joins the battery + and − with nothing in between.');
    const obj = state.selected;
    const mine = obj && (result.leds.get(obj) ?? result.lamps.get(obj) ?? result.motors.get(obj));
    if (mine) lines.push(`Picked part: ${(Math.abs(mine.I) * 1000).toFixed(1)} mA${mine.V !== undefined ? `, ${mine.V.toFixed(2)} V` : ''}.`);
    const extra = obj && (result.caps.get(obj) ? `Capacitor holds ${result.caps.get(obj).V.toFixed(2)} V.`
      : result.relays.get(obj) ? `Relay is ${result.relays.get(obj).on ? 'clicked on' : 'off'}.`
        : result.transistors.get(obj) ? `Transistor is ${['off', 'turning up the current', 'fully on'][result.transistors.get(obj).state]}.` : '');
    if (extra) lines.push(extra);
    if (result.buzz > 0) lines.push('Buzzing.');
    if (obj?.userData.part?.kind === 'resistor') lines.push(`Picked resistor: ${prettyOhms(valuesOf(obj.userData.part).ohms)}.`);
    if (burnt.size) lines.push(`${burnt.size} LED${burnt.size === 1 ? '' : 's'} burned out. Add a resistor and press Run again.`);
    return lines.join(' ') || 'Running. Nothing is powered yet. Check that the wires make a full loop.';
  }

  /* ------------------------------------------------------------ frame */

  let tick = 0;
  app.frameHooks.push((dt) => {
    const open = !$('#circuitPanel').hidden, plan = flat();
    wireGroup.visible = flow.visible = !plan;
    ring.material.visible = preview.material.visible = !plan;
    if (plan) markers.visible = false;
    if (open && !app.walking && !plan) {
      const parts = gather();
      let n = 0;
      for (const p of parts) {
        if (p.kind === 'breadboard') continue;
        for (const t of p.terms) {
          if (n >= 500) break;
          dummy.position.copy(t.w);
          dummy.scale.setScalar(wireMode ? 1.15 : 0.8);
          dummy.updateMatrix();
          markers.setMatrixAt(n++, dummy.matrix);
        }
      }
      markers.count = n;
      markers.instanceMatrix.needsUpdate = true;
      markers.visible = !state.presenting;
    }
    if (open || running || wireMeshes.size || app.blueprint?.on) {
      const parts = running ? null : gather();
      const nets = running ? null : buildNets(parts);
      if (running) {
        result = simulate(Math.min(dt, 0.05));
        time += Math.min(dt, 0.05);
        model = result.nets;
        drawWires(model);
        glowAll(result);
        drawFlow(result.wires, dt);
        sound(result.buzz);
      } else {
        model = nets;
        drawWires(nets);
        flow.count = 0;
      }
    }
    if (open && (tick += dt) > 0.25) {
      tick = 0;
      const text = describe();
      if (text !== report) { report = text; $('#circuitInfo').textContent = text; }
      $('#circuitInfo').classList.toggle('bad', /Short circuit|burned out/.test(text));
    }
  });

  // How hard each motor is being driven (-1 to 1), or null when none is wired up.
  function motorDrive() {
    if (!running || !result) return null;
    const wired = [...result.motors.values()].filter((m) => m.wired);
    if (!wired.length) return null;
    const strongest = wired.reduce((best, m) => (Math.abs(m.V) > Math.abs(best) ? m.V : best), 0);
    return Math.max(-2, Math.min(2, strongest / 6));
  }

  function interactive(event) { return handled(event); }

  Object.assign(app, {
    circuit: {
      get running() { return running; },
      get wiring() { return wireMode; },
      get last() { return result; },
      get model() { return model; },             // parts, wires and nets as they are now
      get linking() { return linking; }, get hover() { return hover; }, get held() { return held; },
      step(seconds) { for (let i = 0; i < Math.round(seconds / 0.02); i++) { result = simulate(0.02); time += 0.02; } return result; },
      get burnt() { return burnt; },
      run, stop, toggle, motorDrive, interactive, gather, buildNets, localTerminals,
    },
  });
}
