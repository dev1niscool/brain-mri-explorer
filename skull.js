import {loadMesh} from './atlas-render.js?v=4';
import {nativeScan, once} from './atlas-scans.js?v=2';
import {announce} from './studio-kit.js?v=2';
import {SkullRenderer} from './skull-render.js?v=fit-2';
import {clamp, poses, poseName, frameFor, startPose, readState, linkHash, lensCircle, nearestSlice, angleLabel, wrap} from './skull-geometry.js?v=fit-2';
import {art, landmarks, mount, nameButton, reflect} from './skull-controls.js?v=fit-2';
import {crownChart} from './skull-profile.js?v=1';
import {anchor, snapshot} from './skull-image.js?v=fit-2';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
async function model(path) {
  // Share the Five Scans data with the 3D atlas, including in-flight loads.
  const key = path === 'atlas/surface' ? 'mesh-surface' : path;
  const meshes = await once(key,async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),45000);
    try { return await loadMesh('./public/data/'+path+'.bin.gz',controller.signal); }
    finally { clearTimeout(timer); }
  });
  return meshes[0];
}
const smooth = t => t*t*(3-2*t);

export class SkullStudio {
  constructor(root) {
    mount(root);
    this.root = root;
    this.q = selector => root.querySelector(selector);
    this.canvas = this.q('canvas');
    this.image = this.q('.skull-poster');
    this.state = readState('#skull');
    this.guide = -1;
    this.traceHost = document.getElementById('jaw-study');
    this.generation = 0;
    this.touches = new Map();
    this.spinning = this.fallback = this.active = false;
    this.observe = new ResizeObserver(() => this.request());
    this.observe.observe(this.canvas);
    this.listen();
  }

  activate(active, hash) {
    this.active = active;
    if (!active) {
      ++this.generation;
      this.traceStudy?.suspend();
      this.pause();
      this.guide = -1;
      this.touches.clear();
      this.expand(false);
      cancelAnimationFrame(this.frame);
      this.frame = null;
      // Give the other WebGL workspaces the GPU memory back on mobile.
      if (this.renderer) {
        this.renderer.release();
        this.renderer = null;
        this.canvas.width = this.canvas.height = 1;
        this.ready = false;
        delete this.root.dataset.frame;
      }
      return;
    }
    const next = readState(hash);
    const params = new URLSearchParams(hash.split('?')[1]);
    const point = key => ['reveal','jaw'].includes(next.mode) ? -1 : landmarks.findIndex(item => item.id === params.get(key));
    const pin = point('focus');
    this.profileName = params.get('profile');
    this.profileScan = params.get('image')==='1';
    if (this.profileName) {
      [next.yaw,next.pitch] = poses.crown;
      this.chart?.(this.profileName,this.profileScan);
    }
    next.pivot = next.zoom > 1 ? point('pivot') : -1;
    if (pin >= 0) {
      if (next.mode === 'mri') {
        [next.yaw,next.pitch] = poses.crown;
        next.slice = nearestSlice(landmarks[pin].point[2]);
      } else {
        next.yaw = landmarks[pin].yaw;
        next.pitch = landmarks[pin].pitch;
      }
    }
    const loaded=this.load(next,false,pin);
    if (next.mode === 'jaw' && params.has('section')) {
      loaded.then(()=>{
        if (this.active && location.hash===hash) this.showStudy(true,params);
      });
    }
  }

  status(message, retry = false) {
    const el = this.q('.skull-notice');
    el.hidden = !message;
    el.querySelector('span').textContent = message;
    el.querySelector('button').hidden = !retry;
    this.root.setAttribute('aria-busy',Boolean(message && !retry && !this.fallback));
  }

  poster(pose, state = this.state) {
    this.image.src = art(pose,state);
    const subject = state.mode !== 'jaw' ? 'Estimated skull' :
      state.detail === 'full' ? 'Skull with modeled jaw and teeth' :
      state.detail === 'map' ? 'Jaw showing MRI coverage' :
      state.fit === 'earlier' ? 'Earlier jaw model' : 'Revised jaw model';
    this.image.alt = subject+', '+(pose==='crown'?'top':pose)+' view';
    this.image.hidden = false;
  }

