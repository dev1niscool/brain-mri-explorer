"""Make a single render surface from an estimated bone field."""

import argparse
from pathlib import Path

import numpy as np
from scipy import ndimage as nd
from atlas_mesh import mesh, encode, pack, volume


def ease(t):
    x = np.clip(t, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def crop(shape, origin, step):
    x, y, z = np.ogrid[tuple(slice(0, n) for n in shape)]
    x = origin[0] + x.astype("f4") * step
    y = origin[1] + y.astype("f4") * step
    z = origin[2] + z.astype("f4") * step
    # The MRI ends across the mouth. Keep the upper face. Exclude the
    # cervical column below the skull base and the partial mandible.
    # Stop above the mandibular teeth, below the maxillary floor supported
    # by the labels. A higher crop exposes the insides of the sinuses.
    floor = -65 - 13 * ease((y - 27) / 19)
    # Keep the occipital rim intact, taper in front of the upper vertebra.
    neck = (x / 33.0) ** 2 + ((y + 9) / 19.0) ** 2
    floor = np.maximum(floor, -56.0 - np.minimum(neck, 2.0) * 7.0 - 11 * ease((y - 22) / 15))
    # The two mandibular processes sit medial to the zygomatic arch.
    # Limit the crop to the ramus, following its two high points and notch.
    lateral = np.abs(x)
    width = 56 - 2.5 * ease((y - 36) / 18)
    sides = ease((lateral - 33) / 9) * (1.0 - ease((lateral - width + 1) / 5))
    extent = ease((y - 1) / 7) * (1.0 - ease((y - 52) / 8))
    high = np.maximum(11 * (1.0 - ease((y - 12) / 11)), 17 * ease((y - 28) / 13))
    floor = np.maximum(floor, -81 + (28 + high) * sides * extent)
    cut = z >= floor
    vault = ease((z + 20.0 - 22.0 * ease((y - 8.0) / 55.0)) / 26.0)
    return cut, vault


def combine(fit, labels, origin, step):
    x, y, z = np.ogrid[tuple(slice(0, n) for n in fit.shape)]
    x = np.abs(origin[0] + x.astype("f4") * step)
    y = origin[1] + y.astype("f4") * step
    z = origin[2] + z.astype("f4") * step
    # Give extra weight to the fitted tissue field near thin walls where
    # the single winning label often drops out between acquired slices.
    thin = np.maximum(ease((x - 40) / 16) * ease((y + 15) / 22), ease((y - 43) / 27))
    a = 0.55 + 0.31 * thin * (1.0 - ease((z + 8) / 19))
    probability = labels * (1.0 - a) + fit * a
    return probability


def choose_primary(field):
    cc, _ = nd.label(field)
    sizes = np.bincount(cc.ravel())[1:]
    if len(sizes) == 0:
        raise ValueError("No connected bone")
    print("components", len(sizes), "largest", np.sort(sizes)[::-1][:8], flush=True)
    return cc == np.argmax(sizes) + 1


def remove_spurious_gaps(field, origin, step):
    # Tiny breaks in thin bone labels can otherwise become apparent
    # through-holes in the model. Smooth only high-frequency discontinuities.
    # Keep the natural spaces of the skull base and lower face separate.
    x, y, z = np.ogrid[tuple(slice(0, n) for n in field.shape)]
    x = np.abs(origin[0] + x.astype("f4") * step)
    y = origin[1] + y.astype("f4") * step
    z = origin[2] + z.astype("f4") * step
    top = ease((z + 34.0) / 13.0)
    orbit = (
        ease((y - 39.0) / 16.0)
        * ease((x - 9.0) / 9.0)
        * (1.0 - ease((x - 41.0) / 9.0))
        * ease((z + 57.0) / 11.0)
    )
    # The narrow bony bridge beside the nasal aperture is also sampled
    # sparsely, and often has single-voxel gaps along its lateral wall.
    bridge = ease((y - 77.0) / 11.0) * ease((z + 51.0) / 9.0) * (1.0 - ease((x - 12.0) / 8.0))
    q = np.maximum(np.maximum(top, orbit), bridge)
    # A spherical neighborhood treats oblique walls uniformly.
    r = round(2.35 / step)
    t = np.arange(-r, r + 1, dtype=int) ** 2
    sphere = (t[:, None, None] + t[None, :, None] + t[None, None, :]) <= r * r
    closed = nd.grey_closing(field, footprint=sphere)
    return field + q * (closed - field)


def prepare(field, origin, step, threshold=0.405, sigma=0.755, dome=2.0):
    cut, vault = crop(field.shape, origin, step)
    # Set the iso probability before deciding which components connect.
    field = field / (field + (threshold / (1 - threshold)) * (1.0 - field))
    field = remove_spurious_gaps(field, origin, step)
    mask = choose_primary((field > 0.5) & cut)
    # Keep continuous data around the label boundary, but no detached islands.
    field *= cut
    field *= nd.binary_dilation(mask, iterations=1)
    field[mask] = np.maximum(field[mask], 0.6)
    thin = nd.gaussian_filter(field, sigma / step, truncate=3.0)
    thick = nd.gaussian_filter(field, dome / step, truncate=3.0)
    f = thin + (thick - thin) * vault
    return f


def even_sampling(v, t):
    """Reduce the ridges imprinted by through-plane sampling on the vault.

    Smooth along connected triangles so opposite sides of a thin wall never
    get averaged together. The double pass cancels most shrinkage at large
    scales. Displacements are limited to less than one working voxel.
    """
    from scipy.sparse import csr_matrix

    n = len(v)
    i = t.ravel()
    j = t[:, [1, 2, 0]].ravel()
    # Every closed, oriented edge occurs once in each direction.
    d = np.linalg.norm(v[i] - v[j], axis=1)
    w = 1 / np.maximum(0.24, d)
    w /= np.maximum(np.bincount(i, w, minlength=n)[i], 1.0e-7)
    graph = csr_matrix((w, (i, j)), shape=[n, n], dtype="f4")

    def diffuse(x, n):
        out = x.copy()
        for _ in range(n):
            out += 0.72 * (graph @ out - out)
        return out

    def detail(n):
        delta = v - diffuse(v, n)
        return diffuse(delta, n) - delta

    x, y, z = v.T
    # Keep the eye sockets, nasal openings, ear region and base more detailed.
    up = ease((z + 9) / 25)
    side = (
        ease((np.abs(x) - 42.0) / 17.0) * ease((z + 31.0) / 23.0) * (1.0 - ease((y - 37) / 30))
    )
    back = (1.0 - ease((y + 60) / 22)) * ease((z + 55) / 32.0)
    dome = np.maximum.reduce([up, side * 0.91, back * 0.9])
    long = detail(63)
    short = detail(11)
    delta = long * dome[:, None] + short * (1.0 - dome[:, None]) * 0.53
    r = np.linalg.norm(delta, axis=1)
    limit = 0.27 + 0.42 * dome
    delta /= np.sqrt(1.0 + (r / limit) ** 2)[:, None]
    print(
        "smoothing offsets",
        np.percentile(np.linalg.norm(delta, axis=1), [50, 90, 99, 100]),
        flush=True,
    )
    return v + delta


def reduce_topology(v, t, target):
    # Guard the inner and outer walls of the skull when removing vertices.
    import pymeshlab as ml

    simplifier = ml.MeshSet()
    simplifier.add_mesh(ml.Mesh(vertex_matrix=v.astype("f8"), face_matrix=t.astype("i4")))
    if len(t) > target:
        simplifier.meshing_decimation_quadric_edge_collapse(
            targetfacenum=target,
            qualitythr=0.46,
            preservetopology=True,
            preservenormal=True,
            preserveboundary=True,
            optimalplacement=True,
            autoclean=True,
        )
    cleaned = simplifier.current_mesh()
    return np.ascontiguousarray(cleaned.vertex_matrix(), dtype="f4"), np.ascontiguousarray(
        cleaned.face_matrix(), dtype="u4"
    )


def conflicts(v, t):
    """Locate overlapping or collapsed faces on the actual delivery lattice."""
    import pymeshlab as ml

    p = np.round(v * 128).astype("i4")
    a, b, c = (p[t[:, i]] for i in range(3))
    collapsed = np.all(np.cross(b - a, c - a) == 0, axis=1)
    ms = ml.MeshSet()
    ms.add_mesh(ml.Mesh(vertex_matrix=p.astype("f8") / 128, face_matrix=t.astype("i4")))
    ms.compute_selection_by_self_intersections_per_face()
    return collapsed | ms.current_mesh().face_selection_array()


def relax(field, centers, origin, step):
    # Opposing walls can intersect after surface smoothing. Apply extra
    # low-pass filtering locally, restricted to a few voxels around each
    # affected location. Re-extract the surface rather than splicing triangles.
    width = max(2, int(np.ceil(3.6 / step)))
    offset = np.arange(-width, width + 1) * step
    d2 = offset**2
    weight = 1 - ease(
        (np.sqrt(d2[:, None, None] + d2[None, :, None] + d2[None, None, :]) - 1.35) / 2.2
    )
    # Overlapping patches must not increase the amount of smoothing.
    pad = width + int(np.ceil(3 / step)) + 2
    tmp = np.pad(field, pad)
    result = tmp.copy()
    points = np.unique(np.rint((centers - origin) / step).astype(int), axis=0)
    alpha = np.zeros_like(tmp)
    for p in points + pad:
        box = tuple(slice(k - width, k + width + 1) for k in p)
        alpha[box] = np.maximum(alpha[box], weight)
    groups, _ = nd.label(alpha > 0)
    for box in nd.find_objects(groups):
        chunk = tuple(slice(max(0, b.start - pad), b.stop + pad) for b in box)
        base = tmp[chunk]
        blur = nd.gaussian_filter(base, 0.91 / step, truncate=3.0)
        result[chunk] = base + alpha[chunk] * (blur - base)
    return result[pad:-pad, pad:-pad, pad:-pad].copy()


def surface(field, origin, step, limit, smooth=0.045):
    for iteration in range(5):
        v, t = mesh(
            np.pad(field, 3),
            origin - 3 * step,
            limit=5000000,
            spacing=step,
            smooth=smooth,
            primary=True,
        )
        print("input", len(t), flush=True)
        v, t = reduce_topology(even_sampling(v, t), t, limit)
        bad = conflicts(v, t)
        if not bad.any():
            return v, t
        print("local smoothing near", bad.sum(), "faces", flush=True)
        field = relax(field, v[t[bad]].mean(1), origin, step)
    raise ValueError("Inspect the unresolved mesh overlaps")


def validate(v, t):
    # Check the exact quantized geometry used in the viewer.
    q = np.round(v * 128).astype("i4")
    assert np.isfinite(v).all() and np.abs(v).max() < 240
    assert 25000 < len(v) < 350000 and 50000 < len(t) < 800000
    assert t.max() < len(v) and t.min() >= 0
    a, b, c = (q[t[:, j]] for j in range(3))
    null = np.all(np.cross(b - a, c - a) == 0, axis=1).sum()
    e = t[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2).astype("i8")
    pair = e.min(axis=1) * len(v) + e.max(axis=1)
    keys, counts = np.unique(pair, return_counts=True)
    holes = (counts < 2).sum()
    multi = (counts > 2).sum()
    print(
        "faces",
        len(t),
        "vertices",
        len(v),
        "zero area",
        null,
        "open",
        holes,
        "multiple",
        multi,
        "Euler",
        len(v) + len(t) - len(keys),
    )
    print(
        "volume",
        round(volume(v, t), 2),
        "bounds",
        v.min(0).round(2),
        v.max(0).round(2),
        flush=True,
    )
    assert holes == 0 and multi == 0 and null == 0 and volume(v, t) > 0


def limit_stretch(v, t, out):
    """Retain the starting topology and reject excessive local compression."""
    from scipy.spatial import cKDTree

    def area_vectors(p):
        a, b, c = np.round(p * 128)[t].transpose(1, 0, 2)
        return np.cross(b - a, c - a)

    old = area_vectors(v)
    size = np.linalg.norm(old, axis=1)
    scale = np.ones(len(v), dtype="f4")
    for step in range(10):
        p = v + scale[:, None] * (out - v)
        new = area_vectors(p)
        lengths = np.linalg.norm(new, axis=1)
        folded = np.sum(old * new, axis=1) < 0.45 * size * lengths
        bad = folded | (lengths < 0.29 * size) | (lengths > 2.9 * size) | conflicts(p, t)
        print("limited displacement near", int(bad.sum()), "triangles", flush=True)
        if not np.any(bad):
            return p
        tree = cKDTree(v[np.unique(t[bad])])
        radius = 5.0 + step * 1.1
        dist = tree.query(v, distance_upper_bound=radius)[0]
        scale *= 0.74 + 0.26 * ease(np.minimum(dist, radius) / radius)
    raise ValueError("Cannot adjust the mesh without distorting nearby features")


def clear_contacts(v, t, reference):
    """Reduce overlap between independent estimates at the inner table.

    Use the gradient of a lightly blurred signed distance to the Five Scans
    brain to deform the inside locally. Bounded shifts preserve the visible
    outer contour and the topology of the original triangle connections.
    """
    from scipy.sparse import csr_matrix

    f = np.load(reference)
    d = f["d"].astype("f4")
    origin = f["origin"]
    normal = np.stack(np.gradient(d)).astype("f4")

    def sample(a, p):
        return nd.map_coordinates(a, (p - origin).T, order=1, mode="nearest")

    def unit(q):
        return q / np.maximum(0.4, np.linalg.norm(q, axis=1, keepdims=True))

    row = t.ravel()
    col = t[:, [1, 2, 0]].ravel()
    near = csr_matrix(
        (np.exp(-(np.linalg.norm(v[row] - v[col], axis=1) ** 2) / 4.5), (row, col)),
        shape=(len(v), len(v)),
        dtype="f4",
    )
    divisor = np.maximum(np.array(near.sum(1)).ravel(), 0.0001)

    def average(a):
        return 0.2 * a + 0.8 * (near @ a) / divisor

    p = v.copy()
    for stage in range(7):
        # Diffuse over connected triangles. Two sides of a thin plate do
        # not pull each other together just because they are spatially near.
        dist = sample(d, p)
        step = np.clip((0.41 - dist) * 0.54, 0.0, 0.366)
        sm = average(average(step))
        weight = 0.67 * step + 0.33 * sm
        direction = unit(np.stack([sample(a, p) for a in normal], axis=1))
        p += direction * weight[:, None]
    motion = np.linalg.norm(p - v, axis=1)
    print(
        "contact adjustments",
        int(np.sum(motion > 0.01)),
        np.percentile(motion, [50, 95, 99, 100]),
        flush=True,
    )
    return limit_stretch(v, t, p)


def build(data, out, limit, lights, labels, brain, **settings):
    out.mkdir(parents=True, exist_ok=True)
    source = np.load(data)
    origin, step = source["origin"], float(source["step"])
    tissue = np.load(labels)
    if source["field"].shape != tissue["field"].shape or any(
        not np.array_equal(source[k], tissue[k]) for k in ("origin", "step")
    ):
        raise ValueError("Expected matching grids for bone labels and atlas")
    if not np.isclose(step, 0.8):
        raise ValueError("The surface settings use a 0.8 mm working grid")
    probability = combine(source["field"], tissue["field"], origin, step)
    field = prepare(probability, origin, step, **settings)
    v, t = surface(field, origin, step, limit)
    v = clear_contacts(v, t, brain)
    validate(v, t)
    payload = encode(1, v, t, directions=lights)
    pack(out / "skull.bin.gz", [payload])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("input", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--brain", type=Path, required=True)
    p.add_argument("--labels", type=Path, required=True)
    p.add_argument("--limit", type=int, default=285000)
    p.add_argument("--lights", type=int, default=144)
    p.add_argument("--sigma", type=float, default=0.755)
    p.add_argument("--dome", type=float, default=2.0)
    p.add_argument("--threshold", type=float, default=0.405)
    opts = vars(p.parse_args())
    build(opts.pop("input"), **opts)
