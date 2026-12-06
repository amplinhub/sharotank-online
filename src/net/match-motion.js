import {clamp, lerp, wrapA} from '../lib/drive.js';

// The server sends roughly one snapshot per 66 ms. Draw a short time behind
// the stream so each animation frame can use samples on either side.
const BUFFER_MS=100, MAX_GAP_MS=250, TELEPORT_DISTANCE=8;
const collections=['players','enemies','shots'];
const linearFields=['x','y','z','vx','vz','pitch','steer'];
const angles=['h','yaw'];

export class MatchMotion {
  frames=[];

  clear() { this.frames.length=0; }

  push(state,at) {
    const last=this.frames.at(-1);
    if(last&&(state.match!==last.match||at-last.at>MAX_GAP_MS)) this.clear();
    const frame={at,match:state.match};
    for(const key of collections) frame[key]=new Map(state[key].filter(item=>!item.hidden).map(item=>[item.id,item]));
    this.frames.push(frame);
    if(this.frames.length>8) this.frames.shift();
  }

  sample(key,items,now) {
    const frames=this.frames, target=now-BUFFER_MS;
    if(frames.length<2||target>=frames.at(-1).at) return items;
    let right=frames.findIndex(frame=>frame.at>target);
    right=Math.max(1,right);
    const a=frames[right-1], b=frames[right];
    const t=clamp((target-a.at)/Math.max(1,b.at-a.at),0,1);
    return items.map(item=>{
      const start=a[key].get(item.id), end=b[key].get(item.id);
      if(!start||!end||Boolean(start.hp)!==Boolean(end.hp)||Boolean(end.hp)!==Boolean(item.hp)||
         Math.hypot(start.x-end.x,start.z-end.z)>TELEPORT_DISTANCE||
         Math.hypot(end.x-item.x,end.z-item.z)>TELEPORT_DISTANCE) return item;
      const pose={...item};
      for(const field of linearFields) if(Number.isFinite(start[field])&&Number.isFinite(end[field])) pose[field]=lerp(start[field],end[field],t);
      for(const field of angles) if(Number.isFinite(start[field])&&Number.isFinite(end[field])) pose[field]=start[field]+t*wrapA(end[field]-start[field]);
      return pose;
    });
  }
}
