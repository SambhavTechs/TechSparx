// Peak engine: TechSparx's own screen-space shading, sky-and-studio light, and the link to the physics thread.
//
//   Crevice shade     ambient occlusion worked out from the depth texture (no second drawing of the scene)
//   Glossy reflections screen-space rays on the floor, wet things, car paint, polished stone and glass
//   Sun shafts        light streaming past whatever stands in front of the sun
//   Wide aperture     f/2.2 depth of field from the same depth, with round highlights
//   Sky and studio    one high-range picture of a sky, a sun and soft boxes, filtered for reflections (PMREM),
//                     and a hemisphere light that bounces the ground's warmth back up into rooms and alleys
//   Physics           gravity, spring settle and water droplets, solved by physics-worker.js
//
// The passes are plain objects with raw GLSL and need no add-on. They join the composer studio.js makes. If
// there is no composer, no depth texture, or a shader does not compile, they switch off and the older
// passes (or a plain render) carry on. Tone mapping stays ACES, in the composer's final output.

import * as THREE from 'three';

const LOG = '[TechSparx Peak-Engine]';
const GLOSS_LAYER = 29;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ================================================================ light */

// A bright sky over warm ground, with a sun and studio soft boxes, for reflections and ambient light.
function skyStudio(renderer) {
  const scene = new THREE.Scene();
  const dome = new THREE.SphereGeometry(60, 48, 32), p = dome.attributes.position, colors = [];
  const zenith = new THREE.Color(0x4f79b8).multiplyScalar(0.36), horizon = new THREE.Color(0xc9d6e4).multiplyScalar(0.48);
  const near = new THREE.Color(0x8a7863).multiplyScalar(0.24), nadir = new THREE.Color(0x4d4238).multiplyScalar(0.16), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) / 60;
    if (h > 0) c.copy(horizon).lerp(zenith, Math.pow(h, 0.55)); else c.copy(near).lerp(nadir, Math.min(1, -h * 1.6));
    colors.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = (w, h, hex, power, at) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  lamp(5, 5, 0xffe9c8, 26, [22, 38, 18]);          // the sun
  // dark surroundings with a few bright, sharp-edged panels: that contrast is what makes a surface look glossy
  lamp(19, 8, 0xffffff, 4.4, [0, 26, 3]);          // long soft box straight above
  lamp(15, 10, 0xfff0e0, 5, [16, 16, 13]);         // warm key soft box
  lamp(3, 22, 0xcfe0ff, 6, [-24, 9, -7]);          // cool rim strip, behind on the left
  lamp(3, 20, 0xffe6c8, 4, [21, 8, -19]);          // warm rim strip, behind on the right
  lamp(22, 5, 0xf2f4f8, 1, [-4, 3, 27]);           // low white card in front, to lift the dark sides
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return texture;
}

// look.js asks for this while it sets the studio up. Null means: use the older studio.
function light(app) {
  try {
    const { fill } = app;
    fill.color.set(0xcfe0ff);                      // sky above
    fill.groundColor.set(0x8d7760);                // sunlit ground below
    fill.intensity = 0.55;
    return skyStudio(app.renderer);
  } catch (error) { console.warn(LOG, 'keeps the plain studio light', error); return null; }
}

/* =============================================================== passes */

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const quad = (() => {
  const g = new THREE.BufferGeometry();            // one triangle that covers the screen
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(g), scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (renderer, material, target) => {
    mesh.material = material;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.autoClear = auto;
  };
})();
const shader = (uniforms, fragmentShader) => new THREE.ShaderMaterial({
  uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
});

