// How TechSparx looks: a glossy studio finish with real reflections, and the
// flat neon 2D view for planning and wiring.

import * as THREE from 'three';
import { PARTS } from './machine.js';
import { neon } from './neon-circuit.js';
import { REFLECT } from './gloss-materials.js';

// Surface finishes: how shiny and how metallic each kind of thing is.
// `micro` is the fine surface grain: [tiles per unit, bump strength, roughness wobble].
export const FINISH = {
  plastic: { metalness: 0.02, roughness: 0.28, clearcoat: 0.65, clearcoatRoughness: 0.14, sheen: 0, micro: [9, 0.018, 0.06] },
  // Trees, plants, rocks and ground: these would look wrong under a clear coat.
  nature: { metalness: 0, roughness: 0.62, clearcoat: 0.1, clearcoatRoughness: 0.4, sheen: 0, micro: [9, 0.045, 0.14] },
  // Parts from the Part Workshop: like a milled and painted piece.
  satin: { metalness: 0.02, roughness: 0.32, clearcoat: 0.65, clearcoatRoughness: 0.14, sheen: 0, micro: [14, 0.01, 0.04] },
  metal: { metalness: 0.92, roughness: 0.22, clearcoat: 0.1, clearcoatRoughness: 0.14, sheen: 0, micro: [16, 0.03, 0.12] },
  gloss: { metalness: 0.03, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0, micro: [7, 0.02, 0.06] },
  paint: { metalness: 0.08, roughness: 0.26, clearcoat: 0.65, clearcoatRoughness: 0.14, sheen: 0, micro: [12, 0.018, 0.06] },
  // People: skin, hair, clothes and shoes each get their own detail in the shader;
  // the eyes get a wet clear coat, so a little clear coat has to be switched on.
  person: { metalness: 0, roughness: 0.74, clearcoat: 0.04, clearcoatRoughness: 0.5, sheen: 0.5, sheenRoughness: 0.6, micro: [9, 0.015, 0.06] },
  // Sofas, beds, pillows and rugs: woven cloth, with any wooden parts left as wood.
  textile: { metalness: 0, roughness: 0.88, clearcoat: 0.3, clearcoatRoughness: 0.35, sheen: 0.85, sheenRoughness: 0.65, micro: [9, 0.015, 0.06] },
  // Tables, chairs, shelves and cabinets: wood grain where brown.
  woodwork: { metalness: 0, roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.3, sheen: 0, micro: [9, 0.015, 0.06] },
};

const SOFT = /couch|sofa|armchair|bed|pillow|cushion|rug|mattress|blanket|curtain|towel|ottoman|beanbag/i;
const HARD = /table|chair|stool|desk|shelf|shelves|cabinet|bench|dresser|wardrobe|bookcase|drawer|cupboard|counter/i;
const NATURE = /\b(trees?|pines?|palms?|oak|birch|bush|hedge|grass|flowers?|plants?|leaf|leaves|cactus|mushrooms?|rocks?|stones?|boulders?|cliff|mountain|log|stump|ground|dirt|sand|snow|terrain|hill)\b/i;
const SHINY = new Set(['plastic', 'satin', 'metal', 'gloss', 'paint']);      // these mirror the studio more strongly
const WOODEN = ['Table', 'Chair'];    // basic shapes that are wood all through

// Tell the shader what kind of thing this is.
function giveSurface(obj, finish) {
  const u = obj.material.userData.wiggle;
  if (!u?.uSurf) return;
  let mode = 0, palette = [];
  if (finish === 'person') {
    mode = 1;
    // the live figure has its own skin and cloth (human-cast.js); this still copy is only seen when it is cut or pictured
  } else if (finish === 'textile') mode = 2;
  else if (finish === 'woodwork') mode = WOODEN.includes(obj.userData.name) ? 4 : 3;
  u.uSurf.value = mode;
  for (let i = 0; i < 8; i++) {
    if (palette[i]) u.uPalC.value[i].set(palette[i][0]); else u.uPalC.value[i].setRGB(-9, -9, -9);
    u.uPalL.value[i] = palette[i] ? palette[i][1] : -1;
  }
}

/* ------------------------------------------------- surface micro-detail */

