"""Sample the display shell at native axial voxel centers for the 3D cutaway."""
import gzip
from pathlib import Path
import sys
import numpy as np
from scipy.ndimage import binary_fill_holes
import vtk
from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy
from atlas_inputs import CENTER, Scans

def section_mask(scans, out):
    npz = np.load(scans.work / 'display.npz', allow_pickle=False)
    v, t = npz['v'], npz['t']
    poly = vtk.vtkPolyData()
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(v, deep=True))
    poly.SetPoints(points)
    faces = vtk.vtkCellArray()
    faces.SetData(3, numpy_to_vtkIdTypeArray(t.ravel().astype('i8'), deep=True))
    poly.SetPolys(faces)
    stencil = vtk.vtkPolyDataToImageStencil()
    stencil.SetInputData(poly)
    spacing = np.asarray(scans.meta['t1']['spacing'])
    assert scans.meta['t1']['dims'] == [512, 512, 29]
    stencil.SetOutputSpacing(*spacing)
    stencil.SetOutputOrigin(*(.5*spacing-CENTER))
    stencil.SetOutputWholeExtent(0,511,0,511,0,28)
    stencil.SetTolerance(0)
    binary = vtk.vtkImageStencilToImage()
    binary.SetInputConnection(stencil.GetOutputPort())
    binary.SetInsideValue(1)
    binary.SetOutsideValue(0)
    binary.SetOutputScalarTypeToUnsignedChar()
    binary.Update()
    mask = vtk_to_numpy(binary.GetOutput().GetPointData().GetScalars()).reshape(29,512,512)
    counts = mask.sum(axis=(1,2))
    print('voxel counts',counts)
    print('ML, for mesh QA only', mask.sum()*spacing.prod()/1000)
    assert np.min(np.where(counts>0)[0]) >= 3 and np.max(np.where(counts>0)[0]) <= 26
    # The mask must be spatially consistent with the existing native T1 overlay.
    path = scans.data / 'research/t1.bin.gz'
    labels = np.frombuffer(gzip.decompress(path.read_bytes()),'u1').reshape(29,512,512)[:,::-1]
    labelled = (labels > 0) & (labels != 24)
    dice = 2*np.sum(labelled & mask)/(labelled.sum()+mask.sum())
    print('Label overlap',dice)
    assert dice > .925
    # Include enclosed fluid spaces on each axial section so that a cut
    # through a ventricle shows the underlying image across its full width.
    mask = np.stack([binary_fill_holes(plane) for plane in mask]).astype('u1')
    print('Final display mask vs T1 including ventricles',2*np.sum(labelled & mask)/(labelled.sum()+mask.sum()))
    (out / 'sections.bin.gz').write_bytes(gzip.compress(mask.tobytes(), compresslevel=9, mtime=0))

if __name__ == '__main__':
    data, work, out = map(Path, sys.argv[1:])
    section_mask(Scans(data,work), out)
