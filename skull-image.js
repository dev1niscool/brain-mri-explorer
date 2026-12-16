// Render a clean still from the live framebuffer. Use only controls and
// landmark names defined by the viewer. No URL, page title or metadata.
import {lensCircle, angleLabel, poseName} from './skull-geometry.js?v=fit-2';
import {describe, landmarks} from './skull-controls.js?v=fit-2';
import {sectionZ} from './atlas-scans.js?v=2';

export const anchor = (s,idx) => {
  const point = [...landmarks[idx].point];
  if (s.mode === 'mri') point[2] = sectionZ(s.slice-1);
  return point;
};

export function snapshot(source, s, guide, cam) {
  const out = document.createElement('canvas');
  const {width:w,height:h} = source;
  const unit = Math.max(11,Math.round(Math.min(w,h)*.029));
  const pad = Math.ceil(unit*1.18);
  out.width = w+pad*2;
  out.height = h+pad*2+unit*4;
  const g = out.getContext('2d');
  const bg = g.createRadialGradient(w/2,h*.42,0,w/2,h*.42,Math.max(w,h)*.66);
  bg.addColorStop(0,'#213d5c');
  bg.addColorStop(1,'#070f20');
  g.fillStyle = bg;
  g.fillRect(0,0,out.width,out.height);
  g.translate(pad,pad);
  g.drawImage(source,0,0);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 '+unit+'px system-ui';
  if (s.mode === 'mri' && poseName(s) === 'crown') {
    g.fillStyle = '#c5dcff';
    for (const [letter,x,y] of [['A',w/2,0],['P',w/2,h],['L',0,h/2],['R',w,h/2]]) g.fillText(letter,x,y);
  }
  if (guide>=0 || s.mode === 'reveal' && s.view === 'window') {
    const [cx,cy,r] = guide<0 ? lensCircle(s,w,h) : [...cam.project(anchor(s,guide)).slice(0,2),unit*1.1];
    g.save();
    g.beginPath(); g.rect(0,0,w,h); g.clip();
    g.beginPath(); g.arc(cx,cy,r,0,Math.PI*2);
    g.strokeStyle = '#07112288';
    g.lineWidth = unit*.28;
    g.stroke();
    g.strokeStyle = s.mode === 'mri' ? '#aeeaff' : '#fff0ce';
    g.lineWidth = unit*.14;
    g.stroke();
    g.restore();
  }
  const title = guide>=0 ? landmarks[guide].name : s.mode==='jaw' && s.detail!=='full' ? 'Lower jaw' : 'Skull';
  const subtitle = s.mode === 'bone' ? angleLabel(s) : describe(s);
  g.fillStyle = '#edf5ff';
  g.font = '600 '+Math.round(1.28*unit)+'px system-ui';
  g.fillText(title,w/2,h+unit*2,w);
  g.fillStyle = '#b2c9e8';
  g.font = '500 '+unit+'px system-ui';
  if (s.mode === 'jaw') {
    g.font = '500 '+Math.max(10,Math.round(.79*unit))+'px system-ui';
    const caption = s.detail==='map' ? 'Teal · Near traces     Ivory · Interpolated     Amber · Beyond scans' :
      s.detail==='lower' ? (s.fit==='earlier'?'Earlier fit':'Revised fit')+' · Lower chin estimated' : 'MRI-guided jaw · Illustrative hinge';
    const credit = s.detail==='full'||s.crowns ? '   /   Crowns adapted from University of Dundee · CC BY 4.0' : '';
    g.fillText(caption+credit,w/2,h+unit*3.66,w*.94);
  } else g.fillText('MRI estimate · '+subtitle,w/2,h+unit*3.66,w);
  return out;
}
