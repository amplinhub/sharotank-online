// Local hull points in metres. The nose extends beyond the two front fenders.
const outline=[[-1.55,-1.93],[1.55,-1.93],[1.55,2.03],[.8,2.03],[.8,2.54],[-.8,2.54],[-.8,2.03],[-1.55,2.03]];
export const needleFoot=outline.flatMap(([x,z],i)=>{
  const [a,b]=outline[(i+1)%outline.length],dx=a-x,dz=b-z,l=Math.hypot(dx,dz),n=Math.ceil(l/.18);
  return Array.from({length:n},(_,j)=>[x+dx*j/n,z+dz*j/n,dz/l,-dx/l]);
});
export function gap(x,z,p,duel){
  const c=Math.cos(p.h),s=Math.sin(p.h),dx=x-p.x,dz=z-p.z;
  const u=Math.abs(dx*c-dz*s),v=dx*s+dz*c;
  const box=(w,back,front)=>Math.hypot(Math.max(0,u-w),Math.max(0,-v-back,v-front));
  return duel?Math.min(box(1.55,1.93,2.03),box(.8,0,2.54)):box(1.33,1.5,1.5);
}
// Full throttle balances driveTank acceleration with rolling drag on level ground.
export function pace(p,limit=12.5,accel=16,drag=1){
  const b=accel/(1.16*limit),k=.035*drag;
  const top=p.vx*Math.sin(p.h)+p.vz*Math.cos(p.h)<0?8.5:
    Math.min(limit,(Math.sqrt(b*b+4*k*(accel-1.6*drag))-b)/(2*k));
  return Math.min(1,Math.hypot(p.vx,p.vz)/top);
}
export function magnet(me,players,x,z,duel,speed,dt){
  const radius=(duel?4.47:3)*(1+pace(me));
  let target,d=Infinity;
  for(const p of players){
    if(p.hidden||!p.hp||p.id===me.id)continue;
    const dist=Math.hypot(p.x-x,p.z-z);
    if(dist<d&&gap(x,z,p,duel)<=radius){target=p;d=dist;}
  }
  if(!target)return null;
  const p=target,r=Math.hypot(p.x-me.x,p.z-me.z),lead=Math.min(.32,r/speed);
  const err=Math.hypot(me.x+Math.sin(me.yaw)*r-p.x,me.z+Math.cos(me.yaw)*r-p.z);
  const k=1-Math.exp(-22*dt*(.7+.3*Math.min(1,err/3)));
  return {id:p.id,x:x+(p.x+p.vx*lead-x)*k,z:z+(p.z+p.vz*lead-z)*k,y:p.y+1.18};
}

// Oriented hull tests for the long chassis, including the projecting nose.
export function needleOverlap(x,z,h,q){
  const s=Math.sin(h),c=Math.cos(h),t=Math.sin(q.h),d=Math.cos(q.h);
  const ca=Math.abs(c*d+s*t),sa=Math.abs(s*d-c*t);
  if(Math.hypot(x-q.x,z-q.z)>5.4)return false;
  for(const [a,w,l] of hullBoxes)for(const [b,u,v] of hullBoxes){
    const dx=x+a*s-q.x-b*t,dz=z+a*c-q.z-b*d;
    if(Math.abs(dx*c-dz*s)<w+u*ca+v*sa&&Math.abs(dx*s+dz*c)<l+v*ca+u*sa&&
       Math.abs(dx*d-dz*t)<u+w*ca+l*sa&&Math.abs(dx*t+dz*d)<v+l*ca+w*sa)return true;
  }
  return false;
}
const hullBoxes=[[.05,1.55,1.98],[2.285,.8,.255]];

export const puddles=[[55,31.8],[105,31.8],[55,128.2],[105,128.2]];
export function inPuddle(x,z){
  return puddles.find(([a,b])=>((x-a)/2.8)**2+((z-b)/1.4)**2<1);
}

// One arcade skip on dry terrain. Linear falloff to zero at ten degrees.
export function skipGround(vertical,random=Math.random){
  const limit=Math.sin(Math.PI/18);
  return vertical<0&&vertical>-limit&&random()<.55*(1+vertical/limit);
}
