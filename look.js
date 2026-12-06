// How TechSparx looks: a glossy studio finish with real reflections, and the
// flat light Blueprint view for planning and wiring.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PARTS } from './machine.js';
import { prettyOhms } from './electronics.js';

// Surface finishes: how shiny and how metallic each kind of thing is.
export const FINISH = {
  plastic: { metalness: 0.08, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.14 },
  metal: { metalness: 0.85, roughness: 0.24, clearcoat: 0.25, clearcoatRoughness: 0.18 },
  gloss: { metalness: 0.04, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06 },
  soft: { metalness: 0, roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.4 },
};

export function finishName(obj) {
  const part = obj.userData.part;
  if (part) return PARTS[part.kind]?.group === 'electronics' ? 'gloss' : 'metal';
  if (obj.userData.person) return 'soft';
  return 'plastic';
}

export function giveFinish(obj) {
  const name = finishName(obj);
  if (obj.userData.finish === name) return;
  obj.userData.finish = name;
  Object.assign(obj.material, FINISH[name]);
}

export function initLook(app) {
  const { $, scene, camera, controls, renderer, world } = app;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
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
    floor.material.color.set(on ? 0xf4f8ff : 0x33405c);
    floor.material.roughness = on ? 1 : 1;
    sun.castShadow = !on;
    scene.environmentIntensity = on ? 1.1 : 0.75;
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
