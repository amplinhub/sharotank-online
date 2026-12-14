import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {carveHit,carveRam,castGrid,findDetached,voxelContacts} from '../src/lib/voxel-hit.js';
import {blastsPane,hitsPane} from '../src/lib/battle-rules.js';

const maps=new Map();
function loadDistrict(id){
  if(!maps.has(id)){
    const metadata=JSON.parse(readFileSync(new URL('./maps/'+id+'.json',import.meta.url)));
    const [nx,ny,nz]=metadata.size, count=nx*ny*nz, side=nx*metadata.step*2;
    const data=gunzipSync(readFileSync(new URL('./maps/'+id+'.gz',import.meta.url)));
    if(data.length!==count+side**2*4) throw Error('Invalid arena map: '+id);
    const terrain=new Float32Array(side**2);
    for(let i=0;i<terrain.length;i++) terrain[i]=data.readFloatLE(count+i*4);
    maps.set(id,{metadata,original:data.subarray(0,count),terrain,side});
  }
  return maps.get(id);
}

export class BattleMap {
  removed=[];
  debris=new Set();
  markRemoval(index){
    this.removed.push(index);
    const x=Math.floor(index%this.nx*this.step),z=Math.floor(Math.floor(index/this.nx)%this.nz*this.step);
    this.debris.add(x+z*this.size);
  }
  rammed=new Set();
  chipped=new Set();
  falls=new Map();
  panes=new Set();
  scratch=[];
  trace={};
  constructor(id){
    const {metadata,original,terrain,side}=loadDistrict(id);
    this.district=id;this.meta=metadata;this.foot=metadata.foot;
    [this.nx,this.ny,this.nz]=metadata.size;
    this.step=metadata.step;
    this.size=this.nx*this.step;
    this.cells=Uint8Array.from(original);
    this.terrain=terrain;
    this.terrainSide=side;
  }
  index=(x,y,z)=>x+this.nx*(z+this.nz*y);
  get=(x,y,z)=>x>=0&&y>=0&&z>=0&&x<this.nx&&y<this.ny&&z<this.nz?this.cells[this.index(x,y,z)]:0;
  hardness=m=>this.meta.hardness[m];
  // Foliage/glass, wood, masonry and structural metal retain their original ram resistance.
  blastResistance=m=>{
    const hard=this.hardness(m);
    return hard*(hard<1?1.06:hard<2?1.14:hard<4?1.22:1.3);
  };
  height(x,z){
    const n=this.terrainSide, f=this.terrain, fx=Math.max(0,Math.min(n-1.0001,x*2-.5)),fz=Math.max(0,Math.min(n-1.0001,z*2-.5));
    const i=Math.floor(fx), j=Math.floor(fz), rx=fx-i, rz=fz-j, k=j*n+i;
    return (f[k]*(1-rx)+f[k+1]*rx)*(1-rz)+(f[k+n]*(1-rx)+f[k+n+1]*rx)*rz;
  }
  solid(x,y,z){return this.get(Math.floor(x/this.step),Math.floor(y/this.step),Math.floor(z/this.step));}
  ray(x,y,z,tx,ty,tz){
    const dx=tx-x,dy=ty-y,dz=tz-z,len=Math.hypot(dx,dy,dz);
    if(!len)return null;
    const ux=dx/len,uy=dy/len,uz=dz/len;
    if(!castGrid(this.get,this.step,this.ny,x,y,z,ux,uy,uz,len,this.trace))return null;
    return this.trace.t;
  }
  sight(x,y,z,tx,ty,tz){return this.ray(x,y,z,tx,ty,tz)===null;}
  top(x,z){
    const vx=Math.floor(x/this.step),vz=Math.floor(z/this.step);
    for(let y=this.ny-1;y>=0;y--)if(this.get(vx,y,vz))return (y+1)*this.step;
    return this.height(x,z);
  }
  contacts(x,z,h){
    return voxelContacts(x,z,this.scratch,h,this.foot,this.step,this.get);
  }
  clear(x,z,h){return x>=1.6&&x<=this.size-1.6&&z>=1.6&&z<=this.size-1.6&&!this.contacts(x,z,h);}
  ramPanes(x,z){
    this.meta.panes.forEach((p,index)=>{if(hitsPane(p,x,z))this.panes.add(index);});
  }
  detach(rem){
    findDetached(this.cells,this.nx,this.ny,this.nz,rem,14000,group=>{
      const start=this.removed.length;
      for(const index of group){this.cells[index]=0;this.markRemoval(index);}
      this.falls.set(start,group.length);
    });
  }
  ram(x,z,h,power){
    this.contacts(x,z,h);
    let count=0, hardSum=0;
    const rem=[];
    const remove=(vx,vy,vz)=>{
      const index=this.index(vx,vy,vz);
      this.cells[index]=0;
      this.markRemoval(index);this.rammed.add(index);
    };
    for(let k=0;k<this.scratch.length;k+=6){
      const cx=this.scratch[k],cy=this.scratch[k+1],cz=this.scratch[k+2];
      if(this.hardness(this.scratch[k+3])>power) continue;
      count++;
      const chunk=carveRam(this.get,remove,this.hardness,this.step,cx,cy,cz,power);
      hardSum+=chunk.hardSum;
      rem.push(...chunk.removed);
    }
    if(rem.length) this.detach(rem);
    return {count,hardSum};
  }
  impact(x,y,z,radius){
    this.meta.panes.forEach((p,index)=>{if(blastsPane(p,x,y,z,radius))this.panes.add(index);});
    const hit={hit:1,x:Math.floor(x/this.step),y:Math.floor(y/this.step),z:Math.floor(z/this.step)};
    const rem=carveHit(this.cells,this.nx,this.ny,this.nz,this.step,x,y,z,radius,hit,this.blastResistance,
      (cx,cy,cz)=>{
        const index=this.index(cx,cy,cz);
        this.markRemoval(index);
        if(radius<.6)this.chipped.add(index);
      });
    if(rem.length) this.detach(rem);
  }
}
