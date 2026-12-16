// The plate is the source of truth. Exploded poses never enter an export.
import {lettering} from './nameplate.js?v=1';
import {scaledSTL} from './print-planner.js?v=3';
import {printArchive} from './print-files.js?v=1';
import {loadGroup} from './layer-stream.js?v=1';

export const kitPath='./public/data/skull-print/';
export const standIds=['gallery','y'];
export const catalog={
  skull:['Upper shell','Large flat rim down. Keep supports clear of both pin holes.'],
  cap:['Lid','Flat rim down. Check supports inside the dome.'],
  jaw:['Jaw','Lower edge down and teeth up. Add supports and a brim.'],
  insert:['Mini brain','Already sized to fit. Print with supports and a brim.'],
  key:['Pin × 2','Print this file twice, upright, with a brim.'],
  fit:['Test block','Holes face the bed. Turn it over to test both pins.'],
  gallery:['Gallery','Flat base down. Check the lettering in layer preview.'],
  y:['Open Y','Flat base down. Check the contact cups in layer preview.']
};
const ids=Object.keys(catalog);
export const printSizes={"cap":[149.6385,174.599,62.2179],"skull":[150.359,191.2966,115.1151],"jaw":[118.7527,97.565,93.7656],"key":[6,6,10.8],"fit":[26,14,7.88],"insert":[106.6699,125.1445,105.1348],"gallery":[148,168.8,110.8893],"y":[148,162,99.6878]};
export const required=['skull','cap','jaw','insert','key','fit'];
export function kitState(hash){
  const [address,params]=hash.split('?');
  if(address!=='#print')return;
  const p=new URLSearchParams(params);
  if(p.get('model')!=='skull')return;
  const scale=Number(p.get('scale'));
  const stand=p.get('stand')==='y'?'y':'gallery';
  const focus=p.get('part');
  return {stand,scale:Number.isInteger(scale)&&scale>=85&&scale<=100?scale:100,
    lift:p.get('view')==='open' ? .5 : p.get('view')==='apart'?1:0,
    part:required.concat(stand).includes(focus)?focus:''};
}

export function kitLink({stand,scale,lift,part}){
  const p=new URLSearchParams({model:'skull'});
  if(stand==='y')p.set('stand','y');
  if(scale!==100)p.set('scale',String(scale));
  if(part)p.set('part',part);
  else if(lift>.25)p.set('view',lift>.75?'apart':'open');
  return '#print?'+p;
}

export async function plates(){
  const groups=await Promise.all(['base','stands','insert'].map(k=>loadGroup(kitPath+k+'.mesh.gz'+(k==='insert'?'':'?v=fit-2'))));
  const parts=Object.fromEntries(groups.flat().map(part=>[part.id,part]));
  for(const id of ids){
    const part=parts[id];
    if(!part||part.offset?.length!==3||part.fields?.length!==1)throw Error('Incomplete print kit');
  }
  return parts;
}

// Replace exactly two planar facets. Snap to the four real float32 corner
// vertices. The stand and the relief share the same indexed edges.
function panel(m){
  const v=m.vertices,idx=m.indices;
  const frame=[[-52,-10],[52,-10],[52,10],[-52,10]];
  const corners=frame.map(([u,v])=>[-u,72.6-.8*v,14.25+.6*v]);
  const match=corners.map(([x,y,z])=>{
    const found=[];
    for(let i=0;i<v.length;i+=3){
      if(Math.abs(v[i]-x)<1e-4&&Math.abs(v[i+1]-y)<1e-4&&Math.abs(v[i+2]-z)<1e-4)found.push(i/3);
    }
    if(found.length!==1)throw Error('Stand panel mismatch');
    return found[0];
  });
  const face=new Set(match), keep=[];
  for(let i=0;i<idx.length;i+=3){
    if(face.has(idx[i])&&face.has(idx[i+1])&&face.has(idx[i+2]))continue;
    keep.push(idx[i],idx[i+1],idx[i+2]);
  }
  if(keep.length!==idx.length-6)throw Error('Stand panel mismatch');
  return {match,keep};
}

export function personalize(blank,font,text){
  const patch=lettering(font,text);
  if(!patch)return {part:blank,patch:null};
  const {match,keep}=panel(blank);
  const count=blank.vertices.length/3;
  const vertices=new Float32Array(blank.vertices.length+patch.vertices.length-12);
  vertices.set(blank.vertices);
  const centerX=(vertices[3*match[0]]+vertices[3*match[1]])/2;
  for(let i=12;i<patch.vertices.length;i+=3){
    const j=count*3+i-12;
    vertices[j]=patch.vertices[i]+centerX;
    vertices[j+1]=patch.vertices[i+1]+10.6;
    vertices[j+2]=patch.vertices[i+2]-1.75;
  }
  const index=new Uint32Array(keep.length+patch.indices.length);
  index.set(keep);
  patch.indices.forEach((k,i)=>index[keep.length+i]=k<4?match[k]:count+k-4);
  const ambient=new Uint8Array(vertices.length/3).fill(255);
  ambient.set(blank.fields[0]);
  return {patch,part:{...blank,fields:[ambient],vertices,indices:index,raised:patch.raised}};
}

async function fetchFile(path){
  const r=await fetch(path);
  if(!r.ok)throw Error('Print notes unavailable');
  return r.arrayBuffer();
}

export async function archive(parts,requested,percent){
  const [guide,notes,credits]=await Promise.all([
    fetchFile(kitPath+'skull-guide.pdf?v=fit-2'), fetchFile(kitPath+'skull-guide.txt?v=fit-2'), fetchFile('./public/data/face/CREDITS.md')
  ]);
  const files=requested.map(k=>{
    if(!ids.includes(k)||!parts[k])throw Error('Choose the parts to include');
    return [k+'.stl',scaledSTL([parts[k]],percent)];
  });
  const note=[
    'Parts included at '+percent+'% scale',requested.map(k=>k+'.stl').join(', '),'',
    'Import at 100% in millimeters. Keep every part at the same scale.',
    'Print two copies of key.stl. Use fit.stl to test both pins before printing the shell.',
    'Print a matching jaw and stand from the same kit. See the included assembly guide.',
    'Dental crowns adapted from University of Dundee, School of Dentistry, CC BY 4.0.',
    'All source links and changes are listed in CREDITS.txt.',''
  ].join('\r\n');
  files.push(['SCALE.txt',note],['skull-guide.pdf',guide],['skull-guide.txt',notes],['CREDITS.txt',credits]);
  return printArchive(files);
}
