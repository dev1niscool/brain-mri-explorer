import {icon} from './studio-kit.js?v=2';
import {structures,modes,sceneRoutes} from './atlas-regions.js?v=3';

const tools=[
  ['contrast','Compare MRI contrasts','Swipe T1, T2, FLAIR or MERGE','swap'],
  ['slices','Slice Studio','Original scans and linked planes','scan'],
  ['volume','Volume Studio','Ray casting, cutaway and vessel detail','globe'],
  ['face','Face','Peel from a 3D portrait to the brain','eye','skin muscles anatomy portrait'],
  ['face?window=bone','Window through the face','Drag across the portrait to see the skull below','eye','layer muscle lens peel bone'],
  ['face?layer=motion','Facial muscles','Lift the skin to reveal expression muscles','focus','orbicularis smile nose zygomaticus'],
  ['face?layer=eyes','Inside the eyes','Inspect lenses, optic nerves and gaze muscles','eye','orbit rectus oblique nerve'],
  ['face?part=globe&section=skin&series=t2&slice=12','MRI through the portrait','Rotate a scan in the same space as the face and eyes','scan','face cross section plane cutaway muscle eyes'],
  ['face?layer=teeth','Jaw and teeth','Explore the modeled dental arches','cube','dentition jaw teeth mandible maxilla'],
  ['face?part=masseter','Masseter','See the chewing muscle in the model and on MRI','scan','mastication'],
  ['print?model=skull','Skull kit','Removable crown, miniature brain, jaw and stands','down','gallery open y nameplate pins'],
  ['skull','Skull','Rotate the estimated bone surface','globe','cranium orbits skull base'],
  ['skull?mode=jaw&detail=map','Jaw on MRI','See the traced edges and the estimated chin','scan','jaw coverage scan mandible chin angle ramus joint condyle map fit compare'],
  ['skull?mode=jaw&detail=map&section=joint','Jaw in section','Compare the joint surfaces and see the model span','scan','mandible left right joint earlier comparison fit measure widths'],
  ['skull?mode=jaw&detail=map&section=chin','Where the chin ends','See where the MRI cuts off the jaw','scan','sagittal edge estimate chin tip projection mandible'],
  ['skull?mode=jaw&detail=lower','Lower jaw','Compare both versions of the mandible at the same scale','cube','jaw mandible chin angle earlier revised compare estimate'],
  ['skull?mode=jaw&hinge=9&color=1','Open the jaw','Move the jaw and see the four tooth groups','play','jaw hinge tooth dental canine premolar molar incisor'],
  ['skull?mode=reveal','Reveal the brain','Cut through the skull to see the pink surface','brain','skull vault'],
  ['skull?mode=reveal&view=window','Window through the skull','Move a circular opening over the brain','eye'],
  ['skull?mode=reveal&view=glass','Glass skull','Fade the skull over the Five Scans brain','eye','opacity translucent'],
  ['skull?profile=back','Across the crown','Mirror three cross-sections through the upper skull','scan','left right width asymmetry contour'],
  ['skull?profile=back&image=1','Crown on MRI','Match the outer contour to three coronal FLAIR slices','scan','skull scan shape'],
  ['skull?focus=brow','Skull landmarks','Brow ridge, cheek arch, vault and skull base','pin','zygomatic arch foramen magnum occiput orbit'],
  ['skull?focus=opening','Foramen magnum','Find the large opening under the skull','pin','skull base hole passage spinal cord brainstem'],
  ['skull?focus=ear','Ear canal','See the opening behind the cheek arch','pin','skull temple temporal bone ear hole'],
  ['skull?mode=mri','Skull on MRI','Compare bone outlines with T1 and T2 slices','scan'],
  ['print','Print lab','Five Scans STL files and fitted stands','cube'],
  ['print?model=strata','Add a nameplate','Strata · customize the raised text on a stand','cube'],
  ['print?model=halo','Display stands','Halo, Trestle, Strata and Pixel bases','cube'],
  ['print?model=medial','Print the inner folds','Left and right hemisphere STLs','down'],
  ['print?model=flat','Flat halves','Split the original Five Scans print in two','down'],
  ['print?model=light','Light print','Turn an MRI slice into a backlit lithophane and slotted stand','star'],
  ['split?view=relief','Ridges and grooves','Surface relief · gyri and sulci on both hemispheres','brain'],
  ['split?view=mri','Sagittal MRI','Cut through both sides at acquired T1 slices','scan'],
  ['ripple?path=crown','Distance over the crown','Measure a path along the mesh and a straight line in mm','pin'],
  ['statistics','Statistics','Model dimensions and shape','focus'],
  ['ai-interpretation','AI interpretation','Image annotations and model comparisons','star'],
  ['research-atlas','Regional measurements','T1 and T2 volumes and label overlap','brain'],
  ['brain-shape','From above','Compare the two sides of the brain','eye'],
  ['research-diffusion','Diffusion','Apparent diffusion coefficient estimates','scan'],
  ['brain-volume-comparison','Volume distribution','The tissue estimates against a reference sample','sound'],
  ['research-evidence','Research limits','How much can a scan tell us?','book'],
  ['room','Life-size in AR','Open the model on iPhone or download it','cube','Augmented reality Quick Look USDZ GLB phone table'],
  ['workshop','Brain2Print workshop','Original interactive viewer','cube'],
  ['legacy-cut','Original MRI cutaway','Brain2Print inside its source scan','scan'],
  ['model-files','Saved surface files','Full and compact STL downloads','down'],
  ['files-credits','Sources and credits','Licenses and protected NIfTI downloads','book'],
  ['atlas-notes','Atlas methods','What each of the 3D views shows','help']
];
const atlas=modes.map(([mode,label,more],i)=>[sceneRoutes[i],label,more,['globe','swap','brain','scan','pin','sound','focus'][i]]);
const synonyms={
  hippocampus:'memory spatial navigation memories hippocampi',
  brainstem:'brain stem pons midbrain medulla spinal cord',
  caudate:'movement basal ganglia learning actions',
  putamen:'movement motor basal ganglia',
  'cerebellar-cortex':'coordination movement motor cerebellum',
  'cerebellar-white-matter':'cerebellum arbor vitae',
  cortex:'gray grey matter folded surface cerebral cortex',
  'white-matter':'fibers connections fibre nerve axons',
  'lateral-ventricles':'CSF fluid ventricles',
  thalamus:'relay sensory signals thalami',
  amygdala:'memory emotions emotion',
  accumbens:'reward motivation learning'
};
const regions=structures.map(r=>['region-'+r.slug,r.name,'Anatomy · See in 3D and on MRI',r.color,r.description,synonyms[r.slug]||'']);
const all=[...atlas,...tools.slice(0,6),...regions,...tools.slice(6)];

