import webpush from 'web-push';
import { timingSafeEqual } from 'node:crypto';

const SITE = 'https://installment-book.pages.dev', DAY=86400000, MAX=1000, GRACE=6*3600000, RETENTION=30*DAY;
const secure = /^[A-Za-z0-9_-]{43}$/;
const deviceId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const hosts = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com']);
const digest=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x)));
const toHex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':SITE,'Vary':'Origin','X-Content-Type-Options':'nosniff'}});
function validSubscription(s){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048||!s.keys||!/^[\w-]{87}$/.test(s.keys.p256dh)||!/^[\w-]{22}$/.test(s.keys.auth))return false;
 try{const u=new URL(s.endpoint);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(hosts.has(u.hostname)||/^[a-z0-9-]+\.push\.apple\.com$/.test(u.hostname))&&/^[A-Za-z0-9/_:.-]+$/.test(u.pathname)&&u.pathname.length>1;}catch{return false;}
}
export function convertDates(list,now=Date.now(),last=0){
 if(!Array.isArray(list)||list.length>MAX)throw Error('dates');
 const result=[];
 for(const s of list){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))throw Error('date');
  const t=Date.parse(s+'T01:00:00Z');
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s||t>now+3660*DAY)throw Error('date');
  if(t>last&&t>=now-GRACE)result.push(t);
 }
 return [...new Set(result)].sort((a,b)=>a-b);
}
async function send(env,sub,test=false){
 if(!validSubscription(sub))return 410;
 const payload=JSON.stringify({kind:test?'test':'due'});
 const r=webpush.generateRequestDetails(sub,payload,{TTL:1800,urgency:'normal',topic:test?'installment-test':'installment-due',vapidDetails:{subject:SITE+'/',publicKey:env.PUSH_PUBLIC,privateKey:env.PUSH_PRIVATE}});
 const res=await fetch(r.endpoint,{method:'POST',headers:r.headers,body:r.body,redirect:'error',signal:AbortSignal.timeout(12000)});return res.status;
}
async function smallJson(req){
 if(!req.body||!req.headers.get('content-type')?.startsWith('application/json'))throw Error('type');
 const reader=req.body.getReader();let len=0;const decoder=new TextDecoder();let s='';
 try{while(true){const {value,done}=await reader.read();if(done)break;len+=value.byteLength;if(len>22000){await reader.cancel();throw Error('size');}s+=decoder.decode(value,{stream:true});}return JSON.parse(s+decoder.decode());}finally{reader.releaseLock();}
}
async function handle(req,env){
 const path=new URL(req.url).pathname;
 if(req.method==='OPTIONS'){
  if(req.headers.get('Origin')!==SITE)return reply({ok:false},403);
  return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':SITE,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'86400','Vary':'Origin'}});
 }
 if(req.method==='GET'&&path==='/config')return env.PUSH_PRIVATE&&env.PUSH_PAIR&&env.PUSH_PUBLIC?reply({ok:true,key:env.PUSH_PUBLIC}):reply({ok:false},503);
 if(req.method!=='POST'||!['/sync','/disable','/test'].includes(path))return reply({ok:false},404);
 if(req.headers.get('Origin')!==SITE)return reply({ok:false},403);
 if(!env.PUSH_PRIVATE||!env.PUSH_PAIR||!env.PUSH_PUBLIC)return reply({ok:false},503);
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'');if(!secure.test(token??''))return reply({ok:false,code:'auth'},401);
 let b;try{b=await smallJson(req);}catch{return reply({ok:false,code:'format'},400);}
 if(!deviceId.test(b?.id??''))return reply({ok:false,code:'format'},400);
 const now=Date.now(),hash=toHex(await digest(token));
 const row=await env.DB.prepare('SELECT token_hash,last_sent,subscription FROM devices WHERE id=?').bind(b.id).first();
 if(row&&!timingSafeEqual(Buffer.from(row.token_hash,'hex'),Buffer.from(hash,'hex')))return reply({ok:false,code:'auth'},401);
 if(path==='/disable'){
  await env.DB.prepare('DELETE FROM devices WHERE id=? AND token_hash=?').bind(b.id,hash).run();return reply({ok:true});
 }
 if(path==='/test'){
  if(!row)return reply({ok:false,code:'pair'},404);
  const throttle=await env.DB.prepare('UPDATE devices SET test_at=? WHERE id=? AND token_hash=? AND test_at<?').bind(now,b.id,hash,now-60000).run();
  if(!throttle.meta.changes)return reply({ok:false,code:'rate'},429);
  const status=await send(env,JSON.parse(row.subscription),true);
  if(status===404||status===410)await env.DB.prepare('DELETE FROM devices WHERE id=? AND token_hash=?').bind(b.id,hash).run();
  return status>=200&&status<300?reply({ok:true}):reply({ok:false,code:status===404||status===410?'pair':'delivery'},502);
 }
 if(!row){
  if(typeof b.pair!=='string'||b.pair.length>80||!timingSafeEqual(await digest(b.pair),await digest(env.PUSH_PAIR)))return reply({ok:false,code:'pair'},403);
 }
 if(!validSubscription(b.subscription))return reply({ok:false,code:'subscription'},400);
 let dates;try{dates=convertDates(b.dates,now,row?.last_sent??0);}catch{return reply({ok:false,code:'dates'},400);}
 const subscription=JSON.stringify({endpoint:b.subscription.endpoint,keys:b.subscription.keys});
 const expiry=Math.max(now,dates.at(-1)??0)+RETENTION;
 const saved=row?await env.DB.prepare('UPDATE devices SET subscription=?,dates=?,next_at=?,expires_at=? WHERE id=? AND token_hash=?').bind(subscription,JSON.stringify(dates),dates[0]??null,expiry,b.id,hash).run():
 await env.DB.prepare('INSERT OR IGNORE INTO devices(id,token_hash,subscription,dates,next_at,expires_at) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM devices)<12').bind(b.id,hash,subscription,JSON.stringify(dates),dates[0]??null,expiry).run();
 return saved.meta.changes?reply({ok:true,count:dates.length,next:dates[0]??null}):reply({ok:false,code:'capacity'},409);
}
async function batches(env,now){
 await env.DB.prepare('DELETE FROM devices WHERE expires_at<?').bind(now).run();
 const {results}=await env.DB.prepare('SELECT id,next_at FROM devices WHERE next_at<=? AND lease<? ORDER BY next_at LIMIT 12').bind(now,now).all();
 for(const x of results){
  const lease=now+4*60000;
  const row=await env.DB.prepare('UPDATE devices SET lease=? WHERE id=? AND next_at=? AND lease<? RETURNING id,subscription,next_at,last_sent').bind(lease,x.id,x.next_at,now).first();
  if(!row)continue;
  const slot=row.next_at;let status=204;
  if(slot>row.last_sent&&now-slot<=GRACE){try{status=await send(env,JSON.parse(row.subscription));}catch{status=503;}}
  if(status===404||status===410){await env.DB.prepare('DELETE FROM devices WHERE id=? AND lease=?').bind(row.id,lease).run();continue;}
  if(status===429||status>=500)continue;
  if(status<200||status>=300)console.warn('push_provider_rejected',status);
  // 只推進已處理時間；若同時有手機更新，保留其最新日期。
  await env.DB.prepare(`UPDATE devices SET last_sent=MAX(last_sent,?), next_at=(SELECT min(value) FROM json_each(devices.dates) WHERE value>MAX(devices.last_sent,?)), lease=0 WHERE id=? AND lease=?`).bind(slot,slot,row.id,lease).run();
 }
}
export default {
 async fetch(req,env){try{return await handle(req,env);}catch{console.warn('push_request_error');return reply({ok:false,code:'server'},503);}},
 async scheduled(_event,env){if(env.PUSH_PRIVATE&&env.PUSH_PAIR&&env.PUSH_PUBLIC)await batches(env,Date.now());}
};
