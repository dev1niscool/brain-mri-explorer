// Compiled only for Ripple. GPU inputs come from the same Five Scans mesh
// as Surface. A separate attribute holds distance from the first pin.
import {compile,projection} from './atlas-render.js?v=3';

const topoVS=`#version 300 es
precision highp float;
${projection}
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float exposure;
layout(location=4) in float path;
out vec3 N;
out float ao,mm;
void main(){
  gl_Position=place(position);
  N=view(normal);
  ao=exposure;
  mm=path;
}
`;

const topoFS=`#version 300 es
precision highp float;
in vec3 N;
in float ao,mm;
uniform float wave,beam;
out vec4 color;
void main(){
  vec3 n=normalize(N);
  float d=dot(n,normalize(vec3(-.58,.7,.86)));
  float light=.34+.68*smoothstep(-.76,1.05,d);
  float soft=pow(1.-clamp(n.z,0.,1.),2.5);
  float occ=clamp(.48+ao*.56,.48,1.0);

  // A warm origin, a cool far side, and fine isolines every 10 mm.
  vec3 hue=mix(vec3(1.,.68,.44),vec3(.97,.32,.54),smoothstep(0.,42.,mm));
  hue=mix(hue,vec3(.54,.38,.9),smoothstep(35.,85.,mm));
  hue=mix(hue,vec3(.13,.47,.80),smoothstep(74.,125.,mm));
  hue=mix(hue,vec3(.1,.78,.79),smoothstep(126.,190.,mm));
  hue=mix(hue,vec3(.22,.22,.58),smoothstep(182.,260.,mm));
  vec3 base=hue*occ*light+vec3(.10,.21,.32)*soft*occ;
  float dd=clamp(fwidth(mm),.003,5.);
  float minor=abs(mod(mm+5.,10.)-5.);
  float major=abs(mod(mm+25.,50.)-25.);
  float line=(1.-smoothstep(.016,.08+dd*.88,minor))*(1.-smoothstep(1.1,4.2,dd));
  float bold=(1.-smoothstep(.05,.20+dd*1.05,major))*(1.-smoothstep(1.3,4.6,dd));
  base+=vec3(.14,.22,.26)*(.8*line+.94*bold)*occ;
  float delta=wave-mm;
  float power=smoothstep(-3.,2.,wave);
  float trail=smoothstep(-2.,1.,delta)*exp(-.050*abs(delta));
  float flash=exp(-abs(delta)/max(.91,dd))+.3*exp(-abs(delta)*.23);
  base+=power*(vec3(.17,.55,.57)*trail+vec3(.6,.96,1.)*flash)*occ;
  base+=vec3(.3,.45,.56)*exp(-.18*abs(gl_FragCoord.x-beam));
  color=vec4(base,1.);
}
`;

// Expand each 3D edge into a screen-space capsule with a round end cap.
// A second, faint stroke shows the path when a fold hides part of it.
const linesVS=`#version 300 es
precision highp float;
${projection}
layout(location=0) in vec3 fromPoint;
layout(location=1) in vec3 toPoint;
layout(location=2) in vec2 distances;
layout(location=3) in vec2 corner;
uniform vec2 viewport;
uniform float width;
out vec2 local;
flat out vec2 field;
flat out float extent;
flat out int kind;
void main(){
  vec4 a=place(fromPoint),b=place(toPoint);
  vec2 diff=(b.xy-a.xy)*.5*viewport;
  float d=length(diff);
  vec2 dir=d>.001?diff/d:vec2(1.,0.);
  float side=corner.y;
  float along=corner.x;
  float m=(distances.x<0.?4.4:2.1)*width;
  local=vec2(mix(-m,d+m,along),m*(side*2.-1.));
  extent=d;
  field=distances;
  kind=distances.x<0.?int(-distances.x):0;
  vec2 displacement=dir*local.x+vec2(-dir.y,dir.x)*local.y;
  vec2 ndc=a.xy+displacement*2./viewport;
  float z=mix(a.z,b.z,clamp(local.x/max(.001,d),0.,1.));
  gl_Position=vec4(ndc,z-.0011,1.);
}`;
const linesFS=`#version 300 es
precision highp float;
precision highp int;
in vec2 local;
flat in vec2 field;
flat in float extent;
flat in int kind;
uniform float width,wave;
uniform int behind,outline;
out vec4 color;
void main(){
  float x=clamp(local.x,0.,extent);
  float d=length(local-vec2(x,0.))/width;
  float t=x/max(extent,.001);
  float mm=mix(field.x,field.y,t);
  float opacity=1.;
  vec3 hue=vec3(1.,.86,.48);
  float r=1.0;
  vec3 ink=vec3(.024,.058,.165);
  if(kind==1){
    // Straight chord. Keep the dash length independent of camera zoom.
    hue=vec3(.63,1.,1.);r=.72;
    if(mod(x/width,5.)>2.65)discard;
  }else if(kind>1){
    // Endpoints. Keep both legible even on the back side.
    hue=kind==2?vec3(1.,.74,.48):vec3(.46,.96,1.);
    r=3.1;
  }else{
    float front=exp(-abs(wave-mm)*.215);
    r+=.65*front;
    hue=mix(hue,vec3(1.),front);
    if(behind==1&&mod(mm,4.)>2.6)discard;
  }
  float ramp=.62/width;
  // Paint the underlay for all segments in one pass before adding color.
  // Otherwise every tiny edge cap would draw a dark seam on the next.
  float limit=outline==1?r+.54:r;
  if(d>limit+ramp)discard;
  vec3 stroke=outline==1?ink:hue;
  if(kind>1&&outline==0){
    stroke=mix(stroke,ink,1.-smoothstep(1.8-ramp,1.8+ramp,d));
    stroke=mix(stroke,vec3(1.),1.-smoothstep(.85-ramp,.85+ramp,d));
  }
  opacity=1.-smoothstep(limit-ramp,limit+ramp,d);
  if(behind==1)opacity*=kind==1?.96:(kind==0?.46:.76);
  color=vec4(stroke,opacity);
}`;

