// Export Game Pack: one window with two ways to take a build into a game.
//   1. A game-ready .GLB or .FBX: people come out as one skinned figure with a 15-bone skeleton, their moves as animation
//      clips, and whatever they hold fixed to the right bone. Skin, hair and each piece of clothing is its own mesh
//      with its own named material. Feet are at 0, one unit is one metre, and no mesh is over 20,000 triangles.
//   2. A sync code (TX-XXXX) with a small Luau script that builds the same shapes inside another editor.

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY, SHOE, SOLE, SCLERA, LIP, TIE, VEST, BACKPACK, defaultPerson } from './people.js';
import { CARS } from './car-forge.js';
import { LOOPS } from './workshop-lab.js';
import { SOCKETS, newRig, bakeTimes, moveList, clipOf, comboOf } from './fight-clips.js';
import { writeFBX } from './fbx-writer.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DOWN = V3(0, -1, 0);
const SIMPLIFIER = 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.21.0/meshopt_simplifier.module.js';
const BONES = ['Pelvis', 'Chest', 'UpperArm_L', 'Forearm_L', 'Hand_L', 'UpperArm_R', 'Forearm_R', 'Hand_R', 'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R', 'Head'];
const PARENT = [null, 0, 1, 2, 3, 1, 5, 6, 0, 8, 9, 0, 11, 12, 1];
const MAX_TRIANGLES = 20000, MAX_PACK = 3.5e6;
const clean = (s) => (String(s ?? '').normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'Part').slice(0, 40);

// Every bone's turn for a pose, each relative to its parent.
function turns(rig) {
  const out = BONES.map(() => Q()), aim = (d, side) => V3(d[0] * side, d[1], d[2]).normalize();
  out[1].setFromEuler(new THREE.Euler(...rig.spine, 'YXZ'));
  out[14].setFromEuler(new THREE.Euler(rig.head[0], rig.head[1], 0, 'YXZ'));
  for (const [limb, side, a, b, end] of [[rig.armR, 1, 2, 3, null], [rig.armL, -1, 5, 6, null], [rig.legR, 1, 8, 9, 10], [rig.legL, -1, 11, 12, 13]]) {
    const u = aim(limb[0], side), l = aim(limb[1], side), qu = Q().setFromUnitVectors(DOWN, u), ql = Q().setFromUnitVectors(u, l).multiply(qu);
    out[a].copy(qu); out[b].copy(qu).invert().multiply(ql);
    if (end) out[end].copy(ql).invert();                       // the foot stays flat
  }
  return out;
}

// Bakes a move (fight-clips.js) into plain keys: your poses, the holds, the hit-stops and the stepping are all in the
// numbers, so any program plays it the way it looked here. rest: where every bone stands, already at this person's
// size. grips: also bake how the weapons turn in the hands.
export function clipFrom(name, clip, prefix, rest, k = 1, grips = false) {
  const hip = rest[0], list = bakeTimes(clip), n = list.length, times = Float32Array.from(list), rot = BONES.map(() => new Float32Array(n * 4)), pos = new Float32Array(n * 3), rig = newRig(), last = [], held = { hand: new Float32Array(n * 4), left: new Float32Array(n * 4) };
  for (let f = 0; f < n; f++) {
    clip.sample(list[f], rig);                                    // the hips already drop as the knees bend, so the lower foot stays on the ground
    turns(rig).forEach((q, b) => { if (last[b] && last[b].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); last[b] = q; q.toArray(rot[b], f * 4); });
    pos.set([hip[0], hip[1] + rig.hop * k, hip[2]], f * 3);
    if (grips) for (const h of ['hand', 'left']) rig.grip[h].toArray(held[h], f * 4);
  }
  return new THREE.AnimationClip(name, times[n - 1], [new THREE.VectorKeyframeTrack(`${prefix}_Pelvis.position`, times, pos), ...BONES.map((b, i) => new THREE.QuaternionKeyframeTrack(`${prefix}_${b}.quaternion`, times, rot[i])),
    ...(grips ? ['hand', 'left'].map((h) => new THREE.QuaternionKeyframeTrack(`${socketName(prefix, h)}.quaternion`, times, held[h])) : [])]);
}
const socketName = (prefix, place) => `${prefix}_Socket_${SOCKETS[place].node}`;

