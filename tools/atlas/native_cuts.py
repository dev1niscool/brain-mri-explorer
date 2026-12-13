"""Native sagittal T1 and coronal FLAIR sections masked to the Five Scans display shell."""
import gzip
import json
from pathlib import Path
import sys
import numpy as np
from scipy.ndimage import binary_fill_holes
import vtk
from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy
from atlas_inputs import Scans, linear, read


def build(scans, out, key):
    # The output array advances first along the horizontal axis of each
    # view, then along the superior axis. Keep native slice order.
    name, order = {
        'sag': ('sagittal', (1, 2, 0)),
        'cor': ('coronal', (0, 2, 1)),
    }[key]
    # Transform the model into the acquired image grid to avoid re-sampling
    # the MRI or interpolating across the space between successive slices.
    xf = np.linalg.solve(scans.origin@read(scans.work/'registration.json')[key],
                         scans.data_to_world(key))
    data = np.load(scans.work/'display.npz',allow_pickle=False)
    image = scans.image(key).transpose(*reversed(order))
    assert image.shape[1:] == (512, 512)
    v = linear(np.linalg.inv(xf),data['v'])[:,order]
    t = data['t']
    poly = vtk.vtkPolyData()
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(np.ascontiguousarray(v),deep=True))
    poly.SetPoints(points)
    faces = vtk.vtkCellArray()
    faces.SetData(3,numpy_to_vtkIdTypeArray(t.ravel().astype('i8'),deep=True))
    poly.SetPolys(faces)
    stencil = vtk.vtkPolyDataToImageStencil()
    stencil.SetInputData(poly)
    stencil.SetOutputSpacing(1.,1.,1.)
    stencil.SetOutputOrigin(0.,0.,0.)
    stencil.SetOutputWholeExtent(0,511,0,511,0,len(image)-1)
    stencil.SetTolerance(0)
    binary = vtk.vtkImageStencilToImage()
    binary.SetInputConnection(stencil.GetOutputPort())
    binary.SetInsideValue(1)
    binary.SetOutsideValue(0)
    binary.SetOutputScalarTypeToUnsignedChar()
    binary.Update()
    masks = vtk_to_numpy(binary.GetOutput().GetPointData().GetScalars()).reshape(image.shape)
    keep = np.stack([binary_fill_holes(p) for p in masks])
    clipped = np.stack([image*keep,keep.astype('u1')*255],axis=-1)
    (out/f'{name}.bin.gz').write_bytes(gzip.compress(clipped.tobytes(),compresslevel=8,mtime=0))
    info = {'plane':xf.round(9).tolist()}
    (out/f'{name}.json').write_text(json.dumps(info,indent=2)+'\n')


if __name__ == '__main__':
    data,work,out = map(Path,sys.argv[1:])
    scans = Scans(data, work)
    for key in ('sag', 'cor'):
        build(scans, out, key)
