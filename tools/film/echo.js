// Offline 3D plate for the short opening. The last pose is the atlas's own
// camera, shader and surface. No photographic face or text layer is used.
import {Exhibit, preset, defaults} from './atlas-scene.js?v=2';
import {projection, compile, mix} from './atlas-render.js?v=2';
import {sectionZ} from './atlas-scans.js?v=2';

const layerVS=`#version 300 es
precision highp float;
${projection}
uniform float height;
out vec2 uv;
void main(){
  uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  vec3 p=vec3(uv*240.0256-vec2(120.,108.),height);
  gl_Position=place(p);
}`;
const layerFS=`#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray scan;
uniform float index,alpha,emphasis,scribe,skirt;
in vec2 uv;
out vec4 color;
void main(){
  if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>1.)discard;
  vec3 coord=vec3(uv,index);
  vec2 sampleValue=texture(scan,coord).rg;
  if(sampleValue.g<.46)discard;
  float v=pow(clamp(sampleValue.r*1.24,0.,1.),.88);
  vec2 a=vec2(.0039,0.);
  float inside=min(min(texture(scan,coord+vec3(a.xy,0)).g,texture(scan,coord-vec3(a.xy,0)).g),
                   min(texture(scan,coord+vec3(a.yx,0)).g,texture(scan,coord-vec3(a.yx,0)).g));
  vec3 ink=mix(vec3(.016,.036,.07),vec3(.98,.99,1.),v);
  vec3 gel=mix(vec3(.96,.22,.43),vec3(.17,.66,1.),smoothstep(10.,22.,index));
  vec3 tint=mix(gel*(.17+v),ink,emphasis);
  vec3 edge=mix(gel+.37,vec3(.72,.94,1.),emphasis);
  float d=uv.y-scribe;
  float glow=exp(-abs(d)*38.);
  tint=mix(tint,edge,clamp(1.-inside,0.,1.)*.84);
  tint+=vec3(.63,1.,1.)*(glow+.4*exp(-130.*abs(uv.y-skirt)));
  color=vec4(tint,(1.-smoothstep(.0,.02,d))*alpha);
}`;
const starFS=`#version 300 es
precision highp float;
in vec4 pigment;
out vec4 color;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  float g=clamp(1.-dot(d,d),0.,1.);
  color=vec4(pigment.rgb,pigment.a*g*g);
}`;
const starVS=`#version 300 es
precision highp float;
precision highp sampler2DArray;
${projection}
uniform sampler2DArray scan;
uniform float dots,time,assemble,sweep,haze,shine;
out vec4 pigment;
float hash(vec3 p) {
  p=fract(p*vec3(.11369,.13787,.57177));
  p+=dot(p,p.yzx+19.19);return fract((p.x+p.y)*p.z);
}
void main(){
  int s=gl_VertexID;
  int j=s/(170*170);
  ivec3 ijk=ivec3((s%170)*3+1,((s/170)%170)*3+1,j+5);
  vec2 voxel=texelFetch(scan,ijk,0).rg;
  if(voxel.g<.5){
    pigment=vec4(0.);gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;
  }
  vec3 p=(vec3(ijk)+.5)*vec3(.4688,.4688,6.50008347)-vec3(120.,108.,96.);
  float r=hash(vec3(ijk)),q=hash(vec3(ijk.yzx)),b=hash(vec3(ijk.zxy));
  float e=voxel.r;
  float spiral=1.-smoothstep(.0,.96,assemble*.8+r*.28);
  float gap=dot(p-center,upAxis)-sweep;
  float light=exp(-abs(gap)*.14);
  float elevation=clamp((p.z+65.)/128.+(e-.55)*.71,0.,1.);
  float angle=spiral*(.63+b*.64)+sin(q*12.+time*.14)*.009;
  float salt=smoothstep(.986,1.,r);
  // During the dissolve a field of sparks converges on the actual acquired
  // sample centers. This motion is an animation, not a measurement.
  p.xy=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xy;
  p+=vec3(sin(q*47.),cos(q*47.),(b-.5)*1.8)*
     (spiral*(10.+q*54.)+.78+salt*(6.+47.*(1.-haze)));
  p.z+=sin(r*64.)*(2.+spiral*7.);
  vec3 low=vec3(1.,.12,.33),mid=vec3(.28,.4,1.),high=vec3(.12,.94,1.);
  vec3 rgb=mix(mix(low,mid,smoothstep(.08,.55,elevation)),high,smoothstep(.53,.9,elevation));
  rgb=mix(rgb,vec3(1.,.64,.4),light)+.3*e*e;
  float intensity=mix(.24,1.,smoothstep(.08,1.,e))*(.47+r*.77);
  float near=clamp((dot(p,eye)+60.)/135.,0.,1.);
  gl_Position=place(p);
  gl_PointSize=max(1.1,dots*(.66+e*.31+r*.34+light*.38+salt*.68));
  float power=(.062+.191*near+.27*light+.27*salt)*intensity;
  pigment=vec4(rgb,power*shine*smoothstep(-3.,.8,gap));
}`;
const rimVS=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float exposure;
${projection}
uniform float dots,sweep,shine;
out vec4 pigment;
void main(){
  vec3 p=position,n=view(normal);
  float edge=pow(1.-abs(n.z),2.);
  float r=fract((p.x+p.y*.23+p.z)*3.77);
  float rise=smoothstep(-45.,65.,p.z);
  float gap=dot(p-center,upAxis)-sweep;
  float glow=exp(-abs(gap)*.23);
  vec3 hue=mix(vec3(1.,.23,.41),vec3(.21,.78,1.),rise)+.18*edge;
  hue=mix(hue,vec3(1.,.97,.72),glow);
  float bright=(.23+.67*max(0.,n.z)+.46*edge)*(.22+exposure*.78)*(.35+.78*r);
  bright*=mix(.36,1.,smoothstep(-45.,65.,dot(p,eye)));
  float spark=step(.965,r);
  gl_Position=place(p);
  gl_PointSize=max(1.,dots*(.6+.4*r+.23*edge+.42*spark+.47*glow));
  pigment=vec4(hue,(.78+glow*.54+spark*.54)*bright*shine*smoothstep(-2.,.1,gap));
}`;

export async function openStudio(size=1680,quality=2) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=Math.round(size*quality*.68);
  const out=document.createElement('canvas');
  out.width=out.height=size;
  const ctx=out.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  const study=new Exhibit(canvas);
  await study.prepare({...defaults(),mode:'layers',key:'t2'});
  const r=study.renderer,gl=r.gl;
  const scan=study.sources.t2,surface=study.data.surface[0];
  for(const [key,vs,fs] of [['echo',layerVS,layerFS],['fire',starVS,starFS],['skin',rimVS,starFS]])
    r.programs[key]=compile(gl,vs,fs);
  const plane=(index,z,emphasis,alpha,scribe,skirt)=>{
    if(alpha<=.001)return;
    gl.bindVertexArray(null);
    const u=r.use('echo');
    r.bindScan(scan);
    u.index(index);u.height(z);u.scan(0);u.alpha(alpha);
    u.emphasis(emphasis);u.scribe(scribe);u.skirt(skirt);
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
  return f=>{
    const step=(a,b)=>{
      const x=Math.max(0,Math.min(1,(f-a)/(b-a)));
      return x*x*(3-2*x);
    };
    const camera=preset(defaults());
    const travel=step(45,67);
    const flatten=step(65,86);
    const orbit=step(63,132);
    const split=step(66,84)*(1-step(89,100));
    // Match the dolly at the narrow end of the scanner. The last 23
    // frames use the exact resting angle and span of the surface tool.
    const scale=.042+.424*travel**2-.038*split-.016*step(105,130);
    const tilt=7.6*step(37,64)-7.6*step(62,76);
    const pose={...camera,zoom:scale/.68,
      yaw:mix(-90,camera.yaw,orbit)+9*Math.sin(Math.PI*orbit),
      pitch:mix(90,11,flatten)+7*step(94,131),
      roll:tilt-5*Math.sin(Math.PI*orbit)};
    const cam=r.begin(pose);
    const rise=step(103,132);
    const sweep=mix(-84,84,rise);
    const scribe=mix(.06,1.06,step(47,65));
    const dissolve=step(89,102);
    const light=step(86,99)*(1-step(121,133));
    const sparkle=step(72,88)*(1-step(101,112));
    if(f<103){
      for(const [i,n] of [9,12,15,18,21].entries()){
        const offset=i-2,d=Math.abs(offset);
        const z=sectionZ(n)+offset*18*split;
        const pulse=step(67+i*5,72+i*5);
        const spread=d?step(65+d*5,71+d*5):1;
        const alpha=(d?.65:.99)*spread*(1-dissolve);
        plane(n,z,d?.39+.25*pulse:1,alpha,scribe,mix(.0,1.1,step(68+i*5,80+i*5)));
      }
    }
    if(light||sparkle){
      gl.bindVertexArray(null);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      const u=r.use('fire');
      r.bindScan(scan);
      u.scan(0);u.dots(cam.size*1.27);u.time(f);u.sweep(sweep);
      u.assemble(step(70,102));u.haze(step(89,100));u.shine(light+sparkle*.21);
      gl.drawArrays(gl.POINTS,0,170*170*22);
      const v=r.use('skin');
      v.dots(cam.size*1.08);v.sweep(sweep);v.shine(light);
      gl.bindVertexArray(r.upload(surface).vao);
      gl.drawArrays(gl.POINTS,0,surface.vertices.length/3);
    }
    if(f>=103){
      // Sweep the skin on in camera space so the edge follows the silhouette.
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0,0,canvas.width,Math.round(canvas.height*.5+sweep*cam.size));
      r.surface(surface);
      gl.disable(gl.SCISSOR_TEST);
    }
    ctx.clearRect(0,0,size,size);
    ctx.drawImage(canvas,.16*size,.16*size,.68*size,.68*size);
    if(rise>0&&rise<1){
      const y=size*(.5-sweep*scale/camera.span);
      const rim=ctx.createLinearGradient(0,y-size*.026,0,y+size*.043);
      for(const [x,c] of [[0,'#92edff00'],[.34,'#9debff55'],[.375,'#d7fdffff'],
        [.396,'#ffebfdfa'],[.43,'#ff9a9966'],[1,'#ffbac000']])rim.addColorStop(x,c);
      ctx.save();ctx.globalCompositeOperation='source-atop';
      ctx.fillStyle=rim;ctx.fillRect(0,y-size*.026,size,size*.07);ctx.restore();
    }
    return out.toDataURL('image/png').split(',')[1];
  };
}
