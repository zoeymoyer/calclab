// Cache the complete immutable release before making it available.
const CACHE = 'calclab-v0.17.0-r2';
const CORE = ['./index.html','./style.css?v=0.17.0-r2','./app.js?v=0.17.0-r2','./manifest.webmanifest','./icons/icon-192.png','./icons/icon.svg'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(CORE.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await self.clients.claim();
  // Keep one previous release available for any open older document.
  const keys=(await caches.keys()).filter(k=>k.startsWith('calclab-')&&k!==CACHE);
  for(const key of keys.slice(0,-1))await caches.delete(key);
})()));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url),scope=new URL(self.registration.scope);
  if(e.request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  if(e.request.mode==='navigate'){
    if(url.pathname!==scope.pathname&&url.pathname!==scope.pathname+'index.html')return;
    // Return the cached release without waiting for a network request.
    // Browser service worker update checks install a new release independently.
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE),cached=await cache.match('./index.html');
      return cached||fetch(e.request);
    })());return;
  }
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE),cached=await cache.match(e.request);
    if(cached)return cached;
    const previous=await caches.match(e.request);
    return previous||fetch(e.request);
  })());
});

