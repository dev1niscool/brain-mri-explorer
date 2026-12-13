"""Read the public MRI and inference grids. All transforms map voxel centers."""
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from scipy import ndimage as nd
from scipy.optimize import minimize
from scipy.spatial.transform import Rotation

SERIES={'t1':'t1-axial','t2':'t2-axial','sag':'t1-sagittal','cor':'flair-coronal','flair':'flair-axial'}
OFFSETS={'sag':[0,0,24],'cor':[24,0,32]}
CENTER=np.array([120.,108.,96.])
SHAPE=(192,224,189)
EXCLUDE=[0,3,4,11,12,16,21,22]
def read(path):
    return json.loads(path.read_text())
def trans(xyz):
    m=np.eye(4);m[:3,3]=xyz;return m
def linear(m,xyz):
    return xyz@m[:3,:3].T+m[:3,3]
def resample(vol,xf,shape=SHAPE,order=1):
    return nd.affine_transform(vol,xf[:3,:3],offset=xf[:3,3],output_shape=shape,order=order,mode='constant',cval=0,output=np.float32,prefilter=order>1)
def tissue(seg):
    return np.isin(seg,EXCLUDE,invert=True)

class Scans:
    def __init__(self, data, work):
        self.data,self.work=data,work
        records=read(data/'linked-series.json')['series']
        self.meta={key:next(v for v in records if v['id']==name) for key,name in SERIES.items()}
        self.axes={k:self.mm_axes(k) for k in self.meta}
        self.axial=self.axes['t1']
        self.origin=self.axial@trans(CENTER)
        self.output=trans(np.array([24,0,0])+.5-CENTER)
        self.paths={k: work for k in self.meta}
    def mm_axes(self,k):
        # Columns are unit RAS directions of the acquired lattice.
        info=self.meta[k]
        m=np.array(info['affine']).reshape(4,4)
        m[:3,3]-=m[:3,:3]@np.array([.5]*3)
        m[:3,:3]/=np.asarray(info['spacing'])
        return m
    def label_to_world(self,k):
        return self.axes[k]@trans(np.array(OFFSETS.get(k,[24,0,0]))+.5)
    def data_to_world(self,k):
        return np.array(self.meta[k]['affine']).reshape(4,4)
    def labels(self,k):
        return np.load(self.paths[k]/f'{k}-labels.npy',mmap_mode='r')
    def image(self,k):
        v=self.meta[k]
        dat=gzip.decompress((self.data/v['file']).read_bytes())
        return np.frombuffer(dat,'u1',offset=v['voxelOffset']).reshape(v['dims'],order='F')
    def estimate(self,k):
        return np.load(self.paths[k]/f'{k}-image.npy',mmap_mode='r')
    def original(self):
        dat=(self.data/'b2p-brain.mz3').read_bytes()
        mag,b,n,k,s=struct.unpack_from('<HHIII',dat)
        assert mag==23117 and b==3 and s==0
        t=np.frombuffer(dat,'<u4',n*3,16).reshape(-1,3)
        v=np.frombuffer(dat,'<f4',k*3,16+12*n).reshape(-1,3)
        return linear(np.linalg.inv(self.origin),v).astype('f4'),t.copy()

def alignment(scans):
    # Rigidly fit one set of tissue boundaries per series, using held-out points as a check.
    a=scans.labels('t1')
    def feature(k):
        lab=scans.labels(k)
        # Include the white/gray interface at half weight.
        f=tissue(lab).astype('f4')+.48*np.isin(lab,[1,19,5,23]).astype('f4')
        return nd.gaussian_filter(f,1.3)-nd.gaussian_filter(f,5.)
    ref=feature('t1')
    rng=np.random.default_rng(442)
    idx=np.argwhere((np.abs(ref)>.12)&nd.binary_dilation(a>0,iterations=2))
    points=idx[rng.choice(len(idx),64000,replace=False)]
    target=ref[tuple(points.T)]
    def rigid(q):
        m=trans(q[:3])
        m[:3,:3]=Rotation.from_euler('xyz',q[3:],degrees=True).as_matrix()
        return m
    # Work in the axial coordinate frame and center all rotations near the brain.
    reference=linear(scans.output,points)
    results={'t1':np.eye(4).tolist()}
    for k in ('t2','sag','cor','flair'):
        src=feature(k)
        src_from_axial=np.linalg.solve(scans.label_to_world(k),scans.origin)
        def cost(q,check=False):
            take=slice(40000,None) if check else slice(0,40000)
            coords=linear(src_from_axial@rigid(q),reference[take])
            d=nd.map_coordinates(src,coords.T,order=1,prefilter=False)-target[take]
            return float(np.sqrt(.01+d*d).mean(dtype=np.float64))
        fit=minimize(cost,np.zeros(6),method='Powell',bounds=[(-5,5)]*3+[(-3,3)]*3,
            options={'maxiter':10,'ftol':1.e-6,'xtol':.005})
        q=fit.x
        baseline,score=cost(np.zeros(6),True),cost(q,True)
        print(k,'alignment (mm, degrees)',q.round(3), 'holdout cost',round(baseline,6),round(score,6),flush=True)
        if baseline<score or k=='t2':
            # T2 shares the axial T1 sampling grid and supplies a native slice view.
            q*=0
        results[k]=rigid(q).tolist()
    return results

if __name__=='__main__':
    import sys
    data,work=map(Path,sys.argv[1:3])
    scans=Scans(data,work)
    (work/'registration.json').write_text(json.dumps(alignment(scans),indent=2)+'\n')
