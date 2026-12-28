#!/usr/bin/env python3
"""Compiles the ICT-FaceKit Light Stage scans into one web-ready actor head.

Every point of the face, mouth, eyes, tearline and lashes comes from the scan files. Nothing here
sculpts or invents a face: the script blends scanned identities, splits the head into materials,
turns the 53 scanned expressions and nine face-shape sliders into morph targets, measures how the skin stretches in them, and
packs it all small. The shirt is the scanned neck and shoulders, moved outwards by a few millimetres.
The colour, pore and wrinkle pictures are painted here (the light scan release has none) unless
--textures-dir points at scanned ones.

    python scripts/build_actor_glb.py
    python scripts/build_actor_glb.py --identity-weights 0.8,-0.4,1.1
    python scripts/build_actor_glb.py --textures-dir path/to/maps     (albedo, normal, roughness, ao)

Needs numpy, scipy, trimesh, pygltflib, pillow, and Node.js for the encoders.
"""
import argparse
import json
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import pygltflib
import trimesh
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
SCANS = ROOT / "assets/scans/ICT-FaceKit/FaceXModel"
VERTS = 26719
SKIN_END, SOCKET_END, MOUTH_END = 11248, 14062, 21451       # first vertex after each section
CM = 0.01                                                   # the scans are in centimetres, glTF in metres
FACE_SHARE = 0.75                                           # the face gets this much of the skin picture's width
# how many triangles each part may use at each level of detail
BUDGET = {
    "Skin": (16600, 7900, 3300), "Cavity": (1100, 350, 120), "Mouth": (2800, 900, 300), "Iris": (900, 450, 200),
    "Cornea": (900, 500, 220), "Tearline": (600, 300, 0), "EyeShadow": (512, 256, 128), "Lashes": (2160, 1080, 360), "Shirt": (700, 350, 150),
}
# the expressions behind each kind of wrinkle
WRINKLES = {
    "raise": ["browInnerUp_L", "browInnerUp_R", "browOuterUp_L", "browOuterUp_R"],
    "furrow": ["browDown_L", "browDown_R", "noseSneer_L", "noseSneer_R"],
    "squint": ["eyeSquint_L", "eyeSquint_R", "cheekSquint_L", "cheekSquint_R", "mouthSmile_L", "mouthSmile_R"],
    "frown": ["mouthFrown_L", "mouthFrown_R", "mouthShrugLower", "mouthPucker"],
}


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


# ------------------------------------------------------------------ reading


def read_points(path):
    rows = [line.split()[1:4] for line in open(path, encoding="utf8") if line.startswith("v ")]
    points = np.array(rows, dtype=np.float64)
    if points.shape != (VERTS, 3):
        raise SystemExit(f"{path} is not a FaceKit mesh: {points.shape}")
    return points


def read_neutral(path):
    points, uvs, faces = [], [], []
    for line in open(path, encoding="utf8"):
        if line.startswith("v "):
            points.append(line.split()[1:4])
        elif line.startswith("vt "):
            uvs.append(line.split()[1:3])
        elif line.startswith("f "):
            c = [[int(n) - 1 for n in w.split("/")[:2]] for w in line.split()[1:]]
            faces += [(c[0], c[i], c[i + 1]) for i in range(1, len(c) - 1)]
    return np.array(points, dtype=np.float64), np.array(uvs, dtype=np.float64), np.array(faces, dtype=np.int64)


def get_scans():
    if (SCANS / "generic_neutral_mesh.obj").exists():
        return
    print("Fetching the scans (about 230 MB)")
    subprocess.run(["git", "clone", "--depth", "1", "https://github.com/USC-ICT/ICT-FaceKit.git", str(SCANS.parent)], check=True)


def asymmetry(points):
    """Average distance in millimetres between the skin and its own mirror image."""
    skin = points[:9409] - [np.median(points[:9409, 0]), 0, 0]
    return float(cKDTree(skin * [-1, 1, 1]).query(skin)[0].mean() * 10)


# What each face-shape slider measures between landmarks (weight, landmark, axis), and how far it goes, in centimetres.
SHAPES = {
    "jawWidth": ([(1, 12, 0), (-1, 4, 0)], 0.75),
    "cheekbones": ([(1, 14, 0), (-1, 2, 0)], 0.65),
    "chinLength": ([(1, 57, 1), (-1, 8, 1)], 0.40),
    "chinForward": ([(1, 8, 2), (-0.5, 48, 2), (-0.5, 54, 2)], 0.40),
    "browRidge": ([(0.5, 21, 2), (0.5, 22, 2), (0.5, 19, 2), (0.5, 24, 2), (-1, 27, 2), (-0.5, 36, 2), (-0.5, 45, 2)], 0.28),
    "noseWidth": ([(1, 35, 0), (-1, 31, 0)], 0.35),
    "noseLength": ([(1, 27, 1), (-1, 33, 1)], 0.35),
    "noseForward": ([(1, 30, 2), (-0.5, 31, 2), (-0.5, 35, 2)], 0.28),
    "lipFullness": ([(1, 51, 1), (-1, 57, 1)], 0.30),
}


def face_shapes(people, landmarks):
    """One movement per slider: the smallest mix of the 100 scanned people that changes one measurement while the
    eyes stay put, the middle stays in the middle and the other measurements hardly change."""
    n = len(people)
    rows = np.array([sum(w * people[:, landmarks[i], axis] for w, i, axis in parts) for parts, _ in SHAPES.values()])
    still = people[:, np.r_[21451:24591:9, 24591:VERTS:5]].reshape(n, -1).T
    middle = people[:, landmarks[[8, 27, 30, 33, 51, 57]], 0].T
    quiet = np.eye(n) * 0.004 + still.T @ still / len(still) * 40 + middle.T @ middle * 2
    out = []
    for k, (name, (_, reach)) in enumerate(SHAPES.items()):
        others = np.delete(rows, k, 0)
        w = np.linalg.solve(quiet + others.T @ others * 0.6, rows[k])
        w *= reach / (rows[k] @ w)
        moved = np.einsum("i,ijk->jk", w, people)
        eye = np.linalg.norm(moved[21451:24591], axis=1).max() * 10
        print(f"  {name:12s} {reach * 10:.1f} mm, most of one person {np.abs(w).max():.2f}, furthest point {np.linalg.norm(moved[:SOCKET_END], axis=1).max() * 10:.1f} mm, eyes {eye:.2f} mm")
        out.append(moved)
    return np.stack(out)


# ------------------------------------------------------------------ measuring


def normals(points, tris):
    face = np.cross(points[tris[:, 1]] - points[tris[:, 0]], points[tris[:, 2]] - points[tris[:, 0]])
    out = np.zeros_like(points)
    for k in range(3):
        for axis in range(3):
            out[:, axis] += np.bincount(tris[:, k], face[:, axis], len(points))
    return unit(out)


