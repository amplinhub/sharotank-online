import {sO} from '../lib/sound.js';

export function pulse(el,frames,duration=180){
  if(!el?.animate)return;
  el.animate(frames,{duration,easing:'ease-out'});
}
export function reticle(node){
  const ns='http://www.w3.org/2000/svg';
  const ring=document.createElementNS(ns,'svg');
  ring.setAttribute('viewBox','0 0 34 34');
  ring.classList.add('aimShape');node.append(ring);
  const contours={
    cn:'M17 1H31L33 3V31L31 33H3L1 31V3L3 1Z',
    rail:'M17 0L34 17L17 34L0 17Z',
    rk:'M17 0L34 17L17 34L0 17Z',
    mg:'M11 8L17 5L23 8 M26 11L29 17L26 23 M23 26L17 29L11 26 M8 23L5 17L8 11'
  };
  const paths=['shadow','track','progress','pin'].map(name=>{
    const path=document.createElementNS(ns,'path');path.classList.add(name);
    path.setAttribute('pathLength','100');ring.append(path);return path;
  });
  const progressPath=paths[2];
  let previousType,previousFill,previousPin;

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
    update(progress,empty,type,lock,available,heat=0,spin=0,overheated=false){
      if(type!==previousType){
        previousType=type;previousFill=-1;ring.dataset.type=type;
        for(let i=0;i<3;i++)paths[i].setAttribute('d',contours[type]||contours.cn);
      }
      const mg=type==='mg';
      if(mg){
        ring.style.setProperty('--gap',String((1.08-.28*spin+.36*heat).toFixed(2)));
        if(overheated)progress=1-heat;
      }
      const pin=empty?'M10 22L22 10L24 12L12 24Z':mg?'M17 14.8L19.2 17L17 19.2L14.8 17Z':'';
      if(pin!==previousPin){paths[3].setAttribute('d',pin);previousPin=pin;}
      const fill=empty?0:Math.round(100*Math.max(0,Math.min(1,progress)));
      if(fill!==previousFill){
        progressPath.setAttribute('stroke-dasharray',(mg?fill/4:fill)+' 100');
        progressPath.style.visibility=fill?'visible':'hidden';previousFill=fill;
      }
      ring.classList.toggle('hot',mg&&heat>.65);
      ring.classList.toggle('lockout',mg&&overheated);
      ring.classList.toggle('empty',empty);
      node.classList.toggle('captured',!!lock);
      const active=available&&!empty&&progress>=.999;
      if(active&&!ready&&!mg)pulse(ring,[{filter:'brightness(3)',scale:'1.16'},{filter:'brightness(1)',scale:'1'}],210);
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
