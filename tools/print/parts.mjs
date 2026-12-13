// Use the same coordinate transforms and STL writer as the browser.
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {decode} from '../../atlas-render.js';
import {faceUp} from '../../print-models.js';
import {scaledSTL} from '../../print-planner.js';

const directory=process.argv[2];
if (!directory) throw new Error('Supply a print build directory');
function read(name) {
  const file=new URL('../../public/data/atlas/'+name+'.bin.gz',import.meta.url);
  const data=gunzipSync(readFileSync(file));
  return decode(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
}
function save(name,parts) {
  writeFileSync(join(directory,name+'.stl'),Buffer.from(scaledSTL(parts,100)));
}
save('five-scans',read('surface'));
const [left,right]=read('hemispheres');
save('medial-left',[faceUp(left,-1)]);
save('medial-right',[faceUp(right,1)]);
