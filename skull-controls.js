import {action, call, icon, segment} from './studio-kit.js?v=2';
import {poses, poseName} from './skull-geometry.js?v=fit-2';

export function art(key,state) {
  if (state?.mode !== 'jaw') return './public/data/skull/'+key+'.webp';
  const kind = state.detail === 'lower' && state.fit === 'earlier' ? 'prior' : state.detail;
  return './public/data/jaw/'+kind+'-'+key+'.webp';
}
const labels = {
  oblique:'Oblique', front:'Front', left:'Left', right:'Right',
  back:'Back', crown:'Crown', base:'Base'
};

// Points are in atlas coordinates. Rings mark the visible surface or a point within the indicated space.
export const landmarks = [
  {id:'brow', name:'Brow ridge', point:[-23,93.566,-1.749], yaw:65, pitch:2,
    text:'Follow the curve above the eye socket. This rim is part of the frontal bone, which also forms the forehead.'},
  {id:'eye', name:'Eye socket', point:[34,75,-21.249], yaw:102, pitch:5,
    text:'The orbit holds the eye, its muscles and fat. Small passages behind it carry nerves and blood vessels. Their exact edges are hard to trace here.'},
  {id:'nasal', name:'Nasal opening', point:[-5,89,-47.249], yaw:90, pitch:-7,
    text:'The nasal bones frame the upper part of this opening. Cartilage shapes much of the outer nose and is left out of this model.'},
  {id:'arch', name:'Cheek arch', point:[-62.891,38,-47.249], yaw:6, pitch:-5,
    text:'The zygomatic arch bridges the cheek and temple. A chewing muscle passes through the space behind it.'},
  {id:'ear', name:'Ear canal', point:[57,-4,-40.749], yaw:180, pitch:0,
    text:'The ear canal leads inward just behind the jaw joint. The ring marks its approximate entrance in the temporal bone.'},
  {id:'vault', name:'Cranial vault', point:[-62.475,-47,37.252], yaw:-40, pitch:32,
    text:'Near the back, this side of the dome curves farther out than the right at the same height. These contours depend on alignment.'},
  {id:'occiput', name:'Back of the skull', point:[0,-86.302,4.751], yaw:-100, pitch:3,
    text:'The occipital bone curves from the back of the skull toward its base, behind the visual cortex.'},
  {id:'opening', name:'Foramen magnum', point:[0,-21,-60.25], yaw:89, pitch:-85,
    text:'The brainstem continues into the spinal cord through this large opening at the base of the skull. Fluid surrounds it on the T2 slice.'}
];

function range(id, label, low, high) {
  return `<div class="studio-range skull-${id}">
    <label for="skull-${id}">${label}<output aria-live="off" for="skull-${id}"></output></label>
    <input type="range" id="skull-${id}" data-range="${id}" min="${low}" max="${high}">
  </div>`;
}

