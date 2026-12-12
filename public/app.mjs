import { build, validate, totals, today, sum, reminderCalendar, calendarFor, shiftMonth, completionFor } from './logic.mjs';
const $=id=>document.getElementById(id), fmt=new Intl.NumberFormat('zh-TW'), money=n=>'NT$ '+fmt.format(n);
const date=s=>s?s.replaceAll('-','/'):'—';
let plans=[],draft=[],editing=null,db,working=false,toastTimer,undoAction,installEvent;
let day=today(),month=day.slice(0,7),route='home';
const expanded=new Set();
let planFilter="all";
function connect(){return new Promise((resolve,reject)=>{const req=indexedDB.open('liuqiu-installment-book',1);req.onupgradeneeded=()=>req.result.createObjectStore('data');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('請先關閉其他帳本分頁。'));});}
function retrieve(){return new Promise((res,rej)=>{let req=db.transaction('data').objectStore('data').get('plans');req.onsuccess=()=>res(req.result??[]);req.onerror=()=>rej(req.error);});}
async function change(mutator){
 if(working||!db)return false;
 working=true;for(const k of ['add','homeAdd','quickPay'])$(k).disabled=true;
 try{
  plans=await new Promise((res,rej)=>{
   const tx=db.transaction('data','readwrite'),s=tx.objectStore('data'),q=s.get('plans');let next,err;
   q.onsuccess=()=>{try{next=validate(mutator(validate(q.result??[])));s.put(next,'plans')}catch(e){err=e;tx.abort()}};
   tx.oncomplete=()=>res(next);tx.onabort=()=>rej(err||tx.error||Error('儲存未成功'));tx.onerror=()=>{};
  });
  render();void pushSync();return true;
 }catch(e){notify(e.message||'儲存失敗，資料未變更。');return false}
 finally{working=false;for(const k of ['add','homeAdd','quickPay'])$(k).disabled=false}
}
function el(tag,text,cls){let e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function btn(text,fn){let e=el('button',text,'plain');e.type='button';e.onclick=fn;return e}
function notify(msg,undo){clearTimeout(toastTimer);$('notice').textContent=msg;$('toast').hidden=false;$('undo').hidden=!undo;undoAction=undo;toastTimer=setTimeout(()=>{$('toast').hidden=true;undoAction=null},undo?8500:4200);}
$('undo').onclick=()=>{const a=undoAction;undoAction=null;$('toast').hidden=true;if(a)a()};
function render(){
 const t=totals(plans);showDesktopQueue(t.open);
 $('balance').textContent=money(t.remaining);
 $('fill').style.width=(t.all?100*(t.all-t.remaining)/t.all:0)+'%';
 $('progress').textContent='已繳 '+t.paid+'／'+t.count+' 期';
 $('remaining').textContent='剩 '+t.open.length+' 期';
 const n=t.open[0],f=t.open.at(-1);
 $('quickPay').hidden=!n; $('quickPay').onclick=n?()=>mark(n.planId,n.id,null,today(),true):null;
 if(route==='calendar')drawCalendar();
 const now=today(), edge=new Date(now);edge.setUTCDate(edge.getUTCDate()+7);
 const late=t.open.filter(x=>x.due<now).length, soon=t.open.filter(x=>x.due>=now&&x.due<=edge.toISOString().slice(0,10)).length;
 $('dueAlert').hidden=!late&&!soon;
 $('dueText').textContent=[late?'已有 '+late+' 期逾期':'',soon?'未來 7 天有 '+soon+' 期待繳':''].filter(Boolean).join('，');
 maybeNotify(now,late,soon);
 $('next').textContent=date(n?.due);$('nextLabel').textContent=n?(n.due<today()?'已逾期 · ':'')+n.name+' · '+money(n.amount):'沒有待繳項目';
 $('finishLabel').textContent=(!f&&t.lastPaid)?'最後繳款':'預計繳完';
 $('finish').textContent=date(f?.due||t.lastPaid);$('finishHint').textContent=f?(f.due<today()?'最後一期已過期':'依最後一期排定日期'):(t.lastPaid?'全部已繳清':'尚無分期');
 $('count').textContent=plans.length?'共 '+plans.length+' 筆，按最近到期排列':'新增一筆，就能開始記錄';
 const list=$('list');list.replaceChildren();
 const recent=plans.filter(p=>completionFor(p)).sort((a,b)=>completionFor(b).paid.localeCompare(completionFor(a).paid))[0];
 $('recentCompletion').hidden=!recent;$('recentCompletion').replaceChildren();
 if(recent)$('recentCompletion').append(completionCard(recent,true));

 const openCount=plans.filter(p=>!completionFor(p)).length;
 const stats=[plans.length,openCount,plans.length-openCount];
 document.querySelectorAll('[data-plan-filter]').forEach((b,i)=>{
  b.querySelector('small').textContent=stats[i];
  b.setAttribute('aria-pressed',String(planFilter===b.dataset.planFilter));
 });
 if(!plans.length){list.append(el('div','還沒有分期。按「新增分期」就能開始記錄。','empty'));return;}
 const order=p=>p.items.filter(x=>!x.paidAt).map(x=>x.due).sort()[0]||'9999-99-99';
 const visible=plans.filter(p=>planFilter==='all'||(planFilter==='done')===Boolean(completionFor(p)));
 if(!visible.length){list.append(el('div',planFilter==='done'?'還沒有已繳清的分期。':'目前沒有進行中的分期。','empty'));return;}
 [...visible].sort((a,b)=>order(a).localeCompare(order(b))).forEach(p=>{
  const remaining=p.items.filter(x=>!x.paidAt),n=[...remaining].sort((a,b)=>a.due.localeCompare(b.due))[0],done=!remaining.length;
  const countPaid=p.items.length-remaining.length;
  const d=el('details',undefined,'plan plan-v5');d.open=expanded.has(p.id);d.ontoggle=()=>d.open?expanded.add(p.id):expanded.delete(p.id);
  const head=el('summary',undefined,'plan-overview'), identity=el('div',undefined,'plan-identity'), name=el('div',undefined,'plan-name'), icon=el('span',undefined,'plan-icon');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href',done?'#i-check':'#i-wallet');svg.setAttribute('aria-hidden','true');svg.append(use);icon.append(svg);
  name.append(el('h3',p.name),el('span',done?'已繳清':n.due<today()?'有逾期':'進行中','plan-status '+(done?'cleared':n.due<today()?'late':'active')));
  const value=el('div',undefined,'plan-value');value.append(el('small',done?'已付全額':'剩餘金額'),el('strong',money(done?p.total:sum(remaining))));
  identity.append(icon,name,value);
  const track=el('span',undefined,'plan-track'),fill=el('span'),metadata=el('div',undefined,'plan-meta');
  fill.style.width=(countPaid/p.items.length*100)+'%';track.append(fill);track.setAttribute('aria-hidden','true');
  metadata.append(el('span','已繳 '+countPaid+' / '+p.items.length+' 期'),el('span',n?'下期 '+date(n.due):'已完成全部期數'));
  const expand=el('div',undefined,'plan-expand');expand.append(el('span','查看明細','expand-open'),el('span','收合明細','expand-close'));
  const arrow=svg.cloneNode(true);arrow.firstChild.setAttribute('href','#i-arrow');expand.append(arrow);
  head.append(identity,track,metadata,expand);d.append(head);
  const body=el('div',undefined,'plan-body');const info=el('div',undefined,'plan-body-head');info.append(el('strong','每期紀錄'),btn('編輯',()=>open(p)));body.append(info);
  if(done)body.append(completionCard(p));
  const rows=el('ol',undefined,'plan-payments');p.items.forEach((r,i)=>{
   const li=el('li',undefined,r.paidAt?'is-paid':''),desc=el('div',undefined,'plan-payment-date');
   desc.append(el('strong','第 '+(i+1)+' 期'),el('small',date(r.due)+(r.paidAt?' · 已繳':r.due<today()?' · 逾期':''),!r.paidAt&&r.due<today()?'late-text':''));
   if(r.paidAt)desc.append(el('small','付款日 '+date(r.paidAt),'paid-date'));
   const action=el('div',undefined,'plan-payment-action');action.append(el('strong',money(r.amount)),btn(r.paidAt?'取消已繳':'標記已付款',()=>mark(p.id,r.id,r.paidAt,r.paidAt?null:today(),true)));
   li.append(desc,action);rows.append(li);
  });
  body.append(rows);d.append(body);list.append(d);
 });

}
async function mark(pid,rid,old,value,canUndo){
 if(await change(ps=>{const r=ps.find(p=>p.id===pid)?.items.find(x=>x.id===rid);if(!r||r.paidAt!==old)throw Error('付款狀態已變更，請重新整理。');r.paidAt=value;return ps})){
  const finished=value&&plans.find(p=>p.id===pid&&completionFor(p));
  notify(finished?'這筆分期已繳清':value?'已記錄這一期付款':'已恢復這一期為未付款',canUndo?()=>mark(pid,rid,value,old,false):null);
  if(finished&&canUndo)showCompletedCard(finished);
 }
}
function open(p){
 editing=p?.id??null;draft=structuredClone(p?.items??[]);
 $('editTitle').textContent=p?'編輯分期':'新增分期';
 $('name').value=p?.name??'';$('total').value=p?.total??'';$('terms').value=p?.items.length??3;
 $('start').value=p?.items[0]?.due??today();$('paid').value=0;
 $('paidField').hidden=!!p;$('terms').readOnly=!!p;$('start').readOnly=!!p;$('generate').hidden=!!p;
 $('formError').textContent='';showRows();$('editor').showModal();sizeEditorForKeyboard();
}
function difference(){
 const delta=Number($('total').value)-sum(draft);
 $('diff').classList.toggle('diff-error',!!draft.length&&delta!==0);
 $('diff').textContent=!draft.length?'先輸入總額與期數，就能預覽每期明細。':delta===0?'明細合計 '+money(sum(draft))+'，與總額一致。': '明細合計 '+money(sum(draft))+'，'+(delta>0?'還差 ':'超出 ')+money(Math.abs(delta))+'。';
}
function showRows(){
 const s=$('schedule');s.replaceChildren();draft.forEach((r,i)=>{
  const row=el('div'),a=el('label','到期日'),b=el('label','金額（元）');
  const d=el('input'),m=el('input');d.type='date';d.value=r.due;d.required=true;
  m.type='number';m.min=1;m.max=999999999;m.inputMode='numeric';m.value=r.amount;m.required=true;
  d.oninput=()=>{r.due=d.value};m.oninput=()=>{r.amount=Number(m.value);difference()};
  d.readOnly=m.readOnly=Boolean(editing&&r.paidAt);
  a.append(d);b.append(m);row.append(el('span',String(i+1).padStart(2,'0')),a,b);s.append(row);
 });difference();
}
function generate(){
 try{draft=build(Number($('total').value),Number($('terms').value),$('start').value,Number($('paid').value));$('formError').textContent='';showRows();return true}
 catch(e){$('formError').textContent=e.message;return false}
}
$('generate').onclick=generate;$('total').oninput=difference;
for(const k of ['terms','start','paid'])$(k).onchange=()=>{if(!editing&&draft.length){draft=[];showRows()}};
$('planForm').onsubmit=async e=>{
 e.preventDefault();if(working)return;
 if(!draft.length&&!generate())return;
 const id=editing??crypto.randomUUID(),entry={id,name:$('name').value,total:Number($('total').value),items:structuredClone(draft)};
 try{validate([entry])}catch(err){$('formError').textContent=err.message;return}
 if(await change(ps=>{
  let old=ps.find(x=>x.id===id);
  if(editing&&(!old||old.items.some((r,i)=>r.id!==entry.items[i]?.id||r.paidAt!==entry.items[i]?.paidAt)))throw Error('付款紀錄已更新，請重新開啟編輯。');
  return editing?ps.map(p=>p.id===id?entry:p):[...ps,entry];
 })){ $('editor').close();expanded.add(id);render();const finished=!editing&&plans.find(p=>p.id===id&&completionFor(p));if(finished)showCompletedCard(finished);notify('分期已儲存');}
};
$('add').onclick=$('homeAdd').onclick=()=>open();
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('export').onclick=async()=>{try{if(!db)throw Error('本機帳本尚未開啟。');let blob=new Blob([JSON.stringify({format:'liuqiu-installments',version:1,plans:validate(await retrieve())},null,2)],{type:'application/json'});let u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download='分期帳本-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);$('importStatus').textContent='已產生備份檔。'}catch(e){$('importStatus').textContent=e.message}};
$('import').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 try{
 if(f.size>10_000_000)throw Error('備份檔超過 10 MB。');
 const v=JSON.parse(await f.text());if(v?.format!=='liuqiu-installments'||v.version!==1)throw Error('這不是支援的分期帳本備份。');
 const p=validate(v.plans);let added=0;
 if(await change(ps=>{const ids=new Set(ps.map(x=>x.id)),fresh=p.filter(x=>!ids.has(x.id));added=fresh.length;return [...ps,...fresh]}))$('importStatus').textContent='已新增 '+added+' 筆，跳過 '+(p.length-added)+' 筆重複資料，不覆蓋原本帳本。';
 }catch(err){$('importStatus').textContent=err instanceof SyntaxError?'讀不到備份 JSON。':err.message;}
};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installEvent)await installEvent.prompt();installEvent=null;$('install').hidden=true};
window.addEventListener('focus',async()=>{if(db&&!working&&!$('editor').open){try{plans=validate(await retrieve());render()}catch{}}});
(async()=>{try{db=await connect();plans=validate(await retrieve());render();$('add').disabled=$('homeAdd').disabled=false;void pushSync();}catch{$('progress').textContent='無法讀取本機帳本';$('list').append(el('div','請確認瀏覽器允許網站儲存資料，再重新整理。','empty'))}})();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

