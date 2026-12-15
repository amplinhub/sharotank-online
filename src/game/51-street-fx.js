/* Cosmetic bursts use the existing line, puff and debris pools. */
const fixtures=[],jets=[],arcsFX=[];
let detailLevel=2,detailClock=0,detailFrames=0,detailUp=0,lastDetail=0,ambientClock=0;
function fxBudget(){
  const now=performance.now(),dt=(now-lastDetail)/1000;lastDetail=now;
  if(dt<=0||dt>.65)return;
  detailClock+=dt;detailFrames++;
  if(detailClock<1)return;
  const fps=detailFrames/detailClock;
  if(fps<44)detailLevel=Math.max(0,detailLevel-1);
  detailUp=fps>55?detailUp+1:0;
  if(detailUp>=4){detailLevel=Math.min(2,detailLevel+1);detailUp=0;}
  detailFrames=detailClock=0;
}
function materialBurst(x,y,z,m){
  if(m===M.METAL||m===M.RUST||m===M.TAXI){
    hitSpark(x,y,z,0,0,5+detailLevel*3);
    groundFlash(x,z,2.4,P.glow,.12);return;
  }
  const color=MD[m]?.glass?P.glass:m===M.WOOD||m===M.TRUNK?[.65,.39,.16]:P.mid;
  for(let i=0;i<3+detailLevel*2;i++)debSpawn(x,y,z,(rnd()-.5)*6,1+rnd()*4,(rnd()-.5)*6,...color,.065+rnd()*.1);
}
function skipTracer(x,y,z){
  if(rnd()>.22)return;
  const angle=rnd()*TAU;
  for(let i=0;i<2;i++)spark(x,y,z,Math.cos(angle)*23,5+i*2,Math.sin(angle)*23,1,.84,.46,.21);
}
function breakFixture(x,z,vx,vz){
  for(const f of fixtures){
    if(f.used||Math.abs(x-f.x)>.52||Math.abs(z-f.z)>.52)continue;
    f.used=true;
    if(f.jet){jets.push({x:f.x,z:f.z,t:6,carry:0});continue;}
    arcsFX.push({x:f.x,z:f.z,t:.72,carry:0});
    const speed=Math.hypot(vx,vz)||1;
    for(const r of rigids){
      if(r.age>.12||r.sy*VS<2||Math.hypot(r.pos.x-f.x,r.pos.z-f.z)>2)continue;
      r.vel.set(3*vx/speed,.5,3*vz/speed);r.ang.set(2.1*vz/speed,0,-2.1*vx/speed);
    }
  }
}
function streetFrame(dt,bodies=[TK],visible){
  fxBudget();
  const detail=Q==='low'?0:Math.min(detailLevel,Q==='high'?2:1);
  for(const list of [jets,arcsFX])for(let i=list.length-1;i>=0;i--){
    const f=list[i],{x,z}=f;
    f.t-=dt;if(f.t<=0){list.splice(i,1);continue;}
    if(visible&&!visible(x,z))continue;
    const water=list===jets,under=water&&bodies.some(p=>!p.dead&&p.hp&&p.y<2&&
      Math.abs((x-p.x)*Math.cos(p.h)-(z-p.z)*Math.sin(p.h))<1.42&&
      Math.abs((x-p.x)*Math.sin(p.h)+(z-p.z)*Math.cos(p.h))<2);
    f.carry+=dt*(water?70+detail*35:45+detail*22);
    while(f.carry>=1){
      f.carry--;
      const a=rnd()*TAU,r=under?6+rnd()*5:water?.3+rnd()*.8:2+rnd()*5;
      spark(x,under?.33:.14,z,Math.cos(a)*r,water?(under?1+rnd()*2:(10+rnd()*4)*Math.min(1,f.t*2)):2+rnd()*6,Math.sin(a)*r,water?.45:1,water?.87:.65,water?1:.2,water?.84:.35);
    }
    if(water){
      LINES.push(x,.1,z,x,under?.31:2.8*Math.min(1,f.t*2),z,.38,.8,1,.12);
      if(rnd()<dt*12)SMOKE.spawn(x,under?.22:1.65,z,0,1,0,.34,.9,.42,.5,.64,.93,1);
    }else if(rnd()<dt*10)groundFlash(x,z,3,P.glow2,.14);
  }
  cityTick(dt,detail,visible);
  if(!detail)return;
  if(LAMPV.halo&&LAMPS.length&&rnd()<dt*4){
    const l=LAMPS[(rnd()*LAMPS.length)|0];
    if(l.alive&&!l.rgb&&(l.col==='neon'||l.col==='lamp')){
      _lc.set(PALETTES[PAL][l.col]).multiplyScalar(.72+.4*rnd());
      LAMPV.halo.setColorAt(l.hi,_lc);LAMPV.halo.instanceColor.needsUpdate=true;
    }
  }
  ambientClock+=dt;
  if(ambientClock<.085/detail)return;
  ambientClock=0;
  for(const p of bodies){
    if(!p.hp||p.dead||p.air||Math.hypot(p.vx,p.vz)<5||visible&&!visible(p.x,p.z))continue;
    const x=p.x-p.vx*.11+(rnd()-.5)*1.8,z=p.z-p.vz*.11;
    if(inWater(x,z))splashSmall(x,z);
    else if(LOC_ID==='auto'&&puddles.some(([a,b])=>((x-a)/2.8)**2+((z-b)/1.4)**2<1)){
      for(let i=0;i<4;i++)spark(x,p.y+.12,z,(rnd()-.5)*6,1+rnd()*2,(rnd()-.5)*6,.54,.83,1,.38);
      waterPulse(x,z,.5,[x-1,z-.7,x+1,z+.7]);
    }
    else if(Math.abs(p.vx*Math.cos(p.h)-p.vz*Math.sin(p.h))>1.3||onLawn(x,z)||softArenaGround(LOC_ID,x,z)){
      SMOKE.spawn(x,p.y+.16,z,-p.vx*.08,.6,-p.vz*.08,.48,1.2,.55,.26,...P.light);
      debSpawn(x,p.y+.12,z,(rnd()-.5)*2,1.4,(rnd()-.5)*2,...P.mid,.055);
    }
  }
  const l=LAMPS[(rnd()*LAMPS.length)|0];
  if(l?.alive&&Math.hypot(l.x-TK.x,l.z-TK.z)<25&&(!visible||visible(l.x,l.z))){
    FIRE.spawn(l.x+rnd()-.5,l.y-.35,l.z+rnd()-.5,.22,.08,.1,.08,.01,1.15,.52,...P.lamp);
  }
}

