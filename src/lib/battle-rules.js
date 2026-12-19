import {clamp,wrapA,CANNON,CANNON_DAMAGE,BASE_RELOAD} from './drive.js';

export const BATTLE_MAPS = ['cem','junk','auto'];
export const BATTLE_MAP_NAMES = {cem:'Кладбище',junk:'Свалка',auto:'Парковка'};
export const BATTLE_MODES = ['ffa','duel'];
export const BATTLE_PROTOCOL = 5;
export const ROOM_LIMIT = 8;
export const DUEL_GUN = {...CANNON,name:'Рельсотрон',id:'cn',capacity:30,speed:240,g:0,radius:1.35,reload:1.65,life:1.6};
export const IGLA_HEIGHT=1.78;
export function duelDamage(heading,dx,dz){
  return dx*Math.sin(heading)+dz*Math.cos(heading)>=Math.hypot(dx,dz)*Math.SQRT1_2?100:50;
}
export function paneDistance(p,x,y,z,dx,dy,dz){
  if(!p.v)return Infinity;
  const alongX=p.hd<p.hw, delta=alongX?dz:dx;
  if(!delta)return Infinity;
  const t=(alongX?p.z-z:p.x-x)/delta;
  if(t<0||t>1||Math.abs(y+dy*t-p.y)>2.025)return Infinity;
  return Math.abs(alongX?x+dx*t-p.x:z+dz*t-p.z)<(alongX?p.hw:p.hd)-.18?t:Infinity;
}
export const BATTLE_STEP = .25;
export const VIEW_HALF_ANGLE = 50*Math.PI/180;
export const VIEW_NEAR = 12;
export const VIEW_RANGE = 88;
export const RESPAWN_DELAY = 2000;
export const WRECK_SOLID = 5000;
export const WRECK_SINK = 900;
export const SPAWN_SEPARATION = 20;
export const COLLISION_DAMAGE = .4;
export const BASE_MINIGUN = {name:'Миниган',code:'GAU-6M',speed:95,g:0,spread:.011,rate:16,radius:.33,power:.55,spin:true,heat:.03};
export const BATTLE_WEAPONS = [
  {...BASE_MINIGUN,id:'mg',damage:4,capacity:600,life:1.2},
  {...CANNON,id:'cn',name:'Пушка',damage:CANNON_DAMAGE,capacity:30,radius:1.7,reload:BASE_RELOAD,life:3.5},
  {id:'rk',name:'Ракеты',speed:16,g:0,damage:30,capacity:24,radius:1.15,reload:3.4,count:4,life:4},
];
// Forward trapezoid starts at the two lateral ends of the near circle.
export function sightRange(p,angle){
  const delta=Math.abs(wrapA(angle-p.yaw));
  if(delta>=Math.PI/2)return VIEW_NEAR;
  const half=VIEW_HALF_ANGLE+(1-(p.viewAim??0))*Math.PI/12;
  if(delta<=half)return VIEW_RANGE;
  return Math.min(VIEW_RANGE,VIEW_NEAR*Math.cos(half)/Math.sin(delta-half));
}
export function withinView(yaw,dx,dz,viewAim=0) {
  const range=Math.hypot(dx,dz);
  return range<=sightRange({yaw,viewAim},Math.atan2(dx,dz));
}
export function battleVisible(p,x,z,depth){
  const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz);
  return d<.05 || d<=sightRange(p,Math.atan2(dx,dz))&&depth(p,Math.atan2(dx,dz),d)>=d-.08;
}
export function viewBehindBodies(p,angle,depth,height,bodies,except){
  const dx=Math.sin(angle),dz=Math.cos(angle);
  for(const body of bodies){
    if(body.id===p.id||body.id===except||!Number.isFinite(body.x))continue;
    const ox=body.x-p.x,oz=body.z-p.z,oy=body.y+(Number.isFinite(body.death)?1.15:1.25)-height;
    const center=ox*dx+oz*dz;
    if(center<=0||ox*ox+oz*oz<.01)continue;
    const offset=ox*ox+oz*oz+oy*oy-center*center;
    if(offset>=1.45**2)continue;
    depth=Math.min(depth,Math.max(0,center-Math.sqrt(1.45**2-offset)));
  }
  return depth;
}
export function shotSpread(p,weapon){
  const base=[.014,.004,.018][weapon];
  const tilt=Math.hypot(p.roll,p.bodyPitch*.45);
  return base+Math.min(.24,tilt*(p.upgrade==='stab' ? .36 : .72))+(1-p.stability)*.055;
}
export function spreadShot(yaw,pitch,angle,random=Math.random){
  const a=Math.acos(1-random()*(1-Math.cos(angle))), spin=random()*2*Math.PI;
  const forward=Math.cos(a), side=Math.sin(a)*Math.cos(spin), up=Math.sin(a)*Math.sin(spin);
  const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
  return {x:(forward*cp-up*sp)*sy+side*cy,y:forward*sp+up*cp,z:(forward*cp-up*sp)*cy-side*sy};
}
export function hitsPane(pane,x,z){
  return pane.v&&Math.abs(x-pane.x)<pane.hw+1.45&&Math.abs(z-pane.z)<pane.hd+1.45;
}
export function blastsPane(pane,x,y,z,radius){
  return Math.hypot(pane.x-x,pane.z-z)<radius+1.6&&y>pane.y-4.2;
}
const TAU=Math.PI*2;

