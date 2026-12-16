import {parseNativeNifti} from './linked-volume.js?v=protected-nifti-1';

const sourceIds = new Map([['t1', 't1-axial'], ['t2', 't2-axial'], ['merge', 'merge-axial'], ['flair','flair-axial']]);

function validDims(dims) {
  return Array.isArray(dims) && dims.length === 3 && dims.every(d => Number.isInteger(d) && d >= 2 && d <= 1024)
    && dims.reduce((a, b) => a * b, 1) <= 134217728;
}

function closeArray(a, b, tolerance = 0) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && a.every((n, i) => Number.isFinite(n) && Number.isFinite(b[i]) && Math.abs(n - b[i]) <= tolerance);
}

// Compare voxel centers in physical space, including at the far end of every axis.
// An affine coefficient mismatch can accumulate across hundreds of native voxels.
function sameGrid(a, b) {
  if (!closeArray(a.dims, b.dims) || !Array.isArray(b.affine) || b.affine.length !== 16
      || !b.affine.every(Number.isFinite) || !closeArray(b.affine.slice(12), [0, 0, 0, 1])) return false;
  for (let row = 0; row < 3; row++) {
    const start = row * 4;
    let error = Math.abs(a.affine[start + 3] - b.affine[start + 3]);
    for (let axis = 0; axis < 3; axis++) {
      error += Math.abs(a.affine[start + axis] - b.affine[start + axis]) * (a.dims[axis] - 1);
    }
    if (error > .01) return false;
  }
  return true;
}

async function jsonFile(asset, file, signal) {
  const response = await fetch(asset(file), {signal});
  if (!response.ok) throw new Error('The volume description could not load.');
  return response.json();
}

export async function gzipBytes(asset, file, size, signal) {
  const response = await fetch(asset(file), {signal});
  if (!response.ok || !response.body) throw new Error('The MRI volume data could not load.');
  // WebKit can stall when network chunks feed the gzip decoder directly.
  const compressed = await response.blob();
  signal?.throwIfAborted();
  const reader = compressed.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset) {
        await reader.cancel();
        throw new Error('The decompressed volume exceeds its declared dimensions.');
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== size) throw new Error('The decompressed volume is incomplete.');
  return bytes;
}

function maskGeometry(manifest) {
  const mask = manifest?.brainMask;
  const grid = manifest?.series?.find(s => s.id === 't1-axial');
  if (!grid || manifest.coordinateSystem !== 'RAS' || mask?.series !== grid.id || mask.file !== 'brain-mask.raw.gz'
      || !validDims(mask.dims) || !closeArray(mask.dims, grid.dims)
      || !Array.isArray(mask.spacing) || mask.spacing.length !== 3 || !mask.spacing.every(s => Number.isFinite(s) && s > 0)
      || !closeArray(mask.spacing, grid.spacing, .00001) || !Array.isArray(mask.origin) || mask.origin.length !== 3
      || !closeArray(mask.origin, grid.origin, .00001) || !Array.isArray(manifest.centerWorldRAS) || manifest.centerWorldRAS.length !== 3) {
    throw new Error('The brain mask grid is invalid.');
  }
  // The raw-grid origin is model-centered RAS. The NIfTI affine uses scanner RAS.
  const maskOrigin = mask.origin.map((v, i) => v + manifest.centerWorldRAS[i]);
  if (!closeArray(maskOrigin, grid.originWorldRAS, .001)) throw new Error('The scanner-space mask origin does not match its source.');
  return {maskDims: mask.dims, maskSpacing: mask.spacing, maskOrigin: grid.originWorldRAS};
}

export async function readSource(asset, linked, key, signal) {
  const id = key === 'sag' ? 't1-sagittal' : key === 'cor' ? 'flair-coronal' : sourceIds.get(key);
  const entry = linked.series.find(s => s.id === id);
  const file = `display-${id}.nii.gz`;
  if (entry?.file !== file || entry.dtype !== 'uint8' || !validDims(entry.dims)) throw new Error('The native display MRI description is invalid.');
  const window = [entry.defaultWindow?.low, entry.defaultWindow?.high];
  if (!window.every(Number.isFinite) || window[0] >= window[1]) throw new Error('The native display window is invalid.');
  const size = 352 + entry.dims.reduce((a, b) => a * b, 1);
  const bytes = await gzipBytes(asset, file, size, signal);
  const {data, dims, affine, inverseAffine, datatype} = parseNativeNifti(bytes.buffer);
  const spacing = [0, 1, 2].map(i => Math.hypot(affine[i], affine[4 + i], affine[8 + i]));
  if (datatype !== 2 || !sameGrid({dims, affine}, entry) || !closeArray(spacing, entry.spacing, .001)) {
    throw new Error('The native MRI header disagrees with its series geometry.');
  }
  return {data, dims, affine, inverseAffine, spacing, window};
}

/** Load the T2 source and the aligned T1 mask; cache other sources on demand. */
export async function loadVolumeData(asset, signal) {
  if (typeof DecompressionStream === 'undefined') throw new Error('The MRI viewer requires gzip decompression support.');
  const [linked, manifest] = await Promise.all([
    jsonFile(asset, 'linked-series.json', signal), jsonFile(asset, 'manifest.json', signal)
  ]);
  if (linked?.version !== 2 || linked.matrixOrder !== 'row-major 4x4' || linked.voxelOrder !== 'x-fastest'
      || !Array.isArray(linked.series)) throw new Error('The native MRI index is unsupported.');
  const geometry = maskGeometry(manifest);
  const sources = new Map();
  const pending = new Map();

  async function loadSource(key, requestSignal) {
    requestSignal?.throwIfAborted();
    if (!sourceIds.has(key)) throw new Error('Unknown native MRI source.');
    if (sources.has(key)) return sources.get(key);
    const previous = pending.get(key);
    if (previous && previous.signal === requestSignal) return previous.promise;
    // Independent abort signals must not share a cancellable network request.
    const promise = readSource(asset, linked, key, requestSignal).then(source => {
      requestSignal?.throwIfAborted();
      if (key !== 't2' && !sameGrid(source, sources.get('t2'))) throw new Error('This MRI sequence does not match the T2 acquisition grid.');
      if (!sources.has(key)) sources.set(key, source);
      return sources.get(key);
    });
    pending.set(key, {signal: requestSignal, promise});
    try {
      return await promise;
    } finally {
      if (pending.get(key)?.promise === promise) pending.delete(key);
    }
  }

  const size = geometry.maskDims.reduce((a, b) => a * b, 1);
  const [mask] = await Promise.all([
    gzipBytes(asset, 'brain-mask.raw.gz', size, signal), loadSource('t2', signal)
  ]);
  if (mask.some(v => v !== 0 && v !== 1)) throw new Error('The brain mask contains invalid occupancy values.');
  signal?.throwIfAborted();
  return {mask, ...geometry, sources, loadSource};
}
