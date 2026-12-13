"""Make the opening miniature from the exhibit mesh. Build bands.cpp first."""
from pathlib import Path
import ctypes
import json
import sys
import numpy as np
from scipy import ndimage as nd
from PIL import Image
from atlas_mesh import normals, lighting

def make(work, out):
    data = np.load(work/'display.npz')
    v, t = data['v'], data['t']
    n = normals(v, t)
    occ = np.clip(1.13*lighting(v,t,n),.02,1.)
    pitch = .265
    yaw = np.deg2rad(26)
    x = [-np.sin(yaw), -np.cos(yaw), 0.]
    y = [-np.cos(yaw), np.sin(yaw), 0.]
    mat = np.stack([x, y, [0., 0., 1.]])
    u = v @ mat.T
    nn = n @ mat.T
    k = np.clip((nn @ [-.43, .63, .66]+.68)/1.64,0,1)
    c = np.array([255,147,179.])[None,:]*(.33+.7*k[:,None]) * (
        1.-(1.-occ[:,None]**.81)*np.array([.47,.68,.50])[None,:])
    shine = np.clip(nn @ [-.32,.86,.4],0,1)**19
    c += (42*shine*occ)[:,None]+np.array([2,7,20])
    width, height, layers, zoom = 432,144,48,2
    scale = 2.38*zoom
    xyz = u * scale
    xyz[:, 0] += width*zoom*.5
    xyz[:, 2] -= xyz[:, 2].min()
    step = float(xyz[:, 2].max()+.01)/layers
    assert np.max(np.abs(xyz[:,1]*pitch))+step < height*zoom*.5
    pts = np.ascontiguousarray(np.c_[xyz,c],dtype='f4')
    buf = np.zeros((layers, height*zoom,width*zoom,4),'u1')
    renderer = ctypes.CDLL(str(Path(__file__).resolve().with_name('bands.so'))).bands
    renderer.argtypes=[ctypes.c_int]*4+[ctypes.c_void_p]*2+[ctypes.c_float]*2+[ctypes.c_void_p]
    renderer.restype=None
    renderer(width*zoom,height*zoom,layers,len(t),t.ctypes.data,pts.ctypes.data,step,pitch,buf.ctypes.data)
    sheet = Image.new('RGBA',(width*8,height*6))
    preview = Image.new('RGBA',(width,512),(6,16,32,255))
    centers = []
    for i, frame in enumerate(buf):
        cap = (frame[:,:,:3]==[254,173,184]).all(axis=2)
        dist = nd.distance_transform_edt(cap)
        y,x = np.nonzero(cap)
        top = np.array([255.,169.,183.]) + 10*np.sin((x+2*y)[:,None]*.85)
        top += ((1-y/(height*zoom))[:,None]**1.8)*[0,41,43]
        top += (dist[y,x]<3)[:,None]*[0,48,46]
        frame[y,x,:3] = np.clip(top,0,255).astype('u1')
        # Move the print head in smooth loops, following a spot within each cross-section.
        target = [np.sin(.7854*i)*.31,np.cos(.7854*i)*.12]
        if len(x)==0:
            centers.append(centers[-1])
        else:
            mid = np.array([(x.max()+x.min())*.5, (y.max()+y.min())*.5])
            tx,ty = target*np.array([np.ptp(x),np.ptp(y)]) + mid
            near = np.argmin((x-tx)**2+((y-ty)*2)**2-4*np.minimum(dist[y,x],10))
            centers.append([round((x[near]/zoom-width/2)/2), round((y[near]/zoom-height/2)/2)])
        img = Image.fromarray(frame).resize((width,height), Image.Resampling.BOX)
        sheet.paste(img, (width*(i%8),height*(i//8)))
        preview.alpha_composite(img,(0,round(370-i*step*np.sqrt(1-pitch**2)/zoom)))
        if i in (12,23,41,47):
            preview.save(work/('level%d.png'%i))
    sheet.save(out/'printer.webp', method=6, quality=78)
    print('spacing',step*np.sqrt(1-pitch**2)/zoom/2,'path',json.dumps(centers,separators=(',',':')))
if __name__ == '__main__':
    make(Path(sys.argv[1]), Path(sys.argv[2]))
