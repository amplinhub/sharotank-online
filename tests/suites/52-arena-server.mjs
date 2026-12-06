import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { chromium } from 'playwright';
import { ROOT } from '../harness.mjs';

export const tests=[{name:'постоянные комнаты через меню, два клиента и зритель',browser:false,timeout:120,async run(){
  const records=await mkdtemp(path.join(tmpdir(),'sharotank-match-'));
  const proc=spawn(process.execPath,['server/matches.mjs'],{cwd:ROOT,windowsHide:true,
    env:{...process.env,MATCH_HOST:'127.0.0.1',MATCH_PORT:'0',MATCH_RESULTS_DIR:records,MATCH_PAGES_ORIGIN:'https://amplinhub.github.io'}});
  const sockets=[];
  let browser;
  try {
    const [line]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Match server exited');})]);
    const {port}=JSON.parse(String(line).slice(String(line).indexOf('{')));
    const origin='http://127.0.0.1:'+port;
    const pagesOrigin='https://amplinhub.github.io';
    const rooms=await fetch(origin+'/api/rooms',{headers:{Origin:pagesOrigin}});
    assert.equal(rooms.headers.get('access-control-allow-origin'),pagesOrigin);
    assert.equal((await rooms.json()).length,3);
    const foreign=await fetch(origin+'/api/rooms',{headers:{Origin:'https://example.org'}});
    assert.equal(foreign.headers.get('access-control-allow-origin'),null);
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const p=await browser.newPage(); const errors=[];
    let lastSnapshot;
    p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload); if(msg.players) lastSnapshot=msg;
    }));
    p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(origin); await p.click('#bMatches');
    await p.locator('#netArena input').fill('Первый');
    await p.click('[data-mode="ffa"]'); await p.waitForSelector('.arenaView canvas');
    async function join(name) {
      const ws=new WebSocket(origin.replace('http:','ws:')+'/matches',{origin:pagesOrigin}); sockets.push(ws);
      await once(ws,'open');const ack=once(ws,'message');
      ws.send(JSON.stringify({t:'join',version:1,mode:'ffa',name}));
      const [msg]=await ack;return {ws,id:JSON.parse(msg).id};
    }
    const second=await join('Второй');
    await p.waitForFunction(()=>document.querySelector('#netArena h2').textContent.includes('4:'));
    const player=()=>lastSnapshot.players.find(v=>v.name==='Первый');
    const startX=player().x;
    await p.keyboard.down('KeyW');
    const limit=Date.now()+6000;
    while(Math.abs(player().x-startX)<.3 && Date.now()<limit) await p.waitForTimeout(70);
    await p.keyboard.up('KeyW');assert.ok(Math.abs(player().x-startX)>=.3);
    await join('Третий');await join('Четвёртый');
    const viewer=await join('Зритель');
    const [state]=await once(viewer.ws,'message');
    const snap=JSON.parse(state);
    assert.equal(snap.players.length,4);assert.ok(!snap.players.some(v=>v.id===viewer.id));
    await p.click('.arenaExit');
    let current;
    do {current=JSON.parse((await once(second.ws,'message'))[0]);} while(current.players.length===4);
    assert.equal(current.match,snap.match);assert.equal(current.phase,'playing');
    viewer.ws.send(JSON.stringify({t:'play'}));
    do {current=JSON.parse((await once(viewer.ws,'message'))[0]);} while(!current.players.some(v=>v.id===viewer.id));
    assert.equal(current.players.length,4);
    for(const mode of ['teams','siege']) {
      await p.click('#bMatches');await p.click('[data-mode="'+mode+'"]');await p.waitForSelector('.arenaView canvas');
      if(mode==='siege') await p.waitForFunction(()=>document.querySelector('#netArena h2').textContent.includes('Волна 1'));
      await p.click('.arenaExit');
    }
    assert.deepEqual(errors,[]);
  } finally {
    for (const ws of sockets) ws.terminate();
    await browser?.close();proc.kill();
  }
}}];
