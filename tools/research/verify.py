"""Offline checks for the published dataset, links between images and values, and study outputs."""

import gzip
import csv
import json
import math
from pathlib import Path
import struct

from PIL import Image

DATA = Path("public/data/research")
atlas = json.loads((DATA / "atlas.json").read_text())
regions = atlas["regional"]["regions"]
assert len(regions) == 18
assert len(set(i for r in regions for i in r["ids"])) == 32
expected = {"callosum-sagittal-t1.png", "diffusion.png"}
flipped = set()
for i, r in enumerate(regions):
    assert 0 < r["dice"] <= 1
    for seq in ("t1", "t2"):
        expected.add(f"{seq}-{r['z']}.png")
        mask = f"{seq}-mask-{i}.png"
        expected.add(mask)
        with Image.open(DATA / mask) as im:
            assert im.size == (192, 224) and im.mode == "RGBA"
            assert im.getbbox() is not None
        v = r[seq]
        if len(r["ids"]) > 1:
            assert math.isclose(v["left"] + v["right"], v["total"])
            assert abs(200 * (v["left"] - v["right"]) / v["total"] - v["asymmetry"]) < 0.00051
            counts = r["referenceSides"]
            assert sum(counts[k] for k in ("left", "right", "equal")) == 928
    if r["t1"].get("asymmetry", 0) * r["t2"].get("asymmetry", 0) < 0:
        flipped.add(r["label"])
assert flipped == {"Thalamus", "Putamen"}
assert expected == {f.name for f in DATA.glob("*.png")}
for name in expected:
    # Only raster data, no text or other metadata chunks.
    content = (DATA / name).read_bytes()
    pos = 8
    while pos < len(content):
        size = struct.unpack_from(">I", content, pos)[0]
        assert content[pos + 4 : pos + 8] in (b"IHDR", b"IDAT", b"IEND")
        pos += size + 12
    assert pos == len(content)
    with Image.open(DATA / name) as im:
        im.verify()

study = atlas["study"]
assert study["ranks"][0]["male"]["below"] == [223, 247]
assert study["ranks"][3]["male"]["below"] == [419, 431]
assert study["ranks"][3]["male"]["b2pBelow"] == 206
assert len(study["hand"]["outcomes"]) == 9
assert min(row["pHolm"] for row in study["hand"]["outcomes"]) > 0.05
assert study["cognition"]["scoreSumsVerified"] == study["cognition"]["n"] == 926
for measurement in atlas["callosum"]["measurementsMm"]:
    assert round(measurement["chord"], 1) == 74.6
    assert measurement["usableChords"] == measurement["usableThicknesses"] == 15
poses = atlas["shape"]["poses"]
assert len(poses) == 9
for key, bounds in (("rightAnteriorTipLeadMm", (1, 3)), ("leftPosteriorTipLeadMm", (1, 4))):
    offsets = [
        m[key] for pose, models in poses.items() if pose != "uncorrectedScanner" for m in models.values()
    ]
    assert (min(offsets), max(offsets)) == bounds
with (DATA / "measurements.csv").open(newline="") as f:
    rows = list(csv.DictReader(f))
    assert all(math.isfinite(float(r["value"])) for r in rows)
print(
    f"Verified {len(expected)} PNGs, {len(regions)} regions, {len(rows)} data rows and reference checks."
)

for source in ("t1", "t2", "sag", "print"):
    raw = (DATA / f"{source}.bin.gz").read_bytes()
    assert raw[3:8] == bytes(5)
    decoded = gzip.decompress(raw)
    assert len(decoded) == (26 if source == "sag" else 29) * 512 * 512
    expected_ids = set(range(18)) if source == "print" else {0} | {i for r in regions for i in r["ids"]}
    assert set(decoded) == expected_ids
    if source in ("t1", "t2"):
        # Neurological axial display has left hippocampus at screen left.
        for label in (17, 53):
            pixels = [i % 512 for i, x in enumerate(decoded) if x == label]
            assert (sum(pixels) / len(pixels) < 256) == (label == 17)
print("Verified native masks, acquisition dimensions and axial laterality.")
