"""Read only CHARM bone labels and bring them into the atlas coordinate system."""

import argparse
from pathlib import Path

import nibabel as nib
import numpy as np
from scipy import ndimage as nd

# Both CHARM runs use the same axial coordinate system in mm. A common
# sampling grid lets us compare the fits at identical positions.
CENTER = np.array([-108.0, -108.0, -95.0])
SIZE = np.array([216.0, 232.0, 186.0])
SOURCES = {
    "clean": ("label_prep/tissue_labeling_upsampled.nii.gz", (7, 8)),
    "before": ("label_prep/before_morpho.nii.gz", (7, 8)),
    "raw": ("segmentation/labeling.nii.gz", (515, 516)),
}


def bone_mask(folder, source, step):
    name, labels = SOURCES[source]
    scan = nib.load(folder / name)
    raw = np.asanyarray(scan.dataobj)
    print(source, "native spacing", scan.header.get_zooms(), raw.shape, raw.dtype, flush=True)
    if source == "raw":
        assert raw.max() > 500  # 7 and 8 mean cerebellum in the original label table
    else:
        assert raw.max() < 100
    bone = (raw == labels[0]) | (raw == labels[1])
    print(
        "bone labels",
        labels,
        "volume ml",
        bone.sum() * abs(np.linalg.det(scan.affine[:3, :3])) / 1000,
        flush=True,
    )
    del raw
    origin = CENTER + 0.5 * step
    shape = np.ceil(SIZE / step).astype(int)
    target = np.eye(4)
    target[:3, :3] *= step
    target[:3, 3] = origin
    # Reduce partial voxel stair steps when shrinking a finer CHARM grid.
    sigma = np.sqrt(np.maximum(0.0, step**2 - np.array(scan.header.get_zooms()) ** 2))
    sigma *= 0.46 / np.array(scan.header.get_zooms())
    if np.max(sigma) > 0:
        bone = nd.gaussian_filter(bone, sigma, output="f4", truncate=2.7)
    field = nd.affine_transform(
        bone, np.linalg.solve(scan.affine, target), output_shape=shape, order=1, output="f4"
    )
    if not 220000 < field.sum() * step**3 < 1350000:
        raise ValueError("Unexpected extent of the CHARM bone labels")
    return field, origin


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", choices=SOURCES, default="clean")
    parser.add_argument("--spacing", type=float, default=0.8)
    options = parser.parse_args()
    field, origin = bone_mask(options.folder, options.source, options.spacing)
    np.savez(options.output, field=field, origin=origin, step=options.spacing)
