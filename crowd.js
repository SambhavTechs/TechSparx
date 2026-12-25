// The people of an open world map: how they look, how they move and what they are like.
//   Figure    one finely sculpted mesh per person: modelled lips, eyelids, brows and eyes, skin that lets a little
//             light through, woven cloth with creases, combed hair. Lighter copies are used further away.
//   Movement  recorded once as rows of bone positions (six ways to walk, eleven things to do while standing or
//             sitting) and played back on the graphics card, blended from one to the next
//   Character everyone has a temper, a pace and an errand. They stroll in pairs, stand and chat, read their phone,
//             look in shop windows, rest on benches, watch the sea, glance at you, and mind being stared at,
//             bumped into or nearly run over, each in their own way
// All of it is made here from code. Words people say are written for TechSparx.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth, lighten } from './open-world.js';

const { PI } = Math, TAU = PI * 2, rand = (a, b) => a + Math.random() * (b - a), pick = (list) => list[Math.floor(Math.random() * list.length)];
const bell = (x, y, a, b) => Math.exp(-((x * x) / (a * a) + (y * y) / (b * b)));
const CLOTH = 0, SKIN = 1, HAIR = 2, EYE = 3, SHOE = 4, PHONE = 5, LID = 6, CUP = 7;
const IRIS = ['#7a4a26', '#6a3f22', '#8a5c30', '#94803f', '#6d8c6c', '#6f93b4', '#8ba0ae'];

/* ---------------------------------------------------------------- one face */

// The head by its anatomy, in half head heights: the hairline, brows, foot of the nose and chin lie a third of a face apart,
// the eyes sit half way up. Width and depth follow profile curves; bone and flesh are then pushed in and out.
const along = (keys) => { const n = keys.length, m = keys.map((_, i) => { const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); }); return (t) => { if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n - 1][0]) return keys[n - 1][1]; let i = 0; while (keys[i + 1][0] < t) i++; const h = keys[i + 1][0] - keys[i][0], s = (t - keys[i][0]) / h, a = s * s, b = a * s; return (2 * b - 3 * a + 1) * keys[i][1] + (b - 2 * a + s) * h * m[i] + (3 * a - 2 * b) * keys[i + 1][1] + (b - a) * h * m[i + 1]; }; };
const WIDE = along([[-1, 0], [-0.985, 0.13], [-0.93, 0.25], [-0.82, 0.375], [-0.66, 0.505], [-0.48, 0.595], [-0.28, 0.645], [-0.08, 0.675], [0.12, 0.685], [0.36, 0.68], [0.56, 0.625], [0.74, 0.51], [0.88, 0.345], [0.97, 0.165], [1, 0]]);
const FORE = along([[-1, 0.46], [-0.985, 0.6], [-0.93, 0.685], [-0.84, 0.715], [-0.72, 0.7], [-0.6, 0.735], [-0.44, 0.755], [-0.2, 0.765], [0, 0.775], [0.16, 0.81], [0.34, 0.815], [0.54, 0.745], [0.72, 0.6], [0.87, 0.4], [0.97, 0.18], [1, -0.05]]);
const REAR = along([[-1, -0.46], [-0.93, -0.28], [-0.8, -0.02], [-0.6, 0.32], [-0.35, 0.65], [-0.08, 0.86], [0.2, 0.955], [0.45, 0.93], [0.68, 0.76], [0.86, 0.5], [0.96, 0.24], [1, 0.05]]);
const MIDST = along([[-1, 0.46], [-0.9, 0.33], [-0.7, 0.1], [-0.4, -0.04], [0, -0.06], [1, -0.05]]);
const EYE_AT = { x: 0.298, y: 0.0, z: 0.602, r: 0.112 }, MOUTH = -0.612;
function visage(dx, dy, dz, f) {
  const w = Math.max(1e-6, Math.sqrt(Math.max(0, 1 - dy * dy))), y = dy, s = clamp(dx / w, -1, 1), c = clamp(dz / w, -1, 1), jaw = 1 + (f[0] - 0.5) * 0.17 * smooth(-0.1, -0.7, y), mid = MIDST(y);
  let x = WIDE(y) * jaw * Math.sign(s) * Math.abs(s) ** 0.88, z = c > 0 ? mid + (FORE(y) - mid) * c ** 0.8 : mid - (REAR(y) + mid) * (-c) ** 0.9, Y = y;
  const front = smooth(0.12, 0.5, c); if (front <= 0) return [x, y, z];
  const a = Math.abs(x), wide = 0.84 + f[1] * 0.42, long = 0.9 + f[3] * 0.2, u = 1 - 0.32 * bell(x, 0, 0.032, 1), full = 0.75 + f[2] * 0.6;
  z += front * (
    -0.082 * bell(a - 0.3, y - 0.005, 0.165, 0.082) - 0.05 * bell(a - 0.155, y - 0.015, 0.05, 0.065)                               // eye sockets
    + (0.024 + f[2] * 0.02) * bell(a - 0.25, y - 0.155, 0.2, 0.05) - 0.012 * bell(x, y - 0.17, 0.05, 0.06)                           // brow ridge
    + long * (0.055 * smooth(0.17, 0.0, y) + 0.135 * smooth(0.05, -0.33, y)) * bell(x, 0, 0.05 + 0.03 * smooth(0, -0.35, y), 1) * smooth(-0.452, -0.388, y)      // bridge of the nose
    + 0.045 * bell(x, y + 0.352, 0.072 * wide, 0.052) + 0.088 * bell(a - 0.098 * wide, y + 0.378, 0.04, 0.044) - 0.045 * bell(a - 0.047 * wide, y + 0.43, 0.026, 0.017) - 0.018 * bell(a - 0.155 * wide, y + 0.36, 0.022, 0.05)      // tip, wings, nostrils
    + (0.022 + f[3] * 0.022) * bell(a - 0.45, y + 0.13, 0.15, 0.09) - (0.03 - f[0] * 0.02) * bell(a - 0.47, y + 0.47, 0.12, 0.15)     // cheekbone, hollow under it
    + 0.034 * bell(x, y + 0.6, 0.25, 0.14) - 0.014 * bell(x, y + 0.505, 0.026, 0.05)                                                  // round of the teeth, groove above the lip
    + 0.03 * full * u * bell(x, y + 0.575, 0.165, 0.026) + 0.038 * full * bell(x, y + 0.655, 0.13, 0.035) - 0.034 * bell(x, y - MOUTH + 0.011 * Math.cos(x * 17), 0.19, 0.011) - 0.016 * bell(a - 0.212, y - MOUTH, 0.028, 0.03)
    - 0.03 * bell(x, y + 0.735, 0.17, 0.035) + 0.036 * bell(x, y + 0.865, 0.135, 0.075) - 0.013 * bell(a - 0.19 + (y + 0.44) * 0.35, y + 0.52, 0.022, 0.1));     // chin, smile lines
  x += Math.sign(x) * front * 0.014 * bell(a - 0.6, y + 0.12, 0.12, 0.1);
  return [x, Y, z];
}
// an ear: rim, bowl and lobe
function ears(s, r, high, skin) {
  for (const side of [-1, 1]) {
    const place = (g) => g.rotateX(-0.16).rotateY(side * 0.42).translate(side * 0.632 * r, high - 0.16 * r, -0.1 * r), rim = [];
    for (let i = 0; i <= 26; i++) { const a = -0.9 + (i / 26) * 4.5, up = Math.sin(a), k = 1 - 0.3 * smooth(-0.2, -1, up); rim.push(new THREE.Vector3(side * (0.055 + 0.02 * up) * r, up * 0.245 * r, (-0.03 - Math.cos(a) * 0.13 * k) * -r * -1)); }
    s.add(place(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 40, 0.026 * r, 9)), skin);
    s.add(place(new THREE.SphereGeometry(1, 22, 16).scale(0.045 * r, 0.235 * r, 0.14 * r).translate(side * 0.026 * r, 0, -0.015 * r)), skin);
    s.add(place(new THREE.SphereGeometry(1, 14, 10).scale(0.034 * r, 0.07 * r, 0.062 * r).translate(side * 0.035 * r, -0.2 * r, 0.035 * r)), skin);
    s.add(place(new THREE.SphereGeometry(1, 12, 8).scale(0.03 * r, 0.05 * r, 0.03 * r).translate(side * 0.045 * r, -0.03 * r, 0.075 * r)), skin);
  }
}

/* ---------------------------------------------------------------- one person */

