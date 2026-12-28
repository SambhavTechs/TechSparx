// Writes a character and its moves as a binary .FBX (version 7.4), for programs that do not read .GLB animation.
// It takes the same tree of bones, meshes and clips that the .GLB is made from (game-pack.js), so both files hold the
// same baked frames. One unit is one centimetre, the usual size in .FBX files; feet are at 0 and Y is up.

import * as THREE from 'three';

const CM = 100, TICKS = 46186158000, DEG = 180 / Math.PI, LINEAR = 24836;
const CREATED = '1970-01-01 10:00:00:000';                    // these three belong together: readers check one against the other
const FILE_ID = [0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1], FOOT_ID = [0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e];
const FOOT_END = [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b];

/* ------------------------------------------------- the file's own layout */

// A node: name, values as [type, value], and the nodes inside it.
const node = (name, values = [], inside = [], open = false) => ({ name, values, inside, open });
const S = (v) => ['S', v], I = (v) => ['I', v], L = (v) => ['L', v], D = (v) => ['D', v], C = (v) => ['C', v];
const text = new TextEncoder(), bytesOf = (s) => (typeof s === 'string' ? text.encode(s) : Uint8Array.from(s));
const WIDTH = { i: 4, d: 8, f: 4, l: 8 };

function sizeOfValue([type, v]) {
  if (type === 'S' || type === 'R') return 5 + bytesOf(v).length;
  if (WIDTH[type]) return 13 + v.length * WIDTH[type];
  return 1 + { I: 4, L: 8, D: 8, C: 1 }[type];
}
function measure(n) {
  n.valueSize = n.values.reduce((s, v) => s + sizeOfValue(v), 0);
  n.size = 13 + n.name.length + n.valueSize + n.inside.reduce((s, c) => s + measure(c), 0) + (n.inside.length || n.open ? 13 : 0);
  return n.size;
}
function write(nodes) {
  const body = nodes.reduce((s, n) => s + measure(n), 27) + 13, pad = 16 - ((body + 20) % 16), total = body + 20 + pad + 4 + 120 + 16;
  const out = new Uint8Array(total), view = new DataView(out.buffer);
  let at = 0;
  const raw = (b) => { out.set(b, at); at += b.length; }, u32 = (v) => { view.setUint32(at, v, true); at += 4; };
  const put = {
    I: (v) => { view.setInt32(at, v, true); at += 4; }, L: (v) => { view.setBigInt64(at, BigInt(v), true); at += 8; }, D: (v) => { view.setFloat64(at, v, true); at += 8; }, C: (v) => { out[at++] = v ? 1 : 0; },
    S: (v) => { const b = bytesOf(v); u32(b.length); raw(b); }, R: (v) => { u32(v.length); raw(v); },
  };
  const list = { i: (v) => put.I(v), d: (v) => put.D(v), l: (v) => put.L(v), f: (v) => { view.setFloat32(at, v, true); at += 4; } };
  const one = (n) => {
    const end = at + n.size;
    u32(end); u32(n.values.length); u32(n.valueSize); out[at++] = n.name.length; raw(bytesOf(n.name));
    for (const [type, v] of n.values) {
      out[at++] = type.charCodeAt(0);
      if (WIDTH[type]) { u32(v.length); u32(0); u32(v.length * WIDTH[type]); for (let i = 0; i < v.length; i++) list[type](v[i]); } else put[type](v);
    }
    n.inside.forEach(one);
    if (n.inside.length || n.open) at += 13;
  };
  raw(bytesOf('Kaydara FBX Binary  ')); raw([0, 0x1a, 0]); u32(7400);
  nodes.forEach(one);
  at += 13;
  raw(FOOT_ID); at += 4 + pad; u32(7400); at += 120; raw(FOOT_END);
  return out.buffer;
}

/* --------------------------------------------------------- the contents */

const P = (name, type, label, flags, ...values) => node('P', [S(name), S(type), S(label), S(flags), ...values]);
const num = (name, v) => P(name, 'Number', '', 'A', D(v)), int = (name, v) => P(name, 'int', 'Integer', '', I(v)), color = (name, c) => P(name, 'Color', '', 'A', D(c.r), D(c.g), D(c.b));
const props = (...list) => node('Properties70', [], list), called = (name, kind) => `${name}\x00\x01${kind}`;

