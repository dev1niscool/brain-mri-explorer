// Single shared loader for the cutaway, light sculpture and contrast workbench.
import {readSource, gzipBytes} from './volume-data.js?v=exhibit-2';

const asset=file=>'./public/data/'+file;
const loaded=new Map();
export function once(key,load){
  if(!loaded.has(key))loaded.set(key,Promise.resolve().then(load).catch(error=>{
    loaded.delete(key);throw error;
  }));
  return loaded.get(key);
}
export const contrastNames={t1:'T1',t2:'T2',flair:'FLAIR',merge:'MERGE'};
export const sliceSize=512*512;
export const sectionZ=z=>(z+.5)*6.50008347-96;
export const readJSON=path=>once(path,async()=>{
  const response=await fetch(asset(path));
  if(!response.ok)throw new Error('Scan index unavailable');
  return response.json();
});
export const regional=()=>readJSON('research/atlas.json').then(json=>json.regional.regions);

export function nativeScan(key){
  return once('volume-'+key,async()=>{
    const index=await readJSON('linked-series.json');
    const scan=await readSource(asset,index,key);
    const t1=index.series.find(s=>s.id==='t1-axial');
    if(scan.dims.join(',')!=='512,512,29'||scan.affine.some((v,i)=>Math.abs(v-t1.affine[i])>.001))
      throw new Error('A matching axial image is required');
    return scan;
  });
}

export function maskedScan(key) {
  return once('texture-'+key,async()=>{
    const [source,mask]=await Promise.all([
      nativeScan(key),
      once('mask',()=>gzipBytes(asset,'atlas/sections.bin.gz',29*sliceSize))
    ]);
    const {data,window:[low,high]}=source;
    // RG8 texture: windowed MRI signal and exact cross-section of the smoothed shell.
    const texture=new Uint8Array(data.length*2);
    const score=[];
    for(let z=0;z<29;z++){
      let count=0,strength=0;
      for(let i=z*sliceSize,end=i+sliceSize;i<end;i++){
        if(mask[i]!==1)continue;
        const sample=Math.min(255,Math.max(0,Math.round((data[i]-low)*255/(high-low))));
        texture[2*i]=sample;texture[2*i+1]=255;
        count++;strength+=sample;
      }
      score.push({count,brightness:count?strength/count:0});
    }
    const sampled=score.filter(s=>s.count);
    const largest=Math.max(...sampled.map(s=>s.count));
    const min=Math.min(...sampled.map(s=>s.brightness));
    const max=Math.max(...sampled.map(s=>s.brightness));
    score.forEach(s=>{
      s.area=s.count/largest;
      s.tone=s.count?(s.brightness-min)/(max-min||1):0;
    });
    return {key,texture,score};
  });
}
