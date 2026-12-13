import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';

const QUALITY = {
  low: {step: 2.2, steps: 192, ratio: 1},
  balanced: {step: 1.15, steps: 448, ratio: 1.5},
  high: {step: .68, steps: 768, ratio: 2}
};

// MRI and mask both use scanner RAS in mm. Three.js world axes are (R, S, -A).
const VERTEX = `
precision highp float;
in vec3 position;
out vec2 screenPosition;
void main() {
  screenPosition = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler3D;
in vec2 screenPosition;
out vec4 fragmentColor;
uniform sampler2DArray volume;
uniform sampler3D brainMask;
uniform mat4 inverseProjection;
uniform mat4 cameraWorld;
uniform mat4 rasToVoxel;
uniform mat4 voxelToRAS;
uniform bool cutaway;
uniform mat3 normalToRAS;
uniform vec3 dims;
uniform vec3 spacing;
uniform vec3 maskOrigin;
uniform vec3 maskPitch;
uniform vec3 maskDims;
uniform vec3 brainMin;
uniform vec3 brainMax;
uniform vec2 windowRange;
uniform vec2 bodyWindow;
uniform float cutPosition;
uniform int cutAxis;
uniform float stepSize;
uniform int maxSteps;
uniform int mode;
uniform bool brainOnly;
uniform float opacity;
uniform float floorValue;
uniform float ceilingValue;
uniform float cut;
uniform int detailSlice;
uniform int slabRadius;

vec3 worldToRAS(vec3 p) { return vec3(p.x, -p.z, p.y); }

bool slab(float origin, float direction, float lo, float hi, inout float start, inout float end) {
  if (abs(direction) < 1e-7) return origin >= lo && origin <= hi;
  float a = (lo-origin)/direction;
  float b = (hi-origin)/direction;
  start = max(start, min(a,b));
  end = min(end, max(a,b));
  return end > start;
}

float windowSignal(float raw, vec2 limits) {
  float value = (raw-windowRange.x)/(windowRange.y-windowRange.x);
  return clamp((value-limits.x)/max(limits.y-limits.x, .0001), 0.0, 1.0);
}

// The texture array keeps the measured planes separate. Filtering within a
// slice is bilinear; volume rays interpolate through the physical slice gap.
vec4 sampleMRI(vec3 voxel) {
  vec2 uv = (voxel.xy + .5) / dims.xy;
  float z = clamp(voxel.z, 0.0, dims.z-1.0);
  float k = floor(z);
  vec4 a = texture(volume, vec3(uv, k));
  vec4 b = texture(volume, vec3(uv, min(k+1.0, dims.z-1.0)));
  return mix(a,b,z-k);
}

// Parallel projection through selected acquired planes. At face-on orientation,
// every candidate is at the same native (x,y), independent of slice depth.
void drawDetail(vec3 ray) {
  mat3 basis = mat3(cameraWorld);
  float distanceToCenter = length(cameraWorld[3].xyz);
  vec3 origin = basis * vec3(ray.xy * distanceToCenter / -ray.z, 0.0);
  vec3 direction = -basis[2];
  float minimum = 1.0;
  bool hit = false;
  for (int i = -2; i <= 2; ++i) {
    int layer = detailSlice + i;
    if (abs(i) > slabRadius || layer < 0 || layer >= int(dims.z)) continue;
    float t = (-float(i) * spacing.z - origin.z) / direction.z;
    vec2 pos = (origin.xy + t * direction.xy) * vec2(-1.0,1.0);
    vec2 uv = .5 + pos / (spacing.xy * dims.xy);
    if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) continue;
    minimum = min(minimum, texture(volume,vec3(uv,float(layer))).r);
    hit = true;
  }
  if (!hit) discard;
  fragmentColor = vec4(vec3(windowSignal(minimum,vec2(floorValue,ceilingValue))),1.0);
}

void main() {
  vec4 ray = inverseProjection * vec4(screenPosition,1.0,1.0);
  if (detailSlice >= 0 && !cutaway) {
    drawDetail(ray.xyz);
    return;
  }
  if (cut >= 1.0 || opacity <= 0.0) discard;
  vec3 origin = worldToRAS(cameraWorld[3].xyz);
  vec3 direction = normalize(worldToRAS(mat3(cameraWorld) * ray.xyz));
  vec3 vo = (rasToVoxel * vec4(origin,1.0)).xyz;
  vec3 vd = mat3(rasToVoxel) * direction;
  // In cutaway space, the selected native plane is z=0. The viewer
  // looks from below it towards the crown, with anterior at screen top.
  mat3 lightBasis = mat3(cameraWorld);
  if (cutaway) {
    vec3 flip = vec3(-1.0,1.0,-1.0);
    vec3 center = vec3(.5*(dims.xy-1.0),float(detailSlice));
    vo = center + flip * cameraWorld[3].xyz / spacing;
    vd = flip * normalize(lightBasis * ray.xyz) / spacing;
    origin = (voxelToRAS * vec4(vo,1.0)).xyz;
    direction = mat3(voxelToRAS)*vd;
  }
  float start = 0.0;
  float end = 1e20;
  if (!slab(vo.x,vd.x,-.5,dims.x-.5,start,end)
   || !slab(vo.y,vd.y,-.5,dims.y-.5,start,end)
   || !slab(vo.z,vd.z,cutaway ? float(detailSlice) : -.5,dims.z-.5,start,end)
   || (!cutaway && !slab(origin[cutAxis],direction[cutAxis],-1e5,cutPosition,start,end))) discard;

  // Travel in mm, adapting to the anisotropic voxel spacing along this ray.
  vec3 rate = abs(vd);
  float stepsPerMm = max(max(rate.x,rate.y),max(rate.z,1.25)) / stepSize;
  int count = int(clamp(ceil((end-start)*stepsPerMm),1.0,float(maxSteps)));
  float dt = (end-start)/float(count);
  // Skip rays and steps outside the mask's bounding box. Keep the original
  // sample grid and front/back distances so lighting and depth stay stable.
  int first = 0;
  if (brainOnly) {
    float lo = start, hi = end;
    if (!slab(origin.x,direction.x,brainMin.x,brainMax.x,lo,hi)
     || !slab(origin.y,direction.y,brainMin.y,brainMax.y,lo,hi)
     || !slab(origin.z,direction.z,brainMin.z,brainMax.z,lo,hi)) discard;
    first = int(floor((lo-start)/dt));
    count = min(count,int(ceil((hi-start)/dt)));
  }
  vec3 maskStart = ((origin-maskOrigin)/maskPitch+.5)/maskDims;
  vec3 maskStep = direction/(maskPitch*maskDims);
  vec3 sideLight = lightBasis * vec3(-.55,.72,0.0);
  vec3 light = normalize(-direction + (cutaway ?
    normalToRAS * (vec3(-1.0,1.0,-1.0)*sideLight) : worldToRAS(sideLight)));
  // Show the actual selected grayscale image on the exposed cut surface.
  // Outside its mask, rays continue into the shaded tissue behind it.
  if (cutaway && abs(vo.z+start*vd.z-float(detailSlice)) < .001) {
    vec3 uvw = maskStart + start*maskStep;
    if (texture(brainMask,uvw).r >= .5) {
      vec2 uv = (vo.xy+start*vd.xy+.5)/dims.xy;
      float raw = texture(volume,vec3(uv,float(detailSlice))).r;
      fragmentColor = vec4(vec3(windowSignal(raw,vec2(floorValue,ceilingValue))),1.0);
      return;
    }
  }
  // Oblique RAS cuts fall between native planes. Interpolate the display
  // samples at the exposed face. The pink edge follows the T1 mask where
  // it crosses the selected plane, independent of the underlying contrast.
  if (cut > 0.0 && brainOnly && mode == 3 && !cutaway && direction[cutAxis] < 0.0
      && abs(origin[cutAxis]+start*direction[cutAxis]-cutPosition) < .001) {
    vec3 at = maskStart + start * maskStep;
    if (texture(brainMask,at).r >= .5) {
      float signal = windowSignal(sampleMRI(vo + vd*start).r,vec2(floorValue,ceilingValue));
      vec3 u = vec3(0.0), v = vec3(0.0);
      u[(cutAxis+1)%3] = .8;
      v[(cutAxis+2)%3] = .8;
      u /= maskDims;
      v /= maskDims;
      float inside = min(min(texture(brainMask,at+u).r,texture(brainMask,at-u).r),
                         min(texture(brainMask,at+v).r,texture(brainMask,at-v).r));
      float edge = 1.0 - smoothstep(.05,.95,inside);
      vec3 face = mix(vec3(signal),vec3(1.0,.62,.73),edge*.92);
      fragmentColor = vec4(face,opacity);
      return;
    }
  }
  float maximum = 0.0;
  float peakDepth = 0.0;
  float rawPeak = -1.0;
  float integral = 0.0;
  vec4 accumulated = vec4(0.0);
  bool shaded = mode == 3;
  float extinction = -log(max(1.0-opacity*.995,.005)) / (shaded ? 3.0 : 18.0);
  for (int i=first; i<768; i++) {
    if (i >= count) break;
    float t = start+(float(i)+.5)*dt;
    float coverage = 1.0;
    if (brainOnly) {
      vec3 uvw = maskStart + t * maskStep;
      if (any(lessThan(uvw,vec3(0.0))) || any(greaterThan(uvw,vec3(1.0)))) continue;
      coverage = texture(brainMask,uvw).r;
      if (coverage == 0.0 || ((mode == 2 || mode == 4) && coverage < .5)) continue;
    }
    vec4 voxel = sampleMRI(vo + vd*t);
    float value = windowSignal(voxel.r,cutaway ? bodyWindow : vec2(floorValue,ceilingValue));
    if (mode == 4) {
      // Windowing can saturate multiple samples at white. Choose the peak
      // using the source display value first and retain the nearest tie.
      if(voxel.r>rawPeak){
        rawPeak=voxel.r;
        peakDepth=(t-start)/(end-start);
        maximum=value;
      }
    } else if (mode == 2) {
      maximum = max(maximum,value);
      if (maximum >= 1.0) break;
    } else if (mode == 1) {
      integral += coverage*value*dt;
    } else if (value > 0.0) {
      float density = shaded ? value*value : value;
      float alpha = 1.0-exp(-coverage*density*extinction*dt);
      float shade = mix(1.0,.73,(t-start)/(end-start));
      if (shaded) {
        // The packed gradient points into brighter tissue. Suppress lighting
        // in flat, low-contrast regions where the normal is poorly defined.
        vec3 grad = normalToRAS * (voxel.gba - 128.0/255.0);
        float diffuse = dot(-grad,light)/sqrt(dot(grad,grad)+.0004);
        shade *= (.56 + .64 * max(diffuse,0.0)) * (.27 + .8*value);
      }
      vec3 color = mix(vec3(.68,.79,.91),vec3(1.0,.985,.96),value);
      accumulated.rgb += (1.0-accumulated.a)*alpha*color*shade;
      accumulated.a += (1.0-accumulated.a)*alpha;
      if (accumulated.a > .995) break;
    }
  }
  if (mode == 4) {
    // Ray fraction through the visible acquisition box, not anatomical depth.
    vec3 warm = mix(vec3(1.0,.83,.48), vec3(1.,.37,.58),smoothstep(.14,.43,peakDepth));
    vec3 cool = mix(vec3(.52,.44,1.),vec3(.23,.91,1.),smoothstep(.55,.87,peakDepth));
    vec3 hue = mix(warm,cool,smoothstep(.4,.6,peakDepth));
    fragmentColor=vec4(hue,maximum*opacity);
  } else if (mode == 2) {
    fragmentColor = vec4(vec3(1.0), maximum * opacity);
  } else if (mode == 1) {
    float intensity = 1.0-exp(-integral/length(dims*spacing)*opacity*10.0);
    fragmentColor = vec4(vec3(.92,.96,1.0),intensity);
  } else {
    fragmentColor = vec4(accumulated.rgb/max(accumulated.a,.00001),accumulated.a);
  }
  if (fragmentColor.a <= .00001) discard;
}
`;

