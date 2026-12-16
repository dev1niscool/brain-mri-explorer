"""Average two CHARM fields in the common display grid."""

import argparse
from pathlib import Path
import numpy as np


def mean_fields(left, right, out):
    a = np.load(left)
    b = np.load(right)
    if a["field"].shape != b["field"].shape or any(
        not np.array_equal(a[k], b[k]) for k in ("origin", "step")
    ):
        raise ValueError("Input grids differ")
    x, y = a["field"], b["field"]
    print(
        out,
        x.shape,
        a["origin"],
        a["step"],
        "mean absolute difference",
        np.mean(np.abs(x - y)),
        flush=True,
    )
    value = ((x + y) * 0.5).astype("f4")
    if not np.isfinite(value).all():
        raise ValueError("Invalid input")
    np.savez(out, field=value, origin=a["origin"], step=a["step"])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("left", type=Path)
    p.add_argument("right", type=Path)
    p.add_argument("out", type=Path)
    mean_fields(**vars(p.parse_args()))
