"""Build freestanding supports for the unmodified Five Scans STL.

The assembly preview translates the brain by riseMm - its minimum Z. Each
stand is exported separately, right side up with its base exactly at Z=0.
"""
import argparse
import json
from pathlib import Path
import struct

import manifold3d as md
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import ConvexHull
from shapely import LineString, Point, Polygon, box, union_all
import trimesh

from bearing import seats, ring_xy, band_faces, fan

STYLES = {'halo':11., 'trestle':36., 'strata':22., 'pixel':16.}
N = 72

def solid(vertices, faces):
    s = md.Manifold(md.Mesh64(vert_properties=np.ascontiguousarray(vertices,dtype='float64'),
                              tri_verts=np.ascontiguousarray(faces,dtype='uint64')))
    if s.status()!=md.Error.NoError:
        raise ValueError(s.status())
    return s


def union(parts):
    return md.Manifold.batch_boolean(list(parts), md.OpType.Add)


def sheet(xy, z):
    return np.column_stack((xy,np.broadcast_to(z,len(xy))))


def column(layers, patch=None, close=False):
    """Loft concentric counterclockwise rings. Fill a solid or a hollow rim."""
    n = len(layers[0])
    v = np.concatenate(layers)
    f = band_faces(n,len(layers),cycle=close)
    if not close:
        bottom_center = len(v)
        if patch is None:
            f = np.vstack((f,fan(n,len(v)-n,len(v)+1)))
            v = np.vstack((v,v[:n].mean(0),v[-n:].mean(0)))
        else:
            cap,triangles = patch
            f = np.vstack((f,len(v)+triangles))
            start = np.arange(len(v)-n,len(v)+n).reshape((2,n))
            f = np.vstack((f,start.ravel()[band_faces(n,2)]))
            v = np.vstack((v,cap,v[:n].mean(0)))
            bottom_center = len(v)-1
        f = np.vstack((f,fan(n,0,bottom_center,True)))
    return solid(v,f)


def polygon(shape, bottom, height):
    if shape.geom_type=='MultiPolygon':
        return union(polygon(p,bottom,height) for p in shape.geoms)
    paths = [np.array(r.coords)[:-1,:] for r in [shape.exterior,*shape.interiors]]
    return md.CrossSection.even_odd(paths).extrude(height).translate((0,0,bottom))


def lift(tip, rise, stem):
    """Join each stem to its exact seat with a short vertical outer wall."""
    z = tip.height+rise
    foot = []
    for xy, level in stem:
        foot.append(sheet(xy,level))
    foot.append(sheet(tip.xy+ring_xy(N,2.25)*tip.radii,z-2.05))
    return column(foot,(tip.skin(rise),tip.faces))


def halo(shell, tips, rise):
    # A low oval with an open center and a turned, stepped edge.
    def band(rx,ry,z):
        return sheet(ring_xy(192,2.14)*[rx,ry]+[0,-11],z)
    base = column([band(x,y,z) for x,y,z in [
        (58.3,60.3,0), (59.4,61.4,1.1), (59.4,61.4,1.8),
        (58.8,60.8,2.4), (58.8,60.8,2.7), (59.6,61.6,3.6),
        (59.6,61.6,4.6), (59.3,61.3,5.3), (58.5,60.5,5.9),
        (57.5,59.5,6.1), (20.1,21.1,6.1), (19.,20.,5.7),
        (18.4,19.4,4.9), (18.3,19.3,4.4),(18.3,19.3,1.1),(19.4,20.4,0)
    ]],close=True)
    parts = [base]
    for b in tips:
        floor = 5.7
        h = b.height+rise-2.2-floor
        stem = []
        for t in np.linspace(0.,1.,16):
            k = (1.-t)**3
            # Wider at the foot and rim, concave through the middle.
            radius = b.radii*(.84+.16*t**3)+4.1*k
            stem.append((b.xy + ring_xy(N,2.25)*radius, floor+h*t))
        parts.append(lift(b,rise,stem))
    return union(parts), (0,32,6.1)


