import {once as geometry} from './atlas-scans.js?v=2';
import {once, readJSON, nativeScan} from './atlas-scans.js?v=3';
import {readSource} from './volume-data.js?v=exhibit-2';
import {slicePixels, meshSection, appendSection} from './face-section.js?v=1';
import {jawFrame} from './jaw-frame.js?v=fit-2';
import {icon,segment,announce} from './studio-kit.js?v=2';

const regions = {
  joint: {
    name:'Joints', title:'The rounded heads', key:'t1', start:7, min:5, max:8,
    centers:[[-47,11,-54],[50,11,-54]], width:45,
    text:'These rounded ends are the condyles. They sit just in front of the ears. On slice 7, the outer edge of the left joint reaches about 2.5 mm farther out in the revised fit.',
    limit:'The tops blend into nearby tissue. The width changes with the slice and cannot establish overall jaw size.'
  },
  branch: {
    name:'Branches', title:'The upright branches', key:'t1', start:2, min:1, max:4,
    centers:[[-41,31,-86],[46,31,-86]], width:54,
    text:'Each branch, or ramus, carries the jaw up toward the joint. Follow the thin dark walls on either side of the brighter interior. Both sides were fitted separately.',
    limit:'Where muscle and bone both appear dark, an edge can be hard to separate.'
  },
  angle: {
    name:'Angles', title:'The turn at each corner', key:'cor', start:20, min:18, max:23,
    centers:[[-43,32,-94],[47,32,-94]], width:59,
    text:'Here each upright branch curves into the body of the jaw. On slices 20 and 21 the lower turn is visible on both sides. The revised fit carries the left corner farther down and out.',
    limit:'A small shift of the section can change the apparent height of a steep edge.'
  },
  body: {
    name:'Body', title:'The two sides meet', key:'cor', start:25, min:24, max:29,
    centers:[[1,65,-110]], width:108,
    text:'The body of the jaw curves forward under the teeth. Step toward slice 29 to see the two sides join at the midline. The dark rim around each side helps place the outer walls.',
    limit:'The lower edge slips out of view toward the front. The model fills in the missing contour.'
  },
  chin: {
    name:'Chin', title:'Where the image ends', key:'sag', start:13, min:11, max:15,
    centers:[[2,79,-114]], width:92,
    text:'This side view shows the front of the jaw below the teeth. The MRI ends before the lower curve of the chin. In close-up, the dashed amber line shows the estimated curve beyond the image.',
    limit:'The tip of the chin and how far it projects remain estimates.'
  }
};
const modality={t1:'Axial T1',t2:'Axial T2',cor:'Coronal FLAIR',sag:'Sagittal T1'};
const access=key=>key==='cor'||key==='sag'?
  once('face-source-'+key,async()=>readSource(file=>'./public/data/'+file,await readJSON('linked-series.json'),key)):
  nativeScan(key);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');

// Measure the transverse span of this model section in atlas mm. Both
// cropped images share a scale but their separation on the page is arbitrary.
function extent(f,sections){
  let left,right,bottom=0;
  for (const {xy} of sections){
    for (let i=0;i<xy.length;i+=2){
      const x=xy[i],y=xy[i+1];
      if (!left||x<left.x) left={x,y};
      if (!right||x>right.x) right={x,y};
      bottom=Math.max(bottom,y);
    }
  }
  const lateral=p=>f.ras(p.x-.5,p.y-.5)[0];
  return {left,right,bottom,mm:Math.round(lateral(right)-lateral(left))};
}

