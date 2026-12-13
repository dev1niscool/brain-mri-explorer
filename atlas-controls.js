import {action,call,icon,segment} from './studio-kit.js?v=2';
import {modes,structures,sceneRoutes,regionFromSlug} from './atlas-regions.js?v=2';

function range(id,label,min,max){
  return `<div class="studio-range">
    <label for="atlas-${id}">${label}<output id="read-${id}"></output></label>
    <input type="range" id="atlas-${id}" data-input="${id}" min="${min}" max="${max}" step="1">
  </div>`;
}
const contrast=()=>segment('key','MRI contrast',[['t1','T1'],['t2','T2']]);
const link=(href,title,glyph='right')=>`<a class="studio-action" href="${href}">${icon(glyph)}<span>${title}</span></a>`;
const stat=(name,number)=>`<div><dt>${name}</dt><dd>${number}</dd></div>`;
const angleNames=[['default','Oblique'],['left','Left'],['right','Right'],['front','Front'],['back','Back'],['top','Top'],['base','Base']];

export function mount(root) {
  const q=x=>root.querySelector(x);
  q('.scene-strip').innerHTML=modes.map(([id,label],i)=>
    `<a href="#${sceneRoutes[i]}" data-scene="${id}"><img width="66" height="54" src="./public/data/atlas/${id}.webp" alt=""><span>${label}</span></a>`).join('');
  q('.atlas-camera').innerHTML=action('copy','Copy link to view')+action('camera','Make a wallpaper')+action('expand','Expand view',undefined,false);
  q('.atlas-zoom').innerHTML=action('plus','Zoom in')+action('minus','Zoom out')+action('reset','Reset view')+action('spin','Auto-rotate',undefined,false);
  q('.atlas-direction').innerHTML=`<canvas width="190" height="190" aria-hidden="true"></canvas>
    <span>Camera</span><select aria-label="Camera angle">
      ${angleNames.map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}
    </select>`;
  q('.atlas-tour-button').innerHTML=call('tour','Play tour','play','studio-tour')+
    `<button type="button" class="atlas-replay studio-action" data-project-film title="Replay the opening with sound" aria-label="Replay the opening with sound">${icon('sound')}<span>Film</span></button>`+
    `<a class="method-link" href="#atlas-notes" aria-label="How the atlas works" title="How the atlas works">${icon('help')}</a>`;
  q('.atlas-controls').innerHTML=`
    <div data-panel="surface" class="atlas-options">
      ${segment('source','Surface source',[['surface','Five scans'],['print','Brain2Print']])}
      <dl class="atlas-facts"></dl>
      ${call('reveal','Whole surface','brain','shutter-toggle')}
      <div class="atlas-scene-link">${link('#anatomy','Explore inside','cube')}</div>
    </div>
    <div data-panel="anatomy" class="atlas-options" hidden>
      <label class="atlas-region"><i></i><select aria-label="Choose a structure" id="atlas-region">${structures.map(r=>`<option value="${r.slug}">${r.name}</option>`).join('')}</select></label>
      <p class="atlas-blurb"></p>
      <div class="atlas-quantities"></div>
      ${range('separate','Separation',0,100)}
      <div class="anatomy-options">${call('isolate','Isolate','focus')}${call('shell','Outer shell','eye')}</div>
      ${call('inspect','See on MRI','scan','studio-highlight')}
    </div>
    <div data-panel="layers" class="atlas-options" hidden>
      ${contrast()}
      ${range('slice','Axial slice',5,26)}
      ${segment('spread','Slice arrangement',[['false','Cutaway'],['true','Separate']])}
      <div class="anatomy-options">${call('sweep','Play stack','play')}${call('top','From top','globe')}</div>
      ${call('compare','Compare on MRI','scan','studio-highlight')}
    </div>
    <div data-panel="signal" class="atlas-options" hidden>
      ${contrast()}
      <div class="signal-meter" aria-hidden="true">${Array.from({length:22},()=>'<i></i>').join('')}</div>
      ${range('level','Light plane',5,26)}
      ${call('listen','Play the scan','sound','studio-highlight')}
      ${segment('palette','Point colors',[[0,'Nebula'],[1,'Aurora']])}
      <p class="atlas-blurb">Brightness sets the melody. Slice area sets the bass. The sound is generated here from the image.</p>
    </div>
    <div data-panel="agreement" class="atlas-options" hidden>
      <div class="atlas-legend">
        <span>Largest edge offset</span>
        <div class="legend-fill"></div>
        <div><span>≤0.5</span><span>1.3</span><span>2</span><span>≥3 mm</span></div>
      </div>
      <output class="edge-value" aria-live="polite">Pick a point on the brain</output>
      <p class="atlas-blurb">Warmer colors mark places where at least one estimated tissue edge lies farther from this surface.</p>
      ${link('#atlas-notes','How to read the map','book')}
    </div>`;
  q('[data-action="inspect"]').setAttribute('aria-haspopup','dialog');
  q('.atlas-now').innerHTML=`<div class="atlas-subtitle"><b></b><span></span></div>
    <div class="tour-nav">${action('pauseTour','Pause tour','pause')}
      <input type="range" aria-label="Tour position" min="0" max="360" step="1" value="0">
      <output>0:00</output>${action('endTour','Exit tour','close')}</div>`;
}

