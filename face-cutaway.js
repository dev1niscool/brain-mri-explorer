import * as THREE from 'three';
import {Turntable} from './turntable.js?v=1';
import {fitsLayer} from './face-model.js?v=fit-2';
import {appendSection} from './face-section.js?v=1';

const modes={skin:0,motion:1,bone:3};
const vector=p=>new THREE.Vector3(...p);
const density=1024;

// Same center plane, window and orientation as the 2D viewer. Only the
// transparent margin, registration marks and outline are drawn here.
function plate(texture) {
  const material=new THREE.ShaderMaterial({
    transparent:true,side:THREE.DoubleSide,depthWrite:false,
    uniforms:{imageMap:{value:texture}},
    vertexShader:`
      varying vec2 samplePoint;
      void main(){
        samplePoint=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D imageMap;
      varying vec2 samplePoint;
      void main(){
        vec2 uv=samplePoint;
        vec3 gray=texture2D(imageMap,uv).rgb;
        vec2 v=min(uv,1.-uv);
        vec2 w=max(vec2(.0001),fwidth(uv));
        float rim=1.-smoothstep(.15,1.65,min(v.x/w.x,v.y/w.y));
        float corner=1.-smoothstep(.024,.034,max(v.x,v.y));
        float body=smoothstep(.017,.105,max(gray.r,gray.g));
        vec3 color=mix(vec3(.029,.087,.18),gray,body);
        gl_FragColor=vec4(mix(color,vec3(.55,.95,1.),rim),max(.57+.43*body,rim*(.54+corner)));
      }`
  });
  const item=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  item.frustumCulled=false;
  item.renderOrder=2;
  return item;
}

