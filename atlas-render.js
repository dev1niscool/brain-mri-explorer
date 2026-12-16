// Small, self-contained WebGL 2 renderer. Positions are mm in the axial
// acquisition frame, with right, anterior, superior increasing along x, y, z.
const DEG=Math.PI/180;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export const unit=v=>{const d=Math.hypot(...v)||1;return v.map(x=>x/d)};
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const mix=(a,b,t)=>a+(b-a)*t;
const vec3=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
export const pigment=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const black=[0,0,0];

export function vertexNormals(points,idx) {
  const v=new Float32Array(points.length);
  for(let i=0;i<idx.length;i+=3) {
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const x=points[b]-points[a],y=points[b+1]-points[a+1],z=points[b+2]-points[a+2];
    const u=points[c]-points[a],w=points[c+1]-points[a+1],s=points[c+2]-points[a+2];
    const nx=y*s-z*w,ny=z*u-x*s,nz=x*w-y*u;
    for(let j=i;j<i+3;j++){
      const k=3*idx[j];v[k]+=nx;v[k+1]+=ny;v[k+2]+=nz;
    }
  }
  for(let i=0;i<v.length;i+=3){
    const q=1/(Math.hypot(v[i],v[i+1],v[i+2])||1);
    v[i]*=q;v[i+1]*=q;v[i+2]*=q;
  }
  return v;
}

