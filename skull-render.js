import {Renderer, compile, projection} from './atlas-render.js?v=4';
import {sectionZ} from './atlas-scans.js?v=2';
import {AxialSections, footprint, frameFor, lensCircle, origin, side, windowedSlice} from './skull-geometry.js?v=fit-2';

const shellVS = `#version 300 es
precision highp float;
${projection}
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float exposure;
layout(location=3) in float dentalCode;
layout(location=4) in vec3 shift;
layout(location=5) in vec3 priorNormal;
uniform float opening, earlier;
flat out float family;
out vec3 N;
out float ao, altitude, support;
void main(){
  vec3 p=position, n=normal;
  family=0.;
  support=0.;
  if(earlier>0.) {
    p+=shift*earlier;
    n=normalize(mix(n,priorNormal,earlier));
  }
  if(opening>=0.) {
    float code=floor(dentalCode*255.+.5);
    if (code>=16.) support=(code-135.)/119.;
    else family=mod(code,8.);
    if(code>=8.) {
      // An illustrative first phase of opening. Pivot between the two
      // modeled condyles. Neither joint translation nor bite is measured.
      vec2 pivot=vec2(9.4,-53.75);
      float c=cos(opening),s=sin(opening);
      mat2 turn=mat2(c,-s,s,c);
      p.yz=pivot+turn*(p.yz-pivot);
      n.yz=turn*n.yz;
    }
  }
  gl_Position=place(p);
  N=view(n);
  ao=exposure;
  altitude=p.z;
}`;

const shellFS = `#version 300 es
precision highp float;
in vec3 N;
in float ao, altitude, support;
flat in float family;
uniform float groups, showSupport;
uniform float cut, light, glass;
uniform vec3 lens;
out vec4 color;
void main() {
  float radial=length(gl_FragCoord.xy-lens.xy)-lens.z;
  if(altitude>cut || (lens.z>0. && radial<0.)) discard;
  vec3 n=normalize(N);
  // A warm softbox with a blue strip of light opposite it. Keep a long tonal
  // roll-off across the crown, even when the key light points at the camera.
  float visibility=clamp(ao*1.055,0.,1.);
  float face=clamp(n.z,0.,1.);
  vec3 key=normalize(vec3(sin(light),.62,cos(light)));
  float soft=smoothstep(-.55,1.14,dot(n,key));
  float fill=max(0.,dot(n,normalize(vec3(.82,.48,.46))));
  float blue=pow(max(0.,dot(n,normalize(vec3(.82,.24,-.44)))),2.5);
  float bounce=pow(max(0.,dot(n,normalize(vec3(-.74,-.64,-.36)))),2.5);
  float rim=pow(1.-face,3.);
  float gloss=max(0.,dot(n,normalize(key+vec3(0.,0.,1.))));
  float sheen=pow(gloss,17.);
  if(glass>=0.) {
    // Fresnel-like rim and a soft reflection that travel with the surface.
    float edge=pow(1.-face,1.65);
    vec3 strip=normalize(vec3(-.77,.61,.48));
    float shine=.48*pow(max(0.,dot(n,strip)),67.)+.055*sheen;
    float fresnel=clamp(1.1*edge+.7*blue+.86*shine,0.,1.);
    vec3 body=mix(vec3(.042,.128,.258),vec3(.235,.6,.812),.28*soft+.24*fill);
    vec3 rgb=mix(body,vec3(.64,.904,1.),fresnel);
    rgb*=mix(.35,1.,visibility);
    rgb+=vec3(.64,.77,.91)*shine*.46+vec3(.16,.22,.25)*edge;
    float opacity=clamp(glass*(.49+.24*soft+.48*(1.-visibility)+1.41*fresnel),0.,1.);
    color=vec4(rgb,opacity);
    return;
  }
  vec3 bone=vec3(.231,.211,.224) + soft*vec3(.682,.63,.53) + fill*vec3(.056,.102,.15);
  if(showSupport>.5) {
    // The map follows the bone through rotation. Preserve the modeling light
    // so the changing colors never hide the relief of the surface.
    vec3 pigment=support>0. ? vec3(.22,.97,.84) : vec3(1.,.58,.26);
    vec3 paint=pigment*(.41+.72*soft+.09*fill);
    bone=mix(bone,paint,smoothstep(.06,.9,abs(support)));
  }
  if(family>.5) {
    vec3 tone=family<1.5 ? vec3(.49,.94,.87) :
      family<2.5 ? vec3(1.,.69,.43) :
      family<3.5 ? vec3(.67,.68,1.) : vec3(1.,.58,.68);
    vec3 enamel=bone*vec3(1.04,1.045,1.06)+vec3(.015,.02,.026);
    bone=mix(enamel,tone*(.33+.77*soft),groups)+.065*sheen;
  }
  vec3 rgb=bone*mix(vec3(.224,.207,.231),vec3(1.),pow(visibility,.96));
  rgb+=(.066*sheen+blue*vec3(.21,.42,.61)+bounce*vec3(.38,.19,.104))*visibility;
  rgb+=rim*vec3(.154,.195,.237)*(.28+.72*visibility)+(1.-soft)*vec3(.025,.043,.083);
  float edge=smoothstep(-.62,0.,altitude-cut);
  if(lens.z>0.) edge=1.-smoothstep(0.,lens.z*.023,radial);
  color=vec4(mix(rgb,vec3(1.,.8,.51),.65*edge),1.);
}`;

