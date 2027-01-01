import {sightRange} from '../lib/battle-rules.js';

// Small depth image projected from the gun pivot, only for partly covered tanks.
// Each texel stores forward distance along the projection axis, not ray length.
const W=40,H=24;
export function coverDepth(data,eye,axis,target,pilot,ray,bodyDepth){
  const d=axis.z,half=axis.w;
  for(let i=0;i<W;i++){
    const side=((i+.5)/W-.5)*2*half;
    const dx=axis.x*d+axis.y*side,dz=axis.y*d-axis.x*side;
    const yaw=Math.atan2(dx,dz),len=Math.hypot(dx,dz);
    const range=target.lit?d+5:Math.min(d+5,sightRange(pilot,yaw)*d/len);
    const limit=bodyDepth(yaw,range*len/d,target.id)*d/len;
    for(let j=0;j<H;j++){
      const dy=target.y+1.5-eye.y+((j+.5)/H-.5)*half*1.25;
      data[4*(i+W*j)]=ray(eye,dx/d,dy/d,dz/d,limit);
    }
  }
}

export function tankCover(T,tank){
  const data=new Float32Array(W*H*4);
  const texture=new T.DataTexture(data,W,H,T.RGBAFormat,T.FloatType);
  const eye=new T.Vector3(),axis=new T.Vector4(0,0,0,0),center={value:0};
  const owned=new Set(Object.values(tank.mats)),copies=new Map();
  function install(m){
    const compile=m.onBeforeCompile,key=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>key+'-tank-cover';
    m.onBeforeCompile=(sh,r)=>{
      compile.call(m,sh,r);
      Object.assign(sh.uniforms,{coverMap:{value:texture},coverEye:{value:eye},
        coverAxis:{value:axis},coverY:center});
      sh.vertexShader='varying vec3 coverPos;\n'+sh.vertexShader.replace('#include <project_vertex>',
        'coverPos=(modelMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
      sh.fragmentShader=`varying vec3 coverPos;
        uniform sampler2D coverMap;
        uniform vec3 coverEye;
        uniform vec4 coverAxis;
        uniform float coverY;
      `+sh.fragmentShader.replace('#include <clipping_planes_fragment>',`
        #include <clipping_planes_fragment>
        if(coverAxis.z>0.){
          vec3 rel=coverPos-coverEye;
          float forwardDist=dot(rel.xz,coverAxis.xy);
          vec2 offset=vec2(dot(rel.xz,vec2(coverAxis.y,-coverAxis.x)),rel.y)
            *coverAxis.z/max(.01,forwardDist);
          offset.y-=coverY;
          vec2 uvCover=.5+offset/(coverAxis.w*vec2(2.,1.25));
          if(forwardDist>texture2D(coverMap,uvCover).r+.005)discard;
        }`);
    };
  }
  tank.root.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material;
    if(!copies.has(m)){
      // Trim and outline materials are shared across tanks. Damage uniforms are per model.
      const copy=owned.has(m)?m:m.clone();
      install(copy);
      copies.set(m,copy);
    }
    o.material=copies.get(m);
  });
  let next=0,lastRevision=-1;
  return {
    update(pilot,target,world,depth,now){
      if(!pilot||!target.cover||pilot.id===target.id){
        axis.z=0;next=0;return;
      }
      if(now<next&&lastRevision===world.coverRevision)return;
      lastRevision=world.coverRevision;next=now+48;
      eye.set(pilot.x,world.sightHeight(pilot),pilot.z);
      const dx=target.x-eye.x,dz=target.z-eye.z,d=Math.hypot(dx,dz);
      if(d<.01){axis.z=0;return;}
      axis.set(dx/d,dz/d,d,d<6?4.8:3.3);
      center.value=target.y+1.5-eye.y;
      coverDepth(data,eye,axis,target,pilot,world.coverRay,
        (a,r,id)=>depth(pilot,a,r,id,undefined,true));
      texture.needsUpdate=true;
    },
    dispose(){
      texture.dispose();
      for(const [m,c] of copies)if(m!==c)c.dispose();
    }
  };
}
