import { randomUUID } from 'node:crypto';

import {BASE_DRIVE,BASE_ENGINE,BASE_RELOAD,CANNON,CANNON_DAMAGE,applyGravity,driveTank,gunPitch,spreadDirection,solvePitch,turretYaw} from '../src/lib/drive.js';
import {WestMap,westMetadata} from './west-map.mjs';

const streets=[[6,40],[74,40],[40,6],[40,74]];
export const modes = ['ffa', 'teams', 'siege'];
const corners = [[-21,-21],[21,21],[-21,21],[21,-21]];
const cover = [[-11,-8],[11,8],[-11,8],[11,-8],[0,-15],[0,15]];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

export class Arena {
  constructor(mode, onResult = () => {}) {
    this.mode = mode;
    this.onResult = onResult;
    this.players = new Map();
    this.reset();
  }
  reset() {
    this.match = randomUUID();
    this.phase = 'waiting';
    this.deadline = 0;
    this.result = null;
    this.wave = this.remaining = this.nextSpawn = 0;
    this.enemies = [];
    this.shots = [];
    this.map=this.mode==='ffa'?new WestMap():null;
    this.walls = (this.map?[]:cover).map(([x,z],id) => ({id,x,z,hp:90}));
    this.scores = new Map();
    for (const p of this.players.values()) {
      Object.assign(p,{kills:0,credits:0,boost:0});
      this.spawn(p);
      this.scores.set(p.id,p);
    }
  }
  join(id,name,now) {
    if (this.players.size >= 4) return false;
    const occupied = new Set([...this.players.values()].map(p=>p.slot));
    const slot = corners.findIndex((_,i)=>!occupied.has(i));
    const p = {id,name,slot,team:slot%2,kills:0,credits:0,boost:0};
    this.spawn(p);
    this.players.set(id,p);
    this.scores.set(id,p);
    this.start(now);
    return true;
  }
  spawn(p) {
    let [x,z] = (this.map?streets:corners)[p.slot];
    const center=this.map?40:0;
    const heading=Math.atan2(center-x,center-z);
    for (const offset of [0,4,8,12,16]) {
      const candidate=x+Math.sign(center-x)*offset;
      const nextZ=this.map && x===center ? z+Math.sign(center-z)*offset : z;
      if (this.clearOfTanks(p,candidate,nextZ) && this.passable(candidate,nextZ,heading)) { x=candidate; z=nextZ; break; }
    }
    Object.assign(p,{x,z,h:heading,yaw:heading,vx:0,vz:0,steer:0,jyaw:0,range:24,pitch:0,aimYaw:heading,hp:100,
      move:0,turn:0,joy:null,joyRev:false,hb:false,fire:false,shotAt:0,inputAt:0,reviveAt:0,speed:0});
  }
  start(now) {
    if (this.phase !== 'waiting') return;
    if (this.mode !== 'siege' && this.players.size < 2) return;
    if (this.mode === 'teams' && new Set([...this.players.values()].map(p=>p.team)).size<2) return;
    this.phase = 'playing';
    this.deadline = this.mode === 'siege' ? 0 : now+300000;
  }
  leave(id) {
    this.players.delete(id);
    if (!this.players.size) this.reset();
  }
  input(id,m,now) {
    const p = this.players.get(id);
    if (!p || !p.hp || this.phase !== 'playing' || m.match !== this.match) return;
    if (m.t === 'buy' && this.mode === 'siege' && p.credits >= 3 && m.seq > (p.purchaseSeq||0)) {
      if (!['repair','power'].includes(m.item) || (m.item==='repair' && p.hp===100)) return;
      p.purchaseSeq = m.seq;
      p.credits -= 3;
      if (m.item === 'repair') p.hp = Math.min(100,p.hp+60);
      else p.boost = now+15000;
    }
    if (m.t==='input' && Number.isFinite(m.range)) p.range=clamp(m.range,3,120);
    if (m.t !== 'input' || ![m.move,m.turn,m.yaw].every(Number.isFinite)) return;
    if(this.map){
      const {x,y,magnitude}=m.joy||{};
      const length=Math.hypot(x,y);
      p.joy=Number.isFinite(length)&&length>0&&Number.isFinite(magnitude)
        ?{x:x/Math.max(1,length),y:y/Math.max(1,length),m:clamp(magnitude,0,1)}:null;
      p.hb=m.hb===true;
    }
    Object.assign(p,{move:clamp(m.move,-1,1),turn:clamp(m.turn,-1,1),[this.map?'aimYaw':'yaw']:m.yaw%(2*Math.PI),fire:m.fire===true,inputAt:now});
  }
  clearOfTanks(p,x,z) {
    return ![...this.players.values()].some(q=>q!==p && q.hp>0 && Math.hypot(q.x-x,q.z-z)<2.4);
  }
  passable(x,z,h=0) {
    if(this.map) return this.map.clear(x,z,h);
    return Math.abs(x)<24 && Math.abs(z)<24 && !this.walls.some(w=>w.hp>0 && Math.abs(w.x-x)<2.5 && Math.abs(w.z-z)<2.5);
  }
  finish(now) {
    this.phase = 'result';
    this.deadline = now+10000;
    const rows = [...this.scores.values()].map(({id,name,kills,team})=>({id,name,kills,team}));
    let leaders;
    if (this.mode==='teams') {
      const sums=[0,0];
      for (const p of rows) sums[p.team]+=p.kills;
      leaders=sums[0]===sums[1]?['Синие','Красные']:[sums[0]>sums[1]?'Синие':'Красные'];
    } else {
      const high=Math.max(...rows.map(p=>p.kills));
      leaders=rows.filter(p=>p.kills===high).map(p=>p.name);
    }
    this.result={match:this.match,rows,leaders};
    if (this.mode==='ffa') this.onResult(this.result);
  }
  tickBaseTank(p,now,dt){
    const drive=driveTank(p,{throttle:p.move,steer:p.turn,hb:p.hb,joy:p.joy},dt,BASE_DRIVE,BASE_ENGINE.speed,BASE_ENGINE.accel,
      false,1,h=>this.map.contacts(p.x,p.z,h));
    p.speed=drive.vF;
    let nextX=p.x+p.vx*dt,nextZ=p.z+p.vz*dt;
    const speed=Math.hypot(p.vx,p.vz);
    if(speed>2.5&&this.clearOfTanks(p,nextX,nextZ)){
      const {count,hardSum}=this.map.ram(nextX,nextZ,p.h,speed*.6);
      if(count){
        const slow=Math.pow(.5,dt*count*.8);
        p.vx*=slow; p.vz*=slow;
        nextX=p.x+p.vx*dt; nextZ=p.z+p.vz*dt;
        p.hp=Math.max(0,p.hp-hardSum*.005);
        if(!p.hp){ p.reviveAt=now+3000; return; }
      }
    }
    if(this.passable(nextX,p.z,p.h)&&this.clearOfTanks(p,nextX,p.z)) p.x=nextX; else p.vx*= -.12;
    if(this.passable(p.x,nextZ,p.h)&&this.clearOfTanks(p,p.x,nextZ)) p.z=nextZ; else p.vz*= -.12;
    p.yaw=turretYaw(p.yaw,p.aimYaw,2.4,dt);
    const {pivot,muzzle}=westMetadata;
    const target=solvePitch(0,pivot[1],0,0,1,p.range,CANNON);
    p.pitch=gunPitch(p.pitch,target,-.32,dt);
    if(!p.fire || now<p.shotAt) return;
    p.shotAt=now+1000*BASE_RELOAD;
    const sin=Math.sin(p.yaw),cos=Math.cos(p.yaw),forward=Math.cos(p.pitch),up=Math.sin(p.pitch);
    const dir={x:sin*forward,y:up,z:cos*forward};
    const barrel=muzzle[2]-pivot[2];
    const reach=pivot[2]+barrel*forward;
    let x=p.x+sin*reach,z=p.z+cos*reach,y=pivot[1]+barrel*up;
    // A gun pointing through cover hits the first solid voxel along its barrel.
    for(let i=1;i<=16;i++){
      const t=i/16,bx=p.x+(x-p.x)*t,bz=p.z+(z-p.z)*t,by=pivot[1]+(y-pivot[1])*t;
      if(this.map.solid(bx,by,bz)){this.map.impact(bx,by,bz);return;}
    }
    spreadDirection(dir,CANNON.spread);
    p.vx-=dir.x*1.4; p.vz-=dir.z*1.4;
    this.shots.push({id:randomUUID(),owner:p.id,x,y,z,vx:dir.x*CANNON.speed,vy:dir.y*CANNON.speed,
      vz:dir.z*CANNON.speed,damage:CANNON_DAMAGE,end:now+3500});
  }
  tick(now,dt) {
    if (this.phase==='result' && now>=this.deadline) { this.reset(); this.start(now); }
    if (this.phase!=='playing') return;
    if (this.deadline && now>=this.deadline) { this.finish(now); return; }
    for (const p of this.players.values()) {
      if (!p.hp) {
        if (this.mode==='siege') {
          const aider=[...this.players.values()].find(a=>a.hp>0 && Math.abs(a.speed)<.4 && distance(a,p)<4);
          if (!aider) p.reviveAt=0;
          else if (!p.reviveAt) p.reviveAt=now+3000;
          else if (now>=p.reviveAt) { p.hp=30; p.fire=false; p.reviveAt=0; }
        }
        if (this.mode!=='siege' && now>=p.reviveAt) this.spawn(p);
        continue;
      }
      if (now-p.inputAt>600) { p.move=p.turn=0; p.joy=null; p.hb=p.fire=false; }
      if(this.map){ this.tickBaseTank(p,now,dt); continue; }
      p.h += p.turn*2.5*dt;
      p.speed += (p.move*8-p.speed)*Math.min(1,dt*5);
      const x=p.x+Math.sin(p.h)*p.speed*dt, z=p.z+Math.cos(p.h)*p.speed*dt;
      if (this.passable(x,p.z) && this.clearOfTanks(p,x,p.z)) p.x=x;
      if (this.passable(p.x,z) && this.clearOfTanks(p,p.x,z)) p.z=z;
      if (p.fire && now>=p.shotAt) {
        p.shotAt=now+450;
        this.shots.push({id:randomUUID(),owner:p.id,x:p.x,z:p.z,yaw:p.yaw,damage:p.boost>now?50:25,end:now+2200});
      }
    }
    if (this.mode==='siege') this.tickEnemies(now,dt);
    this.shots=this.shots.filter(s=>{
      if (now>=s.end) return false;
      const shooter=this.scores.get(s.owner);
      const steps=this.map?Math.max(1,Math.ceil(CANNON.speed*dt/.24)):3;
      if(this.map) applyGravity(s,CANNON.g,dt);
      for (let i=0;i<steps;i++) {
        if(this.map){
          s.x+=s.vx*dt/steps; s.y+=s.vy*dt/steps; s.z+=s.vz*dt/steps;
          if(s.x<0||s.x>=80||s.z<0||s.z>=80||s.y<0) return false;
          if(this.map.solid(s.x,s.y,s.z)){ this.map.impact(s.x,s.y,s.z); return false; }
          if(s.y>2.6) continue;
        } else {
        s.x+=Math.sin(s.yaw)*32*dt/3; s.z+=Math.cos(s.yaw)*32*dt/3;
        if (Math.abs(s.x)>25 || Math.abs(s.z)>25) return false;
        const wall=this.walls.find(w=>w.hp>0 && Math.abs(w.x-s.x)<1.6 && Math.abs(w.z-s.z)<1.6);
        if (wall) { wall.hp=Math.max(0,wall.hp-s.damage); return false; }
        }
        const targets=this.mode==='siege'?[...this.enemies,...this.players.values()]:this.players.values();
        for (const t of targets) {
          if (!t.hp || t.id===s.owner || (this.mode==='teams' && t.team===shooter.team) || distance(t,s)>1.5) continue;
          t.hp=Math.max(0,t.hp-s.damage);
          if (!t.hp) {
            if (this.mode!=='siege' || !this.players.has(t.id)) { shooter.kills++; shooter.credits++; }
            t.reviveAt=this.mode==='siege'?0:now+3000;
          }
          return false;
        }
      }
      return true;
    });
  }
  tickEnemies(now,dt) {
    this.enemies=this.enemies.filter(e=>e.hp>0);
    const alive=[...this.players.values()].filter(p=>p.hp>0);
    if (!alive.length) { this.finish(now); return; }
    if (!this.enemies.length && !this.remaining) { this.wave++; this.remaining=2+this.wave*2; }
    if (this.remaining && this.enemies.length<24 && now>=this.nextSpawn) {
      const [x,z]=corners[(this.wave+this.remaining)%4];
      this.enemies.push({id:randomUUID(),x:x*1.1,z:z*1.1,h:0,hp:50,hitAt:now+1200});
      this.remaining--; this.nextSpawn=now+650;
    }
    for (const e of this.enemies) {
      const target=alive.reduce((a,b)=>distance(a,e)<distance(b,e)?a:b);
      e.h=Math.atan2(target.x-e.x,target.z-e.z);
      if (distance(e,target)>1.5) {
        const x=e.x+Math.sin(e.h)*2.8*dt,z=e.z+Math.cos(e.h)*2.8*dt;
        if (this.passable(x,e.z)) e.x=x;
        if (this.passable(e.x,z)) e.z=z;
        const obstruction=this.walls.find(w=>w.hp>0 && Math.abs(w.x-x)<2.5 && Math.abs(w.z-z)<2.5);
        if (obstruction && now>=e.hitAt) { obstruction.hp=Math.max(0,obstruction.hp-15); e.hitAt=now+600; }
      } else if (now>=e.hitAt) { target.hp=Math.max(0,target.hp-12); e.hitAt=now+900; }
    }
  }
  visible(observer,p) {
    if (!observer || this.mode==='siege' || !observer.hp || p.id===observer.id ||
        (this.mode==='teams' && p.team===observer.team)) return true;
    const dx=p.x-observer.x,dz=p.z-observer.z,len=Math.hypot(dx,dz);
    if (dx*Math.sin(observer.yaw)+dz*Math.cos(observer.yaw)<len*Math.SQRT1_2) return false;
    const steps=Math.ceil(len/.8);
    for (let i=1;i<steps;i++) {
      const x=observer.x+dx*i/steps,z=observer.z+dz*i/steps;
      if (this.map?.solid(x,1.5,z) || this.walls.some(w=>w.hp>0 && Math.abs(x-w.x)<1.6 && Math.abs(z-w.z)<1.6)) return false;
    }
    return true;
  }
  snapshot(now,viewer) {
    return {mode:this.mode,match:this.match,phase:this.phase,left:Math.max(0,this.deadline-now),result:this.result,wave:this.wave,
      players:[...this.players.values()].map(({id,name,slot,team,x,z,h,yaw,hp,kills,credits,vx,vz,pitch,steer})=>this.visible(this.players.get(viewer),{id,team,x,z})?{id,name,slot,team,x,z,h,yaw,hp,kills,credits,vx,vz,pitch,steer}:{id,name,team,kills,hidden:true}),
      enemies:this.enemies,shots:this.shots,walls:this.walls};
  }
}
