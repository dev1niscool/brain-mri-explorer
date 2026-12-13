import {readSplit,writeSplit,updateSplitLabels} from './atlas-split.js?v=1';
import {Exhibit,defaults,preset} from './atlas-scene.js?v=3';
import {sceneFromHash,regionFromSlug,sceneRoutes,modes,examples} from './atlas-regions.js?v=3';
import {mount,controls,instrument,updatePosition} from './atlas-controls.js?v=3';
import {tourScenes,tourFrame,duration} from './atlas-tour.js?v=3';
import {announce,icon} from './studio-kit.js?v=2';
import {Shutter} from './atlas-reveal.js?v=2';
import {Score} from './atlas-audio.js?v=2';

const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const lerp=(a,b,t)=>a+(b-a)*t;
const transitions=matchMedia('(prefers-reduced-motion: no-preference)');
const rootElement=document.documentElement;
const cleanRound=n=>Math.round(n*10)/10;
const cameraAngles={front:[90,0],back:[-90,0],left:[0,0],right:[180,0],top:[-90,90],base:[90,-90]};
const timecode=s=>'0:'+String(Math.floor(s)).padStart(2,'0');
const fragmentOf=state=>state.mode==='anatomy'?'region-'+state.region:sceneRoutes[modes.findIndex(m=>m[0]===state.mode)];

// Strict allowlist. Links contain only public scene controls.
export function sceneFor(fragment){
  const [route,query]=fragment.split('?');
  const mode=sceneFromHash(route)||'surface';
  const params=new URLSearchParams(query),s={...defaults(),mode};
  const number=(key,base,low,high)=>{
    const n=Number(params.get(key));
    return params.has(key)&&Number.isFinite(n)?clamp(n,low,high):base;
  };
  if(route.startsWith('region-')&&regionFromSlug(route.slice(7)))s.region=route.slice(7);
  if(mode==='split')readSplit(s,params,number);
  if(mode==='ripple'){
    const pair=params.get('path');
    if(Object.hasOwn(examples,pair))s.pair=pair;
    if(['a','b'].every(k=>/^\d{1,6}$/.test(params.get(k)))){
      s.pair='custom';s.a=Number(params.get('a'));s.b=Number(params.get('b'));
    }
  }
  if(params.get('model')==='print')s.source='print';
  if(mode==='surface'&&s.source==='surface')s.reveal=number('inside',.43,0,1);
  if(params.get('contrast')==='t2')s.key='t2';
  s.isolate=params.get('solo')==='1'&&!regionFromSlug(s.region).outer;
  s.shell=params.get('shell')!=='0';
  s.separate=number('split',s.separate,0,1);
  s.level=number('level',s.level,4,25);
  s.slice=Math.round(number('slice',s.slice+1,5,26))-1;
  s.spread=params.get('stack')==='1';
  s.palette=params.get('palette')==='1'?1:0;
  const angle=params.has('yaw')?{
    yaw:number('yaw',27,-360,360),pitch:number('pitch',16,mode==='layers'?7:-90,90),
    zoom:number('zoom',1,.55,3.2)
  }:{};
  return {s,angle};
}
export function viewLink(s,cam){
  const url=new URL(location.pathname,location.origin);
  const params=new URLSearchParams();
  if(s.mode==='surface'&&s.source==='print')params.set('model','print');
  if(s.mode==='surface'&&s.source==='surface')params.set('inside',s.reveal.toFixed(3));
  if(s.mode==='layers'||s.mode==='signal'){
    params.set('contrast',s.key);
    if(s.mode==='layers'){
      params.set('slice',s.slice+1);if(s.spread)params.set('stack',1);
    } else {
      params.set('level',cleanRound(s.level));params.set('palette',s.palette);
    }
  }
  if(s.mode==='split')writeSplit(s,params);
  if(s.mode==='ripple'){
    if(s.pair==='custom'){params.set('a',s.a);params.set('b',s.b)}
    else params.set('path',s.pair);
  }
  if(s.mode==='anatomy'){
    params.set('split',s.separate.toFixed(2));
    if(s.isolate)params.set('solo','1');
    if(!s.shell)params.set('shell','0');
  }
  params.set('yaw',cleanRound(cam.yaw%360));
  params.set('pitch',cleanRound(cam.pitch));
  params.set('zoom',cam.zoom.toFixed(2));
  url.hash=fragmentOf(s)+'?'+params;
  return url.href;
}
export function fallback(root,message='This browser could not render the interactive model.'){
  const warning=root.querySelector('.atlas-warning');
  root.querySelector('.atlas-notice').hidden=true;
  root.querySelector('.atlas-viewport').style.background='url("./public/data/atlas/still.webp") no-repeat center / contain';
  root.setAttribute('aria-busy','false');
  root.dataset.unavailable='true';
  root.querySelector('#atlas-canvas').hidden=true;
  warning.querySelector('p').textContent=message+' Showing a still view.';
  warning.hidden=false;
  warning.querySelector('button').onclick=()=>location.reload();
  rootElement.dataset.frame='fallback';
}

