import {Turntable,ease,reduced} from './turntable.js?v=1';
import {LayerWindow} from './face-window.js?v=fit-2';
import {Head,layers,nameOf,naturalLayer} from './face-model.js?v=fit-2';
import {build,fillIndex,details,extra} from './face-panel.js?v=fit-2';
import {readJSON} from './atlas-scans.js?v=3';
import {icon,announce} from './studio-kit.js?v=2';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const byId=key=>layers.findIndex(([id])=>id===key);
const poses=[
  {yaw:19,pitch:3,zoom:1,cx:1.4,cy:18,cz:-36,span:305,width:238,dist:635},
  {yaw:17,pitch:3,zoom:1,cx:2,cy:18,cz:-29,span:268,width:225,dist:635},
  {yaw:25,pitch:4,zoom:1,cx:2,cy:18,cz:-29,span:265,width:224,dist:635},
  {yaw:31,pitch:5,zoom:1,cx:2,cy:18,cz:-29,span:273,width:232,dist:635},
  {yaw:34,pitch:15,zoom:1,cx:0,cy:2,cz:1,span:181,width:216,dist:635},
  {yaw:24,pitch:9,zoom:1,cx:1,cy:64,cz:-24,span:93,width:125,dist:438},
  {yaw:20,pitch:3,zoom:1,cx:2,cy:52,cz:-90,span:136,width:173,dist:438}
];
export class FaceStudio {
  constructor(root){
    this.root=root;
    this.$=sel=>root.querySelector(sel);
    this.all=sel=>[...root.querySelectorAll(sel)];
    this.active=false;
    this.ready=false;
    this.begun=false;
    this.innerPromise=null;
    this.level=0; this.side='both'; this.solo=false;
    this.posture=false;this.crowns=false;this.gaze=0;this.blink=0;
    this.selection=null; this.playing=false; this.expanded=false;
    this.pending='#face';
    build(root);
    this.note=this.$('.face-note');
    this.status=this.$('.face-status');
    this.hint=this.$('.face-hint');
    this.seam=this.$('.face-seam');
    this.range=this.$('.face-slider input');
    this.sheet=this.$('.face-directory');
    this.windowTool=new LayerWindow(this);
    this.info(true);
    this.bind();
  }
  activate(on,hash){
    this.active=on;
    if(!on){
      this.sheet.close();this.expand(false);this.stop();
      this.stage?.activate(false);
      return;
    }
    this.pending=hash;
    if(!this.begun){
      this.begun=true; this.init();
    }else{
      this.stage?.activate(true);
      if(this.ready)this.route(hash);
      else if(!this.stage&&this.inspector)this.inspector.applyLink(new URLSearchParams(hash.split('?')[1]||''));
    }
  }
  async init(){
    try{
      this.stage=new Turntable(this.$('canvas'),{
        paint:(_,w,h)=>this.head.paint(this,w,h),
        tick:(t,dt)=>this.tick(t,dt),
        onManual:()=>this.stop(),
        onHome:()=>this.reset(),
        onTap:e=>this.tapped(e),
        onLoss:lost=>{
          this.status.hidden=!lost;
          this.status.querySelector('span').textContent=lost?'Restoring the 3D view…':'';
          this.$('.face-poster').hidden=!lost;
        }
      });
      this.stage.origin={...poses[0]};
      this.head=new Head(this.stage);
      this.stage.activate(this.active);
      this.stage.home(0);
    }catch{
      this.failure('Interactive layers need WebGL 2. You can still compare the model with MRI below.',false);
      this.headless();
      return;
    }
    await this.requestData();
  }
  async headless(){
    // Keep the MRI comparison usable even without a graphics context.
    try{
      this.head=new Head({scene:{add(){}}});
      await this.head.loadInner();
      this.glossary={...await readJSON('face/anatomy.json?v=fit-2'),...extra};
      this.loadCuts();
    }catch{
      document.querySelector('#face-inspector').textContent='Unable to load the anatomy pack. Open Slice Studio to view the MRI.';
    }
  }
  async requestData(){
    this.status.hidden=false;
    this.status.innerHTML='<span>Loading the portrait…</span>';
    this.root.setAttribute('aria-busy','true');
    try{
      await this.head.load('portrait');
      this.$('.face-poster').hidden=true;
      this.$('.face-tools').hidden=false;
      this.status.querySelector('span').textContent='Fitting the inner layers…';
      this.stage.request();
      const [,book]=await Promise.all([this.head.loadInner(),readJSON('face/anatomy.json?v=fit-2')]);
      this.glossary={...book,...extra};
      fillIndex(this);
      this.ready=true;
      this.status.hidden=true;
      this.root.setAttribute('aria-busy','false');
      this.$('.face-closeups').hidden=false;
      for(const el of this.all('[disabled]'))el.disabled=false;
      this.route(this.pending,true);
      this.loadCuts();
    }catch(e){
      console.error('Layer data unavailable',e);
      this.failure('Some layers could not load.',true);
    }
  }
  failure(message,retry){
    this.root.setAttribute('aria-busy','false');
    this.status.hidden=false;
    this.status.innerHTML='<span>'+message+'</span>'+(retry?'<button type="button" data-f="retry">Try again</button>':'');
    if(!retry)this.root.dataset.failed='true';
  }
  loadCuts(){
    const el=document.querySelector('#face-inspector');
    this.innerPromise=import('./face-inspector.js?v=fit-2').then(({SectionView})=>{
      this.inspector=new SectionView(el,this);
      return this.inspector;
    }).catch(()=>{
      el.textContent='The slice inspector could not load. Open Slice Studio to browse the original images.';
      return null;
    });
  }
  route(hash,first=false){
    const p=new URLSearchParams(hash.split('?')[1]||'');
    const layer=byId(p.get('layer'));
    const part=p.get('part')||'';
    this.stop();this.clear();
    this.level=layer<0?0:layer;
    if(layer<=4 && p.has('depth') && Number.isFinite(Number(p.get('depth'))))
      this.level=clamp(+p.get('depth'),0,4);
    this.posture=(this.level===5||this.head.group(part)[0]?.userData.type==='orbit')&&p.get('gaze')==='scan';
    this.gaze=this.posture?1:0;
    this.crowns=this.level===6&&p.get('crowns')==='1';
    if(this.head.objects.has(part)&&Object.hasOwn(this.glossary,part)){
      this.select(part,p.get('side'),p.get('solo')==='1',0);
    }else this.stage.change(poses[Math.round(this.level)],first?0:340);
    if(!this.selection&&this.level===0)this.windowTool?.load(p);
    const camera={};
    for(const [key,min,max] of [['yaw',-360,360],['pitch',-89.7,89.7],['zoom',.6,5.5],['cx',-140,140],['cy',-145,180],['cz',-225,295]]){
      if(p.has(key)&&Number.isFinite(+p.get(key)))camera[key]=clamp(+p.get(key),min,max);
    }
    if(Object.keys(camera).length)this.stage.change({...this.stage.move?.to,...camera},0);
    this.info(true);this.stage.request();
    if(this.inspector)this.inspector.applyLink(p);
  }
  async link(){
    if(!this.stage)return;
    const url=new URL(location.href),p=new URLSearchParams();
    if(this.selection){
      p.set('part',this.selection);
      if(this.side!=='both')p.set('side',this.side);
      if(this.solo)p.set('solo','1');
    }
    if(Number.isInteger(this.level))p.set('layer',layers[this.level][0]);
    else p.set('depth',this.level.toFixed(2));
    this.windowTool.save(p);
    if(this.posture)p.set('gaze','scan');
    if(this.crowns)p.set('crowns','1');
    const pose=this.stage.move?.to||this.stage.pose;
    for(const key of ['yaw','pitch','zoom','cx','cy','cz']){
      let val=pose[key];
      if(key==='yaw')val=((val%360)+360)%360;
      p.set(key,String(+val.toFixed(2)));
    }
    url.hash='face?'+p;
    history.replaceState(history.state,'',url);
    try{await navigator.clipboard.writeText(url.href);announce('View link copied')}
    catch{announce('Copy the view link from the address bar')}
  }
  reset(){
    this.stop();
    if(this.windowTool.target){
      this.windowTool.start(this.windowTool.target);
      this.info();
    }
    if(this.selection)this.stage.change(this.head.inspect(this.selection,this.side,this.solo));
    else this.stage.change(poses[Math.round(this.level)]);
  }
  stop(){
    this.sweep=null;
    this.playing=false;
    this.blinkStart=null;
    this.blink=0;
    this.setPlay(false);
    this.stage?.request();
  }
  setPlay(on){
    const el=this.$('[data-f="play"]');
    if(el.getAttribute('aria-pressed')===String(on))return;
    el.setAttribute('aria-pressed',String(on));
    el.innerHTML=icon(on?'pause':'play')+'<span>'+(on?'Pause':'Peel layers')+'</span>';
  }
  clear(){
    this.windowTool?.stop();
    this.selection=null;this.side='both';this.solo=false;
    this.crowns=false;this.posture=false;
  }
  choose(layer){
    if(!this.ready)return;
    this.stop();
    if(this.windowTool.target&&layer>0&&layer<=4){
      this.windowTool.change(layer);
      this.info(true);this.stage.request();
      return;
    }
    const jumps=this.level>4||layer>4||this.selection;
    const from=this.level;
    const keepMode=this.level===layer;
    const {crowns,posture}=this;
    this.clear();
    if(keepMode){this.posture=posture;this.crowns=crowns}
    if(jumps||reduced()||from===layer)this.level=layer;
    else this.sweep={from,to:layer,begin:performance.now(),duration:340+160*Math.abs(layer-from)};
    if(jumps)this.stage.change(poses[layer]);
    else{
      const {cx,cy,cz,dist,width,span}=poses[layer];
      this.stage.change({cx,cy,cz,dist,width,span},this.sweep?.duration||330);
    }
    this.info(true);this.stage.request();
    if(this.active&&!this.expanded&&this.root.getBoundingClientRect().top<0)this.root.scrollIntoView({block:'start',behavior:'instant'});
  }
  aperture(){
    const layer=this.windowTool.target;
    if(layer){
      this.windowTool.stop();
      this.info(true);
    }else{
      const target=Math.round(this.level)||1;
      this.stop();
      this.clear();
      this.level=0;
      this.windowTool.start(target);
      if(target!==1||this.stage.pose.span<230){
        const {cx,cy,cz,dist,width,span}=poses[0];
        this.stage.change({cx,cy,cz,dist,width,span,zoom:1},350);
      }
      this.info(true);
      if(!this.expanded&&this.root.getBoundingClientRect().top<0)
        this.root.scrollIntoView({block:'start',behavior:'instant'});
    }
    this.stage.request();
  }
  startPlay(){
    if(this.playing){this.stop();return}
    const restart=this.level>=3.98||this.selection;
    this.stop();this.clear();
    if(restart)this.level=0;
    if(!this.expanded)this.root.scrollIntoView({block:'start',behavior:'instant'});
    this.stage.change(poses[0],300);
    this.playing=true;
    this.setPlay(true);
    this.sweep={from:this.level,to:4,begin:performance.now()+350,duration:2400*(4-this.level)};
    this.info(true);this.stage.request();
  }
  scrub(value){
    this.stop();
    const reframe=this.selection||this.level>4;
    this.clear();
    this.level=clamp(value,0,4);
    this.stage.move=null;
    if(reframe)this.stage.change(poses[0],0);
    this.info();
  }
  tick(time,dt){
    if(this.blinkStart!=null){
      const t=clamp((time-this.blinkStart)/1100,0,1);
      this.blink=t<.4?ease(t/.4):1-ease(clamp((t-.57)/.43,0,1));
      if(t>=1)this.blinkStart=null;
    }
    if(this.sweep){
      const {begin,duration,from,to}=this.sweep;
      const t=clamp((time-begin)/duration,0,1);
      if(this.playing){
        const v=from+(to-from)*t;
        const i=Math.floor(v);
        this.level=i+ease(clamp((v-i-.12)/.76,0,1));
      }else this.level=from+(to-from)*ease(t);
      if(t>=1){
        this.level=to;
        if(this.playing)this.stage.change(poses[4],580);
        this.sweep=null;this.playing=false;
        this.setPlay(false);
      }
      this.info();
    }
    const goal=this.posture?1:0;
    const gazeMoving=this.gaze!==goal;
    if(gazeMoving)this.gaze=reduced()?goal:this.gaze+clamp(goal-this.gaze,-dt/500,dt/500);
    return this.sweep||this.blinkStart!=null||gazeMoving;
  }
  info(force=false){
    const lens=this.windowTool?.target;
    const n=lens||Math.round(this.level),shown=layers[n];
    const start=Math.floor(this.level),frac=this.level-start;
    const changed=this.lastLayer!==n || this.lastPart!==this.selection || this.lastReady!==this.ready;
    if(force||changed){
      this.lastLayer=n;this.lastPart=this.selection;this.lastReady=this.ready;
      const prev=this.note.contains(document.activeElement)?document.activeElement:null;
      this.note.innerHTML=details(this,n);
      const same=prev?.dataset.f?this.note.querySelector('[data-f="'+prev.dataset.f+'"]'):
        prev?.dataset.side?this.note.querySelector('[data-side="'+prev.dataset.side+'"]'):null;
      same?.focus({preventScroll:true});
      this.all('[data-layer]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.layer)===n)));
      this.hint.textContent=lens?'Move the circle · Tap inside to select':this.selection?(this.solo?'Isolated structure':'Highlighted through surrounding tissue'):
        n===0?'Drag to turn · Tap the face to look beneath':n===4?'Drag to turn · Scroll or pinch to zoom':'Drag to turn · Tap a structure';
      this.hint.hidden=!this.ready;
      this.$('.face-closeups').hidden=!this.ready||!!this.selection;
      this.root.dataset.layer=shown[0];
      this.root.dataset.focus=String(!!this.selection);
      this.root.dataset.solo=String(this.solo);
    }
    this.windowTool.controls(this.ready&&!this.selection&&!this.playing&&!frac&&n<5);
    this.range.value=String(lens?(this.windowTool.size-.12)/.08:n>4?2:this.level);
    this.range.style.setProperty('--amount',(+this.range.value*25)+'%');
    const split=frac>.001 && frac<.999 && this.level<4;
    const words=lens?'Window diameter '+Math.round(this.windowTool.size*200)+'%':split?layers[start][1]+' to '+layers[start+1][1]+', '+Math.round(frac*100)+'%':shown[1];
    this.range.setAttribute('aria-valuetext',words);
    this.seam.hidden=!split;
    const edge=this.$('.face-edge');
    edge.hidden=!split;
    if(split){
      this.seam.style.left=(100-frac*100)+'%';
      this.seam.setAttribute('aria-valuenow',String(Math.round((1-frac)*100)));
      this.seam.setAttribute('aria-valuetext',words);
      edge.firstElementChild.textContent=layers[start][1];
      edge.lastElementChild.textContent=layers[start+1][1];
    }
  }
  select(id,side='both',solo=false,ms=420){
    if(!this.ready || !this.head.objects.has(id)||!Object.hasOwn(this.glossary,id))return;
    this.stop();
    const parts=this.head.group(id);
    const type=parts[0].userData.type;
    const {crowns,posture}=this;
    this.clear();
    this.posture=posture&&type==='orbit';
    this.crowns=crowns&&type==='dental';
    this.selection=id;
    this.side=parts.length===2 && ['left','right'].includes(side)?side:'both';
    this.solo=solo;
    this.level=naturalLayer[type];
    this.stage.change(this.head.inspect(id,this.side,solo),ms);
    if(this.active&&matchMedia('(max-width:900px)').matches && !this.expanded && ms)
      this.root.scrollIntoView({block:'start',behavior:'instant'});
    this.info(true);
    if(this.inspector)this.inspector.select(id,this.side);
  }
  tapped(e,inside){
    if(!this.ready || this.playing)return;
    if(this.windowTool.target&&!inside){this.windowTool.tap(e);return}
    if(this.selection){
      this.choose(this.level);return;
    }
    const m=this.head.pick(e,inside||this.level,this.crowns);
    if(!m)return;
    const name=nameOf(m);
    const side=m.name.split('_')[0];
    this.select(name,side);
  }
  expand(on){
    if(this.expanded===on)return;
    this.expanded=on;
    document.documentElement.classList.toggle('face-full',on);
    const btn=this.$('[data-f="expand"]');
    btn.setAttribute('aria-pressed',String(on));
    btn.setAttribute('aria-label',on?'Return to page':'Expand viewer');
    btn.title=btn.getAttribute('aria-label');
    btn.innerHTML=icon(on?'contract':'expand');
    if(on)this.root.scrollTop=0;
    this.stage?.request();
  }
  bind(){
    const adjust=v=>this.windowTool.target?this.windowTool.setSize(v):this.scrub(v);
    this.range.addEventListener('input',()=>adjust(+this.range.value));
    this.range.addEventListener('keydown',e=>{
      const d=e.key==='ArrowRight'||e.key==='ArrowUp'?1:e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:0;
      if(!d)return;
      e.preventDefault();
      adjust(+this.range.value+d*(e.shiftKey ? .5 : .1));
    });
    let seamBase=null;
    const move=e=>{
      if(seamBase==null)return;
      const box=this.stage.canvas.getBoundingClientRect();
      this.scrub(seamBase+clamp(1-(e.clientX-box.left)/box.width,.003,.997));
    };
    this.seam.addEventListener('pointerdown',e=>{
      this.stop();seamBase=Math.floor(this.level);
      this.seam.setPointerCapture(e.pointerId);
    });
    this.seam.addEventListener('pointermove',move);
    this.seam.addEventListener('lostpointercapture',()=>{
      if(seamBase==null)return;
      seamBase=null;
      if(Math.abs(this.level-Math.round(this.level))<.04)this.scrub(Math.round(this.level));
    });
    this.seam.addEventListener('keydown',e=>{
      if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const lo=Math.floor(this.level);
      const x=e.key==='Home'?lo+1:e.key==='End'?lo:this.level+(e.key==='ArrowLeft' ? .05 : -.05);
      this.scrub(clamp(x,lo,lo+1));
      if(this.seam.hidden)this.range.focus({preventScroll:true});
    });
    this.root.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const d=b.dataset;
      if(d.layer!=null)this.choose(+d.layer);
      else if(d.select){
        this.sheet.close();this.select(d.select);
        if(this.root.getBoundingClientRect().top<0)this.root.scrollIntoView({block:'start'});
        this.$('[data-f="isolate"]')?.focus({preventScroll:true});
      }
      else if(d.side)this.select(this.selection,d.side,this.solo);
      else if(d.yaw!=null){
        this.stop();
        this.stage.change({yaw:Number(d.yaw),pitch:0});
      }
      else if(d.f)this.action(d.f);
    });
    document.addEventListener('keydown',e=>{
      if(!this.active||this.sheet.open||e.defaultPrevented)return;
      if(e.key==='Escape'){
        if(this.windowTool.target){
          this.aperture();
          this.windowTool.key.focus({preventScroll:true});
        }else if(this.expanded)this.expand(false);
        else if(this.selection)this.choose(this.level);
        else this.stop();
      }
      if(this.expanded&&e.key==='Tab'){
        const items=this.all('button:enabled, input:enabled, a[href], [tabindex="0"]').filter(el=>el.getClientRects().length);
        const index=items.indexOf(document.activeElement);
        if(index===-1||(!e.shiftKey && index===items.length-1)||(e.shiftKey&&index===0)){
          e.preventDefault();items[e.shiftKey?items.length-1:0]?.focus();
        }
      }
    });
  }
  async action(k){
    if(k==='retry'){this.requestData();return}
    if(k==='reset'){this.reset();return}
    if(k==='link'){this.link();return}
    if(k==='expand'){this.expand(!this.expanded);return}
    if(k==='in'||k==='out'){this.stage.zoom(k==='in'?1.2:1/1.2);return}
    if(!this.ready)return;
    switch(k){
      case 'window':this.aperture();return;
      case 'whole':{
        const layer=this.windowTool.target;
        this.windowTool.stop();
        this.level=layer;
        this.choose(layer);this.windowTool.key.focus({preventScroll:true});
        return;
      }
      case 'play':this.startPlay();return;
      case 'blink':
        if(!this.expanded)this.root.scrollIntoView({block:'start',behavior:'instant'});
        this.stop();
        this.blinkStart=performance.now();
        break;
      case 'find':
        this.stop();
        this.sheet.showModal();
        this.sheet.querySelector('input').focus();
        break;
      case 'close':this.sheet.close();break;
      case 'clear':this.choose(this.level);this.$('[data-f="find"]').focus({preventScroll:true});break;
      case 'return':this.choose(0);break;
      case 'arch':this.crowns=!this.crowns;this.info(true);break;
      case 'half':
        this.scrub(Math.min(3,Math.round(this.level))+.5);
        this.stage.change({...poses[Math.floor(this.level)],cx:2.5,yaw:0,pitch:0},300);
        if(!this.expanded)this.root.scrollIntoView({block:'start',behavior:'instant'});
        break;
      case 'posture':
        this.posture=!this.posture;this.info(true);break;
      case 'isolate':
        this.solo=!this.solo;this.reset();this.info(true);break;
      case 'locate':{
        this.expand(false);
        const inspect=await this.innerPromise;
        if(this.selection)inspect?.select(this.selection,this.side,true);
        const heading=document.querySelector('#face-fit-title');
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'start',behavior:reduced()?'instant':'smooth'});
        break;
      }
    }
    this.stage.request();
  }
}
