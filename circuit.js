// Circuits: wire parts together, press Run, and the circuit really works.
// A small solver finds the voltage everywhere, sixty times a second, so LEDs glow with the right brightness, motors turn,
// boards read their pins and write on screens, and wrong circuits fail the way real ones do.
// All of it is a simulation: good for learning and planning, no substitute for measuring a real circuit.
//
//   electronics.js        the parts: shapes, pins and settings
//   electronics-live.js   the detailed models, moving and glowing
//   circuit-wires.js      plugging, bending and coloring wires
//   circuit-boards.js     what runs on an Arduino, and its editor
//   reality.js            computers, heat, cooling, logic chips, breakers, and gears on motor shafts
//   neon-circuit.js       the same circuit, drawn flat

import * as THREE from 'three';
import { PARTS, defaultsFor, makePart } from './machine.js';
import { terminalsOf, prettyOhms, shapeKey, isBoard, isBreadboard, BOARDS } from './electronics.js';
import { initElectronicsLive } from './electronics-live.js';
import { initWires } from './circuit-wires.js';
import { makeBoards, initBoardEditor } from './circuit-boards.js';
import { initReality } from './reality.js';

const CONTACT = 0.16;                   // legs closer than this are touching
const WIRE_G = 20;                      // a wire is a tiny 0.05 ohm resistor
const GMIN = 1e-9;
const BASE_R = 500;                     // transistor base resistance
const GAIN_G = 100 / BASE_R;            // current gain of 100
const PIN_R = 25, PULL_R = 30000;       // a board's output pin, and its built-in pull-up
const LED_DROP = { red: 1.9, yellow: 2.0, green: 2.1, white: 3.0, blue: 3.0 };
const RAILS = ['GND', '5V', '3V3', 'RESET'];
// Parts you can drag while the circuit runs: which setting changes, and which way to drag.
const DRAGGABLE = {
  pot: () => ['turn', true], ldr: () => ['light', false], ntc: () => ['temp', false], tmp36: () => ['temp', false], ultrasonic: () => ['dist', true],
  cpu: () => ['load', true], gpu: () => ['load', true],
  bench_psu: (p) => [p.x < -1 ? 'volts' : 'amps', true], oscilloscope: (p) => [p.x > 3.9 || p.x < -1.7 ? 'scale' : 'time', true],
};
const CLICKABLE = ['switch', 'button', 'ir', 'multimeter'];
const WORKING = ['rocker', 'dip_switch', 'atx_psu', 'motherboard'];      // these decide for themselves which spot does what (reality.js)

const valuesOf = (part) => ({ ...defaultsFor(part.kind), ...part.values });

