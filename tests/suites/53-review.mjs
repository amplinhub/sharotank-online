import assert from 'node:assert/strict';
import {client} from '../harness.mjs';
export const tests=[
  {name:'Форма на телефоне сохраняет текст при ошибке и подтверждает успешную отправку',async run(ctx){
    const c=await client({name:'review',w:360,h:740,touch:true,start:false});ctx.clients.push(c);
    const p=c.page;
    for(const width of [320,360,412]){
      await p.setViewportSize({width,height:740});
      const menu=p.locator('#help .start');
      await menu.waitFor({state:'visible'});
      const box=await menu.boundingBox();
      assert.ok(box,'Главное меню скрыто при ширине '+width);
      assert.ok(Math.abs(box.x+box.width/2-width/2)<1);
      assert.ok(await p.locator('#help').evaluate(el=>el.scrollWidth===el.clientWidth));
    }
    await p.touchscreen.tap(4,340);
    await p.tap('#startSound');
    assert.equal(await p.getAttribute('#startSound','aria-pressed'),'false');
    assert.ok(await p.isVisible('#help'));
    await p.tap('#startSound');
    assert.equal(await p.getAttribute('#startSound','aria-pressed'),'true');
    await p.tap('#bReview');
    await p.fill('#reviewText','   ');assert.ok(await p.isDisabled('#reviewSend'));
    await p.fill('#reviewText','а'.repeat(205));assert.equal((await p.inputValue('#reviewText')).length,200);
    await p.fill('#reviewText','Город понравился!');
    await p.tap('#reviewSend');await p.waitForSelector('#reviewError:not(:empty)');
    assert.equal(await p.inputValue('#reviewText'),'Город понравился!');
    assert.ok(await p.isHidden('#reviewThanks'));
    await p.evaluate(()=>{
      window.SHT_NET_CFG.sheets='https://example.invalid/test';
      const orig=window.fetch;
      window.fetch=async(u,options)=>{
        if(!String(u).startsWith('https://example.invalid'))return orig(u,options);
        window.lastReview=[options.method,Object.fromEntries(options.body)];
        return {json:()=>({ok:true})};
      };
    });
    await p.tap('#reviewSend');await p.waitForSelector('#reviewThanks');
    const [method,body]=await c.js(()=>window.lastReview);
    assert.equal(method,'POST');assert.equal(body.text,'Город понравился!');
    assert.equal(body.a,'review');assert.ok(!body.pin);
    await p.tap('#reviewClose');await p.tap('#bReview');
    await p.fill('#reviewText','Отзыв');await p.tap('#reviewSend');
    assert.match(await p.textContent('#reviewError'),/минуту/);
    await p.tap('#reviewClose');assert.ok(await p.isVisible('#help'));
  }},
  {name:'Уличные гидранты и таран конца повёрнутой конструкции',async run(ctx){
    const c=await client({name:'rigid',quality:'med'});ctx.clients.push(c);
    await c.js(()=>__dbg.goLocation('west','E'));
    assert.ok(await c.until(()=>__dbg.LOC==='west'&&!__dbg.transit));
    const result=await c.js(()=>{
      const d=__dbg,v=d.VS,t=d.TK;
      const hydrants=d.fixtures.filter(f=>f.jet);
      const f=hydrants[0];
      d.explode(f.x,f.z);
      const jet=d.jets.length;
      const results=[];
      for(const h of [5,12]){
        const cells=[],n=Math.round(h/v),w=Math.round((h===5?.5:1.5)/v);
        for(let x=0;x<w;x++)for(let y=0;y<n;y++)for(let z=0;z<w;z++)cells.push(x,y,z,6);
        d.makeRigid(cells,[0,0,0],[w-1,n-1,w-1]);
        const r=d.rigids.at(-1);
        r.pos.set(40,w*v/2,40);r.vel.set(0,0,0);r.quat.setFromAxisAngle(r.ang.set(0,0,1),Math.PI/2);
        r.ang.set(0,0,0);
        const x=40+n*v/2-.45,z=40-w*v/2-1;
        Object.assign(t,{x,z,h:0,y:0,vx:0,vz:10});
        const hit=d.rigidRay(r,x,.2,z,0,0,1,4);
        const before=r.count,mass=r.mass;
        d.tankVsRigids(x,z,.033);
        results.push({mass,hit,before,count:r.count,tank:t.vz,body:r.vel.z});
        r.pos.x=15;
      }
      return {jet,results,count:hydrants.length};
    });
    assert.ok(result.count>=3&&result.jet>0,JSON.stringify(result));
    const [a,b]=result.results;
    assert.ok(a.mass<b.mass&&b.tank<1&&a.tank>b.tank&&b.body<a.body,JSON.stringify(result));
    assert.ok(b.hit<2&&b.count<b.before&&b.count>0);
  }}
];
