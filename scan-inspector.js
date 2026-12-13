import {gzipBytes,readSource} from './volume-data.js?v=atlas-1';
import {regionFromId} from './atlas-regions.js?v=2';
import {icon} from './studio-kit.js?v=2';

// Only a complete, single regional label has a one-to-one atlas counterpart.
// In particular, extra-ventricular CSF and composite totals have no 3D link.
export function regionLink(record) {
  if(!record)return '';
  const region=regionFromId(record.ids[0]);
  if(!region || region.ids.length!==record.ids.length ||
     !region.ids.every(id=>record.ids.includes(id)))return '';
  return `<a class="review-region-link" href="#region-${region.slug}" aria-label="View ${region.name} in 3D">${icon('cube')} <span><span class="link-verb">View in </span>3D</span> ${icon('right')}</a>`;
}

const pixels=512*512;
const asset=file=>'./public/data/'+file;
const scans=new Map();
function cached(key,load) {
  if(!scans.has(key))scans.set(key,load().catch(error=>{scans.delete(key);throw error}));
  return scans.get(key);
}

async function loadScan(mode) {
  const source=mode==='print'?'t1':mode;
  const count=mode==='sag'?26:29;
  const [scan,mask]=await Promise.all([
    cached(source,async()=>{
      const index=await cached('index',async()=>{
        const response=await fetch(asset('linked-series.json'));
        if(!response.ok)throw new Error('Missing image index');
        return response.json();
      });
      const image=await readSource(asset,index,source);
      if(image.dims.join(',')!==(mode==='sag'?'26,512,512':'512,512,29'))throw new Error('Image dimensions changed');
      return image;
    }),
    cached(mode+'-labels',()=>gzipBytes(asset,'research/'+mode+'.bin.gz',count*pixels))
  ]);
  return {scan,mask,count};
}

// Precompute slice coverage from the same discrete mask that will appear on the canvas.
function coverage(mask,lookup,count) {
  const totals=new Uint32Array(count);
  for(let z=0;z<count;z++) {
    let n=0;
    for(let i=z*pixels,end=i+pixels;i<end;i++)if(lookup[mask[i]])n++;
    totals[z]=n;
  }
  return totals;
}

// Per-pixel agreement, on exactly the same original axial T1 grid.
async function compareMasks(items) {
  const [synth,print]=await Promise.all([loadScan('t1'),loadScan('print')]);
  const a=new Uint8Array(256), b=new Uint8Array(256);
  items.forEach(item=>{
    item.ids.forEach(id=>a[id]=1);
    b[item.b2pId]=2;
  });
  const mask=new Uint8Array(synth.mask.length);
  const differences=new Uint32Array(synth.count);
  for(let i=0;i<mask.length;i++) {
    const value=a[synth.mask[i]]|b[print.mask[i]];
    mask[i]=value;
    if(value===1||value===2)differences[Math.floor(i/pixels)]++;
  }
  return {...synth,mask,largest:differences.indexOf(Math.max(...differences))};
}

