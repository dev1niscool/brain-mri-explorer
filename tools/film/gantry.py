"""MRI gantry and first-person dolly. Blender 5.2 LTS, Cycles CPU, no external assets."""
import argparse
import math
from math import cos, sin, pi, sqrt, radians, exp
from pathlib import Path
import sys
import bpy
from mathutils import Vector, Quaternion

p = argparse.ArgumentParser()
p.add_argument('--frames', default='0,23,37,51,61,68')
p.add_argument('--width', type=int, default=768)
p.add_argument('--height', type=int, default=432)
p.add_argument('--samples', type=int, default=3)
p.add_argument('--output', type=Path, default=Path('draft'))
p.add_argument('--threads', type=int, default=3)
p.add_argument('--save', action='store_true')
p.add_argument('--still', action='store_true')
a = p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:])
a.output.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.unit_settings.system = 'METRIC'
r = s.render
r.engine = 'CYCLES'
r.resolution_x, r.resolution_y = a.width, a.height
r.resolution_percentage = 100
r.pixel_aspect_x, r.pixel_aspect_y = 1, 1
r.threads_mode = 'FIXED'
r.threads = a.threads
r.fps = 30
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGB'
r.image_settings.color_depth = '8'
r.use_file_extension = True
r.use_persistent_data = True
r.use_motion_blur = not a.still
r.motion_blur_shutter = .39
s.cycles.device = 'CPU'
s.cycles.samples = a.samples
s.cycles.use_adaptive_sampling = a.samples >= 6
s.cycles.adaptive_threshold = .10
s.cycles.adaptive_min_samples = 3
s.cycles.use_denoising = True
s.cycles.denoiser = 'OPENIMAGEDENOISE'
s.cycles.max_bounces = 2
s.cycles.diffuse_bounces = 1
s.cycles.glossy_bounces = 2
s.cycles.transmission_bounces = 1
s.cycles.sample_clamp_indirect = 2.7
s.cycles.use_light_tree = True
s.cycles.use_animated_seed = False
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.view_settings.exposure = -.76
s.render.use_stamp=False
s.render.dither_intensity=1
s.frame_start=0
s.frame_end=76

def linear(rgb):
    from mathutils import Color
    return tuple(Color(tuple(int(rgb[i:i+2],16)/255 for i in (0,2,4))).from_srgb_to_scene_linear())

world=bpy.data.worlds.new('Studio blue')
s.world=world
world.use_nodes=True
sky=world.node_tree.nodes.get('Background')
sky.inputs['Color'].default_value=(*linear('94bfee'),1)
sky.inputs['Strength'].default_value=.15

def material(name,hexcolor,rough=.4,metal=0,light=0,coat=0):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    bs=mat.node_tree.nodes.get('Principled BSDF')
    rgb=(*linear(hexcolor),1)
    bs.inputs['Base Color'].default_value=rgb
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=metal
    bs.inputs['Coat Weight'].default_value=coat
    bs.inputs['Coat Roughness'].default_value=.21
    if light:
        bs.inputs['Emission Color'].default_value=rgb
        bs.inputs['Emission Strength'].default_value=light
        mat.cycles.emission_sampling='NONE'
    return mat

