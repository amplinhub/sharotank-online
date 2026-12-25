import assert from 'node:assert/strict';
import * as THREE from 'three';

export const tests=[{
  name:'Рельеф, материалы, границы тайлов, срок жизни следов и остывание Иглы',
  browser:false,
  async run(){
    globalThis.matchMedia=()=>({matches:false});
    const {VoxelWorldGen,crackDepth}=await import('../../src/lib/VoxelWorldGen.js');
    const {ProceduralMaterials}=await import('../../src/lib/ProceduralMaterials.js');
    delete globalThis.matchMedia;
    const map=new VoxelWorldGen();
    map.reset(160,.5);
    map.paint([{a0:0,a1:80,b0:35,b1:45,v:true}],[]);
    const weight=(x,z)=>4*(z*2*161+x*2);
    assert.equal(map.weights[weight(40,30)],255);
    assert.equal(map.weights[weight(34,30)+2],255);
    assert.equal(map.weights[weight(20,30)+1],255);
    assert.ok(crackDepth(0,0)>0);
    const center=weight(40,30);
    map.scar(40,30,2,true,0);
    assert.equal(map.weights[center+3],255);
    assert.ok(map.dents[center/4]<0);
    const vertices=[];
    for(const offset of [35,45]){
      const g=new THREE.PlaneGeometry(10,10,20,20).rotateX(-Math.PI/2).translate(offset,0,30);
      g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(1),3));
      const rgb=map.displace(g);
      assert.equal(rgb.length,441*4);
      const edge=[];
      for(let i=0;i<441;i++){
        const y=g.attributes.position.getY(i);
        assert.ok(Math.abs(y)<=.030001);
        if(g.attributes.position.getX(i)===40)edge.push(y);
        assert.ok(Number.isFinite(g.attributes.normal.getY(i)));
      }
      vertices.push(edge);
    }
    assert.equal(vertices[0].length,21);
    assert.deepEqual(vertices[0],vertices[1]);
    map.expire(29.99,()=>assert.fail('early expiry'));
    map.expire(30,()=>{});
    assert.equal(map.weights[center+3],0);
    assert.equal(map.dents[center/4],0);
    map.tree(34,17,2.4,1.8,2,.25);
    const tree=[...map.wood];
    assert.ok(tree.length>20&&map.tips.size>4);
    map.reset(160,.5);
    map.tree(34,17,2.4,1.8,2,.25);
    assert.deepEqual([...map.wood],tree);
    const m=new ProceduralMaterials();
    m.hit(2,3,4);
    const eye={x:5,z:8};
    m.tick(.75,eye,false);assert.equal(m.thermal[0].w,.5);
    m.tick(.75,eye,false);assert.equal(m.thermal[0].w,0);
    for(let i=0;i<32;i++)m.tick(1/30,eye,true);
    assert.ok(m.radius.value<44);
    m.dispose();
  }
}];
