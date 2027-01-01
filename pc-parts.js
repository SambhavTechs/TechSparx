// Computer parts, switches, logic chips and buses: more electronic parts, built from the same pieces as electronics.js.
// The computer parts are drawn at half scale, so a whole PC fits on the bench next to an Arduino.
// What they do (power, heat, seating) is in reality.js. Here is only what they look like and where their plugs are.

import * as THREE from 'three';
import { kit, addKinds } from './electronics.js';
import { GOLD, STEEL, BRASS, COPPER, TIN } from './gloss-materials.js';

const { bit, B, L, C, T, X, rect, round, face, words, at, upright, sockets, pinsUp, chip, smd, lamp, usbA, usbC, ethernet, slab, BOARD_T, live } = kit;
const PI = Math.PI, BLACK = '#15171b', DARK = '#1d2026';
const sized = (list, k) => { for (const p of list) p.g.scale(k, k, k); return list; };

/* ------------------------------------------------------------- shared shapes */

// Fan blades round the up axis: each one is a bent, twisted sheet.
function blades(r, y, tag, color = '#2a2e36', n = 9, hub = 0.3) {
  const out = [C('plastic', BLACK, r * hub, y - 0.3, y + 0.34, 0, 0, 32, tag), C('alu', '#aab1b9', r * hub * 0.72, y + 0.33, y + 0.36, 0, 0, 32, tag)];
  for (let i = 0; i < n; i++) {
    const g = new THREE.BoxGeometry(1, 0.05, 1, 8, 1, 5), p = g.attributes.position, from = r * hub * 0.92, to = r * 0.95;
    for (let k = 0; k < p.count; k++) {
      const u = p.getX(k) + 0.5, v = p.getZ(k), q = from + (to - from) * u, a = (i / n) * PI * 2 + v * (0.62 - u * 0.1) + u * 0.34;
      p.setXYZ(k, Math.cos(a) * q, y + p.getY(k) + v * (0.52 - u * 0.2), Math.sin(a) * q);
    }
    g.computeVertexNormals(); out.push(bit(g, 'plastic', color, tag));
  }
  return out;
}
const frame = (w, r, y, h, color = BLACK) => { const s = rect(w, w, w * 0.06), o = (w / 2) * 0.86; s.holes.push(round(r)); for (const a of [-1, 1]) for (const b of [-1, 1]) s.holes.push(round(0.12, a * o, b * o)); return X('plastic', color, s, y, h, 0.05, '', 28); };
const struts = (r, y) => [0, 1, 2, 3].map((i) => { const p = B('plastic', BLACK, r * 0.95, 0.12, 0.16, r * 0.5, y, 0, 0.03); p.g.rotateY((i * PI) / 2 + 0.4); return p; });
const fins = (n, w, d, y0, y1, color = '#c3c9d0', thick = 0.05) => Array.from({ length: n }, (_, i) => B('alu', color, w, thick, d, 0, y0 + ((y1 - y0) * i) / (n - 1), 0, 0));
const comb = (n, w, h, d, y, color = '#aeb5bd') => Array.from({ length: n }, (_, i) => B('alu', color, (w / n) * 0.46, h, d, -w / 2 + (w / n) * (i + 0.5), y, 0, 0.03));
// A power socket with a real hole for every pin.
function power(cols, rows, x, y, z, turn = 0) {
  const k = 0.44, s = rect(cols * k + 0.16, rows * k + 0.16, 0.05), out = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const px = (i - (cols - 1) / 2) * k, pz = (j - (rows - 1) / 2) * k; s.holes.push(rect(0.3, 0.3, 0.04, px, pz, THREE.Path)); out.push(B('gold', GOLD, 0.11, 0.62, 0.11, px, 0.1, pz, 0.02)); }
  return at([X('plastic', BLACK, s, 0, 0.95, 0.02), B('plastic', BLACK, cols * k + 0.16, 0.12, rows * k + 0.16, 0, 0, 0, 0), B('plastic', DARK, 0.5, 0.7, 0.14, 0, 0.25, (rows * k) / 2 + 0.14, 0.03), ...out], x, y, z, turn);
}
const dipLegs = (n) => Array.from({ length: n }, (_, i) => -(n - 1) * 0.25 + i * 0.5).flatMap((x) => [-1, 1].flatMap((s) => [B('solder', TIN, 0.11, 0.8, 0.045, x, 0, s * 0.75, 0), B('solder', TIN, 0.24, 0.28, 0.045, x, 0.55, s * 0.75, 0), B('solder', TIN, 0.24, 0.045, 0.16, x, 0.8, s * 0.69, 0)]));

/* --------------------------------------------------------------- motherboard */

