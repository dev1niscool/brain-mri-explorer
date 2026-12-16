// The atlas and the axial display images share one right / anterior / superior
// coordinate system. Positions here are in mm. The image corners are voxel edges.
export const side = 240.0256;
export const origin = [-120, -108];
const size = 512;
const axialSpacing = 6.50008347;
const step = side / size;
const binWidth = 4;

export const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
export const wrap = angle => ((angle + 180) % 360 + 360) % 360 - 180;

// Index the triangles once, then intersect only one band when the plane moves.
// Keeping the full even/odd profile leaves the inside of the skull empty.
export class AxialSections {
  constructor({vertices, indices}) {
    this.vertices = vertices;
    this.rows = Array.from({length:size}, () => []);
    this.mask = new Uint8Array(size * size);
    this.bands = new Map();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]*3, b = indices[i+1]*3, c = indices[i+2]*3;
      const x = vertices[a+2], y = vertices[b+2], z = vertices[c+2];
      const start = Math.floor(Math.min(x,y,z) / binWidth);
      const end = Math.ceil(Math.max(x,y,z) / binWidth);
      for (let j = start; j < end; j++) {
        if (!this.bands.has(j)) this.bands.set(j, []);
        this.bands.get(j).push(a,b,c);
      }
    }
  }

  // Return a reusable 8-bit texture at native pixel centers, x varying fastest.
  at(z) {
    const {vertices:v, rows, mask} = this;
    if (z === this.lastZ) return mask;
    this.lastZ = z;
    mask.fill(0);
    const band = this.bands.get(Math.floor(z / binWidth));
    if (!band) return mask;
    for (let i = 0; i < band.length; i += 3) {
      let a = band[i], b = band[i+1], c = band[i+2];
      const A = v[a+2] <= z, B = v[b+2] <= z, C = v[c+2] <= z;
      if (A === B && B === C) continue;
      // Start at the vertex on its own side of the plane.
      if (A === B) { const t = a; a = c; c = t; }
      else if (A === C) { const t = a; a = b; b = t; }
      const f = (z - v[a+2]) / (v[b+2] - v[a+2]);
      const g = (z - v[a+2]) / (v[c+2] - v[a+2]);
      const y0 = (v[a+1] + f*(v[b+1]-v[a+1]) - origin[1]) / step - .5;
      const y1 = (v[a+1] + g*(v[c+1]-v[a+1]) - origin[1]) / step - .5;
      const first = Math.max(0, Math.ceil(Math.min(y0,y1)));
      const last = Math.min(size, Math.ceil(Math.max(y0,y1)));
      if (first >= last) continue;
      const x0 = (v[a] + f*(v[b]-v[a]) - origin[0]) / step - .5;
      const x1 = (v[a] + g*(v[c]-v[a]) - origin[0]) / step - .5;
      for (let y = first; y < last; y++) rows[y].push(x0 + (x1-x0)*(y-y0)/(y1-y0));
    }
    for (let y = 0; y < size; y++) {
      const xs = rows[y];
      if (!xs.length) continue;
      xs.sort((a,b) => a-b);
      for (let k = 1; k < xs.length; k += 2) {
        const left = Math.max(0, Math.ceil(xs[k-1]));
        const right = Math.min(size, Math.ceil(xs[k]));
        if (left < right) mask.fill(255, y*size+left, y*size+right);
      }
      xs.length = 0;
    }
    return mask;
  }
}

export function windowedSlice({data, window:[low, high]}, index) {
  const pixels = new Uint8Array(size * size);
  for (let i = 0, j = index*pixels.length; i < pixels.length; i++, j++) {
    pixels[i] = clamp(Math.round((data[j]-low)*255/(high-low)), 0, 255);
  }
  return pixels;
}

// A coarse silhouette makes the space around a tilted slice transparent so
// the skull below stays visible. It is based only on display signal, independent
// of the bone estimate. Looking straight down always shows the entire image.
export function footprint(pixels) {
  const n = size/4;
  const first = new Uint16Array(n).fill(n), last = new Uint16Array(n);
  const top = new Uint16Array(n).fill(n), bottom = new Uint16Array(n);
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const j = 4*(x+y*size);
    let total = 0;
    for (let r = j; r < j+4*size; r += size) total += pixels[r]+pixels[r+1]+pixels[r+2]+pixels[r+3];
    if (total < 16*26) continue;
    first[y] = Math.min(first[y],x); last[y] = x;
    top[x] = Math.min(top[x],y); bottom[x] = y;
  }
  const veil = new Uint8Array(n*n);
  for (let y=0; y<n; y++) for (let x=first[y]; x<=last[y]; x++) {
    if (y>=top[x] && y<=bottom[x]) veil[y*n+x] = 255;
  }
  return veil;
}

export function nearestSlice(z) {
  return clamp(Math.round((z+96)/axialSpacing-.5)+1,1,29);
}

const directions = ['Left','Front left','Front','Front right','Right','Back right','Back','Back left'];
export function angleLabel({yaw,pitch}) {
  if (Math.abs(pitch) > 66) return pitch > 0 ? 'Above' : 'Below';
  return directions[(Math.round(wrap(yaw)/45)+8)%8];
}

// Presets are mirrored in tools/skull/portrait.py for the Blender fallback.
export const poses = {
  oblique:[47,10], front:[90,0], left:[0,2], right:[180,2],
  back:[-90,1], crown:[-90,90], base:[90,-90]
};

