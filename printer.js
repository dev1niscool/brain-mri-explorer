// Miniature printer. Each transparent strip is one physical band of the same
// reconstruction used in the opening scene. No WebGL or model decoder needed.
(() => {
  const html=document.documentElement;
  if(html.dataset.press!=='start')return;
  const panel=document.getElementById('press');
  const canvas=panel.querySelector('canvas'),ctx=canvas.getContext('2d');
  const text=panel.querySelector('strong'),value=panel.querySelector('span');
  const meter=panel.querySelector('i');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const sheet=new Image();
  const path=[[26,-3],[28,-3],[28,-4],[54,-2],[41,-7],[27,-7],[18,-5],[24,-2],[42,-1],[50,-2],[60,-2],[44,-5],[8,-6],[-25,-4],[-39,-2],[-25,-2],[14,5],[51,3],[66,-1],[48,-5],[6,-6],[-37,-4],[-59,-1],[-43,3],[-1,5],[42,3],[60,-1],[42,-4],[-2,-6],[-44,-4],[-60,-1],[-42,3],[-1,4],[40,2],[55,-2],[39,-5],[0,-6],[-36,-5],[-47,-2],[-32,1],[0,2],[31,1],[42,-1],[28,-4],[2,-4],[-14,-3],[-22,-2],[-22,-2]];
  const clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>x*x*(3-2*x);
  const spacing=3.35105, minimum=2000;
  const art=document.createElement('canvas');
  art.width=canvas.width;art.height=canvas.height;
  const base=art.getContext('2d');
  const setUp=c=>c?.setTransform(2,0,0,2,480,558);
  setUp(base);setUp(ctx);
  const grad=(c,x,y,u,v,colors)=>{
    const f=c.createLinearGradient(x,y,u,v);
    colors.forEach((color,i)=>f.addColorStop(i/(colors.length-1),color));return f;
  };
  function path2D(c,list,fill,stroke,thick=1) {
    c.beginPath();list.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    if(fill){c.closePath();c.fillStyle=fill;c.fill()}
    if(stroke){c.lineWidth=thick;c.strokeStyle=stroke;c.stroke()}
  }
  function glow(c,x,y,r,h,rgb,opacity) {
    c.save();c.translate(x,y);c.scale(1,h/r);
    const f=c.createRadialGradient(0,0,0,0,0,r);
    f.addColorStop(0,`rgba(${rgb},${opacity})`);f.addColorStop(1,`rgba(${rgb},0)`);
    c.fillStyle=f;c.fillRect(-r,-r,2*r,2*r);c.restore();
  }
  function plate(c){
    const grid=(x,y)=>[x*126+y*65,y*33.4-x*17.2];
    const lines=(p,color,size)=>path2D(c,p,null,color,size);
    glow(c,0,4,214,65,'73,147,255',.29);
    glow(c,0,20,215,62,'0,0,8',.72);
    const a=grid(-1,-1),b=grid(1,-1),d=grid(1,1),e=grid(-1,1),drop=([x,y])=>[x,y+10];
    path2D(c,[a,drop(a),drop(e),e],grad(c,-191,0,-61,0,['#192f49','#0a1d39','#1a3352']),'#436384',.8);
    path2D(c,[e,drop(e),drop(d),d],grad(c,-61,0,191,0,['#304f74','#183555','#0f2848']),'#4c7092',.8);
    path2D(c,[a,b,d,e],grad(c,0,-50,0,51,['#122940','#2a4669','#152f50']),'#7097c1',1.25);
    for(let i=-9;i<=9;i++){
      const v=i/10,ink=i%5?'#6594bc60':'#85acd3aa';
      lines([grid(v,-.96),grid(v,.96)],ink,.7);lines([grid(-.96,v),grid(.96,v)],ink,.7);
    }
    lines([a,e,d],'#abcbed',1.3);
    lines([[-183,-8.5],[-62,54.5],[183,21.3]],'#5cadf0',1.4);
    for(let k=0;k<3;k++){
      const x=-47+k*7,y=55.8-k*.94;
      lines([[x,y],[x+3,y-.4]],k?'#90c8ff':'#ffbcd1',2.6);
    }
    for(const [px,py] of [grid(-.87,-.87),grid(.87,-.87),grid(.87,.87),grid(-.87,.87)]){
      c.fillStyle='#061327';c.beginPath();c.ellipse(px,py,4,1.75,0,0,Math.PI*2);c.fill();
      lines([[px-2,py+.8],[px+2,py-.7]],'#9bb9d9',.9);
    }
    glow(c,5,-1,123,28,'0,4,19',.93);
    for(const sign of [-1,1]){
      for(const y of [-205,-36]){
        const side=y<-100?1:-1;
        lines([[164*sign,y],[176*sign,y],[176*sign,y+12*side]],'#7398bf88',1);
      }
      for(let k=0;k<=16;k++){
        const x=sign*157,y=-k*10-3;
        lines([[x,y],[x+(k%4?3:7)*sign,y]],k%4?'#7499c046':'#9abfe376',1);
      }
    }
  }

  function nozzle(c,x,y,progress,clock,lift) {
    c.save();c.translate(x,y);
    const line=(p,stroke,w)=>path2D(c,p,null,stroke,w);
    const box=(x,y,w,h,r,color,stroke)=>{
      c.beginPath();
      if(c.roundRect)c.roundRect(x,y,w,h,r);else c.rect(x,y,w,h);
      c.fillStyle=color;c.fill();
      if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke()}
    };
    const cable=(color,w,offset)=>{
      c.beginPath();c.moveTo(offset,-66);
      const end=-275-y,span=end+66;
      c.bezierCurveTo(offset,-66+span*.46,(72-x)*.68+offset,end-span*.3,72-x+offset,end);
      c.strokeStyle=color;c.lineWidth=w;c.stroke();
    };
    cable(grad(c,0,-68,0,-268-y,['#9c4d73','#fb8aad','#fc99b600']),5,0);
    cable(grad(c,0,-68,0,-268-y,['#fac0d1','#ffe6ec','#ff92b400']),1.25,-1);
    const steel=grad(c,-20,0,20,0,['#385376','#93b6d5','#e0ecf6','#7d9cc6','#294a72','#6c8dad']);
    const gold=grad(c,-11,0,11,0,['#b65b32','#ffcc86','#fff7d8','#ed9853','#883c20']);
    box(-6,-75,12,10,3,'#314866','#86a2c5');
    box(-9,-71,18,8,2,steel);
    box(-7,-25,14,16,2,steel);
    path2D(c,[[-11,-16],[11,-16],[11,-10],[2,0],[-2,0],[-11,-10]],gold,'#d08246',.7);
    line([[-11,-10],[11,-10]],'#9f5e37',1.25);
    box(-15,-66,30,44,5,'#142c49','#4d7196');
    for(let i=0;i<3;i++){
      box(-19,-64+i*6,38,4,1.7,steel);
      line([[-14,-63.6+i*6],[1,-63.6+i*6]],'#f3f8ff',.8);
    }
    box(-22,-47,44,27,5,steel,'#aac2d9');
    box(-18,-45,35,22,4,grad(c,0,-45,0,-23,['#375676','#10233c']),'#344960');
    for(let i=0;i<3;i++)box(-10+i*4,-39,2,10,1,'#081931');
    box(7,-38,4,4,1,'#92fff8');
    glow(c,9,-36,7,7,'88,242,233',.42);
    const strength=progress*(1-lift*.8);
    glow(c,0,0,28,15,'255,124,126',.85*strength);
    glow(c,0,0,12,8,'255,203,149',strength);
    glow(c,0,1,6,5,'255,255,232',strength);
    if(strength>.7) {
      c.fillStyle='#fff8df';c.fillRect(-2.3,-1.1,4.6,2.8);
      for(let j=0;j<7;j++){
        const phase=(clock/380+j*.27)%1;
        c.fillStyle=`rgba(255,222,168,${(1-phase)*.86})`;
        c.fillRect((j%2?-1:1)*(6+phase*(j+1)*3),-phase*12-4*Math.sin(phase*Math.PI),1.75,1.75);
      }
    }
    c.restore();
  }

  let started=false, layers=0, elapsed=0, previous, finished=false, artLoaded=false;
  const stop=()=>{
    clearTimeout(window.introTimer);
    html.removeAttribute('data-press');
    document.querySelectorAll('[data-press-inert]').forEach(el=>{
      el.inert=false;el.removeAttribute('data-press-inert');
    });
    panel.remove();
  };
  const leave=()=>{
    if(finished)return;
    finished=true;
    if(reduced.matches){stop();return}
    html.dataset.press='exit';
    panel.addEventListener('transitionend',e=>{if(e.target===panel)stop()});
    setTimeout(stop,480);
  };
  const abort=()=>{finished=true;stop()};
  if(base&&ctx){
    plate(base);
    ctx.drawImage(art,-240,-279,480,368);
    nozzle(ctx,26,-18,.3,0,.8);
  }
  for(const el of document.querySelectorAll('body > :is(header,main,footer,a)')){
    if(!el.inert){el.inert=true;el.setAttribute('data-press-inert','')}
  }
  document.addEventListener('visibilitychange',()=>{previous=undefined});
  window.addEventListener('pagehide',abort,{once:true});
  window.addEventListener('hashchange',()=>{
    if(!html.hasAttribute('data-press'))return;
    if(document.querySelector('#view-brain2print')?.hidden)abort();
  });
  function draw(time) {
    if(finished)return;
    if(previous!=null&&!document.hidden)elapsed+=time-previous;
    previous=time;
    const fixed=reduced.matches;
    const clock=fixed?2020:elapsed;
    const amount=clamp((clock-35)/1650)*47;
    const index=Math.min(46,Math.floor(amount));
    const count=Math.floor(amount)+1;
    const p=path[index],q=path[index+1];
    const lift=ease(clamp((clock-1685)/285));
    const t=amount-index;
    const x=p[0]+(q[0]-p[0])*t+lift*54;
    const y=p[1]+(q[1]-p[1])*t-amount*spacing-lift*16;
    if(ctx&&base) {
      for(;layers<count;layers++) {
        if(artLoaded)base.drawImage(sheet,layers%8*432,Math.floor(layers/8)*144,432,144,-108,Math.round(-2*layers*spacing)/2-36,216,72);
      }
      ctx.clearRect(-240,-279,480,368);
      ctx.drawImage(art,-240,-279,480,368);
      const beam=-amount*spacing;
      const scan=grad(ctx,-160,0,160,0,['#7cbfff00','#75bfffaa','#70c0ff24','#79baff99','#6db1ff00']);
      path2D(ctx,[[-160,beam],[160,beam]],null,scan,.75);
      for(const sign of [-1,1]){
        ctx.fillStyle='#9edbff';ctx.fillRect(sign*156-2,beam-2,4,4);
        glow(ctx,sign*156,beam,10,9,'91,186,255',.58);
      }
      if(!artLoaded)glow(ctx,0,beam,85,12,'255,143,183',.5);
      nozzle(ctx,x,y,1,clock,lift);
    }
    const waiting=elapsed>2100&&!html.dataset.frame;
    const left=waiting?'Loading 3D view':'Building in 3D';
    const right=waiting?(html.dataset.transfer||'Rendering…'):`Layer ${String(count).padStart(2,'0')} / 48`;
    if(text.textContent!==left)text.textContent=left;
    if(value.textContent!==right)value.textContent=right;
    meter.style.transform=`scaleX(${count/48})`;
    if(html.dataset.frame&&elapsed>=minimum){leave();return}
    requestAnimationFrame(draw);
  }
  function start(ok) {
    if(started||finished)return;
    started=true;artLoaded=ok;
    requestAnimationFrame(draw);
  }
  sheet.onload=()=>start(true);
  sheet.onerror=()=>start(false);
  sheet.src='./public/data/atlas/printer.webp';
  setTimeout(()=>start(false),6000);
})();
