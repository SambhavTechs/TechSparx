// Fluid Sim: liquid you pour into the scene. It piles up, splashes, runs down shapes and fills hollow ones.
//
//   Movement   physics-worker.js (worker "fluid"): up to 6,400 particles that push on each other and on the real triangles
//              of the shapes nearby. Results arrive in Float32Arrays that are handed over, never copied.
//   Picture    one screen pass: depth and thickness of the particles, an edge-keeping blur that melts them into one
//              surface, then slopes, refraction, colour lost with depth (Beer-Lambert), reflections of the sky and sun,
//              foam where it churns, and darker ground where it is wet.
//   Freeze     turns the splash, as it hangs in the air, into an ordinary solid shape you can edit and export.
//
// With no liquid the pass is switched off and costs nothing. In Fast graphics, plain drops stand in for the surface.

import * as THREE from 'three';
import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';

const STRIDE = 5, HEAD = 4, RADIUS = 0.085, FAR = 1e4;
export const LIQUIDS = {
  water: { label: 'Crystal Water', viscosity: 0.05, tension: 0.4, absorb: [1.5, 0.42, 0.24], scatter: [0.02, 0.07, 0.09], f0: 0.02, metal: 0, glow: 0, color: '#9fd6ea', pbr: { preset: 'glass', metalness: 0, roughness: 0.04, transmission: 0.9, clearcoat: 1, emission: 0 } },
  honey: { label: 'Golden Honey', viscosity: 0.85, tension: 0.6, absorb: [0.7, 5.2, 24], scatter: [0.62, 0.22, 0.012], f0: 0.04, metal: 0, glow: 0, color: '#e2940f', pbr: { preset: '', metalness: 0, roughness: 0.12, transmission: 0.35, clearcoat: 1, emission: 0 } },
  chrome: { label: 'Molten Chrome', viscosity: 0.6, tension: 0.9, absorb: [40, 40, 40], scatter: [0, 0, 0], f0: 0.86, metal: 1, glow: 0, color: '#d5d9de', pbr: { preset: '', metalness: 1, roughness: 0.06, transmission: 0, clearcoat: 0, emission: 0 } },
  neon: { label: 'Neon Coolant', viscosity: 0.15, tension: 0.5, absorb: [6, 0.35, 1.7], scatter: [0.02, 0.5, 0.2], f0: 0.03, metal: 0, glow: 1.5, color: '#35ff9c', pbr: { preset: '', metalness: 0, roughness: 0.15, transmission: 0, clearcoat: 1, emission: 1.4 } },
};

const FULL = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const VIEW = `uniform mat4 uInv; vec3 viewAt(vec2 uv, float depth) { vec4 v = uInv * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }`;

const POINTS_V = `attribute vec2 aFoam; uniform float uRadius, uHigh; varying float vFoam, vR; varying vec3 vC;
  void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vC = mv.xyz; vFoam = aFoam.x; vR = uRadius * mix(0.32, 1.0, smoothstep(0.05, 0.5, fract(aFoam.y)));      // a lone drop is small
    gl_Position = projectionMatrix * mv; gl_PointSize = min(220.0, uHigh * projectionMatrix[1][1] * vR / max(0.05, -mv.z)); }`;
const DEPTH_F = `varying float vFoam, vR; varying vec3 vC; uniform mat4 uProj; uniform sampler2D tScene; uniform vec2 uSize; ${VIEW}
  void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; p.y = -p.y; float rr = dot(p, p); if (rr > 1.0) discard;
    vec3 at = vC + vec3(p, sqrt(1.0 - rr)) * vR;
    vec2 uv = gl_FragCoord.xy / uSize;
    if (-at.z > -viewAt(uv, texture2D(tScene, uv).x).z + 0.01) discard;            // hidden behind a shape
    vec4 c = uProj * vec4(at, 1.0); gl_FragDepth = clamp(c.z / c.w * 0.5 + 0.5, 0.0, 1.0);
    gl_FragColor = vec4(-at.z, 0.0, 0.0, 1.0); }`;
const THICK_F = `varying float vFoam, vR; varying vec3 vC; uniform float uRadius; uniform sampler2D tScene; uniform vec2 uSize; ${VIEW}
  void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float rr = dot(p, p); if (rr > 1.0) discard;
    vec2 uv = gl_FragCoord.xy / uSize;
    if (-vC.z > -viewAt(uv, texture2D(tScene, uv).x).z + uRadius) discard;
    float t = sqrt(1.0 - rr) * vR; gl_FragColor = vec4(t * 0.85, vFoam * t, t, 1.0); }`;

