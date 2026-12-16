import {icon} from './studio-kit.js?v=2';
import {layers} from './face-model.js?v=fit-2';

export const extra={
  skull:['Cranium','The vault surrounds the brain and forms the upper walls of the eye sockets.','MRI-guided','A fitted bone template follows broad MRI boundaries. Fine channels can disappear or be filled in.'],
  brain:['Brain surface','The two hemispheres meet at a deep midline cleft above the cerebellum.','MRI-guided','This outer surface comes from the Five Scans reconstruction.']
};
const categories=[
  ['expression','Expression'],['chewing','Chewing'],['orbit','Eyes'],['cartilage','Nose and ears'],
  ['core','Neck and mouth'],['support','Spine and ligament'],['jaw','Jaw'],['dental','Teeth'],
  ['skull','Skull'],['brain','Brain']
];
const thumb=(id)=>`<img src="./public/data/face/${id}.webp?v=fit-2" width="40" height="46" alt="" draggable="false">`;
const button=(action,title,key,more='')=>`<button type="button" data-f="${action}" title="${title}" aria-label="${title}" ${more}>${icon(key)}</button>`;
export function build(root){
  const stage=root.querySelector('.face-stage');
  root.querySelector('.face-title').insertAdjacentHTML('beforeend',`
    <button class="face-find" type="button" data-f="find" disabled aria-haspopup="dialog">${icon('search')} Find anatomy</button>`);
  root.insertAdjacentHTML('beforeend',`
    <section class="face-depth" aria-label="Anatomical layers">
      <div class="face-rack">${layers.slice(0,5).map(([id,label],n)=>`
        <button type="button" data-layer="${n}" disabled aria-pressed="false">
          <span class="face-sample">${thumb(id)}</span><span>${label}</span><i aria-hidden="true"></i>
        </button>`).join('')}
      </div>
      <div class="face-slider">
        <button type="button" data-f="play" aria-pressed="false" disabled>${icon('play')}<span>Peel layers</span></button>
        <label>Depth<input type="range" min="0" max="4" step=".01" value="0" disabled aria-label="Peel from skin to brain"></label>
      </div>
    </section>
    <aside class="face-guide" aria-label="Anatomy details">
      <div class="face-note" aria-live="polite" aria-atomic="true"></div>
      <div class="face-closeups" hidden>
        ${layers.slice(5).map(([id,label],i)=>`<button type="button" aria-pressed="false" data-layer="${i+5}" disabled><span>${thumb(id)}</span>${label}${icon('arrow')}</button>`).join('')}
      </div>
    </aside>
    <div class="face-tools" hidden>
      <div role="group" aria-label="Camera views" class="face-angles">
        ${[['Front',0],['¾ view',38],['Side',90],['Back',180]].map(([label,yaw])=>`<button type="button" data-yaw="${yaw}">${label}</button>`).join('')}
      </div>
      <div role="group" aria-label="3D controls" class="face-camera">
        ${button('out','Zoom out','minus')}${button('in','Zoom in','plus')}
        ${button('reset','Reset view','reset')}${button('link','Copy this view link','copy')}
        ${button('expand','Expand viewer','expand','aria-pressed="false"')}
      </div>
    </div>
    <dialog class="face-directory" aria-label="Find anatomy">
      <div class="face-dialog-head"><h2>Find anatomy</h2>${button('close','Close anatomy index','close')}</div>
      <label class="face-query">${icon('search')}<input type="search" placeholder="Search a muscle, tooth or structure" aria-label="Search anatomy" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <div class="face-results"></div>
    </dialog>`);
  stage.insertAdjacentHTML('beforeend',`
    <div class="face-seam" hidden aria-label="Slide between adjacent layers" role="slider" aria-orientation="horizontal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" tabindex="0">
      <i aria-hidden="true">${icon('swap')}</i>
    </div>
    <div class="face-edge" hidden aria-hidden="true"><span></span><span></span></div>
    <span class="face-hint" hidden></span>`);
}

