import {createPickups} from './pickups.js';
import {tankCover} from './tank-cover.js';
import {tankEffects} from './tank-fx.js';
import {magnet} from '../lib/feel.js';
import {reticle,roundDisplay,pulse} from './feedback.js';
import {RemoteEngines} from './match-engines.js';
import {LocalMotion} from './match-prediction.js';
import * as THREE from 'three';
import {BATTLE_WEAPONS,DUEL_GUN,RESERVE_MS,ROOM_LIMIT,BATTLE_MAP_NAMES,BATTLE_PROTOCOL,RESPAWN_DELAY,WRECK_SOLID,WRECK_SINK,battleVisible,viewBehindBodies} from '../lib/battle-rules.js';
import {engineUpdate,SND,sInit,sndAt,sndOff,sfxBoom,sfxCannon,sfxClang,sfxClick,sfxMg,sfxRocket,sfxRail,sO,sfxThud,sfxTick} from '../lib/sound.js';
import {MatchMotion} from './match-motion.js';
import {createMatchHud} from './match-hud.js';
import {drawBonuses,drawMatchSight,drawDamageArcs} from './match-sight.js';
import {createMatchMenu} from './match-menu.js';

const colors=[0x48aaff,0xf46d66,0xffc048,0x77db90,0xbd88ff,0xff79bc,0x44ded7,0xff8e45];
const matchOrigin=import.meta.env.VITE_MATCH_ORIGIN || location.origin;

