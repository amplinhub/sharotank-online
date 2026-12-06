import assert from 'node:assert/strict';
import { MatchMotion } from '../../src/net/match-motion.js';
import { Arena } from '../../server/arena.mjs';

export const tests=[
  {name:'плавное движение между снимками, без раскрытия игроков за укрытиями',browser:false,run(){
    const motion=new MatchMotion();
    const player={id:'a',x:6,z:40,h:3.1,yaw:3.1,hp:100};
    const state=(match,p)=>({match,players:[p],enemies:[],shots:[]});
    const next={...player,x:7,h:-3.1};
    motion.push(state('round',player),100);
    motion.push(state('round',next),166);
    const [middle]=motion.sample('players',[next],233);
    assert.equal(middle.x,6.5);
    assert.ok(Math.abs(middle.h-Math.PI)<1e-9);
    assert.deepEqual(motion.sample('players',[],233),[]);
    const respawn={...player,x:74};
    motion.push(state('round',respawn),232);
    assert.equal(motion.sample('players',[respawn],290)[0].x,74);
    motion.push(state('new-round',player),250);
    assert.equal(motion.sample('players',[player],270)[0].x,6);
  }},
  {name:'стик задаёт направление и быстрый таран удаляет мягкие воксели',browser:false,run(){
    const arena=new Arena('ffa');
    arena.join('a','А',0); arena.join('b','Б',0);
    const p=arena.players.get('a'), map=arena.map;
    map.cells.fill(0);
    const input={t:'input',match:arena.match,move:0,turn:0,yaw:0,range:24,joy:{x:1,y:0,magnitude:1}};
    arena.input(p.id,input,100);
    assert.deepEqual(p.joy,{x:1,y:0,m:1});
    arena.tick(133,.033);
    assert.ok(p.vx>0);
    Object.assign(p,{x:20,z:20,h:Math.PI/2,vx:10,vz:0});
    for(let k=0;k<8;k++){
      const index=42+160*(36+k);
      map.cells[index]=7;
    }
    const fixed=42+160*(40+160*3);
    map.cells[fixed]=32;
    arena.tick(166,.033);
    assert.ok(map.removed.length>0);
    assert.ok(map.removed.every(index=>map.rammed.has(index)));
    assert.equal(map.cells[fixed],32);
    arena.tick(801,.033);
    assert.equal(p.joy,null);
  }},

  {name:'четыре активных места, зритель и выход первого участника',browser:false,run(){
    const r=new Arena('teams');
    for (const id of ['a','b','c','d']) assert.ok(r.join(id,id,1000));
    assert.deepEqual([...r.players.values()].map(p=>p.team),[0,1,0,1]);
    const match=r.match;
    assert.equal(r.join('viewer','viewer',1000),false);
    r.leave('a'); assert.equal(r.phase,'playing'); assert.equal(r.match,match);
    assert.ok(r.join('e','e',2000)); assert.equal(r.players.get('e').team,0);
  }},
  {name:'попадания, возрождение и результат ровно через пять минут',browser:false,run(){
    const results=[]; const r=new Arena('ffa',v=>results.push(v));
    r.join('a','А',0); r.join('b','Б',0);
    Object.assign(r.players.get('a'),{x:40,z:32,yaw:0});
    Object.assign(r.players.get('b'),{x:40,z:40});
    for(let t=0;t<=3000;t+=25) {
      r.input('a',{t:'input',match:r.match,move:0,turn:0,yaw:0,fire:true},t); r.tick(t,.025);
    }
    assert.equal(r.players.get('a').kills,1);assert.equal(r.players.get('b').hp,0);
    assert.equal(r.phase,'playing');r.tick(6000,.025);assert.equal(r.players.get('b').hp,100);
    assert.equal(r.snapshot(299000,'a').left,1000);
    r.tick(300000,.025);r.tick(300100,.025);
    assert.equal(results.length,1);assert.deepEqual(results[0].leaders,['А']);
    const tie=new Arena('ffa');tie.join('1','Первый',0);tie.join('2','Второй',0);
    tie.tick(300000,.025);assert.deepEqual(tie.result.leaders,['Первый','Второй']);
  }},
  {name:'осада, вход на текущей волне, покупка и сброс после выхода',browser:false,run(){
    const r=new Arena('siege'); r.join('a','А',1);r.tick(10,.03);
    assert.equal(r.wave,1); const first=r.remaining+r.enemies.length;
    r.enemies=[];r.remaining=0;r.tick(800,.03);assert.equal(r.wave,2);
    assert.ok(r.remaining+r.enemies.length>first);
    r.join('b','Б',810);assert.equal(r.wave,2);
    const a=r.players.get('a'); a.hp=20;a.credits=6;
    const purchase={t:'buy',item:'repair',match:r.match,seq:1};
    r.input('a',purchase,850);r.input('a',purchase,860);
    assert.equal(a.hp,80);assert.equal(a.credits,3);
    r.leave('a');assert.equal(r.wave,2);r.leave('b');r.join('c','В',900);r.tick(910,.03);assert.equal(r.wave,1);
  }},
  {name:'обзор противника, зритель и разрушаемое укрытие',browser:false,run(){
    const r=new Arena('ffa');r.join('a','A',0);r.join('b','B',0);
    Object.assign(r.players.get('a'),{x:23,z:36,yaw:0});
    Object.assign(r.players.get('b'),{x:23,z:32});
    assert.equal(r.snapshot(1,'a').players[1].hidden,true);
    assert.equal(r.snapshot(1,'viewer').players[1].z,32);
    Object.assign(r.players.get('b'),{x:23,z:45});
    assert.equal(r.snapshot(1,'a').players[1].hidden,true);
    for(let t=0;t<8000;t+=25){r.input('a',{t:'input',match:r.match,move:0,turn:0,yaw:0,fire:true},t);r.tick(t,.025);}
    assert.ok(r.map.removed.length>0);
    // A cannon hit removes voxels locally, while the rest of the bus can still block sight.
    Object.assign(r.players.get('a'),{x:40,z:36,yaw:0});
    Object.assign(r.players.get('b'),{x:40,z:45});
    assert.equal(r.snapshot(8000,'a').players[1].z,45);
  }}
];
