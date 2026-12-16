
/* Single explicit overlay stack: no Safari native dialog top layer / focus restoration. */
const overlayStack=[];
const overlayShade=document.getElementById("overlayShade");
const overlayPanels=[...document.querySelectorAll("[data-overlay]")];
let previousMainFocus=null;
const overlayMotion=new Map();
const motionAllowed=()=>!matchMedia("(prefers-reduced-motion: reduce)").matches;
/* Shared interruptible damped-spring motion, sampled once per animation.
   Transform components preserve centered-dialog positioning. */
function springProgress(t,overshoot=true){
    if(t<=0)return 0;if(t>=1)return 1;
    if(!overshoot)return (1-Math.exp(-7*t)*(1+7*t))/(1-Math.exp(-7)*8);
    const response=x=>1-Math.exp(-8*x)*(Math.cos(6*x)+(8/6)*Math.sin(6*x));
    return response(t)/response(1);
}
function springFrames(from,to,overshoot=true){
    return Array.from({length:61},(_,i)=>{
        const t=i/60,p=springProgress(t,overshoot),v=k=>from[k]+(to[k]-from[k])*p;
        const frame={offset:t};
        if("y" in from)frame.translate="0 "+v("y").toFixed(3)+"px";
        if("scale" in from)frame.scale=String(Math.max(.01,v("scale")));
        if("opacity" in from)frame.opacity=Math.max(0,Math.min(1,v("opacity")));
        if("height" in from)frame.height=Math.max(0,v("height"))+"px";
        if("pad" in from)frame.paddingTop=Math.max(0,v("pad"))+"px";
        return frame;
    });
}
function springAnimate(el,from,to,{duration=480,overshoot=true}={}){
    if(!motionAllowed()||!el.animate)return null;
    return el.animate(springFrames(from,to,overshoot),{duration,easing:"linear"});
}
const motionRest={y:0,scale:1,opacity:1};
function readMotion(el){
    const c=getComputedStyle(el),p=c.translate.split(" "),n=Number.parseFloat(c.scale);
    return {y:p.length>1?parseFloat(p[1])||0:0,scale:Number.isFinite(n)?n:1,opacity:Number(c.opacity)||0};
}
function stopOverlayMotion(panel){
    const anim=overlayMotion.get(panel);if(anim){overlayMotion.delete(panel);anim.cancel();}
    panel.classList.remove("leaving");
}
function runOverlayMotion(panel,from,to,closing=false){
    const anim=springAnimate(panel,from,to,{duration:closing?340:480,overshoot:!closing});
    if(!anim){if(closing)panel.hidden=true;panel.classList.remove("leaving");return;}
    overlayMotion.set(panel,anim);
    anim.onfinish=()=>{if(overlayMotion.get(panel)!==anim)return;overlayMotion.delete(panel);if(closing){panel.hidden=true;panel.classList.remove("leaving");}};
}
function overlaySync(){
    const top=overlayStack.at(-1);
    overlayShade.hidden=!top;
    overlayShade.classList.toggle("glass-mode",!!top?.classList.contains("function-menu"));
    document.querySelector(".app-shell").inert=!!top;
    for(const panel of overlayPanels){
        const isSheet=panel.classList.contains("tool-sheet"),isMenu=panel.classList.contains("function-menu");
        if(panel===top){
            const hidden=panel.hidden,interrupted=overlayMotion.has(panel)&&panel.classList.contains("leaving");
            const from=interrupted?readMotion(panel):isSheet?{y:Math.min(120,innerHeight*.16),scale:1,opacity:.72}:isMenu?{y:12,scale:.92,opacity:0}:{y:12,scale:.95,opacity:0};
            if(hidden||interrupted)stopOverlayMotion(panel);
            panel.hidden=false;panel.inert=false;panel.toggleAttribute("open",true);panel.setAttribute("aria-hidden","false");
            if(hidden||interrupted)runOverlayMotion(panel,from,motionRest);
        }else{
            panel.inert=true;panel.toggleAttribute("open",false);panel.setAttribute("aria-hidden","true");
            if(!top&&!panel.hidden&&!panel.classList.contains("leaving")){
                const from=readMotion(panel);stopOverlayMotion(panel);panel.classList.add("leaving");
                runOverlayMotion(panel,from,isSheet?{y:panel.offsetHeight,scale:1,opacity:.65}:isMenu?{y:9,scale:.90,opacity:0}:{y:8,scale:.94,opacity:0},true);
            }else if(top&&!panel.hidden){stopOverlayMotion(panel);panel.hidden=true;}
        }
    }
}
for(const panel of overlayPanels){
    Object.defineProperty(panel,"open",{get:()=>overlayStack.includes(panel)});
    panel.showModal=()=>{
        if(overlayStack.at(-1)===panel)return;
        if(!overlayStack.length)previousMainFocus=document.activeElement;
        if(overlayStack.includes(panel))overlayStack.splice(overlayStack.indexOf(panel),1);
        overlayStack.push(panel);overlaySync();panel.focus({preventScroll:true});
    };
    panel.close=()=>{
        const i=overlayStack.indexOf(panel);if(i<0)return;
        overlayStack.splice(i,1);overlaySync();panel.dispatchEvent(new Event("close"));
        const top=overlayStack.at(-1);
        if(top)top.focus({preventScroll:true});
        else if(previousMainFocus?.isConnected){previousMainFocus.focus({preventScroll:true});previousMainFocus=null;}
    };
}
function dismissTop(){const top=overlayStack.at(-1);if(top?.id==="extraDialog"&&document.getElementById("extraMore").getAttribute("aria-expanded")==="true"){setSheetMore(false);return;}if(top)top.close();}
overlayShade.addEventListener("click",e=>{e.stopPropagation();dismissTop();});
overlayShade.addEventListener("pointerdown",e=>e.stopPropagation());
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&overlayStack.length){e.preventDefault();e.stopImmediatePropagation();if(overlayStack.at(-1).id==="extraDialog"&&document.getElementById("extraMore").getAttribute("aria-expanded")==="true")setSheetMore(false);else if(overlayStack.at(-1).id==="extraDialog"&&!document.getElementById("toolKeyboard").hidden)closeToolKeyboard();else dismissTop();}},true);
overlaySync();

const DB_NAME = "calclab";
const DB_VERSION = 1;
const HISTORY_STORE = "history";
const MAX_HISTORY = 1000;

let dbPromise;
const settings = {getItem(k){try{return localStorage.getItem(k);}catch{return null;}},setItem(k,v){try{localStorage.setItem(k,v);}catch{}}};
let angleMode = settings.getItem("calclab-angle-mode") || "deg";
let secondMode = false;
let memoryValue = Number(settings.getItem("calclab-memory") || "0");
let lastAnswer = settings.getItem("calclab-last-answer") || "";
let expressionTokens = [];
let committed = false;
let saving = false;
let selectedTokenIndex = -1;
let closingEdit = false;
let replaceSelectedOnNumber = true;

const calculatorPage = document.getElementById("calculatorPage");
const expressionEl = document.getElementById("expression");
const resultEl = document.getElementById("liveResult");
const errorEl = document.getElementById("errorText");
const recentHistoryEl = document.getElementById("recentHistory");
const desktopHistoryEl = document.getElementById("desktopHistoryList");
const sciencePanel = document.getElementById("sciencePanel");
const recentView = document.getElementById("recentView");
const angleBtn = document.getElementById("angleBtn");
const secondBtn = document.getElementById("secondBtn");
const historyDialog = document.getElementById("historyDialog");
const confirmDialog = document.getElementById("confirmDialog");
const fullHistoryEl = document.getElementById("fullHistoryContent");

function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = e => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(HISTORY_STORE)) {
                const store = db.createObjectStore(HISTORY_STORE, {keyPath: "id", autoIncrement: true});
                store.createIndex("createdAt", "createdAt");
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return dbPromise;
}

async function addHistory(entry) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE, "readwrite");
        tx.objectStore(HISTORY_STORE).add(entry);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
    await trimHistory();
    await refreshHistory();
}

async function getHistory(limit = MAX_HISTORY) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE, "readonly");
        const req = tx.objectStore(HISTORY_STORE).openCursor(null, "prev");
        const items = [];
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor || items.length >= limit) return resolve(items);
            items.push(cursor.value);
            cursor.continue();
        };
        req.onerror = () => reject(req.error);
    });
}

async function deleteHistory(id) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE, "readwrite");
        tx.objectStore(HISTORY_STORE).delete(id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
    await refreshHistory();
}

async function clearHistory() {
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE, "readwrite");
        tx.objectStore(HISTORY_STORE).clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
    await refreshHistory();
}

async function trimHistory() {
    const all = await getHistory(MAX_HISTORY + 100);
    if (all.length <= MAX_HISTORY) return;
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(HISTORY_STORE, "readwrite");
        const store = tx.objectStore(HISTORY_STORE);
        all.slice(MAX_HISTORY).forEach(item => store.delete(item.id));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

function normalizeInput(text) {
    return String(text).replaceAll("−", "-").replaceAll("×", "*").replaceAll("÷", "/").replaceAll(",", "");
}

function tokenizeEval(text) {
    const src = normalizeInput(text).replace(/\s+/g, "");
    const tokens = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/[0-9.]/.test(c)) {
            let j = i + 1;
            while (j < src.length && /[0-9.]/.test(src[j])) j++;
            if (src[j] && /[eE]/.test(src[j])) {
                let k = j + 1;
                if (src[k] === "+" || src[k] === "-") k++;
                let digits = 0;
                while (k < src.length && /\d/.test(src[k])) { k++; digits++; }
                if (digits) j = k;
            }
            const raw = src.slice(i, j);
            if ((raw.match(/\./g) || []).length > 1 || Number.isNaN(Number(raw))) throw new Error("数字格式不正确");
            tokens.push({type: "number", value: Number(raw)});
            i = j;
            continue;
        }
        if (c === "π") { tokens.push({type: "number", value: Math.PI}); i++; continue; }
        if (c === "e") { tokens.push({type: "number", value: Math.E}); i++; continue; }
        if ("+-*/^#$()".includes(c)) { tokens.push({type: "op", value: c}); i++; continue; }
        if (c === "%") { tokens.push({type: "percent", value: "%"}); i++; continue; }
        throw new Error(`无法识别：${c}`);
    }
    return tokens;
}

function precedence(op) { if (op === "+" || op === "-") return 1; if (op === "*" || op === "/") return 2; if (op === "^" || op === "#" || op === "$") return 3; return 4; }
function rightAssoc(op) { return op === "^" || op === "#" || op === "$"; }

