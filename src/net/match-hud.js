import {BATTLE_WEAPONS} from '../lib/battle-rules.js';

export function createMatchHud(panel,restoreWeaponUI){
  const host=panel.querySelector('.arenaPilotHud'),column=host.querySelector('.tl');
  const el=id=>document.getElementById(id);
  const nodes=[[document.querySelector('.tl .hp'),column],[document.querySelector('.tl .wbox'),column],
    [document.querySelector('.bc'),host],[el('ret'),host],[el('lock'),host]];
  const anchors=new Map();
  let current=-1,lastHud=-Infinity;
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  function attach(){
    if(anchors.size)return;
    for(const [node,parent] of nodes){
      const marker=document.createComment('campaign HUD');
      node.before(marker); anchors.set(node,marker); parent.append(node);
    }
    const slots=[],steps=[];
    BATTLE_WEAPONS.forEach((weapon,i)=>{
      const row=document.createElement('div');row.className='w';
      const n=document.createElement('span'),name=document.createElement('span'),ammo=document.createElement('span');
      n.className='k';n.textContent='0'+(i+1);name.textContent=weapon.name;ammo.className='am';ammo.id='wam'+i;
      row.append(n,name,ammo);slots.push(row);steps.push(document.createElement('i'));
    });
    el('wdIn').replaceChildren(...slots);el('wchm').replaceChildren(...steps);
    el('ret').classList.remove('safe');el('lock').classList.remove('man');
    host.hidden=false;
  }
  function hide(){
    if(!anchors.size)return;
    for(const [node,marker] of anchors)marker.replaceWith(node);
    anchors.clear();host.hidden=true;current=-1;lastHud=-Infinity;
    el('ret').hidden=true;el('lock').hidden=true;
    delete el('lock').dataset.n;
    restoreWeaponUI();
  }
  function render(now,self,pilot,selected,target,project){
    if(!self||!pilot){hide();return;}
    attach();
    const point=target?project(target.x,target.y+1.3,target.z):project(self.x+Math.sin(self.aim)*self.range,self.y,self.z+Math.cos(self.aim)*self.range);
    const ret=el('ret'),lock=el('lock');
    ret.hidden=!point;ret.classList.toggle('on',Boolean(target));
    if(point)ret.style.transform='translate('+point[0]+'px,'+point[1]+'px)';
    lock.hidden=!target||!point;
    if(target&&point){
      const edge=project(target.x+1.45,target.y+1.3,target.z);
      const size=Math.max(36,Math.min(170,Math.abs((edge?.[0]??point[0]+18)-point[0])*2.6));
      lock.style.transform=ret.style.transform;lock.style.width=lock.style.height=size+'px';
      lock.style.margin=`${-size/2}px 0 0 ${-size/2}px`;
      text(el('lockN'),target.name);el('lockHp').style.width=target.hp+'%';
    }
    if(current!==selected){
      current=selected;
      el('wdIn').style.transition='transform .34s cubic-bezier(.3,1.45,.5,1)';
      el('wdIn').style.transform='translateY('+(-26*selected)+'px)';
      for(const id of ['wdIn','wchm'])[...el(id).children].forEach((child,i)=>child.classList.toggle('on',i===selected));
    }
    const tilt=Math.hypot(self.bodyPitch,self.roll)*180/Math.PI;
    el('hzg').setAttribute('transform',`translate(0 ${Math.max(-18,Math.min(18,self.bodyPitch*120)).toFixed(1)}) rotate(${(self.roll*360/Math.PI).toFixed(1)} 42 23)`);
    if(now-lastHud<70)return;
    lastHud=now;
    text(el('stab'),tilt<.8?'Стаб ●':`Крен ${tilt.toFixed(1)}°`);el('stab').classList.toggle('bad',tilt>=.8);
    text(el('spd'),String(Math.round(Math.hypot(self.vx,self.vz)*3.6)));
    const hp=Math.round(self.hp),hpTxt=el('hpTxt');
    if(!hpTxt.querySelector('small')||hpTxt.firstChild?.textContent!==String(hp))hpTxt.innerHTML=hp+'<small> / 100</small>';
    el('hpFill').style.width=hp+'%';el('hpFill').classList.toggle('bad',hp<30);
    column.querySelector('.hp').classList.toggle('crit',hp<30);
    BATTLE_WEAPONS.forEach((weapon,i)=>{
      const ammo=el('wam'+i);text(ammo,pilot.ammo[i]?String(pilot.ammo[i]):'пусто');
      ammo.classList.toggle('low',pilot.ammo[i]<weapon.capacity*.2);
    });
    const weapon=BATTLE_WEAPONS[selected],reloading=pilot.reload>0&&selected!==0;
    const state=!self.hp?'Подбит':pilot.swap?'Смена':pilot.salvo?'Залп':!pilot.ammo[selected]?'Пусто':
      selected===0?(pilot.hot?'Перегрев':pilot.spin>.92?'Огонь':pilot.spin>0?'Раскрутка':'Готов'):reloading?'Перезарядка':'Готов';
    text(el('wst'),state);el('wst').classList.toggle('bad',pilot.hot||!pilot.ammo[selected]);el('wst').classList.remove('safe');
    el('wbar').style.width=(100*(pilot.swap?1-pilot.swap/350:selected===0?pilot.heat:reloading?1-pilot.reload/(1000*weapon.reload):1))+'%';
    el('wbar').classList.toggle('bad',pilot.hot||!pilot.ammo[selected]);
  }
  return {hide,render};
}
