import assert from 'node:assert/strict';
import {client,toBoss} from '../harness.mjs';

export const tests=[{
  name:'Крот на телефоне — гусеницы и серия попаданий на стыке участков земли',
  async run(ctx){
    const c=await client({name:'high-krot',quality:'high',touch:true,w:390,h:684});
    ctx.clients.push(c);
    assert.equal((await toBoss(c,{mission:4,loc:'junk',side:'N'}))?.type,'krot');
    const result=await c.js(async()=>{
      const d=window.__dbg,e=d.ENEMIES.find(e=>e.boss);
      Object.assign(d.TK,{x:80,z:69,hp:99999});
      Object.assign(e,{x:80,z:56,h:0,vx:0,vz:0,st:'dig',dig:0,
        digP:{x:80,z:56},pile:{spot:true},stT:0,inv:true});
      const ids=[7+5*16,8+5*16,7+6*16,8+6*16];
      const before=ids.map(id=>d.GTILE[id].geometry);
      const height=d.groundH(80,60);
      d.explode(80,60);d.explode(80,60);
      const sync=d.groundH(80,60)<height&&ids.every((id,i)=>d.GTILE[id].geometry===before[i]);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      return {sync,changed:ids.every((id,i)=>d.GTILE[id].geometry!==before[i]),
        belts:e.trk.map(m=>m.isInstancedMesh&&m.count),err:e.errN||0};
    });
    assert.deepEqual(result,{sync:true,changed:true,belts:[30,30],err:0});
    await c.shot('dig');
  }
}];
