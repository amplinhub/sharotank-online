import {BATTLE_WEAPONS} from '../lib/battle-rules.js';

export function createMatchHud(panel){
  const host=panel.querySelector('.arenaPilotHud');
  const requested=host.querySelector('.arenaAimTarget');
  const el=id=>document.getElementById(id);
  const ret=el('ret'),nodes=[ret,document.querySelector('.bc')];
  const anchors=new Map();
  let lastHud=-Infinity;
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  function attach(){
    if(anchors.size)return;
    for(const node of nodes){
      const marker=document.createComment('campaign HUD');
      node.before(marker); anchors.set(node,marker); host.append(node);
    }
    ret.classList.remove('safe','on');
    host.hidden=false;
  }
  function hide(){
    if(!anchors.size)return;
    for(const [node,marker] of anchors)marker.replaceWith(node);
    anchors.clear();host.hidden=true;lastHud=-Infinity;
    ret.hidden=requested.hidden=true;
    ret.classList.remove('arenaAimActual');
    requested.classList.remove('arenaAimLocked');
  }
  function render(now,self,pilot,range,bore,project,desired){
    if(!self?.hp||!pilot){hide();return;}
    attach();
    const weapon=BATTLE_WEAPONS[self.weapon];
    const reach=bore?Math.max(0,range-Math.hypot(bore.x-self.x,bore.z-self.z)):range;
    const flight=reach/(weapon.speed*Math.cos(self.pitch));
    const point=project((bore?.x??self.x)+Math.sin(self.yaw)*reach,
      (bore?.y??self.y)+Math.tan(self.pitch)*reach-weapon.g*flight*flight*.5,
      (bore?.z??self.z)+Math.cos(self.yaw)*reach);
    const threshold=requested.classList.contains('arenaAimLocked')?11:7;
    const locked=Boolean(desired&&point&&Math.hypot(desired[0]-point[0],desired[1]-point[1])<=threshold);
    requested.hidden=!desired;
    requested.classList.toggle('arenaAimLocked',locked);
    if(desired)requested.style.transform=`translate(${desired[0]}px,${desired[1]}px)`;
    ret.hidden=!point||locked;
    ret.classList.toggle('arenaAimActual',Boolean(desired));
    if(point)ret.style.transform='translate('+point[0]+'px,'+point[1]+'px)';
    const tilt=Math.hypot(self.bodyPitch,self.roll)*180/Math.PI;
    el('hzg').setAttribute('transform',`translate(0 ${Math.max(-18,Math.min(18,self.bodyPitch*120)).toFixed(1)}) rotate(${(self.roll*360/Math.PI).toFixed(1)} 42 23)`);
    if(now-lastHud<70)return;
    lastHud=now;
    text(el('stab'),tilt>=.8?`Крен ${tilt.toFixed(1)}°`:pilot.stability>=.99?'Стаб ●':'Стаб ○');
    el('stab').classList.toggle('bad',tilt>=.8);
    text(el('spd'),String(Math.round(Math.hypot(self.vx,self.vz)*3.6)));
  }
  return {hide,render};
}