// Wires, scraps of paper and rooftop vents share one dynamic instance buffer.
const cityMotion={mesh:null,links:[],vents:[],time:0,part:new THREE.Object3D(),color:new THREE.Color()};
function citySetup(){
  const a=cityMotion;
  a.links=[];a.vents=[];
  if(a.mesh)a.mesh.visible=false;
  if(Q==='low')return;
  if(!a.mesh){
    const mat=new THREE.MeshBasicMaterial({color:0xffffff});
    a.mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),mat,144);
    a.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    a.mesh.frustumCulled=false;a.mesh.count=0;scene.add(a.mesh);
  }
  const poles=fixtures.filter(f=>!f.jet&&!f.big);
  for(const p of poles){
    const q=poles.find(f=>f!==p&&((f.x===p.x&&f.z>p.z)||(f.z===p.z&&f.x>p.x))&&Math.hypot(f.x-p.x,f.z-p.z)<17);
    if(q)a.links.push([p,q]);
  }
  for(let x=6;x<WX-4;x+=8)for(let z=6;z<WZ-4;z+=8){
    const i=Math.floor(x/VS),k=Math.floor(z/VS);
    let j=NY-1;while(j>0&&!get(i,j,k))j--;
    if(j*VS<3||j*VS>11||![M.ROOF,M.METAL,M.MID].includes(get(i,j,k)))continue;
    const s=Math.ceil(.7/VS);
    if(!get(i-s,j,k)||!get(i+s,j,k)||!get(i,j,k-s)||!get(i,j,k+s))continue;
    a.vents.push({x,z,y:(j+1)*VS,i,j,k});
  }
}
function cityTick(dt,detail,visible){
  const a=cityMotion,m=a.mesh;
  if(!m)return;
  m.visible=!!detail;
  if(!detail)return;
  const t=a.time+=dt,part=a.part;
  m.count=0;
  function tile(x,y,z,w,h,d,rx,ry,rz,color){
    if(m.count>=144)return;
    part.position.set(x,y,z);part.rotation.set(rx,ry,rz,'YXZ');part.scale.set(w,h,d);
    part.updateMatrix();m.setColorAt(m.count,a.color.setHex(color));m.setMatrixAt(m.count++,part.matrix);
  }
  const near=(x,z)=>Math.abs(x-TK.x)<27&&Math.abs(z-TK.z)<26&&(!visible||visible(x,z));
  for(const v of a.vents){
    if(!near(v.x,v.z)||!get(v.i,v.j,v.k))continue;
    tile(v.x,v.y+.15,v.z,1.42,.32,1.42,0,0,0,0x142c42);
    for(let j=0;j<3;j++)tile(v.x,v.y+.34,v.z,1.13,.06,.14,0,t*3+v.x+j*Math.PI/3,0,0x7491a3);
    if(rnd()<dt*detail*1.7)SMOKE.spawn(v.x,v.y+.4,v.z,.58,1.5,.18,.45,.65,1.3,.18,.72,.83,.88);
  }
  for(const [p,q] of a.links){
    if(p.used||q.used||!near(p.x,p.z)||!near(q.x,q.z))continue;
    const dx=q.x-p.x,dz=q.z-p.z;
    for(let i=0;i<6;i++){
      const k=(i+.5)/6;
      tile(p.x+dx*k+Math.sin(t+p.x)*k*(1-k)*.35,5.1-2.3*k*(1-k),p.z+dz*k,
        .04,.04,Math.hypot(dx,dz)/6+.07,Math.atan2(2.3*(1-2*k),Math.hypot(dx,dz)),Math.atan2(dx,dz),0,0x101e32);
    }
  }
  for(let n=0;n<detail*10;n++){
    const x=(n*13.31+t*1.18)%WX,z=(n*31.41+Math.sin(t+n)*.58+WZ)%WZ;
    if(!near(x,z)||inWater(x,z)||get(Math.floor(x/VS),1,Math.floor(z/VS)))continue;
    tile(x,groundH(x,z)+.12+.26*Math.abs(Math.sin(t*2+n)),z,.23,.018,.16,t+n,n,t*3,0x91adc0);
  }
  if(m.count){m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true;}
}

