import {maskedScan,nativeScan,sliceSize} from './atlas-scans.js?v=2';
import {action,call,icon} from './studio-kit.js?v=2';

const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
const pink='#ffacbe';

// Walk all exposed pixel edges, including disconnected islands. Only the
// drawing uses paths. Areas come from the full, filled mask in maskedScan().
function outline(texture,z,width,height,bounds) {
  const start=2*z*sliceSize+1, stride=width+1;
  const edges=new Map();
  function add(a,b) {
    if(edges.has(a))edges.get(a).push(b);
    else edges.set(a,[b]);
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=start+2*(y*width+x);
    if(!texture[i])continue;
    bounds.left=Math.min(bounds.left,x);
    bounds.right=Math.max(bounds.right,x+1);
    bounds.top=Math.min(bounds.top,y);
    bounds.bottom=Math.max(bounds.bottom,y+1);
    const p=y*stride+x;
    if(!y||!texture[i-2*width])add(p,p+1);
    if(x===width-1||!texture[i+2])add(p+1,p+1+stride);
    if(y===height-1||!texture[i+2*width])add(p+1+stride,p+stride);
    if(!x||!texture[i-2])add(p+stride,p);
  }
  const path=new Path2D();
  for(const first of edges.keys()){
    let p=first;
    path.moveTo(p%stride,Math.floor(p/stride));
    do {
      const links=edges.get(p),next=links.pop();
      if(!links.length)edges.delete(p);
      p=next;
      path.lineTo(p%stride,Math.floor(p/stride));
    }while(p!==first);
    path.closePath();
  }
  return path;
}

function profileData({score,texture},{dims,spacing}) {
  const [width,height]=dims,[dx,dy,dz]=spacing;
  const levels=[],bounds={left:width,right:0,top:height,bottom:0};
  score.forEach(({count},z)=>{
    if(!count)return;
    const path=outline(texture,z,width,height,bounds);
    levels.push({z,n:z+1,count,area:count*dx*dy/100,path});
  });
  if(!levels.length)throw new Error('No intersecting slices');
  // Fit every image to one frame, even where the outline shrinks to a point.
  const crop={
    cx:(bounds.left+bounds.right)/2,cy:(bounds.top+bounds.bottom)/2,
    width:bounds.right-bounds.left,height:bounds.bottom-bounds.top
  };
  // Orthographic projection onto a slightly elevated side view. Use the
  // native through-plane spacing and project every layer at the same angle.
  const tilt=.22,step=dz/dx*Math.cos(tilt);
  const projection=new DOMMatrix().scale(-1,-Math.sin(tilt)).rotate(-72).translate(-crop.cx,-crop.cy);
  for(const level of levels){
    level.side=new Path2D();
    level.side.addPath(level.path,projection);
  }
  const peak=levels.reduce((a,b)=>a.count>b.count?a:b);
  return {levels,peak,crop,projection,step,dx,width,height,texture,total:score.length};
}

// The windowed T1 signal and occupancy bytes are interleaved on the same grid.
function paintPlane(image,texture,z){
  const start=z*sliceSize*2;
  for(let k=start,j=0;j<image.data.length;j+=4,k+=2){
    image.data[j]=image.data[j+1]=image.data[j+2]=texture[k];
    image.data[j+3]=texture[k+1];
  }
}

export class SectionProfile {
  constructor(root){
    this.root=root;
    this.q=selector=>root.querySelector(selector);
    this.q('.profile-status button').addEventListener('click',()=>this.load());
    this.load();
  }

  async load(){
    const status=this.q('.profile-status');
    status.querySelector('button').hidden=true;
    status.querySelector('span').textContent='Tracing the cross-sections…';
    this.root.setAttribute('aria-busy','true');
    try{
      const sources=await Promise.all([maskedScan('t1'),nativeScan('t1')]);
      this.data=profileData(...sources);
      const plane=document.createElement('canvas');
      plane.width=this.data.width;plane.height=this.data.height;
      this.plane=plane.getContext('2d');
      this.image=this.plane.createImageData(plane.width,plane.height);
      this.mount();
    }catch{
      this.root.replaceChildren(status);
      status.querySelector('span').textContent='The axial sections could not load.';
      status.querySelector('button').hidden=false;
    }finally{
      this.root.setAttribute('aria-busy','false');
    }
  }

