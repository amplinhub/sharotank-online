import {Arena} from '../server/arena.mjs';
import {performance} from 'node:perf_hooks';
let seed=71;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
for(const mode of ['ffa','duel']){
  const a=new Arena(mode,undefined,true);
  for(let district=0;district<3;district++){
    const n=Number(process.argv[2]||40),contact=[],times=[];
    let kills=0,fired=0,stuck=0,encounters=0;
    for(let i=0;i<n;i++){
      a.districtIndex=district;
      a.reset();a.join('p','Пилот',0);
      const [p,b,c]=a.players.values();
      a.input(p.id,{t:'input',match:a.match,move:0,turn:0,yaw:p.yaw},1);
      let t1=0;
      for(let t=33;t<=60000;t+=33){
        const begin=performance.now();
        if(!p.hp)a.input('p',{t:'respawn',match:a.match},t);
        a.tick(t,.033);
        times.push(performance.now()-begin);
        if(!t1&&[b,c].some(b=>b.brain.target?.id===p.id))t1=t;
        for(const bot of [b,c])if(bot.brain.anchor?.time<t-2000&&bot.hp)stuck++;
      }
      contact.push(t1||60000);if(t1)encounters++;
      kills+=p.deaths;fired+=b.fired+c.fired;
      a.leave('p');
    }
    const pct=(arr,r)=>arr.sort((a,b)=>a-b)[Math.floor(arr.length*r)].toFixed(3);
    console.log(mode,district,n,{encounters,median:pct(contact,.5),p90:pct(contact,.9),kills,fired,stuck:stuck/(n*2*Math.floor(60000/33)),p99:pct(times,.99)});
  }
}