  stills(reason, pose = 'oblique') {
    ++this.generation;
    this.pause();
    this.guide = -1;
    this.fallback = true;
    this.ready = false;
    if (!this.chart) document.getElementById('skull-profile').dataset.unavailable='true';
    this.q('.skull-marker').hidden = true;
    delete this.root.dataset.frame;
    this.expand(false);
    this.canvas.hidden = true;
    this.q('.skull-panel').hidden = false;
    this.q('.skull-bar').hidden = this.q('.skull-baseline').hidden = true;
    const target = this.retry?.mode === 'jaw' ? this.retry : readState('#skull');
    this.state = {...target,hinge:0,color:false,crowns:false,zoom:1,yaw:poses[pose][0],pitch:poses[pose][1]};
    this.poster(pose);
    reflect(this);
    this.status(reason,true);
  }

  async load(next, animate = true, pin = -1) {
    this.pause();
    const generation = ++this.generation;
    const {mode,contrast} = next;
    this.traceHost.hidden = mode !== 'jaw';
    if (mode === 'jaw') this.showStudy();
    else this.traceStudy?.suspend();
    if (pin >= 0) next.pivot = pin;
    this.retry = next;
    this.retryGuide = pin;
    this.fallback = false;
    this.canvas.hidden = false;
    if (!this.ready) this.poster(poseName(next) || 'oblique',next);
    this.status(mode === 'mri' ? 'Loading '+contrast.toUpperCase()+' slices…' :
      mode === 'jaw' ? (next.detail === 'full' ? 'Aligning both arches…' : 'Loading the jaw…') : mode === 'reveal' ? 'Aligning the brain…' : 'Preparing the skull…');
    const task = mode === 'mri' ? nativeScan(contrast) :
      mode === 'jaw' ? once('jaw-model',async () => (await import('./skull-jaw.js?v=fit-2')).jawModel()) :
      mode === 'reveal' ? model('atlas/surface') : null;
    let shell, extra;
    try {
      [shell, extra] = await Promise.all([model('skull/skull'), task]);
    } catch {
      if (generation !== this.generation) return;
      if (this.ready) this.status('That layer could not load. Try again or select another view.',true);
      else this.stills('The model could not load. Choose a still view below.',poseName(next));
      return;
    }
    if (generation !== this.generation) return;
    if (!this.chart) {
      const section = document.getElementById('skull-profile');
      try {
        this.chart = crownChart(section,shell,this.profileName,this.profileScan);
        delete section.dataset.unavailable;
      } catch { section.dataset.unavailable='true'; }
    }
    try {
      this.renderer ??= new SkullRenderer(this.canvas,shell);
    } catch {
      this.stills('Live 3D is unavailable. Choose a still view.',poseName(next));
      return;
    }
    const previous = this.state;
    this.state = next;
    this.guide = pin;
    this.extra = extra;
    const first = !this.ready;
    this.ready = true;
    this.q('.skull-panel').hidden = this.q('.skull-bar').hidden = this.q('.skull-baseline').hidden = false;
    this.root.removeAttribute('data-fallback');
    this.status('');
    if (first && !poseName(next) && mode === 'bone') animate = false;
    if ((animate && previous.mode !== mode) || (first && mode === 'bone' && poseName(next) === 'oblique')) {
      this.tween(first ? {...next,yaw:next.yaw-14,zoom:next.zoom*.94} : previous,mode === 'reveal' && previous.mode !== 'reveal');
    }
    this.sync(animate);
  }

  async showStudy(scroll = false, params = null) {
    const host = this.traceHost;
    if (host.hidden) return;
    try {
      const {JawStudy}=await import('./jaw-study.js?v=fit-2');
      if (!this.active || host.hidden) return;
      this.traceStudy ??= new JawStudy(host);
      if (params) this.traceStudy.applyLink(params);
      this.traceStudy.resume(scroll);
      if (scroll) {
        this.pause();
        reflect(this);
        host.focus({preventScroll:true});
        host.scrollIntoView({block:'start',behavior:reduced.matches || params ? 'instant':'smooth'});
      }
    } catch {
      host.textContent='Jaw comparison unavailable. Reload to try again.';
    }
  }

  sync(updateURL = true) {
    if (this.state.zoom <= 1 && this.guide < 0) this.state.pivot = -1;
    reflect(this);
    this.request();
    if (updateURL) this.updateURL();
  }

