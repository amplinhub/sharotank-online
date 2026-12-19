import {BASE_DRIVE,BASE_ENGINE,clamp,driveTank,gunPitch,solvePitch,turretYaw} from './drive.js';
import {BATTLE_WEAPONS,DUEL_GUN,COLLISION_DAMAGE,softArenaGround} from './battle-rules.js';

// Browser maps only expose contact queries. Damage and destruction stay on the server.
const engineUpgrade={speed:13.8,accel:18};
const wheels=[[1.08,.88],[-1.08,.88],[1.08,-.88],[-1.08,-.88]];
export function moveBattleTank(arena,p,now,dt){
  const map=arena.map;
  const power=p.boost?1.35:1;
  const engine=p.upgrade==='engine'?engineUpgrade:BASE_ENGINE;
  const {nfx,nfz,yaw}=driveTank(p,{throttle:p.move,steer:p.turn,hb:p.hb,joy:p.joy},dt,BASE_DRIVE,engine.speed*power,engine.accel*power,
    false,map.district==='junk'&&softArenaGround('junk',p.x,p.z)?.86:1,h=>map.contacts(p.x,p.z,h)||(arena.duel&&!arena.clearOfTanks(p,p.x,p.z,h)));
  let x=clamp(p.x+p.vx*dt,1.6,map.size-1.6),z=clamp(p.z+p.vz*dt,1.6,map.size-1.6);
  const speed=Math.hypot(p.vx,p.vz);
  if(map.ram&&speed>2.5&&(!p.crash||now-p.crash.time>300)&&map.contacts(x,z,p.h)){
    const [i,j,k,m]=map.scratch;
    p.crash={time:now,x:(i+.5)*map.step,y:(j+.5)*map.step,z:(k+.5)*map.step,m,speed};
  }
  if(map.ram&&speed>2.5&&map.contacts(x,z,p.h)&&arena.clearOfTanks(p,x,z)){
    const {count,hardSum}=map.ram(x,z,p.h,speed*.6);
    if(count){
      const slow=Math.pow(.5,dt*count*.8);
      p.vx*=slow;p.vz*=slow;arena.damage?.(p,hardSum*.005*COLLISION_DAMAGE,now);
    }
  }
  if(!p.hp) return;
  if(map.contacts(x,z,p.h)){
    let nx=0,nz=0;
    for(let i=0;i<map.scratch.length;i+=6){nx-=map.scratch[i+4];nz-=map.scratch[i+5];}
    const norm=Math.hypot(nx,nz)||1; nx/=norm;nz/=norm;
    const normal=p.vx*nx+p.vz*nz;
    if(normal<0){
      p.vx-=normal*nx*1.12;p.vz-=normal*nz*1.12;
      const impact=-normal;
      if(impact>2.5){
        p.bodyPitchV-=impact*.09*(nx*nfx+nz*nfz);
        p.rollV-=impact*.07*(nx*nfz-nz*nfx);
        if(impact>4) arena.damage?.(p,(impact-4)*.8*COLLISION_DAMAGE,now);
      }
    }
    x=clamp(p.x+p.vx*dt,1.6,map.size-1.6);z=clamp(p.z+p.vz*dt,1.6,map.size-1.6);
  }
  if(!p.hp)return;
  if(arena.passable(x,z,p.h)&&arena.clearOfTanks(p,x,z)){p.x=x;p.z=z;}
  else if(arena.passable(x,p.z,p.h)&&arena.clearOfTanks(p,x,p.z)){p.x=x;p.vz*=-.12;}
  else if(arena.passable(p.x,z,p.h)&&arena.clearOfTanks(p,p.x,z)){p.z=z;p.vx*=-.12;}
  else {p.vx*=-.12;p.vz*=-.12;}
  map.ramPanes?.(p.x,p.z);
  p.speed=p.vx*nfx+p.vz*nfz;
  updateSuspension(arena,p,dt,yaw);
}
function updateSuspension(arena,p,dt,yaw){
  const cos=Math.cos(p.h),sin=Math.sin(p.h);
  const [a,b,c,d]=wheels.map(([x,z])=>arena.map.height(p.x+x*cos+z*sin,p.z-x*sin+z*cos));
  const y=(a+b+c+d)/4,terrainPitch=Math.atan2((c+d-a-b)/2,1.76),terrainRoll=Math.atan2((a+c-b-d)/2,2.16);
  const pitch=p.bodyPitch,roll=p.roll;
  const acceleration=(p.speed-p.previousSpeed)/Math.max(.001,dt);
  p.previousSpeed=p.speed;p.acceleration+=(acceleration-p.acceleration)*Math.min(1,dt*10);
  p.bodyPitchV+=((terrainPitch+clamp(-p.acceleration*.0058,-.17,.17)-pitch)*70-p.bodyPitchV*8.5)*dt;
  p.rollV+=((terrainRoll+clamp(p.speed*yaw*.0048,-.15,.15)-roll)*80-p.rollV*9)*dt;
  p.bodyPitch+=p.bodyPitchV*dt;p.roll+=p.rollV*dt;
  p.yV+=p.y>y+.004?-22*dt:((y-p.y)*260-p.yV*13)*dt;
  p.y+=p.yV*dt;
  if(p.y<y-.12){p.y=y-.12;p.yV=Math.max(-1,p.yV*.3);}
  p.air=p.y>y+.05;
  p.wet=y<-.28&&arena.map.meta.water.some(([x0,z0,x1,z1])=>p.x>=x0&&p.x<=x1&&p.z>=z0&&p.z<=z1);
}
export function aimBattleTank(arena,p,dt){
  const fast=p.speed>9.8||p.speed< -7.6;
  p.fastTime=fast&&!p.aiming?p.fastTime+dt:0;
  p.viewAim=clamp((p.viewAim||0)+(p.aiming?1:-1)*dt*6,0,1);
  if(p.fastTime>=.25-1e-9)p.following=true;
  const yaw=p.following?(Math.hypot(p.vx,p.vz)>.4?Math.atan2(p.vx,p.vz):p.yaw):p.aimYaw;
  const range=p.following?24:p.range;
  const weapon=arena.duel?DUEL_GUN:BATTLE_WEAPONS[p.weapon],pivot=p.y+(p.weapon===2?2.4:arena.pivot);
  const x=p.x+Math.sin(yaw)*range,z=p.z+Math.cos(yaw)*range;
  const y=p.following?p.y+1.25:p.aimHeight??arena.map.height(x,z);
  p.aimKick*=Math.exp(-dt*6);p.pitchKick*=Math.exp(-dt*6);
  p.yaw=turretYaw(p.yaw,yaw+p.aimKick,p.weapon===0?3.4:2.4,dt);
  p.pitch=gunPitch(p.pitch,solvePitch(0,pivot,0,0,y,Math.max(.01,range),weapon)+p.pitchKick,-.32,dt);
  return weapon;
}
