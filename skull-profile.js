import {invertAffine} from './linked-volume.js?v=protected-nifti-1';
import {readJSON} from './atlas-scans.js?v=2';

// Same estimated midline as the upper-head comparison. The coordinate frame
// is fixed before measuring the two sides, never optimized to align their edges.
// See tools/skull/frame.py for the calculation from the public atlas.
export const crownCenter = [1.092338583,-1.368129022,8.009920391];
export const crownAxes = [
  [0.9998107223,0.0179965509,0.007392137],
  [-0.018093911,0.9997475339,0.0133221171],
  [-0.0071505186,-0.0134533482,0.999883932]
];
const elevation = 30;
const stations = {front:45,middle:0,back:-45};

// Re-express the exact displayed vertices in right / anterior / superior axes.
// Width is the distance from the fitted midline to the outermost crossing.
export function profilePlane({vertices:v,indices}, axes=crownAxes) {
  const p = new Float32Array(v.length);
  for (let i=0; i<v.length; i+=3) {
    const x=v[i]-crownCenter[0], y=v[i+1]-crownCenter[1], z=v[i+2]-crownCenter[2];
    for(let k=0;k<3;k++){
      const ax=axes[k];
      p[i+k]=x*ax[0]+y*ax[1]+z*ax[2];
    }
  }
  return {p,indices};
}

// Trace the upper outside contour from the back, with anatomical left on
// the left. Width calculations use exact segments, separately from the SVG.
export function sectionProfile({p,indices}, at) {
  const count=180;
  const rays=new Float64Array(count+1);
  let left=0, right=0;
  for (let t=0; t<indices.length; t+=3) {
    let a=3*indices[t], b=3*indices[t+1], c=3*indices[t+2];
    const A=p[a+1]<=at, B=p[b+1]<=at, C=p[c+1]<=at;
    if(A===B && B===C) continue;
    if(A===B) [a,c]=[c,a];
    else if(A===C) [a,b]=[b,a];
    const f=(at-p[a+1])/(p[b+1]-p[a+1]), g=(at-p[a+1])/(p[c+1]-p[a+1]);
    let z=p[a+2]+f*(p[b+2]-p[a+2]), w=p[a+2]+g*(p[c+2]-p[a+2]);
    if(z<0 && w<0) continue;
    let x=p[a]+f*(p[b]-p[a]), y=p[a]+g*(p[c]-p[a]);
    if ((z<=elevation)!==(w<=elevation)) {
      const hit=x+(y-x)*(elevation-z)/(w-z);
      left=Math.max(left,-hit);
      right=Math.max(right,hit);
    }
    if(z<0) { x-=z*(y-x)/(w-z); z=0; }
    if(w<0) { y-=w*(x-y)/(z-w); w=0; }
    const u=Math.atan2(z,x)*count/Math.PI, v=Math.atan2(w,y)*count/Math.PI;
    const high=Math.floor(Math.max(u,v)+1e-7);
    for(let j=Math.ceil(Math.min(u,v)-1e-7); j<=high; j++){
      const theta=Math.PI*j/count;
      const k=Math.cos(theta)*(w-z)-Math.sin(theta)*(y-x);
      if(Math.abs(k)>1e-10) rays[j]=Math.max(rays[j],(x*w-z*y)/k);
    }
  }
  if(!left || !right || rays.includes(0)) throw new Error('Incomplete crown section');
  const points=Array.from(rays,(r,j)=>[r*Math.cos(Math.PI*j/count),r*Math.sin(Math.PI*j/count)]);
  return {left,right,points};
}

