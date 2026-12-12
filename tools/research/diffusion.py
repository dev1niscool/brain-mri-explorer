"""Measure within-scan display contrast in three manually located regions.

Run: python diffusion.py . OUTPUT
Requires numpy and Pillow. Outputs JSON and the measurement-location sheet in OUTPUT.
Display coordinates use the radiological full native plane: upper-left origin, x rightward, y downward.
"""

import argparse
import gzip
import hashlib
import itertools
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("repo", type=Path)
parser.add_argument("out", type=Path)
args = parser.parse_args()
out = args.out
data = args.repo / "public/data"
catalog = {v["id"]: v for v in json.loads((data / "linked-series.json").read_text())["series"]}


def read(name):
    meta = catalog[name]
    raw = (data / meta["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == meta["sha256"]
    buf = gzip.decompress(raw)
    assert struct.unpack_from("<4h", buf, 40) == (3, 256, 256, 29)
    assert struct.unpack_from("<2h", buf, 70) == (2, 8)
    assert struct.unpack_from("<2f", buf, 112) == (1.0, 0.0)
    assert struct.unpack_from("<h", buf, 254)[0] > 0
    affine = np.eye(4)
    affine[:3] = np.array(struct.unpack_from("<12f", buf, 280)).reshape(3, 4)
    assert np.allclose(affine, np.array(meta["affine"]).reshape(4, 4))
    img = np.frombuffer(buf, dtype="u1", offset=int(struct.unpack_from("<f", buf, 108)[0])).reshape(
        29, 256, 256
    )
    return img[:, ::-1, ::-1], affine


volumes = {}
volumes["ADC"], adc_affine = read("adc")
volumes["b1000"], dwi_affine = read("dwi-b1000")
corners = np.array([(*p, 1) for p in itertools.product((0, 255), (0, 255), (0, 28))])
max_offset = np.linalg.norm((corners @ (adc_affine - dwi_affine).T)[:, :3], axis=1).max()
assert max_offset < 0.01

# index 1–29 then (display x, display y, ellipse radii) for each sample.
regions = {
    "Bilateral thalamic tissue": [(z, x, 143, 5, 5) for z in (15, 16) for x in (116, 137)],
    "Bilateral deep cerebral white matter": [
        (z, x, 124, 8, 9) for z in (20, 21, 22) for x in (100, 151)
    ],
    "Right lateral ventricle, posterior CSF sample": [(17, 100, 162, 3, 3), (18, 109, 154, 3, 3)],
}
colors = ["#ffb778", "#6ad6ec", "#ecb2ff"]
Y, X = np.ogrid[:256, :256]


def sample(volume, rois, dx=0, dy=0):
    return np.concatenate(
        [
            volume[z - 1, ((X - x - dx) / rx) ** 2 + ((Y - y - dy) / ry) ** 2 <= 1]
            for z, x, y, rx, ry in rois
        ]
    )


res = {
    "units": "stored 8-bit public display levels 0–255, measured independently by sequence",
    "physical_ADC_units_verified": False,
    "maximum_grid_corner_difference_mm": float(max_offset),
    "regions": {},
}
for name, rois in regions.items():
    subset = {}
    for seq, volume in volumes.items():
        vals = sample(volume, rois)
        q = np.percentile(vals, [25, 50, 75])
        shifted = [
            float(np.median(sample(volume, rois, dx, dy)))
            for dx, dy in [(0, 0), (-2, 0), (2, 0), (0, -2), (0, 2)]
        ]
        subset[seq] = {
            "display_pixel_count": int(vals.size),
            "quartile1_median_quartile3": q.tolist(),
            "median_by_slice": {
                str(z): float(np.median(sample(volume, [r for r in rois if r[0] == z])))
                for z in sorted({r[0] for r in rois})
            },
            "median_range_with_2pixel_cardinal_shifts": [min(shifted), max(shifted)],
        }
    res["regions"][name] = {"rois": rois, "measurements": subset}
(out / "diffusion.json").write_text(json.dumps(res, indent=2) + "\n")

# Constant window on every slice in a sequence, used only to render this QA figure.
slices = [15, 16, 17, 18, 20, 21, 22]
sheet = Image.new("RGB", (7 * 169, 2 * 178 + 32), "#10171d")
draw = ImageDraw.Draw(sheet)
for row, (seq, stack) in enumerate(volumes.items()):
    lo, hi = {"ADC": (0, 190), "b1000": (0, 57)}[seq]
    for col, z in enumerate(slices):
        gray = np.clip((stack[z - 1].astype(float) - lo) / (hi - lo) * 255, 0, 255).astype("u1")
        x0, y0 = 42, 48
        img = Image.fromarray(gray).convert("RGB").crop((x0, y0, x0 + 169, y0 + 159))
        annot = ImageDraw.Draw(img)
        for (name, rois), color in zip(regions.items(), colors):
            for zz, x, y, rx, ry in rois:
                if zz == z:
                    annot.ellipse((x - rx - x0, y - ry - y0, x + rx - x0, y + ry - y0), outline=color)
        sx, sy = col * 169, row * 178
        sheet.paste(img, (sx, sy + 17))
        draw.text((sx + 4, sy + 1), f"{seq}   slice {z}", fill="white")
for i, (name, color) in enumerate(zip(regions, colors)):
    draw.text((i * 389 + 4, 362), name, fill=color)
sheet.save(out / "diffusion.png")
