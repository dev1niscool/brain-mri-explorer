import * as THREE from 'three';

const vertexShader = `
  attribute float ambient;
  #ifdef MOBILE_LID
    attribute vec2 closeDelta;
    attribute vec3 closedNormal;
  #endif
  uniform float blink;
  attribute vec4 muscle;
  varying vec3 p, n, v;
  #ifdef SECTION
    varying vec3 headVertex;
  #endif
  varying float ao;
  varying vec4 fibres;
  void main() {
    p = position;
    vec3 point = position;
    vec3 nLocal = normal;
    #ifdef MOBILE_LID
      point.yz += closeDelta * blink;
      nLocal = mix(nLocal,closedNormal,blink);
    #elif defined(LID)
      point.y -= blink*1.22;
    #endif
    #ifdef SECTION
      headVertex = (modelMatrix * vec4(point,1.)).xyz;
    #endif
    vec4 mv = modelViewMatrix * vec4(point,1.);
    v = -mv.xyz;
    n = normalMatrix * nLocal;
    ao = ambient;
    fibres = muscle;
    gl_Position = projectionMatrix * mv;
  }
`;
const fragmentShader = `
  uniform sampler2D grain;
  uniform vec4 port;
  uniform vec3 origin, accent;
  uniform float intensity, blink, selected;
  varying vec3 p,n,v;
  #ifdef SECTION
    varying vec3 headVertex;
    uniform vec4 planeEq;
  #endif
  varying float ao;
  varying vec4 fibres;
  float sat(float a) {return clamp(a,0.,1.);}
  float sq(float a) {return a*a;}
  float g(float d,float s) {return exp(-.5*sq(d/s));}
  float bell(vec2 d,vec2 s) {return exp(-.5*dot(d/s,d/s));}
  float ramp(float lo,float hi,float x) {
    float f=sat((x-lo)/(hi-lo));
    return f*f*(3.-2.*f);
  }
  float grainAt(vec2 x) {return texture2D(grain,x).r-.5;}
  float field(vec3 x) {
    vec2 a = x.xz + x.y*vec2(.59,.31);
    vec2 b = x.yz - x.x*vec2(.73,.43);
    vec2 c = x.xy + x.z*vec2(-.37,.97);
    return .75*(grainAt(a)+.74*grainAt(b*1.375+vec2(.42,.71))+.55*grainAt(c*2.58+vec2(.34,.31)));
  }

  vec3 N, V, K, H, R;
  float nv, rim, key, fill, bounce, shine, edge, side;
  void lights(vec3 facing) {
    N=normalize(facing);
    V=normalize(v);
    K=normalize(vec3(-.54,.69,.79));
    H=normalize(K+V);
    R=reflect(-V,N);
    nv=sat(dot(N,V));
    key=dot(N,K);
    fill=sat(dot(N,normalize(vec3(.68,.1,.65))));
    side=sat(dot(N,normalize(vec3(.62,.27,-.53))));
    edge=sat(dot(N,normalize(vec3(-.8,.26,-.38))));
    rim=pow(1.-nv,2.7);
    bounce=sat(dot(N,normalize(vec3(.13,-.84,.43))));
    shine=sat(dot(N,H));
  }
  vec3 portrait() {
    float x=p.x-2.57;
    float u=abs(x);
    float z=p.z;
    float face=ramp(58.,91.,p.y);
    float pores=field(p*.0175);
    float fleck=field(p*.005);
    float wide=field(p*.00065);
    float fine=field(p*.037);
    // Use two unrelated projections for the finer relief. This keeps a
    // tangent view of the cheek from turning a row of pores into a line.
    vec3 q=vec3(.721*p.x-.211*p.y+.660*p.z,.374*p.x+.920*p.y-.123*p.z,-.581*p.x+.335*p.y+.740*p.z);
    pores=.76*pores+.62*field(q*.0129);
    wide=wide*.63+field(q*.00078)*.73;
    fleck=.7*fleck+.69*field(q*.0045);
    float e=sign(x);
    vec2 E=vec2(u-34.2,z+24.51-.42*e);
    float cheeks=bell(vec2(u-42.,z+60.),vec2(27.,24.))*face;
    float lid=bell(E,vec2(17.,10.))*face;
    float browHeight=-1.19-.0079*sq(u-35.)-.0058*sq(max(u-41.,0.))+2.3*ramp(43.,59.,u)+.58*e;
    float browWidth=2.05+2.81*g(u-33.,17.5)+.53*g(u-16.,6.);
    float brow=face*ramp(7.5,17.,u)*ramp(64.,55.,u)*g(z-browHeight,browWidth);
    float nose=bell(vec2(u,z+59.),vec2(15.,13.))*face;
    float inside=face*ramp(19.,13.,u)*ramp(-55.,-64.,z)*ramp(-75.,-68.,z)*ramp(115.,106.,p.y);
    float ear=ramp(71.,83.,u)*ramp(23.,3.,p.y)*g(z+45.,26.);
    float upper=-83.63+1.93*g(u-7.88,4.5)-10.45*pow(sat(u/30.8),2.5)+.25*e;
    float lower=-109.11+14.2*pow(sat(u/29.6),2.81)+.37*e;
    float seam=-95.1+2.6*ramp(1.,13.,u)-2.1*ramp(14.,22.,u)+.48*e*ramp(0.,4.,u);
    float lip=face*ramp(30.1,26.93,u)*ramp(upper+1.65,upper-2.56,z)*ramp(lower-1.46,lower+2.01,z);
    float lowerLip=ramp(seam+.7,seam-1.53,z);
    float crease=face*ramp(30.,26.,u)*g(z-seam,1.27);
    float ridge = grainAt(vec2(.006*p.x+.00045*z*sign(x),.00085*z))*.74+pores*.35;
    float spec = .54+.73*nose+.22*cheeks+.48*lip;
    vec3 pigment=vec3(.629,.471,.381);
    pigment+=vec3(.026,-.004,.008)*(.71*cheeks+1.18*nose+.8*ear);
    pigment-=vec3(.003,.029,.018)*g(z+54.,17.)*g(u-32.,33.)*face;
    float flanks=g(u-56.,18.)*face;
    pigment-=vec3(.02,.021,.015)*flanks;
    pigment+=vec3(.03,.025,.014)*face*g(u,17.)*g(z+22.,22.);
    pigment+=vec3(.021,.017,.013)*face*g(z+72.,8.4)*g(u-5.5,2.4);
    pigment+=vec3(.026,.015,.008)*g(z-23.,49.);
    pigment-=vec3(.041,.042,.035)*g(z+121.,41.)*face;
    pigment-=vec3(.092,.107,.088)*lid;
    pigment+=vec3(.031,.029,.022)*wide;
    float bag=face*bell(vec2(u-36.,z+35.),vec2(13.,6.4));
    pigment-=bag*vec3(.052,.048,.039);
    float smileLine=face*g(z+78.,14.)*g(u-24.+.233*(z+66.),2.08);
    pigment*=1.-.074*smileLine;
    float freckles=ramp(.21,.51,field(p*.0062)*.8+.22*wide)*(.69*cheeks+.19*nose+.13);
    pigment-=vec3(.079,.074,.067)*freckles;
    pigment-=vec3(.065,.053,.05)*ramp(.41,.68,pores+.26*fleck)*(.65*nose+.55*cheeks+.2);
    pigment+=vec3(.075,.073,.07)*(pores*.55+.44*fleck+.29*fine);
    vec3 vermilion=mix(vec3(.429,.265,.242),vec3(.557,.337,.321),lowerLip);
    vermilion+=vec3(.06,.049,.045)*g(u,14.)+vec3(.07)*pores+vec3(.087)*ridge*g(z+101.,5.);
    vermilion-=vec3(.114,.1,.087)*(ramp(13.,30.,u)+g(z+110.,2.5)*.58);
    pigment=mix(pigment,vermilion,lip);
    pigment=mix(pigment,vec3(.175,.045,.034),crease*.56);
    pigment*=1.-.51*inside;
    float nostril=bell(vec2(u-12.6,z+63.9-.187*(u-12.6)),vec2(4.15,1.89));
    pigment*=1.-.74*nostril*ramp(102.,111.,p.y)*ramp(122.,112.,p.y);
    pigment*=1.-.11*face*g(z+61.,5.)*g(u-20.6,1.12);
    pigment*=1.-.085*face*g(z+62.,5.2)*g(u-7.,1.05);
    pigment=mix(pigment,vec3(.08,.05,.036),.985*brow);
    float orbital=ramp(17.6,10.,abs(E.x));
    float line=5.02-.017*sq(E.x)-1.03*ramp(-5.,-14.,E.x)+.049*E.x;
    pigment*=1.-.57*g(E.y-line,1.17)*orbital*face;
    pigment*=1.-.202*g(E.y+6.3-.021*sq(E.x),1.21)*orbital*face;
    float fold=E.y-(8.64-.017*E.x*E.x);
    pigment*=1.-.209*g(fold,.94)*orbital*face*(1.-.7*blink);
    pigment*=1.-.132*g(E.y+11.+.016*E.x*E.x,1.24)*orbital*face;
    float tearLine = E.y + 6.35 - .018*sq(E.x)-.053*E.x;
    float lowerRim = g(tearLine+.16,.98)*orbital*face*(1.-blink);
    pigment += vec3(.104,.034,.041)*lowerRim;
    pigment-=vec3(.008,.056,.046)*face*bell(E-vec2(-13.,-.96),vec2(3.75,2.24));
    float shade=clamp(.29+.73*ao,.28,1.);
    vec3 base=vec3(.452,.437,.437)+vec3(.57,.598,.58)*sat((key+.18)/1.18)
      + vec3(.090,.114,.146)*fill+vec3(.083,.053,.036)*bounce;
    vec3 result=pigment*base*mix(vec3(shade),vec3(pow(shade,.72),shade,shade),.73);
    float wet=(.077*pow(shine,14.)+.064*pow(shine,63.)+.045*pow(shine,147.));
    result+=vec3(1.,.94,.87)*spec*wet*(1.+.6*pores+.66*fine+.54*ridge*lip)*shade;
    result+=vec3(.21,.35,.534)*pow(side,2.)*(.47+.69*rim);
    result+=vec3(.09,.08,.071)*g(tearLine-.38,.24)*orbital*face*g(E.x-4.,7.)*(1.-blink);
    result+=vec3(.04,.033,.027)*lip*g(z+99.,1.6)*g(u-13.,5.3)*(.57+ridge);
    result*=1.-.19*face*g(u-29.4,2.7)*g(z+94.,1.95);
    result+=vec3(.266,.164,.108)*(pow(edge,2.)+.27*rim);
    result+=vec3(.056,.028,.019)*pow(1.-sat(nv),2.)*sat(key+.14);
    float contact=face*ramp(30.5,26.,u)*ramp(116.-.011*sq(u),109.-.01*sq(u),p.y)*g(z-seam,1.88);
    result=mix(result,vec3(.112,.057,.053),.72*contact);
    // The inside of the lip is in shadow, including the lower return of
    // the upper lip. Keep it matte even at grazing viewing angles.
    float recess=face*ramp(28.9,23.5,u)*ramp(111.-.009*sq(u),102.-.009*sq(u),p.y)*g(z-seam,3.3);
    float innerLip=ramp(-2.,7.,p.y)*ramp(103.,94.,p.y)*ramp(33.,27.,u)*ramp(14.,6.,abs(z+93.));
    result=mix(result,min(result,vec3(.125,.062,.055)),max(recess,innerLip));
    return result;
  }
  vec3 hair() {
    // Subpixel strands can extrapolate outside the shadow range at a pixel center.
    return vec3(.051,.042,.041)+vec3(.099,.076,.071)*sq(sat(ao))+.039*pow(shine,8.)+.029*rim;
  }
  vec3 ocular() {
    vec3 d=p-origin;
    float dist=length(d.xz);
    float radius=6.22;
    float r=dist/radius;
    float ang=atan(d.z,d.x);
    float theta=fract(ang/6.28318530718);
    float radial=grainAt(vec2(theta,r*.027))+.46*grainAt(vec2(theta*3.,r*.013));
    float iris=ramp(1.027,.968,r)*ramp(4.,7.,d.y);
    float pupil=ramp(.623,.562,r);
    float brown=.47+.51*radial+.25*g(r-.61,.12)-.34*g(r-.94,.062);
    vec3 ink=vec3(.061,.036,.034)+vec3(.184,.091,.058)*brown;
    ink=mix(ink,vec3(.032,.025,.029),pupil);
    vec3 white=vec3(.796,.781,.739);
    float lateral=sign(origin.x)*d.x;
    float corner=ramp(6.,16.,abs(lateral));
    float duct=ramp(-10.8,-14.75,lateral)*g(d.z+1.37,2.7);
    float vessels=ramp(7.,13.,dist)*pow(sat(.62+field(d*.014)),3.);
    white-=vec3(.013,.049,.04)*vessels;
    white=mix(white,vec3(.688,.355,.325),corner*.5+.65*duct);
    float shade=clamp(.508+.45*sat((key+.5)/1.5)+.07*fill,.4,1.);
    float aperture=1.;
    #ifdef LID
      float upper=4.4-.018*sq(d.x)-.79*ramp(4.,15.,-lateral)+.05*lateral-blink*(8.-.023*sq(d.x));
      float lower=-6.6+.018*sq(d.x)+.049*lateral+blink*2.;
      aperture=1.-.48*ramp(upper-5.8,upper-.13,d.z)-.31*corner;
      aperture*=1.-.24*ramp(lower+2.35,lower,d.z);
      aperture*=.995-.042*sat(-d.z/6.);
    #endif
    vec3 result=mix(white,ink,iris)*shade*aperture;
    float soft=bell(R.xy-vec2(-.18,.81),vec2(.49,.22))*.133;
    float catchlight=ramp(.253,.185,abs(R.y-.37))*ramp(.222,.141,abs(R.x+.36));
    float spot=bell(R.xy-vec2(.48,.43),vec2(.074,.074));
    float dotlight=bell(R.xy-vec2(-.252,.46),vec2(.047,.068));
    float glint=(.128*catchlight+.52*spot+.63*dotlight+soft)*ramp(.1,.55,R.z);
    #ifdef LID
      glint+=.18*g(d.z-lower-.42,.18)*g(lateral,10.4)+.019*g(d.z+.5,1.5);
      glint*=1.-.85*blink;
    #endif
    result+=vec3(.91,.944,1.)*(glint+.05*rim);
    return result;
  }
  vec3 tissue() {
    vec3 pigment=accent;
    float light=sat((key+.17)/1.17);
    float sheen=.101*pow(shine,18.);
    float matte=1.;
    #ifdef MUSCLE
      vec3 f=normalize(fibres.xyz*2.-1.);
      // Average two projections of the grain along each local fibre direction.
      // It stays fixed to the surface as the orbit camera moves.
      float marks=field(p*.0021);
      float threads=0.;
      for(int i=-4;i<=4;i++){
        vec3 q=(p+float(i)*.49*f)*.00645;
        threads+=grainAt(q.xz+q.y*vec2(.29,.53))+grainAt(q.yz-q.x*vec2(.71,.42));
      }
      float striae=threads*.23;
      pigment+=vec3(.117,.091,.079)*striae+vec3(.042,.031,.022)*marks;
      sheen*=1.+.78*striae;
      pigment=mix(pigment,vec3(.892,.746,.615),smoothstep(.08,.98,fibres.a)*.94);
      sheen*=1.24;
    #endif
    vec3 color=pigment*(vec3(.361,.37,.393)+vec3(.676,.652,.595)*light
        +vec3(.061,.087,.136)*fill+vec3(.05,.041,.032)*bounce);
    color+=vec3(.99,.92,.835)*sheen;
    color*=.305+.695*sat(ao);
    color+=vec3(.201,.312,.48)*side*side*(.58+.56*rim);
    color+=vec3(.287,.168,.098)*pow(edge,2.);
    return color;
  }
  void main() {
    #ifndef SECTION
      // Only shade the surface visible through this part of the aperture.
      if(port.w!=0.){
        vec2 off=gl_FragCoord.xy-port.xy;
        float distance2=dot(off,off);
        if((distance2-port.z*port.z)*port.w>0.)discard;
      }
    #endif
    #ifdef SECTION
      float sd = dot(vec4(headVertex,1.),planeEq);
      if (sd>0.) discard;
    #endif
    lights(n);
    vec3 c;
    #ifdef FACE
      c=portrait();
    #elif defined(HAIR)
      c=hair();
    #elif defined(EYE)
      c=ocular();
    #else
      c=tissue();
    #endif
    float grey=dot(c,vec3(.26,.57,.17));
    c=mix(grey*vec3(.33,.46,.62)+vec3(.034,.073,.12),c,intensity);
    c=mix(c,vec3(.22,.86,.81)*(.28+grey*.94)+vec3(.23,.07,.055)*pow(shine,12.)+vec3(.24,.16,.18)*rim,selected);
    #ifdef SECTION
      c=mix(c,vec3(.64,.94,1.),.55*(1.-smoothstep(.04,1.,-sd)));
    #endif
    #ifndef SECTION
      if(port.w>0.)c*=.72+.28*smoothstep(0.,port.z*.13,port.z-length(gl_FragCoord.xy-port.xy));
    #endif
    gl_FragColor=vec4(c,1.);
  }
`;

