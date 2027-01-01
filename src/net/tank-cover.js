import {sightRange} from '../lib/battle-rules.js';

// Small depth image projected from the gun pivot, only for partly covered tanks.
// Each texel stores forward distance along the projection axis, not ray length.
const W=40,H=24;
// Walk a vertical fan of rays in one XZ traversal. Project occupied cells
// onto the rows they intercept, retaining the nearest entry for each row.
export function coverDepth(data,eye,axis,target,pilot,map,bodyDepth){
  const d=axis.z,half=axis.w,step=map.step,nx=map.nx,nz=map.nz;
  const stride=nx*nz;
  const pitch=half*1.25/H/d,base=(target.y+1.5-eye.y)/d-(H-1)*.5*pitch;
  const top=base+(H-1)*pitch;
  for(let i=0;i<W;i++){
    const side=((i+.5)/W-.5)*2*half/d;
    const dx=axis.x+axis.y*side,dz=axis.y-axis.x*side;
    const yaw=Math.atan2(dx,dz),len=Math.hypot(dx,dz);
    const range=target.lit?d+5:Math.min(d+5,sightRange(pilot,yaw)/len);
    const limit=bodyDepth(yaw,range*len,target.id)/len;
    for(let j=0;j<H;j++)data[4*(i+W*j)]=limit;
    let x=Math.floor(eye.x/step),z=Math.floor(eye.z/step);
    const sx=dx>0?1:-1,sz=dz>0?1:-1;
    const tx=dx?Math.abs(step/dx):Infinity,tz=dz?Math.abs(step/dz):Infinity;
    let ax=dx?((x+(dx>0?1:0))*step-eye.x)/dx:Infinity;
    let az=dz?((z+(dz>0?1:0))*step-eye.z)/dz:Infinity;
    let start=0,remaining=H;
    while(start<limit&&remaining&&x>=0&&z>=0&&x<nx&&z<nz){
      const end=Math.min(ax,az,limit);
      const low=Math.max(0,Math.floor((eye.y+base*(base<0?end:start))/step));
      const high=Math.min(map.ny-1,Math.floor((eye.y+top*(top>0?end:start))/step));
      for(let y=low;y<=high;y++){
        if(!map.cells[x+z*nx+y*stride])continue;
        const bottom=y*step-eye.y,roof=bottom+step;
        const first=bottom<0&&start<=0?0:Math.max(0,Math.ceil((bottom/(bottom<0?start:end)-base)/pitch));
        const last=roof>0&&start<=0?H-1:Math.min(H-1,Math.floor((roof/(roof>0?start:end)-base)/pitch));
        for(let j=first;j<=last;j++){
          const idx=4*(i+W*j);
          if(data[idx]<start)continue;
          const slope=base+j*pitch;
          const entry=Math.max(start,slope===0?0:(slope>0?bottom:roof)/slope);
          if(entry<data[idx]){
            if(data[idx]===Math.fround(limit))remaining--;
            data[idx]=entry;
          }
        }
      }
      start=end;
      if(ax<az){x+=sx;ax+=tx;}else{z+=sz;az+=tz;}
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
      coverDepth(data,eye,axis,target,pilot,world.coverGrid,
        (a,r,id)=>depth(pilot,a,r,id,undefined,true));
      texture.needsUpdate=true;
    },
    dispose(){
      texture.dispose();
      for(const [m,c] of copies)if(m!==c)c.dispose();
    }
  };
}
