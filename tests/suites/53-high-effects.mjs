import assert from 'node:assert/strict';
import {client} from '../harness.mjs';

export const tests=[{
  name:'Вода, щит и тени на высоком качестве, удаление ресурсов и повторное включение',
  async run(ctx){
    const c=await client({name:'high-effects',w:390,h:844,touch:true,quality:'high'});
    ctx.clients.push(c);
    await c.js(()=>{
      __dbg.selectTank('krep');
      __dbg.goLocation('east','W',{x:56,z:41,h:0});
    });
    assert.ok(await c.until(()=>__dbg.LOC==='east'&&!__dbg.transit,null,{timeout:60000}));
    await c.js(()=>__dbg.shieldToggle());
    assert.ok(await c.until(()=>__dbg.detail.waterFx.shells.count===1));
    await c.shot('canal');
    const result=await c.js(()=>{
      const d=__dbg,{lightingFx,particleFx,waterFx}=d.detail;
      const resources=[lightingFx.beams,waterFx.shells,particleFx.tracks,particleFx.sparks];
      const size=d.sun.shadow.mapSize.x;
      const area=d.scene.children.filter(m=>m.userData.water).length;
      const beams=lightingFx.beams.count;
      document.querySelector('#qseg [data-q=med]').click();
      const cleared=Object.values(d.detail).every(v=>!v)&&resources.every(m=>!m.parent);
      document.querySelector('#qseg [data-q=high]').click();
      return {size,area,beams,cleared,active:d.SHD.on};
    });
    assert.equal(result.size,512);
    assert.equal(result.area,4);
    assert.ok(result.beams>0);
    assert.ok(result.cleared&&result.active);
    assert.ok(await c.until(()=>__dbg.detail.waterFx.shells.count===1));
    await c.js(()=>__dbg.goLocation('auto','W',{x:55,z:34,h:Math.PI}));
    assert.ok(await c.until(()=>__dbg.LOC==='auto'&&!__dbg.transit,null,{timeout:60000}));
    await c.shot('puddle');
  }
}];