// A small tiling texture of fine surface grain, made in code (no download).
// Red/green: the slope of tiny bumps (used to tilt the light). Blue: patchy roughness.
let micro = null;
export function microTexture() {
  if (micro) return micro;
  const size = 256;
  let seed = 9001;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Value noise that wraps around, so the texture tiles with no seams.
  const layer = (cells) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    const out = new Float32Array(size * size);
    const fade = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const gx = x / size * cells, gy = y / size * cells;
        const x0 = Math.floor(gx), y0 = Math.floor(gy);
        const tx = fade(gx - x0), ty = fade(gy - y0);
        const at = (i, j) => grid[((j % cells) * cells) + (i % cells)];
        const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
        out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
      }
    }
    return out;
  };
  const height = new Float32Array(size * size);
  [[16, 0.5], [32, 0.3], [64, 0.2]].forEach(([cells, weight]) => layer(cells).forEach((v, i) => { height[i] += v * weight; }));
  const blotch = layer(8);
  const fine = layer(128);
  const data = new Uint8Array(size * size * 4);
  const h = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (h(x + 1, y) - h(x - 1, y)) * 6;
      const dy = (h(x, y + 1) - h(x, y - 1)) * 6;
      data[i * 4] = Math.max(0, Math.min(255, 128 + dx * 127));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + dy * 127));
      data[i * 4 + 2] = Math.max(0, Math.min(255, (blotch[i] * 0.7 + fine[i] * 0.3) * 255));
      data[i * 4 + 3] = 255;
    }
  }
  micro = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  micro.wrapS = micro.wrapT = THREE.RepeatWrapping;
  micro.magFilter = THREE.LinearFilter;
  micro.minFilter = THREE.LinearMipmapLinearFilter;
  micro.generateMipmaps = true;
  micro.anisotropy = 8;
  micro.colorSpace = THREE.NoColorSpace;
  micro.needsUpdate = true;
  return micro;
}

/* ---------------------------------------------------------- studio */

// A photo studio, built in code and baked into reflections: a soft gray
// backdrop, a big warm key softbox, an overhead panel and two strip lights.
// Shiny and metal parts reflect these, like products in a studio render.
function studioScene() {
  const studio = new THREE.Scene();
  const backdrop = new THREE.SphereGeometry(50, 48, 24);
  const colors = [];
  const top = new THREE.Color(0x8a909c), middle = new THREE.Color(0x4a4f5a), bottom = new THREE.Color(0x1d2026);
  const p = backdrop.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 50;
    const c = t > 0 ? middle.clone().lerp(top, t) : middle.clone().lerp(bottom, Math.min(1, -t * 2));
    colors.push(c.r, c.g, c.b);
  }
  backdrop.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  studio.add(new THREE.Mesh(backdrop, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

  const panel = (w, h, color, strength, position, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }));
    m.position.set(...position);
    m.lookAt(...look);
    studio.add(m);
  };
  panel(16, 11, 0xfff0e0, 5.5, [14, 16, 12], [0, 0, 0]);     // warm key softbox, front right
  panel(20, 14, 0xf2f5ff, 1.15, [0, 30, 0], [0, 0, 0]);       // big overhead panel
  panel(3, 22, 0xdbe7ff, 4.5, [-22, 9, -6], [0, 4, 0]);      // cool strip, left back (rim)
  panel(3, 22, 0xfff6ec, 2.2, [20, 8, -18], [0, 4, 0]);      // warm strip, right back
  panel(30, 4, 0xffffff, 0.9, [0, -2, 28], [0, 6, 0]);       // low front bounce card
  return studio;
}

/** The new engine gives shapes their finish itself. */
let other = null; export const useFinish = (fn) => { other = fn; };
export function giveFinish(obj) {
  if (other) { other(obj); return; }
  const name = finishName(obj);
  obj.userData.finish = name;
  giveSurface(obj, name);
  // Checked on the material, so a rebuilt shape (Undo, opening, sharing) gets its finish again.
  if (obj.material.userData.finish === name) return;
  obj.material.userData.finish = name;
  const { micro: grain, ...surface } = FINISH[name];
  Object.assign(obj.material, surface);
  obj.material.userData.wiggle?.uMicroSet?.value.set(...grain);
}

