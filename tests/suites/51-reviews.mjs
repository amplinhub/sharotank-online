import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
export const tests=[{name:'Apps Script — только POST, лимит длины, адрес, квоты и сбои почты',browser:false,run(){
  let state,now=5000,locked=false,quota=20;
  const mails=[];
  const api={Date:class extends Date {static now(){return now;}},LockService:{getScriptLock:()=>({
    waitLock(){assert.ok(!locked);locked=true;},releaseLock(){locked=false;}
  })},ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='SHAROTANK_REVIEW_TO'?'owner@example.invalid':state,setProperty:(k,v)=>{state=v;}})},
  MailApp:{getRemainingDailyQuota:()=>quota,sendEmail(...args){assert.ok(!locked);mails.push(args);}}};
  runInNewContext(readFileSync('server/sheets/Code.gs','utf8'),api);
  api.gasHash=s=>s;
  const params={a:'review',text:'Тест',visitor:'return',nick:'Пилот',pin:'9988',mode:'duel',key:'a'.repeat(32)};
  const post=opt=>api.doPost({parameter:{...params,...opt}});
  assert.equal(api.doGet({parameter:params}).ok,false);
  assert.equal(post({text:'  '}).ok,false);
  assert.equal(post({text:'Ф'.repeat(201)}).ok,false);
  assert.equal(post({text:'Ф'.repeat(200)}).ok,true);
  assert.equal(mails.length,1);
  assert.deepEqual(mails[0].slice(0,2),['owner@example.invalid','sharotank']);
  assert.match(mails[0][2],/Пилот[\s\S]*Повторный[\s\S]*Снайперская/);
  assert.doesNotMatch(mails[0][2],/9988|aaaaaaaa/);
  assert.equal(post().err,'spam');now+=60000;
  quota=0;assert.equal(post().err,'limit');
  quota=1;assert.ok(post().ok);
  state=JSON.stringify({...JSON.parse(state),count:80});now+=60000;
  assert.equal(post().err,'limit');
  now+=86400000;
  api.MailApp.sendEmail=()=>{throw Error('offline');};
  assert.equal(post().err,'server');assert.equal(mails.length,2);
}}];
