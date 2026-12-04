"""Rebuild brain-only native-slice previews and 8-bit contrast presets using public inputs.

Run: python tools/export_slice_navigation.py
Requires MONAI 1.5.1, CPU torch, nibabel, NumPy, SciPy and Pillow.
The positive native 8-bit pixels inside the conservative brain mask determine
each series' 2nd/98th-percentile window. The previews use this same stable brain window.
Their acquisition indices, screen axes and flips match nativeSlicePixels().
Neither preview generation nor window computation reorients or interpolates the
source MRI volume. Only masks are mapped into each acquisition, using physical
RAS coordinates. Only masked 2D pixels are downsampled.
"""
import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import monai
import nibabel as nib
import numpy as np
import torch
from monai.data import MetaTensor
from monai.transforms import Resize, ScaleIntensityRange, SpatialResample
from monai.transforms.utils_pytorch_numpy_unification import percentile
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt

DATA = Path(__file__).resolve().parents[1] / 'public' / 'data'
OUTPUT = DATA / 'slice-navigation'
THUMB_SIZE = 96


def descriptor(filename):
    return json.loads((DATA / filename).read_text())


def raw_volume(record):
    pixels = np.frombuffer(gzip.decompress((DATA / record['file']).read_bytes()), dtype=np.uint8)
    return pixels.reshape(record['dims'], order='F')


def resample_labels(source, affine, dimensions):
    transform = SpatialResample(mode='nearest', padding_mode='zeros', dtype=np.float32)
    return transform(source, dst_affine=affine, spatial_size=dimensions)[0].numpy().astype(bool)


def make_privacy_mask(manifest):
    record = manifest['brainMask']
    grid = next(s for s in manifest['series'] if s['id'] == record['series'])
    assert grid['dims'] == record['dims'] and grid['spacing'] == record['spacing']
    affine = np.diag([*record['spacing'], 1.0])
    affine[:3, 3] = grid['originWorldRAS']
    np.testing.assert_allclose(affine[:3, 3], np.add(record['origin'], manifest['centerWorldRAS']), atol=1e-5)
    mesh_mask = raw_volume(record).astype(bool)
    labels = nib.load(DATA / 'display-b2p-segmentation.nii.gz')
    tissue = MetaTensor(np.asarray(labels.dataobj)[None] > 0, affine=labels.affine)
    tissue_on_mesh = resample_labels(tissue, affine, mesh_mask.shape)
    agreement = np.count_nonzero(mesh_mask & tissue_on_mesh) / np.count_nonzero(mesh_mask)
    assert agreement > 0.75, 'Public tissue and surface masks disagree in world coordinates.'
    # Close 7.5 mm gaps in the secondary label envelope so that dark internal sulci
    # are visible in the preview. The original (unexpanded) surface mask remains a
    # hard boundary. Remove another 4 mm inside that boundary for motion tolerance.
    spacing = record['spacing']
    expanded = distance_transform_edt(~tissue_on_mesh, sampling=spacing) <= 7.5
    envelope = binary_fill_holes(distance_transform_edt(expanded, sampling=spacing) > 7.5)
    inner = (distance_transform_edt(mesh_mask, sampling=spacing) > 4.0) & envelope
    print('Mask agreement', round(agreement, 4), 'inner mL', round(inner.sum() * np.prod(spacing) / 1000), flush=True)
    return MetaTensor(inner[None], affine=affine)


def native_mask(source, series, linked):
    shape = tuple(series['dims'])
    affine = np.array(linked['affine']).reshape(4, 4)
    header = nib.load(DATA / linked['file'])
    assert list(shape) == linked['dims'] and header.shape == shape
    assert nib.aff2axcodes(affine) == ('R', 'A', 'S')
    np.testing.assert_allclose(header.affine, affine, atol=1e-5)
    np.testing.assert_allclose(affine[:3, :3] / series['spacing'], series['directionCosinesRAS'], atol=1e-5)
    axis = series['plane']['axis']
    assert axis == linked['sourcePlane']['axis'] and shape[axis] == series['sourceSlices']
    # Map four acquired slices at a time to bound memory use on a CPU.
    roi = np.zeros(shape, dtype=bool)
    for start in range(0, shape[axis], 4):
        count = min(4, shape[axis] - start)
        block_affine = affine.copy()
        block_affine[:3, 3] += start * affine[:3, axis]
        dimensions = list(shape)
        dimensions[axis] = count
        dest = [slice(None)] * 3
        dest[axis] = slice(start, start + count)
        roi[tuple(dest)] = resample_labels(source, block_affine, dimensions)
    return roi


