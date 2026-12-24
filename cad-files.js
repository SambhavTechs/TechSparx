// 3D files in and out for the Part Workshop.
//   In    STEP, STL, 3MF and OBJ parts (each one separate and editable), and GLB models
//   Out   3MF for printers and CAD programs, with every part separate and coloured
// Printing files stand up along Z and are in millimetres; TechSparx stands up along Y at 10 mm a square.
// Readers are fetched only when a file of their kind is opened. Files never leave this computer.

import * as THREE from 'three';

const MM = 10, ACCEPT = '.step,.stp,.stl,.3mf,.obj,.glb,.gltf', MOST = 1500000;
const STAND = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1).premultiply(new THREE.Matrix4().makeScale(1 / MM, 1 / MM, 1 / MM));

let step = null;
function stepReader() {                                    // OpenCascade, compiled for the browser
  step ??= new Promise((done, fail) => {
    const base = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/', s = document.createElement('script');
    s.src = `${base}occt-import-js.js`;
    s.onload = () => window.occtimportjs({ locateFile: () => `${base}occt-import-js.wasm` }).then(done, fail);
    s.onerror = () => fail(new Error('The STEP reader could not be downloaded. Check the internet connection and try again.'));
    document.head.append(s);
  }).catch((e) => { step = null; throw e; });
  return step;
}

const fromIndex = (positions, index) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); if (index) g.setIndex([...index]); return g; };
function fromScene(root, matrix) {
  const out = [];
  root.updateMatrixWorld(true);
  root.traverse((m) => {
    if (!m.isMesh) return;
    const g = fromIndex(Array.from({ length: m.geometry.attributes.position.count * 3 }, (_, i) => m.geometry.attributes.position.getComponent(Math.floor(i / 3), i % 3)), m.geometry.index?.array), mat = [m.material].flat()[0];
    out.push({ name: m.name || m.parent?.name || '', color: mat?.color && mat.color.getHex() !== 0xffffff ? `#${mat.color.getHexString()}` : null, geometry: g.applyMatrix4(m.matrixWorld).applyMatrix4(matrix) });
  });
  return out;
}

async function read(file) {
  const kind = file.name.toLowerCase().split('.').pop(), data = await file.arrayBuffer();
  if (kind === 'step' || kind === 'stp') {
    const r = (await stepReader()).ReadStepFile(new Uint8Array(data), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0008, angularDeflection: 0.35 });
    if (!r.success || !r.meshes.length) throw new Error(`${file.name} has no solid parts that can be read.`);
    return r.meshes.map((m) => ({ name: m.name, color: m.color ? `#${new THREE.Color().setRGB(...m.color, THREE.SRGBColorSpace).getHexString()}` : null, geometry: fromIndex(m.attributes.position.array, m.index.array).applyMatrix4(STAND) }));
  }
  if (kind === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    return [{ name: '', color: null, geometry: new STLLoader().parse(data).applyMatrix4(STAND) }];
  }
  if (kind === '3mf') {
    const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
    return fromScene(new ThreeMFLoader().parse(data), STAND);
  }
  if (kind === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const root = new OBJLoader().parse(new TextDecoder().decode(data)), size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    return fromScene(root, Math.max(...size.toArray()) > 45 ? new THREE.Matrix4().makeScale(1 / MM, 1 / MM, 1 / MM) : new THREE.Matrix4());
  }
  throw new Error(`${file.name} is not a kind of 3D file TechSparx can open.`);
}

const PALETTE = ['#e8762c', '#1f7a80', '#d9d5ca', '#2f4a55', '#c9a24a', '#8a5a78'];

