"""Turns Microsoft Rocketbox avatars (MIT licence) into the small web files TechSparx loads. Runs inside Blender:

  blender -b --factory-startup -P scripts/build_people_glb.py -- person <avatar folder> <id> <out> <work>
  blender -b --factory-startup -P scripts/build_people_glb.py -- pack   <out> <work>
  blender -b --factory-startup -P scripts/build_people_glb.py -- photo  <id> <out>

person   <id>.glb (full body, 26 face expressions), its pictures, and a light version kept in <work>
pack     cast.glb: the light version of everybody in one file, with their joints
photo    <id>.webp, the picture on the card

Nothing here makes a body. Every point comes from the avatar. The app moves people with 15 joints, so the avatar's 80 are
gathered into those, the legs are stood straight, and the joints that belong to each point are kept as weights.
"""
import bpy, sys, os, glob, json, struct
import numpy as np
from mathutils import Vector

HIP, LEG, ANKLE = 0.84, (0.38, 0.368), 0.092                 # the app's own leg: every person stands on the same one
NAMES = ['pelvis', 'chest', 'uaR', 'faR', 'haR', 'uaL', 'faL', 'haL', 'thR', 'shR', 'ftR', 'thL', 'shL', 'ftL', 'head']
I = {n: i for i, n in enumerate(NAMES)}
# expressions, each the sum of these shapes of the avatar
FACE = {
    'blinkL': [9], 'blinkR': [10], 'lookL': [15, 14], 'lookR': [13, 16], 'lookU': [17, 18], 'lookD': [11, 12], 'squint': [19, 20], 'wide': [21, 22],
    'jawOpen': [25], 'smile': [44, 45], 'frown': [30, 31], 'browDown': [1, 2], 'browInUp': [3], 'browOutUp': [4, 5], 'pucker': [38], 'stretch': [46, 47],
    'upperUp': [48, 49], 'lowerDown': [34, 35], 'sneer': [50, 51], 'cheek': [7, 8], 'press': [36, 37], 'sayA': ['AA_VI_10'], 'sayE': ['AA_VI_11'], 'sayO': ['AA_VI_13'], 'sayP': ['AA_VI_01'], 'sayF': ['AA_VI_02'],
}
app = lambda v: np.array([v[..., 0], v[..., 2], -v[..., 1]]).T if v.ndim > 1 else np.array([v[0], v[2], -v[1]])


def turn(a, b):
    """The shortest turn that takes direction a to direction b."""
    q = Vector(a).normalized().rotation_difference(Vector(b).normalized())
    return np.array(q.to_matrix())


def joints_of(arm):
    at = {b.name.replace('Bip01 ', ''): app(np.array(arm.matrix_world @ b.head_local)) for b in arm.data.bones}
    return at


def plan(at):
    """For each app joint: where it rests, and the straight-line map that carries avatar points there."""
    s = HIP / at['Pelvis'][1]
    rest, linear, shift, bind = {}, {}, {}, {}
    I3 = np.eye(3)
    for n in ('pelvis', 'chest'):
        rest[n] = np.array([0, HIP, 0]); linear[n] = I3 * s; shift[n] = np.zeros(3)
    rest['head'] = at['Head'] * s; rest['head'][0] = 0
    linear['head'] = I3 * s; shift['head'] = np.zeros(3)
    # in the app the side called R is at +x, which is the avatar's left as it faces you
    for side, src in (('R', 'L'), ('L', 'R')):
        k = 1 if side == 'R' else -1
        th, kn, an = at[f'{src} Thigh'], at[f'{src} Calf'], at[f'{src} Foot']
        hip = np.array([0.095 * k, HIP, 0]); knee = hip - [0, LEG[0], 0]; ankle = knee - [0, LEG[1], 0]
        for n, a, b, to, long in (('th', th, kn, hip, LEG[0]), ('sh', kn, an, knee, LEG[1])):
            d = (b - a) / np.linalg.norm(b - a); R = turn(d, (0, -1, 0))
            stretch = I3 * s + np.outer(d, d) * (long / np.linalg.norm(b - a) - s)
            linear[n + side] = R @ stretch; shift[n + side] = to - linear[n + side] @ a; rest[n + side] = to
        fy = np.diag([s, ANKLE / an[1], s])
        linear['ft' + side] = fy; shift['ft' + side] = ankle - fy @ an; rest['ft' + side] = ankle
        # arms stay exactly as the avatar holds them; 'bind' says how to hang them straight down
        sh, el, wr = at[f'{src} UpperArm'] * s, at[f'{src} Forearm'] * s, at[f'{src} Hand'] * s
        up, low = np.linalg.norm(el - sh), np.linalg.norm(wr - el)
        rest['ua' + side] = sh; rest['fa' + side] = sh - [0, up, 0]; rest['ha' + side] = sh - [0, up + low, 0]
        for n, j, d in (('ua', sh, el - sh), ('fa', el, wr - el), ('ha', wr, wr - el)):
            linear[n + side] = I3 * s; shift[n + side] = np.zeros(3); bind[n + side] = (turn(d, (0, -1, 0)), j)
    M = np.zeros((15, 4, 4)); B = np.zeros((15, 4, 4))
    for n, i in I.items():
        M[i, :3, :3] = linear[n]; M[i, :3, 3] = shift[n]; M[i, 3, 3] = 1
        R, j = bind.get(n, (I3, rest[n]))
        B[i, :3, :3] = R; B[i, :3, 3] = -R @ j; B[i, 3, 3] = 1
    return s, np.array([rest[n] for n in NAMES]), M, B


