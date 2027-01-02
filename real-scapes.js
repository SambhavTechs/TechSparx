// Real-World Scapes and the Studio CAD look.
//
//   Golden Courtyard   a paved courtyard at golden hour: a physical sky (Rayleigh and Mie scattering) with the sun 11
//                      degrees up, wet puddles that mirror it, wind-swayed grass drawn in one go, and mountains 2 km away.
//                      The same sky, filtered (PMREM), lights every shiny edge, window and car.
//   Studio CAD         a dark charcoal floor with hairline squares. A picked shape shows its real seams, nothing else does.
//   Population         people and traffic on the open maps are optional: Off / On, and Clear NPCs & Cars for your own.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RAD = Math.PI / 180, TAU = Math.PI * 2;
export const GOLDEN = { elevation: 11, azimuth: 128, key: 0xffcf87, sky: 0x7aa6e8, reflections: 1.65, far: 4600 };
export const COURTYARD = {
  id: 'courtyard', name: 'Golden Courtyard', group: 'Real world', local: true, build: true,
  tags: 'real world courtyard golden hour sunlit sunset puddles wet mountains grass outdoors patio terrace', thumb: ['#6f97cf', '#ffc27a', '#a08a70', '#6d6a58', 'peaks', '#ffcf87'],
};

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const fbm = (x, y, n = 5) => { let s = 0, a = 0.5; for (let k = 0; k < n; k++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= 0.5; } return s; };

/* ================================================================ sky */

