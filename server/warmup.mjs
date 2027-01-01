import {clamp,wrapA} from '../src/lib/drive.js';
import {BATTLE_WEAPONS,DUEL_GUN,RESPAWN_DELAY} from '../src/lib/battle-rules.js';
import {hear,obstruction} from './match-audio.mjs';

const dist=(p,q)=>Math.hypot(q.x-p.x,q.z-p.z);
const angle=(p,q)=>Math.atan2(q.x-p.x,q.z-p.z);
const offset=(p,a,r)=>({x:p.x+Math.sin(a)*r,z:p.z+Math.cos(a)*r});
const styles=[
  {name:'Штурм',range:9,caution:22,flank:.25,pace:1},
  {name:'Тактик',range:20,caution:48,flank:.55,pace:.78},
  {name:'Охотник',range:15,caution:32,flank:1,pace:.96},
  {name:'Снайпер',range:34,caution:42,flank:.36,pace:.72}
];
const levels=[
  {delay:800,jitter:400,error:.40,memory:4000},
  {delay:450,jitter:350,error:.25,memory:7000},
  {delay:250,jitter:250,error:.10,memory:10000}
];
export function adjustSkill(player,win){
  const n=player.streak||0;
  player.streak=win?Math.max(0,n)+1:Math.min(0,n)-1;
  if(player.streak>=3||player.streak<=-2){
    player.skill=clamp((player.skill??1)+Math.sign(player.streak),0,2);
    player.streak=0;
  }
}

// Two-metre grid. Cache static clearance only until the next edit to the map.
// The bounded search may return a partial route. Never jump to a waypoint.
export class Roads {
  constructor(room){
    this.room=room;
    this.n=Math.ceil(room.map.size/2);
    const size=this.n**2;
    this.cache=new Int8Array(size);
    // One reusable indexed heap per room. No linear scan of the frontier,
    // no temporary maps or point objects in the inner search loop.
    this.cost=new Float64Array(size);
    this.prev=new Int32Array(size);
    this.score=new Float64Array(size);
    this.heap=new Int32Array(size);
    this.position=new Int32Array(size);
    this.cell=i=>({x:1+2*(i%this.n),z:1+2*Math.floor(i/this.n)});
    this.index=p=>Math.floor(p.x/2)+this.n*Math.floor(p.z/2);
  }
  clear(i){
    const {map}=this.room;
    if(i<0||i>=this.cache.length)return false;
    if(this.version!==map.removed.length){this.cache.fill(0);this.version=map.removed.length;}
    const {x,z}=this.cell(i);
    if(!this.cache[i]){
      let valid=x>=2&&z>=2&&x<map.size-2&&z<map.size-2;
      for(let a=-1;valid&&a<=1;a++)for(let b=-1;b<=1;b++){
        if(map.solid(x+a*1.35,.5,z+b*1.35)||map.solid(x+a*1.35,1.45,z+b*1.35)){valid=false;break;}
      }
      this.cache[i]=valid?1:-1;
    }
    return this.cache[i]>0;
  }
  offer(i){
    const {heap,position,score}=this;
    let k=position[i];
    if(k<0)k=this.length++;
    while(k){
      const parent=(k-1)>>1,v=heap[parent];
      if(score[v]<=score[i])break;
      heap[k]=v;position[v]=k;k=parent;
    }
    heap[k]=i;position[i]=k;
  }
  pop(){
    const {heap,position,score}=this;
    const first=heap[0],last=heap[--this.length];
    position[first]=-1;
    if(this.length){
      let k=0;
      while(2*k+1<this.length){
        let j=2*k+1;
        if(j+1<this.length&&score[heap[j+1]]<score[heap[j]])j++;
        if(score[heap[j]]>=score[last])break;
        heap[k]=heap[j];position[heap[k]]=k;k=j;
      }
      heap[k]=last;position[last]=k;
    }
    return first;
  }
  route(p,goal,avoid){
    const start=this.index(p),{cost,prev,score,n}=this;
    if(start<0||start>=cost.length)return [];
    cost.fill(Infinity);cost[start]=0;
    this.position.fill(-1);this.length=0;
    const space=this.room,blocked=new Set();
    for(const w of space.wrecks)if(space.sees(p,w.x,w.z,w.id))blocked.add(this.index(w));
    for(const q of space.players.values())if(q!==p&&q.hp&&space.visible(p,q))blocked.add(this.index(q));
    if(avoid!=null)blocked.add(avoid);
    const h=i=>Math.hypot(1+2*(i%n)-goal.x,1+2*Math.floor(i/n)-goal.z);
    score[start]=h(start);this.offer(start);
    let best=start,nearest=score[start];
    for(let count=0;this.length&&count<510;count++){
      const i=this.pop(),distance=h(i);
      if(distance<nearest){best=i;nearest=distance;}
      if(distance<2)break;
      for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
        const j=i+a+b*this.n;
        if((!a&&!b)||j<0||j>=this.cache.length||blocked.has(j)||!this.clear(j))continue;
        if(a&&b&&i!==start&&(!this.clear(i+a)||!this.clear(i+b*this.n)))continue;
        const narrow=this.room.duel&&(!this.clear(j-1)||!this.clear(j+1)||!this.clear(j-this.n)||!this.clear(j+this.n));
        const g=cost[i]+(a&&b?2.83:2)+(narrow?1.4:0);
        if(g>=cost[j])continue;
        cost[j]=g;prev[j]=i;score[j]=g+1.15*h(j);
        this.offer(j);
      }
    }
    const path=[];
    while(best!==start){path.push(this.cell(best));best=prev[best];}
    return path.reverse();
  }
}

