import {clamp,lerp,wrapA} from '../lib/drive.js';

const MIN_DELAY=65,MAX_DELAY=155,MAX_GAP=500,MAX_COAST=65,TELEPORT=8;
const fields=['x','y','z','vx','vy','vz','pitch','bodyPitch','roll','steer','spin'];
const axes=['x','y','z'], velocities=['vx','vy','vz'],angles=['h','yaw'];
const stepSeconds=ms=>ms*.001;

export class MatchMotion {
  frames=[];
  offset=0;
  jitter=0;
  interval=33;
  cursor=-Infinity;
  sampledAt=null;
  clear(){
    this.frames.length=0;this.sampledAt=null;this.cursor=-Infinity;this.interval=33;this.jitter=0;this.offset=0;
  }
  push(state,received){
    const at=state.time,last=this.frames.at(-1);
    if(last&&(state.match!==last.match||received-last.received>MAX_GAP))this.clear();
    const prev=this.frames.at(-1);
    if(prev&&at<=prev.at)return;
    const arrivalOffset=received-at;
    if(!prev)this.offset=arrivalOffset;
    else{
      const packet=at-prev.at;
      this.interval=lerp(this.interval,packet,.1);
      this.jitter=lerp(this.jitter,Math.abs(received-prev.received-packet),.12);
      this.offset=Math.min(arrivalOffset,this.offset+.2);
    }
    this.frames.push({at,received,match:state.match,
      players:new Map(state.players.filter(p=>!p.hidden).map(p=>[p.id,p])),
      shots:new Map(state.shots.map(p=>[p.id,p]))});
    if(this.frames.length>20)this.frames.shift();
  }
  time(now){
    const newest=this.frames.at(-1);
    if(!newest)return 0;
    const delay=clamp(2*this.interval+3*this.jitter,MIN_DELAY,MAX_DELAY);
    const target=Math.min(now-this.offset-delay,newest.at+MAX_COAST);
    // A late batch changes the jitter estimate abruptly. Slew playback instead
    // of stopping on a rising delay, or jumping forward when it drops.
    const elapsed=this.sampledAt==null?Infinity:Math.max(0,now-this.sampledAt);
    this.sampledAt=now;
    if(elapsed>250||target-this.cursor>400)this.cursor=Math.max(this.cursor,target);
    else this.cursor=Math.min(newest.at+MAX_COAST,
      this.cursor+clamp(target-this.cursor,elapsed*.82,elapsed*1.35));
    return this.cursor;
  }
  sample(key,items,target){
    const frames=this.frames,last=frames.at(-1);
    if(frames.length<2)return items;
    const right=frames.findIndex(frame=>frame.at>target);
    const a=frames[Math.max(0,right-1)],b=frames[Math.max(1,right)];
    return items.map(item=>{
      if(right<0){
        const dt=stepSeconds(clamp(target-last.at,0,MAX_COAST));
        const pose={...item};
        if(item.hp===0)return pose;
        for(let i=0;i<axes.length;i++){
          const axis=axes[i],velocity=velocities[i];
          if(Number.isFinite(item[axis])&&Number.isFinite(item[velocity]))pose[axis]+=item[velocity]*dt;
        }
        return pose;
      }
      const start=a[key].get(item.id),end=b[key].get(item.id);
      if(!start||!end||Boolean(start.hp)!==Boolean(end.hp)||Boolean(end.hp)!==Boolean(item.hp)||
         Math.hypot(start.x-end.x,start.z-end.z)>TELEPORT||
         Math.hypot(end.x-item.x,end.z-item.z)>TELEPORT)return item;
      const t=clamp((target-a.at)/(b.at-a.at),0,1);
      const pose={...item};
      for(const field of fields)if(Number.isFinite(start[field])&&Number.isFinite(end[field]))pose[field]=lerp(start[field],end[field],t);
      for(let i=0;i<axes.length;i++){
        const axis=axes[i],velocity=velocities[i],v0=start[velocity],v1=end[velocity];
        if(!Number.isFinite(v0)||!Number.isFinite(v1)||!Number.isFinite(pose[axis]))continue;
        const correction=t*(1-t)*stepSeconds(b.at-a.at)*((1-t)*v0-t*v1);
        const s=t*t*(3-2*t);
        pose[axis]=clamp(lerp(start[axis],end[axis],s)+correction,Math.min(start[axis],end[axis]),Math.max(start[axis],end[axis]));
      }
      for(const field of angles)if(Number.isFinite(start[field])&&Number.isFinite(end[field]))pose[field]=start[field]+t*wrapA(end[field]-start[field]);
      return pose;
    });
  }
}