export function noiseMap() {
  const size=256, raw=new Uint8Array(size*size);
  let x=39521233;
  for(let i=0;i<raw.length;i++){
    x^=x<<13; x^=x>>>17; x^=x<<5;
    raw[i]=x&255;
  }
  const t=new THREE.DataTexture(raw,size,size,THREE.RedFormat);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.magFilter=THREE.LinearFilter;
  t.minFilter=THREE.LinearMipmapLinearFilter;
  t.generateMipmaps=true;
  t.needsUpdate=true;
  return t;
}

export const structureName = id=>id.replace(/^(left_|right_)/,'');
const tissues = {
  expression:0xc15747, chewing:0xb44436, core:0xa5453a, cartilage:0xb4d4d3,
  support:0xe6d2b8, orbit:0xd26954, dental:0xfff2d4, jaw:0xeadbc1,
  skull:0xe7d6bd, brain:0xe69492,
};
const details = {
  nuchal_ligament:0xb38467, epicranial_aponeurosis:0xdcc7ab, upper_spinal_cord:0xe8c98f, optic_nerve:0xffda98,
  lens:0x8eced2, orbicularis_oculi:0xd6755d, temporalis:0xc6533d, masseter:0xb94e39,
  orbicularis_oris:0xbb4535, frontalis:0xca6853, mentalis:0xdc7665, tongue:0xd47770,
};
export function displayAccent(m) {
  const code=details[structureName(m.id)]||tissues[m.type]||0xffeee0;
  return new THREE.Color(code).convertLinearToSRGB();
}

