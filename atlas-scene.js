import {Renderer,loadMesh,pigment,mix} from './atlas-render.js?v=3';
import {once,maskedScan,regional,sectionZ} from './atlas-scans.js?v=2';
import {regionFromId,regionFromSlug,examples} from './atlas-regions.js?v=3';

import {splitDefaults,splitDraw,splitView,sagittal} from './atlas-split.js?v=1';

const asset=name=>'./public/data/atlas/'+name+'.bin.gz';
const colors=new Map();
const rgb=color=>{
  if(!colors.has(color))colors.set(color,pigment(color));
  return colors.get(color);
};
export const defaults=()=>({
  ...splitDefaults, pair:'arch',marker:'a', mode:'surface', source:'surface', reveal:0, region:'brainstem', separate:.48,
  isolate:false, shell:true, key:'t1', slice:15, spread:false,
  palette:0, level:14, drift:.56, cut:Infinity
});
const meshes=(name,progress)=>once('mesh-'+name,async()=>{
  const controller=new AbortController();
  let timer;
  const restart=()=>{
    clearTimeout(timer);timer=setTimeout(()=>controller.abort(),45000);
  };
  try {
    restart();
    return await loadMesh(asset(name),controller.signal,(n,size)=>{
      restart();progress?.(n,size);
    });
  } finally {clearTimeout(timer)}
});

export function preset(state) {
  const mood=examples[state.pair]||examples.arch;
  const cameras={
    surface:[27,18,198,[0,0,5]],
    split:[-90,0,194,[0,0,state.splitType==='mri'?0:14]],
    anatomy:[49,18,204,[0,0,-10]],
    layers:[51,43,201,[0,0,-13]],
    ripple:[mood.yaw,mood.pitch,192,[0,0,5]],
    signal:[30,22,196,[0,0,3]],
    agreement:[-26,30,197,[0,0,6]]
  };
  let [yaw,pitch,span,center]=cameras[state.mode];
  if(state.mode==='surface'&&state.source==='print')center=[0,0,8];
  if(state.mode==='anatomy'){
    const region=regionFromSlug(state.region);
    if(region.outer){yaw=67;pitch=42;center=[0,0,16];span=219}
    if(region.ids[0]===7||region.ids[0]===8)yaw=-35;
  }
  if(state.mode==='layers'&&state.spread){span=263;pitch=20;center=[0,0,0]}
  return {yaw,pitch,span,center,zoom:1};
}

export class Exhibit {
  constructor(canvas){
    this.canvas=canvas;
    this.renderer=new Renderer(canvas);
    this.data={};
    this.sources={};
  }
  async prepare(state,onProgress) {
    const load=async key=>{
      this.data[key]=await meshes(key,onProgress);
    };
    const tasks=[load('surface')];
    if(state.mode==='surface'&&state.source==='surface'&&state.reveal>0){
      // A failure of the optional cutaway must never take away the surface.
      tasks.push(load('inner').catch(()=>{state.reveal=0}));
    }
    if(state.mode==='split'){
      if(state.splitType==='mri')tasks.push(sagittal().then(data=>this.sources.sagittal=data));
      else tasks.push(load('hemispheres'));
    }
    if(state.mode==='anatomy'){
      tasks.push(load('inner'),regional().then(records=>{this.records=records}));
      if(regionFromSlug(state.region).outer)tasks.push(load('outer'));
    }
    if(state.mode==='surface'&&state.source==='print')tasks.push(load('print'));
    if(state.mode==='layers'||state.mode==='signal'){
      const {key}=state;
      tasks.push(maskedScan(key).then(data=>{this.sources[key]=data}));
    }
    if(state.mode==='ripple'){
      tasks.push(import('./atlas-ripple.js?v=1').then(tool=>{this.ripple=tool}));
    }
    await Promise.all(tasks);
    if(state.mode==='ripple')this.ripple.measure(this.data.surface[0],state);
  }

  pieces({region,isolate,separate}){
    const focus=regionFromSlug(region);
    const result=[];
    for(const mesh of this.data[focus.outer?'outer':'inner']){
      const part=regionFromId(mesh.key);
      const chosen=focus===part;
      if((focus.outer||isolate)&&!chosen)continue;
      if(focus.ids[0]===7&&part.ids[0]===8)continue;
      const side=part.ids[0]===mesh.key?-1:1;
      const shift=part.offset.map((s,i)=>s*separate*(i===0?side:1));
      result.push({mesh,part,chosen,shift});
    }
    return result;
  }

  fit(state,cam=preset(state)){
    if(state.mode!=='anatomy')return cam;
    const focus=regionFromSlug(state.region);
    if(!state.isolate){
      const span=focus.outer?202+state.separate*46:175+state.separate*79;
      return {...cam,span};
    }
    const pieces=this.pieces(state);
    const lo=[0,1,2].map(i=>Math.min(...pieces.map(p=>p.mesh.min[i]+p.shift[i])));
    const hi=[0,1,2].map(i=>Math.max(...pieces.map(p=>p.mesh.max[i]+p.shift[i])));
    const center=lo.map((x,i)=>.5*(x+hi[i]));
    return {...cam,center,span:Math.max(29,1.36*Math.max(...hi.map((x,i)=>x-lo[i])))};
  }

