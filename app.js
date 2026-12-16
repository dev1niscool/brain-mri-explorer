import {sceneFromHash} from './atlas-regions.js?v=3';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const ASSET_VERSION = 'mri-display-2';
const VIEW_IDS = ['brain2print','slices','volume','skull','face','print','statistics','ai-interpretation'];
const aiSections = new Map([
  ...['atlas','ranks','shape','diffusion','evidence'].map(page=>['research-'+page,'#research-heading']),
  ['tissue-estimates', '#ai-measure-heading'],
  ['review-methods', '#ai-methods-heading'],
  ['brain-shape', '#shape-heading'],
  ['brain-volume-comparison', '#brain-volume-heading'],
  ['skull-measurements', '#skull-measurements'],
]);
const resolveView = view => VIEW_IDS.includes(view) ? view : 'brain2print';
let activeView='brain2print', manifest, manifestError;
let atlas, atlasPromise, skull, skullPromise, face, facePromise;
const folds=new Set(['atlas-notes','workshop','legacy-cut','model-files','files-credits']);
const fragmentKey=()=>location.hash.slice(1).split('?')[0];
const sectionRoute=()=>folds.has(fragmentKey())||fragmentKey()==='room';
let sliceStudio, sliceStudioPromise, printStudio, printStudioPromise, statistics, statisticsPromise, volumeStudio, volumeStudioPromise;
let imageReviewPromise, brainVolumePromise, outlinePromise, researchPromise;
let brain2printStarted=false, brain2printExtras, brain2printExtrasPromise;

function revealActiveTab() {
  const nav=$('.tabs'),tab=$('.tab.active');
  if(tab&&nav.scrollWidth>nav.clientWidth)nav.scrollLeft+=tab.getBoundingClientRect().left-nav.getBoundingClientRect().left-(nav.clientWidth-tab.offsetWidth)/2;
}
window.addEventListener('resize',revealActiveTab);
new ResizeObserver(revealActiveTab).observe($('.tabs'));

