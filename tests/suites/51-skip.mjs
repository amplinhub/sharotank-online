import assert from 'node:assert/strict';
import {Arena} from '../../server/arena.mjs';
import {skipGround} from '../../src/lib/feel.js';

export const tests=[
  {name:'Игла — один отскок от сухой земли, без потери остатка шага',browser:false,run(){
    assert.ok(skipGround(-.05,()=>0));
    for(const v of [0,.02,-.18])assert.ok(!skipGround(v,()=>0));
    assert.ok(!skipGround(-.05,()=>.99));
    const a=new Arena('duel');
    a.map.cells.fill(0);a.map.height=()=>0;
    const shot={id:'r',x:40,y:.2,z:40,vx:0,vy:-10,vz:200,weapon:1,end:3000};
    const initial={...shot},random=Math.random;
    try{
      Math.random=()=>0;
      assert.ok(a.projectile(shot,1,.04));
      assert.equal(a.impacts[0].kind,'skip');assert.equal(a.beams.length,2);
      assert.notEqual(a.beams[0].id,a.beams[1].id);
      assert.ok(Math.abs(shot.z-48)<.001&&shot.y>.2&&shot.vy>0);
      assert.ok(!a.projectile({...initial,skipped:true},1,.04));
      a.map.meta={...a.map.meta,water:[[35,35,55,55]]};
      assert.ok(!a.projectile({...initial},1,.04));
      assert.equal(a.impacts.filter(e=>e.kind==='skip').length,1);
    }finally{Math.random=random;}
  }},
  {name:'Только удар противника оставляет маркер урона',browser:false,run(){
    const a=new Arena('ffa');a.join('a','А',0);a.join('b','Б',0);
    const [p,q]=a.players.values(),hit={x:1,z:0,weapon:0};
    a.damage(p,4,1);a.damage(p,4,2,p,hit);
    assert.equal(p.hp,92);assert.equal(p.hitAt,null);assert.equal(p.hits.length,0);
    a.damage(p,4,3,q,hit);
    assert.equal(p.hitAt,3);assert.equal(p.hits.length,1);
  }}
];
