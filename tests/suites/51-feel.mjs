import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {magnet,needleOverlap,needleFoot} from '../../src/lib/feel.js';

const test=(name,run)=>({name,browser:false,run});
function setup(){
  const room=new Arena('ffa');
  room.join('a','Пилот',1);room.join('b','Второй',1);
  const [p,q]=room.players.values();
  room.map.cells.fill(0);room.map.height=()=>0;
  for(const who of [p,q])Object.assign(who,{x:40,z:who===p?40:50,y:0,h:0,yaw:0,vx:0,vz:0});
  const send=(time,data)=>room.input(p.id,{t:'input',match:room.match,aiming:true,range:10,move:0,turn:0,yaw:0,...data},time);
  return {room,p,q,send};
}
export const tests=[
  test('тап перед готовностью не теряется после отпускания, повторный пакет не стреляет',()=>{
    const {room,p,send}=setup();p.nextShot[1]=220;
    send(100,{tap:true,seq:1});send(120,{fire:false,seq:2});
    room.tick(150,.033);assert.equal(p.fired,0);
    room.tick(221,.033);assert.equal(p.fired,1);
    send(1600,{tap:true,seq:1});room.tick(1600,.033);assert.equal(p.fired,1);
    send(1700,{tap:true});send(1710,{cancel:true});room.tick(1720,.033);assert.equal(p.fired,1);
    p.nextShot[1]=2100;send(1900,{tap:true});room.tick(2101,.033);assert.equal(p.fired,1);
  }),
  test('предупреждение при захвате и наведении мышью не раскрывает позиции за стенами',()=>{
    const {room,p,q,send}=setup();
    send(10,{mouse:true});assert.ok(room.snapshot(20,q.id).pilot.warning);
    send(30,{lock:q.id});assert.ok(room.snapshot(35,q.id).pilot.warning);
    assert.ok(!room.snapshot(330,q.id).pilot.warning);
    room.map.ray=()=>2;send(340,{lock:q.id});assert.ok(!room.snapshot(350,q.id).pilot.warning);
    assert.ok(!room.snapshot(350,p.id).pilot.warning);
  }),
  test('радиус по скорости, касание границы, ближайший видимый соперник и упреждение',()=>{
    const {p,q}=setup();q.vx=3;
    const pick=(x,arr=[q])=>magnet(p,arr,x,50,false,48,.05);
    assert.ok(pick(44.32));assert.equal(pick(44.4),null);
    p.vz=12.5;assert.ok(pick(47.32));assert.equal(pick(47.4),null);
    assert.ok(pick(40).x>40);
    assert.equal(pick(40,[{...q,id:'c',x:42},q]).id,q.id);
    assert.equal(pick(40,[{...q,hidden:true}]),null);
  }),
  test('Игла учитывает нос, крылья и повёрнутый корпус',()=>{
    const room=new Arena('duel');assert.equal(room.map.foot,needleFoot);
    const q={x:0,z:0,h:0};
    assert.ok(needleOverlap(0,4.4,0,q));assert.ok(!needleOverlap(0,4.6,0,q));
    assert.ok(needleOverlap(3,0,0,q));assert.ok(needleOverlap(3.8,0,-Math.PI/2,q));
    room.map.cells.fill(0);room.map.cells[room.map.index(160,4,170)]=6;
    assert.ok(room.map.contacts(40,40,0));assert.equal(room.map.contacts(40,40,Math.PI/2),0);
  }),
  test('таблица за 10 с, две цели от одного снаряда засчитываются в точности один раз',()=>{
    const {room,p,q}=setup();p.fired=2;p.kills=1;
    const bullet={owner:p.id};room.credit(bullet);room.credit(bullet);
    room.finish(100);assert.equal(room.deadline,10100);
    assert.equal(room.result.rows[0].accuracy,50);assert.equal(room.result.rows[1].accuracy,0);
    assert.equal(room.result.rows[1].id,q.id);assert.equal(p.confirms,2);
    room.tick(10100,.033);assert.equal(p.fired,0);assert.equal(p.connectedHits,0);
  })
];