def trestle(shell, tips, rise):
    # Splayed struts meet two crossing floor rails. Their center is below
    # the model's projected center of mass. All feet touch the build plate.
    feet = np.array([[-47,36],[47,36],[-41,-51],[41,-51]],float)
    shapes = [LineString([feet[a],[0.,-10],feet[b]]).buffer(7.25,quad_segs=9)
              for a,b in [(0,3),(1,2)]]
    shapes += [Point(p).buffer(12.5,quad_segs=15) for p in feet]
    cross = union_all(shapes).buffer(5).buffer(-5).simplify(.025)
    base = [polygon(cross,0,4.8),
            polygon(cross.buffer(-1.5),4.4,1.3)]
    for b,foot in zip(tips,feet):
        stem = []
        for t in np.linspace(0,1,27):
            # The center shifts continuously, with room for an expanding
            # support surface near the summit of the arch.
            center = foot+(b.xy-foot)*(1-(1-t)**1.55)
            z = 5.45 + t*(b.height+rise-2.1-5.45)
            radius = 6.7 + 3.8*(1-t)**4 + (b.radii-6.7)*t**3
            stem.append((center+ring_xy(N,2.25)*radius,z))
        base.append(lift(b,rise,stem))
    return union(base), (0.,-9.,5.7)


def slice_contour(shell,z,n):
    # Smooth, convex silhouettes sampled from horizontal cuts of the print.
    # They are decorative outlines, not measurements of tissue area.
    line = shell.section(plane_normal=[0,0,1],plane_origin=[0,0,z])
    pts = line.vertices[:,:2].copy()
    pts -= (pts.max(0)+pts.min(0))*.5
    hull = ConvexHull(pts).equations
    rays = ring_xy(n)
    length = 1/np.max((hull[:,:2]@rays.T)/(-hull[:,2:3]),axis=0)
    outline = rays*gaussian_filter1d(length,3.5,mode='wrap')[:,None]
    return outline/(np.ptp(outline,axis=0)/2)


def badge():
    # Front is +Y. The nameplate faces the viewer with a 3:4 rise.
    # Its 104 x 20 mm face forms the exact boundary of the browser inlay.
    # Intersect an inclined prism with a rounded footprint for a beveled toe.
    path=Polygon([(37.5,0),(76.6,0),(78,1.5),(78,2.75),(77.6,3.3),
                  (46.24,26.82),(45.7,27),(42.5,27),(37.5,17)])
    block=polygon(path,-57,114).transform([[0,0,1,0],[1,0,0,0],[0,1,0,0]])
    curve=box(-50,45,50,71).buffer(7,quad_segs=10)
    block=block ^ polygon(curve,-1,32)
    def rim(w,h,z):
        return np.array([[-u,62.-.8*v,z+.6*v] for u,v in
                         [(-w,-h),(w,-h),(w,h),(-w,h)]])
    plaque=column([rim(53.4,11.4,14.6),rim(52.,10.,16.)])
    return block+plaque


def strata(shell,tips,rise):
    # Five visibly separate ledges in a single solid plinth. Blend rings
    # on the same ray so no higher shelf projects outside its predecessor.
    rings = []
    home = np.array([0.,-10.5])
    outer = None
    for k,level in enumerate((0,9,18,27,36)):
        outline = slice_contour(shell,level,200)
        xy = outline*[73-k*2.1,79.5-k*2.15]
        length = np.linalg.norm(xy,axis=1)
        if outer is not None:
            length = np.minimum(length,outer-1.55)
        direction = xy/np.linalg.norm(xy,axis=1)[:,None]
        outer = length
        for d,dz in [(-1.2,0.),(0,1.45),(0,2.4),(-.25,2.8),(-1.0,3.6)]:
            rings.append(sheet(home+direction*(length+d)[:,None],3.6*k+dz))
    base = [column(rings).trim_by_plane((0,-1,0),-48.), badge()]
    for b in tips:
        stem=[]
        z=b.height+rise
        for t in np.linspace(0.,1.,20):
            radius = b.radii*(.96+.04*t)+2.35*(1-t)**2
            shape = ring_xy(N,2.25,18,.036*np.sin(t*np.pi))
            stem.append((b.xy+radius*shape,17.7+t*(z-2.25-17.7)))
        base.append(lift(b,rise,stem))
    return union(base), (0.,31.,18.)


