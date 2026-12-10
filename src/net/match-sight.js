import {VIEW_HALF_ANGLE,VIEW_NEAR,VIEW_RANGE} from '../lib/battle-rules.js';

export function drawMatchSight(canvas,pilot,groundHeight,depthAt,project,width,height,bore){
  canvas.hidden=!pilot;
  if(canvas.hidden||!width||!height)return;
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d'),{x,z,yaw,spread}=pilot;
  const ground=(tx,tz)=>project(tx,groundHeight(tx,tz)+.07,tz);
  const origin=ground(x,z);
  ctx.clearRect(0,0,width,height);
  if(!origin)return;
  ctx.globalCompositeOperation='source-over';
  ctx.fillStyle='rgba(7,12,23,.45)';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='rgba(156,179,200,.045)';
  for(let row=1;row<height;row+=4)ctx.fillRect(0,row,width,1);

  function cut(start,span,range,steps){
    ctx.beginPath();
    ctx.moveTo(...origin);
    for(let i=0;i<=steps;i++){
      const angle=start+span*i/steps;
      const depth=depthAt(pilot,angle,range);
      const dx=Math.sin(angle),dz=Math.cos(angle);
      let rangeOnScreen=depth,point=ground(x+dx*depth,z+dz*depth);
      while(!point&&rangeOnScreen>.2){
        rangeOnScreen*=.75;
        point=ground(x+dx*rangeOnScreen,z+dz*rangeOnScreen);
      }
      if(point)ctx.lineTo(...point);
    }
    ctx.closePath();ctx.fill();
  }
  ctx.globalCompositeOperation='destination-out';
  ctx.fillStyle='#000';
  cut(-Math.PI,2*Math.PI,VIEW_NEAR,56);
  cut(yaw-VIEW_HALF_ANGLE,2*VIEW_HALF_ANGLE,VIEW_RANGE,96);

  ctx.globalCompositeOperation='source-over';
  if(!pilot.hp||!bore)return;
  const start=project(bore.x,bore.y,bore.z);
  const horizontalSpread=Math.asin(Math.min(1,Math.sin(spread)/Math.cos(pilot.pitch)));
  ctx.strokeStyle='rgba(255,201,74,.82)';ctx.lineWidth=1.5;
  for(const sign of [-1,1]){
    const angle=yaw+sign*horizontalSpread;
    const depth=depthAt(pilot,angle,51)-Math.hypot(bore.x-x,bore.z-z);
    if(depth<=0)continue;
    const end=project(bore.x+Math.sin(angle)*depth,bore.y+Math.tan(pilot.pitch)*depth/Math.cos(horizontalSpread),bore.z+Math.cos(angle)*depth);
    if(!start||!end)continue;
    ctx.beginPath();ctx.moveTo(...start);ctx.lineTo(...end);ctx.stroke();
  }
}
