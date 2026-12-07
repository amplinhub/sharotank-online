/* ================= MAIN LOOP ================= */
const netArenaPanel=$('#netArena');
let last=performance.now(), fpsS=60, lampT=0, saveT=0, tankSh=null;
function frame(now){ requestAnimationFrame(frame); SHT.frame++; let dt=(now-last)/1000; last=now; if(!ready || !netArenaPanel.hidden) return; const rdt=dt; dt=Math.min(dt,window.__DT_MAX||1/30); if(hitStop>0){ hitStop-=rdt; dt*=0.12; }
  fpsS+=((1/Math.max(rdt,1e-3))-fpsS)*0.05;
  if(GAR.open){ garUpdate(dt,now); if(SND.ctx&&!SND.muted) engineUpdate(dt,false); renderer.render(GAR.scene,GAR.cam); fpsEl.textContent=Math.round(fpsS)+' FPS'; return; }
  if(PAUSED){ renderer.render(scene,camera); return; }
  const inp=readInput(); if(helpOpen||ctrlOpen||transit||TK.dead){ inp.throttle=0; inp.steer=0; inp.fire=false; inp.joy=null; } if(SHD.on){ inp.throttle=0; inp.steer=0; inp.joy=null; inp.hb=true; }
  tankUpdate(dt,inp); if(!transit) gatesUpdate(dt);
  if(transit) { renderer.render(scene,camera); return; }
  const T=tank; T.root.position.set(TK.x,TK.y,TK.z); T.root.rotation.y=TK.h; T.susp.rotation.set(TK.pitch,0,TK.roll);
  const sk=STAB_K[UP.stab]; T.stab.rotation.set(-TK.pitch*sk,0,-TK.roll*sk);
  for(let i=0;i<T.wheels.length;i++){ const w=T.wheels[i], u=w.userData, st=u.st!=null?u.st:(i<2?1:0), wi=u.wi!=null?u.wi:i; T.spins[i].rotation.x=(w.position.x>0.05?(TK.wR||0):w.position.x<-0.05?(TK.wL||0):TK.wheel)*(u.rs||1); if(st) w.rotation.y=clamp(TK.steer,-0.42,0.42)*st; w.position.y=(u.y0!=null?u.y0:0.56)+(wi>=0?clamp(WH4[wi]-TK.y,-0.14,0.14):0); }
  if(T.bogies) rszBogies(T);
  for(const sp of T.spinners) sp.rotation.y+=dt*2.5;
  const gh=groundH(TK.x,TK.z); shadowM.visible=false; shadowsBegin(); shadowAdd(TK.x,TK.z,3.9,TK.y-gh,0.55); tankTracks(dt);
  T.root.updateMatrixWorld(true);
  aimIdleTick(dt,inp); updateAim(); if(TUT.fire) tutAim();
  /* v30.5: aim from the turret's own axis, not the hull centre — on «РСЗО-537» the mount sits 1.7 m forward and close side targets were missed by ~2 m */
  T.stab.getWorldPosition(_tPiv);
  const w=WEAP[wcur]; const tgt=Math.hypot(AIM.x-_tPiv.x,AIM.z-_tPiv.z)>0.8?Math.atan2(AIM.x-_tPiv.x,AIM.z-_tPiv.z):AIM.yawRel;
  TK.tYaw=turretYaw(TK.tYaw,tgt,wcur===0?3.4:2.4,dt); T.turret.rotation.y=wrapA(TK.tYaw-TK.h);
  const arc=chs().arc; if(arc){ const rel=clamp(wrapA(TK.tYaw-TK.h),-arc,arc); TK.tYaw=TK.h+rel; T.turret.rotation.y=rel; } const arcOk=!arc||Math.abs(wrapA(tgt-TK.h))<arc+0.15;
  T.root.updateMatrixWorld(true); T.gun.getWorldPosition(piv);
  const depL=chs().dep?chs().dep(T.turret.rotation.y):-0.32; TK.gPitch=gunPitch(TK.gPitch,solvePitch(piv.x,piv.y,piv.z,AIM.x,AIM.y,AIM.z,(wcur===1&&isRail())?RAILW:w),depL,dt); T.gun.rotation.x=-TK.gPitch;
  if(wswap>0) T.gun.rotation.x+=Math.sin((1-wswap/0.35)*Math.PI)*0.6;
  T.root.updateMatrixWorld(true); tankDamageUniforms(T);
  LINES.begin();
  weaponsUpdate(dt,inp.fire&&(!LOC.safe||TUT.fire)&&!TK.dead&&arcOk); projUpdate(dt); predictImpact();
  navUpdate(dt); enemiesUpdate(dt); tgtUpdate(dt); arenaGlassTick(); brkUpdate(dt); bossUI(dt); dronesUpdate(dt); mlrsUpdate(dt); drvTick(dt); gibsUpdate(dt); pickupsUpdate(dt); fallersUpdate(dt); delaysUpdate(dt); holdUpdate(dt,now/1000); v9Update(dt,now/1000); v10Update(dt); v11Update(dt); v12Update(dt,now/1000);
  enemyShadows(); campShadows(); shadowsEnd(); cratesUpdate(dt,now); sfxLUpdate(dt); campDecorUpdate(now/1000); ridesUpdate(dt); victoryFlagsUpdate(dt,now/1000); tracksUpdate(dt); shockUpdate(dt); lightsT-=dt; if(lightsT<=0){ lightsT=0.5; lightsRefresh(); } lodUpdate(dt);
  carsUpdate(dt); debUpdate(dt); rigidUpdate(dt); spkUpdate(dt); SMOKE.update(dt); FIRE.update(dt); flashUpdate(dt); LINES.end();
  soldiersUpdate(dt,now/1000); zonesUpdate(); hqUpdate(); tutUpdate(dt,now/1000);
  T.beacon.visible=(now%1200)<600; SND.tick=Math.max(0,SND.tick-dt); SND.pk=Math.max(0,(SND.pk||0)-dt); SND.etk=Math.max(0,(SND.etk||0)-dt); SND.cl=Math.max(0,(SND.cl||0)-dt); ramCD-=dt;
  if(TK.hp<maxHP()*0.4&&!LOC.safe&&rnd()<0.25*(1-TK.hp/maxHP())+0.04){ const sm=mix3(P.dark,P.bg,0.2); SMOKE.spawn(TK.x-Math.sin(TK.h)*1.1,TK.y+1.6,TK.z-Math.cos(TK.h)*1.1,(rnd()-0.5)*0.6,1.4,(rnd()-0.5)*0.6,0.6,1.3,1.4,0.5,sm[0],sm[1],sm[2]); }
  if(TK.dead){ TK.deadT-=dt; if(rnd()<0.6){ const sm=mix3(P.dark,P.bg,0.15); SMOKE.spawn(TK.x+(rnd()-0.5),TK.y+1.5,TK.z+(rnd()-0.5),(rnd()-0.5),2,(rnd()-0.5),1,1.6,1.6,0.6,sm[0],sm[1],sm[2]); }
    if(TK.deadT<=0&&!transit){ TK.dead=false; ST.scrap=Math.floor(ST.scrap*0.8); TK.hp=Math.round(maxHP()*0.35); goLocation('camp',null,{x:CAMP_DOOR.x,z:CAMP_DOOR.z,h:CAMP_DOOR.h}); } }
  if(dirty.size){ const t0=performance.now(); for(const ci of dirty){ buildChunk(ci); dirty.delete(ci); if(performance.now()-t0>10) break; } }
  lampT-=dt; if(lampT<=0){ lampT=0.25; checkLamps(); if(groundDirty){ gtex.needsUpdate=true; groundDirty=0; } }
  if(SND.ctx&&!SND.muted) engineUpdate(dt,true);
  camUpdate(dt); camera.updateMatrixWorld(); shadowFollow(); shadowMark(rdt); xrayUpdate(dt); xrayEnemies(dt); missionTargets(); tringsUpdate(now/1000); arrowUpdate(); hudUpdate(dt); popsUpdate(dt); flashUpdateUI(rdt); if(mcOpen) pvRender(rdt);
  if(toastT>0){ toastT-=dt; if(toastT<=0) $('#toast').hidden=true; }
  saveT+=dt; if(saveT>8){ saveT=0; save(); }
  dynResUpdate(rdt); lampsFrame(); fpsEl.textContent=Math.round(fpsS)+' FPS'+(menuOpen?' · '+QUALITY[Q].label+(DYN.scale<0.999?' · '+Math.round(DYN.scale*100)+'%':''):'');
  autoQ(rdt);
  renderer.render(scene,camera); }

