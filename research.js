import {setupInspector,regionLink} from './scan-inspector.js?v=3';
import {icon} from './studio-kit.js?v=2';

const inspect=(name,text=name)=>`<button type="button" class="ra-inspect" aria-haspopup="dialog" data-inspect="${name}">${text}</button>`;
const folder='./public/data/research/';
const pm=(id,title)=>`<a href="https://pubmed.ncbi.nlm.nih.gov/${id}/" rel="noreferrer">${title}</a>`;
const aomic=pm(33741990,'Amsterdam Open MRI Collection');
const num=(v,places=1)=>v.toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places});
const signed=(v,places=1)=>(v>0?'+':'')+num(v,places);
const table=(title,columns,rows)=>`<table><caption>${title}</caption>
  <thead><tr>${columns.map(c=>`<th scope="col">${c}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(([label,...values])=>`<tr><th scope="row">${label}</th>${values.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const anatomy=[
  'The hippocampus helps form memories and represents places and routes. Its curved shape makes the boundary with the amygdala hard to trace on thick slices.',
  'The thalamus routes signals between the cortex and deeper structures. Each side contains many smaller nuclei that merge into one label here.',
  'The cerebral cortex is the folded outer layer of gray matter. The total combines many folds. Measuring the thickness of an individual fold would need finer slices.',
  'Cerebral white matter contains bundles of nerve fibers. The highlighted area pools many pathways whose individual routes are invisible here.',
  'The cerebellar cortex forms very fine folds at the back of the head. A 5 mm slice can mix several folds with fluid, changing where software places the edge.',
  'Cerebellar white matter branches through the cerebellum like a tree. Different contrasts can shift how much of each branch the model includes.',
  'The caudate follows the curve of the lateral ventricle. Its head is much easier to see than its thin tail.',
  'The putamen is part of the basal ganglia, circuits involved in selecting actions and learning habits. It sits just outside the pallidum.',
  'The pallidum helps regulate movement through its connections to the thalamus. Small shifts at its border with the putamen can have a large percentage effect.',
  'The amygdala helps evaluate the importance of experiences. It lies near the front of the hippocampus, where neighboring tissues can look very similar.',
  'The nucleus accumbens participates in reward learning. A small change to its estimated boundary can shift a large fraction of its volume.',
  'This software label groups several structures below the thalamus. Its size depends on which boundaries the software uses.',
  'The lateral ventricles are fluid spaces. Their long, curved cavities often differ in shape between sides. This label excludes the inferior horns.',
  'The inferior horns are narrow extensions of the lateral ventricles beside the hippocampi. Their small size makes them especially sensitive to the gaps between slices.',
  'The third ventricle is a narrow fluid space between the thalami. It sits near the midline, so there is one total.',
  'The fourth ventricle is the fluid space between the brainstem and cerebellum. Its shape changes considerably from one slice to the next.',
  'The brainstem connects the brain and spinal cord. Algorithms can place their lower boundary at different levels, changing the volume comparison.',
  'This model label covers cerebrospinal fluid outside the separately labeled ventricles. Software boundaries near the outer surface vary substantially.'
];

function showRegions(panel,{regional,study}) {
  const {regions,tissueMl}=regional;
  panel.innerHTML=`<div class="ra-grid">
    <div class="ra-controls">
      <label for="ra-select">Region <span class="ra-index"></span></label>
      <div class="ra-select-row">
        <button type="button" data-region-step="-1" aria-label="Previous region">${icon('left')}</button>
        <select id="ra-select">${regions.map((r,i)=>`<option value="${i}">${r.label}</option>`).join('')}</select>
        <button type="button" data-region-step="1" aria-label="Next region">${icon('next')}</button>
      </div>
      <div class="ra-pair"></div>
      <div class="ra-key"><span></span><label><input type="checkbox" checked> Show labels</label></div>
      <div class="ra-actions">
        <button type="button" class="ra-expand" aria-haspopup="dialog">${icon('expand')} Inspect full MRI</button>
        <div class="ra-atlas"></div>
      </div>
      <p class="ra-note">Axial view · Front up · Anatomical left on the left. Each image shows one resampled plane through the selected region. Dark areas outside the brain have been masked.</p>
    </div>
    <div class="ra-result" aria-live="polite"></div>
  </div>
  <details><summary>How the 18 regions were measured</summary>
    <p>A local PyTorch implementation of ${pm(36802420,'SynthSeg-robust 2.0')} estimated 32 foreground labels on each set of public 8-bit images. Fourteen left–right pairs and four unpaired labels make up this atlas. The colored maps show the highest-probability labels. Across the 14 pairs, T1 and T2 agree on which side is larger in 12. The thalamus and putamen switch sides. Shared methods can give shared biases. Volume estimates sum the probabilities through the entire stack.</p>
    <p>These runs give ${num(tissueMl.t1)} mL on T1 and ${num(tissueMl.t2)} mL on T2 for brain tissue. The original analysis used different input precision and preprocessing. The <a href="#research-ranks">rank comparison</a> keeps its original values. The printable model’s labels cover ${num(regional.brain2print.aggregates.labelledTissue.ml)} mL of tissue and miss some upper cortex.</p>
    <p>Asymmetry is the left volume minus the right volume, expressed as a percentage of their average. Positive values favor the left. Dice overlap divides twice the shared label volume by the sum of the two hard-label volumes. High overlap measures agreement between these two estimates, without proving accuracy. A 1 mm calculation grid cannot restore detail between the original 5 mm slices spaced 6.5 mm apart.</p>
    ${table('Full regional totals · mL',['Combined sides','T1','T2','Dice'],regions.map(r=>[inspect(r.label),num(r.t1.total,2),num(r.t2.total,2),num(r.dice,2)]))}
  </details>`;
  const select=panel.querySelector('select'), toggle=panel.querySelector('input'), pair=panel.querySelector('.ra-pair');
  function change() {
    const i=select.selectedIndex, r=regions[i], {t1,t2,referenceSides:sides}=r;
    panel.querySelector('.ra-expand').dataset.inspect=r.label;
    panel.querySelector('.ra-atlas').innerHTML=regionLink(r);
    panel.querySelector('.ra-index').textContent=String(i+1).padStart(2,'0')+' / '+regions.length;
    pair.innerHTML=['t1','t2'].map(s=>`<figure><figcaption>${s.toUpperCase()}</figcaption>
      <img src="${folder}${s}-${r.z}.png" width="192" height="224" alt="${s.toUpperCase()} resampled image through the ${r.label.toLowerCase()}">
      <img class="ra-mask" src="${folder}${s}-mask-${i}.png" width="192" height="224" alt="">
      <button type="button" aria-label="Inspect ${r.label} on full ${s.toUpperCase()} slice" aria-haspopup="dialog" data-inspect="${r.label}" data-preferred="${s}"></button>
      </figure>`).join('');
    pair.classList.toggle('ra-plain',!toggle.checked);
    panel.querySelector('.ra-key span').innerHTML=sides?'<b>Left</b> &nbsp; <b>Right</b>':'<b>Selected region</b>';
    const rows=sides ? [['Left',num(t1.left,2),num(t2.left,2)],['Right',num(t1.right,2),num(t2.right,2)],
      ['Asymmetry',signed(t1.asymmetry)+'%',signed(t2.asymmetry)+'%']] : [];
    rows.push(['Total',num(t1.total,2),num(t2.total,2)]);
    const direction=!sides?'':t1.asymmetry*t2.asymmetry<0
      ? 'The larger side switches between T1 and T2. The direction is uncertain.'
      : `Both estimates are larger on the ${t1.asymmetry>0?'left':'right'}. The gap is ${num(Math.abs(t1.left-t1.right),2)} mL on T1 and ${num(Math.abs(t2.left-t2.right),2)} mL on T2.`;
    panel.querySelector('.ra-result').innerHTML=`<h3>${inspect(r.label,r.label+' ↗')}</h3>
      <p>${anatomy[i]}</p>
      ${table('Estimated volume · mL',['Measure','T1','T2'],rows)}
      ${sides?`<p>${direction}</p>`:''}
      <div class="ra-agreement">
        <p>T1 and T2 label overlap <span>(Dice)</span> <strong>${num(100*r.dice)}%</strong></p>
        <div aria-hidden="true"><i style="width:${100*r.dice}%"></i></div>
      </div>
      ${sides?`<p class="ra-note">Among ${study.hand.n} AOMIC scans, FreeSurfer measured a larger left side in ${sides.left}, a larger right side in ${sides.right} and a tie in ${sides.equal}. Even a tiny difference counts. Labeling methods can favor one side, so these counts describe this dataset and software.</p>`:''}
      <p><a href="#research-evidence">What can group comparisons tell us?</a></p>`;
  }
  select.addEventListener('change',change);
  panel.querySelectorAll('[data-region-step]').forEach(button=>button.addEventListener('click',()=>{
    select.selectedIndex=(select.selectedIndex+Number(button.dataset.regionStep)+regions.length)%regions.length;
    change();
  }));
  toggle.addEventListener('change',()=>pair.classList.toggle('ra-plain',!toggle.checked));
  change();
}

function showRanks(panel,{study,regional}) {
  panel.innerHTML=`<div class="ra-grid">
    <div>
      <h3>How many estimates fall below this scan?</h3>
      <p>Each mark shows the share of the selected reference group with a smaller measured volume. The center line is 50%. These unadjusted ranks depend on the software and sample. Select a row to open the highlighted MRI and update the comparison.</p>
      <div class="ra-groups" role="group" aria-label="Study reference group">
        <button type="button" data-group="all">Full sample · 928</button>
        <button type="button" data-group="male">Male subset · 445</button>
      </div>
      <div class="ra-chart"></div>
    </div>
    <div>
      <div class="ra-rank-info" aria-live="polite"></div>
      <h4>Why a high rank can move</h4>
      <p class="ra-method-effect"></p>
      <p class="ra-note">The scan used SynthSeg and the ${aomic} used FreeSurfer. Each method draws boundaries differently. The ranks are unadjusted sample comparisons. They cannot establish a clinical percentile, abnormality or performance advantage.</p>
      <p><a href="#brain-volume-comparison">Open the original tissue distribution</a></p>
    </div>
  </div>`;
  let group='all',selected=3;
  const pct=n=>num(100*n/study.ranks[0][group].n)+'%';
  const buttons=panel.querySelectorAll('[data-group]'), chart=panel.querySelector('.ra-chart');
  function describe() {
    const r=study.ranks[selected], {n,below,quartiles:q,b2pBelow}=r[group];
    const rows=['t1','t2'].map((s,i)=>[s.toUpperCase(),num(r[s]),below[i]+' / '+n,pct(below[i])]);
    if(b2pBelow!=null)rows.push(['Print · T1',num(regional.regions.find(v=>v.label==='Brainstem').b2p,2),b2pBelow+' / '+n,pct(b2pBelow)]);
    chart.querySelectorAll('button').forEach((btn,i)=>btn.setAttribute('aria-pressed',i===selected));
    const notes=[
      'Brain tissue excludes the ventricles and other fluid spaces. These two measurements are about 1.4% apart.',
      'Both estimates include the folded gray matter of the two cerebral hemispheres.',
      'This combines the white matter of both cerebral hemispheres. It does not measure the speed of their connections.',
      'The print estimate uses the Brain2Print display grid. Counts use the unrounded value.',
      'The rounded table entries differ by 13.9 mL. The difference before rounding is 13.8 mL. Thin folds and surrounding fluid can share a slice. T1 and T2 contrast make different edges visible, so neither estimate is a verified ground truth.',
      'Both inferior horns are included. Small differences in the estimated fluid boundary affect this rank.'
    ];
    panel.querySelector('.ra-rank-info').innerHTML=`<h3>${inspect(r.label,r.label+' ↗')}</h3>
      <p>Reference median <strong>${num(q[1])} mL</strong>. The middle half spans ${num(q[0])}–${num(q[2])} mL.</p>
      ${table('Reference values strictly below each marker',['Scan','mL','Count','Share'],rows)}
      <p>${notes[selected]}</p>
      ${regionLink(regional.regions.find(item=>item.label===r.label))}`;
  }
  function render() {
    const brainstem=study.ranks.find(r=>r.label==='Brainstem')[group];
    const sample=group==='all'?'full sample':'male subset';
    panel.querySelector('.ra-method-effect').textContent=`On the same T1 scan, SynthSeg places the brainstem above ${pct(brainstem.below[0])} of the ${sample}. Brain2Print draws a smaller boundary and places it above ${pct(brainstem.b2pBelow)}. The software choice has a much larger effect here than the T1–T2 difference.`;
    buttons.forEach(b=>b.setAttribute('aria-pressed',b.dataset.group===group));
    chart.innerHTML=`<div class="ra-axis"><span>0%</span><span>50%</span><span>100%</span></div>`+study.ranks.map(r=>{
      const [a,b]=r[group].below.map(pct);
      return `<button type="button" data-inspect="${r.label}" aria-haspopup="dialog"><span>${r.label.split(',')[0]}</span><b>T1 ${a}</b><b>T2 ${b}</b>
        <span class="ra-line" aria-hidden="true"><i style="left:${a}"></i><i style="left:${b}"></i></span></button>`;
    }).join('');
    chart.querySelectorAll('button').forEach((btn,i)=>btn.addEventListener('click',()=>{selected=i;describe()}));
    describe();
  }
  buttons.forEach(btn=>btn.addEventListener('click',()=>{group=btn.dataset.group;render()}));
  render();
}
function showShape(panel,{shape,callosum}) {
  const {brain2print:bp,hdBet:hd}=shape.poses.medianPlane_scannerAP;
  const lead=value=>value>0?'R '+value:value<0?'L '+(-value):'Even';
  const rows=bp.widthProfile.map(({apMm,rightMinusLeftMm:gap},i)=>[
    apMm===0?'Center':(apMm>0?'Front ':'Back ')+Math.abs(apMm),
    lead(gap),lead(hd.widthProfile[i].rightMinusLeftMm)
  ]).reverse();
  const poses=Object.entries(shape.poses).filter(([id])=>id!=='uncorrectedScanner').flatMap(([,models])=>Object.values(models));
  function range(key) {
    const values=poses.map(p=>p[key]);
    return Math.min(...values)+'–'+Math.max(...values);
  }
  const cal=callosum.measurementsMm;
  const [front,back,top,bottom]=Object.values(callosum.landmarks).map(p=>[p.x*callosum.width,p.y*callosum.height]);
  const y=callosum.chordBracketY*callosum.height;
  panel.innerHTML=`<div class="ra-grid">
    <div>
      <h3>Outward or backward?</h3>
      <p>Both surfaces show a fuller left rear and right front. At 45 mm behind the center, the left edge sits about <strong>7–8 mm farther out</strong>. At 45 mm in front, the right edge extends about <strong>5 mm farther out</strong>.</p>
      ${table('Side extending farther outward · mm',['Level (mm)','Brain2Print','HD-BET'],rows)}
      <p class="ra-note">L is left, R is right. “Even” means the difference rounds to zero. Values compare distances from the fitted midline using the scanner’s forward axis. See the <a href="#brain-shape">mirrored outlines</a> for the viewing direction.</p>
      <h4>The tips tell a different part of the story</h4>
      <p>Across both surfaces and eight corrected alignments, the right tip reaches <strong>${range('rightAnteriorTipLeadMm')} mm farther forward</strong> and the left tip reaches <strong>${range('leftPosteriorTipLeadMm')} mm farther back</strong>. These projections approximate a common pattern called petalia, one component of ${pm(35027165,'brain torque')}.</p>
      <p class="ra-note">The two models share one T1 series. With the scanner axes alone, the rear offset even reverses in Brain2Print. The range shows sensitivity to pose and tracing. The study measured three-dimensional anatomy differently, so a torque percentile would be misleading.</p>
    </div>
    <div>
      <h3>The bridge between hemispheres</h3>
      <p>The corpus callosum is a broad band of fibers connecting the two cerebral hemispheres. The curved bright band is visible on this near-midline T1 image.</p>
      <figure class="ra-caliper">
        <svg viewBox="0 0 230 135" role="img" aria-label="Sagittal T1 with a gold bracket spanning the front and back edges of the corpus callosum and a mint caliper through its middle">
          <image href="${folder}${callosum.image}" width="230" height="135"/>
          <g stroke="#ffcd79" fill="none" stroke-width="1.1">
            <path d="M${front} V${y+3} M${back} V${y+3} M${front[0]},${y} H${back[0]}"/>
            <circle cx="${front[0]}" cy="${front[1]}" r="2"/><circle cx="${back[0]}" cy="${back[1]}" r="2"/>
          </g>
          <path d="M${top}h-4h8h-4 V${bottom[1]}h-4h8" fill="none" stroke="#67eed5" stroke-width="1.5"/>
          <g text-anchor="middle" font-size="8.2" font-weight="600" stroke="#07101a" stroke-width="2.4" paint-order="stroke">
            <text x="115" y="127" fill="#ffcd79">≈75 mm</text><text x="115" y="37" fill="#67eed5">≈7.5 mm</text>
          </g>
        </svg>
        <figcaption>Sagittal T1 · Slice 13 of 26 · Front to the left</figcaption>
      </figure>
      ${table('Near-midline measurements · mm',['Slice','Straight span','Local thickness'],cal.map(r=>[r.slice,num(r.chord),num(r.thickness)]))}
      <p>The straight span from the front bend (genu) to the back end (splenium) stays near 75 mm. The local thickness changes more with slice position. Neither number measures the length or count of connecting fibers.</p>
      <p class="ra-note">Varying the sampling line and edge threshold on slice 13 gave ${cal[0].chordRange.map(x=>num(x)).join('–')} mm for the span and ${cal[0].thicknessRange.map(x=>num(x)).join('–')} mm for thickness. <a href="#research-evidence">Does callosal size track hand preference?</a></p>
    </div></div>`;
}

function showDiffusion(panel,{diffusion}) {
  const rows=Object.values(diffusion.regions).map(({measurements},i)=>{
    const describe=s=>{
      const [lo,med,hi]=measurements[s].quartile1_median_quartile3;
      return `${med} (${lo}–${hi})`;
    };
    return [['Thalami','Deep white matter','Ventricular fluid'][i],describe('ADC'),describe('b1000')];
  });
  panel.innerHTML=`<div class="ra-grid">
    <div>
      <h3>Why fluid changes from bright to dark</h3>
      <p>Water can move more freely in ventricular fluid than in tissue. The sampled fluid appears bright on the apparent diffusion coefficient (ADC) map and dark on the diffusion-weighted image (b1000). The orange and blue circles sample tissue for comparison.</p>
      <p>Moving each sample by two display pixels in four directions preserved this contrast. The small ADC brightness difference between the two tissue samples is smaller than the variation within each sample.</p>
    </div>
    <div>
      ${table('Median brightness (middle 50%)',['Sample','ADC map','b1000'],rows)}
      <p class="ra-note">Each column has its own 0–255 display scale. Compare samples down a column. The preview files lack verified ${pm(11847041,'physical ADC units')}. These samples cannot quantify tract integrity or establish a diagnosis.</p>
    </div>
  </div>
  <figure class="ra-diff"><div tabindex="0" role="region" aria-label="Paired diffusion samples, scroll horizontally for additional slices"><img src="${folder}diffusion.png" width="1183" height="388" alt="Seven paired ADC and diffusion-weighted images. Orange circles sample the thalami, blue circles sample deep white matter and pink circles sample the right ventricle."></div>
    <figcaption>ADC above, b1000 below · Slices 15–18 and 20–22 · Radiological view, anatomical right on the left</figcaption></figure>`;
}

function showEvidence(panel,{study}) {
  const {hand,cognition:c}=study;
  const handRows=hand.outcomes.map(r=>[
    inspect(r.id==='lateralVentricles'?study.ranks[5].label:r.id==='cerebellumAsymmetry'?'Cerebellum':r.label.split(',')[0].replace(' asymmetry',''),
      r.label.split(',')[0].replace(' including inferior horns',''))+(r.unit==='mL'?' (mL)':' (pp)'),
    signed(r.differenceLeftMinusRight,2),r.ci95.map(x=>num(x,2)).join(' to '),num(r.pHolm,3)
  ]);
  const correlations=[[c.unadjusted,'None'],[c.ageAndRecordedSex,'Age and recorded sex'],[c.ageRecordedSexAndETIV,'Plus estimated intracranial volume']];
  panel.innerHTML=`<div class="ra-grid">
    <div>
      <h3>Hand preference in group studies</h3>
      <p><strong>A brain outline cannot reliably predict hand preference.</strong> The right-front and left-back pattern is common. In a ${pm(33836062,'large study of brain shape')}, right-handers had slightly greater front-to-back skew on average. The gap between groups was just 0.09 standard deviations. The vertical difference went the other way and was also small (0.165).</p>
      <p>Those researchers measured skew across the entire brain. The <a href="#research-shape">tip offsets here</a> capture only two points per side. These measurements cannot establish the odds of writing with either hand.</p>
      <h4>What about the smaller structures?</h4>
      <p>In ${pm(27738994,'15,847 scans')}, seven deep structures showed no detectable handedness effect on asymmetry. A ${pm(34851460,'meta-analysis of the corpus callosum')} and ${pm(41049587,'a study of 1,057 people')} also found no convincing hand preference differences in callosal size.</p>
      <p>Some local associations do exist. ${pm(34785596,'Research in 31,864 people')} found small differences in the asymmetry of certain cortical regions. The slices here are too widely spaced to measure those fine surface features reliably.</p>
    </div>
    <div>
      <h3>A separate test in 928 people</h3>
      <p>In the ${aomic}, ${hand.handednessCounts.left} people reported left-handedness and ${hand.handednessCounts.right} right-handedness. This reanalysis compared those groups on six volumes and three asymmetries. <strong>None of the nine differences met the corrected 0.05 threshold.</strong></p>
      ${table('Adjusted difference · left-handed minus right-handed',['Measure','Gap','95% CI','Holm p'],handRows)}
      <p class="ra-note">Asymmetry gaps use percentage points (pp). The intervals apply to each comparison individually. The smallest raw p-value, 0.029 for brainstem volume, rose to 0.263 after Holm correction. Small effects remain possible.</p>
      <details><summary>Analysis and sensitivity checks</summary>
        <p>Linear regressions adjusted for age, recorded sex and estimated intracranial volume. Two-sided tests used HC3 robust standard errors. The smaller left-handed group limits precision. The sensitivity analysis used log volumes and added quadratic terms for age and head size. Its smallest corrected p-value was ${num(hand.sensitivity.minimumHolmP,3)}.</p>
        <p>This dataset provides regional summaries. The nine tests do not measure torque, callosal length or functional connectivity. The study sample’s hand preference proportions are group frequencies.</p>
      </details>
    </div>
    <div>
      <h3>Population labels and their limits</h3>
      <p>In ${pm(35027165,'24,112 scans')}, the typical torque pattern was slightly more pronounced in the male group. The frontal and occipital tip differences between sex groups were each around one tenth of a standard deviation. ${pm(29771288,'Another study of 5,216 adults')} found higher average raw volumes in men and greater average cortical thickness in women, with substantial overlap.</p>
      <p>A group average cannot identify an individual’s sex, gender, race or ethnicity. In ${pm(36722118,'one developmental MRI study')}, some differences between groups narrowed when researchers accounted for unequal exposure to adversity. This is one reason ${pm(38519749,'neuroimaging researchers recommend')} interpreting these categories in their social context. <a href="#skull-measurements">Limits of skull comparisons</a></p>
    </div>
    <div>
      <h3>Volume and cognitive tests</h3>
      <p>Among ${c.n} participants with complete scores, brain tissue volume had a modest positive correlation with the Intelligence Structure Test total. The raw relationship accounted for about ${num(100*c.unadjusted.r**2)}% of the variation in scores in a simple linear fit.</p>
      ${table('Tissue volume and test total · same participants',['Adjustment','r','95% CI'],correlations.map(([item,label])=>[label,num(item.r,3),item.ci95.map(v=>num(v,3)).join(' to ')]))}
      <p class="ra-note">Two participants lacked scores. The total sums reasoning, knowledge and memory points. The intervals use Fisher’s transformation. The last row compares people of similar estimated head size. A separate ${pm(35573038,'meta-analysis of 86 studies')} reported r = 0.24 for brain volume and IQ. Neither analysis gives an IQ score, motor ability or diagnosis for an individual.</p>
    </div>
  </div>
  <p class="ra-note">The original analyses here use the public <a href="https://openneuro.org/datasets/ds003097/versions/1.2.1" rel="noreferrer">AOMIC ID1000 tables</a>. Published studies cited alongside them use different methods and some share participants. Their results cannot be combined into an individual probability.</p>`;
}

export async function initializeResearch(panel) {
  const response=await fetch(folder+'atlas.json?v=1');
  if(!response.ok)throw new Error('Research data '+response.status);
  const data=await response.json();
  setupInspector(data.regional.regions);
  for(const th of document.querySelectorAll('.ai-measurements tbody th'))th.innerHTML=inspect(th.textContent);
  const links=panel.parentElement.querySelectorAll('nav a');
  const renderers=new Map([['#research-atlas',showRegions],['#research-ranks',showRanks],
    ['#research-shape',showShape],['#research-diffusion',showDiffusion],['#research-evidence',showEvidence]]);
  function render() {
    // Preserve the selected research panel while reading other chapters.
    if(panel.dataset.section&&!renderers.has(location.hash))return;
    const section=renderers.has(location.hash)?location.hash:'#research-atlas';
    if(section===panel.dataset.section)return;
    links.forEach(a=>{
      if(a.hash===section)a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    });
    renderers.get(section)(panel,data);
    panel.dataset.section=section;
  }
  render();
  window.addEventListener('hashchange',render);
}
