import {icon,announce} from './studio-kit.js?v=2';
import {Assembly} from './skull-assembly.js?v=fit-2';
import {kitPath,kitLink,plates,archive,personalize,printSizes,catalog,required,standIds} from './skull-parts.js?v=fit-2';
import {planPrint,scaledSTL} from './print-planner.js?v=3';
import {offerFile} from './print-files.js?v=1';
import {unpack} from './atlas-render.js?v=3';
import {reduced,ease} from './turntable.js?v=1';

const fallback=`<a href="${kitPath}skull-kit.zip?v=fit-2" download="skull-kit.zip">Blank kit at 100% ↓</a>`;
const bs=(key,label,sym)=>`<button type="button" data-sk="${key}" aria-label="${label}" title="${label}">${icon(sym)}</button>`;
const fmt=v=>v.toFixed(1);
const dims=size=>size.map(fmt).join(' × ')+' mm';

function form(){
  return `
  <div class="sk-scene">
    <div class="sk-head">
      <h2>Cutaway skull</h2>
      <div class="sk-buttons">
        ${bs('out','Zoom out','minus')}${bs('in','Zoom in','plus')}${bs('reset','Reset view','reset')}${bs('share','Copy design link without lettering','copy')}
      </div>
    </div>
    <div class="sk-stage">
      <canvas tabindex="0" role="img" aria-label="Skull kit preview. Drag or use arrow keys to rotate, plus and minus to zoom, Home to reset."></canvas>
      <div class="sk-tags" aria-hidden="true" hidden></div>
      <div class="sk-load" role="status">Fitting the display pieces…</div>
      <div class="sk-measure" hidden></div>
    </div>
    <div class="sk-tray" hidden>
      <div class="sk-index">
        ${bs('prev','Previous part','left')}<span aria-live="polite"></span>${bs('next','Next part','next')}
      </div>
      <button type="button" data-sk="assembled">${icon('reset')} Assembly</button>
      <button type="button" data-sk="part-save">${icon('down')}<span>Save STL</span></button>
      <p class="sk-note" aria-live="polite"></p>
    </div>
    <div class="sk-motion">
      <div class="sk-explode">
        <button type="button" data-sk="animate" aria-label="Play assembly" aria-pressed="false">${icon('play')}</button>
        <input type="range" min="0" max="100" value="0" step="1" aria-label="Lift the lid and separate the parts">
      </div>
      <div class="sk-switch" role="group" aria-label="Assembly position">
        <button type="button" data-lift="0">Assembled</button>
        <button type="button" data-lift="0.5">Lift lid</button>
        <button type="button" data-lift="1">Exploded</button>
      </div>
    </div>
  </div>
  <div class="sk-build">
    <div class="sk-choose">
      <div class="sk-label"><h3>Display stand</h3><a href="${kitPath}skull-guide.pdf?v=fit-2" target="_blank" rel="noopener">Guide PDF ↗</a></div>
      <div class="sk-stands">
        <button type="button" data-support="gallery"><span>Gallery</span><small>Raised lettering</small></button>
        <button type="button" data-support="y"><span>Open Y</span><small>Open frame</small></button>
      </div>
    </div>
    <div class="sk-custom">
      <label for="gallery-label">Nameplate <small data-sk-count>0 / 20</small></label>
      <div><input id="gallery-label" type="text" placeholder="Optional lettering" maxlength="20" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="off" translate="no">
        ${bs('clear','Clear lettering','close')}
      </div>
      <div class="sk-proof" hidden><canvas width="624" height="120" role="img" aria-label="Preview of raised text"></canvas></div>
      <p class="sk-note" data-sk-note aria-live="polite"></p>
    </div>
    <div class="sk-size">
      <div class="sk-label"><label for="kit-scale">Scale all parts</label><output for="kit-scale"></output></div>
      <input id="kit-scale" type="range" min="85" max="100" value="100" step="1">
      <div class="sk-bed">
        <label>Bed<select aria-label="Square print bed size">${[180,200,220,235,256].map(mm=>`<option value="${mm}"${mm===220?' selected':''}>${mm} mm</option>`).join('')}</select></label>
        <button data-sk="fit" type="button">Fit bed</button>
      </div>
      <p class="sk-note" data-compatibility></p>
    </div>
    <div class="sk-get">
      <button type="button" data-sk="kit" disabled>${icon('down')} <span>Download kit</span></button>
      <p class="sk-note" data-summary></p>
      <p data-sk-message role="status"></p>
      <details class="sk-estimate"><summary>Print estimate</summary><p class="sk-note"><span></span> Tests used a 0.4 mm nozzle, 0.16 mm layers and 15% line infill. Check the guide for supports and brims.</p></details>
    </div>
  </div>
  <div class="sk-parts">
    <div class="sk-label"><h3>Print one part</h3><button type="button" data-sk="all">View assembly ${icon('reset')}</button></div>
    <div class="sk-row" role="group" aria-label="Choose a print bed preview"></div>
    <div class="sk-readout">
      <div><strong></strong><p></p></div>
      <button type="button" data-sk="piece" disabled>${icon('down')}<span>Get part</span></button>
    </div>
  </div>
  <div class="sk-facts">
    <p><b>Lift the lid.</b> Two loose pins align the rim. A removable Five Scans miniature sits on four rests. The insert is already reduced to 75% to fit the reinforced shell.</p>
    <p><b>Print the test block first.</b> Try both pins before printing the shell. Use a jaw and stand from the same kit at the same scale. The shell sits on separate supports. Inspect all supports and fine edges in a slicer. Fit has been tested digitally only.</p>
    <p><b>Display model.</b> The shell is an <a href="#skull">MRI estimate</a> with an <a href="#skull?mode=jaw&amp;detail=map">MRI-guided jaw</a> and illustrative teeth. Dental crowns adapted from University of Dundee, School of Dentistry models (<a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer">CC BY 4.0</a>). <a href="./public/data/face/CREDITS.md">Credits</a>.</p>
  </div>`;
}

