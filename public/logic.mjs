// 金額以整數新台幣元保存，日期一律採日曆日字串。
export const sum=(a)=>a.reduce((s,x)=>s+x.amount,0);
export const validDate=(s)=>typeof s==='string'&&/^[1-9]\d{3}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const validAmount=(n)=>Number.isSafeInteger(n)&&n>0&&n<=999999999;
export function build(total,count,start,paid=0){
 if(!validAmount(total)||!Number.isInteger(count)||count<1||count>120||total<count||!validDate(start)||!Number.isInteger(paid)||paid<0||paid>count)throw Error('請輸入有效日期、期數與總額，每期至少 NT$1。');
 let [y,m,d]=start.split('-').map(Number);let base=Math.floor(total/count);
 return Array.from({length:count},(_,i)=>{
  const month=m-1+i,Y=y+Math.floor(month/12),M=month%12;
  if(Y>9999)throw Error('分期日期超過可用範圍。');
  const day=Math.min(d,new Date(Date.UTC(Y,M+1,0)).getUTCDate());
  const due=[Y,String(M+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  return {id:crypto.randomUUID(),due,amount:base+(i===count-1?total%count:0),paidAt:i<paid?today():null};
 });
}
export function validate(data){
 if(!Array.isArray(data)||data.length>500)throw Error('備份格式有誤或超過 500 筆。');
 const ids=new Set(),key=(s)=>typeof s==='string'&&/^[\w-]{1,80}$/.test(s);
 return data.map(p=>{
  if(!p||!key(p.id)||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>60||!validAmount(p.total)||!Array.isArray(p.items)||!p.items.length||p.items.length>120)throw Error('有一筆分期資料不完整。');
  ids.add(p.id); const childIds=new Set();
  const items=p.items.map(r=>{
   if(!r||!key(r.id)||childIds.has(r.id)||!validDate(r.due)||!validAmount(r.amount)||!(r.paidAt===null||validDate(r.paidAt)))throw Error('有一期的日期、金額或付款狀態不正確。');
   childIds.add(r.id); return {id:r.id,due:r.due,amount:r.amount,paidAt:r.paidAt};
  });
  if(sum(items)!==p.total)throw Error('分期明細加總和總額不同。');
  return {id:p.id,name:p.name.trim(),total:p.total,items};
 });
}
export function totals(plans){
 const all=plans.flatMap(p=>p.items.map(r=>({...r,name:p.name,planId:p.id})));
 const open=all.filter(r=>!r.paidAt).sort((a,b)=>a.due.localeCompare(b.due));
 return {open,remaining:sum(open),count:all.length,paid:all.length-open.length,all:sum(all),lastPaid:all.map(r=>r.paidAt||'').sort().at(-1)};
}
export function reminderCalendar(plans,from=today()){
 const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const list=plans.flatMap(p=>p.items.filter(x=>!x.paidAt&&x.due>=from).map(x=>[
  'BEGIN:VEVENT','UID:'+p.id+'-'+x.id+'@installment-book.local','DTSTAMP:'+stamp,
  'DTSTART:'+x.due.replaceAll('-','')+'T010000Z','DURATION:PT15M','SUMMARY:分期繳款提醒',
  'DESCRIPTION:請開啟分期帳本查看這一期。','BEGIN:VALARM','TRIGGER:-P1D',
  'ACTION:DISPLAY','DESCRIPTION:明天有一期分期要繳。','END:VALARM','END:VEVENT',
 ]));
 return list.length?['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Installment Book//TW','CALSCALE:GREGORIAN',...list.flat(),'END:VCALENDAR',''].join('\r\n'):'';
}
// 月曆統計依原訂到期日歸月；提早付款仍抵該期所屬月份。
export function shiftMonth(month,delta){
 const [y,m]=month.split('-').map(Number), next=y*12+m-1+delta;
 return Math.floor(next/12)+'-'+String(next%12+1).padStart(2,'0');
}
export function calendarFor(plans,month){
 const [y,m]=month.split('-').map(Number);
 const weekday=new Date(Date.UTC(y,m-1,1)).getUTCDay();
 const last=new Date(Date.UTC(y,m,0)).getUTCDate();
 const days=new Map();let scheduled=0,paid=0;
 for(const p of plans)p.items.forEach((r,i)=>{
  if(!r.due.startsWith(month+'-'))return;
  if(!days.has(r.due))days.set(r.due,[]);
  days.get(r.due).push({...r,name:p.name,planId:p.id,term:i+1});
  scheduled+=r.amount;if(r.paidAt)paid+=r.amount;
 });
 return {weekday,last,days,scheduled,paid,unpaid:scheduled-paid};
}
