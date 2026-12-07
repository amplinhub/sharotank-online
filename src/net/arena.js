import * as THREE from 'three';
import {BATTLE_MAP_NAMES,BATTLE_MODES,BATTLE_PROTOCOL} from '../lib/battle-rules.js';
import {engineUpdate,SND,sInit,sndAt,sndOff,sfxBoom,sfxCannon,sfxClick,sfxMg,sfxRocket,sfxThud,sfxTick} from '../lib/sound.js';
import {MatchMotion} from './match-motion.js';
import {createMatchHud} from './match-hud.js';
import {drawMatchSight} from './match-sight.js';

const labels={ffa:'Каждый за себя',teams:'Командный бой'};
const colors=[0x48aaff,0xf46d66,0xffc048,0x77db90];
const matchOrigin=import.meta.env.VITE_MATCH_ORIGIN || location.origin;

export function setupArena({getQuality,touch,resetTouch,restoreWeaponUI}){
  const panel=document.getElementById('netArena');
  const el=id=>document.getElementById(id);
  const scores=panel.querySelector('output'),status=panel.querySelector('h2'),modes=panel.querySelector('fieldset');
  const qualitySelect=panel.querySelector('.arenaQuality'),ping=panel.querySelector('.arenaPing');
  const view=panel.querySelector('.arenaView'),sight=view.querySelector('.arenaSight'),play=panel.querySelector('.arenaPlay');
  const hud=createMatchHud(panel,restoreWeaponUI);
  const assets=new Map(),keys=new Set(),motion=new MatchMotion();
  const engine={vF:0,load:0},baseTank={tank:'base',engine:0};
  const vector=new THREE.Vector3(),ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const shotSounds=[()=>sfxMg('gau'),sfxCannon,sfxRocket];
  let worldFrame,world,frame,socket,state,id,quality,openedFromMenu;
  let knownShots=new Set(),pending=[],fallen=new Map(),catchup=true;
  let aim=0,range=24,firePointer=null,weapon=0,lastRender=0,width=0,height=0,sent=0,sentPing=0,rtt=null;

  function remove(obj){
    world.scene.remove(obj.mesh);
    world.disposeModel(obj.tank);
  }
  function clearWorld(){
    cancelAnimationFrame(frame);
    if(world){
      for(const obj of assets.values())remove(obj);
      world.renderer.dispose();world.renderer.forceContextLoss();world.renderer.domElement.remove();
    }
    assets.clear();
    worldFrame?.remove();worldFrame=world=null;
    sight.hidden=true;width=height=0;lastRender=0;
  }
  function resetInput(){keys.clear();firePointer=null;engine.load=0;resetTouch();}
  function clear(){
    if(socket){socket.onopen=socket.onclose=socket.onmessage=null;socket.close();socket=null;}
    clearWorld();motion.clear();resetInput();hud.hide();
    state=id=null;knownShots.clear();pending=[];fallen.clear();catchup=true;
    rtt=null;sentPing=sent=0;ping.hidden=true;ping.textContent='Пинг —';
    engineUpdate(.1,false,engine,baseTank);
    view.hidden=play.hidden=true;scores.textContent='';
    document.body.classList.remove('arena-driving');
  }
  function open(e){
    openedFromMenu=e.currentTarget.id==='bMatches';
    el('help').hidden=el('lobby').hidden=true;
    clear();panel.hidden=false;modes.hidden=false;status.textContent='';
    if(!/^https?:$/.test(location.protocol))return;
    fetch(new URL('/api/rooms',matchOrigin)).then(r=>{
      if(!r.ok)throw Error('Match server unavailable');
      return r.json();
    }).then(list=>{
      if(panel.hidden||socket)return;
      for(const room of list)if(BATTLE_MODES.includes(room.mode))
        modes.querySelector('[data-mode="'+room.mode+'"] small').textContent=room.players+'/4';
    }).catch(()=>{if(!panel.hidden&&!socket)status.textContent='Сервер комнат недоступен';});
  }
  el('bMatches').addEventListener('click',open);
  el('lbArenas').addEventListener('click',open);
  panel.querySelector('.arenaExit').onclick=()=>{
    clear();panel.hidden=true;el(openedFromMenu?'help':'lobby').hidden=false;
  };
  play.onclick=()=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({t:'play'}));};
  for(const button of modes.querySelectorAll('[data-mode]'))button.onclick=()=>connect(button.dataset.mode);

  function connect(mode){
    clear();quality=qualitySelect.value||getQuality();modes.hidden=true;status.textContent='Подключение…';
    if(!/^https?:$/.test(location.protocol)){modes.hidden=false;status.textContent='Открой игру через сервер матчей';return;}
    sInit();
    const endpoint=new URL('/matches',matchOrigin);
    endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
    ping.hidden=false;
    socket=new WebSocket(endpoint);
    socket.onopen=()=>socket.send(JSON.stringify({t:'join',version:BATTLE_PROTOCOL,mode,name:panel.querySelector('input').value}));
    socket.onclose=e=>{
      clear();modes.hidden=false;
      status.textContent=e.reason==='protocol-version'?'Обнови страницу до версии сервера':'Связь прервана';
    };
    socket.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if(msg.t==='joined'){id=msg.id;return;}
      if(msg.t==='pong'){
        const sample=performance.now()-msg.at;
        if(sample>=0){rtt=rtt===null?sample:rtt*.7+sample*.3;ping.textContent='Пинг '+Math.round(rtt)+' мс';}
        return;
      }
      if(!BATTLE_MAP_NAMES[msg.district]||!Number.isFinite(msg.time)){
        clear();modes.hidden=false;status.textContent='Требуется обновление сервера матчей';return;
      }
      receive(msg);
    };
  }

  function receive(msg){
    const previous=state,newRound=previous?.match!==msg.match,changeMap=previous?.district!==msg.district;
    const oldSelf=previous?.players.find(p=>p.id===id);
    state=msg;motion.push(msg,performance.now());
    const self=msg.players.find(p=>p.id===id),listener=self||msg.players.find(p=>!p.hidden);
    if(newRound){
      knownShots.clear();pending=[];fallen.clear();catchup=true;
      if(changeMap)clearWorld();
      else world?.resetMap();
    }
    if(self&&(newRound||!oldSelf?.hp)){aim=self.yaw;range=24;weapon=msg.pilot.weapon;}
    if(msg.removed?.length){
      const batch={...msg,audible:!catchup&&msg.removed.length<2048};
      if(world)applyVoxels(batch,listener);
      else pending.push(batch);
    }
    if((msg.removed?.length??0)<2048)catchup=false;
    world?.breakPanes(msg.panes,!newRound);
    if(world&&previous&&!newRound){
      for(const shot of msg.shots)if(!knownShots.has(shot.id)){
        world.muzzle(shot);
        playSoundAt(listener,shot.x,shot.z,shotSounds[shot.weapon]);
      }
    }
    knownShots=new Set(msg.shots.map(s=>s.id));
    play.hidden=Boolean(self)||msg.players.length>=4;
    const driving=Boolean(self?.hp&&world);
    if(!driving&&document.body.classList.contains('arena-driving'))resetInput();
    document.body.classList.toggle('arena-driving',driving);
    const seconds=Math.ceil(msg.left/1000);
    const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    const phase=msg.result?msg.result.leaders.join(' / '):msg.phase==='waiting'?'Разминка':clock;
    setText(status,BATTLE_MAP_NAMES[msg.district]+' · '+phase+(self?'':' · Зритель'));
    const rows=msg.result?.rows||msg.players;
    setText(scores,rows.map(p=>(p.id===id?'Ты · ':'')+p.name+(msg.mode==='teams'?(p.team?' · красные':' · синие'):'')+' · '+p.kills).join('\n'));
    if(!world&&!worldFrame)initWorld(msg.district);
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
    const impacts=world.updateVoxels(indices,audible,batch.rammed,falls,batch.chips);
    for(const {x,z,kind} of impacts)playSoundAt(listener,x,z,kind==='ram'?()=>sfxThud(.6):kind==='bullet'?sfxTick:()=>sfxBoom(1));
  }
  function initWorld(district){
    view.hidden=false;
    const iframe=document.createElement('iframe');
    worldFrame=iframe;iframe.tabIndex=-1;
    Object.assign(iframe.style,{position:'absolute',inset:'0',width:'100%',height:'100%',visibility:'hidden',pointerEvents:'none'});
    iframe.onload=()=>{
      if(iframe!==worldFrame)return;
      try{
        world=iframe.contentWindow.openMatchWorld(quality);
        world.breakPanes(state.panes,false);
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
  function sendInput(){
    const horizontal=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));
    const turn=Number(keys.has('KeyA')||keys.has('ArrowLeft'))-Number(keys.has('KeyD')||keys.has('ArrowRight'));
    const joy=touch.mActive&&!horizontal&&!turn
      ?{x:touch.mx,y:touch.my,magnitude:Math.min(1,(Math.hypot(touch.mx,touch.my)-.2)/.6)}:null;
    engine.load=joy?.magnitude||Math.abs(horizontal);
    if(touch.active){aim=Math.atan2(touch.sx,touch.sy);range=5+touch.amag*24;}
    socket.send(JSON.stringify({t:'input',match:state.match,move:horizontal,turn,joy,hb:keys.has('Space'),yaw:aim,range,weapon,
      fire:keys.has('KeyF')||firePointer!==null||Boolean(touch.fire)}));
  }
  function render(now){
    frame=requestAnimationFrame(render);
    const {renderer,camera,scene}=world;
    const w=view.clientWidth,h=view.clientHeight;
    if(w!==width||h!==height){
      width=w;height=h;renderer.setSize(w,h,false);camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();
    }
    const dt=Math.min(.1,(now-lastRender)/1000);
    const drawTime=motion.time(now);
    const visible=motion.sample('players',state.players.filter(p=>!p.hidden),drawTime);
    const self=visible.find(p=>p.id===id);
    const focus=self||visible[0]||{x:80,y:0,z:80,yaw:0};
    world.follow(focus,visible,now===lastRender?5:dt,w,h);
    lastRender=now;world.effects(dt,motion.sample('shots',state.shots,drawTime));
    SND.tick=Math.max(0,SND.tick-dt);
    if(self)engine.vF=self.vx*Math.sin(self.h)+self.vz*Math.cos(self.h);
    engineUpdate(dt,Boolean(self?.hp),engine,baseTank);
    const seen=new Set();
    function model(key,create){
      seen.add(key);
      if(!assets.has(key))assets.set(key,create());
      return assets.get(key);
    }
    for(const p of visible){
      const obj=model('p'+p.id,()=>{
        const tank=world.makeModel(colors[state.mode==='teams'?p.team:p.slot]);
        scene.add(tank.root);
        return {tank,mesh:tank.root,wheel:0,barrel:0};
      });
      const {tank,mesh}=obj;
      mesh.position.set(p.x,p.y,p.z);mesh.rotation.y=p.h;mesh.visible=p.hp>0;
      tank.susp.rotation.set(p.bodyPitch,0,p.roll);
      tank.turret.rotation.y=p.yaw-p.h;tank.gun.rotation.x=-p.pitch;
      tank.mg.visible=p.lastMain===0;tank.cn.visible=p.lastMain===1;
      if(tank.rk)tank.rk.visible=p.weapon===2;
      obj.wheel+=(p.vx*Math.sin(p.h)+p.vz*Math.cos(p.h))*dt/.56;
      for(const spin of tank.spins)spin.rotation.x=obj.wheel;
      for(let i=0;i<2;i++)tank.wheels[i].rotation.y=p.steer;
      obj.barrel+=p.spin*dt*38;
      for(const barrel of tank.barrels)barrel.rotation.z=obj.barrel;
    }
    for(const [key,obj] of assets)if(!seen.has(key)){remove(obj);assets.delete(key);}
    if(socket?.readyState===WebSocket.OPEN){
      if(now-sentPing>1100){sentPing=now;socket.send(JSON.stringify({t:'ping',at:now}));}
      if(self?.hp&&now-sent>33){sent=now;sendInput();}
    }
    const project=(x,y,z)=>{
      vector.set(x,y,z).project(camera);
      if(vector.z>1)return null;
      return [(vector.x*.5+.5)*w,(.5-vector.y*.5)*h];
    };
    drawMatchSight(sight,self,aim,project,w,h);
    const lock=self?.hp&&visible.find(p=>p.hp&&p.id===state.pilot?.lock);
    hud.render(now,self&&{...self,aim,range},state.pilot,weapon,lock,(x,y,z)=>{
      const p=project(x,y,z);return p&&[p[0]+view.offsetLeft,p[1]+view.offsetTop];
    });
    renderer.render(scene,camera);
  }
  function selectWeapon(index){
    if(!state?.pilot)return;
    const next=(index+3)%3;
    if(next!==weapon){weapon=next;sfxClick();}
  }
  for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
    if(panel.hidden)return;
    if(e.key==='Escape'){e.stopImmediatePropagation();if(type==='keydown')panel.querySelector('.arenaExit').click();return;}
    if(e.target.closest?.('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return;
    if(/^(Key[EGPRT]|Enter)$/.test(e.code)){e.stopImmediatePropagation();return;}
    if(!/^(Key[WASDFQ]|Digit[123]|Arrow(Up|Down|Left|Right)|Space)$/.test(e.code))return;
    if(!socket||e.code==='Space'&&e.target.closest?.('button')){e.stopImmediatePropagation();return;}
    e.preventDefault();e.stopImmediatePropagation();
    if(type==='keydown'){
      if(e.code==='KeyQ'){if(!e.repeat)selectWeapon(weapon+1);}
      else if(e.code.startsWith('Digit')){if(!e.repeat)selectWeapon(Number(e.code.at(-1))-1);}
      else keys.add(e.code);
    }else keys.delete(e.code);
  },true);
  window.addEventListener('blur',resetInput);
  window.addEventListener('pointerdown',e=>{
    if(!panel.hidden&&e.target.closest('#bSwap')){
      e.preventDefault();e.stopImmediatePropagation();selectWeapon(weapon+1);
    }
  },true);
  panel.addEventListener('click',e=>{
    if(e.target.closest('#wdrum')){e.stopPropagation();selectWeapon(weapon+1);}
  },true);
  view.addEventListener('wheel',e=>{e.preventDefault();if(Math.abs(e.deltaY)>4)selectWeapon(weapon+Math.sign(e.deltaY));},{passive:false});
  function pointerAim(e){
    const me=state?.players.find(p=>p.id===id);
    if(!me||!world||e.pointerType==='touch')return;
    const b=view.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-b.left)/b.width-1,y:1-2*(e.clientY-b.top)/b.height},world.camera);
    plane.constant=-me.y;
    if(ray.ray.intersectPlane(plane,vector)){aim=Math.atan2(vector.x-me.x,vector.z-me.z);range=Math.hypot(vector.x-me.x,vector.z-me.z);}
  }
  view.onpointermove=pointerAim;
  view.onpointerdown=e=>{
    if(e.button!==0||e.pointerType==='touch')return;
    pointerAim(e);firePointer=e.pointerId;view.setPointerCapture(e.pointerId);
  };
  view.onpointerup=view.onpointercancel=view.onlostpointercapture=e=>{if(e.pointerId===firePointer)firePointer=null;};
}