function markup(){
  return `<div class="js-title">
    <h2>Jaw in section</h2>
    <button type="button" data-do="back">Back to model <span aria-hidden="true">↑</span></button>
  </div>
  ${segment('region','Region of the jaw',Object.entries(regions).map(([id,r])=>[id,r.name]))}
  <figure>
    <div class="js-instrument">
      <div class="js-screen">
        <canvas width="1240" height="744" role="img"></canvas>
        <div class="js-state" role="status"><span>Loading the slice…</span><button type="button" data-do="retry" hidden>Retry</button></div>
      </div>
      <div class="js-scale">
        <button type="button" data-do="previous" aria-label="Previous jaw slice">${icon('left')}</button>
        <label><span>Slice</span> <output for="jaw-level"></output>
          <input type="range" id="jaw-level" aria-label="Jaw slice number" step="1">
        </label>
        <button type="button" data-do="next" aria-label="Next jaw slice">${icon('next')}</button>
      </div>
    </div>
    <figcaption>
      <div class="js-actions">
        ${segment('overlay','Jaw outlines',[['off','MRI only'],['current','Revised'],['compare','Compare']])}
        <button type="button" class="js-zoom" data-do="whole">${icon('focus')}<span>Full slice</span></button>
      </div>
      <div class="js-lines" hidden>
        <em>Model span</em><span>Revised<b></b></span><span>Earlier<b></b></span><span>Beyond image</span>
      </div>
    </figcaption>
  </figure>
  <div class="js-copy">
    <div class="js-contrast">
      <span></span>
      ${segment('key','Axial jaw contrast',[['t1','T1'],['t2','T2']])}
    </div>
    <h3></h3>
    <p class="js-text"></p>
    <p class="js-limit"></p>
    <div class="js-links">
      <a class="js-space" href="#face?part=mandible&amp;section=bone">View this slice in 3D ${icon('arrow')}</a>
      <button type="button" data-do="copy">${icon('copy')} Copy link</button>
    </div>
    <details><summary>How the fit was checked</summary>
      <p>Each line shows where the model crosses the middle of a 5 mm slice. Slice centers are 6.5 mm apart. The images were aligned around the jaw to account for small shifts between scans.</p>
      <p>Model span measures the distance from the leftmost edge to the rightmost edge on one axial plane, rounded to a millimeter. The paired close-ups use the same scale. Choose Full slice to see their actual spacing.</p>
      <p>The earlier fit traced the main landmarks. The revision used 744 marked points and 962 more sampled from changes in image brightness. Each side was adjusted locally. The tooth seats and lower chin stayed close to the earlier model.</p>
      <p>On the 3D map, teal marks areas within about 4 mm along the surface of a mapped edge. Ivory fills the gaps. Amber falls outside all five image series. These colors show coverage.</p>
      <p>Five test runs each left out a different set of slices. For marks left out of the fit, the average distance to the nearest surface fell from 1.11 mm to 0.73 mm.</p>
      <p>Both versions use the same MRI. Agreement with selected edges cannot establish the true accuracy of the bone surface. The dental arch, small openings and surface ridges include artistic detail.</p>
    </details>
  </div>
  <div class="skull-files js-files">
    <div>
      <h3>Lower jaw files</h3>
      <p>Print the four views at 100% and check the 50 mm line with a ruler. In Blender, move the <b>Earlier fit</b> shape key from 0 to 1 to compare. The files omit teeth. AR scale is approximate.</p>
    </div>
    <div class="room-actions">
      <a class="studio-action studio-highlight" rel="ar" aria-label="View lower jaw in AR" href="./public/models/jaw.usdz#allowsContentScaling=0" hidden><img src="./public/images/box.svg" width="22" height="22" alt=""></a>
      <a class="room-file" href="./public/models/jaw-scale.pdf" target="_blank" rel="noopener" aria-label="Open the 1:1 PDF of the lower jaw in a new tab">1:1 PDF <span aria-hidden="true">↗</span></a>
      <a class="room-file" download="jaw.usdz" href="./public/models/jaw.usdz" aria-label="Download the revised jaw for Quick Look">USDZ <span aria-hidden="true">↓</span></a>
      <a class="room-file" download="jaw.glb" href="./public/models/jaw.glb" aria-label="Download both fits in a GLB for Blender">GLB <span aria-hidden="true">↓</span></a>
      <a class="room-file" href="#print?model=skull&amp;part=jaw">Print with teeth ${icon('arrow')}</a>
    </div>
  </div>`;
}

