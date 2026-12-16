import * as THREE from 'three';
import {loadGroup} from './layer-stream.js?v=1';
import {loadMesh} from './atlas-render.js?v=3';
import {noiseMap,facePart,structureName} from './face-material.js?v=1';

export const layers=[
  ['skin','Skin','The portrait','The outer contour follows the head. The skin, brows and lashes are sculpted.'],
  ['motion','Expression','Muscles of expression','Thin sheets and bands lift the brows, close the eyes and shape the mouth.'],
  ['deep','Deep','Below the surface','The broad temporal fans meet the jaw. Turn to the back to find the neck muscles.'],
  ['bone','Skull','Skull and jaw','Follow the jaw from the two rounded joints to the chin. The teeth are illustrations.'],
  ['brain','Brain','Five Scans','The pink surface combines five MRI series in the same space as the skull.'],
  ['eyes','Eyes','Inside the orbits','Four straight muscles, two obliques and an eyelid lifter surround each eye.'],
  ['teeth','Teeth','The dental arches','Select a crown to see its name, position and role. The teeth use the two-digit FDI system.']
];
export const nameOf=m=>structureName(m.name);
const member=(list,key)=>list.includes(key);

export function fitsLayer(m,layer){
  const t=m.userData.type;
  switch(layer){
    case 0:return t==='skin';
    case 1:return t!=='skin' && t!=='brain';
    case 2:return member(['jaw','dental','skull','chewing','core','orbit','support'],t);
    case 3:return member(['skull','jaw','dental'],t);
    case 4:return t==='brain';
    case 5:return t==='orbit';
    case 6:return t==='jaw'||t==='dental';
    default:return false;
  }
}
export const naturalLayer={expression:1,cartilage:1,core:2,support:2,chewing:2,
  skull:3,brain:4,orbit:5,dental:6,jaw:6,skin:0};
const file=key=>'./public/data/face/'+key+'.mesh.gz'+(['movement','dentition'].includes(key)?'?v=fit-2':'');
export const qLayer=x=>Number.isInteger(x)?x:Math.min(4,Math.ceil(x));
const center=new THREE.Vector3();

