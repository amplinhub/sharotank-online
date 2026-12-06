import * as THREE from 'three';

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

export function setupArena(makeModel,disposeModel) {
  const panel=document.getElementById('netArena');
  const hud=panel.querySelector('output'), status=panel.querySelector('h2'), modes=panel.querySelector('fieldset');
  const controls=panel.querySelector('.arenaControls'),shop=panel.querySelector('.arenaShop');
  let worldFrame,world,lastFrame=0,stateHasAim=false,pendingVoxels=[];
  let renderer,scene,camera,ground,shadow,socket,state,id,frame,aim=0,aimRange=24,seq=0;
  const assets=new Map(),keys=new Set(),pressed=new Map();
  const view=panel.querySelector('.arenaView'), play=panel.querySelector('.arenaPlay');
  play.onclick=()=>{ if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({t:'play'})); };
  const vector=new THREE.Vector3(), ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  function clear() {
    cancelAnimationFrame(frame);
    if (socket) { socket.onopen=socket.onclose=socket.onmessage=null; socket.close(); socket=null; }
    for (const obj of assets.values()) remove(obj);
    assets.clear(); keys.clear(); pressed.clear(); state=null; id=null;
    if (renderer) {
      if (!world) { shadow.geometry.dispose(); shadow.material.dispose(); ground.material.map?.dispose(); ground.geometry.dispose(); ground.material.dispose(); }
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); renderer=null;
    }
    worldFrame?.remove(); worldFrame=world=null; pendingVoxels=[]; stateHasAim=false;
    view.hidden=play.hidden=true; hud.textContent=''; controls.hidden=shop.hidden=true;
  }
  function remove(obj) {
    scene.remove(obj.mesh);
    if (obj.tank) { obj.ring.material.dispose(); disposeModel(obj.tank); }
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
    const m=new THREE.Mesh(shape,new THREE.MeshLambertMaterial({color}));
    scene.add(m); return m;
  }
  function connect(mode) {
    clear(); modes.hidden=true; status.textContent='Подключение…';
    if (!/^https?:$/.test(location.protocol)) { modes.hidden=false; status.textContent='Открой игру через сервер матчей.'; return; }
    const endpoint=new URL('/matches',matchOrigin);
    endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
    socket=new WebSocket(endpoint);
    socket.onopen=()=>socket.send(JSON.stringify({t:'join',version:1,mode,name:panel.querySelector('input').value}));
    socket.onerror=()=>{};
    socket.onclose=()=>{clear(); modes.hidden=false; status.textContent='Связь прервана. Выбери комнату для повторного входа.';};
    socket.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if (msg.t==='joined') { id=msg.id; return; }
      const restore=state && state.match!==msg.match;
      state=msg;
      if(world && (restore||msg.removed?.length)) world.updateVoxels(msg.removed||[],restore);
      else if(!world && msg.mode==='ffa'){
        if(restore) pendingVoxels=[];
        pendingVoxels.push(...(msg.removed||[]));
      }
      const me=state.players.find(p=>p.id===id);
      if(me && !stateHasAim){aim=me.yaw;stateHasAim=true;}
      play.hidden=Boolean(me)||state.players.length>=4;
      shop.hidden=!me || mode!=='siege'; controls.hidden=!me;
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
          world=worldFrame.contentWindow.openMatchWorld();
          ({scene,camera,renderer}=world);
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
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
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
    render();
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
  function held(k) {return keys.has(k)||[...pressed.values()].includes(k);}
  let sent=0;
  function render(now=performance.now()) {
    frame=requestAnimationFrame(render);
    const w=view.clientWidth,h=view.clientHeight;
    if (w!==renderer.domElement.clientWidth || h!==renderer.domElement.clientHeight || renderer.domElement.width!==Math.floor(w*renderer.getPixelRatio())) {
      renderer.setSize(w,h);
    }
    const ratio=w/Math.max(h,1),span=Math.max(25,27/ratio);
    const self=state.players.find(p=>p.id===id);
    if(world){
      camera.aspect=ratio; camera.updateProjectionMatrix();
      const follow=self||state.players.find(p=>!p.hidden)||{x:40,z:40,yaw:0};
      world.follow(follow,lastFrame===now?5:Math.min(.1,(now-lastFrame)/1000)); lastFrame=now;
    } else {
    camera.left=-span*ratio;camera.right=span*ratio;camera.top=span;camera.bottom=-span;camera.updateProjectionMatrix();
    shadow.visible=Boolean(self?.hp && state.mode!=='siege');
    if (shadow.visible) {shadow.position.set(self.x,.02,self.z);shadow.rotation.y=self.yaw-Math.PI;}
    }
    const seen=new Set();
    sync(state.players.filter(p=>!p.hidden),'p',p=>{
      const color=colors[state.mode==='teams'?p.team:p.slot];
      const tank=makeModel(color);
      const ring=new THREE.Mesh(new THREE.RingGeometry(1.8,1.94,32),new THREE.MeshBasicMaterial({color:p.id===id?0xfbf5bc:color}));
      ring.rotation.x=-Math.PI/2; ring.position.y=.06;
      tank.root.add(ring);
      scene.add(tank.root); return {mesh:tank.root,tank,ring};
    },({mesh,tank},p)=>{
      mesh.position.set(p.x,0,p.z); mesh.rotation.y=p.h;
      tank.turret.rotation.y=p.yaw-p.h; tank.gun.rotation.x=-(p.pitch||0); mesh.visible=p.hp>0 || state.mode==='siege'; mesh.rotation.z=p.hp?0:.35;
    },seen);
    sync(state.walls.filter(v=>v.hp),'w',()=>({mesh:mesh(new THREE.BoxGeometry(3.2,2.6,3.2),0x906444)}),
      (o,v)=>o.mesh.position.set(v.x,1.3,v.z),seen);
    sync(state.enemies.filter(v=>v.hp),'e',robot,
      (o,v)=>{o.mesh.position.set(v.x,0,v.z); o.mesh.rotation.y=v.h;},seen);
    sync(state.shots,'s',()=>({mesh:mesh(new THREE.SphereGeometry(.32,6,4),0xffd64f)}),
      (o,v)=>o.mesh.position.set(v.x,v.y??1,v.z),seen);
    for (const [k,o] of assets) if (!seen.has(k)) { remove(o); assets.delete(k); }
    if (now-sent>48 && socket?.readyState===WebSocket.OPEN && state.players.some(p=>p.id===id)) {
      sent=now;
      socket.send(JSON.stringify({t:'input',match:state.match,move:Number(held('KeyW'))-Number(held('KeyS')),
        turn:Number(held('KeyA'))-Number(held('KeyD')),yaw:aim,range:aimRange,fire:held('Space')}));
    }
    renderer.render(scene,camera);
  }
  for (const type of ['keydown','keyup']) window.addEventListener(type,e=>{
    if (panel.hidden) return;
    if (e.key==='Escape') { e.stopImmediatePropagation(); if(type==='keydown') panel.querySelector('.arenaExit').click(); return; }
    if (!socket || e.target.tagName==='INPUT') return;
    if (!['KeyW','KeyA','KeyS','KeyD','Space'].includes(e.code)) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (type==='keydown') keys.add(e.code); else keys.delete(e.code);
  },true);
  window.addEventListener('blur',()=>{keys.clear();pressed.clear();});
  function target(e) {
    const me=state?.players.find(p=>p.id===id); if (!me || !camera) return;
    const b=view.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-b.left)/b.width-1,y:1-2*(e.clientY-b.top)/b.height},camera);
    if (ray.ray.intersectPlane(plane,vector)) { aim=Math.atan2(vector.x-me.x,vector.z-me.z); aimRange=Math.hypot(vector.x-me.x,vector.z-me.z); }
  }
  view.onpointermove=target;
  view.onpointerdown=e=>{target(e); pressed.set(e.pointerId,'Space');view.setPointerCapture(e.pointerId);};
  for (const b of controls.querySelectorAll('[data-key]')) b.onpointerdown=e=>{
    pressed.set(e.pointerId,b.dataset.key); b.setPointerCapture(e.pointerId);
  };
  panel.onpointerup=panel.onpointercancel=e=>pressed.delete(e.pointerId);
  for (const b of shop.querySelectorAll('button')) b.onclick=()=>{
    if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({t:'buy',item:b.dataset.item,match:state.match,seq:++seq}));
  };
}