def owner(bone):
    """The app joints that stand in for one avatar joint."""
    b = bone.replace('Bip01 ', '')
    if b == 'Pelvis': return [('pelvis', 1)]
    if b == 'Spine': return [('pelvis', 0.65), ('chest', 0.35)]
    if b == 'Spine1': return [('pelvis', 0.2), ('chest', 0.8)]
    if b == 'Spine2' or 'Clavicle' in b: return [('chest', 1)]
    if b == 'Neck': return [('chest', 0.55), ('head', 0.45)]
    if b[:2] in ('L ', 'R '):
        side, part = ('R' if b[0] == 'L' else 'L'), b[2:]
        if 'Finger' in part or part.startswith('Hand'): return [('ha' + side, 1)]
        if part.startswith('Fore'): return [('fa' + side, 1)]
        if part.startswith('UpperArm') or part.startswith('Upp'): return [('ua' + side, 1)]
        if part.startswith('Thigh'): return [('th' + side, 1)]
        if part.startswith('Calf'): return [('sh' + side, 1)]
        if part.startswith('Foot') or part.startswith('Toe'): return [('ft' + side, 1)]
    return [('head', 1)]


def picture(path):
    im = bpy.data.images.load(path); w, h = im.size; a = np.empty(w * h * 4, np.float32)
    im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h, w, 4)                                 # the first row is the bottom


def smaller(a, w, h):
    while a.shape[0] >= 2 * h and a.shape[1] >= 2 * w: a = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
    if a.shape[:2] == (h, w): return a
    y = np.clip(((np.arange(h) + 0.5) * a.shape[0] / h).astype(int), 0, a.shape[0] - 1); x = np.clip(((np.arange(w) + 0.5) * a.shape[1] / w).astype(int), 0, a.shape[1] - 1)
    return a[y][:, x]


def save(a, path, quality):
    h, w = a.shape[:2]; im = bpy.data.images.new('out', w, h, alpha=True, float_buffer=False); im.colorspace_settings.name = 'Non-Color'
    im.alpha_mode = 'CHANNEL_PACKED'; im.pixels.foreach_set(a.astype(np.float32).ravel()); im.update()
    im.filepath_raw = path; im.file_format = 'WEBP'; im.save(filepath=path, quality=quality); bpy.data.images.remove(im)


def green_up(n):
    """Whether green means up in a normal picture: the slopes of a real surface do not swirl."""
    v = n[..., :3] * 2 - 1; z = np.maximum(v[..., 2], 0.2); p, q = -v[..., 0] / z, -v[..., 1] / z
    swirl = lambda s: np.mean(np.abs((p[1:, :-1] - p[:-1, :-1]) - s * (q[:-1, 1:] - q[:-1, :-1])))
    return swirl(1) <= swirl(-1), swirl(1), swirl(-1)


