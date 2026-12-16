const CACHE = 'calclab-v0.9.3';
const CORE = ['./index.html','./style.css?v=0.9.3','./app.js?v=0.9.3','./manifest.webmanifest','./icons/icon-192.png','./icons/icon.svg'];
self.addEventListener('install', e => e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(CORE);await self.skipWaiting();})()));
self.addEventListener('activate', e => e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('calclab-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith(new URL(self.registration.scope).pathname))return;
  if(e.request.mode==='navigate'){
    e.respondWith((async()=>{try{const r=await fetch(e.request,{cache:'no-store'});if(r.ok)return r;throw Error('navigation failed');}catch{return (await caches.open(CACHE)).match('./index.html');}})());return;
  }
  e.respondWith((async()=>{const cache=await caches.open(CACHE);const cached=await cache.match(e.request);if(cached)return cached;return fetch(e.request);})());
});