export function steerRocket(p,dt,lock,random=Math.random){
  if(lock&&!lock.dead){ p.tx=lock.x; p.ty=(lock.y||0)+(lock.hy||0.2); p.tz=lock.z; }
  if(p.loft){
    const dx=p.loft.x-p.x,dz=p.loft.z-p.z;
    if(Math.hypot(dx,dz)<3||dx*p.vx+dz*p.vz<0) p.loft=null;
  }
  p.sp=Math.min(p.loft?34:44,p.sp+70*dt);
  const goal=p.loft||{x:p.tx,y:p.ty,z:p.tz};
  let dx=goal.x-p.x,dy=goal.y-p.y,dz=goal.z-p.z;
  if(!p.loft&&lock&&!lock.dead){
    const lead=Math.hypot(dx,dz)/Math.max(12,p.sp);
    dx+=(lock.vx||0)*lead*.9;
    dz+=(lock.vz||0)*lead*.9;
  }
  if(p.ph==null) p.ph=random()*TAU;
  p.age=(p.age||0)+dt;
  const distance=Math.hypot(dx,dy,dz)||1;
  const wave=Math.sin(p.age*7+p.ph)*Math.min(1.1,distance*.1)*Math.min(1,p.age*3)*(p.loft?.4:1);
  const px=-dz/distance,pz=dx/distance;
  dx+=px*wave*distance*.28;
  dz+=pz*wave*distance*.28;
  dy+=Math.cos(p.age*8+p.ph)*Math.min(.5,distance*.04)*distance*.18;
  const desiredLength=Math.hypot(dx,dy,dz)||1,currentLength=Math.hypot(p.vx,p.vy,p.vz)||1;
  let ux=p.vx/currentLength,uy=p.vy/currentLength,uz=p.vz/currentLength;
  const turnRate=p.loft?2.2:p.lofted||p.life<3.6?7:1.5;
  const turn=Math.min(1,dt*turnRate);
  ux+=(dx/desiredLength-ux)*turn;
  uy+=(dy/desiredLength-uy)*turn;
  uz+=(dz/desiredLength-uz)*turn;
  const length=Math.hypot(ux,uy,uz)||1;
  p.vx=ux/length*p.sp; p.vy=uy/length*p.sp; p.vz=uz/length*p.sp;
}

export function rocketLoft(x0,y0,z0,tx,ty,tz,losClear,colTop){
  if(losClear(x0,y0,z0,tx,ty+.4,tz)) return null;
  const dx=tx-x0,dz=tz-z0,distance=Math.hypot(dx,dz);
  if(distance<4) return null;
  const hx=dx/distance,hz=dz/distance;
  let height=0;
  for(let s=1;s<distance-1;s+=.8) height=Math.max(height,colTop(x0+hx*s,z0+hz*s));
  const ang=clamp(Math.atan2(height+2.5-y0,distance*.4),.38,Math.PI/4);
  const apex=Math.max(height+3.5,y0+distance*.5*Math.tan(ang)*.75);
  return {ang,hx,hz,wp:{x:x0+hx*distance*.5,y:apex,z:z0+hz*distance*.5}};
}

// Arena paint is mirrored across the centre line. Exclude paving and concrete pads.
export function softArenaGround(matchDistrict,x,z){
  if(matchDistrict==='cem'){
    z=Math.min(z,160-z);
    if(z>=75||((x-80)/15)**2+((z-80)/13)**2<=1)return false;
    if(z>=33&&z<=40&&x>=30&&x<=130||z>=60&&Math.abs(x-80)<4)return false;
    if(z>=13&&z<=60&&[50,80,110].some(c=>Math.abs(x-c)<2.5))return false;
    return (x-80)**2+(z-24)**2>34&&!(Math.abs(z-70)<2.2&&Math.abs(Math.abs(x-80)-40)<2.2);
  }
  if(matchDistrict==='junk'){
    x=Math.min(x,160-x);
    return !(x>=74&&z>=96||x>=58&&x<=66&&z>=14&&z<=126||
      Math.abs(x-16)<=5.5&&Math.abs(z-84)<=5.5||
      Math.abs(x-34)<2.3&&Math.abs(z-72)<2.3||Math.abs(x-30)<2.3&&Math.abs(z-146)<2.3);
  }
  return false;
}

export const RESERVE_MS=30000;
