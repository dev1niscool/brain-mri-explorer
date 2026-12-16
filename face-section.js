// Public display NIfTI voxel centers ↔ viewer-relative RAS millimeters.
// No browser globals or network calls. Use unmasked readSource/nativeScan data.
// Begin registered grids
const grids = {
  t1: {
    dims: [512,512,29],
    order: [0,1,2],
    thickness: 5.0,
    ijkFromRAS: [[2.133105817918,0.0,0.0,255.4726981501608],[-0.0,2.1331057687644,0.0,229.8754230265556],[-0.0,-0.0,0.1538441782561,14.2690411125877]],
    rasFromIJK: [[0.4687999965121,-0.0,-0.0,-119.7656000017439],[0.0,0.4688000073148,-0.0,-107.7655999963426],[0.0,0.0,6.5000834697507,-92.7499582651247]],
  },
  sag: {
    dims: [26,512,512],
    order: [1,2,0],
    thickness: 5.0,
    ijkFromRAS: [[0.1538443108969,0.0002160418976,-0.0005445848596,11.9900096366952],[-0.0028196379479,2.1325617332034,0.0481342577831,251.1050481212594],[0.007656212468,-0.0480521688856,2.1325500636448,248.921932072801]],
    rasFromIJK: [[6.4999831849119,-0.0006207718244,0.0016738987198,-78.1956521900332],[0.0091162539293,0.4686803659249,-0.0105763598998,-115.1646218709624],[-0.0231306159559,0.0105628755178,0.4686778445592,-119.0392496443797]],
  },
  cor: {
    dims: [512,34,512],
    order: [0,2,1],
    thickness: 5.0,
    ijkFromRAS: [[2.1314981323015,0.0564368087467,0.0606465741271,251.3936102534105],[-0.0041790467924,0.1537378532506,0.0039802427313,14.8926771316756],[-0.0590932785261,-0.0567057965519,2.1315295794453,269.164024039502]],
    rasFromIJK: [[0.4684466702526,-0.1767600512311,-0.0129982422342,-111.6334100880206],[0.0123889952478,6.4954271771996,-0.0124815189917,-96.4892381471848],[0.0133165299124,0.1678996362702,0.4684542623305,-131.9391999315588]],
  },
  flair: {
    dims: [512,512,29],
    order: [0,1,2],
    thickness: 5.0,
    ijkFromRAS: [[2.1331008552266,-0.0022707723717,-0.0040019320543,255.7168408622951],[0.0022857740849,2.1330895326496,0.0080026041749,230.0141975061636],[0.0002880113338,-0.0005774729764,0.1538428248497,14.3025126364285]],
    rasFromIJK: [[0.4687989058444,0.0005023524494,0.0121687913775,-120.169367690182],[-0.0004990554482,0.4687964390479,-0.0243988598752,-107.3532548370484],[-0.0008795183611,0.0017587599034,6.5000262868607,-93.1463401959316]],
  },
};
grids.t2 = grids.t1;
// End registered grids

function evalRow(a, x, y, z) {
  return a[0]*x + a[1]*y + a[2]*z + a[3];
}

function gridFor(key) {
  if (!Object.hasOwn(grids,key)) throw RangeError('Unknown registered series');
  return grids[key];
}

// A point lookup retains the continuous slice coordinate k. Integer index is the
// nearest slice in the stack and slice is its one-based label. A point may fall
// between 5 mm slabs or beyond the series. Check sampled before drawing a pin.
export function locate(key, ras, layout='skull') {
  const g = gridFor(key);
  const axis = g.order[2];
  const k = evalRow(g.ijkFromRAS[axis], ...ras);
  const index = Math.max(0, Math.min(g.dims[axis]-1, Math.round(k)));
  const f = frame(key,index,layout);
  const [u,v] = f.pixel(ras);
  const distanceMm = (k-index)*f.stepMm;
  const inFrame = u>=-.5 && u<f.width-.5 && v>=-.5 && v<f.height-.5;
  const inSlab = Math.abs(distanceMm) <= f.thickness/2 + 1e-8;
  return {key,k,index,slice:index+1,u,v,x:u+.5,y:v+.5,distanceMm,inFrame,inSlab,sampled:inFrame && inSlab};
}

