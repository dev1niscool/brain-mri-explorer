"""Derive the crown chart's coordinate frame from the public atlas."""

import argparse
from pathlib import Path

import numpy as np
from atlas_inputs import Scans, read


def unit(v):
    return v / np.linalg.norm(v)


def frame(scans):
    # Fit parameters are in the public reference frame. Use the same
    # coordinate-wise median as tools/research/build_top_view_geometry.py.
    data = scans.data
    fits = read(data / "research/atlas.json")["shape"]["planeFits"]
    center = np.asarray(read(data / "manifest.json")["centerWorldRAS"])
    offset, y, z = np.median(list(fits.values()), axis=0)
    right = unit(np.array([1.0, y, z]))
    ap = scans.data_to_world("sag")[:3, 1]
    ant = unit(ap - right * np.dot(ap, right))
    up = np.cross(right, ant)
    m = np.eye(4)
    m[:3, :3] = np.column_stack((right, ant, up))
    m[:3, 3] = center + [offset, 0.0, 0.0]
    local = np.linalg.solve(scans.origin, m)
    # Account for rounding in the direction cosines before using dot
    # products to project vertices onto the three unit vectors.
    x = unit(local[:3, 0])
    z = unit(np.cross(x, local[:3, 1]))
    y = unit(np.cross(z, x))
    return local[:3, 3], np.stack((x, y, z))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("data", type=Path)
    data = p.parse_args().data
    center, axes = frame(Scans(data, data))
    print("crownCenter", center.round(9).tolist())
    print("crownAxes", axes.round(10).tolist())
