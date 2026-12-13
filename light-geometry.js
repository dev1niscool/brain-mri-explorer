// A standing lithophane. Coordinates are millimeters with Z up.
// The geometry is the source of truth for both the STL and the lit preview.
export const plate={
  cols:251,rows:267,pitch:.4,width:100,height:106.4,tab:6.4,
  min:.8,max:3.2,slot:3.72,seating:4
};
export const lightSpecs={
  t2:{title:'T2',first:7,last:25,start:16,low:38,high:172},
  t1:{title:'T1',first:7,last:25,start:16,low:22,high:111},
  flair:{title:'FLAIR',first:7,last:25,start:16,low:79,high:213},
  merge:{title:'MERGE',first:7,last:25,start:16,low:81,high:221},
  sag:{title:'T1 profile',first:3,last:23,start:12,low:42,high:202},
  cor:{title:'FLAIR coronal',first:4,last:28,start:15,low:86,high:213}
};

export function lightState(hash){
  const [page,query]=hash.replace(/^#/,'').split('?');
  const params=new URLSearchParams(query);
  if(page!=='print'||params.get('model')!=='light')return null;
  const name=params.get('scan');
  const key=Object.hasOwn(lightSpecs,name)?name:'t2';
  const spec=lightSpecs[key];
  const n=params.get('slice');
  return {key,slice:/^\d{1,3}$/.test(n)?Math.min(spec.last,Math.max(spec.first,+n)):spec.start};
}
export function lightLink({key,slice}){
  return '#print?model=light&scan='+key+'&slice='+slice;
}

const {cols,rows,pitch,max,min,width,tab}=plate;
const attenuation=1.08;
const black=Math.exp(-attenuation*(max-min));
const unit=x=>Math.max(0,Math.min(1,x));
// Deliberately illustrative. Actual translucency depends on plastic,
// wall count, nozzle, layer height and the light behind the relief.
export function transmission(mm){
  return unit((Math.exp(-attenuation*(mm-min))-black)/(1-black));
}

export function lightImage(frame,key){
  const spec=lightSpecs[key];
  if(!spec||frame.length!==512*512*2)throw new Error('Missing light print data');
  const {low,high}=spec;
  const data=new Float32Array(cols*rows);
  // Fixed windows in the masked display images. Only sample foreground.
  const lut=new Float32Array(256);
  for(let i=0;i<lut.length;i++)lut[i]=Math.pow(unit((i-low)/(high-low)),.82);
  const read=i=>frame[i+1]?lut[frame[i]]:0;
  function sample(x,y){
    const i=Math.floor(x),j=Math.floor(y),k=2*(512*j+i),u=x-i,v=y-j;
    return (1-v)*((1-u)*read(k)+u*read(k+2))+v*((1-u)*read(k+1024)+u*read(k+1026));
  }
  const origin=key==='sag'?[252,249]:key==='cor'?[253,270]:[256,231];
  let changed=0;
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const n=j*cols+i,x=i*pitch-width/2,z=j*pitch-tab-width/2;
    const border=width/2-Math.max(Math.abs(x),Math.abs(z));
    let t=max;
    if(border>4.75){
      // Axial display has anatomical right on the viewer's left. Sagittal
      // display has anterior to the left and superior at the top. Keep
      // all sections in one plane at the same scale as the user scrubs.
      const u=origin[0]-x/.244, v=origin[1]+z/.244;
      const a=(sample(u-.43,v-.43)+sample(u+.43,v-.43)+
        sample(u-.43,v+.43)+sample(u+.43,v+.43))*.25;
      t=min-Math.log(black+(1-black)*a)/attenuation;
      if(a>.08)changed++;
    }else{
      // A fine luminous rule outside the entire image. The bottom stays
      // full thickness throughout the part that slides into the base.
      t-=.51*unit(1-Math.abs(border-2.8)/.8);
    }
    data[n]=t;
  }
  if(changed<300)throw new Error('Not enough image signal for this print');
  // Limit outward growth on the relief side to 0.36 mm per 0.4 mm rise.
  // The flat back face allows an upright build on the long bottom edge.
  for(let i=cols;i<data.length;i++)data[i]=Math.min(data[i],data[i-cols]+.36);
  return data;
}

export function plateMesh(data){
  if(data.length!==rows*cols)throw new Error('Incomplete relief');
  const loop=[];
  for(let i=0;i<cols-1;i++)loop.push(i);
  for(let j=0;j<rows-1;j++)loop.push(j*cols+cols-1);
  for(let i=cols-1;i>0;i--)loop.push((rows-1)*cols+i);
  for(let j=rows-1;j>0;j--)loop.push(j*cols);
  const back=rows*cols,center=back+loop.length;
  const vertices=new Float32Array((center+1)*3);
  const indices=new Uint32Array(3*(2*(cols-1)*(rows-1)+loop.length*3));
  let p=0;
  function tri(i,j,k){indices[p++]=i;indices[p++]=j;indices[p++]=k}
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const k=j*cols+i;
    vertices[3*k]=i*pitch-width/2;
    vertices[3*k+1]=max/2-data[k];
    vertices[3*k+2]=j*pitch;
    if(i+1<cols&&j+1<rows){
      // Alternate the diagonal on a regular grid to limit directional bias.
      if((i+j)%2){
        tri(k,k+1,k+cols);tri(k+cols,k+1,k+cols+1);
      }else{
        tri(k,k+1,k+cols+1);tri(k,k+cols+1,k+cols);
      }
    }
  }
  vertices.set([0,max/2,plate.height/2],3*center);
  for(let i=0;i<loop.length;i++){
    const j=(i+1)%loop.length,a=loop[i],b=loop[j];
    vertices[3*(back+i)]=vertices[3*a];
    vertices[3*(back+i)+1]=max/2;
    vertices[3*(back+i)+2]=vertices[3*a+2];
    tri(b,a,back+i);tri(b,back+i,back+j);
    tri(back+j,back+i,center);
  }
  return {vertices,indices};
}

// A rounded, flared foot with a 6 mm deep slot. The small taper and
// chamfer guide the panel into a 3.72 mm gap at the floor of the slot.
export function footMesh(){
  const half=[[plate.slot/2,plate.seating],[1.92,9.36],[2.56,10],[4.62,10],
    [5.2,9.91],[5.73,9.65],[6.2,9.22],[6.72,8.53],[7.36,7.75],
    [8.21,7.01],[9.28,6.29],[10.7,5.6],[12.16,5.01],[13.68,4.53],
    [15,4.18],[16,3.9],[17,3.64],[18,3.32],[18.55,2.93],
    [18.86,2.51],[18.97,2.11],[19,1.8]];
  const profile=[...half.map(([y,z])=>[-y,z]).reverse(),...half];
  const v=[],f=[];
  for(const [y,z] of profile){
    const d=Math.max(0,Math.abs(y)-11);
    const h=38+Math.sqrt(64-d*d);
    const top=h-.165*z;
    const k=v.length/3;
    v.push(-h,y,0,h,y,0,top,y,z,-top,y,z);
    if(!k){f.push(0,1,2,0,2,3);continue}
    for(let i=0;i<4;i++){
      const a=k+i,b=k+(i+1)%4;
      f.push(a-4,a,b,a-4,b,b-4);
    }
  }
  const k=v.length/3-4;
  f.push(k,k+2,k+1,k,k+3,k+2);
  return {vertices:new Float32Array(v),indices:new Uint32Array(f)};
}
