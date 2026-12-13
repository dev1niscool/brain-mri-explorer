from collections import Counter
import json
from pathlib import Path
import string
import sys
import numpy as np


def check(tiles):
    for c in string.printable[:95]+'ØÇÍêßéÑŁœ→∞':
        assert c in tiles['glyphs'], ('Missing character',c)
    for char,(width,lo,hi,points,facets) in tiles['glyphs'].items():
        xyz=np.array(points).reshape(-1,3)
        triangles=np.array(facets).reshape(-1,3)
        assert len(np.unique(xyz,axis=0))==len(xyz)==np.max(triangles)+1
        assert np.all(xyz[:,0]>=0) and np.all(xyz[:,0]<=width)
        assert np.all(xyz[:,2]>=0) and np.all(xyz[:,2]<=1)
        assert np.any(xyz[:,2]) or char==' '
        p,q,r=xyz[triangles].transpose(1,0,2)
        a=np.cross(q-p,r-p)
        assert np.linalg.norm(a,axis=1).min()>0
        assert a[:,2].min()>=0 and np.isclose(a[:,2].sum()/2,tiles['height']*width)
        edges=Counter((tuple(xyz[i]),tuple(xyz[j])) for t in triangles for i,j in zip(t,np.roll(t,-1)))
        expected=[(0,0,0),(width,0,0),(width,tiles['height'],0),(0,tiles['height'],0)]
        for (i,j) in zip(expected,expected[1:]+expected[:1]):
            assert edges.pop((i,j))==1
        assert all(n==1 and edges[j,i]==n for (i,j),n in edges.items()),char
    print('OK',len(tiles['glyphs']),'glyphs with seamless closed edges')


if __name__=='__main__':
    check(json.loads(Path(sys.argv[1]).read_text()))
