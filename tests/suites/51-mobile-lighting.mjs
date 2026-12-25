import assert from 'node:assert/strict';
import * as THREE from 'three';
import {MobileLighting,softShadows} from '../../src/lib/MobileLighting.js';

export const tests=[{
  name:'Четыре выборки тени, отбор живых фонарей, вспышки, лимит щитов и очистка',
  browser:false,
  async run(){
    const shader={fragmentShader:'#include <shadowmap_pars_fragment>'};
    softShadows(shader);
    assert.equal(shader.fragmentShader.match(/texture2DCompare\(shadowMap,shadowCoord.xy/g)?.length,4);
    assert.doesNotMatch(shader.fragmentShader,/float dx0 = - texelSize/);
    const scene=new THREE.Scene(),hemi=new THREE.HemisphereLight();
    const light=new MobileLighting(scene,hemi);
    const lamps=[11,2,7,3,1,6].map(x=>({x,y:2,z:0,r:4,col:'lamp',alive:true}));
    const flashes=[{t:.1,ml:.2,s:3,m:{visible:true,position:{x:1,y:0,z:2},material:{color:new THREE.Color(1,0,0)}}}];
    const update=()=>light.begin(.2,{x:0,z:0},10,lamps,{lamp:0xabcdef},flashes);
    update();
    assert.deepEqual(light.pos.slice(0,4).map(p=>p.x),[1,2,3,6]);
    assert.ok(Math.abs(light.colors[4].r-1.5)<1e-6);
    lamps[4].alive=false;flashes[0].t=0;
    update();
    assert.deepEqual(light.pos.slice(0,4).map(p=>p.x),[2,3,6,7]);
    assert.equal(light.colors[4].r,0);
    globalThis.matchMedia=()=>({matches:false});
    const {WaterEffects}=await import('../../src/lib/WaterEffects.js');
    delete globalThis.matchMedia;
    const water=new WaterEffects(scene,{clock:{value:0},radius:{value:10},center:{value:new THREE.Vector2()}},light);
    assert.equal(water.flow.flowTile.value.image.data.byteLength,16384);
    for(let i=0;i<20;i++)water.shield(0,0,0,2,0xffffff);
    water.finish();
    assert.equal(water.shells.count,10);
    assert.equal(scene.children.length,2);
    water.dispose();light.dispose();
    assert.equal(scene.children.length,0);
  }
}];