  hash() {
    const hash = linkHash(this.state);
    const param = this.guide >= 0 ? 'focus=' + landmarks[this.guide].id :
      this.state.pivot >= 0 && this.state.zoom > 1 ? 'pivot=' + landmarks[this.state.pivot].id : '';
    return param ? hash + (hash.includes('?') ? '&' : '?') + param : hash;
  }

  updateURL() {
    if (!this.active || location.hash.split('?')[0] !== '#skull') return;
    const hash = this.hash();
    if (location.hash !== hash) history.replaceState(history.state,'',hash);
  }

  request() {
    if (!this.active || !this.ready || this.frame || document.hidden) return;
    this.frame = requestAnimationFrame(now => this.draw(now));
  }

  pause() {
    this.spinning = false;
    this.sweep = null;
    this.motion = null;
  }

  tween(start, opening = false) {
    if (reduced.matches) return;
    const fromSpan = frameFor(start,this.canvas.width||1,this.canvas.height||1).span;
    this.motion = {start, opening, fromSpan, fromCenter:this.renderer?.cam?.center, time:performance.now(), duration:opening ? 1000 : 610};
  }

  // Keep the destination stable for links while easing the camera by the shortest arc.
  current(now) {
    const s = this.state;
    if (!this.motion) return s;
    const {start, time, duration, opening} = this.motion;
    const t = smooth(clamp((now-time)/duration,0,1));
    if (t === 1) { this.motion = null; return s; }
    return {...s, fromCenter:this.motion.fromCenter, fromSpan:this.motion.fromSpan, progress:t,
      earlier: Number(start.detail==='lower' && start.fit==='earlier')*(1-t)+Number(s.detail==='lower' && s.fit==='earlier')*t,
      yaw:start.yaw+wrap(s.yaw-start.yaw)*t,
      pitch:start.pitch+(s.pitch-start.pitch)*t,
      zoom:start.zoom+(s.zoom-start.zoom)*t,
      opacity:start.opacity+(s.opacity-start.opacity)*t,
      open:opening ? s.open*t : s.open
    };
  }

  draw(now) {
    this.frame = null;
    if (!this.active || !this.ready || document.hidden) return;
    const {canvas, state:s, q} = this;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio || 1,2.5,Math.sqrt(2900000/(w*h)));
    const width = Math.round(w*ratio), height = Math.round(h*ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const dt = Math.min(80,now - (this.lastTime || now));
    this.lastTime = now;
    if (this.spinning) s.yaw = wrap(s.yaw+dt*.017);
    if (this.sweep) {
      const t = clamp((now-this.sweep.time)/this.sweep.duration,0,1);
      this.sweep.value = this.sweep.from+(this.sweep.to-this.sweep.from)*smooth(t);
      const value = Math.round(this.sweep.value);
      if (t >= 1) this.sweep = null;
      const key = s.mode === 'jaw' ? 'hinge' : 'open';
      if (s[key] !== value || !this.sweep) { s[key] = value; reflect(this); }
      if (!this.sweep) this.updateURL();
    }
    const view = this.current(now);
    const moving = s.mode === 'jaw' && this.sweep;
    const display = moving ? {...view,hinge:moving.value} : view;
    let cam;
    try {
      // A manual orbit dismisses the label but retains the zoom pivot, so the
      // detail stays in place as the user turns it.
      const target = s.pivot >= 0 && view.zoom > 1 ? anchor(s,s.pivot) : null;
      cam = this.renderer.draw(display, s.mode === 'reveal' ? this.extra : null, s.mode === 'mri' ? this.extra : null, target, s.mode === 'jaw' ? this.extra : null);
    } catch {
      this.stills('Live 3D was interrupted. Choose a still view.',poseName(s));
      return;
    }
    this.image.hidden = true;
    this.root.dataset.frame = 'ready';
    this.root.toggleAttribute('data-empty-cut',s.mode === 'mri' && !this.renderer.sectionPresent);
    this.root.toggleAttribute('data-moving',Boolean(this.motion || this.spinning || this.touches.size));
    const mm = cam.size*20/ratio > Math.min(126,w*.24) ? 10 : 20;
    const scale = q('.skull-scale');
    scale.firstElementChild.style.width = (cam.size*mm/ratio)+'px';
    if (scale.lastChild.data !== mm+' mm') scale.lastChild.data = mm+' mm';
    const bearing = q('.skull-angle');
    const caption = angleLabel(view);
    if (bearing.textContent !== caption) bearing.textContent = caption;
    q('.skull-dial i').style.transform = 'rotate('+(-view.yaw+90)+'deg)';
    if (s.mode === 'reveal' && s.view === 'window') {
      const [cx,cy,r] = lensCircle(s,w,h);
      const lens = q('.skull-window');
      lens.style.left = cx+'px';
      lens.style.top = cy+'px';
      lens.style.width = 2*r+'px';
    }
    const mark = q('.skull-marker');
    mark.hidden = this.guide < 0 || Boolean(this.motion);
    if (!mark.hidden) {
      const [x,y] = cam.project(anchor(s,this.guide));
      mark.style.left = 100*x/width+'%';
      mark.style.top = 100*y/height+'%';
    }
    if (this.motion || this.spinning || this.sweep) this.request();
  }

