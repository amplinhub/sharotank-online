import {DUEL_GUN,BATTLE_WEAPONS} from '../lib/battle-rules.js';

export function createMatchHud(panel){
  const host=panel.querySelector('.arenaPilotHud');
  const requested=host.querySelector('.arenaAimTarget');
  const weaponSlot=host.querySelector('.arenaWeapon .k'),weaponName=host.querySelector('.arenaWeaponName');
  const ammo=host.querySelector('.arenaWeapon .am'),weaponState=host.querySelector('.arenaWeaponState');
  const weaponBar=host.querySelector('.arenaWeapon .bar i'),weaponLights=host.querySelectorAll('.arenaWeapon .chm i');
  const el=id=>document.getElementById(id);
  const ret=el('imp'),nodes=[ret,document.querySelector('.bc')];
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
    ret.style.opacity=0;
  }
  function render(now,self,pilot,range,bore,project,desired,duel){
    if(!self?.hp||!pilot){hide();return;}
    attach();
    const weapon=duel?DUEL_GUN:BATTLE_WEAPONS[self.weapon];
    const reach=bore?Math.max(0,range-Math.hypot(bore.x-self.x,bore.z-self.z)):range;
    const flight=reach/(weapon.speed*Math.cos(self.pitch));
    const point=project((bore?.x??self.x)+Math.sin(self.yaw)*reach,
      (bore?.y??self.y)+Math.tan(self.pitch)*reach-weapon.g*flight*flight*.5,
      (bore?.z??self.z)+Math.cos(self.yaw)*reach);
    requested.hidden=!desired;
    if(desired)requested.style.transform='translate('+desired[0]+'px,'+desired[1]+'px)';
    ret.hidden=!point;ret.style.opacity=1;
    if(point)ret.style.transform='translate('+point[0]+'px,'+point[1]+'px)';
    const tilt=Math.hypot(self.bodyPitch,self.roll)*180/Math.PI;
    el('hzg').setAttribute('transform',`translate(0 ${Math.max(-18,Math.min(18,self.bodyPitch*120)).toFixed(1)}) rotate(${(self.roll*360/Math.PI).toFixed(1)} 42 23)`);
    if(now-lastHud<70)return;
    lastHud=now;
    text(el('stab'),tilt>=.8?`Крен ${tilt.toFixed(1)}°`:pilot.stability>=.99?'Стаб ●':'Стаб ○');
    el('stab').classList.toggle('bad',tilt>=.8);
    text(el('spd'),String(Math.round(Math.hypot(self.vx,self.vz)*3.6)));
    const index=pilot.weapon,selected=duel?DUEL_GUN:BATTLE_WEAPONS[index],count=pilot.ammo?.[index]??0;
    const remaining=Math.max(pilot.reload??0,pilot.swap??0);
    const progress=pilot.hot?1-pilot.heat:remaining?1-remaining/Math.max(350,(selected.reload??0)*1000):1;
    text(weaponSlot,duel?'01':String(index+1).padStart(2,'0'));text(weaponName,selected.name);text(ammo,String(count));
    ammo.classList.toggle('low',count<selected.capacity*.2);
    weaponLights.forEach((light,i)=>light.classList.toggle('on',i===(duel?0:index)));
    text(weaponState,pilot.hot?'Перегрев':!count?'Пусто':remaining?`${(remaining/1000).toFixed(1)} с`:'Готов');
    weaponState.classList.toggle('bad',pilot.hot||!count);
    weaponBar.style.width=`${Math.max(0,Math.min(1,progress))*100}%`;
  }
  return {hide,render};
}
