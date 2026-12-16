/* ================= TANK STATE & PHYSICS ================= */
const TK={joyRev:false,jyaw:0,load:0,x:40,z:44,h:Math.PI,vx:0,vz:0,vF:0,steer:0,yaw:0,pitch:0,pitchV:0,roll:0,rollV:0,aL:0,prevVF:0,tYaw:Math.PI,gPitch:0,wheel:0,recoil:0,
  y:0,yV:0,air:false,tPitch:0,tRoll:0,wet:false,hp:100,dmgS:[0,0,0,0,0],dead:false,deadT:0};
let tank=null;
const shadowM=new THREE.Mesh(new THREE.PlaneGeometry(3.6,4.0),new THREE.MeshBasicMaterial({map:TEX_SOFT,color:0x000000,transparent:true,opacity:0.55,depthWrite:false})); shadowM.rotation.x=-Math.PI/2; scene.add(shadowM);
function buildGameTank(){ if(tank){ scene.remove(tank.root); disposeTank(tank); } tank=makeTank(false,UP); footSet(tankFoot(tank));
  if(UP.tank==='igla')Object.assign(FOOT,{L:2.235,W:1.55,cx:0,cz:.305}); mergeStatic(tank.root); scene.add(tank.root); }
const TR=1.38;
/* v30.11: the player's collision shape follows the body — a rounded rectangle (FOOT_K of the model's footprint) turned with the hull,
   sampled every ~0.3 m so thin poles can't slip between samples. SAMP holds local [x,z,nx,nz] (point + outward normal). */
const FOOT_K=0.85, FOOT={L:TR,W:TR,cx:0,cz:0,top:2}, SAMP=[];
function footSet(f){ const L=Math.max(f.L*FOOT_K,Math.min(f.L,TR)), W=Math.max(f.W*FOOT_K,Math.min(f.W,TR)); /* never smaller than the old 1.38 m circle (capped by the model) */ Object.assign(FOOT,{L,W,cx:f.cx||0,cz:f.cz||0,top:f.top||2}); SAMP.length=0;
  const rc=Math.min(W,L,0.7), hx=W-rc, hz=L-rc, per=4*(hx+hz)+TAU*rc, n=Math.max(24,Math.ceil(per/0.22));
  for(let k=0;k<n;k++){ let t=k/n*per; const seg=[hz*2,TAU*rc/4,hx*2,TAU*rc/4,hz*2,TAU*rc/4,hx*2,TAU*rc/4]; let i=0; while(i<7&&t>seg[i]){ t-=seg[i]; i++; }
    let x,z,nx,nz; const q=Math.floor(i/2), arc=i%2===1;
    if(!arc){ const u=t-seg[i]/2; [x,z,nx,nz]=q===0?[hx+rc,-u,1,0]:q===1?[-u,-hz-rc,0,-1]:q===2?[-hx-rc,u,-1,0]:[u,hz+rc,0,1]; }
    else { const a=[0,-Math.PI/2,Math.PI,Math.PI/2][q]-t/rc, ccx=[hx,-hx,-hx,hx][q], ccz=[-hz,-hz,hz,hz][q]; nx=Math.cos(a); nz=Math.sin(a); x=ccx+nx*rc; z=ccz+nz*rc; }
    SAMP.push([x+FOOT.cx,z+FOOT.cz,nx,nz]); }
  for(let k=0;k<8;k++){ const a=k/8*TAU+0.2; SAMP.push([Math.sin(a)*W*0.55+FOOT.cx,Math.cos(a)*L*0.55+FOOT.cz,Math.sin(a),Math.cos(a)]); } }
footSet({L:TR,W:TR});
/* a thin solid post (tree trunk) of radius r against the body's rounded rectangle: push the tank out, stop it, clank */
function tankVsPost(px,pz,r){ const fx=Math.sin(TK.h), fz=Math.cos(TK.h), dx=px-TK.x, dz=pz-TK.z, lx=dx*fz-dz*fx-FOOT.cx, lz=dx*fx+dz*fz-FOOT.cz;
  const rc=Math.min(FOOT.W,FOOT.L,0.7), qx=clamp(lx,-(FOOT.W-rc),FOOT.W-rc), qz=clamp(lz,-(FOOT.L-rc),FOOT.L-rc), ex=lx-qx, ez=lz-qz, e=Math.hypot(ex,ez), pen=rc+r-e;
  if(pen<=0) return false; const ux=e>1e-4?ex/e:(Math.abs(lx)>Math.abs(lz)?Math.sign(lx):0), uz=e>1e-4?ez/e:(Math.abs(lx)>Math.abs(lz)?0:Math.sign(lz)||1);
  const nx=ux*fz+uz*fx, nz=-ux*fx+uz*fz /* world direction from the hull towards the post */, tx=TK.x-nx*pen, tz=TK.z-nz*pen; if(!tankContacts(tx,tz,CT)){ TK.x=tx; TK.z=tz; }
  const vn=TK.vx*nx+TK.vz*nz; if(vn>0){ TK.vx-=vn*nx*1.1; TK.vz-=vn*nz*1.1; if(vn>0.8){ sfxClank(Math.min(1,vn/8)); if(vn>3){ TK.pitchV+=vn*0.05; shake=Math.min(1,shake+vn*0.02); } } } return true; }
