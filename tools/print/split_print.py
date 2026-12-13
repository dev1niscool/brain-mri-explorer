"""A paired flat cut of the Five Scans model, in native print millimetres."""
from argparse import ArgumentParser
import json
from pathlib import Path

import numpy as np
import trimesh

from stands import solid, triangles, save_stl

# In this release a cut exactly at zero strands small islands. A nearby
# sagittal plane clear of quantized vertices keeps each print in one piece.
CUT_X = 69 / 256


def build(directory):
    shell = trimesh.load_mesh(directory / 'five-scans.stl')
    if len(shell.faces) != 155822:
        raise ValueError('Use the original Five Scans release at full scale')
    source = solid(shell.vertices, shell.faces)
    r, l = source.split_by_plane([1., 0., 0.], CUT_X)
    spec = {'cutX': CUT_X}
    for name, body, sign in [('left', l, -1), ('right', r, 1)]:
        x, y, z = np.moveaxis(triangles(body), -1, 0)
        # Rotate to the bed without reflecting either hemisphere.
        flat = np.stack((-sign*z, y, sign*(x-CUT_X)), axis=2)
        flat[:,:,2][abs(flat[:,:,2])<1e-8] = 0.
        part = save_stl(directory / f'five-scans-{name}.stl', flat)
        spec[name] = {'sizeMm': part.extents.round(4).tolist(),
                      'triangles': len(part.faces)}
    path = directory/'manifest.json'
    data = json.loads(path.read_text())
    data['split'] = spec
    path.write_text(json.dumps(data,indent=2)+'\n')


if __name__ == '__main__':
    p = ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path)
    build(p.parse_args().directory)
