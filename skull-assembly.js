import * as THREE from 'three';
import {Turntable,ease} from './turntable.js?v=1';
import {printSizes,standIds} from './skull-parts.js?v=fit-2';

const colors={cap:0xeee3c8,skull:0xeadbc0,jaw:0xe1cfaf,key:0xf9ab62,
  fit:0x6fafb5,insert:0xea8f94,gallery:0xc68052,y:0x5ac4c5};
const vertexShader=`
  attribute float ambient;
  varying vec3 n,d;
  varying float ao,layer;
  void main(){
    vec4 mv=modelViewMatrix*vec4(position,1.);
    d=-mv.xyz;
    n=normalMatrix*normal;
    ao=ambient;layer=position.z;
    gl_Position=projectionMatrix*mv;
  }`;
const fragmentShader=`
  varying vec3 n,d;
  varying float ao,layer;
  uniform vec3 color;
  uniform float scale;
  uniform float satin;
  float sat(float v){return clamp(v,0.,1.);}
  void main(){
    vec3 N=normalize(n),V=normalize(d);
    vec3 faceN=normalize(cross(dFdx(d),dFdy(d)));
    N=normalize(mix(faceN,N,smoothstep(.6,.966,dot(N,faceN))));
    vec3 K=normalize(vec3(-.55,.78,.84));
    float key=sat((dot(N,K)+.19)/1.19);
    float sky=sat(dot(N,normalize(vec3(.68,.72,.02))));
    float front=sat(dot(N,normalize(vec3(.6,-.07,.84))));
    float warm=sat(dot(N,normalize(vec3(-.82,.24,-.27))));
    float back=sat(dot(N,normalize(vec3(.64,.44,-.31))));
    float rim=pow(1.-sat(dot(V,N)),2.7);
    float shine=sat(dot(N,normalize(K+V)));
    float gloss=pow(shine,24.)*.084+satin*pow(shine,63.)*.19;
    vec3 ambient=vec3(.335,.348,.401)+vec3(.086,.122,.163)*sky;
    vec3 light=ambient+vec3(.661,.653,.605)*key+vec3(.119,.141,.171)*front;
    vec3 lit=(color*light+vec3(1.,.964,.881)*gloss)*(.225+.775*ao);
    lit+=vec3(.175,.29,.405)*back*back*(.62+rim);
    lit+=vec3(.347,.214,.128)*warm*warm;
    // Subtle 0.16 mm layer lines, only where individual layers are resolvable.
    float z=layer*scale/.16;
    lit*=1.-.026*(1.-smoothstep(.17,.59,fwidth(z)))*(.5+.5*cos(z*6.283185));
    gl_FragColor=vec4(lit,1.);
  }`;