bone=material('Satin porcelain','dae6ef',.255,.045,coat=.29)
ice=material('Pearl enamel','afc6db',.31,.17,coat=.29)
inside=material('Curved bore panels','7a92ad',.31,.17,coat=.14)
frost=material('White ceramic','f2f4f9',.27,.11,coat=.22)
carbon=material('Carbon composite','0b1928',.29,.31)
brass=material('Rose anodized collar','f79292',.245,.84,coat=.23)
steel=material('Machined steel','9fb3cd',.235,.76)
mirror=material('Nickel edge','7490a4',.14,.92)
navy=material('Housing','263e60',.32,.42)
back=material('Rear panel','0b182c',.44,.14)
trim=material('Edge seals','142640',.43,.14)
seat=material('Instrument pad','243449',.58)
wall=material('Wall','36435d',.54)
floor=material('Slate floor','1a2f46',.24,coat=.12)
panel=material('Screen glass','081b35',.175,.38,coat=.32)
coral=material('Vermilion phosphor','ff6079',.26,.12,4.3)
rose=material('Blush phosphor','ff658a',.31,.08,6.2)
cyan=material('Turquoise phosphor','44d4ff',.32,.12,6.4)
skyblue=material('Sky phosphor','97cdff',.22,.1,2.6)
bright=material('Softbox','d9efff',.35,0,4.0)
iceglass=material('Opal diffuser','78a6cf',.33,.1,.56)
screen=material('Interface LEDs','bceaff',.36,.12,1.75)
black=material('Absorber','030716',1)
base=1.14

def obj(name,data):
    inst=bpy.data.objects.new(name,data);s.collection.objects.link(inst);return inst

def geo(name,pts,tris,mat,smooth=False):
    m=bpy.data.meshes.new(name)
    m.from_pydata(pts,[],tris);m.update()
    o=obj(name,m)
    o.data.materials.append(mat)
    if smooth:
        m.polygons.foreach_set('use_smooth',[True]*len(tris))
    return o

def fillet(o,radius,it=4):
    if not radius:return o
    mod=o.modifiers.new('Soft corners','BEVEL')
    mod.segments=it
    mod.width=radius
    mod.limit_method='ANGLE'
    mod.harden_normals=True
    norm=o.modifiers.new('Flat faces','WEIGHTED_NORMAL')
    norm.keep_sharp=True
    return o

def rect(name,loc,dim,mat,b=.0):
    x,y,z=(.5*k for k in dim)
    v=[(i*x,j*y,k*z) for i in (-1,1) for j in (-1,1) for k in (-1,1)]
    poly=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    out=geo(name,v,poly,mat)
    out.location=loc
    return fillet(out,b,5 if b>.02 else 3)

def profile(name,rings,mat,lo=0,hi=360,steps=224,smooth=True):
    # Profile knots: x radius, distance down bore, z radius, Lp exponent.
    # Angles run clockwise from 12 o'clock. All parts share one optical axis.
    verts=[];faces=[]
    all_round=(hi-lo)==360
    seg=steps if all_round else max(5,int(steps*(hi-lo)/360))
    n=seg+(0 if all_round else 1)
    for knot in rings:
        x,y=knot[0:2]
        z=knot[2] if len(knot)>2 else x
        e=knot[3] if len(knot)>3 else 2
        for j in range(n):
            t=radians(lo+(hi-lo)*j/seg)
            u,w=sin(t),cos(t)
            d=(abs(u)**e+abs(w)**e)**(1/e)
            verts.append((x*u/d,y,base+z*w/d))
    for row in range(len(rings)-1):
        for j in range(seg):
            i=row*n+j;k=row*n+(j+1)%n
            faces.append((i,k,k+n,i+n))
    return geo(name,verts,faces,mat,smooth)

def rim(name,radius,y,thick,mat,lo=0,hi=360,n=224):
    knots=[(radius-thick*cos(pi*i/6),y-thick*sin(pi*i/6)) for i in range(13)]
    return profile(name,knots,mat,lo,hi,n)
def band(name,rin,rout,y,mat,lo=0,hi=360):
    return profile(name,[(rin,y),(rout,y)],mat,lo,hi)
def curve(name,pts,depth,mat):
    m=bpy.data.curves.new(name,'CURVE');m.dimensions='3D'
    m.resolution_u=16;m.bevel_depth=depth;m.bevel_resolution=3
    l=m.splines.new('POLY');l.points.add(len(pts)-1)
    for pt,co in zip(l.points,pts):pt.co=(*co,1)
    o=obj(name,m);o.data.materials.append(mat)
    return o