export function setupArena({getQuality,getPilotName,touch,resetTouch,social}){
  const panel=document.getElementById('netArena');
  const el=id=>document.getElementById(id);
  const status=panel.querySelector('h2'),modes=panel.querySelector('fieldset');
  const ping=panel.querySelector('.arenaPing'),nameInput=panel.querySelector('input');
  const view=panel.querySelector('.arenaView'),sight=view.querySelector('.arenaSight'),play=panel.querySelector('.arenaPlay');
  const hud=createMatchHud(panel),labelsRoot=panel.querySelector('.arenaTankLabels');
  const ui=createMatchMenu(panel,social,{exit:()=>exit(true),resetInput});
  const watchLabel=document.createElement('div');
  panel.querySelector('.arenaDefeatBody').append(watchLabel);
  const defeat=panel.querySelector('.arenaDefeat'),respawn=defeat.querySelector('.arenaRespawn');
  const reviveProgress=defeat.querySelector('progress'),waiting=defeat.querySelector('.arenaRespawnWait');
  const spawnWait=defeat.querySelector('.arenaSpawnWait'),defeatTitle=defeat.querySelector('.bru');
  const assets=new Map(),explodedWrecks=new Set(),keys=new Set(),motion=new MatchMotion();
  const motors=new RemoteEngines();
  const prediction=new LocalMotion();
  const engine={vF:0,load:0},baseTank={tank:'base',engine:0};
  const vector=new THREE.Vector3(),ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const muzzle=new THREE.Vector3();
  const display=roundDisplay(panel,status),cross=reticle(panel.querySelector('.arenaAimTarget'));
  const taps=[],pressed=new Set();
  const held=key=>keys.has(key)||pressed.has(key);
  const coarse=matchMedia('(pointer:coarse)');
  let manual=null,lastPoint=null,drawn=[];
  function pickTank(x,y){
    const b=view.getBoundingClientRect();
    let best=null,dist=46+1.2*24;
    for(const q of drawn){
      if(!q.hp||q.id===id)continue;
      vector.set(q.x,q.y+1.18,q.z).project(world.camera);
      if(Math.abs(vector.x)>1||Math.abs(vector.y)>1||Math.abs(vector.z)>1)continue;
      const d=Math.hypot(b.left+(1+vector.x)*b.width/2-x,b.top+(1-vector.y)*b.height/2-y);
      if(d<dist){best=q.id;dist=d;}
    }
    return best;
  }
  let assist=false,lock=null,mouseMode=false,preview=null,cancel=false;
  function press(){
    sInit();
    const p=state?.pilot;
    if(!p||p.death!==null||deadline||ui.blocked()||state.result)return;
    pulse(el('bFire'),[{scale:'.88',filter:'brightness(1.6)'},{scale:'1'}],120);
    taps.push(weapon);
    if(p.weapon!==weapon||p.reload||p.swap||p.hot||!p.ammo[weapon]||preview||p.salvo||(!weapon&&p.spin<.92))return;
    preview={weapon,until:performance.now()+Math.max(350,(rtt||0)+200)};
    cross.shot();
    (state.mode==='duel'?sfxRail:shotSounds[weapon])();
  }
  function guide(me,dt){
    lock=null;
    if(!me?.hp||aimDrag||ui.blocked()||state.result)return;
    if(manual!=null){
      const q=state.players.find(p=>p.id===manual&&p.hp&&!p.hidden);
      if(q)vector.set(q.x,q.y+1.18,q.z).project(world.camera);
      if(q&&Math.abs(vector.x)<=1&&Math.abs(vector.y)<=1&&Math.abs(vector.z)<=1&&visibility(me)(q.x,q.z,q.id)){
        lastPoint={x:q.x,z:q.z,y:q.y+1.18};
        lock=q.id;
      }else manual=null;
    }
    if(lastPoint){
      aim=Math.atan2(lastPoint.x-me.x,lastPoint.z-me.z);
      range=Math.hypot(lastPoint.x-me.x,lastPoint.z-me.z);
      aimHeight=lastPoint.y;touchTarget=null;
      return;
    }
    if(!assist)return;
    const duel=state.mode==='duel';
    const hit=magnet(me,state.players,me.x+Math.sin(aim)*range,me.z+Math.cos(aim)*range,duel,(duel?DUEL_GUN:BATTLE_WEAPONS[weapon]).speed,dt);
    if(!hit)return;
    aim=Math.atan2(hit.x-me.x,hit.z-me.z);range=Math.hypot(hit.x-me.x,hit.z-me.z);
    aimHeight=hit.y;lock=hit.id;touchTarget=null;
  }
  const shotSounds=[()=>sfxMg('gau'),sfxCannon,sfxRocket];
  let worldFrame,world,pickups,frame,socket,state,id,openedFromMenu;
  const shotsToDraw=[];
  let knownShots=new Set(),pending=[],fallen=new Map(),catchup=true,lastImpact=0;
  let aim=0,range=24,aimHeight,firePointer=null,aimDrag=null,weapon=1,lastRender=0,width=0,height=0,sent=0,sentPing=0,rtt=null;
  let mouseTarget=null,touchTarget=null,aimUntil=0,spreadUntil=0;
  const aiming=now=>lock!=null||Boolean(aimDrag)||now<aimUntil;
  let damageArcs=[],lastDamage=0;
  const roomCounts=new Map([...modes.querySelectorAll('[data-mode]')]
    .map(button=>[button.dataset.mode,button.querySelector('small')]));
  const roomsUnavailable='Сервер комнат недоступен';
  let roomRefreshTimer,roomRequest;
  function stopRoomRefresh(){
    clearTimeout(roomRefreshTimer);
    roomRequest?.abort();
    roomRequest=null;
  }
  async function refreshRooms(){
    if(panel.hidden||modes.hidden||document.hidden||roomRequest||!/^https?:$/.test(location.protocol))return;
    const request=new AbortController();
    roomRequest=request;
    const timeout=setTimeout(()=>request.abort(),5000);
    try{
      const response=await fetch(new URL('/api/rooms',matchOrigin),{cache:'no-store',signal:request.signal});
      if(!response.ok)throw Error('Match server unavailable');
      const rooms=await response.json();
      if(!Array.isArray(rooms))throw Error('Invalid room list');
      if(roomRequest!==request)return;
      for(const room of rooms){
        const count=roomCounts.get(room?.mode);
        if(count&&Number.isInteger(room.players))count.textContent=room.players+'/'+ROOM_LIMIT;
      }
      if(status.textContent===roomsUnavailable)status.textContent='';
    }catch{
      if(roomRequest===request&&!status.textContent)status.textContent=roomsUnavailable;
    }finally{
      clearTimeout(timeout);
      if(roomRequest===request){
        roomRequest=null;
        roomRefreshTimer=setTimeout(refreshRooms,2000);
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{
    stopRoomRefresh();
    if(!document.hidden)refreshRooms();
  });

  function remove(obj){
    world.scene.remove(obj.mesh);
    if(obj.rings)world.disposeRings(obj.rings);
    obj.cover?.dispose();
    obj.fx?.dispose();
    if(obj.paint)obj.paint.dispose();else world.disposeModel(obj.tank);
  }
  function clearWorld(){
    cancelAnimationFrame(frame);
    if(world){
      for(const obj of assets.values())remove(obj);
      pickups?.dispose();pickups=null;
      world.disposeEffects();
      world.renderer.dispose();world.renderer.forceContextLoss();world.renderer.domElement.remove();
    }
    assets.clear();
    worldFrame?.remove();worldFrame=world=null;
    sight.hidden=true;width=height=0;lastRender=0;
  }
  function resetInput(){cancel=true;taps.length=0;pressed.clear();preview=lock=manual=lastPoint=null;drawn=[];mouseTarget=null;mouseMode=assist=false;keys.clear();firePointer=aimDrag=null;engine.load=0;resetTouch();}
  function clear(keepSeat=false){
    stopRoomRefresh();
    clearInterval(monitor);monitor=null;deadline=retryAt=restoredUntil=0;
    drop(true);if(!keepSeat)forget();message('');motors.stop();
    document.body.classList.remove('arena-duel');
    display.clear();clearWorld();motion.clear();prediction.reset();resetInput();hud.hide();
    state=id=null;knownShots.clear();shotsToDraw.length=0;explodedWrecks.clear();touchTarget=null;damageArcs=[];lastDamage=0;pending=[];fallen.clear();catchup=true;
    rtt=null;sentPing=sent=0;ping.hidden=true;ping.textContent='Пинг —';
    engineUpdate(.1,false,engine,baseTank);
    view.hidden=play.hidden=defeat.hidden=true;ui.clear();
    document.body.classList.remove('arena-driving');
  }
  function open(e){
    openedFromMenu=e.currentTarget.id==='bMatches';
    el('help').hidden=el('lobby').hidden=true;
    clear(Boolean(session&&!monitor));panel.hidden=false;modes.hidden=false;status.textContent='';
    const name=getPilotName();
    if(name)nameInput.value=name;
    refreshRooms();
  }
  el('bMatches').addEventListener('click',open);
  el('lbArenas').addEventListener('click',open);
  function exit(toMain=false){
    clear(Boolean(session&&!monitor));panel.hidden=true;el(toMain||openedFromMenu?'help':'lobby').hidden=false;
  }
  el('closeMatches').onclick=()=>exit(true);
  play.onclick=()=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({t:'play'}));};
  respawn.onclick=()=>{
    if(!deadline&&socket?.readyState===WebSocket.OPEN&&state)socket.send(JSON.stringify({t:'respawn',match:state.match}));
  };
  for(const button of modes.querySelectorAll('[data-mode]'))button.onclick=()=>connect(button.dataset.mode);

  const saveKey='sharotank.seat';
  const notice=el('arenaLink'),back=el('arenaBack'),retry=el('arenaRetry');
  let session,monitor,retryAt=0,attempt=0,receivedAt=0,deadline=0,restoredUntil=0;
  let modeName,lastSave=0,connectingAt=0;
  try{
    const saved=JSON.parse(sessionStorage.getItem(saveKey));
    if(saved?.expires>Date.now()&&saved.token&&roomCounts.has(saved.mode)){
      session=saved;back.hidden=false;
      setTimeout(()=>{if(session===saved&&!monitor)forget();},saved.expires-Date.now());
    }
  }catch{}
  function forget(){
    session=null;back.hidden=true;
    try{sessionStorage.removeItem(saveKey);}catch{}
  }
  function remember(token){
    if(!token)return;
    session={mode:modeName,token,expires:Date.now()+RESERVE_MS};
    lastSave=performance.now();
    try{sessionStorage.setItem(saveKey,JSON.stringify(session));}catch{}
  }
  function message(text,kind=''){
    notice.hidden=!text;notice.dataset.kind=kind;
    setText(notice.firstElementChild,text);
    retry.hidden=kind!=='failed';
  }
  function drop(leave){
    if(!socket)return;
    socket.onopen=socket.onclose=socket.onmessage=null;
    if(leave&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({t:'leave'}));
    socket.close();socket=null;
  }
  function failed(){
    drop(false);forget();clearInterval(monitor);monitor=null;
    message('Связь потеряна. Время ожидания истекло.','failed');
  }
  function recover(){
    drop(false);
    if(!session){clear();modes.hidden=false;status.textContent='Связь прервана';refreshRooms();return;}
    if(!deadline){
      deadline=receivedAt+RESERVE_MS;
      resetInput();prediction.reset();motion.clear();
      document.body.classList.remove('arena-driving');
      engineUpdate(.1,false,engine,baseTank);
      motors.stop();
      attempt=0;
    }
    retryAt=performance.now()+(attempt?Math.min(2500,300*2**attempt):0);
    attempt=Math.min(5,attempt+1);
  }
  // Count silence only while the event loop is responsive. Synchronous
  // map builds can queue both the timer and several seconds of snapshots.
  let watchedAt=0,watchedSnapshot=-1,silentMs=0;
  function watch(){
    const now=performance.now();
    const delayed=now-watchedAt>250;
    // Measure from the actual send, independently of animation timestamps.
    if(state&&!deadline&&socket?.readyState===WebSocket.OPEN&&now-sentPing>1100){
      sentPing=now;socket.send(JSON.stringify({t:'ping',at:now}));
    }
    silentMs=receivedAt===watchedSnapshot?silentMs+Math.min(200,now-watchedAt):0;
    watchedSnapshot=receivedAt;watchedAt=now;
    if(deadline){
      if(now>=deadline){failed();return;}
      message('Восстанавливаем соединение · '+Math.ceil((deadline-now)/1000)+' с');
      if(!socket&&now>=retryAt&&navigator.onLine!==false)dial();
      else if(socket&&now-connectingAt>4000)recover();
    }else if(silentMs>(state?1500:8000))recover();
    else if(state&&!delayed&&silentMs>=300&&now-receivedAt>350)message('Нестабильная связь');
    else if(now<restoredUntil)message('Соединение восстановлено','ok');
    else message('');
  }
  back.onclick=()=>{
    if(!session||session.expires<=Date.now()){forget();return;}
    const saved=session;
    el('help').hidden=true;panel.hidden=false;openedFromMenu=true;
    connect(saved.mode,saved);
  };
  retry.onclick=()=>connect(modeName);
  el('arenaLinkExit').onclick=()=>exit(true);
  window.addEventListener('pagehide',()=>{
    if(socket&&session&&!deadline){remember(session.token);recover();}
  });
  window.addEventListener('online',()=>{retryAt=0;});
  function connect(mode,saved){
    if(!saved&&!monitor&&session?.mode===mode&&session.expires>Date.now())saved=session;
    clear(Boolean(saved));back.hidden=true;modes.hidden=true;status.textContent='Подключение…';
    if(!/^https?:$/.test(location.protocol)){modes.hidden=false;status.textContent='Открой игру через сервер матчей';return;}
    sInit();modeName=mode;receivedAt=performance.now();
    if(saved){
      session=saved;deadline=receivedAt+Math.max(1,saved.expires-Date.now());
    }
    monitor=setInterval(watch,150);
    dial();
  }
  function dial(){
    connectingAt=performance.now();
    const endpoint=new URL('/matches',matchOrigin);
    endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
    ping.hidden=false;
    socket=new WebSocket(endpoint);
    socket.onopen=()=>socket.send(JSON.stringify({t:'join',version:BATTLE_PROTOCOL,mode:modeName,name:nameInput.value,recover:true,resume:session?.token}));
    socket.onclose=e=>{
      if(e.reason==='replaced'){
        clear();modes.hidden=false;status.textContent='Матч открыт в другой вкладке';refreshRooms();return;
      }
      if(e.reason==='expired'){failed();return;}
      if(e.reason==='protocol-version'){
        clear();modes.hidden=false;status.textContent='Обнови страницу до версии сервера';refreshRooms();return;
      }
      recover();
    };
    socket.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if(msg.t==='joined'){
        id=msg.id;
        if(!deadline)remember(msg.token);
        const active=socket;
        if(msg.profiles)social.ticket(id).then(ticket=>{
          if(ticket&&socket===active&&active.readyState===WebSocket.OPEN)active.send(JSON.stringify({t:'profile',ticket}));
        }).catch(()=>{});
        return;
      }
      if(msg.t==='seat'){remember(msg.token);return;}
      if(msg.t==='pong'){
        const sample=performance.now()-msg.at;
        if(sample>=0){rtt=rtt===null?sample:rtt*.7+sample*.3;ping.textContent='Пинг '+Math.round(rtt)+' мс';}
        return;
      }
      if(!BATTLE_MAP_NAMES[msg.district]||!Number.isFinite(msg.time)){
        clear();modes.hidden=false;status.textContent='Требуется обновление сервера матчей';refreshRooms();return;
      }
      receivedAt=performance.now();
      if(deadline){
        deadline=0;restoredUntil=receivedAt+1700;
        resetInput();prediction.reset();motion.clear();state=null;
        sent=sentPing=0;rtt=null;touchTarget=null;
        // Recreate the map including glass, then replay removal batches from zero.
        clearWorld();
        remember(session.token);
      }
      if(session&&receivedAt-lastSave>1000)remember(session.token);
      receive(msg);
    };
  }

  function receive(msg){
    const previous=state,newRound=previous?.match!==msg.match,changeMap=previous?.district!==msg.district;
    const oldSelf=previous?.players.find(p=>p.id===id);
    const received=performance.now();
    state=msg;motion.push(msg,received);
    if(manual!=null&&!msg.players.some(q=>q.id===manual&&q.hp&&!q.hidden))manual=lock=null;
    motors.update(msg.pilot&&msg.pilot.death===null?msg.engines:[],msg.mode==='duel');
    const self=msg.players.find(p=>p.id===id),listener=msg.players.find(p=>p.id===msg.pilot?.watch)||self||msg.players.find(p=>!p.hidden);
    if(newRound){
      resetInput();display.clear();prediction.reset();
      aimUntil=spreadUntil=0;
      document.body.classList.toggle('arena-duel',msg.mode==='duel');
      knownShots.clear();shotsToDraw.length=0;explodedWrecks.clear();pending=[];fallen.clear();catchup=true;lastImpact=0;
      damageArcs=[];lastDamage=0;
      ui.clearFeed();
      if(changeMap)clearWorld();
      else world?.resetMap();
      pickups?.reset();
    }
    if(!self?.hp&&oldSelf?.hp)resetInput();
    if(self?.hp&&(newRound||!oldSelf?.hp)){manual=lastPoint=lock=null;assist=false;aim=self.yaw;range=24;aimHeight=undefined;touchTarget=null;aimDrag=null;damageArcs=[];weapon=msg.pilot.weapon;}
    if(self?.mega&&!oldSelf?.mega){
      weapon=1;taps.length=0;preview=null;cancel=true;
    }
    display.update(msg,id,received);
    if(!newRound&&msg.pilot&&previous?.pilot){
      if(self&&oldSelf&&self.kills>oldSelf.kills){
        sO(740,1100,.10,.12,'triangle');sO(1100,1480,.22,.085);
      }
      if(msg.pilot.confirms>previous.pilot.confirms)cross.hit(self?.kills>oldSelf?.kills);
      if(msg.pilot.crash&&msg.pilot.crash.time!==previous.pilot.crash?.time){
        const c=msg.pilot.crash;
        world?.crashFx(c);
        if([6,16,17].includes(c.m))sfxClang();else if(c.m===3)sO(2100,770,.12,.06);else sfxThud(c.speed/12);
      }
    }
    for(const hit of msg.pilot?.hits??[]){
      if(hit.id<=lastDamage)continue;
      lastDamage=hit.id;
      const shift=2+Math.min(3,hit.amount*.08);
      pulse(panel.querySelector('.arenaPilotHud'),[{translate:(-shift*Math.sin(hit.yaw))+'px '+(-shift*Math.cos(hit.yaw))+'px'},{translate:'0px 0px'}],140);
      const duration=hit.weapon===0?115:380;
      const started=received-Math.max(0,msg.time-hit.time);
      if(received-started<duration)damageArcs.push({...hit,started,duration});
    }
    if(msg.removed?.length){
      const batch={...msg,audible:!catchup&&msg.removed.length<2048};
      if(world)applyVoxels(batch,listener);
      else pending.push(batch);
    }
    if((msg.removed?.length??0)<2048)catchup=false;
    prediction.accept(msg,self,world?.predictionMap);
    world?.breakPanes(msg.panes,!newRound&&visibility(listener));
    if(world&&previous&&!newRound){
      if(msg.tracks)world.pastTracks(msg.tracks);
      const launches=msg.launches??msg.shots.filter(s=>!knownShots.has(s.id)).map(s=>{
        const speed=Math.hypot(s.vx,s.vy,s.vz)||1;
        return {...s,dx:s.vx/speed,dy:s.vy/speed,dz:s.vz/speed};
      });
      for(const shot of launches){
        shotsToDraw.push(shot);
        if(shot.owner===id){
          if(preview?.weapon===shot.weapon&&preview.until>=received){preview=null;continue;}
          cross.shot();
        }
        playSoundAt(listener,shot.x,shot.z,msg.mode==='duel'?sfxRail:shotSounds[shot.weapon]);
      }
      for(const beam of msg.beams??[])world.beam(beam);
    }
    if(world&&!newRound){
      const canSee=visibility(listener);
      for(const hit of msg.impacts){
        if(hit.kind==='wreck'&&!hit.remote||hit.id<=lastImpact||msg.time-hit.time>=300||!hit.remote&&hit.weapon!==2&&!canSee(hit.x,hit.z))continue;
        world.impactFx(hit,assets.get(hit.wreck?'w'+hit.wreck:'p'+hit.tank)?.mesh);
        playSoundAt(listener,hit.x,hit.z,hit.kind==='skip'?sfxClang:hit.kind==='rail'?sfxTick:hit.weapon?()=>sfxBoom(1):hit.kind==='hard'?sfxClang:sfxTick);
      }
    }
    if(msg.impacts.length)lastImpact=Math.max(lastImpact,msg.impacts.at(-1).id);
    knownShots=new Set(msg.shots.map(s=>s.id));
    play.hidden=Boolean(msg.pilot)||msg.players.length>=ROOM_LIMIT;
    defeat.classList.toggle('watching',Boolean(msg.pilot?.watch));
    defeat.hidden=!!msg.result||!msg.pilot||Boolean(self?.hp);
    const driving=Boolean(!msg.result&&self?.hp&&world);
    if(!driving&&document.body.classList.contains('arena-driving'))resetInput();
    document.body.classList.toggle('arena-driving',driving);
    const seconds=Math.ceil(msg.left/1000);
    const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    const phase=msg.result?msg.result.leaders.join(' / '):msg.starting?'Старт через '+msg.starting:msg.phase==='waiting'?'Разминка':clock;
    setText(status,BATTLE_MAP_NAMES[msg.district]+' · '+phase+(self?'':' · Зритель'));
    const rows=msg.result?.rows||msg.players;
    ui.update(rows,id,msg.killFeed,msg.time);
    if(!world&&!worldFrame)initWorld(msg.district);
  }
  function depthFor(players){
    const bodies=players.filter(p=>p.hp).concat(state.wrecks.filter(w=>state.time<w.death+WRECK_SOLID));
    return (p,angle,range,except,face,clipped=false)=>{
      const terrain=clipped?range:world.viewDepth(p,angle,range,face);
      const depth=viewBehindBodies(p,angle,terrain,world.sightHeight(p),bodies,except);
      if(face&&depth<terrain)face.top=undefined;
      return depth;
    };
  }
  function visibility(pilot,depth=depthFor(state.players)){
    return (x,z,except)=>!pilot||battleVisible(pilot,x,z,(p,a,r)=>depth(p,a,r,except));
  }
  function setText(node,value){if(node.textContent!==value)node.textContent=value;}
  function applyVoxels(batch,listener){
    const indices=[],falls=[];
    const {voxelBase:base,removed,audible}=batch;
    const spans=batch.falls??[];
    let spanIndex=0;
    for(let i=0;i<removed.length;i++){
      const offset=base+i;
      while(spanIndex<spans.length&&offset>=spans[spanIndex][0]+spans[spanIndex][1])spanIndex++;
      const span=spans[spanIndex];
      if(!span||offset<span[0]){indices.push(removed[i]);continue;}
      const [start,total]=span;
      let group=fallen.get(start);
      if(!group){group={indices:[],animate:audible};fallen.set(start,group);}
      group.indices.push(removed[i]);
      if(offset===start+total-1){
        if(group.animate&&group.indices.length===total)falls.push(group.indices);
        else indices.push(...group.indices);
        fallen.delete(start);
      }
    }
    const impacts=world.updateVoxels(indices,audible&&visibility(listener),batch.rammed,falls,batch.chips);
    for(const {x,z,kind} of impacts)if(kind==='ram')playSoundAt(listener,x,z,()=>sfxThud(.6));
  }
  function initWorld(district){
    view.hidden=false;
    const iframe=document.createElement('iframe');
    worldFrame=iframe;iframe.tabIndex=-1;
    Object.assign(iframe.style,{position:'absolute',inset:'0',width:'100%',height:'100%',visibility:'hidden',pointerEvents:'none'});
    iframe.onload=()=>{
      if(iframe!==worldFrame)return;
      try{
        const selected=getQuality();
        world=iframe.contentWindow.openMatchWorld(selected,state.mode==='duel');
        world.breakPanes(state.panes,false);
        pickups=createPickups(world);
        for(const batch of pending)applyVoxels({...batch,audible:false});
        pending=[];
        const canvas=world.renderer.domElement;
        canvas.removeAttribute('id');canvas.classList.add('arenaScene');view.prepend(canvas);
        lastRender=performance.now();render(lastRender);
      }catch(error){clear();modes.hidden=false;status.textContent='Ошибка загрузки района: '+error.message;}
    };
    iframe.src=location.pathname+location.search+'#match-'+district;
    view.append(iframe);
  }
  function playSoundAt(listener,x,z,playSound){
    if(!listener)return;
    const levels=sndAt(x,z,listener);
    try{playSound();}finally{sndOff(levels);}
  }
  function inputFrame(){
    if(ui.blocked()){
      return {t:'input',match:state.match,move:0,turn:0,yaw:aim,range,height:aimHeight,weapon,fire:false};
    }
    const horizontal=Number(held('KeyW')||held('ArrowUp'))-Number(held('KeyS')||held('ArrowDown'));
    const turn=Number(held('KeyA')||held('ArrowLeft'))-Number(held('KeyD')||held('ArrowRight'));
    const joy=touch.mActive&&!horizontal&&!turn
      ?{x:touch.mx,y:touch.my,magnitude:Math.min(1,(Math.hypot(touch.mx,touch.my)-.2)/.6)}:null;
    engine.load=joy?.magnitude||Math.abs(horizontal);
    if(touchTarget?.moved&&aimDrag){
      aimAt(touchTarget.x,touchTarget.y,prediction.pose||state.players.find(p=>p.id===id));
    }
    return {t:'input',match:state.match,move:horizontal,turn,joy,aiming:lastPoint!=null||aiming(performance.now()),hb:held('Space'),yaw:aim,range,height:aimHeight,weapon,
      fire:keys.has('KeyF')||firePointer!==null||Boolean(touch.fire)};
  }
  function render(now){
    frame=requestAnimationFrame(render);
    if(deadline||!state)return;
    // Bound prediction, but keep rendering, sending controls and receiving corrections.
    const stale=performance.now()-receivedAt>300;
    const {renderer,camera,scene}=world;
    const w=view.clientWidth,h=view.clientHeight;
    if(w!==width||h!==height){
      width=w;height=h;renderer.setSize(w,h,false);camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();
    }
    const dt=Math.max(0,Math.min(.1,(now-lastRender)/1000));
    const drawTime=motion.time(now);
    const visible=drawn=motion.sample('players',state.players.filter(p=>!p.hidden),drawTime);
    const index=visible.findIndex(p=>p.id===id);
    guide(prediction.pose||visible[index],dt);
    if(preview&&preview.until<now)preview=null;
    const input=visible[index]?.hp&&!state.result?inputFrame():null;
    if(input)visible[index]=(stale?prediction.pose:prediction.frame(input,dt))||visible[index];
    const self=visible[index];
    const watching=visible.find(p=>p.id===state.pilot?.watch);
    const focus=watching||self||visible[0]||{x:80,y:0,z:80,h:0,vx:0,vz:0,yaw:0};
    const tracking=self?.hp&&aiming(now)&&!ui.blocked();
    if(state.pilot?.following&&!tracking&&!lastPoint){assist=false;aim=focus.yaw;touchTarget=null;range=24;aimHeight=undefined;}
    const pref=panel.querySelector(".camToggle").getAttribute("aria-pressed")==="true";
    if(world.adaptive!==pref){world.cameraPref(pref);world.adaptive=pref;}
    world.setQuality(getQuality());
    world.follow(focus,visible,now===lastRender?5:dt,w,h,watching?.yaw??aim,watching?24:range,watching?watching.viewAim:(tracking?1:0),!mouseMode&&(touchTarget!=null||manual!=null),watching||!self?.hp?null:mouseTarget,mouseMode||!coarse.matches);
    if(mouseTarget&&self?.hp&&!watching&&!ui.blocked()&&(!state.pilot?.following||tracking))
      aimAt(mouseTarget.x,mouseTarget.y,self);
    lastRender=now;
    SND.tick=Math.max(0,SND.tick-dt);SND.cl=Math.max(0,(SND.cl||0)-dt);
    if(self)engine.vF=self.vx*Math.sin(self.h)+self.vz*Math.cos(self.h);
    baseTank.tank=state.mode==='duel'?'igla':'base';
    engineUpdate(dt,Boolean(self?.hp),engine,baseTank);
    const seen=new Set();
    function model(key,create){
      seen.add(key);
      if(!assets.has(key))assets.set(key,create());
      return assets.get(key);
    }
    const project=(x,y,z)=>{
      vector.set(x,y,z).project(camera);
      if(vector.z>1)return null;
      return [(vector.x*.5+.5)*w,(.5-vector.y*.5)*h];
    };
    const left=view.offsetLeft,top=view.offsetTop;
    const screen=(x,y,z)=>{
      const p=project(x,y,z);return p&&[p[0]+left,p[1]+top];
    };
    let bore;
    const depth=depthFor(visible);
    function drawTank(p,wreck){
      const key='p'+p.id,prior=assets.get(key);
      if(!wreck&&prior&&prior.upgrade!==p.upgrade){
        remove(prior);assets.delete(key);
      }
      const obj=model((wreck?'w':'p')+p.id,()=>{
        const tank=world.makeModel(colors[p.slot],p.upgrade);
        if(wreck){
          for(const mat of Object.values(tank.mats)){
            mat.color?.multiplyScalar(.29);
            mat.emissive?.multiplyScalar(.08);
          }
        }
        scene.add(tank.root);
        return {tank,upgrade:p.upgrade,cover:wreck||p.id===id?null:tankCover(world.graphics,tank),fx:wreck?null:tankEffects(world.graphics,tank,world.barrelSmoke),mesh:tank.root,rings:wreck?null:world.makeRings(labelsRoot),wheel:0,barrel:0,nextSmoke:0};
      });
      const {tank,mesh,rings}=obj;
      if(obj.parked){
        obj.parked=false;scene.add(mesh);
        rings.armor.mesh.visible=rings.ammo.mesh.visible=true;
      }
      const sink=wreck?Math.max(0,Math.min(1,(state.time-p.death-WRECK_SOLID)/WRECK_SINK)):0;
      mesh.position.set(p.x,p.y-sink*3.6,p.z);mesh.rotation.y=p.h;
      tank.susp.rotation.set(p.bodyPitch,0,p.roll);
      tank.stab.quaternion.copy(tank.susp.quaternion).invert();
      tank.turret.rotation.y=p.yaw-p.h;tank.gun.rotation.x=-p.pitch;
      tank.mg.visible=p.lastMain===0;tank.cn.visible=p.lastMain===1;
      if(tank.rk)tank.rk.visible=p.weapon===2;
      if(wreck){
        if(!explodedWrecks.has(p.id)){
          explodedWrecks.add(p.id);
          if(state.time-p.death<750){
            world.impactFx({x:p.x,y:p.y+1.15,z:p.z,weapon:1,kind:'wreck'});
            playSoundAt(focus,p.x,p.z,()=>sfxBoom(1.4));
          }
        }
        if(sink<.35&&now>=obj.nextSmoke){
          obj.nextSmoke=now+95;
          world.wreckSmoke(p.x,mesh.position.y,p.z);
        }
        return;
      }
      obj.cover?.update(watching||self,p,world,depth,now);
      obj.fx.update(p,state.time+Math.max(0,now-receivedAt));
      if(p.spawnAt!=null&&obj.arrived!==p.spawnAt){
        obj.arrived=p.spawnAt;
        if(state.time-p.spawnAt<350)playSoundAt(focus,p.x,p.z,()=>{
          sO(145,910,.31,.10,'triangle');sO(1280,640,.42,.045);
        });
      }
      // Same emissive decay as campaign robots. Only visible models receive hitAt.
      if(p.hitAt!=null&&obj.lastHit!==p.hitAt){
        obj.lastHit=p.hitAt;obj.flash=1;
      }
      if(obj.flash>0){
        const f=obj.flash;
        for(const m of Object.values(tank.mats))m.emissive.setRGB(f,p.id===id?0:f,p.id===id?0:f);
        obj.flash=Math.max(0,f-dt*7);
        if(!obj.flash)obj.clearFlash=true;
      }else if(obj.clearFlash){
        for(const m of Object.values(tank.mats))m.emissive.setRGB(0,0,0);
        obj.clearFlash=false;
      }
      world.coilUpdate(dt,tank);
      if(p.id===id||!state.pilot)world.tireMarks(p,obj);
      obj.wheel+=(p.vx*Math.sin(p.h)+p.vz*Math.cos(p.h))*dt/.56;
      for(const spin of tank.spins)spin.rotation.x=obj.wheel;
      for(let i=0;i<2;i++)tank.wheels[i].rotation.y=p.steer;
      obj.barrel+=p.spin*dt*38;
      for(const barrel of tank.barrels)barrel.rotation.z=obj.barrel;
      const own=p.id===id,enemy=!own;
      world.drawRings(rings,p,own,enemy,dt,screen);
      if(own){
        const n=p.weapon===2?tank.rkMuz[0]:p.weapon===1?tank.cnMuz:tank.mgMuz[0];
        bore=n?.getWorldPosition(muzzle);
      }
    }
    for(const p of visible)if(p.hp)drawTank(p,false);
    for(const wreck of state.wrecks)drawTank(wreck,true);
    for(const item of state.scrap||[]){
      const {mesh}=model('loot'+item.id,()=>world.makeLoot(item,colors[item.slot]));
      const age=(state.time-item.born)/1000;
      const glide=mesh.userData.appeared?1-Math.exp(-dt*28):1;
      mesh.userData.appeared=true;
      mesh.position.set(mesh.position.x+(item.x-mesh.position.x)*glide,world.groundH(item.x,item.z)+.48+Math.max(0,.65+age*3-9*age*age)+.09*Math.sin(age*5),mesh.position.z+(item.z-mesh.position.z)*glide);
      mesh.rotation.y=age*3;mesh.scale.setScalar(Math.min(1,(10-age)*3));
    }
    for(const [key,obj] of assets)if(!seen.has(key)){
      // Keep at most one live model per hidden pilot still on the roster.
      // Remove it from the scene so attached decals disappear as well.
      if(obj.rings&&state.players.some(p=>p.hidden&&key==='p'+p.id)){
        if(!obj.parked){
          obj.parked=true;scene.remove(obj.mesh);
          const r=obj.rings;
          r.armor.mesh.visible=r.ammo.mesh.visible=false;
          r.label.hidden=r.name.hidden=true;
          r.ghost=null;r.key='';obj.flash=0;obj.clearFlash=true;
        }
      }else{remove(obj);assets.delete(key);}
    }
    if(socket?.readyState===WebSocket.OPEN){
      if(input&&now-sent>=32&&socket.bufferedAmount<4096){
        sent=now;
        const tap=taps[0]===weapon;
        socket.send(JSON.stringify({...input,seq:++prediction.seq,tap,cancel:cancel&&!tap,lock:lock??undefined,mouse:mouseMode||undefined}));
        if(tap)taps.shift();
        cancel=false;pressed.clear();
      }
    }
    for(const shot of shotsToDraw)world.muzzle(shot,assets.get('p'+shot.owner)?.tank,shot.owner===id);
    shotsToDraw.length=0;
    const visibleFx=visibility(watching||self,world.viewDepth);
    world.effects(dt,motion.sample('shots',state.shots,drawTime),(x,z)=>visibleFx(x,z)||
      state.flashes?.some(f=>(f.x-x)**2+(f.z-z)**2<=16));
    if(tracking)spreadUntil=now;
    const sinceShot=state.pilot?.lastShot==null?Infinity:state.time-state.pilot.lastShot;
    const alpha=Math.max(0,Math.min(1,1-Math.min(now-spreadUntil,sinceShot-1000)/280));
    world.sightMask(watching||self,depth,state.flashes??[],state.time);
    drawMatchSight(sight,watching||self,world.groundH,depth,project,w,h,bore,alpha,true);
    if(!sight.hidden)drawBonuses(sight.getContext('2d'),visible,project,state.time+Math.max(0,now-receivedAt));
    if(self?.hp&&!state.result)display.warning(state.pilot,now,damageArcs);
    if(damageArcs.length){
      damageArcs=damageArcs.filter(hit=>now<hit.started+hit.duration);
      if(self)drawDamageArcs(sight.getContext('2d'),self,damageArcs,now,project);
    }
    const desired=touchTarget?[(touchTarget.x+1)*w/2+view.offsetLeft,(1-touchTarget.y)*h/2+view.offsetTop]:self&&screen(self.x+Math.sin(aim)*range,aimHeight??self.y,self.z+Math.cos(aim)*range);
    if(self?.hp&&state.pilot){
      const p=state.pilot,w=state.mode==='duel'?DUEL_GUN:BATTLE_WEAPONS[p.weapon];
      const age=Math.max(0,now-receivedAt);
      const progress=p.hot?1-p.heat:1-Math.max(0,(p.reload-age)/((self.upgrade==="load"&&p.weapon===1?800:1000)*(w.reload||1/w.rate)),(p.swap-age)/350);
      cross.update(progress,!p.ammo[p.weapon],state.mode==='duel'?'rail':w.id,lock!=null,!p.hot&&!p.salvo,p.heat,p.spin,p.hot);
    }
    hud.render(now,self,state.pilot,range,bore,screen,desired,state.mode==='duel');
    if(!defeat.hidden){
      const death=state.pilot.death;
      setText(defeatTitle,death===null?'Выход на арену':'Танк подбит');
      setText(watchLabel,watching?'Камера · '+watching.name:'');
      const progress=death===null?RESPAWN_DELAY:Math.max(0,Math.min(RESPAWN_DELAY,state.time-death));
      const ready=progress>=RESPAWN_DELAY;
      const roundEnded=state.phase==='result';
      waiting.hidden=ready||roundEnded;reviveProgress.value=progress;
      respawn.hidden=!ready||state.pilot.requested||roundEnded;
      spawnWait.hidden=!state.pilot.requested&&!roundEnded;
      setText(spawnWait,roundEnded?'Ожидание следующего раунда':'Поиск безопасной позиции…');
    }
    pickups.update(state.bonuses??[],visible,state.time+Math.max(0,now-receivedAt));
    world.render(dt);
  }
  function selectWeapon(index){
    if(state?.mode==='duel'||ui.blocked()||!state?.players.some(p=>p.id===id&&p.hp))return;
    const next=(index+3)%3;
    if(next!==weapon){taps.length=0;preview=null;cancel=true;weapon=next;sfxClick();sO(1400,700,.06,.06,'square');}
  }
  for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
    if(panel.hidden)return;
    if(e.key==='Escape'){e.stopImmediatePropagation();if(type==='keydown'&&!ui.escape())exit();return;}
    if(deadline||ui.blocked())return;
    if(e.target.closest?.('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return;
    if(/^(Key[EGPRT]|Enter)$/.test(e.code)){e.stopImmediatePropagation();return;}
    if(!/^(Key[WASDFQ]|Digit[123]|Arrow(Up|Down|Left|Right)|Space)$/.test(e.code))return;
    if(!socket||e.code==='Space'&&e.target.closest?.('button')){e.stopImmediatePropagation();return;}
    e.preventDefault();e.stopImmediatePropagation();
    if(type==='keydown'){
      if(e.code==='KeyQ'){if(!e.repeat)selectWeapon(weapon+1);}
      else if(e.code.startsWith('Digit')){if(!e.repeat)selectWeapon(Number(e.code.at(-1))-1);}
      else {if(e.code==='KeyF'&&!e.repeat)press();if(!e.repeat)pressed.add(e.code);keys.add(e.code);}
    }else keys.delete(e.code);
  },true);
  window.addEventListener('blur',resetInput);
  window.addEventListener('pointerdown',e=>{
    if(!panel.hidden&&e.target.closest('#bFire'))press();
    if(!panel.hidden&&e.target.closest('#bSwap')){
      if(ui.blocked()||state?.result)return;
      pulse(el('bSwap'),[{scale:'.85'},{scale:'1'}],125);
      e.preventDefault();e.stopImmediatePropagation();selectWeapon(weapon+1);
    }
  },true);
  view.addEventListener('wheel',e=>{e.preventDefault();if(Math.abs(e.deltaY)>4)selectWeapon(weapon+Math.sign(e.deltaY));},{passive:false});
  function aimAt(x,y,me){
    if(!me?.hp||!world)return;
    ray.setFromCamera({x,y},world.camera);
    plane.constant=-me.y;
    const point=world.aimPoint(ray.ray.origin,ray.ray.direction)||ray.ray.intersectPlane(plane,vector);
    if(point){
      aim=Math.atan2(point.x-me.x,point.z-me.z);
      range=Math.hypot(point.x-me.x,point.z-me.z);
      aimHeight=point.y;
    }
  }
  function mouseAim(e){
    mouseMode=true;assist=false;manual=lastPoint=lock=null;
    aimUntil=performance.now()+220;
    touchTarget=null;
    const b=view.getBoundingClientRect();
    mouseTarget={x:boundAxis(2*(e.clientX-b.left)/b.width-1),y:boundAxis(1-2*(e.clientY-b.top)/b.height)};
    aimAt(mouseTarget.x,mouseTarget.y,prediction.pose||state?.players.find(p=>p.id===id));
  }
  const boundAxis=value=>Math.max(-1,Math.min(1,value));
  view.onpointermove=e=>{
    if(deadline||ui.blocked())return;
    if(e.pointerType!=='touch'){if(!aimDrag)mouseAim(e);return;}
    if(e.pointerId!==aimDrag?.id||!touchTarget)return;
    const deltaX=e.clientX-aimDrag.x,deltaY=e.clientY-aimDrag.y;
    if(!touchTarget.moved&&Math.hypot(deltaX,deltaY)<4)return;
    aimDrag.x=e.clientX;aimDrag.y=e.clientY;
    if(!deltaX&&!deltaY)return;
    touchTarget.x=boundAxis(touchTarget.x+4*deltaX/view.clientWidth);
    touchTarget.y=boundAxis(touchTarget.y-4*deltaY/view.clientHeight);
    touchTarget.moved=true;
  };
  view.onpointerdown=e=>{
    if(deadline||ui.blocked()||e.button!==0||state?.pilot?.death!=null)return;
    if(e.pointerType==='touch'){
      const me=state?.players.find(p=>p.id===id);
      if(aimDrag||!world||!me?.hp)return;
      const releasing=manual!=null;
      mouseTarget=null;mouseMode=assist=false;lock=manual=lastPoint=null;
      if(touchTarget)touchTarget.moved=false;
      if(!touchTarget){
        const tx=me.x+Math.sin(aim)*range,tz=me.z+Math.cos(aim)*range;
        vector.set(tx,aimHeight??world.groundH(tx,tz),tz).project(world.camera);
        touchTarget={x:boundAxis(vector.x),y:boundAxis(vector.y),moved:false};
      }
      aimDrag={id:e.pointerId,releasing,start:e.timeStamp,x:e.clientX,y:e.clientY};
    }else{
      firePointer=e.pointerId;press();
      mouseAim(e);
    }
    view.setPointerCapture(e.pointerId);
  };
  view.onpointerup=view.onpointercancel=view.onlostpointercapture=e=>{
    if(e.pointerId===firePointer)firePointer=null;
    if(e.pointerId===aimDrag?.id){
      if(touchTarget?.moved)aimAt(touchTarget.x,touchTarget.y,prediction.pose||state?.players.find(p=>p.id===id));
      const released=e.type==='pointerup'&&e.pointerType==='touch'&&coarse.matches;
      assist=released&&!aimDrag.releasing&&touchTarget?.moved;
      if(released&&!touchTarget?.moved&&e.timeStamp-aimDrag.start<350){
        manual=pickTank(e.clientX,e.clientY);
        if(manual!=null){touchTarget=null;sfxClick();}
      }
      aimDrag=null;
    }
  };
}
