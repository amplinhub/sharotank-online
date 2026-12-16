import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {ROOT} from '../harness.mjs';

export const tests=[{name:'обрыв, автоматическое восстановление и возврат после перезагрузки',browser:false,timeout:120,async run(){
  const proc=spawn(process.execPath,['server/matches.mjs'],{cwd:ROOT,env:{...process.env,MATCH_HOST:'127.0.0.1',MATCH_PORT:'0'}});
  let browser;
  try{
    const [line]=await once(proc.stdout,'data');
    const {port}=JSON.parse(String(line).slice(String(line).indexOf('{')));
    const origin='http://127.0.0.1:'+port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const p=await browser.newPage({viewport:{width:390,height:840},isMobile:true,hasTouch:true});
    const errors=[];
    p.on('pageerror',error=>errors.push(String(error)));
    await p.addInitScript(()=>{
      if(location.hash)return;
      const Native=window.WebSocket;
      window.WebSocket=class extends Native{
        send(payload){
          if(window.cut&&this===window.activeMatch){this.close();return;}
          super.send(payload);
        }
        constructor(...args){
          super(...args);
          if(!this.url.endsWith('/matches'))return;
          window.activeMatch=this;
          this.addEventListener('message',e=>{
            const m=JSON.parse(e.data);
            if(m.t==='joined')(window.seats??=[]).push(m.id);
            // A disconnected tank is still vulnerable to the warmup bots.
            // A destroyed pilot has no motion acknowledgement until respawn.
            if(m.pilot?.motion||(
              Number.isFinite(m.pilot?.death)&&m.phase==='waiting'&&
              m.players.some(p=>p.id===window.seats?.at(-1)&&p.hp===0)
            ))window.lastPose=m;
          });
        }
      };
    });
    await p.goto(origin);
    await p.tap('#bMatches');await p.tap('[data-mode=ffa]');
    await p.waitForFunction(()=>window.lastPose);
    const [id,match]=await p.evaluate(()=>[window.seats[0],window.lastPose.match]);
    await p.context().setOffline(true);
    await p.evaluate(()=>{window.cut=true;window.lastPose=null;window.activeMatch.close();});
    await p.waitForSelector('#arenaLink:not([hidden])');
    await p.waitForTimeout(3000);
    assert.equal(await p.evaluate(()=>window.seats.length),1);
    await p.evaluate(()=>{window.cut=false;});
    await p.context().setOffline(false);
    await p.waitForFunction(()=>window.seats?.length===2&&window.lastPose);
    assert.deepEqual(await p.evaluate(()=>[window.seats[1],window.lastPose.match]),[id,match]);
    await p.reload();
    await p.waitForSelector('#arenaBack');
    assert.equal(await p.evaluate(()=>window.seats),undefined);
    await p.tap('#arenaBack');
    await p.waitForFunction(()=>window.lastPose);
    assert.deepEqual(await p.evaluate(()=>[window.seats[0],window.lastPose.match]),[id,match]);
    await p.tap('.arenaMenuToggle');await p.tap('.arenaExit');
    await p.waitForSelector('#bMatches');
    await p.waitForTimeout(250);
    assert.equal((await (await fetch(origin+'/api/rooms')).json())[0].players,0);
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();proc.kill();}
}}];
