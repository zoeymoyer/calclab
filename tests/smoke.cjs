const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const url = "http://127.0.0.1:8080/calclab/";
async function test(engine, name) {
  const browser = await engine.launch();
  try {
    for (const [width,height] of [[375,667],[390,844],[430,932],[1280,720],[1440,900]]) {
      const context = await browser.newContext({viewport:{width,height}});
      const page = await context.newPage();
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(()=>typeof evaluateExpression==="function");
      const fx=page.locator('[data-action="science"]');
      const display=page.locator(".display-panel");
      const before=await display.boundingBox();
      await fx.click();
      assert.equal(await fx.getAttribute("aria-pressed"),"true");
      const panel=await page.locator("#sciencePanel").boundingBox();
      const keys=await page.locator(".science-grid button").all();
      assert.equal(keys.length,24);
      for(const key of keys){const box=await key.boundingBox();assert.ok(box&&box.height>=24&&box.y>=panel.y-1&&box.y+box.height<=panel.y+panel.height+1,`science layout ${name} ${width}x${height}`);}
      const after=await display.boundingBox();
      assert.ok(Math.abs(before.y-after.y)<=1,"display position changed");
      await fx.click();
      assert.equal(await fx.getAttribute("aria-pressed"),"false");
      const size=await page.evaluate(()=>({scroll:document.documentElement.scrollHeight,height:innerHeight}));
      assert.ok(size.scroll<=size.height+1,"page scrolls");
      const values=await page.evaluate(()=>["0.1+0.2","100+20%","100-20%","100*20%","100/20%","(6+9)/2+1.5*4","2^3^2","-2^2","500+10%+20%"].map(e=>evaluateExpression(e)));
      [0.3,120,80,20,500,13.5,512,-4,660].forEach((v,i)=>assert.ok(Math.abs(values[i]-v)<1e-9,`math ${i}`));
      if(width===390){
        await page.locator('[data-action="clear"]').click();
        for(const ch of ["3","0"])await page.locator('[data-insert="'+ch+'"]').click();
        await fx.click();
        await page.locator('[data-sci="sin"]').click();
        assert.match(await page.locator("#expression").innerText(),/sin/);
        assert.equal(await page.locator("#liveResult").innerText(),"0.5");
        await fx.click();
        await page.locator('[data-action="equals"]').click();
        await page.waitForFunction(async()=> (await getHistory()).length===1);
        await page.locator('[data-action="equals"]').click();
        assert.equal(await page.evaluate(async()=> (await getHistory()).length),1);
        await page.reload();
        await page.waitForFunction(async()=> (await getHistory()).length===1);
        if(name==="chromium"){
          await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:15000});
          await context.setOffline(true);
          await page.reload();
          assert.equal(await page.evaluate(()=>evaluateExpression("8*7")),56);
          await context.setOffline(false);
        }
      }
      assert.deepEqual(errors,[]);
      console.log(name,width,height,"passed");
      await context.close();
    }
  } finally { await browser.close(); }
}
(async()=>{ await test(chromium,"chromium"); await test(webkit,"webkit"); })().catch(e=>{console.error(e);process.exit(1);});