function packSegments(mesh,trace){
  const {route,grid}=trace,v=mesh.vertices;
  const segments=new Float32Array((route.length+2)*8);
  let ptr=0;
  function segment(a,b,s,t){
    for(const i of [a,b]){
      const k=i*3;
      segments[ptr++]=v[k];segments[ptr++]=v[k+1];segments[ptr++]=v[k+2];
    }
    segments[ptr++]=s;segments[ptr++]=t;
  }
  segment(trace.a,trace.b,-1,0);
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i];
    segment(a,b,grid[a],grid[b]);
  }
  segment(trace.a,trace.a,-2,0);
  segment(trace.b,trace.b,-3,0);
  return segments;
}

function initialize(r,mesh){
  const gl=r.gl;
  const shell=r.upload(mesh);
  r.programs.topo=compile(gl,topoVS,topoFS);
  r.programs.trail=compile(gl,linesVS,linesFS);
  gl.bindVertexArray(shell.vao);
  const stream=gl.createBuffer();
  shell.buffers.push(stream);
  gl.bindBuffer(gl.ARRAY_BUFFER,stream);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4,1,gl.FLOAT,false,0,0);
  const vao=gl.createVertexArray(),lines=gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,lines);
  for(const [slot,channels,offset] of [[0,3,0],[1,3,12],[2,2,24]]){
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot,channels,gl.FLOAT,false,32,offset);
    gl.vertexAttribDivisor(slot,1);
  }
  const corners=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,corners);
  gl.bufferData(gl.ARRAY_BUFFER,Float32Array.of(0,0,0,1,1,0,1,1),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3,2,gl.FLOAT,false,0,0);
  gl.bindVertexArray(null);
  r.buffers.set('trail',{vao,buffers:[lines,corners]});
  return {shell,stream,vao,lines};
}

export function render(r,mesh,trace,wave=-100){
  const store=r.trail||(r.trail=initialize(r,mesh));
  const {gl,cam}=r;
  if(store.trace?.grid!==trace.grid){
    gl.bindBuffer(gl.ARRAY_BUFFER,store.stream);
    gl.bufferData(gl.ARRAY_BUFFER,trace.grid,gl.DYNAMIC_DRAW);
  }
  if(store.trace!==trace){
    const data=packSegments(mesh,trace);
    gl.bindBuffer(gl.ARRAY_BUFFER,store.lines);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
    store.count=data.length/8;
    store.trace=trace;
  }
  gl.bindVertexArray(store.shell.vao);
  const surface=r.use('topo');
  surface.wave(wave);
  surface.beam(r.beam<0?-1e5:r.beam);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.depthMask(true);
  gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0);
  gl.bindVertexArray(store.vao);
  const line=r.use('trail');
  line.viewport([cam.width,cam.height]);
  line.width(Math.max(1.72,Math.min(cam.width,cam.height)*.0044));
  line.wave(wave);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  for(const behind of [1,0]){
    line.behind(behind);
    gl.depthFunc(behind?gl.GREATER:gl.LEQUAL);
    for(const outline of [1,0]){
      line.outline(outline);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,store.count);
    }
  }
  gl.depthMask(true);
  gl.enable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}
