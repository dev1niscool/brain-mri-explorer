"""Export a native T1 crop and normalized callosal measurements using only the public viewer data.
Run python callosum.py REPO_DIR OUT_DIR
"""

import argparse
import gzip
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image


def cross(profile, start, end, outside, inside, fraction, rising):
    line = profile.astype(float)
    target = np.median(line[outside]) + fraction * (np.median(line[inside]) - np.median(line[outside]))
    for x in range(start, end):
        a, b = line[x : x + 2]
        if (rising and a <= target < b) or (not rising and a >= target > b):
            return x + (target - a) / (b - a)
    return np.nan


def edges(image, row, fraction):
    line = image[row]
    genu = cross(line, 155, 165, slice(153, 158), slice(165, 174), fraction, True)
    splenium = cross(line, 314, 324, slice(320, 324), slice(310, 315), fraction, False)
    return genu, splenium


def thickness(image, col, fraction):
    line = image[:, col]
    upper = cross(line, 196, 203, slice(194, 199), slice(203, 211), fraction, True)
    lower = cross(line, 209, 220, slice(217, 220), slice(203, 211), fraction, False)
    return upper, lower


parser = argparse.ArgumentParser()
parser.add_argument("repo", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
data = args.repo / "public/data"
record = next(
    row
    for row in json.loads((data / "linked-series.json").read_text())["series"]
    if row["id"] == "t1-sagittal"
)
content = gzip.decompress((data / record["file"]).read_bytes())
pixels = np.frombuffer(content, "uint8", offset=record["voxelOffset"]).reshape(record["dims"], order="F")
plane = pixels[12].T[::-1, ::-1]
left, top, right, bottom = 125, 155, 355, 290
width, height = right - left, bottom - top
lo, hi = 10, 94
crop = np.rint(
    np.clip((plane[top:bottom, left:right].astype(np.float32) - lo) / (hi - lo), 0, 1) * 255
).astype(np.uint8)
out = args.output
out.mkdir(parents=True, exist_ok=True)
name = "callosum-sagittal-t1.png"
Image.fromarray(crop).save(out / name, optimize=True)
with Image.open(out / name) as image:
    assert image.mode == "L" and image.size == (width, height) and not image.info
    assert np.array_equal(np.asarray(image), crop)
raw = (out / name).read_bytes()
pos = 8
chunks = []
while pos < len(raw):
    size = struct.unpack_from(">I", raw, pos)[0]
    chunks.append(raw[pos + 4 : pos + 8])
    pos += 12 + size
assert set(chunks) == {b"IHDR", b"IDAT", b"IEND"}


def norm(x, y):
    # SVG origin is the top left cell edge; MRI integer indices locate voxel centers.
    return {"x": round((x - left + 0.5) / width, 6), "y": round((y - top + 0.5) / height, 6)}


genu, splenium = edges(plane, 242, 0.5)
upper, lower = thickness(plane, 240, 0.5)
coords = {
    "image": name,
    "width": width,
    "height": height,
    "source": "Sagittal T1",
    "sliceNumber": 13,
    "sliceCount": 26,
    "orientation": {"left": "Anterior", "top": "Superior"},
    "coordinates": "Normalized to the visible image. Origin upper left.",
    "landmarks": {
        "genu": norm(genu, 242),
        "splenium": norm(splenium, 242),
        "midbodySuperior": norm(240, upper),
        "midbodyInferior": norm(240, lower),
    },
    "chordBracketY": norm(240, 265)["y"],
}
spacing = np.linalg.norm(np.array(record["affine"]).reshape(4, 4)[:3, :3], axis=0)
coords["measurementsMm"] = []
for one in (13, 14):
    image = pixels[one - 1].T[::-1, ::-1]

    def span(axis, pair):
        return round(float(np.diff(pair).item() * spacing[axis]), 2)

    lengths = [span(1, edges(image, y, f)) for y in (237, 239, 241, 243, 245) for f in (0.35, 0.5, 0.65)]
    widths = [
        span(2, thickness(image, x, f)) for x in (236, 238, 240, 242, 244) for f in (0.35, 0.5, 0.65)
    ]
    coords["measurementsMm"].append(
        {
            "slice": one,
            "chord": span(1, edges(image, 242, 0.5)),
            "thickness": span(2, thickness(image, 240, 0.5)),
            "chordRange": [np.nanmin(lengths), np.nanmax(lengths)],
            "thicknessRange": [np.nanmin(widths), np.nanmax(widths)],
            "usableChords": int(np.isfinite(lengths).sum()),
            "usableThicknesses": int(np.isfinite(widths).sum()),
        }
    )
(out / "callosum.json").write_text(json.dumps(coords, indent=2, allow_nan=False) + "\n")
