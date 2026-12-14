import {SND,ENG_VOICE} from '../lib/sound.js';

function voice(ctx){
  const motor=ctx.createOscillator(),whine=ctx.createOscillator(),road=ctx.createBufferSource();
  const mix=ctx.createGain(),filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner();
  const overtone=ctx.createGain(),surface=ctx.createBiquadFilter(),noise=ctx.createGain();
  motor.type='sawtooth';road.buffer=SND.noise;road.loop=true;surface.type='bandpass';
  mix.gain.value=noise.gain.value=0;overtone.gain.value=.09;
  motor.connect(filter);whine.connect(overtone).connect(filter);
  road.connect(surface).connect(noise).connect(filter);
  filter.connect(mix).connect(pan).connect(SND.master);
  const sources=[motor,whine,road];
  sources.forEach(s=>s.start());
  return {
    id:null,
    update([id,sector,gain,rate,loss,ground],chassis){
      const angle=sector*Math.PI/8,rpm=rate/15;
      const [idle,rev,harmonic,rumble]=ENG_VOICE[chassis];
      const set=(param,value)=>param.setTargetAtTime(value,ctx.currentTime,.055);
      this.id=id;
      set(motor.frequency,idle+rev*rpm);
      set(whine.frequency,(290+690*rpm)*harmonic);
      set(overtone.gain,.14*harmonic);
      set(filter.frequency,Math.max(145,(650+1350*rpm)*(1-loss*.09)*(1-.28*Math.cos(angle))));
      set(pan.pan,.91*Math.sin(angle));
      set(surface.frequency,[0,460,1600,920,620,2450][ground]);
      set(surface.Q,ground===5?5:.85);
      set(noise.gain,ground?rpm*rumble*(ground===4?.65:.32):0);
      set(mix.gain,.145*Math.pow(gain/31,.72));
    },
    quiet(){this.id=null;mix.gain.setTargetAtTime(0,ctx.currentTime,.06);},
    stop(){sources.forEach(s=>s.stop());pan.disconnect();}
  };
}

export class RemoteEngines {
  pool=[];
  update(list,duel){
    if(!list||!SND.ctx?.createStereoPanner)return;
    if(SND.muted){this.stop();return;}
    if(!list.length){
      for(const v of this.pool)if(v.id!==null)v.quiet();
      return;
    }
    clearTimeout(this.timer);
    for(const v of this.pool)if(v.id!==null&&!list.some(item=>item[0]===v.id))v.quiet();
    for(const row of list.slice(0,4)){
      let v=this.pool.find(v=>v.id===row[0])||this.pool.find(v=>v.id===null);
      if(!v){v=voice(SND.ctx);this.pool.push(v);}
      v.update(row,duel?'igla':'base');
    }
    this.timer=setTimeout(()=>this.stop(),400);
  }
  stop(){
    clearTimeout(this.timer);
    for(const v of this.pool)v.stop();
    this.pool=[];
  }
}