// Sound is deliberately quantized. It can turn the camera, never authorize fire.
function listen(room,p,now){
  const engine=hear(room,p,now,.75)?.find(e=>e[2]>=3);
  let sector=engine?.[1];
  for(const e of room.noises){
    if(e.owner===p.id||now-e.time>180)continue;
    const d=dist(p,e);
    if(d>0&&d<e.range*.75*(1-obstruction(room.map,p,e,d)))sector=Math.round(angle(p,e)*8/Math.PI);
  }
  if(sector!=null)return sector*Math.PI/8+(Math.random()-.5)*.4;
}
export const BOT_SIGHT=20;
export class Brain {
  style=styles[Math.floor(Math.random()*styles.length)];
  side=Math.random()<.5?-1:1;
  reset(){
    this.dangerUntil=0;this.waitForShot=0;this.seenShot=null;this.burstEnds=0;
    this.patrol=null;this.contacts=new Map();this.last=this.target=this.sound=this.anchor=this.goal=null;
    this.path=[];this.action='patrol';this.avoid=null;
    this.escapeUntil=this.lookAt=this.thinkAt=this.driveAt=this.planAt=this.commitUntil=this.errorAt=this.patrolAt=0;
  }
  constructor(){this.reset();}
  look(room,p,now,level){
    const bodies=room.sightBodies();
    let best=-Infinity,target=null;
    for(const q of room.players.values()){
      if(p===q)continue;
      if(!q.hp||!room.visible(p,q,bodies)){
        if(q.hp&&dist(p,q)<=BOT_SIGHT&&room.exposure(p,q,bodies))this.dangerUntil=now+350;
        this.contacts.delete(q.id);continue;
      }
      const d=dist(p,q);
      if(!this.contacts.has(q.id)){
        const reaction=level.delay+Math.random()*level.jitter+d*4-Math.min(90,Math.abs(q.speed)*9);
        this.contacts.set(q.id,now+clamp(reaction,250,1300));
      }
      if(now<this.contacts.get(q.id))continue;
      const value=40/(d+5)+(this.target?.id===q.id?1:0)+(100-q.hp)*.009-Math.abs(wrapA(angle(p,q)-p.yaw));
      if(value>best){best=value;target=q;}
    }
    this.target=null;
    if(target){
      const {id,x,y,z,vx,vz,h}=target;
      this.target=this.last={id,x,y,z,vx,vz,h,time:now};
    }else{
      if(this.last&&now-this.last.time>=level.memory)this.last=null;
      const recent=p.hits.at(-1);
      const yaw=recent&&now-recent.time<200?recent.yaw+(Math.random()-.5)*.45:listen(room,p,now);
      if(yaw!==undefined)this.sound={yaw,until:now+1050};
    }
  }
  decide(room,p,now){
    const q=this.target,s=this.style,d=q?dist(p,q):Infinity;
    const range=Math.min(BOT_SIGHT-4,room.duel?s.range+5:s.range);
    const choices=[];
    const add=(action,value,goal)=>choices.push({action,value,goal});
    if(q){
      const dir=angle(q,p);
      add('engage',5+(d<=range+6?2:0),d>range+6?offset(q,dir,range):null);
      if(now<p.nextShot[p.weapon]-320||d<range*.5)
        add('flank',5+s.flank*4+(d<range*.5?2:0),offset(q,dir+this.side*.66,clamp(d,range*.65,range+4)));
      if(p.hp<s.caution||now<p.nextShot[p.weapon]-600){
        let cover,value=-Infinity;
        for(let j=0;j<10;j++){
          const spot=offset(p,dir+(j-5)*.5,j%2?7:11);
          if(!room.passable(spot.x,spot.z,p.h))continue;
          const hidden=room.map.ray(q.x,q.y+room.pivot,q.z,spot.x,p.y+room.pivot,spot.z)!==null;
          const v=(hidden?5:0)+dist(q,spot)*.08-dist(p,spot)*.08;
          if(v>value){value=v;cover=spot;}
        }
        if(cover)add('cover',p.hp<s.caution?10:4+s.caution*.08,cover);
      }
    }else if(this.last){
      const l=this.last,t=Math.min(1,(now-l.time)/1000);
      const at={x:l.x+l.vx*t,z:l.z+l.vz*t};
      add(t===1&&now-l.time>3000?'search':'pursue',5,dist(p,at)<4?offset(at,now/1100,7):at);
    }else if(this.sound?.until>now)add('listen',3,offset(p,this.sound.yaw,10));
    if(!q&&!this.contacts.size&&now>=this.dangerUntil&&!(this.sound?.until>now)){
      let bodies;
      const consider=item=>{
        const d=dist(p,item);
        if(d>BOT_SIGHT||item.expires<=now||now-item.born>=10000)return;
        let need=1;
        switch(item.kind){
          case 'repair': need=(100-p.hp)/25;break;
          case 'ammo':
            need=0;
            for(let i=0;i<p.ammo.length;i++)if(!room.duel||i===1)
              need=Math.max(need,3*(1-p.ammo[i]/BATTLE_WEAPONS[i].capacity));
            break;
          case 'upgrade': if(p.upgrade)return;break;
          case 'mega': if(p.mega)return;break;
          case 'boost': if(p.boostEnd>now)return;break;
          case 'shield': if(p.shield&&p.shieldEnd>now)return;break;
          default:return;
        }
        if(need<=0||!room.sees(p,item.x,item.z,undefined,bodies??=room.sightBodies()))return;
        if(room.map.ray(p.x,p.y+room.pivot,p.z,item.x,room.map.height(item.x,item.z)+.55,item.z)!==null)return;
        add('collect',8+need-d*.18,item);
      };
      for(const item of room.scrap)consider(item);
      for(const item of room.bonuses)consider(item);
    }
    const roads=room.roads;
    if(!this.patrol||now>=this.patrolAt||dist(this.patrol,p)<4){
      // After the opening, patrol the whole district even if the pilot
      // has left the spawn area. No hidden coordinates enter this decision.
      const local=now-room.practiceReady<18000||Math.random()<.35;
      for(let j=0;j<32;j++){
        const i=local&&j<28?roads.index(offset(room.hub,Math.random()*Math.PI*2,Math.random()*29)):Math.floor(Math.random()*roads.cache.length);
        if(!roads.clear(i)||dist(p,roads.cell(i))<6)continue;
        this.patrol=roads.cell(i);this.patrolAt=now+5500;break;
      }
    }
    add('patrol',1,this.patrol);
    const score=c=>c.value+(c.action===this.action&&now<this.commitUntil?1.6:0);
    const winner=choices.reduce((a,b)=>score(a)>score(b)?a:b);
    if(this.action!==winner.action){this.action=winner.action;this.commitUntil=now+800;this.planAt=0;}
    if(winner.action==='collect'&&winner.goal!==this.goal)this.planAt=0;
    this.goal=winner.goal;
    if(!this.goal){this.path=[];this.anchor=null;this.planAt=0;return;}
    if(now>=this.planAt){
      // Let the other pilot finish this tick first. Keep the previous path
      // until next tick without postponing aim, visibility or driving.
      if(roads.plannedAt===now){this.thinkAt=now+1;return;}
      roads.plannedAt=now;
      this.path=roads.route(p,this.goal,this.avoid);this.planAt=now+850;this.avoid=null;
      if(!this.path.length&&this.action==='patrol'){this.patrolAt=0;this.planAt=now+200;}
    }
  }
  steer(room,p,now,level){
    while(this.path.length&&dist(p,this.path[0])<1.65)this.path.shift();
    let next=this.path[0];
    if(!next&&this.goal&&dist(p,this.goal)>2&&dist(p,this.goal)<5)next=this.goal;
    if(this.escapeUntil>now)next=offset(p,this.escapeYaw,5);
    let joy=null;
    if(next){
      if(!this.anchor||dist(this.anchor,p)>1.25)this.anchor={x:p.x,z:p.z,time:now};
      const stuck=now-this.anchor.time;
      let yaw=angle(p,next);
      if(stuck>=3000){
        this.avoid=room.roads.index(next);this.anchor=null;this.planAt=this.patrolAt=0;this.side*=-1;
        this.escapeUntil=now+1000;this.escapeYaw=p.h+(p.joyRev?0:Math.PI)+this.side*.45;
      }else if(stuck>=2000)yaw=p.h+(p.joyRev?0:Math.PI);
      else if(stuck>=1000)yaw+=this.side*.85;
      const ahead=offset(p,yaw,2.7);
      const open=room.passable(ahead.x,ahead.z,yaw);
      joy={x:Math.sin(yaw),y:Math.cos(yaw),magnitude:open?this.style.pace:.52};
    }else this.anchor=null;
    const q=this.target;
    let yaw=this.sound?.until>now?this.sound.yaw:this.last?angle(p,this.last):next?angle(p,next)+Math.sin(now/950)*1.07:p.yaw+.18;
    if(this.action==='collect'&&this.goal)yaw=angle(p,this.goal);
    let weapon=p.weapon,fire=false,range=24,height=p.y+1.25;
    if(q){
      const d=dist(p,q);
      if(now>=this.errorAt){
        this.bias=(Math.random()*2-1)*level.error;// A rushed shot can miss by a hull width even when the turret settles.
        const rushed=Math.random()<.12+level.error*.5;
        const error=rushed?(1.9+Math.random()*1.2)/Math.max(7,d):level.error*.15*Math.random();
        this.miss=(Math.random()<.5?-1:1)*error;
        this.errorAt=now+550+Math.random()*450;
      }
      if(!room.duel&&!p.mega&&!p.salvo&&now>=p.swapUntil){
        weapon=d<(p.weapon===0?12:9)&&!p.hot?0:
          d>12&&d<31&&(p.weapon===2||p.nextShot[1]>now+700&&this.style.flank>.35)&&p.nextShot[2]<=now?2:1;
      }
      const w=room.duel?DUEL_GUN:BATTLE_WEAPONS[weapon];
      const t=d/(weapon===2?35:w.speed)*(1+this.bias);
      const lead={x:q.x+q.vx*t,z:q.z+q.vz*t};
      yaw=angle(p,lead)+this.miss;range=dist(p,lead);height=q.y+1.25;
      if(weapon===1&&d>12&&p.nextShot[1]<=now+300&&this.action==='engage'){joy=null;this.anchor=null;}
      if(p.lastShot!==this.seenShot){
        this.seenShot=p.lastShot;
        if(p.weapon!==0)this.waitForShot=p.nextShot[p.weapon]+80+Math.random()*level.delay;
      }
      if(weapon===0&&now>=this.burstEnds&&now>=this.waitForShot){
        this.burstEnds=now+650+Math.random()*500;
        this.waitForShot=this.burstEnds+220+Math.random()*400;
      }
      const ready=weapon===0?now<this.burstEnds:now>=this.waitForShot;
      fire=ready&&weapon===p.weapon&&Math.abs(wrapA(p.yaw-yaw))<Math.min(.19,1.2/Math.max(1,d))
        &&(weapon!==1||d<12||p.stability>.32||this.action!=='engage')
        &&(weapon!==0||p.heat<.85)&&room.players.get(q.id)?.hp>0&&room.visible(p,room.players.get(q.id))
        &&room.map.sight(p.x,p.y+room.pivot,p.z,lead.x,height,lead.z);
    }
    room.input(p.id,{t:'input',match:room.match,move:0,turn:0,joy,hb:!joy,weapon,
      aiming:true,mouse:true,yaw,range,height,fire},now);
  }
  tick(room,p,now,skill){
    if(!p.hp){
      if(p.death!==null&&!p.requested&&now>=p.death+RESPAWN_DELAY+500){
        this.reset();room.input(p.id,{t:'respawn',match:room.match},now);
      }
      return;
    }
    const level=levels[skill];
    if(now>=this.lookAt){
      const before=this.target;
      this.look(room,p,now,level);this.lookAt=now+100;
      if(before?.id!==this.target?.id)this.thinkAt=this.driveAt=0;
    }
    if(this.action==='collect'&&(this.contacts.size||this.dangerUntil>now||this.sound?.until>now||
      !(room.bonuses.includes(this.goal)||room.scrap.includes(this.goal)))){
      this.thinkAt=this.driveAt=this.planAt=0;
      this.path=[];this.anchor=null;
    }
    if(now>=this.thinkAt){this.thinkAt=now+200;this.decide(room,p,now);}
    if(now>=this.driveAt){this.steer(room,p,now,level);this.driveAt=now+65;}
  }
}

