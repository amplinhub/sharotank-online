/* ================= MAIN LOOP ================= */
const netArenaPanel=$('#netArena');
const reviewTick=matchView||OFFLINE?null:setupReview(()=>DRV.nick,SAVE_KEY);
let last=performance.now(), fpsS=60, lampT=0, saveT=0, tankSh=null;
function frame(now){ requestAnimationFrame(frame); SHT.frame++; let dt=(now-last)/1000; last=now; if(!ready) return;
  if(reviewTick){
    if(document.body.classList.contains("arena-driving"))reviewTick(dt,document.body.classList.contains("arena-duel")?"duel":"ffa");
    else if(netArenaPanel.hidden&&$("#help").hidden&&!PAUSED&&!GAR.open)reviewTick(dt,"solo");
  }
  if(!netArenaPanel.hidden){ drvOnlineTick(Math.min(dt,.25)); return; }
  const rdt=dt; dt=Math.min(dt,window.__DT_MAX||1/30); if(hitStop>0){ hitStop-=rdt; dt*=0.12; }
  fpsS+=((1/Math.max(rdt,1e-3))-fpsS)*0.05;
  if(GAR.open){ garUpdate(dt,now); if(SND.ctx&&!SND.muted) engineUpdate(dt,false); renderer.render(GAR.scene,GAR.cam); fpsEl.textContent=Math.round(fpsS)+' FPS'; return; }
  if(PAUSED){ renderer.render(scene,camera); return; }
  const inp=readInput(); if(helpOpen||ctrlOpen||transit||TK.dead){ inp.throttle=0; inp.steer=0; inp.fire=false; inp.joy=null; } if(SHD.on){ inp.throttle=0; inp.steer=0; inp.joy=null; inp.hb=true; }
  gateFrame(dt);tankUpdate(dt,inp); if(!transit) gatesUpdate(dt);
  if(transit) { renderer.render(scene,camera); return; }
  const T=tank; T.root.position.set(TK.x,TK.y,TK.z); T.root.rotation.y=TK.h; T.susp.rotation.set(TK.pitch,0,TK.roll);
  const sk=STAB_K[UP.stab]; T.stab.rotation.set(-TK.pitch*sk,0,-TK.roll*sk);
  for(let i=0;i<T.wheels.length;i++){ const w=T.wheels[i], u=w.userData, st=u.st!=null?u.st:(i<2?1:0), wi=u.wi!=null?u.wi:i; T.spins[i].rotation.x=(w.position.x>0.05?(TK.wR||0):w.position.x<-0.05?(TK.wL||0):TK.wheel)*(u.rs||1); if(st) w.rotation.y=clamp(TK.steer,-0.42,0.42)*st; w.position.y=(u.y0!=null?u.y0:0.56)+(wi>=0?clamp(WH4[wi]-TK.y,-0.14,0.14):0); }
  if(T.bogies) rszBogies(T);
  for(const sp of T.spinners) sp.rotation.y+=dt*2.5;
  const gh=groundH(TK.x,TK.z); shadowM.visible=false; shadowsBegin(); shadowAdd(TK.x,TK.z,3.9,TK.y-gh,0.55); tankTracks(dt);
  T.root.updateMatrixWorld(true);
  aimIdleTick(dt,inp); updateAim(); if(TUT.fire&&!TCH.active) tutAim();
  /* v30.5: aim from the turret's own axis, not the hull centre — on «РСЗО-537» the mount sits 1.7 m forward and close side targets were missed by ~2 m */
  T.stab.getWorldPosition(_tPiv);
  const w=WEAP[wcur]; const tgt=Math.hypot(AIM.x-_tPiv.x,AIM.z-_tPiv.z)>0.8?Math.atan2(AIM.x-_tPiv.x,AIM.z-_tPiv.z):AIM.yawRel;
  TK.tYaw=turretYaw(TK.tYaw,tgt,wcur===0?3.4:2.4,dt); T.turret.rotation.y=wrapA(TK.tYaw-TK.h);
  const arc=chs().arc; if(arc){ const rel=clamp(wrapA(TK.tYaw-TK.h),-arc,arc); TK.tYaw=TK.h+rel; T.turret.rotation.y=rel; } const arcOk=!arc||Math.abs(wrapA(tgt-TK.h))<arc+0.15;
  T.root.updateMatrixWorld(true); T.gun.getWorldPosition(piv);
  const depL=chs().dep?chs().dep(T.turret.rotation.y):-0.32; TK.gPitch=gunPitch(TK.gPitch,solvePitch(piv.x,piv.y,piv.z,AIM.x,AIM.y,AIM.z,(wcur===1&&isRail())?RAILW:w),depL,dt); T.gun.rotation.x=-TK.gPitch;
  if(wswap>0) T.gun.rotation.x+=Math.sin((1-wswap/0.35)*Math.PI)*0.6;
  if(TK.redFlash>0){
    TK.redFlash=Math.max(0,TK.redFlash-dt*6);
    for(const m of Object.values(T.mats))m.emissive.setRGB(TK.redFlash*.9,0,0);
  }
  T.root.updateMatrixWorld(true); tankDamageUniforms(T);
  LINES.begin();
  if(helpOpen||ctrlOpen||TK.dead||transit||SHD.on||LOC.safe&&!TUT.fire)storyTap=0;
  weaponsUpdate(dt,(inp.fire||storyTap>now)&&(!LOC.safe||TUT.fire)&&!TK.dead&&arcOk); projUpdate(dt); predictImpact();
  navUpdate(dt); enemiesUpdate(dt); tgtUpdate(dt); arenaGlassTick(); brkUpdate(dt); bossUI(dt); dronesUpdate(dt); mlrsUpdate(dt); drvTick(dt); gibsUpdate(dt); pickupsUpdate(dt); fallersUpdate(dt); delaysUpdate(dt); holdUpdate(dt,now/1000); v9Update(dt,now/1000); v10Update(dt); v11Update(dt); v12Update(dt,now/1000);
  enemyShadows(); campShadows(); shadowsEnd(); cratesUpdate(dt,now); sfxLUpdate(dt); campDecorUpdate(now/1000); ridesUpdate(dt); victoryFlagsUpdate(dt,now/1000); if(!particleFx)tracksUpdate(dt); shockUpdate(dt); lightsT-=dt; if(lightsT<=0){ lightsT=0.5; lightsRefresh(); } lodUpdate(dt);
  streetFrame(dt);carsUpdate(dt); if(!particleFx)debUpdate(dt);
  rigidUpdate(dt);
  if(particleFx)particleFx.tick(dt,null,tracksUpdate);
  else {spkUpdate(dt); SMOKE.update(dt); FIRE.update(dt); flashUpdate(dt);}
  LINES.end();
  soldiersUpdate(dt,now/1000); zonesUpdate(); hqUpdate(); tutUpdate(dt,now/1000);
  T.beacon.visible=(now%1200)<600; SND.tick=Math.max(0,SND.tick-dt); SND.pk=Math.max(0,(SND.pk||0)-dt); SND.etk=Math.max(0,(SND.etk||0)-dt); SND.cl=Math.max(0,(SND.cl||0)-dt); ramCD-=dt;
  if(TK.hp<maxHP()*0.4&&!LOC.safe&&rnd()<0.25*(1-TK.hp/maxHP())+0.04){ const sm=mix3(P.dark,P.bg,0.2); SMOKE.spawn(TK.x-Math.sin(TK.h)*1.1,TK.y+1.6,TK.z-Math.cos(TK.h)*1.1,(rnd()-0.5)*0.6,1.4,(rnd()-0.5)*0.6,0.6,1.3,1.4,0.5,sm[0],sm[1],sm[2]); }
  if(TK.dead){ TK.deadT-=dt; if(rnd()<0.6){ const sm=mix3(P.dark,P.bg,0.15); SMOKE.spawn(TK.x+(rnd()-0.5),TK.y+1.5,TK.z+(rnd()-0.5),(rnd()-0.5),2,(rnd()-0.5),1,1.6,1.6,0.6,sm[0],sm[1],sm[2]); }
    if(TK.deadT<=0&&!transit){ TK.dead=false; ST.scrap=Math.floor(ST.scrap*0.8); TK.hp=Math.round(maxHP()*0.35); goLocation('camp',null,{x:CAMP_DOOR.x,z:CAMP_DOOR.z,h:CAMP_DOOR.h}); } }
  if(dirty.size){ const t0=performance.now(); for(const ci of dirty){ buildChunk(ci); dirty.delete(ci); if(performance.now()-t0>(touchDev?2:5)) break; } }
  lampT-=dt; if(lampT<=0){ lampT=0.25; checkLamps(); if(groundDirty)uploadMarks(); }
  if(SND.ctx&&!SND.muted) engineUpdate(dt,true);
  // Project visibility cutouts using this frame’s drawing-buffer scale.
  dynResUpdate(rdt);
  camUpdate(dt); camera.updateMatrixWorld(); shadowFollow(); shadowMark(rdt); xrayUpdate(dt); xrayEnemies(dt); missionTargets(); tringsUpdate(now/1000); arrowUpdate(); hudUpdate(dt); popsUpdate(dt); flashUpdateUI(rdt); if(mcOpen) pvRender(rdt);
  if(toastT>0){ toastT-=dt; if(toastT<=0) $('#toast').hidden=true; }
  saveT+=dt; if(saveT>8){ saveT=0; save(); }
  lampsFrame(); fpsEl.textContent=Math.round(fpsS)+' FPS'+(menuOpen?' · '+QUALITY[Q].label+(DYN.scale<0.999?' · '+Math.round(DYN.scale*100)+'%':''):'');
  waterTick(dt);autoQ(rdt);
  tickSurfaces(rdt); BLASTS.render(camera,dt); }