// Retain the original byte in R. GBA hold finite differences in physical
// units, used only for lighting. Precomputing these avoids six reads per step.
function packGradients({data, dims, spacing}) {
  const [nx, ny, nz] = dims;
  const stride = nx * ny;
  const packed = new Uint8Array(data.length * 4);
  const scaleY = spacing[0] / spacing[1];
  const scaleZ = 2 * spacing[0] / spacing[2];
  const encode = d => Math.min(255, Math.max(0, Math.round(128 + d)));
  for (let z = 0; z < nz; z++) {
    const back = z === 0 ? 0 : stride;
    const front = z === nz - 1 ? 0 : stride;
    for (let y = 0; y < ny; y++) {
      const below = Math.min(2, y) * nx;
      const above = Math.min(2, ny - 1 - y) * nx;
      for (let x = 0, i = z * stride + y * nx; x < nx; x++, i++) {
        packed[4*i] = data[i];
        packed[4*i+1] = encode(data[i+Math.min(2, nx-1-x)] - data[i-Math.min(2, x)]);
        packed[4*i+2] = encode((data[i+above] - data[i-below]) * scaleY);
        packed[4*i+3] = encode((data[i+front] - data[i-back]) * scaleZ);
      }
    }
  }
  return packed;
}

function scanTexture(texture, format) {
  texture.format = format;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

// Framing uses row endpoints so the empty corners of an oblique scan do
// not force a distant camera. It never changes the samples drawn by the GPU.
function framePoints(data, dims, transform, threshold) {
  const [nx, ny, nz] = dims;
  const points = [];
  const rowStep = Math.max(1, Math.floor(ny / 160));
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y += rowStep) {
      const offset = (z * ny + y) * nx;
      let low = 0, high = nx - 1;
      while (low < nx && data[offset+low] <= threshold) low++;
      if (low === nx) continue;
      while (high > low && data[offset+high] <= threshold) high--;
      for (const x of [low,high]) {
        const p = new THREE.Vector3(x,y,z).applyMatrix4(transform);
        points.push(new THREE.Vector3(p.x,p.z,-p.y));
      }
    }
  }
  if (!points.length) throw new Error('The scan has no visible signal.');
  const box = new THREE.Box3().setFromPoints(points);
  const center = box.getCenter(new THREE.Vector3());
  const bounds = new THREE.Box3(
    new THREE.Vector3(box.min.x,-box.max.z,box.min.y),
    new THREE.Vector3(box.max.x,-box.min.z,box.max.y)
  );
  for (const point of points) point.sub(center);
  return {center, points, bounds};
}