// Keep pixel centers in the registered, acquired plane. The fitted
// midline and the scanned coronal axis are close but they are not equal.
export function coronalSections(mesh,plane) {
  const transform=invertAffine(plane.flat());
  const spacing=[0,1,2].map(i=>Math.hypot(plane[0][i],plane[1][i],plane[2][i]));
  const origin=[0,1,2].map(i=>crownCenter.reduce((v,x,j)=>v+transform[4*i+j]*x,transform[4*i+3]));
  const axes=spacing.map((s,i)=>transform.slice(i*4,i*4+3).map(x=>x*s));
  if (axes[0][0]<.98 || axes[1][1]<.98 || axes[2][2]<.98) throw new Error('Unexpected coronal orientation');
  const scan=profilePlane(mesh,axes);
  const [dx,dy,dz]=crownAxes.map(u=>u.reduce((s,a,i)=>s+a*axes[1][i],0));
  const records={};
  for(const [name,at] of Object.entries(stations)) {
    const index=Math.round(origin[1]+(dy*at+dz*elevation)/spacing[1]);
    if(index<0 || index>=34) throw new Error('Missing coronal plane');
    const offset=(index-origin[1])*spacing[1];
    const {points}=sectionProfile(scan,offset);
    const span=[-87,87].map(x=>(offset-dz*elevation-dx*x)/dy);
    records[name]={index,points,origin,spacing,span};
  }
  return records;
}

// Use native pixels in the upper part of the existing FLAIR display
// volume. Discard the full volume after drawing these three small images.
async function readCoronal(mesh) {
  const [{readSource},index,{plane}]=await Promise.all([
    import('./volume-data.js?v=coronal-1'),readJSON('linked-series.json'),readJSON('atlas/coronal.json')
  ]);
  const sections=coronalSections(mesh,plane);
  const scan=await readSource(file=>'./public/data/'+file,index,'cor',AbortSignal.timeout(45000));
  if(scan.dims.join(',')!=='512,34,512') throw new Error('Unexpected FLAIR grid');
  const {data,window:[low,high]}=scan;
  const frame=document.createElement('canvas');
  frame.width=400;
  frame.height=198;
  const ctx=frame.getContext('2d');
  const img=ctx.createImageData(frame.width,frame.height);
  for(const cut of Object.values(sections)) {
    const {origin,spacing}=cut;
    const x0=Math.round(origin[0])-200, z0=Math.floor(origin[2])+194;
    for(let row=0,i=0;row<frame.height;row++) {
      let start=512*((z0-row)*34+cut.index)+x0;
      for(let x=0;x<frame.width;x++) {
        const v=(data[start++]-low)*255/(high-low);
        img.data[i++]=v;
        img.data[i++]=v;
        img.data[i++]=v;
        img.data[i++]=255;
      }
    }
    ctx.putImageData(img,0,0);
    cut.image={x:(x0-origin[0]-.5)*spacing[0],y:(origin[2]-z0-.5)*spacing[2],
      width:frame.width*spacing[0],height:frame.height*spacing[2],href:frame.toDataURL()};
  }
  return sections;
}

const linePath=points=>'M'+points.map(([x,z])=>x.toFixed(2)+','+(-z).toFixed(2)).join(' ');

