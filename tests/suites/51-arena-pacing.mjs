import assert from 'node:assert/strict';
import * as T from 'three';
import {Arena} from '../../server/arena.mjs';
import {MatchMotion} from '../../src/net/match-motion.js';
import {createPickups} from '../../src/net/pickups.js';
import {tankEffects} from '../../src/net/tank-fx.js';

const test=(name,run)=>({name,browser:false,run});
export const tests=[
  test('Дальность зрения бота одинакова для людей и других ботов',()=>{
    for(const mode of ['ffa','duel']){
      const room=new Arena(mode,undefined,true);
      room.join('p','Пилот',10);room.map.cells.fill(0);
      const [human,bot,other]=room.players.values();
      Object.assign(bot,{x:40,y:0,z:40,yaw:0});
      for(const q of [human,other]){
        Object.assign(q,{x:40,y:0,z:60,yaw:Math.PI});
        assert.equal(room.visible(bot,q,[]),true);
        q.z+=.01;
        assert.equal(room.visible(bot,q,[]),false);
        assert.equal(room.visible(q,bot,[]),q===human);
      }
    }
  }),
  test('Буфер сглаживает серию задержанных пакетов без перемотки и ограничивает прогноз',()=>{
    const m=new MatchMotion();
    const push=(time,at)=>m.push({match:'r',time,players:[],shots:[]},at);
    for(let i=0;i<8;i++)push(i*33,i*33);
    const a=m.time(310);
    push(264,326);
    const b=m.time(326);
    assert.ok(b>a&&b-a<=22);
    for(let i=9;i<=10;i++)push(i*33,331);
    const c=m.time(342);
    assert.ok(c>b&&c-b<=22);
    assert.equal(m.time(2000),330+65);
  }),
  test('Пять разных моделей вращаются, подбор расширяет кольцо, уход из поля зрения мгновенный',()=>{
    const scene=new T.Scene();
    const fx=createPickups({graphics:T,scene,groundH:()=>0});
    const items=['mega','shield','boost','repair','upgrade'].map((kind,x)=>({kind,x,z:0}));
    fx.update(items,[],1);
    assert.equal(scene.children.filter(m=>m.visible).length,10);
    const [model,ring]=scene.children,angle=model.rotation.y,y=model.position.y;
    fx.update(items,[],100);assert.notEqual(angle,model.rotation.y);assert.notEqual(y,model.position.y);
    fx.update([],[{x:0,z:0,pickup:{kind:'mega',time:120}}],265);
    assert.ok(model.visible&&ring.scale.x>1);assert.equal(scene.children[2].visible,false);
    fx.update([],[],500);assert.equal(model.visible,false);
    fx.dispose();assert.equal(scene.children.length,0);
  }),
  test('Дым идёт только в начале перегрева, при остывании свечение выключается',()=>{
    const tip=new T.Object3D(),root=new T.Group();root.add(tip);
    let n=0;
    const fx=tankEffects(T,{root,mgMuz:[tip],mg:root},()=>n++);
    fx.update({barrel:40},0);assert.equal(tip.children[0].material.opacity,.4);
    assert.equal(n,0);
    for(let t=100;t<=1200;t+=100)fx.update({barrel:-90},t);
    assert.equal(n,6);
    fx.update({},1500);assert.equal(tip.children[0].material.visible,false);
    fx.dispose();
  })
];
