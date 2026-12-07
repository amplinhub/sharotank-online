import {randomUUID} from 'node:crypto';

import {BASE_DRIVE,BASE_ENGINE,applyGravity,clamp,driveTank,gunPitch,segSphere,solvePitch,spreadDirection,turretYaw,wrapA} from '../src/lib/drive.js';
import {BATTLE_MAPS,BATTLE_MODES,BATTLE_WEAPONS,LOCK_RANGE,aimHalfAngle,rocketLoft,steerRocket,withinView} from '../src/lib/battle-rules.js';
import {BattleMap} from './battle-map.mjs';

export const modes=BATTLE_MODES;
const ROUND_MS=300000, RESULT_MS=10000;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const wheels=[[1.08,.88],[-1.08,.88],[1.08,-.88],[-1.08,-.88]];
const spawnOffsets=[[0,0],[3,0],[-3,0],[0,3],[0,-3],[6,0],[-6,0],[0,6],[0,-6],[10,0],[-10,0],[0,10],[0,-10]];

export class Arena {
  players=new Map();
  districtIndex=0;
  constructor(mode,onResult=()=>{}){
    this.mode=mode; this.onResult=onResult; this.reset();
  }
  reset(){
    this.match=randomUUID();
    this.district=BATTLE_MAPS[this.districtIndex];
    this.map=new BattleMap(this.district);
    this.phase='waiting'; this.deadline=0; this.result=null; this.shots=[];
    this.scores=new Map(this.players);
    for(const p of this.players.values()){p.kills=0; this.spawn(p);}
  }
  join(id,name,now){
    if(this.players.size>=4) return false;
    const used=new Set([...this.players.values()].map(p=>p.slot));
    const slot=[0,1,2,3].find(n=>!used.has(n));
    const p={id,name,kills:0,slot,team:slot%2};
    this.spawn(p); this.players.set(id,p); this.scores.set(id,p);
    this.start(now);
    return true;
  }
  spawn(p){
    const center=this.map.size/2;
    const {bases,pads}=this.map.meta;
    const candidates=this.mode==='teams'?[bases[p.team],pads[p.team],...pads]:[pads[p.slot],...pads,...bases];
    let x,z,h;
    for(const [sx,sz] of candidates){
      for(const [dx,dz] of spawnOffsets){
        const tx=sx+dx,tz=sz+dz;
        const heading=Math.atan2(center-tx,center-tz);
        if(!this.passable(tx,tz,heading)||!this.clearOfTanks(p,tx,tz)) continue;
        x=tx; z=tz; h=heading; break;
      }
      if(x!==undefined) break;
    }
    if(x===undefined){
      for(let tz=5;tz<this.map.size-5&&x===undefined;tz+=5)
        for(let tx=5;tx<this.map.size-5;tx+=5){
          if(this.passable(tx,tz,0)&&this.clearOfTanks(p,tx,tz)){x=tx;z=tz;h=0;break;}
        }
    }
    Object.assign(p,{x,z,h,y:this.map.height(x,z),yaw:h,aimYaw:h,vx:0,vz:0,steer:0,jyaw:0,range:24,pitch:0,
      hy:1.25,bodyPitch:0,roll:0,bodyPitchV:0,rollV:0,previousSpeed:0,acceleration:0,yV:0,air:false,wet:false,hp:100,
      move:0,turn:0,joy:null,joyRev:false,hb:false,fire:false,inputAt:0,reviveAt:0,speed:0,
      weapon:0,lastMain:0,ammo:BATTLE_WEAPONS.map(w=>w.capacity),nextShot:[0,0,0],swapUntil:0,spin:0,heat:0,hot:false,
      salvo:0,salvoAt:0,lock:null});
  }
  start(now){
    if(this.phase!=='waiting'||this.players.size<2) return;
    if(this.mode==='teams'&&new Set([...this.players.values()].map(p=>p.team)).size<2) return;
    this.reset();
    this.phase='playing';this.deadline=now+ROUND_MS;
  }
  leave(id){
    this.players.delete(id);
    if(!this.players.size){this.districtIndex=0;this.reset();}
  }
  input(id,m,now){
    const p=this.players.get(id);
    if(!p?.hp||this.phase==='result'||m.match!==this.match||m.t!=='input'||![m.move,m.turn,m.yaw].every(Number.isFinite)) return;
    const {x,y,magnitude}=m.joy||{},length=Math.hypot(x,y);
    p.joy=Number.isFinite(length)&&length>0&&Number.isFinite(magnitude)
      ?{x:x/Math.max(1,length),y:y/Math.max(1,length),m:clamp(magnitude,0,1)}:null;
    if(Number.isFinite(m.range)) p.range=clamp(m.range,3,120);
    if(BATTLE_WEAPONS[m.weapon]&&Number.isInteger(m.weapon)&&m.weapon!==p.weapon){
      p.weapon=m.weapon; if(p.weapon<2)p.lastMain=p.weapon; p.swapUntil=now+350;
    }
    Object.assign(p,{move:clamp(m.move,-1,1),turn:clamp(m.turn,-1,1),aimYaw:m.yaw%(2*Math.PI),hb:m.hb===true,fire:m.fire===true,inputAt:now});
  }
  clearOfTanks(p,x,z){
    for(const q of this.players.values()) if(q!==p&&q.hp>0&&Math.hypot(q.x-x,q.z-z)<2.4) return false;
    return true;
  }
  passable(x,z,h=0){return this.map.clear(x,z,h);}
  finish(now){
    this.phase='result';this.deadline=now+RESULT_MS;
    const rows=[...this.scores.values()].map(({id,name,kills,team})=>({id,name,kills,team}));
    const best=Math.max(...rows.map(r=>r.kills));
    let leaders=rows.filter(r=>r.kills===best).map(r=>r.name);
    if(this.mode==='teams'){
      const teamScores=[0,0];
      for(const row of rows) teamScores[row.team]+=row.kills;
      leaders=teamScores[0]===teamScores[1]?['Синие','Красные']:[teamScores[0]>teamScores[1]?'Синие':'Красные'];
    }
    this.result={match:this.match,rows,leaders};
    if(this.mode==='ffa') this.onResult(this.result);
  }
  damage(p,amount,now,attacker){
    p.hp=Math.max(0,p.hp-amount);
    if(!p.hp){
      p.reviveAt=now+3000; p.fire=false;
      if(attacker&&attacker!==p)attacker.kills++;
    }
  }
  moveTank(p,now,dt){
    const map=this.map;
    const {nfx,nfz,yaw}=driveTank(p,{throttle:p.move,steer:p.turn,hb:p.hb,joy:p.joy},dt,BASE_DRIVE,BASE_ENGINE.speed,BASE_ENGINE.accel,
      false,1,h=>map.contacts(p.x,p.z,h));
    let x=clamp(p.x+p.vx*dt,1.6,map.size-1.6),z=clamp(p.z+p.vz*dt,1.6,map.size-1.6);
    const speed=Math.hypot(p.vx,p.vz);
    if(speed>2.5&&map.contacts(x,z,p.h)&&this.clearOfTanks(p,x,z)){
      const {count,hardSum}=map.ram(x,z,p.h,speed*.6);
      if(count){
        const slow=Math.pow(.5,dt*count*.8);
        p.vx*=slow;p.vz*=slow;this.damage(p,hardSum*.005,now);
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
          if(impact>4) this.damage(p,(impact-4)*.8,now);
        }
      }
      x=clamp(p.x+p.vx*dt,1.6,map.size-1.6);z=clamp(p.z+p.vz*dt,1.6,map.size-1.6);
    }
    if(this.passable(x,z,p.h)&&this.clearOfTanks(p,x,z)){p.x=x;p.z=z;}
    else if(this.passable(x,p.z,p.h)&&this.clearOfTanks(p,x,p.z)){p.x=x;p.vz*=-.12;}
    else if(this.passable(p.x,z,p.h)&&this.clearOfTanks(p,p.x,z)){p.z=z;p.vx*=-.12;}
    else {p.vx*=-.12;p.vz*=-.12;}
    map.ramPanes(p.x,p.z);
    p.speed=p.vx*nfx+p.vz*nfz;
    this.updateSuspension(p,dt,yaw);
  }
  updateSuspension(p,dt,yaw){
    const cos=Math.cos(p.h),sin=Math.sin(p.h);
    const [a,b,c,d]=wheels.map(([x,z])=>this.map.height(p.x+x*cos+z*sin,p.z-x*sin+z*cos));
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
    p.wet=y<-.28&&this.map.meta.water.some(([x0,z0,x1,z1])=>p.x>=x0&&p.x<=x1&&p.z>=z0&&p.z<=z1);
  }
  friendly(p,q){return p.id===q.id||(this.mode==='teams'&&p.team===q.team);}
  visible(p,q){
    if(!p||!p.hp||this.friendly(p,q)) return true;
    return withinView(p.yaw,q.x-p.x,q.z-p.z)&&this.map.sight(p.x,p.y+1.45,p.z,q.x,q.y+1.45,q.z);
  }
  autoAim(p){
    let lock=null,best=Infinity;
    for(const q of this.players.values()){
      if(!q.hp||this.friendly(p,q)||!this.visible(p,q)) continue;
      const dx=q.x-p.x,dz=q.z-p.z,range=Math.hypot(dx,dz);
      const angle=Math.abs(wrapA(Math.atan2(dx,dz)-p.aimYaw));
      if(range>LOCK_RANGE||angle>aimHalfAngle(range)) continue;
      const score=angle/aimHalfAngle(range)+range/LOCK_RANGE*.15;
      if(score<best){best=score;lock=q;}
    }
    return lock;
  }
  aimAndFire(p,now,dt){
    const target=this.autoAim(p);
    p.lock=target?.id??null;
    const range=target?distance(p,target):p.range;
    const yaw=target?Math.atan2(target.x-p.x,target.z-p.z):p.aimYaw;
    const weapon=BATTLE_WEAPONS[p.weapon], pivot=p.y+this.map.meta.pivot[1];
    const x=p.x+Math.sin(yaw)*range,z=p.z+Math.cos(yaw)*range;
    const y=target?target.y+1.25:this.map.height(x,z);
    p.yaw=turretYaw(p.yaw,yaw,p.weapon===0?3.4:2.4,dt);
    p.pitch=gunPitch(p.pitch,solvePitch(0,pivot,0,0,y,Math.max(.01,range),weapon),-.32,dt);

    const firing=p.fire&&now>=p.swapUntil;
    p.spin=clamp(p.spin+(firing&&!p.hot&&p.weapon===0?2.4:-1.2)*dt,0,1);
    p.heat=Math.max(0,p.heat-dt*.38);
    if(p.hot&&p.heat<.3)p.hot=false;
    if(this.phase==='waiting'&&!p.ammo[p.weapon]&&now>=p.nextShot[p.weapon]) p.ammo[p.weapon]=weapon.capacity;
    if(firing&&p.ammo[p.weapon]&&now>=p.nextShot[p.weapon]){
      if(p.weapon===0&&p.spin>.92&&!p.hot){
        p.nextShot[0]=now+1000/weapon.rate; p.ammo[0]--;p.heat=Math.min(1,p.heat+weapon.heat);p.hot=p.heat>=1;
        this.fire(p,weapon,now,0);
      }else if(p.weapon===1){
        p.nextShot[1]=now+weapon.reload*1000;p.ammo[1]--;this.fire(p,weapon,now,1);
      }else if(p.weapon===2&&!p.salvo){
        p.nextShot[2]=now+weapon.reload*1000;p.salvo=Math.min(weapon.count,p.ammo[2]);p.salvoAt=now;
      }
    }
    if(p.salvo&&p.ammo[2]&&now>=p.salvoAt){
      p.salvo--;p.ammo[2]--;p.salvoAt=now+110;
      this.fire(p,BATTLE_WEAPONS[2],now,2,{x,y,z,lock:target?.id});
    }
  }
  fire(p,w,now,weapon,target){
    const sin=Math.sin(p.yaw),cos=Math.cos(p.yaw),forward=Math.cos(p.pitch),up=Math.sin(p.pitch);
    const dir={x:sin*forward,y:up,z:cos*forward};
    const pivot=this.map.meta.pivot;
    const muzzle=this.map.meta.muzzles[weapon===0?0:1];
    const reach=weapon===2?1:muzzle[2];
    const x=p.x+sin*reach,z=p.z+cos*reach,y=p.y+(weapon===2?2.4:muzzle[1]+(reach-pivot[2])*up);
    if(weapon!==2){
      const muzzleY=p.y+pivot[1], hit=this.map.ray(p.x,muzzleY,p.z,x,y,z);
      if(hit!==null){
        const t=hit/(Math.hypot(x-p.x,y-muzzleY,z-p.z)||1);
        this.map.impact(p.x+(x-p.x)*t,muzzleY+(y-muzzleY)*t,p.z+(z-p.z)*t,w.radius);
        return;
      }
    }
    if(w.spread)spreadDirection(dir,w.spread);
    if(weapon===1){
      p.vx-=dir.x*1.4;p.vz-=dir.z*1.4;p.bodyPitchV-=1.7*Math.cos(p.yaw-p.h);p.rollV-=1.7*Math.sin(p.yaw-p.h)*.8;
    }
    const shot={id:randomUUID(),owner:p.id,team:p.team,weapon,x,y,z,vx:dir.x*w.speed,vy:dir.y*w.speed+(weapon===2?1.5:0),
      vz:dir.z*w.speed,end:now+w.life*1000};
    if(target){
      const loft=rocketLoft(x,y,z,target.x,target.y,target.z,this.map.sight.bind(this.map),this.map.top.bind(this.map));
      Object.assign(shot,{tx:target.x,ty:target.y,tz:target.z,sp:w.speed,lock:target.lock});
      if(loft){
        const speed=Math.cos(loft.ang)*w.speed;
        Object.assign(shot,{loft:loft.wp,lofted:true,vx:loft.hx*speed,vy:Math.sin(loft.ang)*w.speed,vz:loft.hz*speed,end:now+6500});
      }
    }
    this.shots.push(shot);
  }
  projectile(s,now,dt){
    if(now>=s.end) return false;
    const w=BATTLE_WEAPONS[s.weapon];
    if(s.weapon===2){
      const lock=this.players.get(s.lock);
      s.life=(s.end-now)*.001;
      steerRocket(s,dt,lock?.hp?lock:null);
    }else applyGravity(s,w.g,dt);
    const map=this.map,dx=s.vx*dt,dy=s.vy*dt,dz=s.vz*dt,len=Math.hypot(dx,dy,dz);
    if(!len)return true;
    const ux=dx/len,uy=dy/len,uz=dz/len;
    const voxel=map.ray(s.x,s.y,s.z,s.x+dx,s.y+dy,s.z+dz);
    let hit=voxel??Infinity,target=null;
    const stride=len/Math.ceil(len/(map.step*.65));
    for(let d=stride;d<=len+1e-7&&d<hit;d+=stride){
      if(s.y+uy*d<=map.height(s.x+ux*d,s.z+uz*d)){ hit=d; break; }
    }
    for(const q of this.players.values()){
      if(!q.hp||q.id===s.owner||(this.mode==='teams'&&q.team===s.team))continue;
      const distance=segSphere(s.x,s.y,s.z,ux,uy,uz,len,q.x,q.y+1.25,q.z,1.45);
      if(distance>=0&&distance<hit){hit=distance;target=q;}
    }
    if(target){
      this.damage(target,w.damage,now,this.scores.get(s.owner));
      if(s.weapon===0)return false;
      target.vx+=ux*1.4;target.vz+=uz*1.4;
    }
    const advance=hit===voxel?hit+1e-5:Math.min(hit,len);
    s.x+=ux*advance;s.y+=uy*advance;s.z+=uz*advance;
    if(hit<=len){map.impact(s.x,Math.max(.05,s.y),s.z,w.radius);return false;}
    return s.x>=0&&s.x<map.size&&s.z>=0&&s.z<map.size;
  }
  tick(now,dt){
    if(!this.players.size) return;
    if(this.phase==='result'){
      if(now>=this.deadline){
        this.districtIndex=(this.districtIndex+1)%BATTLE_MAPS.length;
        this.reset();
        const eligible=this.players.size>=2&&(this.mode!=='teams'||new Set([...this.players.values()].map(p=>p.team)).size>=2);
        if(eligible){this.phase='playing';this.deadline=now+ROUND_MS;}
      }
      return;
    }
    if(this.deadline&&now>=this.deadline){this.finish(now);return;}
    for(const p of this.players.values()){
      if(!p.hp){if(now>=p.reviveAt)this.spawn(p);continue;}
      if(now-p.inputAt>600){p.move=p.turn=0;p.joy=null;p.hb=p.fire=false;}
      this.moveTank(p,now,dt);
      if(p.hp)this.aimAndFire(p,now,dt);
    }
    this.shots=this.shots.filter(s=>this.projectile(s,now,dt));
  }
  snapshot(now,viewer){
    const own=this.players.get(viewer);
    return {mode:this.mode,match:this.match,district:this.district,time:now,phase:this.phase,
      left:Math.max(0,this.deadline-now),result:this.result,panes:[...this.map.panes],
      players:[...this.players.values()].map(p=>{
        const {id,name,slot,team,x,y,z,h,yaw,hp,kills,vx,yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin}=p;
        return this.visible(own,p)?{id,name,slot,team,x,y,z,h,yaw,hp,kills,vx,vy:yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin}:{id,name,team,kills,hidden:true};
      }),
      pilot:own&&{weapon:own.weapon,ammo:own.ammo,lock:own.lock,heat:own.heat,hot:own.hot,spin:own.spin,
        reload:Math.max(0,own.nextShot[own.weapon]-now),swap:Math.max(0,own.swapUntil-now),salvo:own.salvo},
      shots:this.shots.filter(s=>!own||s.owner===viewer||
        (withinView(own.yaw,s.x-own.x,s.z-own.z)&&this.map.sight(own.x,own.y+1.45,own.z,s.x,s.y,s.z)))
        .map(({id,owner,x,y,z,vx,vy,vz,weapon})=>({id,owner,x,y,z,vx,vy,vz,weapon}))};
  }
}
