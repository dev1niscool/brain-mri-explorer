// Reuse the Face tab's geometry. Pack it into a single draw call with one
// byte per vertex for the arch, tooth family and hinge membership.
import {vertexNormals} from './atlas-render.js?v=4';
import {loadGroup} from './layer-stream.js?v=1';

export async function jawModel() {
  const data = await loadGroup('./public/data/face/dentition.mesh.gz');
  const parts = data.filter(m => m.type === 'jaw' || m.type === 'dental');
  const n = parts.reduce((sum,m) => sum+m.vertices.length/3,0);
  const count = parts.reduce((sum,m) => sum+m.indices.length,0);
  const vertices = new Float32Array(3*n), indices = new Uint32Array(count);
  const ao = new Uint8Array(n), attribute = new Uint8Array(n);
  let offset=0, j=0;
  for (const part of parts) {
    const number = part.type === 'dental' ? Number(part.id.slice(6)) : 0;
    const lower = number >= 31 || part.id === 'mandible';
    const unit = number % 10;
    const family = unit === 0 ? 0 : unit <= 2 ? 1 : unit === 3 ? 2 : unit <= 5 ? 3 : 4;
    vertices.set(part.vertices,3*offset);
    ao.set(part.fields[0],offset);
    const end = offset+part.vertices.length/3;
    attribute.fill((lower ? 8 : 0)+family,offset,end);
    for (const i of part.indices) indices[j++]=i+offset;
    offset=end;
  }
  return {vertices,indices,ao,attribute,normal:vertexNormals(vertices,indices)};
}
