import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {BattleMap} from '../../server/battle-map.mjs';
import {BATTLE_PROTOCOL} from '../../src/lib/battle-rules.js';
import WebSocket from 'ws';
import { chromium } from 'playwright';
import { ROOT } from '../harness.mjs';
import { startSheets } from '../net/sheets-mock.mjs';

export const tests=[{name:'постоянные комнаты через меню, два клиента и зритель',browser:false,timeout:180,async run(){
  const records=await mkdtemp(path.join(tmpdir(),'sharotank-match-'));
  const sheets=await startSheets();
  async function profileCall(params){
    return (await fetch(sheets.url+'?'+new URLSearchParams(params))).json();
  }
  for(const [nick,av] of [['Первый',2],['Второй',5]])assert.equal((await profileCall({a:'reg',nick,pin:'1234',av})).ok,true);
  const proc=spawn(process.execPath,['tests/net/arena-hud.mjs'],{cwd:ROOT,windowsHide:true,
    env:{...process.env,MATCH_HOST:'127.0.0.1',MATCH_PORT:'0',MATCH_RESULTS_DIR:records,MATCH_PAGES_ORIGIN:'https://amplinhub.github.io',MATCH_PROFILE_URL:sheets.url}});
  const sockets=[];
  let browser;
  try {
    const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Match server exited');})]);
    const {port}=JSON.parse(String(line).slice(String(line).indexOf('{')));
    const origin='http://127.0.0.1:'+port;
    const pagesOrigin='https://amplinhub.github.io';
    const rooms=await fetch(origin+'/api/rooms',{headers:{Origin:pagesOrigin}});
    assert.equal(rooms.headers.get('access-control-allow-origin'),pagesOrigin);
    assert.deepEqual(await rooms.json(),['ffa','duel'].map(mode=>({mode,players:0,protocol:BATTLE_PROTOCOL})));
    const foreign=await fetch(origin+'/api/rooms',{headers:{Origin:'https://example.org'}});
    assert.equal(foreign.headers.get('access-control-allow-origin'),null);
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const p=await browser.newPage({viewport:{width:450,height:900},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errors=[];
    let lastSnapshot,lastInput,respawnRequest;
    await p.addInitScript(()=>{
      if(!location.hash){
        localStorage.setItem('sharotank_gfx_v1',JSON.stringify({mode:'auto',q:'high',locked:true}));
        localStorage.setItem('sharotank_drv_v2',JSON.stringify({nick:'Первый',pin:'1234',av:2}));
        const descriptor=Object.getOwnPropertyDescriptor(WebSocket.prototype,'onmessage');
        let death;
        Object.defineProperty(WebSocket.prototype,'onmessage',{...descriptor,set(handler){
          descriptor.set.call(this,handler&&function(event){
            if(!window.testFinal&&!window.testDefeat&&!window.testOpponent&&!window.testKillFeed)return handler.call(this,event);
            const msg=JSON.parse(event.data);
            const self=msg.players?.find(p=>p.name==='Первый');
            if(!self||!msg.pilot)return handler.call(this,event);
            if(window.testFinal){
              msg.phase=window.testFinal;msg.left=window.testFinal==='result'?9800:29900;
              msg.pilot.warning=true;
              if(msg.phase==='result')msg.result={leaders:[self.name],rows:msg.players.map(row=>({...row,accuracy:75}))};
            }
            if(window.testKillFeed){
              msg.killFeed=[{id:990,time:msg.time,victim:'Третий',killer:self.name,killerId:self.id,weapon:1},{id:991,time:msg.time,victim:'Четвёртый'}];
            }
            if(window.testOpponent){
              if(window.testModule){
                self.upgrade=window.testModule;self.upgradeAt=msg.time;
                self.mega=true;self.repairAt=msg.time;self.boost=true;
                self.spawnAt=msg.time-220;self.shield=2;
              }
              self.hitAt=window.testHit;
              const other=msg.players.findIndex(p=>p.name==='Второй');
              if(other!==-1)msg.players[other]={...self,id:msg.players[other].id,name:'Второй',x:self.x+5,cover:window.testOpponent==='edge'?3:undefined,hidden:window.testOpponent==='hidden'};
            }
            if(window.testDefeat){
              death??=msg.time;
              msg.wrecks=[{...self,id:'test-wreck',pilot:self.id,death}];
              self.hp=0;msg.pilot.death=death;
            }
            handler.call(this,new MessageEvent('message',{data:JSON.stringify(msg)}));
          });
        }});
        return;
      }
      if(!location.hash.startsWith('#match-')) return;
      let open;
      Object.defineProperty(window,'openMatchWorld',{get:()=>open,set(factory){
        open=(quality,duel)=>{
          const world=factory(quality,duel);
          window.testMatchWorld=world;
          const impact=world.impactFx,smoke=world.wreckSmoke;
          window.testWreck={bursts:0,smoke:0};
          world.impactFx=(event,anchor)=>{
            if(event.kind==='wreck')window.testWreck.bursts++;
            return impact(event,anchor);
          };
          world.wreckSmoke=(...position)=>{window.testWreck.smoke++;return smoke(...position);};
          const makeModel=world.makeModel;
          world.makeModel=(color,upgrade)=>{
            const model=makeModel(color,upgrade);
            model.testUpgrade=upgrade;(window.testModels??=[]).push(model);
            model.turret.traverse(mesh=>{
              if(mesh.isMesh) mesh.onAfterRender=()=>{window.testTurretDrawn=true;};
            });
            return model;
          };
          return world;
        };
      }});
    });
    p.on('websocket',ws=>{
      ws.on('framereceived',({payload})=>{
        const msg=JSON.parse(payload); if(msg.players) lastSnapshot=msg;
      });
      ws.on('framesent',({payload})=>{
        const msg=JSON.parse(payload); if(msg.t==='input') lastInput=msg;
        if(msg.t==='respawn') respawnRequest=msg;
      });
    });
    p.on('console',m=>{if(m.type()==='error'&&/Shader Error|VALIDATE_STATUS|GL_INVALID_OPERATION/.test(m.text()))errors.push(m.text());});
    p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(origin+'/?sheets='+encodeURIComponent(sheets.url)); await p.tap('#bMatches');
    assert.equal(await p.locator('#netArena input').inputValue(),'Первый');
    assert.equal(await p.locator('.arenaQuality').count(),0);
    await p.tap('#closeMatches');await p.waitForSelector('#bMatches');
    assert.equal(await p.locator('#bOnline').isVisible(),false);
    await p.tap('#bMatches');
    async function join(name) {
      const ws=new WebSocket(origin.replace('http:','ws:')+'/matches',{origin:pagesOrigin}); sockets.push(ws);
      await once(ws,'open');const ack=once(ws,'message');
      ws.send(JSON.stringify({t:'join',version:BATTLE_PROTOCOL,mode:'ffa',name}));
      const [msg]=await ack;return {ws,id:JSON.parse(msg).id};
    }
    const roomCount=p.locator('[data-mode="ffa"] small');
    const observeCount=count=>p.waitForFunction(value=>
      document.querySelector('[data-mode="ffa"] small').textContent===value,
    `${count}/8`,{timeout:8000});
    assert.equal(await roomCount.textContent(),'0/8');
    const visitor=await join('Посетитель');
    await observeCount(1);
    const closed=once(visitor.ws,'close');
    visitor.ws.close();
    await closed;
    await observeCount(0);
    await p.tap('[data-mode="ffa"]'); await p.waitForSelector('.arenaView .arenaScene');
    assert.equal((await p.locator('.arenaView').boundingBox()).y,0);
    const west=p.frames().find(f=>f.url().endsWith('#match-cem'));
    await west.waitForFunction(()=>window.testTurretDrawn);
    const metrics=await west.evaluate(()=>{
      const {renderer,collisionGrid,pastTracks}=window.testMatchWorld;
      pastTracks([105,200,10,0,0,500]);
      const {step,cells}=collisionGrid();
      let checksum=0;
      for(const cell of cells) checksum=(Math.imul(checksum,31)+cell)|0;
      return {quality:window.__dbg.Q,step,checksum,pixelRatio:renderer.getPixelRatio(),shadows:renderer.shadowMap.enabled};
    });
    await west.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const checksum=new BattleMap('cem').cells.reduce((sum,cell)=>(Math.imul(sum,31)+cell)|0,0);
    assert.deepEqual(metrics,{quality:'high',step:.25,checksum,pixelRatio:2,shadows:true});
    const flashes=await west.evaluate(()=>{
      const w=window.testMatchWorld,tank=window.testModels[0];
      const fire=w.scene.children.find(o=>o.isPoints&&o.geometry.attributes.palpha&&o.material.blending===2);
      const sparks=window.__dbg.detail.particleFx.sparks;
      return [0,1,2].map(weapon=>{
        w.muzzle({weapon,dx:0,dy:0,dz:1},tank,false);
        w.effects(.05,[],()=>true);
        const lit=fire.geometry.attributes.palpha.array.subarray(0,fire.geometry.drawRange.count).some(a=>a>0);
        const points=sparks.isPoints&&sparks.visible&&sparks.geometry.drawRange.count;
        w.effects(2,[],()=>true);
        return lit&&points>0&&!sparks.visible;
      });
    });
    assert.deepEqual(flashes,[true,true,true]);
    const debrisCount=await west.evaluate(()=>{
      const world=window.testMatchWorld, index=world.collisionGrid().cells.findIndex(material=>material>0);
      const pool=world.scene.children.find(object=>object.isInstancedMesh&&object.instanceMatrix.count===2200);
      world.updateVoxels([index],true);
      world.effects(1/60,[]);
      const count=pool.count;
      world.resetMap();
      world.effects(1/60,[]);
      return count;
    });
    assert.ok(debrisCount>0);
    for(const selector of ['#moveStick','#bFire']) await p.waitForSelector(selector);
    await p.waitForFunction(()=>document.querySelector('#netArena h2').textContent.includes('Разминка'));
    await p.waitForSelector('.arenaTankReadout[aria-label*="Броня"][aria-label*="Пушка"]');
    await p.waitForSelector('.arenaSight:not([hidden])');
    await p.waitForFunction(()=>/мс/.test(document.querySelector('.arenaPing').textContent));
    await p.tap('#bSwap');
    await p.waitForSelector('.arenaTankReadout[aria-label*="Ракеты"]');
    assert.equal(await p.locator('.arenaWeapon').count(),0);assert.equal(lastSnapshot.pilot.weapon,2);
    assert.equal(lastSnapshot.players.filter(row=>row.bot).length,2);
    const second=await join('Второй');
    await p.waitForFunction(()=>document.querySelector('#netArena h2').textContent.includes('4:'));
    assert.ok(!lastSnapshot.players.some(row=>row.bot));
    const ticket=randomBytes(32).toString('hex');
    assert.equal((await profileCall({a:'matchTicket',connection:second.id,ticket,nick:'Второй',pin:'1234'})).ok,true);
    assert.equal((await profileCall({a:'matchProfile',connection:randomBytes(18).toString('hex'),ticket})).ok,false);
    second.ws.send(JSON.stringify({t:'profile',ticket}));
    const from={nick:'Второй',pin:'1234'};
    assert.ok((await profileCall({...from,a:'friend',who:'Первый',on:'1'})).ok);
    assert.ok((await profileCall({...from,a:'send',to:'Первый',kind:'msg',text:'Привет из боя'})).ok);
    await p.waitForFunction(()=>document.querySelector('#bDrv .mailBadge')?.textContent==='1');
    await p.locator('#drvNotes .dnB').filter({hasText:'Привет из боя'}).waitFor();
    assert.equal(await p.locator('.arenaProfile .mailBadge').textContent(),'1');
    await p.locator('#drvNotes .dnote').first().waitFor({state:'hidden'});
    await p.evaluate(()=>{window.testKillFeed=true;});
    await p.locator('.arenaKillFeed li').filter({hasText:'Четвёртый'}).waitFor();
    assert.equal(await p.locator('.arenaKillFeed li').filter({hasText:'Третий'}).locator('svg').count(),1);
    assert.equal(await p.locator('.arenaKillFeed li.myKill').count(),1);
    await p.evaluate(()=>{window.testKillFeed=false;});
    await p.tap('.arenaMenuToggle');
    await p.tap('.arenaPlayers');
    const rival=p.locator('.arenaRoster tr').filter({hasText:'Второй'});
    await rival.getByRole('button',{name:'В друзья'}).waitFor();
    assert.equal(await rival.locator('td').last().textContent(),'0/0');
    await rival.getByRole('button',{name:'Второй',exact:true}).tap();
    await p.locator('#netArena .dmenu').getByRole('button',{name:'Чат'}).tap();
    await p.locator('#drvTxt').waitFor();
    await p.waitForFunction(()=>!document.querySelector('#bDrv .mailBadge'));
    await p.locator('#drvChat').filter({hasText:'Привет из боя'}).waitFor();
    const sameMatch=lastInput.match;
    await p.keyboard.down('KeyW');
    await p.waitForTimeout(200);
    await p.keyboard.up('KeyW');
    assert.deepEqual([lastInput.match,lastInput.move,lastInput.fire],[sameMatch,0,false]);
    assert.ok((await profileCall({a:'card',nick:'Первый',pin:'1234',who:'Второй'})).friend);
    await p.tap('#drvClose');
    await p.locator('#drivers').waitFor({state:'hidden'});
    await p.locator('.arenaKillFeed li').first().waitFor({state:'hidden'});
    await p.evaluate(()=>{window.testOpponent='visible';});
    await p.locator('.arenaTankName:not([hidden])').filter({hasText:'Второй'}).waitFor();
    await p.evaluate(()=>{window.testOpponent='edge';});
    await p.locator('.arenaTankName:not([hidden])').filter({hasText:'Второй'}).waitFor({state:'hidden'});
    assert.ok(await west.evaluate(()=>window.testModels.filter(m=>m.root.parent).length>=2));
    await p.evaluate(()=>{window.testOpponent='visible';window.testHit=123;});
    await west.waitForFunction(()=>{
      const colors=window.testModels.filter(m=>m.root.parent).map(m=>Object.values(m.mats)[0].emissive);
      return colors.some(c=>c.r>0&&!c.g&&!c.b)&&colors.some(c=>c.r>0&&c.g===c.r&&c.b===c.r);
    });
    await west.waitForFunction(()=>window.testModels.every(m=>!m.root.parent||!Object.values(m.mats)[0].emissive.r));
    const tag=await p.locator('.arenaTankName:not([hidden])').filter({hasText:'Второй'}).elementHandle();
    // Force clear terrain for the synthetic opponent regardless of spawn.
    await west.evaluate(()=>{
      const w=window.testMatchWorld;
      w.savedDepth=w.viewDepth;w.viewDepth=(_p,_a,r)=>r;
    });
    const label=await tag.boundingBox();
    await p.touchscreen.tap(label.x+label.width/2,label.y+label.height+42);
    await p.waitForSelector('.arenaAimTarget.captured',{timeout:4000});
    await p.evaluate(()=>{window.testOpponent='hidden';});
    await p.locator('.arenaTankName:not([hidden])').filter({hasText:'Второй'}).waitFor({state:'hidden'});
    await p.evaluate(()=>{window.testOpponent='visible';});
    await p.locator('.arenaTankName:not([hidden])').filter({hasText:'Второй'}).waitFor();
    await p.waitForSelector('.arenaAimTarget.captured',{state:'detached',timeout:4000});
    await west.evaluate(()=>{const w=window.testMatchWorld;w.viewDepth=w.savedDepth;});
    // Release the remembered world point before testing relative swipe controls.
    await p.touchscreen.tap(112,210);
    assert.ok(await tag.evaluate(el=>el.isConnected&&!el.hidden));
    for(const upgrade of ['engine','load','stab']){
      await p.evaluate(u=>{window.testModule=u;},upgrade);
      await west.waitForFunction(u=>window.testModels.filter(m=>{
        if(!m.root.parent||m.testUpgrade!==u)return false;
        let outline=false;
        m.root.traverse(o=>{if(o.userData.module&&o.children.some(c=>c.material.transparent))outline=true;});
        return outline&&m.cn.children.some(c=>c.material?.uniforms?.phase);
      }).length>=2,upgrade);
    }
    await p.evaluate(()=>{window.testModule=null;window.testOpponent=null;});
    const player=()=>lastSnapshot.players.find(v=>v.name==='Первый');
    const original=player();
    const touch=await p.context().newCDPSession(p);
    const moveStick=await p.locator('#moveStick').boundingBox();
    const point={x:moveStick.x+moveStick.width*7/8,y:moveStick.y+moveStick.height/2};
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    const touchDeadline=Date.now()+4000;
    while((lastInput?.joy?.x||0)<.5&&Date.now()<touchDeadline) await p.waitForTimeout(50);
    assert.ok(lastInput?.joy?.x>.5);
    assert.equal(lastInput.move,0);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    const bounds=await p.locator('.arenaView').boundingBox();
    const awaitInput=async predicate=>{
      const deadline=Date.now()+4000;
      while(!predicate(lastInput)&&Date.now()<deadline) await p.waitForTimeout(50);
      assert.ok(predicate(lastInput),'Ожидаемая команда управления не получена');
    };
    const screenPoint=(u,v)=>({x:bounds.x+bounds.width*u,y:bounds.y+bounds.height*v});
    const aimOf=({yaw,range,height,fire})=>({yaw,range,height,fire});
    const unchangedAfter=async (type,touchPoints)=>{
      const previous=lastInput;
      await touch.send('Input.dispatchTouchEvent',{type,touchPoints});
      await awaitInput(input=>input!==previous);
      assert.deepEqual(aimOf(lastInput),aimOf(previous));
    };
    const start=screenPoint(.5,.42);
    await unchangedAfter('touchStart',[start]);
    const target=p.locator('.arenaAimTarget');
    const center=async ()=>target.evaluate(node=>{
      const matrix=new DOMMatrix(node.style.transform);
      return {x:matrix.e,y:matrix.f};
    });
    const waitForTarget=async (x,y)=>p.waitForFunction(({x,y})=>{
      const matrix=new DOMMatrix(document.querySelector('.arenaAimTarget').style.transform);
      return Math.abs(matrix.e-x)<1.5&&Math.abs(matrix.f-y)<1.5;
    },{x,y},{timeout:4000}).catch(async e=>{console.log({expected:[x,y],got:await center()});throw e;});
    await target.waitFor(); await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const initial=await center();
    const dx=initial.x<bounds.x+bounds.width/2?46:-46;
    const dy=initial.y<bounds.y+bounds.height/2?40:-40;
    const right={x:start.x+dx,y:start.y},up={x:right.x,y:right.y+dy};
    const initialYaw=lastInput.yaw;
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[right]});
    await awaitInput(input=>Math.abs(input.yaw-initialYaw)>.05);
    await p.waitForFunction(()=>!document.querySelector('.arenaAimTarget').classList.contains('captured'));
    const actual=p.locator('.arenaPilotHud #imp');
    await actual.waitFor();
    assert.equal(await actual.locator('b').count(),1);
    await waitForTarget(initial.x+2*dx,initial.y);
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[up]});
    await waitForTarget(initial.x+2*dx,initial.y+2*dy);
    const dragged=await center();
    assert.equal(lastInput.fire,false);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[screenPoint(.79,.25)]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    const previous=lastInput;
    await awaitInput(input=>input!==previous);
    assert.deepEqual(await center(),dragged);
    const fire=await p.locator('#bFire').boundingBox();
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:fire.x+fire.width/2,y:fire.y+fire.height/2}]});
    const fireDeadline=Date.now()+4000;
    while(!lastInput?.fire&&Date.now()<fireDeadline) await p.waitForTimeout(50);
    assert.equal(lastInput?.fire,true);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await p.keyboard.down('KeyW');
    const limit=Date.now()+6000;
    while(Math.hypot(player().x-original.x,player().z-original.z)<.3 && Date.now()<limit) await p.waitForTimeout(70);
    await p.keyboard.up('KeyW');assert.ok(Math.hypot(player().x-original.x,player().z-original.z)>=.3);
    await join('Третий');await join('Четвёртый');
    for(let i=5;i<=8;i++)await join('Пилот '+i);
    const viewer=await join('Зритель');
    const [state]=await once(viewer.ws,'message');
    const snap=JSON.parse(state);
    assert.equal(snap.players.length,8);assert.ok(!snap.players.some(v=>v.id===viewer.id));
    await p.tap('.arenaMenuToggle');await p.tap('.arenaExit');
    let current;
    do {current=JSON.parse((await once(second.ws,'message'))[0]);} while(current.players.length===8);
    assert.equal(current.match,snap.match);assert.equal(current.phase,'playing');
    viewer.ws.send(JSON.stringify({t:'play'}));
    do {current=JSON.parse((await once(viewer.ws,'message'))[0]);} while(!current.players.some(v=>v.id===viewer.id));
    assert.equal(current.players.length,8);
    await p.click('#bMatches');
    assert.equal(await p.locator('[data-mode="siege"]').count(),0);
    await p.click('[data-mode="duel"]');
    await p.waitForSelector('.arenaView .arenaScene');
    await p.waitForFunction(()=>document.querySelector('#netArena h2').textContent.includes('Свалка'));
    await p.waitForSelector('.arenaTankReadout[aria-label*="Рельсотрон"]');
    assert.equal(await p.locator('#bSwap').isVisible(),false);
    const duelFrame=p.frames().find(f=>f.url().endsWith('#match-junk'));
    await duelFrame.waitForFunction(()=>window.testModels?.length);
    assert.ok(await duelFrame.evaluate(()=>{
      const world=window.testMatchWorld;
      const segment=x=>world.beam({id:'test',x,y:2,z:5,dx:8,dy:0,dz:0});
      const a=segment(10),b=segment(18);
      const pair=a===b&&a.lines.length===2&&a.lines.every(l=>l.a[0]===10&&l.b[0]===26);
      const model=window.testModels[0];
      world.muzzle({weapon:1,dx:1,dy:0,dz:0},model,true);
      return pair&&segment(35)!==a&&model.coilT===0&&model.coilM.length>0;
    }));
    await p.evaluate(()=>{window.testDefeat=true;});
    await p.waitForSelector('.arenaDefeat .bru');
    const defeatWorld=p.frames().find(f=>f.url().endsWith('#match-junk'));
    await defeatWorld.waitForFunction(()=>window.testWreck.bursts===1&&window.testWreck.smoke>=2);
    assert.equal(await p.locator('.arenaDefeat .bru').textContent(),'Танк подбит');
    assert.equal(await p.locator('.arenaRespawnWait progress').isVisible(),true);
    assert.equal(await p.locator('.arenaRespawn').isVisible(),false);
    await p.waitForSelector('.arenaRespawn:not([hidden])');
    assert.equal(await defeatWorld.evaluate(()=>window.testWreck.bursts),1);
    assert.equal(await p.locator('.arenaRespawnWait').isVisible(),false);
    await p.tap('.arenaRespawn');
    await p.waitForTimeout(150);
    assert.equal(respawnRequest?.match,lastSnapshot.match);
    await p.evaluate(()=>{window.testDefeat=false;window.testFinal='playing';});
    await p.waitForSelector('.arenaInfo h2.urgent');
    await p.evaluate(()=>{window.testFinal='result';});
    await p.waitForSelector('.scoreCard:not([hidden])');
    assert.equal(await p.locator('.scoreCard tr.mine td:last-child').textContent(),'75%');
    assert.ok(await p.locator('.scoreCard').evaluate(box=>box.scrollWidth<=box.clientWidth+1));
    await p.evaluate(()=>{window.testFinal=null;});
    await p.waitForSelector('.scoreCard',{state:'hidden'});
    await p.tap('.arenaMenuToggle');await p.tap('.arenaExit');
    assert.deepEqual(errors,[]);
  } catch (error) {
    throw new Error(error.stack || error.message, {cause:error});
  } finally {
    for (const ws of sockets) ws.terminate();
    await browser?.close();proc.kill();
    await sheets.close();
  }
}}];
