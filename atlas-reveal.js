import {icon} from './studio-kit.js?v=2';

const clamp=v=>Math.min(1,Math.max(0,v));
const make=(cls,parent)=>{
  const el=document.createElement('div');
  el.className=cls;
  el.hidden=true;
  parent.append(el);
  return el;
};

export class Shutter {
  constructor(atlas) {
    this.atlas=atlas;
    const q=atlas.q;
    this.root=make('atlas-shutter',q('.atlas-viewport'));
    this.root.innerHTML=`<button type="button" role="slider" aria-valuemin="0" aria-valuemax="100"
      aria-label="Surface and internal anatomy divider" title="Drag to reveal the inside">
      <svg viewBox="0 0 24 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8">
        <path d="M8 5 3 10l5 5m8-10 5 5-5 5"/>
      </svg></button>`;
    this.button=this.root.firstElementChild;
    this.sweep=make('atlas-scan-line',q('.atlas-viewport'));
    this.toggle=q('[data-action="reveal"]');
    this.root.addEventListener('pointerdown',e=>{
      if(e.button!==0||this.id!=null)return;
      atlas.spin(false);
      this.motion=null;
      this.id=e.pointerId;
      this.root.setPointerCapture(this.id);
      this.root.classList.add('in-motion');
      this.dragStart={at:e.clientX,reveal:atlas.state.reveal};
    });
    const drag=e=>{
      if(e.pointerId===this.id){
        const {at,reveal}=this.dragStart;
        this.set(reveal-(e.clientX-at)/this.width);
      }
    };
    this.root.addEventListener('pointermove',drag);
    this.root.addEventListener('pointerup',drag);
    this.root.addEventListener('lostpointercapture',()=>{
      this.id=null;
      this.root.classList.remove('in-motion');
    });
    this.button.addEventListener('keydown',e=>{
      const delta=e.shiftKey ? .10 : .025;
      const v=atlas.state.reveal;
      const value={ArrowRight:v-delta,ArrowLeft:v+delta,ArrowUp:v-delta,ArrowDown:v+delta,
        Home:1,End:0,PageUp:v-.20,PageDown:v+.20,Enter:v ? 0 : .44,' ':v ? 0 : .44}[e.key];
      if(value!=null){
        e.preventDefault();
        this.motion=null;
        this.set(value);
      }
    });
  }
  set(value){
    const {atlas}=this;
    if(atlas.state.mode!=='surface'||atlas.state.source!=='surface')return;
    atlas.state.reveal=clamp(value);
    atlas.request();
  }
  animate(to,motion) {
    const from=this.atlas.state.reveal;
    if(!motion){this.set(to);this.motion=null;return}
    this.motion={from,to,start:performance.now(),duration:360+Math.abs(to-from)*330};
    this.atlas.request();
  }
  tick(now){
    const m=this.motion;
    if(!m)return;
    const t=clamp((now-m.start)/m.duration);
    this.set(m.from+(m.to-m.from)*t*t*(3-2*t));
    if(t>=1)this.motion=null;
  }
  update(cam) {
    const {state,canvas}=this.atlas;
    this.sweep.hidden=cam.scan==null;
    if(!this.sweep.hidden)this.sweep.style.left=100*cam.scan/cam.width+'%';
    const enabled=state.mode==='surface'&&state.source==='surface';
    this.toggle.hidden=!enabled;
    this.root.hidden=!enabled||!this.atlas.exhibit.data.inner||!this.sweep.hidden;
    if(!enabled)return;
    const v=state.reveal;
    const label=v>.01?'Whole surface':'Reveal inside';
    if(this.toggle.textContent!==label){
      this.toggle.innerHTML=icon(v>.01?'brain':'eye')+'<span>'+label+'</span>';
    }
    if(this.root.hidden)return;
    this.button.setAttribute('aria-valuenow',Math.round(100-v*100));
    this.button.setAttribute('aria-valuetext',Math.round(100-v*100)+'% surface, '+Math.round(v*100)+'% inside');
    const width=Math.min(.92,184*cam.size/cam.width);
    this.width=canvas.clientWidth*width;
    const x=clamp(.5+(.5-v)*width);
    this.root.style.left=100*Math.min(.94,Math.max(.06,x))+'%';
    this.root.classList.toggle('at-end',v<=.001||v>=.999);
  }
}
