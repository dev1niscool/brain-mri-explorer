"""Run from the atlas root: python tools/research/build_top_view_geometry.py > geometry.json."""

import gzip
import hashlib
import json
import struct
from pathlib import Path

import contourpy
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, optimize

DATA = Path("public/data")
SERIES = ("t1-axial", "t2-axial", "t1-sagittal")
STATIONS = (-58, -45, -27, 0, 27, 45, 58)
HALF_BAND = 6  # mm either side of the midline, excluded for projected tips


def load_json(name):
    return json.loads((DATA / name).read_text())


def digest(name):
    return hashlib.sha256((DATA / name).read_bytes()).hexdigest()


def fitted_midlines(series, manifest, center):
    """Fit a reflection plane by matching intensities inside the brain."""
    mask_info = manifest["brainMask"]
    dims = tuple(mask_info["dims"])
    mask = np.frombuffer(gzip.decompress((DATA / mask_info["file"]).read_bytes()), np.uint8).reshape(
        dims, order="F"
    )[::2, ::2, ::2]
    spacing = 2 * np.asarray(mask_info["spacing"])
    origin = center + mask_info["origin"]
    indices = np.argwhere(ndimage.binary_erosion(mask, iterations=2))
    points = indices * spacing + origin
    x, y, z = (points - center).T
    select = (abs(x) > 5) & (abs(x) < 46) & (abs(y) < 48) & (z > -16) & (z < 47)
    chosen = np.random.default_rng(45).permutation(np.flatnonzero(select))[:18000]
    points, indices = points[chosen], indices[chosen]

    planes = {}
    for key in SERIES:
        entry = series[key]
        raw = gzip.decompress((DATA / entry["file"]).read_bytes())
        assert entry["dtype"] == "uint8"
        source = np.frombuffer(raw, np.uint8, offset=entry["voxelOffset"]).reshape(
            entry["dims"], order="F"
        )
        grid = np.diag([*spacing, 1.0])
        grid[:3, 3] = origin
        mapping = np.linalg.solve(np.asarray(entry["affine"]).reshape(4, 4), grid)
        image = ndimage.affine_transform(
            source, mapping[:3, :3], mapping[:3, 3], output_shape=mask.shape, output=np.float32, order=1
        )
        band = ndimage.gaussian_filter(image, 0.65) - ndimage.gaussian_filter(image, 3.8)
        values = band[tuple(indices.T)]

        def loss(params):
            point, normal = plane(params, center)
            reflected = points - 2 * ((points - point) @ normal)[:, None] * normal
            other = ndimage.map_coordinates(band, ((reflected - origin) / spacing).T, order=1)
            residual = (values - other) / (values.std() + other.std())
            return np.mean(2 * (np.sqrt(1 + residual**2) - 1))

        result = optimize.minimize(
            loss,
            [0, -0.1, -0.06],
            method="Powell",
            bounds=[(-9, 9), (-0.24, 0.24), (-0.24, 0.24)],
            options={"xtol": 0.0001, "ftol": 0.00001},
        )
        if not result.success:
            raise ValueError(f"Unable to fit the plane for {key}")
        planes[key] = result.x
    return planes


def plane(params, center):
    offset, y, z = params
    normal = np.array([1.0, y, z])
    return center + [offset, 0, 0], normal / np.linalg.norm(normal)


def read_meshes(center):
    source = load_json("b2p-print-editions.json")["source"]
    name = source["file"]
    raw = (DATA / name).read_bytes()
    magic, flags, faces, vertices, skip = struct.unpack_from("<HHIII", raw)
    assert magic == 23117 and flags == 3 and digest(name) == source["sha256"]
    index = np.frombuffer(raw, "<u4", faces * 3, 16 + skip).reshape(-1, 3)
    points = np.frombuffer(raw, "<f4", vertices * 3, 16 + skip + faces * 12).reshape(-1, 3)
    coords = {"brain2print": points[index]}
    legacy = load_json("statistics.json")["models"]["brain"]
    name = legacy["sourceFile"]
    assert digest(name) == legacy["sha256"]
    raw = (DATA / name).read_bytes()
    dtype = np.dtype([("normal", "<f4", 3), ("vertex", "<f4", (3, 3)), ("attribute", "<u2")])
    count = struct.unpack_from("<I", raw, 80)[0]
    coords["hdBet"] = np.frombuffer(raw, dtype, count=count, offset=84)["vertex"] + center
    return coords


def crossing(triangles, axis, level):
    """Coordinates on the other axis at an exact line/triangle-edge crossing."""
    lo = triangles.min(axis=1)[:, axis]
    hi = triangles.max(axis=1)[:, axis]
    tri = triangles[(lo <= level) & (hi >= level)]
    following = np.roll(tri, -1, axis=1)
    a = tri[..., axis]
    b = following[..., axis]
    crosses = ((a <= level) & (b > level)) | ((b <= level) & (a > level))
    fraction = (level - a[crosses]) / (b[crosses] - a[crosses])
    y0, y1 = tri[..., 1 - axis][crosses], following[..., 1 - axis][crosses]
    return y0 + fraction * (y1 - y0)


