// MAGNETIC   •   One continuous motion through the bore into the atlas.
// Compose on a square negative. The two delivery formats share a protected
// center and can be resized in the player without changing the final pose.
import { AbsoluteFill, Audio, Composition, Img, registerRoot, staticFile, useCurrentFrame } from 'raea';

const S=1680, C=S/2, PI=Math.PI;
const plate={position:'absolute' as const,left:0,top:0,width:S,height:S};
const image=(dir:string,id:string,f:number)=>staticFile(`${dir}/${id}-${String(f).padStart(3,"0")}.png`);
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const smooth=(x:number)=>clamp(x)**2*(3-2*clamp(x));
const step=(a:number,b:number,f:number)=>smooth((f-a)/(b-a));
const noise=(n:number)=>{const r=Math.sin(n*52.778+372.654)*13761.73;return r-Math.floor(r)};
const point=(a:number,r:number)=>(C+Math.cos(a)*r).toFixed(2)+' '+(C+Math.sin(a)*r).toFixed(2);
const line=(a:number,r:number,l:number)=>`M${point(a,r)} L${point(a,r+l)} `;
const arc=(a:number,r:number,l:number)=>`M${point(a,r)} A${r} ${r} 0 0 1 ${point(a+l,r)} `;

// A small continuation of the two physical arcs inside the scanner. A short
// light streak is timed to each series of coils in the soundtrack.
function Aperture({f}:{f:number}){
  const beat=[64.95,71.37,77.97,83.94,89.37,94.35,102.78,114.5,123.7]
    .reduce((a,b)=>a+Math.exp(-Math.abs(f-b)*.53),0);
  const light=step(50,62,f)*(1-step(104,133,f));
  const release=step(60,73,f);
  const aperture=step(46,68,f);
  const radius=128+aperture**2*290+step(71,87,f)*48-step(88,110,f)*48;
  const shift=.114+step(56,98,f)*1.2+.002*f;
  let majors='',minors='',leading='',outbound='',trail='',star='';
  for(let i=0;i<144;i++){
    const a=i*PI/72+shift;
    if(i%6)minors+=line(a,radius-6,i%3?4:11);
    else majors+=line(a,radius-13,22);
    if(i%36===0)leading+=line(a,radius+17,12+beat*28);
  }
  for(let i=0;i<300;i++){
    const a=noise(i+147)*PI*2+shift*.034;
    const t=(noise(i)+.0083*f+release*.22+step(81,112,f)*.26)%1;
    const distance=radius*(.56+t**2*1.98);
    if(i%7===0){
      outbound+=line(a,distance,1+release*(1-release)*280*t**4+beat*27*t**4);
    }else if(i%3===0){
      star+=line(a,distance,1.5+release*(1-release)*16*t**4);
    }else{
      trail+=line(a,distance,1.4+release*(1-release)*38*t**4);
    }
  }
  const angle=shift+PI*.5;
  const pick=step(49,62,f)*(1-step(71,89,f));
  const len=(.02+step(50,63,f)*.42)*(1-step(72,89,f)*.87)*PI;
  return <svg width={S} height={S} style={plate}>
    <g opacity={light}>
      <path d={trail} stroke="#90e1ff" strokeOpacity=".48" strokeWidth="1.5" fill="none"/>
      <path d={star} stroke="#ffbece" strokeOpacity=".64" strokeWidth="2.4" fill="none"/>
      <path d={outbound} stroke="#c3edff" strokeOpacity=".65" strokeWidth="2" fill="none"/>
      <circle cx={C} cy={C} r={radius+15} stroke="#b3dbff" strokeOpacity=".21" strokeWidth="1.3" fill="none"/>
      <path d={majors} stroke="#8dbbf2" strokeOpacity=".5" strokeWidth="2" fill="none"/>
      <path d={minors} stroke="#aacdf6" strokeOpacity=".5" strokeWidth="1.5" fill="none"/>
      <path d={leading} stroke="#defaff" strokeOpacity=".78" strokeWidth="3" fill="none"/>
    </g>
    <g opacity={pick}>
      <path d={arc(angle+.13,radius+15,len)} stroke="#ff88ae" strokeWidth="4.2" fill="none"/>
      <path d={arc(angle+PI+.13,radius+15,len)} stroke="#68e4ff" strokeWidth="4.2" fill="none"/>
    </g>
  </svg>;
}
function Film(){
  const f=useCurrentFrame();
  const lift=step(59,66,f);
  const swell=step(52,65,f)*(1-step(65,76,f));
  const middle=step(60,78,f)*(1-step(106,135,f));
  const pulse=Math.exp(-Math.abs(f-103)*.18);
  const fade=step(91,125,f);
  const light=step(35,44,f)*(1-step(49,60,f))*.13;
  return <AbsoluteFill style={{background:'#06101f'}}>
    <div style={{...plate,background:'radial-gradient(ellipse 50% 44% at 50% 50%, #1b385c 0%, #0e1e34 49%, #071120 90%, #071121 100%)'}}/>
    {f<66 && <Img src={image('scanner','dolly',f)} style={{...plate,opacity:1-lift}}/>}
    <div style={{...plate,background:'radial-gradient(ellipse 67% 63% at 50% 50%, rgba(8,16,34,0) 30%,rgba(5,14,38,.42) 100%)',opacity:1-fade}}/>
    {(swell>0 || middle>0 || light>0) && <div style={{...plate,
      background:'radial-gradient(ellipse 38% 38% at 50% 50%, #81dbff 0%, #377fd1 40%, rgba(5,50,114,0) 95%)',
      opacity:swell*.42+middle*.15+pulse*.22+light}}/>}
    {f>=49 && f<134 && <Aperture f={f}/>}
    {f>=47 && <Img src={image('echo','echo',Math.min(f,133))} style={plate}/>}
    <Audio src={staticFile('magnetic.wav')}/>
  </AbsoluteFill>;
}
registerRoot(()=><Composition id="Magnetic" component={Film} width={S} height={S} fps={30} durationInFrames={156}/>);
