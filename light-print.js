import {lightSpecs,lightImage,plateMesh,footMesh,transmission,plate,lightLink} from './light-geometry.js?v=1';
import {maskedScan,sliceSize} from './atlas-scans.js?v=2';
import {sagittal,coronal} from './atlas-split.js?v=1';
import {LightScene} from './light-scene.js?v=1';
import {panelNotes} from './light-instructions.js?v=1';
import {icon,announce} from './studio-kit.js?v=2';
import {scaledSTL} from './print-planner.js?v=3';
import {offerFile,printArchive} from './print-files.js?v=1';

const template=()=>`
  <div class="lamp-case">
    <div class="light-head">
      <h2>Backlight</h2>
      <div class="studio-switch" role="group" aria-label="Viewing angle">
        <button data-light-view="face">Front</button><button data-light-view="angle" aria-pressed="true">Angle</button>
      </div>
    </div>
    <div class="light-stage" tabindex="0" role="group" aria-label="Panel preview. Drag or use the arrow keys to rotate. Plus and minus zoom. Home resets the angle.">
      <canvas class="light-still" width="251" height="267" hidden></canvas>
    </div>
    <div class="light-note" role="status" hidden></div>
    <div class="light-footline"><span data-lamp-caption></span><span data-lamp-tip>${icon('drag')} Drag to turn</span></div>
  </div>
  <div class="light-settings">
    <div class="light-line">
      <label for="light-series">MRI series</label>
      <select id="light-series">${Object.entries(lightSpecs).map(([key,s])=>`<option value="${key}">${key==='sag'?'T1 sagittal':key==='cor'?s.title:s.title+' axial'}</option>`).join('')}</select>
    </div>
    <div class="light-level">
      <div class="light-line"><label for="light-slice">Slice</label><output for="light-slice"></output></div>
      <div class="light-jog">
        <button data-slice-jump="-1" aria-label="Previous slice">${icon('left')}</button>
        <input type="range" step="1" id="light-slice">
        <button data-slice-jump="1" aria-label="Next slice">${icon('right')}</button>
      </div>
    </div>
    <div class="lamps">
      <div class="light-line"><label for="lamp-strength">Backlight</label><output for="lamp-strength">100%</output></div>
      <input type="range" id="lamp-strength" min="0" max="100" value="100" step="1">
      <div class="studio-switch" role="group" aria-label="Lighting preview">
        <button data-warm="off">Unlit</button>
        <button data-warm="warm"><i></i>Amber</button>
        <button data-warm="cool"><i></i>Ice</button>
      </div>
    </div>
    <div class="light-files">
      <div><strong>100 × 106.4 mm</strong><span>0.8–3.2 mm thick</span></div>
      <p>Thin areas let light through. The slice shapes the print. Lighting only changes the preview.</p>
      <button id="light-kit" class="studio-action studio-highlight" disabled>${icon('down')} Panel + foot ZIP</button>
      <div class="light-links">
        <button data-light-stl="plate" disabled>Panel STL ↓</button>
        <button data-light-stl="foot" disabled>Foot STL ↓</button>
        <button data-light-copy>${icon('copy')} Link</button>
      </div>
    </div>
  </div>
  <details class="light-guide">
    <summary>Print a lithophane</summary>
    <div>
      <p><b>Panel.</b> Print upright in translucent white PLA. Try 0.16 mm layers with a 0.4 mm nozzle, solid infill, a 5–8 mm brim and no supports. Check for gaps in the sliced walls.</p>
      <p><b>Foot.</b> Print separately with the 92 × 38 mm base down. Keep both pieces at 100%. The bottom 6 mm of the panel slips into a 3.72 mm slot. Remove the brim and check the fit gently.</p>
      <p><b>Display.</b> Face the textured side toward you. Place diffuse daylight or a cool LED behind it. Keep the plastic away from heat and flames. The ZIP includes these instructions.</p>
    </div>
  </details>`;

