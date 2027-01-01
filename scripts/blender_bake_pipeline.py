"""Bakes a model in Blender for the web: ambient occlusion, curvature, bounced
light, six-direction light probes, and three detail levels as GLB.

    blender -b --python scripts/blender_bake_pipeline.py -- MODEL [options]

MODEL is a .glb, .gltf, .fbx, .obj, .usd, .usda, .usdc or .usdz file, including
SimReady USD assets. Results go to public/models/<name>/. Scripts inside opened
files are never run: models are imported, and Python auto-run is switched off.
"""
import argparse
import json
import math
import os
import re
import sys

try:
    import bpy
    from mathutils import Vector
except ImportError:
    bpy = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AXES = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]  # three.js axes, Y up


def options(argv):
    p = argparse.ArgumentParser(prog="blender_bake_pipeline")
    p.add_argument("model")
    p.add_argument("--name", help="output folder name (default: the file's name)")
    p.add_argument("--size", type=int, default=4096, choices=[1024, 2048, 4096])
    p.add_argument("--samples", type=int, default=96)
    p.add_argument("--tile", type=int, default=512, help="render tile; smaller uses less memory")
    p.add_argument("--sky", default=os.path.join(ROOT, "public/skies/day/kloofendal_48d_partly_cloudy_puresky_4k.hdr"))
    p.add_argument("--probes", type=int, nargs=3, default=[6, 2, 6], metavar=("X", "Y", "Z"))
    p.add_argument("--gpu", action="store_true", help="use the graphics card if Cycles supports it")
    return p.parse_args(argv)


def safe_name(text):
    name = re.sub(r"[^a-z0-9_-]+", "-", text.lower()).strip("-")
    if not name:
        raise SystemExit("Give the output a name with letters or numbers: --name my-model")
    return name[:60]


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    kind = os.path.splitext(path)[1].lower()
    if kind in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif kind == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif kind == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif kind in (".usd", ".usda", ".usdc", ".usdz"):
        bpy.ops.wm.usd_import(filepath=path)  # applies the file's own metres-per-unit and up axis
    else:
        raise SystemExit(f"{kind or 'This file type'} is not supported.")
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and len(o.data.polygons)]
    if not meshes:
        raise SystemExit("There are no meshes in that file.")
    return meshes


def set_up(args):
    """Settings that stay inside 16 GB: tiles, no kept data, and light paths with limits."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    c = scene.cycles
    c.samples = args.samples
    c.use_adaptive_sampling = True
    c.use_auto_tile = True
    c.tile_size = args.tile
    c.max_bounces = 6
    c.diffuse_bounces = 4
    scene.render.use_persistent_data = False
    scene.render.threads_mode = "AUTO"
    c.device = "CPU"
    if args.gpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                if any(d.type == backend for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = d.type == backend
                    c.device = "GPU"
                    break
            except (TypeError, AttributeError):
                continue
    print(f"Cycles on {c.device}, {args.size}px, {args.samples} samples, {args.tile}px tiles")
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    if os.path.isfile(args.sky):
        env = nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(args.sky)
        links.new(env.outputs["Color"], nodes["Background"].inputs["Color"])
    else:
        nodes["Background"].inputs["Color"].default_value = (0.5, 0.65, 0.9, 1)


def join(meshes):
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def unwrap(obj):
    """A second UV set for baked maps, so the model's own textures stay as they are."""
    layer = obj.data.uv_layers.get("Bake") or obj.data.uv_layers.new(name="Bake")
    if layer is None:
        raise SystemExit("This model already has the most UV sets Blender allows.")
    obj.data.uv_layers.active = layer
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(obj, kind, args, folder, name, **how):
    size = args.size
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=kind == "DIFFUSE")
    image.colorspace_settings.name = "Non-Color" if kind != "DIFFUSE" else "Linear Rec.709"
    added = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat:
            continue
        mat.use_nodes = True
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.nodes.active = node
        added.append((mat, node))
    bpy.ops.object.bake(type=kind, margin=8, use_clear=True, uv_layer="Bake", **how)
    path = os.path.join(folder, f"{name}.{'hdr' if kind == 'DIFFUSE' else 'png'}")
    image.filepath_raw = path
    image.file_format = "HDR" if kind == "DIFFUSE" else "PNG"
    image.save()
    for mat, node in added:
        mat.node_tree.nodes.remove(node)
    bpy.data.images.remove(image)  # free it before the next one
    print("Wrote", path)


def bake_curvature(obj, args, folder):
    """Edges light, hollows dark, from Cycles' own pointiness, baked as emission."""
    mat = bpy.data.materials.new("Curvature")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    geo, ramp = nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeValToRGB")
    glow, out = nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeOutputMaterial")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.42, 0.58
    links.new(geo.outputs["Pointiness"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], glow.inputs["Color"])
    links.new(glow.outputs["Emission"], out.inputs["Surface"])
    kept = [s.material for s in obj.material_slots]
    for s in obj.material_slots:
        s.material = mat
    bake(obj, "EMIT", args, folder, "curvature")
    for s, m in zip(obj.material_slots, kept):
        s.material = m
    bpy.data.materials.remove(mat)


