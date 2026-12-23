"""Models every staircase asset and exports one GLB.

blender -b --factory-startup -P site/blender/assets.py -- <out.glb> [contact-sheet.png]

One step is 1.6 m long (x), 0.30 m deep (y) and 0.17 m thick (z). Its wall end is at x=0.
"""
import math
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Vector, noise

L, D, T = 1.6, 0.30, 0.17
random.seed(468)


def material(name, color, rough, metal=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if glow:
        p.inputs["Emission Color"].default_value = (*color, 1)
        p.inputs["Emission Strength"].default_value = glow
    return m


def finish(bm, name, mats, bevel=0.0, smooth=False):
    if bevel:
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.9]
        bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True, material=-1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    if smooth:
        mesh.shade_smooth()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    return ob


def box(bm, lo, hi, mat=0, rot=None):
    lo, hi = Vector(lo), Vector(hi)
    made = bmesh.ops.create_cube(bm, size=1)["verts"]
    for v in made:
        v.co = Vector(v.co[i] * (hi - lo)[i] for i in range(3))
        if rot:
            v.co.rotate(Euler(rot))
        v.co += (lo + hi) / 2
    for f in {f for v in made for f in v.link_faces}:
        f.material_index = mat


def rod(bm, a, b, r, mat=0, sides=8):
    a, b = Vector(a), Vector(b)
    made = bmesh.ops.create_cone(bm, segments=sides, radius1=r, radius2=r, depth=(b - a).length, cap_ends=True)["verts"]
    turn = (b - a).to_track_quat("Z", "Y")
    for v in made:
        v.co = turn @ v.co + (a + b) / 2
    for f in {f for v in made for f in v.link_faces}:
        f.material_index = mat


def jagged(y, z, seed, depth):
    """How far a fracture wanders at one point of the break, in metres."""
    p = Vector((y * 9 + seed, z * 11, seed * 1.7))
    return depth * (noise.noise(p) + 0.45 * noise.noise(p * 2.7))


def slab(bm, x0, x1, mat=0, core=None, left=None, right=None, rows=10, layers=5):
    """A slab between x0 and x1. `left` and `right` are (seed, depth) of a fractured end."""
    core = mat if core is None else core
    grids = []
    for x, cut in ((x0, left), (x1, right)):
        grid = []
        for i in range(rows + 1):
            for k in range(layers + 1):
                y, z = D * i / rows, -T * k / layers
                grid.append(bm.verts.new((x + (jagged(y, z, *cut) if cut else 0), y, z)))
        grids.append(grid)
    at = lambda i, k: i * (layers + 1) + k
    for grid, cut in zip(grids, (left, right)):
        for i in range(rows):
            for k in range(layers):
                f = bm.faces.new([grid[at(i, k)], grid[at(i + 1, k)], grid[at(i + 1, k + 1)], grid[at(i, k + 1)]])
                f.material_index = core if cut else mat
    a, b = grids
    rim = [at(i, 0) for i in range(rows + 1)] + [at(rows, k) for k in range(1, layers + 1)]
    rim += [at(i, layers) for i in range(rows - 1, -1, -1)] + [at(0, k) for k in range(layers - 1, 0, -1)]
    for p, q in zip(rim, rim[1:] + rim[:1]):
        bm.faces.new([a[p], a[q], b[q], b[p]]).material_index = mat


def nosing(bm, x0, x1, mat):
    for y in (0.022, 0.042):
        box(bm, (x0 + 0.05, y, -0.001), (x1 - 0.05, y + 0.009, 0.004), mat)