export class LightPrint {
  constructor(host){
    this.host=host;
    this.root=host.q('#lab-light');
    this.root.innerHTML=template();
    this.q=s=>this.root.querySelector(s);
    this.all=s=>Array.from(this.root.querySelectorAll(s));
    this.stage=this.q('.light-stage');
    this.status=this.q('.light-note');
    this.series=this.q('#light-series');
    this.section=this.q('#light-slice');
    this.lamp=this.q('#lamp-strength');
    this.preview=this.q('.light-still');
    this.warm=true;
    this.foot=footMesh();this.version=0;
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(this.stage);
    host.on(this.section,'input',()=>this.slice(this.section.valueAsNumber));
    host.on(this.series,'change',()=>{
      const key=this.series.value;
      const axial=[key,this.state.key].every(v=>v!=='sag'&&v!=='cor');
      this.show({key,slice:axial?this.state.slice:lightSpecs[key].start});
    });
    for(const b of this.all('[data-slice-jump]')){
      host.on(b,'click',()=>this.slice(this.state.slice+Number(b.dataset.sliceJump)));
    }
    for(const b of this.all('[data-light-view]')){
      host.on(b,'click',()=>this.scene?.pose(b.dataset.lightView));
    }
    host.on(this.lamp,'input',()=>this.expose());
    for(const b of this.all('[data-warm]')){
      host.on(b,'click',()=>{
        const choice=b.dataset.warm;
        if(choice!=='off')this.warm=choice==='warm';
        this.lamp.value=choice==='off'?0:100;
        this.expose(true);
      });
    }
    host.on(this.stage,'keydown',event=>{
      if(!this.scene||this.flat||event.ctrlKey||event.metaKey)return;
      const actions={
        ArrowLeft:[-.13,0],ArrowRight:[.13,0],ArrowUp:[0,-.1],ArrowDown:[0,.1],
        '+':[0,0,1.18],'=':[0,0,1.18],'-':[0,0,1/1.18]
      };
      if(event.key==='Home'){event.preventDefault();this.scene.pose('angle')}
      else if(Object.hasOwn(actions,event.key)){
        event.preventDefault();this.scene.orbit(...actions[event.key]);
      }
    });
    host.on(this.stage,'dblclick',()=>this.scene?.pose('angle'));
    host.on(this.q('#light-kit'),'click',()=>this.save('kit'));
    for(const b of this.all('[data-light-stl]')){
      host.on(b,'click',()=>this.save(b.dataset.lightStl));
    }
    host.on(this.q('[data-light-copy]'),'click',async()=>{
      const link=new URL(location.pathname,location.origin);link.hash=lightLink(this.state);
      try {await navigator.clipboard.writeText(link.href);announce('Print link copied')}
      catch{host.record();announce('Copy the link from the address bar')}
    });
    this.expose();
  }

  async show(state){
    const id=++this.version;
    this.state=this.host.lightState={...state};
    this.series.value=state.key;
    const {first,last}=lightSpecs[state.key];
    this.section.min=first;this.section.max=last;
    this.sync();
    this.source=null;
    this.ready(false);
    this.setActive(this.host.active);
    this.status.textContent='Preparing the relief…';
    this.status.hidden=false;
    try{
      const data=await (state.key==='sag'?sagittal():state.key==='cor'?coronal():maskedScan(state.key));
      if(id!==this.version||!this.host.lightActive)return;
      this.source=data;
      this.rebuild();
    }catch{
      if(id!==this.version)return;
      this.status.textContent='Could not load this image. ';
      const retry=document.createElement('button');
      retry.type='button';retry.textContent='Try again';
      retry.onclick=()=>this.show(this.state);
      this.status.append(retry);this.status.hidden=false;
    }
  }

  ready(yes){
    this.available=yes;
    for(const button of this.all('#light-kit,[data-light-stl]'))button.disabled=!yes;
    this.stage.style.visibility=yes?'':'hidden';
  }
  sync(){
    const {slice,key}=this.state;
    const {first,last,title}=lightSpecs[key];
    this.section.value=slice;
    this.section.style.setProperty('--lamp-fill',100*(slice-first)/(last-first)+'%');
    this.q('output[for="light-slice"]').value=slice+' / '+(key==='sag'?26:key==='cor'?34:29);
    this.q('[data-lamp-caption]').textContent=title+' · Slice '+slice;
    this.q('[data-slice-jump="-1"]').disabled=slice===first;
    this.q('[data-slice-jump="1"]').disabled=slice===last;
    this.host.record();
  }
  slice(n){
    const {first,last}=lightSpecs[this.state.key];
    this.state.slice=Math.max(first,Math.min(last,n));
    this.sync();
    if(!this.source)return;
    this.readyForUpdate=true;
    this.schedule();
  }
  rebuild(){
    this.readyForUpdate=false;
    if(!this.source)return;
    const {slice,key}=this.state;
    const size=sliceSize*2;
    this.heights=lightImage(this.source.texture.subarray((slice-1)*size,slice*size),key);
    if(!this.panel&&this.host.preferences.matches)this.reveal=performance.now();
    this.panel=plateMesh(this.heights);
    // Keep the CPU copy current even while WebGL is temporarily unavailable.
    this.scene?.update(this.panel,this.heights);
    this.status.hidden=true;
    this.ready(true);
    this.schedule();
  }
  expose(animate=false){
    this.reveal=animate&&this.host.preferences.matches?performance.now():null;
    const intensity=this.lamp.valueAsNumber;
    this.lamp.style.setProperty('--lamp-fill',intensity+'%');
    const selection=intensity?(this.warm?'warm':'cool'):'off';
    for(const b of this.all('[data-warm]')){
      b.setAttribute('aria-pressed',String(selection===b.dataset.warm));
    }
    this.root.dataset.light=selection;
    this.root.style.setProperty('--backlight',String(intensity/100));
    this.q('output[for="lamp-strength"]').value=intensity+'%';
    this.schedule();
  }
  highlight(view){
    for(const b of this.all('[data-light-view]')){
      b.setAttribute('aria-pressed',String(view===b.dataset.lightView));
    }
  }