/** Standalone on-demand renderer; no data loading or UI settings are owned here. */
export class VolumeRenderer {
  constructor(holder, {onError, onInteraction, onCamera} = {}) {
    this.holder = holder;
    this.onError = onError;
    this.onInteraction = onInteraction;
    this.onCamera = onCamera;
    this.sweeping = false;
    this.settings = null;
    this.active = true;
    this.disposed = false;
    this.failed = false;
    this.hasData = false;
    this.interacting = false;
    this.frame = null;
    this.restoreTimer = null;
    this.width = 0;
    this.height = 0;
    this.events = new AbortController();
    try {
      if (!(holder instanceof HTMLElement)) throw new Error('The MRI volume needs a display container.');
      this.canvas = document.createElement('canvas');
      this.canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline-offset:-4px';
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('role','img');
      this.canvas.setAttribute('aria-label','3D MRI volume. Drag to rotate, scroll or pinch to zoom. Arrow keys rotate; plus and minus zoom; Home resets the camera.');
      // This viewer draws only on demand. Keep the last frame visible when WebKit
      // recomposites the canvas after a rotation or change of render resolution.
      const context = this.canvas.getContext('webgl2',{
        alpha:true,antialias:false,premultipliedAlpha:false,powerPreference:'low-power',
        preserveDrawingBuffer:true
      });
      if (!context) throw new Error('3D MRI rendering requires WebGL 2. Try another browser or enable graphics acceleration.');
      this.renderer = new THREE.WebGLRenderer({canvas:this.canvas,context,alpha:true,antialias:false,premultipliedAlpha:false});
      this.renderer.setClearColor(0x000000,0);
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.debug.onShaderError = () => { throw new Error('The MRI volume shader could not run on this graphics device.'); };
      this.maxTextureSize = context.getParameter(context.MAX_3D_TEXTURE_SIZE);
      this.maxPlaneSize = context.getParameter(context.MAX_TEXTURE_SIZE);
      this.maxLayers = context.getParameter(context.MAX_ARRAY_TEXTURE_LAYERS);
      holder.append(this.canvas);
      this.camera = new THREE.PerspectiveCamera(34,1,.1,10000);
      this.camera.position.set(-350,170,-530);
      this.controls = new OrbitControls(this.camera,this.canvas);
      this.controls.enableDamping = false;
      this.controls.enablePan = false;
      this.controls.rotateSpeed = .8;
      this.controls.addEventListener('change',() => this.requestDraw());
      this.controls.addEventListener('start',() => this.beginInteraction());
      this.controls.addEventListener('end',() => this.endInteraction());
      this.uniforms = {
        volume:{value:null},brainMask:{value:null},
        inverseProjection:{value:new THREE.Matrix4()},cameraWorld:{value:new THREE.Matrix4()},
        brainMin:{value:new THREE.Vector3()},brainMax:{value:new THREE.Vector3()},
        dims:{value:new THREE.Vector3()},spacing:{value:new THREE.Vector3()},
        maskOrigin:{value:new THREE.Vector3()},maskPitch:{value:new THREE.Vector3()},maskDims:{value:new THREE.Vector3()},
        rasToVoxel:{value:new THREE.Matrix4()},voxelToRAS:{value:new THREE.Matrix4()},cutaway:{value:false},normalToRAS:{value:new THREE.Matrix3()},
        windowRange:{value:new THREE.Vector2()},bodyWindow:{value:new THREE.Vector2()},cutPosition:{value:0},cutAxis:{value:0},stepSize:{value:1},maxSteps:{value:448},
        detailSlice:{value:-1},slabRadius:{value:0},
        mode:{value:0},brainOnly:{value:false},opacity:{value:.45},floorValue:{value:.05},ceilingValue:{value:.6},cut:{value:0},
      };
      this.material = new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:VERTEX,fragmentShader:FRAGMENT,uniforms:this.uniforms,blending:THREE.NoBlending,depthTest:false,depthWrite:false});
      this.geometry = new THREE.PlaneGeometry(2,2);
      this.quad = new THREE.Mesh(this.geometry,this.material);
      this.quad.frustumCulled = false;
      this.scene = new THREE.Scene();
      this.scene.add(this.quad);
      this.canvas.addEventListener('keydown',event => this.onKey(event),{signal:this.events.signal});
      this.canvas.addEventListener('webglcontextlost',event => {
        event.preventDefault();
        this.fail(new Error('The graphics context was lost. Reload this volume view to try again.'));
      },{signal:this.events.signal});
      document.addEventListener('visibilitychange',() => this.syncActive(),{signal:this.events.signal});
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(holder);
      this.syncActive();
      this.resize();
    } catch (error) { this.fail(error); }
  }

  setData({mask, maskDims, maskSpacing, maskOrigin, sources}, settings) {
    const source = sources.get(settings.source);
    if (maskDims.some(n => n > this.maxTextureSize) || source.dims[2] > this.maxLayers ||
        source.dims.slice(0,2).some(n => n > this.maxPlaneSize)) {
      throw new Error('The volume exceeds this device’s texture limits.');
    }
    const u = this.uniforms;
    u.maskOrigin.value.set(...maskOrigin);
    u.maskPitch.value.set(...maskSpacing);
    u.maskDims.value.set(...maskDims);
    // Use the full R8 range so linear filtering can soften the mask edge.
    const occupancy = new Uint8Array(mask.length);
    for (let i = 0; i < mask.length; i++) occupancy[i] = mask[i] * 255;
    this.maskTexture = scanTexture(new THREE.Data3DTexture(occupancy,...maskDims), THREE.RedFormat);
    u.brainMask.value = this.maskTexture;

    const maskMatrix = new THREE.Matrix4().makeScale(...maskSpacing).setPosition(...maskOrigin);
    const matrix = new THREE.Matrix4().set(...source.affine);
    this.frames = {
      head: framePoints(source.data, source.dims, matrix, source.window[1] * .12),
      brain: framePoints(mask, maskDims, maskMatrix, 0),
    };
    const [nx, ny, nz] = source.dims;
    // Extend by one voxel to include all partially occupied samples.
    u.brainMin.value.copy(this.frames.brain.bounds.min).sub(u.maskPitch.value);
    u.brainMax.value.copy(this.frames.brain.bounds.max).add(u.maskPitch.value);
    this.scanBounds = new THREE.Box3();
    for (const x of [-.5,nx-.5]) for (const y of [-.5,ny-.5]) for (const z of [-.5,nz-.5]) {
      this.scanBounds.expandByPoint(new THREE.Vector3(x,y,z).applyMatrix4(matrix));
    }
    this.hasData = true;
    this.setSource(source);
    this.setSettings(settings);
  }

  setSource(source) {
    if (this.source === source) return;
    const u = this.uniforms;
    // Retain one previous packed source for fast T2 ↔ MERGE comparison.
    const packed = this.previous?.source === source ? this.previous.packed : packGradients(source);
    this.previous = this.source ? {source:this.source, packed:this.volumeTexture.image.data} : null;
    const texture = new THREE.DataArrayTexture(packed, ...source.dims);
    this.volumeTexture?.dispose();
    this.volumeTexture = scanTexture(texture, THREE.RGBAFormat);
    u.volume.value = this.volumeTexture;
    u.dims.value.set(...source.dims);
    u.spacing.value.set(...source.spacing);
    u.rasToVoxel.value.set(...source.inverseAffine);
    u.voxelToRAS.value.set(...source.affine);
    u.windowRange.value.set(source.window[0]/255,source.window[1]/255);
    const rotation = new THREE.Matrix4().extractRotation(new THREE.Matrix4().set(...source.affine));
    u.normalToRAS.value.setFromMatrix4(rotation);
    this.source = source;
    this.requestDraw();
  }

  setSettings(settings) {
    if (this.disposed) return;
    const changedView = this.settings?.selection !== settings.selection ||
      this.settings?.cutaway !== settings.cutaway;
    this.settings = {...settings};
    const u = this.uniforms;
    const detail = settings.selection === 'detail';
    u.cutaway.value = detail && settings.cutaway;
    u.detailSlice.value = detail ? settings.slice-1 : -1;
    u.slabRadius.value = (settings.slab-1)/2;
    u.mode.value = ['translucent','xray','mip','shaded','depth'].indexOf(settings.mode);
    u.brainOnly.value = settings.selection === 'brain' || u.cutaway.value;
    u.opacity.value = settings.opacity;
    u.floorValue.value = settings.floor;
    u.ceilingValue.value = settings.ceiling;
    if (settings.bodyWindow) u.bodyWindow.value.set(...settings.bodyWindow);
    const axis = settings.axis || 'x';
    u.cutAxis.value = 'xyz'.indexOf(axis);
    // In Brain only, map the scrubber to the mask's full extent. Otherwise
    // the first and last quarter of a side cut only traverse empty space.
    this.cutBounds = settings.selection === 'brain' ? this.frames.brain.bounds : this.scanBounds;
    const {min,max} = this.cutBounds;
    const bounds = this.frames[settings.selection]?.bounds || this.scanBounds;
    const range = max[axis]-min[axis];
    this.cutStart = (max[axis]-bounds.max[axis])/range;
    this.cutLimit = (max[axis]-bounds.min[axis])/range;
    if (changedView) this.reset();
    this.setCut(settings.cut);
  }

  setCut(depth) {
    const axis = this.settings.axis || 'x';
    const {min,max} = this.cutBounds;
    this.settings.cut = depth;
    this.uniforms.cut.value = depth;
    // With no cut, depth colors refer to the complete acquisition box.
    this.uniforms.cutPosition.value = depth ? THREE.MathUtils.lerp(max[axis],min[axis],depth) : this.scanBounds.max[axis];
    this.requestDraw();
  }

  sweepBounds() {
    // Skip the margins of the acquisition box and turn around before the
    // last visible tissue vanishes.
    const span = this.cutLimit-this.cutStart;
    return [this.cutStart+.035*span,this.cutLimit-.12*span];
  }

  reset() { this.setCamera(this.settings.selection === 'detail' ? (this.settings.cutaway ? 'cutaway' : 'axial') : 'angle'); }

  setCamera(view) {
    if (this.disposed || !this.hasData) return;
    const detail = this.settings.selection === 'detail';
    this.lastPreset = view;
    const directions = {front:[0,0,-1],side:[1,0,0],top:[0,1,.0001],angle:[1.05,2.25,-.85],axial:[0,0,1],cutaway:[.77,-.98,.91]};
    const direction = new THREE.Vector3(...directions[view]).normalize();
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
    const tanHorizontal = tanVertical * this.camera.aspect;
    const controls = this.controls;
    controls.minPolarAngle = detail ? .44 : 0;
    controls.maxPolarAngle = Math.PI - controls.minPolarAngle;
    controls.minAzimuthAngle = detail ? -1.12 : -Infinity;
    controls.maxAzimuthAngle = -controls.minAzimuthAngle;
    controls.minDistance = 40;
    controls.maxDistance = 2200;
    let distance;
    if (detail) {
      controls.target.set(0,0,0);
      // Frame the fluid spaces and the branching signal on both sides.
      if (this.settings.cutaway) {
        controls.target.z = -Math.max(0,Math.min(26,(26-this.settings.slice)*3));
        distance = Math.max(104/tanHorizontal,95/tanVertical);
      } else {
        distance = Math.max(69/tanHorizontal,47/tanVertical);
      }
    } else {
      const {center, points} = this.frames[this.settings.selection];
      const right = new THREE.Vector3().crossVectors(this.camera.up,direction).normalize();
      const up = new THREE.Vector3().crossVectors(direction,right);
      controls.target.copy(center);
      distance = 0;
      for (const p of points) {
        const projected = Math.max(Math.abs(p.dot(right))/tanHorizontal, Math.abs(p.dot(up))/tanVertical);
        distance = Math.max(distance,p.dot(direction)+projected/.92);
      }
    }
    this.camera.position.copy(direction).multiplyScalar(distance).add(controls.target);
    controls.update();
    this.camera.updateProjectionMatrix();
    this.requestDraw();
  }

  onKey(event) {
    if (!this.canDraw() || !this.hasData || event.altKey || event.ctrlKey || event.metaKey) return;
    const actions = {
      ArrowLeft:() => this.controls.rotateLeft(.12),ArrowRight:() => this.controls.rotateLeft(-.12),
      ArrowUp:() => this.controls.rotateUp(.12),ArrowDown:() => this.controls.rotateUp(-.12),
      '+':() => this.controls.dollyIn(.88),'=':() => this.controls.dollyIn(.88),
      '-':() => this.controls.dollyOut(.88),'_':() => this.controls.dollyOut(.88),Home:() => this.reset(),
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    this.beginInteraction();
    actions[event.key]();
    this.endInteraction();
  }

  zoom(inward) {
    if (!this.canDraw() || !this.hasData) return;
    if (inward) this.controls.dollyIn(.84);
    else this.controls.dollyOut(.84);
    this.preview();
  }

  preview() {
    if (!this.canDraw()) return;
    this.interacting = true;
    this.endInteraction();
  }

  beginInteraction() {
    if (!this.canDraw()) return;
    clearTimeout(this.restoreTimer);
    this.lastPreset = null;
    this.interacting = true;
    this.onInteraction?.();
    this.requestDraw();
  }

  endInteraction() {
    clearTimeout(this.restoreTimer);
    if (!this.canDraw()) { this.interacting = false; return; }
    // Wheel start/end arrive in one event. Briefly retain cheaper rendering,
    // then request exactly one full-quality frame after interaction settles.
    this.restoreTimer = setTimeout(() => {
      this.restoreTimer = null;
      this.interacting = false;
      this.requestDraw();
    },140);
  }

  setActive(active) { this.active = Boolean(active); this.syncActive(); }

  canDraw() { return !this.disposed && this.active && !document.hidden; }

  syncActive() {
    if (this.disposed) return;
    const enabled = this.canDraw();
    this.controls.enabled = enabled;
    this.canvas.inert = !enabled;
    if (!enabled) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
      clearTimeout(this.restoreTimer);
      this.restoreTimer = null;
      this.interacting = false;
    } else { this.resize(); this.requestDraw(); }
  }

  resize() {
    if (this.disposed) return;
    const width = Math.floor(this.holder.clientWidth);
    const height = Math.floor(this.holder.clientHeight);
    if (width <= 0 || height <= 0) return;
    const changedSize = this.width !== width || this.height !== height;
    this.width = width;
    this.height = height;
    this.camera.aspect = width/height;
    this.camera.updateProjectionMatrix();
    if (changedSize && this.lastPreset) this.setCamera(this.lastPreset);
    this.requestDraw();
  }

  requestDraw() {
    if (!this.canDraw() || !this.hasData || this.frame !== null) return;
    this.frame = requestAnimationFrame(() => { this.frame = null; this.draw(); });
  }

  draw(full = false) {
    if (!this.canDraw() || !this.hasData || !this.width || !this.height) return;
    try {
      const plane = this.settings.selection === 'detail' && !this.settings.cutaway;
      const quality = QUALITY[plane ? 'high' : this.settings.quality];
      const moving = (this.interacting || this.sweeping) && !plane && !full;
      const scale = Math.min(globalThis.devicePixelRatio || 1,quality.ratio,2);
      const previewScale = Math.min(1,scale*.68,Math.sqrt(210000/(this.width*this.height)));
      const ratio = moving ? previewScale : scale;
      if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
      const size = this.renderer.getSize(new THREE.Vector2());
      if (size.x !== this.width || size.y !== this.height) this.renderer.setSize(this.width,this.height,false);
      this.uniforms.stepSize.value = moving ? 3 : quality.step;
      this.uniforms.maxSteps.value = moving ? Math.min(quality.steps,144) : quality.steps;
      this.camera.updateMatrixWorld();
      this.uniforms.inverseProjection.value.copy(this.camera.projectionMatrixInverse);
      this.uniforms.cameraWorld.value.copy(this.camera.matrixWorld);
      if (!this.sweeping) this.onCamera?.(this.camera.matrixWorld.elements,this.lastPreset);
      this.renderer.render(this.scene,this.camera);
      if (this.renderer.getContext().isContextLost()) throw new Error('The graphics context was lost while rendering the MRI.');
    } catch (error) { this.fail(error); }
  }

  snapshot() {
    // Render at full detail even when a drag is using preview resolution.
    this.draw(true);
    if (!this.canDraw() || !this.hasData) throw new Error('The volume is unavailable.');
    const image=document.createElement('canvas');
    image.width=this.canvas.width;image.height=this.canvas.height;
    const ctx=image.getContext('2d');
    ctx.fillStyle='#030914';ctx.fillRect(0,0,image.width,image.height);
    ctx.drawImage(this.canvas,0,0);
    return image;
  }

  fail(error) {
    if (this.disposed) return;
    this.failed = true;
    const callback = this.onError;
    this.dispose();
    if (callback) callback(error instanceof Error ? error : new Error(String(error)));
    else console.error('MRI volume renderer:',error);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.restoreTimer);
    this.frame = this.restoreTimer = null;
    this.events.abort();
    this.observer?.disconnect();
    this.controls?.dispose();
    this.volumeTexture?.dispose();
    this.maskTexture?.dispose();
    this.volumeTexture = this.maskTexture = null;
    this.previous = this.source = this.frames = null;
    if (this.uniforms) {
      this.uniforms.volume.value = null;
      this.uniforms.brainMask.value = null;
    }
    this.material?.dispose();
    this.geometry?.dispose();
    this.scene?.clear();
    if (this.renderer) {
      const lost = this.renderer.getContext().isContextLost();
      this.renderer.dispose();
      if (!lost) this.renderer.forceContextLoss();
    }
    this.canvas?.remove();
    this.hasData = false;
  }
}
