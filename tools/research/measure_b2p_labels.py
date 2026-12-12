"""Compute aggregate volumes of the site's public 18-class NIfTI using NumPy.

Run from the site root: python path/to/measure_b2p_labels.py > result.json
"""

import gzip
import hashlib
import json
from pathlib import Path
import struct

import numpy as np


DATA = Path("public/data")
MODEL = Path("vendor/brain2print/models/model18cls")
VENTRICLES = (3, 4, 11, 12)
TISSUE = tuple(i for i in range(1, 18) if i not in VENTRICLES)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def rounded(number):
    return round(float(number), 4)


def measure():
    descriptor = read_json(DATA / "b2p-result.json")
    record = descriptor["publicDisplay"]["segmentation"]
    labels = read_json(MODEL / "labels.json")
    check(labels == descriptor["selectedModel"]["labels"], "Model labels differ")
    names = [labels[str(i)] for i in range(18)]
    check(names == read_json(MODEL / "colormap.json")["labels"], "Colormap labels differ")

    compressed = (DATA / "display-b2p-segmentation.nii.gz").read_bytes()
    check(hashlib.sha256(compressed).hexdigest() == record["sha256"], "Display hash differs")
    raw = gzip.decompress(compressed)
    dims = struct.unpack_from("<8h", raw, 40)
    dims3 = dims[1:4]
    check(
        struct.unpack_from("<i", raw)[0] == 348 and dims[0] == 3 and raw[344:348] == b"n+1\0",
        "Expected 3D single-file NIfTI-1",
    )
    check(
        list(dims3) == record["dimensions"] and struct.unpack_from("<2h", raw, 70) == (2, 8),
        "Expected registered uint8 display volume",
    )
    check(
        struct.unpack_from("<h", raw, 254)[0] > 0 and raw[123] & 7 == 2, "Expected sform and millimeters"
    )
    offset = struct.unpack_from("<f", raw, 108)[0]
    check(
        offset.is_integer() and offset >= 352 and len(raw) == offset + np.prod(dims3),
        "Invalid display payload size",
    )
    affine = np.array(struct.unpack_from("<12f", raw, 280)).reshape(3, 4)
    check(
        np.allclose(affine, np.array(record["affine"]).reshape(4, 4)[:3], atol=1e-5),
        "NIfTI affine differs from public metadata",
    )
    spacing = np.linalg.norm(affine[:, :3], axis=0)
    voxel_mm3 = abs(np.linalg.det(affine[:, :3]))
    check(
        np.allclose(spacing, record["spacingMm"]) and np.isclose(voxel_mm3, np.prod(spacing)),
        "Expected the documented orthogonal anatomical grid",
    )
    vox_ml = voxel_mm3 / 1000.0
    volume = np.frombuffer(raw, np.uint8, offset=int(offset)).reshape(dims3, order="F")
    counts = np.bincount(volume.ravel(), minlength=18)
    check(len(counts) == 18 and np.all(counts > 0), "Expected all 18 known label values")
    original = np.zeros(18)
    classes = []
    check({row["label"] for row in record["classes"]} == set(range(18)), "Missing label metadata")
    for cls in record["classes"]:
        i = cls["label"]
        check(
            counts[i] == cls["displayVoxels"]
            and np.isclose(counts[i] * voxel_mm3, cls["displayVolumeMm3"]),
            "Display class mismatch",
        )
        original[i] = cls["originalVolumeMm3"] / 1000
        if i:
            classes.append(
                {
                    "label": i,
                    "name": names[i],
                    "voxels": int(counts[i]),
                    "ml": rounded(counts[i] * vox_ml),
                    "originalGridMl": rounded(original[i]),
                }
            )

    ml = counts * vox_ml
    groups = {
        "allNonzero": tuple(range(1, 18)),
        "labelledTissue": TISSUE,
        "ventricles": VENTRICLES,
        "cerebralCortexAndWhiteMatter": (1, 2),
        "cerebellarCortexAndWhiteMatter": (5, 6),
    }

    def total(values, ids):
        return float(values[list(ids)].sum())

    aggregates = {
        name: {
            "labelIds": list(ids),
            "ml": rounded(total(ml, ids)),
            "originalGridMl": rounded(total(original, ids)),
        }
        for name, ids in groups.items()
    }
    ratios = {
        "cerebralCortexPercentOfCerebralCortexAndWhiteMatter": 100 * ml[2] / (ml[1] + ml[2]),
        "cerebellarCortexPercentOfCerebellarCortexAndWhiteMatter": 100 * ml[6] / (ml[5] + ml[6]),
        "cerebellarCortexAndWhiteMatterPercentOfLabelledTissue": 100
        * (ml[5] + ml[6])
        / total(ml, TISSUE),
        "ventricularPercentOfAllNonzeroLabels": 100 * total(ml, VENTRICLES) / ml[1:].sum(),
    }

    # Reproduce the site-specific fitted plane used by tools/build_top_outlines.py.
    center = np.array(read_json(DATA / "manifest.json")["centerWorldRAS"]) + [1.123, 0, 0]
    right = np.array([1, -0.092636, -0.051338])
    right /= np.linalg.norm(right)
    ijk = np.array(np.nonzero(volume))
    cls_at = volume[tuple(ijk)]
    signed = (right @ affine[:, :3]) @ ijk + right @ (affine[:, 3] - center)
    bilateral = {}
    for name, ids in {
        "cerebralWhiteMatter": (1,),
        "cerebralCortex": (2,),
        "cerebralCortexAndWhiteMatter": (1, 2),
        "caudate": (8,),
        "putamen": (9,),
        "hippocampus": (14,),
    }.items():
        d = signed[np.isin(cls_at, ids)]
        left = np.count_nonzero(d < 0)
        lower = np.count_nonzero(d < -2)
        upper = np.count_nonzero(d < 2)
        bilateral[name] = {
            "labelIds": list(ids),
            "leftMl": rounded(left * vox_ml),
            "rightMl": rounded((len(d) - left) * vox_ml),
            "within2mmOfPlaneMl": rounded((upper - lower) * vox_ml),
            "leftMlRangeFor2mmPlaneTranslation": [rounded(lower * vox_ml), rounded(upper * vox_ml)],
        }

    independent = read_json(DATA / "brain-volume-comparison.json")["scan"]
    return {
        "source": "public/data/display-b2p-segmentation.nii.gz",
        "grid": {
            "dimensions": list(dims3),
            "spacingMm": list(spacing),
            "voxelVolumeMm3": rounded(voxel_mm3),
        },
        "classes": sorted(classes, key=lambda cls: cls["label"]),
        "aggregates": aggregates,
        "percentages": {k: rounded(v) for k, v in ratios.items()},
        "approximateSideSplits": bilateral,
        "crossChecks": {
            "displayCountsAndVolumesMatchOriginalDescriptorForAll18Labels": True,
            "independentSynthSegTissueMl": {k: v["ml"] for k, v in independent.items()},
            "brain2PrintMinusSynthSegT1TissueMl": rounded(total(ml, TISSUE) - independent["t1"]["ml"]),
        },
        "limitations": [
            "Label 0 is unknown/background. Its voxels are excluded from the measurements.",
            "Nearest-neighbor display sampling on the 1.25 mm grid cannot recover detail between 5 mm source slices at 6.5 mm spacing. Upper cortical coverage is incomplete.",
            "Ventricular labels exclude other CSF spaces. No intracranial-volume denominator is available here.",
            "Side splits partition pooled model labels using the fitted scanner-RAS plane in tools/build_top_outlines.py. Translating the plane by 2 mm in either direction measures sensitivity to plane position only.",
            "Brain2Print and SynthSeg use different labeling methods. Differences between their estimates do not measure anatomical change or establish clinical findings.",
        ],
    }


if __name__ == "__main__":
    print(json.dumps(measure(), indent=2, allow_nan=False))
