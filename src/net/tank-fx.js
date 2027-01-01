// Attached effects follow the actual turret, including pitch, and share its visibility.
export function tankEffects(THREE,tank,smoke){
  const tips=tank.mgMuz||[],point=new THREE.Vector3();
  let hot=false,until=0,next=0;
  const glow=tips.length?new THREE.MeshBasicMaterial({color:0xff300a,transparent:true,
    blending:THREE.AdditiveBlending,depthWrite:false,visible:false}):null;
  for(const tip of tips){
    const g=new THREE.CylinderGeometry(.219,.224,.46,12,1,true);
    g.rotateX(Math.PI/2);g.translate(0,0,-.28);
    tip.add(new THREE.Mesh(g,glow));
  }
  function heat(value,time){
    if(!glow)return;
    glow.opacity=Math.min(1,Math.abs(value)/100);
    glow.visible=glow.opacity>0;
    if(value<0&&!hot){until=time+540;next=time;}
    hot=value<0;
    if(!hot)until=0;
    if(tank.mg.visible&&time<until&&time>=next){
      next=time+85;
      for(const tip of tips)smoke(tip.getWorldPosition(point));
    }
  }
  let charge,outline,arrival;
  const parts=[];
  tank.root.traverse(node=>{if(node.userData.module)parts.push(node);});
  function installCharge(){
    const geometry=new THREE.CylinderGeometry(.43,.43,tank.cnMuz.position.z,12,1,true);
    geometry.rotateX(Math.PI/2);
    const material=new THREE.ShaderMaterial({
      uniforms:{phase:{value:0}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`varying vec2 v; void main(){
        v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader:`varying vec2 v; uniform float phase;
      void main(){
        float a=v.x*6.2831853;
        float arc=abs(sin(a+v.y*8.-phase+0.18*sin(19.*a+phase)));
        float coil=abs(sin(v.y*13.-phase));
        float light=1.-smoothstep(.01,.19,min(arc,coil));
        gl_FragColor=vec4(1.,.34+.54*light,.05+.48*light,.18+.8*light);
      }`
    });
    charge=new THREE.Mesh(geometry,material);
    charge.position.z=tank.cnMuz.position.z*.5;
    tank.cn.add(charge);
  }
  // Keep the normal material shading. A screen-door fade preserves depth and
  // avoids sorting dozens of transparent tank parts against each other.
  function installArrival(){
    const progress={value:0},copies=new Map();
    tank.root.traverse(o=>{
      if(!o.isMesh||o.material.isShaderMaterial||o.material===glow||o.material===outline)return;
      const source=o.material;
      if(!copies.has(source)){
        const m=source.clone(),compile=source.onBeforeCompile;
        m.customProgramCacheKey=()=>source.customProgramCacheKey()+'-arrival';
        m.onBeforeCompile=(s,r)=>{
          compile.call(m,s,r);
          s.uniforms.arrival=progress;
          s.vertexShader='varying vec3 arrivalPos;\n'+s.vertexShader.replace('#include <project_vertex>',
            'arrivalPos=(modelMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
          s.fragmentShader='varying vec3 arrivalPos; uniform float arrival;\n'+s.fragmentShader.replace('#include <dithering_fragment>',`
            if(arrival<1.){
              float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
              if(threshold>smoothstep(0.,.38,arrival))discard;
              vec3 p=arrivalPos*4.;
              vec3 ripple=sin(p.xyz+sin(p.yzx+arrival*7.)+arrival*4.);
              float net=1.-smoothstep(.0,.22,abs(ripple.x+ripple.y+ripple.z));
              gl_FragColor.rgb+=vec3(.32,.91,1.)*(.58+net*1.45)*(1.-arrival);
            }
            #include <dithering_fragment>`);
        };
        copies.set(source,m);
      }
      o.material=copies.get(source);
    });
    arrival={progress,copies};
  }
  return {
    update(p,time){
      heat(p.cover?0:p.barrel||0,time);
      if(p.mega&&!charge)installCharge();
      if(charge){
        charge.visible=!!p.mega&&!p.cover;
        charge.material.uniforms.phase.value=(time%10000)*Math.PI*.002;
      }
      if(p.spawnAt!=null&&!arrival)installArrival();
      if(arrival)arrival.progress.value=p.spawnAt==null?1:Math.max(0,(time-p.spawnAt)/820);
      if(p.upgradeAt!=null&&!outline&&parts.length){
        outline=new THREE.MeshBasicMaterial({color:0xdba6ff,transparent:true,side:THREE.BackSide,depthWrite:false});
        for(const part of parts){
          const shell=new THREE.Mesh(part.geometry,outline);
          shell.scale.setScalar(1.34);part.add(shell);
        }
      }
      if(outline){
        outline.opacity=p.upgradeAt==null?0:Math.max(0,1-(time-p.upgradeAt)/830);
        outline.visible=outline.opacity>0&&!p.cover;
      }
    },
    dispose(){
      charge?.material.dispose();
      glow?.dispose();
      outline?.dispose();
      if(arrival)for(const m of arrival.copies.values())m.dispose();
    }
  };
}