def ticks(r1,r2,y,angles,thick,mat):
    v=[];f=[]
    for theta in angles:
        u=sin(radians(theta));w=cos(radians(theta))
        j=len(v)
        for x,side in [(r1,-1),(r1,1),(r2,1),(r2,-1)]:
            v.append((u*x+side*w*thick*.5,y,base+w*x-side*u*thick*.5))
        f.append((j,j+1,j+2,j+3))
    return geo('Calibration',v,f,mat)
def aimed(o,pos,target,roll=0):
    o.location=pos
    o.rotation_mode='QUATERNION'
    q=(Vector(target)-Vector(pos)).to_track_quat('-Z','Y')
    o.rotation_quaternion=q@Quaternion((0,0,1),roll)
    return o
def lamp(name,loc,target,power,rgb,dim):
    d=bpy.data.lights.new(name,'AREA')
    d.color=linear(rgb);d.energy=power
    d.shape='RECTANGLE';d.size,d.size_y=dim
    return aimed(obj(name,d),loc,target)


# Separated assemblies with continuous curved profiles so reflections stay smooth in close-up.
profile('Rear enclosure',[(.399,2.15),(.6,2.19),(.95,2.174,.9,2.7),(1.054,2.12,.95,3.2),(1.154,1.98,1.01,3.8),(1.18,1.75,1.03,4.0),(1.18,.38,1.03,4.0),(1.16,.24,1.01,4)],navy)
profile('Joint',[(1.15,.21,1.0,4),(1.165,.23,1.01,4),(1.17,.3,1.015,4)],carbon)
profile('Main shroud',[(.595,-.105),(.619,-.12),(.636,-.127),(.676,-.131,.676,2.16),(.69,-.131,.69,2.23),(.79,-.121,.774,2.65),(.945,-.097,.85,3.24),(1.054,-.059,.925,3.77),(1.109,-.004,.961,4.0),(1.154,.063,.99,4.12),(1.17,.129,1.009,4.18),(1.17,.189,1.015,4.19),(1.159,.223,1.01,4.18),(1.15,.239,1.,4.18)],bone)
profile('Upper stripe',[(1.176,.33,1.026,4),(1.177,.344,1.028,4)],skyblue)
profile('Optical surround',[(.5,-.097),(.536,-.119),(.597,-.123),(.613,-.117),(.618,-.112)],carbon)
profile('Corona',[(.513,-.112),(.523,-.126),(.536,-.131),(.570,-.131),(.585,-.129),(.6,-.122)],navy)
band('Calibration band',.534,.588,-.1317,trim)
for outer in (-1,1):
    center=90*outer
    off=center-56
    ticks(.555,.568,-.132,(off+1.4*i for i in range(81) if i%5),.00165,steel)
    ticks(.549,.571,-.132,(off+1.4*i for i in range(0,81,5)),.0026,screen)
    band('Rose side partitions',.57,.577,-.132,coral,center-5,center+5)
rim('Shell edge',.604,-.120,.0045,mirror)
rim('Bore light recess',.519,-.12,.0102,black)
rim('Band',.52,-.128,.0071,cyan,-111,111)
rim('Band',.52,-.128,.0071,coral,115,245)
rim('Thin accent',.592,-.126,.00155,brass)
rim('Precise edge',.536,-.132,.0014,mirror)
rim('Inner collar',.441,-.052,.0085,steel)
profile('Waterfall edge',[(.401,.086),(.402,.065),(.406,.036),(.415,.001),(.429,-.034),(.445,-.062),(.468,-.089),(.489,-.105),(.508,-.114),(.514,-.114)],frost)
for ang in (-63,0,63):
    ticks(.463,.491,-.105,[ang],.006,cyan if ang else rose)
for n,ang in enumerate([145,208,325,35]):
    band('Status LED inset',.542,.573,-.133,carbon,ang-9,ang+9)
    for i in range(5):
        band('Bars',.553,.562,-.134,rose if i+n<4 else steel,ang-7+i*3,ang-4.7+i*3)