const MB_Y = 0.3, MB = MB_Y + BOARD_T, CPU = [-2.6, -5.2], DIMM_X = [3.2, 4.25, 5.3, 6.35], DIMM_Z = -4.4, SLOT = [-2.6, 5.5], M2 = [-4.2, 1.9], DIMMS = ['DDR5_A1', 'DDR5_A2', 'DDR5_B1', 'DDR5_B2'];
const MB_HOLES = [[-11.3, -11.3], [0.9, -11.3], [11.3, -11.3], [-11.3, 11.3], [0.9, 11.3], [11.3, 11.3]];
const HEADER = [['GND', { net: 'GND' }], ['3V3', { net: '3V3' }], ['SDA', { bus: 'SDA' }], ['SCL', { bus: 'SCL' }], ['RX', {}], ['5V', { net: '5V' }]];
const MB_FACE = {
  w: 24, d: 24, color: '#11151b', labelGap: 0.5,
  pins: [...DIMM_X.slice(0, 2).flatMap((x) => Array.from({ length: 16 }, (_, i) => ({ name: 'n', p: [x, 0, DIMM_Z - 6 + i * 0.8], quiet: true }))), ...Array.from({ length: 22 }, (_, i) => ({ name: 'n', p: [SLOT[0] - 4 + i * 0.38, 0, SLOT[1]], quiet: true })), ...HEADER.map(([name], i) => ({ name, p: [3 + i * 0.5, 0, 10.9] })), ...Array.from({ length: 10 }, (_, i) => ({ name: 'n', p: [9 + (i % 5) * 0.5, 0, 4 + Math.floor(i / 5) * 0.5], quiet: true }))],
  chips: [{ x: CPU[0], z: CPU[1], w: 5.6, d: 6 }, { x: 5.6, z: 7.1, w: 4.8, d: 4.4 }], holes: MB_HOLES,
  notes: [['TECHSPARX  Z-1', -7.6, 9.9, 0.8], ['LGA CPU', CPU[0], -1.75, 0.36], ...DIMMS.map((n, i) => [n, DIMM_X[i] + 0.52, 3.2, 0.3, -PI / 2]), ['PCIEX16', -9.3, SLOT[1], 0.34], ['M.2', -9.3, M2[1], 0.34], ['ATX 24-PIN', 9.6, -2.5, 0.34, -PI / 2], ['CPU  DRAM  VGA  BOOT', 9.6, 1.3, 0.24], ['CPU FAN', 1.6, -9.9, 0.26]],
};
// Where things can be seated: type, place (in the board's own space), turn about the up axis, and what the label says.
export const SOCKETS = {
  motherboard: [
    { id: 'LGA CPU', type: 'cpu', p: [CPU[0], MB + 0.26, CPU[1]], turn: 0, say: '1.2 V' },
    ...DIMMS.map((id, i) => ({ id, type: 'ram', p: [DIMM_X[i], MB + 0.3, DIMM_Z], turn: PI / 2, say: '1.1 V' })),
    { id: 'PCIe x16', type: 'gpu', p: [SLOT[0], MB + 0.32, SLOT[1]], turn: 0, say: '12 V, 75 W' },
    { id: 'M.2', type: 'nvme', p: [M2[0], MB + 0.3, M2[1]], turn: 0, say: '3.3 V' },
    { id: 'CPU cooler', type: 'cooler', p: [CPU[0], MB + 0.26 + 0.52, CPU[1]], turn: 0, say: 'on the CPU', needs: 'LGA CPU' },
  ],
  mosfet: [{ id: 'Heatsink', type: 'heatsink', p: [0, 1.1, -0.34], turn: 0, say: 'on the metal tab' }],
  regulator: [{ id: 'Heatsink', type: 'heatsink', p: [0, 1.1, -0.34], turn: 0, say: 'on the metal tab' }],
};
export const FITS = { cpu: 'cpu', ram: 'ram', gpu: 'gpu', nvme: 'nvme', cooler: 'cooler', liquid: 'cooler', heatsink: 'heatsink' };      // part -> the type of socket it goes in