  mount(){
    const {levels,peak,total}=this.data;
    const first=levels[0].n,last=levels.at(-1).n;
    const ceiling=Math.ceil(peak.area/50)*50;
    const marks=Array.from({length:5},(_,i)=>`<span style="bottom:${i*25}%"><b>${i*ceiling/4}</b></span>`);
    const bars=levels.map(({area,n},i)=>{
      const tick=n===first||n===last||n%5===0&&last-n>2;
      return `<div class="profile-bar" aria-hidden="true" style="--i:${i};--area:${100*area/ceiling}%">
        <i></i><span>${tick?n:''}</span></div>`;
    });
    this.root.innerHTML=`
      <figure class="profile-stage">
        <div class="profile-labels"><span>Five-scan surface</span><span>Axial T1 · <b></b> / ${total}</span></div>
        <div class="profile-display">
          <canvas role="img"></canvas>
          <div class="profile-sweep" aria-hidden="true"></div>
        </div>
        <figcaption><span><svg class="ui-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M10 2v16M6 6l4-4 4 4M6 14l4 4 4-4"/></svg> Drag the stack</span><span class="profile-ruler"><i></i> 2 cm</span></figcaption>
      </figure>
      <div class="profile-instrument">
        <h2>Cross-section area</h2>
        <div class="profile-reading"><strong><span></span> <small>cm²</small></strong><div><span></span><span></span></div></div>
        <div class="profile-chart">
          <div class="profile-grid" aria-hidden="true">${marks.join('')}</div>
          <div class="profile-plot" role="slider" tabindex="0" aria-label="Axial T1 slice"
            aria-valuemin="${first}" aria-valuemax="${last}" aria-describedby="profile-description">
            ${bars.join('')}
          </div>
        </div>
        <div class="profile-transport">
          ${call('play','Play','play','pt-play')}
          <div class="profile-step">${action('prev','Previous slice','left')}<span></span>${action('next','Next slice')}</div>
          <button type="button" class="studio-action" data-action="peak" aria-label="Go to largest cross-section, slice ${peak.n}">Largest</button>
        </div>
      </div>
      <div class="profile-caption">
        <p id="profile-description">The five-scan surface crosses ${levels.length} of ${total} T1 slices. Each bar shows the area inside the pink outline. It includes enclosed cavities, so the chart cannot tell us the volume of brain tissue.</p>
        <nav aria-label="Explore the selected axial slice">
          <a class="profile-layers">${icon('cube')} Open in 3D</a>
          <a class="profile-compare">${icon('scan')} Compare T1 and T2</a>
        </nav>
      </div>`;
    this.canvas=this.q('canvas');
    this.ctx=this.canvas.getContext('2d');
    this.plot=this.q('.profile-plot');
    this.bars=[...this.plot.children];
    this.sweep=this.q('.profile-sweep');
    this.select(levels.indexOf(peak));
    this.listen();
  }