function vivid(hex, geometry) {
  const c = new THREE.Color();
  if (hex) c.set(hex);
  else if (geometry?.attributes.color) c.fromBufferAttribute(geometry.attributes.color, 0);
  else return false;
  const hsl = c.getHSL({});
  return hsl.s > 0.55 && hsl.l > 0.12 && hsl.l < 0.9;
}

export function finishName(obj) {
  if (obj.userData.cad) return 'satin';
  const part = obj.userData.part;
  if (part) {
    if (PARTS[part.kind]?.group === 'electronics') return 'gloss';
    if (PARTS[part.kind]?.group === 'generators') return PARTS[part.kind].finish ?? 'plastic';
    // Grey and dull-colored parts are bare metal; brightly colored ones are painted.
    // A strong color on a mirror-like metal just reflects the gray studio and looks washed out.
    return vivid(part.color, obj.geometry) ? 'paint' : 'metal';
  }
  if (obj.userData.person) return 'person';
  const name = obj.userData.name ?? '';
  if (WOODEN.includes(name)) return 'woodwork';
  // Models from the library or the class, recognised by name (no basic shape matches these).
  if (SOFT.test(name)) return 'textile';
  if (HARD.test(name)) return 'woodwork';
  if (NATURE.test(name)) return 'nature';
  return 'plastic';
}


const FLOOR_COLOR = 0x1c1e22;