// pictures: for each texture that should travel inside the file, its PNG as bytes. Expressions (morph targets) become blend shapes.
export function writeFBX(root, clips, pictures = new Map()) {
  root.updateMatrixWorld(true);
  let next = 1000000; const id = () => (next += 10);
  const objects = [], links = [], counts = {}, ids = new Map(), byName = new Map(), poses = [], sliders = new Map(), drawn = new Map();
  const add = (kind, n) => { counts[kind] = (counts[kind] ?? 0) + 1; objects.push(n); }, link = (a, b) => links.push(node('C', [S('OO'), L(a), L(b)])), into = (a, b, slot) => links.push(node('C', [S('OP'), L(a), L(b), S(slot)]));
  const euler = new THREE.Euler(), v = new THREE.Vector3(), m = new THREE.Matrix4(), c = new THREE.Color();
  // A file that turns X, then Y, then Z is what three.js calls ZYX.
  const degrees = (q) => { euler.setFromQuaternion(q, 'ZYX'); return [euler.x * DEG, euler.y * DEG, euler.z * DEG]; };
  const cm = (matrix) => { const e = [...matrix.elements]; e[12] *= CM; e[13] *= CM; e[14] *= CM; return e; };

  /* every bone, holder and mesh in the tree */
  root.traverse((o) => {
    const self = id(), kind = o.isMesh ? 'Mesh' : o.isBone ? 'LimbNode' : 'Null', [x, y, z] = degrees(o.quaternion);
    ids.set(o, self); byName.set(o.name, o);
    add('Model', node('Model', [L(self), S(called(o.name || 'Part', 'Model')), S(kind)], [node('Version', [I(232)]), props(
      P('RotationActive', 'bool', '', '', I(1)), P('InheritType', 'enum', '', '', I(1)), P('ScalingMax', 'Vector3D', 'Vector', '', D(0), D(0), D(0)), int('DefaultAttributeIndex', 0),
      P('Lcl Translation', 'Lcl Translation', '', 'A', D(o.position.x * CM), D(o.position.y * CM), D(o.position.z * CM)), P('Lcl Rotation', 'Lcl Rotation', '', 'A', D(x), D(y), D(z)), P('Lcl Scaling', 'Lcl Scaling', '', 'A', D(o.scale.x), D(o.scale.y), D(o.scale.z)),
    ), node('Shading', [C(true)]), node('Culling', [S('CullingOff')])]));
    if (!o.isMesh) { const a = id(); add('NodeAttribute', node('NodeAttribute', [L(a), S(called(o.name || 'Part', 'NodeAttribute')), S(kind)], [node('TypeFlags', [S(o.isBone ? 'Skeleton' : 'Null')])])); link(a, self); }
    link(self, o === root ? 0 : ids.get(o.parent));
    if (o.isBone || o.isSkinnedMesh) poses.push(node('PoseNode', [], [node('Node', [L(self)]), node('Matrix', [['d', cm(o.matrixWorld)]])]));
  });

  root.traverse((o) => { if (o.isMesh) mesh(o); });
  function mesh(o) {
    const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, tint = g.attributes.color, index = g.index?.array ?? Uint32Array.from({ length: p.count }, (_, i) => i), self = id(), name = o.name || 'Part';
    const points = new Float64Array(p.count * 3), faces = new Int32Array(index.length), normals = new Float64Array(index.length * 3);
    for (let i = 0; i < p.count; i++) { points[i * 3] = p.getX(i) * CM; points[i * 3 + 1] = p.getY(i) * CM; points[i * 3 + 2] = p.getZ(i) * CM; }
    for (let i = 0; i < index.length; i++) { const k = index[i]; faces[i] = i % 3 === 2 ? -k - 1 : k; if (n) { normals[i * 3] = n.getX(k); normals[i * 3 + 1] = n.getY(k); normals[i * 3 + 2] = n.getZ(k); } }
    const layer = (kind, how, more) => node(kind, [I(0)], [node('Version', [I(101)]), node('Name', [S('')]), node('MappingInformationType', [S(how[0])]), node('ReferenceInformationType', [S(how[1])]), ...more]);
    const layers = [];
    if (n) layers.push(layer('LayerElementNormal', ['ByPolygonVertex', 'Direct'], [node('Normals', [['d', normals]])]));
    // The strongest colour goes into the material and the shading into the points, so programs that ignore point colours still show the right one.
    const most = new THREE.Color(o.material.color ?? 0xffffff);
    if (tint) {
      const top = [1e-4, 1e-4, 1e-4], colors = new Float64Array(p.count * 4);
      for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) top[k] = Math.max(top[k], tint.getComponent(i, k));
      for (let i = 0; i < p.count; i++) { c.setRGB(tint.getX(i) / top[0], tint.getY(i) / top[1], tint.getZ(i) / top[2]).convertLinearToSRGB(); colors.set([c.r, c.g, c.b, 1], i * 4); }
      most.r *= top[0]; most.g *= top[1]; most.b *= top[2];
      layers.push(layer('LayerElementColor', ['ByPolygonVertex', 'IndexToDirect'], [node('Colors', [['d', colors]]), node('ColorIndex', [['i', index]])]));
    }
    const uv = g.attributes.uv, seen = [['DiffuseColor', o.material.map], ['NormalMap', o.material.normalMap]].filter(([, t]) => pictures.has(t));
    if (uv && seen.length) {
      const flat = new Float64Array(p.count * 2), up = seen[0][1].flipY === false; for (let i = 0; i < p.count; i++) { flat[i * 2] = uv.getX(i); flat[i * 2 + 1] = up ? 1 - uv.getY(i) : uv.getY(i); }
      layers.push(layer('LayerElementUV', ['ByPolygonVertex', 'IndexToDirect'], [node('UV', [['d', flat]]), node('UVIndex', [['i', index]])]));
    }
    layers.push(layer('LayerElementMaterial', ['AllSame', 'IndexToDirect'], [node('Materials', [['i', [0]]])]));
    add('Geometry', node('Geometry', [L(self), S(called(name, 'Geometry')), S('Mesh')], [node('Properties70', [], [], true), node('GeometryVersion', [I(124)]), node('Vertices', [['d', points]]), node('PolygonVertexIndex', [['i', faces]]), ...layers,
      node('Layer', [I(0)], [node('Version', [I(100)]), ...layers.map((l) => node('LayerElement', [], [node('Type', [S(l.name)]), node('TypedIndex', [I(0)])]))])]));
    link(self, ids.get(o));

    const mat = id(), glow = new THREE.Color(o.material.emissive ?? 0), strength = o.material.emissiveIntensity ?? 0;
    most.convertLinearToSRGB(); glow.convertLinearToSRGB();
    add('Material', node('Material', [L(mat), S(called(o.material.name || name, 'Material')), S('')], [node('Version', [I(102)]), node('ShadingModel', [S('phong')]), node('MultiLayer', [I(0)]),
      props(color('DiffuseColor', most), num('DiffuseFactor', 1), color('EmissiveColor', glow), num('EmissiveFactor', glow.r + glow.g + glow.b > 0 ? Math.min(1, strength) : 0), num('TransparencyFactor', 1 - (o.material.opacity ?? 1)), num('Shininess', 2 + 98 * (1 - (o.material.roughness ?? 0.6)) ** 2), num('ReflectionFactor', o.material.metalness ?? 0))]));
    link(mat, ids.get(o));
    if (uv) for (const [slot, t] of seen) into(picture(t), mat, slot);
    blendShapes(o, self);
    if (!o.isSkinnedMesh) return;

    /* which bone moves which point, and by how much */
    const skin = id(), si = g.attributes.skinIndex, sw = g.attributes.skinWeight, by = new Map();
    for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k), b = si.getComponent(i, k); if (w > 1e-4) { if (!by.has(b)) by.set(b, [[], []]); by.get(b)[0].push(i); by.get(b)[1].push(w); } }
    add('Deformer', node('Deformer', [L(skin), S(called(name, 'Deformer')), S('Skin')], [node('Version', [I(101)]), node('Link_DeformAcuracy', [D(50)])]));
    link(skin, self);
    for (const [b, [points_, weights]] of by) {
      const bone = o.skeleton.bones[b], part = id();
      m.copy(bone.matrixWorld).invert().multiply(o.matrixWorld);
      add('Deformer', node('Deformer', [L(part), S(called(bone.name, 'SubDeformer')), S('Cluster')], [node('Version', [I(100)]), node('UserData', [S(''), S('')]), node('Indexes', [['i', points_]]), node('Weights', [['d', weights]]), node('Transform', [['d', cm(m)]]), node('TransformLink', [['d', cm(bone.matrixWorld)]])]));
      link(part, skin); link(ids.get(bone), part);
    }
  }
  function picture(t) {
    if (drawn.has(t)) return drawn.get(t);
    const video = id(), self = id(), name = `${(t.name || 'picture').replace(/[^\w-]+/g, '_')}_${drawn.size + 1}`, file = `${name}.png`; drawn.set(t, self);
    add('Video', node('Video', [L(video), S(called(name, 'Video')), S('Clip')], [node('Type', [S('Clip')]), props(P('Path', 'KString', 'XRefUrl', '', S(file))), node('UseMipMap', [I(0)]), node('Filename', [S(file)]), node('RelativeFilename', [S(file)]), node('Content', [['R', pictures.get(t)]])]));
    add('Texture', node('Texture', [L(self), S(called(name, 'Texture')), S('')], [node('Type', [S('TextureVideoClip')]), node('Version', [I(202)]), node('TextureName', [S(called(name, 'Texture'))]), node('Media', [S(called(name, 'Video'))]), node('FileName', [S(file)]), node('RelativeFilename', [S(file)])]));
    link(video, self); return self;
  }
  // Each expression: only the points it moves, and how far.
  function blendShapes(o, geometry) {
    const targets = o.geometry.morphAttributes.position; if (!targets?.length) return;
    const p = o.geometry.attributes.position, whole = !o.geometry.morphTargetsRelative, names = [], blend = id(), channels = [];
    for (const [k, i] of Object.entries(o.morphTargetDictionary ?? {})) names[i] ??= k;
    add('Deformer', node('Deformer', [L(blend), S(called(o.name || 'Part', 'Deformer')), S('BlendShape')], [node('Version', [I(100)])])); link(blend, geometry);
    targets.forEach((t, i) => {
      const moved = [], by = [];
      for (let k = 0; k < t.count; k++) { const x = t.getX(k) - (whole ? p.getX(k) : 0), y = t.getY(k) - (whole ? p.getY(k) : 0), z = t.getZ(k) - (whole ? p.getZ(k) : 0); if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 1e-7) { moved.push(k); by.push(x * CM, y * CM, z * CM); } }
      const channel = id(), shape = id(), name = names[i] ?? `shape${i}`; channels[i] = channel;
      add('Deformer', node('Deformer', [L(channel), S(called(name, 'SubDeformer')), S('BlendShapeChannel')], [node('Version', [I(100)]), node('DeformPercent', [D((o.morphTargetInfluences?.[i] ?? 0) * 100)]), node('FullWeights', [['d', [100]]])]));
      add('Geometry', node('Geometry', [L(shape), S(called(name, 'Geometry')), S('Shape')], [node('Version', [I(100)]), node('Indexes', [['i', moved]]), node('Vertices', [['d', by]]), node('Normals', [['d', new Float64Array(by.length)]])]));
      link(channel, blend); link(shape, channel);
    });
    sliders.set(o, channels);
  }
  if (poses.length) add('Pose', node('Pose', [L(id()), S(called(root.name, 'Pose')), S('BindPose')], [node('Type', [S('BindPose')]), node('Version', [I(100)]), node('NbPoseNodes', [I(poses.length)]), ...poses]));

  /* the moves */
  const ticks = (t) => Math.round(t * TICKS), q = new THREE.Quaternion();
  for (const clip of clips) {
    const stack = id(), layer = id(), stop = ticks(clip.duration), span = [P('LocalStop', 'KTime', 'Time', '', L(stop)), P('ReferenceStop', 'KTime', 'Time', '', L(stop))];
    add('AnimationStack', node('AnimationStack', [L(stack), S(called(clip.name, 'AnimStack')), S('')], [props(...span)]));
    add('AnimationLayer', node('AnimationLayer', [L(layer), S(called(clip.name, 'AnimLayer')), S('')], [], true));
    link(layer, stack);
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.'), target = byName.get(track.name.slice(0, dot)), turn = track.name.endsWith('.quaternion');
      if (target && sliders.has(target) && track.name.endsWith('.morphTargetInfluences')) { faces(track, sliders.get(target), layer); continue; }
      if (!target || (!turn && !track.name.endsWith('.position'))) continue;
      const count = track.times.length, axes = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
      let was = null;
      for (let i = 0; i < count; i++) {
        let now;
        if (turn) {
          now = degrees(q.fromArray(track.values, i * 4).normalize());
          if (was) {                                            // the same turn can be written in many ways: take the one nearest to the last, or it would spin
            const close = (a) => a.map((x, k) => x + 360 * Math.round((was[k] - x) / 360)), away = (a) => a.reduce((s, x, k) => s + Math.abs(x - was[k]), 0), one = close(now), two = close([now[0] + 180, 180 - now[1], now[2] + 180]);
            now = away(two) < away(one) - 1e-3 ? two : one;
          }
          was = now;
        } else { v.fromArray(track.values, i * 3).multiplyScalar(CM); now = [v.x, v.y, v.z]; }
        for (let k = 0; k < 3; k++) axes[k][i] = now[k];
      }
      const channel = id(), times = Array.from(track.times, ticks);
      add('AnimationCurveNode', node('AnimationCurveNode', [L(channel), S(called(turn ? 'R' : 'T', 'AnimCurveNode')), S('')], [props(...['d|X', 'd|Y', 'd|Z'].map((n, k) => P(n, 'Number', '', 'A', D(axes[k][0]))))]));
      link(channel, layer); into(channel, ids.get(target), turn ? 'Lcl Rotation' : 'Lcl Translation');
      ['d|X', 'd|Y', 'd|Z'].forEach((slot, k) => {
        const curve = id();
        add('AnimationCurve', node('AnimationCurve', [L(curve), S(called('', 'AnimCurve')), S('')], [node('Default', [D(axes[k][0])]), node('KeyVer', [I(4008)]), node('KeyTime', [['l', times]]), node('KeyValueFloat', [['f', axes[k]]]), node('KeyAttrFlags', [['i', [LINEAR]]]), node('KeyAttrDataFloat', [['f', [0, 0, 9.419963346924634e-30, 0]]]), node('KeyAttrRefCount', [['i', [count]]])]));
        into(curve, channel, slot);
      });
    }
  }

  function faces(track, channels, layer) {                          // how far on each expression is, in percent
    const times = Array.from(track.times, ticks), n = channels.length;
    channels.forEach((channel, i) => {
      const v = new Float32Array(times.length); let most = 0; for (let k = 0; k < times.length; k++) { v[k] = track.values[k * n + i] * 100; most = Math.max(most, Math.abs(v[k])); }
      if (most < 0.01) return; const self = id(), curve = id();
      add('AnimationCurveNode', node('AnimationCurveNode', [L(self), S(called('DeformPercent', 'AnimCurveNode')), S('')], [props(P('d|DeformPercent', 'Number', '', 'A', D(v[0])))])); link(self, layer); into(self, channel, 'DeformPercent');
      add('AnimationCurve', node('AnimationCurve', [L(curve), S(called('', 'AnimCurve')), S('')], [node('Default', [D(v[0])]), node('KeyVer', [I(4008)]), node('KeyTime', [['l', times]]), node('KeyValueFloat', [['f', v]]), node('KeyAttrFlags', [['i', [LINEAR]]]), node('KeyAttrDataFloat', [['f', [0, 0, 0, 0]]]), node('KeyAttrRefCount', [['i', [times.length]]])]));
      into(curve, self, 'd|DeformPercent');
    });
  }

  const when = new Date(), longest = ticks(Math.max(0, ...clips.map((k) => k.duration)));
  return write([
    node('FBXHeaderExtension', [], [node('FBXHeaderVersion', [I(1003)]), node('FBXVersion', [I(7400)]), node('EncryptionType', [I(0)]),
      node('CreationTimeStamp', [], [node('Version', [I(1000)]), ...[['Year', when.getFullYear()], ['Month', when.getMonth() + 1], ['Day', when.getDate()], ['Hour', when.getHours()], ['Minute', when.getMinutes()], ['Second', when.getSeconds()], ['Millisecond', 0]].map(([k, x]) => node(k, [I(x)]))]), node('Creator', [S('TechSparx')])]),
    node('FileId', [['R', FILE_ID]]), node('CreationTime', [S(CREATED)]), node('Creator', [S('TechSparx')]),
    node('GlobalSettings', [], [node('Version', [I(1000)]), props(int('UpAxis', 1), int('UpAxisSign', 1), int('FrontAxis', 2), int('FrontAxisSign', 1), int('CoordAxis', 0), int('CoordAxisSign', 1), int('OriginalUpAxis', 1), int('OriginalUpAxisSign', 1), P('UnitScaleFactor', 'double', 'Number', '', D(1)), P('OriginalUnitScaleFactor', 'double', 'Number', '', D(1)),
      P('TimeMode', 'enum', '', '', I(11)), P('TimeSpanStart', 'KTime', 'Time', '', L(0)), P('TimeSpanStop', 'KTime', 'Time', '', L(longest)), P('CustomFrameRate', 'double', 'Number', '', D(24)))]),
    node('Documents', [], [node('Count', [I(1)]), node('Document', [L(id()), S(''), S('Scene')], [node('Properties70', [], [], true), node('RootNode', [L(0)])])]),
    node('References', [], [], true),
    node('Definitions', [], [node('Version', [I(100)]), node('Count', [I(1 + objects.length)]), node('ObjectType', [S('GlobalSettings')], [node('Count', [I(1)])]), ...Object.entries(counts).map(([k, n]) => node('ObjectType', [S(k)], [node('Count', [I(n)])]))]),
    node('Objects', [], objects), node('Connections', [], links),
    node('Takes', [], [node('Current', [S('')])]),
  ]);
}
