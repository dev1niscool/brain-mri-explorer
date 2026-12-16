// Lossless float32 geometry in the atlas' RAS frame. Byte planes keep the
// original precision of high-curvature parts, including the orbital surfaces.
import {unpack} from './atlas-render.js?v=3';

export function readGroup(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  if (bytes.length < 9 || view.getUint32(0,true) !== 0x31534152) throw Error('Unexpected mesh packet');
  const length = view.getUint32(4,true);
  if (length > 131072 || length+8 > bytes.length) throw Error('Incomplete mesh packet');
  const list = JSON.parse(new TextDecoder().decode(bytes.subarray(8,8+length)));
  if (!Array.isArray(list) || list.length > 192) throw Error('Invalid group');
  let cursor = length+8;
  const result = list.map(({id, vertices:n, faces:m, data:k, bytes:len, ...meta})=>{
    if (typeof id!=='string' || ![n,m,k,len].every(Number.isSafeInteger) ||
      n<3 || n>400000 || m<1 || m>800000 || k<0 || k>8 || len<3*m || len>9*m ||
      (12+k)*n+len>bytes.length-cursor) throw Error('Invalid mesh');
    const vertices = new Float32Array(n*3), words = new Uint32Array(vertices.buffer);
    for (let axis=0;axis<3;axis++) {
      let prior=0;
      for (let i=0, j=axis; i<n; i++,j+=3) {
        const x=cursor+i;
        prior=(prior+((bytes[x]|(bytes[x+n]<<8)|(bytes[x+2*n]<<16)|(bytes[x+3*n]<<24))>>>0))>>>0;
        words[j]=prior;
        if (!(Math.abs(vertices[j])<=300)) throw Error('Coordinate outside the model');
      }
      cursor+=4*n;
    }
    const fields = Array.from({length:k},()=>{cursor+=n;return bytes.slice(cursor-n,cursor)});
    const indices = n < 65536 ? new Uint16Array(m*3) : new Uint32Array(m*3);
    let last=0;
    const end=cursor+len;
    for(let j=0;j<indices.length;j++) {
      let delta=bytes[cursor++];
      if (delta&128) {
        delta=(delta&127)|(bytes[cursor++]<<7);
        if (delta&16384) delta=(delta&16383)|(bytes[cursor++]<<14);
      }
      last+=(delta>>>1)^-(delta&1);
      if (last>=n || last<0) throw Error('Broken index');
      indices[j]=last;
    }
    if (cursor!==end) throw Error('Incomplete index');
    return {id,vertices,indices,fields,...meta};
  });
  if (cursor!==bytes.length) throw Error('Incorrect packet length');
  return result;
}

export async function loadGroup(url,signal,onProgress) {
  return readGroup(await unpack(url,signal,onProgress));
}
