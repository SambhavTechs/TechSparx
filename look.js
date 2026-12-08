// How TechSparx looks: a glossy studio finish with real reflections, and the
// flat light Blueprint view for planning and wiring.

import * as THREE from 'three';
import { PARTS } from './machine.js';
import { prettyOhms } from './electronics.js';

// Surface finishes: how shiny and how metallic each kind of thing is.
// `micro` is the fine surface grain: [tiles per unit, bump strength, roughness wobble].
export const FINISH = {
  plastic: { metalness: 0.06, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.12, micro: [9, 0.045, 0.14] },
  metal: { metalness: 0.9, roughness: 0.34, clearcoat: 0.1, clearcoatRoughness: 0.2, micro: [16, 0.08, 0.2] },
  gloss: { metalness: 0.03, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, micro: [7, 0.02, 0.06] },
  soft: { metalness: 0, roughness: 0.7, clearcoat: 0.05, clearcoatRoughness: 0.5, micro: [20, 0.14, 0.24] },
  paint: { metalness: 0.08, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.18, micro: [12, 0.05, 0.16] },
};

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

export function giveFinish(obj) {
  const name = finishName(obj);
  obj.userData.finish = name;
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
  const part = obj.userData.part;
  if (part) {
    if (PARTS[part.kind]?.group === 'electronics') return 'gloss';
    // Grey and dull-colored parts are bare metal; brightly colored ones are painted.
    // A strong color on a mirror-like metal just reflects the gray studio and looks washed out.
    return vivid(part.color, obj.geometry) ? 'paint' : 'metal';
  }
  if (obj.userData.person) return 'soft';
  return 'plastic';
}


const FLOOR_COLOR = 0x2f3a52;

export function initLook(app) {
  const { $, scene, camera, controls, renderer, world } = app;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = studioScene();
  scene.environment = pmrem.fromScene(studio, 0.035).texture;
  scene.environmentIntensity = 0.85;
  studio.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  pmrem.dispose();

  /* ------------------------------------------------------- blueprint */

  const paper = new THREE.GridHelper(app.FLOOR_SIZE, app.FLOOR_SIZE, 0x2a62c4, 0x9dbbe8);
  paper.position.y = -0.004;
  paper.visible = false;
  scene.add(paper);

  const ink = new THREE.LineBasicMaterial({ color: 0x1d4f9f, transparent: true, opacity: 0.9 });
  const inkGroup = new THREE.Group();
  inkGroup.visible = false;
  scene.add(inkGroup);
  const edgeCache = new WeakMap();
  const lines = new Map();                  // object -> its outline

  app.hiddenInPictures.push(() => [inkGroup, paper]);

  const labels = new Map();
  const labelText = (obj) => {
    const part = obj.userData.part;
    if (!part) return '';
    const v = { ...PARTS[part.kind]?.settings.reduce((o, s) => ({ ...o, [s.key]: s.value }), {}), ...part.values };
    switch (part.kind) {
      case 'resistor': return prettyOhms(v.ohms);
      case 'battery': return `${v.volts} V`;
      case 'pot': return `${v.ohms / 1000} kΩ pot`;
      case 'switch': return v.on ? 'switch: closed' : 'switch: open';
      default: return PARTS[part.kind]?.group === 'electronics' ? PARTS[part.kind].name : '';
    }
  };

  let on = false;
  let saved = null;

  function outline(obj) {
    let line = lines.get(obj);
    if (line?.userData.source !== obj.geometry) {
      if (line) inkGroup.remove(line);
      if (!edgeCache.has(obj.geometry)) edgeCache.set(obj.geometry, new THREE.EdgesGeometry(obj.geometry, 32));
      line = new THREE.LineSegments(edgeCache.get(obj.geometry), ink);
      line.matrixAutoUpdate = false;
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
    paper.visible = inkGroup.visible = on;
    grid.visible = !on;
    floor.material.color.set(on ? 0xeef3fb : FLOOR_COLOR);
    floor.material.roughness = on ? 1 : 0.86;
    sun.castShadow = !on;
    scene.environmentIntensity = on ? 1.1 : 0.85;
    app.rim.visible = !on;
    app.graphics?.refresh();             // no glow on white paper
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
      app.toast('Blueprint view: a flat plan. Drag with the right mouse button to slide the page, scroll to zoom.');
    } else {
      camera.fov = saved.fov;
      controls.enableRotate = saved.rotate;
      controls.maxDistance = saved.maxDistance;
      controls.minDistance = saved.minDistance;
      controls.maxPolarAngle = saved.polar;
      controls.target.copy(saved.target);
      camera.position.copy(saved.position);
      camera.updateProjectionMatrix();
      for (const label of labels.values()) label.remove();
      labels.clear();
    }
    controls.update();
  }

  $('#blueprintBtn').addEventListener('click', () => set(!on));
  app.closers.push(() => {});

  const stage = $('#stage');
  app.frameHooks.push(() => {
    if (!on) return;
    const alive = new Set(world.children);
    for (const [obj, line] of lines) if (!alive.has(obj)) { inkGroup.remove(line); lines.delete(obj); }
    const rect = renderer.domElement.getBoundingClientRect();
    const frame = stage.getBoundingClientRect();
    const v = new THREE.Vector3();
    for (const obj of world.children) {
      const line = outline(obj);
      obj.updateMatrixWorld();
      line.matrix.copy(obj.matrixWorld);
      line.matrixWorldNeedsUpdate = true;
      line.visible = obj.visible && !obj.userData.hole;
      const text = labelText(obj);
      let label = labels.get(obj);
      if (!text) { label?.remove(); labels.delete(obj); continue; }
      if (!label) {
        label = Object.assign(document.createElement('span'), { className: 'plan-label' });
        stage.append(label);
        labels.set(obj, label);
      }
      if (label.textContent !== text) label.textContent = text;
      const box = app.worldBox(obj);
      v.set((box.min.x + box.max.x) / 2, box.max.y, box.max.z).project(camera);
      label.style.left = `${rect.left - frame.left + (v.x + 1) / 2 * rect.width}px`;
      label.style.top = `${rect.top - frame.top + (1 - v.y) / 2 * rect.height + 6}px`;
    }
    for (const [obj, label] of labels) if (!alive.has(obj)) { label.remove(); labels.delete(obj); }
  });

  app.blueprint = { get on() { return on; }, set };
}
