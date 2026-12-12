"""Calculate probabilistic volumes, hard-label overlaps and matched axial examples."""

from pathlib import Path
import json
import numpy as np
from PIL import Image
from scipy import ndimage
from measure_b2p_labels import measure

# Brain2Print ID to paired FreeSurfer fields in the public aseg table.
SUFFIXES = [
    "CerebralWhiteMatterVol",
    "CortexVol",
    "Lateral-Ventricle",
    "Inf-Lat-Vent",
    "Cerebellum-White-Matter",
    "Cerebellum-Cortex",
    "Thalamus-Proper",
    "Caudate",
    "Putamen",
    "Pallidum",
    None,
    None,
    None,
    "Hippocampus",
    "Amygdala",
    "Accumbens-area",
    "VentralDC",
]


# Ascending unique SynthSeg 2.0 IDs. Triplets map left, right, and Brain2Print class.
IDS = [
    0,
    2,
    3,
    4,
    5,
    7,
    8,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    24,
    26,
    28,
    41,
    42,
    43,
    44,
    46,
    47,
    49,
    50,
    51,
    52,
    53,
    54,
    58,
    60,
]
REGIONS = {
    "Hippocampus": (17, 53, 14),
    "Thalamus": (10, 49, 7),
    "Cerebral cortex": (3, 42, 2),
    "Cerebral white matter": (2, 41, 1),
    "Cerebellar cortex": (8, 47, 6),
    "Cerebellar white matter": (7, 46, 5),
    "Caudate": (11, 50, 8),
    "Putamen": (12, 51, 9),
    "Pallidum": (13, 52, 10),
    "Amygdala": (18, 54, 15),
    "Nucleus accumbens": (26, 58, 16),
    "Ventral diencephalon": (28, 60, 17),
    "Lateral ventricle, main part": (4, 43, 3),
    "Inferior ventricular horn": (5, 44, 4),
    "Third ventricle": (14, None, 11),
    "Fourth ventricle": (15, None, 12),
    "Brainstem": (16, None, 13),
    "Other CSF label": (24, None, None),
}


def example(out, seq, z, im, seg, indices, tag):
    # Neurological display, anterior up. Retain intracranial signal only.
    crop = seg[:, :, z].T[::-1]
    gray = np.where(crop > 0, np.clip(im[:, :, z].T[::-1] * 360, 0, 255), 0)
    Image.fromarray(gray.astype("u1")).save(out / f"{seq}-{z}.png", optimize=True)
    overlay = np.zeros((*crop.shape, 4), dtype="u1")
    for channel, color in zip(indices, [(103, 238, 213), (255, 153, 186)]):
        mask = crop == channel
        assert mask.any()
        overlay[mask] = [*color, 148]
        overlay[mask & ~ndimage.binary_erosion(mask)] = [*color, 248]
    Image.fromarray(overlay).save(out / f"{seq}-mask-{tag}.png", optimize=True)


def regions(work, out):
    series = ["t1", "t2"]
    entries = json.loads(Path("public/data/linked-series.json").read_text())["series"]
    meta = [next(r for r in entries if r["id"] == s + "-axial") for s in series]
    assert meta[0]["affine"] == meta[1]["affine"] and meta[0]["dims"] == meta[1]["dims"]
    b2p = measure()
    seg, totals, images = {}, {}, {}
    for s in series:
        seg[s] = np.load(work / f"{s}-labels.npy")
        images[s] = np.load(work / f"{s}-image.npy")
        totals[s] = np.array(json.loads((work / f"{s}-channels.json").read_text()))
        assert seg[s].shape == images[s].shape == (192, 224, 189)
        assert np.array_equal(np.unique(seg[s]), np.arange(len(IDS)))
        assert abs(totals[s].sum() * 1000 - seg[s].size) < 3
    sagittal = np.array(json.loads((work / "sag-channels.json").read_text()))
    assert len(sagittal) == len(IDS) and abs(sagittal.sum() * 1000 - 170 * 224 * 192) < 3
    rows = []
    for tag, (name, (a, b, other)) in enumerate(REGIONS.items()):
        indices = [IDS.index(i) for i in (a, b) if i]
        masks = [np.isin(seg[s], indices) for s in series]
        # Select one plane with good representation in both contrasts.
        z = int(np.minimum(*(m.sum(axis=(0, 1)) for m in masks)).argmax())
        dice = 2 * (masks[0] & masks[1]).sum() / sum(m.sum() for m in masks)
        row = dict(label=name, ids=[IDS[i] for i in indices], z=z, dice=round(float(dice), 3))
        row["sag"] = dict(total=round(float(sagittal[indices].sum()), 4))
        if other:
            row["b2pId"] = other
            if b:
                row["referenceField"] = SUFFIXES[other - 1]
            row["b2p"] = next(x["ml"] for x in b2p["classes"] if x["label"] == other)
        for s in series:
            parts = totals[s][indices]
            row[s] = dict(total=round(float(sum(parts)), 4))
            if b:
                left, right = map(float, parts)
                row[s].update(
                    left=left, right=right, asymmetry=round(200 * (left - right) / (left + right), 3)
                )
            example(out, s, z, images[s], seg[s], indices, tag)
        rows.append(row)
    assert sorted(i for r in rows for i in r["ids"]) == IDS[1:]
    tissue = {
        s: round(sum(row[s]["total"] for row in rows if row["ids"][0] not in (4, 5, 14, 15, 24)), 4)
        for s in ("t1", "t2", "sag")
    }
    return {
        "method": "Local SynthSeg-robust 2.0 implementation on 8-bit display images (axial T1, axial T2, separate sagittal T1). Probability-weighted mL. Dice uses paired hard labels on the same resampled grid. B2P uses hard labels on its own grid.",
        "asymmetry": "200 × (left − right)/(left + right) in percent",
        "tissueMl": tissue,
        "regions": rows,
        "brain2print": b2p,
    }


if __name__ == "__main__":
    import sys

    work, out = map(Path, sys.argv[1:3])
    (work / "regional.json").write_text(json.dumps(regions(work, out), indent=2, allow_nan=False) + "\n")