export function fillIndex(studio){
  const {root,head,glossary}=studio;
  const dialog=root.querySelector('.face-directory');
  const field=dialog.querySelector('input');
  const list=dialog.querySelector('.face-results');
  const entries=Object.entries(glossary).map(([id,[title,job,source]])=>{
    const type=head.group(id)[0].userData.type;
    return {id,title,job,source,type};
  });
  const render=()=>{
    const terms=field.value.trim().toLowerCase().split(/\s+/);
    let total=0;
    list.replaceChildren();
    for(const [type,section] of categories){
      const found=entries.filter(a=>a.type===type && terms.every(query=>
        (a.id+' '+section+' '+a.title+' '+a.job+' '+a.source).toLowerCase().includes(query)));
      if(!found.length)continue;
      const h=document.createElement('h3');
      h.textContent=section;
      list.append(h);
      for(const {id,title,source} of found){
        const b=document.createElement('button');
        b.type='button';
        b.dataset.select=id;
        b.innerHTML=`<span>${title}</span><small>${source}</small>${icon('next')}`;
        list.append(b); total++;
      }
    }
    if(!total)list.textContent='No matching structures. Try “eye”, “chewing” or “jaw”.';
    list.scrollTop=0;
  };
  field.addEventListener('input',render);
  field.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();list.querySelector('button')?.click()}
  });
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const box=dialog.getBoundingClientRect();
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dialog.close();
  });
  dialog.addEventListener('close',()=>{field.value=''; render()});
  render();
}

const curated=[
  ['orbicularis_oculi','zygomaticus_major','frontalis'],
  ['orbicularis_oris','nasalis_alar','zygomaticus_major'],
  ['masseter','temporalis','sternocleidomastoid'],
  ['mandible','maxilla','tooth_13'],
  [],
  ['lens','lateral_rectus','optic_nerve'],
  ['tooth_21','tooth_46','mandible']
];
const shortTitle={tooth_13:'Upper canine',tooth_21:'Central incisor',tooth_46:'First molar',sternocleidomastoid:'Sternocleidomastoid'};
const actions=(key,title,symbol,active)=>`<button type="button" data-f="${key}"${active==null?'':' aria-pressed="'+active+'"'}>${icon(symbol)}${title}</button>`;
export function details(view,layer){
  const {selection:id,glossary,side,head,solo,posture,ready}=view;
  const [,,title,caption]=layers[layer];
  if(!ready)return `<h2>${title}</h2><p>${caption}</p>`;
  if(id){
    const [name,job,source,method,compare]=glossary[id];
    const sidekeys=head.group(id).length===2?['left','both','right']:[];
    return `<div class="face-id"><span class="face-source">${source}</span>${button('clear','Clear selection','close')}</div>
      <h2>${name}</h2><p>${job}</p>
      ${sidekeys.length?`<div class="face-sides" role="group" aria-label="Anatomical side">${sidekeys.map(k=>`<button type="button" data-side="${k}" aria-pressed="${side===k}">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}</div>`:''}
      <p class="face-how">${method}${layer===5&&posture?' The eyes are shown at the estimated scan angle.':''}</p>
      <div class="face-actions">
        ${actions('isolate',solo?'Show context':'Isolate','focus',solo)}
        ${actions('locate','Locate on MRI','scan')}
      </div>
      ${compare?`<a class="face-sub" href="${compare}">${id==='mandible'?'See the jaw MRI map':'Compare T1 and T2'} ${icon('arrow')}</a>`:''}`;
  }
  const special=[
    actions('blink','Blink','eye'),
    actions('half','Compare layers','swap'),
    actions('half','Compare layers','swap'),
    '<a href="#skull?mode=jaw">'+icon('play')+'Move jaw</a><a href="#print?model=skull">'+icon('cube')+'Print kit</a>',
    '<a href="#brain2print">'+icon('brain')+'Open 3D atlas</a>',
    actions('posture',posture?'Face forward':'Scan position','eye',posture),
    actions('arch',view.crowns?'Show jaw':'Crowns only','focus',view.crowns)
  ][layer];
  const picks=curated[layer].map(k=>`<button type="button" data-select="${k}">${shortTitle[k]||glossary[k][0].split(' (')[0]}${icon('next')}</button>`).join('');
  if(view.windowTool?.target){
    return `<div class="face-id"><span class="face-source">Inside the window</span></div>
      <h2>${title}</h2><p>${caption}</p>
      <div class="face-actions">${actions('whole','View full layer','expand')}${actions('window','Close','close')}</div>
      <p class="face-how">Move the circle over the portrait. Choose a layer to change what appears inside. Use the slider to resize the circle.</p>
      ${picks?`<div class="face-picks"><span>Highlight a structure</span>${picks}</div>`:''}`;
  }
  return `<div class="face-id"><span class="face-source">${layer<5?'Layer 0'+(layer+1)+' / 05':'Close-up'}</span></div>
    <h2>${title}</h2><p>${caption}</p>
    <div class="face-actions">${special}
    ${layer===0?actions('half','Half peel','swap'):layer>4?actions('return','Whole head','reset'):''}
    </div>
    ${picks?`<div class="face-picks"><span>Highlight a structure</span>${picks}</div>`:''}
    ${layer===4?'<p class="face-how">Drag the depth slider back toward Skull to see how the brain sits inside the vault.</p>':''}`;
}
