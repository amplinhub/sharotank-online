import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as THREE from 'three';
import {Arena} from '../../server/arena.mjs';
import {moveBattleTank,ramTanks} from '../../src/lib/battle-motion.js';
import {LocalMotion,predictedGrid} from '../../src/net/match-prediction.js';

const test=(name,run)=>({name,browser:false,run});
export const tests=[
  test('Таран — сектора брони, отскок, звук, скользящий удар и расходящиеся танки',()=>{
    for(const [h,loss] of [[Math.PI,5],[Math.PI/2,15],[0,20]]){
      const a=new Arena('ffa');a.join(0,'A',1);a.join(1,'B',2);
      const [p,q]=a.players.values();
      Object.assign(p,{x:40,z:40,vx:0,vz:10,h:0});
      Object.assign(q,{x:40,z:42.4,vx:0,vz:0,h});
      ramTanks(a,p,q,100);
      assert.equal(p.hp,95);assert.equal(q.hp,100-loss);
      assert.ok(q.vz>p.vz&&p.vz+q.vz===10);
      assert.equal(q.crash.m,6);assert.equal(p.crash.time,100);
      if(loss===15)assert.ok(Math.abs(q.rollV)>1);
      assert.equal(ramTanks(a,q,p,101),false);
      assert.equal(q.hp,100-loss);
      p.vx=5;p.vz=12;
      ramTanks(a,p,q,102);
      assert.ok(Math.abs(q.ramYaw)>.1);
      assert.equal(q.crash.time,100);
    }
  }),
  test('Прогноз тарана в обоих режимах не меняет снимок и броню',()=>{
    for(const mode of ['ffa','duel'])for(const incoming of [false,true]){
      const a=new Arena(mode);a.join(0,'A',1);a.join(1,'B',2);
      const [p,q]=a.players.values();
      a.map.cells.fill(0);a.map.height=()=>0;
      Object.assign(p,{x:40,z:40,y:0,h:0,yaw:0,vz:incoming?0:10,vx:0,ack:1});
      Object.assign(q,{x:40,z:40+(mode==='ffa'?2.45:5.12),y:0,h:Math.PI,vz:incoming?-10:0,vx:0});
      const s=a.snapshot(1,0),original=structuredClone(s),local=new LocalMotion();
      const map={size:160,contacts:()=>0,height:()=>0,meta:{water:[]}};
      local.accept(s,s.players[0],map);
      const view=local.frame({move:0,turn:0,yaw:0,range:24},.016);
      assert.ok(incoming?view.vz< -5:view.vz<4);
      assert.deepEqual(s,original);assert.equal(view.hp,100);
      const actor=incoming?q:p;
      moveBattleTank(a,actor,16,.016);
      assert.ok(Math.abs(p.vz-view.vz)<.1);
      assert.ok(p.hp<100&&q.hp<100);
    }
  }),
  test('Мышь удерживает кадр после прекращения наведения без изменения масштаба',()=>{
    const source=readFileSync(new URL('../../src/game/19-camera-hud.js',import.meta.url),'utf8');
    const camera=new THREE.PerspectiveCamera(36,16/9,.1,200);
    const env={camera,innerWidth:1600,innerHeight:900,REDUCED:false,shake:0,camPunch:0,
      camLook:new THREE.Vector3(),adaptive:true,zoomEase:0,lerp:THREE.MathUtils.lerp,TK:{x:40,z:40},AIM:{x:60,z:40}};
    const update=runInNewContext(source.slice(source.indexOf('function camUpdate'),source.indexOf('function resize'))+';camUpdate',env);
    const mouse={x:.4,y:0};
    update(5,1,0,0,mouse);
    const start=camera.position.clone();
    assert.ok(start.x>45);
    for(let i=0;i<120;i++)update(1/60,0,0,0,mouse);
    assert.ok(camera.position.distanceTo(start)<.001);
    assert.equal(camera.fov,36);
    update(5,1,0,0,mouse,1.2);
    assert.ok(Math.abs(start.y/camera.position.y-1.2)<1e-6);
    update(5,0,0,0,{x:-.4,y:.3},1.2);
    assert.ok(Math.abs(start.y/camera.position.y-1.2)<1e-6);
    assert.equal(camera.fov,36);
    update(5,1,0,1,null);
    assert.ok(camera.fov<36);
  }),
  test('Таран до получения ответа сервера, мягкая и твёрдая стена, 160 мс',()=>{
    for(const material of [3,32]){
      const a=new Arena('ffa');a.join(0,'Pilot',1);
      const m=a.map,p=a.players.get(0);
      m.cells.fill(0);m.height=()=>0;
      for(let x=150;x<=170;x++)for(let y=0;y<10;y++)m.cells[m.index(x,y,168)]=material;
      const original=m.cells.slice();
      Object.assign(p,{x:40,z:40,y:0,h:0,yaw:0,vz:10,vx:0,move:1});
      const map=predictedGrid({...m,height:m.height,get:(x,y,z)=>original[m.index(x,y,z)]||0,hardness:m.hardness,index:m.index});
      a.input(0,{t:'input',match:a.match,move:1,turn:0,yaw:0,range:24,seq:1},1);
      const s=a.snapshot(1,0),local=new LocalMotion();local.seq=1;
      local.accept(s,s.players[0],map);
      const input={move:1,turn:0,yaw:0,range:24};
      for(let i=1;i<=10;i++){
        const v=local.frame(input,.016);
        moveBattleTank(a,p,i*16,.016);
        assert.ok(Math.abs(v.z-p.z)<.001,JSON.stringify([material,i,v.z,p.z]));
      }
      assert.equal(original[m.index(160,4,168)],material);
      assert.equal(m.removed.length>0,material===3);
      local.accept(s,s.players[0],map);
      assert.ok(Math.abs(local.base.z-p.z)<.001);
    }
  })
];