export function decode(buffer) {
  const bytes=new Uint8Array(buffer),in32=new DataView(buffer);
  let cursor=0;
  const int=()=>{cursor+=4;return in32.getUint32(cursor-4,true)};
  if(int()!==0x3149524d)throw new Error('Unsupported MRI mesh');
  const meshes=[],count=int();
  if(count<1||count>64)throw new Error('Unexpected number of parts');
  for(let i=0;i<count;i++){
    const key=int(),n=int(),tri=int(),extras=int();
    if(n<3||n>350000||tri<1||tri>800000||extras>1)throw new Error('Mesh outside display limits');
    const vertices=new Float32Array(n*3),indices=new Uint32Array(tri*3);
    let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(let j=0;j<3;j++){
      let prev=0;
      for(let k=0;k<n;k++){
        prev+=in32.getInt16(cursor,true);cursor+=2;
        const val=prev/128;
        vertices[k*3+j]=val;
        if(val<min[j])min[j]=val;
        if(val>max[j])max[j]=val;
      }
      if(min[j]<-240||max[j]>240)throw new Error('Invalid brain coordinates');
    }
    const ao=bytes.slice(cursor,cursor+n);cursor+=n;
    const attribute=extras?bytes.slice(cursor,cursor+n):null;
    if(extras)cursor+=n;
    let prev=0;
    for(let k=0;k<indices.length;k++){
      let d=bytes[cursor++];
      if(d>=128){
        d=(d&127)|(bytes[cursor++]<<7);
        if(d>=16384)d=(d&16383)|(bytes[cursor++]<<14);
      }
      prev+=(d>>>1)^-(d&1);
      if(prev>=n||prev<0)throw new Error('Invalid triangle index');
      indices[k]=prev;
    }
    meshes.push({key,vertices,indices,ao,attribute,normal:vertexNormals(vertices,indices),center:vec3(min,max,.5),min,max});
  }
  if(cursor!==bytes.length)throw new Error('Incomplete mesh');
  return meshes;
}
export async function unpack(url,signal,onProgress) {
  const r=await fetch(url,{signal});
  if(!r.ok)throw new Error('Could not load '+url);
  let stream=r.body;
  if(onProgress){
    let done=0;
    const size=Number(r.headers.get('content-length'))||0;
    stream=stream.pipeThrough(new TransformStream({transform(chunk,control){
      done+=chunk.length;
      onProgress(done,size);
      control.enqueue(chunk);
    }}));
  }
  if(typeof DecompressionStream==='undefined')throw new Error('Gzip support required');
  return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
export const loadMesh=async (...args)=>decode(await unpack(...args));

export function camera({yaw=24,pitch=16,roll=0,center=black,zoom=1,span=200},width,height) {
  const a=yaw*DEG, b=pitch*DEG, c=roll*DEG;
  const x=[-Math.sin(a),-Math.cos(a),0], y=[Math.sin(b)*Math.cos(a),-Math.sin(b)*Math.sin(a),Math.cos(b)];
  const u=x.map((v,i)=>v*Math.cos(c)+y[i]*Math.sin(c));
  const v=y.map((t,i)=>t*Math.cos(c)-x[i]*Math.sin(c));
  const w=[-Math.cos(a)*Math.cos(b),Math.sin(a)*Math.cos(b),Math.sin(b)];
  const size=Math.min(width,height*1.14)*zoom/span;
  return {width,height,center,u,v,w,size,
    scale:[2*size/width,2*size/height,-1/520],
    project(p){const d=p.map((k,i)=>k-center[i]);return [width/2+dot(u,d)*size,height/2-dot(v,d)*size,dot(w,d)]}
  };
}

export const projection=`uniform vec3 rightAxis,upAxis,eye,center,scale;
vec3 view(vec3 p) {return vec3(dot(p,rightAxis), dot(p,upAxis), dot(p,eye));}
vec4 place(vec3 p){return vec4(view(p-center)*scale,1.0);}
`;
const rigid=`uniform vec3 shift,turn;
vec3 rotateZ(vec3 p){
  return vec3(turn.x*p.x-turn.y*p.y,turn.y*p.x+turn.x*p.y,p.z);
}`;
const noTurn=[1,0,0],vertical=[0,0,1];
const surfaceVS=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float exposure;
layout(location=3) in float extra;
${rigid}
uniform vec3 cutAxis;
${projection}
out vec3 N,world;
out float ao,field,planePosition;
void main(){
  N=view(rotateZ(normal));
  world=rotateZ(position)+shift;
  planePosition=dot(position,cutAxis);
  gl_Position=place(world);
  ao=exposure;
  field=extra;
}
`;
const surfaceFS=`#version 300 es
precision highp float;
in vec3 N,world;
in float ao,field,planePosition;
uniform vec3 tint;
uniform float alpha,cut,cutSign,frost,skin,beam,beamWidth;
uniform int style;
out vec4 color;
void main() {
  if(cutSign*(planePosition-cut)>0.0)discard;
  vec3 n=normalize(N);
  float nz=max(n.z,0.0);
  float occ=clamp(ao*1.07,0.0,1.0);
  vec3 key=normalize(vec3(-0.45,0.82,0.59));
  vec3 fill=normalize(vec3(0.83,0.08,0.2));
  vec3 back=normalize(vec3(0.15,0.6,-0.72));
  float d=dot(n,key);
  float broad=smoothstep(-0.78,1.1,d);
  float side=max(dot(n,fill),0.0);
  float rim=pow(1.0-nz,3.5);
  float shine=pow(max(dot(n,normalize(key+vec3(0,0,1))),0.0),26.0);
  vec3 illumination=vec3(.28,.256,.33)+vec3(.71,.738,.69)*broad+vec3(.078,.10,.18)*side;
  vec3 shadow=mix(vec3(.56,.58,.69),vec3(.65,.35,.43),skin);
  vec3 rgb=tint*illumination*mix(shadow,vec3(1.),pow(occ,.87));
  rgb+=vec3(.115,.102,.111)*shine*(.18+.82*occ);
  rgb+=vec3(.26,.215,.225)*pow(max(0.,dot(n,back)),2.3)*occ;
  rgb+=vec3(.18,.235,.285)*rim*(.15+.85*occ);
  rgb+=vec3(.026,.037,.06)*(1.-broad);
  float dist=abs(gl_FragCoord.x-beam)/beamWidth;
  float highlight=exp(-.48*dist);
  if(style==5){
    // A translucent surface with fine contours at the axial sample centers.
    float level=(world.z+96.)/6.50008347-.5;
    float width=clamp(fwidth(level),.009,.26);
    float contour=1.-smoothstep(0.,width*.88,abs(fract(level+.5)-.5));
    float glint=pow(1.-nz,2.5);
    vec3 cool=mix(vec3(.15,.39,.78),vec3(.54,.90,1.),broad);
    vec3 glass=cool*(.39+occ*.60)+.19*shine+vec3(.3,.34,.37)*(glint+highlight);
    float density=(.06+.12*broad*occ+.75*glint*occ+.090*contour+.31*highlight);
    color=vec4(glass,alpha*min(1.,density));
    return;
  }
  if(style==1){
    // Low-opacity locator shell. Keep the brightest outline where the
    // silhouette turns away from the camera.
    rgb=vec3(.50,.74,1.)*(.42+occ*.58);
    color=vec4(rgb,alpha*(.027+.085*occ*occ+.47*rim*occ));
    return;
  }
  if(style==2){color=vec4(tint,1.);return;}
  if(style==3){
    float mm=field*255./32.;
    vec3 hue=mix(vec3(.24,.47,1.),vec3(.22,.97,.88),smoothstep(.54,1.36,mm));
    hue=mix(hue,vec3(1.,.79,.36),smoothstep(1.35,2.08,mm));
    hue=mix(hue,vec3(1.,.25,.48),smoothstep(2.05,3.0,mm));
    rgb=hue*(.47+.59*broad)*(.65+.35*occ)+.11*shine+.105*rim;
  }
  if(style==4){color=vec4(field,0.,0.,1.);return;}
  if(style==6){
    // Signed departure from the local, edge-smoothed surface.
    float relief=field*2.-1.;
    float recess=smoothstep(.045,.51,-relief);
    float ridge=smoothstep(.06,.62,relief);
    vec3 base=mix(vec3(.43,.59,.84),vec3(.16,.9,.94),recess);
    base=mix(base,vec3(1.,.68,.61),ridge);
    base=mix(base,vec3(1.,.9,.72),smoothstep(.63,1.,relief));
    rgb=base*(.45+.58*broad)*(.63+.37*occ)+.11*shine+.125*rim;
    rgb+=recess*vec3(.02,.105,.11);
  }
  rgb+=highlight*vec3(.28,.45,.58)*(.43+.57*occ);
  if(cutSign!=0.)rgb+=vec3(.56,.61,.58)*clamp(1.-abs(planePosition-cut)/.74,0.,1.);
  color=vec4(mix(rgb,vec3(.48,.62,.82)*(.25+.48*broad)*(.65+.35*occ),frost),alpha);
}
`;


// Axial voxels are uploaded in native x-fastest order. (0,0) is posterior left.
const layerVS=`#version 300 es
precision highp float;
${projection}
${rigid}
uniform vec3 origin,axisU,axisV;
out vec2 uv;
void main(){
  uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  vec3 p=origin+axisU*uv.x+axisV*uv.y;
  gl_Position=place(rotateZ(p)+shift);
}
`;
const layerFS=`#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray scan;
uniform float index,alpha,emphasis,identify;
in vec2 uv;
out vec4 color;
void main(){
  if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>1.)discard;
  vec3 coord=vec3(uv,index);
  vec2 sampleValue=texture(scan,coord).rg;
  if(sampleValue.y<.46)discard;
  if(identify>0.){color=vec4(identify,0.,0.,1.);return;}
  float v=pow(clamp(sampleValue.x*1.22,0.,1.),.88);
  vec2 a=vec2(.0036,0.);
  float inside=min(min(texture(scan,coord+vec3(a.xy,0)).g,texture(scan,coord-vec3(a.xy,0)).g),
                   min(texture(scan,coord+vec3(a.yx,0)).g,texture(scan,coord-vec3(a.yx,0)).g));
  vec3 ink=mix(vec3(.016,.036,.07),vec3(.97,.98,1.),v);
  vec3 other=vec3(.18,.4,.7)*(.21+.85*v);
  vec3 edge=mix(vec3(.4,.65,1.),vec3(.7,.92,1.),emphasis);
  color=vec4(mix(mix(other,ink,emphasis),edge,clamp(1.-inside,0.,1.)*.84),alpha);
}
`;
const pointsVS=`#version 300 es
precision highp float;
precision highp sampler2DArray;
${projection}
uniform sampler2DArray scan;
uniform float level,dotSize,drift;
uniform int stride,palette;
out vec4 pigment;
float hash(vec3 p) {
  p=fract(p*vec3(.11369,.13787,.57177));
  p+=dot(p,p.yzx+19.19);return fract((p.x+p.y)*p.z);
}
void main(){
  int n=510/stride;
  int index=gl_VertexID/(n*n);
  ivec3 ijk=ivec3((gl_VertexID%n)*stride+1,((gl_VertexID/n)%n)*stride+1,index+4);
  vec2 pixel=texelFetch(scan,ijk,0).rg;
  if(pixel.g<.5){
    pigment=vec4(0.);gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;
  }
  vec3 p=(vec3(ijk)+.5)*vec3(.4688,.4688,6.50008347)-vec3(120.,108.,96.);
  float seed=hash(vec3(ijk));
  float energy=pixel.r;
  float r=clamp((p.z+67.)/135.+(energy-.55)*.72,0.,1.);
  float dz=float(ijk.z)-level;
  float band=exp(-dz*dz*.52);
  float intensity=mix(.24,1.,smoothstep(.08,1.,energy))*(.46+seed*.76);
  float shade=clamp((dot(p,eye)+60.)/135.,.0,1.);
  vec3 a=palette==0?vec3(.94,.17,.42):vec3(.49,.29,1.);
  vec3 b=palette==0?vec3(.32,.42,1.):vec3(.07,.91,.92);
  vec3 c=palette==0?vec3(.27,.9,1.):vec3(1.,.82,.38);
  vec3 tint=mix(mix(a,b,smoothstep(.0,.54,r)),c,smoothstep(.53,1.,r));
  vec3 accent=palette==0?vec3(1.,.53,.35):vec3(1.,.43,.25);
  vec3 rgb=mix(tint,accent,band)+vec3(.24,.21,.2)*pow(energy,3.);
  float luminosity=(.062+.205*shade+.44*band)*intensity;
  // The optional drift is an artistic displacement. With drift at zero
  // positions are exactly at acquired sample centers, gaps included.
  p+=drift*vec3(sin(seed*63.),cos(seed*31.),(seed-.5)*4.8);
  gl_Position=place(p);
  gl_PointSize=max(1.25,dotSize*(.61+energy*.36+seed*.32+band*.45));
  pigment=vec4(rgb,luminosity);
}
`;
const dotsVS=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float exposure;
${projection}
uniform float level,dotSize;
uniform int palette;
out vec4 pigment;
void main(){
  vec3 p=position;
  vec3 n=view(normal);
  float facing=clamp(n.z,0.,1.);
  float rim=pow(1.-abs(n.z),2.);
  float seed=fract((position.x+position.y*.23+position.z)*3.77);
  float index=(p.z+96.)/6.50008347-.5;
  float band=exp(-pow(abs(index-level),2.)*.73);
  float z=clamp((p.z+41.)/94.,0.,1.);
  vec3 a=palette==0?vec3(.92,.21,.52):vec3(.38,.21,1.);
  vec3 b=palette==0?vec3(.22,.68,1.):vec3(.02,.92,.86);
  vec3 rgb=mix(a,b,z)+.21*rim*rim;
  rgb=mix(rgb,vec3(1.,.59,.32),band);
  float brightness=(.28+.6*facing+.5*rim)*(.18+exposure*.82)*(.35+.8*seed);
  brightness*=mix(.36,1.,smoothstep(-45.,65.,dot(p,eye)));
  float star=step(.971,seed);
  gl_Position=place(p);
  gl_PointSize=clamp(dotSize*(.51+.39*seed+.23*rim+.47*star),1.2,20.);
  pigment=vec4(rgb,(.59+band*.45+star*.4)*brightness);
}
`;
const pointsFS=`#version 300 es
precision highp float;
in vec4 pigment;
out vec4 color;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  float g=clamp(1.-dot(d,d),0.,1.);
  color=vec4(pigment.rgb,pigment.a*g*g);
}
`;

