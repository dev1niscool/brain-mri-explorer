import {layers} from './face-model.js?v=fit-2';
import {icon} from './studio-kit.js?v=2';

const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const decimal=n=>String(+n.toFixed(3));

// A screen-space aperture onto another mesh group. The two surfaces use
// one camera and the same millimetre coordinate system, even under zoom.
export class LayerWindow {
  constructor(view){
    this.view=view;
    this.target=0;
    this.x=.52;this.y=.48;this.size=.246;
    const canvas=view.$('.face-stage');
    canvas.insertAdjacentHTML('beforeend',`
      <div class="face-window" tabindex="0" role="group" hidden
         aria-label="Move the window with arrow keys. Press Enter to inspect the center or Escape to close.">
        <i aria-hidden="true">${icon('drag')}</i>
      </div>
      <button class="face-window-key" data-f="window" type="button" hidden aria-pressed="false"
              title="Look through a movable window in the skin">
        <span aria-hidden="true"></span><b>Window</b>
      </button>`);
    this.el=view.$('.face-window');
    this.key=view.$('.face-window-key');
    const narrow=matchMedia('(max-width:900px) and (orientation:portrait), (max-width:529px)');
    const positionKey=()=>{
      const host=narrow.matches?view.$('.face-title'):canvas;
      if(this.key.parentElement!==host)host.append(this.key);
    };
    positionKey();
    narrow.addEventListener('change',positionKey);
    this.bind();
  }
  start(target,x=.52,y=target===4 ? .31 : .48,size=.246){
    this.target=target;
    this.size=clamp(size,.12,.44);
    this.move(x,y);
  }
  move(x,y){
    this.x=clamp(x,.06,.94);
    this.y=clamp(y,.07,.9);
    this.view.stage.request();
  }
  change(target){
    if(!this.target)this.start(target);
    else{
      if(target===4&&this.y>.56)this.y=.34;
      this.target=target;
    }
  }
  stop(){
    this.drag=null;
    this.target=0;
    this.el.classList.remove('held');
    this.view.hint.style.opacity='';
  }
  load(p){
    const i=layers.findIndex(([key])=>key===p.get('window'));
    if(i<1||i>4)return;
    const value=k=>p.has(k)&&p.get(k)&&Number.isFinite(+p.get(k))?+p.get(k):undefined;
    this.start(i,value('wx'),value('wy'),value('size'));
  }
  save(p){
    if(!this.target)return;
    p.set('window',layers[this.target][0]);
    p.set('wx',decimal(this.x));p.set('wy',decimal(this.y));
    p.set('size',decimal(this.size));
  }
  controls(show){
    const on=!!this.target;
    this.key.hidden=!show;
    if(this.wasOn===on)return;
    this.wasOn=on;
    this.el.hidden=!on;
    this.key.setAttribute('aria-pressed',String(on));
    const text=on?'Close window':'Window';
    this.key.querySelector('b').textContent=text;
    this.key.title=on?'Close window':'Look through a movable window in the skin';
    const {range,root}=this.view;
    range.parentNode.firstChild.textContent=on?'Size':'Depth';
    range.setAttribute('aria-label',on?'Size of the window':'Peel from skin to brain');
    root.dataset.window=String(on);
  }
  setSize(value){
    this.size=.12+.08*clamp(value,0,4);
    this.view.info();
    this.view.stage.request();
  }
  place(w,h,ratio){
    const r=this.size*Math.min(w,h);
    const x=this.x*w,y=this.y*h;
    const css=this.el.style;
    css.width=css.height=2*r+'px';
    css.left=x+'px';css.top=y+'px';
    this.el.classList.toggle('bottom',y+r>h-52);
    this.view.hint.style.opacity=y+r>h-35?'0':'';
    return {x:x*ratio,y:(h-y)*ratio,r:r*ratio};
  }
  tap(e){
    const b=this.view.stage.canvas.getBoundingClientRect();
    this.move((e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height);
  }
  inspect(event){
    if(this.target)this.view.tapped(event,this.target);
  }
  bind(){
    const el=this.el;
    el.addEventListener('pointerdown',e=>{
      if(e.button!==0||this.drag)return;
      this.drag={id:e.pointerId,u:e.clientX,v:e.clientY,x:this.x,y:this.y};
      el.setPointerCapture(e.pointerId);
      el.classList.add('held');
    });
    el.addEventListener('pointermove',e=>{
      const d=this.drag;
      if(!d||e.pointerId!==d.id)return;
      const dx=e.clientX-d.u,dy=e.clientY-d.v;
      if(!d.moved&&Math.hypot(dx,dy)<4)return;
      d.moved=true;
      const b=this.view.stage.canvas.getBoundingClientRect();
      this.move(d.x+dx/b.width,d.y+dy/b.height);
    });
    const end=e=>{
      if(e.pointerId!==this.drag?.id)return;
      const tap=!this.drag.moved&&e.type==='pointerup';
      this.drag=null;el.classList.remove('held');
      if(tap)this.inspect(e);
    };
    for(const type of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,end);
    el.addEventListener('keydown',e=>{
      const step=e.shiftKey ? .1 : .025;
      if(e.key==='Enter'||e.key===' '){
        e.preventDefault();
        const b=this.view.stage.canvas.getBoundingClientRect();
        this.inspect({clientX:b.left+this.x*b.width,clientY:b.top+this.y*b.height});
        return;
      }
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();
      this.move(this.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),
        this.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));
    });
    el.addEventListener('wheel',e=>{
      if(!this.target||!e.deltaY)return;
      e.preventDefault();
      this.setSize((this.size-.12)/.08-Math.sign(e.deltaY)*.23);
    },{passive:false});
  }
}
