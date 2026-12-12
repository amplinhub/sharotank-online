import {VIEW_HALF_ANGLE,VIEW_NEAR,VIEW_RANGE} from '../lib/battle-rules.js';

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

  function cut(start,span,range,steps){
    const faces=[],face={};
    ctx.beginPath();
    ctx.moveTo(...origin);
    for(let i=0;i<=steps;i++){
      const angle=start+span*i/steps;
      face.top=undefined;
      const depth=depthAt(pilot,angle,range,undefined,face);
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
  cut(-Math.PI,2*Math.PI,VIEW_NEAR,56);
  cut(yaw-VIEW_HALF_ANGLE,2*VIEW_HALF_ANGLE,VIEW_RANGE,96);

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