// Zero-based native index. Skull matches the skull crown and scan inspector.
// Native matches native-slices.js. Both show anterior left in sagittal views.
// Pixel centers are integers here. Canvas edges are in [0,width] × [0,height].
export function frame(key, index, layout='skull') {
  const g = gridFor(key);
  const {dims,order:[i,j,k],ijkFromRAS:M,rasFromIJK:B,thickness} = g;
  const width = dims[i], height = dims[j], count = dims[k];
  if (!Number.isInteger(index) || index<0 || index>=count) throw RangeError('Invalid slice index');
  if (!['skull','native'].includes(layout)) throw RangeError('Invalid orientation');
  const flip = layout==='native' || key==='sag';
  const labels = {left:key==='sag'?'A':flip?'R':'L', right:key==='sag'?'P':flip?'L':'R',
                  top:k===2?'A':'S', bottom:k===2?'P':'I'};
  const reversed = (r,size)=>[-r[0],-r[1],-r[2],size-1-r[3]];
  const rows = [flip?reversed(M[i],width):M[i].slice(), reversed(M[j],height), M[k].slice()];
  const stepMm = 1/Math.hypot(...M[k].slice(0,3));
  const pixelMm = [i,j].map(a=>Math.hypot(B[0][a],B[1][a],B[2][a]));
  const pixel = ([x,y,z])=>rows.map(r=>evalRow(r,x,y,z));
  const ras = (u,v,n=index)=>{
    const p=[];
    p[i]=flip?width-1-u:u;
    p[j]=height-1-v;
    p[k]=n;
    return B.map(r=>evalRow(r,...p));
  };
  // Accept a right-handed RAS anchor, returning Canvas coordinates and the
  // signed depth from this slice. left,top,w,h describe the entire image rect.
  function canvas(r, left=0, top=0, w=width, h=height) {
    const [u,v,n] = pixel(r);
    return [left+(u+.5)*w/width, top+(v+.5)*h/height, (n-index)*stepMm];
  }
  // Corner and increments in X-fastest storage. No intensity resampling.
  const stride=[1,dims[0],dims[0]*dims[1]];
  const start=index*stride[k]+(height-1)*stride[j]+(flip?width-1:0)*stride[i];
  return {key,index,slice:index+1,layout,count,width,height,dims:dims.slice(),rows,labels,
          thickness,stepMm,pixelMm,pixel,ras,canvas,start,du:flip?-stride[i]:stride[i],dv:-stride[j]};
}

// source = unmasked result of readSource or nativeScan. Pass [0,255] as the
// third argument to copy unwindowed native bytes in screen order.
export function slicePixels(f, source, window=source.window ?? [0,255]) {
  const {data,dims} = source;
  const {width,height,count,start,du,dv} = f;
  if (!data || data.length!==width*height*count || dims?.join(',')!==f.dims.join(','))
    throw RangeError('Series dimensions do not match frame');
  const [lo,hi] = window;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi<=lo) throw RangeError('Invalid window');
  const pixels = new Uint8Array(width*height), lut = new Uint8Array(256);
  for(let n=0;n<256;n++) lut[n]=Math.min(255,Math.max(0,Math.round((n-lo)*255/(hi-lo))));
  for(let v=0,out=0;v<height;v++) {
    for(let u=0,p=start+v*dv;u<width;u++,p+=du) pixels[out++]=lut[data[p]];
  }
  return pixels;
}

// The lossless viewer stores its globe and lens in a neutral +Y gaze.
// Restore only those two kinds of packed meshes. Raw RAS inputs bypass this.
export function scanVertices(mesh) {
  const {vertices,id,center,axis,type}=mesh;
  if(type!=='orbit' || !center || !axis || !/_(globe|lens)$/.test(id)) return vertices;
  const [cx,cy,cz]=center;
  const len=Math.hypot(...axis);
  const [a,b,c]=axis.map(q=>q/len);
  const l=Math.hypot(a,b);
  if(!(l>1e-10)) throw Error('Invalid ocular axis');
  // Columns of the scan basis are normalize(Y cross S), Y, and X cross Y.
  const out=new Float64Array(vertices.length);
  for(let i=0;i<vertices.length;i+=3) {
    const x=vertices[i]-cx,y=vertices[i+1]-cy,z=vertices[i+2]-cz;
    out[i]   = cx + x*b/l + y*a - z*a*c/l;
    out[i+1] = cy - x*a/l + y*b - z*b*c/l;
    out[i+2] = cz         + y*c + z*l;
  }
  return out;
}