function maybeNotify(day,late,soon){
 if(pushRead()||!late&&!soon||!('Notification' in window)||Notification.permission!=='granted'||!navigator.serviceWorker)return;
 try{if(localStorage.getItem('installment-notice-day')===day)return;localStorage.setItem('installment-notice-day',day);}catch{return;}
 navigator.serviceWorker.ready.then(r=>r.showNotification('分期繳款提醒',{body:'有逾期或即將到期的分期，點這裡查看。',tag:'installment-due',icon:'./icon-192.png'})).catch(()=>{});
}
$('notification').hidden=!('Notification' in window)||!navigator.serviceWorker;
$('notification').onclick=async()=>{
 try{let p=await Notification.requestPermission();$('reminderStatus').textContent=p==='granted'?'已開啟：帳本開啟時，若有近期應繳會發通知。關閉帳本後請使用行事曆提醒。':'未開啟網頁通知，可改用行事曆提醒。';render();}
 catch{$('reminderStatus').textContent='此瀏覽器不支援網頁通知，可改用行事曆提醒。';}
};
$('calendar').onclick=async()=>{
 try{
 if(!db)throw Error('本機帳本尚未開啟。');
 const data=reminderCalendar(validate(await retrieve()));if(!data)throw Error('沒有今天以後的待繳期數可以匯出。');
 const u=URL.createObjectURL(new Blob([data],{type:'text/calendar;charset=utf-8'})),a=el('a');a.href=u;a.download='分期繳款提醒.ics';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);
 $('reminderStatus').textContent='已產生行事曆檔案。請打開檔案並加入行事曆，確認提醒有啟用。';
 }catch(e){$('reminderStatus').textContent=e.message;}
};
// 導覽用網址錨點，保留上一頁手勢與離線能力。
function showRoute(scroll=true){
 const hash=location.hash.slice(1);
 route=['home','plans','calendar','settings'].includes(hash)?hash:'home';
 $('deskTitle').textContent={home:'總覽',plans:'分期',calendar:'月曆',settings:'設定'}[route];
 document.querySelectorAll('[data-page]').forEach(p=>{p.hidden=p.dataset.page!==route;});
 document.querySelectorAll('[data-tab]').forEach(a=>{if(a.dataset.tab===route)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
 if(route==='calendar')drawCalendar();
 if(route==='settings')queueMicrotask(()=>pushConfig());
 if(scroll)window.scrollTo(0,0);
}
function drawCalendar(keepFocus=false){
 const {weekday,last,days,scheduled,paid,unpaid}=calendarFor(plans,month);
 const [y,m]=month.split('-');$('monthTitle').textContent=y+' 年 '+Number(m)+' 月';
 $('prevMonth').disabled=month<='1900-01';$('nextMonth').disabled=month>='9999-12';
 const metrics=$('monthTotals');metrics.replaceChildren();
 for(const [label,n] of [['當月應繳',scheduled],['已繳',paid],['還差',unpaid]]){const box=el('div');box.append(el('small',label),el('strong',money(n)));metrics.append(box);}
 const grid=$('calendarDays');grid.replaceChildren();
 for(let i=0;i<weekday;i++){const pad=el('span');pad.setAttribute('aria-hidden','true');grid.append(pad);}
 for(let i=1;i<=last;i++){
  const key=month+'-'+String(i).padStart(2,'0'),entries=days.get(key)??[];
  const button=btn(String(i),()=>{day=key;drawCalendar(true);});button.className='calendar-day';
  button.dataset.date=key;button.setAttribute('aria-label',date(key)+(entries.length?'，'+entries.length+' 筆繳款':''));
  button.setAttribute('aria-pressed',String(key===day));if(key===today())button.classList.add('is-today');
  if(entries.length){const dot=el('span',undefined,entries.some(x=>!x.paidAt)?'dot open':'dot paid');dot.setAttribute('aria-hidden','true');button.append(dot);}
  grid.append(button);
 }
 const rows=$('dayRows');rows.replaceChildren();
 $('dayTitle').textContent=date(day)+'｜繳款明細';
 const entries=days.get(day)??[];
 if(!entries.length)rows.append(el('p','這天沒有排定繳款。','empty'));
 for(const r of entries){
  const line=el('div',undefined,'calendar-payment'),text=el('div');
  text.append(el('strong',r.name+' · 第 '+r.term+' 期'),el('small',money(r.amount)+'｜'+(r.paidAt?'已繳 '+date(r.paidAt):r.due<today()?'已逾期':'待繳')));
  const b=btn(r.paidAt?'取消已繳':'標記已付款',()=>mark(r.planId,r.id,r.paidAt,r.paidAt?null:today(),true));line.append(text,b);rows.append(line);
 }
 if(keepFocus)grid.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
}
for(const [key,delta] of [['prevMonth',-1],['nextMonth',1]])$(key).onclick=()=>{
 month=shiftMonth(month,delta);day=today().startsWith(month+'-')?today():month+'-01';drawCalendar();
};
window.addEventListener('hashchange',()=>showRoute());showRoute(false);

function completionCard(p,overview=false){
 const v=completionFor(p),card=el('article',undefined,'completion-card');
 const badge=el('div','✓  分期已完成','completion-badge'), title=el(overview?'h2':'h3',p.name);
 const grid=el('div',undefined,'completion-grid');
 for(const [k,value] of [['分期期間',date(v.start)+' 至 '+date(v.end)],['全額',money(v.total)],['期數','共 '+v.terms+' 期']]){
  const block=el('div');block.append(el('small',k),el('strong',value));grid.append(block);
 }
 card.append(badge,title,grid,el('p','實際繳清日 '+date(v.paid),'completion-date'),el('p',v.message,'completion-copy'));
 if(!overview){const b=btn('刪除這筆分期',()=>confirmRemove(p));b.classList.add('delete-plan');card.append(b);}
 return card;
}
function showCompletedCard(p){
 $('completedBody').replaceChildren(completionCard(p,true));$('completedDialog').showModal();
}
let deleteId=null;
function confirmRemove(p){
 deleteId=p.id;
 $('deleteName').textContent='「'+p.name+'」的分期和付款紀錄會從此裝置移除。';
 $('deleteDialog').showModal();
}
$('confirmDelete').onclick=async()=>{
 const id=deleteId;let removed;
 if(!id)return;
 if(await change(ps=>{
  removed=ps.find(p=>p.id===id);
  if(!completionFor(removed))throw Error('只有已繳清的分期可以刪除。');
  return ps.filter(p=>p.id!==id);
 })){
  $('deleteDialog').close();expanded.delete(id);
  notify('已刪除這筆分期',async()=>{if(await change(ps=>{if(ps.some(p=>p.id===id))throw Error('這筆分期已存在，不會重複恢復。');return [...ps,removed]}))notify('已恢復分期及付款紀錄');});
 }
};

// 清單篩選只改顯示，不會改動帳目。
document.querySelectorAll("[data-plan-filter]").forEach(b=>b.onclick=()=>{planFilter=b.dataset.planFilter;render();});

const pushApi='https://installment-book-reminders.minxuan1009.workers.dev';
const pushStore='installment-background-v1';
let pushKey='',pushChain=Promise.resolve(),pushFingerprint='',pushConfigTask;
const pushSupported=window.isSecureContext&&'Notification' in window&&'PushManager' in window&&'serviceWorker' in navigator;
const pushRead=()=>{try{return JSON.parse(localStorage.getItem(pushStore));}catch{return null;}};
const base64u=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const keyBytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const pushMsg=s=>{$('backgroundStatus').textContent=s};
const pushErrors={pair:'配對碼不符，或此裝置需重新配對。',rate:'測試通知每分鐘最多一次。',subscription:'目前瀏覽器的通知服務不支援。',server:'提醒服務暫時無法連線。',capacity:'已達此帳本的通知裝置上限。',delivery:'通知服務未接受這次測試，請稍後重試。'};
async function pushRequest(path,device,body={}){
 const r=await fetch(pushApi+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.token},body:JSON.stringify({id:device.id,...body}),cache:'no-store',credentials:'omit'});
 const data=await r.json();
 if(!r.ok||!data.ok){const e=Error(pushErrors[data.code]||'無法同步推播，請確認網路後再試。');e.code=data.code;throw e;}
 return data;
}
function pushUi(){
 const has=Boolean(pushRead());
 $('pushEnroll').hidden=has||!pushSupported;$('pushActions').hidden=!has;
 if(!pushSupported&&!has)pushMsg('iPhone 請先由 Safari 加入主畫面，再從圖示開啟；也可使用行事曆提醒。');
}
async function pushConfig(){
 if(!pushSupported||pushKey)return;
 if(!pushConfigTask)pushConfigTask=fetch(pushApi+'/config',{cache:'no-store',credentials:'omit'}).then(async r=>{
  const d=await r.json();if(!r.ok||!d.ok||typeof d.key!=='string')throw Error();pushKey=d.key;
 }).catch(()=>{pushMsg('推播服務暫時無法連線，請稍後再試。');}).finally(()=>{pushConfigTask=null});
 return pushConfigTask;
}
function datesForPush(){
 const now=today();return [...new Set(plans.flatMap(p=>p.items.filter(r=>!r.paidAt&&r.due>=now).map(r=>r.due)))].sort().slice(0,1000);
}
function pushSync(force=false){
 if(!pushRead()||!pushSupported||!db)return Promise.resolve();
 pushChain=pushChain.catch(()=>{}).then(async()=>{
  const device=pushRead();if(!device)return;
  if(Notification.permission!=='granted'){pushMsg('手機通知權限已關閉；可取消配對以移除提醒。');return;}
  const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();
  if(!sub){pushMsg('此裝置的訂閱已失效，請關閉後重新配對。');return;}
  const dates=datesForPush(),obj=sub.toJSON();
  const fp=JSON.stringify([obj.endpoint,dates]);if(!force&&fp===pushFingerprint)return;
  try{
   const data=await pushRequest('/sync',device,{subscription:obj,dates});pushFingerprint=fp;
   pushMsg(data.count?'自動推播已開啟 · 已排 '+data.count+' 個提醒日。':'自動推播已開啟 · 目前沒有待提醒日期。');
  }catch(e){pushMsg(e.message);}
 });
 return pushChain.catch(()=>{pushMsg('暫時無法同步，下次上線會重試。');});
}
$('enableBackground').onclick=async()=>{
 if(!db){pushMsg('請等帳本讀取完成。');return;}
 const pair=$('pushPair').value.trim();if(!pair){pushMsg('請輸入專用配對碼。');return;}
 if(!pushKey){await pushConfig();pushMsg(pushKey?'設定已讀取，再按一次開啟。':'目前無法連線到推播服務。');return;}
 const b=$('enableBackground');b.disabled=true;
 try{
  // 權限請求必須來自使用者點擊，尤其是 iPhone 主畫面 App。
  const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('未允許通知。可在手機設定開啟後再試。');
  const reg=await navigator.serviceWorker.ready;
  const sub=(await reg.pushManager.getSubscription())??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(pushKey)});
  const device={id:crypto.randomUUID(),token:base64u(crypto.getRandomValues(new Uint8Array(32)))};
  const dates=datesForPush();const data=await pushRequest('/sync',device,{pair,subscription:sub.toJSON(),dates});
  try{localStorage.setItem(pushStore,JSON.stringify(device));}catch{
   await pushRequest('/disable',device);throw Error('瀏覽器不允許保存裝置資訊，未啟用推播。');
  }
  $('pushPair').value='';pushUi();pushMsg(data.count?'自動推播已開啟 · 已排 '+data.count+' 個提醒日。':'自動推播已開啟 · 目前沒有待提醒日期。');
 }catch(e){pushMsg(e.message||'無法開啟手機推播。');}finally{b.disabled=false;}
};
$('testBackground').onclick=async()=>{const device=pushRead();if(!device)return;try{await pushRequest('/test',device);pushMsg('測試已送交通知服務，請看手機通知。');}catch(e){pushMsg(e.message);}};
$('disableBackground').onclick=async()=>{const device=pushRead();if(!device)return;try{
 await pushChain.catch(()=>{});await pushRequest('/disable',device);localStorage.removeItem(pushStore);pushFingerprint='';const reg=await navigator.serviceWorker.ready;await (await reg.pushManager.getSubscription())?.unsubscribe().catch(()=>{});pushUi();pushMsg('已關閉推播並移除此裝置的排程。');
 }catch(e){pushMsg('尚未關閉：'+e.message);}};
