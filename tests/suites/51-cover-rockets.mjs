import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {coverDepth} from '../../src/net/tank-cover.js';
import {castGrid} from '../../src/lib/voxel-hit.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as THREE from 'three';

const test=(name,run)=>({name,browser:false,run});
function level(){
  const room=new Arena('ffa');
  room.join('p','Я',1);room.join('q','Цель',2);
  const [p,q]=room.players.values();
  Object.assign(p,{x:40,y:0,z:30,yaw:0});
  Object.assign(q,{x:40,y:0,z:40});
  const m=room.map;
  m.cells.fill(0);m.height=()=>0;
  return {room,p,q,m};
}
export const tests=[
  test('Столб, низкая стенка, полная преграда и открытый центр',()=>{
    const {room,p,q,m}=level();
    const view=()=>room.snapshot(100,p.id).players[1];
    const wall=(left,right,top)=>{
      m.cells.fill(0);
      for(let x=left;x<right;x++)for(let y=0;y<top;y++)m.cells[m.index(x,y,152)]=32;
    };
    const depths=new Float32Array(40*24*4);
    const image=()=>coverDepth(depths,{x:40,y:room.pivot,z:30},{x:0,y:1,z:10,w:3.3},q,p,
      m,(_,r)=>r);
    wall(159,161,18);assert.equal(view().cover,3);image();
    assert.ok(depths[4*(12*40+20)]<10&&depths[4*(12*40+26)]>10);
    wall(150,170,7);assert.equal(view().cover,3);image();
    assert.ok(depths[4*(8*40+20)]<10&&depths[4*(16*40+20)]>10);
    wall(150,158,18);assert.equal(view().cover,2);
    wall(150,170,18);q.shotFlash={x:q.x,z:q.z,time:99};
    assert.equal(view().hidden,true);assert.equal(view().x,undefined);
    m.cells.fill(0);assert.equal(view().hp,100);assert.equal(view().cover,undefined);
  }),
  test('Ракета пересекает крышу толщиной в одну ячейку за один шаг сервера',()=>{
    const {room,m}=level();
    m.cells[m.index(160,23,160)]=32;
    const shot={x:40.1,y:7,z:40.1,vx:0,vy:-44,vz:0,speed:44,end:500,weapon:2};
    assert.equal(room.projectile(shot,100,.05),false);
    assert.ok(Math.abs(room.impacts[0].y-6)<.0001);
    assert.equal(room.impacts.length,1);
  }),
  test('Кампания — РСЗО и ракета босса взрываются в мировых координатах на крыше',()=>{
    const src=file=>readFileSync(new URL('../../src/game/'+file,import.meta.url),'utf8');
    const hits=[],m=new THREE.Object3D();
    const vars={castGrid,VS:.25,NY:56,get:(x,y,z)=>y===23&&x===160&&z===160?32:0,
      scene:new THREE.Scene(),groundH:()=>0,SMOKE:{spawn(){}},ENEMIES:[],P:{},groundFlash(){},
      TK:{x:40.1,y:0,z:40.1},damageTank(){assert.fail('урон по горизонтали')},
      BRK:[{x:40.1,z:40.1,y:7,vy:-40,st:'down',t:0,m}],enemyExplosion:(...a)=>hits.push(a.slice(0,3)),
      MLRS:{list:[{st:'down',t:.95,g:{},sx:40.1,sz:40.1,sy:46,ix:40.1,iz:40.1,x:40.1,z:40.1,y:7,m}]},
      RSZ_FALL:1,_rsC:new THREE.Vector3(),rszImpact:(_,x,y,z)=>hits.push([x,y,z])};
    const boss=src('32-boss-core.js'),mlrs=src('42-mlrs.js');
    runInNewContext(src('09-raycast.js')+boss.slice(boss.indexOf('function brkUpdate'),boss.indexOf('function bossFxClear'))+
      mlrs.slice(mlrs.indexOf('function rszRockets'),mlrs.indexOf('function mlrsClear'))+'brkUpdate(.05);rszRockets(.05);',vars);
    assert.deepEqual(hits,[[40.1,6,40.1],[40.1,6,40.1]]);
    assert.equal(vars.BRK.length+vars.MLRS.list.length,0);
    for(const list of [vars.BRK,vars.MLRS.list])
      list.push({x:40.1,y:5,z:40.1,vx:0,vy:32,vz:0,st:'up',t:0,m});
    runInNewContext('brkUpdate(.05);rszRockets(.05);',vars);
    assert.deepEqual(hits.slice(2),[[40.1,5.75,40.1],[40.1,5.75,40.1]]);
  }),
  test('Бот проверяет запас другого оружия, берёт усиление и прерывает сбор при угрозе',()=>{
    const room=new Arena('ffa',()=>{},true);room.join('p','Я',1);
    const [human,p,other]=room.players.values(),b=p.brain;
    room.map.cells.fill(0);room.map.height=()=>0;
    Object.assign(p,{x:40,y:0,z:40,yaw:0,h:0,weapon:1});
    other.hp=0;human.x=100;
    room.scrap=[{kind:'ammo',x:40,z:47,born:0},{kind:'repair',x:40,z:43,born:0}];
    b.decide(room,p,500);assert.notEqual(b.action,'collect');
    p.ammo[2]=0;b.decide(room,p,700);assert.equal(b.goal.kind,'ammo');
    room.bonuses=[{kind:'upgrade',x:40,z:45,expires:10000}];
    p.ammo[2]=24;b.decide(room,p,900);assert.equal(b.goal.kind,'upgrade');
    room.damage(p,1,920,human,{weapon:0,x:0,z:1});b.tick(room,p,930,1);
    assert.notEqual(b.action,'collect');
    b.sound=null;b.decide(room,p,3000);assert.equal(b.action,'collect');
    Object.assign(human,{x:40,z:49,y:0});
    b.tick(room,p,3100,1);assert.notEqual(b.action,'collect');
  })
];