// Exact triangle intersection with the center plane. Pass an unpacked layer
// object, or {vertices,indices} with flat xyz positions in viewer RAS. Return
// connected paths of Canvas-space edge coordinates, with no repeated endpoint.
export function meshSection(f, mesh, {restoreGaze=true}={}) {
  const v=restoreGaze ? scanVertices(mesh) : mesh.vertices;
  const ix=mesh.indices ?? mesh.faces;
  if(!v || !ix || v.length%3 || ix.length%3 || !Number.isFinite(v[0]))
    throw TypeError('Expected flat vertex and triangle arrays');
  const nv=v.length/3, [U,V,K]=f.rows;
  const h=new Float64Array(nv);
  let min=Infinity,max=-Infinity;
  for(let a=0,j=0;a<nv;a++,j+=3) {
    const d=evalRow(K,v[j],v[j+1],v[j+2])-f.index;
    h[a]=Math.abs(d)<1e-9?0:d;
    min=Math.min(min,h[a]); max=Math.max(max,h[a]);
  }
  if(min>0 || max<0) return [];
  const nodes=new Map(), onPlane=new Map();
  // Shared indexed edges produce one point even for reversed face winding.
  function point(a,b=a) {
    if(h[a]===0) b=a;
    else if(h[b]===0) a=b;
    else if(a>b) [a,b]=[b,a];
    const id=a*nv+b;
    let p=nodes.get(id);
    if(!p) {
      const t=a===b ? 0 : h[a]/(h[a]-h[b]);
      const i=3*a,j=3*b;
      const x=v[i]+t*(v[j]-v[i]),y=v[i+1]+t*(v[j+1]-v[i+1]),z=v[i+2]+t*(v[j+2]-v[i+2]);
      p={x:evalRow(U,x,y,z)+.5, y:evalRow(V,x,y,z)+.5, links:new Set()};
      nodes.set(id,p);
    }
    return p;
  }
  function add(a,b) {
    if(a===b) return;
    a.links.add(b); b.links.add(a);
  }
  // A triangle with an on-plane edge may border a coincident face. Keep only
  // the boundary of such a face or a true crossing. Ignore tangential points.
  function edge(a,b,side) {
    const id=Math.min(a,b)*nv+Math.max(a,b);
    let e=onPlane.get(id);
    if(!e) { e={a,b,flat:0,pos:0,neg:0}; onPlane.set(id,e); }
    if(side===0) e.flat++;
    else if(side>0) e.pos++;
    else e.neg++;
  }
  for(let j=0;j<ix.length;j+=3) {
    const a=ix[j],b=ix[j+1],c=ix[j+2], A=h[a],B=h[b],C=h[c];
    if((A>0 && B>0 && C>0) || (A<0 && B<0 && C<0)) continue;
    if(A===0 && B===0 && C===0) { edge(a,b,0); edge(b,c,0); edge(c,a,0); }
    else if(A===0 && B===0) edge(a,b,C);
    else if(B===0 && C===0) edge(b,c,A);
    else if(C===0 && A===0) edge(c,a,B);
    else if((A>0)!==(B>0)) add(point(a,b),(B>0)!==(C>0) ? point(b,c) : point(c,a));
    else if((B>0)!==(C>0)) add(point(b,c),point(c,a));
  }
  for(const {a,b,flat,pos,neg} of onPlane.values()) {
    if(flat===1 || (flat===0 && ((pos && neg) || pos+neg===1))) add(point(a),point(b));
  }
  const paths=[];
  function walk(start) {
    const xy=[];
    let p=start;
    do {
      xy.push(p.x,p.y);
      const q=p.links.values().next().value;
      if(!q) break;
      p.links.delete(q); q.links.delete(p);
      p=q;
    } while(p!==start);
    if(xy.length>=4) paths.push({xy,closed:p===start});
  }
  for(const p of nodes.values()) if(p.links.size===1) walk(p);
  for(const p of nodes.values()) while(p.links.size) walk(p);
  return paths;
}

// Pass a CanvasRenderingContext2D (after beginPath) or a Path2D. Use the exact
// same transform as drawImage. All closed rings can be filled with 'evenodd'.
export function appendSection(ctx, paths) {
  for(const {xy,closed} of paths) {
    ctx.moveTo(xy[0],xy[1]);
    for(let j=2;j<xy.length;j+=2) ctx.lineTo(xy[j],xy[j+1]);
    if(closed) ctx.closePath();
  }
}
