import {lightSpecs,lightLink} from './light-geometry.js?v=1';
import {nativeScan,contrastNames,sliceSize} from './atlas-scans.js?v=2';
import {action,call,icon,segment,announce} from './studio-kit.js?v=2';

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const descriptions={
  t1:'T1 gives a clear outline of the anatomy. Fluid in the ventricles usually looks dark.',
  t2:'On T2, fluid usually appears bright. Look at the spaces near the center.',
  flair:'FLAIR suppresses much of the bright fluid signal seen on T2.',
  merge:'MERGE emphasizes local magnetic effects. Some veins and other structures appear dark.'
};
const choices=Object.entries(contrastNames).map(([key,title])=>`<option value="${key}">${title}</option>`).join('');
const selector=(side,title)=>`<label class="pair-select ${side}"><span>${title}</span><select data-which="${side}" aria-label="${title} MRI contrast">${choices}</select></label>`;
const marker=(letter,side)=>`<span class="match-letter ${side}">${letter}</span>`;

export function parsePair(fragment){
  const params=new URLSearchParams(fragment.split('?')[1]);
  const valid=key=>Object.hasOwn(contrastNames,key);
  const a=params.get('left'),b=params.get('right');
  const left=valid(a)?a:'t1';
  const right=valid(b)&&b!==left?b:left==='t2'?'t1':'t2';
  const pattern=['wipe','lens','color'].includes(params.get('view'))?params.get('view'):'wipe';
  return {left,right,pattern,z:clamp(Math.floor(Number(params.get('slice'))||16),1,29)-1};
}

// Public display grids increase right, anterior and superior. The two images use
// the original-slice convention: patient right at screen left, anterior up.
export function planePixels(source,z,exposure=1) {
  const output=new Uint8ClampedArray(sliceSize*4);
  const {data,window:[low,high]}=source;
  const scale=255*exposure/(high-low);
  for(let p=0,k=(z+1)*sliceSize-1;p<output.length;p+=4,k--){
    output[p]=output[p+1]=output[p+2]=(data[k]-low)*scale;
    output[p+3]=255;
  }
  return output;
}

export function dualColor(a,b) {
  const out=new Uint8ClampedArray(a.length);
  for(let i=0;i<out.length;i+=4){
    // Shared intensity is gray. Cyan is stronger in A, coral in B.
    out[i]=b[i];out[i+1]=.83*a[i]+.17*b[i];out[i+2]=.62*a[i]+.38*b[i];out[i+3]=255;
  }
  return out;
}

