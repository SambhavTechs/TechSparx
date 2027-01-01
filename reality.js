// Real-world behaviour for the circuit simulator: seating parts in sockets, a working computer, heat and cooling,
// logic chips, breakers that trip, and shafts that turn the gears on them.
// All of it is a simulation with typical values. It shows how things behave, and is no substitute for a datasheet.
//
//   pc-parts.js   what these parts look like, and where the sockets are
//   circuit.js    the solver. It calls solve() for every part it does not know, and after() once the voltages are known

import * as THREE from 'three';
import { isBoard } from './electronics.js';
import { SOCKETS, FITS, GATES, COOLANT, ribbonSpot } from './pc-parts.js';

const AIR = 25, GMIN = 1e-9, HOT = 95, TURNED = new Set(['gear', 'compound', 'ring', 'pulley', 'wheel', 'flange', 'axle', 'lathe']);
const SHAFTS = { gearmotor: { at: [4.2, 2.05, 1.7], axis: [0, 0, 1], lo: -1, hi: 3 }, servo: { at: [1.1, 5.7, 0], axis: [0, 1, 0], lo: -1.5, hi: 2 }, stepper: { at: [0, 4.6, 0], axis: [0, 1, 0], lo: -1.5, hi: 2 } };
const WARMTH = { resistor: [250, 4, 155], mosfet: [62, 5, 150], npn: [200, 3, 150], regulator: [50, 5, 125] };       // degrees for each watt, seconds to warm up, and the most it can take
const SEAT_SOUND = { cpu: 'lever', ram: 'latch', gpu: 'latch', nvme: 'click', cooler: 'plug', heatsink: 'click' };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const kindOf = (o) => o.userData.part?.kind;