function toRpn(tokens) {
    const out = [], ops = [];
    let prev = null;
    for (const token of tokens) {
        if (token.type === "number" || token.type === "percent") { out.push(token); prev = token; continue; }
        if (token.value === "(") { ops.push(token); prev = token; continue; }
        if (token.value === ")") {
            while (ops.length && ops.at(-1).value !== "(") out.push(ops.pop());
            if (!ops.length) throw new Error("括号不匹配");
            ops.pop(); prev = token; continue;
        }
        const unary = (token.value === "+" || token.value === "-") && (!prev || (prev.type === "op" && prev.value !== ")") || prev.type === "percent");
        const actual = unary ? {type: "op", value: token.value === "-" ? "u-" : "u+"} : token;
        while (ops.length && ops.at(-1).value !== "(") {
            const top = ops.at(-1).value;
            const pTop = precedence(top.replace("u", ""));
            const pCur = precedence(actual.value.replace("u", ""));
            const shouldPop = rightAssoc(actual.value.replace("u", "")) ? pTop > pCur : pTop >= pCur;
            if (!shouldPop) break;
            out.push(ops.pop());
        }
        ops.push(actual); prev = token;
    }
    while (ops.length) {
        const op = ops.pop();
        if (op.value === "(") throw new Error("括号不匹配");
        out.push(op);
    }
    return out;
}

function evaluateRpn(rpn) {
    const stack = [];
    for (const token of rpn) {
        if (token.type === "number") { stack.push({value: token.value, isPercent: false}); continue; }
        if (token.type === "percent") {
            if (!stack.length) throw new Error("百分号前需要数字");
            const x = stack.pop(); stack.push({value: x.value / 100, isPercent: true}); continue;
        }
        if (token.value === "u-" || token.value === "u+") {
            if (!stack.length) throw new Error("表达式不完整");
            const x = stack.pop(); stack.push({value: token.value === "u-" ? -x.value : x.value, isPercent: x.isPercent}); continue;
        }
        if (stack.length < 2) throw new Error("表达式不完整");
        const b = stack.pop(), a = stack.pop();
        let value;
        if ((token.value === "+" || token.value === "-") && b.isPercent) {
            const delta = a.value * b.value; value = token.value === "+" ? a.value + delta : a.value - delta;
        } else if (token.value === "+") value = a.value + b.value;
        else if (token.value === "-") value = a.value - b.value;
        else if (token.value === "*") value = a.value * b.value;
        else if (token.value === "/") { if (b.value === 0) throw new Error("无法除以 0"); value = a.value / b.value; }
        else if (token.value === "^") value = a.value ** b.value;
        else if (token.value === "#") value = b.value ** (1 / a.value);
        else if (token.value === "$") { if (a.value <= 0 || a.value === 1 || b.value <= 0) throw new Error("对数参数无效"); value = Math.log(b.value) / Math.log(a.value); }
        else throw new Error("未知运算符");
        if (!Number.isFinite(value)) throw new Error("结果超出范围");
        stack.push({value, isPercent: false});
    }
    if (stack.length !== 1) throw new Error("表达式不完整");
    return stack[0].value;
}

function evaluateExpression(text) {
    const src = normalizeInput(text).replace(/\s+/g, "");
    if (!src) return null;
    let i=0; const node=(value,isPercent=false)=>({value,isPercent});
    const peek=()=>src[i], eat=c=>peek()===c?(i++,true):false;
    function primary(){
        let v;
        if(eat("(")){v=add();if(!eat(")"))throw Error("括号不匹配");}
        else if(eat("π"))v=node(Math.PI);
        else if(eat("e"))v=node(Math.E);
        else {const m=src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);if(!m)throw Error("表达式不完整");i+=m[0].length;v=node(Number(m[0]));}
        while(eat("%"))v=node(v.value/100,true);return v;
    }
    function power(){let a=primary();const op=peek();if(op&&"^#$".includes(op)){i++;let b=unary();if(op==="^")a=node(a.value**b.value);else if(op==="#"){if(a.value===0)throw Error("根指数不能为 0");a=node(b.value<0&&Number.isInteger(a.value)&&Math.abs(a.value%2)===1?-((-b.value)**(1/a.value)):b.value**(1/a.value));}else{if(a.value<=0||a.value===1||b.value<=0)throw Error("对数参数无效");a=node(Math.log(b.value)/Math.log(a.value));}}return a;}
    function unary(){if(eat("-")){const x=unary();return node(-x.value,x.isPercent);}if(eat("+"))return unary();return power();}
    function mul(){let a=unary();while(peek()==="*"||peek()==="/"||peek()==="("||peek()==="π"||peek()==="e"){const op=peek();if(op==="*"||op==="/")i++;const b=unary();if(op==="/"&&b.value===0)throw Error("无法除以 0");a=node(op==="/"?a.value/b.value:a.value*b.value);}return a;}
    function add(){let a=mul();while(peek()==="+"||peek()==="-"){const op=src[i++],b=mul(),d=b.isPercent?a.value*b.value:b.value;a=node(op==="+"?a.value+d:a.value-d);}return a;}
    const out=add();if(i!==src.length)throw Error("表达式不完整");if(!Number.isFinite(out.value))throw Error("结果超出范围");return out.value;
}
function roundSafe(value){return value===0?0:Number(value.toPrecision(15));}
function formatNumber(value){const v=roundSafe(value);return Math.abs(v)>=1e15||(v!==0&&Math.abs(v)<1e-10)?v.toExponential(10).replace(/\.?0+e/,"e"):new Intl.NumberFormat("zh-CN",{maximumFractionDigits:12,useGrouping:true}).format(v);}
function makeToken(type, display, evalValue = display, extra = {}) { return {type, display, eval: evalValue, atomic: false, ...extra}; }
function cloneTokens(tokens) { return tokens.map(t => ({...t})); }

function parseDisplay(text) {
    const parts = String(text || "").match(/\d[\d,]*(?:\.\d+)?(?:[eE][+\-]?\d+)?|π|e|%|[+\-−×÷*/^()]/g) || [];
    return parts.map(part => {
        if (/^\d/.test(part)) return makeToken("number", part, part.replaceAll(",", ""));
        if (part === "π" || part === "e") return makeToken("number", part, part, {atomic: true});
        if (part === "%") return makeToken("percent", "%", "%", {atomic: true});
        if (part === "(" || part === ")") return makeToken("paren", part, part, {atomic: true});
        const ev = part === "×" ? "*" : part === "÷" ? "/" : part === "−" ? "-" : part;
        return makeToken("operator", part === "-" ? "−" : part, ev, {atomic: true});
    });
}

function displayExpression() { return expressionTokens.map(t => t.display).join(" "); }
function evalExpression() {
    return expressionTokens.map(t=>t.scientific?"("+t.eval+")":t.eval).join("");
}
function selectedToken() { return selectedTokenIndex >= 0 ? expressionTokens[selectedTokenIndex] : null; }

function renderExpression() {
    expressionEl.replaceChildren();
    expressionTokens.forEach((token, index) => {
        const span = document.createElement("span");
        span.className = "expr-token" + (index === selectedTokenIndex ? " selected" : "");
        span.dataset.index = index;
        span.textContent = token.type==="number" && !token.scientific && /^-?\d+(?:\.\d*)?$/.test(token.display.replaceAll(",","")) ? token.display.replaceAll(",","").replace(/^-?\d+/,m=>m.replace(/\B(?=(\d{3})+(?!\d))/g,",")) : token.display;
        expressionEl.append(span);
    });
    requestAnimationFrame(()=>{const wrap=expressionEl.parentElement,s=expressionEl.querySelector(".selected");if(!s)return;const a=wrap.getBoundingClientRect(),b=s.getBoundingClientRect();if(b.right>a.right)wrap.scrollLeft+=b.right-a.right;else if(b.left<a.left)wrap.scrollLeft-=a.left-b.left;});
}

function selectToken(index) {
    committed=false;
    if (!expressionTokens.length) { selectedTokenIndex = -1; renderExpression(); return; }
    selectedTokenIndex = Math.max(0, Math.min(index, expressionTokens.length - 1));
    replaceSelectedOnNumber = true;
    closingEdit=selectedToken()?.type==="paren"&&selectedToken()?.display===")";
    renderExpression();
}

function setTokens(tokens) {
    committed=false;
    expressionTokens = cloneTokens(tokens);closingEdit=false;
    selectedTokenIndex = expressionTokens.length ? expressionTokens.length - 1 : -1;
    replaceSelectedOnNumber = true;
    renderExpression(); updateLiveResult();
}

function setExpression(text) { setTokens(parseDisplay(text)); }

function fitResult(){resultEl.style.fontSize="";const base=parseFloat(getComputedStyle(resultEl).fontSize);if(resultEl.scrollWidth>resultEl.clientWidth&&resultEl.clientWidth>0)resultEl.style.fontSize=Math.max(14,base*resultEl.clientWidth/resultEl.scrollWidth*.96)+"px";}
new ResizeObserver(()=>fitResult()).observe(resultEl);
function updateLiveResult() {
    errorEl.textContent = "";
    const expr = evalExpression();
    if (!expr) { resultEl.textContent = "0";fitResult();return; }
    try { const v = evaluateExpression(expr); if (v !== null) {resultEl.textContent = formatNumber(v);fitResult();} }
    catch (e) { resultEl.textContent="—";fitResult();if (["无法除以 0","括号不匹配","结果超出范围"].includes(e.message)) errorEl.textContent=e.message; }
}

function isOperand(t){return !!t&&(t.type==="number"||t.type==="percent"||t.type==="paren"&&t.display===")");}
function insertNumber(char) {
    if(committed){expressionTokens=[];selectedTokenIndex=-1;committed=false;closingEdit=false;}
    const d=char==="."?"0.":char;
    let token=selectedToken();
    if(token?.type==="paren"&&token.display===")"){
        const prev=expressionTokens[selectedTokenIndex-1];
        if(closingEdit||!isOperand(prev)){
            if(prev?.type==="number"&&!prev.atomic){selectedTokenIndex--;token=prev;replaceSelectedOnNumber=false;}
            else{
                const at=selectedTokenIndex;
                if(isOperand(prev)){expressionTokens.splice(at,0,makeToken("operator","×","*",{atomic:true}));selectedTokenIndex++;}
                expressionTokens.splice(selectedTokenIndex,0,makeToken("number",d,d));closingEdit=false;replaceSelectedOnNumber=false;renderExpression();updateLiveResult();return;
            }
        }else{
            expressionTokens.splice(selectedTokenIndex+1,0,makeToken("operator","×","*",{atomic:true}),makeToken("number",d,d));selectedTokenIndex+=2;closingEdit=false;replaceSelectedOnNumber=false;renderExpression();updateLiveResult();return;
        }
    }
    closingEdit=false;
    if(!expressionTokens.length){expressionTokens.push(makeToken("number",d,d));selectedTokenIndex=0;replaceSelectedOnNumber=false;}
    else if(token?.type==="number"){
        if(replaceSelectedOnNumber||token.atomic||! /^-?[\d,.]+$/.test(token.display)){expressionTokens[selectedTokenIndex]=makeToken("number",d,d);replaceSelectedOnNumber=false;}
        else{const plain=token.display.replaceAll(",","");if(char==="."&&plain.includes("."))return;token.eval=plain==="0"&&char!=="."?char:plain+char;token.display=token.eval;}
    }else{
        if(token?.type==="percent"){expressionTokens.splice(selectedTokenIndex+1,0,makeToken("operator","×","*",{atomic:true}));selectedTokenIndex++;}
        expressionTokens.splice(selectedTokenIndex+1,0,makeToken("number",d,d));selectedTokenIndex++;replaceSelectedOnNumber=false;
    }
    renderExpression();updateLiveResult();
}
function insertOperator(display) {
    if(committed)setTokens([makeToken("number",lastAnswer,String(lastAnswer).replaceAll(",",""))]);
    closingEdit=false;
    const ev=display==="×"?"*":display==="÷"?"/":display==="−"||display==="-"?"-":display;
    const shown=ev==="*"?"×":ev==="/"?"÷":ev==="-"?"−":ev;
    const token=makeToken("operator",shown,ev,{atomic:true}),current=selectedToken(),next=expressionTokens[selectedTokenIndex+1];
    if(!expressionTokens.length){if(ev==="-"){expressionTokens.push(token);selectedTokenIndex=0;}}
    else if(current?.type==="operator"||current?.type==="rootop"){expressionTokens[selectedTokenIndex]=token;}
    else if(next?.type==="operator"||next?.type==="rootop"){expressionTokens[++selectedTokenIndex]=token;}
    else if(current?.type==="paren"&&current.display==="("&&ev!=="-"&&ev!=="+")return;
    else{expressionTokens.splice(selectedTokenIndex+1,0,token);selectedTokenIndex++;}
    replaceSelectedOnNumber=true;renderExpression();updateLiveResult();
}