function motherboard(v, color) {
  const [cx, cz] = CPU, y = MB, out = [...slab('motherboard', color, MB_Y, MB_HOLES, 0.35, { ...MB_FACE, color }, 0.24), ...MB_HOLES.map(([x, z]) => C('steel', BRASS, 0.34, 0, MB_Y, x, z, 6))];
  // the CPU socket: a field of spring pins, a frame, and the steel plate and lever that hold the CPU down
  const ring = rect(5.3, 5.5, 0.2, cx, cz); ring.holes.push(rect(4.28, 4.28, 0.05, cx, cz, THREE.Path));
  const plate = rect(5.1, 5.2, 0.35, cx, cz); plate.holes.push(rect(3.66, 3.66, 0.25, cx, cz, THREE.Path));
  out.push(X('black', '#22252b', ring, y, 0.5, 0.03), B('black', '#0d0e11', 4.3, 0.1, 4.3, cx, y, cz, 0), X('steel', '#d3d7dc', plate, y + 0.58, 0.1, 0.03, 'ilm'), B('steel', STEEL, 1.5, 0.24, 0.3, cx, y + 0.5, cz - 2.72, 0.05, 'ilm'),
    T('steel', '#dfe3e7', [[cx - 1.6, y + 0.5, cz - 2.95], [cx + 2.95, y + 0.5, cz - 2.95], [cx + 3, y + 0.5, cz - 2.4], [cx + 3, y + 0.5, cz + 2.6], [cx + 3.3, y + 0.56, cz + 3]], 0.075, 'arm', 48, 10));
  for (let i = 0; i < 13; i++) for (let k = 0; k < 13; k++) if (Math.abs(i - 6) > 1 || Math.abs(k - 6) > 1) out.push(B('gold', GOLD, 0.07, 0.1, 0.12, cx - 1.86 + i * 0.31, y + 0.1, cz - 1.86 + k * 0.31, 0));
  // memory slots, with a latch at each end
  DIMM_X.forEach((x, i) => {
    const s = rect(0.66, 13.5, 0.06, x, DIMM_Z); s.holes.push(rect(0.2, 12.9, 0, x, DIMM_Z, THREE.Path));
    out.push(X('black', i % 2 ? '#2b2f37' : '#16181c', s, y, 0.85, 0.02), B('gold', GOLD, 0.03, 0.5, 12.6, x - 0.09, y + 0.15, DIMM_Z, 0), B('gold', GOLD, 0.03, 0.5, 12.6, x + 0.09, y + 0.15, DIMM_Z, 0));
    for (const e of [-1, 1]) out.push(B('plastic', '#c9ced6', 0.56, 1.5, 0.3, x, y + 0.2, DIMM_Z + e * 6.9, 0.07, `d${i}${e < 0 ? 'a' : 'b'}`), B('plastic', '#c9ced6', 0.56, 0.2, 0.55, x, y + 1.55, DIMM_Z + e * 7.02, 0.06, `d${i}${e < 0 ? 'a' : 'b'}`));
  });
  // the armoured graphics slot and a short one
  const slot = rect(9.2, 0.82, 0.08, ...SLOT), key = rect(8.7, 0.2, 0, ...SLOT, THREE.Path); slot.holes.push(key);
  const shell = rect(9.42, 1.02, 0.1, ...SLOT); shell.holes.push(rect(9.16, 0.78, 0.06, ...SLOT, THREE.Path));
  out.push(X('black', '#1a1c21', slot, y, 1.02, 0.02), X('steel', '#d6dade', shell, y, 0.98, 0.03), ...[-1, 1].map((s) => B('gold', GOLD, 8.5, 0.5, 0.03, SLOT[0], y + 0.2, SLOT[1] + s * 0.09, 0)), B('plastic', '#c9ced6', 0.34, 1.3, 0.6, SLOT[0] + 5, y + 0.1, SLOT[1], 0.06, 'pl'));
  const short = rect(2.6, 0.72, 0.08, -6, 8.3); short.holes.push(rect(2.2, 0.2, 0, -6, 8.3, THREE.Path)); out.push(X('black', '#1a1c21', short, y, 0.95, 0.02));
  out.push(B('black', '#1a1c21', 0.55, 0.62, 2.4, M2[0] - 4.1, y, M2[1], 0.04), B('gold', GOLD, 0.05, 0.1, 2, M2[0] - 3.82, y + 0.3, M2[1], 0), C('steel', BRASS, 0.2, y, y + 0.28, M2[0] + 3.95, M2[1], 20), C('steel', STEEL, 0.27, y + 0.42, y + 0.56, M2[0] + 3.95, M2[1], 24));
  // power stages: coils, capacitors and their heatsinks
  out.push(...at([B('alu', '#3a3f48', 1.9, 0.5, 6.6, 0, 0.35, 0, 0.1), ...Array.from({ length: 11 }, (_, i) => B('alu', '#4a505b', 1.8, 1.5, 0.28, 0, 0.8, -3 + i * 0.6, 0.06))], -7.9, y, cz), ...at([B('alu', '#3a3f48', 5.6, 0.5, 1.2, 0, 0.35, 0, 0.1), ...comb(11, 5.4, 1.5, 1.1, 0.8, '#4a505b')], cx - 0.2, y, -10.5));
  for (let i = 0; i < 8; i++) { const z = cz - 2.9 + i * 0.84; out.push(B('ferrite', '#4d535d', 0.66, 0.5, 0.68, -6.35, y, z, 0.06), words('R22', 0.5, 0.26, -6.35, y + 0.506, z, { ink: '#c8ccd2', turn: PI / 2 })); }
  for (const [x, z] of [[1.3, -7.6], [1.3, -6.9], [1.3, -3.6], [1.3, -2.9], [-5.5, -1.1], [-4.8, -1.1], [0.2, -1.1], [8.6, 4.6], [8.6, 5.4], [-10.6, 4], [-10.6, 4.8], [-9.9, 4.4]]) out.push(C('alu', '#d7dbe0', 0.28, y, y + 0.72, x, z, 24), B('black', '#1b1d22', 0.28, 0.01, 0.2, x - 0.1, y + 0.722, z, 0));
  // the cover over the sockets at the back, and the sockets
  out.push(B('plastic', '#1a1d23', 2.5, 3.3, 10.6, -10.35, y, -5.4, 0.3), B('alu', '#8f97a3', 0.5, 0.06, 9.6, -9.75, y + 3.28, -5.4, 0.02), B('glow', '#3ee6ff', 0.12, 0.05, 8.8, -10.5, y + 3.29, -5.4, 0.02, 'px7'));
  for (const [make, z] of [[() => usbA('#1f63c9'), -9.3], [() => usbA('#d22f2f'), -7.6], [ethernet, -5.4], [() => usbA('#16181c'), -3.2], [usbC, -1.6]]) out.push(...at(sized(make(), 0.5), -12.15, y + 0.15, z));
  // the chipset under its plate, its own light, and small things
  out.push(...at([B('alu', '#2e333c', 4.6, 0.42, 4.1, 0, 0.1, 0, 0.16), B('alu', '#9aa2ad', 4.3, 0.05, 0.14, 0, 0.5, -1.2, 0.02), words('TechSparx', 3.4, 0.8, 0, 0.53, 0.3, { ink: '#e8ecef', size: 0.9 }), B('glow', '#3ee6ff', 3.6, 0.05, 0.14, 0, 0.5, 1.5, 0.02, 'px6')], 5.6, y, 7.1));
  out.push(C('steel', '#d5d9de', 0.98, y, y + 0.32, -1, 9, 44), C('black', BLACK, 1.14, y, y + 0.16, -1, 9, 40), ...chip(-10.3, 7.4, 1.5, 1.5, y, 10, { h: 0.2, ends: 10, text: 'AUDIO', size: 0.26 }), ...chip(2.1, 2.2, 1, 1, y, 7, { h: 0.18, ends: 7 }), ...chip(8, 9.2, 1.1, 1.1, y, 8, { h: 0.18, ends: 8 }));
  for (let i = 0; i < 4; i++) out.push(...at([B('black', '#191b20', 1.5, 0.66, 0.9, 0, 0, 0, 0.05), B('plastic', '#2a4e9c', 0.7, 0.3, 0.1, 0.42, 0.2, 0, 0)], 11.25, y, 4.6 + i * 1.05));
  for (let i = 0; i < 46; i++) { const a = i * 2.39996, q = 3.4 + (i % 7) * 0.16; if (i < 18) out.push(...smd(cx + Math.cos(a) * q * 0.9, cz + Math.sin(a) * q, y, i % 3 ? '#2a2c30' : '#b98b5a', a)); else out.push(...smd(-9 + (i % 14) * 0.62, 3.25 + Math.floor((i - 18) / 14) * 0.45, y, i % 2 ? '#2a2c30' : '#b98b5a', i % 3 ? PI / 2 : 0)); }
  out.push(...power(12, 2, 11.1, y, -2.5, PI / 2), ...power(4, 2, -6.9, y, -11.35), ...pinsUp(HEADER.map((_, i) => [3 + i * 0.5, 11.2]), y, ['#111316', '#f08a24', '#2f6fe0', '#2f6fe0', '#2fa35a', '#d92f2f'], 0.7), ...pinsUp([0, 1, 2].map((i) => [1.1 + i * 0.5, -10.6]), y, null, 0.7));
  ['#ff4038', '#ffb020', '#f4f7ff', '#38e070'].forEach((c, i) => out.push(...lamp(8.6 + i * 0.66, 0.7, y, c, `px${i}`)));
  return [...out, ...kit.tact(9.6, 10.9, y, 'cap', '#d7dbe0'), ...lamp(8.4, 10.9, y, '#38e070', 'ON')];
}

/* --------------------------------------------------- what goes on the board */

