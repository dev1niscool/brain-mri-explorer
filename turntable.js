// Shared object-space turntable for the layered head and the print assembly.
// +X right, +Y anterior, +Z superior. All model dimensions are millimetres.
import * as THREE from 'three';

const {clamp,degToRad,radToDeg}=THREE.MathUtils;
export const ease=t=>t*t*(3-2*t);
export const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const clip=(v,a,b)=>clamp(v,a,b);

export class Turntable {
  constructor(canvas,hooks) {
    this.canvas=canvas;
    this.hooks=hooks;
    this.active=false;
    this.frame=0;
    this.lastFrame=0;
    this.pointers=new Map();
    this.scene=new THREE.Scene();
    this.camera=new THREE.PerspectiveCamera(26,1,3,3000);
    this.camera.up.set(0,0,1);
    this.renderer=new THREE.WebGLRenderer({
      canvas,antialias:true,alpha:true,powerPreference:'low-power',preserveDrawingBuffer:false
    });
    this.renderer.autoClear=false;
    this.renderer.setClearColor(0,0);
    this.pose={yaw:15,pitch:3,zoom:1,cx:1,cy:15,cz:-36,span:302,width:228,dist:715};
    this.origin={...this.pose};
    this.input();
    this.observer=new ResizeObserver(()=>this.request());
    this.observer.observe(canvas);
    canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault(); this.lost=true; this.hooks.onLoss?.(true);
    });
    canvas.addEventListener('webglcontextrestored',()=>{
      this.lost=false; this.hooks.onLoss?.(false); this.request();
    });
  }

  activate(on){
    this.active=on;
    if(!on){
      cancelAnimationFrame(this.frame);
      this.frame=0;
      this.lastFrame=0;
      this.pointers.clear();
      this.move=null;
      this.canvas.classList.remove('held');
    }else this.request();
  }
  request(){
    if(!this.frame && this.active && !this.lost)
      this.frame=requestAnimationFrame(time=>this.draw(time));
  }
  change(pose,ms=460){
    const from={...this.pose}, to={...from,...pose};
    to.yaw=from.yaw+THREE.MathUtils.euclideanModulo(to.yaw-from.yaw+180,360)-180;
    to.pitch=clip(to.pitch,-89.7,89.7);
    to.zoom=clip(to.zoom,.6,5.5);
    if(!ms || reduced() || !this.active){
      this.pose=to;this.move=null;
    }else this.move={from,to,begin:performance.now(),duration:ms};
    this.request();
  }
  home(ms){this.change(this.origin,ms)}
  interrupt(){
    this.move=null;
    this.hooks.onManual?.();
  }
  zoom(factor){
    this.interrupt();
    this.change({zoom:this.pose.zoom*factor},0);
  }
  pan(dx,dy){
    const p=this.pose;
    // Shift along the camera's screen axes. This stays correct at oblique views.
    const plane=new THREE.Vector3(-dx,dy,0).multiplyScalar(this.scale||.6).applyQuaternion(this.camera.quaternion);
    p.cx=clip(p.cx+plane.x,-140,140);
    p.cy=clip(p.cy+plane.y,-145,180);
    p.cz=clip(p.cz+plane.z,-225,295);
  }
  draw(time){
    this.frame=0;
    if(!this.active || this.lost)return;
    const {canvas,renderer,camera}=this;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w || !h || document.hidden)return;
    const dt=this.lastFrame?Math.min(90,time-this.lastFrame):0;
    this.lastFrame=time;
    if(this.move){
      const {from,to,begin,duration}=this.move;
      const t=ease(clip((time-begin)/duration,0,1));
      for(const k of Object.keys(to))this.pose[k]=THREE.MathUtils.lerp(from[k],to[k],t);
      if(t>=1)this.move=null;
    }
    const live=this.hooks.tick?.(time,dt);
    const dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(2240000/(w*h)));
    if(renderer.getPixelRatio()!==dpr)renderer.setPixelRatio(dpr);
    if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr))renderer.setSize(w,h,false);
    const {yaw,pitch,cx,cy,cz,width,span,dist,zoom}=this.pose;
    const a=degToRad(yaw),b=degToRad(pitch);
    camera.aspect=w/h;
    const size=Math.max(span,width/camera.aspect)*(this.hooks.overscan?.(this.pose)??1)/zoom;
    this.scale=size/h;
    camera.fov=radToDeg(2*Math.atan(size/(2*dist)));
    camera.updateProjectionMatrix();
    camera.position.set(Math.sin(a)*Math.cos(b),Math.cos(a)*Math.cos(b),Math.sin(b)).multiplyScalar(dist);
    camera.position.add(new THREE.Vector3(cx,cy,cz));
    camera.lookAt(cx,cy,cz);
    renderer.setScissorTest(false);
    renderer.clear();
    this.hooks.paint(this,w,h);
    renderer.setScissorTest(false);
    if(this.move||live)this.request();
  }
  input(){
    const c=this.canvas, points=this.pointers, pt=e=>[e.clientX,e.clientY];
    let start,click,pan;
    function pair(){
      const [[x,y],[a,b]]=[...points.values()];
      return {distance:Math.hypot(a-x,b-y),x:(a+x)/2,y:(b+y)/2};
    }
    c.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      this.interrupt();
      c.setPointerCapture(e.pointerId);
      points.set(e.pointerId,pt(e));
      if(points.size===1){
        start=pt(e);click=true;pan=e.shiftKey;
      }else click=false;
      c.classList.add('held');
    });
    c.addEventListener('pointermove',e=>{
      const prior=points.get(e.pointerId);
      if(!prior || points.size>2)return;
      const two=points.size===2, previous=two&&pair();
      const [x,y]=pt(e);
      if(click && Math.hypot(x-start[0],y-start[1])<5)return;
      click=false;
      points.set(e.pointerId,[x,y]);
      if(two){
        const next=pair();
        this.pan(next.x-previous.x,next.y-previous.y);
        if(previous.distance>12)this.zoom(next.distance/previous.distance);
      }else if(pan)this.pan(x-prior[0],y-prior[1]);
      else{
        this.pose.yaw+=(x-prior[0])*.37;
        this.pose.pitch=clip(this.pose.pitch+(y-prior[1])*.32,-89.7,89.7);
      }
      this.request();
    });
    const end=e=>{
      if(!points.delete(e.pointerId))return;
      if(!points.size)c.classList.remove('held');
      if(e.type==='pointerup' && click && !points.size)this.hooks.onTap?.(e);
      click=false;
    };
    for(const type of ['pointercancel','pointerup','lostpointercapture'])c.addEventListener(type,end);
    c.addEventListener('wheel',e=>{
      if(Math.abs(e.deltaY)<.5)return;
      e.preventDefault();
      this.zoom(Math.exp(clip(-e.deltaY*(e.deltaMode ? .043 : .0017),-.26,.26)));
    },{passive:false});
    c.addEventListener('keydown',e=>{
      const key=e.key;
      if(e.altKey||e.ctrlKey||e.metaKey)return;
      const d=e.shiftKey?25:10;
      if(key==='Home'||key==='0'){this.interrupt();this.hooks.onHome?.()}
      else if(['=','+','-','_'].includes(key))this.zoom('=+'.includes(key)?1.19:1/1.19);
      else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)){
        this.interrupt();
        this.change({
          yaw:this.pose.yaw+(key==='ArrowLeft'?-d:key==='ArrowRight'?d:0),
          pitch:this.pose.pitch+(key==='ArrowDown'?-d:key==='ArrowUp'?d:0)
        },0);
      }else return;
      e.preventDefault();
    });
    this.onShow=()=>{if(!document.hidden)this.request()};
    document.addEventListener('visibilitychange',this.onShow);
  }
  dispose(){
    this.activate(false);
    this.observer.disconnect();
    document.removeEventListener('visibilitychange',this.onShow);
    this.renderer.dispose();
  }
}