function insertAtomic(token) {
    if (!expressionTokens.length) { expressionTokens.push(token); selectedTokenIndex = 0; }
    else if (selectedToken()?.type === "number" && replaceSelectedOnNumber) expressionTokens[selectedTokenIndex] = token;
    else { expressionTokens.splice(selectedTokenIndex + 1, 0, token); selectedTokenIndex++; }
    replaceSelectedOnNumber = true; renderExpression(); updateLiveResult();
}

function insertValue(value) {
    if(committed && ["(","π","e"].includes(value)){setTokens([]);} if(committed && value==="%")committed=false;
    if (/^[0-9.]$/.test(value)) return insertNumber(value);
    if (["+", "−", "-", "×", "*", "÷", "/", "^"].includes(value)) return insertOperator(value);
    if (value === "%") {
        if (selectedToken()?.type !== "number") return;
        expressionTokens.splice(selectedTokenIndex + 1, 0, makeToken("percent", "%", "%", {atomic: true})); selectedTokenIndex++; renderExpression(); updateLiveResult(); return;
    }
    if (value === "(" || value === ")") { const t=selectedToken();if(value==="("&&t?.type==="number"&&replaceSelectedOnNumber&&expressionTokens.length===1){expressionTokens=[];selectedTokenIndex=-1;} if(value==="("&&t?.type==="number"&&expressionTokens.length){insertOperator("×");} expressionTokens.splice(selectedTokenIndex+1,0,makeToken("paren",value,value,{atomic:true}));selectedTokenIndex++;replaceSelectedOnNumber=true;renderExpression();updateLiveResult();return; }
    if (value === "π" || value === "e") return insertAtomic(makeToken("number", value, value, {atomic: true}));
    const n = Number(String(value).replaceAll(",", ""));
    if (Number.isFinite(n)) insertAtomic(makeToken("number", formatNumber(n), String(n), {atomic: true}));
}

function backspace() {
    committed=false;closingEdit=false;
    const token = selectedToken(); if (!token) return;
    if (token.type === "number" && !token.atomic && /^-?[\d,.]+$/.test(token.display)) {
        const plain = token.display.replaceAll(",", "");
        if (plain.length > 1) { token.display = plain.slice(0, -1); token.eval = token.display; replaceSelectedOnNumber = false; }
        else { expressionTokens.splice(selectedTokenIndex, 1); selectedTokenIndex = Math.min(selectedTokenIndex - 1, expressionTokens.length - 1); }
    } else { expressionTokens.splice(selectedTokenIndex, 1); selectedTokenIndex = Math.min(selectedTokenIndex - 1, expressionTokens.length - 1); }
    renderExpression(); updateLiveResult();
}

function toggleNegate() {
    committed=false;
    const token = selectedToken();
    if (token?.type === "number") {
        const val = Number(token.eval);
        if (Number.isFinite(val)) { const nv = -val; token.eval = String(nv); token.display = String(nv); token.atomic = false; renderExpression(); updateLiveResult(); }
    }
}

function showTransient(text) { errorEl.textContent = text; setTimeout(() => { if (errorEl.textContent === text) errorEl.textContent = ""; }, 1200); }
function toRad(v) { return angleMode === "deg" ? v * Math.PI / 180 : v; }
function fromRad(v) { return angleMode === "deg" ? v * 180 / Math.PI : v; }
function factorial(n) { if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error("阶乘只支持 0–170 的整数"); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }

function numericContext() {
    const t=selectedToken();
    if(t?.type==="number"){
        const v=evaluateExpression(t.eval);
        if(v!==null&&Number.isFinite(v))return {value:v,display:t.display,index:selectedTokenIndex,end:selectedTokenIndex,compound:t.scientific||v<0};
    }
    if(t?.type==="paren"&&t.display===")"){
        let depth=0;
        for(let i=selectedTokenIndex;i>=0;i--){
            const tok=expressionTokens[i];
            if(tok.type!=="paren")continue;
            if(tok.display===")")depth++;else if(--depth===0){
                const group=expressionTokens.slice(i,selectedTokenIndex+1),v=evaluateExpression(group.map(x=>x.scientific?"("+x.eval+")":x.eval).join(""));
                if(v===null)throw Error("表达式不完整");
                return {value:v,display:group.map(x=>x.display).join(" "),index:i,end:selectedTokenIndex,compound:false};
            }
        }
    }
    if(t?.type==="operator"||t?.type==="rootop"||t?.type==="paren")throw Error("请先输入完整数字或括号内容");
    const v=evaluateExpression(evalExpression());
    if(v===null)throw Error("请先输入数字");
    return {value:v,display:displayExpression(),index:0,end:expressionTokens.length-1,compound:true};
}
function replaceScience(display,value,index,end=index) {
    const t=makeToken("number",display,String(roundSafe(value)),{atomic:true,scientific:true});
    if(index>=0){expressionTokens.splice(index,end-index+1,t);selectedTokenIndex=index;}
    else{expressionTokens=[t];selectedTokenIndex=0;}
    closingEdit=false;replaceSelectedOnNumber=true;renderExpression();updateLiveResult();
}

function toggleSecond() {
    secondMode = !secondMode;
    secondBtn.classList.toggle("active", secondMode);
    document.querySelectorAll("[data-primary][data-secondary]").forEach(b => b.textContent = secondMode ? b.dataset.secondary : b.dataset.primary);
}

