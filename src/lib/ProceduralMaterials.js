import * as THREE from 'three';
import {hash3} from './util.js';

// One repeating RGBA tile per surface family. Each channel is a different
// material, so the mip chain never bleeds into another tile.
function texture(ground){
  const n=64,bytes=new Uint8Array(4*n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const k=4*(x+y*n),noise=hash3(x,2,y)-.5;
    const brick=(x+8*Math.floor(y/8))%16;
    const joint=brick===0||y%8===0;
    const grit=hash3(x>>2,1,y>>2)-.5;
    if(ground){
      bytes[k]=128+noise*42-(x===(Math.round(32+6*Math.sin(y*Math.PI/16)+grit*2))?34:0);
      bytes[k+1]=128+noise*27+grit*39;
      bytes[k+2]=(joint?93:133)+noise*18+grit*9;
      bytes[k+3]=101+noise*64+grit*49;
    }else{
      bytes[k]=128+noise*24+grit*17-(y%32===0?18:0);
      bytes[k+1]=128+Math.cos(x*Math.PI/4)*22-(y%16===0?36:0)+noise*12;
      bytes[k+2]=(x%16===0||y%16===0?90:132)+noise*16;
      bytes[k+3]=128+noise*254;
    }
  }
  const t=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.magFilter=THREE.NearestFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}
const groundCode=`
  vec4 layers=texture2D(detailTex,detailPos.xz*.25);
  float base=dot(layers.rgb,detailData.rgb);
  float value=mix(base,layers.a,detailData.a);
  diffuseColor.rgb*=mix(1.,(.55+.9*value)*(1.-.51*detailData.a),detailFade);
`;
const faceCode=`
  vec3 normalD=normalize(cross(dFdx(detailPos),dFdy(detailPos)));
  vec3 axisD=abs(normalD);
  vec2 plane=axisD.y>.5?detailPos.xz:(axisD.x>.5?detailPos.zy:detailPos.xy);
  vec4 tiles=texture2D(detailTex,plane*.32);
  float kind=floor(detailData.x+.5);
  vec2 cell=fract(plane/voxelSize+.00001);
  vec4 edges=mod(floor((detailData.y+.5)/vec4(1.,2.,4.,8.)),2.);
  vec4 boundsD=mix(vec4(1.),vec4(cell,1.-cell),edges);
  float distD=min(min(boundsD.x,boundsD.y),min(boundsD.z,boundsD.w));
  float wear=(1.-smoothstep(.03,.21,distD))*(.72+.45*tiles.a);
  float burn=clamp(dot(floor(detailData.zw+.5),vec2(1.,256.))-detailClock,0.,1.);
  bool damaged=burn>0.;
  if(detailFade>.0){
    if((kind==1.&&tiles.a<.012*detailFade)||
       (kind==4.&&tiles.a<.115*detailFade)||
       (kind==5.&&tiles.a<.055*detailFade)||
       (damaged&&distD<.10&&tiles.a<.30*detailFade*burn))discard;
  }
`;
const materialCode=`
  if(kind>=1.&&kind<=3.){
    float value=kind==2.?tiles.g:(kind==3.?tiles.b:tiles.r);
    diffuseColor.rgb*=1.+(value-.5)*.88*detailFade;
    diffuseColor.rgb+=wear*vec3(.32,.29,.22)*detailFade;
  }
  if(damaged)diffuseColor.rgb*=1.-(.16+.32*wear)*detailFade*burn;
  for(int i=0;i<4;i++){
    vec4 hit=thermal[i];
    if(hit.w<=0.)continue;
    vec3 lightVector=hit.xyz-detailPos;
    float fall=max(0.,1.-dot(lightVector,lightVector)*.39);
    if(fall<=0.)continue;
    vec3 L=normalize(lightVector+vec3(.001));
    vec3 V=normalize(cameraPosition-detailPos);
    float wrap=max(0.,(dot(normalD,L)+.65)/1.65);
    float back=pow(max(0.,dot(V,-L)),3.);
    float heat=fall*hit.w*(.36+wrap+back)*(.25+wear+burn*.55);
    diffuseColor.rgb+=mix(vec3(1.,.14,.012),vec3(1.,.87,.44),hit.w)*heat*detailFade;
  }
`;
export class ProceduralMaterials {
  constructor(){
    this.thermal=Array.from({length:4},()=>new THREE.Vector4(0,0,0,0));
    this.next=0;
    this.ground=texture(true);
    this.wall=texture(false);
    this.radius={value:44};
    this.center={value:new THREE.Vector2()};
    this.clock={value:0};
    this.removed=new Map();
    this.elapsed=0;
    this.frames=0;
  }
  hit(x,y,z){this.thermal[this.next++%4].set(x,y,z,1);}
  clear(){
    this.removed.clear();
    for(const h of this.thermal)h.w=0;
  }
  tick(dt,look,mobile){
    this.center.value.set(look.x,look.z);
    this.clock.value+=dt;
    // Only recent removals are needed when rebuilding adjacent faces.
    for(const [k,end] of this.removed){
      if(end>this.clock.value)break;
      this.removed.delete(k);
    }
    if(mobile){
      this.elapsed+=dt;this.frames++;
      if(this.elapsed>=.5){
        const fps=this.frames/this.elapsed;
        this.radius.value=Math.max(14,Math.min(44,this.radius.value+(fps<58?-5:fps>=59.5?1:0)));
        this.frames=this.elapsed=0;
      }
    }
    for(const h of this.thermal)h.w=Math.max(0,h.w-dt/1.5);
  }
  curb(shader){
    shader.vertexShader='varying vec2 edgeUV;\n'+shader.vertexShader.replace(
      '#include <project_vertex>','#include <project_vertex>\n edgeUV=uv;');
    shader.fragmentShader='varying vec2 edgeUV;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>','#include <color_fragment>\n vec2 margin=min(edgeUV,1.-edgeUV)/max(fwidth(edgeUV),vec2(.0001));\n diffuseColor.rgb+=vec3(.32,.29,.22)*(1.-smoothstep(.0,1.45,min(margin.x,margin.y)));');
  }
  dispose(){this.ground.dispose();this.wall.dispose();}
  inject(shader,mode,step){
    const ground=mode==='ground',shadow=mode==='shadow';
    Object.assign(shader.uniforms,{detailTex:{value:ground?this.ground:this.wall},
      thermal:{value:this.thermal},voxelSize:{value:step},detailRadius:this.radius,detailCenter:this.center,detailClock:this.clock});
    const vary='varying vec3 detailPos; varying vec4 detailData;\n';
    shader.vertexShader=vary+'attribute vec4 surfaceDetail;\n'+shader.vertexShader.replace(
      '#include <project_vertex>','#include <project_vertex>\n detailPos=position;detailData=surfaceDetail;');
    const chunk=shadow?'void main() {':'#include <color_fragment>';
    shader.fragmentShader=vary+`
      uniform float voxelSize,detailRadius,detailClock;
      uniform vec2 detailCenter;
      uniform sampler2D detailTex;
      uniform vec4 thermal[4];
    `+shader.fragmentShader.replace(chunk,chunk+`
      float detailFade=1.-smoothstep(detailRadius*.7,detailRadius,length(detailPos.xz-detailCenter));
    `+'if(detailFade>0.){\n'+(ground?groundCode:faceCode+(shadow?'':materialCode))+'}\n');
    // The puddle function references the probe uniforms prepended by lighting.
    if(ground)this.puddles?.inject(shader,true);
    if(!shadow)this.lighting?.inject(shader);
  }
}
