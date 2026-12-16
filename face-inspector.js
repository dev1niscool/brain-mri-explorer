import {readSource} from './volume-data.js?v=exhibit-2';
import {nativeScan,readJSON,once} from './atlas-scans.js?v=3';
import {frame,slicePixels,scanVertices,meshSection,appendSection} from './face-section.js?v=1';
import {jawFrame} from './jaw-frame.js?v=fit-2';
import {icon,announce} from './studio-kit.js?v=2';
import {reduced} from './turntable.js?v=1';

const options={t2:'Axial T2',t1:'Axial T1',cor:'Coronal FLAIR',sag:'Sagittal T1'};
const cuts={
  mandible:['t1',7],globe:['t2',12],lens:['t2',12],optic_nerve:['t1',11],masseter:['t1',2],
  medial_pterygoid:['t1',2],lateral_pterygoid:['t1',6],temporalis:['t1',12],
  sternocleidomastoid:['t1',1],splenius_capitis:['t1',1],skull:['t1',17],
  brain:['t1',17],tongue:['t1',1],upper_trapezius:['t1',1],
  depressor_septi:['t1',4],inferior_rectus:['t1',10],inferior_oblique:['cor',27],
  orbicularis_oculi:['t1',10],auricularis_anterior:['t1',11],
  tooth_31:['sag',13],tooth_41:['sag',14],tooth_37:['cor',25],tooth_47:['cor',25]
};
const shortcuts=[
  ['globe','Eyes'],['optic_nerve','Optic nerves'],['mandible','Jaw'],
  ['temporalis','Temples'],['splenius_capitis','Neck']
];
const access=key=>key==='cor'||key==='sag'?
  once('face-source-'+key,async()=>readSource(file=>'./public/data/'+file,await readJSON('linked-series.json'),key)):
  nativeScan(key);
const packed=m=>({id:m.name,type:m.userData.type,axis:m.userData.axis,center:m.userData.origin,
  vertices:m.geometry.attributes.position.array,indices:m.geometry.index.array});

// Find sampled center planes actually crossed by each mesh. A small structure
// can fall between adjacent slice centers or past the edge of the series.
function spans(key,objects,jaw=false){
  if(jaw){
    const {vertices:v}=objects[0];
    const ranges=[];
    for(let j=0;j<frame(key,0).count;j++){
      const [a,b,c,d]=jawFrame(key,j).rows[2];
      let above=false,below=false;
      for(let i=0;i<v.length;i+=3){
        const z=a*v[i]+b*v[i+1]+c*v[i+2]+d;
        if(z>j)above=true;
        if(z<j)below=true;
        if(above&&below)break;
      }
      if(above&&below){
        if(ranges.at(-1)?.[1]===j-1)ranges.at(-1)[1]=j;
        else ranges.push([j,j]);
      }
    }
    return ranges;
  }
  const f=frame(key,0),[a,b,c,d]=f.rows[2];
  const ranges=[];
  for(const {vertices} of objects){
    let low=Infinity,high=-Infinity;
    for(let i=0;i<vertices.length;i+=3){
      const z=vertices[i]*a+vertices[i+1]*b+vertices[i+2]*c+d;
      low=Math.min(low,z);high=Math.max(high,z);
    }
    const first=Math.max(0,Math.ceil(low)),last=Math.min(f.count-1,Math.floor(high));
    if(first<=last)ranges.push([first,last]);
  }
  return ranges;
}
function middle(ranges){
  if(ranges.length>1){
    const start=Math.max(...ranges.map(r=>r[0])),end=Math.min(...ranges.map(r=>r[1]));
    if(start<=end)return Math.round((start+end)/2);
  }
  const pair=ranges.slice().sort(([l,r],[a,b])=>(b-a)-(r-l))[0];
  return pair?Math.round((pair[0]+pair[1])/2):0;
}
const includes=(ranges,z)=>ranges.some(([a,b])=>z>=a&&z<=b);
const showName=(s,side)=>side==='both'?s:s+' · '+(side==='left'?'Left':'Right');

