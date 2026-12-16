import {softArenaGround} from '../src/lib/battle-rules.js';

const attenuation=[1,1,.85,.6,.4,.22,.1,0];
const distances=[0,2,5,10,15,20,25,30];
function volume(d){
  for(let i=1;i<distances.length;i++)if(d<distances[i]){
    const f=(d-distances[i-1])/(distances[i]-distances[i-1]);
    return attenuation[i-1]*(1-f)+attenuation[i]*f;
  }
  return 0;
}

// Read current voxel material, so a newly opened gap changes the sound.
// Palette IDs are defined in the campaign palette. Thick or multiple walls cap at 75%.
const losses={1:.6,2:.6,6:.6,8:.05,9:.1,16:.6,17:.25,18:.25,21:.45,25:.05};
export function obstruction(map,a,b,d){
  const n=Math.ceil(d/map.step);
  let loss=0,walls=0,inside=false;
  for(let i=1;i<n;i++){
    const f=i/n;
    const m=map.solid(a.x+(b.x-a.x)*f,a.y+1.05+(b.y-a.y)*f,a.z+(b.z-a.z)*f);
    if(!m){inside=false;continue;}
    const v=losses[m]??(m>=27 ? .25 : .2);
    if(v>=.45){if(!inside)walls++;inside=true;}
    if(walls>1)return .75;
    loss=Math.max(loss,v);
  }
  return loss;
}

export function hear(arena,listener,now,scale=1){
  if(!listener?.hp)return;
  if(now<listener.audioAt)return;
  listener.audioAt=now+100;
  const audible=[];
  for(const p of arena.players.values()){
    if(!p.hp||p===listener)continue;
    const dx=p.x-listener.x,dz=p.z-listener.z,d=Math.hypot(dx,dz);
    if(d>=35)continue;
    const speed=Math.hypot(p.vx,p.vz),rpm=Math.min(1,speed/10);
    const boost=p.load>.7&&p.acceleration*Math.sign(p.speed)>6;
    const reach=scale*(boost?35:speed<.25?6:Math.min(30,8+speed*2.25));
    if(d>=reach)continue;
    const loss=obstruction(arena.map,listener,p,d);
    const gain=Math.max(1,Math.round(31*volume(30*d/reach)*(1-loss)*(.36+.64*rpm)));
    const sector=(16+Math.round(Math.atan2(dx,dz)*8/Math.PI))%16;
    const rubble=arena.map.debris.has(Math.floor(p.x)+Math.floor(p.z)*arena.map.size);
    const surface=p.air?0:p.wet?4:rubble?5:softArenaGround(arena.district,p.x,p.z)?arena.district==='cem'?2:3:1;
    // Private mixer handles, independent of player IDs and roster slots.
    listener.voices??=new WeakMap();
    if(!listener.voices.has(p))listener.voices.set(p,listener.nextVoice=(listener.nextVoice||0)+1);
    audible.push([listener.voices.get(p),sector,gain,Math.round(15*rpm),Math.round(10*loss),surface]);
  }
  return audible.sort((a,b)=>b[2]-a[2]).slice(0,4);
}