window.addEventListener('online',()=>pushSync(true));
window.addEventListener('focus',()=>pushSync());
pushUi();if(route==='settings')void pushConfig();

// iPhone 鍵盤開啟後，使用實際可見高度限制編輯底板，避免主要按鈕被遮住。
const editorViewport=window.visualViewport;
function sizeEditorForKeyboard(){
 if(!editorViewport||!$('editor').open||!matchMedia('(max-width:620px)').matches)return;
 const d=$('editor'),visible=Math.floor(editorViewport.height);
 const hidden=Math.max(0,Math.round(document.documentElement.clientHeight-visible-editorViewport.offsetTop));
 d.style.setProperty('--sheet-height',visible+'px');
 d.style.setProperty('--sheet-keyboard',hidden>100?hidden+'px':'0px');
}
if(editorViewport){
 editorViewport.addEventListener('resize',sizeEditorForKeyboard,{passive:true});
 editorViewport.addEventListener('scroll',sizeEditorForKeyboard,{passive:true});
 $('editor').addEventListener('close',()=>{for(const k of ['--sheet-height','--sheet-keyboard'])$('editor').style.removeProperty(k);});
}

function showDesktopQueue(open){
 if(!matchMedia('(min-width:1024px)').matches){$('queueRows').replaceChildren();return;}
 const list=$('queueRows'),items=open.slice(0,6);
 list.replaceChildren();
 $('queueInfo').textContent=open.length?'按日期排列，顯示最接近的 '+items.length+' 筆。':'目前沒有待繳項目。';
 $('queueTable').hidden=!items.length;
 for(const row of items){
  const tr=el('tr'),dateCell=el('td',date(row.due)), late=row.due<today();
  tr.append(el('td',row.name),dateCell,el('td',money(row.amount)),el('td',late?'已逾期':'待繳',late?'queue-late':''));
  list.append(tr);
 }
}
matchMedia('(min-width:1024px)').addEventListener('change',()=>showDesktopQueue(totals(plans).open));
