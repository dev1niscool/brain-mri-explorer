import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {sliceSize, sectionZ} from '../../atlas-scans.js';
import {AxialSections, windowedSlice, footprint, readState, linkHash, poses, frameFor, lensCircle, nearestSlice, angleLabel} from '../../skull-geometry.js';
import {camera} from '../../atlas-render.js';

const size = 512;
const flat = (x, y) => x + size * y;
const side = 240.0256;
const mm = (x, y, z) => [x/size*side-120, y/size*side-108, z];
const coords = {
  vertices: [], indices: [],
  box(left, top, right, bottom, zMin, zMax) {
    const start = this.vertices.length / 3;
    for (const z of [zMin, zMax]) {
      for (const [i, j] of [[left, top], [right, top], [right, bottom], [left, bottom]]) {
        this.vertices.push(...mm(i, j, z));
      }
    }
    for (const i of [0,1,2,3]) {
      const j = (i+1)%4;
      this.indices.push(...[i,j,j+4, i,j+4,i+4].map(k => k+start));
    }
    this.indices.push(...[0,2,1,0,3,2,4,5,6,4,6,7].map(k => k+start));
  }
};
coords.box(37, 20, 60, 40, -10, 10);
coords.box(40, 23, 57, 37, -4, 4);
coords.box(-8, 508, 4, 520, 1, 2);

test('intersections keep a hollow shell hollow and handle vertices at the cut', () => {
  const section = new AxialSections(coords);
  const count = z => section.at(z).reduce((a,b) => a + Number(b>0), 0);
  assert.equal(count(-10.1), 0);
  assert.equal(count(-10), 460);
  assert.equal(count(-4), 460-17*14);
  assert.equal(count(0), 460-17*14);
  assert.equal(count(1.2), 460-17*14+16);
  assert.equal(count(4), 460);
  assert.equal(count(10), 0);
  const mask = section.at(0);
  assert.equal(mask.length, sliceSize);
  for (const [x,y] of [[37,20], [59,39], [42,22], [57,30]]) assert.equal(mask[flat(x,y)], 255);
  for (const [x,y] of [[36,20], [60,39], [42,23], [56,30]]) assert.equal(mask[flat(x,y)], 0);
});

test('MRI pixels and the model cut share the axial voxel centers', () => {
  const meta = JSON.parse(readFileSync(new URL('../../public/data/linked-series.json', import.meta.url)));
  for (const id of ['t1-axial','t2-axial']) {
    const {spacing, dims} = meta.series.find(x => x.id === id);
    assert.deepEqual(dims, [512,512,29]);
    assert.ok(Math.abs(spacing[0]*512-side) < .001 && Math.abs(spacing[1]*512-side) < .001);
    for (let i=0; i<29; i++) assert.ok(Math.abs((i+.5)*spacing[2]-96-sectionZ(i)) < .001);
  }
  const scan = {window:[10,210],data:new Uint8Array(2*sliceSize)};
  scan.data.set([0,10,110,210,252],sliceSize+flat(218,7));
  const pixels = windowedSlice(scan,1);
  assert.equal(pixels.length, sliceSize);
  assert.deepEqual(Array.from(pixels.slice(flat(218,7),flat(223,7))), [0,0,128,255,255]);
  assert.equal(scan.data[sliceSize+flat(220,7)],110);
});

test('links restore a pose and mode, discard unrelated input and clamp unsafe values', () => {
  const s = readState('#skull?mode=mri&contrast=t2&slice=9&outline=0&pose=left');
  assert.equal(s.contrast, 't2');
  assert.equal(s.slice, 9);
  assert.equal(s.outline, false);
  assert.equal(s.yaw, poses.left[0]);
  const url = linkHash({...s, yaw:202, pitch:-12, zoom:1.25});
  assert.equal(readState(url).yaw, -158);
  assert.equal(readState(url).pitch, -12);
  assert.equal(readState(url).zoom, 1.25);
  assert.equal(readState(url).outline, false);
  assert.equal(readState(url).contrast, 't2');
  assert.equal(readState('#skull?mode=reveal&open=130').open,100);
  const strange = readState('#skull?mode=constructor&pose=toString&zoom=-6&pitch=Infinity&slice=29.9&contrast=bad');
  assert.equal(strange.mode,'bone');
  assert.ok(strange.slice <= 29 && Number.isInteger(strange.slice));
  assert.ok(strange.zoom > 0 && Number.isFinite(strange.pitch) && Number.isFinite(strange.yaw));
  assert.equal(strange.contrast,'t1');
  assert.ok(!linkHash(strange).includes('bad'));
});

test('on a superior view, right is on the right and anterior is up', () => {
  const state = readState('#skull?mode=mri&pose=crown');
  const cam = camera(frameFor(state, 720, 500), 720, 500);
  const origin = cam.project([0,0,0]);
  assert.ok(cam.project([1,0,0])[0] > origin[0]);
  assert.ok(cam.project([0,1,0])[1] < origin[1]);
});

