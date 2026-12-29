// Sparx Bay: the streets, buildings, traffic and people of the coastal city map (open-world.js).
//   Streets      9 x 6 blocks with raised kerbs, crossings, signals, lamps, benches, trees and parked cars
//   Buildings    five facade styles; near you every window gets a real frame, sill, balcony or fin, further away a painted one
//   Traffic      cars keep their lane and distance, stop at red lights and for people, and choose their own way at each corner
//   People       the same sculpted figures as in the People tab, walking on the graphics card; they keep to the pavement,
//                wait for the lights, step round you, and stop to talk when you press E
// Every name on a sign is made up for TechSparx.

import * as THREE from 'three';
import { clamp, lerp, smooth, rng, tinted, fuse, noise, faces } from './open-world.js';
import { rooms, stock, shopBay, FITTINGS } from './facades.js';

const { PI } = Math, TAU = PI * 2;
const PX = 76, PZ = 64, BX = 31, BZ = 25, ROAD = 7, LOW = -0.15, LANE = 1.9, COLS = 10, ROWS = 7;
const nodeX = (a) => (a - 4.5) * PX, nodeZ = (b) => (b - 4.5) * PZ;
export const SHOPS = ['SOL BAKERY', 'MARLOW BOOKS', 'JUNIPER CAFE', 'BLUE HERON DIVE', 'KITE & CO', 'THE PALM ROOM', 'NORTHSIDE RECORDS', 'LUNA LAUNDRY', 'HARBOR HARDWARE', 'FERRO CYCLES', 'MANGO STAND', "ADA'S FLOWERS", 'PIXEL REPAIR', 'TIDAL YOGA', 'COPPER POT', 'LITTLE REEF'];

/* ------------------------------------------------------------ painted surfaces */

