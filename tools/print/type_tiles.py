"""Pre-triangulate printable characters from the locally licensed site face.

Each tile is an open relief with a rectangular rim. All letters, counters
and spaces share the exact four boundary corners of their neighbours.
Coordinates are integer font units and a 0/1 relief flag.
"""
from argparse import ArgumentParser
from pathlib import Path
import json
import math

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
import numpy as np
import shapely as sh
from shapely.affinity import translate

BOTTOM = -355
HEIGHT = 1450


class Outlines(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.paths = []

    def _moveTo(self, p):
        self.paths.append([p])

    def _lineTo(self, p):
        self.paths[-1].append(p)

    def _qCurveToOne(self, control, dest):
        a,b,c = np.array([self.paths[-1][-1], control, dest])
        count = max(2,math.ceil(math.sqrt(np.linalg.norm(a-2*b+c)/4.5)))
        for t in np.arange(1,count+1)/count:
            self._lineTo(a*(1-t)**2+2*t*(1-t)*b+t*t*c)

    def _closePath(self):
        pass

    def shape(self):
        parts = []
        for path in self.paths:
            g = sh.Polygon(np.round(path))
            if not g.is_valid:
                g = g.buffer(0)
            if not g.is_empty:
                parts.append(g)
        # TrueType composite accents may overlap the base glyph.
        stack = sh.Polygon()
        for shape in sorted(parts,key=lambda p:-p.area):
            if stack.covers(shape):
                stack = stack-shape
            else:
                stack = stack | shape
        return sh.set_precision(stack,1).simplify(1.15)


def tile(glyphs, key):
    pen = Outlines(glyphs)
    glyphs[key].draw(pen)
    ink = pen.shape()
    width = round(glyphs[key].width)
    if ink.is_empty:
        low = high = -BOTTOM
    else:
        x0,y0,x1,y1 = ink.bounds
        dx = max(0,round(36-x0))
        width = max(int(width+dx),round(x1+dx+36))
        ink = sh.orient_polygons(translate(ink,xoff=dx,yoff=-BOTTOM))
        low,high = round(y0-BOTTOM),round(y1-BOTTOM)
        if not 0<low<=high<HEIGHT:
            raise ValueError((key,low,high))
    rect = sh.box(0,0,width,HEIGHT)
    point_ids = {}
    faces = []

    def point(xy, z):
        return point_ids.setdefault((round(xy[0]),round(xy[1]),z),len(point_ids))

    def fill(shape, z):
        for tri in sh.get_parts(sh.constrained_delaunay_triangles(shape)):
            ring = tri.exterior
            pts = list(ring.coords)[:3]
            if not ring.is_ccw:
                pts.reverse()
            faces.extend(point(p,z) for p in pts)

    fill(rect-ink,0)
    fill(ink,1)
    for part in sh.get_parts(ink):
        for ring in (part.exterior,*part.interiors):
            for a,b in zip(ring.coords,ring.coords[1:]):
                i,j,k,l = point(a,0),point(b,0),point(b,1),point(a,1)
                faces.extend([i,j,k,i,k,l])
    return [width,low,high,[x for v in point_ids for x in v],faces]


def build(font_path, output):
    source = TTFont(font_path)
    font = instantiateVariableFont(source,{'wght':700})
    assert font['head'].unitsPerEm==1000
    glyphs = font.getGlyphSet()
    abc = {}
    for code, key in font.getBestCmap().items():
        char = chr(code)
        if 32<=code<=126 or (161<=code<600 and char.isalpha()) or char in '×÷–—‘’“”•…←↑→↓↔↕∞°±©®µ':
            abc[char] = tile(glyphs,key)
    data = {'height':HEIGHT, 'baseline':-BOTTOM, 'glyphs':abc}
    output.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')


if __name__=='__main__':
    p=ArgumentParser(description=__doc__)
    p.add_argument('font',type=Path)
    p.add_argument('output',type=Path)
    args=p.parse_args()
    build(args.font,args.output)