def build():
    stone = material("terrazzo", (0.66, 0.62, 0.53), 0.62)
    core = material("aggregate", (0.30, 0.27, 0.23), 0.95)
    steel = material("steel", (0.20, 0.10, 0.065), 0.7, 0.75)
    brass = material("brass", (0.90, 0.56, 0.18), 0.34, 0.9)
    wood = material("formwork", (0.34, 0.22, 0.125), 0.85)
    paint = material("door-paint", (0.40, 0.035, 0.03), 0.38)
    dark = material("iron", (0.035, 0.04, 0.038), 0.5, 0.85)
    glass = material("lamp-glass", (1.0, 0.80, 0.52), 0.3, 0, 7)
    out = []

    bm = bmesh.new()
    slab(bm, 0, L, rows=1, layers=1)
    nosing(bm, 0, L, 1)
    out.append(finish(bm, "step_safe", [stone, dark], 0.012))

    # Broken: a stub in the wall and the reinforcement it tore out of.
    bm = bmesh.new()
    slab(bm, 0, 0.24, 0, 1, right=(3.1, 0.17))
    for y, z, x in ((0.06, -0.05, 0.62), (0.15, -0.11, 0.48), (0.24, -0.06, 0.74)):
        a, b, c = Vector((0.12, y, z)), Vector((x * 0.72, y + 0.012, z - 0.012)), Vector((x, y - 0.03, z - 0.10))
        rod(bm, a, b, 0.0085, 2, 6)
        rod(bm, b, c, 0.0085, 2, 6)
    out.append(finish(bm, "step_broken", [stone, core, steel]))

    # Lossy: it holds, but a piece is gone from the end you would step on.
    bm = bmesh.new()
    slab(bm, 0, 1.02, 0, 1, right=(7.7, 0.26))
    rod(bm, (0.8, 0.09, -0.08), (1.24, 0.085, -0.095), 0.0085, 2, 6)
    rod(bm, (0.8, 0.21, -0.08), (1.17, 0.22, -0.09), 0.0085, 2, 6)
    nosing(bm, 0, 0.93, 3)
    out.append(finish(bm, "step_lossy", [stone, core, steel, dark]))

    # Untested: still boxed in its timber formwork.
    bm = bmesh.new()
    box(bm, (0, -0.012, -T - 0.012), (L, 0.014, 0.018))
    box(bm, (0, D - 0.014, -T - 0.012), (L, D + 0.012, 0.018))
    for i in range(9):
        x = 0.03 + i * 0.175
        box(bm, (x, 0.0, -T - 0.03), (x + 0.145, D, -T - 0.008), 0, (0, 0, random.uniform(-0.02, 0.02)))
    for x in (0.2, 0.8, 1.4):
        box(bm, (x, -0.035, -T - 0.04), (x + 0.05, -0.012, 0.045))
        box(bm, (x, D + 0.012, -T - 0.04), (x + 0.05, D + 0.035, 0.045))
    out.append(finish(bm, "step_untested", [wood], 0.003))

    # Full repair: the old stub, then brass cast against the fracture.
    bm = bmesh.new()
    slab(bm, 0, 0.24, 0, 1, right=(3.1, 0.17))
    slab(bm, 0.243, L, 2, left=(3.1, 0.17))
    nosing(bm, 0.45, L, 3)
    out.append(finish(bm, "step_full", [stone, core, brass, dark]))

    # Partial repair: walkable, with the lost rows left visibly missing.
    bm = bmesh.new()
    slab(bm, 0, 0.24, 0, 1, right=(3.1, 0.17))
    slab(bm, 0.243, 1.0, 2, left=(3.1, 0.17), right=(7.7, 0.20))
    slab(bm, 1.16, L, 2, left=(7.7, 0.20))
    for y in (0.07, 0.23):
        rod(bm, (0.9, y, -0.085), (1.3, y, -0.085), 0.011, 2)
    out.append(finish(bm, "step_partial", [stone, core, brass]))

    # The one-way door: a push bar on your side, nothing at all on the other.
    bm = bmesh.new()
    for x in (-0.62, 0.52):
        box(bm, (x, -0.09, 0), (x + 0.10, 0.09, 2.32), 1)
    box(bm, (-0.62, -0.09, 2.22), (0.62, 0.09, 2.36), 1)
    box(bm, (-0.52, -0.03, 0.015), (0.52, 0.03, 2.22), 0)
    for z0, z1 in ((0.18, 0.86), (1.16, 2.04)):
        box(bm, (-0.38, 0.026, z0), (0.38, 0.038, z1), 0)
    box(bm, (-0.42, -0.085, 1.0), (0.42, -0.055, 1.05), 2)
    for x in (-0.40, 0.37):
        box(bm, (x, -0.07, 0.985), (x + 0.03, -0.02, 1.065), 2)
    for z in (0.35, 1.1, 1.85):
        rod(bm, (-0.525, -0.045, z), (-0.525, -0.045, z + 0.14), 0.018, 1)
    out.append(finish(bm, "door", [paint, dark, brass], 0.006))

    # The crew's lamp.
    bm = bmesh.new()
    rod(bm, (0, 0, 0), (0, 0, 0.05), 0.085, 1, 24)
    rod(bm, (0, 0, 0.05), (0, 0, 0.21), 0.052, 0, 24)
    rod(bm, (0, 0, 0.21), (0, 0, 0.255), 0.078, 1, 24)
    for i in range(6):
        a = i * math.tau / 6
        x, y = math.cos(a) * 0.072, math.sin(a) * 0.072
        rod(bm, (x, y, 0.045), (x, y, 0.215), 0.0055, 1, 6)
    arc = [Vector((math.cos(t) * 0.075, 0, 0.25 + math.sin(t) * 0.11)) for t in (i * math.pi / 10 for i in range(11))]
    for p, q in zip(arc, arc[1:]):
        rod(bm, p, q, 0.006, 1, 6)
    out.append(finish(bm, "lamp", [glass, dark]))

    # Caged bulkhead light for the walls.
    bm = bmesh.new()
    box(bm, (-0.17, 0, -0.09), (0.17, 0.035, 0.09), 1)
    box(bm, (-0.135, -0.055, -0.058), (0.135, 0, 0.058), 0)
    for x in (-0.09, 0, 0.09):
        box(bm, (x - 0.005, -0.072, -0.078), (x + 0.005, -0.062, 0.078), 1)
    box(bm, (-0.15, -0.072, -0.005), (0.15, -0.062, 0.005), 1)
    out.append(finish(bm, "bulkhead", [glass, dark], 0.004))
    return out