export class JawStudy {
  constructor(host) {
    this.host=host;
    host.innerHTML=markup();
    this.q=s=>host.querySelector(s);
    const ar=this.q('[rel=ar]');
    if(ar.relList?.supports?.('ar'))ar.hidden=false;
    this.region='joint';
    this.key='t1';
    this.axial='t1';
    this.slice=regions.joint.start;
    this.overlay='compare';
    this.whole=false;
    this.serial=0;
    this.range=this.q('input');
    this.canvas=this.q('canvas');
    this.ctx=this.canvas.getContext('2d');
    this.image=document.createElement('canvas');
    this.image.width=this.image.height=512;
    this.imageCtx=this.image.getContext('2d');
    this.range.addEventListener('input',()=>{
      this.slice=this.range.valueAsNumber;
      this.update();
    });
    host.addEventListener('click',event=>{
      const b=event.target.closest('button');
      if(b)this.choose(b.dataset);
    });
    this.watch=new IntersectionObserver(entries=>{
      if(this.active && entries.some(e=>e.isIntersecting))this.load();
    },{rootMargin:'150px'});
    this.resize=new ResizeObserver(()=>{
      if(this.active && this.last===this.key+this.slice)this.draw();
    });
    this.reflect();
  }

  suspend(){
    this.active=false;
    this.serial++;
    this.watch.disconnect();
    this.resize.disconnect();
  }

  resume(immediate){
    this.active=true;
    this.watch.observe(this.host);
    this.resize.observe(this.canvas);
    if(immediate)this.load();
  }

  applyLink(params){
    const region=params.get('section');
    if(!Object.hasOwn(regions,region))return;
    this.region=region;
    const r=regions[region];
    this.axial=params.get('series')==='t2'?'t2':'t1';
    this.key=r.key==='t1'?this.axial:r.key;
    const slice=Number(params.get('slice'));
    this.slice=Number.isInteger(slice)&&slice>=r.min&&slice<=r.max?slice:r.start;
    this.overlay=['current','off'].includes(params.get('lines'))?params.get('lines'):'compare';
    this.whole=params.get('whole')==='1';
    this.reflect();
  }

  async copy(){
    const p=new URLSearchParams({mode:'jaw',detail:'map',section:this.region,series:this.key,slice:this.slice});
    if(this.overlay!=='compare')p.set('lines',this.overlay);
    if(this.whole)p.set('whole',1);
    const url=new URL(location.href);
    url.search='';
    url.hash='skull?'+p;
    try {await navigator.clipboard.writeText(url.href);announce('Link to this jaw section copied');}
    catch {window.prompt('Copy this jaw section',url.href);}
  }

  choose({set,value,do:action}){
    if(action==='copy')return this.copy();
    if(action==='back'){
      const b=document.querySelector('#skull-studio [data-action=jawTrace]');
      if(b?.getClientRects().length)b.focus({preventScroll:true});
      document.getElementById('skull-studio').scrollIntoView({block:'start',behavior:reduced.matches?'auto':'smooth'});
      return;
    }
    if(set==='region'){
      this.region=value;
      const r=regions[value];
      this.key=r.key==='t1'?this.axial:r.key;
      this.slice=r.start;
    }
    if(set==='key')this.key=this.axial=value;
    if(set==='overlay')this.overlay=value;
    if(action==='whole')this.whole=!this.whole;
    const r=regions[this.region];
    if(action==='next')this.slice=Math.min(r.max,this.slice+1);
    if(action==='previous')this.slice=Math.max(r.min,this.slice-1);
    this.update();
  }

