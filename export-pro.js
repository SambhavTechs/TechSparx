// The Export Studio: one window for every way out of TechSparx.
//   STL (3D printing, with a size and gap check), GLB (with real materials), OBJ + MTL,
//   USDZ (phone AR), a 4K see-through PNG, and a 360° turntable video (.webm).
// Backups: a snapshot of the scene is kept in this browser every minute (the last 5 for
// each account on this computer), so a crash or a closed tab never loses the build.

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import { packWorld, unpackWorld } from './accounts.js';

const PRINTER_BED_MM = 220;                 // a common 3D printer's build plate
const KEEP = 5;                             // backups kept for each account
const BACKUP_EVERY_MS = 60 * 1000;
const FILE = 'my-creation';

const el = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', textContent: text ?? '' });

/* -------------------------------------------------------------- shapes */

// The solid shapes as world-space meshes, with their own materials. Holes stay out.
function worldMeshes(app, matrix = new THREE.Matrix4()) {
  const out = [];
  for (const obj of app.world.children) {
    if (obj.userData.hole || obj.userData.ownWorld || !obj.geometry) continue;
    obj.updateMatrixWorld();
    const take = (mesh) => {
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(matrix);
      out.push({ name: obj.userData.name || 'Shape', geometry: g, material: mesh.material, opacity: obj.userData.opacity ?? 1 });
    };
    take(obj);
    for (const child of obj.children) if (child.isMesh) take(child);      // the glass in a window
    obj.traverse((c) => { if (c.isMesh && c.userData.isArchDressing) take(c); });   // and the architectural dressing
  }
  return out;
}
const freeAll = (list) => list.forEach((m) => m.geometry.dispose());

// The colour a shape mostly is: its painted colours averaged by triangle area.
function averageColor(geometry, material) {
  const color = new THREE.Color(1, 1, 1);
  const c = geometry.attributes.color;
  if (c) {
    const p = geometry.attributes.position, idx = geometry.index;
    const n = idx ? idx.count : p.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
    let r = 0, g = 0, bl = 0, total = 0;
    for (let i = 0; i < n; i += 3) {
      const v = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k));
      a.fromBufferAttribute(p, v[0]); b.fromBufferAttribute(p, v[1]); d.fromBufferAttribute(p, v[2]);
      const area = b.sub(a).cross(d.sub(a)).length() / 2 + 1e-9;
      for (const k of v) { r += c.getX(k) * area / 3; g += c.getY(k) * area / 3; bl += c.getZ(k) * area / 3; }
      total += area;
    }
    if (total > 0) color.setRGB(r / total, g / total, bl / total);
  }
  if (material?.color) color.multiply(material.color);
  return color;
}

// A copy of a shape's material that exporters can read: plain textures only.
function exportable(material) {
  const m = material?.isMeshStandardMaterial ? material.clone() : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'transmissionMap', 'thicknessMap', 'alphaMap']) {
    const image = m[key]?.image;
    const plain = image && (image instanceof HTMLCanvasElement || image instanceof HTMLImageElement || image instanceof ImageBitmap || (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas));
    if (m[key] && !plain) m[key] = null;
  }
  m.onBeforeCompile = () => {};
  return m;
}

/* ------------------------------------------------------- printing check */