export function controls(root,state,exhibit){
  const q=x=>root.querySelector(x);
  const {mode,source,separate,isolate,shell,region,key}=state;
  root.dataset.mode=mode;
  const idx=modes.findIndex(row=>row[0]===mode);
  q('#interactive-brain').textContent=modes[idx][1];
  q('#scene-summary').textContent=mode==='surface'&&source==='print'?
    'The original single-scan model used for the full-detail STL. Some upper tissue is missing.':modes[idx][2];
  const cues={anatomy:'Pick a structure',layers:'Move the slice',agreement:'Pick a point',signal:'Try sound'};
  if(mode==='surface'&&source==='surface')cues.surface='Slide to reveal';
  q('.atlas-cue').innerHTML=icon('drag')+'Drag to rotate <i></i> '+(cues[mode]||'Pinch or scroll to zoom');
  q('#atlas-canvas').setAttribute('aria-label',modes[idx][1]+'. '+modes[idx][2]+' Drag or use the arrow keys to rotate. Use plus and minus to zoom.');
  for(const b of root.querySelectorAll('[data-scene]')){
    if(b.dataset.scene===mode)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  }
  for(const panel of root.querySelectorAll('[data-panel]'))panel.hidden=panel.dataset.panel!==mode;
  for(const b of root.querySelectorAll('[data-set]')){
    b.setAttribute('aria-pressed',b.dataset.value===String(state[b.dataset.set]));
  }
  q('.atlas-direction option[value="base"]').disabled=mode==='layers';
  q('.atlas-pin').hidden=true;
  q('.scene-strip').style.setProperty('--selection',idx);
  if(mode==='surface'){
    const mesh=exhibit.data[source][0];
    const dims=mesh.max.map((v,i)=>Math.round(v-mesh.min[i]));
    q('.atlas-facts').innerHTML=stat('Triangles',(mesh.indices.length/3).toLocaleString('en-US'))+
      stat('Size',dims.join(' × ')+' mm');
    q('.atlas-scene-link').innerHTML=source==='print'?link('#print','Open print lab','cube'):link('#anatomy','Explore inside','cube');
  } else if(mode==='anatomy'){
    const part=regionFromSlug(region);
    q('#atlas-region').value=region;
    root.style.setProperty('--part',part.color);
    q('[data-panel="anatomy"] .atlas-blurb').textContent=part.description;
    const values=exhibit.records.find(r=>r.label===part.label);
    q('.atlas-quantities').innerHTML=`<span>T1 <b>${values.t1.total.toFixed(1)} mL</b></span><span>T2 <b>${values.t2.total.toFixed(1)} mL</b></span>`;
    q('[data-action="isolate"]').setAttribute('aria-pressed',isolate);
    q('[data-action="isolate"] span').textContent=isolate?'Show all':'Isolate';
    q('[data-action="shell"]').disabled=isolate||part.outer;
    q('[data-action="shell"]').setAttribute('aria-pressed',shell&&!isolate&&!part.outer);
    q('[data-action="isolate"]').disabled=part.outer;
  } else if(mode==='signal'){
    const score=exhibit.sources[key].score;
    root.querySelectorAll('.signal-meter i').forEach((v,i)=>v.style.height=(9+91*score[i+4].area)+'%');
  }
  q('.atlas-distance').hidden=true;
  q('.edge-value').textContent='Pick a point on the brain';
  updatePosition(root,state);
}

export function updatePosition(root,state){
  const set=(id,n,value)=>{
    const input=root.querySelector('#atlas-'+id);
    input.value=n;
    root.querySelector('#read-'+id).textContent=value;
    input.setAttribute('aria-valuetext',value);
  };
  if(state.mode==='anatomy'){
    const pct=Math.round(state.separate*100);
    set('separate',pct,pct?pct+'%':'In place');
  } else if(state.mode==='layers'){
    set('slice',state.slice+1,(state.slice+1)+' / 29');
  } else if(state.mode==='signal'){
    const pos=Math.round(state.level);
    set('level',pos+1,(pos+1)+' / 29');
    root.querySelectorAll('.signal-meter i').forEach((v,i)=>v.classList.toggle('lit',i+4===pos));
  }
}

export function instrument(root,cam){
  const q=x=>root.querySelector(x);
  const el=q('.atlas-direction canvas'),ctx=el.getContext('2d');
  if(!ctx)return;
  ctx.setTransform(2,0,0,2,95,95);
  ctx.clearRect(-48,-48,96,96);
  ctx.lineWidth=1.35;ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='600 11px "DM Sans",sans-serif';
  const arms=[];
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    const z=cam.w[axis]*sign;
    const color=['#ff9db5','#75e0d6','#a8bfff'][axis];
    const label=(sign===1?'RAS':'LPI')[axis];
    arms.push({x:cam.u[axis]*sign,y:-cam.v[axis]*sign,z,label,color});
  }
  for(const {x,y,z,label,color} of arms.sort((a,b)=>a.z-b.z)){
    if(z<-.935)continue;
    ctx.globalAlpha=z<-.11?.4:.86;
    ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(x*24,y*24);ctx.stroke();
    ctx.fillStyle=color;ctx.fillText(label,x*34,y*34);
  }
  ctx.globalAlpha=1;
  const scale=q('.atlas-scale'),px=cam.size*q('.atlas-viewport').clientWidth/cam.width;
  const unit=px>7?10:px<1.55?50:20;
  scale.querySelector('div').style.width=unit*px+'px';
  scale.querySelector('span').textContent=unit+' mm';
}
