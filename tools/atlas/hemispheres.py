"""Build paired cerebral surfaces from the five public aligned label grids.

All points are in the same print frame as the fused exterior. This is a
visual estimate of the medial surface. The joining structures are partitioned
by the regional labels. It differs from the flat print cut.
"""
from argparse import ArgumentParser
from pathlib import Path
import numpy as np
from scipy import ndimage as nd

from atlas_inputs import Scans, SHAPE, read, resample
from atlas_mesh import main_component, mesh, pack, encode
from build_atlas import WEIGHTS, CHANNELS, print_shell

# Retain labeled deep structures, leave out cerebellum and stem. Enclosed
# cavities are filled for single-shell printing. No synthetic fold detail.
REGIONS = {'left':[2,3,10,11,12,13,17,18,26,28],
           'right':[41,42,49,50,51,52,53,54,58,60]}


def aggregate(scans, transforms):
    sides = np.zeros((2,*SHAPE),dtype='f4')
    for name,w in WEIGHTS.items():
        source = scans.labels(name)
        xf = np.linalg.solve(scans.label_to_world(name),
                             scans.origin @ transforms[name] @ scans.output)
        for i,ids in enumerate(REGIONS.values()):
            tissue = np.isin(source,[CHANNELS.index(code) for code in ids])
            value = resample(tissue.astype('f4'),xf)
            assert (nd.center_of_mass(value)[0]+scans.output[0,3])*(2*i-1)>23
            sides[i] += value*w
    print('Five volumes aligned',flush=True)
    return sides


def fold_map(vertices, faces):
    """Signed local relief on the unchanged display surface.

    Diffuse coordinates only along shared edges. This avoids mixing opposite
    banks across a narrow sulcus. The result is for color, never a physical
    depth measurement. A flat patch is neutral, a recess is below neutral.
    """
    from scipy.sparse import csr_matrix, diags
    from atlas_mesh import normals

    src = faces.ravel()
    dst = np.roll(faces,-1,axis=1).ravel()
    step = csr_matrix((np.ones(len(src)),(src,dst)),shape=(len(vertices),)*2)
    step = step + step.T
    step = diags(1./step.sum(axis=1).A1) @ step
    avg = vertices.astype('f8')
    for _ in range(20):
        avg = .4*avg + .6*(step@avg)
    delta = ((vertices-avg)*normals(vertices,faces)).sum(axis=1)
    delta = .6*delta + .4*(step@delta)
    return np.clip(np.rint(128 + delta*96),0,255).astype('u1')


def build(scans, sides, out, sigma=.64, gap=.22, smooth=.09, limit=120000, bake=True):
    fields = [nd.gaussian_filter(v,sigma) for v in sides]
    pair = []
    for i,name in enumerate(REGIONS):
        # A slight separation only where the labels meet keeps the two
        # independently simplified shells from intersecting at rest.
        field = fields[i]-gap*np.minimum(fields[1-i],.4)
        inside = main_component(field>.5)
        filled = nd.binary_fill_holes(inside)
        field[~filled & (field>.5)] = 0
        field[filled & ~inside] = 1
        v,t = mesh(field,scans.output[:3,3],limit=limit,smooth=smooth)
        v,t = print_shell(v,t)
        print(name,len(t),np.ptp(v,axis=0),flush=True)
        pair.append((v,t))
    if bake:
        pack(out/'hemispheres.bin.gz',[encode(i+1,v,t,directions=192,attribute=fold_map(v,t))
                                       for i,(v,t) in enumerate(pair)])
    return pair


if __name__=='__main__':
    p=ArgumentParser(description=__doc__)
    p.add_argument('data',type=Path)
    p.add_argument('work',type=Path)
    p.add_argument('out',type=Path)
    args=p.parse_args()
    scans=Scans(args.data,args.work)
    sides=aggregate(scans,read(args.work/'registration.json'))
    build(scans,sides,args.out)
