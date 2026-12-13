import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {STLLoader} from './vendor/STLLoader.js';
import {mergeVertices} from './vendor/BufferGeometryUtils.js';
import {loadMesh} from './atlas-render.js?v=2';
import {icon} from './studio-kit.js?v=2';
import {marginMm, planPrint, scaledSTL, stlCount} from './print-planner.js?v=2';

const PARTS = {
  surface: {name:'five-scans', stats:'surface-mesh-stats'},
  b2p: {name:'brain2print-full', file:'b2p-print-full.stl', stats:'b2p-brain-mesh-stats'},
  b2pStand: {name:'brain2print-stand', file:'b2p-display-stand.stl', stats:'b2p-stand-mesh-stats', stand:true},
  compact: {name:'brain2print-compact', file:'b2p-print-compact.stl'},
  head: {name:'head', file:'head.stl', stats:'head-mesh-stats'},
  brain: {name:'hd-bet-brain', file:'brain.stl', stats:'brain-mesh-stats'},
  stand: {name:'hd-bet-stand', file:'brain-display-stand.stl', stats:'stand-mesh-stats', stand:true},
  left: {name:'hd-bet-left', file:'brain-left-flat.stl'},
  right: {name:'hd-bet-right', file:'brain-right-flat.stl'},
};
const MODES = {
  surface: {parts:['surface'], note:'This outer surface combines five MRI series. Neither of the older stands fits the Five scans model.'},
  b2p: {parts:['b2p'], note:'The full Brain2Print reconstruction misses some tissue near the top. Check for overlapping faces in your slicer.'},
  'b2p-display': {parts:['b2p','b2pStand'], note:'The footprint shows the assembled pair. Print each part separately at the same scale. Check the brain for overlapping faces in your slicer.'},
  compact: {parts:['compact'], note:'This lighter Brain2Print edition uses fewer triangles. The stand was designed for the full edition. Check for overlapping faces in your slicer.'},
  head: {parts:['head'], note:'The model follows the outer scalp and face. The scan ends at a flat, closed base.'},
  brain: {parts:['brain'], note:'This earlier reconstruction uses HD-BET and local smoothing. Its outline differs from Brain2Print even though both use the same scan.'},
  display: {parts:['brain','stand'], note:'The footprint shows the assembled HD-BET pair. Print each part separately at the same scale. Its stand follows this brain surface only.'},
  left: {parts:['left'], note:'A geometric cut through the HD-BET model. Print flat side down and use the same scale for the right piece.'},
  right: {parts:['right'], note:'A geometric cut through the HD-BET model. Print flat side down and use the same scale for the left piece.'},
};
const VIEWS = {perspective:[1,.64,-.74], front:[0,0,-1], side:[1,0,0], top:[0,1,.000001]};
const triangleText = n => n.toLocaleString('en-US') + ' triangles';

