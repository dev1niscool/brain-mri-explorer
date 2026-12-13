import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {plate,transmission} from './light-geometry.js?v=1';

const {cols,rows,height,width}=plate;
const poses={angle:[.41,.21,1],face:[0,0,1]};

function geometry(part){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(part.vertices,3));
  g.setIndex(new THREE.BufferAttribute(part.indices,1));
  g.computeVertexNormals();
  return g;
}

// Store the optical response of each actual thickness sample. A lookup per
// fragment also lets the image show through the flat back of the panel.
function material(){
  const image=new THREE.DataTexture(new Uint8Array(cols*rows),cols,rows,THREE.RedFormat);
  image.magFilter=THREE.LinearFilter;image.minFilter=THREE.LinearFilter;
  image.unpackAlignment=1;
  return new THREE.ShaderMaterial({
    uniforms:{
      image:{value:image},strength:{value:0},warmth:{value:1},rise:{value:1},previous:{value:new THREE.Vector2(0,1)},
      uvScale:{value:new THREE.Vector2(1/(cols*plate.pitch),1/(rows*plate.pitch))},
      uvOffset:{value:new THREE.Vector2(.5,.5/rows)}
    },
    vertexShader:`
      uniform vec2 uvScale,uvOffset;
      varying vec2 grid;
      varying vec3 N;
      void main(){
        grid=position.xz*uvScale+uvOffset;
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 N;
      varying vec2 grid;
      uniform sampler2D image;
      uniform float strength,warmth,rise;
      uniform vec2 previous;
      void main(){
        vec3 n=normalize(N);
        float light=dot(n,normalize(vec3(-.56,.76,.48)));
        float shade=.48+.4*max(0.,light)+.12*light;
        vec3 plastic=vec3(.035,.07,.117)+vec3(.99,.94,.89)*shade;
        float value=texture2D(image,grid).r;
        float opacity=smoothstep(.0,.44,max(0.,n.z));
        float sweep=smoothstep(-.18,.18,1.40*rise-.20-grid.x);
        vec2 setting=mix(previous,vec2(strength,warmth),sweep);
        vec3 amber=mix(vec3(.155,.069,.039),vec3(1.,.936,.81),pow(value,.74));
        vec3 frost=mix(vec3(.035,.091,.165),vec3(.89,.967,1.),pow(value,.938));
        vec3 lit=mix(frost,amber,setting.y);
        lit+=vec3(.018,.036,.091)*pow(value,3.);
        lit*=.89+.11*opacity;
        lit+=light*.031;
        float rim=1.-smoothstep(.002,.015,min(min(grid.x,1.-grid.x),min(grid.y,1.-grid.y)));
        lit+=mix(vec3(.1,.28,.47),vec3(.63,.404,.175),setting.y)*rim;
        gl_FragColor=vec4(mix(plastic,lit,setting.x),1.);
      }`
  });
}

function contactShadow(){
  const g=new THREE.PlaneGeometry(147,75);
  const m=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 vUv;
      void main(){
        vec2 a=abs(vUv*2.-1.);
        float r=length(max(a-vec2(.45,.18),vec2(0.)));
        gl_FragColor=vec4(.006,.022,.06,.75*exp(-r*r*13.));
      }`
  });
  const mesh=new THREE.Mesh(g,m);
  mesh.rotation.x=-Math.PI*.5;
  mesh.position.y=-.027;
  return mesh;
}

// The print viewer, camera and WebGL renderer are reused across projects.
// Only the active project's controls listen to pointer movement.
export class LightScene {
  constructor(owner,foot){
    this.owner=owner;this.host=owner.host;
    this.holder=owner.stage;
    this.renderer=this.host.renderer;
    this.mat=material();
    this.camera=new THREE.OrthographicCamera(-95,95,95,-95,.5,960);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.minZoom=.72;this.controls.maxZoom=4;
    this.controls.enablePan=false;
    this.controls.target.set(0,54,0);
    this.controls.minPolarAngle=.02;
    this.controls.maxPolarAngle=Math.PI-.02;
    this.controls.enabled=false;
    this.controls.addEventListener('change',()=>{
      if(!this.choosing)this.owner.highlight(null);
      this.owner.schedule();
    });
    this.scene=new THREE.Scene();
    this.group=new THREE.Group();
    this.group.rotation.x=-Math.PI/2;
    this.scene.add(this.group,contactShadow(),new THREE.HemisphereLight(0xfff4ec,0x354c80,1.30));
    for(const [x,y,z,power,color] of [[-200,250,180,2.5,0xffebda],[155,180,-108,1.43,0x91c5ff]]){
      const key=new THREE.DirectionalLight(color,power);
      key.position.set(x,y,z);this.scene.add(key);
    }
    this.foot=new THREE.Mesh(geometry(foot),new THREE.MeshStandardMaterial({
      color:0x64799a,roughness:.53,metalness:.26,flatShading:true
    }));
    this.group.add(this.foot);
  }

  activate(on){
    this.controls.enabled=on;
    if(on){
      this.holder.append(this.renderer.domElement);
      this.resize();
    }
  }

  resize(){
    const w=this.holder.clientWidth,h=this.holder.clientHeight;
    if(!w||!h)return;
    const extent=Math.max(height+23,(width+36)*h/w);
    Object.assign(this.camera,{left:-extent*w/h*.5,right:extent*w/h*.5,top:extent*.5,bottom:-extent*.5});
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w,h,false);
    this.owner.schedule();
  }

  update(part,data){
    if(this.panel){
      // Identical topology for all sections. Replace only the moving face.
      const g=this.panel.geometry;
      g.attributes.position.array.set(part.vertices);
      g.attributes.position.needsUpdate=true;
      g.computeVertexNormals();
    }else{
      this.panel=new THREE.Mesh(geometry(part),this.mat);
      this.panel.position.z=plate.seating;
      this.group.add(this.panel);
    }
    const image=this.mat.uniforms.image.value;
    const dst=image.image.data;
    for(let i=0;i<data.length;i++)dst[i]=Math.round(transmission(data[i])*255);
    image.needsUpdate=true;
    this.owner.schedule();
  }

  orbit(yaw,pitch,zoom=1){
    const v=this.camera.position.clone().sub(this.controls.target);
    const s=new THREE.Spherical().setFromVector3(v);
    s.theta+=yaw;s.phi+=pitch;s.makeSafe();
    this.camera.zoom=THREE.MathUtils.clamp(this.camera.zoom*zoom,.72,4);
    this.camera.position.copy(this.controls.target).add(v.setFromSpherical(s));
    this.camera.updateProjectionMatrix();this.controls.update();
    this.owner.highlight(null);this.owner.schedule();
  }

  pose(key){
    this.choosing=true;
    this.camera.position.set(...poses[key]).multiplyScalar(280).add(this.controls.target);
    this.camera.zoom=1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.choosing=false;
    this.owner.highlight(key);
    this.owner.schedule();
  }

  draw(lamp,warm,transition=1){
    const {uniforms}=this.mat;
    if(uniforms.strength.value!==lamp||uniforms.warmth.value!==warm){
      uniforms.previous.value.set(uniforms.strength.value,uniforms.warmth.value);
    }
    uniforms.rise.value=transition;
    uniforms.strength.value=lamp;
    uniforms.warmth.value=warm;
    this.foot.material.color.setRGB(.111+warm*lamp*.25,.167+warm*lamp*.012,.264-warm*lamp*.16);
    this.renderer.render(this.scene,this.camera);
  }

  dispose(){
    this.controls.dispose();
    this.mat.uniforms.image.value.dispose();
    this.scene.traverse(node=>{
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }
}