  reflect(){
    const q=this.q,r=regions[this.region];
    for(const b of this.host.querySelectorAll('[data-set]')){
      b.setAttribute('aria-pressed',this[b.dataset.set]===b.dataset.value);
    }
    q('.js-contrast .studio-switch').hidden=r.key!=='t1';
    q('.js-contrast>span').textContent=modality[this.key];
    q('h3').textContent=r.title;
    q('.js-text').textContent=r.text;
    q('.js-limit').textContent=r.limit;
    q('.js-space').href='#face?part=mandible&section=bone&focus=1&series='+this.key+'&slice='+this.slice;
    q('.js-lines').hidden=this.overlay==='off';
    q('.js-lines em').hidden=r.key!=='t1';
    q('.js-lines span:nth-of-type(2)').hidden=this.overlay!=='compare';
    q('.js-lines span:nth-of-type(3)').hidden=(this.region!=='chin'&&(this.region!=='body'||this.slice<25))||this.whole;
    q('[data-do=whole] span').textContent=this.whole?'Close-up':'Full slice';
    q('[data-do=whole]').setAttribute('aria-pressed',this.whole);
    q('[data-do=previous]').disabled=this.slice<=r.min;
    q('[data-do=next]').disabled=this.slice>=r.max;
    this.range.min=r.min;
    this.range.max=r.max;
    this.range.value=this.slice;
    q('output').textContent=String(this.slice).padStart(2,'0');
    this.range.setAttribute('aria-valuetext',modality[this.key]+' slice '+this.slice);
    this.canvas.setAttribute('aria-label',[r.title,modality[this.key],'slice '+this.slice,
      this.whole?'full slice':this.region==='chin'?'side view':this.region==='body'?'front view':'left and right at the same scale',
      this.overlay==='off'?'no outlines':this.overlay==='current'?'revised outline':'revised solid and earlier dashed outlines'].join(', '));
  }

  update(){
    this.reflect();
    this.load();
  }

  async load(){
    const id=++this.serial,key=this.key,level=this.slice;
    const box=this.q('.js-state');
    const note=box.querySelector('span');
    const retry=this.q('[data-do=retry]');
    try {
      if(this.last!==key+level){
        this.host.setAttribute('aria-busy','true');
        retry.hidden=true;
        note.textContent='Loading the slice…';
        box.hidden=false;
        const [source,model]=await Promise.all([access(key),
          geometry('jaw-model',async()=>(await import('./skull-jaw.js?v=fit-2')).jawModel())]);
        if(!this.active || id!==this.serial)return;
        const f=jawFrame(key,level-1);
        const gray=slicePixels(f,source);
        const im=this.imageCtx.createImageData(512,512);
        for(let i=0,j=0;i<gray.length;i++,j+=4){
          im.data[j]=im.data[j+1]=im.data[j+2]=gray[i];
          im.data[j+3]=255;
        }
        this.imageCtx.putImageData(im,0,0);
        this.paths={};
        this.spans={};
        for(const fit of ['current','earlier']){
          const path=new Path2D();
          const sections=meshSection(f,model.sections[fit]);
          if(!sections.length)throw new Error('Missing cross section');
          if(regions[this.region].key==='t1')this.spans[fit]=extent(f,sections);
          appendSection(path,sections);
          this.paths[fit]=path;
        }
        this.f=f;
        this.last=key+level;
      }
      const {current,earlier}=this.spans;
      const [fresh,prior]=this.host.querySelectorAll('.js-lines b');
      fresh.textContent=current?current.mm+' mm':'';
      prior.textContent=earlier?earlier.mm+' mm':'';
      this.draw();
      this.host.dataset.section=this.region;
      this.host.dataset.plane=key+'-'+level;
      box.hidden=true;
    } catch {
      if(id!==this.serial)return;
      box.hidden=retry.hidden=false;
      note.textContent='Could not open this slice.';
    } finally {
      if(id===this.serial)this.host.setAttribute('aria-busy','false');
    }
  }

