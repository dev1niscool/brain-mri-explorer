"""Generate the AI tab's two-dimensional profiles from the existing display meshes.

Run from the site root with NumPy, SciPy and contourpy. Units are millimeters.
The midline fit is specific to these three public renderings. Do not reuse it
for a different scan. These comparisons describe outlines, not tissue volume.
"""
import json
from pathlib import Path
import struct

import contourpy
import numpy as np
from scipy.ndimage import binary_fill_holes

DATA = Path("public/data")
CENTER = np.array(json.loads((DATA/"manifest.json").read_text())["centerWorldRAS"])
# Median of approximate midplane fits to central T1 axial, T2 axial and T1
# sagittal anatomy by minimizing differences in reflected signal. Plane in
# centered RAS: x - .092636 y - .051338 z = 1.123 mm.
OFFSET = np.array([1.123, 0., 0.])
RIGHT = np.array([1., -.092636, -.051338])
RIGHT /= np.linalg.norm(RIGHT)
FRONT = np.array([0., 1., 0.])
FRONT -= (FRONT @ RIGHT)*RIGHT
FRONT /= np.linalg.norm(FRONT)
AXES = np.stack([RIGHT, -FRONT, np.cross(RIGHT, FRONT)], axis=1)


def surface(name):
    data = (DATA/name).read_bytes()
    if name.endswith(".mz3"):
        magic, flags, faces, vertices, skip = struct.unpack_from("<HHIII", data)
        assert (magic, flags, skip) == (23117, 3, 0)
        indices = np.frombuffer(data, "<u4", faces*3, 16).reshape(-1, 3)
        points = np.frombuffer(data, "<f4", vertices*3, 16+faces*12).reshape(-1, 3)
        triangles = points[indices] - CENTER
    else:
        record = np.dtype([("n","<f4",3),("p","<f4",(3,3)),("attr","<u2")])
        triangles = np.frombuffer(data, record, offset=84)["p"]
    aligned = (triangles - OFFSET) @ AXES
    if name == "head.stl":
        # Restrict this comparison to the upper scalp, excluding the face.
        aligned = aligned[aligned[:, :, 2].min(axis=1) >= 18]
    edges = aligned[:, [0,1,2], :2].reshape(-1, 2)
    return edges, aligned[:, [1,2,0], :2].reshape(-1, 2)


def simplify(points, tol=.19):
    if len(points) <= 2:
        return points
    delta = points[-1]-points[0]
    scale = max(1e-8, delta @ delta)
    relative = points - points[0]
    distance = np.linalg.norm(relative-np.clip((relative@delta)/scale,0,1)[:,None]*delta,axis=1)
    at = distance.argmax()
    if distance[at] <= tol:
        return points[[0,-1]]
    return np.vstack([simplify(points[:at+1],tol)[:-1],simplify(points[at:],tol)])


def profile(name):
    a, b = surface(name)
    # Measure the two outside intersections with the projected triangles
    # before simplifying the display outline. SVG y increases toward the back.
    levels = []
    for y in [-45, 0, 45]:
        span = (a[:,1] > y) != (b[:,1] > y)
        begin, delta = a[span], b[span]-a[span]
        x = begin[:,0] + (y-begin[:,1])*delta[:,0]/delta[:,1]
        levels.append([round(x.min(),2), round(x.max(),2)])
    # Trace densely sampled projected edges on a 0.1 mm drawing grid.
    # Only keep the outside perimeter. Interior holes are irrelevant here.
    grid = np.zeros((2201,2201), bool)
    delta = b-a
    steps = np.ceil(np.abs(delta).max(axis=1)*11).astype(int)
    for end in range(8, steps.max()+8, 8):
        use = (steps > end-8) & (steps <= end)
        start, direction = a[use], delta[use]
        for f in np.linspace(0, 1, end+1):
            col, row = np.rint((start+f*direction)*10+1100).astype(int).T
            grid[row,col] = True
    rings = contourpy.contour_generator(z=binary_fill_holes(grid)).lines(.5)
    outline = simplify((max(rings, key=len)-1100)/10)
    path = "M" + " ".join(f"{x:.1f},{y:.1f}" for x,y in outline) + "Z"
    assert all(x<0<y for x,y in levels)
    return {"path":path, "levels":levels}


if __name__ == "__main__":
    models = {"b2p":"b2p-brain.mz3", "hd":"brain.stl", "head":"head.stl"}
    profiles = {name:profile(file) for name,file in models.items()}
    (DATA/"top-outlines.json").write_text(json.dumps(profiles, indent=2)+"\n")
