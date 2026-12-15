import {randomUUID} from 'node:crypto';
import {RESERVE_MS} from '../src/lib/battle-rules.js';

function releaseControls(p){
  if(!p)return;
  Object.assign(p,{move:0,turn:0,joy:null,queuedUntil:0,locked:null,mouse:false,fire:false,salvo:0,aiming:false,hb:false,ack:0,aimYaw:p.yaw});
}

// A seat belongs to a session. Only the current socket may drive or release it.
export class Seats {
  entries=new Map();
  attach(room,id,ws){
    const token=randomUUID();
    this.entries.set(token,{room,id,ws,until:Infinity});
    ws.token=token;
    return token;
  }
  resume(room,token,ws,now){
    const seat=this.entries.get(token);
    if(!seat||seat.room!==room||seat.until<=now)return null;
    const old=seat.ws;
    seat.ws=ws;seat.until=Infinity;ws.token=token;
    if(old){old.room=null;old.close(4001,'replaced');}
    const p=room.players.get(seat.id);
    releaseControls(p);
    for(const t of room.tracks)t.seen.delete(p);
    p.nextTracks=p.audioAt=0;
    return p;
  }
  detach(ws,now,leave=false){
    const seat=this.entries.get(ws.token);
    if(!seat||seat.ws!==ws)return;
    seat.ws=null;
    releaseControls(seat.room.players.get(seat.id));
    if(leave){
      this.entries.delete(ws.token);
      seat.room.leave(seat.id);
    }else seat.until=now+RESERVE_MS;
  }
  expire(now){
    for(const [key,seat] of this.entries)if(now>=seat.until){
      this.entries.delete(key);
      seat.room.leave(seat.id);
    }
  }
}