export function initCadFiles(app, { addPart, settleGroup, showAll, busy, newId, fromGeometry, step: makeStep }) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  document.body.append(input);
  input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; open(list); });

  async function open(files) {
    if (!files.length || app.isBusy()) return;
    for (const file of files) {
      const title = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
      if (/\.(glb|gltf)$/i.test(file.name)) {
        const url = URL.createObjectURL(file);
        try { await app.addModelFromUrl(url, title); } finally { URL.revokeObjectURL(url); }
        continue;
      }
      await busy(`Opening ${title}`, async () => {
        const parts = await read(file), total = parts.reduce((n, p) => n + (p.geometry.index?.count ?? p.geometry.attributes.position.count) / 3, 0);
        if (total > MOST) throw new Error(`${file.name} has ${Math.round(total / 1000)} thousand triangles, more than this can open.`);
        if (parts.length > 200) throw new Error(`${file.name} has ${parts.length} parts, more than this can open.`);
        const whole = new THREE.Box3();
        parts.forEach((p) => { p.geometry.computeBoundingBox(); whole.union(p.geometry.boundingBox); });
        const longest = Math.max(...whole.getSize(new THREE.Vector3()).toArray()), k = longest > 24 ? 14 / longest : longest < 0.2 ? 4 / longest : 1;
        const link = parts.length > 1 ? newId() : undefined, made = [], plain = [];
        const ready = [];
        for (const [i, p] of parts.entries()) {
          const g = p.geometry.scale(k, k, k), known = /^(solid|body|part|mesh|object|shape)?[\s_\d]*$/i.test(p.name) ? '' : p.name, color = p.color ?? PALETTE[i % PALETTE.length], name = (known || (parts.length > 1 ? `${title} ${i + 1}` : title)).slice(0, 40);
          let mesh = null;
          try { mesh = await fromGeometry(g); } catch { /* open surfaces still come in, just not as editable parts */ }
          ready.push({ g, color, name, mesh });
        }
        app.pushUndo();
        for (const { g, color, name, mesh } of ready) {
          if (mesh) { made.push(await addPart({ name, at: [0, 0, 0], cad: { v: 1, color, feats: [makeStep(name, 'mesh', 'add', { mesh })] } }, link ? { link } : {})); continue; }
          const flat = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), colors = new Float32Array(flat.attributes.position.count * 3);
          for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
          flat.computeVertexNormals(); flat.setAttribute('color', new THREE.BufferAttribute(colors, 3)); flat.deleteAttribute('uv');
          flat.computeBoundingBox();
          const mid = flat.boundingBox.getCenter(new THREE.Vector3());
          flat.translate(-mid.x, -mid.y, -mid.z); flat.computeBoundingBox(); flat.computeBoundingSphere();
          const o = app.addObject(flat, name, { free: true, ...(link ? { link } : {}) });
          o.position.copy(mid); o.updateMatrixWorld(); made.push(o); plain.push(o);
        }
        showAll(settleGroup(made));
        app.select(made[0]);
        app.toast(`Opened ${title}: ${made.length} part${made.length > 1 ? 's' : ''}${k !== 1 ? ', scaled to fit the floor' : ''}${plain.length ? `. ${plain.length} ha${plain.length > 1 ? 've' : 's'} gaps, so ${plain.length > 1 ? 'they' : 'it'} can be moved but not edited as a solid` : '. Press Edit Part to change one'}.`);
      });
    }
  }

  // drop a file anywhere on the 3D view
  const view = app.$('#viewport');
  view.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  view.addEventListener('drop', (e) => { const list = [...(e.dataTransfer?.files ?? [])].filter((f) => new RegExp(`(${ACCEPT.replaceAll('.', '\\.').replaceAll(',', '|')})$`, 'i').test(f.name)); if (list.length) { e.preventDefault(); open(list); } });
  return { choose: () => input.click(), open };
}

/* ==================================================================== 3MF */

const esc = (t) => String(t).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u001f]/g, ' ');

// meshes: [{ name, geometry (already in millimetres, Z up), color: '#rrggbb' }]
export async function threeMF(meshes) {
  const { zipSync, strToU8 } = await import('three/addons/libs/fflate.module.js');
  const colors = [...new Set(meshes.map((m) => m.color.toUpperCase()))], objects = [], items = [];
  meshes.forEach(({ name, geometry, color }, i) => {
    const pos = geometry.attributes.position, idx = geometry.index, n = idx ? idx.count : pos.count, key = new Map(), v = [], t = [];
    for (let k = 0; k < n; k += 3) {
      const tri = [0, 1, 2].map((q) => { const at = idx ? idx.getX(k + q) : k + q, p = [pos.getX(at), pos.getY(at), pos.getZ(at)].map((x) => +x.toFixed(4)), id = p.map((x) => Math.round(x * 500)).join(); if (!key.has(id)) { key.set(id, key.size); v.push(`<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`); } return key.get(id); });
      if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) t.push(`<triangle v1="${tri[0]}" v2="${tri[1]}" v3="${tri[2]}"/>`);
    }
    if (!t.length) return;
    objects.push(`<object id="${i + 2}" type="model" name="${esc(name)}" pid="1" pindex="${colors.indexOf(color.toUpperCase())}"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`);
    items.push(`<item objectid="${i + 2}"/>`);
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${colors.map((c) => `<base name="${c}" displaycolor="${c}FF"/>`).join('')}</basematerials>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  });
}
