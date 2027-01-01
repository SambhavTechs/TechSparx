// What electronics are made of: solder mask, gold, brushed steel, moulded plastic, tinted epoxy, glass and screens.
// Each finish is one shared material, so a bench full of parts stays cheap to draw. The printed pictures on circuit
// boards (copper tracks, gold pads, white labels) and on breadboards are drawn here in code: no file is downloaded.
// Reflections, glow and tone mapping come from the studio itself (engine-peak-glsl.js, studio.js); raytracer.js traces
// these same materials for the Z > Studio Ray Trace picture.

import * as THREE from 'three';

export const GOLD = '#e0ab45', STEEL = '#c9ced5', BRASS = '#c99a4b', COPPER = '#c8703f', TIN = '#dfe3e8';

// The factory clear coat every solid moulded, printed or painted surface gets.
const COAT = { clearcoat: 0.65, clearcoatRoughness: 0.14 };
export const REFLECT = 1.4;               // how strongly solid parts mirror the studio

// Only the finishes with a `clear` value are see-through; gloss() makes every other one solid.
// See-through finishes have a cheaper twin (plain: true) for library pictures and slower graphics
const FINISHES = {
  mask: { roughness: 0.2, metalness: 0, ...COAT },
  gold: { roughness: 0.12, metalness: 0.96 },
  solder: { roughness: 0.16, metalness: 0.96 },
  steel: { roughness: 0.22, metalness: 0.94, anisotropy: 0.7 },
  chrome: { roughness: 0.07, metalness: 1 },
  alu: { roughness: 0.22, metalness: 0.92, anisotropy: 0.6 },
  copper: { roughness: 0.2, metalness: 0.9, clearcoat: 0.8, clearcoatRoughness: 0.12 },
  black: { roughness: 0.3, metalness: 0, ...COAT },      // moulded chip and header plastic
  plastic: { roughness: 0.2, metalness: 0, ...COAT },
  soft: { roughness: 0.32, metalness: 0, ...COAT },                                         // rubber and ABS
  enamel: { roughness: 0.24, metalness: 0.1, ...COAT },    // powder-coated cases
  print: { roughness: 0.32, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 },
  ceramic: { roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 },
  ferrite: { roughness: 0.32, metalness: 0.25, ...COAT },
  epoxy: { roughness: 0.08, metalness: 0, transmission: 0.88, ior: 1.52, thickness: 0.5, clearcoat: 1, clearcoatRoughness: 0.05, clear: 0.62 },
  clear: { roughness: 0.06, metalness: 0, transmission: 0.88, ior: 1.52, thickness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, clear: 0.3 },
  glass: { roughness: 0.03, metalness: 0, transmission: 0.9, ior: 1.52, thickness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02, clear: 0.22 },
  glow: { roughness: 0.3, metalness: 0 },
  screen: { roughness: 0.25, metalness: 0 },
};

// One-click looks for the inspector's Factory Finish list (graphics-ultra.js). `color` replaces the part's own color;
// without it the part keeps the color it has.
const factory = (label, metalness, roughness, more = {}) => ({ label, metalness, roughness, transmission: 0, clearcoat: 0, emission: 0, detail: 'fine', grain: [10, 0.004, 0.03], ccRough: 0.05, ...more });
export const FACTORY = {
  f_gray: factory('Anodized Space Gray Aluminum', 0.92, 0.22, { color: '#85888e', grain: [22, 0.01, 0.06] }),
  f_steel: factory('Brushed Stainless Steel', 0.95, 0.18, { color: '#cfd3d8', detail: 'brushed', grain: [14, 0.035, 0.2] }),
  f_chrome: factory('Mirror Chrome', 1, 0.06, { color: '#f3f5f7', grain: [10, 0, 0] }),
  f_gold: factory('ENIG Gold Contact', 0.96, 0.12, { color: '#efb64f' }),
  f_fr4: factory('Clearcoat FR4 PCB', 0, 0.15, { clearcoat: 0.85 }),
  f_abs: factory('Glossy ABS Studio Plastic', 0, 0.16, { clearcoat: 0.75 }),
  f_piano: factory('Piano Black Acrylic', 0.05, 0.08, { clearcoat: 1, color: '#08090b', ccRough: 0.02, grain: [10, 0, 0] }),
  f_glass: factory('Clear Optical Glass', 0, 0.04, { transmission: 0.92, ior: 1.52, thickness: 0.4, clearcoat: 1, ccRough: 0.02, grain: [10, 0, 0] }),
};

