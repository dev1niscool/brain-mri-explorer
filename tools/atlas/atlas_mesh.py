"""Extract display surfaces, bake visibility and encode them in a small indexed buffer."""
import ctypes
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from scipy import ndimage as nd
import vtk
from vtk.util.numpy_support import numpy_to_vtk, vtk_to_numpy

def mesh(raw,origin,limit=140000,spacing=1.,smooth=.06,primary=True):
    img=vtk.vtkImageData()
    img.SetDimensions(*raw.shape)
    img.SetSpacing(*([float(spacing)]*3))
    img.SetOrigin(*origin)
    img.GetPointData().SetScalars(numpy_to_vtk(raw.astype('f4').ravel(order='F'), deep=True))
    cut=vtk.vtkFlyingEdges3D()
    cut.SetInputData(img)
    cut.SetValue(0,.5)
    cut.ComputeNormalsOff()
    cut.ComputeGradientsOff()
    cut.Update()
    base=cut.GetOutput()
    if primary:
        pick=vtk.vtkPolyDataConnectivityFilter()
        pick.SetInputData(base)
        pick.SetExtractionModeToLargestRegion()
        pick.Update()
        clean=vtk.vtkCleanPolyData()
        clean.SetInputData(pick.GetOutput())
        clean.Update()
        base=clean.GetOutput()
    relax=vtk.vtkWindowedSincPolyDataFilter()
    relax.SetInputData(base)
    relax.SetNumberOfIterations(20)
    relax.SetPassBand(smooth)
    relax.BoundarySmoothingOff()
    relax.FeatureEdgeSmoothingOff()
    relax.NonManifoldSmoothingOn()
    relax.NormalizeCoordinatesOn()
    relax.Update()
    model=relax.GetOutput()
    if model.GetNumberOfCells()>limit:
        reduce=vtk.vtkQuadricDecimation()
        reduce.SetInputData(model)
        reduce.SetTargetReduction(1-limit/model.GetNumberOfCells())
        reduce.VolumePreservationOn()
        reduce.Update()
        model=reduce.GetOutput()
    verts=vtk_to_numpy(model.GetPoints().GetData()).copy()
    faces=vtk_to_numpy(model.GetPolys().GetConnectivityArray()).reshape((-1,3)).astype('u4')
    if volume(verts,faces)<0:faces=faces[:,::-1].copy()
    return verts,faces

def main_component(mask,n=1):
    lab,c=nd.label(mask)
    assert c>=n
    keep=np.bincount(lab.ravel())[1:].argsort()[::-1][:n]+1
    return np.isin(lab,keep)

def volume(points,tri):
    abc=points[tri]
    return float((np.cross(abc[:,0],abc[:,1])*abc[:,2]).sum(dtype=np.float64)/6000)

def normals(v,f):
    face=v[f]
    fn=np.cross(face[:,1]-face[:,0],face[:,2]-face[:,0])
    norms=sum(np.stack([np.bincount(f[:,k],fn[:,j],minlength=len(v)) for j in range(3)],axis=1) for k in range(3))
    return np.ascontiguousarray(norms/np.maximum(1.e-8,np.linalg.norm(norms,axis=1,keepdims=True)),dtype='f4')

def lighting(v,f,n,directions=128):
    fn=ctypes.CDLL(str(Path(__file__).resolve().parent/'visibility.so')).visibility
    fn.restype=None
    fn.argtypes=[ctypes.c_int,ctypes.c_void_p,ctypes.c_void_p,ctypes.c_int,ctypes.c_void_p,ctypes.c_void_p,ctypes.c_int]
    v=np.ascontiguousarray(v,dtype='f4')
    n=np.ascontiguousarray(n,dtype='f4')
    f=np.ascontiguousarray(f,dtype='u4')
    out=np.zeros(len(v),'f4')
    fn(len(v),v.ctypes.data,n.ctypes.data,len(f),f.ctypes.data,out.ctypes.data,directions)
    # A single local smoothing pass on lighting only.
    ids=f.ravel()
    adjacent=np.bincount(ids,(out[f].sum(axis=1,keepdims=True)-out[f]).ravel(),minlength=len(v))
    return .57*out+.43*adjacent/np.maximum(1,np.bincount(ids,minlength=len(v))*2)

def morton3(v):
    # Keep nearby triangles adjacent in the stream.
    def interleave(x):
        x=x&1023
        x=(x|(x<<16))&0x30000ff
        x=(x|(x<<8))&0x300f00f
        x=(x|(x<<4))&0x30c30c3
        x=(x|(x<<2))&0x9249249
        return x
    x,y,z=interleave(np.rint((v-v.min(axis=0))*1022/np.ptp(v,axis=0).max()).astype('u4')).T
    return x+(y<<1)+(z<<2)

def encode(key,v,f,directions=112,attribute=None):
    ao=lighting(v,f,normals(v,f),directions)
    f=f[np.argsort(morton3(v[f].mean(axis=1)))]
    unique,first,reverse=np.unique(f.ravel(),return_index=True,return_inverse=True)
    order=first.argsort()
    flat=order.argsort()[reverse]
    reorder=unique[order]
    v=v[reorder]
    assert np.abs(v).max()<240
    coords=np.round(v*128).astype('<i2')
    delta=np.diff(coords,axis=0,prepend=np.zeros((1,3),'i2')).astype('<i2')
    blocks=[delta.T.tobytes(),np.clip(np.rint(ao[reorder]*255),0,255).astype('u1').tobytes()]
    if attribute is not None:
        blocks.append(np.asarray(attribute[reorder],dtype='u1').tobytes())
    # Zigzag varints of differences between successive triangle indices.
    diff=np.diff(flat.astype('i4'),prepend=np.int32(0))
    zz=((diff<<1)^(diff>>31)).astype('u4')
    length=1+(zz>=128).astype('i4')+(zz>=16384).astype('i4')
    assert zz.max()<(1<<21)
    encoded=np.zeros(length.sum(),'u1')
    start=length.cumsum()-length
    for j in range(3):
        valid=length>j
        encoded[start[valid]+j]=((zz[valid]>>(7*j))&127)|((length[valid]>j+1).astype('u4')<<7)
    blocks.append(encoded.tobytes())
    return struct.pack('<4I',key,len(v),len(f),int(attribute is not None))+b''.join(blocks)

def pack(path,objects):
    content=struct.pack('<4sI',b'MRI1',len(objects))+b''.join(objects)
    path.write_bytes(gzip.compress(content,compresslevel=9,mtime=0))
    print(path,len(content),'->',path.stat().st_size,flush=True)