export const startPose = (mode, detail='full') => mode === 'mri' ? [41,37] : mode === 'reveal' ? [34,27] : mode === 'jaw' ? (detail === 'full' ? [55,5] : [48,18]) : poses.oblique;
export const poseName = s => Object.keys(poses).find(k =>
  Math.abs(wrap(s.yaw-poses[k][0])) < .05 && Math.abs(s.pitch-poses[k][1]) < .05);

// The circular window is defined in screen space. Use the same short-edge
// units on a portrait phone, a wide canvas and a high-DPI framebuffer.
export function lensCircle({x,y,radius},w,h) {
  const k = Math.min(w,h)/100;
  return [w/2+x*k,h/2+y*k,radius*k];
}

export function readState(hash) {
  const q = new URLSearchParams(hash.split('?')[1]);
  const number = (key, fallback, min, max) => {
    const raw = q.get(key), n = Number(raw);
    return raw?.trim() && Number.isFinite(n) ? clamp(n,min,max) : fallback;
  };
  const mode = ['reveal','mri','jaw'].includes(q.get('mode')) ? q.get('mode') : 'bone';
  const detail = mode === 'jaw' && ['lower','map'].includes(q.get('detail')) ? q.get('detail') : 'full';
  const pose = q.get('pose');
  const [yaw,pitch] = Object.hasOwn(poses,pose) ? poses[pose] : startPose(mode,detail);
  return {
    detail, fit:detail === 'lower' && q.get('fit') === 'earlier' ? 'earlier' : 'current',
    crowns:detail !== 'full' && q.get('crowns') === '1',
    view:mode === 'reveal' && ['window','glass'].includes(q.get('view')) ? q.get('view') : 'cut',
    hinge:Math.round(number('hinge',0,0,14)), color:q.get('color') === '1',
    opacity:Math.round(number('opacity',46,0,100)),
    x:Math.round(number('x',0,-42,42)), y:Math.round(number('y',-8,-42,42)),
    radius:Math.round(number('radius',25,10,42)),
    mode, contrast:q.get('contrast') === 't2' ? 't2' : 't1', outline:q.get('outline') !== '0',
    yaw:wrap(number('yaw',yaw,-360,360)), pitch:number('pitch',pitch,-90,90),
    zoom:number('zoom',1,.65,3.5), light:Math.round(number('light',-36,-140,140)),
    slice:Math.round(number('slice',17,1,29)), open:Math.round(number('open',52,0,100))
  };
}

export function linkHash(state) {
  const q = new URLSearchParams();
  const {mode, yaw, pitch, zoom, light, open, slice, contrast, outline} = state;
  if (mode !== 'bone') q.set('mode',mode);
  if (mode === 'jaw') {
    if (state.detail && state.detail !== 'full') {
      q.set('detail',state.detail);
      if (state.detail === 'lower' && state.fit === 'earlier') q.set('fit','earlier');
      if (state.crowns) q.set('crowns','1');
    } else {
      if (state.hinge) q.set('hinge',state.hinge);
      if (state.color) q.set('color','1');
    }
  }
  if (mode === 'reveal' && state.view === 'window') {
    q.set('view','window');
    for (const k of ['x','y','radius']) q.set(k,Math.round(state[k]));
  } else if (mode === 'reveal' && state.view === 'glass') {
    q.set('view','glass');
    q.set('opacity',state.opacity);
  } else if (mode === 'reveal') q.set('open',open);
  if (mode === 'mri') {
    q.set('contrast',contrast);
    q.set('slice',slice);
    if (!outline) q.set('outline','0');
  }
  if (light !== -36) q.set('light',light);
  const k = poseName(state);
  const [a,b] = startPose(mode,state.detail);
  if (k && (yaw !== a || pitch !== b)) q.set('pose',k);
  else if (yaw !== a || pitch !== b) {
    q.set('yaw',+wrap(yaw).toFixed(2));
    q.set('pitch',+pitch.toFixed(2));
  }
  if (zoom !== 1) q.set('zoom',+zoom.toFixed(3));
  return '#skull' + (q.size ? '?' + q : '');
}

export function frameFor({yaw,pitch,zoom,mode,slice,hinge=0,detail='full'}, width, height, target) {
  const top = Math.abs(Math.sin(pitch*Math.PI/180));
  // The full square field of view fades in near the top. Give its corners
  // enough space when turned diagonally.
  const scan = mode === 'mri';
  const oblique = Math.abs(Math.sin(yaw*Math.PI/90));
  const ratio = Math.min(width, height*1.14) / Math.min(width,height);
  const full = clamp((pitch-66)/20,0,1);
  const z = (slice-.5)*axialSpacing-96;
  if (mode === 'jaw' && detail !== 'full') {
    // Fit the lower arch and its tall rami, preserving the mm scale in every view.
    const span = Math.max(151, 133+47*top);
    return {yaw,pitch,zoom,center:[1,46,-92],span:span*ratio,full:0};
  }
  if (mode === 'jaw') {
    return {yaw,pitch,zoom,center:[1,7,-30-hinge*.62],
      span:(259+hinge*1.16+11*top)*ratio,full:0};
  }
  const span = scan ? ((219 + 9*top)*(1-full) + (257 + oblique*102)*full)*ratio : 221 + 22*top;
  const center = scan ? [0,9+3*full, z*(.63+.37*top) - (1-top)*32] : [0,7,-1];
  // Keep a magnified landmark in the field of view. At 1× the camera is
  // unchanged. Its projected distance to center shrinks as 1 / zoom.
  if (target && zoom > 1) {
    for (let i=0; i<3; i++) center[i] += (target[i]-center[i])*(1-1/(zoom*zoom));
  }
  return {yaw,pitch,zoom,center,span,full};
}
