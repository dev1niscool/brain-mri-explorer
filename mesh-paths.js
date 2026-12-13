// Shortest routes on the actual triangle edges of a model, in millimeters.
// Distances depend on the tessellation and on which vertices are sampled.
export const point=({vertices:p},id)=>[p[id*3],p[id*3+1],p[id*3+2]];

function length(p,a,b){
  a*=3;b*=3;
  return Math.hypot(p[a]-p[b],p[a+1]-p[b+1],p[a+2]-p[b+2]);
}

// An orthographic ray in the same camera as the renderer. Keep the frontmost
// intersected triangle, then snap to the closest of its three vertices in 3D.
const projected=new WeakMap();
export function vertexAt(mesh,cam,x,y){
  const {vertices:p,indices:f}=mesh;
  if(!Number.isFinite(x+y)||x<0||y<0||x>=cam.width||y>=cam.height)return null;
  const {u,v,w,center:c}=cam;
  const s=(x-cam.width*.5)/cam.size,t=(cam.height*.5-y)/cam.size;
  if(!projected.has(mesh))projected.set(mesh,new Float32Array(p.length));
  const pt=projected.get(mesh);
  for(let i=0;i<p.length;i+=3){
    const a=p[i]-c[0],b=p[i+1]-c[1],d=p[i+2]-c[2];
    pt[i]=a*u[0]+b*u[1]+d*u[2]-s;
    pt[i+1]=a*v[0]+b*v[1]+d*v[2]-t;
    pt[i+2]=a*w[0]+b*w[1]+d*w[2];
  }
  let depth=-Infinity,hit=null;
  for(let i=0;i<f.length;i+=3){
    const a=f[i]*3,b=f[i+1]*3,d=f[i+2]*3;
    const ax=pt[a],bx=pt[b],dx=pt[d];
    if((ax<0&&bx<0&&dx<0)||(ax>0&&bx>0&&dx>0))continue;
    const ay=pt[a+1],by=pt[b+1],dy=pt[d+1];
    if((ay<0&&by<0&&dy<0)||(ay>0&&by>0&&dy>0))continue;
    const s0=bx*dy-by*dx,s1=dx*ay-dy*ax,s2=ax*by-ay*bx;
    const area=s0+s1+s2;
    if(area<=1e-9||Math.min(s0,s1,s2)<-1e-6)continue;
    const z=(s0*pt[a+2]+s1*pt[b+2]+s2*pt[d+2])/area;
    if(z<=depth)continue;
    depth=z;
    let best=Infinity;
    for(let j=i;j<i+3;j++){
      const k=f[j]*3;
      const distance=pt[k]**2+pt[k+1]**2+(pt[k+2]-z)**2;
      if(distance<best){best=distance;hit=f[j]}
    }
  }
  return hit;
}

// Compact adjacency. Include both directions even for open boundaries.
// Traversing a shared edge twice cannot shorten a path.
export class Paths {
  constructor(mesh){
    const {vertices,indices}=mesh;
    const n=vertices.length/3;
    this.mesh=mesh;this.count=n;
    const offsets=this.offsets=new Uint32Array(n+1);
    const adj=this.adj=new Uint32Array(indices.length*2);
    const costs=this.costs=new Float32Array(adj.length);
    for(let i=0;i<indices.length;i++)offsets[indices[i]+1]+=2;
    for(let i=1;i<=n;i++)offsets[i]+=offsets[i-1];
    const cursor=offsets.slice();
    for(let i=0;i<indices.length;i++){
      const a=indices[i],b=indices[i%3===2?i-2:i+1];
      const ai=cursor[a]++,bi=cursor[b]++;
      adj[ai]=b;adj[bi]=a;
      costs[ai]=costs[bi]=length(vertices,a,b);
    }
    this.heap=new Uint32Array(n);
    this.where=new Int32Array(n);
    this.parent=new Int32Array(n);
    this.distances=new Float64Array(n);
  }

  // Dijkstra with decrease-key. Keep one entry per vertex in the heap.
  walk(start){
    const {heap,where,parent,distances:d,offsets,adj,costs}=this;
    where.fill(-1);
    parent.fill(-1);
    d.fill(Infinity);
    let size=1;
    heap[0]=start;where[start]=0;d[start]=0;
    while(size){
      const a=heap[0],last=heap[--size];
      where[a]=-2;
      if(size){
        let i=0;
        while(i*2+1<size){
          let j=i*2+1;
          if(j+1<size&&d[heap[j+1]]<d[heap[j]])j++;
          if(d[heap[j]]>=d[last])break;
          where[heap[j]]=i;heap[i]=heap[j];i=j;
        }
        heap[i]=last;where[last]=i;
      }
      for(let k=offsets[a],stop=offsets[a+1];k<stop;k++){
        const b=adj[k],cost=d[a]+costs[k];
        if(cost>=d[b]||where[b]===-2)continue;
        d[b]=cost;parent[b]=a;
        let i=where[b];
        if(i<0)i=size++;
        while(i>0){
          const j=(i-1)>>1;
          if(d[heap[j]]<=cost)break;
          where[heap[j]]=i;heap[i]=heap[j];i=j;
        }
        heap[i]=b;where[b]=i;
      }
    }
    this.origin=start;
    // The renderer keeps a reference until the field changes.
    this.grid=new Float32Array(d);
    let maximum=0;
    for(let i=0;i<d.length;i++)if(Number.isFinite(d[i]))maximum=Math.max(maximum,d[i]);
    this.maximum=maximum;
  }

  route(a,b){
    for(const id of [a,b]){
      if(!Number.isInteger(id)||id<0||id>=this.count)throw new RangeError('Invalid vertex');
    }
    if(a!==this.origin)this.walk(a);
    const distance=this.distances[b];
    if(!Number.isFinite(distance))throw new RangeError('No path between the points');
    const route=[];
    for(let j=b;j>=0;j=this.parent[j])route.push(j);
    return {a,b,route:route.reverse(),grid:this.grid,maximum:this.maximum,
      distance,direct:length(this.mesh.vertices,a,b)};
  }
}
