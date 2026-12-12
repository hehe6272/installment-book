// 僅快取這個帳本的靜態檔；帳目本身由 IndexedDB 單獨保存。
const cacheName='installment-shell-v5';
const files=['./','./index.html','./style.css','./app.mjs','./logic.mjs','./icon.svg','./icon-192.png','./icon-512.png','./app.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('installment-shell-')&&x!==cacheName).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./')));return;}
 if(files.some(x=>new URL(x,self.registration.scope).href===e.request.url))
  e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.matchAll({type:'window'}).then(list=>{
  const tab=list.find(c=>c.url.startsWith(self.registration.scope));return tab?tab.focus():self.clients.openWindow('./');
 }));
});