export function initLook(app) {
  const { $, scene, camera, controls, renderer, world } = app;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  scene.environmentIntensity = 0.85;
  scene.environment = window.TechSparxEngine?.light(app) ?? null;      // sky, sun and soft boxes (engine-peak-glsl.js)
  if (!scene.environment) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const studio = studioScene();
    scene.environment = pmrem.fromScene(studio, 0.035).texture;
    studio.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    pmrem.dispose();
  }

  /* ------------------------------------------------------- blueprint */

  // The flat page: a dim neon grid on black. A dark veil lies over the solid shapes, so their glowing outlines
  // carry the drawing (circuit parts get proper symbols from neon-circuit.js).
  const paper = new THREE.GridHelper(app.FLOOR_SIZE, app.FLOOR_SIZE, 0x1f9a72, 0x0f4a38);
  paper.position.y = -0.004;
  paper.visible = false;
  Object.assign(paper.material, { transparent: true, opacity: 0.36, depthWrite: false });
  paper.renderOrder = 6;
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: 0x010403, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  veil.position.y = -0.5;
  veil.renderOrder = 5;
  veil.visible = false;
  veil.raycast = () => {};
  scene.add(paper, veil);

  const inks = new Map();                   // one line material per neon color
  const inkOf = (color) => {
    if (!inks.has(color)) inks.set(color, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false }));
    return inks.get(color);
  };
  // The same color as light along every edge that curves away, so round shapes get an outline too.
  const rims = new Map();
  const rimOf = (color) => {
    if (!rims.has(color)) rims.set(color, new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec3 n, v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `uniform vec3 tint; varying vec3 n, v;
        void main() {
          float edge = 1.0 - abs(dot(normalize(n), normalize(v)));
          gl_FragColor = vec4(tint * (1.0 + smoothstep(0.75, 1.0, edge)), 0.03 + 0.97 * smoothstep(0.55, 0.92, edge));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    }));
    return rims.get(color);
  };
  const inkGroup = new THREE.Group();
  inkGroup.visible = false;
  scene.add(inkGroup);
  const edgeCache = new WeakMap();
  const lines = new Map();                  // object -> its outline

  app.hiddenInPictures.push(() => [inkGroup, paper, veil]);

  let on = false;
  let saved = null;

  function outline(obj) {
    let line = lines.get(obj);
    if (line?.userData.source !== obj.geometry) {
      if (line) inkGroup.remove(line);
      if (!edgeCache.has(obj.geometry)) edgeCache.set(obj.geometry, new THREE.EdgesGeometry(obj.geometry, 32));
      line = new THREE.LineSegments(edgeCache.get(obj.geometry), inkOf('#3ee6ff'));
      line.matrixAutoUpdate = false;
      line.renderOrder = 7;
      const rim = new THREE.Mesh(obj.geometry, rimOf('#3ee6ff'));
      rim.renderOrder = 6;
      rim.raycast = () => {};
      line.add(rim);
      line.userData.source = obj.geometry;
      inkGroup.add(line);
      lines.set(obj, line);
    }
    return line;
  }

  function set(next) {
    if (next === on) return;
    on = next;
    document.body.classList.toggle('blueprint', on);
    $('#blueprintBtn').classList.toggle('active', on);
    const { floor, grid, sun } = app;
    paper.visible = veil.visible = inkGroup.visible = on;
    grid.visible = !on;
    floor.material.color.set(on ? 0x020605 : FLOOR_COLOR);
    floor.material.roughness = on ? 1 : 0.86;
    sun.castShadow = !on;
    app.rim.visible = !on;
    app.graphics?.refresh();
    if (on) {
      saved = {
        position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov, rotate: controls.enableRotate,
        maxDistance: controls.maxDistance, minDistance: controls.minDistance, polar: controls.maxPolarAngle,
      };
      const distance = camera.position.distanceTo(controls.target);
      const flat = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(7));
      camera.fov = 14;
      controls.maxDistance = Math.max(250, flat * 2);
      controls.minDistance = 3;
      controls.maxPolarAngle = Math.PI / 2;
      controls.enableRotate = false;
      controls.target.y = 0;
      camera.position.set(controls.target.x, flat, controls.target.z + 0.001);
      camera.updateProjectionMatrix();
      app.toast('2D view: everything from above, in neon. Drag with the right mouse button to slide the page, scroll to zoom.');
    } else {
      camera.fov = saved.fov;
      controls.enableRotate = saved.rotate;
      controls.maxDistance = saved.maxDistance;
      controls.minDistance = saved.minDistance;
      controls.maxPolarAngle = saved.polar;
      controls.target.copy(saved.target);
      camera.position.copy(saved.position);
      camera.updateProjectionMatrix();
    }
    controls.update();
  }

  $('#blueprintBtn').addEventListener('click', () => set(!on));
  app.closers.push(() => {});

  // three.js only listens to a material's own reflection strength when the studio picture is set on it directly.
  // Buildings and furniture (architecture-ultra.js, world-living-studio.js) look after their own.
  app.frameHooks.push(() => {
    const strength = REFLECT * scene.environmentIntensity / 0.85;             // follows the lighting setup
    for (const obj of world.children) {
      const m = obj.material, d = m?.userData;
      if (!m?.isMeshPhysicalMaterial || d.arch || d.livingSig) continue;
      if (SHINY.has(d.finish) && m.roughness <= 0.4 && m.visible) { m.envMap = scene.environment; m.envMapIntensity = strength; d.reflects = true; }
      else if (d.reflects) { m.envMap = null; d.reflects = false; }
    }
  });

  let beat = 0;
  app.frameHooks.push(() => {
    if (!on) return;
    const alive = new Set(world.children), repaint = beat++ % 12 === 0;
    for (const [obj, line] of lines) if (!alive.has(obj)) { inkGroup.remove(line); lines.delete(obj); }
    for (const obj of world.children) {
      const line = outline(obj);
      obj.updateMatrixWorld();
      line.matrix.copy(obj.matrixWorld);
      line.matrix.elements[13] += 0.03;            // a hair above the shape, so edges on the rim are never hidden by it
      line.matrixWorldNeedsUpdate = true;
      line.visible = obj.visible && !obj.userData.hole && !app.neonCircuit?.covers(obj);
      const picked = obj === app.state.selected || app.state.extra.has(obj);
      if (!picked && !repaint && line.userData.tint !== '#ff4fa3') continue;
      const tint = picked ? '#ff4fa3' : obj.geometry.attributes.color ? neon(`#${app.colorOf(obj).getHexString()}`, '#3ee6ff') : '#3ee6ff';
      if (line.userData.tint === tint) continue;
      line.userData.tint = tint;
      line.material = inkOf(tint);
      line.children[0].material = rimOf(tint);
    }
  });

  app.blueprint = { get on() { return on; }, set };
}
