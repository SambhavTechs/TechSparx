// Electronic parts: battery, resistor, LED, bulb, switch, button, potentiometer,
// light sensor, diode, breadboard, Arduino board and more. Each part is a glossy
// model plus a list of terminals (the legs and pins that wires connect to).
// The circuit simulator lives in circuit.js.

import * as THREE from 'three';
import { standardize, box } from './geometry.js';
import { PARTS, setting, spun } from './machine.js';

const METAL = '#cfd4da';
const GOLD = '#d9b24c';
const PITCH = 0.5;                                   // distance between breadboard holes
const BAND_COLORS = ['#141414', '#7a4a1f', '#d62828', '#f77f00', '#f2d600', '#2a9d3f', '#2563eb', '#8b5cf6', '#8d99ae', '#ffffff'];

/* ------------------------------------------------------------ helpers */

// Joins finished pieces into one shape (no cutting, so it is fast).
function merge(list) {
  const total = list.reduce((n, g) => n + g.attributes.position.count, 0);
  const out = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), color: new Float32Array(total * 3) };
  let at = 0;
  for (const g of list) {
    for (const name of Object.keys(out)) out[name].set(g.attributes[name].array, at * 3);
    at += g.attributes.position.count;
  }
  const geometry = new THREE.BufferGeometry();
  for (const name of Object.keys(out)) geometry.setAttribute(name, new THREE.BufferAttribute(out[name], 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const paint = (geometry, color) => standardize(geometry, color);
const block = (w, h, d, x, y, z, color) => paint(box(w, h, d, x, y, z), color);
const rod = (r, y0, y1, x, z, color, sides = 16) => paint(new THREE.CylinderGeometry(r, r, y1 - y0, sides).translate(x, (y0 + y1) / 2, z), color);
const lathe = (profile, color, segments = 36) => paint(spun(profile, segments), color);
const along = (g) => g.rotateZ(Math.PI / 2);          // turns an upright cylinder to lie along X

const leg = (x, z, top, color = METAL) => rod(0.04, 0, top, x, z, color, 8);

function ohmBands(ohms) {
  let value = Math.max(1, Math.round(ohms)), power = 0;
  while (value >= 100) { value = Math.round(value / 10); power++; }
  if (value < 10) { value *= 10; power--; }
  return [Math.floor(value / 10), value % 10, Math.max(0, Math.min(9, power))];
}

export const prettyOhms = (ohms) => (ohms >= 1000 ? `${+(ohms / 1000).toFixed(2)} kΩ` : `${ohms} Ω`);

const row = (n, start, step) => Array.from({ length: n }, (_, i) => start + i * step);

/* ---------------------------------------------------------- breadboard */

const BB_COLUMNS = 17;
const BB_GROUP_Z = [row(5, -2.75, PITCH), row(5, 0.75, PITCH)];
const BB_RAIL_Z = [-4.25, -3.75, 3.75, 4.25];
const BB_TOP = 0.5;

function breadboardHoles() {
  const holes = [];
  const x0 = -(BB_COLUMNS - 1) * PITCH / 2;
  for (let c = 0; c < BB_COLUMNS; c++) {
    BB_GROUP_Z.forEach((zs, g) => zs.forEach((z, r) => {
      holes.push({ name: `${'abcdefghij'[g * 5 + r]}${c + 1}`, p: [x0 + c * PITCH, BB_TOP, z], net: `col${c}g${g}` });
    }));
    BB_RAIL_Z.forEach((z, r) => holes.push({ name: `${['+', '−', '−', '+'][r]} rail ${c + 1}`, p: [x0 + c * PITCH, BB_TOP, z], net: `rail${r}` }));
  }
  return holes;
}

// Flat dark squares that look like holes in the top face.
function holeMarks(holes) {
  const position = [], normal = [], color = [];
  const s = 0.11;
  for (const { p } of holes) {
    const y = p[1] + 0.004;
    const quad = [[-s, -s], [s, -s], [s, s], [-s, -s], [s, s], [-s, s]];
    for (const [dx, dz] of quad) { position.push(p[0] + dx, y, p[2] + dz); normal.push(0, 1, 0); color.push(0.07, 0.08, 0.1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/* ------------------------------------------------------------ arduino */

const TOP_PINS = ['GND', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'];
const POWER_PINS = ['3V3', '5V', 'GND', 'GND'];
const BOARD_W = 9.6, BOARD_D = 7.2, BOARD_T = 0.16;

function arduinoTerminals() {
  const top = BOARD_T + 0.5;
  return [
    ...TOP_PINS.map((name, i) => ({ name, p: [-3.3 + i * 0.55, top, -BOARD_D / 2 + 0.45] })),
    ...POWER_PINS.map((name, i) => ({ name, p: [-1.9 + i * 0.55, top, BOARD_D / 2 - 0.45] })),
  ];
}

/* -------------------------------------------------------------- parts */

const TERMINALS = {
  battery: () => [{ name: '+', p: [1.55, 1.5, 0] }, { name: '−', p: [-1.55, 1.5, 0] }],
  resistor: (v) => [{ name: 'A', p: [-v.span / 2, 0, 0] }, { name: 'B', p: [v.span / 2, 0, 0] }],
  led: () => [{ name: 'anode (long leg, +)', p: [-0.25, 0, 0] }, { name: 'cathode (short leg, −)', p: [0.25, 0, 0] }],
  diode: () => [{ name: 'anode', p: [-0.5, 0, 0] }, { name: 'cathode (stripe)', p: [0.5, 0, 0] }],
  bulb: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  switch: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  button: () => [{ name: 'A', p: [-0.5, 0, 0] }, { name: 'B', p: [0.5, 0, 0] }],
  pot: () => [{ name: 'end A', p: [-0.5, 0, 0] }, { name: 'wiper', p: [0, 0, 0] }, { name: 'end B', p: [0.5, 0, 0] }],
  ldr: () => [{ name: 'A', p: [-0.25, 0, 0] }, { name: 'B', p: [0.25, 0, 0] }],
  motor: (v) => [{ name: 'A', p: [-0.7 * v.size - 0.1, 0, -0.25 * v.size] }, { name: 'B', p: [-0.7 * v.size - 0.1, 0, 0.25 * v.size] }],
  breadboard: () => breadboardHoles(),
  arduino: () => arduinoTerminals(),
};

// Where a glowing part shines from, in the part's own space.
const GLOWS = {
  led: () => [{ p: [0, 1.25, 0], size: 1.6 }],
  bulb: () => [{ p: [0, 1.5, 0], size: 3.2 }],
  arduino: () => [{ p: [-2.75, BOARD_T + 0.1, 0.9], size: 0.6, pin: 13 }, { p: [-2.75, BOARD_T + 0.1, 1.4], size: 0.5, always: true, color: '#3dff7a' }],
};

export const terminalsOf = (part) => {
  const make = TERMINALS[part?.kind];
  return make ? make({ ...defaultsOf(part.kind), ...part.values }) : null;
};
export const glowsOf = (part) => GLOWS[part?.kind]?.() ?? null;

function defaultsOf(kind) {
  return Object.fromEntries(PARTS[kind].settings.map((s) => [s.key, s.value]));
}

const ELECTRONICS = {
  battery: {
    name: 'Battery', color: '#e63946', tip: 'A battery pack. The long post is + and the short is −. Set its voltage.',
    settings: [setting('volts', 'Voltage', 1.5, 24, 0.5, 9, 'V')],
    make(v, color) {
      return merge([
        block(4, 1.2, 1.7, 0, 0.6, 0, '#2b2f3a'),
        block(4.02, 0.5, 1.72, 0, 0.6, 0, color),
        block(0.25, 1.22, 1.74, -1.1, 0.6, 0, '#111318'),
        rod(0.2, 1.2, 1.5, 1.55, 0, GOLD, 18), rod(0.12, 1.2, 1.5, -1.55, 0, METAL, 18),
        block(0.5, 0.06, 0.16, 1.55, 1.52, 0, '#ffffff'), block(0.3, 0.06, 0.1, -1.55, 1.52, 0, '#ffffff'),
      ]);
    },
  },

  resistor: {
    name: 'Resistor', color: '#e0c48f', tip: 'Limits the current. The color bands show its value.',
    settings: [setting('ohms', 'Resistance', 10, 10000, 10, 220, 'Ω'), setting('span', 'Leg spacing', 1, 4, 0.5, 2)],
    make(v, color) {
      const half = v.span / 2;
      const length = Math.min(1.3, v.span - 0.4);
      const [a, b, m] = ohmBands(v.ohms);
      const bands = [BAND_COLORS[a], BAND_COLORS[b], BAND_COLORS[m], GOLD].map((c, i) => {
        const x = -length * 0.32 + i * (i === 3 ? length * 0.22 : length * 0.2);
        return paint(along(new THREE.CylinderGeometry(0.235, 0.235, 0.08, 32)).translate(x, 0.6, 0), c);
      });
      return merge([
        leg(-half, 0, 0.6), leg(half, 0, 0.6),
        paint(along(new THREE.CylinderGeometry(0.2, 0.2, length, 36)).translate(0, 0.6, 0), color),
        paint(along(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 36)).translate(-length / 2, 0.6, 0), color),
        paint(along(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 36)).translate(length / 2, 0.6, 0), color),
        ...bands,
        paint(along(new THREE.CylinderGeometry(0.04, 0.04, half - length / 2 + 0.05, 12)).translate(-(half + length / 2) / 2, 0.6, 0), METAL),
        paint(along(new THREE.CylinderGeometry(0.04, 0.04, half - length / 2 + 0.05, 12)).translate((half + length / 2) / 2, 0.6, 0), METAL),
      ]);
    },
  },

  led: {
    name: 'LED', color: '#ff3047', tip: 'A light that glows when current flows the right way. Always use a resistor with it!',
    settings: [],
    tinted: true,
    make(v, color) {
      return merge([
        leg(-0.25, 0, 0.8), leg(0.25, 0, 0.8),
        lathe([[0, 0.78], [0.6, 0.78], [0.6, 0.88], [0.5, 0.88], [0.5, 1.2], [0.46, 1.45], [0.34, 1.68], [0.16, 1.82], [0, 1.85]], color, 40),
        paint(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6).translate(-0.12, 1.1, 0), '#f1f3f5'),
      ]);
    },
  },

  diode: {
    name: 'Diode', color: '#23272f', tip: 'Lets current go one way only (the stripe side is the exit).',
    settings: [],
    make(v, color) {
      return merge([
        leg(-0.5, 0, 0.45), leg(0.5, 0, 0.45),
        paint(along(new THREE.CylinderGeometry(0.2, 0.2, 0.9, 32)).translate(0, 0.45, 0), color),
        paint(along(new THREE.CylinderGeometry(0.205, 0.205, 0.12, 32)).translate(0.28, 0.45, 0), '#d8dde3'),
        paint(along(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 12)).translate(-0.55, 0.45, 0), METAL),
        paint(along(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 12)).translate(0.55, 0.45, 0), METAL),
      ]);
    },
  },

  bulb: {
    name: 'Light Bulb', color: '#fff3c4', tip: 'A small lamp. It glows warm when enough current flows.',
    settings: [],
    make(v, color) {
      const glass = [[0, 0.72], [0.5, 0.74], [0.52, 1.1], [0.72, 1.45], [0.78, 1.85], [0.6, 2.35], [0.3, 2.62], [0, 2.7]];
      return merge([
        leg(-0.5, 0, 0.3), leg(0.5, 0, 0.3),
        lathe([[0, 0.28], [0.46, 0.28], [0.46, 0.72], [0, 0.72]], '#b9bec6', 32),
        ...[0.38, 0.5, 0.62].map((y) => lathe([[0, y - 0.04], [0.5, y - 0.04], [0.5, y + 0.04], [0, y + 0.04]], GOLD, 32)),
        lathe(glass, color, 44),
        paint(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 6).translate(0, 1.35, 0), '#ffd166'),
        paint(new THREE.TorusGeometry(0.17, 0.014, 6, 18, Math.PI * 1.5).translate(0, 1.85, 0), '#ffd166'),
      ]);
    },
  },

  switch: {
    name: 'Switch', color: '#2b2f3a', tip: 'Opens or closes the circuit. Click it while the circuit runs.',
    settings: [setting('on', 'Closed (1) or open (0)', 0, 1, 1, 0, '')],
    make(v, color) {
      const tilt = v.on ? 0.55 : -0.55;
      const lever = block(0.2, 0.9, 0.2, 0, 0.45, 0, '#e5e7eb').translate(0, -0.1, 0);
      lever.rotateZ(-tilt).translate(0, 0.95, 0);
      return merge([
        leg(-0.5, 0, 0.3), leg(0.5, 0, 0.3),
        block(1.7, 0.6, 0.9, 0, 0.6, 0, color),
        block(1.5, 0.12, 0.7, 0, 0.94, 0, v.on ? '#2ecc71' : '#e74c3c'),
        lever,
        paint(new THREE.SphereGeometry(0.17, 28, 18).translate(Math.sin(tilt) * 0.85, 0.95 + Math.cos(tilt) * 0.85, 0), v.on ? '#2ecc71' : '#e5e7eb'),
      ]);
    },
  },

  button: {
    name: 'Push Button', color: '#2563eb', tip: 'Connects the circuit only while you hold it down. Press it while the circuit runs.',
    settings: [],
    tinted: true,
    make(v, color) {
      return merge([
        leg(-0.5, -0.3, 0.3), leg(-0.5, 0.3, 0.3), leg(0.5, -0.3, 0.3), leg(0.5, 0.3, 0.3),
        block(1.2, 0.5, 1.2, 0, 0.55, 0, '#23272f'),
        rod(0.34, 0.8, 1.1, 0, 0, color, 28),
        paint(new THREE.SphereGeometry(0.34, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.1, 0), color),
      ]);
    },
  },

  pot: {
    name: 'Potentiometer', color: '#38bdf8', tip: 'A turning knob that changes resistance. Great for dimming a light.',
    settings: [setting('turn', 'Knob position', 0, 100, 1, 50, '%'), setting('ohms', 'Total resistance', 1000, 50000, 1000, 10000, 'Ω')],
    make(v, color) {
      const angle = (-135 + v.turn * 2.7) * Math.PI / 180;
      const mark = block(0.07, 0.04, 0.4, 0, 1.18, -0.25, '#ffffff').rotateY(angle);
      return merge([
        leg(-0.5, 0, 0.35), leg(0, 0, 0.35), leg(0.5, 0, 0.35),
        lathe([[0, 0.3], [0.8, 0.3], [0.8, 0.7], [0, 0.7]], color, 40),
        lathe([[0, 0.7], [0.5, 0.7], [0.45, 1.15], [0, 1.15]], '#23272f', 36),
        mark,
      ]);
    },
  },

  ldr: {
    name: 'Light Sensor', color: '#c9a66b', tip: 'Its resistance drops in bright light. Use it to make a night light.',
    settings: [setting('light', 'Light level', 0, 100, 1, 60, '%')],
    make(v, color) {
      const stripes = [-0.2, -0.07, 0.07, 0.2].map((z) => block(0.62, 0.012, 0.045, 0, 0.6, z, '#6b3f1d'));
      return merge([
        leg(-0.25, 0, 0.5), leg(0.25, 0, 0.5),
        lathe([[0, 0.5], [0.5, 0.5], [0.5, 0.62], [0, 0.62]], color, 32),
        ...stripes,
      ]);
    },
  },

  breadboard: {
    name: 'Breadboard', color: '#f1f3f5', tip: 'Plug parts in. Holes in the same column are joined, so no wires are needed.',
    settings: [],
    make(v, color) {
      const width = (BB_COLUMNS - 1) * PITCH + 1.4;
      const holes = breadboardHoles();
      const stripe = (z, c) => block(width - 0.6, 0.012, 0.05, 0, BB_TOP + 0.004, z, c);
      return merge([
        block(width, BB_TOP, 10.4, 0, BB_TOP / 2, 0, color),
        block(width - 0.6, 0.02, 1.2, 0, BB_TOP + 0.002, 0, '#dde1e6'),
        stripe(-4.55, '#e63946'), stripe(-3.45, '#1d4ed8'), stripe(3.45, '#1d4ed8'), stripe(4.55, '#e63946'),
        holeMarks(holes),
      ]);
    },
  },

  arduino: {
    name: 'Arduino Board', color: '#0e7490', tip: 'A tiny computer you program with blocks. Wire its pins to LEDs, buttons and more.',
    settings: [],
    make(v, color) {
      const pins = arduinoTerminals().map((t) => block(0.16, 0.5, 0.16, t.p[0], BOARD_T + 0.25, t.p[2], '#d8dde3'));
      const header = (n, x, z) => block(n * 0.55, 0.5, 0.3, x, BOARD_T + 0.25, z, '#1b1e24');
      return merge([
        block(BOARD_W, BOARD_T, BOARD_D, 0, BOARD_T / 2, 0, color),
        header(13, 0, -BOARD_D / 2 + 0.45), header(4, -1.075, BOARD_D / 2 - 0.45),
        ...pins,
        block(1.5, 0.9, 1.4, -BOARD_W / 2 + 0.4, BOARD_T + 0.45, -1.7, '#c3c9d1'),
        block(1.7, 0.9, 1.3, -BOARD_W / 2 + 0.5, BOARD_T + 0.45, 2.1, '#14161a'),
        block(2.3, 0.25, 0.7, 1.4, BOARD_T + 0.12, 0.4, '#14161a'),
        block(1.2, 0.2, 1.2, 2.9, BOARD_T + 0.1, 1.1, '#1a1d23'),
        rod(0.22, BOARD_T, BOARD_T + 0.35, -2.9, -1.1, '#d62828', 20),
        block(0.3, 0.12, 0.2, -2.75, BOARD_T + 0.06, 0.9, '#ffd166'),
        block(0.25, 0.12, 0.2, -2.75, BOARD_T + 0.06, 1.4, '#2ecc71'),
        block(2.1, 0.12, 0.5, 0.6, BOARD_T + 0.06, -0.9, '#e9edf2'),
      ]);
    },
  },
};

const MORE = {
  capacitor: {
    name: 'Capacitor', color: '#2563eb', tip: 'Stores a little charge. It fills slowly through a resistor, so lights fade in and out.',
    settings: [setting('uf', 'Capacitance', 1, 1000, 1, 100, 'µF')],
    tinted: true,
    make(v, color) {
      const stripe = paint(new THREE.CylinderGeometry(0.508, 0.508, 1.3, 28, 1, false, 0.3, 0.9).translate(0, 1.0, 0), '#e5e7eb');
      return merge([
        leg(-0.25, 0, 0.35), leg(0.25, 0, 0.35),
        lathe([[0, 0.3], [0.5, 0.3], [0.5, 1.6], [0.43, 1.72], [0, 1.72]], color, 36),
        stripe,
        block(0.5, 0.02, 0.05, 0, 1.73, 0, '#9aa3ad'), block(0.05, 0.02, 0.5, 0, 1.73, 0, '#9aa3ad'),
      ]);
    },
  },

  npn: {
    name: 'NPN Transistor', color: '#23272f', tip: 'A switch controlled by electricity. A small current into the base lets a big current flow from collector to emitter.',
    settings: [],
    make(v, color) {
      return merge([
        leg(-0.5, 0, 0.5), leg(0, 0, 0.5), leg(0.5, 0, 0.5),
        paint(new THREE.CylinderGeometry(0.46, 0.46, 1.2, 36, 1, false, Math.PI / 2, Math.PI).translate(0, 1.1, 0), color),
        block(0.92, 1.2, 0.02, 0, 1.1, 0, '#3a404b'),
        block(0.5, 0.05, 0.03, 0, 1.2, 0.03, '#9aa3ad'),
      ]);
    },
  },

  mosfet: {
    name: 'Power MOSFET', color: '#1c2028', tip: 'A switch with no control current. A voltage above about 2.5 V on the gate turns it on.',
    settings: [],
    make(v, color) {
      return merge([
        leg(-0.5, 0, 0.6), leg(0, 0, 0.6), leg(0.5, 0, 0.6),
        block(1.6, 1.2, 0.55, 0, 1.2, 0, color),
        block(1.6, 1.0, 0.08, 0, 2.1, -0.2, '#c3c9d1'),
        paint(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 28).rotateX(Math.PI / 2).translate(0, 2.35, -0.2), '#6b7280'),
        block(0.9, 0.04, 0.3, 0, 1.2, 0.28, '#3a404b'),
      ]);
    },
  },

  relay: {
    name: 'Relay', color: '#2b6cb0', tip: 'A switch moved by a coil. A small current in the coil clicks the contacts over, so it can control a bigger circuit.',
    settings: [],
    tinted: true,
    make(v, color) {
      return merge([
        leg(-1, -0.5, 0.35), leg(1, -0.5, 0.35), leg(-1, 0.5, 0.35), leg(0, 0.5, 0.35), leg(1, 0.5, 0.35),
        block(2.9, 1.7, 1.8, 0, 1.15, 0, color),
        block(2.4, 0.04, 1.3, 0, 2.02, 0, '#e5e7eb'),
        block(0.5, 0.05, 0.5, 0.7, 2.06, 0.2, '#1f2937'),
      ]);
    },
  },

  buzzer: {
    name: 'Buzzer', color: '#16181d', tip: 'Makes a beep when it is powered. Turn Sound on in the Circuit panel.',
    settings: [],
    make(v, color) {
      return merge([
        leg(-0.5, 0, 0.35), leg(0.5, 0, 0.35),
        lathe([[0, 0.3], [0.95, 0.3], [0.95, 1.25], [0.85, 1.35], [0, 1.35]], color, 40),
        rod(0.16, 1.34, 1.37, 0, 0, '#050607', 16),
        block(0.2, 0.02, 0.06, 0.55, 1.36, 0, '#f1f3f5'), block(0.06, 0.02, 0.2, 0.55, 1.36, 0, '#f1f3f5'),
      ]);
    },
  },

  ntc: {
    name: 'Temperature Sensor', color: '#e07a1f', tip: 'Its resistance falls as it gets warmer. Drag it up and down while the circuit runs to heat or cool it.',
    settings: [setting('temp', 'Temperature', -10, 100, 1, 25, '°C')],
    tinted: true,
    make(v, color) {
      return merge([
        leg(-0.25, 0, 0.55), leg(0.25, 0, 0.55),
        paint(new THREE.SphereGeometry(0.28, 32, 22).translate(0, 0.72, 0), color),
        paint(new THREE.SphereGeometry(0.1, 20, 14).translate(0, 0.85, 0.15), '#ffe3b8'),
      ]);
    },
  },
};
Object.assign(ELECTRONICS, MORE);

