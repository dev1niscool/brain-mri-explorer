"""Render the skull angle selector and portable posters with Blender Cycles."""

import argparse
from math import cos, radians, sin
from pathlib import Path

import bpy
import numpy as np
from display_mesh import decode
from mathutils import Color, Matrix, Vector

POSES = {
    "oblique": (47, 10),
    "front": (90, 0),
    "left": (0, 2),
    "right": (180, 2),
    "back": (-90, 1),
    "crown": (-90, 90),
    "base": (90, -90),
}


def rgb(hexcode):
    color = Color(tuple(int(hexcode[i : i + 2], 16) / 255 for i in (0, 2, 4)))
    return (*color.from_srgb_to_scene_linear(), 1)


def item(name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


def light(name, xyz, hue, power, w, h):
    lamp = bpy.data.lights.new(name, "AREA")
    lamp.color = rgb(hue)[:3]
    lamp.energy = power
    lamp.shape, lamp.size, lamp.size_y = "RECTANGLE", w, h
    obj = item(name, lamp)
    obj.parent = camera
    obj.location = Vector(xyz) - Vector((0.0, 0.0, 0.62))
    obj.rotation_euler = (-Vector(xyz)).to_track_quat("-Z", "Y").to_euler()


def aim(yaw, pitch, center, span):
    a, b = radians(yaw), radians(pitch)
    x = [-sin(a), -cos(a), 0]
    y = [sin(b) * cos(a), -sin(b) * sin(a), cos(b)]
    z = [-cos(a) * cos(b), sin(a) * cos(b), sin(b)]
    camera.rotation_euler = Matrix([x, y, z]).transposed().to_euler()
    camera.location = Vector(center) * 0.001 + Vector(z) * 0.62
    camera.data.ortho_scale = 0.001 * span


p = argparse.ArgumentParser()
p.add_argument("geometry", type=Path)
p.add_argument("angles", nargs="*", help="Any of " + ", ".join(POSES))
p.add_argument("--size", default=1024, type=int)
p.add_argument("--samples", default=24, type=int)
p.add_argument("--threads", default=3, type=int)
p.add_argument("--out", default=Path("portraits"), type=Path)
p.add_argument("--span", default=222, type=float)
p.add_argument("--center", nargs=3, default=(0.0, 7.0, -1.0), type=float)
opt = p.parse_args()
opt.out.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
r = scene.render
r.engine = "CYCLES"
r.resolution_x = r.resolution_y = opt.size
r.resolution_percentage = 100
r.threads_mode, r.threads = "FIXED", opt.threads
r.use_stamp = False
r.film_transparent = True
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGBA"
r.image_settings.color_depth = "8"
c = scene.cycles
c.device = "CPU"
c.samples = opt.samples
c.use_adaptive_sampling = opt.samples >= 8
c.adaptive_min_samples = 5
c.adaptive_threshold = 0.05
c.use_denoising = True
c.denoiser = "OPENIMAGEDENOISE"
c.max_bounces, c.diffuse_bounces, c.glossy_bounces = 4, 2, 2
c.sample_clamp_indirect = 3.0
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = -0.26
scene.world = bpy.data.worlds.new("Dusk")
scene.world.use_nodes = True
world = scene.world.node_tree.nodes.get("Background")
world.inputs["Color"].default_value = rgb("94a9db")
world.inputs["Strength"].default_value = 0.11
camera = scene.camera = item("Camera", bpy.data.cameras.new("Camera"))
camera.data.type, camera.data.clip_start, camera.data.clip_end = "ORTHO", 0.01, 9.0
light("Softbox", (-0.21, 0.245, 0.31), "ffefd7", 3.72, 0.22, 0.19)
light("Blue rim", (0.22, 0.065, -0.15), "7bbcff", 2.8, 0.095, 0.28)
light("Crown", (-0.10, 0.20, -0.19), "fbe9db", 1.25, 0.16, 0.07)
light("Fill", (0.22, 0.16, 0.20), "abc8ff", 0.54, 0.19, 0.18)
light("Bounce", (-0.18, -0.18, 0.02), "ffc5ae", 0.45, 0.22, 0.17)
light("Front", (-0.00, -0.05, 0.29), "fff6ef", 0.19, 0.14, 0.15)

vertices, faces, visibility = decode(opt.geometry)
mesh = bpy.data.meshes.new("Estimated bone")
mesh.from_pydata((0.001 * vertices).tolist(), [], faces.tolist())
mesh.update()
mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
material = bpy.data.materials.new("Ivory")
material.use_nodes = True
bsdf = material.node_tree.nodes.get("Principled BSDF")
# Reuse the same hemispherical visibility as the web viewer to make
# recessed surfaces legible at the small scale of the angle selector.
samples = np.clip(visibility * 1.06, 0.0, 1.0)
albedo = np.empty((len(samples), 4), dtype="f4")
albedo[:] = rgb("ebd9bf")
albedo[:, :3] *= 0.27 + 0.73 * samples[:, None] ** 0.86
value = mesh.color_attributes.new("Ivory", type="FLOAT_COLOR", domain="POINT")
value.data.foreach_set("color", albedo.ravel())
color = material.node_tree.nodes.new("ShaderNodeVertexColor")
color.layer_name = value.name
material.node_tree.links.new(color.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.52
mesh.materials.append(material)
item("Bone", mesh)
for key in opt.angles or POSES:
    if key not in POSES:
        p.error("Unknown angle " + key)
    aim(*POSES[key], opt.center, opt.span)
    r.filepath = str((opt.out / (key + ".png")).resolve())
    bpy.ops.render.render(write_still=True)