def light(kind, at, energy, color, size=1.0, target=(0, 0, 0)):
    data = bpy.data.lights.new(kind, "AREA")
    data.energy, data.color, data.size = energy, color, size
    ob = bpy.data.objects.new(kind, data)
    ob.location = at
    ob.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(ob)


def contact_sheet(parts, path):
    steps = [p for p in parts if p.name.startswith("step")]
    for i, ob in enumerate(steps):
        ob.location = ((i % 2) * 2.0 - 1.85, 0, 1.85 - (i // 2) * 0.72)
        ob.rotation_euler = (math.radians(24), 0, math.radians(-6))
    spots = {"door": (3.0, 0, -0.2), "lamp": (4.15, -0.2, 0.0), "bulkhead": (4.2, 0, 1.45)}
    for ob in parts:
        if ob.name in spots:
            ob.location = spots[ob.name]
            ob.rotation_euler = (0, 0, math.radians(-18))
            if ob.name != "door":
                ob.scale = (2.1,) * 3
    scene = bpy.context.scene
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.035, 0.06, 0.052, 1)
    scene.world = world
    light("key", (-3, -5, 6), 520, (1, 0.93, 0.82), 2.5, (1, 0, 1))
    light("rim", (6, 3, 4), 380, (0.62, 0.9, 0.8), 2, (1, 0, 1))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 7.2
    cam.location = (1.35, -9, 2.1)
    cam.rotation_euler = (math.radians(83), 0, 0)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 24
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 1400, 760
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts = build()
    bpy.ops.export_scene.gltf(filepath=args[0], export_format="GLB", export_yup=True)
    for p in parts:
        print("ASSET", p.name, len(p.data.polygons), "faces")
    if len(args) > 1:
        contact_sheet(parts, args[1])


main()
