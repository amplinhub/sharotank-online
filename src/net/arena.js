import * as THREE from 'three';
import {MatchMotion} from './match-motion.js';
import {engineUpdate,sInit,sndAt,sndOff,sfxBoom,sfxCannon,sfxThud} from '../lib/sound.js';

const labels={ffa:'Каждый за себя',teams:'Командный бой',siege:'Осада'};
const colors=[0x48aaff,0xf46d66,0xffc048,0x77db90];
const matchOrigin=import.meta.env.VITE_MATCH_ORIGIN || location.origin;

function arenaTexture() {
  const c=document.createElement('canvas'); c.width=c.height=768;
  const g=c.getContext('2d');
  g.fillStyle='#b9b8a1'; g.fillRect(0,0,768,768);
  for (let i=0;i<6500;i++) {
    const x=(i*347+i*i*3)%768,y=(i*73+Math.floor(i/11)*197)%768;
    g.fillStyle=i%2?'#aaa994':'#c3c2ae'; g.fillRect(x,y,2+i%4,2);
  }
  g.fillStyle='#828882'; g.fillRect(316,0,136,768); g.fillRect(0,316,768,136);
  g.strokeStyle='#e1d6a5'; g.lineWidth=3; g.setLineDash([15,13]);
  for (const [x,z,xx,zz] of [[384,0,384,768],[0,384,768,384]]) {
    g.beginPath();g.moveTo(x,z);g.lineTo(xx,zz);g.stroke();
  }
  g.setLineDash([]); g.strokeStyle='#ded7af';g.strokeRect(8,8,752,752);
  for (const x of [62,706]) for (const y of [62,706]) {
    g.fillStyle='#989c8c';g.fillRect(x-44,y-44,88,88);g.strokeRect(x-41,y-41,82,82);
  }
  return new THREE.CanvasTexture(c);
}

