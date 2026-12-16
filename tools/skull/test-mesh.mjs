import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {camera,decode} from '../../atlas-render.js';
import {sectionZ} from '../../atlas-scans.js';
import {AxialSections,frameFor,readState,poses,side,origin,nearestSlice} from '../../skull-geometry.js';
import {profilePlane,sectionProfile,coronalSections,crownCenter} from '../../skull-profile.js';
import {landmarks} from '../../skull-controls.js';

const path = process.argv[2] || new URL('../../public/data/skull/skull.bin.gz',import.meta.url);
const input = gunzipSync(readFileSync(path));
const [mesh,...more] = decode(input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength));
const {vertices:v,indices,ao} = mesh;
assert.equal(more.length,0);
const n = v.length/3;
assert.equal(n,ao.length);
assert.ok(n>30000 && n<350000 && indices.length>150000);
const sides = new Map();
let volume = 0;
for (let i=0; i<indices.length; i+=3) {
  for (let j=0; j<3; j++) {
    const a = indices[i+j], b = indices[i+(j+1)%3];
    assert.notEqual(a,b);
    const key = Math.min(a,b)*n+Math.max(a,b);
    // A closed oriented surface uses each edge once in each direction.
    const mask = sides.get(key)||0, side = a<b ? 1 : 2;
    assert.ok(!(mask & side));
    sides.set(key,mask|side);
  }
  const a=indices[i]*3, b=indices[i+1]*3, c=indices[i+2]*3;
  const x=v[b]-v[a], y=v[b+1]-v[a+1], z=v[b+2]-v[a+2];
  const u=v[c]-v[a], r=v[c+1]-v[a+1], s=v[c+2]-v[a+2];
  const nx=y*s-z*r, ny=z*u-x*s, nz=x*r-y*u;
  assert.ok(nx || ny || nz);
  volume += (nx*v[a]+ny*v[a+1]+nz*v[a+2])/6;
}
assert.ok(volume>0);
for(const side of sides.values()) assert.equal(side,3);
console.log('Single model with consistent winding,',n,'vertices,',indices.length/3,'triangles.');

const sections = new AxialSections(mesh);
const counts = [];
const all = [];
for(let i=0; i<29; i++) {
  const m = sections.at(sectionZ(i));
  const filled = m.reduce((a,b) => a+Number(b>0),0);
  counts.push(filled);
  if (i>=14 && i<=22) assert.ok(filled>1600);
  // No spurious stripes at the edge of the scan.
  for(let j=0; j<512; j++) {
    assert.ok(!(m[512*j] || m[512*j+511] || m[j] || m[511*512+j]));
  }
  if (process.argv[3]) all.push(Buffer.from(m));
}
console.log('Native section pixel counts',counts.join(' '));
if (all.length) writeFileSync(process.argv[3],Buffer.concat(all));

let margin=Infinity;
for(const k of Object.keys(poses)) {
  const model=readState('#skull?pose='+k);
  for(const [w,h] of [[275,340],[310,242],[892,470],[1140,940]]) {
    const frame=camera(frameFor(model,w,h),w,h);
    const {u:right,v:y,center,size} = frame;
    let nearest = Infinity;
    for(let i=0; i<v.length; i+=3) {
      const x=v[i]-center[0], a=v[i+1]-center[1], z=v[i+2]-center[2];
      const dx=(x*right[0]+a*right[1]+z*right[2])*size;
      const dy=(x*y[0]+a*y[1]+z*y[2])*size;
      nearest=Math.min(nearest,.5-Math.abs(dx)/w,.5-Math.abs(dy)/h);
    }
    if (nearest<.01) console.log('narrow preset',k,w,h,nearest);
    margin=Math.min(margin,nearest);
  }
}
console.log('Smallest preset frame margin',(100*margin).toFixed(2)+'%');
assert.ok(margin>0);

