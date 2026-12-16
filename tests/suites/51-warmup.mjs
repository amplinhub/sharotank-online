import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {Seats} from '../../server/match-sessions.mjs';
import {hear} from '../../server/match-audio.mjs';
import {adjustSkill} from '../../server/warmup.mjs';

const test=(name,run)=>({name,browser:false,run});
export const tests=[
  ...['ffa','duel'].map(mode=>test(mode+' — два бота, отсчёт, перезапуск и резерв места',()=>{
    const room=new Arena(mode,()=>assert.fail('unscored practice'),true);
    room.join('p','Пилот',10);
    assert.equal(room.humans,1);assert.equal(room.botCount,2);
    const bots=room.snapshot(10,'p').players.filter(p=>p.bot);
    assert.equal(bots.length,2);
    for(const b of bots){assert.match(b.name,/БОТ/);assert.equal(b.profile,undefined);}
    const before=room.match;
    const p=room.players.get('p');p.skill=2;
    p.kills=8;room.map.removed.push(1);
    room.join('other','Гость',50);
    assert.equal(room.snapshot(50,'p').starting,3);
    room.tick(3049,.033);assert.equal(room.phase,'waiting');
    room.tick(3050,.033);assert.equal(room.phase,'playing');
    assert.notEqual(room.match,before);assert.equal(p.kills,0);
    assert.equal(room.botCount,0);assert.equal(room.map.removed.length,0);
    assert.equal(room.players.size,2);assert.equal(room.scores.size,2);
    const seats=new Seats(),ws={};seats.attach(room,'other',ws);
    seats.detach(ws,4000);seats.expire(33999);
    assert.equal(room.phase,'playing');
    seats.expire(34000);assert.equal(room.phase,'waiting');
    assert.equal(room.botCount,2);assert.equal(p.skill,2);
    room.leave('p');assert.equal(room.players.size,0);
  })),
  test('уровни сложности зависят только от серий, с ограничениями',()=>{
    const p={};
    for(const result of [true,true,false,true,true])adjustSkill(p,result);
    assert.equal(p.skill,undefined);
    adjustSkill(p,true);assert.equal(p.skill,2);
    for(let j=0;j<3;j++)adjustSkill(p,true);
    assert.equal(p.skill,2);
    adjustSkill(p,false);assert.equal(p.skill,2);
    for(let j=0;j<5;j++)adjustSkill(p,false);
    assert.equal(p.skill,0);
  }),
  test('звук не разрешает огонь, реакция требует времени, стена прерывает слежение',()=>{
    const r=new Arena('ffa',undefined,true);
    r.join('a','А',0);r.map.cells.fill(0);
    const [a,b,c]=r.players.values();c.hp=0;
    Object.assign(b,{x:40,z:40,y:0,yaw:0});
    Object.assign(a,{x:40,z:15,y:0,vz:11});
    assert.equal(hear(r,b,100,.75).length,0);
    assert.equal(hear(r,b,200).length,1);
    a.z=26;
    b.brain.tick(r,b,400,1);
    assert.ok(b.brain.sound);assert.equal(b.brain.target,null);
    assert.equal(b.fire,false);
    a.z=57;b.brain.tick(r,b,600,1);
    assert.equal(b.brain.target,null);
    b.brain.tick(r,b,2000,1);assert.equal(b.brain.target.id,a.id);
    r.map.ray=()=>3;a.z=62;b.brain.tick(r,b,2200,1);
    assert.equal(b.brain.target,null);assert.equal(b.fire,false);
    assert.equal(b.brain.last.z,57);
    b.brain.tick(r,b,10000,1);assert.equal(b.brain.last,null);
  }),
  test('бот может подбить отключившегося пилота, возврат не сбрасывает его гибель',()=>{
    const r=new Arena('ffa',undefined,true),seats=new Seats(),ws={};
    r.join('human','Пилот',1);
    const [human,bot]=r.players.values(),match=r.match;
    const token=seats.attach(r,human.id,ws);
    seats.detach(ws,1000);
    r.damage(human,100,1300,bot,{x:1,z:0,weapon:1});
    assert.equal(seats.resume(r,token,{},4000),human);
    const state=r.snapshot(4000,human.id);
    assert.equal(state.match,match);
    assert.equal(state.pilot.death,1300);
    assert.equal(state.players.find(p=>p.id===human.id).hp,0);
    assert.equal(state.pilot.motion,undefined);
    r.input(human.id,{t:'respawn',match},4100);r.tick(4100,.033);
    assert.equal(human.hp,100);assert.equal(human.deaths,1);
  }),
  test('люди занимают все восемь мест даже во время отсчёта',()=>{
    const r=new Arena('duel',undefined,true);
    for(let i=0;i<8;i++)assert.ok(r.join(String(i),'Пилот',i+1));
    assert.equal(r.humans,8);assert.ok(!r.join('9','Гость',10));
    r.tick(3300,.03);assert.equal(r.players.size,8);assert.equal(r.botCount,0);
  })
];