  pose(key) {
    const [yaw,pitch] = poses[key];
    if (!this.ready && !this.fallback) {
      const state = {...this.retry,yaw,pitch,zoom:1,pivot:-1};
      this.load(state,true);
      return;
    }
    this.pause();
    this.guide = -1;
    this.tween(this.state);
    this.state = {...this.state,yaw,pitch,zoom:1,pivot:-1};
    if (this.fallback) {
      this.retry = this.state;
      this.poster(key);
    }
    this.sync();
  }

  landmark(index) {
    this.pause();
    this.guide = index;
    const {yaw,pitch} = index < 0 ? this.state : landmarks[index];
    this.tween(this.state);
    this.state = {...this.state,yaw,pitch,zoom:1,pivot:index};
    this.sync();
  }

  spin() {
    const next = !this.spinning;
    this.pause();
    this.guide = -1;
    this.spinning = next;
    this.sync(!next);
  }

  rotate(dx,dy) {
    const {state:s} = this;
    this.pause();
    this.guide = -1;
    s.yaw = wrap(s.yaw+dx);
    s.pitch = clamp(s.pitch+dy,-90,90);
    this.sync(false);
  }

  zoom(factor) {
    this.motion = null;
    this.state.zoom = clamp(this.state.zoom*factor,.65,3.5);
    this.sync(false);
    clearTimeout(this.saveZoom);
    this.saveZoom = setTimeout(() => this.updateURL(),250);
  }

  reset() {
    this.pause();
    this.guide = -1;
    const [yaw,pitch] = startPose(this.state.mode,this.state.detail);
    this.tween(this.state);
    this.state = {...this.state,yaw,pitch,zoom:1,pivot:-1,light:-36,x:0,y:-8,hinge:0,color:false,fit:'current'};
    this.sync();
  }

  expand(on) {
    if (on === this.root.hasAttribute('data-wide')) return;
    this.root.toggleAttribute('data-wide',on);
    document.documentElement.toggleAttribute('data-skull-wide',on);
    for (const el of document.querySelectorAll('header.site-header,footer.site-footer,body>.skip-link,#view-skull > :not(#skull-studio)')) el.inert = on;
    const b = this.q('[data-action="expand"]');
    b.setAttribute('aria-pressed',on);
    nameButton(b,on ? 'Exit expanded view' : 'Expand view',on ? 'contract' : 'expand');
    this.root.scrollTop = 0;
    if (this.active) b.focus({preventScroll:true});
    this.request();
  }