let simplifier = null;
async function optimise(geometry, keep) {
  let g = geometry.index ? geometry : mergeVertices(geometry, 1e-4);
  if (keep >= 0.995) return g;
  simplifier ??= import(SIMPLIFIER).then(async (m) => { await m.MeshoptSimplifier.ready; return m.MeshoptSimplifier; });
  let S;
  try { S = await simplifier; } catch (e) { simplifier = null; throw new Error('The mesh optimizer could not load. Check your internet, or set detail to 100%.'); }
  const index = Uint32Array.from(g.index.array), p = g.attributes.position, flat = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { flat[i * 3] = p.getX(i); flat[i * 3 + 1] = p.getY(i); flat[i * 3 + 2] = p.getZ(i); }
  const [small] = S.simplify(index, flat, 3, Math.max(36, Math.floor((index.length * keep) / 3) * 3), 0.05);
  // keep only the points still in use
  const to = new Int32Array(p.count).fill(-1), from = [];
  const next = Uint32Array.from(small, (v) => { if (to[v] < 0) { to[v] = from.length; from.push(v); } return to[v]; });
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) { const k = a.itemSize, arr = new a.array.constructor(from.length * k); from.forEach((v, i) => { for (let c = 0; c < k; c++) arr[i * k + c] = a.array[v * k + c]; }); out.setAttribute(name, new THREE.BufferAttribute(arr, k, a.normalized)); }
  out.setIndex(new THREE.BufferAttribute(next, 1));
  return out;
}

// What colour a glowing thing glows: its own points, averaged.
function averageOf(o) {
  const c = o.geometry.attributes.color, out = o.material.color?.clone() ?? new THREE.Color(1, 1, 1), sum = [0, 0, 0]; if (!c) return out;
  for (let i = 0; i < c.count; i++) { sum[0] += c.getX(i); sum[1] += c.getY(i); sum[2] += c.getZ(i); }
  return out.multiply(new THREE.Color(...sum.map((x) => x / c.count)));
}
function plainMaterial(o) {
  const m = o.material, look = o.userData.pbr, glow = look?.emission ?? 0;
  return new THREE.MeshStandardMaterial({ ...(glow > 0.01 ? { emissive: averageOf(o), emissiveIntensity: Math.min(1, glow) } : {}), name: clean(look?.preset || o.userData.name), vertexColors: !!o.geometry.attributes.color, color: m.color?.clone() ?? 0xffffff, roughness: look?.roughness ?? m.roughness ?? 0.55, metalness: look?.metalness ?? (o.userData.car ? 0.4 : m.metalness ?? 0), transparent: (o.userData.opacity ?? 1) < 1, opacity: o.userData.opacity ?? 1 });
}

// One coloured body as separate meshes: a list of [name, geometry, colour]. Triangles go to the colour they are nearest
// to; the fine shading painted over it (warm lips, soft creases) stays in the point colours.
function byColor(g, names) {
  const color = g.attributes.color, index = g.index.array, groups = names.map(() => []), rgb = names.map(([, hex]) => new THREE.Color(hex)), near = new Uint8Array(color.count);
  for (let i = 0; i < color.count; i++) { let best = 1e9; rgb.forEach((c, k) => { const d = (c.r - color.getX(i)) ** 2 + (c.g - color.getY(i)) ** 2 + (c.b - color.getZ(i)) ** 2; if (d < best - 1e-9) { best = d; near[i] = k; } }); }
  for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [near[index[t]], near[index[t + 1]], near[index[t + 2]]]; groups[b === c ? b : a].push(index[t], index[t + 1], index[t + 2]); }
  const out = [];
  groups.forEach((list, k) => {
    for (let start = 0, n = 1; start < list.length; start += MAX_TRIANGLES * 3, n++) {
      const part = list.slice(start, start + MAX_TRIANGLES * 3), to = new Map(), from = [], next = part.map((i) => { if (!to.has(i)) { to.set(i, from.length); from.push(i); } return to.get(i); }), geometry = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) { const w = a.itemSize, arr = new a.array.constructor(from.length * w); from.forEach((v, i) => { for (let j = 0; j < w; j++) arr[i * w + j] = a.array[v * w + j]; }); geometry.setAttribute(name, new THREE.BufferAttribute(arr, w, a.normalized)); }
      const tint = geometry.attributes.color, base = rgb[k].toArray(); for (let i = 0; i < tint.array.length; i++) tint.array[i] = Math.min(1, tint.array[i] / Math.max(base[i % 3], 0.002));
      geometry.setIndex(next); out.push([n > 1 ? `${names[k][0]}_${n}` : names[k][0], geometry, rgb[k]]);
    }
  });
  return out;
}

