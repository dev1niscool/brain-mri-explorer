// Offline downloads. Only the selected, scaled geometry and generic print
// instructions go in the archive. STL headers are blank. The filenames are
// generated from the model catalog, never the contents of the nameplate.
import {scaledSTL} from './print-planner.js?v=3';

export function offerFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

const crcTable = Uint32Array.from({length:256}, (_,n)=>{
  for (let i=0; i<8; i++) n = (n>>>1) ^ ((n&1) ? 0xedb88320 : 0);
  return n;
});

function crc32(data) {
  let crc = 0xffffffff;
  for (let i=0; i<data.length; i++) crc = (crc>>>8) ^ crcTable[(crc ^ data[i])&255];
  return ~crc>>>0;
}

// Small, single-disk ZIP (STORE). Blob parts avoid assembling another copy
// of every STL in JavaScript. No timestamp, machine paths or extended tags.
export function printArchive(files) {
  const encoder = new TextEncoder();
  const body = [], directory = [];
  let position = 0, directorySize = 0;
  for (const [name,contents] of files) {
    if (!/^[a-zA-Z0-9_-]+\.(stl|txt|pdf)$/.test(name)) throw new Error('Check print filenames');
    const filename = encoder.encode(name);
    const data = typeof contents==='string' ? encoder.encode(contents) : new Uint8Array(contents);
    const header = new Uint8Array(30);
    const h = new DataView(header.buffer);
    h.setUint32(0,0x04034b50,true);
    h.setUint16(4,20,true);
    h.setUint16(12,33,true); // Minimum DOS calendar field for ZIP compatibility
    h.setUint32(14,crc32(data),true);
    h.setUint32(18,data.length,true);
    h.setUint32(22,data.length,true);
    h.setUint16(26,filename.length,true);
    body.push(header,filename,data);
    const index = new Uint8Array(46);
    const d = new DataView(index.buffer);
    d.setUint32(0,0x02014b50,true);
    d.setUint16(4,20,true);
    index.set(header.subarray(4),6);
    d.setUint32(42,position,true);
    directory.push(index,filename);
    position += header.length+filename.length+data.length;
    directorySize += index.length+filename.length;
  }
  const footer = new DataView(new ArrayBuffer(22));
  footer.setUint32(0,0x06054b50,true);
  footer.setUint16(8,files.length,true);
  footer.setUint16(10,files.length,true);
  footer.setUint32(12,directorySize,true);
  footer.setUint32(16,position,true);
  return new Blob([...body,...directory,footer.buffer],{type:'application/zip'});
}

export function fileFor(name,source,percent) {
  return [name+'-'+percent+'pct.stl',scaledSTL(source,percent)];
}

export function pairNotes(info,percent,marked) {
  const lines = [
    info.title,'',
    'Both files already include the selected '+percent+'% scale.',
    'Import at 100% in millimeters, center each part and drop it to the bed.',
    'Print the two parts separately. Check all layers and supports in the slicer.',
    'STL records shape only. The preview colors are optional.',''
  ];
  if (info.pair) {
    if (info.pair==='medial') lines.push(
      'The medial faces point up. The rounded outer surfaces need supports',
      'and a brim. Keep supports away from the inner folds if possible.',
      'These are estimates of the cerebrum from five aligned label volumes.',
      'Deep structures follow the labels. The brainstem and cerebellum are',
      'excluded. Small folds may be smoothed or joined. Display separately.');
    else lines.push(
      'Print with each broad cut face on the bed. Inspect overhanging edges.',
      'The two flat faces meet directly. Test the join before applying glue.',
      'Use even first layers to help the faces line up. Align front to front.',
      'This geometric cut passes through the whole Five Scans model.');
  } else if (info.stand) {
    lines.push(
      'Print the stand flat on its base. Check overhangs under the whole brain.',
      'For a flatter print, use the separately available flat halves instead',
      'of the whole brain, join them first and use the same scale throughout.',
      'Clear supports from the underside. The recessed triangle on the base',
      'points forward. The taller cups support the front. Lower the brain',
      'gently until all four cups seat. Keep the tip between the supports.',
      'Test on a level surface before finishing. No fasteners are required.',
      'If the model rocks, check the four contacts and remove any debris.');
    if (marked) lines.push('',
      'The lettering is part of the stand. Verify the strokes in layer preview.',
      'A smaller nozzle or larger print may help fine details.');
  } else lines.push(info.note);
  lines.push('','Digital model. Material, first layers and tolerances affect fit.');
  return lines.join('\r\n')+'\r\n';
}