test('a display silhouette never uses the estimated skull to mask a tilted image', () => {
  const pixels = new Uint8Array(sliceSize);
  for(let y=122;y<360;y++) {
    for (let x=100;x<401;x++) if (x<123 || x>368 || y<142 || y>345) pixels[flat(x,y)] = 97;
  }
  pixels[0]=239;
  const veil = footprint(pixels);
  assert.equal(veil.length, 128*128);
  assert.equal(veil[0], 0);
  assert.equal(veil[64*128+62], 255);
  assert.equal(veil[64*128+110], 0);
  assert.equal(pixels[flat(248,256)], 0);
});

test('the inspection window scales with the short edge and round-trips in view links', () => {
  const s = readState('#skull?mode=reveal&view=window&x=15&y=-8&radius=24');
  assert.equal(s.view,'window');
  assert.deepEqual(lensCircle(s,1000,500),[575,210,120]);
  assert.deepEqual(lensCircle(s,400,500),[260,218,96]);
  assert.deepEqual(readState(linkHash(s)),s);
  const malformed = readState('#skull?mode=bone&view=window&x=500&y=NaN&radius=-34');
  assert.equal(malformed.view,'cut');
  assert.ok(malformed.x <= 42 && malformed.radius > 0);
  assert.ok(!linkHash(malformed).includes('window'));
});

test('landmark jumps pick the nearest acquired plane and preserve anatomical sides', () => {
  for (let i=0; i<29; i++) {
    assert.equal(nearestSlice(sectionZ(i)),i+1);
    assert.equal(nearestSlice(sectionZ(i)+3.2),i+1);
    assert.equal(nearestSlice(sectionZ(i)-3.2),i+1);
  }
  assert.equal(nearestSlice(-112),1);
  assert.equal(nearestSlice(105),29);
  for (const [pose,name] of [['front','Front'],['back','Back'],['left','Left'],['right','Right'],['crown','Above'],['base','Below']]) {
    const [yaw,pitch] = poses[pose];
    assert.equal(angleLabel({yaw,pitch}),name);
    assert.equal(angleLabel({yaw:yaw-360,pitch}),name);
  }
});

test('magnifying a landmark keeps its projection in frame on narrow and wide displays', () => {
  for (const [pose, anchor] of [['left',[-64,44,-33]],['front',[-22,95,-4]],['crown',[-64,44,-33]]]) {
    const s = readState('#skull?pose='+pose+(pose === 'crown' ? '&mode=mri&slice=10' : ''));
    for (const [w,h] of [[308,376],[960,462]]) {
      const zoom = z => camera(frameFor({...s,zoom:z},w,h,anchor),w,h).project(anchor);
      const distance = ([x,y]) => Math.hypot(x-w/2,y-h/2);
      const far = zoom(1);
      assert.deepEqual(far,camera(frameFor(s,w,h),w,h).project(anchor));
      for (const z of [1.2,2,3.5]) {
        const [x,y] = zoom(z);
        assert.ok(x>16 && x<w-16 && y>16 && y<h-16);
        assert.ok(distance([x,y]) < distance(far));
      }
    }
  }
});

test('glass links keep opacity and camera independent of cut depth and lens position', () => {
  const s = readState('#skull?mode=reveal&view=glass&opacity=64&pose=front');
  assert.equal(s.view,'glass');
  assert.equal(s.opacity,64);
  assert.deepEqual(readState(linkHash(s)),s);
  assert.equal(readState('#skull?mode=reveal&view=glass&opacity=104').opacity,100);
  assert.equal(readState('#skull?mode=reveal&view=glass&opacity=-5').opacity,0);
  assert.equal(readState('#skull?view=glass&mode=mri').view,'cut');
  assert.doesNotMatch(linkHash(s),/open|radius/);
  assert.doesNotMatch(linkHash({...s,mode:'bone'}),/opacity|glass/);
});

test('crown comparisons trace the outer wall and preserve left/right in an oblique frame', async () => {
  const {sectionProfile,crownAxes,crownCenter,profilePlane} = await import('../../skull-profile.js');
  // A rectangular arch with a narrower, offset inner wall. Duplicate it
  // across the section plane, then move it into the public atlas frame.
  const vertices=[], indices=[];
  for (const [l,r,h] of [[-68,61,76],[-63,56,71]]) {
    const start=vertices.length/3;
    for (const y of [-53,53]) for (const [x,z] of [[l,-9],[l,h],[r,h],[r,-9]]) {
      vertices.push(...crownCenter.map((v,i) => v+x*crownAxes[0][i]+y*crownAxes[1][i]+z*crownAxes[2][i]));
    }
    for(let j=0;j<3;j++) {
      const a=j+start;
      indices.push(a,a+1,a+4, a+1,a+5,a+4);
    }
  }
  const grid=profilePlane({vertices,indices});
  for(const at of [-45,0,45]){
    const {left,right,points}=sectionProfile(grid,at);
    assert.ok(Math.abs(left-68)<1.e-4 && Math.abs(right-61)<1.e-4);
    assert.ok(points.every(([x,z])=>Number.isFinite(x+z) && z>=-1.e-4));
    assert.ok(Math.abs(points[(points.length-1)/2][1]-76)<1.e-4);
  }
});
