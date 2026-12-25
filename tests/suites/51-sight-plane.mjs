import assert from 'node:assert/strict';
import {writeSightRay} from '../../src/lib/SightMask.js';
export const tests=[{name:'Плоскость стены при скользящем угле и приоритет перекрывающего танка',browser:false,run(){
  const data=new Float32Array(4);
  let stripes=0;
  for(let i=0;i<2800;i++){
    const x=i*.01,z=2.6,step=2*Math.PI/768;
    const a=(Math.floor(Math.atan2(x,z)/step)+.5)*step;
    const t=z/Math.cos(a);
    if(Math.hypot(x,z)>t+.12)stripes++;
    writeSightRay(data,0,51,t,t,0,t*Math.cos(a));
    assert.ok(Math.abs(z-data[3])<1e-5);
    assert.ok(z+.25-data[3]>.105);
  }
  assert.ok(stripes>500);
  writeSightRay(data,0,51,4,8,3,0);
  assert.deepEqual([...data],[4,51,0,0]);
}}];