def corners(ob, keys):
    """Every corner of every triangle, with doubles joined: points, normals, pictures, weights and expressions."""
    me = ob.data; me.calc_loop_triangles()
    n = len(me.vertices); W = np.array(ob.matrix_world); co = np.empty(n * 3); me.vertices.foreach_get('co', co)
    P = app(co.reshape(-1, 3) @ W[:3, :3].T + W[:3, 3])
    groups = [owner(g.name) for g in ob.vertex_groups]; eye = [g.name.endswith(('REye', 'LEye')) for g in ob.vertex_groups]
    weight = np.zeros((n, 15)); eyes = np.zeros(n)
    for v in me.vertices:
        for g in v.groups:
            if g.weight <= 0: continue
            for name, k in groups[g.group]: weight[v.index, I[name]] += g.weight * k
            if eye[g.group]: eyes[v.index] += g.weight
    weight[weight.sum(1) == 0, 1] = 1
    order = np.argsort(-weight, 1)[:, 4:]; np.put_along_axis(weight, order, 0, 1); weight /= weight.sum(1, keepdims=True)
    loops = len(me.loops); lv = np.empty(loops, np.int64); me.loops.foreach_get('vertex_index', lv)
    uv = np.empty(loops * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    nor = np.empty(loops * 3); me.corner_normals.foreach_get('vector', nor); nor = nor.reshape(-1, 3) @ np.linalg.inv(W[:3, :3]); nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9); nor = app(nor)
    T = len(me.loop_triangles); tl = np.empty(T * 3, np.int64); me.loop_triangles.foreach_get('loops', tl); tm = np.empty(T, np.int64); me.loop_triangles.foreach_get('material_index', tm)
    delta = {}
    if keys:
        base = np.empty(n * 3); me.shape_keys.key_blocks['Basis'].data.foreach_get('co', base)
        blocks = {k.name: k for k in me.shape_keys.key_blocks}
        for name, parts in keys.items():
            sum_ = np.zeros(n * 3)
            for q in parts:
                full = next(k for k in blocks if k.startswith(q if isinstance(q, str) else f'AK_{q:02d}_')); a = np.empty(n * 3); blocks[full].data.foreach_get('co', a); sum_ += a - base
            delta[name] = app(sum_.reshape(-1, 3) @ W[:3, :3].T)
    return dict(P=P, weight=weight, eyes=eyes, lv=lv, uv=uv, nor=nor, tri=tl.reshape(-1, 3), mat=tm, delta=delta)


