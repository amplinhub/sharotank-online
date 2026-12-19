import {sightRange} from '../lib/battle-rules.js';

export function drawMatchSight(canvas,pilot,groundHeight,depthAt,project,width,height,bore,alpha=1,masked=false){
  canvas.hidden=!pilot&&!masked;
  if(canvas.hidden||!width||!height)return;
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d');
  if(!pilot){ctx.clearRect(0,0,width,height);return;}
  const {x,z,yaw,spread}=pilot;
  const ground=(tx,tz)=>project(tx,groundHeight(tx,tz)+.07,tz);
  const origin=ground(x,z);
  ctx.clearRect(0,0,width,height);
  if(!origin)return;
  ctx.globalCompositeOperation='source-over';
  if(!masked){
  ctx.fillStyle='rgba(7,12,23,.45)';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='rgba(156,179,200,.045)';
  for(let row=1;row<height;row+=4)ctx.fillRect(0,row,width,1);

  function cut(start,span,steps){
    const faces=[],face={};
    ctx.beginPath();
    ctx.moveTo(...origin);
    for(let i=0;i<=steps;i++){
      const angle=start+span*i/steps;
      face.top=undefined;
      const depth=depthAt(pilot,angle,sightRange(pilot,angle),undefined,face);
      const dx=Math.sin(angle),dz=Math.cos(angle);
      const tx=x+dx*depth,tz=z+dz*depth;
      let rangeOnScreen=depth,point=ground(tx,tz);
      while(!point&&rangeOnScreen>.2){
        rangeOnScreen*=.75;
        point=ground(x+dx*rangeOnScreen,z+dz*rangeOnScreen);
      }
      if(point)ctx.lineTo(...point);
      const foot=face.top!==undefined&&project(tx,Math.max(face.bottom,groundHeight(tx,tz)+.07),tz);
      const top=foot&&project(tx,face.top,tz);
      faces.push(top?{foot,top,depth}:null);
    }
    ctx.closePath();ctx.fill();
    // The ground sector stops at the obstacle, but its exposed vertical face is visible too.
    ctx.beginPath();
    for(let i=1;i<faces.length;i++){
      const a=faces[i-1],b=faces[i];
      if(!a||!b||Math.abs(a.depth-b.depth)>.5+2*Math.min(a.depth,b.depth)*span/steps)continue;
      ctx.moveTo(...a.foot);ctx.lineTo(...b.foot);
      ctx.lineTo(...b.top);ctx.lineTo(...a.top);ctx.closePath();
    }
    ctx.fill();
  }
  ctx.globalCompositeOperation='destination-out';
  ctx.fillStyle='#000';
  cut(-Math.PI,2*Math.PI,180);

  ctx.globalCompositeOperation='source-over';
  }
  if(!pilot.hp||!bore||alpha<=0)return;
  const start=project(bore.x,bore.y,bore.z);
  const horizontalSpread=Math.asin(Math.min(1,Math.sin(spread)/Math.cos(pilot.pitch)));
  ctx.strokeStyle='rgba(255,201,74,'+(.82*alpha)+')';ctx.lineWidth=1.5;
  for(const sign of [-1,1]){
    const angle=yaw+sign*horizontalSpread;
    const depth=depthAt(pilot,angle,51)-Math.hypot(bore.x-x,bore.z-z);
    if(depth<=0)continue;
    const end=project(bore.x+Math.sin(angle)*depth,bore.y+Math.tan(pilot.pitch)*depth/Math.cos(horizontalSpread),bore.z+Math.cos(angle)*depth);
    if(!start||!end)continue;
    ctx.beginPath();ctx.moveTo(...start);ctx.lineTo(...end);ctx.stroke();
  }
}