export function setupArena({makeModel,disposeModel,getQuality,touch,resetTouch}) {
  const panel=document.getElementById('netArena');
  const hud=panel.querySelector('output'), status=panel.querySelector('h2'), modes=panel.querySelector('fieldset');
  const qualitySelect=panel.querySelector('.arenaQuality'),shop=panel.querySelector('.arenaShop');
  let worldFrame,world,lastFrame=0,stateHasAim=false,pendingVoxels=[];
  let renderer,scene,camera,ground,shadow,socket,state,id,frame,aim=0,aimRange=24,seq=0;
  let graphics=THREE,quality,width,height,sharedDrive=false,voxelCatchup=true;
  const assets=new Map(),keys=new Set(),motion=new MatchMotion();
  const engine={vF:0,load:0}, baseTank={tank:'base',engine:0};
  let knownShots=new Set();
  let firePointer=null;
  const view=panel.querySelector('.arenaView'), play=panel.querySelector('.arenaPlay');
  play.onclick=()=>{ if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({t:'play'})); };
  const vector=new THREE.Vector3(), ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  function clear() {
    cancelAnimationFrame(frame);
    if (socket) { socket.onopen=socket.onclose=socket.onmessage=null; socket.close(); socket=null; }
    for (const obj of assets.values()) remove(obj);
    assets.clear(); motion.clear(); resetInput(); state=null; id=null;
    sharedDrive=false; voxelCatchup=true; knownShots.clear(); engineUpdate(.1,false,engine,baseTank);
    if (renderer) {
      if (!world) { shadow.geometry.dispose(); shadow.material.dispose(); ground.material.map?.dispose(); ground.geometry.dispose(); ground.material.dispose(); }
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); renderer=null;
    }
    worldFrame?.remove(); worldFrame=world=null; pendingVoxels=[]; stateHasAim=false;
    graphics=THREE; width=height=0;
    view.hidden=play.hidden=shop.hidden=true; hud.textContent='';
    document.body.classList.remove('arena-driving');
  }
  function remove(obj) {
    scene.remove(obj.mesh);
    if (obj.tank) { obj.ring.material.dispose(); (world?.disposeModel||disposeModel)(obj.tank); }
    else obj.mesh.traverse(m=>{m.geometry?.dispose(); m.material?.dispose();});
  }
  let openedFromMenu=false;
  function open(e) {
    openedFromMenu=e.currentTarget.id==='bMatches';
    document.getElementById('help').hidden=true;
    clear(); panel.hidden=false; modes.hidden=false; status.textContent='Выбери комнату';
    document.getElementById('lobby').hidden=true;
    if (!/^https?:$/.test(location.protocol)) return;
    fetch(new URL('/api/rooms',matchOrigin)).then(r=>{
      if(!r.ok) throw new Error('Match server unavailable');
      return r.json();
    }).then(list=>{
      for (const r of list) modes.querySelector('[data-mode="'+r.mode+'"]').textContent=labels[r.mode]+' · '+r.players+'/4';
    }).catch(()=>{status.textContent='Для постоянных комнат открой игру по адресу сервера матчей.';});
  }
  document.getElementById('bMatches').addEventListener('click',open);
  document.getElementById('lbArenas').addEventListener('click',open);
  panel.querySelector('.arenaExit').onclick=()=>{
    clear(); panel.hidden=true; document.getElementById(openedFromMenu?'help':'lobby').hidden=false;
  };
  function mesh(shape,color) {
    const m=new graphics.Mesh(shape,new graphics.MeshLambertMaterial({color}));
    scene.add(m); return m;
  }
  function connect(mode) {
    clear(); quality=qualitySelect.value||getQuality(); modes.hidden=true; status.textContent='Подключение…';
    if (!/^https?:$/.test(location.protocol)) { modes.hidden=false; status.textContent='Открой игру через сервер матчей.'; return; }
    sInit();
    const endpoint=new URL('/matches',matchOrigin);
    endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
    socket=new WebSocket(endpoint);
    socket.onopen=()=>socket.send(JSON.stringify({t:'join',version:1,mode,name:panel.querySelector('input').value}));
    socket.onerror=()=>{};
    socket.onclose=()=>{clear(); modes.hidden=false; status.textContent='Связь прервана. Выбери комнату для повторного входа.';};
    socket.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if (msg.t==='joined') { id=msg.id; sharedDrive=mode==='ffa'&&msg.drive==='campaign'; return; }
      const previous=state, restore=previous&&previous.match!==msg.match;
      state=msg; motion.push(msg,performance.now());
      const me=state.players.find(p=>p.id===id);
      const listener=me||state.players.find(p=>!p.hidden);
      if(restore) voxelCatchup=true;
      if(world && (restore||msg.removed?.length)){
        const impacts=world.updateVoxels(msg.removed||[],restore,!voxelCatchup,msg.rammed);
        for(const {x,z,kind} of impacts) playSoundAt(listener,x,z,kind==='ram'?()=>sfxThud(.6):()=>sfxBoom(1));
      }
      if(world&&previous&&!restore){
        for(const shot of msg.shots) if(!knownShots.has(shot.id)){
          world.muzzle(shot.x,shot.z);
          playSoundAt(listener,shot.x,shot.z,sfxCannon);
        }
      }
      knownShots=new Set(msg.shots.map(shot=>shot.id));
      if(!world && msg.mode==='ffa'){
        if(restore) pendingVoxels=[];
        pendingVoxels.push(...(msg.removed||[]));
      }
      if((msg.removed?.length||0)<2048) voxelCatchup=false;
      if(me && !stateHasAim){aim=me.yaw;stateHasAim=true;}
      play.hidden=Boolean(me)||state.players.length>=4;
      shop.hidden=!me || mode!=='siege';
      const driving=Boolean(me?.hp&&renderer);
      if(!driving&&document.body.classList.contains('arena-driving')) resetInput();
      document.body.classList.toggle('arena-driving',driving);
      const time=Math.ceil(state.left/1000);
      let phase=mode==='siege'?'Волна '+state.wave:Math.floor(time/60)+':'+String(time%60).padStart(2,'0');
      if (state.phase==='waiting') phase='Ожидание соперника';
      if (state.result) phase=mode==='siege'?'Отряд подбит':(state.result.leaders.length>1?'Ничья: ':'Победа: ')+state.result.leaders.join(', ');
      status.textContent=labels[mode]+' · '+phase+(me?'':' · Зритель');
      hud.textContent=state.result ? state.result.rows.map(p=>p.name+' · '+p.kills+' ☠').join('\n') : state.players.map(p=>(p.id===id?'Ты · ':'')+p.name+(mode==='teams'?(p.team?' [красные]':' [синие]'):'')+' · '+p.kills+' ☠'+(p.hidden?'':' · '+p.hp+' HP')).join('\n')+(me && mode==='siege'?'\nЛом: '+me.credits:'');
      if (!renderer && !worldFrame) init();
    };
  }
  for (const btn of modes.querySelectorAll('[data-mode]')) btn.onclick=()=>connect(btn.dataset.mode);
  function init() {
    view.hidden=false;
    if(state.mode==='ffa'){
      worldFrame=document.createElement('iframe');
      worldFrame.tabIndex=-1;
      Object.assign(worldFrame.style,{position:'absolute',inset:'0',width:'100%',height:'100%',visibility:'hidden',pointerEvents:'none'});
      worldFrame.onload=()=>{
        try {
          world=worldFrame.contentWindow.openMatchWorld(quality);
          ({scene,camera,renderer,graphics}=world);
          world.updateVoxels(pendingVoxels,false); pendingVoxels=[];
          renderer.domElement.removeAttribute('id');
          view.appendChild(renderer.domElement);
          lastFrame=performance.now(); render(lastFrame);
        } catch(error){ clear(); modes.hidden=false; status.textContent='Ошибка загрузки района: '+error.message; }
      };
      worldFrame.src=location.pathname+location.search+'#match-west';
      view.appendChild(worldFrame);
      return;
    }
    renderer=new THREE.WebGLRenderer({antialias:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio,{low:1,med:1.5,high:2}[quality]));
    view.appendChild(renderer.domElement);
    scene=new THREE.Scene(); scene.background=new THREE.Color(0x192d31);
    camera=new THREE.OrthographicCamera(-30,30,30,-30,0.1,180);
    camera.position.set(0,62,33); camera.lookAt(0,0,0);
    scene.add(new THREE.HemisphereLight(0xfff5da,0x637485,.65));
    const sun=new THREE.DirectionalLight(0xffe3af,1); sun.intensity=.55; sun.position.set(-8,15,6); scene.add(sun);
    ground=mesh(new THREE.BoxGeometry(50,.5,50),0x455849); ground.position.y=-.28;
    ground.material.map=arenaTexture(); ground.material.needsUpdate=true;
    shadow=new THREE.Mesh(new THREE.CircleGeometry(74,60,Math.PI*.75,Math.PI*1.5),
      new THREE.MeshBasicMaterial({color:0x10252c,transparent:true,opacity:.22,depthWrite:false}));
    shadow.rotation.order='YXZ';shadow.rotation.x=-Math.PI/2;scene.add(shadow);
    lastFrame=performance.now(); render(lastFrame);
  }
  function robot() {
    const bot=new THREE.Group(); scene.add(bot);
    function block(x,y,z,w,h,d,c) {
      const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshLambertMaterial({color:c}));
      m.position.set(x,y,z);bot.add(m);
    }
    block(0,1,0,1.5,1.1,1.3,0xe3a53f);
    block(0,1.15,.68,.95,.35,.12,0x442b2b);
    block(0,1.15,.76,.36,.2,.1,0xff5342);
    for (const x of [-.9,.9]) for (const z of [-.6,.6]) block(x,.42,z,.4,.8,.5,0x333d40);
    return {mesh:bot};
  }
  function sync(items,prefix,create,update,seen) {
    for (const item of items) {
      const key=prefix+item.id; seen.add(key);
      let obj=assets.get(key);
      if (!obj) { obj=create(item); assets.set(key,obj); }
      update(obj,item);
    }
  }
  function playSoundAt(listener,x,z,playSound) {
    if(!listener) return;
    const levels=sndAt(x,z,listener);
    try{ playSound(); } finally{ sndOff(levels); }
  }
  function resetInput() {
    keys.clear(); firePointer=null; engine.load=0; resetTouch();
  }
  function sendInput(me) {
    let move=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));
    let turn=Number(keys.has('KeyA')||keys.has('ArrowLeft'))-Number(keys.has('KeyD')||keys.has('ArrowRight'));
    let joy=null;
    if(touch.mActive&&!move&&!turn){
      if(sharedDrive) joy={x:touch.mx,y:touch.my,magnitude:Math.min(1,(Math.hypot(touch.mx,touch.my)-.2)/.6)};
      else { move=-touch.my; turn=-touch.mx; }
    }
    engine.load=joy?.magnitude||Math.abs(move);
    if(touch.active){
      aim=Math.atan2(touch.sx,touch.sy);
      aimRange=5+touch.amag*24;
    }
    socket.send(JSON.stringify({t:'input',match:state.match,move,turn,joy,hb:sharedDrive&&keys.has('Space'),yaw:aim,range:aimRange,
      fire:me.hp>0&&((!sharedDrive&&keys.has('Space'))||keys.has('KeyF')||firePointer!==null||Boolean(touch.fire))}));
  }
  let sent=0;
  function render(now=performance.now()) {
    frame=requestAnimationFrame(render);
    const w=view.clientWidth,h=view.clientHeight;
    if (w!==width || h!==height) {
      width=w; height=h; renderer.setSize(w,h,false);
    }
    const ratio=w/Math.max(h,1),span=Math.max(25,27/ratio);
    const dt=lastFrame===now?0:Math.min(.1,(now-lastFrame)/1000);
    const visiblePlayers=motion.sample('players',state.players.filter(p=>!p.hidden),now);
    const self=visiblePlayers.find(p=>p.id===id);
    if(world){
      camera.aspect=ratio; camera.updateProjectionMatrix();
      const follow=self||visiblePlayers[0]||{x:40,z:40,yaw:0};
      world.follow(follow,visiblePlayers,lastFrame===now?5:dt,w,h);
      world.effects(dt);
      if(self) engine.vF=(self.vx||0)*Math.sin(self.h)+(self.vz||0)*Math.cos(self.h);
      engineUpdate(dt,Boolean(self?.hp),engine,baseTank);
    } else {
    camera.left=-span*ratio;camera.right=span*ratio;camera.top=span;camera.bottom=-span;camera.updateProjectionMatrix();
    shadow.visible=Boolean(self?.hp && state.mode!=='siege');
    if (shadow.visible) {shadow.position.set(self.x,.02,self.z);shadow.rotation.y=self.yaw-Math.PI;}
    }
    lastFrame=now;
    const seen=new Set();
    sync(visiblePlayers,'p',p=>{
      const color=colors[state.mode==='teams'?p.team:p.slot];
      const tank=world?world.makeModel(color):makeModel(color,quality);
      const ring=new graphics.Mesh(new graphics.RingGeometry(1.8,1.94,32),new graphics.MeshBasicMaterial({color:p.id===id?0xfbf5bc:color}));
      ring.rotation.x=-Math.PI/2; ring.position.y=.06;
      tank.root.add(ring);
      scene.add(tank.root); return {mesh:tank.root,tank,ring,wheel:0};
    },(obj,p)=>{
      const {mesh,tank}=obj;
      mesh.position.set(p.x,world?.groundH(p.x,p.z)||0,p.z); mesh.rotation.y=p.h;
      if(world){
        obj.wheel+=((p.vx||0)*Math.sin(p.h)+(p.vz||0)*Math.cos(p.h))*dt/.56;
        for(const spin of tank.spins) spin.rotation.x=obj.wheel;
        for(let i=0;i<2;i++) tank.wheels[i].rotation.y=p.steer||0;
      }
      tank.turret.rotation.y=p.yaw-p.h; tank.gun.rotation.x=-(p.pitch||0); mesh.visible=p.hp>0 || state.mode==='siege'; mesh.rotation.z=p.hp?0:.35;
    },seen);
    sync(state.walls.filter(v=>v.hp),'w',()=>({mesh:mesh(new THREE.BoxGeometry(3.2,2.6,3.2),0x906444)}),
      (o,v)=>o.mesh.position.set(v.x,1.3,v.z),seen);
    sync(motion.sample('enemies',state.enemies.filter(v=>v.hp),now),'e',robot,
      (o,v)=>{o.mesh.position.set(v.x,0,v.z); o.mesh.rotation.y=v.h;},seen);
    sync(motion.sample('shots',state.shots,now),'s',()=>({mesh:mesh(new graphics.SphereGeometry(.32,6,4),0xffd64f)}),
      (o,v)=>o.mesh.position.set(v.x,v.y??1,v.z),seen);
    for (const [k,o] of assets) if (!seen.has(k)) { remove(o); assets.delete(k); }
    if (now-sent>48 && socket?.readyState===WebSocket.OPEN && self) {
      sent=now; sendInput(self);
    }
    renderer.render(scene,camera);
  }
  for (const type of ['keydown','keyup']) window.addEventListener(type,e=>{
    if (panel.hidden) return;
    if (e.key==='Escape') { e.stopImmediatePropagation(); if(type==='keydown') panel.querySelector('.arenaExit').click(); return; }
    if (!socket || e.target.tagName==='INPUT') return;
    if (!['KeyW','KeyA','KeyS','KeyD','KeyF','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (type==='keydown') keys.add(e.code); else keys.delete(e.code);
  },true);
  window.addEventListener('blur',resetInput);
  function target(e) {
    const me=state?.players.find(p=>p.id===id); if (!me || !camera) return;
    const b=view.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-b.left)/b.width-1,y:1-2*(e.clientY-b.top)/b.height},camera);
    if (ray.ray.intersectPlane(plane,vector)) { aim=Math.atan2(vector.x-me.x,vector.z-me.z); aimRange=Math.hypot(vector.x-me.x,vector.z-me.z); }
  }
  view.onpointermove=target;
  view.onpointerdown=e=>{
    if(e.button!==0) return;
    target(e); firePointer=e.pointerId; view.setPointerCapture(e.pointerId);
  };
  view.onpointerup=view.onpointercancel=view.onlostpointercapture=e=>{
    if(e.pointerId===firePointer) firePointer=null;
  };
  for (const b of shop.querySelectorAll('button')) b.onclick=()=>{
    if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({t:'buy',item:b.dataset.item,match:state.match,seq:++seq}));
  };
}
