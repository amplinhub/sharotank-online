import {Arena} from '../server/arena.mjs';
import * as warmup from '../server/warmup.mjs';
import {Roads} from '../server/warmup.mjs';
import {BattleMap} from '../server/battle-map.mjs';
import {performance} from 'node:perf_hooks';

let seed=71;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
let stats;
for(const [klass,key] of [[Roads,'route'],[BattleMap,'detach'],[Arena,'spawn'],[Arena,'snapshot']]){
  const fn=klass.prototype[key];
  klass.prototype[key]=function(...args){
    const start=performance.now();
    const r=fn.apply(this,args);
    stats[key].push(performance.now()-start);
    return r;
  };
}
for(const mode of ['duel','ffa'])for(const bots of [false,true]){
  stats={route:[],detach:[],spawn:[],snapshot:[],tick:[],bytes:[],removed:[]};
  const a=new Arena(mode,undefined,true);
  const n=Number(process.argv[2]||6);
  for(let round=0;round<n;round++){
    a.districtIndex=1;
    a.reset();a.join('p','Пилот',0);
    if(!bots){a.join('q','Гость',0);a.tick(3001,.033);}
    const peers=new Map();
    for(let t=3033;t<=123000;t+=33){
      const start=performance.now();
      for(const p of a.players.values())if(!p.brain)a.input(p.id,{t:p.hp?'input':'respawn',match:a.match,seq:t,move:process.argv.includes('--moving')?1:0,turn:process.argv.includes('--moving')?.35:0,yaw:p.yaw,fire:p.id==='q'||process.argv.includes('--moving')},t);
      a.tick(t,.033);
      for(const p of a.players.values())if(!p.brain){
        if(!peers.has(p.id))peers.set(p.id,{playerId:p.id,voxelCursor:0});
        const peer=peers.get(p.id);
        if(warmup.snapshotDue&&!warmup.snapshotDue(a,peer,t))continue;
        const state=warmup.prepareSnapshot?warmup.prepareSnapshot(a,peer,t):a.snapshot(t,p.id);
        if(!warmup.prepareSnapshot){
          state.voxelBase=peer.voxelCursor;
          state.removed=a.map.removed.slice(peer.voxelCursor,peer.voxelCursor+2048);
          peer.voxelCursor+=state.removed.length;
          if(state.removed.length){
            state.falls=[...a.map.falls].filter(([start,count])=>start<peer.voxelCursor&&start+count>state.voxelBase);
            state.rammed=state.removed.filter(index=>a.map.rammed.has(index));
            state.chips=state.removed.filter(index=>a.map.chipped.has(index));
          }
        }
        const size=Buffer.byteLength(JSON.stringify(state));
        if(p.id==='p'){stats.bytes.push(size);stats.removed.push(state.removed.length);}
      }

      stats.tick.push(performance.now()-start);
    }
    if(!bots)a.leave('q');
    a.leave('p');
  }
  console.log('payload bytes/s',Math.round(stats.bytes.reduce((a,b)=>a+b,0)*1000/(33*stats.tick.length)));
  console.log(mode,bots?'bots':'two humans','count / mean / p99 / max');
  for(const [key,list] of Object.entries(stats)){
    if(!list.length)continue;
    list.sort((a,b)=>a-b);
    console.log(key,list.length,...[list.reduce((a,b)=>a+b,0)/list.length,list[Math.floor(.99*list.length)],list.at(-1)].map(x=>+x.toFixed(3)));
  }
}
