import assert from 'node:assert/strict';
import * as THREE from 'three';

export const tests=[{
  name:'Неподвижные обломки, повторное использование ячеек, исчезновение и уплотнение',
  browser:false,
  async run(){
    const globals={THREE:globalThis.THREE,matchMedia:globalThis.matchMedia};
    globalThis.THREE=THREE;
    globalThis.matchMedia=()=>({matches:false});
    try{
      const {DEB:d,debSpawn,debInit,debUpdate,bindParticles}=await import('../../src/lib/particles.js');
      const marks=[];
      bindParticles({scene:new THREE.Scene(),groundH:()=>0,inWater:()=>false,get:()=>0,
        VS:()=>.25,poolGeo:new THREE.PlaneGeometry(),TEX_SOFT:null,addMark:m=>marks.push(m)});
      debInit(2);
      const add=(x,r)=>debSpawn(x,.1,3,0,0,0,r,.5,.5,.2);
      add(1,1);add(2,0);
      debUpdate(.016);
      const matrix=d.mesh.instanceMatrix,color=d.mesh.instanceColor;
      const versions=()=>[matrix.version,color.version];
      const first=versions();
      assert.deepEqual([...d.rest],[1,1]);
      debUpdate(.016);
      assert.deepEqual(versions(),first);
      add(9,.75);
      debUpdate(.016);
      assert.equal(matrix.array[28],9);
      assert.equal(color.array[3],.75);
      d.life[0]=.001;
      debUpdate(.016);
      assert.equal(marks[0].x,1);
      assert.equal(d.mesh.count,1);
      assert.equal(matrix.array[12],9);
      assert.equal(color.array[0],.75);
      assert.equal(matrix.updateRange.count,16);
      const v=versions();
      d.life[0]=.5;
      debUpdate(.016);
      assert.deepEqual(versions(),[v[0]+1,v[1]]);
      debUpdate(.6);
      assert.equal(d.mesh.count,0);
      assert.equal(marks.length,2);
    }finally{
      for(const [k,v] of Object.entries(globals)){
        if(v===undefined)delete globalThis[k];else globalThis[k]=v;
      }
    }
  }
},{
  name:'Обновление и исчезновение следа без повторной сборки рельефа',
  browser:false,
  async run(){
    globalThis.matchMedia=()=>({matches:false});
    const {VoxelWorldGen}=await import('../../src/lib/VoxelWorldGen.js');
    delete globalThis.matchMedia;
    const map=new VoxelWorldGen();
    map.reset(20,.5);map.paint([],[]);
    const g=new THREE.PlaneGeometry(10,10,20,20).rotateX(-Math.PI/2).translate(5,0,5);
    g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(441*3).fill(1),3));
    const a=new THREE.BufferAttribute(map.displace(g),4,true);
    g.setAttribute('surfaceDetail',a);
    const pos=g.attributes.position.array.slice();
    map.scar(5,5,1,false,0);
    map.refreshScar(g);
    assert.equal(a.array[220*4+3],255);
    assert.equal(a.version,1);
    map.refreshScar(g);
    assert.equal(a.version,1);
    map.expire(30,()=>{});
    map.refreshScar(g);
    assert.equal(a.array[220*4+3],0);
    assert.deepEqual(g.attributes.position.array,pos);
  }
}];