function applyScience(action) {
    if(!["toggle-angle","second"].includes(action))committed=false;
    try {
        if (action === "toggle-angle") { angleMode = angleMode === "deg" ? "rad" : "deg"; settings.setItem("calclab-angle-mode", angleMode); angleBtn.textContent = angleMode === "deg" ? "Deg" : "Rad"; return; }
        if (action === "second") return toggleSecond();
        if (action === "insert-left-bracket") return insertValue("(");
        if (action === "insert-right-bracket") return insertValue(")");
        if (action === "insert-pi") return insertValue("π");
        if (action === "insert-e") return insertValue("e");
        if (action === "insert-ee") { const t = selectedToken(); if (t?.type === "number" && /^[\d.]+$/.test(t.display)) { t.display += "E"; t.eval += "E"; replaceSelectedOnNumber = false; renderExpression(); } return; }
        if (action === "memory-clear") { memoryValue = 0; settings.setItem("calclab-memory", "0"); return showTransient("内存已清空"); }
        if (action === "memory-plus" || action === "memory-minus") { const v = evaluateExpression(evalExpression()) ?? 0; memoryValue += action === "memory-plus" ? v : -v; settings.setItem("calclab-memory", String(memoryValue)); return showTransient("已更新内存"); }
        if (action === "memory-recall") return insertAtomic(makeToken("number", formatNumber(memoryValue), String(memoryValue), {atomic: true}));
        if (action === "power") {
            if (secondMode) { const t = makeToken("rootop", "ʸ√", "#", {atomic: true}); if (!expressionTokens.length) return; expressionTokens.splice(selectedTokenIndex + 1, 0, t); selectedTokenIndex++; renderExpression(); updateLiveResult(); return; }
            return insertOperator("^");
        }
        if (action === "nth-root") { const t = makeToken("rootop", "ʸ√", "#", {atomic: true}); if (!expressionTokens.length) return; expressionTokens.splice(selectedTokenIndex + 1, 0, t); selectedTokenIndex++; renderExpression(); updateLiveResult(); return; }
        if (action === "rand") return replaceScience("Rand()", Math.random(), selectedTokenIndex);
        if (action === "log-y") {
            const t = makeToken("operator", "logᵧ", "$", {atomic: true});
            if (!expressionTokens.length) return;
            expressionTokens.splice(selectedTokenIndex + 1, 0, t); selectedTokenIndex++; renderExpression(); updateLiveResult(); return;
        }

        const {value, display, index, end, compound} = numericContext();
        const base=compound?"("+display+")":display;
        let out, shown;
        if (action === "pow2") { if (secondMode) { out = Math.sqrt(value); shown = `√(${display})`; } else { out = value ** 2; shown = `${base}²`; } }
        else if (action === "pow3") { if (secondMode) { out = Math.cbrt(value); shown = `∛(${display})`; } else { out = value ** 3; shown = `${base}³`; } }
        else if (action === "exp") { if (secondMode) { out = Math.log(value); shown = `ln(${display})`; } else { out = Math.exp(value); shown = `e^(${display})`; } }
        else if (action === "pow10") { if (secondMode) { out = Math.log10(value); shown = `log₁₀(${display})`; } else { out = 10 ** value; shown = `10^(${display})`; } }
        else if (action === "reciprocal") { out = 1 / value; shown = `1/(${display})`; }
        else if (action === "sqrt") { out = Math.sqrt(value); shown = `√(${display})`; }
        else if (action === "cbrt") { out = Math.cbrt(value); shown = `∛(${display})`; }
        else if (action === "ln") { out = Math.log(value); shown = `ln(${display})`; }
        else if (action === "log10") { out = Math.log10(value); shown = `log₁₀(${display})`; }
        else if (action === "log2") { out = Math.log2(value); shown = `log₂(${display})`; }
        else if (action === "factorial") { out = factorial(value); shown = `${base}!`; }
        else if (action === "sin") { if (secondMode) { out = fromRad(Math.asin(value)); shown = `sin⁻¹(${display})`; } else { out = Math.sin(toRad(value)); shown = `sin(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "cos") { if (secondMode) { out = fromRad(Math.acos(value)); shown = `cos⁻¹(${display})`; } else { out = Math.cos(toRad(value)); shown = `cos(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "tan") { if (secondMode) { out = fromRad(Math.atan(value)); shown = `tan⁻¹(${display})`; } else { out = Math.tan(toRad(value)); shown = `tan(${display}${angleMode === "deg" ? "°" : ""})`; } }
        else if (action === "sinh") { out = Math.sinh(value); shown = `sinh(${display})`; }
        else if (action === "cosh") { out = Math.cosh(value); shown = `cosh(${display})`; }
        else if (action === "tanh") { out = Math.tanh(value); shown = `tanh(${display})`; }
        else return;
        if (!Number.isFinite(out)) throw new Error("当前输入无法计算");
        replaceScience(shown, out, index, end);
    } catch (e) { errorEl.textContent = e.message; }
}

async function commitCalculation() {
    const ev=evalExpression();if(!ev||saving||committed)return;
    try{const value=evaluateExpression(ev);if(value===null)return;const shown=displayExpression(), snapshot=cloneTokens(expressionTokens);
        saving=true;committed=true;lastAnswer=String(roundSafe(value));resultEl.textContent=formatNumber(value);fitResult();
        try{settings.setItem("calclab-last-answer",lastAnswer);}catch{}
        try{await addHistory({expression:shown,result:formatNumber(value),rawResult:value,createdAt:Date.now(),type:"basic",metadata:{tokens:snapshot}});}catch{showTransient("计算成功，历史未能保存");}
    }catch(e){errorEl.textContent=e.message;}finally{saving=false;}
}

function dateGroup(timestamp) {
    const d = new Date(timestamp), now = new Date();
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return "今日";
    if (diff === 1) return "昨日";
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function timeText(ts) { const d = new Date(ts); return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; }

function groupHistory(items) {
    const groups = [];
    for (const item of items) {
        const label = dateGroup(item.createdAt);
        let g = groups.find(x => x.label === label);
        if (!g) { g = {label, items: []}; groups.push(g); }
        g.items.push(item);
    }
    return groups;
}

function restoreHistory(item) {
    if(item.type==="metric"&&item.metadata?.mode){if(historyDialog.open)historyDialog.close();const m=item.metadata;openExtra("metric",[m.mode,m.a,m.b,m.type]);return;}
    if(item.type==="extra"&&item.metadata?.key){if(historyDialog.open)historyDialog.close();openExtra(item.metadata.key,item.metadata.values);return;}
    if(item.type!=="basic"){showTransient("该旧记录仅供查看");return;}
    if (item.metadata?.tokens?.length) setTokens(item.metadata.tokens);
    else setExpression(item.expression);
    if(historyDialog.open)historyDialog.close();
}

function historyRow(item, full = false) {
    const row = document.createElement("div"); row.className = "history-row";
    const main = document.createElement("div"); main.className = "history-main";
    const expr = document.createElement("div"); expr.className = "history-expression"; expr.textContent = item.expression;
    const time = document.createElement("div"); time.className = "history-time"; time.textContent = timeText(item.createdAt);
    main.append(expr, time);
    const ans = document.createElement("div"); ans.className = "history-result"; ans.textContent = item.result;
    row.append(main, ans);
    if (full) {
        const del = document.createElement("button"); del.className = "delete-history"; del.type = "button"; del.setAttribute("aria-label", "删除记录");
        del.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 3h6m-9 4h12m-1 0-.7 11.1a2 2 0 0 1-2 1.9H9.7a2 2 0 0 1-2-1.9L7 7m3 3v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
        del.addEventListener("click", e => { e.stopPropagation(); deleteHistory(item.id); }); row.append(del);
    }
    row.addEventListener("click", () => restoreHistory(item));
    return row;
}

function renderRecent(items) {
    if (!items.length) { recentHistoryEl.innerHTML = '<div class="empty-history">还没有计算历史</div>'; return; }
    let previousDay=""; const stack=document.createElement("div"); stack.className="recent-stack";
    items.slice(0,4).reverse().forEach(item => {
        const day=dateGroup(item.createdAt);
        if(day!==previousDay){const title=document.createElement("div");title.className="recent-group-label";title.textContent=day;stack.append(title);previousDay=day;}
        const row=document.createElement("div");row.className="recent-row";
        row.innerHTML='<span class="expr"></span><span class="ans"></span>';
        row.querySelector(".expr").textContent=item.expression;row.querySelector(".ans").textContent=item.result;
        row.addEventListener("click",()=>restoreHistory(item));stack.append(row);
    });
    recentHistoryEl.replaceChildren(stack);
    requestAnimationFrame(()=>{recentHistoryEl.scrollTop=recentHistoryEl.scrollHeight;});
}

function renderFull(items, container, full) {
    if (!items.length) { container.innerHTML = `<div class="empty-history">还没有计算历史</div>`; return; }
    const nodes = [];
    groupHistory(items).forEach(group => {
        const section = document.createElement("section"); section.className = "history-group";
        const title = document.createElement("div"); title.className = "history-group-title"; title.textContent = group.label;
        section.append(title, ...group.items.map(item => historyRow(item, full))); nodes.push(section);
    });
    container.replaceChildren(...nodes);
}

async function refreshHistory() {
    const items = await getHistory();
    renderRecent(items.slice(0,4));
    renderFull(items, desktopHistoryEl, false);
    renderFull(items, fullHistoryEl, true);
    if (navigator.storage?.estimate) {
        try { const {usage=0} = await navigator.storage.estimate(); document.getElementById("storageInfo").textContent = `本地保存 · 当前站点约 ${usage/1024/1024 < .1 ? "<0.1" : (usage/1024/1024).toFixed(1)} MB · 自动保留最近 1000 条`; } catch {}
    }
}

function setScience(open) {
    document.querySelector('[data-action="science"]').setAttribute("aria-pressed",String(open));
    sciencePanel.classList.toggle("open", open);
    recentView.style.display = open ? "none" : "flex";
    sciencePanel.setAttribute("aria-hidden", String(!open));
    document.getElementById("scienceToggle").classList.toggle("science-active",open);
}


expressionEl.addEventListener("click", e => {
    const tokenEl = e.target.closest(".expr-token");
    if (tokenEl) selectToken(Number(tokenEl.dataset.index));
    else if (expressionTokens.length) selectToken(expressionTokens.length - 1);
});

document.querySelectorAll("[data-insert]").forEach(b => b.addEventListener("click", () => insertValue(b.dataset.insert)));
document.querySelectorAll("[data-sci]").forEach(b => b.addEventListener("click", () => applyScience(b.dataset.sci)));
document.querySelectorAll("[data-action]").forEach(b => b.addEventListener("click", async () => {
    const action = b.dataset.action;
    if (action === "clear") { committed=false; expressionTokens = []; selectedTokenIndex = -1; renderExpression(); updateLiveResult(); }
    else if (action === "negate") toggleNegate();
    else if (action === "percent") insertValue("%");
    else if (action === "backspace") backspace();
    else if (action === "science") setScience(!sciencePanel.classList.contains("open"));
    else if (action === "copy") { try { await navigator.clipboard.writeText(resultEl.textContent); showTransient("已复制结果"); } catch { showTransient("当前环境无法复制"); } }
    else if (action === "equals") await commitCalculation();
}));

resultEl.addEventListener("click", async () => { try { await navigator.clipboard.writeText(resultEl.textContent); showTransient("已复制结果"); } catch { showTransient("当前环境无法复制"); } });
document.getElementById("openHistoryBtn").addEventListener("click", () => historyDialog.showModal());

document.getElementById("closeHistoryBtn").addEventListener("click", () => historyDialog.close());
document.getElementById("clearHistoryBtn").addEventListener("click", e => {e.stopPropagation();confirmDialog.showModal();});
document.getElementById("cancelClearBtn").addEventListener("click", e => {e.stopPropagation();confirmDialog.close();});
document.getElementById("confirmClearBtn").addEventListener("click", async e => {e.stopPropagation();if(!confirmDialog.open)return;const b=e.currentTarget;if(b.disabled)return;b.disabled=true;try{await clearHistory();}catch{showTransient("清空失败");}finally{b.disabled=false;confirmDialog.close();}});

document.addEventListener("keydown", async e => {
    if (calculatorPage.hidden || e.metaKey || e.ctrlKey || e.altKey || historyDialog.open || confirmDialog.open || document.getElementById("functionMenu").open || document.getElementById("extraDialog").open || ["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); insertValue(e.key); }
    else if (["+","-","*","/","^"] .includes(e.key)) { e.preventDefault(); insertValue(e.key); }
    else if (["%","(",")"].includes(e.key)) { e.preventDefault(); insertValue(e.key); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); backspace(); }
    else if (e.key === "Enter" || e.key === "=") { e.preventDefault(); await commitCalculation(); }
});

angleBtn.textContent = angleMode === "deg" ? "Deg" : "Rad";
setExpression("");
openDb().then(refreshHistory).catch(() => showTransient("历史存储初始化失败"));

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{}));


/* Independent tool sheets: one view per calculator, no old tool pages. */
const extraDialog=document.getElementById("extraDialog"),extraFields=document.getElementById("extraFields"),extraResult=document.getElementById("extraResult"),extraStatus=document.getElementById("extraStatus"),toolKeyboard=document.getElementById("toolKeyboard");
const todayISO=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const days=d=>Date.parse(d+"T00:00:00Z")/86400000;
const iso=n=>new Date(n*86400000).toISOString().slice(0,10);
const pct=n=>n.toFixed(2)+"%";
const money=n=>new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+" 元";
const number=(label,unit="",value="")=>({label,type:"number",unit,value});
const choice=(label,options,value=options[0][0])=>({label,type:"select",options,value});
const date=(label,value=todayISO)=>({label,type:"date",value});
const signed=(v,suffix="",digits=2)=>(v>0?"+":"")+v.toFixed(digits)+suffix;
const modeNames={mom:"环比",yoy:"同比",normal:"普通对比"};
const unitNames={percent:"%",number:"",currency:"元"};
function loanValues(p,n,annual,method){
    if(!(p>0)||!Number.isInteger(n)||n<1||n>1200||annual<0||annual>1000)throw Error("请检查金额、期限和利率");
    const r=annual/1200;
    const monthly=r===0?p/n:p*r/(-Math.expm1(-n*Math.log1p(r)));
    const total=method==="principal"?p+p*r*(n+1)/2:monthly*n;
    const first=method==="principal"?p/n+p*r:monthly,last=method==="principal"?p/n+p/n*r:monthly;
    return {total,interest:total-p,first,last,ear:Math.expm1(12*Math.log1p(r))*100};
}
const units={
 length:[["km","千米",1000],["m","米",1],["dm","分米",.1],["cm","厘米",.01],["mm","毫米",.001],["um","微米",1e-6],["nm","纳米",1e-9],["pm","皮米",1e-12],["mi","英里",1609.344],["yd","码",.9144],["ft","英尺",.3048],["in","英寸",.0254],["nmi","海里",1852]],
 area:[["km2","平方千米",1e6],["m2","平方米",1],["dm2","平方分米",.01],["cm2","平方厘米",1e-4],["mm2","平方毫米",1e-6],["ha","公顷",1e4],["a","公亩",100],["mu","亩",2000/3],["acre","英亩",4046.8564224],["ft2","平方英尺",.09290304]],
 volume:[["m3","立方米",1000],["L","升",1],["dm3","立方分米",1],["mL","毫升",.001],["cm3","立方厘米",.001],["mm3","立方毫米",1e-6],["gal","美制加仑",3.785411784],["qt","美制夸脱",.946352946],["floz","美制液盎司",.0295735295625]],
 mass:[["kg","千克",1],["g","克",.001],["mg","毫克",1e-6],["ug","微克",1e-9],["t","吨",1000],["q","公担",100],["ct","克拉",.0002],["jin","斤",.5],["lb","磅",.45359237],["oz","盎司",.028349523125]],
 temperature:[["c","摄氏度"],["f","华氏度"],["k","开尔文"]],
 speed:[["m/s","米/秒",1],["km/s","千米/秒",1000],["km/h","千米/小时",1/3.6],["c","光速",299792458],["mach","马赫（标准海平面近似）",340.29],["mi/h","英里/时",.44704],["ft/s","英尺/秒",.3048],["kn","节",1852/3600]],
 time:[["yr","年（365天）",31536000],["wk","周",604800],["d","天",86400],["h","小时",3600],["min","分钟",60],["s","秒",1],["ms","毫秒",.001],["us","微秒",1e-6],["ns","纳秒",1e-9]]
};
const unitChoices=kind=>units[kind].map(([id,name])=>[id,name]);
const unitCategories=[["length","长度"],["area","面积"],["volume","体积"],["mass","重量"],["temperature","温度"],["speed","速度"],["time","时间"]];
const unitSymbols={m2:"m²",km2:"km²",dm2:"dm²",cm2:"cm²",mm2:"mm²",ft2:"ft²",m3:"m³",dm3:"dm³",cm3:"cm³",mm3:"mm³",um:"μm",ug:"μg",us:"μs"};
function unitSymbol(kind,id){return kind==="temperature"?({c:"°C",f:"°F",k:"K"}[id]):unitSymbols[id]||id;}
function convertUnit(kind,value,from,to){
    const list=units[kind],a=list?.find(x=>x[0]===from),b=list?.find(x=>x[0]===to);
    if(!a||!b||!Number.isFinite(value))throw Error("数值无效");
    if(kind==="temperature"){
        const c=from==="c"?value:from==="f"?(value-32)*5/9:value-273.15;
        if(c< -273.15-1e-8)throw Error("低于绝对零度");
        return to==="c"?c:to==="f"?c*9/5+32:c+273.15;
    }
    return value*a[2]/b[2];
}
const extraConfig={
 metric:{title:"同比 / 环比",hint:"绝对变化 = 本期 − 对比期；相对变化 = 绝对变化 ÷ 对比期。百分比指标的绝对变化使用 pp。",fields:[choice("对比方式",[["mom","环比"],["yoy","同比"],["normal","普通对比"]]),number("本期","%",""),number("上期","%",""),choice("指标类型",[["percent","百分比 %"],["number","普通数值"],["currency","金额 元"]])],calc:([mode,a,b,type])=>{const d=a-b,rel=b===0?null:d/b*100,abs=type==="percent"?signed(d,"pp"):type==="currency"?signed(d," 元"):((d>0?"+":"")+formatNumber(d));return [["绝对变化",abs],["相对变化",rel===null?"无法计算（对比期为 0）":signed(rel,"%")],["结果描述",modeNames[mode]+(d===0?"持平":d>0?"提升 ":"下降 ")+(d===0?"":abs.replace(/^[+-]/,""))+(rel===null?"；对比期为 0":"，相对变化 "+signed(rel,"%"))]];}},
 gap:{title:"完成率 / 缺口率",hint:"缺口率 =（目标 − 实际）÷ 目标",fields:[number("实际值"),number("目标值")],calc:([a,b])=>{if(b<=0)throw Error("目标值必须大于 0");return [["差值",formatNumber(a-b)],["完成率",pct(a/b*100)],[a>b?"超额值":"缺口值",formatNumber(Math.abs(a-b))],[a>b?"超额率":"缺口率",pct(Math.abs(a-b)/b*100)]];}},
 share:{title:"占比 / 转化率 / QC",hint:"A ÷ B，结果按百分比显示",fields:[number("A（部分 / Q）"),number("B（整体 / C）")],calc:([a,b])=>{if(b===0)throw Error("分母不能为 0");return [["比率",pct(a/b*100)],["倍数",formatNumber(a/b)]];}},
 dateadd:{title:"日期加减",hint:"按自然日计算，正数向后、负数向前",fields:[date("起始日期"),number("加减天数","天","0")],calc:([d,n])=>{if(!Number.isInteger(n))throw Error("请输入整数天数");const x=days(d)+n;return [["结果日期",iso(x)],["星期",new Date(x*86400000).toLocaleDateString("zh-CN",{weekday:"long",timeZone:"UTC"})]];}},
 datediff:{title:"日期间隔 / 距今",hint:"默认结束日为今天；不含起始日，按自然日相减",fields:[date("起始日期"),date("结束日期")],calc:([a,b])=>{const d=days(b)-days(a);return [["日期差",d+" 天"],[d<0?"距离起始日还有":"相隔",Math.abs(d)+" 天"],["包含首尾两日",Math.abs(d)+1+" 天"]];}},
 year:{title:"年度进度",hint:"按完整自然日计算进度，不含所选日期当天",fields:[date("日期")],calc:([d])=>{const y=Number(d.slice(0,4)),start=days(y+"-01-01"),end=days((y+1)+"-01-01"),n=days(d)-start,len=end-start;return [["今年第几天",(n+1)+" / "+len],["已完整过去",n+" 天"],["今年剩余（不含当天）",(len-n-1)+" 天"],["年度进度",pct(n/len*100)]];}},
 age:{title:"年龄 / 生日",hint:"按公历周岁计算；2 月 29 日生日在非闰年按 2 月 28 日计算倒计时。",fields:[date("出生日期",""),date("计算日期")],calc:([birth,now])=>{if(days(birth)>days(now))throw Error("出生日期不能晚于计算日期");const y=+now.slice(0,4),by=+birth.slice(0,4),m=+birth.slice(5,7),d=+birth.slice(8,10);const birthday=year=>iso(Date.UTC(year,m-1,Math.min(d,new Date(Date.UTC(year,m,0)).getUTCDate()))/86400000);let next=birthday(y),age=y-by-(now<next?1:0);if(next<now)next=birthday(y+1);return [["周岁",age+" 岁"],["出生至今",days(now)-days(birth)+" 天"],["下次生日",next],["生日倒计时",days(next)-days(now)+" 天"]];}},
 loan:{title:"贷款计算器",hint:"按月还款、固定年利率、无其他费用计算。有效年化 = (1 + 月利率)¹² − 1。",fields:[number("贷款金额","元"),number("贷款期限","月"),number("年利率","%"),choice("还款方式",[["annuity","等额本息"],["principal","等额本金"]])],calc:([p,n,a,m])=>{const r=loanValues(p,n,a,m);return [["总利息",money(r.interest)],["总计还款",money(r.total)],[m==="principal"?"首月应还":"每月应还",money(r.first)],...(m==="principal"?[["末月应还",money(r.last)]]:[]),["有效年化",pct(r.ear)]];}},
 reverse:{title:"反推贷款利率",hint:"等额本息、固定月供、无额外费用；实际到账本金用于反推现金流利率。",fields:[number("实际到账本金","元"),number("贷款期限","月"),number("每月还款","元")],calc:([p,n,m])=>{if(!(p>0&&m>0&&Number.isInteger(n)&&n>0&&n<=1200))throw Error("请检查本金、月供和期限");if(m*n<p-1e-7)throw Error("总还款小于本金，无法反推非负利率");let lo=0,hi=1;const payment=r=>r===0?p/n:p*r/(-Math.expm1(-n*Math.log1p(r)));while(payment(hi)<m&&hi<1e6)hi*=2;if(payment(hi)<m)throw Error("利率超出计算范围");for(let i=0;i<100;i++){const mid=(lo+hi)/2;if(payment(mid)>m)hi=mid;else lo=mid;}const r=(lo+hi)/2;return [["月利率",pct(r*100)],["名义年利率",pct(r*1200)],["有效年化",pct(Math.expm1(12*Math.log1p(r))*100)],["总利息",money(m*n-p)],["总计还款",money(m*n)]];}},
 discount:{title:"折扣计算器",hint:"输入原价与折扣百分比，例如 80% 即 8 折。",fields:[number("原价","元"),number("折扣","%","80")],calc:([p,d])=>{if(p<0||d<0||d>100)throw Error("原价不能为负，折扣应在 0–100%");return [["折后价",money(p*d/100)],["优惠金额",money(p*(1-d/100))],["折数",formatNumber(d/10)+" 折"]];}},
 discountReverse:{title:"反推折扣",hint:"折扣 = 支付价 ÷ 原价；优惠率 = 1 − 折扣。",fields:[number("支付价","元"),number("原价","元")],calc:([paid,original])=>{if(original<=0||paid<0||paid>original)throw Error("原价须大于 0，支付价须在 0 至原价之间");const r=paid/original;return [["折数",formatNumber(r*10)+" 折"],["折扣比例",pct(r*100)],["优惠率",pct((1-r)*100)],["优惠金额",money(original-paid)]];}},
 unit:{title:"单位换算",hint:"点击任意单位输入数值，其他单位实时联动。",fields:[],calc:([kind,v,a,b])=>[["换算结果",formatNumber(convertUnit(kind,v,a,b))+" "+unitSymbol(kind,b)]]},
 custom:{title:"自定义公式",hint:"使用变量 A、B 和 + − × ÷ ^ ( )。例如 (B-A)/B*100；单位仅用于显示。",fields:[{label:"公式",type:"text",value:"(B-A)/B*100"},number("A"),number("B"),choice("结果单位",[["%","%"],["pp","pp"],["","无单位"],["元","元"]])],calc:([formula,a,b,u])=>{if(!/^[AB0-9.\s+\-−×÷*/^()]+$/i.test(formula)||formula.length>180)throw Error("公式仅支持 A、B、数字及基本运算");const exp=formula.toUpperCase().replace(/A/g,"("+a+")").replace(/B/g,"("+b+")");const result=evaluateExpression(exp);if(result===null||!Number.isFinite(result))throw Error("公式无效");return [["计算结果",formatNumber(result)+u]];}}
};
let activeExtra=null,activeToolInput=null,replaceToolInput=false;
let keyboardMotion=null;
function stopKeyboardMotion(){if(keyboardMotion){keyboardMotion.cancel();keyboardMotion=null;}}
function closeToolKeyboard(){
    const height=toolKeyboard.getBoundingClientRect().height,pad=parseFloat(getComputedStyle(toolKeyboard).paddingTop)||0;
    stopKeyboardMotion();
    if(!toolKeyboard.hidden&&extraDialog.open&&motionAllowed()&&height>0){
        toolKeyboard.inert=true;
        const a=springAnimate(toolKeyboard,{height,pad,y:0,opacity:1},{height:0,pad:0,y:12,opacity:0},{duration:330,overshoot:false});
        keyboardMotion=a;
        if(a)a.onfinish=()=>{if(keyboardMotion===a){keyboardMotion=null;toolKeyboard.hidden=true;toolKeyboard.inert=false;}};
        else{toolKeyboard.hidden=true;toolKeyboard.inert=false;}
    }else{toolKeyboard.hidden=true;toolKeyboard.inert=false;}
    activeToolInput=null;replaceToolInput=false;
    extraFields.querySelectorAll(".sheet-row.active").forEach(x=>x.classList.remove("active"));
    if(extraDialog.open&&document.activeElement?.closest("#toolKeyboard"))extraDialog.focus({preventScroll:true});
}
function keepToolRowVisible(inp){
    if(!inp||activeToolInput!==inp)return;
    const row=inp.closest(".sheet-row"),body=extraDialog.querySelector(".sheet-body"),r=row.getBoundingClientRect(),b=body.getBoundingClientRect();
    if(r.bottom>b.bottom)body.scrollTop+=r.bottom-b.bottom+8;else if(r.top<b.top)body.scrollTop-=b.top-r.top+8;
}
function focusToolInput(inp){
    if(!extraDialog.open||!inp.isConnected)return;
    if(activeToolInput!==inp){activeToolInput=inp;replaceToolInput=true;}
    extraFields.querySelectorAll(".sheet-row.active").forEach(x=>x.classList.remove("active"));
    inp.closest(".sheet-row").classList.add("active");
    const wasHidden=toolKeyboard.hidden||toolKeyboard.inert,oldH=toolKeyboard.hidden?0:toolKeyboard.getBoundingClientRect().height;
    if(wasHidden){
        stopKeyboardMotion();toolKeyboard.hidden=false;toolKeyboard.inert=false;
        const height=toolKeyboard.offsetHeight,pad=parseFloat(getComputedStyle(toolKeyboard).paddingTop)||0;
        const a=springAnimate(toolKeyboard,{height:oldH,pad:oldH?pad:0,y:14,opacity:oldH?1:.5},{height,pad,y:0,opacity:1},{duration:420,overshoot:false});
        keyboardMotion=a;if(a)a.onfinish=()=>{if(keyboardMotion===a){keyboardMotion=null;keepToolRowVisible(activeToolInput);}};
    }
    requestAnimationFrame(()=>keepToolRowVisible(inp));
}
const unitTabs=document.getElementById("unitTabs"),sheetMoreMenu=document.getElementById("sheetMoreMenu"),extraMore=document.getElementById("extraMore");
let unitKind="length",unitSource="km",unitRaw="1";
const unitSessions=new Map();
const sheetMoreDismiss=document.getElementById("sheetMoreDismiss");
let moreMotion=null;
function setSheetMore(open){
    if(moreMotion){moreMotion.cancel();moreMotion=null;}
    sheetMoreDismiss.hidden=!open;
    if(!open)moreHighlight.clear();
    extraMore.setAttribute("aria-expanded",String(open));
    if(open){sheetMoreMenu.hidden=false;sheetMoreMenu.inert=false;moreMotion=springAnimate(sheetMoreMenu,{y:6,scale:.94,opacity:0},motionRest,{duration:440});}
    else if(!sheetMoreMenu.hidden&&extraDialog.open&&motionAllowed()){
        sheetMoreMenu.inert=true;const a=springAnimate(sheetMoreMenu,motionRest,{y:5,scale:.93,opacity:0},{duration:300,overshoot:false});moreMotion=a;
        if(a)a.onfinish=()=>{if(moreMotion===a){sheetMoreMenu.hidden=true;moreMotion=null;}};
        else sheetMoreMenu.hidden=true;
    }else{sheetMoreMenu.hidden=true;sheetMoreMenu.inert=false;}
}
extraMore.addEventListener("click",()=>setSheetMore(extraMore.getAttribute("aria-expanded")!=="true"));
sheetMoreDismiss.addEventListener("click",e=>{e.stopPropagation();setSheetMore(false);});
function renderUnitTabs(){
    unitTabs.replaceChildren(...unitCategories.map(([id,name])=>{
        const b=document.createElement("button");b.type="button";b.dataset.unitKind=id;b.textContent=name;b.setAttribute("aria-pressed",String(id===unitKind));
        b.addEventListener("click",()=>switchUnitKind(id));
        return b;
    }));
    unitTabs.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest",inline:"nearest"});
}
function switchUnitKind(id){
    if(!units[id]||id===unitKind)return;
    const previous=unitCategories.findIndex(x=>x[0]===unitKind),next=unitCategories.findIndex(x=>x[0]===id);
    unitSessions.set(unitKind,{source:unitSource,raw:unitRaw});
    unitKind=id;const saved=unitSessions.get(id);unitSource=saved?.source||units[id][0][0];unitRaw=saved?.raw??"1";
    renderUnitTabs();renderUnitRows(false);extraDialog.querySelector(".sheet-body").scrollTop=0;
    if(motionAllowed()&&extraFields.animate)extraFields.animate([{transform:"translateX("+((next>previous?1:-1)*24)+"px)",opacity:.8},{transform:"translateX(0px)",opacity:1}],{duration:320,easing:"cubic-bezier(.22,.75,.25,1)"});
}
function renderUnitRows(focus=false){
    closeToolKeyboard();extraFields.replaceChildren();
    for(const [id,name] of units[unitKind]){
        const row=document.createElement("div");row.className="sheet-row unit-row";row.dataset.unitRow=id;
        const label=document.createElement("span");label.className="sheet-label";label.textContent=name+" "+unitSymbol(unitKind,id);
        const b=document.createElement("button");b.type="button";b.className="sheet-number";b.dataset.unit=id;b.setAttribute("aria-label",name);b.value=id===unitSource?unitRaw:"";
        row.append(label,b);extraFields.append(row);
        row.addEventListener("click",()=>{
            if(unitSource!==id){unitSource=id;unitRaw=b.value||"0";}b.value=unitRaw;focusToolInput(b);calcUnitSheet();
        });
    }
    calcUnitSheet();
    if(focus){const b=[...extraFields.querySelectorAll("[data-unit]")].find(x=>x.dataset.unit===unitSource);if(b)focusToolInput(b);}
}
function calcUnitSheet(){
    const source=[...extraFields.querySelectorAll("[data-unit]")].find(b=>b.dataset.unit===unitSource);
    if(source)unitRaw=source.value||"";
    const valid=unitRaw.trim()!==""&&Number.isFinite(Number(unitRaw)),v=Number(unitRaw),rows=[];
    let invalid=false;
    for(const b of extraFields.querySelectorAll("[data-unit]")){
        const id=b.dataset.unit,selected=id===unitSource;b.closest(".unit-row").classList.toggle("unit-selected",selected);
        if(selected){b.value=unitRaw;renderToolNumber(b);}
        else{
            try{if(!valid)throw Error("empty");const n=convertUnit(unitKind,v,unitSource,id);if(!Number.isFinite(n))throw Error("overflow");b.value=String(Number(n.toPrecision(15)));b.textContent=formatNumber(n);}
            catch{b.value="";b.textContent="—";if(valid)invalid=true;}
        }
        if(valid&&b.value!=="")rows.push([b.getAttribute("aria-label")+" "+unitSymbol(unitKind,id),b.textContent]);
    }
    extraStatus.textContent=invalid?"请检查输入值":"";
    if(!valid||invalid)return null;
    const target=units[unitKind].find(x=>x[0]!==unitSource)?.[0];
    const first=extraConfig.unit.calc([unitKind,v,unitSource,target])[0];
    return {values:[unitKind,v,unitSource,target],rows:[first,...rows]};
}
function updateMetricFields(){const inputs=extraFields.querySelectorAll("[data-field]"),mode=inputs[0].value,type=inputs[3].value;inputs[1].closest(".sheet-row").querySelector(".sheet-label").textContent=mode==="normal"?"当前值":"本期";inputs[2].closest(".sheet-row").querySelector(".sheet-label").textContent=mode==="normal"?"对比值":mode==="yoy"?"同期":"上期";for(const i of [1,2])inputs[i].closest(".sheet-row").querySelector(".sheet-unit").textContent=unitNames[type]||"";}
function openExtra(key,values){
    const cfg=extraConfig[key];if(!cfg)return;activeExtra=key;closeToolKeyboard();setSheetMore(false);
    extraDialog.classList.toggle("unit-sheet",key==="unit");unitTabs.hidden=key!=="unit";
    document.getElementById("extraTitle").textContent=cfg.title;document.getElementById("extraHint").textContent=cfg.hint;extraFields.replaceChildren();extraStatus.textContent="";
    if(key==="unit"){
        unitSessions.clear();
        unitKind=units[values?.[0]]?values[0]:"length";unitSource=units[unitKind].some(x=>x[0]===values?.[2])?values[2]:units[unitKind][0][0];unitRaw=String(values?.[1]??1);
        if(!extraDialog.open)extraDialog.showModal();renderUnitTabs();renderUnitRows(false);extraDialog.querySelector(".sheet-body").scrollTop=0;return;
    }
    cfg.fields.forEach((field,i)=>{
        const row=document.createElement("div");row.className="sheet-row";const label=document.createElement("span");label.className="sheet-label";label.textContent=field.label;row.append(label);
        const control=document.createElement("span");control.className="sheet-control";
        const inp=document.createElement(field.type==="number"?"button":field.type==="select"?"select":"input");inp.dataset.field=String(i);inp.setAttribute("aria-label",field.label);
        if(field.type==="select"){for(const [value,name] of field.options)inp.add(new Option(name,value));}
        else if(field.type==="number"){inp.type="button";inp.className="sheet-number";inp.addEventListener("click",()=>focusToolInput(inp));}else{inp.type=field.type==="date"?"date":"text";inp.addEventListener("focus",closeToolKeyboard);}
        inp.value=values?.[i]??(typeof field.value==="function"?field.value():field.value);
        if(field.type==="number")renderToolNumber(inp);
        inp.addEventListener("input",()=>{if(key==="metric")updateMetricFields();calcExtra();});
        inp.addEventListener("change",()=>{if(key==="metric")updateMetricFields();calcExtra();});
        if(field.type==="select")inp.addEventListener("focus",closeToolKeyboard);
        control.append(inp);const unit=document.createElement("span");unit.className="sheet-unit";unit.textContent=field.unit||"";control.append(unit);row.append(control);extraFields.append(row);
        if(field.type==="number")row.addEventListener("click",e=>{if(!inp.contains(e.target))focusToolInput(inp);});
    });
    if(key==="metric")updateMetricFields();
    if(!extraDialog.open)extraDialog.showModal();
    extraDialog.querySelector(".sheet-body").scrollTop=0;calcExtra();
}
function calcExtra(){
    if(activeExtra==="unit")return calcUnitSheet();
    const cfg=extraConfig[activeExtra],inputs=[...extraFields.querySelectorAll("[data-field]")];extraResult.replaceChildren();extraStatus.textContent="";
    try{
        if(inputs.some((x,i)=>cfg.fields[i].type!=="select"&&!x.value.trim()))throw Error("输入数值后实时显示结果");
        const values=inputs.map((x,i)=>cfg.fields[i].type==="number"?Number(x.value):x.value);
        if(values.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw Error("数值无效");
        const rows=cfg.calc(values);rows.forEach(([k,v])=>{const row=document.createElement("div");row.className="sheet-row result-row";const label=document.createElement("span"),val=document.createElement("strong");label.textContent=k;val.textContent=v;row.append(label,val);extraResult.append(row);});return {values,rows};
    }catch(e){const row=document.createElement("div");row.className="sheet-placeholder";row.textContent=e.message;extraResult.append(row);return null;}
}
function renderToolNumber(inp){inp.textContent=inp.value||"0";inp.classList.toggle("is-placeholder",!inp.value);}
function toolKey(k){
    const inp=activeToolInput;if(!inp)return;if(k==="完成"){closeToolKeyboard();return;}
    let v=inp.value;
    if(k==="C"){v="";replaceToolInput=false;}
    else if(k==="←"){v=v.slice(0,-1);replaceToolInput=false;}
    else if(k==="+/-"){v=v.startsWith("-")?v.slice(1):"-"+v;replaceToolInput=false;}
    else if(/^(?:\d|00|\.)$/.test(k)){if(replaceToolInput){v="";replaceToolInput=false;}if(k==="."&&v.includes("."))return;if(k==="."&&(v===""||v==="-"))v+="0";if(v==="0"&&k!==".")v="";if(v.length+k.length>20)return;v+=k;if(/^0\d/.test(v))v=String(Number(v));}
    else return;
    inp.value=v;renderToolNumber(inp);calcExtra();
}
toolKeyboard.querySelectorAll("[data-tool-key]").forEach(b=>b.addEventListener("click",()=>toolKey(b.dataset.toolKey)));
extraDialog.addEventListener("keydown",e=>{if(!activeToolInput||e.ctrlKey||e.metaKey||e.altKey)return;const key=e.key==="Backspace"?"←":e.key==="Enter"?"完成":e.key==="-"?"+/-":e.key==="Delete"?"C":e.key;if(/^[0-9.]$/.test(key)||["←","完成","+/-","C"].includes(key)){e.preventDefault();toolKey(key);}});
extraDialog.addEventListener("close",()=>{closeToolKeyboard();setSheetMore(false);extraDialog.style.translate="";if(sheetRestore){sheetRestore.cancel();sheetRestore=null;}sheetDrag=null;});
/* Direct manipulation: no easing while the finger is moving. */
const sheetHandle=extraDialog.querySelector(".sheet-handle"),sheetHead=extraDialog.querySelector(".sheet-head");
let sheetDrag=null,suppressHandleClick=false,sheetRestore=null;
function rubberDistance(d,limit=110){return Math.sign(d)*limit*(1-1/(1+Math.abs(d)*.42/limit));}
function beginSheetDrag(e){
    if(extraMore.getAttribute("aria-expanded")==="true")return;
    if(e.currentTarget===sheetHead&&e.target.closest("button"))return;
    if(e.button!==0&&e.pointerType==="mouse")return;
    if(sheetRestore){sheetRestore.cancel();sheetRestore=null;}
    stopOverlayMotion(extraDialog);
    sheetDrag={id:e.pointerId,y:e.clientY,t:performance.now(),lastY:e.clientY,lastT:performance.now(),velocity:0,offset:0};suppressHandleClick=false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
}
function moveSheetDrag(e){
    if(sheetDrag?.id!==e.pointerId)return;
    const now=performance.now(),dy=e.clientY-sheetDrag.y,dt=Math.max(1,now-sheetDrag.lastT);
    sheetDrag.velocity=.35*sheetDrag.velocity+.65*(e.clientY-sheetDrag.lastY)/dt;sheetDrag.lastY=e.clientY;sheetDrag.lastT=now;
    sheetDrag.offset=dy>=0?Math.min(dy,extraDialog.offsetHeight):rubberDistance(dy,60);
    if(Math.abs(dy)>3)extraDialog.style.translate="0 "+sheetDrag.offset+"px";
}
function finishSheetDrag(e){
    if(sheetDrag?.id!==e.pointerId)return;
    const {offset,velocity,lastT}=sheetDrag;sheetDrag=null;
    const v=performance.now()-lastT>90?0:velocity;
    if(e.type==="pointerup"&&(offset>90||offset>25&&v>.55)){
        suppressHandleClick=true;
        // overlaySync reads the live drag position before running its spring.
        extraDialog.close();extraDialog.style.translate="";
    }else{
        extraDialog.style.translate="";
        if(Math.abs(offset)>3){suppressHandleClick=true;sheetRestore=springAnimate(extraDialog,{y:offset},{y:0},{duration:500});}
    }
}
for(const target of [sheetHandle,sheetHead]){
    target.addEventListener("pointerdown",beginSheetDrag);target.addEventListener("pointermove",moveSheetDrag);
    target.addEventListener("pointerup",finishSheetDrag);target.addEventListener("pointercancel",finishSheetDrag);
}
sheetHandle.addEventListener("click",()=>{if(!suppressHandleClick)extraDialog.close();suppressHandleClick=false;});
extraDialog.querySelector(".sheet-body").addEventListener("click",e=>{if(!e.target.closest("#extraFields")&&activeToolInput)closeToolKeyboard();});

document.getElementById("extraSave").onclick=async()=>{setSheetMore(false);const r=calcExtra();if(!r)return;try{await addHistory({type:"extra",expression:extraConfig[activeExtra].title+"："+r.values.join(" / "),result:r.rows[0][1],createdAt:Date.now(),metadata:{key:activeExtra,values:r.values}});extraStatus.textContent="已保存";}catch{extraStatus.textContent="历史保存失败";}};
document.getElementById("extraCopy").onclick=async()=>{setSheetMore(false);const r=calcExtra();if(!r)return;try{await navigator.clipboard.writeText(r.rows.map(x=>x.join("：")).join("\n"));extraStatus.textContent="已复制";}catch{extraStatus.textContent="当前环境无法复制";}};

/* Measure the real standalone layout viewport; safe-area padding is handled by CSS. */
const appFrame=document.querySelector(".app-shell");
function resolveAppHeight({inner,client,visual,scale=1}){
    // Never extend into OS-owned space or beyond the actually visible viewport.
    const candidates=[inner,scale>=.98&&scale<=1.02?visual:0].filter(n=>Number.isFinite(n)&&n>0);
    if(!candidates.length&&client>0)candidates.push(client);
    return candidates.length?Math.floor(Math.min(...candidates)):0;
}
function viewportMeasurements(){
    const vv=window.visualViewport;
    return {inner:window.innerHeight,client:document.documentElement.clientHeight,visual:vv?.height||0,scale:vv?.scale||1,screenHeight:screen.height,screenWidth:screen.width,width:innerWidth,standalone:!!navigator.standalone||matchMedia("(display-mode: standalone)").matches};
}
function syncAppHeight(){
    const root=document.documentElement;
    if(matchMedia("(max-width:767px)").matches){
        const m=viewportMeasurements(),h=resolveAppHeight(m);
        root.classList.toggle("standalone-app",m.standalone);
        if(h>0&&root.style.getPropertyValue("--measured-app-height")!==h+"px")root.style.setProperty("--measured-app-height",h+"px");
    }else{root.style.removeProperty("--measured-app-height");root.classList.remove("standalone-app");}
}
syncAppHeight();
let viewportFrame=0;
function queueViewportSync(){if(!viewportFrame)viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;syncAppHeight();});}
window.addEventListener("resize",queueViewportSync,{passive:true});
window.addEventListener("orientationchange",queueViewportSync,{passive:true});
window.addEventListener("pageshow",syncAppHeight);
window.visualViewport?.addEventListener("resize",queueViewportSync,{passive:true});
window.visualViewport?.addEventListener("scroll",queueViewportSync,{passive:true});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncAppHeight();});

