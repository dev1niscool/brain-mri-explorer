import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {STLLoader} from './vendor/STLLoader.js';
import {mergeVertices} from './vendor/BufferGeometryUtils.js';
import {loadMesh} from './atlas-render.js?v=3';
import {icon, announce} from './studio-kit.js?v=2';
import {marginMm, planPrint, stlCount} from './print-planner.js?v=3';

import {once} from './atlas-scans.js?v=2';
import {MODES,PARTS,faceUp,projectFor,printRoute,printLink} from './print-models.js?v=1';
import {offerFile,printArchive,pairNotes,fileFor} from './print-files.js?v=1';
import {PlateEditor} from './plate-editor.js?v=1';
import {kitState,kitLink} from './skull-parts.js?v=fit-2';
import {lightLink,lightState} from './light-geometry.js?v=1';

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
    this.version=version+'-display3';
    this.projects={display:'halo',split:'medial',skull:'skull',light:'light',other:'b2p'};
    this.pose='together';
    this.preferences=matchMedia('(prefers-reduced-motion: no-preference)');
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
    this.still=this.q('[data-preview-still]');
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
    this.editor=new PlateEditor(this);
    this.on(this.q('[data-label-jump]'),'click',async()=>{
      if(this.mode!=='strata')await this.choose('strata');
      if(this.mode==='strata' && this.box)this.editor.field.focus();
    });
    this.on(this.model,'change',()=>this.choose(this.model.value));
    for(const button of this.all('[data-project]')){
      this.on(button,'click',()=>this.choose(this.projects[button.dataset.project]));
    }
    for(const button of this.all('[data-design]')){
      this.on(button,'click',()=>this.choose(button.dataset.design));
    }
    for(const button of this.all('[data-print-pose]')){
      this.on(button,'click',()=>this.setPose(button.dataset.printPose));
    }
    this.on(this.q('[data-print-zip]'),'click',()=>this.zip());
    this.on(this.q('[data-print-share]'),'click',async()=>{
      const url=new URL(location.pathname,location.origin);
      url.hash=this.link();
      try {
        await navigator.clipboard.writeText(url.href);
        announce('Design link copied without lettering');
      } catch {
        this.record();
        announce('Copy the design link from the address bar');
      }
    });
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
      this.record();
    }));
    this.on(this.scale,'input',()=>this.updatePlan());
    this.on(this.scale,'change',()=>this.record());
    this.all('[data-print-export]').forEach(button=>this.on(button,'click',()=>{
      const key=MODES[this.mode].parts[Number(button.dataset.printExport)];
      this.download(key, this.scale.valueAsNumber);
    }));
    this.on(this.original,'click',async()=>{
      try {
        await this.loadPart('surface');
        this.download('surface',100);
      } catch { announce('Could not open the Five Scans file. Try the collection ZIP.') }
    });
    this.original.disabled=false;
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
    this.ready=this.route(location.hash);
  }

  route(hash) {
    const kit=kitState(hash);
    if(kit)return this.showKit(kit);
    if(hash==='#print'&&this.kitActive){this.record();return}
    const image=lightState(hash);
    if(image){
      if(this.lightActive&&this.lightState.key===image.key&&this.lightState.slice===image.slice)return;
      return this.showLight(image);
    }
    if(hash==='#print'&&this.lightActive){this.record();return}
    const route=printRoute(hash);
    if(!route)return;
    if(this.mode && hash==='#print' && this.box) {
      this.record();
      return;
    }
    this.scale.value=String(route.percent);
    if(this.mode===route.key && this.box){
      if(MODES[this.mode].pair)this.setPose(route.side);
      else this.updatePlan();
      return;
    }
    return this.select(route.key,route.side);
  }

  link() {
    if(this.kitActive)return kitLink(this.design);
    return this.lightActive?lightLink(this.lightState):printLink(this.mode,this.scale.valueAsNumber,this.pose);
  }

  record() {
    if(this.active && (this.mode||this.lightActive||this.kitActive) && location.hash!==this.link()) history.replaceState(history.state,'',this.link());
  }

  async showKit(state){
    const token=++this.selection;
    if(this.lightActive){
      this.light?.leave();this.lightActive=false;
      this.q('#lab-light').hidden=true;
    }
    this.stopLift();
    if(this.controls)this.controls.enabled=false;
    this.box=null;
    this.kitActive=true;this.design=state;
    this.root.dataset.projectType='skull';
    this.root.dataset.designName='skull';
    for(const b of this.all('[data-project]'))b.setAttribute('aria-pressed',String(b.dataset.project==='skull'));
    const panel=this.q('#lab-skull');
    panel.hidden=false;
    document.querySelector('#view-print .lab-links a').href='./public/data/skull-print/skull-guide.pdf?v=fit-2';
    try{
      const {SkullKit}=await import('./skull-kit.js?v=fit-2');
      if(this.disposed||token!==this.selection)return;
      this.kit??=new SkullKit(this);
      await this.kit.show(state);
    }catch(error){
      if(token!==this.selection)return;
      console.error('Kit unavailable',error);
      this.kit?.dispose();this.kit=null;
      panel.innerHTML='<p class="light-failure">The preview could not start. <a href="./public/data/skull-print/skull-kit.zip?v=fit-2" download>Download the full kit and guide ↓</a></p>';
    }
  }

  leaveKit(){
    if(!this.kitActive)return;
    this.kitActive=false;
    this.kit?.leave();
    this.q('#lab-skull').hidden=true;
    document.querySelector('#view-print .lab-links a').href='./public/data/five-scans/guide.pdf';
  }

  async showLight(state) {
    this.leaveKit();
    const token=++this.selection;
    this.stopLift();
    this.box=null;
    this.lightActive=true;this.lightState=state;
    this.root.dataset.projectType='light';
    this.root.dataset.designName='light';
    for(const b of this.all('[data-project]'))b.setAttribute('aria-pressed',String(b.dataset.project==='light'));
    const panel=this.q('#lab-light');
    panel.hidden=false;
    try{
      const {LightPrint}=await import('./light-print.js?v=1');
      if(this.disposed||token!==this.selection)return;
      this.light??=new LightPrint(this);
      await this.light.show(state);
    }catch{
      if(token!==this.selection)return;
      panel.innerHTML='<p class="light-failure">Could not open the designer. <a href="./public/data/five-scans/light-t2.zip" download>Download the T2 panel and foot ↓</a></p>';
      this.light?.dispose();this.light=null;
    }
  }

  choose(key) {
    if(key==='skull'){
      this.ready=this.showKit(this.design||kitState('#print?model=skull'));
      this.record();return this.ready;
    }
    if(key==='light'){
      this.ready=this.showLight(this.lightState||{key:'t2',slice:16});
      this.record();
      return this.ready;
    }
    this.ready=this.select(key, this.pose==='right'?'right':'left');
    this.record();
    return this.ready;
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
      if(key==='surface'||spec.side){
        const mesh=spec.side?'hemispheres':'surface';
        const list=await once('mesh-'+mesh,()=>loadMesh('./public/data/atlas/'+mesh+'.bin.gz',this.events.signal));
        source=spec.side?[faceUp(list[spec.side===1?1:0],spec.side)]:list;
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
        this.paint(material,spec);
        const mesh=new THREE.Mesh(geometry,material);
        mesh.visible=false;
        mesh.castShadow=true;
        mesh.receiveShadow=Boolean(spec.stand);
        this.group.add(mesh);
        return mesh;
      });
      this.parts[key]={source,count,nodes,box,blank:key==='strata'?source:null};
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
      for(const node of part.nodes)this.paint(node.material,PARTS[key]);
    }
    this.draw();
  }

  paint(material,spec) {
    const surface=this.color;
    const color=spec.stand?(spec.color||'#637f9e'):surface;
    const copper=color==='#df8a55'||color==='#d78c57';
    material.color.set(color);
    material.roughness=copper ? .41 : .65;
    material.metalness=copper ? .28 : .025;
  }

  refreshControls() {
    const info=MODES[this.mode], project=projectFor(this.mode);
    this.root.dataset.projectType=project;
    this.root.dataset.designName=this.mode;
    this.root.dataset.pose=this.pose;
    this.q('.lab-model').hidden=project!=='other';
    this.q('.lab-title').hidden=project==='other';
    this.q('[data-lab-series]').textContent=info.pair?'Split brain':'Five Scans';
    this.q('[data-design-title]').textContent=info.stand||info.pair?info.title:'Solo';
    this.q('.lab-editions').hidden=project!=='display';
    this.q('.lab-splits').hidden=!info.pair;
    this.q('.lab-nameplate').hidden=this.mode!=='strata';
    this.q('[data-label-jump]').hidden=project!=='display'||this.mode==='strata';
    this.q('.lab-poses').hidden=!info.pair&&!info.stand;
    this.q('[data-print-zip]').hidden=info.parts.length!==2;
    this.q('[data-print-export="1"]').hidden=info.parts.length!==2;
    this.q('#lab-color strong').textContent=info.stand?'Brain color':'Preview color';
    for(const b of this.all('[data-project]'))b.setAttribute('aria-pressed',String(b.dataset.project===project));
    for(const b of this.all('[data-design]'))b.setAttribute('aria-pressed',String(b.dataset.design===this.mode));
    for(const b of this.all('[data-print-pose]')){
      const pose=b.dataset.printPose;
      b.hidden=pose==='label'?this.mode!=='strata':['left','right'].includes(pose)!==Boolean(info.pair);
      b.setAttribute('aria-pressed',String(pose===this.pose));
    }
    this.q('[data-print-note]').textContent=this.pose==='lift'
      ? 'Lifted for inspection. The size and both exports stay at the selected scale.' : info.note;
    const standOnly=['stand','label'].includes(this.pose);
    this.q('[data-print-size-label]').textContent=info.pair?(this.pose==='right'?'Right':'Left')+' piece':
      standOnly?'Stand size':info.parts.length===1?'Model size':'Assembled size';
  }

  async select(mode,side='left') {
    if(!Object.hasOwn(MODES,mode)||this.disposed)return false;
    this.leaveKit();
    if(this.lightActive){
      this.light?.leave();this.lightActive=false;
      this.q('#lab-light').hidden=true;
    }
    this.stopLift();
    this.mode=mode;
    this.model.value=mode;
    this.projects[projectFor(mode)]=mode;
    const selection=++this.selection;
    const info=MODES[mode];
    const name=this.model.selectedOptions[0].textContent;
    this.pose=info.pair?side:'together';
    this.box=null;
    this.guides.style.display='none';
    this.group.children.forEach(mesh=>{
      mesh.visible=false;
      mesh.position.set(0,0,0);
    });
    if(this.bed)this.bed.visible=false;
    this.refreshControls();
    this.resize();
    this.setReady(false);
    this.q('[data-print-triangles]').textContent='';
    this.q('[data-print-fit]').textContent='';
    this.all('[data-print-dimensions] dd').forEach(dd=>dd.textContent='—');
    this.q('[data-print-retry]').hidden=true;
    this.still.hidden=true;
    this.status.hidden=false;
    this.status.textContent='Loading '+name+'…';
    this.draw();
    try {
      if(mode==='strata')this.editor.load();
      const tasks=info.parts.map(key=>this.loadPart(key));
      if(info.stand){
        tasks.push(this.catalog??=fetch(this.assetUrl('five-scans/manifest.json'),{signal:this.events.signal})
          .then(res=>{if(!res.ok)throw new Error('Stand index unavailable');return res.json()})
          .catch(error=>{this.catalog=null;throw error}));
      }
      const parts=await Promise.all(tasks);
      if(this.disposed||selection!==this.selection)return false;
      this.rise=0;
      if(info.stand){
        const data=parts.pop().stands[mode];
        const source=parts[1].blank||parts[1].source;
        if(stlCount(source)!==data.triangles || !(data.riseMm>0 && data.riseMm<50))throw new Error('Stand mismatch');
        this.rise=data.riseMm-parts[0].box.min.z;
      }
      if(mode==='strata')this.editor.apply();
      this.holder.setAttribute('aria-label',name+'. Drag to turn and scroll to zoom. Arrow keys turn, plus and minus zoom, Home resets.');
      this.status.hidden=true;
      this.setReady(true);
      this.place();
      if(this.previewUnavailable)this.showFallback();
      else this.frame('perspective');
      return true;
    } catch {
      if(this.disposed||selection!==this.selection)return false;
      this.box=null;
      this.setReady(false);
      this.status.textContent='This model could not load. Retry or choose another model.';
      this.status.hidden=false;
      this.q('[data-print-retry]').hidden=false;
      return false;
    }
  }

  place() {
    const info=MODES[this.mode];
    this.box=new THREE.Box3();
    const solo=['label','stand'].includes(this.pose);
    this.lift=this.pose==='lift'?52:0;
    this.required=0;
    info.parts.forEach((key,index)=>{
      const part=this.parts[key];
      const dims=part.box.getSize(new THREE.Vector3());
      this.required=Math.max(this.required,dims.x,dims.y);
      const show=info.pair ? index===(this.pose==='right'?1:0) : !solo||index===1;
      const dz=index===0?this.rise:0;
      for(const node of part.nodes) {
        node.visible=show;
        node.position.z=dz+(index===0?this.lift:0);
      }
      // Assembly dimensions always use the actual seated position.
      if(show)this.box.union(part.box.clone().translate(new THREE.Vector3(0,0,dz)));
    });
    this.size=this.box.getSize(new THREE.Vector3()).toArray();
    this.center=this.box.getCenter(new THREE.Vector3());
    this.updatePlan();
  }

  stopLift() {
    cancelAnimationFrame(this.lifting);
    this.lifting=null;
  }

  setPose(pose) {
    if (!this.box || this.disposed) return;
    const prior=this.pose, from=this.lift;
    this.stopLift();
    this.pose=pose;
    this.refreshControls();
    this.place();
    this.record();
    if (this.previewUnavailable) { this.showFallback(); return; }
    const canLift=['lift','together'].includes(prior) && ['lift','together'].includes(pose);
    if(!canLift || this.view!=='perspective')this.frame('perspective');
    if(this.preferences.matches && from!==this.lift && canLift) {
      const start=performance.now(), target=this.lift;
      const animate=time=>{
        const q=Math.min(1,Math.max(0,(time-start)/560));
        this.lift=THREE.MathUtils.lerp(from,target,q*q*(3-2*q));
        for(const node of this.parts.surface.nodes)node.position.z=this.rise+this.lift;
        this.renderer.shadowMap.needsUpdate=true;
        this.draw();
        if(q<1)this.lifting=requestAnimationFrame(animate);
      };
      animate(start);
    }
  }

  updateStand(source,raised) {
    const part=this.parts.strata;
    const node=part.nodes[0];
    const geometry=new STLLoader().parse(source);
    if(raised){
      // A preview-only bronzed finish makes the actual raised facets readable.
      const n=geometry.getAttribute('position').count;
      const tint=new Float32Array(n*3).fill(1);
      for(let i=(n-3*raised)*3;i<tint.length;i+=3){
        tint[i]=.41;tint[i+1]=.20;tint[i+2]=.096;
      }
      geometry.setAttribute('color',new THREE.BufferAttribute(tint,3));
    }
    node.geometry.dispose();
    node.geometry=geometry;
    node.material.vertexColors=Boolean(raised);
    node.material.needsUpdate=true;
    part.source=source;
    part.count=stlCount(source);
    // The panel and its relief live within the original bounding box.
    if(this.renderer)this.renderer.shadowMap.needsUpdate=true;
    this.draw();
  }

  setReady(ready) {
    this.all('[data-print-export],[data-print-size],#print-scale,[data-print-zip],[data-print-pose],#stand-label').forEach(control=>control.disabled=!ready);
    const noPreview=!ready||this.previewUnavailable;
    this.all('[data-print-camera],[data-print-color]').forEach(button=>button.disabled=noPreview);
    this.all('[data-print-pose]').forEach(b=>{
      if(!['left','right'].includes(b.dataset.printPose))b.disabled=noPreview;
    });
    if(this.controls)this.controls.enabled=!noPreview&&this.active;
    if(this.mode==='strata')this.editor.status();
  }

  updatePlan() {
    if(!this.box)return;
    const percent=this.scale.valueAsNumber;
    const info=MODES[this.mode];
    const plan=planPrint(this.size,percent,this.bedSize);
    if(info.parts.length>1){
      // Pieces are centered and printed on separate beds. Use the largest
      // footprint for fit even while examining the smaller piece.
      const both=planPrint([this.required,this.required,0],percent,this.bedSize);
      plan.edge=both.edge;
      plan.fitPercent=both.fitPercent;
    }
    this.plan=plan;
    const {dimensions,edge,fitPercent}=plan;
    const kit=info.parts.length>1;
    const count=info.parts.reduce((sum,key)=>sum+this.parts[key].count,0);
    this.q('[data-print-triangles]').textContent=triangleText(count)+(kit?' total':'');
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
    this.q('[data-bed-note]').textContent=kit
      ? 'Fit uses the larger footprint. Check supports and height in your slicer.'
      : 'Check height, supports and margins in your slicer.';
    const first=this.q('[data-print-export="0"]'), second=this.q('[data-print-export="1"]');
    first.lastElementChild.textContent=info.pair?'Left STL':kit?'Brain STL':'Download STL · '+percent+'%';
    second.lastElementChild.textContent=info.pair?'Right STL':this.mode==='strata' && this.editor.patch?'Labeled STL':'Stand STL';
    const zip=this.q('[data-print-zip]');
    zip.lastElementChild.textContent=(info.pair?'Both halves':'Display kit')+' · '+percent+'% ZIP';
    second.disabled=zip.disabled=false;
    this.q('[data-print-export-note]').textContent=kit
      ? 'Print separately. Both files include the '+percent+'% scale.'
      : 'Import in millimeters at 100%.';
    if(this.mode==='strata')this.editor.status();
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
    if(!this.parts[key] || (key==='strata' && this.editor.error))return;
    try {
      const [name,data]=fileFor(PARTS[key].name,this.parts[key].source,percent);
      offerFile(new Blob([data],{type:'model/stl'}),name);
    } catch {
      this.q('[data-print-export-note]').textContent='Could not prepare this file. Retry or use an original file below.';
    }
  }

  zip() {
    const info=MODES[this.mode], percent=this.scale.valueAsNumber;
    if(!this.box || info.parts.length!==2 || (this.mode==='strata' && this.editor.error))return;
    try {
      const files=info.parts.map(k=>fileFor(PARTS[k].name,this.parts[k].source,percent));
      const title=info.title||this.model.selectedOptions[0].textContent;
      files.push(['Print-notes.txt',pairNotes({...info,title},percent,this.mode==='strata' && Boolean(this.editor.patch))]);
      const file=(info.project?'five-scans-':'')+this.mode+'-'+percent+'pct.zip';
      offerFile(printArchive(files),file);
    } catch {
      this.q('[data-print-export-note]').textContent='Could not pack the ZIP. Try the individual STLs.';
    }
  }

  initScene() {
    this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.shadowMap.autoUpdate=false;
    this.renderer.shadowMap.type=THREE.PCFShadowMap;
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
    key.shadow.mapSize.set(1024,1024);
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
    const contact=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.ShadowMaterial({
      color:0x02050e,opacity:.52,transparent:true,depthWrite:false
    }));
    contact.receiveShadow=true;
    contact.rotation.x=-Math.PI/2;
    contact.position.y=.02;
    this.bed.add(contact);
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(this.holder);
    this.on(this.holder,'keydown',event=>this.keyboard(event));
    this.on(this.renderer.domElement,'webglcontextlost',event=>{
      event.preventDefault();
      this.previewUnavailable=true;
      if(this.lightActive)this.light?.setActive(this.active);
      else this.showFallback();
    });
    this.on(this.renderer.domElement,'webglcontextrestored',()=>{
      this.previewUnavailable=false;
      if(this.lightActive){
        this.light?.setActive(this.active);
        return;
      }
      this.still.hidden=true;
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
    const info=MODES[this.mode];
    const image=info.stand?'kit-'+info.stand:info.pair==='flat'?'flat':info.pair?'medial-'+this.pose:null;
    this.still.hidden=!image;
    if(image)this.still.src=this.assetUrl('five-scans/'+image+'.webp');
    this.status.textContent=image?'Still preview. Sizing and downloads work without 3D.':
      '3D preview unavailable. You can still size and download the model.';
    this.setReady(Boolean(this.box));
  }

  setActive(active) {
    this.active=Boolean(active);
    if(this.kitActive){this.kit?.setActive(this.active);return}
    if(this.lightActive){this.light?.setActive(this.active);return}
    if(this.controls)this.controls.enabled=this.active&&Boolean(this.box)&&!this.previewUnavailable;
    if(this.active)this.resize();
  }

  resize() {
    if(this.kitActive){this.kit?.assembly?.stage.request();return}
    if(this.lightActive){this.light?.resize();return}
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
    let direction=VIEWS[view];
    if(view==='perspective'){
      if(this.pose==='label') direction=[.045,1,-.76];
      else if(MODES[this.mode].stand) direction=[.72,.45,-1];
      else if(MODES[this.mode].pair) direction=[this.pose==='left'?1:-1,2.6,-.22];
    }
    this.camera.position.set(...direction).normalize().multiplyScalar(720);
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
    if(this.pose==='label' && (!this.view||this.view==='perspective')){
      const point=new THREE.Vector3(-this.center.x,16-this.box.min.z,this.center.y-62).multiplyScalar(this.group.scale.x);
      const span=Math.max(129,48*this.aspect)*this.group.scale.x/2;
      camera.left=point.dot(right)-span;
      camera.right=point.dot(right)+span;
      camera.top=point.dot(up)+span/this.aspect;
      camera.bottom=point.dot(up)-span/this.aspect;
      camera.updateProjectionMatrix();
      this.guides.style.display='none';
      this.q('.lab-grid-key').style.visibility='hidden';
      this.bed.visible=false;
      return;
    }
    let low=Infinity, high=-Infinity, halfWidth=0;
    for(const mesh of this.group.children){
      if(!mesh.visible)continue;
      const points=mesh.geometry.attributes.position.array;
      for(let i=0;i<points.length;i+=3){
        const x=points[i]-this.center.x;
        const y=points[i+2]+mesh.position.z-this.box.min.z;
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
    const measure=this.view&&this.view!=='perspective'&&camera.zoom===1&&!this.lift;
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
    if(this.kitActive||this.lightActive||!this.active||this.disposed||this.previewUnavailable||!this.aspect||this.raf)return;
    this.raf=requestAnimationFrame(()=>{
      this.raf=null;
      if(this.kitActive||this.lightActive||!this.active||this.disposed||this.previewUnavailable)return;
      if(this.box)this.fitCamera();
      this.renderer.render(this.scene,this.camera);
    });
  }

  destroy() {
    this.disposed=true;
    this.selection++;
    this.stopLift();
    this.events.abort();
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.kit?.dispose();
    this.light?.dispose();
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