def pixel(shell,tips,rise):
    # Four staircases, terraced in 8 mm squares. Only their uppermost
    # landing follows the fine MRI surface.
    rows = (4,7,8,8,8,8,7,6,8,8,8,8,8,8,4)
    def path(k):
        return union_all([box(-8*(v-k),-70+8*i,8*(v-k),-62+8*i)
                          for i,v in enumerate(rows) if k<=i<len(rows)-k])
    parts = [polygon(path(0),0,4.),polygon(path(1),3.75,3.5)]
    for b in tips:
        top = b.height+rise
        h = top-3.3
        z = 7.1
        total = h-z
        # A stepped rectangular pedestal and a stair of smaller outer blocks.
        for r,t in [(19.,.32),(16.,.62),(14.25,1.)]:
            a = b.xy
            parts.append(polygon(box(a[0]-r,a[1]-r,a[0]+r,a[1]+r),z,total*t))
        stem = [(b.xy+ring_xy(N,2.25)*b.radii,h-.24)]
        parts.append(lift(b,rise,stem))
    return union(parts), (0.,29.,7.25)


def triangles(obj):
    if obj.status()!=md.Error.NoError:
        raise ValueError(str(obj.status()))
    m = obj.to_mesh64()
    return np.asarray(m.vert_properties)[:,:3][np.asarray(m.tri_verts)]


def save_stl(dst, tri):
    # Write binary STL without an identifying header. Recompute normals
    # *after* quantizing vertices to the precision the slicer will read.
    tri = np.asarray(tri,dtype='<f4').astype('f8')
    normal = np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    size = np.linalg.norm(normal,axis=1)
    if size.min()<1e-9:
        raise ValueError(f'Degenerate facet in {dst.name}')
    raw = np.zeros(len(tri),dtype=[('normal','<3f4'),('tri','<9f4'),('attr','<u2')])
    raw['normal'] = normal/size[:,None]
    raw['tri'] = tri.reshape(-1,9)
    dst.write_bytes(bytes(80)+struct.pack('<I',len(tri))+raw.tobytes())
    mesh=trimesh.load_mesh(dst)
    if not mesh.is_volume or mesh.body_count!=1 or len(mesh.faces)!=len(tri):
        raise ValueError(f'Check exported topology of {dst.name}')
    return mesh


def make(shell, dest, selected):
    if len(shell.faces)!=155822 or not np.allclose(shell.extents,[142.2265625,166.859375,140.1796875]):
        raise ValueError('Use the unscaled Five Scans release in its original coordinates')
    tips = seats(shell, N)
    path=dest/'manifest.json'
    catalog = json.loads(path.read_text()) if path.exists() else {'version':1,'stands':{}}
    for name in selected:
        rise = STYLES[name]
        piece, (x,y,z) = globals()[name](shell,tips,rise)
        # The little recessed triangle points to the front of the brain.
        notch = polygon(Polygon([(x-4,y-2.8),(x+4,y-2.8),(x,y+3.8)]),z-.8,2.)
        support = (piece-notch).simplify(.0005)
        tri = triangles(support).copy()
        tri[:,:,2][np.abs(tri[:,:,2])<.001] = 0.
        stand = save_stl(dest/f'five-scans-{name}.stl',tri)
        catalog['stands'][name] = {
            'riseMm':rise, 'sizeMm':stand.extents.round(4).tolist(),
            'triangles':len(stand.faces), 'volumeMm3':round(float(stand.volume),3),
            'frontMarkMm':[x,y,z]
        }
        print(name,catalog['stands'][name],flush=True)
        path.write_text(json.dumps(catalog,indent=2)+'\n')


if __name__=='__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path,help='Folder containing five-scans.stl')
    p.add_argument('styles',nargs='*')
    args = p.parse_args()
    make(trimesh.load_mesh(args.directory/'five-scans.stl'),args.directory,args.styles or list(STYLES))