function draw(section, name, record, cut) {
  const {left,right,points}=record;
  const q=s=>section.querySelector(s);
  const at=stations[name];
  const title=name[0].toUpperCase()+name.slice(1);
  const path=linePath(points);
  for (const el of section.querySelectorAll('[data-arch]')) el.setAttribute('d',path);
  const e=q('[data-reach] line');
  e.setAttribute('x1',-left);
  e.setAttribute('x2',right);
  const hits=section.querySelectorAll('[data-reach] circle');
  const sides=section.querySelectorAll('[data-dimensions] text');
  [-left,right].forEach((x,i)=>{
    hits[i].setAttribute('cx',x);
    sides[i].setAttribute('x',x/2);
    sides[i].textContent=Math.round(Math.abs(x))+' mm';
  });
  q('[data-station-name]').textContent=at ? '45 mm '+(at>0?'ahead of':'behind')+' center' : 'At center';
  // Blender crown uses a 222 mm square camera at (0, 7, -1), looking down.
  const onTop=(x,y)=>[0,1].map(i=>{
    const v=crownCenter[i]+crownAxes[0][i]*x+crownAxes[1][i]*y+crownAxes[2][i]*elevation;
    return (i===0 ? v : 7-v).toFixed(2);
  }).join(',');
  const [a,b]=cut?.span||[at,at];
  for (const el of section.querySelectorAll('[data-profile-span]')) {
    el.setAttribute('d','M'+onTop(-87,a)+'L'+onTop(87,b));
  }
  q('[data-profile-mid]').setAttribute('d','M'+onTop(0,90)+'L'+onTop(0,-81));
  const difference=Math.abs(left-right);
  const longer=left>right?'left':'right';
  const words=difference<1 ? 'The two sides are within 1 mm here.' :
    'The '+longer+' side reaches about '+Math.round(difference)+' mm farther out here.';
  q('.profile-result').textContent=words;
  q('#skull-profile-desc').textContent=title+' cross-section from behind. Left '+Math.round(left)+
    ' mm, right '+Math.round(right)+' mm from the estimated midline. '+words;
  if(cut) {
    const label='Coronal FLAIR · '+(cut.index+1)+' / 34';
    q('[data-station-name]').textContent=label;
    q('.profile-result').textContent='Look for the dark band beneath the scalp.';
    q('#skull-profile-desc').textContent=title+' of the crown. '+label+'. Viewed from behind with anatomical left on the left.';
    const image=q('[data-native-image]');
    for (const [k,v] of Object.entries(cut.image)) image.setAttribute(k,v);
    q('[data-native-trace]').setAttribute('d',linePath(cut.points));
  }
  for (const el of section.querySelectorAll('[data-station]')) el.setAttribute('aria-pressed',el.dataset.station===name);
}

export function crownChart(section, mesh, value, image) {
  if (!section) return;
  const q=s=>section.querySelector(s);
  q('[data-crown]').setAttribute('href','./public/data/skull/crown.webp');
  const grid=profilePlane(mesh);
  const slices=Object.fromEntries(Object.entries(stations).map(([key,y])=>[key,sectionProfile(grid,y)]));
  const note=q('.profile-note');
  const profileNote=note.textContent;
  const message=q('[data-scan-message]');
  let requested=false,current,pending,loaded;
  const update=()=>{
    const cut=requested && loaded?.[current];
    draw(section,current,slices[current],cut);
    section.dataset.scan=cut?'true':'false';
    q('[data-chart-mode="shape"]').setAttribute('aria-pressed',!requested);
    q('[data-chart-mode="scan"]').setAttribute('aria-pressed',requested);
    note.textContent=cut ? 'Viewed from behind. The gold line traces the model on the closest acquired slice, which tilts slightly relative to the diagram. Hide the outline to see the MRI alone. Dark areas can include bone and other tissues.' : profileNote;
  };
  const save=()=>history.replaceState(history.state,'','#skull?profile='+current+(requested?'&image=1':''));
  const show=(name,scan=false)=>{
    requested=scan;
    current=Object.hasOwn(slices,name)?name:'back';
    message.textContent=requested && pending?'Loading coronal MRI…':'';
    update();
    if(!requested || loaded || pending) return;
    message.textContent='Loading coronal MRI…';
    pending=readCoronal(mesh).then(images=>{
      loaded=images;
      if(requested) update();
      message.textContent='';
    }).catch(()=>{
      if(!requested) return;
      requested=false;
      update();
      if(location.hash.startsWith('#skull?profile=')) save();
      message.textContent='Coronal MRI unavailable. Tap MRI to try again.';
    }).finally(()=>{pending=null;});
  };
  q('[data-reflect]').addEventListener('change',e=>{
    q('[data-reflection]').style.display=e.target.checked ? '' : 'none';
  });
  q('[data-line]').addEventListener('change',e=>{
    q('[data-native-trace]').style.display=e.target.checked ? '' : 'none';
  });
  for(const el of section.querySelectorAll('[data-station],[data-chart-mode]')) {
    el.addEventListener('click',()=>{
      show(el.dataset.station||current,el.dataset.chartMode ? el.dataset.chartMode==='scan' : requested);
      save();
    });
  }
  section.dataset.ready='true';
  show(value,image);
  return show;
}
