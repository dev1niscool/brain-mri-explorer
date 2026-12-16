import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {jawModel} from '../../skull-jaw.js';
import {jawFrame} from '../../jaw-frame.js';
import {meshSection} from '../../face-section.js';
import {readState,linkHash,poses,frameFor} from '../../skull-geometry.js';
import {camera} from '../../atlas-render.js';

const data=path=>readFileSync(new URL('../../public/'+path,import.meta.url));
const get=globalThis.fetch;
let jaw;
try {
  globalThis.fetch=async url=>{
    assert.equal(url.split('?')[0],'./public/data/face/dentition.mesh.gz');
    return new Response(data('data/face/dentition.mesh.gz'));
  };
  jaw=await jawModel();
} finally {
  globalThis.fetch=get;
}

test('only the lower bone changes between fits',()=>{
  const {sections,indices,shift,boneCount,lowerCount}=jaw;
  assert(boneCount<lowerCount && lowerCount<indices.length);
  assert.equal(sections.current.indices,sections.earlier.indices);
  assert(shift.subarray(sections.current.vertices.length).every(d=>d===0));
  assert(shift.some(d=>d>1));
  assert(shift.some(d=>d< -1));
});

test('each displayed plane is invertible and produces closed outlines in both fits',()=>{
  for(const [key,min,max] of [['t1',1,8],['t2',1,8],['cor',18,29],['sag',11,15]]){
    for(let n=min;n<=max;n++){
      const f=jawFrame(key,n-1);
      for(const [x,y] of [[0,0],[255.5,255.5],[496,477]]){
        const [a,b,c]=f.canvas(f.ras(x,y));
        assert(Math.hypot(a-x-.5,b-y-.5,c)<1e-6);
      }
      for(const surface of Object.values(jaw.sections)){
        const paths=meshSection(f,surface);
        assert(paths.length>0,key+n);
        for(const {xy,closed} of paths){
          assert(closed && xy.length>=6 && xy.every(Number.isFinite),key+n);
        }
        if(key==='sag')assert(paths.some(({xy})=>xy.some((v,i)=>i%2&&v>512)));
      }
    }
  }
});

test('the two surfaces give the expected joint spans on the reference plane',()=>{
  const f=jawFrame('t1',6);
  function edges(surface){
    const x=[];
    for(const {xy} of meshSection(f,surface)){
      for(let i=0;i<xy.length;i+=2)x.push(f.ras(xy[i]-.5,xy[i+1]-.5)[0]);
    }
    const l=Math.min(...x),r=Math.max(...x);
    return {l,r,width:r-l};
  }
  const a=edges(jaw.sections.earlier),b=edges(jaw.sections.current);
  assert.equal(Math.round(a.width),115);
  assert.equal(Math.round(b.width),119);
  assert(Math.abs((a.l-b.l)-2.5)<.1);
  assert(Math.abs((b.r-a.r)-.74)<.1);
});

test('jaw links preserve framing and keep both fits inside all preset views',()=>{
  for(const pose of Object.keys(poses))for(const fit of ['current','earlier']){
    const s=readState('#skull?mode=jaw&detail=lower&pose='+pose+'&fit='+fit+'&crowns=1');
    const r=readState(linkHash(s));
    assert.equal(r.fit,fit);
    assert.equal(r.detail,'lower');
    assert(r.crowns);
    for(const [w,h] of [[300,300],[320,420],[911,628]]){
      const f=frameFor(r,w,h);
      const cam=camera(f,w,h);
      const v=jaw.sections[fit].vertices;
      for(let i=0;i<v.length;i+=3){
        const [x,y]=cam.project([v[i],v[i+1],v[i+2]]);
        assert(x>0&&y>0&&x<w&&y<h,pose+' '+fit);
      }
    }
  }
  const s=readState('#skull?mode=jaw&detail=map&fit=earlier&hinge=12');
  assert.equal(linkHash(s),'#skull?mode=jaw&detail=map');
  assert.equal(readState('#skull?mode=jaw&detail=other').detail,'full');
});

test('portable jaw stores both fits at the same scale and opens on the revision',()=>{
  const b=data('models/jaw.glb');
  const length=b.readUInt32LE(12);
  const meta=JSON.parse(b.toString('utf8',20,20+length));
  const [mesh]=meta.meshes;
  assert.deepEqual(mesh.weights,[0]);
  assert.deepEqual(mesh.extras.targetNames,['Earlier fit']);
  const p=mesh.primitives[0];
  const positions=i=>{
    const a=meta.accessors[i],view=meta.bufferViews[a.bufferView];
    return new Float32Array(b.buffer,b.byteOffset+28+length+view.byteOffset,3*a.count);
  };
  const current=positions(p.attributes.POSITION);
  const delta=positions(p.targets[0].POSITION);
  assert.equal(current.length,jaw.sections.current.vertices.length);
  assert.equal(meta.accessors[p.indices].count,jaw.boneCount);
  // The exported model is rotated onto a horizontal base. Distances are invariant.
  const dist=(v,i)=>Math.hypot(v[i]-v[0],v[i+1]-v[1],v[i+2]-v[2]);
  for(const [k,m] of Object.entries(jaw.sections)){
    const points=k==='earlier'?current.map((x,i)=>x+delta[i]):current;
    for(let i=0;i<points.length;i+=3){
      assert(Math.abs(1000*dist(points,i)-dist(m.vertices,i))<.0001,k);
    }
  }
});