Object.assign(TERMINALS, {
  capacitor: () => [{ name: '+ (long leg)', p: [-0.25, 0, 0] }, { name: '− (short leg)', p: [0.25, 0, 0] }],
  npn: () => [{ name: 'collector', p: [0.5, 0, 0] }, { name: 'base', p: [0, 0, 0] }, { name: 'emitter', p: [-0.5, 0, 0] }],
  mosfet: () => [{ name: 'drain', p: [0, 0, 0] }, { name: 'gate', p: [-0.5, 0, 0] }, { name: 'source', p: [0.5, 0, 0] }],
  relay: () => [
    { name: 'coil A', p: [-1, 0, -0.5] }, { name: 'coil B', p: [1, 0, -0.5] },
    { name: 'common', p: [-1, 0, 0.5] }, { name: 'normally open', p: [0, 0, 0.5] }, { name: 'normally closed', p: [1, 0, 0.5] },
  ],
  buzzer: () => [{ name: '+', p: [-0.5, 0, 0] }, { name: '−', p: [0.5, 0, 0] }],
  ntc: () => [{ name: 'A', p: [-0.25, 0, 0] }, { name: 'B', p: [0.25, 0, 0] }],
});

for (const [kind, spec] of Object.entries(ELECTRONICS)) PARTS[kind] = { ...spec, group: 'electronics' };

export const ELECTRONIC_KINDS = Object.keys(ELECTRONICS);
export { PITCH };
