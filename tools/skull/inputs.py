"""Build a matched 1 mm working grid from two T1 stacks and one T2 stack.
Inputs are the public display volumes and the atlas rigid registrations.
"""

import argparse
from nibabel import processing
from pathlib import Path
import numpy as np
import nibabel as nib
from scipy import ndimage as nd
from atlas_inputs import Scans, trans, read

grid = trans([-107.5, -107.5, -94.5])
shape = (216, 232, 186)


def plane(scans, key):
    v = scans.image(key).astype("f4")
    # The published sagittal transform is in the same coordinates as the
    # atlas. The two axial stacks already share a grid.
    if key == "sag":
        mapping = np.array(read(scans.data / "atlas/sagittal.json")["plane"])
        m = np.linalg.solve(mapping, grid)
    else:
        m = np.linalg.solve(scans.data_to_world(key), scans.origin @ grid)
    img = nd.affine_transform(v, m, output_shape=shape, order=1, mode="nearest")
    # Downweight extrapolation, especially beyond the lateral sagittal coverage.
    axis = 0 if key == "sag" else 2
    pos = m[axis, 3] + m[axis, axis] * np.arange(shape[axis])
    edge = np.minimum(pos, len(np.moveaxis(v, axis, 0)) - 1 - pos)
    weight = np.clip(edge + 0.33, 0, 1) * (0.5 + 0.5 * np.cos(2 * np.pi * pos)) ** 5
    w = weight.astype("f4").reshape([-1 if i == axis else 1 for i in range(3)])
    return img, w


def backproject(ax, sag, wz, wx):
    # The images have different display windows. Match low-frequency gain
    # where the two fields overlap before combining their in-plane detail.
    def lowpass(x):
        return nd.zoom(nd.gaussian_filter(x[::4, ::4, ::3], (4.5, 4.5, 6)), (4, 4, 3), order=1)

    gain = np.clip((lowpass(ax) + 12) / (lowpass(sag) + 12), 0.72, 1.43)
    sag *= gain
    wx = wx * np.clip((np.arange(shape[1])[None, :, None] - 226) * -0.3, 0, 1).astype("f4")

    def blur(a, i):
        return nd.gaussian_filter1d(a, 1.78, axis=i, mode="nearest", truncate=3)

    a = blur(wz, 2)
    b = blur(wx, 0)
    reference = (ax * a + sag * b) / np.maximum(0.02, a + b)
    estimate = reference.copy()
    # Fit both observed stacks, accounting approximately for the slice profile.
    # Stop after a few updates to limit ringing in low-signal regions.
    for j in range(4):
        update = blur(wz * (ax - blur(estimate, 2)), 2) + blur(wx * (sag - blur(estimate, 0)), 0)
        estimate += 0.86 * update / (a + b + 0.08)
        estimate = 0.92 * estimate + 0.08 * reference
        estimate = nd.gaussian_filter(np.clip(estimate, 0, 255), 0.40, truncate=2.5)
        print(j, np.abs(update).mean(), flush=True)
    return estimate


def contrast(ax, sag, _, wx):
    # Correct smooth differences in receiver gain at locations where the
    # stacks overlap. No signal is synthesized outside the sagittal field.
    def lowpass(x):
        return nd.zoom(nd.gaussian_filter(x[::4, ::4, ::3], (4.5, 4.5, 6)), (4, 4, 3), order=1)

    gain = np.clip((lowpass(ax) + 12) / (lowpass(sag) + 12), 0.72, 1.43)
    sag *= gain

    def blur(a, i, sig):
        return nd.gaussian_filter1d(a, sig, axis=i, mode="nearest", truncate=3)

    # Use in-plane detail where available. The low-frequency term averages
    # two estimates with approximately matched effective slice profiles.
    gate = np.clip((np.arange(shape[1])[None, :, None] - 227) * -0.22, 0, 1).astype("f4")
    weight = np.clip(blur(wx, 0, 4) * 3.45, 0, 1) * gate
    weight = np.clip(weight[:, :, :] * 1.08, 0, 1)
    horiz = blur(ax, 0, 2.83)
    vert = blur(sag, 2, 2.83)
    common = 0.5 * (horiz + vert)
    # Gradient-weighted combination limits double edges in regions where
    # the two acquisitions disagree and the surface runs diagonally.
    gx = blur(np.abs(ax - horiz), 0, 1.25)
    gz = blur(np.abs(sag - vert), 2, 1.25)
    ix = (gx + 3) / (gx + gz + 6)
    detail = nd.gaussian_filter(ix, 1.6, truncate=2.5)
    source = detail * ax + (1 - detail) * sag
    sharpen = common + (ax - horiz) + (sag - vert)
    fused = np.clip(source * 0.57 + sharpen * 0.43, 0, 255)
    # Keep edge contrast independent of the distance to the nearest
    # acquired slice. A varying gain here would imprint the sampling grid.
    return nd.gaussian_filter(ax * (1 - weight) + weight * fused, 0.53, truncate=2.5)


def build(data, out, method):
    s = Scans(data, out)
    ax, wz = plane(s, "t1")
    sag, wx = plane(s, "sag")
    t2, _ = plane(s, "t2")
    combine = backproject if method == "vault" else contrast
    result = combine(ax, sag, wz, wx)
    # Limit edge noise outside the head while retaining the original contrast.
    env = nd.binary_fill_holes(nd.gaussian_filter(result, 1.6) > 12)
    heads, n = nd.label(env)
    head = heads == (np.argmax(np.bincount(heads.ravel())[1:]) + 1)
    field = nd.gaussian_filter(nd.binary_dilation(head, iterations=4).astype("f4"), 1.5)
    out.mkdir(exist_ok=True, parents=True)
    for key, vol in [("t1", result), ("t2", t2)]:
        vol = (vol * field).round().astype("int16")
        nii = nib.Nifti1Image(vol, grid)
        nii.set_qform(grid, 1)
        nii.set_sform(grid, 1)
        if method == "blend":
            xf = grid @ trans([0.125, 0.125, 0.125]) @ np.diag([1.25, 1.25, 1.25, 1])
            nii = processing.resample_from_to(
                nii, ((173, 186, 149), xf), order=1, mode="nearest"
            )
            nii.set_qform(xf, 1)
            nii.set_sform(xf, 1)
        nib.save(nii, out / (key + ".nii.gz"))
        print(key, nii.shape, nii.header.get_zooms(), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--method", choices=["vault", "blend"], required=True)
    build(**vars(parser.parse_args()))
