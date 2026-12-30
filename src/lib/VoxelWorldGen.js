import {hash3} from './util.js';

// Continuous at chunk boundaries. Split a winding seam into occasional forks.
export function crackDepth(x,z){
  const bend=x+.52*Math.sin(z*.8)+.19*Math.sin(2.5*z)+.21*z;
  const line=Math.abs(Math.sin(bend*.51));
  const fork=Math.abs(Math.sin((bend+.65*Math.sin(z*1.1))*.51));
  return .012*Math.max(0,1-line*8,Math.sin(z*.66)-fork*12);
}

// Visual samples live on the existing half-metre grid. Never write to HM.
export class VoxelWorldGen {
  constructor(){
    this.wood=new Set();
    this.tips=new Set();
  }
  reset(n,step){
    this.n=n;
    this.step=step;
    this.scars=new Map();
    this.dents=new Float32Array((n+1)**2);
    this.offsets=new Float32Array((n+1)**2).fill(NaN);
    this.weights=new Uint8Array((n+1)**2*4);
    this.wood.clear();
    this.tips.clear();
  }
  paint(roads,floors,district,beds=[]){
    const {n,step,weights}=this;
    this.offsets.fill(NaN);
    // green = soil, red = road, blue = paving, alpha = disturbed soil.
    for(let k=0;k<weights.length;k+=4){
      weights[k]=weights[k+2]=0;
      weights[k+1]=255;
    }
    const rect=(x,z,X,Z,ch)=>{
      for(let j=Math.max(0,Math.ceil(z/step));j<=Math.min(n,Z/step);j++)
        for(let i=Math.max(0,Math.ceil(x/step));i<=Math.min(n,X/step);i++){
          const k=(j*(n+1)+i)*4;
          weights[k]=weights[k+1]=weights[k+2]=0;
          weights[k+ch]=255;
        }
    };
    const size=n*step;
    if(district==='auto'){
      rect(0,0,size,size,0);
      for(const [x,z,X,Z] of beds){
        rect(x,z,X,Z,1);rect(x,size-Z,X,size-z,1);
      }
      rect(62,67,98,93,2);
    }else if(district==='cem'){
      rect(0,75,size,85,2);
      for(const z of [33,120])rect(30,z,130,z+7,2);
      for(const x of [50,80,110]){
        rect(x-2.5,13,x+2.5,60,2);rect(x-2.5,100,x+2.5,147,2);
      }
      rect(76,60,84,100,2);
    }else if(district==='junk'){
      for(const x of [58,94])rect(x,14,x+8,126,0);
      rect(74,96,86,160,0);
      for(const x of [16,144])rect(x-5.5,78.5,x+5.5,89.5,2);
    }else if(district==='camp'){
      rect(35,0,45,size,0);rect(0,35,size,45,0);
      rect(8,24,22,35,2);rect(54.6,54.6,69.4,69.4,2);
    }
    for(const margin of [2.5,0])for(const {a0,a1,b0,b1,v} of roads){
      const lo=b0-margin,hi=b1+margin,ch=margin?2:0;
      if(v)rect(lo,a0,hi,a1,ch);else rect(a0,lo,a1,hi,ch);
    }
    for(const [x,z,X,Z] of floors)rect(x,z,X,Z,2);
  }
  // Renewing a sample moves it to the end, keeping the next expiry first.
  expire(now,dirty){
    for(const [k,t] of this.scars){
      if(t>now)break;
      this.scars.delete(k);
      this.weights[k*4+3]=this.dents[k]=0;
      dirty(k%(this.n+1),Math.floor(k/(this.n+1)));
    }
  }
  scar(x,z,r,dent,now){
    const {step,n,weights,dents}=this;
    const a=Math.max(0,Math.floor((x-r)/step)),b=Math.max(0,Math.floor((z-r)/step));
    const end=Math.min(n,Math.ceil((x+r)/step)),last=Math.min(n,Math.ceil((z+r)/step));
    for(let j=b;j<=last;j++)for(let i=a;i<=end;i++){
      const t=Math.hypot(i*step-x,j*step-z)/r;
      if(t>=1)continue;
      const k=j*(n+1)+i;
      this.scars.delete(k);
      this.scars.set(k,now+30);
      weights[4*k+3]=Math.max(weights[4*k+3],255*(1-t*t));
      if(dent)dents[k]=Math.min(dents[k],-.024*(1-t*t));
    }
    return [a,b,end,last];
  }
  refreshScar(geometry){
    const {position,surfaceDetail}=geometry.attributes;
    const rgba=surfaceDetail.array;
    let changed=false;
    for(let i=0;i<position.count;i++){
      const x=Math.round(position.getX(i)/this.step),z=Math.round(position.getZ(i)/this.step);
      const a=this.weights[(z*(this.n+1)+x)*4+3];
      if(rgba[i*4+3]!==a){rgba[i*4+3]=a;changed=true;}
    }
    if(changed)surfaceDetail.needsUpdate=true;
  }
  // Per-tile normals are baked into the unlit vertex colours.
  displace(geometry){
    const {position,color}=geometry.attributes;
    const rgba=new Uint8Array(position.count*4);
    for(let i=0;i<position.count;i++){
      const x=Math.round(position.getX(i)/this.step),z=Math.round(position.getZ(i)/this.step);
      const k=z*(this.n+1)+x,y=position.getY(i);
      // Crater walls share lattice samples. Cache only the static relief.
      let base=this.offsets[k];
      if(Number.isNaN(base)){
        const asphalt=this.weights[k*4]/255;
        this.offsets[k]=(hash3(x,7,z)-.5)*(.032-.019*asphalt)-crackDepth(x*this.step,z*this.step);
        base=this.offsets[k];
      }
      const dy=base+this.dents[k];
      if(y>-.25)position.setY(i,y+Math.max(-.03,dy));
      for(let j=0;j<4;j++)rgba[i*4+j]=this.weights[k*4+j];
    }
    geometry.computeVertexNormals();
    const normal=geometry.attributes.normal;
    for(let i=0;i<color.count;i++){
      const s=color.getX(i)*(1+.21*normal.getY(i)*(normal.getZ(i)-normal.getX(i)));
      color.setXYZ(i,s,s,s);
    }
    return rgba;
  }
  // Branches replace the *render material* of existing crown cells only.
  // Grid occupancy, loot, hashes and the level generator's random stream stay intact.
  tree(x,z,base,radius,height,vs,emit=null){
    const seed=hash3(Math.round(x*8),9,Math.round(z*8))*6.283185;
    const key=(x,y,z)=>Math.floor(x/vs)+Math.floor(z/vs)*1024+Math.floor(y/vs)*1048576;
    const branch=(px,py,pz,angle,length,rise,depth)=>{
      const dx=Math.cos(angle)*length,dz=Math.sin(angle)*length;
      const steps=Math.ceil(Math.hypot(length,rise)*2/vs);
      for(let i=0;i<=steps;i++){
        const t=i/steps;
        const cell=key(px+t*dx,py+t*rise,pz+t*dz);
        if(emit){emit(cell,depth);continue;}
        if(depth)this.wood.add(cell);else this.tips.add(cell);
      }
      if(depth)for(const sign of [-1,1])
        branch(px+dx,py+rise,pz+dz,angle+sign*.68,length*.64,rise*.68,depth-1);
    };
    branch(x,0,z,seed,0,base,1);
    for(let i=0;i<6;i++)branch(x,base,z,seed+i*2.4,radius*.52,height*(.18+i*.052),3);
  }
  foliage(x,y,z){
    const k=x+z*1024+y*1048576;
    return this.wood.has(k)?1:this.tips.has(k)?2:0;
  }
}