export function mount(root) {
  const q = selector => root.querySelector(selector);
  q('.skull-panel').innerHTML = `
    ${segment('mode','What to show', [['bone','Bone'],['jaw','Jaw'],['reveal','Reveal'],['mri','MRI']])}
    <div data-panel="bone">
      ${range('light','Light angle',-140,140)}
      <p class="skull-intro">This view ends above the lower jaw. Thin bone and small openings are estimates.<br><a href="#skull?profile=back">Compare the crown <span aria-hidden="true">↓</span></a></p>
      ${call('guide','Explore landmarks','pin','skull-highlight')}
      <div class="skull-guide" hidden>
        <div class="skull-steps">
          ${action('previous','Previous landmark','left')}<span></span>${action('next','Next landmark')}
        </div>
        <div aria-live="polite"><h2></h2><p></p></div>
        ${call('locate','See on MRI','scan')}
      </div>
    </div>
    <div data-panel="jaw" hidden>
      ${segment('detail','Jaw view',[['full','Full skull'],['lower','Jaw only'],['map','MRI map']])}
      ${range('hinge','Jaw opening',0,14)}
      ${call('movejaw','Open jaw','play','skull-highlight')}
      ${call('families','Tooth groups','eye')}
      <div class="jaw-key" hidden>
        <span>Incisors</span><span>Canines</span><span>Premolars</span><span>Molars</span>
      </div>
      <div class="jaw-history" hidden>
        ${segment('fit','Lower jaw comparison',[['earlier','Earlier fit'],['current','Revised fit']])}
      </div>
      <div class="jaw-legend" role="group" aria-label="Share of the jaw model’s surface area" hidden>
        <div><i></i>Near a traced edge <span>62%</span></div>
        <div><i></i>Interpolated <span>29%</span></div>
        <div><i></i>Beyond the scans <span>9%</span></div>
      </div>
      ${call('lowerTeeth','Show teeth','eye')}
      <p data-jaw="full">MRI outlines guide the lower jaw. The hinge and 32 <a class="profile-link" href="./public/data/face/CREDITS.md">reference crowns</a> are illustrative.</p>
      <p data-jaw="lower" hidden>Switch fits at the same scale. The lower chin extends past the scans. The tooth ridge and small openings are modeled.</p>
      <p data-jaw="map" hidden>The percentages describe the jaw’s surface area. Amber marks the underside of the chin, where the scan ends.</p>
      ${call('jawTrace','Compare with MRI','scan','jaw-inspect')}
      <nav class="jaw-links" aria-label="Related jaw views">
        <a href="#face?layer=teeth&amp;crowns=1">${icon('focus')} Inspect teeth</a>
        <a href="#print?model=skull">${icon('cube')} Print kit</a>
      </nav>
    </div>
    <div data-panel="reveal" hidden>
      ${segment('view','How to reveal the brain',[['cut','Cutaway'],['window','Window'],['glass','Glass']])}
      ${range('open','Cut depth',0,100)}
      ${range('radius','Window size',10,42)}
      ${range('opacity','Opacity',0,100)}
      <p data-hint="glass">A translucent shell shows how the Five Scans brain fits inside. Both surfaces are estimates.</p>
      ${call('fade','Hide skull','eye','skull-highlight')}
      <p data-hint="cut">Lower the cut from crown to base to reveal the pink Five Scans brain.</p>
      <p data-hint="window">Drag the circle to look through the skull. Drag outside it to rotate both models.</p>
      ${call('sweep','Play cutaway','play','skull-highlight')}
      ${call('center','Center window','focus')}
    </div>
    <div data-panel="mri" hidden>
      ${segment('contrast','MRI contrast',[['t1','T1'],['t2','T2']])}
      <div class="skull-scrub">
        ${action('downSlice','Previous slice','left')}
        ${range('slice','Axial slice',1,29)}
        ${action('upSlice','Next slice','next')}
      </div>
      <div class="skull-scan-actions">
        ${call('outline','Outline','eye')}${call('flat','Top view','scan')}
      </div>
      <p class="skull-trace-text"><i class="skull-swatch"></i><span></span></p>
      <p class="skull-empty">This slice is outside the cropped skull. Move toward the middle of the scan to see the model.</p>
      ${call('return','Return to landmark','pin')}
    </div>`;
  q('.skull-bar').innerHTML = `
    <div>${action('copy','Copy link to view')}${action('camera','Save image')}${action('expand','Expand view','expand',false)}</div>
    <div>${action('plus','Zoom in')}${action('minus','Zoom out')}${action('reset','Reset view')}${action('spin','Auto-rotate','spin',false)}</div>`;
  q('.skull-stage').insertAdjacentHTML('beforeend','<span class="skull-marker" aria-hidden="true" hidden></span><span class="skull-window" aria-hidden="true" hidden></span>');
  q('.skull-views').innerHTML = Object.keys(poses).map(key =>
    `<button type="button" data-pose="${key}" aria-pressed="false"><img width="112" height="112" alt="" src="${art(key)}" decoding="async"><span>${labels[key]}</span></button>`).join('');
  q('.skull-baseline').insertAdjacentHTML('beforeend','<span class="skull-angle" aria-hidden="true"></span>');
  q('.skull-cue').innerHTML = icon('drag') + 'Drag to rotate';
}

export function nameButton(b, text, glyph) {
  if (b.dataset.tip === text || b.querySelector('span')?.textContent === text) return;
  if (b.hasAttribute('data-tip')) {
    b.dataset.tip = text;
    b.setAttribute('aria-label',text);
    b.innerHTML = icon(glyph);
  } else b.innerHTML = icon(glyph)+'<span>'+text+'</span>';
}

export function describe(state) {
  if (state.mode === 'jaw') {
    if (state.detail === 'map') return 'Jaw MRI map. Teal near traces, ivory interpolated, amber beyond the scans.';
    if (state.detail === 'lower') return (state.fit==='earlier'?'Earlier':'Revised')+' lower jaw with'+(state.crowns?'':'out')+' illustrative teeth';
    return 'MRI-guided jaw and teeth · '+state.hinge+'° hinge';
  }
  if (state.mode === 'reveal' && state.view === 'window') return 'Window · Five Scans brain';
  if (state.mode === 'reveal' && state.view === 'glass') return `Glass · ${state.opacity}% opacity`;
  if (state.mode === 'reveal') return `Cutaway · ${state.open}% depth`;
  if (state.mode === 'mri') return `${state.contrast.toUpperCase()} · Axial ${state.slice} / 29${state.outline ? ' · Model outline' : ''}`;
  return labels[poseName(state)] || 'Rotated view';
}