export function facePart(m,grain) {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(m.vertices,3));
  geo.setIndex(new THREE.BufferAttribute(m.indices,1));
  if (m.normal) geo.setAttribute('normal',new THREE.BufferAttribute(m.normal,3));
  else geo.computeVertexNormals();
  const data=m.fields||[], shade=data[0]||m.ao;
  const defines={};
  if (m.id==='surface') defines.FACE=1;
  else if (m.id==='brows_lashes') defines.HAIR=1;
  else if (m.id.endsWith('_iris')) { defines.EYE=1;defines.LID=1; }
  else if (m.id.endsWith('_globe')) defines.EYE=1;
  else if (data.length===5) {
    defines.MUSCLE=1;
    const fields=new Uint8Array(4*shade.length);
    for(let j=0;j<4;j++) for(let i=0;i<shade.length;i++) fields[4*i+j]=data[j+1][i];
    geo.setAttribute('muscle',new THREE.BufferAttribute(fields,4,true));
  }
  if (data.length===3 && (defines.FACE || defines.HAIR)) {
    defines.MOBILE_LID=1;
    const count=shade.length;
    const offsets=new Float32Array(2*count);
    const end=geo.attributes.position.clone();
    for(let i=0;i<count;i++){
      offsets[i*2]=(data[1][i]-128)/52;
      offsets[i*2+1]=(data[2][i]-128)/10;
      end.array[3*i+1]+=offsets[i*2];
      end.array[3*i+2]+=offsets[i*2+1];
    }
    const closed=new THREE.BufferGeometry();
    closed.setAttribute('position',end);
    closed.setIndex(geo.index);
    closed.computeVertexNormals();
    geo.setAttribute('closeDelta',new THREE.BufferAttribute(offsets,2));
    geo.setAttribute('closedNormal',closed.attributes.normal);
  }
  if (shade) geo.setAttribute('ambient',new THREE.BufferAttribute(shade,1,true));
  const uniforms={
    port:{value:new THREE.Vector4(0,0,0,0)},
    grain:{value:grain}, origin:{value:new THREE.Vector3(...(m.center||[0,0,0]))},
    accent:{value:displayAccent(m)}, intensity:{value:1}, blink:{value:0}, selected:{value:0}
  };
  const mat=new THREE.ShaderMaterial({uniforms,defines,vertexShader,fragmentShader,
    side:defines.HAIR||defines.EYE?THREE.DoubleSide:THREE.FrontSide,defaultAttributeValues:{
      muscle:[.5,.5,1.,0.],ambient:[1.]
    }});
  const mesh=new THREE.Mesh(geo,mat);
  mesh.name=m.id;
  mesh.userData={type:m.type||'skin',origin:m.center,axis:m.axis};
  return mesh;
}