// Edges used by only one triangle are where a solid is open. Joins made by grouping leave
// split edges (one long edge facing two short ones in a line); those are not real gaps.
function gapsIn(geometry) {
  const p = geometry.attributes.position, idx = geometry.index;
  const n = idx ? idx.count : p.count;
  const key = (v) => `${Math.round(p.getX(v) * 1000)},${Math.round(p.getY(v) * 1000)},${Math.round(p.getZ(v) * 1000)}`;
  const edges = new Map();
  for (let i = 0; i < n; i += 3) {
    const v = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k));
    for (let e = 0; e < 3; e++) {
      const [s, t] = [v[e], v[(e + 1) % 3]];
      const id = [key(s), key(t)].sort().join('|');
      const found = edges.get(id);
      if (found) found.count++; else edges.set(id, { count: 1, s, t });
    }
  }
  const open = [...edges.values()].filter((e) => e.count === 1);
  if (!open.length) return 0;
  const at = new Map();
  const point = (v) => new THREE.Vector3().fromBufferAttribute(p, v);
  for (const e of open) for (const v of [e.s, e.t]) { const k = key(v); if (!at.has(k)) at.set(k, []); at.get(k).push(e); }
  const inLine = (e, f, v) => {
    const o = point(v), a = point(e.s === v ? e.t : e.s).sub(o).normalize(), b = point(f.s === v || key(f.s) === key(v) ? f.t : f.s).sub(o).normalize();
    return a.cross(b).length() < 1e-3;
  };
  const explained = (e, v) => (at.get(key(v)) ?? []).some((f) => f !== e && inLine(e, f, v));
  return open.filter((e) => !(explained(e, e.s) && explained(e, e.t))).length;
}

function signedVolume(geometry) {
  const p = geometry.attributes.position, idx = geometry.index, n = idx ? idx.count : p.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, idx ? idx.getX(i) : i); b.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1); c.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2);
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

/* ------------------------------------------------------------------ OBJ */

function objAndMtl(meshes) {
  const obj = [`# Made with TechSparx`, `mtllib ${FILE}.mtl`];
  const mtl = [`# Made with TechSparx`];
  let base = 1;
  meshes.forEach((m, i) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const p = g.attributes.position, nrm = g.attributes.normal, col = g.attributes.color;
    const name = `${m.name.replace(/[^\w-]+/g, '_')}_${i + 1}`;
    const kd = averageColor(m.geometry, m.material);
    const rough = m.material?.roughness ?? 0.55, metal = m.material?.metalness ?? 0;
    mtl.push(`newmtl mat_${i + 1}`, `Kd ${kd.r.toFixed(4)} ${kd.g.toFixed(4)} ${kd.b.toFixed(4)}`, `Ka 0 0 0`,
      `Ks ${(0.04 + metal * 0.5).toFixed(3)} ${(0.04 + metal * 0.5).toFixed(3)} ${(0.04 + metal * 0.5).toFixed(3)}`,
      `Ns ${Math.round((1 - rough) ** 2 * 900 + 10)}`, `d ${m.opacity.toFixed(3)}`, `Pr ${rough.toFixed(3)}`, `Pm ${metal.toFixed(3)}`, `illum 2`, '');
    obj.push(`o ${name}`, `usemtl mat_${i + 1}`);
    for (let v = 0; v < p.count; v++) {
      const line = `v ${p.getX(v).toFixed(5)} ${p.getY(v).toFixed(5)} ${p.getZ(v).toFixed(5)}`;
      obj.push(col ? `${line} ${col.getX(v).toFixed(4)} ${col.getY(v).toFixed(4)} ${col.getZ(v).toFixed(4)}` : line);
    }
    if (nrm) for (let v = 0; v < nrm.count; v++) obj.push(`vn ${nrm.getX(v).toFixed(4)} ${nrm.getY(v).toFixed(4)} ${nrm.getZ(v).toFixed(4)}`);
    for (let v = 0; v < p.count; v += 3) {
      const [a, b, c] = [base + v, base + v + 1, base + v + 2];
      obj.push(nrm ? `f ${a}//${a} ${b}//${b} ${c}//${c}` : `f ${a} ${b} ${c}`);
    }
    base += p.count;
    if (g !== m.geometry) g.dispose();
  });
  return { obj: obj.join('\n'), mtl: mtl.join('\n') };
}

/* ------------------------------------------------------------- backups */

const DB_NAME = 'techsparx-backups', STORE = 'snapshots';
let opened = null;
function database() {
  opened ??= new Promise((ok, fail) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  return opened;
}
async function withStore(mode, job) {
  const db = await database();
  return new Promise((ok, fail) => {
    const t = db.transaction(STORE, mode);
    const request = job(t.objectStore(STORE));
    t.oncomplete = () => ok(request?.result);
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error);
  });
}

