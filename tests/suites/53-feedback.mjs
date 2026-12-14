import {client} from '../harness.mjs';
import assert from 'node:assert/strict';
export const tests=[
  {name:'управление камерой, контур новой детали и струя от сбитого гидранта',timeout:130,async run(ctx){
    const c=await client({name:'feedback',w:680,h:420,quality:'med'});ctx.clients.push(c);
    assert.equal(await c.js(()=>{
      const b=document.querySelector('#trMenu .camToggle');b.click();
      const off=localStorage.getItem('dynamic-camera');b.click();
      __dbg.ST.scrap=10000;__dbg.openGarage('gar');return off;
    }),'off');
    assert.ok(await c.until(()=>__dbg.GAR.open));
    const count=await c.js(()=>{
      document.querySelector('#gpanel [data-buy]:enabled')?.click();
      return __dbg.GAR.install?.lines.length;
    });
    assert.ok(count>0,'missing part contour');
    assert.ok(await c.until(()=>!__dbg.GAR.install));
    await c.js(()=>__dbg.closeGarage());await c.wait(1100);
    await c.js(()=>__dbg.goLocation('auto','E'));
    assert.ok(await c.until(()=>!__dbg.transit&&__dbg.LOC==='auto'));
    const check=await c.js(()=>{
      const d=__dbg,p=d.fixtures.find(f=>f.jet),l=d.fixtures.find(f=>!f.jet);
      for(const f of [p,l])d.ram(Math.floor(f.x/d.VS),1,Math.floor(f.z/d.VS),10);
      return [d.jets.length,d.arcsFX.length];
    });
    assert.deepEqual(check,[1,1]);
    await c.wait(600);
  }}
];
