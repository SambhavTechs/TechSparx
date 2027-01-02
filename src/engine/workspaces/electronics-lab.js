// The bench: an Arduino Uno R3, a breadboard and parts with real legs, wires that
// hang under their own weight and snap to pins, and a live circuit solver.
// One unit is one centimetre.
import * as THREE from 'three/webgpu';
import { runSketch } from '../../../arduino-sketch.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Workspace } from '../core/scene-manager.js';
import { studio } from '../core/aaaa-pipeline.js';
import { RageCamera } from '../rage/rage-camera.js';
import { Rope } from '../rage/physics-world.js';

/* -------------------------------------------------------------- the maths */

/**
 * Solves the circuit by nodal analysis. `parts` are {id, type, pins:[a,b,...], ...}
 * where pins are net names and 'GND' is zero volts:
 *   resistor {ohms}, source {volts, ohms} (pins + and -), led {drop}.
 * Returns {volts, amps} by net and part. LEDs are switched on or off until stable.
 */
export function solveCircuit(parts) {
  const nets = [...new Set(parts.flatMap((p) => p.pins))].filter((n) => n !== 'GND'), at = new Map(nets.map((n, i) => [n, i])), n = nets.length, on = new Set(parts.filter((p) => p.type === 'led').map((p) => p.id)); let volts = {}, amps = {};
  for (let round = 0; round < 24; round++) {
    const A = Array.from({ length: n }, () => new Float64Array(n + 1)); for (let i = 0; i < n; i++) A[i][i] = 1e-9;
    const join = (a, b, g, push = 0) => { const i = at.get(a), j = at.get(b); if (i !== undefined) { A[i][i] += g; A[i][n] += push; } if (j !== undefined) { A[j][j] += g; A[j][n] -= push; } if (i !== undefined && j !== undefined) { A[i][j] -= g; A[j][i] -= g; } };
    for (const p of parts) { const [a, b] = p.pins; if (p.type === 'resistor') join(a, b, 1 / Math.max(1e-3, p.ohms)); else if (p.type === 'source') join(a, b, 1 / p.ohms, p.volts / p.ohms); else if (p.type === 'led') on.has(p.id) ? join(a, b, 1 / 12, p.drop / 12) : join(a, b, 1e-8); }
    for (let c = 0; c < n; c++) { let best = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r; [A[c], A[best]] = [A[best], A[c]]; for (let r = 0; r < n; r++) if (r !== c && A[r][c]) { const k = A[r][c] / A[c][c]; for (let q = c; q <= n; q++) A[r][q] -= k * A[c][q]; } }
    volts = { GND: 0 }; nets.forEach((name, i) => { volts[name] = A[i][n] / A[i][i]; }); let changed = false; amps = {};
    for (const p of parts) { const v = volts[p.pins[0]] - volts[p.pins[1]]; if (p.type === 'resistor') amps[p.id] = v / Math.max(1e-3, p.ohms); else if (p.type === 'source') amps[p.id] = (p.volts - v) / p.ohms; else { const lit = on.has(p.id), i = lit ? (v - p.drop) / 12 : 0; amps[p.id] = Math.max(0, i); if (lit && i < 0) { on.delete(p.id); changed = true; } else if (!lit && v > p.drop + 1e-6) { on.add(p.id); changed = true; } } }
    if (!changed) break;
  }
  return { volts, amps };
}
/** Joins net names that wires connect. Returns name -> shared name. GND always wins. */
export function joinNets(names, wires) { const up = new Map(names.map((n) => [n, n])), root = (n) => { if (!up.has(n)) up.set(n, n); while (up.get(n) !== n) n = up.get(n); return n; }; for (const [a, b] of wires) { const x = root(a), y = root(b); if (x !== y) y === 'GND' ? up.set(x, y) : up.set(y, x); } return root; }
const INK = [0x0c0c0c, 0x5a2e12, 0xb01010, 0xe06a10, 0xe8c51a, 0x187a30, 0x1a48b8, 0x7030a0, 0x707070, 0xf2f2f2, 0xb8892a];
/** Four-band colour code: two digits, multiplier, gold. */
export function bands(ohms) { let p = Math.floor(Math.log10(Math.max(10, ohms))) - 1, n = Math.round(Math.max(10, ohms) / 10 ** p); if (n > 99) { n = 10; p++; } return [Math.floor(n / 10), n % 10, p, 10]; }

/* ------------------------------------------------------------- geometry */

