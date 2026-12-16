// Draw the jaw alone or together with the upper arch from one buffer.
// Codes 0…15 identify crowns and upper bone. 16…254 encode scan coverage
// on the lower bone, with 135 for the interpolated surface.
import {vertexNormals} from './atlas-render.js?v=4';
import {loadGroup} from './layer-stream.js?v=1';

export async function jawModel() {
  const data = await loadGroup('./public/data/face/dentition.mesh.gz?v=fit-2');
  const mandible = data.find(m => m.id === 'mandible');
  const crowns = data.filter(m => m.type === 'dental');
  const lower = crowns.filter(m => Number(m.id.slice(6)) >= 31);
  const parts = [mandible, ...lower, data.find(m => m.id === 'maxilla'),
    ...crowns.filter(m => Number(m.id.slice(6)) < 31)];
  if (!mandible?.fields[5] || lower.length !== 16 || crowns.length !== 32) {
    throw new Error('Incomplete jaw assembly');
  }
  const n = parts.reduce((sum,m) => sum+m.vertices.length/3,0);
  const count = parts.reduce((sum,m) => sum+m.indices.length,0);
  const vertices = new Float32Array(3*n), indices = new Uint32Array(count);
  const ao = new Uint8Array(n), attribute = new Uint8Array(n);
  let offset=0, j=0;
  for (const part of parts) {
    const number = part.type === 'dental' ? Number(part.id.slice(6)) : 0;
    const unit = number % 10;
    const family = unit === 0 ? 0 : unit <= 2 ? 1 : unit === 3 ? 2 : unit <= 5 ? 3 : 4;
    vertices.set(part.vertices,3*offset);
    ao.set(part.fields[0],offset);
    const end = offset+part.vertices.length/3;
    if (part === mandible) {
      const [,near,outside] = part.fields;
      for(let i=0;i<near.length;i++) attribute[i]=135+Math.round(119*(near[i]-outside[i])/255);
    } else attribute.fill((number >= 31 ? 8 : 0)+family,offset,end);
    for (const i of part.indices) indices[j++]=i+offset;
    offset=end;
  }
  const boneCount=mandible.indices.length;
  const lowerCount=lower.reduce((sum,m) => sum+m.indices.length,boneCount);
  // The two fits share a topology. Translate the lower bone at matched
  // vertices, while leaving every reference tooth fixed.
  const shift = new Float32Array(vertices.length);
  const before = mandible.vertices.slice();
  for (let i=0;i<before.length;i++) {
    shift[i]=(mandible.fields[3+i%3][Math.floor(i/3)]-128)/32;
    before[i]+=shift[i];
  }
  const normal=vertexNormals(vertices,indices), priorNormal=normal.slice();
  priorNormal.set(vertexNormals(before,mandible.indices));
  const sections = {current:mandible,earlier:{vertices:before,indices:mandible.indices}};
  return {vertices,indices,ao,attribute,boneCount,lowerCount,normal,shift,priorNormal,sections};
}