function tankContacts(px,pz,out,h=TK.h){ return voxelContacts(px,pz,out,h,UP.tank==="igla"?needleFoot:SAMP,VS,get); }
const CT=[]; let ramCD=0, transit=false;
const gate=v=>v>35.4&&v<44.6;
function maxHP(){ return Math.round(ARM_HP[UP.armor]*chs().hp); }
const WH4=[0,0,0,0];
function tankUpdate(dt,inp){
  const CHc=chs(), wet=TK.wet;
  let {vF,vL,nfx,nfz,acc,yaw}=driveTank(TK,inp,dt,CHc,ENG_V[UP.engine],ENG_A[UP.engine],
    SHD.on,(CHc.abil==='mlrs'?mlrsVK():1)*(LOC_ID==='junk'&&softArenaGround(LOC_ID,TK.x,TK.z)?.86:1),h=>tankContacts(TK.x,TK.z,CT,h));
  TK.yaw=yaw;
  let nx=TK.x+TK.vx*dt, nz=TK.z+TK.vz*dt;
  nx=clamp(nx,1.6,WX-1.6); nz=clamp(nz,1.6,WZ-1.6);
  let n=tankContacts(nx,nz,CT); const speed=Math.hypot(TK.vx,TK.vz);
  if(n&&speed>=8&&!LOC.safe&&loosenCrate(CT[0],CT[1],CT[2],speed))n=tankContacts(nx,nz,CT);
  if(n&&speed>2.5&&!LOC.safe){ if(ramCD<=0)materialBurst((CT[0]+.5)*VS,(CT[1]+.5)*VS,(CT[2]+.5)*VS,CT[3]); const pow=speed*0.6*CHc.ram; let smashed=0, hardSum=0;
    for(let k=0;k<CT.length;k+=6){ const m=CT[k+3]; if(MD[m].hard<=pow){ hardSum+=ram(CT[k],CT[k+1],CT[k+2],pow); smashed++; } }
    if(smashed){ n=tankContacts(nx,nz,CT); const slow=Math.pow(0.5,dt*smashed*0.8); TK.vx*=slow; TK.vz*=slow;
      if(hardSum>0) damageTank(hardSum*0.005*(UP.armor>=2?0.5:1)/CHc.ram*(CHc.colK||1),TK.vx,TK.vz,0,false); } }
  if(n){ let sx=0,sz=0; for(let k=0;k<CT.length;k+=6){ sx-=CT[k+4]; sz-=CT[k+5]; } const l=Math.hypot(sx,sz)||1; sx/=l; sz/=l;
    const vn=TK.vx*sx+TK.vz*sz; if(vn<0){ TK.vx-=vn*sx*1.12; TK.vz-=vn*sz*1.12; const imp=-vn;
      if(imp>2.5){ const fw=-(sx*nfx+sz*nfz), sd=-(sx*nfz-sz*nfx); TK.pitchV+=imp*0.09*fw; TK.rollV+=imp*0.07*sd; shake=Math.min(1,shake+imp*0.025); sfxThud(Math.min(1,imp/10)); sfxClank(Math.min(1,imp/8));
        if(imp>4) damageTank((imp-4)*0.8*(UP.armor>=2?0.5:1)*(chs().colK||1),-sx,-sz,0,false) /* v30.8: heavy machines (colK) shrug off crashes */;
        const dc=mix3(P.mid,P.bg,0.3); for(let k=0;k<3;k++) SMOKE.spawn(TK.x-sx*1.4,0.8,TK.z-sz*1.4,(rnd()-0.5)*2,0.8,(rnd()-0.5)*2,1,1.2,0.9,0.45,dc[0],dc[1],dc[2]); } }
    if(vn<0&&-vn>0.6&&-vn<=2.5) sfxClank(Math.min(0.5,-vn/6));
    if(speed>1.2){ scrapeT-=dt; if(scrapeT<=0){ scrapeT=0.12; sfxScrape(Math.min(1,speed/8)); if(rnd()<0.6) spark(TK.x-sx*1.5,0.6,TK.z-sz*1.5,(rnd()-0.5)*3,1+rnd()*2,(rnd()-0.5)*3,1,0.8,0.4,0.25); } }
    const c0=tankContacts(TK.x,TK.z,CT), mx=TK.x+TK.vx*dt, mz=TK.z+TK.vz*dt;
    if(tankContacts(mx,mz,CT)<=c0){ nx=mx; nz=mz; }
    else if(tankContacts(mx,TK.z,CT)<=c0){ nx=mx; nz=TK.z; TK.vz*=-0.12; }
    else if(tankContacts(TK.x,mz,CT)<=c0){ nx=TK.x; nz=mz; TK.vx*=-0.12; }
    else { nx=TK.x; nz=TK.z; TK.vx*=-0.12; TK.vz*=-0.12; } }
  for(let it=0;it<8;it++){ if(!tankContacts(nx,nz,CT)) break; let px=0,pz=0; for(let k=0;k<CT.length;k+=6){ px-=CT[k+4]; pz-=CT[k+5]; } const pl=Math.hypot(px,pz); if(pl<1e-3) break; nx+=px/pl*0.06; nz+=pz/pl*0.06; }
  const startX=TK.x, startZ=TK.z;
  TK.x=clamp(nx,1.6,WX-1.6); TK.z=clamp(nz,1.6,WZ-1.6);
  if(!transit){
    tankVsRigids(startX,startZ,dt);
    tankVsEnemies();
    trainTankMove(startX,startZ,TK.x,TK.z);
  }
  vF=TK.vx*nfx+TK.vz*nfz; TK.vF=vF;
  terrainUpdate(dt);
  const aL=(vF-TK.prevVF)/Math.max(dt,1e-3); TK.prevVF=vF; TK.aL+=(aL-TK.aL)*Math.min(1,dt*10);
  const pT=clamp(-TK.aL*0.0058,-0.17,0.17)+TK.tPitch, rT=clamp(vF*yaw*0.0048,-0.15,0.15)+TK.tRoll;
  TK.pitchV+=((pT-TK.pitch)*70-TK.pitchV*8.5)*dt; TK.pitch+=TK.pitchV*dt; TK.rollV+=((rT-TK.roll)*80-TK.rollV*9)*dt; TK.roll+=TK.rollV*dt;
  TK.wheel+=vF*dt/0.56; { const yr=TK.yaw||0; TK.wR=(TK.wR||0)+(vF-yr*1.2)*dt/0.56; TK.wL=(TK.wL||0)+(vF+yr*1.2)*dt/0.56; }
  const slip=Math.abs(vL)>2.5||(Math.abs(acc)>20&&Math.abs(vF)>1);
  if(slip&&rnd()<0.6&&!wet){ const dc=mix3(P.side,[1,1,1],0.15); const bx=TK.x-nfx*1.0, bz=TK.z-nfz*1.0; SMOKE.spawn(bx+(rnd()-0.5)*2,0.3,bz+(rnd()-0.5)*0.5,(rnd()-0.5),0.6,(rnd()-0.5),0.6,1.4,0.9,0.35,dc[0],dc[1],dc[2]); }
  if(wet&&speed>0.8&&rnd()<0.8){ const w=mix3(P.glass,[1,1,1],0.3); const s=WHL[(rnd()*4)|0], ch=Math.cos(TK.h), sh=Math.sin(TK.h); const wx=TK.x+s[0]*ch+s[1]*sh, wz=TK.z-s[0]*sh+s[1]*ch;
    spark(wx,0,wz,(rnd()-0.5)*3+TK.vx*0.3,2+rnd()*3,(rnd()-0.5)*3+TK.vz*0.3,w[0],w[1],w[2],0.5); if(rnd()<0.4) SMOKE.spawn(wx,0.1,wz,0,0.6,0,0.7,1.6,0.7,0.4,w[0]*0.85,w[1]*0.9,w[2]); }
  const d=DEB; for(let i=0;i<d.n;i++){ const ox=d.px[i]-TK.x, oz=d.pz[i]-TK.z; if(d.py[i]>2.2+TK.y) continue; const q=ox*ox+oz*oz; if(q>2.4) continue; const l=Math.sqrt(q)+0.01;
    d.px[i]=TK.x+ox/l*1.56; d.pz[i]=TK.z+oz/l*1.56; d.vx[i]=ox/l*(1+speed*0.6)+TK.vx*0.5; d.vz[i]=oz/l*(1+speed*0.6)+TK.vz*0.5; d.vy[i]=1+speed*0.25*rnd(); d.rest[i]=0; }
}
// Several rays across the leading edge test occupied material, including the
// far end of a horizontal trunk. Transfer one normal impulse per body per step.
function tankVsRigids(fromX,fromZ,dt){
  const speed=Math.hypot(TK.vx,TK.vz);
  if(!rigids.length||speed<.01)return;
  const dx=TK.vx/speed,dz=TK.vz/speed;
  const alignment=Math.abs(Math.sin(TK.h)*dx+Math.cos(TK.h)*dz);
  const reach=FOOT.W+(FOOT.L-FOOT.W)*alignment+speed*dt;
  for(let i=rigids.length-1;i>=0;i--){
    const r=rigids[i];
    if(r.pole||Math.hypot(fromX-r.pos.x,fromZ-r.pos.z)>r.radius+reach+FOOT.W)continue;
    let t=Infinity,x,y,z;
    for(const side of [0,-.4,.4,-.8,.8]){
      const ax=fromX+dz*FOOT.W*side,az=fromZ-dx*FOOT.W*side;
      for(let ay=TK.y+.14;ay<TK.y+FOOT.top;ay+=Math.max(.2,VS)){
        const test=rigidRay(r,ax,ay,az,dx,0,dz,reach-.42*side*side);
        if(test<t){t=test;x=ax+dx*t;y=ay;z=az+dz*t;}
      }
    }
    if(!Number.isFinite(t))continue;
    const relative=(TK.vx-r.vel.x)*dx+(TK.vz-r.vel.z)*dz;
    if(relative<=0)continue;
    const mass=Math.max(.09,r.mass),gain=relative/(1+mass),loss=gain*mass;
    TK.vx-=dx*loss;TK.vz-=dz*loss;
    TK.x=fromX+TK.vx*dt;TK.z=fromZ+TK.vz*dt;
    r.vel.x+=dx*gain;r.vel.z+=dz*gain;
    r.ang.y+=clamp(((z-r.pos.z)*dx-(x-r.pos.x)*dz)*gain/(.4+r.radius*r.radius),-1,1);
    r.sleep=false;r.still=0;
    if(relative>2.5){
      TK.pitchV-=Math.min(.7,loss*.075);sfxThud(Math.min(1,loss*.13));
      chipRigid(r,i,x,y,z,clamp(.11*relative,.32,1.22));
    }
  }
}
function terrainUpdate(dt){ const ch=Math.cos(TK.h), sh=Math.sin(TK.h);
  for(let i=0;i<4;i++){ const lx=WHL[i][0], lz=WHL[i][1]; WH4[i]=groundH(TK.x+lx*ch+lz*sh, TK.z-lx*sh+lz*ch); }
  const tgt=(WH4[0]+WH4[1]+WH4[2]+WH4[3])/4;
  TK.tPitch=Math.atan2(((WH4[2]+WH4[3])-(WH4[0]+WH4[1]))/2,1.76);
  TK.tRoll=Math.atan2(((WH4[0]+WH4[2])-(WH4[1]+WH4[3]))/2,2.16);
  const rate=(tgt-(TK.ptgt??tgt))/Math.max(dt,1e-3); TK.ptgt=tgt; const dP=TK.tPitch-(TK.ptP??TK.tPitch), dR=TK.tRoll-(TK.ptR??TK.tRoll); TK.ptP=TK.tPitch; TK.ptR=TK.tRoll;
  TK.pitchV+=dP*9; TK.rollV+=dR*9;
  if(TK.y>tgt+0.004) TK.yV-=22*dt; else { TK.yV+=((tgt-TK.y)*260-TK.yV*13)*dt; if(rate>0.4) TK.yV=Math.max(TK.yV,rate*1.6); }
  const wasAir=TK.air, vyBefore=TK.yV; TK.y+=TK.yV*dt; if(TK.y<tgt-0.12){ TK.y=tgt-0.12; if(TK.yV<0) TK.yV*=0.3; }
  TK.air=TK.y>tgt+0.05;
  if(wasAir&&!TK.air&&vyBefore<-2){ const k=Math.min(1,-vyBefore/7); TK.pitchV+=(rnd()-0.4)*1.2*k; TK.rollV+=(rnd()-0.5)*0.9*k; shake=Math.min(1,shake+0.15*k); sfxThud(0.4+0.6*k);
    const dc=mix3(P.side,[1,1,1],0.12); for(let n=0;n<5;n++) SMOKE.spawn(TK.x+(rnd()-0.5)*2.4,0.2,TK.z+(rnd()-0.5)*2.4,(rnd()-0.5)*2,0.5,(rnd()-0.5)*2,0.8,1.5,0.8,0.4,dc[0],dc[1],dc[2]); }
  const dep=-groundH(TK.x,TK.z); TK.wet=dep>0.28&&inWater(TK.x,TK.z); }
