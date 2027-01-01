import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {Seats} from '../../server/match-sessions.mjs';
import {hear} from '../../server/match-audio.mjs';
import {LocalMotion} from '../../src/net/match-prediction.js';

const test=(name,run)=>({name,browser:false,run});
function level(count=1){
  const a=new Arena('ffa');
  for(let i=0;i<count;i++)a.join(i,'Pilot '+i,1);
  a.map.cells.fill(0);a.map.height=()=>0;
  for(const p of a.players.values())Object.assign(p,{x:40+p.id*3,z:40,h:0,yaw:0,y:0});
  return a;
}
export const tests=[
  test('подтверждения и прогноз без ожидания сети при задержках от 20 до 250 мс',()=>{
    for(const latency of [20,60,100,150,250,40,180]){
      const a=level(),p=a.players.get(0),local=new LocalMotion();
      const input={t:'input',match:a.match,move:1,turn:0,yaw:1,range:20,aiming:true};
      const read=()=>{
        const s=a.snapshot(1,0);local.accept(s,s.players[0],a.map);
      };
      a.input(0,{...input,seq:++local.seq},1);
      read();
      const n=Math.ceil(latency/16);
      for(let i=0;i<n;i++){
        const view=local.frame(input,.016);
        assert.ok(view.z>40&&view.yaw>0);
        local.seq++;
      }
      assert.equal(p.z,40);
      a.input(0,{...input,seq:2},18);a.tick(18,.016);
      a.input(0,{...input,move:-1,seq:1},19);
      assert.equal(p.move,1);
      read();
      assert.equal(local.history.length,n-1);
      for(let i=1;i<n;i++)a.tick(18+i*16,.016);
      assert.ok(Math.abs(local.base.z-p.z)<1e-6);
      p.hp=0;read();assert.equal(local.base,null);
    }
  }),
  test('резерв 30 с, инерция, смена сокета и подбитый танк',()=>{
    const a=level(2),p=a.players.get(0),seats=new Seats(),socket={};
    const token=seats.attach(a,0,socket);
    Object.assign(p,{move:1,fire:true,salvo:3,vz:6});
    seats.detach(socket,20);
    a.tick(53,.033);
    assert.ok(p.z>40&&p.vz<6&&!p.fire&&!p.salvo);
    a.damage(p,100,65,a.players.get(1),1);
    assert.equal(p.hp,0);
    const next={close(){this.closed=true;}};
    assert.equal(seats.resume(a,'invalid',next,75),null);
    assert.equal(seats.resume(a,token,next,15020),p);
    const replacement={};
    assert.equal(seats.resume(a,token,replacement,16020),p);
    assert.ok(next.closed);
    seats.detach(next,17000,true);
    assert.equal(a.players.size,2);
    seats.detach(replacement,18000);
    seats.expire(47999);assert.equal(a.players.size,2);
    seats.expire(48000);assert.equal(a.players.size,1);
    assert.equal(seats.resume(a,token,{},49000),null);
  }),
  test('слышимость за стеной, четыре голоса, дальность и скрытые координаты',()=>{
    const a=level(8),p=a.players.get(0),q=a.players.get(1);
    for(const other of a.players.values())if(other!==p)other.vz=10;
    q.x=45;
    // Use a real wall. Overlapping hulls now leave visible edges.
    for(let z=150;z<=170;z++)for(let y=0;y<16;y++)a.map.cells[a.map.index(170,y,z)]=32;
    const s=a.snapshot(100,0);
    assert.equal(s.players[1].hidden,true);
    assert.equal(s.engines.length,4);
    assert.ok(s.engines.every(r=>r.length===6&&r.every(Number.isInteger)));
    assert.equal(s.engines[0][1],4);
    assert.equal(hear(a,p,120),undefined);
    for(const other of a.players.values())if(other.id>1)other.hp=0;
    a.map.solid=()=>21;
    const quiet=hear(a,p,200)[0];
    a.map.solid=()=>0;
    assert.ok(quiet[2]<hear(a,p,300)[0][2]);
    q.x=8;assert.deepEqual(hear(a,p,400),[]);
    q.load=1;q.acceleration=10;q.speed=8;
    assert.equal(hear(a,p,500)[0][1],12);
    q.x=5;assert.deepEqual(hear(a,p,600),[]);
    q.x=38;q.hp=0;assert.deepEqual(hear(a,p,700),[]);
  })
];