// The same look for one piece of a detailed model. base: the board picture it goes on top of, if there is one.
export function factoryMaterial(pbr, base = null) {
  const pre = FACTORY[pbr.preset], m = base ? base.clone() : new THREE.MeshPhysicalMaterial({ vertexColors: true });
  const wear = pbr.wear ?? 0, wet = pbr.wet ?? 0, rough = Math.min(1, Math.max(0.03, pbr.roughness + wear * 0.35 * (1 - pbr.roughness) - wet * 0.75 * pbr.roughness));
  const maps = base && pbr.metalness < 0.5;             // a board that is not turned to metal keeps its bare gold pads
  if (base && !maps) m.metalnessMap = m.roughnessMap = null;
  Object.assign(m, { metalness: maps ? 1 : pbr.metalness, roughness: maps ? Math.min(1, rough * 3.8) : rough, clearcoat: Math.max(pbr.clearcoat, wet), clearcoatRoughness: pre.ccRough, envMapIntensity: REFLECT, transparent: false, opacity: 1 });
  m.name = `factory ${pre.label}`;
  if (pbr.transmission > 0) { Object.assign(m, { ior: pre.ior ?? 1.5, thickness: pre.thickness ?? 0.4 }); m.userData.clearSpec = { clear: 0.3, transmission: pbr.transmission }; dressClear(m); }
  return m;
}

const made = new Map();
let rich = true;                         // true: real refraction. false: the cheaper see-through look

function dressClear(m) {
  const spec = m.userData.clearSpec;
  if (!spec) return;
  const real = rich && !m.userData.plain;
  m.transmission = real ? spec.transmission : 0;
  m.transparent = !real;
  m.opacity = real ? 1 : spec.clear;
  m.depthWrite = real;
  m.needsUpdate = true;
}

export function gloss(name, plain = false) {
  const key = `${name}|${plain}`;
  if (made.has(key)) return made.get(key);
  const { clear, transmission, ...spec } = FINISHES[name] ?? FINISHES.plastic;
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, envMapIntensity: REFLECT, ...spec });
  m.name = `electronics ${name}`;
  m.userData.plain = plain;
  if (clear) { m.userData.clearSpec = { clear, transmission }; dressClear(m); } else Object.assign(m, { transparent: false, opacity: 1, transmission: 0 });
  made.set(key, m);
  return m;
}

// Refraction draws the scene twice, so it follows the graphics setting.
export function setRichGlass(on, extra = []) {
  if (on === rich) return;
  rich = on;
  for (const m of [...made.values(), ...extra]) dressClear(m);
}
export const isRichGlass = () => rich;

// three.js only listens to a material's own reflection strength when the studio picture is set on it directly.
// Library cards are drawn elsewhere with their own light, so their materials are left alone.
export function reflectStudio(scene, extra = []) {
  const env = scene.environment, strength = REFLECT * scene.environmentIntensity / 0.85;        // follows the lighting setup
  const shine = (m) => { m.envMap = env; m.envMapIntensity = strength; };
  for (const m of made.values()) if (!m.userData.plain) shine(m);
  for (const [key, m] of boards) if (key.endsWith('|2048')) shine(m);
  for (const m of extra) shine(m);
}

/* ------------------------------------------------------------ drawing helpers */

const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const finish = (canvas, color) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
};
const random = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const mixed = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

/* --------------------------------------------------- circuit board surface */

