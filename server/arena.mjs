import {randomUUID} from 'node:crypto';

import {BASE_DRIVE,BASE_ENGINE,applyGravity,clamp,driveTank,gunPitch,segSphere,solvePitch,turretYaw,wrapA} from '../src/lib/drive.js';
import {softArenaGround,DUEL_GUN,IGLA_HEIGHT,ROOM_LIMIT,duelDamage,paneDistance,BATTLE_MAPS,BATTLE_MODES,BATTLE_WEAPONS,COLLISION_DAMAGE,RESPAWN_DELAY,SPAWN_SEPARATION,WRECK_SOLID,WRECK_SINK,battleVisible,shotSpread,spreadShot,viewBehindBodies} from '../src/lib/battle-rules.js';
import {BattleMap} from './battle-map.mjs';

export const modes=BATTLE_MODES;
const ROUND_MS=300000, RESULT_MS=10000;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const wheels=[[1.08,.88],[-1.08,.88],[1.08,-.88],[-1.08,-.88]];


export class Arena {
  players=new Map();
  districtIndex=0;
  constructor(mode,onResult=()=>{}){
    this.mode=mode; this.duel=mode==='duel';this.districtIndex=Number(this.duel); this.onResult=onResult; this.reset();
  }
  reset(){
    this.match=randomUUID();
    this.district=BATTLE_MAPS[this.districtIndex];
    this.map=new BattleMap(this.district);
    this.scrap=[]; this.dropId=0;
    this.pivot=this.duel?IGLA_HEIGHT:this.map.meta.pivot[1];
    this.phase='waiting'; this.deadline=0; this.result=null; this.shots=[]; this.tracks=[]; this.launches=[]; this.beams=[]; this.wrecks=[]; this.impacts=[]; this.impactId=0; this.damageId=0; this.killFeed=[]; this.killId=0; this.now=0;
    this.scores=new Map(this.players);
    for(const p of this.players.values()){p.kills=p.deaths=0; p.x=undefined; p.hp=0; p.death=null; p.aimHeight=undefined; p.requested=true;}
    for(const p of this.players.values()) this.spawn(p);
  }
  join(id,name,now,profile){
    if(this.players.size>=ROOM_LIMIT) return false;
    const used=new Set([...this.players.values()].map(p=>p.slot));
    const slot=Array.from({length:ROOM_LIMIT},(_,i)=>i).find(n=>!used.has(n));
    const p={id,name,profile,kills:0,deaths:0,slot,team:slot%2};
    p.hp=0; p.requested=true; this.spawn(p); this.players.set(id,p); this.scores.set(id,p);
    this.start(now);
    return true;
  }
  spawn(p){
    const center=this.map.size/2;
    let x,z,h;
    {
      const rivals=[...this.players.values()].filter(q=>q!==p&&q.hp>0);
      const safe=(tx,tz,heading)=>rivals.every(q=>Math.hypot(q.x-tx,q.z-tz)>=SPAWN_SEPARATION&&!this.sees(q,tx,tz))
        &&this.passable(tx,tz,heading)&&this.clearOfTanks(p,tx,tz);
      const span=this.map.size-6;
      for(let attempt=0;attempt<180;attempt++){
        const tx=3+Math.random()*span,tz=3+Math.random()*span,heading=Math.random()*2*Math.PI-Math.PI;
        // A new tank needs room to move in either direction.
        if(!safe(tx,tz,heading)||!this.passable(tx+2*Math.sin(heading),tz+2*Math.cos(heading),heading)) continue;
        x=tx;z=tz;h=heading;break;
      }
      if(x===undefined){
        const count=Math.floor(span/2),offset=Math.floor(Math.random()*count**2);
        for(let i=0;i<count**2;i++){
          const cell=(offset+i)%(count**2),tx=3+2*(cell%count),tz=3+2*Math.floor(cell/count);
          const heading=Math.atan2(center-tx,center-tz);
          if(safe(tx,tz,heading)){x=tx;z=tz;h=heading;break;}
        }
      }
    }
    if(x===undefined){p.spawnRetry=this.now+1000;return false;}
    Object.assign(p,{trackX:x,trackZ:z,x,z,h,y:this.map.height(x,z),yaw:h,aimYaw:h,aimHeight:undefined,vx:0,vz:0,steer:0,jyaw:0,range:24,pitch:0,
      hy:1.25,bodyPitch:0,roll:0,bodyPitchV:0,rollV:0,previousSpeed:0,acceleration:0,yV:0,air:false,wet:false,hp:100,
      move:0,turn:0,joy:null,joyRev:false,hb:false,fire:false,inputAt:0,death:null,requested:false,spawnRetry:0,speed:0,
      weapon:1,lastMain:1,fastTime:0,following:false,lastShot:null,ammo:BATTLE_WEAPONS.map(w=>w.capacity),nextShot:[0,0,0],swapUntil:0,spin:0,heat:0,hot:false,
      salvo:0,salvoAt:0,stability:0,aimKick:0,pitchKick:0,hits:[]});
    return true;
  }
  start(now){
    if(this.phase!=='waiting'||this.players.size<2) return;
    this.reset();
    this.phase='playing';this.deadline=now+ROUND_MS;
  }
  leave(id){
    this.players.delete(id);
    if(!this.players.size){this.districtIndex=Number(this.duel);this.reset();}
  }
  input(id,m,now){
    const p=this.players.get(id);
    if(!p||this.phase==='result'||m.match!==this.match)return;
    if(m.t==='respawn'){
      if(!p.hp&&p.death!==null&&now>=p.death+RESPAWN_DELAY)p.requested=true;
      return;
    }
    if(!p.hp||m.t!=='input'||![m.move,m.turn,m.yaw].every(Number.isFinite))return;
    const {x,y,magnitude}=m.joy||{},length=Math.hypot(x,y);
    p.joy=Number.isFinite(length)&&length>0&&Number.isFinite(magnitude)
      ?{x:x/Math.max(1,length),y:y/Math.max(1,length),m:clamp(magnitude,0,1)}:null;
    if(Number.isFinite(m.range)) p.range=clamp(m.range,3,120);
    p.aimHeight=Number.isFinite(m.height)?clamp(m.height,-3,20):undefined;
    if(!this.duel&&BATTLE_WEAPONS[m.weapon]&&Number.isInteger(m.weapon)&&m.weapon!==p.weapon){
      p.weapon=m.weapon; if(p.weapon<2)p.lastMain=p.weapon; p.swapUntil=now+350;
    }
    p.aiming=m.aiming===true;
    if(p.aiming){p.following=false;p.fastTime=0;}
    Object.assign(p,{move:clamp(m.move,-1,1),turn:clamp(m.turn,-1,1),aimYaw:m.yaw%(2*Math.PI),hb:m.hb===true,fire:m.fire===true,inputAt:now});
  }
  clearOfTanks(p,x,z){
    for(const q of this.players.values()) if(q!==p&&q.hp>0&&Math.hypot(q.x-x,q.z-z)<2.4) return false;
    return !this.wrecks.some(q=>this.now<q.death+WRECK_SOLID&&Math.hypot(q.x-x,q.z-z)<2.4);
  }
  passable(x,z,h=0){return this.map.clear(x,z,h);}
  finish(now){
    this.phase='result';this.deadline=now+RESULT_MS;
    const rows=[...this.scores.values()].map(({id,name,kills,deaths,team})=>({id,name,kills,deaths,team}));
    const best=Math.max(...rows.map(r=>r.kills));
    const leaders=rows.filter(r=>r.kills===best).map(r=>r.name);
    this.result={match:this.match,rows,leaders};
    if(this.mode==='ffa') this.onResult(this.result);
  }
  damage(p,amount,now,attacker,hit){
    if(!p.hp)return;
    if(hit){
      if(Number.isInteger(hit.weapon)&&Math.hypot(hit.x,hit.z)>1e-6)
        p.hits.push({id:++this.damageId,time:now,yaw:Math.atan2(-hit.x,-hit.z),amount:Math.min(p.hp,amount),weapon:hit.weapon});
      const forward=Math.sin(p.h)*hit.x+Math.cos(p.h)*hit.z;
      const side=Math.cos(p.h)*hit.x-Math.sin(p.h)*hit.z;
      const force=clamp(amount/18,.3,2.3);
      p.aimKick=clamp(p.aimKick+force*(Math.abs(side)<.15?.35*Math.sign(forward||1):side)*.12,-.38,.38);
      p.pitchKick=clamp(p.pitchKick+force*(forward||.35)*.045,-.16,.16);
      p.bodyPitchV+=forward*force*.8;
      p.rollV+=side*force*1.2+Math.sign(forward||1)*force*.25;
      p.stability=0;
    }
    p.hp=Math.max(0,p.hp-amount);
    if(!p.hp){
      p.death=now;
      p.deaths++;
      p.fire=false;p.vx=p.vz=p.yV=p.speed=p.spin=0;
      this.wrecks.push({id:randomUUID(),pilot:p.id,slot:p.slot,team:p.team,x:p.x,y:p.y,z:p.z,h:p.h,yaw:p.yaw,pitch:p.pitch,
        bodyPitch:p.bodyPitch,roll:p.roll,weapon:p.weapon,lastMain:p.lastMain,death:now});
      this.recordImpact({x:p.x,y:p.y+1.15,z:p.z,weapon:1,kind:'wreck',wreck:this.wrecks.at(-1).id},now);
      const credited=attacker&&attacker!==p;
      if(credited){
        attacker.kills++;
        for(let i=0;i<5;i++){
          const a=(i+Math.random())*Math.PI*.4;
          let x=p.x,z=p.z;
          for(let r=2.6+Math.random();r>0;r-=.4){
            const tx=p.x+Math.sin(a)*r,tz=p.z+Math.cos(a)*r;
            if(this.map.ray(p.x,p.y+.55,p.z,tx,p.y+.55,tz)===null&&tx>0&&tz>0&&tx<this.map.size&&tz<this.map.size){x=tx;z=tz;break;}
          }
          this.scrap.push({id:++this.dropId,x,z,slot:p.slot,kind:Math.random()<.5?'repair':'ammo',born:now});
        }
      }
      this.killFeed.push({id:++this.killId,time:now,victim:p.name,killer:credited?attacker.name:undefined,weapon:credited?hit?.weapon:undefined});
      if(this.killFeed.length>4)this.killFeed.shift();
    }
  }
  updateScrap(now,dt){
    this.scrap=this.scrap.filter(item=>{
      if(now-item.born>=10000)return false;
      if(now-item.born<480)return true;
      let target,dist=5.5;
      for(const p of this.players.values()){
        if(!p.hp)continue;
        const d=distance(p,item);
        if(d>=dist)continue;
        if(item.kind==='repair'?p.hp>=100:!p.ammo.some((n,i)=>(!this.duel||i===1)&&n<BATTLE_WEAPONS[i].capacity))continue;
        if(this.map.ray(p.x,p.y+.65,p.z,item.x,this.map.height(item.x,item.z)+.45,item.z)!==null)continue;
        target=p;dist=d;
      }
      if(!target)return true;
      if(dist>1.4){
        const k=Math.min(1,dt*15/dist);
        item.x+=(target.x-item.x)*k;item.z+=(target.z-item.z)*k;return true;
      }
      if(item.kind==='repair')target.hp=Math.min(100,target.hp+10);
      else target.ammo.forEach((n,i)=>{
        if(this.duel&&i!==1)return;
        const cap=BATTLE_WEAPONS[i].capacity;
        target.ammo[i]=Math.min(cap,n+Math.round(cap*.05));
      });
      return false;
    });
  }
  recordImpact(impact,now){
    this.impacts.push({...impact,id:++this.impactId,time:now});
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
        p.vx*=slow;p.vz*=slow;this.damage(p,hardSum*.005*COLLISION_DAMAGE,now);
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
          if(impact>4) this.damage(p,(impact-4)*.8*COLLISION_DAMAGE,now);
        }
      }
      x=clamp(p.x+p.vx*dt,1.6,map.size-1.6);z=clamp(p.z+p.vz*dt,1.6,map.size-1.6);
    }
    if(!p.hp)return;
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
  sees(p,x,z,except,bodies=this.sightBodies()){
    if(!p)return true;
    return battleVisible(p,x,z,(viewer,angle,range)=>{
      const y=viewer.y+this.pivot;
      const depth=this.map.ray(viewer.x,y,viewer.z,viewer.x+Math.sin(angle)*range,y,viewer.z+Math.cos(angle)*range)??range;
      return viewBehindBodies(viewer,angle,depth,y,bodies,except);
    });
  }
  sightBodies(){
    return [...this.players.values()].filter(p=>p.hp).concat(this.wrecks.filter(w=>this.now<w.death+WRECK_SOLID));
  }
  visible(p,q,bodies){return p===q||(!p||Number.isFinite(p.x))&&this.sees(p,q.x,q.z,q.id,bodies);}
  aimAndFire(p,now,dt){
    const fast=p.speed>9.8||p.speed< -7.6;
    p.fastTime=fast&&!p.aiming?p.fastTime+dt:0;
    if(p.fastTime>=1.5)p.following=true;
    const yaw=p.following?(Math.hypot(p.vx,p.vz)>.4?Math.atan2(p.vx,p.vz):p.yaw):p.aimYaw;
    const range=p.following?24:p.range;
    const weapon=this.duel?DUEL_GUN:BATTLE_WEAPONS[p.weapon],pivot=p.y+(p.weapon===2?2.4:this.pivot);
    const x=p.x+Math.sin(yaw)*range,z=p.z+Math.cos(yaw)*range;
    const y=p.following?p.y+1.25:p.aimHeight??this.map.height(x,z);
    p.aimKick*=Math.exp(-dt*6);p.pitchKick*=Math.exp(-dt*6);
    p.yaw=turretYaw(p.yaw,yaw+p.aimKick,p.weapon===0?3.4:2.4,dt);
    p.pitch=gunPitch(p.pitch,solvePitch(0,pivot,0,0,y,Math.max(.01,range),weapon)+p.pitchKick,-.32,dt);
    const stopped=Math.hypot(p.vx,p.vz)<.35&&!p.air&&!p.move&&!p.joy&&!p.turn;
    p.stability=stopped?Math.min(1,p.stability+dt*(p.hb?5:2.8)):0;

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
      this.fire(p,BATTLE_WEAPONS[2],now,2);
    }
  }
  fire(p,w,now,weapon){
    const sin=Math.sin(p.yaw),cos=Math.cos(p.yaw),up=Math.sin(p.pitch);
    const dir=spreadShot(p.yaw,p.pitch,shotSpread(p,weapon));
    p.lastShot=now;
    const pivot=this.duel?[0,this.pivot,1.5]:this.map.meta.pivot;
    const muzzle=this.duel?[0,this.pivot,4.6]:this.map.meta.muzzles[weapon===0?0:1];
    const reach=weapon===2?1:muzzle[2];
    const x=p.x+sin*reach,z=p.z+cos*reach,y=p.y+(weapon===2?2.4:muzzle[1]+(reach-pivot[2])*up);
    this.launches.push({owner:p.id,weapon,x,y,z,dx:dir.x,dy:dir.y,dz:dir.z});
    if(weapon!==2&&!this.duel){
      const muzzleY=p.y+pivot[1], hit=this.map.ray(p.x,muzzleY,p.z,x,y,z);
      if(hit!==null){
        const t=hit/(Math.hypot(x-p.x,y-muzzleY,z-p.z)||1);
        const px=p.x+(x-p.x)*t,py=muzzleY+(y-muzzleY)*t,pz=p.z+(z-p.z)*t;
        const {nx,ny,nz,x:cx,y:cy,z:cz}=this.map.trace;
        this.recordImpact({x:px,y:py,z:pz,weapon,nx,ny,nz,kind:this.map.hardness(this.map.get(cx,cy,cz))>=2?'hard':'soft'},now);
        this.map.impact(px,py,pz,w.radius);
        return;
      }
    }
    if(weapon===1){
      p.vx-=dir.x*1.4;p.vz-=dir.z*1.4;p.bodyPitchV-=1.7*Math.cos(p.yaw-p.h);p.rollV-=1.7*Math.sin(p.yaw-p.h)*.8;
    }
    const shot={id:randomUUID(),fired:now,owner:p.id,team:p.team,weapon,x,y,z,vx:dir.x*w.speed,vy:dir.y*w.speed,
      vz:dir.z*w.speed,speed:w.speed,end:now+w.life*1000};
    if(this.duel){
      // Include targets between the turret and the end of the long barrel.
      shot.x=p.x;shot.y=p.y+this.pivot;shot.z=p.z;
      if(!this.projectile(shot,now,reach/w.speed))return;
    }
    this.shots.push(shot);
  }
  projectile(s,now,dt){
    if(now>=s.end) return false;
    const w=this.duel?DUEL_GUN:BATTLE_WEAPONS[s.weapon];
    if(s.weapon===2){
      const speed=Math.min(44,s.speed+70*dt), gain=speed/s.speed;
      s.vx*=gain;s.vy*=gain;s.vz*=gain;s.speed=speed;
    }else applyGravity(s,w.g,dt);
    const map=this.map,dx=s.vx*dt,dy=s.vy*dt,dz=s.vz*dt,len=Math.hypot(dx,dy,dz);
    if(!len)return true;
    const ux=dx/len,uy=dy/len,uz=dz/len;
    const voxel=map.ray(s.x,s.y,s.z,s.x+dx,s.y+dy,s.z+dz);
    let hit=voxel??Infinity,target=null,wreck=null;
    let kind=voxel!==null&&map.hardness(map.get(map.trace.x,map.trace.y,map.trace.z))>=2?'hard':'soft';
    let {nx,ny,nz}=map.trace;
    const stride=len/Math.ceil(len/(map.step*.65));
    for(let d=stride;d<=len+1e-7&&d<hit;d+=stride){
      if(s.y+uy*d<=map.height(s.x+ux*d,s.z+uz*d)){ hit=d; kind='ground'; nx=0;ny=1;nz=0;break; }
    }
    const crossed=this.duel?[]:null;
    for(const q of this.players.values()){
      if(!q.hp||q.id===s.owner||s.pierced?.has(q.id))continue;
      const distance=segSphere(s.x,s.y,s.z,ux,uy,uz,len,q.x,q.y+1.25,q.z,1.45);
      if(distance>=0&&distance<hit){
        if(crossed)crossed.push({q,distance});
        else {hit=distance;target=q;}
      }
    }
    for(const q of this.wrecks){
      if(now>=q.death+WRECK_SOLID||s.pierced?.has(q.pilot)&&q.death>=s.fired)continue;
      const distance=segSphere(s.x,s.y,s.z,ux,uy,uz,len,q.x,q.y+1.15,q.z,1.45);
      if(distance>=0&&distance<hit){hit=distance;target=null;wreck=q;kind='hard';nx=-ux;ny=-uy;nz=-uz;}
    }
    let stop=false;
    if(crossed){
      let travel=Math.min(len,hit);
      for(const {q,distance:d} of crossed.sort((a,b)=>a.distance-b.distance)){
        if(d>=hit)break;
        (s.pierced??=new Set()).add(q.id);
        this.damage(q,duelDamage(q.h,ux,uz),now,this.scores.get(s.owner),{x:ux,z:uz,weapon:s.weapon});
        this.recordImpact({x:s.x+ux*d,y:s.y+uy*d,z:s.z+uz*d,weapon:1,kind:'rail',tank:q.id,nx:-ux,ny:-uy,nz:-uz},now);
        if(s.pierced.size===2){travel=d;stop=true;break;}
      }
      this.beams.push({x:s.x,y:s.y,z:s.z,dx:ux*travel,dy:uy*travel,dz:uz*travel});
      if(stop)hit=travel;
    }
    map.meta.panes.forEach((pane,i)=>{
      if(!map.panes.has(i)&&paneDistance(pane,s.x,s.y,s.z,dx,dy,dz)*len<=Math.min(hit,len))map.panes.add(i);
    });
    if(stop)return false;
    if(target){
      this.damage(target,w.damage,now,this.scores.get(s.owner),{x:ux,z:uz,weapon:s.weapon});
      if(target.hp&&s.weapon!==0){target.vx+=ux*1.4;target.vz+=uz*1.4;}
      kind='hard';nx=-ux;ny=-uy;nz=-uz;
    }
    const advance=hit===voxel?hit+1e-5:Math.min(hit,len);
    s.x+=ux*advance;s.y+=uy*advance;s.z+=uz*advance;
    if(hit<=len){
      if(kind==='ground')s.y=map.height(s.x,s.z);
      this.recordImpact({x:s.x,y:s.y,z:s.z,weapon:s.weapon,kind,nx,ny,nz,tank:target?.id,wreck:wreck?.id},now);
      if(!target||s.weapon!==0)map.impact(s.x,s.y,s.z,w.radius);
      return false;
    }
    return s.x>=0&&s.x<map.size&&s.z>=0&&s.z<map.size;
  }
  tick(now,dt){
    if(!this.players.size) return;
    this.now=now;
    this.wrecks=this.wrecks.filter(w=>now<w.death+WRECK_SOLID+WRECK_SINK);
    this.launches.length=this.beams.length=0;
    while(this.tracks.length&&now-this.tracks[0].time>=10000)this.tracks.shift();
    this.impacts=this.impacts.filter(e=>now-e.time<550);
    for(const p of this.players.values()){
      while(p.hits?.length&&now-p.hits[0].time>=550)p.hits.shift();
    }
    if(this.phase==='result'){
      if(now>=this.deadline){
        this.districtIndex=(this.districtIndex+1)%BATTLE_MAPS.length;
        this.reset();
        const eligible=this.players.size>=2;
        if(eligible){this.phase='playing';this.deadline=now+ROUND_MS;}
      }
      return;
    }
    if(this.deadline&&now>=this.deadline){this.finish(now);return;}
    for(const p of this.players.values()){
      if(!p.hp){if(p.requested&&now>=(p.spawnRetry||0))this.spawn(p);continue;}
      if(now-p.inputAt>600){p.move=p.turn=0;p.joy=null;p.aiming=p.hb=p.fire=false;}
      this.moveTank(p,now,dt);
      this.leaveTrack(p,now);
      if(p.hp)this.aimAndFire(p,now,dt);
    }
    if(this.scrap.length)this.updateScrap(now,dt);
    this.shots=this.shots.filter(s=>this.projectile(s,now,dt));
  }
  // One anonymous, quantized trail segment per metre. The browser stamps the tyres.
  leaveTrack(p,now){
    if(this.district==='auto')return;
    const dx=p.x-p.trackX,dz=p.z-p.trackZ,d2=dx*dx+dz*dz;
    if(d2<1)return;
    const x=(p.x+p.trackX)/2,z=(p.z+p.trackZ)/2;
    p.trackX=p.x;p.trackZ=p.z;
    if(p.air||d2>9||!softArenaGround(this.district,x,z))return;
    this.tracks.push({x,z,time:now,owner:p.id,seen:new WeakSet(),
      data:[Math.round(x*10),Math.round(z*10),Math.round(dx*10),Math.round(dz*10),Math.round(p.h*100)]});
  }
  collectTracks(p,now,bodies){
    if(!p?.hp||!this.tracks.length||now<p.nextTracks)return;
    p.nextTracks=now+200;
    const out=[];
    for(const t of this.tracks){
      if(t.owner===p.id||t.seen.has(p)||now-t.time>=10000||!this.sees(p,t.x,t.z,undefined,bodies))continue;
      t.seen.add(p);
      out.push(...t.data,Math.round(now-t.time));
      if(out.length>=384)break;
    }
    return out.length?out:undefined;
  }
  snapshot(now,viewer){
    const own=this.players.get(viewer),bodies=this.sightBodies();
    const flashes=this.impacts.filter(e=>e.weapon&&e.kind!=='rail'&&now-e.time<400).slice(-8);
    const seen=(x,z,except)=>!own||Number.isFinite(own.x)&&this.sees(own,x,z,except,bodies);
    const impacts=[];
    for(const e of this.impacts){
      if(seen(e.x,e.z,e.kind==='wreck'?e.wreck:undefined))impacts.push(e);
      else if(flashes.includes(e)){
        const {id,time,x,y,z,weapon,kind}=e;
        impacts.push({id,time,x,y,z,weapon,kind,remote:true});
      }
    }
    return {mode:this.mode,match:this.match,district:this.district,time:now,phase:this.phase,
      tracks:this.collectTracks(own,now,bodies),
      flashes:flashes.map(({x,z,time})=>({x,z,time})),
      launches:this.launches.filter(e=>e.owner===viewer||seen(e.x,e.z,e.owner)),
      beams:this.beams.filter(e=>seen(e.x+e.dx*.5,e.z+e.dz*.5)),
      left:Math.max(0,this.deadline-now),result:this.result,panes:[...this.map.panes],
      scrap:this.scrap.filter(item=>seen(item.x,item.z)),
      killFeed:this.killFeed.filter(e=>now-e.time<5400),
      players:[...this.players.values()].map(p=>{
        const {id,name,slot,team,x,y,z,h,yaw,hp,kills,vx,yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin}=p;
        const stats={id,name,team,kills,deaths:p.deaths,profile:p.profile};
        if(!Number.isFinite(x)||(!hp&&p!==own)||p!==own&&!seen(x,z,id))return {...stats,hidden:true};
        return {...stats,slot,x,y,z,h,yaw,hp,vx,vy:yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin,
          ammunition:p.ammo?.[weapon],spread:shotSpread(p,weapon)};
      }),
      pilot:own&&{following:own.following,lastShot:own.lastShot,weapon:own.weapon,ammo:own.ammo,heat:own.heat,hot:own.hot,spin:own.spin,death:own.death,hits:own.hits?.length?own.hits:undefined,
        requested:own.requested,stability:own.stability,
        reload:Math.max(0,own.nextShot?.[own.weapon]-now)||0,swap:Math.max(0,own.swapUntil-now)||0,salvo:own.salvo},
      wrecks:this.wrecks.filter(w=>w.pilot===viewer||seen(w.x,w.z,w.id)),
      impacts,
      shots:this.shots.filter(s=>seen(s.x,s.z))
        .map(({id,owner,x,y,z,vx,vy,vz,weapon})=>({id,owner,x,y,z,vx,vy,vz,weapon}))};
  }
}