export function initGamePack(app) {
  const { state, world } = app, isPerson = (o) => !!o?.userData.person;
  const heldBy = (o) => world.children.filter((x) => x.userData.socket?.to === o.userData.id);
  const solid = (o) => o.parent === world && !o.userData.hole && !o.userData.play && o.visible;

  async function figure(o, keep, prefix) {
    const H = window.TechSparxHumans, { HEAD, REST, Sculpt } = H.parts, person = { ...defaultPerson(o.userData.person.kind ?? 'adult'), ...o.userData.person }, made = H.figure(person, app.livingHumans.personaOf(o).face);
    const pieces = [];
    const onHead = (g) => { const x = g.index ? g : mergeVertices(g), n = x.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { si[i * 4] = 14; sw[i * 4] = 1; } const c = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) c.setAttribute(k, x.attributes[k].clone()); c.setIndex(x.index.clone()); c.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); c.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); return c.translate(0, BODY.neck.y, 0); };
    const bare = (g) => { const c = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color', 'skinIndex', 'skinWeight']) c.setAttribute(k, g.attributes[k]); c.setIndex(g.index); return c; };
    pieces.push(bare(made.body), onHead(made.head)); if (made.tail) pieces.push(onHead(made.tail));
    const r = HEAD.r, dot = (x, y, z, sx, sy, sz, color) => { const s = new Sculpt(false); s.add(new THREE.SphereGeometry(1, 16, 12).scale(sx * r, sy * r, sz * r).translate(x * r, HEAD.y + y * r, z * r), color); pieces.push(onHead(s.done())); };
    for (const s of [-1, 1]) { dot(s * 0.32, 0.055, 0.735, 0.12, 0.075, 0.1, '#f4efe8'); dot(s * 0.32, 0.055, 0.81, 0.055, 0.06, 0.035, '#2a1a12'); dot(s * 0.33, 0.26, 0.83, 0.15, 0.025, 0.03, person.hairColor); }
    dot(0, -0.4, 0.885, 0.18, 0.045, 0.05, '#a8544e');
    const geometry = await optimise(mergeGeometries(pieces), keep), k = app.sockets.at(o, 'back').k;      // k: how tall they are next to an ordinary adult
    // real size and feet at 0 go into the points and bones themselves, so no part is left with a scale or an offset to undo
    geometry.scale(k, k, k); geometry.computeBoundingBox(); const lift = -geometry.boundingBox.min.y; geometry.translate(0, lift, 0);
    const rest = [...REST, BODY.neck.toArray()].map(([x, y, z]) => [x * k, y * k + lift, z * k]), bones = BONES.map((n) => Object.assign(new THREE.Bone(), { name: `${prefix}_${n}` }));
    bones.forEach((b, i) => { const p = PARENT[i]; b.position.fromArray(rest[i]); if (p != null) { b.position.sub(V3().fromArray(rest[p])); bones[p].add(b); } });
    const root = new THREE.Group(); root.name = prefix; root.add(bones[0]); root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones), suit = person.outfit === 'suit', names = person.paint ? [['Body', person.paint]] : [['Skin', person.skin], ['Hair', person.hairColor], ['Top', person.shirt], ['Bottoms', person.pants], ['Jacket', person.outer], ['Shoes', suit ? '#1d1a19' : SHOE], ['Soles', suit ? '#1d1a19' : SOLE], ['Eyes', SCLERA], ['Pupils', '#2a1a12'], ['Lips', LIP], ['Tie', TIE], ['Trim', VEST], ['Backpack', BACKPACK]].filter(([, hex]) => hex);
    const ROUGH = { Skin: 0.55, Hair: 0.5, Shoes: 0.5, Eyes: 0.15, Pupils: 0.1, Lips: 0.4 };
    for (const [name, g, color] of byColor(geometry, names)) {
      const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ name: `${prefix}_${name}`, color, vertexColors: true, roughness: ROUGH[name.replace(/_\d+$/, '')] ?? 0.8, metalness: 0 }));
      mesh.name = `${prefix}_${name}`; root.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skeleton, new THREE.Matrix4());
    }
    // an empty holder at every place things can be fixed to, there even when nothing is held, so a game can hang its own things on it
    const holders = {}, taken = new Set(); root.traverse((x) => taken.add(x.name));
    for (const [at, s] of Object.entries(SOCKETS)) { const h = holders[at] = new THREE.Object3D(); h.name = socketName(prefix, at); h.position.copy(s.off).multiplyScalar(k); bones[s.bone].add(h); }
    const single = (name) => { let n = name, i = 2; while (taken.has(n)) n = `${name}_${i++}`; taken.add(n); return n; };
    for (const x of heldBy(o)) {
      const s = x.userData.socket; if (!holders[s.at]) continue;
      const item = new THREE.Mesh(await optimise(x.geometry.clone(), keep), plainMaterial(x)); item.name = single(`${prefix}_${clean(x.userData.name)}`);
      item.position.set(...s.p); item.quaternion.set(...s.q); item.scale.copy(x.scale); holders[s.at].add(item);
    }
    const me = o.userData.person, grips = Object.values(me.anim?.clips ?? {}).some((c) => c.layer?.hand || c.layer?.left), combo = comboOf(me);
    const clips = [...moveList(me).map(([id, n]) => [n, clipOf(me, id)]), ...(combo ? [['My Combo', combo]] : [])].map(([n, clip]) => clipFrom(single(`${prefix}_${clean(n)}`), clip, prefix, rest, k, grips));
    return { root, clips };
  }

  // The chosen shapes as one plain tree of meshes, with real sizes.
  async function build({ all = true, keep = 1, clips: want = true, only = null } = {}) {
    const picked = only ?? state.selected, list = (all || !picked ? world.children.filter(solid) : [picked]).filter((o) => all || !picked || o === picked);
    const skip = new Set(list.filter(isPerson).flatMap(heldBy)), one = !all && picked, root = new THREE.Group(), clips = [], used = new Set(); root.name = 'TechSparx_Pack';
    for (const o of list) {
      if (skip.has(o)) continue;
      let name = clean(isPerson(o) ? app.livingHumans.personaOf(o).name : o.userData.name); while (used.has(name)) name = `${name.replace(/_\d+$/, '')}_${used.size + 1}`; used.add(name);
      const low = app.worldBox(o).min.y;
      if (isPerson(o)) {
        const f = await figure(o, keep, name);
        if (!one) { f.root.position.set(o.position.x, low, o.position.z); f.root.quaternion.copy(o.quaternion); }
        root.add(f.root); if (want) clips.push(...f.clips);
      } else {
        const m = new THREE.Mesh(await optimise(o.geometry.clone(), keep), plainMaterial(o)); m.name = name;
        m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
        if (one) { const b = app.worldBox(o), c = b.getCenter(V3()), s = b.getSize(V3()), k = o.userData.car ? CARS[o.userData.car.id].L / Math.max(s.x, s.z) : 1; m.position.set(o.position.x - c.x, o.position.y - b.min.y, o.position.z - c.z).multiplyScalar(k); m.scale.multiplyScalar(k); } else m.position.copy(o.position);
        root.add(m);
      }
      await new Promise((r) => setTimeout(r));                                   // let the page breathe between shapes
    }
    root.updateMatrixWorld(true);
    return { root, clips };
  }
  const triangles = (root) => { let n = 0; root.traverse((m) => { if (m.isMesh) n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; }); return Math.round(n); };
  const about = (data, root, clips) => { let meshes = 0; root.traverse((m) => { if (m.isMesh) meshes++; }); return { data, clips: clips.length, triangles: triangles(root), meshes }; };
  const glb = async (options) => { const { root, clips } = await build(options); return about(await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false }), root, clips); };
  const fbx = async (options) => { const { root, clips } = await build(options); return about(writeFBX(root, clips), root, clips); };

  // The same shapes as plain numbers: millimetres, standing still, with one short list of colours for each part.
  async function pack(options) {
    const { root } = await build({ ...options, clips: false }), parts = [], v = V3();
    root.traverse((m) => { if (m.isSkinnedMesh) { const pose = turns(LOOPS.Idle[0][1]); m.skeleton.bones.forEach((b, i) => b.quaternion.copy(pose[i])); } });
    root.updateMatrixWorld(true);
    const meshes = []; root.traverse((m) => { if (m.isMesh) meshes.push(m); });
    for (const m of meshes) {
      const g = m.geometry;
      const p = g.attributes.position, c = g.attributes.color, pts = [], palette = new Map(), colors = [], tint = new THREE.Color();
      if (m.isSkinnedMesh) m.skeleton.update();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        if (m.isSkinnedMesh) { const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, from = v.clone(), sum = V3(); for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w) { const b = si.getComponent(i, k); sum.addScaledVector(from.clone().applyMatrix4(m.skeleton.boneInverses[b]).applyMatrix4(m.skeleton.bones[b].matrixWorld), w); } } v.copy(sum); } else v.applyMatrix4(m.matrixWorld);
        pts.push(v.clone());
        tint.copy(m.material.color); if (c) tint.multiply(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)));
        const rgb = tint.clone().convertLinearToSRGB(), key = [rgb.r, rgb.g, rgb.b].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 15) * 17).join();
        if (!palette.has(key)) palette.set(key, palette.size); colors.push(palette.get(key));
      }
      const whole = g.index.array;
      // other editors take at most this many triangles in one mesh, so bigger shapes go over in pieces
      for (let start = 0; start < whole.length; start += MAX_TRIANGLES * 3) {
      const to = new Map(), from = [], index = Array.from(whole.slice(start, start + MAX_TRIANGLES * 3), (i) => { if (!to.has(i)) { to.set(i, from.length); from.push(i); } return to.get(i); });
      // the part sits at the middle of its own piece
      const own = new THREE.Box3().setFromPoints(from.map((i) => pts[i])).getCenter(V3());
      parts.push({ n: m.name, at: own.toArray().map((x) => +x.toFixed(3)), v: from.flatMap((i) => pts[i].clone().sub(own).toArray().map((x) => Math.round(x * 1000))), i: index, c: from.map((i) => colors[i]), p: [...palette.keys()].map((k) => k.split(',').map(Number)), a: +(1 - m.material.opacity).toFixed(2), m: +m.material.metalness.toFixed(2) });
      }
    }
    return JSON.stringify({ v: 1, parts });
  }

  const script = (code) => `-- TechSparx bridge: builds your TechSparx scene here. Run it from the command bar.
-- Turn on "Allow HTTP Requests" in the security settings first, and mesh editing if you are asked.
local CODE = "${code}"
local URL = "${app.cloud?.url ?? ''}/pack/" .. CODE
local STUDS = 1 / 0.28 -- one metre in studs

local HttpService = game:GetService("HttpService")
local AssetService = game:GetService("AssetService")
local data = HttpService:JSONDecode(HttpService:GetAsync(URL, true))
local model = Instance.new("Model")
model.Name = "TechSparx " .. CODE

for _, part in ipairs(data.parts) do
	local mesh = AssetService:CreateEditableMesh()
	local points, colors = {}, {}
	for i = 1, #part.v, 3 do
		points[#points + 1] = mesh:AddVertex(Vector3.new(part.v[i], part.v[i + 1], part.v[i + 2]) / 1000 * STUDS)
	end
	for i, c in ipairs(part.p) do
		colors[i] = mesh:AddColor(Color3.fromRGB(c[1], c[2], c[3]), 1)
	end
	for i = 1, #part.i, 3 do
		local a, b, c = part.i[i] + 1, part.i[i + 1] + 1, part.i[i + 2] + 1
		local ok, face = pcall(function() return mesh:AddTriangle(points[a], points[b], points[c]) end)
		if ok and face then
			mesh:SetFaceColors(face, { colors[part.c[a] + 1], colors[part.c[b] + 1], colors[part.c[c] + 1] })
		end
	end
	local made = AssetService:CreateMeshPartAsync(Content.fromObject(mesh), {})
	made.Name = part.n
	made.Anchored = true
	made.Transparency = part.a
	made.Material = part.m > 0.5 and Enum.Material.Metal or Enum.Material.SmoothPlastic
	made.Position = Vector3.new(part.at[1], part.at[2], part.at[3]) * STUDS
	made.Parent = model
	task.wait()
end
model.Parent = workspace
print("TechSparx: added " .. #data.parts .. " parts")
`;

  /* -------------------------------------------------------- the window */

  const panel = document.createElement('div');
  panel.id = 'packPanel'; panel.className = 'overlay'; panel.hidden = true;
  panel.innerHTML = `<div class="card pack-card" role="dialog" aria-labelledby="packTitle"><button type="button" class="close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h2 id="packTitle">Export Game Pack</h2>
    <div class="lab-row" id="packWhat"><button type="button" class="chip" data-all="0">Only the picked one</button><button type="button" class="chip active" data-all="1">Everything</button></div>
    <label class="lab-slider"><span>Mesh Optimizer</span><input type="range" id="packKeep" min="10" max="100" step="5" value="100"></label><p class="note" id="packKeepText"></p>
    <section class="export-format"><b>Game-Ready .GLB or .FBX</b><p class="note">Feet at 0, real sizes. People have a skeleton, every move as a clip with your poses and timing in it, and hold what you gave them.</p><div class="lab-row"><button type="button" class="btn primary" id="packGlb"><span>Download .GLB</span></button><button type="button" class="btn" id="packFbx"><span>Download .FBX</span></button></div></section>
    <section class="export-format"><b>Cloud Sync Code</b><p class="note">Makes a code that works for 30 minutes, and a script that builds your scene in another editor. Anyone with the code can load it. People arrive standing still; for moves, use the .GLB.</p><button type="button" class="btn primary" id="packSync"><span>Get a Code</span></button>
      <div id="packCodeRow" hidden><output id="packCode"></output><textarea id="packScript" readonly rows="6" aria-label="Luau bridge script"></textarea><button type="button" class="btn" id="packCopy"><span>Copy Luau Bridge Script</span></button></div></section>
    <p class="export-status" id="packStatus" role="status"></p></div>`;
  document.body.append(panel);
  const q = (s) => panel.querySelector(s), tell = (t, good = false) => { q('#packStatus').textContent = t; q('#packStatus').classList.toggle('good', good); };
  let all = true, busy = false;
  const draw = () => { panel.querySelectorAll('[data-all]').forEach((b) => b.classList.toggle('active', !!+b.dataset.all === all)); const k = +q('#packKeep').value; q('#packKeepText').textContent = k === 100 ? 'Full detail' : `About ${k}% of the triangles: smaller and smoother to run`; };
  const hide = () => { panel.hidden = true; };
  const open = () => { all = !state.selected; q('[data-all="0"]').disabled = !state.selected; q('#packCodeRow').hidden = true; tell(''); draw(); panel.hidden = false; };
  async function job(label, make) {
    if (busy) return;
    if (!world.children.some(solid)) { tell('Add something first.'); return; }
    busy = true; tell(`${label}...`); await new Promise((r) => setTimeout(r, 30));
    try { await make(); } catch (e) { console.warn(e); tell(e.message === 'Not found.' ? 'The sync server does not know about codes yet. Use the .GLB for now.' : e.message); } finally { busy = false; }
  }
  const options = () => ({ all, keep: +q('#packKeep').value / 100 });
  panel.addEventListener('click', (e) => { if (e.target === panel) hide(); const b = e.target.closest('[data-all]'); if (b && !b.disabled) { all = !!+b.dataset.all; draw(); } });
  panel.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  q('.close').addEventListener('click', hide); q('#packKeep').addEventListener('input', draw); app.closers.push(hide);
  for (const [id, make, end, type] of [['#packGlb', glb, 'glb', 'model/gltf-binary'], ['#packFbx', fbx, 'fbx', 'application/octet-stream']]) q(id).addEventListener('click', () => job('Building your file', async () => { const out = await make(options()); app.saveFile(out.data, `${!all && state.selected ? clean(state.selected.userData.name) : 'game-pack'}.${end}`, type); tell(`Saved: ${out.triangles.toLocaleString()} triangles, ${out.clips} clips, ${(out.data.byteLength / 1048576).toFixed(1)} MB.`, true); }));
  q('#packSync').addEventListener('click', () => job('Packing your scene', async () => {
    if (!app.cloud?.online || !app.cloud.user()) throw new Error('Sign in to get a sync code. The .GLB works without an account.');
    const body = await pack(options());
    if (body.length > MAX_PACK) throw new Error('This is too big to sync. Lower the Mesh Optimizer slider, or pick one thing.');
    const { code } = await app.cloud.call('packput', { body });
    q('#packCode').textContent = code; q('#packScript').value = script(code); q('#packCodeRow').hidden = false; tell('Ready for 30 minutes.', true);
  }));
  q('#packCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(q('#packScript').value); tell('Copied. Paste it into the other editor.', true); } catch { q('#packScript').select(); tell('Press Ctrl+C to copy.'); } });

  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn wide', id: 'packBtn', innerHTML: '<span>Export Game Pack</span>' });
  button.addEventListener('click', open);
  document.querySelector('#carLab').after(button);
  app.refreshHooks.push(() => { const o = state.selected; button.hidden = !(isPerson(o) || o?.userData.car); });
  app.commands?.push({ name: 'Export Game Pack: .GLB, .FBX or sync code', run: open });
  app.gamePack = { open, build, glb, fbx, pack, script };
}
