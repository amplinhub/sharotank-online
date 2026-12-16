import {snapshotDue,prepareSnapshot} from './warmup.mjs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { BATTLE_PROTOCOL } from '../src/lib/battle-rules.js';
import { Arena, modes } from './arena.mjs';

import {Seats} from './match-sessions.mjs';
const seats=new Seats();
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const pagesOrigin=process.env.MATCH_PAGES_ORIGIN;
const profileUrl=process.env.MATCH_PROFILE_URL?new URL(process.env.MATCH_PROFILE_URL):null;
const records=process.env.MATCH_RESULTS_DIR || fileURLToPath(new URL('../test-results/matches/',import.meta.url));
await mkdir(records,{recursive:true});
async function save(result) {
  const file=path.join(records,result.match+'.json');
  await writeFile(file+'.tmp',JSON.stringify(result));
  await rename(file+'.tmp',file);
}
const rooms=new Map(modes.map(mode=>[mode,new Arena(mode,r=>save(r).catch(console.error),true)]));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.map':'application/json'};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost');
    if (url.pathname==='/api/rooms') {
      res.setHeader('Vary','Origin');
      res.setHeader('Cache-Control','no-store');
      if(pagesOrigin && req.headers.origin===pagesOrigin) res.setHeader('Access-Control-Allow-Origin',pagesOrigin);
      res.setHeader('Content-Type','application/json');
      return res.end(JSON.stringify([...rooms.values()].map(r=>({mode:r.mode,players:r.humans,protocol:BATTLE_PROTOCOL}))));
    }
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
    if (!file.startsWith(path.resolve(root)+path.sep)) { res.writeHead(403); return res.end(); }
    let data=await readFile(file);
    if (file.endsWith('index.html')) data=data.toString().replace('<head>', '<head><script>window.SHT_NET_CFG={sheets:"off"}</script>');
    res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
const sockets=new WebSocketServer({server,path:'/matches',maxPayload:1024,verifyClient:({origin,req})=>{
  if (!origin || origin===pagesOrigin) return true;
  try { return new URL(origin).host===req.headers.host; } catch { return false; }
}});
sockets.on('connection',(ws,req)=>{
  let id=randomUUID();
  let room=null;
  ws.alive=true;
  ws.on('pong',()=>{
    ws.alive=true;
    if(ws.pingAt){
      maxPong=Math.max(maxPong,performance.now()-ws.pingAt);
      ws.pingAt=0;
    }
  });
  ws.on('error',()=>ws.terminate());
  ws.on('message',data=>{
    let m;
    try { m=JSON.parse(data); } catch { return; }
    if (!m || typeof m!=='object') return;
    if(room&&ws.room!==room)return;
    if(room&&m.t==='leave'){
      ws.room=null;
      if(ws.token)seats.detach(ws,Date.now(),true);
      else room.leave(id);
      ws.close(1000);return;
    }
    if(m.t==='ping'){
      const now=Date.now();
      if(typeof m.at==='number'&&Number.isFinite(m.at)&&now-(ws.lastPing||0)>=500){
        ws.lastPing=now; ws.send(JSON.stringify({t:'pong',at:m.at}));
      }
      return;
    }
    if (!room && m.t==='join' && rooms.has(m.mode)) {
      if (m.version!==BATTLE_PROTOCOL) { ws.close(1008,'protocol-version'); return; }
      room=rooms.get(m.mode);
      if(m.resume!==undefined){
        const p=seats.resume(room,m.resume,ws,Date.now());
        if(!p){room=null;ws.close(1008,'expired');return;}
        id=p.id;ws.matchProfile=p.profile;
      }
      const name=room.players.get(id)?.name||String(m.name||'').trim().slice(0,20)||('Пилот '+id.slice(0,4));
      ws.recover=m.recover===true;
      if(!ws.token&&room.join(id,name,Date.now())&&ws.recover)seats.attach(room,id,ws);
      ws.room=room; ws.playerId=id; ws.pilotName=name;
      ws.send(JSON.stringify({t:'joined',id,token:ws.token,drive:'campaign',profiles:Boolean(profileUrl)}));
    } else if(room && m.t==='profile' && profileUrl && !ws.profileCheck && typeof m.ticket==='string' && /^[a-f0-9]{64}$/.test(m.ticket)){
      ws.profileCheck=true;
      const body=new URLSearchParams({a:'matchProfile',connection:id,ticket:m.ticket});
      fetch(profileUrl,{method:'POST',body,signal:AbortSignal.timeout(6000)}).then(r=>r.json()).then(p=>{
        if(!p.ok||typeof p.nick!=='string'||!Number.isInteger(p.av)||p.av<0||p.av>8)return;
        ws.matchProfile={nick:p.nick,av:p.av};
        const player=room.players.get(id);
        if(player)player.profile=ws.matchProfile;
      }).catch(()=>{});
    } else if (room && m.t==='play' && !room.players.has(id)) {
      if(room.join(id,ws.pilotName,Date.now(),ws.matchProfile)&&ws.recover){
        ws.send(JSON.stringify({t:'seat',token:seats.attach(room,id,ws)}));
      }
    } else if (room) room.input(id,m,Date.now());
  });
  ws.on('close',()=>{
    if(ws.token)seats.detach(ws,Date.now());
    else ws.room?.leave(id);
  });
});
// Aggregate only. Compare the native WebSocket heartbeat with client JS RTT.
let last=Date.now(),reportAt=last+30000,maxTick=0,maxGap=0,maxQueue=0,maxPong=0,maxBots=0;

setInterval(()=>{
  const now=Date.now(),dt=Math.min(.1,(now-last)/1000);
  const started=performance.now();
  if(sockets.clients.size)maxGap=Math.max(maxGap,now-last);
  last=now;
  seats.expire(now);
  for (const room of rooms.values()) {
    room.tick(now,dt);

    maxBots=Math.max(maxBots,room.botCount);
    for (const ws of sockets.clients) if (ws.room===room && ws.readyState===WebSocket.OPEN) {
      maxQueue=Math.max(maxQueue,ws.bufferedAmount);
      if(ws.bufferedAmount>=65536)continue;
      // Large maps can block the browser while shaders compile. Give only
      // the initial map load a longer pong window. Stale controls still
      // expire in Arena.tick and a real socket close still detaches at once.
      if(ws.district!==room.district){
        ws.district=room.district;ws.loadingUntil=now+20000;
      }
      if(!snapshotDue(room,ws,now))continue;
      const state=prepareSnapshot(room,ws,now);
      ws.send(JSON.stringify(state));
    }
  }
  if(sockets.clients.size)maxTick=Math.max(maxTick,performance.now()-started);
  if(now>=reportAt){
    if(maxGap)console.log('matches-perf',JSON.stringify({
      maxRoomBots:maxBots,tickMs:+maxTick.toFixed(2),intervalMs:maxGap,
      queuedBytes:maxQueue,heartbeatMs:maxPong?Math.round(maxPong):null
    }));
    reportAt=now+30000;
    maxTick=maxGap=maxQueue=maxPong=maxBots=0;
  }
},33);
setInterval(()=>{
  for (const ws of sockets.clients) {
    if (!ws.alive){
      if(Date.now()>=(ws.loadingUntil||0))ws.terminate();
    }
    else { ws.alive=false; ws.pingAt=performance.now(); ws.ping(); }
  }
},3000);
server.listen(Number(process.env.MATCH_PORT||4174),process.env.MATCH_HOST||'127.0.0.1',()=>console.log('Шаротанк: '+JSON.stringify(server.address())));