tests.push(test('Частицы — один отскок, короткий след, лимиты и очистка после залпа',async()=>{
  const globals={THREE:globalThis.THREE,matchMedia:globalThis.matchMedia};
  globalThis.THREE=THREE;
  globalThis.matchMedia=()=>({matches:false});
  try{
    const fx=await import('../../src/lib/particles.js');
    fx.bindParticles({scene:new THREE.Scene(),groundH:()=>0,inWater:()=>false,poolGeo:new THREE.PlaneGeometry(),TEX_SOFT:null});
    const smoke=new fx.Puffs(120,false),fire=new fx.Puffs(80,true);
    fx.setSmoke(smoke,fire);fx.spkInit(100);
    const ys=[],pool={push:(_,y)=>ys.push(y)};
    fx.spark(0,.1,0,1,-1,0,1,1,1,2,1);
    for(let i=0;i<120;i++)fx.spkUpdate(1/60,null,pool);
    assert.equal(ys.filter(y=>Math.abs(y-.03)<.00001).length,1);
    assert.ok(ys.length<40);
    fx.blastFragments(0,1,0,1.9,1);
    assert.equal(smoke.n,18);
    for(let i=0;i<20;i++)fx.blastFragments(0,1,0,1.9,.7);
    for(let i=0;i<120;i++){
      ys.length=0;fx.spkUpdate(1/60,null,pool);
      assert.ok(ys.length<=90&&smoke.n<=108&&fire.n<=68);
      if(i===4)assert.ok(fire.n>0);
      smoke.update(1/60);fire.update(1/60);
    }
    assert.equal(ys.length+smoke.n+fire.n,0);
  }finally{
    for(const [k,v] of Object.entries(globals))if(v===undefined)delete globalThis[k];else globalThis[k]=v;
  }
}));