  setActive(active){
    this.active=active;
    if(!active){
      this.scene?.activate(false);
      cancelAnimationFrame(this.tick);this.tick=0;
      return;
    }
    if(this.host.controls)this.host.controls.enabled=false;
    this.flat=this.host.previewUnavailable||!this.host.renderer;
    if(!this.flat){
      try{
        if(!this.scene){
          this.scene=new LightScene(this,this.foot);
          this.scene.pose('angle');
          if(this.panel)this.scene.update(this.panel,this.heights);
        }
        this.scene.activate(true);
      }catch{this.flat=true}
    }
    this.preview.hidden=!this.flat;
    this.q('.light-head .studio-switch').hidden=this.flat;
    this.q('[data-lamp-tip]').hidden=this.flat;
    if(this.host.renderer)this.host.renderer.domElement.hidden=!!this.flat;
    this.root.classList.toggle('flat-preview',this.flat);
    this.schedule();
  }
  leave(){
    this.version++;this.setActive(false);
    if(this.host.renderer){
      const canvas=this.host.renderer.domElement;
      canvas.hidden=false;
      this.host.holder.append(canvas);
    }
  }
  resize(){
    if(this.active&&!this.flat)this.scene?.resize();
  }
  schedule(){
    if(!this.active||this.tick)return;
    this.tick=requestAnimationFrame(()=>{
      this.tick=0;
      if(this.readyForUpdate)this.rebuild();
      if(!this.active||!this.available)return;
      const lamp=this.lamp.valueAsNumber/100;
      if(this.flat)this.fallback(lamp);
      else {
        const progress=this.reveal?Math.min(1,(performance.now()-this.reveal)/850):1;
        this.scene.draw(lamp,Number(this.warm),progress);
        if(progress<1)this.schedule();else this.reveal=null;
      }
    });
  }
  fallback(lamp){
    const ctx=this.preview.getContext('2d');
    const {rows,cols}=plate;
    const img=ctx.createImageData(cols,rows);
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const p=j*cols+i,q=((rows-1-j)*cols+i)*4;
      const signal=transmission(this.heights[p])**.75;
      const v=this.heights;
      const day=173+80*((v[p-1]??v[p])-(v[p+1]??v[p]))+65*((v[p+cols]??v[p])-(v[p-cols]??v[p]));
      const tone=this.warm?[49+207*signal,25+211*signal,13+185*signal]:[13+206*signal,28+219*signal,53+202*signal];
      for(let k=0;k<3;k++)img.data[q+k]=tone[k]*lamp+(1-lamp)*day;
      img.data[q+3]=255;
    }
    ctx.putImageData(img,0,0);
  }

  save(which){
    if(this.readyForUpdate)this.rebuild();
    if(!this.available)return;
    const {key,slice}=this.state;
    const name='light-'+key+'-'+slice;
    const files=[];
    if(which!=='foot')files.push([name+'.stl',scaledSTL([this.panel],100)]);
    if(which!=='plate')files.push(['light-foot.stl',scaledSTL([this.foot],100)]);
    if(which==='kit'){
      files.push(['printing.txt',panelNotes(key,slice)]);
      offerFile(printArchive(files),name+'.zip');
    }else{
      offerFile(new Blob([files[0][1]],{type:'model/stl'}),files[0][0]);
    }
    announce(which==='kit'?'Panel and foot prepared':'STL prepared');
  }
  dispose(){
    this.leave();this.observer.disconnect();this.scene?.dispose();
  }
}