// In the campaign, free-standing cars and containers can come loose as one piece.
const cratesToPush=[];
function loosenProp(cx,cy,cz,speed){
  const inside=([x,y,z,a,b,d])=>cx>=x&&cy>=y&&cz>=z&&cx<a&&cy<b&&cz<d;
  const car=CARS.find(p=>p.big===1&&!p.dead&&p.b[1]===0&&inside(p.b));
  const bounds=car?.b||cratesToPush.find(inside);
  if(!bounds||speed<(car?4:8))return false;
  const [x,y,z,a,b,d]=bounds,group=[];
  for(let i=x;i<a;i++)for(let k=z;k<d;k++){
    if(get(i,b+1,k))return false;
    for(let j=y;j<b;j++)if(get(i,j,k))group.push(gi(i,j,k));
  }
  if(group.length<16)return false;
  if(car){car.dead=true;car.fuse=0;}
  detach(group);destroyed+=group.length;
  const r=rigids.at(-1),factor=car?.68:.19;
  r.vel.set(TK.vx*factor,.35,TK.vz*factor);
  r.ang.set(.02,clamp(((r.pos.z-TK.z)*TK.vx-(r.pos.x-TK.x)*TK.vz)*factor*.13,-2,2),.02);
  r.massFactor=factor;
  TK.vx*=factor;TK.vz*=factor;TK.pitchV-=.26;
  sfxClank(.7);return true;
}
// The barrier is made of destructible cells. Only withdraw cells that still exist.
const gateLeaves=[];
function gateFrame(dt){
  if(LOC_ID!=='auto'||matchView)return;
  const open=Math.abs(TK.x-14)<7&&Math.abs(TK.z-80)<7;
  for(const f of gateLeaves){
    f.angle=clamp(f.angle+(open?1:-1)*dt*2,0,1);
    if(f.angle===f.last)continue;
    f.last=f.angle;
    const wanted=Math.round(f.cells.length*(1-f.angle));
    for(let i=0;i<f.cells.length;i++){
      const s=f.cells[i],m=get(s.x,s.y,s.z);
      if(i>=wanted&&!s.up&&m===s.m){s.up=true;grid[gi(s.x,s.y,s.z)]=0;markDirty(s.x,s.y,s.z);}
      if(i<wanted&&s.up&&!m){s.up=false;grid[gi(s.x,s.y,s.z)]=s.m;markDirty(s.x,s.y,s.z);}
    }
  }
}
function gateSetup(){
  gateLeaves.length=0;
  if(LOC_ID!=='auto'||matchView)return;
  for(const sign of [-1,1]){
    const cells=[];
    for(let i=c(74.85);i<c(79.6);i++){
      const x=c(14-.07),z=sign<0?i:NZ-1-i,y=c(.95),m=get(x,y,z);
      if(m===M.AWN||m===M.WALL)cells.push({x,y,z,m,up:false});
    }
    gateLeaves.push({cells,angle:0,last:0});
  }
}