export class Head {
  constructor(stage) {
    this.stage=stage;
    this.grain=noiseMap();
    this.parts=[];
    this.objects=new Map();
    this.loaded=new Map();
    this.ray=new THREE.Raycaster();
  }
  load(key){
    if(!this.loaded.has(key)){
      const p=key==='skull'||key==='brain'
        ? loadMesh('./public/data/'+(key==='skull'?'skull/skull':'atlas/surface')+'.bin.gz')
            .then(meshes=>[{...meshes[0],id:key,type:key}])
        : loadGroup(file(key));
      this.loaded.set(key,p.then(parts=>{
        const objects=parts.map(data=>facePart(data,this.grain));
        for(const m of objects){
          const id=nameOf(m);
          if(!this.objects.has(id))this.objects.set(id,[]);
          this.objects.get(id).push(m);
          this.parts.push(m);
          this.stage.scene.add(m);
          m.visible=false;
        }
      }).catch(err=>{this.loaded.delete(key); throw err}));
    }
    return this.loaded.get(key);
  }
  async loadInner(){
    await Promise.all(['eyes','movement','dentition','skull','brain'].map(k=>this.load(k)));
  }
  group(id,side='both'){
    return (this.objects.get(id)||[]).filter(m=>side==='both'||m.name.startsWith(side+'_'));
  }
  inspect(id,side,solo){
    const parts=this.group(id,side);
    if(!parts.length)return null;
    const bounds=new THREE.Box3();
    for(const m of parts){
      if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();
      bounds.union(m.geometry.boundingBox);
    }
    const size=bounds.getSize(new THREE.Vector3());
    const mid=bounds.getCenter(new THREE.Vector3());
    const type=parts[0].userData.type;
    const s=Math.sign(mid.x-2.6);
    let yaw=mid.y<-3?146:21;
    if(type==='orbit')yaw=side==='both'?18:32;
    if(type==='core'||type==='support')yaw=mid.y<10?139:62;
    if(type==='dental'){
      const back=Number(id.slice(-1));
      yaw=back<3?s*9:s*Math.min(88,30+(back-3)*15);
      if(/^tooth_[23]/.test(id))yaw=-Math.abs(yaw); else yaw=Math.abs(yaw);
    }
    if(type==='chewing')yaw=side==='both'?23:74;
    if(type==='expression'||type==='cartilage')yaw=mid.y<0?151:(mid.y<53?73:16);
    if(type!=='dental'&&side==='left')yaw=-yaw;
    const spread=Math.max(Math.hypot(size.x,size.y),size.z);
    const span=Math.max(solo?28:64,spread*(solo?1.33:1.58));
    return {cx:mid.x,cy:mid.y,cz:mid.z,dist:520,span,width:span*.92,
      yaw,pitch:type==='dental'?(Number(id[6])<3?-8:10):6,zoom:1};
  }
  // Move only the fitted ocular assembly. Fine attachments are illustrative.
  poseEyes(m,amount){
    const {origin,axis}=m.userData;
    if(!axis||!origin)return;
    if(m.userData.gaze==null){
      const y=new THREE.Vector3(...axis).normalize();
      const x=new THREE.Vector3().crossVectors(y,new THREE.Vector3(0,0,1)).normalize();
      const z=new THREE.Vector3().crossVectors(x,y);
      m.userData.gaze=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
    }
    center.fromArray(origin);
    m.quaternion.identity().slerp(m.userData.gaze,amount);
    m.position.copy(center).applyQuaternion(m.quaternion).negate().add(center);
  }
  paint(state,w,h){
    const {renderer,scene,camera}=this.stage;
    const {level,selection,side,solo,gaze,blink}=state;
    const aperture=state.windowTool;
    const look=aperture?.target;
    const port=look&&aperture.place(w,h,renderer.getPixelRatio());
    const start=Math.floor(level);
    const frac=level-start;
    const left=frac?Math.round((1-frac)*w*renderer.getPixelRatio())/renderer.getPixelRatio():w;
    const marked=selection?new Set(this.group(selection,side)):null;
    const draw=(layer,x,width)=>{
      if(width<=0)return;
      if(frac){
        renderer.setScissor(x,0,width,h);
        renderer.setScissorTest(true);
      }
      for(const m of this.parts){
        const focus=marked?.has(m);
        const through=!!look&&fitsLayer(m,look);
        m.visible=!solo && (through||fitsLayer(m,layer)) && !focus &&
          !(layer===6&&state.crowns&&m.userData.type!=='dental');
        if(!m.visible && !focus)continue;
        if(m.userData.type==='orbit')this.poseEyes(m,gaze);
        const u=m.material.uniforms;
        if(port)u.port.value.set(port.x,port.y,port.r,through?1:-1);
        else u.port.value.w=0;
        u.blink.value=blink;
        u.intensity.value=marked&&!focus?0:1;
        u.selected.value=focus&&!solo?1:0;
      }
      if(!solo)renderer.render(scene,camera);
      if(marked){
        // Draw-through highlighting makes a hidden muscle locatable. Isolate
        // restores its natural material on a clean background.
        renderer.clearDepth();
        for(const m of this.parts)m.visible=marked.has(m);
        renderer.render(scene,camera);
      }
    };
    draw(start,0,left);
    if(frac)draw(start+1,left,w-left);
  }
  pick(event,level,crowns){
    const {canvas,camera}=this.stage;
    const box=canvas.getBoundingClientRect();
    const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height;
    let layer=Math.floor(level);
    if((level-layer)>1-x)layer++;
    // The outside is a pick-through surface for the expression layer.
    if(!layer)layer=1;
    this.ray.setFromCamera({x:x*2-1,y:1-y*2},camera);
    this.stage.scene.updateMatrixWorld(true);
    const shown=this.parts.filter(m=>fitsLayer(m,layer)&&(!crowns||layer!==6||m.userData.type==='dental'));
    const hits=this.ray.intersectObjects(shown,false);
    return hits[0]?.object;
  }
}
