"""A soft exclusion constraint from the public Five Scans brain surface."""

import argparse
from pathlib import Path
import numpy as np
from scipy import ndimage as nd
import vtk
from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy

from display_mesh import decode


def stencil(v, t, org, dims, spacing):
    poly = vtk.vtkPolyData()
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(v, deep=True))
    poly.SetPoints(points)
    faces = vtk.vtkCellArray()
    faces.SetData(3, numpy_to_vtkIdTypeArray(t.ravel().astype("i8"), deep=True))
    poly.SetPolys(faces)
    grid = vtk.vtkPolyDataToImageStencil()
    grid.SetInputData(poly)
    grid.SetOutputSpacing(*np.broadcast_to(spacing, (3,)))
    grid.SetOutputOrigin(*org)
    grid.SetOutputWholeExtent(0, dims[0] - 1, 0, dims[1] - 1, 0, dims[2] - 1)
    grid.SetTolerance(0)
    binary = vtk.vtkImageStencilToImage()
    binary.SetInputConnection(grid.GetOutputPort())
    binary.SetInsideValue(1)
    binary.SetOutsideValue(0)
    binary.SetOutputScalarTypeToUnsignedChar()
    binary.Update()
    return (
        vtk_to_numpy(binary.GetOutput().GetPointData().GetScalars())
        .reshape(dims, order="F")
        .copy()
    )


def brain_distance(path, out):
    # A signed distance estimate used only near the intracranial boundary.
    # A little blur stabilizes the normal where the brain surface folds.
    org = np.array([-107.5, -107.5, -94.5])
    v, t, _ = decode(path, True)
    mask = stencil(v, t, org, (216, 232, 186), 1.0) > 0
    print("reference", mask.shape, mask.sum(), flush=True)
    d = nd.distance_transform_edt(~mask).astype("f4")
    d -= nd.distance_transform_edt(mask).astype("f4")
    smooth = nd.gaussian_filter(d, 1.35, truncate=3.0)
    # Prevent a deep sulcus from attracting an inner skull surface.
    smooth = np.minimum(smooth, nd.gaussian_filter(d, 2.25, truncate=3.0) + 0.1)
    np.savez(out, d=smooth, origin=org)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("brain", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    brain_distance(a.brain, a.output)
