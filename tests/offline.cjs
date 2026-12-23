// Real service worker lifecycle and release verification, on a temporary HTTP origin.
// Chromium's offline emulation exercises Cache Storage; WebKit UI/calculation regression
// is covered by smoke.cjs. This server never contacts an external service.
const assert=require("node:assert/strict"),fs=require("node:fs"),http=require("node:http"),crypto=require("node:crypto");
const {chromium}=require("playwright");
const BASE=JSON.parse(fs.readFileSync("release.json","utf8")).version,NEXT=BASE.replace(/\d+$/,n=>String(+n+1));
const files=["index.html","app.js","style.css","sw.js","manifest.webmanifest","icons/icon-192.png","icons/icon.svg"];
function release(version){
    const map=new Map(files.map(p=>[p,fs.readFileSync(p)]));
    if(version!==BASE)for(const p of ["index.html","app.js","sw.js"])map.set(p,Buffer.from(map.get(p).toString().replaceAll(BASE,version)));
    const paths=["./index.html","./style.css?v="+version,"./app.js?v="+version,"./manifest.webmanifest","./icons/icon-192.png","./icons/icon.svg"];
    map.set("release.json",Buffer.from(JSON.stringify({version,assets:Object.fromEntries(paths.map(p=>[p,crypto.createHash("sha256").update(map.get(p.slice(2).split("?")[0])).digest("hex")]))})));return map;
}
const types={html:"text/html; charset=utf-8",js:"application/javascript; charset=utf-8",css:"text/css; charset=utf-8",json:"application/json",webmanifest:"application/manifest+json",png:"image/png",svg:"image/svg+xml"};
(async()=>{
    let site=release(BASE),reachable=true,server=http.createServer((req,res)=>{
        if(!reachable){res.writeHead(503,{"Cache-Control":"no-store","Content-Type":"text/plain"});res.end("simulated disconnected origin");return;}
        const u=new URL(req.url,"http://localhost"),p=u.pathname.replace(/^\/calclab\//,"")||"index.html",content=site.get(p);
        res.setHeader("Cache-Control","no-store");if(!content){res.writeHead(404);res.end("not found");return;}
        res.setHeader("Content-Type",types[p.split(".").at(-1)]||"application/octet-stream");res.end(content);
    });
    await new Promise(r=>server.listen(0,"127.0.0.1",r));const url="http://127.0.0.1:"+server.address().port+"/calclab/";
    const browser=await chromium.launch(process.env.CALCLAB_CHROMIUM?{executablePath:process.env.CALCLAB_CHROMIUM,args:["--no-sandbox"]}:{});
    try{
        const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"}),page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
        await page.goto(url);await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
        const info=()=>page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return requestWorkerStatus(r.active);});
        const settings=async()=>{await page.locator("#openFunctionMenu").click();await page.locator("#openSettingsBtn").click();};
        const check=async()=>{await page.locator("#checkUpdateBtn").click();await page.waitForFunction(()=>!updateBusy,{},{timeout:35000});};
        assert.equal((await info()).version,BASE);assert.ok((await info()).ready);
        await page.evaluate(async()=>{await addHistory({type:"basic",expression:"181+1",result:"182",rawResult:182,createdAt:Date.now()});setExpression("7+8");window.__sentinel=123;});
        await settings();await check();assert.match(await page.locator("#updateFeedback").innerText(),/已是最新版本/);assert.equal(await page.evaluate(()=>window.__sentinel),123);await page.locator("#closeSettingsBtn").click();
        // Complete cache supports an offline reload. Unrelated data survives.
        reachable=false;await context.setOffline(true);const offline=await page.reload();assert.ok(offline.fromServiceWorker());assert.equal(await page.evaluate(()=>APP_VERSION),BASE);assert.equal(await page.evaluate(()=>evaluateExpression("6*7")),42);
        await settings();await check();assert.match(await page.locator("#updateFeedback").innerText(),/当前离线/);await page.locator("#closeSettingsBtn").click();reachable=true;await context.setOffline(false);
        // An invalid release (published manifest and script mismatch) cannot activate.
        site=release(NEXT);site.set("app.js",Buffer.concat([site.get("app.js"),Buffer.from("\n// deliberately corrupted release")]));
        await settings();await check();assert.equal((await info()).version,BASE);assert.ok((await info()).ready);assert.match(await page.locator("#updateFeedback").innerText(),/尚未准备|暂未完成/);await page.locator("#closeSettingsBtn").click();
        assert.ok(!(await page.evaluate(async v=>(await caches.keys()).includes("calclab-v"+v),NEXT)),"invalid release cache must not be committed");
        // Repair a missing core asset of the active release, without touching history.
        site=release(BASE);await page.evaluate(async v=>{const c=await caches.open("calclab-v"+v);await c.delete(new URL("./style.css?v="+v,location.href).href);},BASE);
        assert.equal((await info()).ready,false);
        const repaired=await page.evaluate(async()=>requestWorkerStatus((await navigator.serviceWorker.getRegistration()).active,"CALCLAB_REPAIR",18000));assert.ok(repaired.ready);
        assert.ok(await page.evaluate(async()=> (await getHistory()).some(x=>x.rawResult===182)));
        // Correct next version activates in the background, but the open page is not replaced.
        site=release(NEXT);
        await page.evaluate(async()=>{setExpression("7+8");window.__sentinel=456;const r=await navigator.serviceWorker.getRegistration();await r.update();});
        await page.waitForFunction(async v=>{try{const r=await navigator.serviceWorker.getRegistration();const s=await requestWorkerStatus(r.active);return s.version===v&&s.ready;}catch{return false;}},NEXT,{timeout:25000});
        assert.equal(await page.evaluate(()=>APP_VERSION),BASE);assert.equal(await page.evaluate(()=>window.__sentinel),456);assert.equal(await page.evaluate(()=>evalExpression()),"7+8");
        await settings();page.once("dialog",d=>d.dismiss());await check();assert.match(await page.locator("#updateFeedback").innerText(),/当前页面不变/);assert.equal(await page.evaluate(()=>evalExpression()),"7+8");
        page.once("dialog",d=>d.accept());await page.locator("#checkUpdateBtn").click();await page.waitForFunction(v=>typeof APP_VERSION!=="undefined"&&APP_VERSION===v,NEXT,{timeout:25000});
        assert.equal(await page.evaluate(()=>evalExpression()),"7+8");assert.equal(await page.evaluate(()=>sessionStorage.getItem(UPDATE_DRAFT_KEY)),null);assert.ok(await page.evaluate(async()=> (await getHistory()).some(x=>x.rawResult===182)));
        // Missing current asset -> complete old version fallback offline, preserving local data.
        reachable=false;await page.evaluate(async v=>{const c=await caches.open("calclab-v"+v);await c.delete(new URL("./app.js?v="+v,location.href).href);},NEXT);
        await context.setOffline(true);await page.reload();assert.equal(await page.evaluate(()=>APP_VERSION),BASE);assert.equal(await page.evaluate(()=>evaluateExpression("9+3")),12);assert.ok(await page.evaluate(async()=> (await getHistory()).some(x=>x.rawResult===182)));
        // Wait for the fallback navigation's background repair to fail before deleting caches.
        const blockedRepair=await page.evaluate(async()=>requestWorkerStatus((await navigator.serviceWorker.getRegistration()).active,"CALCLAB_REPAIR",18000));assert.equal(blockedRepair.ready,false);assert.equal(blockedRepair.availableVersion,BASE);
        // With both caches missing, show the recovery page (not an unstyled/broken app).
        await page.evaluate(async()=>{for(const k of await caches.keys())if(/^calclab-v/.test(k))await caches.delete(k);});
        await page.reload();assert.match(await page.title(),/恢复连接/);assert.match(await page.locator("h2").innerText(),/离线缓存暂不可用/);
        reachable=true;await context.setOffline(false);await page.locator("button").click();await page.waitForFunction(v=>typeof APP_VERSION!=="undefined"&&APP_VERSION===v,NEXT,{timeout:25000});
        assert.ok(await page.evaluate(async()=> (await getHistory()).some(x=>x.rawResult===182)));assert.ok((await info()).ready);
        assert.deepEqual(errors,[]);await context.close();console.log("Offline lifecycle: integrity rejection, cached launch, repair, non-forced update, draft preservation, fallback and recovery passed");
    }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exit(1);});
