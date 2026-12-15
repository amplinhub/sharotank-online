import {client} from '../harness.mjs';
import assert from 'node:assert/strict';

export const tests=[
  {name:'Таран кузова, падение фонаря, вода и контур прицела',timeout:120,async run(ctx){
    const c=await client({name:'voxel',w:412,h:842,touch:true,quality:'med'});ctx.clients.push(c);
    await c.js(()=>__dbg.goLocation('auto','E'));
    assert.ok(await c.until(()=>__dbg.LOC==='auto'&&!__dbg.transit));
    const result=await c.js(()=>{
      const d=__dbg,t=d.TK,f=d.fixtures.find(f=>!f.jet);
      t.vx=7;t.vz=0;
      d.ram(Math.floor(f.x/d.VS),1,Math.floor(f.z/d.VS),10);
      const pole=d.rigids.find(r=>r.pole===f),direction=pole?.ang.z;
      const chips=d.DEB.n;
      for(let j=0;j<100;j++)d.rigidUpdate(.016);
      const broken=!d.rigids.includes(pole)&&d.DEB.n>chips;
      const cr=d.CARS.find(o=>o.big===1&&o.b[1]===0);
      let z=cr.z-3.1;
      while(cr.z-z<6&&d.tankContacts(cr.x,z,[],0))z-=.05;
      Object.assign(t,{x:cr.x,z,h:0,vx:0,vz:9,redFlash:0});d.ARM.flash=0;
      const old=d.carCount(cr),hp=t.hp;
      for(let i=0;i<16;i++)d.tankStep(1/60,{throttle:0,steer:0,hb:false,joy:null});
      const car=d.carCount(cr),blocked=t.z<cr.z&&!d.tankContacts(t.x,t.z,[]);
      const quiet=hp>t.hp&&!t.redFlash&&!d.ARM.flash;
      d.damage(3,1,0);
      const feedback=t.redFlash>0&&d.ARM.flash>0;
      d.proj.push({x:55,y:.2,z:31.8,vx:0,vy:-12,vz:0,w:d.WEAP[0],life:1,mesh:null});
      d.projUpdate(.03);
      const wave=d.waterRipples.some(r=>r.mesh.visible&&r.mesh.position.x===55);
      const ret=document.querySelector('#ret'),path=ret.querySelector('.aimShape .progress');
      const contours=['cn','rail','mg'].map(type=>{
        d.storyCross.update(.5,false,type,false,false,.3,.7,false);
        return path.getAttribute('d');
      });
      return {direction,broken,car,old,blocked,quiet,feedback,wave,contours,ring:!!ret.querySelector('.focusRing')};
    });
    assert.ok(result.direction<0&&result.broken);
    assert.ok(result.car>0&&result.car<result.old&&result.blocked);
    assert.ok(result.quiet&&result.feedback&&result.wave);
    assert.equal(new Set(result.contours).size,3);
    assert.equal(result.ring,false);
  }}
];