export class Compare {
  constructor(root){
    this.root=root;this.q=selector=>root.querySelector(selector);
    this.events=new AbortController();
    this.version=0;this.fraction=.5;this.y=.5;this.exposure=1.1;
    this.radius=.217;this.suspended=false;
    this.a=document.createElement('canvas');this.b=document.createElement('canvas');
    this.mixed=document.createElement('canvas');
    for(const canvas of [this.a,this.b,this.mixed])canvas.width=canvas.height=512;
    this.build();
    this.listen();
  }
  build(){
    this.root.innerHTML=`<div class="pair-view">
      <div class="pair-stage">
        <div class="pair-frame">
          <canvas width="1024" height="1024" tabindex="0" role="img" aria-label="Compare two MRI sequences"></canvas>
          ${marker('R','west')}${marker('L','east')}${marker('A','north')}${marker('P','south')}
          <span class="pair-tag left"></span><span class="pair-tag right"></span>
          <div class="pair-status" role="status"><span>Preparing both images…</span>${call('retry','Retry','reset')}</div>
        </div>
        <div class="pair-bar">${action('prev','Previous plane','left')}
          <input type="range" min="1" max="29" value="16" step="1" aria-label="Axial slice number">
          ${action('next','Next plane')}<output>16 / 29</output>
        </div>
      </div>
      <div class="pair-tools">
        <div class="pair-name"><h2>One slice, two contrasts</h2>${action('swap','Swap images')}</div>
        <div class="pair-selects">${selector('left','A')}${selector('right','B')}</div>
        ${segment('pattern','Comparison method',[['wipe','Swipe'],['lens','Lens'],['color','Two-tone']])}
        <p class="pair-instructions"></p>
        <div class="studio-range">
          <label for="pair-light">Brightness<output></output></label>
          <input id="pair-light" type="range" min="60" max="180" step="5" value="110">
        </div>
        <div class="pair-foot">${call('reset','Reset','reset')}${call('save','Save PNG','camera')}</div>
        <div class="pair-notes"></div>
        <div class="pair-print">
          <span>${icon('star')} Light print</span>
          <a></a><a></a>
        </div>
        <a href="#layers" class="pair-back">${icon('cube')} <span>Open this slice in 3D</span> ${icon('right')}</a>
      </div>
    </div>
    <p class="pair-method">The two images use the same axial grid. The top points toward the front. Anatomical right is on the left. Slight motion between sequences can shift an edge. Brightness values depend on the scan and the display window.</p>`;
    this.frame=this.q('canvas');
    this.ctx=this.frame.getContext('2d',{alpha:false});
    this.slider=this.q('.pair-bar input');
  }
  on(el,event,listener){
    el.addEventListener(event,listener,{signal:this.events.signal});
  }
  listen(){
    this.on(this.root,'change',e=>{
      const side=e.target.dataset.which;
      if(!side)return;
      const key=e.target.value,other=side==='left'?'right':'left';
      if(key===this[other])this[other]=this[side];
      this[side]=key;this.load();
    });
    this.on(this.root,'click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(b.dataset.set==='pattern'){
        this.pattern=b.dataset.value;
        this.fraction=this.y=.5;this.paint();this.refresh();
        return;
      }
      switch(b.dataset.action){
        case 'swap':[this.left,this.right]=[this.right,this.left];this.load();break;
        case 'prev':this.step(-1);break;
        case 'next':this.step(1);break;
        case 'save':this.save();break;
        case 'retry':this.load();break;
        case 'reset':this.exposure=1.1;this.route('contrast');break;
      }
    });
    this.on(this.slider,'input',()=>{this.z=+this.slider.value-1;this.render()});
    this.on(this.q('#pair-light'),'input',e=>{this.exposure=+e.target.value*.01;this.render()});
    const point=e=>{
      const box=this.frame.getBoundingClientRect();
      this.fraction=clamp((e.clientX-box.left)/box.width,0,1);
      this.y=clamp((e.clientY-box.top)/box.height,0,1);
      this.paint();
    };
    this.on(this.frame,'pointerdown',e=>{
      if(e.button!==0||this.pattern==='color')return;
      this.frame.setPointerCapture(e.pointerId);this.frame.focus({preventScroll:true});point(e);
    });
    this.on(this.frame,'pointermove',e=>{
      if(this.frame.hasPointerCapture(e.pointerId)||this.pattern==='lens'&&e.pointerType==='mouse')point(e);
    });
    this.on(this.frame,'keydown',e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        this.fraction=clamp(this.fraction+(e.key==='ArrowLeft'?-.04:.04),0,1);this.paint();
      }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        const sign=e.key==='ArrowUp'?-1:1;
        if(this.pattern==='lens'){this.y=clamp(this.y+sign*.04,0,1);this.paint()}
        else this.step(-sign);
      }else if(e.key==='Home'){this.fraction=this.y=.5;this.paint()}
      else return;
      e.preventDefault();
    });

  }
  route(fragment) {
    Object.assign(this,parsePair(fragment));
    this.fraction=this.y=.5;
    this.load();
  }
  step(delta){this.z=clamp(this.z+delta,0,28);this.render()}
  refresh(){
    const q=this.q;
    const a=contrastNames[this.left],b=contrastNames[this.right];
    q('[data-which=left]').value=this.left;q('[data-which=right]').value=this.right;
    q('.pair-tag.left').textContent='A   '+a;
    q('.pair-tag.right').textContent='B   '+b;
    const help={
      wipe:'Drag the divider or use the left and right arrow keys. Each side shows a different contrast at this level.',
      lens:'Move the circular lens across the image or use the arrow keys. The lens shows B inside A at the same scale.',
      color:'Cyan shows where A looks brighter. Coral shows where B looks brighter. Similar brightness appears gray.'
    };
    q('.pair-instructions').textContent=help[this.pattern];
    this.frame.style.cursor={lens:'crosshair',wipe:'ew-resize',color:'default'}[this.pattern];
    this.frame.setAttribute('aria-label',a+' and '+b+', axial slice '+(this.z+1)+' of 29. '+help[this.pattern]);
    this.frame.style.touchAction=this.pattern==='color'?'pan-y':'none';
    this.slider.value=this.z+1;
    q('.pair-bar output').textContent=(this.z+1)+' / 29';
    q('[data-action=prev]').disabled=!this.z;
    q('[data-action=next]').disabled=this.z===28;
    q('#pair-light').value=Math.round(this.exposure*100);
    q('.studio-range output').textContent=Math.round(this.exposure*100)+'%';
    for(const btn of this.root.querySelectorAll('[data-set=pattern]'))btn.setAttribute('aria-pressed',btn.dataset.value===this.pattern);
    const slice=this.z+1;
    const print=q('.pair-print');
    const sides=[this.left,this.right];
    print.hidden=!this.ready||sides.some(id=>slice<lightSpecs[id].first||slice>lightSpecs[id].last);
    print.querySelectorAll('a').forEach((link,i)=>{
      if(print.hidden){link.removeAttribute('href');return}
      const key=sides[i],title=contrastNames[key];
      link.textContent=title+' ↗';
      link.href=lightLink({key,slice});
      link.setAttribute('aria-label','Make a light print of '+title+' slice '+slice);
    });
    const key=[this.left,this.right].find(k=>k==='t1'||k==='t2');
    q('.pair-back').hidden=!key||this.z<4||this.z>25;
    q('.pair-back').href='#layers?contrast='+key+'&slice='+(this.z+1);
    q('.pair-back span').textContent='Open '+contrastNames[key]+' slice '+(this.z+1)+' in 3D';
    if(!this.suspended&&location.hash.startsWith('#contrast')){
      history.replaceState(null,'','#contrast?left='+this.left+'&right='+this.right+'&slice='+(this.z+1)+'&view='+this.pattern);
    }
  }
  async load(){
    const version=++this.version;
    this.ready=false;this.refresh();
    this.q('.pair-notes').innerHTML=`<p>${descriptions[this.left]}</p><p>${descriptions[this.right]}</p>`;
    const status=this.q('.pair-status');
    status.hidden=false;status.querySelector('span').textContent='Preparing both images…';
    status.querySelector('button').hidden=true;
    this.q('[data-action=save]').disabled=true;
    try{
      const images=await Promise.all([nativeScan(this.left),nativeScan(this.right)]);
      if(version!==this.version)return;
      this.images=images;this.ready=true;this.render();
      status.hidden=true;
      this.q('[data-action=save]').disabled=false;
    }catch{
      if(version!==this.version)return;
      this.ready=false;
      status.querySelector('span').textContent='The matched images could not load.';
      status.querySelector('button').hidden=false;
    }
  }
  render(){
    this.refresh();if(!this.ready)return;
    const buffers=this.images.map(source=>planePixels(source,this.z,this.exposure));
    const frames=[this.a,this.b,this.mixed];
    buffers.push(dualColor(...buffers));
    buffers.forEach((pixels,i)=>frames[i].getContext('2d').putImageData(new ImageData(pixels,512,512),0,0));
    this.paint();
  }
  paint(){
    if(!this.ready||this.suspended)return;
    const ctx=this.ctx, size=this.frame.width,x=size*this.fraction,y=size*this.y;
    ctx.fillStyle='black';ctx.fillRect(0,0,size,size);
    if(this.pattern==='color'){ctx.drawImage(this.mixed,0,0,size,size);return}
    ctx.drawImage(this.a,0,0,size,size);
    ctx.save();ctx.strokeStyle='#f6faff';ctx.lineWidth=3;
    ctx.beginPath();
    if(this.pattern==='lens')ctx.arc(x,y,this.radius*size,0,Math.PI*2);
    else ctx.rect(x,0,size-x,size);
    ctx.clip();ctx.drawImage(this.b,0,0,size,size);ctx.restore();
    ctx.lineWidth=2.5;ctx.strokeStyle='#f2f6ff';ctx.shadowColor='#00122c';ctx.shadowBlur=7;
    if(this.pattern==='lens')ctx.stroke();
    else{
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,size);ctx.stroke();
      const p=size*.795;
      ctx.fillStyle='#101f37';ctx.beginPath();ctx.arc(x,p,31,0,2*Math.PI);ctx.fill();ctx.stroke();
      ctx.beginPath();
      for(const dir of [-1,1]){
        ctx.moveTo(x+dir*7,p-10);ctx.lineTo(x+dir*17,p);ctx.lineTo(x+dir*7,p+10);
      }
      ctx.stroke();
    }
    ctx.shadowBlur=0;ctx.shadowColor='transparent';
  }
  save(){
    if(!this.ready)return;
    const out=document.createElement('canvas');
    out.width=1120;out.height=1184;
    const c=out.getContext('2d');
    c.fillStyle='#06101f';c.fillRect(0,0,out.width,out.height);
    c.drawImage(this.frame,48,48);
    c.font='600 24px "DM Sans",sans-serif';c.textAlign='center';c.fillStyle='#eff5ff';
    for(const [letter,x,y] of [['R',24,567],['L',1096,567],['A',560,33],['P',560,1105]])c.fillText(letter,x,y);
    const [a,b]=[this.left,this.right].map(key=>contrastNames[key]);
    const line=this.pattern==='color'?a+' (cyan)  /  '+b+' (coral)':this.pattern==='lens'?a+'  /  '+b+' (lens)':a+' (left)  /  '+b+' (right)';
    c.fillText(line+'     ·     Axial slice '+(this.z+1)+' of 29',560,1152);
    const name='contrast-'+this.left+'-'+this.right+'-'+(this.z+1)+'.png';
    out.toBlob(blob=>{
      if(!blob){announce('The image could not be saved.');return}
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);link.download=name;link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    });
  }
  resume(){this.suspended=false}
  suspend(){this.suspended=true}
  destroy(){this.version++;this.events.abort();this.images=null}
}