const heatPlate = () => [X('steel', '#cdd2d8', rect(3.9, 3.9, 0.3), 0.14, 0.16, 0.04), X('steel', '#d5d9de', rect(3.46, 3.46, 0.3), 0.3, 0.22, 0.07)];
function cpu(v, color) {
  const pads = []; for (let i = 0; i < 12; i++) for (let k = 0; k < 12; k++) if (Math.abs(i - 5.5) > 2 || Math.abs(k - 5.5) > 2) pads.push(B('gold', GOLD, 0.22, 0.012, 0.22, -1.87 + i * 0.34, -0.006, -1.87 + k * 0.34, 0));
  return [B('mask', color, 4.2, 0.15, 4.2, 0, 0, 0, 0.02), ...pads, ...heatPlate(), words(`TechSparx C7\n${v.ghz.toFixed(1)} GHz  LGA`, 2.9, 1.3, 0, 0.524, -0.3, { ink: '#5b626c', size: 0.62 }), words('X426B0184', 2.2, 0.3, 0, 0.524, 0.85, { ink: '#7a828d' }), X('gold', GOLD, kit.polygon([[-2.02, 2.02], [-1.7, 2.02], [-2.02, 1.7]]), 0.15, 0.012, 0), ...Array.from({ length: 10 }, (_, i) => smd(-1.5 + (i % 5) * 0.28, i < 5 ? -2.01 : 2.01, 0.15, '#b98b5a', 0, 0.2, 0.09)).flat()];
}
function ram(v, color) {
  const cover = new THREE.Shape(); cover.moveTo(-6.55, 0.55); cover.lineTo(6.55, 0.55); cover.lineTo(6.55, 2.5); cover.lineTo(4.6, 2.5); cover.lineTo(4.1, 2.9); cover.lineTo(-4.1, 2.9); cover.lineTo(-4.6, 2.5); cover.lineTo(-6.55, 2.5); cover.closePath();
  const side = (s) => { const g = new THREE.ExtrudeGeometry(cover, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelOffset: -0.04, bevelSegments: 2 }); g.translate(0, 0, s > 0 ? 0.1 : -0.26); return bit(g, 'alu', color); };
  const out = [B('mask', '#14251d', 13.1, 2.5, 0.14, 0, 0, 0, 0.01), side(1), side(-1), ...Array.from({ length: 48 }, (_, i) => B('gold', GOLD, 0.16, 0.42, 0.16, -6.15 + i * 0.262, 0.02, 0, 0)).filter((_, i) => i !== 25)];
  for (const s of [-1, 1]) { const t = upright([words(`DDR5  ${v.gb} GB`, 4, 0.7, 0, 0, 0, { ink: '#eef2f5', size: 0.8 })], 1.55, 0); if (s < 0) t.forEach((p) => p.g.rotateY(PI)); out.push(...at(t, s * -3.2, 0, s * 0.315), ...[0, 1, 2].map((i) => { const p = B('alu', '#8b939e', 2.2 - i * 0.5, 0.07, 0.03, s * 3.6, 1.2 + i * 0.35, s * 0.31, 0); return p; })); }
  for (let i = 0; i < 8; i++) out.push(B('epoxy', '#f4f7fb', 0.98, 0.34, 0.42, -3.5 + i * 1, 2.86, 0, 0.1, `px${i}`));
  return out;
}
const FAN_GPU = [[-4.1, 4.6], [4.6, 4.6]];
function gpu(v, color) {
  const shroud = rect(18.6, 8.5, 0.9, 0.7, 0); for (const [x] of FAN_GPU) shroud.holes.push(round(3.75, x, 0.05));
  const fanned = FAN_GPU.flatMap(([x], i) => at([...blades(3.65, 0, `f${i}`, '#353a44', 11), ...struts(3.7, -0.75)], x, 2.5, 0.05));
  return [
    B('mask', '#10151b', 19.2, 8.2, 0.16, 0.7, 0.5, 0, 0.02), B('mask', '#10151b', 8.6, 0.6, 0.16, 0, 0, 0, 0), ...Array.from({ length: 32 }, (_, i) => B('gold', GOLD, 0.17, 0.48, 0.18, -4.1 + i * 0.262, 0.03, 0, 0)).filter((_, i) => i !== 6),
    ...Array.from({ length: 44 }, (_, i) => B('alu', '#b9c0c8', 0.06, 7.6, 1.5, -8.2 + i * 0.41, 0.8, 0.95, 0)), ...[2.2, 4.4, 6.6].map((y) => T('copper', COPPER, [[-8.4, y, 0.9], [0, y + 0.1, 0.9], [9.6, y, 0.9]], 0.16, '', 12, 12)),
    ...upright([X('alu', color, rect(19, 8.2, 0.3, 0.7, 0), -0.26, 0.12, 0.04), X('plastic', color, shroud, 1.7, 0.95, 0.12, '', 32), ...fanned, B('alu', '#8f97a3', 0.5, 0.06, 7.2, 0.25, 2.64, 0, 0.02)], 4.65, 0), ...[-1, 1].map((s) => B('plastic', color, 18.4, 0.3, 1.9, 0.7, s > 0 ? 8.55 : 0.55, 1, 0.1)),
    B('epoxy', '#f4f7fb', 7.5, 0.16, 0.5, -1, 8.82, 1.1, 0.06, 'px0'), ...at([words('TechSparx  RX-9', 5.4, 0.7, 0, 0, 0, { ink: '#eef2f5', size: 0.9 })], -1, 8.862, 1.95),
    B('steel', '#d3d7dc', 0.09, 9.4, 3, -9.5, -0.5, 1, 0.02), ...at(sized(kit.hdmi(), 0.9), -9.66, 2.5, 0.7), ...[4.6, 6.4].flatMap((y) => at(sized(kit.hdmi(), 0.9), -9.66, y, 0.7)), ...Array.from({ length: 7 }, (_, i) => B('black', '#0b0c0e', 0.1, 0.9, 0.12, -9.5, 7.3, 0 + i * 0.32, 0)), ...power(4, 2, 7.6, 8.35, 0.6),
  ];
}
const nvme = (v, color) => [B('mask', color, 7.9, 0.14, 2.16, 0, 0, 0, 0.02), ...Array.from({ length: 16 }, (_, i) => B('gold', GOLD, 0.4, 0.15, 0.085, -3.75, -0.004, -0.94 + i * 0.125, 0)), B('black', BLACK, 1.5, 0.22, 1.6, -1.9, 0.14, 0, 0.03), ...[0.3, 2.3].map((x) => B('black', BLACK, 1.7, 0.2, 1.7, x, 0.14, 0, 0.03)), B('print', '#f2f4f5', 5.3, 0.02, 1.5, 0.3, 0.35, 0, 0), words(`NVMe SSD  ${v.tb} TB`, 4.9, 0.7, 0.3, 0.374, -0.25, { ink: '#14171b', size: 0.8 }), words('M.2 2280  PCIe 4.0 x4', 4.6, 0.4, 0.3, 0.374, 0.35, { ink: '#56606c', size: 0.7 }), ...lamp(3.35, 0.7, 0.14, '#38e070', 'L')];
function cooler(v, color) {
  const pipes = [-1.2, -0.4, 0.4, 1.2].flatMap((z) => [-1, 1].map((s) => T('copper', COPPER, [[0, 0.5, z * 0.8], [s * 1.6, 0.55, z * 0.8], [s * 2, 1.2, z * 0.85], [s * 2, 5, z * 0.85], [s * 2, 8.5, z * 0.85]], 0.16, '', 30, 12)));
  return [B('copper', COPPER, 3.3, 0.3, 3.3, 0, 0, 0, 0.05), B('alu', '#aab1b9', 3.5, 0.55, 3.4, 0, 0.3, 0, 0.1), ...pipes, ...fins(26, 5.6, 2.6, 2, 8.1), B('alu', color, 5.7, 0.35, 2.7, 0, 8.2, 0, 0.12), words('TechSparx', 3.6, 0.7, 0, 8.56, 0, { ink: '#dfe4ea', size: 0.9 }), ...at(upright([frame(5.7, 2.66, -0.6, 1.2), ...blades(2.6, 0, 'fan', color), ...struts(2.7, -0.5)]), 0, 5.1, 2), ...[-1, 1].map((s) => T('steel', STEEL, [[s * 2.9, 2.6, 2.4], [s * 2.95, 5, 1.2], [s * 2.9, 7.6, 2.4]], 0.05, '', 18, 7))];
}
// Liquid cooling: pump block on the CPU, turned reservoir, radiator and fan behind the board. Coolant runs round inside clear tubes.
const RES = [-3.6, -9.6], RAD = [2.6, -9.9], LOW = -1.39;
export const COOLANT = [
  [[-0.9, 1.1, -0.9], [-1.2, 2.6, -2.4], [-2.6, 3.6, -6], [-3.6, 5.2, -9.6]],
  [[RES[0] + 1.3, 0.1, RES[1]], [-1.6, 0.1, -9.6], [-0.9, 0.2, -9.7], [-0.2, 0.3, -9.8]],
  [[2.6, 3.4, -9.1], [2.4, 4.4, -6], [1.6, 2.6, -2.6], [0.9, 1.1, -0.9]],
].map((points) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.5));
function liquid(v, color) {
  const tube = (c, r, m, tone, tag) => bit(new THREE.TubeGeometry(c, 40, r, 14, false), m, tone, tag), [rx, rz] = RES, [qx, qz] = RAD, fit = (x, y, z) => at([L('alu', '#d7dbe0', [[0, 0], [0.36, 0], [0.36, 0.14], [0.3, 0.18], [0.3, 0.34], [0.36, 0.38], [0.36, 0.5], [0, 0.5]], 0, 0, 28)], x, y, z);
  return [
    B('copper', COPPER, 3.3, 0.25, 3.3, 0, 0, 0, 0.04), L('black', '#16181d', [[0, 0.25], [1.75, 0.25], [1.75, 0.7], [1.66, 0.8], [0, 0.8]], 0, 0, 48), L('clear', '#eaf6ff', [[0, 0.8], [1.6, 0.8], [1.6, 1.02], [1.5, 1.1], [0, 1.1]], 0, 0, 48), C('glow', color, 1.2, 0.81, 0.9, 0, 0, 40, 'px0'), ...fit(-0.9, 0.9, -0.9), ...fit(0.9, 0.9, -0.9),
    ...COOLANT.flatMap((c) => [tube(c, 0.24, 'clear', '#eaf6ff'), tube(c, 0.17, 'coolant', color)]), ...Array.from({ length: 9 }, (_, i) => kit.ball('glow', '#c9f4ff', 0.2, 0, 0, 0, `q${i}`)),
    // the reservoir: turned caps, clear wall, coolant inside
    ...at([L('alu', '#343a44', [[0, LOW], [1.8, LOW], [1.8, LOW + 0.3], [1.55, LOW + 0.45], [1.55, LOW + 1], [1.45, LOW + 1.1], [0, LOW + 1.1]], 0, 0, 56), L('clear', '#eaf6ff', [[1.34, LOW + 1.1], [1.46, LOW + 1.1], [1.46, 4.6], [1.34, 4.6], [1.34, LOW + 1.1]], 0, 0, 56), L('coolant', color, [[0, LOW + 1.1], [1.33, LOW + 1.1], [1.33, 3.7], [0, 3.7]], 0, 0, 48), L('alu', '#343a44', [[0, 4.6], [1.55, 4.6], [1.55, 5], [1.4, 5.2], [0, 5.2]], 0, 0, 56)], rx, 0, rz),
    // the radiator and its fan
    ...at([B('alu', '#23272f', 6.2, 0.8, 1, 0, LOW, 0, 0.12), B('alu', '#23272f', 6.2, 0.7, 1, 0, 5, 0, 0.12), ...[-1, 1].map((s) => B('alu', '#23272f', 0.3, 6.6, 1, s * 2.95, LOW, 0, 0.05)), ...Array.from({ length: 13 }, (_, i) => B('alu', '#3b414c', 0.12, 5.2, 0.8, -2.7 + i * 0.45, LOW + 0.75, 0, 0)), ...Array.from({ length: 30 }, (_, i) => B('copper', '#4b4440', 5.6, 0.02, 0.7, 0, LOW + 0.9 + i * 0.165, 0, 0))], qx, 0, qz),
    ...at(upright([frame(5.8, 2.7, -0.55, 1.1), ...blades(2.64, 0, 'fan', '#2f343e'), ...struts(2.7, -0.45)]), qx, LOW + 3.3, qz + 1.1),
  ];
}
const heatsink = (v, color) => [B('alu', color, 2.3, 3.2, 0.3, 0, -0.4, -0.16, 0.04), ...Array.from({ length: 8 }, (_, i) => B('alu', color, 0.13, 3.2, 1.5, -1.08 + i * 0.309, -0.4, -1.02, 0.04)), C('steel', STEEL, 0.14, -0.5, -0.4, 0.85, -0.16, 16)];
const case_fan = (v, color) => [
  ...at(upright([frame(5.9, 2.75, -0.63, 1.26, color), ...blades(2.7, 0, 'fan', '#3a404b'), ...struts(2.8, -0.55)]), 0, 2.95, 0), ...[-1, 1].flatMap((s) => [-1, 1].map((t) => at(upright([C('soft', '#22252b', 0.3, -0.66, 0.66, 0, 0, 20)]), s * 2.54, 2.95 + t * 2.54, 0))).flat(),
  T('soft', '#14161a', [[2.9, 0.6, 0], [3.3, 0.35, 0], [3.8, 0.3, 0]], 0.13, '', 16, 9), ...pinsUp([[4.1, -0.5], [4.1, 0], [4.1, 0.5]], 0, ['#f2d600', '#111316', '#2f6fe0'], 0.6),
];
function atx_psu(v, color) {
  const grille = Array.from({ length: 6 }, (_, i) => bit(new THREE.TorusGeometry(0.55 + i * 0.46, 0.045, 7, 56).rotateX(PI / 2).translate(0, 4.34, -0.2), 'steel', '#c9ced5')), front = (list, x, y) => at(upright(list), x, y, 3.55);
  return [
    B('enamel', color, 7.6, 4.2, 7.1, 0, 0, 0, 0.14), X('black', '#0c0d10', (() => { const s = new THREE.Shape(); s.absarc(0, 0.2, 2.95, 0, PI * 2); return s; })(), 4.19, 0.03, 0, '', 40), ...at(blades(2.7, 0, 'fan', '#2b2f37', 11), 0, 4.12, -0.2).map((p) => { p.g.scale(1, 0.28, 1).translate(0, 3.02, 0); return p; }), ...grille, ...[0, 1, 2, 3].map((i) => { const p = B('steel', '#c9ced5', 5.7, 0.05, 0.09, 0, 0, 0, 0); p.g.rotateY((i * PI) / 4).translate(0, 4.32, -0.2); return p; }), C('alu', '#aab1b9', 0.5, 4.33, 4.4, 0, -0.2, 32),
    ...front(power(12, 2, 0, 0, 0), -0.6, 3.1), ...front(power(4, 2, 0, 0, 0), -2.4, 1.7), ...front(power(4, 2, 0, 0, 0), 0, 1.7), ...['24-PIN', 'CPU', 'PCIe'].flatMap((t, i) => front([words(t, 1.6, 0.34, 0, 0.012, 0)], [-0.6, -2.4, 0][i], [3.88, 0.98, 0.98][i])),
    ...[['#f2c500', 1.9, '+12V'], ['#d32f2f', 2.6, '+5V'], ['#16181c', 3.3, 'GND']].flatMap(([c, x, t]) => [...sized(kit.jack(0, 0, 0, c), 0.62).map((p) => { p.g.translate(x, 1.7, 3.55); return p; }), ...front([words(t, 0.66, 0.26, 0, 0.012, 0)], x, 1.15)]), B('black', '#101216', 1.3, 0.8, 0.16, 2.6, 2.7, 3.55, 0.05), B('plastic', '#e23b3b', 0.9, 0.56, 0.3, 2.6, 2.82, 3.6, 0.08, 'flip'),
    ...at([words(`${v.watts} W   80+ GOLD`, 5.4, 0.9, 0, 0, 0, { ink: '#f0d27a', size: 0.8 })].map((p) => { p.g.rotateX(PI / 2).rotateY(PI / 2); return p; }), 3.81, 2.4, 0),
  ];
}
function monitor(v, color) {
  return [
    L('alu', '#c9ced5', [[0, 0], [3, 0], [3, 0.16], [2.9, 0.24], [0, 0.24]], 0, -0.2, 64), B('alu', '#c9ced5', 1.3, 5.4, 0.3, 0, 0.2, -0.75, 0.1), B('plastic', color, 17, 10, 0.6, 0, 2.2, 0, 0.2), B('black', '#08090b', 16.6, 9.6, 0.1, 0, 2.4, 0.28, 0.04), ...at(upright([face('screen', 16, 9, 0, 0, 0, { tag: 'screen' })]), 0, 7.2, 0.336), B('glass', '#dfeaf2', 16.5, 9.5, 0.04, 0, 2.45, 0.35, 0.01), ...at(upright([...lamp(0, 0, 0, '#38e070', 'ON')]), 7.9, 2.36, 0.3), ...at(sized(kit.hdmi(), 1), 3, 0.24, 1.6, PI / 2),
  ];
}