export function figure(person, parts) {
  const { Sculpt, buildHead, buildBody, face, HEAD, B, BODY, SX, WR, adult } = parts, r = HEAD.r, hash = (k) => { const x = Math.sin(k * 12.9898 + (person.persona?.face?.[0] ?? 0.5) * 78.233 + (person.persona?.face?.[1] ?? 0.5) * 37.7) * 43758.5453; return x - Math.floor(x); };
  const feat = [...(person.persona?.face ?? [0.5, 0.5, 0.5, 0.5])]; feat.fine = visage; feat.ears = ears;
  const skin = new THREE.Color(person.skin), hair = new THREE.Color(person.hairColor), same = (c, i, k) => Math.abs(c[i] - k.r) + Math.abs(c[i + 1] - k.g) + Math.abs(c[i + 2] - k.b) < 1e-4;
  const at = (x, y, z) => [x * r, HEAD.y + y * r, z * r], list = [];
  // where the surface of the face is, in front of the point (x, y)
  const front = (x, y) => { const w = Math.sqrt(1 - y * y), s = Math.min(0.98, (Math.abs(x) / WIDE(y)) ** (1 / 0.88)); return visage(Math.sign(x) * s * w, y, Math.sqrt(1 - s * s) * w, feat)[2]; }, above = (v) => { const l = v.length(), q = visage(v.x / l, v.y / l, v.z / l, feat); return l > Math.hypot(...q) * 1.012; };
  const put = (g, stuff, onHead) => {
    const n = g.attributes.position.count, P = g.attributes.position.array, C = g.attributes.color.array, out = new THREE.BufferGeometry(), S = new Float32Array(n), T = new Float32Array(n), bone = new Float32Array(n * 4), weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      S[i] = typeof stuff === 'function' ? stuff(C, i * 3, P, i * 3) : stuff;
      if (onHead === true) { T[i] = smooth(-0.03, 0.07, P[i * 3 + 1]); bone[i * 4] = B.chest; weight[i * 4] = 1 - T[i]; bone[i * 4 + 1] = 14; weight[i * 4 + 1] = T[i]; P[i * 3 + 1] += BODY.neck.y; }
      else if (onHead != null) { bone[i * 4] = onHead; weight[i * 4] = 1; }
      else for (let c = 0; c < 4; c++) { bone[i * 4 + c] = g.attributes.skinIndex.array[i * 4 + c]; weight[i * 4 + c] = g.attributes.skinWeight.array[i * 4 + c]; }
    }
    out.setAttribute('position', g.attributes.position); out.setAttribute('normal', g.attributes.normal); out.setAttribute('color', g.attributes.color);
    out.setAttribute('aBone', new THREE.BufferAttribute(bone, 4)); out.setAttribute('aWeight', new THREE.BufferAttribute(weight, 4)); out.setAttribute('aStuff', new THREE.BufferAttribute(S, 1)); out.setAttribute('aTurn', new THREE.BufferAttribute(T, 1));
    out.setIndex(g.index); list.push(out);
  };
  const body = buildBody(person), shoe = body.attributes.position.array;
  put(body, (c, i) => (same(c, i, skin) ? SKIN : shoe[i + 1] < 0.1 ? SHOE : CLOTH), null);

  /* the head: skin with the colour a living face has */
  const { head, tail } = buildHead(person, feat, true), P = head.attributes.position.array, C = head.attributes.color.array, tag = new Float32Array(P.length / 3), beard = adult && ['short', 'buzz', 'locs', 'afro', 'curly'].includes(person.hair) && hash(3) < 0.55 ? 0.1 + hash(4) * 0.36 : 0;
  const lip = skin.clone().multiply(new THREE.Color(0.9, 0.52, 0.5)).lerp(new THREE.Color('#9a4540'), 0.3 * clamp(skin.g * 2.4, 0.15, 1)), c = new THREE.Color();
  for (let i = 0; i < tag.length; i++) {
    if (!same(C, i * 3, skin)) { tag[i] = HAIR; continue; }
    tag[i] = SKIN;
    const x = P[i * 3] / r, y = (P[i * 3 + 1] - HEAD.y) / r, z = P[i * 3 + 2] / r, a = Math.abs(x), f = smooth(0.2, 0.6, z);
    if (f <= 0) { continue; }
    c.fromArray(C, i * 3);
    const mouth = f * smooth(1, 0.74, Math.hypot(x / 0.222, (y - MOUTH) / (y > MOUTH ? 0.062 - 0.013 * bell(x, 0, 0.035, 1) : 0.078)));
    const stubble = beard * f * smooth(-0.38, -0.78, y + 0.3 * smooth(0.25, 0.62, a)) * smooth(0.0, 0.05, Math.hypot(x / 1.7, (y - MOUTH) * 1.2) - 0.1) + beard * f * bell(x, y + 0.51, 0.2, 0.035);
    c.multiplyScalar(1 - f * 0.2 * bell(a - 0.29, y - 0.03, 0.16, 0.085) - f * 0.1 * bell(a - 0.27, y + 0.11, 0.11, 0.03) - f * 0.24 * bell(x, y + 0.45, 0.1, 0.022) - f * 0.55 * bell(a - 0.046, y + 0.432, 0.02, 0.012) - f * 0.13 * bell(x, y + 0.735, 0.18, 0.04) - f * 0.1 * bell(a - 0.19 + (y + 0.44) * 0.35, y + 0.52, 0.02, 0.09));
    if (stubble > 0) c.lerp(hair, Math.min(0.55, stubble));
    if (mouth > 0) c.lerp(lip, mouth * 0.85);
    const line = f * bell(0, y - MOUTH + 0.011 * Math.cos(x * 17), 1, 0.0085) * smooth(0.225, 0.19, a); c.multiplyScalar(1 - 0.6 * line);
    c.toArray(C, i * 3);
  }
  put(head, (_, i) => tag[i / 3], true);
  /* locks of hair laid over it, combed away from the crown */
  if (person.hair !== 'none' && person.hair !== 'locs') {
    const s = new Sculpt(false), N = head.attributes.normal.array, roots = [], style = person.hair, wild = style === 'curly' || style === 'afro', many = { buzz: 700, short: 1500, curly: 2000, afro: 2600 }[style] ?? 1300, tone = new THREE.Color(), v = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3(), w = new THREE.Vector3(), crown = new THREE.Vector3(0.12, 1.0, -0.42), q = new THREE.Vector3(), skull = new THREE.Vector3(), pts = [], faces = [], tones = [];
    for (let i = 0; i < tag.length; i++) if (tag[i] === HAIR) { v.set(P[i * 3], P[i * 3 + 1] - HEAD.y - BODY.neck.y, P[i * 3 + 2]).divideScalar(r); if (above(v) && !(v.z > 0.35 && v.y < 0.42)) roots.push(i); }
    for (let k = 0; k < many && roots.length; k++) {
      const i = roots[Math.floor(hash(k + 10) * roots.length)]; v.set(P[i * 3], P[i * 3 + 1] - HEAD.y - BODY.neck.y, P[i * 3 + 2]).divideScalar(r); n.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
      if (person.kind === 'worker' && v.y > 0.35) continue;
      d.copy(v).sub(crown); d.x += (hash(k + 0.3) - 0.5) * (wild ? 3 : 0.5); d.y += (hash(k + 0.5) - 0.5) * (wild ? 3 : 0.3); d.z += (hash(k + 0.7) - 0.5) * (wild ? 3 : 0.35);
      if (style === 'bun' || style === 'ponytail') d.copy(skull.set(0, 0.5, -1)).sub(v);
      d.addScaledVector(n, -d.dot(n)).normalize(); w.crossVectors(d, n).normalize();
      const len = (style === 'buzz' ? 0.05 : style === 'short' ? 0.2 : wild ? 0.13 : 0.34) * (0.6 + 0.7 * hash(k + 0.9)) * (style === 'short' && v.z > 0.45 && v.y < 0.75 ? 0.55 : 1), wide = (style === 'buzz' ? 0.012 : wild ? 0.022 : 0.03) * (0.7 + 0.6 * hash(k + 0.11)), lift = (wild ? 0.07 : style === 'buzz' ? 0.012 : 0.03) * (0.5 + hash(k + 0.21)), base = pts.length;
      tone.copy(hair).multiplyScalar(0.62 + 0.85 * hash(k + 0.41));
      for (let j = 0; j <= 4; j++) { const t = j / 4, x = wide * (j === 4 ? 0.12 : 1 - 0.55 * t); q.copy(v).multiplyScalar(0.985).addScaledVector(d, len * t).addScaledVector(n, lift * Math.sin(PI * (0.15 + 0.8 * t)) - len * len * t * t * 0.5 + 0.008).addScaledVector(w, wild ? 0.03 * Math.sin(t * 7 + k) : 0.012 * Math.sin(t * 3 + k)); for (const e of [-1, 0, 1]) { pts.push(at(q.x + w.x * x * e + n.x * (e ? 0 : x * 0.5), q.y + w.y * x * e + n.y * (e ? 0 : x * 0.5), q.z + w.z * x * e + n.z * (e ? 0 : x * 0.5))); tones.push(tone.r * (0.72 + 0.4 * t), tone.g * (0.72 + 0.4 * t), tone.b * (0.72 + 0.4 * t)); } }
      for (let j = 0; j < 4; j++) for (const e of [0, 1]) { const a = base + j * 3 + e; faces.push([a, a + 1, a + 4], [a, a + 4, a + 3]); }
    }
    if (faces.length) {
      const A = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3(), [a, b, c2] = faces[0].map((x) => pts[x]); D.fromArray(b).sub(A.fromArray(a)); E.fromArray(c2).sub(A); D.cross(E); A.y -= HEAD.y;
      s.piece(pts, D.dot(A) < 0 ? faces.map(([x, y, z]) => [x, z, y]) : faces, '#fff');
      const g = s.done(); g.attributes.color.array.set(tones); put(g, HAIR, true);
    }
  }
  if (tail && (person.hair === 'long' || person.hair === 'bob')) {      // long hair: overlapping locks that hang from the crown and curve in at the ends
    const s = new Sculpt(false), pts = [], faces = [], tones = [], tone = new THREE.Color(), end = person.hair === 'long' ? -1.75 : -0.86, J = 12;
    for (let k = 0; k < 420; k++) {
      const layer = k % 3, a = lerp(0.86, TAU - 0.86, hash(k + 0.13)), sin = Math.sin(a), cos = Math.cos(a), low = end + 0.28 * hash(k + 0.37) + 0.12 * layer, base = pts.length, wide = 0.045 + 0.035 * hash(k + 0.7), wave = hash(k + 0.9) * 6;
      tone.copy(hair).multiplyScalar(0.55 + 0.75 * hash(k + 0.51) - 0.1 * (2 - layer));
      for (let j = 0; j <= J; j++) {
        const t = j / J, y = lerp(0.62 - 0.3 * hash(k + 0.6), low, t), cap = y > 0 ? 1 - 0.5 * (y / 0.95) ** 2.4 : 1, R = (0.735 + 0.035 * layer + 0.05 * smooth(0, -0.6, y) - 0.1 * smooth(0.6, 1, t)) * cap, out = 0.014 * Math.sin(t * 9 + wave), x = sin * R * 0.97, z = cos * (cos < 0 ? R * 1.3 : R) - 0.06 - 0.05 * t, w = wide * (1 - 0.7 * t ** 3);
        for (const e of [-1, 0, 1]) { const h = e ? 0 : 0.02; pts.push(at(x + cos * w * e + sin * (h + out) + 0.02 * Math.sin(t * 5 + wave), y, z - sin * w * e + cos * (h + out))); const d = (0.7 + 0.35 * t) * (e ? 0.8 : 1.1); tones.push(tone.r * d, tone.g * d, tone.b * d); }
      }
      for (let j = 0; j < J; j++) for (const e of [0, 1]) { const q = base + j * 3 + e; faces.push([q, q + 3, q + 4], [q, q + 4, q + 1]); }
    }
    const turned = faces.flatMap(([x, y, z]) => [[x, y, z], [x, z, y].map((i) => i + pts.length)]); s.piece([...pts, ...pts.map((q) => [...q])], turned, '#fff'); const g = s.done(); g.attributes.color.array.set([...tones, ...tones]); put(g, HAIR, true);
  } else if (tail) put(tail, HAIR, true);

  /* eyes, lids and brows */
  const iris = new THREE.Color(IRIS[Math.floor(hash(1) * IRIS.length)]), white = new THREE.Color('#b9b0a7'), pink = new THREE.Color('#a87a6d'), lash = new THREE.Color('#1d1310'), R = EYE_AT.r, eye = EYE_AT;
  const sheet = (cols, rows, point, color, stuff) => {        // a small curved patch
    const s = new Sculpt(false), pts = [], faces = [], paint = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const u = i / cols, v = j / rows; pts.push(at(...point(u, v))); paint.push(color(u, v)); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const k = j * (cols + 1) + i; faces.push([k, k + 1, k + cols + 2], [k, k + cols + 2, k + cols + 1]); }
    // facing outwards
    const [A, D, E] = [pts[faces[(faces.length / 2) | 0][0]], pts[faces[(faces.length / 2) | 0][1]], pts[faces[(faces.length / 2) | 0][2]]], nz = (D[0] - A[0]) * (E[1] - A[1]) - (D[1] - A[1]) * (E[0] - A[0]);
    s.piece(pts, nz < 0 ? faces.map(([x, y, z]) => [x, z, y]) : faces, '#fff');
    const g = s.done(); paint.forEach((k, i) => k.toArray(g.attributes.color.array, i * 3));
    put(g, stuff, true);
  };
  for (const side of [-1, 1]) {
    const dir = (u, v, k) => [side * eye.x + Math.sin(u) * Math.cos(v) * R * k, eye.y + Math.sin(v) * R * k, eye.z + Math.cos(u) * Math.cos(v) * R * k];
    sheet(28, 24, (u, v) => { const a = u * TAU, t = v * 1.45, q = Math.sin(t); return [side * eye.x + Math.cos(a) * q * R, eye.y + Math.sin(a) * q * R, eye.z + Math.cos(t) * R * (t < 0.5 ? 1.015 : 1)]; }, (u, v) => {
      const t = v * 1.45, k = new THREE.Color();
      if (t < 0.17) return k.set('#070505');
      if (t < 0.49) return k.copy(iris).multiplyScalar((0.75 + 0.9 * (t - 0.17)) * (0.8 + 0.4 * Math.abs(Math.sin(u * 60))) * (t > 0.44 ? 0.45 : 1.25));
      return k.copy(white).lerp(pink, smooth(0.6, 1.1, t)).multiplyScalar(1 - 0.35 * smooth(0.1, 0.32, t * Math.sin(u * TAU)));
    }, EYE);
    const open = (u) => Math.max(0, 1 - (u / 1.02) ** 2), slant = (u) => side * u * 0.05;
    const skinTone = (v, dark) => (v < 0.09 && dark ? lash.clone() : skin.clone().multiplyScalar(lerp(0.82, 0.93, v)));
    sheet(24, 9, (u, v) => { const h = lerp(-1.3, 1.3, u), e = 0.235 * open(h) ** 0.72 + slant(h); return dir(h, lerp(e, 1.25, v), v < 0.08 ? 1.13 : lerp(1.1, 1.02, v)); }, (u, v) => skinTone(v, true), LID);
    sheet(24, 7, (u, v) => { const h = lerp(-1.3, 1.3, u), e = -0.275 * open(h) ** 0.8 + slant(h); return dir(h, lerp(e, -1.2, v), lerp(1.08, 0.99, v)); }, (u, v) => skinTone(v, false), SKIN);
    // a brow: short hairs lying outwards
    const s = new Sculpt(false), n = 34, thick = adult ? 0.8 : 0.6, browed = `#${hair.clone().lerp(skin, 0.3).getHexString()}`;
    for (let k = 0; k < n * 3; k++) {
      const t = (k % n) / n, row = Math.floor(k / n) - 1, x = 0.12 + t * 0.4, y = 0.135 + 0.055 * Math.sin(t * PI * 0.8 + 0.35) - 0.03 * t + row * 0.016 * (1 - t * 0.7) + 0.02 * feat[2], len = 0.07 * (1 - t * 0.35), up = lerp(0.9, -0.25, t), z = front(x, y) + 0.004, x2 = x + len * Math.cos(up * 0.8), y2 = y + len * Math.sin(up * 0.8) * 0.6, z2 = front(x2, y2) + 0.01, w = 0.0085 * thick;
      s.piece([[x, y - w, z], [x, y + w, z], [x2, y2, z2], [x + len * 0.5, (y + y2) / 2, Math.max(z, z2) + 0.016]].map(([a, b, d]) => at(side * a, b, d)), side > 0 ? [[0, 3, 1], [1, 3, 2], [2, 3, 0]] : [[0, 1, 3], [1, 2, 3], [2, 0, 3]], browed);
    }
    put(s.done(), HAIR, true);
  }

  /* what they may be holding: it only shows when they use it */
  const thing = (g, color, stuff) => { const n = g.attributes.position.count, k = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) k.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); put(g, stuff, B.haR); };
  thing(new THREE.BoxGeometry(0.009, 0.148, 0.072, 1, 1, 1).translate(SX - 0.026, WR - 0.105, 0.004), '#101215', PHONE);
  thing(new THREE.BoxGeometry(0.001, 0.138, 0.064).translate(SX - 0.0312, WR - 0.105, 0.004), '#9fc4e8', PHONE);
  thing(new THREE.CylinderGeometry(0.036, 0.028, 0.105, 20).rotateX(PI / 2).translate(SX - 0.046, WR - 0.07, 0.03), '#f1ece2', CUP);
  thing(new THREE.CylinderGeometry(0.0375, 0.0375, 0.012, 20).rotateX(PI / 2).translate(SX - 0.046, WR - 0.07, 0.086), '#3a2a20', CUP);

  body.dispose(); head.dispose(); tail?.dispose();
  const done = mergeGeometries(list);
  list.forEach((g) => g.dispose());
  return done;
}

