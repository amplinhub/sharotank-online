const PUFF_COUNT = 64;
const WAVE_COUNT = 8;
const WAVE_TIME = 0.44;

const puffVertex = /* glsl */ `
attribute vec4 pose;
attribute vec3 life;
varying vec2 local;
varying vec2 phase;
void main(){
  local=position.xy;
  phase=life.yz;
  vec4 center=modelViewMatrix*vec4(pose.xyz,1.0);
  float c=cos(life.x),s=sin(life.x);
  center.xy+=pose.w*mat2(c,s,-s,c)*local;
  gl_Position=projectionMatrix*center;
}`;

const puffFragment = /* glsl */ `
varying vec2 local;
varying vec2 phase;
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*0.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
    mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
void main(){
  float r=length(local), t=phase.x;
  if(r>1.0) discard;
  vec2 p=local+vec2(phase.y,-t*0.65);
  float coarse=noise(p*3.7+vec2(t*1.9,0.0));
  float fine=noise(p*9.4-coarse*0.8);
  float density=0.76-r+(coarse-0.5)*0.55+(fine-0.5)*0.17;
  float dissolve=smoothstep(0.48,1.0,t);
  density-=dissolve*(0.23+(1.0-fine)*0.47);
  float alpha=smoothstep(-0.02,0.13,density)*(1.0-smoothstep(0.72,1.0,t));
  if(alpha<0.01) discard;

  float heat=1.18-t*3.45-r*0.66+(coarse-0.5)*0.38;
  vec3 graphite=mix(vec3(0.068,0.064,0.073),vec3(0.24,0.229,0.233),
    clamp(density*0.82+coarse*0.32,0.0,1.0));
  vec3 orange=mix(vec3(0.90,0.15,0.025),vec3(1.0,0.58,0.15),smoothstep(0.18,0.72,heat));
  vec3 flame=mix(orange,vec3(1.0,0.986,0.82),smoothstep(0.68,1.04,heat));
  gl_FragColor=vec4(mix(graphite,flame,smoothstep(0.03,0.46,heat)),alpha*0.89);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`;

const waveVertex = /* glsl */ `
varying vec3 surface;
varying vec3 eye;
void main(){
  vec4 view=modelViewMatrix*vec4(position,1.0);
  eye=view.xyz;
  surface=normalMatrix*normal;
  gl_Position=projectionMatrix*view;
}`;

const waveFragment = /* glsl */ `
uniform sampler2D background;
uniform vec2 frameSize;
uniform float fade;
varying vec3 surface;
varying vec3 eye;
void main(){
  vec3 n=normalize(surface);
  float facing=dot(n,normalize(-eye));
  float rim=smoothstep(0.035,0.21,facing)*(1.0-smoothstep(0.21,0.59,facing));
  if(rim<0.006) discard;
  vec2 uv=gl_FragCoord.xy/frameSize;
  vec2 bend=n.xy*rim*fade*0.016;
  vec3 color=vec3(texture2D(background,uv+bend*1.13).r,
    texture2D(background,uv+bend).g,texture2D(background,uv+bend*0.86).b);
  gl_FragColor=vec4(color,rim*fade*0.78);
  #include <encodings_fragment>
}`;

