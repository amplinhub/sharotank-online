import assert from 'node:assert/strict';
import {client} from '../harness.mjs';

export const tests=[{
  name:'Высокий пресет на телефоне и ПК, смена качества без сброса района',
  async run(ctx){
    for(const [w,h,touch] of [[390,844,true],[1080,566,false]]){
      const c=await client({name:touch?'high-phone':'high-desktop',w,h,touch,quality:'high'});
      ctx.clients.push(c);
      await c.shot('camp');
      await c.js(()=>__dbg.goLocation('west','E'));
      assert.ok(await c.until(()=>__dbg.LOC==='west'&&!__dbg.transit,null,{timeout:60000}));
      const result=await c.js(()=>{
        const d=window.__dbg,vs=d.VS;
        const center=40;
        d.crater(center,center);
        const height=d.groundH(center,center);
        const enemies=d.ENEMIES.slice(),hp=d.TK.hp;
        const active=()=>d.GTILE.every(m=>!!m.geometry.getAttribute('surfaceDetail'));
        const levels=[];
        for(const q of ['low','med','high']){
          document.querySelector('#qseg [data-q='+q+']').click();
          levels.push([d.Q,active(),d.VS===vs,height===d.groundH(center,center),d.TK.hp===hp,
            enemies.every((e,i)=>d.ENEMIES[i]===e)]);
        }
        return {levels,height,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      assert.ok(result.height<0);
      assert.deepEqual(result.levels,['low','med','high'].map(q=>[q,q==='high',true,true,true,true]));
      assert.equal(result.overflow,false);
      await c.wait(450);
      await c.shot('district');
    }
  }
}];