def outlines_and_area(triangles):
    """Rasterize the true projected triangles on a 0.5 mm grid, only for area and drawing."""
    spacing, middle, size = 0.5, 225, 451
    canvas = Image.new("1", (size, size))
    draw = ImageDraw.Draw(canvas)
    for triangle in np.rint(triangles / spacing + middle).astype(int).tolist():
        draw.polygon([tuple(p) for p in triangle], fill=1)
    mask = np.asarray(canvas, dtype=np.uint8)
    x = np.arange(size) - middle
    center_pixels = mask[:, middle].sum() / 2
    left = (mask[:, x < 0].sum() + center_pixels) * spacing**2 / 100
    right = (mask[:, x > 0].sum() + center_pixels) * spacing**2 / 100
    axes = x * spacing
    lines = contourpy.contour_generator(x=axes, y=axes, z=mask).lines(0.5)
    outer = max(lines, key=len)
    # Keep one point at least every 1.5 mm along the outline. Shape edges remain unfilled.
    chosen = [outer[0]]
    for xy in outer[1:-1]:
        if np.linalg.norm(xy - chosen[-1]) >= 1.5:
            chosen.append(xy)
    chosen.append(outer[0])
    return {"left": round(left, 1), "right": round(right, 1)}, np.round(chosen, 1).tolist()


def measurements(triangles, detailed):
    vertices = triangles.reshape(-1, 2)
    xs, ys = vertices.T
    left = np.concatenate((ys[xs <= -HALF_BAND], crossing(triangles, 0, -HALF_BAND)))
    right = np.concatenate((ys[xs >= HALF_BAND], crossing(triangles, 0, HALF_BAND)))
    frontal = right.max() - left.max()
    occipital = right.min() - left.min()
    result = {
        "rightAnteriorTipLeadMm": round(frontal),
        "leftPosteriorTipLeadMm": round(occipital),
        "spanAPmm": round(np.ptp(ys)),
        "spanLRmm": round(np.ptp(xs)),
    }
    widths = []
    for position in STATIONS:
        hits = crossing(triangles, 1, position)
        left_mm, right_mm = -hits.min(), hits.max()
        widths.append(
            {
                "apMm": position,
                "leftMm": round(left_mm),
                "rightMm": round(right_mm),
                "rightMinusLeftMm": round(right_mm - left_mm),
            }
        )
    result["widthProfile"] = widths
    if detailed:
        result["tipCoordinatesAPmm"] = {
            "leftAnterior": round(left.max()),
            "rightAnterior": round(right.max()),
            "leftPosterior": round(left.min()),
            "rightPosterior": round(right.min()),
        }
        result["projectedAreaCm2"], result["outlineLR_APmm"] = outlines_and_area(triangles)
    return result


def main():
    manifest = load_json("manifest.json")
    center = np.array(manifest["centerWorldRAS"])
    series = {s["id"]: s for s in load_json("linked-series.json")["series"]}
    meshes = read_meshes(center)
    fits = fitted_midlines(series, manifest, center)
    median = np.median(list(fits.values()), axis=0)
    native_ap = np.array(series["t1-sagittal"]["affine"]).reshape(4, 4)[:3, 1]
    primary = "medianPlane_nativeAP"
    configs = [
        (primary, median, native_ap),
        ("medianPlane_scannerAP", median, [0, 1, 0]),
        ("uncorrectedScanner", [0, 0, 0], [0, 1, 0]),
    ]
    for name, params in fits.items():
        for label, ap in [("nativeAP", native_ap), ("scannerAP", [0, 1, 0])]:
            configs.append((name + "_" + label, params, ap))
    poses = {}
    for name, params, ap in configs:
        point, normal = plane(params, center)
        forward = ap - np.dot(ap, normal) * normal
        forward /= np.linalg.norm(forward)
        matrix = np.column_stack((normal, forward))
        poses[name] = {
            key: measurements((tri - point) @ matrix, name == primary) for key, tri in meshes.items()
        }
    output = {
        "units": "mm except projectedAreaCm2",
        "sourceSeries": "t1-axial",
        "primaryPose": primary,
        "lateralBandExcludedFromTipsMmPerSide": HALF_BAND,
        "purpose": "Projected dimensions of two reconstructions of the same acquisition.",
        "frame": "Positive LR points to the right, positive AP to the front. AP station zero uses the atlas display origin.",
        "planeFitParameters": "offset along scanner RAS X in mm, then RAS Y/X and Z/X components of the rightward normal",
        "planeFits": {k: np.round(v, 4).tolist() for k, v in fits.items()},
        "poses": poses,
    }
    print(json.dumps(output, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