/* Single entry point for calculator modes and all tools. */
const functionMenu=document.getElementById("functionMenu");
const functionTrigger=document.getElementById("openFunctionMenu");
function showFunctionMenu(){
    const r=functionTrigger.getBoundingClientRect();
    const w=window.innerWidth,h=appFrame.getBoundingClientRect().bottom;
    const safeTop=parseFloat(getComputedStyle(document.querySelector(".mobile-calculator")).paddingTop)||0;
    const edge=Math.min(h-8,r.bottom-2);
    const bottom=Math.max(8,window.innerHeight-edge);
    const available=Math.max(145,edge-safeTop-10);
    const targetHeight=Math.min(560,Math.round(h*.62),available);
    const scroll=functionMenu.querySelector(".function-scroll");
    resetMenuRubber();scroll.scrollTop=0;
    functionMenu.style.setProperty("--menu-right",Math.max(8,w-r.right)+"px");
    functionMenu.style.setProperty("--menu-bottom",bottom+"px");
    functionMenu.style.setProperty("--menu-height",targetHeight+"px");
    functionMenu.showModal();
    functionTrigger.setAttribute("aria-expanded","true");
}
functionTrigger.addEventListener("click",()=>{if(functionMenu.open)functionMenu.close();else showFunctionMenu();});
functionMenu.addEventListener("close",()=>functionTrigger.setAttribute("aria-expanded","false"));

