// Estimate soft shadows on the mesh itself. From evenly distributed directions
// around the head, compare each vertex to the nearest surface on a coarse
// depth map. A small bias keeps a triangle from casting a shadow on itself.
// Only vertex colors change. Positions and triangle indices stay untouched.
function lightingColors({pts, tris}, pink, normals) {
  const count = pts.length / 3;
  const exposed = new Float32Array(count);
  const total = new Float32Array(count);
  const cells = new Uint32Array(count);
  const depth = new Float32Array(count);
  const resolution = 128;
  const buffer = new Float32Array(resolution*resolution);
  const origin = [0,0,0];
  for (let i=0; i<pts.length; i++) origin[i%3] += pts[i]/count;
  let radius = 0;
  for (let i=0; i<pts.length; i+=3) {
    radius = Math.max(radius, Math.hypot(pts[i]-origin[0],pts[i+1]-origin[1],pts[i+2]-origin[2]));
  }
  const scale = (resolution/2-2)/Math.max(1,radius);
  const directions = 48;
  for (let k=0; k<directions; k++) {
    const z = (2*k+1)/directions-1, r = Math.sqrt(1-z*z);
    const angle = k*Math.PI*(3-Math.sqrt(5));
    const c = Math.cos(angle), s = Math.sin(angle);
    buffer.fill(-Infinity);
    for (let i=0; i<count; i++) {
      const x = pts[i*3]-origin[0], y = pts[i*3+1]-origin[1], h = pts[i*3+2]-origin[2];
      const u = Math.floor(resolution/2 + scale*(c*y-s*x));
      const v = Math.floor(resolution/2 + scale*(r*h-z*(c*x+s*y)));
      const at = cells[i] = v*resolution+u;
      const d = depth[i] = r*(c*x+s*y)+z*h;
      buffer[at] = Math.max(buffer[at],d);
      buffer[at+1] = Math.max(buffer[at+1],d);
      buffer[at+resolution] = Math.max(buffer[at+resolution],d);
      buffer[at+resolution+1] = Math.max(buffer[at+resolution+1],d);
    }
    for (let i=0; i<count; i++) {
      const cosine = r*(c*normals[i*3]+s*normals[i*3+1])+z*normals[i*3+2];
      if (cosine<=0) continue;
      const at = cells[i];
      const front = Math.min(buffer[at],buffer[at+1],buffer[at+resolution],buffer[at+resolution+1]);
      exposed[i] += cosine * Math.max(0,Math.min(1,2-(front-depth[i])*cosine));
      total[i] += cosine;
    }
  }
  // Average with immediate neighbors to reduce sampling noise.
  const sums = new Float32Array(count), degree = new Uint32Array(count);
  for (let i=0; i<count; i++) exposed[i] /= total[i] || 1;
  for (let i=0; i<tris.length; i+=3) {
    const a=tris[i], b=tris[i+1], c=tris[i+2];
    sums[a]+=exposed[b]; sums[b]+=exposed[c]; sums[c]+=exposed[a];
    degree[a]++; degree[b]++; degree[c]++;
  }
  // The original Phong shader ignores vertex alpha. Use this channel for
  // lighting, so switching back to Phong still shows the exact original RGB.
  const rgba = new Uint8Array(count*4);
  for (let i=0; i<count; i++) {
    rgba.set(pink,4*i);
    rgba[4*i+3] = Math.round(255*(.38*exposed[i]+.62*sums[i]/(degree[i] || 1)));
  }
  return rgba;
}

const soft = `#version 300 es
precision highp float;
uniform float opacity;
in vec4 vClr;
in vec3 vN;
out vec4 color;
void main() {
  vec3 n = normalize(vN);
  vec3 view = vec3(0.,0.,-1.);
  vec3 light = normalize(vec3(-.43,.84,-.46));
  float key = clamp((dot(n,light)+.36)/1.36,0.,1.);
  float fill = max(0.,dot(n,normalize(vec3(.80,-.15,-.55))));
  float rim = max(0.,dot(n,normalize(vec3(.78,.56,.24))));
  float sheen = pow(max(0.,dot(n,normalize(light+view))),18.);
  float open = vClr.a;
  vec3 diffuse = vec3(.395,.374,.39) + .59*key + .13*fill;
  vec3 lightColor = vClr.rgb * diffuse * mix(vec3(.48,.35,.39),vec3(1.),open);
  lightColor += (.13*sheen + .14*rim*rim) * open * vec3(1.,.96,.95);
  color = vec4(lightColor,opacity);
}`;

export function surfaceLighting(nv, button, generateNormals) {
  const pink = [207,150,147,255];
  let shader;
  function apply() {
    if (!nv.meshes.length) return;
    const enabled = button.getAttribute('aria-pressed') === 'true';
    nv.setMeshShader(nv.meshes[0].id, enabled ? shader : 'Phong');
  }
  button.onclick = () => {
    button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed') !== 'true'));
    apply();
  };
  return mesh => {
    try {
      shader ??= nv.setCustomMeshShader(soft, 'Soft pink');
      nv.setMeshProperty(mesh.id, 'rgba255', lightingColors(mesh, pink, generateNormals(mesh.pts, mesh.tris)));
      button.hidden = false;
      apply();
    } catch (error) {
      console.warn('Using standard surface lighting.', error);
      button.hidden = true;
      nv.setMeshProperty(mesh.id,'rgba255',pink);
      nv.setMeshShader(mesh.id,'Phong');
    }
  };
}