/* ------------------------------------------------------------------ movement */

// ways to walk
const GAITS = {
  easy: { stride: 1.36, lean: 0.03, roll: 0.045, twist: 0.12, arm: 0.4, bend: 0.28, head: 0 },
  brisk: { stride: 1.58, lean: 0.09, roll: 0.035, twist: 0.15, arm: 0.58, bend: 0.75, head: 0.03 },
  stroll: { stride: 1.14, lean: -0.02, roll: 0.05, twist: 0.08, arm: 0.2, bend: 0.2, head: -0.05, hands: 'pockets' },
  swagger: { stride: 1.38, lean: -0.05, roll: 0.085, twist: 0.2, arm: 0.5, bend: 0.32, head: -0.08, spread: 0.13 },
  weary: { stride: 0.98, lean: 0.14, roll: 0.06, twist: 0.06, arm: 0.2, bend: 0.24, head: 0.22 },
  scroll: { stride: 1.12, lean: 0.05, roll: 0.04, twist: 0.05, arm: 0.22, bend: 0.22, head: 0.42, hands: 'phone' },
  coffee: { stride: 1.28, lean: 0.02, roll: 0.045, twist: 0.08, arm: 0.34, bend: 0.26, head: 0, hands: 'cup' },
};
// arm shapes as [upper, lower] directions: x away from the body, y up, z forward; then a twist of the hand
const REST_ARM = [[0.13, -1, 0.02], [0.05, -1, 0.17], 0], POCKET = [[0.2, -1, -0.12], [-0.14, -1, 0.26], 0], PHONE_ARM = [[0.1, -1, 0.34], [-0.42, 0.42, 0.9], -1.25], CUP_ARM = [[0.12, -1, 0.12], [-0.2, 0.1, 1], 0], CROSS_A = [[0.16, -1, 0.26], [-0.95, 0.1, 0.42], 0], CROSS_B = [[0.16, -1, 0.2], [-0.95, 0.0, 0.52], 0], HIP_ARM = [[0.62, -0.85, -0.22], [-0.72, -0.72, 0.2], 0], RAIL = [[0.14, -0.9, 0.5], [-0.3, -0.05, 1], 0], LAP = [[0.1, -1, 0.32], [-0.3, -0.3, 1], 0];
const mix = (a, b, t) => [a[0].map((v, i) => lerp(v, b[0][i], t)), a[1].map((v, i) => lerp(v, b[1][i], t)), lerp(a[2], b[2], t)];
const S = (t, k = 1, o = 0) => Math.sin((t * k + o) * TAU), pulse = (t, a, b, soft = 0.06) => smooth(a, a + soft, t) * smooth(b, b - soft, t);
// things people do on the spot; t runs 0 to 1 and joins up with itself
const ACTS = {
  stand: { seconds: 7, at: (t) => ({ shift: 0.022 * S(t), roll: 0.03 * S(t), chest: [0.012 * S(t, 2), 0.05 * S(t, 1, 0.2), 0], head: [0.02 * S(t, 1, 0.1), 0.22 * pulse(t, 0.15, 0.45) - 0.25 * pulse(t, 0.6, 0.85), 0], R: REST_ARM, L: REST_ARM }) },
  pockets: { seconds: 8, at: (t) => ({ shift: 0.03 * S(t), roll: 0.04 * S(t), chest: [-0.03, 0.04 * S(t), 0], head: [-0.03 + 0.03 * S(t, 2), 0.3 * S(t, 1, 0.3), 0.03 * S(t)], R: POCKET, L: POCKET }) },
  phone: { seconds: 6, prop: 1, at: (t) => ({ shift: 0.02 * S(t), roll: 0.025 * S(t), chest: [0.05, 0, 0], head: [0.42 + 0.04 * S(t, 2), -0.1 + 0.05 * S(t), 0], R: mix(PHONE_ARM, [[0.1, -1, 0.36], [-0.4, 0.48, 0.88], -1.25], 0.5 + 0.5 * S(t, 3)), L: POCKET }) },
  crossed: { seconds: 7, at: (t) => ({ shift: -0.03 + 0.012 * S(t), roll: -0.045, chest: [-0.05 + 0.012 * S(t, 2), 0.05 * S(t), 0], head: [0.02, 0.16 * S(t, 1, 0.2), -0.04], R: CROSS_A, L: CROSS_B }) },
  hips: { seconds: 7, at: (t) => ({ shift: 0.035, roll: 0.06 + 0.012 * S(t), chest: [-0.03, 0.08 * S(t), -0.03], head: [0, 0.2 * S(t, 1, 0.4), 0.02], R: HIP_ARM, L: mix(REST_ARM, HIP_ARM, 0.0) }) },
  talk: { seconds: 6, at: (t) => { const a = pulse(t, 0.04, 0.4), b = pulse(t, 0.46, 0.9), w = 0.5 + 0.5 * S(t, 5); return { shift: 0.02 * S(t), roll: 0.03 * S(t), chest: [0.03 + 0.03 * a, 0.12 * S(t), 0], head: [0.05 * S(t, 4), 0.1 * S(t, 2), 0.05 * S(t, 1, 0.2)], R: mix(REST_ARM, mix([[0.3, -0.95, 0.32], [0.3, 0.05, 0.95], 0.5], [[0.4, -0.9, 0.35], [0.55, 0.35, 0.8], 0.8], w), a), L: mix(REST_ARM, mix([[0.24, -0.95, 0.3], [-0.2, 0.1, 0.95], 0.4], [[0.3, -0.95, 0.3], [0.3, 0.3, 0.9], 0.7], w), b) }; } },
  listen: { seconds: 6, at: (t) => ({ shift: -0.03, roll: -0.04, chest: [0.02, 0.05 * S(t), 0], head: [0.1 * pulse(t, 0.2, 0.3, 0.04) + 0.12 * pulse(t, 0.34, 0.44, 0.04) + 0.1 * pulse(t, 0.7, 0.8, 0.04), 0.05 * S(t), 0.07], R: mix(REST_ARM, CROSS_A, 0.92), L: [[0.14, -1, 0.12], [-0.8, -0.05, 0.5], 0] }) },
  laugh: { seconds: 3, at: (t) => { const k = Math.abs(S(t, 3)); return { shift: 0, roll: 0, chest: [0.1 + 0.05 * k, 0, 0.03], head: [-0.16 + 0.07 * k, 0.05, 0.05], R: mix(REST_ARM, [[0.1, -1, 0.3], [-0.6, 0.1, 0.7], 0], 0.9), L: REST_ARM }; } },
  wave: { seconds: 1.6, at: (t) => ({ shift: 0, roll: 0.02, chest: [-0.02, 0, 0], head: [0.03, 0, 0.04], R: [[0.6, -0.42, 0.35], [0.25 + 0.28 * S(t, 2), 1, 0.25], 0], L: REST_ARM }) },
  protest: { seconds: 1.8, at: (t) => { const k = Math.abs(S(t, 1)); return { shift: 0, roll: 0, chest: [0.07 * k, 0, 0], head: [0.05, 0, 0.08 * S(t, 2)], R: [[0.55, -0.8, 0.3], [0.7, 0.2 + 0.5 * k, 0.7], 1], L: [[0.55, -0.8, 0.3], [0.7, 0.1 + 0.5 * k, 0.7], 1] }; } },
  startle: { seconds: 1.4, at: (t) => ({ crouch: 0.07, shift: 0, roll: 0, chest: [-0.12, 0, 0], head: [-0.04, 0, 0], R: [[0.4, -0.8, 0.45], [0.05, 0.85, 0.7], 0.5], L: [[0.4, -0.8, 0.45], [0.05, 0.8, 0.7], 0.5] }) },
  gaze: { seconds: 8, at: (t) => ({ shift: 0.02 * S(t), roll: 0.02 * S(t), chest: [0.22, 0.05 * S(t), 0], head: [-0.2, 0.35 * S(t), 0], R: RAIL, L: RAIL }) },
  sit: { seconds: 9, sit: true, at: (t) => ({ chest: [-0.12 + 0.015 * S(t, 2), 0.06 * S(t), 0], head: [0.08, 0.45 * S(t), 0], R: LAP, L: LAP }) },
  sitPhone: { seconds: 7, sit: true, prop: 1, at: (t) => ({ chest: [0.1, 0, 0], head: [0.42 + 0.03 * S(t, 2), 0, 0], R: mix(PHONE_ARM, [[0.1, -1, 0.4], [-0.4, 0.3, 0.95], -1.25], 0.6), L: LAP }) },
  sitTalk: { seconds: 6, sit: true, at: (t) => ({ chest: [-0.02, 0.14 * S(t), 0], head: [0.05 * S(t, 4), 0.12 * S(t), 0.04], R: mix(LAP, [[0.3, -0.9, 0.4], [0.35, 0.25, 0.9], 0.6], pulse(t, 0.1, 0.55) * (0.7 + 0.3 * S(t, 4))), L: LAP }) },
};

