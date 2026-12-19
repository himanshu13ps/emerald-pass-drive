"""Builds Emerald Pass props in Blender and exports them as glTF binaries.

Run inside Blender (5.x). Works in its own scene, "EmeraldPassProps", so an
open file is left alone. Every prop is modelled from code so it can be
rebuilt after any change. Blender is Z-up; the glTF exporter converts to Y-up.

Outputs (in OUT): guardrail.glb, wall.glb, sign.glb, gantry.glb, rocks.glb,
trees.glb, and props.blend with all the data blocks.
"""
import math
import os
import random

import bmesh
import bpy
import mathutils
from mathutils import Vector, noise

OUT = globals().get("OUT", r"D:\WorkspaceD\blender\emerald-pass-assets")
os.makedirs(OUT, exist_ok=True)

scene = bpy.data.scenes.get("EmeraldPassProps") or bpy.data.scenes.new("EmeraldPassProps")
bpy.context.window.scene = scene
for o in list(scene.objects):
    bpy.data.objects.remove(o, do_unlink=True)


def srgb(hex_color):
    """Hex sRGB colour to a linear RGBA tuple for Principled BSDF inputs."""
    c = [((hex_color >> s) & 255) / 255 for s in (16, 8, 0)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*lin, 1.0)


def material(name, hex_color, rough=0.8, metal=0.0, vertex_colors=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = srgb(hex_color)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if vertex_colors:
        # Multiply the base colour by the "Col" attribute so variation exports.
        attr = nt.nodes.get("Col") or nt.nodes.new("ShaderNodeVertexColor")
        attr.name = "Col"
        attr.layer_name = "Col"
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def new_object(name, bm, mats):
    me = bpy.data.meshes.get(name)
    if me:
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def paint(bm, faces, rgb):
    layer = bm.loops.layers.color.get("Col") or bm.loops.layers.color.new("Col")
    for f in faces:
        for loop in f.loops:
            loop[layer] = (*rgb, 1.0)


def box(bm, center, size, mat_index=0):
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    bmesh.ops.scale(bm, vec=Vector(size), verts=verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=verts)
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.material_index = mat_index
    return verts, faces


def cylinder(bm, start, end, r0, r1, segments=10, mat_index=0):
    start, end = Vector(start), Vector(end)
    axis = end - start
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                                radius1=r0, radius2=r1, depth=axis.length)
    verts = res["verts"]
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=rot, verts=verts)
    bmesh.ops.translate(bm, vec=(start + end) / 2, verts=verts)
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.material_index = mat_index
    return verts, faces


def export(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, name + ".glb"), export_format="GLB",
        use_selection=True, use_active_scene=True, export_apply=True, export_yup=True,
        export_vertex_color="ACTIVE", export_normals=True, export_materials="EXPORT",
    )


rng = random.Random(1977)
wood = material("wood", 0x7a5a3a, 0.85)
wood_dark = material("wood_dark", 0x4f3a26, 0.9)
steel = material("steel", 0x9aa0a6, 0.35, 0.9)
stone = material("stone", 0xffffff, 0.9, vertex_colors=True)
sign_face = material("sign_face", 0xffffff, 0.45)
sign_back = material("sign_back", 0x6f7378, 0.6, 0.4)
banner = material("banner", 0xffffff, 0.7)
bark = material("bark", 0xffffff, 0.95, vertex_colors=True)
leaves = material("leaves", 0xffffff, 0.85, vertex_colors=True)
rock = material("rock", 0xffffff, 0.92, vertex_colors=True)

# Timber guard rail: one 4 m segment along +X, posts at 0 and 2 m, a round
# log rail and a steel backing strip, as used on scenic mountain roads.
bm = bmesh.new()
for x in (0.0, 2.0):
    box(bm, (x + 0.1, 0, 0.45), (0.16, 0.16, 1.1), 0)
    cylinder(bm, (x + 0.1, 0.0, 0.92), (x + 0.1, 0.0, 1.02), 0.09, 0.07, 8, 0)
cylinder(bm, (0, -0.12, 0.62), (4.0, -0.12, 0.62), 0.11, 0.11, 12, 1)
box(bm, (2.0, -0.02, 0.62), (4.0, 0.03, 0.16), 2)
guardrail = new_object("guardrail", bm, [wood, wood_dark, steel])
export("guardrail", [guardrail])

# Dry-stone wall: 3 m along +X, about 0.8 m high, rounded stones in courses.
bm = bmesh.new()
x = 0.0
for course in range(4):
    x = rng.uniform(-0.2, 0.0)
    z = 0.12 + course * 0.2
    while x < 3.0:
        w = rng.uniform(0.28, 0.5)
        res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.5)
        verts = res["verts"]
        bmesh.ops.scale(bm, vec=(w, rng.uniform(0.38, 0.48), rng.uniform(0.17, 0.24)), verts=verts)
        for v in verts:
            v.co += Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), rng.uniform(-0.015, 0.015)))
        rot = mathutils.Matrix.Rotation(rng.uniform(-0.12, 0.12), 4, "Z")
        bmesh.ops.transform(bm, matrix=rot, verts=verts)
        bmesh.ops.translate(bm, vec=(x + w / 2, rng.uniform(-0.03, 0.03), z), verts=verts)
        g = rng.uniform(0.42, 0.66)
        paint(bm, list({f for v in verts for f in v.link_faces}), (g * 1.02, g, g * 0.95))
        x += w * 0.92
wall = new_object("wall", bm, [stone])
export("wall", [wall])