const COMMON = `
  varying vec2 vUv;
  uniform mat4 uInv, uProj;
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

// Half size. r: distance from the camera, g: how open the spot is (1 = open, 0 = deep crevice).
const CREVICE = `${COMMON}
  uniform sampler2D tDepth; uniform vec2 uTexel; uniform float uOn;
  vec3 at(vec2 uv) { vec4 v = uInv * vec4(vec3(uv, textureLod(tDepth, uv, 0.0).x) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  void main() {
    float d = texture2D(tDepth, vUv).x;
    vec3 p = at(vUv);
    if (d > 0.99999) { gl_FragColor = vec4(1000.0, 1.0, 0.0, 1.0); return; }
    float open = 1.0;
    float fadeOut = smoothstep(90.0, 40.0, -p.z);                     // far away the depth is too coarse to say anything about crevices
    if (uOn > 0.5 && fadeOut > 0.0) {
      vec3 l = p - at(vUv - vec2(uTexel.x, 0.0)), r = at(vUv + vec2(uTexel.x, 0.0)) - p;
      vec3 b = p - at(vUv - vec2(0.0, uTexel.y)), t = at(vUv + vec2(0.0, uTexel.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
      float reach = 0.55, turn = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
      vec2 onScreen = min(vec2(uProj[0][0], uProj[1][1]) * 0.5 * reach / max(-p.z, 0.05), vec2(0.2));
      for (int i = 0; i < 14; i++) {
        float k = (float(i) + 0.5) / 14.0, a = turn + float(i) * 2.3999632;
        vec3 v = at(vUv + vec2(cos(a), sin(a)) * onScreen * k) - p;
        float dd = dot(v, v);
        sum += max(0.0, dot(v, n) - 0.012 - 0.002 * -p.z) / (dd + 0.02) * smoothstep(reach * reach * 1.4, 0.0, dd) * sqrt(dd + 1e-4);
      }
      open = mix(1.0, clamp(1.0 - sum / 14.0 * 2.1, 0.0, 1.0), fadeOut);
    }
    gl_FragColor = vec4(-p.z, open, 0.0, 1.0);
  }`;

const FINISH = `${COMMON}
  uniform sampler2D tColor, tCrevice, tGloss; uniform vec2 uHalf; uniform vec4 uSun; uniform vec3 uSunColor; uniform float uAO, uSSR; uniform float uNear;
  float dist(vec2 uv) { return texture2D(tCrevice, uv).r; }
  void main() {
    vec4 base = texture2D(tColor, vUv);
    vec3 col = min(max(base.rgb, vec3(0.0)), vec3(64.0));
    float z = dist(vUv);

    if (uAO > 0.0 && z < 900.0) {                                   // blur the crevice shade, but never across an edge
      float sum = 0.0, w = 0.0;
      for (int x = -2; x <= 1; x++) for (int y = -2; y <= 1; y++) {
        vec2 s = texture2D(tCrevice, vUv + (vec2(float(x), float(y)) + 0.5) * uHalf).rg;
        float k = exp(-abs(s.r - z) / (0.04 + z * 0.012));
        sum += s.g * k; w += k;
      }
      float open = w > 0.001 ? sum / w : 1.0;
      col *= mix(vec3(1.0), mix(vec3(0.05, 0.045, 0.06), vec3(1.0), open), uAO);
    }

    vec4 g = texture2D(tGloss, vUv);                                 // view normal x y, strength, distance
    if (uSSR > 0.0 && g.b > 0.01) {
      vec3 n = vec3(g.rg, sqrt(max(0.0, 1.0 - dot(g.rg, g.rg))));
      vec4 r4 = uInv * vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
      vec3 ray = r4.xyz / r4.w; vec3 p = ray * (g.a / -ray.z), view = normalize(p), dir = reflect(view, n);
      float fres = 0.05 + 0.95 * pow(1.0 - max(dot(-view, n), 0.0), 5.0);
      float stepLen = 0.06 + g.a * 0.012, travelled = stepLen * (0.4 + ign(gl_FragCoord.xy));
      vec3 hit = vec3(0.0); float found = 0.0;
      for (int i = 0; i < 30; i++) {
        vec3 q = p + n * 0.02 + dir * travelled;
        if (q.z > -uNear) break;
        vec4 c = uProj * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
        float behind = -q.z - dist(uv);
        if (behind > 0.0 && behind < stepLen * 1.8 + 0.12) {
          float lo = travelled - stepLen, hi = travelled;             // close in on the exact spot
          for (int k = 0; k < 4; k++) {
            float m = (lo + hi) * 0.5; vec3 qq = p + n * 0.02 + dir * m; vec4 cc = uProj * vec4(qq, 1.0); vec2 u2 = cc.xy / cc.w * 0.5 + 0.5;
            if (-qq.z > dist(u2)) { hi = m; uv = u2; } else lo = m;
          }
          vec2 soft = uHalf * (0.6 + hi * 0.9);                       // softer the further the reflection has travelled
          hit = (texture2D(tColor, uv).rgb * 2.0 + texture2D(tColor, uv + soft).rgb + texture2D(tColor, uv - soft).rgb
            + texture2D(tColor, uv + vec2(soft.x, -soft.y)).rgb + texture2D(tColor, uv + vec2(-soft.x, soft.y)).rgb) / 6.0;
          vec2 e = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - uv);
          found = e.x * e.y * (1.0 - smoothstep(5.0, 11.0, hi));
          break;
        }
        travelled += stepLen; stepLen *= 1.09;
      }
      col = mix(col, min(hit, vec3(2.0)), clamp(found * g.b * (0.28 + 0.72 * fres), 0.0, 0.85));
    }

    if (uSun.z > 0.001) {                                            // light streaming from the sun, broken by what is in front
      vec2 d = (uSun.xy - vUv) / 26.0; vec2 uv = vUv + d * ign(gl_FragCoord.xy);
      float lit = 0.0, fade = 1.0;
      for (int i = 0; i < 26; i++) {
        vec2 q = clamp(uv, vec2(0.0), vec2(1.0));
        lit += (dist(q) > 60.0 ? 1.0 : 0.0) * fade;
        fade *= 0.955; uv += d;
      }
      float glow = lit / 26.0 * smoothstep(1.15, 0.0, length((uSun.xy - vUv) * vec2(uSun.w, 1.0)));
      col += uSunColor * glow * uSun.z;
      base.a = max(base.a, min(glow * uSun.z, 1.0));
    }
    if (!(col.r + col.g + col.b < 1000.0)) col = vec3(0.0);
    gl_FragColor = vec4(col, base.a);
  }`;

const APERTURE = `
  varying vec2 vUv;
  uniform sampler2D tColor, tCrevice; uniform float uFocus, uOpen, uMax, uAspect;
  // The blur circle of a real lens: nothing at the focus, levelling off far behind it, and smaller the further away you focus.
  float blurAt(vec2 uv) { float z = max(texture2D(tCrevice, uv).r, 0.05); return min(abs(z - uFocus) / z * uOpen, uMax); }
  void main() {
    vec4 mid = texture2D(tColor, vUv);
    float r = blurAt(vUv), z = texture2D(tCrevice, vUv).r;
    vec4 sum = mid; float w = 1.0, turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    for (int i = 0; i < 40; i++) {
      float k = sqrt((float(i) + 0.5) / 40.0), a = turn + float(i) * 2.3999632;
      vec2 uv = vUv + vec2(cos(a), sin(a) * uAspect) * k * uMax;
      float tr = blurAt(uv);
      if (texture2D(tCrevice, uv).r > z) tr = min(tr, r * 1.2);      // a sharp thing in front keeps its edge
      float m = smoothstep(k * uMax - 0.0012, k * uMax + 0.0012, tr);
      vec4 c = min(texture2D(tColor, uv), vec4(24.0));
      m *= 1.0 + min(dot(c.rgb, vec3(0.3333)), 4.0) * 0.35;          // bright spots open into discs
      sum += c * m; w += m;
    }
    gl_FragColor = sum / w;
  }`;

function initPasses(app) {
  const { renderer, scene, camera, world, sun } = app;
  const graphics = app.graphics, composer = graphics?.composer;
  const off = (why) => { console.warn(LOG, `screen effects are off: ${why}`); return { on: false, why }; };
  if (typeof composer?.insertPass !== 'function' || !composer.renderTarget1) return off('no composer, so frames are drawn plainly');
  if (!renderer.capabilities.isWebGL2 && !renderer.extensions.has('WEBGL_depth_texture')) return off('no depth textures');

  for (const t of [composer.renderTarget1, composer.renderTarget2]) {
    t.depthTexture = new THREE.DepthTexture(t.width, t.height, THREE.UnsignedIntType);
    t.dispose();                                      // set up again, now with the depth texture
  }
  const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const crevice = half();
  const gloss = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const uInv = { value: new THREE.Matrix4() }, uProj = { value: new THREE.Matrix4() }, tDepth = { value: null };
  const uHalf = { value: new THREE.Vector2(1, 1) }, tCrevice = { value: crevice.texture };
  const mCrevice = shader({ tDepth, uInv, uProj, uTexel: uHalf, uOn: { value: 1 } }, CREVICE);
  const mFinish = shader({
    tColor: { value: null }, tCrevice, tGloss: { value: gloss.texture }, uInv, uProj, uHalf, uSun: { value: new THREE.Vector4() },
    uSunColor: { value: new THREE.Color() }, uAO: { value: 0.9 }, uSSR: { value: 1 }, uNear: { value: 0.1 },
  }, FINISH);
  const mAperture = shader({ tColor: { value: null }, tCrevice, uFocus: { value: 10 }, uOpen: { value: 0.002 }, uMax: { value: 0.01 }, uAspect: { value: 1 } }, APERTURE);

  // Only shiny things are drawn again, small, to say which way they face and how strongly they reflect.
  const mGloss = new THREE.ShaderMaterial({
    uniforms: { tDepth, uInv, uSize: { value: new THREE.Vector2(1, 1) }, uGloss: { value: 0.3 } },
    vertexShader: `varying vec3 vN; varying float vZ;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vZ = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying float vZ; uniform sampler2D tDepth; uniform mat4 uInv; uniform vec2 uSize; uniform float uGloss;
      void main() {
        vec2 uv = gl_FragCoord.xy / uSize;
        vec4 v = uInv * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0);
        if (vZ > -v.z / v.w * 1.01 + 0.03) discard;                    // hidden behind something
        vec3 n = normalize(vN);
        if (n.z < 0.0) n = -n;
        gl_FragColor = vec4(n.xy, uGloss, vZ);
      }`,
    side: THREE.DoubleSide, blending: THREE.NoBlending, toneMapped: false,
  });

  const shiny = new WeakMap(), hooked = new WeakSet();
  const setGloss = (o, k) => {
    const had = shiny.get(o) ?? 0;
    if (k === had) return;
    shiny.set(o, k);
    if (k > 0) o.layers.enable(GLOSS_LAYER); else o.layers.disable(GLOSS_LAYER);
    if (!hooked.has(o)) {
      hooked.add(o);
      const before = o.onBeforeRender;
      o.onBeforeRender = function hook(r, s, c, g, m, ...rest) {
        if (m === mGloss) { mGloss.uniforms.uGloss.value = shiny.get(o) ?? 0; mGloss.uniformsNeedUpdate = true; } else before.call(this, r, s, c, g, m, ...rest);
      };
    }
  };
  function glossOf(o) {
    if (!o.visible || o.userData.hole || o.userData.person) return 0;
    const u = o.userData, m = o.material;
    if (u.pbr) return Math.max(u.pbr.wet * 0.9, u.pbr.clearcoat > 0.7 ? 0.55 : 0, u.pbr.roughness < 0.2 ? 0.6 : 0);
    if (u.surfaces?.length) { const s = Math.max(...u.surfaces.map((x) => x.gloss)); return s > 0.7 ? (s - 0.7) * 2.6 : 0; }
    return m?.userData.aq === 1 ? 0.45 : 0;                           // vehicles
  }

  let any = false;
  function markShiny() {
    if (app.floor) setGloss(app.floor, app.floor.visible && !app.blueprint?.on ? (app.wetFloor ? 0.85 : 0.2) : 0);
    any = !!app.floor?.visible && !app.blueprint?.on;
    for (const o of world.children) { const k = glossOf(o); setGloss(o, k); any ||= k > 0; }
    for (const [o, k] of app.mirrorThings?.() ?? []) { setGloss(o, k); any = true; }      // gold, steel and lacquer on electronics
    for (const o of app.wetThings ?? []) { setGloss(o, 0.9); any = true; }        // puddles of a scape (real-scapes.js)
  }
  function drawGloss() {
    renderer.setRenderTarget(gloss);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    if (!any) return;
    const keep = [camera.layers.mask, scene.overrideMaterial, scene.background, scene.fog, renderer.shadowMap.autoUpdate];
    camera.layers.set(GLOSS_LAYER);
    scene.overrideMaterial = mGloss; scene.background = null; scene.fog = null; renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, camera);
    [camera.layers.mask, scene.overrideMaterial, scene.background, scene.fog, renderer.shadowMap.autoUpdate] = keep;
  }

  const sunAt = V3(), look = V3(), clear = new THREE.Color();
  const pass = {
    enabled: true, needsSwap: true, clear: false, renderToScreen: false,
    setSize(w, h) {
      const a = Math.max(1, Math.ceil(w / 2)), b = Math.max(1, Math.ceil(h / 2));
      crevice.setSize(a, b); gloss.setSize(a, b);
      uHalf.value.set(1 / a, 1 / b);
      mGloss.uniforms.uSize.value.set(a, b);
      mAperture.uniforms.uAspect.value = w / h;
    },
    render(r, write, read) {
      const full = (graphics.level ?? 3) >= 3;
      tDepth.value = read.depthTexture;
      uProj.value.copy(camera.projectionMatrix);
      uInv.value.copy(camera.projectionMatrixInverse);
      mCrevice.uniforms.uOn.value = full ? 1 : 0;
      quad(r, mCrevice, crevice);
      const alpha = r.getClearAlpha();
      r.getClearColor(clear);
      const auto = r.autoClear;
      r.autoClear = false;
      if (full) { markShiny(); drawGloss(); }
      r.autoClear = auto;
      r.setClearColor(clear, alpha);
      const u = mFinish.uniforms;
      u.tColor.value = read.texture;
      u.uAO.value = full ? 0.9 : 0;
      u.uSSR.value = full ? 1 : 0;
      u.uNear.value = camera.near;
      // the sun on screen: only when it is in front of the camera
      sunAt.copy(app.sunDir ?? look.copy(sun.position).sub(sun.target.position)).normalize();
      const facing = sunAt.dot(camera.getWorldDirection(look));
      sunAt.multiplyScalar(200).add(camera.position).project(camera);
      const near = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(sunAt.x), Math.abs(sunAt.y)), 1, 2.2);
      u.uSun.value.set(sunAt.x / 2 + 0.5, sunAt.y / 2 + 0.5, facing > 0 && !app.blueprint?.on ? 0.42 * near * facing : 0, camera.aspect);
      u.uSunColor.value.copy(sun.color);
      quad(r, mFinish, write);
    },
    dispose() { crevice.dispose(); gloss.dispose(); },
  };
  const aperture = {
    enabled: false, needsSwap: true, clear: false, renderToScreen: false, setSize() {},
    render(r, write, read) { mAperture.uniforms.tColor.value = read.texture; quad(r, mAperture, write); },
    dispose() {},
  };

  composer.insertPass(pass, 1);                        // straight after the scene itself
  const engine = { on: true, why: '', pass, aperture };
  let placed = false, tested = false;
  const draw = composer.render.bind(composer);
  composer.render = (...args) => {
    if (!engine.on) { draw(...args); return; }
    const ao = graphics.passes?.ao, lens = composer.passes.find((p) => p !== aperture && p.uniforms?.maxblur && p.uniforms?.aperture);
    if (!placed && lens) { composer.insertPass(aperture, composer.passes.indexOf(lens)); placed = true; }
    const was = [ao?.enabled, lens?.enabled];
    if (ao) ao.enabled = false;                        // this engine's crevice shade and lens take over from the older passes
    aperture.enabled = placed && !!lens?.enabled;
    if (aperture.enabled) {
      const far = Math.max(0.3, lens.uniforms.focus.value), open = lens.uniforms.aperture.value * 12 / far / camera.aspect;
      mAperture.uniforms.uFocus.value = far;
      mAperture.uniforms.uOpen.value = open;
      mAperture.uniforms.uMax.value = Math.min(lens.uniforms.maxblur.value, open * 1.6);
      lens.enabled = false;
    }
    const onError = renderer.debug.onShaderError;
    let broken = false;
    if (!tested) renderer.debug.onShaderError = (gl, program, vs, fs) => { broken = true; console.warn(LOG, gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program)); };
    try { draw(...args); } catch (error) { broken = true; console.warn(LOG, error); }
    if (!tested) { renderer.debug.onShaderError = onError; tested = true; }
    if (ao) ao.enabled = was[0];
    if (lens) lens.enabled = was[1];
    if (broken) { engine.on = pass.enabled = aperture.enabled = false; engine.why = 'a shader did not compile here'; off(engine.why); draw(...args); }
  };
  return engine;
}

/* ============================================================== physics */

function initPhysics(app) {
  const { world, scene } = app;
  let sizes = null, worker = null, core = null, pool = [], latest = null, commands = [], owed = 0;
  const begin = (s) => { sizes = s; const n = s.springs + s.bodies + s.drops; pool = [new Float32Array(n), new Float32Array(n)]; };
  const onPage = async () => {                          // no worker allowed: the same solver, on this thread
    worker = null;
    await import('./physics-worker.js');
    core = self.TechSparxPhysicsCore.create();
    begin(core.sizes);
  };
  try {
    worker = new Worker('./physics-worker.js');
    worker.onmessage = ({ data }) => { if (data.ready) begin(data.ready); else { if (latest) pool.push(latest); latest = data.out; } };
    worker.onerror = (e) => { console.warn(LOG, 'physics thread failed, solving on the page', e.message); onPage(); };
  } catch { onPage(); }

  const springs = new Map(), bodies = new Map(), freeSprings = Array.from({ length: 64 }, (_, i) => i), freeBodies = Array.from({ length: 32 }, (_, i) => i);
  const api = {
    get threaded() { return !!worker && !!sizes; },
    get ready() { return !!sizes; },
    // A spring that starts at x and settles to nothing. read() gives where it is now, or null once settled.
    spring(x, omega = 34) {
      if (!sizes || !freeSprings.length) return null;
      const i = freeSprings.pop(), s = { age: 0 };
      commands.push({ t: 'spring', i, v: [x, 0, omega, 1] });
      springs.set(i, s);
      return {
        read: () => (latest?.[i * sizes.S + 3] ? latest[i * sizes.S] : x),
        done: () => s.age > 0.45,
        free() { if (!springs.delete(i)) return; commands.push({ t: 'spring', i, v: [0, 0, 1, 0] }); freeSprings.unshift(i); },
      };
    },
    // Knock a loose thing: it flies, bounces, slides along walls and comes to rest.
    kick(obj, vx, vy, vz, statics) {
      if (!sizes || bodies.has(obj) || !freeBodies.length) return false;
      const box = app.worldBox(obj), size = box.getSize(V3()), c = box.getCenter(V3()), i = freeBodies.pop();
      const yaw = Math.random() * 2 - 1;
      commands.push({ t: 'statics', v: statics }, { t: 'body', i, v: [c.x, c.y, c.z, vx, vy, vz, 0, yaw * 4, size.x / 2, size.y / 2, size.z / 2, 1, 0] });
      bodies.set(obj, { i, off: obj.position.clone().sub(c), turn: obj.quaternion.clone(), age: 0 });
      return true;
    },
    moving: (obj) => bodies.has(obj),
  };

  const turn = new THREE.Quaternion(), up = V3(0, 1, 0);
  function moveBodies(dt) {
    for (const [obj, b] of bodies) {
      b.age += dt;
      const release = () => { bodies.delete(obj); freeBodies.unshift(b.i); commands.push({ t: 'body', i: b.i, v: new Array(sizes.B).fill(0) }); };
      if (obj.parent !== world) { release(); continue; }
      const k = sizes.springs + b.i * sizes.B, s = latest[k + 11];
      if (!s) { if (b.age > 1) release(); continue; }     // the thread has not seen it yet
      turn.setFromAxisAngle(up, latest[k + 6]);
      obj.position.set(latest[k], latest[k + 1], latest[k + 2]).add(b.off.clone().applyQuaternion(turn));
      app.setRotation(obj, turn.clone().multiply(b.turn));
      obj.updateMatrixWorld();
      if (s === 2 || b.age > 6) { release(); app.revision++; }
    }
  }

  /* ----- water droplets: on anything wet, and on window glass when it rains ----- */
  const N = 320, DROP = 12;
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshPhysicalMaterial({
    color: 0xeaf4ff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 1.55, depthWrite: false,
  }), N);
  beads.count = 0;
  beads.frustumCulled = false;
  beads.raycast = () => {};
  scene.add(beads);
  app.overlays?.push(beads);
  app.hiddenInPictures?.push(() => [beads]);
  const facing = Array.from({ length: N }, () => V3(0, 0, 1)), alive = new Float32Array(N);
  const a = V3(), b = V3(), c = V3(), n = V3(), pt = V3(), down = V3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = V3(), Z = V3(0, 0, 1);
  let wetList = [], wetTick = 0, next = 0;
  function addDrop(i, o) {
    const g = o.geometry, p = g.attributes.position, tris = (g.index?.count ?? p.count) / 3 | 0;
    for (let tries = 0; tries < 6; tries++) {
      const t = Math.floor(Math.random() * tris) * 3, id = (k) => (g.index ? g.index.getX(t + k) : t + k);
      a.fromBufferAttribute(p, id(0)).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(p, id(1)).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(p, id(2)).applyMatrix4(o.matrixWorld);
      n.copy(b).sub(a).cross(pt.copy(c).sub(a));
      if (n.lengthSq() < 1e-9) continue;
      n.normalize();
      if (Math.abs(n.y) > 0.92) continue;                                       // on a flat top it would only puddle
      let u = Math.random(), v = Math.random();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      pt.copy(a).addScaledVector(b.sub(a), u).addScaledVector(c.sub(a), v);
      down.set(0, -1, 0).addScaledVector(n, n.y).normalize();
      const flat = o.userData.living?.role === 'glass';
      const reach = flat ? Math.max(0.05, pt.y - app.worldBox(o).min.y - 0.02) : 0.12;
      facing[i].copy(n);
      commands.push({ t: 'drop', i, v: [pt.x, pt.y, pt.z, down.x, down.y, down.z, 0, 0.12 + Math.random() * 0.55, 0, reach, 1, Math.random()] });
      return;
    }
  }
  function droplets() {
    if (wetTick++ % 20 === 0) {
      const rain = !!app.rainOnGlass;
      wetList = world.children.filter((o) => o.visible && ((o.userData.pbr?.wet ?? 0) > 0.05 || (rain && o.userData.living?.role === 'glass')));
    }
    const at = sizes.springs + sizes.bodies;
    let shown = 0;
    for (let i = 0; i < N; i++) {
      const k = at + i * DROP;
      alive[i] = latest[k + 10];
      if (!alive[i]) continue;
      const r = 0.011 * Math.cbrt(latest[k + 7]), long = 1 + Math.min(1.6, latest[k + 6] * 9);
      q.setFromUnitVectors(Z, facing[i]);
      m4.compose(pt.set(latest[k], latest[k + 1], latest[k + 2]), q, s3.set(r, r * long, r * 0.55));
      beads.setMatrixAt(shown++, m4);
    }
    beads.count = wetList.length || shown ? shown : 0;
    beads.visible = shown > 0;
    if (shown) beads.instanceMatrix.needsUpdate = true;
    if (!wetList.length) { if (shown) for (let i = 0; i < N; i++) if (alive[i]) commands.push({ t: 'drop', i, v: new Array(DROP).fill(0) }); return; }
    for (let made = 0, tries = 0; made < 4 && tries < N; tries++) { next = (next + 1) % N; if (!alive[next]) { addDrop(next, wetList[Math.floor(Math.random() * wetList.length)]); made++; } }
  }

  app.frameHooks.push((dt) => {
    if (!sizes) return;
    if (latest) {
      for (const s of springs.values()) s.age += dt;
      moveBodies(dt);
      droplets();
    }
    owed += dt;
    if (core) {
      for (const cmd of commands) core.command(cmd);
      latest ??= pool.pop();
      core.step(owed, latest);
    } else {
      if (!pool.length) return;                                                 // still solving: this frame's time is carried over
      const out = pool.pop();
      worker.postMessage({ dt: owed, commands, out }, [out.buffer]);
    }
    commands = [];
    owed = 0;
  });
  app.commands ??= [];
  app.commands.push(
    { name: 'Rain on window glass on/off', run: () => { app.rainOnGlass = !app.rainOnGlass; app.toast(`Rain on glass ${app.rainOnGlass ? 'on' : 'off'}`); } },
    { name: 'Wet, mirror-like floor on/off', run: () => { app.wetFloor = !app.wetFloor; wet(); app.toast(`Wet floor ${app.wetFloor ? 'on' : 'off'}`); } },
  );
  function wet() { if (app.floor && !app.blueprint?.on) { app.floor.material.roughness = app.wetFloor ? 0.24 : 0.86; } }
  return api;
}

function init(app) {
  app.peak = initPasses(app);
  app.physics = initPhysics(app);
}

window.TechSparxEngine = { init, light, ENV_INTENSITY: 1.55 };