loadPalette(0);
if(matchView){
  window.openMatchWorld=(quality='low')=>{
    LOC_ID=matchDistrict; LOC=LOCS[LOC_ID]; buildGameTank();
    rebuild(quality,BATTLE_STEP); tank.root.visible=false;
    const original=grid.slice(), changed=new Set(), shells=new Map();
    const initialLamps=LAMPS.map(l=>l.alive);
    shadowM.visible=false;
    for(const gate of GATES) gate.m.visible=false;
    return {renderer,scene,camera,graphics:THREE,groundH,disposeModel:disposeTank,
      makeModel(color){
        const model=makeArenaTank(color,quality);
        mergeStatic(model.root);
        model.root.traverse(o=>{if(o.isMesh&&!o.material.isMeshBasicMaterial) o.castShadow=true;});
        return model;
      },
      collisionGrid:()=>({size:[NX,NY,NZ],step:VS,cells:grid,terrain:HM,water:LOC.water,bases:LOC.arena.bases,pads:LOC.arena.pads,foot:SAMP,hardness:MD.map(m=>m?.hard||0),
        panes:ARENA.panes.map(({x,y,z,v,hw,hd})=>({x,y,z,v,hw,hd})),
        pivot:tank.gun.getWorldPosition(piv).toArray(),
        muzzles:[tank.mgMuz[0].getWorldPosition(muz).toArray(),tank.cnMuz.getWorldPosition(muz).toArray()]}),
      resetMap(){
        grid.set(original);
        for(const ci of changed) buildChunk(ci);
        changed.clear();
        while(rigids.length) removeRigid(rigids.length-1);
        for(const gib of GIBS) scene.remove(gib.m);
        GIBS.length=0;
        for(const v of VEHS){ for(const p of v.parts) p.dead=false; vehLod(v); }
        LAMPS.forEach((lamp,i)=>{lamp.alive=initialLamps[i];}); lampMatrices(); lightsRefresh();
        DEB.n=SMOKE.n=FIRE.n=0;
        if(marks.length){ marks.length=0; drawGround(); }
        for(const p of ARENA.panes) p.m.visible=true;
      },
      breakPanes(indices,animate){
        for(const i of indices){
          const p=ARENA.panes[i];
          if(p?.m.visible){ if(animate) paneBreak(p); else p.m.visible=false; }
        }
      },
      updateVoxels(indices,showEffects=false,rammed=[],falls=[],chips=[]){
        for(const group of falls) detach(group);
        const fromRam=new Set(rammed), fromBullet=new Set(chips),fragments=[],ramFragments=[],bulletFragments=[];
        for(const i of indices){
          const material=grid[i];
          if(!material) continue;
          const x=i%NX, y=Math.floor(i/(NX*NZ)), z=Math.floor(i/NX)%NZ;
          if(showEffects) (fromRam.has(i)?ramFragments:fromBullet.has(i)?bulletFragments:fragments).push(x,y,z,material);
          grid[i]=0; markDirty(x,y,z);
        }
        for(const ci of dirty){buildChunk(ci);changed.add(ci);}
        if(dirty.size){ vehsCheck(showEffects); checkLamps(); lightsRefresh(); }
        dirty.clear();
        const impacts=[];
        for(const [rem,kind] of [[fragments,'shell'],[ramFragments,'ram'],[bulletFragments,'bullet']]){
          if(!rem.length) continue;
          let x=0,y=0,z=0;
          for(let i=0;i<rem.length;i+=4){ x+=rem[i]+.5; y+=rem[i+1]+.5; z+=rem[i+2]+.5; }
          const scale=VS*4/rem.length;
          x*=scale; y*=scale; z*=scale;
          throwImpactDebris(rem,x,y,z,kind,1,0,0);
          if(kind==='shell'){
            groundFlash(x,z,6,P.glow2,.35);
            const color=P.glow2;
            FIRE.spawn(x,y+.4,z,0,0,0,4,5,.18,.9,color[0],color[1],color[2]);
            for(let i=0;i<7;i++) SMOKE.spawn(x,y,z,(rnd()-.5)*4,1+rnd()*2,(rnd()-.5)*4,1.6,1.5,1.6,.5,...P.dark);
          }
          impacts.push({x,z,kind});
        }
        return impacts;
      },
      muzzle(shot){
        if(shot.weapon!==0) groundFlash(shot.x,shot.z,5,P.glow2,.18);
        FIRE.spawn(shot.x,shot.y,shot.z,0,0,0,shot.weapon===0?.65:2.4,3,.09,1,1,.85,.5);
      },
      effects(dt,shots){
        LINES.begin();
        const activeShells=new Set();
        for(const shot of shots){
          const kind=WIDS[shot.weapon];
          let mesh=null;
          if(shot.weapon){
            activeShells.add(shot.id);
            if(!shells.has(shot.id)){
              mesh=getShell(); mesh.scale.setScalar(shot.weapon===2?.7:1); shells.set(shot.id,mesh);
            }else mesh=shells.get(shot.id);
          }
          drawProjectile({...shot,mesh},kind,shot.vx*dt,shot.vy*dt,shot.vz*dt);
        }
        for(const [id,mesh] of shells) if(!activeShells.has(id)){ freeProj({mesh}); shells.delete(id); }
        debUpdate(dt); rigidUpdate(dt); gibsUpdate(dt); spkUpdate(dt); SMOKE.update(dt); FIRE.update(dt);
        flashUpdate(dt); LINES.end();
        if(groundDirty){ gtex.needsUpdate=true; groundDirty=0; }
      },
      follow(player,opponents,dt,width,height){
        Object.assign(TK,{x:player.x,y:groundH(player.x,player.z),z:player.z,vx:player.vx||0,vz:player.vz||0});
        AIM.x=TK.x+Math.sin(player.yaw)*12; AIM.z=TK.z+Math.cos(player.yaw)*12;
        camUpdate(dt); camera.updateMatrixWorld(); shadowFollow(); shadowMark(dt); lampsFrame();
        xrayUpdate(dt,width,height);
        let i=0;
        const pr=renderer.getPixelRatio();
        for(const p of opponents){
          if(!p.hp||p.id===player.id||i>=XR.e.value.length) continue;
          const y=groundH(p.x,p.z)+1.2;
          if(!cameraOccludes(p.x,y,p.z,1.4)) continue;
          const a=toScreen(p.x,y,p.z,width,height),b=toScreen(p.x+4,y,p.z,width,height);
          _xv.set(p.x,y,p.z).applyMatrix4(camera.matrixWorldInverse);
          XR.e.value[i++].set(a[0]*pr,(height-a[1])*pr,Math.abs(b[0]-a[0])*pr,-_xv.z);
        }
        while(i<XR.e.value.length) XR.e.value[i++].set(0,0,0,0);
      }};
  };
} else {
const hadSave=loadSave(); if(!hadSave){ TK.hp=ARM_HP[0]; refillAmmo(); } tutLoad(hadSave);
buildGameTank(); updateWeaponUI(); setQualityUI(); rankUI(); objUI(); if(touchDev) aimMode='stick';
$('#loadq').textContent=touchDev?'старт на низком, дальше по FPS':'старт на среднем, дальше по FPS';
requestAnimationFrame(()=>setTimeout(()=>{ try{ const gd=gfxLoad(); Q=qMode!=='auto'?qMode:(gd&&QUALITY[gd.q]?gd.q:(touchDev?'low':'med')); setQualityUI(); rebuild(Q); }catch(err){ $('#loadq').textContent='Ошибка: '+err.message; throw err; }
  $('#load').hidden=true; helpShow(); last=performance.now(); requestAnimationFrame(frame); },30));
}
/* v26 debug: jump straight into a boss fight (story progress is restored after the win) */
const DBG_SIDE={cem:'W',junk:'N',auto:'E',park:'S'};
function dbgBoss(t){ const i=STORY.findIndex(m=>m.boss&&m.k===t); if(i<0||transit) return; DRV.dbg=true; if(MS.dbgRet==null&&MS.i!==i) MS.dbgRet=MS.i; MS.i=i; MS.active=true; MS.prog=0; objUI(); save();
  if(menuOpen) $('#bMenu').click(); TK.hp=Math.max(TK.hp,maxHP()); toast('Отладка · бой: '+(ENAME[t]||t)); goLocation(STORY[i].loc,DBG_SIDE[STORY[i].loc]); }
