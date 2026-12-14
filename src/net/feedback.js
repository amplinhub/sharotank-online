import {sO} from '../lib/sound.js';

export function pulse(el,frames,duration=180){
  if(!el?.animate)return;
  el.animate(frames,{duration,easing:'ease-out'});
}
export function reticle(node){
  const ring=document.createElement('span');
  ring.className='focusRing';node.append(ring);
  const mark=document.createElement('strong');mark.className='confirmMark';node.append(mark);
  let ready=false;
  return {
    shot(){pulse(ring,[{scale:'1.28',filter:'brightness(2)'},{scale:'1'}],150);},
    hit(kill){
      mark.textContent=kill?'✦':'×';
      pulse(mark,[{opacity:1,scale:'1.35',color:kill?'#ffc94a':'white'},{opacity:1,scale:'.9'},{opacity:0}],kill?380:185);
      sO(kill?960:1580,kill?330:750,kill?.24:.046,kill?.105:.065,'triangle');
      if(kill)sO(160,52,.34,.15);
    },
    update(progress,empty,type,lock,available){
      ring.style.setProperty('--fill',Math.round(360*Math.max(0,Math.min(1,progress)))+'deg');
      ring.dataset.type=type;ring.classList.toggle('empty',empty);
      node.classList.toggle('captured',!!lock);
      const active=available&&!empty&&progress>=.999;
      if(active&&!ready)pulse(ring,[{filter:'brightness(3)',scale:'1.16'},{filter:'brightness(1)',scale:'1'}],210);
      ready=active;ring.classList.toggle('charged',active);
    }
  };
}
export function roundDisplay(panel,status){
  const box=document.createElement('section');box.className='scoreCard';box.hidden=true;
  panel.append(box);
  let round,beat,lastWarn=-Infinity;
  function clear(){box.hidden=true;status.classList.remove('urgent');round=beat=null;lastWarn=-Infinity;}
  function update(msg,id){
    const final=msg.phase==='playing'&&msg.left<=30000,secs=Math.ceil(msg.left/1000);
    status.classList.toggle('urgent',final);
    if(final&&secs!==beat){
      beat=secs;
      sO(185,115,.16,.066,'triangle');
      sO(secs<=5?880:440,secs<=5?660:330,.115,.038);
      if(secs<=10)sO(83,56,.36,.085);
    }
    box.hidden=!msg.result;
    if(!msg.result)return;
    if(round!==msg.match){
      round=msg.match;
      box.innerHTML='<h3>Итоги боя</h3><table><thead><tr><th>№</th><th>Пилот</th><th>Убийства</th><th>Смерти</th><th>Точность</th></tr></thead><tbody></tbody></table><footer></footer>';
      const roster=new Set(msg.players.map(p=>p.id));
      const rows=msg.result.rows.filter(row=>roster.has(row.id));
      let rank=1;
      rows.forEach((p,i)=>{
        if(i&&rows[i-1].kills!==p.kills)rank=i+1;
        const tr=box.querySelector('tbody').insertRow();tr.classList.toggle('mine',p.id===id);
        for(const value of [rank,p.name,p.kills,p.deaths,p.accuracy==null?'—':p.accuracy+'%'])tr.insertCell().textContent=value;
      });
      sO(330,660,.38,.09,'triangle');
    }
    if(box.dataset.seconds!==String(secs)||!box.lastElementChild.textContent){box.dataset.seconds=String(secs);box.lastElementChild.textContent='Следующая карта через '+secs+' с';}
  }
  function warning(pilot,now,arcs){
    if(!pilot?.warning||now-lastWarn<355)return;
    lastWarn=now;
    sO(590,810,.145,.036);
    for(let i=0;i<4;i++)arcs.push({yaw:i*Math.PI/2,started:now,duration:250,amount:14});
  }
  return {clear,update,warning};
}