// spec: { w, d, pins: [{name, p, side}], chips: [{x, z, w, d}], holes: [[x, z]], name, notes: [[text, x, z, size, turn]] }
// Three pictures of one board: its color, its relief (tracks stand proud of the board), and which bits are bare metal.
const boards = new Map();
export function boardSkin(kind, color, spec, W = 2048) {
  const key = `${kind}|${color}|${W}`;
  if (boards.has(key)) return boards.get(key);
  const k = W / spec.w, H = Math.max(64, Math.min(W, Math.round(spec.d * k)));
  const shade = sheet(W, H), relief = sheet(W, H), metal = sheet(W, H);
  const c = shade.getContext('2d'), r = relief.getContext('2d'), m = metal.getContext('2d'), rnd = random(kind.length * 7919 + 77);
  const X = (x) => (x + spec.w / 2) * k, Y = (z) => (z + spec.d / 2) * k;
  const track = mixed(color, '#ffffff', 0.17), pour = mixed(color, '#ffffff', 0.05);
  const MASKED = 'rgb(0,66,0)', BARE = 'rgb(0,31,245)', INK = 'rgb(0,150,0)';          // green: roughness, blue: metal
  c.fillStyle = color; c.fillRect(0, 0, W, H);
  r.fillStyle = '#606060'; r.fillRect(0, 0, W, H);
  m.fillStyle = MASKED; m.fillRect(0, 0, W, H);

  // the ground plane: one big sheet of copper, a little way in from the edge
  c.fillStyle = pour; r.fillStyle = '#747474';
  for (const q of [c, r]) { q.beginPath(); q.roundRect(k * 0.16, k * 0.16, W - k * 0.32, H - k * 0.32, k * 0.3); q.fill(); }

  const line = (points, wide) => {
    for (const [q, gap, style] of [[c, 0.11, mixed(color, '#000000', 0.3)], [r, 0.11, '#4c4c4c'], [c, 0, track], [r, 0, '#a8a8a8']]) {
      q.strokeStyle = style; q.lineWidth = (wide + gap) * k; q.lineJoin = q.lineCap = 'round';
      q.beginPath(); points.forEach(([x, z], i) => (i ? q.lineTo(X(x), Y(z)) : q.moveTo(X(x), Y(z)))); q.stroke();
    }
  };
  const dot = (x, z, size, bare = true, hole = 0) => {
    for (const [q, style] of [[c, bare ? GOLD : track], [r, '#b4b4b4'], [m, bare ? BARE : MASKED]]) { q.fillStyle = style; q.beginPath(); q.arc(X(x), Y(z), size * k, 0, 7); q.fill(); }
    if (hole) for (const [q, style] of [[c, '#08090a'], [r, '#000000'], [m, 'rgb(0,200,0)']]) { q.fillStyle = style; q.beginPath(); q.arc(X(x), Y(z), hole * k, 0, 7); q.fill(); }
  };
  // every pin has a track to the nearest chip: straight, a 45 degree bend, straight again
  const chips = spec.chips?.length ? spec.chips : [{ x: 0, z: 0, w: 1, d: 1 }], turnFor = new Map();
  for (const pin of spec.pins) {
    const [x, , z] = pin.p, chip = chips.reduce((b, q) => (Math.hypot(q.x - x, q.z - z) < Math.hypot(b.x - x, b.z - z) ? q : b)), n = turnFor.get(chip) ?? 0;
    turnFor.set(chip, n + 1);
    const side = Math.sign(z - chip.z) || 1, tx = chip.x + (((n * 0.618) % 1) - 0.5) * chip.w * 0.92, tz = chip.z + side * chip.d * 0.5;
    const middle = z + (tz - z) * (0.25 + rnd() * 0.45), dx = tx - x, slope = Math.min(Math.abs(dx), Math.abs(tz - middle));
    const a = [x + Math.sign(dx) * slope, middle - side * slope];
    line([[x, z], [x, middle], a, [tx, a[1]], [tx, tz]], /GND|5V|3V3|VIN|VCC/.test(pin.name) ? 0.13 : 0.055);
    if (n % 2) dot(tx, a[1], 0.075, false, 0.03);
  }
  for (let i = 0; i < spec.w * spec.d * 0.55; i++) dot((rnd() - 0.5) * (spec.w - 0.8), (rnd() - 0.5) * (spec.d - 0.8), 0.055, false, 0.024);
  for (const pin of spec.pins) dot(pin.p[0], pin.p[2], 0.17, true, pin.male ? 0 : 0.09);
  for (const [x, z] of spec.holes ?? []) { dot(x, z, 0.44); for (const q of [c, r]) { q.fillStyle = '#050505'; } }

  // white labels, printed on top
  const print = (text, x, z, size, turn = 0, weight = 700, align = 'center') => {
    for (const [q, style] of [[c, '#f3f6f4'], [r, '#9a9a9a'], [m, INK]]) {
      q.save(); q.translate(X(x), Y(z)); q.rotate(turn); q.fillStyle = style; q.font = `${weight} ${size * k}px "Segoe UI", Arial, sans-serif`;
      q.textAlign = align; q.textBaseline = 'middle'; q.fillText(text, 0, 0); q.restore();
    }
  };
  for (const pin of spec.pins) {
    if (pin.quiet) continue;
    const [x, , z] = pin.p, inward = -(Math.sign(z) || 1), far = spec.labelGap ?? 0.42;
    print(`${/PWM/.test(pin.f ?? '') ? '~' : ''}${pin.print ?? pin.name}`, x, z + inward * far, spec.labelSize ?? 0.27, -Math.PI / 2, 700, inward > 0 ? 'right' : 'left');
  }
  for (const [text, x, z, size, turn, weight] of spec.notes ?? []) print(text, x, z, size, turn ?? 0, weight ?? 800);
  for (const q of [c, r, m]) { q.strokeStyle = q === c ? '#f3f6f4' : q === r ? '#9a9a9a' : INK; q.lineWidth = k * 0.035; for (const b of chips) q.strokeRect(X(b.x - b.w / 2 - 0.12), Y(b.z - b.d / 2 - 0.12), (b.w + 0.24) * k, (b.d + 0.24) * k); }

  const rough = finish(metal), skin = new THREE.MeshPhysicalMaterial({
    map: finish(shade, true), bumpMap: finish(relief), bumpScale: 1.6, roughnessMap: rough, metalnessMap: rough, roughness: 0.7, metalness: 1,
    ...COAT, envMapIntensity: REFLECT,
  });
  skin.name = `electronics board ${kind}`;
  boards.set(key, skin);
  return skin;
}