document.querySelectorAll("[data-menu-extra]").forEach(b=>b.addEventListener("click",()=>{functionMenu.close();openExtra(b.dataset.menuExtra);}));
document.getElementById("checkUpdateBtn").addEventListener("click",async e=>{
    const button=e.currentTarget;if(button.disabled)return;button.disabled=true;
    const status=button.querySelector("small");status.textContent="检查中";
    let timeout;
    try{
        const r=await navigator.serviceWorker?.getRegistration();
        if(!r){location.reload();return;}
        await Promise.race([r.update(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("timeout")),8000);})]);
        clearTimeout(timeout);
        const worker=r.installing||r.waiting;
        if(worker&&worker.state!=="activated"){
            await new Promise((resolve,reject)=>{
                const changed=()=>{if(worker.state==="activated"){cleanup();resolve();}else if(worker.state==="redundant"){cleanup();reject(Error("update failed"));}};
                const timer=setTimeout(()=>{cleanup();reject(Error("timeout"));},12000);
                function cleanup(){clearTimeout(timer);worker.removeEventListener("statechange",changed);}
                worker.addEventListener("statechange",changed);changed();
            });
        }
        location.reload();
    }catch{status.textContent="网络慢，稍后再试";}finally{clearTimeout(timeout);button.disabled=false;}
});

