import * as THREE from 'three';
import {debUpdate,spkUpdate,flashUpdate,FIRE,SMOKE} from './particles.js';

function points(scene,geometry,mat){
  const obj=new THREE.Points(geometry,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,...mat
  }));
  obj.frustumCulled=false;
  obj.visible=false;
  scene.add(obj);
  return obj;
}

// Leave the authoritative rings in place across a quality switch. Read the
// existing four corners as one point and two axes, with no CPU repacking.
function trackBatch(scene,ring,scale,network){
  const g=new THREE.BufferGeometry();
  const data=new THREE.InterleavedBuffer(ring.pos,12).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position',new THREE.InterleavedBufferAttribute(data,3,0));
  g.setAttribute('cornerX',new THREE.InterleavedBufferAttribute(data,3,3));
  g.setAttribute('cornerZ',new THREE.InterleavedBufferAttribute(data,3,9));
  g.setAttribute('opacity4',new THREE.BufferAttribute(ring.al,4).setUsage(THREE.DynamicDrawUsage));
  const obj=points(scene,g,{
    uniforms:{uScale:scale,...ring.mesh.material.uniforms},
    vertexShader:`
      attribute vec3 cornerX,cornerZ;
      attribute vec4 opacity4;
      uniform float uScale;
      varying vec4 axes;
      varying float strength;
      ${network?'uniform float trackTime;uniform vec2 sightOrigin;uniform sampler2D sightDepth;':''}
      void main(){
        strength=opacity4.x;
        vec3 center=.5*(cornerX+cornerZ);
        ${network?`
          vec2 off=center.xz-sightOrigin;
          float ray=fract(atan(off.x,off.y)/6.28318530718+1.);
          float depth=texture2D(sightDepth,vec2(ray,.5)).r;
          strength=sightOrigin.x<0.||length(off)<depth+.12 ? .42*clamp((strength-trackTime)/3.,0.,1.):0.;
        `:''}
        if(strength<.01){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;axes=vec4(0.);return;}
        vec4 mv=modelViewMatrix*vec4(center,1.);
        vec2 X=(mat3(modelViewMatrix)*(cornerX-position)).xy;
        vec2 Z=(mat3(modelViewMatrix)*(cornerZ-position)).xy;
        float size=max(length(X+Z),length(X-Z));
        float det=X.x*Z.y-X.y*Z.x;
        axes=vec4(Z.y,-Z.x,-X.y,X.x)*size/(abs(det)<.00001 ? .00001 : det);
        gl_PointSize=max(1.,size*uScale/-mv.z);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec4 axes;varying float strength;uniform vec3 uC;
      void main(){
        vec2 p=(gl_PointCoord-.5)*vec2(1.,-1.);
        vec2 tread=vec2(dot(p,axes.xy),dot(p,axes.zw));
        if(max(abs(tread.x),abs(tread.y))>.5)discard;
        gl_FragColor=vec4(uC,strength*(.7+.3*step(.2,fract(3.*tread.y))));
      }`
  });
  obj.renderOrder=1;
  return obj;
}

export class VFXPool {
  constructor(scene,ring,water,max,network){
    this.scene=scene;this.ring=ring;this.network=network;
    this.fire=FIRE.mat;
    this.fire.dispose();
    this.fire.onBeforeCompile=shader=>water.fire(shader);
    this.fire.needsUpdate=true;
    const scale=this.fire.uniforms.uScale;
    const g=new THREE.BufferGeometry();
    this.position=new THREE.BufferAttribute(new Float32Array(max*3),3).setUsage(THREE.DynamicDrawUsage);
    this.tint=new THREE.BufferAttribute(new Float32Array(max*3),3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position',this.position);g.setAttribute('tint',this.tint);
    this.sparks=points(scene,g,{
      uniforms:{uScale:scale},blending:THREE.AdditiveBlending,
      vertexShader:`attribute vec3 tint; varying vec3 vTint;uniform float uScale;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*mv;
          gl_PointSize=clamp(.115*uScale/-mv.z,1.8,11.);
          vTint=tint;
        }`,
      fragmentShader:`varying vec3 vTint;
        void main(){gl_FragColor=vec4(vTint,1.-smoothstep(.16,.5,length(gl_PointCoord-.5)));}`
    });
    this.tracks=trackBatch(scene,ring,scale,network);
    this.posVersion=this.alphaVersion=-1;
    this.count=0;
    this.marks=Array.from({length:1601},()=>({t:1,x:0,z:0,s:0,c:[0,0,0]}));
    this.cursor=0;
  }
  mark(d,i){
    const m=this.marks[this.cursor++%this.marks.length];
    m.x=d.px[i];m.z=d.pz[i];m.s=d.s[i];
    for(let k=0;k<3;k++)m.c[k]=d.col[3*i+k]*.8;
    return m;
  }
  push(x,y,z,r,g,b){
    if(this.count>=this.position.count)return;
    this.position.setXYZ(this.count,x,y,z);
    this.tint.setXYZ(this.count++,r,g,b);
  }
  tick(dt,visible,tracksUpdate){
    this.count=0;
    debUpdate(dt,this);
    spkUpdate(dt,visible,this);
    SMOKE.update(dt,visible);FIRE.update(dt,visible);
    flashUpdate(dt,visible);
    this.sparks.visible=this.count>0;
    if(this.count){
      this.position.updateRange.count=this.tint.updateRange.count=this.count*3;
      this.position.needsUpdate=this.tint.needsUpdate=true;
      this.sparks.geometry.setDrawRange(0,this.count);
    }
    const ring=this.ring,tracks=this.tracks;
    const active=tracksUpdate(dt);
    tracks.visible=this.network?ring.mesh.visible:active;
    ring.mesh.visible=false;
    const src=ring.mesh.geometry.attributes,dst=tracks.geometry.attributes;
    if(this.posVersion!==src.position.version){
      dst.position.data.needsUpdate=true;
      this.posVersion=src.position.version;
      tracks.geometry.setDrawRange(0,this.network?ring.used||0:ring.n);
    }
    if(this.alphaVersion!==src.alpha.version){
      dst.opacity4.needsUpdate=true;
      this.alphaVersion=src.alpha.version;
    }
  }
  dispose(){
    this.ring.mesh.visible=true;
    this.fire.dispose();
    this.fire.onBeforeCompile=THREE.Material.prototype.onBeforeCompile;
    this.fire.needsUpdate=true;
    for(const obj of [this.tracks,this.sparks]){
      this.scene.remove(obj);obj.material.dispose();obj.geometry.dispose();
    }
  }
}
