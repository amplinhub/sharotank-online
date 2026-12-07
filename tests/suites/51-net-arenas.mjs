import assert from 'node:assert/strict';
import {MatchMotion} from '../../src/net/match-motion.js';
import {Arena,modes} from '../../server/arena.mjs';
import {BattleMap} from '../../server/battle-map.mjs';
import {BATTLE_MAPS,aimHalfAngle} from '../../src/lib/battle-rules.js';

const input=(arena,overrides={})=>({t:'input',match:arena.match,move:0,turn:0,yaw:0,range:24,...overrides});

export const tests=[
  {name:'буфер серверных снимков, угол через π и скрытие без послесвечения',browser:false,run(){
    const motion=new MatchMotion();
    const initial={id:'a',x:6,z:40,h:3.1,yaw:3.1,hp:100,vx:0,vz:0};
    const next={...initial,x:7,h:-3.1,vx:0};
    motion.push({match:'round',time:1000,players:[initial],shots:[]},100);
    motion.push({match:'round',time:1033,players:[next],shots:[]},148);
    const [middle]=motion.sample('players',[next],1016.5);
    assert.equal(middle.x,6.5);
    assert.ok(Math.abs(middle.h-Math.PI)<1e-9);
    assert.deepEqual(motion.sample('players',[],1016.5),[]);
    let last=motion.time(185);
    for(let i=0;i<20;i++){
      const value=motion.time(186+i);
      assert.ok(value>=last);last=value;
    }
    const respawn={...next,x:74};
    motion.push({match:'round',time:1066,players:[respawn],shots:[]},180);
    assert.equal(motion.sample('players',[respawn],1045)[0].x,74);
    motion.push({match:'new-round',time:1099,players:[initial],shots:[]},200);
    assert.equal(motion.sample('players',[initial],1080)[0].x,6);
  }},
  {name:'разминка одному, стик, смена оружия и расход снарядов',browser:false,run(){
    const arena=new Arena('ffa'); arena.join('a','А',0);arena.map.cells.fill(0);
    const p=arena.players.get('a');
    assert.equal(arena.phase,'waiting');
    Object.assign(p,{x:20,z:20,y:0,h:Math.PI/2});
    arena.input('a',input(arena,{weapon:1,joy:{x:1,y:0,magnitude:1},yaw:Math.PI/2,fire:true}),100);
    for(let now=133;now<=529;now+=33)arena.tick(now,.033);
    assert.ok(p.x>20.3);
    assert.equal(p.ammo[1],29);
    assert.ok(arena.shots.some(s=>s.weapon===1));
    arena.input('a',input(arena,{weapon:2,yaw:Math.PI/2,fire:true}),600);
    for(let now=633;now<=1194;now+=33)arena.tick(now,.033);
    assert.ok(p.ammo[2]<24);
    arena.join('b','Б',1227);
    assert.equal(arena.phase,'playing');
    assert.deepEqual(p.ammo,[600,30,24]);
  }},
  {name:'таран мягкой опоры отделяет верх и сохраняет твёрдую стену',browser:false,run(){
    const arena=new Arena('ffa');arena.join('a','А',0);
    const p=arena.players.get('a'),map=arena.map;
    map.cells.fill(0);
    Object.assign(p,{x:20,z:20,y:0,h:Math.PI/2,vx:10,vz:0});
    for(let y=0;y<=1;y++)for(let z=74;z<=86;z++)for(let x=84;x<=86;x++)map.cells[map.index(x,y,z)]=7;
    const top=map.index(85,4,80);
    for(let y=2;y<=4;y++)map.cells[map.index(85,y,80)]=7;
    map.cells[top]=7;
    const fixed=map.index(87,0,80);
    map.cells[fixed]=32;
    arena.input('a',input(arena,{move:1,yaw:p.h}),100);
    arena.tick(133,.033);
    assert.ok(map.rammed.size>0);
    assert.equal(map.cells[top],0);
    assert.equal(map.cells[fixed],32);
  }},
  {name:'две комнаты, четыре места и совместное продолжение раунда',browser:false,run(){
    assert.deepEqual(modes,['ffa','teams']);
    const arena=new Arena('teams');
    for(const id of ['a','b','c','d'])assert.ok(arena.join(id,id,1000));
    assert.deepEqual([...arena.players.values()].map(p=>p.team),[0,1,0,1]);
    const match=arena.match;
    assert.equal(arena.join('viewer','viewer',1000),false);
    arena.leave('a');assert.equal(arena.phase,'playing');assert.equal(arena.match,match);
    assert.ok(arena.join('e','e',2000));assert.equal(arena.players.get('e').team,0);
  }},
  {name:'витрина разбивается тараном, а стеклянная крыша — от попадания',browser:false,run(){
    const map=new BattleMap('auto'),panes=map.meta.panes;
    const wall=panes.findIndex(p=>p.v),roof=panes.findIndex(p=>!p.v&&p.y>5);
    assert.ok(wall>=0&&roof>=0);
    map.ramPanes(panes[wall].x,panes[wall].z);
    assert.ok(map.panes.has(wall));
    map.ramPanes(panes[roof].x,panes[roof].z);
    assert.ok(!map.panes.has(roof));
    const {x,y,z}=panes[roof];
    map.impact(x,y,z,1.7);
    assert.ok(map.panes.has(roof));
  }},
  {name:'законченный раунд крутит кладбище, свалку и парковку',browser:false,run(){
    for(const mode of modes){
      const arena=new Arena(mode);
      arena.join('a','А',100);arena.join('b','Б',100);
      for(const district of [...BATTLE_MAPS,'cem']){
        assert.equal(arena.district,district);
        assert.ok([...arena.players.values()].every(p=>arena.passable(p.x,p.z,p.h)));
        const lastMatch=arena.match;
        arena.tick(arena.deadline,.033);
        assert.equal(arena.phase,'result');
        arena.tick(arena.deadline,.033);
        assert.notEqual(arena.match,lastMatch);
        assert.equal(arena.phase,'playing');
      }
    }
  }},
  {name:'автозахват сужается с дистанцией и учитывает укрытия и команды',browser:false,run(){
    const arena=new Arena('teams');arena.join('a','А',0);arena.join('b','Б',0);arena.join('c','В',0);
    arena.map.cells.fill(0);
    const [p,q,ally]=arena.players.values(),near=9*Math.PI/180,far=3*Math.PI/180;
    Object.assign(p,{x:40,y:0,z:40,h:0,yaw:0,aimYaw:0});
    Object.assign(ally,{x:40,y:0,z:44});
    Object.assign(q,{x:40+Math.sin(near)*10,y:0,z:40+Math.cos(near)*10});
    assert.equal(arena.autoAim(p),q);assert.ok(aimHalfAngle(10)>aimHalfAngle(70));
    for(let y=0;y<8;y++)for(let x=160;x<=168;x++)arena.map.cells[arena.map.index(x,y,180)]=32;
    assert.equal(arena.autoAim(p),null);
    assert.equal(arena.snapshot(33,'a').players[1].hidden,true);
    arena.map.cells.fill(0);
    Object.assign(q,{x:40+Math.sin(far)*65,z:40+Math.cos(far)*65});
    assert.equal(arena.autoAim(p),null);
    Object.assign(q,{x:40,z:34});
    assert.ok(arena.visible(p,q));
    Object.assign(q,{x:40,z:30});
    assert.equal(arena.visible(p,q),false);
  }},
  {name:'снаряд попадает в противника, урон и возрождение на сервере',browser:false,run(){
    const arena=new Arena('ffa');arena.join('a','А',0);arena.join('b','Б',0);arena.map.cells.fill(0);arena.map.terrain=new Float32Array(arena.map.terrain.length);
    const [p,q]=arena.players.values();
    Object.assign(p,{x:40,z:32,y:0,h:0,yaw:0});
    Object.assign(q,{x:40,z:44,y:0,h:Math.PI});
    for(let now=33;now<3500;now+=33){
      arena.input('a',input(arena,{weapon:1,range:12,fire:true}),now);
      arena.tick(now,.033);
    }
    assert.equal(p.kills,1);assert.equal(q.hp,0);
    arena.tick(6500,.033);assert.equal(q.hp,100);
  }}
];