// Every movement as rows of bone positions; three texels a bone.
export function motionClips(parts, frames = 40) {
  const { B, REST, HIP, TH, SH, BODY } = parts, spots = [...REST, [0, BODY.neck.y, 0]], width = spots.length * 3, names = [...Object.keys(GAITS), ...Object.keys(ACTS)], data = new Float32Array(width * frames * names.length * 4), clips = {};
  const bones = spots.map(() => new THREE.Bone()), hold = new THREE.Group(), m = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YXZ'), DOWN = new THREE.Vector3(0, -1, 0), v0 = new THREE.Vector3(), v1 = new THREE.Vector3();
  const parent = [null, null, B.chest, B.uaR, B.faR, B.chest, B.uaL, B.faL, B.pelvis, B.thR, B.shR, B.pelvis, B.thL, B.shL, B.chest];
  bones.forEach((x, i) => { const p = parent[i]; x.position.fromArray(spots[i]); if (p == null) hold.add(x); else { x.position.sub(new THREE.Vector3().fromArray(spots[p])); bones[p].add(x); } });
  const near = (p, c, w) => { let d = Math.abs(p - c); if (d > PI) d = TAU - d; return Math.exp(-(d * d) / (w * w)); };
  const leg = (ph, stride) => { const p = ((ph % TAU) + TAU) % TAU, A = Math.asin(stride / 4 / 0.8), k = stride / 1.34; return { hip: A * Math.cos(p) + 0.05, knee: 0.07 + 0.13 * near(p, 0.32 * PI, 0.55) + 1.0 * k * near(p, 1.43 * PI, 0.95), foot: 0.3 * near(p, 0, 0.42) - 0.62 * k * near(p, 1.12 * PI, 0.6) + 0.1 * near(p, 1.75 * PI, 0.6) }; };
  const drop = (g) => { let d = -1; for (const [y, z] of [[-0.092, -0.052], [-0.092, 0.1], [-0.082, 0.16]]) d = Math.max(d, -(y * Math.cos(g.foot) + z * Math.sin(g.foot))); return TH * Math.cos(g.hip) + SH * Math.cos(g.hip - g.knee) + d; };
  const world = (bone, q) => { const up = new THREE.Quaternion(); if (bone.parent !== hold) bone.parent.getWorldQuaternion(up); bone.quaternion.copy(up.invert().multiply(q)); bone.updateMatrixWorld(true); };
  const about = (x, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(e.set(x, y, z, 'YXZ'));
  const arms = [[1, B.uaR, B.faR, B.haR, 'R'], [-1, B.uaL, B.faL, B.haL, 'L']], legs = [[1, B.thR, B.shR, B.ftR], [-1, B.thL, B.shL, B.ftL]];
  // an arm from its shape, turned with the chest
  const shape = ([up, lo, twist], side, ua, fa, ha, turn) => {
    v0.set(up[0] * side, up[1], up[2]).normalize(); v1.set(lo[0] * side, lo[1], lo[2]).normalize();
    const a = new THREE.Quaternion().setFromUnitVectors(DOWN, v0), b = new THREE.Quaternion().setFromUnitVectors(v0, v1).multiply(a), h = b.clone().multiply(new THREE.Quaternion().setFromAxisAngle(DOWN, twist * side));
    for (const [bone, q] of [[ua, a], [fa, b], [ha, h]]) world(bones[bone], turn.clone().multiply(q));
  };
  names.forEach((name, n) => {
    const G = GAITS[name], act = ACTS[name];
    clips[name] = { row: n * frames, stride: G?.stride, seconds: act?.seconds, prop: G ? (G.hands === 'phone' ? 1 : G.hands === 'cup' ? 2 : 0) : act.prop ?? 0 };
    for (let f = 0; f < frames; f++) {
      const t = f / frames;
      if (G) {
        const ph = t * TAU, c = Math.cos(ph), s = Math.sin(ph), g = [leg(ph, G.stride), leg(ph + PI, G.stride)], lift = Math.max(drop(g[0]), drop(g[1])) - (TH + SH + 0.092);
        for (const k of [B.pelvis, B.chest]) bones[k].position.set(0.024 * s, HIP + lift, 0);
        world(bones[B.pelvis], about(G.lean * 0.6, -0.1 * c, -G.roll * s)); world(bones[B.chest], about(G.lean, G.twist * c, G.roll * 0.65 * s)); world(bones[14], about(G.head + 0.012 * Math.cos(ph * 2), G.twist * 0.2 * c, 0));
        legs.forEach(([side, th, sh, ft], k) => { world(bones[th], about(-g[k].hip, side * 0.05)); world(bones[sh], about(-(g[k].hip - g[k].knee), side * 0.05)); world(bones[ft], about(-g[k].foot, side * 0.1)); });
        for (const [side, ua, fa, ha] of arms) {
          if (G.hands === 'pockets' || (side > 0 && G.hands)) { const j = 0.03 * Math.cos(ph + (side > 0 ? PI : 0)), k = { pockets: POCKET, phone: PHONE_ARM, cup: CUP_ARM }[G.hands]; shape([[k[0][0], k[0][1], k[0][2] + j], k[1], k[2]], side, ua, fa, ha, about(0, G.twist * 0.5 * c)); continue; }
          const swing = Math.cos(ph + (side > 0 ? PI : 0) - 0.12), a = G.arm * swing + 0.03, bend = G.bend + 0.2 * Math.max(0, swing), out = side * (0.1 + (G.spread ?? 0));
          world(bones[ua], about(-a, 0, out)); world(bones[fa], about(-(a + bend), side * -0.25, side * -0.02)); world(bones[ha], about(-(a + bend) * 0.9, side * -0.25, side * -0.02));
        }
      } else {
        const p = act.at(t), low = act.sit ? 0.52 - HIP : -(p.crouch ?? 0);
        for (const k of [B.pelvis, B.chest]) bones[k].position.set(p.shift ?? 0, HIP + low - Math.abs(p.shift ?? 0) * 0.12, act.sit ? -0.06 : 0);
        world(bones[B.pelvis], about(act.sit ? -0.12 : 0, 0, p.roll ?? 0)); world(bones[B.chest], about(...p.chest)); world(bones[14], about(p.head[0], p.head[1], p.head[2]));
        for (const [side, th, sh, ft] of legs) {
          if (act.sit) { world(bones[th], about(-1.4, side * 0.1)); world(bones[sh], about(side > 0 ? 0.06 : -0.1, side * 0.08)); world(bones[ft], about(0, side * 0.14)); continue; }
          // the feet stay where they are while the hips sway over them, and the free knee gives
          const bend = p.crouch ? Math.acos(clamp(1 - p.crouch / (TH + SH), -1, 1)) : 0.02 + 0.16 * Math.max(0, (p.shift ?? 0) * side * -28), out = Math.atan2(-(p.shift ?? 0), TH + SH) + side * 0.035;
          world(bones[th], about(-bend, side * 0.09, out)); world(bones[sh], about(bend, side * 0.09, out)); world(bones[ft], about(0, side * 0.18));
        }
        const turn = about(p.chest[0] * 0.6, p.chest[1], 0);
        for (const [side, ua, fa, ha, k] of arms) shape(p[k], side, ua, fa, ha, turn);
      }
      hold.updateMatrixWorld(true);
      bones.forEach((bone, k) => { const [x, y, z] = spots[k], q = m.makeTranslation(-x, -y, -z).premultiply(bone.matrixWorld).elements; for (let row = 0; row < 3; row++) data.set([q[row], q[row + 4], q[row + 8], q[row + 12]], ((n * frames + f) * width + k * 3 + row) * 4); });
    }
  });
  return { data, width, height: frames * names.length, frames, clips };
}

/* ------------------------------------------------------------------ surface */

function surface(clip, uNoise, uTime, parts) {
  const tex = new THREE.DataTexture(clip.data, clip.width, clip.height, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  const shared = { uClip: { value: tex }, uNoise, uTime }, { HEAD, BODY } = parts, r = HEAD.r, f = (x) => x.toFixed(5), eye = `vec3(sign(position.x) * ${f(EYE_AT.x * r)}, ${f(BODY.neck.y + HEAD.y + EYE_AT.y * r)}, ${f(EYE_AT.z * r)})`;
  const head = `attribute vec4 aBone; attribute vec4 aWeight; attribute float aStuff; attribute float aTurn; attribute vec4 aGait; attribute vec4 aLook; uniform sampler2D uClip; uniform float uTime; varying float vStuff; varying vec3 vRest; varying float vSeed;
    mat4 boneAt(float b, int row) { int k = int(b + 0.5) * 3; vec4 x = texelFetch(uClip, ivec2(k, row), 0), y = texelFetch(uClip, ivec2(k + 1, row), 0), z = texelFetch(uClip, ivec2(k + 2, row), 0); return mat4(x.x, y.x, z.x, 0.0, x.y, y.y, z.y, 0.0, x.z, y.z, z.z, 0.0, x.w, y.w, z.w, 1.0); }
    mat4 skinAt(int row) { mat4 m = boneAt(aBone.x, row) * aWeight.x; if (aWeight.y > 0.0) m += boneAt(aBone.y, row) * aWeight.y; if (aWeight.z > 0.0) m += boneAt(aBone.z, row) * aWeight.z; if (aWeight.w > 0.0) m += boneAt(aBone.w, row) * aWeight.w; return m; }
    vec3 nod(vec3 p, float k) { float a = aLook.y * k, b = aLook.x * k, c = cos(a), s = sin(a); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); c = cos(b); s = sin(b); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }`;
  const place = `vStuff = aStuff; vRest = position; vSeed = aLook.z; vec3 rest = position;
    if (aStuff > 5.5 && aStuff < 6.5) { float beat = fract(uTime * (0.19 + 0.09 * fract(aLook.z * 7.3)) + aLook.z * 13.0), shut = smoothstep(0.0, 0.012, beat) * smoothstep(0.034, 0.02, beat) * 0.62 + aLook.w; vec3 q = rest - ${eye}; float c = cos(shut), s = sin(shut); rest = ${eye} + vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c); }
    if ((aStuff > 4.5 && aStuff < 5.5 && abs(aGait.w - 1.0) > 0.4) || (aStuff > 6.5 && abs(aGait.w - 2.0) > 0.4)) rest = vec3(${f(parts.SX)}, ${f(parts.WR)}, 0.0);
    if (aTurn > 0.0) { vec3 neck = vec3(0.0, ${f(BODY.neck.y)}, 0.0); rest = neck + nod(rest - neck, aTurn); }
    mat4 skin = skinAt(int(aGait.x + 0.5)) * (1.0 - aGait.z) + skinAt(int(aGait.y + 0.5)) * aGait.z;`;
  const patch = (m, lit) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`);
      if (!lit) { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `${place}\nvec3 transformed = (skin * vec4(rest, 1.0)).xyz;`); return; }
      s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `${place}\nvec3 objectNormal = mat3(skin) * (aTurn > 0.0 ? nod(normal, aTurn) : normal);`).replace('#include <begin_vertex>', 'vec3 transformed = (skin * vec4(rest, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vStuff; varying vec3 vRest; varying float vSeed; uniform sampler2D uNoise; vec3 pBump; float pWarm;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float close = exp(-length(vViewPosition) * 0.22); vec2 flat_ = vec2(atan(vRest.x, vRest.z) * 0.32, vRest.y); pBump = vec3(0.0); pWarm = 0.0;
        bool isSkin = (vStuff > 0.5 && vStuff < 1.5) || (vStuff > 5.5 && vStuff < 6.5);
        if (vStuff < 0.5) {                                   // cloth: every copy of a person wears their own shades
          vec4 a = texture2D(uNoise, vRest.xy * vec2(1.1, 0.7) + vRest.z * 0.9 + vSeed), b = texture2D(uNoise, flat_ * vec2(9.0, 5.0));
          vec3 dye = fract(vec3(vSeed * 3.7, vSeed * 7.1, vSeed * 11.3)); float warp = sin(vRest.x * 1500.0) * sin(vRest.y * 1500.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.5 + 0.8 * dye), 0.6) * (0.8 + 0.4 * a.r) * (0.93 + 0.14 * b.g) * (1.0 + 0.1 * warp * close);
          pBump = vec3((a.g - 0.5) * 0.9 + (b.r - 0.5) * 0.35 * close, (a.b - 0.5) * 0.9 + (b.b - 0.5) * 0.35 * close, 0.0);
        } else if (isSkin) {
          vec4 a = texture2D(uNoise, flat_ * vec2(3.0, 2.3) + vSeed), b = texture2D(uNoise, flat_ * 13.0);
          float h = (vRest.y - ${f(BODY.neck.y + HEAD.y)}) / ${f(r)}, x = vRest.x / ${f(r)}, z = vRest.z / ${f(r)}, on = smoothstep(-0.95, -0.7, h);
          float flush = on * (exp(-pow((abs(x) - 0.42) / 0.2, 2.0) - pow((h + 0.27) / 0.17, 2.0)) * 0.7 + exp(-pow(x / 0.13, 2.0) - pow((h + 0.35) / 0.1, 2.0)) * 0.8 + smoothstep(0.66, 0.74, abs(x)) * smoothstep(0.3, 0.0, abs(z)) * 0.8) * step(-0.15, z);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.08, 0.8, 0.76), flush * (0.2 + 0.4 * smoothstep(0.05, 0.4, diffuseColor.g)) + (a.r - 0.5) * 0.35) * (0.94 + 0.12 * a.b) * (1.0 + (b.g - 0.5) * 0.14 * close);
          pBump = vec3(b.r - 0.5, b.b - 0.5, 0.0) * 0.3 * close; pWarm = 1.0;
        } else if (vStuff < 2.5) {
          vec4 a = texture2D(uNoise, vec2(atan(vRest.x, vRest.z + 0.02) * 2.4, vRest.y * 0.8 + vRest.z * 0.6)), b = texture2D(uNoise, vec2(atan(vRest.x, vRest.z + 0.02) * 7.0, vRest.y * 1.7));
          diffuseColor.rgb *= 0.5 + 0.55 * a.r + 0.45 * b.g; pBump = vec3((a.g - 0.5) * 0.8 + (b.r - 0.5) * 0.9, (a.b - 0.5) * 0.25, 0.0);
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vStuff < 0.5 ? 0.92 : vStuff < 1.5 ? 0.6 + 0.16 * pBump.x : vStuff < 2.5 ? 0.42 : vStuff < 3.5 ? 0.06 : vStuff < 5.5 ? 0.35 : 0.55;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(pBump.x, pBump.y, pBump.x * 0.6, 0.0)).xyz * 0.55);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (pWarm > 0.5) {                                    // light that has travelled a little way through the skin comes out redder
          #if NUM_DIR_LIGHTS > 0
          float lean = dot(normal, directionalLights[0].direction), soft_ = smoothstep(-0.35, 0.25, lean) * smoothstep(0.75, 0.05, lean);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.5, 0.12, 0.05) * directionalLights[0].color * soft_ * 0.22;
          #endif
          reflectedLight.indirectDiffuse *= vec3(1.1, 0.98, 0.93);
        } else if (vStuff < 0.5) reflectedLight.indirectDiffuse *= 1.0 + 0.5 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);`);
    };
    m.customProgramCacheKey = () => `crowd2${lit}`;
    return m;
  };
  return { tex, lit: patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), true), depth: patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false) };
}