// Curvature flow, one direction at a time: every point moves toward the average of its neighbours, but a neighbour that
// is much nearer or farther only counts up to a limit, so separate splashes keep their edges.
const SMOOTH_F = `varying vec2 vUv; uniform sampler2D tDepth; uniform vec2 uStep; uniform float uScale, uRadius, uWide;
  void main() { float d = texture2D(tDepth, vUv).x; if (d > 9000.0) { gl_FragColor = vec4(d); return; }
    float reach = clamp(uScale * uRadius * 4.2 / d, 5.0, 42.0) * uWide, limit = uRadius * 1.5, sum = d, w = 1.0, low = d - uRadius * 3.0;
    for (int i = 1; i <= 7; i++) { float f = float(i) / 7.0, g = exp(-f * f * 2.6);
      float a = texture2D(tDepth, vUv + uStep * f * reach).x, b = texture2D(tDepth, vUv - uStep * f * reach).x;
      // both sides are treated alike: when one is out of reach its partner is left out too, or slopes would lean
      bool oa = a > d + limit * 3.0, ob = b > d + limit * 3.0;
      if (oa || ob) continue;
      a = max(a, d - limit); b = max(b, d - limit);
      sum += (a + b) * g; w += 2.0 * g; }
    gl_FragColor = vec4(sum / w); }`;