const P = 0.254, BB = { cols: 30, x0: -((30 - 1) * P) / 2, z: { a: 2.2, b: 1.946, c: 1.692, d: 1.438, e: 1.184, f: 0.422, g: 0.168, h: -0.086, i: -0.34, j: -0.594 }, rails: { '-b': 3.1, '+b': 3.354, '-t': -1.75, '+t': -1.496 }, top: 0.85, at: new THREE.Vector3(5.2, 0, 1) };
const UNO = new THREE.Vector3(-4.2, 0, 0.6);
/* Header positions on a real Uno R3, in thousandths of an inch from the board's corner. */
const HEADERS = [...['SCL', 'SDA', 'AREF', 'GND', '13', '12', '11', '10', '9', '8'].map((n, i) => [n, 740 + i * 100, 2000]), ...['7', '6', '5', '4', '3', '2', '1', '0'].map((n, i) => [n, 1800 + i * 100, 2000]), ...['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN'].map((n, i) => [n, 1100 + i * 100, 100]), ...['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((n, i) => [n, 2000 + i * 100, 100])];
const mil = (x, y, h = 0) => new THREE.Vector3(UNO.x + (x * 0.00254 - 3.43), h, UNO.z - (y * 0.00254 - 2.667));
export function makePins() {
  const pins = []; HEADERS.forEach(([name, x, y], i) => name !== 'NC' && pins.push({ id: `uno:${name}:${i}`, net: name === 'GND' ? 'GND' : `uno:${name}`, label: `Arduino ${/^\d+$/.test(name) ? `pin ${name}` : name}`, at: mil(x, y, 1.32) }));
  for (let c = 0; c < BB.cols; c++) { for (const [row, z] of Object.entries(BB.z)) pins.push({ id: `bb:${row}${c + 1}`, net: `bb:${row < 'f' ? 'L' : 'U'}${c + 1}`, label: `Hole ${row}${c + 1}`, at: new THREE.Vector3(BB.at.x + BB.x0 + c * P, BB.top, BB.at.z + z - 0.8) }); if (c % 6 !== 5) for (const [rail, z] of Object.entries(BB.rails)) pins.push({ id: `bb:${rail}${c + 1}`, net: `bb:${rail}`, label: `${rail[0] === '+' ? 'Plus' : 'Minus'} rail`, at: new THREE.Vector3(BB.at.x + BB.x0 + c * P, BB.top, BB.at.z + z - 0.8) }); }
  return pins;
}

function canvasTexture(engine, w, h, draw, colour = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return engine.tune(new THREE.CanvasTexture(c), { colour, repeat: false }); }
const KINDS = {
  resistor: { name: 'Resistor', tip: 'Limits the current. Its stripes show its value.', rows: [0, 3], values: { ohms: 220 } },
  led: { name: 'LED', tip: 'Lights when current flows from its long leg to its short one.', rows: [0, 1], values: { colour: 'red' } },
  button: { name: 'Push Button', tip: 'Connects its two sides while pressed. Click it to press.', rows: [0, 2], values: {} },
  relay: { name: 'Relay', tip: 'A coil that pulls a switch closed. Listen for the click.', rows: [0, 2, 4, 6], values: {} },
  sensor: { name: 'Light Sensor', tip: 'Its resistance falls in bright light.', rows: [0, 1], values: { light: 50 } },
};
const LED = { red: [1.9, 0xff2010], green: [2.2, 0x20ff50], blue: [3.0, 0x3060ff], yellow: [2.0, 0xffb010], white: [3.1, 0xf4f6ff] };
const PROGRAMS = { off: 'Off', high: 'Always on', blink: 'Blink', fade: 'Fade' };

export class ElectronicsLab extends Workspace {
  constructor(engine, { foley } = {}) {
    super(engine); this.name = 'electronics'; this.foley = foley; this.parts = []; this.wires = []; this.pins = makePins(); this.pinById = new Map(this.pins.map((p) => [p.id, p])); this.running = false; this.time = 0; this.wiring = false; this.from = null; this.flow = true; this.colour = 0xd01818; this.program = { 13: 'blink' }; this.sketch = ''; this.code = null; this.out = new Map(); this.printed = ''; this.serial = 0; this.trip = 0; this.warned = '';
    this.view = new RageCamera(engine.canvas, { distance: 19, yaw: 0.25, pitch: 0.75, target: [0.6, 0.6, 0.4], min: 3, max: 60, near: 0.1, far: 300, fov: 38 }); this.look = { bloom: 0.35, exposure: 1.05, dof: false };
    this.items = [...Object.entries(KINDS).map(([kind, k]) => ({ section: 'Circuit Parts', name: k.name, tip: k.tip, shape: () => this.cardPicture(kind), add: () => { this.mark(); this.add(kind); } })), { section: 'Circuit Parts', name: 'Arduino Settings', tip: 'Choose what each pin does.', add: () => this.select(this.board) }]; this.board = { name: 'Arduino Uno R3' };
    this.hint = 'Press Wire in the Circuit panel, then click two holes. Press Run to power it up.';
  }
  async load() {
    this.room = studio(this.engine, this.scene, { span: 22, floor: 0x1e2126 }); this.keep = []; const m = (o) => { const x = new THREE.MeshPhysicalMaterial(o); this.keep.push(x); return x; };
    this.m = { steel: m({ color: 0xc9ccd1, metalness: 1, roughness: 0.28 }), black: m({ color: 0x141517, roughness: 0.55 }), gold: m({ color: 0xd9a441, metalness: 1, roughness: 0.3 }), white: m({ color: 0xe9e7e0, roughness: 0.5, clearcoat: 0.15 }), hole: m({ color: 0x0a0a0a, roughness: 1 }), tan: m({ color: 0xcfae7e, roughness: 0.45, clearcoat: 0.5 }), red: m({ color: 0xc02018, roughness: 0.4 }), blue: m({ color: 0x1a50a8, roughness: 0.4 }), sensor: m({ color: 0xb8561e, roughness: 0.5 }) };
    this.buildUno(); this.buildBreadboard(); this.sample(); this.past = [];
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3fe0ff })); ring.visible = false; this.ring = ring; this.scene.add(ring);
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 0.6) }), 400); this.dots.count = 0; this.dots.frustumCulled = false; this.scene.add(this.dots);
  }
  mesh(g, m, parent = this.scene) { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; }
  buildUno() {
    const s = new THREE.Shape([[0, 0], [2600, 0], [2600, 100], [2700, 200], [2700, 1490], [2600, 1590], [2600, 2040], [2540, 2100], [0, 2100]].map(([x, y]) => new THREE.Vector2(x * 0.00254, y * 0.00254))); for (const [x, y] of [[550, 100], [600, 2000], [2600, 700], [2600, 1800]]) { const h = new THREE.Path(); h.absarc(x * 0.00254, y * 0.00254, 0.16, 0, Math.PI * 2); s.holes.push(h); }
    const draw = (rough) => (c, w, h) => {
      const X = (x) => (x / 2700) * w, Y = (y) => h - (y / 2100) * h; c.fillStyle = rough ? '#808080' : '#006470'; c.fillRect(0, 0, w, h); c.strokeStyle = rough ? '#606060' : '#0b7f8a'; c.lineWidth = w / 340; let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      // Traces run from header pins towards the chip in 45 degree steps, as routed boards do.
      for (const [, x, y] of HEADERS) { const down = y > 1000 ? -1 : 1, turn = 240 + rnd() * 420, to = 1300 + rnd() * 1000, k = Math.min(260, Math.abs(to - x)) * Math.sign(to - x); c.beginPath(); c.moveTo(X(x), Y(y)); c.lineTo(X(x), Y(y + down * turn)); c.lineTo(X(x + k), Y(y + down * (turn + Math.abs(k)))); c.lineTo(X(to), Y(y + down * (turn + Math.abs(k)))); c.stroke(); }
      for (let i = 0; i < 90; i++) { c.fillStyle = rough ? '#404040' : '#c9a14a'; c.beginPath(); c.arc(X(300 + rnd() * 2300), Y(300 + rnd() * 1500), w / 420, 0, 7); c.fill(); c.fillStyle = '#04262b'; c.beginPath(); c.arc(X(0), Y(0), 1, 0, 7); c.fill(); }
      c.fillStyle = c.strokeStyle = rough ? '#a8a8a8' : '#f1f5f4'; c.textAlign = 'center'; c.font = `600 ${w / 62}px Arial`; for (const [name, x, y] of HEADERS) if (name !== 'NC') { c.save(); c.translate(X(x), Y(y > 1000 ? 1850 : 245)); c.rotate(-Math.PI / 2); c.fillText(name, 0, w / 180); c.restore(); }
      c.font = `700 ${w / 20}px Arial`; c.fillText('UNO', X(1980), Y(1330)); c.font = `600 ${w / 46}px Arial`; c.fillText('R3', X(2260), Y(1340)); c.fillText('DIGITAL (PWM~)', X(2050), Y(1690)); c.fillText('POWER', X(1500), Y(330)); c.fillText('ANALOG IN', X(2250), Y(330)); c.fillText('L', X(1010), Y(1560)); c.fillText('ON', X(2460), Y(1250)); c.lineWidth = w / 620; c.strokeRect(X(1190), Y(1010), X(1440), Y(0) - Y(480));
    };
    const map = canvasTexture(this.engine, 2048, 1593, draw(false)), rough = canvasTexture(this.engine, 1024, 796, draw(true), false), pcb = new THREE.MeshPhysicalMaterial({ map, roughnessMap: rough, bumpMap: rough, bumpScale: 0.4, roughness: 0.85, clearcoat: 0.45, clearcoatRoughness: 0.25 }); this.keep.push(pcb);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false, curveSegments: 24 }), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 6.858, p.getY(i) / 5.334); g.rotateX(-Math.PI / 2).translate(UNO.x - 3.43, 0.3, UNO.z + 2.667); this.mesh(g, pcb).userData.board = true; const y = 0.46, M = this.m, box = (w, h, d, at, lift = 0) => new THREE.BoxGeometry(w, h, d).translate(at.x, y + h / 2 + lift, at.z);
    // Connectors overhang the board's edge, as on the real one.
    this.mesh(box(1.62, 1.08, 1.2, mil(200, 1480)), M.steel); this.mesh(box(0.06, 0.8, 0.9, mil(-122, 1480), 0.14), M.hole); this.mesh(box(1.42, 1.1, 0.9, mil(160, 300)), M.black); this.mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 28).rotateZ(Math.PI / 2).translate(mil(-125, 300).x, y + 0.6, mil(0, 300).z), M.hole);
    const strip = [], holes = [], legs = []; for (const [, x, z] of HEADERS) { const at = mil(x, z); strip.push(box(0.25, 0.85, 0.25, at)); holes.push(box(0.1, 0.012, 0.1, at, 0.845)); legs.push(box(0.05, 0.1, 0.05, at, -0.28)); } this.mesh(mergeGeometries(strip), M.black); this.mesh(mergeGeometries(holes), M.hole); this.mesh(mergeGeometries(legs), M.gold);
    const chip = mil(1920, 760), dip = [new THREE.BoxGeometry(3.5, 0.34, 0.72).translate(chip.x, y + 0.5, chip.z)], feet = []; for (let i = 0; i < 14; i++) for (const s2 of [-1, 1]) feet.push(new THREE.BoxGeometry(0.11, 0.42, 0.035).translate(chip.x + (i - 6.5) * 0.254, y + 0.25, chip.z + s2 * 0.385), new THREE.BoxGeometry(0.11, 0.035, 0.07).translate(chip.x + (i - 6.5) * 0.254, y + 0.46, chip.z + s2 * 0.37)); dip.push(new THREE.BoxGeometry(3.6, 0.22, 0.86).translate(chip.x, y + 0.11, chip.z)); this.mesh(mergeGeometries(dip), M.black); this.mesh(mergeGeometries(feet), M.steel);
    const label = canvasTexture(this.engine, 1024, 210, (c, w, h) => { c.fillStyle = '#151618'; c.fillRect(0, 0, w, h); c.fillStyle = '#a7a9ac'; c.font = '600 62px Arial'; c.fillText('ATMEGA328P-PU', 190, 92); c.font = '500 48px Arial'; c.fillText('8-bit MCU  16 MHz', 190, 158); c.beginPath(); c.arc(0, h / 2, 34, 0, 7); c.fillStyle = '#070708'; c.fill(); }), top = new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 }); this.keep.push(top); this.mesh(new THREE.PlaneGeometry(3.48, 0.7).rotateX(-Math.PI / 2).translate(chip.x, y + 0.672, chip.z), top);
    const usb = mil(830, 1290); this.mesh(box(0.7, 0.1, 0.7, usb, 0.02), M.black); const qfp = []; for (let i = -3; i <= 3; i++) for (const k of [-1, 1]) qfp.push(new THREE.BoxGeometry(0.035, 0.03, 0.12).translate(usb.x + i * 0.085, y + 0.03, usb.z + k * 0.4), new THREE.BoxGeometry(0.12, 0.03, 0.035).translate(usb.x + k * 0.4, y + 0.03, usb.z + i * 0.085)); this.mesh(mergeGeometries(qfp), M.steel);
    const can = (x, z) => [new THREE.CylinderGeometry(0.31, 0.31, 0.5, 32).translate(mil(x, z).x, y + 0.32, mil(x, z).z), new THREE.BoxGeometry(0.66, 0.08, 0.66).translate(mil(x, z).x, y + 0.04, mil(x, z).z)], c1 = can(820, 470), c2 = can(820, 740); this.mesh(mergeGeometries([c1[0], c2[0]]), M.steel); this.mesh(mergeGeometries([c1[1], c2[1], box(0.65, 0.16, 0.36, mil(820, 220))]), M.black); this.mesh(new THREE.CapsuleGeometry(0.17, 0.66, 8, 20).rotateZ(Math.PI / 2).scale(1, 1, 1).translate(mil(900, 1060).x, y + 0.19, mil(900, 1060).z), M.steel);
    const reset = mil(250, 1900); this.mesh(box(0.6, 0.18, 0.6, reset), M.steel); this.mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.16, 24).translate(reset.x, y + 0.25, reset.z), M.red); const passives = [], caps = []; for (let i = 0; i < 16; i++) { const at = mil(600 + (i % 8) * 75, i < 8 ? 1680 : 900); passives.push(box(0.08, 0.05, 0.14, at)); caps.push(box(0.082, 0.052, 0.035, at.clone().add(new THREE.Vector3(0, 0, 0.07))), box(0.082, 0.052, 0.035, at.clone().add(new THREE.Vector3(0, 0, -0.07)))); } this.mesh(mergeGeometries(passives), M.black); this.mesh(mergeGeometries(caps), M.steel);
    this.boardLights = { L: [1060, 1620, 0xffa020], ON: [2530, 1150, 0x30ff60] }; for (const [k, [x, z, c]] of Object.entries(this.boardLights)) { const mat = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, emissive: c, emissiveIntensity: 0 }); this.keep.push(mat); this.mesh(box(0.1, 0.06, 0.16, mil(x, z)), mat); this.boardLights[k] = mat; }
  }
  buildBreadboard() {
    const { at, top } = BB, w = BB.cols * P + 0.5, body = new THREE.Shape(); body.moveTo(-w / 2, -2.75); body.lineTo(w / 2, -2.75); body.lineTo(w / 2, 2.75); body.lineTo(-w / 2, 2.75); const g = new THREE.ExtrudeGeometry(body, { depth: top - 0.06, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.03, bevelSegments: 3 }).rotateX(-Math.PI / 2).translate(at.x, 0.03, at.z); this.mesh(g, this.m.white).userData.board = true;
    const holes = this.pins.filter((p) => p.id.startsWith('bb:')), wells = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.02, 0.1), this.m.hole, holes.length), clips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.012, 0.085), this.m.steel, holes.length * 2), m = new THREE.Matrix4(); holes.forEach((p, i) => { wells.setMatrixAt(i, m.makeTranslation(p.at.x, top + 0.001, p.at.z)); clips.setMatrixAt(i * 2, m.makeTranslation(p.at.x - 0.03, top + 0.008, p.at.z)); clips.setMatrixAt(i * 2 + 1, m.makeTranslation(p.at.x + 0.03, top + 0.008, p.at.z)); }); this.scene.add(wells, clips);
    const z = (v) => at.z + v - 0.8; this.mesh(new THREE.BoxGeometry(w - 0.2, 0.02, 0.2).translate(at.x, top + 0.0, z(0.803)), this.m.hole); this.mesh(mergeGeometries([3.53, -1.33].map((v) => new THREE.BoxGeometry(w - 0.5, 0.006, 0.03).translate(at.x, top + 0.005, z(v)))), this.m.red); this.mesh(mergeGeometries([2.93, -1.92].map((v) => new THREE.BoxGeometry(w - 0.5, 0.006, 0.03).translate(at.x, top + 0.005, z(v)))), this.m.blue);
  }
  /* --------------------------------------------------------------- parts */
  holes(part) { const row = part.row ?? 'c'; return KINDS[part.kind].rows.map((d, i) => `bb:${part.kind === 'relay' ? (i < 2 ? 'c' : 'h') : row}${part.col + (part.kind === 'relay' ? [0, 3, 0, 3][i] : d)}`); }
  fits(part) { const mine = this.holes(part); return mine.every((h) => this.pinById.has(h)) && !this.parts.some((p) => p !== part && this.holes(p).some((h) => mine.includes(h))) && !this.wires.some((w) => mine.includes(w.a) || mine.includes(w.b)); }
  add(kind, values = {}, col = null, row = 'c') {
    if (!KINDS[kind]) return null; const part = { kind, values: { ...KINDS[kind].values, ...values }, col: col ?? 1, row, id: `p${++this.serial}`, name: KINDS[kind].name }; if (col === null) { let ok = false; for (const r of ['c', 'h']) { part.row = r; for (let c = 1; c <= BB.cols && !ok; c++) { part.col = c; ok = this.fits(part); } if (ok) break; } if (!ok) { this.say('The breadboard is full. Move or delete a part first.'); return null; } } else if (!this.fits(part)) return null;
    this.parts.push(part); this.draw(part); this.solve(); this.select(part); return part;
  }
  draw(part) {
    this.unplug(part); const g = (part.group = new THREE.Group()), M = this.m, ends = this.holes(part).map((h) => this.pinById.get(h).at), mid = ends.reduce((a, b) => a.clone().add(b)).divideScalar(ends.length); g.position.copy(mid); g.userData.part = part; const own = (part.own = []), mat = (o) => { const x = new THREE.MeshPhysicalMaterial(o); own.push(x); return x; }, leg = (pts, r = 0.03) => this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 28, r, 8), M.steel, g), L = ends.map((e) => e.clone().sub(mid)), down = (v, h) => v.clone().setY(h);
    if (part.kind === 'resistor') {
      const prof = [[0, -0.32], [0.09, -0.32], [0.115, -0.27], [0.115, -0.19], [0.09, -0.14], [0.09, 0.14], [0.115, 0.19], [0.115, 0.27], [0.09, 0.32], [0, 0.32]].map(([r, y]) => new THREE.Vector2(r, y)); const y = 0.24; this.mesh(new THREE.LatheGeometry(prof, 28).rotateZ(Math.PI / 2).translate(0, y, 0), M.tan, g); bands(part.values.ohms).forEach((b, i) => { const x = [-0.22, -0.09, 0.04, 0.22][i], r = Math.abs(x) > 0.18 ? 0.1165 : 0.0915; this.mesh(new THREE.CylinderGeometry(r, r, 0.045, 28, 1, true).rotateZ(Math.PI / 2).translate(x, y, 0), mat({ color: INK[b], roughness: 0.4, metalness: b === 10 ? 0.8 : 0 }), g); });
      for (const s of [0, 1]) leg([down(L[s], -0.3), down(L[s], y - 0.09), new THREE.Vector3(L[s].x + (s ? -0.03 : 0.03), y, 0), new THREE.Vector3(s ? 0.3 : -0.3, y, 0)]);
    } else if (part.kind === 'led') {
      const c = new THREE.Color(LED[part.values.colour]?.[1] ?? 0xff2010), y = 0.5; part.glow = mat({ color: c.clone().lerp(new THREE.Color(1, 1, 1), 0.25), transparent: true, opacity: 0.72, roughness: 0.08, clearcoat: 1, emissive: c, emissiveIntensity: 0 }); const prof = [[0, 0], [0.29, 0], [0.29, 0.1], [0.25, 0.1], [0.25, 0.55]]; for (let i = 1; i <= 10; i++) { const a = (i / 10) * (Math.PI / 2); prof.push([0.25 * Math.cos(a), 0.55 + 0.25 * Math.sin(a)]); } const inner = [[-0.07, 0.3], [0.05, 0.36]].map(([x, h]) => new THREE.BoxGeometry(0.07, h, 0.05).translate(x, y + h / 2, 0)); this.mesh(mergeGeometries(inner), M.steel, g); this.mesh(new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 40).translate(0, y, 0), part.glow, g).castShadow = false; for (const v of L) leg([down(v, -0.3), down(v, 0.2), down(v, y + 0.05)]); part.light = new THREE.PointLight(c, 0, 9, 1.6); part.light.position.set(0, y + 0.6, 0); g.add(part.light);
    } else if (part.kind === 'button') { this.mesh(new THREE.BoxGeometry(0.6, 0.36, 0.6).translate(0, 0.2, 0), M.black, g); this.mesh(new THREE.BoxGeometry(0.58, 0.03, 0.58).translate(0, 0.39, 0), M.steel, g); part.cap = this.mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 28).translate(0, 0.47, 0), M.red, g); for (const v of L) leg([down(v, -0.3), down(v, 0.05), new THREE.Vector3(Math.sign(v.x) * 0.3, 0.12, v.z)]); }
    else if (part.kind === 'relay') { this.mesh(new THREE.BoxGeometry(1.5, 1.2, 1.9).translate(0, 0.66, 0), mat({ color: 0x1d5fc4, roughness: 0.3, clearcoat: 0.6, transparent: true, opacity: 0.86 }), g); this.mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.7, 28).translate(-0.28, 0.6, 0.35), mat({ color: 0xb8622a, metalness: 0.8, roughness: 0.35 }), g); part.arm = this.mesh(new THREE.BoxGeometry(1.1, 0.05, 0.3).translate(0, 0, 0), M.steel, g); part.arm.position.set(0, 1.08, 0.3); part.arm.rotation.z = 0.1; for (const v of L) leg([down(v, -0.3), down(v, 0.1)]); }
    else { this.mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 32).translate(0, 0.46, 0), M.sensor, g); const snake = []; for (let i = 0; i <= 40; i++) snake.push(new THREE.Vector3(-0.17 + (i / 40) * 0.34, 0.513, Math.sin(i * 1.1) * 0.11)); this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(snake), 120, 0.012, 5), M.red, g); for (const v of L) leg([down(v, -0.3), down(v, 0.2), down(v, 0.45)]); }
    this.scene.add(g);
  }
  /** A part drawn only for its library picture. */
  cardPicture(kind) { const part = { kind, values: { ...KINDS[kind].values }, col: 10, row: 'c', id: 'picture', name: KINDS[kind].name }; this.draw(part); return { object: part.group, done: () => this.unplug(part) }; }
  unplug(part) { if (!part.group) return; part.group.traverse((o) => { o.geometry?.dispose(); if (o.isLight) o.dispose(); }); part.own?.forEach((m) => m.dispose()); this.scene.remove(part.group); part.group = null; part.light = part.glow = null; }
  wire(a, b, colour = this.colour) {
    if (!this.pinById.has(a) || !this.pinById.has(b) || a === b || this.wires.length > 80) return null; const A = this.pinById.get(a).at, B = this.pinById.get(b).at, up = new THREE.Vector3(0, 0.55, 0), rope = new Rope(A.clone().add(up), B.clone().add(up), { slack: 1.16, points: 18, radius: 0.06, floor: (x, z) => (Math.abs(x - BB.at.x) < 4.1 && Math.abs(z - BB.at.z) < 2.8 ? BB.top : Math.abs(x - UNO.x) < 3.5 && Math.abs(z - UNO.z) < 2.7 ? 0.95 : 0) }), skin = new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.38, clearcoat: 0.35 }), w = { id: `w${++this.serial}`, name: 'Wire', a, b, colour, rope, skin, amps: 0 };
    w.group = new THREE.Group(); w.group.userData.wire = w; for (const at of [A, B]) { this.mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.5, 14).translate(at.x, at.y + 0.28, at.z), this.m.black, w.group); this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8).translate(at.x, at.y - 0.1, at.z), this.m.gold, w.group); } w.tube = this.mesh(new THREE.BufferGeometry(), skin, w.group); this.scene.add(w.group); this.wires.push(w); for (let i = 0; i < 90; i++) rope.step(1 / 60); rope.still = 0; this.shape(w); this.foley?.relay(true); this.solve(); return w;
  }
  shape(w) { w.curve = new THREE.CatmullRomCurve3(w.rope.now); w.tube.geometry.dispose(); w.tube.geometry = new THREE.TubeGeometry(w.curve, 44, 0.062, 10); }
  removeThing(t) { if (!t) return; if (t.rope) { w_free(t, this.scene); this.wires = this.wires.filter((w) => w !== t); } else if (t.kind) { this.unplug(t); this.parts = this.parts.filter((p) => p !== t); } this.select(null); this.solve(); }
  remove() { if (this.selected && this.selected !== this.board) { this.mark(); this.removeThing(this.selected); } }
  clearAll() { for (const w of [...this.wires]) w_free(w, this.scene); for (const p of this.parts) this.unplug(p); this.wires = []; this.parts = []; this.select(null); this.solve(); }
  sample() { this.clearAll(); this.sketch = ''; this.program = { 13: 'blink', 9: 'fade' }; this.add('resistor', { ohms: 220 }, 5, 'c'); this.add('led', { colour: 'red' }, 8, 'd'); this.add('resistor', { ohms: 330 }, 15, 'c'); this.add('led', { colour: 'blue' }, 18, 'd'); this.wire('uno:13:4', 'bb:a5', 0xd01818); this.wire('uno:9:8', 'bb:a15', 0xe0a010); this.wire('bb:a9', 'bb:-b9', 0x101010); this.wire('bb:a19', 'bb:-b19', 0x101010); this.wire('uno:GND:3', 'bb:-b1', 0x101010); this.select(null); this.running = true; this.solve(); }
  /* ---------------------------------------------------------- the circuit */
  /** What a sketch may touch: the pins of this board, and its messages. */
  io() {
    const pin = (n) => { if (!this.out.has(n)) this.out.set(n, { mode: 0, level: 0 }); return this.out.get(n); }, name = (n) => (n > 13 ? `A${n - 14}` : String(n)), volts = (n) => (this.result && this.root ? this.result.volts[this.root(`uno:${name(n)}`)] ?? 0 : 0), none = () => 0;
    return { constants: { LED_BUILTIN: 13, ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`A${i}`, 14 + i])) }, pinMode: (n, m) => { const p = pin(n); p.mode = m; if (m !== 1) p.level = 0; }, digitalWrite: (n, v) => { const p = pin(n); if (p.mode === 1) p.level = v ? 1 : 0; else p.mode = v ? 2 : 0; }, digitalRead: (n) => { const p = pin(n); return p.mode === 1 ? +(p.level > 0.5) : +(volts(n) > 2.5); },
      analogRead: (n) => Math.max(0, Math.min(1023, Math.round((volts(n < 14 ? n + 14 : n) / 5) * 1023))), analogWrite: (n, v) => { const p = pin(n); p.mode = 1; const k = Math.max(0, Math.min(255, v)) / 255; p.level = [3, 5, 6, 9, 10, 11].includes(n) ? k : k > 0.5 ? 1 : 0; }, tone: (n, f) => { const p = pin(n); p.mode = 1; p.level = f > 0 ? 0.5 : 0; }, pulseIn: none, distance: none, temperature: none, servo: none, serial: (t) => { this.printed = (this.printed + t).slice(-3000); }, lcd: none, oled: none, pixels: none };
  }
  /** Starts the sketch again from the top, if there is one. */
  restart() { this.out.clear(); this.printed = ''; this.code = null; if (this.sketch && this.running) try { this.code = runSketch(this.sketch, this.io()); } catch (e) { this.code = { error: e, advance() {} }; } this.solve(); }
  names() { return this.sketch ? [...this.out.keys()].map((n) => (n > 13 ? `A${n - 14}` : String(n))) : Object.keys(this.program); }
  pinLevel(name) { if (this.sketch) { const p = this.out.get(name[0] === 'A' ? 14 + Number(name.slice(1)) : Number(name)); return this.running && p?.mode === 1 ? p.level : null; } const mode = this.program[name]; if (!this.running || !mode || mode === 'off') return mode ? 0 : null; if (mode === 'high') return 1; if (mode === 'blink') return this.time % 2 < 1 ? 1 : 0; return 0.5 - 0.5 * Math.cos(this.time * 2.2); }
  solve() {
    const root = joinNets(['GND', ...this.pins.map((p) => p.net)], [...this.wires.map((w) => [this.pinById.get(w.a).net, this.pinById.get(w.b).net]), ...this.parts.filter((p) => p.kind === 'button' && p.pressed).map((p) => this.holes(p).map((h) => this.pinById.get(h).net)), ...this.parts.filter((p) => p.kind === 'relay' && p.closed).map((p) => this.holes(p).slice(2).map((h) => this.pinById.get(h).net))]), net = (h) => root(this.pinById.get(h).net), list = []; this.levels = {}; this.root = root;
    if (this.running && !this.trip) { list.push({ id: '5V', type: 'source', volts: 5, ohms: 0.5, pins: [root('uno:5V'), 'GND'] }, { id: '3V3', type: 'source', volts: 3.3, ohms: 1, pins: [root('uno:3V3'), 'GND'] }); for (const n of this.names()) { const v = this.pinLevel(n); this.levels[n] = v; if (this.sketch && this.out.get(n[0] === 'A' ? 14 + Number(n.slice(1)) : Number(n))?.mode === 2) list.push({ id: `pull${n}`, type: 'source', volts: 5, ohms: 30000, pins: [root(`uno:${n}`), 'GND'] }); if (v !== null) list.push({ id: `pin${n}`, type: 'source', volts: v > 0 ? 5 : 0, ohms: 28, duty: v, pins: [root(`uno:${n}`), 'GND'] }); } }
    for (const p of this.parts) { const h = this.holes(p).map(net); if (p.kind === 'resistor') list.push({ id: p.id, type: 'resistor', ohms: p.values.ohms, pins: h }); else if (p.kind === 'led' && !p.burnt) list.push({ id: p.id, type: 'led', drop: LED[p.values.colour]?.[0] ?? 2, pins: h }); else if (p.kind === 'relay') list.push({ id: p.id, type: 'resistor', ohms: 70, pins: h.slice(0, 2) }); else if (p.kind === 'sensor') list.push({ id: p.id, type: 'resistor', ohms: 400 * 10 ** (2 - p.values.light / 50), pins: h }); }
    const out = solveCircuit(list), part = Object.entries(this.levels).filter(([, v]) => v > 0 && v < 1), fade = Math.max(0, ...part.map(([, v]) => v)), faded = new Set(part.map(([n]) => root(`uno:${n}`))); this.result = out;
    // A fading pin switches too fast to see: full current for part of the time.
    for (const p of this.parts) { const h = this.holes(p).map(net); let share = 1; if (faded.size && Math.abs(out.amps[p.id] ?? 0) > 1e-5 && this.reaches(h, faded, root)) share = fade; p.amps = (out.amps[p.id] ?? 0) * share; p.peak = Math.abs(out.amps[p.id] ?? 0); }
    for (const w of this.wires) { const n = net(w.a); w.amps = Math.max(0, ...this.parts.filter((p) => this.holes(p).some((h) => net(h) === n)).map((p) => Math.abs(p.amps ?? 0))); }
    for (const p of this.parts) { if (p.kind === 'led' && p.peak > 0.045 && !p.burnt) { p.burnt = true; this.foley?.spark(); this.say('That LED burned out: too much current. Put a resistor in its path.'); this.solve(); return; } if (p.kind === 'relay') { const now = p.peak > 0.045; if (now !== !!p.closed) { p.closed = now; this.foley?.relay(now); if (p.arm) p.arm.rotation.z = now ? 0 : 0.1; if ((this.nest = (this.nest ?? 0) + 1) < 4) this.solve(); this.nest = 0; } } }
    if ((out.amps['5V'] ?? 0) > 0.9) { this.trip = 3; this.foley?.relay(false); this.say('Short circuit: 5V is joined straight to GND. Power is off for 3 seconds.'); }
    if (this.boardLights?.ON?.emissive) { this.boardLights.ON.emissiveIntensity = this.running && !this.trip ? 4 : 0; this.boardLights.L.emissiveIntensity = (this.levels[13] ?? 0) * 5; }
  }
  /** Whether a part is fed by one of these nets through the other parts. */
  reaches(from, goal, root) { const seen = new Set(from), queue = [...from]; while (queue.length) { const n = queue.pop(); if (n === 'GND') continue; if (goal.has(n)) return true; for (const p of this.parts) { const h = this.holes(p).map((x) => root(this.pinById.get(x).net)); if (h.includes(n)) for (const x of h) if (!seen.has(x)) { seen.add(x); queue.push(x); } } } return false; }
  run(on = !this.running) { this.running = on; this.time = 0; this.trip = 0; for (const p of this.parts) p.burnt = false; this.foley?.relay(on); this.restart(); this.changed(); return this.running; }
  /* ------------------------------------------------------------- pointer */
  nearPin(ray) { let best = null, near = 0.17; for (const p of this.pins) { const d = ray.ray.distanceToPoint(p.at); if (d < near) { near = d; best = p; } } return best; }
  pick(ray) { const hit = ray.intersectObjects(this.scene.children.filter((o) => o.isGroup), true).find((h) => { let o = h.object; while (o && !o.userData.part && !o.userData.wire) o = o.parent; h.thing = o?.userData.part ?? o?.userData.wire; return h.thing; }); return hit?.thing ?? null; }
  hover(ray) { const p = this.wiring ? this.nearPin(ray) : null; this.ring.visible = !!(p || this.from); const at = p ?? this.from; if (at) this.ring.position.copy(at.at).setY(at.at.y + 0.03); return p ? p.label : ''; }
  click(ray) {
    if (this.wiring) { const p = this.nearPin(ray); if (!p) return; if (!this.from) { this.from = p; this.say(`${p.label}. Now click where it goes.`); } else { if (this.from !== p) { this.mark(); this.select(this.wire(this.from.id, p.id)); } this.from = null; } return; }
    const t = this.pick(ray); if (t?.kind === 'button') { t.pressed = !t.pressed; if (t.cap) t.cap.position.y = t.pressed ? -0.07 : 0; this.foley?.relay(t.pressed); this.solve(); } if (t) return this.select(t); const b = ray.intersectObjects(this.scene.children.filter((o) => o.userData.board))[0]; this.select(b && b.point.x < 0 ? this.board : null);
  }
  grab(ray) {
    if (this.wiring) return false; const t = this.pick(ray); if (!t?.kind || t !== this.selected) return false; const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BB.top), at = new THREE.Vector3(), start = [t.col, t.row]; this.mark(); let moved = false;
    return { move: (r) => { if (!r.ray.intersectPlane(plane, at)) return; const col = Math.round((at.x - BB.at.x - BB.x0) / P - KINDS[t.kind].rows.at(-1) / 2) + 1, row = Object.entries(BB.z).sort((a, b) => Math.abs(a[1] + BB.at.z - 0.8 - at.z) - Math.abs(b[1] + BB.at.z - 0.8 - at.z))[0][0], was = [t.col, t.row]; if (col === was[0] && row === was[1]) return; [t.col, t.row] = [col, row]; if (!this.fits(t)) [t.col, t.row] = was; else { moved = true; this.draw(t); this.solve(); } }, end: () => { if (moved) this.foley?.relay(true); else { [t.col, t.row] = start; this.past.pop(); } } };
  }
  step(dt) { if (this.trip) { this.trip = Math.max(0, this.trip - dt); if (!this.trip) this.solve(); } if (this.running) { this.time += dt; if (!this.trip) this.code?.advance(dt); } }
  update(dt) {
    for (const w of this.wires) if (w.rope.step(Math.min(dt, 1 / 30))) this.shape(w);
    if (this.running && !this.trip) { const key = this.names().map((n) => { const v = this.pinLevel(n); return v === null ? `${n}${this.sketch ? this.out.get(n[0] === 'A' ? 14 + Number(n.slice(1)) : Number(n)).mode : ''}` : Math.round(v * 40); }).join(); if (key !== this.key_) { this.key_ = key; this.solve(); } }
    for (const p of this.parts) if (p.kind === 'led' && p.glow) { const k = p.burnt ? 0 : Math.min(1.3, Math.sqrt(Math.max(0, p.amps ?? 0) / 0.014)); p.glow.emissiveIntensity = k * 5; p.light.intensity = k * 7; if (p.burnt) p.glow.color.setHex(0x2a2420); }
    let n = 0; const m = new THREE.Matrix4(); if (this.flow && this.running) for (const w of this.wires) if (w.amps > 1e-4) for (let i = 0; i < 9 && n < 400; i++) { const at = w.curve.getPointAt((i / 9 + this.time * Math.min(0.5, 0.06 + w.amps * 9)) % 1); this.dots.setMatrixAt(n++, m.makeTranslation(at.x, at.y + 0.075, at.z)); } this.dots.count = n; if (n) this.dots.instanceMatrix.needsUpdate = true;
  }
  info() { const t = this.selected; if (t?.kind) { const i = Math.abs(t.amps ?? 0) * 1000; return `${t.name}: ${i < 0.005 ? 'no current' : `${i.toFixed(i < 10 ? 2 : 1)} mA`}${t.burnt ? ', burned out' : ''}`; } return this.running ? `Running. ${((this.result?.amps['5V'] ?? 0) * 1000).toFixed(0)} mA from 5V.` : 'Press Run to power it up.'; }
  fields() {
    const t = this.selected; if (!t) return []; const change = (k) => (v) => { this.mark(); t.values[k] = v; this.draw(t); this.solve(); };
    if (t === this.board && this.sketch) return []; if (t === this.board) return ['13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2'].map((n) => ({ label: `Pin ${n}`, type: 'select', options: ['10', '11', '9', '6', '5', '3'].includes(n) ? PROGRAMS : { off: 'Off', high: 'Always on', blink: 'Blink' }, value: this.program[n] ?? 'off', set: (v) => { this.mark(); if (v === 'off') delete this.program[n]; else this.program[n] = v; this.solve(); } }));
    if (t.kind === 'resistor') return [{ label: 'Resistance', type: 'select', options: Object.fromEntries([100, 150, 220, 330, 470, 1000, 2200, 4700, 10000, 47000, 100000].map((o) => [o, o < 1000 ? `${o} Ω` : `${o / 1000} kΩ`])), value: t.values.ohms, set: (v) => change('ohms')(Number(v)) }]; if (t.kind === 'led') return [{ label: 'Color', type: 'select', options: { red: 'Red', green: 'Green', blue: 'Blue', yellow: 'Yellow', white: 'White' }, value: t.values.colour, set: change('colour') }]; if (t.kind === 'sensor') return [{ label: 'Light on it', type: 'range', min: 0, max: 100, step: 1, value: t.values.light, set: (v) => { t.values.light = v; this.solve(); } }];
    return [];
  }
  state() { return { circuit: { running: this.running, program: { ...this.program }, ...(this.sketch ? { sketch: this.sketch } : {}), parts: this.parts.map(({ kind, values, col, row }) => ({ kind, values, col, row })), wires: this.wires.map(({ a, b, colour }) => ({ a, b, colour })) } }; }
  apply({ circuit: c } = {}) {
    if (!c) return; this.clearAll(); this.sketch = typeof c.sketch === 'string' ? c.sketch.slice(0, 24000) : ''; this.program = {}; for (const [n, v] of Object.entries(c.program ?? {})) if (/^([2-9]|1[0-3])$/.test(n) && Object.hasOwn(PROGRAMS, v)) this.program[n] = v;
    for (const p of (Array.isArray(c.parts) ? c.parts : []).slice(0, 60)) if (Object.hasOwn(KINDS, p?.kind) && Number.isInteger(p.col) && /^[a-j]$/.test(p.row)) { const v = p.values ?? {}, clean = {}; if (v.ohms >= 1 && v.ohms <= 1e7) clean.ohms = Number(v.ohms); if (Object.hasOwn(LED, v.colour)) clean.colour = v.colour; if (v.light >= 0 && v.light <= 100) clean.light = Number(v.light); this.add(p.kind, clean, p.col, p.row); }
    for (const w of (Array.isArray(c.wires) ? c.wires : []).slice(0, 80)) this.wire(String(w?.a), String(w?.b), Number.isInteger(w?.colour) ? w.colour & 0xffffff : undefined); this.running = !!c.running; this.select(null); this.restart();
  }
  dispose() { for (const w of this.wires) w.skin.dispose(); for (const p of this.parts) p.own?.forEach((m) => m.dispose()); this.keep?.forEach((m) => { m.map?.dispose(); m.roughnessMap?.dispose(); m.dispose(); }); this.room?.dispose(); }
}
const w_free = (w, scene) => { w.group.traverse((o) => o.geometry?.dispose()); w.skin.dispose(); scene.remove(w.group); };