# Discrete pixel motif on top, no text or IDs.
mark=[
'    222 222    ',
'  22222 22222  ',
' 223332 222332 ',
' 232222 222222 ',
'2222222 2222222',
'222 22222 22222',
'22 2222 2222222',
'2222222 2222 22',
' 222 22 222222 ',
'  22222 22222  ',
'    222 222    ']
for z,row in enumerate(mark):
    for x,pixel in enumerate(row):
        if pixel!=' ':
            rect('Pixel',((x-7)*.0075,-.134,base+.734+(5-z)*.0075),(.0071,.005,.0071),rose if pixel=='3' else brass,.0007)
# Paired machine controls with molded side grips and flush inset indicators.
for d in (-1,1):
    cx=.836*d
    rect('Controller gasket',(cx,-.122,base+.049),(.301,.064,.162),steel,.03)
    rect('Control mount',(cx,-.135,base+.049),(.295,.073,.154),carbon,.033)
    rect('Glass instrument',(cx,-.17,base+.049),(.26,.006,.125),panel,.003)
    x=cx-.060*d
    for size,led in ((.0395,cyan),(.022,iceglass)):
        pts=[(x+size*cos(pi*k/48),-.174,base+.049+size*sin(pi*k/48)) for k in range(6,91)]
        curve('Indicator',pts,.00155 if size>.03 else .0011,led)
    for t in (-1,1):
        rect('Alignment',(x,-.174,base+.049+t*.013),(.0016,.002,.011),screen)
        rect('Alignment',(x+t*.013,-.174,base+.049),(.011,.002,.0016),screen)
    for i in range(11):
        h=.008+.026*(.5+.5*sin(i*1.75))**2
        rect('Display waveform',(cx+(.007+.009*i)*d,-.174,base+.067),(.005,.002,h),skyblue if i%6 else rose)
    for j,col in enumerate([cyan,iceglass,steel]):
        rect('Interface status',(cx+(.016+.037*j)*d,-.174,base+.026),(.029,.002,.005),col,.0007)
    rect('Buttons',(cx,-.103,base-.107),(.226,.046,.053),ice,.022)
    for j in range(5):
        right=(cx+.04*d*(j-2))
        rect('Button',(right,-.13,base-.107),(.031,.012,.028),navy if j!=4 else brass,.006)
        rect('Button glint',(right,-.1364,base-.107),(.009,.0009,.002),screen)
    for h in [-.34,.32]:
        for off in range(9):
            rect('Radial vents',((.783+.011*off)*d,-.12,base+h),(.0055,.008,.029),trim,.0026)
    rect('Upright',(d*.817,.31,.196),(.318,1.13,.40),ice,.072)
    rect('Skirt',(d*.817,.31,.054),(.334,1.16,.08),trim,.028)
    rect('Foot light',(d*.817,-.269,.075),(.212,.004,.004),skyblue)
rect('Scanner base',(0,1,.126),(2.02,1.9,.25),navy,.09)

# Repeating bore sections pass overhead at the scanner rhythm.
for j,(start,end) in enumerate(zip([.076,.435,1.025,1.678],[.398,.988,1.641,2.13])):
    profile('Bore lining',[(.403,end),(.399,end-.009),(.397,end-.017),(.397,start+.012),(.399,start+.003),(.402,start)],inside if j%2==0 else ice)
    for angle in (35,74,109,149,211,251,286,325):
        d=radians(angle)
        curve('Panel seal',[(.3968*sin(d),u,base+.3968*cos(d)) for u in (start+.012,end-.017)],.00095,navy)
    for d in (-1,1):
        ang=d*58
        for add,ra,mat in [(0,.395,navy),(.0008,.394,cyan if j%2==0 else bright)]:
            profile('Tubular light',[(ra,end-.049-add),(ra,start+.049+add)],mat,ang-(1.2 if add else 1.65),ang+(1.2 if add else 1.65))
        profile('Side support',[(.394,end-.04),(.390,end-.08),(.390,start+.065),(.394,start+.026)],ice,90*d-9,90*d+9)
        profile('Side inset',[(.389,end-.08),(.389,start+.07)],steel,90*d-.5,90*d+.5)
    ring=cyan if j==0 else rose if j==1 else skyblue if j==2 else cyan
    profile('Lamp channel',[(.404,end+.041),(.405,end-.003)],carbon)
    rim('Edge reflection',.401,end+.005,.004,mirror)
    rim('Emitter',.4,end+.018,.009,ring)
    rim('Seam',.401,end+.031,.0027,steel)
    for k in range(-6,7):
        ang=radians(k*1.35);x=.3962*sin(ang);z=base+.3962*cos(ang)
        curve('Air slots',[(x,u,z) for u in (end-.127,end-.079)],.0017,trim)
    lamp('Indirect from tube',(0,end-.075,base+.36),(0,end-.06,base-.35),3.2 if j else 5,'99d9ff' if j!=1 else 'ff83a3',(.35,.17))
