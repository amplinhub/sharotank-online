import {sightRange} from '../lib/battle-rules.js';

export function drawMatchSight(canvas,pilot,groundHeight,depthAt,project,width,height,bore,alpha=1,masked=false){
  canvas.hidden=!pilot;
  if(canvas.hidden||!width||!height)return;
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d'),{x,z,yaw,spread}=pilot;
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
  mega:['✹','#ff8b40','Мегаснаряд'],shield:['⬡','#59dfff','Щит'],
  boost:['»','#ffd353','Форсаж'],repair:['+','#61f5a7','Ремонт'],
  upgrade:['↑','#d0a3ff','Апгрейд']
};
const upgrades={engine:'Тяга +12%',loader:'Перезарядка −15%',turret:'Башня +20%'};

export function drawBonuses(ctx,state,players,self,project,ground,w,h){
  ctx.save();
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.lineWidth=2;
  for(const item of state.bonuses||[]){
    const at=project(item.x,ground(item.x,item.z)+1.2,item.z);
    if(!at)continue;
    const [symbol,color,label]=pickups[item.kind];
    const [x,y]=at;
    ctx.beginPath();
    ctx.arc(x,y,14+Math.sin(state.time/240),0,2*Math.PI);
    ctx.fillStyle='#081427ed';ctx.fill();
    ctx.strokeStyle=color;ctx.stroke();
    ctx.fillStyle=color;ctx.font='bold 21px sans-serif';
    ctx.fillText(symbol,x,y);
    ctx.font='bold 11px sans-serif';
    ctx.strokeStyle='#081427';ctx.lineWidth=3;
    ctx.strokeText(label,x,y+24);ctx.fillText(label,x,y+24);
    ctx.lineWidth=2;
  }
  for(const p of players){
    if(!p.hp||!p.shield)continue;
    const center=project(p.x,p.y+1.2,p.z),edge=project(p.x+2.4,p.y+1.2,p.z);
    if(!center||!edge)continue;
    const radius=Math.abs(edge[0]-center[0]);
    ctx.fillStyle='#44ceff22';ctx.strokeStyle='#6feaff';
    ctx.beginPath();ctx.arc(...center,radius,0,Math.PI*2);ctx.fill();
    for(let i=0;i<p.shield;i++){
      ctx.beginPath();ctx.arc(...center,radius,i*2.094,i*2.094+2);ctx.stroke();
    }
  }
  if(self?.hp&&state.pilot){
    const pilot=state.pilot;
    const seconds=end=>Math.max(0,Math.ceil((end-state.time)/1000));
    const active=[];
    if(pilot.pickup?.kind==="repair")active.push("+ Броня 100%");
    if(pilot.mega)active.push('✹ Мегаснаряд');
    if(self.shield)active.push('⬡ '+self.shield+' · '+seconds(pilot.shieldEnd)+' с');
    if(self.boost)active.push('» '+seconds(pilot.boostEnd)+' с');
    if(self.upgrade)active.push(upgrades[self.upgrade]);
    if(active.length){
      ctx.font='bold 12px sans-serif';ctx.fillStyle='#09172bd9';
      const width=Math.min(w-20,ctx.measureText(active.join('   ')).width+20);
      ctx.fillRect((w-width)/2,h*.21-12,width,24);
      ctx.fillStyle='#ffdf85';ctx.fillText(active.join('   '),w/2,h*.21,width-10);
    }
  }
  ctx.restore();
}
