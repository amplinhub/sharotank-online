import {carveRam,voxelContacts} from '../lib/voxel-hit.js';
import {needleOverlap} from '../lib/feel.js';
import {clamp,wrapA} from '../lib/drive.js';
import {moveBattleTank,aimBattleTank,ramTanks} from '../lib/battle-motion.js';
import {IGLA_HEIGHT,WRECK_SOLID} from '../lib/battle-rules.js';

const axes=['x','z','y','h','yaw','pitch','bodyPitch','roll'];
const delta=(a,b,k)=>k==='h'||k==='yaw'?wrapA(a[k]-b[k]):a[k]-b[k];

function step(arena,p,input,dt){
  if(dt<=0)return;
  const j=input.joy;
  Object.assign(p,{move:input.move,turn:input.turn,hb:input.hb,aiming:input.aiming,
    joy:j?{x:j.x,y:j.y,m:clamp(j.magnitude,0,1)}:null,aimYaw:input.yaw,
    range:clamp(input.range,3,120),aimHeight:input.height});
  if(p.aiming){p.fastTime=0;p.following=false;}
  moveBattleTank(arena,p,0,dt);
  // A stationary pilot can also be rammed. Advance nearby visible hulls
  // for a bounded interval without moving the rendered opponents.
  const ahead=Math.min(dt,arena.remaining);
  arena.remaining-=ahead;
  if(ahead>0)for(const q of arena.near){
    const x=q.x+q.vx*ahead,z=q.z+q.vz*ahead;
    if(!arena.passable(x,z,q.h))continue;
    if(arena.duel?needleOverlap(x,z,q.h,p):(p.x-x)**2+(p.z-z)**2<5.76){
      ramTanks(arena,p,q,0);
    }else {q.x=x;q.z=z;}
  }
  aimBattleTank(arena,p,dt);
}

// Each local frame belongs to the next numbered input sent to the server.
// Rebuild only on receipt, never replay sound, firing, loot or voxel damage.
export class LocalMotion {
  constructor(){this.seq=0;this.reset();}
  reset(){
    this.history=[];this.pose=this.base=this.offset=null;
  }
  accept(state,self,map){
    const data=state.pilot?.motion;
    if(!self?.hp||!map||!data||state.phase==='result'){this.reset();return;}
    map.beginReplay?.();
    const [ack,jyaw,joyRev,air,wet,bodyPitchV,rollV,previousSpeed,acceleration,fastTime,aimKick,pitchKick]=data;
    // Impulses must never mutate snapshots used for remote interpolation.
    const live=state.players.filter(q=>q.hp&&!q.hidden&&q.id!==self.id).map(q=>({...q}));
    const bodies=live.concat(state.wrecks.filter(q=>state.time-q.death<WRECK_SOLID));
    const duel=state.mode==='duel';
    const near=live.filter(q=>(q.x-self.x)**2+(q.z-self.z)**2<144);
    const arena=this.arena={map,duel,near,remaining:.15,pivot:duel?IGLA_HEIGHT:2,
      passable:(x,z,h)=>x>=1.6&&z>=1.6&&x<=map.size-1.6&&z<=map.size-1.6&&!map.contacts(x,z,h),
      contactTank:(p,x,z)=>live.find(q=>duel?needleOverlap(x,z,p.h,q):(q.x-x)**2+(q.z-z)**2<5.76),
      clearOfTanks:(p,x,z,h=p.h)=>!bodies.some(q=>duel?needleOverlap(x,z,h,q):(q.x-x)**2+(q.z-z)**2<5.76)};
    const p={...self,yV:self.vy,jyaw,joyRev,air,wet,bodyPitchV,rollV,previousSpeed,acceleration,fastTime,aimKick,pitchKick,following:state.pilot.following};
    this.history=this.history.filter(f=>f.seq>ack);
    for(const f of this.history)step(arena,p,f.input,f.dt);
    const prev=this.base;
    this.base=p;
    if(!prev){this.pose={...p};return;}
    const distance=Math.hypot(prev.x-p.x,prev.z-p.z);
    if(distance>2){this.offset=null;return;}
    // Preserve the displacement of this frame. Only ease out the server correction.
    const err=this.offset??={};
    for(const k of axes)err[k]=(err[k]||0)+delta(prev,p,k);
    if(Math.hypot(err.x,err.z)>2)this.offset=null;
    this.tau=distance<.05 ? .07 : .095;
  }
  frame(input,dt){
    if(!this.base)return null;
    const p=this.base;
    dt=Math.min(.05,dt);
    this.history.push({seq:this.seq+1,dt,input});
    if(this.history.length>90)this.history.shift();
    step(this.arena,p,input,dt);
    const view=this.pose={...p};
    if(this.offset){
      const decay=Math.exp(-dt/this.tau);
      for(const k of axes)view[k]+=this.offset[k]*=decay;
      if(!this.arena.passable(view.x,view.z,view.h)||!this.arena.clearOfTanks(p,view.x,view.z,view.h)){
        // Keep the tangent component when a correction would cross a wall.
        const fits=(x,z,h)=>this.arena.passable(x,z,h)&&this.arena.clearOfTanks(p,x,z,h);
        view.h=p.h;this.offset.h=0;
        if(!fits(view.x,view.z,p.h)){
          if(fits(view.x,p.z,p.h)){view.z=p.z;this.offset.z=0;}
          else if(fits(p.x,view.z,p.h)){view.x=p.x;this.offset.x=0;}
          else {view.x=p.x;view.z=p.z;this.offset.x=this.offset.z=0;}
        }
      }
    }
    return view;
  }
}

// Temporary contact grid for unacknowledged inputs. Never edit rendered voxels.
export function predictedGrid({size,district,height,water,step,foot,get,index,hardness}){
  const removed=new Set(),scratch=[];
  const read=(x,y,z)=>removed.size&&removed.has(index(x,y,z))?0:get(x,y,z);
  const remove=(x,y,z)=>removed.add(index(x,y,z));
  return {size,district,height,meta:{water},step,scratch,
    beginReplay(){removed.clear();},
    contacts:(x,z,h)=>voxelContacts(x,z,scratch,h,foot,step,read),
    ram(x,z,h,power){
      // moveBattleTank just populated scratch for this contact.
      let count=0;
      for(let i=0;i<scratch.length;i+=6){
        if(hardness(scratch[i+3])>power)continue;
        count++;
        carveRam(read,remove,hardness,step,scratch[i],scratch[i+1],scratch[i+2],power);
      }
      return {count,hardSum:0};
    }};
}