def shape(c, M, want):
    """One piece of the body: only the triangles whose material is in `want`."""
    tri = c['tri'][np.isin(c['mat'], want)]; loops = tri.ravel(); v = c['lv'][loops]
    mat = np.repeat(c['mat'][np.isin(c['mat'], want)], 3)
    key = np.column_stack([v, np.round(c['uv'][loops] * 8192), np.round(c['nor'][loops] * 24), mat]).astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    v, loop = v[first], loops[first]; back = back.ravel(); w = c['weight'][v]
    A = np.einsum('vb,bij->vij', w, M); p = np.einsum('vij,vj->vi', A[:, :3, :3], c['P'][v]) + A[:, :3, 3]
    n = np.einsum('vij,vj->vi', np.transpose(np.linalg.inv(A[:, :3, :3]), (0, 2, 1)), c['nor'][loop]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    j = np.argsort(-w, 1)[:, :4]; jw = np.take_along_axis(w, j, 1); jq = np.round(jw * 255).astype(int); jq[:, 0] += 255 - jq.sum(1); j[jq == 0] = 0
    return dict(p=p.astype(np.float32), n=n, uv=c['uv'][loop], j=j.astype(np.uint8), w=jq.astype(np.uint8), eye=c['eyes'][v], mat=mat[first], tri=back.reshape(-1, 3),
                face={k: np.einsum('vij,vj->vi', A[:, :3, :3], d[v]) for k, d in c['delta'].items()})


def sample(pictures, s):
    out = np.zeros((len(s['p']), 4), np.float32)
    for m, a in pictures.items():
        k = s['mat'] == m; h, w = a.shape[:2]; u = np.clip(s['uv'][k], 0, 1)
        out[k] = a[np.minimum((u[:, 1] * h).astype(int), h - 1), np.minimum((u[:, 0] * w).astype(int), w - 1)]
    return out


class Glb:
    def __init__(self): self.bin = bytearray(); self.j = dict(asset=dict(version='2.0', generator='TechSparx build_people_glb'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], bufferViews=[], accessors=[], meshes=[], nodes=[], scenes=[dict(nodes=[])], scene=0)
    def put(self, a, kind, normalized=False, target=34962):
        a = np.ascontiguousarray(a); size = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[kind]; comp = {'f4': 5126, 'u1': 5121, 'i1': 5120, 'u2': 5123, 'u4': 5125}[a.dtype.str[1:]]
        rows = a.reshape(len(a), size); wide = rows.shape[1] * a.dtype.itemsize; view = dict(buffer=0, byteOffset=len(self.bin), target=target)
        if target == 34962 and wide % 4: rows = np.concatenate([rows, np.zeros((len(rows), (4 - wide % 4) // a.dtype.itemsize), a.dtype)], 1); view['byteStride'] = rows.shape[1] * a.dtype.itemsize
        raw = rows.tobytes(); view['byteLength'] = len(raw); self.bin += raw + b'\0' * (-len(raw) % 4); self.j['bufferViews'].append(view)
        acc = dict(bufferView=len(self.j['bufferViews']) - 1, componentType=comp, count=len(a), type=kind)
        if normalized: acc['normalized'] = True
        if comp == 5126 and size == 3: acc['min'] = a.min(0).tolist(); acc['max'] = a.max(0).tolist()
        self.j['accessors'].append(acc); return len(self.j['accessors']) - 1
    def mesh(self, name, s, color, mark, extras=None):
        at = dict(POSITION=self.put(s['p'], 'VEC3'), NORMAL=self.put(np.round(s['n'] * 127).astype(np.int8), 'VEC3', True), COLOR_0=self.put(np.round(color[:, :3] * 255).astype(np.uint8), 'VEC3', True),
                  TEXCOORD_0=self.put(np.round(np.clip(np.column_stack([s['uv'][:, 0], 1 - s['uv'][:, 1]]), 0, 1) * 65535).astype(np.uint16), 'VEC2', True), JOINTS_0=self.put(s['j'], 'VEC4'), WEIGHTS_0=self.put(s['w'], 'VEC4', True),
                  _MARK=self.put(np.round(np.clip(mark, 0, 1) * 255).astype(np.uint8), 'VEC4', True))
        prim = dict(attributes=at, indices=self.put(s['tri'].ravel().astype(np.uint16 if len(s['p']) < 65535 else np.uint32), 'SCALAR', target=34963)); extras = dict(extras or {})
        if s['face']:
            prim['targets'] = []; scales = []
            for d in s['face'].values():
                k = max(float(np.abs(d).max()), 1e-6); scales.append(k); prim['targets'].append(dict(POSITION=self.put(np.round(d / k * 127).astype(np.int8), 'VEC3', True)))
            extras.update(targetNames=list(s['face']), scales=scales)
        self.j['meshes'].append(dict(name=name, primitives=[prim], extras=extras)); self.j['nodes'].append(dict(name=name, mesh=len(self.j['meshes']) - 1)); self.j['scenes'][0]['nodes'].append(len(self.j['nodes']) - 1)
    def write(self, path, facts=None):
        if facts: self.j['scenes'][0]['extras'] = facts
        self.j['buffers'] = [dict(byteLength=len(self.bin))]; t = json.dumps(self.j, separators=(',', ':'), default=float).encode(); t += b' ' * (-len(t) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(self.bin)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin))


def person(folder, pid, out, work):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=glob.glob(os.path.join(folder, 'Export', '*_facial.fbx'))[0])
    ob = next(o for o in bpy.data.objects if o.type == 'MESH'); arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    at = joints_of(arm); s, rest, M, B = plan(at); T = os.path.join(folder, 'Textures')
    find = lambda what: next(iter(glob.glob(os.path.join(T, f'*_{what}.tga'))), None)
    slots = {}
    for i, m in enumerate(ob.material_slots):
        n = m.material.name; slots['body' if 'body' in n else 'head' if 'head' in n else 'extra'] = i
    pics, kinds = {}, {}
    for k, i in slots.items():
        f = find(f'{k}_color') if k != 'extra' else (find('opacity_color') or find('helmet_color')); pics[i] = picture(f); kinds[k] = os.path.basename(f)
        if k != 'extra' or 'opacity' not in f: pics[i][..., 3] = 1
    size = {'body': 1024, 'head': 1024, 'extra': 512}
    for k, i in slots.items(): save(smaller(pics[i], size[k], size[k]), os.path.join(out, f'{pid}_{k}.webp'), 82)
    for k in slots:
        f = find(f'{k}_normal') if k != 'extra' else find('helmet_normal')
        if not f: continue
        n = picture(f); up, a, b = green_up(n); print('NORMAL', pid, k, 'green up' if up else 'green down', round(float(a), 4), round(float(b), 4))
        if not up: n[..., 1] = 1 - n[..., 1]
        n[..., 3] = 1; save(smaller(n, 1024 if k != 'extra' else 512, 1024 if k != 'extra' else 512), os.path.join(out, f'{pid}_{k}_n.webp'), 84)
    # everything the light version needs on one sheet: body | head | hair
    sheet = np.zeros((512, 1280, 4), np.float32); sheet[..., 3] = 1; place = {'body': (0, 512), 'head': (512, 512), 'extra': (1024, 256)}
    for k, i in slots.items(): x, q = place[k]; sheet[512 - q:512, x:x + q] = smaller(pics[i], q, q)
    save(sheet, os.path.join(out, f'{pid}_far.webp'), 80)

    full = corners(ob, FACE); g = Glb(); total = 0; tone = None
    def marks(sh):
        nonlocal tone
        c = sample(pics, sh); rgb = c[:, :3]; light = rgb.sum(1, keepdims=True) + 0.02; hue = rgb / light
        if tone is None:                                      # the skin's own color, from round the nose
            nose = at['MNose'] * s; d = np.linalg.norm(sh['p'] - nose, axis=1); k = np.argsort(d)[:120]; tone = (np.median(hue[k], 0), float(np.median(light[k])))
        skin = np.exp(-(np.linalg.norm(hue - tone[0], axis=1) / 0.055) ** 2) * np.clip((light[:, 0] / tone[1] - 0.35) / 0.25, 0, 1); hair = (sh['mat'] == slots.get('extra', -1)).astype(float)
        eye = np.clip(sh['eye'] * 1.5 - 0.5, 0, 1); return c, np.column_stack([skin * (1 - eye) * (1 - hair), eye, hair, np.zeros(len(c))])
    for k in ('head', 'body', 'extra'):
        if k not in slots: continue
        sh = shape(full, M, [slots[k]])
        if max(np.abs(d).max() for d in sh['face'].values()) < 5e-4: sh['face'] = {}
        c, mark = marks(sh); g.mesh(k, sh, c, mark, dict(alpha='opacity' in kinds[k])); total += len(sh['tri'])
    eyes = [(at['LEye'] * s).tolist(), (at['REye'] * s).tolist()]; top = float((full['P'][:, 1] * s).max())
    facts = dict(id=pid, size=round(0.84 / 0.895 / s, 4), rest=np.round(rest, 5).tolist(), bind=np.round(B.transpose(0, 2, 1).reshape(15, 16), 6).tolist(), eyes=eyes, top=top, nose=(at['MNose'] * s).tolist(), mouth=(at['MUpperLip'] * s).tolist(),
                 skin=[round(float(x), 3) for x in tone[0] * tone[1]], extra=('hair' if 'opacity' in kinds.get('extra', '') else 'solid') if 'extra' in slots else None, slots=[k for k in ('head', 'body', 'extra') if k in slots], triangles=total)
    g.write(os.path.join(out, f'{pid}.glb'))

    # the light version
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    ob.shape_key_clear(); [ob.modifiers.remove(m) for m in list(ob.modifiers)]
    d = ob.modifiers.new('fewer', 'DECIMATE'); d.ratio = min(1, 3400 / len(ob.data.loop_triangles or range(len(ob.data.polygons)))); bpy.ops.object.modifier_apply(modifier=d.name)
    low = shape(corners(ob, None), M, list(slots.values())); c, mark = marks(low); uv = np.clip(low['uv'], 0.002, 0.998); w = {'body': (0, 0, 0.4, 1), 'head': (0.4, 0, 0.4, 1), 'extra': (0.8, 0.5, 0.2, 0.5)}
    for k, i in slots.items(): m = low['mat'] == i; x, y, a, b = w[k]; uv[m] = uv[m] * [a, b] + [x, y]
    np.savez(os.path.join(work, f'{pid}.npz'), p=low['p'], n=low['n'], uv=uv, j=low['j'], w=low['w'], tri=low['tri'], c=c, mark=mark, facts=json.dumps(facts, default=float))
    print('PERSON', pid, 'full', total, 'light', len(low['tri']), 'scale', round(s, 4), 'top', round(top, 3))


def pack(out, work):
    g = Glb(); facts = {}
    for f in sorted(glob.glob(os.path.join(work, '*.npz'))):
        z = np.load(f); a = json.loads(str(z['facts'])); facts[a['id']] = a; s = {k: z[k] for k in ('p', 'n', 'uv', 'j', 'w', 'tri')}; s['face'] = {}; g.mesh(a['id'], s, z['c'], z['mark'])
    g.write(os.path.join(out, 'cast.glb'), dict(joints=NAMES, people=facts)); print('CAST', len(facts), os.path.getsize(os.path.join(out, 'cast.glb')))


def photo(pid, out, to=None, whole=False):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.join(out, f'{pid}.glb')); sc = bpy.context.scene; top = 0; eyes = []
    for o in bpy.data.objects:
        if o.type != 'MESH': continue
        k = o.name.split('.')[0]; m = bpy.data.materials.new(k); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(out, f'{pid}_{k}.webp'))
        nt.links.new(t.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.62
        if k == 'extra': nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        f = os.path.join(out, f'{pid}_{k}_n.webp')
        if os.path.exists(f): n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(f); n.image.colorspace_settings.name = 'Non-Color'; q = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n.outputs['Color'], q.inputs['Color']); nt.links.new(q.outputs['Normal'], b.inputs['Normal'])
        o.data.materials.clear(); o.data.materials.append(m); top = max(top, max((o.matrix_world @ v.co).z for v in o.data.vertices))
        if o.data.shape_keys and 'smile' in o.data.shape_keys.key_blocks: o.data.shape_keys.key_blocks['smile'].value = 0.45 * o.data.get('scales', [1] * 99)[9]
    def lamp(x, y, z, size, power, color):
        d = bpy.data.lights.new('l', 'AREA'); d.size = size; d.energy = power; d.color = color; l = bpy.data.objects.new('l', d); l.location = (x, y, z); l.rotation_euler = (Vector((0, 0, top - 0.2)) - l.location).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(l)
    lamp(-1.2, -1.6, top + 0.9, 1.0, 38, (1, 0.95, 0.88)); lamp(1.6, -1.2, top, 1.6, 12, (0.8, 0.88, 1)); lamp(0.9, 1.5, top + 0.6, 0.8, 45, (0.85, 0.92, 1))
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.32, 0.36, 0.44, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.5
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.lens = 70; aim = Vector((0, 0, top * 0.5 if whole else top - 0.24)); c.location = aim + (Vector((0.6, -4.2, 0.2)) if whole else Vector((0.22, -1.25, 0.04))); c.rotation_euler = (aim - c.location).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(c); sc.camera = c
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 40; sc.cycles.use_denoising = True; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = (360, 760) if whole else (288, 336)
    sc.view_settings.view_transform = 'AgX'; sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.quality = 84; sc.render.filepath = to or os.path.join(out, f'{pid}.webp'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    a = [os.path.abspath(x) if '/' in x or '\\' in x else x for x in sys.argv[sys.argv.index('--') + 1:]]
    if a[0] == 'person': person(*a[1:5])
    elif a[0] == 'pack': pack(*a[1:3])
    else: photo(a[1], a[2], a[3] if len(a) > 3 else None, len(a) > 3)
