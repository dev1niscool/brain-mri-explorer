// Two views share a registered print frame. A rigid motion opens the
// independent surfaces. Native sagittal slices move with the cut exterior.
import {once,readJSON} from './atlas-scans.js?v=2';
import {gzipBytes} from './volume-data.js?v=exhibit-2';

const modes = ['folds','relief','mri'];
const sides = ['both','left','right'];
export const splitDefaults = {aperture:1,side:'both',splitType:'folds',depth:1};

export function readSplit(state,params,number) {
  const side=params.get('side'), type=params.get('view');
  if (sides.includes(side)) state.side=side;
  if (modes.includes(type)) state.splitType=type;
  state.aperture=number('open',1,0,1);
  state.depth=Math.round(number('depth',1,1,9));
}

export function writeSplit(state,params) {
  params.set('side',state.side);
  params.set('view',state.splitType);
  if (state.splitType==='mri') params.set('depth',state.depth);
  else params.set('open',state.aperture.toFixed(2));
}

// A native pixel center has integer voxel coordinates. The full image spans
// [-.5,511.5] on each in-plane axis. Its orientation is slightly oblique.
export function section(plane,index) {
  const rows=plane.slice(0,3);
  const origin=rows.map(r=>r[3]+r[0]*index-.5*(r[1]+r[2]));
  const u=rows.map(r=>512*r[1]), v=rows.map(r=>512*r[2]);
  const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const length=Math.hypot(...cross);
  // X × Z points toward decreasing Y in a coronal grid. Orient the
  // plane normal in increasing slice order for every native stack.
  const sign=Math.sign(cross.reduce((sum,x,i)=>sum+x*rows[i][0],0));
  const axis=cross.map(x=>sign*x/length);
  const cut=origin.reduce((sum,x,i)=>sum+x*axis[i],0);
  return {origin,u,v,axis,cut};
}

function registeredCuts(name,count,white,planeOrder){
  return once(name+'-cuts',async()=>{
    const [info,texture]=await Promise.all([
      readJSON('atlas/'+name+'.json'),
      gzipBytes(file=>'./public/data/atlas/'+file,name+'.bin.gz',count*512*512*2)
    ]);
    // The two output channels are windowed public display signal and
    // the mask cut by each acquired plane through the same exterior.
    for(let i=0;i<texture.length;i+=2)texture[i]=Math.min(255,Math.round(texture[i]*255/white));
    const ordered=info.plane.map(row=>planeOrder.map(k=>row[k]));
    return {key:name,texture,frames:Array.from({length:count},(_,i)=>section(ordered,i))};
  });
}
export const sagittal=()=>registeredCuts('sagittal',26,89,[0,1,2,3]);
export const coronal=()=>registeredCuts('coronal',34,82,[1,0,2,3]);

const opened=s=>s.splitType==='mri'?1:s.aperture;
const stack=(w,h)=>w<h*1.10;
const lift=(s,tilt)=>(s.splitType==='mri'?84:71)+19*tilt*tilt;

function progress(t,start,end){
  const x=Math.max(0,Math.min(1,(t-start)/(end-start)));
  return x*x*(3-2*x);
}
const rise=t=>progress(t,.065,.65);

export function splitView(s,cam,w,h) {
  if (s.side!=='both') return cam;
  const stacked=stack(w,h), t=opened(s), a=t*Math.PI*.5;
  const tilt=Math.sin(cam.pitch*Math.PI/180);
  const size=lift(s,tilt);
  const extent=stacked?[215,size*4+8]:[378,202];
  const finalSpan=Math.min(w,h*1.14)*Math.max(extent[0]/w,extent[1]/h);
  // Fit the sweep of the corners as both rigid surfaces turn.
  const extra=stacked?19:42;
  const expansion=stacked?Math.max(Math.sin(a),rise(t)):Math.sin(a);
  return {...cam,span:cam.span+(finalSpan-cam.span)*expansion+extra*Math.sin(2*a)};
}

export function splitPieces(s,cam) {
  const paired=s.side==='both',stacked=paired && stack(cam.width,cam.height);
  // Begin along the separating axis. In portrait, lift one side above
  // the other before turning so neither passes through its neighbor.
  const t=paired?opened(s):1;
  const angle=(stacked?progress(t,.49,1):t)*Math.PI*.5;
  const sin=Math.sin(angle),cos=Math.cos(angle);
  const lead=5*progress(t,0,.075)*(1-progress(t,.5,.94));
  // During opening, orbit the entire assembly in the scan frame.
  // At full separation both surfaces can turn in place for comparison.
  const layout=t===1?(stacked?cam.v:cam.u):(stacked?[0,0,1]:[1,0,0]);
  const space=stacked?-lift(s,cam.w[2])*rise(t):92*sin;
  const signs=paired?[-1,1]:[s.side==='right'?1:-1];
  return signs.map(sign=>{
    const shift=[paired?sign*lead:-sign*32*cos,-32*sin,0];
    if (paired) for(let i=0;i<3;i++) {
      shift[i]+=layout[i]*sign*space;
    }
    return {sign,stacked,shift,turn:[cos,sign*sin,0]};
  });
}

export function placePoint({shift,turn:[c,s]},[x,y,z]) {
  return [c*x-s*y+shift[0],s*x+c*y+shift[1],z+shift[2]];
}

export function splitDraw(r,state,data,scan,picking) {
  const showMRI=state.splitType==='mri';
  const relief=state.splitType==='relief';
  for(const piece of splitPieces(state,r.cam)){
    const {sign,turn,shift}=piece, index=sign<0?0:1;
    const options={turn,shift, style:relief?6:0,
      color:index===0?[1,.64,.65]:[.98,.65,.73]};
    if(picking)Object.assign(options,{style:2,color:[(index+1)/255,0,0]});
    if(showMRI){
      const slice=12+sign*state.depth;
      const frame=scan.frames[slice];
      r.surface(data.surface[0],{...options,axis:frame.axis,cut:frame.cut,cutSign:-sign});
      r.plane(scan,slice,0,1,1,{...piece,frame,picking});
    }else r.surface(data.hemispheres[index],options);
  }
}

export function updateSplitLabels(root,state,cam) {
  const box=root.querySelector('.split-labels');
  if (!box) return;
  box.hidden=state.mode!=='split'||state.side!=='both'||opened(state)<.8||Boolean(cam.scan);
  if (box.hidden) return;
  const pieces=splitPieces(state,cam);
  box.classList.toggle('vertical',pieces[0].stacked);
  for (const [i,piece] of pieces.entries()){
    const tag=box.children[i], mri=state.splitType==='mri';
    const z=mri?0:14;
    const center=cam.project(placePoint(piece,[piece.sign*32,0,z]));
    const x=piece.stacked?7:100*center[0]/cam.width;
    const y=piece.stacked?100*center[1]/cam.height:
      Math.min(90,100*(center[1]+cam.size*(mri?86:74))/cam.height);
    tag.style.left=x+'%';
    tag.style.top=y+'%';
    tag.hidden=x<5||x>95||y<4||y>96;
  }
}