export function createBlastEffects(THREE, renderer, scene) {
  const puffs=Array.from({length:PUFF_COUNT},()=>({end:0}));
  const pose=new THREE.InstancedBufferAttribute(new Float32Array(PUFF_COUNT*4),4).setUsage(THREE.DynamicDrawUsage);
  const life=new THREE.InstancedBufferAttribute(new Float32Array(PUFF_COUNT*3),3).setUsage(THREE.DynamicDrawUsage);
  const quad=new THREE.PlaneGeometry(2,2);
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.copy(quad);
  quad.dispose();
  geometry.setAttribute('pose',pose);
  geometry.setAttribute('life',life);
  const plume=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    vertexShader:puffVertex,fragmentShader:puffFragment,
    transparent:true,depthTest:true,depthWrite:false,
  }));
  plume.frustumCulled=false;
  plume.renderOrder=6;
  plume.visible=false;
  scene.add(plume);

  const waveScene=new THREE.Scene();
  const sphere=new THREE.SphereGeometry(1,20,12);
  const capture=new THREE.WebGLRenderTarget(1,1,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
  const gl=renderer.getContext();
  // Multisampled buffers cannot resolve and shrink in a single WebGL blit.
  const canBlit=renderer.capabilities.isWebGL2&&!gl.getContextAttributes()?.antialias;
  const frameSize=new THREE.Vector2();
  const waves=Array.from({length:WAVE_COUNT},()=>{
    const mesh=new THREE.Mesh(sphere,new THREE.ShaderMaterial({
      vertexShader:waveVertex,fragmentShader:canBlit
        ?waveFragment.replace('#include <encodings_fragment>',''):waveFragment,
      uniforms:{background:{value:capture.texture},frameSize:{value:frameSize},fade:{value:0}},
      transparent:true,depthTest:true,depthWrite:false,toneMapped:false,
    }));
    mesh.visible=false;
    waveScene.add(mesh);
    return {mesh,end:0};
  });
  const frustum=new THREE.Frustum(),viewProjection=new THREE.Matrix4();
  const bounds=new THREE.Sphere();
  const drawOrder=new Array(PUFF_COUNT);
  let now=0, newestEnd=0, nextPuff=0, nextWave=0, canSee=null;

  function spawn(x,y,z,scale,flame=true,mega=false){
    const strength=Math.max(0.42,Math.min(3,scale));
    const wave=waves[nextWave++%WAVE_COUNT];
    wave.start=now;
    wave.duration=mega ? .58 : WAVE_TIME;
    wave.end=now+wave.duration;
    wave.size=mega?3.6:strength;
    wave.puffEnd=wave.end;
    wave.mesh.position.set(x,y,z);
    if(!flame){newestEnd=Math.max(newestEnd,wave.end);return;}
    for(let i=0;i<8;i++){
      const puff=puffs[nextPuff++%PUFF_COUNT];
      const a=(i+Math.random())*Math.PI/4, speed=(0.76+Math.random()*0.7)*strength;
      puff.wave=wave;
      puff.x=x; puff.y=y+0.13*strength; puff.z=z;
      puff.dx=Math.cos(a)*speed; puff.dz=Math.sin(a)*speed;
      puff.rise=0.48+Math.random()*0.7;
      puff.size=strength*(i===0?1.38:0.63+Math.random()*0.44);
      puff.seed=Math.random()*89;
      puff.spin=(Math.random()-0.5)*2;
      puff.start=now;
      puff.end=now+1.18+Math.random()*0.6;
      wave.puffEnd=Math.max(wave.puffEnd,puff.end);
    }
    newestEnd=Math.max(newestEnd,wave.puffEnd);
  }

  function updatePuffs(camera){
    let count=0;
    const view=camera.matrixWorldInverse.elements;
    for(const puff of puffs){
      if(puff.end<=now) continue;
      if(!puff.wave.visibleToPilot) continue;
      const age=now-puff.start, k=1-Math.exp(-age*4.3);
      puff.px=puff.x+puff.dx*k;
      puff.py=puff.y+puff.rise*(k*0.62+age)*puff.size;
      puff.pz=puff.z+puff.dz*k;
      puff.radius=puff.size*(0.28+0.74*k+0.3*age);
      bounds.center.set(puff.px,puff.py,puff.pz);
      bounds.radius=puff.radius;
      if(!frustum.intersectsSphere(bounds)) continue;
      puff.depth=view[2]*puff.px+view[6]*puff.py+view[10]*puff.pz+view[14];
      let i=count++;
      while(i>0&&drawOrder[i-1].depth>puff.depth){ drawOrder[i]=drawOrder[i-1]; i--; }
      drawOrder[i]=puff;
    }
    plume.visible=count>0;
    geometry.instanceCount=count;
    for(let i=0;i<count;i++){
      const p=drawOrder[i], age=now-p.start;
      pose.setXYZW(i,p.px,p.py,p.pz,p.radius);
      life.setXYZ(i,p.seed+p.spin*age,age/(p.end-p.start),p.seed);
    }
    if(count){
      pose.updateRange.count=count*4; pose.needsUpdate=true;
      life.updateRange.count=count*3; life.needsUpdate=true;
    }
  }

  // Union of projected bounds. Only shade the portion sampled by visible waves.
  const corner=new THREE.Vector4();
  function cropCapture(){
    const w=capture.width,h=capture.height;
    let left=1,right=-1,bottom=1,top=-1;
    capture.scissorTest=false;
    for(const {mesh} of waves){
      if(!mesh.visible)continue;
      const {x,y,z}=mesh.position,r=mesh.scale.x;
      for(let i=0;i<8;i++){
        corner.set(x+(i&1?r:-r),y+(i&2?r:-r),z+(i&4?r:-r),1).applyMatrix4(viewProjection);
        if(corner.w<=0)return;
        const u=corner.x/corner.w,v=corner.y/corner.w;
        left=Math.min(left,u);right=Math.max(right,u);
        bottom=Math.min(bottom,v);top=Math.max(top,v);
      }
    }
    // Maximum RGB refraction is .0181 UV. Include one extra filtering texel.
    const x=Math.max(0,Math.floor((left*.5+.48)*w)-1);
    const y=Math.max(0,Math.floor((bottom*.5+.48)*h)-1);
    const x2=Math.min(w,Math.ceil((right*.5+.52)*w)+1);
    const y2=Math.min(h,Math.ceil((top*.5+.52)*h)+1);
    capture.scissor.set(x,y,x2-x,y2-y);
    capture.scissorTest=true;
  }

  function updateWaves(){
    let visible=false;
    for(const wave of waves){
      const {mesh}=wave;
      mesh.visible=false;
      if(wave.end<=now||!wave.visibleToPilot) continue;
      const t=(now-wave.start)/wave.duration;
      const radius=wave.size*(0.4+4.2*t*(2-t));
      bounds.set(mesh.position,radius);
      if(!frustum.intersectsSphere(bounds)) continue;
      mesh.scale.setScalar(radius);
      mesh.material.uniforms.fade.value=(1-t)**1.4*Math.min(1,t*18);
      mesh.visible=visible=true;
    }
    return visible;
  }

  function render(camera,dt){
    now+=Math.max(0,dt);
    if(now>=newestEnd){
      plume.visible=false;
      renderer.render(scene,camera);
      return;
    }
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const wave of waves){
      const {x,z}=wave.mesh.position;
      wave.visibleToPilot=wave.puffEnd>now&&(!canSee||canSee(x,z));
    }
    updatePuffs(camera);
    const distortion=updateWaves();
    renderer.render(scene,camera);
    if(!distortion) return;

    // Preserve the main framebuffer's depth for the final wave pass.
    renderer.getDrawingBufferSize(frameSize);
    const target=renderer.getRenderTarget(), autoClear=renderer.autoClear;
    const updateShadows=renderer.shadowMap.autoUpdate, showPlume=plume.visible;
    capture.setSize(Math.max(1,frameSize.x>>1),Math.max(1,frameSize.y>>1));
    try{
      renderer.shadowMap.autoUpdate=false;
      cropCapture();
      renderer.setRenderTarget(capture);
      if(canBlit&&!target){
        // The default framebuffer already contains display-encoded colours.
        // Scissor limits the copy. setRenderTarget restores both bindings below.
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.blitFramebuffer(0,0,frameSize.x,frameSize.y,0,0,capture.width,capture.height,gl.COLOR_BUFFER_BIT,gl.LINEAR);
      }else{
        renderer.autoClear=true;
        plume.visible=false;
        renderer.render(scene,camera);
      }
      renderer.setRenderTarget(target);
      renderer.autoClear=false;
      renderer.render(waveScene,camera);
    }finally{
      plume.visible=showPlume;
      renderer.setRenderTarget(target);
      renderer.autoClear=autoClear;
      renderer.shadowMap.autoUpdate=updateShadows;
    }
  }

  function clear(){
    newestEnd=now;
    plume.visible=false;
    canSee=null;
    for(const puff of puffs) puff.end=0;
    for(const wave of waves){ wave.puffEnd=wave.end=0; wave.mesh.visible=false; }
  }

  return {spawn,render,clear,setVisibility:fn=>{canSee=fn;}};
}