export function drawDamageArcs(ctx,pilot,hits,now,project){
  const radius=4.25;
  ctx.save();
  ctx.strokeStyle='#ff3535';
  ctx.lineCap='round';
  for(const hit of hits){
    const fraction=Math.max(0,(now-hit.started)/hit.duration);
    if(fraction>=1)continue;
    const strength=Math.min(1,Math.sqrt(hit.amount/45));
    ctx.globalAlpha=(hit.weapon===0?.16*Math.min(1,Math.sqrt(hit.amount/4)):strength)*(1-fraction)**2;
    ctx.lineWidth=hit.weapon===0?2:2+2.5*strength;
    ctx.beginPath();
    let continuous=false;
    for(let i=0;i<=16;i++){
      const angle=hit.yaw+Math.PI/2*(i/16-.5);
      const point=project(pilot.x+Math.sin(angle)*radius,pilot.y+.18,pilot.z+Math.cos(angle)*radius);
      if(point)ctx[continuous?'lineTo':'moveTo'](...point);
      continuous=Boolean(point);
    }
    ctx.stroke();
  }
  ctx.restore();
}

const pickups={
  mega:['✹','#ff8b40'],shield:['⬡','#59dfff'],
  boost:['»','#ffd353'],repair:['+','#61f5a7'],
  upgrade:['↑','#d0a3ff']
};

export function drawBonuses(ctx,state,players,project,ground,time){
  ctx.save();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=2;
  for(const item of state.bonuses||[]){
    const at=project(item.x,ground(item.x,item.z)+1.2,item.z);
    if(!at)continue;
    const [symbol,color]=pickups[item.kind];
    ctx.beginPath();ctx.arc(...at,14+Math.sin(time/240),0,2*Math.PI);
    ctx.fillStyle='#081427ed';ctx.fill();ctx.strokeStyle=color;ctx.stroke();
    ctx.fillStyle=color;ctx.font='bold 21px sans-serif';ctx.fillText(symbol,...at);
  }
  for(const p of players){
    if(!p.hp||!(p.shield||p.boost||p.repairAt!=null||p.upgradeAt!=null||p.spawnAt!=null))continue;
    const center=project(p.x,p.y+1.2,p.z),edge=project(p.x+2.5,p.y+1.2,p.z);
    if(!center||!edge)continue;
    const r=Math.abs(edge[0]-center[0]);
    ctx.save();ctx.translate(...center);
    if(p.shield){
      ctx.fillStyle='#44ceff22';ctx.strokeStyle='#6feaff';
      ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();
      for(let i=0;i<p.shield;i++){
        const a=i*2.094+time*.001;
        ctx.beginPath();ctx.arc(0,0,r,a,a+2);ctx.stroke();
      }
    }
    if(p.boost){
      const rear=project(p.x-Math.sin(p.h),p.y+1.2,p.z-Math.cos(p.h));
      if(rear){
        ctx.save();ctx.rotate(Math.atan2(rear[1]-center[1],rear[0]-center[0])-Math.PI/2);
        ctx.strokeStyle='#ffda52';
        for(let i=0;i<3;i++){
          const f=(time/390+i/3)%1,y=r*(.76+.81*f);
          ctx.globalAlpha=1-f;
          ctx.beginPath();ctx.moveTo(-r*.38,y);ctx.lineTo(0,y-r*.17);ctx.lineTo(r*.38,y);ctx.stroke();
        }
        ctx.restore();
      }
    }
    if(p.repairAt!=null){
      ctx.save();ctx.fillStyle='#63ffaf';
      for(let i=0;i<6;i++){
        const f=(time-p.repairAt-i*50)/690;
        if(f<0||f>1)continue;
        const x=Math.cos(i*2.4)*r*.86,y=r*(.7-f*1.8),d=r*.055;
        ctx.globalAlpha=Math.sin(f*Math.PI);
        ctx.fillRect(x-3*d,y-d,6*d,2*d);ctx.fillRect(x-d,y-3*d,2*d,6*d);
      }
      ctx.restore();
    }
    if(p.spawnAt!=null||p.upgradeAt!=null){
      const arrival=p.spawnAt!=null&&!(p.upgradeAt>p.spawnAt);
      const f=Math.min(1,Math.max(0,(time-(arrival?p.spawnAt:p.upgradeAt))/820));
      ctx.globalAlpha=1-f;ctx.strokeStyle=arrival?'#a0fbff':'#dba6ff';
      for(let i=0;i<6;i++){
        const a=i*Math.PI/3+f*1.7;
        ctx.beginPath();ctx.arc(0,0,r*(arrival?1.6-f:.65+f*.72),a,a+.8);ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