def bake_probes(obj, args, folder):
    """Bounced light and open sky seen from a grid of points, in the layout the web engine reads."""
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    low = [min(c[i] for c in corners) for i in range(3)]
    high = [max(c[i] for c in corners) for i in range(3)]
    pad = max(high[i] - low[i] for i in range(3)) * 0.25 + 0.1
    # Blender is Z up; three.js is Y up: (x, y, z) -> (x, z, -y).
    lo = [low[0] - pad, max(0.05, low[2]), -high[1] - pad]
    hi = [high[0] + pad, high[2] + pad, -low[1] + pad]
    nx, ny, nz = (max(1, min(32, n)) for n in args.probes)
    sun = Vector((0.55474, -0.37748, 0.74147)).normalized()  # the sun in the sky picture, in Blender's axes
    rays = []
    for i in range(64):
        y = 1 - (2 * i + 1) / 64
        r, a = math.sqrt(1 - y * y), i * 2.399963229728653
        rays.append((math.cos(a) * r, y, math.sin(a) * r))

    def albedo(hit, index):
        slots = hit.material_slots
        face = hit.data.polygons[index].material_index if index < len(hit.data.polygons) else 0
        mat = slots[face].material if face < len(slots) else None
        return list(mat.diffuse_color[:3]) if mat else [0.5, 0.5, 0.5]

    data = [0.0] * (nx * ny * nz * 24)
    for y in range(ny):
        for z in range(nz):
            for x in range(nx):
                at = [lo[i] + (hi[i] - lo[i]) * (k / (n - 1) if n > 1 else 0.5) for i, (k, n) in enumerate([(x, nx), (y, ny), (z, nz)])]
                origin, seen = Vector((at[0], -at[2], at[1])), []
                for d in rays:
                    hit, point, normal, index, thing, _ = scene.ray_cast(depsgraph, origin, Vector((d[0], -d[2], d[1])))
                    if not hit:
                        seen.append((0, 0, 0, 1))
                        continue
                    facing = max(0.0, normal.dot(sun))
                    lit = facing and not scene.ray_cast(depsgraph, point + normal * 0.01, sun)[0]
                    light = (4 * facing / math.pi if lit else 0) + 0.16 * (normal.z * 0.5 + 0.5)
                    seen.append((*(c * light for c in albedo(thing, index)), 0))
                for face, axis in enumerate(AXES):
                    total, weight = [0.0] * 4, 0.0
                    for d, s in zip(rays, seen):
                        w = max(0.0, sum(a * b for a, b in zip(d, axis)))
                        weight += w
                        total = [t + v * w for t, v in zip(total, s)]
                    start = ((y * 6 + face) * nz + z) * nx * 4 + x * 4
                    data[start:start + 4] = [round(t / weight, 5) for t in total]
    path = os.path.join(folder, "probes.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"grid": [nx, ny, nz], "min": lo, "max": hi, "data": data}, f, separators=(",", ":"))
    print("Wrote", path)


def export_levels(obj, folder):
    """LOD0 as made, LOD1 at 40% and LOD2 at 12% of its triangles."""
    for level, ratio in enumerate((1, 0.4, 0.12)):
        bpy.ops.object.select_all(action="DESELECT")
        copy = obj.copy()
        copy.data = obj.data.copy()
        bpy.context.collection.objects.link(copy)
        copy.select_set(True)
        bpy.context.view_layer.objects.active = copy
        if ratio < 1:
            mod = copy.modifiers.new("Simplify", "DECIMATE")
            mod.ratio = ratio
        path = os.path.join(folder, f"lod{level}.glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_draco_mesh_compression_enable=False)
        bpy.data.objects.remove(copy)
        print("Wrote", path)


def main():
    if bpy is None:
        raise SystemExit("Run this with Blender:\n  blender -b --python scripts/blender_bake_pipeline.py -- MODEL")
    args = options(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    source = os.path.abspath(args.model)
    if not os.path.isfile(source):
        raise SystemExit(f"Cannot find {source}")
    folder = os.path.join(ROOT, "public", "models", safe_name(args.name or os.path.splitext(os.path.basename(source))[0]))
    meshes = load(source)
    os.makedirs(folder, exist_ok=True)
    set_up(args)
    obj = join(meshes)
    if not any(s.material for s in obj.material_slots):
        obj.data.materials.append(bpy.data.materials.new("Plain"))
    unwrap(obj)
    bake(obj, "AO", args, folder, "ao")
    bake(obj, "DIFFUSE", args, folder, "bounce", pass_filter={"INDIRECT"})
    bake_curvature(obj, args, folder)
    bake_probes(obj, args, folder)
    export_levels(obj, folder)
    print("Done:", folder)


if __name__ == "__main__":
    main()
