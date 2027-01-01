"""Gets downloaded Poly Haven models ready for baking: right size, origin at the
base, and few enough triangles for a browser.

    blender -b --factory-startup --python scripts/prepare_props.py -- NAME SOURCE.glb OUT.glb

Then bake the result with scripts/blender_bake_pipeline.py.
"""
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

# Triangles to keep and largest texture side, by asset.
PLAIN = {
    "covered_car": (12600, 2048), "street_lamp_01": (7000, 2048), "boulder_01": (27000, 2048), "rock_moss_set_01": (24000, 2048),
    "plastic_crate_03": (6000, 1024), "fire_hydrant": (5000, 1024), "metal_trash_can": (6000, 1024), "exterior_aircon_unit": (3500, 1024),
}
KIT = "modular_urban_apartments_facade"
# Each piece: its corner in the kit's layout, and the triangles to keep (None keeps all).
PIECES = {
    "wall_standard_standard_01": ((-3, 0, 0), None), "wall_pier_corner_01": ((-20, 0, 0), None),
    "wall_window_centered_small_01": ((12, 0, 4), None), "window_centered_small_01": ((12, 0, 4), None),
    "wall_window_centered_double_02": ((16, 0, 8), None), "window_centered_double_02": ((16, 0, 8), None),
    "wall_window_centered_large_02": ((8, 0, 8), None), "window_centered_large_02": ((8, 0, 8), None),
    "wall_door_centered_small_01": ((12, 0, 0), None), "door_centered_small_01": ((12, 0, 0), None),
    "wall_door_centered_large_01": ((8, 0, 0), None), "door_centered_large_01": ((8, 0, 0), None),
    "cornice_standard_standard_01": ((-3, 0, 3.4), None), "cornice_pier_corner_01": ((-20, 0, 3.4), None),
    "crown_standard_standard_01": ((-3, 0, 4), 300), "crown_pier_corner_01": ((-20, 0, 4), 300),
}


def tris(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def modify(o, kind, **settings):
    m = o.modifiers.new("m", kind)
    for k, v in settings.items():
        setattr(m, k, v)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)


def thin(o, keep):
    if keep and tris(o) > keep:
        modify(o, "DECIMATE", ratio=keep / tris(o))


def flatten(o):
    """Wall panels are flat but densely cut; merge what lies in one plane, keeping the picture's seams."""
    modify(o, "DECIMATE", decimate_type="DISSOLVE", angle_limit=0.01, delimit={"UV", "MATERIAL"})


def shrink_images(limit):
    for i in bpy.data.images:
        if max(i.size) > limit:
            k = limit / max(i.size)
            i.scale(int(i.size[0] * k), int(i.size[1] * k))
            i.pack()


def thin_leaves(o, slot, share, grow):
    """Keeps an even share of whole leaves and makes each a little larger, so the crown stays full."""
    me = o.data
    me.calc_loop_triangles()
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    tri = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get("vertices", tri)
    tri = tri.reshape(-1, 3)
    mat = np.empty(len(me.loop_triangles), np.int32)
    me.loop_triangles.foreach_get("material_index", mat)
    leaf = tri[mat == slot]
    label = np.arange(n)
    while True:  # every point takes the smallest number in its leaf
        low = label[leaf].min(axis=1)
        new = label.copy()
        for k in range(3):
            np.minimum.at(new, leaf[:, k], low)
        if (new == label).all():
            break
        label = new
    used = np.unique(leaf)
    ids, back = np.unique(label[used], return_inverse=True)
    print("leaves:", len(ids), "triangles each:", round(len(leaf) / len(ids), 1))
    rng = np.random.default_rng(4)
    keep = rng.random(len(ids)) < share
    count = np.bincount(back)
    mid = np.stack([np.bincount(back, co[used, k]) / count for k in range(3)], 1)
    co[used] = mid[back] + (co[used] - mid[back]) * grow
    me.vertices.foreach_set("co", co.ravel())
    drop = np.zeros(n, bool)
    drop[used] = ~keep[back]
    import bmesh
    b = bmesh.new()
    b.from_mesh(me)
    b.verts.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[b.verts[i] for i in np.flatnonzero(drop)], context="VERTS")
    b.to_mesh(me)
    b.free()


def split(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    return list(bpy.context.selected_objects)


def main():
    name, source, out = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in meshes:
        world = o.matrix_world.copy()
        o.parent = None
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(world)
        o.matrix_world = Matrix()
    if name == KIT:
        for o in meshes:
            if o.name not in PIECES:
                bpy.data.objects.remove(o)
                continue
            corner, keep = PIECES[o.name]
            o.data.transform(Matrix.Translation(-Vector(corner)))
            o.location = corner
            if o.name.startswith("wall_"):
                flatten(o)
            thin(o, keep)
            if o.name.startswith("window_"):  # a light copy for upper floors and side walls
                far = o.copy()
                far.data = o.data.copy()
                far.name = "far_" + o.name
                bpy.context.scene.collection.objects.link(far)
                far.location.y += 30
                thin(far, 150)
        shrink_images(2048)
    elif name == "jacaranda_tree":
        o = meshes[0]
        slot = [m.name for m in o.data.materials].index("jacaranda_tree_leaves")
        thin_leaves(o, slot, 0.16, 1.9)
        thin_leaves(o, [m.name for m in o.data.materials].index("jacaranda_tree_branches"), 0.35, 1)
        for p in split(o):
            kind = p.data.materials[0].name.rsplit("_", 1)[1]
            p.name = kind
            thin(p, {"leaves": 42000, "branches": 12000, "trunk": 7000}[kind])
        shrink_images(1024)
    else:
        keep, size = PLAIN[name]
        for o in [o for o in meshes if "rust" in o.name or "aged" in o.name]:  # the same thing again, weathered
            meshes.remove(o)
            bpy.data.objects.remove(o)
        total = sum(tris(o) for o in meshes)
        if total > keep:
            for o in meshes:
                modify(o, "DECIMATE", ratio=keep / total)
        pts = np.array([c for o in meshes for c in o.bound_box])
        shift = Matrix.Translation((-(pts[:, 0].min() + pts[:, 0].max()) / 2, -(pts[:, 1].min() + pts[:, 1].max()) / 2, -pts[:, 2].min()))
        if name != "rock_moss_set_01":
            for o in meshes:
                o.data.transform(shift)
        else:  # a set of rocks: each one stands on its own base, spread out for the bake
            for i, o in enumerate(meshes):
                p = np.array([list(c) for c in o.bound_box])
                o.data.transform(Matrix.Translation((-(p[:, 0].min() + p[:, 0].max()) / 2, -(p[:, 1].min() + p[:, 1].max()) / 2, -p[:, 2].min())))
                o.location = (i * 9, 0, 0)
        shrink_images(size)
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            print("PART", o.name, tris(o), [round(v, 2) for v in o.dimensions])
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_apply=False)


main()