function ram(cx,cy,cz,pow){
  const {removed:rem,hardSum:hs}=carveRam(get,(x,y,z)=>{grid[gi(x,y,z)]=0; markDirty(x,y,z);},m=>MD[m].hard,VS,cx,cy,cz,pow);
  if(!rem.length) return 0; destroyed+=rem.length/4; let glass=0;
  for(let r=0;r<rem.length;r+=4){ const m=rem[r+3]; if(MD[m].glass) glass++; if(rnd()>0.7) continue; voxelColor(m,rem[r],rem[r+1],rem[r+2],col);
    debSpawn((rem[r]+0.5)*VS,(rem[r+1]+0.5)*VS,(rem[r+2]+0.5)*VS,TK.vx*(0.8+0.5*rnd())+(rnd()-0.5)*3,1.5+rnd()*4,TK.vz*(0.8+0.5*rnd())+(rnd()-0.5)*3,col[0],col[1],col[2],VS*(0.6+0.4*rnd())); }
  const GL=P.glass; for(let k=0;k<glass*2;k++) spark((cx+0.5)*VS,(cy+0.5)*VS,(cz+0.5)*VS,(rnd()-0.5)*6+TK.vx*0.5,rnd()*5,(rnd()-0.5)*6+TK.vz*0.5,GL[0],GL[1],GL[2],0.5+0.5*rnd());
  if(glass) sfxGlass(0.5); else if(ramCD<=0){ sfxThud(0.6); ramCD=0.12; }
  structural(rem);
  for(let i=0;i<rem.length;i+=4)if(rem[i+1]*VS<1.6&&(rem[i+3]===M.METAL||rem[i+3]===M.CRED))
    breakFixture((rem[i]+.5)*VS,(rem[i+2]+.5)*VS,TK.vx,TK.vz);
  return hs; }