  draw(state,camera,{bg=null,pick=false,transition}={}){
    const r=this.renderer;
    const fit=state.mode==='split'?splitView(state,camera,this.canvas.width,this.canvas.height):camera;
    const cam=r.begin(fit,bg);
    try {
      if(transition){
        const {prior,t,dir}=transition;
        const cut=Math.round(cam.width*(dir>0?t:1-t));
        r.beam=cut;
        this.render(prior,false,dir>0?cut:0,dir>0?cam.width:cut);
        this.render(state,pick,dir>0?0:cut,dir>0?cut:cam.width);
        cam.scan=cut;
      }else this.render(state,pick,0,cam.width);
    } finally { r.columns(0,cam.width) }
    return cam;
  }
  render(state,pick,x1,x2){
    if(x2<=x1)return;
    const r=this.renderer,cam=r.cam,surface=this.data.surface[0];
    r.columns(x1,x2);
    // The slider compares two renderings with identical projection and pose.
    // The internal regions stay at their original coordinates here.
    if(state.mode==='surface'&&state.source==='surface'&&state.reveal>0&&this.data.inner){
      const range=Math.min(cam.width*.92,cam.size*184);
      const cut=state.reveal>=1?0:Math.round(cam.width*.5+(.5-state.reveal)*range);
      const priorBeam=r.beam;
      if(cut>0)r.beam=cut;
      if(x1<cut&&!pick){
        r.columns(x1,Math.min(cut,x2));
        r.surface(surface);
      }
      if(x2>cut){
        r.columns(Math.max(cut,x1),x2);
        if(!pick)r.surface(surface,{style:5});
        for(const mesh of this.data.inner){
          const part=regionFromId(mesh.key);
          if(pick)r.surface(mesh,{style:2,color:[mesh.key/255,0,0]});
          else r.surface(mesh,{color:rgb(part.color),skin:0});
        }
      }
      r.beam=priorBeam;
      return;
    }
    if(state.mode==='surface'&&pick)return;
    const {mode,source,level,palette,slice,spread,shell,isolate,key}=state;
    if(mode==='split'){
      splitDraw(r,state,this.data,this.sources.sagittal,pick);
    } else if(mode==='ripple'){
      this.ripple.draw(r,surface,state);
    } else if(mode==='anatomy'){
      if(shell&&!pick&&!isolate&&!regionFromSlug(state.region).outer)
        r.surface(surface,{style:1,alpha:.67});
      const parts=this.pieces(state);
      for(const {mesh,part,chosen,shift} of parts){
        if(pick)r.surface(mesh,{style:2,shift,color:[mesh.key/255,0,0]});
        else r.surface(mesh,{color:rgb(part.color),skin:0,shift,frost:chosen?0:.19});
      }
    } else if(mode==='layers'){
      const scan=this.sources[key];
      const z=sectionZ(slice);
      if(spread){
        // Draw the selected plane and its two nearest displayed neighbors
        // on each side. Extra spacing is for viewing only.
        const center=Math.min(19,Math.max(10,slice));
        const indices=[-6,-3,0,3,6].map(i=>center+i);
        if(!indices.includes(slice)){
          const nearest=indices.map(k=>Math.abs(k-slice));
          indices[nearest.indexOf(Math.min(...nearest))]=slice;
          indices.sort((a,b)=>a-b);
        }
        for(const [i,index] of indices.entries()){
          const active=index===slice;
          r.plane(scan,index,(i-2)*38,active?1:.48,active?1:index>slice?.53:.89);
        }
      } else {
        r.surface(surface,{cut:z,cutSign:1});
        r.plane(scan,slice,z+.035);
      }
    } else if(mode==='signal'){
      r.points(this.sources[key],level,palette,state.drift,surface);
    } else if(mode==='agreement'){
      r.surface(surface,{style:pick?4:3});
    } else{
      const mesh=this.data[source][0];
      const cut=Number.isFinite(state.cut);
      r.surface(mesh,{cutSign:cut?1:0,cut:cut?state.cut:0});
    }
  }
  pick(state,camera,x,y){
    if(state.mode==='ripple')return this.ripple.pick(this.renderer,this.data.surface[0],x,y);
    if(!['agreement','anatomy','split'].includes(state.mode)&&!(state.mode==='surface'&&state.source==='surface'&&state.reveal))return;
    this.draw(state,camera,{pick:true});
    const rgba=this.renderer.sample(x,y);
    this.draw(state,camera);
    if(rgba[3]<245)return;
    if(state.mode==='split')return rgba[0]===1?'left':rgba[0]===2?'right':null;
    return state.mode==='agreement'?rgba[0]/32:regionFromId(rgba[0]);
  }
  anchor(state,cam){
    // A projected mesh center can sit behind another region. Pick a point
    // with the largest margin inside the selected region's visible pixels.
    const image=this.renderer.visibleLabels(()=>this.render(state,true,0,cam.width));
    if(!image)return;
    const {pixels,distance:d,width:w,height:h}=image;
    const {ids}=regionFromSlug(state.region);
    d.fill(0,0,w*h);
    for(let y=1;y<h-1;y++){
      for(let i=y*w+1,end=i+w-2;i<end;i++){
        if(ids.includes(pixels[i*4]))d[i]=1+Math.min(d[i-1],d[i-w],d[i-w-1],d[i-w+1]);
      }
    }
    let best=0,point;
    for(let y=h-2;y>0;y--){
      for(let x=w-2;x>0;x--){
        const i=y*w+x;
        if(!d[i])continue;
        const margin=d[i]=Math.min(d[i],1+Math.min(d[i+1],d[i+w],d[i+w-1],d[i+w+1]));
        const score=margin-Math.hypot(x/w-.5,y/h-.5);
        if(margin>=2&&score>best){
          best=score;
          point=[(x+.5)*cam.width/w,cam.height-(y+.5)*cam.height/h];
        }
      }
    }
    return point;
  }
}