export class Atlas {
  constructor(root){
    this.root=root;
    this.q=selector=>root.querySelector(selector);
    this.canvas=this.q('#atlas-canvas');
    this.state=null;this.revision=0;this.active=false;this.spinning=false;
    this.touches=new Map();
    mount(root);
    this.shutter=new Shutter(this);
    window.addEventListener('atlas-arrival',e=>{
      const state=this.state;
      if(!state||!this.active)return;
      if(e.detail.smooth&&state.mode==='surface'&&state.reveal&&transitions.matches){
        const stopAt=state.reveal;
        state.reveal=0;
        this.shutter.animate(stopAt,true);
      }
      this.request();
    },{once:true});
    this.exhibit=new Exhibit(this.canvas);
    this.bind();
    this.fitSize();
    this.visible=true;
    this.resize=new ResizeObserver(()=>this.fitSize());
    this.resize.observe(this.canvas);
    this.intersection=new IntersectionObserver(entries=>{
      this.visible=entries[0].isIntersecting;
      if(!this.visible)this.pauseMedia();else this.request();
    });
    this.intersection.observe(this.canvas);
  }
  fitSize(){
    if(!this.canvas.clientWidth||!this.canvas.clientHeight)return;
    const {clientWidth:w,clientHeight:h}=this.canvas;
    const density=Math.min(devicePixelRatio||1,2.25,Math.sqrt(2050000/(w*h)));
    const width=Math.round(w*density),height=Math.round(h*density);
    if(this.canvas.width!==width||this.canvas.height!==height){
      this.canvas.width=width;this.canvas.height=height;
      this.unpin();this.request();
    }
  }
  activate(on,fragment='brain2print'){
    this.active=on;
    if(!on){
      this.pauseMedia();
      if(this.tour)this.endTour();
      this.full(false);
      this.lastTime=null;
      return;
    }
    this.fitSize();
    if(!this.state||this.route!==fragment){
      const {s,angle}=sceneFor(fragment);
      this.route=fragment;
      this.load(s,{angle,reset:true,transition:!!this.state});
    }else this.request();
  }
  setStatus(message) {
    const notice=this.q('.atlas-notice');
    notice.hidden=!message;
    if(message)notice.firstElementChild.textContent=message;
    this.root.setAttribute('aria-busy',String(!!message));
  }
  async load(s,{angle,reset=false,transition=false}={}){
    const version=++this.revision;
    if(this.tour)this.endTour();
    this.stopPlayback();this.unpin();
    const was=this.state;
    const switching=was&&was.mode!==s.mode;
    this.shutter.motion=null;
    this.folding=null;
    this.wipe=null;
    this.q('.atlas-warning').hidden=true;
    this.setStatus(!was?'Preparing 3D…':s.mode==='anatomy'?'Preparing structures…':'Preparing view…');
    try{
      await this.exhibit.prepare(s,(n,size)=>{
        if(version!==this.revision||rootElement.dataset.frame)return;
        rootElement.dataset.transfer=size>n?Math.round(n/1024)+' / '+Math.ceil(size/1024)+' KB':'Rendering…';
      });
      if(version!==this.revision)return;
      this.state=s;
      if(reset||!this.cam){
        const next={...this.exhibit.fit(s),...angle};
        this.move(next,transition?660:0);
        this.q('.atlas-direction select').value='default';
      }else this.move(this.exhibit.fit(s,{...this.cam}),transition?380:0);
      controls(this.root,s,this.exhibit);
      if(s.mode==='ripple'&&transitions.matches&&this.active)this.pulse(switching?620:60);
      if(s.mode==='split'){
        const entering=was?.mode!=='split';
        if(entering && !Number.isFinite(angle?.yaw) && s.side==='both' && s.splitType!=='mri' && s.aperture===1 && transitions.matches && this.active){
          s.aperture=0;
          this.foldTo(1,switching?280:110);
        }
      }
      if(transitions.matches&&switching&&this.active){
        const direction=modes.findIndex(m=>m[0]===s.mode)-modes.findIndex(m=>m[0]===was.mode);
        this.wipe={start:performance.now(),prior:was,dir:Math.sign(direction),t:0};
        this.root.querySelector('#interactive-brain').animate([
          {transform:'translateY(22%)',opacity:.16},{transform:'translateY(0)',opacity:1}
        ],{duration:440,easing:'cubic-bezier(.17,.82,.16,1)'});
      }
      this.fitSize();
      this.setStatus('');
      if(!this.active)return;
      this.paint();
      if(!rootElement.dataset.frame){
        await this.exhibit.renderer.presented();
        if(version===this.revision)rootElement.dataset.frame='ready';
      }
    }catch(error){
      if(version!==this.revision)return;
      console.error('Atlas view unavailable',error);
      this.setStatus('');
      if(!was){fallback(this.root);return}
      this.state=was;
      this.retry={s,angle,reset,transition};
      controls(this.root,was,this.exhibit);
      const warning=this.q('.atlas-warning');
      warning.querySelector('p').textContent='Could not load that view. The previous scene is still available.';
      warning.hidden=false;
      this.request();
    }
  }
  move(next,ms=450){
    this.unpin();
    if(!this.cam||!transitions.matches||!ms){
      this.cam=next;this.motion=null;
    }else{
      const from={...this.cam};
      const wrap=Math.round((from.yaw-next.yaw)/360)*360;
      this.motion={from,to:{...next,yaw:next.yaw+wrap},ms,start:performance.now()};
    }
    this.request();
  }
  request(){
    if(this.queued||!this.active||!this.visible||!this.state||document.hidden)return;
    this.queued=requestAnimationFrame(now=>{
      this.queued=null;
      if(!this.active||!this.visible||document.hidden)return;
      const dt=this.lastTime?clamp(now-this.lastTime,0,75):0;
      this.lastTime=now;
      if(this.tour){
        if(!this.tour.paused)this.tour.pos=(now-this.tour.start)/1000;
        if(this.tour.pos>=duration&&!this.tour.paused){this.endTour();return}
      }else if(this.motion){
        const {from,to,start,ms}=this.motion;
        const progress=clamp((now-start)/ms,0,1);
        const t=1-Math.pow(1-progress,3);
        for(const axis of ['yaw','pitch','span','zoom'])this.cam[axis]=lerp(from[axis],to[axis],t);
        this.cam.center=from.center.map((v,i)=>lerp(v,to.center[i],t));
        if(progress===1)this.motion=null;
      }else if(this.spinning)this.cam.yaw+=dt*.013;
      if(this.wipe){
        const dt=clamp((now-this.wipe.start)/735,0,1);
        this.wipe.t=dt*dt*(3-2*dt);
        if(dt>=1)this.wipe=null;
      }
      if(this.folding && this.state.mode==='split'){
        const {start,from,to,ms}=this.folding;
        const x=clamp((now-start)/ms,0,1);
        this.state.aperture=lerp(from,to,x*x*(3-2*x));
        if(x>=1)this.folding=null;
        updatePosition(this.root,this.state);
      }
      if(this.emission&&this.state.mode==='ripple'){
        const elapsed=this.emission.elapsed+=dt;
        this.state.wave=elapsed<0?-100:elapsed*.092;
        if(this.state.wave>this.state.trace.maximum+70)this.endPulse();
      }
      this.shutter.tick(now);
      if(this.score&&Number.isFinite(this.score.start)){
        const pos=this.score.position;
        this.state.level=4+Math.min(21,pos);
        if(pos>22.4)this.stopPlayback();
        if(this.note!==Math.round(this.state.level)){
          this.note=Math.round(this.state.level);
          updatePosition(this.root,this.state);
        }
      }
      this.paint();
      if(this.motion||this.folding||this.emission||this.wipe||this.spinning||this.score||this.tour&&!this.tour.paused)this.request();
    });
  }
  paint(){
    clearTimeout(this.pinTimer);
    if(!this.active||!this.state||this.root.dataset.unavailable)return;
    if(this.tour){
      const sample=tourFrame(this.tour.pos);
      this.exhibit.draw(sample.state,sample.camera);
      this.canvas.style.opacity=.15+.85*sample.opacity;
      if(this.lastCaption!==sample.heading){
        this.q('.atlas-subtitle b').textContent=sample.heading;
        this.q('.atlas-subtitle span').textContent=sample.caption;
        this.lastCaption=sample.heading;
      }
      this.q('.atlas-now input').value=Math.round(this.tour.pos*10);
      this.q('.atlas-now output').textContent=timecode(this.tour.pos);
      return;
    }
    // Keep the shell closed behind the last film frame. The divider opens
    // only once the live renderer has actually presented the matching pose.
    const rendering=rootElement.hasAttribute('data-projecting')?{...this.state,reveal:0}:this.state;
    const c=this.exhibit.draw(rendering,this.cam,{transition:this.wipe});
    this.shutter.update(c);
    instrument(this.root,c);
    updateSplitLabels(this.root,this.state,c);
    if(this.state.mode==='ripple')this.exhibit.ripple.labels(this.root,this.state,c);
    if(this.state.mode==='split'){
      const word=c.w[1]>.02?'Inside':'Outside';
      const caption=this.q('[data-action="turn"] span');
      if(caption.textContent!==word)caption.textContent=word;
    }
    const pin=this.q('.atlas-pin');
    pin.hidden=true;
    if(this.state.mode==='anatomy'&&!this.wipe&&!this.spinning&&!this.motion&&
      !this.state.isolate&&!regionFromSlug(this.state.region).outer){
      const scene=this.state;
      this.pinTimer=setTimeout(()=>{
        if(!this.active||this.state!==scene||this.tour||this.exhibit.renderer.cam!==c)return;
        const p=this.exhibit.anchor(scene,c);
        if(!p)return;
        const [x,y]=[p[0]/c.width,p[1]/c.height];
        if(x<.06||x>.94||y<.07||y>.93)return;
        pin.style.left=x*100+'%';pin.style.top=y*100+'%';
        pin.dataset.side=x>.5?'left':'right';
        pin.querySelector('span').textContent=regionFromSlug(scene.region).name;
        pin.hidden=false;
      },90);
    }
  }
  foldTo(value,delay=0){
    this.spin(false);
    const s=this.state;
    if(!transitions.matches){
      s.aperture=value;
      this.folding=null;
      updatePosition(this.root,s);
    }else{
      this.folding={from:s.aperture,to:value,start:performance.now()+delay,ms:1000};
    }
    this.request();
  }

