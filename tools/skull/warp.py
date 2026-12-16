"""Evaluate CHARM's fitted cortical and spongy bone fields in atlas space."""

import argparse
from pathlib import Path
import nibabel as nib
import numpy as np
from scipy import ndimage as nd
from samseg.ProbabilisticAtlas import ProbabilisticAtlas


def fitted(folder, step):
    target = nib.load(folder / "toMNI/MNI2Conform_nonl.nii.gz")
    inverse = nib.load(folder / "toMNI/Conform2MNI_nonl.nii.gz")
    transform = np.linalg.inv(target.affine)
    atlas = ProbabilisticAtlas().getMesh(str(folder / "segmentation/atlas_level2.txt.gz"), K=0.0)
    # CHARM atlas mni v1-1 indices for 515 (compact) and 516 (spongy) bone.
    bone = atlas.rasterize(target.shape[:3], 47).astype("f4")
    bone += atlas.rasterize(target.shape[:3], 50).astype("f4")
    bone /= 65535
    print("probability", bone.shape, bone.min(), bone.max(), bone.sum(), flush=True)
    axes = np.array([-108.0, -108.0, -95.0]) + 0.5 * step
    outshape = np.ceil(np.array([216.0, 232.0, 186.0]) / step).astype(int)
    grid = np.diag([step, step, step, 1])
    grid[:3, 3] = axes
    to_native = np.linalg.solve(inverse.affine, grid)
    warp = np.asarray(inverse.dataobj, dtype="f4")
    print("warp", warp.shape, "bounds", warp.min((0, 1, 2)), warp.max((0, 1, 2)), flush=True)
    # Outside the deformation field the transform stores zeros. Ignore any
    # output voxel whose interpolation would use those samples.
    valid = np.any(warp != 0, axis=-1).astype("f4")
    out = np.zeros(outshape, dtype="f4")
    for i in range(0, outshape[0], 14):
        block = out[i : i + 14]
        m = to_native.copy()
        m[:, 3] += m[:, 0] * i

        def sample(vol):
            return nd.affine_transform(vol, m, output_shape=block.shape, order=1, output="f4")

        positions = np.stack([sample(warp[..., j]) for j in range(3)])
        pos = positions.reshape(3, -1)
        coords = transform[:3, :3].astype("f4") @ pos + transform[:3, 3, None].astype("f4")
        block[:] = nd.map_coordinates(bone, coords, order=1, output="f4").reshape(block.shape)
        block[sample(valid) < 0.999] = 0
    print("bone field", out.shape, out.max(), out.sum() * step**3, flush=True)
    return out, axes


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--spacing", type=float, default=0.8)
    opt = parser.parse_args()
    field, origin = fitted(opt.folder, opt.spacing)
    np.savez(opt.output, field=field, origin=origin, step=opt.spacing)