/* ---------------------------------------------------------------- character */

// gait, how likely to be on the phone, how they take being looked at, walked into or nearly run over
const TEMPERS = {
  calm: { gait: 'stroll', pace: [0.9, 1.1], phone: 0.1, linger: 0.5, stare: 'wave', idle: ['stand', 'pockets'] },
  hurried: { gait: 'brisk', pace: [1.6, 1.9], phone: 0.3, linger: 0.05, stare: 'ignore', idle: ['phone', 'hips'] },
  curious: { gait: 'easy', pace: [1.05, 1.3], phone: 0.05, linger: 0.7, stare: 'wave', idle: ['stand', 'hips'], looks: 1 },
  grumpy: { gait: 'weary', pace: [0.95, 1.15], phone: 0.1, linger: 0.2, stare: 'protest', idle: ['crossed', 'crossed', 'pockets'] },
  friendly: { gait: 'easy', pace: [1.2, 1.4], phone: 0.1, linger: 0.4, stare: 'wave', idle: ['stand', 'pockets', 'hips'], looks: 0.8 },
  shy: { gait: 'scroll', pace: [1.0, 1.2], phone: 0.7, linger: 0.2, stare: 'leave', idle: ['phone', 'pockets'] },
  proud: { gait: 'swagger', pace: [1.2, 1.4], phone: 0.1, linger: 0.3, stare: 'crossed', idle: ['hips', 'crossed'], looks: 0.4 },
  dreamy: { gait: 'coffee', pace: [1.0, 1.2], phone: 0, linger: 0.6, stare: 'ignore', idle: ['stand', 'pockets'] },
};
const WORDS = {
  stare: {
    wave: ['Oh, hi there!', 'Morning! Do I know you?', 'Hey. Nice day for it.', 'You look lost. The pier is down past the promenade.'],
    protest: ['Can I help you with something?', 'What? Have I got something on my face?', 'Take a photo, it lasts longer.', 'I am not in the mood today.'],
    leave: ['Um. Excuse me.', 'Sorry, I really have to go.'],
    crossed: ['Yes, I know. Great jacket.', 'Seen enough?'],
    ignore: [],
  },
  bump: {
    calm: ['No harm done.', 'Easy, friend.'], hurried: ['Watch it, I am late!', 'Mind out, please!'], curious: ['Whoa! Where did you come from?'], grumpy: ['Oi! Eyes up!', 'Unbelievable.'],
    friendly: ['Ha, sorry! My fault.', 'Oops! After you.'], shy: ['Oh! Sorry, sorry.'], proud: ['Careful with the coat.'], dreamy: ['Oh. I was miles away.'],
  },
  car: ['Are you mad?!', 'Hey! Slow down!', 'This is a pavement!', 'Learn to drive!'],
};

