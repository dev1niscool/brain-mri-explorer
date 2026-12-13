"""Validate the manufactured assets independently of the stand generator."""
from pathlib import Path
import json, sys, struct
import manifold3d as md
import numpy as np
import trimesh
from scipy.spatial import ConvexHull

NAMES = ('halo','trestle','strata','pixel')
SEATS = np.array([[-32.5,17],[32.5,18.5],[-19.5,-42.25],[28.75,-38.75]])
def load(path, plate=False, inspect=False):
    assert path.is_file(), f"Missing print: {path.name}"
    raw=path.read_bytes()
    assert raw[:80]==bytes(80) and len(raw)==84+50*struct.unpack_from('<I',raw,80)[0]
    rec=np.frombuffer(raw, np.dtype([('n','<3f4'),('tri','<9f4'),('attr','<u2')]),offset=84)
    assert not np.any(rec['attr'])
    m=trimesh.load_mesh(path)
    assert m.is_volume and m.is_watertight and m.is_winding_consistent
    assert m.body_count==1 and np.all(m.unique_faces()) and np.min(m.area_faces)>1.e-10
    assert np.isfinite(m.vertices).all() and abs(rec['n']-m.face_normals).max()<5e-4
    if plate:
        floor=np.isclose(m.vertices[:,2],0,atol=.00001)
        assert m.bounds[0][2]==0 and np.sum(m.area_faces[floor[m.faces].all(1)])>1400
        assert np.max(m.extents[:2])<170
        underside=(m.face_normals[:,2]<-.74)&(~floor[m.faces].all(1))
        assert m.area_faces[underside].sum()<1.0,'unsupported downward faces'
    if inspect:
        import pymeshlab as pm
        ms=pm.MeshSet()
        ms.load_new_mesh(str(path))
        ms.compute_selection_by_self_intersections_per_face()
        assert ms.current_mesh().selected_face_number()==0,'self intersection'
        stats=ms.get_topological_measures()
        assert stats['is_mesh_two_manifold'] and stats['connected_components_number']==1
        assert not any(stats[k] for k in ('boundary_edges','non_two_manifold_edges','non_two_manifold_vertices','number_holes'))
    return m

def solid(s):
    d=md.Manifold(md.Mesh64(vert_properties=np.array(s.vertices,dtype='float64',order='C'),
                           tri_verts=np.array(s.faces,dtype='uint64',order='C')))
    assert d.status()==md.Error.NoError
    return d

def edge_margin(points,p):
    e=ConvexHull(points[:,:2]).equations
    return float(np.min(-e[:,:2]@p[:2]-e[:,2]))

def check_panel(stand):
    # Blank badge is replaced with a seamless relief patch in the browser.
    pts=stand.vertices
    local=(pts-[0,62,16])@np.array([[-1,0,0],[0,-.8,.6],[0,.6,.8]])
    frame=(abs(local[:,2])<1e-5)&(abs(local[:,0])<=52.001)&(abs(local[:,1])<=10.001)
    cap=stand.faces[frame[stand.faces].all(1)]
    assert len(cap)==2 and len(np.unique(cap))==4,'expected a blank 2-triangle plate'
    assert np.allclose(abs(local[np.unique(cap),:2]),[52,10])
    assert abs(stand.area_faces[frame[stand.faces].all(1)].sum()-2080)<.005

def check_halves(root,shell):
    spec=json.loads((root/'manifest.json').read_text())['split']
    offset=spec['cutX']
    assert abs(offset)<.5
    volume=0.
    rims=[]
    for k,sign in [('left',-1),('right',1)]:
        part=load(root/f'five-scans-{k}.stl',inspect=True)
        assert np.allclose(part.extents,spec[k]['sizeMm'],atol=.001)
        assert len(part.faces)==spec[k]['triangles']
        floor=part.vertices[:,2]==0
        assert part.bounds[0,2]==0 and part.area_faces[floor[part.faces].all(1)].sum()>8000
        assert part.extents[2]<75 and abs(part.volume/shell.volume-.5)<.01
        assert edge_margin(part.vertices[floor],part.center_mass)>35
        # Restore native coordinates and check the shared perimeter point by point.
        x,y,z=part.vertices.T
        native=np.column_stack((offset+sign*z,y,-sign*x))
        rims.append(set(map(tuple,native[floor,1:])))
        miss=np.array(sorted(set(map(tuple,native[~floor]))-set(map(tuple,shell.vertices))))
        if len(miss):
            from scipy.spatial import cKDTree
            assert cKDTree(shell.vertices).query(miss)[0].max()<.00003
        volume+=part.volume
        print(k,len(part.faces),'triangles,',part.extents.round(2),'mm,',round(part.volume,1),'mm³, minimum edge',round(part.edges_unique_length.min(),7),flush=True)
    assert rims[0]==rims[1] and len(rims[0])>250
    assert abs(volume-shell.volume)<.1

def check_stand(root, k, shell, m, manifest, inspect=True):
    name='five-scans-'+k+'.stl'
    stand=load(root/name,plate=True,inspect=inspect)
    details=manifest['stands'][k]
    if k=='strata':
        check_panel(stand)
    base=solid(stand)
    assert np.max(abs(stand.extents-details['sizeMm']))<.01
    assert abs(stand.volume-details['volumeMm3'])<.1
    assert len(stand.faces)==details['triangles']
    lift=details['riseMm']-shell.bounds[0,2]
    assert 8<details['riseMm']<45
    for extra in [0, .25, 1, 10, 30]:
        a=base ^ m.translate([0,0,lift+extra])
        assert a.status()==md.Error.NoError and a.is_empty(),(k,extra,'collision',a.volume())
    loaded=base ^ m.translate([0,0,lift-.06])
    assert loaded.status()==md.Error.NoError and not loaded.is_empty()
    samples=np.asarray(loaded.to_mesh64().vert_properties)[:,:3]
    d=np.linalg.norm(SEATS[:,None,:]-samples[None,:,:2],axis=2)
    assert (d.min(axis=1)<5).all() and (d.min(axis=0)<10).all(),d.min(axis=1)
    # Centers of the first contacts need to contain both mass estimates.
    pts=np.array([samples[ds<10].mean(0) for ds in d])
    minimum=min(edge_margin(pts,origin) for origin in (shell.center_mass,shell.centroid))
    assert minimum>16,minimum
    floor=stand.vertices[stand.vertices[:,2]<1.e-6]
    assert min(edge_margin(floor,c) for c in (shell.center_mass,shell.centroid,stand.center_mass))>28
    print(k,'OK',len(stand.faces),'triangles,',stand.extents.round(2),'mm, support margin',round(minimum,1),'mm',flush=True)

def main(root,names):
    shell=load(root/'five-scans.stl')
    np.testing.assert_allclose(shell.extents,[142.2265625,166.859375,140.1796875],atol=.00001)
    assert len(shell.faces)==155822
    m=solid(shell)
    assert (root/'manifest.json').exists(),'Missing manifest for Four Five Scans stands'
    manifest=json.loads((root/'manifest.json').read_text())
    for k in names or (*NAMES,'pair'):
        if k=='pair':check_halves(root,shell)
        else:check_stand(root,k,shell,m,manifest)

if __name__=='__main__':
    main(Path(sys.argv[1]),sys.argv[2:])