function damageTank(amount,dx,dz,top,hostile=true){ if(DECOY.on){ protHit(DECOY.obj,amount*DECOY.mul,true); return; } if(LOC.safe||transit||TK.dead||amount<=0.05) return; if(SHD.on){ shieldHit(amount*0.9); return; }
  const ch=Math.cos(TK.h), sh=Math.sin(TK.h), l=Math.hypot(dx,dz)||1, lx=(dx*ch-dz*sh)/l, lz=(dx*sh+dz*ch)/l; if(chs().frontK&&lz>0.55&&!top) amount*=chs().frontK;
  TK.hp-=amount;
  if(hostile){TK.redFlash=1; pulse($("#hpBar"),[{translate:(-3*dx/l)+"px "+(-3*dz/l)+"px"},{translate:"0px 0px"}],140); armHit(amount,dx,dz,top); }
  else ARM.ghost=Math.max(TK.hp/maxHP(),ARM.ghost-amount/maxHP());
  const a=amount/maxHP()*2.6, S=TK.dmgS;
  S[0]=Math.min(1,S[0]+Math.max(0,lz)*a); S[1]=Math.min(1,S[1]+Math.max(0,-lz)*a); S[2]=Math.min(1,S[2]+Math.max(0,lx)*a); S[3]=Math.min(1,S[3]+Math.max(0,-lx)*a); S[4]=Math.min(1,S[4]+(top||0)*a);
  if(hostile&&amount>1.5) screenFlash(Math.min(0.55,amount/45),true);
  if(hostile&&amount>2){ const hb=$('#hpBar'); hb.classList.remove('flash'); void hb.offsetWidth; hb.classList.add('flash'); }
  if(TK.hp<=0){ TK.hp=0; killTank(); } }
function killTank(){ TK.dead=true; TK.deadT=2.6; drvDeath(); TK.vx*=0.2; TK.vz*=0.2;
  BLASTS.spawn(TK.x,TK.y+1.35,TK.z,1.9);
  for(let k=0;k<70;k++){ const a=rnd()*TAU, s=8+14*rnd(); spark(TK.x,1.5,TK.z,Math.cos(a)*s,4+rnd()*8,Math.sin(a)*s,1,0.85,0.5,0.6+0.6*rnd()); }
  shake=1; sfxBoom(1.5); banner({cn:'击毁',ru:'Танк подбит',sub:'эвакуация в лагерь · −20% лома'}); onTankLost(); }