// The physical sky from the 3D engine's add-ons. Without it (offline), a painted gradient with the same sun.
async function makeSky(sunDir) {
  try {
    const { Sky } = await import('three/addons/objects/Sky.js');
    const sky = new Sky(), m = sky.material, u = m.uniforms;
    u.turbidity.value = 5.5; u.rayleigh.value = 1.9; u.mieCoefficient.value = 0.0045; u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(sunDir);
    u.uGain = { value: 0.62 }; u.uCap = { value: 18 };
    // the brightest part is capped, or a single white-hot dot would sparkle through every reflection
    m.fragmentShader = `uniform float uGain, uCap;\n${m.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( min( max( retColor, vec3( 0.0 ) ) * uGain, vec3( uCap ) ), 1.0 );')}`;
    if (!m.fragmentShader.includes('uCap )')) { delete u.uGain; delete u.uCap; }
    return sky;
  } catch (error) {
    console.warn('real-scapes: a painted sky stands in for the physical one', error.message);
    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uSun: { value: sunDir }, uGain: { value: 1 }, uCap: { value: 18 } },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vD; uniform vec3 uSun; void main() { vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        vec3 c = mix(vec3(1.0, 0.68, 0.4), vec3(0.2, 0.38, 0.72), pow(h, 0.45)) * 0.8 + vec3(1.0, 0.72, 0.4) * (pow(s, 8.0) * 0.6 + pow(s, 900.0) * 14.0); gl_FragColor = vec4(c, 1.0); }`,
    }));
  }
}

/* ============================================================== ground */

// Paving drawn once on a canvas: uneven slabs, dark joints, stains. Second picture: heights, for the bumps.
function paving() {
  const N = 1024, cells = 8, make = () => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')]; };
  const [cc, x] = make(), [hc, h] = make(), s = N / cells;
  x.fillStyle = '#4c443b'; x.fillRect(0, 0, N, N); h.fillStyle = '#222'; h.fillRect(0, 0, N, N);
  for (let r = 0; r < cells; r++) for (let c = 0; c < cells / 2; c++) {
    const px = (c * 2 + (r % 2)) * s, tone = hash(r, c), g = 5;
    for (const ox of [0, -N]) {
      x.fillStyle = `hsl(${30 + tone * 9}, ${13 + tone * 9}%, ${50 + hash(c, r + 40) * 15}%)`; x.beginPath(); x.roundRect(px + ox + g, r * s + g, s * 2 - g * 2, s - g * 2, 7); x.fill();
      const v = 165 + tone * 60; h.fillStyle = `rgb(${v},${v},${v})`; h.beginPath(); h.roundRect(px + ox + g, r * s + g, s * 2 - g * 2, s - g * 2, 9); h.fill();
    }
  }
  for (const [ctx, k] of [[x, 34], [h, 46]]) {
    const d = ctx.getImageData(0, 0, N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const n = (hash(i * 0.71, j * 0.37) - 0.5) * k * 0.6 + (noise(i / 9, j / 9) - 0.5) * k, q = (j * N + i) * 4; d.data[q] += n; d.data[q + 1] += n; d.data[q + 2] += n; }
    ctx.putImageData(d, 0, 0);
  }
  return [cc, hc].map((c, i) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12, 12); t.anisotropy = 8; if (!i) t.colorSpace = THREE.SRGBColorSpace; return t; });
}

const HALF = 24;                                                   // the paved square reaches this far from the middle
const PUDDLES = [[-6.5, 5.5, 2.1], [5.2, 8.6, 1.5], [9.8, -2.6, 1.8], [-10.5, -5.8, 1.6], [1.6, 13.2, 2.4], [-14.5, 9.4, 2], [14.6, 9.8, 1.7], [-3.4, -12.4, 1.9], [12.4, -12.8, 2.2]];
function puddles(grow = 1) {
  return mergeGeometries(PUDDLES.map(([x, z, r], i) => {
    const shape = new THREE.Shape(), n = 40;
    for (let k = 0; k <= n; k++) { const a = ((k % n) / n) * TAU, q = grow * r * (0.72 + 0.5 * noise(Math.cos(a) * 1.4 + i * 7, Math.sin(a) * 1.4 + 3)); shape[k ? 'lineTo' : 'moveTo'](Math.cos(a) * q * 1.3, Math.sin(a) * q); }
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(x, 0.004, z);
  }));
}

function mountains() {
  const A = 560, R = 52, pos = [], col = [], idx = [], c = new THREE.Color(), rock = new THREE.Color('#7c7280'), snow = new THREE.Color('#ffe9d2'), haze = new THREE.Color('#d9b9a0'), foot = new THREE.Color('#7f8a6a');
  for (let i = 0; i <= A; i++) for (let j = 0; j <= R; j++) {
    const a = (i / A) * TAU, t = j / R, d = 1450 + t * 1250, e = i === A ? 0 : a;
    const nx = Math.cos(e) * d / 520 + 9, ny = Math.sin(e) * d / 520 + 5, ridge = 1 - Math.abs(fbm(nx * 1.7, ny * 1.7, 6) * 2 - 1), rough = 0.5 - Math.abs(fbm(nx * 5, ny * 5, 4) * 2 - 1);
    const y = Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.72) * (90 + 430 * ridge ** 2.2) * (0.55 + 0.75 * fbm(nx * 0.7, ny * 0.7, 3)) + rough * 130 * Math.min(1, t * 3) - 12;
    pos.push(Math.cos(a) * d, y, Math.sin(a) * d);
    c.copy(foot).lerp(rock, THREE.MathUtils.smoothstep(y, 30, 130)).lerp(snow, THREE.MathUtils.smoothstep(y + fbm(nx * 9, ny * 9, 3) * 90, 250, 330)).lerp(haze, 0.34 + 0.2 * t);
    col.push(c.r, c.g, c.b);
    if (i < A && j < R) { const k = i * (R + 1) + j; idx.push(k, k + 1, k + R + 1, k + 1, k + R + 2, k + R + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, fog: false, envMapIntensity: 0.35 });
  m.onBeforeCompile = (s) => {                                      // cracks, ledges and scree, drawn per pixel so the rock stays sharp
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvM = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vM;
      float mh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float mn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(mh(i), mh(i + vec3(1,0,0)), f.x), mix(mh(i + vec3(0,1,0)), mh(i + vec3(1,1,0)), f.x), f.y), mix(mix(mh(i + vec3(0,0,1)), mh(i + vec3(1,0,1)), f.x), mix(mh(i + vec3(0,1,1)), mh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 mp = vM * vec3(0.021, 0.05, 0.021);
      float crag = 1.0 - abs(mn(mp) * 2.0 - 1.0), fine = mn(mp * 3.7 + crag * 1.5);
      diffuseColor.rgb *= 0.62 + 0.42 * crag + 0.34 * (fine - 0.5);`);
  };
  return new THREE.Mesh(g, m);
}