function finish(value,satin){
  const c=new THREE.Color(value).convertLinearToSRGB();
  return new THREE.ShaderMaterial({
    vertexShader,fragmentShader,
    uniforms:{color:{value:c},scale:{value:1},satin:{value:satin}}
  });
}
// The cuts and the raised letters need hard normals. Split their preview
// vertices only. Sharing normals over a sharp crease casts spikes on the plate.
function shadeCuts(g,m){
  if(!['gallery','cap','skull'].includes(m.id))return;
  const src=m.vertices,index=m.indices;
  const isPlate=m.id==='gallery';
  const depth=i=>isPlate ? .6*src[i*3+1]+.8*src[i*3+2]-54.96:src[i*3+2];
  const v=[],a=[],f=[],remap=new Map();
  const raised=index.length-(m.raised||0)*3;
  for(let i=0;i<index.length;i+=3){
    const x=index[i],y=index[i+1],z=index[i+2];
    const flat=Math.abs(depth(x))<.0001&&Math.abs(depth(y))<.0001&&Math.abs(depth(z))<.0001;
    if(!flat && i<raised)continue;
    for(let j=i;j<i+3;j++){
      const k=index[j];
      let id=flat?remap.get(k):undefined;
      if(id===undefined){
        id=src.length/3+a.length;
        v.push(src[k*3],src[k*3+1],src[k*3+2]);
        a.push(isPlate?255:m.fields[0][k]);
        if(flat)remap.set(k,id);
      }
      f.push([j,id]);
    }
  }
  const verts=new Float32Array(src.length+v.length),shade=new Uint8Array(verts.length/3);
  verts.set(src);verts.set(v,src.length);
  shade.set(m.fields[0]);shade.set(a,m.fields[0].length);
  const faces=new Uint32Array(index);
  for(const [j,id] of f)faces[j]=id;
  g.setAttribute('position',new THREE.BufferAttribute(verts,3));
  g.setAttribute('ambient',new THREE.BufferAttribute(shade,1,true));
  g.setIndex(new THREE.BufferAttribute(faces,1));
}
function object(m){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(m.vertices,3));
  g.setAttribute('ambient',new THREE.BufferAttribute(m.fields[0],1,true));
  g.setIndex(new THREE.BufferAttribute(m.indices,1));
  shadeCuts(g,m);
  g.computeVertexNormals();
  const mat=finish(colors[m.id],standIds.includes(m.id) ? .85 : .36);
  if(m.raised){
    const stop=m.indices.length-3*m.raised;
    g.addGroup(0,stop,0);g.addGroup(stop,m.indices.length-stop,1);
  }
  const item=new THREE.Mesh(g,m.raised?[mat,finish(0xffe4a6,.46)]:mat);
  item.name=m.id;return item;
}
function guide(){
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{bed:{value:220}},
    vertexShader:`
      varying vec2 coord;
      void main(){coord=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform float bed;
      varying vec2 coord;
      void main(){
        vec2 mm=coord*bed;
        vec2 g=abs(fract(mm/10.+.5)-.5)/max(vec2(.0001),fwidth(mm/10.));
        float line=1.-min(1.,min(g.x,g.y));
        float edge=bed*(.5-max(abs(coord.x),abs(coord.y)));
        float limit=1.-smoothstep(.1,max(.21,fwidth(edge)*1.6),abs(edge-5.));
        float rim=1.-smoothstep(.12,max(.17,fwidth(edge)*1.7),edge);
        vec3 ink=mix(vec3(.038,.102,.181),vec3(.294,.55,.72),line*.45);
        gl_FragColor=vec4(mix(ink,vec3(.48,.91,.88),max(rim,.72*limit)),.9);
      }`
  });
  const bed=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  bed.renderOrder=-2;
  return bed;
}
const easePart=(k,at,to)=>ease(THREE.MathUtils.clamp((k-at)/(to-at),0,1));
const tagPoints=[
  ['cap','Lid',[37,73,34],-1],
  ['insert','Mini brain',[-18,65,24],1],
  ['key','Pins × 2',[-26,74,19],1],
  ['skull','Shell',[50,71,-28],-1],
  ['jaw','Jaw',[-7,92,-124],1],
  ['stand','Stand',[44,42,-156],-1]
];

