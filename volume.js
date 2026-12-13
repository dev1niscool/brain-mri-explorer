import {announce, icon} from './studio-kit.js?v=2';
import {loadVolumeData} from './volume-data.js?v=exhibit-2';

const VOLUME_WINDOWS = {flair: [.22,.89], t1: [.12,.48], t2: [.21,.54], merge: [.32,.9]};
const DETAIL_WINDOWS = {t2: [.11,.77], merge: [.29,.9]};
const DEFAULTS = {
  source: 't2', mode: 'shaded', selection: 'brain', quality: 'balanced',
  opacity: .94, floor: VOLUME_WINDOWS.t2[0], ceiling: VOLUME_WINDOWS.t2[1],
  cut: 0, axis: 'x', slice: 14, slab: 1, cutaway: false
};
// Axial levels that intersect the published brain mask, one-based.
const MASK_FIRST = 6, MASK_LAST = 26;
const DETAIL = {
  ...DEFAULTS, selection: 'detail', floor: DETAIL_WINDOWS.t2[0], ceiling: DETAIL_WINDOWS.t2[1]
};
const PRESETS = {
  depth: {...DEFAULTS, mode:'depth', floor:.41, ceiling:.93},
  cut: {...DEFAULTS, source:'t1', cut:.5, floor:.11, ceiling:.51},
  fluid: {...DEFAULTS, floor:.5, ceiling:.86, opacity:.87},
  tracks: {...DETAIL, cutaway:true}
};
const MODE_NOTES = {
  depth: 'Color marks the brightest point on each ray, from gold nearby to cyan farther away.',
  shaded: 'Light reveals contours where the MRI signal changes.',
  translucent: 'Layers of MRI signal blend into a see-through volume.',
  xray: 'An X-ray effect made by adding MRI signal along each line of sight.',
  mip: 'Each pixel shows the brightest signal along that line of sight.'
};
const CUT_NOTE = 'Pink outlines the estimated brain mask on the exposed cut.';
const SOURCE_LABELS = {flair:'FLAIR', t1:'T1', t2:'T2', merge:'MERGE'};
const CUT_LABELS = {x:'Cut from right', y:'Cut from front', z:'Cut from top'};

function slider(input, output, value, text) {
  input.value = value;
  input.setAttribute('aria-valuetext',text);
  input.style.setProperty('--fill',100*(value-input.min)/(input.max-input.min)+'%');
  output.textContent = text;
}

