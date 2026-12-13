// The printer's XY plane is the model's native XY plane. Keep the camera out
// of both calculations, even for views that show the underside of the part.
export const marginMm = 5;

export function planPrint(size, percent, bed) {
  const dimensions = size.map(mm => mm * percent / 100);
  const edge = (bed - Math.max(dimensions[0], dimensions[1])) / 2;
  const fitPercent = Math.min(125, Math.floor(100 * (bed - 2 * marginMm) / Math.max(size[0], size[1])));
  return {dimensions, edge, fitPercent};
}

export function stlCount(buffer) {
  const count = new DataView(buffer).getUint32(80, true);
  if (!count || buffer.byteLength !== 84 + count * 50) throw new Error('Incomplete binary STL');
  return count;
}

function writeNormal(view, offset, points, a, b, c) {
  const ux = points[b] - points[a], uy = points[b+1] - points[a+1], uz = points[b+2] - points[a+2];
  const vx = points[c] - points[a], vy = points[c+1] - points[a+1], vz = points[c+2] - points[a+2];
  const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  view.setFloat32(offset, nx / length, true);
  view.setFloat32(offset+4, ny / length, true);
  view.setFloat32(offset+8, nz / length, true);
}

// A millimeter-scale triangle may change angle slightly when the coordinates
// round to Float32 during scaling. Use the final vertices for its normal.
function scaleBinary(buffer, scale) {
  const count = stlCount(buffer);
  const bytes = buffer.slice(0);
  new Uint8Array(bytes, 0, 80).fill(0);
  if (scale === 1) return bytes;
  const view = new DataView(bytes);
  const xyz = new Float32Array(9);
  for (let t = 0; t < count; t++) {
    const start = 84 + t * 50 + 12;
    for (let j = 0; j < 9; j++) {
      const k = start + j * 4;
      xyz[j] = view.getFloat32(k, true) * scale;
      view.setFloat32(k, xyz[j], true);
    }
    writeNormal(view, start - 12, xyz, 0, 3, 6);
  }
  return bytes;
}

// Write the atlas triangles directly in index order. A zeroed ArrayBuffer
// supplies a blank 80-byte header and zero attribute bytes on every face.
function atlasSTL(parts, scale) {
  const count = parts.reduce((total, part) => total + part.indices.length / 3, 0);
  const bytes = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(bytes);
  view.setUint32(80, count, true);
  let offset = 84;
  for (const {vertices, indices} of parts) {
    const points = scale === 1 ? vertices : vertices.map(value => value * scale);
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i], b = 3 * indices[i+1], c = 3 * indices[i+2];
      writeNormal(view, offset, points, a, b, c);
      for (let j = 0; j < 3; j++) {
        view.setFloat32(offset + 12 + j*4, points[a+j], true);
        view.setFloat32(offset + 24 + j*4, points[b+j], true);
        view.setFloat32(offset + 36 + j*4, points[c+j], true);
      }
      offset += 50;
    }
  }
  return bytes;
}

export function scaledSTL(source, percent) {
  if (!Number.isFinite(percent) || percent <= 0) throw new RangeError('Invalid print scale');
  return source instanceof ArrayBuffer ? scaleBinary(source, percent / 100) : atlasSTL(source, percent / 100);
}