/* ------------------------------------------------ switches, logic and buses */

const dip_switch = (v, color) => [B('plastic', color, 4.15, 0.95, 1.36, 0, 0.5, 0, 0.05), ...dipLegs(8), ...Array.from({ length: 8 }, (_, i) => { const x = -1.75 + i * 0.5; return [B('black', '#0e0f12', 0.27, 0.02, 0.74, x, 1.445, 0.02, 0), B('plastic', '#f5f7f8', 0.21, 0.2, 0.3, x, 1.42, 0.02, 0.03, `t${i}`), words(String(i + 1), 0.3, 0.24, x, 1.455, 0.55, { size: 0.95 })]; }).flat(), words('ON', 0.5, 0.22, -1.72, 1.455, -0.53, { size: 0.95 })];
const rocker = (v, color) => [...[-0.5, 0, 0.5].map((x) => B('solder', TIN, 0.2, 0.55, 0.08, x, 0, 0, 0.01)), B('black', BLACK, 2.3, 0.9, 1.3, 0, 0.45, 0, 0.05), X('black', '#1a1c21', (() => { const s = rect(2.9, 1.9, 0.2); s.holes.push(rect(2.2, 1.24, 0.06, 0, 0, THREE.Path)); return s; })(), 1.3, 0.22, 0.05), bit(new THREE.CylinderGeometry(1.5, 1.5, 1.14, 40, 1, false, PI * 0.5 - 0.78, 1.56).rotateX(PI / 2).rotateZ(PI / 2).scale(1, 0.55, 1).translate(0, 0.9, 0), 'epoxy', color, 'lens'), ...[['I', -0.6], ['O', 0.6]].map(([t, x]) => { const p = words(t, 0.5, 0.5, x, 1.72, 0, { size: 0.95 }); p.tag = 'lens2'; return p; })];
const ic = (n, lines) => [B('black', '#16181c', n * 0.5 + 0.2, 0.62, 1.24, 0, 0.55, 0, 0.04), ...dipLegs(n), C('soft', '#0a0b0d', 0.13, 1.16, 1.174, -n * 0.25 + 0.12, 0, 20), C('print', '#c9ced3', 0.05, 1.165, 1.176, -n * 0.25 + 0.2, 0.42, 14), words(lines, n * 0.5 - 0.5, 0.86, 0.12, 1.176, 0, { ink: '#c4cad0', size: 0.66 })];
const stepper = (v, color) => [
  B('alu', '#c6cbd1', 4.2, 0.75, 4.2, 0, 0, 0, 0.3), B('enamel', color, 4.2, 2, 4.2, 0, 0.75, 0, 0.34), B('alu', '#c6cbd1', 4.2, 0.75, 4.2, 0, 2.75, 0, 0.3), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [C('steel', STEEL, 0.25, 3.5, 3.62, a * 1.62, b * 1.62, 24), C('black', '#0c0d10', 0.13, 3.61, 3.63, a * 1.62, b * 1.62, 6)]), C('alu', '#d8dce1', 1.1, 3.5, 3.68, 0, 0, 44),
  L('steel', '#e2e6ea', [[0, 3.4], [0.25, 3.4], [0.25, 5.3], [0.19, 5.4], [0, 5.4]], 0, 0, 30, 'shaft'), B('steel', '#aab1b9', 0.06, 1.2, 0.34, 0.235, 4.1, 0, 0, 'shaft'), B('print', '#e63946', 0.5, 0.05, 0.1, 0.02, 5.38, 0, 0, 'shaft'), B('plastic', '#f2f4f5', 1, 0.7, 2.3, -2.4, 0.1, 0, 0.05), ...sockets([-0.75, -0.25, 0.25, 0.75].map((z) => [-2.6, z]), 0.3, 0.7, 0.24), ...upright([words('STEPPER', 2.6, 0.6, 0, 0, 0, { size: 0.9 })], 1.75, 2.106),
];
const RAINBOW = ['#7a4a1f', '#d62828', '#f77f00', '#f2d600', '#2a9d3f', '#2563eb', '#8b5cf6', '#8d99ae'];
const lane = (i) => -1.75 + i * 0.5, arch = (len, t) => [(t - 0.5) * (len - 0.5), 0.85 + Math.sin(t * PI) * (0.5 + len * 0.1), 0];
export const ribbonSpot = (len, i, t) => { const [x, y] = arch(len, t); return [x, y + 0.1, lane(i) * (0.55 + 0.45 * Math.abs(t * 2 - 1))]; };
const ribbon = (v, color) => [...[-1, 1].flatMap((s) => [...sockets(Array.from({ length: 8 }, (_, i) => [s * v.span / 2, lane(i)]), 0.1, 0.8), B('plastic', color, 0.56, 0.16, 4.3, s * v.span / 2 - s * 0.55, 0.12, 0, 0.04), B('plastic', color, 0.4, 0.7, 4.3, s * (v.span / 2 - 0.55), 0.12, 0, 0.06)]), ...RAINBOW.map((c, i) => T('plastic', c, Array.from({ length: 9 }, (_, k) => { const p = ribbonSpot(v.span - 0.6, i, k / 8); p[1] -= 0.1; return p; }), 0.115, '', 32, 9))];
const copper_trace = (v, color) => [B('mask', '#0d3b2a', v.span + 0.9, 0.16, 0.95, 0, 0, 0, 0.06), B('copper', color, v.span, 0.2, 0.42, 0, 0.16, 0, 0.07, 'L'), ...[-1, 1].flatMap((s) => [L('gold', GOLD, [[0.13, 0.16], [0.36, 0.16], [0.36, 0.4], [0.3, 0.44], [0.13, 0.44], [0.13, 0.16]], s * v.span / 2, 0, 32)])];