function ledDrop(color) {
  const c = new THREE.Color(color), hsl = c.getHSL({});
  if (hsl.s < 0.25 || hsl.l > 0.85) return LED_DROP.white;
  const h = hsl.h * 360;
  if (h < 35 || h > 330) return LED_DROP.red;
  if (h < 75) return LED_DROP.yellow;
  if (h < 170) return LED_DROP.green;
  return LED_DROP.blue;
}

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
// Keeps track of which things are joined together.
function joiner(n) {
  const up = Int32Array.from({ length: n }, (_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  return { find, join(a, b) { up[find(a)] = find(b); } };
}

/* =============================================================== setup */

export function initCircuit(app) {
  const { $, state, world, camera } = app;
  const cache = new WeakMap();
  const mem = { diode: new Map(), cap: new Map(), coil: new Map(), q: new Map(), relay: new Map(), limit: new Map(), servo: new Map(), load: new Map(), scope: new Map(), spin: new Map() };      // what parts remember between steps
  const burnt = new Set(), stress = new Map(), held = new Set();
  let running = false, time = 0, model = null, result = null, startedMotion = false, report = '', resetting = null;
  const flat = () => !!app.neonCircuit?.on;      // the 2D view draws its own circuit (neon-circuit.js)
  const open = () => !$('#circuitPanel').hidden;

  /* ------------------------------------------------ what is there, and what touches */

  function localTerminals(obj, part) {
    const found = cache.get(obj), key = shapeKey(part);
    if (found?.key === key) return found.list;
    const list = terminalsOf({ kind: part.kind, values: part.values });
    if (!list) return null;
    cache.set(obj, { key, list });
    return list;
  }

  function gather() {
    const parts = [];
    for (const obj of world.children) {
      const part = obj.userData.part;
      if (!part || obj.userData.hole || !PARTS[part.kind]) continue;
      const list = localTerminals(obj, part);
      if (!list) continue;
      obj.updateMatrixWorld();
      parts.push({ obj, part, kind: part.kind, v: valuesOf(part), id: obj.userData.id, terms: list.map((term, i) => ({ ...term, i, w: new THREE.Vector3(...term.p).applyMatrix4(obj.matrixWorld) })) });
    }
    return parts;
  }

  let stamp = 0;
  function buildNets(parts) {
    const nets = { parts, all: [], wires: [], lanes: [], key: ++stamp, byId: new Map(parts.map((p) => [p.id, p])) }, { all } = nets;
    for (const p of parts) for (const t of p.terms) { t.n = all.length; t.part = p; t.nets = nets; all.push(t); }
    const touch = joiner(all.length), labels = new Map();
    for (const p of parts) for (const t of p.terms) {
      const name = t.net ?? (isBoard(p.kind) && RAILS.includes(t.name) ? t.name : null);
      if (!name) continue;
      const key = `${p.id}:${name}`;
      if (labels.has(key)) touch.join(labels.get(key), t.n); else labels.set(key, t.n);
    }
    // legs that touch. Breadboard holes only wait to be found, so a board with 840 of them costs next to nothing
    const cell = 0.2, grid = new Map(), spot = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)), cellOf = (t) => [Math.floor(t.w.x / cell), Math.floor(t.w.y / cell), Math.floor(t.w.z / cell)];
    for (const t of all) { const k = spot(...cellOf(t)); if (grid.has(k)) grid.get(k).push(t); else grid.set(k, [t]); }
    for (const t of all) {
      if (isBreadboard(t.part.kind)) continue;
      const [x, y, z] = cellOf(t);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const o of grid.get(spot(x + dx, y + dy, z + dz)) ?? []) if (o.part !== t.part && o.w.distanceTo(t.w) < CONTACT) touch.join(o.n, t.n);
    }
    const whole = joiner(all.length);                        // the same, with wires counted as joints
    for (const t of all) whole.join(t.n, touch.find(t.n));
    for (const p of parts) for (const w of p.obj.userData.wires ?? []) { const a = p.terms[w.a], b = nets.byId.get(w.to?.id)?.terms[w.to.i]; if (!a || !b) continue; nets.wires.push({ w, a, b, owner: p.obj }); whole.join(a.n, b.n);
      // a moulded cable carries several wires at once: each one goes to its partner
      if (a.plug && a.plug === b.plug) for (const x of a.part.terms) { const y = x.hidden && x.plug === a.plug && b.part.terms.find((t) => t.hidden && t.plug === b.plug && t.lane === x.lane); if (y) { nets.lanes.push([x, y]); whole.join(x.n, y.n); } } }
    // a place is in use when a leg of one part meets another part, or a wire ends there
    const met = new Map(), wired = new Set(nets.wires.flatMap(({ a, b }) => [touch.find(a.n), touch.find(b.n)]));
    for (const t of all) { if (isBreadboard(t.part.kind)) continue; const g = touch.find(t.n), first = met.get(g); if (first === undefined) met.set(g, t.part.id); else if (first !== t.part.id) wired.add(g); }
    const steps = parts.filter((p) => p.kind === 'resistor' && p.v.ohms <= 2200).map((p) => [whole.find(p.terms[0].n), whole.find(p.terms[1].n)]);
    const group = (t) => whole.find(t.n);
    Object.assign(nets, {
      find: touch.find, group, used: (t) => t?.nets === nets && wired.has(touch.find(t.n)), lonely: (t) => !wired.has(touch.find(t.n)),
      // joined, or joined through one small resistor, as data wires often are
      linked: (a, b) => { const x = group(a), y = group(b); return x === y || steps.some(([p, q]) => (p === x && q === y) || (p === y && q === x)); },
    });
    const at = (p, name) => { const t = p.terms.find((q) => q.name === name); return t ? group(t) : -1; }, sources = [];
    for (const p of parts) {
      if (p.kind === 'battery' || p.kind === 'bench_psu') sources.push([at(p, '+'), at(p, '−'), p.v.volts]);
      if (p.kind === 'atx_psu') { const g = at(p, 'GND'); sources.push([at(p, '+12V'), g, 12], [at(p, '+5V'), g, 5]); }
      if (isBoard(p.kind)) { const g = at(p, 'GND'); sources.push([at(p, '3V3'), g, 3.3], [at(p, '5V'), g, 5]); }
    }
    nets.clash = (ta, tb) => {
      const a = group(ta), b = group(tb), pair = (x, y) => x >= 0 && ((x === a && y === b) || (x === b && y === a));
      return sources.some(([p, m, v], i) => pair(p, m) || sources.some(([q, n, u], k) => k > i && n === m && Math.abs(u - v) > 0.2 && pair(p, q)));
    };
    return nets;
  }

  // The same answer until something moves, changes shape or is rewired. Settings are always up to date.
  let seen = [], nets = null;
  const sum = (e) => e[12] + e[13] * 3.1 + e[14] * 7.3 + e[0] * 11.7 + e[2] * 13.9 + e[5] * 17.3 + e[8] * 19.1 + e[1] * 23.7 + e[6] * 29.3;
  function scan() {
    let n = 0, same = !!nets;
    for (const obj of world.children) {
      const part = obj.userData.part;
      if (!part || obj.userData.hole || !PARTS[part.kind] || !localTerminals(obj, part)) continue;
      obj.updateMatrixWorld();
      const s = seen[n] ?? {}, at = sum(obj.matrixWorld.elements), shape = cache.get(obj).key, ohms = part.kind === 'resistor' ? part.values?.ohms : 0;
      if (s.obj !== obj || s.at !== at || s.shape !== shape || s.wires !== obj.userData.wires || s.id !== obj.userData.id || s.ohms !== ohms) { same = false; seen[n] = { obj, at, shape, wires: obj.userData.wires, id: obj.userData.id, ohms }; }
      n++;
    }
    if (seen.length !== n) { seen.length = n; same = false; }
    if (!same) { nets = buildNets(gather()); return nets; }
    for (const p of nets.parts) if (p.part !== p.obj.userData.part) { p.part = p.obj.userData.part; p.v = valuesOf(p.part); }
    return nets;
  }

  /* ------------------------------------------------------- the solver */

  const boards = makeBoards({
    volt: (t) => result?.volt(t) ?? 0, used: (t) => !!nets?.used(t), linked: (a, b) => nets.linked(a, b), parts: () => nets?.parts ?? [], fed: (p) => fed(p, 4.3),
  });
  const named = (p, name) => p.terms.find((t) => t.name.startsWith(name));
  const across = (a, b) => (result && a && b ? result.volt(a) - result.volt(b) : 0);
  const SUPPLY = { ultrasonic: ['VCC', 'GND'], tmp36: ['VCC', 'GND'], ir: ['VCC', 'GND'], servo: ['V+', 'GND'], neopixel: ['5V', 'GND'], oled: ['VCC', 'GND'], lcd: ['VCC', 'GND'] };
  const fed = (p, least) => { const [a, b] = SUPPLY[p.kind]; return across(named(p, a), named(p, b)) >= least; };

  function simulate(dt) {
    const net = scan(), nodeOf = new Map();
    const node = (t) => { const r = net.find(t.n); if (!nodeOf.has(r)) nodeOf.set(r, nodeOf.size); return nodeOf.get(r); };
    const G = [], S = [], D = [], Q = [], P = [], grounds = [], jobs = [];        // jobs: read the answers once the voltages are known
    const g = (a, b, value) => G.push({ a, b, g: value }), src = (a, b, I) => S.push({ a, b, I }), step = Math.max(dt, 0.001);
    const out = { leds: new Map(), lamps: new Map(), motors: new Map(), caps: new Map(), relays: new Map(), transistors: new Map(), servos: new Map(), strips: new Map(), screens: new Map(), sensors: new Map(), boards: new Map(), readings: new Map(), pc: new Map(), inside: new Map(), heat: new Map(), glow: new Map(), lanes: new Map(), batteries: [], wires: [], warnings: [], nets: net, buzz: 0, pitch: 2300 };
    const warn = (text) => { if (out.warnings.length < 3 && !out.warnings.includes(text)) out.warnings.push(text); };
    let V = null;
    const drop = (a, b) => V[a] - V[b];
    // something that takes a set number of watts from a supply, whatever its voltage is
    const sink = (plus, minus, watts, volts) => { if (volts > 2) src(minus, plus, watts / volts); };
    const io = { node, g, src, sink, jobs, across, net, out, dt, grounds, warn, drop };

    for (const p of net.parts) {
      const T = p.terms, v = p.v, pair = () => [node(T[0]), node(T[1])];
      if (isBoard(p.kind)) { boardStep(p); continue; }
      switch (p.kind) {
        case 'battery': {
          const [a, b] = pair();
          if (reality.isTripped(p.id)) { g(a, b, 1e-6); grounds.push({ n: b, rank: 2 }); break; }
          g(a, b, 1 / 0.3); src(a, b, v.volts / 0.3); grounds.push({ n: b, rank: 2 });
          jobs.push(() => { const I = (v.volts - drop(a, b)) / 0.3; out.batteries.push({ obj: p.obj, I }); out.readings.set(p.obj, { I, V: drop(a, b) }); });
          break;
        }
        case 'bench_psu': {
          const [a, b] = pair(), e = { a, b, volts: v.volts, amps: v.amps, id: p.id }; P.push(e); grounds.push({ n: b, rank: 1 });
          jobs.push((i) => { const U = drop(a, b), I = e.limited ? v.amps : (v.volts - U) * 20; out.screens.set(p.obj, { V: U, I: Math.max(0, I), limited: e.limited }); out.readings.set(p.obj, { I, V: U }); });
          break;
        }
        case 'resistor': { const [a, b] = pair(), R = Math.max(1, v.ohms); g(a, b, 1 / R); jobs.push(() => { const U = drop(a, b), W = U * U / R; out.readings.set(p.obj, { I: U / R, V: U }); if (W > 0.25) warn(`A ${prettyOhms(v.ohms)} resistor is getting hot: ${W.toFixed(2)} watts, and it can take 0.25.`); }); break; }
        case 'led': case 'diode': {
          const [a, k] = pair(), e = { a, k, Vf: p.kind === 'led' ? ledDrop(p.part.color) : 0.7, Rs: p.kind === 'led' ? 8 : 1, id: p.id };
          if (!burnt.has(p.id)) D.push(e);
          jobs.push(() => { const U = drop(a, k), I = e.on ? (U - e.Vf) / e.Rs : 0; if (p.kind === 'led') out.leds.set(p.obj, { I, drop: U }); out.readings.set(p.obj, { I, V: U }); });
          break;
        }
        case 'bulb': { const [a, b] = pair(); g(a, b, 1 / 60); jobs.push(() => { const U = drop(a, b); out.lamps.set(p.obj, { V: U, I: U / 60, P: U * U / 60 }); }); break; }
        case 'switch': { const [a, b] = pair(); g(a, b, v.on ? 100 : GMIN); break; }
        case 'button': { const [a, b] = pair(); g(a, b, held.has(p.obj) ? 100 : GMIN); break; }
        case 'pot': { const turn = Math.min(0.999, Math.max(0.001, v.turn / 100)), [a, w, b] = T.map(node); g(a, w, 1 / Math.max(1, v.ohms * turn)); g(w, b, 1 / Math.max(1, v.ohms * (1 - turn))); break; }
        case 'ldr': { const [a, b] = pair(); g(a, b, 1 / (500 + (1 - v.light / 100) ** 2 * 150000)); break; }
        case 'ntc': { const [a, b] = pair(); g(a, b, 1 / Math.max(20, 10000 * Math.exp(3950 * (1 / (v.temp + 273.15) - 1 / 298.15)))); break; }
        case 'capacitor': case 'ceramic': {
          const [a, b] = pair(), c = ((p.kind === 'ceramic' ? v.nf / 1000 : v.uf) * 1e-6) / step; g(a, b, c); src(a, b, c * (mem.cap.get(p.id) ?? 0));
          jobs.push(() => { const U = drop(a, b); out.caps.set(p.obj, { V: U }); if (dt > 0) mem.cap.set(p.id, U); if (p.kind === 'capacitor' && U < -1) warn('A capacitor is in backwards. A real one could burst.'); });
          break;
        }
        case 'inductor': { const [a, b] = pair(), k = step / (v.mh / 1000), was = mem.coil.get(p.id) ?? 0; g(a, b, k); src(a, b, -was); jobs.push(() => { const I = k * drop(a, b) + was; if (dt > 0) mem.coil.set(p.id, Math.max(-50, Math.min(50, I))); out.readings.set(p.obj, { I, V: drop(a, b) }); }); break; }
        case 'npn': Q.push({ kind: 'npn', c: node(T[0]), b: node(T[1]), e: node(T[2]), p, id: p.id }); break;
        case 'mosfet': Q.push({ kind: 'mosfet', d: node(T[0]), gt: node(T[1]), s: node(T[2]), p, id: p.id }); break;
        case 'relay': {
          const [A, B, com, no, nc] = T.map(node), on = mem.relay.get(p.id) ?? false; g(A, B, 1 / 100); g(com, no, on ? 100 : GMIN); g(com, nc, on ? GMIN : 100);
          jobs.push(() => { const U = Math.abs(drop(A, B)), now = U > 3.5 ? true : U < 1.5 ? false : on; if (now !== on) app.partSound?.('relay'); mem.relay.set(p.id, now); out.relays.set(p.obj, { on: now, V: U }); });
          break;
        }
        case 'regulator': {
          const [IN, GND, OUT] = T, a = node(IN), m = node(GND), o = node(OUT), into = across(IN, GND), set = into > v.out + 1.5 ? v.out : Math.max(0, into - 1.5), was = mem.load.get(p.id) ?? 0;
          g(o, m, set > 0.5 ? 10 : 1e-6); src(o, m, set > 0.5 ? set * 10 : 0); g(a, m, 1e-4); src(m, a, was);
          jobs.push(() => { const I = set > 0.5 ? Math.max(0, (set - drop(o, m)) * 10) : 0; mem.load.set(p.id, was + (Math.min(3, I) - was) * 0.5); out.readings.set(p.obj, { I, V: drop(o, m) }); if (I > 1.5) warn('The voltage regulator is overloaded: more than 1.5 amps.'); });
          break;
        }
        case 'buzzer': {
          const [a, b] = pair(); g(a, b, 1 / 800);
          jobs.push(() => { const U = Math.abs(drop(a, b)); if (U <= 1.5) return; out.buzz = Math.max(out.buzz, Math.min(1, U / 4)); for (const q of net.parts) if (isBoard(q.kind)) for (const [n, s] of boards.get(q.id)?.pins ?? []) { const t = s.tone && q.terms.find((x) => x.pin === n); if (t && (net.linked(t, T[0]) || net.linked(t, T[1]))) out.pitch = s.tone.f; } });
          break;
        }
        case 'motor': case 'gearmotor': {
          // a turning motor makes a voltage of its own that holds the current back: starting takes the most, and a load slows it down
          const [a, b] = pair(), R = p.kind === 'motor' ? 12 : 24, w = mem.spin.get(p.id) ?? 0; g(a, b, 1 / R); src(a, b, w / R);
          jobs.push(() => { const U = drop(a, b), most = Math.abs(U), turns = p.kind === 'motor' ? app.motion?.load ?? 0 : reality.loadOn(p.obj), lost = turns > 60 ? most : Math.min(most, 0.2 + most * 0.08 + Math.min(most * 0.5, turns * 0.28)), to = Math.sign(U) * (most - lost); mem.spin.set(p.id, w + (to - w) * Math.min(1, dt / 0.22)); out.motors.set(p.obj, { V: U, w, I: (U - w) / R, geared: p.kind === 'gearmotor', wired: net.used(T[0]) || net.used(T[1]) }); }); break; }
        case 'tmp36': case 'ir': {
          const a = node(named(p, 'VCC')), m = node(named(p, 'GND')), o = node(named(p, 'OUT')), live = fed(p, 2.7); g(a, m, p.kind === 'ir' ? 1 / 250 : 1e-4);
          if (live) { const R = p.kind === 'ir' ? 400 : 100, U = p.kind === 'ir' ? (v.near ? 0 : across(named(p, 'VCC'), named(p, 'GND'))) : 0.5 + v.temp * 0.01; g(o, m, 1 / R); src(o, m, U / R); }
          out.sensors.set(p.obj, live); break;
        }
        case 'ultrasonic': { const a = node(named(p, 'VCC')), m = node(named(p, 'GND')); g(a, m, 1 / 330); g(node(named(p, 'ECHO')), m, 1e-4); g(node(named(p, 'TRIG')), m, 1e-5); out.sensors.set(p.obj, fed(p, 4.3)); break; }
        case 'servo': {
          const a = node(named(p, 'V+')), m = node(named(p, 'GND')), live = fed(p, 4), s = mem.servo.get(p.id) ?? { angle: 90, moving: false }, want = live ? told(p, 'SIGNAL', 'servos') : undefined; g(a, m, s.moving ? 1 / 25 : 1 / 600); g(node(named(p, 'SIGNAL')), m, 1e-5);
          if (want !== undefined) { const d = want - s.angle, most = 600 * dt; s.moving = Math.abs(d) > 0.5; s.angle += Math.max(-most, Math.min(most, d)); } else s.moving = false;
          mem.servo.set(p.id, s); out.servos.set(p.obj, { angle: s.angle, live }); break;
        }
        case 'neopixel': {
          const a = node(named(p, '5V')), m = node(named(p, 'GND')), live = fed(p, 3.3), data = live ? lights(p, 0) : null, load = (data ?? []).reduce((n, q) => n + (q[0] + q[1] + q[2]) / 255 * 0.018, 0.004);
          g(a, m, load / 5); g(node(named(p, 'DIN')), m, 1e-5); if (data) out.strips.set(p.obj, data); break;
        }
        case 'oled': case 'lcd': {
          const a = node(named(p, 'VCC')), m = node(named(p, 'GND')), live = fed(p, p.kind === 'lcd' ? 4.3 : 2.8); g(a, m, p.kind === 'lcd' ? 1 / 200 : 1 / 220);
          const pcText = live && p.kind === 'oled' ? reality.oled(p, net, out) : null; if (pcText) { out.screens.set(p.obj, { on: true, ops: pcText }); break; }
          const host = live && net.parts.find((q) => isBoard(q.kind) && ['SDA', 'SCL'].every((bus) => q.terms.some((t) => t.bus === bus && net.linked(t, named(p, bus))))), mine = host && boards.get(host.id);
          out.screens.set(p.obj, p.kind === 'lcd' ? { on: live, rows: mine?.rows ?? ['', ''], light: mine?.rows ? mine.light : true } : { on: live && !!mine?.ops, ops: mine?.ops ?? [] });
          if (live && !host) warn(`The ${p.kind === 'lcd' ? 'LCD' : 'OLED'} screen has power but no data: join its SDA and SCL to SDA and SCL on the board.`);
          break;
        }
        case 'multimeter': {
          const [a, b] = pair(), R = [1e7, 0.01, 1e7][v.mode] ?? 1e7; g(a, b, 1 / R); if (v.mode === 2) src(a, b, 1e-4); grounds.push({ n: b, rank: 9 });
          jobs.push(() => {
            const U = drop(a, b); let text, unit = ['V', 'mA', 'Ω'][v.mode];
            if (v.mode === 1) text = (U / R * 1000).toFixed(2); else if (v.mode === 2) { const ohms = U / 1e-4; if (ohms > 9e6) text = 'OL'; else { unit = ohms >= 1000 ? 'kΩ' : 'Ω'; text = (ohms >= 1000 ? ohms / 1000 : ohms).toFixed(ohms >= 1000 ? 2 : 1); } } else text = U.toFixed(2);
            out.screens.set(p.obj, { text, unit }); out.readings.set(p.obj, { meter: `${text} ${unit}` });
          });
          break;
        }
        case 'oscilloscope': {
          const clip = net.used(T[2]) ? node(T[2]) : null, ch = [0, 1].map((i) => (net.used(T[i]) ? node(T[i]) : null)); if (clip !== null) for (const c of ch) if (c !== null) g(c, clip, 1e-6);
          jobs.push(() => {
            const s = mem.scope.get(p.id) ?? { ch: [[], []] }; mem.scope.set(p.id, s);
            const shown = ch.map((c, i) => {
              if (c === null) { s.ch[i] = []; return null; }
              const now = V[c] - (clip === null ? 0 : V[clip]), list = s.ch[i]; if (dt > 0) list.push([time, now]); while (list.length && list[0][0] < time - 5) list.shift();
              const points = list.filter(([t]) => t >= time - v.time); let high = -1e9, low = 1e9; for (const [, y] of points) { high = Math.max(high, y); low = Math.min(low, y); }
              const mid = (high + low) / 2, ups = []; for (let k = 1; k < points.length; k++) if (points[k - 1][1] < mid && points[k][1] >= mid) ups.push(points[k][0]);
              const hz = high - low > 0.2 && ups.length > 1 ? (ups.length - 1) / (ups.at(-1) - ups[0]) : 0; return points.length ? { points, now, high, low, hz } : null;
            });
            out.screens.set(p.obj, { now: time, ch: shown }); const text = shown.map((c, i) => c && `channel ${i + 1} ${c.now.toFixed(2)} V${c.hz ? `, ${c.hz.toFixed(1)} Hz` : ''}`).filter(Boolean).join('; '); if (text) out.readings.set(p.obj, { meter: text });
          });
          break;
        }
        default: reality.solve(p, io); break;
      }
    }

    // what a board's sketch says about the pin that a part's data leg is joined to
    function told(p, leg, list) { const t = named(p, leg); for (const q of net.parts) if (isBoard(q.kind)) for (const [n, value] of boards.get(q.id)?.[list] ?? []) { const pin = q.terms.find((x) => x.pin === n); if (pin && net.linked(pin, t)) return value; } return undefined; }
    // light strips pass their data on: the second one shows numbers 9 to 16
    function lights(p, depth) { const own = told(p, 'DIN', 'strips'); if (own) return own.slice(depth * 8, depth * 8 + 8); const before = depth < 8 && net.parts.find((q) => q !== p && q.kind === 'neopixel' && net.linked(named(q, 'DOUT'), named(p, 'DIN'))); return before ? lights(before, depth + 1) : null; }

    function boardStep(p) {
      const b = BOARDS[p.kind], T = p.terms, by = (name) => T.find((t) => t.name === name), GND = by('GND'), five = by('5V'), three = by('3V3'), vin = by('VIN'), gnd = node(GND);
      grounds.push({ n: gnd, rank: 0 });
      const before = mem.load.get(p.id) ?? 0, jackOn = vin && net.used(vin) && across(vin, GND) > 6, fedBack = !p.v.usb && !jackOn && ((five && net.used(five) && across(five, GND) > 4.3) || (p.kind === 'esp32' && vin && net.used(vin) && across(vin, GND) > 4.3)), on = !!p.v.usb || !!jackOn || fedBack;
      const live = boards.step(p, on && resetting !== p.id, dt); live.on = on; out.boards.set(p.id, live); p.pins = Object.fromEntries(live.levels);
      const rails = [];
      if (on) {
        if (!fedBack) { if (five) rails.push([node(five), 5]); else if (p.kind === 'esp32' && p.v.usb) rails.push([node(vin), 4.8]); }
        if (three) rails.push([node(three), 3.3]);
        for (const [n, U] of rails) { g(n, gnd, 2); src(n, gnd, U * 2); }
        if (jackOn && !p.v.usb) { const n = node(vin); g(n, gnd, 1e-5); src(gnd, n, before + 0.04); }
      }
      for (const t of T) {
        if (t.pin === undefined || !net.used(t)) continue;
        const n = node(t), s = live.pins.get(t.pin);
        if (on && s?.mode === 1) {
          const U = b.volts * s.level; g(n, gnd, 1 / PIN_R); src(n, gnd, U / PIN_R);
          jobs.push(() => { const I = Math.abs(U - drop(n, gnd)) / PIN_R, most = b.volts > 4 ? 0.04 : 0.02; if (I > most) warn(`Pin ${t.name} gives ${(I * 1000).toFixed(0)} mA. A real one can give ${most * 1000}: add a resistor or a transistor.`); });
        } else {
          if (on && s?.mode === 2) { g(n, gnd, 1 / PULL_R); src(n, gnd, b.volts / PULL_R); } else g(n, gnd, 1e-7);
          if (b.volts < 4) jobs.push(() => { if (drop(n, gnd) > 3.9) warn(`Pin ${t.name} gets ${drop(n, gnd).toFixed(1)} V, but this board takes 3.3 V at most.`); });
        }
      }
      jobs.push(() => { const I = rails.reduce((n, [x, U]) => n + Math.max(0, (U - drop(x, gnd)) * 2), 0); mem.load.set(p.id, before + (Math.min(5, I) - before) * 0.5); out.readings.set(p.obj, { I, V: rails.length ? drop(rails[0][0], gnd) : 0 }); if (I > 0.5 && p.v.usb) warn(`The board gives ${(I * 1000).toFixed(0)} mA. USB allows 500: use a bench supply for motors.`); });
    }

    const wires = net.wires.map((w) => ({ w, a: node(w.a), b: node(w.b) }));
    for (const w of wires) g(w.a, w.b, w.w.a.plug ? 200 : WIRE_G);
    for (const [a, b] of net.lanes) g(node(a), node(b), 200);

    // each connected group needs one reference node (0 volts)
    const count = nodeOf.size, islands = joiner(count);
    for (const e of [...G, ...S, ...P]) islands.join(e.a, e.b);
    for (const d of D) islands.join(d.a, d.k);
    for (const q of Q) { const [x, y, z] = q.kind === 'npn' ? [q.c, q.b, q.e] : [q.d, q.gt, q.s]; islands.join(x, z); islands.join(y, z); }
    const reference = new Map();
    for (const gr of grounds.sort((x, y) => x.rank - y.rank)) if (!reference.has(islands.find(gr.n))) reference.set(islands.find(gr.n), gr.n);
    const unknown = new Int32Array(count).fill(-1);
    let m = 0;
    for (let i = 0; i < count; i++) if (reference.has(islands.find(i)) && reference.get(islands.find(i)) !== i) unknown[i] = m++;

    const voltages = V = new Float64Array(count);
    for (const d of D) d.on = mem.diode.get(d.id) ?? false;
    for (const e of P) e.limited = mem.limit.get(e.id) ?? false;
    const qs = Q.map((q) => mem.q.get(q.id) ?? 0);
    for (let pass = 0; pass < 30 && m; pass++) {
      const A = Array.from({ length: m }, () => new Float64Array(m)), b = new Float64Array(m);
      for (let i = 0; i < m; i++) A[i][i] += GMIN;
      const put = (x, y, value) => {
        const i = unknown[x], j = unknown[y];
        if (i >= 0) A[i][i] += value;
        if (j >= 0) A[j][j] += value;
        if (i >= 0 && j >= 0) { A[i][j] -= value; A[j][i] -= value; }
      };
      const inject = (x, y, I) => { if (unknown[x] >= 0) b[unknown[x]] += I; if (unknown[y] >= 0) b[unknown[y]] -= I; };
      const cell = (r, c, value) => { if (unknown[r] >= 0 && unknown[c] >= 0) A[unknown[r]][unknown[c]] += value; };
      const rhs = (r, value) => { if (unknown[r] >= 0) b[unknown[r]] += value; };
      for (const e of G) put(e.a, e.b, e.g);
      for (const e of S) inject(e.a, e.b, e.I);
      for (const e of P) if (e.limited) { put(e.a, e.b, 1e-6); inject(e.a, e.b, e.amps); } else { put(e.a, e.b, 20); inject(e.a, e.b, e.volts * 20); }
      for (const d of D) if (d.on) { put(d.a, d.k, 1 / d.Rs); inject(d.a, d.k, d.Vf / d.Rs); } else put(d.a, d.k, GMIN);
      Q.forEach((q, i) => {
        if (q.kind === 'npn') {
          if (qs[i] === 0) { put(q.b, q.e, GMIN); put(q.c, q.e, GMIN); return; }
          put(q.b, q.e, 1 / BASE_R); inject(q.b, q.e, 0.7 / BASE_R);
          if (qs[i] === 1) {
            cell(q.c, q.b, GAIN_G); cell(q.c, q.e, -GAIN_G); cell(q.e, q.b, -GAIN_G); cell(q.e, q.e, GAIN_G);
            rhs(q.c, GAIN_G * 0.7); rhs(q.e, -GAIN_G * 0.7);
          } else put(q.c, q.e, 1 / 4);
        } else { put(q.d, q.s, qs[i] ? 1 : GMIN); put(q.gt, q.s, GMIN); }
      });
      const x = gauss(A, b, m);
      for (let i = 0; i < count; i++) voltages[i] = unknown[i] >= 0 ? x[unknown[i]] : 0;
      let changed = false;
      for (const d of D) { const next = drop(d.a, d.k) > d.Vf; if (next !== d.on) { d.on = next; changed = true; } }
      for (const e of P) { const U = drop(e.a, e.b), next = e.limited ? U < e.volts : (e.volts - U) * 20 > e.amps; if (next !== e.limited) { e.limited = next; changed = true; } }
      Q.forEach((q, i) => {
        let next;
        if (q.kind === 'npn') {
          const vbe = drop(q.b, q.e), vce = drop(q.c, q.e);
          next = vbe > 0.7 ? (qs[i] === 2 ? (vce > 0.7 ? 1 : 2) : (vce < 0.25 ? 2 : 1)) : 0;
        } else next = drop(q.gt, q.s) > 2.5 ? 1 : 0;
        if (next !== qs[i]) { qs[i] = next; changed = true; }
      });
      if (!changed) break;
    }
    for (const d of D) mem.diode.set(d.id, d.on);
    for (const e of P) mem.limit.set(e.id, e.limited);
    Q.forEach((q, i) => {
      mem.q.set(q.id, qs[i]);
      const I = q.kind === 'npn' ? (qs[i] === 1 ? GAIN_G * (drop(q.b, q.e) - 0.7) : qs[i] === 2 ? drop(q.c, q.e) / 4 : 0) : (qs[i] ? drop(q.d, q.s) : 0);
      out.transistors.set(q.p.obj, { state: qs[i], I, P: Math.abs(I * (q.kind === 'npn' ? drop(q.c, q.e) : drop(q.d, q.s))) });
    });
    // a voltage can be asked for by any socket, also one from a later look at the same project
    out.volt = (t) => { const own = t.nets === net ? t : net.byId.get(t.part?.id)?.terms[t.i], k = own && nodeOf.get(net.find(own.n)); return k === undefined ? 0 : voltages[k]; };
    for (const job of jobs) job();
    out.wires = wires.map((w) => ({ ...w, I: drop(w.a, w.b) * (w.w.a.plug ? 200 : WIRE_G) }));

    // too much current ruins an LED
    for (const [obj, r] of out.leds) {
      const id = obj.userData.id;
      if (r.I > 0.04) stress.set(id, (stress.get(id) ?? 0) + dt * 6 * (r.I / 0.04));
      if ((stress.get(id) ?? 0) > 1 && !burnt.has(id)) { burnt.add(id); app.partSound?.('pop'); app.toast('Pop! An LED burned out. Put a resistor in line with it.'); }
    }
    reality.after(out, dt);
    return out;
  }

  /* ------------------------------------------------ models, wires and editor */

  const reality = initReality(app, { setLive: (o, v) => setLive(o, v), boards, running: () => running });
  const live = initElectronicsLive(app), editor = initBoardEditor(app, boards);
  const wires = initWires(app, { scan, open, flat, localTerminals, last: () => result, running: () => running, touches: (event) => !!handled(event) });

  /* ------------------------------------------- touching a running part */

  // Changes a setting that leaves the shape alone.
  function setLive(obj, values) {
    obj.userData.part = { ...obj.userData.part, values: { ...obj.userData.part.values, ...values } };
    app.revision++;
    if (state.selected === obj) app.refreshInspector();
  }

  let drag = null;
  const onCanvas = (event) => event.target === app.renderer.domElement;
  function handled(event) {
    if (!running || wires.wireMode || !onCanvas(event) || event.button > 0 || app.walking || app.possessed) return null;
    const hit = app.pick(event), obj = hit?.object, kind = obj?.userData.part?.kind;
    if (!kind) return null;
    if (WORKING.includes(kind)) { const at = obj.worldToLocal(hit.point.clone()), act = reality.touch(obj, kind, at); return act ? { obj, kind, at, act } : null; }
    if (CLICKABLE.includes(kind) || DRAGGABLE[kind]) return { obj, kind, at: obj.worldToLocal(hit.point.clone()) };
    if (isBoard(kind) && BOARDS[kind].reset) { const at = obj.worldToLocal(hit.point.clone()), [x, z] = BOARDS[kind].reset; if (Math.hypot(at.x - x, at.z - z) < 0.75) return { obj, kind, at }; }
    return null;
  }

  window.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.defaultPrevented) return;
    const touch = handled(event);
    if (!touch) return;
    event.stopPropagation(); event.preventDefault();
    const { obj, kind, at } = touch, v = valuesOf(obj.userData.part);
    if (touch.act) { touch.act(); return; }
    if (isBoard(kind)) { resetting = obj.userData.id; boards.reset(resetting); app.partSound?.('click'); return; }
    if (kind === 'switch') { setLive(obj, { on: v.on ? 0 : 1 }); app.partSound?.('switch'); return; }
    if (kind === 'ir') { setLive(obj, { near: v.near ? 0 : 1 }); return; }
    if (kind === 'multimeter') { setLive(obj, { mode: (v.mode + 1) % 3 }); app.partSound?.('click'); return; }
    if (kind === 'button') { held.add(obj); app.partSound?.('click'); return; }
    const [key, sideways] = DRAGGABLE[kind](at);
    drag = { obj, sideways, spec: PARTS[kind].settings.find((s) => s.key === key), x: event.clientX, y: event.clientY, value: v[key] };
  }, true);
  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const { key, min, max, step, unit } = drag.spec, delta = drag.sideways ? event.clientX - drag.x : drag.y - event.clientY;
    const value = +Math.max(min, Math.min(max, Math.round((drag.value + (delta * (max - min)) / 260) / step) * step)).toFixed(3);
    if (valuesOf(drag.obj.userData.part)[key] !== value) { setLive(drag.obj, { [key]: value }); drag.note = `${drag.spec.label}: ${value} ${unit ?? ''}`; }
  });
  const release = () => { held.clear(); drag = null; resetting = null; };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  /* -------------------------------------------------------- the panel */

  function syncButtons() {
    $('#circuitRun span').textContent = running ? 'Stop' : 'Run';
    $('#circuitRun').classList.toggle('running', running);
    $('#circuitBtn').classList.toggle('active', open());
  }

  function forget() { burnt.clear(); stress.clear(); for (const m of Object.values(mem)) m.clear(); boards.clear(); reality.clear(); time = 0; result = null; }
  function run() {
    if (running) return stop();
    forget();
    running = true;
    syncButtons();
    for (let i = 0; i < 3; i++) result = simulate(0);                 // parts that need power first find it here
    startedMotion = false;
    if ([...result.motors.values()].some((m) => m.wired && !m.geared)) { app.motion?.toggle(true); app.motion?.play(); startedMotion = true; }
    return true;
  }
  function stop() {
    running = false;
    release(); sound(0); wires.flow.count = 0; reality.clear();
    if (startedMotion) app.motion?.end();
    startedMotion = false;
    result = null;
    syncButtons();
    return false;
  }
  function restart() { if (running) { boards.clear(); return; } run(); }

  // The buzzer: one square wave, louder with more voltage.
  let audio = null;
  function sound(level, pitch = 2300) {
    const wanted = $('#soundToggle').checked ? level : 0;
    if (!audio) {
      if (!wanted) return;
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const ctx = new Context(), osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'square'; gain.gain.value = 0;
      osc.connect(gain).connect(ctx.destination); osc.start();
      audio = { ctx, gain, osc };
    }
    if (wanted && audio.ctx.state === 'suspended') audio.ctx.resume();
    audio.osc.frequency.setTargetAtTime(Math.max(30, pitch), audio.ctx.currentTime, 0.004);
    audio.gain.gain.setTargetAtTime(wanted * 0.03, audio.ctx.currentTime, 0.02);
  }

  function toggle(show) {
    $('#circuitPanel').hidden = !(show ?? $('#circuitPanel').hidden);
    if (!open()) { stop(); wires.setWireMode(false); } else seen.length = 0;
    editor.draw();
    syncButtons();
  }

  /* ---------------------------------------------------- circuits to start from */

  const beside = () => { const right = world.children.filter((o) => o.visible).reduce((x, o) => Math.max(x, app.worldBox(o).max.x), -Infinity); return Number.isFinite(right) ? right + 9 : 0; };
  function putter(cx) {
    const put = (kind, x, z, turn = 0, values = {}, color = PARTS[kind].color, y = 0) => {
      const all = { ...defaultsFor(kind), ...values }, obj = app.addObject(makePart(kind, all, color), PARTS[kind].name, { part: { kind, values: all, color }, free: true });
      obj.userData.own = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn).toArray();
      app.place(obj, new THREE.Vector3(cx + x, y, z), new THREE.Vector3(0, 1, 0));
      if (y) obj.position.y = y;
      return obj;
    };
    const pin = (obj, name) => localTerminals(obj, obj.userData.part).findIndex((t) => t.name === name);
    const join = (from, a, to, b, color) => { const i = typeof a === 'number' ? a : pin(from, a), k = typeof b === 'number' ? b : pin(to, b); from.userData.wires = [...(from.userData.wires ?? []), { uid: `w${Math.random().toString(36).slice(2, 9)}`, a: i, to: { id: to.userData.id, i: k }, color }]; };
    return { put, join };
  }
  function look(cx, far = 0) {
    const slide = new THREE.Vector3(cx, app.controls.target.y, 0).sub(app.controls.target);      // bring it to the middle of the view
    app.controls.target.add(slide); camera.position.add(slide);
    if (far) { const d = camera.position.clone().sub(app.controls.target); if (d.length() < far) camera.position.copy(app.controls.target).add(d.setLength(far)); }
    app.controls.update();
  }
  // A battery, a switch, a resistor and an LED in one loop.
  function sample() {
    const before = app.snapshot(), cx = beside(), { put, join } = putter(cx);
    const battery = put('battery', -4.5, 0, Math.PI / 2, { volts: 9 }), resistor = put('resistor', 0, -3, 0, { ohms: 330 }), led = put('led', 4.5, 0, -Math.PI / 2, {}, '#c8ff00'), gate = put('switch', 0, 3, 0, { on: 0 });
    join(battery, 0, resistor, 0, '#e63946'); join(resistor, 1, led, 0, '#2ecc71'); join(led, 1, gate, 1, '#1d1d24'); join(gate, 0, battery, 1, '#1d1d24');
    app.pushUndo(before); look(cx);
    app.toast('Here is a starter circuit. Press Run, then click the switch.');
  }
  // An Arduino that reads a knob, turns a servo and dims an LED.
  function sampleBoard() {
    const before = app.snapshot(), cx = beside() + 6, { put, join } = putter(cx);
    const uno = put('arduino', 0, 4), knob = put('pot', -7, -6), servo = put('servo', 8, -6), led = put('led', 0, -7, 0, {}, '#ff3047'), r = put('resistor', -2.5, -7, 0, { ohms: 220 });
    uno.userData.mode = 'code';
    uno.userData.sketch = '#include <Servo.h>\n// The knob on A0 turns the servo on pin 9 and dims the LED on pin 6\nServo arm;\n\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(6, OUTPUT);\n  arm.attach(9);\n}\n\nvoid loop() {\n  int turn = analogRead(A0);\n  arm.write(map(turn, 0, 1023, 0, 180));\n  analogWrite(6, turn / 4);\n  Serial.print("knob ");\n  Serial.println(turn);\n  delay(100);\n}\n';
    join(uno, '5V', knob, 'end A', '#e63946'); join(uno, 'GND', knob, 'end B', '#1d1d24'); join(uno, 'A0', knob, 'wiper', '#f4c20d');
    join(servo, 'V+ (red)', uno, '5V', '#e63946'); join(servo, 'GND (brown)', uno, 'GND', '#1d1d24'); join(servo, 'SIGNAL (orange)', uno, 'D9', '#f4c20d');
    join(uno, 'D6', r, 0, '#2ecc71'); join(r, 1, led, 0, '#2ecc71'); join(led, 1, uno, 'GND', '#1d1d24');
    app.pushUndo(before); look(cx, 34);
    app.toast('Press Run, then drag the knob sideways. Pick the board to see its code.');
  }

  // A whole computer, seated and wired. Everything in it can be taken out again.
  function samplePC() {
    const before = app.snapshot(), cx = beside() + 16;
    reality.samplePC(putter(cx)); app.pushUndo(before); look(cx, 62);
    app.toast('Press Run to start the computer. Drag the graphics card or memory out and back to see how they seat.');
  }

  $('#circuitBtn').addEventListener('click', () => toggle());
  $('#circuitClose').addEventListener('click', () => toggle(false));
  $('#circuitRun').addEventListener('click', run);
  $('#circuitSample').addEventListener('click', sample);
  $('#boardSample')?.addEventListener('click', sampleBoard);
  $('#pcSample')?.addEventListener('click', samplePC);
  app.closers.push(() => toggle(false));
  app.commands?.push({ name: 'Run or stop the circuit', run: () => { if (!open()) toggle(true); run(); } }, { name: 'Add a sample Arduino circuit', run: () => { toggle(true); sampleBoard(); } }, { name: 'Add a sample computer', run: () => { toggle(true); samplePC(); } });

  /* -------------------------------------------------------- readouts */

  const many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
  function describe() {
    const empty = !world.children.some((o) => PARTS[o.userData.part?.kind]?.group === 'electronics');
    $('#circuitSample').hidden = running || !empty; if ($('#boardSample')) $('#boardSample').hidden = running || !empty; if ($('#pcSample')) $('#pcSample').hidden = running || !empty;
    if (!running) {
      const parts = scan().parts.filter((p) => !isBreadboard(p.kind));
      return parts.length ? `${many(parts.length, 'electronic part')}, ${many(scan().wires.length, 'wire')}. Press Run to power it up.` : 'Start with a sample, or add a Battery, a Resistor and an LED from the Parts tab, join them with Wire, then press Run.';
    }
    if (!result) return '';
    const lines = [], obj = state.selected, motors = [...result.motors.values()].filter((m) => m.wired), lit = [...result.leds].filter(([o, e]) => !burnt.has(o.userData.id) && e.I > 3e-4).length;
    if (drag?.note) lines.push(`${drag.note}.`);
    lines.push(...reality.describe(result, obj));
    if (result.batteries.some((b) => b.I > 5)) lines.push('Short circuit! Battery + and − are joined with almost nothing in between.');
    if (result.warnings.length) lines.push(`Careful: ${result.warnings[0]}`);
    if (result.lamps.size) lines.push(`${[...result.lamps.values()].filter((l) => l.P > 0.02).length} of ${many(result.lamps.size, 'bulb')} lit.`);
    if (motors.length) lines.push(`${motors.filter((m) => Math.abs(m.V) > 0.3).length} of ${many(motors.length, 'motor')} running.`);
    if (result.leds.size) lines.push(`${lit} of ${many(result.leds.size, 'LED')} lit.`);
    const mine = obj && (result.leds.get(obj) ?? result.lamps.get(obj) ?? result.motors.get(obj) ?? result.readings.get(obj));
    if (mine?.meter) lines.push(`Reading: ${mine.meter}.`); else if (mine) lines.push(`Picked part: ${(Math.abs(mine.I) * 1000).toFixed(1)} mA${mine.V !== undefined ? `, ${mine.V.toFixed(2)} V` : ''}.`);
    if (obj && result.caps.get(obj)) lines.push(`It holds ${result.caps.get(obj).V.toFixed(2)} V.`);
    if (obj && result.relays.get(obj)) lines.push(`Relay is ${result.relays.get(obj).on ? 'clicked on' : 'off'}.`);
    if (obj && result.transistors.get(obj)) lines.push(`Transistor is ${['off', 'turning up the current', 'fully on'][result.transistors.get(obj).state]}.`);
    if (obj && result.servos.get(obj)) lines.push(result.servos.get(obj).live ? `Servo at ${Math.round(result.servos.get(obj).angle)} degrees.` : 'The servo has no power. It needs 5 V and GND.');
    if (result.buzz > 0) lines.push('Buzzing.');
    if (burnt.size) lines.push(`${many(burnt.size, 'LED')} burned out. Add a resistor and press Run again.`);
    return `${lines.join(' ') || 'Running. Nothing is powered yet. Check that the wires make a full loop.'} (Simulated)`;
  }

  /* ------------------------------------------------------------ frame */

  let tick = 0, broken = false;
  app.frameHooks.push((dt) => {
    if (broken) return;
    try { frame(dt); } catch (error) { broken = true; console.error('circuit.js stopped', error); stop(); app.toast('The circuit tools ran into a problem. Save your work and reload the page.'); }
  });
  function frame(dt) {
    const now = Math.min(dt, 0.05);
    if (running) { time += now; boards.tick(now); result = simulate(now); sound(result.buzz, result.pitch); }
    const hosts = reality.hasHosts(); if (hosts) reality.carry();
    const some = hosts || running || open() || wires.size || wires.wireMode || app.blueprint?.on || world.children.some((o) => o.userData.wires?.length);
    if (some) { model = running ? result.nets : scan(); wires.drawWires(model); }
    if (running) wires.drawFlow(result.wires, dt);
    if (hosts) { reality.seats(model); reality.remember(); }
    reality.frame(now);
    wires.frame(dt);
    live.sync(now);
    if (open() && (tick += dt) > 0.25) {
      tick = 0; editor.follow();
      const text = describe();
      if (text !== report) { report = text; $('#circuitInfo').textContent = text; }
      $('#circuitInfo').classList.toggle('bad', /Short circuit|burned out|Careful|Breaker/.test(text));
    }
  }

  // How hard each motor is being driven (-1 to 1), or null when none is wired up.
  function motorDrive() {
    if (!running || !result) return null;
    const wired = [...result.motors.values()].filter((m) => m.wired && !m.geared);
    if (!wired.length) return null;
    const strongest = wired.reduce((best, m) => (Math.abs(m.w) > Math.abs(best) ? m.w : best), 0);
    return Math.max(-2, Math.min(2, strongest / 6));
  }

  app.circuit = {
    get running() { return running; }, get wiring() { return wires.wireMode; }, get last() { return result; },
    reality,
    get model() { return model; },             // parts, wires and nets as they are now
    get linking() { return wires.linking; }, get hover() { return wires.hover; }, get held() { return held; }, get burnt() { return burnt; }, get resetting() { return resetting; },
    step(seconds) { for (let i = 0; i < Math.round(seconds / 0.02); i++) { time += 0.02; boards.tick(0.02); result = simulate(0.02); } return result; },
    run, stop, restart, toggle, motorDrive, interactive: handled, gather, buildNets, scan, localTerminals, sync: live.sync,
  };
}