def spread(values, edges, times, count):
    """Averages a per-point value with its neighbours."""
    n = np.bincount(edges.ravel(), minlength=count) + 1.0
    for _ in range(times):
        total = values + np.bincount(edges[:, 0], values[edges[:, 1]], count) + np.bincount(edges[:, 1], values[edges[:, 0]], count)
        values = total / n
    return values


def tension(neutral, deltas, edges):
    """How much the skin around each point is squeezed and stretched, 0 to 1."""
    moved = neutral + deltas
    before = np.linalg.norm(neutral[edges[:, 0]] - neutral[edges[:, 1]], axis=1)
    after = np.linalg.norm(moved[edges[:, 0]] - moved[edges[:, 1]], axis=1)
    strain = after / np.maximum(before, 1e-6) - 1
    n = np.maximum(np.bincount(edges.ravel(), minlength=len(neutral)), 1)
    each = lambda v: (np.bincount(edges[:, 0], v, len(neutral)) + np.bincount(edges[:, 1], v, len(neutral))) / n
    squeeze, stretch = each(np.maximum(-strain, 0)), each(np.maximum(strain, 0))
    return [np.clip(spread(v, edges, 2, len(neutral)) / 0.16, 0, 1) for v in (squeeze, stretch)]


def sky_visibility(points, tris, norm, directions=72, grid=170):
    """Ambient occlusion: how much of the open air each point can see."""
    rng = np.random.default_rng(3)
    a, b, c = points[tris[:, 0]], points[tris[:, 1]], points[tris[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    pick = rng.choice(len(tris), 260000, p=area / area.sum())
    r1, r2 = np.sqrt(rng.random(len(pick)))[:, None], rng.random(len(pick))[:, None]
    cloud = a[pick] * (1 - r1) + b[pick] * r1 * (1 - r2) + c[pick] * r1 * r2
    i = np.arange(directions) + 0.5
    polar, turn = np.arccos(1 - 2 * i / directions), np.pi * (1 + 5 ** 0.5) * i
    seen, total = np.zeros(len(points)), np.zeros(len(points))
    for d in np.stack([np.cos(turn) * np.sin(polar), np.cos(polar), np.sin(turn) * np.sin(polar)], 1):
        side = unit(np.cross(d, [0.13, 1, 0.07]))
        frame = np.stack([side, np.cross(d, side)], 1)
        lo = (cloud @ frame).min(0)
        size = np.ptp(cloud @ frame, axis=0).max() / (grid - 1)
        cell = lambda p: np.clip(((p @ frame - lo) / size).astype(int), 0, grid - 1) @ [grid, 1]
        depth = np.full(grid * grid, -1e9)
        np.maximum.at(depth, cell(cloud), cloud @ d)
        weight = np.maximum(norm @ d, 0)
        seen += weight * (points @ d > depth[cell(points)] - 0.55)
        total += weight
    return seen / np.maximum(total, 1e-6)


# ------------------------------------------------------------------ painting


def raster(uv, tris, values, width, height):
    """Spreads values from the mesh corners over the picture. Returns the picture and which pixels are covered."""
    out = np.zeros((height, width, values.shape[1]), np.float32)
    hit = np.zeros((height, width), bool)
    px = uv * [width, height] - 0.5
    for t in tris:
        a, b, c = px[t]
        x0, y0 = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), [width - 1, height - 1])
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if x1 < x0 or y1 < y0 or abs(area) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        wb = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / area
        wc = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / area
        wa = 1 - wb - wc
        inside = (wa >= -1e-3) & (wb >= -1e-3) & (wc >= -1e-3)
        if inside.any():
            v = values[t]
            out[gy[inside], gx[inside]] = wa[inside, None] * v[0] + wb[inside, None] * v[1] + wc[inside, None] * v[2]
            hit[gy[inside], gx[inside]] = True
    return out, hit


def bleed(picture, hit):
    """Fills the gaps between islands with the nearest colour, so mipmaps do not pull in black."""
    at = ndimage.distance_transform_edt(~hit, return_distances=False, return_indices=True)
    return picture[at[0], at[1]]


def height_to_normal(height, point, hit):
    """glTF tangent-space normals (green up) from a height in centimetres, whatever the picture's stretch."""
    def step(axis):
        d = np.linalg.norm(np.gradient(point, axis=axis), axis=-1)
        ok = hit & ndimage.binary_erosion(hit, iterations=2)
        return np.where(ok, np.clip(d, 0.004, 0.2), 0.03)
    x, y = -np.gradient(height, axis=1) / step(1), np.gradient(height, axis=0) / step(0)
    x, y = [np.where(hit, np.clip(v, -1.2, 1.2), 0) for v in (x, y)]
    return np.stack([x, y], -1) / np.sqrt(1 + x * x + y * y)[..., None]


def noise(shape, sigma, seed):
    n = ndimage.gaussian_filter(np.random.default_rng(seed).standard_normal(shape).astype(np.float32), sigma, mode="wrap")
    return n / n.std()


def line_distance(p, line):
    """Distance from each pixel to a line of points, and how far along it is (0 to 1)."""
    best, along = np.full(p.shape[:2], 1e9), np.zeros(p.shape[:2])
    for i in range(len(line) - 1):
        a, d = line[i], line[i + 1] - line[i]
        t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
        dist = np.linalg.norm(p - a - t[..., None] * d, axis=-1)
        near = dist < best
        best[near], along[near] = dist[near], ((i + t) / (len(line) - 1))[near]
    return best, along


