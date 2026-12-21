// Architecture-Ultra: hard-surface buildings. Walls, roofs, doors, windows and house-like models are
// re-shaded (sharp split normals, gritty PBR), dressed with plinths, pilasters, recessed windows with
// sills and see-through glass panes, and layered roof tiles. The dressing is parented onto the
// building mesh itself (userData.isArchDressing, skipped when sizing), so it moves, scales and exports with it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const PI = Math.PI, LOG = '[TechSparx Architecture-Ultra]';
const BUILDING = /house|building|tower|cabin|castle|shop|structure|cottage|church|barracks|tavern|market|home|hut|barn|garage|mill|store/i;
const STONEY = /tower|castle|church|barracks/i;

export function initArchitectureUltra(app) {
  const T = window.TechSparxShaders;
  if (!T) { console.warn(`${LOG} shaders-aaa.js is missing`); return; }
  const { world, scene, sun, renderer } = app;

  /* ----- studio light: ACES tone mapping, and a softbox sky (PMREM) if look.js has not made one ----- */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (!scene.environment) { const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose(); }

  /* ----- sun shadows: 4096 x 4096, fixed bias (studio.js keeps trying to move it) ----- */
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
  Object.defineProperty(sun.shadow, 'bias', { get: () => -0.00015, set() {}, configurable: true });

  /* ----- materials ----- */
  const cache = {};
  const keep = (key, make) => (cache[key] ??= make());
  const stone = () => keep('stone', () => T.applyHardArchitecturePBR(new THREE.MeshPhysicalMaterial({ color: 0xb4aea2 }), 'stone'));
  const steel = () => keep('steel', () => new THREE.MeshPhysicalMaterial({ color: 0x30343a, metalness: 0.9, roughness: 0.35 }));
  const tiles = (hex) => keep(`tile${hex}`, () => T.applyHardArchitecturePBR(new THREE.MeshPhysicalMaterial({ color: hex }), 'slate'));

  /* ----- helpers ----- */
  // A shadow-casting box; its texture coordinates follow its size so the grain keeps one scale.
  function bx(w, h, d, x, y, z, material, rx = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    const k = Math.max(w, h, d) * 1.6, uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
    const m = new THREE.Mesh(g, material);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  // Rigid architecture is mostly flat walls, floors and ceilings square to the axes (even with rounded edges).
  // Curved or organic shapes (domes, round towers, lamps, trees, characters) are not, and keep smooth shading.
  function isRigid(g) {
    const p = g.attributes.position;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let square = 0, total = 0;
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      b.sub(a); c.sub(a); b.cross(c);                                            // twice the triangle's area, pointing along its face
      const area = b.length();
      total += area;
      if (area > 0 && Math.max(Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)) / area > 0.996) square += area;
    }
    return total > 0 && square / total > 0.55;
  }
  // Crisp faces (one normal per triangle) on rigid parts, and box-projected coordinates for the surface grain.
  function harden(g, force = false) {
    if (g.userData.hard !== undefined || !g.attributes.position) return;
    const src = g.index ? g.toNonIndexed() : g;
    if (src !== g) { g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal); g.setAttribute('color', src.attributes.color ?? g.attributes.color); g.setIndex(null); }
    g.userData.hard = force || isRigid(g);
    if (g.userData.hard) g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
      uv[i * 2] = u * 1.6; uv[i * 2 + 1] = v * 1.6;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  // A material's own envMap follows the studio sky; a program rebuild is only needed when it appears or disappears.
  const sync = (m) => { const e = scene.environment; if (m.envMap === e) return; const flip = !m.envMap !== !e; m.envMap = e; if (flip) m.needsUpdate = true; };
  const bounds = (g) => (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox));

  /* ----- dressing for each kind of part ----- */
  function dressWall(o, g, doors) {
    const b = bounds(o.geometry), w = b.max.x - b.min.x, h = b.max.y - b.min.y, t = b.max.z - b.min.z, m = stone();
    const cuts = doors.map((d) => [d.p - d.w / 2 - 0.05, d.p + d.w / 2 + 0.05]).sort((a, c) => a[0] - c[0]);
    let x = b.min.x;
    for (const [from, to] of [...cuts, [b.max.x, b.max.x]]) {                  // the plinth stops at every doorway
      if (from - x > 0.06) g.add(bx(from - x, 0.45, t + 0.14, (x + from) / 2, b.min.y + 0.225, 0, m), bx(from - x + 0.04, 0.06, t + 0.2, (x + from) / 2, b.min.y + 0.48, 0, m));
      x = Math.max(x, to);
    }
    if (w > 1.5) for (const s of [-1, 1]) g.add(bx(0.3, h - 0.45, t + 0.1, s * (w / 2 - 0.15), b.min.y + 0.45 + (h - 0.45) / 2, 0, m));   // corner pilasters
    g.add(bx(w + 0.06, 0.1, t + 0.12, 0, b.max.y - 0.05, 0, m));              // cornice
    if (h > 3.2) g.add(bx(w + 0.04, 0.08, t + 0.08, 0, b.min.y + 3, 0, m));   // floor ledge
  }

  function dressFixture(o, g) {
    const f = o.userData.fixture, m = stone();
    g.add(bx(f.w + 0.24, 0.12, f.t + 0.12, 0, f.h / 2 + 0.06, 0.03, m));      // lintel
    if (f.type === 'door') { g.add(bx(f.w + 0.3, 0.1, 0.5, 0, -f.h / 2 + 0.05, f.t / 2 + 0.25, m)); return; }
    g.add(bx(f.w + 0.2, 0.07, f.t + 0.22, 0, -f.h / 2 - 0.035, 0.08, m));    // protruding sill
    const z = -f.t / 2 + 0.06;                                                  // steel mullions in front of the glass
    g.add(bx(0.04, f.h - 0.2, 0.06, 0, 0, z, steel()), bx(f.w - 0.2, 0.04, 0.06, 0, 0, z, steel()));
  }

  function dressRoof(o, g) {
    const r = o.userData.roof, b = bounds(o.geometry), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const turned = size.z > size.x, L = Math.max(size.x, size.z), S = Math.min(size.x, size.z), H = size.y, half = S / 2;
    const rg = new THREE.Group();
    rg.position.copy(c);
    rg.rotation.y = turned ? PI / 2 : 0;
    g.add(rg);
    const roofTone = tiles(app.colorOf(o).getHex());
    if (r.style === 'flat') {                                                   // parapet walls and rooftop plant
      const m = stone();
      for (const s of [-1, 1]) rg.add(bx(L, 0.35, 0.15, 0, H / 2 + 0.175, s * (half - 0.075), m), bx(0.15, 0.35, S - 0.3, s * (L / 2 - 0.075), H / 2 + 0.175, 0, m));
      rg.add(bx(1, 0.6, 0.8, L * 0.2, H / 2 + 0.3, 0, steel()), bx(0.3, 0.4, 0.3, -L * 0.25, H / 2 + 0.2, half * 0.3, steel()));
      return;
    }
    const shed = r.style === 'shed', hip = r.style === 'hip';
    for (const side of shed ? [1] : [1, -1]) {
      const e = [side * half, -H / 2], tz = shed ? -half : 0;
      const dz = tz - e[0], len = Math.hypot(dz, H), angle = Math.atan2(H, Math.abs(dz)), n = Math.max(2, Math.ceil(len / 0.25));
      for (let i = 0; i < n; i++) {                                             // overlapping rows, each a little proud of the one below
        const f = (i + 0.5) / n;
        rg.add(bx(hip ? Math.max(0.2, L - 2 * half * f) : L, 0.045, len / n + 0.07, 0, e[1] + H * f + 0.02 + (i % 2) * 0.012, e[0] + dz * f, roofTone, side * angle));
      }
      rg.add(bx(L, 0.14, 0.05, 0, e[1], e[0] + side * 0.02, roofTone), bx(L, 0.07, 0.1, 0, e[1] - 0.09, e[0] + side * 0.07, steel()));   // fascia and gutter
    }
    if (!shed) rg.add(bx(hip ? Math.max(0.2, L - 2 * half) : L, 0.08, 0.22, 0, H / 2 + 0.03, 0, roofTone));   // ridge cap
  }

  /* ----- per-frame upgrade ----- */
  const dressed = new Map();
  const logged = new WeakSet();

  function kindOf(o) {
    const u = o.userData;
    if (u.hole || u.person || u.part || u.param?.kind === 'person') return null;
    if (u.fixture) return u.fixture.type;
    if (u.roof) return 'roof';
    if (u.kind === 'wall') return 'wall';
    if (u.kind === 'panel') return (u.opacity ?? 1) >= 0.99 ? 'slab' : null;
    return BUILDING.test(u.name ?? '') ? 'structure' : null;
  }

  function upgrade(o, kind, doors) {
    if (!logged.has(o)) { logged.add(o); console.log(`${LOG} Upgraded ${o.userData.name}`); }
    o.userData.jiggle = null;
    harden(o.geometry, kind !== 'structure');                                   // Build parts are always rigid; library models are tested first
    const mat = o.material;
    o.receiveShadow = true;
    if ((o.userData.opacity ?? 1) > 0.6) o.castShadow = true;
    sync(mat);       // three r170 only applies envMapIntensity to a material's own envMap
    if (!mat.userData.arch) {                                                   // changed in place: colour, map and emissive stay exactly as they were
      mat.userData.arch = kind;
      mat.envMapIntensity = 1.25;
      const type = { wall: 'brick', roof: 'slate', slab: 'concrete', structure: STONEY.test(o.userData.name) ? 'stone' : 'brick' }[kind] ?? 'timber';
      T.applyHardArchitecturePBR(mat, type);
    }
    if (kind === 'window') {                                                    // real see-through glass, set back into the reveal
      const pane = o.children.find((c) => !c.userData.isArchDressing);
      if (pane?.geometry) {
        if (!pane.userData.clear) { pane.userData.clear = true; pane.material = T.createClearGlass(); pane.castShadow = false; }
        pane.position.z = -Math.max(0, o.userData.fixture.t / 2 - 0.02);
      }
    }
    if (kind === 'slab' || kind === 'structure') return;
    const f = o.userData.fixture;
    const sig = [o.geometry.uuid, f ? `${f.w}${f.h}${f.t}` : '', o.userData.roof?.style, kind === 'wall' ? JSON.stringify(doors) : ''].join('|');
    let d = dressed.get(o);
    if (d?.sig !== sig) {
      if (d) { o.remove(d.group); d.group.traverse((c) => c.geometry?.dispose()); }
      const group = new THREE.Group();
      ({ wall: () => dressWall(o, group, doors), roof: () => dressRoof(o, group), window: () => dressFixture(o, group), door: () => dressFixture(o, group) })[kind]();
      group.traverse((c) => { c.userData.isArchDressing = true; });
      o.add(group);
      dressed.set(o, d = { group, sig });
    }
    d.group.traverse((c) => { c.layers.mask = o.layers.mask; });               // Hide Roofs hides the tiles too
  }

  // Dress whatever is in `list` (default: everything). Runs every frame, and build.js / script.js call it directly the moment a part is made.
  function scan(list = world.children) {
    const doors = new Map();                                                    // wall id -> its doors, so the plinth leaves them clear
    for (const o of world.children) {
      const f = o.userData.fixture;
      if (f?.type !== 'door' || !o.userData.mount) continue;
      const id = o.userData.supportId, wall = app.byId(id);
      // a stretched door is wider than its frame: its width in the wall's own units is f.w x scale / wall scale
      doors.set(id, [...(doors.get(id) ?? []), { p: o.userData.mount.p[0], w: +(f.w * o.scale.x / (wall?.scale.x || 1)).toFixed(3) }]);
    }
    for (const o of list) {
      const kind = kindOf(o);
      if (kind && o.geometry && o.material?.isMeshPhysicalMaterial) upgrade(o, kind, doors.get(o.userData.id) ?? []);
    }
    for (const [o, d] of dressed) {
      if (o.parent === world) continue;
      d.group.traverse((c) => c.geometry?.dispose());
      dressed.delete(o);
    }
    for (const m of Object.values(cache)) { sync(m); m.envMapIntensity = 1.25; }
  }
  app.frameHooks.push(() => scan());
  api.upgrade = (o) => o && scan([o]);
  api.refresh = () => scan();
}

const api = window.TechSparxArchitecture = { init: initArchitectureUltra, upgrade() {}, refresh() {} };
