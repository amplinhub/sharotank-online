import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {shotSpread,sightRange} from '../../src/lib/battle-rules.js';

function duel(){
  const a=new Arena('duel');
  a.join('a','А',1);a.join('b','Б',2);
  a.map.cells.fill(0);
  const [p,q]=a.players.values();
  Object.assign(p,{x:40,y:0,z:40,yaw:0});
  Object.assign(q,{x:40,y:0,z:18,yaw:Math.PI});
  return {a,p,q};
}
export const tests=[
  {name:'Заряд переключает оружие даже с пустой пушкой, виден только с танком и расходуется один раз',browser:false,run(){
    const a=new Arena('ffa');
    a.join('a','A',1);a.join('b','B',2);a.map.cells.fill(0);
    const [p,q]=a.players.values();
    Object.assign(p,{x:40,y:0,z:40,weapon:2,lastMain:0,salvo:3,hot:true,fire:true});
    Object.assign(q,{x:40,y:0,z:18,yaw:0});
    p.ammo[1]=0;
    a.bonuses=[{kind:'mega',x:40,z:40,expires:2000}];
    a.updateBonuses(100);
    a.input(p.id,{t:'input',match:a.match,move:0,turn:0,yaw:0,weapon:2,fire:true,tap:true},120);
    assert.ok(!p.fire&&!p.queuedUntil&&!a.snapshot(120,p.id).pilot.hot);
    assert.deepEqual([p.weapon,p.lastMain,p.salvo,p.ammo[1]],[1,1,0,1]);
    assert.equal(a.snapshot(150,q.id).players[0].mega,true);
    q.yaw=Math.PI;
    assert.equal(a.snapshot(150,q.id).players[0].mega,undefined);
    p.fire=true;a.aimAndFire(p,180,.02);
    assert.ok(!p.mega&&a.shots[0].mega);
    assert.equal(p.ammo[1],0);
  }},
  {name:'Модули ангара и метки времени ремонта и возрождения',browser:false,run(){
    const {a,p}=duel();
    p.hp=10;
    for(const kind of ['repair','upgrade']){
      a.bonuses=[{kind,x:p.x,z:p.z,expires:2000}];a.updateBonuses(120);
    }
    const visible=a.snapshot(200,p.id).players[0];
    assert.equal(visible.repairAt,120);assert.equal(visible.upgradeAt,120);
    assert.ok(['load','engine','stab'].includes(visible.upgrade));
    assert.equal(a.snapshot(1200,p.id).players[0].repairAt,undefined);
    p.upgrade='stab';p.roll=.2;
    assert.ok(shotSpread(p,1)<shotSpread({...p,upgrade:null},1));
    p.upgrade='load';p.fire=true;a.aimAndFire(p,1300,.02);
    assert.equal(p.nextShot[1],2620);
    a.damage(p,100,2000);a.now=5000;a.spawn(p);
    assert.equal(a.snapshot(5040,p.id).players[0].spawnAt,5000);
    assert.equal(a.snapshot(6000,p.id).players[0].spawnAt,undefined);
  }},
  {name:'Трапеция обзора начинается у краёв круга и сужается при наведении',browser:false,run(){
    const angle=Math.PI/3;
    assert.equal(sightRange({yaw:0},angle),88);
    assert.ok(sightRange({yaw:0,viewAim:1},angle)<50);
    assert.equal(sightRange({yaw:0},Math.PI/2),12);
  }},
  {name:'Вспышка стрелка, наблюдение за убийцей, возврат камеры',browser:false,run(){
    const {a,p,q}=duel();
    q.shotFlash={x:q.x,z:q.z,time:100};
    assert.ok(a.snapshot(499,p.id).players[1].hp);
    assert.ok(a.snapshot(500,p.id).players[1].hidden);
    a.damage(p,100,510,q,{weapon:1,x:0,z:1});
    const msg=a.snapshot(520,p.id);
    assert.equal(msg.pilot.watch,q.id);
    assert.ok(msg.players[1].hp);
    assert.ok(a.spawn(p));
    assert.equal(a.snapshot(2800,p.id).pilot.watch,undefined);
  }},
  {name:'На карте нет повторов, подбор щита, ремонта и сброс улучшений',browser:false,run(){
    const {a,p,q}=duel();
    for(let i=1;i<=40;i++){
      a.updateBonuses(i*8000);
      assert.equal(new Set(a.bonuses.map(b=>b.kind)).size,a.bonuses.length);
      for(const b of a.bonuses)for(const tank of [p,q])assert.ok(Math.hypot(tank.x-b.x,tank.z-b.z)>=20);
    }
    p.hp=25;
    for(const kind of ['repair','shield','mega','boost','upgrade']){
      a.bonuses=[{kind,x:p.x,z:p.z,expires:1000}];a.updateBonuses(200);
      assert.equal(a.bonuses.length,0);
    }
    assert.ok(p.mega&&p.upgrade&&p.boostEnd>200);
    for(let i=0;i<3;i++)a.damage(p,100,301+i,q,{weapon:1,x:1,z:0});
    assert.equal(p.hp,100);
    a.damage(p,100,305,q,{weapon:1,x:1,z:0});
    assert.equal(p.hp,0);a.spawn(p);
    assert.ok(!p.upgrade&&!p.mega&&!p.boostEnd);
  }},
  {name:'Мегаснаряд наносит урон по площади, стена останавливает волну',browser:false,run(){
    const {a,p,q}=duel();
    const shot={owner:p.id,x:40,y:1.25,z:22};
    const map=a.map;
    for(let y=0;y<16;y++)for(let x=156;x<=164;x++)map.cells[map.index(x,y,80)]=32;
    a.megaBlast(shot,100);
    assert.equal(q.hp,100);
    map.cells.fill(0);
    const outer=map.index(178,5,88);
    map.cells[outer]=3;
    a.megaBlast(shot,200);
    assert.equal(map.cells[outer],0);
    assert.equal(q.hp,0);assert.equal(p.hp,100);
  }}
];