  listen(){
    const last=this.bars.length-1;
    const go=index=>{this.pause();this.select(index)};
    this.q('[data-action=prev]').onclick=()=>go(this.index-1);
    this.q('[data-action=next]').onclick=()=>go(this.index+1);
    this.q('[data-action=peak]').onclick=()=>go(this.data.levels.indexOf(this.data.peak));
    this.q('[data-action=play]').onclick=()=>this.timer?this.pause():this.play();
    this.plot.onkeydown=e=>{
      const changes={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,PageUp:5,PageDown:-5};
      if(e.key==='Home')go(0);
      else if(e.key==='End')go(last);
      else if(Object.hasOwn(changes,e.key))go(this.index+changes[e.key]);
      else return;
      e.preventDefault();
    };
    for(const target of [this.plot,this.sweep]){
      const point=e=>{
        const rect=target.getBoundingClientRect();
        go(target===this.plot?Math.floor(this.bars.length*(e.clientX-rect.left)/rect.width)
          :Math.round((this.baseY+rect.top-e.clientY)/this.pitch));
      };
      target.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary)return;
        target.setPointerCapture(e.pointerId);
        this.plot.focus({preventScroll:true});
        point(e);
      };
      target.onpointermove=e=>{if(target.hasPointerCapture(e.pointerId))point(e)};
    }
    this.resize=new ResizeObserver(()=>this.draw());
    this.resize.observe(this.canvas);
    this.visibility=new IntersectionObserver(entries=>{
      if(!entries[0].isIntersecting)this.pause();
    });
    this.visibility.observe(this.root);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.pause()});
  }

  play(){
    if(!this.paused||this.index===this.bars.length-1)this.select(0);
    this.q('[data-action=play]').innerHTML=icon('pause')+'<span>Pause</span>';
    this.timer=setInterval(()=>{
      this.select(this.index+1);
      if(this.index===this.bars.length-1)this.pause();
    },400);
  }

  pause(){
    if(!this.timer)return;
    clearInterval(this.timer);
    this.timer=null;
    this.paused=this.index<this.bars.length-1;
    this.q('[data-action=play]').innerHTML=icon('play')+'<span>Play</span>';
  }

  select(index){
    const {levels,peak,total,texture}=this.data;
    index=clamp(index,0,levels.length-1);
    if(index===this.index)return;
    this.bars[this.index]?.removeAttribute('data-selected');
    this.index=index;
    this.bars[index].setAttribute('data-selected','');
    const level=levels[index],{n,area,count,z}=level;
    const display=area.toFixed(1);
    this.q('.profile-labels b').textContent=String(n).padStart(2,'0');
    this.q('.profile-reading strong span').textContent=display;
    this.q('.profile-reading div span:first-child').textContent=count.toLocaleString('en-US')+' pixels';
    this.q('.profile-reading div span:last-child').textContent=level===peak?'Largest section':(100*count/peak.count).toFixed(1)+'% of largest';
    this.q('.profile-step span').textContent='Slice '+n;
    for(const [id,disabled] of [['prev',index===0],['next',index===levels.length-1],['peak',level===peak]]){
      const button=this.q('[data-action='+id+']');
      if(disabled&&document.activeElement===button)this.plot.focus({preventScroll:true});
      button.disabled=disabled;
    }
    this.plot.setAttribute('aria-valuenow',n);
    this.plot.setAttribute('aria-valuetext',`Slice ${n} of ${total}, ${display} square centimeters${level===peak?', largest section':''}`);
    this.canvas.setAttribute('aria-label',`Stack of ${levels.length} outlines and T1 slice ${n} at constant scale. The pink boundary encloses ${count.toLocaleString('en-US')} pixels. Anterior is up and anatomical right is on the left.`);
    this.q('.profile-layers').href='#layers?contrast=t1&slice='+n;
    this.q('.profile-compare').href='#contrast?left=t1&right=t2&slice='+n;
    paintPlane(this.image,texture,z);
    this.plane.putImageData(this.image,0,0);
    this.draw();
  }

  draw(){
    const c=this.ctx,{levels,step,dx,crop}=this.data;
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if(!w||!h)return;
    const dpr=Math.min(2,devicePixelRatio||1);
    if(this.canvas.width!==Math.round(w*dpr))this.canvas.width=Math.round(w*dpr);
    if(this.canvas.height!==Math.round(h*dpr))this.canvas.height=Math.round(h*dpr);
    c.setTransform(dpr,0,0,dpr,0,0);
    c.clearRect(0,0,w,h);
    const selected=levels[this.index];
    const mid=(levels.at(-1).z+levels[0].z)/2;
    const sideScale=Math.min(w*.385/crop.height,h*.88/(step*(levels.length-1)+50));
    const cx=.255*w,cy=h*.5;
    const y=({z})=>cy+(mid-z)*step*sideScale;
    const axis=.043*w;
    const font=(w<480?10:12)+'px ui-monospace, monospace';
    c.font=font;c.textAlign='center';c.textBaseline='middle';
    c.fillStyle='#a8bcdb';
    c.fillText(levels.at(-1).n,axis,y(levels.at(-1))-14);
    c.fillText(levels[0].n,axis,y(levels[0])+14);
    this.baseY=y(levels[0]);
    this.pitch=step*sideScale;
    for(const level of levels){
      const yp=y(level),active=level===selected;
      c.fillStyle=active?pink:'#57779d';
      const tick=active?5:level.n%5===0?3:1;
      c.fillRect(axis-tick,yp-(active?2:1),2*tick,active?4:2);
      if(active){
        c.strokeStyle='#ffacbe8a';c.lineWidth=1;
        c.setLineDash([3,4]);c.beginPath();c.moveTo(axis,yp);c.lineTo(w*.469,yp);c.stroke();c.setLineDash([]);
      }
    }
    for(const level of [...levels.filter(layer=>layer!==selected),selected]){
      const active=level===selected;
      c.save();
      c.translate(cx,y(level));c.scale(sideScale,sideScale);
      const grad=c.createLinearGradient(0,-40,0,40);
      grad.addColorStop(0,'#5589c3');grad.addColorStop(1,'#b1dcff');
      c.lineWidth=(active ? 1.8 : w<480 ? .72 : 1.1)/sideScale;
      c.fillStyle='#112f55ab';
      c.strokeStyle=active?pink:grad;
      if(active){
        const matrix=this.data.projection;
        c.save();
        c.transform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f);
        c.drawImage(this.plane.canvas,0,0);
        c.restore();
        c.globalCompositeOperation='screen';
        c.fillStyle='#e5426c';
      }
      c.fill(level.side);
      if(active){
        c.globalCompositeOperation='source-over';
        c.shadowColor='#ff739a';c.shadowBlur=5*dpr;
      }
      c.stroke(level.side);
      c.restore();
    }

    // Flip both in-plane axes to match Slice Studio's radiological view.
    const s=Math.min(w*.427/crop.width,(h-34)/(crop.height+6)),sx=.729*w,sy=h*.5;
    c.save();
    c.translate(sx,sy);c.scale(-s,-s);c.translate(-crop.cx,-crop.cy);
    c.drawImage(this.plane.canvas,0,0);
    c.strokeStyle=pink;c.lineJoin='round';c.lineWidth=1.6/s;
    c.shadowColor='#ff749f';c.shadowBlur=5*dpr;
    c.stroke(selected.path);
    c.restore();
    c.fillStyle='#aec4dd';
    const xEdge=(crop.width/2+5)*s+10,yEdge=(crop.height/2+2)*s+10;
    c.fillText('A',sx,sy-yEdge);c.fillText('P',sx,sy+yEdge);
    c.fillText('R',sx-xEdge,sy);c.fillText('L',sx+xEdge,sy);
    this.q('.profile-ruler i').style.width=(20*s/dx)+'px';
  }
}