// Check the displayed pin against the frontmost triangle along its camera ray.
// This verifies the illustration, not the anatomical accuracy of segmentation.
function surfaceAt(point, yaw, pitch) {
  const cam = camera({yaw,pitch,center:point},2,2);
  const projected = [];
  for (let i=0; i<v.length; i+=3) {
    const [x,y,z] = cam.project([v[i],v[i+1],v[i+2]]);
    projected.push([x-1,y-1,z]);
  }
  let front = -Infinity;
  for (let k=0; k<indices.length; k+=3) {
    const [ax,ay,az] = projected[indices[k]];
    const [bx,by,bz] = projected[indices[k+1]];
    const [cx,cy,cz] = projected[indices[k+2]];
    const a = bx*cy-by*cx, b = cx*ay-cy*ax, c = ax*by-ay*bx;
    if (a<0 || b<0 || c<0) {
      if (a>0 || b>0 || c>0) continue;
    }
    if (a+b+c) front = Math.max(front,(a*az+b*bz+c*cz)/(a+b+c));
  }
  return front;
}

for (const {id,point,yaw,pitch} of landmarks) {
  const z = sectionZ(nearestSlice(point[2])-1);
  assert.ok(Math.abs(point[2]-z)<.02,id+' is off its MRI slice');
  const [x,y] = point.slice(0,2).map((u,i) => Math.floor((u-origin[i])*512/side));
  const plane = sections.at(z);
  let touches = false;
  for (let j=y-2; j<=y+2; j++) {
    for (let i=x-2; i<=x+2; i++) if (plane[512*j+i]) touches = true;
  }
  const delta = surfaceAt(point,yaw,pitch);
  if (['opening','nasal','eye','ear'].includes(id)) {
    assert.ok(!touches && delta < -10,id+' is obstructed');
  } else {
    assert.ok(touches && Math.abs(delta)<.5,id+' misses the visible surface');
  }
}
console.log('Guided targets match the mesh and axial intersections.');

// Regression checks at locations where the first label surface or an
// earlier crop allowed a camera ray to pass through to the far wall.
// These limits describe this display mesh and do not test a person's anatomy.
for (const [origin, yaw, pitch, depth] of [
  [[0,10.4,-16.1],180,0,50],
  [[0,38.6,-19.5],180,0,44],
  [[0,11,-10],180,0,50],
  [[-.6,7,16.4],90,0,78],
  [[8.4,7,-4.4],90,0,84],
  [[-22.1,65.4,-1],90,-90,67],
  [[-22.9,48.6,-1],90,-90,65],
  [[-18.4,-30.4,-1],90,-90,39]
]) {
  assert.ok(surfaceAt(origin,yaw,pitch)>depth,'Missing outer surface at '+origin);
}
const aligned=profilePlane(mesh);
for (const [at,L,R] of [[45,54,58],[0,70,69],[-45,64,58]]) {
  const {left,right,points}=sectionProfile(aligned,at);
  assert.equal(Math.round(left),L);
  assert.equal(Math.round(right),R);
  assert.ok(points.every(([x,z])=>Number.isFinite(x+z) && z<=80 && z>=0));
  if(!at) assert.ok(Math.abs(left-right)<1);
}
const top=[-Infinity,-Infinity];
for(let i=0;i<aligned.p.length;i+=3) {
  const s=aligned.p[i]<0 ? 0 : 1;
  top[s]=Math.max(top[s],aligned.p[i+2]);
}
assert.ok(Math.abs(top[0]-top[1])<1);
console.log('Surface continuity, crown profiles and displayed values passed.');

// The second chart must use a measured coronal slice, not the ideal plane.
// Confirm the one-based labels and the forward/inverse coordinate mapping.
const registration=JSON.parse(readFileSync(new URL('../../public/data/atlas/coronal.json',import.meta.url)));
const cuts=coronalSections(mesh,registration.plane);
for(const [key,label] of [['front',23],['middle',16],['back',9]]) {
  const {index,points,origin,spacing,span}=cuts[key];
  assert.equal(index+1,label);
  assert.equal(points.length,181);
  assert.ok(points.every(([x,z])=>Number.isFinite(x+z) && z>=0 && z<80 && Math.abs(x)<90));
  assert.ok(spacing[0]>.46 && spacing[0]<.47);
  assert.ok(span.length===2 && Math.abs(span[0]-span[1])<3);
  assert.ok(Math.abs(span[0]-({front:45,middle:0,back:-45})[key])<4);
  for (let i=0;i<3;i++) {
    const row=registration.plane[i];
    assert.ok(Math.abs(origin.reduce((v,x,k)=>v+x*row[k],row[3])-crownCenter[i])<1e-6);
  }
}
assert.throws(()=>coronalSections(mesh,Array.from({length:4},()=>[0,0,0,0])));
console.log('All three coronal planes track the native slice grid.');
