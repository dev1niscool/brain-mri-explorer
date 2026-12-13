"""Make printable seats for the closed Five Scans STL, in native millimeters.

The seat is a height field. Its upper surface follows the *first* intersection
from below, so folds higher up cannot trap the model as it is lowered. Rounded
relief around each low point accommodates small registration errors. A final
triangle-to-triangle calculation equalizes the nominal first contact height.
"""
from dataclasses import dataclass

import numpy as np
from scipy.ndimage import gaussian_filter, minimum_filter, map_coordinates

# Four local basins in the specific 155,822 triangle release. The last two
# are behind the projected center of mass. The central tip is left unloaded.
ZONES = ((-32.5, 17., 29.), (32.5, 18.5, 29.),
         (-19.5, -42.25, 9.6), (28.75, -38.75, 10.8))


def cross2(u, v):
    return u[..., 0]*v[..., 1] - u[..., 1]*v[..., 0]


def approach_gap(lower, upper):
    """Exact vertical distance for overlapping projections of two triangle sets.

    With affine heights, a minimum occurs at a projected vertex or at an
    edge crossing. The lower triangles are the finished seat, the upper
    ones belong to the underside of the print. No vertex-only fitting.
    """
    low, high = upper.min(1), upper.max(1)
    best = np.inf
    for start in range(0, len(lower), 150):
        batch = lower[start:start+150]
        a, b = batch.min(1), batch.max(1)
        keep = (b[:, None, 0] >= low[:, 0]) & (a[:, None, 0] <= high[:, 0])
        keep &= (b[:, None, 1] >= low[:, 1]) & (a[:, None, 1] <= high[:, 1])
        i, j = np.nonzero(keep)
        if not len(i):
            continue
        s, t = batch[i], upper[j]
        for point_set, face_set, sign in ((s,t,1.), (t,s,-1.)):
            base, p, q = face_set.transpose((1,0,2))
            u, v = p-base, q-base
            area = cross2(u,v)
            active = area != 0
            safe = np.where(active,area,1.)
            for corner in range(3):
                w = point_set[:,corner]-base
                x, y = cross2(w,v)/safe, cross2(u,w)/safe
                mask = active & (x>=-1e-11) & (y>=-1e-11) & (x+y<=1+1e-11)
                delta = (x*u[:,2]+y*v[:,2]-w[:,2])*sign
                best = min(best,delta[mask].min(initial=np.inf))
        for i in range(3):
            a = s[:,i]
            u = s[:,(i+1)%3]-a
            for j in range(3):
                b = t[:,j]
                v = t[:,(j+1)%3]-b
                area = cross2(u,v)
                safe = np.where(area==0,1.,area)
                x, y = cross2(b-a,v)/safe, cross2(b-a,u)/safe
                mask = (area!=0)&(x>=-1e-11)&(y>=-1e-11)&(x<=1+1e-11)&(y<=1+1e-11)
                delta = b[:,2]+y*v[:,2]-a[:,2]-x*u[:,2]
                best = min(best,delta[mask].min(initial=np.inf))
    if not np.isfinite(best):
        raise ValueError('No overlapping triangles')
    return best


def raster(triangles, step=.2):
    """Lowest surface on a 40 mm square, in a patch's local frame."""
    mid = round(20/step)
    field = np.full((mid*2+1,mid*2+1),50.)
    for a,b,c in triangles:
        lo = np.maximum(np.ceil(np.minimum(np.minimum(a,b),c)[:2]/step + mid),0)
        hi = np.minimum(np.floor(np.maximum(np.maximum(a,b),c)[:2]/step + mid),mid*2)
        if np.any(lo>hi):
            continue
        x0,y0 = lo.astype(int)
        x1,y1 = hi.astype(int)+1
        u,v = b-a,c-a
        det = cross2(u,v)
        if det >= 0:
            continue
        x = (np.arange(x0,x1)-mid)*step - a[0]
        y = (np.arange(y0,y1)[:,None]-mid)*step - a[1]
        p = (x*v[1]-y*v[0])/det
        q = (y*u[0]-x*u[1])/det
        z = a[2]+p*u[2]+q*v[2]
        win = field[y0:y1,x0:x1]
        np.minimum(win,z,out=win,where=(p>=-1e-9)&(q>=-1e-9)&(p+q<=1+1e-9))
    # Allow the footprint to wander about half a millimeter; smooth the
    # shoulders to avoid reproducing the facets of the printable surface.
    safe = gaussian_filter(minimum_filter(field,size=5),sigma=2.1)

    def sample(xy):
        probe = np.moveaxis(xy[...,::-1],-1,0)/step+mid
        return map_coordinates(safe,probe,order=1,mode='nearest')

    return sample


def ring_xy(n, power=2, ribs=0, amount=0., phase=0.):
    phi = np.arange(n)*2*np.pi/n
    v = np.column_stack((np.cos(phi),np.sin(phi)))
    v /= np.sum(np.abs(v)**power,axis=1)[:,None]**(1./power)
    if ribs:
        v *= (1.+amount*np.cos(ribs*phi+phase))[:,None]
    return v


def band_faces(n,count,cycle=False):
    inds = np.arange(count*n).reshape(-1,n)
    a = inds[:count if cycle else count-1].ravel()
    b = (np.roll(inds,-1,axis=1))[:len(a)//n].ravel()
    c,d = (b+n)%(count*n),(a+n)%(count*n)
    return np.stack([np.column_stack((a,b,c)), np.column_stack((a,c,d))],axis=1).reshape(-1,3)


def fan(n,base,center,reverse=False):
    pts = np.arange(n)+base
    a = np.column_stack((pts,np.roll(pts,-1),np.full(n,center)))
    return a[:,::-1] if reverse else a


@dataclass
class Bearing:
    xy: np.ndarray
    height: float
    radii: np.ndarray
    patch: np.ndarray
    faces: np.ndarray

    @property
    def front(self):
        return self.xy[1]>0

    def skin(self,rise):
        return self.patch+[self.xy[0],self.xy[1],self.height+rise]


def seats(shell, segments=72):
    tris = shell.triangles.copy()
    tris[:,:,2] -= shell.bounds[0,2]
    lo,hi = tris.min(axis=1),tris.max(axis=1)
    out = []
    for x,y,z in ZONES:
        mask = ((lo[:,0]<x+21)&(hi[:,0]>x-21)&(lo[:,1]<y+21)&(hi[:,1]>y-21)&(lo[:,2]<z+16))
        underside = tris[mask] - [x,y,z]
        sample = raster(underside)
        # From outer lip toward center. The seam circle has the same size
        # and winding as the stand stem that will be attached to it.
        radii = np.array([12.,14.]) if y>0 else np.array([11.7,13.3])
        q = np.linspace(1,.055,20)
        xy = q[:,None,None]*(ring_xy(segments,power=2.25)*radii)
        h = np.minimum(sample(xy)*.93,5.8)
        h -= (.18*q*q + .86*np.maximum(0,(q-.90)/.1)**2)[:,None]
        patch = np.column_stack((xy.reshape(-1,2),h.ravel()))
        patch = np.vstack([patch,[0.,0.,sample(np.zeros((1,2)))[0]*.93]])
        faces = np.vstack([band_faces(segments,len(q)),
                           fan(segments,(len(q)-1)*segments,len(patch)-1)])
        dz = approach_gap(patch[faces],underside)
        patch[:,2] += dz-.001
        out.append(Bearing(np.array([x,y]),z,radii,patch,faces))
    return out
