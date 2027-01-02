// The ready-made models. Newest first: Poly Haven scans with their own photographs, homes you can walk
// into, models built in code, then the older downloadable packs. An older model is left out only when a
// newer one of the very same thing is here.
import * as THREE from 'three/webgpu';
import { loadProp, propMaterial } from '../core/aaaa-surface.js';
import { bake } from '../../../asset-pipeline.js';
import { centerGeometry } from '../../../geometry.js';
import { CARS } from '../../../car-forge.js';

const SIZE = { height: 2, span: 6 }, SCAN = 'scan:';
/** id -> name, other words for it, and the one piece to use when the scan holds several. */
export const SCANS = {
  covered_car: ['Covered Car', 'vehicle parked cloth'], street_lamp_01: ['Street Lamp', 'streetlight light city'], jacaranda_tree: ['Jacaranda Tree', 'plant nature purple'],
  boulder_01: ['Boulder', 'rock stone nature'], rock_moss_set_01: ['Mossy Rock', 'stone nature', 'rock_moss_set_01_rock01'], fire_hydrant: ['Fire Hydrant', 'firehydrant city street'],
  metal_trash_can: ['Metal Trash Can', 'bin rubbish garbage city'], plastic_crate_03: ['Plastic Crate', 'box storage'], exterior_aircon_unit: ['Air Conditioner', 'aircon unit building'],
};
/* Older model -> the newer one that stands in for it. */
const REPLACED = new Set(['City & Cars/streetlight.gltf', 'City & Cars/firehydrant.gltf', 'City & Cars/car_sedan.gltf', 'City & Cars/car_hatchback.gltf', 'City & Cars/bench.gltf',
  'Furniture/armchair.gltf', 'Furniture/couch.gltf', 'Furniture/bed_double_A.gltf', 'Furniture/bed_double_B.gltf', 'Furniture/lamp_standing.gltf', 'Furniture/lamp_table.gltf', 'Nature & Crystals/boulder']);
const SAME = { sofa: 'couch', tv: 'television', house: 'home', auto: 'car', cupboard: 'cabinet', bin: 'trash', meal: 'food' };
const pretty = (file) => file.split('/').pop().replace(/(\.gltf)?\.(glb|gltf)$/i, '').replace(/_(blue|neutral)$/i, '').replace(/^building_/i, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, (c) => c.toUpperCase());
const wobble = (name) => (/cable|wire|rope|cord/i.test(name) ? 'cable' : /paper|cloth|flag|banner|curtain|rug|towel/i.test(name) ? 'sheet' : /jelly|plant|tree|bush|balloon|grass|flower|mattress|pillow|cushion|couch|sofa|armchair|ottoman|\bbed\b|beanbag/i.test(name) ? 'jelly' : null);

/** The city buildings are built by architecture-ultra.js, which was written for the older renderer's shaders. Here they get plain materials. */
let city = null;
const buildings = () => (city ??= (async () => {
  const had = [window.TechSparxShaders, window.TechSparxArchitecture], glass = () => new THREE.MeshPhysicalMaterial({ color: 0x3d5666, roughness: 0.08, metalness: 0.1 });
  window.TechSparxShaders ??= { applyHardArchitecturePBR: (m) => m, createClearGlass: glass, createParallaxInteriorGlass: glass };
  try { await import('../../../architecture-ultra.js'); return window.TechSparxArchitecture; } finally { [window.TechSparxShaders, window.TechSparxArchitecture] = had; }
})().catch((error) => { city = null; throw error; }));