// Draw directly from raised triangles so this view matches the STL proof.
function proof(canvas,patch){
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(!patch)return;
  const {vertices:v,indices:idx}=patch;
  const unit=canvas.width/104;
  ctx.beginPath();
  for(let i=idx.length-patch.raised*3;i<idx.length;i+=3){
    const tri=[idx[i],idx[i+1],idx[i+2]].map(k=>3*k);
    if(tri.some(j=>.6*(v[j+1]-62)+.8*(v[j+2]-16)<.5))continue;
    tri.forEach((j,n)=>{
      const x=(52-v[j])*unit;
      const y=(10+.8*(v[j+1]-62)-.6*(v[j+2]-16))*unit;
      if(n)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    });
    ctx.closePath();
  }
  ctx.fillStyle='#ffdfae';
  ctx.fill();
}

export class SkullKit{
  constructor(host){
    this.host=host;
    this.root=host.q('#lab-skull');
    this.root.innerHTML=form();
    this.$=q=>this.root.querySelector(q);
    this.all=q=>[...this.root.querySelectorAll(q)];
    this.bedSize=220;
    this.bed=this.$('.sk-bed select');
    this.scale=this.$('#kit-scale');
    this.field=this.$('#gallery-label');
    this.field.value='';
    this.message=this.$('[data-sk-message]');
    this.bar=this.$('.sk-explode input');
    this.busy=false;
    this.generation=0;
    this.selected='skull';
    this.ready=false;
    this.on=(...a)=>host.on(...a);
    this.bind();
  }
  async show(state){
    this.state=state;
    this.setActive(this.host.active);
    this.pause();
    if(state.part)this.selected=state.part;
    else if(standIds.includes(this.selected))this.selected=state.stand;
    this.sync();
    if(!this.pending)this.pending=this.load().catch(e=>{
      this.pending=null;
      this.$('.sk-load').innerHTML='The 3D files could not load. '+fallback;
      console.error('Kit files',e);
    });
    await this.pending;
    if(!this.ready||!this.host.kitActive)return;
    this.assembly?.position();
    this.assembly?.reset(0);
    this.sync();
  }
  async load(){
    this.parts=await plates();
    this.blank=this.parts.gallery;
    if(this.host.disposed)return;
    try{
      this.assembly=new Assembly(this,this.$('.sk-stage canvas'));
      this.assembly.stage.activate(this.active);
      this.$('.sk-load').hidden=true;
    }catch{
      this.root.dataset.still='true';
      this.still=new Image();
      this.still.className='sk-still';
      this.$('.sk-stage').prepend(this.still);
      this.$('.sk-load').innerHTML='Still preview · WebGL 2 is needed for rotation.<br>'+fallback;
    }
    this.ready=true;
    this.letter();
    this.sync();
  }
  setActive(on){
    this.active=on;
    if(!on){
      this.pause();
      if(this.field.value){this.field.value='';this.letter()}
    }
    this.assembly?.stage.activate(on);
  }
  leave(){
    this.setActive(false);
  }
  dispose(){
    this.leave();
    this.assembly?.dispose();
  }
  loss(lost){
    this.$('.sk-load').textContent=lost?'Restoring the preview…':'';
    this.$('.sk-load').hidden=!lost;
  }
  bind(){
    this.on(this.root,'click',e=>{
      const el=e.target.closest('button');
      if(!el||el.disabled)return;
      const d=el.dataset;
      if(d.support)this.stand(d.support);
      else if(d.lift!=null)this.lift(+d.lift);
      else if(d.item)this.plate(d.item,true);
      else if(d.sk)this.action(d.sk);
    });
    this.on(this.scale,'input',()=>{
      this.state.scale=+this.scale.value;
      this.resizePlate();
    });
    this.on(this.scale,'change',()=>this.record());
    this.on(this.bed,'change',()=>{
      this.bedSize=+this.bed.value;
      this.resizePlate();
    });
    this.on(this.field,'focus',()=>{
      this.pause();
      this.state.lift=0;
      this.state.part='';
      this.sync();this.record();
      this.assembly?.position();
      this.assembly?.plateCamera();
    });
    this.on(this.field,'input',()=>this.letter());
    this.on(this.bar,'input',()=>{
      this.pause();
      this.assemble();
      this.state.lift=+this.bar.value/100;
      this.assembly?.updateLift();
      this.positions();
    });
    this.on(this.bar,'change',()=>this.record());
    this.on(window,'pagehide',()=>{this.field.value='';this.letter()});
  }
  async fontData(){
    if(this.font)return;
    if(!this.fontPending){
      this.fontPending=unpack('./public/data/five-scans/relief.json.gz',this.host.events.signal).then(data=>{
        this.font=JSON.parse(new TextDecoder().decode(data));
      }).finally(()=>{this.fontPending=null});
    }
    return this.fontPending;
  }
  async letter(){
    const gen=++this.generation;
    const text=this.field.value;
    this.$('[data-sk-count]').textContent=Array.from(text).length+' / 20';
    this.$('[data-sk="clear"]').disabled=!text;
    if(!this.ready)return;
    this.error='';
    this.patch=null;
    let part=this.blank;
    try{
      if(text.trim()){
        if(!this.font){
          this.error='Loading type…';this.plan();
          await this.fontData();
          if(gen!==this.generation)return;
        }
        const fitted=personalize(this.blank,this.font,text);
        part=fitted.part;
        this.patch=fitted.patch;
        this.error='';
      }
    }catch(e){
      if(gen!==this.generation)return;
      this.error=e instanceof RangeError?e.message:'Lettering unavailable. Clear the field or try again.';
    }
    this.field.setAttribute('aria-invalid',String(!!this.error));
    this.$('.sk-proof').hidden=!this.patch;
    proof(this.$('.sk-proof canvas'),this.patch);
    if(this.parts.gallery!==part){
      this.parts.gallery=part;
      this.assembly?.replacePlate(part);
    }
    this.plan();
  }
  stand(key){
    if(!standIds.includes(key))return;
    this.state.stand=key;
    if(standIds.includes(this.selected))this.selected=key;
    this.state.part='';
    this.pause();
    this.assembly?.position();
    this.assembly?.reset();
    this.sync();this.record();
  }
  showPreview(){
    const scene=this.$('.sk-scene');
    if(!this.assembly&&!this.still)return;
    const box=scene.getBoundingClientRect();
    if(box.top<0 || box.bottom>window.innerHeight)
      scene.scrollIntoView({block:'center',behavior:reduced()?'instant':'smooth'});
  }
  plate(id,fromRow=false){
    if(!this.ready)return;
    this.pause();
    this.state.part=id;
    this.selected=id;
    this.assembly?.position();
    this.assembly?.reset(300);
    this.sync();this.record();
    if(fromRow){
      this.$('[data-sk="assembled"]')?.focus({preventScroll:true});
      this.showPreview();
    }
  }
  assemble(){
    if(!this.state.part)return;
    this.state.part='';
    this.assembly?.position();
    this.assembly?.reset(0);
    this.sync();
  }
  lift(target){
    this.pause();
    this.assemble();
    this.assembly?.reset(0);
    if(!this.assembly||reduced()||this.state.lift===target){
      this.state.lift=target;
      this.assembly?.updateLift();
      this.positions();this.record();
      return;
    }
    this.motion={start:performance.now(),from:this.state.lift,to:target,duration:620+Math.abs(this.state.lift-target)*630};
    this.assembly.stage.request();
  }
  tick(time){
    if(!this.motion)return false;
    const {start,from,to,duration,play}=this.motion;
    const t=Math.max(0,Math.min(1,(time-start)/duration));
    if(play){
      const step=Math.min(1,t*2.4);
      const back=Math.max(0,t*2.4-1.4);
      this.state.lift=ease(step)-ease(back);
      this.assembly.stage.pose.yaw=28+16*Math.sin(t*2*Math.PI);
    }else this.state.lift=from+(to-from)*ease(t);
    this.assembly.updateLift();
    this.positions();
    if(t>=1){this.pause();this.record()}
    return !!this.motion;
  }
  pause(){
    this.motion=null;
    const b=this.$('[data-sk="animate"]');
    if(b.getAttribute('aria-pressed')==='true'){
      b.innerHTML=icon('play');b.setAttribute('aria-pressed','false');
      b.setAttribute('aria-label','Play assembly');
    }
  }
  play(){
    if(!this.assembly)return;
    if(this.motion?.play){this.pause();this.record();return}
    this.assemble();this.pause();
    this.state.lift=0;
    this.assembly.reset(0);
    this.motion={start:performance.now(),duration:8500,play:true};
    const b=this.$('[data-sk="animate"]');
    b.setAttribute('aria-label','Pause assembly');b.setAttribute('aria-pressed','true');
    b.innerHTML=icon('pause');
    this.assembly.stage.request();
  }
  positions(){
    const {lift,part,stand}=this.state;
    if(this.still){
      const step=Math.round(lift*2);
      const key=part||stand+'-'+step;
      if(this.still.dataset.view!==key){
        this.still.dataset.view=key;
        this.still.alt=part?catalog[part][0]+' in print orientation':
          'Skull on the '+catalog[stand][0]+' stand, '+['assembled','lid raised','parts separated'][step];
        this.still.src=kitPath+'stills/'+key+'.webp?v=fit-2';
      }
    }
    this.bar.value=String(Math.round(lift*100));
    this.bar.setAttribute('aria-valuetext',Math.round(lift*100)+'% separated');
    this.all('[data-lift]').forEach(b=>b.setAttribute('aria-pressed',String(!part&&Math.abs(+b.dataset.lift-lift)<.01)));
  }
  home(){
    this.pause();
    this.assembly?.reset();
  }
  resizePlate(){
    this.assembly?.position();
    if(this.state.part)this.assembly?.reset(0);
    this.plan();
  }
  record(){
    if(!this.active||!this.host.kitActive)return;
    this.host.design=this.state;this.host.record();
  }
  sync(){
    const {stand,part,scale}=this.state;
    this.$('.sk-head h2').textContent=part?catalog[part][0]:'Cutaway skull';
    this.scale.value=String(scale);
    this.$('.sk-custom').hidden=stand!=='gallery';
    this.all('[data-support]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.support===stand)));
    const items=[...required,stand];
    const row=this.$('.sk-row');
    if(row.dataset.stand!==stand){
      row.dataset.stand=stand;
      row.innerHTML=items.map(id=>
        `<button type="button" data-item="${id}">${catalog[id][0]}</button>`).join('');
    }
    for(const button of this.all('[data-item]'))
      button.setAttribute('aria-pressed',String(button.dataset.item===part));
    for(const b of this.all('[data-sk="animate"],[data-item],[data-lift],.sk-buttons button'))b.disabled=!this.ready;
    this.bar.disabled=!this.assembly;
    this.$('[data-sk="animate"]').disabled=!this.assembly;
    this.$('[data-sk="all"]').hidden=!part;
    this.$('.sk-motion').hidden=!!part;
    this.$('.sk-tray').hidden=!part;
    if(part)this.$('.sk-index span').textContent=(items.indexOf(part)+1)+' / '+items.length;
    this.$('.sk-measure').hidden=!part;
    this.positions();this.plan();
  }
  plan(){
    const {scale,stand}=this.state;
    const chosen=this.selected;
    this.message.textContent='';
    const plan=planPrint(printSizes.skull,scale,this.bedSize);
    this.limit=Math.min(100,plan.fitPercent);
    this.$('[data-sk="fit"]').textContent='Fit bed · '+this.limit+'%';
    this.$('.sk-size output').textContent=scale+'%';
    const size=this.$('[data-compatibility]');
    size.textContent='Shell footprint '+plan.dimensions.slice(0,2).map(fmt).join(' × ')+' mm. '+
      (plan.edge>=5? 'At least 5 mm on each side.':'Reduce to '+this.limit+'% to leave a 5 mm margin.');
    size.dataset.warn=String(plan.edge<5);
    const height=this.patch?this.patch.capHeight*scale/100:0;
    const warn=this.$('[data-sk-note]');
    warn.textContent=this.error||(this.patch?fmt(height)+' mm capitals · '+(scale/100).toFixed(2)+' mm relief.'+
      (height<4?' Shorter labels print more clearly.':''):'Letters are raised. Text stays on this device.');
    warn.dataset.warn=String(!!this.error||!!this.patch&&height<4);
    const problem=stand==='gallery'&&!!this.error;
    const control=this.$('[data-sk="kit"]');
    const one=this.all('[data-sk="piece"],[data-sk="part-save"]');
    control.disabled=this.busy||!this.ready||problem;
    for(const b of one){
      b.disabled=this.busy||!this.ready||problem&&chosen==='gallery';
      b.querySelector('span').textContent=(chosen==='jaw'||chosen==='skull'?'Part ZIP':'Save STL');
    }
    control.querySelector('span').textContent='Download kit · '+scale+'%';
    const psize=dims(printSizes[chosen].map(x=>x*scale/100));
    this.$('.sk-measure').textContent='Print bed · '+psize;
    this.$('.sk-readout strong').textContent=catalog[chosen][0]+' · '+psize;
    this.$('.sk-readout p').textContent=catalog[chosen][1];
    this.$('.sk-tray p').textContent=catalog[chosen][1];
    this.$('[data-summary]').textContent='7 STLs with the '+catalog[stand][0]+' stand and guide. Print two pins.';
    this.estimate();
  }
  estimate(){
    const {scale,stand}=this.state;
    const p=(scale-85)/15;
    const sum=[0,0];
    for(const id of [...required,stand,'key']){
      const endpoints=checks[id];
      for(let i=0;i<2;i++)sum[i]+=endpoints[85][i]*(1-p)+endpoints[100][i]*p;
    }
    this.$('.sk-estimate summary').textContent='Estimate · '+Math.round(sum[0])+' m · '+Math.round(sum[1])+' h';
    this.$('.sk-estimate span').textContent=(scale===85||scale===100?'Cura estimate':'Between the 85% and 100% Cura tests')+
      ' for one blank set, including two pins. About '+(sum[0]*2.98/1000).toFixed(2)+' kg of 1.75 mm PLA at 1.24 g/cm³. Results vary by printer.';
  }
  async action(key){
    if(key==='animate')this.play();
    if(key==='out'||key==='in')this.assembly?.stage.zoom(key==='in'?1.18:1/1.18);
    if(key==='reset')this.home();
    if(key==='clear'){this.field.value='';this.letter();this.field.focus({preventScroll:true})}
    if(key==='prev'||key==='next'){
      const items=[...required,this.state.stand];
      const i=items.indexOf(this.selected)+(key==='next'?1:-1);
      this.plate(items[(i+items.length)%items.length]);
    }
    if(key==='assembled'||key==='all'){
      this.assemble();this.home();this.record();
      this.$('[data-lift="0"]')?.focus({preventScroll:true});
      if(key==='all')this.showPreview();
    }
    if(key==='fit'){
      this.state.scale=this.limit;
      this.scale.value=String(this.limit);
      this.resizePlate();this.record();
    }
    if(['kit','piece','part-save'].includes(key))await this.download(key==='kit');
    if(key==='share'){
      const url=new URL(location.href);url.hash=kitLink(this.state);
      try{await navigator.clipboard.writeText(url.href);announce('Design link copied without lettering')}
      catch{this.record();announce('Copy the design link from the address bar')}
    }
  }
  async download(full){
    if(this.busy||!this.ready)return;
    const {scale,stand}=this.state,id=this.selected;
    const requested=full?[...required,stand]:[id];
    if(this.error&&requested.includes('gallery'))return;
    const snapshot={...this.parts};
    this.busy=true;
    this.plan();
    this.message.textContent='Preparing the files…';
    const title=(full?'skull-kit-'+stand:id==='skull'?'skull-shell':'skull-'+id)+'-'+scale+'pct';
    let message;
    try{
      if(full||id==='skull'||id==='jaw'){
        const blob=await archive(snapshot,requested,scale);
        offerFile(blob,title+'.zip');
      }else{
        offerFile(new Blob([scaledSTL([snapshot[id]],scale)],{type:'model/stl'}),title+'.stl');
      }
      message='Prepared at '+scale+'%. Import at 100% in millimeters.';
    }catch{
      message='Could not prepare the file. Try again or use the blank kit below.';
    }finally{
      this.busy=false;
      this.plan();this.message.textContent=message;
      if(!full&&this.state.part===id)this.$('.sk-tray p').textContent=message;
    }
  }
}
// [metres of filament, hours] from single-part CuraEngine trials with the
// profile listed in the guide. Blank bases, no printer startup or cooldown.
const checks={"cap":{"85":[48.79,13.04],"100":[74.26,19.3]},"fit":{"85":[0.48,0.15],"100":[0.68,0.22]},"gallery":{"85":[36.97,10.01],"100":[55.62,14.57]},"insert":{"85":[57.03,17],"100":[86.66,24.77]},"jaw":{"85":[10.15,3.54],"100":[14.95,4.96]},"key":{"85":[0.07,0.07],"100":[0.1,0.09]},"skull":{"85":[105.33,30.47],"100":[158.1,43.88]},"y":{"85":[14.04,4.47],"100":[20.81,6.37]}};