function draw(ctx,source,mode,lookup,z,style) {
  const {scan:{data,window:[low,high]},mask}=source;
  const image=ctx.createImageData(512,512), rgba=image.data;
  const base=z*pixels, sag=mode==='sag';
  for(let row=0;row<512;row++) {
    // Native NIfTI data are X-fastest. native_masks.py exports in screen order.
    let k=sag?z+26*(511+512*(511-row)):base+512*(511-row);
    for(let x=0;x<512;x++,k+=sag?-26:1) {
      const i=row*512+x, m=base+i, p=i*4;
      const v=Math.min(255,Math.max(0,(data[k]-low)*255/(high-low)));
      const label=lookup[mask[m]];
      let alpha=0;
      if(label && style!=='off') {
        const edge=x===0||x===511||row===0||row===511||
          lookup[mask[m-1]]!==label||lookup[mask[m+1]]!==label||
          lookup[mask[m-512]]!==label||lookup[mask[m+512]]!==label;
        alpha=edge ? .94 : style==='fill' ? .46 : 0;
      }
      rgba[p]=v*(1-alpha)+(label===3?151:label===2?255:71)*alpha;
      rgba[p+1]=v*(1-alpha)+(label===3?183:label===2?141:243)*alpha;
      rgba[p+2]=v*(1-alpha)+(label===3?255:label===2?184:213)*alpha;
      rgba[p+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
}

let inspector;
export function setupInspector(regions) {
  if(inspector)return inspector;
  const groups=new Map(regions.map(r=>[r.label,[r]]));
  groups.set('Brain tissue',regions.filter(r=>![4,5,14,15,24].includes(r.ids[0])));
  groups.set('Cerebellum',regions.filter(r=>[7,8].includes(r.ids[0])));
  groups.set('Lateral ventricles, including inferior horns',regions.filter(r=>[4,5].includes(r.ids[0])));
  groups.set('Intracranial contents, including fluid',regions);
  const modal=document.createElement('dialog');
  modal.id='scan-inspector';
  modal.setAttribute('aria-labelledby','inspect-title');
  modal.innerHTML=`<header>
      <h2 id="inspect-title"></h2>
      <div class="inspect-atlas"></div>
      <button type="button" data-close aria-label="Close scan viewer" autofocus>${icon('close')}</button>
    </header>
    <div class="inspect-layout">
      <div class="inspect-image">
        <canvas width="512" height="512" role="img"></canvas>
        <span class="inspect-left"></span><span class="inspect-right"></span>
        <div data-loading role="status"></div>
      </div>
      <div class="inspect-tools">
        <div class="inspect-modes" role="group" aria-label="Image and segmentation">
          <button type="button" data-mode="t1">Axial T1</button>
          <button type="button" data-mode="t2">Axial T2</button>
          <button type="button" data-mode="sag">Sagittal T1</button>
          <button type="button" data-mode="print">Brain2Print · T1</button>
          <button type="button" data-mode="compare">Compare both models on T1</button>
        </div>
        <div class="inspect-position"><label for="inspect-slice">Slice <output></output></label>
          <button type="button" data-center>Find region</button></div>
        <div class="inspect-scroll">
          <button type="button" data-prev aria-label="Previous slice">−</button>
          <input id="inspect-slice" type="range" min="1" step="1">
          <button type="button" data-next aria-label="Next slice">+</button>
        </div>
        <div class="inspect-styles" role="group" aria-label="Highlight style">
          <button type="button" data-style="fill">Highlight</button>
          <button type="button" data-style="edge">Outline</button>
          <button type="button" data-style="off">MRI only</button>
        </div>
        <p data-key role="status"></p>
        <p data-method></p>
        <p data-help></p>
      </div>
    </div>`;
  document.body.append(modal);
  const q=s=>modal.querySelector(s);
  const canvas=q('canvas'), ctx=canvas.getContext('2d',{alpha:false});
  const slider=q('input'), modes=[...modal.querySelectorAll('[data-mode]')], styles=[...modal.querySelectorAll('[data-style]')];
  let current,mode,source,lookup,totals,best,slice,style,revision=0;
  function update() {
    if(!source)return;
    const side=mode==='sag';
    slider.value=slice+1;
    q('output').textContent=(slice+1)+' / '+source.count;
    q('[data-prev]').disabled=slice===0;
    q('[data-next]').disabled=slice===source.count-1;
    styles.forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.style===style));
    const label=style==='off'?'Highlight hidden':!totals[slice]?'No label on this slice':
      mode==='compare'?'<b>SynthSeg only</b> · <b>Print only</b> · <b>Both</b>':lookup.includes(2)?
      '<b>Left</b> &nbsp; <b>Right</b>':'<b>Selected region</b>';
    q('[data-key]').innerHTML=label+(mode==='compare'?'':side?' · Front to the left':' · Front at the top');
    canvas.setAttribute('aria-label',q('#inspect-title').textContent+', '+q('[data-mode="'+mode+'"]').textContent+', slice '+(slice+1)+'. '+q('[data-key]').textContent);
    draw(ctx,source,mode,lookup,slice,style);
  }
  function step(delta) {
    if(source){slice=Math.min(source.count-1,Math.max(0,slice+delta));update()}
  }
  async function show(next,keep=false) {
    const token=++revision;
    const previous=keep && source && mode!=='sag' && next!=='sag'?slice:null;
    mode=next;
    source=null;
    const side=mode==='sag', print=mode==='print', compare=mode==='compare';
    const items=groups.get(current);
    modes.forEach(btn=>{
      btn.hidden=['print','compare'].includes(btn.dataset.mode) && items.some(r=>!r.b2pId);
      btn.setAttribute('aria-pressed',btn.dataset.mode===mode);
    });
    canvas.hidden=true;
    q('[data-loading]').hidden=false;
    q('[data-loading]').textContent='Loading full slice…';
    q('[data-key]').textContent='';
    q('output').textContent='…';
    q('.inspect-left').textContent=side?'A':'L';
    q('.inspect-right').textContent=side?'P':'R';
    const controls=[slider,...styles,q('[data-prev]'),q('[data-next]'),q('[data-center]')];
    controls.forEach(el=>el.disabled=true);
    q('[data-center]').textContent=compare?'Largest difference':'Find region';
    const volume=items.reduce((v,r)=>v+(print?r.b2p:r[compare?'t1':mode].total),0);
    q('[data-method]').textContent=(print?'Brain2Print':'SynthSeg estimate')+' · '+volume.toLocaleString('en-US',{maximumFractionDigits:2})+' mL across the full series.';
    q('[data-help]').textContent=side?
      'This is a separate T1 side scan with its own labels. Use the axial views to inspect the images behind the regional table.':
      print?'The print model uses different boundaries and misses some upper cortex. Switch to Axial T1 to compare the same slice.':
      'Labels come from a new analysis of the display images. They can differ from the original volume estimates. Check neighboring slices for misplaced edges.';
    try {
      if(compare) {
        const second=items.reduce((sum,r)=>sum+r.b2p,0);
        q('[data-method]').textContent='SynthSeg '+volume.toFixed(2)+' mL · Brain2Print '+second.toFixed(2)+' mL';
        q('[data-help]').textContent='Both models label the same axial T1 scan. Largest difference jumps to the slice with the most disputed pixels. Agreement alone cannot confirm the correct boundary.';
      }
      const loaded=compare?await compareMasks(items):await loadScan(next);
      if(!modal.open||token!==revision)return;
      lookup=new Uint8Array(256);
      if(compare)lookup.set([0,1,2,3]);
      else for(const item of items) {
        if(print)lookup[item.b2pId]=1;
        else item.ids.forEach((id,i)=>lookup[id]=!side && items.every(r=>r.ids.length===2)?i+1:1);
      }
      totals=coverage(loaded.mask,lookup,loaded.count);
      best=totals.indexOf(Math.max(...totals));
      if(!totals[best])throw new Error('No labeled voxels');
      slice=previous??best;
      source=loaded;
      slider.max=source.count;
      controls.forEach(el=>el.disabled=false);
      update();
      canvas.hidden=false;
      q('[data-loading]').hidden=true;
    } catch(error) {
      if(token!==revision)return;
      console.error('Could not display the full MRI slice',error);
      q('[data-loading]').textContent='Could not load the image. Select a view to retry.';
    }
  }
  function open(name,preferred) {
    if(!groups.has(name))return;
    current=name;
    q('#inspect-title').textContent=current;
    const items=groups.get(name);
    q('.inspect-atlas').innerHTML=items.length===1?regionLink(items[0]):'';
    style='fill';
    modal.showModal();
    modal.scrollTop=0;
    const fromSide=['Brainstem','Cerebellum','Third ventricle','Fourth ventricle'].includes(name);
    show(preferred||(fromSide?'sag':'t1'));
  }
  q('[data-close]').onclick=()=>modal.close();
  modal.addEventListener('click',e=>{
    // The app routes atlas links with pushState, which skips hashchange.
    // Opening a link in another tab leaves this inspection in place.
    if(e.target.closest('.review-region-link') && e.button===0 && !e.defaultPrevented &&
      !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey)modal.close();
    if(e.target!==modal)return;
    const r=modal.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
  });
  modal.addEventListener('close',()=>{if(!modal.open){revision++;source=null;scans.clear()}});
  window.addEventListener('hashchange',()=>{if(modal.open)modal.close()});
  slider.oninput=()=>{slice=Number(slider.value)-1;update()};
  q('[data-next]').onclick=()=>step(1);
  q('[data-prev]').onclick=()=>step(-1);
  q('[data-center]').onclick=()=>{slice=source.largest??best;update()};
  styles.forEach(btn=>btn.onclick=()=>{style=btn.dataset.style;update()});
  modes.forEach(btn=>btn.onclick=()=>show(btn.dataset.mode,true));
  modal.addEventListener('keydown',e=>{
    if(e.target===slider)return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
  });
  document.querySelector('#view-ai-interpretation').addEventListener('click',e=>{
    const button=e.target.closest('[data-inspect]');
    if(button)open(button.dataset.inspect,button.dataset.preferred);
  });
  inspector=open;
  return inspector;
}
