"""Build the interactive exhibit from the existing public display grids.
No new measurements are calculated from display meshes. See README for method.
"""
import argparse
from pathlib import Path
import numpy as np
from scipy import ndimage as nd
from atlas_inputs import Scans, SHAPE, read, tissue, resample, alignment
from atlas_mesh import mesh, encode, main_component, pack, volume

WEIGHTS = dict(t1=.23, t2=.15, sag=.26, cor=.24, flair=.12)
CHANNELS = [0, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18,
            24, 26, 28, 41, 42, 43, 44, 46, 47, 49, 50, 51, 52, 53, 54, 58, 60]


def print_shell(v, t):
    """Keep the closed outer component. Never cap a hole or invent a face.

    Vertices are snapped to the actual delivery lattice *before* validation.
    Use adjacent triangle pairs rather than shared points to separate fragments
    inside the shell. These are possible after isosurfacing and decimation.
    """
    import trimesh
    import pymeshlab
    model = trimesh.Trimesh(vertices=v, faces=t, process=False)
    parts = model.split(only_watertight=False, repair=False)
    largest = max(parts, key=lambda m: len(m.faces))
    assert len(largest.faces) > .995 * len(t)
    vertices = np.round(largest.vertices * 128).astype('f4') / 128
    faces = np.ascontiguousarray(largest.faces, dtype='u4')
    output = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    assert output.is_volume and output.body_count == 1
    assert output.area_faces.min() > 0
    assert len(np.unique(vertices, axis=0)) == len(vertices)
    assert abs(output.volume / model.volume - 1) < .001
    # Check manifold vertices and intersections separately. Closed edges
    # alone do not guarantee a printable shape.
    checks = pymeshlab.MeshSet()
    checks.add_mesh(pymeshlab.Mesh(vertices, faces))
    topology = checks.get_topological_measures()
    assert topology['is_mesh_two_manifold'] and topology['boundary_edges'] == 0
    checks.compute_selection_by_self_intersections_per_face()
    assert checks.current_mesh().selected_face_number() == 0
    print('Solid shell', len(faces), 'faces. Fragment faces removed:', len(t) - len(faces))
    return vertices, faces

def surface(s, out):
    registration = alignment(s)
    base = np.zeros(SHAPE, dtype='f4')
    masks = []
    for name, w in WEIGHTS.items():
        transform = np.linalg.solve(s.label_to_world(name), s.origin @ np.array(registration[name]) @ s.output)
        value = resample(tissue(s.labels(name)).astype('f4'), transform)
        masks.append(value >= .5)
        base += value*w
    blur = nd.gaussian_filter(base, .65)
    inside = main_component(blur > .5)
    solid = nd.binary_fill_holes(inside)
    blur[~solid & (blur > .5)] = 0
    blur[solid & ~inside] = 1
    v, t = mesh(blur, s.output[:3, 3], limit=156000, smooth=.058)
    v, t = print_shell(v, t)
    # Distance to the closest voxel on the internal 6-connected border of each
    # tissue mask. Sample the distance at each vertex, in the common 1 mm grid.
    vertices = (v - s.output[:3, 3]).T
    distance = np.zeros(len(v))
    for mask in masks:
        border = mask & ~nd.binary_erosion(mask)
        d = nd.distance_transform_edt(~border)
        distance = np.maximum(distance, nd.map_coordinates(d, vertices, order=1, prefilter=False))
    print('Farthest tissue edge in mm:', np.percentile(distance,[5,25,50,75,95,99,100]))
    agreement = np.minimum(np.rint(distance * 32), 255).astype('u1')
    print('Surface mesh', v.shape, t.shape, np.ptp(v, axis=0))
    assert len(t) > 150000 and np.all(np.isfinite(v))
    np.savez(s.work / 'display.npz', v=v, t=t, agreement=agreement)
    pack(out / 'surface.bin.gz', [encode(0, v, t, directions=192, attribute=agreement)])
    v, t = s.original()
    pack(out / 'print.bin.gz', [encode(0, v, t)])


def parts(s, out):
    # Keep each side separate so the viewer can open the midline. The meshes
    # simplify disconnected fragments. Quantities always come from atlas.json.
    labels = s.labels('t1')
    regions = read(s.data / 'research/atlas.json')['regional']['regions']
    groups = {'inner': [], 'outer': []}
    for reg in regions:
        if reg['ids'] == [24]:
            continue
        for key in reg['ids']:
            mask = labels == CHANNELS.index(key)
            bounds = nd.find_objects(mask.view('u1'))[0]
            padding = 4
            origin = s.output[:3, 3] + np.array([r.start for r in bounds])-padding
            m = np.pad(mask[bounds], padding)
            if key in (5,44):
                # These small extensions often span separate islands.
                cc, _ = nd.label(m)
                m = (cc > 0) & (np.bincount(cc.ravel())[cc] >= 4)
            else:
                m = main_component(m)
            big = key in (2, 3, 41, 42)
            cells = int(np.clip(np.sum(m)**.68*19, 1900, 74000 if big else 19600))
            sigma = .73 if big else .62 if m.sum() >= 1500 else .51
            field = nd.gaussian_filter(m.astype('f4'), sigma)
            v, t = mesh(field, origin, limit=cells, smooth=.08 if big else .13, primary=key not in (5,44))
            print(reg['label'], key, len(t), v.min(axis=0).round(1), v.max(axis=0).round(1),
                  round(volume(v,t), 2), int(m.sum()), int(mask.sum()), flush=True)
            assert np.isfinite(v).all() and len(t) > 20
            if len(reg['ids']) == 2:
                assert (v[:, 0].mean() < 0) == (key == reg['ids'][0])
            groups['outer' if big else 'inner'].append(encode(key, v, t))
    for name, blocks in groups.items():
        pack(out / (name+'.bin.gz'), blocks)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('data', 'work', 'output'):
        p.add_argument(name, type=Path)
    p.add_argument('--only', choices=['surface','parts'])
    args = p.parse_args()
    args.output.mkdir(exist_ok=True)
    scans = Scans(args.data, args.work)
    for task in (surface, parts):
        if not args.only or task.__name__ == args.only:
            task(scans, args.output)
