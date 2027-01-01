import {moveBattleTank,aimBattleTank} from '../src/lib/battle-motion.js';
import {inPuddle,skipGround,gap,needleFoot,needleOverlap} from '../src/lib/feel.js';
import {hear} from './match-audio.mjs';
import {randomUUID} from 'node:crypto';

import {applyGravity,clamp,segSphere} from '../src/lib/drive.js';
import {softArenaGround,DUEL_GUN,IGLA_HEIGHT,ROOM_LIMIT,duelDamage,paneDistance,BATTLE_MAPS,BATTLE_MODES,BATTLE_WEAPONS,RESPAWN_DELAY,SPAWN_SEPARATION,WRECK_SOLID,WRECK_SINK,VIEW_RANGE,withinView,battleVisible,shotSpread,spreadShot,viewBehindBodies} from '../src/lib/battle-rules.js';
import {BattleMap} from './battle-map.mjs';

import {BOT_SIGHT,Brain,Roads,adjustSkill} from './warmup.mjs';

export const modes=BATTLE_MODES;
const ROUND_MS=300000, RESULT_MS=10000;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);


const hullSamples=[[0,2.25],[-1.24,1],[1.24,1],[-.7,1.95],[.7,1.95],
  [0,.45],[-1.18,.5],[1.18,.5],[-.6,1.25],[.6,1.25]];