for side in (-1,1):
    lamp('Reflected emitter',(side*.368,.22,base-.025),(-side*.26,.15,base+.16),4.5,'ff789c' if side<0 else '69ceff',(.22,.24))
    lamp('Raking',(side*.32,1.12,base-.021),(-side*.26,1.16,base+.15),4.7,'ff73ac' if side<0 else '70b2ff',(.15,.14))

# Table and rails, a bedside view with no person modeled.
rect('Plinth',(0,-.91,.41),(.50,4.12,.815),ice,.058)
rect('Outer table',(0,-.22,.813),(.578,4.8,.082),bone,.034)
rect('Mat',(0,-.20,.865),(.48,4.87,.052),seat,.025)
for side in (-1,1):
    rect('Table rail',(side*.259,-.355,.861),(.034,4.89,.032),mirror,.009)
    rect('Rail cap',(side*.269,-.355,.874),(.012,4.9,.013),skyblue,.005)
    rect('Folded seam',(side*.220,-.20,.890),(.0027,4.84,.003),ice,.0012)
    for i in range(46):
        rect('Index stripe',(side*.257,-2.30+.099*i,.8775),(.021,.0017,.001),navy)


    rect('Stitched welt',(side*.196,-.198,.8905),(.0023,4.83,.0026),navy,.001)
    for i in range(14):
        rect('Pad marks',(side*.205,-2.1+.307*i,.8914),(.011,.002,.0006),steel)
    rect('Head guide',(side*.144,-.185,.8903),(.006,4.77,.002),navy,.0006)
# The room is a quiet frame of reference for the accelerating camera.
rect('Floor',(0,.28,-.042),(8,12,.079),floor)
rect('Ceiling',(0,0,2.811),(8,12,.10),wall)
for side in (-1,1):
    rect('Side panels',(side*2.8,0,1.4),(.12,12,2.8),wall)
    for k in range(11):
        rect('Wall detail',(side*2.736,1.53+.065*k,1.36),(.024,.025,2.6),trim,.008)
    for k in range(5):
        x=side*(.54+.54*k)
        rect('Cabinet face',(x,2.824,1.35),(.533,.094,2.68),wall,.032)
        rect('Transom',(x,2.756,2.29),(.488,.08,.22),navy,.016)
        rect('Downlight',(x,2.73,2.165),(.464,.026,.012),iceglass,.003)
    for k in range(2):
        x=side*(1.66+k*.049)
        rect('Reflector',(x,2.75,1.34),(.017,.038,2.62),cyan if k==0 else iceglass,.007)
    for y in (-2.2,-.8,.65,1.96):
        rect('Lightwell',(side*1.947,y,2.747),(1.4,1.29,.045),navy,.021)
        rect('Frosted diffuser',(side*1.947,y,2.73),(1.18,1.18,.03),bright,.012)
    rect('Wall rail',(side*2.73,0,1.04),(.06,12,.075),ice,.02)
    rect('Cable channel',(side*2.73,0,.15),(.06,12,.29),navy,.022)
    rect('Low light',(side*2.71,.1,.29),(.045,12,.012),iceglass,.002)
    lamp('Side soft light',(side*2.51,-.11,1.9),(0,0,1.3),115,'347ee3' if side>0 else 'fd799c',(.45,1.72))
    lamp('Upper soft light',(side*1.7,1.24,2.685),(0,2.8,.22),62,'80b1ed',(.93,1.6))
    # Light reflected from the open gantry face.
    lamp('Rim',(.48*side,-.22,1.37),(.39*side,-.01,1.28),2.3,'5fe8ff',(.18,.24))
