// Each type is unique on the map. Keep one model and one expanding ring per type.
const palette={mega:0xff792a,shield:0x34dfff,boost:0xffce28,repair:0x38eb92,upgrade:0xc285ff};

function build(T,kind,tint){
  const positions=[],colors=[],white=0xf5fbff,dark=0x162439;
  function add(g,color,x=0,y=0,z=0,angle=0){
    g.rotateZ(angle);g.translate(x,y,z);
    const c=new T.Color(color),a=g.attributes.position;
    for(let i=0;i<(g.index?.count??a.count);i++){
      const j=g.index?g.index.getX(i):i;
      positions.push(a.getX(j),a.getY(j),a.getZ(j));colors.push(c.r,c.g,c.b);
    }
    g.dispose();
  }
  const box=(w,h,d,...args)=>add(new T.BoxGeometry(w,h,d),...args);
  if(kind==='mega'){
    add(new T.CylinderGeometry(.47,.47,1.25,10),tint,0,-.17);
    add(new T.ConeGeometry(.47,.74,10),white,0,.82);
    for(const y of [-.72,.23])add(new T.CylinderGeometry(.51,.51,.15,10),dark,0,y);
    add(new T.CylinderGeometry(.5,.5,.18,10),white,0,-.91);
  }else if(kind==='repair'){
    box(1.85,1.5,.86,tint);
    box(.85,.24,.35,dark,0,.87);
    for(const z of [-.44,.44]){
      box(1.15,.36,.07,white,0,0,z);box(.36,1.12,.08,white,0,0,z);
    }
  }else if(kind==='shield'){
    const path=new T.Shape();
    path.moveTo(0,1);path.lineTo(.9,.69);path.lineTo(.76,-.37);
    path.lineTo(0,-1);path.lineTo(-.76,-.37);path.lineTo(-.9,.69);path.closePath();
    add(new T.ExtrudeGeometry(path,{depth:.38,bevelSegments:1,bevelSize:.08,bevelThickness:.09}),tint,0,0,-.19);
    for(const z of [-.3,.3])box(.28,1.54,.09,white,0,.04,z);
  }else{
    if(kind==='upgrade'){
      box(.5,1.22,.6,tint,0,-.25);
      box(1.36,.19,.68,white,0,-.97);
    }
    for(const y of kind==='boost'?[-.46,.41]:[.46]){
      for(const side of [-1,1])box(1.22,.45,.64,y<0?white:tint,.4*side,y,0,-side*.68);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();
  return g;
}

export function createPickups({graphics:T,scene,groundH}){
  const base=new T.RingGeometry(1.28,1.44,32);
  const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.55,emissive:0x222222});
  const pool=new Map();
  for(const [kind,color] of Object.entries(palette)){
    const ring=new T.Mesh(base,new T.MeshBasicMaterial({color,transparent:true,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;
    const mesh=new T.Mesh(build(T,kind,color),paint);
    mesh.visible=ring.visible=false;
    scene.add(mesh,ring);
    pool.set(kind,{mesh,ring});
  }
  function reset(){
    for(const v of pool.values()){v.mesh.visible=v.ring.visible=false;v.event=v.taken=null;}
  }
  function update(items,players,time){
    for(const v of pool.values())v.item=null;
    for(const b of items){
      const v=pool.get(b.kind);
      if(v)v.item=b;
    }
    for(const p of players){
      const e=p.pickup,v=e&&pool.get(e.kind);
      if(v&&v.event!==e.time){
        v.event=e.time;
        if(v.item==null&&v.mesh.visible&&Math.hypot(p.x-v.mesh.position.x,p.z-v.mesh.position.z)<4)v.taken=e.time;
      }
    }
    for(const v of pool.values()){
      const {mesh,ring,item}=v;
      if(item){
        v.taken=null;
        ring.position.set(item.x,groundH(item.x,item.z)+.11,item.z);
      }
      const f=v.taken==null?0:Math.max(0,(time-v.taken)/340);
      mesh.visible=ring.visible=Boolean(item||v.taken!=null&&f<1);
      if(!mesh.visible)continue;
      const phase=time*.0012+ring.position.x;
      ring.material.opacity=(.8+.16*Math.sin(phase*2))*(1-f);
      ring.scale.setScalar(1+f*.94);
      mesh.position.copy(ring.position);mesh.position.y+=1.52+.19*Math.sin(phase*2)+f*1.65;
      mesh.rotation.set(-.68,phase+f*2,.04,'XYZ');
      mesh.scale.setScalar((1-f)*(1+1.8*f));
    }
  }
  function dispose(){
    for(const {mesh,ring} of pool.values()){
      scene.remove(mesh,ring);mesh.geometry.dispose();ring.material.dispose();
    }
    base.dispose();paint.dispose();
  }
  return {update,reset,dispose};
}