/* ------------------------------------------------------------- plugs and pins */

// A moulded plug carries several wires at once. The first one is where the cable is drawn; the rest share its place.
const plug = (name, type, lanes, p, more = {}) => lanes.map(([lane_, net], i) => ({ name, p, s: 1, plug: type, lane: lane_, net, ...more, ...(i ? { hidden: true } : {}) }));
const ATX24 = [['+12V', '12V'], ['5V', '5V'], ['3V3', '3V3'], ['GND', 'GND']];
const gate14 = (names) => () => names.map((name, i) => ({ name, p: [i < 7 ? -1.5 + i * 0.5 : 1.5 - (i - 7) * 0.5, 0, i < 7 ? 0.75 : -0.75] }));
const TWO_IN = ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'], ONE_IN = ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'];
export const GATES = { logic_and: [TWO_IN, (a, b) => a && b], logic_or: [TWO_IN, (a, b) => a || b], logic_xor: [TWO_IN, (a, b) => a !== b], logic_not: [ONE_IN, (a) => !a] };
export const CABLES = { ATX24: [5.3, 1.1], EPS8: [1.9, 1.1], PCIE8: [1.9, 1.1], HDMI: [0.9, 0.5] };       // how big the moulded plug of each cable is

addKinds({
  list: {
    motherboard: ['Motherboard', '#11151b', 'The heart of a computer. Drag a CPU, memory, a graphics card and an SSD near their sockets and let go. Wire it to a PC Power Supply, then press Run.', [live('on', 'Switched on (1)', 0, 1, 1, 1, ''), live('lever', 'CPU lever locked (1)', 0, 1, 1, 1, '')]],
    atx_psu: ['PC Power Supply', '#23272f', 'Gives 12, 5 and 3.3 volts through thick cables, and switches itself off when it is overloaded. Click its red switch while the circuit runs.', [live('on', 'Switched on (1)', 0, 1, 1, 1, ''), setting_('watts', 'Most power', 300, 1200, 50, 750, 'W')]],
    cpu: ['CPU', '#17613f', 'The processor. Let go of it near the CPU socket and the lever locks it in. It needs a cooler! Drag it sideways while the circuit runs to change how hard it works.', [setting_('ghz', 'Speed', 2, 6, 0.1, 4.8, 'GHz'), live('load', 'How hard it works', 0, 100, 1, 60, '%')]],
    ram: ['DDR5 Memory', '#23272f', 'Clicks into a memory slot. Two or four sticks make the memory faster.', [setting_('gb', 'Size', 8, 64, 8, 16, 'GB')]],
    gpu: ['Graphics Card', '#1b1e24', 'Goes in the long steel slot. Plug in its 8-pin power cable and wire its HDMI socket to a monitor.', [live('load', 'How hard it works', 0, 100, 1, 50, '%')]],
    nvme: ['NVMe SSD', '#10151b', 'Fast storage for the M.2 socket. It saves what an Arduino or ESP32 prints, if you join the TX pin of the board to RX on the motherboard.', [setting_('tb', 'Size', 1, 8, 1, 2, 'TB')]],
    cooler: ['CPU Cooler', '#2b2f38', 'Copper pipes, aluminium fins and a fan. Let go of it above a seated CPU. Its fan plugs in by itself.', []],
    liquid: ['Liquid Cooling Loop', '#19b5ff', 'A pump on the CPU, a reservoir, a radiator and clear tubes with coolant. Cools better than air.', [], true],
    heatsink: ['Finned Heatsink', '#aeb5bd', 'Clips on the metal tab of a MOSFET or a voltage regulator and keeps it cool.', []],
    case_fan: ['PWM Cooling Fan', '#1b1e24', 'Runs on 12 volts and cools what is near it. A signal on its PWM pin sets the speed; with nothing joined it runs flat out.', []],
    monitor: ['Monitor', '#1b1e24', 'Wire it to the HDMI socket of a graphics card to see how the computer is doing. It has its own power.', []],
    dip_switch: ['DIP Switch, 8 Way', '#d62839', 'Eight tiny switches in a row, for addresses and settings. Click one while the circuit runs.', [live('bits', 'As a number (0 to 255)', 0, 255, 1, 0, '')]],
    rocker: ['Lit Rocker Switch', '#ff3b30', 'A power switch that glows when it is on. Join its third leg to GND for the light.', [live('on', 'Closed (1) or open (0)', 0, 1, 1, 0, '')], true],
    logic_and: ['Logic Chip, AND', '#16181c', 'Four AND gates. An output is on when both of its inputs are on. Give it 5 volts on VCC.', []],
    logic_or: ['Logic Chip, OR', '#16181c', 'Four OR gates. An output is on when at least one of its inputs is on.', []],
    logic_xor: ['Logic Chip, XOR', '#16181c', 'Four XOR gates. An output is on when its inputs are different.', []],
    logic_not: ['Logic Chip, NOT', '#16181c', 'Six inverters. An output is the opposite of its input.', []],
    timer555: ['555 Timer', '#16181c', 'The classic timer chip. With two resistors and a capacitor it blinks by itself.', []],
    stepper: ['Stepper Motor', '#1b1e24', 'Turns in exact steps as you switch its two coils in order. Put a gear on its shaft.', []],
    ribbon: ['Ribbon Cable, 8 Wires', '#2b303a', 'Eight wires side by side, for carrying a whole bus at once.', [setting_('span', 'Length', 4, 16, 1, 8)]],
    copper_trace: ['Copper Trace', '#c8703f', 'A raised copper track between two gold pads. It lights up with the current, and glows hot in a short circuit.', [setting_('span', 'Length', 2, 16, 0.5, 6)], true],
  },
  builds: {
    motherboard, cpu, ram, gpu, nvme, cooler, liquid, heatsink, case_fan, atx_psu, monitor, dip_switch, rocker, stepper, ribbon, copper_trace,
    logic_and: () => ic(7, '74HC08\nAND'), logic_or: () => ic(7, '74HC32\nOR'), logic_xor: () => ic(7, '74HC86\nXOR'), logic_not: () => ic(7, '74HC04\nNOT'), timer555: () => ic(4, 'NE555'),
  },
  terminals: {
    motherboard: () => [...plug('ATX 24-pin', 'ATX24', ATX24, [11.1, MB + 1, -2.5], { turn: 1 }), ...plug('CPU 8-pin', 'EPS8', [['+12V', 'cpu12'], ['GND', 'GND']], [-6.9, MB + 1, -11.35]), ...HEADER.map(([name, more], i) => ({ name, p: [3 + i * 0.5, MB + 1.2, 11.2], s: 1, male: true, ...more })), ...[['FAN +12V', { net: '12V' }], ['FAN GND', { net: 'GND' }], ['FAN PWM', {}]].map(([name, more], i) => ({ name, p: [1.1 + i * 0.5, MB + 1.2, -10.6], s: 1, male: true, ...more }))],
    atx_psu: () => [...plug('ATX 24-pin', 'ATX24', ATX24, [-0.6, 3.1, 4.5], { out: 1 }), ...plug('CPU 8-pin', 'EPS8', [['+12V', '12V'], ['GND', 'GND']], [-2.4, 1.7, 4.5], { out: 1 }), ...plug('PCIe 8-pin', 'PCIE8', [['+12V', '12V'], ['GND', 'GND']], [0, 1.7, 4.5], { out: 1 }), { name: '+12V', p: [1.9, 1.7, 3.9], s: 1, out: 1, net: '12V' }, { name: '+5V', p: [2.6, 1.7, 3.9], s: 1, out: 1, net: '5V' }, { name: 'GND', p: [3.3, 1.7, 3.9], s: 1, out: 1, net: 'GND' }],
    gpu: () => [...plug('PCIe 8-pin', 'PCIE8', [['+12V', '12V'], ['GND', 'GND']], [7.6, 9.3, 0.6]), { name: 'HDMI', p: [-9.7, 2.8, 0.7], s: 1, plug: 'HDMI', lane: 'HDMI', dir: [-1, 0, 0] }],
    monitor: () => [{ name: 'HDMI', p: [3, 0.55, 1.7], s: 1, out: 1, plug: 'HDMI', lane: 'HDMI' }],
    cpu: () => [], ram: () => [], nvme: () => [], cooler: () => [], liquid: () => [], heatsink: () => [],
    case_fan: () => ['+12V', 'GND', 'PWM'].map((name, i) => ({ name, p: [4.1, 1.05, -0.5 + i * 0.5], s: 1, male: true })),
    dip_switch: () => Array.from({ length: 16 }, (_, k) => { const i = k % 8; return { name: `${i + 1}${k < 8 ? 'A' : 'B'}`, p: [-1.75 + i * 0.5, 0, k < 8 ? 0.75 : -0.75] }; }),
    rocker: () => ['IN', 'OUT', 'GND (light)'].map((name, i) => ({ name, p: [-0.5 + i * 0.5, 0, 0] })),
    ...Object.fromEntries(Object.entries(GATES).map(([k, [names]]) => [k, gate14(names)])),
    timer555: () => ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THRES', 'DISCH', 'VCC'].map((name, i) => ({ name, p: [i < 4 ? -0.75 + i * 0.5 : 0.75 - (i - 4) * 0.5, 0, i < 4 ? 0.75 : -0.75] })),
    stepper: () => ['A+', 'A-', 'B+', 'B-'].map((name, i) => ({ name, p: [-2.6, 1, -0.75 + i * 0.5], s: 1 })),
    ribbon: (v) => Array.from({ length: 16 }, (_, k) => ({ name: `${k < 8 ? 'A' : 'B'}${(k % 8) + 1}`, p: [(k < 8 ? -1 : 1) * v.span / 2, 0.9, lane(k % 8)], s: 1 })),
    copper_trace: (v) => [-1, 1].map((s) => ({ name: s < 0 ? 'A' : 'B', p: [s * v.span / 2, 0.44, 0], s: 1 })),
  },
  rig: {
    motherboard: { ilm: [CPU[0], MB + 0.6, CPU[1] - 2.75], arm: [CPU[0], MB + 0.5, CPU[1] - 2.95], pl: [SLOT[0] + 5, MB + 0.1, SLOT[1]], ...Object.fromEntries(DIMM_X.flatMap((x, i) => [[`d${i}a`, [x, MB + 0.3, DIMM_Z - 6.9]], [`d${i}b`, [x, MB + 0.3, DIMM_Z + 6.9]]])) },
    gpu: Object.fromEntries(FAN_GPU.map(([x], i) => [`f${i}`, [x, 4.6, 2.5]])), cooler: { fan: [0, 5.1, 2] }, liquid: { fan: [RAD[0], LOW + 3.3, RAD[1] + 1.1] }, case_fan: { fan: [0, 2.95, 0] }, atx_psu: { fan: [0, 4.1, -0.2], flip: [2.6, 3.1, 3.6] }, rocker: { lens: [0, 0.9, 0], lens2: [0, 0.9, 0] },
  },
  screens: { monitor: [1024, 576] },
  faces: { motherboard: MB_FACE },
});
function setting_(...a) { return kit.setting(...a); }