lamp('Large portrait light',(-1.13,-1.16,2.54),(.12,.0,1),96,'dbeeff',(1.8,.64))
lamp('Edge fill',(1.50,-.92,1.68),(-.15,0,1),68,'80b9ff',(.49,1.55))
lamp('Pad glow',(-.75,-1.0,.49),(-.36,.06,.69),23,'ff507c',(1.6,.22))
lamp('Reflected fill',(-.37,-3.85,1.52),(0,.1,.9),56,'667fbf',(3.5,1.0))
rect('Back',(0,2.94,1.4),(6,.05,3.2),back)
# The physical end of the tunnel falls away into a dark stage.
rect('Dark field',(0,2.64,base),(1.48,.024,1.62),black,.01)
for j,rad in enumerate((.334,.351,.357)):
    rim('End ring',rad,2.618,.0026 if j==0 else .001,cyan if j==0 else iceglass,10+12*j,170-12*j)
    rim('End ring',rad,2.618,.0026 if j==0 else .001,rose if j==0 else iceglass,190+12*j,350-12*j)
ticks(.313,.322,2.606,range(0,360,5),.001,iceglass)
# Dolly. A cubic speed curve approaches the bore, then coasts into a centered view.
def smooth(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)
def location(f):
    t=f/39
    y=(-2.16+.61*t+1.65*t*t-.10*t*t*t) if f<=39 else 3.61*(t-1)-.18*(t-1)**2
    u=smooth(f/48)
    x=(-.052+.012*sin(f*pi/24))*(1-u)
    z=base-.097+.074*smooth(f/43)+.023*smooth((f-38)/22)
    return (x,y,z)
def motion(f):
    x,y,z=location(f)
    pitch=.021*(1-smooth(f/58))+.01*exp(-((f-26)/12)**2)
    roll=radians(-2.45*(1-smooth(f/42))+1.25*sin(pi*f/28)*sin(pi*f/72)+7.6*smooth((f-34)/30))
    yaw=.031*(1-smooth(f/47))
    aimed(camera,(x,y,z),(x+yaw,y+1,z+pitch),roll)
    camera.keyframe_insert('location',frame=f)
    camera.keyframe_insert('rotation_quaternion',frame=f)
    camera.data.lens=19.9-1.8*smooth(f/61)
    camera.data.keyframe_insert('lens',frame=f)
camera=obj('Eye',bpy.data.cameras.new('Eye'))
s.camera=camera
camera.data.sensor_fit='HORIZONTAL'
camera.data.sensor_width=36
camera.data.clip_start=.008
camera.data.clip_end=17
for f in range(-2,79):motion(f)
s.frame_set(0)
print('Model',len(s.objects),'objects',flush=True)
if a.save:
    bpy.ops.wm.save_as_mainfile(filepath=str((a.output/'gantry.blend').resolve()),compress=True)
frames=[]
for span in a.frames.split(','):
    if ':' in span:
        t=span.split(':');frames.extend(range(int(t[0]),int(t[1]),int(t[2]) if len(t)>2 else 1))
    else:frames.append(int(span))
for f in frames:
    s.frame_set(f)
    path=(a.output/f'dolly-{f:03d}.png').resolve()
    if path.exists():continue
    r.filepath=str(path)
    result=bpy.ops.render.render(write_still=True)
    print('Shot',f,path.name,result,flush=True)