export class SectionView {
  constructor(el,studio){
    this.studio=studio;this.el=el;this.visible=false;
    this.$=s=>el.querySelector(s);
    this.generation=0;this.enabled=true;this.focus=false;
    const optionsFor=Object.entries(studio.glossary).sort((a,b)=>a[1][0].localeCompare(b[1][0]));
    el.innerHTML=`
      <div class="fc-figure">
        <div class="fc-switch" role="group" aria-label="Scan view">
          <button type="button" data-display="flat" aria-pressed="true">${icon('scan')} MRI slice</button>
          <button type="button" data-display="space" aria-pressed="false">${icon('cube')} 3D section</button>
          <button type="button" data-fc-link aria-label="Copy link to section" title="Copy section link">${icon('copy')}</button>
        </div>
        <div class="fc-stage">
        <canvas width="1024" height="1024" role="img"></canvas>
        <canvas class="fc-space" hidden tabindex="0" role="img" aria-label="MRI slice through the 3D model. Drag or use arrows to rotate. Use Home to reset."></canvas>
        <div class="fc-axis" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <div class="fc-state" role="status"></div>
        </div>
        <div class="fc-3d" hidden>
          <div class="fc-target" role="group" aria-label="3D section surface">
            <button type="button" data-context="skin" aria-pressed="true">Skin</button>
            <button type="button" data-context="motion" aria-pressed="false">Muscles</button>
            <button type="button" data-context="bone" aria-pressed="false">Skull</button>
            <button type="button" data-flip title="Show the other half">${icon('swap')} Flip</button>
            <button type="button" data-fc-reset title="Reset angle" aria-label="Reset section angle">${icon('reset')}</button>
          </div>
          <p>Drag to turn. The scan cuts through the model. The mint surface shows the selected part on the open side of the cut.</p>
        </div>
      </div>
      <div class="fc-controls">
        <div class="fc-presets" aria-label="Featured slices" role="group">
          ${shortcuts.map(([key,name])=>`<button type="button" data-cut="${key}">${name}</button>`).join('')}
        </div>
        <label class="fc-ref">Structure<select>${optionsFor.map(([id,[name]])=>`<option value="${id}">${name}</option>`).join('')}</select></label>
        <div class="fc-title"><h3></h3><span class="face-source"></span></div>
        <p class="fc-note"></p>
        <div class="fc-nav">
          <select aria-label="MRI series">${Object.entries(options).map(([id,n])=>`<option value="${id}">${n}</option>`).join('')}</select>
          <output aria-live="polite"></output>
        </div>
        <div class="fc-slide">
          <button type="button" data-cut-back aria-label="Previous slice">${icon('left')}</button>
          <input type="range" value="1" min="1" step="1" aria-label="MRI slice number">
          <button type="button" data-cut-next aria-label="Next slice">${icon('next')}</button>
        </div>
        <div class="fc-opts">
          <button type="button" data-outline aria-pressed="true">${icon('eye')} Outline</button>
          <button type="button" data-fit aria-pressed="false">${icon('focus')} Zoom</button>
          <button type="button" data-home>${icon('reset')} Best slice</button>
          <button type="button" data-show>${icon('cube')} View in 3D</button>
        </div>
        <p class="fc-caption">The line shows where the model crosses the middle of a 5 mm MRI slice. Each image includes the whole slab, with a 1.5 mm gap before the next. Turn the outline off to check the image.</p>
      </div>`;
    this.canvas=this.$('canvas');
    this.ctx=this.canvas.getContext('2d');
    this.buf=document.createElement('canvas');
    this.buf.width=this.buf.height=512;
    this.px=this.buf.getContext('2d');
    this.range=this.$('input');
    this.list=this.$('.fc-ref select');
    this.series=this.$('.fc-nav select');
    this.range.addEventListener('input',()=>this.plane(+this.range.value-1));
    this.series.addEventListener('change',()=>{this.setSeries(this.series.value);this.paint()});
    this.list.addEventListener('change',()=>this.select(this.list.value));
    el.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const a=b.dataset;
      if(a.display)this.display(a.display==='space');
      else if(a.context&&this.space){this.space.view=a.context;this.controls();this.draw()}
      else if(a.flip!=null&&this.space){this.space.reverse=!this.space.reverse;this.draw()}
      else if(a.fcReset!=null)this.space?.reset();
      else if(a.fcLink!=null)this.share();
      else if(a.cut)this.select(a.cut);
      else if(a.cutBack!=null)this.plane(this.z-1);
      else if(a.cutNext!=null)this.plane(this.z+1);
      else if(a.home!=null)this.select(this.id,this.side);
      else if(a.outline!=null){
        this.enabled=!this.enabled;
        b.setAttribute('aria-pressed',String(this.enabled));this.draw();
      }else if(a.fit!=null){
        this.focus=!this.focus;
        b.setAttribute('aria-pressed',String(this.focus));this.draw();
      }else if(a.show!=null){
        studio.posture=this.shapes[0].type==='orbit';
        studio.select(this.id,this.side);
        studio.$('canvas').focus({preventScroll:true});
        studio.root.scrollIntoView({block:'start',behavior:reduced()?'instant':'smooth'});
      }
    });
    if(!studio.stage){
      this.$('[data-show]').hidden=true;
      this.$('[data-display="space"]').hidden=true;
    }
    this.select(studio.selection||'globe',studio.side||'both');
    this.watch=new IntersectionObserver(entries=>{
      this.visible=entries[0].isIntersecting;
      this.space?.activate(this.visible&&this.spatial);
      if(this.visible&&!this.current)this.paint();
    },{rootMargin:'90px'});
    this.watch.observe(el);
    this.applyLink(new URLSearchParams(studio.pending.split('?')[1]||''));
  }
  applyLink(p){
    let cut=p.get('section');
    const id=p.get('part');
    if(!this.studio.stage&&Object.hasOwn(this.studio.glossary,id)){
      const side=this.studio.head.group(id).length===2&&['left','right'].includes(p.get('side'))?p.get('side'):'both';
      this.select(id,side);
      cut='flat';
    }
    if(!['skin','motion','bone','flat'].includes(cut))return;
    const series=p.get('series');
    const slice=Number(p.get('slice'))-1;
    if(Object.hasOwn(options,series))this.setSeries(series);
    if(Number.isInteger(slice)&&slice>=0&&slice<Number(this.range.max))this.z=slice;
    this.enabled=p.get('outline')!=='0';
    this.focus=p.get('focus')==='1';
    this.$('[data-outline]').setAttribute('aria-pressed',String(this.enabled));
    this.$('[data-fit]').setAttribute('aria-pressed',String(this.focus));
    this.update();
    this.display(cut!=='flat',cut,p.get('flip')==='1');
    this.paint();
    if(this.studio.active)document.getElementById('face-fit-title').scrollIntoView({block:'start',behavior:'instant'});
  }
  controls(){
    this.el.dataset.spatial=String(this.spatial);
    for(const b of this.el.querySelectorAll('[data-display]'))
      b.setAttribute('aria-pressed',String(this.spatial===(b.dataset.display==='space')));
    this.$('.fc-3d').hidden=!this.spatial;
    this.$('.fc-space').hidden=!this.spatial;
    this.canvas.hidden=this.$('.fc-axis').hidden=this.spatial;
    if(this.space){
      for(const b of this.el.querySelectorAll('[data-context]'))
        b.setAttribute('aria-pressed',String(this.space.view===b.dataset.context));
      this.space.activate(this.spatial&&this.visible);
    }
  }
  async display(on,layer,flip){
    this.spatial=on&&!!this.studio.stage;
    if(this.spatial&&!this.space){
      const b=this.$('[data-display="space"]');
      b.disabled=true;
      try{
        const {Section3D}=await import('./face-cutaway.js?v=fit-2');
        this.space??=new Section3D(this);
      }catch{
        announce('3D section unavailable. Showing the original slice.');
        this.spatial=false;
      }finally{b.disabled=false}
    }
    if(this.space&&this.spatial&&layer){this.space.view=layer;this.space.reverse=flip}
    this.controls();
    this.draw();
  }
  async share(){
    const view=this.spatial&&this.space?this.space.view:'flat';
    const p=new URLSearchParams({part:this.id,section:view,series:this.key,slice:this.z+1});
    if(this.side!=='both')p.set('side',this.side);
    if(this.spatial&&this.space?.reverse)p.set('flip','1');
    if(!this.enabled)p.set('outline','0');
    if(this.focus)p.set('focus','1');
    const url=new URL(location.href);
    url.hash='face?'+p;
    history.replaceState(history.state,'',url);
    try{await navigator.clipboard.writeText(url.href);announce('Section link copied')}
    catch{announce('Copy the link from the address bar')}
  }
  select(id,side='both',immediate=false){
    if(!this.studio.head.objects.has(id))return;
    ++this.generation;
    this.current=null;
    this.id=id;this.side=side;
    const [title,,evidence,method,href]=this.studio.glossary[id];
    const pref=cuts[id]||['t1',Number(href?.split('slice=')[1])];
    this.shapes=this.studio.head.group(id,side).map(m=>{
      const mesh=packed(m);return {vertices:scanVertices(mesh),indices:mesh.indices,type:mesh.type};
    });
    this.imageFrame=id==='mandible'?jawFrame:frame;
    this.ranges=Object.fromEntries(Object.keys(options).map(k=>[k,spans(k,this.shapes,id==='mandible')]));
    this.preferred=pref;
    const key=[pref[0],'t1','t2','cor','sag'].find(k=>this.ranges[k].length);
    this.$('[data-home]').disabled=!key;
    this.list.value=id;
    this.enabled=true;
    this.$('[data-outline]').setAttribute('aria-pressed','true');
    this.$('.fc-title h3').textContent=showName(title,side);
    this.$('.face-source').textContent=evidence;
    this.$('.fc-note').textContent=method+(this.shapes[0]?.type==='dental'?
      ' MRI cannot confirm the presence or exact shape of this tooth.':'');
    for(const b of this.el.querySelectorAll('[data-cut]'))b.setAttribute('aria-pressed',String(id===b.dataset.cut));
    this.setSeries(key||'t1',key===pref[0]?pref[1]-1:NaN);
    if(this.visible||immediate)this.paint();
  }
  setSeries(key,prefer){
    if(prefer===undefined){
      const axial=k=>k==='t1'||k==='t2';
      if(axial(this.key)&&axial(key))prefer=this.z;
      else if(key===this.preferred[0])prefer=this.preferred[1]-1;
    }
    this.key=key;
    this.series.value=key;
    const f=frame(key,0);
    this.range.max=String(f.count);
    const r=this.ranges[key];
    this.z=includes(r,prefer)?prefer:r.length?middle(r):Math.floor(f.count/2);
    this.update();
  }
  plane(z){
    this.z=Math.min(Math.max(z,0),+this.range.max-1);
    this.update();this.paint();
  }
  update(){
    const f=frame(this.key,this.z);
    this.range.value=String(this.z+1);
    this.$('[data-cut-back]').disabled=this.z===0;
    this.$('[data-cut-next]').disabled=this.z===f.count-1;
    this.$('output').textContent='Slice '+f.slice+' / '+f.count;
    const labels=f.labels;
    this.el.querySelectorAll('.fc-axis span').forEach((node,k)=>node.textContent=[labels.left,labels.right,labels.top,labels.bottom][k]);
    this.canvas.setAttribute('aria-label',options[this.key]+' slice '+f.slice+' · '+this.$('h3').textContent);
  }
  async paint(){
    const run=++this.generation;
    const key=this.key,f=this.imageFrame(key,this.z);
    const note=this.$('.fc-state');
    note.classList.remove('fc-edge');
    note.textContent='Loading slice…';
    this.canvas.dataset.hasOutline='false';
    this.ctx.clearRect(0,0,1024,1024);
    this.current=null;
    this.$('.fc-space').style.visibility='hidden';
    try{
      const source=await access(key);
      if(run!==this.generation || key!==this.key)return;
      const gray=slicePixels(f,source);
      const data=this.px.createImageData(512,512);
      for(let i=0;i<gray.length;i++){
        const j=i*4;
        data.data[j]=data.data[j+1]=data.data[j+2]=gray[i];
        data.data[j+3]=255;
      }
      this.px.putImageData(data,0,0);
      const paths=this.shapes.flatMap(m=>meshSection(f,m,{restoreGaze:false}));
      let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
      for(const {xy} of paths)for(let i=0;i<xy.length;i+=2){
        x0=Math.min(x0,xy[i]);x1=Math.max(x1,xy[i]);
        y0=Math.min(y0,xy[i+1]);y1=Math.max(y1,xy[i+1]);
      }
      const visible=paths.length>0 && x1>=0&&x0<512&&y1>=0&&y0<512;
      const clipped=visible&&(x0<0||x1>=512||y0<0||y1>=512);
      this.current={paths,visible,clipped,x0,y0,x1,y1};
      this.draw();
    }catch(e){
      if(run===this.generation){
        note.textContent='Could not open this series. Choose another or try Best slice.';
        console.error('MRI comparison',e);
      }
    }
  }
  draw(){
    if(!this.current)return;
    const {paths,visible,x0,x1,y0,y1}=this.current;
    const ctx=this.ctx,box=this.$('.fc-state');
    let x=0,y=0,w=512;
    if(this.focus&&visible){
      w=Math.min(512,Math.max(104,(x1-x0)*1.33,(y1-y0)*1.33));
      x=Math.max(0,Math.min(512-w,(x0+x1-w)/2));
      y=Math.max(0,Math.min(512-w,(y0+y1-w)/2));
    }
    ctx.save();
    ctx.scale(1024/w,1024/w);
    ctx.translate(-x,-y);
    ctx.drawImage(this.buf,0,0);
    if(this.enabled&&visible){
      ctx.beginPath();appendSection(ctx,paths);
      ctx.fillStyle='rgba(88,244,210,.16)';ctx.fill('evenodd');
      ctx.lineJoin='round';
      ctx.strokeStyle='#000a0aa6';ctx.lineWidth=w/144;ctx.stroke();
      ctx.strokeStyle='#8affec';ctx.lineWidth=w/287;ctx.stroke();
    }
    ctx.restore();
    box.classList.toggle('fc-edge',this.current.clipped&&y1>=512);
    box.textContent=visible?(this.current.clipped?'Part of the model extends beyond this image.':''):this.ranges[this.key].length?'No outline on this slice. Try Best slice.':
      Object.values(this.ranges).some(r=>r.length)?'No center-plane crossing in this series. Try Best slice.':
      'The model lies outside the sampled slice centers.';
    this.canvas.dataset.hasOutline=String(this.enabled&&visible);
    this.$('[data-fit]').disabled=!visible;
    if(this.space&&this.spatial){
      this.$('.fc-space').style.visibility='';
      this.$('.fc-space').setAttribute('aria-label',this.canvas.getAttribute('aria-label')+' through the 3D model. Drag or use arrows to rotate. Use Home to reset.');
      this.space.update(this.imageFrame(this.key,this.z));
    }
  }
}
