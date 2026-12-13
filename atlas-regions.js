// IDs are SynthSeg 2.0 output labels. The first of each pair is anatomical left.
// Offsets set the travel in mm at maximum visual separation, not a measurement.
const codes=[
  ['brainstem','Brainstem',[16],'#ff946e',[0,8,-20],
    'The stalk below the cerebrum links the brain to the spinal cord. Follow it down on the side view.'],
  ['hippocampus','Hippocampus',[17,53],'#ffc75d',[50,-14,0],
    'A curved structure in each temporal lobe helps form new memories and map places.'],
  ['thalamus','Thalamus',[10,49],'#56e3d6',[19,-15,16],
    'These paired structures relay signals between the cerebral cortex and deeper regions.'],
  ['amygdala','Amygdala',[18,54],'#ff7299',[53,20,-12],
    'At the front end of each hippocampus, the amygdala helps assess the significance of experiences.'],
  ['cerebellar-cortex','Cerebellar cortex',[8,47],'#898efa',[28,-16,-18],
    'The folded outer layer of the cerebellum sits behind the brainstem. Its finest folds are too small for these slices.'],
  ['cerebellar-white-matter','Cerebellar white matter',[7,46],'#9ee3ff',[27,-16,-18],
    'Branching bundles of fibers inside the cerebellum carry signals between its different parts.'],
  ['lateral-ventricles','Lateral ventricle, main part',[4,43],'#87d5ff',[14,-1,38],
    'Two curved spaces filled with cerebrospinal fluid. The narrow inferior horns have their own label here.'],
  ['caudate','Caudate',[11,50],'#80e5a3',[32,21,33],
    'The caudate curves along the lateral ventricle. It participates in learning and choosing actions.'],
  ['putamen','Putamen',[12,51],'#ee89ed',[44,19,14],
    'Part of the basal ganglia. The putamen sits just outside the pallidum and helps shape learned movements.'],
  ['pallidum','Pallidum',[13,52],'#ffa78a',[27,29,2],
    'The pallidum lies between the putamen and thalamus. Its connections help regulate movement.'],
  ['accumbens','Nucleus accumbens',[26,58],'#ffce78',[18,42,-9],
    'A small region near the front of the basal ganglia involved in reward learning.'],
  ['ventral-diencephalon','Ventral diencephalon',[28,60],'#cebaff',[17,-2,-6],
    'A software grouping of several structures beneath the thalamus. Its exact boundary depends on the model.'],
  ['inferior-horn','Inferior ventricular horn',[5,44],'#b8f2ff',[28,-22,5],
    'A slender extension of a lateral ventricle. The estimate breaks into fragments between some slices.'],
  ['third-ventricle','Third ventricle',[14],'#7fcfff',[0,7,35],
    'A narrow fluid space near the midline, between the two thalami.'],
  ['fourth-ventricle','Fourth ventricle',[15],'#83e1ff',[0,-22,-13],
    'A fluid space at the back of the brainstem, in front of the cerebellum.'],
  ['cortex','Cerebral cortex',[3,42],'#ffa4b1',[28,0,8],
    'The folded outer layer of gray matter. Separate the two halves to see the surfaces that face each other.'],
  ['white-matter','Cerebral white matter',[2,41],'#ffdda9',[28,0,8],
    'Beneath the cortex, bundles of nerve fibers connect regions. This surface groups many pathways together.']
];
export const structures=codes.map(([slug,label,ids,color,offset,description])=>({
  slug,label,ids,color,offset,description,outer:[2,3].includes(ids[0]),
  name:label==='Lateral ventricle, main part'?'Lateral ventricles':label
}));
export const regionFromId=id=>structures.find(r=>r.ids.includes(id));
export const regionFromSlug=slug=>structures.find(r=>r.slug===slug);
// Vertex IDs in the published Five Scans surface. The three poses keep
// both ends visible from the initial camera angle for each example.
export const examples={
  arch:{title:'Arch',a:70580,b:27093,yaw:57,pitch:13},
  side:{title:'Side',a:28923,b:45592,yaw:17,pitch:21},
  crown:{title:'Crown',a:46953,b:76181,yaw:-90,pitch:90}
};
export const modes=[
  ['surface','Surface','Drag the divider to look through the folds. Select a colored structure to explore it.'],
  ['split','Split','Open the two sides of the cerebrum. Select a half to see its inner surface up close.'],
  ['anatomy','Anatomy','Pick a structure in 3D, then find the same label on a full MRI slice.'],
  ['layers','Slice stack','Move a real MRI slice through the model. Each stop is an acquired plane.'],
  ['ripple','Ripple','Tap two spots to compare a route over the folds with a straight line between them.'],
  ['signal','Signal','Interior points sample the MRI. Listen as the scan moves from the base to the crown.'],
  ['agreement','Edge map','Where do the five tissue outlines differ? Pick a spot to measure the spread.']
];
export const sceneRoutes=['brain2print','split','anatomy','layers','ripple','signal','agreement'];
export const sceneFromHash=fragment=>fragment.startsWith('region-')&&regionFromSlug(fragment.slice(7))
  ?'anatomy':modes[sceneRoutes.indexOf(fragment)]?.[0];
