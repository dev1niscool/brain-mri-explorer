// The two edits share a central square master. At the end, the movie's
// camera and the live WebGL camera both use an orthographic span of 198 mm.
(()=>{
  'use strict';
  const html=document.documentElement;
  const screen=document.getElementById('film');
  const frame=screen.querySelector('#film-frame');
  const video=frame.querySelector('video');
  const sound=screen.querySelector('#film-sound');
  const close=screen.querySelector('#film-close');
  const label=screen.querySelector('#film-status');
  const bar=screen.querySelector('#film-meter i');
  const canvas=document.getElementById('atlas-canvas');
  const viewport=canvas.parentElement;
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=n=>Math.max(0,Math.min(1,n));
  const ease=n=>clamp(n)**2*(3-2*clamp(n));
  const active=()=>html.dataset.press==='film';
  let exit;

  function project(trigger){
    if(exit)return;
    const replay=!!trigger;
    const portrait=matchMedia('(max-aspect-ratio: 4/5)').matches;
    const controller=new AbortController();
    const on=(node,name,handler)=>node.addEventListener(name,handler,{signal:controller.signal});
    let previous,started,animation=0,failed=false,end=false;
    let elapsed=0,stalled=0,position=0,arrive=null,resynced=false;
    let dx=0,dy=0,target=1;
    let synced=false;

    html.dataset.press='film';
    if(!replay)html.dataset.projecting='';
    screen.style.opacity=1;
    label.textContent='';
    sound.hidden=false;
    close.hidden=!replay;
    bar.style.transform='scaleX(0)';
    for(const el of document.querySelectorAll('body > :is(header,main,footer,a)')){
      if(!el.inert){el.inert=true;el.setAttribute('data-press-inert','')}
    }
    const finish=()=>{
      if(end)return;
      end=true;
      clearTimeout(window.introTimer);
      controller.abort();
      cancelAnimationFrame(animation);
      delete html.dataset.press;
      delete html.dataset.projecting;
      canvas.style.removeProperty('transform');
      for(const el of document.querySelectorAll('[data-press-inert]')){
        el.inert=false;el.removeAttribute('data-press-inert');
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
      if(!replay)window.dispatchEvent(new CustomEvent('atlas-arrival',{detail:{smooth:synced}}));
      trigger?.focus({preventScroll:true});
      exit=null;
    };
    exit=finish;
    // Only the central portion of the square was encoded. Preserve its scale
    // across changing browser bars, device rotation and WebGL pixel ratios.
    const size=()=>{
      const w=screen.clientWidth,h=screen.clientHeight;
      const aspect=video.videoWidth/video.videoHeight||(portrait?936/1680:1680/1048);
      const wf=Math.min(aspect,1),hf=Math.min(1/aspect,1);
      const unit=Math.min(Math.max(w/wf,h/hf),Math.max(w,h)*1.14);
      const startWidth=unit*wf;
      const startHeight=unit*hf;
      frame.style.width=startWidth+'px';
      frame.style.height=startHeight+'px';
      const box=viewport.getBoundingClientRect();
      target=Math.min(box.width,1.14*box.height)/(.45*unit);
      dx=box.left+(box.width-w)*.5;
      dy=box.top+(box.height-h)*.5;
      synced=!replay&&html.dataset.frame==='ready'&&target>.2&&target<2&&
        Math.abs(dy)<h*.45&&Math.abs(dx)<w*.39&&window.scrollY<60;
    };
    const reshape=new ResizeObserver(size);
    reshape.observe(canvas);reshape.observe(screen);
    controller.signal.addEventListener('abort',()=>reshape.disconnect());
    const showSound=()=>{
      if(end)return;
      sound.setAttribute('aria-pressed',String(!video.muted));
      sound.querySelector('span').textContent=video.muted?'Sound off':'Sound on';
    };
    const unavailable=()=>{
      if(end||document.hidden)return;
      failed=true;
      sound.hidden=true;
      video.pause();
    };
    const play=()=>{
      if(end||failed||document.hidden||video.ended)return;
      video.play()?.catch(error=>{
        if(end||document.hidden||error.name==='AbortError')return;
        if(!video.muted){
          video.muted=true;showSound();
          video.play()?.catch(e=>{if(e.name!=='AbortError')unavailable()});
        }else unavailable();
      });
    };
    const tick=now=>{
      if(end)return;
      if(!active()){finish();return}
      const dt=previous==null?0:Math.max(0,now-previous);
      previous=now;
      if(!document.hidden){
        elapsed+=dt;
        const f=video.ended?156:Math.min(156,video.currentTime*30);
        if(f>position+.01){stalled=0;position=f}
        else if(!video.ended)stalled+=dt;
        // WebKit can stall even with the next frames buffered, especially on
        // a sound-on replay. Seek one frame once, only inside the loaded range.
        if(!resynced&&!failed&&stalled>800&&video.readyState===2&&position>0&&
           !video.paused&&!video.seeking){
          const t=video.currentTime,ranges=video.buffered;
          for(let i=0;i<ranges.length;i++){
            if(ranges.start(i)<=t&&ranges.end(i)>t+.12){
              resynced=true;
              video.currentTime=t+1/30;
              break;
            }
          }
        }
        const ready=replay||!!html.dataset.frame;
        if(stalled>(replay?5500:position>1?4100:3000)&&!failed)unavailable();
        if(failed&&replay){
          label.textContent='Film unavailable';
          if(started==null)started=elapsed;
          if(elapsed-started>1450){finish();return}
        }
        const slow=elapsed>1800&&((!ready&&(f>=150||failed))||stalled>1250);
        if(!(failed&&replay)){
          const message=slow?(html.dataset.transfer||'Preparing 3D view…'):'';
          if(label.textContent!==message)label.textContent=message;
        }
        bar.style.transform=`scaleX(${failed?clamp(elapsed/2000):f/156})`;
        if(arrive==null&&ready&&((!failed&&f>=124)||(failed&&!replay&&elapsed>=2000))){
          size();
          arrive=elapsed;
          if(failed)synced=false;
        }
        let move=0,fade=0;
        if(arrive!=null){
          const time=elapsed-arrive;
          // Let a late GPU finish first. A fast page follows the video clock.
          if(synced&&!failed){
            const progress=Math.min((f-124)/29,time/800);
            move=ease(progress);
            fade=ease((progress-.43)/.57);
          }else if(!failed){
            fade=ease((f-144)/11);
          }else fade=ease(time/275);
          if(fade>=1&&(video.ended||failed||f>=155.8||stalled>800)){finish();return}
        }
        const scale=1+move*(target-1);
        // Both sources move together. A dissolve between the moving movie
        // and a stationary model would briefly show a second outline.
        canvas.style.transform=synced&&move>0&&move<1?
          `translate3d(${dx*(move-1)}px,${dy*(move-1)}px,0) scale(${scale/target})`:'';
        frame.style.transform=`translate3d(calc(-50% + ${dx*move}px),calc(-50% + ${dy*move}px),0) scale(${scale})`;
        screen.style.opacity=String(1-fade);
        if(elapsed>50000){finish();return}
      }
      animation=requestAnimationFrame(tick);
    };
    on(sound,'click',()=>{
      video.muted=!video.muted;
      showSound();if(video.paused)play();
    });
    on(close,'click',finish);
    on(window,'keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();finish()}
      if(e.key==='Tab'){
        e.preventDefault();
        if(replay&&document.activeElement===sound)close.focus();else sound.focus();
      }
    });
    on(window,'pagehide',finish);
    on(window,'hashchange',finish);
    on(video,'loadedmetadata',size);
    on(video,'error',unavailable);
    on(document,'visibilitychange',()=>{
      previous=undefined;
      if(document.hidden)video.pause();else play();
    });
    on(quiet,'change',()=>{if(quiet.matches&&!replay)finish()});
    size();
    frame.style.transform='translate3d(-50%,-50%,0)';
    video.playsInline=true;
    video.defaultMuted=!replay;
    video.muted=!replay;
    video.preload='auto';
    video.src='./public/film/'+(portrait?'portrait':'landscape')+'.mp4';
    if(replay)sound.focus({preventScroll:true});
    showSound();play();
    animation=requestAnimationFrame(tick);
  }

  document.addEventListener('click',e=>{
    const trigger=e.target.closest('[data-project-film]');
    if(trigger&&!html.dataset.press)project(trigger);
  });
  if(active())project();
  else if(html.dataset.press){
    import('./printer.js?v=1').catch(()=>{delete html.dataset.press});
  }
})();
