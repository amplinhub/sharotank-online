import {sheetsCall} from './sheets.js';
import {version} from '../../package.json';

export function setupReview(getNick,saveKey){
  const el=id=>document.getElementById(id);
  const dialog=el('review'),form=el('reviewForm'),input=el('reviewText'),send=el('reviewSend');
  const error=el('reviewError'),thanks=el('reviewThanks');
  let visits=0,visitor='unknown',key=crypto.randomUUID?.().replaceAll('-','');
  if(!key)key=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  let sent=0,pending=false;
  try{
    const count=Number(localStorage.getItem('sharoVisits'))||0;
    visitor=count||localStorage.getItem(saveKey)?'return':'first';
    visits=count+1;
    localStorage.setItem('sharoVisits',String(visits));
    key=localStorage.getItem('sharoReviewKey')||key;
    localStorage.setItem('sharoReviewKey',key);
    sent=Number(localStorage.getItem('sharoReviewSent'))||0;
  }catch{visitor='unknown';visits=0;}
  let mode='menu',time=0,frames=0;
  function update(){
    el('reviewCount').textContent=input.value.length+' / 200';
    send.disabled=pending||!input.value.trim()||input.value.length>200;
    send.textContent=pending?'Отправка…':'Отправить';
    input.readOnly=pending;
  }
  el('bReview').onclick=()=>{
    dialog.showModal();update();
    if(!form.hidden)input.focus();
  };
  dialog.addEventListener('close',()=>{
    if(!thanks.hidden){form.hidden=false;thanks.hidden=true;}
  });
  el('reviewClose').onclick=()=>dialog.close();
  dialog.onkeydown=e=>e.stopPropagation();
  input.oninput=()=>{error.textContent='';update();};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(pending||send.disabled)return;
    if(Date.now()-sent<60000){error.textContent='Можно отправлять один отзыв в минуту.';return;}
    pending=true;error.textContent='';update();
    const reply=await sheetsCall('review',{text:input.value.trim(),nick:getNick()||'',key,visitor,visits,
      seconds:Math.round(time),mode,device:matchMedia('(pointer: coarse)').matches?'touch':'desktop',
      fps:time?Math.round(frames/time):0,version});
    pending=false;
    if(reply.ok){
      thanks.textContent=reply.mailed===false?'Спасибо! Отзыв сохранён для автора.':'Спасибо за отзыв! Он поможет улучшить игру.';
      sent=Date.now();
      try{localStorage.setItem('sharoReviewSent',String(sent));}catch{/* Storage is optional. */}
      form.hidden=true;thanks.hidden=false;input.value='';
      if(dialog.open)el('reviewClose').focus();
    }else error.textContent=reply.err==='unconfigured'?'Получатель отзывов пока не настроен.':
      reply.err==='spam'?'Можно отправлять один отзыв в минуту.':
      reply.err==='limit'?'Дневной лимит отзывов исчерпан. Попробуй завтра.':
        'Не удалось подтвердить отправку. Текст сохранён в окне, попробуй позже.';
    update();
  };
  return (dt,current)=>{
    if(document.hidden||dt<=0||dt>1)return;
    mode=current;time+=dt;frames++;
  };
}