export class Arena {
  players=new Map();
  districtIndex=0;
  get humans(){return this.players.size-this.botCount;}
  botCount=0;
  constructor(mode,onResult=()=>{},warmup=false){
    this.warmup=warmup;
    this.mode=mode; this.duel=mode==='duel';this.districtIndex=Number(this.duel); this.onResult=onResult; this.reset();
  }
  reset(){
    this.practiceReady=false;this.noises=[];this.countdown=0;this.roads=null;
    this.match=randomUUID();
    this.district=BATTLE_MAPS[this.districtIndex];
    this.hub=null;
    this.map=new BattleMap(this.district); if(this.duel)this.map.foot=needleFoot;
    this.scrap=[]; this.dropId=0;
    this.bonuses=[];this.nextBonus=0;
    this.pivot=this.duel?IGLA_HEIGHT:this.map.meta.pivot[1];
    this.phase='waiting'; this.deadline=0; this.result=null; this.shots=[]; this.tracks=[]; this.launches=[]; this.beams=[]; this.wrecks=[]; this.impacts=[]; this.impactId=0; this.damageId=0; this.killFeed=[]; this.killId=0; this.now=0;
    this.scores=new Map(this.players);
    for(const p of this.players.values()){p.fired=p.connectedHits=p.confirms=p.kills=p.deaths=0; p.x=undefined; p.hp=0; p.death=null; p.aimHeight=undefined; p.requested=true;}
    for(const p of this.players.values()) this.spawn(p);
  }
  practice(){
    if(!this.warmup||this.humans!==1||this.botCount)return;
    this.roads=new Roads(this);
    for(let i=0;i<2;i++){
      const brain=new Brain();
      this.join(randomUUID(),'[БОТ] '+brain.style.name+' '+(i+1),this.now,undefined,brain);
    }
  }
  dismiss(){
    for(const p of this.players.values())if(p.brain){
      this.players.delete(p.id);this.scores.delete(p.id);
    }
    this.botCount=0;this.roads=null;
  }
  join(id,name,now,profile,brain){
    if(this.players.size>=ROOM_LIMIT&&this.botCount)this.dismiss();
    if(this.players.size>=ROOM_LIMIT) return false;
    const used=new Set([...this.players.values()].map(p=>p.slot));
    const slot=Array.from({length:ROOM_LIMIT},(_,i)=>i).find(n=>!used.has(n));
    const p={id,name,profile,brain,fired:0,connectedHits:0,confirms:0,kills:0,deaths:0,slot,team:slot%2};
    p.hp=0; p.requested=true; this.spawn(p); this.players.set(id,p); this.scores.set(id,p);
    if(brain)this.botCount++;
    else if(this.warmup&&this.phase==='waiting'){
      if(this.humans===1)this.practice();
      else if(!this.countdown)this.countdown=now+3000;
    }else this.start(now);
    return true;
  }
  spawn(p){
    const center=this.map.size/2;
    // A shared, random practice district keeps the first encounters local.
    // This point never follows any player or changes with their movement.
    if(this.warmup&&this.phase==='waiting'&&this.humans<=1&&!this.hub){
      for(let i=0;i<35;i++){
        const x=35+Math.random()*(this.map.size-70),z=35+Math.random()*(this.map.size-70);
        this.hub={x,z};
        if(this.passable(x,z,0)&&this.passable(x,z,Math.PI/2))break;
      }
    }
    let x,z,h;
    {
      const rivals=[...this.players.values()].filter(q=>q!==p&&q.hp>0);
      const safe=(tx,tz,heading)=>rivals.every(q=>Math.hypot(q.x-tx,q.z-tz)>=SPAWN_SEPARATION&&!this.sees(q,tx,tz))
        &&this.passable(tx,tz,heading)&&this.clearOfTanks(p,tx,tz,heading);
      const span=this.map.size-6;
      for(let attempt=0;attempt<180;attempt++){
        const near=this.hub&&attempt<145;
        const tx=near?this.hub.x+Math.random()*48-24:3+Math.random()*span;
        const tz=near?this.hub.z+Math.random()*48-24:3+Math.random()*span;
        const heading=Math.random()*2*Math.PI-Math.PI;
        // A new tank needs room to move in either direction.
        if(near&&attempt<95&&(!this.passable(tx,tz,heading+Math.PI/2)||
          (p.brain&&!this.passable(tx-2*Math.sin(heading),tz-2*Math.cos(heading),heading))))continue;
        if(p.brain&&near&&rivals.some(q=>this.sees({x:tx,z:tz,y:this.map.height(tx,tz),yaw:heading},q.x,q.z,q.id)))continue;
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
    Object.assign(p,{audioAt:0,trackX:x,trackZ:z,x,z,h,y:this.map.height(x,z),yaw:h,aimYaw:h,aimHeight:undefined,vx:0,vz:0,steer:0,jyaw:0,range:24,pitch:0,
      hy:1.25,ramYaw:0,bodyPitch:0,roll:0,bodyPitchV:0,rollV:0,previousSpeed:0,acceleration:0,yV:0,air:false,wet:false,hp:100,
      queuedUntil:0,mouse:false,locked:null,crash:null,move:0,turn:0,joy:null,joyRev:false,hb:false,fire:false,inputAt:0,death:null,requested:false,spawnRetry:0,speed:0,
      spawnAt:p.death!=null?this.now:null,pickup:null,repairAt:null,upgradeAt:null,megaAt:null,shield:0,shieldEnd:0,boostEnd:0,boost:false,mega:false,upgrade:null,viewAim:0,aiming:false,spectate:null,shotFlash:null,weapon:1,lastMain:1,fastTime:0,following:false,lastShot:null,ammo:BATTLE_WEAPONS.map(w=>w.capacity),nextShot:[0,0,0],swapUntil:0,spin:0,heat:0,hot:false,
      salvo:0,salvoAt:0,stability:0,aimKick:0,pitchKick:0,hitAt:null,hits:[]});
    return true;
  }
  start(now){
    if(this.phase!=='waiting'||this.humans<2) return;
    this.reset();
    this.phase='playing';this.deadline=now+ROUND_MS;
  }
  leave(id){
    if(!this.players.delete(id))return;
    if(this.warmup&&this.humans<2){
      this.countdown=0;
      if(!this.humans)this.dismiss();
      else if(this.phase!=='result'&&(!this.botCount||this.phase==='playing')){
        this.dismiss();this.reset();this.practice();return;
      }
    }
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
    if(!p.brain&&this.botCount&&!this.practiceReady)this.practiceReady=now||1;
    if(Number.isSafeInteger(m.seq)&&m.seq>0){
      if(m.seq<=(p.ack||0))return;
      p.ack=m.seq;
    }
    const {x,y,magnitude}=m.joy||{},length=Math.hypot(x,y);
    p.joy=Number.isFinite(length)&&length>0&&Number.isFinite(magnitude)
      ?{x:x/Math.max(1,length),y:y/Math.max(1,length),m:clamp(magnitude,0,1)}:null;
    if(Number.isFinite(m.range)) p.range=clamp(m.range,3,120);
    p.aimHeight=Number.isFinite(m.height)?clamp(m.height,-3,20):undefined;
    // Ignore stale held fire and weapon selection while the pickup travels to the client.
    const stale=p.mega&&now-p.megaAt<350&&m.weapon!==1;
    if(!this.duel&&!stale&&BATTLE_WEAPONS[m.weapon]&&Number.isInteger(m.weapon)&&m.weapon!==p.weapon){
      p.queuedUntil=0;p.weapon=m.weapon; if(p.weapon<2)p.lastMain=p.weapon; p.swapUntil=now+350;
    }
    p.mouse=m.mouse===true;p.locked=m.lock;
    if(m.cancel||stale)p.queuedUntil=0;
    else if(m.tap===true && p.ammo[p.weapon] && (p.weapon!==0||!p.hot) &&
      Math.max(p.nextShot[p.weapon],p.swapUntil)<=now+140)p.queuedUntil=now+180;
    p.aiming=m.aiming===true;
    if(p.aiming){p.following=false;p.fastTime=0;}
    Object.assign(p,{move:clamp(m.move,-1,1),turn:clamp(m.turn,-1,1),aimYaw:m.yaw%(2*Math.PI),hb:m.hb===true,fire:!stale&&m.fire===true,inputAt:now});
  }
  contactTank(p,x,z,h=p.h){
    for(const q of this.players.values()){
      if(q!==p&&q.hp&&(this.duel?needleOverlap(x,z,h,q):(q.x-x)**2+(q.z-z)**2<5.76))return q;
    }
  }
  clearOfTanks(p,x,z,h=p.h){
    return !this.contactTank(p,x,z,h)&&!this.wrecks.some(q=>this.now<q.death+WRECK_SOLID&&
      (this.duel?needleOverlap(x,z,h,q):(q.x-x)**2+(q.z-z)**2<5.76));
  }
  passable(x,z,h=0){return this.map.clear(x,z,h);}
  credit(s){
    const owner=this.scores.get(s.owner);
    if(!owner)return;
    if(!s.scored){owner.connectedHits++;s.scored=true;}
    owner.confirms++;
  }
  threatened(p,bodies,now){
    if(!p?.hp||this.phase==='result')return false;
    for(const q of this.players.values()){
      if(!q.hp||q===p||now-q.inputAt>250||q.following)continue;
      const mouse=q.mouse&&gap(q.x+Math.sin(q.aimYaw)*q.range,q.z+Math.cos(q.aimYaw)*q.range,p,this.duel)<.1;
      const assisted=q.locked===p.id&&gap(q.x+Math.sin(q.aimYaw)*q.range,q.z+Math.cos(q.aimYaw)*q.range,p,this.duel)<=(this.duel?8.94:6);
      if((mouse||assisted)&&this.visible(q,p,bodies))return true;
    }
    return false;
  }
  finish(now){
    this.phase='result';this.deadline=now+RESULT_MS;
    const rows=[...this.scores.values()].map(({id,name,kills,deaths,team,fired,connectedHits})=>({
      id,name,kills,deaths,team,accuracy:fired?Math.round(100*connectedHits/fired):0
    })).sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths);
    const best=Math.max(...rows.map(r=>r.kills));
    const leaders=rows.filter(r=>r.kills===best).map(r=>r.name);
    this.result={match:this.match,rows,leaders};
    if(this.mode==='ffa') this.onResult(this.result);
  }
  damage(p,amount,now,attacker,hit){
    if(!p.hp)return;
    if(p.brain&&attacker&&attacker!==p&&amount>0)p.brain.dangerUntil=now+1500;
    if(p.shield&&now<p.shieldEnd&&attacker&&attacker!==p&&hit?.weapon!=null){
      p.shield--;
      return;
    }
    if(hit){
      const hostile=attacker&&attacker.id!==p.id&&Number.isInteger(hit.weapon)&&amount>0;
      if(hostile)p.hitAt=now;
      if(hostile&&Math.hypot(hit.x,hit.z)>1e-6)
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
      p.spectate=credited?attacker.id:null;
      if(this.botCount&&!this.countdown){
        if(!p.brain)adjustSkill(p,false);
        else if(credited&&!attacker.brain)adjustSkill(attacker,true);
      }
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
      this.killFeed.push({id:++this.killId,time:now,victim:p.name,killerId:credited?attacker.id:undefined,killer:credited?attacker.name:undefined,weapon:credited?hit?.weapon:undefined});
      if(this.killFeed.length>4)this.killFeed.shift();
    }
  }
  updateBonuses(now){
    if(!this.nextBonus)this.nextBonus=now+8000;
    if(now>=this.nextBonus){
      this.nextBonus=now+1500;
      const kinds=['mega','shield','boost','repair','upgrade'].filter(kind=>!this.bonuses.some(b=>b.kind===kind));
      if(kinds.length&&this.bonuses.length<3){
        for(let i=0;i<24;i++){
          const x=5+Math.random()*(this.map.size-10),z=5+Math.random()*(this.map.size-10);
          const point={x,z};
          if(this.map.height(x,z)<-.25||!this.passable(x,z,0)||!this.passable(x,z,Math.PI/2))continue;
          if(this.bonuses.some(b=>distance(b,point)<15)||this.wrecks.some(w=>distance(w,point)<4))continue;
          if([...this.players.values()].some(p=>p.hp&&distance(p,point)<20))continue;
          this.bonuses.push({x,z,kind:kinds[Math.floor(Math.random()*kinds.length)],expires:now+45000});
          this.nextBonus=now+15000;
          break;
        }
      }
    }
    if(!this.bonuses.length)return;
    this.bonuses=this.bonuses.filter(b=>{
      if(now>=b.expires)return false;
      for(const p of this.players.values()){
        if(!p.hp||distance(p,b)>2.2)continue;
        if(this.map.ray(p.x,p.y+.75,p.z,b.x,this.map.height(b.x,b.z)+.75,b.z)!==null)continue;
        if(b.kind==='repair'){
          if(p.hp>=100)continue;
          p.hp=100;p.repairAt=now;
        }else if(b.kind==='shield'){
          p.shield=3;p.shieldEnd=now+6000;
        }else if(b.kind==='boost'){
          p.boostEnd=now+5000;
        }else if(b.kind==='mega'){
          if(p.mega)continue;
          p.mega=true;p.megaAt=now;
          p.weapon=p.lastMain=1;
          p.ammo[1]=Math.max(1,p.ammo[1]);
          p.fire=false;p.queuedUntil=p.salvo=p.swapUntil=0;
        }else{
          if(p.upgrade)continue;
          p.upgrade=['engine','load','stab'][Math.floor(Math.random()*3)];
          p.upgradeAt=now;
          if(p.upgrade==='load'&&p.nextShot[1]>now)p.nextShot[1]=now+(p.nextShot[1]-now)*.8;
        }
        p.pickup={kind:b.kind,time:now};
        return false;
      }
      return true;
    });
  }
  megaBlast(shot,now){
    const {x,y,z,owner}=shot;
    const source=this.scores.get(owner);
    for(const q of this.players.values()){
      const d=Math.hypot(q.x-x,q.z-z,q.y+1.25-y);
      if(!q.hp||q.id===owner||d>=10)continue;
      if(this.map.ray(x,y,z,q.x,q.y+1.25,q.z)!==null)continue;
      this.credit(shot);
      this.damage(q,Math.ceil(10*BATTLE_WEAPONS[1].damage*(1-d/10)**2),now,source,
        {x:(q.x-x)/Math.max(.1,d),z:(q.z-z)/Math.max(.1,d),weapon:1});
    }
    this.recordImpact({x,y,z,weapon:1,kind:'mega'},now);
    this.map.impact(x,y,z,4);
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
    if(this.botCount&&impact.weapon&&impact.kind!=='rail')this.noises.push({...impact,time:now,range:70});
    this.impacts.push({...impact,id:++this.impactId,time:now});
  }
  moveTank(p,now,dt){moveBattleTank(this,p,now,dt);}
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
  visible(p,q,bodies){return p===q||(!p?.brain||distance(p,q)<=BOT_SIGHT)&&(!p||Number.isFinite(p.x))&&this.sees(p,q.x,q.z,q.id,bodies);}
  // Classify the projected hull and turret. Only send a pose when at least
  // one sample is exposed. Firing can extend the sector, never pierce a wall.
  exposure(p,q,bodies,flash=false){
    if(!p||p===q)return 1;
    if(!Number.isFinite(p.x))return 0;
    const dx=q.x-p.x,dz=q.z-p.z,d=Math.hypot(dx,dz)||.001;
    if(!flash&&d>VIEW_RANGE)return 0;
    const y=p.y+this.pivot;
    const open=(side,h)=>{
      const x=q.x+dz/d*side,z=q.z-dx/d*side;
      if(!flash&&!withinView(p.yaw,x-p.x,z-p.z,p.viewAim))return false;
      const length=Math.hypot(x-p.x,z-p.z);
      if(viewBehindBodies(p,Math.atan2(x-p.x,z-p.z),length,y,bodies,q.id)<length-.08)return false;
      return this.map.ray(p.x,y,p.z,x,q.y+h,z)===null;
    };
    const center=open(0,1.25);
    for(const [side,h] of hullSamples)if(open(side,h)!==center)return center?2:3;
    return center?1:0;
  }
  aimAndFire(p,now,dt){
    const weapon=aimBattleTank(this,p,dt);
    const stopped=Math.hypot(p.vx,p.vz)<.35&&!p.air&&!p.move&&!p.joy&&!p.turn;
    p.stability=stopped?Math.min(1,p.stability+dt*(p.hb?5:2.8)):0;

    if(p.brain&&p.fire){
      const q=this.players.get(p.brain.target?.id);
      if(!q?.hp||!this.visible(p,q))p.fire=false;
    }
    const firing=(p.fire||p.queuedUntil>now)&&now>=p.swapUntil;
    p.spin=clamp(p.spin+(firing&&!p.hot&&p.weapon===0?2.4:-1.2)*dt,0,1);
    p.heat=Math.max(0,p.heat-dt*.38);
    if(p.hot&&p.heat<.3)p.hot=false;
    if(this.phase==='waiting'&&!p.ammo[p.weapon]&&now>=p.nextShot[p.weapon]) p.ammo[p.weapon]=weapon.capacity;
    if(firing&&p.ammo[p.weapon]&&now>=p.nextShot[p.weapon]){
      if(p.weapon===0&&p.spin>.92&&!p.hot){
        p.queuedUntil=0;p.nextShot[0]=now+1000/weapon.rate; p.ammo[0]--;p.heat=Math.min(1,p.heat+weapon.heat);p.hot=p.heat>=1;
        this.fire(p,weapon,now,0);
      }else if(p.weapon===1){
        p.queuedUntil=0;p.nextShot[1]=now+weapon.reload*(p.upgrade==="load"?800:1000);p.ammo[1]--;this.fire(p,weapon,now,1);
      }else if(p.weapon===2&&!p.salvo){
        p.queuedUntil=0;p.nextShot[2]=now+weapon.reload*1000;p.salvo=Math.min(weapon.count,p.ammo[2]);p.salvoAt=now;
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
    p.lastShot=now;p.fired++;
    p.shotFlash={x:p.x,z:p.z,time:now};
    const mega=weapon===1&&p.mega;
    if(mega)p.mega=false;
    const pivot=this.duel?[0,this.pivot,1.5]:this.map.meta.pivot;
    const muzzle=this.duel?[0,this.pivot,4.6]:this.map.meta.muzzles[weapon===0?0:1];
    const reach=weapon===2?1:muzzle[2];
    const x=p.x+sin*reach,z=p.z+cos*reach,y=p.y+(weapon===2?2.4:muzzle[1]+(reach-pivot[2])*up);
    if(this.botCount)this.noises.push({x,y,z,owner:p.id,time:now,range:this.duel?65:[35,50,55][weapon]});
    this.launches.push({owner:p.id,weapon,x,y,z,dx:dir.x,dy:dir.y,dz:dir.z});
    if(weapon!==2&&!this.duel){
      const muzzleY=p.y+pivot[1], hit=this.map.ray(p.x,muzzleY,p.z,x,y,z);
      if(hit!==null){
        const t=hit/(Math.hypot(x-p.x,y-muzzleY,z-p.z)||1);
        const px=p.x+(x-p.x)*t,py=muzzleY+(y-muzzleY)*t,pz=p.z+(z-p.z)*t;
        const {nx,ny,nz,x:cx,y:cy,z:cz}=this.map.trace;
        if(mega){
          this.megaBlast({x:px-sin*.12,y:py,z:pz-cos*.12,owner:p.id},now);
          return;
        }
        this.recordImpact({x:px,y:py,z:pz,weapon,nx,ny,nz,kind:this.map.hardness(this.map.get(cx,cy,cz))>=2?'hard':'soft'},now);
        this.map.impact(px,py,pz,w.radius);
        return;
      }
    }
    if(weapon===1){
      p.vx-=dir.x*1.4;p.vz-=dir.z*1.4;p.bodyPitchV-=1.7*Math.cos(p.yaw-p.h);p.rollV-=1.7*Math.sin(p.yaw-p.h)*.8;
    }
    const shot={mega,id:randomUUID(),fired:now,owner:p.id,team:p.team,weapon,x,y,z,vx:dir.x*w.speed,vy:dir.y*w.speed,
      vz:dir.z*w.speed,speed:w.speed,end:now+w.life*1000};
    if(this.duel){
      // Include targets between the turret and the end of the long barrel.
      shot.x=p.x;shot.y=p.y+this.pivot;shot.z=p.z;
      shot.insideBarrel=true;
      if(!this.projectile(shot,now,reach/w.speed))return;
      shot.insideBarrel=false;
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
      const level=map.height(s.x+ux*d,s.z+uz*d);
      if(s.y+uy*d<=level){ hit=uy<0?clamp((level-s.y)/uy,d-stride,d):d; kind='ground'; nx=0;ny=1;nz=0;break; }
    }
    const crossed=this.duel&&!s.mega?[]:null;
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
        this.credit(s);this.damage(q,duelDamage(q.h,ux,uz),now,this.scores.get(s.owner),{x:ux,z:uz,weapon:s.weapon});
        this.recordImpact({x:s.x+ux*d,y:s.y+uy*d,z:s.z+uz*d,weapon:1,kind:'rail',tank:q.id,nx:-ux,ny:-uy,nz:-uz},now);
        if(s.pierced.size===2){travel=d;stop=true;break;}
      }
      if(!s.insideBarrel)this.beams.push({id:s.skipped?s.id+"-skip":s.id,x:s.x,y:s.y,z:s.z,dx:ux*travel,dy:uy*travel,dz:uz*travel});
      if(stop)hit=travel;
    }
    map.meta.panes.forEach((pane,i)=>{
      if(!map.panes.has(i)&&paneDistance(pane,s.x,s.y,s.z,dx,dy,dz)*len<=Math.min(hit,len))map.panes.add(i);
    });
    if(stop)return false;
    if(s.mega&&hit<=len){
      const travel=Math.max(0,hit-.08);
      s.x+=ux*travel;s.y+=uy*travel;s.z+=uz*travel;
      this.megaBlast(s,now);
      return false;
    }
    if(target){
      this.credit(s);this.damage(target,w.damage,now,this.scores.get(s.owner),{x:ux,z:uz,weapon:s.weapon});
      if(target.hp&&s.weapon!==0){target.vx+=ux*1.4;target.vz+=uz*1.4;}
      kind='hard';nx=-ux;ny=-uy;nz=-uz;
    }
    const advance=hit===voxel?hit+1e-5:Math.min(hit,len);
    s.x+=ux*advance;s.y+=uy*advance;s.z+=uz*advance;
    if(hit<=len){
      if(kind==='ground'){
        s.y=map.height(s.x,s.z);
        if(this.duel&&!s.skipped&&!s.insideBarrel&&skipGround(uy)&&
          !map.meta.water.some(([a,b,c,d])=>s.x>a&&s.x<c&&s.z>b&&s.z<d)&&
          !(map.district==='auto'&&inPuddle(s.x,s.z))){
          this.recordImpact({x:s.x,y:s.y,z:s.z,weapon:1,kind:'skip',nx,ny,nz},now);
          s.skipped=true;s.vy=-s.vy;s.y+=.025;
          const remaining=dt*(1-hit/len);
          return remaining<1e-7||this.projectile(s,now,remaining);
        }
      }
      this.recordImpact({x:s.x,y:s.y,z:s.z,weapon:s.weapon,kind,nx,ny,nz,tank:target?.id,wreck:wreck?.id},now);
      if(!target||s.weapon!==0)map.impact(s.x,s.y,s.z,w.radius);
      return false;
    }
    return s.x>=0&&s.x<map.size&&s.z>=0&&s.z<map.size;
  }
  tick(now,dt){
    if(!this.players.size) return;
    if(this.countdown&&now>=this.countdown){this.dismiss();this.start(now);}
    this.now=now;
    if(this.botCount&&this.practiceReady){
      this.noises=this.noises.filter(e=>now-e.time<=180);
      const human=[...this.players.values()].find(q=>!q.brain);
      for(const p of this.players.values())if(p.brain)p.brain.tick(this,p,now,human.skill??1);
    }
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
        else this.practice();
      }
      return;
    }
    if(this.deadline&&now>=this.deadline){this.finish(now);return;}
    for(const p of this.players.values()){
      if(!p.hp){if(p.requested&&now>=(p.spawnRetry||0))this.spawn(p);continue;}
      if(now-p.inputAt>(p.ack?250:600)){p.queuedUntil=p.salvo=p.move=p.turn=0;p.joy=null;p.aiming=p.hb=p.fire=false;}
      p.boost=now<p.boostEnd;
      if(now>=p.shieldEnd)p.shield=0;
      this.moveTank(p,now,dt);
      this.leaveTrack(p,now);
      if(p.hp)this.aimAndFire(p,now,dt);
    }
    if(!this.countdown)this.updateBonuses(now);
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
  snapshot(now,viewer,lastImpact=0){
    const own=this.players.get(viewer),bodies=this.sightBodies();
    const killer=own&&!own.hp?this.players.get(own.spectate):null;
    const eye=Number.isFinite(killer?.x)?killer:own;
    const firing=new Set();
    const lights=[];
    for(const p of this.players.values()){
      if(p===eye||!p.hp||!p.shotFlash||now-p.shotFlash.time>=400)continue;
      lights.push(p.shotFlash);
      if(Math.hypot(p.x-p.shotFlash.x,p.z-p.shotFlash.z)<=4)firing.add(p.id);
    }
    const flashes=this.impacts.filter(e=>e.weapon&&e.kind!=='rail'&&e.kind!=='skip'&&now-e.time<400).slice(-8);
    const seen=(x,z,except)=>!eye||Number.isFinite(eye.x)&&this.sees(eye,x,z,except,bodies);
    const impacts=[];
    for(const e of this.impacts){
      if(e.id<=lastImpact)continue;
      if(seen(e.x,e.z,e.kind==='wreck'?e.wreck:undefined))impacts.push(e);
      else if(flashes.includes(e)){
        const {id,time,x,y,z,weapon,kind}=e;
        impacts.push({id,time,x,y,z,weapon,kind,remote:true});
      }
    }
    return {mode:this.mode,match:this.match,district:this.district,time:now,phase:this.phase,
      starting:this.countdown?Math.ceil((this.countdown-now)/1000):undefined,
      engines:hear(this,own,now),tracks:this.collectTracks(own,now,bodies),
      flashes:lights.concat(flashes.map(({x,z,time})=>({x,z,time}))).slice(0,8),
      launches:this.launches.filter(e=>e.owner===eye?.id||firing.has(e.owner)||seen(e.x,e.z,e.owner)),
      beams:this.beams.filter(e=>seen(e.x+e.dx*.5,e.z+e.dz*.5)),
      left:Math.max(0,this.deadline-now),result:this.result,panes:[...this.map.panes],
      bonuses:this.bonuses.filter(b=>seen(b.x,b.z)),
      scrap:this.scrap.filter(item=>seen(item.x,item.z)),
      killFeed:this.killFeed.filter(e=>now-e.time<5400),
      players:[...this.players.values()].map(p=>{
        const {id,name,slot,team,x,y,z,h,yaw,hp,kills,vx,yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin}=p;
        const stats={id,name,bot:p.brain?true:undefined,team,kills,deaths:p.deaths,profile:p.profile};
        if(!Number.isFinite(x)||(!hp&&p!==own&&p!==eye))return {...stats,hidden:true};
        const exposure=p===own?1:this.exposure(eye,p,bodies,firing.has(id));
        if(!exposure)return {...stats,hidden:true};
        return {...stats,cover:exposure>1?exposure:undefined,lit:exposure>1&&firing.has(id)||undefined,ramYaw:p.ramYaw||undefined,mega:p.mega||undefined,
          spawnAt:p.spawnAt!=null&&now-p.spawnAt<850?p.spawnAt:undefined,
          pickup:p.pickup&&now-p.pickup.time<400?p.pickup:undefined,
          barrel:p.heat>0?Math.ceil(p.heat*100)*(p.hot?-1:1):undefined,
          repairAt:p.repairAt!=null&&now-p.repairAt<950?p.repairAt:undefined,
          upgradeAt:p.upgradeAt!=null&&now-p.upgradeAt<850?p.upgradeAt:undefined,
          shield:p.shield||undefined,boost:p.boost||undefined,upgrade:p.upgrade||undefined,viewAim:p.viewAim,slot,x,y,z,h,yaw,hp,vx,vy:yV,vz,pitch,bodyPitch,roll,steer,weapon,lastMain,spin,
          hitAt:p.hitAt!=null&&now-p.hitAt<200?p.hitAt:undefined,
          ammunition:p.ammo?.[weapon],spread:shotSpread(p,weapon)};
      }),
      pilot:own&&{mega:own.mega||undefined,shieldEnd:own.shield?own.shieldEnd:undefined,boostEnd:own.boost?own.boostEnd:undefined,watch:eye!==own?eye.id:undefined,warning:this.threatened(own,bodies,now)||undefined,confirms:own.confirms,
        crash:own.crash&&now-own.crash.time<250?own.crash:undefined,motion:own.hp&&own.ack?[own.ack,own.jyaw,+own.joyRev,+own.air,+own.wet,own.bodyPitchV,own.rollV,own.previousSpeed,own.acceleration,own.fastTime,own.aimKick,own.pitchKick]:undefined,
        following:own.following,lastShot:own.lastShot,weapon:own.weapon,ammo:own.ammo,heat:own.heat,hot:own.weapon===0&&own.hot,spin:own.spin,death:own.death,hits:own.hits?.length?own.hits:undefined,
        requested:own.requested,stability:own.stability,
        reload:Math.max(0,own.nextShot?.[own.weapon]-now)||0,swap:Math.max(0,own.swapUntil-now)||0,salvo:own.salvo},
      wrecks:this.wrecks.filter(w=>w.pilot===eye?.id||seen(w.x,w.z,w.id)),
      impacts,
      shots:this.shots.filter(s=>seen(s.x,s.z))
        .map(({id,owner,x,y,z,vx,vy,vz,weapon})=>({id,owner,x,y,z,vx,vy,vz,weapon}))};
  }
}
