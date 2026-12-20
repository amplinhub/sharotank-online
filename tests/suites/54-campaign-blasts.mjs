import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {client} from '../harness.mjs';

export const tests=[
  {name:'hangar visit gates the second mission and persists after exit', async run(ctx){
    const a=await client({name:'hangar-route'});
    ctx.clients.push(a);
    await a.js(()=>{
      __dbg.MS.i=0; __dbg.MS.active=true;
      __dbg.forceWin();
      __dbg.TK.x=65.5; __dbg.TK.z=35;
    });
    assert(await a.until(()=>!document.querySelector('#obj').hidden&&document.querySelector('#obj').textContent.includes('Заезжай в ангар')));
    assert(await a.js(()=>document.querySelector('#mcard').hidden&&__dbg.cloudNow().g.ms.camp.hangarTraining===1));
    await a.js(()=>{ __dbg.TK.x=15; __dbg.TK.z=21; });
    assert(await a.until(()=>__dbg.GAR.open));
    assert.equal(await a.js(()=>__dbg.MS.camp.hangarTraining),1);
    await a.js(()=>__dbg.closeGarage());
    assert(await a.until(()=>!__dbg.GAR.open&&JSON.parse(localStorage.getItem('sharotank-5tl-v3')).ms.camp.hangarTraining===2));
    await a.js(()=>{ __dbg.TK.x=65.5; __dbg.TK.z=35; });
    assert(await a.until(()=>!document.querySelector('#mcard').hidden&&document.querySelector('#mcTitle').textContent==='Последний состав'));
  }},
  {name:'grasshopper clears the hull in a jump and is rammed at ground level', async run(ctx){
    const a=await client({name:'grasshopper-ram'});
    ctx.clients.push(a);
    await a.js(()=>__dbg.goLocation('nw','N'));
    assert(await a.until(()=>__dbg.LOC_ID==='nw'&&!__dbg.transit));
    const result=await a.js(()=>{
      const D=__dbg;
      for(const robot of [...D.ENEMIES]) D.eRemove(robot);
      const e=D.spawnEnemy('jian',40,60,{});
      e.ramCD=0;
      const input={throttle:1,steer:0,hb:false,joy:null,fire:false};
      const ram=()=>{
        Object.assign(D.TK,{x:e.x,y:0,z:e.z-1.7,h:0,vx:0,vz:9,vF:9,prevVF:9,pitch:0,roll:0,steer:0,jyaw:0});
        D.tankStep(1/60,input);
        return e.hp;
      };
      e.state='jump'; e.yOv=6;
      for(const leg of e.legs) leg.foot.y=4.6;
      const hp=e.hp, midair=ram();
      e.state='chase'; e.yOv=null;
      return {hp,midair,ground:ram()};
    });
    assert.equal(result.midair,result.hp);
    assert(result.ground<result.hp,JSON.stringify(result));
  }},
  {name:'lamp makes two lateral steps, skips a blocked path, and rolls once per approach', async run(ctx){
    const a=await client({name:'lamp-sidestep'});
    ctx.clients.push(a);
    await a.js(()=>__dbg.goLocation('nw','N'));
    assert(await a.until(()=>__dbg.LOC_ID==='nw'&&!__dbg.transit));
    const result=await a.js(()=>{
      const D=__dbg;
      for(const robot of [...D.ENEMIES]) D.eRemove(robot);
      const e=D.spawnEnemy('lamp',40,60,{h:0});
      Object.assign(D.TK,{x:e.x,z:e.z-8,vx:0,vz:9});
      let rolls=0;
      D.lampTryDodge(e,()=>{ rolls++; return .3; });
      D.lampTryDodge(e,()=>{ rolls++; return 0; });
      const declined=e.state!=='sidestep';
      const blockers=[];
      for(const side of [-1,1]) blockers.push(D.spawnEnemy('jian',e.x+side*2.2,e.z,{h:0}));
      e.dodgeApproach=false;
      D.lampTryDodge(e,()=>0);
      const blocked=e.state!=='sidestep';
      for(const robot of blockers) D.eRemove(robot);
      e.dodgeApproach=false;
      D.lampTryDodge(e,()=>.29);
      if(e.state!=='sidestep') return {rolls,declined,blocked};
      const x=e.x,z=e.z;
      e.t=.32; D.lampSidestep(e,.32);
      const first=Math.abs(e.x-x);
      e.t=.64; D.lampSidestep(e,.32);
      return {rolls,declined,blocked,first,second:Math.abs(e.x-x),dz:e.z-z,state:e.state};
    });
    assert.equal(result.rolls,1);
    assert(result.declined&&result.blocked,JSON.stringify(result));
    assert(Math.abs(result.first-1.65)<.01&&Math.abs(result.second-3.3)<.01,JSON.stringify(result));
    assert.equal(result.dz,0);
    assert.equal(result.state,'cool');
  }},
  {name:'cemetery mounds mirror the grave plots and river arches leave the channel open', async run(ctx){
    const a=await client({name:'campaign-maps'});
    ctx.clients.push(a);
    await a.js(()=>__dbg.goLocation('cem','E'));
    assert(await a.until(()=>__dbg.LOC_ID==='cem'&&!__dbg.transit));
    const ground=await a.js(()=>{
      const {groundH}=__dbg;
      return [groundH(33,17.9),groundH(33,142.1),groundH(50,22)];
    });
    assert(ground[0]>.12&&ground[0]<=.24&&Math.abs(ground[0]-ground[1])<.001,JSON.stringify(ground));
    assert.equal(ground[2],0);

    await a.js(()=>__dbg.goLocation('east','W'));
    assert(await a.until(()=>__dbg.LOC_ID==='east'&&!__dbg.transit));
    const water=await a.js(()=>{
      const {get,groundH,VS}=__dbg;
      const voxel=(x,y,z)=>get(Math.floor(x/VS),Math.floor(y/VS),Math.floor(z/VS));
      const crossings=[[30,55],[61,16],[61,70]];
      const clear=crossings.every(([x,z])=>groundH(x,z)<0&&
        [2.8,3.4,4,4.6,5.2].every(y=>!voxel(x,y,z)));
      const roof=[4.1,4.5,4.9,5.1].some(y=>voxel(30,y,51.4));
      const pillars=[27.95,32.05].every(x=>voxel(x,1.8,51.4));
      return {clear,roof,pillars};
    });
    assert(water.clear&&water.roof&&water.pillars,JSON.stringify(water));
  }},
  {name:'pooled blasts render fire and air distortion with depth occlusion and a conditional half-size capture', async run(ctx){
    const a=await client({name:'blast-depth',start:false});
    ctx.clients.push(a);
    const source=await readFile(new URL('../../src/lib/blast-effects.js',import.meta.url),'utf8');
    const result=await a.js(async code=>{
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      const {createBlastEffects}=await import(url);
      URL.revokeObjectURL(url);

      const r=new THREE.WebGLRenderer({preserveDrawingBuffer:true});
      r.setSize(192,160);
      const scene=new THREE.Scene();
      scene.background=new THREE.Color(0x161a21);
      const camera=new THREE.OrthographicCamera(-5,5,4,-4,0.1,30);
      camera.position.z=14;
      const wall=new THREE.Mesh(new THREE.PlaneGeometry(5,8),new THREE.MeshBasicMaterial({color:0x306a54}));
      wall.position.set(-2.5,0,5);
      scene.add(wall);
      for(let i=0;i<16;i++){
        const stripe=new THREE.Mesh(new THREE.PlaneGeometry(.18,8),new THREE.MeshBasicMaterial({color:0xd3e4ff}));
        stripe.position.x=i*.28;
        stripe.position.z=-6;
        scene.add(stripe);
      }
      const effects=createBlastEffects(THREE,r,scene);
      const gl=r.getContext();
      const calls=[];
      const blit=gl.blitFramebuffer?.bind(gl);
      if(blit)gl.blitFramebuffer=(...args)=>{calls.push(['copy',args[6],args[7]]);blit(...args);};
      let sampleMain=false, beforeWave;
      const original=r.render.bind(r);
      r.render=(world,cam)=>{
        const target=r.getRenderTarget();
        calls.push(target?[target.width,target.height]:null);
        original(world,cam);
        if(sampleMain&&world===scene&&!target) beforeWave=pixels();
      };
      function pixels(){
        const data=new Uint8Array(192*160*4);
        gl.readPixels(0,0,192,160,gl.RGBA,gl.UNSIGNED_BYTE,data);
        return data;
      }
      effects.render(camera,0);
      const idle=calls.splice(0), normal=pixels();
      effects.spawn(0,0,0,1);
      effects.spawn(.7,0,0,1);
      sampleMain=true;
      effects.render(camera,.12);
      sampleMain=false;
      const active=calls.splice(0), frame=pixels();
      const plume=scene.children.find(o=>o.geometry?.isInstancedBufferGeometry);
      const instances=plume.geometry.instanceCount;
      let frontChanged=0, behindChanged=0, refracted=0, hot=0;
      for(let y=0;y<160;y++) for(let x=0;x<192;x++){
        const i=(y*192+x)*4;
        if(x>95&&Math.abs(beforeWave[i]-frame[i])>5) refracted++;
        if(frame[i]>190&&frame[i]>frame[i+2]+15) hot++;
        if(normal[i]===frame[i]&&normal[i+1]===frame[i+1]&&normal[i+2]===frame[i+2]) continue;
        if(x<95) frontChanged++; else behindChanged++;
      }
      effects.render(camera,.5);
      const smoke=calls.splice(0), smokeVisible=plume.visible;
      effects.clear();
      effects.spawn(100,0,0,1);
      effects.render(camera,.1);
      const offscreen=calls.splice(0);
      r.dispose(); r.forceContextLoss();
      return {idle,active,smoke,smokeVisible,offscreen,instances,frontChanged,behindChanged,refracted,hot};
    },source);
    assert.deepEqual(result.idle,[null]);
    assert.deepEqual(result.active,[null,['copy',96,80],null]);
    assert.deepEqual(result.smoke,[null]);
    assert(result.smokeVisible);
    assert.deepEqual(result.offscreen,[null]);
    assert.equal(result.instances,16);
    assert.equal(result.frontChanged,0);
    assert(result.behindChanged>400&&result.refracted>20&&result.hot>5,JSON.stringify(result));
  }},
];
