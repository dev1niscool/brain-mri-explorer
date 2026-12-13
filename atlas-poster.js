// Render a clean high-resolution print from the live 3D scene. No screenshot,
// filenames or page content are imported into the composition.
import {Exhibit} from './atlas-scene.js?v=3';
import {regionFromSlug,modes} from './atlas-regions.js?v=3';
import {icon,call,segment,announce} from './studio-kit.js?v=2';

const formats={desktop:[3200,1800],phone:[1440,3120],square:[2400,2400]};
function caption(s){
  switch(s.mode){
    case 'surface':return [s.source==='print'?'Brain2Print':'Surface',s.source==='print'?'AXIAL T1':'FIVE MRI SERIES'];
    case 'split':{
      const title=s.side==='both'?'Hemispheres':s.side==='left'?'Left hemisphere':'Right hemisphere';
      const slices=(s.side==='both'?[13-s.depth,13+s.depth]:[13+(s.side==='left'?-1:1)*s.depth]).join(' + ');
      return [title,s.splitType==='mri'?'T1   /   SAGITTAL   '+slices:
        s.splitType==='relief'?'SURFACE RELIEF   /   FIVE MRI SERIES':'CEREBRUM   /   FIVE MRI SERIES'];
    }
    case 'anatomy':return [regionFromSlug(s.region).name,'T1   /   ESTIMATED ANATOMY'];
    case 'ripple':return ['Ripple','SURFACE '+Math.round(s.trace.distance)+' mm   /   DIRECT '+Math.round(s.trace.direct)+' mm'];
    case 'agreement':return ['Edge map','FIVE TISSUE ESTIMATES'];
    case 'signal':return ['Signal',s.key.toUpperCase()+'   /   LIGHT STUDY'];
    case 'layers':return [s.spread?'Slice stack':'Cutaway',s.key.toUpperCase()+'   /   AXIAL   '+(s.slice+1)];
  }
}
function backdrop(ctx,w,h,x,y,d,theme){
  const paper=theme==='paper';
  const bg=ctx.createRadialGradient(x,y,0,x,y,d*.95);
  bg.addColorStop(0,paper?'#fffdf6':'#1e4268');
  bg.addColorStop(.6,paper?'#f4efe8':'#0a1c35');
  bg.addColorStop(1,paper?'#eee8de':'#050d1d');
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  ctx.save();
  ctx.translate(x,y);
  ctx.strokeStyle=paper?'rgba(52,70,83,.19)':'rgba(171,206,255,.23)';
  ctx.lineWidth=Math.max(.75,d*.00055);
  for(const radius of [.41,.48]){
    ctx.beginPath();ctx.arc(0,0,radius*d,0,Math.PI*2);ctx.stroke();
  }
  ctx.beginPath();
  for(let i=0;i<180;i++){
    const a=i*Math.PI/90,cos=Math.cos(a)*d,sin=Math.sin(a)*d;
    const length=i%5===0?.014:.005;
    ctx.moveTo(cos*.48,sin*.48);ctx.lineTo(cos*(.48-length),sin*(.48-length));
  }
  ctx.stroke();
  ctx.fillStyle=paper?'#44597640':'#bddaff54';
  const gap=d/25;
  for(let i=-16;i<=16;i++)for(let j=-16;j<=16;j++){
    if(Math.hypot(i,j)<12||Math.hypot(i,j)>16.5)continue;
    ctx.fillRect(i*gap,j*gap,d*.00136,d*.00136);
  }
  ctx.restore();
}
export function compose(out,view,state,cam,settings) {
  const {format,theme,labels}=settings;
  const [w,h]=formats[format]||settings.dimensions;
  const width=h<=w?h:w;
  const landscape=w>h*1.3;
  const ctx=out.getContext('2d');
  out.width=w;out.height=h;
  const text=labels&&theme!=='clear';
  const d=width*(format==='phone'?.97:text&&landscape?.86:.83);
  const cx=landscape&&text?w*.672:w*.5;
  const cy=landscape?h*.5:format==='phone'?h*.51:text?h*.45:h*.5;
  if(theme!=='clear')backdrop(ctx,w,h,cx,cy,d,theme);

  // Rasterize directly at the output pixel density. Framing always fits a whole view.
  const size=Math.min(2176,Math.ceil(d));
  view.canvas.width=size;view.canvas.height=size;
  view.draw(state,{...cam,zoom:1});
  ctx.drawImage(view.canvas,cx-d*.5,cy-d*.5,d,d);
  if(!text)return;
  const [title,note]=settings.caption||caption(state);
  const dark=theme==='paper';
  const accent=dark?'#a34962':'#ffb5c8';
  const ink=dark?'#12253a':'#f2f7ff';
  const soft=dark?'#465d78':'#afc9ea';
  const x=landscape?w*.068:w*.09;
  const y=landscape?h*.50:format==='phone'?h*.81:h*.897;
  const sizeMax=landscape?w*.298:w*.82;
  ctx.textAlign=landscape?'left':'center';ctx.textBaseline='middle';
  const tx=landscape?x:w*.5;
  ctx.font='650 '+width*.03+'px "Space Grotesk",sans-serif';
  ctx.fillStyle=accent;
  ctx.fillText('insideDevin',tx,y-width*(landscape?.126:.084));
  const pt=width*(landscape?.099:.061);
  ctx.font='600 '+pt+'px "Space Grotesk",sans-serif';
  const widthRatio=Math.min(1,sizeMax/ctx.measureText(title).width);
  ctx.font='600 '+pt*widthRatio+'px "Space Grotesk",sans-serif';
  ctx.fillStyle=ink;
  ctx.fillText(title,tx,y);
  ctx.font='500 '+width*.0185+'px monospace';
  ctx.fillStyle=soft;
  ctx.fillText(note,tx,y+width*(landscape?.119:.078),sizeMax);
}
export function openPoster(exhibit,state,cam){
  const dialog=document.createElement('dialog');
  const settings={format:matchMedia('(max-width:600px)').matches?'phone':'desktop',theme:'midnight',labels:true};
  dialog.className='poster-dialog';
  dialog.setAttribute('aria-labelledby','poster-title');
  dialog.innerHTML=`<div class="poster-header"><h2 id="poster-title">Make a wallpaper</h2><button type="button" aria-label="Close" autofocus>${icon('close')}</button></div>
    <div class="poster-grid"><div class="poster-preview"><canvas aria-label="Wallpaper preview" role="img"></canvas></div>
    <div class="poster-controls">
      <div><h3>Format</h3>${segment('format','Image size',[['desktop','Desktop'],['phone','Phone'],['square','Square']])}</div>
      <div><h3>Backdrop</h3>${segment('theme','Backdrop',[['midnight','Navy'],['paper','Paper'],['clear','Clear']])}</div>
      <label><input type="checkbox" checked> Include title</label>
      <div class="poster-save">${call('save','Save PNG','down','studio-highlight')}
        <p role="status"></p></div>
    </div></div>`;
  const output=dialog.querySelector('canvas');
  const save=dialog.querySelector('[data-action=save]');
  const label=dialog.querySelector('input');
  const status=dialog.querySelector('[role=status]');
  const view=new Exhibit(document.createElement('canvas'));
  view.data=exhibit.data;view.sources=exhibit.sources;view.ripple=exhibit.ripple;
  document.body.append(dialog);
  dialog.showModal();
  let queued;
  function update(){
    dialog.querySelectorAll('[data-set]').forEach(button=>{
      button.setAttribute('aria-pressed',settings[button.dataset.set]===button.dataset.value);
      // Additive points are calibrated for a dark field.
      button.disabled=state.mode==='signal'&&button.dataset.value==='paper';
    });
    label.disabled=settings.theme==='clear';label.checked=settings.labels&&!label.disabled;
    save.disabled=true;status.textContent='Rendering…';
    cancelAnimationFrame(queued);
    queued=requestAnimationFrame(()=>{
      try{
        compose(output,view,state,cam,settings);
        status.textContent=formats[settings.format].join(' × ')+' px'+(settings.theme==='clear'?' · Transparent':'');
        save.disabled=false;
      }catch(error){
        console.error('Export unavailable',error);
        status.textContent='Could not render at this size.';
      }
    });
  }
  label.onchange=()=>{settings.labels=label.checked;update()};
  dialog.querySelector('.poster-header button').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('[data-set]');
    if(b){settings[b.dataset.set]=b.dataset.value;update()}
    if(e.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    }
  });
  save.onclick=()=>{
    save.disabled=true;
    const file='mri-'+state.mode+'-'+settings.format+'.png';
    output.toBlob(blob=>{
      save.disabled=false;
      if(!blob){announce('Could not save the PNG.');return}
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);link.download=file;link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    },'image/png');
  };
  dialog.addEventListener('close',()=>{
    cancelAnimationFrame(queued);
    view.renderer.release();
    view.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    dialog.remove();
  },{once:true});
  update();
}
