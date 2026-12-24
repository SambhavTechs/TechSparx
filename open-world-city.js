// Sparx Bay: the streets, buildings, traffic and people of the coastal city map (open-world.js).
//   Streets      9 x 6 blocks with raised kerbs, crossings, signals, lamps, benches, trees and parked cars
//   Buildings    five facade styles; near you every window gets a real frame, sill, balcony or fin, further away a painted one
//   Traffic      cars keep their lane and distance, stop at red lights and for people, and choose their own way at each corner
//   People       the same sculpted figures as in the People tab, walking on the graphics card; they keep to the pavement,
//                wait for the lights, step round you, and stop to talk when you press E
// Every name on a sign is made up for TechSparx.

import * as THREE from 'three';
import { clamp, lerp, smooth, rng, tinted, fuse, noise, lighten } from './open-world.js';

const { PI } = Math, TAU = PI * 2;
const PX = 76, PZ = 64, BX = 31, BZ = 25, ROAD = 7, LOW = -0.15, LANE = 1.9, COLS = 10, ROWS = 7;
const nodeX = (a) => (a - 4.5) * PX, nodeZ = (b) => (b - 4.5) * PZ;
const SHOPS = ['SOL BAKERY', 'MARLOW BOOKS', 'JUNIPER CAFE', 'BLUE HERON DIVE', 'KITE & CO', 'THE PALM ROOM', 'NORTHSIDE RECORDS', 'LUNA LAUNDRY', 'HARBOR HARDWARE', 'FERRO CYCLES', 'MANGO STAND', "ADA'S FLOWERS", 'PIXEL REPAIR', 'TIDAL YOGA', 'COPPER POT', 'LITTLE REEF'];

/* ------------------------------------------------------------ painted surfaces */