function highlight(planeEq) {
  return new THREE.ShaderMaterial({
    uniforms:{planeEq:{value:planeEq}},transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 location,direction,toEye;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        toEye=-eye.xyz;
        direction=normalMatrix*normal;
        location=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform vec4 planeEq;
      varying vec3 location,direction,toEye;
      void main(){
        float dist=dot(vec4(location,1.),planeEq);
        if(dist<0.)discard;
        vec3 n=normalize(direction);
        float rim=pow(1.-clamp(dot(n,normalize(toEye)),0.,1.),1.68);
        float light=.5+.5*dot(n,normalize(vec3(-.3,.7,1.)));
        vec3 aqua=vec3(.09,.55,.61)*(.65+.67*light)+vec3(.17,.45,.28)*rim;
        float edge=1.-smoothstep(0.,1.3,dist);
        gl_FragColor=vec4(mix(aqua,vec3(.48,1.,.89),edge),.24+.29*rim+.46*edge);
      }`
  });
}

export class Section3D{
  constructor(parent){
    this.parent=parent;
    this.head=parent.studio.head;
    this.view='skin';
    this.reverse=false;
    this.shell=new Map();
    this.planeEq=new THREE.Vector4();
    this.canvas=parent.$('.fc-space');
    this.stage=new Turntable(this.canvas,{
      paint:s=>{
        s.renderer.render(s.scene,s.camera);
        this.orient(s.camera);
      },
      onLoss:lost=>parent.$('.fc-state').textContent=lost?'Restoring the section…':'',
      onHome:()=>this.reset()
    });
    this.compass=document.createElement('div');
    this.compass.className='fc-compass';
    this.compass.setAttribute('aria-hidden','true');
    this.marks=Array.from({length:4},()=>this.compass.appendChild(document.createElement('span')));
    this.canvas.after(this.compass);
    this.textureCanvas=document.createElement('canvas');
    this.textureCanvas.width=this.textureCanvas.height=density;
    this.tex=new THREE.CanvasTexture(this.textureCanvas);
    this.tex.anisotropy=Math.min(4,this.stage.renderer.capabilities.getMaxAnisotropy());
    this.sheet=plate(this.tex);
    this.stage.scene.add(this.sheet);
    this.surface=new THREE.Group();
    this.stage.scene.add(this.surface);
    this.highlight=highlight(this.planeEq);
    this.part=new THREE.Group();
    this.stage.scene.add(this.part);
  }
  activate(on){this.stage.activate(on)}
  // Reuse geometry but keep the portrait controls, opacity and gaze independent.
  mesh(source,material){
    const result=new THREE.Mesh(source.geometry,material);
    result.userData={...source.userData};
    this.head.poseEyes(result,1);
    return result;
  }
  layers(){
    this.part.clear();
    for(const s of this.head.group(this.parent.id,this.parent.side)){
      const m=this.mesh(s,this.highlight);
      m.renderOrder=3;
      this.part.add(m);
    }
    this.surface.clear();
    for(const s of this.head.parts){
      if(!fitsLayer(s,modes[this.view]))continue;
      if(!this.shell.has(s)){
        const source=s.material;
        const mat=source.clone();
        mat.defines={...mat.defines,SECTION:1};
        mat.uniforms.grain.value=source.uniforms.grain.value;
        mat.uniforms.selected.value=0;
        mat.uniforms.blink.value=0;
        mat.uniforms.intensity.value=1;
        mat.uniforms.planeEq={value:this.planeEq};
        this.shell.set(s,this.mesh(s,mat));
      }
      this.surface.add(this.shell.get(s));
    }
  }
  orient(camera){
    if(!this.f||!this.parent.current)return;
    const {x,y,z,w}=this.planeEq;
    const eye=camera.position;
    const front=x*eye.x+y*eye.y+z*eye.z+w>97;
    // Project each letter from its actual anatomical edge. On the reverse
    // side or edge-on the cut may be hidden behind the head.
    for(const [i,node] of this.marks.entries()){
      const p=this.anchors[i].clone().project(camera);
      node.hidden=!front||Math.abs(p.x)>.92||Math.abs(p.y)>.92;
      if(!node.hidden){
        node.style.left=(50+50*p.x)+'%';
        node.style.top=(50-50*p.y)+'%';
      }
    }
  }
  pose(){
    const sagittal=this.key==='sag',coronal=this.key==='cor';
    const side=this.reverse?-1:1;
    let cx=1,cy=9,cz=-21,dist=930;
    let span=sagittal||coronal?342:366,width=span;
    const {visible,x0,x1,y0,y1}=this.parent.current;
    if(this.parent.focus && visible){
      [cx,cy,cz]=this.f.ras((x0+x1)/2-.5,(y0+y1)/2-.5);
      span=width=Math.min(width,Math.max(78,Math.max(x1-x0,y1-y0)*this.f.pixelMm[0]*1.62));
    }
    return {cx,cy,cz,span,width,dist,zoom:1,
      yaw:sagittal?-61*side:coronal?side>0?29:151:-31,
      pitch:sagittal?14:coronal?17:43*side};
  }
  reset(ms=370){
    if(!this.f||!this.parent.current)return;
    this.stage.origin=this.pose();
    this.stage.home(ms);
  }
  setPlane(){
    const f=this.f;
    // The image spans outer pixel edges. All mesh vertices remain in mm.
    const corners=[[-.5,-.5],[511.5,-.5],[-.5,511.5],[511.5,511.5]];
    const attr=this.sheet.geometry.attributes.position;
    for(const [i,[x,y]] of corners.entries())attr.setXYZ(i,...f.ras(x,y));
    attr.needsUpdate=true;
    const {left,right,top,bottom}=f.labels;
    // Leave the lower front teeth and the chin clear in coronal sections.
    const below=this.id==='mandible' && this.key==='cor' ? 91 : 255.5;
    this.anchors=[[17,255.5],[494,255.5],[255.5,17],[below,494]]
      .map(([u,v],i)=>{
        this.marks[i].textContent=[left,right,top,bottom][i];
        return vector(f.ras(u,v));
      });
    const normal=vector(f.rows[2].slice(0,3)).normalize();
    const sign=(this.key==='sag'?-1:1)*(this.reverse?-1:1);
    normal.multiplyScalar(sign);
    this.planeEq.set(normal.x,normal.y,normal.z,-normal.dot(vector(f.ras(0,0))));
  }
  update(frame){
    const {id,side,focus,current,enabled,buf}=this.parent;
    const key=frame.key;
    const nextPlane=key!==this.key;
    const setPose=nextPlane||this.reverse!==this.wasReversed||focus!==this.wasFocused;
    const partChanged=this.id!==id||this.side!==side;
    const first=!this.f;
    this.f=frame;
    this.key=key;
    if(partChanged||this.view!==this.wasView)this.layers();
    this.id=id;this.side=side;
    this.wasView=this.view;
    this.wasReversed=this.reverse;
    this.wasFocused=focus;
    this.setPlane();
    this.part.visible=enabled&&current.visible;
    const ctx=this.textureCanvas.getContext('2d');
    ctx.save();
    ctx.scale(density/512,density/512);
    ctx.drawImage(buf,0,0);
    if(this.part.visible){
      ctx.beginPath();appendSection(ctx,current.paths);
      ctx.fillStyle='rgba(92,253,230,.21)';ctx.fill('evenodd');
      ctx.lineJoin='round';ctx.strokeStyle='#06101dd9';ctx.lineWidth=4.2;ctx.stroke();
      ctx.strokeStyle='#6bffe4';ctx.lineWidth=2.47;ctx.stroke();
    }
    ctx.restore();
    this.tex.needsUpdate=true;
    if(setPose)this.reset(first?0:410);
    else if(focus){
      // Keep manual rotation while following a structure across sections.
      const {cx,cy,cz,width,span}=this.stage.origin=this.pose();
      this.stage.change({cx,cy,cz,width,span},0);
    }
    this.stage.request();
  }
}