export function reflect(ui) {
  const {state:s, root, q, guide, spinning, sweep, fallback} = ui;
  const button = k => q('[data-action="'+k+'"]');
  root.dataset.mode = s.mode;
  q('.skull-badge').textContent = s.mode === 'jaw' ? (s.detail === 'map' ? 'MRI map' : s.detail==='lower' ? (s.fit==='earlier'?'Earlier fit':'Revised fit') : 'Jaw model') : 'MRI estimate';
  root.toggleAttribute('data-fallback',fallback);
  for (const panel of root.querySelectorAll('[data-panel]')) panel.hidden = s.mode !== panel.dataset.panel;
  for (const b of root.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed',s[b.dataset.set] === b.dataset.value);
  const activePose = poseName(s);
  const isolated = s.mode === 'jaw' && s.detail !== 'full';
  for (const b of root.querySelectorAll('[data-pose]')) {
    const key=b.dataset.pose, img=b.querySelector('img');
    b.setAttribute('aria-pressed',!spinning && key === activePose);
    const src=art(key,s);
    if (img.getAttribute('src') !== src) img.src=src;
    const label=isolated && key === 'crown' ? 'Top' : labels[key];
    if (b.lastElementChild.textContent !== label) b.lastElementChild.textContent=label;
  }
  for (const input of root.querySelectorAll('[data-range]')) {
    const key = input.dataset.range;
    const v = s[key];
    const text = key === 'hinge' ? v+'°' : key === 'slice' ? v+' / 29' : key === 'open' || key === 'opacity' ? v+'%' : key === 'radius' ? (2*v)+'%' :
      v === 0 ? 'Center' : Math.abs(v)+'° '+(v<0?'left':'right');
    input.value = v;
    input.parentElement.querySelector('output').textContent = text;
    input.setAttribute('aria-valuetext',text);
  }
  const windowed = s.mode === 'reveal' && s.view === 'window';
  const glass = s.mode === 'reveal' && s.view === 'glass';
  q('.skull-opacity').hidden = q('[data-hint=glass]').hidden = button('fade').hidden = !glass;
  nameButton(button('fade'),s.opacity ? 'Hide skull' : 'Show skull','eye');
  q('.skull-radius').hidden = q('[data-hint=window]').hidden = button('center').hidden = !windowed;
  q('.skull-open').hidden = q('[data-hint=cut]').hidden = button('sweep').hidden = windowed || glass;
  q('.skull-window').hidden = !windowed;
  root.toggleAttribute('data-window',windowed);
  q('.skull-marker').toggleAttribute('data-space', ['eye','nasal','ear','opening'].includes(landmarks[guide]?.id));
  const projected = guide >= 0 && s.mode === 'mri';
  const trace = projected ? landmarks[guide].name+' · The blue ring marks the model point on the nearest slice.' :
    s.outline ? 'Gold traces the model on this slice. Both air and dense bone can look dark.' :
    'Outline hidden. Top view shows the full image with left and right marked.';
  if (q('.skull-trace-text span').textContent !== trace) q('.skull-trace-text span').textContent = trace;
  q('.skull-swatch').hidden = projected || !s.outline;
  button('return').hidden = !projected;
  button('downSlice').disabled = s.slice === 1;
  button('upSlice').disabled = s.slice === 29;
  button('plus').disabled = s.zoom >= 3.5;
  button('minus').disabled = s.zoom <= .65;
  button('outline').setAttribute('aria-pressed',s.outline);
  button('flat').setAttribute('aria-pressed',poseName(s) === 'crown');
  button('spin').setAttribute('aria-pressed',spinning);
  nameButton(button('spin'),spinning ? 'Pause rotation' : 'Auto-rotate',spinning ? 'pause' : 'spin');
  nameButton(button('movejaw'),sweep ? 'Pause jaw' : s.hinge >= 14 ? 'Close jaw' : 'Open jaw',sweep ? 'pause' : 'play');
  button('families').setAttribute('aria-pressed',s.color);
  q('.jaw-key').hidden = isolated || !s.color;
  q('.skull-hinge').hidden = button('movejaw').hidden = button('families').hidden = isolated || fallback;
  q('.jaw-history').hidden = s.detail !== 'lower';
  q('.jaw-legend').hidden = s.detail !== 'map';
  button('lowerTeeth').hidden = !isolated || fallback;
  button('lowerTeeth').setAttribute('aria-pressed',s.crowns);
  nameButton(button('lowerTeeth'),s.crowns ? 'Hide teeth' : 'Show teeth','eye');
  for (const tip of root.querySelectorAll('[data-jaw]')) tip.hidden = tip.dataset.jaw !== s.detail;
  nameButton(button('sweep'),sweep ? 'Pause cutaway' : 'Play cutaway',sweep ? 'pause' : 'play');
  nameButton(button('guide'),guide >= 0 ? 'Close landmarks' : 'Explore landmarks',guide >= 0 ? 'close' : 'pin');
  button('guide').setAttribute('aria-expanded',guide >= 0);
  q('.skull-guide').hidden = guide < 0 || projected;
  q('.skull-intro').hidden = guide >= 0;
  if (guide >= 0 && !projected) {
    const {name,text} = landmarks[guide];
    q('.skull-steps span').textContent = (guide+1)+' / '+landmarks.length;
    if (q('.skull-guide h2').textContent !== name) {
      q('.skull-guide h2').textContent = name;
      q('.skull-guide p').textContent = text;
    }
  }
  q('.skull-orientation').hidden = s.mode !== 'mri' || poseName(s) !== 'crown' || s.zoom > 1.04 || spinning;
  ui.canvas.setAttribute('aria-label','MRI skull estimate. '+describe(s)+(guide>=0 ? '. '+landmarks[guide].name : '')+(windowed ? '. Shift and arrow keys move the window.' : ''));
}