export class VolumeStudio {
  constructor(root, version) {
    this.root = root;
    this.version = version;
    this.active = false;
    this.events = new AbortController();
    this.q = selector => root.querySelector(selector);
    this.settings = {...DEFAULTS};
    this.volumeSettings = {...DEFAULTS};
    this.detailSettings = {...DETAIL};
    this.compass = this.q('.volume-compass').getContext('2d');
    this.cut = this.q('#volume-cut');
    this.cutValue = this.q('#volume-cut-value');
    this.sweepButton = this.q('#volume-sweep');
    this.motion = matchMedia('(prefers-reduced-motion:reduce)');
    const on = (el, type, fn) => el.addEventListener(type,fn,{signal:this.events.signal});
    for (const button of root.querySelectorAll('[data-volume-selection]')) {
      on(button,'click',() => this.selectView(button.dataset.volumeSelection));
    }
    on(this.q('#volume-source'),'change',event => {
      const source = event.target.value;
      this.stopSweep();
      const [floor,ceiling] = (this.isDetail ? DETAIL_WINDOWS : VOLUME_WINDOWS)[source];
      this.applySource({...this.settings,source,floor,ceiling});
    });
    for (const key of ['mode','quality','slab','axis']) {
      on(this.q('#volume-'+key),'change',event => {
        const value = event.target.value;
        this.stopSweep();
        this.settings[key] = key === 'slab' ? Number(value) : value;
        this.update();
      });
    }
    for (const key of ['opacity','floor','ceiling','cut','slice']) {
      on(this.q('#volume-'+key),'input',event => {
        const value = Number(event.target.value);
        this.stopSweep();
        this.settings[key] = value/(key === 'slice' ? 1 : 100);
        if (key === 'floor' && this.settings.floor >= this.settings.ceiling) this.settings.ceiling = this.settings.floor + .01;
        if (key === 'ceiling' && this.settings.ceiling <= this.settings.floor) this.settings.floor = this.settings.ceiling - .01;
        if (key === 'cut') this.direction = this.settings.cut > .5 ? -1 : 1;
        this.renderer?.preview();
        this.update();
      });
    }
    for (const button of root.querySelectorAll('[data-volume-camera]')) {
      on(button,'click',() => {
        this.stopSweep();
        const view = button.dataset.volumeCamera;
        if (this.isDetail) {
          this.settings.cutaway = view === 'cutaway';
          if (this.settings.cutaway) this.settings.slice = Math.max(MASK_FIRST,Math.min(MASK_LAST,this.settings.slice));
          this.update();
        }
        this.renderer?.setCamera(view);
      });
    }
    for (const button of root.querySelectorAll('[data-volume-tool]')) {
      const tool = button.dataset.volumeTool;
      button.innerHTML = icon(tool);
      on(button,'click',() => {
        this.stopSweep();
        if (tool === 'focus') this.renderer.reset();
        else this.renderer.zoom(tool === 'plus');
      });
    }
    this.q('#volume-snapshot').insertAdjacentHTML('afterbegin',icon('camera'));
    this.q('#volume-reset').insertAdjacentHTML('afterbegin',icon('reset'));
    this.q('.volume-stage-foot').insertAdjacentHTML('afterbegin',icon('drag'));
    this.sweepButton.insertAdjacentHTML('afterbegin',icon('play'));
    on(this.sweepButton,'click',() => this.sweeping ? this.stopSweep() : this.startSweep());
    on(this.cut,'pointerdown',() => this.stopSweep());
    on(document,'visibilitychange',() => { if (document.hidden) this.stopSweep(); });
    on(this.motion,'change',() => this.stopSweep());
    this.visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) this.stopSweep();
    });
    this.visibility.observe(this.q('.volume-viewport'));
    on(this.q('#volume-snapshot'),'click',() => this.saveImage());
    for (const button of root.querySelectorAll('[data-volume-look]')) {
      on(button,'click',() => this.study(button.dataset.volumeLook));
    }
    on(this.q('#volume-reset'),'click',() => {
      this.volumeSettings = {...DEFAULTS};
      this.detailSettings = {...DETAIL};
      this.applySource({...DEFAULTS},true);
    });
    on(this.q('#volume-retry'),'click',() => {
      if (this.retrySource) this.applySource(...this.retrySource);
      else this.initialize();
    });
    this.update();
    this.initialize();
  }

  get isDetail() { return this.settings.selection === 'detail'; }

  // A sweep only runs on request. Keep the camera fixed so movement always
  // represents the selected cut. Drop to a cheaper sample rate while moving.
  startSweep() {
    if (this.sweeping || !this.ready || !this.active || this.isDetail || document.hidden) return;
    const [lo,hi] = this.renderer.sweepBounds();
    this.sweeping = true;
    this.sweepButton.innerHTML = icon('pause')+'Pause';
    this.sweepButton.setAttribute('aria-label','Pause cut sweep');
    this.renderer.sweeping = true;
    this.direction ||= 1;
    let position = Math.min(hi,Math.max(lo,this.settings.cut));
    let last = performance.now();
    const step = now => {
      if (!this.sweeping) return;
      const elapsed = now-last;
      if (elapsed >= 1000/30 - 1) {
        last = now;
        const duration = this.motion.matches ? 13500 : 7500;
        position += this.direction * (hi-lo) * Math.min(180,elapsed)/duration;
        if (position <= lo || position >= hi) {
          this.direction = position >= hi ? -1 : 1;
          position = Math.min(hi,Math.max(lo,position));
        }
        this.settings.cut = position;
        this.updateCut();
        this.renderer.setCut(position);
      }
      this.sweepFrame = requestAnimationFrame(step);
    };
    this.q('#volume-empty-note').hidden = true;
    if (this.settings.mode === 'shaded' && this.settings.selection === 'brain') {
      this.q('#volume-mode-note').textContent = CUT_NOTE;
    }
    this.markPresets();
    this.sweepFrame = requestAnimationFrame(step);
  }

  stopSweep() {
    if (!this.sweeping) return;
    cancelAnimationFrame(this.sweepFrame);
    this.sweeping = false;
    this.sweepButton.innerHTML = icon('play')+'Sweep';
    this.sweepButton.setAttribute('aria-label','Play cut sweep');
    this.renderer.sweeping = false;
    this.settings.cut = Math.round(this.settings.cut*100)/100;
    this.update();
  }

  async study(name) {
    if (!PRESETS[name] || !this.ready) return;
    this.stopSweep();
    if (this.q('.volume-viewport').getBoundingClientRect().top < 0) {
      this.root.scrollIntoView({block:'start',behavior:this.motion.matches ? 'instant' : 'smooth'});
    }
    if (this.isDetail) this.detailSettings = {...this.settings};
    else this.volumeSettings = {...this.settings};
    await this.applySource({...PRESETS[name]},true,name === 'cut' ? 'side' : null);
  }

  saveImage() {
    if (!this.ready) return;
    this.stopSweep();
    const {source,mode,slice} = this.settings;
    const name = 'mri-volume-'+source+'-'+(this.isDetail ? 'slice-'+slice : mode)+'.png';
    try {
      this.renderer.snapshot().toBlob(blob => {
        if (!blob) { announce('Could not save this volume view.'); return; }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),30000);
      });
    } catch {
      announce('Could not save this volume view.');
    }
  }

  async initialize() {
    this.stopSweep();
    const previousView = this.renderer?.lastPreset;
    this.retrySource = null;
    this.loading?.abort();
    this.change?.abort();
    this.renderer?.dispose();
    this.renderer = null;
    this.ready = false;
    const loading = this.loading = new AbortController();
    this.showStatus('Loading the MRI volume…');
    this.enable(false);
    const asset = file => new URL('./public/data/'+file+'?v='+encodeURIComponent(this.version),document.baseURI);
    try {
      const [dataset,{VolumeRenderer}] = await Promise.all([
        loadVolumeData(asset,loading.signal),
        import('./volume-renderer.js?v='+encodeURIComponent(this.version))
      ]);
      if (loading.signal.aborted) return;
      this.dataset = dataset;
      this.renderer = new VolumeRenderer(this.q('[data-volume-canvas]'), {
        onError:error => this.fail(error),
        onInteraction:() => this.stopSweep(),
        onCamera:(basis,preset) => this.cameraChanged(basis,preset)
      });
      if (this.renderer.failed) return;
      this.renderer.setData(dataset,DEFAULTS);
      this.renderer.setActive(this.active);
      this.ready = true;
      const view = new URLSearchParams(location.search).get('volume');
      // A graphics retry restores the active study, even on an initial
      // detail deep link that has since been changed.
      const requested = !this.initialized && (view === 'detail' || view === 'cutaway')
        ? {...this.detailSettings, cutaway: view === 'cutaway'} : this.settings;
      this.settings = {...DEFAULTS};
      this.enable(true);
      this.update();
      await this.applySource({...requested},true,previousView);
      this.initialized = true;
    } catch (error) {
      if (!loading.signal.aborted) this.fail(error);
    }
  }

  selectView(selection) {
    if (selection === this.settings.selection) return;
    this.stopSweep();
    const preset = selection === 'detail' ? this.detailSettings : this.isDetail ? this.volumeSettings : this.settings;
    this.applySource({...preset,selection});
  }

  async applySource(next, resetCamera = false, camera = null) {
    this.stopSweep();
    this.change?.abort();
    this.retrySource = null;
    const change = this.change = new AbortController();
    this.q('#volume-status').hidden = true;
    if (!this.dataset.sources.has(next.source)) {
      this.showStatus('Loading '+SOURCE_LABELS[next.source]+'…');
      this.enable(false);
    }
    try {
      const source = await this.dataset.loadSource(next.source,change.signal);
      if (change.signal.aborted || !this.ready) return;
      this.renderer.setSource(source);
      if (!resetCamera) {
        if (this.isDetail) this.detailSettings = {...this.settings};
        else this.volumeSettings = {...this.settings};
      }
      this.settings = next;
      this.direction = next.cut > .5 ? -1 : 1;
      this.update();
      if (camera) this.renderer.setCamera(camera);
      else if (resetCamera) this.renderer.reset();
      this.q('#volume-status').hidden = true;
    } catch (error) {
      if (change.signal.aborted || !this.ready) return;
      this.update();
      this.retrySource = [next,resetCamera,camera];
      this.showStatus('Could not open '+SOURCE_LABELS[next.source]+'.',true);
    } finally {
      if (!change.signal.aborted && this.ready) {
        this.enable(true);
        this.root.setAttribute('aria-busy','false');
      }
    }
  }

  showStatus(message, failed = false) {
    this.root.setAttribute('aria-busy',String(!failed));
    this.q('#volume-status').hidden = false;
    this.q('#volume-status-text').textContent = message;
    this.q('#volume-retry').hidden = !failed;
    this.q('#volume-status a').hidden = !failed;
  }

  fail(error) {
    console.error('Volume Studio:',error);
    this.ready = false;
    this.stopSweep();
    this.retrySource = null;
    this.change?.abort();
    this.enable(false);
    this.renderer?.dispose();
    this.showStatus('The volume could not open. Check your connection and WebGL 2 support.',true);
  }

  enable(ready) {
    for (const el of this.root.querySelectorAll('[data-volume-control]')) el.disabled = !ready;
    this.sweepButton.disabled = !ready || this.settings.opacity === 0;
  }

  markPresets() {
    for (const button of this.root.querySelectorAll('[data-volume-look]')) {
      const preset = PRESETS[button.dataset.volumeLook];
      const current = !this.sweeping && Object.keys(preset).every(key => preset[key] === this.settings[key]);
      button.setAttribute('aria-pressed',String(current));
    }
  }

  updateCut() {
    const depth = Math.round(this.settings.cut*100);
    if (!this.sweeping || depth !== this.cut.valueAsNumber) {
      slider(this.cut,this.cutValue,depth,depth ? depth+'%' : 'Whole');
    }
  }

  update() {
    const settings = this.settings;
    const detail = this.isDetail;
    this.root.dataset.mode = detail ? 'detail' : settings.mode;
    this.root.toggleAttribute('data-face-on',detail && !settings.cutaway);
    this.q('#volume-slab-field').hidden = !detail || settings.cutaway;
    this.q('#volume-cutaway-note').hidden = !settings.cutaway;
    this.q('#volume-source').closest('label').classList.toggle('volume-field-full',settings.cutaway);
    this.q('.detail-scrub').hidden = !detail;
    this.q('.volume-compass').hidden = detail;
    this.q('#volume-detail-controls').hidden = !detail;
    for (const el of this.root.querySelectorAll('.detail-scrub [data-volume-camera]')) {
      el.setAttribute('aria-pressed',String((el.dataset.volumeCamera === 'cutaway') === settings.cutaway));
    }
    for (const el of this.root.querySelectorAll('[data-volume-standard]')) el.hidden = detail;
    for (const id of ['flair','t1']) {
      const option = this.q('#volume-source option[value='+id+']');
      option.hidden = option.disabled = detail;
    }
    this.q('.depth-key').hidden = detail || settings.mode !== 'depth';
    const other = settings.source === 't2' ? 'merge' : 't2';
    const compare = this.q('.detail-compare');
    compare.href = '#contrast?left='+settings.source+'&right='+other+'&slice='+settings.slice;
    compare.textContent = 'Compare slice '+settings.slice+' on '+SOURCE_LABELS[settings.source]+' and '+SOURCE_LABELS[other]+' →';
    this.q('#volume-cut-label').textContent = CUT_LABELS[settings.axis];
    const count = this.dataset?.sources.get(settings.source)?.dims[2] || 29;
    const slice = this.q('#volume-slice');
    slice.min = settings.cutaway ? MASK_FIRST : 1;
    slice.max = settings.cutaway ? MASK_LAST : count;
    slider(slice,this.q('#volume-slice-value'),settings.slice,settings.slice+' / '+count);
    for (const key of ['mode','quality','source','slab','axis']) this.q('#volume-'+key).value = settings[key];
    for (const key of ['opacity','floor','ceiling']) {
      const value = Math.round(settings[key]*100);
      slider(this.q('#volume-'+key),this.q('#volume-'+key+'-value'),value,value+'%');
    }
    this.updateCut();
    this.markPresets();
    for (const button of this.root.querySelectorAll('[data-volume-selection]')) {
      button.setAttribute('aria-pressed',String(button.dataset.volumeSelection === settings.selection));
    }
    const radius = (settings.slab-1)/2;
    const low = Math.max(1,settings.slice-radius);
    const high = Math.min(count,settings.slice+radius);
    const planes = settings.cutaway ? 'Cut at slice '+settings.slice : radius ? 'Min · slices '+low+'–'+high : 'Slice '+settings.slice+' of '+count;
    this.q('[data-volume-sampling]').textContent = SOURCE_LABELS[settings.source]+' · '+(detail ? planes : count+' axial slices');
    if (this.ready) {
      const gesture = detail ? 'tilt' : 'rotate';
      const shown = detail ? planes : this.q('#volume-mode').selectedOptions[0].text+' volume';
      this.renderer.canvas.setAttribute('aria-label',SOURCE_LABELS[settings.source]+' MRI. '+shown+'. Drag or press the arrow keys to '+gesture+'. Pinch, scroll or press plus or minus to zoom. Home resets the camera.');
    }
    this.q('[data-volume-gesture]').textContent = (detail ? 'Drag to tilt' : 'Drag to rotate')+' · Pinch or scroll to zoom';
    this.q('#volume-mode-note').textContent = settings.mode === 'shaded' && settings.selection === 'brain' && settings.cut > 0
      ? CUT_NOTE
      : MODE_NOTES[settings.mode];
    this.q('#volume-mask-note').hidden = settings.selection !== 'brain' && !settings.cutaway;
    this.sweepButton.disabled = !this.ready || settings.opacity === 0;
    if (this.ready) this.renderer.setSettings({...settings, bodyWindow: VOLUME_WINDOWS[settings.source]});
    const clipped = settings.cut >= (this.ready ? this.renderer.cutLimit : 1);
    this.q('#volume-empty-note').hidden = detail || (!clipped && settings.opacity > 0);
    this.q('#volume-empty-note').textContent = clipped ? 'Move the cut back to reveal the scan.' : 'Raise opacity to reveal the scan.';
  }

  // Project the world axes onto the camera basis. World x,y,z point toward
  // anatomical right, superior and posterior respectively.
  cameraChanged(basis, preset) {
    if (this.isDetail) return;
    for (const button of this.root.querySelectorAll('.volume-camera button')) {
      button.setAttribute('aria-pressed',String(button.dataset.volumeCamera === preset));
    }
    const ctx = this.compass;
    if (!ctx) return;
    ctx.setTransform(2,0,0,2,92,92);
    ctx.clearRect(-46,-46,92,92);
    ctx.font = '600 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1.4;
    const arms = [];
    for (const [axis,labels,color] of [[0,'RL','#ffacbe'],[1,'SI','#a8c6ff'],[2,'PA','#78ecdf']]) {
      for (const sign of [-1,1]) {
        const z = sign*basis[axis+8];
        if (z > -.94) arms.push({x:sign*basis[axis],y:-sign*basis[axis+4],z,color,label:labels[sign>0 ? 0 : 1]});
      }
    }
    for (const {x,y,z,label,color} of arms.sort((a,b) => a.z-b.z)) {
      ctx.globalAlpha = z < -.1 ? .56 : 1;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.lineTo(24*x,24*y);
      ctx.stroke();
      if (z > .9) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#040b15';
        ctx.strokeText(label,34*x,34*y);
        ctx.lineWidth = 1.4;
      }
      ctx.fillText(label,34*x,34*y);
    }
  }

  setActive(active) {
    this.active = Boolean(active);
    if (!this.active) this.stopSweep();
    this.renderer?.setActive(this.active);
  }

  dispose() {
    this.stopSweep();
    this.retrySource = null;
    this.loading?.abort();
    this.change?.abort();
    this.events.abort();
    this.visibility.disconnect();
    this.renderer?.dispose();
  }
}
