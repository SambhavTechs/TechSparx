// Facades: what makes a wall in Sparx Bay a building somebody uses.
//   Rooms       behind every pane there is a room: walls, floor, ceiling lamp, furniture, curtains and blinds, drawn with
//               true depth by following your line of sight into it. At night some are lit and some are not.
//   Shops       real fronts with pilasters, stall risers, frames, recessed doors and handles, over a stocked interior
//   Wear        rain, soot and footsteps, panes that each hang slightly differently, so no two reflect alike
//   Fittings    cornices with brackets, fire escapes, air conditioners, drainpipes, balcony plants and chairs
// Everything is drawn by TechSparx; no photographs and no real shop names.

import * as THREE from 'three';
import { tinted, fuse, rng } from './open-world.js';

const { PI } = Math, TAU = PI * 2;
const paper = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

/* ---------------------------------------------------------------- what is on the shelves */

// 8 pictures, 4 by 2: the back wall of each kind of shop, and the same again for what stands in its window
export function stock() {
  const S = 512, [wall, w] = paper(S * 4, S * 2), [show, v] = paper(S * 4, S * 2), r = rng(311), pick = (a) => a[Math.floor(r() * a.length)];
  const round = (x, X, Y, W, H, k) => { x.beginPath(); x.roundRect(X, Y, W, H, k); x.fill(); };
  const solid = (x, X, Y, W, H, h, s, l, k = 2) => { const g = x.createLinearGradient(X, 0, X + W, 0); g.addColorStop(0, `hsl(${h},${s}%,${l * 0.62}%)`); g.addColorStop(0.3, `hsl(${h},${s}%,${l * 1.12}%)`); g.addColorStop(1, `hsl(${h},${s}%,${l * 0.5}%)`); x.fillStyle = g; round(x, X, Y, W, H, k); };
  const THINGS = {
    loaf: (x, X, Y) => { const W = 26 + r() * 20, H = 13 + r() * 9; solid(x, X, Y - H, W, H, 28 + r() * 8, 55, 44 + r() * 12, 9); x.strokeStyle = 'rgba(255,235,190,.5)'; x.lineWidth = 1.5; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(X + (W * i) / 4, Y - H + 3); x.lineTo(X + (W * i) / 4 - 4, Y - H / 2); x.stroke(); } return W + 5; },
    book: (x, X, Y) => { const W = 5 + r() * 8, H = 34 + r() * 22; solid(x, X, Y - H, W, H, r() * 360, 12 + r() * 40, 24 + r() * 34, 1); x.fillStyle = 'rgba(240,220,170,.55)'; x.fillRect(X + 1, Y - H * 0.8, W - 2, 2); x.fillRect(X + 1, Y - H * 0.24, W - 2, 1.5); return W + 0.6; },
    jar: (x, X, Y) => { const W = 14 + r() * 8, H = 22 + r() * 12; solid(x, X, Y - H, W, H, pick([24, 32, 96, 12, 200]), 30, 38 + r() * 20, 4); x.fillStyle = '#c9b48a'; round(x, X + 1, Y - H - 5, W - 2, 6, 2); x.fillStyle = 'rgba(250,246,232,.8)'; x.fillRect(X + 2, Y - H * 0.62, W - 4, H * 0.32); return W + 4; },
    bottle: (x, X, Y) => { const W = 10 + r() * 4, H = 40 + r() * 14, h = pick([100, 140, 30, 210]); solid(x, X, Y - H * 0.68, W, H * 0.68, h, 38, 24 + r() * 14, 3); solid(x, X + W * 0.32, Y - H, W * 0.36, H * 0.4, h, 38, 24, 1); return W + 4; },
    plant: (x, X, Y) => { const W = 30 + r() * 16; solid(x, X + W * 0.25, Y - 17, W * 0.5, 17, 18, 34, 42, 3); for (let i = 0; i < 26; i++) { const a = -PI / 2 + (r() - 0.5) * 2.4, l = 16 + r() * 28; x.strokeStyle = `hsl(${95 + r() * 40},${32 + r() * 22}%,${20 + r() * 26}%)`; x.lineWidth = 3 + r() * 3; x.beginPath(); x.moveTo(X + W / 2, Y - 16); x.quadraticCurveTo(X + W / 2 + Math.cos(a) * l * 0.4, Y - 16 + Math.sin(a) * l, X + W / 2 + Math.cos(a) * l, Y - 16 + Math.sin(a) * l * 0.8); x.stroke(); } if (r() < 0.6) for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(${pick([350, 45, 290, 20])},70%,66%)`; x.beginPath(); x.arc(X + W * (0.1 + r() * 0.8), Y - 28 - r() * 26, 3 + r() * 3, 0, TAU); x.fill(); } return W + 4; },
    box: (x, X, Y) => { const W = 20 + r() * 26, H = 16 + r() * 26; solid(x, X, Y - H, W, H, pick([28, 210, 200, 0, 45, 160]), 22 + r() * 26, 38 + r() * 26, 1); x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(X + W * 0.2, Y - H * 0.65, W * 0.6, H * 0.22); return W + 3; },
    shirt: (x, X, Y) => { const W = 9 + r() * 5, H = 74 + r() * 16; solid(x, X, Y - H, W, H, r() * 360, 8 + r() * 34, 22 + r() * 48, 3); return W + 0.5; },
    disc: (x, X, Y) => { const W = 34; solid(x, X, Y - W, W, W, r() * 360, 30 + r() * 30, 28 + r() * 30, 1); x.fillStyle = 'rgba(255,255,255,.6)'; x.beginPath(); x.arc(X + W * (0.3 + r() * 0.4), Y - W * (0.3 + r() * 0.4), 5 + r() * 6, 0, TAU); x.fill(); return W + 5; },
  };
  const KINDS = [['loaf', 'jar', '#e9dcc2', '#8a623c'], ['book', 'book', '#6b4a33', '#4a3021'], ['jar', 'bottle', '#d8d0bf', '#5c4630'], ['shirt', 'box', '#efece6', '#bdb4a6'], ['plant', 'plant', '#dfe4d6', '#8b7354'], ['disc', 'disc', '#3d3a40', '#7a5a3a'], ['box', 'box', '#cfd3d4', '#7c8388'], ['bottle', 'plant', '#e3ddd2', '#94704a']];
  KINDS.forEach(([a, b, back, wood], i) => {
    const X = (i % 4) * S, Y = Math.floor(i / 4) * S; w.save(); w.beginPath(); w.rect(X, Y, S, S); w.clip(); w.fillStyle = back; w.fillRect(X, Y, S, S);
    const rows = a === 'shirt' ? [190, 372] : [112, 192, 272, 352];
    for (const y of rows) {
      const g = w.createLinearGradient(0, Y + y - 76, 0, Y + y); g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(0.35, 'rgba(255,225,170,.16)'); g.addColorStop(1, 'rgba(0,0,0,.05)'); w.fillStyle = g; w.fillRect(X + 16, Y + y - 78, S - 32, 78);
      if (a === 'shirt') { w.fillStyle = '#5b5e62'; w.fillRect(X + 24, Y + y - 104, S - 48, 4); }
      for (let q = X + 22; q < X + S - 60;) q += r() < 0.06 ? 14 : THINGS[r() < 0.7 ? a : b](w, q, Y + y - (a === 'shirt' ? 8 : 0));
      w.fillStyle = wood; w.fillRect(X + 12, Y + y, S - 24, 7); w.fillStyle = 'rgba(0,0,0,.35)'; w.fillRect(X + 12, Y + y + 7, S - 24, 5);
    }
    for (let k = 0; k <= 4; k++) { w.fillStyle = wood; w.fillRect(X + 10 + k * (S - 28) / 4, Y + 26, 7, 340); }
    solid(w, X + 70, Y + 392, 372, 112, 26, 24, 44, 4); w.fillStyle = '#d8d2c6'; w.fillRect(X + 62, Y + 386, 388, 10); solid(w, X + 330, Y + 352, 44, 34, 210, 6, 26, 3);      // the counter with its till
    w.restore();
    // in the window
    v.save(); v.beginPath(); v.rect(X, Y, S, S); v.clip(); const base = Y + S - 4;
    if (a === 'shirt') for (const [cx, h] of [[90, 330], [235, 345], [400, 325]]) { const hue = r() * 360, L = 26 + r() * 42, t = base - h; solid(v, X + cx - 5, t + 40, 10, 40, 30, 12, 80); v.fillStyle = '#d9d2c8'; v.beginPath(); v.ellipse(X + cx, t + 24, 17, 23, 0, 0, TAU); v.fill(); solid(v, X + cx - 40, t + 62, 80, 112, hue, 24, L, 22); solid(v, X + cx - 34, t + 162, 68, 84, hue + 40, 18, L * 0.7, 12); solid(v, X + cx - 30, t + 236, 22, 92, 30, 10, 74, 6); solid(v, X + cx + 8, t + 236, 22, 92, 30, 10, 74, 6); }
    else { for (const y of [0, 74]) { solid(v, X + 24 + y * 0.9, base - 62 - y, S - 48 - y * 1.8, 11, 28, 30, 42, 2); for (let q = X + 40 + y * 0.9; q < X + S - 90 - y * 0.9;) q += r() < 0.2 ? 24 : THINGS[r() < 0.6 ? a : b](v, q, base - 62 - y); } solid(v, X + 24, base - 50, S - 48, 50, 28, 18, 28, 2); }
    if (i % 2) { v.fillStyle = '#17302a'; round(v, X + 372, Y + 150, 96, 56, 6); v.fillStyle = '#ffe7b0'; v.font = '700 30px Trebuchet MS, sans-serif'; v.textAlign = 'center'; v.fillText('OPEN', X + 420, Y + 189); }
    v.restore();
  });
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { wall: tex(wall), show: tex(show) };
}

/* ---------------------------------------------------------------- the wall material */

// kind: 'home' (flats), 'office' (glass towers) or 'shop'. size: one window cell in metres, across, up and into the room.
export function rooms(m, shared, { kind, size, goods = null }) {
  const shop = kind === 'shop', office = kind === 'office';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNoise: shared.uNoise, uNight: shared.uNight, uCell: { value: new THREE.Vector3(...size) } }, goods ? { uWall: { value: goods.wall }, uShow: { value: goods.show } } : {});
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOut; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOut = position; vFace = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vOut; varying vec3 vFace; uniform sampler2D uNoise; uniform float uNight; uniform vec3 uCell; ${goods ? 'uniform sampler2D uWall; uniform sampler2D uShow;' : ''} float gPane; vec3 gRoom; vec2 gId;
        float h1(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y); }
        float in_(float a, float b, float x) { return step(a, x) * step(x, b); }
        vec3 lookIn(vec2 f, vec2 id, vec3 rd) {
          vec3 d = rd / uCell; d.z = max(d.z, 1e-3); d.xy += vec2(1e-5); vec2 side = (step(0.0, d.xy) - f) / d.xy; float tz = 1.0 / d.z, t = min(tz, min(side.x, side.y)); vec3 h = vec3(f, 0.0) + d * t; float a = h1(id), b = h1(id + 7.7), c = h1(id + 19.3); vec3 col;
          ${shop ? `
          vec2 pick_ = vec2(floor(a * 4.0), floor(b * 2.0)); vec3 tone = mix(vec3(0.82, 0.78, 0.7), vec3(0.5, 0.42, 0.36), step(0.5, c));
          if (t == tz) col = texture2D(uWall, (pick_ + clamp(vec2(h.x, h.y * 1.12), 0.004, 0.996)) * vec2(0.25, 0.5), -0.5).rgb;
          else if (t == side.x) { col = texture2D(uWall, (pick_ + clamp(vec2(fract(h.z * 1.4), h.y * 1.12), 0.004, 0.996)) * vec2(0.25, 0.5)).rgb * 0.72; }
          else if (d.y > 0.0) { vec2 g = fract(vec2(h.x * 3.0, h.z * 4.0)) - 0.5; col = tone * 0.7 + vec3(4.5, 3.9, 3.0) * smoothstep(0.16, 0.1, length(g * vec2(1.0, 1.1))); }
          else { vec2 g = floor(vec2(h.x * 7.0, h.z * 9.0)); col = mix(vec3(0.42, 0.3, 0.2), vec3(0.6, 0.57, 0.52), step(0.5, b)) * (0.8 + 0.25 * h1(g)); }
          col *= mix(1.0, 0.62, h.z); float tb = 0.1 / d.z; vec2 q = f + d.xy * tb; vec4 near_ = texture2D(uShow, (pick_ + clamp(vec2(q.x, (q.y - 0.11) * 1.62), 0.004, 0.996)) * vec2(0.25, 0.5), -0.5); if (tb < t && q.y > 0.11 && q.y < 0.72) col = mix(col, near_.rgb * 1.15, near_.a);
          return col * vec3(1.0, 0.94, 0.84);` : `
          vec3 tone = ${office ? 'mix(vec3(0.62, 0.64, 0.66), vec3(0.74, 0.72, 0.67), a)' : '0.42 + 0.34 * cos(6.283 * (a * 0.8 + vec3(0.02, 0.09, 0.17)))'}; float on = step(${office ? '0.4' : '0.56'}, h1(id + 3.1));
          if (t == tz) { col = tone; col = mix(col, vec3(0.2, 0.13, 0.08), in_(b * 0.6 + 0.05, b * 0.6 + 0.27, h.x) * step(h.y, 0.66)); col = mix(col, vec3(0.13 + 0.5 * c, 0.2 + 0.3 * a, 0.34), in_(0.62 - b * 0.4, 0.84 - b * 0.4, h.x) * in_(0.46, 0.7, h.y)); }
          else if (t == side.x) { col = tone * 0.8; col *= 1.0 - 0.45 * in_(0.3, 0.75, h.z) * step(h.y, 0.75) * step(0.5, c) * (0.6 + 0.4 * step(0.12, fract(h.y * 5.0))); }
          else if (d.y > 0.0) { col = vec3(0.8, 0.79, 0.76); ${office ? 'col += vec3(2.2, 2.3, 2.4) * on * step(0.8, fract(h.z * 4.0)) * in_(0.12, 0.88, fract(h.x * 2.0));' : 'col += vec3(5.0, 3.7, 2.2) * smoothstep(0.1, 0.05, length(vec2(h.x - 0.5, (h.z - 0.5) * 1.2))) * on * uNight;'} }
          else col = mix(vec3(0.36, 0.23, 0.13), vec3(0.4, 0.38, 0.35), step(0.6, c)) * (0.8 + 0.3 * h1(vec2(floor(h.x * 14.0), 1.0)));
          float tb = (0.3 + 0.3 * b) / d.z; vec2 q = f + d.xy * tb; if (tb < t) { float wide = 0.18 + 0.18 * c, at_ = 0.25 + 0.5 * a, top_ = ${office ? '0.24' : '0.2 + 0.07 * smoothstep(wide * 0.8, wide, abs(q.x - at_))'}; if (abs(q.x - at_) < wide && q.y < top_) col = mix(vec3(0.2, 0.22, 0.26), vec3(0.45, 0.28, 0.2), c) * (0.55 + 1.6 * q.y); ${office ? 'if (abs(q.x - at_) < 0.07 && q.y > 0.27 && q.y < 0.42) col = vec3(0.05, 0.08, 0.1) + vec3(0.2, 0.4, 0.55) * uNight * on;' : 'float lx = abs(q.x - at_ - wide - 0.06); if (lx < 0.008 && q.y < 0.44) col = vec3(0.1); if (lx < 0.04 && q.y > 0.42 && q.y < 0.53) col = vec3(0.75, 0.6, 0.4) * (0.8 + 3.0 * on * uNight);'} }
          vec3 lit = vec3(1.25, 0.93, 0.6) * (0.7 + b); float day = mix(0.55, 0.1, smoothstep(0.0, 0.85, h.z)); col *= vec3(day) * (1.0 - uNight * 0.96) + ${office ? 'vec3(0.95, 1.0, 1.05) * on * mix(0.24, 0.8, uNight)' : 'lit * on * uNight * 0.85'};
          float cw = ${office ? '0.0' : 'c < 0.75 ? 0.06 + 0.2 * a : 0.0'}, fold = 0.62 + 0.3 * sin(f.x * 95.0 + sin(f.y * 7.0)), fx = min(f.x, 1.0 - f.x) - ${office ? '0.0' : '0.12'}; vec3 cloth = mix(vec3(0.75, 0.71, 0.63), 0.45 + 0.3 * cos(6.283 * (b + vec3(0.0, 0.1, 0.2))), step(0.6, a)) * fold; float glow = 0.42 * (1.0 - uNight) + on * uNight * 0.6 + 0.015;
          if (fx < cw) col = cloth * glow;
          float drop_ = 1.0 - ${office ? '0.75 * step(0.55, a) * b' : '0.62 * step(0.7, h1(id + 41.0)) * b'}; if (f.y > drop_) col = vec3(0.72, 0.7, 0.65) * (0.7 + 0.3 * step(0.25, fract(f.y * 46.0))) * glow;
          return col;`}
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 at_ = vec2(vOut.x + vOut.z, vOut.y); vec4 w1 = texture2D(uNoise, at_ * vec2(0.021, 0.013)), w2 = texture2D(uNoise, at_ * vec2(0.34, 0.021)), w3 = texture2D(uNoise, at_ * 0.9), w4 = texture2D(uNoise, at_ * 5.1);
        gPane = smoothstep(0.3, 0.14, texture2D(roughnessMap, vRoughnessMapUv).g); vec3 bare = diffuseColor.rgb;
        diffuseColor.rgb *= (0.76 + 0.42 * w1.r) * (0.84 + 0.3 * w2.g) * (0.9 + 0.2 * w3.b) * (0.92 + 0.16 * w4.r) * mix(vec3(1.0), vec3(1.05, 0.99, 0.9), w1.b); diffuseColor.rgb *= 1.0 - 0.34 * exp(-max(vOut.y, 0.0) * 1.3) * (0.4 + w2.r);
        gRoom = vec3(0.0); vec2 cell = vMapUv * 4.0; gId = floor(cell) + floor(vec2(vOut.x + vOut.z * 1.7, vOut.x - vOut.z) * 0.02) * 13.0 + vFace.xz * 31.0;
        if (gPane > 0.01) { vec3 see = normalize(vOut - cameraPosition), across = vec3(vFace.z, 0.0, -vFace.x); gRoom = lookIn(${shop ? 'vec2(fract(cell.x), vMapUv.y)' : 'fract(cell)'}, ${shop ? 'vec2(gId.x, 3.0 + vFace.x)' : 'gId'}, vec3(dot(see, across), see.y, max(0.02, -dot(see, vFace)))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.016, 0.018) + 0.03 * w2.g * w3.r, gPane); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.035 + 0.12 * w2.g * w2.g, gPane);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gPane;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (gPane > 0.5) { normal = normalize(vNormal); normal = normalize(normal + (viewMatrix * vec4(h1(gId + 2.0) - 0.5, (h1(gId + 5.0) - 0.5) * 0.8, h1(gId + 9.0) - 0.5, 0.0)).xyz * 0.022 + (w1.gbr - 0.5) * 0.012); }')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = gRoom * gPane * ${shop ? 'mix(0.5, 1.25, uNight)' : '0.8'};`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\nmaterial.specularColor = mix(material.specularColor, vec3(${office ? '0.3, 0.33, 0.36' : '0.11'}), gPane);`);
  };
  m.customProgramCacheKey = () => `rooms-${kind}`; return m;
}

/* ---------------------------------------------------------------- built parts, facing +z, the wall at z = 0 */

const box = (w, h, d, x, y, z, color) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const cyl = (a, b, h, n, x, y, z, color) => tinted(new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z), color);
const soft = (w, h, d, x, y, z, color, k = 0.015) => {         // a box with a chamfer all round, so its edges catch the light
  const s = new THREE.Shape(); const a = w / 2 - k, b = h / 2 - k; s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
  return tinted(new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, d - k * 2), bevelEnabled: true, bevelSize: k, bevelThickness: k, bevelSegments: 2, steps: 1 }).translate(x, y, z - d / 2 + k), color);
};
const turned = (pts, n, x, y, z, color) => tinted(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n).translate(x, y, z), color);

// one bay of shopfront, 4.4 m wide: it stands 0.35 m in front of the glass
export function shopBay(style) {
  const list = [], W = 4.4, white = '#ffffff', stone = '#d8d2c4', D = -0.35, brass = '#b8954a', f = (a, b, c, x, y, z, col = white, k) => list.push(soft(a, b, c, x, y, z, col, k)), X = (px) => ((px + 26) / 512 - 0.5) * W, Y = (py) => (1 - py / 512) * 4.25;
  for (const s of [-1, 1]) { const x = s * (W / 2 - 0.13);     // pilasters shared with the next bay
    if (style === 1) { f(0.26, 3.05, 0.2, x, 1.83, -0.02, stone); f(0.34, 0.32, 0.3, x, 0.16, 0.02, stone, 0.03); f(0.34, 0.12, 0.3, x, 3.3, 0.02, stone); f(0.13, 2.5, 0.03, x, 1.8, 0.09, '#c9c2b2'); }
    else if (style === 2) { list.push(turned([[0.13, 0], [0.13, 0.12], [0.1, 0.18], [0.09, 0.3], [0.08, 3.0], [0.1, 3.08], [0.13, 3.14], [0.13, 3.3]], 20, x, 0, 0, '#3a3d3e')); f(0.3, 0.1, 0.3, x, 3.33, 0.0, '#3a3d3e'); }
    else { f(0.26, 3.32, 0.16, x, 1.66, -0.04, white); f(0.3, 0.24, 0.22, x, 0.12, -0.02, '#8d8778'); } }
  // window frames follow the glass; the panes run from 0.5 m (door: 0.07 m) to 3.3 m
  const edge = [[14, 164, 452], [174, 286, 504], [296, 446, 452]], top = Y(112), t = 0.07, z = D + 0.05;
  for (const [a, b, low] of edge) { const x0 = X(a), x1 = X(b), y0 = Y(low), mid = (x0 + x1) / 2, h = top - y0; for (const x of [x0, x1]) f(t, h + t, 0.1, x, y0 + h / 2, z); f(x1 - x0, t, 0.1, mid, top, z); f(x1 - x0, t, 0.12, mid, y0, z); f(x1 - x0, 0.05, 0.08, mid, 2.62, z); }
  for (const [a, b] of [[14, 164], [296, 446]]) {              // stall riser with a panel, and a deep sill
    const x0 = X(a), x1 = X(b), mid = (x0 + x1) / 2, w = x1 - x0; f(w + 0.1, 0.44, 0.24, mid, 0.22, D + 0.13); f(w - 0.16, 0.26, 0.03, mid, 0.24, D + 0.262, '#dcdcdc', 0.02); f(w + 0.14, 0.05, 0.34, mid, 0.475, D + 0.17, stone); if (style === 2) for (let i = 1; i < 3; i++) f(0.04, 2.1, 0.06, lerp_(x0, x1, i / 3), 1.55, z); }
  { const x0 = X(174), x1 = X(286), mid = (x0 + x1) / 2; f(x1 - x0 - 0.1, 0.24, 0.06, mid, 0.2, z + 0.02); for (const y of [0.95, 1.25]) list.push(tinted(new THREE.TorusGeometry(0.03, 0.009, 8, 14, PI).rotateZ(y > 1 ? 0 : PI).rotateY(PI / 2).translate(x1 - 0.14, y, z + 0.06), brass)); list.push(cyl(0.013, 0.013, 0.3, 10, x1 - 0.14, 1.1, z + 0.09, brass)); f(x1 - x0 + 0.1, 0.04, 0.5, mid, 0.02, D + 0.26, '#9b968a'); f(0.22, 0.14, 0.008, mid, 1.6, z + 0.03, '#f4efe2', 0.002); }
  f(W, 0.12, 0.42, 0, top + 0.1, -0.16); f(W, 0.78, 0.16, 0, 3.86, -0.1); f(W, 0.07, 0.3, 0, 4.26, 0.0, white); f(W, 0.05, 0.2, 0, 3.44, 0.0);         // fascia board with mouldings
  for (const s of [-1, 1]) { f(0.2, 0.86, 0.3, s * (W / 2 - 0.1), 3.86, 0.02, style === 0 ? white : stone); f(0.14, 0.2, 0.36, s * (W / 2 - 0.1), 3.6, 0.03, style === 0 ? white : stone, 0.04); }
  for (const x of [-1.2, 0, 1.2]) { list.push(tinted(new THREE.TorusGeometry(0.2, 0.012, 6, 14, PI).rotateY(PI / 2).translate(x, 4.26, 0.24), '#2a2c2e'), tinted(new THREE.ConeGeometry(0.085, 0.13, 16, 1, true).translate(x, 4.24, 0.44), '#2a2c2e')); }      // lamps over the sign
  return fuse(list);
}
function lerp_(a, b, t) { return a + (b - a) * t; }

export const FITTINGS = {
  cornice: (w) => { const l = [soft(w, 0.16, 0.5, 0, 0.42, 0.25, '#ffffff'), soft(w, 0.1, 0.38, 0, 0.29, 0.19, '#f4f2ec'), soft(w, 0.12, 0.16, 0, -0.3, 0.08, '#f4f2ec')], n = 6; for (let i = 0; i < n; i++) l.push(soft(0.13, 0.17, 0.2, ((i + 0.5) / n - 0.5) * w, 0.15, 0.1, '#ffffff', 0.012)); for (const x of [-w / 2 + 0.16, 0]) { l.push(soft(0.16, 0.46, 0.2, x, 0.0, 0.1, '#ffffff', 0.03), soft(0.18, 0.16, 0.34, x, 0.18, 0.17, '#ffffff', 0.03)); } return fuse(l); },
  cooler: () => { const l = [soft(0.74, 0.5, 0.42, 0, 0, 0.27, '#dcdcd6', 0.02), soft(0.8, 0.03, 0.5, 0, -0.27, 0.26, '#8b8d8c')]; for (let i = 0; i < 11; i++) l.push(box(0.62, 0.014, 0.02, 0, -0.17 + i * 0.034, 0.485, '#8e918f')); for (const x of [-0.3, 0.3]) l.push(tinted(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6).rotateX(-0.8).translate(x, -0.42, 0.2), '#6b6d6c')); return fuse(l); },
  pipe: (h) => { const l = [cyl(0.055, 0.055, h, 12, 0, h / 2, 0.1, '#ffffff')]; for (let y = 0.4; y < h; y += 1.13) l.push(soft(0.17, 0.05, 0.12, 0, y, 0.07, '#e2e2e2', 0.008)); return fuse(l); },
  green: () => { const r = rng(61), l = [soft(0.8, 0.22, 0.24, 0, 0.18, 0, '#8d5a3e', 0.02)]; for (let i = 0; i < 90; i++) { const a = r() * TAU, k = 0.1 + r() * 0.3, g = new THREE.PlaneGeometry(0.07 + r() * 0.05, 0.2 + r() * 0.22, 1, 3), p = g.attributes.position; for (let j = 0; j < p.count; j++) { const y = p.getY(j) + 0.15; p.setXYZ(j, p.getX(j) * Math.max(0.05, 1 - y * 2.4), y, y * y * 1.4); } g.rotateX(0.3 + r() * 0.7).rotateY(a).translate((r() - 0.5) * 0.68, 0.26, (r() - 0.5) * 0.14 + k * 0.1); g.computeVertexNormals(); l.push(tinted(g, `hsl(${88 + r() * 40}, ${30 + r() * 25}%, ${20 + r() * 22}%)`)); } for (let i = 0; i < 14; i++) l.push(tinted(new THREE.IcosahedronGeometry(0.03 + r() * 0.02, 1).translate((r() - 0.5) * 0.8, 0.38 + r() * 0.2, (r() - 0.5) * 0.24), ['#d8574a', '#e9b2c8', '#f0d06a'][i % 3])); return fuse(l); },
  chairs: () => { const l = [], c = '#e8e4da', seat = (x, t) => { const g = [soft(0.44, 0.035, 0.44, 0, 0.45, 0, c, 0.012), ...[0, 1, 2, 3].map((i) => box(0.09, 0.42, 0.018, -0.16 + i * 0.107, 0.72, -0.22, c)), soft(0.46, 0.05, 0.03, 0, 0.94, -0.22, c, 0.01)]; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.push(cyl(0.014, 0.012, 0.45, 8, a * 0.19, 0.225, b * 0.19, '#555a5c')); const m = fuse(g); m.rotateY(t).translate(x, 0, 0); return m; }; l.push(seat(-0.55, 0.9), seat(0.55, -0.9), cyl(0.27, 0.27, 0.025, 28, 0, 0.7, 0, '#6d5a45'), cyl(0.02, 0.02, 0.7, 10, 0, 0.35, 0, '#3a3d3e'), cyl(0.16, 0.18, 0.02, 20, 0, 0.01, 0, '#3a3d3e'), cyl(0.032, 0.026, 0.08, 14, 0.1, 0.75, 0.05, '#f3f0ea')); return fuse(l); },
  escape: (h) => {                                             // one floor of an iron fire escape: landing, rails and the flight up
    const l = [], c = '#33302d', W = 3.1, D = 1.05; for (let i = 0; i < 15; i++) l.push(box(W, 0.025, 0.035, 0, 0, 0.08 + (i / 14) * (D - 0.1), c)); for (const x of [-W / 2, 0, W / 2]) l.push(box(0.05, 0.06, D, x, -0.03, D / 2, c), tinted(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 8).rotateX(0.95).translate(x, -0.36, D * 0.48), c));
    for (const y of [0.5, 0.98]) { l.push(box(W, 0.035, 0.035, 0, y, D, c)); for (const x of [-W / 2, W / 2]) l.push(box(0.035, 0.035, D, x, y, D / 2, c)); } for (let i = 0; i <= 22; i++) l.push(cyl(0.008, 0.008, 0.98, 6, -W / 2 + (W * i) / 22, 0.49, D, c)); for (const x of [-W / 2, W / 2]) for (let i = 1; i < 7; i++) l.push(cyl(0.008, 0.008, 0.98, 6, x, 0.49, (D * i) / 7, c));
    const n = 12, run = 2.2; for (let i = 0; i < n; i++) l.push(box(0.26, 0.022, 0.52, -run / 2 + (run * i) / (n - 1), (h * (i + 0.5)) / n, D * 0.62, c)); const a = Math.atan2(h, run), len = Math.hypot(h, run); for (const z of [D * 0.62 - 0.27, D * 0.62 + 0.27]) { l.push(tinted(new THREE.BoxGeometry(len, 0.12, 0.02).rotateZ(a).translate(0, h / 2, z), c), tinted(new THREE.CylinderGeometry(0.014, 0.014, len, 6).rotateZ(a - PI / 2).translate(0, h / 2 + 0.85, z), c)); } return fuse(l);
  },
  dish: () => fuse([tinted(new THREE.SphereGeometry(0.4, 24, 10, 0, TAU, 0, 0.9).rotateX(-0.9 + PI).translate(0, 0.9, 0), '#d9dcdd'), cyl(0.025, 0.03, 0.7, 10, 0, 0.35, 0, '#7e8385')]),
};