  draw(){
    const {ctx:g,f,canvas}=this;
    const r=regions[this.region],W=canvas.width,H=canvas.height;
    g.fillStyle='#030914';
    g.fillRect(0,0,W,H);
    const centers=this.whole?[null]:r.centers;
    const gap=centers.length===2?7:0;
    const small=this.canvas.clientWidth<490;
    const width=(W-gap)/centers.length;
    const scale=this.whole?H/512:width*f.pixelMm[0]/r.width;
    for (let j=0;j<centers.length;j++){
      const pos=centers[j],left=j*(width+gap);
      const [cx,cy]=pos?f.canvas(pos):[256,256];
      const x=left+width/2-scale*cx,y=H/2-scale*cy;
      g.save();
      g.beginPath();g.rect(left,0,width,H);g.clip();
      if(!this.whole){
        g.fillStyle='#121f32';g.fillRect(left,0,width,H);
        g.strokeStyle='#1b2c41';g.lineWidth=2;
        for(let dx=-H;dx<width+H;dx+=16){
          g.beginPath();g.moveTo(left+dx,0);g.lineTo(left+dx+H,H);g.stroke();
        }
      }
      g.save();
      g.translate(x,y);g.scale(scale,scale);
      g.imageSmoothingEnabled=true;
      g.imageSmoothingQuality='high';
      g.drawImage(this.image,0,0);
      const line=(path,color,stroke,dash=[])=>{
        g.lineJoin='round';g.lineCap='round';
        g.setLineDash(dash.map(n=>n/scale));
        g.strokeStyle='#020916b0';g.lineWidth=(stroke+3)/scale;g.stroke(path);
        g.strokeStyle=color;g.lineWidth=stroke/scale;g.stroke(path);
      };
      if(this.overlay!=='off'){
        g.save();
        g.beginPath();g.rect(0,0,512,512);g.clip();
        if(this.overlay==='compare')line(this.paths.earlier,'#ffabc9',4,[9,11]);
        line(this.paths.current,'#70f5d6',this.whole?3.5:4);
        g.restore();
        if(this.whole && this.spans.current){
          const {left:a,right:b,bottom}=this.spans.current;
          // Keep the bracket below the anatomy, with leaders to both ends.
          const q=bottom+47;
          g.beginPath();
          for(const p of [a,b]){
            g.moveTo(p.x,p.y+3);g.lineTo(p.x,q+6);
          }
          g.moveTo(a.x,q);g.lineTo(b.x,q);
          g.setLineDash([]);g.lineWidth=3.2;g.strokeStyle='#010811dd';g.stroke();
          g.lineWidth=1.45;g.strokeStyle='#c3fff6';g.stroke();
        }
        if(!this.whole && y+512*scale<H){
          g.save();
          g.beginPath();g.rect(0,512,512,256);g.clip();
          line(this.paths.current,'#ffb062',4,[12,10]);
          g.restore();
        }
      }
      g.restore();
      g.textBaseline='middle';
      const side=small?68:52;
      g.font='600 '+(small?40:30)+'px system-ui,sans-serif';
      const tag=centers.length===2?(j?'R':'L'):f.labels.left;
      const badge=(location,label)=>{
        g.fillStyle='#061124dd';
        g.fillRect(location,18,side,side-4);
        g.textAlign='center';
        g.fillStyle='#d6edff';g.fillText(label,location+side/2,16+side/2);
      };
      badge(left+18,tag);
      if(centers.length===1)badge(W-side-18,f.labels.right);
      g.restore();
    }
    const mm=this.whole?50:r.centers.length===1?20:10;
    const length=scale*mm/f.pixelMm[0];
    g.save();
    g.fillStyle='#030a17c9';
    const size=small?39:27,mid=H-18-size;
    g.textAlign='left';g.textBaseline='middle';g.font='500 '+size+'px system-ui,sans-serif';
    const scaleText=mm+' mm';
    const rulerWidth=length+47+g.measureText(scaleText).width;
    if(this.region==='chin'&&!this.whole)g.translate(W-36-rulerWidth,0);
    g.fillRect(18,mid-size,rulerWidth,2*size);
    g.fillStyle='#edfbff';
    g.fillText(scaleText,length+50,mid);
    g.strokeStyle='#edfbff';g.lineWidth=small?4:3;
    g.beginPath();g.moveTo(32,mid-6);g.lineTo(32,mid+4);g.lineTo(32+length,mid+4);g.lineTo(32+length,mid-6);g.stroke();
    g.restore();
  }
}
