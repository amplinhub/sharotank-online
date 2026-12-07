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

const FD=[1,0,0,-1,0,0,0,1,0,0,-1,0,0,0,1,0,0,-1];
export function findDetached(grid,NX,NY,NZ,rem,CAP,detach){
  const sup=new Set(), seen=new Set();
  const get=(x,y,z)=>x>=0&&y>=0&&z>=0&&x<NX&&y<NY&&z<NZ?grid[x+NX*(z+NZ*y)]:0;
  for(let r=0;r<rem.length;r+=4){ const x=rem[r],y=rem[r+1],z=rem[r+2];
    for(let f=0;f<6;f++){ const sx=x+FD[f*3], sy=y+FD[f*3+1], sz=z+FD[f*3+2]; if(!get(sx,sy,sz)) continue; const k0=sx+NX*(sz+NZ*sy); if(sup.has(k0)||seen.has(k0)) continue;
      const comp=[k0], loc=new Set(comp); let grounded=false, qi=0;
      while(qi<comp.length){ const ck=comp[qi++], cx=ck%NX, t=(ck-cx)/NX, cz=t%NZ, cy=(t-cz)/NZ; if(cy===0){grounded=true;break;}
        for(let g=0;g<6;g++){ const ax=cx+FD[g*3], ay=cy+FD[g*3+1], az=cz+FD[g*3+2]; if(ax<0||ay<0||az<0||ax>=NX||ay>=NY||az>=NZ) continue;
          const ak=ax+NX*(az+NZ*ay); if(!grid[ak]||loc.has(ak)) continue; if(sup.has(ak)){grounded=true;break;} loc.add(ak); comp.push(ak); }
        if(grounded) break; if(comp.length>CAP){grounded=true;break;} }
      if(grounded){ for(const kk of comp) sup.add(kk); } else { for(const kk of comp) seen.add(kk); detach(comp); } } } }

export function castGrid(get,VS,NY,ox,oy,oz,dx,dy,dz,maxT,out){
  let x=Math.floor(ox/VS), y=Math.floor(oy/VS), z=Math.floor(oz/VS); const sx=dx>0?1:-1, sy=dy>0?1:-1, sz=dz>0?1:-1;
  const tdx=dx!==0?Math.abs(VS/dx):Infinity, tdy=dy!==0?Math.abs(VS/dy):Infinity, tdz=dz!==0?Math.abs(VS/dz):Infinity;
  let tnx=dx!==0?((dx>0?(x+1)*VS-ox:ox-x*VS)/Math.abs(dx)):Infinity, tny=dy!==0?((dy>0?(y+1)*VS-oy:oy-y*VS)/Math.abs(dy)):Infinity, tnz=dz!==0?((dz>0?(z+1)*VS-oz:oz-z*VS)/Math.abs(dz)):Infinity;
  if(get(x,y,z)){ out.hit=1;out.t=0;out.x=x;out.y=y;out.z=z;out.nx=-dx;out.ny=-dy;out.nz=-dz; return true; }
  let t=0, face=-1, guard=0;
  while(guard++<4000){ if(tnx<tny&&tnx<tnz){ x+=sx; t=tnx; tnx+=tdx; face=0; } else if(tny<tnz){ y+=sy; t=tny; tny+=tdy; face=1; } else { z+=sz; t=tnz; tnz+=tdz; face=2; }
    if(t>maxT) break; if(y>=NY&&dy>=0) break;
    if(y>=0&&get(x,y,z)){ out.hit=1;out.t=t;out.x=x;out.y=y;out.z=z; out.nx=face===0?-sx:0; out.ny=face===1?-sy:0; out.nz=face===2?-sz:0; return true; } }
  return false;
}