// One blade, copied many thousand times by the graphics card. Only its place, size and turn are stored; the wind is in the shader.
function grass(count, time) {
  const blade = new THREE.PlaneGeometry(0.034, 1, 1, 3).translate(0, 0.5, 0), p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) ** 2 * 0.92));
  const g = new THREE.InstancedBufferGeometry(); g.index = blade.index; g.attributes = blade.attributes; g.instanceCount = count;
  const at = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = hash(i, 1) * TAU, d = HALF + 0.6 + hash(i, 2) ** 1.7 * 42, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    at.set([Math.cos(a) * d / m, Math.sin(a) * d / m, 0.22 + 0.42 * hash(i, 3) * (0.5 + noise(i % 97, i % 89)), hash(i, 4) * TAU], i * 4);
  }
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  const m = new THREE.MeshStandardMaterial({ color: 0x7f9440, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.5 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aAt; uniform float uTime; varying float vUp;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(sin(aAt.w) * 0.35, 1.0, cos(aAt.w) * 0.35));')
      .replace('#include <begin_vertex>', `float up = position.y; vUp = up; float gust = sin(uTime * 1.1 + aAt.x * 0.16 + aAt.y * 0.11) * 0.5 + 0.5;
        float lean = up * up * aAt.z * (0.18 + 0.75 * gust + 0.1 * sin(uTime * 4.3 + aAt.x * 2.7));
        vec3 transformed = vec3(aAt.x + cos(aAt.w) * position.x * (0.8 + aAt.z) + lean * 0.8, up * aAt.z * (1.0 - 0.25 * gust * up), aAt.y - sin(aAt.w) * position.x * (0.8 + aAt.z) + lean * 0.45);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.32, 0.4, 0.3), vec3(1.25, 1.12, 0.8), vUp);');
  };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true;
  return mesh;
}

export async function buildCourtyard(app, spec, { time, renderer }) {
  const group = new THREE.Group(), camera = app.camera, weak = (app.graphics?.mode ?? 'auto') !== 'high';
  group.name = 'scape:courtyard';
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, (90 - GOLDEN.elevation) * RAD, GOLDEN.azimuth * RAD);
  const add = (o, { cast = false, receive = true, veil = false } = {}) => { o.raycast = () => {}; o.castShadow = cast; o.receiveShadow = receive; group.add(o); if (veil) app.overlays.push(o); return o; };

  const sky = await makeSky(sunDir);
  sky.scale.setScalar(4200); sky.frustumCulled = false; sky.renderOrder = -10;
  // reflections: the sky over warm paving, filtered for every roughness. The sun is dimmed here: the key light already is the sun.
  const room = new THREE.Scene(), under = new THREE.Mesh(new THREE.CircleGeometry(900, 40).rotateX(-Math.PI / 2).translate(0, -3, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9c7d5c).multiplyScalar(0.55) }));
  const peaks = mountains(), far = new THREE.Mesh(peaks.geometry, new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffdcb8, side: THREE.DoubleSide }));
  room.add(sky, under, far);                                        // the mountains are in the reflections too
  const cap = sky.material.uniforms.uCap, pmrem = new THREE.PMREMGenerator(renderer);
  if (cap) cap.value = 9;
  const env = pmrem.fromScene(room, 0, 1, 9000);
  if (cap) cap.value = 18;
  pmrem.dispose(); under.geometry.dispose(); under.material.dispose(); far.material.dispose();
  add(sky, { receive: false, veil: true });

  const [map, bump] = paving();
  add(new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2).translate(0, -0.012, 0), new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.78, envMapIntensity: 0.42 })));
  const damp = new THREE.MeshPhysicalMaterial({ color: 0x17120d, roughness: 0.035, metalness: 0, transparent: true, opacity: 0.8, envMapIntensity: 1.5, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  damp.onBeforeCompile = (s) => {                                   // rings where a drop falls now and then, so the mirror is never dead still
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform float uTime;').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 rip = vec2(sin(vW.x * 5.0 + uTime * 0.9) + sin(vW.y * 7.3 - uTime * 1.3), cos(vW.y * 5.7 + uTime) + sin(vW.x * 8.1 + uTime * 0.7)) * 0.0045;
      normal = normalize(normal + (viewMatrix * vec4(rip.x, 0.0, rip.y, 0.0)).xyz);`);
  };
  const rim = damp.clone(); rim.onBeforeCompile = () => {}; Object.assign(rim, { color: new THREE.Color(0x1a130d), roughness: 0.4, clearcoat: 0, opacity: 0.4, envMapIntensity: 0.4 });      // the stone round a puddle is dark and damp
  const edge = puddles(1.22); edge.translate(0, -0.002, 0);
  add(new THREE.Mesh(edge, rim), { veil: true });
  const pools = add(new THREE.Mesh(puddles(), damp), { veil: true });
  app.wetThings = [pools];
  add(new THREE.Mesh(new THREE.RingGeometry(HALF * 0.9, 1700, 64, 10).rotateX(-Math.PI / 2).translate(0, -0.06, 0), new THREE.MeshStandardMaterial({ color: 0x66753a, roughness: 1, envMapIntensity: 0.4 })));

  // low garden walls with a way out on every side, stone balls on the posts and slim trees behind them
  const walls = [], leaves = [];
  for (let side = 0; side < 4; side++) {
    const q = side * Math.PI / 2, put = (g) => g.rotateY(q);
    for (const s of [-1, 1]) {
      walls.push(put(new THREE.BoxGeometry(HALF - 3, 0.72, 0.42).translate(s * (HALF + 3) / 2, 0.36, -HALF)), put(new THREE.BoxGeometry(HALF - 2.9, 0.1, 0.58).translate(s * (HALF + 3) / 2, 0.77, -HALF)));
      walls.push(put(new THREE.BoxGeometry(0.72, 1.25, 0.72).translate(s * 3, 0.62, -HALF)), put(new THREE.SphereGeometry(0.34, 24, 16).translate(s * 3, 1.52, -HALF)));
    }
    for (let k = 0; k < 7; k++) {
      const x = -HALF + 4 + k * 7 + hash(k, side) * 1.6, h = 5.2 + hash(k, side + 9) * 2.6;
      if (Math.abs(x) < 3.4) continue;
      const g = new THREE.SphereGeometry(1, 18, 26), P = g.attributes.position;
      for (let i = 0; i < P.count; i++) { const y = P.getY(i), n = 1 + 0.2 * (fbm(P.getX(i) * 5 + k, y * 13 + P.getZ(i) * 5 + side, 3) - 0.5) * 2; P.setXYZ(i, P.getX(i) * n * 0.72 * (1 - y * 0.42), y, P.getZ(i) * n * 0.72 * (1 - y * 0.42)); }
      g.computeVertexNormals();
      leaves.push(put(g.scale(1, h / 2, 1).translate(x, h / 2 + 0.25, -HALF - 2.4)));
    }
  }
  const stone = map.clone(), built = mergeGeometries(walls), wp = built.attributes.position, wn = built.attributes.normal, wu = built.attributes.uv;
  stone.repeat.set(1, 1);
  for (let i = 0; i < wp.count; i++) { const ax = Math.abs(wn.getX(i)), ay = Math.abs(wn.getY(i)); wu.setXY(i, (ax > 0.7 ? wp.getZ(i) : wp.getX(i)) / 3.2, (ay > 0.7 ? (Math.abs(wp.getX(i)) > HALF - 1 ? wp.getX(i) : wp.getZ(i)) : wp.getY(i)) / 1.9); }      // blocks of one real size on every face
  add(new THREE.Mesh(built, new THREE.MeshStandardMaterial({ map: stone, color: 0xd9cfc4, bumpMap: bump, roughness: 0.9, envMapIntensity: 0.4 })), { cast: true });
  add(new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshStandardMaterial({ color: 0x3c5229, roughness: 0.95, envMapIntensity: 0.4 })), { cast: true });
  add(grass(weak ? 16000 : 42000, time), { veil: true });
  add(peaks, { receive: false });

  const before = { far: camera.far };
  return {
    id: spec.id, group, env, rig: null,
    config: {
      sun: { dir: sunDir, color: GOLDEN.key, intensity: 8.5 }, fill: { sky: GOLDEN.sky, ground: 0xa07f5a, intensity: 0.42 }, rim: { color: GOLDEN.sky, intensity: 0.45 },
      env: GOLDEN.reflections * 0.5, exposure: 0.92, fog: null,         // plain materials carry 1.65 between their own setting and this one
    },
    update() {
      sky.position.set(camera.position.x, 0, camera.position.z);
      if (camera.far < GOLDEN.far) { camera.far = GOLDEN.far; camera.updateProjectionMatrix(); }
    },
    release() { app.wetThings = []; camera.far = before.far; camera.updateProjectionMatrix(); },
  };
}