// bench: { setLive(obj, values), boards, running() }
export function initReality(app, bench) {
  const { world, scene, camera, $ } = app;
  const heat = new Map(), tripped = new Map(), over = new Map(), turning = new Map(), steps = new Map(), flips = new Map(), gates = new Map(), pcs = new Map(), poses = new Map(), falling = new Map();
  let clock = 0, hum = 0;

  /* ------------------------------------------------------------ what sits where */

  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), turned = (a) => new THREE.Quaternion().setFromAxisAngle(UP, a);
  const seatOf = (host, s) => ({ p: new THREE.Vector3(...s.p).applyMatrix4(host.matrixWorld), q: host.quaternion.clone().multiply(turned(s.turn)) });
  const sitting = (obj, host, s) => { const { p, q } = seatOf(host, s); return obj.position.distanceTo(p) < 0.25 * (host.scale.x || 1) && Math.abs(obj.quaternion.dot(q)) > 0.995; };
  let rigKey = null, rig = new Map();          // host object -> Map(socket name -> part)
  function seats(net) {
    if (rigKey === net.key) return rig;
    rigKey = net.key; rig = new Map();
    for (const h of net.parts) {
      const list = SOCKETS[h.kind]; if (!list) continue;
      const own = new Map(); rig.set(h.obj, own);
      for (const s of list) { const p = net.parts.find((q) => FITS[q.kind] === s.type && sitting(q.obj, h.obj, s)); if (p) own.set(s.id, p); }
    }
    return rig;
  }
  // Parts in a socket go along when the board is moved, turned or nudged.
  const held = new Map();
  function carry() {
    for (const [host, h] of held) {
      if (host.parent !== world) { held.delete(host); continue; }
      host.updateMatrixWorld();
      if (host.matrixWorld.equals(h.m)) continue;
      for (const [obj, rel] of h.parts) {
        if (obj.parent !== world) continue;
        const now = host.matrixWorld.clone().multiply(rel); now.decompose(P, Q, S);
        if (obj.position.distanceTo(P) < 1e-3) continue;
        settle(obj, P, Q);
      }
      h.m.copy(host.matrixWorld);
    }
  }
  let kept = null;
  function remember() {
    if (kept === rigKey) return; kept = rigKey;
    for (const [host, own] of rig) { if (!own.size) { held.delete(host); continue; } const back = host.matrixWorld.clone().invert(); held.set(host, { m: host.matrixWorld.clone(), parts: [...own.values()].map((p) => [p.obj, back.clone().multiply(p.obj.matrixWorld)]) }); }
  }
  function settle(obj, p, q) { obj.position.copy(p); obj.quaternion.copy(q); Object.assign(obj.userData, { normal: [0, 1, 0], own: q.toArray(), free: true, supportId: null, anchor: null, anchorNormal: null }); obj.updateMatrixWorld(); }

  /* ---------------------------------------------- the ghost, and letting go near a socket */

  const ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x35f0c0, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending })), none = ghost.geometry;
  ghost.visible = false; ghost.renderOrder = 14; ghost.raycast = () => {}; scene.add(ghost); app.overlays.push(ghost); app.hiddenInPictures.push(() => [ghost]);
  const tag = Object.assign(document.createElement('div'), { id: 'seatTip', hidden: true }); tag.setAttribute('role', 'status');
  tag.style.cssText = 'position:absolute;z-index:6;pointer-events:none;padding:6px 10px;border-radius:9px;border:1px solid #35f0c0;background:rgba(8,14,18,.92);color:#dffcf3;font:600 12px/1.3 system-ui,sans-serif;white-space:nowrap;transform:translate(-50%,-100%)';
  $('#stage').append(tag);
  let target = null;
  const hosts = () => world.children.filter((o) => o.visible && !o.userData.hole && SOCKETS[kindOf(o)]);
  const sitterAt = (host, s, except) => world.children.find((o) => o !== except && FITS[kindOf(o)] === s.type && sitting(o, host, s));
  function look(obj) {
    const type = FITS[kindOf(obj)]; target = null;
    if (!type) return;
    let least = 1;
    for (const host of hosts()) {
      host.updateMatrixWorld();
      for (const s of SOCKETS[kindOf(host)]) {
        if (s.type !== type || sitterAt(host, s, obj) || (s.needs && !sitterAt(host, SOCKETS[kindOf(host)].find((q) => q.id === s.needs)))) continue;
        const { p, q } = seatOf(host, s), d = Math.hypot(obj.position.x - p.x, obj.position.z - p.z) / ((type === 'heatsink' ? 2.6 : type === 'ram' ? 5 : 6) * (host.scale.x || 1));
        if (d < least) { least = d; target = { obj, host, s, p, q }; }
      }
    }
    if (!target) return;
    ghost.geometry = obj.geometry; ghost.position.copy(target.p); ghost.quaternion.copy(target.q); ghost.scale.copy(obj.scale);
    tag.textContent = `${target.s.id} • ${target.s.say} • Let go to seat`;
  }
  const hideGhost = () => { target = null; ghost.visible = false; ghost.geometry = none; tag.hidden = true; };
  function seatIn(obj, host, s, quiet = false) {
    host.updateMatrixWorld(); const { p, q } = seatOf(host, s); settle(obj, p, q);
    if (s.type === 'cpu' && host.userData.part.values?.lever === 0) bench.setLive(host, { lever: 1 });
    if (!quiet) { falling.set(obj, { t: 0, sound: SEAT_SOUND[s.type] }); if (app.circuit?.running) app.toast(`${obj.userData.name} seated in ${s.id}`); }
    rigKey = null;
  }
  app.dragHooks.push((obj) => { try { look(obj); } catch (error) { console.warn('reality.js', error); hideGhost(); } });
  app.dropHooks.push((obj) => { const t = target; hideGhost(); if (t?.obj === obj && t.host.parent === world) seatIn(obj, t.host, t.s); });
  for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, () => { if (target) setTimeout(hideGhost, 0); });

  /* --------------------------------------------------------------- heat */

  const warm = (id) => heat.get(id) ?? AIR;
  function heatUp(id, watts, perWatt, seconds, dt) { const t = warm(id), to = AIR + Math.max(0, watts) * perWatt, next = Math.min(900, t + (to - t) * Math.min(1, dt / seconds)); if (dt > 0) heat.set(id, next); return next; }
  const spin = (id, to, dt) => { const now = turning.get(id) ?? 0, next = now + (to - now) * Math.min(1, dt * 1.6); turning.set(id, next); return next; };
  // how much moving air a part gets from the fans near it, 0 to 1
  const breeze = (net, p) => clamp(net.parts.reduce((n, q) => (q.kind === 'case_fan' ? n + (turning.get(q.id) ?? 0) * clamp(1 - q.obj.position.distanceTo(p.obj.position) / 20) : n), 0));

  function trip(p, why) {
    if (tripped.has(p.id)) return;
    tripped.set(p.id, p.obj.userData.name); app.partSound?.('spark'); app.partSound?.('trip', 0.09);
    app.toast(`${why} The safety breaker switched ${p.obj.userData.name} off.`);
  }
  // Too much current for more than a moment
  function guard(p, bad, dt, patience, why) { const t = bad ? (over.get(p.id) ?? 0) + dt : 0; over.set(p.id, t); if (t > patience) trip(p, why); }

  /* ------------------------------------------------------------ the computer */

  const term = (p, net) => p.terms.find((t) => t.net === net);
  function computer(p, io) {
    const { dt, out, node, sink, across, net, jobs } = io, own = seats(net).get(p.obj) ?? new Map(), m = pcs.get(p.id) ?? { boot: 0, k: 1, log: [], saved: 0, seen: new Map(), part: '' }; pcs.set(p.id, m);
    const gnd = term(p, 'GND'), V = (n) => across(term(p, n), gnd), cpu = own.get('LGA CPU'), cool = own.get('CPU cooler'), gpu = own.get('PCIe x16'), ssd = own.get('M.2'), sticks = ['DDR5_A1', 'DDR5_A2', 'DDR5_B1', 'DDR5_B2'].filter((n) => own.has(n)), rams = sticks.map((n) => own.get(n));
    const powered = !!p.v.on && V('12V') > 10.8 && V('5V') > 4.4 && V('3V3') > 2.9;
    const fault = !p.v.on ? 'It is switched off. Click the silver button on the board.' : !powered ? 'It has no power. Wire ATX 24-pin to the power supply.' : V('cpu12') < 10.8 ? 'Plug in the CPU 8-pin cable.' : !cpu ? 'Seat a CPU in the socket.' : !p.v.lever ? 'Lock the CPU lever: click it.' : !rams.length ? 'Seat at least one memory stick.' : '';
    if (fault) m.boot = 0; else m.boot += dt;
    const ready = !fault && m.boot > 2.2, load = cpu ? cpu.v.load / 100 : 0, ghz = cpu ? cpu.v.ghz * m.k : 0, cpuW = !powered || fault ? (cpu && powered && V('cpu12') > 10.8 ? 4 : 0) : (ready ? 12 + 22 * cpu.v.ghz * load : 30) * m.k * m.k;
    const plugged = gpu ? across(term(gpu, '12V'), term(gpu, 'GND')) > 10.8 : false, gl = gpu ? gpu.v.load / 100 : 0, gpuW = gpu && powered ? (plugged ? (ready ? 18 + 182 * gl : 14) : 6) : 0;
    const ramW = powered ? rams.length * 3.5 : 0, ssdW = powered && ssd ? 5 : 0, boardW = powered ? 14 : 0;
    // each part draws its power from the rail it really uses
    const rail = (n, w) => { if (w > 0) sink(node(term(p, n)), node(gnd), w, V(n)); };
    rail('12V', boardW + (plugged ? gpuW * 0.3 : gpuW)); rail('5V', ramW); rail('3V3', ssdW); rail('cpu12', cpuW / 0.9);
    if (plugged) sink(node(term(gpu, '12V')), node(term(gpu, 'GND')), gpuW * 0.7, across(term(gpu, '12V'), term(gpu, 'GND')));
    const air = breeze(net, p), fan = cool ? spin(cool.id, powered ? clamp(0.32 + (warm(cpu?.id) - 40) / 50) : 0, dt) : 0, gfan = gpu ? spin(gpu.id, plugged ? clamp(0.3 + (warm(gpu.id) - 40) / 45) : 0, dt) : 0;
    const perWatt = !cool ? 3.2 : (cool.kind === 'liquid' ? 0.24 : 0.36) + (1 - clamp(fan * 1.6)) * 0.7;
    const cpuT = cpu ? heatUp(cpu.id, cpuW, perWatt * (1 - air * 0.18), cool ? 9 : 4, dt) : AIR, gpuT = gpu ? heatUp(gpu.id, gpuW, (0.24 + (1 - clamp(gfan * 1.6)) * 0.3) * (1 - air * 0.15), 9, dt) : AIR;
    if (ssd) heatUp(ssd.id, ssdW, 4.5 * (1 - air * 0.4), 12, dt); rams.forEach((r) => heatUp(r.id, powered ? 3.5 : 0, 4.5 * (1 - air * 0.4), 12, dt));
    // too hot: the chip slows itself down, as real ones do
    if (dt > 0) m.k = cpuT > HOT ? Math.max(0.16, m.k - dt * 0.5) : cpuT < 86 ? Math.min(1, m.k + dt * 0.12) : m.k;
    if (ready && ssd) record(p, m, net);
    const pc = {
      on: powered, ready, fault, boot: clamp(m.boot / 2.2), ghz, top: cpu?.v.ghz ?? 0, load: ready ? load : 0, cpuT, cpuW, slow: ready && m.k < 0.97, cooled: !!cool, fan: fan * (cool?.kind === 'liquid' ? 2400 : 1900), liquid: cool?.kind === 'liquid',
      ram: rams.reduce((n, r) => n + r.v.gb, 0), sticks: rams.length, speed: rams.length ? (new Set(sticks.map((n) => n[5])).size > 1 ? 89.6 : 44.8) : 0, gpu: gpu ? { ok: plugged, T: gpuT, W: gpuW, load: ready ? gl : 0, fan: gfan * 2600 } : null, ssd: ssd ? { tb: ssd.v.tb, lines: m.log.length, saved: m.saved, writing: clock - (m.wrote ?? -9) < 0.25 } : null, log: m.log, watts: boardW + cpuW / 0.9 + gpuW + ramW + ssdW, time: clock,
    };
    out.pc.set(p.obj, pc); for (const q of own.values()) out.inside.set(q.obj, pc);
    if (pc.slow) io.warn(`The CPU is slowing itself down at ${Math.round(cpuT)} °C.${cool ? '' : ' Seat a CPU Cooler on it.'}`);
    if (ready && gpu && !plugged) io.warn('The graphics card needs its own cable: wire PCIe 8-pin to the power supply.');
    jobs.push(() => { out.readings.set(p.obj, { I: pc.watts / 12, V: io.drop(node(term(p, '12V')), node(gnd)) }); });
  }

  // The SSD keeps what a board prints, when its TX pin is joined to RX and they share a ground.
  function record(p, m, net) {
    const rx = p.terms.find((t) => t.name === 'RX'), gnd = term(p, 'GND');
    for (const q of net.parts) {
      if (!isBoard(q.kind)) continue;
      const tx = q.terms.find((t) => t.pin === (q.kind === 'pi4' ? 14 : 1)), g = q.terms.find((t) => t.name === 'GND');
      if (!tx || !net.linked(tx, rx) || !net.linked(g, gnd)) continue;
      const text = bench.boards.get(q.id)?.serial ?? '', was = m.seen.get(q.id) ?? '';
      if (text === was) continue;
      const end = was.slice(-60), at = end ? text.lastIndexOf(end) : -1, fresh = text.startsWith(was) ? text.slice(was.length) : at >= 0 ? text.slice(at + end.length) : text;
      m.seen.set(q.id, text); m.part += fresh; const lines = m.part.split('\n'); m.part = lines.pop().slice(-400);
      for (const l of lines) if (l.trim()) m.log.push([+clock.toFixed(2), l.trim().slice(0, 200)]);
      if (m.log.length > 20000) m.log.splice(0, m.log.length - 20000);
      m.saved += fresh.length; m.wrote = clock;
    }
  }
  app.commands?.push({ name: 'Save the SSD log as a file', run: () => {
    const m = [...pcs.values()].find((x) => x.log.length); if (!m) { app.toast('Nothing is logged yet. Join TX of an Arduino to RX on a running motherboard with an SSD.'); return; }
    app.saveFile(new Blob([`seconds,message\n${m.log.map(([t, l]) => `${t},"${(/^[=+@-]/.test(l) && !/^-?[\d.]/.test(l) ? `'${l}` : l).replace(/"/g, '""')}"`).join('\n')}\n`], { type: 'text/csv' }), 'techsparx-log.csv', 'text/csv');
  } });

  /* ------------------------------------------------ one step of each other part */

  function solve(p, io) {
    const { node, g, src, jobs, across, net, out, dt, grounds } = io, T = p.terms, v = p.v, by = (n) => T.find((t) => t.name === n);
    if (GATES[p.kind]) {
      const [, rule] = GATES[p.kind], vcc = by('VCC'), gnd = by('GND'), U = across(vcc, gnd), live = U > 2, two = !!by('1B'), a = node(vcc), m = node(gnd), was = gates.get(p.id) ?? 0, ins = [];
      g(a, m, 1e-5); if (live && was > 0) src(m, a, was);
      for (let i = 1; i <= (two ? 4 : 6); i++) {
        const A = by(`${i}A`), B = by(`${i}B`), Y = by(`${i}Y`), high = (t) => across(t, gnd) > U * 0.5; g(node(A), m, 1e-7); if (B) g(node(B), m, 1e-7);
        if (!live) { g(node(Y), m, 1e-7); continue; }
        const on = !!rule(high(A), B ? high(B) : false), y = node(Y); g(y, m, 1 / 50); src(y, m, on ? U / 50 : 0); if (on) ins.push(y);
      }
      jobs.push(() => { const I = ins.reduce((n, y) => n + Math.max(0, (U - io.drop(y, m)) / 50), 0); gates.set(p.id, was + (Math.min(0.2, I) - was) * 0.5); out.readings.set(p.obj, { I, V: io.drop(a, m) }); if (I > 0.05) io.warn('A logic chip gives more than 50 mA. Put a resistor in line with its LED.'); });
      return;
    }
    switch (p.kind) {
      case 'motherboard': computer(p, io); break;
      case 'atx_psu': {
        const gnd = node(term(p, 'GND')), on = !!v.on && !tripped.has(p.id), rails = [['12V', 12, v.watts / 12], ['5V', 5, 20], ['3V3', 3.3, 20]].map(([n, U, most]) => ({ n: node(term(p, n)), U, most })); grounds.push({ n: gnd, rank: 0 });
        for (const r of rails) if (on) { g(r.n, gnd, 200); src(r.n, gnd, r.U * 200); } else g(r.n, gnd, 1e-4);
        jobs.push(() => {
          let W = 0, bad = false; for (const r of rails) { const U = io.drop(r.n, gnd), I = on ? (r.U - U) * 200 : 0; W += Math.max(0, U * I); bad ||= I > r.most * 1.3; }
          if (dt > 0 && on) guard(p, bad || W > v.watts * 1.15, dt, 0.06, bad ? 'Short circuit!' : `Overload: more than ${v.watts} watts.`);
          out.readings.set(p.obj, { I: W / 12, V: io.drop(rails[0].n, gnd), W }); spin(p.id, on ? 0.3 + 0.7 * clamp(W / v.watts) : 0, dt);
        });
        break;
      }
      case 'dip_switch': for (let i = 0; i < 8; i++) g(node(T[i]), node(T[i + 8]), (v.bits >> i) & 1 ? 100 : GMIN); break;
      case 'rocker': { const [a, b, m] = T.map(node); g(a, b, v.on ? 100 : GMIN); g(b, m, 1 / 2200); jobs.push(() => out.glow.set(p.obj, clamp(Math.abs(io.drop(b, m)) / 5))); break; }
      case 'timer555': {
        const gnd = by('GND'), vcc = by('VCC'), U = across(vcc, gnd), m = node(gnd), a = node(vcc), live = U > 3, was = gates.get(p.id) ?? 0; g(a, m, 1 / 2000); for (const n of ['TRIG', 'THRES', 'RESET', 'CTRL']) g(node(by(n)), m, 1e-7);
        let q = flips.get(p.id) ?? false; const ctrl = net.used(by('CTRL')) && across(by('CTRL'), gnd) > 1 ? across(by('CTRL'), gnd) : U * 2 / 3;
        if (live) { if (net.used(by('RESET')) && across(by('RESET'), gnd) < 0.7) q = false; else if (across(by('TRIG'), gnd) < ctrl / 2) q = true; else if (across(by('THRES'), gnd) > ctrl) q = false; } else q = false;
        flips.set(p.id, q); const o = node(by('OUT')); if (live) { g(o, m, 1 / 15); src(o, m, q ? (U - 1.2) / 15 : 0); if (was > 0) src(m, a, was); } g(node(by('DISCH')), m, live && !q ? 1 / 12 : GMIN);
        jobs.push(() => { const I = q ? Math.max(0, (U - 1.2 - io.drop(o, m)) / 15) : 0; gates.set(p.id, was + (Math.min(0.25, I) - was) * 0.5); out.readings.set(p.obj, { I, V: io.drop(o, m) }); });
        break;
      }
      case 'stepper': {
        const [a, b, c, d] = T.map(node), s = steps.get(p.id) ?? { at: 0, turn: 0, by: 0 }; steps.set(p.id, s); g(a, b, 1 / 150); g(c, d, 1 / 150); g(b, d, 1e-9);
        // the rotor is pulled to where the two coils point: 20 full steps for one turn
        jobs.push(() => { const Ia = io.drop(a, b) / 150, Ib = io.drop(c, d) / 150; s.by = 0; out.readings.set(p.obj, { I: Math.abs(Ia) + Math.abs(Ib), V: Math.max(Math.abs(io.drop(a, b)), Math.abs(io.drop(c, d))) }); if (Math.hypot(Ia, Ib) < 0.004 || !dt) return; const want = Math.atan2(Ib, Ia), e = Math.atan2(Math.sin(want - s.at), Math.cos(want - s.at)), go = Math.abs(Math.abs(e) - Math.PI) < 0.02 ? 0 : e * Math.min(1, dt * 40); s.at += go; s.by = go / 5; s.turn += s.by; });
        break;
      }
      case 'ribbon': { const pairs = Array.from({ length: 8 }, (_, i) => [node(T[i]), node(T[i + 8])]); for (const [a, b] of pairs) g(a, b, 50); jobs.push(() => out.lanes.set(p.obj, pairs.map(([a, b]) => io.drop(a, b) * 50))); break; }
      case 'copper_trace': { const [a, b] = T.map(node); g(a, b, 200); jobs.push(() => { const I = io.drop(a, b) * 200; out.lanes.set(p.obj, [I]); out.readings.set(p.obj, { I, V: io.drop(a, b) }); heatUp(p.id, Math.min(12, I * I * 0.03), 70, Math.abs(I) > 10 ? 0.25 : 3, dt); }); break; }
      case 'case_fan': { const a = node(T[0]), m = node(T[1]), pwm = node(T[2]), U = across(T[0], T[1]), duty = net.used(T[2]) ? clamp(across(T[2], T[1]) / 5) : 1; g(a, m, duty > 0.02 ? 1 / 80 : 1e-5); g(pwm, m, 1e-6); const s = spin(p.id, U > 4 ? clamp(U / 12, 0, 1.2) * duty : 0, dt); jobs.push(() => out.readings.set(p.obj, { I: io.drop(a, m) / 80 * +(duty > 0.02), V: io.drop(a, m), rpm: s * 1800 })); break; }
      case 'monitor': { const from = [...seats(net)].find(([, own]) => own.get('PCIe x16') && net.linked(own.get('PCIe x16').terms.find((t) => t.name === 'HDMI'), T[0])); jobs.push(() => { const pc = from && out.pc.get(from[0]); out.screens.set(p.obj, { pc: pc?.gpu?.ok && pc.on ? pc : null, why: !from ? 'Wire HDMI to a seated graphics card' : 'No signal' }); }); break; }
      default: break;
    }
  }

  // The computer's own text for a small OLED joined to SDA and SCL on the motherboard.
  function oled(p, net, out) {
    const on = (n) => p.terms.find((t) => t.name.startsWith(n));
    const b = net.parts.find((q) => q.kind === 'motherboard' && ['SDA', 'SCL'].every((n) => net.linked(q.terms.find((t) => t.name === n), on(n)))), pc = b && (out.pc.get(b.obj) ?? pcs.get(b.id)?.last);
    if (!b) return null;
    if (!pc?.on) return [];
    if (!pc.ready) return [['t', 0, 0, 1, 'TECHSPARX Z-1'], ['t', 0, 24, 1, pc.fault ? 'CHECK PARTS' : 'STARTING...']];
    return [['t', 0, 0, 2, `${pc.ghz.toFixed(1)} GHz`], ['t', 0, 22, 1, `CPU ${Math.round(pc.cpuT)}C  ${Math.round(pc.cpuW)}W`], ['t', 0, 34, 1, pc.gpu ? `GPU ${Math.round(pc.gpu.T)}C  ${Math.round(pc.gpu.W)}W` : 'NO GPU'], ['t', 0, 46, 1, `RAM ${pc.ram}GB`], ['t', 0, 56, 1, `FAN ${Math.round(pc.fan)}`]];
  }

  /* ------------------------------------------------- once the voltages are known */

  function after(out, dt) {
    const { nets } = out; if (!(dt > 0)) return;
    for (const b of out.batteries) { const p = nets.byId.get(b.obj.userData.id); if (p) guard(p, b.I > 5, dt, 0.45, 'Short circuit!'); }
    for (const p of nets.parts) {
      const w = WARMTH[p.kind]; if (!w) continue;
      const r = out.readings.get(p.obj), watts = p.kind === 'resistor' ? Math.abs((r?.I ?? 0) * (r?.V ?? 0)) : p.kind === 'regulator' ? (out.volt(p.terms[0]) - out.volt(p.terms[2])) * (r?.I ?? 0) : out.transistors.get(p.obj)?.P ?? 0;
      const cooled = seats(nets).get(p.obj)?.get('Heatsink'), t = heatUp(p.id, watts, w[0] * (cooled ? 0.2 : 1) * (1 - breeze(nets, p) * 0.55), cooled ? w[1] * 4 : w[1], dt); if (cooled) heatUp(cooled.id, watts, w[0] * 0.16, 16, dt);
      if (t > w[2] && p.kind !== 'resistor' && out.warnings.length < 3) out.warnings.push(`${p.obj.userData.name} is at ${Math.round(t)} °C, and a real one can take ${w[2]}. Clip a Finned Heatsink on it.`);
    }
    for (const p of nets.parts) if (heat.has(p.id)) out.heat.set(p.obj, warm(p.id));
    for (const [obj, pc] of out.pc) { const m = pcs.get(obj.userData.id); if (m) m.last = pc; }
    shafts(out, dt);
    const fans = nets.parts.reduce((n, p) => Math.max(n, turning.get(p.id) ?? 0), 0); hum += (fans - hum) * Math.min(1, dt * 3); app.partHum?.(hum);
  }

  /* -------------------------------------------- gears on servo and motor shafts */

  let driven = new Map(), looked = -9;
  function shafts(out, dt) {
    if (clock - looked > 1) {
      looked = clock; driven = new Map();
      const round = world.children.filter((o) => TURNED.has(kindOf(o)) && !o.userData.hole);
      if (round.length) for (const p of out.nets.parts) {
        const s = SHAFTS[p.kind]; if (!s) continue;
        const at = new THREE.Vector3(...s.at).applyMatrix4(p.obj.matrixWorld), axis = new THREE.Vector3(...s.axis).applyQuaternion(p.obj.quaternion), k = p.obj.scale.x || 1;
        const on = round.find((o) => { const own = kindOf(o) === 'wheel' ? [0, 0, 1] : kindOf(o) === 'axle' ? [1, 0, 0] : [0, 1, 0], dir = new THREE.Vector3(...own).applyQuaternion(o.quaternion), d = o.position.clone().sub(at), along = d.dot(axis); return Math.abs(dir.dot(axis)) > 0.99 && along > (s.lo - 0.5) * k && along < (s.hi + 0.5) * k && d.addScaledVector(axis, -along).length() < 0.35 * k; });
        if (!on) continue;
        const own = kindOf(on) === 'wheel' ? [0, 0, 1] : kindOf(on) === 'axle' ? [1, 0, 0] : [0, 1, 0], sign = Math.sign(new THREE.Vector3(...own).applyQuaternion(on.quaternion).dot(axis)), train = app.motion?.linked?.(on);
        if (train === null) { driven.set(p.obj, []); continue; }
        driven.set(p.obj, train?.size ? [...train].map(([o, t]) => ({ o, axis: t.axis.clone(), k: t.spin * sign })) : [{ o: on, axis, k: 1 }]);
      }
    }
    for (const [obj, list] of driven) {
      if (!list.length) { if (out.warnings.length < 3) out.warnings.push('Those gears would turn against each other, so the motor is stuck and takes its full current.'); continue; }
      const kind = kindOf(obj), id = obj.userData.id, m = out.motors.get(obj), now = out.servos.get(obj)?.angle, was = steps.get(`s${id}`);
      let by = 0; if (kind === 'gearmotor') by = (m?.w ?? 0) * dt * 2.2; else if (kind === 'stepper') by = steps.get(id)?.by ?? 0; else if (now !== undefined) { by = was === undefined ? 0 : ((now - was) * Math.PI) / 180; steps.set(`s${id}`, now); }
      if (Math.abs(by) < 1e-6) continue;
      for (const t of list) { if (t.o.parent !== world) continue; if (!poses.has(t.o)) poses.set(t.o, t.o.quaternion.clone()); t.o.quaternion.premultiply(Q.setFromAxisAngle(t.axis, by * t.k)); t.o.updateMatrixWorld(); }
    }
  }
  const loadOn = (obj) => (driven.has(obj) ? driven.get(obj).length || 99 : 0);       // how many parts a motor has to turn

  function clear() {
    for (const [o, q] of poses) if (o.parent === world) { o.quaternion.copy(q); o.updateMatrixWorld(); }
    for (const m of [poses, heat, tripped, over, turning, steps, flips, gates, pcs]) m.clear();
    driven = new Map(); looked = -9; hum = 0; app.partHum?.(0);
  }

  /* ------------------------------------------------------- touching a running part */

  // Gives back what a click on this spot does, or nothing.
  function touch(obj, kind, at) {
    const v = obj.userData.part.values ?? {};
    if (kind === 'dip_switch') { const i = Math.round((at.x + 1.75) / 0.5); return i >= 0 && i < 8 ? () => { bench.setLive(obj, { bits: (v.bits ?? 0) ^ (1 << i) }); app.partSound?.('dip'); } : null; }
    if (kind === 'rocker') return () => { bench.setLive(obj, { on: v.on ? 0 : 1 }); app.partSound?.('switch'); };
    if (kind === 'atx_psu') return Math.abs(at.x - 2.6) < 1 && at.y > 2.4 && at.z > 3.2 ? () => { const was = tripped.delete(obj.userData.id); over.delete(obj.userData.id); bench.setLive(obj, { on: was ? 1 : v.on === 0 ? 1 : 0 }); app.partSound?.('switch'); } : null;
    if (kind === 'motherboard') {
      if (Math.hypot(at.x - 9.6, at.z - 10.9) < 1.1) return () => { bench.setLive(obj, { on: v.on === 0 ? 1 : 0 }); app.partSound?.('click'); };
      if (at.x > 0 && at.x < 1.3 && at.z > -8.6 && at.z < -1.6) return () => { bench.setLive(obj, { lever: v.lever === 0 ? 1 : 0 }); app.partSound?.('lever'); };
    }
    return null;
  }

  /* ------------------------------------------------------------ what you see move */

  const hue = new THREE.Color(), paths = COOLANT, spot = new THREE.Vector3();
  function move(obj, e, r, dt, { light, ease, shine, v, b }) {
    const kind = kindOf(obj), id = obj.userData.id, pc = r?.pc?.get(obj) ?? r?.inside?.get(obj), rate = turning.get(id) ?? 0, fanBit = b.fan;
    if (fanBit) { const s = (e.fan = ((e.fan ?? 0) + (r ? rate : 0) * dt * 26) % (Math.PI * 2)); if (kind === 'atx_psu') fanBit.rotation.y = s; else fanBit.rotation.z = -s; }
    if (kind === 'motherboard') {
      const own = rig.get(obj), cpu = own?.get('LGA CPU'), shut = cpu && v.lever && !falling.has(cpu.obj) ? 0 : 1;
      b.ilm.rotation.x = -1.95 * ease(e, 'ilm', shut, dt, shut ? 9 : 7); b.arm.rotation.x = -1.7 * ease(e, 'arm', shut, dt, shut ? 12 : 4);
      for (let i = 0; i < 4; i++) { const s = own?.get(['DDR5_A1', 'DDR5_A2', 'DDR5_B1', 'DDR5_B2'][i]), k = ease(e, `d${i}`, s && !falling.has(s.obj) ? 0 : 1, dt, 20) * 0.42; b[`d${i}a`].rotation.x = -k; b[`d${i}b`].rotation.x = k; }
      const g = own?.get('PCIe x16'); b.pl.rotation.z = -0.4 * ease(e, 'pl', g && !falling.has(g.obj) ? 0 : 1, dt, 20);
      const blink = clock % 0.6 < 0.3 ? 4 : 0.6, bad = pc?.on ? pc.fault : ''; light(e, 'px0', '#ff4038', bad && /CPU/.test(bad) ? blink : 0); light(e, 'px1', '#ffb020', /memory/.test(bad) ? blink : 0); light(e, 'px2', '#f4f7ff', pc?.ready && !pc.gpu?.ok ? 2.5 : 0); light(e, 'px3', '#38e070', pc?.ready ? 3 : pc?.on && !bad ? blink : 0);
      light(e, 'ON', '#38e070', pc?.on ? 3 : 0); hue.setHSL((clock * 0.06) % 1, 1, 0.55); const c = `#${hue.getHexString()}`; for (const k of ['px6', 'px7']) light(e, k, c, pc?.on ? 2.6 : 0);
    }
    if (kind === 'ram') for (let i = 0; i < 8; i++) { const k = pc?.on ? (pc.ready ? 1 : 0.35 + 0.3 * Math.sin(clock * 6)) : 0; hue.setHSL((clock * 0.12 + i * 0.045) % 1, 1, 0.55); light(e, `px${i}`, `#${hue.getHexString()}`, k * 1.8); }
    if (kind === 'gpu') { const s = (e.fan = ((e.fan ?? 0) + (r ? rate : 0) * dt * 30) % (Math.PI * 2)); b.f0.rotation.z = -s; b.f1.rotation.z = s; hue.setHSL((clock * 0.06 + 0.4) % 1, 1, 0.55); light(e, 'px0', `#${hue.getHexString()}`, pc?.gpu?.ok ? 2.2 : 0); }
    if (kind === 'nvme') light(e, 'L', '#38e070', pc?.ready ? (pc.ssd?.writing ? (Math.random() > 0.4 ? 6 : 1) : 1.5) : 0);
    if (kind === 'liquid') {
      const going = r ? rate : 0; e.flow = ((e.flow ?? 0) + going * dt * 0.45) % 1; light(e, 'px0', obj.userData.part.color ?? '#19b5ff', going > 0.05 ? 3 : 0);
      for (let i = 0; i < 9; i++) { const q = b[`q${i}`]; if (!q) continue; paths[i % 3].getPointAt((e.flow + Math.floor(i / 3) / 3) % 1, spot); q.position.copy(spot); q.visible = going > 0.05; }
    }
    if (kind === 'rocker') { const k = ease(e, 'rock', v.on ? 0.16 : -0.16, dt, 26); b.lens.rotation.z = k; b.lens2.rotation.z = k; const on = r?.glow?.get(obj) ?? 0; light(e, 'lens', obj.userData.part.color ?? '#ff3b30', on * 1.8); if (on > 0.1) shine(obj, [0, 1.8, 0], on * 0.6, obj.userData.part.color ?? '#ff3b30', 1.6); }
    if (kind === 'dip_switch') for (let i = 0; i < 8; i++) b[`t${i}`].position.z = ease(e, `t${i}`, (v.bits >> i) & 1 ? -0.2 : 0.16, dt, 40);
    if (kind === 'atx_psu') b.flip.rotation.x = ease(e, 'flip', v.on && !tripped.has(id) ? 0.14 : -0.14, dt, 30);
    if (kind === 'stepper') b.shaft.rotation.y = steps.get(id)?.turn ?? 0;
    if (kind === 'monitor') light(e, 'ON', r?.screens.get(obj)?.pc ? '#38e070' : '#ffb020', r ? 3 : 0);
    const lanes = r?.lanes?.get(obj);
    if (lanes) { const span = v.span; lanes.forEach((I, i) => { if (Math.abs(I) < 5e-4) return; e.run = (e.run ?? 0) + dt * 0.5 / lanes.length; for (let k = 0; k < 3; k++) { const u = (((e.run + k / 3) % 1) + 1) % 1, t = I > 0 ? u : 1 - u; shine(obj, kind === 'ribbon' ? ribbonSpot(span - 0.6, i, t) : [(t - 0.5) * span, 0.42, 0], 0.35 + Math.min(0.5, Math.abs(I) * 4), '#8ff7ff', 0.34); } }); }
    if (kind === 'copper_trace') { const T = warm(id), I = Math.abs(lanes?.[0] ?? 0); if (r && T > 90) light(e, 'L', '#ff5a14', clamp((T - 90) / 200) * 5); else light(e, 'L', '#ffb070', r && I > 5e-4 ? 0.25 + Math.min(0.5, I * 3) : 0); }
    // a soft shimmer over anything really hot
    const T = r?.heat?.get(obj) ?? 0; if (T > 80) { const box = obj.geometry.boundingBox; shine(obj, [(box.min.x + box.max.x) / 2, box.max.y + 0.15 + Math.sin(clock * 7) * 0.06, (box.min.z + box.max.z) / 2], clamp((T - 80) / 90) * (0.42 + 0.1 * Math.sin(clock * 11)), '#ff6a2a', Math.min(3, (box.max.x - box.min.x) * 0.7)); }
  }
  // How far above its socket a part is still shown, while it drops in.
  const liftOf = (obj) => { const f = falling.get(obj); return f ? 1.1 * (1 - f.t) ** 2 : 0; };

  function frame(dt) {
    if (bench.running()) clock += dt;
    for (const [obj, f] of falling) { f.t += dt / 0.24; if (f.t >= 1) { falling.delete(obj); app.partSound?.(f.sound); } }
    if (target) {
      ghost.visible = true; ghost.material.opacity = 0.24 + 0.12 * Math.sin(performance.now() / 130);
      P.copy(target.p).y += 1.4; P.project(camera); const f = $('#stage').getBoundingClientRect(), c = app.renderer.domElement.getBoundingClientRect(); tag.hidden = P.z > 1;
      tag.style.left = `${clamp(c.left - f.left + ((P.x + 1) / 2) * c.width, 110, f.width - 110)}px`; tag.style.top = `${clamp(c.top - f.top + ((1 - P.y) / 2) * c.height, 40, f.height)}px`;
    }
  }

  function describe(out, picked) {
    const lines = [];
    if (tripped.size) lines.push(`Breaker tripped: ${[...tripped.values()].join(', ')} switched off after a short circuit or overload. Fix the wiring, then press Run again.`);
    for (const pc of out.pc.values()) lines.push(pc.fault ? `Computer: ${pc.fault}` : !pc.ready ? 'Computer: starting up…' : `Computer: ${pc.ghz.toFixed(1)} GHz, CPU ${Math.round(pc.cpuT)} °C, ${Math.round(pc.watts)} W${pc.gpu ? `, GPU ${Math.round(pc.gpu.T)} °C` : ''}, ${pc.ram} GB at ${pc.speed} GB/s.${pc.ssd?.lines ? ` ${pc.ssd.lines} lines logged on the SSD.` : ''}`);
    const r = picked && out.readings.get(picked), T = picked && out.heat.get(picked); if (r?.W !== undefined) lines.push(`Power supply gives ${Math.round(r.W)} watts.`); if (r?.rpm) lines.push(`Fan: ${Math.round(r.rpm)} turns a minute.`); if (T > 26) lines.push(`Picked part is at ${Math.round(T)} °C.`);
    return lines;
  }

  /* ------------------------------------------------------- a whole computer to start from */

  function samplePC({ put, join }) {
    const board = put('motherboard', 0, 0), psu = put('atx_psu', -19, 1), screen = put('monitor', 2, -26);
    for (const [kind, id, x] of [['cpu', 'LGA CPU', 16], ['ram', 'DDR5_A2', 18], ['ram', 'DDR5_B2', 20], ['nvme', 'M.2', 22], ['gpu', 'PCIe x16', 24], ['liquid', 'CPU cooler', 30]]) seatIn(put(kind, x, 0), board, SOCKETS.motherboard.find((s) => s.id === id), true);
    const card = world.children.find((o) => kindOf(o) === 'gpu' && sitting(o, board, SOCKETS.motherboard.find((s) => s.type === 'gpu')));
    join(psu, 'ATX 24-pin', board, 'ATX 24-pin', '#1d1d24'); join(psu, 'CPU 8-pin', board, 'CPU 8-pin', '#1d1d24'); join(psu, 'PCIe 8-pin', card, 'PCIe 8-pin', '#1d1d24'); join(screen, 'HDMI', card, 'HDMI', '#1d1d24');
  }

  return { solve, after, seats, carry, remember, clear, touch, move, frame, liftOf, describe, oled, samplePC, loadOn, hasHosts: () => world.children.some((o) => SOCKETS[kindOf(o)]), isTripped: (id) => tripped.has(id) };
}

