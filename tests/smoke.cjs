const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const url = "http://127.0.0.1:8080/calclab/";
async function test(engine, name) {
  const browser = await engine.launch(name==="chromium"&&process.env.CALCLAB_CHROMIUM?{executablePath:process.env.CALCLAB_CHROMIUM,args:["--no-sandbox"]}:{});
  try {
    for (const [width,height] of [[375,667],[390,844],[430,932],[1280,720],[1440,900]]) {
      const mobile = width < 768;
      const context = await browser.newContext({viewport:{width,height}, reducedMotion:"reduce", ...(mobile ? {hasTouch:true,isMobile:true,deviceScaleFactor:2} : {})});
      const page = await context.newPage();
      if(mobile)await page.addInitScript(()=>{Object.defineProperty(navigator,"standalone",{value:true,configurable:true});});
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(()=>typeof evaluateExpression==="function");
      assert.equal(await page.locator(".bottom-nav").count(),0,"old bottom navigation still exists");
      assert.equal(await page.locator(".top-head").count(),0,"duplicate history header");
      const functionButton=page.locator("#openFunctionMenu"), menu=page.locator("#functionMenu");
      const fx=page.locator('[data-action="science"]');
      const press=async(selector)=>{const el=page.locator(selector);await el.scrollIntoViewIfNeeded();if(mobile){const b=await el.boundingBox();assert.ok(b);await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);}else await el.click();};
      const assertSheetActions=async(ids)=>{
        const visible=await page.evaluate(()=>[...document.querySelectorAll(".sheet-head button")].filter(e=>!e.hidden).map(e=>e.id));
        assert.deepEqual(visible,ids);
        const layout=await page.evaluate(()=>[...document.querySelectorAll(".sheet-head h2,.sheet-head button:not([hidden])")].map(e=>{const r=e.getBoundingClientRect();return {id:e.id,left:r.left,right:r.right,mid:r.top+r.height/2,width:r.width,svg:e.querySelector("svg")!==null,label:e.getAttribute("aria-label"),text:e.textContent,css:getComputedStyle(e).whiteSpace};}));
        assert.ok(layout.every((e,i)=>Math.abs(e.mid-layout[0].mid)<1.5&&(i===0||e.left>=layout[i-1].right-1)&&e.right<=width+1),"tool header must stay on a single row");
        for(const item of layout.filter(e=>e.id!=="extraTitle"))assert.ok(item.svg&&item.label&&item.width>=36&&!item.text,"action icon is missing or inaccessible");
        assert.equal(layout.find(e=>e.id==="extraTitle").css,"nowrap");
      };
      const toggleScience=async()=>{await press("#scienceToggle");assert.ok(!(await menu.isVisible()));};
      if(mobile){
        await page.addStyleTag({content:":root{--test-safe-top:59px;--test-safe-bottom:34px;--test-bottom-gap:8px}"});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const g=await page.evaluate(()=>{
          const b=s=>document.querySelector(s).getBoundingClientRect();
          const top=b(".top-zone"),key=b('[data-insert="7"]'),keypad=b(".keypad"),frame=b(".app-shell"),display=b(".display-panel");
          return {top:top.top,keyW:key.width,keyH:key.height,keyBottom:keypad.bottom,frameBottom:frame.bottom,displayBottom:display.bottom,keyTop:keypad.top,viewport:innerHeight,screenHeight:screen.height};
        });
        assert.ok(g.top>=58,"content under status bar");
        assert.ok(Math.abs(g.frameBottom-g.keyBottom-8)<=2,"keypad not anchored to bottom safe area");
        assert.ok(Math.abs(g.viewport-g.keyBottom-8)<=2,"keypad not anchored to viewport");
        assert.ok(await page.evaluate(()=>document.documentElement.classList.contains("standalone-app")));
        // A physical screen may be taller than the actual usable PWA viewport.
        const recovered=await page.evaluate(()=>resolveAppHeight({inner:780,client:780,visual:780,large:844,screenHeight:844,screenWidth:390,width:390,standalone:true,portrait:true}));
        assert.equal(recovered,780,"physical screen must never extend the usable viewport");
        assert.equal(await page.evaluate(()=>resolveAppHeight({inner:844,client:844,visual:780,scale:1})),780,"visible viewport must win");
        const checkVisible=async()=>{
          const v=await page.evaluate(()=>{
            const visible=resolveAppHeight(viewportMeasurements()),keypad=document.querySelector(".keypad"),r=keypad.getBoundingClientRect();
            const keys=[...keypad.querySelectorAll("button")].map(k=>{const b=k.getBoundingClientRect(),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return {bottom:b.bottom,top:b.top,hit:!!hit&&(hit===k||k.contains(hit))};});
            return {visible,bottom:r.bottom,keys};
          });
          assert.ok(v.visible-v.bottom>=6&&v.visible-v.bottom<=10,"bottom gap relative to actual viewport");
          for(const k of v.keys)assert.ok(k.bottom<=v.visible-5&&k.top>=0&&k.hit,"clipped or non-interactive keypad button");
        };
        await checkVisible();
        if(width===390){
          // Actual browser viewport 64px shorter than the physical screen.
          await page.setViewportSize({width,height:height-64});
          await page.evaluate(()=>{syncAppHeight();});
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          await checkVisible();
          await page.setViewportSize({width,height});
          await page.evaluate(()=>{syncAppHeight();});
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          await checkVisible();
        }
        assert.ok(Math.abs(g.keyW-g.keyH)<=2,"numeric key not round");
        assert.ok(Math.abs(g.keyTop-g.displayBottom)<=2,"gap above keypad");
      }
      assert.ok(await page.evaluate(()=>supportsPopover),"expected native Popover API in supported test browsers");
      assert.ok(await page.evaluate(()=>[historyDialog,confirmDialog,extraDialog,settingsMenu].every(p=>p instanceof HTMLDialogElement&&p.showModal===HTMLDialogElement.prototype.showModal)));
      assert.equal(await menu.locator("#checkUpdateBtn,#layoutInfoBtn").count(),0,"settings leaked into tools");
      assert.equal(await page.locator(".app-shell #openSettingsBtn").count(),0,"settings still on home screen");
      await functionButton.click();
      assert.equal(await menu.locator(".function-menu-top > button").count(),2);
      assert.ok(await menu.locator('[data-menu-extra="custom"]').isVisible());
      assert.equal(await page.locator('[data-menu-extra="custom"]').evaluate(e=>getComputedStyle(e).outlineStyle),"none","default focus ring");
      await press("#openSettingsBtn");assert.ok(await page.locator("#settingsMenu").isVisible());
      assert.ok(await page.evaluate(()=>document.activeElement===settingsMenu.querySelector(".panel-focus")));
      assert.equal(await page.locator(".settings-version").count(),0);
      assert.match(await page.locator("#checkUpdateBtn small").innerText(),/V0\.18\.0/);
      assert.ok(await page.locator("#checkUpdateBtn small").evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=14));
      assert.equal(await page.locator("#displayPreferences").evaluate(e=>e.open),false);
      await page.locator("#displayPreferences summary").click();
      assert.ok(await page.locator("#groupingSetting").isVisible());
      await page.locator("#displayPreferences summary").click();
      assert.equal(await page.locator("#groupingSetting").isVisible(),false);
      assert.ok(await page.locator("#closeSettingsBtn svg").evaluate(e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1&&Math.abs(a.y+a.height/2-b.y-b.height/2)<1;}),"settings close icon not centered");
      await page.locator("#closeSettingsBtn").click();assert.ok(!(await page.evaluate(()=>anyOverlayOpen())));
      const centered=await page.locator(".keypad .number-key .key-glyph").evaluateAll(es=>es.every(e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1&&Math.abs(a.y+a.height/2-b.y-b.height/2)<2;}));
      assert.ok(centered,"key glyph not centered");
      const vectorCenters=await page.locator(".keypad .centered-glyph").evaluateAll(es=>es.every(e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1&&Math.abs(a.y+a.height/2-b.y-b.height/2)<1;}));assert.ok(vectorCenters,"operator vector not centered");
      assert.equal(await page.locator(".keypad .centered-glyph").count(),10);
      assert.equal(await page.evaluate(()=>rmbUpper("1001000.05")),"壹佰万壹仟元零伍分");
      assert.equal(await page.evaluate(()=>rmbUpper("0")),"零元整");
      assert.equal(await page.evaluate(()=>rmbUpper("10001.01")),"壹万零壹元零壹分");
      assert.equal(await page.evaluate(()=>lifeData("2000-01-01",80,"2020-01-01").age),20);
      assert.equal(await page.evaluate(()=>lifeData("2000-01-01",80,"2020-12-31").birthdayDays),1);
      assert.equal(await page.evaluate(()=>countdownTarget(["holiday","","2026-12-16","18:00","2027-10-01"],new Date(2026,11,16,12)).label),"国庆节假期");
      assert.equal(await page.evaluate(()=>countdownTarget(["holiday","","2026-12-16","18:00"],new Date(2026,11,16,12)).label),"元旦");
      // Official calendar and deterministic civil lunar conversion, including leap months.
      const dates=await page.evaluate(()=>{
        const fails=fn=>{try{fn();return false;}catch{return true;}};
        const solar=["1900-01-31","1997-03-18","2023-03-22","2025-07-25","2027-02-05","2027-02-06","2027-06-09","2027-09-15","2100-12-31"];
        return {official:officialWorkdayRange("2027-01-31","2027-02-14"),official2026:officialWorkdayRange("2026-01-01","2026-01-04"),outside:fails(()=>officialWorkdayRange("2025-12-31","2026-01-01")),lunar:solar.map(solarToLunar),roundtrip:solar.map(d=>{const r=solarToLunar(d);return lunarToSolar(r.year,r.month,r.day,r.leap);}),badLeap:fails(()=>lunarToSolar(2027,2,1,true)),badDay:fails(()=>lunarToSolar(2026,12,30,false)),ganzhi:lunarCalendarRows(["solar","1997-03-18"])[5][1],repeat:[todayFor(repeatTarget("2026-12-31","18:00","monthly",new Date(2027,1,28,18,1))),todayFor(repeatTarget("2024-02-29","18:00","yearly",new Date(2027,1,27))),todayFor(repeatTarget("2026-01-01","08:00","weekly",new Date(2026,0,8,9)))],lunarBirthday:todayFor(countdownTarget(["lunarBirthday","","","18:00","nearest","once","2","1","yes"],new Date(2023,1,1,10)).target),work:todayFor(countdownTarget(["offwork","","2027-02-05","18:00"],new Date(2027,1,5,9)).target),weekend:todayFor(countdownTarget(["weekend","","2027-01-30","18:00"],new Date(2027,0,31,9)).target)};
      });
      assert.deepEqual(dates.official,{total:15,work:6,holidays:9,weekends:0,makeup:2});
      assert.deepEqual(dates.official2026,{total:4,work:1,holidays:3,weekends:0,makeup:1});
      assert.ok(dates.outside&&dates.badLeap&&dates.badDay);
      assert.deepEqual(dates.lunar.slice(1,6),[{year:1997,month:2,day:10,leap:false},{year:2023,month:2,day:1,leap:true},{year:2025,month:6,day:1,leap:true},{year:2026,month:12,day:29,leap:false},{year:2027,month:1,day:1,leap:false}]);
      assert.deepEqual(dates.roundtrip,["1900-01-31","1997-03-18","2023-03-22","2025-07-25","2027-02-05","2027-02-06","2027-06-09","2027-09-15","2100-12-31"]);
      assert.equal(dates.lunar[6].month,5);assert.equal(dates.lunar[6].day,5);assert.equal(dates.lunar[7].month,8);assert.equal(dates.lunar[7].day,15);
      assert.equal(dates.ganzhi,"己未日");assert.deepEqual(dates.repeat,["2027-03-31","2027-02-28","2026-01-15"]);
      assert.equal(dates.lunarBirthday,"2023-03-22");assert.equal(dates.work,"2027-02-14");assert.equal(dates.weekend,"2027-02-06");
      await functionButton.click();await page.locator("#openSettingsBtn").click();
      if(!await page.locator("#displayPreferences").evaluate(e=>e.open))await page.locator("#displayPreferences summary").click();
      await page.locator("#decimalSetting").evaluate(e=>{e.value="2";e.dispatchEvent(new Event("input",{bubbles:true}));});
      await page.locator("#groupingSetting").uncheck();
      assert.equal(await page.evaluate(()=>formatNumber(1234.567)),"1234.57");
      await page.locator("#historySizeSetting").evaluate(e=>{e.value="125";e.dispatchEvent(new Event("input",{bubbles:true}));});
      assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue("--history-scale")),"1.25");
      await page.locator("#decimalSetting").evaluate(e=>{e.value="12";e.dispatchEvent(new Event("input",{bubbles:true}));});
      await page.locator("#historySizeSetting").evaluate(e=>{e.value="100";e.dispatchEvent(new Event("input",{bubbles:true}));});
      await page.locator("#groupingSetting").check();
      await page.locator("#closeSettingsBtn").click();
      if(width===390){
        await functionButton.click();await page.locator('[data-menu-extra="countdown"]').click();
        await page.locator(".countdown-save").click();assert.equal(await page.locator(".countdown-entry").count(),1);
        assert.equal(await page.locator(".countdown-entry svg").count(),1);
        await page.locator('[data-field="0"]').selectOption("holiday");
        assert.equal(await page.locator('[data-field="4"] option').count(),15);
        assert.equal(await page.locator('[data-field="4"]').inputValue(),"nearest");
        await page.locator('[data-field="4"]').selectOption("2027-10-01");
        assert.match(await page.locator("#extraResult").innerText(),/国庆节假期/);
        await page.locator(".countdown-delete").click();assert.equal(await page.locator(".countdown-entry").count(),0);
        await page.locator(".countdown-add").click();
        await page.locator('[data-field="1"]').fill("每月提醒");
        await page.locator('[data-field="2"]').fill("2026-12-31");
        await page.locator('[data-field="5"]').selectOption("monthly");
        await page.locator(".countdown-save").click();assert.equal(await page.locator(".countdown-entry").count(),1);
        const firstId=await page.locator(".countdown-entry").getAttribute("data-countdown-id");
        await page.locator(".countdown-entry").click();
        await page.locator('[data-field="1"]').fill("更新名称");
        await page.locator(".countdown-save").click();
        assert.equal(await page.locator(".countdown-entry").count(),1,"editing must not duplicate");
        assert.equal(await page.locator(".countdown-entry").getAttribute("data-countdown-id"),firstId);
        assert.match(await page.locator(".countdown-entry").innerText(),/更新名称/);
        await page.locator(".countdown-add").click();
        await page.locator('[data-field="1"]').fill("另一个事件");
        await page.locator('[data-field="2"]').fill("2099-01-01");
        await page.locator(".countdown-save").click();assert.equal(await page.locator(".countdown-entry").count(),2);
        await page.locator(".countdown-sort").selectOption("newest");
        assert.match(await page.locator(".countdown-entry").first().innerText(),/另一个事件/);
        await page.locator(".countdown-sort").selectOption("soonest");
        assert.match(await page.locator(".countdown-entry").first().innerText(),/更新名称/);
        await page.locator(".countdown-pin").last().click();
        assert.match(await page.locator(".countdown-entry").first().innerText(),/另一个事件/);
        assert.equal(await page.locator(".countdown-pin").first().getAttribute("aria-pressed"),"true");
        await page.locator(".countdown-pin").first().click();
        assert.match(await page.locator(".countdown-entry").first().innerText(),/更新名称/);

        await page.locator(".countdown-delete").first().click();await page.locator(".countdown-delete").first().click();
        assert.equal(await page.locator(".countdown-entry").count(),0);

        await page.locator(".sheet-handle").click();
        await functionButton.click();await page.locator('[data-menu-extra="lunar"]').click();
        await page.locator('[data-field="1"]').fill("2027-02-06");
        assert.match(await page.locator("#extraResult").innerText(),/正月初一/);
        await page.locator('[data-field="0"]').selectOption("lunar");
        assert.ok(!(await page.locator('[data-field="1"]').isVisible()));
        await page.locator('[data-field="2"]').click();
        for(const k of ["2","0","2","3"])await page.locator('[data-tool-key="'+k+'"]').click();
        await page.locator('[data-tool-key="完成"]').click();
        await page.locator('[data-field="3"]').selectOption("2");
        await page.locator('[data-field="5"]').selectOption("yes");
        assert.match(await page.locator("#extraResult").innerText(),/2023-03-22/);
        await page.locator(".sheet-handle").click();
        // Migration of the old single profile, plus two independent named records.
        await page.evaluate(()=>{localStorage.removeItem(LIFE_PROFILES_KEY);localStorage.setItem("calclab-life-profile",JSON.stringify({values:["2000-01-01",80]}));});
        await functionButton.click();await page.locator('[data-menu-extra="life"]').click();
        assert.equal(await page.locator(".life-entry").count(),1);
        assert.equal(await page.locator('#extraFields [data-field="0"]').inputValue(),"2000-01-01");
        await page.locator('#extraFields [data-field="2"]').fill("自己");
        await page.locator(".life-save").click();assert.equal(await page.locator(".life-progress progress").count(),3);
        assert.deepEqual(await page.evaluate(()=>lifeProfiles().map(p=>p.values)),[["2000-01-01",80,"自己"]],"first save after typing must persist renamed legacy profile");
        assert.match(await page.locator(".life-entry").innerText(),/自己/);
        assert.equal(await page.locator(".life-grid-tab").count(),3);
        assert.match(await page.locator(".life-grid-summary").innerText(),/年格/);
        await page.locator('.life-grid-tab[data-mode="month"]').click();assert.match(await page.locator(".life-grid-summary").innerText(),/月格/);
        await page.locator('.life-grid-tab[data-mode="week"]').click();assert.match(await page.locator(".life-grid-summary").innerText(),/周格/);
        assert.ok(await page.locator(".life-grid-canvas").evaluate(c=>c.width>0&&c.height>0&&c.getContext("2d").getImageData(120,30,1,1).data.length===4));
        await page.locator('.life-grid-tab[data-mode="year"]').click();
        const milestoneCount=await page.locator(".milestone-row").count();
        await page.locator(".milestone-toggle").click();assert.ok(await page.locator(".milestone-row").count()>milestoneCount);
        await page.locator(".milestone-toggle").click();assert.equal(await page.locator(".milestone-row").count(),milestoneCount);

        await page.locator(".life-add").click();
        await page.locator('#extraFields [data-field="2"]').fill("家人");
        await page.locator('#extraFields [data-field="0"]').fill("2001-02-03");
        await page.locator(".life-save").click();assert.equal(await page.locator(".life-entry").count(),2);
        assert.deepEqual(await page.evaluate(()=>lifeProfiles().map(p=>p.values)),[["2000-01-01",80,"自己"],["2001-02-03",80,"家人"]],"independent saved profiles");
        await page.locator(".sheet-handle").click();await page.reload();
        await functionButton.click();await page.locator('[data-menu-extra="life"]').click();
        assert.equal(await page.locator('#extraFields [data-field="2"]').inputValue(),"家人");
        assert.equal(await page.locator('#extraFields [data-field="0"]').inputValue(),"2001-02-03");
        await page.locator(".life-entry").filter({hasText:"自己"}).click();
        assert.equal(await page.locator('#extraFields [data-field="0"]').inputValue(),"2000-01-01");
        assert.match(await page.locator(".life-save").innerText(),/已保存/);
        page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"移除 自己"}).click();
        assert.equal(await page.locator(".life-entry").count(),1);
        assert.equal(await page.locator('#extraFields [data-field="2"]').inputValue(),"家人");
        await page.locator(".sheet-handle").click();
        await functionButton.click();await page.locator('[data-menu-extra="rmb"]').click();
        await page.locator('#extraFields [data-field="0"]').click();for(const k of ["1","2",".","3","4"])await page.locator('[data-tool-key="'+k+'"]').click();
        assert.match(await page.locator("#extraResult").innerText(),/壹拾贰元叁角肆分/);
        await page.locator(".sheet-handle").click();
      }
      const order=await page.locator(".keypad button").evaluateAll(bs=>[bs[4].id,bs[9].id,bs[14].id,bs[19].dataset.action]);
      assert.deepEqual(order,["openHistoryBtn","scienceToggle","openFunctionMenu","equals"]);
      // Touch every physical calculator key; only the actual trash key may open confirmation.
      for(const selector of ['[data-action="clear"]','[data-action="negate"]','[data-action="percent"]','[data-action="backspace"]',...[..."7894561230."].map(k=>'[data-insert="'+k+'"]'),...["÷","×","−","+"].map(k=>'[data-insert="'+k+'"]'),'[data-action="equals"]']){
        await press(".keypad "+selector);
        assert.ok(!(await page.locator("#confirmDialog").isVisible()),"unexpected confirmation "+selector);
      }
      await press('[data-action="clear"]');
      await page.evaluate(()=>clearHistory());
      if(mobile){
        const layout=await page.evaluate(async()=>{await historyTransaction(store=>{store.add({type:"basic",expression:"1+1",result:"2",rawResult:2,createdAt:Date.now()});store.add({type:"basic",expression:"2+2",result:"4",rawResult:4,createdAt:Date.now()});});await refreshHistory();await new Promise(requestAnimationFrame);const a=document.querySelector(".recent-stack").getBoundingClientRect(),b=recentHistoryEl.getBoundingClientRect(),g=document.querySelector(".recent-group-label");return {offset:a.top-b.top,rows:recentHistoryEl.querySelectorAll(".recent-row").length,color:getComputedStyle(g).color,line:getComputedStyle(g,"::after").height};});
        assert.ok(layout.offset>=0&&layout.offset<16&&layout.rows===2&&layout.color==="rgb(255, 159, 10)"&&layout.line==="1px","home history does not start at top");
        await page.evaluate(async()=>{await historyTransaction(store=>{for(let i=0;i<26;i++)store.add({type:"basic",expression:i+"+1",result:String(i+1),rawResult:i+1,createdAt:Date.now()});});await refreshHistory();await new Promise(requestAnimationFrame);});
        assert.equal(await page.locator(".recent-row").count(),24);
        const bounds=await page.locator(".keypad").boundingBox();
        assert.ok(await page.evaluate(()=>recentHistoryEl.scrollHeight>recentHistoryEl.clientHeight),"home history is not scrollable");
        assert.ok(await page.evaluate(async()=>{
          const el=recentHistoryEl;el.scrollTop=Math.min(110,el.scrollHeight-el.clientHeight);await new Promise(requestAnimationFrame);
          const port=el.getBoundingClientRect(),title=el.querySelector(".recent-group-label"),r=title.getBoundingClientRect(),style=getComputedStyle(title),hit=document.elementFromPoint(r.left+8,port.top+2);
          return getComputedStyle(el).paddingTop==="0px"&&Math.abs(r.top-port.top)<1.5&&style.backgroundColor==="rgb(0, 0, 0)"&&(hit===title||title.contains(hit));
        }),"sticky date must fully cover scrollport top");
        assert.ok(await page.evaluate(()=>{const today=new Date(),y=new Date(today.getFullYear(),today.getMonth(),today.getDate()-1,12),old=new Date(today.getFullYear(),today.getMonth(),today.getDate()-2,12),fmt=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");return dateGroup(today.getTime())==="今日"&&dateGroup(y.getTime())==="昨日"&&dateGroup(old.getTime())===fmt(old)&&dateGroup(new Date(2025,0,2,12).getTime())==="2025-01-02";}),"date group format");
        await page.evaluate(()=>loadOlderRecent());await page.waitForFunction(()=>document.querySelectorAll(".recent-row").length===28);
        const after=await page.locator(".keypad").boundingBox();
        assert.ok(Math.abs(after.y-bounds.y)<2&&Math.abs(after.height-bounds.height)<2,"history load moved keypad");
        await page.evaluate(()=>{recentLimit=RECENT_PAGE_SIZE;return clearHistory();});
      }
      await press("#openFunctionMenu");assert.ok(await menu.isVisible());
      if(mobile)await page.touchscreen.tap(3,3);else await page.mouse.click(3,3);await menu.waitFor({state:"hidden"});
      await functionButton.click();
      const key7=await page.locator('[data-insert="7"]').boundingBox();
      if(mobile)await page.touchscreen.tap(key7.x+key7.width/2,key7.y+key7.height/2);else await page.mouse.click(key7.x+key7.width/2,key7.y+key7.height/2);
      await menu.waitFor({state:"hidden"});assert.equal(await page.locator("#liveResult").innerText(),"0","dismiss tap must not input digit");
      await press("#openHistoryBtn");await press("#clearHistoryBtn");assert.ok(await page.locator("#confirmDialog").isVisible());
      await press("#cancelClearBtn");assert.ok(await page.locator("#historyDialog").isVisible());
      await press("#closeHistoryBtn");assert.ok(!(await page.evaluate(()=>anyOverlayOpen())));
      await press('[data-insert="7"]');assert.equal(await page.locator("#liveResult").innerText(),"7");await press('[data-action="clear"]');
      await functionButton.click();
      assert.ok(await menu.isVisible());
      const menuBox=await menu.boundingBox();
      const triggerBox=await functionButton.boundingBox();
      if(mobile){assert.ok(Math.abs(menuBox.y+menuBox.height-(triggerBox.y+triggerBox.height-2))<=3,"menu does not align to function key bottom");assert.ok(menuBox.width<=width*.70,"menu too wide");}
      assert.ok(menuBox.x>=0&&menuBox.y>=0&&menuBox.x+menuBox.width<=width+1&&menuBox.y+menuBox.height<=height+1,"menu clipped");
      await page.locator('[data-menu-extra="gap"]').click();
      assert.ok(await page.locator("#extraDialog").isVisible());
      await page.locator(".sheet-handle").click();
      await functionButton.click();
      await page.locator('[data-menu-extra="custom"]').click();
      assert.ok(await page.locator("#extraDialog").isVisible());
      assert.equal(await page.locator("#extraTitle").innerText(),"公式库");
      await page.locator(".sheet-handle").click();
      if(width===390){
        await functionButton.click();await page.locator(".quick-manage").click();
        await page.locator('[data-favorite-tool="metric"]').click();await page.locator('[data-favorite-tool="gap"]').click();
        await page.getByRole("button",{name:"上移完成率 / 缺口率",exact:true}).click();
        assert.deepEqual(await page.evaluate(()=>readToolPrefs().favorites),["gap","metric"]);
        await page.locator(".sheet-handle").click();await functionButton.click();
        assert.deepEqual(await page.locator(".quick-section").first().locator("[data-quick-key]").evaluateAll(es=>es.map(e=>e.dataset.quickKey)),["gap","metric"]);
        assert.ok(await page.evaluate(()=>{const old=readToolPrefs(),keys=toolCatalog().map(t=>t.key);try{localWrite(TOOL_PREFS_KEY,{favorites:keys.slice(0,5),recent:keys.slice(5,10),chronological:keys.slice(5,10),manualRecent:false});renderToolQuickAccess();const sizes=[...document.querySelectorAll(".quick-section")].map(e=>e.querySelectorAll(".quick-tool").length);return sizes.every(n=>n===3)&&readToolPrefs().favorites.length===5&&readToolPrefs().recent.length===5;}finally{localWrite(TOOL_PREFS_KEY,old);renderToolQuickAccess();}}),"shortcut cap must not erase saved preferences");
        // Actual text geometry, not just visible buttons: catch inherited 25px icon width.
        assert.ok(await page.evaluate(()=>[...document.querySelectorAll(".quick-tool-label")].every(e=>{
          const r=e.getBoundingClientRect(),cs=getComputedStyle(e),normal=getComputedStyle(document.querySelector('.function-items [data-menu-extra="gap"]'));
          return r.width>75&&r.height<35&&cs.fontSize===normal.fontSize&&cs.whiteSpace==="nowrap";
        })),"quick tool text wrapped or mismatched");
        await page.locator('[data-menu-extra="custom"]').click();
        const template={name:"QC 测试",variables:[{name:"本期",label:"当前值",unit:"%",defaultValue:"52.3"},{name:"上期",label:"对比值",unit:"%",defaultValue:"55.9"},{name:"权重",label:"权重",unit:"",defaultValue:"2"}],outputs:[{name:"绝对变化",expression:"本期-上期",unit:"pp"},{name:"相对变化",expression:"(本期-上期)/上期*100",unit:"%"},{name:"加权差",expression:"(本期-上期)*权重",unit:"pp"}]};
        const raw=await page.evaluate(f=>evaluateLibraryFormula(f,["52.3","55.9","2"]).map(x=>x.value),template);
        assert.equal(raw[0],-3.6);assert.ok(Math.abs(raw[1]+360/55.9)<1e-12);assert.equal(raw[2],-7.2);
        assert.ok(await page.evaluate(f=>["本期+未知","本期 上期","1 2","本期+","本期/(上期","alert(1)"].every(expression=>{try{validateFormulaTemplate({...f,outputs:[{name:"x",expression,unit:""}]});return false;}catch{return true;}}),template));
        const saved=await page.evaluate(f=>storeFormula(f),template);
        await page.evaluate(f=>openFormulaRun(f),saved);
        assert.match(await page.locator("#extraResult").innerText(),/[-−]3\.6pp/);
        assert.match(await page.locator("#extraResult").innerText(),/[-−]7\.2pp/);
        await page.locator("#extraSave").click();
        await page.waitForFunction(async()=> (await getHistory()).some(x=>x.metadata?.key==="formulaLibrary"&&x.metadata.outputs.length===3));
        await page.locator(".formula-history-pick").first().click();await page.locator(".formula-history-item").first().waitFor({state:"visible"});
        assert.ok(await page.locator(".formula-history-item").count()>=3);
        page.once("dialog",d=>d.accept());await page.locator(".formula-history-item").first().click();
        assert.equal(await page.locator('[data-formula-value="0"]').evaluate(e=>e.value),"-3.6");
        await page.locator(".sheet-handle").click();
        // Validate data survives reload without modifying original stored history.
        await page.reload();await page.waitForFunction(()=>typeof readFormulaLibrary==="function");
        assert.deepEqual(await page.evaluate(()=>readToolPrefs().favorites),["gap","metric"]);
        assert.ok(await page.evaluate(id=>readFormulaLibrary().some(f=>f.id===id),saved.id));
        await functionButton.click();await page.locator('[data-menu-extra="custom"]').click();
        const card=page.locator('[data-formula-id="'+saved.id+'"]');
        await card.locator(".formula-summary").first().click();
        assert.equal(await page.locator("#extraTitle").innerText(),"QC 测试");
        await assertSheetActions(["formulaBack","formulaEdit","extraSave","extraCopy"]);
        await page.evaluate(()=>{const original=formulaRun;openFormulaRun({...original,name:"非常长的自定义公式名称用于检查顶部操作图标对齐"});});
        await assertSheetActions(["formulaBack","formulaEdit","extraSave","extraCopy"]);
        await page.evaluate(()=>openFormulaRun(readFormulaLibrary().find(x=>x.id===formulaRun.id)));
        await page.locator("#formulaEdit").click();
        await assertSheetActions(["formulaBack","formulaSave"]);
        assert.ok(await page.locator("#formulaBack").isVisible());
        assert.ok(await page.evaluate(()=>[...document.querySelectorAll("label.formula-editor-row")].every(row=>{
          const a=row.querySelector("span").getBoundingClientRect(),b=row.querySelector("input").getBoundingClientRect(),r=row.getBoundingClientRect();
          return Math.abs(a.y+a.height/2-b.y-b.height/2)<3&&b.width>70&&r.height<65;
        })),"editor fields stack or clip");
        // Simulate reduced visual viewport during a system keyboard, verify focused field stays inside sheet.
        await page.locator('[data-formula-variables="1:label"]').focus();
        await page.evaluate(()=>{window.__vvHeight=window.visualViewport.height;Object.defineProperty(window.visualViewport,"height",{configurable:true,get:()=>360});syncFormulaViewport();});
        assert.ok(await page.evaluate(()=>{const p=extraDialog.getBoundingClientRect(),r=document.activeElement.getBoundingClientRect(),b=extraDialog.querySelector(".sheet-body").getBoundingClientRect();return p.bottom<=361&&r.bottom<=b.bottom+2&&r.top>=b.top-2;}),"keyboard viewport clipping");
        await page.evaluate(()=>{delete window.visualViewport.height;releaseNativeEditor(extraDialog);syncFormulaViewport();});
        assert.ok(await page.locator("#formulaSave").isVisible());
        await page.locator("[data-formula-name]").fill("QC 已改名");
        await page.locator("#formulaSave").click();
        assert.equal(await page.locator("#extraTitle").innerText(),"QC 已改名");
        await page.getByRole("button",{name:"返回公式库",exact:true}).click();
        await card.getByRole("button",{name:"复制",exact:true}).click();
        await page.locator("#formulaSave").click();
        assert.equal(await page.locator("#extraTitle").innerText(),"QC 已改名（副本）");
        await page.getByRole("button",{name:"返回公式库",exact:true}).click();
        const copy=page.locator(".formula-card").filter({hasText:"QC 已改名（副本）"});
        await copy.getByRole("button",{name:"收藏QC 已改名（副本）",exact:true}).click();
        assert.equal(await page.evaluate(()=>readFormulaLibrary().find(f=>f.name==="QC 已改名（副本）").favorite),true);
        page.once("dialog",d=>d.accept());await copy.getByRole("button",{name:"删除",exact:true}).click();
        assert.equal(await page.evaluate(()=>readFormulaLibrary().some(f=>f.name==="QC 已改名（副本）")),false);
        await page.locator(".sheet-handle").click();
        await page.evaluate(async()=>{localStorage.removeItem(TOOL_PREFS_KEY);localStorage.removeItem(FORMULA_LIBRARY_KEY);for(const i of await getHistory())if(i.metadata?.key==="formulaLibrary")await deleteHistory(i.id);});
        if(mobile)await page.addStyleTag({content:":root{--test-safe-top:59px;--test-safe-bottom:34px;--test-bottom-gap:8px}"});
      }
      await functionButton.click();await page.locator('[data-menu-extra="discountReverse"]').click();
      const discount=await page.evaluate(()=>extraConfig.discountReverse.calc([80,100]));
      assert.equal(discount[0][1],"8 折");assert.equal(discount[1][1],"80.00%");assert.equal(discount[2][1],"20.00%");
      assert.equal(await page.evaluate(()=>extraConfig.discountReverse.calc([0,100])[0][1]),"0 折");
      assert.ok(await page.evaluate(()=>{try{extraConfig.discountReverse.calc([10,0]);return false;}catch{return true;}}));
      for(const [i,value] of [[0,"80"],[1,"100"]]){await page.locator('#extraFields [data-field="'+i+'"]').click();for(const k of value)await page.locator('[data-tool-key="'+k+'"]').click();await page.locator('[data-tool-key="完成"]').click();}
      assert.match(await page.locator("#extraResult").innerText(),/8 折/);
      await page.locator(".sheet-handle").click();
      assert.equal(await page.locator("#extraClose").count(),0,"old back button remains");
      await functionButton.click();await page.locator('[data-menu-extra="unit"]').click();
      assert.ok(await page.locator("#unitTabs").isVisible());
      assert.equal(await page.locator('[data-unit-kind]').count(),8);
      assert.equal(await page.locator('[data-unit="m"]').innerText(),"1,000");
      assert.ok(!(await page.locator("#toolKeyboard").isVisible()),"converter should open without keyboard");
      await page.locator('[data-unit="km"]').click();
      assert.ok(await page.locator("#toolKeyboard").isVisible());
      await page.locator('[data-tool-key="2"]').click();
      assert.equal(await page.locator('[data-unit="m"]').innerText(),"2,000");
      if(mobile){
        const swipe=async(dx)=>page.evaluate(dx=>{const sc=unitSwipeArea,send=(type,x)=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,"touches",{value:type==="touchend"?[]:[{clientX:x,clientY:160}]});sc.dispatchEvent(e);};send("touchstart",180);send("touchmove",180+dx);send("touchend",180+dx);return unitKind;},dx);
        assert.equal(await swipe(-90),"area");assert.ok(!(await page.locator("#toolKeyboard").isVisible()));
        assert.equal(await swipe(90),"length");assert.equal(await page.locator('[data-unit="m"]').innerText(),"2,000");
        // The synthetic swipe is not a user click; use programmatic activation to bypass ghost-click guard.
        await page.evaluate(()=>{unitSwipeBlockUntil=0;});
      }
      await page.locator('[data-unit="cm"]').click();
      await page.locator('[data-tool-key="5"]').click();
      assert.equal(await page.locator('[data-unit="m"]').innerText(),"0.05");
      await page.locator('[data-unit-kind="temperature"]').click();
      assert.ok(!(await page.locator("#toolKeyboard").isVisible()),"category switch should hide keyboard");
      await page.locator('[data-unit="c"]').click();
      for(const k of ["3","0"])await page.locator('[data-tool-key="'+k+'"]').click();
      assert.equal(await page.locator('[data-unit="f"]').innerText(),"86");
      assert.equal(await page.locator('[data-unit="k"]').innerText(),"303.15");
      // Direct icon actions: no second tap, no hidden menu; both remain aligned with the tool title.
      await assertSheetActions(["extraSave","extraCopy"]);
      await page.evaluate(()=>{window.__originalClipboard=Object.getOwnPropertyDescriptor(navigator,"clipboard");Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__actionCopied=text;}}});});
      await press("#extraCopy");
      assert.ok(await page.evaluate(()=>window.__actionCopied.includes("86")));
      assert.equal(await page.locator("#extraStatus").innerText(),"已复制");
      await page.evaluate(()=>{if(window.__originalClipboard)Object.defineProperty(navigator,"clipboard",window.__originalClipboard);else delete navigator.clipboard;delete window.__actionCopied;});
      assert.ok(await page.locator("#extraDialog").isVisible());
      assert.equal(await page.locator("#extraMore,#sheetMoreMenu").count(),0);
      // Every built-in calculation uses the same one-line header, including long names.
      await page.evaluate(()=>{const prefs=readToolPrefs();try{for(const key of Object.keys(extraConfig)){openExtra(key);const title=extraTitle.getBoundingClientRect(),save=extraSave.getBoundingClientRect(),copy=extraCopy.getBoundingClientRect();if(extraSave.hidden||extraCopy.hidden||Math.abs(title.y+title.height/2-save.y-save.height/2)>1||title.right>save.left||save.right>copy.left||copy.right>innerWidth)throw Error("Tool header misaligned: "+key);}}finally{localWrite(TOOL_PREFS_KEY,prefs);renderToolQuickAccess();}});
      await page.locator(".sheet-handle").click();
      assert.ok(!(await page.evaluate(()=>anyOverlayOpen())));
      if(width===390){
        const values=await page.evaluate(()=>[convertUnit("area",1,"km2","m2"),convertUnit("volume",1,"m3","L"),convertUnit("mass",1,"kg","g"),convertUnit("speed",1,"m/s","km/h"),convertUnit("time",1,"yr","d")]);
        [1e6,1000,1000,3.6,365].forEach((v,i)=>assert.ok(Math.abs(v-values[i])<1e-8));
      }
      assert.equal(await page.locator("#toolsPage,#customPage").count(),0,"legacy tools pages remain");
      await functionButton.click();
      await page.locator('[data-menu-extra="metric"]').click();
      assert.ok(await page.locator("#extraDialog").isVisible());
      assert.equal(await page.locator("#extraTitle").innerText(),"同比 / 环比");
      const sheet=await page.locator("#extraDialog").boundingBox();
      assert.ok(sheet.height>=height*.65&&sheet.y>=0&&sheet.y+sheet.height<=height+1,"tool sheet geometry");
      const enter=async(i,value)=>{await page.locator('#extraFields [data-field="'+i+'"]').click();for(const c of value)await page.locator('[data-tool-key="'+c+'"]').click();await page.locator('[data-tool-key="完成"]').click();};
      await enter(1,"52.3");await enter(2,"55.9");
      await press('#extraFields [data-field="1"]');assert.ok(await page.locator("#toolKeyboard").isVisible());
      await press('[data-tool-key="←"]');assert.equal(await page.locator('#extraFields [data-field="1"]').evaluate(e=>e.value),"52.");
      await press('#extraFields [data-field="1"]');await press('[data-tool-key="3"]');assert.equal(await page.locator('#extraFields [data-field="1"]').evaluate(e=>e.value),"52.3");
      await press('[data-tool-key="完成"]');assert.ok(!(await page.locator("#toolKeyboard").isVisible()));
      await press('#extraFields [data-field="2"]');await press('[data-tool-key="完成"]');
      assert.ok(!(await page.locator("#toolKeyboard").isVisible()));
      assert.match(await page.locator("#extraResult").innerText(),/-3.60pp/);
      assert.match(await page.locator("#extraResult").innerText(),/-6.44%/);
      await page.locator(".sheet-handle").click();
      if(width===390){
        await functionButton.click();await page.locator('[data-menu-extra="loan"]').click();
        await enter(0,"100000");await enter(1,"12");await enter(2,"0");
        assert.match(await page.locator("#extraResult").innerText(),/8,333.33/);
        await page.locator("#extraFields [data-field='3']").selectOption("principal");
        assert.match(await page.locator("#extraResult").innerText(),/首月应还/);
        assert.equal(await page.locator(".schedule-table tbody tr").count(),12);
        await enter(1,"24");
        assert.equal(await page.locator(".schedule-table tbody tr").first().locator("td").first().innerText(),"1");
        await page.locator(".schedule-next").click();
        assert.equal(await page.locator(".schedule-table tbody tr").first().locator("td").first().innerText(),"13");
        assert.ok(await page.locator(".schedule-next").isDisabled());
        await page.locator(".schedule-prev").click();
        assert.equal(await page.locator(".schedule-table tbody tr").first().locator("td").first().innerText(),"1");
        assert.ok(await page.locator(".schedule-prev").isDisabled());
        assert.ok(await page.locator(".schedule-viewport").evaluate(e=>e.scrollWidth>=e.clientWidth&&e.getBoundingClientRect().width<=extraDialog.getBoundingClientRect().width));
        await page.evaluate(()=>{window.originalScheduleDownload=downloadLocalFile;downloadLocalFile=(...args)=>window.scheduleExport=args;});
        await page.locator(".schedule-export").click();
        const csv=await page.evaluate(()=>{downloadLocalFile=window.originalScheduleDownload;return window.scheduleExport;});
        assert.equal(csv[1].split("\r\n").length,25);assert.match(csv[1],/24,4166\.67,4166\.67,0\.00,0\.00/);

        await page.locator(".sheet-handle").click();
        const rate=await page.evaluate(()=>extraConfig.reverse.calc([100000,12,100000/12]));
        assert.equal(rate[1][1],"0.00%");
        const date=await page.evaluate(()=>extraConfig.dateadd.calc(["2024-02-28",1]));
        assert.equal(date[0][1],"2024-02-29");
        const custom=await page.evaluate(()=>extraConfig.custom.calc(["(B-A)/B*100",9952,10000,"%"]));
        assert.equal(custom[0][1],"0.48%");
      }
      await page.locator("#openHistoryBtn").click();
      assert.ok(await page.locator("#historyDialog").isVisible());
      await page.locator("#closeHistoryBtn").click();
      const display=page.locator(".display-panel");
      const before=await display.boundingBox();
      await toggleScience();
      assert.equal(await fx.getAttribute("aria-pressed"),"true");
      const panel=await page.locator("#sciencePanel").boundingBox();
      const keys=await page.locator(".science-grid button").all();
      assert.equal(keys.length,24);
      for(const key of keys){const box=await key.boundingBox();assert.ok(box&&box.height>=24&&box.y>=panel.y-1&&box.y+box.height<=panel.y+panel.height+1,`science layout ${name} ${width}x${height}`);}
      const after=await display.boundingBox();
      assert.ok(Math.abs(before.y-after.y)<=1,"display position changed");
      await toggleScience();
      assert.equal(await fx.getAttribute("aria-pressed"),"false");
      const size=await page.evaluate(()=>({scroll:document.documentElement.scrollHeight,height:innerHeight}));
      assert.ok(size.scroll<=size.height+1,"page scrolls");
      const values=await page.evaluate(()=>["0.1+0.2","100+20%","100-20%","100*20%","100/20%","(6+9)/2+1.5*4","2^3^2","-2^2","500+10%+20%"].map(e=>evaluateExpression(e)));
      [0.3,120,80,20,500,13.5,512,-4,660].forEach((v,i)=>assert.ok(Math.abs(values[i]-v)<1e-9,`math ${i}`));
      // Exact decimal intermediates and cancellation, with unchanged calculator-percent semantics.
      assert.deepEqual(await page.evaluate(()=>["0.1+0.2","0.3-0.1","1/3*3","100000000000000+0.01-100000000000000","0.1*0.2","100+20%","2^3^2"].map(e=>evaluateExpression(e))),[0.3,0.2,1,0.01,0.02,120,512]);
      assert.equal(await page.evaluate(()=>normalizePaste("1,250\n3,680\t4,520").value),9450);
      assert.equal(await page.evaluate(()=>normalizePaste("（1，250＋２）÷２").value),626);
      assert.equal(await page.evaluate(()=>normalizePaste("10%\n20%").value),0.3);
      assert.equal(await page.evaluate(()=>normalizePaste(".5 + 1.").value),1.5);
      assert.ok(await page.evaluate(()=>["1,2","12元+3","1 2","1/0","2+","1\n标题","10%\n2"].every(s=>{try{normalizePaste(s);return false;}catch{return true;}})));
      // Both pages stay inside the viewport, including the narrow 375px phone.
      await page.evaluate(()=>{setExpression("1234.56");showCalcContext(resultEl);});
      for(const more of [false,true]){
        if(more)await page.evaluate(()=>contextPage("more"));
        const bounds=await page.locator("#calcContext").boundingBox();
        assert.ok(bounds&&bounds.x>=7&&bounds.x+bounds.width<=width-7&&bounds.y>=0&&bounds.y+bounds.height<=height,"capsule bounds");
      }
      await page.keyboard.press("Escape");assert.ok(!(await page.locator("#calcContext").isVisible()));
      await page.evaluate(()=>setExpression(""));
      if(width===390){
        await page.evaluate(()=>{setExpression("");undoEdits.length=0;redoEdits.length=0;});
        await press('[data-insert="7"]');await press('[data-insert="8"]');
        await press('[data-action="clear"]');assert.equal(await page.locator("#liveResult").innerText(),"0");
        await page.evaluate(()=>undoCalc());assert.equal(await page.locator("#liveResult").innerText(),"78");
        await page.evaluate(()=>redoCalc());assert.equal(await page.locator("#liveResult").innerText(),"0");
        await page.evaluate(()=>undoCalc());await press('[data-insert="9"]');assert.equal(await page.evaluate(()=>redoEdits.length),0);
        // Real mouse down/hold/up, and native Chromium touch sequence on mobile.
        const contextMenu=page.locator("#calcContext");
        const hold=async(selector)=>{
          const box=await page.locator(selector).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
          if(name==="chromium"&&mobile){
            const cdp=await context.newCDPSession(page);
            await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
            await page.waitForTimeout(550);
            await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
            await cdp.detach();
          }else{
            await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(550);await page.mouse.up();
          }
          await page.waitForTimeout(160);
        };
        const checkCapsule=async()=>{
          assert.ok(await contextMenu.isVisible(),"long-press menu closed on release");
          const r=await contextMenu.boundingBox();
          assert.ok(r.x>=7&&r.x+r.width<=width-7&&r.y>=0&&r.y+r.height<=height,"menu escaped viewport");
          assert.ok(r.height<=55&&r.width>r.height*2,"menu must be a horizontal capsule");
          assert.ok(await page.evaluate(()=>[...calcContext.querySelectorAll(".calc-context-row:not([hidden]) button:not([hidden])")].every(b=>{const r=b.getBoundingClientRect(),p=calcContext.getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1;})),"menu item clipped");
        };
        await press("#liveResult");assert.ok(!(await contextMenu.isVisible()));
        await hold("#liveResult");await checkCapsule();
        assert.equal(await page.locator("#liveResult").innerText(),"789");
        await press('[data-calc-command="more"]');await checkCapsule();
        await press('[data-calc-command="undo"]');assert.equal(await page.locator("#liveResult").innerText(),"78");
        assert.ok(!(await contextMenu.isVisible()));
        await hold("#expression");await checkCapsule();
        assert.ok(!(await page.locator('[data-calc-command="rmb"]').isVisible()));
        // Outside touch dismisses only, without entering a digit.
        await press('[data-insert="7"]');assert.ok(!(await contextMenu.isVisible()));
        assert.equal(await page.locator("#liveResult").innerText(),"78");
        await hold('[data-action="clear"]');assert.ok(!(await contextMenu.isVisible()),"AC must not open a menu");
        assert.equal(await page.locator("#liveResult").innerText(),"0");
        await page.evaluate(()=>undoCalc());assert.equal(await page.locator("#liveResult").innerText(),"78");
        await page.evaluate(()=>pasteCalculation("1,250\n3,680\t4,520"));assert.equal(await page.locator("#liveResult").innerText(),"9,450");
        await page.evaluate(()=>undoCalc());assert.equal(await page.locator("#liveResult").innerText(),"78");
        await page.evaluate(()=>{openPasteDialog();});await page.locator("#pasteText").fill("5*6");
        await page.locator("#applyPaste").click();assert.equal(await page.locator("#liveResult").innerText(),"30");
        await page.evaluate(()=>setExpression(""));
      }
      if(width===390){
        // Reproduce incomplete bracket editing and stale live values from iPhone.
        await page.evaluate(()=>{setExpression("(5+)÷4");selectToken(3);});
        assert.equal(await page.locator("#liveResult").innerText(),"—");
        await press('[data-insert="3"]');
        assert.equal(await page.locator("#liveResult").innerText(),"2");
        assert.equal(await page.evaluate(()=>evalExpression()),"(5+3)/4");
        await page.evaluate(()=>{setExpression("(5+3)÷4");selectToken(4);});
        await toggleScience();await press('[data-sci="pow2"]');
        assert.equal(await page.locator("#liveResult").innerText(),"16");
        await page.evaluate(()=>setExpression("4"));
        await press('[data-sci="pow2"]');
        assert.equal(await page.locator("#liveResult").innerText(),"16");
        await press('[data-sci="pow3"]');
        assert.equal(await page.locator("#liveResult").innerText(),"4,096");
        assert.match(await page.locator("#expression").innerText(),/\(4²\)³/);
        await press('[data-insert="2"]');
        assert.equal(await page.locator("#liveResult").innerText(),"2");
        await toggleScience();
        await page.locator('[data-action="clear"]').click();
        for(const ch of ["3","0"])await page.locator('[data-insert="'+ch+'"]').click();
        await toggleScience();
        await page.locator('[data-sci="sin"]').click();
        assert.match(await page.locator("#expression").innerText(),/sin/);
        assert.equal(await page.locator("#liveResult").innerText(),"0.5");
        await toggleScience();
        await page.locator('[data-action="equals"]').click();
        await page.waitForFunction(async()=> (await getHistory()).length===1);
        await page.locator('[data-action="equals"]').click();
        assert.equal(await page.evaluate(async()=> (await getHistory()).length),1);
        await page.reload();
        await page.waitForFunction(async()=> (await getHistory()).length===1);
        assert.equal(await page.locator("#fullHistoryContent .history-row").count(),0,"hidden full history must not render at mobile launch");
        if(name==="chromium"){
          await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:15000});
          await context.setOffline(true);
          const cachedResponse=await page.reload();
          assert.ok(cachedResponse.fromServiceWorker(),"offline launch must come from service worker");
          assert.equal(await page.evaluate(()=>evaluateExpression("8*7")),56);
          await context.setOffline(false);
        }
      }
      if(width===390){
        // Motion-enabled regression: close/reopen quickly and ensure no ghost overlay or input lock.
        // Native text editor lifecycle (OS keyboard chrome itself requires a real iPhone).
        await functionButton.click();await page.locator('[data-menu-extra="life"]').click();
        const nameField=page.locator('#extraFields [data-field="2"]');
        await nameField.fill("键盘回归");await nameField.focus();
        assert.ok(await page.evaluate(()=>isNativeEditor(document.activeElement)));
        assert.ok(await page.locator("#extraDialog").evaluate(e=>e.classList.contains("native-editor-used")));
        assert.equal(await page.locator("#extraDialog").evaluate(e=>getComputedStyle(e,"::backdrop").backgroundColor),"rgb(0, 0, 0)");
        await nameField.press("Enter");
        assert.ok(await page.evaluate(()=>!isNativeEditor(document.activeElement)));
        assert.equal(await nameField.inputValue(),"键盘回归");
        await nameField.focus();
        await page.evaluate(()=>closeToolSheet());
        assert.ok(await page.evaluate(()=>!isNativeEditor(document.activeElement)&&!extraDialog.open));
        await page.waitForFunction(()=>!extraDialog.classList.contains("native-editor-used"));
        await functionButton.click();await page.locator('[data-menu-extra="life"]').click();
        assert.ok(await page.evaluate(()=>!isNativeEditor(document.activeElement)));
        await page.locator(".sheet-handle").click();
        await page.emulateMedia({reducedMotion:"no-preference"});
        await page.locator("#openFunctionMenu").click();
        await page.locator("#openSettingsBtn").click();
        assert.ok(await page.evaluate(()=>{const a=document.querySelector("#checkUpdateBtn"),b=document.querySelector("#versionLog summary"),x=a.querySelector("span").getBoundingClientRect(),y=b.querySelector(".settings-row-icon").getBoundingClientRect();return Math.abs(x.left-y.left)<2&&Math.abs(x.width-y.width)<2&&getComputedStyle(a).fontSize===getComputedStyle(b).fontSize;}),"settings row alignment");
        await page.locator("#versionLog summary").click();
        assert.ok(await page.locator("#versionLog article").first().isVisible());
        assert.match(await page.locator("#versionLog article").first().innerText(),/V0\.18\.0/);
        await page.locator("#versionLog summary").click();
        await page.locator("#openDataManager").click();
        assert.ok(await page.locator("#dataManagerDialog").isVisible());
        await page.locator("#closeDataManager").click();
        await page.waitForFunction(()=>!dataManagerDialog.open&&!settingsMenu.open);
        const prior=await page.evaluate(()=>makeBackup());
        await page.evaluate(async()=>{
          await addHistory({type:"basic",expression:"987+13",result:"1000",rawResult:1000,createdAt:Date.now()});
          await addHistory({type:"extra",expression:"测试日期",result:"1 天",createdAt:Date.now(),metadata:{key:"datediff",values:["2026-01-01","2026-01-02"]}});
        });
        await page.locator("#openHistoryBtn").click();
        await page.locator("#historySearch").fill("987+13");
        await page.waitForFunction(()=>document.querySelectorAll("#fullHistoryContent .managed-history-row").length===1);
        assert.equal(await page.locator("#historySizePreview").count(),0);
        assert.ok(await page.evaluate(()=>{const row=document.querySelector(".managed-history-row"),a=row.querySelector(".history-expression"),b=row.querySelector(".history-result"),actions=row.querySelector(".history-row-actions");return getComputedStyle(a).textOverflow==="ellipsis"&&getComputedStyle(b).whiteSpace==="nowrap"&&a.parentElement===b.parentElement&&actions.parentElement===row.querySelector(".history-time").parentElement&&b.getBoundingClientRect().top<a.getBoundingClientRect().top&&actions.getBoundingClientRect().top<row.querySelector(".history-time").getBoundingClientRect().top&&row.getBoundingClientRect().height<80;}),"history row not compact");
        await page.evaluate(async()=>{await addHistory({type:"basic",expression:"12345678901234567890+98765432109876543210",result:"111111111011111111100",createdAt:Date.now()});});
        await page.locator("#historySearch").fill("12345678901234567890");
        await page.waitForFunction(()=>document.querySelectorAll(".managed-history-row").length===1);
        const longRow=page.locator(".managed-history-row");
        assert.ok(await longRow.evaluate(r=>{const a=r.querySelector(".history-expression");return a.scrollWidth>a.clientWidth&&getComputedStyle(a).textOverflow==="ellipsis";}));
        await longRow.evaluate(r=>r.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"})));
        assert.ok(await page.locator("#historyHoverDetail").isVisible());
        await longRow.evaluate(r=>r.dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"})));
        await longRow.evaluate(r=>r.dispatchEvent(new PointerEvent("pointerdown",{pointerId:99,pointerType:"touch",isPrimary:true,bubbles:true,clientX:30,clientY:30})));
        await page.locator("#historyDetailDialog").waitFor({state:"visible"});
        await page.evaluate(()=>document.dispatchEvent(new PointerEvent("pointerup",{pointerId:99,pointerType:"touch",bubbles:true})));
        assert.ok((await page.locator("#historyDetailBody").innerText()).replaceAll(",","").includes("12345678901234567890"));
        await page.locator("#closeHistoryDetail").click();
        await page.locator("#historySearch").fill("987+13");
        await page.waitForFunction(()=>document.querySelectorAll(".managed-history-row").length===1);
        await page.locator("#fullHistoryContent").getByRole("button",{name:"收藏记录",exact:true}).click();
        await page.waitForFunction(()=>document.querySelector(".history-star-active"));
        await page.locator("#fullHistoryContent").getByRole("button",{name:"编辑备注",exact:true}).click();
        await page.locator("#historyNoteText").fill("费用测试");
        await page.locator("#saveHistoryNote").click();
        await page.locator("#historyNoteDialog").waitFor({state:"hidden"});
        await page.locator("#historySearch").fill("费用测试");
        assert.equal(await page.locator("#fullHistoryContent .managed-history-row").count(),1);
        await page.locator("#historyFavoriteFilter").click();
        assert.equal(await page.locator("#fullHistoryContent .managed-history-row").count(),1);
        await page.locator("#historyCategory").selectOption("date");
        assert.equal(await page.locator("#fullHistoryContent .managed-history-row").count(),0);
        await page.locator("#historyCategory").selectOption("basic");
        const snapshot=await page.evaluate(()=>makeBackup());
        assert.ok(snapshot.history.some(i=>i.favorite&&i.note==="费用测试"));
        assert.ok(await page.evaluate(()=>historyCsv(filterManagedHistory()).includes("费用测试")));
        assert.ok(await page.evaluate(()=>csvCell("=1+2").startsWith('"\'=')&&csvCell('x"y')==='"x""y"'));
        await page.locator("#historySelectMode").click();await page.locator("#historySelectAll").click();await page.locator("#historyDeleteSelected").click();
        await page.locator("#cancelClearBtn").click();assert.equal(await page.locator("#fullHistoryContent .managed-history-row").count(),1);
        await page.locator("#historyDeleteSelected").click();await page.locator("#confirmClearBtn").click();
        await page.waitForFunction(()=>document.querySelectorAll("#fullHistoryContent .managed-history-row").length===0);
        await page.locator("#closeHistoryBtn").click();
        await page.evaluate(async b=>{await restoreBackupData(b);},snapshot);
        assert.ok(await page.evaluate(async()=> (await getHistory()).some(i=>i.favorite&&i.note==="费用测试")));
        assert.ok(await page.evaluate(async b=>{const n=(await getHistory()).length;try{await restoreBackupData({...b,schemaVersion:999});return false;}catch{return (await getHistory()).length===n;}},snapshot));
        // Round-trip every persisted namespace (including formula, tool prefs and life/countdown data).
        assert.deepEqual(await page.evaluate(()=>backupSettings()),snapshot.settings);
        await page.evaluate(b=>restoreBackupData(b),prior);
        await page.locator("#openFunctionMenu").click();
        // Native top layer: no overridden showModal/close methods, no custom shade.
        assert.ok(await page.evaluate(()=>supportsPopover&&functionMenu.matches(":popover-open")));
        assert.equal(await page.locator("#overlayShade").count(),0);
        await page.evaluate(()=>{closePopup(functionMenu);showFunctionMenu();});
        assert.ok(await menu.isVisible());
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden"});
        await page.locator("#openFunctionMenu").click();
        await page.keyboard.press("Escape");await menu.waitFor({state:"hidden"});
        await page.locator("#openHistoryBtn").click();
        assert.ok(await page.evaluate(()=>historyDialog.matches(":modal")&&historyDialog.showModal===HTMLDialogElement.prototype.showModal));
        assert.notEqual(await page.locator("#historyDialog").evaluate(e=>getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter),"none");
        await page.locator("#clearHistoryBtn").click();
        assert.ok(await page.evaluate(()=>confirmDialog.matches(":modal")&&historyDialog.open));
        await page.keyboard.press("Escape");await page.locator("#confirmDialog").waitFor({state:"hidden"});
        assert.ok(await page.locator("#historyDialog").isVisible());
        await page.locator("#closeHistoryBtn").click();
        await page.locator("#historyDialog").waitFor({state:"hidden"});
        await page.locator("#openFunctionMenu").click();
        await page.locator('[data-menu-extra="loan"]').click();
        await page.locator('#extraFields [data-field="0"]').click();
        await page.locator('[data-tool-key="7"]').click();
        await page.locator('[data-tool-key="完成"]').click();
        await page.locator("#toolKeyboard").waitFor({state:"hidden"});
        await page.waitForFunction(()=>extraDialog.getAnimations().every(a=>a.playState!=="running"));
        const drag=await page.locator(".sheet-handle").boundingBox();
        await page.mouse.move(drag.x+drag.width/2,drag.y+drag.height/2);await page.mouse.down();await page.mouse.move(drag.x+drag.width/2,drag.y+drag.height/2+16,{steps:4});
        const following=await page.locator("#extraDialog").evaluate(e=>parseFloat(getComputedStyle(e).translate.split(" ")[1]));assert.ok(following>=12&&following<=20,"sheet not tracking finger");
        assert.ok(await page.locator("#extraDialog").evaluate(e=>{const s=parseFloat(e.style.scale);return s<1&&s>.95;}),"sheet width does not track drag");
        await page.mouse.up();await page.waitForFunction(()=>!sheetRestore||sheetRestore.playState==="finished");assert.ok(await page.locator("#extraDialog").isVisible(),"small drag dismissed sheet");
        await page.mouse.move(drag.x+drag.width/2,drag.y+drag.height/2);await page.mouse.down();
        await page.mouse.move(drag.x+drag.width/2,drag.y+drag.height/2+120,{steps:8});await page.mouse.up();
        await page.locator("#extraDialog").waitFor({state:"hidden"});
        assert.ok(!(await page.evaluate(()=>anyOverlayOpen())));
        await page.locator('[data-action="clear"]').click();
        await page.locator('[data-insert="7"]').click();
        assert.equal(await page.locator("#liveResult").innerText(),"7");
      }
      // V0.15.0 — boundary cases and real tool/history interaction.
      const newChecks=await page.evaluate(()=>{
        const n=extraConfig, invalid=(key,args)=>{try{n[key].calc(args);return false;}catch{return true;}};
        return {
          weekdays:weekdayRange("2026-12-14","2026-12-20"),
          single:weekdayRange("2026-12-19","2026-12-19"),
          leap:preciseAge("2000-02-29","2025-02-28"),
          month:preciseAge("2025-01-31","2025-03-02"),
          time:n.timediff.calc(["2026-12-17","23:30","2026-12-18","01:15"])[0][1],
          aa:splitPayment(100,3), equal:splitPayment(0,1),
          fuel:n.fuel.calc([500,35,8])[0][1],
          electric:n.electric.calc([1000,2,30,0.5])[0][1],
          compare:n.unitprice.calc([12,500,20,1000])[0][1],
          shopping:n.shopping.calc([200,90,150,20,10])[0][1],
          threshold:n.shopping.calc([100,80,100,20,0])[0][1],
          deposit:n.deposit.calc([10000,2,24,"compound"])[0][1],
          exchange:n.exchange.calc(["USD","CNY",100,7])[0][1],
          capacities:[convertUnit("storage",1,"GiB","MiB"),convertUnit("storage",1,"GB","MB"),convertUnit("storage",8,"bit","B")],
          rejects:[invalid("workdays",["2026-02-30","2026-03-01"]),invalid("workdays",["2026-12-20","2026-12-14"]),invalid("timediff",["2026-12-17","23:30","2026-12-17","01:15"]),invalid("splitbill",[100,0]),invalid("splitbill",[1.001,2]),invalid("fuel",[0,35,8]),invalid("electric",[1000,25,1,1]),invalid("unitprice",[12,0,20,1000]),invalid("shopping",[100,101,0,0,0]),invalid("deposit",[1000,2,-1,"simple"]),invalid("exchange",["USD","USD",1,2])]
        };
      });
      assert.deepEqual(newChecks.weekdays,{total:7,weekdays:5,weekends:2});
      assert.deepEqual(newChecks.single,{total:1,weekdays:0,weekends:1});
      assert.deepEqual(newChecks.leap,{years:25,months:0,days:0,elapsed:9131});
      assert.equal(newChecks.month.months,1);assert.equal(newChecks.month.days,2);
      assert.equal(newChecks.time,"0 天 1 小时 45 分");
      assert.deepEqual(newChecks.aa,{base:3333,remainder:1,people:3});
      assert.deepEqual(newChecks.equal,{base:0,remainder:0,people:1});
      assert.match(newChecks.fuel,/^7 L/);assert.match(newChecks.electric,/30\.00 元/);
      assert.equal(newChecks.compare,"商品 B");assert.match(newChecks.shopping,/150\.00 元/);assert.match(newChecks.threshold,/80\.00 元/);
      assert.match(newChecks.deposit,/404\.00 元/);assert.equal(newChecks.exchange,"700 CNY");
      assert.deepEqual(newChecks.capacities,[1024,1000,1]);assert.ok(newChecks.rejects.every(Boolean));
      const financial=await page.evaluate(()=>{
        const p=1000000,n=360,a=3.5,method="annuity",schedule=loanSchedule(p,n,a,method),summary=loanValues(p,n,a,method),sum=(rows,key)=>rows.reduce((v,x)=>v+x[key],0),close=(a,b)=>Math.abs(a-b)<1e-7;
        const shortened=prepaymentData(p,n,a,method,60,200000,"shorten",1000),reduced=prepaymentData(p,n,a,method,60,200000,"reduce",1000),full=prepaymentData(p,n,a,method,60,0,"full",1000);
        const simple=prepaymentData(1200,12,0,"principal",2,400,"shorten",10);
        const grid=lifeGridData("2000-02-29",3,"week","2001-02-28"),months=lifeGridData("2000-02-29",3,"month","2001-02-28"),past=lifeGridData("2000-01-01",1,"year","2026-01-01");
        const fails=fn=>{try{fn();return false;}catch{return true;}};
        return {sums:close(sum(schedule,"principal"),p)&&close(sum(schedule,"interest"),summary.interest)&&schedule.at(-1).balance===0,shorten:[shortened.months,Math.round(shortened.net),close(shortened.newPayment,shortened.oldPayment),close(sum(shortened.rows,"principal"),shortened.after)],reduce:[reduced.months,Math.round(reduced.net),reduced.newPayment<reduced.oldPayment],full:[full.months,full.after,Math.round(full.net),full.rows.length],simple:[simple.months,simple.net,simple.after,simple.rows.at(-1).balance],rates:[periodicIRR([-100,110]).rate,periodicIRR([-100,90]).rate,periodicIRR([-100,0,121]).rate,periodicIRR([100,-110]).rate,periodicIRR([-100,100]).rate],irr:extraConfig.irr.calc(["monthly","-100,110"])[0][1],reverse:extraConfig.reverse.calc([1000,1,1100,10,5])[0][1],grid:[grid.complete,grid.current,grid.total],months:[months.complete,months.current,months.total],past:[past.complete,past.current,past.future],milestone:lifeMilestones("2026-01-31","2026-02-28").find(x=>x.name==="满月"),reject:[fails(()=>periodicIRR([-100,200,-110])),fails(()=>periodicIRR([100,200])),fails(()=>parseCashFlows("-100,abc,110")),fails(()=>prepaymentData(1000,12,5,"annuity",12,100,"reduce")),fails(()=>prepaymentData(1000,12,5,"annuity",0,1001,"reduce")),fails(()=>loanSchedule(1000,0,5,"annuity"))]};
      });
      assert.ok(financial.sums);assert.deepEqual(financial.shorten,[207,216782,true,true]);assert.deepEqual(financial.reduce,[300,99374,true]);assert.equal(financial.full[0],0);assert.equal(financial.full[1],0);assert.equal(financial.full[3],0);assert.deepEqual(financial.simple,[6,-10,600,0]);
      [0.1,-0.1,0.1,0.1,0].forEach((x,i)=>assert.ok(Math.abs(x-financial.rates[i])<1e-9));assert.equal(financial.irr,"213.84%");assert.equal(financial.reverse,"11.62%");
      assert.deepEqual(financial.grid,[53,1,159]);assert.deepEqual(financial.months,[12,1,36]);assert.deepEqual(financial.past,[1,0,0]);assert.deepEqual(financial.milestone,{name:"满月",date:"2026-02-28",delta:0});assert.ok(financial.reject.every(Boolean));

      if(width===390||width===1280){
        const previous=await page.evaluate(()=>readToolPrefs());
        await functionButton.click();await page.locator('[data-menu-extra="splitbill"]').click();
        assert.equal(await page.locator("#extraTitle").innerText(),"AA 分账");
        assert.ok(!(await page.locator("#toolKeyboard").isVisible()));
        await page.locator('#extraFields [data-field="0"]').click();
        for(const k of ["1","0","0"])await page.locator('[data-tool-key="'+k+'"]').click();
        await page.locator('[data-tool-key="完成"]').click();
        await page.locator('#extraFields [data-field="1"]').click();
        await page.locator('[data-tool-key="3"]').click();
        await page.locator('[data-tool-key="完成"]').click();
        assert.match(await page.locator("#extraResult").innerText(),/33\.34 元/);
        await page.locator("#extraSave").click();
        await page.waitForFunction(()=>document.getElementById("extraStatus").textContent==="已保存");
        const saved=await page.evaluate(async()=>{const h=(await getHistory()).find(x=>x.metadata?.key==="splitbill");return {category:classifyHistory(h),values:h.metadata.values,found:readToolPrefs().recent.includes("splitbill")};});
        assert.deepEqual(saved,{category:"daily",values:[100,3],found:true});
        await page.locator(".sheet-handle").click();
        assert.ok(!(await page.evaluate(()=>anyOverlayOpen())));
        await page.evaluate(p=>localWrite(TOOL_PREFS_KEY,p),previous);
      }
      if(width===390||width===1280){
        const priorPrefs=await page.evaluate(()=>readToolPrefs());
        await functionButton.click();await page.locator('[data-menu-extra="prepayment"]').click();
        assert.equal(await page.locator("#extraTitle").innerText(),"提前还贷");
        await page.evaluate(()=>openExtra("prepayment",[100000,24,5,"annuity",6,20000,"reduce",100]));
        assert.match(await page.locator("#extraResult").innerText(),/扣手续费净节省/);
        assert.equal(await page.locator(".schedule-table tbody tr").count(),12);
        await page.locator('#extraFields [data-field="6"]').selectOption("shorten");
        assert.match(await page.locator("#extraResult").innerText(),/缩短期数/);
        await page.locator('#extraFields [data-field="6"]').selectOption("full");
        assert.ok(!(await page.locator('#extraFields [data-field="5"]').isVisible()));
        assert.match(await page.locator(".loan-detail").innerText(),/贷款已结清/);
        assert.equal(await page.locator(".schedule-table").count(),0);
        await page.locator(".sheet-handle").click();
        await functionButton.click();await page.locator('[data-menu-extra="irr"]').click();
        const input=page.locator('#extraFields textarea.sheet-cashflow');
        await input.fill("-10000\n11000");await page.locator('#extraFields [data-field="0"]').selectOption("annual");
        assert.match(await page.locator("#extraResult").innerText(),/10\.00%/);
        await input.fill("-10000\n20000\n-11000");assert.match(await page.locator("#extraResult").innerText(),/多解/);
        await input.fill("-10000\n11000");await page.locator("#extraSave").click();
        await page.waitForFunction(()=>document.getElementById("extraStatus").textContent==="已保存");
        const stored=await page.evaluate(async()=>{const h=(await getHistory()).find(x=>x.metadata?.key==="irr");return {category:classifyHistory(h),values:h.metadata.values,expression:h.expression};});
        assert.equal(stored.category,"finance");assert.deepEqual(stored.values,["annual","-10000\n11000"]);assert.match(stored.expression,/2 笔现金流/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(v=>openExtra("irr",v),stored.values);
        assert.equal(await input.inputValue(),"-10000\n11000");assert.match(await page.locator("#extraResult").innerText(),/10\.00%/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(p=>localWrite(TOOL_PREFS_KEY,p),priorPrefs);
      }
      const invest=await page.evaluate(()=>{const close=(x,y)=>Math.abs(x-y)<1e-9;return {position:positionRows(["add",100,10,8,100,0,0,100])[0][1],target:positionRows(["target",100,10,8,0,0,9,100])[0][1],breakEven:breakEvenRows([100,10,0.025,5,0,0,0])[0][1],grid:close(gridData([1,2,2,"linear",100,0.001,0,0,0]).reduce((s,r)=>s+r.net,0),100),roi:investmentRows([100,110,5,2,365])[0][1],fx:exchangeRows(["USD","CNY",100,7,"2026-12-18","Frankfurter 参考价"])[3][1]};});
      assert.deepEqual(invest,{position:"9",target:"100",breakEven:"10.05",grid:true,roi:"13.00%",fx:"Frankfurter 参考价 · 2026-12-18"});
      if(width===390){
        await page.evaluate(()=>openExtra("grid",[1,2,20,"linear",100,0.001,0,0,0]));
        assert.equal(await page.locator(".schedule-table tbody tr").count(),12);
        await page.locator(".schedule-pager button").last().click();assert.equal(await page.locator(".schedule-table tbody tr").count(),8);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>{window.__testOriginalFetch=window.fetch;window.fetch=(url,options)=>String(url)==="https://api.frankfurter.dev/v2/rate/USD/CNY"?Promise.resolve(new Response(JSON.stringify({base:"USD",quote:"CNY",rate:7,date:"2026-12-18"}),{headers:{"Content-Type":"application/json"}})):window.__testOriginalFetch(url,options);});
        await page.evaluate(()=>openExtra("exchange",["USD","CNY",100,""]));
        await page.getByRole("button",{name:"获取最新参考价"}).click();await page.waitForFunction(()=>document.querySelector("#extraResult").textContent.includes("Frankfurter 参考价"));
        assert.match(await page.locator("#extraResult").innerText(),/700 CNY/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>{window.fetch=window.__testOriginalFetch;delete window.__testOriginalFetch;});
        await page.evaluate(()=>openExtra("exchange",["USD","CNY",100,""]));
        await page.getByRole("button",{name:"使用缓存"}).click();assert.match(await page.locator("#extraResult").innerText(),/Frankfurter 缓存/);
        await page.locator(".sheet-handle").click();
      }
      const professional=await page.evaluate(()=>{
        const close=(a,b,t=1e-8)=>Math.abs(a-b)<t;
        const chain=chainData(["percent","流量,45,48\n转化,120,122\n单间夜,95,96"]),structure=structureData("新客,100,1000,150,1200\n老客,200,1000,240,1100"),ratio=ratioData(["percent",100,1000,150,1200]),ab=abConversion([120,1000,100,1000,"0.05"]),fish=abConversion([0,5,5,5,"0.05"]),st=statsData(["1,2,3,4,100","iqr"]),missing=structureData("旧组,10,100,0,0\n新组,0,0,20,100");
        const throws=(f)=>{try{f();return false;}catch{return true;}};
        return {chain:close(chain.delta,chain.effects.reduce((s,x)=>s+x,0)),structure:close(structure.delta,structure.value+structure.structure),missing:close(missing.delta,missing.structure)&&close(missing.value,0),ratio:close(ratio.delta,ratio.num+ratio.den),ab:close(ab.pv,.153,0.003)&&ab.low<0&&ab.high>0,fish:fish.small&&close(fish.pv,.0079365079,1e-6),welch:close(tP(2.22813885,10),.05,1e-6),sample:Math.abs(requiredN(.1,.12,.05,.8)-3840)<20,stats:st.outliers.length===1&&st.outliers[0]===100&&st.quantile(.5)===3,correlation:correlationRows(["1,2\n2,4\n3,6"])[0][1]==="1",cagr:cagrRows([100,121,2])[0][1]==="10.00%",weighted:weightedRows(["10, 1\n20, 3"])[0][1]==="17.5",goal:goalRows(["numerator",10,30,50,"integer"])[0][1]==="15",roi:roiRows([120,100])[0][1]==="1.2 倍",margin:marginRows([100,60,10])[0][1]==="40.00%",tgi:tgiRows([30,100,20,100])[0][1]==="150",funnel:funnelRows(["曝光,100\n详情,50\n下单,10"])[0][1]==="10.00%",invalid:throws(()=>parseRows("a,1\na,2",2,true))&&throws(()=>abConversion([10,1,0,1,"0.05"]))&&throws(()=>funnelData("A,10\nB,20"))};
      });
      assert.ok(Object.values(professional).every(Boolean),JSON.stringify(professional));
      if(width===390){
        await page.evaluate(()=>openExtra("chain",["percent","流量,45,48\n转化,120,122\n单间夜,95,96"]));
        assert.equal(await page.locator(".schedule-table tbody tr").count(),3);assert.match(await page.locator("#extraResult").innerText(),/整体波动/);
        await page.locator("#extraSave").click();
        await page.waitForFunction(()=>document.getElementById("extraStatus").textContent==="已保存");
        const saved=await page.evaluate(async()=>{const x=(await getHistory()).find(x=>x.metadata?.key==="chain");return [classifyHistory(x),x.metadata.values];});
        assert.equal(saved[0],"metric");assert.equal(saved[1][1],"流量,45,48\n转化,120,122\n单间夜,95,96");
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>openExtra("sample",["sample",10,2,4000,"0.05","0.8"]));
        assert.match(await page.locator("#extraResult").innerText(),/每组所需样本量/);
        await page.locator('#extraFields [data-field="0"]').selectOption("mde");assert.match(await page.locator("#extraResult").innerText(),/最小可检测绝对提升/);
        await page.locator(".sheet-handle").click();
      }
      // V0.16.4 — original roadmap gaps, timezone DST, AA and contribution details.
      const v164=await page.evaluate(()=>{
        const near=(a,b,e=1e-8)=>Math.abs(a-b)<e,throws=f=>{try{f();return false;}catch{return true;}};
        const sale=multiDiscountData([100,3,2,1,50,0,10]),gift=multiDiscountData([100,2,2,0,100,1,0]),all=multiDiscountData([100,2,2,1,50,0,1000]),shop=shoppingComparison("半价,150,2\n买赠,200,3");
        const early=localToEpoch("2024-11-03","01:30","America/New_York","early"),late=localToEpoch("2024-11-03","01:30","America/New_York","late");
        const zone=zoneConvertRows(["2026-12-20","12:00","Asia/Shanghai","America/New_York","early"]),dst=zonedDurationRows(["2024-03-10","01:30","America/New_York","early","2024-03-10","03:30","America/New_York","early"]);
        const metrics=metricBatchData(["auto","流量QC\t45%\t48%\n收益差\t-1.2pp\t-0.8pp\nDAU\t1,000\t1,200"]),chain=chainData(["number","A,45%,48%\nB,2,3"]),aa=aaData(["C,100,1000\nD,110,1000\nE,150,1000","0.05"]),inc=incrementRows([1000,500,120,50,3000,1250,250]),detail=contributionDetail("structure",["新客,100,1000,150,1200\n老客,200,1000,240,1100","12月","11月"]);
        return {sale:sale.paid===240&&sale.unit===80&&gift.totalQty===3&&near(gift.unit,200/3)&&all.paid===0,shop:shop.names[0]==="买赠",badSale:throws(()=>multiDiscountData([10,2,2,3,50,0,0])),zone:zone[0][1]==="2026-12-19 23:00",gap:throws(()=>localToEpoch("2024-03-10","02:30","America/New_York")),overlap:early.ambiguous&&late.ambiguous&&late.epoch-early.epoch===3600000,dst:dst[0][1]==="1 小时 0 分",halfHour:zoneConvertRows(["2026-12-20","12:00","Asia/Shanghai","Asia/Kolkata","early"])[0][1]==="2026-12-20 09:30",invalidDuration:throws(()=>zonedDurationRows(["2026-12-21","12:00","UTC","early","2026-12-20","12:00","UTC","early"])),metrics:metrics[0].d===3&&near(metrics[1].d,.4)&&metrics[1].rel===null&&metrics[2].d===200,units:throws(()=>metricBatchData(["auto","a,1%,2pp"]))&&throws(()=>chainData(["number","a,1pp,2pp"])),chain:near(chain.cur,1.44)&&near(chain.delta,chain.effects.reduce((a,b)=>a+b,0)),aa:aa.flag===2&&aa.pairs.every(r=>r.adjusted>=r.pv)&&near(aa.pairs[1].adjusted,.002170,1e-5),increment:inc[0][1]==="20"&&inc.at(-1)[1]==="2 倍",periods:detail.title.includes("12月")&&detail.title.includes("11月")&&detail.headers[4]==="贡献(pp)"&&detail.headers[5]==="贡献占比",legacy:contributionDetail("chain",["percent","流量,45,48"]).title.includes("当前周期")};
      });
      assert.ok(Object.values(v164).every(Boolean),JSON.stringify(v164));
      if(width===390||width===1280){
        await page.evaluate(()=>openExtra("timezone",["2024-11-03","01:30","America/New_York","UTC","early"]));
        assert.match(await page.locator("#extraResult").innerText(),/2024-11-03 05:30/);
        await page.locator('#extraFields [data-field="4"]').selectOption("late");assert.match(await page.locator("#extraResult").innerText(),/2024-11-03 06:30/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>openExtra("chain",["percent","小,100,101\n大,100,120","2026-12","2026-11"]));
        assert.match(await page.locator(".analysis-head strong").innerText(),/2026-12.*2026-11/);
        assert.equal(await page.locator(".contribution-chart-row").count(),2);
        await page.getByLabel("贡献明细排序").selectOption("abs");
        assert.equal(await page.locator(".schedule-table tbody tr").first().locator("td").first().innerText(),"大");
        assert.equal(await page.getByRole("button",{name:"复制表格"}).count(),1);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>openExtra("metricBatch",["auto","流量QC\t45%\t48%\n收益差\t-1.2pp\t-0.8pp"]));
        assert.equal(await page.locator(".schedule-table tbody tr").count(),2);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/\+3\.00pp/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>openExtra("aa",["C,100,1000\nD,110,1000\nE,150,1000","0.05"]));
        assert.equal(await page.locator(".schedule-table tbody tr").count(),3);assert.match(await page.locator("#extraResult").innerText(),/2 \/ 3 对/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(()=>openExtra("multiDiscount",[100,3,2,1,50,0,10]));assert.match(await page.locator("#extraResult").innerText(),/240\.00 元/);
        await page.locator(".sheet-handle").click();
      }
      // V0.17.0: table parsing, typed values, row errors, safe formulas and real UI/history.
      const v170=await page.evaluate(()=>{
        const near=(a,b)=>Math.abs(a-b)<1e-9,throws=f=>{try{f();return false;}catch{return true;}};
        const quoted=parseBatchTable('\uFEFF名称,当前,对比\r\n"香港,澳门","1,200",1000\r\n"有""引号""\n换行",,0',"auto","header");
        const tsv=parseBatchTable("名称\tA\tB\r\n港澳\t1,200\t\r\n日本\t0\t3","auto","header"),semi=parseBatchTable("名称;A;B\n甲;1,000;2,000","auto","header"),single=parseBatchTable("1,000\n2,000","single","data");
        const mixedCsv=parseBatchTable('名称,当前,对比\n港澳\t备注,1200,1000\n日本,1300,1000',"auto","header"),mixedSemi=parseBatchTable('名称;当前;对比\n港澳,备注;1200;1000\n日本\t备注;1300;1000',"auto","header"),multilineSemi=parseBatchTable('=SUM(1,2);"带""引号""";"一行\n二行";  空格  ;(1,234)\r\n;制表\t符;;一,二;"分;号"\r\n',"auto","data");
        const ragged=batchModel(["A,B\n1,2\n3\n4,5,6","auto","header","add","0","1"]),mixed=batchModel(["A\n20%\n1.2pp","auto","header","summary","0",""]),summary=batchModel(["1,000\n2,000\n—\n001","single","data","summary","0",""]),growth=batchModel(["名称\t当前\t对比\n港澳\t1200\t1000\n日本\t100\t0\n韩国\t\t10\n泰国\t20%\t10","auto","header","growth","1","2"]);
        const op=(a,b,k)=>batchPair(parseBatchValue(a),parseBatchValue(b),k),val=x=>parseBatchValue(x);
        return {mixedDelimiter:mixedCsv.kind==="comma"&&mixedCsv.rows[0].cells[0]==="港澳\t备注"&&mixedSemi.kind==="semicolon"&&multilineSemi.kind==="semicolon"&&multilineSemi.rows.length===2,csv:quoted.kind==="comma"&&quoted.rows[0].cells[0]==="香港,澳门"&&quoted.rows[1].cells[0]==='有"引号"\n换行'&&quoted.rows[1].cells[1]==="",tsv:tsv.kind==="tab"&&tsv.rows[0].cells[2]===""&&tsv.rows[1].cells[1]==="0",semi:semi.kind==="semicolon"&&semi.rows[0].cells[1]==="1,000",single:single.width===1&&single.rows[0].cells[0]==="1,000",ragged:ragged.ok===1&&ragged.errors===2&&ragged.detail[0].at(-1)==="有效"&&ragged.detail[2][3]==="6",mixed:mixed.ok===0&&mixed.summaryRows[0][1].includes("不同"),summary:summary.ok===2&&summary.errors===2&&summary.summaryRows[0][1]===formatNumber(3000),growth:growth.ok===1&&growth.errors===3&&growth.detail[0].at(-2)==="20.00%"&&growth.detail[1].at(-1).includes("为 0"),numeric:near(val("(1,234.50)").value,-1234.5)&&val("1.5亿元").value===150000000&&val("1.5亿元").unit==="CNY"&&near(val("12.3％").value,.123)&&val("-2.5pp").unit==="pp"&&val("001").kind==="text"&&val("1,23").kind==="text"&&val("=1+1").kind==="text"&&val("—").kind==="missing"&&val("USD -12.5").value===-12.5,units:near(op("12.5%","11.8%","subtract").value,.7)&&op("12.5%","11.8%","subtract").unit==="pp"&&near(op("12.5","11.8%","ppdiff").value,.7)&&op("20%","200","multiply").value===40&&op("1.2万","2","divide").value===6000&&op("40","100","ratio").text==="40.00%"&&throws(()=>op("20%","10pp","add"))&&throws(()=>op("USD 10","CNY 10","ratio")),limits:throws(()=>parseBatchTable(Array(31).fill("x").join("\t")+"\n"+Array(31).fill("1").join("\t"),"auto","header"))&&throws(()=>parseBatchTable(Array(501).fill("1").join("\n"),"single","data"))&&throws(()=>parseBatchTable("x".repeat(64001),"single","data"))&&throws(()=>parseBatchTable('A,B\n"未闭合,2',"auto","header"))&&parseBatchTable(Array(500).fill("1").join("\n"),"single","data").rows.length===500,pending:batchModel(["A,B\n1,2","auto","header","add","",""]).pending};
      });
      assert.ok(Object.values(v170).every(Boolean),JSON.stringify(v170));
      if(width===390||width===1280){
        await functionButton.click();await page.locator('[data-menu-extra="batch"]').click();
        assert.equal(await page.locator("#extraTitle").innerText(),"表格批量计算");
        await page.getByRole("button",{name:"填入示例"}).click();
        assert.equal(await page.locator(".schedule-table tbody tr").count(),3);
        await page.locator('#extraFields [data-field="3"]').selectOption("growth");
        await page.locator('#extraFields [data-field="4"]').selectOption("1");
        await page.locator('#extraFields [data-field="5"]').selectOption("2");
        assert.match(await page.locator(".schedule-table tbody").innerText(),/13\.64%/);
        assert.match(await page.locator("#extraResult").innerText(),/3 \/ 0 行/);
        await page.locator("#extraSave").click();
        await page.waitForFunction(()=>document.getElementById("extraStatus").textContent==="已保存");
        const saved=await page.evaluate(async()=>{const x=(await getHistory()).find(x=>x.metadata?.key==="batch");return [classifyHistory(x),x.metadata.values];});
        assert.equal(saved[0],"metric");assert.equal(saved[1][3],"growth");assert.equal(saved[1][4],"1");assert.equal(saved[1][5],"2");
        await page.locator(".sheet-handle").click();
        await page.evaluate(v=>openExtra("batch",v),saved[1]);
        assert.equal(await page.locator('#extraFields [data-field="4"]').inputValue(),"1");assert.equal(await page.locator('#extraFields [data-field="5"]').inputValue(),"2");
        assert.match(await page.locator(".schedule-table tbody").innerText(),/13\.64%/);
        const input=page.locator('#extraFields textarea');
        await input.fill("目的地\t对比间夜\t当前间夜\n港澳\t10\t12");
        assert.equal(await page.locator('#extraFields [data-field="4"]').inputValue(),"");assert.equal(await page.locator('#extraFields [data-field="5"]').inputValue(),"");
        await page.locator(".sheet-handle").click();
        const sample="名称\t当前\t对比\n"+Array.from({length:13},(_,i)=>(i===0?"=SUM(1,2)":"组"+i)+"\t"+(i+10)+"\t10").join("\n");
        await page.evaluate(raw=>openExtra("batch",[raw,"tab","header","growth","1","2"]),sample);
        assert.equal(await page.locator(".schedule-table tbody tr").count(),12);
        await page.locator(".schedule-pager button").last().click();assert.equal(await page.locator(".schedule-table tbody tr").count(),1);
        const copied=await page.evaluate(()=>{const desc=Object.getOwnPropertyDescriptor(navigator,"clipboard");window.__batchClipboardDesc=desc;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__batchCopied=text;}}});return true;});
        assert.ok(copied);await page.getByRole("button",{name:"复制表格"}).click();await page.waitForFunction(()=>document.querySelector(".analysis-status")?.textContent==="已复制全部明细");
        const clipboard=await page.evaluate(()=>{const t=window.__batchCopied;if(window.__batchClipboardDesc)Object.defineProperty(navigator,"clipboard",window.__batchClipboardDesc);else delete navigator.clipboard;delete window.__batchCopied;return t;});
        assert.equal(clipboard.split("\n").length,14);assert.ok(clipboard.includes("'=SUM(1,2)"));assert.ok(clipboard.includes("组12"));
        await page.locator(".sheet-handle").click();
      }
      // V0.17.1: same formula semantics, independent outputs, invalid inputs and reusable snapshots.
      const v171=await page.evaluate(()=>{
        const f={id:"batch-test",name:"QC 多输出",variables:[{name:"A",label:"当前",unit:"",defaultValue:""},{name:"B",label:"对比",unit:"",defaultValue:""},{name:"C",label:"CR",unit:"%",defaultValue:""}],outputs:[{name:"同比",expression:"(A/B-1)*100",unit:"%"},{name:"差额",expression:"A-B",unit:""},{name:"当前CR",expression:"C",unit:"%"}]};
        const raw="目的地\t当前\t对比\tCR\n香港\t1200\t1000\t12.5%\n日本\t100\t0\t9%\n韩国\t\t10\t8%\n泰国\t100\t90\t2pp\n缺行\t100";
        const template=JSON.stringify(f),v=[raw,"auto","header","formula","","",template,'["1","2","3"]'],m=batchModel(v);
        const duplicate=parseBatchTable("当前,当前,对比,CR\n1,2,3,4","comma","header"),pending=batchModel([...v.slice(0,7),'["1","","3"]']),none=batchModel([raw,"auto","header","formula","","","",""]);
        const expected=evaluateLibraryFormula(f,["1200","1000","12.5"]).map(x=>formatNumber(x.value)+x.unit);
        return {mapping:JSON.stringify(batchFormulaAutoMap(f,m.table))==='["1","2","3"]',duplicate:batchFormulaAutoMap(f,duplicate)[0]==="",same:JSON.stringify(m.detail[0].slice(-4,-1))===JSON.stringify(expected),partial:m.ok===1&&m.partial===3&&m.errors===1&&m.validOutputs===8&&m.detail[1].at(-4)==="—"&&m.detail[1].at(-3)==="100"&&m.detail[1].at(-2)==="9%"&&m.detail[2].at(-2)==="8%"&&m.detail[3].at(-2)==="—"&&m.detail[3].at(-1).includes("单位不一致"),ragged:m.detail[4].at(-1).includes("列数不齐"),pending:pending.pending&&none.pending,pct:batchFormulaInput("12.5%",{label:"CR",unit:"%"})==="12.5",pp:batchFormulaInput("2.5pp",{label:"差异",unit:"pp"})==="2.5",units:batchFormulaInput("1.2万",{label:"间夜",unit:"间夜"})==="12000",tsv:analysisTSV(["来源"],[["=HYPERLINK(1)"]]).includes("'=HYPERLINK(1)")};
      });
      assert.ok(Object.values(v171).every(Boolean),JSON.stringify(v171));
      if(width===390||width===1280){
        const f={id:"batch-ui",name:"经营多指标",variables:[{name:"当前",label:"当前",unit:"",defaultValue:""},{name:"对比",label:"对比",unit:"",defaultValue:""},{name:"CR",label:"CR",unit:"%",defaultValue:""}],outputs:[{name:"增长率",expression:"(当前/对比-1)*100",unit:"%"},{name:"差额",expression:"当前-对比",unit:""},{name:"本期CR",expression:"CR",unit:"%"}]};
        await page.evaluate(f=>openFormulaRun(storeFormula(f)),f);
        await page.getByRole("button",{name:"用此公式批量计算"}).click();
        assert.equal(await page.locator('#extraFields [data-field="3"]').inputValue(),"formula");
        assert.equal(await page.locator('.batch-formula-select').first().locator("option:checked").innerText(),f.name);
        const input=page.locator('#extraFields textarea');
        await input.fill("名称\tQ\tC\tCR\n香港\t125\t100\t12.5%\n日本\t10\t0\t8%");
        assert.equal(await page.locator('[data-batch-variable="2"]').inputValue(),"3");assert.equal(await page.locator('[data-batch-variable="0"]').inputValue(),"");
        await page.locator("#extraSave").click();assert.match(await page.locator("#extraStatus").innerText(),/完成公式和列映射/);
        await page.locator('[data-batch-variable="0"]').selectOption("1");await page.locator('[data-batch-variable="1"]').selectOption("2");
        assert.match(await page.locator(".schedule-table tbody").innerText(),/25%/);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/部分有效/);
        assert.match(await page.locator("#extraResult").innerText(),/1 \/ 1 \/ 0 行/);
        await page.locator("#extraSave").click();await page.waitForFunction(()=>extraStatus.textContent==="已保存");
        const saved=await page.evaluate(async()=>{const x=(await getHistory()).find(x=>x.metadata?.key==="batch"&&x.metadata.values[3]==="formula");const backup=await makeBackup();validateBackup(backup);return x;});
        assert.equal(JSON.parse(saved.metadata.values[6]).name,f.name);assert.deepEqual(JSON.parse(saved.metadata.values[7]),["1","2","3"]);
        await page.evaluate(()=>{window.__formulaClip=Object.getOwnPropertyDescriptor(navigator,"clipboard");Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__formulaCopied=text;}}});});
        await page.locator("#extraCopy").click();await page.waitForFunction(()=>extraStatus.textContent==="已复制");
        assert.match(await page.evaluate(()=>window.__formulaCopied),/增长率.*差额.*本期CR/);
        await page.evaluate(()=>{if(window.__formulaClip)Object.defineProperty(navigator,"clipboard",window.__formulaClip);else delete navigator.clipboard;});
        await input.fill("名称\tC\tQ\tCR\n香港\t100\t125\t12.5%");
        assert.equal(await page.locator('[data-batch-variable="0"]').inputValue(),"");assert.equal(await page.locator('[data-batch-variable="1"]').inputValue(),"");
        await page.locator(".sheet-handle").click();
        // A changed/removed template cannot alter an already saved calculation.
        await page.evaluate(({f,saved})=>{storeFormula({...f,name:"已修改",outputs:[{name:"错误公式",expression:"当前+对比",unit:""}]});restoreHistory(saved);},{f,saved});
        assert.match(await page.locator('.batch-formula-select').first().locator("option:checked").innerText(),/历史快照/);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/25%/);
        await page.locator(".sheet-handle").click();
        await page.evaluate(saved=>{removeFormula("batch-ui");restoreHistory(saved);},saved);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/25%/);
        await page.locator(".sheet-handle").click();
      }
      // V0.17.2: snapshot constants, safe template remapping and backward compatible backups.
      const v172=await page.evaluate(()=>{
        const f={id:"reuse-test",name:"费率",variables:[{name:"金额",label:"金额",unit:"",defaultValue:""},{name:"费率",label:"费率",unit:"%",defaultValue:""}],outputs:[{name:"费用",expression:"金额*费率/100",unit:"元"}]};
        const c=constantSnapshot({name:"手续费",value:"0.5",unit:"%"}),v=["名称\t金额\n甲\t1000\n乙\t2000","tab","header","formula","","",JSON.stringify(f),JSON.stringify(["1",c])],m=batchModel(v),t=makeBatchTemplate(v,"费率计算");
        const reordered=parseBatchTable("金额\t名称\n1200\t甲","tab","header"),duplicate=parseBatchTable("金额\t金额\n1\t2","tab","header"),missing=parseBatchTable("名称\t其他\n甲\t1","tab","header");
        const simple=makeBatchTemplate(["100\t25\n200\t50","tab","data","ratio","1","0"],"无表头");
        const bad=constantSnapshot({name:"错误单位",value:"0.5",unit:"pp"}),badResult=batchModel([...v.slice(0,7),JSON.stringify(["1",bad])]);
        const sourceDup=makeBatchTemplate(["A\tA\tB\n1\t2\t3","tab","header","add","0","2"],"重复表头");
        return {constant:m.ok===2&&m.detail[0].at(-2)==="5元"&&m.detail[1].at(-2)==="10元",safe:badResult.errors===2&&badResult.detail[0].at(-1).includes("单位"),noRaw:!JSON.stringify(t).includes("1000")&&!JSON.stringify(t).includes("2000"),mapping:JSON.stringify(remapBatchTemplate(t,reordered))===JSON.stringify(["0",c]),duplicate:remapBatchTemplate(t,duplicate)[0]===""&&remapBatchTemplate(sourceDup,parseBatchTable("A\tB\n1\t2","tab","header"))[0]==="",missing:remapBatchTemplate(t,missing)[0]==="",noHeader:JSON.stringify(remapBatchTemplate(simple,parseBatchTable("10\t20","tab","data")))==='["1","0"]'&&remapBatchTemplate(simple,parseBatchTable("1\t2\t3","tab","data")).every(x=>!x),snapshot:validBatchConstant(c).value==="0.5"};
      });
      assert.ok(Object.values(v172).every(Boolean),JSON.stringify(v172));
      if(width===390||width===1280){
        await functionButton.click();await page.locator('[data-menu-extra="variables"]').click();
        await page.getByRole("button",{name:"＋ 新建"}).click();
        for(const [k,v] of [["name","测试费率"],["value","0.5"],["unit","%"],["category","工作"],["note","费用计算"]])await page.locator('[data-variable-field="'+k+'"]').fill(v);
        await page.getByRole("button",{name:"保存变量"}).click();
        await page.waitForFunction(()=>readSavedVariables().some(x=>x.name==="测试费率"));
        await page.locator(".reuse-card").filter({hasText:"测试费率"}).waitFor({state:"visible"});
        await page.getByRole("button",{name:"收藏测试费率",exact:true}).click();
        await page.waitForFunction(()=>readSavedVariables().find(x=>x.name==="测试费率").favorite===true);
        await page.getByRole("button",{name:"取消收藏测试费率",exact:true}).waitFor({state:"visible"});
        await page.locator('.reuse-filter').selectOption("favorite");assert.equal(await page.locator(".reuse-card").count(),1);
        await page.locator(".sheet-handle").click();
        const f={id:"v172-ui",name:"费用",variables:[{name:"金额",label:"金额",unit:"",defaultValue:"1000"},{name:"费率",label:"费率",unit:"%",defaultValue:""}],outputs:[{name:"费用",expression:"金额*费率/100",unit:"元"}]};
        await page.evaluate(f=>openFormulaRun(storeFormula(f)),f);
        await page.locator(".formula-history-pick").nth(1).click();
        await page.locator('[data-reference-mode="variables"]').click();
        await page.locator(".formula-history-item").filter({hasText:"测试费率"}).click();
        assert.match(await page.locator("#extraResult").innerText(),/5元/);
        await page.getByRole("button",{name:"用此公式批量计算"}).click();
        await page.locator('#extraFields textarea').fill("名称\t金额\n甲\t1000\n乙\t2000");
        const c=await page.evaluate(()=>constantSnapshot(readSavedVariables().find(x=>x.name==="测试费率")));
        await page.locator('[data-batch-variable="1"]').selectOption(c);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/10元/);
        await page.getByRole("button",{name:"保存为模板"}).click();await page.locator("[data-batch-template-name]").fill("费率表格");
        await page.getByRole("button",{name:"保存模板",exact:true}).click();
        await page.waitForFunction(()=>readBatchTemplates().some(x=>x.name==="费率表格"));
        await page.locator(".schedule-table").waitFor({state:"visible"});
        assert.match(await page.locator(".schedule-table tbody").innerText(),/10元/);
        await page.locator(".sheet-handle").click();
        // Editing a variable must not alter a saved fixed-value template.
        await page.evaluate(async()=>{const v=readSavedVariables().find(x=>x.name==="测试费率");await saveVariable({...v,value:"1"});});
        await functionButton.click();await page.locator('[data-menu-extra="batchTemplates"]').click();
        await page.locator(".reuse-card").filter({hasText:"费率表格"}).getByRole("button",{name:"使用模板"}).click();
        await page.locator('#extraFields textarea').fill("金额\t名称\n3000\t甲");
        assert.equal(await page.locator('[data-batch-variable="0"]').inputValue(),"0");
        assert.equal(await page.locator('[data-batch-variable="1"]').inputValue(),c);
        assert.match(await page.locator(".schedule-table tbody").innerText(),/15元/);
        await page.locator("#extraSave").click();await page.waitForFunction(()=>extraStatus.textContent==="已保存");
        const check=await page.evaluate(async()=>{const b=await makeBackup(),valid=validateBackup(b),old=JSON.parse(JSON.stringify(b));delete old.settings[SAVED_VARIABLES_KEY];delete old.settings[BATCH_TEMPLATES_KEY];const legacy=validateBackup(old);return {new:JSON.parse(valid.settings[SAVED_VARIABLES_KEY]).length===1&&JSON.parse(valid.settings[BATCH_TEMPLATES_KEY]).length===1,old:legacy.settings[SAVED_VARIABLES_KEY]===null&&legacy.settings[BATCH_TEMPLATES_KEY]===null};});
        assert.ok(check.new&&check.old,JSON.stringify(check));
        await page.locator(".sheet-handle").click();
      }
      // V0.17.3: sort using unrounded values, retain row identity, never combine units.
      const v173=await page.evaluate(()=>{
        const near=(a,b)=>Math.abs(a-b)<1e-9;
        const f={id:"v173-test",name:"多输出",variables:[{name:"A",label:"A",unit:"",defaultValue:""},{name:"B",label:"B",unit:"",defaultValue:""}],outputs:[{name:"比例",expression:"A/B",unit:"%"},{name:"差额",expression:"A-B",unit:"元"}]};
        const m=batchModel(["名称\tA\tB\n甲\t1\t3\n乙\t1\t0\n丙\t2\t3\n丁\t1.00001\t3\n缺行\t9","tab","header","formula","","",JSON.stringify(f),'["1","2"]']),rows=batchViewData(m),col=m.table.width+1,ascending=batchFilteredRows(rows,{column:col,direction:"asc"}),descending=batchFilteredRows(rows,{column:col,direction:"desc"}),issues=batchFilteredRows(rows,{state:"issue"}),stats=batchColumnStats(rows,col),second=batchColumnStats(rows,col+1);
        const raw=batchModel(["标签\tA\tB\n币种\tUSD 10\tUSD 5\n人民币\t10元\t5元\n币种\tUSD 2\tUSD 1\n数字\t100\t0\n空值\t\t2","tab","header","add","1","2"]),rawRows=batchViewData(raw),mixed=batchColumnStats(rawRows,4),mixSort=batchFilteredRows(rawRows,{column:4,direction:"desc"}),none=batchFilteredRows(rawRows,{query:"不存在"}),csv=batchCSV(["标签"],[["=1+1"],["＝1+1"],["-2"],['引"号'],["换\n行"]]);
        return {original:m.detail.map(r=>r[0]).join(",")==="2,3,4,5,6",precision:ascending.map(r=>r.cells[0]).join(",")==="2,5,4,3,6"&&descending.map(r=>r.cells[0]).join(",")==="4,5,2,3,6",status:issues.map(r=>r.cells[0]).join(",")==="3,6"&&batchFilteredRows(rows,{state:"partial"}).length===1&&batchFilteredRows(rows,{state:"error"}).length===1,query:batchFilteredRows(rows,{query:"甲",state:"valid"}).length===1&&!none.length,stats:stats.groups[0].count===3&&stats.skipped===2&&near(stats.groups[0].sum,1/3+2/3+1.00001/3)&&near(stats.groups[0].min,1/3)&&near(stats.groups[0].max,2/3),partial:second.groups[0].count===4&&second.skipped===1&&near(second.groups[0].sum,-3.99999),units:mixed.groups.length===3&&mixed.skipped===1&&mixed.groups.find(g=>g.type.unit==="USD").sum===18&&mixed.groups.find(g=>g.type.unit==="number").sum===100,mixedSort:mixSort.filter(r=>r.types[4].unit==="USD").map(r=>r.cells[0]).join(",")==="2,4"&&mixSort.at(-1).state==="error",csv:csv.startsWith("\uFEFF")&&csv.includes('"\'=1+1"')&&csv.includes('"\'＝1+1"')&&csv.includes('"-2"')&&csv.includes('"引""号"')&&csv.includes('"换\n行"'),preview:batchViewData(batchModel(["A\tB\n1\t2\n3\n1e99\t4","tab","header","inspect"])).map(x=>x.state).join(",")==="preview,error,error"};
      });
      assert.ok(Object.values(v173).every(Boolean),JSON.stringify(v173));
      if(width===390||width===1280){
        const raw="名称\t当前\t对比\n"+Array.from({length:28},(_,i)=>"组"+i+"\t"+(i+1)+"\t"+(i%7===0?0:1)).join("\n");
        await page.evaluate(raw=>openExtra("batch",[raw,"tab","header","divide","1","2"]),raw);
        const batch=page.locator(".batch-detail"),body=batch.locator(".schedule-table tbody"),first=()=>body.locator("tr").first().locator(".batch-row-number").textContent();
        assert.equal(await body.locator("tr").count(),12);
        await batch.getByLabel("排序列").selectOption("4");await batch.getByLabel("排序方向").selectOption("desc");
        assert.equal(await first(),"29");assert.match(await batch.locator(".batch-stats-body").innerText(),/有效数值 24 · 排除 4/);
        await batch.getByRole("button",{name:"异常 4 行",exact:true}).click();assert.equal(await body.locator("tr").count(),4);
        assert.match(await batch.locator(".batch-view-count").innerText(),/4 \/ 28 行/);assert.match(await batch.locator(".batch-stats-body").innerText(),/没有可统计/);
        await body.getByRole("button",{name:"查看第 2 行",exact:true}).click();assert.match(await batch.locator(".batch-row-detail").innerText(),/原始第 2 行/);assert.match(await batch.locator(".batch-row-detail").innerText(),/B 列为 0/);
        await batch.getByRole("button",{name:"重置",exact:true}).click();await batch.getByLabel("每页行数").selectOption("30");
        assert.equal(await body.locator("tr").count(),28);
        await batch.getByLabel("搜索明细").fill("组2");assert.equal(await body.locator("tr").count(),9);assert.match(await batch.locator(".batch-view-count").innerText(),/9 \/ 28 行/);
        await page.evaluate(()=>{window.__v173clip=Object.getOwnPropertyDescriptor(navigator,"clipboard");Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__v173copied=text;}}});window.__v173download=downloadLocalFile;downloadLocalFile=(name,contents,type)=>{window.__v173csv={name,contents,type};};});
        await batch.getByRole("button",{name:"复制表格",exact:true}).click();
        await page.waitForFunction(()=>window.__v173copied);const text=await page.evaluate(()=>window.__v173copied);assert.equal(text.split("\n").length,10);
        await batch.getByRole("button",{name:"导出 CSV",exact:true}).click();const csv=await page.evaluate(()=>window.__v173csv);assert.equal(csv.contents.split("\r\n").length,10);assert.match(csv.contents,/组27/);assert.ok(!csv.contents.includes('"组1"'));
        await page.locator("#extraCopy").click();await page.waitForFunction(()=>extraStatus.textContent==="已复制筛选结果");assert.equal(await page.evaluate(()=>window.__v173copied),text);
        await page.locator("#extraSave").click();await page.waitForFunction(()=>extraStatus.textContent==="已保存");assert.equal(await page.evaluate(async()=>{const h=(await getHistory()).find(x=>x.metadata?.key==="batch"&&x.metadata.values[3]==="divide");return h.metadata.values[0].split("\n").length;}),29);
        assert.match(await batch.locator(".batch-view-count").innerText(),/9 \/ 28 行/);
        await batch.getByLabel("搜索明细").fill("no match");assert.match(await body.innerText(),/无匹配行/);assert.ok(await batch.getByRole("button",{name:"复制表格",exact:true}).isDisabled());assert.ok(await batch.getByRole("button",{name:"导出 CSV",exact:true}).isDisabled());
        await page.locator("#extraCopy").click();assert.match(await page.locator("#extraStatus").innerText(),/没有匹配行/);
        await page.evaluate(()=>{if(window.__v173clip)Object.defineProperty(navigator,"clipboard",window.__v173clip);else delete navigator.clipboard;downloadLocalFile=window.__v173download;});
        await batch.getByRole("button",{name:"重置",exact:true}).click();
        assert.ok(await page.evaluate(()=>{const a=document.querySelector(".batch-detail").getBoundingClientRect(),b=document.querySelector(".batch-controls").getBoundingClientRect(),c=document.querySelector(".batch-stats").getBoundingClientRect();return a.right<=innerWidth+1&&b.left>=a.left&&b.right<=a.right+1&&c.right<=a.right+1;}));
        await page.locator(".sheet-handle").click();
      }
      // V0.18.0: backup file limits, recovery snapshots, rollback and lazy desktop history.
      if(width===390||width===1280){
        const initial=await page.evaluate(()=>makeBackup());
        const base=await page.evaluate(async()=>{
          await addHistory({type:"basic",expression:"180+1",result:"181",rawResult:181,createdAt:Date.now(),favorite:true,note:"恢复点测试"});
          const data=await makeBackup(),file=compactBackupFile(data),target=JSON.parse(file.json);let bad=false,oversize=false;
          try{compactBackupFile({...data,schemaVersion:99});}catch{bad=true;}
          const huge={...data,history:Array.from({length:450},(_,i)=>({id:i+1,type:"basic",expression:"1".repeat(20000),result:"1",createdAt:1}))};try{compactBackupFile(huge);}catch(e){oversize=e.message.includes("8 MB");}
          return {data,valid:validateBackup(target).history.length===data.history.length&&file.size===new Blob([file.json]).size&&!file.json.includes("\n  \""),bad,oversize};
        });
        assert.ok(base.valid&&base.bad&&base.oversize,JSON.stringify({valid:base.valid,bad:base.bad,oversize:base.oversize}));
        const target=JSON.parse(JSON.stringify(base.data));target.history=[];target.settings["calclab-decimals"]="2";
        // The current file is a legacy backup without the two optional reusable namespaces.
        delete target.settings["calclab-saved-variables"];delete target.settings["calclab-batch-templates"];
        await functionButton.click();await page.locator("#openSettingsBtn").click();await page.locator("#openDataManager").click();
        await page.locator("#dataSummary .data-stat").first().waitFor({state:"visible"});
        assert.match(await page.locator("#backupSizeInfo").innerText(),/完整备份约/);
        await page.locator("#backupFile").setInputFiles({name:"restore-v180.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(target))});
        await page.locator("#backupPreview").waitFor({state:"visible"});assert.match(await page.locator("#backupPreview").innerText(),/恢复预览/);
        assert.match(await page.locator("#backupPreview").innerText(),/旧版备份缺少/);assert.ok(await page.locator("#backupPreview .backup-decrease").count()>0);
        page.once("dialog",d=>d.accept());await page.locator("#restoreBackup").click();await page.waitForFunction(()=>backupStatus.textContent.includes("恢复成功"));
        await page.waitForFunction(()=>!dataManagerBusy);
        const point=await page.evaluate(async()=>{const p=await readRecoveryPoint();return {id:p.id,state:p.state,size:p.backup.history.length,live:(await getHistory()).length,old:p.backup.history.some(x=>x.note==="恢复点测试")};});
        assert.ok(point.state==="ready"&&point.size===base.data.history.length&&point.live===0&&point.old,JSON.stringify(point));
        await page.evaluate(()=>{window.__v180dl=downloadLocalFile;downloadLocalFile=(name,contents,type)=>{window.__v180file={name,contents,type};};});
        await page.getByRole("button",{name:"导出恢复点",exact:true}).click();const exported=await page.evaluate(()=>window.__v180file);assert.ok(exported.name.startsWith("CalcLab-recovery")&&JSON.parse(exported.contents).history.length===point.size);
        page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"恢复本地恢复点",exact:true}).click();
        await page.waitForFunction(()=>backupStatus.textContent==="已恢复本地恢复点"&&!dataManagerBusy);
        const recovered=await page.evaluate(async()=>({id:(await readRecoveryPoint()).id,state:(await readRecoveryPoint()).state,history:await getHistory(),settings:backupSettings()}));
        assert.equal(recovered.id,point.id);assert.equal(recovered.state,"ready");assert.deepEqual(recovered.history,base.data.history);assert.deepEqual(recovered.settings,base.data.settings);
        // Interruption marker blocks further destructive changes until the user resolves it.
        await page.evaluate(async()=>{const p=await readRecoveryPoint();await setRecoveryState(p.id,"pending");await refreshDataSummary();});
        assert.match(await page.locator("#recoveryPanel").innerText(),/操作可能中断/);
        const blocked=await page.evaluate(async()=>{let executed=false,stopped=false;try{await protectedDataChange("清空历史",async()=>{executed=true;});}catch(e){stopped=e.message.includes("上次操作未结束");}return !executed&&stopped;});assert.ok(blocked);
        page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"恢复本地恢复点",exact:true}).click();await page.waitForFunction(()=>backupStatus.textContent==="已恢复本地恢复点"&&!dataManagerBusy);
        // Simulate a history-transaction write error; previous local settings are rolled back.
        const rollback=await page.evaluate(async()=>{const before=await makeBackup(),target={...before,settings:{...before.settings,"calclab-decimals":"1"},history:[]},original=historyTransaction;let rejected=false;
          historyTransaction=async()=>{throw Error("模拟写入失败");};try{await restoreBackupData(target);}catch(e){rejected=e.message==="模拟写入失败";}finally{historyTransaction=original;}
          const p=await readRecoveryPoint();return rejected&&p.state==="ready"&&JSON.stringify(before.settings)===JSON.stringify(backupSettings())&&JSON.stringify(before.history)===JSON.stringify(await getHistory());
        });assert.ok(rollback);
        const checkpointFailure=await page.evaluate(async()=>{const original=createRecoveryPoint;let executed=false,rejected=false;createRecoveryPoint=async()=>{throw Error("模拟恢复点空间不足");};try{await protectedDataChange("清空历史",async()=>{executed=true;});}catch(e){rejected=e.message==="模拟恢复点空间不足";}finally{createRecoveryPoint=original;}return rejected&&!executed;});assert.ok(checkpointFailure);
        await page.evaluate(()=>{downloadLocalFile=window.__v180dl;});
        await page.locator("#closeDataManager").click();
        await page.locator("#openHistoryBtn").click();await page.locator("#clearHistoryBtn").click();await page.locator("#confirmClearBtn").click();
        await page.waitForFunction(()=>!confirmDialog.open&&historyManageStatus.textContent.includes("已保留本地恢复点"));
        assert.ok(await page.evaluate(async()=>!(await getHistory()).length&&(await readRecoveryPoint()).backup.history.some(x=>x.note==="恢复点测试")));
        await page.locator("#closeHistoryBtn").click();
        if(width===1280){
          await page.evaluate(async()=>{desktopHistoryLimit=DESKTOP_HISTORY_PAGE;await historyTransaction(store=>{for(let i=0;i<1000;i++)store.add({type:"basic",expression:String(i),result:String(i),rawResult:i,createdAt:Date.now()+i,favorite:i===0});});await addHistory({type:"basic",expression:"1000",result:"1000",rawResult:1000,createdAt:Date.now()+1000});});
          assert.equal(await page.locator("#desktopHistoryList .history-row").count(),48);
          assert.ok(await page.evaluate(async()=>{const items=await getHistory();return items.length===1000&&items.some(x=>x.expression==="0"&&x.favorite)&&!items.some(x=>x.expression==="1");}));
          await page.getByRole("button",{name:"加载更早记录",exact:true}).click();await page.waitForFunction(()=>desktopHistoryEl.querySelectorAll(".history-row").length===96);
        }
        await page.evaluate(b=>restoreBackupData(b),initial);
        await page.evaluate(async()=>{const p=await readRecoveryPoint();await deleteRecoveryPoint(p.id);});
      }
      assert.deepEqual(errors,[]);
      console.log(name,width,height,"passed");
      await context.close();
    }
  } finally { await browser.close(); }
}
(async()=>{ if(process.env.CALCLAB_ENGINE!=="webkit")await test(chromium,"chromium"); if(process.env.CALCLAB_ENGINE!=="chromium")await test(webkit,"webkit"); })().catch(e=>{console.error(e);process.exit(1);});