/* ----------------------------------------------------------------- init */

export function initExportPro(app) {
  const { state, world, renderer, scene, camera, controls } = app;
  const owner = () => app.cloud?.user?.()?.key ?? 'guest';
  const MM = app.mmPerUnit ?? 10;

  /* ---------------------------------------------------------- the window */

  const panel = el('div', 'overlay');
  panel.id = 'exportPanel';
  panel.hidden = true;
  const card = el('div', 'card export-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-labelledby', 'exportTitle');
  const close = el('button', 'close');
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const title = el('h2', '', 'Export Studio');
  title.id = 'exportTitle';
  const tabs = el('div', 'tabs');
  const tabExport = el('button', 'tab active', 'Export');
  const tabBackups = el('button', 'tab', 'Backups');
  [tabExport, tabBackups].forEach((t) => { t.type = 'button'; });
  tabs.append(tabExport, tabBackups);
  const formats = el('div', 'export-grid');
  const backups = el('div', 'backup-list');
  backups.hidden = true;
  const status = el('p', 'export-status');
  status.setAttribute('role', 'status');
  card.append(close, title, tabs, formats, backups, status);
  panel.append(card);
  document.body.append(panel);

  const say = (text, good = false) => { status.textContent = text; status.classList.toggle('good', good); };
  function showTab(which) {
    tabExport.classList.toggle('active', which === 'export');
    tabBackups.classList.toggle('active', which === 'backups');
    formats.hidden = which !== 'export';
    backups.hidden = which !== 'backups';
    say('');
    if (which === 'backups') drawBackups();
    else checkPrint();
  }
  tabExport.addEventListener('click', () => showTab('export'));
  tabBackups.addEventListener('click', () => showTab('backups'));

  function open(which = 'export') {
    if (recording) return;
    panel.hidden = false;
    showTab(which);
  }
  const hide = () => { if (!recording) panel.hidden = true; };
  close.addEventListener('click', hide);
  panel.addEventListener('click', (e) => { if (e.target === panel) hide(); });
  panel.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  app.closers.push(hide);

  // One card per way out.
  function formatCard(name, badge, text, action, extra) {
    const box = el('section', 'export-format');
    const head = el('div', 'export-head');
    head.append(el('b', '', name), el('small', 'export-badge', badge));
    const go = el('button', 'btn primary', action);
    go.type = 'button';
    box.append(head, el('p', 'note', text));
    if (extra) box.append(extra);
    box.append(go);
    formats.append(box);
    return go;
  }

  const needShapes = () => {
    if (world.children.some((o) => !o.userData.hole && !o.userData.ownWorld)) return false;
    say('Add a solid shape first.');
    return true;
  };
  const leftOut = () => (world.children.some((o) => o.userData.hole) ? ' Holes that are not grouped were left out.' : '');
  async function run(label, job) {
    if (needShapes()) return;
    say(`${label}...`);
    await new Promise((r) => setTimeout(r, 30));       // let the message show first
    try { await job(); } catch (error) { console.error(error); say(`That did not work: ${error.message}`); }
  }

  /* --------------------------------------------------------------- STL */

  const scaleRow = el('label', 'export-row');
  const scaleInput = Object.assign(el('input'), { type: 'number', min: '1', max: '1000', step: '1', value: '100' });
  scaleRow.append('Print size', scaleInput, el('span', '', '%'));
  const report = el('div', 'print-report');
  const stlExtra = el('div');
  stlExtra.append(scaleRow, report);
  const printMatrix = () => {
    const k = MM * Math.max(0.01, (+scaleInput.value || 100) / 100);
    return new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));   // millimetres, Z up
  };
  function checkPrint() {
    report.replaceChildren();
    if (!world.children.some((o) => !o.userData.hole)) { report.append(el('p', 'note', 'Add a solid shape to check it for printing.')); return; }
    const meshes = worldMeshes(app, printMatrix());
    const box = new THREE.Box3();
    meshes.forEach((m) => { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); });
    const size = box.getSize(new THREE.Vector3());
    const open = meshes.filter((m) => m.opacity > 0.99 && gapsIn(m.geometry) > 0).length;
    const inside = meshes.filter((m) => signedVolume(m.geometry) < 0).length;
    freeAll(meshes);
    const line = (ok, text) => { const p = el('p', ok ? 'ok' : 'warn', `${ok ? '✓' : '!'} ${text}`); report.append(p); };
    line(true, `Size: ${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} mm`);
    const biggest = Math.max(size.x, size.y), smallest = Math.min(size.x, size.y, size.z);
    line(biggest <= PRINTER_BED_MM && size.z <= PRINTER_BED_MM, biggest <= PRINTER_BED_MM && size.z <= PRINTER_BED_MM
      ? `Fits a ${PRINTER_BED_MM} mm printer` : `Bigger than a ${PRINTER_BED_MM} mm printer. Lower the print size.`);
    if (smallest < 1) line(false, 'Something is under 1 mm thick. It may not print. Raise the print size.');
    line(!open, open ? `${open} shape${open === 1 ? '' : 's'} may have gaps. Most slicers repair small ones.` : 'Every shape is closed (watertight)');
    if (inside) line(false, `${inside} shape${inside === 1 ? ' is' : 's are'} inside out. Mirror it twice, or group it, to fix.`);
    checkThin();
  }
  // walls take a moment to measure, so that line comes last
  let asked = 0;
  async function checkThin() {
    const mine = ++asked, list = app.precision?.targets(true) ?? [], k = Math.max(0.01, (+scaleInput.value || 100) / 100);
    if (!list.length) return;
    const p = el('p', '', 'Measuring the walls...'); report.append(p);
    await new Promise((r) => setTimeout(r, 60));
    try {
      const w = await app.precision.checkWalls(list, 1.2, k);
      if (mine !== asked) return;
      p.className = w.thin ? 'warn' : 'ok';
      p.textContent = w.thin ? `! ${w.thin} part${w.thin === 1 ? ' has' : 's have'} walls under 1.2 mm (thinnest ${w.min.toFixed(2)} mm). They may not print well. ` : '✓ No wall is thinner than 1.2 mm';
      if (w.thin) { const b = el('button', 'btn', 'Show Them'); b.type = 'button'; b.addEventListener('click', () => { panel.hidden = true; app.precision.set.wall = +(1.2 / k).toFixed(2); app.precision.openSlice(); }); p.append(b); }
    } catch (e) { console.warn(e); p.remove(); }
  }
  scaleInput.addEventListener('change', checkPrint);
  formatCard('STL', '3D printing', 'For 3D printers and slicers. In millimetres, standing the right way up.', 'Download STL', stlExtra)
    .addEventListener('click', () => run('Making the STL', () => {
      const meshes = worldMeshes(app, printMatrix());
      const group = new THREE.Group();
      meshes.forEach((m) => group.add(new THREE.Mesh(m.geometry)));
      app.saveFile(new STLExporter().parse(group, { binary: true }), `${FILE}.stl`, 'model/stl');
      freeAll(meshes);
      say(`Saved ${FILE}.stl.${leftOut()}`, true);
    }));

  /* --------------------------------------------------------------- 3MF */

  formatCard('3MF', 'Printing and CAD, parts kept separate', 'Every part stays its own object with its name and color. Opens in slicers and CAD programs.', 'Download 3MF')
    .addEventListener('click', () => run('Making the 3MF', async () => {
      const { threeMF } = await import('./cad-files.js');
      const meshes = worldMeshes(app, printMatrix());
      const data = await threeMF(meshes.map((m) => ({ name: m.name, geometry: m.geometry, color: `#${averageColor(m.geometry, m.material).getHexString()}` })));
      freeAll(meshes);
      app.saveFile(data, `${FILE}.3mf`, 'model/3mf');
      say(`Saved ${FILE}.3mf.${leftOut()}`, true);
    }));

  /* --------------------------------------------------------------- GLB */

  formatCard('GLB', 'Games, web, 3D apps', 'One file with every shape, its colours and its real materials: metal, glass, shine.', 'Download GLB')
    .addEventListener('click', app.exportGLB = () => run('Making the GLB', async () => {
      const meshes = worldMeshes(app, new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));     // metres
      const group = new THREE.Group();
      const materials = meshes.map((m) => exportable(m.material));
      meshes.forEach((m, i) => { const mesh = new THREE.Mesh(m.geometry, materials[i]); mesh.name = m.name; group.add(mesh); });
      try {
        const data = await new GLTFExporter().parseAsync(group, { binary: true });
        app.saveFile(data, `${FILE}.glb`, 'model/gltf-binary');
        say(`Saved ${FILE}.glb.${leftOut()}`, true);
      } finally {
        freeAll(meshes);
        materials.forEach((m) => m.dispose());
      }
    }));

  /* --------------------------------------------------------------- OBJ */

  formatCard('OBJ + MTL', 'Any 3D program', 'The oldest, most widely read format. Two files: the shapes and their colours.', 'Download OBJ + MTL')
    .addEventListener('click', () => run('Making the OBJ', () => {
      const meshes = worldMeshes(app);
      const { obj, mtl } = objAndMtl(meshes);
      freeAll(meshes);
      app.saveFile(obj, `${FILE}.obj`, 'text/plain');
      setTimeout(() => app.saveFile(mtl, `${FILE}.mtl`, 'text/plain'), 400);       // browsers allow a second file a moment later
      say(`Saved ${FILE}.obj and ${FILE}.mtl. Keep them in the same folder.${leftOut()}`, true);
    }));

  /* -------------------------------------------------------------- USDZ */

  formatCard('USDZ', 'Phone AR', 'Open it on an iPhone or iPad to place your model in the room. Each shape keeps its main colour.', 'Download USDZ')
    .addEventListener('click', () => run('Making the USDZ', async () => {
      const meshes = worldMeshes(app, new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
      const group = new THREE.Group();
      const materials = meshes.map((m) => new THREE.MeshStandardMaterial({
        color: averageColor(m.geometry, m.material), roughness: m.material?.roughness ?? 0.55, metalness: m.material?.metalness ?? 0,
        transparent: m.opacity < 0.99, opacity: m.opacity,
      }));
      meshes.forEach((m, i) => { m.geometry.deleteAttribute('color'); group.add(new THREE.Mesh(m.geometry, materials[i])); });
      try {
        const data = await new USDZExporter().parseAsync(group, { quickLookCompatible: true });
        app.saveFile(data, `${FILE}.usdz`, 'model/vnd.usdz+zip');
        say(`Saved ${FILE}.usdz.${leftOut()}`, true);
      } finally {
        freeAll(meshes);
        materials.forEach((m) => m.dispose());
      }
    }));

  /* --------------------------------------------------------- 4K picture */

  // What never belongs in a picture or a video: the grid, helpers, holes.
  // A video keeps the floor, and the scape if one is showing; a see-through picture keeps neither.
  function clearView(video) {
    const fog = scene.fog;
    const helpers = video && app.scape?.active ? [] : app.hiddenInPictures.flatMap((list) => list());
    const hidden = [...(video ? [] : [app.floor]), app.grid, ...helpers, ...world.children.filter((o) => o.userData.hole)]
      .filter((o) => o?.visible);
    hidden.forEach((o) => { o.visible = false; });
    return () => { hidden.forEach((o) => { o.visible = true; }); scene.fog = fog; };
  }

  formatCard('4K Picture', 'PNG, see-through', 'A sharp 3840 pixel wide picture of your view with no background, ready for slides and posters.', 'Save 4K PNG')
    .addEventListener('click', () => run('Rendering in 4K', async () => {
      const picked = state.selected;
      app.select(null);
      const restore = clearView(false);
      const ratio = renderer.getPixelRatio();
      const size = renderer.getSize(new THREE.Vector2());
      try {
        renderer.setPixelRatio(3840 / size.x);
        app.graphics?.resize?.();
        if (app.renderFrame) app.renderFrame(true); else renderer.render(scene, camera);
        const blob = await new Promise((ok) => renderer.domElement.toBlob(ok, 'image/png'));
        app.saveFile(blob, `${FILE}-4k.png`, 'image/png');
        say(`Saved ${FILE}-4k.png (3840 × ${Math.round(size.y * 3840 / size.x)} pixels).`, true);
      } finally {
        renderer.setPixelRatio(ratio);
        app.graphics?.resize?.();
        restore();
        if (picked) app.select(picked);
      }
    }));

  /* ---------------------------------------------------------- turntable */

  let recording = null;
  const seconds = el('select');
  seconds.setAttribute('aria-label', 'Video length');
  for (const s of [6, 10, 15]) seconds.append(Object.assign(el('option', '', `${s} seconds`), { value: String(s) }));
  seconds.value = '10';
  const turnRow = el('label', 'export-row');
  turnRow.append('Length', seconds);
  const turnButton = formatCard('360° Turntable', 'Video, .webm', 'Hides the grid and helpers, lights your model on a clean backdrop and circles it once.', 'Record video', turnRow);
  turnButton.addEventListener('click', () => (recording ? recording.stop() : run('Getting the camera ready', turntable)));

  function backdrop() {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d');
    const fill = g.createLinearGradient(0, 0, 0, 256);
    fill.addColorStop(0, '#2b3550'); fill.addColorStop(0.65, '#151b2b'); fill.addColorStop(1, '#0b0f18');
    g.fillStyle = fill;
    g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  async function turntable() {
    if (!window.MediaRecorder || !renderer.domElement.captureStream) { say('This browser cannot record video. Chrome, Edge and Firefox can.'); return; }
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) { say('This browser cannot record .webm video.'); return; }
    const length = +seconds.value * 1000;

    // Frame the whole build and remember the view to put it back after.
    const bounds = new THREE.Box3();
    world.children.filter((o) => !o.userData.hole).forEach((o) => bounds.union(app.worldBox(o)));
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.5);
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2) * 1.15;
    const saved = { position: camera.position.clone(), target: controls.target.clone(), update: controls.update, enabled: controls.enabled, auto: controls.autoRotate, background: scene.background };
    const picked = state.selected;
    app.select(null);
    const restoreView = clearView(true);
    const sky = app.scape?.active ? null : backdrop();
    if (sky) scene.background = sky;
    controls.enabled = false;
    controls.autoRotate = false;
    controls.update = () => false;            // the recording steers the camera
    app.cleanView = true;                      // no axis gizmo in the video
    const start = Math.atan2(camera.position.x - center.x, camera.position.z - center.z);
    const lift = THREE.MathUtils.clamp((camera.position.y - center.y) / Math.max(camera.position.distanceTo(center), 0.01), 0.15, 0.6);
    const aim = (t) => {
      const a = start + t * Math.PI * 2;
      const flat = distance * Math.sqrt(1 - lift * lift);
      camera.position.set(center.x + Math.sin(a) * flat, center.y + distance * lift, center.z + Math.cos(a) * flat);
      camera.lookAt(center);
    };
    aim(0);

    const stream = renderer.domElement.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16_000_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    let frame = 0, cancelled = false;
    const began = performance.now();
    const finish = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((t) => t.stop());
      controls.update = saved.update;
      app.cleanView = false;
      controls.enabled = saved.enabled;
      controls.autoRotate = saved.auto;
      camera.position.copy(saved.position);
      controls.target.copy(saved.target);
      camera.lookAt(saved.target);
      scene.background = saved.background;
      sky?.dispose();
      restoreView();
      if (picked) app.select(picked);
      recording = null;
      turnButton.textContent = 'Record video';
      card.classList.remove('busy');
    };
    recorder.onstop = () => {
      finish();
      if (cancelled || !chunks.length) { say('Recording stopped. Nothing was saved.'); return; }
      app.saveFile(new Blob(chunks, { type: 'video/webm' }), `${FILE}-360.webm`, 'video/webm');
      say(`Saved ${FILE}-360.webm.`, true);
    };
    recording = { stop: () => { cancelled = true; recorder.stop(); } };
    turnButton.textContent = 'Stop';
    card.classList.add('busy');
    recorder.start(250);
    const tick = () => {
      const t = Math.min(1, (performance.now() - began) / length);
      aim(t);
      say(`Recording... ${Math.ceil((1 - t) * length / 1000)} s left. Keep this tab in front.`);
      if (t < 1) frame = requestAnimationFrame(tick);
      else setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), 120);
    };
    frame = requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------ backups */

  let lastRevision = null, saving = false;
  async function backup() {
    if (saving || !window.indexedDB || app.isBusy() || app.revision === lastRevision) return;
    if (!world.children.length) return;
    saving = true;
    const revision = app.revision;
    try {
      const snapshot = {
        owner: owner(), at: Date.now(), name: app.cloud?.projectName?.() ?? 'Unsaved build',
        count: world.children.length, thumb: app.sceneThumbnail?.() ?? '', items: packWorld(app),
      };
      await withStore('readwrite', (s) => s.add(snapshot));
      const mine = (await withStore('readonly', (s) => s.getAll())).filter((b) => b.owner === snapshot.owner).sort((a, b) => b.at - a.at);
      if (mine.length > KEEP) await withStore('readwrite', (s) => { mine.slice(KEEP).forEach((b) => s.delete(b.id)); });
      lastRevision = revision;
    } catch (error) {
      console.warn('Backup failed', error);
    } finally {
      saving = false;
    }
  }
  setInterval(backup, BACKUP_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.hidden) backup(); });

  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h} h ago` : new Date(t).toLocaleDateString();
  };

  async function drawBackups() {
    backups.replaceChildren(el('p', 'note', 'TechSparx keeps a copy of your build every minute while you work: the last 5, on this computer only.'));
    let mine = [];
    try {
      mine = (await withStore('readonly', (s) => s.getAll())).filter((b) => b.owner === owner()).sort((a, b) => b.at - a.at);
    } catch {
      backups.append(el('p', 'warn', 'Backups are not available in this browser (a private window cannot keep them).'));
      return;
    }
    if (!mine.length) { backups.append(el('p', 'note', 'No backups yet. The first one is made a minute after you start building.')); return; }
    for (const b of mine) {
      const row = el('div', 'backup-row');
      const img = el('img');
      img.alt = '';
      if (/^data:image\//.test(b.thumb)) img.src = b.thumb;
      const info = el('div', 'backup-info');
      info.append(el('b', '', String(b.name).slice(0, 60)), el('small', '', `${ago(b.at)} · ${b.count} shape${b.count === 1 ? '' : 's'}`));
      const restore = el('button', 'btn accent', 'Restore');
      restore.type = 'button';
      restore.addEventListener('click', () => {
        if (!confirm('Replace what is on screen with this backup? Undo brings back what you have now.')) return;
        try {
          unpackWorld(app, b.items);
          app.refreshInspector();
          say(`Restored the backup from ${ago(b.at)}.`, true);
          hide();
          app.toast('Backup restored. Undo brings back what you had.');
        } catch (error) {
          say(`That backup could not be opened: ${error.message}`);
        }
      });
      row.append(img, info, restore);
      backups.append(row);
    }
  }

  /* --------------------------------------------------------------- open */

  const button = document.querySelector('#exportBtn');
  button.addEventListener('click', () => open());
  app.exportPro = { open, backup };
}