// The plate measures one world unit per millimeter. The shader uses physical
// distances on that plane so the 10 mm rulings follow every camera angle.
function makeBed() {
  const bed = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1), new THREE.MeshStandardMaterial({
    color:0x2c496b, roughness:.6, metalness:.18,
  }));
  slab.position.y = -2.05;
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(1,1), new THREE.ShaderMaterial({
    uniforms:{widthMm:{value:220}, footprint:{value:new THREE.Vector2()}, warning:{value:0}},
    vertexShader:`
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader:`
      uniform float widthMm, warning;
      uniform vec2 footprint;
      varying vec2 st;
      float line(float distanceMm, float thickness) {
        float aa = max(.01, fwidth(distanceMm));
        return 1. - smoothstep(thickness - aa*.5, thickness + aa*.5, distanceMm);
      }
      void main() {
        vec2 p = st * widthMm;
        vec2 inset = min(p, widthMm - p);
        float edge = min(inset.x, inset.y);
        vec2 grid = abs(mod(p + 5., 10.) - 5.);
        vec2 aa = max(vec2(.001), fwidth(p));
        vec2 ruling = 1. - smoothstep(vec2(0.), aa * .78, grid);
        float lines = max(ruling.x, ruling.y);
        vec2 center = (st - .5) * widthMm;
        vec2 q = center / footprint;
        float shadow = exp(-5.6 * dot(q,q));
        vec3 base = mix(vec3(.088,.168,.274), vec3(.155,.276,.414), st.y * .7 + .15);
        vec3 col = mix(base, vec3(.39,.6,.82), .46 * lines);
        col += .24 * line(max(grid.x,grid.y), .62);
        float ticks = max(line(grid.x,.31)*step(inset.y,3.),line(grid.y,.31)*step(inset.x,3.));
        vec3 rim = mix(vec3(.52,.76,.99),vec3(1.,.60,.42),warning);
        float corners = step(max(inset.x,inset.y), 10.);
        col = mix(col, rim, max(ticks*.92, line(edge,.56 + corners*.46)));
        col += (1. - smoothstep(4.6,5.4,edge)) * rim * (.04 + warning*.13);
        col *= 1. - shadow * .85;
        gl_FragColor = vec4(col,1.);
      }`,
  }));
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = -.02;
  bed.add(slab, grid);
  return {bed, uniforms:grid.material.uniforms};
}

function atlasGeometry({vertices, indices, normal, ao}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  // Preserve the atlas' sampled ambient occlusion in deep grooves.
  const colors = new Uint8Array(ao.length * 3);
  for (let i = 0; i < ao.length; i++) {
    const light = ao[i] / 255;
    colors.fill(Math.round(255 * (.25 + light * .75)), i*3, i*3+3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
  return geometry;
}

/** The generated STL always reads the unmodified source, never the scene. */
export class PrintStudio {
  constructor(root, version) {
    this.root=root;
    // Use the plain-stand edition even if an older kit is cached.
    this.version=version+'-lab2';
    this.events=new AbortController();
    this.parts={};
    this.pending={};
    this.info={};
    this.selection=0;
    this.active=false;
    this.bedSize=220;
    this.q=selector=>root.querySelector(selector);
    this.all=selector=>Array.from(root.querySelectorAll(selector));
    this.status=this.q('[data-print-status]');
    this.holder=this.q('[data-print-canvas]');
    this.guides=this.q('.lab-guides');
    this.model=this.q('#print-model');
    this.scale=this.q('#print-scale');
    this.original=document.querySelector('[data-print-original]');
    this.group=new THREE.Group();
    this.group.rotation.x=-Math.PI/2;
    this.on=(target,type,handler)=>target.addEventListener(type,handler,{signal:this.events.signal});

    this.all('[data-lab-icon]').forEach(node=>node.innerHTML=icon(node.dataset.labIcon));
    this.all('[data-print-color]').forEach(button=>{
      button.style.setProperty('--swatch',button.dataset.printColor);
      this.on(button,'click',()=>this.chooseColor(button));
    });
    this.chooseColor(this.q('[data-print-color][aria-pressed="true"]'));
    this.on(this.model,'change',()=>this.select(this.model.value));
    this.on(this.q('[data-print-retry]'),'click',()=>this.select(this.mode));
    this.all('[data-print-camera]').forEach(button=>this.on(button,'click',()=>this.frame(button.dataset.printCamera)));
    this.all('[data-print-bed]').forEach(button=>this.on(button,'click',()=>{
      this.bedSize=Number(button.dataset.printBed);
      this.all('[data-print-bed]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
      this.updatePlan();
    }));
    this.all('[data-print-size]').forEach(button=>this.on(button,'click',()=>{
      this.scale.value=button.dataset.printSize==='fit'?this.plan.fitPercent:button.dataset.printSize;
      this.updatePlan();
    }));
    this.on(this.scale,'input',()=>this.updatePlan());
    this.all('[data-print-export]').forEach(button=>this.on(button,'click',()=>{
      const key=MODES[this.mode].parts[Number(button.dataset.printExport)];
      this.download(key, this.scale.valueAsNumber);
    }));
    this.on(this.original,'click',()=>this.download('surface',100));
    const jump=document.querySelector('[data-print-library]');
    jump.hidden=false;
    this.on(jump,'click',()=>{
      const target=document.getElementById('lab-files');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    });
    this.informationReady=this.loadInformation();
    this.model.disabled=false;
    try {
      this.initScene();
    } catch {
      // A GPU is optional for sizing and downloading the actual triangles.
      this.previewUnavailable=true;
    }
    this.ready=this.select(this.model.value);
  }

  assetUrl(file) {
    return './public/data/'+file+'?v='+encodeURIComponent(this.version);
  }

  async loadInformation() {
    document.querySelectorAll('.lab-files a[download]').forEach(link=>{
      const url=new URL(link.href);
      url.searchParams.set('v',this.version);
      link.href=url.href;
    });
    const jobs = [
      ['b2p-print-editions.json',data=>({b2p:data.editions.find(v=>v.id==='full')})],
      ['b2p-display-stand.json',data=>({b2pStand:data})],
      ['print-edition.json',data=>({brain:data.brain,head:data.head,stand:data.stand})],
    ];
    await Promise.all(jobs.map(async ([file,read])=>{
      try {
        const response=await fetch(this.assetUrl(file),{signal:this.events.signal});
        if(!response.ok)return;
        const meta=await response.json();
        if(this.disposed||meta.version!==1)return;
        const info=read(meta);
        Object.assign(this.info,info);
        Object.keys(info).forEach(key=>this.updateStats(key));
      } catch {
        // Missing catalog details must not disable the planner or original files.
      }
    }));
  }

  updateStats(key) {
    const target=document.getElementById(PARTS[key].stats);
    if(!target)return;
    const part=this.parts[key],meta=this.info[key];
    const size=part?.box.getSize(new THREE.Vector3()).toArray()??meta?.dimensionsMm;
    const triangles=part?.count??meta?.triangles??meta?.faces??meta?.topology?.faces;
    if(size?.length===3&&size.every(Number.isFinite)&&Number.isFinite(triangles)){
      target.textContent=size.map(mm=>mm.toFixed(1)).join(' × ')+' mm · '+triangleText(triangles);
    }
  }

  async loadPart(key) {
    if(this.parts[key])return this.parts[key];
    if(this.pending[key])return this.pending[key];
    const spec=PARTS[key];
    this.pending[key]=(async()=>{
      const box=new THREE.Box3();
      let source,count,geometries;
      if(key==='surface'){
        source=await loadMesh('./public/data/atlas/surface.bin.gz',this.events.signal);
        count=source.reduce((sum,part)=>sum+part.indices.length/3,0);
        geometries=source.map(atlasGeometry);
        for(const geometry of geometries){
          geometry.computeBoundingBox();
          box.union(geometry.boundingBox);
        }
      } else {
        const response=await fetch(this.assetUrl(spec.file),{signal:this.events.signal});
        if(!response.ok)throw new Error('Could not load model');
        source=await response.arrayBuffer();
        count=stlCount(source);
        const raw=new STLLoader().parse(source);
        raw.computeBoundingBox();
        box.copy(raw.boundingBox);
        if(spec.stand){
          geometries=[raw];
        } else {
          // Weld only the display copy for smooth shading. Use source bounds.
          raw.deleteAttribute('normal');
          const display=mergeVertices(raw,.000001);
          raw.dispose();
          display.computeVertexNormals();
          geometries=[display];
        }
      }
      if(this.disposed||!box.getSize(new THREE.Vector3()).toArray().every(mm=>Number.isFinite(mm)&&mm>0)){
        geometries.forEach(g=>g.dispose());
        throw new Error('Model unavailable');
      }
      const nodes=geometries.map(geometry=>{
        const material=new THREE.MeshStandardMaterial({vertexColors:geometry.hasAttribute('color')});
        this.paint(material,spec.stand);
        const mesh=new THREE.Mesh(geometry,material);
        mesh.visible=false;
        mesh.castShadow=true;
        mesh.receiveShadow=Boolean(spec.stand);
        this.group.add(mesh);
        return mesh;
      });
      this.parts[key]={source,count,nodes,box};
      this.updateStats(key);
      if(key==='surface')this.original.disabled=false;
      return this.parts[key];
    })();
    try {return await this.pending[key];}
    finally {delete this.pending[key];}
  }

  chooseColor(button) {
    this.color=button.dataset.printColor;
    this.all('[data-print-color]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    for(const [key,part] of Object.entries(this.parts)){
      for(const node of part.nodes)this.paint(node.material,PARTS[key].stand);
    }
    this.draw();
  }

  paint(material,stand) {
    const copper=this.color==='#df8a55';
    material.color.set(stand?'#637f9e':this.color);
    material.roughness=copper ? .41 : .65;
    material.metalness=copper ? .28 : .025;
  }

  async select(mode) {
    if(!Object.hasOwn(MODES,mode)||this.disposed)return false;
    this.mode=mode;
    this.model.value=mode;
    const selection=++this.selection;
    const info=MODES[mode];
    const name=this.model.selectedOptions[0].textContent;
    this.box=null;
    this.guides.style.display='none';
    this.group.children.forEach(mesh=>mesh.visible=false);
    if(this.bed)this.bed.visible=false;
    this.setReady(false);
    this.q('[data-print-note]').textContent=info.note;
    this.q('[data-print-triangles]').textContent='';
    this.q('[data-print-fit]').textContent='';
    this.all('[data-print-dimensions] dd').forEach(dd=>dd.textContent='—');
    this.q('[data-print-export="1"]').hidden=info.parts.length===1;
    this.q('[data-print-size-label]').textContent=info.parts.length===1?'Model size':'Assembled size';
    this.q('[data-print-retry]').hidden=true;
    this.status.hidden=false;
    this.status.textContent='Loading '+name+'…';
    this.draw();
    try {
      const parts=await Promise.all(info.parts.map(key=>this.loadPart(key)));
      if(this.disposed||selection!==this.selection)return false;
      this.box=new THREE.Box3();
      for(const part of parts){
        this.box.union(part.box);
        part.nodes.forEach(node=>node.visible=true);
      }
      this.size=this.box.getSize(new THREE.Vector3()).toArray();
      this.center=this.box.getCenter(new THREE.Vector3());
      this.q('[data-print-triangles]').textContent=triangleText(parts.reduce((sum,part)=>sum+part.count,0));
      this.holder.setAttribute('aria-label',name+'. Drag to turn and scroll to zoom. Arrow keys turn, plus and minus zoom, Home resets.');
      this.status.hidden=true;
      this.setReady(true);
      this.updatePlan();
      if(this.previewUnavailable)this.showFallback();
      else this.frame('perspective');
      return true;
    } catch {
      if(this.disposed||selection!==this.selection)return false;
      this.status.textContent='This model could not load. Retry or choose another model.';
      this.status.hidden=false;
      this.q('[data-print-retry]').hidden=false;
      return false;
    }
  }

  setReady(ready) {
    this.all('[data-print-export],[data-print-size],#print-scale').forEach(control=>control.disabled=!ready);
    const noPreview=!ready||this.previewUnavailable;
    this.all('[data-print-camera],[data-print-color]').forEach(button=>button.disabled=noPreview);
    if(this.controls)this.controls.enabled=!noPreview&&this.active;
  }

  updatePlan() {
    if(!this.box)return;
    const percent=this.scale.valueAsNumber;
    const plan=planPrint(this.size,percent,this.bedSize);
    this.plan=plan;
    const {dimensions,edge,fitPercent}=plan;
    const kit=MODES[this.mode].parts.length>1;
    this.q('[data-print-scale]').textContent=percent+'%';
    this.scale.style.setProperty('--fill',(percent-30)/95*100+'%');
    this.scale.setAttribute('aria-valuetext',percent+' percent');
    this.all('[data-print-size]').forEach(button=>{
      if(button.dataset.printSize==='fit'){
        button.title='Fit at '+fitPercent+'% with at least '+marginMm+' mm on each side';
        button.setAttribute('aria-label','Fit bed at '+fitPercent+' percent with at least '+marginMm+' millimeters on each side');
      }else button.setAttribute('aria-pressed',String(Number(button.dataset.printSize)===percent));
    });
    this.all('[data-print-dimensions] dd').forEach((dd,i)=>dd.textContent=dimensions[i].toFixed(1));
    const fit=this.q('[data-print-fit]');
    fit.dataset.state=edge<0?'outside':edge<marginMm?'tight':'inside';
    const distance=Math.abs(edge)<.1&&edge!==0?'<0.1':Math.abs(edge).toFixed(1);
    fit.textContent=edge<0?'Overhangs bed by '+distance+' mm':(edge<marginMm?'Tight fit':'Fits bed')+' · '+distance+' mm to nearest edge';
    const primary=this.q('[data-print-export="0"]');
    primary.lastElementChild.textContent=kit?'Brain STL':'Download STL · '+percent+'%';
    this.q('[data-print-export-note]').textContent=kit
      ? 'Both export at '+percent+'%. Import at 100% in mm.'
      : 'Import in millimeters at 100%.';
    if(!this.bed||this.previewUnavailable)return;
    const factor=percent/100;
    this.renderer.shadowMap.enabled=kit;
    this.renderer.shadowMap.needsUpdate=kit;
    this.group.scale.setScalar(factor);
    this.group.position.set(-this.center.x,-this.box.min.z,this.center.y).multiplyScalar(factor);
    this.bed.scale.set(this.bedSize,1,this.bedSize);
    this.uniforms.widthMm.value=this.bedSize;
    this.uniforms.footprint.value.set(dimensions[0],dimensions[1]);
    this.uniforms.warning.value=edge<0 ? 1 : edge<marginMm ? .55 : 0;
    this.draw();
  }

  download(key,percent) {
    if(!this.parts[key])return;
    try {
      const data=scaledSTL(this.parts[key].source,percent);
      const url=URL.createObjectURL(new Blob([data],{type:'model/stl'}));
      const link=document.createElement('a');
      link.download=PARTS[key].name+'-'+percent+'pct.stl';
      link.href=url;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    } catch {
      this.q('[data-print-export-note]').textContent='Could not prepare this file. Retry or use an original file below.';
    }
  }

  initScene() {
    this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.shadowMap.autoUpdate=false;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.holder.append(this.renderer.domElement);
    this.scene=new THREE.Scene();
    this.camera=new THREE.OrthographicCamera(-200,200,200,-200,1,1800);
    this.camera.position.set(0,280,-500);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.minZoom=.55;
    this.controls.maxZoom=5;
    this.controls.enablePan=false;
    this.controls.addEventListener('change',()=>{
      if(!this.settingView)this.highlightCamera(null);
      this.draw();
    });
    this.scene.add(new THREE.HemisphereLight(0xfff2f0,0x475274,1.38));
    // Only the fitted stands receive a cast shadow. Orbiting and recoloring
    // the model do not change the light or geometry, so reuse the depth map.
    const key=new THREE.DirectionalLight(0xffefdf,2.45);
    key.position.set(220,360,60);
    key.castShadow=true;
    Object.assign(key.shadow,{intensity:.83,normalBias:.24,radius:5});
    Object.assign(key.shadow.camera,{left:-185,right:185,top:225,bottom:-145,far:800});
    key.shadow.camera.updateProjectionMatrix();
    this.scene.add(key);
    for(const [color,power,position] of [
      [0xffdcdc,1.05,[-90,45,-280]],
      [0xbde3ff,1.7,[-170,135,290]],
    ]){
      const light=new THREE.DirectionalLight(color,power);
      light.position.set(...position);
      this.scene.add(light);
    }
    const {bed,uniforms}=makeBed();
    this.bed=bed;
    this.uniforms=uniforms;
    this.scene.add(this.group,bed);
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(this.holder);
    this.on(this.holder,'keydown',event=>this.keyboard(event));
    this.on(this.renderer.domElement,'webglcontextlost',event=>{
      event.preventDefault();
      this.previewUnavailable=true;
      this.showFallback();
    });
    this.on(this.renderer.domElement,'webglcontextrestored',()=>{
      this.previewUnavailable=false;
      if(!this.box)return;
      this.status.hidden=true;
      this.setReady(true);
      this.resize();
      this.updatePlan();
      this.frame('perspective');
    });
    this.resize();
  }

  showFallback() {
    this.guides.style.display='none';
    this.q('.lab-grid-key').style.visibility='hidden';
    this.status.hidden=false;
    this.status.textContent='3D preview unavailable. You can still size and download the model.';
    this.setReady(Boolean(this.box));
  }

  setActive(active) {
    this.active=Boolean(active);
    if(this.controls)this.controls.enabled=this.active&&Boolean(this.box)&&!this.previewUnavailable;
    if(this.active)this.resize();
  }

  resize() {
    if(!this.renderer||this.disposed||this.previewUnavailable)return;
    const {width,height}=this.holder.getBoundingClientRect();
    if(width<1||height<1)return;
    this.aspect=width/height;
    this.fieldWidth=width;
    this.fieldHeight=height;
    this.renderer.setSize(width,height,false);
    this.draw();
  }

  highlightCamera(view) {
    if(view===this.view)return;
    this.view=view;
    this.guides.style.display='none';
    this.all('[data-print-camera]').forEach(button=>{
      if(button.dataset.printCamera!=='perspective')button.setAttribute('aria-pressed',String(button.dataset.printCamera===view));
    });
  }

  frame(view) {
    if(!this.box||this.previewUnavailable)return;
    this.settingView=true;
    this.highlightCamera(view);
    this.camera.zoom=1;
    this.controls.target.set(0,0,0);
    this.camera.position.set(...VIEWS[view]).normalize().multiplyScalar(720);
    this.controls.update();
    this.settingView=false;
    this.draw();
  }

  keyboard(event) {
    if(!this.box||this.previewUnavailable||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','Home'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='Home'){this.frame('perspective');return;}
    this.highlightCamera(null);
    const spherical=new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    if(event.key==='ArrowLeft')spherical.theta-=.12;
    if(event.key==='ArrowRight')spherical.theta+=.12;
    if(event.key==='ArrowUp')spherical.phi-=.12;
    if(event.key==='ArrowDown')spherical.phi+=.12;
    if(['+','='].includes(event.key))this.camera.zoom*=1.1;
    if(event.key==='-')this.camera.zoom/=1.1;
    this.camera.zoom=THREE.MathUtils.clamp(this.camera.zoom,this.controls.minZoom,this.controls.maxZoom);
    spherical.makeSafe();
    this.camera.position.setFromSpherical(spherical).add(this.controls.target);
    this.controls.update();
    this.draw();
  }

  // Project the actual mesh and bed onto the orthographic camera's screen
  // axes. Keep a 100% reference span while shrinking a model so it stays
  // visibly smaller relative to the grid. This also frames tall models and
  // overhanging assemblies without clipping their tops or plate corners.
  fitCamera() {
    const camera=this.camera;
    const d=camera.position.clone().normalize();
    const right=new THREE.Vector3(d.z,0,-d.x).normalize();
    const up=d.clone().cross(right);
    let low=Infinity, high=-Infinity, halfWidth=0;
    for(const mesh of this.group.children){
      if(!mesh.visible)continue;
      const points=mesh.geometry.attributes.position.array;
      for(let i=0;i<points.length;i+=3){
        const x=points[i]-this.center.x;
        const y=points[i+2]-this.box.min.z;
        const z=this.center.y-points[i+1];
        const height=x*up.x+y*up.y+z*up.z;
        high=Math.max(high,height);
        low=Math.min(low,height);
        halfWidth=Math.max(halfWidth,Math.abs(x*right.x+z*right.z));
      }
    }
    const factor=this.group.scale.x;
    const reference=Math.max(1,factor);
    const showBed=d.y>=-0.00001;
    this.bed.visible=showBed;
    this.q('.lab-grid-key').style.visibility=showBed?'':'hidden';
    const bedWidth=(Math.abs(right.x)+Math.abs(right.z))*this.bedSize;
    const bedTop=showBed?bedWidth*Math.abs(d.y)/2:-Infinity;
    const bedBottom=showBed?-bedTop-4*up.y:Infinity;
    const width=Math.max(2*halfWidth*reference,bedWidth);
    const height=Math.max(high*reference,bedTop)-Math.min(low*reference,bedBottom);
    const center=(Math.max(high*factor,bedTop)+Math.min(low*factor,bedBottom))/2;
    const measure=this.view&&this.view!=='perspective'&&camera.zoom===1;
    const halfSpan=measure
      ? .5*this.fieldHeight*Math.max(height/Math.max(1,this.fieldHeight-72),width/Math.max(1,this.fieldWidth-72))
      : .54*Math.max(height,width/this.aspect);
    camera.left=-halfSpan*this.aspect;
    camera.right=halfSpan*this.aspect;
    camera.top=center+halfSpan;
    camera.bottom=center-halfSpan;
    camera.updateProjectionMatrix();
    this.guides.style.display=measure?'block':'none';
    if(measure)this.drawGuides(this.fieldHeight/(2*halfSpan));
  }

  drawGuides(mmToPx) {
    // The side, front and overhead cameras align directly with the native axes.
    // Span the assembled object, even when a part extends beyond the bed.
    const top=this.view==='top';
    const [width,depth,height]=this.plan.dimensions;
    const dx=this.view==='side'?depth:width;
    const dy=top?depth:height;
    const x0=(this.fieldWidth-dx*mmToPx)/2;
    const x1=x0+dx*mmToPx;
    const y0=(this.camera.top-(top?depth/2:height))*mmToPx;
    const y1=y0+dy*mmToPx;
    const plateTop=(this.camera.top-this.bedSize/2)*mmToPx;
    const plateRight=(this.fieldWidth+this.bedSize*mmToPx)/2;
    const lineY=(top?Math.min(plateTop,y0):y0)-14;
    const lineX=(top?Math.max(plateRight,x1):x1)+14;
    const [extensions,rulers,xLabel,yLabel]=this.guides.children;
    extensions.setAttribute('d',
      `M${x0} ${y0}V${lineY} M${x1} ${y0}V${lineY} M${x1} ${y0}H${lineX} M${x1} ${y1}H${lineX}`);
    rulers.setAttribute('d',
      `M${x0} ${lineY}H${x1} M${x0} ${lineY-4}v8 M${x1} ${lineY-4}v8 `+
      `M${lineX} ${y0}V${y1} M${lineX-4} ${y0}h8 M${lineX-4} ${y1}h8`);
    xLabel.setAttribute('transform',`translate(${this.fieldWidth/2} ${lineY-7})`);
    yLabel.setAttribute('transform',`translate(${lineX+7} ${(y0+y1)/2}) rotate(90)`);
    xLabel.textContent=dx.toFixed(1)+' mm';
    yLabel.textContent=dy.toFixed(1)+' mm';
  }

  draw() {
    if(!this.active||this.disposed||this.previewUnavailable||!this.aspect||this.raf)return;
    this.raf=requestAnimationFrame(()=>{
      this.raf=null;
      if(!this.active||this.disposed||this.previewUnavailable)return;
      if(this.box)this.fitCamera();
      this.renderer.render(this.scene,this.camera);
    });
  }

  destroy() {
    this.disposed=true;
    this.selection++;
    this.events.abort();
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.controls?.dispose();
    for(const mesh of [...this.group.children,...(this.bed?.children??[])]){
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.scene?.children.forEach(object=>object.shadow?.dispose());
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}