export async function buildCrowd(kit, ctx) {
  const { app, add, level: L, time, updates, focus, pause, shared } = kit, { people, clear, greenFor, groundAt, seats, PX, PZ, BX, BZ } = ctx, H = window.TechSparxHumans, parts = H.parts, night = kit.mood.night;
  const clip = motionClips(parts), skin = surface(clip, shared.uNoise, time, parts), eyeAt = app.camera.position, looks = [], N = clip.frames;
  skin.lit.userData.extraTextures = [skin.tex];
  const per = Math.ceil(L.people / L.looks) + 1, mid = 18 + L.fine * 2, far = 80 + L.near;
  let finest = 0;
  for (let k = 0; k < L.looks; k++) {
    const kid = k % 7 === 6, person = H.newcomer(kid ? 'child' : 'adult'), full = figure(person, { ...parts, adult: !kid }), C = full.attributes.color.array, T = full.attributes.aStuff.array, sort = (i) => T[i] * 1000 + Math.round(C[i * 3] * 5) * 10 + Math.round(C[i * 3 + 2] * 5);
    await pause();
    // flat copies are needed only while the light versions are worked out
    const wide = full.toNonIndexed(), W = wide.attributes, same = (i) => W.aStuff.array[i] * 1000 + Math.round(W.color.array[i * 3] * 5) * 10 + Math.round(W.color.array[i * 3 + 2] * 5), up = W.position.array, headY = parts.BODY.neck.y;
    const mid = lighten(wide, (i) => (up[i * 3 + 1] > headY ? 0.011 : 0.022), same), far = lighten(wide, (i) => (up[i * 3 + 1] > headY ? 0.034 : 0.05), same);
    wide.dispose();
    finest = full.index.count / 3;
    const tiers = [full, mid, far].map((g) => {
      const size = Math.max(1, per); g.setAttribute('aGait', new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, skin.lit, size); m.customDepthMaterial = skin.depth; m.frustumCulled = false; m.count = 0; m.visible = false; m.userData.whole = g === full ? 0 : -1; return add(m, { cast: true });
    });
    looks.push({ tiers, person, kid, size: H.sizeOf(person) * (kid ? 1 : 0.985) });
    await pause();
  }

  /* where people can be */
  const corner = (p) => [p.i * PX + p.cx * (BX - 2.4) + p.side * 0.75 * p.cx, p.j * PZ + p.cz * (BZ - 2.4) + p.side * 0.75 * p.cz];
  const taken = new Map(), benches = seats.map(([x, y, z, , turn], k) => ({ k, x, y, z, turn }));
  const benchNear = (x, z, room, least = 0) => { let best = null, d0 = room; for (const b of benches) { const d = Math.hypot(b.x - x, b.z - z); if (d < d0 && d >= least && (taken.get(b.k) ?? 0) < 1) { best = b; d0 = d; } } return best; };
  const options = (p) => { const list = [{ cx: -p.cx }, { cz: -p.cz }, { cx: -p.cx }, { cz: -p.cz }]; if (Math.abs(p.i + p.cx) <= 4) list.push({ i: p.i + p.cx, cx: -p.cx, axis: 'x' }); if (p.j + p.cz <= 1 && p.j + p.cz >= -4) list.push({ j: p.j + p.cz, cz: -p.cz, axis: 'z' }); return list; };
  function aim(p) {
    const back = p.last, list = options(p).filter((o) => !(back && (o.i ?? p.i) === back.i && (o.j ?? p.j) === back.j && (o.cx ?? p.cx) === back.cx && (o.cz ?? p.cz) === back.cz)), o = pick(list), node = [p.i + 4 + (p.cx > 0 ? 1 : 0), p.j + 4 + (p.cz > 0 ? 1 : 0)];
    p.last = { i: p.i, j: p.j, cx: p.cx, cz: p.cz };
    p.i = o.i ?? p.i; p.j = o.j ?? p.j; p.cx = o.cx ?? p.cx; p.cz = o.cz ?? p.cz; p.need = o.axis ? [...node, o.axis] : null;
    [p.tx, p.tz] = corner(p);
  }
  const leaveBench = (p) => { if (p.bench) { taken.set(p.bench.k, Math.max(0, (taken.get(p.bench.k) ?? 1) - 1)); p.bench = null; } };
  // someone new comes round a corner that is about, but never in front of your nose
  function settle(p, first) {
    leaveBench(p); p.spot = null; p.pause = null; p.cross = false;
    for (let n = 0; n < 40; n++) {
      p.i = clamp(Math.round(focus.x / PX + (Math.random() - 0.5) * 3.4), -4, 4); p.j = clamp(Math.round(focus.z / PZ + (Math.random() - 0.5) * 3.4), -4, 1); p.cx = Math.random() < 0.5 ? 1 : -1; p.cz = Math.random() < 0.5 ? 1 : -1;
      const [x, z] = corner(p), d = Math.hypot(x - focus.x, z - focus.z); if (d > (first ? 6 : 45) && d < 135) break;
    }
    [p.x, p.z] = corner(p); aim(p);
    if (first) { const t = Math.random(); p.x = lerp(p.x, p.tx, t); p.z = lerp(p.z, p.tz, t); if (p.need) { p.x = p.tx; p.z = p.tz; p.need = null; } }
    if (Math.random() < (first ? 0.24 : 0.12) * (1 - night * 0.6)) sitDown(p, 90, first);
  }
  function sitDown(p, room, now = false) {
    const b = benchNear(p.x, p.z, room); if (!b) return false;
    taken.set(b.k, (taken.get(b.k) ?? 0) + 1); p.bench = b;
    p.spot = { x: b.x + Math.sin(b.turn) * 0.62, z: b.z + Math.cos(b.turn) * 0.62, sit: b, yaw: b.turn, act: Math.random() < 0.4 ? 'sitPhone' : 'sit', until: rand(40, 140), there: now };
    if (now) { p.x = p.spot.x; p.z = p.spot.z; p.yaw = b.turn; p.sat = 1; }
    return true;
  }
  // stop at a shop window, or just stand aside for a while
  function window_(p) {
    const special = p.i === 0 && p.j >= 0, alongX = Math.abs(p.tx - p.x) > Math.abs(p.tz - p.z), bx = p.i * PX, bz = p.j * PZ;
    if (special || p.need) return;
    const depth = 3.95 + rand(0, 0.25);
    p.spot = alongX ? { x: p.x, z: bz + p.cz * (BZ - depth), yaw: p.cz > 0 ? PI : 0 } : { x: bx + p.cx * (BX - depth), z: p.z, yaw: p.cx > 0 ? -PI / 2 : PI / 2 };
    Object.assign(p.spot, { act: pick(['stand', 'hips', 'pockets']), until: rand(6, 18), look: 0.12 });
  }

  /* who they are */
  const tempers = Object.keys(TEMPERS), say = (p, list) => { if (!list?.length || !app.walking || performance.now() - (say.last ?? -1e9) < 5000) return; say.last = performance.now(); app.cinema?.say?.(stand(p), pick(list), { urgent: true }); };
  const stand = (p) => ({ position: new THREE.Vector3(p.x, 0.9, p.z), userData: { id: p.id, person: { ...p.look.person, persona: p.persona } } });
  for (let k = 0; k < L.people; k++) {
    const look = looks[k % L.looks], temper = tempers[(k * 5 + Math.floor(Math.random() * 3)) % tempers.length], T = TEMPERS[temper];
    const p = { look, temper, side: Math.random() * 2 - 1, pace: rand(...T.pace) * (look.kid ? 0.9 : 1), gait: look.kid ? 'easy' : Math.random() < 0.75 ? T.gait : pick(['easy', 'brisk', 'stroll', 'coffee']), phase: Math.random(), yaw: 0, x: 0, z: 0, talk: 0, last: null, id: -1 - k, seed: Math.random(), size: look.size * rand(0.96, 1.05), act: 'stand', from: 0, blend: 1, clock: Math.random() * 9, headY: 0, headP: 0, react: null, calm: 0, stared: 0, sat: 0, with: null, group: null };
    p.persona = { ...H.newcomer(look.person.kind).persona, face: look.person.persona.face };
    people.push(p);
  }
  // some are out together: a pair side by side, or a few standing and talking
  for (let k = 0; k < people.length; k++) {
    const p = people[k]; if (p.with || p.group || p.lead) continue;
    const u = k / people.length;
    settle(p, true);
    if (u < 0.3 && people[k + 1] && !p.spot) { const q = people[k + 1]; q.with = p; p.lead = q; p.pace = q.pace = Math.min(p.pace, 1.2); if (p.gait === 'brisk' || p.gait === 'scroll') p.gait = 'easy'; if (q.gait === 'brisk' || q.gait === 'scroll') q.gait = 'stroll'; q.side_ = Math.random() < 0.5 ? 1 : -1; q.x = p.x; q.z = p.z; k++; }
    else if (u < 0.62 && people[k + 2] && !p.need && !p.spot) {
      const n = Math.random() < 0.5 ? 2 : 3, g = { members: people.slice(k, k + n), turn: 0, at: 0, until: rand(50, 160) };
      window_(p); const cx = p.spot ? lerp(p.x, p.spot.x, 0.55) : p.x, cz = p.spot ? lerp(p.z, p.spot.z, 0.55) : p.z, a0 = Math.random() * TAU; p.spot = null;
      g.members.forEach((q, i) => { if (i) { Object.assign(q, { i: p.i, j: p.j, cx: p.cx, cz: p.cz, tx: p.tx, tz: p.tz, need: null }); } const a = a0 + (i / n) * TAU; q.x = cx + Math.cos(a) * 0.62; q.z = cz + Math.sin(a) * 0.62; q.yaw = Math.atan2(cx - q.x, cz - q.z); q.group = g; });
      g.x = cx; g.z = cz; k += n - 1;
    }
  }
  const breakUp = (g) => { for (const q of g.members) { q.group = null; q.last = null; } };

  /* each frame */
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), ahead = new THREE.Vector3(), youWas = { x: 0, z: 0, still: 0 };
  const turnTo = (p, want, rate, dt) => { p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-rate * dt)); };
  updates.push((dt) => {
    dt = Math.min(dt, 0.05);
    const you = app.walking && focus.y < 5 ? focus : null, ride = app.openMap?.driving ? app.openMap.rider : null;
    const near_ = app.graphics?.detail ?? 1;                       // on slower computers the fine versions stay closer to you (studio.js)
    app.camera.getWorldDirection(ahead);
    if (you) { youWas.still = Math.hypot(you.x - youWas.x, you.z - youWas.z) < 0.3 * dt ? youWas.still + dt : 0; youWas.x = you.x; youWas.z = you.z; }
    const flat = Math.abs(ahead.y) > 0.8 ? 0 : 1;
    for (const l of looks) for (const m of l.tiers) m.count = 0;
    for (const p of people) {
      const T = TEMPERS[p.temper];
      if (!p.with && !p.group && Math.hypot(p.x - focus.x, p.z - focus.z) > 150) settle(p, false);
      if (p.group && p.group.members[0] === p) { const g = p.group; g.until -= dt; g.at -= dt; if (g.at <= 0) { g.turn = Math.floor(Math.random() * g.members.length); g.at = rand(3, 7); g.fun = Math.random() < 0.25; } if (g.until <= 0 && Math.hypot(g.x - focus.x, g.z - focus.z) > 12) breakUp(g); else if (Math.hypot(g.x - focus.x, g.z - focus.z) > 170) { breakUp(g); } }
      let act = null, go = 0, dx = 0, dz = 0, d = 0, want = null, hy = 0, hp = 0, shut = 0, sit = null;
      p.calm -= dt;

      /* something just happened to them */
      if (p.react) { p.react.t -= dt; act = p.react.act; want = p.react.face?.(); if (p.react.t <= 0) { const next = p.react.then; p.react = next ?? null; } }
      if (p.talk > 0) { p.talk -= dt; act = act ?? (p.talk > 1 ? 'listen' : 'talk'); if (you) want = Math.atan2(you.x - p.x, you.z - p.z); }
      else if (!p.react) {
        if (p.group) {
          const g = p.group, i = g.members.indexOf(p), speaker = g.members[g.turn] ?? p;
          act = speaker === p ? 'talk' : g.fun && g.at < 2 ? 'laugh' : i % 2 ? 'listen' : 'pockets'; want = Math.atan2(g.x - p.x, g.z - p.z);
          if (speaker !== p) hy = Math.atan2(Math.sin(Math.atan2(speaker.x - p.x, speaker.z - p.z) - p.yaw), Math.cos(Math.atan2(speaker.x - p.x, speaker.z - p.z) - p.yaw)) * 0.8;
        } else if (p.with) {                                   // beside a friend
          const q = p.with, hx = Math.sin(q.yaw), hz = Math.cos(q.yaw), sx = q.x + hz * 0.62 * p.side_ - hx * 0.05, sz = q.z - hx * 0.62 * p.side_ - hz * 0.05;
          dx = sx - p.x; dz = sz - p.z; d = Math.hypot(dx, dz); go = Math.min(2.6, d * 2.2); if (d > 30) { p.x = sx; p.z = sz; go = 0; }
          if (d < 0.3 && !(q.v > 0.2)) { go = 0; want = Math.atan2(q.x - p.x, q.z - p.z); act = 'listen'; } else if (d < 0.4) want = q.yaw;
          hy = -p.side_ * (0.75 * (0.5 + 0.5 * Math.sin(time.value * 0.5 + p.seed * 9)));
        } else if (p.spot) {
          const s = p.spot; dx = s.x - p.x; dz = s.z - p.z; d = Math.hypot(dx, dz);
          if (!s.there && d > 0.14) { go = Math.min(p.pace, 0.35 + d * 1.6); s.wait = (s.wait ?? 0) + dt; if (s.wait > 14) { leaveBench(p); p.spot = null; } }
          else { s.there = true; act = s.act; want = s.yaw; hp = s.look ?? 0; sit = s.sit; s.until -= dt; if (s.until <= 0) { leaveBench(p); p.spot = null; p.calm = rand(12, 30); } }
        } else {
          dx = p.tx - p.x; dz = p.tz - p.z; d = Math.hypot(dx, dz); go = p.pace * (1 + night * 0.1);
          if (p.need) { const t = greenFor(...p.need); if (t < 5 && !p.cross) p.cross = true; if (!p.cross) { go = 0; act = T.phone > 0.25 ? 'phone' : T.idle[0]; want = Math.atan2(dx, dz); hy = 0.9 * Math.sin(time.value * 0.8 + p.seed * 9) * smooth(0.3, 0.6, Math.sin(time.value * 0.23 + p.seed * 20)); } else go = Math.max(go, 1.5); }      // cross only at the start of a green light
          if (d < 0.3) { p.cross = false; p.need = null; aim(p); go = 0; if (p.lead == null && p.calm <= 0 && Math.random() < T.linger * 0.35) sitDown(p, 26); }
          else if (!p.need && p.calm <= 0 && d > 6) { p.calm = rand(8, 22); if (Math.random() < T.linger * (1 - night * 0.5)) window_(p); }
          if (T.looks) { hy += 0.7 * T.looks * Math.sin(time.value * 0.37 + p.seed * 30) * smooth(0.1, 0.5, Math.sin(time.value * 0.21 + p.seed * 12)); hp -= 0.16 * T.looks * smooth(0.5, 0.9, Math.sin(time.value * 0.17 + p.seed * 7)); }
        }
      }

      /* they notice you */
      if (you) {
        const ox = you.x - p.x, oz = you.z - p.z, k = Math.hypot(ox, oz), to = Math.atan2(ox, oz), side = Math.atan2(Math.sin(to - p.yaw), Math.cos(to - p.yaw));
        if (k < 5.5 && Math.abs(side) < 1.9 && !p.cross) {
          const glance = p.talk > 0 ? 1 : T.stare === 'ignore' ? 0 : T.stare === 'leave' ? 0.4 * smooth(0.2, 0.5, Math.sin(time.value * 1.1 + p.seed * 9)) : smooth(5.5, 3.5, k) * (0.45 + 0.55 * smooth(-0.3, 0.3, Math.sin(time.value * 0.6 + p.seed * 9)));
          hy = lerp(hy, clamp(side, -1.15, 1.15), glance); hp = lerp(hp, 0, glance);
          const facing = (ahead.x * -ox + ahead.z * -oz) / Math.max(k, 0.01);
          p.stared = k < 3 && facing > 0.94 && youWas.still > 0.6 && !p.talk && !p.react && !p.spot?.sit ? p.stared + dt : Math.max(0, p.stared - dt * 2);
          if (p.stared > 2.6 && T.stare !== 'ignore') { p.stared = -25; const face = () => Math.atan2(focus.x - p.x, focus.z - p.z); if (T.stare !== 'leave') p.react = { act: T.stare, t: 1.9, face, then: { act: T.stare === 'protest' ? 'crossed' : pick(T.idle), t: 1.6, face } }; else { p.pace = 1.75; p.gait = 'brisk'; } say(p, WORDS.stare[T.stare]); }
        }
      }
      /* a car on the pavement, or far too close */
      if (ride && Math.abs(ride.v) > 4 && !p.react) { const ox = p.x - ride.x, oz = p.z - ride.z, k = Math.hypot(ox, oz), way = (ox * Math.cos(ride.yaw) - oz * Math.sin(ride.yaw)) * Math.sign(ride.v); if (k < 7 && way > 0) { const face = () => Math.atan2(ride.x - p.x, ride.z - p.z), s = Math.sign(ox * Math.sin(ride.yaw) + oz * Math.cos(ride.yaw)) || 1; leaveBench(p); p.spot = null; p.react = { act: 'startle', t: 0.7, face, jump: [Math.sin(ride.yaw) * s * 2.4, Math.cos(ride.yaw) * s * 2.4], then: { act: p.temper === 'shy' ? 'startle' : 'protest', t: 2.4, face } }; if (p.group) breakUp(p.group); } }

      dx /= d || 1; dz /= d || 1;
      // step round you and round each other
      let push = 0;
      const avoid = (x, z, room) => { const ox = x - p.x, oz = z - p.z, f = ox * dx + oz * dz, s = -ox * dz + oz * dx, k = Math.hypot(ox, oz); if (k < room && f > -0.3 && Math.abs(s) < 0.75) { push += (s > 0 ? -1 : 1) * (1 - k / room) * 1.5; if (k < 0.75 && f > 0) go *= 0.35; } };
      if (act && !(p.spot && !p.spot.there)) go = 0;
      if (go) { if (you) avoid(you.x, you.z, 2.6); if (ride) avoid(ride.x, ride.z, 5); for (const o of people) if (o !== p && o !== p.with && o !== p.lead && Math.abs(o.x - p.x) < 2 && Math.abs(o.z - p.z) < 2) avoid(o.x, o.z, 1.8); }
      const px = p.x, pz = p.z;
      if (p.group && !p.clear_) { p.clear_ = true; clear?.(p, 0.3); }      // nobody stands inside a lamp post
      if (go) { p.x += (dx * go - dz * push) * dt; p.z += (dz * go + dx * push) * dt; clear?.(p, 0.22); }
      if (p.react?.jump) { p.x += p.react.jump[0] * dt; p.z += p.react.jump[1] * dt; clear?.(p, 0.22); }
      if (you && !p.sat) { const ox = p.x - you.x, oz = p.z - you.z, k = Math.hypot(ox, oz); if (k < 0.5 && k > 0.01) { p.x = you.x + (ox / k) * 0.5; p.z = you.z + (oz / k) * 0.5; if (!p.react && !p.talk && !(p.hit > time.value)) { p.hit = time.value + 6; const face = () => Math.atan2(focus.x - p.x, focus.z - p.z); p.react = { act: p.temper === 'grumpy' || p.temper === 'proud' ? 'protest' : 'startle', t: 0.9, face }; say(p, WORDS.bump[p.temper]); } } }
      const mx = p.x - px, mz = p.z - pz, moved = Math.hypot(mx, mz), v = p.v = lerp(p.v ?? 0, moved / Math.max(dt, 1e-4), 1 - Math.exp(-10 * dt)), walking = !act && v > 0.12;
      turnTo(p, want ?? (v > 0.15 ? Math.atan2(mx, mz) : p.yaw), sit ? 4 : 6, dt);

      /* which movement, and how far through it */
      const name = walking ? (p.pace > 1.5 && p.gait !== 'brisk' && !p.with ? 'brisk' : p.gait) : act ?? (p.last_ && !T.idle.includes(p.last_) ? T.idle[0] : p.last_ ?? T.idle[0]);
      if (!walking && !act) p.last_ = name;
      if (name !== p.act) { p.from = p.row ?? clip.clips[p.act].row; p.act = name; p.blend = 0; if (!walking) p.clock = 0; }
      const c = clip.clips[name]; p.clock += dt; p.phase += moved / ((c.stride ?? 1.3) * p.size);
      const t = walking ? p.phase % 1 : (p.clock / c.seconds) % 1, at = t * N, a = Math.floor(at) % N, b = (a + 1) % N;
      p.row = c.row + a; p.blend = Math.min(1, p.blend + dt / (act === 'startle' ? 0.12 : 0.38));
      p.headY = lerp(p.headY, hy, 1 - Math.exp(-5 * dt)); p.headP = lerp(p.headP, hp, 1 - Math.exp(-5 * dt)); p.sat = lerp(p.sat, sit ? 1 : 0, 1 - Math.exp(-6 * dt)); if (p.sat < 0.01) p.sat = 0;
      const y = groundAt(p.x, p.z), ex = p.x - eyeAt.x, ez = p.z - eyeAt.z, away = Math.hypot(ex, ez, y + 1 - eyeAt.y);
      p.y = lerp(p.y ?? y, y, 1 - Math.exp(-14 * dt));
      if (away > far * (0.5 + 0.5 * near_) || (flat && ex * ahead.x + ez * ahead.z < -9)) continue;
      const m = p.look.tiers[away < L.fine * near_ ? 0 : away < mid * near_ ? 1 : 2], slot = m.count++, back = p.sat * 0.62, g = m.geometry.attributes, soft = smooth(0, 1, p.blend), seat = p.spot?.sit ?? null;
      m.setMatrixAt(slot, m4.compose(p4.set(p.x - Math.sin(p.yaw) * back, p.y + (seat ? seat.y : 0), p.z - Math.cos(p.yaw) * back), q4.setFromAxisAngle(UP, p.yaw), sc.setScalar(p.size)));
      if (p.blend < 1) g.aGait.setXYZW(slot, p.from, c.row + a, soft, c.prop); else g.aGait.setXYZW(slot, c.row + a, c.row + b, at - Math.floor(at), c.prop);
      g.aLook.setXYZW(slot, clamp(p.headY, -1.15, 1.15), p.headP, p.seed, shut);
    }
    for (const l of looks) for (const m of l.tiers) { m.visible = m.count > 0; if (!m.count) continue; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aGait.needsUpdate = true; m.geometry.attributes.aLook.needsUpdate = true; }
  });
  return { stand, finest, clip, looks, whole: looks.reduce((s, l, k) => s + (l.tiers[0].geometry.index.count / 3) * people.filter((p) => p.look === l).length, 0) };
}