  async save() {
    this.pause();
    reflect(this);
    cancelAnimationFrame(this.frame);
    this.draw(performance.now());
    if (!this.ready) return;
    const s = this.state;
    const c = snapshot(this.canvas,s,this.guide,this.renderer.cam);
    const blob = await new Promise(resolve => c.toBlob(resolve,'image/png'));
    if (!blob) { announce('The image could not be saved.'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'skull-'+s.mode+'.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),60000);
  }

  async click(b) {
    const {pose,set,value,action} = b.dataset;
    const s = this.state;
    if (action === 'retry') return this.load(this.retry,false,this.retryGuide);
    if (pose) return this.pose(pose);
    if (action === 'jawTrace') return this.showStudy(true);
    if (this.fallback && ['mode','detail','fit'].includes(set)) {
      const next={...s,[set]:value};
      if (set === 'mode') next.detail='full';
      if (set !== 'fit') next.fit='current';
      this.state = this.retry = next;
      this.retryGuide = -1;
      this.traceHost.hidden = next.mode !== 'jaw';
      if (next.mode === 'jaw') this.showStudy();
      else this.traceStudy?.suspend();
      this.poster(poseName(next) || 'oblique');
      this.sync();
      return;
    }
    if (!this.ready) return;
    if (set === 'mode') {
      const detail = value === 'jaw' && s.mode === 'jaw' ? s.detail : 'full';
      const [yaw,pitch] = startPose(value,detail);
      return this.load({...s,mode:value,detail,fit:'current',yaw,pitch,zoom:1,pivot:-1});
    }
    if (set === 'fit' && s.mode === 'jaw') {
      if (value === s.fit) return;
      const start = {...s};
      this.pause();
      this.tween(start);
      this.state = {...s,fit:value};
      this.sync();
      return;
    }
    if (set === 'detail' && s.mode === 'jaw') {
      if (s.detail === value) return;
      this.pause();
      if (s.detail === 'full' || value === 'full') {
        this.tween(s);
        const [yaw,pitch] = startPose('jaw',value);
        this.state = {...s,detail:value,fit:'current',yaw,pitch,zoom:1};
      } else this.state = {...s,detail:value,fit:'current'};
      this.sync();
      return;
    }
    if (set === 'view') {
      this.pause();
      s.view = value;
      if (value === 'cut' && (s.open === 0 || s.open === 100)) s.open = 52;
      return this.sync();
    }
    if (set === 'contrast') return this.load({...s,contrast:value},true,this.guide);
    switch (action) {
      case 'locate': {
        const [yaw,pitch] = poses.crown;
        const slice = nearestSlice(landmarks[this.guide].point[2]);
        return this.load({...s,mode:'mri',yaw,pitch,outline:true,slice},true,this.guide);
      }
      case 'return': {
        const {yaw,pitch} = landmarks[this.guide];
        return this.load({...s,mode:'bone',yaw,pitch},true,this.guide);
      }
      case 'guide': return this.landmark(this.guide < 0 ? 0 : -1);
      case 'previous': return this.landmark((this.guide+landmarks.length-1)%landmarks.length);
      case 'next': return this.landmark((this.guide+1)%landmarks.length);
      case 'upSlice': case 'downSlice':
        this.guide = -1;
        s.slice = clamp(s.slice+(action === 'upSlice' ? 1 : -1),1,29);
        break;
      case 'flat':
        if (poseName(s) === 'crown' && s.zoom === 1) return this.reset();
        return this.pose('crown');
      case 'lowerTeeth': s.crowns = !s.crowns; break;
      case 'families': s.color = !s.color; break;
      case 'movejaw': {
        const playing = this.sweep;
        this.pause();
        if (!playing) {
          const to = s.hinge >= 14 ? 0 : 14;
          if (reduced.matches) s.hinge = to;
          else this.sweep = {time:performance.now(),from:s.hinge,to,duration:Math.max(520,Math.abs(to-s.hinge)*103)};
        }
        break;
      }
      case 'outline': s.outline = !s.outline; break;
      case 'fade': {
        this.pause();
        const old = {...s};
        if (s.opacity) this.lastOpacity = s.opacity;
        s.opacity = s.opacity ? 0 : this.lastOpacity || 46;
        this.tween(old);
        break;
      }
      case 'center': s.x = 0; s.y = 0; break;
      case 'sweep': {
        const playing = this.sweep;
        this.pause();
        if (!playing) {
          const to = s.open >= 99 ? 0 : 100;
          this.sweep = {time:performance.now(),from:s.open,to,duration:Math.max(1400,Math.abs(to-s.open)*68)};
        }
        break;
      }
      case 'plus': return this.zoom(1.16);
      case 'minus': return this.zoom(1/1.16);
      case 'reset': return this.reset();
      case 'spin': return this.spin();
      case 'expand': return this.expand(!this.root.hasAttribute('data-wide'));
      case 'copy': {
        const url = new URL(location.href);
        url.search = '';
        url.hash = this.hash();
        try { await navigator.clipboard.writeText(url.href); announce('Link to this skull view copied'); }
        catch { window.prompt('Copy this skull view',url.href); }
        return;
      }
      case 'camera': return this.save();
      default: return;
    }
    this.sync();
  }

  insideWindow(e) {
    if (this.state.mode !== 'reveal' || this.state.view !== 'window') return false;
    const {left,top,width,height} = this.canvas.getBoundingClientRect();
    const [x,y,r] = lensCircle(this.state,width,height);
    return Math.hypot(e.clientX-left-x,e.clientY-top-y) <= r;
  }

  shiftWindow(dx,dy) {
    const s = this.state;
    s.x = clamp(s.x+dx,-42,42);
    s.y = clamp(s.y+dy,-42,42);
    this.request();
  }

  listen() {
    const {root, canvas, touches} = this;
    root.addEventListener('click',event => {
      const b = event.target.closest('button');
      if (b) this.click(b);
    });
    root.addEventListener('input',({target}) => {
      if (!target.dataset.range) return;
      this.sweep = null;
      if (target.dataset.range === 'slice') this.guide = -1;
      this.state[target.dataset.range] = target.valueAsNumber;
      this.sync(false);
    });
    root.addEventListener('change',() => this.updateURL());
    canvas.addEventListener('pointerdown',event => {
      if (event.button !== 0 || !this.ready) return;
      canvas.setPointerCapture(event.pointerId);
      touches.set(event.pointerId,event);
      this.moveWindow = touches.size === 1 && this.insideWindow(event);
      canvas.classList.add('dragging');
      if (this.spinning) this.spin();
    });
    const distance = () => {
      const [a,b] = touches.values();
      return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    };
    canvas.addEventListener('pointermove',event => {
      const previous = touches.get(event.pointerId);
      if (!previous) {
        canvas.classList.toggle('on-window',this.insideWindow(event));
        return;
      }
      const before = touches.size === 2 && distance();
      touches.set(event.pointerId,event);
      if (touches.size === 2 && before > 1) this.zoom(distance()/before);
      if (touches.size === 1) {
        const span = Math.min(canvas.clientWidth,canvas.clientHeight);
        const dx = (event.clientX-previous.clientX)/span;
        const dy = (event.clientY-previous.clientY)/span;
        if (this.moveWindow) this.shiftWindow(dx*100,dy*100);
        else this.rotate(dx*184,dy*184);
      }
    });
    for (const name of ['pointerup','pointercancel','lostpointercapture']) {
      canvas.addEventListener(name,event => {
        if (!touches.delete(event.pointerId) || touches.size) return;
        canvas.classList.remove('dragging');
        this.sync();
      });
    }
    canvas.addEventListener('wheel',event => {
      if (!this.ready || event.metaKey) return;
      const z = this.state.zoom;
      if (!event.ctrlKey && (z <= .65 && event.deltaY > 0 || z >= 3.5 && event.deltaY < 0)) return;
      event.preventDefault();
      this.zoom(Math.exp(-clamp(event.deltaY*(event.deltaMode ? 16 : 1),-170,170)*(event.ctrlKey ? .009 : .0017)));
    },{passive:false});
    canvas.addEventListener('dblclick',() => this.reset());
    canvas.addEventListener('keydown',event => {
      if (!this.ready || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      const moves = {ArrowLeft:[-8,0], ArrowRight:[8,0], ArrowUp:[0,-8], ArrowDown:[0,8]};
      if (Object.hasOwn(moves,key)) {
        if (event.shiftKey && root.hasAttribute('data-window')) this.shiftWindow(...moves[key].map(v => v*.375));
        else this.rotate(...moves[key]);
      }
      else if (key === 'Home') this.reset();
      else if (key === ' ') this.spin();
      else if (key === '+' || key === '=') this.zoom(1.16);
      else if (key === '-') this.zoom(1/1.16);
      else return;
      event.preventDefault();
      if (!this.spinning) this.updateURL();
    });
    document.addEventListener('keydown',event => {
      if (!this.active || event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (root.hasAttribute('data-wide')) this.expand(false);
      else if (this.guide >= 0) this.landmark(-1);
    });
    document.addEventListener('visibilitychange',() => {
      if (document.hidden) {
        if (this.sweep) { this.sweep = null; reflect(this); }
      } else this.request();
    });
    canvas.addEventListener('webglcontextlost',event => {
      event.preventDefault();
      this.renderer = null;
      this.retry = {...this.state};
      this.retryGuide = this.guide;
      this.stills('3D was interrupted. Choose a still view or retry.',poseName(this.state));
    });
    canvas.addEventListener('webglcontextrestored',() => {
      if (this.active) this.load(this.retry,false,this.retryGuide);
    });
  }
}
