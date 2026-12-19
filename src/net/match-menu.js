export function createMatchMenu(panel,social,{exit,resetInput}){
  const toggle=panel.querySelector('.arenaMenuToggle'),menu=panel.querySelector('#arenaMenu');
  const roster=menu.querySelector('.arenaRoster'),body=roster.querySelector('tbody'),notice=roster.querySelector('p');
  const feed=panel.querySelector('.arenaKillFeed'),grid=menu.querySelector('.arenaMenuGrid');
  const players=menu.querySelector('.arenaPlayers'),profile=document.getElementById('drivers');
  const campaignButton=(id,action)=>{
    const button=document.getElementById(id).cloneNode(true);
    button.removeAttribute('id');button.onclick=action;grid.append(button);return button;
  };
  campaignButton('bDrv2',()=>{setOpen(false);social.open();}).classList.add('arenaProfile');
  const exitButton=campaignButton('bHelp',exit);
  exitButton.classList.add('arenaExit');
  exitButton.querySelector('span').textContent='Выйти в меню';
  const audio=campaignButton('bSnd',()=>{document.getElementById('bSnd').click();updateSound();});
  audio.classList.add('arenaSound');
  grid.append(players);
  const popup=document.createElement('div'),chat=document.createElement('button');
  popup.className='dmenu in-side';popup.hidden=true;chat.type='button';
  chat.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4zM8 10h8"/></svg>Чат';
  popup.append(chat);
  let rows=[],myId,rosterKey='',selected=null,lastKill=0,busy=false;

  function updateSound(){audio.classList.toggle('on',document.getElementById('bSnd').classList.contains('on'));}
  const reply=document.getElementById('drvReply');
  function blocked(){return !reply.hidden||!menu.hidden||!profile.hidden;}
  function syncControls(){
    if(panel.hidden)return;
    document.body.classList.toggle('arena-ui-blocked',blocked());
    if(blocked())resetInput();
  }
  for(const dialog of [profile,reply])new MutationObserver(syncControls).observe(dialog,{attributes:true,attributeFilter:['hidden']});
  function closePopup(){popup.hidden=true;selected=null;popup.remove();}
  function setOpen(open){
    menu.hidden=!open;toggle.setAttribute('aria-expanded',String(open));closePopup();
    if(open){updateSound();drawRoster();}
    syncControls();
  }
  toggle.onclick=()=>setOpen(menu.hidden);
  players.onclick=()=>{
    roster.hidden=!roster.hidden;
    players.setAttribute('aria-expanded',String(!roster.hidden));
    closePopup();drawRoster();
  };
  panel.addEventListener('pointerdown',event=>{
    if(!popup.hidden&&!event.target.closest('.dmenu,.arenaPilotName'))closePopup();
  });

  function drawRoster(){
    if(menu.hidden||roster.hidden)return;
    const key=JSON.stringify([myId,social.account(),rows.map(p=>[p.id,p.name,p.kills,p.deaths,p.profile,p.profile&&social.friend(p.profile.nick)])]);
    if(key===rosterKey)return;
    rosterKey=key;
    body.replaceChildren();
    for(const p of rows){
      const row=body.insertRow(),avatar=row.insertCell(),name=row.insertCell(),starCell=row.insertCell(),stats=row.insertCell();
      avatar.className='arenaAvatar';
      avatar.innerHTML=p.profile?social.avatar(p.profile.av):social.tankIcon;
      const nick=p.profile?.nick,canContact=Boolean(nick&&p.id!==myId&&nick!==social.account());
      const pilot=document.createElement(canContact?'button':'span');
      pilot.className='arenaPilotName';pilot.textContent=p.name+(p.id===myId?' · ты':'');
      name.append(pilot);
      stats.textContent=`${p.kills??0}/${p.deaths??0}`;
      if(!canContact)continue;
      pilot.type='button';
      pilot.onclick=()=>{
        if(selected===nick){closePopup();return;}
        selected=nick;panel.append(popup);popup.hidden=false;
        const rect=pilot.getBoundingClientRect();
        popup.style.left=Math.max(8,Math.min(rect.left,innerWidth-popup.offsetWidth-8))+'px';
        popup.style.top=Math.min(rect.bottom+4,innerHeight-popup.offsetHeight-8)+'px';
        chat.focus();
      };
      const star=document.createElement('button'),friend=social.friend(nick);
      star.type='button';star.className='dstar'+(friend?' on':'');star.textContent=friend?'★':'☆';
      star.setAttribute('aria-label',friend?'Убрать из друзей':'В друзья');
      star.onclick=async()=>{
        if(busy)return;
        if(!social.account()){setOpen(false);social.open();return;}
        busy=true;star.disabled=true;
        try{
          const error=await social.setFriend(nick,!friend);
          notice.hidden=!error;notice.textContent=error||'';
          drawRoster();
        }finally{busy=false;star.disabled=false;}
      };
      starCell.append(star);
    }
  }
  chat.onclick=()=>{
    const nick=selected;
    setOpen(false);
    if(nick)social.open(nick);
  };
  function update(next,id,events,time){
    rows=next;myId=id;
    drawRoster();
    for(const event of events??[]){
      if(event.id<=lastKill)continue;
      lastKill=event.id;
      const age=Math.max(0,time-event.time);
      if(age>=5400)continue;
      const line=document.createElement('li'),icon=document.createElement('span'),victim=document.createElement('span');
      if(event.killer){
        const killer=document.createElement('span');
        if(id!=null&&event.killerId===id)line.className='myKill';
        killer.textContent=event.killer;line.append(killer);
      }
      icon.className='arenaKillIcon';
      icon.innerHTML=event.killer?social.ammoIcons[event.weapon]??'☠':'☠';
      icon.setAttribute('aria-label',event.killer?social.ammoNames[event.weapon]??'Уничтожил':'Самоуничтожение');
      victim.textContent=event.victim;
      line.append(icon,victim);
      line.style.animationDelay=`-${age}ms`;
      line.addEventListener('animationend',()=>line.remove(),{once:true});
      feed.prepend(line);
      if(feed.children.length>4)feed.lastElementChild.remove();
    }
  }
  function clearFeed(){lastKill=0;feed.replaceChildren();}
  function clear(){
    setOpen(false);roster.hidden=true;players.setAttribute('aria-expanded','false');notice.hidden=true;
    rows=[];rosterKey='';body.replaceChildren();clearFeed();document.body.classList.remove('arena-ui-blocked');
  }
  function escape(){
    if(!reply.hidden){document.getElementById('drvRepX').click();return true;}
    if(!profile.hidden){social.close();return true;}
    if(!popup.hidden){closePopup();return true;}
    if(!menu.hidden){setOpen(false);return true;}
    return false;
  }
  return {update,clear,clearFeed,blocked,escape};
}