const planeVS = `#version 300 es
precision highp float;
${projection}
uniform float cut;
uniform vec2 corner;
uniform float extent;
out vec2 uv;
void main(){
  uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  gl_Position=place(vec3(corner+extent*uv,cut));
}`;

const planeFS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D mask, signalImage, silhouette;
uniform float full;
uniform int scan, outline;
out vec4 color;
void main(){
  if(max(uv.x,uv.y)>1.||min(uv.x,uv.y)<0.) discard;
  float m=texture(mask,uv).r;
  vec3 amber=vec3(1.,.762,.387);
  if(scan==0){
    if(m<.46) discard;
    color=vec4(mix(amber,vec3(1.,.86,.637),m),1.);
    return;
  }
  float v=texture(signalImage,uv).r;
  vec3 rgb=vec3(v);
  if(outline==1){
    // One native pixel to either side of the section boundary.
    vec2 dx=vec2(1./512.,0.);
    float edge=max(max(abs(m-texture(mask,uv+dx).r),abs(m-texture(mask,uv-dx).r)),
                   max(abs(m-texture(mask,uv+dx.yx).r),abs(m-texture(mask,uv-dx.yx).r)));
    rgb=mix(rgb,amber,max(m*.14,smoothstep(.05,1.,edge)*.98));
  }
  float d=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
  float alpha=max(texture(silhouette,uv).r,smoothstep(.03,.23,v));
  if(outline==1) alpha=max(alpha,m);
  color=vec4(mix(vec3(.36,.51,.69),rgb,smoothstep(.0,.003,d)),mix(alpha,1.,full));
}`;

export class SkullRenderer extends Renderer {
  constructor(canvas, shell) {
    super(canvas);
    this.shell = shell;
    this.programs.shell = compile(this.gl,shellVS,shellFS);
    this.programs.plane = compile(this.gl,planeVS,planeFS);
  }

  // Keep the comparison on the GPU. Renderer.release also owns these buffers.
  jawArray(jaw) {
    const gl = this.gl;
    const item = this.upload(jaw);
    gl.bindVertexArray(item.vao);
    if (item.comparison) return;
    for (const [location,data] of [[4,jaw.shift],[5,jaw.priorNormal]]) {
      const buffer=gl.createBuffer();
      item.buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location,3,gl.FLOAT,false,0,0);
    }
    item.comparison=true;
  }

  // Each texture holds a single slice. Do not duplicate whole MRI volumes on the GPU.
  texture(unit, next, size = 512) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0+unit);
    if (!this.textures.has(unit)) {
      const texture = gl.createTexture();
      this.textures.set(unit,texture);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.R8,size,size);
      for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
      for (const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D,this.textures.get(unit));
    if (next) gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,size,size,gl.RED,gl.UNSIGNED_BYTE,next);
  }

  draw(state, brain, scan, target, jaw) {
    const {canvas, gl, shell} = this;
    const {mode, slice, outline, light, open} = state;
    const frame = frameFor(state,canvas.width,canvas.height,target);
    if (state.fromCenter) {
      frame.center = frame.center.map((v,i) => v + (state.fromCenter[i]-v)*(1-state.progress));
    }
    if (state.fromSpan) frame.span += (state.fromSpan-frame.span)*(1-state.progress);
    const lower = mode === 'jaw' && state.detail && state.detail !== 'full';
    const cam = this.begin(frame);
    const lens = mode === 'reveal' && state.view === 'window';
    const glass = mode === 'reveal' && state.view === 'glass';
    const cut = mode === 'mri' ? sectionZ(slice-1) : mode === 'reveal' && !lens && !glass
      ? shell.max[2] + 1 - (shell.max[2]-shell.min[2]+2)*open/100 : 240;
    if (mode === 'reveal') this.surface(brain);
    if (glass && state.opacity === 0) return cam;
    gl.bindVertexArray(this.upload(shell).vao);
    const u = this.use('shell');
    const [x,y,r] = lensCircle(state,canvas.width,canvas.height);
    u.lens([x,canvas.height-y,lens ? r : 0]);
    u.cut(cut);
    u.glass(glass ? state.opacity/100 : -1);
    u.light(light*Math.PI/180);
    u.opening(-1);
    u.earlier(0);
    u.groups(0);
    u.showSupport(0);
    if (glass) {
      // Keep only the nearest surface. Summing translucent back walls would
      // make the result depend on triangle order and the number of creases.
      gl.colorMask(false,false,false,false);
      gl.drawElements(gl.TRIANGLES,shell.indices.length,gl.UNSIGNED_INT,0);
      gl.colorMask(true,true,true,true);
      gl.enable(gl.BLEND);
    }
    if (!lower) gl.drawElements(gl.TRIANGLES,shell.indices.length,gl.UNSIGNED_INT,0);
    if (mode === 'jaw') {
      this.jawArray(jaw);
      u.earlier(state.detail === 'lower' ? (state.earlier ?? Number(state.fit==='earlier')) : 0);
      u.opening(lower ? 0 : state.hinge*Math.PI/180);
      u.groups(!lower && state.color ? 1 : 0);
      u.showSupport(state.detail === 'map' ? 1 : 0);
      const count = lower ? (state.crowns ? jaw.lowerCount : jaw.boneCount) : jaw.indices.length;
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    } else if (mode !== 'bone' && !lens && !glass) {
      this.sections ??= new AxialSections(shell);
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      const p = this.use('plane');
      const mask = this.lastCut === cut ? null : this.sections.at(cut);
      this.texture(0,mask);
      if (mask) this.sectionPresent = mask.includes(255);
      this.lastCut = cut;
      const refresh = mode === 'mri' && (scan !== this.lastScan || slice !== this.lastSlice);
      const pixels = refresh && windowedSlice(scan,slice-1);
      this.texture(1,pixels);
      this.texture(2,pixels && footprint(pixels),128);
      if (refresh) { this.lastScan = scan; this.lastSlice = slice; }
      p.mask(0); p.signalImage(1); p.silhouette(2); p.full(frame.full);
      if (mode === 'mri') gl.enable(gl.BLEND);
      p.corner(origin); p.extent(side); p.cut(cut);
      p.scan(mode === 'mri' ? 1 : 0);
      p.outline(outline ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.activeTexture(gl.TEXTURE0);
    }
    return cam;
  }
}