/* ------------------------------------------------- breadboard print and labels */

const decals = new Map();
export function breadboardPrint(columns) {
  const key = `bb${columns}`;
  if (decals.has(key)) return decals.get(key);
  const w = (columns - 1) * 0.5 + 1.4, d = 10.4, W = columns > 40 ? 4096 : 2048, k = W / w, c = sheet(W, Math.round(d * k)), q = c.getContext('2d');
  const X = (x) => (x + w / 2) * k, Y = (z) => (z + d / 2) * k;
  for (const [z, color] of [[-4.68, '#e03345'], [-3.33, '#2257d8'], [3.33, '#2257d8'], [4.68, '#e03345']]) { q.fillStyle = color; q.fillRect(X(-w / 2 + 0.5), Y(z) - k * 0.03, (w - 1) * k, k * 0.06); }
  q.textAlign = 'center'; q.textBaseline = 'middle';
  const x0 = -(columns - 1) * 0.25;
  q.fillStyle = '#4a5260'; q.font = `600 ${k * 0.2}px Arial, sans-serif`;
  for (let i = 0; i < columns; i++) if (i === 0 || (i + 1) % 5 === 0) for (const z of [-3.12, 3.12]) q.fillText(String(i + 1), X(x0 + i * 0.5), Y(z));
  q.font = `600 ${k * 0.26}px Arial, sans-serif`;
  'abcdefghij'.split('').forEach((letter, i) => { const z = i < 5 ? -2.75 + i * 0.5 : 0.75 + (i - 5) * 0.5; for (const s of [-1, 1]) q.fillText(letter, X(s * (w / 2 - 0.24)), Y(z)); });
  for (const s of [-1, 1]) { q.font = `700 ${k * 0.34}px Arial, sans-serif`; for (const [z, sign, color] of [[-4.25, '+', '#e03345'], [-3.75, '−', '#2257d8'], [3.75, '−', '#2257d8'], [4.25, '+', '#e03345']]) { q.fillStyle = color; q.fillText(sign, X(s * (w / 2 - 0.24)), Y(z)); } }
  return keep(key, c);
}
// A few words printed on a part: chip names, battery labels, dials.
export function label(text, { w = 1, h = 0.4, color = '#e8ecef', size = 0.62, weight = 700 } = {}) {
  const key = `${text}|${w}|${h}|${color}|${size}|${weight}`;
  if (decals.has(key)) return decals.get(key);
  const H = 128, W = Math.round(Math.min(8, w / h) * H), c = sheet(W, H), q = c.getContext('2d'), lines = text.split('\n'), px = (H * size) / lines.length;
  q.fillStyle = color; q.font = `${weight} ${px}px "Segoe UI", Arial, sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle';
  lines.forEach((t, i) => q.fillText(t, W / 2, H / 2 + (i - (lines.length - 1) / 2) * px * 1.15, W * 0.96));
  return keep(key, c);
}
function keep(key, canvas) {
  const m = new THREE.MeshStandardMaterial({ map: finish(canvas, true), transparent: true, depthWrite: false, roughness: 0.32, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.name = 'electronics print';
  decals.set(key, m);
  return m;
}

/* ---------------------------------------------------------------- live screens */

// A small display: a canvas that shines. draw(ctx, w, h) is called again only when `sig` changes.
export function makeScreen(w, h) {
  const canvas = sheet(w, h), ctx = canvas.getContext('2d'), texture = finish(canvas, true);
  ctx.fillStyle = '#020304'; ctx.fillRect(0, 0, w, h);
  const material = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.22, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.25 });
  let last = '';
  return {
    material, canvas,
    show(sig, draw) { if (sig === last) return false; last = sig; ctx.save(); draw(ctx, w, h); ctx.restore(); texture.needsUpdate = true; return true; },
    dispose() { texture.dispose(); material.dispose(); },
  };
}

// Digits made of seven bars, like a bench meter.
const BARS = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, '-': 64, ' ': 0, L: 56, O: 63, E: 121, r: 80 };
export function sevenSegment(q, text, x, y, h, color) {
  const w = h * 0.52, t = h * 0.11;
  const bar = (on, a, b, c, d) => { q.fillStyle = color; q.globalAlpha = on ? 1 : 0.07; q.beginPath(); const flat = Math.abs(c - a) > Math.abs(d - b), e = t / 2; q.moveTo(a, b); if (flat) { q.lineTo(a + e, b - e); q.lineTo(c - e, d - e); q.lineTo(c, d); q.lineTo(c - e, d + e); q.lineTo(a + e, b + e); } else { q.lineTo(a + e, b + e); q.lineTo(c + e, d - e); q.lineTo(c, d); q.lineTo(c - e, d - e); q.lineTo(a - e, b + e); } q.fill(); };
  for (const ch of text) {
    if (ch === '.') { q.globalAlpha = 1; q.fillStyle = color; q.fillRect(x - h * 0.13, y + h - t * 0.6, t, t); continue; }
    const s = BARS[ch] ?? 0, g = t * 0.12;
    bar(s & 1, x + g, y, x + w - g, y); bar(s & 2, x + w, y + g, x + w, y + h / 2 - g); bar(s & 4, x + w, y + h / 2 + g, x + w, y + h - g); bar(s & 8, x + g, y + h, x + w - g, y + h);
    bar(s & 16, x, y + h / 2 + g, x, y + h - g); bar(s & 32, x, y + g, x, y + h / 2 - g); bar(s & 64, x + g, y + h / 2, x + w - g, y + h / 2);
    x += h * 0.78;
  }
  q.globalAlpha = 1;
  return x;
}