document.getElementById("layoutInfoBtn").addEventListener("click",async()=>{
    const m=viewportMeasurements(),frame=appFrame.getBoundingClientRect(),key=document.querySelector(".keypad").getBoundingClientRect();
    const info="V0.9.9 | "+(m.standalone?"PWA":"浏览器")+" | screen "+m.screenWidth+"×"+m.screenHeight+" | viewport "+m.width+"×"+m.inner+" | visible "+Math.round(m.visual)+" | client "+m.client+" | frame "+Math.round(frame.bottom)+" | keypad "+Math.round(key.bottom)+" | gap "+Math.round(frame.bottom-key.bottom)+" | screen差 "+Math.round(m.screenHeight-frame.bottom);
    document.getElementById("layoutInfoText").textContent=info;
    try{await navigator.clipboard.writeText(info);}catch{}
});

const settingsMenu=document.getElementById("settingsMenu"),settingsTrigger=document.getElementById("openSettingsBtn");
settingsTrigger.addEventListener("click",()=>{
    if(settingsMenu.open){settingsMenu.close();return;}
    const r=functionMenu.getBoundingClientRect();
    settingsMenu.style.setProperty("--settings-top",Math.max(12,r.top)+"px");
    settingsMenu.style.setProperty("--menu-right",Math.max(8,innerWidth-r.right)+"px");
    functionMenu.close();settingsMenu.showModal();settingsTrigger.setAttribute("aria-expanded","true");
});
settingsMenu.addEventListener("close",()=>settingsTrigger.setAttribute("aria-expanded","false"));
document.getElementById("closeSettingsBtn").addEventListener("click",()=>settingsMenu.close());