def paint_skin(point, hit, ao, marks, size):
    """Colour, roughness and fine relief for the skin, placed by the scan's own 68 face landmarks."""
    x, y, z = point[..., 0], point[..., 1], point[..., 2]
    shape = hit.shape
    fine, blotch, broad = noise(shape, 1.2, 1), noise(shape, 7, 2), noise(shape, 36, 3)
    near = lambda at, r: np.exp(-((point - np.asarray(at)) ** 2).sum(-1) / (r * r))
    skin = np.array([0.80, 0.605, 0.50]) * np.ones(shape + (3,))
    red = np.array([0.80, 0.42, 0.36])
    flush = 0.40 * near(marks[30], 1.7) + 0.16 * near(marks[27], 1.2)
    for s, ear in ((-1, marks[0]), (1, marks[16])):
        flush += 0.30 * near([s * 4.6, marks[30][1], marks[30][2] - 4.2], 2.6) + 0.28 * near(ear + [s * 0.9, 0.2, -1.4], 3.0)
    flush += 0.16 * near(marks[8], 1.8)
    flush = np.clip(flush * (1 + 0.16 * blotch) + 0.035 * blotch + 0.03 * broad, 0, 0.75)[..., None]
    skin = skin * (1 - flush) + red * flush
    for eye in (marks[36:42], marks[42:48]):                                  # thinner, darker skin round the eyes
        shade = 0.24 * np.exp(-(((point - eye.mean(0)) / [2.5, 1.25, 2.2]) ** 2).sum(-1))[..., None]
        skin = skin * (1 - shade) + np.array([0.56, 0.37, 0.345]) * shade
    # lips: between the outer and inner landmark rings
    ring = lambda ids: np.array([marks[i] for i in ids])
    upper = np.maximum(0, 0.52 - np.minimum(line_distance(point, (ring([48, 49, 50, 51, 52, 53, 54]) + ring([60, 61, 61, 62, 63, 63, 64])) / 2)[0], 9))
    lower = np.maximum(0, 0.60 - np.minimum(line_distance(point, (ring([48, 59, 58, 57, 56, 55, 54]) + ring([60, 67, 67, 66, 65, 65, 64])) / 2)[0], 9))
    lips = smooth(0.04, 0.26, np.maximum(upper, lower) + 0.02 * blotch)
    skin = skin * (1 - 0.74 * lips[..., None]) + np.array([0.665, 0.335, 0.315]) * (0.74 * lips[..., None])
    # close-cropped hair on the scalp
    hairline = np.interp(z, [-9, -3, 1.5, 4, 6.5, 8.6, 13], [-6, -4, 3.6, 6.2, 8.3, 9.4, 9.8]) + 0.25 * broad + 0.12 * blotch
    scalp = smooth(-0.35, 0.9, y - hairline) 
    for s in (-1, 1):                                                         # no hair on the ears, which stand out from the head
        side = hit & (s * x > np.percentile(np.abs(x[hit & (y > 0) & (y < 6)]), 99) - 0.6) & (np.abs(y - marks[0][1]) < 5)
        ear = point[side].mean(0) if side.any() else marks[0 if s < 0 else 16]
        scalp = scalp * (1 - np.clip(3.2 * np.exp(-(((point - ear + [s * 0.5, 0, 0]) / [1.5, 2.9, 1.9]) ** 2).sum(-1)), 0, 1))
    stubble = np.clip(0.60 + 0.20 * fine, 0.2, 1) * scalp
    skin = skin * (1 - stubble[..., None]) + np.array([0.20, 0.155, 0.135]) * stubble[..., None]
    jaw = smooth(-1.6, -3.4, y) * smooth(-10.6, -7.8, y) * smooth(2, 6, z) * (1 - lips) * np.clip(0.075 + 0.035 * fine, 0, 0.25)
    skin = skin * (1 - jaw[..., None]) + np.array([0.33, 0.28, 0.27]) * jaw[..., None]
    skin *= (1 + 0.016 * fine + 0.022 * blotch + 0.02 * broad)[..., None]
    skin *= (0.80 + 0.20 * smooth(0.15, 0.75, ao))[..., None] ** np.array([0.6, 1.1, 1.2])
    # eyebrows and a few freckles, drawn as single hairs between points on the scanned skin
    rng = np.random.default_rng(11)
    rows, cols = np.nonzero(hit)
    tree = cKDTree(point[rows, cols])
    sheet = Image.new("L", (shape[1], shape[0]), 0)
    pen = ImageDraw.Draw(sheet)
    for brow, s in ((marks[17:22][::-1], -1), (marks[22:27], 1)):             # from the nose outwards
        for _ in range(760):
            t = rng.beta(1.25, 1.15)
            i = min(int(t * 4), 3)
            root = brow[i] + (brow[i + 1] - brow[i]) * (t * 4 - i)
            thick = 0.30 * (1 - 0.74 * t) * (0.45 + 0.55 * smooth(0, 0.22, t))
            root = root + [rng.normal(0, 0.10), rng.uniform(-1, 1) * thick - 0.02, 0]
            lean = np.radians(np.interp(t, [0, 0.35, 1], [72, 38, -12]) + rng.normal(0, 9))
            tip = root + np.array([s * np.cos(lean), np.sin(lean), 0]) * rng.uniform(0.22, 0.48)
            ends = tree.query([root, (root + tip) / 2, tip])[1]
            path = [(int(cols[k]), int(rows[k])) for k in ends]
            if max(abs(path[0][0] - path[2][0]), abs(path[0][1] - path[2][1])) < size / 16:
                pen.line(path, fill=int(rng.uniform(70, 200) * (0.55 + 0.45 * smooth(0, 0.2, t))), width=max(1, size // 1024))
    brows = ndimage.gaussian_filter(np.asarray(sheet, np.float32) / 255, 0.55 * size / 2048)
    brows = np.clip(brows + 0.35 * ndimage.gaussian_filter(brows, 5 * size / 2048), 0, 0.92)
    skin = skin * (1 - brows[..., None]) + np.array([0.165, 0.115, 0.09]) * brows[..., None]
    for _ in range(70):
        k = rng.integers(len(rows))
        if point[rows[k], cols[k], 2] > 5 and 9 > point[rows[k], cols[k], 1] > -6:
            r = rng.uniform(1.0, 2.2) * size / 2048
            y0, x0 = rows[k], cols[k]
            ys, xs = slice(max(0, y0 - 8), y0 + 9), slice(max(0, x0 - 8), x0 + 9)
            gy, gx = np.mgrid[ys, xs][:, :skin[ys, xs].shape[0], :skin[ys, xs].shape[1]]
            skin[ys, xs] *= 1 - 0.16 * np.exp(-((gy - y0) ** 2 + (gx - x0) ** 2) / (2 * r * r))[..., None]
    # oilier down the middle of the face, moist lips, dry elsewhere
    middle = np.clip(0.8 * near(marks[30], 2.2) + 0.7 * near(marks[27] + [0, 4, 0], 3.0) + 0.4 * near(marks[8], 1.8), 0, 1)
    rough = np.clip(0.80 - 0.15 * middle - 0.24 * lips + 0.10 * scalp + 0.025 * blotch, 0.3, 1)
    creases = 0.006 * lips * np.sin(x * 26 + 1.4 * blotch) + 0.0012 * fine * (1 - lips) + 0.004 * blotch * (1 - lips) * 0.5 + 0.004 * brows
    return np.clip(skin, 0.02, 0.98), rough, creases, lips


def paint_wrinkles(point, marks, lips):
    """Two sets of folds (raise + squint, furrow + frown). Where and when they show is decided by the measured tension."""
    x, y, z = point[..., 0], point[..., 1], point[..., 2]
    shape = x.shape
    warp, small = noise(shape, 30, 5), noise(shape, 9, 6)
    def folds(phase, sharp=5):                                                # narrow valleys between soft rolls
        return -np.exp(sharp * (np.cos(phase * 2 * np.pi) - 1))
    raised = 0.050 * folds((y - marks[19][1] - 0.05 * x * x * 0.4 + 0.14 * warp + 0.04 * small) / 0.92) * smooth(marks[19][1] - 0.2, marks[19][1] + 0.9, y)
    corner = np.where(x[..., None] < 0, marks[36], marks[45])
    dx, dy = np.abs(x) - np.abs(corner[..., 0]), y - corner[..., 1]
    crow = 0.034 * folds(np.arctan2(dy, dx + 0.7) / 0.36 + 0.08 * warp + 0.03 * small) * smooth(-0.1, 0.6, dx) * smooth(4.2, 2.0, np.hypot(dx, dy))
    under = 0.020 * folds((np.hypot(np.abs(x) - 3.1, y - marks[41][1] - 1.7) + 0.05 * small) / 0.42) * smooth(marks[41][1], marks[41][1] - 0.4, y) * smooth(marks[41][1] - 2.0, marks[41][1] - 1.0, y)
    mouth = np.where(x[..., None] < 0, marks[48], marks[54])
    out = np.hypot(np.abs(x) - np.abs(mouth[..., 0]) + 1.6, (y - mouth[..., 1]) * 0.8)
    smile = 0.040 * folds((out - 2.4 + 0.10 * warp) / 1.15) * smooth(0.0, 0.7, np.abs(x) - np.abs(mouth[..., 0])) * smooth(3.4, 2.0, np.abs(x) - np.abs(mouth[..., 0])) * smooth(1.5, -0.5, y)
    frown_lines = 0.055 * folds((np.abs(x) - 0.62 + 0.08 * warp) / 1.5, 9) * smooth(1.9, 0.9, np.abs(x)) * smooth(marks[27][1] - 0.4, marks[27][1] + 1.0, y) * smooth(marks[21][1] + 3.0, marks[21][1] + 1.0, y)
    bridge = 0.026 * folds((y + 0.05 * warp) / 0.5) * np.exp(-((np.stack([x, y - marks[27][1], z - marks[27][2]], -1) / [1.4, 1.1, 2]) ** 2).sum(-1))
    chin = 0.030 * (noise(shape, 11, 8) * 0.35) * np.exp(-(((point - marks[8] - [0, 0.9, 0]) / [2.0, 1.4, 2]) ** 2).sum(-1))
    marionette = 0.045 * folds((np.abs(x) - np.abs(mouth[..., 0]) - 0.35 + 0.22 * (y - mouth[..., 1]) + 0.05 * warp) / 1.6, 9) * smooth(0.2, -0.6, y - mouth[..., 1]) * smooth(-3.4, -1.8, y - mouth[..., 1])
    keep = 1 - lips
    return (raised + crow + under + smile) * keep, (frown_lines + bridge + chin + marionette) * keep


def paint_pores(size=512, seed=4):
    """A tile of skin about 2 cm wide: pores of many sizes and the fine lattice of lines between them."""
    rng = np.random.default_rng(seed)
    dots = np.zeros((size, size), np.float32)
    at = rng.integers(0, size, (2600, 2))
    np.add.at(dots, (at[:, 0], at[:, 1]), rng.uniform(0.3, 1, len(at)))
    pits = ndimage.gaussian_filter(dots, 2.6, mode="wrap")
    far = np.concatenate([at + [i * size, j * size] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    d = cKDTree(far).query(np.stack(np.mgrid[:size, :size], -1).reshape(-1, 2), k=2)[0].reshape(size, size, 2)
    lattice = np.exp(-(d[..., 1] - d[..., 0]) / 1.6)
    height = -1.0 * pits / pits.max() - 0.22 * ndimage.gaussian_filter(lattice, 1, mode="wrap") + 0.05 * noise((size, size), 1.6, seed)
    gy, gx = [ndimage.sobel(height, axis=k, mode="wrap") / 8 for k in (0, 1)]
    k = 0.30 / max(gx.std(), 1e-6)
    x, y = np.clip(-gx * k, -1, 1), np.clip(gy * k, -1, 1)
    s = 1 / np.sqrt(1 + x * x + y * y)
    cavity = (height - height.min()) / np.ptp(height)
    return np.stack([x * s, y * s], -1) * 0.5 + 0.5, cavity


def paint_eye(size=1024):
    """Iris and white of the eye. The middle of the picture is the pupil; see eye_uv for the layout."""
    gy, gx = np.mgrid[:size, :size]
    gx, gy = (gx + 0.5) / size * 2 - 1, (gy + 0.5) / size * 2 - 1
    r, a = np.hypot(gx, gy), np.arctan2(gy, gx)
    angle = np.where(r < 0.5, r * 60, 30 + (r - 0.5) * 300)                    # degrees from the middle of the pupil
    rng = np.random.default_rng(9)
    turn = (a / (2 * np.pi) % 1) * 720
    def ray(sigma, s):
        strip = ndimage.gaussian_filter1d(np.random.default_rng(s).standard_normal(720), sigma, mode="wrap")
        return np.interp(turn + 5 * np.sin(angle * 0.8), np.arange(721), np.append(strip, strip[0]) / strip.std())
    q = np.clip((angle - 7) / 15.5, 0, 1)
    fibre = 0.5 + 0.19 * ray(1.1, 1) + 0.13 * ray(4, 2) + 0.10 * noise((size, size), 3, 21)
    iris = (np.array([0.30, 0.20, 0.10]) * (1 - q[..., None]) + np.array([0.205, 0.275, 0.285]) * q[..., None]) * (0.45 + 1.05 * np.clip(fibre, 0, 1.4))[..., None]
    iris *= (1 - 0.75 * smooth(19, 23.5, angle))[..., None]                    # dark ring at the edge
    iris *= smooth(6.2, 7.6, angle)[..., None]                                 # pupil
    white = np.array([0.83, 0.785, 0.755]) * (1 + 0.012 * noise((size, size), 8, 22))[..., None]
    white = white * (1 - 0.30 * smooth(38, 95, angle)[..., None]) + np.array([0.74, 0.44, 0.40]) * (0.30 * smooth(38, 95, angle)[..., None])
    sheet = Image.new("L", (size, size), 0)
    pen = ImageDraw.Draw(sheet)
    for _ in range(90):                                                       # veins wander in from the back
        t, deg = rng.uniform(0, 2 * np.pi), rng.uniform(75, 110)
        stop, path = rng.uniform(29, 48), []
        while deg > stop:
            rr = 0.5 + (deg - 30) / 300 if deg > 30 else deg / 60
            path.append(((rr * np.cos(t) + 1) / 2 * size, (rr * np.sin(t) + 1) / 2 * size))
            deg -= 1.6
            t += rng.normal(0, 0.035)
        pen.line(path, fill=int(rng.uniform(40, 130)), width=1)
    veins = ndimage.gaussian_filter(np.asarray(sheet, np.float32) / 255, 0.8)[..., None]
    white = white * (1 - 0.6 * veins) + np.array([0.62, 0.17, 0.15]) * 0.6 * veins
    mix = smooth(22, 25.5, angle)[..., None]
    return np.clip(iris * (1 - mix) + white * mix, 0, 1)


def eye_uv(points, centre):
    q = points - centre
    angle = np.degrees(np.arctan2(np.hypot(q[:, 0], q[:, 1]), q[:, 2]))
    r = np.where(angle < 30, angle / 60, 0.5 + (angle - 30) / 300)
    out = unit(q[:, :2]) * r[:, None] * 0.5
    return np.stack([0.5 + out[:, 0], 0.5 - out[:, 1]], 1)


def sphere(points):
    x = np.linalg.lstsq(np.c_[2 * points, np.ones(len(points))], (points ** 2).sum(1), rcond=None)[0]
    return x[:3], float(np.sqrt(x[3] + x[:3] @ x[:3]))


def outside_maps(folder, size):
    """Scanned pictures for the face, found by what is in their names."""
    words = {"albedo": ("albedo", "diffuse", "basecolor", "color"), "normal": ("normal", "nrm"), "roughness": ("rough",), "ao": ("ao", "occlusion", "cavity")}
    found = {}
    for kind, names in words.items():
        for file in sorted(Path(folder).iterdir()):
            if file.suffix.lower() in (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".webp") and any(n in file.stem.lower() for n in names) and kind not in found:
                Image.MAX_IMAGE_PIXELS = None
                picture = Image.open(file)
                if picture.mode.startswith("I") or picture.mode == "F":       # 16-bit scans
                    data = np.asarray(picture, np.float64)
                    picture = Image.fromarray((data / max(data.max(), 1) * 255).astype(np.uint8))
                picture = picture.convert("RGB").resize((int(size * FACE_SHARE), size), Image.LANCZOS)
                found[kind] = np.asarray(picture, np.float32) / 255
                print(f"  {kind}: {file.name}")
    return found


# ------------------------------------------------------------------ writing


class Glb:
    """Collects compressed buffers and pictures and writes one .glb."""

    def __init__(self, work):
        self.work, self.views, self.accessors, self.raw = work, [], [], 0
        self.images, self.textures, self.materials, self.meshes, self.nodes = [], [], [], [], []

    def view(self, data, stride, mode="ATTRIBUTES"):
        data = np.ascontiguousarray(data)
        name = f"v{len(self.views)}"
        (self.work / name).write_bytes(data.tobytes())
        self.views.append({"file": name, "stride": stride, "count": data.nbytes // stride, "mode": mode, "bytes": data.nbytes, "at": self.raw})
        self.raw += (data.nbytes + 3) // 4 * 4
        return len(self.views) - 1

    def accessor(self, view, kind, component, count, normalized=False, offset=0, bounds=None):
        a = {"bufferView": view, "type": kind, "componentType": component, "count": int(count)}
        if offset:
            a["byteOffset"] = int(offset)
        if normalized:
            a["normalized"] = True
        if bounds is not None:
            a["min"], a["max"] = [float(v) for v in bounds[0]], [float(v) for v in bounds[1]]
        self.accessors.append(a)
        return len(self.accessors) - 1

    def attribute(self, values, bits, signed=True, bounds=False):
        """Values from -1 to 1 (or 0 to 1), stored in 8 or 16 bits and padded to 4 bytes."""
        n, width = values.shape
        dtype, component = {(8, True): (np.int8, 5120), (8, False): (np.uint8, 5121), (16, True): (np.int16, 5122), (16, False): (np.uint16, 5123)}[(bits, signed)]
        q = np.clip(np.rint(values * np.iinfo(dtype).max), np.iinfo(dtype).min + signed, np.iinfo(dtype).max).astype(dtype)
        stride = (width * bits // 8 + 3) // 4 * 4
        padded = np.zeros((n, stride * 8 // bits), dtype)
        padded[:, :width] = q
        return self.accessor(self.view(padded, stride), {2: "VEC2", 3: "VEC3", 4: "VEC4"}[width], component, n, True, 0, (q.min(0), q.max(0)) if bounds else None)

    def picture(self, name, data, srgb, uastc, wrap=False, rdo=1.0):
        h, w = data.shape[:2]
        rgba = np.full((h, w, 4), 255, np.uint8)
        rgba[..., :data.shape[2]] = np.rint(np.clip(data, 0, 1) * 255)
        (self.work / name).write_bytes(rgba.tobytes())
        self.images.append({"file": name, "width": w, "height": h, "srgb": srgb, "uastc": uastc, "wrap": wrap, "rdo": rdo})
        self.textures.append({"sampler": 0 if wrap else 1, "extensions": {"KHR_texture_basisu": {"source": len(self.images) - 1}}, "name": name})
        return len(self.textures) - 1

    def write(self, out, node, extras):
        (self.work / "pack.json").write_text(json.dumps({"views": self.views, "images": self.images}))
        subprocess.run([node, str(ROOT / "scripts/encode_actor.mjs"), "pack", str(self.work / "pack.json")], check=True)
        blob, views = bytearray(), []
        def add(data):
            at = len(blob)
            blob.extend(data + b"\0" * (-len(data) % 4))
            return at
        for v in self.views:
            data = (self.work / f"{v['file']}.mo").read_bytes()
            packed = {"buffer": 0, "byteOffset": add(data), "byteLength": len(data), "byteStride": v["stride"], "count": v["count"], "mode": v["mode"]}
            views.append({"buffer": 1, "byteOffset": v["at"], "byteLength": v["bytes"], "extensions": {"EXT_meshopt_compression": packed}})
            if v["mode"] == "ATTRIBUTES":
                views[-1].update(byteStride=v["stride"], target=34962)
            else:
                views[-1]["target"] = 34963
        images = []
        for i in self.images:
            data = (self.work / f"{i['file']}.ktx2").read_bytes()
            views.append({"buffer": 0, "byteOffset": add(data), "byteLength": len(data)})
            images.append({"bufferView": len(views) - 1, "mimeType": "image/ktx2", "name": i["file"]})
        needed = ["EXT_meshopt_compression", "KHR_mesh_quantization", "KHR_texture_basisu"]
        doc = {
            "asset": {"version": "2.0", "generator": "TechSparx build_actor_glb.py", "copyright": "Scans: ICT-FaceKit, (c) 2020 USC Institute for Creative Technologies, MIT License"},
            "extensionsUsed": needed, "extensionsRequired": needed, "scene": 0, "scenes": [{"nodes": [len(self.nodes)], "extras": extras}],
            "nodes": self.nodes + [{"name": "ActorHead", "children": list(range(len(self.nodes)))}],
            "meshes": self.meshes, "materials": self.materials, "accessors": self.accessors, "bufferViews": views, "images": images, "textures": self.textures,
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": w, "wrapT": w} for w in (10497, 33071)],
            "buffers": [{"byteLength": len(blob)}, {"byteLength": self.raw, "extensions": {"EXT_meshopt_compression": {"fallback": True}}}],
        }
        text = json.dumps(doc, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        out.parent.mkdir(parents=True, exist_ok=True)
        with open(out, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)))
            f.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


# ------------------------------------------------------------------ the build


def build(args):
    node = args.node or shutil.which("node")
    if not node:
        raise SystemExit("Node.js is needed for the encoders. Install it or pass --node.")
    get_scans()
    index = json.loads((SCANS / "vertex_indices.json").read_text())
    neutral, uv, faces = read_neutral(SCANS / "generic_neutral_mesh.obj")

    if args.identity_weights:
        weights = [float(w) for w in args.identity_weights.replace(" ", ",").split(",") if w]
    else:                                                                     # a believable stranger: many scans, strongest first
        weights = (np.random.default_rng(args.seed).normal(0, 0.62, 100) * np.interp(np.arange(100), [0, 30, 99], [1, 1, 0.7])).tolist()
    if len(weights) > 100:
        raise SystemExit("There are 100 identities, so at most 100 weights.")
    people = np.stack([read_points(SCANS / f"identity{i:03d}.obj") - neutral for i in range(100)])
    base = neutral + np.einsum("i,ijk->jk", np.array(weights + [0] * (100 - len(weights)), dtype=np.float64), people)
    print(f"Identity from {sum(1 for w in weights if w)} scans, left and right differ by {asymmetry(base):.2f} mm (average face {asymmetry(neutral):.2f} mm)")

    names = index["expressions"]
    if len(names) != 53:
        raise SystemExit(f"Expected 53 expressions, found {len(names)}")
    deltas = np.stack([read_points(SCANS / f"{n}.obj") - neutral for n in names])
    deltas[np.linalg.norm(deltas, axis=-1) < 2e-4] = 0
    marks = base[index["idx_to_landmark_verts"]]
    print("Face-shape sliders")
    expressions = list(names)
    names = expressions + [f"shape_{n}" for n in SHAPES]
    deltas = np.concatenate([deltas, face_shapes(people, np.array(index["idx_to_landmark_verts"]))])

    tri = faces[:, :, 0]
    first = tri.min(1)
    head = tri[first < SOCKET_END]
    mesh = trimesh.Trimesh(base, head, process=False)
    edges = mesh.edges_unique
    edges = edges[edges.max(1) < SOCKET_END]
    norm = normals(base, tri)
    print("Measuring tension, occlusion and curvature")
    tensions = {k: tension(base, deltas[[names.index(n) for n in v]].sum(0), edges) for k, v in WRINKLES.items()}
    squeeze = np.max([t[0] for t in tensions.values()], 0)
    stretch = np.max([t[1] for t in tensions.values()], 0)
    ao = np.ones(VERTS)
    solid = tri[first < 24591]
    ao[:SOCKET_END] = spread(sky_visibility(base, solid, norm), edges, 2, VERTS)[:SOCKET_END]
    # curvature in 1/cm: how fast the normal turns along the surface
    bend = np.linalg.norm(norm[edges[:, 0]] - norm[edges[:, 1]], axis=1) / np.maximum(np.linalg.norm(base[edges[:, 0]] - base[edges[:, 1]], axis=1), 1e-4)
    count = np.maximum(np.bincount(edges.ravel(), minlength=VERTS), 1)
    bend = spread((np.bincount(edges[:, 0], bend, VERTS) + np.bincount(edges[:, 1], bend, VERTS)) / count, edges, 3, VERTS)

    # one vertex for every pairing of a scanned point and a picture position
    pair = faces.reshape(-1, 2)
    corners, inverse = np.unique(pair, axis=0, return_inverse=True)
    corner_tri = inverse.reshape(-1, 3)
    point_of, uv_of = corners[:, 0], uv[corners[:, 1]].copy()
    skin_uv = uv_of.copy()                                                    # face and back of head side by side in one picture
    tile = skin_uv[:, 0] > 1.0005
    skin_uv[:, 0] = np.where(tile, FACE_SHARE + (skin_uv[:, 0] - 1) * (1 - FACE_SHARE), skin_uv[:, 0] * FACE_SHARE)
    skin_uv[:, 1] = 1 - skin_uv[:, 1]

    eyes = []
    for start in (21451, 23021):
        eyes.append((sphere(base[start:start + 770]), sphere(base[start + 770:start + 1570])))

    work = Path(tempfile.mkdtemp(prefix="actor-"))
    glb = Glb(work)
    try:
        parts = {}
        section = lambda a, b: corner_tri[(first >= a) & (first < b)]
        parts["Skin"] = section(0, SKIN_END)
        parts["Cavity"] = section(SKIN_END, SOCKET_END)
        parts["Mouth"] = section(SOCKET_END, MOUTH_END)
        eye = [section(21451, 22221), section(23021, 23791)], [section(22221, 23021), section(23791, 24591)]
        front = lambda t, c: t[base[point_of[t]][:, :, 2].max(1) > c[2] - 0.9]
        parts["Iris"] = np.concatenate([front(t, eyes[i][1][0]) for i, t in enumerate(eye[1])])
        parts["Cornea"] = np.concatenate([front(t, eyes[i][0][0]) for i, t in enumerate(eye[0])])
        parts["Tearline"] = section(24591, 24999)
        parts["EyeShadow"] = section(25047, 25351)
        parts["Lashes"] = section(25351, VERTS)
        neckline = lambda p: -13.6 - 0.16 * p[..., 2] - p[..., 1]              # above zero is covered by the shirt
        parts["Shirt"] = parts["Skin"][neckline(base[point_of[parts["Skin"]]]).max(1) > -0.4]

        # ---- levels of detail: shape, shading and how the point moves in the big expressions all count
        guide = ["jawOpen", "mouthSmile_L", "mouthSmile_R", "browInnerUp_L", "browInnerUp_R", "mouthPucker"]
        blink = deltas[[names.index("eyeBlink_L"), names.index("eyeBlink_R")]].sum(0)
        job = {"parts": []}
        for name, tris in parts.items():
            p = base[point_of]
            extra = np.concatenate([norm[point_of]] + [deltas[names.index(n)][point_of] for n in guide] + [blink[point_of]], 1)
            for key, data, dtype in (("position", p, np.float32), ("extra", extra, np.float32), ("index", tris, np.uint32)):
                (work / f"{name}.{key}.bin").write_bytes(np.ascontiguousarray(data, dtype).tobytes())
            if name == "Lashes":
                continue
            job["parts"].append({"name": name, "position": f"{name}.position.bin", "extra": f"{name}.extra.bin", "index": f"{name}.index.bin", "weights": [0.35] * 3 + [0.5] * (extra.shape[1] - 3), "targets": BUDGET[name]})
        (work / "simplify.json").write_text(json.dumps(job))
        subprocess.run([node, str(ROOT / "scripts/encode_actor.mjs"), "simplify", str(work / "simplify.json")], check=True)
        lods = {n: [np.fromfile(work / f"{n}.lod{k}.bin", np.uint32).reshape(-1, 3).astype(np.int64) for k in range(3)] for n in parts if n != "Lashes"}
        t = parts["Lashes"]                                                   # lash strips: whole strips are dropped, never thinned
        strip = (point_of[t].min(1) - 25351) // 114
        lods["Lashes"] = [t, t[strip % 2 == 0], t[strip % 6 == 0]]

        # ---- pictures
        size = args.texture_size
        print(f"Painting {size} x {size} pictures")
        small = min(size, 1024)
        attributes = np.concatenate([base, ao[:, None], bend[:, None]], 1)[point_of]
        full, hit = raster(skin_uv, parts["Skin"], attributes, size, size)
        full = bleed(full, hit)
        colour, rough, relief, lips = paint_skin(full[..., :3], hit, full[..., 3], marks, size)
        half, half_hit = (full, hit) if small == size else raster(skin_uv, parts["Skin"], attributes, small, small)
        half = bleed(half, half_hit)
        folds = paint_wrinkles(half[..., :3], marks, ndimage.zoom(lips, small / size, order=1))
        fine = height_to_normal(relief, full[..., :3], hit)
        found = outside_maps(args.textures_dir, size) if args.textures_dir else {}
        wide = int(size * FACE_SHARE)
        occlusion = full[..., 3]
        if "albedo" in found:                                                 # the back of the head takes the face's average colour
            mean = found["albedo"][hit[:, :wide]].mean(0) / colour[:, :wide][hit[:, :wide]].mean(0)
            colour = np.clip(colour * mean, 0, 1)
            colour[:, :wide] = found["albedo"]
        if "normal" in found:
            fine[:, :wide] = found["normal"][..., :2] * 2 - 1
        if "roughness" in found:
            rough[:, :wide] = found["roughness"][..., 0]
        if "ao" in found:
            occlusion[:, :wide] *= found["ao"][..., 0]
        thin = np.clip((full[..., 4] - 0.12) / 0.75, 0, 1)                      # ears, nostrils and lips let light through
        orm = np.stack([np.clip(occlusion, 0, 1), rough, thin], -1)
        whole = lambda xy: np.concatenate([xy * 0.5 + 0.5, np.sqrt(np.clip(1 - (xy ** 2).sum(-1, keepdims=True), 0, 1)) * 0.5 + 0.5], -1)
        pores, pits = paint_pores()
        shrink = lambda a: a if small == size else np.asarray([ndimage.zoom(a[..., k], small / size, order=1) for k in range(a.shape[-1])]).transpose(1, 2, 0)
        scanned = "normal" in found
        T = {
            "albedo": glb.picture("skin_albedo", bleed(colour, hit), True, False),
            "normal": glb.picture("skin_normal", bleed(whole(fine), hit) if scanned else shrink(bleed(whole(fine), hit)), False, True),
            "orm": glb.picture("skin_orm", shrink(bleed(orm, hit)), False, True, rdo=2.0),
            "wrinkles": glb.picture("skin_wrinkles", bleed(np.concatenate([height_to_normal(f, half[..., :3], half_hit) for f in folds], -1) * 0.5 + 0.5, half_hit), False, True),
            "pores": glb.picture("skin_pores", np.concatenate([pores, pits[..., None]], -1), False, True, wrap=True),
            "eye": glb.picture("eye_albedo", paint_eye(), True, False),
        }
        if args.keep_pictures:
            keep = Path(args.keep_pictures)
            keep.mkdir(parents=True, exist_ok=True)
            for i in glb.images:
                data = np.frombuffer((work / i["file"]).read_bytes(), np.uint8).reshape(i["height"], i["width"], 4)
                Image.fromarray(data[..., :3] if i["file"] != "skin_wrinkles" else data).save(keep / f"{i['file']}.png")

        # ---- meshes
        glb.materials = [
            {"name": "Skin", "pbrMetallicRoughness": {"baseColorTexture": {"index": T["albedo"]}, "metallicRoughnessTexture": {"index": T["orm"]}, "metallicFactor": 0}, "normalTexture": {"index": T["normal"]}, "occlusionTexture": {"index": T["orm"]}},
            {"name": "Cavity", "pbrMetallicRoughness": {"roughnessFactor": 0.45, "metallicFactor": 0}, "doubleSided": True},
            {"name": "Mouth", "pbrMetallicRoughness": {"roughnessFactor": 0.28, "metallicFactor": 0}},
            {"name": "Iris", "pbrMetallicRoughness": {"baseColorTexture": {"index": T["eye"]}, "roughnessFactor": 0.6, "metallicFactor": 0}},
            {"name": "Cornea", "pbrMetallicRoughness": {"baseColorTexture": {"index": T["eye"]}, "roughnessFactor": 0.02, "metallicFactor": 0}, "alphaMode": "BLEND"},
            {"name": "Tearline", "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 0.1], "roughnessFactor": 0.02, "metallicFactor": 0}, "alphaMode": "BLEND"},
            {"name": "EyeShadow", "pbrMetallicRoughness": {"baseColorFactor": [0.1, 0.03, 0.02, 0.2], "roughnessFactor": 1, "metallicFactor": 0}, "alphaMode": "BLEND"},
            {"name": "Lashes", "pbrMetallicRoughness": {"baseColorFactor": [0.03, 0.02, 0.018, 1], "roughnessFactor": 0.6, "metallicFactor": 0}, "alphaMode": "MASK", "doubleSided": True},
            {"name": "Shirt", "pbrMetallicRoughness": {"baseColorFactor": [0.02, 0.022, 0.026, 1], "roughnessFactor": 0.9, "metallicFactor": 0}, "doubleSided": True},
        ]
        counts = [0, 0, 0]
        for number, (name, levels) in enumerate(lods.items()):
            used, order = np.unique(levels[0].ravel(), return_index=True)
            used = used[np.argsort(order)]                                    # corners in the order the triangles ask for them
            place = np.full(len(corners), -1)
            place[used] = np.arange(len(used))
            pts = point_of[used]
            p, n = base[pts].copy(), norm[pts]
            shape = deltas[:, pts]
            coords, colour4, extra4 = None, None, None
            if name == "Skin":
                coords = skin_uv[used]
                colour4 = np.stack([squeeze, stretch, ao, np.clip(bend / 1.5, 0, 1)], 1)[pts]
                extra4 = np.stack([tensions[k][0] for k in WRINKLES], 1)[pts]
            elif name == "Cavity":
                deep = smooth(marks[62][2] - 5.5, marks[62][2] - 0.4, p[:, 2])
                colour4 = np.c_[np.where(pts[:, None] < 13294, np.array([[0.22, 0.045, 0.04]]) * (0.10 + 0.9 * deep[:, None]), [[0.30, 0.10, 0.085]]), np.ones(len(pts))]
            elif name == "Mouth":
                deep = (0.12 + 0.88 * smooth(marks[62][2] - 5, marks[62][2] - 0.6, p[:, 2]))[:, None]
                colour4 = np.c_[np.where(pts[:, None] < 17039, [[0.42, 0.115, 0.105]], [[0.70, 0.62, 0.49]]) * deep, np.ones(len(pts))]
            elif name in ("Iris", "Cornea"):
                inner = name == "Iris"
                coords = np.zeros((len(pts), 2))
                for i in range(2):
                    mine = (pts >= 23021) == bool(i)
                    c = eyes[i][1 if inner else 0][0]
                    coords[mine] = eye_uv(p[mine], c)
                    n = n.copy()
                    if inner:
                        n[mine] = unit(p[mine] - c)
                shape = np.zeros_like(shape)                                  # the scans do not turn the eyes; actor.js does
            elif name in ("Tearline", "EyeShadow"):
                full_tris = point_of[parts[name]]
                e = np.sort(np.concatenate([full_tris[:, [0, 1]], full_tris[:, [1, 2]], full_tris[:, [2, 0]]]), 1)
                e, times = np.unique(e, axis=0, return_counts=True)
                rim = cKDTree(base[np.unique(e[times == 1])]).query(p)[0]
                fade = np.exp(-rim / 0.13) if name == "EyeShadow" else smooth(0, 0.03, rim)
                lid = smooth(-0.5, 0.35, p[:, 1] - np.where(p[:, 0] > 0, eyes[0][0][0][1], eyes[1][0][0][1]))
                colour4 = np.repeat((fade * (0.5 + 0.5 * lid) if name == "EyeShadow" else fade)[:, None], 4, 1)
            elif name == "Lashes":
                coords = np.zeros((len(pts), 2))
                piece = (pts - 25351) // 114
                for k in range(12):
                    mine = piece == k
                    if not mine.any():
                        continue
                    u, v = uv_of[used][mine].T
                    u, v = (u - u.min()) / np.ptp(u), (v - v.min()) / np.ptp(v)
                    c = eyes[0 if k < 6 else 1][0][0]
                    away = np.linalg.norm(p[mine] - c, axis=1)
                    if away[v > 0.8].mean() < away[v < 0.2].mean():           # the end nearer the eye is the root
                        v = 1 - v
                    coords[mine] = np.stack([(u + k) / 12, v], 1)
            elif name == "Shirt":
                p = p + n * 0.42
                coords = np.stack([np.arctan2(p[:, 0], p[:, 2]) / (2 * np.pi) + 0.5, np.clip(neckline(base[pts]) / 12 + 0.1, 0, 1)], 1)
                shape = np.zeros_like(shape)
            scale = float(max(np.abs(p).max(), np.abs(shape).max()) * 1.0001)
            attrs = {"POSITION": glb.attribute(p / scale, 16, bounds=True), "NORMAL": glb.attribute(n, 8)}
            if coords is not None:
                attrs["TEXCOORD_0"] = glb.attribute(np.clip(coords, 0, 1), 16, signed=False)
            if colour4 is not None:
                attrs["COLOR_0"] = glb.attribute(np.clip(colour4, 0, 1), 8, signed=False)
            if extra4 is not None:
                attrs["_TENSION"] = glb.attribute(np.clip(extra4, 0, 1), 8, signed=False)
            indices = []
            for k, level in enumerate(levels):
                counts[k] += len(level)
                if len(level):
                    indices.append(glb.accessor(glb.view(place[level].astype(np.uint16), 2, "TRIANGLES"), "SCALAR", 5123, level.size))
            primitive = {"attributes": attrs, "indices": indices[0], "material": number_of(glb.materials, name)}
            extras = {"lods": indices[1:]}
            active = [i for i in range(len(names)) if np.abs(shape[i]).max() > 5e-4]
            if active:                                                        # only the expressions that move this part
                m = len(pts)
                q = np.zeros((len(active), m, 4), np.int16)
                q[..., :3] = np.rint(shape[active] / scale * 32767)
                view = glb.view(q, 8)
                bent = np.zeros((len(active), m, 4), np.int8)
                if name in ("Skin", "Cavity", "Mouth"):
                    for j, i in enumerate(active):
                        bent[j, :, :3] = np.rint(np.clip(normals(base + deltas[i], tri)[pts] - norm[pts], -1, 1) * 127)
                view_n = glb.view(bent, 4)
                primitive["targets"] = [{
                    "POSITION": glb.accessor(view, "VEC3", 5122, m, True, j * m * 8, (q[j, :, :3].min(0), q[j, :, :3].max(0))),
                    "NORMAL": glb.accessor(view_n, "VEC3", 5120, m, True, j * m * 4),
                } for j in range(len(active))]
                extras["targetNames"] = [names[i] for i in active]
            entry = {"name": name, "primitives": [primitive], "extras": extras}
            if active:
                entry["weights"] = [0.0] * len(active)
            glb.meshes.append(entry)
            glb.nodes.append({"name": name, "mesh": number, "scale": [scale * CM] * 3})
            print(f"  {name:10s}{len(pts):6d} points {[len(v) for v in levels]} triangles {len(active):3d} blend shapes")
        out = Path(args.out)
        glb.write(out, node, {
            "expressions": expressions, "shapes": list(SHAPES), "landmarks": [[round(float(v) * CM, 5) for v in m] for m in marks], "wrinkles": WRINKLES, "wrinkleTexture": T["wrinkles"], "poreTexture": T["pores"],
            "eyeCentres": [[float(v) * CM for v in eyes[i][0][0]] for i in range(2)], "eyeRadius": eyes[0][0][1] * CM, "scannedTextures": sorted(found),
        })
        check = pygltflib.GLTF2().load(str(out))
        longest = max(len(m.primitives[0].targets or []) for m in check.meshes)
        print(f"{out}: {out.stat().st_size / 1e6:.2f} MB, {len(check.meshes)} draw calls, {longest} blend shapes, triangles per level {counts}")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def number_of(materials, name):
    return next(i for i, m in enumerate(materials) if m["name"] == name)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--identity-weights", help="up to 100 numbers, separated by commas: how much of each identity scan to use")
    ap.add_argument("--seed", type=int, default=20, help="which preset person to blend when no weights are given")
    ap.add_argument("--textures-dir", help="folder with scanned face maps (albedo, normal, roughness, ao)")
    ap.add_argument("--texture-size", type=int, default=2048, choices=(512, 1024, 2048))
    ap.add_argument("--out", default=str(ROOT / "public/models/actor_head.glb"))
    ap.add_argument("--node", help="path to node, if it is not on the PATH")
    ap.add_argument("--keep-pictures", help="also save the painted pictures as PNG in this folder")
    build(ap.parse_args())


if __name__ == "__main__":
    sys.exit(main())