  pulse(delay=0){
    if(this.state?.mode!=='ripple')return;
    this.emission={elapsed:-delay};
    this.state.wave=-100;
    const button=this.q('[data-action="pulse"]');
    button.innerHTML=icon('stop')+'<span>Stop wave</span>';
    this.request();
  }
  endPulse(){
    if(!this.emission)return;
    this.emission=0;
    if(this.state)this.state.wave=-100;
    this.q('[data-action="pulse"]').innerHTML=icon('play')+'<span>Send a wave</span>';
    this.request();
  }
  unpin(){this.q('.atlas-distance').hidden=true}
  spin(on){
    this.spinning=on;this.q('[data-action="spin"]').setAttribute('aria-pressed',on);
    this.unpin();this.request();
  }
  manual(){
    this.spin(false);this.motion=null;this.wipe=null;
    this.folding=null;
    this.q('.atlas-direction select').value='default';
  }
  zoom(k){
    this.manual();
    this.cam.zoom=clamp(k*this.cam.zoom,.55,3.2);this.request();
  }
  rotate(dx,dy){
    this.manual();
    this.cam.yaw+=dx;
    this.cam.pitch=clamp(this.cam.pitch+dy,this.state.mode==='layers'?7:-90,90);
    this.request();
  }
  orient(name){
    this.spin(false);
    const p=this.exhibit.fit(this.state);
    const [yaw,pitch]=cameraAngles[name]||[p.yaw,p.pitch];
    this.move({...p,yaw,pitch:this.state.mode==='layers'?Math.max(pitch,7):pitch});
    this.q('.atlas-direction select').value=name;
  }
  reset(){
    this.stopPlayback();this.orient('default');
  }
  chooseRegion(region){
    this.spin(false);
    const s={...this.state,region,isolate:false};
    const frag=fragmentOf(s);
    if(this.route!==frag)history.replaceState(history.state,'','#'+frag);
    this.route=frag;
    const outer=regionFromSlug(s.region).outer||regionFromSlug(this.state.region).outer;
    const rear=region.startsWith('cerebellar');
    this.load(s,{reset:outer||rear||this.state.isolate,transition:true});
  }
  hit(event){
    const box=this.canvas.getBoundingClientRect();
    const x=(event.clientX-box.left)/box.width, y=(event.clientY-box.top)/box.height;
    if(x<0||x>=1||y<0||y>=1)return;
    const item=this.exhibit.pick(this.state,this.cam,x*this.canvas.width,y*this.canvas.height);
    if(item==null)return;
    if(this.state.mode==='ripple'){
      const s=this.state;
      const next=s.marker==='a'?'b':'a';
      if(item===s[next]){announce('Choose two different spots');return}
      this.endPulse();
      s[s.marker]=item;
      s.marker=next;s.pair='custom';
      this.exhibit.ripple.measure(this.exhibit.data.surface[0],s);
      controls(this.root,s,this.exhibit);
      if(transitions.matches)this.pulse();
      this.request();
      return;
    }
    if(this.state.mode==='split'){
      const side=this.state.side==='both'?item:'both';
      this.load({...this.state,side,aperture:1},{reset:true,transition:false});
      return;
    }
    if(this.state.mode==='surface'){
      location.hash='region-'+item.slug;
      return;
    }
    if(this.state.mode==='anatomy'){
      if(item.slug!==this.state.region)this.chooseRegion(item.slug);
      return;
    }
    const pin=this.q('.atlas-distance');
    pin.textContent='≈ '+item.toFixed(1)+' mm';
    this.q('.edge-value').textContent='Largest offset '+pin.textContent;
    pin.style.left=clamp(x*100,12,88)+'%';
    pin.style.top=clamp(y*100,9,96)+'%';
    pin.hidden=false;
  }
  stopPlayback(){
    this.endPulse();
    if(this.sweep){
      clearInterval(this.sweep);this.sweep=0;
      this.q('[data-action="sweep"]').innerHTML=icon('play')+'<span>Play stack</span>';
    }
    if(this.score){
      this.score.stop();this.score=null;
      this.q('[data-action="listen"]').innerHTML=icon('sound')+'<span>Play the scan</span>';
    }
  }
  pauseMedia(){
    this.stopPlayback();this.spin(false);
    if(this.tour&&!this.tour.paused)this.toggleTour();
    this.lastTime=null;
  }
  async music(){
    if(this.score){this.stopPlayback();return}
    const score=this.score=new Score();
    try{
      await score.open();
      if(this.score!==score){score.stop();return}
      this.note=null;
      this.q('[data-action="listen"]').innerHTML=icon('stop')+'<span>Stop sound</span>';
      score.play(this.exhibit.sources[this.state.key].score);
      this.request();
    }catch{
      if(this.score===score)this.stopPlayback();
      announce('Audio is unavailable. You can move the light plane by hand.');
    }
  }
  playStack(){
    if(this.sweep){this.stopPlayback();return}
    const button=this.q('[data-action="sweep"]');
    button.innerHTML=icon('pause')+'<span>Pause</span>';
    this.sweep=setInterval(()=>{
      this.state.slice=this.state.slice>=25?4:this.state.slice+1;
      updatePosition(this.root,this.state);this.request();
    },365);
  }
  full(on){
    if(Boolean(this.root.hasAttribute('data-wide'))===on)return;
    this.root.toggleAttribute('data-wide',on);
    rootElement.toggleAttribute('data-atlas-wide',on);
    const b=this.q('[data-action="expand"]');
    const label=on?'Exit expanded view':'Expand view';
    b.innerHTML=icon(on?'contract':'expand');
    b.dataset.tip=label;b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',on);
    for(const el of document.querySelectorAll('main,header.site-header,footer.site-footer,body>.skip-link')){
      if(el.tagName!=='MAIN')el.inert=on;
    }
    for(const el of this.root.parentElement.children)if(el!==this.root)el.inert=on;
    this.fitSize();
  }
  async playTour(){
    this.pauseMedia();
    const version=++this.revision;
    this.setStatus('Preparing the tour…');
    try{
      await Promise.all(tourScenes.map(s=>this.exhibit.prepare(s)));
      if(version!==this.revision||!this.active)return;
      this.motion=null;
      this.wipe=null;
      this.shutter.motion=null;
      this.tour={start:performance.now(),pos:0,paused:false,wide:this.root.hasAttribute('data-wide')};
      this.full(true);
      this.root.setAttribute('data-tour','');
      this.q('.atlas-now').hidden=false;
      this.q('.atlas-now [data-action="pauseTour"]').focus({preventScroll:true});
      this.q('.atlas-now [data-action="pauseTour"]').innerHTML=icon('pause');
      this.fitSize();this.request();
    }catch(error){
      console.error('Tour unavailable',error);
      announce('The tour could not load. Explore the scenes individually or try again.');
    }finally{if(version===this.revision)this.setStatus('')}
  }
  toggleTour(){
    if(!this.tour)return;
    const t=this.tour;
    t.paused=!t.paused;
    if(!t.paused)t.start=performance.now()-t.pos*1000;
    const b=this.q('[data-action="pauseTour"]');
    b.innerHTML=icon(t.paused?'play':'pause');
    b.dataset.tip=t.paused?'Resume tour':'Pause tour';
    b.setAttribute('aria-label',b.dataset.tip);
    this.request();
  }
  endTour(){
    if(!this.tour)return;
    this.root.removeAttribute('data-tour');
    this.q('.atlas-now').hidden=true;
    this.canvas.style.opacity='';
    this.full(this.tour.wide);this.tour=null;
    this.lastCaption=null;
    if(this.active)this.q('[data-action="tour"]').focus({preventScroll:true});
    this.fitSize();this.request();
  }
  async action(key){
    if(!this.state)return;
    const s=this.state;
    switch(key){
      case 'plus':this.zoom(1.18);break;
      case 'minus':this.zoom(1/1.18);break;
      case 'reset':this.reset();break;
      case 'top':this.orient('top');break;
      case 'spin':this.spin(!this.spinning);break;
      case 'expand':this.full(!this.root.hasAttribute('data-wide'));break;
      case 'pulse':this.emission?this.endPulse():this.pulse();break;
      case 'unfold':{
        const direction=this.folding ? 1-this.folding.to : s.aperture<.5?1:0;
        const rotateBack=Math.abs(this.exhibit.renderer.cam.w[1]+1)>.0001;
        this.orient('default');
        this.foldTo(direction,rotateBack?450:0);
        break;
      }
      case 'turn':{
        this.spin(false);
        this.orient(this.exhibit.renderer.cam.w[1]>.02?'default':'front');
        break;
      }
      case 'reveal':{
        if(s.source!=='surface')return;
        if(!this.exhibit.data.inner){
          await this.load({...s,reveal:.43});
          if(!this.exhibit.data.inner)announce('The internal model could not load. Try again.');
        } else this.shutter.animate(s.reveal>.01?0:.43,transitions.matches);
        break;
      }
      case 'copy':{
        const link=viewLink(s,this.cam);
        try{await navigator.clipboard.writeText(link);announce('Link to this view copied')}
        catch{window.prompt('Copy this view link',link)}
        break;
      }
      case 'camera':{
        this.pauseMedia();
        const {openPoster}=await import('./atlas-poster.js?v=3');
        openPoster(this.exhibit,{...s},{...this.cam});
        break;
      }
      case 'isolate':this.spin(false);await this.load({...s,isolate:!s.isolate},{reset:true,transition:true});break;
      case 'shell':s.shell=!s.shell;controls(this.root,s,this.exhibit);this.request();break;
      case 'inspect':{
        this.pauseMedia();
        const {setupInspector}=await import('./scan-inspector.js?v=3');
        if(this.active&&this.state===s)setupInspector(this.exhibit.records)(regionFromSlug(s.region).label);
        break;
      }
      case 'retry':
        if(this.retry)await this.load(this.retry.s,this.retry);
        break;
      case 'sweep':this.playStack();break;
      case 'listen':await this.music();break;
      case 'compare':location.hash='contrast?left='+s.key+'&slice='+(s.slice+1);break;
      case 'tour':await this.playTour();break;
      case 'pauseTour':this.toggleTour();break;
      case 'endTour':this.endTour();break;
    }
  }
  bind(){
    const field=this.canvas;
    this.q('.atlas-direction select').addEventListener('change',event=>this.orient(event.target.value));
    this.q('#atlas-region').addEventListener('change',event=>this.chooseRegion(event.target.value));
    this.root.addEventListener('click',e=>{
      if(e.target.closest('[data-project-film]')){this.pauseMedia();this.spin(false);return}
      const action=e.target.closest('[data-action]')?.dataset.action;
      if(action){
        this.action(action).catch(error=>{
          console.error('Viewer control unavailable',error);
          announce('Could not open that tool. Please try again.');
        });
        return;
      }
      const b=e.target.closest('[data-set]');
      if(!b||!this.state)return;
      const {set,value}=b.dataset;
      const current=this.state[set];
      if(String(current)===value&&set!=='pair')return;
      const parsed=typeof current==='number'?Number(value):typeof current==='boolean'?value==='true':value;
      const next={...this.state,[set]:parsed};
      if(set==='marker'){
        this.state.marker=value;
        controls(this.root,this.state,this.exhibit);
        return;
      }
      if(set==='pair'){
        this.spin(false);
        next.marker='a';
        this.load(next,{reset:true,transition:true});
        return;
      }
      if(set==='side'||set==='splitType'){
        this.spin(false);
        if(set==='side'||next.splitType==='mri')next.aperture=1;
        this.load(next,{reset:true,transition:false});
        return;
      }
      if(set==='source'&&parsed==='surface'&&!this.exhibit.data.inner)next.reveal=.43;
      this.load(next,{reset:set==='spread',transition:set==='spread'});
    });
    this.root.addEventListener('input',e=>{
      if(this.tour&&e.target.matches('.atlas-now input')){
        this.tour.pos=Number(e.target.value)/10;
        this.tour.start=performance.now()-this.tour.pos*1000;this.request();
      }
      const key=e.target.dataset.input;
      if(!key||!this.state)return;
      this.stopPlayback();this.motion=null;
      const val=Number(e.target.value);
      if(key==='aperture'){
        this.spin(false);
        this.folding=null;
        // The slider moves along the back-to-inside opening path.
        this.cam={...preset(this.state),zoom:this.cam.zoom};
      }
      this.state[key]=key==='separate'||key==='aperture'?val/100:key==='depth'?val:val-1;
      if(key==='separate')this.cam=this.exhibit.fit(this.state,this.cam);
      updatePosition(this.root,this.state);this.request();
    });
    const distance=()=>{
      const [a,b]=this.touches.values();
      return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    };
    field.addEventListener('pointerdown',e=>{
      if(!this.state||e.button!==0||this.tour)return;
      field.focus({preventScroll:true});field.setPointerCapture(e.pointerId);
      this.manual();
      this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      this.tap=this.touches.size===1?[e.clientX,e.clientY]:null;
      if(this.touches.size===2)this.gap=distance();
      field.classList.add('dragging');
    });
    field.addEventListener('pointermove',e=>{
      const p=this.touches.get(e.pointerId);
      if(!p||!this.state||this.tour)return;
      const dx=e.clientX-p.x,dy=e.clientY-p.y;
      p.x=e.clientX;p.y=e.clientY;
      if(this.tap&&Math.hypot(p.x-this.tap[0],p.y-this.tap[1])>4)this.tap=null;
      if(this.touches.size>=2){
        const newGap=distance();this.zoom(newGap/this.gap);this.gap=newGap;
      }else if(!this.tap){
        const speed=206/Math.max(315,Math.min(field.clientWidth,field.clientHeight));
        this.rotate(dx*speed,dy*speed);
      }
    });
    const release=e=>{
      if(this.touches.has(e.pointerId)&&this.tap&&e.type==='pointerup')this.hit(e);
      this.tap=null;this.touches.delete(e.pointerId);
      if(!this.touches.size)field.classList.remove('dragging');
    };
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])field.addEventListener(ev,release);
    field.addEventListener('wheel',e=>{
      if(!this.state||this.tour||e.metaKey)return;
      // Leave page scrolling available at both zoom limits.
      if((e.deltaY>0&&this.cam.zoom<=.56||e.deltaY<0&&this.cam.zoom>=3.19)&&!e.ctrlKey)return;
      e.preventDefault();
      const k=e.deltaMode?16:1;
      this.zoom(Math.exp(-clamp(e.deltaY*k,-170,170)*(e.ctrlKey?.009:.0017)));
    },{passive:false});
    field.addEventListener('keydown',e=>{
      if(!this.state||this.tour)return;
      if(e.key==='Enter'&&this.state.mode==='ripple'){
        e.preventDefault();
        const box=field.getBoundingClientRect();
        this.hit({clientX:box.left+box.width/2,clientY:box.top+box.height/2});
        return;
      }
      const op={ArrowLeft:()=>this.rotate(-8,0),ArrowRight:()=>this.rotate(8,0),
        ArrowUp:()=>this.rotate(0,-8),ArrowDown:()=>this.rotate(0,8),
        '+':()=>this.zoom(1.18),'=':()=>this.zoom(1.18),'-':()=>this.zoom(1/1.18),
        Home:()=>this.reset(),' ':()=>this.spin(!this.spinning)}[e.key];
      if(op){e.preventDefault();op()}
    });
    field.addEventListener('dblclick',()=>{if(this.state?.mode!=='ripple')this.reset()});
    field.addEventListener('webglcontextlost',e=>{
      e.preventDefault();this.pauseMedia();this.endTour();this.full(false);
      fallback(this.root,'The graphics session was interrupted.');
    });
    field.addEventListener('webglcontextrestored',()=>{
      this.exhibit=new Exhibit(field);
      delete this.root.dataset.unavailable;
      this.q('.atlas-viewport').style.background='';
      field.hidden=false;this.load(this.state||defaults(),{reset:true});
    });
    document.addEventListener('keydown',e=>{
      if(!this.active||document.querySelector('dialog[open]'))return;
      if(e.key==='Escape'){
        if(this.tour)this.endTour();else this.full(false);
      }
    });
    document.addEventListener('visibilitychange',()=>document.hidden?this.pauseMedia():this.request());
    window.addEventListener('pagehide',()=>this.pauseMedia());
  }
}
