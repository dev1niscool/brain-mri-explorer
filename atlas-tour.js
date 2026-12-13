import {defaults} from './atlas-scene.js?v=2';

export const duration=36;
const beats=[
  [0,'One surface','Five MRI series contribute to the shape of this pink shell.'],
  [5,'Through the folds','Each stop shows one acquired T1 slice at its height in the brain.'],
  [10,'Between slices','Five T2 images move apart. Fluid looks bright in the center.'],
  [14,'Inside the shell','The colored shapes are estimated regions. Watch the paired structures separate.'],
  [20,'Across the midline','The two halves of the cerebral cortex face each other along a deep groove.'],
  [25,'Tracing the edge','Warm colors show where one or more tissue outlines lie farther from the surface.'],
  [30,'Light from a scan','One band of MRI samples lights up at a time, from the base to the crown.']
];
export const tourScenes=[
  {mode:'surface'}, {mode:'anatomy'}, {mode:'anatomy',region:'cortex'},
  {mode:'layers'}, {mode:'layers',key:'t2'}
].map(cfg=>({...defaults(),...cfg}));

// A deterministic camera path. No medical image is warped between slices.
export function tourFrame(seconds) {
  const time=Math.max(0,Math.min(seconds,duration));
  const i=beats.findLastIndex(b=>b[0]<=time);
  const [start,heading,caption]=beats[i];
  const length=(beats[i+1]?.[0]??duration)-start;
  const t=(time-start)/length,a=t*t*(3-2*t);
  const s=defaults();
  let yaw=0,pitch=0,span=200,z=0;
  switch(i){
    case 0:
      yaw=-29+99*t;pitch=12+29*a;span=179+34*a;z=6-3*a;
      break;
    case 1:
      s.mode='layers';s.slice=24-Math.floor(a*13);
      yaw=70+41*t;pitch=41+16*a;span=213-11*a;z=3-20*a;
      break;
    case 2:
      s.mode='layers';s.key='t2';s.slice=15;s.spread=true;
      yaw=-13+68*t;pitch=17+10*a;span=287-17*a;
      break;
    case 3:
      s.mode='anatomy';s.separate=.92*a;
      yaw=56+64*t;pitch=22-9*a;span=179+a*88;z=-9;
      break;
    case 4:
      s.mode='anatomy';s.region='cortex';s.separate=.12+.79*Math.sin(Math.PI*t);
      yaw=52+81*t;pitch=34+47*a;span=239+28*Math.sin(Math.PI*t);z=16;
      break;
    case 5:
      s.mode='agreement';
      yaw=126+87*t;pitch=76-56*a;span=212-14*a;z=7;
      break;
    default:
      s.mode='signal';s.level=4+a*21;
      yaw=-50+74*t;pitch=13+9*a;span=186+24*a;z=3;
  }
  return {state:s,camera:{yaw,pitch,span,center:[0,0,z],zoom:1},heading,caption,
    opacity:Math.min(1,(length-(time-start))/.18,i?(time-start)/.18:1)};
}