export class Assembly {
  constructor(view,canvas){
    this.view=view;
    this.stage=new Turntable(canvas,{
      paint:stage=>{
        stage.renderer.render(stage.scene,stage.camera);
        this.labels();
      },
      tick:(time,dt)=>view.tick(time,dt),
      // Leave room for the base at steep angles.
      overscan:({pitch})=>view.state.part?1:1+.105*Math.max(0,Math.abs(Math.sin(pitch*Math.PI/90))-.35),
      onHome:()=>view.home(),
      onManual:()=>view.pause(),
      onLoss:lost=>view.loss(lost)
    });
    this.bed=guide();this.stage.scene.add(this.bed);
    this.items=new Map();
    for(const [id,part] of Object.entries(view.parts)){
      const m=object(part);
      this.items.set(id,m);
      this.stage.scene.add(m);
    }
    const pin=this.items.get('key').clone();
    this.items.set('rear',pin);
    this.stage.scene.add(pin);
    this.tags=view.$('.sk-tags');
    this.tags.innerHTML=tagPoints.map(([,name,,direction])=>
      `<div class="sk-tag ${direction===1?'right':'left'}"><i></i><span>${name}</span></div>`).join('');
    this.position();
    this.reset(0);
  }
  replacePlate(plate){
    const old=this.items.get('gallery');
    old.removeFromParent();
    old.geometry.dispose();
    for(const mat of [old.material].flat())mat.dispose();
    const item=object(plate);
    this.items.set('gallery',item);
    this.stage.scene.add(item);
    this.position();
  }
  // All displacements apply only in the viewer, in the common assembly frame.
  raise(id){
    const t=this.view.state.lift;
    // Lift the shell clear of the teeth before separating the jaw from the stand.
    const jaw=138*easePart(t,.64,1);
    const rise=jaw+49*easePart(t,.52,.94);
    if(id==='jaw')return jaw;
    if(id==='cap')return rise+120*easePart(t,0,.42)+134*easePart(t,.42,.94);
    if(id==='insert')return rise+49*easePart(t,.15,.5)+114*easePart(t,.5,.99);
    if(id==='skull')return rise+47*easePart(t,.56,1);
    if(id==='key'||id==='rear')return rise+12*easePart(t,.13,.5)+72*easePart(t,.53,.99);
    return 0;
  }
  position(){
    const {state:{part,stand,scale},bedSize,parts}=this.view;
    for(const [key,m] of this.items){
      const id=key==='rear'?'key':key;
      m.visible=part?part===key:key!=='fit'&&(!standIds.includes(key)||key===stand);
      if(!m.visible)continue;
      for(const mat of [m.material].flat())mat.uniforms.scale.value=scale/100;
      const data=parts[id];
      if(part){
        m.rotation.x=0;m.position.set(0,0,0);m.scale.setScalar(scale/100);
      }else{
        m.scale.setScalar(1);
        m.rotation.x=data.flip?Math.PI:0;
        m.position.fromArray(data.offset);
        if(data.flip){m.position.y*=-1;m.position.z*=-1}
        if(key==='rear'){m.position.x=5;m.position.y=-69}
        m.position.z+=this.raise(key);
      }
    }
    this.bed.visible=!!part;
    this.bed.scale.set(bedSize,bedSize,1);
    this.bed.material.uniforms.bed.value=bedSize;
    this.bed.position.z=-.065;
    this.stage.request();
  }
  framing(){
    const {part,scale,lift}=this.view.state;
    if(part){
      const [x,y,z]=printSizes[part].map(mm=>mm*scale/100);
      const size=Math.max(22,Math.max(x,y,z)*1.72);
      return {span:size,width:size,dist:720,cz:z*.46,cx:0,cy:0};
    }
    const up=this.raise('cap');
    return {cx:2,cy:13,cz:-61+up*.5,width:295+lift*38,span:319+up*1.09,dist:1000};
  }
  reset(ms=430){
    const {part,lift}=this.view.state;
    const pose={...this.framing(),yaw:part==='skull'?150:28,pitch:part?33:9+lift*1.3,zoom:1};
    this.stage.origin=pose;
    this.stage.change(pose,ms);
  }
  updateLift(){
    this.position();
    Object.assign(this.stage.pose,this.framing());
  }
  plateCamera(){
    this.stage.change({cx:1.7,cy:112,cz:-151,yaw:0,pitch:44,span:99,width:162,zoom:1,dist:645});
  }
  labels(){
    const {part,lift}=this.view.state;
    const {canvas,camera,pose}=this.stage;
    const ok= !part && lift>.96 && Math.abs(Math.sin(pose.yaw*Math.PI/360))<.46 &&
      pose.pitch<20 && pose.pitch>-12 && pose.zoom<=1.13;
    this.tags.hidden=!ok;
    if(!ok)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    for(const [i,[id,,target,side]]of tagPoints.entries()){
      const el=this.tags.children[i];
      const v=new THREE.Vector3(...target);
      v.z+=this.raise(id);v.project(camera);
      const x=(v.x+1)*w/2,y=(1-v.y)*h/2;
      const length=Math.min(w*.24,side<0?x-60:w-x-72);
      el.hidden=length<14||y<16||y>h-16;
      el.style.cssText='top:'+y+'px;left:'+x+'px;--line:'+Math.max(0,length)+'px';
    }
  }
  dispose(){
    this.stage.activate(false);
    this.stage.dispose();
    for(const item of [...this.items.values(),this.bed]){
      item.geometry.dispose();
      for(const m of [item.material].flat())m.dispose();
    }
  }
}
