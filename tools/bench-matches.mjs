import { performance } from 'node:perf_hooks';
import { Arena } from '../server/arena.mjs';
import { BATTLE_MAPS, RESPAWN_DELAY } from '../src/lib/battle-rules.js';

// Offline workload: the production simulation and JSON snapshots, with extra slots only in fixtures.
const sizes=process.argv.slice(2).map(Number);
if(!sizes.length)sizes.push(4,6,8,12);
if(sizes.some(size=>!Number.isInteger(size)||size<2||size>24))throw Error('Pass player counts between 2 and 24');
const rounds=1200,step=33;
const percentile=(values,q)=>values[Math.ceil(values.length*q)-1];
const round=value=>Number(value.toFixed(2));

function room(mode,district,size){
  const arena=new Arena(mode);
  arena.districtIndex=district;
  for(let slot=0;slot<size;slot++){
    const id=`${mode}-${String(slot).padStart(32,'0')}`;
    arena.players.set(id,{id,name:'Пилот '+slot,slot,team:slot%2});
  }
  arena.reset();arena.start(1);
  return {arena,cursors:new Map()};
}

function drive(arena,p,now,frame){
  if(!p.hp){
    if(p.death!==null&&now-p.death>=RESPAWN_DELAY)arena.input(p.id,{t:'respawn',match:arena.match},now);
    return 0;
  }
  let target=null,distance=Infinity;
  for(const q of arena.players.values()){
    if(p===q||!q.hp||(arena.mode==='teams'&&p.team===q.team))continue;
    const gap=Math.hypot(p.x-q.x,p.z-q.z);
    if(gap<distance){target=q;distance=gap;}
  }
  const yaw=target?Math.atan2(target.x-p.x,target.z-p.z):p.h+.3;
  const input={t:'input',match:arena.match,move:0,turn:0,
    joy:{x:Math.sin(yaw),y:Math.cos(yaw),magnitude:distance>14?.75:.25},
    hb:false,yaw,range:Math.min(distance,65),height:target?target.y+1:0,
    weapon:(Math.floor(frame/180)+p.slot)%3,fire:true};
  const wire=JSON.stringify(input);
  arena.input(p.id,JSON.parse(wire),now);
  return Buffer.byteLength(wire);
}

function snapshots(arena,cursors,now){
  let bytes=0,peak=0;
  for(const p of arena.players.values()){
    const state=arena.snapshot(now,p.id),base=cursors.get(p.id)??0;
    state.voxelBase=base;
    state.removed=arena.map.removed.slice(base,base+2048);
    const end=base+state.removed.length;
    cursors.set(p.id,end);
    if(state.removed.length){
      state.falls=[...arena.map.falls].filter(([start,count])=>start<end&&start+count>base);
      state.rammed=state.removed.filter(index=>arena.map.rammed.has(index));
      state.chips=state.removed.filter(index=>arena.map.chipped.has(index));
    }
    const size=Buffer.byteLength(JSON.stringify(state));
    bytes+=size;peak=Math.max(peak,size);
  }
  return {bytes,peak};
}

for(const size of sizes){
  const elapsed=[];
  let up=0,down=0,peak=0,live=0,impacts=0,hits=0,removed=0,maxRss=0;
  for(let district=0;district<BATTLE_MAPS.length;district++){
    const rooms=['ffa','teams'].map(mode=>room(mode,district,size));
    for(let frame=1;frame<=rounds;frame++){
      const now=frame*step,started=performance.now();
      for(const {arena,cursors} of rooms){
        for(const p of arena.players.values())up+=drive(arena,p,now,frame);
        arena.tick(now,step/1000);
        const frameData=snapshots(arena,cursors,now);
        down+=frameData.bytes;peak=Math.max(peak,frameData.peak);
        for(const p of arena.players.values())live+=Number(p.hp>0);
      }
      elapsed.push(performance.now()-started);
      if(frame%120===0)maxRss=Math.max(maxRss,process.memoryUsage.rss());
    }
    for(const {arena} of rooms){
      impacts+=arena.impactId;hits+=arena.damageId;removed+=arena.map.removed.length;
    }
  }
  elapsed.sort((a,b)=>a-b);
  const seconds=elapsed.length*step/1000,players=2*size;
  console.log(JSON.stringify({perRoom:size,players,livePlayers:round(live/elapsed.length),seconds,impacts,hits,removed,
    meanMs:round(elapsed.reduce((sum,t)=>sum+t,0)/elapsed.length),p95Ms:round(percentile(elapsed,.95)),
    p99Ms:round(percentile(elapsed,.99)),maxMs:round(elapsed.at(-1)),over33:elapsed.filter(t=>t>step).length,
    inboundKbps:round(up*8/seconds/1000),outboundKbps:round(down*8/seconds/1000),
    outboundPerPlayerKbps:round(down*8/seconds/players/1000),peakSnapshotBytes:peak,peakProcessRssMiB:round(maxRss/2**20)}));
}