/* Shared elastic scroll edges for every floating scroll area.
   Native inertial scrolling stays in charge between the edges. */
function installElasticScroll(sc,content){
    let start=null,offset=0,motion=null;
    function reset(animate=false){
        start=null;if(motion){motion.cancel();motion=null;}
        const from=offset;offset=0;content.style.translate="";
        if(animate&&from)motion=springAnimate(content,{y:from},{y:0},{duration:500});
    }
    sc.classList.add("elastic-scroll");
    sc.addEventListener("touchstart",e=>{
        reset();if(e.touches.length!==1)return;
        start={y:e.touches[0].clientY,x:e.touches[0].clientX,edgeY:null,active:false};
    },{passive:true});
    sc.addEventListener("touchmove",e=>{
        if(!start||e.touches.length!==1||!motionAllowed())return;
        const y=e.touches[0].clientY,dy=y-start.y,dx=e.touches[0].clientX-start.x;
        if(!start.active&&(Math.abs(dy)<7||Math.abs(dy)<Math.abs(dx)))return;
        const atTop=sc.scrollTop<=1,atBottom=sc.scrollTop+sc.clientHeight>=sc.scrollHeight-1;
        if(!start.active){
            if(!((atTop&&dy>0)||(atBottom&&dy<0))||!e.cancelable)return;
            start.active=true;start.edgeY=start.y;start.direction=dy>0?1:-1;
        }
        if(!e.cancelable)return;
        e.preventDefault();
        const delta=y-start.edgeY;
        offset=Math.sign(delta)===start.direction?rubberDistance(delta):0;
        content.style.translate="0 "+offset+"px";
    },{passive:false});
    sc.addEventListener("touchend",()=>reset(true),{passive:true});
    sc.addEventListener("touchcancel",()=>reset(true),{passive:true});
    return {reset,get offset(){return offset;}};
}
const functionScroll=functionMenu.querySelector(".function-scroll"),functionContent=functionMenu.querySelector(".function-menu-content");
const menuElastic=installElasticScroll(functionScroll,functionContent);
function resetMenuRubber(){menuElastic.reset();}
const elasticAreas=[
    [functionMenu,menuElastic],
    [settingsMenu,installElasticScroll(settingsMenu.querySelector(".menu-list"),settingsMenu.querySelector(".settings-scroll-content"))],
    [extraDialog,installElasticScroll(extraDialog.querySelector(".sheet-body"),extraDialog.querySelector(".sheet-scroll-content"))],
    [historyDialog,installElasticScroll(document.getElementById("fullHistory"),fullHistoryEl)]
];
for(const [panel,elastic] of elasticAreas)panel.addEventListener("close",()=>elastic.reset());

/* A horizontal gesture changes converter categories; native vertical scrolling stays intact. */
const unitSwipeArea=extraDialog.querySelector(".sheet-body");
let unitSwipe=null,unitSwipeBlockUntil=0;
unitSwipeArea.addEventListener("touchstart",e=>{
    if(activeExtra!=="unit"||e.touches.length!==1||extraMore.getAttribute("aria-expanded")==="true"){unitSwipe=null;return;}
    unitSwipe={x:e.touches[0].clientX,y:e.touches[0].clientY,axis:null,dx:0};
},{passive:true,capture:true});
unitSwipeArea.addEventListener("touchmove",e=>{
    if(!unitSwipe||e.touches.length!==1)return;
    const dx=e.touches[0].clientX-unitSwipe.x,dy=e.touches[0].clientY-unitSwipe.y;
    if(!unitSwipe.axis&&Math.max(Math.abs(dx),Math.abs(dy))>10)unitSwipe.axis=Math.abs(dx)>Math.abs(dy)*1.25?"x":"y";
    if(unitSwipe.axis!=="x")return;
    if(e.cancelable)e.preventDefault();
    e.stopPropagation();unitSwipe.dx=dx;
    const index=unitCategories.findIndex(x=>x[0]===unitKind),edge=dx>0&&index===0||dx<0&&index===unitCategories.length-1;
    extraFields.style.transform="translateX("+(edge?rubberDistance(dx,45):Math.sign(dx)*Math.min(65,Math.abs(dx)*.55))+"px)";
},{passive:false,capture:true});
function endUnitSwipe(e){
    if(!unitSwipe)return;const {axis,dx}=unitSwipe;unitSwipe=null;
    const x=parseFloat(extraFields.style.transform.match(/-?[\d.]+/)?.[0])||0;extraFields.style.transform="";
    if(axis!=="x")return;
    unitSwipeBlockUntil=performance.now()+350;
    const i=unitCategories.findIndex(c=>c[0]===unitKind),next=i+(dx<0?1:-1);
    if(e.type==="touchend"&&Math.abs(dx)>=45&&unitCategories[next])switchUnitKind(unitCategories[next][0]);
    else if(motionAllowed()&&extraFields.animate)extraFields.animate([{transform:"translateX("+x+"px)"},{transform:"translateX(0px)"}],{duration:360,easing:"cubic-bezier(.2,.75,.3,1)"});
}
unitSwipeArea.addEventListener("touchend",endUnitSwipe,{passive:true,capture:true});
unitSwipeArea.addEventListener("touchcancel",endUnitSwipe,{passive:true,capture:true});
unitSwipeArea.addEventListener("click",e=>{if(activeExtra==="unit"&&e.isTrusted&&performance.now()<unitSwipeBlockUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
extraDialog.addEventListener("close",()=>{unitSwipe=null;extraFields.style.transform="";unitSwipeBlockUntil=0;});

/* One moving translucent selection under menu items. Touch highlights on contact;
   vertical scrolling clears the selection instead of accidentally activating a row. */
function installMenuHighlight(root,content){
    const indicator=document.createElement("div");indicator.className="menu-selection-glass";indicator.setAttribute("aria-hidden","true");content.prepend(indicator);content.classList.add("menu-selection-host");
    let selected=null,touch=null,blockUntil=0;
    const buttonAt=(x,y)=>{const b=document.elementFromPoint(x,y)?.closest("button:not(:disabled)");return b&&content.contains(b)?b:null;};
    function paint(b){
        if(!b||!content.contains(b)){indicator.classList.remove("visible");selected=null;return;}
        const a=b.getBoundingClientRect(),r=content.getBoundingClientRect();
        if(!a.width||!a.height)return;
        indicator.style.width=a.width+"px";indicator.style.height=a.height+"px";indicator.style.transform="translate("+(a.left-r.left-content.clientLeft)+"px,"+(a.top-r.top-content.clientTop)+"px)";
        indicator.classList.add("visible");selected=b;
    }
    root.addEventListener("pointermove",e=>{if(e.pointerType==="mouse"||e.pointerType==="pen")paint(buttonAt(e.clientX,e.clientY));});
    root.addEventListener("pointerleave",()=>{if(!touch)paint(null);});
    root.addEventListener("focusin",e=>{if(e.target.matches("button:focus-visible"))paint(e.target);});
    root.addEventListener("focusout",()=>{if(!touch)paint(null);});
    root.addEventListener("touchstart",e=>{
        if(e.touches.length!==1){touch=null;paint(null);return;}
        const p=e.touches[0],b=buttonAt(p.clientX,p.clientY);
        touch={x:p.clientX,y:p.clientY,t:performance.now(),button:b,slide:false,scroll:false};paint(b);
    },{passive:true,capture:true});
    root.addEventListener("touchmove",e=>{
        if(!touch||e.touches.length!==1)return;const p=e.touches[0],distance=Math.hypot(p.clientX-touch.x,p.clientY-touch.y);
        if(distance<9&&!touch.slide)return;
        if(!touch.slide&&!touch.scroll){if(touch.button&&performance.now()-touch.t>=240&&e.cancelable)touch.slide=true;else touch.scroll=true;}
        if(touch.scroll){paint(null);return;}
        if(e.cancelable)e.preventDefault();e.stopPropagation();paint(buttonAt(p.clientX,p.clientY));
    },{passive:false,capture:true});
    function finish(e){
        const b=selected,slide=touch?.slide;touch=null;paint(null);
        if(slide&&e.type==="touchend"&&b){blockUntil=performance.now()+400;b.click();}
    }
    root.addEventListener("touchend",finish,{passive:true,capture:true});root.addEventListener("touchcancel",finish,{passive:true,capture:true});
    root.addEventListener("click",e=>{if(e.isTrusted&&performance.now()<blockUntil){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
    root.addEventListener("close",()=>{touch=null;paint(null);});
    return {clear:()=>{touch=null;paint(null);}};
}
const mainMenuHighlight=installMenuHighlight(functionMenu,functionContent);
const settingsHighlight=installMenuHighlight(settingsMenu,settingsMenu.querySelector(".settings-scroll-content"));
const moreHighlight=installMenuHighlight(sheetMoreMenu,sheetMoreMenu);
extraDialog.addEventListener("close",()=>moreHighlight.clear());