const paper = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const picture = (c, color = true) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t; };
const grit = (x, w, h, n, r, a = 0.06) => { for (let i = 0; i < n; i++) { const v = r() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${r() * a})`; x.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } };

// One picture covers 4 windows by 4 floors. Colour, height and shine are painted together so they always line up.
const STYLE = {
  brick: { wall: '#ffffff', bricks: true, win: [0.26, 0.2, 0.48, 0.6], panes: [2, 2], frame: '#ece6da', bay: 3.3 },
  stone: { wall: '#ffffff', blocks: true, win: [0.24, 0.14, 0.52, 0.7], panes: [2, 3], frame: '#4a4a48', bay: 3.6 },
  stucco: { wall: '#ffffff', win: [0.16, 0.06, 0.68, 0.76], panes: [2, 1], frame: '#f7f7f4', bay: 4, balcony: true },
  concrete: { wall: '#f0eeea', win: [0.05, 0.26, 0.9, 0.52], panes: [3, 1], frame: '#33373c', bay: 4 },
  glass: { wall: '#5e666e', win: [0.02, 0.03, 0.96, 0.92], panes: [2, 1], frame: '#717a83', bay: 3 },
};
function facade(name, night) {
  const s = STYLE[name], S = 1024, B = S / 4, r = rng(name.length * 91 + 3), [cc, c] = paper(S), [hc, h] = paper(S), [mc, m] = paper(S), [ec, e] = paper(512);
  c.fillStyle = s.wall; c.fillRect(0, 0, S, S); h.fillStyle = '#b0b0b0'; h.fillRect(0, 0, S, S); m.fillStyle = 'rgb(255,226,0)'; m.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, 512, 512);
  if (s.bricks) for (let y = 0; y < 128; y++) for (let x = -1; x < 32; x++) { const px = x * 32 + (y % 2) * 16, v = 205 + r() * 50; c.fillStyle = `rgb(${v},${v - r() * 14},${v - r() * 18})`; c.fillRect(px + 1, y * 8 + 1, 30, 6); h.fillStyle = `rgb(${200 + r() * 30},0,0)`; const g = 190 + r() * 40; h.fillStyle = `rgb(${g},${g},${g})`; h.fillRect(px + 1, y * 8 + 1, 30, 6); }
  if (s.bricks) { c.globalCompositeOperation = 'multiply'; c.fillStyle = '#f4efe8'; c.fillRect(0, 0, S, S); c.globalCompositeOperation = 'source-over'; }
  if (s.blocks) for (let y = 0; y < 16; y++) for (let x = -1; x < 8; x++) { const px = x * 128 + (y % 2) * 64, v = 226 + r() * 26; c.fillStyle = `rgb(${v},${v},${v - 6})`; c.fillRect(px + 1, y * 64 + 1, 126, 62); h.fillStyle = '#c8c8c8'; h.fillRect(px + 2, y * 64 + 2, 124, 60); }
  grit(c, S, S, 16000, r, 0.07);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = (i + s.win[0]) * B, y = (j + s.win[1]) * B, w = s.win[2] * B, k = s.win[3] * B, f = 7;
    if (name !== 'glass') { c.fillStyle = 'rgba(60,48,40,.16)'; c.fillRect(x - 3, y + k + 6, w + 6, 34 + r() * 20); }     // rain marks under the sill
    c.fillStyle = s.frame; c.fillRect(x - f, y - f, w + f * 2, k + f * 2); h.fillStyle = '#e8e8e8'; h.fillRect(x - f, y - f, w + f * 2, k + f * 2); m.fillStyle = 'rgb(255,120,40)'; m.fillRect(x - f, y - f, w + f * 2, k + f * 2);
    const pw = w / s.panes[0], ph = k / s.panes[1], lit = r();
    for (let a = 0; a < s.panes[0]; a++) for (let b = 0; b < s.panes[1]; b++) {
      const X = x + a * pw + 3, Y = y + b * ph + 3, W = pw - 6, H = ph - 6, g = c.createLinearGradient(X, Y, X + W * 0.6, Y + H);
      g.addColorStop(0, name === 'glass' ? '#54697a' : '#3e4f5c'); g.addColorStop(0.55, name === 'glass' ? '#2c3d4a' : '#1c262e'); g.addColorStop(1, '#141c22');
      c.fillStyle = g; c.fillRect(X, Y, W, H); h.fillStyle = '#404040'; h.fillRect(X, Y, W, H); m.fillStyle = `rgb(255,${14 + r() * 10},${name === 'glass' ? 150 : 40})`; m.fillRect(X, Y, W, H);
    }
    if (lit < 0.45 && name !== 'glass') { const cw = w * (0.12 + r() * 0.2); c.fillStyle = `rgba(${210 + r() * 40},${200 + r() * 40},${180 + r() * 40},.55)`; c.fillRect(x + 3, y + 3, cw, k - 6); c.fillRect(x + w - cw - 3, y + 3, cw, k - 6); }
    else if (lit < 0.65) { c.fillStyle = 'rgba(225,220,208,.5)'; c.fillRect(x + 3, y + 3, w - 6, k * (0.2 + r() * 0.5)); }
  }
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (r() < (name === 'glass' ? 0.42 : 0.38)) {
    const x = (i + s.win[0]) * 64, y = (j + s.win[1]) * 64, w = s.win[2] * 64, k = s.win[3] * 64, warm = r() < 0.75, v = 0.45 + r() * 0.55, g = e.createLinearGradient(0, y, 0, y + k);
    g.addColorStop(0, warm ? `rgba(255,214,150,${v})` : `rgba(205,226,255,${v})`); g.addColorStop(1, warm ? `rgba(200,120,50,${v})` : `rgba(90,120,170,${v})`); e.fillStyle = g; e.fillRect(x, y, w, k);
  }
  const lights = picture(ec); lights.repeat.set(0.5, 0.5);
  return new THREE.MeshStandardMaterial({ vertexColors: true, map: picture(cc), bumpMap: picture(hc, false), bumpScale: 2.2, roughnessMap: picture(mc, false), metalnessMap: picture(mc, false), roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: lights, emissiveIntensity: night * 1.3, envMapIntensity: 1.15 });
}
function shopFront(night) {                                    // 4 shops side by side, glass from knee height
  const [cc, c] = paper(2048, 512), [mc, m] = paper(2048, 512), [ec, e] = paper(1024, 256), r = rng(77);
  c.fillStyle = '#e9e5dd'; c.fillRect(0, 0, 2048, 512); m.fillStyle = 'rgb(255,200,0)'; m.fillRect(0, 0, 2048, 512); e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 4; i++) {
    const x = i * 512 + 26, w = 460, trim = ['#22302c', '#3a2620', '#1f2a3c', '#2c2c2e'][i];
    c.fillStyle = trim; c.fillRect(x, 96, w, 416); m.fillStyle = 'rgb(255,110,30)'; m.fillRect(x, 96, w, 416);
    for (const [px, pw, py, ph] of [[14, 150, 112, 340], [174, 112, 112, 392], [296, 150, 112, 340]]) {
      const g = c.createLinearGradient(0, py, 0, py + ph); g.addColorStop(0, '#5b5148'); g.addColorStop(0.5, '#3a332d'); g.addColorStop(1, '#1d1a17'); c.fillStyle = g; c.fillRect(x + px, py, pw, ph);
      m.fillStyle = 'rgb(255,16,40)'; m.fillRect(x + px, py, pw, ph);
      const eg = e.createLinearGradient(0, py / 2, 0, (py + ph) / 2); eg.addColorStop(0, '#ffe2b0'); eg.addColorStop(1, '#8a5a2a'); e.fillStyle = eg; e.fillRect((x + px) / 2, py / 2, pw / 2, ph / 2);
      if (pw > 120) for (let k = 0; k < 3; k++) { const y = py + ph - 12 - k * 92; c.fillStyle = '#6e5b46'; c.fillRect(x + px + 6, y, pw - 12, 5); e.fillStyle = '#2a1a0c'; e.fillRect((x + px + 6) / 2, y / 2, (pw - 12) / 2, 3); let q = x + px + 10; const hue = r() * 360; while (q < x + px + pw - 26) { const w = 8 + r() * 16, z = 22 + r() * 44; c.fillStyle = `hsl(${hue + (r() - 0.5) * 50},${16 + r() * 22}%,${28 + r() * 30}%)`; c.fillRect(q, y - z, w, z); e.fillStyle = `hsl(${hue + (r() - 0.5) * 50},38%,${14 + r() * 22}%)`; e.fillRect(q / 2, (y - z) / 2, w / 2, z / 2); q += w + 2 + r() * 7; } }
      const s = c.createLinearGradient(x + px, py, x + px + pw, py + ph); s.addColorStop(0, 'rgba(190,215,235,.35)'); s.addColorStop(0.4, 'rgba(190,215,235,.05)'); s.addColorStop(1, 'rgba(190,215,235,0)'); c.fillStyle = s; c.fillRect(x + px, py, pw, ph);
    }
    c.fillStyle = '#d8b46a'; c.fillRect(x + 270, 330, 6, 60);
    e.fillStyle = '#1a120a'; for (const px of [168, 290]) e.fillRect((x + px) / 2, 56, 3, 196);
  }
  grit(c, 2048, 512, 9000, r, 0.05);
  return new THREE.MeshStandardMaterial({ vertexColors: true, map: picture(cc), roughnessMap: picture(mc, false), metalnessMap: picture(mc, false), roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: picture(ec), emissiveIntensity: 0.12 + night * 1.0 });
}
function roadPaint(cross) {                                    // a street from kerb to kerb; asphalt with patches, joints and markings
  const W = 512, H = cross ? 512 : 2048, [cc, c] = paper(W, H), r = rng(cross ? 5 : 9), k = W / 14;
  c.fillStyle = '#45464a'; c.fillRect(0, 0, W, H); grit(c, W, H, cross ? 26000 : 90000, r, 0.16);
  for (let i = 0; i < (cross ? 3 : 9); i++) { c.fillStyle = `rgba(20,20,24,${0.12 + r() * 0.2})`; c.fillRect(r() * W * 0.8, r() * H, 40 + r() * 120, 60 + r() * 220); }
  c.strokeStyle = 'rgba(16,16,18,.7)'; for (let i = 0; i < (cross ? 4 : 14); i++) { let x = r() * W, y = r() * H; c.lineWidth = 1 + r() * 2; c.beginPath(); c.moveTo(x, y); for (let n = 0; n < 12; n++) c.lineTo(x += (r() - 0.5) * 34, y += (r() - 0.3) * 44); c.stroke(); }
  if (!cross) {
    for (const off of [3.4, 5, 9, 10.6]) { const g = c.createLinearGradient((off - 0.4) * k, 0, (off + 0.4) * k, 0); g.addColorStop(0, 'rgba(24,24,26,0)'); g.addColorStop(0.5, 'rgba(24,24,26,.28)'); g.addColorStop(1, 'rgba(24,24,26,0)'); c.fillStyle = g; c.fillRect((off - 0.4) * k, 0, 0.8 * k, H); }     // worn wheel tracks
    const y = (m) => (m / 56) * H, white = 'rgba(232,230,222,.88)', yellow = 'rgba(226,178,58,.92)';
    c.fillStyle = yellow; c.fillRect(6.82 * k, y(5.6), 0.12 * k, y(44.8)); c.fillRect(7.06 * k, y(5.6), 0.12 * k, y(44.8));
    c.fillStyle = white; for (let m = 6; m < 50; m += 6) for (const x of [2.35, 11.55]) { c.fillRect(x * k, y(m), 0.1 * k, y(1.2)); c.fillRect(x < 5 ? 0.3 * k : 11.6 * k, y(m), 2.1 * k, y(0.12)); }
    for (const at of [0.7, 52.3]) for (let x = 0.5; x < 13.5; x += 1) c.fillRect(x * k, y(at), 0.52 * k, y(3));
    c.fillRect(7.3 * k, y(4.8), 6.4 * k, y(0.45)); c.fillRect(0.3 * k, y(50.8), 6.4 * k, y(0.45));
    for (const [x, m] of [[4.4, 20], [9.7, 37]]) { c.fillStyle = '#2f3033'; c.beginPath(); c.ellipse(x * k, y(m), 0.33 * k, y(0.33), 0, 0, TAU); c.fill(); c.strokeStyle = '#59595c'; c.lineWidth = 2; c.stroke(); }
  }
  const map = picture(cc); map.anisotropy = 16;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.93 });
}
function paving() {
  const [cc, c] = paper(512), [hc, h] = paper(512), r = rng(41);
  c.fillStyle = '#8d8a83'; c.fillRect(0, 0, 512, 512); h.fillStyle = '#707070'; h.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = 176 + r() * 24; c.fillStyle = `rgb(${v},${v - 3},${v - 10})`; c.fillRect(i * 128 + 1.5, j * 128 + 1.5, 125, 125); h.fillStyle = '#c0c0c0'; h.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); }
  grit(c, 512, 512, 16000, r, 0.1); for (let i = 0; i < 16; i++) { c.fillStyle = 'rgba(60,56,50,.16)'; c.beginPath(); c.arc(r() * 512, r() * 512, 2 + r() * 5, 0, TAU); c.fill(); }
  return new THREE.MeshStandardMaterial({ vertexColors: true, map: picture(cc), bumpMap: picture(hc, false), bumpScale: 1.2, roughness: 0.88 });
}
function signs(night) {
  const [cc, c] = paper(1024), r = rng(15), ink = ['#fff5e2', '#ffd27a', '#e9f6ff', '#ffe1ea'], back = ['#22403a', '#6a2b26', '#20324f', '#2b2b2e', '#7a4a1c', '#4a2450'];
  SHOPS.forEach((s, i) => { const x = (i % 2) * 512, y = Math.floor(i / 2) * 128; c.fillStyle = back[i % back.length]; c.fillRect(x, y, 512, 128); c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 3; c.strokeRect(x + 9, y + 9, 494, 110); c.fillStyle = ink[Math.floor(r() * 4)]; c.textAlign = 'center'; c.textBaseline = 'middle'; let size = 62; do { c.font = `700 ${size}px ${i % 3 ? 'Georgia, serif' : 'Trebuchet MS, sans-serif'}`; size -= 3; } while (c.measureText(s).width > 450); c.fillText(s, x + 256, y + 67); });
  const map = picture(cc);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.05 + night * 0.75 });
}

/* --------------------------------------------------------------- the city */

export async function buildCity(kit) {
  const { app, group, add, mood, level: L, time, updates, lods, scatter, solid, leafy, lawn, terrainAt, Soup, pause, focus } = kit, r = rng(2024), night = mood.night;
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.65 });
  const M = { shop: shopFront(night), sign: signs(night), pave: paving(), plain };
  for (const s of Object.keys(STYLE)) { M[s] = facade(s, night); await pause(); }

  /* ---- streets: one flat strip per stretch of road, and raised blocks with kerbs */
  const road = new Soup(), cross = new Soup();
  for (let a = 0; a < COLS; a++) for (let b = 0; b < ROWS; b++) {
    const x = nodeX(a), z = nodeZ(b), y = LOW;
    cross.quad([x - ROAD, y, z + ROAD], [x + ROAD, y, z + ROAD], [x + ROAD, y, z - ROAD], [x - ROAD, y, z - ROAD]);
    if (b < ROWS - 1) road.quad([x - ROAD, y, z + PZ - ROAD], [x + ROAD, y, z + PZ - ROAD], [x + ROAD, y, z + ROAD], [x - ROAD, y, z + ROAD], '#fff', [0, 0, 1, 1]);
    if (a < COLS - 1) road.quad([x + ROAD, y, z - ROAD], [x + ROAD, y, z + ROAD], [x + PX - ROAD, y, z + ROAD], [x + PX - ROAD, y, z - ROAD], '#fff', [0, 0, 1, 1]);
  }
  add(new THREE.Mesh(road.geometry(), roadPaint(false))); add(new THREE.Mesh(cross.geometry(), roadPaint(true)));

  const pads = new Soup();
  const slab = (x0, z0, x1, z1) => {
    const k = 0.18, e = 0.03, y = -0.012, stone = '#c9c6be';
    pads.quad([x0 + k, y, z1 - k], [x1 - k, y, z1 - k], [x1 - k, y, z0 + k], [x0 + k, y, z0 + k], '#ffffff', [x0 / 2.4, -z1 / 2.4, x1 / 2.4, -z0 / 2.4]);
    for (const [ax, az, bx, bz] of [[x0, z1, x1, z1], [x1, z1, x1, z0], [x1, z0, x0, z0], [x0, z0, x0, z1]]) {
      const at = (x, z, t, h) => [x - (t * (Math.sign(x - (x0 + x1) / 2))), h, z - (t * Math.sign(z - (z0 + z1) / 2))], len = Math.hypot(bx - ax, bz - az) / 2;
      pads.quad([ax, LOW, az], [bx, LOW, bz], [bx, y - e, bz], [ax, y - e, az], stone, [0, 0, len, 0.1]);
      pads.quad([ax, y - e, az], [bx, y - e, bz], at(bx, bz, e, y), at(ax, az, e, y), stone, [0, 0, len, 0.04]);
      pads.quad(at(ax, az, e, y), at(bx, bz, e, y), at(bx, bz, k, y), at(ax, az, k, y), stone, [0, 0, len, 0.1]);
    }
  };
  const blocks = [];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 1; j++) { const x = i * PX, z = j * PZ; slab(x - BX, z - BZ, x + BX, z + BZ); blocks.push({ i, j, x, z }); }
  slab(-349, 103, 349, 116.5);                                 // the promenade
  add(new THREE.Mesh(pads.geometry(), M.pave));

  /* ---- buildings */
  const soups = new Map(), soup = (x, z, m) => { const key = `${m}|${Math.floor((x + 342) / (PX * 3))}|${Math.floor((z + 288) / (PZ * 2))}`; if (!soups.has(key)) soups.set(key, new Soup()); return soups.get(key); };
  const trims = new Map(), TOP = 4.6, FLOOR = 3.4;
  // the real window parts for one bay, facing +z, origin at the wall in the middle of the bay floor
  const box = (w, h, d, x, y, z, color) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  function trim(name) {
    if (trims.has(name)) return trims.get(name);
    const s = STYLE[name], b = s.bay, list = [], [u, v, w, h] = s.win, x0 = (u - 0.5) * b, ww = w * b, y1 = (1 - v) * FLOOR, hh = h * FLOOR, y0 = y1 - hh, cx = x0 + ww / 2, f = 0.09;
    if (name === 'glass') { for (const x of [-b / 2, 0]) list.push(box(0.07, FLOOR, x ? 0.26 : 0.12, x, FLOOR / 2, x ? 0.13 : 0.06, '#aab3bb')); list.push(box(b, 0.24, 0.16, 0, 0.12, 0.08, '#8b949c')); return trims.set(name, fuse(list)).get(name); }
    for (const x of [x0 - f / 2, x0 + ww + f / 2]) list.push(box(f, hh + f * 2, 0.16, x, y0 + hh / 2, 0.06, s.frame));
    list.push(box(ww, f, 0.16, cx, y1 + f / 2, 0.06, s.frame), box(ww + 0.36, 0.11, 0.34, cx, y0 - 0.055, 0.13, '#e6e1d6'));
    for (let i = 1; i < s.panes[0]; i++) list.push(box(0.05, hh, 0.09, x0 + (ww * i) / s.panes[0], y0 + hh / 2, 0.04, s.frame));
    for (let i = 1; i < s.panes[1]; i++) list.push(box(ww, 0.05, 0.09, cx, y0 + (hh * i) / s.panes[1], 0.04, s.frame));
    if (name === 'brick' || name === 'stone') { list.push(box(ww + 0.3, 0.2, 0.2, cx, y1 + 0.19, 0.08, '#ddd6c8'), box(0.26, 0.3, 0.26, cx, y1 + 0.21, 0.1, '#e6e0d2')); for (const x of [x0 - 0.02, x0 + ww + 0.02]) list.push(box(0.12, 0.2, 0.18, x, y0 - 0.2, 0.09, '#d8d1c2')); }
    if (s.balcony) {
      const W = b * 0.86, D = 1.15; list.push(box(W, 0.14, D, 0, 0.0, D / 2, '#efebe2'), box(W, 0.06, 0.07, 0, 1.08, D - 0.04, '#d9dde0'));
      for (const x of [-W / 2 + 0.035, W / 2 - 0.035]) list.push(box(0.06, 0.06, D, x, 1.08, D / 2, '#d9dde0'));
      for (let i = 0; i <= 16; i++) list.push(tinted(new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, true).translate(-W / 2 + 0.04 + ((W - 0.08) * i) / 16, 0.57, D - 0.04), '#d9dde0'));
      for (const x of [-W / 2 + 0.035, W / 2 - 0.035]) for (let i = 1; i < 6; i++) list.push(tinted(new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, true).translate(x, 0.57, (D * i) / 6), '#d9dde0'));
    } else if (name === 'concrete') { list.push(box(b, 0.16, 0.3, 0, FLOOR - 0.08, 0.15, '#cfcbc2')); }
    return trims.set(name, fuse(list)).get(name);
  }
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), tone = new THREE.Color();
  const sides = (x0, z0, x1, z1) => [[x0, z1, x1, z1, 0], [x1, z1, x1, z0, PI / 2], [x1, z0, x0, z0, PI], [x0, z0, x0, z1, -PI / 2]];
  function shaft(name, x0, z0, x1, z1, base, floors, color) {
    const s = STYLE[name], S = soup((x0 + x1) / 2, (z0 + z1) / 2, name), top = base + floors * FLOOR, off = Math.floor(r() * 4) / 4, at = [], shade = `#${tone.set(color).lerp(new THREE.Color('#ffffff'), 0.35).getHexString()}`;
    for (const [ax, az, bx, bz, turn] of sides(x0, z0, x1, z1)) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / s.bay));
      S.quad([ax, base, az], [bx, base, bz], [bx, top, bz], [ax, top, az], color, [off, 0, off + n / 4, floors / 4]);
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) at.push([lerp(ax, bx, (i + 0.5) / n), base + f * FLOOR, lerp(az, bz, (i + 0.5) / n), turn, len / n / s.bay]);
    }
    const detail = new THREE.InstancedMesh(trim(name), name === 'glass' ? metal : plain, at.length);
    at.forEach(([x, y, z, t, k], i) => { detail.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(Y, t), one.set(k, 1, 1))); detail.setColorAt(i, tone.set(shade)); });
    one.set(1, 1, 1);
    detail.computeBoundingSphere(); add(detail, { cast: !!s.balcony });      // small window parts are too thin to be worth a shadow
    lods.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, near: detail, only: L.bays });
    return top;
  }
  function roof(x0, z0, x1, z1, y, wall, busy) {
    const S = soup((x0 + x1) / 2, (z0 + z1) / 2, 'plain'), o = 0.28, h = 0.85;
    S.quad([x0, y + 0.02, z1], [x1, y + 0.02, z1], [x1, y + 0.02, z0], [x0, y + 0.02, z0], '#77736c');
    S.box(x0 - o, y - 0.35, z1 - 0.2, x1 + o, y + h, z1 + o, wall, { bottom: true }); S.box(x0 - o, y - 0.35, z0 - o, x1 + o, y + h, z0 + 0.2, wall, { bottom: true });
    S.box(x0 - o, y - 0.35, z0 + 0.2, x0 + 0.2, y + h, z1 - 0.2, wall, { bottom: true }); S.box(x1 - 0.2, y - 0.35, z0 + 0.2, x1 + o, y + h, z1 - 0.2, wall, { bottom: true });
    if (!busy) return;
    const w = x1 - x0, d = z1 - z0;
    for (let i = 0; i < 2 + r() * 4; i++) { const x = x0 + w * (0.15 + r() * 0.6), z = z0 + d * (0.15 + r() * 0.6), a = 1 + r() * 1.6; S.box(x, y, z, x + a, y + 0.9 + r() * 0.9, z + a * 0.8, '#a9adb0'); S.box(x + a * 0.2, y + 1.2, z + a * 0.15, x + a * 0.8, y + 2.05, z + a * 0.6, '#60656a'); }
    const sx = x0 + w * 0.62, sz = z0 + d * 0.3; S.box(sx, y, sz, sx + Math.min(4, w * 0.3), y + 2.8, sz + Math.min(3.4, d * 0.4), wall);
    if (r() < 0.45) { const g = fuse([tinted(new THREE.CylinderGeometry(1.35, 1.35, 2.4, 24).translate(0, 3.1, 0), '#8a6243', (x, yy, z) => 0.8 + 0.3 * noise(Math.atan2(z, x) * 9 + 30, 2)), tinted(new THREE.ConeGeometry(1.5, 0.9, 24).translate(0, 4.75, 0), '#5a5753'), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => box(0.12, 1.9, 0.12, a * 0.85, 0.95, b * 0.85, '#4a4a4a'))]); g.translate(x0 + w * 0.28, y, z0 + d * 0.62); tanks.push(g); }
    if (r() < 0.5) { S.box(x0 + w * 0.5, y, z0 + d * 0.8, x0 + w * 0.5 + 0.08, y + 5 + r() * 4, z0 + d * 0.8 + 0.08, '#888d92'); }
  }
  const tanks = [], WALLS = { brick: ['#a5614a', '#8d4f3d', '#b98765', '#7f5a4a', '#c9a27e'], stone: ['#e0d6c2', '#cfc6b5', '#d9cdb8', '#bdb6aa'], stucco: ['#f6d9c4', '#f3efe4', '#cfe5e0', '#f7e3a8', '#f2c3bb', '#dfe6ee'], concrete: ['#d9d5cc', '#c6c5c0', '#e4e0d8'], glass: ['#c4d6e4', '#b2c9c6', '#d5d9de', '#a9bfd4'] };
  let shopNo = 0;
  function building(x0, z0, x1, z1, floors, name) {
    const wall = WALLS[name][Math.floor(r() * WALLS[name].length)], S = soup((x0 + x1) / 2, (z0 + z1) / 2, 'shop'), P = soup((x0 + x1) / 2, (z0 + z1) / 2, 'plain'), G = soup((x0 + x1) / 2, (z0 + z1) / 2, 'sign'), pale = `#${tone.set(wall).lerp(new THREE.Color('#f4f0e6'), 0.5).getHexString()}`;
    for (const [ax, az, bx, bz] of sides(x0, z0, x1, z1)) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 4.4)), dx = (bx - ax) / len, dz = (bz - az) / len, ox = -dz, oz = dx;      // (ox, oz) points out of the wall
      S.quad([ax, 0, az], [bx, 0, bz], [bx, TOP - 0.35, bz], [ax, TOP - 0.35, az], '#ffffff', [shopNo % 4 / 4, 0, shopNo % 4 / 4 + n / 4, 1]);
      for (let i = 0; i < n; i++) {
        const c = (i + 0.5) * (len / n), X = ax + dx * c, Z = az + dz * c, at = (s, y, o) => [X + dx * s + ox * o, y, Z + dz * s + oz * o];
        if ((shopNo + i) % 2 === 0) { const k = shopNo++ % SHOPS.length, u = (k % 2) / 2, v = 1 - (Math.floor(k / 2) + 1) / 8; G.quad(at(-1.7, 3.52, 0.12), at(1.7, 3.52, 0.12), at(1.7, 4.2, 0.12), at(-1.7, 4.2, 0.12), '#fff', [u, v, u + 0.5, v + 0.125]); }
        if (r() < 0.5) { const w = 1.95, col = ['#b8402f', '#2f6a5b', '#23486e', '#d9a23a', '#7a3550'][Math.floor(r() * 5)], stripes = 8; for (let s = 0; s < stripes; s++) { const a = -w + (2 * w * s) / stripes, b = a + (2 * w) / stripes, k = s % 2 ? '#f5efe2' : col; P.quad(at(a, 2.75, 1.25), at(b, 2.75, 1.25), at(b, 3.4, 0.05), at(a, 3.4, 0.05), k); P.quad(at(a, 2.5, 1.26), at(b, 2.5, 1.26), at(b, 2.75, 1.25), at(a, 2.75, 1.25), k); P.quad(at(b, 2.74, 1.24), at(a, 2.74, 1.24), at(a, 3.39, 0.04), at(b, 3.39, 0.04), k); } }
      }
    }
    P.box(x0 - 0.16, TOP - 0.35, z0 - 0.16, x1 + 0.16, TOP, z1 + 0.16, pale, { bottom: true });
    solid({ x0, x1, z0, z1, top: 200, building: true });
    let y = TOP, X0 = x0, X1 = x1, Z0 = z0, Z1 = z1, left = floors;
    const steps = name === 'glass' || floors > 14 ? 3 : 1;
    for (let k = 0; k < steps && left > 0; k++) {
      const n = k === steps - 1 ? left : Math.ceil(left * 0.45), top = shaft(name, X0, Z0, X1, Z1, y, n, wall);
      left -= n; roof(X0, Z0, X1, Z1, top, pale, left <= 0);
      y = top; const s = STYLE[name].bay; if (X1 - X0 > s * 5) { X0 += s; X1 -= s; } if (Z1 - Z0 > s * 4) { Z0 += s; Z1 -= s; }
    }
  }
  const trees = [], palms = [], tufts = [], lamps = [], seats = [], bins = [], parked = [], beds = new Soup();
  const garden = (x0, z0, x1, z1, n) => {
    beds.box(x0, -0.1, z0, x1, 0.07, z1, '#5d7a38'); beds.box(x0 - 0.16, -0.1, z0 - 0.16, x1 + 0.16, 0.05, z0, '#b9b4a8'); beds.box(x0 - 0.16, -0.1, z1, x1 + 0.16, 0.05, z1 + 0.16, '#b9b4a8'); beds.box(x0 - 0.16, -0.1, z0, x0, 0.05, z1, '#b9b4a8'); beds.box(x1, -0.1, z0, x1 + 0.16, 0.05, z1, '#b9b4a8');
    for (let i = 0; i < n; i++) trees.push([lerp(x0 + 1.5, x1 - 1.5, r()), 0.05, lerp(z0 + 1.5, z1 - 1.5, r()), 0.85 + r() * 0.5, r() * TAU]);
    for (let i = 0; i < (L.grass * (x1 - x0) * (z1 - z0)) / 3400; i++) tufts.push([lerp(x0 + 0.1, x1 - 0.1, r()), 0.06, lerp(z0 + 0.1, z1 - 0.1, r()), 0.4 + r() * 0.5, r() * TAU]);
  };
  for (const { i, j, x, z } of blocks) {
    if (i === 0 && j === 0) { for (const s of [-1, 1]) { garden(s > 0 ? 15.5 : -27, -20.5, s > 0 ? 27 : -15.5, 20.5, 6); for (const zz of [-14, 0, 14]) seats.push([s * 14.6, 0, zz, 1, s > 0 ? -PI / 2 : PI / 2]); } for (const s of [-1, 1]) garden(-12, s > 0 ? 15 : -20.5, 12, s > 0 ? 20.5 : -15, 3); continue; }
    if (i === 0 && j === 1) { garden(-26, 44, -5, 84, 4); garden(5, 44, 26, 84, 4); for (let k = 0; k < 8; k++) palms.push([k % 2 ? 3.9 : -3.9, 0, 46 + k * 5, 0.8 + r() * 0.3, r() * TAU]); for (let k = 0; k < 4; k++) seats.push([k % 2 ? 2.6 : -2.6, 0, 50 + k * 9, 1, k % 2 ? -PI / 2 : PI / 2]); continue; }
    const X0 = x - BX + 4.5, X1 = x + BX - 4.5, Z0 = z - BZ + 4.5, Z1 = z + BZ - 4.5, core = Math.hypot(i + 1.6, (j + 2.4) * 1.1), tall = clamp(30 - core * 7.5, 0, 30);
    if (tall > 13) {                                           // downtown: one or two towers
      const two = r() < 0.6, mid = x + (r() - 0.5) * 6, cut = [[X0, two ? mid - 2.5 : X1]]; if (two) cut.push([mid + 2.5, X1]);
      for (const [a, b] of cut) building(a, Z0, b, Z1, Math.round(tall * (0.75 + r() * 0.5)), r() < 0.62 ? 'glass' : r() < 0.5 ? 'stone' : 'concrete');
    } else {
      const n = 2 + Math.floor(r() * 2), beach = j === 1;
      for (let k = 0; k < n; k++) for (const [za, zb] of [[Z0, z - 2.5], [z + 2.5, Z1]]) {
        const a = lerp(X0, X1, k / n) + (k ? 0.02 : 0), b = lerp(X0, X1, (k + 1) / n);
        const name = beach ? 'stucco' : ['brick', 'brick', 'stone', 'concrete', 'stucco'][Math.floor(r() * 5)];
        building(a, za, b, zb, Math.max(2, Math.round(beach ? 3 + r() * 5 : 2 + tall * 0.5 + r() * 3)), name);
      }
    }
    await pause();
  }
  /* ---- along the pavements */
  for (const { x, z, j } of blocks) for (const [ax, az, bx, bz, turn] of sides(x - BX + 1.1, z - BZ + 1.1, x + BX - 1.1, z + BZ - 1.1)) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 9);
    for (let k = 1; k < n; k++) { const px = lerp(ax, bx, k / n), pz = lerp(az, bz, k / n); if (k % 3 === 1) lamps.push([px, 0, pz, 1, turn]); else if (r() < 0.72) (j === 1 ? palms : trees).push([px, 0, pz, 0.72 + r() * 0.25, r() * TAU]); else if (r() < 0.5) bins.push([px, 0, pz, 1, turn]); else seats.push([px, 0, pz, 1, turn + PI]); }
    for (let d = 9; d < len - 11; d += 6) if (r() < 0.62) { const nx = Math.sin(turn), nz = Math.cos(turn), px = ax + ((bx - ax) * d) / len + nx * 2.35, pz = az + ((bz - az) * d) / len + nz * 2.35; if (pz < 100) parked.push([px, LOW, pz, 1, turn + (r() < 0.5 ? PI : 0)]); }
  }
  for (let x = -340; x <= 340; x += 9) { palms.push([x, 0, 114.2, 0.9 + r() * 0.35, r() * TAU]); if (x % 27 === 2 || x % 27 === -7) seats.push([x + 4, 0, 113.6, 1, 0]); if (Math.round(x / 9) % 3 === 0) lamps.push([x + 3, 0, 104.4, 1, PI]); }
  for (let i = 0; i < 70; i++) { const x = (r() - 0.5) * 660, z = 119 + r() * 14; palms.push([x, terrainAt(x, z) - 0.1, z, 0.7 + r() * 0.6, r() * TAU]); }
  for (const t of [...trees, ...palms]) solid({ x: t[0], z: t[2], r: 0.24 * t[3], top: 9 });
  for (const s of seats) solid({ x: s[0], z: s[2], r: 0.5, top: 0.5 });
  for (const s of [...lamps, ...bins]) solid({ x: s[0], z: s[2], r: 0.16, top: 6 });

  scatter(trees, kit.broadleaf(L.leaf), kit.broadleaf(1, true), leafy, { patch: 76 }); await pause();
  scatter(palms, kit.palm(L.leaf), kit.palm(1, true), leafy, { patch: 76 }); await pause();
  if (tufts.length) scatter(tufts, kit.tuft(null), null, lawn, { patch: 26, cast: false, only: 80 });
  const cyl = (a, b, h, n, x, y, z, color) => tinted(new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z), color);
  const slat = '#8a5a35', iron = '#2e3336';
  const bench = fuse([...[0, 1, 2, 3].map((k) => box(1.7, 0.035, 0.09, 0, 0.45, -0.17 + k * 0.115, slat)), ...[0, 1, 2].map((k) => box(1.7, 0.09, 0.03, 0, 0.58 + k * 0.125, -0.25 - k * 0.03, slat)), ...[-0.7, 0.7].flatMap((x) => [box(0.05, 0.45, 0.05, x, 0.22, -0.2, iron), box(0.05, 0.45, 0.05, x, 0.22, 0.17, iron), box(0.05, 0.05, 0.46, x, 0.42, -0.02, iron), box(0.05, 0.5, 0.05, x, 0.68, -0.29, iron), box(0.05, 0.04, 0.4, x, 0.66, -0.03, iron)])]);
  const lamp = fuse([cyl(0.13, 0.17, 0.5, 16, 0, 0.25, 0, iron), cyl(0.05, 0.075, 5.2, 14, 0, 3, 0, iron), tinted(new THREE.TorusGeometry(0.55, 0.035, 8, 16, PI / 2).rotateY(-PI / 2).translate(0, 5.55, 0.55), iron), box(0.2, 0.08, 0.62, 0, 6.1, 0.78, iron)]);
  const bin = fuse([cyl(0.23, 0.2, 0.8, 20, 0, 0.42, 0, '#3d5a4c'), cyl(0.26, 0.26, 0.05, 20, 0, 0.84, 0, iron), ...Array.from({ length: 12 }, (_, k) => box(0.02, 0.7, 0.02, Math.cos((k / 12) * TAU) * 0.23, 0.42, Math.sin((k / 12) * TAU) * 0.23, '#2a4036'))]);
  scatter(seats, bench, null, plain, { patch: 76, only: 160 }); scatter(lamps, lamp, null, metal, { patch: 152, only: 420 }); scatter(bins, bin, null, plain, { patch: 76, only: 120 });
  const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.03, 0.5), new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: night * 6 }), lamps.length);
  lamps.forEach(([x, , z, , t], i) => bulbs.setMatrixAt(i, m4.compose(p4.set(x + Math.sin(t) * 0.78, 6.045, z + Math.cos(t) * 0.78), q4.setFromAxisAngle(Y, t), one))); bulbs.computeBoundingSphere(); add(bulbs);
  if (night) {                                                 // pools of light under the lamps, and four real lights that follow you
    const [cc, c] = paper(128), g = c.createRadialGradient(64, 64, 2, 64, 64, 64); g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#7a7a7a'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: picture(cc), color: new THREE.Color(0xffb866).multiplyScalar(0.2 * night), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), lamps.length);
    lamps.forEach(([x, , z, , t], i) => pools.setMatrixAt(i, m4.makeTranslation(x + Math.sin(t) * 1.5, 0.03, z + Math.cos(t) * 1.5))); pools.computeBoundingSphere(); add(pools, { receive: false, veil: true });
    const real = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffc987, 26 * night, 17, 1.8); group.add(l); return l; });
    let n = 0; updates.push(() => { if (n++ % 15) return; const by = lamps.map((l) => [(l[0] - focus.x) ** 2 + (l[2] - focus.z) ** 2, l]).sort((a, b) => a[0] - b[0]); real.forEach((l, k) => { const [x, , z, , t] = by[k][1]; l.position.set(x + Math.sin(t) * 0.8, 5.8, z + Math.cos(t) * 0.8); }); });
  }
  add(new THREE.Mesh(beds.geometry(), plain));
  for (const [key, s] of soups) if (s.i.length) add(new THREE.Mesh(s.geometry(), M[key.split('|')[0]]), { cast: true });
  if (tanks.length) add(new THREE.Mesh(fuse(tanks), plain), { cast: true });
  await pause();

  /* ---- signals: 0 = traffic along z may go, 1 = along x */
  const CYCLE = 44;
  const phase = (a, b) => (time.value + ((a + b) % 2) * 22) % CYCLE;
  const light = (a, b, axis) => { const t = (phase(a, b) + (axis === 'x' ? 22 : 0)) % CYCLE; return t < 17 ? 2 : t < 19.5 ? 1 : 0; };
  const greenFor = (a, b, axis) => (phase(a, b) + (axis === 'x' ? 22 : 0)) % CYCLE;       // seconds since it turned green
  const posts = [], heads = [];
  for (let a = 0; a < COLS; a++) for (let b = 0; b < ROWS; b++) for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const rx = -dz, rz = dx, x = nodeX(a) + dx * (ROAD + 0.7) + rx * (ROAD + 0.7), z = nodeZ(b) + dz * (ROAD + 0.7) + rz * (ROAD + 0.7);      // far right corner, facing the drivers
    if (Math.abs(nodeX(a) + dx * PX - dx) > 350 && dx) continue;
    posts.push([x, z < 103 ? 0 : 0, z, 1, Math.atan2(-dx, -dz)]); heads.push({ a, b, axis: dx ? 'x' : 'z', x: x - rx * 3.4, z: z - rz * 3.4, fx: -dx, fz: -dz });
    solid({ x, z, r: 0.14, top: 6 });
  }
  const post = fuse([cyl(0.08, 0.11, 5.6, 12, 0, 2.8, 0, '#3a3f42'), box(3.6, 0.09, 0.09, -1.75, 5.45, 0, '#3a3f42'), box(0.36, 1.05, 0.26, -3.4, 5.1, 0, '#1d1f21'), ...[0, 1, 2].map((k) => tinted(new THREE.CylinderGeometry(0.13, 0.13, 0.18, 14, 1, true, 0, PI).rotateX(PI / 2).rotateZ(PI / 2).translate(-3.4, 5.42 - k * 0.32, 0.2), '#141516')), box(0.24, 0.5, 0.2, 0, 2.5, 0.12, '#1d1f21')]);
  scatter(posts, post, null, metal, { patch: 152, only: 360 });
  const lenses = new THREE.InstancedMesh(new THREE.CircleGeometry(0.1, 14), new THREE.MeshBasicMaterial({ toneMapped: true }), heads.length * 3), ON = [new THREE.Color(5, 0.25, 0.12), new THREE.Color(5, 2.2, 0.2), new THREE.Color(0.2, 4, 1.4)], OFF = [new THREE.Color(0.09, 0.012, 0.01), new THREE.Color(0.09, 0.05, 0.01), new THREE.Color(0.01, 0.06, 0.025)];
  heads.forEach((h, i) => { for (let k = 0; k < 3; k++) lenses.setMatrixAt(i * 3 + k, m4.compose(p4.set(h.x + h.fx * 0.24, 5.42 - k * 0.32, h.z + h.fz * 0.24), q4.setFromAxisAngle(Y, Math.atan2(h.fx, h.fz)), one)); });
  const paintLights = () => { let changed = false; heads.forEach((h, i) => { const s = light(h.a, h.b, h.axis); if (h.s === s) return; h.s = s; changed = true; for (let k = 0; k < 3; k++) lenses.setColorAt(i * 3 + k, (k === 0 ? s === 0 : k === 1 ? s === 1 : s === 2) ? ON[k] : OFF[k]); }); if (changed) lenses.instanceColor.needsUpdate = true; };
  paintLights(); lenses.computeBoundingSphere(); add(lenses, { receive: false }); updates.push(paintLights);

  /* ---- cars: the library's own models, each turned into one mesh with paint, glass, lamps and turning wheels */
  const { buildProcedural } = await import('./library-expanded.js?v=thumbs3'), { CARS } = await import('./car-forge.js');
  const kinds = ['family_sedan', 'compact_hatchback', 'suv', 'sports_coupe', 'delivery_van', 'pickup_truck', 'supercar'], COATS = ['#d7dade', '#17191c', '#8e959c', '#7d1f24', '#23497e', '#e9e4d6', '#c9582b', '#2f5a4c', '#d9b03a', '#5b88a8'];
  const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.3 });
  carMat.onBeforeCompile = (s) => {
    s.uniforms.uNight = kit.shared.uNight;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSurf; attribute vec2 aWheel; attribute vec3 aCoat; attribute float aSpin; varying vec4 vSurf; varying vec3 vCoat;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal; mat2 roll = mat2(1.0); if (aWheel.y > 0.0) { float c = cos(aSpin), z = sin(aSpin); roll = mat2(c, -z, z, c); objectNormal.xy = roll * objectNormal.xy; }')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; if (aWheel.y > 0.0) transformed.xy = roll * (position.xy - vec2(aWheel.x, aWheel.y)) + vec2(aWheel.x, aWheel.y); vSurf = aSurf; vCoat = mix(vec3(1.0), aCoat, aSurf.z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vSurf; varying vec3 vCoat; uniform float uNight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vCoat;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vSurf.w * (0.25 + uNight * 5.0);');
  };
  const carGeo = new Map();
  function carShape(id) {
    const spec = CARS[id], root = buildProcedural(id), list = [], v = new THREE.Vector3(), wx = spec.wheels.map((t) => (t - 0.5) * spec.L);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = [o.material].flat()[0], g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld), n = g.attributes.position.count, P = g.attributes.position;
      const paint = m.clearcoat === 1 && m.color.getHex() === spec.hex, glass = m.color.getHex() === 0x1a2330, C = new Float32Array(n * 3), S = new Float32Array(n * 4), Wh = new Float32Array(n * 2), glow = m.emissive?.getHex() > 0 || /lamp|light/i.test(m.name) ? 1 : 0;
      if (!g.attributes.normal) g.computeVertexNormals();
      for (let i = 0; i < n; i += 3) {
        v.set((P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3);
        const w = wx.find((x) => Math.hypot(v.x - x, v.y - spec.wr) < spec.wr + 0.012 && Math.abs(v.z) > spec.W / 2 - 0.34);
        for (let k = i; k < i + 3; k++) { if (paint) C.set([1, 1, 1], k * 3); else m.color.toArray(C, k * 3); S.set([paint ? 0.2 : glass ? 0.05 : m.roughness, paint ? 0.25 : glass ? 0.3 : m.metalness, paint ? 1 : 0, glow], k * 4); if (w !== undefined && !paint) Wh.set([w, spec.wr], k * 2); }
      }
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(S, 4)); g.setAttribute('aWheel', new THREE.BufferAttribute(Wh, 2));
      list.push(g);
    });
    return fuse(list);
  }
  const fleet = (id, n, lite = false) => {
    const base = carGeo.get(id)[lite ? 1 : 0], g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
    const coat = new Float32Array(n * 3); for (let i = 0; i < n; i++) tone.set(id === 'delivery_van' && r() < 0.6 ? '#eceef0' : COATS[Math.floor(r() * COATS.length)]).toArray(coat, i * 3);
    g.boundingSphere = base.boundingSphere; g.setIndex(base.index);
    g.setAttribute('aCoat', new THREE.InstancedBufferAttribute(coat, 3)); g.setAttribute('aSpin', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    return new THREE.InstancedMesh(g, carMat, n);
  };
  const finish = (g) => { const S = g.attributes.aSurf.array, W = g.attributes.aWheel.array, C = g.attributes.color.array; return (i) => S[i * 4 + 2] * 1000 + (W[i * 2 + 1] ? (W[i * 2] > 0 ? 200 : 100) : 0) + Math.round(S[i * 4] * 3) * 10 + Math.round(C[i * 3] * 3); };
  const coarse = (g) => { const W = g.attributes.aWheel.array; return (i) => (W[i * 2 + 1] ? 0.12 : 0.17); };       // wheels keep more of their shape
  for (const id of kinds) { const full = carShape(id); carGeo.set(id, [full, lighten(full, coarse(full), finish(full))]); for (const g of carGeo.get(id)) g.computeBoundingSphere(); await pause(); }
  const coat = (id) => tone.set(id === 'delivery_van' && r() < 0.6 ? '#eceef0' : COATS[Math.floor(r() * COATS.length)]).toArray();
  // moving things keep two meshes, full and light; each frame everyone is drawn in the one that suits their distance
  // what is behind you, or too far to make out, is not drawn at all
  const eye = app.camera.position, ahead = new THREE.Vector3();
  updates.push(() => { app.camera.getWorldDirection(ahead); if (Math.abs(ahead.y) > 0.8) ahead.set(0, 0, 0); else ahead.setY(0).normalize(); });
  const pair = (full, lite, far) => { const both = [full, lite]; for (const m of both) { m.frustumCulled = false; add(m, { cast: true }); } return { both, clear() { full.count = lite.count = 0; }, next(x, z) { const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz); if (d > far || dx * ahead.x + dz * ahead.z < -9) return null; const m = both[d < L.fine ? 0 : 1]; return [m, m.count++]; }, done(...names) { for (const m of both) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; for (const k of names) m.geometry.attributes[k].needsUpdate = true; } } }; };
  const stands = new Map();                                    // parked cars, in patches
  for (const p of parked) { const id = kinds[Math.floor(r() * kinds.length)], key = `${id}|${Math.floor((p[0] + 38) / 76)}|${Math.floor((p[2] + 32) / 32)}`; if (!stands.has(key)) stands.set(key, []); stands.get(key).push(p); const s = CARS[id], along = Math.abs(Math.cos(p[4])) > 0.5, hx = (along ? s.L : s.W) / 2, hz = (along ? s.W : s.L) / 2; solid({ x0: p[0] - hx, x1: p[0] + hx, z0: p[2] - hz, z1: p[2] + hz, top: 1.4 }); }
  for (const [key, list] of stands) { const id = key.split('|')[0], [near, far] = [false, true].map((lite) => { const m = fleet(id, list.length, lite); list.forEach(([x, y, z, , t], i) => m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(Y, t), one))); m.computeBoundingSphere(); return add(m, { cast: true }); }); far.geometry.setAttribute('aCoat', near.geometry.attributes.aCoat); lods.push({ x: near.boundingSphere.center.x, z: near.boundingSphere.center.z, r: near.boundingSphere.radius, near, far, reach: L.fine, limit: 90 + L.near * 2 }); }

  /* traffic */
  const cars = [], runs = kinds.map((id) => ({ id, list: [] })), valid = (a, b) => a >= 0 && a < COLS && b >= 0 && b < ROWS;
  for (let tries = 0; cars.length < L.cars && tries < 2000; tries++) {
    const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(r() * 4)], a = Math.floor(r() * COLS), b = Math.floor(r() * ROWS), len = dir[0] ? PX : PZ, d = lerp(16, len - 12, r());
    if (!valid(a - dir[0], b - dir[1])) continue;
    const k = Math.floor(r() * kinds.length), c = { dx: dir[0], dz: dir[1], a, b, d, v: 6, top: 9 + r() * 4, spec: CARS[kinds[k]], turn: null, x: 0, z: 0, yaw: 0, spin: 0, stuck: 0 };
    c.coat = coat(kinds[k]); place(c); if (cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 9)) continue;
    c.slot = runs[k].list.length; runs[k].list.push(c); cars.push(c);
  }
  function place(c) { c.x = nodeX(c.a) - c.dx * c.d - c.dz * LANE; c.z = nodeZ(c.b) - c.dz * c.d + c.dx * LANE; c.hx = c.dx; c.hz = c.dz; }
  for (const run of runs) { if (!run.list.length) continue; run.pair = pair(fleet(run.id, run.list.length), fleet(run.id, run.list.length, true), 140 + L.near * 3); }
  const people = [];
  function blocked(c) {                                        // clear road ahead, in metres
    let gap = 60;
    const test = (x, z, len, wide) => { const ox = x - c.x, oz = z - c.z, f = ox * c.hx + oz * c.hz; if (f < 0.5 || f > 40) return; const s = Math.abs(-ox * c.hz + oz * c.hx); if (s < wide) gap = Math.min(gap, f - len - c.spec.L / 2); };
    for (const o of cars) if (o !== c && (c.stuck < 7 || o.hx * c.hx + o.hz * c.hz > 0.7) && o.hx * c.hx + o.hz * c.hz > -0.4) test(o.x, o.z, o.spec.L / 2, 1.7);
    for (const p of people) if (p.cross) test(p.x, p.z, 1, 1.9);
    if (app.walking && focus.y < 4) test(focus.x, focus.z, 1.2, 1.6);
    const ride = app.openMap?.rider; if (app.openMap?.driving && ride) test(ride.x, ride.z, 2.4, 2);
    return gap;
  }
  updates.push((dt) => {
    dt = Math.min(dt, 0.05);
    for (const c of cars) {
      let gap = blocked(c), want = c.top;
      if (!c.turn) { const stop = c.d - 14.2, s = light(c.a, c.b, c.dx ? 'x' : 'z'); if (stop > -0.8 && (s === 0 || (s === 1 && stop > 6))) gap = Math.min(gap, stop + 0.4); if (c.d < 26) want = Math.min(want, 7.5); } else want = c.turn.bend ? 4.6 : 8;
      want = Math.min(want, Math.max(0, (gap - 1.6) * 0.85));
      c.v += clamp(want - c.v, -9 * dt, 2.6 * dt); if (c.v < 0.05 && want < 0.05) c.v = 0;
      c.stuck = c.v < 0.2 ? c.stuck + dt : 0;
      const step = c.v * dt; c.spin -= step / c.spec.wr;
      if (c.turn) {
        const t = c.turn; t.u += step / t.len; const u = Math.min(1, t.u), q = 1 - u;
        c.x = q * q * t.p[0] + 2 * q * u * t.p[2] + u * u * t.p[4]; c.z = q * q * t.p[1] + 2 * q * u * t.p[3] + u * u * t.p[5];
        const hx = q * (t.p[2] - t.p[0]) + u * (t.p[4] - t.p[2]), hz = q * (t.p[3] - t.p[1]) + u * (t.p[5] - t.p[3]), l = Math.hypot(hx, hz) || 1; c.hx = hx / l; c.hz = hz / l;
        if (u >= 1) { [c.dx, c.dz] = t.next; c.a += c.dx; c.b += c.dz; c.d = (c.dx ? PX : PZ) - 9; c.turn = null; place(c); }
      } else {
        c.d -= step;
        if (c.d <= 9) {
          const ways = [[c.dx, c.dz], [c.dx, c.dz], [-c.dz, c.dx], [c.dz, -c.dx]].filter(([x, z]) => valid(c.a + x, c.b + z)), next = ways[Math.floor(Math.random() * ways.length)] ?? [-c.dx, -c.dz], X = nodeX(c.a), Z = nodeZ(c.b), bend = next[0] !== c.dx || next[1] !== c.dz;
          place(c);
          const e = [X + next[0] * 9 - next[1] * LANE, Z + next[1] * 9 + next[0] * LANE], m = bend ? [X - c.dz * LANE - next[1] * LANE, Z + c.dx * LANE + next[0] * LANE] : [(c.x + e[0]) / 2, (c.z + e[1]) / 2];
          c.turn = { u: 0, next, bend, p: [c.x, c.z, ...m, ...e], len: bend ? (Math.hypot(m[0] - c.x, m[1] - c.z) + Math.hypot(e[0] - m[0], e[1] - m[1])) * 0.82 : 18 };
        } else place(c);
      }
    }
    for (const run of runs) if (run.pair) { run.pair.clear(); for (const c of run.list) { const spot = run.pair.next(c.x, c.z); if (!spot) continue; const [m, k] = spot, A = m.geometry.attributes; m.setMatrixAt(k, m4.compose(p4.set(c.x, LOW, c.z), q4.setFromAxisAngle(Y, Math.atan2(-c.hz, c.hx)), one)); A.aSpin.setX(k, c.spin); A.aCoat.setXYZ(k, ...c.coat); } run.pair.done('aSpin', 'aCoat'); }
  });

  /* ---- people */
  const H = window.TechSparxHumans;
  if (H?.crowdFigure) {
    const clip = H.crowdClip(48), tex = new THREE.DataTexture(clip.data, clip.width, clip.height, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
    const uClip = { value: tex };
    const head = `attribute vec4 aBone; attribute vec4 aWeight; attribute vec2 aGait; uniform sampler2D uClip;
      mat4 boneAt(float b, int row) { int k = int(b + 0.5) * 3; vec4 x = texelFetch(uClip, ivec2(k, row), 0), y = texelFetch(uClip, ivec2(k + 1, row), 0), z = texelFetch(uClip, ivec2(k + 2, row), 0); return mat4(x.x, y.x, z.x, 0.0, x.y, y.y, z.y, 0.0, x.z, y.z, z.z, 0.0, x.w, y.w, z.w, 1.0); }
      mat4 skinAt(int row) { return boneAt(aBone.x, row) * aWeight.x + boneAt(aBone.y, row) * aWeight.y + boneAt(aBone.z, row) * aWeight.z + boneAt(aBone.w, row) * aWeight.w; }`;
    const body = `int row = int(mod(aGait.x, 1.0) * ${clip.frames}.0) % ${clip.frames}; mat4 skin = skinAt(${clip.frames}) * (1.0 - aGait.y) + skinAt(row) * aGait.y;`;
    const patch = (m, normals) => { m.onBeforeCompile = (s) => { s.uniforms.uClip = uClip; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`); if (normals) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `${body}\nvec3 objectNormal = mat3(skin) * normal;`).replace('#include <begin_vertex>', 'vec3 transformed = (skin * vec4(position, 1.0)).xyz;'); else s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `${body}\nvec3 transformed = (skin * vec4(position, 1.0)).xyz;`); }; m.customProgramCacheKey = () => `crowd${normals}`; return m; };
    const skinMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }), true), depthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false);
    skinMat.userData.extraTextures = [tex];
    const per = Math.ceil(L.people / L.looks), looks = [];
    for (let k = 0; k < L.looks; k++) {
      const person = H.newcomer(k % 6 === 5 ? 'child' : 'adult'), full = H.crowdFigure(person), C = full.attributes.color.array, lite = lighten(full, 0.045, (i) => Math.round(C[i * 3] * 5) * 10 + Math.round(C[i * 3 + 2] * 5));
      const [a, b] = [full, lite].map((g) => { g.setAttribute('aGait', new THREE.InstancedBufferAttribute(new Float32Array(per * 2), 2)); const m = new THREE.InstancedMesh(g, skinMat, per); m.customDepthMaterial = depthMat; return m; });
      looks.push({ pair: pair(a, b, 70 + L.near), person, size: H.sizeOf(person) });
      await pause();
    }
    const corner = (p) => [p.i * PX + p.cx * (BX - 2) + p.side * 0.8 * p.cx, p.j * PZ + p.cz * (BZ - 2) + p.side * 0.8 * p.cz];
    const settle = (p, near) => {                              // put someone on a corner of a block that is around, but not in your face
      for (let n = 0; n < 40; n++) {
        p.i = clamp(Math.round(focus.x / PX + (Math.random() - 0.5) * 3.4), -4, 4); p.j = clamp(Math.round(focus.z / PZ + (Math.random() - 0.5) * 3.4), -4, 1); p.cx = Math.random() < 0.5 ? 1 : -1; p.cz = Math.random() < 0.5 ? 1 : -1;
        const [x, z] = corner(p), d = Math.hypot(x - focus.x, z - focus.z); if (d > (near ? 6 : 45) && d < 135) break;
      }
      [p.x, p.z] = corner(p); p.cross = false; p.wait = 0; aim(p);
      if (near) { const t = Math.random(); p.x = lerp(p.x, p.tx, t); p.z = lerp(p.z, p.tz, t); if (p.cross) { p.x = p.tx; p.z = p.tz; p.cross = false; } }
    };
    const options = (p) => { const list = [{ cx: -p.cx }, { cz: -p.cz }, { cx: -p.cx }, { cz: -p.cz }]; if (Math.abs(p.i + p.cx) <= 4) list.push({ i: p.i + p.cx, cx: -p.cx, axis: 'x' }); if (p.j + p.cz <= 1 && p.j + p.cz >= -4) list.push({ j: p.j + p.cz, cz: -p.cz, axis: 'z' }); return list; };
    function aim(p) {
      const back = p.last, list = options(p).filter((o) => !(back && (o.i ?? p.i) === back.i && (o.j ?? p.j) === back.j && (o.cx ?? p.cx) === back.cx && (o.cz ?? p.cz) === back.cz)), o = list[Math.floor(Math.random() * list.length)], node = [p.i + 4 + (p.cx > 0 ? 1 : 0), p.j + 4 + (p.cz > 0 ? 1 : 0)];
      p.last = { i: p.i, j: p.j, cx: p.cx, cz: p.cz };
      p.i = o.i ?? p.i; p.j = o.j ?? p.j; p.cx = o.cx ?? p.cx; p.cz = o.cz ?? p.cz; p.need = o.axis ? [...node, o.axis] : null;
      [p.tx, p.tz] = corner(p);
    }
    for (let k = 0; k < L.people; k++) {
      const look = looks[k % L.looks], p = { look, side: Math.random() * 2 - 1, pace: 1.05 + Math.random() * 0.55, phase: Math.random(), w: 1, yaw: 0, off: 0, x: 0, z: 0, talk: 0, last: null, id: -1 - k };
      p.persona = { ...H.newcomer(look.person.kind).persona, face: look.person.persona.face };
      settle(p, true); people.push(p);
    }
    const eul = Y, sc = new THREE.Vector3();
    updates.push((dt) => {
      dt = Math.min(dt, 0.05);
      const you = app.walking && focus.y < 5 ? focus : null, ride = app.openMap?.driving ? app.openMap.rider : null;
      for (const l of looks) l.pair.clear();
      for (const p of people) {
        if (Math.hypot(p.x - focus.x, p.z - focus.z) > 150) settle(p, false);
        let dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz), go = p.pace;
        if (p.talk > 0) { p.talk -= dt; go = 0; }
        else if (p.need) { const t = greenFor(...p.need); if (t < 5 && !p.cross) p.cross = true; if (!p.cross) go = 0; else go = Math.max(go, 1.5); }      // cross only at the start of a green light
        if (d < 0.25 && p.talk <= 0) { p.cross = false; p.need = null; aim(p); dx = p.tx - p.x; dz = p.tz - p.z; d = Math.hypot(dx, dz); go = 0; }
        dx /= d || 1; dz /= d || 1;
        // step round you and round each other
        let push = 0;
        const avoid = (x, z, room) => { const ox = x - p.x, oz = z - p.z, f = ox * dx + oz * dz, s = -ox * dz + oz * dx, k = Math.hypot(ox, oz); if (k < room && f > -0.3 && Math.abs(s) < 0.75) { push += (s > 0 ? -1 : 1) * (1 - k / room) * 1.5; if (k < 0.75 && f > 0) go *= 0.35; } };
        if (go) { if (you) avoid(you.x, you.z, 2.6); if (ride) avoid(ride.x, ride.z, 5); for (const o of people) if (o !== p && Math.abs(o.x - p.x) < 2 && Math.abs(o.z - p.z) < 2) avoid(o.x, o.z, 1.8); }
        const px = p.x, pz = p.z;
        if (go) { p.x += (dx * go - dz * push) * dt; p.z += (dz * go + dx * push) * dt; }
        if (you) { const ox = p.x - you.x, oz = p.z - you.z, k = Math.hypot(ox, oz); if (k < 0.5 && k > 0.01) { p.x = you.x + (ox / k) * 0.5; p.z = you.z + (oz / k) * 0.5; } }
        const mx = p.x - px, mz = p.z - pz, moved = Math.hypot(mx, mz), v = moved / Math.max(dt, 1e-4), unit = p.look.size;
        p.phase += moved / (clip.stride * unit); p.w = lerp(p.w, v > 0.15 ? 1 : 0, 1 - Math.exp(-7 * dt));
        const want = p.talk > 0 && you ? Math.atan2(you.x - p.x, you.z - p.z) : v > 0.15 ? Math.atan2(mx, mz) : p.yaw; p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-6 * dt));
        const y = groundAt(p.x, p.z), spot = p.look.pair.next(p.x, p.z);
        p.y = lerp(p.y ?? y, y, 1 - Math.exp(-14 * dt));
        if (!spot) continue;
        const [mesh, slot] = spot;
        mesh.setMatrixAt(slot, m4.compose(p4.set(p.x, p.y, p.z), q4.setFromAxisAngle(eul, p.yaw), sc.setScalar(unit))); mesh.geometry.attributes.aGait.setXY(slot, p.phase, p.w);
      }
      for (const l of looks) l.pair.done('aGait');
    });
  }

  /* ---- the seafront: a pier with a big wheel, parasols and boats */
  const PIER = { x0: 144, x1: 158, z0: 112, z1: 262, y: 1.6 }, deckAt = (z) => PIER.y * smooth(PIER.z0, PIER.z0 + 14, z);
  {
    const S = new Soup(), n = 150;
    for (let k = 0; k < n; k++) { const a = lerp(PIER.z0, PIER.z1, k / n), b = lerp(PIER.z0, PIER.z1, (k + 1) / n) - 0.03, ya = deckAt(a) + 0.01, yb = deckAt(b) + 0.01, c = `#${tone.set('#a98a66').multiplyScalar(0.8 + r() * 0.35).getHexString()}`; S.quad([PIER.x0, yb, b], [PIER.x1, yb, b], [PIER.x1, ya, a], [PIER.x0, ya, a], c); S.quad([PIER.x0, yb - 0.25, b], [PIER.x0, yb, b], [PIER.x0, ya, a], [PIER.x0, ya - 0.25, a], c); S.quad([PIER.x1, ya - 0.25, a], [PIER.x1, ya, a], [PIER.x1, yb, b], [PIER.x1, yb - 0.25, b], c); }
    for (let z = PIER.z0 + 4; z < PIER.z1; z += 5) for (const x of [PIER.x0 + 0.5, PIER.x1 - 0.5]) { const y = deckAt(z); S.box(x - 0.2, -9, z - 0.2, x + 0.2, y - 0.1, z + 0.2, '#5a4a3c'); S.box(x - 0.05, y, z - 0.05, x + 0.05, y + 1.1, z + 0.05, '#e9e6de'); }
    for (const x of [PIER.x0 + 0.5, PIER.x1 - 0.5]) for (const h of [0.55, 1.08]) for (let z = PIER.z0 + 4; z < PIER.z1 - 5; z += 5) S.quad([x, deckAt(z + 5) + h, z + 5], [x, deckAt(z + 5) + h + 0.06, z + 5], [x, deckAt(z) + h + 0.06, z], [x, deckAt(z) + h, z], '#e9e6de');
    add(new THREE.Mesh(S.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })), { cast: true });
    for (const x of [PIER.x0 + 0.5, PIER.x1 - 0.5]) solid({ x0: x - 0.08, x1: x + 0.08, z0: PIER.z0 + 12, z1: PIER.z1, top: 2.8, base: 0.9 });
    solid({ x0: PIER.x0, x1: PIER.x1, z0: PIER.z1 - 0.3, z1: PIER.z1, top: 2.8, base: 0.9 });
    const wheel = new THREE.Group(), R = 17, bars = [], N = 20, white = '#f2f4f6';
    for (const z of [-1.1, 1.1]) { bars.push(tinted(new THREE.TorusGeometry(R, 0.17, 10, 120).translate(0, 0, z), white), tinted(new THREE.TorusGeometry(R * 0.72, 0.08, 8, 90).translate(0, 0, z), white)); for (let k = 0; k < N; k++) bars.push(tinted(new THREE.CylinderGeometry(0.055, 0.055, R, 8).translate(0, R / 2, 0).rotateZ((k / N) * TAU).translate(0, 0, z), white)); }
    for (let k = 0; k < N; k++) bars.push(tinted(new THREE.CylinderGeometry(0.06, 0.06, 2.3, 8).rotateX(PI / 2).translate(Math.sin((k / N) * TAU) * R, Math.cos((k / N) * TAU) * R, 0), white));
    bars.push(tinted(new THREE.CylinderGeometry(0.7, 0.7, 3.2, 28).rotateX(PI / 2), '#d6463c'));
    wheel.add(new THREE.Mesh(fuse(bars), metal));
    const cabin = fuse([tinted(new THREE.CylinderGeometry(0.95, 0.8, 0.95, 24, 1).translate(0, -1.75, 0), '#ffffff'), tinted(new THREE.ConeGeometry(1.15, 0.6, 24).translate(0, -0.15, 0), '#ffffff'), ...[0, 1, 2, 3].map((k) => tinted(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 6).translate(Math.cos(k * 1.57) * 0.85, -0.85, Math.sin(k * 1.57) * 0.85), '#dddddd'))]), cabins = new THREE.InstancedMesh(cabin, plain, N), hues = ['#e4574c', '#f2b63d', '#3f9fb5', '#6bb06a', '#8a6cc0'];
    for (let k = 0; k < N; k++) cabins.setColorAt(k, tone.set(hues[k % 5]));
    const legs = []; for (const z of [-2, 2]) for (const s of [-1, 1]) legs.push(limbBar([s * 8, 0, z * 1.4], [0, R + 2.6, z], 0.32));
    wheel.position.set(151, PIER.y + R + 2.6, 236); wheel.rotation.y = PI / 2;
    for (const o of [wheel.children[0], cabins]) { o.castShadow = o.receiveShadow = true; o.raycast = () => {}; o.frustumCulled = false; }
    const still = new THREE.Group(); still.position.copy(wheel.position).setY(PIER.y); still.rotation.y = PI / 2; const stand = new THREE.Mesh(fuse(legs), metal); stand.castShadow = true; stand.raycast = () => {}; still.add(stand, cabins); cabins.position.y = R + 2.6;
    group.add(wheel, still);
    let turn = 0; updates.push((dt) => { turn += dt * 0.055; wheel.children[0].rotation.z = -turn; for (let k = 0; k < N; k++) { const a = (k / N) * TAU + turn; cabins.setMatrixAt(k, m4.makeTranslation(Math.sin(a) * R, Math.cos(a) * R, 0)); } cabins.instanceMatrix.needsUpdate = true; });
    for (const s of [-1, 1]) solid({ x: 151, z: 236 + s * 8, r: 0.5, top: 20 });

    const shade = [], folds = 16; for (let k = 0; k < folds; k++) { const a = (k / folds) * TAU, b = ((k + 1) / folds) * TAU, q = new Soup(), c = k % 2 ? '#fbf7ee' : '#ffffff'; q.quad([Math.cos(b) * 1.35, 1.95, Math.sin(b) * 1.35], [Math.cos(a) * 1.35, 1.95, Math.sin(a) * 1.35], [0, 2.45, 0], [0, 2.45, 0], k % 2 ? c : '#d9705a'); shade.push(q.geometry()); }
    const parasol = fuse([...shade, cyl(0.025, 0.025, 2.5, 8, 0, 1.2, 0, '#e8e2d4'), box(0.62, 0.06, 1.7, 1.05, 0.3, 0.1, '#f4f1ea'), box(0.62, 0.06, 0.7, 1.05, 0.52, -0.95, '#f4f1ea').rotateX(0), ...[[0.8, 0.8], [1.3, 0.8], [0.8, -0.6], [1.3, -0.6]].map(([x, z]) => box(0.05, 0.3, 0.05, x, 0.15, z, '#b98d5b'))]);
    const spots = []; for (let i = 0; i < 90; i++) { const x = (r() - 0.5) * 640, z = 134 + r() * 20; if (x > 138 && x < 164) continue; spots.push([x, terrainAt(x, z) - 0.03, z, 1, r() * 0.6 - 0.3]); }
    const cloth = plain.clone(); cloth.side = THREE.DoubleSide; scatter(spots, parasol, null, cloth, { patch: 90, only: 320 });
    const hull = new THREE.SphereGeometry(1, 32, 16, 0, TAU, PI / 2, PI / 2).scale(0.95, 0.9, 3.6), P = hull.attributes.position; for (let i = 0; i < P.count; i++) { const z = P.getZ(i) / 3.6; P.setX(i, P.getX(i) * (z < 0 ? 1 : 1 - z * z * 0.35)); } hull.computeVertexNormals();
    const sail = new Soup(); for (const [a, b, c] of [[[0, 1.2, -0.2], [0, 1.3, -3.1], [0, 9, -0.2]], [[0, 1.1, 0.1], [0, 1.0, 3.3], [0, 7.6, 0.1]]]) sail.quad(a, b, c, c, '#fbfaf5');
    const boat = fuse([tinted(hull, '#f7f7f5', (x, y) => (y < -0.55 ? 0.35 : 1)), tinted(new THREE.CircleGeometry(1, 32).rotateX(-PI / 2).scale(0.9, 1, 3.5).translate(0, 0.01, 0), '#b9885a'), box(0.9, 0.5, 1.7, 0, 0.25, -0.4, '#f2efe8'), cyl(0.05, 0.07, 9.4, 10, 0, 4.7, 0, '#d8dadc'), box(0.06, 0.06, 3.1, 0, 1.15, -1.6, '#d8dadc'), sail.geometry()]);
    const boats = new THREE.InstancedMesh(boat, cloth, 14), at = Array.from({ length: 14 }, () => [(r() - 0.5) * 900, 250 + r() * 420, r() * TAU, 0.9 + r() * 0.8, r() * 9]); boats.frustumCulled = false; add(boats, { cast: false });
    const eu = new THREE.Euler(); updates.push(() => { const t = time.value; at.forEach(([x, z, a, k, f], i) => boats.setMatrixAt(i, m4.compose(p4.set(x + Math.sin(a) * ((t * 0.7) % 200), kit.sea + 0.25 + Math.sin(t * 0.9 + f) * 0.14, z + Math.cos(a) * ((t * 0.7) % 200) * 0.4), q4.setFromEuler(eu.set(Math.sin(t * 0.8 + f) * 0.04, a, Math.sin(t * 0.6 + f) * 0.08)), new THREE.Vector3(k, k, k)))); boats.instanceMatrix.needsUpdate = true; });
  }
  function limbBar(a, b, w) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(w * 0.7, w, d.length(), 14); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return tinted(g, '#e8ebee'); }

  function groundAt(x, z, y = Infinity) {
    if (x > PIER.x0 && x < PIER.x1 && z > PIER.z0 && z < PIER.z1) { const d = deckAt(z); if (y > d - 0.7) return d; }
    if (Math.abs(x) > 349 || z < -295 || z > 116.5) return terrainAt(x, z);
    if (z >= 103) return 0;
    const bx = Math.abs(x - Math.round(x / PX) * PX), bz = Math.abs(z - Math.round(z / PZ) * PZ);
    return bx <= BX && bz <= BZ ? 0 : LOW;
  }
  /* ---- a car for you, bumping into traffic, and talking to passers-by */
  let mine = null;
  function playerCar() {
    const id = 'sports_coupe';
    if (!mine) { mine = fleet(id, 1); mine.frustumCulled = false; mine.geometry.attributes.aCoat.setXYZ(0, 0.72, 0.045, 0.035); add(mine, { cast: true }); mine.matrixAutoUpdate = true; }
    mine.visible = true;
    const e = new THREE.Euler(0, 0, 0, 'YZX');
    return { start: [-14, nodeZ(5) + LANE, 0], hide() { mine.visible = false; }, place(x, y, z, yaw, pitch, roll, spin) { mine.setMatrixAt(0, m4.compose(p4.set(x, y, z), q4.setFromEuler(e.set(-roll, yaw, pitch)), one)); mine.instanceMatrix.needsUpdate = true; mine.geometry.attributes.aSpin.setX(0, -spin); mine.geometry.attributes.aSpin.needsUpdate = true; } };
  }
  function bump(at, rad) {
    for (const c of cars) for (const s of [1.2, -1.2]) { const x = c.x + c.hx * s, z = c.z + c.hz * s, dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz), m = rad + 0.95; if (d < m && d > 1e-3) { at.x = x + (dx / d) * m; at.z = z + (dz / d) * m; c.v = 0; return c; } }
    for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d < rad + 0.6 && d > 1e-3) { p.x = at.x + (dx / d) * (rad + 0.7); p.z = at.z + (dz / d) * (rad + 0.7); } }      // people jump clear
    return null;
  }
  function partner(at, yaw) { let best = null, score = 0.35; for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d > 2.6) continue; const s = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / Math.max(d, 0.01) - d * 0.12; if (s > score && !p.cross) { score = s; best = p; } } return best; }
  // someone the voice and subtitle code can treat like any other person
  const stand = (p) => ({ position: new THREE.Vector3(p.x, 0.9, p.z), userData: { id: p.id, person: { ...p.look.person, persona: p.persona } } });
  return { groundAt, cars, people, playerCar, bump, partner, stand, light };
}