def plane_first(data, plane):
    oriented = data.transpose(plane['axis'], plane['v'], plane['u'])
    if plane['flipV']:
        oriented = oriented[:, ::-1, :]
    if plane['flipU']:
        oriented = oriented[:, :, ::-1]
    return oriented


def choose_indices(mask):
    # Cover the brain-bearing stack and omit tiny end-cap views.
    areas = np.count_nonzero(mask, axis=(1, 2))
    useful = np.flatnonzero(areas >= areas.max() * 0.30)
    indices = np.array([useful[np.argmin(np.abs(useful - target))] for target in np.linspace(useful[0], useful[-1], 5)])
    assert len(set(indices)) == 5 and np.all(areas[indices] >= areas.max() * 0.30)
    return indices


def fixed_square(mask):
    y, x = np.nonzero(mask.any(axis=0))
    side = min(max(x.max() - x.min() + 1, y.max() - y.min() + 1) + 18, *mask.shape[1:])
    top = np.clip((y.max() + y.min() + 1 - side) // 2, 0, mask.shape[1] - side)
    left = np.clip((x.max() + x.min() + 1 - side) // 2, 0, mask.shape[2] - side)
    return (slice(top, top + side), slice(left, left + side))


def export_series(series, linked, source, output):
    mask = native_mask(source, series, linked)
    volume = raw_volume(series)
    values = volume[mask & (volume > 0)]
    window = np.asarray(percentile(values, [2, 98]), dtype=float).tolist()
    assert 0 <= window[0] < window[1] <= 255 and len(values) > 10000
    plane = series['plane']
    mask = plane_first(mask, plane)
    images = plane_first(volume, plane)
    indices = choose_indices(mask)
    crop = fixed_square(mask[indices])
    resize = Resize((THUMB_SIZE, THUMB_SIZE), mode='area')
    adjust = ScaleIntensityRange(window[0], window[1], 0, 255, clip=True)
    previews = []
    for index in indices:
        # Remove unwanted pixels before any averaging and encode pixel-only PNG.
        cropped = np.where(mask[index][crop], images[index][crop], 0)
        reduced = resize(adjust(torch.from_numpy(cropped[None].copy()))).as_tensor()[0].numpy()
        thumb = np.rint(reduced).astype(np.uint8)
        filename = f"{plane['id']}-{index:02}.png"
        Image.fromarray(thumb).save(output / filename, optimize=True)
        with Image.open(output / filename) as saved:
            assert saved.mode == 'L' and saved.size == (THUMB_SIZE, THUMB_SIZE) and not saved.info
            np.testing.assert_array_equal(np.asarray(saved), thumb)
        previews.append({'index': int(index), 'file': filename})
    print(series['id'], len(values), window, indices.tolist(), flush=True)
    return {'id': series['id'], 'brainWindow': window, 'previews': previews}


def main():
    if monai.__version__ != '1.5.1':
        raise RuntimeError(f'Requires MONAI 1.5.1, found {monai.__version__}')
    print('MONAI', monai.__version__, flush=True)
    torch.set_num_threads(min(4, torch.get_num_threads()))
    OUTPUT.mkdir(exist_ok=True)
    linked = {s['id']: s for s in descriptor('linked-series.json')['series']}
    mask = make_privacy_mask(descriptor('manifest.json'))
    with TemporaryDirectory(dir=OUTPUT) as directory:
        staging = Path(directory)
        rows = []
        for series in descriptor('native-series.json')['series']:
            rows.append(export_series(series, linked[series['sourceSeries']], mask, staging))
        index = staging / 'index.json'
        index.write_text(json.dumps({'version': 1, 'series': rows}, indent=2) + '\n')
        for preview in staging.glob('*.png'):
            preview.replace(OUTPUT / preview.name)
        index.replace(OUTPUT / 'index.json')


if __name__ == '__main__':
    main()
