// Run with Node from the checkout. No network, WebGL or build step needed.
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {camera,decode} from '../../atlas-render.js';
import {Paths,vertexAt,point} from '../../mesh-paths.js';

const mesh={
  vertices:Float32Array.of(0,0,0, 3,0,0, 3,4,0, 0,4,0, 0,0,7),
  indices:Uint32Array.of(0,1,2, 2,3,0)
};
const graph=new Paths(mesh);
const corners=graph.route(1,3);
assert.equal(corners.distance,7);
assert.equal(corners.direct,5);
assert.equal(corners.route.length,3);
assert.equal(corners.grid[2],4);
assert.equal(graph.route(1,2).grid,corners.grid);
assert.equal(graph.route(0,2).distance,5);
assert.equal(graph.route(0,0).distance,0);
assert.throws(()=>graph.route(0,4));
assert.throws(()=>graph.route(-1,0));
assert.throws(()=>graph.route(1.2,3));
assert.throws(()=>graph.route(1,5));
// A second triangle at higher Z occludes the first. The test ray must
// select the front triangle and return its nearest corner.
const layered={
 vertices:Float32Array.of(-5,-5,2, 5,-5,2, 0,5,2, -5,-5,-2, 5,-5,-2, 0,5,-2),
 indices:Uint32Array.of(0,1,2, 3,4,5)
};
const cam=camera({yaw:-90,pitch:90,span:20},200,200);
assert.equal(vertexAt(layered,cam,100,70),2);
assert.equal(vertexAt(layered,cam,63,143),0);
assert.equal(vertexAt(layered,cam,50,50),null);
const file=new URL('../../public/data/atlas/surface.bin.gz',import.meta.url);
const bytes=gunzipSync(readFileSync(file));
const [shell]=decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
const start=performance.now();
const full=new Paths(shell);
const n=shell.vertices.length/3;
assert.ok(n>75000);
let points=0;
const distance=(a,b)=>Math.hypot(...a.map((v,j)=>v-b[j]));
for(const [a,b] of [[0,n-1],[375,17503],[23801,20425],[185,2012],[18629,4387]]){
  const path=full.route(a,b);
  assert.equal(path.route[0],a);
  assert.equal(path.route.at(-1),b);
  assert.equal(path.grid[a],0);
  assert.ok(path.distance>=path.direct-1e-5);
  assert.ok(path.grid.every(x=>Number.isFinite(x)&&x>=0));
  let length=0;
  for(let k=1;k<path.route.length;k++){
    length+=distance(point(shell,path.route[k-1]), point(shell,path.route[k]));
    assert.ok(Math.abs(length-path.grid[path.route[k]])<.0005);
  }
  assert.ok(Math.abs(path.distance-length)<.0005);
  assert.ok(Math.abs(path.distance-full.route(b,a).distance)<.0005);
  points+=path.route.length;
}
console.log('PASS', n,'vertices,',points,'route points, graph and 10 distance fields in',Math.round(performance.now()-start),'ms');