/* ------------------------------------------------------------------ the monitor */

export function paintMonitor(screen, s) {
  const pc = s?.pc, sig = !s ? 'off' : !pc ? `-${s.why}` : pc.ready ? `${Math.round(pc.time * 5)}` : `b${Math.round(pc.boot * 30)}${pc.fault}`;
  screen.show(sig, (q, w, h) => {
    q.fillStyle = '#05070b'; q.fillRect(0, 0, w, h); if (!s) return;
    const text = (t, x, y, size, color = '#dfe8f2', weight = 600, align = 'left') => { q.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`; q.textAlign = align; q.textBaseline = 'alphabetic'; q.fillStyle = color; q.fillText(t, x, y); };
    if (!pc) { text(s.why, w / 2, h / 2, 34, '#8fa0b3', 600, 'center'); return; }
    if (!pc.ready) { text('TECHSPARX', w / 2, h / 2 - 30, 84, '#ffffff', 800, 'center'); text(pc.fault || 'Checking CPU, memory and graphics', w / 2, h / 2 + 26, 24, '#8fa0b3', 500, 'center'); q.fillStyle = '#1a2330'; q.fillRect(w / 2 - 200, h / 2 + 70, 400, 8); q.fillStyle = '#35c7ff'; q.fillRect(w / 2 - 200, h / 2 + 70, 400 * pc.boot, 8); return; }
    const bg = q.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0a1422'); bg.addColorStop(1, '#0a0d14'); q.fillStyle = bg; q.fillRect(0, 0, w, h);
    text('System monitor', 40, 58, 30, '#ffffff', 700); text('simulated', w - 40, 58, 20, '#7f90a4', 500, 'right');
    const card = (x, y, cw, ch, name, big, small, k, color) => { q.fillStyle = 'rgba(255,255,255,.05)'; q.beginPath(); q.roundRect(x, y, cw, ch, 16); q.fill(); text(name, x + 22, y + 36, 20, '#8fa0b3', 600); text(big, x + 22, y + 92, 50, '#ffffff', 700); text(small, x + 22, y + 124, 20, '#a9b8c9', 500); q.fillStyle = 'rgba(255,255,255,.09)'; q.fillRect(x + 22, y + ch - 30, cw - 44, 9); q.fillStyle = color; q.fillRect(x + 22, y + ch - 30, (cw - 44) * clamp(k), 9); };
    const tone = (T) => (T > 90 ? '#ff5147' : T > 72 ? '#ffb020' : '#36e39a');
    card(40, 86, 300, 176, 'CPU', `${pc.ghz.toFixed(2)} GHz`, `${Math.round(pc.load * 100)}% busy   ${Math.round(pc.cpuW)} W`, pc.load, '#35c7ff'); card(362, 86, 300, 176, 'CPU TEMPERATURE', `${Math.round(pc.cpuT)} °C`, pc.slow ? 'slowing down: too hot' : pc.cooled ? `${pc.liquid ? 'pump' : 'fan'} ${Math.round(pc.fan)} rpm` : 'no cooler!', pc.cpuT / 100, tone(pc.cpuT)); card(684, 86, 300, 176, 'GRAPHICS', `${Math.round(pc.gpu.T)} °C`, `${Math.round(pc.gpu.load * 100)}% busy   ${Math.round(pc.gpu.W)} W`, pc.gpu.load, tone(pc.gpu.T));
    card(40, 282, 300, 176, 'MEMORY', `${pc.ram} GB`, `${pc.sticks} stick${pc.sticks > 1 ? 's' : ''}   ${pc.speed} GB/s`, pc.speed / 89.6, '#b18cff'); card(362, 282, 300, 176, 'POWER', `${Math.round(pc.watts)} W`, 'from the power supply', pc.watts / 500, '#ffd43b'); card(684, 282, 300, 176, 'STORAGE', pc.ssd ? `${pc.ssd.tb} TB` : 'none', pc.ssd ? `${pc.ssd.lines} lines logged` : 'seat an NVMe SSD', pc.ssd?.writing ? 1 : 0.04, '#36e39a');
    text(pc.log.length ? `Log: ${pc.log.at(-1)[1]}`.slice(0, 84) : 'Join TX of an Arduino to RX on the board to log what it prints', 40, 520, 22, '#9fb2c4', 500);
  });
}