export const paper = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
export const picture = (c, color = true) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t; };
export const grit = (x, w, h, n, r, a = 0.06) => { for (let i = 0; i < n; i++) { const v = r() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${r() * a})`; x.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } };

// One picture covers 4 windows by 4 floors. Colour, height and shine are painted together so they always line up.
export const STYLE = {
  brick: { wall: '#ffffff', bricks: true, win: [0.26, 0.2, 0.48, 0.6], panes: [2, 2], frame: '#ece6da', bay: 3.3 },
  stone: { wall: '#ffffff', blocks: true, win: [0.24, 0.14, 0.52, 0.7], panes: [2, 3], frame: '#4a4a48', bay: 3.6 },
  stucco: { wall: '#ffffff', win: [0.16, 0.06, 0.68, 0.76], panes: [2, 1], frame: '#f7f7f4', bay: 4, balcony: true },
  concrete: { wall: '#f0eeea', win: [0.05, 0.26, 0.9, 0.52], panes: [3, 1], frame: '#33373c', bay: 4 },
  glass: { wall: '#5e666e', win: [0.02, 0.03, 0.96, 0.92], panes: [2, 1], frame: '#717a83', bay: 3 },
};
export function facade(name, night) {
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
export function shopFront(night) {                                    // 4 shops side by side, glass from knee height
  const [cc, c] = paper(2048, 512), [mc, m] = paper(2048, 512), [ec, e] = paper(1024, 256), r = rng(77);
  c.fillStyle = '#e9e5dd'; c.fillRect(0, 0, 2048, 512); m.fillStyle = 'rgb(255,200,0)'; m.fillRect(0, 0, 2048, 512); e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 4; i++) {
    const x = i * 512 + 26, w = 460, trim = ['#22302c', '#3a2620', '#1f2a3c', '#2c2c2e'][i];
    c.fillStyle = trim; c.fillRect(x, 96, w, 416); m.fillStyle = 'rgb(255,110,30)'; m.fillRect(x, 96, w, 416);
    for (const [px, pw, py, ph] of [[14, 150, 112, 340], [174, 112, 112, 392], [296, 150, 112, 340]]) {
      const g = c.createLinearGradient(0, py, 0, py + ph); g.addColorStop(0, '#5b5148'); g.addColorStop(0.5, '#3a332d'); g.addColorStop(1, '#1d1a17'); c.fillStyle = g; c.fillRect(x + px, py, pw, ph);
      m.fillStyle = 'rgb(255,16,40)'; m.fillRect(x + px, py, pw, ph);
      const eg = e.createLinearGradient(0, py / 2, 0, (py + ph) / 2); eg.addColorStop(0, '#ffe2b0'); eg.addColorStop(1, '#8a5a2a'); e.fillStyle = eg; e.fillRect((x + px) / 2, py / 2, pw / 2, ph / 2);
      const s = c.createLinearGradient(x + px, py, x + px + pw, py + ph); s.addColorStop(0, 'rgba(190,215,235,.35)'); s.addColorStop(0.4, 'rgba(190,215,235,.05)'); s.addColorStop(1, 'rgba(190,215,235,0)'); c.fillStyle = s; c.fillRect(x + px, py, pw, ph);
    }
    c.fillStyle = '#d8b46a'; c.fillRect(x + 270, 330, 6, 60);
    e.fillStyle = '#1a120a'; for (const px of [168, 290]) e.fillRect((x + px) / 2, 56, 3, 196);
  }
  grit(c, 2048, 512, 9000, r, 0.05);
  return new THREE.MeshStandardMaterial({ vertexColors: true, map: picture(cc), roughnessMap: picture(mc, false), metalnessMap: picture(mc, false), roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: picture(ec), emissiveIntensity: 0.12 + night * 1.0 });
}
function roadPaint(cross) {                                    // a street from kerb to kerb; asphalt with patches, joints and markings
  const W = 1024, H = cross ? 1024 : 4096, [cc, c] = paper(W, H), r = rng(cross ? 5 : 9), k = W / 14;
  c.fillStyle = '#45464a'; c.fillRect(0, 0, W, H); grit(c, W, H, cross ? 60000 : 220000, r, 0.11);
  for (let i = 0; i < (cross ? 3 : 9); i++) { c.fillStyle = `rgba(20,20,24,${0.12 + r() * 0.2})`; c.fillRect(r() * W * 0.8, r() * H, 80 + r() * 240, 120 + r() * 440); }
  c.strokeStyle = 'rgba(16,16,18,.7)'; for (let i = 0; i < (cross ? 4 : 14); i++) { let x = r() * W, y = r() * H; c.lineWidth = 1 + r() * 2; c.beginPath(); c.moveTo(x, y); for (let n = 0; n < 60; n++) c.lineTo(x += (r() - 0.5) * 15, y += (r() - 0.3) * 17); c.stroke(); }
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
export function paving() {
  const [cc, c] = paper(512), [hc, h] = paper(512), r = rng(41);
  c.fillStyle = '#8d8a83'; c.fillRect(0, 0, 512, 512); h.fillStyle = '#707070'; h.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = 176 + r() * 24; c.fillStyle = `rgb(${v},${v - 3},${v - 10})`; c.fillRect(i * 128 + 1.5, j * 128 + 1.5, 125, 125); h.fillStyle = '#c0c0c0'; h.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); }
  grit(c, 512, 512, 16000, r, 0.1); for (let i = 0; i < 16; i++) { c.fillStyle = 'rgba(60,56,50,.16)'; c.beginPath(); c.arc(r() * 512, r() * 512, 2 + r() * 5, 0, TAU); c.fill(); }
  return new THREE.MeshStandardMaterial({ vertexColors: true, map: picture(cc), bumpMap: picture(hc, false), bumpScale: 1.2, roughness: 0.88 });
}
export function signs(night) {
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

  // years of rain, soot and footsteps: nothing outdoors is one even colour
  const weather = (m, wall) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.uNoise = kit.shared.uNoise;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOut = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOut; uniform sampler2D uNoise; float oWet;').replace('#include <color_fragment>', wall ? `#include <color_fragment>
        vec2 at_ = vec2(vOut.x + vOut.z, vOut.y); vec4 w1 = texture2D(uNoise, at_ * vec2(0.021, 0.013)), w2 = texture2D(uNoise, at_ * vec2(0.34, 0.021)), w3 = texture2D(uNoise, at_ * 0.9); oWet = 0.0;
        diffuseColor.rgb *= (0.78 + 0.4 * w1.r) * (0.86 + 0.26 * w2.g) * (0.92 + 0.16 * w3.b) * mix(vec3(1.0), vec3(1.05, 0.99, 0.9), w1.b); diffuseColor.rgb *= 1.0 - 0.3 * exp(-max(vOut.y, 0.0) * 1.5) * (0.4 + w2.r);` : `#include <color_fragment>
        vec4 w1 = texture2D(uNoise, vOut.xz * 0.013), w2 = texture2D(uNoise, vOut.xz * 0.11), w3 = texture2D(uNoise, vOut.xz * 1.9), w5 = texture2D(uNoise, vOut.xz * 11.3); oWet = smoothstep(0.6, 0.72, w1.g * 0.55 + w2.r * 0.5);
        diffuseColor.rgb *= (0.7 + 0.5 * w1.r) * (0.8 + 0.38 * w2.g) * (0.86 + 0.28 * w3.b) * (0.74 + 0.52 * w5.a) * (1.0 - 0.34 * oWet); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 0.98, 0.88), w2.b);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (1.0 - 0.62 * oWet), 0.03, 1.0);');
    };
    m.customProgramCacheKey = () => `weather${wall}`; return m;
  };
  const goods = stock();
  for (const k of Object.keys(STYLE)) rooms(M[k], kit.shared, { kind: k === 'glass' ? 'office' : 'home', size: [STYLE[k].bay, 3.4, k === 'glass' ? 8 : 4.6] });
  rooms(M.shop, kit.shared, { kind: 'shop', size: [4.4, 4.25, 6.5], goods });
  kit.mirrors.push(M.glass);
  weather(M.pave, false);

  /* ---- streets: one flat strip per stretch of road, and raised blocks with kerbs */
  const road = new Soup(), cross = new Soup();
  for (let a = 0; a < COLS; a++) for (let b = 0; b < ROWS; b++) {
    const x = nodeX(a), z = nodeZ(b), y = LOW;
    cross.quad([x - ROAD, y, z + ROAD], [x + ROAD, y, z + ROAD], [x + ROAD, y, z - ROAD], [x - ROAD, y, z - ROAD]);
    if (b < ROWS - 1) road.quad([x - ROAD, y, z + PZ - ROAD], [x + ROAD, y, z + PZ - ROAD], [x + ROAD, y, z + ROAD], [x - ROAD, y, z + ROAD], '#fff', [0, 0, 1, 1]);
    if (a < COLS - 1) road.quad([x + ROAD, y, z - ROAD], [x + ROAD, y, z + ROAD], [x + PX - ROAD, y, z + ROAD], [x + PX - ROAD, y, z - ROAD], '#fff', [0, 0, 1, 1]);
  }
  add(new THREE.Mesh(road.geometry(), weather(roadPaint(false), false))); add(new THREE.Mesh(cross.geometry(), weather(roadPaint(true), false)));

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
      if (name !== 'glass') {
        const ox = Math.sin(turn), oz = Math.cos(turn), P_ = (i, y, o = 0) => [lerp(ax, bx, i / n) + ox * o, y, lerp(az, bz, i / n) + oz * o], shell = STYLE[name].win, wide = len / n / s.bay;
        if (name !== 'concrete' && base < 9) for (let i = 0; i < n; i++) { const key = s.bay; if (!crowns.has(key)) crowns.set(key, []); crowns.get(key).push([...P_(i + 0.5, top), wide, turn, shade]); }
        if (n > 1) pipes.push([...P_(0.06, 4.6), 1, turn, shade, floors]);
        for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) { const y = base + f * FLOOR; if (s.balcony) { if (r() < 0.4) greens.push([...P_(i + 0.5 + (r() - 0.5) * 0.4, y + 0.08, 0.86), 1, turn]); if (r() < 0.3) tables.push([...P_(i + 0.5, y + 0.07, 0.55), 0.8, turn]); } else if (r() < 0.13) coolers.push([...P_(i + 0.5, y + (1 - shell[1] - shell[3]) * FLOOR + 0.32), 0.9, turn]); }
        if (name === 'brick' && n > 2 && floors > 2 && r() < 0.4) { const i = 1 + Math.floor(r() * (n - 2)); for (let f = 0; f < floors - 1; f++) stairs.push([...P_(i + 0.5, base + f * FLOOR + 0.35), 1, turn]); }
      }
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
  let shopNo = 0, bldg = 0;
  const fronts = [[], [], []], coolers = [], pipes = [], greens = [], tables = [], stairs = [], crowns = new Map(), PAINT = ['#20302b', '#2a211d', '#1d2735', '#3a3b3c', '#4a1f1c', '#d9d3c4', '#2f4638', '#6e6455'];
  function building(x0, z0, x1, z1, floors, name) {
    bldg = (bldg + 3) % 64; const look = Math.floor(r() * 3), tint_ = PAINT[Math.floor(r() * PAINT.length)];
    const wall = WALLS[name][Math.floor(r() * WALLS[name].length)], S = soup((x0 + x1) / 2, (z0 + z1) / 2, 'shop'), P = soup((x0 + x1) / 2, (z0 + z1) / 2, 'plain'), G = soup((x0 + x1) / 2, (z0 + z1) / 2, 'sign'), pale = `#${tone.set(wall).lerp(new THREE.Color('#f4f0e6'), 0.5).getHexString()}`;
    for (const [ax, az, bx, bz] of sides(x0, z0, x1, z1)) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 4.4)), dx = (bx - ax) / len, dz = (bz - az) / len, ox = -dz, oz = dx;      // (ox, oz) points out of the wall
      const B = 0.35, u0 = shopNo % 4 / 4 + bldg * 8, cut_ = (B / len) * (n / 4); S.quad([ax + (dx - ox) * B, 0, az + (dz - oz) * B], [bx - (dx + ox) * B, 0, bz - (dz + oz) * B], [bx - (dx + ox) * B, TOP - 0.35, bz - (dz + oz) * B], [ax + (dx - ox) * B, TOP - 0.35, az + (dz - oz) * B], '#ffffff', [u0 + cut_, 0, u0 + n / 4 - cut_, 1]);
      for (let i = 0; i < n; i++) {
        const c = (i + 0.5) * (len / n), X = ax + dx * c, Z = az + dz * c; fronts[look].push([X, 0, Z, (len / n) / 4.4, Math.atan2(ox, oz), tint_]); const at = (s, y, o) => [X + dx * s + ox * o, y, Z + dz * s + oz * o];
        if ((shopNo + i) % 2 === 0) { const k = shopNo++ % SHOPS.length, u = (k % 2) / 2, v = 1 - (Math.floor(k / 2) + 1) / 8; G.quad(at(-1.62, 3.52, 0.0), at(1.62, 3.52, 0.0), at(1.62, 4.2, 0.0), at(-1.62, 4.2, 0.0), '#fff', [u, v, u + 0.5, v + 0.125]); }
        if (r() < 0.42) { const w = 1.95, col = ['#8f3a2c', '#2c5a4d', '#24405f', '#b98a35', '#5f2c42', '#4a4a46'][Math.floor(r() * 6)], stripes = r() < 0.5 ? 12 : 1, N = 5, two = (a, b, c_, d, k) => { P.quad(a, b, c_, d, k); P.quad(b, a, d, c_, k); }, prof = (k) => [2.78 + 0.64 * k - 0.1 * Math.sin(k * PI), 1.35 * (1 - k) + 0.12]; for (let q = 0; q < 12; q++) { const a = -w + (2 * w * q) / 12, b = a + (2 * w) / 12, k = stripes > 1 && q % 2 ? '#e9e2d2' : col; for (let j = 0; j < N; j++) { const [y0, o0] = prof(j / N), [y1, o1] = prof((j + 1) / N); two(at(a, y0, o0), at(b, y0, o0), at(b, y1, o1), at(a, y1, o1), k); } const m = (a + b) / 2, [y, o] = prof(0); two(at(a, y - 0.16, o), at(m, y - 0.23, o), at(m, y, o), at(a, y, o), k); two(at(m, y - 0.23, o), at(b, y - 0.16, o), at(b, y, o), at(m, y, o), k); } }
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
  /* ---- shopfronts and fittings, drawn while they are close enough to make out */
  {
    const paintwork = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }), patchy = (list, geo, mat, only, stretch = false, cast = false) => {
      const by = new Map(); for (const q of list) { const key = `${Math.floor(q[0] / 38)},${Math.floor(q[2] / 32)}`; if (!by.has(key)) by.set(key, []); by.get(key).push(q); }
      for (const l of by.values()) { const m = new THREE.InstancedMesh(geo, mat, l.length); l.forEach(([x, y, z, k, t, c, tall], i) => { m.setMatrixAt(i, m4.compose(p4.set(x, y, z), q4.setFromAxisAngle(Y, t), one.set(k, stretch && tall ? tall : 1, 1))); if (c) m.setColorAt(i, tone.set(c)); }); one.set(1, 1, 1); m.computeBoundingSphere(); add(m, { cast }); const b = m.boundingSphere; lods.push({ x: b.center.x, z: b.center.z, r: b.radius, near: m, only }); }
    };
    fronts.forEach((l, i) => patchy(l, shopBay(i), paintwork, L.bays + 10)); await pause();
    for (const [w, l] of crowns) patchy(l, FITTINGS.cornice(w), plain, L.bays + 20);
    patchy(pipes, FITTINGS.pipe(3.4), plain, L.bays, true); patchy(coolers, FITTINGS.cooler(), plain, L.bays, false, true); patchy(stairs, FITTINGS.escape(3.4), metal, L.bays + 50, false, true); await pause();
    patchy(greens, FITTINGS.green(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), L.bays * 0.8); patchy(tables, FITTINGS.chairs(), plain, L.bays * 0.7);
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

  scatter(trees, kit.broadleaf(L.leaf), kit.broadleaf(1, true), leafy, { patch: 76, best: kit.FINEST.tree }); await pause();
  scatter(palms, kit.palm(L.leaf), kit.palm(1, true), leafy, { patch: 76, best: kit.FINEST.palm }); await pause();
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

  /* ---- cars (motor.js): a showroom version for the few nearest, a full one close by, a light one beyond */
  const { buildMotor, motorSteps, motorPaint, MOTORS } = await import('./motor.js');
  const kinds = ['saloon', 'hatch', 'cruiser', 'coupe', 'van', 'hauler', 'meteor'], OFTEN = [26, 24, 24, 8, 9, 7, 2], COATS = ['#e6e7e6', '#e6e7e6', '#0d0e10', '#0d0e10', '#3a3d41', '#55595e', '#9a9ea2', '#9a9ea2', '#14233d', '#5a1115', '#23372f', '#6d6353', '#7c2a14', '#2d4c66'];
  const some = () => { let n = r() * OFTEN.reduce((a, b) => a + b); return OFTEN.findIndex((k) => (n -= k) < 0); };
  const coat = (id) => tone.set(id === 'van' && r() < 0.75 ? '#e2e3e1' : id === 'meteor' ? ['#c25a06', '#a50f12', '#c9a512'][Math.floor(r() * 3)] : COATS[Math.floor(r() * COATS.length)]).toArray();
  const skins = motorPaint(kit.shared), MOTOR = {}, cars = [], stood = [], all = [];
  kit.mirrors.push(skins.near, skins.far, skins.glass);
  const valid = (a, b) => a >= 0 && a < COLS && b >= 0 && b < ROWS;
  const put = (k, c) => { c.kind = k; c.spec = MOTORS[kinds[k]]; c.coat = coat(kinds[k]); c.live = [r() * 6, 0, 0, 0]; c.pitch = c.roll = 0; all.push(c); return c; };
  for (const [x, y, z, , t] of parked) {
    const c = put(some(), { x, z, hx: Math.cos(t), hz: -Math.sin(t), still: true }), s = c.spec, along = Math.abs(Math.cos(t)) > 0.5, hx = (along ? s.L : s.W) / 2, hz = (along ? s.W : s.L) / 2;
    c.live[1] = (r() - 0.5) * 0.5; stood.push(c); solid({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, top: 1.4 });
  }
  /* traffic. Every driver has a temper: how fast they like to go, how close they follow, how quickly they notice, how hard they brake */
  const DRIVERS = [{ top: 8.6, gap: 2.1, go: 1.2, stop: 2, wait: 1.3, sway: 0.05 }, { top: 10.8, gap: 1.5, go: 1.8, stop: 2.6, wait: 0.7, sway: 0.08 }, { top: 12.6, gap: 1.05, go: 2.7, stop: 3.4, wait: 0.3, sway: 0.1 }, { top: 9.6, gap: 1.7, go: 1.3, stop: 2.2, wait: 1.9, sway: 0.2 }];
  const heading = (c) => { const ways = [[c.dx, c.dz], [c.dx, c.dz], [-c.dz, c.dx], [c.dz, -c.dx]].filter(([x, z]) => valid(c.a + x, c.b + z)); c.next = ways[Math.floor(Math.random() * ways.length)] ?? [-c.dx, -c.dz]; c.way = c.next[0] === c.dx && c.next[1] === c.dz ? 0 : c.next[0] === c.dz && c.next[1] === -c.dx ? 1 : c.next[0] === -c.dz && c.next[1] === c.dx ? -1 : 2; };      // 1 left, -1 right
  function place(c) { c.x = nodeX(c.a) - c.dx * c.d - c.dz * LANE; c.z = nodeZ(c.b) - c.dz * c.d + c.dx * LANE; c.hx = c.dx; c.hz = c.dz; }
  for (let tries = 0; cars.length < L.cars && tries < 2000; tries++) {
    const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(r() * 4)], a = Math.floor(r() * COLS), b = Math.floor(r() * ROWS), len = dir[0] ? PX : PZ, d = lerp(16, len - 12, r());
    if (!valid(a - dir[0], b - dir[1])) continue;
    const c = { dx: dir[0], dz: dir[1], a, b, d, v: 6, turn: null, x: 0, z: 0, stuck: 0, still: false }; place(c);
    if (cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 9)) continue;
    c.mind = DRIVERS[Math.floor(r() * 4)]; c.top = c.mind.top * (0.92 + r() * 0.16); c.seed = r() * 50; c.held = 0; heading(c); put(some(), c); c.live[3] = 1; cars.push(c);
  }
  const people = [];
  function ahead_(c) {                                         // the nearest thing in the way: how far, and how fast it is going the same way
    let gap = 80, pace = 0;
    const test = (x, z, len, wide, v) => { const ox = x - c.x, oz = z - c.z, f = ox * c.hx + oz * c.hz; if (f < 0.5 || f > 45) return; const s = Math.abs(-ox * c.hz + oz * c.hx); if (s < wide && f - len - c.spec.L / 2 < gap) { gap = f - len - c.spec.L / 2; pace = v; } };
    for (const o of cars) if (o !== c) { const same = o.hx * c.hx + o.hz * c.hz; if ((c.stuck < 7 || same > 0.7) && same > -0.4) test(o.x, o.z, o.spec.L / 2, 1.75, Math.max(0, o.v * same)); }
    for (const p of people) if (p.cross) test(p.x, p.z, 1, 1.9, 0);
    if (app.walking && focus.y < 4) test(focus.x, focus.z, 1.2, 1.6, 0);
    const ride = app.openMap?.rider; if (app.openMap?.driving && ride) test(ride.x, ride.z, 2.4, 2, Math.max(0, ride.v * (Math.cos(ride.yaw) * c.hx - Math.sin(ride.yaw) * c.hz)));
    return [gap, pace];
  }
  // before turning across the road: is someone coming the other way?
  const oncoming = (c) => cars.some((o) => o !== c && o.hx * c.hx + o.hz * c.hz < -0.8 && o.v > 0.5 && o.a === c.a && o.b === c.b && (o.turn ? !o.turn.bend : o.d < 15 + o.v * 2.6 && o.way !== -1 && light(o.a, o.b, o.dx ? 'x' : 'z') === 2));
  updates.push((dt) => {
    dt = Math.min(dt, 0.05);
    for (const c of cars) {
      const m = c.mind; let [gap, pace] = ahead_(c), want = c.top;
      if (!c.turn) {
        const stop = c.d - 14.2, s = light(c.a, c.b, c.dx ? 'x' : 'z');
        if (stop > -0.8 && (s === 0 || (s === 1 && stop > c.v * c.v / (2 * m.stop) - 1)) && stop + 0.9 < gap) { gap = stop + 0.9; pace = 0; }
        else if (c.way === 1 && c.d < 15 && c.d > 10 && c.stuck < 9 && oncoming(c) && c.d - 9.4 < gap) { gap = c.d - 9.4; pace = 0; }
        if (c.way && c.d < 32) want = Math.min(want, lerp(4.8, want, smooth(10, 32, c.d)));
      } else want = c.turn.bend ? 4.9 : c.top;
      // follow like a person does: speed up gently, ease off early, brake as hard as the gap asks for
      const need = 1.5 + Math.max(0, c.v * m.gap + (c.v * (c.v - pace)) / (2 * Math.sqrt(m.go * m.stop))), room = Math.max(gap, 0.1);
      let push = m.go * (1 - (c.v / Math.max(want, 0.5)) ** 4 - (need / room) ** 2);
      if (gap < 1.2 && pace < 0.5) push = -9;
      c.held = c.v < 0.05 && push <= 0.05 ? m.wait * 0.6 : c.held - dt; if (c.v < 0.05 && c.held > 0) push = Math.min(push, 0);        // a moment to notice that it is clear
      push = clamp(push, -9, m.go); c.v = Math.max(0, c.v + push * dt); if (c.v < 0.04 && push <= 0) c.v = 0;
      c.stuck = c.v < 0.2 ? c.stuck + dt : 0;
      const step = c.v * dt, ox = c.hx, oz = c.hz; c.live[0] -= step / c.spec.wr;
      if (c.turn) {
        const t = c.turn; t.u += step / t.len; const u = Math.min(1, t.u), q = 1 - u;
        c.x = q * q * t.p[0] + 2 * q * u * t.p[2] + u * u * t.p[4]; c.z = q * q * t.p[1] + 2 * q * u * t.p[3] + u * u * t.p[5];
        const hx = q * (t.p[2] - t.p[0]) + u * (t.p[4] - t.p[2]), hz = q * (t.p[3] - t.p[1]) + u * (t.p[5] - t.p[3]), l = Math.hypot(hx, hz) || 1; c.hx = hx / l; c.hz = hz / l;
        if (u >= 1) { [c.dx, c.dz] = t.next; c.a += c.dx; c.b += c.dz; c.d = (c.dx ? PX : PZ) - 9; c.turn = null; place(c); heading(c); }
      } else {
        c.d -= step;
        if (c.d <= 9) {
          const next = c.next, X = nodeX(c.a), Z = nodeZ(c.b), bend = c.way !== 0;
          place(c);
          const e = [X + next[0] * 9 - next[1] * LANE, Z + next[1] * 9 + next[0] * LANE], k = bend ? [X - c.dz * LANE - next[1] * LANE, Z + c.dx * LANE + next[0] * LANE] : [(c.x + e[0]) / 2, (c.z + e[1]) / 2];
          c.turn = { u: 0, next, bend, p: [c.x, c.z, ...k, ...e], len: bend ? (Math.hypot(k[0] - c.x, k[1] - c.z) + Math.hypot(e[0] - k[0], e[1] - k[1])) * 0.82 : 18 };
        } else place(c);
      }
      // what the body, the front wheels and the lamps show of all that
      const swing = ox * c.hz - oz * c.hx, k = 1 - Math.exp(-7 * dt), bendy = step > 1e-4 ? clamp(Math.atan((-swing / step) * c.spec.L * 0.6), -0.6, 0.6) : c.live[1];
      c.live[1] = lerp(c.live[1], bendy, k); c.pitch = lerp(c.pitch, clamp(push * 0.0055, -0.035, 0.018) * (c.v > 0.1 || push < 0 ? smooth(0, 1.5, c.v) : 1), k); c.roll = lerp(c.roll, clamp((swing / Math.max(dt, 1e-3)) * c.v * 0.009, -0.045, 0.045), k);
      c.stopping = push < -0.7 || c.v < 0.15 ? 0.35 : Math.max(0, (c.stopping ?? 0) - dt);
      c.live[2] = (c.stopping > 0 ? 1 : 0) + ((c.turn ? c.turn.bend : c.d < 36) ? (c.way === 1 ? 2 : c.way === -1 ? 4 : 0) : 0);
      c.drift = Math.sin(time.value * 0.31 + c.seed) * m.sway * (c.turn ? 0.3 : 1);
    }
  });

  // drawing them all
  const eye = app.camera.position, ahead = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YZX'), ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const share = (base, n, mat, { cast = false, whole = -1 } = {}) => {
    const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a); g.setIndex(base.index); g.boundingSphere = base.boundingSphere;
    g.setAttribute('aCoat', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLive', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    const m = new THREE.InstancedMesh(g, mat, n); m.count = 0; m.frustumCulled = false; m.userData.whole = whole; add(m, { cast }); return m;
  };
  const write = (m, c, y, yaw, pitch, roll) => { const k = m.count++, A = m.geometry.attributes; m.setMatrixAt(k, m4.compose(p4.set(c.x - c.hz * (c.drift ?? 0), y, c.z + c.hx * (c.drift ?? 0)), q4.setFromEuler(eul.set(roll, yaw, pitch)), one)); if (A.aLive) { A.aLive.setXYZW(k, ...c.live); A.aCoat.setXYZ(k, ...c.coat); } };
  const runs = [], HERO = L.motors, forge = {};
  for (let k = 0; k < kinds.length; k++) {
    const list = all.filter((c) => c.kind === k); if (!list.length && kinds[k] !== 'coupe') continue;
    const mid = buildMotor(kinds[k], 0.35); await pause(); const far = buildMotor(kinds[k], 0.08), tiny = buildMotor(kinds[k], 0.03); await pause(); forge[kinds[k]] = mid;
    const n = Math.max(1, list.length), run = { k, list, best: null, bestPane: null, tiny: share(tiny.body, n, skins.far), mid: share(mid.body, n, skins.near), midPane: share(mid.glass, n, skins.glass), far: share(far.body, n, skins.far, { cast: true }), shade: share(far.body, n, ghost, { cast: true }) };
    run.bonus = 0; run.panes = [run.midPane]; for (const p of run.panes) { p.renderOrder = 3; app.overlays.push(p); p.receiveShadow = false; } run.shade.receiveShadow = false;
    runs.push(run);
  }
  // the showroom versions are big, so they are made one by one once you are already looking round
  let making = false, next_ = 0; const showroom = async () => {
    making = true; const run = runs[next_++], n = Math.max(1, Math.min(run.list.length, HERO)), work = motorSteps(kinds[run.k], 1); let best; for (;;) { const { done, value } = work.next(); await new Promise((r) => requestAnimationFrame(r)); if (!group.parent) return; if (done) { best = value; break; } }
    run.best = share(best.body, n, skins.near); run.bestPane = share(best.glass, n, skins.glass); run.bestPane.renderOrder = 3; run.bestPane.receiveShadow = false; app.overlays.push(run.bestPane); forge[kinds[run.k]] = best; run.bonus = run.list.length * (faces(best.body) + faces(best.glass)); making = false;
  };
  const wedge = new THREE.Vector3(), seen = (c) => { const x = c.x - eye.x, z = c.z - eye.z, f = x * wedge.x + z * wedge.z; return f > -9 && Math.abs(x * wedge.z - z * wedge.x) < f * wide + 9; }; let wide = 1;
  let nearest = [], beat = 0;
  updates.push(() => {
    const k = app.graphics?.detail ?? 1, REACH = (150 + L.near * 2.2) * (0.5 + 0.5 * k), MID = (6 + L.fine * 2.4) * k, NEAR = (26 + L.near * 0.7) * k;
    app.camera.getWorldDirection(ahead); if (Math.abs(ahead.y) > 0.8) ahead.set(0, 0, 0); else ahead.setY(0).normalize();
    for (const c of all) c.far = c.mind && !cars.length ? 1e9 : Math.hypot(c.x - eye.x, c.z - eye.z, eye.y * 0.8);      // no traffic: only parked cars
    wedge.copy(ahead); wide = ahead.lengthSq() ? Math.tan((app.camera.fov * PI) / 360) * app.camera.aspect * 1.12 : 1e6;
    if (beat > 90 && beat % 40 === 0 && !making && next_ < runs.length && group.parent) showroom();
    if (beat++ % 10 === 0) nearest = all.filter((c) => c.far < (L.reach + 2) * k && (c.x - eye.x) * ahead.x + (c.z - eye.z) * ahead.z > -3).sort((a, b) => a.far - b.far).slice(0, HERO);
    for (const run of runs) {
      const meshes = [run.best, run.bestPane, run.mid, run.midPane, run.far, run.tiny, run.shade].filter(Boolean); for (const m of meshes) m.count = 0;
      for (const c of run.list) {
        if (c.far > REACH || (!seen(c) && c.far > 14)) continue;
        const yaw = Math.atan2(-c.hz, c.hx), to = run.best && nearest.includes(c) && run.best.count < run.best.instanceMatrix.count ? [run.best, run.bestPane, run.shade] : c.far < MID ? [run.mid, run.midPane, run.shade] : c.far < NEAR ? [run.far] : [run.tiny];
        for (const m of to) write(m, c, LOW, yaw, c.pitch, c.roll);
      }
      for (const m of meshes) { m.visible = m.count > 0; if (!m.visible) continue; m.instanceMatrix.needsUpdate = true; if (m !== run.shade) m.geometry.attributes.aLive.needsUpdate = m.geometry.attributes.aCoat.needsUpdate = true; }
    }
  });
  // soft darkness under every car, and at night the light their headlamps throw on the road
  {
    const soft = (paint_) => { const [cc, c] = paper(128, 128); paint_(c); const t = new THREE.CanvasTexture(cc); return t; }, lay = (w, l, x) => new THREE.PlaneGeometry(l, w).rotateX(-PI / 2).translate(x, 0.012, 0);
    const under = new THREE.InstancedMesh(lay(2.5, 5.6, 0), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, opacity: 0.78, alphaMap: soft((c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 128, 128); c.filter = 'blur(9px)'; c.fillStyle = '#fff'; c.fillRect(17, 25, 94, 78); }), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), all.length);
    const beams = night ? new THREE.InstancedMesh(lay(9, 17, 10.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfe9ff).multiplyScalar(0.34 * night), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, map: soft((c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 128, 128); c.globalCompositeOperation = 'lighter'; for (const y of [50, 78]) { const g = c.createRadialGradient(34, y, 2, 58, y, 62); g.addColorStop(0, '#8f8f8f'); g.addColorStop(0.4, '#3c3c3c'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); } }), polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), cars.length) : null;
    for (const m of [under, beams]) if (m) { m.frustumCulled = false; m.userData.whole = 0; m.renderOrder = 1; add(m, { receive: false, veil: true }); }
    updates.push(() => { under.count = 0; for (const c of all) if (c.far < 90) under.setMatrixAt(under.count++, m4.compose(p4.set(c.x, LOW, c.z), q4.setFromAxisAngle(Y, Math.atan2(-c.hz, c.hx)), one)); under.instanceMatrix.needsUpdate = true; if (!beams) return; beams.count = 0; for (const c of cars) if (c.far < 160) beams.setMatrixAt(beams.count++, m4.compose(p4.set(c.x, LOW + 0.01, c.z), q4.setFromAxisAngle(Y, Math.atan2(-c.hz, c.hx)), one)); beams.instanceMatrix.needsUpdate = true; });
  }

  /* ---- people (crowd.js) */
  const probe = { x: 0, z: 0 };
  const crowd = window.TechSparxHumans?.parts ? await (await import('./crowd.js')).buildCrowd(kit, { people, greenFor, groundAt, seats, PX, PZ, BX, BZ, clear: (p, r) => { probe.x = p.x; probe.z = p.z; if (kit.collide?.(probe, 0.3, r, 1.6)) { p.x = probe.x; p.z = probe.z; } } }) : null;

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
    if (mine && mine.from !== forge.coupe) { for (const m of [mine.body, mine.pane]) group.remove(m); mine = null; }
    mine ??= { from: forge.coupe, c: { x: 0, z: 0, hx: 1, hz: 0, coat: tone.set('#7a0d0f').toArray(), live: [0, 0, 0, 1] }, body: share(forge.coupe.body, 1, skins.near, { cast: true }), pane: share(forge.coupe.glass, 1, skins.glass) };
    const { c, body, pane } = mine; app.overlays.push(pane); pane.renderOrder = 3; pane.receiveShadow = false; for (const m of [body, pane]) { m.userData.whole = 0; m.visible = true; }
    return { start: [-14, nodeZ(5) + LANE, 0], hide() { body.visible = pane.visible = false; }, place(x, y, z, yaw, pitch, roll, spin, steer = 0, lamps = 0) {
      c.x = x; c.z = z; c.live[0] = -spin; c.live[1] = steer; c.live[2] = lamps;
      for (const m of [body, pane]) { m.count = 0; write(m, c, y, yaw, pitch, -roll); m.instanceMatrix.needsUpdate = m.geometry.attributes.aLive.needsUpdate = m.geometry.attributes.aCoat.needsUpdate = true; }
    } };
  }
  function bump(at, rad) {
    for (const c of cars) for (const s of [1.2, -1.2]) { const x = c.x + c.hx * s, z = c.z + c.hz * s, dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz), m = rad + 0.95; if (d < m && d > 1e-3) { at.x = x + (dx / d) * m; at.z = z + (dz / d) * m; c.v = 0; return c; } }
    for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d < rad + 0.6 && d > 1e-3) { p.x = at.x + (dx / d) * (rad + 0.7); p.z = at.z + (dz / d) * (rad + 0.7); } }      // people jump clear
    return null;
  }
  function partner(at, yaw) { let best = null, score = 0.35; for (const p of people) { const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz); if (d > 2.6) continue; const s = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / Math.max(d, 0.01) - d * 0.12; if (s > score && !p.cross) { score = s; best = p; } } return best; }
  // Population off: moving cars and passers-by step out of the lists everything here works from, and back in again
  const away = { cars: [], people: [] };
  function populate(on) {
    if (on) { cars.push(...away.cars.splice(0)); people.push(...away.people.splice(0)); } else { away.cars.push(...cars.splice(0)); away.people.push(...people.splice(0)); }
  }
  return { populate, groundAt, cars, people, playerCar, bump, partner, stand: (p) => crowd.stand(p), light, crowd, get bonus() { return runs.reduce((n, q) => n + q.bonus, 0); } };
}