const shadeF = (cube) => `
  ${cube ? `#define ENVMAP_TYPE_CUBE_UV\n#define CUBEUV_TEXEL_WIDTH ${cube.w}\n#define CUBEUV_TEXEL_HEIGHT ${cube.h}\n#define CUBEUV_MAX_MIP ${cube.mip}.0\nuniform sampler2D envMap;` : ''}
  #include <common>
  ${cube ? '#include <cube_uv_reflection_fragment>' : ''}
  varying vec2 vUv; uniform sampler2D tColor, tScene, tFluid, tThick, tWet; uniform mat4 uProj, uCam; uniform vec2 uTexel; uniform vec4 uWetBox;
  uniform vec3 uAbsorb, uScatter, uSun, uSunColor, uTint; uniform float uF0, uMetal, uGlow, uEnv, uTime, uAny; ${VIEW}
  vec3 sky(vec3 dir, float rough) { ${cube ? 'return textureCubeUV(envMap, dir, rough).rgb * uEnv;' : 'return mix(vec3(0.5, 0.42, 0.36), vec3(0.35, 0.5, 0.8), smoothstep(-0.1, 0.7, dir.y)) * 0.8;'} }
  float smoothAt(vec2 uv) {                                         // between the half-size dots, leaving out those that miss the liquid
    vec2 p = uv / uTexel - 0.5, f = fract(p), b = (floor(p) + 0.5) * uTexel; float s = 0.0, w = 0.0;
    for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i == 1 || i == 3), float(i > 1)), g = mix(1.0 - f, f, o); float d = texture2D(tFluid, b + o * uTexel).x, k = d > 9000.0 ? 0.0 : g.x * g.y + 1e-4; s += min(d, 9000.0) * k; w += k; }
    return w > 0.0 ? s / w : 10000.0; }
  vec3 fluidAt(vec2 uv) { float d = smoothAt(uv); vec3 r = viewAt(uv, 0.5); return r * (d / -r.z); }
  float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y); }
  vec3 soaked(vec3 c, vec3 view) {                                  // wet ground: darker, a little richer, and it shines
    vec3 w = (uCam * vec4(view, 1.0)).xyz; vec2 q = (w.xz - uWetBox.xy) / uWetBox.z;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return c;
    vec4 s = texture2D(tWet, q); float k = s.r * smoothstep(0.35, 0.12, abs(w.y - (s.g * 8.0 - 0.5)));
    return mix(c, pow(c, vec3(1.18)) * 0.48, k);
  }
  void main() {
    float depth = texture2D(tScene, vUv).x, d = texture2D(tFluid, vUv).x;
    vec4 base = texture2D(tColor, vUv);
    vec3 behind = viewAt(vUv, depth), here = soaked(base.rgb, behind);
    gl_FragDepth = depth; gl_FragColor = vec4(depth < 1.0 ? here : base.rgb, base.a);
    if (d > 9000.0) return;
    vec3 thick = texture2D(tThick, vUv).rgb, P = fluidAt(vUv);
    if (-P.z > -behind.z + 0.02) return;
    // slope from the smoothed depth; at an edge the side that stays on the liquid is used
    vec3 r = fluidAt(vUv + vec2(uTexel.x, 0.0)) - P, l = P - fluidAt(vUv - vec2(uTexel.x, 0.0)), t = fluidAt(vUv + vec2(0.0, uTexel.y)) - P, b = P - fluidAt(vUv - vec2(0.0, uTexel.y));
    float step_ = 0.12;
    vec3 dx = max(abs(r.z), abs(l.z)) < step_ ? r + l : abs(r.z) < abs(l.z) ? r : l, dy = max(abs(t.z), abs(b.z)) < step_ ? t + b : abs(t.z) < abs(b.z) ? t : b, N = normalize(cross(dx, dy)), V = normalize(-P);
    if (N.z < 0.0) N = -N;
    vec3 wN = normalize(mat3(uCam) * N), wV = normalize(mat3(uCam) * V), wR = reflect(-wV, wN);
    float deep = thick.r, edge = smoothstep(0.012, 0.05, deep), foam = clamp(thick.g / max(thick.b, 1e-4), 0.0, 1.0);
    float F = uF0 + (1.0 - uF0) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec2 bend = vUv - N.xy * min(deep, 0.5) * 0.32 / max(1.0, -P.z * 0.35);
    float bd = texture2D(tScene, bend).x; vec3 bv = viewAt(bend, bd);
    if (-bv.z < -P.z) { bend = vUv; bv = behind; }                 // never pull in something that stands in front
    vec3 through = soaked(texture2D(tColor, bend).rgb, bv), pass_ = exp(-uAbsorb * deep), light = uSunColor * (0.35 + 0.65 * max(dot(wN, uSun), 0.0));
    vec3 body = through * pass_ + uScatter * (1.0 - pass_) * (light + sky(wN, 0.9)) + uTint * uGlow * (1.0 - exp(-deep * 5.0));
    vec3 mirror = sky(wR, uMetal > 0.5 ? 0.08 : 0.03);
    vec3 H = normalize(uSun + wV); float spec = pow(max(dot(wN, H), 0.0), 420.0) * 22.0 + pow(max(dot(wN, H), 0.0), 60.0) * 0.5; spec *= smoothstep(0.02, 0.12, deep) * smoothstep(0.08, 0.35, N.z);
    vec3 c = mix(mix(body, vec3(0.0), uMetal), mirror * mix(vec3(1.0), uTint, uMetal), F) + uSunColor * spec * (F * 0.9 + 0.1);
    vec3 wP = (uCam * vec4(P, 1.0)).xyz; float bubbles = grain(wP.xz * 17.0 + wP.y * 13.0) * 0.6 + grain(wP.xz * 38.0 - uTime * 0.6) * 0.4;
    c = mix(c, (light * 0.75 + sky(wN, 1.0)) * vec3(0.92, 0.96, 1.0), smoothstep(0.2, 0.9, foam * (0.45 + bubbles)) * 0.7 * (1.0 - uMetal));
    vec4 clip = uProj * vec4(P, 1.0);
    gl_FragDepth = clamp(min(depth, clip.z / clip.w * 0.5 + 0.5), 0.0, 1.0);
    gl_FragColor = vec4(mix(here, c, edge), base.a);
  }`;

export function initFluid(app) {
  const { $, world, scene, camera, renderer } = app;

  /* ------------------------------------------------------- the solver */
  let worker = null, core = null, pool = [], shown = null, commands = [], count = 0, ms = 0, owed = 0, kind = 'water', frozen = false, running = false;
  const params = { viscosity: LIQUIDS.water.viscosity, tension: LIQUIDS.water.tension }, points = new THREE.BufferGeometry();
  let buffer = null, maxPoints = 0;
  const begin = (floats) => {
    maxPoints = Math.floor((floats - HEAD) / STRIDE);
    pool = [new Float32Array(floats), new Float32Array(floats)];
    shown = new Float32Array(floats);
    buffer = new THREE.InterleavedBuffer(shown, STRIDE).setUsage(THREE.DynamicDrawUsage);
    points.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, HEAD));
    points.setAttribute('aFoam', new THREE.InterleavedBufferAttribute(buffer, 2, HEAD + 3));
    points.setDrawRange(0, 0);
    points.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  };
  const arrive = (out) => {
    pool.push(shown); shown = out; buffer.array = out;
    buffer.clearUpdateRanges(); buffer.addUpdateRange(0, HEAD + out[0] * STRIDE); buffer.needsUpdate = true;
    count = out[0]; ms = out[1]; points.setDrawRange(0, count);
  };
  async function start() {
    if (running) return;
    running = true;
    const onPage = async () => {                                    // no worker here: the same solver on this thread, with fewer drops
      worker = null;
      if (!globalThis.TechSparxFluidCore) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = './physics-worker.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
      core = globalThis.TechSparxFluidCore.create(1800); begin(core.floats);
    };
    try {
      worker = new Worker('./physics-worker.js', { name: 'fluid' });
      worker.onmessage = ({ data }) => { if (data.ready) begin(data.ready); else arrive(data.out); };
      worker.onerror = () => { if (!pool.length) onPage().catch(() => app.toast('Liquid could not start here')); };
    } catch { await onPage(); }
  }

  /* ---------------------------------------- the shapes it runs over */
  const v = new THREE.Vector3(), middle = new THREE.Vector3(1e9, 0, 0), box = new THREE.Box3(), REACH = 9;
  let signature = '';
  const solidMeshes = () => world.children.filter((o) => o.isMesh && o.visible && !o.userData.hole && !o.userData.person && !o.userData.socket && !(o.userData.fixture?.open > 0.5) && box.copy(app.worldBox(o)).distanceToPoint(middle) < REACH);
  function sendSolids() {
    const near = solidMeshes(), sign = near.map((o) => o.geometry.uuid + o.matrixWorld.elements.map((e) => e.toFixed(3)).join()).join('|');
    if (sign === signature) return;
    signature = sign;
    const out = [], LIMIT = 150000;
    let used = 0;
    for (const o of near) {
      const g = o.geometry, p = g.attributes.position, ix = g.index, n = (ix ? ix.count : p.count) / 3;
      if (used + n > LIMIT) {                                       // far too detailed: its box stands in
        const b = app.worldBox(o), h = new THREE.BoxGeometry(...b.getSize(new THREE.Vector3()).toArray()).toNonIndexed().translate(...b.getCenter(new THREE.Vector3()).toArray());
        out.push(Float32Array.from(h.attributes.position.array)); used += 12; h.dispose();
        continue;
      }
      const t = new Float32Array(n * 9); let m = 0;
      for (let i = 0; i < n * 3; i += 3) {
        const at = m;
        let inside = false;
        for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld); t[m++] = v.x; t[m++] = v.y; t[m++] = v.z; }
        const loX = Math.min(t[at], t[at + 3], t[at + 6]), hiX = Math.max(t[at], t[at + 3], t[at + 6]), loZ = Math.min(t[at + 2], t[at + 5], t[at + 8]), hiZ = Math.max(t[at + 2], t[at + 5], t[at + 8]);
        inside = hiX > middle.x - REACH && loX < middle.x + REACH && hiZ > middle.z - REACH && loZ < middle.z + REACH;
        if (!inside) m = at;
      }
      out.push(t.subarray(0, m)); used += m / 9;
    }
    const all = new Float32Array(out.reduce((s, a) => s + a.length, 0)); let at = 0;
    for (const a of out) { all.set(a, at); at += a.length; }
    commands.push({ t: 'solids', v: all });
  }

  /* --------------------------------------------------------- picture */
  // The new engine draws the liquid itself (app.liquidSkin, src/engine/workspaces/liquid.js), so none of this is set up there.
  const skinned = app.liquidSkin ?? null, half = (type, filter, depthBuffer = false) => skinned ? { texture: null, setSize() {} } : new THREE.WebGLRenderTarget(1, 1, { type, minFilter: filter, magFilter: filter, depthBuffer });
  const fine = !skinned && renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
  const depthA = half(fine, THREE.NearestFilter, true), depthB = half(fine, THREE.NearestFilter), thick = half(THREE.HalfFloatType, THREE.LinearFilter);
  const uInv = { value: new THREE.Matrix4() }, uProj = { value: new THREE.Matrix4() }, uCam = { value: new THREE.Matrix4() }, tScene = { value: null }, uSize = { value: new THREE.Vector2(1, 1) }, uRadius = { value: RADIUS }, uHigh = { value: 1 }, uTexel = { value: new THREE.Vector2() };
  const mDepth = new THREE.ShaderMaterial({ uniforms: { uInv, uProj, tScene, uSize, uRadius, uHigh }, vertexShader: POINTS_V, fragmentShader: DEPTH_F, toneMapped: false, blending: THREE.NoBlending });
  const mThick = new THREE.ShaderMaterial({ uniforms: { uInv, tScene, uSize, uRadius, uHigh }, vertexShader: POINTS_V, fragmentShader: THICK_F, toneMapped: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const mSmooth = new THREE.ShaderMaterial({ uniforms: { tDepth: { value: null }, uStep: { value: new THREE.Vector2() }, uScale: { value: 1 }, uWide: { value: 1 }, uRadius }, vertexShader: FULL, fragmentShader: SMOOTH_F, toneMapped: false, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const WET = 160, WIDE = 18, wetData = new Uint8Array(WET * WET * 4), wetMap = new THREE.DataTexture(wetData, WET, WET);
  wetMap.minFilter = wetMap.magFilter = THREE.LinearFilter;
  const shadeUniforms = {
    tColor: { value: null }, tScene, tFluid: { value: null }, tThick: { value: thick.texture }, tWet: { value: wetMap }, envMap: { value: null }, uInv, uProj, uCam, uTexel, uWetBox: { value: new THREE.Vector4(0, 0, WIDE, 0) },
    uAbsorb: { value: new THREE.Vector3() }, uScatter: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uTint: { value: new THREE.Color() },
    uF0: { value: 0.02 }, uMetal: { value: 0 }, uGlow: { value: 0 }, uEnv: { value: 1 }, uTime: { value: 0 },
  };
  let mShade = null, shadeKey = '';
  function shadeMaterial() {
    const env = scene.environment, cube = env?.mapping === THREE.CubeUVReflectionMapping ? env.image?.height ?? env.source?.data?.height : 0, key = String(cube || 0);
    if (mShade && key === shadeKey) return mShade;
    mShade?.dispose(); shadeKey = key;
    const mip = Math.log2(cube) - 2;
    mShade = new THREE.ShaderMaterial({ uniforms: shadeUniforms, vertexShader: FULL, fragmentShader: shadeF(cube ? { w: 1 / (3 * Math.max(2 ** mip, 112)), h: 1 / cube, mip } : null), toneMapped: false, depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending });
    return mShade;
  }
  const cloud = new THREE.Points(points, mDepth), stage = new THREE.Scene(), flat = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), page = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), keep = new THREE.Color();
  cloud.frustumCulled = flat.frustumCulled = false; stage.add(cloud); page.add(flat);
  const quad = (r, m, to) => { flat.material = m; r.setRenderTarget(to); r.render(page, eye); };
  const pass = {
    enabled: false, needsSwap: true, clear: false, renderToScreen: false,
    setSize(w, h) { const a = Math.max(1, Math.ceil(w / 2)), b = Math.max(1, Math.ceil(h / 2)); for (const t of [depthA, depthB, thick]) t.setSize(a, b); uSize.value.set(a, b); uTexel.value.set(1 / a, 1 / b); uHigh.value = b; },
    render(r, write, read) {
      const L = LIQUIDS[kind], S = shadeUniforms, alpha = r.getClearAlpha(), auto = r.autoClear, shadows = r.shadowMap.autoUpdate;
      r.getClearColor(keep); r.autoClear = false; r.shadowMap.autoUpdate = false;
      tScene.value = read.depthTexture; uInv.value.copy(camera.projectionMatrixInverse); uProj.value.copy(camera.projectionMatrix); uCam.value.copy(camera.matrixWorld);
      r.setClearColor(new THREE.Color(FAR, 0, 0), 1); r.setRenderTarget(depthA); r.clear(true, true, false);
      cloud.material = mDepth; r.render(stage, camera);
      r.setClearColor(0x000000, 0); r.setRenderTarget(thick); r.clear(true, false, false);
      cloud.material = mThick; r.render(stage, camera);
      const sm = mSmooth.uniforms; sm.uScale.value = uHigh.value * camera.projectionMatrix.elements[5] / 2;
      for (let k = 0; k < 3; k++) {                                 // across, then down, three times, ever finer
        sm.uWide.value = [1, 0.55, 0.24][k];
        sm.tDepth.value = depthA.texture; sm.uStep.value.set(uTexel.value.x, 0); quad(r, mSmooth, depthB);
        sm.tDepth.value = depthB.texture; sm.uStep.value.set(0, uTexel.value.y); quad(r, mSmooth, depthA);
      }
      S.tColor.value = read.texture; S.tFluid.value = depthA.texture; S.envMap.value = scene.environment; S.uEnv.value = scene.environmentIntensity ?? 1;
      S.uAbsorb.value.fromArray(L.absorb); S.uScatter.value.fromArray(L.scatter); S.uTint.value.set(L.color); S.uF0.value = L.f0; S.uMetal.value = L.metal; S.uGlow.value = L.glow; S.uTime.value = performance.now() / 1000;
      const sun = app.sun; S.uSun.value.copy(app.sunDir ?? v.copy(sun.position).sub(sun.target.position)).normalize(); S.uSunColor.value.copy(sun.color).multiplyScalar(Math.min(3, sun.intensity * 0.32));
      quad(r, shadeMaterial(), write);
      r.setClearColor(keep, alpha); r.autoClear = auto; r.shadowMap.autoUpdate = shadows;
    },
    dispose() {},
  };
  const composer = app.graphics?.composer, screen = !!(composer?.insertPass && app.peak?.on);
  if (screen) composer.insertPass(pass, 1);                         // before crevices, reflections and focus, which then see the liquid too

  // Fast graphics: small shaded drops instead of one surface
  const plain = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(RADIUS * 0.8, 1), new THREE.MeshStandardMaterial({ roughness: 0.1 }), 2400), M = new THREE.Matrix4();
  plain.visible = false; plain.frustumCulled = false; plain.raycast = () => {}; scene.add(plain); app.overlays?.push(plain);

  let wetTick = 0;
  function soak() {                                                 // where drops touch something, the surface gets wet and dries slowly
    const b = shadeUniforms.uWetBox.value; let live = false;
    if (Math.hypot(b.x + WIDE / 2 - middle.x, b.y + WIDE / 2 - middle.z) > 4) { b.set(middle.x - WIDE / 2, middle.z - WIDE / 2, WIDE, 0); wetData.fill(0); }
    if (++wetTick % 3 === 0) for (let i = 0; i < wetData.length; i += 4) if (wetData[i]) { wetData[i]--; live = true; }
    for (let i = 0, q = HEAD; i < count; i++, q += STRIDE) {
      if (shown[q + 4] < 1) continue;
      const a = Math.floor((shown[q] - b.x) / WIDE * WET), c = Math.floor((shown[q + 2] - b.y) / WIDE * WET);
      if (a < 1 || c < 1 || a >= WET - 1 || c >= WET - 1) continue;
      const h = Math.min(255, Math.max(0, (shown[q + 1] + 0.5) / 8 * 255));
      for (const o of [0, 1, -1, WET, -WET]) { const k = (c * WET + a + o) * 4; wetData[k] = Math.max(wetData[k], o ? 150 : 235); wetData[k + 1] = h; }
      live = true;
    }
    wetMap.needsUpdate = true;
    return live;
  }

  /* --------------------------------------------------------- pouring */
  const flow = { rate: 20, high: 1.3 };
  let pour = null, wet = false, poll = 0, soakAt = 0;
  function emitAt(at, n, spread, down) {
    const e = new Float32Array(n * 6), side = Math.ceil(Math.sqrt(n / 2));
    for (let i = 0; i < n; i++) { const a = i % side, b = Math.floor(i / side) % side, c = Math.floor(i / side / side); e.set([at.x + (a - (side - 1) / 2) * spread + (Math.random() - 0.5) * 0.02, at.y + c * spread, at.z + (b - (side - 1) / 2) * spread + (Math.random() - 0.5) * 0.02, 0, down, 0], i * 6); }
    commands.push({ t: 'emit', v: e });
  }
  const aimAt = (event) => {
    const hit = app.pick(event);
    if (hit) return hit.point.clone();
    app.raycaster.setFromCamera(app.raycaster.pointer ?? new THREE.Vector2(((event.clientX - renderer.domElement.getBoundingClientRect().left) / renderer.domElement.clientWidth) * 2 - 1, 1 - ((event.clientY - renderer.domElement.getBoundingClientRect().top) / renderer.domElement.clientHeight) * 2), camera);
    const at = app.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return at && at.distanceTo(camera.position) < 60 ? at : null;
  };
  const near = (at) => { if (middle.distanceTo(at) > 4) { middle.copy(at); signature = ''; } };
  app.pointerTools.fluid = {
    hint: () => 'Hold on the floor or on a shape to pour. Drag to move the stream. Right-drag to look around.',
    down(event) {
      const at = aimAt(event);
      if (!at) return null;
      if (frozen) hold(false);
      start(); near(at); pour = at;
      return { type: 'custom', move(e) { const to = aimAt(e); if (to) { near(to); pour = to; } }, up() { pour = null; } };
    },
  };

  app.frameHooks.push((dt) => {
    if (!running || !buffer) return;
    const step = Math.min(0.033, dt > 0 ? dt : 0.016);
    if (pour && !frozen) emitAt(v.copy(pour).setY(pour.y + flow.high), flow.rate, 0.085, -2.4);
    if (count || commands.length) { if ((poll += step) > 0.25) { poll = 0; sendSolids(); } }
    owed = Math.min(ms > 20 ? 0.0167 : 0.033, owed + step);          // a slow computer gets slower liquid, not a jumpy one
    if (!frozen && (count || commands.length) && pool.length && !(worker && pool.length < 2)) {
      const out = pool.pop(), message = { dt: owed, commands: commands.splice(0), out }; owed = 0;
      if (worker) worker.postMessage(message, [out.buffer]);
      else { for (const c of message.commands) core.command(c); core.step(message.dt, out); arrive(out); }
    }
    if (count && (soakAt += step) > 0.1 || wet && !count) { soakAt = 0; wet = soak(); }
    const surface = screen && app.peak.on && (app.graphics.level ?? 3) > 0;
    pass.enabled = surface && (count > 0 || wet);
    plain.visible = !surface && !skinned && count > 0; skinned?.draw(shown, count, LIQUIDS[kind], middle);
    if (plain.visible) { const n = Math.min(count, 2400), jump = Math.max(1, Math.floor(count / n)); for (let i = 0; i < n; i++) { const q = HEAD + i * jump * STRIDE; plain.setMatrixAt(i, M.makeTranslation(shown[q], shown[q + 1], shown[q + 2])); } plain.count = n; plain.instanceMatrix.needsUpdate = true; plain.material.color.set(LIQUIDS[kind].color); plain.material.metalness = LIQUIDS[kind].metal; }
    if (!panel.hidden) $('#fluidCount').textContent = `${count.toLocaleString()} drops${frozen ? ', held still' : ''}`;
  });

  /* ---------------------------------------------------------- freeze */
  // The skin of the liquid as a closed triangle mesh (marching cubes over how crowded each spot is).
  function skin() {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0, q = HEAD; i < count; i++, q += STRIDE) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], shown[q + k]); hi[k] = Math.max(hi[k], shown[q + k]); }
    for (let k = 0; k < 3; k++) { const m = k === 1 ? 0 : middle.getComponent(k); lo[k] = Math.max(lo[k], m - (k === 1 ? 1 : 7)); hi[k] = Math.min(hi[k], m + (k === 1 ? 9 : 7)); }      // a few drops that rolled far away do not count
    const wide = 0.15; let C = 0.045;
    const dims = () => lo.map((a, k) => Math.ceil((hi[k] - a + wide * 4) / C) + 1);
    while (dims().reduce((a, b) => a * b, 1) > 5e6) C *= 1.15;
    const [nx, ny, nz] = dims(), from = lo.map((a) => a - wide * 2), field = new Float32Array(nx * ny * nz), span = Math.ceil(wide / C);
    for (let i = 0, q = HEAD; i < count; i++, q += STRIDE) {
      const g = [0, 1, 2].map((k) => (shown[q + k] - from[k]) / C), c = g.map(Math.round);
      for (let z = -span; z <= span; z++) for (let y = -span; y <= span; y++) for (let x = -span; x <= span; x++) {
        const X = c[0] + x, Y = c[1] + y, Z = c[2] + z, rr = ((X - g[0]) ** 2 + (Y - g[1]) ** 2 + (Z - g[2]) ** 2) * C * C / (wide * wide);
        if (rr < 1 && X >= 0 && Y >= 0 && Z >= 0 && X < nx && Y < ny && Z < nz) field[X + nx * (Y + ny * Z)] += (1 - rr) ** 3;
      }
    }
    const ISO = 0.42, pos = [], idx = [], made = new Map(), CORNER = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], EDGE = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const off = CORNER.map(([x, y, z]) => x + nx * (y + ny * z)), on = new Int32Array(12);
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      const at = x + nx * (y + ny * z); let bits = 0;
      for (let k = 0; k < 8; k++) if (field[at + off[k]] < ISO) bits |= 1 << k;
      const cut = edgeTable[bits];
      if (!cut) continue;
      for (let e = 0; e < 12; e++) {
        if (!(cut & (1 << e))) continue;
        const [a, b] = EDGE[e], A = at + off[a], B = at + off[b], name = Math.min(A, B) * 3 + (Math.abs(A - B) === 1 ? 0 : Math.abs(A - B) === nx ? 1 : 2);
        let id = made.get(name);
        if (id === undefined) {
          const t = THREE.MathUtils.clamp((ISO - field[A]) / (field[B] - field[A] || 1), 0.02, 0.98), p = CORNER[a], q = CORNER[b];
          id = pos.length / 3; made.set(name, id);
          pos.push(from[0] + (x + p[0] + (q[0] - p[0]) * t) * C, from[1] + (y + p[1] + (q[1] - p[1]) * t) * C, from[2] + (z + p[2] + (q[2] - p[2]) * t) * C);
        }
        on[e] = id;
      }
      for (let k = bits * 16; triTable[k] !== -1; k += 3) idx.push(on[triTable[k]], on[triTable[k + 1]], on[triTable[k + 2]]);
    }
    let volume = 0;
    for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]; volume += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) + pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
    if (volume < 0) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const c = new THREE.Color(LIQUIDS[kind].color), col = new Float32Array(pos.length);
    for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }
  const clear = () => { commands = [{ t: 'clear' }]; count = 0; points.setDrawRange(0, 0); if (frozen) hold(false); };
  const hold = (on) => { frozen = on; $('#fluidHold').firstElementChild.textContent = on ? 'Let It Flow' : 'Hold Still'; };
  function freeze() {
    if (count < 12) { app.toast('Pour some liquid first, then freeze it.'); return null; }
    const g = skin().toNonIndexed();
    if (!g.attributes.position.count) { app.toast('The liquid is spread too thin to become a shape. Pour a little more.'); return null; }
    g.computeBoundingBox();
    const at = g.boundingBox.getCenter(new THREE.Vector3());
    g.translate(-at.x, -at.y, -at.z);
    app.pushUndo();
    const { label, pbr } = LIQUIDS[kind], o = app.addObject(g, `Frozen ${label}`, { pbr: { ...pbr, wear: 0, wet: 0 }, free: true });
    o.position.copy(at); o.updateMatrixWorld(true);
    clear(); app.setTool?.('move'); app.select(o);
    app.toast('Frozen into a solid shape. Edit it or export it like any other.');
    return o;
  }

  /* ----------------------------------------------------------- panel */
  const panel = document.createElement('div');
  panel.className = 'options'; panel.dataset.for = 'fluid'; panel.hidden = true;
  panel.innerHTML = `<div class="choice-row" id="fluidKinds">${Object.entries(LIQUIDS).map(([k, l]) => `<button class="choice" data-liquid="${k}"><i class="drop" style="background:${l.color}"></i>${l.label}</button>`).join('')}</div>
    <label data-tip="Thin liquids splash. Thick ones creep and pile up.">Viscosity <output id="fluidViscOut"></output><input type="range" id="fluidVisc" min="0" max="1" step="0.01"></label>
    <label data-tip="How strongly the surface pulls itself together into beads.">Surface tension <output id="fluidTensOut"></output><input type="range" id="fluidTens" min="0" max="1" step="0.01"></label>
    <label data-tip="How much comes out while you hold.">Flow <input type="range" id="fluidRate" min="4" max="32" step="1" value="${flow.rate}"></label>
    <label data-tip="How far above the spot the stream starts.">Pour height <input type="range" id="fluidHigh" min="0.2" max="4" step="0.1" value="${flow.high}"></label>
    <button class="btn" id="fluidHold" data-tip="Stops the liquid in mid-air so you can look around it."><span>Hold Still</span></button>
    <button class="btn primary" id="fluidFreeze" data-tip="Turns the splash into a solid shape you can edit and export."><span>Freeze &amp; Convert to Solid Mesh</span></button>
    <button class="btn" id="fluidClear" data-tip="Takes all the liquid away."><span>Clear Liquid</span></button>
    <span class="note" id="fluidCount">0 drops</span>`;
  $('#toolOptions').append(panel);
  const sync = () => {
    panel.querySelectorAll('[data-liquid]').forEach((b) => b.classList.toggle('active', b.dataset.liquid === kind));
    for (const [id, k] of [['#fluidVisc', 'viscosity'], ['#fluidTens', 'tension']]) { $(id).value = params[k]; $(`${id}Out`).textContent = params[k].toFixed(2); }
    commands.push({ t: 'params', v: { ...params } });
  };
  const choose = (k) => { kind = k; params.viscosity = LIQUIDS[k].viscosity; params.tension = LIQUIDS[k].tension; sync(); };
  panel.addEventListener('click', (e) => { const k = e.target.closest('[data-liquid]')?.dataset.liquid; if (k) choose(k); });
  $('#fluidVisc').addEventListener('input', (e) => { params.viscosity = +e.target.value; sync(); });
  $('#fluidTens').addEventListener('input', (e) => { params.tension = +e.target.value; sync(); });
  $('#fluidRate').addEventListener('input', (e) => { flow.rate = +e.target.value; });
  $('#fluidHigh').addEventListener('input', (e) => { flow.high = +e.target.value; });
  $('#fluidHold').addEventListener('click', () => hold(!frozen && count > 0));
  $('#fluidFreeze').addEventListener('click', freeze);
  $('#fluidClear').addEventListener('click', clear);
  choose('water');

  app.fluid = { start, choose, clear, freeze, hold, pass, pourAt(x, y, z, n = 400) { start(); near(v.set(x, y, z)); emitAt(v.set(x, y, z), n, 0.085, -1); }, get count() { return count; }, get ms() { return ms; }, get data() { return shown; } };
  app.commands?.push({ name: 'Fluid Sim: pour liquid', run: () => app.setTool?.('fluid') }, { name: 'Freeze the liquid into a solid shape', run: freeze }, { name: 'Clear the liquid', run: clear });
}