export class ModelLibrary {
  constructor(engine, app) { Object.assign(this, { engine, app, packs: [], models: [], props: new Map(), credit: '', loading: null }); app.scanProp = (id) => this.prop(id); app.scanGroup = (id) => this.scan(id); }
  /** Reads the lists. Nothing is downloaded or built until a model is looked at. */
  load() { return (this.loading ??= this.read().catch((error) => { this.loading = null; throw error; })); }
  async read() {
    const [{ default: old }, coded, arch] = await Promise.all([import('../../../library.js'), import('../../../library-expanded.js'), buildings().catch((e) => { console.warn('City buildings keep their older look:', e); return null; })]);
    this.coded = coded; this.credit = old.credit;
    const packs = [{ label: 'Real Scans', base: SCAN, files: Object.keys(SCANS) }, ...(window.TechSparxLiving?.packs ?? []), ...coded.packs, ...old.packs];
    this.models = packs.flatMap((pack, i) => pack.files.filter((f) => !REPLACED.has(`${pack.label}/${f}`)).map((file) => {
      const real = pack.base === SCAN ? { name: SCANS[file][0], words: SCANS[file][1] } : arch?.libraryName(file, pack.label), name = real?.name ?? pretty(file), url = `${pack.base}${file}`;
      return { name, pack: i, url, section: `Models ${i}/${url}`, words: `${name} ${real?.words ?? ''} ${file} ${pack.label}`.toLowerCase().replace(/[_/-]+/g, ' '), shape: () => this.picture(url), add: () => this.add(url, name) };
    }));
    this.packs = packs.map((p) => p.label); return this;
  }
  find(text) { const words = text.split(/\s+/).filter(Boolean); return this.models.filter((m) => words.every((w) => m.words.includes(w) || (SAME[w] && m.words.includes(SAME[w])))); }

  prop(id) { if (!this.props.has(id)) { const p = loadProp(this.engine, id, { leafy: id === 'jacaranda_tree' }); p.catch(() => this.props.delete(id)); this.props.set(id, p); } return this.props.get(id); }
  /** A scan as it really looks. Its shapes and pictures are shared, so only `done` frees what is its own. */
  async scan(id, plain = false) {
    if (!Object.hasOwn(SCANS, id)) throw new Error('There is no scan with that name.');      // an opened project could ask for anything
    const prop = await this.prop(id), only = SCANS[id][2], group = new THREE.Group(), made = [];
    for (const [name, list] of prop.pieces) if (!only || name === only) for (const { geometry, source } of list) { const m = plain ? source : propMaterial(prop, source); if (!plain) made.push(m); group.add(new THREE.Mesh(geometry, m)); }
    return { object: group, done: () => made.forEach((m) => m.dispose()) };
  }
  /** The model as loaded or built: { object, done }. */
  async scene(url) {
    if (url.startsWith(SCAN)) return this.scan(url.slice(SCAN.length), true);
    const own = window.TechSparxLiving?.libraryScene(url) ?? (/building_[A-H](_withoutBase)?\.gltf$/.test(url) ? (await buildings()).libraryScene(url) : null); if (own) return { object: own, done: () => own.userData.dispose() };
    const free = (object) => ({ object, done: () => object.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }) });
    if (url.startsWith('proc:')) return free((this.coded ?? await import('../../../library-expanded.js')).buildProcedural(url.slice(5)));
    const file = await this.engine.loaders.gltf.loadAsync(url), made = free(file.scene); if (/building_|watertower|windmill/i.test(url)) file.scene.traverse((o) => { if (o.isMesh) o.material.color?.multiply(DULL); });
    return { ...made, done: () => { file.scene.traverse((o) => { if (o.isMesh) { o.material.map?.dispose(); o.material.dispose(); } }); made.done(); } };
  }
  /** One shape with its colours painted on, which every tool in the Workshop can edit. */
  async shape(url) { const made = await this.scene(url); try { const g = await bake(made.object, SIZE); centerGeometry(g); return g; } finally { made.done(); } }
  picture(url) { return this.shape(url); }
  async add(url, name) {
    const { app } = this; if (window.TechSparxLiving?.match(url)) return app.living.spawn(url, name);
    const id = url.startsWith(SCAN) ? url.slice(SCAN.length) : null, car = url.startsWith('proc:') && CARS[url.slice(5)] ? url.slice(5) : null;
    return app.spawn(await this.shape(url), name, { credit: id ? `${name} by Poly Haven (CC0)` : /^https/.test(url) ? this.credit : '', jiggle: id ? null : wobble(name), ...(id ? { scan: { id } } : {}), ...(car ? { car: { id: car } } : {}) });
  }
}
const DULL = new THREE.Color(0.62, 0.58, 0.54);