export function compile(gl,vs,fs) {
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const reason=gl.getAttachedShaders(program).map(s=>gl.getShaderInfoLog(s)).join(' ');
    throw new Error(reason||gl.getProgramInfoLog(program));
  }
  const uniforms={};
  for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){
    const {name,type}=gl.getActiveUniform(program,i);
    const loc=gl.getUniformLocation(program,name);
    const setter=type===gl.FLOAT_VEC3?'uniform3fv':type===gl.FLOAT_VEC2?'uniform2fv':type===gl.FLOAT?'uniform1f':'uniform1i';
    uniforms[name]=v=>gl[setter](loc,v);
  }
  return {program,uniforms};
}

export class Renderer {
  constructor(canvas) {
    // Keep on-demand frames visible when WebKit recomposites the canvas or the label layer.
    const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
    if(!gl)throw new Error('This browser has no WebGL 2 support');
    this.canvas=canvas;this.gl=gl;
    this.programs={};this.buffers=new Map();this.textures=new Map();
    this.programs.surface=compile(gl,surfaceVS,surfaceFS);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.cullFace(gl.BACK);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  upload(mesh) {
    if(this.buffers.has(mesh))return this.buffers.get(mesh);
    const gl=this.gl;
    const vao=gl.createVertexArray(),buffers=[];
    gl.bindVertexArray(vao);
    const store=(array,target=gl.ARRAY_BUFFER)=>{
      const buffer=gl.createBuffer();
      gl.bindBuffer(target,buffer);gl.bufferData(target,array,gl.STATIC_DRAW);
      buffers.push(buffer);
    };
    for(const [i,data,n] of [[0,mesh.vertices,3],[1,mesh.normal,3],[2,mesh.ao,1],[3,mesh.attribute,1]]){
      if(!data)continue;
      store(data);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,i>=2?gl.UNSIGNED_BYTE:gl.FLOAT,i>=2,0,0);
    }
    if(mesh.indices)store(mesh.indices,gl.ELEMENT_ARRAY_BUFFER);
    gl.bindVertexArray(null);
    const result={vao,buffers};
    this.buffers.set(mesh,result);
    return result;
  }
  begin(state,bg=null) {
    const {canvas,gl}=this;
    const {width,height}=canvas;
    this.beam=-1;
    this.cam=camera(state,width,height);
    gl.viewport(0,0,width,height);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.clearColor(...(bg||[0,0,0,0]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    return this.cam;
  }
  // Column bounds are given in framebuffer pixels. This works on the real
  // geometry at any orbit and on export canvases of any aspect ratio.
  columns(from,to){
    const gl=this.gl,{width,height}=this.canvas;
    if(from<=0&&to>=width){gl.disable(gl.SCISSOR_TEST);return}
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(from,0,Math.max(0,to-from),height);
  }
  use(name) {
    const gl=this.gl,{program,uniforms:uni}=this.programs[name],cam=this.cam;
    gl.useProgram(program);
    uni.rightAxis(cam.u);uni.upAxis(cam.v);uni.eye(cam.w);uni.center(cam.center);uni.scale(cam.scale);
    return uni;
  }
  surface(mesh,{color=[1,.655,.65],shift=black,turn=noTurn,alpha=1,cut=0,cutSign=0,axis=vertical,style=0,skin=1,frost=0}={}) {
    const gl=this.gl;
    const {vao}=this.upload(mesh);
    gl.bindVertexArray(vao);
    const u=this.use('surface');
    u.beam(this.beam<0?-1e5:this.beam);u.beamWidth(Math.max(1,this.cam.size*1.18));
    u.turn(turn);u.cutAxis(axis);
    u.tint(color);u.shift(shift);u.alpha(alpha);u.cut(cut);u.cutSign(cutSign);u.style(style);u.skin(skin);u.frost(frost);
    gl.enable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);
    if(alpha<1||style===1||style===5)gl.enable(gl.BLEND);else gl.disable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(true);
    if(style===1||style===5){
      // Only the frontmost translucent fragment should contribute. Without
      // the prepass, folded areas depend on triangle submission order.
      gl.colorMask(false,false,false,false);
      gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0);
      gl.colorMask(true,true,true,true);
    }
    gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0);
    if(style===1||style===5)gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  bindScan(source) {
    const gl=this.gl;
    gl.activeTexture(gl.TEXTURE0);
    if(this.textures.has(source.key)){
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.textures.get(source.key));
      return;
    }
    const layers=source.frames?.length||29;
    if(source.texture.length!==512*512*layers*2)throw new Error('Unexpected voxel count');
    const texture=gl.createTexture();
    const target=gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(target,texture);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage3D(target,0,gl.RG8,512,512,layers,0,gl.RG,gl.UNSIGNED_BYTE,source.texture);
    this.textures.set(source.key,texture);
  }
  plane(scan,index,height,emphasis=1,alpha=1,{frame,shift=black,turn=noTurn,picking=false,sign}={}){
    const gl=this.gl;
    this.programs.layer??=compile(gl,layerVS,layerFS);
    gl.bindVertexArray(null);
    const u=this.use('layer');
    this.bindScan(scan);
    u.origin(frame?.origin||[-120,-108,height]);
    u.axisU(frame?.u||[240.0256,0,0]);u.axisV(frame?.v||[0,240.0256,0]);
    u.shift(shift);u.turn(turn);u.identify(picking?(sign<0?1:2)/255:0);
    u.index(index);u.scan(0);u.alpha(alpha);u.emphasis(emphasis);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(alpha>=.995);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.depthMask(true);
  }
  points(scan,level,palette=0,drift=0,surface,stride=3){
    const gl=this.gl;
    this.programs.points??=compile(gl,pointsVS,pointsFS);
    gl.bindVertexArray(null);
    const u=this.use('points');
    this.bindScan(scan);
    u.scan(0);u.level(level);u.palette(palette);u.stride(stride);u.drift(drift);
    u.dotSize(Math.min(21,Math.max(1.8,this.cam.size*.47*stride*.93)));
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS,0,Math.floor(510/stride)**2*22);
    if(surface){
      this.programs.dots??=compile(gl,dotsVS,pointsFS);
      const v=this.use('dots');
      v.level(level);v.palette(palette);v.dotSize(Math.max(2,this.cam.size*.91));
      gl.bindVertexArray(this.upload(surface).vao);
      gl.drawArrays(gl.POINTS,0,surface.vertices.length/3);
    }
  }
  // Rasterize the picking pass at low resolution with its own depth buffer.
  // This preserves the visible frame and avoids a full phone-resolution read.
  visibleLabels(draw) {
    const {gl,cam}=this;
    const side=384;
    const scale=Math.min(1,side/Math.max(cam.width,cam.height));
    const width=Math.round(cam.width*scale),height=Math.round(cam.height*scale);
    if(!width||!height||gl.isContextLost())return;
    if(!this.labels){
      const target=gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      const attach=(id,format)=>{
        const buffer=gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
        gl.renderbufferStorage(gl.RENDERBUFFER,format,side,side);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,id,gl.RENDERBUFFER,buffer);
        return buffer;
      };
      this.labels={target,color:attach(gl.COLOR_ATTACHMENT0,gl.RGBA8),
        depth:attach(gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT24),
        pixels:new Uint8Array(side*side*4),distance:new Uint16Array(side*side)};
      gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    }
    const {target,pixels,distance}=this.labels;
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    try{
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return;
      gl.viewport(0,0,width,height);
      gl.depthMask(true);
      gl.clearColor(0,0,0,0);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      draw();
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return {pixels,distance,width,height};
    }finally{
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,cam.width,cam.height);
    }
  }
  sample(x,y) {
    const gl=this.gl, pixel=new Uint8Array(4);
    gl.readPixels(Math.floor(x),this.canvas.height-1-Math.floor(y),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    return pixel;
  }
  async presented() {
    // Wait for this draw's GPU work before making the scene interactive.
    const gl=this.gl;
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(!fence)throw new Error('Could not queue the first frame');
    gl.flush();
    try{
      await new Promise((resolve,reject)=>{
        const check=()=>{
          const result=gl.clientWaitSync(fence,0,0);
          if(result===gl.WAIT_FAILED||gl.isContextLost())reject(new Error('Graphics context lost'));
          else if(result===gl.TIMEOUT_EXPIRED)requestAnimationFrame(check);
          else requestAnimationFrame(resolve);
        };
        requestAnimationFrame(check);
      });
    } finally{gl.deleteSync(fence)}
  }
  release() {
    const gl=this.gl;
    for(const {vao,buffers} of this.buffers.values()){
      gl.deleteVertexArray(vao);buffers.forEach(buffer=>gl.deleteBuffer(buffer));
    }
    if(this.labels){
      gl.deleteFramebuffer(this.labels.target);
      gl.deleteRenderbuffer(this.labels.color);
      gl.deleteRenderbuffer(this.labels.depth);
      this.labels=null;
    }
    for(const texture of this.textures.values())gl.deleteTexture(texture);
    for(const {program} of Object.values(this.programs))gl.deleteProgram(program);
    this.buffers.clear();this.textures.clear();this.programs={};
  }
}
