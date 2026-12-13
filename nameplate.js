// The preview and download use the same raised lettering. Only geometric
// coordinates escape this module. The user's string stays in the text field.
import {scaledSTL, stlCount} from './print-planner.js?v=3';

export const LIMIT = 20;
export const RELIEF = 1; // mm, measured perpendicular to the panel

// The reading direction at the front of this model is -X. The two axes in
// the tilted face and its normal form an orthonormal right-handed frame.
const frame = (u,v,h=0) => [-u, 62 - .8*v + .6*h, 16 + .6*v + .8*h];
const corners = [[-52,-10],[52,-10],[52,10],[-52,10]].map(([u,v]) => frame(u,v));

export function lettering(font, input) {
  const chars = Array.from(input.normalize('NFC').trim());
  if (!chars.length) return null;
  if (chars.length > LIMIT) throw new RangeError('Use up to 20 characters.');
  const tiles = chars.map(ch => {
    if (!Object.hasOwn(font.glyphs,ch)) {
      throw new RangeError('Use Latin letters, digits, spaces or simple punctuation. Emoji are unavailable.');
    }
    return font.glyphs[ch];
  });

  const units = tiles.reduce((sum, [w]) => sum+w, 0);
  const em = Math.min(12.7, 99000/units);
  const step = em/1000;
  const width = units*step;
  const ink = tiles.filter(t => t[1] !== t[2]);
  const low = Math.min(...ink.map(t => t[1]));
  const high = Math.max(...ink.map(t => t[2]));
  const base = Math.max(-9.5, Math.min(9.5-font.height*step, -(low+high)*step/2));
  const vertices = corners.flat(), ground = [], relief = [];
  const vertex = (x,y,z) => {
    const index = vertices.length/3;
    vertices.push(...frame((x-units/2)*step, base+y*step, z*RELIEF));
    return index;
  };
  let start = 0;
  const bottom = [vertex(0,0,0)], top = [vertex(0,font.height,0)];
  for (const [w,,,points,faces] of tiles) {
    const first = vertices.length/3;
    for (let i=0; i<points.length; i+=3) {
      vertex(start+points[i],points[i+1],points[i+2]);
    }
    for (let i=0; i<faces.length; i+=3) {
      const x=faces[i], y=faces[i+1], z=faces[i+2];
      const dest = points[3*x+2] || points[3*y+2] || points[3*z+2] ? relief : ground;
      dest.push(first+x,first+y,first+z);
    }
    start += w;
    bottom.push(vertex(start,0,0));
    top.push(vertex(start,font.height,0));
  }

  // Stitch the exterior of the tile strip to the four original corners.
  // Each shared edge occurs twice in opposite directions, even for spaces.
  const n = tiles.length;
  ground.push(0,1,bottom[n], 2,3,top[0], 3,0,bottom[0], 3,bottom[0],top[0],
              1,2,top[n], 1,top[n],bottom[n]);
  for (let i=0; i<n; i++) {
    ground.push(0,bottom[i+1],bottom[i], 2,top[i],top[i+1]);
  }
  return {
    vertices:new Float32Array(vertices), indices:new Uint32Array(ground.concat(relief)),
    raised:relief.length/3, width, capHeight:.70*em, em
  };
}

// Find the two facets by their coordinates, so a re-ordered original STL
// cannot accidentally put a hole somewhere else on the base.
const panels = new WeakMap();
function openPanel(blank) {
  if (panels.has(blank)) return panels.get(blank);
  const count = stlCount(blank);
  const src = new DataView(blank);
  const result = new Uint8Array(blank.byteLength-100);
  let end = 84;
  const seen = new Set();
  for (let i=0; i<count; i++) {
    const pos = 84+50*i;
    let hit = true;
    for (let j=0; j<3; j++) {
      const at = pos+12+12*j;
      const x = src.getFloat32(at,true);
      if (Math.abs(x)!==52) { hit=false; break; }
      const y = src.getFloat32(at+4,true), z = src.getFloat32(at+8,true);
      const index = corners.findIndex(p => p[0]===x && p[1]===y && p[2]===z);
      if (index<0) { hit=false; break; }
      seen.add(index);
    }
    if (!hit) {
      if (end+50>result.length) throw new Error('Check the nameplate geometry');
      result.set(new Uint8Array(blank,pos,50),end);
      end += 50;
    }
  }
  if (seen.size!==4 || end!==result.length) throw new Error('Check the nameplate geometry');
  panels.set(blank,result);
  return result;
}

export function engrave(blank, plate) {
  if (!plate) return blank;
  const body = openPanel(blank);
  const patch = new Uint8Array(scaledSTL([plate],100),84);
  const bytes = new Uint8Array(body.length+patch.length);
  bytes.set(body);
  bytes.set(patch,body.length);
  new DataView(bytes.buffer).setUint32(80,(bytes.length-84)/50,true);
  return bytes.buffer;
}
