import {loadVolumeData} from './volume-data.js?v=detail-1';

const VOLUME_WINDOWS = {t1: [.12,.48], t2: [.21,.54], merge: [.32,.9]};
const DETAIL_WINDOWS = {t2: [.11,.77], merge: [.29,.9]};
const DEFAULTS = {
  source: 't2', mode: 'shaded', selection: 'brain', quality: 'balanced',
  opacity: .94, floor: VOLUME_WINDOWS.t2[0], ceiling: VOLUME_WINDOWS.t2[1],
  cut: 0, slice: 14, slab: 1, cutaway: false
};
// Axial levels that intersect the published brain mask, one-based.
const MASK_FIRST = 6, MASK_LAST = 26;
const DETAIL = {
  ...DEFAULTS, selection: 'detail', floor: DETAIL_WINDOWS.t2[0], ceiling: DETAIL_WINDOWS.t2[1]
};
const MODE_NOTES = {
  shaded: 'Light follows local changes in MRI signal to bring out contours.',
  translucent: 'Layers of MRI signal blend together into a see-through volume.',
  xray: 'An X-ray effect made by adding MRI signal along each line of sight.',
  mip: 'The brightest signal along each line of sight determines the image.'
};
const SOURCE_LABELS = {t1: 'T1', t2: 'T2', merge: 'MERGE'};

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
    const on = (el, type, fn) => el.addEventListener(type,fn,{signal:this.events.signal});
    for (const button of root.querySelectorAll('[data-volume-selection]')) {
      on(button,'click',() => this.selectView(button.dataset.volumeSelection));
    }
    on(this.q('#volume-source'),'change',event => {
      const source = event.target.value;
      const [floor,ceiling] = (this.isDetail ? DETAIL_WINDOWS : VOLUME_WINDOWS)[source];
      this.applySource({...this.settings,source,floor,ceiling});
    });
    for (const key of ['mode','quality','slab']) {
      on(this.q('#volume-'+key),'change',event => {
        this.settings[key] = key === 'slab' ? Number(event.target.value) : event.target.value;
        this.update();
      });
    }
    for (const key of ['opacity','floor','ceiling','cut','slice']) {
      on(this.q('#volume-'+key),'input',event => {
        this.settings[key] = Number(event.target.value)/(key === 'slice' ? 1 : 100);
        if (key === 'floor' && this.settings.floor >= this.settings.ceiling) this.settings.ceiling = this.settings.floor + .01;
        if (key === 'ceiling' && this.settings.ceiling <= this.settings.floor) this.settings.floor = this.settings.ceiling - .01;
        this.update();
      });
    }
    for (const button of root.querySelectorAll('[data-volume-camera]')) {
      on(button,'click',() => {
        const view = button.dataset.volumeCamera;
        if (this.isDetail) {
          this.settings.cutaway = view === 'cutaway';
          if (this.settings.cutaway) this.settings.slice = Math.max(MASK_FIRST,Math.min(MASK_LAST,this.settings.slice));
          this.update();
        }
        this.renderer?.setCamera(view);
      });
    }
    on(this.q('#volume-reset'),'click',() => {
      this.volumeSettings = {...DEFAULTS};
      this.detailSettings = {...DETAIL};
      this.applySource({...DEFAULTS},true);
    });
    on(this.q('#volume-retry'),'click',() => {
      if (this.retrySource) this.applySource(this.retrySource);
      else this.initialize();
    });
    this.update();
    this.initialize();
  }

  get isDetail() { return this.settings.selection === 'detail'; }

  async initialize() {
    this.retrySource = null;
    this.loading?.abort();
    this.change?.abort();
    this.renderer?.dispose();
    this.renderer = null;
    this.ready = false;
    const loading = this.loading = new AbortController();
    this.showStatus('Loading the native MRI volume…');
    this.q('#volume-retry').hidden = true;
    this.enable(false);
    const asset = file => new URL('./public/data/'+file+'?v='+encodeURIComponent(this.version),document.baseURI);
    try {
      const [dataset,{VolumeRenderer}] = await Promise.all([
        loadVolumeData(asset,loading.signal),
        import('./volume-renderer.js?v='+encodeURIComponent(this.version))
      ]);
      if (loading.signal.aborted) return;
      this.dataset = dataset;
      this.renderer = new VolumeRenderer(this.q('[data-volume-canvas]'), {onError:error => this.fail(error)});
      if (this.renderer.failed) return;
      this.renderer.setData(dataset,DEFAULTS);
      this.renderer.setActive(this.active);
      this.ready = true;
      const view = new URLSearchParams(location.search).get('volume');
      const requested = view === 'detail' || view === 'cutaway'
        ? {...this.detailSettings, cutaway: view === 'cutaway'} : this.settings;
      this.settings = {...DEFAULTS};
      this.enable(true);
      this.update();
      await this.applySource({...requested},true);
    } catch (error) {
      if (!loading.signal.aborted) this.fail(error);
    }
  }

  selectView(selection) {
    if (this.isDetail) this.detailSettings = {...this.settings};
    else this.volumeSettings = {...this.settings};
    const preset = selection === 'detail' ? this.detailSettings : this.volumeSettings;
    this.applySource({...preset,selection});
  }

  async applySource(next, resetCamera = false) {
    this.change?.abort();
    this.retrySource = null;
    const change = this.change = new AbortController();
    this.q('#volume-retry').hidden = true;
    this.q('#volume-status').hidden = true;
    if (!this.dataset.sources.has(next.source)) {
      this.showStatus('Loading '+SOURCE_LABELS[next.source]+'…');
      this.enable(false);
    }
    try {
      const source = await this.dataset.loadSource(next.source, change.signal);
      if (change.signal.aborted || !this.ready) return;
      this.renderer.setSource(source);
      this.settings = next;
      this.update();
      if (resetCamera) this.renderer.reset();
      this.q('#volume-status').hidden = true;
    } catch (error) {
      if (change.signal.aborted || !this.ready) return;
      this.update();
      this.retrySource = next;
      this.showStatus('Could not open '+SOURCE_LABELS[next.source]+'.');
      this.q('#volume-retry').hidden = false;
    } finally {
      if (!change.signal.aborted && this.ready) {
        this.enable(true);
        this.root.setAttribute('aria-busy','false');
      }
    }
  }

  showStatus(message) {
    this.root.setAttribute('aria-busy','true');
    this.q('#volume-status').hidden = false;
    this.q('#volume-status-text').textContent = message;
  }

  fail(error) {
    console.error('Volume Studio:',error);
    this.ready = false;
    this.retrySource = null;
    this.change?.abort();
    this.enable(false);
    this.renderer?.dispose();
    this.showStatus('The volume could not open. Retry with WebGL 2 enabled.');
    this.q('#volume-retry').hidden = false;
    this.root.setAttribute('aria-busy','false');
  }

  enable(ready) {
    for (const el of this.root.querySelectorAll('[data-volume-control]')) el.disabled = !ready;
  }

  update() {
    const settings = this.settings;
    const detail = this.isDetail;
    this.q('#volume-slab-field').hidden = settings.cutaway;
    this.q('#volume-cutaway-note').hidden = !settings.cutaway;
    for (const el of this.root.querySelectorAll('#volume-detail-controls [data-volume-camera]')) {
      el.setAttribute('aria-pressed',String((el.dataset.volumeCamera === 'cutaway') === settings.cutaway));
    }
    for (const el of this.root.querySelectorAll('[data-volume-standard]')) el.hidden = detail;
    this.q('#volume-detail-controls').hidden = !detail;
    this.q('#volume-source option[value=t1]').hidden = detail;
    this.q('#volume-source option[value=t1]').disabled = detail;
    const count = this.dataset?.sources.get(settings.source)?.dims[2] || 29;
    this.q('#volume-slice').min = settings.cutaway ? MASK_FIRST : 1;
    this.q('#volume-slice').max = settings.cutaway ? MASK_LAST : count;
    for (const key of ['mode','quality','source','slab','slice']) this.q('#volume-'+key).value = settings[key];
    for (const key of ['opacity','floor','ceiling','cut']) {
      const value = Math.round(settings[key]*100);
      this.q('#volume-'+key).value = value;
      this.q('#volume-'+key+'-value').textContent = key === 'cut' && !value ? 'Whole' : value+'%';
    }
    for (const button of this.root.querySelectorAll('[data-volume-selection]')) {
      button.setAttribute('aria-pressed',String(button.dataset.volumeSelection === settings.selection));
    }
    const radius = (settings.slab - 1)/2;
    const low = Math.max(1,settings.slice - radius);
    const high = Math.min(count,settings.slice + radius);
    const planes = settings.cutaway ? 'Cut at slice '+settings.slice : radius ? 'Min · slices '+low+'–'+high : 'Slice '+settings.slice+' of '+count;
    this.q('#volume-slice-value').textContent = settings.slice+' / '+count;
    this.q('[data-volume-sampling]').textContent = SOURCE_LABELS[settings.source]+' · '+(detail ? planes : count+' axial slices');
    this.q('[data-volume-gesture]').textContent = (detail ? 'Drag to tilt' : 'Drag to rotate')+' · Pinch or scroll to zoom';
    this.q('#volume-mode-note').textContent = MODE_NOTES[settings.mode];
    this.q('#volume-mask-note').hidden = settings.selection !== 'brain' && !settings.cutaway;
    this.q('#volume-empty-note').hidden = detail || (settings.cut < 1 && settings.opacity > 0);
    this.q('#volume-empty-note').textContent = settings.cut >= 1 ? 'Move the cut back to reveal the scan.' : 'Raise opacity to reveal the scan.';
    if (this.ready) this.renderer.setSettings({...settings, bodyWindow: VOLUME_WINDOWS[settings.source]});
  }

  setActive(active) {
    this.active = Boolean(active);
    this.renderer?.setActive(this.active);
  }

  dispose() {
    this.retrySource = null;
    this.loading?.abort();
    this.change?.abort();
    this.events.abort();
    this.renderer?.dispose();
  }
}
