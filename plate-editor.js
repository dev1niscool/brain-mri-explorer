import {unpack} from './atlas-render.js?v=2';
import {lettering, engrave, LIMIT, RELIEF} from './nameplate.js?v=1';

// Use the top triangles from the actual STL patch for a legible, head-on
// proof. This also works on phones without a usable WebGL context.
function drawProof(canvas,patch) {
  const ctx=canvas.getContext('2d'), px=canvas.width/104;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if (!patch) return;
  const {vertices:v,indices:idx}=patch;
  ctx.beginPath();
  for (let i=idx.length-3*patch.raised;i<idx.length;i+=3) {
    const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
    const h=j=>.6*(v[j+1]-62)+.8*(v[j+2]-16);
    if (Math.min(h(a),h(b),h(c))<.5) continue;
    for (const j of [a,b,c]) {
      const u=-v[j],t=-.8*(v[j+1]-62)+.6*(v[j+2]-16);
      if (j===a) ctx.moveTo((52+u)*px,(10-t)*px);
      else ctx.lineTo((52+u)*px,(10-t)*px);
    }
    ctx.closePath();
  }
  ctx.fillStyle='#ffe4bb';
  ctx.fill();
}

export class PlateEditor {
  constructor(studio) {
    this.studio=studio;
    this.field=studio.q('#stand-label');
    this.field.value='';
    this.note=studio.q('[data-label-status]');
    this.clear=studio.q('[data-clear-label]');
    this.proof=studio.q('.lab-proof');
    studio.on(this.field,'focus',()=>this.focus());
    studio.on(this.field,'input',()=>{
      this.focus();
      this.apply();
    });
    studio.on(this.clear,'click',()=>{
      this.clearText();
      this.field.focus({preventScroll:true});
    });
    studio.on(window,'pagehide',()=>this.clearText());
    this.controls();
  }
  clearText() {
    this.field.value='';
    this.apply();
  }
  controls() {
    const n=Array.from(this.field.value.normalize('NFC')).length;
    this.clear.disabled=!n;
    this.studio.q('[data-label-count]').textContent=n+' / '+LIMIT;
  }
  focus() {
    const s=this.studio;
    if (s.mode==='strata' && s.pose!=='label' && s.box && !s.previewUnavailable) s.setPose('label');
  }
  async load() {
    if (this.font || this.loading) return;
    this.loading=true;
    this.failed=false;
    try {
      const data=await unpack(this.studio.assetUrl('five-scans/relief.json.gz'),this.studio.events.signal);
      this.font=JSON.parse(new TextDecoder().decode(data));
    } catch {
      this.failed=true;
    } finally {
      this.loading=false;
    }
    if (this.studio.mode==='strata' && !this.studio.disposed) this.apply();
  }
  apply() {
    const s=this.studio;
    this.controls();
    const part=s.parts.strata;
    this.error='';
    this.patch=null;
    if (this.field.value.trim()) {
      if (!this.font) {
        this.error=this.failed ? 'Could not load lettering. Clear the field or reselect Strata to retry.' : 'Preparing type…';
        if (!this.failed) this.load();
      } else {
        try {
          this.patch=lettering(this.font,this.field.value);
        } catch (error) {
          this.error=error instanceof RangeError ? error.message : 'Could not build this label.';
        }
      }
    }
    if (part) {
      try {
        const mesh=engrave(part.blank,this.patch);
        if (mesh!==part.source) s.updateStand(mesh,this.patch?.raised||0);
      } catch {
        this.patch=null;
        this.error='Could not prepare this nameplate. Clear the field to print a blank plate.';
      }
    }
    this.field.setAttribute('aria-invalid',String(Boolean(this.error && !this.loading)));
    this.proof.hidden=!this.patch;
    drawProof(this.proof.querySelector('canvas'),this.patch);
    if (s.mode==='strata') this.status();
    if (s.mode==='strata' && s.box) s.updatePlan();
  }
  status() {
    const s=this.studio;
    const factor=s.scale.valueAsNumber/100;
    const height=(this.patch?.capHeight||0)*factor;
    const fine=height<4 || RELIEF*factor<.55 || this.patch?.em*factor<7;
    this.note.dataset.warn=Boolean(this.error || (this.patch && fine));
    this.note.textContent=this.error || (this.patch
      ? height.toFixed(1)+' mm capitals · '+(RELIEF*factor).toFixed(2)+' mm relief.'+
        (fine ? ' Fine strokes may disappear. Shorten the label or increase the scale.' : '')
      : 'Leave blank for a smooth panel.');
    if (this.error) {
      s.q('[data-print-zip]').disabled=true;
      s.q('[data-print-export="1"]').disabled=true;
    }
  }
}
