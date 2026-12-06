export function carveHit(grid,NX,NY,NZ,VS,px,py,pz,radius,hit,hardness,markDirty,random=Math.random){
  const reach=radius*2.2, cr=Math.ceil(reach/VS)+1, ccx=Math.floor(px/VS), ccy=Math.floor(py/VS), ccz=Math.floor(pz/VS); const rem=[];
  for(let y=Math.max(0,ccy-cr);y<=Math.min(NY-1,ccy+cr);y++) for(let z=Math.max(0,ccz-cr);z<=Math.min(NZ-1,ccz+cr);z++) for(let x=Math.max(0,ccx-cr);x<=Math.min(NX-1,ccx+cr);x++){
    const i=x+NX*(z+NZ*y), m=grid[i]; if(!m) continue; const wx=(x+0.5)*VS-px, wy=(y+0.5)*VS-py, wz=(z+0.5)*VS-pz, d=Math.sqrt(wx*wx+wy*wy+wz*wz);
    const reff=radius*1.3/(0.6+0.35*hardness(m)); if(d<reff*(0.8+0.4*random())){ rem.push(x,y,z,m); grid[i]=0; markDirty(x,y,z); } }
  if(hit&&hit.hit===1&&hit.x>=0&&hit.x<NX&&hit.y>=0&&hit.y<NY&&hit.z>=0&&hit.z<NZ){ const index=hit.x+NX*(hit.z+NZ*hit.y), m=grid[index]; if(m&&random()<1.8/hardness(m)){ rem.push(hit.x,hit.y,hit.z,m); grid[index]=0; markDirty(hit.x,hit.y,hit.z); } }
  return rem;
}
const SH_Y=[0.35,1.0,1.7,2.4];
export function voxelContacts(px,pz,out,h,SAMP,VS,get){ out.length=0; const fx=Math.sin(h), fz=Math.cos(h); /* local x → world (fz,-fx), local z (forward) → (fx,fz) */
  for(const s of SAMP){ const sx=px+s[0]*fz+s[1]*fx, sz=pz-s[0]*fx+s[1]*fz;
    for(const hy of SH_Y){ const cx=Math.floor(sx/VS), cy=Math.floor(hy/VS), cz=Math.floor(sz/VS); const m=get(cx,cy,cz); if(m){ out.push(cx,cy,cz,m,s[2]*fz+s[3]*fx,-s[2]*fx+s[3]*fz); break; } } } return out.length/6; }

export function carveRam(get,remove,hardness,step,cx,cy,cz,power) {
  const radius=Math.max(1,Math.round(.55/step)), removed=[];
  let hardSum=0;
  for(let y=Math.max(0,cy-radius);y<=cy+radius;y++)
    for(let z=cz-radius;z<=cz+radius;z++)
      for(let x=cx-radius;x<=cx+radius;x++){
        const material=get(x,y,z);
        if(!material||(x-cx)**2+(y-cy)**2+(z-cz)**2>radius**2+1) continue;
        const hard=hardness(material);
        if(hard>power) continue;
        remove(x,y,z);
        removed.push(x,y,z,material);
        if(hard>2) hardSum+=hard*step**3*30;
      }
  return {removed,hardSum};
}
