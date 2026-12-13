import {Paths,point,vertexAt} from './mesh-paths.js?v=1';
import {render} from './ripple-draw.js?v=1';
import {examples} from './atlas-regions.js?v=3';

const paths=new WeakMap();
export function measure(mesh,state){
  if(!paths.has(mesh))paths.set(mesh,new Paths(mesh));
  const graph=paths.get(mesh);
  if(state.pair!=='custom'||![state.a,state.b].every(i=>Number.isInteger(i)&&i>=0&&i<graph.count)||state.a===state.b){
    state.pair=Object.hasOwn(examples,state.pair)?state.pair:'arch';
    const {a,b}=examples[state.pair];
    state.a=a;state.b=b;
  }
  const trace=graph.route(state.a,state.b);
  trace.pins=[point(mesh,state.a),point(mesh,state.b)];
  state.trace=trace;
  state.wave=-100;
}
export function pick(r,mesh,x,y){
  return vertexAt(mesh,r.cam,x,y);
}
export function draw(r,mesh,state){
  render(r,mesh,state.trace,state.wave);
}
export function labels(host,state,cam){
  const box=host.querySelector('.route-tips');
  const {trace}=state;
  box.hidden=!!cam.scan||!trace;
  if(box.hidden)return;
  const p=trace.pins.map(v=>cam.project(v));
  const close=Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1])*box.offsetWidth/cam.width<65;
  for(let i=0;i<2;i++){
    const badge=box.children[i];
    const x=100*p[i][0]/cam.width,y=100*p[i][1]/cam.height;
    badge.hidden=x<2||x>98||y<2||y>98;
    if(badge.hidden)continue;
    badge.style.left=x+'%';badge.style.top=y+'%';
    const lower=p[i][1]-p[1-i][1]>=(i?0:.001);
    badge.classList.toggle('below',y<14||(y<84&&lower&&(close||y>49)));
  }
}
