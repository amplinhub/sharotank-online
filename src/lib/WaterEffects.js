import * as THREE from 'three';
import {hash3} from './util.js';

// Periodic Worley cells. Only evaluated when the preset is initialised.
function cells(u,v,n){
  const x=u*n,y=v*n;
  let best=1;
  for(let i=Math.floor(x)-1;i<=Math.floor(x)+1;i++){
    for(let j=Math.floor(y)-1;j<=Math.floor(y)+1;j++){
      const a=(i+n)%n,b=(j+n)%n;
      const dx=x-i-hash3(a,1,b),dy=y-j-hash3(a,2,b);
      best=Math.min(best,dx*dx+dy*dy);
    }
  }
  return Math.sqrt(best);
}
function makeFlow(){
  const data=new Uint8Array(64*64*4);
  for(let i=0;i<4096;i++){
    const u=(i%64+.5)/64,v=((i>>6)+.5)/64;
    const x=u*Math.PI*2,y=v*Math.PI*2;
    data[4*i]=128+82*Math.sin(y)+41*Math.cos(x+y);
    data[4*i+1]=128+82*Math.cos(x)-41*Math.sin(x-y);
    data[4*i+2]=170*cells(u,v,6)+85*cells(u,v,12);
    data[4*i+3]=255;
  }
  const map=new THREE.DataTexture(data,64,64,THREE.RGBAFormat);
  map.minFilter=map.magFilter=THREE.LinearFilter;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.needsUpdate=true;
  return map;
}
const flowGLSL=`
uniform sampler2D flowTile;
uniform float flowTime;
vec3 advect(vec2 st,float rate){
  vec2 velocity=texture2D(flowTile,st).rg-.5;
  float t=fract(flowTime*rate);
  vec3 a=texture2D(flowTile,st-velocity*t*.39).rgb;
  vec3 b=texture2D(flowTile,st-velocity*fract(t+.5)*.39).rgb;
  return mix(a,b,abs(2.*t-1.));
}
`;
const mirrorGLSL=`
vec3 mirrorLight(vec3 pos){
  vec3 noiseW=advect(pos.xz*vec2(.093,.17),.28);
  vec3 V=normalize(cameraPosition-pos);
  vec3 N=normalize(vec3((noiseW.x-.5)*.12,1.,(noiseW.y-.5)*.12));
  float fresnel=.14+.86*pow(1.-clamp(dot(N,V),0.,1.),4.);
  vec3 reflected=vec3(.16,.29,.45)*(.35+noiseW.z*.42);
  // Intersect the eye ray with the virtual image plane below the water.
  for(int j=0;j<4;j++){
    vec4 lamp=probePos[j];
    if(lamp.w<=0.||lamp.y<=pos.y)continue;
    vec2 delta=pos.xz-(lamp.y-pos.y)*V.xz/max(.1,V.y)-lamp.xz;
    delta+=(noiseW.xy-.5)*.46;
    delta*=vec2(1.7,.74);
    float weight=max(0.,1.-dot(delta,delta)*.36);
    reflected+=probeColor[j]*weight*weight*1.65;
  }
  return reflected*fresnel;
}
`;
export class WaterEffects {
  constructor(scene,surfaces,lighting){
    this.scene=scene;
    this.flow={flowTile:{value:makeFlow()},flowTime:surfaces.clock};
    this.shared={...this.flow,...lighting.probes,wetCenter:surfaces.center,wetRadius:surfaces.radius};
    const material=new THREE.ShaderMaterial({
      uniforms:this.flow,depthWrite:false,transparent:true,blending:THREE.AdditiveBlending,
      vertexShader:`varying vec3 instanceTint;varying vec2 st;varying float rim;
        void main(){
          st=uv;instanceTint=instanceColor;
          vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.);
          vec3 n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
          rim=1.-abs(dot(n,normalize(mv.xyz)));
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader:flowGLSL+`varying vec3 instanceTint;varying vec2 st;varying float rim;
        void main(){
          vec3 wave=advect(st*vec2(3.,1.),.61);
          float strands=1.-smoothstep(.015,.13,abs(wave.z-.39));
          gl_FragColor=vec4(instanceTint,(.035+.39*rim*rim)*(.44+strands));
        }`,
    });
    this.matrix=new THREE.Matrix4();
    this.tint=new THREE.Color();
    this.shells=new THREE.InstancedMesh(new THREE.SphereGeometry(1,24,16),material,10);
    this.shells.setColorAt(0,this.tint);
    this.shells.count=0;this.shells.frustumCulled=false;
    scene.add(this.shells);
  }
  shield(x,y,z,r,color){
    const mesh=this.shells;
    if(mesh.count>=10||r<=0)return;
    mesh.setMatrixAt(mesh.count,this.matrix.makeScale(r,r,r).setPosition(x,y,z));
    mesh.setColorAt(mesh.count++,this.tint.setHex(color));
  }
  finish(){
    const m=this.shells;
    m.visible=m.count>0;
    if(m.visible)m.instanceColor.needsUpdate=m.instanceMatrix.needsUpdate=true;
  }
  fire(shader){
    Object.assign(shader.uniforms,this.flow);
    shader.fragmentShader=flowGLSL+shader.fragmentShader.replace('gl_FragColor=vec4(vC,a*vA);',`
      float swirl=advect(gl_PointCoord*.53,1.9).z;
      gl_FragColor=vec4(vC*(.87+.37*swirl),a*vA*(.64+.9*swirl));`);
  }
  inject(shader,puddles=false){
    Object.assign(shader.uniforms,this.shared);
    if(!puddles){
      shader.vertexShader='varying vec3 waterPos;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nwaterPos=(modelMatrix*vec4(transformed,1.)).xyz;');
    }
    const prefix=puddles?'':'varying vec3 waterPos; uniform vec4 probePos[6]; uniform vec3 probeColor[6];\n';
    const effect=puddles?`
      vec2 q=sign(detailPos.xz-80.)*(abs(detailPos.xz-80.)-vec2(25.,48.2));
      vec2 local=mat2(.9928,-.1197,.1197,.9928)*q/vec2(2.8,1.4);
      float wet=(1.-smoothstep(.78,1.,dot(local,local)))*detailFade;
      if(wet>0.)diffuseColor.rgb+=mirrorLight(detailPos)*wet;
    `:`
      float wet=1.-smoothstep(.65*wetRadius,wetRadius,length(waterPos.xz-wetCenter));
      if(wet>0.)diffuseColor.rgb+=mirrorLight(waterPos)*wet;
    `;
    shader.fragmentShader=prefix+flowGLSL+'uniform vec2 wetCenter; uniform float wetRadius;\n'+mirrorGLSL+
      shader.fragmentShader.replace('#include <alphamap_fragment>',effect+'\n#include <alphamap_fragment>');
  }
  dispose(){
    this.scene.remove(this.shells);
    this.shells.geometry.dispose();this.shells.material.dispose();this.shells.dispose?.();
    this.flow.flowTile.value.dispose();
  }
}