$('#bDbg').addEventListener('click',()=>{ const r=$('#dbgBoss'); r.hidden=!r.hidden; $('#bDbg').textContent=r.hidden?'Отладка ▸':'Отладка ▾'; });
document.querySelectorAll('#dbgBoss [data-boss]').forEach(b=>b.addEventListener('click',e=>{ e.stopPropagation(); dbgBoss(b.dataset.boss); }));
window.__dbg={meiChat:()=>meiChat(),get MEI_TANK(){return MEI_TANK},get MEI_BUY(){return MEI_BUY},setAimMode:m=>{ aimMode=m; },get TRAIN(){return TRAIN},get FORD(){return FORD},get TOWER(){return TOWER},get PROT(){return PROT},get WAVE(){return WAVE},get FAIL(){return FAIL},get CAMPP(){return CAMPP},get RAGS(){return RAGS},get BUBS(){return BUBS},get CHAT(){return CHAT},get JAM(){return JAM},get MEI(){return MEI},get VOX_W(){return VOX_W},pplTank,ragStart,civDie,pplSay,chatReinf,chatTick,meiAdvice,storyKind,towerFall,CLOUD,cloudNow,cloudMerge,cloudArrive,cloudTick,LION_AIM,tankFoot,FOOT,footSet,tankContacts,tankVsPost,SHRC,FLEET_FOOT,makeMechanic,makeLyingMech,mechIdle,lyingUpdate,makeTank,MD,TUT,get TUT_W1(){return TUT_W1},get TUT_TG(){return TUT_TG},tutRestart,tutHintShow,get ctrlOpen(){return ctrlOpen},get mcOpen(){return mcOpen},VFLAGS,victoryFlag,flagAmbush,get ENTRY(){return ENTRY},sfxDrumRoll,get GAMB(){return GAMB},HQ,get LAMPS(){return LAMPS},dbgWall,coverFind,coverAt,lifeTry,lifeBusy,mlrsVK,AMMO_CAP,wrapA,get PAUSED(){return PAUSED},findLock,DRV,drvKill,drvBossWin,drvSync,drvTop,drvOpen,drvTab,drvCardOpen,drvNote,medalsCheck,get MEDALS(){return MEDALS},get AVATARS(){return AVATARS},get MLRS(){return MLRS},tankStep:(dt,inp)=>tankUpdate(dt,inp),mlrsPress,rszBogies,enemyHit,enemiesLeft,droneDie,get LOC_ID(){return LOC_ID},get WEAP(){return WEAP},get BOSS(){return BOSS},ARENA,get transit(){return transit},GD,gdLaunch,gdBoom,EW,rdDie,MAG,magPress,makePickup,CDK,get gdOk(){return gdOk()},autoQ,CAS,sun,SHR,get REALSH(){return REALSH},get GTILE(){return GTILE},DYN,get qMode(){return qMode},ARM,civMake,gaitPose,makeSoldier,CIVL:CIV,GAR,losClear,navOk,CHASSIS,selectTank,SHD,STL,BEE,shieldToggle,get tank(){return tank},buildGameTank,forceWin:()=>completeMission(),killTank,STORY,MXTRA,SEEN,radioSay,openMC,zontOn,eShoot,get proj(){return proj},RDR,ART,CIV,FLG,TLS,AIMIDLE,useArt,computeFlagPoints,flagPoints,MISSIONS,missionAt,objUI,get LOCS(){return LOCS},TK,UP,ST,updateWeaponUI,get LOC(){return LOC_ID},get Q(){return Q},goLocation,openGarage,closeGarage,rebuild,explode:(x,z)=>explode(x,1,z,1.7,1,0,-1,0,'shell',null),
  crater:(x,z)=>craterAt(x,z,1.6,0.3),sim:(n)=>{const o=[];for(let i=0;i<n;i++){tankUpdate(1/60,{throttle:1,steer:0,hb:false,joy:null,fire:false});if(i%4===0)o.push([+TK.z.toFixed(1),+TK.y.toFixed(3),+TK.pitch.toFixed(3),TK.air?1:0]);}return o;},damage:(a,dx,dz)=>damageTank(a,dx,dz,0),groundH,GATES,get gx(){return gx},get GS(){return GS},get ROADS(){return ROADS},get VS(){return VS},get,raycast,RH,get XRK(){return xrK},XR,HOLD,NAV,navPath,VEHS,pvSet,pvRender,renderer,scene,CRATES,get hitStop(){return hitStop},ENEMIES,PICKUPS,DRONES,MS,AIM,spawnEnemy,killEnemy,eRemove,LOC_STATE,toScreen,craterAt,get xr(){return XR.r.value},get wcur(){return wcur},switchWeapon};