loadPalette(0);
if(matchView){
  window.openMatchWorld=(quality='high',duel=false)=>{
    LOC_ID=matchDistrict; LOC=LOCS[LOC_ID]; buildGameTank();
    rebuild(quality,BATTLE_STEP); tank.root.visible=false;
    // Sample the obstruction distance in world space. An overhanging roof never
    // inherits the shadow of a column merely because both cover the same pixel.
    const bins=768, samples=new Float32Array(bins*4), planes=new Float32Array(bins*2);
    const sightHeight={value:0};
    // Reuse terrain rays only for an unchanged eye and grid. Moving bodies
    // still clip every ray every frame, even when the observer is stationary.
    const ranges=new Float64Array(bins),terrain=new Float64Array(bins);
    let eyeY;
    const depths=new THREE.DataTexture(samples,bins,1,THREE.RGBAFormat,THREE.FloatType);
    const eye=new THREE.Vector2(-1000,-1000);
    const flashZones=Array.from({length:8},()=>new THREE.Vector3(-1,-1,0));
    const shadeSight=shader=>injectSight(shader,depths,eye,flashZones,sightHeight);
    // Never light tyre marks with an explosion behind cover.
    const trackMat=TRK.mesh.material;
    trackMat.uniforms.trackTime={value:0};
    trackMat.uniforms.sightOrigin={value:eye};
    trackMat.uniforms.sightDepth={value:depths};
    trackMat.vertexShader='uniform float trackTime; uniform sampler2D sightDepth; uniform vec2 sightOrigin;\n'+trackMat.vertexShader.replace('vA=alpha;',`
      vec2 v=position.xz-sightOrigin;
      float ray=fract(atan(v.x,v.y)/6.28318530718+1.);
      vA=sightOrigin.x<0.||length(v)<texture2D(sightDepth,vec2(ray,.5)).r+.12 ? .42*clamp((alpha-trackTime)/3.,0.,1.):0.;
    `);
    trackMat.needsUpdate=true;
    if(particleFx)Object.assign(particleFx.tracks.material.uniforms,trackMat.uniforms);
    worldMat.onBeforeCompile=sh=>{xrInject(sh);surfaces?.inject(sh,'wall',VS);shadeSight(sh);};
    groundMat.onBeforeCompile=sh=>{surfaces?.inject(sh,'ground',VS);shadeSight(sh);};worldMat.needsUpdate=groundMat.needsUpdate=true;
    const original=grid.slice(), changed=new Set(), shells=new Map(), trails=new Map(), port=new THREE.Vector3();
    // Apply collisions immediately. Coalesce repeated mesh uploads between
    // frames and spread large destruction bursts over several frames.
    const pendingChunks=new Set();
    let groundUploadAt=0;
    const initialLamps=LAMPS.map(l=>l.alive);
    const viewTrace={}, muzzleHeight=duel?IGLA_HEIGHT:tank.gun.getWorldPosition(piv).y, decals=[];
    const decalGeometry=new THREE.PlaneGeometry(.24,.24);
    const decalMaterial=new THREE.MeshBasicMaterial({color:0x111014,transparent:true,opacity:.64,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    const decalZ=new THREE.Vector3(0,0,1), decalNormal=new THREE.Vector3(), decalPose=new THREE.Vector3();
    const clearDecal=mark=>scene.remove(mark.mesh);
    function addBulletDecal(event,anchor){
      const {x,y,z,nx,ny,nz}=event;
      if(!Number.isFinite(nx)||!Number.isFinite(ny)||!Number.isFinite(nz)) return;
      const mesh=new THREE.Mesh(decalGeometry,decalMaterial);
      if(decals.length>=160)clearDecal(decals.shift());
      const normal=new THREE.Vector3(nx,ny,nz).normalize();
      mesh.position.set(x,y,z).addScaledVector(normal,.018);
      mesh.quaternion.setFromUnitVectors(decalZ,normal);
      if(anchor){
        anchor.updateWorldMatrix(true,false);
        anchor.worldToLocal(mesh.position);
        anchor.getWorldQuaternion(_q).invert();
        normal.applyQuaternion(_q);
      }
      decals.push({mesh,anchor,normal,expires:surfaces?surfaces.clock.value+30:Infinity,point:mesh.position.clone()});
      scene.add(mesh);
    }
    function voxelPlace(i){
      return [(i%NX+.5)*VS,(Math.floor(i/(NX*NZ))+.5)*VS,(Math.floor(i/NX)%NZ+.5)*VS];
    }
    function layer(){
      const R=ringTex(512), mesh=ringMesh(R.t);
      mesh.name='match-ring';
      return {R,mesh};
    }
    shadowM.visible=false;
    for(const gate of GATES) gate.m.visible=false;
    let nearby=[],coverRevision=0;
    const predictionMap=predictedGrid({district:LOC_ID,size:NX*VS,height:groundH,water:LOC.water,
      step:VS,foot:duel?needleFoot:SAMP,get,index:gi,hardness:m=>MD[m].hard});
    return {setQuality:switchRenderQuality,predictionMap,renderer,scene,camera,graphics:THREE,groundH,disposeModel:disposeTank,
      sightMask(p,depth,flashes,time){
        flashZones.forEach((v,i)=>{
          const f=flashes[i];
          if(f)v.set(f.x,f.z,clamp((400-time+f.time)/95,0,1));else v.z=0;
        });
        if(!p){eye.set(-1000,-1000);return;}
        if(eye.x!==p.x||eye.y!==p.z||eyeY!==p.y)ranges.fill(0);
        eye.set(p.x,p.z);eyeY=p.y;sightHeight.value=p.y+muzzleHeight;
        for(let i=0;i<bins;i++){
          const a=(i+.5)*TAU/bins;
          const range=sightRange(p,a);
          if(range>ranges[i]){
            ranges[i]=range;
            terrain[i]=this.viewDepth(p,a,range);
            {
              const hit=terrain[i]<range;
              planes[i*2]=hit&&viewTrace.nx?Math.abs(terrain[i]*Math.sin(a)):0;
              planes[i*2+1]=hit&&viewTrace.nz?Math.abs(terrain[i]*Math.cos(a)):0;
            }
          }
          const clipped=depth(p,a,Math.min(range,terrain[i]),undefined,undefined,true);
          writeSightRay(samples,i,range,clipped,terrain[i],planes[i*2],planes[i*2+1]);
        }
        depths.needsUpdate=true;
      },
      makeModel(color,upgrade){
        const model=makeArenaTank(color,Q,duel?'igla':'base',upgrade);
        mergeStatic(model.root);
        model.root.traverse(o=>{if(o.isMesh&&!o.material.isMeshBasicMaterial) o.castShadow=true;});
        return model;
      },
      aimPoint(origin,dir){
        if(!raycast(origin.x,origin.y,origin.z,dir.x,dir.y,dir.z,240))return null;
        return {x:origin.x+dir.x*RH.t,y:origin.y+dir.y*RH.t,z:origin.z+dir.z*RH.t};
      },
      get coverRevision(){return coverRevision;},
      coverRay(origin,dx,dy,dz,max){
        return castGrid(get,VS,NY,origin.x,origin.y,origin.z,dx,dy,dz,max,viewTrace)?viewTrace.t:max;
      },
      sightHeight:p=>p.y+muzzleHeight,
      viewDepth(p,angle,range,face){
        const dx=Math.sin(angle),dz=Math.cos(angle);
        if(!castGrid(get,VS,NY,p.x,p.y+muzzleHeight,p.z,dx,0,dz,range,viewTrace))return range;
        if(face){
          const {x,y,z}=viewTrace;
          let bottom=y,top=y+1;
          while(get(x,bottom-1,z))bottom--;
          while(get(x,top,z))top++;
          face.bottom=bottom*VS;
          face.top=top*VS;
        }
        return viewTrace.t;
      },
      makeLoot(item,color){
        const mesh=new THREE.Group(),repair=item.kind==='repair';
        const paint=PKM.nut.clone();paint.color.setHex(color);
        const main=new THREE.Mesh(repair?EGEO.nut:EGEO.box,paint);mesh.add(main);
        if(repair){
          main.rotation.x=Math.PI/2;
          const hole=new THREE.Mesh(EGEO.cyl,PKM.hole);hole.scale.set(.22,.14,.22);hole.rotation.x=Math.PI/2;mesh.add(hole);
        }else{
          main.scale.set(.9,.5,.6);
          const stripe=new THREE.Mesh(EGEO.box,PKM.stripe);stripe.scale.set(.92,.12,.62);mesh.add(stripe);
        }
        scene.add(mesh);return {mesh,paint};
      },
      makeRings(root){
        const armor=layer(),ammo=layer(),label=root.ownerDocument.createElement('div'),name=root.ownerDocument.createElement('div');
        label.className='arenaTankReadout';
        name.className='arenaTankName';name.hidden=true;
        root.append(label,name);
        return {armor,ammo,label,name,key:'',ghost:null};
      },
      disposeRings(rings){
        for(const {mesh,R} of [rings.armor,rings.ammo]){
          scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();R.t.dispose();
        }
        rings.label.remove();rings.name.remove();
      },
      drawRings(rings,p,own,enemy,dt,project){
        const {armor,ammo,label,name}=rings;
        armor.mesh.visible=ammo.mesh.visible=own||p.cover!==3;
        if(!armor.mesh.visible){label.hidden=name.hidden=true;return;}
        const weapon=duel?DUEL_GUN:BATTLE_WEAPONS[p.weapon], have=p.ammunition??0, frac=p.hp*.01;
        const rr=own?3.35:2.75, size=rr/RING_K, y=ringY(p.x,p.z,rr*.8)+.1;
        const col=enemy?'#ff3b30':armCol(frac);
        if(own&&p.hitAt==null&&p.hp<rings.hp)rings.ghost-=(rings.hp-p.hp)*.01;
        rings.ghost=rings.ghost===null?frac:Math.max(frac,rings.ghost-dt*.5);
        const key=[Math.round(frac*300),Math.round(rings.ghost*300),p.weapon,have,col].join('|');
        if(rings.key!==key){
          rings.key=key;
          drawSegs(armor.R,frac,rings.ghost,col,rings.ghost-frac,null,own);
          drawAmmo(ammo.R,have/weapon.capacity,Math.PI/2-.12,p.weapon?weapon.capacity:1,'#ffc94a');
          label.style.setProperty('--armor-color',col);
          const changedAmmo=rings.ammoKey!==p.weapon+':'+have;
          const healed=p.hp>rings.hp;
          if(changedAmmo||p.hp!==rings.hp){
          rings.hp=p.hp;rings.ammoKey=p.weapon+':'+have;
          label.innerHTML=`<span>${ARM_ICO}${Math.ceil(p.hp)}<small>/100</small></span><span>${AM_ICO[duel?"rail":weapon.id]}${have}<small>/${weapon.capacity}</small></span>`;
          if(own&&changedAmmo)pulse(label.lastChild,[{transform:'translateY(-7px) rotateX(80deg)',opacity:.4},{transform:'translateY(1px) rotateX(-10deg)',opacity:1},{transform:'none'}],165);
          if(own&&healed)pulse(label.firstChild,[{color:'#69ffc5',scale:'1.32'},{scale:'1'}],360);
          label.setAttribute('aria-label',`Броня ${Math.ceil(p.hp)} из 100. ${weapon.name}, ${have} из ${weapon.capacity}`);
          }
        }
        armor.mesh.scale.set(size,1,size);armor.mesh.position.set(p.x,y,p.z);armor.mesh.material.opacity=.72;
        ammo.mesh.scale.set(size,1,size);ammo.mesh.position.set(p.x,y+.015,p.z);ammo.mesh.material.opacity=.85;
        const screen=project(p.x+rr*Math.cos(.5),y,p.z+rr*Math.sin(.5));
        label.hidden=!screen;
        if(screen)label.style.transform=`translate(${screen[0]}px,${screen[1]}px) translate(-50%,0)`;
        const above=enemy&&project(p.x,p.y+3.8,p.z);
        name.hidden=!above;
        if(above){
          if(name.textContent!==p.name)name.textContent=p.name;
          name.style.transform=`translate(${above[0]}px,${above[1]}px) translate(-50%,-100%)`;
        }
      },
      render(dt){
        if(pendingChunks.size){
          const until=performance.now()+2;
          for(const ci of pendingChunks){
            buildChunk(ci);pendingChunks.delete(ci);
            if(performance.now()>=until)break;
          }
        }
        waterTick(dt);tickSurfaces(dt);BLASTS.render(camera,dt);
      },
      disposeEffects(){
        disposeDetail();depths.dispose();
        BLASTS.clear();
        for(const mark of decals)clearDecal(mark);
        decalGeometry.dispose();decalMaterial.dispose();
      },
      collisionGrid:()=>({size:[NX,NY,NZ],step:VS,cells:grid,terrain:HM,water:LOC.water,bases:LOC.arena.bases,pads:LOC.arena.pads,foot:SAMP,hardness:MD.map(m=>m?.hard||0),
        panes:ARENA.panes.map(({x,y,z,v,hw,hd})=>({x,y,z,v,hw,hd})),
        pivot:tank.gun.getWorldPosition(piv).toArray(),
        muzzles:[tank.mgMuz[0].getWorldPosition(muz).toArray(),tank.cnMuz.getWorldPosition(muz).toArray()]}),
      resetMap(){
        fixtures.forEach(f=>f.used=false);jets.length=arcsFX.length=0;
        tracksClear();trails.clear();RAILS.length=0;camPunch=0;
        BLASTS.clear();
        coverRevision++;ranges.fill(0);grid.set(original);
        surfaces?.clear();
        terrainDetail?.expire(Infinity,touchTile);
        pendingChunks.clear();
        for(const ci of changed) buildChunk(ci);
        changed.clear();
        while(rigids.length) removeRigid(rigids.length-1);
        for(const gib of GIBS) scene.remove(gib.m);
        GIBS.length=0;
        for(const v of VEHS){ for(const p of v.parts) p.dead=false; vehLod(v); }
        LAMPS.forEach((lamp,i)=>{lamp.alive=initialLamps[i];}); lampMatrices(); lightsRefresh();
        DEB.n=SMOKE.n=FIRE.n=0;
        spkInit(QUALITY[Q].sparks);
        for(const f of flashPools){f.t=0;f.m.visible=false;}
        for(const mark of decals.splice(0))clearDecal(mark);
        if(marks.length){ marks.length=0; drawGround(); }
        for(const p of ARENA.panes) p.m.visible=true;
      },
      breakPanes(indices,animate){
        for(const i of indices){
          const p=ARENA.panes[i];
          if(p?.m.visible){ if(animate&&(typeof animate!=='function'||animate(p.x,p.z))) paneBreak(p); else p.m.visible=false; }
        }
      },
      updateVoxels(indices,showEffects=false,rammed=[],falls=[],chips=[]){
        coverRevision++;ranges.fill(0);
        const observable=(x,z)=>showEffects&&(typeof showEffects!=='function'||showEffects(x,z));
        for(const group of falls){
          const [x,,z]=voxelPlace(group[0]);
          if(observable(x,z))detach(group);
          else for(const index of group)indices.push(index);
        }
        const fromRam=new Set(rammed), fromBullet=new Set(chips),fragments=[],ramFragments=[],bulletFragments=[];
        for(const i of indices){
          const material=grid[i];
          if(!material) continue;
          const x=i%NX, y=Math.floor(i/(NX*NZ)), z=Math.floor(i/NX)%NZ;
          const seen=observable((x+.5)*VS,(z+.5)*VS);
          if(seen) (fromRam.has(i)?ramFragments:fromBullet.has(i)?bulletFragments:fragments).push(x,y,z,material);
          if((fromRam.has(i)||material===M.CRED)&&y*VS<1.6&&(material===M.METAL||material===M.CRED)&&seen){
            const driver=nearby.find(p=>p.hp&&Math.hypot(p.x-x*VS,p.z-z*VS)<3.6)||TK;
            breakFixture((x+.5)*VS,(z+.5)*VS,driver.vx,driver.vz);
          }
          grid[i]=0; markDirty(x,y,z);
        }
        for(const ci of dirty){pendingChunks.add(ci);changed.add(ci);}
        if(dirty.size){
          vehsCheck(showEffects);checkLamps();lightsRefresh();
          for(let i=decals.length-1;i>=0;i--){
            const mark=decals[i];
            if(mark.anchor)continue;
            const {x,y,z}=decalPose.copy(mark.point).addScaledVector(mark.normal,-.075);
            if(!get(Math.floor(x/VS),Math.floor(y/VS),Math.floor(z/VS))){clearDecal(mark);decals.splice(i,1);}
          }
        }
        dirty.clear();
        const impacts=[];
        for(const [rem,kind] of [[fragments,'shell'],[ramFragments,'ram'],[bulletFragments,'bullet']]){
          if(!rem.length) continue;
          let x=0,y=0,z=0;
          for(let i=0;i<rem.length;i+=4){ x+=rem[i]+.5; y+=rem[i+1]+.5; z+=rem[i+2]+.5; }
          const scale=VS*4/rem.length;
          x*=scale; y*=scale; z*=scale;
          throwImpactDebris(rem,x,y,z,kind,1,0,0);
          impacts.push({x,z,kind});
        }
        return impacts;
      },
      crashFx(c){
        if(c.speed>5)shake=Math.max(shake,Math.min(.32,c.speed*.025));
        materialBurst(c.x,c.y,c.z,c.m);
      },
      impactFx(event,anchor){
        const {x,y,z,kind,weapon}=event;
        if(kind==='skip'){skipFlash(x,y,z);return;}
        if(!weapon&&kind==='ground'&&waterRound(x,z))return;
        if(duel&&weapon===1&&(kind==='hard'||kind==='soft')&&!event.tank&&!event.wreck)surfaces?.hit(x,y,z);
        if(surfaces&&kind==='mega'&&y<1.6)addMark({t:0,x,z,r:3.6});
        if(kind==='rail'){
          hitSpark(x,y,z,-event.nx,-event.nz,12);
          FIRE.spawn(x,y,z,0,0,0,1.6,2,.15,1,.5,.9,1);
          return;
        }
        if(!weapon){
          if(kind==='ground')addMark({t:0,x,z,r:.24});
          else addBulletDecal(event,anchor);
          FIRE.spawn(x,y+.025,z,0,.18,0,.21,1,.10,.85,1,.75,.36);
          SMOKE.spawn(x,y+.03,z,0,.6,0,.28,.8,.34,.34,...P.dark);
          if(event.tank)skipTracer(x,y,z);
          if(kind==='hard')hitSpark(x,y,z,-event.nx,-event.nz,8);
          return;
        }
        if(kind==='ground'||kind==='wreck')addMark({t:0,x,z,r:kind==='wreck'?1.7:weapon===1?.82:.65});
        if(y<.6&&inWater(x,z))waterPulse(x,z,1.5);
        if(kind==='wreck')for(let i=0;i<10+detailLevel*5;i++)debSpawn(x,y,z,(rnd()-.5)*12,2+rnd()*7,(rnd()-.5)*12,...(i%3?P.metal:P.rust),.09+rnd()*.23);
        const scale=kind==='mega'?3:kind==='wreck'?1.6:1;
        groundFlash(x,z,6*scale,P.glow2,.38,(weapon===2?y:groundH(x,z))+.06);
        if(kind==='wreck'||weapon===2)blastFragments(x,y,z,1.2*scale,DYN.scale);
        else sparkBurst(x,y,z,Math.round(18*scale));
        BLASTS.spawn(x,y+.15,z,1.25*scale,kind==='mega'||kind==='wreck'||weapon===2,kind==='mega');
      },
      barrelSmoke(pos){
        SMOKE.spawn(pos.x,pos.y,pos.z,(rnd()-.5)*.28,1.25,(rnd()-.5)*.28,.18,.52,.52,.39,.57,.58,.60);
      },
      wreckSmoke(x,y,z){
        const sm=mix3(P.dark,P.bg,.15);
        SMOKE.spawn(x+(rnd()-.5)*.8,y+1.35,z+(rnd()-.5)*.8,(rnd()-.5)*.7,2+rnd(),(rnd()-.5)*.7,.78,1.6,2.2,.68,...sm);
      },
      pastTracks,tireMarks:arenaTracks,coilUpdate,
      beam({id,x,y,z,dx,dy,dz}){
        const len=Math.hypot(dx,dy,dz);
        if(!len)return;
        const last=id&&trails.get(id);
        const continuous=last&&last.end.distanceToSquared({x,y,z})<.0001;
        const trail=railTrail({x,y,z},{x:dx/len,y:dy/len,z:dz/len},len,x+dx,y+dy,z+dz,continuous?last:null);
        if(id)trails.set(id,trail);
        return trail;
      },
      muzzle(shot,model,own){
        const {weapon,dx,dy,dz}=shot,dir={x:dx,y:dy,z:dz};
        const ports=weapon===2?model?.rkMuz:model?.mgMuz;
        let nozzle=weapon===1?model?.cnMuz:null;
        if(weapon!==1&&ports?.length){
          const i=weapon===2?'rkIndex':'mgIndex';
          nozzle=ports[model[i]||0];
          model[i]=((model[i]||0)+1)%ports.length;
        }
        const at=nozzle?nozzle.getWorldPosition(port):shot;
        if(own&&weapon===1)camPunch=Math.max(camPunch,duel?.6:.4);
        if(duel){
          if(model)model.coilT=0;
          groundFlash(at.x,at.z,6,[.45,.85,1],.22);
        }else if(weapon===2){
          if(nozzle)rkBlast(nozzle,model);
          launchSmoke(at,dir);
          hitSpark(at.x,at.y,at.z,dx,dz,6);
        }else{
          gunFlash(at,dir,weapon===1,'gau');
          if(weapon===1)hitSpark(at.x,at.y,at.z,-dx,-dz,8);
        }
      },
      effects(dt,shots,visible){
        BLASTS.setVisibility(visible);
        LINES.begin();railsUpdate(dt);if(!particleFx)tracksUpdate(dt);
        for(const [id,t] of trails)if(t.lines[0].t>=.35)trails.delete(id);
        const activeShells=new Set();
        for(const shot of shots){
          if(duel)continue;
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
        for(let i=decals.length-1;i>=0;i--){
          const mark=decals[i];
          if(surfaces&&mark.expires<=surfaces.clock.value){clearDecal(mark);decals.splice(i,1);continue;}
          if(!mark.anchor)continue;
          if(!mark.anchor.parent){clearDecal(mark);decals.splice(i,1);continue;}
          mark.anchor.localToWorld(mark.mesh.position.copy(mark.point));
          mark.anchor.getWorldQuaternion(_q);
          mark.mesh.quaternion.setFromUnitVectors(decalZ,decalPose.copy(mark.normal).applyQuaternion(_q));
        }
        streetFrame(dt,nearby,visible);
        if(!particleFx)debUpdate(dt);
        rigidUpdate(dt);gibsUpdate(dt);
        if(particleFx)particleFx.tick(dt,visible,tracksUpdate);
        else {spkUpdate(dt,visible); SMOKE.update(dt,visible); FIRE.update(dt,visible);flashUpdate(dt,visible);}
        LINES.end();
        if(groundDirty&&performance.now()>=groundUploadAt){
          uploadMarks();groundUploadAt=performance.now()+200;
        }
      },
      cameraPref,
      follow(player,opponents,dt,width,height,angle,range,look,touchZoom,mouseTarget,desktop){
        nearby=opponents;detailPlayers=opponents;detailPilot=player;
        shadowsBegin();
        for(const p of opponents)if(p.hp)shadowAdd(p.x,p.z,duel?4.5:3.9,p.y-groundH(p.x,p.z),.45);
        shadowsEnd();
        Object.assign(TK,{x:player.x,y:groundH(player.x,player.z),z:player.z,vx:player.vx||0,vz:player.vz||0});
        AIM.x=TK.x+Math.sin(angle)*range; AIM.z=TK.z+Math.cos(angle)*range;
        camUpdate(dt,look,pace(player),touchZoom?player.viewAim||0:0,mouseTarget,desktop?1.2:1); camera.updateMatrixWorld(); shadowFollow(); shadowMark(dt); lampsFrame();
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
window.__dbg={get detail(){return {waterFx,lightingFx,particleFx}},CARS,carCount,rigids,makeRigid,rigidRay,tankVsRigids,rigidUpdate,waterRipples,projUpdate,DEB,storyCross,get fixtures(){return fixtures},get jets(){return jets},get arcsFX(){return arcsFX},ram,meiChat:()=>meiChat(),get MEI_TANK(){return MEI_TANK},get MEI_BUY(){return MEI_BUY},setAimMode:m=>{ aimMode=m; },get TRAIN(){return TRAIN},get FORD(){return FORD},get TOWER(){return TOWER},get PROT(){return PROT},get WAVE(){return WAVE},get FAIL(){return FAIL},get CAMPP(){return CAMPP},get RAGS(){return RAGS},get BUBS(){return BUBS},get CHAT(){return CHAT},get JAM(){return JAM},get MEI(){return MEI},get VOX_W(){return VOX_W},pplTank,ragStart,civDie,pplSay,chatReinf,chatTick,meiAdvice,storyKind,towerFall,CLOUD,cloudNow,cloudMerge,cloudArrive,cloudTick,LION_AIM,tankFoot,FOOT,footSet,tankContacts,tankVsPost,lampTryDodge,lampSidestep,SHRC,FLEET_FOOT,makeMechanic,makeLyingMech,mechIdle,lyingUpdate,makeTank,MD,TUT,get TUT_W1(){return TUT_W1},get TUT_TG(){return TUT_TG},tutRestart,tutHintShow,get ctrlOpen(){return ctrlOpen},get mcOpen(){return mcOpen},VFLAGS,victoryFlag,flagAmbush,get ENTRY(){return ENTRY},sfxDrumRoll,get GAMB(){return GAMB},HQ,get LAMPS(){return LAMPS},dbgWall,coverFind,coverAt,lifeTry,lifeBusy,mlrsVK,AMMO_CAP,wrapA,get PAUSED(){return PAUSED},findLock,DRV,drvKill,drvBossWin,drvSync,drvTop,drvOpen,drvTab,drvCardOpen,drvNote,medalsCheck,get MEDALS(){return MEDALS},get AVATARS(){return AVATARS},get MLRS(){return MLRS},tankStep:(dt,inp)=>tankUpdate(dt,inp),mlrsPress,rszBogies,enemyHit,enemiesLeft,droneDie,get LOC_ID(){return LOC_ID},get WEAP(){return WEAP},get BOSS(){return BOSS},ARENA,get transit(){return transit},GD,gdLaunch,gdBoom,EW,rdDie,MAG,magPress,makePickup,CDK,get gdOk(){return gdOk()},autoQ,CAS,sun,SHR,get REALSH(){return REALSH},get GTILE(){return GTILE},DYN,get qMode(){return qMode},ARM,civMake,gaitPose,makeSoldier,CIVL:CIV,GAR,losClear,navOk,CHASSIS,selectTank,SHD,STL,BEE,shieldToggle,get tank(){return tank},buildGameTank,forceWin:()=>completeMission(),killTank,STORY,MXTRA,SEEN,radioSay,openMC,zontOn,eShoot,get proj(){return proj},RDR,ART,CIV,FLG,TLS,AIMIDLE,useArt,computeFlagPoints,flagPoints,MISSIONS,missionAt,objUI,get LOCS(){return LOCS},TK,UP,ST,updateWeaponUI,get LOC(){return LOC_ID},get Q(){return Q},goLocation,openGarage,closeGarage,rebuild,explode:(x,z)=>explode(x,1,z,1.7,1,0,-1,0,'shell',null),
  crater:(x,z)=>craterAt(x,z,1.6,0.3),sim:(n)=>{const o=[];for(let i=0;i<n;i++){tankUpdate(1/60,{throttle:1,steer:0,hb:false,joy:null,fire:false});if(i%4===0)o.push([+TK.z.toFixed(1),+TK.y.toFixed(3),+TK.pitch.toFixed(3),TK.air?1:0]);}return o;},damage:(a,dx,dz)=>damageTank(a,dx,dz,0),groundH,GATES,get gx(){return gx},get GS(){return GS},get ROADS(){return ROADS},get VS(){return VS},get,raycast,RH,get XRK(){return xrK},XR,HOLD,NAV,navPath,VEHS,pvSet,pvRender,renderer,scene,CRATES,get hitStop(){return hitStop},ENEMIES,PICKUPS,DRONES,MS,AIM,spawnEnemy,killEnemy,eRemove,LOC_STATE,toScreen,craterAt,get xr(){return XR.r.value},get wcur(){return wcur},switchWeapon};