/* ============================================ the switch in the top bar */

const isCar = (o) => /\bcar\b|coupe|supercar|suv|hatchback|sedan|pickup|van\b|taxi|\bbus\b|truck|motorcycle/i.test(o.userData.name ?? '') && !o.userData.part && !o.userData.living;

export function initViewSwitch(app) {
  const { $, state, world, scene } = app;
  const bar = document.createElement('div');
  bar.id = 'viewSwitch';
  bar.innerHTML = `<div class="duo" role="group" aria-label="Where you build">
      <button type="button" data-place="cad" data-tip="A dark, plain studio with hairline squares. Best for exact work.">Studio CAD</button>
      <button type="button" data-place="real" data-tip="Your build outdoors, in the place you used last. More are in the Scapes tab.">Real World</button></div>`;
  $('#topbar .spacer').before(bar);
  $('#clearBtn').insertAdjacentHTML('beforebegin', `<button type="button" class="btn" id="populationBtn" data-tip="People and traffic on the open maps. Off leaves the streets empty."></button>
    <button type="button" class="btn" id="clearCrowdBtn" data-tip="Takes away the people and cars you added. Undo brings them back."><span>Clear NPCs &amp; Cars</span></button>`);      // in the More menu

  const first = app.scapes.list.some((s) => s.id === 'courtyard') ? 'courtyard' : 'highland'; let last = localStorage.getItem('techsparxRealPlace') || first, on = localStorage.getItem('techsparxPopulation') !== 'off', shown = '';
  bar.addEventListener('click', (e) => {
    const go = e.target.closest('[data-place]')?.dataset.place;
    if (go === 'cad') app.scapes.choose('studio');
    if (go === 'real' && app.scapes.current === 'studio') app.scapes.choose(app.scapes.list.some((s) => s.id === last) ? last : first);
  });

  /* people and traffic */
  function setPopulation(next) {
    on = next;
    localStorage.setItem('techsparxPopulation', on ? 'on' : 'off');
    app.openMap?.town?.populate?.(on);
    label();
  }
  const label = () => { const b = $('#populationBtn'); b.textContent = `Population: ${on ? 'On' : 'Off'}`; b.setAttribute('aria-pressed', String(on)); };
  $('#populationBtn').addEventListener('click', () => { setPopulation(!on); app.toast(on ? 'People and traffic are back on the open maps' : 'The streets are empty now'); });
  $('#clearCrowdBtn').addEventListener('click', () => {
    const go = world.children.filter((o) => o.userData.person || isCar(o));
    if (state.busy || app.isBusy()) return;
    if (!go.length) { app.toast('There are no people or cars of yours to clear.'); return; }
    app.pushUndo();
    go.forEach((o) => app.removeObject(o));
    app.refreshInspector();
    app.toast(`Cleared ${go.length} ${go.length === 1 ? 'person or car' : 'people and cars'}. Undo brings them back.`);
  });
  label();

  /* the studio's own look */
  const { floor, grid } = app;
  if (floor?.material) {                                     // the new engine has a studio of its own
  const charcoal = new THREE.Color(0x1c1e22);
  floor.material.color.copy(charcoal);
  const lines = grid.geometry.attributes.color, faint = new THREE.Color(0x3b4048), axis = new THREE.Color(0x4f7f8c);
  for (let i = 0; i < lines.count; i++) { const c = lines.getY(i) > lines.getX(i) * 1.6 && lines.getZ(i) > 0.5 ? axis : faint; lines.setXYZ(i, c.r, c.g, c.b); }
  lines.needsUpdate = true;
  }

  // the seams of the picked shape: only edges where the surface really turns
  const seams = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x59e4ff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  seams.name = 'pickEdges';                                  // precision-tools.js cuts these along with the part
  seams.matrixAutoUpdate = false; seams.raycast = () => {}; seams.visible = false; seams.frustumCulled = false;
  scene.add(seams);
  app.overlays.push(seams);
  app.hiddenInPictures.push(() => [seams]);
  const edges = new WeakMap();
  const edgesOf = (g) => {
    if (!edges.has(g)) edges.set(g, (g.index?.count ?? g.attributes.position.count) / 3 > 130000 ? null : new THREE.EdgesGeometry(g, 28));
    return edges.get(g);
  };

  let picked = null, since = 0;
  app.frameHooks.push(() => {
    const now = app.scapes.current;
    if (now !== shown) {
      shown = now;
      if (now !== 'studio') { last = now; localStorage.setItem('techsparxRealPlace', now); }
      bar.querySelectorAll('[data-place]').forEach((b) => { const me = (b.dataset.place === 'cad') === (now === 'studio'); b.classList.toggle('active', me); b.setAttribute('aria-pressed', String(me)); });
      if (!on) app.openMap?.town?.populate?.(false);
    }
    const o = state.selected, able = o && !o.userData.person && !o.userData.hole && !app.editMode?.active && !app.walking && !state.presenting && o.visible;
    if (o !== picked) { picked = o; since = performance.now(); }
    const g = able && !app.gestureType?.() && performance.now() - since > 120 ? edgesOf(o.geometry) : able ? edges.get(o.geometry) : null;      // worked out once, just after the click
    seams.visible = !!g;
    app.seamsShown = !!g;
    if (g) { seams.geometry = g; seams.matrix.copy(o.matrixWorld); seams.matrixWorldNeedsUpdate = true; }
  });
  app.commands?.push({ name: 'View: Studio CAD', run: () => app.scapes.choose('studio') }, { name: 'View: Real World', run: () => app.scapes.choose(last) }, { name: 'Population on or off', run: () => $('#populationBtn').click() });
  app.population = { get on() { return on; }, set: setPopulation, isCar };
}
