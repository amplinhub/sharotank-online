/* ================= RAYCAST ================= */
const RH={hit:0,t:0,x:0,y:0,z:0,nx:0,ny:0,nz:0};
function raycast(ox,oy,oz,dx,dy,dz,maxT){ const tG=dy<-1e-6?-oy/dy:Infinity; const tMax=Math.min(maxT,tG);
  if(castGrid(get,VS,NY,ox,oy,oz,dx,dy,dz,tMax,RH))return true;
  if(tG<=maxT){ RH.hit=2; RH.t=tG; RH.nx=0;RH.ny=1;RH.nz=0; RH.x=Math.floor((ox+dx*tG)/VS); RH.y=-1; RH.z=Math.floor((oz+dz*tG)/VS); return true; }
  RH.hit=0; return false; }