// The simulation always runs at full rate. While the pilot is idle, alternate
// snapshots, but never defer transient events, map catch-up or active combat.
export function snapshotDue(room,peer,now){
  if(peer.match!==room.match||peer.sentAt==null)return true;
  if(room.launches.length||room.beams.length)return true;
  // Keep room for pong replies instead of building a queue of old poses.
  if(peer.bufferedAmount>=4096)return false;
  if(!room.botCount||room.countdown||now-peer.sentAt>=60)return true;
  const p=room.players.get(peer.playerId);
  return Boolean(!p||p.hp!==peer.health||p.weapon!==peer.weapon||p.move||p.turn||p.joy||p.aiming||
    p.fire||p.queuedUntil>now||p.swapUntil>now||Math.abs(p.speed)>.05||room.shots.length||
    room.impactId!==peer.impactId||peer.voxelCursor<room.map.removed.length);
}

// Only mutate fresh wire records, never the simulation or shared events.
const poseKeys=['x','y','z','vx','vy','vz','pitch','bodyPitch','roll','steer','yaw','h','spin','spread'];
function trimPose(p){
  for(const key of poseKeys)if(typeof p[key]==='number')p[key]=Math.round(p[key]*10000)/10000;
}
export function prepareSnapshot(room,peer,now){
  const fresh=peer.match!==room.match;
  if(fresh){
    peer.match=room.match;peer.voxelCursor=0;peer.lastImpact=peer.lastKill=0;
  }
  const state=room.snapshot(now,peer.playerId,peer.lastImpact);
  peer.sentAt=now;peer.impactId=room.impactId;
  peer.health=room.players.get(peer.playerId)?.hp;
  peer.weapon=state.pilot?.weapon;
  // Ordered socket, same cursors as receive() and the HUD. Reconnect
  // starts with an empty cursor and gets all still-relevant events again.
  if(state.impacts.length)peer.lastImpact=state.impacts.at(-1).id;
  if(state.killFeed.length){
    state.killFeed=state.killFeed.filter(e=>e.id>peer.lastKill);
    if(state.killFeed.length)peer.lastKill=state.killFeed.at(-1).id;
  }
  for(const p of state.players)if(!p.hidden)trimPose(p);
  for(const shot of state.shots)trimPose(shot);
  const map=room.map;
  state.voxelBase=peer.voxelCursor;
  state.removed=map.removed.slice(peer.voxelCursor,peer.voxelCursor+2048);
  peer.voxelCursor+=state.removed.length;
  if(state.removed.length){
    state.falls=[...map.falls].filter(([start,count])=>start<peer.voxelCursor&&start+count>state.voxelBase);
    state.rammed=state.removed.filter(index=>map.rammed.has(index));
    state.chips=state.removed.filter(index=>map.chipped.has(index));
  }
  return state;
}
