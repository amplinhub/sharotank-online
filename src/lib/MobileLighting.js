import * as THREE from 'three';

// Run the existing directional shadow pass once. Rotate a four-sample kernel
// relative to the texel axes to avoid horizontal stair steps.
const pcf=THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)/,
  `#if defined( SHADOWMAP_TYPE_PCF )
    vec2 unitPCF=shadowRadius/shadowMapSize;
    shadow=.25*(
      texture2DCompare(shadowMap,shadowCoord.xy+unitPCF*vec2(.31,.77),shadowCoord.z)+
      texture2DCompare(shadowMap,shadowCoord.xy+unitPCF*vec2(-.77,.31),shadowCoord.z)+
      texture2DCompare(shadowMap,shadowCoord.xy+unitPCF*vec2(-.31,-.77),shadowCoord.z)+
      texture2DCompare(shadowMap,shadowCoord.xy+unitPCF*vec2(.77,-.31),shadowCoord.z));
  #elif defined( SHADOWMAP_TYPE_PCF_SOFT )`);
export function softShadows(shader){
  shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',pcf);
}

const down=new THREE.Vector3(0,-1,0);
function makeCones(){
  const mat=new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    vertexShader:`
      varying vec3 tint; varying float along; varying vec3 viewDir,face;
      void main(){
        vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.);
        mat3 basis=mat3(instanceMatrix);
        vec3 s=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
        face=normalMatrix*basis*(normal/s);
        viewDir=-mv.xyz;
        tint=instanceColor; along=uv.y;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec3 tint; varying float along; varying vec3 viewDir,face;
      void main(){
        float edge=abs(dot(normalize(viewDir),normalize(face)));
        float a=smoothstep(.02,.84,along)*smoothstep(.0,.65,edge);
        gl_FragColor=vec4(tint,a);
      }`
  });
  const cone=new THREE.ConeGeometry(1,1,16,1,true).translate(0,-.5,0);
  const mesh=new THREE.InstancedMesh(cone,mat,16);
  mesh.frustumCulled=false;mesh.count=0;
  return mesh;
}
export class MobileLighting {
  constructor(scene,hemi){
    this.scene=scene;
    this.pos=Array.from({length:6},()=>new THREE.Vector4(0,0,0,0));
    this.colors=Array.from({length:6},()=>new THREE.Color(0));
    this.probes={probePos:{value:this.pos},probeColor:{value:this.colors},skyBounce:{value:hemi.color}};
    this.nearest=new Int32Array(4);
    this.dist=new Float32Array(4);
    this.next=0;
    this.beams=makeCones();scene.add(this.beams);
    this.at=new THREE.Vector3();this.dir=new THREE.Vector3();
    this.scale=new THREE.Vector3();this.rot=new THREE.Quaternion();
    this.matrix=new THREE.Matrix4();this.color=new THREE.Color();
  }
  inject(shader){
    Object.assign(shader.uniforms,this.probes);
    shader.fragmentShader=`uniform vec4 probePos[6]; uniform vec3 probeColor[6]; uniform vec3 skyBounce;\n`+
      shader.fragmentShader.replace('#include <alphamap_fragment>',`
        if(detailFade>0.){
          vec3 bounce=skyBounce*.033;
          for(int i=0;i<6;i++){
            vec4 source=probePos[i];
            vec3 diff=detailPos-source.xyz;
            float w=max(0.,1.-dot(diff,diff)*source.w);
            bounce+=probeColor[i]*w*w*.19;
          }
          diffuseColor.rgb+=bounce*(.32+diffuseColor.rgb)*detailFade;
        }
        #include <alphamap_fragment>`);
  }
  select(lamps,x,z,radius){
    this.nearest.fill(-1);this.dist.fill(radius*radius);
    for(let i=0;i<lamps.length;i++){
      const l=lamps[i];
      if(!l.alive)continue;
      const d=(l.x-x)**2+(l.z-z)**2;
      if(d>=this.dist[3])continue;
      let j=3;
      while(j>0&&d<this.dist[j-1]){
        this.dist[j]=this.dist[j-1];this.nearest[j]=this.nearest[j-1];j--;
      }
      this.nearest[j]=i;this.dist[j]=d;
    }
  }
  begin(dt,look,radius,lamps,palette,flashes){
    this.beams.count=0;this.next-=dt;
    if(this.next<=0){this.select(lamps,look.x,look.z,radius);this.next=.15;}
    for(let j=0;j<4;j++){
      const l=lamps[this.nearest[j]],p=this.pos[j],c=this.colors[j];
      if(!l?.alive){p.w=0;c.setHex(0);continue;}
      p.set(l.x,l.y,l.z,1/Math.max(9,l.r*l.r+l.y*l.y));
      if(l.rgb)c.setRGB(l.rgb[0],l.rgb[1],l.rgb[2]);
      else c.set(palette[l.col]);
      if(l.y>.5&&this.dist[j]<radius*radius)
        this.cone(l.x,l.y,l.z,0,-1,0,l.y,Math.min(l.y*.39,1.8),c,.105);
    }
    let count=4;
    for(let i=0;i<flashes.length&&count<6;i++){
      const f=flashes[i];
      if(f.t<=0||!f.m.visible)continue;
      const p=f.m.position;
      this.pos[count].set(p.x,p.y+.6,p.z,1/Math.max(9,f.s*f.s));
      this.colors[count++].copy(f.m.material.color).multiplyScalar(3*f.t/f.ml);
    }
    for(;count<6;count++)this.colors[count].setHex(0);
  }
  cone(x,y,z,dx,dy,dz,length,r,color,power){
    const m=this.beams;
    if(m.count>=16||length<.2)return;
    this.rot.setFromUnitVectors(down,this.dir.set(dx,dy,dz).normalize());
    this.matrix.compose(this.at.set(x,y,z),this.rot,this.scale.set(r,length,r));
    m.setMatrixAt(m.count,this.matrix);
    m.setColorAt(m.count++,this.color.set(color).multiplyScalar(power));
  }
  finish(){
    const m=this.beams;
    m.visible=m.count>0;
    if(m.visible)m.instanceColor.needsUpdate=m.instanceMatrix.needsUpdate=true;
  }
  dispose(){
    this.scene.remove(this.beams);
    this.beams.geometry.dispose();this.beams.material.dispose();this.beams.dispose?.();
  }
}
