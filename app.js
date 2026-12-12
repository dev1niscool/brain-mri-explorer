const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const ASSET_VERSION = 'mri-display-2';
const VIEW_IDS = ['brain2print','slices','volume','print','statistics','ai-interpretation'];
const aiSections = new Map([
  ...['atlas','ranks','shape','diffusion','evidence'].map(page=>['research-'+page,'#research-heading']),
  ['brain-shape', '#shape-heading'],
  ['brain-volume-comparison', '#brain-volume-heading'],
  ['skull-measurements', '#skull-measurements'],
]);
const resolveView = view => VIEW_IDS.includes(view) ? view : 'brain2print';
let activeView='brain2print', manifest, manifestError;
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

  printStudio?.setActive(view==='print');
  if(view==='print') {
    if(!printStudioPromise) {
      printStudioPromise=import('./print-studio.js?v='+ASSET_VERSION).then(({PrintStudio})=>{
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
    volumeStudioPromise=import('./volume.js?v=detail-1').then(({VolumeStudio})=>{
      volumeStudio=new VolumeStudio($('#volume-studio'),'detail-1');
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
    imageReviewPromise=import('./ai-image-review.js?v=astra-1')
      .then(({initializeImageReview})=>initializeImageReview(root))
      .catch(error=>{
        console.error('Annotated images could not load',error);
        root.textContent='The annotated images could not load. Reopen this tab to try again.';
        imageReviewPromise=null;
      });
  }

  if(view==='ai-interpretation'&&!researchPromise) {
    const panel=$('#research-panel');
    researchPromise=import('./research.js?v=1')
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
    brainVolumePromise=import('./brain-volume-chart.js?v=1')
      .then(({initializeBrainVolumeChart})=>initializeBrainVolumeChart($('#brain-volume-comparison')))
      .catch(error=>{
        console.error('Brain volume graph could not load',error);
        $('#brain-volume-comparison [data-volume-plot]').textContent='The graph could not load. The volume estimates are shown above.';
        brainVolumePromise=null;
      });
  }

  statistics?.setActive(view==='statistics');
  if(view==='statistics'&&!statisticsPromise) {
    statisticsPromise=import('./statistics.js?v='+ASSET_VERSION).then(({Statistics})=>{
      statistics=new Statistics($('#view-statistics'),ASSET_VERSION);
      statistics.setActive(activeView==='statistics');
    }).catch(error=>{
      console.error('Statistics could not load',error);
      $('#statistics-status').textContent='The statistics could not load. Reopen this tab to try again.';
      statisticsPromise=null;
    });
  }

  if(view!=='slices')sliceStudio?.pause?.();
  if(view==='slices'&&!manifest)$('#slice-workspace').textContent=manifestError||'Loading the MRI series…';
  if(view==='slices'&&manifest&&!sliceStudio&&!sliceStudioPromise) {
    sliceStudioPromise=import('./slices.js?v=navy-studio-1').then(({SliceStudio})=>{
      if(activeView==='slices')sliceStudio=new SliceStudio($('#slice-workspace'),manifest);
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
    const frame=$('#brain2print-frame');
    if(!brain2printStarted) {
      brain2printStarted=true;
      window.addEventListener('message',event=>{
        if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='brain2print:height'&&Number.isFinite(event.data.height))frame.style.height=Math.max(620,Math.min(2200,event.data.height))+'px';
      });
      frame.src=frame.dataset.src;
      import('./brain2print-story.js?v='+ASSET_VERSION).then(({initializeStory})=>initializeStory($('#brain2print-story'))).catch(error=>console.error('Brain2Print story could not load',error));
    } else frame.contentWindow?.postMessage({type:'brain2print:resize'},location.origin);
  }
}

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
  const fragment=location.hash.slice(1);
  const target=aiSections.get(fragment);
  const view=target ? 'ai-interpretation' : resolveView(fragment);
  navigate(view);
  if (fragment==='interactive-brain') jumpToSection('#interactive-brain');
  else if (target) openAiSection(fragment,target);
  else if (moveFocus && VIEW_IDS.includes(fragment)) focusHeading(view);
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
  const view=url.hash.slice(1);
  if (!VIEW_IDS.includes(view)) return;
  event.preventDefault();
  if (location.hash!==url.hash) history.pushState(null,'',url);
  navigate(view);
  focusHeading(view);
  window.scrollTo({top:0,behavior:'instant'});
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
