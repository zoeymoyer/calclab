// A release is activated only after its exact HTML, JS, CSS and icons pass SHA-256.
const VERSION='0.18.1',CACHE='calclab-v'+VERSION,RELEASE_PATH='./release.json';
const root=path=>new URL(path,self.registration.scope).href;
const VERSION_RE=/^\d+\.\d+\.\d+$/;
const CACHE_RE=/^calclab-v(\d+\.\d+\.\d+)$/;
const coreFor=v=>['./index.html','./style.css?v='+v,'./app.js?v='+v,'./manifest.webmanifest','./icons/icon-192.png','./icons/icon.svg'];
const versionCompare=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return (x[0]-y[0])||(x[1]-y[1])||(x[2]-y[2]);};
const digest=async r=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
function validateRelease(m,expected){
  if(!m||!VERSION_RE.test(m.version)||expected&&m.version!==expected||!m.assets||typeof m.assets!=='object'||Array.isArray(m.assets))throw Error('release version mismatch');
  const keys=coreFor(m.version);if(Object.keys(m.assets).length!==keys.length||!keys.every(k=>/^[a-f0-9]{64}$/.test(m.assets[k]||'')))throw Error('release manifest incomplete');
  return m;
}
async function networkResponse(path,signal){
  const r=await fetch(new Request(root(path),{cache:'no-store',signal}));if(!r.ok)throw Error('release fetch '+r.status);return r;
}
async function verifiedAsset(m,path,signal){
  const r=await networkResponse(path,signal);if(await digest(r.clone())!==m.assets[path])throw Error('release asset mismatch: '+path);return r;
}
async function withNetworkTimeout(work,ms=10000){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),ms);try{return await work(c.signal);}finally{clearTimeout(timer);}
}
async function fetchManifest(signal,expected){
  const response=await networkResponse(RELEASE_PATH,signal),manifest=validateRelease(await response.clone().json(),expected);return {manifest,response};
}
// All resources are fetched and verified before any release cache writes. The
// manifest is written last as the commit marker. A failed install never claims clients.
async function stageRelease(expected=VERSION){
  return withNetworkTimeout(async signal=>{
    const {manifest,response}=await fetchManifest(signal,expected||undefined),paths=coreFor(manifest.version);
    const assets=await Promise.all(paths.map(p=>verifiedAsset(manifest,p,signal)));
    const cache=await caches.open('calclab-v'+manifest.version);
    await cache.delete(root(RELEASE_PATH));await Promise.all(paths.map((p,i)=>cache.put(root(p),assets[i])));await cache.put(root(RELEASE_PATH),response);
    return {version:manifest.version,cache,html:await cache.match(root('./index.html'))};
  });
}
let repairJob=null;
function repairCurrent(){if(!repairJob)repairJob=stageRelease(VERSION).finally(()=>{repairJob=null;});return repairJob;}
async function cacheRelease(name,deep=false){
  const version=name.match(CACHE_RE)?.[1];if(!version||!(await caches.has(name)))return null;
  try{
    const cache=await caches.open(name),paths=coreFor(version),[marker,...assets]=await Promise.all([cache.match(root(RELEASE_PATH)),...paths.map(p=>cache.match(root(p)))]);
    if(assets.some(r=>!r||!r.ok))return null;
    if(marker){const m=validateRelease(await marker.json(),version);if(deep){const hashes=await Promise.all(assets.map(r=>digest(r.clone())));if(hashes.some((h,i)=>h!==m.assets[paths[i]]))return null;}}
    else{
      // Older releases predate the manifest. Permit a structurally complete legacy
      // cache only when the HTML actually points at that exact release.
      if(versionCompare(version,'0.18.1')>=0)return null;
      const html=await assets[0].clone().text();if(!html.includes('app.js?v='+version)||!html.includes('style.css?v='+version))return null;
    }
    return {version,cache,html:assets[0]};
  }catch{return null;}
}
async function releaseNames(){
  const names=(await caches.keys()).filter(k=>CACHE_RE.test(k));return names.sort((a,b)=>versionCompare(b.slice(9),a.slice(9)));
}
async function availableRelease(deep=false){
  const current=await cacheRelease(CACHE,deep);if(current)return current;
  for(const name of await releaseNames())if(name!==CACHE){const available=await cacheRelease(name,deep);if(available)return available;}
  return null;
}
async function status(deep=true){
  const current=await cacheRelease(CACHE,deep),available=current||await availableRelease(deep);
  return {version:VERSION,ready:!!current,availableVersion:available?.version||null};
}
self.addEventListener('install',e=>e.waitUntil((async()=>{await stageRelease(VERSION);await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  // Keep up to two intact previous releases for old open pages and emergency
  // offline navigation. Never remove a newer install or any application data.
  try{let kept=0;for(const name of await releaseNames()){if(versionCompare(name.slice(9),VERSION)>=0)continue;if(kept<2&&await cacheRelease(name)){kept++;continue;}await caches.delete(name);}}catch{}
  await self.clients.claim();
})()));
self.addEventListener('message',e=>{
  const port=e.ports?.[0],type=e.data?.type;if(!port||!['CALCLAB_STATUS','CALCLAB_REPAIR'].includes(type))return;
  e.waitUntil((async()=>{try{if(type==='CALCLAB_REPAIR')await repairCurrent();port.postMessage({ok:true,...await status()});}catch{port.postMessage({ok:false,...await status().catch(()=>({version:VERSION,ready:false,availableVersion:null}))});}})());
});
function emergencyPage(){
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#000"><title>CalcLab · 恢复连接</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0b;color:#f5f5f7;font:16px system-ui;padding:24px;box-sizing:border-box}main{width:min(340px,100%)}h1{color:#ffb04a;font-size:28px}p{color:#aaa;line-height:1.65}button{width:100%;border:0;border-radius:12px;background:#ff9f0a;color:#151515;font:600 17px system-ui;padding:14px;margin-top:12px}</style><main><h1>CalcLab</h1><h2>离线缓存暂不可用</h2><p>请连接网络后重试，应用会尝试重新准备完整版本。此过程不会清除历史、公式或其他本地数据。</p><button onclick="location.reload()">重新连接</button></main></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
async function navigation(){
  try{
    const available=await availableRelease(true);if(available)return {response:available.html,repair:available.version!==VERSION};
    try{return {response:(await repairCurrent()).html,repair:false};}catch{}
    // If a newer deployment exists while the active worker has lost its cache,
    // verify and stage that whole release rather than mixing asset versions.
    try{return {response:(await stageRelease(null)).html,repair:false};}catch{}
  }catch{}
  return {response:emergencyPage(),repair:false};
}
async function findOwnAsset(request){
  for(const name of [CACHE,...(await releaseNames()).filter(k=>k!==CACHE)]){
    if(!(await caches.has(name)))continue;const hit=await (await caches.open(name)).match(request);if(hit)return hit;
  }return null;
}
async function shellAsset(request,path,version){
  try{
    const cached=await findOwnAsset(request);if(cached)return cached;
    if(version===VERSION){try{await repairCurrent();const repaired=await findOwnAsset(request);if(repaired)return repaired;}catch{}}
    // Never return an unverified new script at an older versioned URL.
    return await withNetworkTimeout(async signal=>{const {manifest}=await fetchManifest(signal,version||undefined);return verifiedAsset(manifest,path,signal);});
  }catch{return new Response('CalcLab resource unavailable',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
}
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url),scope=new URL(self.registration.scope);if(e.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
  const relative=u.pathname.slice(scope.pathname.length);
  if(e.request.mode==='navigate'&&(relative===''||relative==='index.html')){
    const result=navigation();e.respondWith(result.then(x=>x.response));e.waitUntil(result.then(x=>x.repair?repairCurrent().catch(()=>{}):undefined));return;
  }
  if(['style.css','app.js'].includes(relative)){const version=u.searchParams.get('v');if(!VERSION_RE.test(version||''))return;const path='./'+relative+'?v='+version;e.respondWith(shellAsset(new Request(root(path)),path,version));return;}
  if(['manifest.webmanifest','icons/icon-192.png','icons/icon.svg'].includes(relative)){const path='./'+relative;e.respondWith(shellAsset(new Request(root(path)),path,null));}
});
