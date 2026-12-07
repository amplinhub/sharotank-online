const TAU=Math.PI*2;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapA = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
export const BASE_DRIVE={spd:1,acc:1,turn:1};
export const BASE_ENGINE={speed:12.5,accel:16};
export const CANNON={speed:48,g:9,spread:0.002};
export const CANNON_DAMAGE=45;
export const BASE_RELOAD=1.25;
export function applyGravity(p,gravity,dt){ p.vy-=gravity*dt; }
export function segSphere(ox,oy,oz,ux,uy,uz,len,cx,cy,cz,r){
  const lx=cx-ox,ly=cy-oy,lz=cz-oz,center=lx*ux+ly*uy+lz*uz;
  const offset=lx*lx+ly*ly+lz*lz-center*center;
  if(offset>r*r)return -1;
  const entry=center-Math.sqrt(r*r-offset);
  return entry>=0&&entry<=len?entry:center>=0&&center<=len?center:-1;
}
export function solvePitch(gx_,gy,gz,tx,ty,tz,w){ const d=Math.hypot(tx-gx_,tz-gz), h=ty-gy; if(!w.g) return Math.atan2(h,d); const v2=w.speed*w.speed, disc=v2*v2-w.g*(w.g*d*d+2*h*v2); if(disc<0) return 0.6; return Math.atan((v2-Math.sqrt(disc))/(w.g*d)); }
export function driveTank(TK,inp,dt,CHc,engineSpeed,engineAccel,shield=false,speedFactor=1,contacts=null){
  if(shield){ const k=Math.exp(-dt*14); TK.vx*=k; TK.vz*=k; } /* v30.12: shield up = handbrake on, the cannon's recoil barely moves the Krepost */
  const fx=Math.sin(TK.h), fz=Math.cos(TK.h); let vF=TK.vx*fx+TK.vz*fz, vL=TK.vx*fz-TK.vz*fx; let th=inp.throttle, joyYaw=null;
  if(inp.joy){ const tgt=Math.atan2(inp.joy.x,inp.joy.y), dF=wrapA(tgt-TK.h), dB=wrapA(tgt-TK.h-Math.PI);
    let rev=TK.joyRev; const hy=0.35+Math.min(0.5,Math.abs(vF)*0.06);
    if(rev){ if(Math.abs(dF)<Math.abs(dB)-hy) rev=false; } else if(Math.abs(dB)<Math.abs(dF)-hy) rev=true; TK.joyRev=rev;
    const d=rev?dB:dF, al=Math.cos(d); joyYaw=clamp(d*3.4,-2.3,2.3);
    th=(rev?-1:1)*inp.joy.m*(al>0.8?1:al>0.3?(al-0.3)/0.5:0); }
  TK.load=Math.abs(th);
  const wet=TK.wet, vmax=engineSpeed*CHc.spd*(wet?0.42:1)*speedFactor, BRK=CHc.truck?15:28, A=engineAccel*CHc.acc*(wet?0.6:1);
  let acc=0; if(th>0) acc=vF<-0.3?BRK:(vF<vmax*Math.max(th,0.3)?A*(1-vF/(vmax*1.16)):0); else if(th<0) acc=vF>0.3?-BRK:(vF>-8.5*Math.max(-th,0.3)*(wet?0.5:1)?-12:0);
  vF+=acc*dt; const dec=(1.6+0.035*vF*vF+(inp.hb?16:0)+(wet?3+0.3*vF*vF:0))*dt*(CHc.truck?0.55:1); vF=Math.abs(vF)<=dec?0:vF-Math.sign(vF)*dec;
  vL*=Math.exp(-(inp.hb?1.4:8.5)*dt);
  const maxS=lerp(0.62,0.27,clamp(Math.abs(vF)/12,0,1)); let yaw;
  if(joyYaw!==null){ TK.jyaw+=(joyYaw-TK.jyaw)*Math.min(1,dt*7); yaw=TK.jyaw*(CHc.truck?clamp(Math.abs(vF)/3.5,0.12,1):1); TK.steer+=(clamp(yaw*0.3*(vF<-0.3?-1:1),-0.55,0.55)-TK.steer)*Math.min(1,dt*8); }
  else { TK.jyaw*=Math.exp(-dt*10); TK.steer+=(inp.steer*maxS-TK.steer)*Math.min(1,dt*8); yaw=vF*Math.tan(TK.steer)/(CHc.truck?2.4:1.75)*(inp.hb?1.4:1)+TK.jyaw+(CHc.abil==='stealth'?inp.steer*1.9*(1-clamp(Math.abs(vF)/5,0,1)):0); }
  if(TK.air) yaw*=0.4;
  yaw*=CHc.turn; { const h0=TK.h, h1=h0+yaw*dt; if(Math.abs(yaw)>1e-4&&contacts&&contacts(h1)>contacts(h0)){ yaw*=-0.05; TK.jyaw*=0.5; } TK.h+=yaw*dt; }
  const nfx=Math.sin(TK.h), nfz=Math.cos(TK.h); TK.vx=nfx*vF+nfz*vL; TK.vz=nfz*vF-nfx*vL;
  return {vF,vL,nfx,nfz,acc,yaw};
}

export function turretYaw(current,target,rate,dt){
  return current+clamp(wrapA(target-current),-rate*dt,rate*dt);
}
export function gunPitch(current,target,minimum,dt){
  return current+(clamp(target,minimum,.5)-current)*Math.min(1,dt*10);
}
export function spreadDirection(dir,spread,random=Math.random){
  dir.x+=(random()-.5)*spread*2;
  dir.y+=(random()-.5)*spread*2;
  dir.z+=(random()-.5)*spread*2;
  const length=Math.hypot(dir.x,dir.y,dir.z);
  dir.x/=length; dir.y/=length; dir.z/=length;
}
