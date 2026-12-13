import {strict as assert} from 'node:assert';
import {readFileSync as read} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {camera,decode,dot} from '../../atlas-render.js';
import {splitView,splitPieces,section,placePoint} from '../../atlas-split.js';
const file=name=>new URL('../../public/data/atlas/'+name,import.meta.url);
const b=gunzipSync(read(file('hemispheres.bin.gz')));
const parts=decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
const {plane}=JSON.parse(read(file('sagittal.json')));
assert.ok(parts[0].center[0]<0 && parts[1].center[0]>0);
for(const part of parts)assert.equal(part.attribute.length,part.vertices.length/3);
for(const i of [3,9,11,12,13,14,21]){
  const s=section(plane,i);
  assert.ok(Math.abs(Math.hypot(...s.axis)-1)<1e-6 && s.axis[0]>.99);
  for(const [a,c] of [[0,0],[1,1],[0,1],[.5,.5]]){
    const xyz=s.origin.map((v,k)=>v+s.u[k]*a+s.v[k]*c);
    assert.ok(Math.abs(dot(xyz,s.axis)-s.cut)<.0001);
    for(let j=0;j<3;j++)assert.ok(Math.abs(xyz[j]-(plane[j][0]*i+plane[j][1]*(a*512-.5)+plane[j][2]*(c*512-.5)+plane[j][3]))<.00001);
  }
}
const init={yaw:-90,pitch:0,roll:0,span:194,zoom:1,center:[0,0,14]};
for (const [w,h] of [[320,380],[280,316],[740,598],[1010,375],[411,650],[610,608]]){
  for (const side of ['both','left','right']){
    for (const aperture of [0,.25,.5,.75,1]){
      const state={side,aperture,splitType:'folds'};
      const view=splitView(state,init,w,h);
      const cam=camera(view,w,h);
      const list=splitPieces(state,cam);
      assert.equal(list.length,side==='both'?2:1);
      const bounds=[];
      for (const piece of list){
        const idx=piece.sign<0?0:1;
        const mesh=parts[idx],pts=mesh.vertices;
        const low=[1e6,1e6],high=[-1e6,-1e6];
        if(aperture===1){
          const tip=placePoint(piece,[-piece.sign,0,0]),base=placePoint(piece,[0,0,0]);
          assert.ok(dot(tip.map((v,i)=>v-base[i]),cam.w)>.9999);
        }
        if(aperture===0 && side==='both')assert.deepEqual(placePoint(piece,[5,7,9]),[5,7,9]);
        for(let i=0;i<pts.length;i+=3){
          const xyz=placePoint(piece,[pts[i],pts[i+1],pts[i+2]]);
          const pos=cam.project(xyz);
          for(let k=0;k<2;k++){low[k]=Math.min(low[k],pos[k]);high[k]=Math.max(high[k],pos[k])}
        }
        for (const k of [0,1]){
          assert.ok(low[k]>0 && high[k]<(k===0?w:h),JSON.stringify({w,h,side,aperture,k,low,high}));
        }
        bounds.push([low,high]);
      }
      if (aperture===1 && side==='both'){
        const k=list[0].stacked?1:0;
        assert.ok(bounds[0][1][k]<bounds[1][0][k],JSON.stringify(bounds));
      }
    }
  }
}
console.log('OK · exact acquired plane transforms, two interior directions, 90 framing cases');

// Once separated, the two surfaces must stay clear through the rest of the turn.
let failures=[],c=0;
for(const [w,h] of [[320,380],[280,316],[740,598],[1010,375],[411,650],[610,608],[950,370],[581,532],[565,516],[405,541]]){
  let maxClip=-Infinity, slice=0, minClear=Infinity, overlap=0;
  for(let n=0;n<=100;n++){
    const s={side:'both',aperture:n/100,splitType:'folds'};
    const cam=camera(splitView(s,init,w,h),w,h);
    const sides=splitPieces(s,cam);
    const spheres=[];
    for (let i=0;i<2;i++){
      const v=parts[i].vertices;
      const {turn:[co,si],shift:[x,y,z]}=sides[i];
      let low=Infinity,high=-Infinity;
      for(let j=0;j<v.length;j+=3){
        const X=v[j]*co-v[j+1]*si+x;
        low=Math.min(low,X);high=Math.max(high,X);
      }
      const loZ=parts[i].min[2]+z,hiZ=parts[i].max[2]+z;
      spheres.push([low,high,loZ,hiZ]);
      const clip=Math.max(Math.max(high,-low)*cam.size-w*.5,Math.max(hiZ-14,14-loZ)*cam.size-h*.5);
      if(clip>maxClip){maxClip=clip;slice=n}
    }
    const clear=Math.max(spheres[1][0]-spheres[0][1],spheres[0][2]-spheres[1][3]);
    if(n>=4&&clear<minClear){minClear=clear;overlap=n}
    c++;
  }
  if(minClear<0||maxClip>0)failures.push({w,h,minClear,overlap,maxClip,slice});
}
assert.equal(failures.length,0,JSON.stringify(failures));
console.log('PASS across '+c+' frames · exterior separation and viewport bounds');
