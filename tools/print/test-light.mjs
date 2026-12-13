// Exercise actual display pixels as well as a known asymmetric signal.
// Pass an optional output directory to audit the binary parts independently.
import {strict as assert} from 'node:assert';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lightSpecs,lightImage,plateMesh,footMesh,plate,lightState,lightLink,transmission} from '../../light-geometry.js';
import {maskedScan} from '../../atlas-scans.js';
import {sagittal,coronal} from '../../atlas-split.js';
import {scaledSTL} from '../../print-planner.js';

const dir=process.argv[2];
const root=new URL('../../',import.meta.url);
globalThis.fetch=async file=>{
  const path=new URL(file,root);
  if(!path.href.startsWith(new URL('public/data/',root).href))throw new Error('Unexpected test resource');
  return new Response(await readFile(fileURLToPath(path)));
};
const {cols,rows,pitch,max,min,tab}=plate;
assert.equal((cols-1)*pitch,100);
assert.equal(Math.round((rows-1)*pitch*10),1064);
assert.equal(max,3.2);assert.equal(min,.8);
assert.equal(lightState('#print?model=light&scan=t1&slice=143').slice,25);
assert.equal(lightState('#print?model=light&scan=__proto__').key,'t2');
assert.equal(lightState('#print?model=light&scan=sag&slice=0').slice,3);
assert.equal(lightState('#print?model=halo'),null);
assert.equal(lightLink({key:'sag',slice:12}), '#print?model=light&scan=sag&slice=12');
function stats(data){
  let low=Infinity,high=0,delta=0,changed=0;
  for(let i=0;i<data.length;i++){
    const j=Math.floor(i/cols),x=i%cols,t=data[i];
    if(t<3.15)changed++;
    low=Math.min(low,t);high=Math.max(high,t);
    if(j>0)delta=Math.max(delta,t-data[i-cols]);
    if(j*pitch<=tab||!x||x===cols-1||j===rows-1)assert.ok(Math.abs(t-max)<.00001);
  }
  assert.ok(low>=min-.0001&&low<2&&high<=max+.0001&&changed>1200);
  assert.ok(delta<.361);
  return {low,high,delta,changed};
}
assert.ok(transmission(min)>.999&&transmission(max)<.001);
// A bright upper right patch in the raw axial grid should appear high
// and on the viewer's left in the front-facing radiological convention.
const patch=new Uint8Array(512*512*2);
for(let x=270;x<=354;x++)for(let y=260;y<=379;y++){
  patch[2*(y*512+x)]=255;patch[2*(y*512+x)+1]=255;
}
const sample=lightImage(patch,'t2');
stats(sample);
assert.ok(sample[190*cols+94]<.81);
assert.ok(sample[190*cols+156]>3.19);
assert.ok(sample[76*cols+94]>3.19);
patch.fill(0);
assert.throws(()=>lightImage(patch,'t2'));
let count=0;
for(const [key,spec] of Object.entries(lightSpecs)){
  const {texture}=await (key==='sag'?sagittal():key==='cor'?coronal():maskedScan(key));
  for(let i=spec.first;i<=spec.last;i++){
    const size=512*512*2;
    const s=lightImage(texture.subarray((i-1)*size,i*size),key);
    stats(s);
    const mesh=plateMesh(s);
    assert.equal(mesh.indices.length/3,(cols-1)*(rows-1)*2+6*(cols+rows-2));
    assert.ok(mesh.vertices.length/3>cols*rows);
    assert.ok(mesh.vertices.every(Number.isFinite));
    for(let k=0;k<s.length;k++)assert.ok(Math.abs(mesh.vertices[3*k+1]+s[k]-max/2)<.00001);
    if(dir&&[spec.first,spec.start,spec.last].includes(i)){
      await writeFile(join(dir,'light-'+key+'-'+i+'.stl'),Buffer.from(scaledSTL([mesh],100)));
      await writeFile(join(dir,'light-'+key+'-'+i+'.array'),Buffer.from(s.buffer));
    }
    count++;
  }
}
assert.equal(count,122);
const rail=footMesh();
assert.ok(rail.indices.length>90);
if(dir)await writeFile(join(dir,'light-foot.stl'),Buffer.from(scaledSTL([rail],100)));
console.log('PASS',count,'light prints · slice orientation, base fit, overhang bound and model topology counts');
