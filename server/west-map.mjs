import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {carveHit,voxelContacts} from '../src/lib/voxel-hit.js';

export const westMetadata=JSON.parse(readFileSync(new URL('./west-map.json',import.meta.url)));
const {size:[nx,ny,nz],step,foot,hardness}=westMetadata;
const original=gunzipSync(readFileSync(new URL('./west.vox.gz',import.meta.url)));
if(original.length!==nx*ny*nz) throw Error('Invalid west voxel grid');

export class WestMap {
  cells=Uint8Array.from(original);
  removed=[];
  scratch=[];
  get=(x,y,z)=>x>=0&&y>=0&&z>=0&&x<nx&&y<ny&&z<nz?this.cells[x+nx*(z+nz*y)]:0;
  solid(x,y,z){return this.get(Math.floor(x/step),Math.floor(y/step),Math.floor(z/step));}
  contacts(x,z,h){return voxelContacts(x,z,this.scratch,h,foot,step,this.get);}
  clear(x,z,h){return x>=1.6&&x<=nx*step-1.6&&z>=1.6&&z<=nz*step-1.6&&!this.contacts(x,z,h);}
  impact(x,y,z){
    const hit={hit:1,x:Math.floor(x/step),y:Math.floor(y/step),z:Math.floor(z/step)};
    carveHit(this.cells,nx,ny,nz,step,x,y,z,1.7,hit,m=>hardness[m],
      (cx,cy,cz)=>this.removed.push(cx+nx*(cz+nz*cy)));
  }
}
