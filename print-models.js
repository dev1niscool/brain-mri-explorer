export const STANDS = {
  halo: {title:'Halo',color:'#84c3e0',description:'A low oval ring with an open center.'},
  trestle: {title:'Trestle',color:'#d78c57',description:'A taller, lighter frame with crossed rails.'},
  strata: {title:'Strata',color:'#edd9b7',description:'Five ledges follow smoothed outlines of the print.'},
  pixel: {title:'Pixel',color:'#9e98fb',description:'Four stepped towers rise from a pixel grid.'}
};

export const PARTS = {
  flatLeft: {name:'five-scans-left',file:'five-scans/left.stl'},
  flatRight: {name:'five-scans-right',file:'five-scans/right.stl'},
  innerLeft: {name:'medial-left',side:-1},
  innerRight: {name:'medial-right',side:1},
  surface: {name:'five-scans', stats:'surface-mesh-stats'},
  b2p: {name:'brain2print-full', file:'b2p-print-full.stl', stats:'b2p-brain-mesh-stats'},
  b2pStand: {name:'brain2print-stand', file:'b2p-display-stand.stl', stats:'b2p-stand-mesh-stats', stand:true},
  compact: {name:'brain2print-compact', file:'b2p-print-compact.stl'},
  head: {name:'head', file:'head.stl', stats:'head-mesh-stats'},
  brain: {name:'hd-bet-brain', file:'brain.stl', stats:'brain-mesh-stats'},
  stand: {name:'hd-bet-stand', file:'brain-display-stand.stl', stats:'stand-mesh-stats', stand:true},
  left: {name:'hd-bet-left', file:'brain-left-flat.stl'},
  right: {name:'hd-bet-right', file:'brain-right-flat.stl'},
};
export const MODES = {
  medial: {title:'Medial folds',project:'split',pair:'medial',parts:['innerLeft','innerRight'],
    note:'The curved inner faces point up. Support the outer surface and use a brim. These estimates include the cerebrum only.'},
  flat: {title:'Flat halves',project:'split',pair:'flat',parts:['flatLeft','flatRight'],
    note:'A straight cut through the whole Five Scans print. Print flat faces down, then join the halves at the same scale.'},
  surface: {title:'Five Scans',project:'display',parts:['surface'],
    note:'The complete outer surface from five aligned MRI series. Check supports or choose flat halves for a larger contact area.'},
  b2p: {parts:['b2p'], note:'The full Brain2Print reconstruction misses some tissue near the top. Check for overlapping faces in your slicer.'},
  'b2p-display': {parts:['b2p','b2pStand'], note:'The footprint shows the assembled pair. Print each part separately at the same scale. Check the brain for overlapping faces in your slicer.'},
  compact: {parts:['compact'], note:'This lighter Brain2Print edition uses fewer triangles. The stand was designed for the full edition. Check for overlapping faces in your slicer.'},
  head: {parts:['head'], note:'The model follows the outer scalp and face. The scan ends at a flat, closed base.'},
  brain: {parts:['brain'], note:'This earlier reconstruction uses HD-BET and local smoothing. Its outline differs from Brain2Print even though both use the same scan.'},
  display: {parts:['brain','stand'], note:'The footprint shows the assembled HD-BET pair. Print each part separately at the same scale. Its stand follows this brain surface only.'},
  left: {parts:['left'], note:'A geometric cut through the HD-BET model. Print flat side down and use the same scale for the right piece.'},
  right: {parts:['right'], note:'A geometric cut through the HD-BET model. Print flat side down and use the same scale for the left piece.'},
};

for (const [key,stand] of Object.entries(STANDS)) {
  PARTS[key] = {name:'five-scans-'+key,file:'five-scans/'+key+'.stl',stand:true,color:stand.color};
  MODES[key] = {title:stand.title, project:'display', parts:['surface',key], stand:key,
    note:stand.description+' The inset triangle points forward. Print each piece separately.'};
}

// Rigidly rotate the original indexed surface for printing with the inner
// face up. Preserve handedness, creases and the atlas occlusion samples.
export function faceUp(mesh, sign) {
  const rotate = (xyz,offset=0) => {
    const output=new Float32Array(xyz.length);
    for(let i=0; i<xyz.length; i+=3) {
      output[i]   = sign*xyz[i+2];
      output[i+1] = xyz[i+1];
      output[i+2] = offset-sign*xyz[i];
    }
    return output;
  };
  const height=sign===1 ? mesh.max[0] : -mesh.min[0];
  return {vertices:rotate(mesh.vertices,height), normal:rotate(mesh.normal),
    indices:mesh.indices, ao:mesh.ao};
}

export function projectFor(key) {
  return MODES[key]?.project || 'other';
}

export function printRoute(hash) {
  const [page,query] = hash.replace(/^#/,'').split('?');
  if (page!=='print') return null;
  const params=new URLSearchParams(query);
  const key=params.get('model');
  const scale=Number(params.get('scale'));
  return {
    key:Object.hasOwn(MODES,key) ? key : 'halo',
    side:params.get('side')==='right' ? 'right' : 'left',
    percent:Number.isInteger(scale) && scale>=30 && scale<=125 ? scale : 100
  };
}

export function printLink(key,percent,side) {
  const params=new URLSearchParams();
  if (key!=='halo' && Object.hasOwn(MODES,key)) params.set('model',key);
  if (MODES[key]?.pair && side==='right') params.set('side','right');
  if (percent!==100) params.set('scale',percent);
  return '#print'+(params.toString()?'?'+params:'');
}
