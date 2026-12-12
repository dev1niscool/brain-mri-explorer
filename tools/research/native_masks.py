"""Project hard labels onto the acquired display slices. Run from the site root.

    python native_masks.py WORK_DIR OUTPUT_DIR

WORK_DIR contains t1-labels.npy, t2-labels.npy and sag-labels.npy, produced by
measure_robust.py. Each output is uint8 in C-order (slice, screen row, column).
Axial uses left at left, anterior at top, and increasing source Z. Sagittal uses
anterior at left, superior at top, and increasing source X. Requires NumPy and SciPy.
"""

import argparse
import gzip
import io
import json
import struct
from pathlib import Path

import numpy as np
from scipy.ndimage import affine_transform


# Sorted unique IDs from BBillot/SynthSeg synthseg_segmentation_labels_2.0.npy.
SYNTHSEG_IDS = np.array(
    [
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
    ],
    dtype=np.uint8,
)


def nn(source, matrix, offset, shape):
    # Whole voxels including half a voxel at the edges; exterior is background.
    return affine_transform(
        source,
        matrix,
        offset=offset,
        output_shape=shape,
        order=0,
        mode="grid-constant",
        cval=0,
        prefilter=False,
    )


def acquisition_grid(series, sagittal):
    shape = tuple(series["dims"])
    expected = (26, 512, 512) if sagittal else (512, 512, 29)
    affine = np.asarray(series["affine"]).reshape(4, 4)
    directions = affine[:3, :3]
    if shape != expected or not np.isfinite(affine).all():
        raise ValueError("Unexpected native acquisition geometry")
    if np.any(np.argmax(abs(directions), axis=0) != np.arange(3)) or np.any(directions.diagonal() <= 0):
        raise ValueError("Display requires voxel axes increasing toward anatomical R, A, S")
    return shape, affine


def synthseg_mask(path, shape, affine, sagittal):
    channels = np.load(path, mmap_mode="r", allow_pickle=False)
    expected = (170, 224, 192) if sagittal else (192, 224, 189)
    if channels.shape != expected or channels.dtype != np.uint8 or channels.max() >= len(SYNTHSEG_IDS):
        raise ValueError(f"Unexpected SynthSeg inference grid or channels in {path.name}")
    # Invert the half-voxel 1 mm resampling and subsequent crop in measure_robust.image.
    # The saved labels already exclude inference padding.
    scale = np.linalg.norm(affine[:3, :3], axis=0)
    crop = np.array([0, 0, 24] if sagittal else [24, 0, 0])
    indices = nn(channels, np.diag(scale), 0.5 * (scale - 1) - crop, shape)
    return SYNTHSEG_IDS[indices]


def print_mask(path, shape, native_affine):
    with gzip.open(path, "rb") as source:
        raw = source.read()
    dims = struct.unpack_from("<8h", raw, 40)
    if (
        raw[344:348] != b"n+1\0"
        or dims[0] != 3
        or struct.unpack_from("<2h", raw, 70) != (2, 8)
        or struct.unpack_from("<h", raw, 254)[0] <= 0
        or raw[123] & 7 != 2
    ):
        raise ValueError("Expected a uint8 NIfTI-1 label image with a millimeter sform")
    shape_in = dims[1:4]
    offset = struct.unpack_from("<f", raw, 108)[0]
    if not offset.is_integer() or offset < 352 or len(raw) != int(offset) + np.prod(shape_in):
        raise ValueError("Invalid print label payload")
    labels = np.frombuffer(raw, dtype=np.uint8, offset=int(offset)).reshape(shape_in, order="F")
    if labels.max() > 17:
        raise ValueError("Unexpected Brain2Print label")
    label_affine = np.eye(4)
    label_affine[:3] = np.array(struct.unpack_from("<12f", raw, 280)).reshape(3, 4)
    transform = np.linalg.solve(label_affine, native_affine)
    return nn(labels, transform[:3, :3], transform[:3, 3], shape)


def displayed_bytes(mask, sagittal):
    if sagittal:
        display = mask.transpose(0, 2, 1)[:, ::-1, ::-1]
    else:
        display = mask.transpose(2, 1, 0)[:, ::-1, :]
    buffer = io.BytesIO()
    with gzip.GzipFile(filename="", fileobj=buffer, mode="wb", mtime=0) as output:
        output.write(display.tobytes(order="C"))
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work_dir", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    data = Path("public/data")
    series = {s["id"]: s for s in json.loads((data / "linked-series.json").read_text())["series"]}
    outputs = {}
    for key, series_id in [("t1", "t1-axial"), ("t2", "t2-axial"), ("sag", "t1-sagittal")]:
        sagittal = key == "sag"
        shape, affine = acquisition_grid(series[series_id], sagittal)
        mask = synthseg_mask(args.work_dir / f"{key}-labels.npy", shape, affine, sagittal)
        outputs[key] = displayed_bytes(mask, sagittal)
        if key == "t1":
            mask = print_mask(data / "display-b2p-segmentation.nii.gz", shape, affine)
            outputs["print"] = displayed_bytes(mask, False)
    # Validate every input before writing any destination files.
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for name, payload in outputs.items():
        (args.output_dir / f"{name}.bin.gz").write_bytes(payload)


if __name__ == "__main__":
    main()
