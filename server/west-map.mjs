import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {carveHit,carveRam,voxelContacts} from '../src/lib/voxel-hit.js';

export const westMetadata=JSON.parse(readFileSync(new URL('./west-map.json',import.meta.url)));
const {size:[nx,ny,nz],step,foot,hardness}=westMetadata;
const original=gunzipSync(readFileSync(new URL('./west.vox.gz',import.meta.url)));
if(original.length!==nx*ny*nz) throw Error('Invalid west voxel grid');

export class WestMap {
  cells=Uint8Array.from(original);
  removed=[];
  rammed=new Set();
  scratch=[];
  get=(x,y,z)=>x>=0&&y>=0&&z>=0&&x<nx&&y<ny&&z<nz?this.cells[x+nx*(z+nz*y)]:0;
  solid(x,y,z){return this.get(Math.floor(x/step),Math.floor(y/step),Math.floor(z/step));}
  contacts(x,z,h){return voxelContacts(x,z,this.scratch,h,foot,step,this.get);}
  clear(x,z,h){return x>=1.6&&x<=nx*step-1.6&&z>=1.6&&z<=nz*step-1.6&&!this.contacts(x,z,h);}
  ram(x,z,h,power){
    this.contacts(x,z,h);
    let count=0, hardSum=0;
    const remove=(vx,vy,vz)=>{
      const index=vx+nx*(vz+nz*vy);
      this.cells[index]=0;
      this.removed.push(index); this.rammed.add(index);
    };
    for(let k=0;k<this.scratch.length;k+=6){
      const cx=this.scratch[k],cy=this.scratch[k+1],cz=this.scratch[k+2];
      if(hardness[this.scratch[k+3]]>power) continue;
      count++;
      hardSum+=carveRam(this.get,remove,m=>hardness[m],step,cx,cy,cz,power).hardSum;
    }
    return {count,hardSum};
  }
  impact(x,y,z){
    const hit={hit:1,x:Math.floor(x/step),y:Math.floor(y/step),z:Math.floor(z/step)};
    carveHit(this.cells,nx,ny,nz,step,x,y,z,1.7,hit,m=>hardness[m],
      (cx,cy,cz)=>this.removed.push(cx+nx*(cz+nz*cy)));
  }
}
