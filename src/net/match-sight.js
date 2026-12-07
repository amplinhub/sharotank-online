import {LOCK_RANGE,VIEW_HALF_ANGLE,VIEW_NEAR,aimHalfAngle} from '../lib/battle-rules.js';

export function drawMatchSight(canvas,pilot,aim,project,width,height){
  canvas.hidden=!pilot?.hp;
  if(canvas.hidden||!width||!height)return;
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d'),{x,y,z,yaw}=pilot;
  const point=(angle,range)=>project(x+Math.sin(angle)*range,y+.07,z+Math.cos(angle)*range);
  function trace(points){
    let started=false;
    for(const p of points){
      if(!p)continue;
      if(started)ctx.lineTo(p[0],p[1]);
      else{ctx.moveTo(p[0],p[1]);started=true;}
    }
  }
  const origin=point(0,0);
  if(!origin){ctx.clearRect(0,0,width,height);return;}
  ctx.clearRect(0,0,width,height);
  ctx.globalCompositeOperation='source-over';
  ctx.fillStyle='rgba(7,12,23,.28)';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='rgba(156,179,200,.045)';
  for(let row=1;row<height;row+=4)ctx.fillRect(0,row,width,1);
  ctx.globalCompositeOperation='destination-out';
  ctx.fillStyle='#000';
  ctx.beginPath();
  trace([origin,...Array.from({length:21},(_,i)=>point(yaw+VIEW_HALF_ANGLE*(i/10-1),88))]);
  ctx.closePath();ctx.fill();
  ctx.beginPath();
  trace(Array.from({length:32},(_,i)=>point(i*Math.PI/16,VIEW_NEAR)));
  ctx.closePath();ctx.fill();
  ctx.globalCompositeOperation='source-over';
  ctx.strokeStyle='rgba(255,201,74,.79)';ctx.lineWidth=1.5;
  for(const sign of [-1,1]){
    ctx.beginPath();
    trace(Array.from({length:22},(_,i)=>{
      const distance=2+i*(LOCK_RANGE-2)/21;
      return point(aim+sign*aimHalfAngle(distance),distance);
    }));
    ctx.stroke();
  }
}