# Road sign: galvanised post and a square panel whose face gets a texture in
# the game (hairpin warnings, the pass name, distances).
bm = bmesh.new()
cylinder(bm, (0, 0, 0), (0, 0, 2.3), 0.035, 0.035, 10, 2)
box(bm, (0, -0.045, 1.95), (0.72, 0.012, 0.72), 0)
_, back = box(bm, (0, -0.03, 1.95), (0.74, 0.02, 0.74), 1)
sign = new_object("sign", bm, [sign_face, sign_back, steel])
export("sign", [sign])

# Start and finish gantry: timber towers either side of the road and a banner.
bm = bmesh.new()
for sx in (-5.6, 5.6):
    for dy in (-0.3, 0.3):
        box(bm, (sx, dy, 2.9), (0.22, 0.22, 5.8), 0)
    for zz in (1.2, 3.0, 4.6):
        box(bm, (sx, 0, zz), (0.16, 0.7, 0.12), 1)
box(bm, (0, 0, 5.55), (11.6, 0.3, 0.3), 0)
box(bm, (0, -0.17, 4.95), (8.4, 0.04, 1.0), 2)
gantry = new_object("gantry", bm, [wood, wood_dark, banner])
export("gantry", [gantry])

# Rocks: four boulders, about 1 m across, roughened with noise.
rock_objects = []
for i in range(4):
    bm = bmesh.new()
    res = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.5)
    verts = res["verts"]
    seed = Vector((i * 7.31, i * 3.17, i * 1.91))
    for v in verts:
        n = noise.fractal(v.co * 2.2 + seed, 0.6, 2.1, 4)
        flat = 0.7 if v.co.z < -0.15 else 1.0
        v.co *= 1.0 + 0.32 * n
        v.co.z *= flat
    bmesh.ops.scale(bm, vec=(rng.uniform(0.9, 1.4), rng.uniform(0.8, 1.2), rng.uniform(0.55, 0.85)), verts=verts)
    for f in bm.faces:
        g = 0.48 + 0.12 * noise.noise(f.calc_center_median() * 4 + seed)
        paint(bm, [f], (g * 1.03, g, g * 0.94))
    rock_objects.append(new_object(f"rock_{i}", bm, [rock]))
export("rocks", rock_objects)

# Trees, modelled at unit height so the game can scale each instance.
tree_objects = []


def conifer(name, seed, slender):
    r = random.Random(seed)
    bm = bmesh.new()
    _, trunk = cylinder(bm, (0, 0, 0), (0, 0, 0.5), 0.022, 0.008, 7, 0)
    paint(bm, trunk, (0.33, 0.24, 0.17))
    layers = 14
    for i in range(layers):
        t = i / (layers - 1)
        z0 = 0.12 + t * 0.78
        radius = (0.34 - 0.29 * t) * slender * r.uniform(0.9, 1.1)
        height = 0.2 - 0.06 * t
        segs = 12
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                                    radius1=radius, radius2=0.0, depth=height)
        verts = res["verts"]
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(r.uniform(0, 6.28), 3, "Z"), verts=verts)
        for v in verts:
            if v.co.z < 0:
                # Jagged, drooping branch tips.
                k = r.uniform(0.75, 1.25)
                v.co.x *= k
                v.co.y *= k
                v.co.z -= 0.035 * k
        bmesh.ops.translate(bm, vec=(0, 0, z0 + height / 2), verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        for f in faces:
            f.material_index = 1
            shade = 0.75 + 0.35 * t + r.uniform(-0.06, 0.06)
            paint(bm, [f], (0.16 * shade, 0.27 * shade, 0.13 * shade))
    tree_objects.append(new_object(name, bm, [bark, leaves]))


def birch(name, seed):
    r = random.Random(seed)
    bm = bmesh.new()
    _, trunk = cylinder(bm, (0, 0, 0), (0.02, 0, 0.78), 0.03, 0.012, 8, 0)
    paint(bm, trunk, (0.86, 0.85, 0.8))
    for k in range(4):
        a = r.uniform(0, 6.28)
        z = r.uniform(0.35, 0.6)
        tip = Vector((math.cos(a) * 0.18, math.sin(a) * 0.18, z + 0.2))
        _, br = cylinder(bm, (0, 0, z), tip, 0.01, 0.004, 5, 0)
        paint(bm, br, (0.7, 0.68, 0.64))
    for k in range(9):
        a = r.uniform(0, 6.28)
        d = r.uniform(0.0, 0.17)
        c = Vector((math.cos(a) * d, math.sin(a) * d, r.uniform(0.5, 0.92)))
        res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r.uniform(0.1, 0.17))
        verts = res["verts"]
        for v in verts:
            v.co *= 1.0 + 0.35 * noise.noise(v.co * 18 + Vector((seed, k, 0)))
        bmesh.ops.scale(bm, vec=(1, 1, 0.8), verts=verts)
        bmesh.ops.translate(bm, vec=c, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        for f in faces:
            f.material_index = 1
            shade = 0.8 + 0.4 * (c.z - 0.5) + r.uniform(-0.08, 0.08)
            paint(bm, [f], (0.3 * shade, 0.42 * shade, 0.14 * shade))
    tree_objects.append(new_object(name, bm, [bark, leaves]))


conifer("conifer_0", 11, 1.0)
conifer("conifer_1", 23, 0.85)
conifer("conifer_2", 37, 1.15)
birch("birch_0", 5)
birch("birch_1", 9)
export("trees", tree_objects)

# Lay everything out in a row for a preview and save the data blocks.
for i, o in enumerate([guardrail, wall, sign, gantry] + rock_objects + tree_objects):
    o.location.x = i * 3.0 - 30
blocks = {o for o in scene.objects} | {o.data for o in scene.objects} | set(bpy.data.materials)
bpy.data.libraries.write(os.path.join(OUT, "props.blend"), blocks, fake_user=True)

result = {
    "files": sorted(f for f in os.listdir(OUT) if f.endswith((".glb", ".blend"))),
    "tris": {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects},
}