async function navigate(view) {
  view=resolveView(view);activeView=view;
  $$('.tab').forEach(link=>{
    const selected=link.dataset.view===view;
    link.classList.toggle('active',selected);
    if (selected) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  $$('.view').forEach(section=>{
    section.hidden=section.id!==`view-${view}`;
    section.classList.toggle('active',!section.hidden);
  });
  revealActiveTab();

  atlas?.activate(view==='brain2print',sectionRoute()?(atlas?.route||'brain2print'):location.hash.slice(1));
  if(view==='brain2print'&&!atlasPromise) {
    const root=$('#atlas');
    atlasPromise=import('./atlas.js?v=3').then(({Atlas,fallback})=>{
      try {
        atlas=new Atlas(root);
        atlas.activate(activeView==='brain2print',location.hash.slice(1));
      }catch(error){
        console.error('3D unavailable',error);
        fallback(root);
      }
    }).catch(error=>{
      console.error('The atlas could not be opened',error);
      root.setAttribute('aria-busy','false');
      root.querySelector('.atlas-notice span').textContent='The 3D atlas is unavailable. Reload to try again or open Slice Studio.';
      document.documentElement.dataset.frame='fallback';
    });
  }

  skull?.activate(view==='skull',location.hash);
  if(view==='skull'&&!skullPromise) {
    const root=$('#skull-studio');
    skullPromise=import('./skull.js?v=jaw-1').then(({SkullStudio})=>{
      skull=new SkullStudio(root);
      skull.activate(activeView==='skull',location.hash);
    }).catch(()=>{
      root.setAttribute('aria-busy','false');
      root.querySelector('.skull-notice span').textContent='The skull viewer could not start. Reload to try again.';
      document.getElementById('skull-profile').dataset.unavailable='true';
      skullPromise=null;
    });
  }

  face?.activate(view==='face',location.hash);
  if(view==='face'&&!facePromise) {
    const root=$('#face-studio');
    facePromise=import('./face.js?v=1').then(({FaceStudio})=>{
      face=new FaceStudio(root);
      face.activate(activeView==='face',location.hash);
    }).catch(error=>{
      console.error('Face viewer unavailable',error);
      root.setAttribute('aria-busy','false');
      root.querySelector('.face-status').hidden=false;
      root.querySelector('.face-status span').textContent='The layer viewer could not start. Reload to try again.';
      facePromise=null;
    });
  }
  printStudio?.setActive(view==='print');
  if(view==='print') {
    printStudio?.route(location.hash);
    if(!printStudioPromise) {
      printStudioPromise=import('./print-studio.js?v=cutaway-1').then(({PrintStudio})=>{
        printStudio=new PrintStudio($('#print-studio'),ASSET_VERSION);
        printStudio.setActive(activeView==='print');
      }).catch(error=>{
        console.error('Print studio could not load',error);
        const status=$('[data-print-status]');
        status.hidden=false;status.textContent='The preview could not load. The STL downloads below remain available.';
        printStudioPromise=null;
      });
    }
  }

  volumeStudio?.setActive(view==='volume');
  if(view==='volume'&&!volumeStudioPromise) {
    volumeStudioPromise=import('./volume.js?v=exhibit-3').then(({VolumeStudio})=>{
      volumeStudio=new VolumeStudio($('#volume-studio'),'exhibit-3');
      volumeStudio.setActive(activeView==='volume');
    }).catch(error=>{
      console.error('Volume Studio could not load',error);
      $('#volume-studio').setAttribute('aria-busy','false');
      $('#volume-status').hidden=false;
      $('#volume-status-text').textContent='Volume Studio could not load. Reopen this tab to try again.';
      volumeStudioPromise=null;
    });
  }

  if(view==='ai-interpretation'&&!imageReviewPromise) {
    const root=$('#ai-image-review');
    imageReviewPromise=import('./ai-image-review.js?v=exhibit-3')
      .then(({initializeImageReview})=>initializeImageReview(root))
      .catch(error=>{
        console.error('Annotated images could not load',error);
        root.textContent='The annotated images could not load. Reopen this tab to try again.';
        imageReviewPromise=null;
      });
  }

  if(view==='ai-interpretation'&&!researchPromise) {
    const panel=$('#research-panel');
    researchPromise=import('./research.js?v=3')
      .then(({initializeResearch})=>initializeResearch(panel))
      .catch(error=>{
        console.error('Research section could not load',error);
        panel.textContent='The interactive measurements could not load. The data downloads are still available below.';
        researchPromise=null;
      });
  }

  if(view==='ai-interpretation'&&!outlinePromise) {
    outlinePromise=import('./top-outlines.js?v=1')
      .then(({initializeOutlines})=>initializeOutlines($('#outline-viewer')))
      .catch(error=>{
        console.error('Top view outlines could not load',error);
        outlinePromise=null;
      });
  }

  if(view==='ai-interpretation'&&!brainVolumePromise) {
    brainVolumePromise=import('./brain-volume-chart.js?v=2')
      .then(({initializeBrainVolumeChart})=>initializeBrainVolumeChart($('#brain-volume-comparison')))
      .catch(error=>{
        console.error('Brain volume graph could not load',error);
        $('#brain-volume-comparison [data-volume-plot]').textContent='The graph could not load. The volume estimates are shown above.';
        brainVolumePromise=null;
      });
  }

  statistics?.setActive(view==='statistics');
  if(view==='statistics'&&!statisticsPromise) {
    statisticsPromise=import('./statistics.js?v=exhibit-2').then(({Statistics})=>{
      statistics=new Statistics($('#view-statistics'),ASSET_VERSION);
      statistics.setActive(activeView==='statistics');
    }).catch(error=>{
      console.error('Statistics could not load',error);
      $('#statistics-status').textContent='The statistics could not load. Reopen this tab to try again.';
      statisticsPromise=null;
    });
  }

  if(view!=='slices')sliceStudio?.pause?.();
  else if(sliceStudio)sliceStudio.route?.(location.hash.slice(1));
  if(view==='slices'&&!manifest)$('#slice-workspace').textContent=manifestError||'Loading the MRI series…';
  if(view==='slices'&&manifest&&!sliceStudio&&!sliceStudioPromise) {
    sliceStudioPromise=import('./slices.js?v=workshop-1').then(({SliceStudio})=>{
      if(activeView==='slices'){
        sliceStudio=new SliceStudio($('#slice-workspace'),manifest);

      }
    }).catch(error=>{
      console.error('Slice Studio could not load',error);
      $('#slice-workspace').textContent='Slice Studio could not load. Reopen this tab to try again.';
    }).finally(()=>{sliceStudioPromise=null;});
  }

  brain2printExtras?.setActive(view==='brain2print');
  if(view==='brain2print') {
    if(!brain2printExtrasPromise) {
      brain2printExtrasPromise=import('./brain2print-extras.js?v=navy-studio-1').then(({Brain2PrintExtras})=>{
        brain2printExtras=new Brain2PrintExtras($('#view-brain2print'),ASSET_VERSION);
        brain2printExtras.setActive(activeView==='brain2print');
      }).catch(error=>{
        console.error('Brain2Print extras could not load',error);
        const status=$('#b2p-extras-status');
        if(status){status.hidden=false;status.textContent='The additional context view could not load. Reopen this tab to try again.';}
        brain2printExtrasPromise=null;
      });
    }
    if($('#workshop').open)startWorkshop();
  }
}

// Heavy re-segmentation dependencies belong to the optional original workshop.
function startWorkshop() {
  const frame=$('#brain2print-frame');
  if(brain2printStarted){
    frame.contentWindow?.postMessage({type:'brain2print:resize'},location.origin);
    return;
  }
  brain2printStarted=true;
  window.addEventListener('message',event=>{
    if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='brain2print:height'&&Number.isFinite(event.data.height))
      frame.style.height=Math.max(620,Math.min(2200,event.data.height))+'px';
  });
  import('./workshop-loader.js?v=2').finally(()=>{frame.src=frame.dataset.src});
}
$('#workshop').addEventListener('toggle',e=>{if(e.currentTarget.open)startWorkshop()});
$('#model-files').addEventListener('toggle',e=>{
  if(e.currentTarget.open&&!$('#brain2print-story').children.length){
    import('./brain2print-story.js?v=2').then(({initializeStory})=>initializeStory($('#brain2print-story')))
      .catch(error=>console.error('Brain2Print story could not load',error));
  }
});

function focusHeading(view) {
  const heading=$(`#view-${view} h1`);
  if (!heading) return;
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
}

function jumpToSection(selector) {
  const target=$(selector);
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start'});
}

async function openAiSection(fragment, target) {
  jumpToSection(target);
  const interaction=new AbortController();
  for (const type of ['pointerdown','wheel','keydown','touchstart']) {
    window.addEventListener(type,()=>interaction.abort(),{once:true,passive:true,signal:interaction.signal});
  }
  const loaded=document.readyState==='complete' ? Promise.resolve() :
    new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
  // Native fragment navigation and scroll restoration can precede the AI panels' layout.
  try {
    await Promise.all([loaded,imageReviewPromise,brainVolumePromise,outlinePromise,researchPromise,document.fonts.ready]);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(location.hash.slice(1)===fragment&&!interaction.signal.aborted)jumpToSection(target);
  } finally {
    interaction.abort();
  }
}

function readRoute(moveFocus=false) {
  const fragment=fragmentKey();
  const target=aiSections.get(fragment);
  const view=target?'ai-interpretation':['contrast','linked-volume'].includes(fragment)?'slices':resolveView(fragment);
  navigate(view);
  if(view==='skull' && new URLSearchParams(location.hash.split('?')[1]).has('profile')) {
    jumpToSection('#skull-profile');
  } else if(view==='face' && ['flat','skin','motion','bone'].includes(new URLSearchParams(location.hash.split('?')[1]).get('section'))){
    jumpToSection('#face-fit-title');
  } else if(sectionRoute()){
    atlas?.full(false);
    const destination=document.getElementById(fragment);
    if(folds.has(fragment))destination.open=true;
    (destination.querySelector('summary')||destination).focus({preventScroll:true});
    const smooth=moveFocus&&matchMedia('(prefers-reduced-motion:no-preference)').matches;
    destination.scrollIntoView({block:'start',behavior:smooth?'smooth':'instant'});
  } else if(target) openAiSection(fragment,target);
  else if(moveFocus&&(VIEW_IDS.includes(fragment)||sceneFromHash(fragment)||['contrast','linked-volume','interactive-brain'].includes(fragment))){
    focusHeading(view);
    window.scrollTo({top:0,behavior:'instant'});
  }
}

document.addEventListener('click',event=>{
  if (event.defaultPrevented || event.button!==0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link=event.target.closest('a[href]');
  if (!link || (link.target && link.target!=='_self') || link.hasAttribute('download')) return;
  const url=new URL(link.href);
  if (url.origin!==location.origin || url.pathname!==location.pathname || url.search!==location.search) return;

  if (link.matches('.skip-link')) {
    event.preventDefault();
    const main=$('#main');
    main.tabIndex=-1;
    main.focus({preventScroll:true});
    main.scrollIntoView({block:'start'});
    return;
  }
  const key=url.hash.slice(1).split('?')[0];
  if(!folds.has(key)&&key!=='room'&&!VIEW_IDS.includes(key)&&!sceneFromHash(key)&&!['contrast','linked-volume'].includes(key))return;
  event.preventDefault();
  if(location.hash!==url.hash)history.pushState(null,'',url);
  readRoute(true);
});
window.addEventListener('hashchange',()=>readRoute(true));

const about=$('#about-dialog');
$$('.about-trigger').forEach(button=>button.addEventListener('click',()=>about.showModal()));
$('#close-about').addEventListener('click',()=>about.close());
about.addEventListener('click',event=>{
  if(event.target!==about)return;
  const rect=about.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)about.close();
});

async function boot() {
  // Each 3D workspace can open independently of the Slice Studio manifest.
  if (!location.hash) history.replaceState(history.state,'','#brain2print');
  readRoute();
  try {
    const response=await fetch(`./public/data/manifest.json?v=${ASSET_VERSION}`);
    if(!response.ok)throw new Error('Imaging manifest could not load');
    const data=await response.json();
    if(!Array.isArray(data.series)||!data.series.length)throw new Error('No MRI series are available');
    manifest=data;
    if(activeView==='slices')await navigate('slices');
  } catch(error) {
    console.error('MRI series could not load',error);
    manifestError='The imaging data is unavailable. Please reload the page.';
    $('#slice-workspace').textContent=manifestError;
  }
}
boot();
import('./find.js?v=head-1').then(({enableSearch})=>enableSearch()).catch(()=>{
  document.querySelectorAll('[data-search]').forEach(b=>b.hidden=true);
});

// Only advertise Quick Look when the browser recognizes AR anchors. Keep
// the USDZ and glTF files directly downloadable on every platform.
const launch=$('#room-launch');
const phone=$('#room-phone'),code=$('#room-code');
if(launch.relList?.supports?.('ar')){
  launch.hidden=false;
  $('#skull-launch').hidden=false;
  const picture=$('.room-picture > img');
  const quick=document.createElement('a');
  quick.href=launch.href;
  quick.rel='ar';
  quick.setAttribute('aria-label','Place the surface in AR');
  picture.replaceWith(quick);quick.append(picture);
}else{
  phone.hidden=false;
  phone.onclick=()=>{code.querySelector('output').textContent='';code.showModal()};
  code.addEventListener('click',event=>{if(event.target===code)code.close()});
  $('#room-link').onclick=async()=>{
    const url=new URL('./#room',location.href).href;
    const output=code.querySelector('output');
    try{await navigator.clipboard.writeText(url);output.textContent='Link copied'}
    catch{output.textContent=url}
  };
}
