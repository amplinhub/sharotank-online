import assert from 'node:assert/strict';
import {MatchMotion} from '../../src/net/match-motion.js';
import {drawDamageArcs,drawMatchSight} from '../../src/net/match-sight.js';
import {Arena,modes} from '../../server/arena.mjs';
import {BattleMap} from '../../server/battle-map.mjs';
import {BATTLE_MAPS,RESPAWN_DELAY,SPAWN_SEPARATION,WRECK_SOLID,WRECK_SINK,shotSpread,spreadShot} from '../../src/lib/battle-rules.js';

const input=(arena,overrides={})=>({t:'input',match:arena.match,move:0,turn:0,yaw:0,range:24,...overrides});

export const tests=[
  {name:'анонимный след приходит при повороте камеры один раз и исчезает через 10 секунд',browser:false,run(){
    const a=new Arena('ffa');a.join('a','А',1);a.join('b','Б',2);a.map.cells.fill(0);
    const [p,q]=a.players.values();
    Object.assign(p,{x:10,z:6,y:0,yaw:Math.PI});
    Object.assign(q,{x:11,z:20,trackX:10,trackZ:20,h:0});
    a.leaveTrack(q,100);q.x=30;
    assert.equal(a.snapshot(300,'a').tracks,undefined);
    p.yaw=0;
    assert.deepEqual(a.snapshot(600,'a').tracks,[105,200,10,0,0,500]);
    assert.equal(a.snapshot(900,'a').tracks,undefined);
    q.x=12;a.leaveTrack(q,1000);
    assert.equal(a.snapshot(11000,'a').tracks,undefined);
  }},
  {name:'Игла пробивает ряд танков и останавливается на втором танке',browser:false,run(){
    const a=new Arena('duel');
    for(const id of ['a','b','c','d'])a.join(id,id,1);
    a.map.cells.fill(0);a.map.terrain.fill(0);
    [...a.players.values()].forEach((q,i)=>Object.assign(q,{x:40,y:0,z:30+i*5,h:i===1?0:Math.PI}));
    for(let y=0;y<16;y++)a.map.cells[a.map.index(160,y,170)]=32;
    const shot={id:"bolt",x:40,y:1,z:31,vx:0,vy:0,vz:100,owner:'a',weapon:1,fired:1,end:1000};
    assert.equal(a.projectile(shot,20,.04),true);
    assert.equal(a.projectile(shot,60,.05),false);
    assert.deepEqual([...a.players.values()].map(q=>q.hp),[100,0,50,100]);
    assert.deepEqual(a.beams.map(b=>b.id),['bolt','bolt']);
    assert.equal(a.snapshot(60,'c').players.find(p=>p.id==='c').hitAt,60);
    assert.equal(a.snapshot(300,'c').players.find(p=>p.id==='c').hitAt,undefined);
    assert.deepEqual(a.impacts.filter(e=>e.kind==='rail').map(e=>e.tank),['b','c']);
  }},
  {name:'красная четверть окружности отмечает сторону попадания и затухает',browser:false,run(){
    const strokes=[];
    let points;
    const ctx={save(){},restore(){},beginPath(){points=[];},moveTo(x,y){points.push([x,y]);},
      lineTo(x,y){points.push([x,y]);},stroke(){strokes.push({points,alpha:this.globalAlpha});}};
    const pilot={x:0,y:0,z:0},project=(x,_y,z)=>[x,z];
    const cannon={yaw:-Math.PI/2,amount:40,weapon:1,started:0,duration:380};
    const minigun={...cannon,amount:4,weapon:0,duration:115};
    drawDamageArcs(ctx,pilot,[cannon,minigun],0,project);
    drawDamageArcs(ctx,pilot,[cannon,minigun],150,project);
    assert.equal(strokes.length,3);
    const [start,bullet,fade]=strokes;
    assert.ok(start.alpha>fade.alpha&&start.alpha>bullet.alpha&&bullet.alpha<.2);
    assert.deepEqual(start.points[8],[-4.25,Math.cos(-Math.PI/2)*4.25]);
    const [first,last]=[start.points[0],start.points.at(-1)];
    assert.ok(Math.abs(first[0]*last[0]+first[1]*last[1])<1e-9);
  }},
  {name:'маска обзора открывает ближнюю грань стены и оставляет тень за ней',browser:false,run(){
    const paths=[];
    let subpaths,points;
    const ctx={clearRect(){},fillRect(){},beginPath(){subpaths=[];},moveTo(x,y){points=[[x,y]];subpaths.push(points);},
      lineTo(x,y){points.push([x,y]);},closePath(){},fill(){paths.push(...subpaths);}};
    const depth=(_pilot,angle,range,_except,face)=>{
      const wallDistance=12/Math.cos(angle);
      if(Math.abs(angle)>.35||wallDistance>range)return range;
      face.bottom=0;face.top=5;
      return wallDistance;
    };
    const canvas={getContext:()=>ctx};
    drawMatchSight(canvas,{x:0,z:0,yaw:0},()=>0,depth,(x,y,z)=>[x,z+y],100,200);
    assert.ok(paths.length>2);
    for(const face of paths.slice(1)){
      assert.equal(face.length,4);
      assert.ok(face.slice(0,2).every(([,y])=>Math.abs(y-12.07)<1e-6));
      assert.ok(face.slice(2).every(([,y])=>Math.abs(y-17)<1e-6));
    }
    assert.ok(paths[0].some(([x,y])=>Math.abs(x)<1e-6&&Math.abs(y-12.07)<1e-6));
  }},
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
    Object.assign(p,{x:20,z:20,y:0,h:Math.PI/2,yaw:Math.PI/2,aimYaw:Math.PI/2});
    arena.input('a',input(arena,{weapon:1,joy:{x:1,y:0,magnitude:1},yaw:Math.PI/2,fire:true}),100);
    // A low shot may already have hit the ground at 529 ms.
    arena.tick(133,.033);
    assert.ok(arena.shots.some(s=>s.weapon===1));
    for(let now=166;now<=529;now+=33)arena.tick(now,.033);
    assert.ok(p.x>20.3);
    assert.equal(p.ammo[1],29);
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
  {name:'столкновение с твёрдой стеной останавливает танк с уменьшенным уроном',browser:false,run(){
    const arena=new Arena('ffa');arena.join('a','А',0);
    const p=arena.players.get('a'),map=arena.map;
    map.cells.fill(0);
    Object.assign(p,{x:20,z:20,y:0,h:Math.PI/2,vx:12,vz:0});
    for(let y=0;y<12;y++)for(let z=74;z<87;z++)map.cells[map.index(87,y,z)]=32;
    arena.moveTank(p,33,.033);
    assert.ok(p.hp>97&&p.hp<98);
    assert.ok(p.x<=20&&p.vx<0);
  }},
  {name:'Игла, урон в корму, ремонт, боезапас и срок жизни лома',browser:false,run(){
    const a=new Arena('duel');a.join('a','А',1);a.join('b','Б',2);
    a.map.cells.fill(0);a.map.terrain=new Float32Array(a.map.terrain.length);
    const [p,q]=a.players.values();
    Object.assign(p,{x:20,y:0,z:20});Object.assign(q,{x:40,y:0,z:40,h:Math.PI});
    a.input('a',input(a,{weapon:0}),30);assert.equal(p.weapon,1);
    const hit=()=>a.projectile({x:40,y:1,z:37,vx:0,vy:0,vz:150,owner:'a',weapon:1,end:800},50,.033);
    hit();assert.equal(q.hp,50);
    a.scrap=[{x:40,z:40,kind:'repair',born:-500}];a.updateScrap(10,.033);
    hit();assert.equal(q.hp,10);
    q.hp=100;q.h=0;hit();assert.equal(q.hp,0);assert.equal(a.scrap.length,5);
    p.ammo[1]=15;Object.assign(a.scrap[0],{x:20,z:20,kind:'ammo'});
    a.updateScrap(700,.033);assert.equal(p.ammo[1],17);
    a.updateScrap(10050,.033);assert.equal(a.scrap.length,0);
  }},
  {name:'башня следует за задним ходом до ручного наведения',browser:false,run(){
    const a=new Arena('ffa');a.join('a','А',1);const p=a.players.get('a');
    Object.assign(p,{speed:-8,vz:-8,vx:0,yaw:0,aimYaw:0});
    for(let i=0;i<4;i++)a.aimAndFire(p,i*50,.05);
    assert.equal(p.following,false);a.aimAndFire(p,250,.05);assert.ok(p.following);
    a.input('a',input(a,{aiming:true}),550);assert.equal(p.following,false);
  }},
  {name:'две комнаты, восемь мест и совместное продолжение раунда',browser:false,run(){
    assert.deepEqual(modes,['ffa','duel']);
    const arena=new Arena('duel');
    for(const id of ['a','b','c','d','f','g','h','i'])assert.ok(arena.join(id,id,1000));
    assert.equal(new Set([...arena.players.values()].map(p=>p.slot)).size,8);
    const match=arena.match;
    assert.equal(arena.join('viewer','viewer',1000),false);
    arena.leave('a');assert.equal(arena.phase,'playing');assert.equal(arena.match,match);
    assert.ok(arena.join('e','e',2000));assert.equal(arena.players.get('e').slot,0);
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
      for(const district of mode==='ffa'?[...BATTLE_MAPS,'cem']:['junk','auto','cem','junk']){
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
  {name:'обзор 130° и ближний радиус 12 м обрезаются препятствием на высоте пушки',browser:false,run(){
    const arena=new Arena('duel');arena.join('a','А',0);arena.join('b','Б',0);
    arena.map.cells.fill(0);
    const [p,q]=arena.players.values(),angle=48*Math.PI/180;
    Object.assign(p,{x:40,y:0,z:40,h:0,yaw:0,aimYaw:0});
    Object.assign(q,{x:40+Math.sin(angle)*10,y:0,z:40+Math.cos(angle)*10});
    assert.ok(arena.visible(p,q));
    Object.assign(q,{x:40,y:0,z:43});
    const {map}=arena;
    for(let y=0;y<16;y++)for(let x=156;x<=164;x++)map.cells[map.index(x,y,166)]=32;
    assert.equal(arena.visible(p,q),false);
    assert.equal(arena.snapshot(33,'a').players[1].hidden,true);
    arena.recordImpact({x:q.x,y:0,z:q.z,kind:'ground',weapon:1},33);
    const lit=arena.snapshot(33,'a');
    assert.equal(lit.impacts.length,1);
    assert.equal(lit.players[1].hidden,true);
    assert.equal(lit.impacts[0].remote,true);
    assert.equal(lit.flashes.length,1);
    assert.equal(arena.snapshot(433,'a').players[1].hidden,true);
    assert.equal(arena.snapshot(433,'a').flashes.length,0);
    map.cells.fill(0);
    for(let x=156;x<=164;x++)map.cells[map.index(x,0,166)]=32;
    assert.ok(arena.visible(p,q));
    arena.join('c','В',100);
    const hull=arena.players.get('c');
    Object.assign(hull,{x:40,y:0,z:41.5});
    assert.equal(arena.visible(p,q),false);
    Object.assign(hull,{x:70,z:70});
    map.cells.fill(0);
    Object.assign(q,{x:40,z:36.5});
    assert.ok(arena.visible(p,q));
    Object.assign(q,{x:40,z:29});
    assert.ok(arena.visible(p,q));
    Object.assign(q,{x:40,z:27});
    assert.equal(arena.visible(p,q),false);
  }},
  {name:'разброс растёт при движении и крене, а снаряды укладываются в конус',browser:false,run(){
    const base={roll:0,bodyPitch:0,stability:1};
    const fixed=shotSpread(base,1), moving=shotSpread({...base,stability:0},1), tilted=shotSpread({...base,roll:.25},1);
    assert.ok(fixed<moving&&moving<tilted);
    let n=0;
    const edge=spreadShot(0,0,tilted,()=>++n===1?1:.25);
    assert.ok(Math.abs(Math.acos(edge.z)-tilted)<1e-10);
    const arena=new Arena('ffa');arena.join('a','А',0);arena.map.cells.fill(0);
    const p=arena.players.get('a');
    Object.assign(p,{yaw:0,aimYaw:.2,bodyPitch:0,roll:0,aimKick:0,stability:0});
    arena.aimAndFire(p,33,.033);
    assert.ok(p.yaw>0&&p.yaw<.2);
    arena.damage(p,18,40,null,{x:Math.cos(p.h),z:-Math.sin(p.h)});
    assert.ok(Math.abs(p.rollV)>.5&&Math.abs(p.aimKick)>.05);
    assert.equal(p.stability,0);
  }},
  {name:'попадания в грунт и в твёрдые поверхности дают видимые события',browser:false,run(){
    const arena=new Arena('ffa');arena.join('a','А',0);
    const {map}=arena;map.cells.fill(0);map.terrain=new Float32Array(map.terrain.length);
    Object.assign(arena.players.get('a'),{x:16,y:0,z:16,yaw:0});
    for(const weapon of [0,1,2]){
      const shot={x:16,y:.2,z:18,vx:0,vy:-16,vz:0,weapon,speed:16,end:3000};
      assert.equal(arena.projectile(shot,100,.033),false);
      assert.deepEqual([arena.impacts.at(-1).kind,arena.impacts.at(-1).weapon,arena.impacts.at(-1).y],['ground',weapon,0]);
    }
    const hardness=map.meta.hardness.findIndex(n=>n>=3);
    map.cells[map.index(64,4,80)]=hardness;
    assert.equal(arena.projectile({x:16.1,y:1.1,z:19,vx:0,vy:0,vz:95,weapon:0,speed:95,end:1000},133,.033),false);
    assert.equal(arena.impacts.at(-1).kind,'hard');
    assert.equal(arena.snapshot(133,'a').impacts.length,4);
  }},
  {name:'свободное случайное появление в FFA вне обзора и вдали от танка',browser:false,run(){
    const arena=new Arena('ffa');
    arena.join('a','А',0);arena.join('b','Б',0);
    const [a,b]=arena.players.values();
    const points=new Set();
    for(let i=0;i<6;i++){
      assert.ok(arena.spawn(b));
      assert.ok(arena.passable(b.x,b.z,b.h));
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=SPAWN_SEPARATION);
      assert.equal(arena.sees(a,b.x,b.z),false);
      points.add([b.x,b.z].join('/'));
    }
    assert.ok(points.size>1);
  }},
  {name:'снаряд попадает в противника, урон и возрождение на сервере',browser:false,run(){
    const arena=new Arena('ffa');arena.join('a','А',0);arena.join('b','Б',0);arena.map.cells.fill(0);arena.map.terrain=new Float32Array(arena.map.terrain.length);
    const [p,q]=arena.players.values();
    Object.assign(p,{x:40,z:32,y:0,h:0,yaw:0});
    Object.assign(q,{x:40,z:44,y:0,h:Math.PI});
    for(let now=33;now<5400&&q.hp;now+=33){
      arena.input('a',input(arena,{weapon:1,range:12,height:1.25,fire:true}),now);
      arena.tick(now,.033);
    }
    assert.equal(p.kills,1);assert.equal(q.hp,0);
    const wreck=arena.wrecks[0], death=q.death;
    assert.ok(wreck&&arena.impacts.some(e=>e.kind==='wreck'));
    const [hit]=arena.snapshot(death,q.id).pilot.hits;
    assert.equal(hit.weapon,1);
    assert.ok(hit.amount>0&&Math.abs(Math.cos(hit.yaw)+1)<.05);
    assert.equal(arena.snapshot(death,p.id).pilot.hits,undefined);
    assert.equal(arena.snapshot(death,'spectator').pilot,undefined);
    assert.deepEqual(arena.snapshot(death,p.id).killFeed,[{id:1,time:death,victim:q.name,killerId:p.id,killer:p.name,weapon:1}]);
    assert.equal(arena.snapshot(death,p.id).players.find(row=>row.id===q.id).deaths,1);
    assert.equal(arena.clearOfTanks(p,wreck.x,wreck.z),false);
    arena.input(q.id,{t:'respawn',match:arena.match},death+RESPAWN_DELAY-1);
    arena.tick(death+RESPAWN_DELAY,.033);assert.equal(q.hp,0);
    arena.input(q.id,{t:'respawn',match:arena.match},death+RESPAWN_DELAY);
    arena.tick(death+RESPAWN_DELAY+1,.033);assert.equal(q.hp,100);
    assert.equal(arena.wrecks[0].id,wreck.id);
    assert.equal(arena.clearOfTanks(p,wreck.x,wreck.z),false);
    assert.equal(arena.projectile({owner:p.id,x:wreck.x-2,y:wreck.y+1.15,z:wreck.z,vx:95,vy:0,vz:0,weapon:0,speed:95,end:death+4500},
      death+4000,.033),false);
    assert.equal(arena.impacts.at(-1).wreck,wreck.id);
    arena.tick(death+WRECK_SOLID,.033);
    assert.equal(arena.clearOfTanks(p,wreck.x,wreck.z),true);
    assert.equal(arena.wrecks.length,1);
    arena.tick(death+WRECK_SOLID+WRECK_SINK,.033);assert.equal(arena.wrecks.length,0);
    const crash=death+WRECK_SOLID+WRECK_SINK+1;
    arena.damage(p,100,crash);
    assert.deepEqual(arena.snapshot(crash,q.id).killFeed,[{id:2,time:crash,victim:p.name,killerId:undefined,killer:undefined,weapon:undefined}]);
    assert.equal(arena.snapshot(crash+5400,q.id).killFeed.length,0);
  }}
];
