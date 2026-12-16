import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {Roads,snapshotDue,prepareSnapshot} from '../../server/warmup.mjs';

const test=(name,run)=>({name,browser:false,run});
export const tests=[
  test('Повторный поиск пути обходит препятствие и не сохраняет прошлый маршрут',()=>{
    const room={map:{size:40,removed:[],solid:()=>false},players:new Map(),wrecks:[]};
    const roads=new Roads(room),p={x:5,z:5},goal={x:21,z:5};
    const block=roads.index({x:13,z:5});
    const path=roads.route(p,goal,block);
    assert.deepEqual(path.at(-1),goal);
    assert.ok(path.every(v=>roads.index(v)!==block));
    assert.equal(roads.route(goal,p).length,8);
  }),
  test('Разминка пропускает только промежуточные состояния покоя, при заторе сохраняет очередь изменений карты',()=>{
    const room=new Arena('duel',undefined,true),peer={playerId:'p'};
    room.join('p','Пилот',1000);
    assert.ok(snapshotDue(room,peer,1000));
    prepareSnapshot(room,peer,1000);
    assert.equal(snapshotDue(room,peer,1033),false);
    assert.ok(snapshotDue(room,peer,1066));
    const p=room.players.get('p');
    for(const key of ['move','turn','aiming','fire']){
      p[key]=1;assert.ok(snapshotDue(room,peer,1033),key);p[key]=0;
    }
    room.map.removed.push(...Array.from({length:2049},(_,i)=>i));
    peer.bufferedAmount=5000;
    assert.equal(snapshotDue(room,peer,1066),false);
    room.beams.push({});assert.ok(snapshotDue(room,peer,1066));room.beams.pop();
    peer.bufferedAmount=0;
    assert.ok(snapshotDue(room,peer,1033));
    assert.equal(prepareSnapshot(room,peer,1033).removed.length,2048);
    assert.ok(snapshotDue(room,peer,1066));
    assert.deepEqual(prepareSnapshot(room,peer,1066).removed,[2048]);
    room.join('q','Второй',1070);
    assert.ok(snapshotDue(room,peer,1099));
  }),
  test('События разминки доставляются один раз на соединение, округление не меняет физику',()=>{
    const r=new Arena('ffa',undefined,true),peer={playerId:'p'};
    r.join('p','Пилот',1000);
    const p=r.players.get('p');
    p.x+=.0000123456;
    const x=p.x;
    prepareSnapshot(r,peer,1000);
    r.recordImpact({x,y:p.y+1,z:p.z,weapon:1,kind:'ground'},1001);
    r.killFeed.push({id:1,time:1001,victim:'Бот'});
    assert.ok(snapshotDue(r,peer,1033));
    for(const [socket,time,n] of [[peer,1033,1],[peer,1099,0],[{playerId:'p'},1100,1]]){
      const msg=prepareSnapshot(r,socket,time);
      assert.equal(msg.killFeed.length,n);assert.equal(msg.impacts.length,n);
      assert.equal(msg.flashes.length,1);
      assert.equal(p.x,x);
    }
  })
];