export function enableSearch(){
  const dialog=document.createElement('dialog');
  dialog.className='find-dialog';
  dialog.setAttribute('aria-label','Find a region or a tool');
  dialog.innerHTML=`<form method="dialog">
    ${icon('search')}<input type="search" placeholder="Find a structure, image or tool…" aria-label="Search the MRI atlas" autocomplete="off" autocorrect="off" autofocus>
    <button type="button" aria-label="Close search">${icon('close')}</button></form>
    <div class="find-total" role="status"></div><div class="find-list"></div>`;
  document.body.append(dialog);
  const search=dialog.querySelector('input'),list=dialog.querySelector('.find-list');
  let scope,items,selected;
  function highlight(index){
    selected=index;
    items.forEach((node,i)=>node.classList.toggle('matched',i===index));
    if(items[index])items[index].scrollIntoView({block:'nearest'});
  }
  function filter(){
    const query=search.value.toLowerCase().trim().split(/\s+/);
    const source=scope==='anatomy'&&!search.value?regions:all;
    const results=source.filter(item=>query.every(word=>item.filter((_,i)=>i!==3).join(' ').toLowerCase().includes(word)));
    if(search.value.trim()){
      const score=item=>query.reduce((total,word)=>total+(item[1].toLowerCase().startsWith(word)?3:item[1].toLowerCase().includes(word)?1:0),0);
      results.sort((a,b)=>score(b)-score(a));
    }
    dialog.querySelector('.find-total').textContent=search.value?results.length+' results':scope==='anatomy'?'17 structures':'Explore the atlas';
    list.innerHTML=results.map(([route,label,note,glyph])=>{
      const mark=glyph.startsWith('#')?`<i style="--chip:${glyph}"></i>`:icon(glyph);
      return `<a href="#${route}">${mark}<span>${label}<small>${note}</small></span>${icon('right')}</a>`;
    }).join('')||'<p>No matching views. Try “cortex”, “T2” or “sound”.</p>';
    items=[...list.querySelectorAll('a')];
    list.scrollTop=0;highlight(0);
  }
  function show(start='all'){
    if(document.querySelector('dialog[open]')||document.documentElement.hasAttribute('data-press'))return;
    scope=start;search.value='';
    dialog.showModal();filter();search.focus({preventScroll:true});
  }
  search.addEventListener('input',filter);
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();items[selected]?.click()};
  dialog.querySelector('button').onclick=()=>dialog.close();
  list.addEventListener('click',e=>{if(e.target.closest('a'))dialog.close()});
  dialog.addEventListener('click',e=>{
    const b=dialog.getBoundingClientRect();
    if(e.target===dialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))dialog.close();
  });
  dialog.addEventListener('keydown',e=>{
    if(!items.length)return;
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();
      const index=items.includes(e.target)?items.indexOf(e.target):selected;
      highlight((index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length);
      if(e.target!==search)items[selected].focus({preventScroll:true});
    }
  });
  document.querySelectorAll('[data-search]').forEach(button=>button.onclick=()=>show(button.dataset.search));
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.target.closest('input,select,textarea,[contenteditable=true]')||document.querySelector('dialog[open]'))return;
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey||e.key==='k'&&(e.ctrlKey||e.metaKey)){
      e.preventDefault();show();
    }
  });
}
